// 덱 통계표와 덱 상세
// 모든 파일이 같은 전역 범위를 씀 (index.html의 순서대로 불러옴: core → trend → tier → units → blitz → traits → collect → start)
'use strict';

// ---------- 통계표 ----------
// 제목 줄을 누르면 그 값으로 정렬 (같은 걸 또 누르면 거꾸로). dir = 처음 눌렀을 때 방향 (1 = 작은 값부터)
const SORTS = {
  avg: { val: (c) => c.avg, dir: 1 }, top4: { val: (c) => c.top4, dir: -1 }, win: { val: (c) => c.win, dir: -1 },
  chg: { val: (c) => { const x = changeOf(c); return x && x.d; }, dir: 1 }, pick: { val: (c) => c.pick, dir: -1 }, n: { val: (c) => c.n, dir: -1 }, mine: { val: (c) => (c.mine ? c.mine.avg : null), dir: 1 }
};
let sortKey = 'avg', sortDir = 1;

// 랭크: 실제 평균 등수로 줄 세우고, 값이 크게 벌어지는 곳에서 6칸으로 자름 (보정 없음)
//  경계는 100판 넘는 덱으로만 정함 (판수 적은 덱의 튀는 평균이 경계를 흔들지 않게). 100판 안 되는 덱은 그 경계로 글자만 붙임
const TIERS = ['S+', 'S', 'A', 'B', 'C', 'D'];
const TIER_CLS = { 'S+': 't-Sp', S: 't-S', A: 't-A', B: 't-B', C: 't-C', D: 't-D' };
const TIER_N = 100, TIER_FIXED = [3.7, 3.95, 4.2, 4.45, 4.7]; // 덱이 너무 적어 못 자를 때 쓰는 경계
// 1차원 자연 구간: 정렬된 값을 k칸으로 나눌 때 칸 안 흩어짐(분산 합)이 가장 작은 경계 (동적 계획법)
function naturalBreaks(vals, k) {
  const n = vals.length;
  const s1 = [0], s2 = [0];
  vals.forEach((v) => { s1.push(s1[s1.length - 1] + v); s2.push(s2[s2.length - 1] + v * v); });
  const cost = (i, j) => { const a = s1[j] - s1[i]; return s2[j] - s2[i] - (a * a) / (j - i); };
  const D = Array.from({ length: k + 1 }, () => new Array(n + 1).fill(Infinity));
  const B = Array.from({ length: k + 1 }, () => new Array(n + 1).fill(0));
  D[0][0] = 0;
  for (let g = 1; g <= k; g++) for (let j = g; j <= n; j++) for (let i = g - 1; i < j; i++) {
    const v = D[g - 1][i] + cost(i, j);
    if (v < D[g][j]) { D[g][j] = v; B[g][j] = i; }
  }
  const ends = [];
  for (let g = k, j = n; g > 0; g--) { ends.unshift(j); j = B[g][j]; }
  return ends; // 칸마다 끝 인덱스 (안 포함)
}
// 해금 덱: 특수 해금 유닛이 거의 모든 판에 있거나 캐리인 덱. 해금에 성공한 판만 기록에 남아 평균이 좋게 나와서,
//  랭크를 매기지 않고 표 맨 아래에 따로 묶음 (평균 등수는 그대로). 해금 유닛이 가끔 끼는 덱은 보통 덱으로 봄
const UNLOCK = '해금', UNLOCK_RATE = 0.9;
const isUnlockDeck = (c) => (c.hardUnlocks || []).some((h) => { const u = c.core.find((x) => x.id === h.id); return h.id === c.carryId || (u && u.rateAll >= UNLOCK_RATE); });
let tierFor = null, tierCuts = TIER_FIXED;
function tierOf(c) {
  if (isUnlockDeck(c)) return UNLOCK;
  if (tierFor !== stats) {
    tierFor = stats;
    let v = [];
    const ranked = stats.comps.filter((x) => !isUnlockDeck(x));
    for (let n = TIER_N; n >= 10 && v.length < 12; n /= 2) v = ranked.filter((x) => x.n >= n).map((x) => x.avg).sort((a, b) => a - b);
    tierCuts = v.length < 12 ? TIER_FIXED : naturalBreaks(v, TIERS.length).slice(0, -1).map((e) => (v[e - 1] + v[e]) / 2);
  }
  const t = tierCuts.findIndex((x) => c.avg <= x);
  return TIERS[t < 0 ? TIERS.length - 1 : t];
}
function tierLetter(t, cls) {
  if (t === UNLOCK) return el('span', `${cls} t-U`, UNLOCK);
  const e = el('span', `${cls} ${TIER_CLS[t]}`, t[0]);
  if (t === 'S+') e.append(el('small', null, '+'));
  return e;
}
// 값이 없는 줄은 늘 맨 아래, 값이 같으면 판수 많은 것 먼저
const sortRows = (list, val, dir) => list.sort((a, b) => { const x = val(a), y = val(b); return (x == null) - (y == null) || (x == null ? 0 : (x - y) * dir) || b.n - a.n; });
function markSort(btns, key, dir) {
  btns.forEach((b) => {
    const on = b.dataset.sort === key;
    b.classList.toggle('on', on);
    b.dataset.dir = on ? (dir > 0 ? '▲' : '▼') : '';
  });
}
const deckHeads = document.querySelectorAll('#board .colhead [data-sort]');
deckHeads.forEach((b) => (b.onclick = () => {
  const k = b.dataset.sort;
  sortDir = k === sortKey ? -sortDir : SORTS[k].dir;
  sortKey = k; openKey = null; renderBoard(); $('board').scrollTop = 0;
}));

