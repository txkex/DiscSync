const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Library } = require('../lib/library');
const S = require('../lib/sync');

// Smallest FLAC that carries tags, padded so files have distinct sizes.
function flac(tags, pad) {
  const info = Buffer.alloc(34); info.writeUInt16BE(4096, 0); info.writeUInt16BE(4096, 2);
  info.writeBigUInt64BE((44100n << 44n) | (1n << 41n) | (15n << 36n) | 441000n, 10);
  const str = s => { const b = Buffer.from(s); const l = Buffer.alloc(4); l.writeUInt32LE(b.length); return Buffer.concat([l, b]); };
  const list = Object.entries(tags).map(([k, v]) => str(`${k}=${v}`));
  const n = Buffer.alloc(4); n.writeUInt32LE(list.length);
  const vc = Buffer.concat([str('t'), n, ...list]);
  const block = (type, b) => { const h = Buffer.alloc(4); h.writeUInt32BE(b.length); h[0] = type; return Buffer.concat([h, b]); };
  return Buffer.concat([Buffer.from('fLaC'), block(0, info), block(0x84, vc), Buffer.alloc(pad, 7)]);
}

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'discsync-'));
  const lib = path.join(dir, 'lib'), card = path.join(dir, 'card');
  fs.mkdirSync(card);
  let n = 0;
  const add = rel => {
    const p = path.join(lib, rel); fs.mkdirSync(path.dirname(p), { recursive: true });
    const [ARTIST, ALBUM, f] = rel.split('/');
    fs.writeFileSync(p, flac({ TITLE: f, ARTIST, ALBUM, ...(rel === 'A/One/01.flac' && { TRACKNUMBER: '7', DISCNUMBER: '2', GENRE: 'Rock', ALBUMARTIST: 'AA' }) }, 70000 + ++n * 100)); return p;
  };
  add('A/One/01.flac'); add('A/One/02.flac'); add('B/Two/01.flac');
  fs.writeFileSync(path.join(lib, 'A/One/01.lrc'), '[00:01.00]hi');
  const L = new Library(path.join(dir, 'cache.json'));
  L.setFolders([lib]);
  t.after(() => { L.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const cfg = { base: 'Music', mode: 'all', artists: [], albums: [], tracks: [], playlists: [], lyrics: true, autoNew: true, autoNewSince: Date.now() + 1e9 };
  const manifest = { files: {} };
  const sync = async (playlists = [], opt) => {
    const { want } = S.buildDesired([...L.tracks.values()], playlists, cfg);
    const plan = await S.makePlan(card, want, manifest, opt);
    return { plan, res: await S.runPlan(card, plan, manifest, { base: cfg.base }) };
  };
  return { lib, card, L, cfg, manifest, add, sync, on: r => fs.existsSync(path.join(card, r)) };
}

test('copies music and lyrics, then has nothing left to do', async t => {
  const x = setup(t); await x.L.scanAll();
  assert.equal(x.L.ready, true);
  const one = [...x.L.tracks.values()].find(v => v.rel === 'A/One/01.flac');
  assert.deepEqual([one.album, one.track, one.disc, one.genre, one.tagArtist], ['One', 7, 2, 'Rock', 'AA']);
  const a = await x.sync();
  assert.equal(a.res.copied, 3); assert.ok(x.on('Music/A/One/01.lrc'));
  assert.deepEqual(fs.readFileSync(path.join(x.card, 'Music/A/One/01.flac')), fs.readFileSync(path.join(x.lib, 'A/One/01.flac')));
  const b = await x.sync(); assert.equal(b.plan.copy.length + b.plan.remove.length + b.plan.move.length, 0);
});

test('same-size tag edits are copied again', async t => {
  const x = setup(t); await x.L.scanAll(); await x.sync();
  const p = path.join(x.lib, 'A/One/01.flac'), b = fs.readFileSync(p); b[b.length - 1] = 9;
  fs.writeFileSync(p, b); fs.utimesSync(p, new Date(), new Date(Date.now() + 5000));
  await x.L.scanAll(); const r = await x.sync();
  assert.equal(r.res.copied, 1); assert.equal(fs.readFileSync(path.join(x.card, 'Music/A/One/01.flac')).at(-1), 9);
});

test('moves on the PC become renames on the card', async t => {
  const x = setup(t); await x.L.scanAll(); await x.sync();
  fs.renameSync(path.join(x.lib, 'B/Two'), path.join(x.lib, 'B/Three')); await x.L.scanAll();
  const r = await x.sync();
  assert.equal(r.res.moved, 1); assert.equal(r.res.copied, 0);
  assert.ok(x.on('Music/B/Three/01.flac')); assert.ok(!x.on('Music/B/Two'));
});

test('removes deleted songs but never files it did not put there', async t => {
  const x = setup(t); await x.L.scanAll(); await x.sync();
  fs.writeFileSync(path.join(x.card, 'Music/B/Two/mine.flac'), 'x');
  fs.mkdirSync(path.join(x.card, '.diskos')); fs.writeFileSync(path.join(x.card, '.diskos/a'), 'x');
  fs.rmSync(path.join(x.lib, 'B'), { recursive: true }); await x.L.scanAll();
  const keep = await x.sync([], { removeDeleted: false }); assert.equal(keep.res.removed, 0);
  const r = await x.sync(); assert.equal(r.res.removed, 1);
  assert.ok(!x.on('Music/B/Two/01.flac')); assert.ok(x.on('Music/B/Two/mine.flac')); assert.ok(x.on('.diskos/a'));
});

test('an unplugged library drive never counts as deleted music', async t => {
  const x = setup(t); await x.L.scanAll();
  x.L.close(); // release the folder so it can be renamed
  fs.renameSync(x.lib, x.lib + '-gone'); await x.L.scanAll();
  assert.equal(x.L.ready, false); assert.equal(x.L.tracks.size, 3); assert.equal(x.L.offline().length, 1);
});

test('recognises music already on the card', async t => {
  const x = setup(t); await x.L.scanAll();
  fs.cpSync(x.lib, path.join(x.card, 'My Music'), { recursive: true });
  x.cfg.base = await S.detectBase(x.card, [...x.L.tracks.values()]); assert.equal(x.cfg.base, 'My Music');
  const r = await x.sync(); assert.equal(r.res.copied, 0); assert.equal(r.res.adopted, 4);
});

test('playlists use relative paths and update', async t => {
  const x = setup(t); await x.L.scanAll();
  const ids = [...x.L.tracks.values()].map(v => v.id), pl = { id: 'p', name: 'Mix: 1?', tracks: ids.slice(0, 2) };
  const f = path.join(x.card, 'Playlists/Mix_ 1_.m3u8');
  const refs = () => fs.readFileSync(f, 'utf8').split('\n').filter(l => l.startsWith('../'));
  await x.sync([pl]);
  assert.equal(refs().length, 2);
  for (const l of refs()) assert.ok(fs.existsSync(path.join(x.card, 'Playlists', l)));
  pl.tracks = ids; await x.sync([pl]); assert.equal(refs().length, 3);
  await x.sync([]); assert.ok(!fs.existsSync(f));
});

test('selected mode copies picks plus new downloads', async t => {
  const x = setup(t); await x.L.scanAll();
  Object.assign(x.cfg, { mode: 'selected', artists: ['B'] });
  assert.equal((await x.sync()).res.copied, 1);
  await new Promise(r => setTimeout(r, 30)); x.cfg.autoNewSince = Date.now();
  await new Promise(r => setTimeout(r, 30)); x.add('C/New/01.flac'); await x.L.scanAll();
  assert.equal((await x.sync()).res.copied, 1); assert.ok(x.on('Music/C/New/01.flac'));
});

test('stops cleanly, leaves no partial files, then resumes', async t => {
  const x = setup(t); await x.L.scanAll();
  const { want } = S.buildDesired([...x.L.tracks.values()], [], x.cfg), ac = new AbortController();
  const plan = await S.makePlan(x.card, want, x.manifest);
  const r = await S.runPlan(x.card, plan, x.manifest, { signal: ac.signal, onProgress: p => { if (p.step === 2) ac.abort(); } });
  assert.ok(r.stopped);
  assert.ok(!fs.readdirSync(x.card, { recursive: true }).some(f => f.endsWith(S.PART)));
  await x.sync(); assert.equal((await x.sync()).plan.copy.length, 0);
});

test('a missing card is reported, not treated as empty', async t => {
  const x = setup(t); await x.L.scanAll(); await x.sync();
  const before = Object.keys(x.manifest.files).length;
  fs.renameSync(x.card, x.card + '-out');
  await assert.rejects(x.sync()); assert.equal(Object.keys(x.manifest.files).length, before);
});

test('mass removals need a yes', () => {
  const files = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [i, {}]));
  assert.ok(S.needsConfirm({ remove: Array(60) }, { files }));
  assert.ok(!S.needsConfirm({ remove: Array(10) }, { files }));
});

