// 챔피언 시너지 표 창
// 모든 파일이 같은 전역 범위를 씀 (index.html의 순서대로 불러옴: core → trend → tier → units → blitz → traits → collect → start)
'use strict';

// ---------- 챔피언 시너지 표 (경기에서 추정 + 직접 고치기) ----------
let TM = null;
async function openTraitTable() {
  if (!CHAMPS.length) CHAMPS = await ipc.champs();
  TM = await ipc.traits();
  $('tm').hidden = false;
  renderTraitTable();
}
function renderTraitTable() {
  const list = $('tm-list'); list.replaceChildren();
  if (!TM) { $('tm-sum').textContent = '아직 모은 경기가 없어서 표를 못 만들었어.'; return; }
  const traits = TM.traits;
  const over = new Set(TM.overridden || []);
  // 줄 표시: 일반 시너지가 3개 넘게 붙었거나 하나도 없는 유닛. 덜 맞는 시너지는 칩 테두리로만
  const isDoubt = (u) => !over.has(u) && ((TM.doubtUnits || []).includes(u) || !(TM.byUnit[u] || []).length);
  const good = Object.values(traits).filter((t) => !t.doubt).length;
  const site = Object.values(traits).filter((t) => t.source === 'site').length;
  $('tm-warn').hidden = !staleMsg(TM);
  $('tm-warn').textContent = staleMsg(TM);
  $('tm-sum').textContent = (site
    ? `시너지 ${site}개는 ${TM.source}에서 가져와 경기 기록 ${fmt(TM.boards)}보드와 대조했고, 나머지 ${Object.keys(traits).length - site}개(고유 시너지)는 기록에서 찾았어.`
    : `경기 기록 ${fmt(TM.boards)}보드로 추정 · 시너지 ${Object.keys(traits).length}개 중 ${good}개는 기록과 90% 넘게 맞음.`) +
    ' 노란 줄은 시너지가 너무 많거나 없는 유닛, 노란 테두리 칩은 기록과 덜 맞는 추정 시너지야.' +
    (WEB ? '' : ' 칩을 누르면 빠지고 "+ 시너지"로 더해. 고친 건 이 PC 설정에 저장되고 다시 계산해도 유지돼.');
  const champ = new Map(CHAMPS.map((c) => [c.id, c]));
  const ids = [...new Set([...(TM.seen || []), ...Object.keys(TM.byUnit)])];
  const rows = ids.map((u) => ({ u, c: champ.get(u) || { id: u, name: u, cost: 1, img: '' } }))
    .sort((a, b) => a.c.cost - b.c.cost || a.c.name.localeCompare(b.c.name, 'ko'));
  const onlyDoubt = $('tm-doubt').checked;
  const allTraits = Object.values(traits).filter((t) => !t.unique).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  let shown = 0;
  rows.forEach(({ u, c }) => {
    const doubt = isDoubt(u);
    if (onlyDoubt && !doubt) return;
    shown++;
    const row = el('div', 'tmrow' + (doubt ? ' doubt' : '') + (over.has(u) ? ' fixed' : ''));
    const left = el('div', 'tm-u'); left.append(hex(c.name, c.img, c.cost, false), el('b', null, c.name));
    const chips = el('div', 'tm-chips');
    const cur = TM.byUnit[u] || [];
    cur.forEach((t) => {
      const o = traits[t];
      const ch = el('button', 'tmchip' + (o && o.unique ? ' uniq' : '') + (o && o.doubt ? ' warn' : ''), o ? o.name : t);
      ch.dataset.tip = o ? `${o.name} · ${o.source === 'site' ? '공략 사이트 목록' : '기록에서 추정'} · 기록과 ${pct(o.fit)} 일치` : t;
      if (o && o.note) ch.dataset.sub2 = o.note;
      if (!WEB) {
        ch.dataset.sub = '누르면 이 유닛에서 빼';
        ch.onclick = async () => { TM = await ipc.setTraits(u, cur.filter((x) => x !== t)); afterTraits(); };
      }
      chips.append(ch);
    });
    if (!cur.length) chips.append(el('small', 'note', '시너지를 못 찾았어'));
    if (!WEB) {
      const sel = document.createElement('select'); sel.className = 'tm-add';
      const o0 = document.createElement('option'); o0.value = ''; o0.textContent = '+ 시너지'; sel.append(o0);
      allTraits.filter((t) => !cur.includes(t.id)).forEach((t) => { const o = document.createElement('option'); o.value = t.id; o.textContent = t.name; sel.append(o); });
      sel.onchange = async () => { if (!sel.value) return; TM = await ipc.setTraits(u, [...cur, sel.value]); afterTraits(); };
      chips.append(sel);
    }
    const side = el('div', 'tm-side');
    if (over.has(u)) {
      const r = el('button', 'link', '되돌리기');
      r.onclick = async () => { TM = await ipc.resetTraits(u); afterTraits(); };
      side.append(el('small', null, '직접 고침 · '), r);
    } else if (doubt) side.append(el('small', 'warn', '확인 필요'));
    row.append(left, chips, side);
    list.append(row);
  });
  if (!shown) list.append(el('p', 'note', '확인이 필요한 유닛이 없어.'));
}
function afterTraits() {
  META.traitMap = TM; renderTraitTable();
}
$('e-traits').onclick = openTraitTable;
$('tm-close').onclick = () => ($('tm').hidden = true);
$('tm').onclick = (e) => { if (e.target === $('tm')) $('tm').hidden = true; };
$('tm-doubt').onchange = renderTraitTable;
if (WEB) $('tm-rebuild').classList.add('webhide');
$('tm-rebuild').onclick = () => busy('tm-rebuild', '계산 중…', async () => { TM = await ipc.rebuildTraits(); afterTraits(); });