function renderBoard() {
  const s = stats;
  const empty = !s || !s.games;
  $('empty').hidden = !empty;
  $('board').hidden = empty;
  if (empty) return;

  let list = s.comps.slice();
  if (f.style) list = list.filter((c) => c.style && c.style.kind === f.style);
  if (f.search) {
    const q = f.search;
    list = list.filter((c) => c.name.includes(q) || c.core.some((u) => u.name.includes(q)) || c.traits.some((t) => t.name.includes(q)));
  }
  const bands = $('bands'); bands.replaceChildren();
  $('board').classList.toggle('has-mine', !!s.mine);
  if (daysNote()) bands.append(el('p', 'note', daysNote()));
  const ms = $('mysum'); ms.hidden = !s.mine;
  if (s.mine) {
    ms.replaceChildren();
    ms.append('내 경기 ', el('b', null, `${fmt(s.mine.n)}판`), ` · 평균 `, el('b', null, `${s.mine.avg.toFixed(2)}등`), ` · TOP4 ${pct(s.mine.top4)} · 오른쪽 "나" 열이 그 덱을 했을 때 내 평균 등수야 (메타보다 0.3등 이상 좋으면 초록, 나쁘면 빨강).`);
  }
  // 다른 탭에서 연 덱이 지금 조건(패치·최소 판수·티어)에 없으면 알려줌
  if (openKey && !list.some((c) => c.key === openKey)) {
    bands.append(el('p', 'note warnnote', '연 덱이 지금 조건(패치·최소 판수·로비 티어)에서는 판수가 모자라 표에 없어. 패치를 "전체"로 바꾸거나 최소 판수를 낮춰 봐.'));
    openKey = null;
  }
  if (!list.length) bands.append(el('p', 'foot', f.search ? `"${f.search}"이 들어간 덱이 없어.` : '조건에 맞는 덱이 없어. 최소 판수를 낮추거나 서버를 더 골라봐.'));

  sortRows(list, SORTS[sortKey].val, sortDir);
  markSort(deckHeads, sortKey, sortDir);
  // 평균 등수 순이면 랭크별로 묶고, 다른 순서면 줄마다 평균 등수 옆에 글자만
  $('board').classList.toggle('grouped', sortKey === 'avg');
  if (sortKey !== 'avg') list.forEach((c) => bands.append(compRow(c)));
  else [...(sortDir > 0 ? TIERS : TIERS.slice().reverse()), UNLOCK].forEach((t) => {
    const rows = list.filter((c) => tierOf(c) === t);
    if (!rows.length) return;
    const band = el('section', 'band'), cell = el('div', `band-tier ${TIER_CLS[t] || 't-U'}`), body = el('div', 'band-rows');
    const avgs = rows.map((c) => c.avg), lo = Math.min(...avgs).toFixed(2), hi = Math.max(...avgs).toFixed(2);
    cell.append(tierLetter(t, 'band-letter'), el('span', 'band-range', lo === hi ? lo : `${lo}~${hi}`));
    cell.dataset.tip = `${t} · 평균 ${lo}~${hi}등 · ${rows.length}개`;
    cell.dataset.sub = t === UNLOCK ? '해금에 성공한 판만 기록에 남아서 평균이 좋게 나와. 그래서 랭크를 안 매기고 따로 뒀어' : '실제 평균 등수로 줄 세우고, 값이 크게 벌어지는 곳에서 잘랐어';
    rows.forEach((c) => body.append(compRow(c)));
    band.append(cell, body);
    bands.append(band);
  });

  const bandName = { apex: '챌·그마 로비', master: '마스터 로비', diamond: '다이아 로비' }[f.band] || '모든 티어';
  if (openKey) setTimeout(() => { const o = document.querySelector('.comp.open'); if (o) o.scrollIntoView({ block: 'start' }); }, 0);
  $('foot').textContent = `경기 ${fmt(s.games)}판, 보드 ${fmt(s.boards)}개 기준 · ${s.filters && s.filters.days ? `최근 ${s.filters.days}일` : '전체 기간'} · 시즌 ${s.set}${s.patch ? ` · 패치 ${s.patch}` : ' · 전체 패치'} · ${bandName}. 로비 티어는 그 경기를 어느 티어 플레이어를 통해 받았는지 기준이야. 패치는 경기 날짜와 패치 일정표로 나눠 (경기 기록에 게임 버전이 비어 있어서). 숫자는 보정 없이 모은 판 그대로고, 랭크는 그 평균 등수로 줄 세워서 값이 크게 벌어지는 곳에서 잘랐어 (판수가 적은 덱은 운이 많이 섞여). 소나·내셔 남작처럼 특수 해금 유닛이 꼭 있어야 하는 덱은 성공한 판만 남아서 랭크 없이 맨 아래에 따로 뒀어. 덱은 보드의 유닛 구성이 비슷한 판끼리 묶어서 나눠 (등수는 안 봄).${s.sold ? ` 막판에 유닛을 거의 다 팔아서 어느 덱인지 알 수 없는 보드 ${fmt(s.sold)}개(${pct(s.sold / s.boards, 1)})는 덱 성적에서 뺐어.` : ''} 덱 이름은 아이템이 제일 많은 유닛과 가장 크게 켠 시너지로 붙였어.`;
}

