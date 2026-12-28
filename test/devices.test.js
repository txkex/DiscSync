const { test } = require('node:test');
const assert = require('node:assert');
const D = require('../lib/devices'), Text = require('../lib/text');
test('Linux: finds the card through its drive, and nothing built in', () => {
  const l = D.linuxDrives(JSON.stringify({ blockdevices: [
    { path: '/dev/nvme0n1', rm: false, hotplug: false, tran: 'nvme', children: [{ path: '/dev/nvme0n1p2', mountpoint: '/', fstype: 'ext4', size: 9 }, { path: '/dev/nvme0n1p3', mountpoint: '/data', fstype: 'ext4', size: 9 }] },
    { path: '/dev/sda', rm: true, hotplug: true, tran: 'usb', children: [{ path: '/dev/sda1', rm: true, mountpoint: '/media/me/DISC', label: 'DISC', uuid: '4A21-0000', fstype: 'exfat', size: 1000, fsavail: '400' }] },
    { path: '/dev/sdb', rm: '1', mountpoint: null, fstype: 'vfat', size: 5 }] }));
  assert.deepEqual(l, [{ root: '/media/me/DISC', letter: '', serial: '4A21-0000', label: 'DISC', fs: 'exFAT', size: 1000, free: 400, dev: '/dev/sda1', disk: '/dev/sda' }]);
});
test('macOS: finds cards, not built-in disks or disk images', () => {
  const card = { MountPoint: '/Volumes/DISC', FilesystemType: 'exfat', RemovableMedia: true, BusProtocol: 'USB', VolumeName: 'DISC', VolumeUUID: 'U', TotalSize: 10, FreeSpace: 4, DeviceIdentifier: 'disk4s1' };
  assert.deepEqual(D.macDrive(card), { root: '/Volumes/DISC', letter: '', serial: 'U', label: 'DISC', fs: 'exFAT', size: 10, free: 4, dev: 'disk4s1' });
  assert.equal(D.macDrive({ ...card, RemovableMedia: false, FilesystemType: 'apfs' }), null);
  assert.equal(D.macDrive({ ...card, BusProtocol: 'Disk Image' }), null);
  assert.equal(D.macDrive({ ...card, RemovableMedia: false, RemovableMediaOrExternalDevice: true }).fs, 'exFAT');
});
test('names the card cannot hold are cleaned, others are left alone', () => {
  assert.equal(Text.cardPath('AC/DC: Live?/01 "Who" <a>.flac'), 'AC/DC_ Live_/01 _Who_ _a_.flac');
  assert.equal(Text.cardPath('Etc./Wait... /b.flac'), 'Etc_/Wait____/b.flac'); assert.equal(Text.cardPath('Björk/Post/01 Army of Me.flac'), 'Björk/Post/01 Army of Me.flac');
});
