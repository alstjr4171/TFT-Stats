// 상징·유물 전체 통계 탭 (덱과 상관없이 모든 보드로 센 성적)
// 모든 파일이 같은 전역 범위를 씀 (index.html의 순서대로 불러옴: core → trend → tier → units → blitz → traits → collect → start)
'use strict';

const uf = { kind: '', sort: 'avg', dir: 1, open: null };
const USORTS = {
  avg: { val: (x) => x.avg, dir: 1 }, chg: { val: (x) => { const c = changeOf(x); return c && c.d; }, dir: 1 }, top4: { val: (x) => x.top4, dir: -1 },
  win: { val: (x) => x.win, dir: -1 }, pick: { val: (x) => x.pick, dir: -1 }, n: { val: (x) => x.n, dir: -1 }
};
$('u-kind').querySelectorAll('button').forEach((b) => (b.onclick = () => {
  $('u-kind').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
  uf.kind = b.dataset.v; uf.open = null; renderUnits(); $('uboard').scrollTop = 0;
}));
document.querySelectorAll('.uthead [data-sort]').forEach((b) => (b.onclick = () => {
  const k = b.dataset.sort;
  uf.dir = k === uf.sort ? -uf.dir : USORTS[k].dir;
  uf.sort = k; uf.open = null; renderUnits(); $('uboard').scrollTop = 0;
}));

function renderUnits() {
  if (!$('view-unit').classList.contains('active')) return; // 안 보일 땐 안 그림
  const box = $('urows');
  box.replaceChildren();
  let list = ((stats && stats.items) || []).filter((x) => x.n >= f.minGames && (!uf.kind || x.kind === uf.kind));
  if (f.search) list = list.filter((x) => x.name.includes(f.search) || x.holders.some((h) => h.name.includes(f.search)));
  sortRows(list, USORTS[uf.sort].val, uf.dir);
  markSort(document.querySelectorAll('.uthead [data-sort]'), uf.sort, uf.dir);
  if (!list.length) box.append(el('p', 'foot', '조건에 맞는 게 없어. 최소 판수를 낮추거나 찾기 글자를 지워 봐.'));
  list.forEach((x) => box.append(itemRow(x)));
  $('ufoot').textContent = `${stats && stats.games ? `경기 ${fmt(stats.games)}판 기준 · ` : ''}덱과 상관없이 그 템이 있던 모든 보드의 성적이야. 상징이나 유물은 오래 살아남은 판에 많이 나와서 평균이 좋게 나오는 편이라, 상징은 상징끼리 유물은 유물끼리 비교하는 게 정확해. 픽률은 전체 보드 중 비율.`;
}
function itemRow(x) {
  const wrap = el('article', 'comp' + (uf.open === x.id ? ' open' : '')), row = el('div', 'crow urow3'); row.tabIndex = 0;
  const lead = el('div', 'lead');
  const i = icon(x.img, x.name); i.classList.add('bigicon'); lead.append(i);
  const nm = el('div', 'cname'); nm.append(el('b', null, x.name));
  nm.append(el('small', null, x.kind === 'emblem' ? '상징' : '유물'));
  const mid = el('div', 'cunits');
  x.holders.slice(0, 7).forEach((h) => { const e = hex(h.name, h.img, h.cost, false); e.dataset.sub = `이 템 낀 판의 ${pct(h.rate)} · 평균 ${h.avg.toFixed(2)}등`; mid.append(e); });
  row.append(lead, nm, mid, el('div', 'avg' + avgCls(x.avg), x.avg.toFixed(2)), el('div', 'stat', pct(x.top4)), el('div', 'stat', pct(x.win)), el('div', 'stat', pickTxt(x.pick)), el('div', 'stat', fmt(x.n)), changeCell(x));
  const toggle = () => { uf.open = uf.open === x.id ? null : x.id; renderUnits(); };
  row.onclick = toggle; row.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } };
  wrap.append(row);
  if (uf.open === x.id) { const d = el('div', 'detail'); itemDetail(d, x); wrap.append(d); }
  return wrap;
}
const deckSection = (x) => {
  const s = section('이 템을 많이 쓰는 덱', '누르면 그 덱을 열어');
  if (!x.decks.length) s.append(el('p', 'note', '지금 최소 판수에서는 보여줄 덱이 없어.'));
  x.decks.forEach((d) => {
    const r = el('button', 'lvrow deckgo'); r.append(el('span', 'lvn', d.name), bar2(d.rate), el('span', 'pc', pct(d.rate)));
    r.onclick = (e) => { e.stopPropagation(); f.search = ''; $('f-search').value = ''; f.style = ''; $('f-style').querySelectorAll('button').forEach((b) => b.classList.toggle('on', !b.dataset.v)); openKey = d.key; showView('tier'); };
    s.append(r);
  });
  return s;
};
const effectHead = (first, delta) => { const h = el('div', 'itrow ithead'); ['', first, '비율', delta].forEach((t) => h.append(el('span', null, t))); return h; };
function effectRow(ic, name, rate, delta, sub, emblem) {
  const r = el('div', 'itrow'), rt = el('div', 'rt'), dv = deltaEl(delta);
  rt.append(bar2(rate), el('span', 'pc', pct(rate)));
  dv.dataset.tip = emblem ? '이 상징을 낀 판과 안 낀 판의 평균 등수 차이' : '템 3개 낀 판끼리 비교: 이 템이 있을 때 평균 등수 차이'; dv.dataset.sub = delta == null ? '양쪽 다 30판은 있어야 비교해' : sub;
  const mid = el('div'); mid.append(el('div', 'nm', name)); r.append(ic, mid, rt, dv);
  return r;
}
function itemDetail(d, it) {
  const g = el('div', 'dgrid two'), a = section('끼는 유닛', '이 템 낀 판 중 비율 · 그 유닛이 끼면 평균 등수가 얼마나 달라지는지'), t = el('div', 'itbl');
  t.append(effectHead('유닛', '끼면'));
  it.holders.forEach((h) => t.append(effectRow(hex(h.name, h.img, h.cost, false), h.name, h.rate, h.delta, `그 유닛이 이 템 낀 판 ${fmt(h.n)}판 평균 ${h.avg.toFixed(2)}등`, it.kind === 'emblem')));
  t.classList.add('wide'); a.append(t); g.append(a, deckSection(it)); d.append(g);
}
