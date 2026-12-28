const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { Lyrics } = require('../lib/lyrics');
const { fromDisc } = require('../lib/lists');
const S = require('../lib/sync');

const tmp = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'discsync-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const song = (n, o = {}) => ({ id: 'i' + n, path: `X:\\m\\A\\B\\${n}.flac`, rel: `A/B/${n}.flac`, title: 'T' + n, artist: 'A', albumArtist: 'A', album: 'B', duration: 200, size: 10, mtime: 1, added: n, side: [], ...o });
const reply = (status, body) => ({ status, ok: status === 200, json: async () => body });
const cfg = { base: 'Music', mode: 'all', artists: [], albums: [], tracks: [], playlists: [], lyrics: true };

test('finds lyrics, prefers synced, refuses the wrong song, and remembers misses', async t => {
  const asked = [], L = new Lyrics(tmp(t), async u => {
    u = new URL(u); asked.push(u); const n = u.searchParams.get('track_name');
    if (u.pathname.endsWith('/get')) return n === 'T1' ? reply(200, { syncedLyrics: '[00:01.00]hi', plainLyrics: 'hi' }) : reply(404);
    const x = { trackName: n, artistName: 'A', duration: 201, plainLyrics: 'words' };
    return reply(200, n === 'T2' ? [{ ...x, duration: 260, syncedLyrics: '[00:01.00]no' }, { ...x, artistName: 'Z' }, x] : n === 'T3' ? [{ ...x, artistName: 'Z' }] : []);
  });
  const l = [song(1, { title: 'T1 (feat. Q) - Remastered 1999' }), song(2), song(3), song(4, { words: true })];
  assert.deepEqual([(await L.run(l)).found, asked.some(u => /T4/.test(u))], [2, false]);
  assert.equal(L.find(l[0]).synced, true); assert.equal(fs.readFileSync(L.find(l[1]).path, 'utf8'), 'words\n');
  assert.equal(L.find(l[1], true), null); assert.equal(L.find(l[2]), null); assert.equal(L.find(l[3]), null);
  const n = asked.length; await L.run(l); assert.equal(asked.length, n);
  assert.equal(L.due(l[2], Date.now() + 40 * 864e5), true);
});

test('stops early when offline without marking songs as looked up', async t => {
  let n = 0; const L = new Lyrics(tmp(t), async () => { n++; throw new Error('offline'); });
  const l = Array.from({ length: 30 }, (_, i) => song(i)), r = await L.run(l);
  assert.equal(r.error, 'offline'); assert.ok(n < 10); assert.equal(L.due(l[0]), true);
});

test('downloaded lyrics go on the card only, never over someone else\'s, and stay when switched off', async t => {
  const d = tmp(t), card = path.join(d, 'card'), src = path.join(d, 'x.lrc'); fs.mkdirSync(path.join(card, 'Music/A/B'), { recursive: true }); fs.writeFileSync(src, '[00:01.00]hi');
  const tr = [1, 2].map(n => { const p = path.join(d, n + '.flac'); fs.writeFileSync(p, '0123456789'); return song(n, { path: p }); });
  fs.writeFileSync(path.join(card, 'Music/A/B/2.lrc'), 'mine');
  const manifest = { files: {} }, found = () => ({ path: src, size: 12, mtime: 5 });
  const go = async c => { const { want } = S.buildDesired(tr, [], { ...cfg, found, ...c }, k => manifest.files[k]), plan = await S.makePlan(card, want, manifest); return S.runPlan(card, plan, manifest); };
  assert.equal((await go({ getLyrics: true })).lyrics, 1); assert.equal(fs.readFileSync(path.join(card, 'Music/A/B/2.lrc'), 'utf8'), 'mine');
  const off = await go({ getLyrics: false }); assert.equal(off.removed, 0); assert.ok(fs.existsSync(path.join(card, 'Music/A/B/1.lrc')));
  assert.equal((await go({ getLyrics: true })).lyrics, 0);
  const sk = await go({ skip: ['s:i1'] }); assert.equal(sk.removed, 2); assert.ok(!fs.existsSync(path.join(card, 'Music/A/B/1.flac')));
  const al = await go({ skip: ['a:' + S.albumKey(tr[1])] }); assert.equal(al.removed, 1);
  assert.equal((await go({ spare: 0 })).copied, 2);
});

test('playlists made or changed on the Disc come back once, and the PC wins a tie', async t => {
  const root = tmp(t), dir = path.join(root, 'Playlists'); fs.mkdirSync(dir);
  const tr = [1, 2, 3].map(n => song(n)), files = {}, seen = new Set(); let k = 0;
  const line = n => `../Music/A/B/${n}.flac`, text = '#EXTM3U\n' + [1, 2].map(line).join('\n') + '\n';
  for (const n of [1, 2, 3]) files[`music/a/b/${n}.flac`] = { rel: `Music/A/B/${n}.flac`, id: 'i' + n };
  files['playlists/mix.m3u8'] = { rel: 'Playlists/Mix.m3u8', text }; fs.writeFileSync(path.join(dir, 'Mix.m3u8'), text);
  const pull = pl => fromDisc(root, { files }, pl, tr, seen, { safeName: S.safeName, newId: () => 'n' + ++k }), pl = [{ id: 'p', name: 'Mix', tracks: ['i1', 'i2'] }];
  assert.equal(await pull(pl), null);
  fs.writeFileSync(path.join(dir, 'Mix.m3u8'), [line(3), line(1)].join('\r\n')); assert.deepEqual((await pull(pl)).playlists[0].tracks, ['i3', 'i1']);
  assert.equal(await pull([{ ...pl[0], tracks: ['i2'] }]), null);
  fs.writeFileSync(path.join(dir, 'Mix.m3u8'), [line(3), '../Music/other.flac'].join('\n')); assert.equal(await pull(pl), null);
  fs.writeFileSync(path.join(dir, 'Mix.m3u8'), text);
  fs.writeFileSync(path.join(dir, 'Mix.m3u'), 'd:\\Music\\A\\B\\1.flac'); assert.equal(await pull(pl), null);
  fs.writeFileSync(path.join(dir, 'Gym.m3u'), 'd:\\Music\\A\\B\\2.flac'); const g = await pull(pl); assert.deepEqual(g.playlists[1], { id: 'n1', name: 'Gym', tracks: ['i2'] });
  assert.equal(await pull(pl), null);
  assert.equal([...S.buildDesired(tr, pl, { ...cfg, lists: false }).want.keys()].some(x => x.startsWith('playlists')), false);
});

test('lyrics and covers are separate switches', () => {
  const s = n => ({ path: 'X:\\' + n, rel: 'A/B/' + n, size: 1, mtime: 1 }), tr = [song(1, { side: [s('1.lrc'), s('cover.jpg')] })];
  const got = c => [...S.buildDesired(tr, [], { ...cfg, ...c }).want.keys()].map(k => k.split('/').at(-1)).sort().join();
  assert.equal(got({ lyrics: true, covers: true }), '1.flac,1.lrc,cover.jpg'); assert.equal(got({ lyrics: true, covers: false }), '1.flac,1.lrc');
  assert.equal(got({ lyrics: false, covers: true }), '1.flac,cover.jpg'); assert.equal(got({ lyrics: true }), '1.flac,1.lrc,cover.jpg');
});
