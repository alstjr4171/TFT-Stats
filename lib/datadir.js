// 데이터 폴더 옮기기(합치기)와 여러 PC 동시 수집 막기
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');

const FILES = ['matches.jsonl', 'mine.jsonl'];
const LOCK = 'collecting.lock';
const LOCK_STALE_MS = 10 * 60 * 1000; // 10분 넘게 갱신 안 된 잠금은 꺼진 PC로 봄

// 원드라이브 폴더 (윈도우가 환경 변수로 알려줌)
function oneDriveRoot() {
  return process.env.OneDrive || process.env.OneDriveConsumer || process.env.OneDriveCommercial || '';
}

function idsOf(file) {
  const ids = new Set();
  if (!fs.existsSync(file)) return ids;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { const m = JSON.parse(line); if (m && m.id) ids.add(m.id); } catch {}
  }
  return ids;
}

// src의 경기 파일을 dst에 합침 (dst에 이미 있는 경기는 건너뜀). 옮긴 판수 반환
function mergeInto(srcDir, dstDir) {
  fs.mkdirSync(dstDir, { recursive: true });
  const out = {};
  if (path.resolve(srcDir).toLowerCase() === path.resolve(dstDir).toLowerCase()) return out;
  for (const name of FILES) {
    const src = path.join(srcDir, name), dst = path.join(dstDir, name);
    if (!fs.existsSync(src)) continue;
    const have = idsOf(dst);
    const add = [];
    for (const line of fs.readFileSync(src, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try { const m = JSON.parse(line); if (m && m.id && !have.has(m.id)) { have.add(m.id); add.push(line); } } catch {}
    }
    if (add.length) fs.appendFileSync(dst, add.join('\n') + '\n');
    out[name] = add.length;
  }
  return out;
}

function readLock(dir) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, LOCK), 'utf8')); } catch { return null; }
}
// 다른 PC가 수집 중이면 그 PC 이름, 아니면 null
function otherCollector(dir) {
  const l = readLock(dir);
  if (!l || l.host === os.hostname()) return null;
  if (Date.now() - (l.at || 0) > LOCK_STALE_MS) return null;
  return l.host || '다른 PC';
}
function touchLock(dir) {
  try { fs.writeFileSync(path.join(dir, LOCK), JSON.stringify({ host: os.hostname(), at: Date.now() })); } catch {}
}
function releaseLock(dir) {
  const l = readLock(dir);
  if (l && l.host === os.hostname()) { try { fs.unlinkSync(path.join(dir, LOCK)); } catch {} }
}

module.exports = { oneDriveRoot, mergeInto, otherCollector, touchLock, releaseLock };
