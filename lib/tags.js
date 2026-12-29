// Reads artist names exactly as they are saved in FLAC and MP3 files, and builds a new start for a copy with other names in it.
// Nothing here writes to a file: `edit` hands back bytes for the copy on the Disc.
const fsp = require('fs').promises;

const VORBIS = { artist: ['ARTIST'], albumartist: ['ALBUMARTIST', 'ALBUM ARTIST', 'ALBUM_ARTIST', 'ALBUMARTISTS'] }; // the main name, then spellings other apps use
const FRAMES = { artist: 'TPE1', albumartist: 'TPE2' };
const MAX_TAG = 64 << 20;
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const real = l => l.filter(v => v.trim());

async function read(fh, pos, len) {
  const b = Buffer.alloc(len), { bytesRead } = await fh.read(b, 0, len, pos);
  if (bytesRead < len) throw new Error('Damaged tags');
  return b;
}
const syncsafe = b => (b[0] << 21) | (b[1] << 14) | (b[2] << 7) | b[3];
const id3Length = h => h.toString('latin1', 0, 3) === 'ID3' ? 10 + syncsafe(h.subarray(6)) + (h[5] & 16 ? 10 : 0) : 0;

// ---------- FLAC ----------
// all: also load pictures and the other blocks. Otherwise only the tags.
async function flacBlocks(fh, start, all) {
  const blocks = [];
  for (let pos = start + 4; ;) {
    const h = await read(fh, pos, 4), len = h.readUIntBE(1, 3), kind = h[0] & 127;
    if (kind === 127 || blocks.length > 2000) throw new Error('Damaged tags');
    blocks.push({ kind, data: all || kind === 4 ? await read(fh, pos + 4, len) : null });
    pos += 4 + len;
    if (h[0] & 128) return { blocks, end: pos };
  }
}
function comments(d) {
  let p = 0;
  const num = () => { p += 4; return d.readUInt32LE(p - 4); }, chunk = () => { const n = num(); if (p + n > d.length) throw new Error('Damaged tags'); p += n; return d.subarray(p - n, p); };
  const vendor = chunk(), items = [];
  for (let n = num(); n > 0; n--) items.push(chunk()); // kept as bytes, so anything unusual goes back exactly as it was
  return { vendor, items };
}
const nameOf = i => { const e = i.indexOf(61); return (e < 0 ? i : i.subarray(0, e)).toString().toUpperCase(); };
const valuesOf = (c, k) => real(c.items.filter(i => nameOf(i) === k && i.includes(61)).map(i => i.subarray(i.indexOf(61) + 1).toString()));
const flacNames = c => Object.fromEntries(Object.entries(VORBIS).map(([f, keys]) => [f, keys.map(k => valuesOf(c, k)).find(v => v.length) || []]));
function setComments(c, names) {
  for (const [f, vals] of Object.entries(names)) VORBIS[f].forEach((k, n) => {
    const at = c.items.findIndex(i => nameOf(i) === k);
    if (n && at < 0) return; // other spellings only change if the song already has them
    const rest = c.items.filter(i => nameOf(i) !== k);
    rest.splice(at < 0 ? rest.length : at, 0, ...vals.map(v => Buffer.from(`${k}=${v}`)));
    c.items = rest;
  });
}
function packComments(c) {
  const num = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  return Buffer.concat([num(c.vendor.length), c.vendor, num(c.items.length), ...c.items.flatMap(i => [num(i.length), i])]);
}

