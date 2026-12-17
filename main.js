'use strict';
const { app, BrowserWindow, ipcMain, shell, globalShortcut } = require('electron');
const path = require('path');
const fs = require('fs');
const { Store } = require('./lib/store');
const { Collector } = require('./lib/collector');
const { Names } = require('./lib/names');
const { analyze, patchOf } = require('./lib/analyze');
const { latestPatch } = require('./lib/patches');
const { COMPONENTS, SHORT, RECIPES } = require('./lib/recipes');
const { PLATFORMS, ACTIVE } = require('./lib/riot');

let win, store, mineStore, names, collector = null;

const dataDir = () => path.join(app.getPath('userData'), 'data');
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
  myPlatform: 'KR'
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
  store = new Store(dataDir());
  mineStore = new Store(dataDir(), 'mine.jsonl');
  names = new Names(app.getPath('userData'));
  createWindow();
  names.refresh().then((v) => win && win.webContents.send('names:ready', v)).catch(() => {});
});
app.on('window-all-closed', () => { if (collector) collector.stop(); app.quit(); });
app.on('will-quit', () => globalShortcut.unregisterAll());

ipcMain.handle('meta', () => ({
  platforms: ACTIVE.map((id) => ({ id, label: PLATFORMS[id].label, region: PLATFORMS[id].regional[0] })),
  allLabels: Object.fromEntries(Object.entries(PLATFORMS).map(([id, p]) => [id, p.label])),
  summary: store.summary(),
  namesVersion: names.map.version,
  recipes: { components: COMPONENTS, short: SHORT, list: RECIPES },
  unlocks: require('./lib/unlocks').table(),
  champs: Object.entries(names.map.champ || {}).map(([id, name]) => ({ id, name, cost: names.map.cost[id] || 1, img: names.img(id) }))
}));
ipcMain.handle('names:items', () => {
  // 한국어 아이템 이름 → 이미지 (재료 버튼, 완성템 아이콘용)
  const out = {};
  for (const [id, name] of Object.entries(names.map.item || {})) if (!out[name]) out[name] = names.img(id);
  return out;
});
ipcMain.handle('names:champs', () => Object.entries(names.map.champ || {}).map(([id, name]) => ({ id, name, cost: names.map.cost[id] || 1, img: names.img(id) })));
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

let stopRequested = false;
let waitTimer = null, waitResolve = null;
const send = (ch, v) => win && !win.isDestroyed() && win.webContents.send(ch, v);

ipcMain.handle('patch:info', (_e, platforms) => patchStartInfo(platforms));

ipcMain.handle('collect:start', async (_e, opts) => {
  if (collector && collector.running) return { error: '이미 수집 중이야' };
  const s = saveSettings({ ...opts, v2: true, v3: true });
  if (!s.apiKey) return { error: 'API 키를 먼저 넣어줘' };
  stopRequested = false;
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
    if (!s.repeat || result.aborted || result.authError || stopRequested) break;
    const nextAt = Date.now() + Math.max(5, Number(s.repeatMinutes) || 20) * 60000;
    send('collect:wait', { nextAt });
    await new Promise((r) => { waitResolve = r; waitTimer = setTimeout(r, nextAt - Date.now()); });
    waitTimer = null; waitResolve = null;
    send('collect:wait', null);
    if (stopRequested) { result = { ...result, aborted: true }; break; }
  }
  return { ...result, summary: store.summary() };
});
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

ipcMain.handle('stats:get', (_e, filters) => analyze(store.matches, names, filters || {}, mineStore.matches));
// 오래된 경기 정리: 'season' = 지난 시즌, 'patch' = 지금 패치 이전 전부
ipcMain.handle('data:prune', (_e, kind) => {
  const latestSet = store.matches.reduce((m, x) => Math.max(m, x.set || 0), 0);
  const lp = latestPatch();
  const keep = kind === 'patch' && lp
    ? (m) => m.set === latestSet && patchOf(m.ver, m.t) === lp.patch
    : (m) => m.set === latestSet;
  const removed = store.prune(keep) + mineStore.prune(keep);
  return { removed, summary: store.summary() };
});
ipcMain.handle('data:clear', () => { store.clear(); return store.summary(); });
ipcMain.handle('data:summary', () => store.summary());
ipcMain.handle('open:portal', () => shell.openExternal('https://developer.riotgames.com/'));
ipcMain.handle('open:folder', () => shell.openPath(dataDir()));
