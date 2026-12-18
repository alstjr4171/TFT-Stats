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

// files: { 'path': Buffer } 전체 사이트. 이전에 있던 파일 중 여기 없는 건 지움
async function pushSite({ token, repo, files, message }) {
  const gh = new GitHub(token, repo);
  let parent = null, oldTree = {};
  try {
    const ref = await gh.req('GET', `/git/ref/heads/${BRANCH}`);
    parent = ref.object.sha;
    const commit = await gh.req('GET', `/git/commits/${parent}`);
    const tree = await gh.req('GET', `/git/trees/${commit.tree.sha}?recursive=1`);
    for (const t of tree.tree || []) if (t.type === 'blob') oldTree[t.path] = t.sha;
  } catch (e) {
    if (e.status !== 404 && e.status !== 409) throw e; // 404/409: 브랜치나 저장소가 아직 비어 있음
  }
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
  // 전체 트리를 새로 만듦 (base_tree 없이) → 빠진 파일은 자연히 지워짐
  const tree = await gh.req('POST', '/git/trees', { tree: entries });
  const commit = await gh.req('POST', '/git/commits', { message, tree: tree.sha, parents: parent ? [parent] : [] });
  if (parent) await gh.req('PATCH', `/git/refs/heads/${BRANCH}`, { sha: commit.sha, force: true });
  else await gh.req('POST', '/git/refs', { ref: `refs/heads/${BRANCH}`, sha: commit.sha });
  return { changed: true, uploaded, bytes, removed, commit: commit.sha };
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

module.exports = { siteFiles, dataFiles, pushSite, checkToken, explain, pagesUrl, gitBlobSha, BRANCH };
