const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const { readJson, writeJson } = require('./store');
const Tags = require('./tags');

const AUDIO = new Set(['.mp3', '.flac', '.wav', '.m4a', '.aac', '.ogg', '.opus', '.ape', '.wv', '.aif', '.aiff', '.wma', '.dsf', '.dff']);
const LYRICS = new Set(['.lrc', '.txt']);
const COVER = /^(cover|folder|front)\.(jpe?g|png)$/i;
const QUIET_MS = 4000;
const TAGS = 3; // raise when more tags are read, so cached songs are read again once

const idOf = p => crypto.createHash('sha1').update(p.toLowerCase()).digest('hex').slice(0, 14);
const slash = p => p.split(path.sep).join('/');
const inside = (p, dir) => p === dir || p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep);

async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

let mm;
async function readTags(file) {
  mm ||= await import('music-metadata');
  const { common: c, format: f } = await mm.parseFile(file, { skipCovers: true, duration: false });
  return {
    title: c.title || '', artist: c.artist || '', albumArtist: c.albumArtist || '', album: c.album || '',
    track: c.trackNumber || 0, disc: c.discNumber || 0, year: c.year || 0,
    genre: (c.genres || [])[0] || '', words: !!c.lyrics?.length, duration: f.duration || 0,
    rate: f.sampleRate || 0, bits: f.bitsPerSample || 0,
  };
}

// Used when a file has no tags: "Artist/Album/01 - Title.flac"
function guess(rel) {
  const parts = rel.split('/');
  const base = parts.at(-1).replace(/\.[^.]+$/, '');
  return {
    title: base.replace(/^\d{1,3}\s*[-._]\s*/, ''),
    artist: parts.length > 1 ? parts[0] : 'Unknown Artist',
    album: parts.length > 2 ? parts.at(-2) : 'Unknown Album',
  };
}

const lead = s => s.split(/\s*;\s*/)[0].trim() || s;

// Keep an album together when its songs credit different artists or have no album artist tag.
function groupAlbums(tracks) {
  const groups = new Map();
  for (const t of tracks) {
    const dir = path.dirname(t.path).replace(/[\\/](cd|dis[ck])\s*\d+$/i, '');
    const k = `${dir}|${t.album}`.toLowerCase();
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  }
  for (const g of groups.values()) {
    const n = new Map();
    for (const t of g) { const a = lead(t.tagArtist || t.artist); n.set(a, (n.get(a) || 0) + 1); }
    const [top, hits] = [...n].sort((a, b) => b[1] - a[1])[0];
    const name = hits >= g.length * 0.6 ? top : 'Various Artists';
    for (const t of g) t.albumArtist = name;
  }
}

class Library extends EventEmitter {
  constructor(cacheFile) {
    super();
    this.cacheFile = cacheFile;
    this.folders = [];
    this.tracks = new Map();
    this.watchers = new Map();
    this.dirty = new Map();
    this.retries = new Map();
    this.scanning = null;
    this.ready = false; // true once every folder was fully read this session
    const cached = readJson(cacheFile, { tracks: [] });
    for (const t of cached.tracks) this.tracks.set(t.path, t);
  }

  save() { writeJson(this.cacheFile, { tracks: [...this.tracks.values()] }); }

  setFolders(folders) {
    this.folders = folders.map(f => path.resolve(f));
    for (const p of [...this.tracks.keys()]) if (!this.folders.some(f => inside(p, f))) this.tracks.delete(p);
    for (const [f, w] of this.watchers) if (!this.folders.includes(f)) { w.close(); this.watchers.delete(f); }
    for (const f of this.folders) this.watch(f);
  }

  offline() { return this.folders.filter(f => { try { fs.readdirSync(f); return false; } catch { return true; } }); }

  // Only one scan at a time; later requests wait their turn.
  queue(fn) {
    const run = (this.scanning || Promise.resolve()).then(fn).catch(e => this.emit('error-note', e.message));
    this.scanning = run;
    run.then(() => { if (this.scanning === run) this.scanning = null; });
    return run;
  }

  scanAll() {
    return this.queue(async () => {
      this.ready = false;
      const before = this.signature();
      let ok = true;
      for (const f of this.folders) ok = (await this.scanDir(f, f, true)) && ok;
      this.ready = ok;
      if (this.signature() !== before) this.save();
      this.emit('progress', null);
      this.emit('changed');
    });
  }

