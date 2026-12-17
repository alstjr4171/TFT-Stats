'use strict';
const os = require('os'), fs = require('fs'), path = require('path');
const { Store } = require('../lib/store');
const { Collector } = require('../lib/collector');
const { analyze } = require('../lib/analyze');
const { Names } = require('../lib/names');
const { RateLimiter } = require('../lib/riot');
const { mockFetch } = require('./mock');

(async () => {
  // 1) 호출 제한기: 1초 5회 창에서 12번 요청 → 2초 이상 걸려야 함
  const lim = new RateLimiter([{ count: 5, ms: 1000 }]);
  const t0 = Date.now();
  await Promise.all(Array.from({ length: 12 }, () => lim.acquire()));
  const dt = Date.now() - t0;
  console.log('limiter 12 req @5/s took', dt, 'ms', dt >= 2000 ? 'OK' : 'FAIL');

  // 2) 수집 (429 섞어서)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tftst-'));
  const store = new Store(dir);
  const logs = [];
  let last;
  const col = new Collector({ store, apiKey: 'x', limits: [{ count: 500, ms: 1000 }], fetchImpl: mockFetch({ fail429Every: 37 }), onProgress: (s) => (last = s), onLog: (m) => logs.push(m) });
  const r = await col.run({ platforms: ['KR', 'NA1', 'OC1'], tiers: ['challenger', 'grandmaster'], playersPerPlatform: 20, matchesPerPlayer: 10, maxNewMatches: 120 });
  console.log('run result', r, 'stored', store.summary());
  console.log('progress', JSON.stringify(last));
  console.log('429 logs', logs.filter((l) => l.includes('호출 제한')).length);

  // 3) 재실행 시 중복 안 받음 + 저장소 다시 읽기
  const before = store.matches.length;
  const s2 = new Store(dir);
  console.log('reload count', s2.matches.length, s2.matches.length === before ? 'OK' : 'FAIL');

  // 4) 잘못된 키
  const col2 = new Collector({ store: s2, apiKey: 'bad', limits: [{ count: 500, ms: 1000 }], fetchImpl: mockFetch({ badKey: true }) });
  console.log('bad key', await col2.run({ platforms: ['KR'], tiers: ['challenger'], playersPerPlatform: 5, matchesPerPlayer: 5, maxNewMatches: 10 }));

  // 5) 중지
  const col3 = new Collector({ store: new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'tftst-'))), apiKey: 'x', limits: [{ count: 2, ms: 1000 }], fetchImpl: mockFetch() });
  const p3 = col3.run({ platforms: ['KR'], tiers: ['challenger'], playersPerPlatform: 10, matchesPerPlayer: 10, maxNewMatches: 50 });
  setTimeout(() => col3.stop(), 1500);
  console.log('stop', await p3, col3.status.KR.phase);

  // 6) 분석
  const names = new Names(dir, async () => { throw new Error('offline'); });
  const a = analyze(s2.matches, names, { minGames: 15 });
  console.log('games', a.games, 'boards', a.boards, 'set', a.set, 'plats', a.platGames);
  a.comps.forEach((c) => console.log(c.tier, c.name, c.n, c.avg.toFixed(2), (c.top4 * 100).toFixed(0) + '%', 'core', c.core.length, 'items', c.items.map((i) => i.name).join(','), 'emb', c.emblems.map((e) => e.name).join(',')));
  const kr = analyze(s2.matches, names, { minGames: 5, platforms: ['KR'] });
  console.log('KR only games', kr.games);
})();
