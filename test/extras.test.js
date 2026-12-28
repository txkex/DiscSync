const { test } = require('node:test');
const assert = require('node:assert');
const Smart = require('../lib/smart');
const Text = require('../lib/text');
const S = require('../lib/sync');
const T = (id, o) => ({ id, title: id, artist: 'A', albumArtist: 'A', album: 'L', track: 1, disc: 1, year: 2000, added: Date.now(), duration: 100, rate: 44100, bits: 16, side: [], size: 10, mtime: 1, rel: `A/L/${id}.flac`, path: `E:\\M\\A\\L\\${id}.flac`, ...o });

test('smart rules filter, order and limit', () => {
  const l = [T('a', { year: 1995, added: 1 }), T('b', { rate: 96000 }), T('c', { artist: 'Zed' })], st = { [Smart.sk(l[2])]: { plays: 3, fav: 5 } };
  const ids = r => Smart.resolve(r, l, st).map(t => t.id);
  assert.deepEqual(ids({ fav: true }), ['c']); assert.deepEqual(ids({ hires: true }), ['b']); assert.deepEqual(ids({ to: 1999 }), ['a']);
  assert.deepEqual(ids({ days: 7, unplayed: true }), ['b']); assert.deepEqual(ids({ text: 'zed, nobody' }), ['c']); assert.equal(ids({ limit: 1 }).length, 1);
});
test('built-in playlists reach the card only when picked', () => {
  const l = [T('a')], lists = [{ id: 'smart:fav', name: 'Favorites', builtin: true, tracks: ['a'] }, { id: 'm', name: 'Mine', tracks: ['a'] }];
  const cfg = { base: 'Music', mode: 'all', playlists: [], lyrics: true };
  assert.deepEqual([...S.buildDesired(l, lists, cfg).want.keys()], ['music/a/l/a.flac', 'playlists/mine.m3u8']);
  assert.ok(S.buildDesired(l, lists, { ...cfg, playlists: ['smart:fav'] }).want.has('playlists/favorites.m3u8'));
});
test('m3u import matches other roots and skips ambiguous names', () => {
  const l = [T('a'), T('b'), T('b2', { path: 'E:\\M\\X\\Y\\b.flac' })];
  const r = Text.matchM3u('#EXTM3U\r\n/storage/Music/A/L/a.flac\r\nD:\\old\\Y\\b.flac\r\nb.flac\r\nnope.mp3', l);
  assert.deepEqual(r, { ids: ['a', 'b2'], missing: 2 });
});
test('text decoding', () => { assert.equal(Text.decode(Buffer.from([0x63, 0xe9])), 'cé'); assert.equal(Text.decode(Buffer.from('\uFEFFé')), 'é'); });
