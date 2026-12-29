const { contextBridge, ipcRenderer } = require('electron');
const call = name => (...a) => ipcRenderer.invoke(name, ...a);
const names = ['state', 'tracks', 'addFolder', 'removeFolder', 'rescan', 'setupDisc', 'updateDisc', 'forgetDisc', 'sync', 'stop', 'eject', 'savePlaylists', 'setOption', 'reveal', 'stats', 'favorite', 'played', 'lyrics', 'importPlaylist', 'scanCovers', 'choose', 'stopLyrics', 'backup', 'restore', 'sound', 'checkUpdate', 'installUpdate', 'stopUpdate', 'releaseNotes', 'tidy', 'tidySet', 'tidyDups', 'tidyLyrics'];
contextBridge.exposeInMainWorld('api', {
  platform: process.platform,
  ...Object.fromEntries(names.map(n => [n, call(n)])),
  on: (ch, fn) => { if (['state', 'tracks', 'progress', 'stats'].includes(ch)) ipcRenderer.on(ch, (_, d) => fn(d)); },
});
