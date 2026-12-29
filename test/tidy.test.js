const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Library } = require('../lib/library');
const S = require('../lib/sync');
const Tags = require('../lib/tags');
const { Tidy, suggest } = require('../lib/tidy');

const u32 = (n, le) => { const b = Buffer.alloc(4); le ? b.writeUInt32LE(n) : b.writeUInt32BE(n); return b; };
const AUDIO = Buffer.from(Array.from({ length: 90000 }, (_, i) => i * 31 % 251));
function flac(items, prefix = '') {
  const info = Buffer.alloc(34); info.writeUInt16BE(4096, 0); info.writeUInt16BE(4096, 2); info.writeBigUInt64BE((44100n << 44n) | (1n << 41n) | (15n << 36n) | 441000n, 10);
  const str = s => { const b = Buffer.isBuffer(s) ? s : Buffer.from(s); return Buffer.concat([u32(b.length, true), b]); }, block = (k, d) => { const h = u32(d.length); h[0] = k; return Buffer.concat([h, d]); };
  return Buffer.concat([Buffer.from(prefix, 'latin1'), Buffer.from('fLaC'), block(0, info), block(2, Buffer.alloc(500, 9)), block(4, Buffer.concat([str('enc'), u32(items.length, true), ...items.map(str)])), block(0x81, Buffer.alloc(100)), AUDIO]);
}
function mp3(v, list, pad = 50) {
  const frames = list.map(([id, enc, body]) => { const b = Buffer.concat([Buffer.from([enc]), body]), h = Buffer.alloc(10); h.write(id); if (v === 4) for (let i = 0; i < 4; i++) h[4 + i] = (b.length >> (7 * (3 - i))) & 127; else h.writeUInt32BE(b.length, 4); return Buffer.concat([h, b]); });
  const body = Buffer.concat([...frames, Buffer.alloc(pad)]), h = Buffer.from([73, 68, 51, v, 0, 0, 0, 0, 0, 0]); for (let i = 0; i < 4; i++) h[6 + i] = (body.length >> (7 * (3 - i))) & 127;
  return Buffer.concat([h, body, Buffer.concat(Array(60).fill(Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0]), Buffer.alloc(413)])))]);
}
const temp = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'discsync-tidy-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
async function edited(file, names) { const fh = await fs.promises.open(file, 'r'); try { const m = await Tags.edit(fh, names); return m && Buffer.concat([m.head, fs.readFileSync(file).subarray(m.skip)]); } finally { await fh.close(); } }

test('a FLAC copy gets new names and keeps everything else', async t => {
  const f = path.join(temp(t), 'a.flac'), odd = Buffer.from([79, 68, 68, 61, 255, 254]);
  for (const prefix of ['', 'ID3\x04\0\0\0\0\0\x05hello']) {
    const bytes = flac(['TITLE=Song', 'albumartist=Lil Peep', 'ALBUMARTIST=Lil Tracy', 'Album Artist=Lil Peep; Lil Tracy', odd, 'ARTIST=Lil Peep', 'ARTIST=Lil Tracy'], prefix);
    fs.writeFileSync(f, bytes);
    assert.deepEqual(await Tags.readNames(f), { artist: ['Lil Peep', 'Lil Tracy'], albumartist: ['Lil Peep', 'Lil Tracy'] });
    assert.deepEqual(await edited(f, { albumartist: ['Lil Peep'] }), flac(['TITLE=Song', 'ALBUMARTIST=Lil Peep', 'ALBUM ARTIST=Lil Peep', odd, 'ARTIST=Lil Peep', 'ARTIST=Lil Tracy'], prefix));
    assert.deepEqual(fs.readFileSync(f), bytes);
  }
});

