// 챔피언 목록, Blitz 덱 짝짓기 (빌드업 탭 배치판에 씀)
// 모든 파일이 같은 전역 범위를 씀 (index.html의 순서대로 불러옴: core → trend → tier → units → blitz → traits → collect → start)
'use strict';

let CHAMPS = []; // 챔피언 목록 [{ id, name, cost, img }]
let BZ = null; // Blitz.gg 덱별 레벨 보드 (lib/blitz.js가 하루 한 번 받음, 없으면 null)
// 방어템: 주로 이걸 끼는 유닛은 앞줄로 봄
const TANK_ITEMS = new Set(['가고일 돌갑옷', '정령의 형상', '수호자의 맹세', '덤불 조끼', '워모그의 갑옷', '태양불꽃 망토', '굳건한 심장', '용의 발톱', '저녁갑주', '적응형 투구', '스테락의 도전', '크라운가드']);

// 시너지 표가 최신 패치와 안 맞을 때 알림
function staleMsg(tm) {
  if (!tm || !tm.source) return '';
  const latest = (META.patches || []).filter((p) => !p.start || p.start <= Date.now()).map((p) => p.patch || p).filter(Boolean).sort((a, b) => { const [a1, a2] = a.split('.').map(Number), [b1, b2] = b.split('.').map(Number); return b1 - a1 || b2 - a2; })[0];
  if (tm.stale && tm.stale.length) return `시너지 표가 경기 기록과 잘 안 맞아 (${tm.stale.slice(0, 4).join(', ')}). 패치로 시너지가 바뀐 것 같아서 표를 새로 읽어 와야 해. 그 전까지 이 시너지는 기록과 덜 맞을 수 있어.`;
  if (latest && tm.sourcePatch && latest !== tm.sourcePatch && latest.split('.')[0] === tm.sourcePatch.split('.')[0]) return `시너지 표는 패치 ${tm.sourcePatch} 기준이야. 지금 최신은 ${latest}라서 바뀐 시너지가 있으면 표를 새로 읽어 와야 해.`;
  return '';
}

