// 매치 저장소: 필요한 필드만 줄여서 JSONL 한 파일에 추가 저장
'use strict';
const fs = require('fs');
const path = require('path');

const RANKED_QUEUE = 1100;

// 라이엇 매치 JSON → 분석에 필요한 것만
function compact(raw, meta = {}) {
  const info = raw && raw.info;
  if (!info || !Array.isArray(info.participants)) return null;
  const id = raw.metadata && raw.metadata.match_id;
  return {
    id,
    platform: id ? id.split('_')[0] : '',
    t: info.game_datetime || 0,
    set: info.tft_set_number || 0,
    queue: info.queue_id || info.queueId || 0,
    ver: info.game_version || '',
    src: meta.src || '',
    me: meta.puuid ? (() => {
      // 내 자리: info.participants의 puuid로 찾고, 없으면 metadata.participants 순서로
      let i = info.participants.findIndex((pt) => pt.puuid === meta.puuid);
      if (i < 0 && raw.metadata && Array.isArray(raw.metadata.participants)) i = raw.metadata.participants.indexOf(meta.puuid);
      return i >= 0 ? i : null;
    })() : undefined,
    p: info.participants.map((pt) => ({
      pl: pt.placement,
      dm: pt.total_damage_to_players,
      gl: pt.gold_left,
      el: pt.players_eliminated,
      lv: pt.level,
      lr: pt.last_round,
      tr: (pt.traits || [])
        .filter((t) => (t.tier_current || 0) > 0)
        .map((t) => [t.name, t.num_units || 0, t.tier_current || 0, t.tier_total || 0, t.style || 0]),
      u: (pt.units || []).map((u) => [u.character_id, u.tier || 1, u.itemNames || u.items || [], u.rarity == null ? 0 : u.rarity]),
      au: pt.augments || []
    }))
  };
}

class Store {
  constructor(dir, fileName = 'matches.jsonl') {
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, fileName);
    this.sampled = fileName !== 'matches.jsonl';
    this.ids = new Set();
    this.matches = [];
    this.load();
  }
  load() {
    this.ids.clear(); this.matches = []; this.mtime = 0;
    if (!fs.existsSync(this.file)) return;
    this.mtime = fs.statSync(this.file).mtimeMs;
    const text = fs.readFileSync(this.file, 'utf8');
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try {
        const m = JSON.parse(line);
        if (m && m.id && !this.ids.has(m.id)) { this.ids.add(m.id); this.matches.push(m); }
      } catch { /* 깨진 줄은 건너뜀 */ }
    }
  }
  has(id) { return this.ids.has(id); }
  add(raw, meta) {
    const m = compact(raw, meta);
    if (!m || !m.id || this.ids.has(m.id)) return null;
    this.ids.add(m.id);
    this.matches.push(m);
    fs.appendFileSync(this.file, JSON.stringify(m) + '\n');
    try { this.mtime = fs.statSync(this.file).mtimeMs; } catch {}
    // 라이엇 원본 형식 확인용 샘플 한 판 (형식이 바뀌었을 때 원인 찾기용)
    const sample = path.join(this.dir, 'sample-match.json');
    if (!this.sampled) { this.sampled = true; try { fs.writeFileSync(sample, JSON.stringify(raw, null, 1)); } catch {} }
    return m;
  }
  // 조건에 맞는 경기만 남기고 파일을 다시 씀
  prune(keep) {
    const before = this.matches.length;
    const kept = this.matches.filter(keep);
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, kept.map((m) => JSON.stringify(m)).join('\n') + (kept.length ? '\n' : ''));
    fs.renameSync(tmp, this.file);
    this.matches = kept; this.ids = new Set(kept.map((m) => m.id));
    try { this.mtime = fs.statSync(this.file).mtimeMs; } catch {}
    return before - kept.length;
  }
  // 다른 PC가 (원드라이브로) 파일을 바꿨으면 다시 읽음
  refreshIfChanged() {
    let mt = 0;
    try { mt = fs.statSync(this.file).mtimeMs; } catch { mt = 0; }
    if (mt !== this.mtime) { this.load(); return true; }
    return false;
  }
  clear() {
    this.ids.clear(); this.matches = [];
    try { fs.unlinkSync(this.file); } catch {}
  }
  summary() {
    const byPlat = {};
    let latestSet = 0;
    for (const m of this.matches) {
      byPlat[m.platform] = (byPlat[m.platform] || 0) + 1;
      if (m.set > latestSet) latestSet = m.set;
    }
    return { total: this.matches.length, byPlatform: byPlat, latestSet };
  }
}

module.exports = { Store, compact, RANKED_QUEUE };