function unlockPill(c) {
  const p = el('span', 'stylepill hardpill', '해금 필요');
  p.dataset.tip = `특수 해금 유닛: ${c.hardUnlocks.map((u) => u.name).join(', ')}`;
  p.dataset.sub = '해금한 판만 기록에 남아서 실제보다 성적이 좋아 보일 수 있어';
  p.dataset.sub2 = c.hardUnlocks.map((u) => `${u.name}: ${u.cond}`).join(' / ');
  return p;
}
function emblemPills(c) {
  return (c.needEmblems || []).map((e) => {
    const p = el('span', 'stylepill embpill' + (e.must ? ' must' : ''), `${e.name.replace(/ 상징$/, '')} 상징 ${e.must ? '필요' : '추천'}`);
    p.dataset.tip = `${e.name} · ${pct(e.rate)} 판에서 씀`;
    const bits = [];
    if (e.recipe) bits.push(`조합: ${e.recipe.join(' + ')}`);
    if (e.delta != null) bits.push(`있으면 ${signed(e.delta)}등`);
    if (bits.length) p.dataset.sub = bits.join(' · ');
    return p;
  });
}
function myCell(c) {
  const d = el('div', 'stat me-col');
  if (c.mine) {
    const diff = c.mine.avg - c.avg;
    d.append(el('b', 'myavg' + (diff <= -0.3 ? ' good' : diff >= 0.3 ? ' bad' : ''), c.mine.avg.toFixed(1)), el('small', null, `${c.mine.n}판`));
    d.title = `나 ${c.mine.avg.toFixed(2)}등 (${c.mine.n}판) · 메타 ${c.avg.toFixed(2)}등`;
  } else d.textContent = '-';
  return d;
}
function compRow(c) {
  const wrap = el('article', 'comp' + (openKey === c.key ? ' open' : ''));
  const row = el('div', 'crow');
  row.tabIndex = 0;
  const lead = el('div', 'lead'); lead.append(hex(c.carry || c.name, c.carryImg, c.carryCost, true, c.carryStar3));
  // 캐리가 주로 끼는 3템
  const carryU = c.core.find((u) => u.id === c.carryId);
  if (carryU && carryU.items && carryU.items.length) {
    const li = el('div', 'leaditems'); const mi = mainItems(carryU);
    mi.forEach((it) => li.append(icon(it.img, it.name)));
    lead.append(li);
  }
  const nm = el('div', 'cname');
  const title = el('b', null, c.name); title.title = c.name;
  // 이름 옆 배지는 하나만: 해금 필요 > 상징 필요. 나머지(덱 방식·시너지·상징 추천)는 아랫줄 글자로
  const line = el('div', 'cline'); line.append(title);
  const mustEmb = (c.needEmblems || []).filter((e) => e.must);
  if (c.hardUnlocks && c.hardUnlocks.length) line.append(unlockPill(c));
  else if (mustEmb.length) line.append(emblemPills({ needEmblems: mustEmb })[0]);
  const sub = el('div', 'csub');
  const sp = stylePill(c); sp.className = 'cs-style ' + (c.style ? c.style.kind : '');
  if (sp.textContent) sub.append(sp);
  c.traits.slice(0, 3).forEach((t) => { const x = el('span', 'cs-t', `${t.short || t.name} `); x.append(el('b', null, String(t.units))); sub.append(x); });
  const recEmb = (c.needEmblems || []).filter((e) => !e.must);
  if (recEmb.length) title.dataset.sub = `${recEmb.map((e) => e.name).join('·')} 추천 (아이템 탭)`;
  title.dataset.tip = c.name; title.removeAttribute('title');
  nm.append(line, sub);
  const units = el('div', 'cunits');
  c.core.filter((u) => u.id !== c.carryId).forEach((u) => {
    const h = hex(u.name, u.img, u.cost, false, u.star3);
    if (u.flex) h.classList.add('opt');
    h.dataset.sub = `등장 ${pct(u.rateAll)}${u.star3 >= 0.05 ? ` · 3성 ${pct(u.star3)}` : ''}${u.flex ? ' · 바뀌는 자리' : ''}`;
    // 유닛 밑에 주로 끼는 템 (유닛 표와 같은 기준: 템 받는 판 30% 이상). 템 없는 유닛도 같은 높이로 줄 맞춤
    const cu = el('div', 'cu'), it = el('div', 'cu-it');
    if (!u.flex && u.itemRate >= 0.3 && u.items && u.items.length) mainItems(u).forEach((x) => it.append(icon(x.img, x.name)));
    cu.append(h, it);
    units.append(cu);
  });
  const avg = el('div', 'avg' + (c.avg <= 4.0 ? ' good' : c.avg >= 4.8 ? ' bad' : ''), c.avg.toFixed(2));
  if (sortKey !== 'avg') avg.prepend(tierLetter(tierOf(c), 'rowtier'));
  const nCell = el('div', 'stat ncell', fmt(c.n));
  if (c.mixed) {
    nCell.append(el('small', 'lowtag', '섞인 덱'));
    nCell.dataset.tip = '판의 절반 넘게 나오는 유닛이 3명도 안 돼. 여러 덱 판이 한데 모인 거야';
  }
  if (c.missed) { nCell.dataset.tip = `${c.key.startsWith('R|') ? '중심 유닛 ' : ''}3성을 못 띄운 판 ${fmt(c.missed)}판(${pct(c.missed / c.n)}) 포함`; nCell.dataset.sub = '유닛 구성과 템이 이 리롤 덱과 같은 판이야'; }
  row.append(lead, nm, units, avg,
    el('div', 'stat', pct(c.top4)), el('div', 'stat', pct(c.win)), el('div', 'stat', pct(c.pick, c.pick < 0.001 ? 2 : 1)), nCell, changeCell(c), myCell(c));
  const toggle = () => { openKey = openKey === c.key ? null : c.key; renderBoard(); };
  row.onclick = toggle;
  row.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } };
  wrap.append(row);

  const d = el('div', 'detail');
  if (openKey === c.key) buildDetail(d, c);
  wrap.append(d);
  return wrap;
}
const avgTxt = (v) => (v == null ? '-' : v.toFixed(2));
const avgCls = (v) => (v == null ? '' : v <= 4.0 ? ' good' : v >= 4.8 ? ' bad' : '');
function section(title, sub) {
  const sec = el('section', 'dsec');
  const h = el('h4', null, title); if (sub) h.append(el('small', null, sub));
  sec.append(h); return sec;
}

let detailTab = 'sum';
const signed = (v) => (v == null ? '-' : `${v > 0 ? '+' : ''}${v.toFixed(2)}`);
// 평균 등수 차이: 음수(등수가 낮아짐)가 좋은 것
const deltaCls = (v) => (v == null ? '' : v <= -0.25 ? ' good' : v >= 0.25 ? ' bad' : '');
function deltaEl(v, unit = '등') {
  const e = el('span', 'dv' + deltaCls(v), v == null ? '-' : `${signed(v)}${unit}`);
  return e;
}
function bar2(rate) { const t = el('div', 'track'); const i = el('i'); i.style.width = Math.min(100, Math.round(rate * 100)) + '%'; t.append(i); return t; }