// ---------- Blitz 덱 짝짓기 ----------
// 우리 덱 ↔ Blitz 덱: 핵심 유닛(등장률 50% 이상) 겹침(자카드) + 캐리가 같으면 가산, BZ_MATCH 이상만
//  bzMin: 이 판수보다 적은 보드는 안 씀 (덱에 따라 레벨별 보드가 몇 판뿐인 것도 있음)
const BZC = { match: 0.45, bzMin: 10, hero: 0.2, noCarry: 0.6, approxIn: 0.7, approxJ: 0.4, fit: 0.8 };
let BZMAP = new Map();
// BZMAP·BZN을 만든 Blitz 데이터의 받은 시각(BZ.t)과 챔피언 목록. 바뀌면 다시 만듦
//  (lib/blitz.js가 하루 지나면 뒤에서 새로 받아서, 다음에 불러온 BZ는 t가 다름)
let lastBzT = null, lastBzChamps = null;
let BZN = null, bzChampIds = null; // 우리 챔피언 id로 맞춘 Blitz 덱 목록 · 챔피언 id Set
// Blitz 유닛 id → 우리 챔피언 id. 표기가 다른 것(DA_Ahri19 ↔ DA_19_Ahri, DA_SeraphineIndie19 ↔ DA_Seraphine19_Indie)은
//  DA_·19·_를 뗀 이름으로 맞춤. 챔피언 목록에 없는 것(소환물 등, 예: DA_Demonvision19_InfernalIdol)은 null
const bzKey = (id) => String(id).replace(/^DA_|19|_/g, '').toLowerCase();
function bzNorm() {
  const byKey = new Map(CHAMPS.map((x) => [bzKey(x.id), x.id]));
  const to = (id) => (bzChampIds.has(id) ? id : byKey.get(bzKey(id)) || null);
  const uniq = (arr) => [...new Set((arr || []).map(to).filter(Boolean))];
  const pos = (p) => { const o = {}; Object.entries(p || {}).forEach(([k, v]) => { const id = to(k); if (id) o[id] = v; }); return o; };
  // 소환물을 빼면 똑같아지는 보드는 합침 (판수 더하고 평균 등수는 판수 가중)
  const boards = (arr) => {
    const m = new Map();
    (arr || []).forEach((b) => {
      const u = uniq(b.u), k = u.slice().sort().join(','), p = m.get(k);
      // 배치는 판수 많은 쪽 것
      if (p) { if (b.n > p.n) p.p = pos(b.p); p.avg = (p.avg * p.n + b.avg * b.n) / (p.n + b.n); p.n += b.n; } else m.set(k, { ...b, u, p: pos(b.p) });
    });
    return [...m.values()];
  };
  const byLv = (o) => { const r = {}; Object.entries(o || {}).forEach(([k, v]) => (r[k] = boards(v))); return r; };
  return BZ.comps.map((c) => ({
    ...c, units: uniq(c.units), carry: uniq(c.carry), pos: pos(c.pos), levels: byLv(c.levels), stages: byLv(c.stages), early: boards(c.early),
    holders: (c.holders || []).map((h) => ({ ...h, end: to(h.end), early: to(h.early) })).filter((h) => h.end && h.early),
  }));
}
function bzOf(c) {
  if (!BZ || !BZ.comps) return null;
  if (BZ.t !== lastBzT || CHAMPS !== lastBzChamps) {
    BZMAP.clear(); lastBzT = BZ.t; lastBzChamps = CHAMPS;
    // 챔피언 목록을 아직 못 받았으면 그대로 씀 (받으면 CHAMPS가 바뀌어서 다시 맞춤)
    bzChampIds = CHAMPS.length ? new Set(CHAMPS.map((x) => x.id)) : null;
    BZN = bzChampIds ? bzNorm() : BZ.comps;
  }
  if (BZMAP.has(c.key)) return BZMAP.get(c.key);
  const isChamp = (id) => !bzChampIds || bzChampIds.has(id);
  const A = new Set(c.core.filter((u) => u.rate >= 0.5 && isChamp(u.id)).map((u) => u.id));
  let best = null, bv = 0;
  BZN.forEach((b) => {
    const B = new Set(b.units);
    const inter = [...A].filter((id) => B.has(id)).length;
    const j = inter / (new Set([...A, ...B]).size || 1), sameCarry = b.carry.includes(c.carryId);
    // 캐리가 Blitz 덱 핵심 캐리에 없으면 유닛이 많이 겹칠 때만 (콜라보 트페 → 하트스틸 아펠리오스 같은 엉뚱한 짝 막기)
    if (!sameCarry && j < BZC.noCarry) return;
    const v = j + (sameCarry ? 0.15 : 0);
    // 영웅 증강 덱(이름에 _HeroAugment)은 그 증강이 나와야 가는 덱이라 일반 빌드업으로 안 맞음 → 감점
    //  비슷하면 판수 많은 덱 (151판 +0.07 · 1만 판 +0.12)
    const adj = v - (/_HeroAugment/.test(b.name) ? BZC.hero : 0) + 0.03 * Math.log10((b.games || 0) + 1);
    if (v >= BZC.match && adj > bv) { bv = adj; best = b; }
  });
  let r = best;
  // 짝이 없으면: 특수 해금 유닛(스미치·소나·내셔 등)을 빼고 가장 비슷한 Blitz 덱 (Blitz는 해금 덱을 분석 목록에 안 넣음)
  //  해금 전까지는 그 덱으로 굴러가니까 빌드업 참고용. 나머지 핵심 유닛의 BZC.approxIn 이상이 들어 있고 겹침 BZC.approxJ 이상
  //  영웅 증강 덱은 뺌, 비슷하면 판수 많은 덱. approx 표시를 붙여 화면에 "비슷한 덱 기록"으로 보여 줌
  if (!r) {
    const core = c.core.filter((u) => u.rate >= 0.5 && isChamp(u.id));
    const hard = core.filter((u) => u.unlock && u.unlock.hard);
    const A2 = new Set(core.filter((u) => !(u.unlock && u.unlock.hard)).map((u) => u.id));
    let av = 0;
    if (hard.length && A2.size >= 4) BZN.forEach((b) => { // 해금 덱만 (해금 없는 덱에 쓰면 엉뚱한 짝이 돌아옴)
      if (/_HeroAugment/.test(b.name)) return;
      const B = new Set(b.units), inter = [...A2].filter((id) => B.has(id)).length;
      const inR = inter / A2.size, j = inter / (new Set([...A2, ...B]).size || 1);
      if (inR < BZC.approxIn || j < BZC.approxJ) return;
      const v = inR + j + 0.03 * Math.log10((b.games || 0) + 1);
      if (v > av) { av = v; r = { ...b, approx: hard.map((u) => u.name) }; }
    });
  } else {
    // 짝은 맞아도 핵심 해금 유닛이 그 Blitz 덱에 없으면 같은 "비슷한 덱 기록" 표시 (해금 전 보드라서)
    //  아리 id를 맞추면서(bzNorm) 안무가 내셔·아리 같은 해금 덱이 정식 짝으로 잡혀도 설명이 남게
    const miss = c.core.filter((u) => u.rate >= 0.5 && u.unlock && u.unlock.hard && !r.units.includes(u.id));
    if (miss.length) r = { ...r, approx: miss.map((u) => u.name) };
  }
  // 마지막 확인: 우리 덱 핵심 유닛(등장 50% 이상)의 BZC.fit 이상이 그 Blitz 덱 최종 보드에 있어야 짝으로 씀
  //  (해금 덱의 "비슷한 덱"은 해금 유닛은 빼고 셈). 안 맞으면 Blitz 없이 우리 기록으로
  //  예: 재즈 스미치 덱이 이온 스파크 징크스 덱으로, 이온 스파크 자야·징크스가 자야·문도 덱으로 잡히던 것
  if (r) {
    const fin = new Set(r.pos && Object.keys(r.pos).length ? Object.keys(r.pos) : r.units);
    const mine = c.core.filter((u) => u.rate >= 0.5 && isChamp(u.id) && !(r.approx && u.unlock && u.unlock.hard));
    if (mine.length && mine.filter((u) => fin.has(u.id)).length / mine.length < BZC.fit) r = null;
  }
  BZMAP.set(c.key, r);
  return r;
}
// Blitz 짝이 없는 덱의 레벨별 보드: 모든 Blitz 덱의 그 레벨 보드 중 우리 덱 유닛이 가장 많은 것 하나
//  4~7레벨만 (8레벨부터는 완성 보드와 가까워야 하는데 다른 덱의 보드라 안 맞음). 영웅 증강 덱은 뺌
//  보드의 절반 이상이 우리 덱에 자주(POOL.keep 이상) 나오는 유닛이어야 함. 그런 보드가 없는 레벨은 비움
//  돌려주는 것: [{ lv, b: 보드, from: 그 보드를 쓴 Blitz 덱, temp: 우리 덱에서 잘 안 쓰는 유닛 id }]
const POOL = { lvs: [4, 5, 6, 7], keep: 0.3, half: 0.5, minN: 100 };
function bzPool(c) {
  if (!BZN || !c.units) return [];
  const rate = (id) => c.units[id] || 0;
  return POOL.lvs.map((lv) => {
    let best = null, bv = 0;
    BZN.forEach((d) => {
      if (/_HeroAugment/.test(d.name)) return;
      ((d.levels || {})[lv] || []).forEach((b) => {
        if (b.n < POOL.minN || b.u.length < lv - 1) return;
        const temp = b.u.filter((id) => rate(id) < POOL.keep);
        if (1 - temp.length / b.u.length < POOL.half) return;
        // 유닛 등장률 평균 + 판수 많은 쪽 조금 가산
        const v = b.u.reduce((s, id) => s + rate(id), 0) / b.u.length + 0.03 * Math.log10(b.n);
        if (v > bv) { bv = v; best = { lv, b, from: d, temp }; }
      });
    });
    return best;
  }).filter(Boolean);
}
// 최종 캐리 템을 초반에 누가 들었나 (Blitz): 가장 많은 기록 하나. 빌드업 탭(tier.js)에 씀
//  n이 BZC.bzMin(보드와 같은 기준) 미만이면 low: "판수 적음"을 붙여 보여 줌
function bzHolder(c) {
  const B = bzOf(c); if (!B || !B.holders) return null;
  const h = B.holders.filter((x) => x.end === c.carryId).sort((a, b) => b.n - a.n)[0];
  return h ? { id: h.early, name: (CHAMPS.find((x) => x.id === h.early) || { name: h.early }).name, n: h.n, low: h.n < BZC.bzMin } : null;
}
