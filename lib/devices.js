const { execFile } = require('child_process');
const fs = require('fs');

const ps = (cmd, timeout = 20000) => new Promise((ok, no) =>
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${cmd}`],
    { windowsHide: true, timeout }, (e, out) => e ? no(e) : ok(out)));

// Cheap check that runs every few seconds; the slower query only runs when a drive comes or goes.
async function letters() {
  const all = 'DEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  const up = await Promise.all(all.map(l => fs.promises.access(`${l}:\\`).then(() => l, () => '')));
  return up.join('');
}

async function listRemovable() {
  const fake = process.env.DISCSYNC_FAKE_DEVICE;
  if (fake) {
    if (!fs.existsSync(fake)) return [];
    const s = fs.statfsSync(fake);
    return [{ root: fake, letter: '', serial: 'TESTCARD', label: 'DISC', fs: 'exFAT', size: s.blocks * s.bsize, free: s.bavail * s.bsize }];
  }
  const out = await ps("ConvertTo-Json -Compress @(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=2' | Where-Object Size | Select-Object DeviceID,VolumeName,VolumeSerialNumber,FileSystem,Size,FreeSpace)");
  const list = JSON.parse(out.trim() || '[]');
  return (Array.isArray(list) ? list : [list]).map(d => ({
    root: d.DeviceID + '\\', letter: d.DeviceID, serial: d.VolumeSerialNumber || d.DeviceID, label: d.VolumeName || '',
    fs: d.FileSystem, size: Number(d.Size), free: Number(d.FreeSpace),
  }));
}

async function eject(letter) {
  if (!/^[A-Z]:$/.test(letter)) throw new Error('Nothing to eject');
  await ps(`(New-Object -ComObject Shell.Application).Namespace(17).ParseName('${letter}').InvokeVerb('Eject'); Start-Sleep 3`);
  for (let i = 0; i < 12; i++) {
    if (!fs.existsSync(letter + '\\')) return;
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error('Windows is still using the Disc. Close anything that has it open and try again.');
}

module.exports = { letters, listRemovable, eject };
