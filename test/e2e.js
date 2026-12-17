// Electron 안에서 가짜 API로 전체 흐름 확인
const { app } = require('electron');
process.env.TFT_TEST_FAST = '1';
setTimeout(() => { console.log('TIMEOUT'); app.exit(1); }, 120000);
const path = require('path'), fs = require('fs');
const { mockFetch } = require('./mock');
app.setPath('userData', fs.mkdtempSync('/tmp/tftapp-'));
const riot = mockFetch({ fail429Every: 53 });
const KO = { Evelynn:'이블린', Qiyana:'키아나', KSante:'크산테', Kennen:'케넨', Gragas:'그라가스', Ekko:'에코', Graves:'그레이브즈', Aurora:'오로라',
  Yorick:'요릭', Olaf:'올라프', Swain:'스웨인', Viego:'비에고', Rakan:'라칸', Gnar:'나르', Karthus:'카서스', Kayle:'케일', Mordekaiser:'모데카이저',
  Galio:'갈리오', Nasus:'나서스', Thresh:'쓰레쉬', Vladimir:'블라디미르', Lucian:'루시안', Mel:'멜', Jhin:'진', Garen:'가렌', Kobuko:'코부코',
  Tristana:'트리스타나', Lulu:'룰루', Seraphine:'세라핀', Nidalee:'니달리', Teemo:'티모', Ziggs:'직스', Taric:'타릭', Zac:'자크', Pyke:'파이크',
  TwistedFate:'트위스티드 페이트', Vayne:'베인', Alistar:'알리스타', Rell:'렐', Bard:'바드' };
