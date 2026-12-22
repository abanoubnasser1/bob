const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('setup', {
  info: () => ipcRenderer.invoke('setup:info'),
  checkGemini: (key) => ipcRenderer.invoke('setup:check-gemini', key),
  save: (form) => ipcRenderer.invoke('setup:save', form),
  open: (url) => ipcRenderer.send('setup:open', url),
  quit: () => ipcRenderer.send('setup:quit'),
});
