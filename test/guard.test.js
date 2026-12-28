const { test } = require('node:test');
const assert = require('node:assert');
const G = require('../lib/guard'); G.install();
const fs = require('fs'), os = require('os'), path = require('path');
test('nothing inside the library can be written, renamed or deleted', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-')), lib = path.join(root, 'Music'), out = path.join(root, 'card'), f = path.join(lib, 'a.flac'), P = fs.promises;
  t.after(() => { G.protect([]); fs.rmSync(root, { recursive: true, force: true }); });
  fs.mkdirSync(lib); fs.mkdirSync(out); fs.writeFileSync(f, 'song'); fs.writeFileSync(path.join(out, 'x'), 'x'); fs.symlinkSync(lib, path.join(root, 'link'), 'junction'); fs.mkdirSync(path.join(root, 'Music 2')); G.protect([lib]);
  const x = path.join(out, 'x'), up = f.toUpperCase(), via = path.join(root, 'link', 'a.flac'), no = { code: 'ELIBRARY' };
  for (const p of [f, up, via, '\\\\?\\' + f, path.join(out, '..', 'Music', 'new.txt')]) {
    for (const go of [() => P.writeFile(p, ''), () => P.appendFile(p, ''), () => P.open(p, 'r+'), () => P.open(p, 'w'), () => P.rm(p), () => P.unlink(p), () => P.rename(p, x), () => P.rename(x, p), () => P.copyFile(x, p), () => P.truncate(p), () => P.utimes(p, 1, 1), () => P.mkdir(p)]) await assert.rejects(go, no);
    for (const go of [() => fs.writeFileSync(p, ''), () => fs.openSync(p, 'w'), () => fs.rmSync(p), () => fs.renameSync(p, x), () => fs.createWriteStream(p), () => fs.copyFileSync(x, p)]) assert.throws(go, no);
  }
  assert.throws(() => fs.rmSync(lib, { recursive: true }), no);
  assert.equal(fs.readFileSync(f, 'utf8'), 'song'); assert.equal(await P.readFile(f, 'utf8'), 'song'); await (await P.open(f, 'r')).close(); await P.copyFile(f, path.join(out, 'b')); fs.writeFileSync(path.join(root, 'Music 2', 'ok'), ''); assert.deepEqual(fs.readdirSync(lib), ['a.flac']);
});