function buildDetail(d, c) {
  // 탭
  const tabs = el('div', 'dtabs');
  // 유닛·아이템 탭은 빌드업과 합침 (배치판 유닛 아래에 템, 그 아래 유닛 표)
  const list = [['sum', '요약'], ['trend', '추세'], ['build', '빌드업·아이템'], ['vs', '상대']];
  if (c.mine) list.push(['me', `나 (${c.mine.n}판)`]);
  if (detailTab === 'item' || detailTab === 'unit') detailTab = 'build';
  if (!list.some(([k]) => k === detailTab)) detailTab = 'sum';
  list.forEach(([k, t]) => {
    const b = el('button', 'dtab' + (detailTab === k ? ' on' : ''), t);
    b.onclick = (e) => { e.stopPropagation(); detailTab = k; const nd = el('div', 'detail'); buildDetail(nd, c); d.replaceWith(nd); };
    tabs.append(b);
  });
  const meta = el('div', 'dmeta');
  meta.append(`평균 ${c.avg.toFixed(2)}등 ±${c.ci.toFixed(2)}`, el('small', null, ' (95% 범위, 판수가 적으면 넓어져)'));
  // 덱 코드 복사: 게임 팀 플래너에 붙여 넣는 코드. 핵심 유닛(등장 50% 이상, 많이 나오는 순, 캐리는 꼭) 최대 10명
  if (ipc.deckCode) {
    const cb = el('button', 'codebtn', '덱 코드 복사');
    cb.dataset.tip = '롤체 팀 플래너에 붙여 넣으면 이 덱이 들어가';
    cb.onclick = async (e) => {
      e.stopPropagation();
      const core = c.core.filter((u) => u.rate >= 0.5).sort((x, y) => (y.id === c.carryId) - (x.id === c.carryId) || y.rate - x.rate).slice(0, 10).map((u) => u.id);
      if (c.carryId && !core.includes(c.carryId)) { core.unshift(c.carryId); core.length = Math.min(core.length, 10); }
      cb.textContent = '만드는 중…'; cb.disabled = true;
      let r;
      try { r = await ipc.deckCode(core, (stats && (stats.set || stats.latestSet)) || 19); } catch (err) { r = { error: err.message }; }
      cb.disabled = false;
      cb.textContent = r && r.code ? '복사됨 ✓' : '복사 못 함';
      cb.dataset.tip = r && r.code ? r.code : (r && r.error) || '코드를 못 만들었어';
      cb.classList.toggle('bad', !(r && r.code));
      setTimeout(() => { cb.textContent = '덱 코드 복사'; cb.classList.remove('bad'); }, r && r.code ? 2000 : 6000);
    };
    meta.prepend(cb);
  }
  const head = el('div', 'dhead'); head.append(tabs, meta);
  d.append(head);
  const body = el('div', 'dbody');
  ({ sum: tabSummary, trend: tabTrend, build: tabBuild, vs: tabVs, me: tabMe })[detailTab](body, c);
  d.append(body);
}

function tabSummary(body, c) {
  const top = el('div', 'dgrid three');
  // 등수 분포
  const pd = section('등수 분포');
  const bars = el('div', 'placebars');
  const maxP = Math.max(...c.place, 0.01);
  c.place.forEach((v, i) => {
    const col = el('div', 'pb' + (i < 4 ? ' up' : ' down'));
    const pbar = el('div', 'pbar'); const bi = el('i'); bi.style.height = Math.round((v / maxP) * 100) + '%'; pbar.append(bi);
    col.append(el('span', 'pv', pct(v)), pbar, el('span', 'pl', `${i + 1}등`));
    bars.append(col);
  });
  pd.append(bars);
  // 레벨 + 탈락 시점
  const lv = section('최종 레벨별 성적');
  c.levels.forEach((x) => {
    const r = el('div', 'lvrow');
    r.append(el('span', 'lvn', `${x.level}레벨`), bar2(x.rate), el('span', 'pc', pct(x.rate)), el('span', 'av' + avgCls(x.avg), avgTxt(x.avg)));
    lv.append(r);
  });
  if (c.deathN >= 5) {
    lv.append(el('h4', null, '4등 밖으로 떨어질 때'));
    c.death.forEach((x) => {
      const r = el('div', 'lvrow');
      r.append(el('span', 'lvn', `${x.stage}스테이지`), bar2(x.n / c.deathN), el('span', 'pc', pct(x.n / c.deathN)), el('span', null, ''));
      lv.append(r);
    });
  }
  // 서버별
  const sv = section('서버별 평균 등수', '가운데 선이 4.5등');
  c.plat.forEach((p) => {
    const r = el('div', 'srv');
    const sc = el('div', 'scale'); const mark = el('i');
    mark.style.left = `calc(${((Math.min(8, Math.max(1, p.avg)) - 1) / 7) * 100}% - 2px)`; sc.append(mark);
    r.append(el('span', null, LABEL[p.platform] || p.platform), sc, el('span', 'v', p.avg.toFixed(2)));
    r.title = `${fmt(p.n)}판`;
    sv.append(r);
  });
  top.append(pd, lv, sv);

  const bot = el('div', 'dgrid three');
  // 경합
  const ct = section('경합', '같은 로비에 같은 덱이 더 있을 때');
  ['나 혼자', '1명 더', '2명 이상 더'].forEach((lab, i) => {
    const x = c.contest[i];
    const r = el('div', 'lvrow');
    r.append(el('span', 'lvn', lab), bar2(x.rate), el('span', 'pc', x.n ? `${fmt(x.n)}판` : '-'), el('span', 'av' + avgCls(x.avg), avgTxt(x.avg)));
    ct.append(r);
  });
  const solo = c.contest[0], duo = c.contest[1];
  ct.append(el('p', 'note', solo.avg != null && duo.n >= 5 ? `한 명 겹치면 평균 ${signed(duo.avg - solo.avg)}등` : '겹친 판이 아직 적어서 비교하기 어려워.'));
  // 시너지 단계
  const ts = section('시너지 단계별 성적', '어디까지 올리면 좋은지');
  c.traits.slice(0, 3).forEach((t) => {
    const line = el('div', 'tierline');
    line.append(el('span', 'tl-name', t.short || t.name));
    const steps = el('div', 'tl-steps');
    t.tiers.forEach((x) => {
      const st = el('span', 'tl-step' + avgCls(x.avg), `${x.units}`);
      st.append(el('small', null, x.avg.toFixed(2)));
      st.dataset.tip = `${t.name} ${x.units}`; st.dataset.sub = `${pct(x.rate)} 판 · 평균 ${x.avg.toFixed(2)}등`;
      steps.append(st);
    });
    line.append(steps);
    ts.append(line);
  });
  // 기타 수치
  const ex = section('그 밖에');
  ex.append(kv('평균 최종 레벨', c.level.toFixed(1)));
  ex.append(kv('판수', `${fmt(c.n)}판 (픽률 ${pct(c.pick, c.pick < 0.001 ? 2 : 1)})`));
  if (c.dmg != null) ex.append(kv('플레이어에게 준 피해량', fmt(Math.round(c.dmg))));
  if (c.elim != null) ex.append(kv('처치한 플레이어', c.elim.toFixed(2) + '명'));
  if (c.goldOut != null) ex.append(kv('4등 밖일 때 남긴 골드', Math.round(c.goldOut) + '골드'));
  bot.append(ct, ts, ex);
  body.append(top, bot);
  // 비슷해서 이 덱으로 묶인 원래 덱들 (캐리·주 시너지만 달랐던 것)
  if (c.variants && c.variants.length > 1) {
    const vs = section('이 덱 안의 갈래', '유닛 구성이 비슷한데 캐리나 주 시너지가 달랐던 판들');
    const grid = el('div', 'variants');
    // 많은 갈래 8개만 (이 덱 판의 2% 이상, 10판 이상), 나머지는 한 줄로
    const shown = c.variants.filter((v) => v.n >= 10 && v.n / c.n >= 0.02).slice(0, 8);
    const rest = c.variants.filter((v) => !shown.includes(v));
    shown.forEach((v) => {
      const r = el('div', 'lvrow' + (v.main ? ' vmain' : ''));
      r.append(el('span', 'lvn', v.name), bar2(v.n / c.n), el('span', 'pc', `${fmt(v.n)}판`), el('span', 'av' + avgCls(v.avg), avgTxt(v.avg)));
      r.dataset.tip = v.name; r.dataset.sub = `${fmt(v.n)}판 · 평균 ${v.avg.toFixed(2)}등 · TOP4 ${pct(v.top4)}`;
      grid.append(r);
    });
    vs.append(grid);
    if (rest.length) vs.append(el('p', 'note', `그 밖에 판수 적은 갈래 ${rest.length}개 (${fmt(rest.reduce((k, v) => k + v.n, 0))}판)`));
    body.append(vs);
  }
}

