// 개발용: 실데이터로 웹 사이트 파일을 만들어 폴더에 씀 (node test/web-build.js 출력폴더)
const fs = require('fs'), path = require('path');
const { analyze } = require('../lib/analyze');
const { Names } = require('../lib/names');
const Publish = require('../lib/publish');
const out = process.argv[2] || '/tmp/site';
const m = fs.readFileSync('/home/claude/realdata/matches.jsonl', 'utf8').trim().split('\n').map(JSON.parse);
const names = new Names('/tmp/realnames');
const { COMPONENTS, SHORT, RECIPES } = require('../lib/recipes');
const { PLATFORMS, ACTIVE } = require('../lib/riot');
const items = {}; for (const [id, n] of Object.entries(names.map.item || {})) if (!items[n]) items[n] = names.img(id);
const meta = {
  platforms: ACTIVE.map((id) => ({ id, label: PLATFORMS[id].label, region: PLATFORMS[id].regional[0] })),
  allLabels: Object.fromEntries(Object.entries(PLATFORMS).map(([id, p]) => [id, p.label])),
  summary: { total: m.length, byPlatform: {}, latestSet: 19 },
  recipes: { components: COMPONENTS, short: SHORT, list: RECIPES },
  unlocks: require('../lib/unlocks').table(),
  champs: Object.entries(names.map.champ || {}).map(([id, name]) => ({ id, name, cost: names.map.cost[id] || 1, img: names.img(id) })),
  itemImgs: items, patchInfo: { startMs: Date.now(), patch: '19.2', source: 'table' }
};
const patch = process.env.PATCH === 'all' ? '' : 'latest';
const files = { ...Publish.siteFiles(path.join(__dirname, '..', 'ui')), ...Publish.dataFiles((f) => analyze(m, names, { ...f, patch }, []), meta) };
fs.rmSync(out, { recursive: true, force: true });
for (const [p, b] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(out, p)), { recursive: true }); fs.writeFileSync(path.join(out, p), b); }
console.log('built', Object.keys(files).length, 'files', out);