// ---------- MP3 ----------
// Tags with rare features (unsynchronised, extended, version 2.2) are left alone.
function frames(tag) {
  const v = tag[3];
  if (![3, 4].includes(v) || tag[5]) return null;
  const walk = len => {
    const out = [];
    let p = 10;
    while (p + 10 <= tag.length && tag[p]) {
      const id = tag.toString('latin1', p, p + 4), n = len(tag.subarray(p + 4, p + 8));
      if (!/^[A-Z0-9]{4}$/.test(id) || n < 1 || p + 10 + n > tag.length) return null;
      out.push({ id, all: tag.subarray(p, p + 10 + n), odd: tag[p + 9] !== 0 });
      p += 10 + n;
    }
    return { v, out, rest: tag.subarray(p) };
  };
  const plain = b => b.readUInt32BE(0);
  return v === 3 ? walk(plain) : walk(b => b.some(x => x & 128) ? -1 : syncsafe(b)) || walk(plain); // some apps write version 2.4 sizes the old way
}
function text(f) {
  const b = f.all.subarray(11), enc = f.all[10];
  let s;
  if (enc === 0) s = b.toString('latin1');
  else if (enc === 3) s = b.toString('utf8');
  else if (enc === 1 || enc === 2) s = new TextDecoder(enc === 2 || (b[0] === 0xfe && b[1] === 0xff) ? 'utf-16be' : 'utf-16le').decode(b);
  else return [];
  return real(s.replace(/\ufeff/g, '').split('\0'));
}
function id3Names(t) {
  const out = {};
  for (const [f, id] of Object.entries(FRAMES)) { const x = t.out.find(y => y.id === id); if (x?.odd) return null; out[f] = x ? text(x) : []; }
  return out;
}
function textFrame(id, vals, v) {
  const s = vals.join('\0'), body = v === 4 ? Buffer.concat([Buffer.from([3]), Buffer.from(s)]) : Buffer.concat([Buffer.from([1, 0xff, 0xfe]), Buffer.from(s, 'utf16le')]);
  const h = Buffer.alloc(10), n = body.length; h.write(id, 'latin1');
  if (v === 4) for (let i = 0; i < 4; i++) h[4 + i] = (n >> (7 * (3 - i))) & 127; else h.writeUInt32BE(n, 4);
  return Buffer.concat([h, body]);
}

// ---------- shared ----------
// Returns { artist: [], albumartist: [] }, or null if this app can't change the names in this file.
async function namesIn(fh) {
  const h = await read(fh, 0, 10), n = id3Length(h);
  if ((await read(fh, n, 4)).toString('latin1') === 'fLaC') {
    const c = (await flacBlocks(fh, n)).blocks.find(b => b.kind === 4);
    return c ? flacNames(comments(c.data)) : { artist: [], albumartist: [] };
  }
  if (!n || n > MAX_TAG) return null;
  const t = frames(await read(fh, 0, n));
  return t && id3Names(t);
}
async function readNames(file) {
  if (!/\.(flac|mp3)$/i.test(file)) return null;
  const fh = await fsp.open(file, 'r');
  try { return await namesIn(fh); } finally { await fh.close(); }
}

// Returns { head, skip }: the copy is `head`, then the original from byte `skip` on. Null if it can't be done safely.
async function edit(fh, names) {
  const h = await read(fh, 0, 10), n = id3Length(h);
  let made;
  if ((await read(fh, n, 4)).toString('latin1') === 'fLaC') {
    const { blocks, end } = await flacBlocks(fh, n, true);
    let b = blocks.find(x => x.kind === 4);
    const c = b ? comments(b.data) : { vendor: Buffer.from('DiscSync'), items: [] };
    if (!b) blocks.splice(1, 0, b = { kind: 4 });
    setComments(c, names); b.data = packComments(c);
    if (b.data.length >= 1 << 24) return null;
    if (!check(flacNames(comments(b.data)), names)) return null;
    made = { head: Buffer.concat([await read(fh, 0, n + 4), ...blocks.flatMap((x, i) => { const y = Buffer.alloc(4); y.writeUInt32BE(x.data.length); y[0] = x.kind | (i === blocks.length - 1 ? 128 : 0); return [y, x.data]; })]), skip: end };
  } else {
    if (!n || n > MAX_TAG) return null;
    const t = frames(await read(fh, 0, n));
    if (!t || !id3Names(t)) return null;
    for (const [f, vals] of Object.entries(names)) {
      const id = FRAMES[f], at = t.out.findIndex(x => x.id === id);
      t.out = t.out.filter(x => x.id !== id);
      t.out.splice(at < 0 ? t.out.length : at, 0, { id, all: textFrame(id, vals, t.v) });
    }
    const head = Buffer.concat([h, ...t.out.map(x => x.all), t.rest]), len = head.length - 10;
    if (len >= 1 << 28) return null;
    for (let i = 0; i < 4; i++) head[6 + i] = (len >> (7 * (3 - i))) & 127;
    const back = frames(head);
    if (!back || back.out.length !== t.out.length || !check(id3Names(back), names)) return null;
    made = { head, skip: n };
  }
  return made;
}
const check = (now, want) => !!now && Object.entries(want).every(([f, v]) => same(now[f], v));

// The library keeps names short: `true` when they are just the artist and album artist it already shows.
const pack = (n, t) => n && (same(n.artist, [t.artist]) && same(n.albumartist, t.tagArtist ? [t.tagArtist] : []) ? true : [n.artist, n.albumartist]);
const names = t => t.names === true ? { artist: [t.artist], albumartist: t.tagArtist ? [t.tagArtist] : [] } : t.names ? { artist: t.names[0], albumartist: t.names[1] } : null;

module.exports = { readNames, edit, pack, names };
