// 데이터 수집 탭 (수집·데이터 폴더·깃허브)
// 모든 파일이 같은 전역 범위를 씀 (index.html의 순서대로 불러옴: core → trend → tier → units → blitz → traits → collect → start)
'use strict';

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
  const info = await ipc.patchInfo(o.platforms);
  const d = new Date(info.startMs);
  const when = `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  box.replaceChildren();
  if (info.source === 'table') box.append('패치 ', el('b', null, info.patch), ` 시작(${when}) 이후 경기를 모아.`);
  else if (info.source === 'auto') box.append('패치 ', el('b', null, info.patch), ` 시작(추정 ${when}) 이후 경기를 모아. 패치가 바뀌면 자동으로 새 패치 기준으로 넘어가.`);
  else box.append(`아직 패치 경계를 못 봐서 처음엔 ${when}부터 훑어. 한 번 모으고 나면 패치 시작 시점을 알아서 찾아.`);
}
// 패치 일정표 (기본 + 직접 추가한 것)
async function renderPatchList(list) {
  list = list || (await ipc.patchList()) || [];
  const box = $('patchlist'); box.replaceChildren('패치 일정: ');
  list.forEach((p, i) => {
    if (i) box.append(' · ');
    // 넣은 날짜(미국 서부) 그대로 보여줌. 한국 시간으로 바꾸면 하루 늦게 보여서 헷갈림
    const [, mo, da] = String(p.date || '').split('-');
    box.append(el('b', null, p.patch), mo ? ` ${Number(mo)}/${Number(da)}` : '');
    if (p.custom) {
      const x = el('button', 'link', '지우기');
      x.onclick = async () => {
        if (!confirm(`패치 ${p.patch}를 일정표에서 뺄까? 경기는 안 지워져.`)) return;
        const r = await ipc.removePatch(p.patch); afterPatchChange(r.list, `패치 ${p.patch}를 일정표에서 뺐어.`);
      };
      box.append(' (직접 추가 ', x, ')');
    }
  });
}
function afterPatchChange(list, msg) {
  META.patches = list; askPatch();
  renderPatchList(list); updatePatchInfo(); log(msg);
  stats = null;
}
$('p-add').onclick = async () => {
  const r = await ipc.addPatch({ patch: $('p-ver').value, date: $('p-date').value });
  if (r.error) return showErr(r.error);
  $('err').hidden = true; $('p-ver').value = ''; $('p-date').value = '';
  afterPatchChange(r.list, '패치 일정표에 추가했어. 덱 통계의 최신 패치도 이 기준으로 바뀌어.');
};
$('repeat').onchange = updateEta;
$('repeat-min').oninput = updateEta;
['n-players', 'n-max'].forEach((id) => ($(id).oninput = updateEta));
const saveQuiet = () => ipc.setSettings({ riotId: $('riot-id').value.trim(), myPlatform: $('my-plat').value, autoStart: $('autostart').checked });
$('riot-id').onchange = saveQuiet; $('my-plat').onchange = saveQuiet; $('autostart').onchange = saveQuiet;
$('prune-patch').onclick = async () => {
  if (!confirm('지금 패치보다 이전 경기(보관한 지난 패치·지난 시즌과 그 통계 포함)를 지울까? 지우기 전에 데이터 폴더 안 backup 폴더에 복사본을 남겨.')) return;
  const r = await ipc.prune('patch');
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
  const r = await ipc.testKey(key, checked('c-plat')[0] || 'KR');
  say(r.ok ? 'ok' : 'bad', r.msg);
  if (r.ok) ipc.setSettings({ apiKey: key });
};
$('open-portal').onclick = () => ipc.openPortal();
$('open-folder').onclick = () => ipc.openFolder();

// ---------- 데이터 폴더 ----------
async function renderDataDir() {
  const d = await ipc.dataDir();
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
  const r = await ipc.setDataDir(kind);
  if (r.canceled) return;
  if (r.error) { $('dd-msg').textContent = r.error; return; }
  const n = Object.values(r.moved || {}).reduce((a, b) => a + b, 0);
  log(`데이터 폴더를 옮겼어: ${r.path}${n ? ` · 경기 ${fmt(n)}판 합침` : ''}`);
  setSummary(r.summary); stats = null;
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
async function renderGh() { renderWeb(await ipc.web()); renderSync(await ipc.sync()); }
$('w-tokenpage').onclick = () => ipc.openGithub('token');
$('w-pagespage').onclick = () => ipc.openGithub('pages');
$('w-open').onclick = () => ipc.openWeb();
$('w-auto').onchange = async () => renderWeb(await ipc.setWeb({ repo: $('w-repo').value, auto: $('w-auto').checked }));
$('w-repo').onchange = $('w-auto').onchange;
$('d-auto').onchange = async () => renderSync(await ipc.setSync({ repo: $('d-repo').value, auto: $('d-auto').checked }));
$('d-repo').onchange = $('d-auto').onchange;
$('w-save').onclick = async () => {
  const t = $('w-token').value.trim();
  if (!t) return say2('g-msg', '토큰을 붙여넣어줘.', true);
  say2('g-msg', '확인하는 중…');
  await ipc.setSync({ repo: $('d-repo').value, auto: $('d-auto').checked });
  await ipc.setWeb({ repo: $('w-repo').value, auto: $('w-auto').checked });
  const r = await ipc.webToken(t);
  $('w-token').value = '';
  say2('g-msg', r.error || r.msg, !!r.error);
  renderWeb(await ipc.web()); renderSync(await ipc.sync());
};
$('w-token').addEventListener('input', () => { const k = $('w-token'); const c = k.value.replace(/[\s"'`]/g, ''); if (c !== k.value) k.value = c; });
async function busy(id, label, fn) {
  const b = $(id); const old = b.textContent; b.disabled = true; b.textContent = label;
  try { return await fn(); } finally { b.disabled = false; b.textContent = old; }
}
$('w-publish').onclick = () => busy('w-publish', '올리는 중…', async () => {
  const r = await ipc.publish();
  if (r.error) renderWeb(await ipc.web(), r.error, true);
  else { renderWeb(r, `${r.msg} · 1~2분 뒤 ${r.url} 에 반영돼`); log(r.msg); }
});
const afterSync = async (r) => {
  if (r.error) return renderSync(await ipc.sync(), r.error, true);
  renderSync(r, r.msg); log(`데이터 백업: ${r.msg}`);
  if (r.summary) { setSummary(r.summary); stats = null; }
};
$('d-push').onclick = () => busy('d-push', '올리는 중…', async () => afterSync(await ipc.syncPush()));
$('d-pull').onclick = () => busy('d-pull', '받는 중…', async () => afterSync(await ipc.syncPull()));

