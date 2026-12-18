// 웹 올리기·데이터 폴더 단위 테스트 (가짜 깃허브 API)
const assert = require('assert');
const fs = require('fs'), os = require('os'), path = require('path');
const Publish = require('../lib/publish');
const DataDir = require('../lib/datadir');

// --- 가짜 깃허브: blobs/trees/commits/refs 메모리 저장
const db = { blobs: {}, trees: {}, commits: {}, refs: {} }; let n = 0, blobPosts = 0;
const sha = () => (++n).toString(16).padStart(40, '0');
global.fetch = async (url, opt) => {
  const u = url.replace('https://api.github.com/repos/me/repo', ''); const m = opt.method; const body = opt.body ? JSON.parse(opt.body) : null;
  assert.ok(opt.headers.Authorization === 'Bearer T');
  const ok = (j, s = 200) => ({ ok: true, status: s, text: async () => JSON.stringify(j) });
  const no = (s) => ({ ok: false, status: s, text: async () => JSON.stringify({ message: 'x' }) });
  if (m === 'GET' && u === '') return ok({ full_name: 'me/repo', private: false, permissions: { push: true } });
  if (m === 'GET' && u.startsWith('/git/ref/heads/')) { const r = db.refs[u.slice(15)]; return r ? ok({ object: { sha: r } }) : no(Object.keys(db.refs).length ? 404 : 409); }
  if (m === 'GET' && u.startsWith('/git/commits/')) return ok({ tree: { sha: db.commits[u.slice(13)].tree } });
  if (m === 'GET' && u.startsWith('/git/trees/')) return ok({ tree: db.trees[u.slice(11).split('?')[0]] });
  if (m === 'PUT' && u.startsWith('/contents/')) { // 빈 저장소에 첫 파일
    const b = Buffer.from(body.content, 'base64'); const bs = Publish.gitBlobSha(b); db.blobs[bs] = b;
    const t = sha(); db.trees[t] = [{ path: u.slice(10), type: 'blob', sha: bs }];
    const c = sha(); db.commits[c] = { tree: t, parents: [] }; db.refs[body.branch || 'main'] = c; return ok({}, 201);
  }
  if (m === 'GET' && u.startsWith('/git/blobs/')) return ok({ content: db.blobs[u.slice(11)].toString('base64') });
  if (m === 'POST' && u === '/git/blobs') { blobPosts++; const b = Buffer.from(body.content, 'base64'); const s = Publish.gitBlobSha(b); db.blobs[s] = b; return ok({ sha: s }, 201); }
  if (m === 'POST' && u === '/git/trees') { const s = sha(); db.trees[s] = body.tree; return ok({ sha: s }, 201); }
  if (m === 'POST' && u === '/git/commits') { const s = sha(); db.commits[s] = body; return ok({ sha: s }, 201); }
  if (m === 'POST' && u === '/git/refs') { db.refs[body.ref.replace('refs/heads/', '')] = body.sha; return ok({}, 201); }
  if (m === 'PATCH' && u.startsWith('/git/refs/heads/')) { db.refs[u.slice(16)] = body.sha; return ok({}); }
  return no(500);
};
(async () => {
  const files = { 'index.html': Buffer.from('<h1>hi</h1>'), 'data/a.json': Buffer.from('{"a":1}'), 'data/old.json': Buffer.from('1') };
  let r = await Publish.pushSite({ token: 'T', repo: 'me/repo', files, message: 'm1' });
  assert.ok(r.changed && r.uploaded === 3 && db.refs['gh-pages'], 'first push creates branch');
  blobPosts = 0;
  r = await Publish.pushSite({ token: 'T', repo: 'me/repo', files, message: 'm2' });
  assert.ok(!r.changed && blobPosts === 0, 'no-op push uploads nothing');
  const f2 = { 'index.html': files['index.html'], 'data/a.json': Buffer.from('{"a":2}') };
  r = await Publish.pushSite({ token: 'T', repo: 'me/repo', files: f2, message: 'm3' });
  const head = db.commits[db.refs['gh-pages']]; const tree = db.trees[head.tree].map((t) => t.path).sort();
  assert.deepStrictEqual(tree, ['data/a.json', 'index.html']); assert.ok(r.uploaded === 1 && r.removed === 1 && head.parents.length === 1);
  assert.ok((await Publish.checkToken('T', 'me/repo')).fullName === 'me/repo');
  assert.ok(Publish.explain({ status: 401 }, 'me/repo').includes('토큰'));
  assert.strictEqual(Publish.pagesUrl('alstjr4171/TFT-Stats'), 'https://alstjr4171.github.io/TFT-Stats/');
  // 데이터 저장소: 빈 저장소 → 올리기 → 읽기 (새 저장소처럼 비움)
  db.refs = {};
  const zlib = require('zlib');
  r = await Publish.pushFiles({ token: 'T', repo: 'me/repo', branch: 'main', files: { 'matches.jsonl.gz': zlib.gzipSync('{"id":"x"}\n') }, message: 'd1' });
  assert.ok(r.changed && r.removed === 1, 'empty repo bootstrapped and .keep removed');
  const rd = await Publish.readFiles({ token: 'T', repo: 'me/repo', branch: 'main', paths: ['matches.jsonl.gz', 'mine.jsonl.gz'] });
  assert.strictEqual(zlib.gunzipSync(rd.files['matches.jsonl.gz']).toString(), '{"id":"x"}\n');
  assert.ok(!rd.files['mine.jsonl.gz']);
  const none = await Publish.readFiles({ token: 'T', repo: 'me/repo', branch: 'nobranch', paths: ['a'] });
  assert.ok(none.empty);
  console.log('publish OK');

  // --- 데이터 폴더 합치기 + 잠금
  const a = fs.mkdtempSync(path.join(os.tmpdir(), 'dda-')), b = fs.mkdtempSync(path.join(os.tmpdir(), 'ddb-'));
  fs.writeFileSync(path.join(a, 'matches.jsonl'), '{"id":"1"}\n{"id":"2"}\n');
  fs.writeFileSync(path.join(b, 'matches.jsonl'), '{"id":"2"}\n{"id":"3"}\n');
  const moved = DataDir.mergeInto(a, b);
  assert.strictEqual(moved['matches.jsonl'], 1);
  assert.deepStrictEqual(fs.readFileSync(path.join(b, 'matches.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l).id).sort(), ['1', '2', '3']);
  assert.strictEqual(DataDir.otherCollector(b), null);
  fs.writeFileSync(path.join(b, 'collecting.lock'), JSON.stringify({ host: 'OTHER-PC', at: Date.now() }));
  assert.strictEqual(DataDir.otherCollector(b), 'OTHER-PC');
  fs.writeFileSync(path.join(b, 'collecting.lock'), JSON.stringify({ host: 'OTHER-PC', at: Date.now() - 11 * 60000 }));
  assert.strictEqual(DataDir.otherCollector(b), null, 'stale lock ignored');
  DataDir.touchLock(b); assert.strictEqual(DataDir.otherCollector(b), null); DataDir.releaseLock(b);
  assert.ok(!fs.existsSync(path.join(b, 'collecting.lock')));
  // 스토어 다시 읽기
  const { Store } = require('../lib/store');
  const st = new Store(b); assert.strictEqual(st.matches.length, 3);
  await new Promise((r) => setTimeout(r, 20));
  fs.appendFileSync(path.join(b, 'matches.jsonl'), '{"id":"4"}\n');
  assert.ok(st.refreshIfChanged() && st.matches.length === 4 && !st.refreshIfChanged());
  console.log('datadir OK');
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
