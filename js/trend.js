// 추세·변화: 최근 며칠/지난 패치와의 차이 표시, 날짜별 선 그래프
// 모든 파일이 같은 전역 범위를 씀 (index.html의 순서대로 불러옴: core → trend → tier → units → blitz → traits → collect → start)
'use strict';

const CHANGE_MIN = 30; // 양쪽 다 이만큼은 있어야 비교
// 고른 기준(f.change: 'day' 최근 며칠 / 'patch' 지난 패치)으로 지금과 그때를 묶어 줌. 비교 못 하면 null
//  z = 차이가 우연으로 나올 만한 크기의 몇 배인지 (2 넘으면 우연이라 보기 어려움)
function changeOf(x, kind = f.change) {
  const t = x.trend;
  if (!t) return null;
  const a = kind === 'patch' ? { n: x.n, avg: x.avg, pick: x.pick } : { n: t.n, avg: t.avg, pick: t.pick };
  const b = kind === 'patch' ? x.prev : { n: t.oldN, avg: t.oldAvg, pick: t.oldPick };
  if (!b || a.n < CHANGE_MIN || b.n < CHANGE_MIN) return null;
  const d = a.avg - b.avg;
  return { a, b, d, z: d / (t.sd * Math.sqrt(1 / a.n + 1 / b.n) || 1) };
}
const pickTxt = (v) => pct(v, v < 0.001 ? 2 : 1);
const changeNames = () => (f.change === 'patch' ? [`이번 패치`, `지난 패치${stats.prevPatch ? ` ${stats.prevPatch.patch}` : ''}`] : [`최근 ${stats.recentDays || 3}일`, '그 전']);
// 표의 "변화" 칸: ▲ 초록 = 평균 등수가 좋아짐, ▼ 빨강 = 나빠짐, 회색 = 우연일 수 있는 작은 차이
function changeCell(x) {
  const c = changeOf(x), e = el('div', 'stat chg');
  if (!c) { e.textContent = '-'; e.dataset.tip = '비교할 판이 모자라'; e.dataset.sub = `양쪽 다 ${CHANGE_MIN}판은 있어야 비교해`; return e; }
  const [now, old] = changeNames(), sure = Math.abs(c.z) >= 2;
  e.textContent = `${c.d < 0 ? '▲' : '▼'}${Math.abs(c.d).toFixed(2)}`;
  if (sure) e.classList.add(c.d < 0 ? 'good' : 'bad');
  e.dataset.tip = `${now} ${c.a.avg.toFixed(2)}등 · ${old} ${c.b.avg.toFixed(2)}등`;
  e.dataset.sub = `픽률 ${pickTxt(c.b.pick)} → ${pickTxt(c.a.pick)} · ${fmt(c.a.n)}판 / ${fmt(c.b.n)}판`;
  if (!sure) e.dataset.sub2 = '차이가 작아서 우연일 수 있어';
  return e;
}
function renderChangeSeg() {
  const seg = $('f-change'), pp = stats && stats.prevPatch;
  const bs = seg.querySelectorAll('button');
  bs[0].textContent = `최근 ${(stats && stats.recentDays) || 3}일`;
  bs[1].disabled = !pp;
  const few = stats && stats.prevFew;
  bs[1].title = pp ? `패치 ${pp.patch} · ${fmt(pp.games)}판과 비교` : few ? `지난 패치(${few.patch})는 ${fmt(few.games)}판뿐이라 비교 안 해 (${fmt(few.need)}판부터)` : '비교할 지난 패치 경기가 없어';
  if (!pp && f.change === 'patch') f.change = 'day';
  bs.forEach((b) => b.classList.toggle('on', b.dataset.v === f.change));
}
$('f-change').querySelectorAll('button').forEach((b) => (b.onclick = () => { f.change = b.dataset.v; renderAll(); }));