const COST = { Evelynn:3, Qiyana:2, KSante:3, Kennen:1, Gragas:2, Ekko:3, Graves:4, Aurora:4, Yorick:4, Olaf:1, Swain:3, Viego:3, Rakan:7, Gnar:1, Karthus:2, Kayle:4, Mordekaiser:5, Galio:3, Nasus:2, Thresh:4, Vladimir:5, Lucian:2, Mel:4, Jhin:4, Garen:4, Kobuko:1, Tristana:2, Lulu:2, Seraphine:2, Nidalee:5, Teemo:5, Ziggs:1, Taric:1, Zac:4, Pyke:5, TwistedFate:5, Vayne:4, Alistar:4, Rell:5, Bard:3 };
const TR = { Renegade:'무법자', KDA:'K/DA', TrueDamage:'True Damage', Pentakill:'펜타킬', Juggernaut:'전쟁기계', Classical:'클래식', Hyperpop:'하이퍼팝', Trickshot:'재주꾼', Rock:'락' };
const IT = { GargoyleStoneplate:'가고일 돌갑옷', SpiritVisage:'정령의 형상', Crownguard:'크라운가드', MadredsBloodrazor:'거인 학살자', JeweledGauntlet:'보석 건틀릿', InfinityEdge:'무한의 대검', GuinsoosRageblade:'구인수의 격노검', TitansResolve:'거인의 결의', Bloodthirster:'피바라기', LastWhisper:'최후의 속삭임', Deathblade:'죽음의 검', HextechGunblade:'마법공학 총검', RapidFireCannon:'붉은 덩굴정령', PowerGauntlet:'타격대의 철퇴', SpearOfShojin:'쇼진의 창' };
const json = (b) => ({ status: 200, ok: true, json: async () => b, headers: { get: () => null } });
globalThis.fetch = async (url, o) => {
  if (url.includes('ddragon')) {
    if (url.endsWith('versions.json')) return json(['16.24.1']);
    const data = {};
    if (url.includes('tft-champion')) for (const k in KO) data[k] = { id: 'TFT19_' + k, name: KO[k], tier: COST[k], image: { full: k + '.png', group: 'tft-champion' } };
    if (url.includes('tft-trait')) for (const k in TR) data[k] = { id: 'TFT19_' + k, name: TR[k] };
    if (url.includes('tft-augments')) ['A','B','C'].forEach((L) => { for (let i = 0; i < 9; i++) data[L + i] = { id: 'TFT19_Augment_' + L + i, name: ['전투 훈련','금융 전문가','유닛 보급','보석 정비','두뇌 회전','부익부','희귀 수집가','건설 중','작은 친구들'][i] + (L === 'A' ? '' : L === 'B' ? ' II' : ' III'), image: { full: L + i + '.png', group: 'tft-augment' } }; });
    if (url.includes('tft-item')) { for (const k in IT) data[k] = { id: 'TFT_Item_' + k, name: IT[k], image: { full: k + '.png', group: 'tft-item' } }; data.j = { id: 'TFT19_Item_JuggernautEmblemItem', name: '전쟁기계 상징' }; }
    return json({ data });
  }
  return riot(url, o);
};
require('../main.js');
const { protocol, net } = require('electron');
app.whenReady().then(() => {
  protocol.handle('https', async (req) => {
    if (req.url.includes('ddragon.leagueoflegends.com/cdn')) {
      const n = [...req.url].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 12;
      return new Response(fs.readFileSync('/tmp/fakeimg/' + n + '.png'), { headers: { 'content-type': 'image/png' } });
    }
    return net.fetch(req, { bypassCustomProtocolHandlers: true });
  });
});
const { BrowserWindow } = require('electron');
app.on('browser-window-created', (_e, w) => {
  w.webContents.once('did-finish-load', async () => {
    const js = (c) => w.webContents.executeJavaScript(c);
    const shot = async (f) => fs.writeFileSync(f, (await w.webContents.capturePage()).toPNG());
    await new Promise((r) => setTimeout(r, 800));
    await js(`document.getElementById('key').value='RGAPI-test'; document.querySelectorAll('#c-plat input').forEach(i=>i.checked=['KR','NA1','EUW1','VN2'].includes(i.value)); document.getElementById('n-max').value=150;  document.getElementById('start').click();`);
    await new Promise((r) => setTimeout(r, 1500));
    await shot('/home/claude/e2e-collect.png');
    for (let i = 0; i < 60; i++) { if (await js(`!document.getElementById('next').hidden || !document.getElementById('start').disabled`)) break; await new Promise((r) => setTimeout(r, 1000)); }
    await new Promise((r) => setTimeout(r, 1500));
    await shot('/home/claude/e2e-collect-done.png');
    await js(`document.getElementById('stop').click()`);
    for (let i = 0; i < 20; i++) { if (await js(`!document.getElementById('start').disabled`)) break; await new Promise((r) => setTimeout(r, 500)); }
    console.log('AFTERSTOP', await js(`document.getElementById('start').textContent + ' | next hidden=' + document.getElementById('next').hidden`));
    await js(`document.querySelector('.tab[data-view=tier]').click()`);
    await new Promise((r) => setTimeout(r, 800));
    await js(`document.querySelector('.crow').click()`);
    await new Promise((r) => setTimeout(r, 400));
    await shot('/home/claude/e2e-tier.png');
    await js(`document.querySelector('.comp.open').scrollIntoView(); document.getElementById('board').scrollTop += 60`);
    await new Promise((r) => setTimeout(r, 300));
    await shot('/home/claude/e2e-detail.png');
    await js(`document.getElementById('board').scrollTop += 560`);
    await new Promise((r) => setTimeout(r, 300));
    await shot('/home/claude/e2e-detail2.png');
    console.log('PATCHOPTS', await js(`[...document.querySelectorAll('#f-patch option')].map(o=>o.textContent).join(' | ')`));
    console.log('E2E', await js(`document.getElementById('foot').textContent.slice(0,40) + ' | rows=' + document.querySelectorAll('.comp').length + ' | log=' + document.getElementById('log').innerText.split('\\n').slice(-3).join(' / ')`));
    app.quit();
  });
});