// 유닛 하나의 아이템 표 + 자주 가는 3템 (유닛·아이템 탭에서 펼쳤을 때)
function itemPanel(u) {
  const card = el('div', 'ipanel');
  const tbl = el('div', 'itbl');
  const hh = el('div', 'itrow ithead'); ['', '아이템', '사용률', '끼면'].forEach((t) => hh.append(el('span', null, t))); tbl.append(hh);
  u.items.forEach((it) => {
    const r = el('div', 'itrow');
    const mid = el('div'); mid.append(el('div', 'nm', it.name));
    const rate = el('div', 'rt'); rate.append(bar2(it.rate), el('span', 'pc', pct(it.rate)));
    const dv = deltaEl(it.delta); dv.dataset.tip = '템 3개 낀 판끼리 비교: 이 템이 있을 때 평균 등수 차이'; dv.dataset.sub = it.delta == null ? '판수가 적어서 비교 안 함' : `이 템이 있는 3템 판 ${fmt(it.n3)}판 · 이 템을 낀 전체 판 ${fmt(it.n)}판 평균 ${avgTxt(it.avg)}등`;
    r.append(icon(it.img, it.name), mid, rate, dv);
    tbl.append(r);
  });
  card.append(tbl);
  if (u.sets && u.sets.length) {
    const sw = el('div', 'isets'); sw.append(el('h4', null, '자주 가는 3템'));
    u.sets.forEach((st) => {
      const r = el('div', 'setrow');
      const ics = el('span', 'seticons'); st.items.forEach((it) => ics.append(icon(it.img, it.name)));
      r.append(ics, el('span', 'pc', `${pct(st.rate)} · ${fmt(st.n)}판`), el('span', 'av' + avgCls(st.avg), avgTxt(st.avg)));
      sw.append(r);
    });
    card.append(sw);
  }
  return card;
}
function emblemSection(body, c) {
  if (!c.emblems.length) return;
  const em = section('상징', '그 상징이 있을 때 평균 등수 변화');
  const tbl = el('div', 'emtbl');
  c.emblems.forEach((e) => {
    const r = el('div', 'emrow');
    const who = e.holders.map((h) => `${h.name} ${pct(h.rate)}`).join(', ');
    const mid = el('div'); mid.append(el('div', 'nm', e.name), el('small', null, who ? `주로 ${who}` : ''));
    r.append(icon(e.img, e.name), mid, el('span', 'pc', `${pct(e.rate)} 판`), deltaEl(e.delta));
    tbl.append(r);
  });
  em.append(tbl);
  body.append(em);
}
// 유닛이 주로 끼는 템: 자주 가는 3템 조합이 있으면 그것, 없으면 사용률 높은 3개
function mainItems(u) {
  if (u.sets && u.sets.length && u.sets[0].rate >= 0.12) return u.sets[0].items;
  return (u.items || []).slice().sort((a, b) => b.rate - a.rate).slice(0, 3);
}

function tabUnits(body, c) {
  const sec = section('유닛·아이템', '"있으면"은 그 유닛이 보드에 있을 때와 없을 때 평균 등수 차이 · 템 받는 유닛은 눌러서 아이템 표 보기');
  const tbl = el('div', 'utbl');
  const hh = el('div', 'urow2 uhead'); ['', '유닛', '있으면', '별에 따라', '주로 끼는 템'].forEach((t) => hh.append(el('span', null, t))); tbl.append(hh);
  const rowOf = (u) => {
    const r = el('div', 'urow2' + (u.id === c.carryId ? ' carry' : '') + (u.flex ? ' flex' : ''));
    const nm = el('div', 'un'); nm.append(el('b', null, u.name), el('small', null, `등장 ${pct(u.rateAll)}${u.flex ? ' · 바뀌는 자리' : ''}`));
    if (u.unlock) nm.append(el('small', u.unlock.hard ? 'ulnote hard' : 'ulnote', `${u.unlock.hard ? '특수 해금' : '해금'}: ${u.unlock.cond}`));
    const imp = el('div'); imp.append(deltaEl(u.impact));
    if (u.impact == null) imp.dataset.tip = u.rate > 0.95 ? '거의 항상 들어가서 비교 불가' : '판수가 적어서 비교 안 함';
    // 별 비교: 1~3코는 3성 vs 2성, 4코 이상은 2성 vs 1성
    const st = el('div', 'stars2');
    const pair = u.cost <= 3 ? [[3, u.avgStar3], [2, u.avgStar2]] : [[2, u.avgStar2], [1, u.avgStar1]];
    pair.forEach(([k, v]) => {
      const n = u.nStar[k] || 0;
      const chip = el('span', 'sc' + avgCls(v), `${'★'.repeat(k)} ${n >= 3 ? avgTxt(v) : '-'}`);
      chip.dataset.tip = `${k}성일 때`; chip.dataset.sub = `${fmt(n)}판 · ${pct(n / Math.max(1, u.nStar[1] + u.nStar[2] + u.nStar[3]))}`;
      st.append(chip);
    });
    // 주로 끼는 템 아이콘 + 템 받는 판 비율
    const ir = el('div', 'uitems');
    const holds = !u.flex && u.itemRate >= 0.3 && u.items && u.items.length;
    if (holds) {
      const ics = el('span', 'seticons'); mainItems(u).forEach((it) => ics.append(icon(it.img, it.name)));
      ir.append(ics, el('small', null, `템 받는 판 ${pct(u.itemRate)}`), el('span', 'uexp', '▾'));
    } else ir.append(el('small', null, u.itemRate ? `템 받는 판 ${pct(u.itemRate)}` : '-'));
    r.append(hex(u.name, u.img, u.cost, false, u.star3), nm, imp, st, ir);
    if (!holds) return [r];
    // 눌러서 아이템 표 펼치기 (메인 캐리는 처음부터 펼침)
    const panel = itemPanel(u);
    r.classList.add('holds');
    const open = (on) => { r.classList.toggle('open', on); panel.hidden = !on; };
    open(u.id === c.carryId);
    r.onclick = (e) => { e.stopPropagation(); open(panel.hidden); };
    return [r, panel];
  };
  c.core.slice().sort((a, b) => (b.id === c.carryId) - (a.id === c.carryId) || b.itemRate - a.itemRate || b.rate - a.rate).forEach((u) => tbl.append(...rowOf(u)));
  if (c.flex.length) {
    const sep = el('div', 'usep', '다른 선택지 (보드에 없는 유닛 중 12% 이상)'); tbl.append(sep);
    c.flex.forEach((u) => tbl.append(...rowOf({ ...u, flex: true })));
  }
  sec.append(tbl);
  const hardHere = [...c.core, ...c.flex].filter((u) => u.unlock && u.unlock.hard);
  if (hardHere.length) sec.append(el('p', 'note warnnote', `${hardHere.map((u) => u.name).join(', ')}은(는) 해금한 판에서만 기록에 나와서 "있으면" 수치가 실제보다 좋게 보여. 해금 조건을 노릴 수 있을 때만 참고해.`));
  body.append(sec);
  emblemSection(body, c);
}

