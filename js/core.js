// 공통: 도구 함수, 말풍선, 탭, 필터, 육각형 초상화
// 모든 파일이 같은 전역 범위를 씀 (index.html의 순서대로 불러옴: core → trend → tier → units → blitz → traits → collect → start)
'use strict';

const ipc = window.api; // 전역에서 window.api와 이름이 겹치지 않게
const WEB = !!window.WEB; // 폰용 웹 페이지 (수집 없이 올려둔 결과만 봄)
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const pct = (v, d = 0) => (v * 100).toFixed(d) + '%';
const fmt = (n) => Number(n).toLocaleString('ko-KR');
const AREA = { asia: '아시아 한도', europe: '유럽 한도', americas: '미주 한도', sea: '동남아 한도' };

let META = { platforms: [], allLabels: {}, summary: { total: 0, byPlatform: {} } };
let LABEL = {};
const f = { platforms: [], days: 7, minGames: 100, search: '', patch: 'latest', band: '', style: '', change: 'day' }; // change: 변화 칸 기준 (day 최근 며칠 / patch 지난 패치)
// 비슷한 덱 묶기 (기본 켜짐, 껐으면 기억)
f.merge = localStorage.getItem('mergeDecks') !== '0';
let stats = null, openKey = null, lastCollect = null;

// ---------- 마우스 올리면 이름 보여주기 (챔피언·아이템) ----------
const tip = el('div', 'tip'); tip.hidden = true; document.body.append(tip);
let tipFor = null;
document.addEventListener('mouseover', (e) => {
  const t = e.target.closest('[data-tip]');
  if (!t || t === tipFor) return;
  tipFor = t;
  tip.replaceChildren(el('b', null, t.dataset.tip));
  if (t.dataset.sub) tip.append(el('small', null, t.dataset.sub));
  if (t.dataset.sub2) tip.append(el('small', 'tip2', t.dataset.sub2));
  tip.hidden = false;
  const r = t.getBoundingClientRect();
  const tw = tip.offsetWidth, th = tip.offsetHeight;
  let x = r.left + r.width / 2 - tw / 2; x = Math.max(6, Math.min(window.innerWidth - tw - 6, x));
  let y = r.top - th - 8; if (y < 6) y = r.bottom + 8;
  tip.style.left = x + 'px'; tip.style.top = y + 'px';
});
document.addEventListener('mouseout', (e) => {
  if (!tipFor) return;
  if (e.relatedTarget && tipFor.contains(e.relatedTarget)) return;
  if (e.target.closest('[data-tip]') === tipFor) { tip.hidden = true; tipFor = null; }
});
document.addEventListener('scroll', () => { tip.hidden = true; tipFor = null; }, true);
document.addEventListener('click', () => { tip.hidden = true; tipFor = null; }, true);

// ---------- 탭 ----------
document.querySelectorAll('.tab').forEach((t) => (t.onclick = () => showView(t.dataset.view)));
function showView(v) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === v));
  document.querySelectorAll('.view').forEach((s) => s.classList.toggle('active', s.id === 'view-' + v));
  if (v === 'tier' || v === 'unit') { $('view-' + v).prepend($('toolbar')); refreshSummary().then(loadStats); } // 필터 줄은 두 탭이 같이 씀
  if (v === 'collect' && !WEB) { renderDataDir(); renderGh(); }
}
$('go-collect').onclick = () => showView('collect');

async function refreshSummary() { setSummary(await ipc.summary()); }
function setSummary(sum) {
  META.summary = sum;
  const st = $('status'); st.replaceChildren();
  st.append(el('b', null, fmt(sum.total)), '판 모음');
  if (sum.latestSet) st.append(` · 시즌 ${sum.latestSet}`);
  if (lastCollect) st.append(` · ${lastCollect} 수집`);
  if (stats && stats.saved) st.append(' · 지난 결과, 새로 계산하는 중…');
  renderStored(); renderPlatFilter();
}

