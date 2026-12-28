// Builds the app for the system this runs on, into dist (or OUT). On macOS and Linux it also makes the installers.
const path = require('path'), fs = require('fs'), { execFileSync } = require('child_process');
const root = path.join(__dirname, '..'), out = process.env.OUT || path.join(root, 'dist'), { version, description, homepage } = require('../package.json');
const run = (c, ...a) => execFileSync(c, a, { stdio: 'inherit' });
const os = process.platform, arch = process.env.ARCH || process.arch;
(async () => {
  const { packager } = await import('@electron/packager');
  fs.mkdirSync(out, { recursive: true });
  const extra = {
    win32: { icon: path.join(root, 'ui/icon.ico'), extraResource: [path.join(root, 'ui/icon.ico')] },
    darwin: { icon: path.join(out, 'icon.icns'), appBundleId: 'io.github.txkex.discsync', appCategoryType: 'public.app-category.music', darwinDarkModeSupport: true, extendInfo: { NSRemovableVolumesUsageDescription: 'DiscSync copies your music to the Disc.' } },
    linux: { executableName: 'discsync' },
  }[os];
  if (os === 'darwin') {
    const set = path.join(out, 'icon.iconset'); fs.mkdirSync(set, { recursive: true });
    for (const s of [16, 32, 128, 256, 512]) for (const x of s === 512 ? [1] : [1, 2]) run('sips', '-z', String(s * x), String(s * x), path.join(root, 'ui/icon.png'), '--out', path.join(set, `icon_${s}x${s}${x === 2 ? '@2x' : ''}.png`));
    run('iconutil', '-c', 'icns', set, '-o', extra.icon);
  }
  const [dir] = await packager({ dir: root, name: 'DiscSync', platform: os, arch, out, overwrite: true, prune: true, ignore: [/^\/(dist|test|scripts|docs|\.git[^\/]*)($|\/)/], ...extra });
  if (os === 'darwin') {
    const app = path.join(dir, 'DiscSync.app'), stage = path.join(out, 'dmg');
    run('codesign', '--force', '--deep', '--sign', '-', app); // Apple silicon only runs signed code; this is a local signature
    fs.rmSync(stage, { recursive: true, force: true }); fs.mkdirSync(stage); run('ditto', app, path.join(stage, 'DiscSync.app')); fs.symlinkSync('/Applications', path.join(stage, 'Applications'));
    run('hdiutil', 'create', '-volname', 'DiscSync', '-srcfolder', stage, '-ov', '-format', 'UDZO', path.join(out, `DiscSync-macOS-${arch === 'arm64' ? 'AppleSilicon' : 'Intel'}.dmg`));
  }
  if (os === 'linux') {
    fs.chmodSync(dir, 0o755); // it starts as a private temp folder, which other users could not open once installed
    run('tar', '-czf', path.join(out, 'DiscSync-Linux-x64.tar.gz'), '-C', out, path.basename(dir));
    const deb = path.join(out, 'deb'), at = (...p) => { const f = path.join(deb, ...p); fs.mkdirSync(path.dirname(f), { recursive: true }); return f; };
    fs.rmSync(deb, { recursive: true, force: true });
    run('cp', '-a', dir, at('opt/DiscSync')); fs.chmodSync(at('opt/DiscSync/chrome-sandbox'), 0o4755); // what Chromium's sandbox needs
    fs.symlinkSync('/opt/DiscSync/discsync', at('usr/bin/discsync'));
    fs.copyFileSync(path.join(root, 'ui/icon.png'), at('usr/share/icons/hicolor/512x512/apps/discsync.png'));
    fs.writeFileSync(at('usr/share/applications/discsync.desktop'), `[Desktop Entry]\nType=Application\nName=DiscSync\nComment=${description}\nExec=discsync\nIcon=discsync\nCategories=AudioVideo;Audio;\nStartupWMClass=DiscSync\n`);
    const kb = execFileSync('du', ['-sk', deb]).toString().split('\t')[0];
    fs.writeFileSync(at('DEBIAN/control'), `Package: discsync\nVersion: ${version}\nArchitecture: amd64\nMaintainer: txkex <84872863+txkex@users.noreply.github.com>\nInstalled-Size: ${kb}\nSection: sound\nPriority: optional\nHomepage: ${homepage}\nDepends: libgtk-3-0 | libgtk-3-0t64, libnss3, libgbm1, libasound2 | libasound2t64, util-linux\nRecommends: udisks2\nDescription: ${description}\n`);
    run('dpkg-deb', '--root-owner-group', '--build', deb, path.join(out, 'DiscSync-Linux-x64.deb'));
  }
  console.log(dir);
})().catch(e => { console.error(e); process.exit(1); });
