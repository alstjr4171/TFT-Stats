// 모은 경기로 덱 티어표 만들기
'use strict';

const { patchByTime } = require('./patches');
const { componentsOf, COMPONENTS } = require('./recipes');
const { unlockOf } = require('./unlocks');
const isEmblem = (item) => /emblem/i.test(item);
const isJunk = (item) => /CHANGEME/i.test(item); // 라이엇 데이터에 섞여 나오는 자리표시 아이템

// 경기 패치: 버전 문자열에 숫자가 있으면 그걸, 없으면("?.?.?.?") 패치 일정표 날짜로
function patchOf(ver, t) {
  const m = /(\d+)\.(\d+)/.exec(ver || '');
  if (m) return `${m[1]}.${m[2]}`;
  return patchByTime(t);
}
const cmpPatch = (a, b) => {
  const [a1, a2] = a.split('.').map(Number), [b1, b2] = b.split('.').map(Number);
  return a1 - b1 || a2 - b2;
};

// 탱커 아이템 (캐리를 고를 때 덜 쳐줌)
const TANK = new Set(['가고일 돌갑옷', '정령의 형상', '수호자의 맹세', '덤불 조끼', '워모그의 갑옷', '태양불꽃 망토', '굳건한 심장', '용의 발톱', '저녁갑주', '적응형 투구', '스테락의 도전', '크라운가드']);

// 캐리 = 공격 아이템이 가장 많은 유닛 (동점이면 아이템 수, 비싼 유닛, 별 높은 유닛)
function pickCarry(units, names) {
  let best = null;
  for (const u of units) {
    const [id, star, items, rarity] = u;
    const real = (items || []).filter((it) => !isEmblem(it) && !isJunk(it));
    const offense = real.filter((it) => !TANK.has(names.item(it))).length;
    const score = offense * 1000 + real.length * 100 + names.cost(id, rarity) * 10 + star;
    if (!best || score > best.score) best = { id, star, items: real, score };
  }
  return best;
}

// 주특성 = 유닛 고유 특성(단계 1개짜리) 빼고 유닛 수가 가장 많은 특성
function pickMainTrait(traits) {
  const cands = traits.filter((t) => t[3] > 1);
  cands.sort((a, b) => b[1] - a[1] || b[2] / b[3] - a[2] / a[3]);
  return cands[0] || null;
}

// 라운드 번호 → 스테이지 (1스테이지는 4라운드, 그 뒤로는 7라운드씩)
function stageOf(r) {
  if (r <= 4) return '1';
  return String(2 + Math.floor((r - 5) / 7));
}
const stageNum = (s) => Number(s) || 0;

// 덱 이름용 짧은 챔피언 이름 (커뮤니티에서 흔히 부르는 이름)
const SHORT_NAME = { '트위스티드 페이트': '트페', '미스 포츈': '미포', '누누와 윌럼프': '누누', '레나타 글라스크': '레나타', '문도 박사': '문도', '내셔 남작': '내셔', '아우렐리온 솔': '아우솔' };
const shortName = (n) => SHORT_NAME[n] || n;
// 시너지 이름도 긴 것만 짧게
const SHORT_TRAIT = { 'True Damage': 'TD', 'HEARTSTEEL': '하트스틸', 'Ionic Spark': '이온 스파크' };
const shortTrait = (n) => SHORT_TRAIT[n] || n;

function tierOf(adj) {
  if (adj <= 3.7) return 'S+';
  if (adj <= 3.95) return 'S';
  if (adj <= 4.2) return 'A';
  if (adj <= 4.45) return 'B';
  if (adj <= 4.7) return 'C';
  return 'D';
}

// 티어: 판수 충분한 덱끼리 보정 평균 등수 순위(백분위)로 자름.
// 판수 적은 덱은 같은 잣대로 위치만 매기고 S+는 못 받게, 4.5등보다 나쁜 덱은 B 위로 못 가게.
const LOW_N = 50;
const CUTS = [['S+', 0.07], ['S', 0.20], ['A', 0.40], ['B', 0.65], ['C', 0.85], ['D', Infinity]];
const ORDER = CUTS.map((c) => c[0]);
function rankTiers(comps) {
  comps.forEach((c) => (c.lowSample = c.n < LOW_N));
  const ref = comps.filter((c) => !c.lowSample).map((c) => c.adj).sort((a, b) => a - b);
  if (ref.length < 6) { comps.forEach((c) => { c.tier = tierOf(c.adj); c.pct = null; }); return; }
  comps.forEach((c) => {
    let below = 0; while (below < ref.length && ref[below] < c.adj) below++;
    const pct = (below + 0.5) / ref.length;
    let t = CUTS.find(([, cut]) => pct <= cut)[0];
    if (c.lowSample && t === 'S+') t = 'S';
    if (c.adj > 4.5 && ORDER.indexOf(t) < ORDER.indexOf('B')) t = 'B';
    c.tier = t; c.pct = pct;
  });
}