$('dd-onedrive').onclick = () => moveDataDir('onedrive');
$('dd-pick').onclick = () => moveDataDir('pick');
$('dd-default').onclick = () => { if (confirm('이 PC 안의 원래 폴더로 되돌릴까? 지금 폴더의 경기도 합쳐서 가져와.')) moveDataDir('default'); };
$('clear').onclick = async () => {
  if (!confirm(`모은 경기 ${fmt(META.summary.total)}판과 내 경기 기록을 전부 지울까?`)) return;
  if (!confirm('정말 지울 거야? 한 번 더 확인할게. (지우기 전에 데이터 폴더 안 backup 폴더에 복사본을 하나 남겨)')) return;
  setSummary(await ipc.clearData()); stats = null; renderBoard();
};

function renderStored() {
  const s = META.summary; const box = $('stored'); box.replaceChildren();
  box.append('저장된 경기 ', el('b', null, `${fmt(s.total)}판`));
  const parts = Object.entries(s.byPlatform || {}).sort((a, b) => b[1] - a[1]).map(([p, n]) => `${LABEL[p] || p} ${fmt(n)}`);
  if (parts.length) box.append(` (${parts.join(', ')})`);
  const old = s.archived || [];
  if (old.length) box.append(` · 지난 패치 보관 ${old.map((a) => `${a.patch} ${fmt(a.games)}판`).join(', ')}`);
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
        const base = { '플레이어 목록': 2, '경기 목록': 5, '경기 받는 중': 30 }[s.phase] || 0;
        const span = s.phase === '경기 목록' ? 25 : s.phase === '경기 받는 중' ? 70 : 0;
        w = base + (s.total ? (s.done / s.total) * span : 0);
        phase = `${s.phase}${s.total ? ` ${fmt(s.done)}/${fmt(s.total)}` : ''}${s.added ? ` · 새 경기 ${fmt(s.added)}` : ''}`;
      }
      if (s.waiting && !s.error && s.phase !== '완료') {
        const base = { '플레이어 목록': 2, '경기 목록': 5, '경기 받는 중': 30 }[s.phase] || 0;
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
  const r = await ipc.start(o);
  $('start').disabled = false; $('stop').disabled = true; $('start').textContent = '수집 시작';
  setNext(null);
  if (r.error) showErr(r.error);
  if (r.authError) showErr(r.authError);
  log(r.aborted ? '중지했어.' : r.authError ? '키 문제로 멈췄어.' : '수집이 끝났어. 덱 통계에서 확인해봐.');
  lastCollect = new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
  if (r.summary) setSummary(r.summary);
  renderTiles(lastProgress);
};
$('stop').onclick = () => { ipc.stop(); log('중지 요청을 보냈어.'); };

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
ipc.onWait(setNext);
ipc.onRound(async (r) => {
  setSummary(r.summary); renderTiles(lastProgress); updatePatchInfo(); askPatch();
  log(`${r.round}회차 끝 · 지금까지 ${fmt(r.summary.total)}판`);
  if ($('view-tier').classList.contains('active')) loadStats();
});

let lastSum = 0;
ipc.onProgress(async (st) => {
  renderTiles(st);
  if (Date.now() - lastSum > 3000) { lastSum = Date.now(); setSummary(await ipc.summary()); renderTiles(st); }
});
ipc.onLog((m) => {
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
ipc.onNames(() => loadStats());

function webStamp() {
  const t = META.updatedAt ? new Date(META.updatedAt) : null;
  if (!t) return;
  const mins = Math.round((Date.now() - t) / 60000);
  const ago = mins < 60 ? `${mins}분 전` : mins < 1440 ? `${Math.round(mins / 60)}시간 전` : `${Math.round(mins / 1440)}일 전`;
  $('status').append(el('span', 'webstamp', ` · ${ago} 갱신`));
}
