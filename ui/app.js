(() => {
  'use strict';
  const api = window.api;
  const WEB = !!window.WEB; // 폰용 웹 페이지 (수집 없이 올려둔 결과만 봄)
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const pct = (v, d = 0) => (v * 100).toFixed(d) + '%';
  const fmt = (n) => Number(n).toLocaleString('ko-KR');
  const AREA = { asia: '아시아 한도', europe: '유럽 한도', americas: '미주 한도', sea: '동남아 한도' };
  const TIERS = ['S+', 'S', 'A', 'B', 'C', 'D'];
  const TIER_CLS = { 'S+': 't-Sp', S: 't-S', A: 't-A', B: 't-B', C: 't-C', D: 't-D' };

  let META = { platforms: [], allLabels: {}, summary: { total: 0, byPlatform: {} } };
  let LABEL = {};
  const f = { platforms: [], days: 0, minGames: 20, search: '', patch: 'latest', band: '', style: '' };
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
    if (v === 'tier') refreshSummary().then(loadStats);
    if (v === 'early') loadEarly();
    if (v === 'collect' && !WEB) { renderDataDir(); renderGh(); }
  }
  $('go-collect').onclick = () => showView('collect');

  async function refreshSummary() { setSummary(await api.summary()); }
  function setSummary(sum) {
    META.summary = sum;
    const st = $('status'); st.replaceChildren();
    st.append(el('b', null, fmt(sum.total)), '판 모음');
    if (sum.latestSet) st.append(` · 시즌 ${sum.latestSet}`);
    if (lastCollect) st.append(` · ${lastCollect} 수집`);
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
  $('f-patch').onchange = (e) => { f.patch = e.target.value; loadStats(); };
  const md = (t) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()}`; };
  function renderPatchSelect() {
    const sel = $('f-patch'); const cur = f.patch; sel.replaceChildren();
    const list = (stats && stats.patches) || [];
    const opt = (v, t) => { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.append(o); };
    opt('latest', list.length ? `최신 패치 (${list[0].patch})` : '최신 패치');
    opt('', '전체 패치');
    list.forEach((p) => opt(p.patch, `${p.patch} · ${md(p.first)}~${md(p.last)} · ${fmt(p.games)}판`));
    sel.value = cur;
  }
  $('f-search').oninput = (e) => { f.search = e.target.value.trim(); renderBoard(); };

  async function loadStats() {
    stats = await api.stats({ platforms: f.platforms, days: f.days, minGames: f.minGames, patch: f.patch, bands: f.band ? [f.band] : [] });
    const bg = stats.bandGames || {};
    $('f-band').querySelectorAll('button').forEach((b) => { if (b.dataset.v) b.title = `${fmt(bg[b.dataset.v] || 0)}판`; });
    renderPatchSelect();
    renderBoard();
  }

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

  // ---------- 티어표 ----------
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
    const ms = $('mysum'); ms.hidden = !s.mine;
    if (s.mine) {
      ms.replaceChildren();
      ms.append('내 경기 ', el('b', null, `${fmt(s.mine.n)}판`), ` · 평균 `, el('b', null, `${s.mine.avg.toFixed(2)}등`), ` · TOP4 ${pct(s.mine.top4)} · 오른쪽 "나" 열이 그 덱을 했을 때 내 평균 등수야 (메타보다 0.3등 이상 좋으면 초록, 나쁘면 빨강).`);
    }
    if (!list.length) bands.append(el('p', 'foot', f.search ? `"${f.search}"이 들어간 덱이 없어.` : '조건에 맞는 덱이 없어. 최소 판수를 낮추거나 서버를 더 골라봐.'));

    TIERS.forEach((t) => {
      const rows = list.filter((c) => c.tier === t).sort((a, b) => a.adj - b.adj);
      if (!rows.length) return;
      const band = el('section', 'band');
      const tierCell = el('div', `band-tier ${TIER_CLS[t]}`);
      if (t === 'S+') { tierCell.append('S'); tierCell.append(el('small', null, '+')); } else tierCell.textContent = t;
      tierCell.dataset.tip = TIER_TIP[t];
      tierCell.dataset.sub = '판수 50판 넘는 덱끼리 보정 평균 등수로 순위를 매겨서 잘랐어';
      const body = el('div', 'band-rows');
      rows.forEach((c) => body.append(compRow(c)));
      band.append(tierCell, body);
      bands.append(band);
    });

    const bandName = { apex: '챌·그마 로비', master: '마스터 로비', diamond: '다이아 로비' }[f.band] || '모든 티어';
    if (openKey) setTimeout(() => { const o = document.querySelector('.comp.open'); if (o) o.scrollIntoView({ block: 'start' }); }, 0);
    $('foot').textContent = `경기 ${fmt(s.games)}판, 보드 ${fmt(s.boards)}개 기준 · 시즌 ${s.set}${s.patch ? ` · 패치 ${s.patch}` : ' · 전체 패치'} · ${bandName}. 로비 티어는 그 경기를 어느 티어 플레이어를 통해 받았는지 기준이야. 패치 번호는 경기 기록의 게임 버전에서 가져와. 판수가 적은 덱은 평균 등수를 4.5 쪽으로 당겨서 티어를 매겨. 덱 이름은 아이템이 제일 많은 유닛과 가장 크게 켠 시너지로 붙였어.`;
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
  // 상위 시너지 3개를 칩으로 (유닛 수 많은 순)
  function traitChips(c) {
    const box = el('div', 'tchips');
    c.traits.slice(0, 3).forEach((t) => {
      const chip = el('span', 'tchip', t.short || t.name);
      chip.append(el('b', null, String(t.units)));
      box.append(chip);
    });
    return box;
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
  const TIER_TIP = { 'S+': '상위 7%', S: '상위 7~20%', A: '상위 20~40%', B: '상위 40~65%', C: '상위 65~85%', D: '하위 15%' };
  function compRow(c) {
    const wrap = el('article', 'comp' + (openKey === c.key ? ' open' : ''));
    const row = el('div', 'crow');
    row.tabIndex = 0;
    const lead = el('div', 'lead'); lead.append(hex(c.carry || c.name, c.carryImg, c.carryCost, true, c.carryStar3));
    const nm = el('div', 'cname');
    const title = el('b', null, c.name); title.title = c.name;
    const line = el('div', 'cline'); line.append(title, stylePill(c));
    if (c.hardUnlocks && c.hardUnlocks.length) line.append(unlockPill(c));
    const tl = traitChips(c); const ep = emblemPills(c).slice(0, 1);
    if (ep.length && tl.children.length > 2) tl.lastChild.remove();
    tl.append(...ep);
    nm.append(line, tl);
    const units = el('div', 'cunits');
    c.core.filter((u) => u.id !== c.carryId).forEach((u) => {
      const h = hex(u.name, u.img, u.cost, false, u.star3);
      if (u.flex) h.classList.add('opt');
      h.dataset.sub = `등장 ${pct(u.rate)}${u.star3 >= 0.05 ? ` · 3성 ${pct(u.star3)}` : ''}${u.flex ? ' · 바뀌는 자리' : ''}`;
      units.append(h);
    });
    const avg = el('div', 'avg' + (c.avg <= 4.0 ? ' good' : c.avg >= 4.8 ? ' bad' : ''), c.avg.toFixed(2));
    const nCell = el('div', 'stat ncell', fmt(c.n));
    if (c.lowSample) {
      avg.classList.add('low');
      nCell.append(el('small', 'lowtag', '표본 적음'));
      nCell.dataset.tip = `${fmt(c.n)}판뿐이라 운이 많이 섞였을 수 있어`;
      nCell.dataset.sub = `평균 ${c.avg.toFixed(2)}등 ±${c.ci.toFixed(2)} · 그래서 S+는 안 줘`;
    }
    if (c.lowSample) wrap.classList.add('lowrow');
    row.append(lead, nm, units, avg,
      el('div', 'stat', pct(c.top4)), el('div', 'stat', pct(c.win)), el('div', 'stat', pct(c.pick, 1)), nCell, myCell(c));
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
    const list = [['sum', '요약'], ['item', '아이템'], ['unit', '유닛'], ['vs', '상대']];
    if (c.mine) list.push(['me', `나 (${c.mine.n}판)`]);
    if (!list.some(([k]) => k === detailTab)) detailTab = 'sum';
    list.forEach(([k, t]) => {
      const b = el('button', 'dtab' + (detailTab === k ? ' on' : ''), t);
      b.onclick = (e) => { e.stopPropagation(); detailTab = k; const nd = el('div', 'detail'); buildDetail(nd, c); d.replaceWith(nd); };
      tabs.append(b);
    });
    const meta = el('div', 'dmeta');
    meta.append(`평균 ${c.avg.toFixed(2)}등 ±${c.ci.toFixed(2)}`, el('small', null, ' (95% 범위, 판수가 적으면 넓어져)'));
    const head = el('div', 'dhead'); head.append(tabs, meta);
    d.append(head);
    const body = el('div', 'dbody');
    ({ sum: tabSummary, item: tabItems, unit: tabUnits, vs: tabVs, me: tabMe })[detailTab](body, c);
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
    ex.append(kv('판수', `${fmt(c.n)}판 (픽률 ${pct(c.pick, 1)})`));
    if (c.dmg != null) ex.append(kv('플레이어에게 준 피해량', fmt(Math.round(c.dmg))));
    if (c.elim != null) ex.append(kv('처치한 플레이어', c.elim.toFixed(2) + '명'));
    if (c.goldOut != null) ex.append(kv('4등 밖일 때 남긴 골드', Math.round(c.goldOut) + '골드'));
    if (c.dmg == null) ex.append(el('p', 'note', '피해량·남긴 골드는 다음 수집부터 쌓여.'));
    bot.append(ct, ts, ex);
    body.append(top, bot);
  }

  function tabItems(body, c) {
    const holders = c.core.filter((u) => u.itemRate >= 0.3 && u.items.length)
      .sort((a, b) => (b.id === c.carryId) - (a.id === c.carryId) || b.itemRate - a.itemRate).slice(0, 4);
    const grid = el('div', 'dgrid two');
    holders.forEach((u) => {
      const card = el('section', 'icard' + (u.id === c.carryId ? ' carry' : ''));
      const h = el('div', 'icard-h');
      h.append(hex(u.name, u.img, u.cost, false), el('b', null, u.name), el('small', null, `템 받는 판 ${pct(u.itemRate)}${u.id === c.carryId ? ' · 메인 캐리' : ''}`));
      card.append(h);
      const tbl = el('div', 'itbl');
      const hh = el('div', 'itrow ithead'); ['', '아이템', '사용률', '끼면'].forEach((t) => hh.append(el('span', null, t))); tbl.append(hh);
      u.items.forEach((it) => {
        const r = el('div', 'itrow');
        const ic = icon(it.img, it.name);
        const mid = el('div'); mid.append(el('div', 'nm', it.name));
        const rate = el('div', 'rt'); rate.append(bar2(it.rate), el('span', 'pc', pct(it.rate)));
        const dv = deltaEl(it.delta); dv.dataset.tip = '이 템을 꼈을 때 평균 등수 변화'; dv.dataset.sub = it.delta == null ? '판수가 적어서 비교 안 함' : `낀 판 ${avgTxt(it.avg)}등 · ${fmt(it.n)}판`;
        r.append(ic, mid, rate, dv);
        tbl.append(r);
      });
      card.append(tbl);
      if (u.sets.length) {
        card.append(el('h4', null, '자주 가는 3템'));
        u.sets.forEach((st) => {
          const r = el('div', 'setrow');
          const ics = el('span', 'seticons'); st.items.forEach((it) => ics.append(icon(it.img, it.name)));
          r.append(ics, el('span', 'pc', `${pct(st.rate)} · ${fmt(st.n)}판`), el('span', 'av' + avgCls(st.avg), avgTxt(st.avg)));
          card.append(r);
        });
      }
      grid.append(card);
    });
    if (!holders.length) grid.append(el('p', 'note', '아이템 데이터가 부족해.'));
    body.append(grid);

    if (c.emblems.length) {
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
  }

  function tabUnits(body, c) {
    const sec = section('유닛', '"있으면"은 그 유닛이 보드에 있을 때와 없을 때 평균 등수 차이');
    const tbl = el('div', 'utbl');
    const hh = el('div', 'urow2 uhead'); ['', '유닛', '있으면', '별에 따라', '템 받는 판'].forEach((t) => hh.append(el('span', null, t))); tbl.append(hh);
    const rowOf = (u) => {
      const r = el('div', 'urow2' + (u.id === c.carryId ? ' carry' : '') + (u.flex ? ' flex' : ''));
      const nm = el('div', 'un'); nm.append(el('b', null, u.name), el('small', null, `등장 ${pct(u.rate)}${u.flex ? ' · 바뀌는 자리' : ''}`));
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
      const ir = el('div', 'rt'); ir.append(bar2(u.itemRate), el('span', 'pc', pct(u.itemRate)));
      r.append(hex(u.name, u.img, u.cost, false, u.star3), nm, imp, st, ir);
      return r;
    };
    c.core.slice().sort((a, b) => (b.id === c.carryId) - (a.id === c.carryId) || b.itemRate - a.itemRate || b.rate - a.rate).forEach((u) => tbl.append(rowOf(u)));
    if (c.flex.length) {
      const sep = el('div', 'usep', '다른 선택지 (보드에 없는 유닛 중 12% 이상)'); tbl.append(sep);
      c.flex.forEach((u) => tbl.append(rowOf({ ...u, flex: true })));
    }
    sec.append(tbl);
    const hardHere = [...c.core, ...c.flex].filter((u) => u.unlock && u.unlock.hard);
    if (hardHere.length) sec.append(el('p', 'note warnnote', `${hardHere.map((u) => u.name).join(', ')}은(는) 해금한 판에서만 기록에 나와서 "있으면" 수치가 실제보다 좋게 보여. 해금 조건을 노릴 수 있을 때만 참고해.`));
    body.append(sec);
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

  function itemRow(it) {
    const r = el('div', 'irow');
    const mid = el('div'); mid.append(el('div', 'nm', it.name));
    const tr = el('div', 'track'); const fill = el('i'); fill.style.width = Math.min(100, it.rate * 100) + '%'; tr.append(fill); mid.append(tr);
    r.append(icon(it.img), mid, el('span', 'pc', pct(it.rate)));
    return r;
  }
  function kv(k, v) { const r = el('div', 'kv'); r.append(el('span', null, k), el('span', null, v)); return r; }

  // ---------- 초반 추천 ----------
  const MINI = new URLSearchParams(location.search).get('mini') === '1';
  const E = { comps: {}, done: {}, units: new Set() }; // units: 챔피언 id
  let ITEMIMG = {}, CHAMPS = [], earlyStats = null;
  const TIERCLS2 = { 'S+': 'ttc-Sp', S: 'ttc-S', A: 'ttc-A', B: 'ttc-B', C: 'ttc-C', D: 'ttc-D' };
  const byOutName = () => { const m = {}; META.recipes.list.forEach(([a, b, o]) => (m[o.replace(/\s+/g, '')] = [a, b])); return m; };
  const recipeFor = (nm, cache = byOutName()) => cache[String(nm).replace(/\s+/g, '')] || null;

  async function loadEarly() {
    const R = META.recipes; R.components.forEach((c) => { if (E.comps[c] == null) E.comps[c] = 0; });
    [ITEMIMG, CHAMPS] = await Promise.all([api.itemImgs(), api.champs()]);
    earlyStats = await api.stats({ platforms: f.platforms, days: f.days, minGames: Math.min(10, f.minGames), patch: f.patch, bands: f.band ? [f.band] : [] });
    const s = earlyStats;
    const bandName = { apex: '챌·그마', master: '마스터', diamond: '다이아' }[f.band] || '모든 티어';
    $('e-basis').textContent = s.games ? `기준: ${s.patch ? `패치 ${s.patch}` : '전체 패치'} · ${bandName} · ${f.platforms.length ? f.platforms.map((p) => LABEL[p]).join('·') : '전체 서버'} · 경기 ${fmt(s.games)}판 · 덱 ${s.comps.length}개` : '아직 기준이 될 경기가 없어. 데이터 수집부터 해줘.';
    renderEarly();
  }

  // 지금 덱 데이터에 나오는 챔피언만 코스트별로
  function unitPool() {
    const seen = new Map();
    (earlyStats ? earlyStats.comps : []).forEach((c) => [...c.core, ...(c.flex || [])].forEach((u) => { if (!seen.has(u.id)) seen.set(u.id, u); }));
    return [...seen.values()].sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name, 'ko'));
  }
  // 덱들에서 캐리가 자주 끼는 완성템
  function itemPool() {
    const cnt = {};
    (earlyStats ? earlyStats.comps : []).forEach((c) => c.core.forEach((u) => u.items.forEach((it) => {
      if (/상징/.test(it.name) || !recipeFor(it.name)) return;
      cnt[it.name] = (cnt[it.name] || 0) + it.n;
    })));
    return Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 24).map(([n]) => n);
  }

  function renderEarlyInputs() {
    const R = META.recipes;
    // 재료
    const box = $('e-comps'); box.replaceChildren();
    R.components.forEach((c) => {
      const n = E.comps[c] || 0;
      const b = el('button', 'ecomp' + (n ? ' on' : ''));
      b.dataset.tip = c;
      if (ITEMIMG[c]) b.style.backgroundImage = `url("${ITEMIMG[c]}")`; else b.append(el('span', 'lbl', R.short[c] || c));
      if (n) b.append(el('span', 'cnt', String(n)));
      b.onclick = () => { E.comps[c] = Math.min(9, n + 1); renderEarly(); };
      b.oncontextmenu = (ev) => { ev.preventDefault(); E.comps[c] = Math.max(0, n - 1); renderEarly(); };
      box.append(b);
    });
    // 완성템
    const db = $('e-done'); db.replaceChildren();
    itemPool().forEach((nm) => {
      const n = E.done[nm] || 0;
      const b = el('button', 'edoneb' + (n ? ' on' : ''));
      b.dataset.tip = nm; const rc = recipeFor(nm); if (rc) b.dataset.sub = rc.map((x) => R.short[x] || x).join(' + ');
      if (ITEMIMG[nm]) b.style.backgroundImage = `url("${ITEMIMG[nm]}")`; else b.textContent = nm.slice(0, 2);
      if (n) b.append(el('span', 'cnt', String(n)));
      b.onclick = () => { E.done[nm] = Math.min(5, n + 1); renderEarly(); };
      b.oncontextmenu = (ev) => { ev.preventDefault(); E.done[nm] = Math.max(0, n - 1); renderEarly(); };
      db.append(b);
    });
    // 유닛 (코스트별 줄)
    const g = $('e-grid'); g.replaceChildren();
    const pool = unitPool();
    const isHard = (u) => { const x = (META.unlocks || {})[u.name]; return x && x.hard; };
    [1, 2, 3, 4, 5, 'hard'].forEach((cost) => {
      const list = cost === 'hard' ? pool.filter(isHard) : pool.filter((u) => !isHard(u) && Math.min(5, u.cost) === cost);
      if (!list.length) return;
      const row = el('div', 'egrow');
      row.append(el('span', 'egcost k' + (cost === 'hard' ? '7' : cost), cost === 'hard' ? '특' : `${cost}`));
      if (cost === 'hard') row.dataset.tip = '특수 해금 유닛', row.dataset.sub = '해금했으면 골라줘. 안 고르면 이 유닛이 필요한 덱은 순위가 내려가.';
      const cells = el('div', 'egcells');
      list.forEach((u) => {
        const h = hex(u.name, u.img, u.cost, false);
        h.classList.add('pick');
        if (E.units.has(u.id)) h.classList.add('sel');
        h.onclick = () => { E.units.has(u.id) ? E.units.delete(u.id) : E.units.add(u.id); renderEarly(); };
        cells.append(h);
      });
      row.append(cells);
      g.append(row);
    });
    $('e-ucount').textContent = E.units.size ? `${E.units.size}명 골랐어 · 다시 누르면 빼기` : '클릭해서 고르기';
  }

  // 지금 가진 재료 + 완성템으로 아이템 목록을 순서대로 만들 수 있나
  function itemStatus(itemNames) {
    const cache = byOutName();
    const left = { ...E.comps }; const done = { ...E.done };
    return itemNames.map((nm) => {
      if ((done[nm] || 0) > 0) { done[nm]--; return { state: 'have' }; }
      const r = recipeFor(nm, cache); if (!r) return { state: 'none' };
      const need = r[0] === r[1] ? { [r[0]]: 2 } : { [r[0]]: 1, [r[1]]: 1 };
      const missing = Object.entries(need).filter(([k, n]) => (left[k] || 0) < n).map(([k, n]) => META.recipes.short[k] || k);
      if (!missing.length) { Object.entries(need).forEach(([k, n]) => (left[k] -= n)); return { state: 'now' }; }
      return { state: 'need', missing };
    });
  }

  function scoreEarly(c) {
    const cache = byOutName();
    // 완성템도 재료로 풀어서 계산
    const H = { ...E.comps };
    Object.entries(E.done).forEach(([nm, k]) => { const r = recipeFor(nm, cache); if (r && k) r.forEach((x) => (H[x] = (H[x] || 0) + k)); });
    const total = Object.values(H).reduce((a, b) => a + b, 0);
    const why = [];
    let itemFit = null;
    if (total) {
      const dTotal = Object.values(c.demand).reduce((a, b) => a + b, 0) || 1;
      let overlap = 0; const waste = [];
      for (const [k, v] of Object.entries(H)) {
        if (!v) continue;
        const d = c.demand[k] || 0;
        overlap += Math.min(v / total, d / dTotal);
        if (d < 0.3) waste.push(META.recipes.short[k] || k);
      }
      itemFit = Math.max(0, Math.min(1, (overlap - 0.15) / 0.65));
      // 이미 가진 완성템이 이 덱 캐리템인지
      const carryItems = c.items.map((i) => i.name);
      const doneHit = Object.keys(E.done).filter((nm) => E.done[nm] && carryItems.includes(nm));
      if (doneHit.length) { itemFit = Math.min(1, itemFit + 0.15 * doneHit.length); why.push(['ok', `가진 템이 ${c.carry} 템: ${doneHit.join(', ')}`]); }
      if (waste.length) why.push(['warn', `안 쓰는 재료: ${waste.join(', ')}`]);
    }
    let unitFit = null; const have = new Set();
    if (E.units.size) {
      let sum = 0;
      c.core.forEach((u) => { if (E.units.has(u.id)) { have.add(u.id); sum += Math.min(1, u.rate + 0.2); } });
      (c.flex || []).forEach((u) => { if (E.units.has(u.id) && !have.has(u.id)) { have.add(u.id); sum += u.rate; } });
      unitFit = Math.min(1, sum / E.units.size);
      if (have.size) why.push(['ok', `붙은 유닛 ${have.size}명 들어감`]);
      
    }
    let strength = Math.max(0, Math.min(1, (5.0 - c.avg) / 1.6));
    // 특수 해금 유닛이 핵심인데 아직 해금 안 했으면 순위를 내림 (해금한 판만 기록돼 성적이 부풀려져 있음)
    const missingHard = (c.hardUnlocks || []).filter((u) => !E.units.has(u.id));
    if (missingHard.length) { strength *= 0.55; why.push(['warn', `${missingHard.map((u) => u.name).join('·')} 해금 필요`]); }
    if (c.lowSample) strength *= 0.85;
    const mustEmb = (c.needEmblems || []).filter((e) => e.must);
    if (mustEmb.length) {
      const hasEmb = mustEmb.some((e) => E.done[e.name]);
      const hasMat = (E.comps['뒤집개'] || 0) + (E.comps['프라이팬'] || 0) > 0;
      if (hasEmb) why.push(['ok', `${mustEmb[0].name} 있음`]);
      else { if (!hasMat) strength *= 0.7; why.push(['warn', `${mustEmb.map((e) => e.name).join('·')} 필요${hasMat ? '' : ' (뒤집개·프라이팬 없음)'}`]); }
    }
    const wI = itemFit == null ? 0 : 0.45, wU = unitFit == null ? 0 : 0.45;
    const score = (itemFit || 0) * wI + (unitFit || 0) * wU + strength * (1 - (wI + wU) / 1.5);
    return { score, itemFit, unitFit, strength, why, have };
  }

  // 큰 카드: 다음에 모을 유닛 + 템 우선순위
  function bigCard(r, rank) {
    const { c } = r;
    const card = el('article', 'rec big' + (rank === 0 ? ' first' : ''));
    const head = el('div', 'rec-head');
    const lead = el('div', 'lead'); lead.append(hex(c.carry || c.name, c.carryImg, c.carryCost, true, c.carryStar3));
    const nm = el('div', 'rec-title');
    const t1 = el('div', 'rec-name'); t1.append(el('span', `tierbadge2 ${TIERCLS2[c.tier]}`, c.tier), el('b', null, c.name), stylePill(c));
    if (c.hardUnlocks && c.hardUnlocks.length) t1.append(unlockPill(c));
    const tl = traitChips(c); tl.append(...emblemPills(c).slice(0, 2));
    nm.append(t1, tl);
    const side = el('div', 'rec-side');
    side.append(el('div', 'avg' + (c.avg <= 4.0 ? ' good' : c.avg >= 4.8 ? ' bad' : ''), c.avg.toFixed(2)), el('small', null, `평균 등수 · ${fmt(c.n)}판`));
    head.append(lead, nm, side);
    card.append(head);
    if (r.why.length) { const w = el('div', 'rec-why'); r.why.forEach(([cls, t]) => w.append(el('span', cls, t))); card.append(w); }
    if (r.variants && r.variants.length) {
      const vv = el('div', 'rec-var'); vv.append(el('span', 'vl', '비슷한 덱'));
      r.variants.forEach((v) => {
        const b = el('button', 'vchip', `${v.name} `); b.append(el('b', null, v.avg.toFixed(2)));
        b.onclick = (e) => { e.stopPropagation(); if (MINI) return; openKey = v.key; showView('tier'); };
        vv.append(b);
      });
      card.append(vv);
    }

    const cols = el('div', 'rec-cols');
    // 다음에 모을 유닛: 안 가진 핵심 유닛 (리롤 덱은 3성 갈 유닛 먼저, 아니면 싼 유닛부터)
    const need = c.core.filter((u) => !E.units.has(u.id) && !(u.unlock && u.unlock.hard))
      .sort((a, b) => (c.style.kind === 'reroll' ? (b.star3 >= 0.5) - (a.star3 >= 0.5) : 0) || a.cost - b.cost || b.rate - a.rate).slice(0, 6);
    const ucol = el('div', 'rc');
    ucol.append(el('h4', null, '다음에 모을 유닛'));
    const ul = el('div', 'rc-units');
    need.forEach((u) => {
      const it = el('div', 'rc-u');
      it.append(hex(u.name, u.img, u.cost, false, u.star3), el('span', null, shortLabel(u.name)));
      if (c.style.kind === 'reroll' && u.star3 >= 0.5) it.append(el('small', 'r3', '3성'));
      ul.append(it);
    });
    if (!need.length) ul.append(el('span', 'note', '핵심 유닛 다 있어'));
    ucol.append(ul);
    const hardNeed = (c.hardUnlocks || []).filter((u) => !E.units.has(u.id));
    hardNeed.forEach((u) => ucol.append(el('p', 'note warnnote', `해금 필요 · ${u.name}: ${u.cond}`)));
    // 템 우선순위: 캐리 템 (끼면 좋아지는 순, 없으면 많이 쓰는 순)
    const carryU = c.core.find((u) => u.id === c.carryId);
    const its = (carryU ? carryU.items : []).slice().sort((a, b) => (a.delta == null ? 9 : a.delta) - (b.delta == null ? 9 : b.delta) || b.rate - a.rate).slice(0, 4);
    const st = itemStatus(its.map((i) => i.name));
    const icol = el('div', 'rc');
    icol.append(el('h4', null, `${c.carry || '캐리'} 템 우선순위`));
    its.forEach((i, k) => {
      const row = el('div', 'rc-i');
      const s2 = st[k];
      const badge = s2.state === 'have' ? el('span', 'st have', '있음') : s2.state === 'now' ? el('span', 'st now', '✓ 지금 가능') : s2.state === 'need' ? el('span', 'st need', `${s2.missing.join('·')} 필요`) : el('span', 'st', '');
      const ic = icon(i.img, i.name); if (i.delta != null) ic.dataset.sub = `끼면 ${signed(i.delta)}등`;
      row.append(ic, el('span', 'nm', i.name), badge);
      icol.append(row);
    });
    cols.append(ucol, icol);
    card.append(cols);
    card.querySelector('.rec-head').onclick = () => { if (MINI) return; openKey = c.key; showView('tier'); };
    return card;
  }
  const shortLabel = (n) => ({ '트위스티드 페이트': '트페', '미스 포츈': '미포', '누누와 윌럼프': '누누', '레나타 글라스크': '레나타', '문도 박사': '문도' }[n] || n);

  function smallCard(r) {
    const { c } = r;
    const card = el('article', 'rec small');
    const nm = el('div', 'rec-name');
    nm.append(el('span', `tierbadge2 ${TIERCLS2[c.tier]}`, c.tier), el('b', null, c.name), stylePill(c));
    if (c.hardUnlocks && c.hardUnlocks.length) nm.append(unlockPill(c));
    nm.append(...emblemPills(c).filter((p) => p.classList.contains('must')));
    const side = el('div', 'rec-side'); side.append(el('span', 'avg' + (c.avg <= 4.0 ? ' good' : c.avg >= 4.8 ? ' bad' : ''), c.avg.toFixed(2)));
    const why = el('div', 'rec-why'); r.why.slice(0, 2).forEach(([cls, t]) => why.append(el('span', cls, t)));
    const mid = el('div'); mid.append(nm, why);
    card.append(hex(c.carry || c.name, c.carryImg, c.carryCost, false), mid, side);
    card.onclick = () => { if (MINI) return; openKey = c.key; showView('tier'); };
    return card;
  }

  function renderEarly() {
    renderEarlyInputs();
    const box = $('e-recs'); box.replaceChildren();
    const s = earlyStats;
    if (!s || !s.comps.length) { box.append(el('p', 'note', '추천할 덱 데이터가 아직 없어.')); return; }
    const anyInput = Object.values(E.comps).some(Boolean) || Object.values(E.done).some(Boolean) || E.units.size;
    $('e-hint').textContent = anyInput ? '재료·템 적합도, 유닛 겹침, 덱 성적을 합쳐서 매긴 순서야.' : '재료나 유닛을 넣으면 순서가 바뀌어. 지금은 성적순이야.';
    let all = s.comps.map((c) => ({ c, ...scoreEarly(c) }));
    // 유닛을 골랐으면 그 유닛이 하나라도 들어가는 덱만 추천
    if (E.units.size) {
      const fit = all.filter((r) => r.have.size);
      if (fit.length) all = fit;
      else box.append(el('p', 'note warnnote', '고른 유닛이 들어가는 덱이 없어서 템·성적 기준으로 보여줄게.'));
    }
    // 같은 캐리 덱은 하나로 묶어서 다양한 방향을 보여줌 (나머지는 카드 안 "비슷한 덱"으로)
    const seen = new Map(), uniq = [];
    all.sort((a, b) => b.score - a.score).forEach((r) => {
      const k = r.c.carryId || r.c.key;
      if (seen.has(k)) { const rep = seen.get(k), v = rep.variants; if (v.length < 3 && r.c.avg <= Math.min(4.5, rep.c.avg + 0.6) && r.c.name !== rep.c.name) v.push(r.c); return; }
      r.variants = []; seen.set(k, r); uniq.push(r);
    });
    const ranked = uniq.slice(0, MINI ? 6 : 8);
    ranked.slice(0, 3).forEach((r, i) => box.append(bigCard(r, i)));
    if (ranked.length > 3) {
      box.append(el('h4', 'more-h', '다른 후보'));
      ranked.slice(3).forEach((r) => box.append(smallCard(r)));
    }
  }

  function resetEarly() { Object.keys(E.comps).forEach((k) => (E.comps[k] = 0)); E.done = {}; E.units.clear(); renderEarly(); }
  $('e-reset').onclick = resetEarly;
  $('e-mini').onclick = () => api.openMini();
  if (MINI) {
    document.body.classList.add('mini');
    $('minibar').hidden = false;
    $('mini-reset').onclick = resetEarly;
    $('mini-close').onclick = () => api.closeMini();
    $('mini-op').oninput = (e) => api.miniOpacity(Number(e.target.value) / 100);
  }

  // ---------- 수집 ----------
  function renderPlatToggles(sel) {
    const box = $('c-plat'); box.replaceChildren();
    META.platforms.forEach((p) => {
      const l = el('label'); const cb = el('input'); cb.type = 'checkbox'; cb.value = p.id; cb.checked = sel.includes(p.id);
      cb.onchange = () => { updateEta(); renderTiles(lastProgress); };
      l.append(cb, p.label, el('small', null, AREA[p.region] || ''));
      box.append(l);
    });
  }
  const checked = (id) => [...$(id).querySelectorAll('input:checked')].map((i) => i.value);
  function gather() {
    return {
      apiKey: $('key').value.trim(), keyType: 'dev',
      riotId: $('riot-id').value.trim(), myPlatform: $('my-plat').value || 'KR',
      autoStart: $('autostart').checked,
      platforms: checked('c-plat'), tiers: checked('c-tier'),
      playersPerPlatform: Number($('n-players').value) || 30,
      maxNewMatches: Number($('n-max').value) || 250,
      mode: 'patch',
      repeat: $('repeat').checked,
      repeatMinutes: Math.max(5, Number($('repeat-min').value) || 20)
    };
  }
  function updateEta() {
    const o = gather();
    if (!o.platforms.length) { $('eta').textContent = '서버를 하나 이상 골라줘.'; return; }
    const mins = Math.max(1, Math.ceil((o.playersPerPlatform * 1.5 + o.maxNewMatches) / 47.5));
    const rep = o.repeat ? ` 그 뒤로 ${o.repeatMinutes}분마다 새 경기를 이어서 받아. 중지를 누를 때까지 계속 돌아.` : '';
    $('eta').textContent = `한 회차에 약 ${mins}분 걸려 (서버마다 새 경기 ${fmt(o.maxNewMatches)}판까지).${rep}`;
    updatePatchInfo();
  }
  async function updatePatchInfo() {
    const o = gather(); const box = $('patchinfo');
    if (o.mode !== 'patch') { box.hidden = true; return; }
    box.hidden = false;
    const info = await api.patchInfo(o.platforms);
    const d = new Date(info.startMs);
    const when = `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    box.replaceChildren();
    if (info.source === 'table') box.append('패치 ', el('b', null, info.patch), ` 시작(${when}) 이후 경기를 모아. 새 패치가 나오면 lib\\patches.js 일정표에 한 줄 추가하면 돼.`);
    else if (info.source === 'auto') box.append('패치 ', el('b', null, info.patch), ` 시작(추정 ${when}) 이후 경기를 모아. 패치가 바뀌면 자동으로 새 패치 기준으로 넘어가.`);
    else box.append(`아직 패치 경계를 못 봐서 처음엔 ${when}부터 훑어. 한 번 모으고 나면 패치 시작 시점을 알아서 찾아.`);
  }
  $('repeat').onchange = updateEta;
  $('repeat-min').oninput = updateEta;
  ['n-players', 'n-max'].forEach((id) => ($(id).oninput = updateEta));
  const saveQuiet = () => api.setSettings({ riotId: $('riot-id').value.trim(), myPlatform: $('my-plat').value, autoStart: $('autostart').checked });
  $('riot-id').onchange = saveQuiet; $('my-plat').onchange = saveQuiet; $('autostart').onchange = saveQuiet;
  $('prune-patch').onclick = async () => {
    if (!confirm('지금 패치보다 이전 경기(지난 시즌 포함)를 지울까? 지우기 전에 데이터 폴더 안 backup 폴더에 복사본을 남겨.')) return;
    const r = await api.prune('patch');
    log(`지난 패치 경기 ${fmt(r.removed)}판 정리했어.`);
    setSummary(r.summary); stats = null;
  };

  $('key').addEventListener('input', () => {
    const k = $('key'); const clean = k.value.replace(/[\s"'`]/g, '');
    if (clean !== k.value) k.value = clean;
    $('keymsg').hidden = true;
  });
  $('key-show').onclick = () => { const k = $('key'); k.type = k.type === 'password' ? 'text' : 'password'; $('key-show').textContent = k.type === 'password' ? '보기' : '숨기기'; };
  $('key-test').onclick = async () => {
    const m = $('keymsg'); const key = $('key').value.trim();
    const say = (cls, t) => { m.className = 'keymsg ' + cls; m.textContent = t; m.hidden = false; };
    if (!key) return say('bad', '키를 먼저 넣어줘.');
    if (!/^RGAPI-[0-9a-f-]{36}$/i.test(key)) return say('bad', `키 형식이 달라 보여. RGAPI- 뒤에 36자가 와야 하는데 지금 전체 ${key.length}자야.`);
    say('', '확인하는 중…');
    const r = await api.testKey(key, checked('c-plat')[0] || 'KR');
    say(r.ok ? 'ok' : 'bad', r.msg);
    if (r.ok) api.setSettings({ apiKey: key });
  };
  $('open-portal').onclick = () => api.openPortal();
  $('open-folder').onclick = () => api.openFolder();

  // ---------- 데이터 폴더 ----------
  async function renderDataDir() {
    const d = await api.dataDir();
    $('datadir').hidden = !d.oneDrive && d.isDefault; // 원드라이브도 없고 기본 위치면 숨김 (깃허브 백업을 쓰면 됨)
    $('dd-path').textContent = d.path + (d.isDefault ? ' (이 PC 안)' : '');
    const onOd = d.oneDrive && d.path.toLowerCase() === d.oneDrive.toLowerCase();
    $('dd-onedrive').hidden = onOd || !d.oneDrive;
    $('dd-default').hidden = d.isDefault;
    $('dd-msg').textContent = d.other ? `지금 다른 PC(${d.other})가 이 폴더로 수집 중이야. 여기선 보기만 하고 수집은 그쪽이 끝난 뒤에 해줘.`
      : onOd ? '원드라이브에 있어. 다른 PC에서도 앱 설정에서 "원드라이브로 옮기기"를 누르면 같은 데이터를 써. 수집은 한 번에 한 PC만.'
      : !d.oneDrive && d.isDefault ? '이 PC에서 원드라이브를 못 찾았어. 쓰려면 "다른 폴더 고르기"로 원드라이브 안 폴더를 골라줘.' : '';
  }
  async function moveDataDir(kind) {
    const r = await api.setDataDir(kind);
    if (r.canceled) return;
    if (r.error) { $('dd-msg').textContent = r.error; return; }
    const n = Object.values(r.moved || {}).reduce((a, b) => a + b, 0);
    log(`데이터 폴더를 옮겼어: ${r.path}${n ? ` · 경기 ${fmt(n)}판 합침` : ''}`);
    setSummary(r.summary); stats = null; earlyStats = null;
    renderDataDir();
  }
  // ---------- 깃허브 연결: 데이터 백업 + 폰에서 보기 ----------
  const whenTxt = (t) => (t ? new Date(t).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
  const say2 = (id, text, bad) => { const m = $(id); m.className = 'hint' + (bad ? ' badtxt' : ''); m.textContent = text || ''; };
  function renderWeb(w, msg, bad) {
    $('w-repo').value = w.repo || '';
    $('w-auto').checked = w.auto;
    $('w-token').placeholder = w.hasToken ? '저장된 토큰 있음 · 바꿀 때만 새로 붙여넣기' : 'github_pat_…';
    say2('w-msg', msg || (w.hasToken ? `주소: ${w.url}${w.lastAt ? ` · 마지막 ${whenTxt(w.lastAt)}` : ' · 아직 안 올렸어'}${w.lastMsg ? ` · ${w.lastMsg}` : ''}` : ''), bad);
  }
  function renderSync(d, msg, bad) {
    $('d-repo').value = d.repo || '';
    $('d-auto').checked = d.auto;
    $('g-datarepo').textContent = (d.repo || '').split('/')[1] || 'TFT-Stats-data';
    say2('d-msg', msg || (d.hasToken ? `${d.lastAt ? `마지막으로 올린 시각 ${whenTxt(d.lastAt)}` : '아직 안 올렸어'}${d.lastMsg ? ` · ${d.lastMsg}` : ''}` : '토큰을 넣으면 쓸 수 있어. 다른 PC에서는 같은 토큰을 넣고 "받아오기"를 누르면 돼.'), bad);
  }
  async function renderGh() { renderWeb(await api.web()); renderSync(await api.sync()); }
  $('w-tokenpage').onclick = () => api.openGithub('token');
  $('w-pagespage').onclick = () => api.openGithub('pages');
  $('w-open').onclick = () => api.openWeb();
  $('w-auto').onchange = async () => renderWeb(await api.setWeb({ repo: $('w-repo').value, auto: $('w-auto').checked }));
  $('w-repo').onchange = $('w-auto').onchange;
  $('d-auto').onchange = async () => renderSync(await api.setSync({ repo: $('d-repo').value, auto: $('d-auto').checked }));
  $('d-repo').onchange = $('d-auto').onchange;
  $('w-save').onclick = async () => {
    const t = $('w-token').value.trim();
    if (!t) return say2('g-msg', '토큰을 붙여넣어줘.', true);
    say2('g-msg', '확인하는 중…');
    await api.setSync({ repo: $('d-repo').value, auto: $('d-auto').checked });
    await api.setWeb({ repo: $('w-repo').value, auto: $('w-auto').checked });
    const r = await api.webToken(t);
    $('w-token').value = '';
    say2('g-msg', r.error || r.msg, !!r.error);
    renderWeb(await api.web()); renderSync(await api.sync());
  };
  $('w-token').addEventListener('input', () => { const k = $('w-token'); const c = k.value.replace(/[\s"'`]/g, ''); if (c !== k.value) k.value = c; });
  async function busy(id, label, fn) {
    const b = $(id); const old = b.textContent; b.disabled = true; b.textContent = label;
    try { return await fn(); } finally { b.disabled = false; b.textContent = old; }
  }
  $('w-publish').onclick = () => busy('w-publish', '올리는 중…', async () => {
    const r = await api.publish();
    if (r.error) renderWeb(await api.web(), r.error, true);
    else { renderWeb(r, `${r.msg} · 1~2분 뒤 ${r.url} 에 반영돼`); log(r.msg); }
  });
  const afterSync = async (r) => {
    if (r.error) return renderSync(await api.sync(), r.error, true);
    renderSync(r, r.msg); log(`데이터 백업: ${r.msg}`);
    if (r.summary) { setSummary(r.summary); stats = null; earlyStats = null; }
  };
  $('d-push').onclick = () => busy('d-push', '올리는 중…', async () => afterSync(await api.syncPush()));
  $('d-pull').onclick = () => busy('d-pull', '받는 중…', async () => afterSync(await api.syncPull()));

  $('dd-onedrive').onclick = () => moveDataDir('onedrive');
  $('dd-pick').onclick = () => moveDataDir('pick');
  $('dd-default').onclick = () => { if (confirm('이 PC 안의 원래 폴더로 되돌릴까? 지금 폴더의 경기도 합쳐서 가져와.')) moveDataDir('default'); };
  $('clear').onclick = async () => {
    if (!confirm(`모은 경기 ${fmt(META.summary.total)}판을 전부 지울까?`)) return;
    if (!confirm('정말 지울 거야? 한 번 더 확인할게. (지우기 전에 데이터 폴더 안 backup 폴더에 복사본을 하나 남겨)')) return;
    setSummary(await api.clearData()); stats = null; renderBoard();
  };

  function renderStored() {
    const s = META.summary; const box = $('stored'); box.replaceChildren();
    box.append('저장된 경기 ', el('b', null, `${fmt(s.total)}판`));
    const parts = Object.entries(s.byPlatform || {}).sort((a, b) => b[1] - a[1]).map(([p, n]) => `${LABEL[p] || p} ${fmt(n)}`);
    if (parts.length) box.append(` (${parts.join(', ')})`);
  }

  let lastProgress = {};
  function renderTiles(st) {
    lastProgress = st || {};
    const box = $('tiles'); box.replaceChildren();
    const sel = checked('c-plat');
    META.platforms.forEach((p) => {
      const s = lastProgress[p.id];
      const t = el('div', 'tile' + (sel.includes(p.id) || s ? '' : ' off'));
      const top = el('div', 'tile-top'); top.append(el('b', null, p.label), el('small', null, AREA[p.region] || ''));
      const stored = (META.summary.byPlatform || {})[p.id] || 0;
      const big = el('div', 'tile-big', fmt(stored)); big.append(el('small', null, '판 저장'));
      let phase = sel.includes(p.id) ? '대기 중' : '수집 안 함', cls = '';
      let w = 0;
      if (s) {
        if (s.error) { phase = s.error; cls = 'bad'; }
        else if (s.phase === '완료') { phase = `끝 · 새 경기 ${fmt(s.added || 0)}판${s.left ? ` · 남은 ${fmt(s.left)}판은 다음 회차에` : ''}`; cls = 'ok'; w = 100; }
        else if (s.phase === '중지됨') { phase = `중지 · 새 경기 ${fmt(s.added || 0)}판`; w = 100; }
        else if (s.waiting) { phase = `호출 한도 대기 · 약 ${s.waiting}초`; cls = 'wait'; }
        else {
          const base = { '랭커 목록': 2, '경기 목록': 5, '경기 받는 중': 30 }[s.phase] || 0;
          const span = s.phase === '경기 목록' ? 25 : s.phase === '경기 받는 중' ? 70 : 0;
          w = base + (s.total ? (s.done / s.total) * span : 0);
          phase = `${s.phase}${s.total ? ` ${fmt(s.done)}/${fmt(s.total)}` : ''}${s.added ? ` · 새 경기 ${fmt(s.added)}` : ''}`;
        }
        if (s.waiting && !s.error && s.phase !== '완료') {
          const base = { '랭커 목록': 2, '경기 목록': 5, '경기 받는 중': 30 }[s.phase] || 0;
          const span = s.phase === '경기 목록' ? 25 : s.phase === '경기 받는 중' ? 70 : 0;
          w = base + (s.total ? (s.done / s.total) * span : 0);
        }
      }
      const tr = el('div', 'ptrack'); const fl = el('div', 'pfill'); fl.style.width = Math.round(w) + '%'; tr.append(fl);
      t.append(top, big, el('div', 'tile-ph ' + cls, phase), tr);
      box.append(t);
    });
  }

  function log(m) {
    const box = $('log');
    const line = el('div');
    line.append(el('span', 't', new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })), m);
    box.append(line); box.scrollTop = box.scrollHeight;
  }
  function showErr(m) { $('err').textContent = m; $('err').hidden = false; }

  $('start').onclick = async () => {
    const o = gather();
    $('err').hidden = true;
    if (!o.apiKey) return showErr('API 키를 먼저 넣어줘.');
    if (!o.platforms.length) return showErr('서버를 하나 이상 골라줘.');
    if (!o.tiers.length) return showErr('대상 티어를 하나 이상 골라줘.');
    $('start').disabled = true; $('stop').disabled = false;
    $('start').textContent = '수집하는 중…';
    log(`수집 시작: ${o.platforms.map((p) => LABEL[p] || p).join(', ')}`);
    const r = await api.start(o);
    $('start').disabled = false; $('stop').disabled = true; $('start').textContent = '수집 시작';
    setNext(null);
    if (r.error) showErr(r.error);
    if (r.authError) showErr(r.authError);
    log(r.aborted ? '중지했어.' : r.authError ? '키 문제로 멈췄어.' : '수집이 끝났어. 덱 티어표에서 확인해봐.');
    lastCollect = new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
    if (r.summary) setSummary(r.summary);
    renderTiles(lastProgress);
  };
  $('stop').onclick = () => { api.stop(); log('중지 요청을 보냈어.'); };

  // 자동 반복: 다음 회차까지 남은 시간
  let nextTimer = null;
  function setNext(v) {
    clearInterval(nextTimer); nextTimer = null;
    const box = $('next');
    if (!v) { box.hidden = true; $('start').textContent = $('start').disabled ? '수집하는 중…' : '수집 시작'; return; }
    const tick = () => {
      const ms = Math.max(0, v.nextAt - Date.now());
      const m = Math.floor(ms / 60000), sec = Math.floor((ms % 60000) / 1000);
      box.textContent = `다음 수집까지 ${m}:${String(sec).padStart(2, '0')} · 앱을 켜두면 계속 쌓여`;
    };
    box.hidden = false; tick(); nextTimer = setInterval(tick, 1000);
    $('start').textContent = '대기 중';
  }
  api.onWait(setNext);
  api.onRound(async (r) => {
    setSummary(r.summary); renderTiles(lastProgress); updatePatchInfo();
    log(`${r.round}회차 끝 · 지금까지 ${fmt(r.summary.total)}판`);
    if ($('view-tier').classList.contains('active')) loadStats();
  });

  let lastSum = 0;
  api.onProgress(async (st) => {
    renderTiles(st);
    if (Date.now() - lastSum > 3000) { lastSum = Date.now(); setSummary(await api.summary()); renderTiles(st); }
  });
  api.onLog((m) => {
    log(m);
    // "… 약 N초 뒤" 로그를 해당 지역 타일 상태로도 보여줌
    const mm = m.match(/^(.+?) 호출 한도 대기 중 · 약 (\d+)초/);
    if (mm) {
      const area = { '아시아(한국·일본)': 'asia', '유럽': 'europe', '미주': 'americas', '동남아·오세아니아': 'sea' }[mm[1]];
      META.platforms.filter((p) => p.region === area && lastProgress[p.id]).forEach((p) => {
        lastProgress[p.id] = { ...lastProgress[p.id], waiting: Number(mm[2]) };
        setTimeout(() => { if (lastProgress[p.id]) { delete lastProgress[p.id].waiting; renderTiles(lastProgress); } }, Number(mm[2]) * 1000);
      });
      renderTiles(lastProgress);
    }
  });
  api.onNames(() => loadStats());

  // 폰: 초반 추천 화면에서 입력 ↔ 추천 사이를 버튼으로 오감
  function setupJump() {
    const btn = el('button', 'ejump'); btn.hidden = true; document.body.append(btn);
    const box = document.querySelector('#view-early .early'), out = document.querySelector('#view-early .early-out');
    if (!box || !out) return;
    const atRecs = () => out.getBoundingClientRect().top < window.innerHeight * 0.5;
    const update = () => {
      const on = $('view-early').classList.contains('active') && box.scrollHeight > box.clientHeight + 40;
      btn.hidden = !on;
      btn.textContent = atRecs() ? '↑ 재료·유닛 고르기' : '↓ 추천 덱 보기';
    };
    btn.onclick = () => { if (atRecs()) box.scrollTo({ top: 0, behavior: 'smooth' }); else out.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    box.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => setTimeout(update, 50)));
    update();
  }

  function webStamp() {
    const t = META.updatedAt ? new Date(META.updatedAt) : null;
    if (!t) return;
    const mins = Math.round((Date.now() - t) / 60000);
    const ago = mins < 60 ? `${mins}분 전` : mins < 1440 ? `${Math.round(mins / 60)}시간 전` : `${Math.round(mins / 1440)}일 전`;
    $('status').append(el('span', 'webstamp', ` · ${ago} 갱신`));
  }

  // ---------- 시작 ----------
  (async () => {
    if (WEB) {
      document.body.classList.add('web');
      [document.querySelector('.tab[data-view="collect"]'), $('f-days'), $('f-patch').closest('label'), $('e-mini'), $('go-collect')]
        .forEach((x) => x && x.classList.add('webhide'));
    }
    try { META = await api.meta(); } catch (e) {
      if (WEB) { document.body.append(el('p', 'webfail', '아직 올라온 데이터가 없어. PC 앱에서 "지금 올리기"를 먼저 해줘.')); return; }
      throw e;
    }
    LABEL = { ...(META.allLabels || {}) };
    META.platforms.forEach((p) => (LABEL[p.id] = p.label));
    const s = await api.getSettings();
    $('key').value = s.apiKey || '';
    $('riot-id').value = s.riotId || '';
    const mp = $('my-plat'); mp.replaceChildren();
    META.platforms.forEach((p) => { const o = document.createElement('option'); o.value = p.id; o.textContent = p.label; mp.append(o); });
    mp.value = s.myPlatform || 'KR';
    $('autostart').checked = s.autoStart !== false;
    renderPlatToggles(s.platforms || []);
    $('c-tier').querySelectorAll('input').forEach((i) => (i.checked = (s.tiers || []).includes(i.value)));
    $('n-players').value = s.playersPerPlatform; $('n-max').value = s.maxNewMatches;
    $('repeat').checked = s.repeat !== false; $('repeat-min').value = s.repeatMinutes || 20;
    updateEta();
    setSummary(META.summary);
    renderTiles({});
    if (!WEB) { renderDataDir(); renderGh(); }
    if (MINI) { showView('early'); return; }
    await loadStats();
    setupJump();
    if (WEB) { webStamp(); return; }
    if (!META.summary.total) showView('collect');
    if (s.autoStart !== false && s.apiKey) {
      log('앱을 켜서 자동으로 수집을 시작해.');
      $('start').click();
    }
  })();
})();
