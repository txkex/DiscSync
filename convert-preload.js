const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('bridge', { on: fn => ipcRenderer.on('convert', (_, j) => fn(j)), done: (id, data, error) => ipcRenderer.send('converted', id, data, error) });
