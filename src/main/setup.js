// First-run setup (and "re-do the setup" from the tray): pick Bob or Noga, then name / keys / mail / teams.
// Writes config.json, makes the Desktop + Start-menu shortcuts and the "start with Windows" entry, then
// restarts into the assistant. Nothing here is sent anywhere except the optional Gemini-key check (to Google).
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { config, example, CONFIG_FILE, firstRun, packaged, ROOT, HOME } = require('./config');
const { PERSONAS } = require('./persona');

// teams you can tick (ESPN ids checked against ESPN's API); the first three are the ones in config.example.json
const EXTRA_TEAMS = [
  { key: 'real', name: 'ريال مدريد', espnId: '86', short: 'RMA', jersey: { type: 'solid', colors: ['#f5f5f5'], trim: '#1b4d3e' }, newsQuery: 'ريال مدريد' },
  { key: 'liverpool', name: 'ليفربول', espnId: '364', short: 'LIV', jersey: { type: 'solid', colors: ['#d11317'], trim: '#ffffff' }, newsQuery: 'ليفربول' },
  { key: 'mancity', name: 'مانشستر سيتي', espnId: '382', short: 'MCI', jersey: { type: 'solid', colors: ['#99c5ea'], trim: '#1c2c5b' }, newsQuery: 'مانشستر سيتي' },
  { key: 'manutd', name: 'مانشستر يونايتد', espnId: '360', short: 'MUN', jersey: { type: 'solid', colors: ['#da020e'], trim: '#000000' }, newsQuery: 'مانشستر يونايتد' },
  { key: 'arsenal', name: 'أرسنال', espnId: '359', short: 'ARS', jersey: { type: 'solid', colors: ['#e20520'], trim: '#ffffff' }, newsQuery: 'أرسنال' },
  { key: 'chelsea', name: 'تشيلسي', espnId: '363', short: 'CHE', jersey: { type: 'solid', colors: ['#144992'], trim: '#ffffff' }, newsQuery: 'تشيلسي' },
  { key: 'bayern', name: 'بايرن ميونخ', espnId: '132', short: 'FCB', jersey: { type: 'solid', colors: ['#dc052d'], trim: '#ffffff' }, newsQuery: 'بايرن ميونخ' },
  { key: 'juve', name: 'يوفنتوس', espnId: '111', short: 'JUV', jersey: { type: 'stripes', colors: ['#000000', '#ffffff'], trim: '#e8a2b0' }, newsQuery: 'يوفنتوس' },
  { key: 'psg', name: 'باريس سان جيرمان', espnId: '160', short: 'PSG', jersey: { type: 'solid', colors: ['#011f68'], trim: '#da291c' }, newsQuery: 'باريس سان جيرمان' },
];
const allTeams = () => [...(example.football?.teams || []), ...EXTRA_TEAMS];

const iconFile = (id) => path.join(ROOT, 'assets', `${id}.ico`);

// Desktop + Start-menu shortcuts named after the assistant (only for the installed app)
function shortcuts(p, desktop) {
  if (!packaged) return;
  const places = [path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs')];
  if (desktop) places.push(app.getPath('desktop'));
  // only our own shortcuts are ever removed: the ones listed in shortcuts.txt (written below, read by the
  // uninstaller). A "Bob.lnk" made by something else - e.g. a copy running from the project folder - is left alone.
  const LIST = path.join(HOME, 'shortcuts.txt');
  const ours = fs.existsSync(LIST) ? fs.readFileSync(LIST, 'utf16le').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean) : [];
  for (const old of ours) { try { fs.unlinkSync(old); } catch {} }
  const made = [];
  for (const dir of places) {
    try {
      const file = path.join(dir, `${p.en}.lnk`);
      if (fs.existsSync(file) && !ours.includes(file)) continue; // someone else's shortcut with that name: keep it
      shell.writeShortcutLink(file, 'create', {
        target: process.execPath, cwd: path.dirname(process.execPath), icon: iconFile(p.id), iconIndex: 0,
        description: `${p.en} - personal assistant`, appUserModelId: 'com.bobnoga.app',
      });
      made.push(file);
    } catch (e) { console.warn('[setup] shortcut', dir, e.message); }
  }
  fs.writeFileSync(LIST, `﻿${made.join('\r\n')}\r\n`, 'utf16le'); // UTF-16 + BOM: the uninstaller reads it as-is
}
function autostart(on) {
  if (!packaged) return;
  app.setLoginItemSettings({ openAtLogin: Boolean(on), path: process.execPath, args: ['--startup'], name: 'BobNoga' });
}

// Updating used to remove our shortcuts and the "start with Windows" entry (the old uninstaller runs on every
// update). If the list of shortcuts is gone, that's what happened: put them back.
function repair() {
  if (!packaged || firstRun || fs.existsSync(path.join(HOME, 'shortcuts.txt'))) return;
  shortcuts(PERSONAS[config.persona] || PERSONAS.bob, true);
  autostart(true);
}

