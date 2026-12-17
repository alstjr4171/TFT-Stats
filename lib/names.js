// 데이터 드래곤에서 한국어 이름 불러오기 (챔피언·특성·아이템·증강)
'use strict';
const fs = require('fs');
const path = require('path');

const DD = 'https://ddragon.leagueoflegends.com';
const FILES = { champ: 'tft-champion.json', trait: 'tft-trait.json', item: 'tft-item.json', aug: 'tft-augments.json' };

function prettify(id) {
  if (!id) return '';
  return String(id)
    .replace(/^TFT\d*_Item_/i, '')
    .replace(/^TFT_Item_/i, '')
    .replace(/^TFT\d*_Augment_/i, '')
    .replace(/^TFT\d*_/i, '')
    .replace(/^Set\d+_/i, '')
    .replace(/EmblemItem$/i, ' 상징')
    .replace(/([a-z])([A-Z])/g, '$1 $2');
}

class Names {
  constructor(cacheDir, fetchImpl) {
    this.cacheFile = path.join(cacheDir, 'names.json');
    this.fetch = fetchImpl || globalThis.fetch;
    this.map = { champ: {}, trait: {}, item: {}, aug: {}, cost: {}, img: {}, version: null };
    try { this.map = { ...this.map, ...JSON.parse(fs.readFileSync(this.cacheFile, 'utf8')) }; } catch {}
  }
  async refresh() {
    const vres = await this.fetch(`${DD}/api/versions.json`);
    const versions = await vres.json();
    const v = versions[0];
    if (this.map.version === v && Object.keys(this.map.champ).length && this.map.img && Object.keys(this.map.img).length) return v;
    const out = { champ: {}, trait: {}, item: {}, aug: {}, cost: {}, img: {}, version: v };
    for (const [k, file] of Object.entries(FILES)) {
      try {
        const r = await this.fetch(`${DD}/cdn/${v}/data/ko_KR/${file}`);
        if (!r.ok) continue;
        const j = await r.json();
        for (const entry of Object.values(j.data || {})) {
          const id = entry.id || entry.apiName;
          if (!id || !entry.name) continue;
          out[k][id] = entry.name;
          if (k === 'champ' && entry.tier) out.cost[id] = entry.tier;
          if (entry.image && entry.image.full) out.img[id] = `${DD}/cdn/${v}/img/${entry.image.group || file.replace('.json', '')}/${entry.image.full}`;
        }
      } catch { /* 일부 실패해도 계속 */ }
    }
    this.map = out;
    try { fs.writeFileSync(this.cacheFile, JSON.stringify(out)); } catch {}
    return v;
  }
  img(id) { return (this.map.img && this.map.img[id]) || ''; }
  champ(id) { return this.map.champ[id] || prettify(id); }
  trait(id) { return this.map.trait[id] || prettify(id); }
  item(id) {
    if (this.map.item[id]) return this.map.item[id];
    // 공식 데이터에 이름이 빠진 상징: 시너지 이름으로 만들기 (DA_Manager19_Emblem → 매니저 상징)
    const m = /^(.*?)_Emblem$/i.exec(id || '');
    if (m) { const t = this.map.trait[m[1]]; if (t) return `${t} 상징`; }
    return prettify(id);
  }
  aug(id) { return this.map.aug[id] || prettify(id); }
  cost(id, rarity) {
    if (this.map.cost[id]) return this.map.cost[id];
    const r = { 0: 1, 1: 2, 2: 3, 4: 4, 6: 5, 8: 6, 9: 7 }[rarity];
    return r || 1;
  }
}

module.exports = { Names, prettify };