// 빌드업: 초반은 완성 보드에서 거꾸로 추정, 후반은 그 스테이지에서 게임이 끝난 실제 보드
// ---- 레벨별 보드 (Blitz.gg 기록) ----
// Blitz 앱 사용자들의 게임 중간 보드 (lib/blitz.js가 하루 한 번 받음). 우리 덱과는 blitz.js bzOf로 맞춤
//  레벨마다 판수 10판 이상인 보드 중 가장 많이 쓴 것 하나 + 같은 레벨에서 평균 등수가 가장 좋은 것(다르면)
// Blitz 배치판: 칸 0~27 = 7칸 × 4줄. Blitz 기록에서 탱커가 0~6, 캐리가 21~27이라 0~6(앞줄)을 위에 그림 (상대 쪽이 위)
//  pos = { 유닛 id: 칸 }, 줄마다 반 칸씩 엇갈림. carry에 든 유닛은 노란 테두리. 그릴 유닛이 없으면 null
//  itemsOf(id): 그 유닛 밑에 붙일 템 [{ img, name }] (큰 판만)
//  temp: 흐리게 그릴 유닛 id (나중에 빼는 임시 유닛)
function posBoard(pos, carry, small, itemsOf, temp) {
  const at = {};
  Object.entries(pos || {}).forEach(([id, i]) => { const u = CHAMPS.find((x) => x.id === id); if (u && i >= 0 && i < 28) at[i] = u; });
  if (!Object.keys(at).length) return null;
  const g = el('div', 'pboard' + (small ? ' sm' : ''));
  for (let r = 0; r < 4; r++) {
    const row = el('div', 'prow' + (r % 2 ? ' odd' : ''));
    for (let k = 0; k < 7; k++) {
      const u = at[r * 7 + k];
      if (!u) { row.append(el('span', 'pcell')); continue; }
      const h = hex(u.name, u.img, u.cost, false);
      if (!small) h.append(el('span', 'pname', u.name));
      const its = !small && itemsOf ? itemsOf(u.id) : [];
      if (its.length) { const ib = el('span', 'pitems'); its.forEach((it) => ib.append(icon(it.img, it.name))); h.append(ib); }
      if ((carry || []).includes(u.id)) h.classList.add('pcarry');
      if ((temp || []).includes(u.id)) h.classList.add('ptemp');
      row.append(h);
    }
    g.append(row);
  }
  return g;
}