const acc = () => ({ n: 0, sum: 0 });
const add = (o, k, pl) => { const a = (o[k] = o[k] || acc()); a.n++; a.sum += pl; };

function analyze(matches, names, filters = {}, mine = []) {
  const now = Date.now();
  const plats = filters.platforms && filters.platforms.length ? new Set(filters.platforms) : null;
  const latestSet = matches.reduce((m, x) => Math.max(m, x.set || 0), 0);
  const set = filters.set || latestSet;
  const sinceMs = filters.days ? now - filters.days * 86400000 : 0;
  const minGames = filters.minGames || 20;
  // 로비 티어: 경기를 어느 티어 플레이어를 통해 받았는지 (예전 데이터는 챌·그마)
  const band = (src) => (src === 'diamond' ? 'diamond' : src === 'master' ? 'master' : 'apex');
  const bands = filters.bands && filters.bands.length ? new Set(filters.bands) : null;

  // 패치 목록 (서버 필터만 적용, 패치·기간 필터 전)
  const patchInfo = {};
  for (const m of matches) {
    if (m.queue !== 1100 || (set && m.set !== set) || (plats && !plats.has(m.platform))) continue;
    if (bands && !bands.has(band(m.src))) continue;
    const p = patchOf(m.ver, m.t);
    if (!p) continue;
    const pi = (patchInfo[p] = patchInfo[p] || { patch: p, games: 0, first: Infinity, last: 0 });
    pi.games++;
    if (m.t) { pi.first = Math.min(pi.first, m.t); pi.last = Math.max(pi.last, m.t); }
  }
  const patches = Object.values(patchInfo).sort((a, b) => cmpPatch(b.patch, a.patch));
  const bandGames = { apex: 0, master: 0, diamond: 0 };
  for (const m of matches) if (m.queue === 1100 && (!set || m.set === set)) bandGames[band(m.src)]++;
  const patch = filters.patch === 'latest' ? (patches[0] && patches[0].patch) : filters.patch || '';

  // 보드 → 덱 키
  //  리롤: 1~3코 3성 유닛이 2명 이상이거나, 캐리가 1~3코 3성이면 → 'R|3성 유닛들'
  //  밸류: '주특성|캐리'
  function boardKey(p, carry, trait) {
    const seen = new Set();
    const low3 = [];
    for (const [id, star, items, rarity] of p.u) {
      if (seen.has(id)) continue; seen.add(id);
      const cost = names.cost(id, rarity);
      if (star >= 3 && cost <= 3) {
        const real = (items || []).filter((it) => !isEmblem(it) && !isJunk(it));
        const off = real.filter((it) => !TANK.has(names.item(it))).length;
        low3.push({ id, cost, off, n: real.length });
      }
    }
    const carryLow3 = carry && low3.some((u) => u.id === carry.id);
    if (low3.length >= 2 || carryLow3) {
      // 리롤 덱의 중심 = 캐리가 저코 3성이면 캐리, 아니면 공격템 많은 저코 3성 유닛
      low3.sort((a, b) => (b.id === (carry && carry.id)) - (a.id === (carry && carry.id)) || b.off - a.off || b.n - a.n || b.cost - a.cost || (a.id < b.id ? -1 : 1));
      return 'R|' + low3[0].id;
    }
    return `${trait}|${carry ? carry.id : '-'}`;
  }

  // 1차: 보드마다 덱 키 계산
  const rows = [];
  const platGames = {};
  let games = 0;
  for (const m of matches) {
    if (m.queue !== 1100) continue;
    if (set && m.set !== set) continue;
    if (plats && !plats.has(m.platform)) continue;
    if (patch && patchOf(m.ver, m.t) !== patch) continue;
    if (bands && !bands.has(band(m.src))) continue;
    if (sinceMs && m.t && m.t < sinceMs) continue;
    games++;
    platGames[m.platform] = (platGames[m.platform] || 0) + 1;
    for (const p of m.p) {
      if (!p.u || !p.u.length) continue;
      const c = pickCarry(p.u, names);
      const carry = c && c.items.length >= 2 ? c : null;
      const main = pickMainTrait(p.tr || []);
      const trait = main ? main[0] : '-';
      rows.push({ m, p, carry, trait, key: boardKey(p, carry, trait) });
    }
  }
  const boards = rows.length;

  // 2차: 캐리 불분명한 보드는 같은 주특성에서 가장 흔한 덱으로 합치기
  const keyCount = {};
  rows.forEach((r) => { if (r.carry && !r.key.startsWith('R|')) keyCount[r.key] = (keyCount[r.key] || 0) + 1; });
  const bestByTrait = {};
  for (const [k, n] of Object.entries(keyCount)) {
    const t = k.split('|')[0];
    if (!bestByTrait[t] || n > keyCount[bestByTrait[t]]) bestByTrait[t] = k;
  }
  rows.forEach((r) => { if (!r.carry && !r.key.startsWith('R|') && bestByTrait[r.trait]) r.key = bestByTrait[r.trait]; });

  // 경합: 같은 로비에서 같은 덱(같은 키)을 한 사람이 몇 명 더 있었나
  const byMatch = new Map();
  rows.forEach((r) => { const l = byMatch.get(r.m.id) || []; l.push(r); byMatch.set(r.m.id, l); });
  for (const list of byMatch.values()) {
    const cnt = {}; list.forEach((r) => (cnt[r.key] = (cnt[r.key] || 0) + 1));
    list.forEach((r) => (r.contest = cnt[r.key] - 1));
  }

  // 3차: 덱별 집계
  const recipeCache = {};
  const recipeOf = (it) => {
    if (it in recipeCache) return recipeCache[it];
    const nm = names.item(it);
    // 재료 그대로 들고 있는 경우는 재료 1개, 완성템은 재료 2개
    return (recipeCache[it] = COMPONENTS.includes(nm) ? [nm] : componentsOf(nm));
  };
  const groups = new Map();
  for (const row of rows) {
    const { m, p, trait, key, contest, carry } = row;
    let g = groups.get(key);
    if (!g) {
      const isR = key.startsWith('R|');
      const cid = isR ? null : key.split('|')[1];
      g = { key, isR, rUnits: isR ? [key.slice(2)] : null, carries: {}, traitsSeen: {}, trait: trait === '-' ? null : trait, carry: cid === '-' ? null : cid, n: 0, sumPl: 0, top4: 0, win: 0, sumLv: 0,
            place: [0, 0, 0, 0, 0, 0, 0, 0], sizes: {}, levels: {}, demand: {}, contest: {}, units: {}, emblems: {}, emblemHolder: {}, embPerf: {}, traits: {}, plat: {}, augs: {}, hasAug: 0,
            sumSq: 0, death: {}, vs: {}, dmg: acc(), goldOut: acc(), elim: acc() };
      groups.set(key, g);
    }
    const pl = p.pl;
    if (carry) g.carries[carry.id] = (g.carries[carry.id] || 0) + 1;
    if (trait !== '-') g.traitsSeen[trait] = (g.traitsSeen[trait] || 0) + 1;
    g.n++; g.sumPl += pl; g.sumLv += p.lv || 0; g.sumSq += pl * pl;
    // 4등 밖으로 떨어질 때 몇 스테이지였나
    if (pl >= 5 && p.lr) { const st = stageOf(p.lr); g.death[st] = (g.death[st] || 0) + 1; }
    // 같은 로비에 있던 다른 덱들 (덱마다 한 번씩)
    const others = new Set((byMatch.get(m.id) || []).filter((o) => o !== row).map((o) => o.key));
    others.forEach((k) => add(g.vs, k, pl));
    if (p.dm != null) { g.dmg.n++; g.dmg.sum += p.dm; }
    if (p.el != null) { g.elim.n++; g.elim.sum += p.el; }
    if (pl >= 5 && p.gl != null) { g.goldOut.n++; g.goldOut.sum += p.gl; }
    if (pl <= 4) g.top4++;
    if (pl === 1) g.win++;
    if (pl >= 1 && pl <= 8) g.place[pl - 1]++;
    add(g.levels, p.lv || 0, pl);
    add(g.contest, Math.min(2, contest || 0), pl);
    add(g.plat, m.platform, pl);
    if (p.au && p.au.length) { g.hasAug++; p.au.forEach((a) => add(g.augs, a, pl)); }

    const size = new Set(p.u.map((u) => u[0])).size;
    g.sizes[size] = (g.sizes[size] || 0) + 1;
    const seen = new Set();
    const boardEmb = new Set();
    for (const [id, star, rawItems, rarity] of p.u) {
      const items = (rawItems || []).filter((it) => !isJunk(it));
      // 완성템 → 재료로 분해해서 이 덱의 재료 수요에 더함 (같은 유닛 두 개여도 아이템은 다 셈)
      for (const it of items) {
        const pair = recipeOf(it);
        if (pair) pair.forEach((c) => (g.demand[c] = (g.demand[c] || 0) + 1));
      }
      if (seen.has(id)) continue; // 같은 유닛 두 개면 첫 번째만
      seen.add(id);
      const s = (g.units[id] = g.units[id] || { n: 0, sum: 0, rarity, stars: {}, items: {}, sets: {}, withItems: 0, sumWithItems: 0 });
      s.n++; s.sum += pl;
      add(s.stars, star >= 3 ? 3 : star, pl);
      const real = (items || []).filter((it) => !isEmblem(it));
      if (real.length) {
        s.withItems++; s.sumWithItems += pl;
        real.forEach((it) => add(s.items, it, pl));
        if (real.length >= 3) add(s.sets, real.slice().sort().join('+'), pl);
      }
      for (const it of items || []) if (isEmblem(it)) {
        g.emblems[it] = (g.emblems[it] || 0) + 1;
        if (!boardEmb.has(it)) { boardEmb.add(it); add(g.embPerf, it, pl); }
        const h = (g.emblemHolder[it] = g.emblemHolder[it] || {});
        h[id] = (h[id] || 0) + 1;
      }
    }
    for (const [name, numUnits, , tierTotal] of p.tr || []) {
      if (tierTotal <= 1) continue;
      const t = (g.traits[name] = g.traits[name] || { n: 0, units: {}, perf: {} });
      t.n++; t.units[numUnits] = (t.units[numUnits] || 0) + 1;
      add(t.perf, numUnits, pl);
    }
  }

  const PRIOR_N = 10, PRIOR_AVG = 4.5;
  const avgOf = (a) => (a && a.n ? a.sum / a.n : null);
  const comps = [];
  const top = (o) => (Object.entries(o).sort((a, b) => b[1] - a[1])[0] || [null])[0];
  for (const g of groups.values()) {
    if (g.n < minGames) continue;
    if (g.isR) { g.carry = top(g.carries); g.trait = top(g.traitsSeen); }
    const avg = g.sumPl / g.n;
    const adj = (g.sumPl + PRIOR_AVG * PRIOR_N) / (g.n + PRIOR_N);

    const unitInfo = (id, s) => {
      // 아이템별: 그 템을 꼈을 때 vs 템은 있는데 그 템은 없을 때 평균 등수 차이 (음수 = 좋아짐)
      const items = Object.entries(s.items).sort((a, b) => b[1].n - a[1].n).slice(0, 6)
        .map(([iid, a]) => {
          const woN = s.withItems - a.n, woSum = s.sumWithItems - a.sum;
          return { id: iid, name: names.item(iid), img: names.img(iid), rate: s.withItems ? a.n / s.withItems : 0, n: a.n, avg: avgOf(a),
                   delta: a.n >= 5 && woN >= 5 ? a.sum / a.n - woSum / woN : null };
        });
      const sets = Object.entries(s.sets).filter(([, a]) => a.n >= 3).sort((a, b) => b[1].n - a[1].n).slice(0, 3)
        .map(([k, a]) => ({ items: k.split('+').map((iid) => ({ id: iid, name: names.item(iid), img: names.img(iid) })), n: a.n, rate: a.n / Math.max(1, s.withItems), avg: avgOf(a) }));
      // 이 유닛이 있을 때 vs 없을 때
      const absentN = g.n - s.n;
      const impact = s.n >= 5 && absentN >= 5 ? s.sum / s.n - (g.sumPl - s.sum) / absentN : null;
      const uName = names.champ(id);
      return {
        id, name: uName, img: names.img(id), cost: names.cost(id, s.rarity), unlock: unlockOf(id, uName),
        rate: s.n / g.n, avg: s.sum / s.n, impact, absentN,
        star3: (s.stars[3] ? s.stars[3].n : 0) / s.n,
        star2: (s.stars[2] ? s.stars[2].n : 0) / s.n,
        avgStar3: avgOf(s.stars[3]), avgStar2: avgOf(s.stars[2]), avgStar1: avgOf(s.stars[1]),
        nStar: { 1: s.stars[1] ? s.stars[1].n : 0, 2: s.stars[2] ? s.stars[2].n : 0, 3: s.stars[3] ? s.stars[3].n : 0 },
        itemRate: s.withItems / s.n,
        items, sets,
        set: sets[0] || null
      };
    };

    const allUnits = Object.entries(g.units).map(([id, s]) => unitInfo(id, s));
    // 보통 보드 크기(가장 흔한 유닛 수)만큼 등장률 높은 순으로 채움
    const boardSize = Number(Object.entries(g.sizes).sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0]) || 8;
    const byRate = allUnits.slice().sort((a, b) => b.rate - a.rate);
    // 자주 나오는 유닛(45% 이상)은 다 넣고, 모자라면 보통 보드 크기까지 채움
    const coreIds = new Set(byRate.filter((u) => u.rate >= 0.45).slice(0, 11).map((u) => u.id));
    for (const u of byRate) { if (coreIds.size >= boardSize) break; coreIds.add(u.id); }
    if (g.carry) coreIds.add(g.carry);
    if (g.rUnits) g.rUnits.forEach((id) => g.units[id] && coreIds.add(id));
    const core = allUnits.filter((u) => coreIds.has(u.id)).map((u) => ({ ...u, flex: u.rate < 0.45 }))
      .sort((a, b) => a.cost - b.cost || b.rate - a.rate);
    const flex = allUnits.filter((u) => !coreIds.has(u.id) && u.rate >= 0.12).sort((a, b) => a.avg - b.avg).slice(0, 6);
    const carryU = g.carry ? allUnits.find((u) => u.id === g.carry) : null;

    const emblems = Object.entries(g.emblems).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([id, c]) => {
      const holders = Object.entries(g.emblemHolder[id] || {}).sort((a, b) => b[1] - a[1]).slice(0, 2)
        .map(([uid, k]) => ({ name: names.champ(uid), img: names.img(uid), rate: k / c }));
      const ep = g.embPerf[id];
      const woN = g.n - (ep ? ep.n : 0);
      const delta = ep && ep.n >= 5 && woN >= 5 ? ep.sum / ep.n - (g.sumPl - ep.sum) / woN : null;
      return { id, name: names.item(id), img: names.img(id), rate: c / g.n, boardRate: ep ? ep.n / g.n : 0, holders, avg: avgOf(ep), delta };
    });
    const traits = Object.entries(g.traits)
      .map(([id, t]) => {
        const common = Object.entries(t.units).sort((a, b) => b[1] - a[1])[0][0];
        const tiers = Object.entries(t.perf).map(([u, a]) => ({ units: Number(u), n: a.n, rate: a.n / g.n, avg: a.sum / a.n }))
          .filter((x) => x.rate >= 0.04).sort((a, b) => b.n - a.n).slice(0, 6).sort((a, b) => a.units - b.units);
        return { id, name: names.trait(id), short: shortTrait(names.trait(id)), rate: t.n / g.n, units: Number(common), tiers };
      })
      .filter((t) => t.rate >= 0.5)
      .sort((a, b) => b.units - a.units || b.rate - a.rate)
      .slice(0, 6);
    const plat = Object.entries(g.plat).map(([p, v]) => ({ platform: p, n: v.n, avg: v.sum / v.n })).sort((a, b) => b.n - a.n);
    const levels = Object.entries(g.levels).filter(([lv]) => Number(lv) > 0)
      .map(([lv, a]) => ({ level: Number(lv), rate: a.n / g.n, avg: a.sum / a.n })).filter((x) => x.rate >= 0.03).sort((a, b) => a.level - b.level);
    const augs = g.hasAug >= 10 ? Object.entries(g.augs).filter(([, a]) => a.n >= 3).sort((a, b) => b[1].n - a[1].n).slice(0, 8)
      .map(([id, a]) => ({ id, name: names.aug(id), img: names.img(id), rate: a.n / g.hasAug, avg: a.sum / a.n })) : [];

    // 리롤 / 밸류 구분: 저코 유닛을 3성까지 모으는지, 몇 레벨에서 끝나는지
    const level = g.sumLv / g.n;
    const rerollUnits = core.filter((u) => u.cost <= 3 && u.star3 >= 0.6);
    const carryReroll = carryU && carryU.cost <= 3 && carryU.star3 >= 0.4;
    let style;
    if (g.isR) {
      const rCost = names.cost(g.rUnits[0], (g.units[g.rUnits[0]] || {}).rarity);
      style = { kind: 'reroll', label: `${rCost}코 리롤`, cost: rCost, units: core.filter((u) => u.cost <= 3 && u.star3 >= 0.5).map((u) => u.name) };
    } else {
      style = { kind: 'value', label: level >= 8.8 ? '9레벨 밸류' : '8레벨 밸류' };
    }

    const carryName = g.carry ? names.champ(g.carry) : '';
    const traitName = g.trait ? names.trait(g.trait) : '';

    // 덱 이름: 핵심 챔피언 위주
    //  리롤 → 3성까지 모으는 유닛 1~2명 / 밸류 → 메인 캐리 + 두 번째 딜러
    let champsPart;
    if (g.isR) {
      // 중심 유닛 + 같이 3성 가는 유닛 하나
      const mainId = g.rUnits[0];
      const partner = core.filter((u) => u.id !== mainId && u.cost <= 3 && u.star3 >= 0.5).sort((a, b) => b.star3 - a.star3 || b.cost - a.cost)[0];
      champsPart = [names.champ(mainId), partner && partner.name].filter(Boolean).map(shortName).join('·');
    } else {
      const second = core
        .filter((u) => u.id !== g.carry && u.itemRate >= 0.5 && u.items.length && !TANK.has(u.items[0].name))
        .sort((a, b) => b.itemRate - a.itemRate || b.cost - a.cost)[0];
      champsPart = [carryName, second && second.name].filter(Boolean).map(shortName).join('·');
    }
    // 이름 = 주 시너지 + 핵심 챔피언 (예: K/DA 이블린·키아나)
    const display = [traitName && shortTrait(traitName), champsPart].filter(Boolean).join(' ') || '기타';
    comps.push({
      key: g.key,
      name: display,
      traitName,
      carry: carryName, carryId: g.carry,
      carryImg: g.carry ? names.img(g.carry) : '',
      carryCost: carryU ? carryU.cost : 1,
      n: g.n, avg, adj, tier: tierOf(adj),
      top4: g.top4 / g.n, win: g.win / g.n, pick: boards ? g.n / boards : 0,
      level, style,
      carryStar3: carryU ? carryU.star3 : 0,
      carryAvg3: carryU ? carryU.avgStar3 : null, carryAvg2: carryU ? carryU.avgStar2 : null,
      items: carryU ? carryU.items.map((it) => ({ ...it, rate: it.rate * carryU.itemRate })) : [],
      place: g.place.map((k) => k / g.n),
      ci: 1.96 * Math.sqrt(Math.max(0, g.sumSq / g.n - avg * avg)) / Math.sqrt(g.n),
      death: Object.entries(g.death).map(([st, k]) => ({ stage: st, n: k })).sort((a, b) => stageNum(a.stage) - stageNum(b.stage)),
      deathN: Object.values(g.death).reduce((a, b) => a + b, 0),
      dmg: g.dmg.n >= 10 ? g.dmg.sum / g.dmg.n : null,
      elim: g.elim.n >= 10 ? g.elim.sum / g.elim.n : null,
      goldOut: g.goldOut.n >= 10 ? g.goldOut.sum / g.goldOut.n : null,
      _vs: g.vs,
      contest: [0, 1, 2].map((k) => ({ others: k, n: g.contest[k] ? g.contest[k].n : 0, rate: g.contest[k] ? g.contest[k].n / g.n : 0, avg: avgOf(g.contest[k]) })),
      demand: Object.fromEntries(COMPONENTS.map((c) => [c, (g.demand[c] || 0) / g.n])),
      boardSize,
      // 핵심 자리에 특수 해금 유닛이 자주 들어가는 덱
      // 상징이 판의 절반 이상 쓰이면 '필요', 30% 이상이면 '자주 씀'
      needEmblems: emblems.filter((e) => e.boardRate >= 0.3).map((e) => {
        const r = require('./recipes').componentsOf(e.name);
        return { id: e.id, name: e.name, img: e.img, rate: e.boardRate, must: e.boardRate >= 0.5, delta: e.delta, recipe: r ? r.map((x) => require('./recipes').SHORT[x] || x) : null };
      }),
      hardUnlocks: core.filter((u) => u.unlock && u.unlock.hard && u.rate >= 0.4).map((u) => ({ id: u.id, name: u.name, cond: u.unlock.cond, rate: u.rate })),
      core, flex, emblems, traits, plat, levels, augs
    });
  }
  // 상성: 같은 로비에 그 덱이 있었을 때 내 덱 평균 등수 - 전체 평균 (양수 = 불리)
  const keySet = new Map(comps.map((c) => [c.key, c]));
  comps.forEach((c) => {
    const list = Object.entries(c._vs || {})
      .filter(([k, a]) => keySet.has(k) && k !== c.key && a.n >= 8)
      .map(([k, a]) => ({ key: k, n: a.n, avg: a.sum / a.n, delta: a.sum / a.n - c.avg }));
    c.worstVs = list.filter((x) => x.delta > 0).sort((a, b) => b.delta - a.delta).slice(0, 5);
    c.bestVs = list.filter((x) => x.delta < 0).sort((a, b) => a.delta - b.delta).slice(0, 5);
    delete c._vs;
  });

  // 이름이 겹치면 주 시너지를 붙여서 구분 (예: 케일 · 멜 (펜타킬))
  const nameCount = {};
  comps.forEach((c) => (nameCount[c.name] = (nameCount[c.name] || 0) + 1));
  comps.forEach((c) => {
    if (nameCount[c.name] <= 1) return;
    const other = c.traits.find((t) => t.name !== c.traitName);
    if (other) c.name = `${c.name} (${other.short} ${other.units})`;
  });

  rankTiers(comps);

  comps.forEach((c) => [...(c.worstVs || []), ...(c.bestVs || [])].forEach((x) => {
    const o = keySet.get(x.key); x.name = o.name; x.img = o.carryImg; x.cost = o.carryCost; x.carry = o.carry; x.tier = o.tier;
  }));

  // 내 경기: 같은 기준으로 덱을 판정해서 메타 덱에 붙임 (서버·티어 필터는 적용 안 함)
  const myByKey = {};
  const myGames = [];
  for (const m of mine) {
    if (m.queue !== 1100 || m.me == null || !m.p[m.me]) continue;
    if (set && m.set !== set) continue;
    if (patch && patchOf(m.ver, m.t) !== patch) continue;
    if (sinceMs && m.t && m.t < sinceMs) continue;
    const p = m.p[m.me];
    const c = pickCarry(p.u || [], names);
    const carry = c && c.items.length >= 2 ? c : null;
    const main = pickMainTrait(p.tr || []);
    const trait = main ? main[0] : '-';
    let key = boardKey(p, carry, trait);
    if (!carry && !key.startsWith('R|') && bestByTrait[trait]) key = bestByTrait[trait];
    const a = (myByKey[key] = myByKey[key] || { n: 0, sum: 0, top4: 0, games: [] });
    a.n++; a.sum += p.pl; if (p.pl <= 4) a.top4++;
    a.games.push({ pl: p.pl, t: m.t, lv: p.lv });
    myGames.push({ key, pl: p.pl, t: m.t, name: [trait !== '-' ? names.trait(trait) : '', carry ? names.champ(carry.id) : ''].filter(Boolean).join(' ') || '기타' });
  }
  const compByKey = new Map(comps.map((c) => [c.key, c]));
  for (const [key, a] of Object.entries(myByKey)) {
    const c = compByKey.get(key);
    if (c) c.mine = { n: a.n, avg: a.sum / a.n, top4: a.top4 / a.n, games: a.games.sort((x, y) => y.t - x.t) };
  }
  const mySummary = myGames.length ? {
    n: myGames.length, avg: myGames.reduce((s2, g) => s2 + g.pl, 0) / myGames.length,
    top4: myGames.filter((g) => g.pl <= 4).length / myGames.length,
    recent: myGames.sort((x, y) => y.t - x.t).slice(0, 20),
    matched: myGames.filter((g) => compByKey.has(g.key)).length
  } : null;

  comps.sort((a, b) => a.adj - b.adj);
  return { comps, games, boards, set, latestSet, platGames, patches, patch, bandGames, mine: mySummary, filters: { ...filters, minGames } };
}

module.exports = { analyze, pickCarry, pickMainTrait, tierOf, patchOf };
