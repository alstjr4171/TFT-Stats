// 서버별 상위 랭커의 최근 랭크 경기를 모으는 수집기
'use strict';
const { PLATFORMS, RiotClient } = require('./riot');
const { RANKED_QUEUE } = require('./store');

class Collector {
  constructor({ store, apiKey, limits, fetchImpl, baseFor, onProgress, onLog }) {
    this.store = store;
    this.onProgress = onProgress || (() => {});
    this.onLog = onLog || (() => {});
    this.client = new RiotClient({ apiKey, limits, fetchImpl, baseFor, log: (m) => this.onLog(m) });
    const AREA = { asia: '아시아(한국·일본)', americas: '미주', europe: '유럽', sea: '동남아·오세아니아' };
    this.client.onWait = (host, ms) => this.onLog(`${AREA[host] || host.toUpperCase()} 호출 한도 대기 중 · 약 ${Math.ceil(ms / 1000)}초 뒤 이어서 받음`);
    this.ctrl = null;
    this.skip = new Set(); // 랭크가 아니었던 경기 (다시 안 받음)
    this.status = {};
  }

  get running() { return !!this.ctrl; }

  // 403은 한 번씩만 기록하고 계속 진행 (특정 엔드포인트만 막힌 경우)
  note403(label, err) {
    if (err.status !== 403) return;
    this.seen403 = this.seen403 || new Set();
    if (!this.seen403.has(err.where)) { this.seen403.add(err.where); this.onLog(`${label}: ${err.message}`); }
  }

  stop() { if (this.ctrl) this.ctrl.abort(); }

  emit(platform, patch) {
    this.status[platform] = { ...(this.status[platform] || {}), ...patch };
    this.onProgress({ ...this.status });
  }

  async run(opts) {
    if (this.ctrl) throw new Error('이미 수집 중이야');
    this.ctrl = new AbortController();
    this.client.signal = this.ctrl.signal;
    this.status = {};
    this.seen403 = new Set();
    const platforms = (opts.platforms || []).filter((p) => PLATFORMS[p]);
    platforms.forEach((p) => this.emit(p, { phase: '대기', done: 0, total: 0, added: 0, error: null }));
    const results = await Promise.allSettled(platforms.map((p) => this.runPlatform(p, opts)));
    const aborted = this.ctrl.signal.aborted;
    this.ctrl = null;
    const authErr = results.find((r) => r.status === 'rejected' && r.reason && r.reason.keyProblem);
    return { aborted, authError: authErr ? authErr.reason.message : null };
  }

