// Finds removable drives and ejects them, on Windows, macOS and Linux.
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const run = (cmd, args, timeout = 20000) => new Promise((ok, no) =>
  execFile(cmd, args, { windowsHide: true, timeout, maxBuffer: 1 << 24 }, (e, out, err) => e ? no(Object.assign(e, { err })) : ok(out)));
const ps = cmd => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${cmd}`]);
const fsName = f => ({ exfat: 'exFAT', msdos: 'FAT32', vfat: 'FAT32' })[String(f).toLowerCase()] || f || '';
const TEST = !!process.env.DISCSYNC_TEST_DISK; // lets the automatic checks use a disk image as the card

// `watch` is a cheap check that runs every few seconds; `list` is slower and only runs when a drive comes or goes.
const windows = {
  async watch() {
    const up = await Promise.all('DEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(l => fs.promises.access(`${l}:\\`).then(() => l, () => '')));
    return up.join('');
  },
  async list() {
    const out = await ps("ConvertTo-Json -Compress @(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=2' | Where-Object Size | Select-Object DeviceID,VolumeName,VolumeSerialNumber,FileSystem,Size,FreeSpace)");
    const list = JSON.parse(out.trim() || '[]');
    return (Array.isArray(list) ? list : [list]).map(d => ({
      root: d.DeviceID + '\\', letter: d.DeviceID, serial: d.VolumeSerialNumber || d.DeviceID, label: d.VolumeName || '',
      fs: d.FileSystem, size: Number(d.Size), free: Number(d.FreeSpace),
    }));
  },
  async eject({ letter }) {
    if (!/^[A-Z]:$/.test(letter)) throw new Error('Nothing to eject');
    await ps(`(New-Object -ComObject Shell.Application).Namespace(17).ParseName('${letter}').InvokeVerb('Eject'); Start-Sleep 3`);
  },
};

// One volume as `diskutil info -plist` describes it.
function macDrive(d) {
  const f = String(d.FilesystemType || '').toLowerCase(), image = d.BusProtocol === 'Disk Image';
  const outside = d.RemovableMedia || (d.RemovableMediaOrExternalDevice && ['exfat', 'msdos'].includes(f));
  if (!d.MountPoint || (image ? !TEST : !outside)) return null;
  return { root: d.MountPoint, letter: '', serial: d.VolumeUUID || `${d.VolumeName}-${d.TotalSize}`, label: d.VolumeName || '', fs: fsName(f), size: d.TotalSize, free: d.FreeSpace || 0, dev: d.DeviceIdentifier };
}
const mac = {
  watch: async () => (await fs.promises.readdir('/Volumes')).sort().join('/'),
  async list() {
    const names = (await fs.promises.readdir('/Volumes', { withFileTypes: true })).filter(e => e.isDirectory() && !e.name.startsWith('.'));
    const all = await Promise.all(names.map(e => run('/bin/sh', ['-c', 'diskutil info -plist "$1" | plutil -convert json -o - -', 'sh', path.join('/Volumes', e.name)]).then(o => macDrive(JSON.parse(o)), () => null)));
    return all.filter(Boolean);
  },
  eject: d => run('diskutil', ['eject', d.dev]),
};

// Mounted removable drives in `lsblk` output. A partition takes after the drive it is on.
function linuxDrives(json) {
  const out = [], yes = v => v === true || v === '1' || v === 1;
  const walk = (list, up) => { for (const d of list || []) {
    const outside = up.outside || yes(d.rm) || yes(d.hotplug) || d.tran === 'usb' || (TEST && d.type === 'loop' && /fat$/.test(d.fstype || '')), disk = up.disk || d.path;
    if (outside && d.mountpoint?.startsWith('/') && !/^\/($|boot|snap|var|usr|home$)/.test(d.mountpoint)) out.push({ root: d.mountpoint, letter: '', serial: d.uuid || d.path, label: d.label || '', fs: fsName(d.fstype), size: Number(d.size), free: Number(d.fsavail) || 0, dev: d.path, disk });
    walk(d.children, { outside, disk });
  } };
  walk(JSON.parse(json).blockdevices, {}); return out;
}
const linux = {
  watch: async () => (await fs.promises.readFile('/proc/self/mounts', 'utf8')).split('\n').filter(l => l.startsWith('/dev/')).map(l => l.split(' ').slice(0, 2).join(' ')).join('\n'),
  list: async () => linuxDrives(await run('lsblk', ['-J', '-b', '-o', 'NAME,PATH,TYPE,MOUNTPOINT,LABEL,UUID,FSTYPE,SIZE,FSAVAIL,RM,HOTPLUG,TRAN'])),
  async eject(d) {
    try { await run('udisksctl', ['unmount', '--no-user-interaction', '-b', d.dev]); }
    catch (e) { if (e.code !== 'ENOENT') throw e; await run('umount', [d.root]); } // no udisks here
    await run('udisksctl', ['power-off', '--no-user-interaction', '-b', d.disk]).catch(() => {}); // card readers can't; unmounted is enough
  },
};

const here = { win32: windows, darwin: mac }[process.platform] || linux, fake = process.env.DISCSYNC_FAKE_DEVICE;
async function watch() { return fake ? String(fs.existsSync(fake)) : here.watch(); }
async function listRemovable() {
  if (!fake) return here.list();
  if (!fs.existsSync(fake)) return [];
  const s = fs.statfsSync(fake);
  return [{ root: fake, letter: '', serial: 'TESTCARD', label: 'DISC', fs: 'exFAT', size: s.blocks * s.bsize, free: s.bavail * s.bsize }];
}
async function eject(d) {
  if (fake) throw new Error('Nothing to eject');
  const gone = async () => !(await here.list()).some(x => x.serial === d.serial);
  const inUse = new Error('The Disc is still in use. Close anything that has it open and try again.');
  try { await here.eject(d); } catch (e) { if (e.message === 'Nothing to eject') throw e; throw inUse; }
  if (process.platform === 'win32') {
    for (let i = 0; i < 12; i++) { if (!fs.existsSync(d.root)) return; await new Promise(r => setTimeout(r, 500)); }
    throw inUse;
  }
  if (!(await gone())) throw inUse;
}

module.exports = { watch, listRemovable, eject, macDrive, linuxDrives };
