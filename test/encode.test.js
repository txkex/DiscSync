const { test } = require('node:test');
const assert = require('node:assert');
const E = require('../lib/encode');
const F = require('../lib/firmware');
const S = require('../lib/sync');

// A separate, minimal FLAC reader, so the encoder is checked against the format and not against itself.
function decode(b) {
  let p = 4, info; for (;;) { const t = b[p], n = (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]; if ((t & 127) === 0) info = b.subarray(p + 4); p += 4 + n; if (t & 128) break; }
  let pos = p * 8; const bit = () => (b[pos >> 3] >> (7 - (pos++ & 7))) & 1, u = n => { let v = 0; while (n--) v = v * 2 + bit(); return v; }, s = n => { const v = u(n); return v >= 2 ** (n - 1) ? v - 2 ** n : v; };
  const crc = (from, to, poly, w) => { let c = 0; for (let i = from; i < to; i++) { c ^= b[i] << (w - 8); for (let k = 0; k < 8; k++) c = c & (1 << (w - 1)) ? ((c << 1) ^ poly) & (2 ** w - 1) : (c << 1) & (2 ** w - 1); } return c; };
  const out = [[], []]; let frame = 0;
  while (pos >> 3 < b.length) {
    const from = pos >> 3; assert.equal(u(16), 0xfff8); const bs = u(4); u(4); const mode = u(4); assert.equal(u(4), 8);
    let v = u(8), more = 0; if (v & 128) { while (v & (128 >> more)) more++; v &= 127 >> more; for (let i = 1; i < more; i++) v = v * 64 + (u(8) & 63); } assert.equal(v, frame++);
    const n = bs === 12 ? 4096 : u(16) + 1, h = pos >> 3; assert.equal(u(8), crc(from, h, 7, 8));
    const sub = bps => { const type = u(8) >> 1, x = []; if (type === 0) { const c = s(bps); return Array(n).fill(c); } if (type === 1) { for (let i = 0; i < n; i++) x.push(s(bps)); return x; }
      const o = type & 7; for (let i = 0; i < o; i++) x.push(s(bps)); assert.equal(u(2), 0); const parts = 1 << u(4), z = n / parts;
      for (let q = 0; q < parts; q++) { const k = u(4); assert.notEqual(k, 15); for (let i = q ? q * z : o; i < (q + 1) * z; i++) { let m = 0; while (!bit()) m++; m = m * 2 ** k + u(k); const r = m & 1 ? -(m + 1) / 2 : m / 2, a = x; x.push(r + [0, a[i - 1], 2 * a[i - 1] - a[i - 2], 3 * a[i - 1] - 3 * a[i - 2] + a[i - 3], 4 * a[i - 1] - 6 * a[i - 2] + 4 * a[i - 3] - a[i - 4]][o]); } } return x; };
    const A = sub(mode === 9 ? 17 : 16), B = mode ? sub(mode === 8 || mode === 10 ? 17 : 16) : null; pos = (pos + 7) & ~7; const e = pos >> 3; assert.equal(u(16), crc(from, e, 0x8005, 16));
    for (let i = 0; i < n; i++) { let l = A[i], r = B?.[i]; if (mode === 8) r = l - r; if (mode === 9) l = l + r; if (mode === 10) { const m = l * 2 + (r & 1); l = (m + r) / 2; r = (m - r) / 2; } out[0].push(l); if (B) out[1].push(r); }
  }
  return { out, total: ((info[13] & 15) * 2 ** 32) + ((info[14] << 24) >>> 0) + (info[15] << 16) + (info[16] << 8) + info[17] };
}
const gen = (n, f) => Int16Array.from({ length: n }, (_, i) => f(i)), noise = i => ((i * 1103515245 + 12345) >>> 8) % 65536 - 32768;
const cases = {
  music: [gen(20000, i => 12000 * Math.sin(i / 20) + 3000 * Math.sin(i / 3)), gen(20000, i => 11000 * Math.sin(i / 20 + .2))], silence: [gen(9000, () => 0), gen(9000, () => 0)], noise: [gen(9001, noise), gen(9001, i => noise(i + 7))],
  extremes: [gen(8192, i => i & 1 ? 32767 : -32768), gen(8192, i => i & 1 ? -32768 : 32767)], mono: [gen(12345, i => 900 * Math.sin(i / 9))], tiny: [gen(3, i => i * 9), gen(3, () => 5)], many: [gen(4096 * 2100 + 5, i => (i >> 6) & 63)],
};
for (const [name, ch] of Object.entries(cases)) test(`flac keeps every sample: ${name}`, () => {
  const d = decode(E.flac(ch, 48000)); assert.equal(d.total, ch[0].length);
  ch.forEach((c, k) => { assert.equal(d.out[k].length, c.length); for (let i = 0; i < c.length; i++) if (c[i] !== d.out[k][i]) assert.fail(`channel ${k} sample ${i}`); });
});
test('tags and cover are readable in both formats', async () => {
  const mm = await import('music-metadata'), tags = { title: 'Песня ✓', artist: 'A; B', albumArtist: 'A', album: 'L', track: 3, disc: 2, year: 2020, genre: 'Rock', lyrics: 'one\ntwo' }, cover = { data: Uint8Array.of(255, 216, 255, 1, 2), w: 10, h: 10 };
  const frame = new Uint8Array(1044); frame.set([0xff, 0xfb, 0xe0, 0]);
  for (const [b, mime] of [[E.flac(cases.mono, 44100, tags, cover), 'audio/flac'], [E.join([E.id3(tags, cover), frame, frame, frame]), 'audio/mpeg']]) {
    const { common: c } = await mm.parseBuffer(b, { mimeType: mime }); assert.deepEqual([c.title, c.artist, c.albumArtist, c.album, c.trackNumber, c.discNumber, c.year, c.genres[0]], ['Песня ✓', 'A; B', 'A', 'L', 3, 2, 2020, 'Rock']); assert.deepEqual([...c.picture[0].data], [...cover.data]); assert.ok(c.lyrics.length);
  }
});
test('what happens to each song', () => {
  const f = (ext, o) => F.fate(ext, 'x', o);
  assert.equal(f('opus', { firmware: 'stock', convert: 'flac' }), 'flac'); assert.equal(f('opus', { firmware: 'disco5', convert: 'flac' }), 'copy'); assert.equal(f('OGG', { firmware: 'diskos', convert: 'mp3' }), 'mp3');
  assert.equal(f('opus', { firmware: 'stock', convert: 'no' }), 'copy'); assert.equal(f('opus', { firmware: 'stock', convert: 'ask' }), 'wait'); assert.equal(f('opus', { firmware: 'stock', convert: 'ask', choices: { x: 'mp3' } }), 'mp3');
  assert.equal(f('flac', { firmware: 'diskos', convert: 'mp3' }), 'copy'); assert.equal(f('ape', { firmware: 'diskos', convert: 'flac' }), 'copy'); assert.equal(f('opus', {}), 'copy');
});
test('converted songs: names, choices, moves and changes', async t => {
  const fs = require('fs'), os = require('os'), path = require('path'), root = fs.mkdtempSync(path.join(os.tmpdir(), 'conv-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const T = (id, rel, size = 70000) => ({ id, rel, path: path.join(root, 'none', rel), title: id, artist: 'A', albumArtist: 'A', album: 'L', added: 1, mtime: 1, size, duration: 9, side: [] });
  const l = [T('a', 'A/a.opus'), T('b', 'A/b.opus'), T('b2', 'A/b.flac')], cfg = { base: 'Music', mode: 'all', playlists: [], lyrics: true, firmware: 'stock', convert: 'flac' }, lists = [{ id: 'p', name: 'P', tracks: ['a'] }];
  const w = S.buildDesired(l, lists, cfg).want; assert.deepEqual([...w.keys()], ['music/a/a.flac', 'music/a/b (opus).flac', 'music/a/b.flac', 'playlists/p.m3u8']); assert.match(w.get('playlists/p.m3u8').text, /\.\.\/Music\/A\/a\.flac/);
  const ask = S.buildDesired(l, [], { ...cfg, convert: 'ask', choices: { b: 'skip' } }); assert.deepEqual([...ask.want.keys()], ['music/a/b.flac']); assert.deepEqual(ask.ask.map(x => x[2]), ['', 'skip']);
  assert.ok(S.buildDesired(l, [], { ...cfg, convert: 'ask' }, k => k === 'music/a/a.opus').want.has('music/a/a.opus'));
  const m = { files: {} }, opt = { convert: async () => Buffer.alloc(123456, 1) }, run = async (tr, c = cfg) => { const p = await S.makePlan(root, S.buildDesired(tr, [], c).want, m); return [p, await S.runPlan(root, p, m, opt)]; }, one = [l[0]];
  let [, r] = await run(one); assert.equal(r.converted, 1); assert.equal(fs.statSync(path.join(root, 'Music/A/a.flac')).size, 123456); assert.equal(m.files['music/a/a.flac'].made, 123456);
  [, r] = await run(one); assert.equal(r.copied + r.moved + r.removed, 0);
  [, r] = await run([{ ...l[0], rel: 'B/a.opus' }]); assert.deepEqual([r.moved, r.copied], [1, 0]); assert.equal(m.files['music/b/a.flac'].made, 123456);
  [, r] = await run([{ ...l[0], rel: 'B/a.opus', mtime: 2 }]); assert.equal(r.converted, 1);
  [, r] = await run([{ ...l[0], rel: 'B/a.opus', mtime: 2 }], { ...cfg, convert: 'mp3' }); assert.deepEqual([r.converted, r.removed], [1, 0]); assert.deepEqual(fs.readdirSync(path.join(root, 'Music/B')), ['a.mp3']);
  const p = await S.makePlan(root, S.buildDesired([{ ...l[0], rel: 'B/a.opus', mtime: 3 }], [], cfg).want, m); r = await S.runPlan(root, p, m, { convert: async () => { throw new Error('bad'); } }); assert.equal(r.failed[0].why, 'bad'); assert.deepEqual(fs.readdirSync(path.join(root, 'Music/B')), ['a.mp3']); // the old copy survives a failed conversion
  const held = S.buildDesired([{ ...l[0], rel: 'B/a.opus' }], [], { ...cfg, convert: 'ask' }, k => m.files[k]).want; assert.deepEqual([...held.keys()], ['music/b/a.mp3']);
});
