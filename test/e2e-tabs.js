const { app } = require('electron');
const fs = require('fs'), path = require('path');
const ud = fs.mkdtempSync('/tmp/tfttabs-');
app.setPath('userData', ud);
fs.mkdirSync(path.join(ud, 'data'));
fs.copyFileSync('/home/claude/realdata/matches.jsonl', path.join(ud, 'data', 'matches.jsonl'));
fs.copyFileSync('/tmp/mine.jsonl', path.join(ud, 'data', 'mine.jsonl'));
fs.copyFileSync('/tmp/realnames/names.json', path.join(ud, 'names.json'));
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ v2: true, v3: true, autoStart: false }));
globalThis.fetch = async () => { throw new Error('offline'); };
setTimeout(() => { console.log('TIMEOUT'); app.exit(1); }, 90000);
require('../main.js');
app.on('browser-window-created', (_e, w) => {
  w.webContents.on('console-message', (e, lvl, msg) => { if (lvl >= 2) console.log('RCONSOLE', msg); });
  w.webContents.once('did-finish-load', async () => {
    const js = (c) => w.webContents.executeJavaScript(c);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const shot = async (f) => fs.writeFileSync(f, (await w.webContents.capturePage()).toPNG());
    await wait(900);
    await js(`(()=>{document.getElementById('f-patch').value=''; document.getElementById('f-patch').dispatchEvent(new Event('change'));})()`); await wait(1500);
    await shot('/home/claude/tabs-list.png');
    await js(`([...document.querySelectorAll('.comp')].find(x=>x.querySelector('.hardpill'))||document.querySelector('.comp')).querySelector('.crow').click()`); await wait(800);
    for (const [i, name] of [[0,'sum'],[1,'item'],[2,'unit'],[3,'vs'],[4,'me']]) {
      const ok = await js(`(()=>{const b=document.querySelectorAll('.dtab')[${i}]; if(!b) return false; b.click(); return true;})()`);
      if (!ok) continue;
      await wait(500);
      await js(`document.querySelector('.comp.open').scrollIntoView()`); await wait(200);
      await shot(`/home/claude/tab-${name}.png`);
    }
    console.log('DONE');
    app.quit();
  });
});