  async runPlatform(platform, opts) {
    const c = this.client;
    const label = PLATFORMS[platform].label;
    try {
      // 1) 플레이어 목록: 티어마다 같은 몫을 무작위로 (반복할 때마다 다른 사람이 섞이게)
      this.emit(platform, { phase: '플레이어 목록' });
      const byTier = {};
      const keyErr = (e) => {
        const err = new Error(`API 키가 만료됐거나 틀렸어 (${e.status}). 개발자 사이트에서 키를 새로 받아서(REGENERATE) 붙여넣어줘.`);
        err.keyProblem = true; err.status = e.status; return err;
      };
      for (const tier of opts.tiers || ['challenger']) {
        const list = (byTier[tier] = []);
        try {
          if (tier === 'diamond') {
            for (const div of ['I', 'II', 'III', 'IV']) {
              const page = await c.entries(platform, 'DIAMOND', div, 1);
              (page || []).forEach((e) => list.push({ ...e, _tier: tier }));
            }
          } else {
            const lg = await c.league(platform, tier);
            (lg.entries || []).forEach((e) => list.push({ ...e, _tier: tier }));
          }
        } catch (e) {
          if (e.message === 'aborted') throw e;
          if ((e.status === 401 || e.status === 403) && Object.values(byTier).every((l) => !l.length)) throw keyErr(e);
          this.onLog(`${label} ${tier} 목록 실패: ${e.message}`);
        }
      }
      const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
      const tiersWith = Object.keys(byTier).filter((t) => byTier[t].length);
      tiersWith.forEach((t) => shuffle(byTier[t]));
      let entries = [];
      const quota = Math.ceil(opts.playersPerPlatform / Math.max(1, tiersWith.length));
      tiersWith.forEach((t) => entries.push(...byTier[t].splice(0, quota)));
      const rest = shuffle(tiersWith.flatMap((t) => byTier[t]));
      while (entries.length < opts.playersPerPlatform && rest.length) entries.push(rest.pop());
      entries = entries.slice(0, opts.playersPerPlatform);
      if (!entries.length) { this.emit(platform, { phase: '플레이어 없음', error: '플레이어 목록을 못 받았어' }); return; }

      // 2) 각 랭커의 최근 경기 ID
      this.emit(platform, { phase: '경기 목록', done: 0, total: entries.length });
      const ids = new Set();
      const srcOf = {};
      let i = 0;
      for (const e of entries) {
        let puuid = e.puuid;
        try {
          if (!puuid && e.summonerId) puuid = (await c.summonerById(platform, e.summonerId)).puuid;
          if (puuid) {
            if (opts.mode === 'patch' && opts.patchStart) {
              // 패치 시작 이후 경기를 100개씩 끝까지 (최대 500개)
              for (let start = 0; start < 500; start += 100) {
                const list = (await c.matchIds(platform, puuid, 100, { start, startTime: opts.patchStart })) || [];
                list.forEach((id) => { if (!this.store.has(id) && !this.skip.has(id)) { ids.add(id); if (!srcOf[id]) srcOf[id] = e._tier; } });
                if (list.length < 100) break;
              }
            } else {
              const list = await c.matchIds(platform, puuid, opts.matchesPerPlayer);
              (list || []).forEach((id) => { if (!this.store.has(id) && !this.skip.has(id)) { ids.add(id); if (!srcOf[id]) srcOf[id] = e._tier; } });
            }
          }
        } catch (err) {
          if (err.status === 401 || err.message === 'aborted') throw err;
          this.note403(label, err);
        }
        this.emit(platform, { done: ++i });
        if (opts.mode !== 'patch' && ids.size >= opts.maxNewMatches * 1.5) break;
      }

      // 3) 경기 상세
      const todo = [...ids].slice(0, opts.maxNewMatches);
      const left = Math.max(0, ids.size - todo.length);
      this.emit(platform, { phase: '경기 받는 중', done: 0, total: todo.length });
      let done = 0, added = 0;
      for (const id of todo) {
        if (this.store.has(id) || this.skip.has(id)) { this.emit(platform, { done: ++done }); continue; }
        try {
          const raw = await c.match(platform, id);
          const q = raw && raw.info && (raw.info.queue_id || raw.info.queueId);
          if (q === RANKED_QUEUE) { if (this.store.add(raw, { src: srcOf[id] })) added++; }
          else this.skip.add(id);
        } catch (err) {
          if (err.status === 401 || err.message === 'aborted') throw err;
          this.note403(label, err);
        }
        this.emit(platform, { done: ++done, added });
      }
      this.emit(platform, { phase: '완료', left });
    } catch (err) {
      if (err.message === 'aborted') { this.emit(platform, { phase: '중지됨' }); return; }
      this.emit(platform, { phase: '오류', error: err.message });
      throw err;
    }
  }
}

// 내 경기만 따로 받기 (메타 통계에는 안 섞음)
Collector.prototype.runMine = async function (mineStore, opts) {
  const c = this.client;
  if (!this.ctrl) { this.ctrl = new AbortController(); c.signal = this.ctrl.signal; this._mineOwnCtrl = true; }
  try {
    const m = /^(.+)#(.+)$/.exec(String(opts.riotId || '').trim());
    if (!m) return { error: '라이엇 ID는 이름#태그 형식으로 넣어줘' };
    let puuid = opts.myPuuid && opts.myPuuidFor === opts.riotId ? opts.myPuuid : null;
    if (!puuid) {
      try { puuid = (await c.accountByRiotId(m[1].trim(), m[2].trim())).puuid; }
      catch (e) { if (e.status === 404) return { error: `라이엇 ID "${opts.riotId}"를 못 찾았어` }; throw e; }
    }
    const platform = opts.myPlatform || 'KR';
    const ids = [];
    for (let start = 0; start < 300; start += 100) {
      const list = (await c.matchIds(platform, puuid, 100, { start, startTime: opts.patchStart || undefined })) || [];
      ids.push(...list);
      if (list.length < 100) break;
    }
    let added = 0;
    for (const id of ids) {
      if (mineStore.has(id) || this.skip.has(id)) continue;
      const raw = await c.match(platform, id);
      const q = raw && raw.info && (raw.info.queue_id || raw.info.queueId);
      if (q === RANKED_QUEUE) { if (mineStore.add(raw, { puuid })) added++; } else this.skip.add(id);
    }
    return { puuid, added, total: mineStore.matches.length };
  } catch (e) {
    if (e.message === 'aborted') return { aborted: true };
    return { error: e.message };
  } finally {
    if (this._mineOwnCtrl) { this.ctrl = null; this._mineOwnCtrl = false; }
  }
};

module.exports = { Collector };