// what the form starts with: empty on a new install, your current values when you re-do the setup
// (passwords and keys are never sent to the page - an empty field means "keep the saved one")
function current() {
  const acc = config.email?.accounts || [];
  const gmail = acc.find((a) => /gmail/i.test(a.host || ''));
  const other = acc.find((a) => a !== gmail && a.host);
  return {
    fresh: firstRun,
    persona: config.persona || (firstRun ? '' : 'bob'),
    name: firstRun ? '' : config.owner?.name || '', gender: config.owner?.gender || 'm', city: config.owner?.city || 'Cairo',
    hasGemini: Boolean(config.gemini?.apiKey), hasClaude: Boolean(config.anthropic?.apiKey),
    gmail: gmail?.user || '', hasGmailPass: Boolean(gmail?.pass),
    other: other ? { label: other.label, host: other.host, user: other.user, hasPass: Boolean(other.pass) } : null,
    teams: firstRun ? [] : (config.football?.teams || []).map((t) => t.key),
    house: config.house?.on !== false,
    looks: { bob: PERSONAS.bob.appearance || example.appearance, noga: PERSONAS.noga.appearance },
    allTeams: allTeams().map((t) => ({ key: t.key, name: t.name, colors: t.jersey?.colors || [] })),
    // Noga's interests: what she follows in the morning instead of football
    loves: [
      { key: 'offers', icon: '🛍️', name: 'عروض السكين كير والجمال' }, { key: 'artOfDay', icon: '🖼️', name: 'لوحة اليوم' },
      ...PERSONAS.noga.defaults.interests.map((x) => ({ key: x.key, icon: x.icon, name: x.name })),
    ],
    lovesOn: firstRun || config.persona !== 'noga' ? null : [
      ...(config.offers?.on ? ['offers'] : []), ...(config.artOfDay ? ['artOfDay'] : []), ...(config.interests || []).map((x) => x.key),
    ],
    plants: config.plants?.on !== false,
  };
}

async function checkGemini(key) {
  try {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(12000) });
    if (r.ok) return { ok: true };
    const j = await r.json().catch(() => ({}));
    return { ok: false, error: j.error?.message || `HTTP ${r.status}` };
  } catch (e) { return { ok: false, error: e.message }; }
}

function save(f) {
  const old = fs.existsSync(CONFIG_FILE) ? JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')) : {};
  const p = PERSONAS[f.persona] || PERSONAS.bob;
  const keep = (v, prev) => (String(v || '').trim() ? String(v).trim() : prev || '');
  const oldAcc = old.email?.accounts || [];
  const oldGmail = oldAcc.find((a) => /gmail/i.test(a.host || '')) || {};
  const oldOther = oldAcc.find((a) => a !== oldGmail && a.host) || {};
  const accounts = [];
  if (f.gmail) accounts.push({ ...oldGmail, label: 'Gmail', host: 'imap.gmail.com', port: 993, user: f.gmail.trim(), pass: keep(f.gmailPass, oldGmail.pass) });
  if (f.other?.host && f.other?.user) accounts.push({ ...oldOther, label: f.other.label || f.other.user.split('@')[1] || 'Mail', host: f.other.host.trim(), port: 993, user: f.other.user.trim(), pass: keep(f.other.pass, oldOther.pass) });
  const picked = allTeams().filter((t) => (f.teams || []).includes(t.key));
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Cairo';
  const cfg = {
    ...old,
    persona: p.id,
    owner: { ...(old.owner || {}), name: f.name.trim(), nameAr: f.name.trim() === old.owner?.name ? old.owner.nameAr : undefined, gender: f.gender === 'f' ? 'f' : 'm', city: (f.city || 'Cairo').trim(), timezone: old.owner?.timezone || tz },
    gemini: { ...(old.gemini || {}), apiKey: keep(f.gemini, old.gemini?.apiKey) },
    anthropic: { ...(old.anthropic || {}), apiKey: keep(f.claude, old.anthropic?.apiKey) },
    voice: { ...(old.voice || {}), voiceName: p.voice },
    email: { ...(old.email || {}), accounts },
    football: { ...(old.football || {}), teams: picked },
    house: { ...(old.house || {}), on: f.house !== false },
  };
  if (p.id === 'noga') { // her interests instead of football
    const loves = new Set(f.loves || []);
    cfg.offers = { on: loves.has('offers') };
    cfg.artOfDay = loves.has('artOfDay');
    cfg.interests = p.defaults.interests.filter((x) => loves.has(x.key));
    cfg.plants = { ...(old.plants || {}), on: f.plants !== false, everyDays: old.plants?.everyDays || 3 };
    cfg.pets = 'ducks';
  } else for (const k of ['offers', 'artOfDay', 'interests', 'plants', 'pets']) delete cfg[k];
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2));
  shortcuts(p, f.desktop !== false);
  autostart(f.autostart !== false);
}

function run() {
  if (!app.requestSingleInstanceLock()) { app.quit(); return; }
  app.setAppUserModelId(packaged ? 'com.bobnoga.app' : 'com.bobnoga.dev');
  let win;
  ipcMain.handle('setup:info', () => current());
  ipcMain.handle('setup:check-gemini', (_e, key) => checkGemini(String(key || '').trim()));
  ipcMain.on('setup:open', (_e, url) => { if (/^https:\/\/(aistudio\.google\.com|myaccount\.google\.com|console\.anthropic\.com|support\.google\.com)\//.test(url)) shell.openExternal(url); });
  ipcMain.handle('setup:save', (_e, form) => {
    try { save(form); } catch (e) { return { error: e.message }; }
    setTimeout(() => { app.relaunch({ args: process.argv.slice(1).filter((a) => a !== '--setup') }); app.exit(0); }, 1800);
    return { ok: true };
  });
  ipcMain.on('setup:quit', () => app.quit());
  app.whenReady().then(() => {
    win = new BrowserWindow({
      width: 820, height: 640, resizable: false, maximizable: false, frame: false, backgroundColor: '#1d1a2e',
      icon: path.join(ROOT, 'assets', 'bob.png'), title: 'Bob & Noga - setup',
      webPreferences: { preload: path.join(__dirname, 'setup-preload.js'), contextIsolation: true, nodeIntegration: false },
    });
    win.loadFile(path.join(__dirname, '..', 'renderer', 'setup.html'));
  });
  app.on('window-all-closed', () => app.quit());
}

module.exports = { run, repair };
