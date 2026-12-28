const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const C = require('../lib/covers');

// Header-only JPEG: enough for measuring. `sof` 0xc0 = plain, 0xc2 = progressive.
const jpeg = (w, h, bytes, sof = 0xc0) => { const b = Buffer.alloc(bytes, 5); Buffer.from([0xff, 0xd8, 0xff, sof, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]).copy(b); return b; };
const u = n => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
const block = (type, b, last) => { const h = u(b.length); h[0] = type | (last ? 128 : 0); return Buffer.concat([h, b]); };
const pic = (d, desc = 'dé') => Buffer.concat([u(3), u(10), Buffer.from('image/jpeg'), u(Buffer.byteLength(desc)), Buffer.from(desc), u(0), u(0), u(0), u(0), u(d.length), d]);
const small = { data: jpeg(1000, 1000, 5000), w: 1000, h: 1000 }, shrink = () => small, audio = Buffer.alloc(9000, 0xa7);
const vc = Buffer.concat([Buffer.from([1, 0, 0, 0]), Buffer.from('t'), Buffer.from([1, 0, 0, 0]), Buffer.from([7, 0, 0, 0]), Buffer.from('TITLE=x')]);
function file(t, name, data) { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cov-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); const f = path.join(d, name); fs.writeFileSync(f, data); return f; }
const parse = async f => (await import('music-metadata')).parseFile(f);

test('limits', () => {
  const big = (w, h, n, s) => { const j = jpeg(w, h, n, s); return C.tooBig(C.measure(j), n); };
  assert.ok(big(3000, 3000, 50000)); assert.ok(!big(2000, 2000, 50000)); assert.ok(!big(1500, 1500, 50000, 0xc2)); assert.ok(!big(640, 640, 50000, 0xc2)); assert.ok(C.tooBig(null, 9 << 20));
});
for (const last of [false, true]) test(`flac: size and audio stay the same, picture ${last ? 'last' : 'in the middle'}`, async t => {
  const p = block(6, pic(jpeg(3000, 3000, 90000)), last), v = block(4, vc, !last);
  const before = Buffer.concat([Buffer.from('fLaC'), block(0, Buffer.alloc(34, 1)), ...(last ? [v, p] : [p, v]), audio]), f = file(t, 'a.flac', before);
  assert.equal((await C.check(f)).length, 1); assert.equal(await C.fix(f, shrink), 1);
  const after = fs.readFileSync(f); assert.equal(after.length, before.length); assert.deepEqual(after.subarray(-9000), audio);
  const c = (await parse(f)).common; assert.equal(c.title, 'x'); assert.equal(c.picture.length, 1); assert.deepEqual(Buffer.from(c.picture[0].data), small.data); assert.equal(c.picture[0].description, 'dé');
  assert.equal((await C.check(f)).length, 0); assert.equal(await C.fix(f, shrink), 0);
});
for (const v of [3, 4]) test(`mp3 with ID3v2.${v}`, async t => {
  const sz = n => v === 4 ? Buffer.from([n >> 21 & 127, n >> 14 & 127, n >> 7 & 127, n & 127]) : u(n), fr = (id, b) => Buffer.concat([Buffer.from(id), sz(b.length), Buffer.alloc(2), b]);
  const apic = Buffer.concat([Buffer.from([1]), Buffer.from('image/jpeg\0'), Buffer.from([3, 0xff, 0xfe, 0x41, 0, 0, 0]), jpeg(3000, 3000, 90000)]);
  const body = Buffer.concat([fr('TIT2', Buffer.from('\0One')), fr('APIC', apic), fr('TPE1', Buffer.from('\0Two')), Buffer.alloc(50)]), n = body.length;
  const before = Buffer.concat([Buffer.from('ID3'), Buffer.from([v, 0, 0, n >> 21 & 127, n >> 14 & 127, n >> 7 & 127, n & 127]), body, audio]), f = file(t, 'a.mp3', before);
  assert.equal(await C.fix(f, shrink), 1); const after = fs.readFileSync(f); assert.equal(after.length, before.length); assert.deepEqual(after.subarray(-9000), audio);
  const c = (await parse(f)).common; assert.equal(c.title, 'One'); assert.equal(c.artist, 'Two'); assert.deepEqual(Buffer.from(c.picture[0].data), small.data);
});
test('songs with fine covers are not touched', async t => {
  const d = Buffer.concat([Buffer.from('fLaC'), block(0, Buffer.alloc(34, 1)), block(6, pic(jpeg(1400, 1400, 90000)), true), audio]), f = file(t, 'a.flac', d);
  assert.equal(await C.fix(f, shrink), 0); assert.deepEqual(fs.readFileSync(f), d);
});
test('covers are shrunk while syncing, and the original is not changed', async t => {
  const S = require('../lib/sync'), d = Buffer.concat([Buffer.from('fLaC'), block(0, Buffer.alloc(34, 1)), block(6, pic(jpeg(3000, 3000, 90000))), block(6, pic(jpeg(3000, 3000, 80000)), true), audio]), src = file(t, 'a.flac', d), card = path.join(path.dirname(src), 'card'); fs.mkdirSync(card);
  const want = new Map([['music/a.flac', { rel: 'Music/a.flac', src, size: d.length, mtime: 1, added: 1, id: 'a' }]]), m = { files: {} };
  const r = await S.runPlan(card, await S.makePlan(card, want, m), m, { prepare: f => C.fix(f, shrink) }); assert.equal(r.copied, 1);
  assert.equal((await C.check(path.join(card, 'Music/a.flac'))).length, 0); assert.deepEqual(fs.readFileSync(src), d);
  assert.equal((await S.makePlan(card, want, m)).copy.length, 0);
});