test('an MP3 copy gets new names, in both tag versions', async t => {
  const f = path.join(temp(t), 'a.mp3'), w = s => Buffer.concat([Buffer.from([255, 254]), Buffer.from(s, 'utf16le')]);
  for (const v of [3, 4]) {
    const list = aa => [['TIT2', 1, w('Été')], ['TPE1', 0, Buffer.from('Lil Peep')], aa, ['TXXX', 0, Buffer.from('MOOD\0sad')], ['APIC', 0, Buffer.alloc(3000, 7)]];
    fs.writeFileSync(f, mp3(v, list(['TPE2', 1, w('Lil Peep & Björk ✰')])));
    assert.deepEqual(await Tags.readNames(f), { artist: ['Lil Peep'], albumartist: ['Lil Peep & Björk ✰'] });
    assert.deepEqual(await edited(f, { albumartist: ['Björk ✰'] }), mp3(v, list(v === 4 ? ['TPE2', 3, Buffer.from('Björk ✰')] : ['TPE2', 1, w('Björk ✰')])));
    fs.writeFileSync(f, await edited(f, { artist: ['A', 'B'] }));
    assert.deepEqual((await Tags.readNames(f)).artist, ['A', 'B']);
  }
  const b = mp3(4, [['TPE1', 0, Buffer.from('X')]]); b[5] = 128; fs.writeFileSync(f, b);
  assert.equal(await Tags.readNames(f), null); // rare tag features are left alone
  fs.writeFileSync(f, AUDIO); assert.equal(await Tags.readNames(f), null);
});

const L = s => s.split('|').filter(Boolean);
const go = rows => suggest(rows.map(([rel, ar, aa, album], i) => ({ id: String(i), rel, path: 'C:/m/' + rel, title: 'T', album, artist: 'x', names: [L(ar), L(aa)] })));

test('features and spellings are folded in, bands are left alone', () => {
  const p = 'Lil Peep/X/a.flac', s = go([...Array(5).fill([p, 'Lil Peep', 'Lil Peep', 'X']), [p, 'Lil Peep|Lil Tracy', 'Lil Peep|Lil Tracy', 'X'], [p, 'Lil Peep', 'Lil Peep; XXXTENTACION', 'X'], [p, 'Lil Peep', 'Lil Peep & Lil Tracy', 'X'], [p, 'lil peep', 'LIL PEEP', 'X'],
    ['Earth, Wind & Fire/Y/a.flac', 'Earth, Wind & Fire', 'Earth, Wind & Fire', 'Y'], ['Tyler, The Creator/Y/a.flac', 'Tyler, The Creator', 'Tyler, The Creator', 'Y'], [p, 'Lil Peep', '', 'X2']]);
  const aa = s.filter(x => x.field === 'albumartist');
  assert.deepEqual(aa.map(x => x.id), ['5', '6', '7', '8', '11']); assert(aa.every(x => x.to.join() === 'Lil Peep')); assert(!aa[2].likely && aa[0].likely);
  assert.deepEqual(s.filter(x => x.field === 'artist').map(x => x.id), ['8']);
});

test('guests move to the artist only when they are missing there', () => {
  const p = 'Xzibit/X/a.flac', s = go([...Array(3).fill([p, 'Xzibit', 'Xzibit', 'X']), [p, 'Xzibit', 'Xzibit Featuring Eminem & Nate Dogg', 'X'], [p, 'Xzibit|Nate Dogg', 'Xzibit Featuring Nate Dogg', 'X'], ['EWF/E/a.flac', 'Earth, Wind & Fire', 'Earth, Wind & Fire', 'E'], [p, 'Xzibit', 'Xzibit feat. Earth, Wind & Fire', 'X']]);
  const artist = id => s.find(x => x.id === id).artist?.join('|');
  assert.equal(artist('3'), 'Xzibit|Eminem|Nate Dogg'); assert.equal(artist('4'), undefined); assert.equal(artist('6'), 'Xzibit|Earth, Wind & Fire');
});

