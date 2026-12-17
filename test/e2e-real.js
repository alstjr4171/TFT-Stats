const { app } = require('electron');
const fs = require('fs'), path = require('path');
const ud = fs.mkdtempSync('/tmp/tftreal-');
app.setPath('userData', ud);
fs.mkdirSync(path.join(ud, 'data'));
fs.copyFileSync('/home/claude/realdata/matches.jsonl', path.join(ud, 'data', 'matches.jsonl'));
fs.copyFileSync('/tmp/mine.jsonl', path.join(ud, 'data', 'mine.jsonl'));
fs.copyFileSync('/tmp/realnames/names.json', path.join(ud, 'names.json'));
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ v2: true, v3: true }));
globalThis.fetch = async () => { throw new Error('offline'); };
require('../main.js');
setTimeout(() => { console.log('TIMEOUT'); app.exit(1); }, 60000);
app.on('browser-window-created', (_e, w) => {
  w.webContents.once('did-finish-load', async () => {
    const js = (c) => w.webContents.executeJavaScript(c);
    w.webContents.on('console-message', (e, lvl, msg) => { if (lvl >= 2) console.log('RCONSOLE', msg); });
    const shot = async (f) => fs.writeFileSync(f, (await w.webContents.capturePage()).toPNG());
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    console.log('LOADED'); await wait(800);
    await js(`(()=>{const b=[...document.querySelectorAll('#f-patch option')]; document.getElementById('f-patch').value=''; document.getElementById('f-patch').dispatchEvent(new Event('change'));})()`); await wait(800);
    await shot('/home/claude/real-tier0.png');
    const r = await js(`(()=>{const b=document.querySelectorAll('.cunits .hexwrap')[2].getBoundingClientRect(); return {x:b.left+b.width/2,y:b.top+b.height/2};})()`);
    w.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(r.x), y: Math.round(r.y) }); await wait(300);
    await shot('/home/claude/real-tip.png'); console.log('TIP', await js(`document.querySelector('.tip').hidden + ' ' + document.querySelector('.tip').innerText.replace(/\\n/g,' / ')`));
    await js(`document.querySelector('.crow').click()`); await wait(400);
    await shot('/home/claude/real-tier.png'); console.log('SHOT1');
    await js(`document.getElementById('board').scrollTop += 420`); await wait(300);
    await shot('/home/claude/real-detail.png');
    await js(`document.querySelector('.tab[data-view=early]').click()`);
    await wait(800);
    await js(`(() => { const b=[...document.querySelectorAll('.ecomp')]; const by=t=>b.find(x=>x.title===t); })()`);
    for (const t of ['B.F. 대검', 'B.F. 대검', '쓸데없이 큰 지팡이', '연습용 장갑']) { await js(`[...document.querySelectorAll('.ecomp')].find(x=>x.dataset.tip===${JSON.stringify(t)}).click()`); await wait(100); }
    await js(`(()=>{const b=[...document.querySelectorAll('.edoneb')].find(x=>x.dataset.tip==='보석 건틀릿'); if(b) b.click();})()`); await wait(200);
    for (const n of ['키아나', '크산테']) { await js(`(()=>{const h=[...document.querySelectorAll('#e-grid .hexwrap')].find(x=>x.dataset.tip===${JSON.stringify(n)}); if(h) h.click();})()`); await wait(200); }
    await wait(500);
    console.log('BEFORE2'); await shot('/home/claude/real-early.png');
    await js(`document.getElementById('e-mini').click()`); await wait(1500);
    const { BrowserWindow } = require('electron');
    const mw = BrowserWindow.getAllWindows().find((x) => x !== w);
    if (mw) { mw.setSize(400, 900); await wait(600); fs.writeFileSync('/home/claude/real-mini.png', (await mw.webContents.capturePage()).toPNG()); console.log('MINI OK', mw.isAlwaysOnTop()); }
    await js(`document.querySelector('.tab[data-view=collect]').click()`); await wait(500);
    await shot('/home/claude/real-collect.png');
    console.log('RECS', await js(`[...document.querySelectorAll('.rec')].slice(0,4).map(r=>r.innerText.replace(/\\n/g,' / ')).join(' || ')`));
    console.log('BASIS', await js(`document.getElementById('e-basis').textContent`));
    app.quit();
  });
});