// 유닛이 보통 서는 줄: Blitz 모든 덱 배치에서 그 유닛 줄(0 앞 ~ 3 뒤) 평균. 없으면 템으로 (방어템이 주 템이면 앞)
let rowCache = {}, rowCacheT = null; // Blitz 기록이 없으면(웹·오프라인) 빈 표 그대로
function usualRow(id, u) {
  if (rowCacheT !== (BZ && BZ.t)) {
    rowCacheT = BZ && BZ.t; rowCache = {};
    const list = typeof BZN !== 'undefined' && BZN ? BZN : (BZ && BZ.comps) || [];
    list.forEach((b) => Object.entries(b.pos || {}).forEach(([k, i]) => { const r = rowCache[k] || (rowCache[k] = { s: 0, n: 0 }); r.s += Math.floor(i / 7); r.n++; }));
  }
  const r = rowCache[id];
  if (r && r.n >= 3) return r.s / r.n;
  const top = u && u.items && u.items[0];
  return top && typeof TANK_ITEMS !== 'undefined' && TANK_ITEMS.has(top.name) ? 0 : 3;
}
const bzName = (B) => B.name.replace(/DA_|19/g, '').replace(/_HeroAugment/g, '(영웅 증강)');
// Blitz 짝이 없거나 안 맞는 덱: 우리 기록 핵심 유닛(등장 50% 이상, 최대 10명)으로 판을 그림
//  4~7레벨은 다른 Blitz 덱의 보드 중 이 덱 유닛이 가장 많은 것을 탭으로 붙임 (blitz.js bzPool)
//  앞(보통 1.5줄보다 앞에 서는 유닛)은 맨 앞줄, 나머지는 맨 뒷줄에 가운데부터. 줄이 차면 그 안쪽 줄로
function ourBoard(box, c) {
  const units = c.core.filter((u) => u.rate >= 0.5 && CHAMPS.some((x) => x.id === u.id)).sort((a, b) => b.rate - a.rate).slice(0, 10);
  if (!units.length) { box.replaceWith(el('p', 'note', '이 덱은 판을 그릴 핵심 유닛이 없어.')); return; }
  const ORDER = [3, 2, 4, 1, 5, 0, 6], rows = [[0, 1], [3, 2]];
  const used = new Set(), pos = {};
  const place = (id, front) => {
    for (const r of rows[front ? 0 : 1]) for (const k of ORDER) { const i = r * 7 + k; if (!used.has(i)) { used.add(i); pos[id] = i; return; } }
  };
  // 캐리 먼저 (뒷줄 가운데), 그다음 자주 나오는 순
  units.sort((a, b) => (b.id === c.carryId) - (a.id === c.carryId)).forEach((u) => place(u.id, u.id !== c.carryId && usualRow(u.id, u) < 1.5));
  const itemsOf = (id) => { const u = [...c.core, ...c.flex].find((x) => x.id === id); return u && u.itemRate >= 0.3 && u.items && u.items.length ? mainItems(u) : []; };
  const pool = typeof bzPool === 'function' ? bzPool(c) : [];
  const sec = section(pool.length ? '빌드업 (비슷한 보드로 추정)' : '배치 (우리 기록 · 자리 추정)', `${BZ ? 'Blitz엔 이 덱과 핵심 유닛이 잘 맞는 덱 기록이 없어서, ' : ''}${pool.length ? '레벨 탭은 다른 덱들이 그 레벨에서 실제로 쓴 보드 중 이 덱 유닛이 가장 많은 거야 (흐린 유닛은 이 덱에 잘 안 쓰여서 나중에 빼는 유닛) · 최종은 ' : ''}우리 기록에서 이 덱 판의 절반 넘게 나온 유닛으로 그렸어 · 자리는 그 유닛이 보통 서는 줄로 추정 (앞줄 탱커, 뒷줄 딜러) · 노란 테두리가 캐리 · 유닛 밑 템은 그 유닛이 주로 낀 템`);
  const wrap = el('div', 'pview');
  const stage = el('div', 'pstage'), tabs = el('div', 'ptabs'), info = el('div', 'pinfo');
  const views = [{ tab: '최종' }, ...pool.map((x) => ({ tab: `Lv. ${x.lv}`, ...x }))];
  const draw = (v) => {
    [...tabs.children].forEach((t) => t.classList.toggle('on', t.textContent === v.tab));
    if (!v.b) {
      stage.replaceChildren(posBoard(pos, [c.carryId], false, itemsOf));
      info.replaceChildren(el('small', null, `우리 기록 ${fmt(c.n)}판 · 평균 ${c.avg.toFixed(2)}등${pool.length ? '' : ' · 레벨별 보드는 Blitz 기록이 있는 덱만'}`));
      return;
    }
    const p = v.b.p && Object.keys(v.b.p).length ? v.b.p : Object.fromEntries(v.b.u.map((id, i) => [id, i]));
    stage.replaceChildren(posBoard(p, [c.carryId], false, itemsOf, v.temp) || el('p', 'note', '이 보드는 그릴 유닛이 없어.'));
    // 판수·등수는 이 덱이 아니라 그 보드를 쓴 다른 덱의 기록
    info.replaceChildren(el('small', null, `${v.b.u.length}명 중 ${v.b.u.length - v.temp.length}명이 이 덱 유닛 · 다른 덱(${bzName(v.from)})에서 ${fmt(v.b.n)}판 쓴 보드`));
  };
  if (views.length > 1) views.forEach((v) => { const t = el('button', null, v.tab); t.onclick = () => draw(v); tabs.append(t); });
  wrap.append(stage);
  if (views.length > 1) wrap.append(tabs);
  wrap.append(info);
  draw(views[0]);
  sec.append(wrap);
  box.replaceWith(sec);
}