test('picked names go on the Disc only, can be taken back, and follow a moved song', async t => {
  const dir = temp(t), lib = path.join(dir, 'lib'), card = path.join(dir, 'card'), put = (rel, items) => { const p = path.join(lib, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, flac(items)); return p; };
  fs.mkdirSync(card);
  for (const n of [1, 2, 3]) put(`Peep/A/${n}.flac`, [`TITLE=${n}`, 'ARTIST=Peep', 'ALBUMARTIST=Peep', 'ALBUM=A']);
  const src = put('Peep/B/4.flac', ['TITLE=4', 'ARTIST=Peep', 'ALBUMARTIST=Peep feat. Tracy', 'ALBUM=B']), before = fs.readFileSync(src);
  const l = new Library(path.join(dir, 'c.json')); t.after(() => l.close()); l.setFolders([lib]); await l.scanAll();
  const all = () => [...l.tracks.values()], tidy = new Tidy(), manifest = { files: {} }, out = path.join(card, 'Music/Peep/B/4.flac');
  const sync = async () => { const { want } = S.buildDesired(all(), [], { base: 'Music', mode: 'all', tidy: x => tidy.tags(x) }), plan = await S.makePlan(card, want, manifest); return S.runPlan(card, plan, manifest); };
  assert.equal((await sync()).copied, 4);
  const [s, ...more] = tidy.items(all()); assert.equal(more.length, 0); assert.deepEqual([s.to, s.artist, s.on], [['Peep'], ['Peep', 'Tracy'], false]);

  tidy.set(all(), [[s.id, 'albumartist'], ['nope', 'artist']], true);
  let r = await sync(); assert.deepEqual([r.copied, r.tidied, r.untidy, r.failed.length], [1, 1, 0, 0]);
  assert.deepEqual(fs.readFileSync(out), flac(['TITLE=4', 'ARTIST=Peep', 'ARTIST=Tracy', 'ALBUMARTIST=Peep', 'ALBUM=B']));
  assert.deepEqual(fs.readFileSync(src), before);
  assert.equal((await sync()).copied, 0);

  fs.renameSync(path.join(lib, 'Peep/B'), path.join(lib, 'Peep/C')); await l.scanAll();
  assert(tidy.settle(all())); r = await sync(); assert.deepEqual([r.moved, r.copied], [1, 0]);
  const again = new Tidy(JSON.parse(JSON.stringify(tidy.songs))); assert.deepEqual(again.songs, tidy.songs);

  const now = tidy.items(all())[0]; assert(now.on); tidy.set(all(), [[now.id, 'albumartist']], false);
  assert(tidy.items(all())[0].keep); assert.equal((await sync()).copied, 1);
  assert.deepEqual(fs.readFileSync(path.join(card, 'Music/Peep/C/4.flac')), before);

  tidy.set(all(), [[now.id, 'albumartist']], true); // fixing the original later makes the fix unnecessary
  fs.writeFileSync(path.join(lib, 'Peep/C/4.flac'), flac(['TITLE=4', 'ARTIST=Peep', 'ALBUMARTIST=Peep', 'ALBUM=B'])); await l.scanAll();
  assert.equal(tidy.tags(all().find(x => x.id === now.id)), null); assert.equal(tidy.items(all()).length, 0);
});

test('a duplicate is left out only while its other copy goes on the Disc, and playlists use that copy', async t => {
  const card = temp(t), src = path.join(card, '..', path.basename(card) + '.flac'); fs.writeFileSync(src, '0123456789'); t.after(() => fs.rmSync(src, { force: true }));
  const id = n => String(n).repeat(14), song = (n, o) => ({ id: id(n), path: src, rel: `A/${n}/x.flac`, title: 'T', artist: 'A', albumArtist: 'A', album: 'L' + n, duration: 200, size: 10, mtime: n, added: n, side: [], ...o });
  const a = song(1), b = song(2, { duration: 201 }), c = song(3, { title: 'Other' }), all = [a, b, c], tidy = new Tidy(), lists = [{ id: 'p', name: 'P', tracks: [a.id, c.id] }], cfg = { base: 'Music', mode: 'all', playlists: [], artists: [], albums: [], tracks: [], dup: x => tidy.dupOf(x) };
  const got = (l = all, o) => { const { want } = S.buildDesired(l, lists, { ...cfg, ...o }); return [[...want.keys()].filter(k => k.endsWith('.flac')).map(k => k[8]).join(''), [...want.values()].find(e => e.text)?.text.match(/A\/\d/g).join()]; };
  assert.deepEqual(got(), ['123', 'A/1,A/3']);
  tidy.setDups(all, [[b.id, [a.id, b.id]], [id(9), [c.id]], [c.id, ['x', c.id]]]);
  assert.deepEqual(tidy.dups(), { [a.id]: b.id, [b.id]: '' }); assert.deepEqual(got(), ['23', 'A/2,A/3']);
  assert.deepEqual(got([a, c])[0], '13'); // the kept copy was deleted
  assert.deepEqual(got(all, { skip: ['s:' + b.id] })[0], '13'); // or is never synced
  assert.deepEqual(got(all, { mode: 'selected', albums: [S.albumKey(a)] })[0], '1'); // or wasn't picked
  assert.deepEqual(got([a, { ...b, title: 'New' }, c])[0], '123'); // or isn't the same song any more
  const moved = { ...b, id: id(4), rel: 'A/4/x.flac' }; assert(tidy.settle([a, moved, c])); assert.equal(tidy.dupOf(a), moved.id); assert.deepEqual(got([a, moved, c])[0], '43');
  assert.deepEqual(new Tidy(JSON.parse(JSON.stringify(tidy.songs))).songs, tidy.songs);
  tidy.setDups([a, moved, c], [[null, [a.id, moved.id]]]); assert.deepEqual(got([a, moved, c])[0], '143');
});

