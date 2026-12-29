const { app, BrowserWindow, Tray, Menu, ipcMain, dialog, protocol, nativeImage, nativeTheme, shell, net, Notification } = require('electron');
const Guard = require('./lib/guard');
Guard.install(); // from here on, nothing in this process can change a file in the music library
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { Readable } = require('stream');
const { Library, COVER } = require('./lib/library');
const S = require('./lib/sync');
const D = require('./lib/devices');
const Smart = require('./lib/smart');
const Text = require('./lib/text');
const Covers = require('./lib/covers');
const Firmware = require('./lib/firmware');
const Convert = require('./lib/convert');
const { Lyrics, lacks } = require('./lib/lyrics');
const Lists = require('./lib/lists');
const Update = require('./lib/update');
const { Tidy } = require('./lib/tidy');
const { readJson, writeJson } = require('./lib/store');

// Memory: in the background the app runs without a window or graphics memory. Opening the window starts it normally.
const light = process.argv.includes('--hidden');
const MAC = process.platform === 'darwin', WIN = process.platform === 'win32';
if (light) app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-features', 'SpareRendererForSitePerProcess');
app.commandLine.appendSwitch('js-flags', '--max-semi-space-size=1');
require('v8').setFlagsFromString('--expose-gc');
const collect = require('vm').runInNewContext('gc');
let tidyT; const tidyMemory = () => { clearTimeout(tidyT); tidyT = setTimeout(() => collect({ type: 'major', flavor: 'last-resort' }), 3000); };

