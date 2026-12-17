// 라이엇 API 흉내 (테스트용)
'use strict';
const ARCH = [
  { trait: 'TFT19_Renegade', carry: 'TFT19_Evelynn', items: ['TFT_Item_MadredsBloodrazor','TFT_Item_JeweledGauntlet','TFT_Item_InfinityEdge'], units: ['TFT19_KSante','TFT19_Kennen','TFT19_Gragas','TFT19_Ekko','TFT19_Graves','TFT19_Qiyana','TFT19_Evelynn','TFT19_Aurora'], bias: 3.6, extraTraits: [['TFT19_KDA',5,2,7],['TFT19_TrueDamage',3,1,6]] },
  { trait: 'TFT19_Pentakill', carry: 'TFT19_Mordekaiser', items: ['TFT_Item_GuinsoosRageblade','TFT_Item_TitansResolve','TFT_Item_Bloodthirster'], units: ['TFT19_Yorick','TFT19_Olaf','TFT19_Swain','TFT19_Viego','TFT19_Rakan','TFT19_Gnar','TFT19_Karthus','TFT19_Kayle','TFT19_Mordekaiser'], bias: 4.1, extraTraits: [['TFT19_Juggernaut',2,1,3]] },
  { trait: 'TFT19_Classical', carry: 'TFT19_Jhin', items: ['TFT_Item_InfinityEdge','TFT_Item_LastWhisper','TFT_Item_Deathblade'], units: ['TFT19_Galio','TFT19_Nasus','TFT19_KSante','TFT19_Thresh','TFT19_Vladimir','TFT19_Lucian','TFT19_Mel','TFT19_Jhin'], bias: 4.3, extraTraits: [] },
  { trait: 'TFT19_Hyperpop', carry: 'TFT19_Ziggs', items: ['TFT_Item_MadredsBloodrazor','TFT_Item_HextechGunblade','TFT_Item_RapidFireCannon'], units: ['TFT19_Garen','TFT19_Kobuko','TFT19_Swain','TFT19_Tristana','TFT19_Lulu','TFT19_Seraphine','TFT19_Nidalee','TFT19_Teemo','TFT19_Ziggs'], bias: 4.7, extraTraits: [] },
  { trait: 'TFT19_Trickshot', carry: 'TFT19_Vayne', items: ['TFT_Item_GuinsoosRageblade','TFT_Item_MadredsBloodrazor','TFT_Item_PowerGauntlet'], units: ['TFT19_Yorick','TFT19_Taric','TFT19_Olaf','TFT19_Zac','TFT19_Graves','TFT19_Pyke','TFT19_Gnar','TFT19_TwistedFate','TFT19_Vayne'], bias: 4.4, extraTraits: [['TFT19_Juggernaut',4,2,3]] },
  { trait: 'TFT19_Rock', carry: 'TFT19_Aurora', items: ['TFT_Item_JeweledGauntlet','TFT_Item_SpearOfShojin'], units: ['TFT19_Alistar','TFT19_Swain','TFT19_Galio','TFT19_Rell','TFT19_Rakan','TFT19_Pyke','TFT19_Bard','TFT19_Mel','TFT19_Aurora'], bias: 5.0, extraTraits: [] },
];
const rarityOf = (id) => (id.length % 5 === 0 ? 0 : id.length % 5 === 1 ? 1 : id.length % 5 === 2 ? 2 : id.length % 5 === 3 ? 4 : 6);

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function makeMatch(id, r, platform) {
  const picks = Array.from({ length: 8 }, () => ARCH[Math.floor(r() * ARCH.length)]);
  const scores = picks.map((a) => a.bias + (r() - 0.5) * 5);
  const order = scores.map((s, i) => [s, i]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  const placement = {}; order.forEach((idx, k) => (placement[idx] = k + 1));
  return {
    metadata: { match_id: id },
    info: {
      game_datetime: Date.now() - Math.floor(r() * 5) * 86400000,
      queue_id: r() < 0.9 ? 1100 : 1090,
      tft_set_number: 19, game_version: Number(id.split('_')[1]) < 1180 ? 'Version 16.23.712.3010 [PUBLIC]' : 'Version 16.24.501.9921 [PUBLIC]',
      participants: picks.map((a, i) => ({
        placement: placement[i], level: 7 + Math.floor(r() * 3), last_round: 30,
        augments: ['TFT19_Augment_A' + Math.floor(r() * 9), 'TFT19_Augment_B' + Math.floor(r() * 9), 'TFT19_Augment_C' + Math.floor(r() * 9)],
        traits: [[a.trait, 6, 3, 4], ...a.extraTraits, ['TFT19_UniqueX', 1, 1, 1]].map(([name, n, tc, tt]) => ({ name, num_units: n, tier_current: tc, tier_total: tt, style: tc })),
        units: a.units.filter(() => r() > 0.12).map((u) => ({
          character_id: u, tier: u === a.carry && r() < 0.3 ? 3 : 2, rarity: rarityOf(u),
          itemNames: u === a.carry ? a.items.slice() : (u === 'TFT19_Graves' && r() < 0.4 ? ['TFT19_Item_JuggernautEmblemItem'] : (u === a.units[1] ? ['TFT_Item_GargoyleStoneplate','TFT_Item_SpiritVisage','TFT_Item_Crownguard'].slice(0, 1 + Math.floor(r() * 3)) : []))
        })).concat(a.units.includes(a.carry) ? [] : [])
      }))
    }
  };
}

function mockFetch({ fail429Every = 0, badKey = false } = {}) {
  let calls = 0;
  const res = (status, body, headers = {}) => ({ status, ok: status === 200, json: async () => body, headers: { get: (k) => headers[k.toLowerCase()] } });
  return async (url, opts) => {
    calls++;
    if (badKey) return res(403, {});
    if (fail429Every && calls % fail429Every === 0) return res(429, {}, { 'retry-after': '1' });
    const u = new URL(url);
    const host = u.hostname.split('.')[0];
    const p = u.pathname;
    let m;
    if ((m = p.match(/\/tft\/league\/v1\/entries\/(\w+)\/(\w+)/))) {
      return res(200, Array.from({ length: 50 }, (_, i) => ({ puuid: `${host}-dia${m[2]}-${i}`, leaguePoints: 50 })));
    }
    if ((m = p.match(/\/tft\/league\/v1\/(\w+)/))) {
      const tier = m[1];
      const n = tier === 'challenger' ? 12 : 30;
      return res(200, { entries: Array.from({ length: n }, (_, i) => (i % 4 === 3 ? { summonerId: `${host}-${tier}-s${i}`, leaguePoints: 1000 - i } : { puuid: `${host}-${tier}-${i}`, leaguePoints: 1000 - i })) });
    }
    if ((m = p.match(/\/tft\/summoner\/v1\/summoners\/(.+)/))) return res(200, { puuid: decodeURIComponent(m[1]) + '-pu' });
    if ((m = p.match(/by-puuid\/(.+)\/ids/))) {
      if (host === 'sea') return res(404, {});
      const pu = decodeURIComponent(m[1]);
      const plat = pu.split('-')[0].toUpperCase();
      const r = rng(pu.length * 7 + pu.charCodeAt(pu.length - 1));
      const cnt = Number(u.searchParams.get('count'));
      return res(200, Array.from({ length: cnt }, () => `${plat}_${1000 + Math.floor(r() * 400)}`));
    }
    if ((m = p.match(/\/tft\/match\/v1\/matches\/(.+)/))) {
      const id = decodeURIComponent(m[1]);
      const num = Number(id.split('_')[1]);
      return res(200, makeMatch(id, rng(num * 31 + id.length), id.split('_')[0]));
    }
    return res(404, {});
  };
}
module.exports = { mockFetch, makeMatch, rng };