test('new downloads are picked up by the watcher', async t => {
  const x = setup(t); await x.L.scanAll();
  const next = () => new Promise(r => x.L.once('changed', r));
  let c = next(); x.add('D/Drop/01.flac'); await c;
  assert.equal(x.L.tracks.size, 4);
  c = next(); fs.rmSync(path.join(x.lib, 'D'), { recursive: true }); await c;
  assert.equal(x.L.tracks.size, 3);
});

test('songs with different artists stay in one album', async t => {
  const x = setup(t), dir = path.join(x.lib, 'Comp/Hits'); fs.mkdirSync(dir, { recursive: true });
  ['P', 'Q; P', 'R'].forEach((ARTIST, i) => fs.writeFileSync(path.join(dir, `${i}.flac`), flac({ TITLE: `${i}`, ARTIST, ALBUM: 'Hits' }, 900 + i)));
  const d2 = path.join(x.lib, 'P/Solo'); fs.mkdirSync(d2, { recursive: true });
  ['P', 'P; Z', 'P'].forEach((ARTIST, i) => fs.writeFileSync(path.join(d2, `${i}.flac`), flac({ TITLE: `${i}`, ARTIST, ALBUM: 'Solo' }, 950 + i)));
  await x.L.scanAll();
  const of = a => [...new Set([...x.L.tracks.values()].filter(v => v.album === a).map(v => v.albumArtist))];
  assert.deepEqual(of('Hits'), ['Various Artists']); assert.deepEqual(of('Solo'), ['P']);
  assert.equal(new Set([...x.L.tracks.values()].filter(v => v.album === 'Hits').map(S.albumKey)).size, 1);
});
