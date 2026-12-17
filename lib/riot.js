// 라이엇 TFT API 클라이언트 + 호출 제한 관리
'use strict';

// 서버(플랫폼) 목록과 매치 조회용 지역 라우팅
const PLATFORMS = {
  KR:   { label: '한국',        regional: ['asia'] },
  JP1:  { label: '일본',        regional: ['asia'] },
  NA1:  { label: '북미',        regional: ['americas'] },
  BR1:  { label: '브라질',      regional: ['americas'] },
  LA1:  { label: '라틴 북부',   regional: ['americas'] },
  LA2:  { label: '라틴 남부',   regional: ['americas'] },
  EUW1: { label: '유럽 서부',   regional: ['europe'] },
  EUN1: { label: '유럽 북동',   regional: ['europe'] },
  TR1:  { label: '튀르키예',    regional: ['europe'] },
  ME1:  { label: '중동',        regional: ['europe'] },
  OC1:  { label: '오세아니아',  regional: ['sea', 'americas'] },
  SG2:  { label: '싱가포르',    regional: ['sea', 'asia'] },
  TW2:  { label: '대만',        regional: ['sea', 'asia'] },
  VN2:  { label: '베트남',      regional: ['sea', 'asia'] }
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 호스트(라우팅 값)별 슬라이딩 윈도우 제한. 개발 키 기본: 1초 20회, 2분 100회
class RateLimiter {
  constructor(windows, onWait) {
    this.windows = windows; // [{count, ms}]
    this.onWait = onWait || (() => {});
    this.lastWaitNote = 0;
    this.stamps = [];
    this.blockedUntil = 0;
    this.queue = Promise.resolve();
  }
  block(ms) { this.blockedUntil = Math.max(this.blockedUntil, Date.now() + ms); }
  acquire(signal) {
    const run = async () => {
      for (;;) {
        if (signal && signal.aborted) throw new Error('aborted');
        const now = Date.now();
        if (now < this.blockedUntil) { await sleep(Math.min(this.blockedUntil - now, 1000)); continue; }
        const longest = Math.max(...this.windows.map((w) => w.ms));
        this.stamps = this.stamps.filter((t) => now - t < longest);
        let wait = 0;
        for (const w of this.windows) {
          const inWin = this.stamps.filter((t) => now - t < w.ms);
          if (inWin.length >= w.count) wait = Math.max(wait, w.ms - (now - inWin[0]) + 25);
        }
        if (wait <= 0) { this.stamps.push(now); return; }
        if (wait > 3000 && now - this.lastWaitNote > 20000) { this.lastWaitNote = now; this.onWait(wait); }
        await sleep(Math.min(wait, 1000));
      }
    };
    const p = this.queue.then(run);
    this.queue = p.catch(() => {});
    return p;
  }
}

class RiotError extends Error {
  constructor(status, msg, where) { super(msg); this.status = status; this.where = where || ''; }
}

class RiotClient {
  constructor({ apiKey, limits, fetchImpl, baseFor, log }) {
    this.apiKey = apiKey;
    this.limits = limits || [{ count: 19, ms: 1000 }, { count: 95, ms: 120000 }];
    this.fetch = fetchImpl || globalThis.fetch;
    this.baseFor = baseFor || ((host) => `https://${host}.api.riotgames.com`);
    this.limiters = {};
    this.log = log || (() => {});
    this.onWait = () => {};
    this.signal = null;
  }
  limiter(host) {
    if (!this.limiters[host]) this.limiters[host] = new RateLimiter(this.limits, (ms) => this.onWait(host, ms));
    return this.limiters[host];
  }
  async get(host, path, attempt = 0) {
    const lim = this.limiter(host);
    await lim.acquire(this.signal);
    let res;
    try {
      res = await this.fetch(this.baseFor(host) + path, { headers: { 'X-Riot-Token': this.apiKey }, signal: this.signal || undefined });
    } catch (e) {
      if (this.signal && this.signal.aborted) throw new Error('aborted');
      if (attempt < 3) { await sleep(1500 * (attempt + 1)); return this.get(host, path, attempt + 1); }
      throw new RiotError(0, `네트워크 오류: ${e.message}`);
    }
    if (res.status === 200) return res.json();
    if (res.status === 429) {
      const ra = Number(res.headers.get('retry-after')) || 10;
      const AREA = { asia: '아시아', americas: '미주', europe: '유럽', sea: '동남아' };
      this.log(`라이엇 서버가 잠깐 쉬라고 함 (${AREA[host] || host.toUpperCase()}) · ${ra}초 뒤 다시 시도`);
      lim.block(ra * 1000);
      if (attempt < 6) return this.get(host, path, attempt + 1);
    }
    if ((res.status === 500 || res.status === 502 || res.status === 503 || res.status === 504) && attempt < 3) {
      await sleep(2000 * (attempt + 1));
      return this.get(host, path, attempt + 1);
    }
    const where = `${host} ${path.split('?')[0].replace(/(summoners|by-puuid|matches)\/[^/]+/g, '$1/…')}`;
    if (res.status === 401) throw new RiotError(401, 'API 키가 안 들어갔거나 형식이 틀렸어 (401)', where);
    if (res.status === 403) throw new RiotError(403, `접근 거부 (403) · ${where}`, where);
    if (res.status === 404) throw new RiotError(404, '찾을 수 없음', where);
    throw new RiotError(res.status, `HTTP ${res.status} · ${where}`, where);
  }

  // ---- 엔드포인트 ----
  league(platform, tier) {
    const t = { challenger: 'challenger', grandmaster: 'grandmaster', master: 'master' }[tier];
    return this.get(platform.toLowerCase(), `/tft/league/v1/${t}?queue=RANKED_TFT`);
  }
  // 다이아 이하 티어 목록 (한 쪽에 약 200명)
  entries(platform, tier, division, page = 1) {
    return this.get(platform.toLowerCase(), `/tft/league/v1/entries/${tier.toUpperCase()}/${division}?queue=RANKED_TFT&page=${page}`);
  }
  // 라이엇 ID(이름#태그) → puuid. 계정 정보는 어느 지역에서 물어봐도 같음
  accountByRiotId(gameName, tagLine) {
    return this.get('asia', `/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`);
  }
  summonerById(platform, summonerId) {
    return this.get(platform.toLowerCase(), `/tft/summoner/v1/summoners/${encodeURIComponent(summonerId)}`);
  }
  // 지역 라우팅 후보를 차례로 시도 (오세아니아·동남아는 sea 우선)
  async regionalGet(platform, path) {
    const cands = PLATFORMS[platform].regional;
    let lastErr;
    for (const r of cands) {
      try { return await this.get(r, path); } catch (e) {
        lastErr = e;
        if (e.status === 401 || e.message === 'aborted') throw e;
      }
    }
    throw lastErr;
  }
  matchIds(platform, puuid, count, opts = {}) {
    const q = [`start=${opts.start || 0}`, `count=${count}`];
    if (opts.startTime) q.push(`startTime=${Math.floor(opts.startTime)}`);
    return this.regionalGet(platform, `/tft/match/v1/matches/by-puuid/${encodeURIComponent(puuid)}/ids?${q.join('&')}`);
  }
  match(platform, matchId) {
    return this.regionalGet(platform, `/tft/match/v1/matches/${encodeURIComponent(matchId)}`);
  }
}

// 앱에서 고르는 서버 (지역 한도가 서로 달라서 동시에 받아도 빠름)
const ACTIVE = ['KR', 'EUW1', 'NA1', 'VN2'];

module.exports = { PLATFORMS, ACTIVE, RateLimiter, RiotClient, RiotError, sleep };