test('lyrics asked for on the Tidy page go on the Disc even with online lyrics off', async t => {
  const { Lyrics } = require('../lib/lyrics'); let hit = false;
  const L = new Lyrics(temp(t), async () => ({ status: hit ? 200 : 404, ok: hit, json: async () => ({ plainLyrics: 'hi' }) })), s = { id: 'a', path: 'x.flac', rel: 'A/B/x.flac', title: 'T', artist: 'A', album: 'B', duration: 200, size: 10, mtime: 1, added: 1, side: [] };
  const lrc = () => S.buildDesired([s], [], { base: 'Music', mode: 'all', playlists: [], found: x => L.find(x) }).want.has('music/a/b/x.lrc');
  await L.run([s]).catch(() => {}); assert(L.missed(s)); hit = true;
  assert.equal((await L.run([s], undefined, { pick: true })).looked, 0);
  assert.equal((await L.run([s], undefined, { pick: true, again: true })).found, 1); assert(lrc()); assert(!L.missed(s));
  delete L.index[L.key(s)].pick; assert(!lrc()); await L.run([s], undefined, { pick: true }); assert(lrc());
});

test('a typed name is used instead of the suggestion', () => {
  const id = n => n.toString(16).padStart(14, '0'), all = [1, 2, 3, 4].map(n => ({ id: id(n), rel: 'Peep/A/x.flac', path: 'C:/m/Peep/A/x.flac', title: 'T', album: 'A', artist: 'Peep', size: 1, mtime: n, names: [['Peep'], [n === 4 ? 'PEEP' : 'Peep']] })), tidy = new Tidy(), s = all[3];
  tidy.set(all, [[s.id, 'albumartist', [' Lil Peep\n', '', 5]]], true); assert.deepEqual(tidy.tags(s), { albumartist: ['Lil Peep'] });
  assert.deepEqual(new Tidy(JSON.parse(JSON.stringify(tidy.songs))).songs, tidy.songs); assert.deepEqual(tidy.items(all)[0].to, ['Peep']);
  tidy.set(all, [[s.id, 'albumartist', []]], true); assert.deepEqual(tidy.tags(s), { albumartist: ['Peep'] });
  tidy.set(all, [[s.id, 'albumartist', ['PEEP']]], true); assert.equal(tidy.tags(s), null); assert(tidy.items(all)[0].keep); // typing the old name keeps it
});

test('people choose which tag a name goes in', () => {
  const id = n => n.toString(16).padStart(14, '0'), all = [1, 2, 3, 4].map(n => ({ id: id(n), rel: 'Peep/A/x.flac', path: 'C:/m/Peep/A/x.flac', title: 'T', album: 'A', artist: 'x', size: 1, mtime: n, names: n === 4 ? [['peep'], ['Peep feat. Tracy']] : [['Peep'], ['Peep']] })), tidy = new Tidy(), s = all[3];
  const pick = (...p) => { tidy.set(all, [[s.id, 'albumartist', ...p]], true); return tidy.tags(s); };
  assert.deepEqual(pick(null, 'albumartist'), { albumartist: ['Peep'], artist: ['Peep', 'Tracy'] });
  assert.deepEqual(pick(null, 'artist'), { artist: ['Peep', 'Tracy'] }); assert.deepEqual(pick(['Me'], 'artist'), { artist: ['Me'] });
  assert.deepEqual(pick(['Me'], 'both'), { albumartist: ['Me'], artist: ['Me'] });
  assert.deepEqual(new Tidy(JSON.parse(JSON.stringify(tidy.songs))).songs, tidy.songs);
  assert.equal(pick(['peep'], 'artist'), null); // it already says that
  pick(['Me'], 'both'); assert.deepEqual(tidy.tags({ ...s, names: [['New'], s.names[1]] }), { albumartist: ['Me'] }); // the artist was changed on the PC since
  assert.deepEqual(pick(null, 'nonsense'), { albumartist: ['Peep'], artist: ['Peep', 'Tracy'] });
});
