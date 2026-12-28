// 웹(GitHub Pages)용: PC 앱 대신 미리 올려둔 분석 결과 파일을 읽어서 같은 화면을 띄움
'use strict';
(function () {
  window.WEB = true;
  const metaP = fetch(`data/meta.json?t=${Date.now()}`, { cache: 'no-store' })
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });
  // 웹에 올린 서버만 버튼으로 보여줌 (없는 서버를 누르면 전체 통계가 나와서 헷갈림)
  const webSummary = (m) => ({ ...m.summary, byPlatform: Object.fromEntries(Object.entries(m.summary.byPlatform || {}).filter(([p]) => m.webPlatforms.includes(p))) });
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
      return { ...m, summary: webSummary(m), platforms: m.platforms.filter((p) => m.webPlatforms.includes(p.id)) };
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
    summary: async () => webSummary(await metaP),
    champs: async () => (await metaP).champs || [],
    patchInfo: async () => (await metaP).patchInfo || { startMs: Date.now(), patch: '', source: 'table' },
    updatedAt: async () => (await metaP).updatedAt,
    traits: async () => (await metaP).traitMap || null, setTraits: none, resetTraits: none, rebuildTraits: none,
    patchList: async () => (await metaP).patches || [], addPatch: none, removePatch: none,
    start: none, stop: none, testKey: none, prune: none, clearData: none,
    openPortal: none, openFolder: none,
    dataDir: none, setDataDir: none, web: none, setWeb: none, webToken: none, publish: none, openWeb: none, openGithub: none,
    onProgress: noop, onLog: noop, onWait: noop, onRound: noop, onNames: noop
  };
})();
