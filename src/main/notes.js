// Sticky notes: each note is its own small frameless window on the desktop.
// Saved in data/state.json ("notes") - text, colour, position, size, pinned (always on top).
const { BrowserWindow, ipcMain, screen } = require('electron');
const path = require('path');
const { store } = require('./config');

const wins = new Map(); // id -> BrowserWindow
let onChange = null;     // main sets this to refresh the notes list in Bob's menu
const setOnChange = (fn) => { onChange = fn; };
const COLORS = ['#fff3a3', '#ffc9de', '#c8f0c2', '#bfe3ff', '#e2d4ff'];

const all = () => store.get('notes') || [];
const save = (list) => store.set('notes', list);
const get = (id) => all().find((n) => n.id === id);
function update(id, patch) {
  save(all().map((n) => (n.id === id ? { ...n, ...patch, at: Date.now() } : n)));
}

function open(note) {
  if (wins.has(note.id)) { wins.get(note.id).show(); return; }
  const win = new BrowserWindow({
    x: note.x, y: note.y, width: note.w || 230, height: note.h || 210, minWidth: 160, minHeight: 120,
    frame: false, transparent: true, resizable: true, skipTaskbar: true, alwaysOnTop: Boolean(note.pinned),
    backgroundColor: '#00000000', hasShadow: true, show: false, title: 'Bob note',
    webPreferences: { preload: path.join(__dirname, 'note-preload.js'), contextIsolation: true, nodeIntegration: false, additionalArguments: [`--note-id=${note.id}`] },
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'note.html'));
  win.once('ready-to-show', () => win.show());
  const remember = () => { if (!win.isDestroyed()) { const b = win.getBounds(); update(note.id, { x: b.x, y: b.y, w: b.width, h: b.height }); } };
  win.on('moved', remember); win.on('resized', remember);
  win.on('closed', () => { wins.delete(note.id); onChange?.(); });
  onChange?.();
  wins.set(note.id, win);
}

let home = () => screen.getPrimaryDisplay(); // new notes open on Bob's screen
function create(text = '') {
  const { workArea: wa } = home();
  const n = all().length;
  const note = {
    id: `n${Date.now().toString(36)}`, text, color: COLORS[n % COLORS.length], pinned: false,
    x: wa.x + wa.width - 260 - (n % 5) * 24, y: wa.y + 40 + (n % 5) * 24, w: 230, h: 210, at: Date.now(),
  };
  save([...all(), note]);
  open(note);
  onChange?.();
  return note;
}

// Notes stay where they were: open ones come back on start, hidden ones stay in the list.
function restore() { for (const n of all()) if (!n.hidden) open(n); }
function show(id) { const n = get(id); if (!n) return; update(id, { hidden: false }); open(n); wins.get(id)?.focus(); }
function hide(id) { update(id, { hidden: true }); wins.get(id)?.close(); }
function showAll() { for (const n of all()) show(n.id); }
function hideAll() { for (const n of all()) hide(n.id); }
function remove(id) { save(all().filter((n) => n.id !== id)); wins.get(id)?.close(); }
// for the notes list in Bob's menu
const list = () => all().slice().sort((a, b) => (b.at || 0) - (a.at || 0))
  .map((n) => ({ id: n.id, color: n.color, text: n.text || '', at: n.at, open: wins.has(n.id), pinned: Boolean(n.pinned) }));

ipcMain.handle('note:get', (e) => get(idOf(e)));
ipcMain.on('note:update', (e, patch) => {
  const id = idOf(e); const allowed = {};
  for (const k of ['text', 'color', 'pinned']) if (k in patch) allowed[k] = patch[k];
  update(id, allowed);
  if ('pinned' in allowed) wins.get(id)?.setAlwaysOnTop(Boolean(allowed.pinned));
});
ipcMain.on('note:new', () => create());
ipcMain.on('note:hide', (e) => hide(idOf(e)));
ipcMain.on('note:delete', (e) => {
  const id = idOf(e);
  save(all().filter((n) => n.id !== id));
  wins.get(id)?.close();
});
function idOf(e) { for (const [id, w] of wins) if (w.webContents === e.sender) return id; return null; }

module.exports = { setHome: (fn) => { home = fn; }, setOnChange, create, restore, show, hide, showAll, hideAll, remove, list, all, COLORS };
