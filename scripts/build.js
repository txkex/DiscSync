// Builds the app for the system this runs on, into dist (or OUT). On macOS and Linux it also makes the installers.
// On Windows the installer is only made with INSTALLER=1, since it needs an extra download.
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
  if (os === 'win32' && process.env.INSTALLER) {
    const conf = path.join(out, 'installer.json'), nsh = path.join(out, 'installer.nsh');
    // Uninstalling also stops it from opening at sign-in. Updating keeps that setting.
    fs.writeFileSync(nsh, '!macro customUnInstall\n  ${ifNot} ${isUpdated}\n    DeleteRegValue HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Run" "DiscSync.App"\n  ${endIf}\n!macroend\n');
    fs.writeFileSync(conf, JSON.stringify({ appId: 'DiscSync.App', productName: 'DiscSync', directories: { output: path.join(out, 'installer') }, win: { target: 'nsis', icon: path.join(root, 'ui/icon.ico') }, publish: null,
      nsis: { oneClick: true, perMachine: false, createDesktopShortcut: false, shortcutName: 'DiscSync', uninstallDisplayName: 'DiscSync', artifactName: 'DiscSync-Windows-x64.exe', include: nsh, differentialPackage: false } }));
    execFileSync(`npx --yes electron-builder@26.18.0 --win nsis --x64 --prepackaged "${dir}" --config "${conf}"`, { stdio: 'inherit', shell: true, cwd: root });
    fs.renameSync(path.join(out, 'installer/DiscSync-Windows-x64.exe'), path.join(out, 'DiscSync-Windows-x64.exe'));
  }
  if (os === 'darwin') {
    const app = path.join(dir, 'DiscSync.app'), stage = path.join(out, 'dmg');
    run('codesign', '--force', '--deep', '--sign', '-', app); // Apple silicon only runs signed code; this is a local signature
    fs.rmSync(stage, { recursive: true, force: true }); fs.mkdirSync(stage); run('ditto', app, path.join(stage, 'DiscSync.app')); fs.symlinkSync('/Applications', path.join(stage, 'Applications'));
    run('hdiutil', 'create', '-volname', 'DiscSync', '-srcfolder', stage, '-ov', '-format', 'UDZO', path.join(out, `DiscSync-macOS-${arch === 'arm64' ? 'AppleSilicon' : 'Intel'}.dmg`));
  }
  if (os === 'linux') {
    fs.chmodSync(dir, 0o755); // it starts as a private temp folder, which other users could not open once installed
    const deb = path.join(out, 'deb'), at = (...p) => { const f = path.join(deb, ...p); fs.mkdirSync(path.dirname(f), { recursive: true }); return f; };
    fs.rmSync(deb, { recursive: true, force: true });
    run('cp', '-a', dir, at('opt/DiscSync')); fs.chmodSync(at('opt/DiscSync/chrome-sandbox'), 0o4755); // what Chromium's sandbox needs
    fs.symlinkSync('/opt/DiscSync/discsync', at('usr/bin/discsync'));
    fs.copyFileSync(path.join(root, 'ui/icon.png'), at('usr/share/icons/hicolor/512x512/apps/discsync.png'));
    const entry = `[Desktop Entry]\nType=Application\nName=DiscSync\nComment=${description}\nExec=discsync\nIcon=discsync\nCategories=AudioVideo;Audio;\nStartupWMClass=DiscSync\n`;
    fs.writeFileSync(at('usr/share/applications/discsync.desktop'), entry);
    const kb = execFileSync('du', ['-sk', deb]).toString().split('\t')[0];
    fs.writeFileSync(at('DEBIAN/control'), `Package: discsync\nVersion: ${version}\nArchitecture: amd64\nMaintainer: txkex <84872863+txkex@users.noreply.github.com>\nInstalled-Size: ${kb}\nSection: sound\nPriority: optional\nHomepage: ${homepage}\nDepends: libgtk-3-0 | libgtk-3-0t64, libnss3, libgbm1, libasound2 | libasound2t64, util-linux\nRecommends: udisks2, pkexec | policykit-1\nDescription: ${description}\n`);
    run('dpkg-deb', '--root-owner-group', '--build', deb, path.join(out, 'DiscSync-Linux-x64.deb'));
    // The AppImage: one file that runs on most Linux systems. APPIMAGETOOL and APPIMAGE_RUNTIME point at the downloaded tools.
    if (process.env.APPIMAGETOOL) {
      const img = path.join(out, 'DiscSync.AppDir'); fs.rmSync(img, { recursive: true, force: true }); fs.mkdirSync(img); run('cp', '-a', dir, path.join(img, 'app'));
      fs.writeFileSync(path.join(img, 'discsync.desktop'), entry); fs.copyFileSync(path.join(root, 'ui/icon.png'), path.join(img, 'discsync.png'));
      // Some systems, Ubuntu among them, don't let an AppImage set up Chromium's sandbox. Only there it runs without.
      fs.writeFileSync(path.join(img, 'AppRun'), `#!/bin/sh
here=$(dirname "$(readlink -f "$0")")
if [ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null)" = 1 ] || ! unshare -Ur true 2>/dev/null; then set -- --no-sandbox "$@"; fi
exec "$here/app/discsync" "$@"
`, { mode: 0o755 });
      execFileSync(process.env.APPIMAGETOOL, ['--appimage-extract-and-run', '--runtime-file', process.env.APPIMAGE_RUNTIME, img, path.join(out, 'DiscSync-Linux-x64.AppImage')], { stdio: 'inherit', env: { ...process.env, ARCH: 'x86_64', VERSION: version } });
    }
  }
  console.log(dir);
})().catch(e => { console.error(e); process.exit(1); });
