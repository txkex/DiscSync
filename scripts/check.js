// Runs the app against a real card (a disk image in the automatic checks) and syncs a small made-up library to it.
// Usage: DISCSYNC_DATA=<empty folder> DISCSYNC_TEST_DISK=1 SHOTS=<folder> electron scripts/check.js
const { app, BrowserWindow } = require('electron'), fs = require('fs'), path = require('path'), assert = require('assert');
const E = require('../lib/encode'), DATA = process.env.DISCSYNC_DATA, SHOTS = process.env.SHOTS, lib = path.join(DATA, '..', 'check-music');
const odd = process.platform !== 'win32', names = ['One', 'Cafe\u0301 Nights', 'Björk Tribute', odd ? 'What? Now: "Yes"' : 'Plain', 'Five'];
fs.mkdirSync(path.join(lib, 'Artist', 'Album'), { recursive: true }); fs.mkdirSync(DATA, { recursive: true });
names.forEach((n, i) => { const f = path.join(lib, 'Artist', 'Album', `0${i + 1} ${n}`), s = Int16Array.from({ length: 44100 * 4 }, (_, k) => Math.sin(k * (0.03 + i * 0.01)) * 9000);
  fs.writeFileSync(f + '.flac', E.flac([s], 44100, { title: n, artist: 'Artist', albumArtist: 'Artist', album: 'Album', track: i + 1 })); fs.writeFileSync(f + '.lrc', '[00:01.00]La la la'); });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ folders: [lib], setup: true, body: 'blue', firmware: 'disco5' }));
const before = fs.readdirSync(path.join(lib, 'Artist', 'Album')).map(f => [f, fs.statSync(path.join(lib, 'Artist', 'Album', f)).mtimeMs]);
require('../main.js');
const wait = ms => new Promise(r => setTimeout(r, ms));
setTimeout(() => { console.log('FAILED: took too long'); app.exit(1); }, 90000);
app.whenReady().then(async () => {
  await wait(1500); const w = BrowserWindow.getAllWindows()[0], js = c => w.webContents.executeJavaScript(`(async()=>{${c}})()`);
  w.webContents.on('console-message', e => console.log('page:', e.message));
  const until = async (c, what) => { for (let i = 0; i < 100; i++) { if (await js(`return !!(${c})`)) return console.log('ok:', what); await wait(300); } throw new Error('Never happened: ' + what); };
  // Pictures are a bonus: a machine without graphics may refuse, and that says nothing about syncing.
  const shot = async n => { await wait(900); if (SHOTS) try { fs.writeFileSync(path.join(SHOTS, `${process.platform}-${process.arch}-${n}.png`), (await w.webContents.capturePage()).toPNG()); } catch (e) { console.log('no picture of', n, e.message); } };
  try {
    await until('tracks.length === 5 && !st.scan', 'library read'); await until('st.devices.length === 1', 'card found');
    const d = await js('return st.devices[0]'); console.log('card:', d.fs, d.size, d.free, d.label); assert(['exFAT', 'FAT32'].includes(d.fs)); assert(d.size > 1e9 && d.free > 0);
    await js(`await api.savePlaylists([{ id: 'p', name: 'Mix: one', tracks: tracks.map(t => t.id) }]); await api.setupDisc(st.devices[0].serial); await api.updateDisc(st.devices[0].serial, { auto: false }); api.sync(st.devices[0].serial)`);
    await until('!st.job && disc()?.cfg.lastSync', 'synced');
    const root = await js('return st.devices[0].root') || d.root, all = [];
    const walk = p => { for (const e of fs.readdirSync(p, { withFileTypes: true })) { const f = path.join(p, e.name); if (/^[.$]|^System Volume/.test(e.name) && p === d.root) continue; if (e.isDirectory()) walk(f); else all.push(path.relative(root, f)); } }; walk(root);
    console.log(all.sort().join('\n'));
    assert.equal(all.filter(f => f.endsWith('.flac')).length, 5); assert.equal(all.filter(f => f.endsWith('.lrc')).length, 5); assert.equal(all.filter(f => f.endsWith('.m3u8')).length, 1); assert(!all.some(f => path.basename(f).startsWith('._')), 'stray ._ files');
    const pl = all.find(f => f.endsWith('.m3u8')); for (const l of fs.readFileSync(path.join(root, pl), 'utf8').split('\n').filter(l => l && !l.startsWith('#'))) assert(fs.existsSync(path.join(root, 'Playlists', l)), 'playlist line ' + l);
    await until('disc().pending && changes(disc().pending) === 0', 'nothing left to sync, so names match');
    assert.deepEqual(before, fs.readdirSync(path.join(lib, 'Artist', 'Album')).map(f => [f, fs.statSync(path.join(lib, 'Artist', 'Album', f)).mtimeMs])); console.log('ok: library untouched');
    await js(`play(tracks.map(t=>t.id),0)`); await shot('home'); await until('audio.currentTime > 0.5 || audio.ended || queue.length', 'plays'); await js(`audio.pause(); go({name:'disc'})`); await shot('disc'); await js(`go({name:'settings'})`); await shot('settings'); await js('setupOpen()'); await wait(4500); await shot('setup');
    if (process.env.DISCSYNC_TEST_DISK) { await js('await setupClose(); await api.eject(st.devices[0].serial)'); await until('!st.devices.length', 'ejected'); }
    console.log('ALL GOOD'); app.exit(0);
  } catch (e) { console.log('FAILED', e.stack); await shot('failed').catch(() => {}); app.exit(1); }
});
