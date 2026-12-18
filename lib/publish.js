// 웹 공개: 분석 결과 + 화면 파일을 깃허브 gh-pages 브랜치에 올림 (폰에서 GitHub Pages로 보기)
// 바뀐 파일만 올리고, 한 번에 커밋 하나로 묶음 (Git Data API)
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const BRANCH = 'gh-pages';
const API = 'https://api.github.com';

// 웹에 올릴 조합: 서버(전체·한국) × 로비 티어(전체·챌그마·마스터·다이아)
const WEB_PLATFORMS = ['all', 'KR'];
const WEB_BANDS = ['all', 'apex', 'master', 'diamond'];

function gitBlobSha(buf) {
  return crypto.createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
}

// ui 폴더를 웹용으로: 데이터 수집 탭·작은 창은 빼고 web.js(가짜 api)를 먼저 불러옴
function siteFiles(uiDir) {
  const files = {};
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name), r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(p, r);
      else files[r] = fs.readFileSync(p);
    }
  };
  walk(uiDir, '');
  let html = files['index.html'].toString('utf8');
  html = html.replace('<script src="app.js"></script>', '<script src="web.js"></script>\n<script src="app.js"></script>');
  html = html.replace("script-src 'self'", "script-src 'self'; connect-src 'self'");
  html = html.replace('<meta charset="UTF-8">', '<meta charset="UTF-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">');
  files['index.html'] = Buffer.from(html, 'utf8');
  files['.nojekyll'] = Buffer.from('');
  return files;
}

// 분석 결과 파일들. analyzeFn(filters) → 결과
function dataFiles(analyzeFn, meta) {
  const files = {};
  for (const plat of WEB_PLATFORMS) for (const band of WEB_BANDS) {
    const r = analyzeFn({ platforms: plat === 'all' ? [] : [plat], bands: band === 'all' ? [] : [band], minGames: 10, patch: 'latest', days: 0 });
    r.mine = null;
    r.comps.forEach((c) => { delete c.mine; });
    files[`data/stats-${plat}-${band}.json`] = Buffer.from(JSON.stringify(r));
  }
  files['data/meta.json'] = Buffer.from(JSON.stringify({ ...meta, updatedAt: Date.now(), webPlatforms: WEB_PLATFORMS, webBands: WEB_BANDS }));
  return files;
}

class GitHub {
  constructor(token, repo) {
    this.token = token; this.repo = repo;
  }
  async req(method, url, body) {
    const res = await fetch(`${API}/repos/${this.repo}${url}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'tft-stats-app',
        ...(body ? { 'Content-Type': 'application/json' } : {})
      },
      body: body ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    let json = null; try { json = text ? JSON.parse(text) : null; } catch {}
    if (!res.ok) {
      const err = new Error((json && json.message) || `HTTP ${res.status}`);
      err.status = res.status; throw err;
    }
    return json;
  }
}

function explain(e, repo) {
  if (e.status === 401) return '깃허브 토큰이 틀렸거나 만료됐어. 새로 만들어서 넣어줘.';
  if (e.status === 403) return `토큰에 ${repo} 쓰기 권한이 없어. 토큰 만들 때 Contents를 Read and write로 해줘.`;
  if (e.status === 404) return `${repo} 저장소를 못 찾았어. 이름이 맞는지, 토큰이 그 저장소를 볼 수 있는지 확인해줘.`;
  return `올리기 실패: ${e.message}`;
}

// 브랜치 최신 커밋과 파일 목록 (path → blob sha). 저장소가 비었으면 null
async function headOf(gh, branch) {
  try {
    const ref = await gh.req('GET', `/git/ref/heads/${branch}`);
    const commit = await gh.req('GET', `/git/commits/${ref.object.sha}`);
    const tree = await gh.req('GET', `/git/trees/${commit.tree.sha}?recursive=1`);
    const files = {};
    for (const t of tree.tree || []) if (t.type === 'blob') files[t.path] = t.sha;
    return { sha: ref.object.sha, files };
  } catch (e) {
    if (e.status === 409) return { emptyRepo: true }; // 저장소에 커밋이 하나도 없음
    if (e.status === 404) return { noBranch: true };  // 저장소는 있는데 이 브랜치가 없음
    throw e;
  }
}

// files: { 'path': Buffer } 브랜치 전체 내용. 이전에 있던 파일 중 여기 없는 건 지움
async function pushFiles({ token, repo, branch = BRANCH, files, message }) {
  const gh = new GitHub(token, repo);
  let head = await headOf(gh, branch);
  if (head.emptyRepo) {
    // 완전히 빈 저장소는 Git Data API가 안 돼서 첫 파일 하나를 먼저 만듦
    await gh.req('PUT', '/contents/.keep', { message: '처음 만들기', content: '' });
    head = await headOf(gh, branch);
  }
  const parent = head.sha || null, oldTree = head.files || {};
  const entries = [];
  let uploaded = 0, bytes = 0;
  for (const [p, buf] of Object.entries(files)) {
    const sha = gitBlobSha(buf);
    if (oldTree[p] === sha) { entries.push({ path: p, mode: '100644', type: 'blob', sha }); continue; }
    const b = await gh.req('POST', '/git/blobs', { content: buf.toString('base64'), encoding: 'base64' });
    entries.push({ path: p, mode: '100644', type: 'blob', sha: b.sha });
    uploaded++; bytes += buf.length;
  }
  const removed = Object.keys(oldTree).filter((p) => !files[p]).length;
  if (!uploaded && !removed && parent) return { changed: false, uploaded: 0 };
  const tree = await gh.req('POST', '/git/trees', { tree: entries });
  const commit = await gh.req('POST', '/git/commits', { message, tree: tree.sha, parents: parent ? [parent] : [] });
  if (parent) await gh.req('PATCH', `/git/refs/heads/${branch}`, { sha: commit.sha, force: true });
  else await gh.req('POST', '/git/refs', { ref: `refs/heads/${branch}`, sha: commit.sha });
  return { changed: true, uploaded, bytes, removed, commit: commit.sha };
}
const pushSite = (o) => pushFiles({ ...o, branch: BRANCH });

// 브랜치에서 파일 여러 개 읽기 → { path: Buffer } (없는 파일은 빠짐)
async function readFiles({ token, repo, branch, paths }) {
  const gh = new GitHub(token, repo);
  const head = await headOf(gh, branch);
  const out = {};
  if (!head.sha) return { empty: true, files: out };
  for (const p of paths) {
    if (!head.files[p]) continue;
    const b = await gh.req('GET', `/git/blobs/${head.files[p]}`);
    out[p] = Buffer.from(b.content, 'base64');
  }
  return { empty: false, files: out };
}

async function checkToken(token, repo) {
  const gh = new GitHub(token, repo);
  const r = await gh.req('GET', '');
  if (r.permissions && r.permissions.push === false) { const e = new Error('no push'); e.status = 403; throw e; }
  return { private: r.private, fullName: r.full_name };
}

function pagesUrl(repo) {
  const [owner, name] = repo.split('/');
  return `https://${owner.toLowerCase()}.github.io/${name}/`;
}

module.exports = { siteFiles, dataFiles, pushSite, pushFiles, readFiles, checkToken, explain, pagesUrl, gitBlobSha, BRANCH };