// ---------- 날짜별 선 그래프 ----------
const svgEl = (tag, at) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); Object.entries(at).forEach(([k, v]) => e.setAttribute(k, v)); return e; };
const dayTxt = (d) => { const x = new Date(d * 86400000); return `${x.getUTCMonth() + 1}/${x.getUTCDate()}`; };
// 눈금: 보기 좋은 간격으로 3~5개
function ticksOf(lo, hi) {
  const raw = (hi - lo) / 3 || 1, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map((k) => k * p).find((s) => s >= raw * 0.9) || 10 * p, out = [];
  for (let v = Math.floor(lo / step + 1e-9) * step; v < hi + step * 0.999; v += step) out.push(+v.toFixed(6));
  return out;
}
// pts: [{ day, v, tip, sub }], opt: { fmt, invert(작을수록 위), zero(0부터) }
function lineChart(box, pts, opt) {
  const draw = () => {
    const W = Math.max(260, box.clientWidth), H = 170, L = 44, R = 52, T = 12, B = 24;
    const vs = pts.map((p) => p.v), pad = (Math.max(...vs) - Math.min(...vs)) * 0.15 || Math.abs(vs[0]) * 0.05 || 1;
    const ticks = ticksOf(opt.zero ? 0 : Math.min(...vs) - pad, Math.max(...vs) + (opt.zero ? 0 : pad)), lo = ticks[0], hi = ticks[ticks.length - 1];
    const d0 = pts[0].day, d1 = pts[pts.length - 1].day, span = Math.max(1, d1 - d0);
    const X = (d) => L + ((d - d0) / span) * (W - L - R), Y = (v) => { const k = (v - lo) / (hi - lo); return T + (opt.invert ? k : 1 - k) * (H - T - B); };
    const s = svgEl('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: 'lchart', role: 'img', 'aria-label': opt.label });
    const text = (x, y, t, anchor, cls) => { const e = svgEl('text', { x, y, 'text-anchor': anchor, class: cls || '' }); e.textContent = t; s.append(e); };
    ticks.forEach((t) => { s.append(svgEl('line', { x1: L, x2: W - R, y1: Y(t), y2: Y(t), class: 'grid' })); text(L - 8, Y(t) + 4, opt.fmt(t, true), 'end'); });
    const every = Math.ceil(pts.length / Math.max(2, Math.floor((W - L - R) / 46)));
    pts.forEach((p, i) => { if ((pts.length - 1 - i) % every === 0) text(X(p.day), H - 6, dayTxt(p.day), 'middle'); });
    s.append(svgEl('path', { d: pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.day).toFixed(1)} ${Y(p.v).toFixed(1)}`).join(''), class: 'ln' }));
    const end = pts[pts.length - 1];
    s.append(svgEl('circle', { cx: X(end.day), cy: Y(end.v), r: 4, class: 'dot' }));
    text(X(end.day) + 9, Y(end.v) + 4, opt.fmt(end.v), 'start', 'endv');
    // 마우스 올리면 그날 세로선·점·값
    pts.forEach((p, i) => {
      const a = i ? (X(pts[i - 1].day) + X(p.day)) / 2 : L - 6, b = i < pts.length - 1 ? (X(p.day) + X(pts[i + 1].day)) / 2 : X(p.day) + 10;
      const g = svgEl('g', { class: 'hit' });
      g.append(svgEl('line', { x1: X(p.day), x2: X(p.day), y1: T, y2: H - B, class: 'cross' }), svgEl('circle', { cx: X(p.day), cy: Y(p.v), r: 4, class: 'dot' }),
        svgEl('rect', { x: a, y: T, width: Math.max(1, b - a), height: H - T - B, fill: 'transparent' }));
      g.dataset.tip = p.tip; g.dataset.sub = p.sub;
      s.append(g);
    });
    box.replaceChildren(s);
  };
  requestAnimationFrame(draw);
}

const DAY_MIN = 20; // 이보다 판수가 적은 날은 그래프에서 뺌 (한두 판에 크게 튐)
function tabTrend(body, c) {
  const total = new Map((stats.days || []).map(([d, n]) => [d, n]));
  const days = (c.days || []).map(([day, n, avg]) => ({ day, n, avg, pick: n / (total.get(day) || n) }));
  const pts = days.filter((x) => x.n >= DAY_MIN);
  if (pts.length >= 2) {
    const g = el('div', 'dgrid two');
    const mk = (title, sub, get, opt) => {
      const sec = section(title, sub), box = el('div', 'lcbox');
      lineChart(box, pts.map((p) => ({ day: p.day, v: get(p), tip: `${dayTxt(p.day)} · ${p.avg.toFixed(2)}등`, sub: `픽률 ${pickTxt(p.pick)} · ${fmt(p.n)}판` })), { ...opt, label: title });
      sec.append(box); return sec;
    };
    g.append(mk('날짜별 평균 등수', '위로 갈수록 좋음', (p) => p.avg, { invert: true, fmt: (v) => v.toFixed(2) }), mk('날짜별 픽률', '그날 전체 보드 중 비율', (p) => p.pick, { zero: true, fmt: (v, t) => (t && v === 0 ? '0%' : pickTxt(v)) }));
    body.append(g);
  } else body.append(el('p', 'note', `하루 ${DAY_MIN}판 넘는 날이 이틀은 있어야 그래프를 그려.`));
  // 비교 표
  const cmp = section('비교'), t = el('div', 'cmptbl');
  const row = (cells, cls) => { const r = el('div', 'cmprow' + (cls ? ' ' + cls : '')); cells.forEach((x) => r.append(x instanceof Node ? x : el('span', null, x))); t.append(r); };
  row(['', '평균 등수', '차이', '픽률', '판수'], 'head');
  const pair = (kind, now, old) => {
    const x = changeOf(c, kind); if (!x) return false;
    const dv = el('span', Math.abs(x.z) < 2 ? 'dim' : x.d < 0 ? 'good' : 'bad', `${x.d < 0 ? '▲' : '▼'}${Math.abs(x.d).toFixed(2)}${Math.abs(x.z) < 2 ? ' (우연일 수 있음)' : ''}`);
    row([now, x.a.avg.toFixed(2), dv, pickTxt(x.a.pick), fmt(x.a.n)]);
    row([old, x.b.avg.toFixed(2), '', pickTxt(x.b.pick), fmt(x.b.n)], 'end');
    return true;
  };
  const a = pair('day', `최근 ${stats.recentDays}일`, '그 전');
  const b = stats.prevPatch && pair('patch', `패치 ${stats.patch}`, `패치 ${stats.prevPatch.patch}${c.prev && c.prev.name !== c.name ? ` (${c.prev.name})` : ''}`);
  if (a || b) { cmp.append(t); body.append(cmp); }
  if (stats.prevPatch && !b) body.append(el('p', 'note', `지난 패치 ${stats.prevPatch.patch}(${fmt(stats.prevPatch.games)}판)에는 구성이 비슷한 덱이 없거나 ${CHANGE_MIN}판이 안 돼.`));
  // 날짜별 숫자 표
  const dt = el('details', 'daytbl'); dt.append(el('summary', null, '날짜별 숫자 보기'));
  const dl = el('div', 'daylist');
  days.slice().reverse().forEach((x) => { const r = el('div', 'dayrow'); [dayTxt(x.day), `${x.avg.toFixed(2)}등`, `픽률 ${pickTxt(x.pick)}`, `${fmt(x.n)}판`].forEach((s) => r.append(el('span', null, s))); dl.append(r); });
  dt.append(dl); dt.onclick = (e) => e.stopPropagation(); body.append(dt);
}
