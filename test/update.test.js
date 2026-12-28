const test = require('node:test'), assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const U = require('../lib/update');

test('only a higher version counts as an update', () => {
  for (const [a, b] of [['1.2.0', '1.1.9'], ['v1.10.0', '1.9.0'], ['2.0.0', '1.99.99']]) { assert(U.newer(a, b)); assert(!U.newer(b, a)); }
  for (const v of ['1.2.0', '', 'v2', '2.0.0-beta', null]) assert(!U.newer(v, '1.2.0'));
});

test('each kind of install is recognised', () => {
  const yes = { exists: () => true, writable: () => true }, no = { exists: () => false, writable: () => false }, win = 'C:\\Users\\a\\AppData\\Local\\Programs\\DiscSync\\DiscSync.exe', mac = '/Applications/DiscSync.app/Contents/MacOS/DiscSync';
  assert.equal(U.kindOf({ platform: 'win32', exe: win, ...yes }), 'setup'); assert.equal(U.kindOf({ platform: 'win32', exe: win, ...no }), '');
  assert.equal(U.kindOf({ platform: 'darwin', exe: mac, ...yes }), 'dmg'); assert.equal(U.kindOf({ platform: 'darwin', exe: mac, ...no }), '');
  assert.equal(U.kindOf({ platform: 'darwin', exe: '/private/var/x/AppTranslocation/y/d/DiscSync.app/Contents/MacOS/DiscSync', ...yes }), '');
  assert.equal(U.kindOf({ platform: 'linux', exe: '/tmp/.mount_x/app/discsync', appImage: '/home/a/D.AppImage', ...yes }), 'appimage');
  assert.equal(U.kindOf({ platform: 'linux', exe: '/opt/DiscSync/discsync', appImage: '', ...yes }), 'deb'); assert.equal(U.kindOf({ platform: 'linux', exe: '/home/a/x/discsync', appImage: '', ...yes }), '');
  assert.equal(U.kindOf({ packaged: false, ...yes }), '');
});

const data = crypto.randomBytes(300000), sha = crypto.createHash('sha256').update(data).digest('hex');
const release = (digest = 'sha256:' + sha) => ({ tag_name: 'v2.0.0', assets: [{ name: 'DiscSync-Windows-x64.exe', size: data.length, digest, browser_download_url: 'https://x/y.exe' }] });

test('a release without a checksum is never installed', () => {
  assert.equal(U.read(release(), '1.0.0', 'setup').file.sha, sha); assert.equal(U.read(release(null), '1.0.0', 'setup').file, null);
  assert.equal(U.read(release(), '1.0.0', 'deb').file, null); assert.equal(U.read(release(), '2.0.0', 'setup'), null); assert.equal(U.read({}, '1.0.0', 'setup'), null);
});

test('a good download is kept and a damaged one is thrown away', async () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'up-')), 'update'), file = U.read(release(), '1.0.0', 'setup').file, give = b => async () => new Response(b); let last = 0;
  const to = await U.download(give(data), file, dir, { progress: p => { last = p; } }); assert(fs.readFileSync(to).equals(data)); assert.equal(last, 1);
  const bad = Buffer.from(data); bad[9] ^= 1;
  for (const b of [bad, data.subarray(1), Buffer.concat([data, data])]) { await assert.rejects(U.download(give(b), file, dir), { damaged: true }); assert(!fs.existsSync(dir)); }
  await assert.rejects(U.download(async () => new Response('', { status: 404 }), file, dir), /404/); fs.rmSync(path.dirname(dir), { recursive: true });
});
