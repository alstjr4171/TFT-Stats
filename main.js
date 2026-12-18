'use strict';
const { app, BrowserWindow, ipcMain, shell, globalShortcut, dialog, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const { Store } = require('./lib/store');
const { Collector } = require('./lib/collector');
const { Names } = require('./lib/names');
const { analyze, patchOf } = require('./lib/analyze');
const { latestPatch } = require('./lib/patches');
const { COMPONENTS, SHORT, RECIPES } = require('./lib/recipes');
const { PLATFORMS, ACTIVE } = require('./lib/riot');
const DataDir = require('./lib/datadir');
const Publish = require('./lib/publish');

let win, store, mineStore, names, collector = null;

const defaultDataDir = () => path.join(app.getPath('userData'), 'data');
// 경기 데이터 폴더: 설정에서 바꿀 수 있음 (원드라이브에 두면 PC끼리 공유). API 키 같은 설정은 PC마다 따로
const dataDir = () => loadSettings().dataDir || defaultDataDir();
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');

const DEFAULTS = {
  apiKey: '',
  keyType: 'dev',
  platforms: ['KR', 'EUW1', 'NA1', 'VN2'],
  tiers: ['challenger', 'grandmaster', 'master', 'diamond'],
  playersPerPlatform: 40,
  matchesPerPlayer: 15,
  maxNewMatches: 250,
  mode: 'patch',
  repeat: true,
  repeatMinutes: 20,
  autoStart: true,
  riotId: '',
  myPlatform: 'KR',
  dataDir: '',
  webRepo: 'alstjr4171/TFT-Stats',
  webAuto: false,
  dataRepo: 'alstjr4171/TFT-Stats-data',
  dataAuto: true
};
const LIMITS = {
  dev: [{ count: 19, ms: 1000 }, { count: 95, ms: 120000 }],
  personal: [{ count: 19, ms: 1000 }, { count: 95, ms: 120000 }],
  production: [{ count: 450, ms: 10000 }, { count: 27000, ms: 600000 }]
};

function loadSettings() {
  let s;
  try { s = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch { s = { ...DEFAULTS }; }
  // 예전 버전 설정에서 남은 다른 서버는 정리
  s.platforms = (s.platforms || []).filter((p) => ACTIVE.includes(p));
  if (!s.v2) { s.platforms = [...ACTIVE]; s.v2 = true; }
  s.mode = 'patch'; s.keyType = 'dev'; // 선택지 정리: 항상 패치 전체 수집, 개발 키
  if (!s.v3) { s.tiers = ['challenger', 'grandmaster', 'master', 'diamond']; s.playersPerPlatform = Math.max(40, s.playersPerPlatform || 0); s.v3 = true; }
  if (!s.v4) { s.webAuto = false; s.v4 = true; } // 웹 자동 올리기는 직접 켤 때만
  return s;
}
function saveSettings(s) {
  const merged = { ...loadSettings(), ...s };
  fs.writeFileSync(settingsFile(), JSON.stringify(merged, null, 2));
  return merged;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1240, height: 820, minWidth: 960, minHeight: 620,
    backgroundColor: '#0f1c27', title: 'TFT 통계',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  win.on('closed', () => { win = null; if (mini && !mini.isDestroyed()) mini.close(); });
}

// 게임 중 작은 창 (초반 추천만, 항상 위)
let mini = null;
function openMini() {
  if (mini && !mini.isDestroyed()) { mini.show(); mini.focus(); return; }
  const s = loadSettings();
  const b = s.miniBounds || { width: 400, height: 760 };
  mini = new BrowserWindow({
    ...b, minWidth: 340, minHeight: 420, frame: false, backgroundColor: '#0f1c27', title: 'TFT 초반 추천',
    alwaysOnTop: true, skipTaskbar: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  mini.setAlwaysOnTop(true, 'screen-saver');
  mini.loadFile(path.join(__dirname, 'ui', 'index.html'), { query: { mini: '1' } });
  const save = () => { if (mini && !mini.isDestroyed()) saveSettings({ miniBounds: mini.getBounds() }); };
  mini.on('moved', save); mini.on('resized', save);
  mini.on('closed', () => { mini = null; });
}
ipcMain.handle('mini:open', () => { openMini(); return true; });
ipcMain.handle('mini:close', () => { if (mini && !mini.isDestroyed()) mini.close(); return true; });
ipcMain.handle('mini:opacity', (_e, v) => { if (mini && !mini.isDestroyed()) mini.setOpacity(Math.min(1, Math.max(0.35, Number(v) || 1))); return true; });

app.whenReady().then(() => {
  // Ctrl+Shift+T: 작은 창 보이기/숨기기 (없으면 열기)
  globalShortcut.register('CommandOrControl+Shift+T', () => {
    if (!mini || mini.isDestroyed()) return openMini();
    if (mini.isVisible()) mini.hide(); else { mini.showInactive(); mini.setAlwaysOnTop(true, 'screen-saver'); }
  });
  openStores();
  names = new Names(app.getPath('userData'));
  createWindow();
  names.refresh().then((v) => win && win.webContents.send('names:ready', v)).catch(() => {});
});
app.on('window-all-closed', () => { if (collector) collector.stop(); try { DataDir.releaseLock(dataDir()); } catch {} app.quit(); });
app.on('will-quit', () => globalShortcut.unregisterAll());

function openStores() {
  store = new Store(dataDir());
  mineStore = new Store(dataDir(), 'mine.jsonl');
}
const collecting = () => !!(collector && collector.running) || !!waitTimer;
// 다른 PC가 원드라이브로 데이터를 늘렸으면 다시 읽기 (내가 수집 중일 땐 안 함)
function refreshStores() {
  if (collecting()) return false;
  const a = store.refreshIfChanged(), b = mineStore.refreshIfChanged();
  return a || b;
}

ipcMain.handle('data:dir:get', () => {
  const s = loadSettings();
  const od = DataDir.oneDriveRoot();
  return { path: dataDir(), isDefault: !s.dataDir, oneDrive: od ? path.join(od, 'TFT-Stats-data') : '', other: DataDir.otherCollector(dataDir()) };
});
ipcMain.handle('data:dir:set', async (_e, kind) => {
  if (collecting()) return { error: '수집 중에는 못 옮겨. 중지하고 다시 해줘.' };
  let target = '';
  if (kind === 'default') target = defaultDataDir();
  else if (kind === 'onedrive') {
    const od = DataDir.oneDriveRoot();
    if (!od) return { error: '이 PC에서 원드라이브 폴더를 못 찾았어. "다른 폴더"로 직접 골라줘.' };
    target = path.join(od, 'TFT-Stats-data');
  } else {
    const r = await dialog.showOpenDialog(win, { title: '경기 데이터를 둘 폴더', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return { canceled: true };
    target = r.filePaths[0];
  }
  const from = dataDir();
  let moved;
  try { moved = DataDir.mergeInto(from, target); } catch (e) { return { error: `옮기다 실패했어: ${e.message}` }; }
  saveSettings({ dataDir: target === defaultDataDir() ? '' : target });
  openStores();
  return { path: target, moved, summary: store.summary() };
});

function buildMeta() {
  return {
    platforms: ACTIVE.map((id) => ({ id, label: PLATFORMS[id].label, region: PLATFORMS[id].regional[0] })),
    allLabels: Object.fromEntries(Object.entries(PLATFORMS).map(([id, p]) => [id, p.label])),
    summary: store.summary(),
    namesVersion: names.map.version,
    recipes: { components: COMPONENTS, short: SHORT, list: RECIPES },
    unlocks: require('./lib/unlocks').table(),
    champs: champList()
  };
}
const champList = () => Object.entries(names.map.champ || {}).map(([id, name]) => ({ id, name, cost: names.map.cost[id] || 1, img: names.img(id) }));
function itemImgs() {
  // 한국어 아이템 이름 → 이미지 (재료 버튼, 완성템 아이콘용)
  const out = {};
  for (const [id, name] of Object.entries(names.map.item || {})) if (!out[name]) out[name] = names.img(id);
  return out;
}
ipcMain.handle('meta', () => buildMeta());
ipcMain.handle('names:items', () => itemImgs());
ipcMain.handle('names:champs', () => champList());
ipcMain.handle('settings:get', () => loadSettings());
ipcMain.handle('settings:set', (_e, s) => saveSettings(s));

// 이번 패치 시작 시점 추정: 모은 경기에 이전 패치가 섞여 있으면 최신 패치의 가장 이른 경기,
// 아니면 아직 경계를 못 봤으니 14일 전부터 훑음
function patchStartInfo(platforms) {
  // 패치 일정표에 있으면 그 날짜를 그대로 씀 (경기 기록에 버전이 안 찍혀서)
  const lp = latestPatch();
  if (lp) return { startMs: lp.start - 3600000, patch: lp.patch, source: 'table' };
  const plats = new Set(platforms && platforms.length ? platforms : []);
  const first = {};
  for (const m of store.matches) {
    if (m.queue !== 1100 || !m.t) continue;
    if (plats.size && !plats.has(m.platform)) continue;
    const pv = patchOf(m.ver, m.t);
    if (!pv) continue;
    const p = `${m.set}:${pv}`;
    first[p] = Math.min(first[p] || Infinity, m.t);
  }
  const keys = Object.keys(first).sort((a, b) => {
    const [as, ap] = a.split(':'), [bs, bp] = b.split(':');
    const [a1, a2] = ap.split('.').map(Number), [b1, b2] = bp.split('.').map(Number);
    return as - bs || a1 - b1 || a2 - b2;
  });
  const fallback = Date.now() - 14 * 86400000;
  if (keys.length >= 2) {
    const latest = keys[keys.length - 1];
    return { startMs: first[latest] - 3600000, patch: latest.split(':')[1], source: 'auto' };
  }
  return { startMs: fallback, patch: keys[0] ? keys[0].split(':')[1] : '', source: 'fallback' };
}

// ---------- 웹 공개 (GitHub Pages) ----------
// 토큰은 윈도우 계정으로 암호화해서 이 PC 설정에만 저장 (화면 쪽으로는 안 보냄)
function getToken() {
  if (process.env.TFT_TEST_TOKEN) return process.env.TFT_TEST_TOKEN; // 테스트용
  const s = loadSettings();
  if (!s.webTokenEnc) return '';
  try { return safeStorage.decryptString(Buffer.from(s.webTokenEnc, 'base64')); } catch { return ''; }
}
function webInfo() {
  const s = loadSettings();
  return { repo: s.webRepo, auto: s.webAuto !== false, hasToken: !!s.webTokenEnc, url: Publish.pagesUrl(s.webRepo || 'x/x'), lastAt: s.webLastAt || 0, lastMsg: s.webLastMsg || '' };
}
let publishing = null;
async function doPublish(reason) {
  if (publishing) return publishing;
  publishing = (async () => {
    const s = loadSettings(), token = getToken();
    if (!token) return { error: '깃허브 토큰을 먼저 넣어줘.' };
    refreshStores();
    try {
      const files = {
        ...Publish.siteFiles(path.join(__dirname, 'ui')),
        ...Publish.dataFiles((f) => analyze(store.matches, names, f, []), { ...buildMeta(), itemImgs: itemImgs(), patchInfo: patchStartInfo([]) })
      };
      const r = await Publish.pushSite({ token, repo: s.webRepo, files, message: `웹 갱신 (${reason}) · 경기 ${store.matches.length}판` });
      const msg = r.changed ? `웹 갱신 완료 · 파일 ${r.uploaded}개 올림` : '웹: 바뀐 게 없어서 그대로 둠';
      saveSettings({ webLastAt: Date.now(), webLastMsg: msg });
      return { ok: true, msg, ...webInfo() };
    } catch (e) {
      const msg = Publish.explain(e, s.webRepo);
      saveSettings({ webLastMsg: msg });
      return { error: msg };
    }
  })();
  try { return await publishing; } finally { publishing = null; }
}
// ---------- 데이터 백업 (깃허브 비공개 저장소) ----------
// 올리기 = 깃허브에 있는 걸 먼저 받아서 합친 뒤 올림 (다른 PC가 올린 걸 덮어쓰지 않게). 받아오기도 합치기만 함
const zlib = require('zlib');
const os = require('os');
const SYNC_FILES = ['matches.jsonl', 'mine.jsonl'];
function syncInfo() {
  const s = loadSettings();
  return { repo: s.dataRepo, auto: s.dataAuto !== false, hasToken: !!s.webTokenEnc, lastAt: s.dataLastAt || 0, lastMsg: s.dataLastMsg || '' };
}
async function pullData(token, repo) {
  const r = await Publish.readFiles({ token, repo, branch: 'main', paths: SYNC_FILES.map((f) => `${f}.gz`) });
  if (r.empty || !Object.keys(r.files).length) return { empty: true, added: 0 };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tftsync-'));
  try {
    for (const [p, buf] of Object.entries(r.files)) fs.writeFileSync(path.join(tmp, p.replace(/\.gz$/, '')), zlib.gunzipSync(buf));
    const moved = DataDir.mergeInto(tmp, dataDir());
    const added = moved['matches.jsonl'] || 0;
    // 파일 추가는 동기라 수집 중에 다시 읽어도 안전함
    if (Object.values(moved).some(Boolean)) { store.load(); mineStore.load(); }
    return { empty: false, added, mineAdded: moved['mine.jsonl'] || 0 };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
let syncing = null;
async function doSync(kind, reason) {
  if (syncing) return syncing;
  syncing = (async () => {
    const s = loadSettings(), token = getToken();
    if (!token) return { error: '깃허브 토큰을 먼저 넣어줘.' };
    const repo = s.dataRepo;
    try {
      const pulled = await pullData(token, repo);
      let msg = pulled.added ? `깃허브에서 경기 ${pulled.added}판 받아서 합침` : '깃허브에서 새로 받을 경기 없음';
      if (kind === 'push') {
        const files = {};
        for (const f of SYNC_FILES) {
          const p = path.join(dataDir(), f);
          if (fs.existsSync(p)) files[`${f}.gz`] = zlib.gzipSync(fs.readFileSync(p), { level: 9 });
        }
        files['README.md'] = Buffer.from(`# TFT Stats 데이터 백업\n\nTFT Stats 앱이 올리는 경기 데이터(gzip). 직접 고치지 마.\n\n마지막: ${new Date().toISOString()} · ${os.hostname()} · 경기 ${store.matches.length}판\n`);
        const r = await Publish.pushFiles({ token, repo, branch: 'main', files, message: `데이터 백업 (${reason}) · ${os.hostname()} · 경기 ${store.matches.length}판` });
        const mb = (Object.values(files).reduce((a, b) => a + b.length, 0) / 1048576).toFixed(1);
        msg += r.changed ? ` · 올리기 완료 (경기 ${store.matches.length}판, ${mb}MB)` : ' · 올릴 변경 없음';
        saveSettings({ dataLastAt: Date.now(), dataLastMsg: msg });
      } else saveSettings({ dataLastMsg: msg });
      return { ok: true, msg, summary: store.summary(), ...syncInfo() };
    } catch (e) {
      const msg = Publish.explain(e, repo);
      saveSettings({ dataLastMsg: msg });
      return { error: msg };
    }
  })();
  try { return await syncing; } finally { syncing = null; }
}
ipcMain.handle('sync:get', () => syncInfo());
ipcMain.handle('sync:set', (_e, o) => { saveSettings({ dataRepo: String(o.repo || '').trim() || DEFAULTS.dataRepo, dataAuto: !!o.auto }); return syncInfo(); });
ipcMain.handle('sync:push', () => doSync('push', '직접'));
ipcMain.handle('sync:pull', () => doSync('pull', '직접'));

ipcMain.handle('web:get', () => webInfo());
ipcMain.handle('web:set', (_e, o) => { saveSettings({ webRepo: String(o.repo || '').trim() || DEFAULTS.webRepo, webAuto: !!o.auto }); return webInfo(); });
ipcMain.handle('web:token', async (_e, token) => {
  token = String(token || '').trim();
  if (!token) { saveSettings({ webTokenEnc: '' }); return { ok: true, msg: '토큰을 지웠어.' }; }
  if (!safeStorage.isEncryptionAvailable()) return { error: '이 PC에서 암호화 저장을 쓸 수 없어서 토큰을 저장 못 해.' };
  const s = loadSettings();
  const res = [];
  for (const [label, repo] of [['데이터 백업', s.dataRepo], ['폰에서 보기', s.webRepo]]) {
    try { await Publish.checkToken(token, repo); res.push(`${label}(${repo}) 연결됨`); }
    catch (e) { res.push(`${label}: ${Publish.explain(e, repo)}`); }
  }
  const okAny = res.some((x) => x.includes('연결됨'));
  if (!okAny) return { error: res.join(' / ') };
  saveSettings({ webTokenEnc: safeStorage.encryptString(token).toString('base64') });
  return { ok: true, msg: '토큰 저장 · ' + res.join(' / ') };
});
ipcMain.handle('web:publish', () => doPublish('직접'));
ipcMain.handle('open:web', () => shell.openExternal(webInfo().url));
ipcMain.handle('open:github', (_e, which) => {
  const repo = loadSettings().webRepo;
  const url = which === 'token' ? 'https://github.com/settings/personal-access-tokens/new'
    : which === 'pages' ? `https://github.com/${repo}/settings/pages` : `https://github.com/${repo}/settings`;
  return shell.openExternal(url);
});

let stopRequested = false;
let waitTimer = null, waitResolve = null;
const send = (ch, v) => win && !win.isDestroyed() && win.webContents.send(ch, v);

ipcMain.handle('patch:info', (_e, platforms) => patchStartInfo(platforms));

ipcMain.handle('collect:start', async (_e, opts) => {
  if (collector && collector.running) return { error: '이미 수집 중이야' };
  const s = saveSettings({ ...opts, v2: true, v3: true });
  if (!s.apiKey) return { error: 'API 키를 먼저 넣어줘' };
  const other = DataDir.otherCollector(dataDir());
  if (other) return { error: `다른 PC(${other})에서 같은 데이터 폴더로 수집 중이야. 두 PC가 동시에 쓰면 파일이 꼬여서 여기선 안 할게. 그쪽을 끄고 10분쯤 뒤에 다시 해줘.` };
  refreshStores();
  stopRequested = false;
  const lockDir = dataDir();
  DataDir.touchLock(lockDir);
  const beat = setInterval(() => DataDir.touchLock(lockDir), 60000);
  try { return await collectLoop(s); } finally { clearInterval(beat); DataDir.releaseLock(lockDir); }
});
async function collectLoop(s) {
  let result = {};
  let round = 0;
  for (;;) {
    round++;
    const ps = patchStartInfo(s.platforms);
    if (s.mode === 'patch') {
      const d = new Date(ps.startMs);
      const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      send('collect:log', `${round}회차 · ${d.getMonth() + 1}/${d.getDate()} ${hm} 이후 경기 수집` +
        (ps.source === 'table' ? ` (패치 ${ps.patch} 시작)` : ps.source === 'auto' ? ` (패치 ${ps.patch} 시작 추정)` : ' (패치 시작을 아직 몰라서 14일 전부터)'));
    } else {
      send('collect:log', `${round}회차 · 랭커별 최근 ${s.matchesPerPlayer}판 수집`);
    }
    collector = new Collector({
      store,
      apiKey: s.apiKey.trim(),
      limits: process.env.TFT_TEST_FAST ? LIMITS.production : (LIMITS[s.keyType] || LIMITS.dev),
      onProgress: (st) => send('collect:progress', st),
      onLog: (m) => send('collect:log', m)
    });
    result = await collector.run({ ...s, patchStart: s.mode === 'patch' ? ps.startMs / 1000 : 0 });
    // 내 경기도 같이 (라이엇 ID를 넣었을 때만)
    if (s.riotId && !result.aborted && !result.authError && !stopRequested) {
      send('collect:log', `내 경기 확인 중: ${s.riotId}`);
      const cur = loadSettings();
      const r = await collector.runMine(mineStore, { ...s, myPuuid: cur.myPuuid, myPuuidFor: cur.myPuuidFor, patchStart: ps.startMs / 1000 });
      if (r.error) send('collect:log', `내 경기: ${r.error}`);
      else if (!r.aborted) {
        saveSettings({ myPuuid: r.puuid, myPuuidFor: s.riotId });
        send('collect:log', `내 경기: 새로 ${r.added}판 · 모두 ${r.total}판`);
      }
    }
    send('collect:round', { summary: store.summary(), round });
    // 자동 데이터 백업·웹 갱신: 각각 한 시간에 한 번까지
    const ws = loadSettings();
    if (ws.dataAuto !== false && ws.webTokenEnc && Date.now() - (ws.dataLastAt || 0) > 55 * 60000) {
      doSync('push', '자동').then((r) => send('collect:log', r.error ? `데이터 백업 실패: ${r.error}` : `데이터 백업: ${r.msg}`));
    }
    if (ws.webAuto !== false && ws.webTokenEnc && Date.now() - (ws.webLastAt || 0) > 55 * 60000) {
      doPublish('자동').then((r) => send('collect:log', r.error ? `웹 갱신 실패: ${r.error}` : r.msg));
    }
    if (!s.repeat || result.aborted || result.authError || stopRequested) break;
    const nextAt = Date.now() + Math.max(5, Number(s.repeatMinutes) || 20) * 60000;
    send('collect:wait', { nextAt });
    await new Promise((r) => { waitResolve = r; waitTimer = setTimeout(r, nextAt - Date.now()); });
    waitTimer = null; waitResolve = null;
    send('collect:wait', null);
    if (stopRequested) { result = { ...result, aborted: true }; break; }
  }
  return { ...result, summary: store.summary() };
}
ipcMain.handle('key:test', async (_e, apiKey, platform) => {
  const { RiotClient } = require('./lib/riot');
  const c = new RiotClient({ apiKey: String(apiKey || '').trim() });
  try {
    const lg = await c.league(platform || 'KR', 'challenger');
    const n = (lg.entries || []).length;
    const hasPuuid = (lg.entries || []).some((e) => e.puuid);
    return { ok: true, msg: `키 정상 · 챌린저 ${n}명 확인${hasPuuid ? '' : ' (puuid 없음, 수집이 느릴 수 있어)'}` };
  } catch (e) {
    const tip = e.status === 401 ? '키가 비었거나 형식이 틀렸어.' : e.status === 403 ? '키가 만료됐거나 틀렸어. 사이트에서 REGENERATE 눌러 새로 받아줘.' : '';
    return { ok: false, msg: `${e.message} ${tip}`.trim() };
  }
});
ipcMain.handle('collect:stop', () => {
  stopRequested = true;
  if (collector) collector.stop();
  if (waitTimer) { clearTimeout(waitTimer); waitTimer = null; if (waitResolve) waitResolve(); }
  return true;
});

ipcMain.handle('stats:get', (_e, filters) => { refreshStores(); return analyze(store.matches, names, filters || {}, mineStore.matches); });
// 오래된 경기 정리: 'season' = 지난 시즌, 'patch' = 지금 패치 이전 전부
ipcMain.handle('data:prune', (_e, kind) => {
  const latestSet = store.matches.reduce((m, x) => Math.max(m, x.set || 0), 0);
  const lp = latestPatch();
  const keep = kind === 'patch' && lp
    ? (m) => m.set === latestSet && patchOf(m.ver, m.t) === lp.patch
    : (m) => m.set === latestSet;
  backupData('정리 전');
  const removed = store.prune(keep) + mineStore.prune(keep);
  return { removed, summary: store.summary() };
});
ipcMain.handle('data:clear', () => { backupData('지우기 전'); store.clear(); return store.summary(); });
// 지우기·정리 전에 경기 파일을 하나 복사해 둠 (backup 폴더, 최근 3개만)
function backupData(why) {
  try {
    const src = path.join(dataDir(), 'matches.jsonl');
    if (!fs.existsSync(src)) return;
    const dir = path.join(dataDir(), 'backup'); fs.mkdirSync(dir, { recursive: true });
    const d = new Date(), stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
    fs.copyFileSync(src, path.join(dir, `matches-${stamp} ${why}.jsonl`));
    const olds = fs.readdirSync(dir).filter((f) => f.startsWith('matches-')).sort();
    olds.slice(0, Math.max(0, olds.length - 3)).forEach((f) => fs.unlinkSync(path.join(dir, f)));
  } catch {}
}
ipcMain.handle('data:summary', () => { refreshStores(); return store.summary(); });
ipcMain.handle('open:portal', () => shell.openExternal('https://developer.riotgames.com/'));
ipcMain.handle('open:folder', () => shell.openPath(dataDir()));
