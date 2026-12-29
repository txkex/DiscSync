// Finds missing lyrics on LRCLIB (free, no account) and keeps them in this app's own folder.
// They reach the Disc like any other file. The music folder is never written to.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { readJson, writeJson } = require('./store');

const HOST = 'https://lrclib.net/api/';
const AGAIN = 30 * 864e5; // look again after a month if nothing was found
const lead = s => s.split(/\s*(?:;|,|\/| feat\.? | ft\.? | & )\s*/i)[0].trim() || s;
const first = s => s.split(/\s*;\s*/)[0].trim() || s;
const plain = s => s.replace(/\s*[([](?:feat|ft|with)\b[^)\]]*[)\]]/ig, '').replace(/\s+-\s+(?:\d{4}\s+)?(?:digital\s+)?remaster(?:ed)?(?:\s+\d{4})?\s*$/i, '').replace(/\s*[([](?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?[)\]]/ig, '').trim() || s;
const same = s => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const lacks = t => !t.words && !t.side.some(s => /\.(lrc|txt)$/i.test(s.path));

class Lyrics {
  constructor(dir, get) {
    this.dir = dir; this.get = get; this.file = path.join(dir, 'index.json');
    fs.mkdirSync(dir, { recursive: true });
    this.index = readJson(this.file, {}); this.progress = null; this.stop = false;
  }
  key(t) { return crypto.createHash('sha1').update(`${t.artist}|${t.title}|${Math.round(t.duration)}`.toLowerCase()).digest('hex').slice(0, 20); }
  // The saved lyrics for a song, as a file to copy.
  find(t, syncedOnly = false) {
    const x = this.index[this.key(t)];
    return x?.size && lacks(t) && (x.synced || !syncedOnly) ? { path: path.join(this.dir, this.key(t) + '.lrc'), size: x.size, mtime: x.at, synced: x.synced, picked: !!x.pick } : null;
  }
  due(t, now = Date.now()) { const x = this.index[this.key(t)]; return lacks(t) && (!x || (!x.size && now - x.at > AGAIN)); }

  missed(t) { const x = this.index[this.key(t)]; return !!x && !x.size && lacks(t); }

  async ask(what, q) {
    const u = new URL(HOST + what); for (const [k, v] of Object.entries(q)) if (v) u.searchParams.set(k, v);
    const r = await this.get(u.href, { headers: { 'User-Agent': 'DiscSync' }, signal: AbortSignal.timeout(20000) });
    if (r.status === 404) return null;
    if (!r.ok) throw Object.assign(new Error(`LRCLIB answered ${r.status}`), { busy: r.status === 429 });
    return r.json();
  }
  async lookUp(t) {
    const artist = first(t.artist), title = plain(t.title), long = Math.round(t.duration);
    const has = x => x && (x.syncedLyrics || x.plainLyrics);
    if (long) { const x = await this.ask('get', { artist_name: artist, track_name: title, album_name: t.album, duration: long }); if (has(x) || x?.instrumental) return x; }
    // Only accept the same title, the same artist and nearly the same length: wrong lyrics are worse than none.
    const list = (await this.ask('search', { track_name: title, artist_name: artist })) || [];
    return list.filter(x => has(x) && same(plain(x.trackName)) === same(title) && same(lead(x.artistName)) === same(artist) && long && Math.abs(x.duration - long) <= 3)
      .sort((a, b) => !!b.syncedLyrics - !!a.syncedLyrics || Math.abs(a.duration - long) - Math.abs(b.duration - long))[0] || null;
  }
  async one(t) {
    const x = await this.lookUp(t), text = (x?.syncedLyrics || x?.plainLyrics || '').trim(), k = this.key(t);
    const b = Buffer.from(text && text + '\n');
    if (b.length) await fs.promises.writeFile(path.join(this.dir, k + '.lrc'), b);
    this.index[k] = { at: Date.now(), size: b.length, synced: !!x?.syncedLyrics, ...((this.pick || this.index[k]?.pick) && { pick: true }) };
    return b.length > 0;
  }
  // Looks up a list of songs, a few at a time. Gives up quietly when offline and carries on next time.
  // pick: asked for on the Tidy page, so they go on the Disc even if it isn't set to get lyrics. again: also retry misses.
  async run(songs, tell = () => {}, { pick = false, again = false } = {}) {
    if (this.progress) return { found: 0, looked: 0 };
    this.pick = pick; if (pick) for (const t of songs) { const x = this.index[this.key(t)]; if (x?.size) x.pick = true; }
    const seen = new Set(), list = songs.filter(t => { const k = this.key(t); return (this.due(t) || (again && this.missed(t))) && !seen.has(k) && seen.add(k); });
    if (!list.length) return { found: 0, looked: 0 };
    let i = 0, bad = 0, found = 0, looked = 0, saved = Date.now(), error = null; this.stop = false;
    const p = this.progress = { done: 0, total: list.length, found: 0 }; tell();
    try {
      await Promise.all([1, 2, 3].map(async () => {
        while (i < list.length && !this.stop && bad < 6) {
          const t = list[i++];
          try { if (await this.one(t)) p.found = ++found; looked++; bad = 0; }
          catch (e) { error = e.message; bad += 1; await new Promise(r => setTimeout(r, e.busy ? 10000 : 1000)); }
          p.done++; tell();
          if (Date.now() - saved > 10000) { saved = Date.now(); this.save(); }
        }
      }));
    } finally { this.progress = null; this.save(); }
    return { found, looked, stopped: this.stop, error: bad >= 6 ? error : null };
  }
  save() { writeJson(this.file, this.index); }
}
module.exports = { Lyrics, lacks, plain, lead };
