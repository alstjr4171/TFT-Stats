// 롤체 패치 일정표 (경기 기록의 버전이 "TFT Unreal Version ?.?.?.?"로 비어 있어서 날짜로 패치를 나눔)
// 새 패치가 나오면 여기에 한 줄 추가하면 돼. 날짜는 미국 서부 기준 출시일.
'use strict';

const SCHEDULE = [
  { patch: '19.1', date: '2026-12-01' },
  { patch: '19.2', date: '2026-12-15' }
];

// 출시일 미국 서부 정오(UTC 20시)를 경계로 봄
const startMs = (d) => Date.parse(`${d}T20:00:00Z`);
const TABLE = SCHEDULE.map((p) => ({ patch: p.patch, start: startMs(p.date) })).sort((a, b) => a.start - b.start);

function patchByTime(t) {
  if (!t) return '';
  let cur = '';
  for (const p of TABLE) if (t >= p.start) cur = p.patch;
  return cur;
}
function patchStart(patch) {
  const p = TABLE.find((x) => x.patch === patch);
  return p ? p.start : null;
}
function latestPatch(now = Date.now()) {
  let cur = null;
  for (const p of TABLE) if (now >= p.start) cur = p;
  return cur;
}

module.exports = { SCHEDULE, patchByTime, patchStart, latestPatch };
