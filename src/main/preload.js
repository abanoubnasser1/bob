const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bob', {
  config: () => ipcRenderer.invoke('bob:config'),
  ask: (text) => ipcRenderer.invoke('bob:ask', text),
  action: (a) => ipcRenderer.invoke('bob:action', a),
  briefing: () => ipcRenderer.invoke('bob:briefing'),
  dictated: (wav) => ipcRenderer.invoke('bob:dictated', wav),
  dictateCancel: () => ipcRenderer.send('bob:dictate-cancel'),
  speakText: (text) => ipcRenderer.invoke('bob:speak-text', text),
  speakBriefing: (pages) => ipcRenderer.invoke('bob:speak-briefing', pages),
  briefingPart: (key, i) => ipcRenderer.invoke('bob:briefing-part', key, i),
  player: (cmd, value) => ipcRenderer.invoke('bob:player', { cmd, value }),
  notes: (cmd, id) => ipcRenderer.invoke('bob:notes', { cmd, id }),
  settings: (key, value) => ipcRenderer.invoke('bob:settings', { key, value }),
  app: (cmd) => ipcRenderer.send('bob:app', cmd),
  queue: () => ipcRenderer.invoke('bob:queue'),
  lyrics: (track) => ipcRenderer.invoke('bob:lyrics', track),
  screen: (cmd, hwnd, q) => ipcRenderer.invoke('bob:screen', { cmd, hwnd, q }),
  search: (kind, q) => ipcRenderer.invoke('bob:search', { kind, q }),
  openItem: (item) => ipcRenderer.invoke('bob:open-item', item),
  voice: (cmd) => ipcRenderer.invoke('bob:voice', cmd),
  voiceAudio: (b64) => ipcRenderer.send('bob:voice-audio', b64),
  voiceEnd: () => ipcRenderer.send('bob:voice-end'),
  voiceDone: () => ipcRenderer.send('bob:voice-done'),
  interactive: (on) => ipcRenderer.send('bob:interactive', on),
  embedState: (m) => ipcRenderer.send('bob:embed-state', m),
  open: (url) => ipcRenderer.send('bob:open', url),
  wallpaper: (url, key) => ipcRenderer.invoke('bob:wallpaper', { url, key }),
  play: (state) => ipcRenderer.invoke('bob:play', state),
  quiz: (cmd, value) => ipcRenderer.invoke('bob:quiz', { cmd, value }),
  weather: () => ipcRenderer.invoke('bob:weather'),
  on: (channel, fn) => {
    const allowed = ['bob:say', 'bob:match', 'bob:music', 'bob:gaming', 'bob:click', 'bob:blur', 'bob:cursor', 'bob:focus', 'bob:notes', 'bob:drink', 'bob:voice', 'bob:desktop', 'bob:house-cfg', 'bob:goal', 'bob:clip', 'bob:speak', 'bob:dictate', 'bob:read', 'bob:fresh', 'bob:game', 'bob:typing', 'bob:moved', 'bob:embed'];
    if (allowed.includes(channel)) ipcRenderer.on(channel, (_e, data) => fn(data));
  },
});