const DATA = process.env.DISCSYNC_DATA || path.join(os.homedir(), '.discsync');
fs.mkdirSync(DATA, { recursive: true });
app.setPath('userData', path.join(DATA, 'browser'));
if (!app.requestSingleInstanceLock()) app.exit();
protocol.registerSchemesAsPrivileged([{ scheme: 'media', privileges: { secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }]);

const SETTINGS = path.join(DATA, 'settings.json');
const settings = Object.assign({ folders: [], discs: {}, tray: true, login: false, theme: 'system', color: 'cover', firmware: '', convert: '', choices: {}, setup: false, body: '', notify: 'all', updates: true }, readJson(SETTINGS, {}));
for (const c of Object.values(settings.discs)) c.covers ??= c.lyrics; // these used to be one switch
const guardLibrary = () => Guard.protect(settings.folders, [DATA]);
guardLibrary();
let playlists = readJson(path.join(DATA, 'playlists.json'), []);
const STATS = path.join(DATA, 'stats.json');
const stats = readJson(STATS, {}); // song key -> { plays, last, fav }
const TIDY = path.join(DATA, 'tidy.json');
const tidy = new Tidy(readJson(TIDY, {})); // what was picked on the Tidy page, for the copies on the Disc
const allLists = () => [...Smart.BUILTIN, ...playlists].map(p => p.rule ? { ...p, tracks: Smart.resolve(p.rule, [...library.tracks.values()], stats).map(t => t.id) } : p);
const saveSettings = () => writeJson(SETTINGS, settings);
const manifestFile = serial => path.join(DATA, 'discs', serial.replace(/\W/g, '') + '.json');
const manifests = {};
const manifestOf = serial => manifests[serial] ||= readJson(manifestFile(serial), { files: {} });

const library = new Library(path.join(DATA, 'library.json'));
const lyrics = new Lyrics(path.join(DATA, 'lyrics'), (u, o) => net.fetch(u, o));
let win, tray, quitting = false;
let devices = [], scan = null, job = null, note = null, again = false;
const pending = {}; // serial -> summary of what the next sync would do

const send = (ch, d) => { if (win && !win.isDestroyed()) win.webContents.send(ch, d); };

// What each kind of file really takes on the card: small files still fill a whole block.
function usage(files, block = 131072) {
  const u = { musicBytes: 0, lyricBytes: 0, listBytes: 0 };
  for (const f of files) u[f.text ? 'listBytes' : /\.(lrc|txt)$/i.test(f.rel) ? 'lyricBytes' : 'musicBytes'] += Math.ceil((f.made || f.size) / block) * block;
  return u;
}
function state() {
  return {
    folders: settings.folders, offline: library.offline(), tray: settings.tray, login: settings.login, theme: settings.theme, color: settings.color,
    firmware: settings.firmware, convert: settings.convert, setup: settings.setup, body: settings.body, notify: settings.notify, finding: lyrics.progress,
    updates: settings.updates, version: app.getVersion(), update,
    scan, note, playlists, songs: library.tracks.size,
    devices: devices.map(d => {
      const cfg = settings.discs[d.serial];
      const files = cfg ? Object.values(manifestOf(d.serial).files) : [];
      return { ...d, cfg, pending: pending[d.serial], onDisc: files.filter(f => f.id).map(f => f.id), ...usage(files, d.cluster) };
    }),
    job: job && { serial: job.serial, ...job.progress },
  };
}
const push = () => { send('state', state()); trayMenu(); };
const say = (text, kind = 'info') => { note = text && { text, kind, at: Date.now() }; push(); };

function publicTracks() {
  return [...library.tracks.values()].map(t => ({ ...pick(t), key: S.albumKey(t), sk: Smart.sk(t), lrc: !lacks(t) || !!lyrics.find(t), miss: lyrics.missed(t) }));
}
function pick({ id, title, artist, albumArtist, album, track, disc, year, genre, duration, added, size, rate, bits, path: p }) {
  return { id, title, artist, albumArtist, album, track, disc, year, genre, duration, added, size, rate, bits, ext: path.extname(p).slice(1).toUpperCase() };
}

// ---------- devices ----------
let lastLetters = null, looking = false;
async function pollDevices(force) {
  if (looking) return;
  looking = true;
  try {
    const now = await D.watch();
    if (now === lastLetters && !force) return;
    const known = new Set(devices.map(d => d.serial));
    devices = await D.listRemovable();
    lastLetters = now; await refreshSpace();
    push();
    for (const d of devices) {
      const cfg = settings.discs[d.serial];
      if (!cfg || known.has(d.serial)) continue;
      await preview(d.serial);
      if (cfg.auto && cfg.started) requestSync(d.serial); else findLyrics();
    }
  } catch { /* try again on the next tick */ } finally { looking = false; }
}

const deviceOf = serial => devices.find(d => d.serial === serial);

async function planFor(d) {
  const cfg = settings.discs[d.serial];
  const manifest = manifestOf(d.serial), rules = { ...cfg, firmware: settings.firmware, convert: settings.convert, choices: settings.choices, found: t => lyrics.find(t, cfg.syncedOnly), tidy: t => tidy.tags(t), dup: t => tidy.dupOf(t) };
  const { want, chosen, ask } = S.buildDesired([...library.tracks.values()], allLists(), rules, k => manifest.files[k]);
  const plan = await S.makePlan(d.root, want, manifest, { removeDeleted: cfg.remove });
  return { plan, chosen, ask, rules };
}

async function preview(serial) {
  const d = deviceOf(serial);
  if (!d || !settings.discs[serial] || job) return;
  const cfg = settings.discs[serial];
  try {
    const { plan, chosen, ask, rules } = await planFor(d);
    pending[serial] = {
      add: plan.copy.filter(e => e.id).length, other: plan.copy.filter(e => !e.id).length, lyrics: plan.copy.filter(e => e.extra).length, lists: plan.copy.filter(e => e.text).length,
      noLyrics: chosen.filter(t => lacks(t) && !lyrics.find(t, cfg.syncedOnly)).length, move: plan.move.length, remove: plan.remove.length, bytes: plan.bytes,
      songs: chosen.length, total: chosen.reduce((n, t) => n + t.size, 0),
      list: [...plan.copy.filter(e => e.id).map(e => ['add', e.rel]), ...plan.move.map(m => ['move', m.entry.rel]), ...plan.remove.map(k => ['remove', manifestOf(serial).files[k].rel])].slice(0, 300),
      ask, wait: ask.filter(x => !x[2]).length, convert: plan.copy.filter(e => e.conv).length,
      noPlay: chosen.filter(t => { const x = Firmware.extOf(t.path); return !Firmware.plays(settings.firmware, x) && Firmware.fate(x, t.id, rules) === 'copy'; }).length,
    };
  } catch (e) { delete pending[serial]; if (process.env.DISCSYNC_DATA) console.log('preview failed', e.message); }
  push();
}

async function requestSync(serial, { confirmed = false, manual = false } = {}) {
  if (job || update.step === 'installing') { again = true; return; }
  const cfg = settings.discs[serial];
  if (!cfg) return;
  job = { serial, progress: { phase: 'Checking…' }, abort: new AbortController() };
  push();
  let res, err, waiting = 0;
  try {
    while (library.scanning) await library.scanning;
    if (!library.ready) throw new Error(library.offline().length ? 'Your music folder is not available. Connect its drive to sync.' : 'Some of your music folder could not be read. Nothing was changed.');
    // Read the drive list fresh so we never write to a different card on the same letter.
    devices = await D.listRemovable();
    const d = deviceOf(serial);
    if (!d) throw new Error('The Disc is not connected.');
    await refreshSpace(); await takeLists(d);
    const { plan, ask } = await planFor(d);
    waiting = ask.filter(x => !x[2]).length;
    const manifest = manifestOf(serial);
    if (!confirmed && S.needsConfirm(plan, manifest)) {
      if (!manual) { job = null; say(`${plan.remove.length} files would be removed from the Disc. Press Sync to review.`, 'warn'); return; }
      const { response } = await askUser({
        type: 'warning', buttons: ['Cancel', 'Remove and Sync'], defaultId: 0, cancelId: 0,
        message: `Remove ${plan.remove.length} files from the Disc?`, detail: 'They are no longer in your library or your selection.',
      });
      if (response !== 1) return;
    }
    cfg.started = true; saveSettings();
    note = null;
    let last = 0;
    res = await S.runPlan(d.root, plan, manifest, {
      base: cfg.base, fsType: d.fs, spare: (cfg.spare || 0) * 1e9, signal: job.abort.signal,
      prepare: async f => { await Covers.fix(f, shrinkCover).catch(() => {}); }, // a cover problem never blocks the song
      convert: convertSong,
      save: () => writeJson(manifestFile(serial), manifest),
      onProgress: p => {
        job.progress = p;
        if (Date.now() - last > 150) { last = Date.now(); send('progress', { serial, ...p }); win?.setProgressBar(p.totalBytes ? p.bytes / p.totalBytes : p.step / (p.total || 1)); }
      },
    });
    cfg.lastSync = Date.now();
    if (res.copied + res.moved + res.removed + res.failed.length + res.noRoom) cfg.history = [{ at: cfg.lastSync, added: res.copied, moved: res.moved, removed: res.removed, failed: res.failed.length, noRoom: res.noRoom, stopped: res.stopped }, ...(cfg.history || [])].slice(0, 20);
    saveSettings();
  } catch (e) { err = e; }
  finally {
    job = null;
    if (win && !win.isDestroyed()) win.setProgressBar(-1);
    tidyMemory();
  }
  await refreshSpace();
  if (err) say(err.message, 'warn');
  else if (res) {
    const parts = [];
    if (res.copied) parts.push(`${res.copied} ${res.copied === 1 ? 'song' : 'songs'} added`);
    if (res.moved) parts.push(`${res.moved} moved`);
    if (res.removed) parts.push(`${res.removed} ${res.removed === 1 ? 'file' : 'files'} removed`);
    if (res.lyrics) parts.push(`${res.lyrics} lyrics added`);
    if (res.lists) parts.push(`${res.lists} ${res.lists === 1 ? 'playlist' : 'playlists'} updated`);
    if (res.converted) parts.push(`${res.converted} converted`);
    const bad = [];
    if (res.untidy) bad.push(`${res.untidy} ${res.untidy === 1 ? 'song' : 'songs'} copied without the Tidy changes`);
    if (waiting) bad.push(`${waiting} ${waiting === 1 ? 'song is' : 'songs are'} waiting for your choice on the Disc page`);
    if (res.noRoom) bad.push(`${res.noRoom} songs didn't fit`);
    if (res.tooBig) bad.push(`${res.tooBig} files are too big for FAT32`);
    if (res.failed.length) bad.push(`${res.failed.length} files failed: ${path.posix.basename(res.failed[0].rel)}`);
    say(res.stopped ? 'Sync stopped.' : [parts.join(', ') || 'Disc is up to date', ...bad].join('. ') + '.', bad.length ? 'warn' : 'ok');
    if (!win?.isVisible() && settings.notify !== 'off' && (bad.length || (settings.notify === 'all' && (res.copied || res.lyrics || res.lists)))) new Notification({ title: 'DiscSync', body: note.text }).show();
  }
  await preview(serial);
  if (again && !err && !res?.stopped) { again = false; if (cfg.auto) return requestSync(serial); }
  again = false;
  findLyrics();
  if (cfg.autoEject && lyrics.progress && res) { cfg.ejectLater = true; return; } // lyrics are still coming
  if (cfg.autoEject && res && !res.stopped && !res.failed.length && !err) await ejectDisc(serial);
}

// ---------- playlists from the Disc ----------
async function takeLists(d) {
  const cfg = settings.discs[d.serial];
  if (cfg.fromDisc === false || cfg.lists === false) return;
  const seen = new Set(cfg.seenLists || []), n = seen.size;
  const r = await Lists.fromDisc(d.root, manifestOf(d.serial), playlists, [...library.tracks.values()], seen, { safeName: S.safeName, newId: () => crypto.randomUUID(), instead: i => tidy.dupOf({ id: i }) || i }).catch(() => null);
  if (seen.size !== n) { cfg.seenLists = [...seen]; saveSettings(); }
  if (r) { playlists = r.playlists; writeJson(path.join(DATA, 'playlists.json'), playlists); push(); }
}

// ---------- missing lyrics ----------
// Runs beside syncing, so music never waits for it. Whatever is found goes on the Disc at the next sync.
async function findLyrics() {
  const all = [...library.tracks.values()], want = new Map();
  for (const d of devices) { const cfg = settings.discs[d.serial]; if (cfg?.getLyrics) for (const t of S.selectTracks(all, allLists(), cfg)) want.set(t.id, t); }
  if (!want.size || lyrics.progress || library.scanning) return;
  let last = 0;
  const r = await lyrics.run([...want.values()].sort((a, b) => b.added - a.added), () => { if (Date.now() - last > 500) { last = Date.now(); push(); } });
  if (!r.looked && !r.error && !r.stopped) return;
  if (r.found) send('tracks', publicTracks());
  for (const d of devices) await preview(d.serial);
  if (r.error) say(`Lyrics stopped: couldn't reach lrclib.net.${r.found ? ` ${r.found} found so far.` : ''}`, 'warn');
  else say(r.found ? `Found lyrics for ${r.found} of ${r.looked} songs.` : `No lyrics found for ${r.looked} ${r.looked === 1 ? 'song' : 'songs'}.`, 'ok');
  if (r.found && !r.stopped) for (const d of devices) { const c = settings.discs[d.serial]; if (c?.getLyrics && c.auto && c.started && pending[d.serial]?.lyrics) await requestSync(d.serial); }
  for (const d of [...devices]) { const c = settings.discs[d.serial]; if (c?.ejectLater) { delete c.ejectLater; if (c.autoEject) await ejectDisc(d.serial); } }
}

// ---------- converting ----------
// Reads the original, and returns the converted song in memory. Only the card is ever written to.
async function convertSong(e) {
  const t = byId(e.id);
  if (!t) throw new Error('This song is no longer in your library.');
  const mm = await import('music-metadata');
  const pic = await mm.parseFile(t.path, { duration: false }).then(m => mm.selectCover(m.common.picture)?.data, () => null);
  let cover = null;
  if (pic) {
    const b = Buffer.from(pic), m = Covers.measure(b);
    cover = m && b[0] === 0xff && Math.max(m.w, m.h) <= 1000 ? { data: b, w: m.w, h: m.h } : shrinkCover(b);
  }
  const lyrics = await Text.readLyrics(t).catch(() => '');
  return Convert.convert({ src: t.path, size: e.size, kind: e.conv, cover, tags: { title: t.title, artist: t.artist, albumArtist: t.tagArtist || '', album: t.album, track: t.track, disc: t.disc, year: t.year, genre: t.genre, lyrics } });
}

// ---------- covers ----------
function shrinkCover(buf) {
  const img = nativeImage.createFromBuffer(buf);
  if (img.isEmpty()) return null;
  const { width, height } = img.getSize();
  const small = Math.max(width, height) > 1000 ? img.resize(width > height ? { width: 1000, quality: 'best' } : { height: 1000, quality: 'best' }) : img;
  return { data: small.toJPEG(90), w: small.getSize().width, h: small.getSize().height };
}

// Looks through the songs already on the card, then asks before changing any of them.
async function scanCovers(serial) {
  if (job || update.step === 'installing' || !settings.discs[serial]) return;
  job = { serial, progress: { phase: 'Checking covers…' }, abort: new AbortController() };
  push();
  let text, kind = 'ok', last = 0;
  const show = (phase, force) => { job.progress = { phase }; if (force || Date.now() - last > 200) { last = Date.now(); send('progress', { serial, phase }); } };
  const stopped = () => job.abort.signal.aborted;
  try {
    devices = await D.listRemovable();
    const d = deviceOf(serial);
    if (!d) throw new Error('The Disc is not connected.');
    const files = await Covers.songs(d.root), big = [];
    let odd = 0, unread = 0;
    for (let i = 0; i < files.length && !stopped(); i++) {
      show(`Checking covers, ${i.toLocaleString()} of ${files.length.toLocaleString()} songs`);
      try { const c = await Covers.check(files[i]); if (c.some(x => !x.odd)) big.push(files[i]); else if (c.length) odd++; }
      catch (e) { if (!fs.existsSync(d.root)) throw new Error('The Disc was disconnected.'); unread++; }
    }
    const extra = [odd && `${odd} can't be shrunk`, unread && `${unread} couldn't be read`].filter(Boolean).map(s => ` ${s}.`).join('');
    if (stopped()) text = 'Cover check stopped.';
    else if (!big.length) text = `Checked ${files.length.toLocaleString()} songs. No covers to shrink.${extra}`;
    else {
      const { response } = await askUser({
        type: 'question', buttons: ['Cancel', 'Shrink covers'], defaultId: 1, cancelId: 0,
        message: `${big.length.toLocaleString()} songs on the Disc have covers that are too big`,
        detail: 'Shrink them on the Disc? Your library on this computer is not changed.',
      });
      if (response !== 1) text = 'No covers were changed.';
      else {
        let done = 0, bad = 0;
        for (const f of big) {
          if (stopped()) break;
          show(`Shrinking covers, ${done + bad + 1} of ${big.length}`);
          try { if (await Covers.fix(f, shrinkCover)) done++; else bad++; }
          catch (e) { if (!fs.existsSync(d.root)) throw new Error('The Disc was disconnected.'); bad++; }
        }
        text = `Shrunk the covers in ${done} songs.${bad ? ` ${bad} failed.` : ''}${extra}`;
        if (bad) kind = 'warn';
      }
    }
  } catch (e) { text = e.message; kind = 'warn'; }
  finally { job = null; }
  say(text, kind);
  await preview(serial);
  if (again) { again = false; const c = settings.discs[serial]; if (c?.auto && c.started) requestSync(serial); }
}

async function refreshSpace() {
  for (const d of devices) try { const s = await fs.promises.statfs(d.root); d.free = s.bavail * s.bsize; d.cluster = s.bsize; } catch {}
}

async function ejectDisc(serial) {
  const d = deviceOf(serial);
  if (!d || job) return;
  try { await D.eject(d); await pollDevices(true); say('Safe to unplug.', 'ok'); }
  catch (e) { say(e.message, 'warn'); }
}

// ---------- library ----------
library.on('progress', p => { scan = p; send('state', state()); });
library.on('partial', () => send('tracks', publicTracks()));
library.on('changed', async () => {
  tidyMemory();
  if (library.ready && tidy.settle([...library.tracks.values()])) saveTidy();
  send('tracks', publicTracks()); push();
  if (job) { again = true; return; }
  for (const d of devices) {
    const cfg = settings.discs[d.serial];
    if (!cfg) continue;
    await preview(d.serial);
    const p = pending[d.serial];
    if (cfg.auto && cfg.started && p && p.add + p.other + p.move + p.remove) await requestSync(d.serial);
  }
  findLyrics();
});
const startScan = () => { scan = { done: 0, total: 0 }; push(); return library.scanAll(); };

// ---------- media ----------
const byId = id => { for (const t of library.tracks.values()) if (t.id === id) return t; };
const MIME = { '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.opus': 'audio/ogg' };

function serveAudio(t, req) {
  const size = fs.statSync(t.path).size;
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') || '');
  const start = m && m[1] ? +m[1] : 0, end = m && m[2] ? Math.min(+m[2], size - 1) : size - 1;
  if (start >= size) return new Response(null, { status: 416 });
  const stream = fs.createReadStream(t.path, { start, end });
  return new Response(Readable.toWeb(stream), {
    status: m ? 206 : 200,
    headers: { 'Content-Type': MIME[path.extname(t.path).toLowerCase()] || 'application/octet-stream', 'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes', ...(m && { 'Content-Range': `bytes ${start}-${end}/${size}` }) },
  });
}

const ART = path.join(DATA, 'art');
fs.mkdirSync(ART, { recursive: true });
let artBusy = 0; const artWait = [];
async function artFor(t) {
  const file = path.join(ART, crypto.createHash('sha1').update(S.albumKey(t) + t.mtime).digest('hex') + '.jpg');
  if (fs.existsSync(file)) return fs.promises.readFile(file);
  if (artBusy >= 4) await new Promise(r => artWait.push(r));
  artBusy++;
  try {
    let raw;
    const side = t.side.find(s => COVER.test(path.basename(s.path)));
    if (side) raw = await fs.promises.readFile(side.path);
    else {
      const mm = await import('music-metadata');
      const { common } = await mm.parseFile(t.path, { duration: false });
      raw = mm.selectCover(common.picture)?.data;
    }
    let out = Buffer.alloc(0);
    if (raw) {
      const img = nativeImage.createFromBuffer(Buffer.from(raw));
      if (!img.isEmpty()) {
        const { width, height } = img.getSize();
        out = (Math.min(width, height) > 400 ? img.resize(width < height ? { width: 400, quality: 'good' } : { height: 400, quality: 'good' }) : img).toJPEG(86);
      }
    }
    await fs.promises.writeFile(file, out); // empty file = "no cover", so we don't look again
    return out;
  } finally { artBusy--; artWait.shift()?.(); }
}

async function serve(req) {
  const u = new URL(req.url), t = byId(u.pathname.slice(1));
  if (!t) return new Response(null, { status: 404 });
  try {
    if (u.hostname === 'audio') return serveAudio(t, req);
    const b = await artFor(t);
    return b.length ? new Response(b, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=86400', 'Access-Control-Allow-Origin': '*' } }) : new Response(null, { status: 404 });
  } catch { return new Response(null, { status: 404 }); }
}

// ---------- commands from the window ----------
const strings = a => Array.isArray(a) ? [...new Set(a.filter(x => typeof x === 'string'))] : [];
const on = (name, fn) => ipcMain.handle(name, (_, ...a) => fn(...a));
on('state', state);
on('tracks', publicTracks);
on('rescan', () => { startScan(); });
on('addFolder', async () => {
  const r = await dialog.showOpenDialog(showWin(), { title: 'Choose your music folder', properties: ['openDirectory'] });
  if (r.canceled) return;
  const f = path.resolve(r.filePaths[0]);
  const nested = settings.folders.some(o => (f + path.sep).toLowerCase().startsWith((o + path.sep).toLowerCase()) || (o + path.sep).toLowerCase().startsWith((f + path.sep).toLowerCase()));
  if (nested) return say('That folder is already covered.', 'warn');
  settings.folders.push(f); guardLibrary(); saveSettings(); library.setFolders(settings.folders); startScan();
});
on('removeFolder', f => { settings.folders = settings.folders.filter(x => x !== f); guardLibrary(); saveSettings(); library.setFolders(settings.folders); startScan(); });
on('setupDisc', async serial => {
  const d = deviceOf(serial);
  if (!d || settings.discs[serial]) return;
  const all = [...library.tracks.values()], total = all.reduce((n, t) => n + t.size, 0);
  settings.discs[serial] = {
    name: 'Snowsky Disc', base: await S.detectBase(d.root, all), mode: total < d.size - 2e9 ? 'all' : 'selected',
    artists: [], albums: [], tracks: [], playlists: [], autoNew: true, autoNewSince: Date.now(),
    lyrics: true, covers: true, getLyrics: false, syncedOnly: false, lists: true, fromDisc: true, spare: 0, skip: [],
    auto: true, remove: true, autoEject: false, started: false,
  };
  saveSettings(); push(); await preview(serial);
});
let previewTimer;
on('updateDisc', (serial, patch) => {
  const cfg = settings.discs[serial];
  if (!cfg) return;
  if ('spare' in patch) cfg.spare = Math.max(0, Math.min(500, Math.round(+patch.spare) || 0));
  for (const k of ['artists', 'albums', 'tracks', 'playlists', 'skip']) if (k in patch) cfg[k] = strings(patch[k]);
  for (const k of ['autoNew', 'getLyrics', 'syncedOnly', 'lists', 'fromDisc', 'lyrics', 'covers', 'auto', 'remove', 'autoEject']) if (k in patch) cfg[k] = !!patch[k];
  if (patch.mode === 'all' || patch.mode === 'selected') cfg.mode = patch.mode;
  if (typeof patch.name === 'string') cfg.name = patch.name.trim().slice(0, 40) || 'Snowsky Disc';
  if (patch.autoNew) cfg.autoNewSince = Date.now();
  saveSettings(); push();
  clearTimeout(previewTimer); previewTimer = setTimeout(() => preview(serial), 500);
  if (patch.getLyrics) findLyrics(); else if (patch.getLyrics === false) lyrics.stop = true;
});
on('forgetDisc', serial => { if (job) return; delete settings.discs[serial]; delete manifests[serial]; delete pending[serial]; fs.rmSync(manifestFile(serial), { force: true }); saveSettings(); push(); });
on('sync', serial => { requestSync(serial, { manual: true }); });
on('scanCovers', scanCovers);
on('stop', () => job?.abort.abort());
on('stopLyrics', () => { lyrics.stop = true; });
on('eject', ejectDisc);
const cleanLists = list => (Array.isArray(list) ? list : []).filter(p => p && typeof p === 'object').map(p => ({ id: String(p.id), name: String(p.name).slice(0, 80), tracks: Array.isArray(p.tracks) ? p.tracks.map(String) : [], ...(p.rule && { rule: Smart.clean(p.rule) }) }));
on('savePlaylists', list => {
  playlists = cleanLists(list);
  writeJson(path.join(DATA, 'playlists.json'), playlists); push();
  listsChanged();
});
function listsChanged(ms = 4000) {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(async () => { for (const d of devices) { await preview(d.serial); const c = settings.discs[d.serial], p = pending[d.serial]; if (c?.auto && c.started && p && p.add + p.other + p.remove) requestSync(d.serial); } }, ms);
}
const saveTidy = () => writeJson(TIDY, tidy.songs);
on('tidy', () => ({ names: tidy.items([...library.tracks.values()]), dups: tidy.dups() }));
on('tidyDups', async (groups, all) => {
  if (!Array.isArray(groups)) return false;
  groups = groups.filter(Array.isArray); const n = groups.reduce((a, [kept, ids]) => a + (kept && Array.isArray(ids) ? ids.length - 1 : 0), 0);
  if (all && n) {
    const { response } = await askUser({ type: 'question', buttons: ['Cancel', 'Leave out'], defaultId: 1, cancelId: 0, message: `Leave ${n.toLocaleString()} duplicate ${n === 1 ? 'song' : 'songs'} off the Disc?`, detail: 'One copy of each stays. Your library on this computer is not changed.' });
    if (response !== 1) return false;
  }
  tidy.setDups([...library.tracks.values()], groups); saveTidy(); listsChanged(10000); return true;
});
on('tidyLyrics', async ids => {
  const want = new Set(strings(ids)); if (lyrics.progress || !want.size) return;
  let last = 0;
  const r = await lyrics.run([...library.tracks.values()].filter(t => want.has(t.id)), () => { if (Date.now() - last > 500) { last = Date.now(); push(); } }, { pick: true, again: want.size === 1 });
  send('tracks', publicTracks()); push();
  if (r.error) say(`Lyrics stopped: couldn't reach lrclib.net.${r.found ? ` ${r.found} found so far.` : ''}`, 'warn');
  else if (r.looked) say(r.found ? `Found lyrics for ${r.found} of ${r.looked} ${r.looked === 1 ? 'song' : 'songs'}.` : `No lyrics found for ${r.looked} ${r.looked === 1 ? 'song' : 'songs'}.`, 'ok');
  if (r.found) listsChanged(1000);
});
on('tidySet', async (picks, change) => {
  if (!Array.isArray(picks)) return false;
  if (change && !settings.tidyOk) { // said once, before the first change
    const { response } = await askUser({ type: 'question', buttons: ['Cancel', 'Change tags'], defaultId: 1, cancelId: 0, message: 'Change artist tags on your Disc?', detail: 'The new names are saved in the copies on your Disc at the next sync. Songs on this computer are not changed. Choose Keep to go back.' });
    if (response !== 1) return false;
    settings.tidyOk = true; saveSettings();
  }
  tidy.set([...library.tracks.values()], picks.filter(Array.isArray), !!change); saveTidy();
  listsChanged(10000); // a little longer, so a run of picks syncs once
  return true;
});
const setOption = (k, v) => {
  if (k === 'theme' && ['system', 'light', 'dark'].includes(v)) { settings.theme = v; nativeTheme.themeSource = v; }
  if (k === 'color' && (v === 'cover' || Number.isFinite(v))) settings.color = v;
  if (k === 'firmware' && Firmware.get(v)) settings.firmware = v;
  if (k === 'convert' && ['flac', 'mp3', 'ask', 'no'].includes(v)) settings.convert = v;
  if (k === 'body' && ['black', 'blue', 'pink', 'white'].includes(v)) settings.body = v;
  if (k === 'setup') settings.setup = !!v;
  if (k === 'notify' && ['all', 'problems', 'off'].includes(v)) settings.notify = v;
  if (k === 'firmware' || k === 'convert') { clearTimeout(previewTimer); previewTimer = setTimeout(async () => { for (const d of devices) await preview(d.serial); }, 200); }
  if (k === 'updates') { settings.updates = !!v; if (v) checkUpdate(); }
  if (k === 'tray') settings.tray = !!v;
  if (k === 'login') { settings.login = !!v; openAtLogin(!!v); }
  saveSettings(); push();
};
on('setOption', setOption);
on('choose', (ids, v) => {
  if (!['flac', 'mp3', 'copy', 'skip'].includes(v)) return;
  for (const id of strings(ids)) settings.choices[id] = v;
  saveSettings(); for (const d of devices) preview(d.serial); listsChanged();
});
on('reveal', id => { const t = byId(id); if (t) shell.showItemInFolder(t.path); });

on('stats', () => stats);
let statsTimer;
const saveStats = () => { clearTimeout(statsTimer); statsTimer = setTimeout(() => writeJson(STATS, stats), 800); };
on('favorite', (keys, yes) => {
  for (const k of strings(keys)) { const s = stats[k] ||= {}; if (yes) s.fav ||= Date.now(); else delete s.fav; }
  saveStats(); listsChanged();
});
on('played', k => { if (typeof k !== 'string') return; const s = stats[k] ||= {}; s.plays = (s.plays || 0) + 1; s.last = Date.now(); saveStats(); });
on('lyrics', async id => { const t = byId(id); try { const own = t ? await Text.readLyrics(t) : '', l = t && !own && lyrics.find(t); return l ? await fs.promises.readFile(l.path, 'utf8') : own; } catch { return ''; } });
const KEPT = ['theme', 'color', 'firmware', 'convert', 'body', 'notify', 'tray', 'updates'];
on('backup', async () => {
  const r = await dialog.showSaveDialog(showWin(), { title: 'Save backup', defaultPath: path.join(app.getPath('documents'), `DiscSync backup ${new Date().toLocaleDateString('sv')}.json`), filters: [{ name: 'DiscSync backup', extensions: ['json'] }] });
  if (r.canceled) return;
  try { writeText(r.filePath, JSON.stringify({ app: 'DiscSync', version: 1, playlists, stats, choices: settings.choices, tidy: tidy.songs, settings: Object.fromEntries(KEPT.map(k => [k, settings[k]])) })); say('Backup saved.', 'ok'); }
  catch (e) { say(e.code === 'ELIBRARY' ? "Pick a place outside your music folder. DiscSync doesn't write there." : e.message, 'warn'); }
});
const writeText = (f, s) => fs.writeFileSync(f, s);
on('restore', async () => {
  const r = await dialog.showOpenDialog(showWin(), { title: 'Open backup', properties: ['openFile'], filters: [{ name: 'DiscSync backup', extensions: ['json'] }] });
  if (r.canceled) return;
  let b; try { b = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')); } catch {}
  if (b?.app !== 'DiscSync' || !Array.isArray(b.playlists)) return say("That isn't a DiscSync backup.", 'warn');
  const lists = cleanLists(b.playlists);
  const { response } = await askUser({ type: 'question', buttons: ['Cancel', 'Restore'], defaultId: 1, cancelId: 0, message: 'Restore this backup?', detail: `It replaces your ${playlists.length} playlists, favorites, play counts and settings with the ones in the backup (${lists.length} playlists).` });
  if (response !== 1) return;
  playlists = lists; writeJson(path.join(DATA, 'playlists.json'), playlists);
  for (const k of Object.keys(stats)) delete stats[k];
  for (const [k, s] of Object.entries(b.stats || {})) if (s && typeof s === 'object') stats[k] = Object.fromEntries(['plays', 'last', 'fav'].filter(x => Number.isFinite(s[x])).map(x => [x, s[x]]));
  writeJson(STATS, stats);
  for (const k of KEPT) if (b.settings && k in b.settings) setOption(k, b.settings[k]);
  for (const [id, v] of Object.entries(b.choices || {})) if (['flac', 'mp3', 'copy', 'skip'].includes(v)) settings.choices[id] = v;
  if (b.tidy) { tidy.songs = Tidy.clean(b.tidy); saveTidy(); }
  saveSettings(); send('stats', stats); push(); listsChanged(); say('Backup restored.', 'ok');
});
on('importPlaylist', async () => {
  const r = await dialog.showOpenDialog(showWin(), { title: 'Import playlists', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Playlists', extensions: ['m3u', 'm3u8'] }] });
  if (r.canceled) return;
  let songs = 0, missing = 0;
  for (const f of r.filePaths) {
    const m = Text.matchM3u(Text.decode(fs.readFileSync(f)), [...library.tracks.values()]);
    songs += m.ids.length; missing += m.missing;
    if (m.ids.length) playlists.push({ id: crypto.randomUUID(), name: Text.nameOf(f).slice(0, 80), tracks: m.ids });
  }
  writeJson(path.join(DATA, 'playlists.json'), playlists); listsChanged();
  say(`${songs} songs imported.${missing ? ` ${missing} aren't in your library.` : ''}`, missing ? 'warn' : 'ok');
});

// ---------- updates ----------
// step: '' (nothing new), checking, ready (an update is waiting), downloading, waiting (for a sync), installing
const KIND = Update.kindOf({ packaged: app.isPackaged }), UPDATES = path.join(DATA, 'update'), fetchUrl = (u, o) => net.fetch(u, o);
let update = { step: '', self: !!KIND }, found = null, stopUpdate = null;
const setUpdate = o => { update = { ...update, ...o }; push(); };
async function checkUpdate(manual) {
  if (!['', 'ready'].includes(update.step) || (!manual && !settings.updates)) return;
  const was = update.step; setUpdate({ step: 'checking', error: '' });
  try {
    found = await Update.look(fetchUrl, app.getVersion(), KIND, process.env.DISCSYNC_UPDATES);
    setUpdate({ step: found ? 'ready' : '', next: found?.version, checked: Date.now(), self: !!(KIND && (!found || found.file)) });
  } catch { setUpdate({ step: was, error: manual ? "Couldn't check for updates. Check your internet connection." : '' }); }
}
async function installUpdate() {
  if (update.step !== 'ready' || !found) return;
  if (!KIND || !found.file) return shell.openExternal(Update.PAGE);
  stopUpdate = new AbortController(); setUpdate({ step: 'downloading', done: 0, error: '' });
  try {
    let last = 0;
    const file = await Update.download(fetchUrl, found.file, UPDATES, { signal: stopUpdate.signal, progress: p => { if (Date.now() - last > 250) { last = Date.now(); setUpdate({ done: p }); } } });
    while (job) { if (update.step !== 'waiting') setUpdate({ step: 'waiting' }); await new Promise(r => setTimeout(r, 500)); stopUpdate.signal.throwIfAborted(); }
    setUpdate({ step: 'installing' });
    await Update.install(KIND, file);
    quitting = true; if (Object.keys(stats).length) writeJson(STATS, stats); saveSettings(); app.exit(0);
  } catch (e) {
    const stopped = stopUpdate.signal.aborted || e.cancelled;
    fs.rmSync(UPDATES, { recursive: true, force: true });
    setUpdate({ step: 'ready', error: stopped ? '' : e.damaged ? 'The download was damaged. Try again.' : "The update didn't finish. Try again, or download it from GitHub." });
    if (again) { again = false; for (const d of devices) { const c = settings.discs[d.serial]; if (c?.auto && c.started) requestSync(d.serial); } }
  }
}
on('checkUpdate', () => checkUpdate(true));
on('installUpdate', () => { installUpdate(); });
on('stopUpdate', () => stopUpdate?.abort());
on('releaseNotes', () => shell.openExternal(Update.PAGE));
// Tidies up after an update, and notices when the app has moved so opening at sign-in keeps working.
function settleUpdate() {
  try { fs.rmSync(UPDATES, { recursive: true, force: true }); } catch {}
  const now = app.getVersion(); if (!app.isPackaged) return;
  if (settings.version && Update.newer(now, settings.version)) say(`Updated to DiscSync ${now}.`, 'ok');
  if (settings.login && settings.exe && settings.exe !== SELF) openAtLogin(true);
  if (settings.version !== now || settings.exe !== SELF) { settings.version = now; settings.exe = SELF; saveSettings(); }
}

// ---------- window ----------
const overlay = () => ({ color: '#00000000', symbolColor: nativeTheme.shouldUseDarkColors ? '#e8e8ea' : '#3a3a3c', height: 52 });
function createWindow(show) {
  soundOn = false; app.dock?.show();
  win = new BrowserWindow({
    width: 1320, height: 860, minWidth: 1040, minHeight: 640, show: false, title: 'DiscSync', icon: path.join(__dirname, 'ui/icon.png'),
    titleBarStyle: 'hidden', ...(MAC ? { trafficLightPosition: { x: 18, y: 16 } } : { titleBarOverlay: overlay() }), backgroundColor: nativeTheme.shouldUseDarkColors ? '#1b2026' : '#f2f5f8',
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.loadFile(path.join(__dirname, 'ui/index.html'));
  if (show) win.once('ready-to-show', () => win.show());
  // Closing the window unloads it, so only the small background part stays. While music plays it is hidden instead.
  win.on('close', e => { if (!quitting && settings.tray && soundOn) { e.preventDefault(); win.hide(); } });
  const w = win;
  win.on('closed', () => { if (win === w) win = null; app.dock?.hide(); tidyMemory(); lightLater(); if (!quitting && !settings.tray) app.quit(); }); // the hidden converter window must not keep the app open
  win.webContents.on('did-finish-load', tidyMemory);
  // Windows keeps showing an app's first icon, so name the icon file outright.
  if (WIN && app.isPackaged) win.setAppDetails({ appId: APP_ID, appIconPath: ICON, appIconIndex: 0, relaunchCommand: `"${process.execPath}"`, relaunchDisplayName: 'DiscSync' });
}
const APP_ID = 'DiscSync.App', ICON = path.join(process.resourcesPath || '', 'icon.ico');
let soundOn = false, quietT;
on('sound', yes => { soundOn = !!yes; clearTimeout(quietT); if (!soundOn) quietT = setTimeout(() => { if (win && !win.isVisible() && !soundOn) win.destroy(); }, 30000); });
// The file to start again. An AppImage runs from a temporary folder that goes away when the app closes.
const SELF = process.env.APPIMAGE || process.execPath;
// Restarting is the only way to hand graphics memory back. Never during a sync, a scan or a lyrics search.
const busy = () => !!(job || ['downloading', 'waiting', 'installing'].includes(update.step) || scan || library.scanning || lyrics.progress);
function restart(args) { quitting = true; writeJson(STATS, stats); saveSettings(); app.relaunch({ args, execPath: SELF }); app.exit(0); }
let lightT;
function lightLater() {
  clearTimeout(lightT); if (light || !app.isPackaged || quitting || !settings.tray) return;
  lightT = setTimeout(() => { if (win) return; if (busy()) lightLater(); else restart(['--hidden']); }, +process.env.DISCSYNC_LIGHT_MS || 45000);
}
function showWin() {
  if (!win && light && app.isPackaged && !busy()) { restart([]); return null; }
  if (!win) { createWindow(true); return win; }
  win.show(); if (win.isMinimized()) win.restore(); win.focus(); return win;
}
const askUser = o => dialog.showMessageBox(showWin(), o);
// The Start menu entry, which Windows also needs for notifications.
function startMenu() {
  if (!WIN || !app.isPackaged || process.env.DISCSYNC_DATA) return;
  const f = path.join(app.getPath('appData'), 'Microsoft/Windows/Start Menu/Programs/DiscSync.lnk'), want = { target: process.execPath, icon: ICON, iconIndex: 0, appUserModelId: APP_ID, description: 'DiscSync' };
  try { const l = shell.readShortcutLink(f); if (l.target === want.target && l.icon === want.icon && l.appUserModelId === APP_ID) return; } catch {}
  try { shell.writeShortcutLink(f, fs.existsSync(f) ? 'replace' : 'create', want); } catch {}
}
function openAtLogin(on) {
  if (!app.isPackaged) return;
  if (WIN || MAC) return app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] });
  const dir = path.join(app.getPath('appData'), 'autostart'), f = path.join(dir, 'discsync.desktop');
  if (!on) return fs.rmSync(f, { force: true });
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f, `[Desktop Entry]\nType=Application\nName=DiscSync\nExec="${SELF}" --hidden\nIcon=discsync\n`);
}
function trayMenu() {
  if (!tray) return;
  const ready = devices.filter(d => settings.discs[d.serial]);
  tray.setToolTip(job ? 'DiscSync: syncing' : 'DiscSync');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open DiscSync', click: showWin },
    { label: job ? 'Syncing…' : 'Sync now', enabled: !job && ready.length > 0, click: () => requestSync(ready[0].serial, { manual: true }) },
    { label: 'Eject Disc', enabled: !job && ready.length > 0, click: () => ejectDisc(ready[0].serial) },
    ...(update.next ? [{ label: `Update to ${update.next}`, enabled: update.step === 'ready', click: () => { installUpdate(); showWin(); } }] : []),
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]));
}

app.on('second-instance', () => showWin()); app.on('activate', () => { if (app.isReady()) showWin(); });
app.on('before-quit', e => {
  if (job && !quitting) { // let the current file finish cleaning up first
    e.preventDefault(); job.abort.abort();
    const t = setInterval(() => { if (!job) { clearInterval(t); app.quit(); } }, 200);
    return;
  }
  quitting = true;
  if (Object.keys(stats).length) writeJson(STATS, stats);
});
app.on('window-all-closed', () => { if (!settings.tray) app.quit(); });
app.whenReady().then(() => {
  nativeTheme.themeSource = settings.theme;
  if (WIN) app.setAppUserModelId(APP_ID); startMenu();
  Menu.setApplicationMenu(MAC ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null); // macOS needs one for copy, paste and quit
  protocol.handle('media', serve);
  const quiet = settings.tray && (light || (MAC && app.getLoginItemSettings().wasOpenedAtLogin));
  if (quiet) app.dock?.hide(); else createWindow(true);
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'ui/tray.png')).resize({ width: MAC ? 18 : WIN ? 16 : 22, quality: 'best' }));
  if (!MAC) tray.on('click', showWin); // on macOS a click opens the menu
  trayMenu();
  if (!MAC) nativeTheme.on('updated', () => win?.setTitleBarOverlay(overlay()));
  library.setFolders(settings.folders);
  if (settings.folders.length) startScan();
  pollDevices(true); setInterval(() => pollDevices(), 3000);
  settleUpdate(); setTimeout(checkUpdate, 8000); setInterval(checkUpdate, 12 * 3600e3);
});
