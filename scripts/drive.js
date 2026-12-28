// Dev check: runs the real app against a stand-in card folder and saves screenshots.
const { app, BrowserWindow } = require('electron'); const fs = require('fs'), path = require('path');
const out = process.env.SHOTS, t0 = Date.now(), log = (...a) => { const s = [((Date.now() - t0) / 1000).toFixed(1), ...a].join(' '); console.log(s); fs.appendFileSync(out + '/log.txt', s + '\n'); };
require('../main.js');
const wait = ms => new Promise(r => setTimeout(r, ms));
app.whenReady().then(async () => {
  await wait(1500); const w = BrowserWindow.getAllWindows()[0], js = c => w.webContents.executeJavaScript(`(async()=>{${c}})()`);
  w.webContents.on('console-message', e => log('console:', e.message));
  const shot = async n => { await wait(900); fs.writeFileSync(`${out}/${n}.png`, (await w.webContents.capturePage()).toPNG()); };
  const until = async (c, ms) => { const e = Date.now() + ms; while (Date.now() < e) { if (await js(`return ${c}`)) return true; await wait(300); } log('TIMEOUT', c); return false; };
  try { await require(process.env.STEPS)({ js, shot, until, wait, log, w }); } catch (e) { log('ERROR', e.stack); }
  app.exit();
});