async function blitzBuild(box, c) {
  try {
    if (!CHAMPS.length) CHAMPS = await ipc.champs();
    if (!BZ && ipc.blitz) BZ = await ipc.blitz();
  } catch {}
  // bzOf는 우리 핵심 유닛과 80% 이상 맞는 Blitz 덱만 돌려줌 (blitz.js BZC.fit). 없으면 우리 기록 핵심 유닛으로 판을 그림 (자리는 추정)
  const B = typeof bzOf === 'function' ? bzOf(c) : null;
  if (!B) { ourBoard(box, c); return; }
  const champ = (id) => CHAMPS.find((x) => x.id === id);
  const sec = section(B.approx ? '레벨별 보드 (Blitz.gg · 비슷한 덱 기록)' : '레벨별 보드 (Blitz.gg 기록)', `${B.approx ? `Blitz엔 ${B.approx.join('·')} 해금 덱 기록이 없어서, 해금 유닛을 뺀 나머지가 가장 비슷한 덱의 보드야 (해금 전까지 참고) · ` : ''}그 덱 가는 사람들이 레벨마다 실제로 쓴 보드와 자리 · Blitz 덱 ${B.games.toLocaleString()}판 · 아래 탭으로 레벨을 바꿔 봐 · 판 위쪽이 앞줄, 노란 테두리가 캐리 · 유닛 밑 템은 우리 기록에서 그 유닛이 주로 낀 템`);
  // lolchess처럼 큰 배치판 하나 + 아래 탭(최종 · 레벨별). 레벨 탭은 그 레벨에서 가장 많이 쓴 보드,
  //  판수 충분한 것 중 평균 등수가 더 좋은 보드가 따로 있으면 "최고 보드" 버튼으로 바꿔 봄
  //  판수 충분한 보드가 없어도(표본 적은 덱의 5~6레벨 등) 가장 많이 쓴 보드는 "판수 적음"을 붙여 보여 줌
  const views = [];
  if (B.pos && Object.keys(B.pos).length) views.push({ tab: '최종', most: { p: B.pos, u: Object.keys(B.pos), avg: null, n: B.games } });
  Object.keys(B.levels).map(Number).sort((a, b) => a - b).forEach((lv) => {
    const all = B.levels[lv] || [];
    if (!all.length) return;
    const arr = all.filter((b) => b.n >= BZC.bzMin);
    const most = all.slice().sort((a, b) => b.n - a.n)[0];
    const best = arr.length ? arr.slice().sort((a, b) => a.avg - b.avg)[0] : most;
    views.push({ tab: `Lv. ${lv}`, most, best: best !== most ? best : null, kinds: all.length });
  });
  if (!views.length) { box.replaceWith(el('p', 'note', '짝지은 Blitz 덱에 레벨별 보드 기록이 없어.')); return; }
  // 유닛 밑 템: 우리 기록(라이엇)에서 그 덱의 그 유닛이 주로 낀 템. 템 받는 판이 30% 미만이면 안 붙임 (유닛 표와 같은 기준)
  const itemsOf = (id) => { const u = [...c.core, ...c.flex].find((x) => x.id === id); return u && u.itemRate >= 0.3 && u.items && u.items.length ? mainItems(u) : []; };
  const wrap = el('div', 'pview'), stage = el('div', 'pstage'), tabs = el('div', 'ptabs'), info = el('div', 'pinfo');
  let cur = views.find((v) => v.tab === 'Lv. 8') || views[0], alt = false;
  const draw = () => {
    const b = alt && cur.best ? cur.best : cur.most;
    // 배치가 없는 보드(예전 저장본)는 유닛만 앞에서부터 채움
    const pos = b.p && Object.keys(b.p).length ? b.p : Object.fromEntries(b.u.map((id, i) => [id, i]));
    stage.replaceChildren(posBoard(pos, B.carry, false, itemsOf) || el('p', 'note', '이 보드는 그릴 유닛이 없어.'));
    [...tabs.children].forEach((t) => t.classList.toggle('on', t.textContent === cur.tab));
    info.replaceChildren();
    if (b.avg == null) info.append(el('small', null, `최종 보드 · Blitz 덱 ${fmt(B.games)}판`));
    else info.append(el('small', null, `${alt && cur.best ? '평균 등수 가장 좋은 보드' : '가장 많이 쓴 보드'} · `), el('span', 'av' + (b.n < BZC.bzMin ? '' : avgCls(b.avg)), `${b.avg.toFixed(2)}등`), el('small', null, ` · ${fmt(b.n)}판 · 이 레벨 보드 ${cur.kinds}종${b.n < BZC.bzMin ? ' · 판수 적음' : ''}`));
    if (cur.best) {
      const sw = el('button', 'pswap', alt ? '가장 많이 쓴 보드 보기' : `최고 보드 보기 (${cur.best.avg.toFixed(2)}등)`);
      sw.onclick = () => { alt = !alt; draw(); };
      info.append(sw);
    }
    wrap.classList.toggle('low', b.n < BZC.bzMin);
  };
  views.forEach((v) => { const t = el('button', null, v.tab); t.onclick = () => { cur = v; alt = false; draw(); }; tabs.append(t); });
  // 해금 덱: Blitz엔 해금 덱 기록이 없어서 해금 유닛을 뺀 비슷한 덱의 보드를 보여 줌 → 판 위 띠로 알리고,
  //  빠진 해금 유닛은 판 아래에 흐리게 (어느 칸에 놓는지는 기록이 없어서 판 밖에 둠)
  const miss = B.approx ? c.core.filter((u) => u.rate >= 0.5 && u.unlock && u.unlock.hard && !B.units.includes(u.id)) : [];
  const nm = miss.map((u) => u.name).join('·');
  if (miss.length) wrap.append(el('div', 'pband', `${nm} 해금 전 보드 · 해금되면 ${nm} 추가`));
  wrap.append(stage);
  if (miss.length) {
    const add = el('div', 'pmiss');
    add.append(el('small', null, '+ 해금 시 추가'));
    miss.forEach((u) => { const ch = CHAMPS.find((x) => x.id === u.id); add.append(hex(u.name, ch && ch.img, ch ? ch.cost : u.cost, false)); });
    wrap.append(add);
  }
  wrap.append(tabs, info);
  sec.append(wrap);
  draw();
  // 템 받이 (blitz.js bzHolder). 판수가 BZC.bzMin 미만이면 판수와 "판수 적음"을 붙임
  const hold = typeof bzHolder === 'function' ? bzHolder(c) : null;
  if (hold && champ(hold.id)) sec.append(el('p', 'note', `${c.carry || '캐리'} 템은 초반에 ${hold.name}한테 많이 들려 둠 (Blitz 기록${hold.low ? ` ${fmt(hold.n)}판 · 판수 적음` : ''})`));
  sec.append(el('p', 'note', `Blitz 덱: ${bzName(B)} · 핵심 유닛이 겹치는 덱으로 짝지은 거라 조금 다를 수 있어. 흐린 판은 판수가 적어서 참고만 해 줘.`));
  box.replaceWith(sec);
}

// 빌드업 탭: Blitz 레벨별 보드만 (라이엇 기록 기반 "후반 보드·레벨 타이밍"은 일찍 탈락한 보드로 짐작한 거라 뺌)
function tabBuild(body, c) {
  const bz = el('div'); body.append(bz); blitzBuild(bz, c);
  tabUnits(body, c); // 유닛·아이템 표는 배치판 아래
}

function tabVs(body, c) {
  const grid = el('div', 'dgrid two');
  const mk = (title, sub, list, empty) => {
    const sec = section(title, sub);
    if (!list || !list.length) { sec.append(el('p', 'note', empty)); return sec; }
    list.forEach((x) => {
      const r = el('div', 'vsrow');
      const nm = el('div'); nm.append(el('div', 'nm', x.name), el('small', null, `같은 로비 ${fmt(x.n)}판 · 그때 평균 ${x.avg.toFixed(2)}등`));
      r.append(hex(x.carry || x.name, x.img, x.cost, false), nm, deltaEl(x.delta));
      sec.append(r);
    });
    return sec;
  };
  grid.append(
    mk('만나면 불리한 덱', '같은 로비에 있을 때 평균 등수가 나빠짐', c.worstVs, '눈에 띄게 불리한 상대가 없어.'),
    mk('만나면 유리한 덱', '같은 로비에 있을 때 평균 등수가 좋아짐', c.bestVs, '눈에 띄게 유리한 상대가 없어.')
  );
  body.append(grid, el('p', 'note', '로비에서 같이 나온 판이 8판 이상인 덱만 보여줘. 판수가 적으면 우연일 수 있어.'));
}

function tabMe(body, c) {
  const me = section('내가 이 덱을 했을 때', `${c.mine.n}판 · 평균 ${c.mine.avg.toFixed(2)}등 · TOP4 ${pct(c.mine.top4)} · 메타 ${c.avg.toFixed(2)}등`);
  const chips = el('div', 'mygames');
  c.mine.games.slice(0, 30).forEach((g) => {
    const d2 = new Date(g.t);
    const chip = el('span', 'mg' + (g.pl <= 4 ? ' up' : ' down') + (g.pl === 1 ? ' first' : ''), `${g.pl}등`);
    chip.dataset.tip = `${d2.getMonth() + 1}/${d2.getDate()} ${String(d2.getHours()).padStart(2, '0')}:${String(d2.getMinutes()).padStart(2, '0')}`; chip.dataset.sub = `${g.lv}레벨`;
    chips.append(chip);
  });
  me.append(chips);
  body.append(me);
}

function kv(k, v) { const r = el('div', 'kv'); r.append(el('span', null, k), el('span', null, v)); return r; }