// ---------- 필터 ----------
function renderPlatFilter() {
  const box = $('f-plat'); box.replaceChildren();
  const mk = (label, on, fn, title) => { const b = el('button', on ? 'on' : '', label); b.onclick = fn; if (title) b.title = title; box.append(b); };
  mk('전체 서버', !f.platforms.length, () => { f.platforms = []; renderPlatFilter(); loadStats(); });
  const have = META.summary.byPlatform || {};
  const ids = [...new Set([...META.platforms.map((p) => p.id), ...Object.keys(have)])].filter((p) => have[p]);
  ids.forEach((p) => mk(LABEL[p] || p, f.platforms.includes(p), () => {
    f.platforms = f.platforms.includes(p) ? f.platforms.filter((x) => x !== p) : [...f.platforms, p];
    renderPlatFilter(); loadStats();
  }, `${fmt(have[p])}판`));
}
$('f-style').querySelectorAll('button').forEach((b) => (b.onclick = () => {
  $('f-style').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
  f.style = b.dataset.v; renderBoard();
}));
const stylePill = (c) => {
  const p = el('span', 'stylepill ' + (c.style ? c.style.kind : ''), c.style ? c.style.label : '');
  if (c.style && c.style.kind === 'reroll' && c.style.units && c.style.units.length) p.title = `3성으로 모으는 유닛: ${c.style.units.join(', ')}`;
  return p;
};
$('f-band').querySelectorAll('button').forEach((b) => (b.onclick = () => {
  $('f-band').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
  f.band = b.dataset.v; loadStats();
}));
$('f-days').querySelectorAll('button').forEach((b) => (b.onclick = () => {
  $('f-days').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
  f.days = Number(b.dataset.v); loadStats();
}));
$('f-min').onchange = (e) => { f.minGames = Number(e.target.value); loadStats(); };
$('f-merge').checked = f.merge;
$('f-merge').onchange = (e) => { f.merge = e.target.checked; localStorage.setItem('mergeDecks', f.merge ? '1' : '0'); loadStats(); };
$('f-patch').onchange = (e) => { f.patch = e.target.value; loadStats(); };
const md = (t) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()}`; };
function renderPatchSelect() {
  const sel = $('f-patch'); const cur = f.patch; sel.replaceChildren();
  const list = (stats && stats.patches) || [];
  const opt = (v, t) => { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.append(o); };
  opt('latest', list.length ? `최신 패치 (${list[0].patch})` : '최신 패치');
  opt('', '전체 패치');
  list.forEach((p) => opt(p.patch, `${p.patch} · ${md(p.first)}~${md(p.last)} · ${fmt(p.games)}판${p.archived ? ' · 보관' : ''}`));
  sel.value = cur;
}
$('f-search').oninput = (e) => { f.search = e.target.value.trim(); renderAll(); };

// 기간 버튼은 최신 패치를 볼 때만 씀 (지난 패치·전체 패치는 늘 전체 기간)
const daysOf = () => (f.patch === 'latest' ? f.days : 0);
let daysEmpty = 0; // 고른 기간에 경기가 없어서 전체 기간으로 대신 보여주는 중이면 그 날수
const daysNote = () => (daysEmpty ? `최근 ${daysEmpty}일 안에 모은 경기가 없어서 전체 기간으로 보여주고 있어.` : '');
let statsSeq = 0;
async function loadStats() {
  const seq = ++statsSeq, days = daysOf();
  const ask = (d) => ipc.stats({ platforms: f.platforms, days: d, minGames: f.minGames, patch: f.patch, bands: f.band ? [f.band] : [], merge: f.merge });
  let r = await ask(days), none = 0;
  if (days && !r.games && !WEB) { r = await ask(0); none = r.games ? days : 0; }
  if (seq !== statsSeq) return; // 기다리는 사이 필터를 또 바꿈
  stats = r; daysEmpty = none;
  $('f-days').querySelectorAll('button').forEach((b) => { b.disabled = f.patch !== 'latest'; b.classList.toggle('on', Number(b.dataset.v) === days); });
  setSummary(META.summary); // '새로 계산하는 중' 표시 맞춤
  const bg = stats.bandGames || {};
  $('f-band').querySelectorAll('button').forEach((b) => { if (b.dataset.v) b.title = `${fmt(bg[b.dataset.v] || 0)}판`; });
  renderPatchSelect();
  renderAll();
}
// 새 패치 확인: 패치는 보통 2주 간격인데 앱이 새 패치를 알 방법이 없어서(경기 기록에 버전이 비어 있음), 마지막 패치가 2주 지나면 물어봄
//  안 넣으면 새 패치 경기가 지난 패치 통계에 섞임. "아직 안 나왔어"를 누르면 하루 뒤에 다시 물음
const PATCH_DAYS = 14;
function askPatch() {
  const box = $('patchask'), last = (META.patches || []).reduce((a, p) => (!a || p.start > a.start ? p : a), null);
  const due = last && Date.now() >= last.start + PATCH_DAYS * 86400000;
  box.hidden = WEB || !due || Date.now() < Number(localStorage.getItem('patchAskLater') || 0);
  if (box.hidden) return;
  const [a, b] = last.patch.split('.').map(Number), next = `${a}.${b + 1}`;
  const msg = el('span'); msg.append(el('b', null, `패치 ${last.patch} 나온 지 ${Math.floor((Date.now() - last.start) / 86400000)}일 됐어. `), '새 패치가 나왔으면 추가해 줘. 안 그러면 새 경기가 지난 패치 통계에 섞여.');
  const go = el('button', 'btn primary', '새 패치 추가'), later = el('button', 'btn', '아직 안 나왔어');
  go.onclick = () => {
    showView('collect');
    // 번호와 날짜는 2주 간격으로 짐작해서 채워만 둠 (확인하고 "패치 추가"를 눌러야 들어감)
    $('p-ver').value = next; $('p-date').value = new Date(last.start + PATCH_DAYS * 86400000).toISOString().slice(0, 10);
    $('p-date').scrollIntoView({ block: 'center' }); $('p-date').focus();
  };
  later.onclick = () => { localStorage.setItem('patchAskLater', String(Date.now() + 86400000)); askPatch(); };
  box.replaceChildren(msg, go, later);
}
function renderAll() { if (!stats) return; renderChangeSeg(); renderBoard(); renderUnits(); }

// ---------- 육각형 초상화 ----------
function hex(name, img, cost, big, star3) {
  const w = el('span', 'hexwrap');
  const h = el('span', `hex k${cost || 1}` + (big ? ' big' : ''));
  const inner = el('span', 'in');
  if (img) {
    const probe = new Image();
    probe.onload = () => { inner.style.backgroundImage = `url("${img}")`; inner.textContent = ''; };
    probe.src = img;
  }
  inner.textContent = (name || '?').slice(0, big ? 2 : 1);
  w.dataset.tip = name || '';
  if (star3 != null && star3 >= 0.05) w.dataset.sub = `3성 ${pct(star3)}`;
  h.append(inner); w.append(h);
  // 해금 유닛 표시 (특수 해금은 분홍, 일반 해금은 회색) + 말풍선에 해금 조건
  const ul = (META.unlocks || {})[name];
  if (ul) {
    w.append(el('span', 'ub' + (ul.hard ? ' hard' : ''), ul.hard ? '해금' : '잠금'));
    w.dataset.sub2 = `${ul.hard ? '특수 해금' : '해금'}: ${ul.cond}`;
    w.classList.add(ul.hard ? 'unlock-hard' : 'unlock');
  }
  if (star3 != null && star3 >= 0.5) w.append(el('span', 'stars', '★★★'));
  return w;
}
function icon(img, name) {
  const i = el('span', 'icon', name ? name.slice(0, 1) : '');
  if (name) i.dataset.tip = name;
  if (img) { const p = new Image(); p.onload = () => { i.style.backgroundImage = `url("${img}")`; i.textContent = ''; }; p.src = img; }
  return i;
}