  // Returns false if part of the tree could not be read. Unreadable folders keep their old entries,
  // so a drive hiccup never looks like deleted music.
  async scanDir(root, start, recursive) {
    const files = [], failed = [], found = new Set();
    let level = [start];
    while (level.length) {
      const next = [];
      await pool(level, 8, async dir => {
        let ents;
        try { ents = await fsp.readdir(dir, { withFileTypes: true }); }
        catch { failed.push(dir); return; }
        const side = new Map(), covers = [], audio = [];
        for (const e of ents) {
          if (e.name.startsWith('.') || e.name.startsWith('$')) continue;
          const full = path.join(dir, e.name);
          if (e.isDirectory()) { if (recursive) next.push(full); continue; }
          const ext = path.extname(e.name).toLowerCase();
          if (AUDIO.has(ext)) audio.push(full);
          else if (LYRICS.has(ext)) {
            const k = e.name.slice(0, -ext.length).toLowerCase();
            side.set(k, [...(side.get(k) || []), full]);
          } else if (COVER.test(e.name)) covers.push(full);
        }
        for (const p of audio) {
          const k = path.basename(p, path.extname(p)).toLowerCase();
          files.push({ p, side: [...(side.get(k) || []), ...covers] });
        }
      });
      level = next;
    }

    const parse = [];
    const sideStat = new Map();
    const statSide = p => {
      if (!sideStat.has(p)) sideStat.set(p, fsp.stat(p).then(s => ({ path: p, rel: slash(path.relative(root, p)), size: s.size, mtime: Math.round(s.mtimeMs) }), () => null));
      return sideStat.get(p);
    };
    await pool(files, 16, async f => {
      let s;
      try { s = await fsp.stat(f.p); }
      catch (e) { if (e.code !== 'ENOENT') found.add(f.p); return; }
      found.add(f.p);
      if (!s.size) { found.delete(f.p); return; }
      const mtime = Math.round(s.mtimeMs);
      const side = (await Promise.all(f.side.map(statSide))).filter(Boolean);
      const old = this.tracks.get(f.p);
      if (old && !old.unread && old.v === TAGS && old.size === s.size && old.mtime === mtime && old.root === root) { old.side = side; return; }
      parse.push({ path: f.p, root, size: s.size, mtime, side, added: old?.added || Math.round(s.birthtimeMs || s.mtimeMs) });
    });

    let done = 0, last = Date.now(), shown = last, saved = last;
    await pool(parse, 6, async t => {
      t.id = idOf(t.path);
      t.v = TAGS;
      t.rel = slash(path.relative(root, t.path));
      let tags = {};
      try { tags = await readTags(t.path); }
      catch (e) { if (['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) { t.unread = true; this.retry(t.path); } }
      const g = guess(t.rel);
      Object.assign(t, tags, { title: tags.title || g.title, artist: tags.artist || g.artist, album: tags.album || g.album });
      t.tagArtist = tags.albumArtist || '';
      t.albumArtist = lead(t.tagArtist || t.artist);
      const names = await Tags.readNames(t.path).catch(() => null);
      if (names) t.names = Tags.pack(names, t);
      this.tracks.set(t.path, t);
      done++;
      if (Date.now() - last > 1500) {
        last = Date.now();
        this.emit('progress', { done, total: parse.length });
        if (last - shown > 6000) { shown = last; this.emit('partial'); }
        if (last - saved > 20000) { saved = last; this.save(); } // so quitting mid-scan loses little
      }
    });

    for (const p of [...this.tracks.keys()]) {
      if (found.has(p)) continue;
      const scope = recursive ? inside(p, start) : path.dirname(p) === start;
      if (scope && !failed.some(d => inside(p, d))) this.tracks.delete(p);
    }
    groupAlbums(this.tracks.values());
    return failed.length === 0;
  }

  retry(p) {
    const n = (this.retries.get(p) || 0) + 1;
    this.retries.set(p, n);
    if (n <= 10) this.touch(p, 5000 * n);
  }

  touch(p, extra = 0) {
    this.dirty.set(p, Date.now() + QUIET_MS + extra);
    this.timer ||= setInterval(() => this.flush(), 1000);
  }

  watch(root) {
    if (this.watchers.has(root)) return;
    try {
      const w = fs.watch(root, { recursive: true }, (_, name) => {
        if (!name) { this.rescanSoon(); return; }
        const ext = path.extname(name).toLowerCase();
        // Ignore a downloader's temp files; the final rename still triggers this.
        if (ext && /^\.(part|tmp|crdownload|partial|!qb|download)$/.test(ext)) return;
        this.touch(path.join(root, name));
      });
      w.on('error', () => { w.close(); this.watchers.delete(root); this.rescanSoon(); });
      this.watchers.set(root, w);
    } catch {}
  }

  rescanSoon() {
    clearTimeout(this.rescanTimer);
    this.rescanTimer = setTimeout(() => { for (const f of this.folders) this.watch(f); this.scanAll(); }, 5000);
  }

  // Handle paths once they have been quiet for a few seconds, so half-finished downloads are left alone.
  flush() {
    const now = Date.now();
    const due = [...this.dirty].filter(([, at]) => at <= now).map(([p]) => p);
    if (!this.dirty.size) { clearInterval(this.timer); this.timer = null; }
    if (!due.length) return;
    due.forEach(p => this.dirty.delete(p));
    this.queue(async () => {
      const before = this.signature();
      const deep = new Set(), flat = new Set();
      for (const p of due) {
        const root = this.folders.find(f => inside(p, f));
        if (!root) continue;
        let s = null;
        try { s = await fsp.stat(p); } catch {}
        if (s?.isDirectory()) { if (p !== root) deep.add(p); else flat.add(p); }
        else {
          flat.add(path.dirname(p));
          if (!s) for (const q of [...this.tracks.keys()]) if (inside(q, p) && !fs.existsSync(q) && fs.existsSync(root)) this.tracks.delete(q);
        }
      }
      const tops = [...deep].filter(d => ![...deep].some(o => o !== d && inside(d, o)));
      const rootOf = d => this.folders.find(f => inside(d, f));
      for (const d of tops) if (fs.existsSync(d)) await this.scanDir(rootOf(d), d, true);
      for (const d of flat) if (!tops.some(t => inside(d, t)) && fs.existsSync(d)) await this.scanDir(rootOf(d), d, false);
      if (this.signature() !== before) { this.save(); this.emit('changed'); }
      this.emit('progress', null);
    });
  }

  signature() {
    const h = crypto.createHash('sha1');
    for (const t of this.tracks.values()) h.update(`${t.path}|${t.size}|${t.mtime}|${t.side.map(s => s.path + s.size + s.mtime)}\n`);
    return h.digest('hex');
  }

  close() { for (const w of this.watchers.values()) w.close(); this.watchers.clear(); clearInterval(this.timer); clearTimeout(this.rescanTimer); }
}

module.exports = { Library, AUDIO, COVER };
