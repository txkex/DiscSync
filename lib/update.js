// Finds, downloads and installs new versions from the project's GitHub releases.
// A download is only installed if its size and SHA-256 match what GitHub lists for the release.
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { spawn, execFile } = require('child_process');
const LATEST = 'https://api.github.com/repos/txkex/DiscSync/releases/latest', PAGE = 'https://github.com/txkex/DiscSync/releases/latest';
const run = (c, ...a) => new Promise((ok, no) => execFile(c, a, { windowsHide: true }, (e, out, err) => e ? no(Object.assign(new Error((err || e.message).trim()), { code: e.code })) : ok(out)));

const parts = v => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v || '')?.slice(1).map(Number);
function newer(a, b) {
  const x = parts(a), y = parts(b); if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

// How this copy was installed decides how it is replaced. '' means it can't replace itself, so the download page opens instead.
function kindOf({ platform = process.platform, exe = process.execPath, appImage = process.env.APPIMAGE, packaged = true, exists = fs.existsSync, writable = p => { try { fs.accessSync(p, fs.constants.W_OK); return true; } catch { return false; } } } = {}) {
  const P = platform === 'win32' ? path.win32 : path.posix;
  if (!packaged) return '';
  if (platform === 'win32') return exists(P.join(P.dirname(exe), 'Uninstall DiscSync.exe')) ? 'setup' : '';
  if (platform === 'darwin') { const app = P.resolve(exe, '../../..'); return app.endsWith('.app') && !app.includes('/AppTranslocation/') && writable(app) && writable(P.dirname(app)) ? 'dmg' : ''; }
  if (appImage) return writable(P.dirname(appImage)) ? 'appimage' : '';
  return exe.startsWith('/opt/DiscSync/') && ['/usr/bin/pkexec', '/bin/pkexec'].some(p => exists(p)) ? 'deb' : '';
}
const fileFor = (kind, arch = process.arch) => ({ setup: 'DiscSync-Windows-x64.exe', dmg: `DiscSync-macOS-${arch === 'arm64' ? 'AppleSilicon' : 'Intel'}.dmg`, appimage: 'DiscSync-Linux-x64.AppImage', deb: 'DiscSync-Linux-x64.deb' })[kind];

// What a release offers this copy, or null if there is nothing newer.
function read(release, now, kind, arch) {
  const version = String(release?.tag_name || '').replace(/^v/, '');
  if (!newer(version, now)) return null;
  const a = (release.assets || []).find(x => x.name === fileFor(kind, arch)), sha = /^sha256:([0-9a-f]{64})$/.exec(a?.digest || '')?.[1];
  return { version, file: a && sha ? { name: a.name, url: a.browser_download_url, size: a.size, sha } : null };
}

async function look(fetch, now, kind, url = LATEST) {
  const r = await fetch(url, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store', signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return read(await r.json(), now, kind);
}

async function download(fetch, file, dir, { signal, progress = () => {} } = {}) {
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const to = path.join(dir, file.name), hash = crypto.createHash('sha256'), out = await fs.promises.open(to, 'w'); let got = 0;
  try {
    const r = await fetch(file.url, { signal }); if (!r.ok) throw new Error('HTTP ' + r.status);
    for await (const b of r.body) { got += b.length; if (got > file.size) break; hash.update(b); await out.write(b); progress(got / file.size); }
    if (got !== file.size || hash.digest('hex') !== file.sha) throw Object.assign(new Error('The download was damaged.'), { damaged: true });
    await out.sync();
  } catch (e) { await out.close(); fs.rmSync(dir, { recursive: true, force: true }); throw e; }
  await out.close(); return to;
}

// Waits for this app to close, then runs a command. The app must quit right after.
const after = (script, ...args) => spawn('/bin/sh', ['-c', `i=0; while kill -0 "$0" 2>/dev/null && [ $i -lt 100 ]; do sleep 0.2; i=$((i+1)); done; ${script}`, String(process.pid), ...args], { detached: true, stdio: 'ignore', cwd: '/' }).unref();

// Puts the new version in place and arranges for it to open once this one quits. If anything fails, the current version is left as it was.
async function install(kind, file) {
  const dir = path.dirname(file);
  if (kind === 'setup') { // the installer waits for the app to close, replaces it and opens it
    await new Promise((ok, no) => { const p = spawn(file, ['--updated', '/S', '--force-run'], { detached: true, stdio: 'ignore' }); p.once('error', no); p.once('spawn', () => { p.unref(); ok(); }); });
  } else if (kind === 'dmg') {
    const app = path.resolve(process.execPath, '../../..'), fresh = path.join(path.dirname(app), '.DiscSync-new.app'), old = path.join(path.dirname(app), '.DiscSync-old.app'), mount = path.join(dir, 'mount');
    fs.mkdirSync(mount); await run('/bin/rm', '-rf', fresh, old);
    await run('/usr/bin/hdiutil', 'attach', file, '-nobrowse', '-readonly', '-noautoopen', '-mountpoint', mount);
    try { await run('/usr/bin/ditto', path.join(mount, 'DiscSync.app'), fresh); await run('/usr/bin/codesign', '--verify', '--deep', '--strict', fresh); }
    catch (e) { await run('/bin/rm', '-rf', fresh).catch(() => {}); throw e; }
    finally { await run('/usr/bin/hdiutil', 'detach', mount, '-force').catch(() => {}); }
    await run('/bin/mv', app, old);
    try { await run('/bin/mv', fresh, app); } catch (e) { await run('/bin/mv', old, app); throw e; }
    after('rm -rf "$2"; exec /usr/bin/open -n "$1"', app, old);
  } else if (kind === 'appimage') {
    const app = process.env.APPIMAGE, fresh = path.join(path.dirname(app), '.DiscSync-new.AppImage');
    try { await fs.promises.copyFile(file, fresh); fs.chmodSync(fresh, 0o755); fs.renameSync(fresh, app); } catch (e) { fs.rmSync(fresh, { force: true }); throw e; }
    after('exec "$1"', app);
  } else if (kind === 'deb') { // asks for the password in the system's own window
    try { await run('pkexec', 'dpkg', '-i', file); } catch (e) { throw e.code === 126 || e.code === 127 ? Object.assign(e, { cancelled: true }) : e; }
    after('exec "$1"', process.execPath);
  } else throw new Error('This copy cannot update itself.');
}

module.exports = { newer, kindOf, fileFor, read, look, download, install, PAGE };
