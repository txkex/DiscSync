// Turns a song the Disc can't play into FLAC or MP3. The original is only read; the result is handed back in memory.
const { BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const jobs = new Map();
// The MP3 encoder's program file, from this app's own folder. Its default is to download it.
const wasm = () => 'data:application/wasm;base64,' + fs.readFileSync(path.join(__dirname, '../node_modules/wasm-media-encoders/wasm/mp3.wasm')).toString('base64');
let win, ready, n = 0, idle;

ipcMain.on('converted', (e, id, data, error) => { if (e.sender !== win?.webContents) return; const j = jobs.get(id); jobs.delete(id); if (j) error ? j.no(new Error(error)) : j.ok(Buffer.from(data.buffer, data.byteOffset, data.byteLength)); });
function drop(why) { for (const j of jobs.values()) j.no(new Error(why)); jobs.clear(); if (win && !win.isDestroyed()) win.destroy(); win = ready = null; }
function open() {
  if (win && !win.isDestroyed()) return ready;
  win = new BrowserWindow({ show: false, webPreferences: { preload: path.join(__dirname, '../convert-preload.js'), backgroundThrottling: false } });
  win.webContents.on('render-process-gone', () => drop('This song is too long to convert.'));
  return ready = win.loadFile(path.join(__dirname, '../ui/convert.html'));
}
async function convert({ src, size, kind, tags, cover }) {
  clearTimeout(idle);
  const data = await fs.promises.readFile(src);
  if (data.length !== size) throw new Error('File changed while copying');
  await open();
  const id = ++n;
  let t;
  try {
    return await new Promise((ok, no) => {
      jobs.set(id, { ok, no }); t = setTimeout(() => drop('Converting took too long.'), 300000);
      win.webContents.send('convert', { id, data, kind, tags, cover, wasm: kind === 'mp3' ? wasm() : '' });
    });
  } finally { clearTimeout(t); idle = setTimeout(() => { if (!jobs.size) drop(''); }, 20000); }
}
module.exports = { convert, close: () => drop('Stopped') };
