const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('note', {
  get: () => ipcRenderer.invoke('note:get'),
  update: (patch) => ipcRenderer.send('note:update', patch),
  create: () => ipcRenderer.send('note:new'),
  remove: () => ipcRenderer.send('note:delete'),
  hide: () => ipcRenderer.send('note:hide'),
});
