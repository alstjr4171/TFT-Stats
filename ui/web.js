// 웹(GitHub Pages)용: PC 앱 대신 미리 올려둔 분석 결과 파일을 읽어서 같은 화면을 띄움
'use strict';
(function () {
  window.WEB = true;
  const metaP = fetch(`data/meta.json?t=${Date.now()}`, { cache: 'no-store' })
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });
  const cache = {};
  const getJson = async (name) => {
    const m = await metaP;
    const url = `data/${name}?v=${m.updatedAt}`;
    if (!cache[url]) cache[url] = fetch(url).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });
    return cache[url];
  };
  const noop = () => {};
  const none = async () => null;

  window.api = {
    meta: async () => {
      const m = await metaP;
      return { ...m, platforms: m.platforms.filter((p) => m.webPlatforms.includes(p.id)) };
    },
    getSettings: async () => ({ autoStart: false, platforms: [], tiers: [], playersPerPlatform: 40, maxNewMatches: 250, repeat: false, repeatMinutes: 20 }),
    setSettings: async (s) => s,
    stats: async (f) => {
      const m = await metaP;
      const plat = f.platforms && f.platforms.length === 1 && m.webPlatforms.includes(f.platforms[0]) ? f.platforms[0] : 'all';
      const band = (f.bands && f.bands[0]) || 'all';
      const r = await getJson(`stats-${plat}-${band}.json`);
      const min = f.minGames || 10;
      return { ...r, comps: r.comps.filter((c) => c.n >= min) };
    },
    summary: async () => (await metaP).summary,
    itemImgs: async () => (await metaP).itemImgs || {},
    champs: async () => (await metaP).champs || [],
    patchInfo: async () => (await metaP).patchInfo || { startMs: Date.now(), patch: '', source: 'table' },
    updatedAt: async () => (await metaP).updatedAt,
    start: none, stop: none, testKey: none, prune: none, clearData: none,
    openPortal: none, openFolder: none, openMini: none, closeMini: none, miniOpacity: none,
    dataDir: none, setDataDir: none, web: none, setWeb: none, webToken: none, publish: none, openWeb: none, openGithub: none,
    onProgress: noop, onLog: noop, onWait: noop, onRound: noop, onNames: noop
  };
})();
