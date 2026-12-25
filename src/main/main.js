const { app, BrowserWindow, ipcMain, screen, shell, Tray, Menu, session, desktopCapturer, Notification, globalShortcut, clipboard, powerMonitor } = require('electron');
const path = require('path');
const { config, store, who, ownerName, you, CONFIG_FILE, packaged } = require('./config');
const briefing = require('./briefing');
const reminders = require('./services/reminders');
const memory = require('./services/memory');
const pchealth = require('./services/pchealth');
const writer = require('./services/writer');
const keys = require('./services/keys');

// A dropped connection somewhere (mail server, Gemini, Spotify...) must not pop an error dialog and
// kill Bob: log network errors and keep going. Anything else still shows up as a real crash.
const NET_ERR = /^(ECONNRESET|ETIMEDOUT|EPIPE|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ECONNABORTED|ERR_SSL_|UND_ERR_)/;
const isNetErr = (e) => NET_ERR.test(String(e?.code || '')) || /socket hang up|ECONNRESET|network|TLS|aborted/i.test(String(e?.message || ''));
process.on('uncaughtException', (e) => {
  if (isNetErr(e)) { console.warn('[net] ignored:', e.code || e.message); return; }
  console.error('[crash]', e);
  require('electron').dialog.showErrorBox(`${who.en} - error`, String(e?.stack || e));
});
process.on('unhandledRejection', (e) => console.warn('[unhandled]', e?.code || e?.message || e));
const football = require('./services/football');
const brain = require('./services/brain');
const email = require('./services/email');
const spotify = require('./services/spotify');
const music = require('./services/music');
const gaming = require('./services/gaming');
const vibe = require('./services/vibe');
const freegames = require('./services/freegames');
const focus = require('./services/focus');
const subs = require('./services/subs');
const weekly = require('./services/weekly');
const notes = require('./notes');
const settings = require('./settings');
const voice = require('./services/voice');
const search = require('./services/search');
const screenWatch = require('./services/screen');
const wallpaper = require('./services/wallpaper');
const weather = require('./services/weather');
const updater = require('./services/updater');

app.setName(who.en);
app.setAppUserModelId(packaged ? 'com.bobnoga.app' : 'com.bobnoga.dev');
if (!app.requestSingleInstanceLock()) app.quit();
// Clicking the shortcut while Bob is already running just brings him back.
app.on('second-instance', () => { if (win) { win.showInactive(); say('أنا هنا أهو 👋'); } });

const ICON = path.join(__dirname, '..', '..', 'assets', `${who.id}.png`);
const STARTUP = process.argv.includes('--startup'); // launched by the Windows Startup shortcut
// transparent + click-through, tall enough for menu + player + bubble stacked on top of each other
const winHeight = (wa) => wa.height; // full height: Bob's house fills the screen (the window is see-through + click-through)
let win, tray;
const send = (ch, data) => win && !win.isDestroyed() && win.webContents.send(ch, data);
music.init(send);
const say = (pages, opts = {}) => send('bob:say', { pages: [].concat(pages).map((p) => (typeof p === 'string' ? { text: p } : p)), ...opts });

// Messages he starts by himself (mail, water, goals...). They never push away what you're reading: they wait in
// line, and stay in the list of messages. While it's quiet (focus, a game, "leave me for an hour") they're only kept.
// urgent: your own reminders, the battery - they always get through. low: only kept. ping: skipped when it's quiet.
const quietNow = () => (gaming.active ? 'gaming' : Date.now() < (store.get('quietUntil') || 0) ? 'hour' : focus.state?.phase === 'focus' ? 'focus' : null);
const quietState = () => ({ reason: quietNow(), until: store.get('quietUntil') || 0 });
function notify(pages, { level = 'normal', mood, voice } = {}) {
  const q = quietNow();
  if (level === 'ping' && q) return;
  const keep = level === 'low' || (level === 'urgent' ? q === 'gaming' : Boolean(q)); // in a game he's hidden: an urgent one is said, and waits
  if (voice && level !== 'low' && (!q || level === 'urgent')) speak(voice, level === 'urgent');
  say(pages, { mood: keep ? undefined : mood, notice: level, keep });
}
let lastQuiet = '';
function checkQuiet() { // tell the window when it starts / ends
  const s = quietState(), k = `${s.reason}${s.reason === 'hour' ? s.until : ''}`;
  if (k !== lastQuiet) { lastQuiet = k; send('bob:quiet', s); }
}
setInterval(checkQuiet, 5000);

// Bob's screen: the one picked in the settings while it's plugged in, otherwise the primary one
const bobDisplay = () => screen.getAllDisplays().find((d) => d.id === settings.get('screen')) || screen.getPrimaryDisplay();
const bobCorner = () => { const r = screen.dipToScreenRect(null, bobDisplay().bounds); return { x: r.x, y: r.y }; }; // in real pixels
screenWatch.where = bobCorner;
wallpaper.setWhere(bobCorner);
notes.setHome(bobDisplay);
// for the settings menu, left to right; empty with one screen
function screenChoices() {
  const all = screen.getAllDisplays(), main = screen.getPrimaryDisplay().id;
  if (all.length < 2) return [];
  return all.sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y).map((d, i) => ({ id: d.id === main ? 0 : d.id, label: d.id === main ? `${i + 1} (الأساسية)` : String(i + 1) }));
}
let moveHome = () => {}; // set by createWindow: go to the chosen screen now

function createWindow() {
  const { workArea } = bobDisplay();
  win = new BrowserWindow({
    x: workArea.x, y: workArea.y + workArea.height - winHeight(workArea), width: workArea.width, height: winHeight(workArea),
    transparent: true, frame: false, resizable: false, skipTaskbar: true, hasShadow: false,
    alwaysOnTop: true, focusable: true, show: false, backgroundColor: '#00000000', icon: ICON,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true, { forward: true });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.showInactive());
  // renderer errors -> data/renderer.log (helps when a click does nothing)
  win.webContents.on('console-message', (_e, level, message, line, source) => {
    if (level < 3) return;
    try { require('fs').appendFileSync(path.join(require('./config').DATA_DIR, 'renderer.log'), `${new Date().toISOString()} ${message} (${path.basename(source || '')}:${line})\n`); } catch {}
  });
  // keep the window glued to the whole work area. Windows sometimes shrinks / moves it (network drops, sleep,
  // display changes) and then Bob floats mid-screen and the house's live bits drift off the wallpaper.
  const fit = () => {
    if (!win || win.isDestroyed()) return;
    const { workArea: w } = bobDisplay();
    const want = { x: w.x, y: w.y + w.height - winHeight(w), width: w.width, height: winHeight(w) };
    const b = win.getBounds();
    if (['x', 'y', 'width', 'height'].every((k) => Math.abs(b[k] - want[k]) <= 2)) return;
    win.setResizable(true); win.setBounds(want); win.setResizable(false);
    send('bob:moved'); // the renderer redraws the wallpaper for the new spot
  };
  screen.on('display-metrics-changed', () => { fit(); setTimeout(fit, 1500); setTimeout(() => send('bob:moved'), 2500); }); // scaling/resolution changed: re-layout even if the window didn't move
  screen.on('display-added', () => setTimeout(fit, 1500));
  screen.on('display-removed', () => setTimeout(fit, 1500));
  let wpTimer = null; // screens changed: keep the house on Bob's screen only
  const reWall = () => { clearTimeout(wpTimer); wpTimer = setTimeout(() => { if (settings.get('house') !== false) wallpaper.refresh(); }, 6000); };
  moveHome = () => { fit(); setTimeout(fit, 800); reWall(); };
  for (const ev of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(ev, reWall);
  win.on('moved', fit); win.on('resized', fit);
  setInterval(fit, 4000);
  // Drawn in one place, clickable in another: Chromium kept an old screen scale (after a scaling / display
  // change, sleep, or a stray Ctrl+wheel zoom). Lock zoom at 100%, and every 5 s compare what the page thinks
  // (pixel ratio, size) with the real display; if it stays off, nudge the window, then reload the page.
  const lockZoom = () => { try { win.webContents.setZoomFactor(1); win.webContents.setVisualZoomLevelLimits(1, 1); } catch {} };
  win.webContents.on('did-finish-load', lockZoom);
  win.webContents.on('zoom-changed', lockZoom);
  let scaleBad = 0;
  setInterval(async () => {
    if (!win || win.isDestroyed() || win.webContents.isLoading()) return;
    const r = await win.webContents.executeJavaScript('[devicePixelRatio, innerWidth, innerHeight]', true).catch(() => null);
    if (!r) return;
    const b = win.getBounds(), sf = screen.getDisplayMatching(b).scaleFactor, zf = win.webContents.getZoomFactor();
    const off = Math.abs(r[0] - sf) > 0.01 || Math.abs(r[1] - b.width) > 2 || Math.abs(r[2] - b.height) > 2 || Math.abs(zf - 1) > 0.01;
    if (!off) { scaleBad = 0; return; }
    scaleBad++;
    try { require('fs').appendFileSync(path.join(require('./config').DATA_DIR, 'renderer.log'), `${new Date().toISOString()} scale mismatch #${scaleBad}: page dpr ${r[0]} ${r[1]}x${r[2]} zoom ${zf} / window ${b.width}x${b.height} scale ${sf}\n`); } catch {}
    if (scaleBad === 1) { lockZoom(); win.setResizable(true); win.setBounds({ ...b, height: b.height - 1 }); win.setBounds(b); win.setResizable(false); send('bob:moved'); }
    else if (scaleBad === 3) { win.webContents.reload(); scaleBad = 0; }
  }, 5000);
}

// ---------- Tool handlers (used by chat, buttons and Claude) ----------
let readingBriefing = false;
let ownBubble = false; // a tool put up its own bubble (with buttons) - the chat answer mustn't replace it // set when a question ended up reading the briefing out loud
const pagesToText = (pages) => pages.map((p) => p.text).join('\n\n') || 'مفيش حاجة جديدة';
function openItem({ kind, target, reveal } = {}) {
  if (!search.canOpen(kind, target)) return false;
  if (kind === 'path') { if (reveal) shell.showItemInFolder(target); else shell.openPath(target); }
  else if (kind === 'app') require('child_process').spawn('explorer.exe', [`shell:AppsFolder\\${target}`], { detached: true, stdio: 'ignore' }).unref();
  else if (kind === 'url') shell.openExternal(target);
  return true;
}
// ---------- the screen: window control + "what's on my screen?" ----------
async function captureWindow(hwnd) {
  const size = { width: 1600, height: 1000 };
  const srcs = await desktopCapturer.getSources({ types: ['window', 'screen'], thumbnailSize: size, fetchWindowIcons: false });
  const s = (hwnd && srcs.find((x) => x.id.startsWith(`window:${hwnd}:`))) || srcs.find((x) => x.id.startsWith('screen:'));
  if (!s || s.thumbnail.isEmpty()) return null;
  return s.thumbnail.toJPEG(78).toString('base64');
}
const WIN_ACTIONS = { minimize: 'min', maximize: 'max', restore: 'restore', close: 'close' };
function windowAction(action, app) {
  if (action === 'minimize_all') { screenWatch.cmd('minall'); return 'صغّرت كل الشبابيك 👌'; }
  if (action === 'show_desktop') { screenWatch.cmd('desktop'); return 'أهو الديسكتوب 🏠'; }
  const targets = app ? screenWatch.find(app) : [screenWatch.target].filter(Boolean);
  if (!targets?.length) return app ? `مش لاقي "${app}" مفتوح` : 'مش عارف أنهي شباك تقصده - افتحه الأول';
  let cmd = WIN_ACTIONS[action];
  if (!cmd) return 'مش فاهم أعمل إيه في الشباك';
  for (const t of action === 'close' ? targets : targets.slice(0, 1)) {
    const live = screenWatch.apps.find((a) => a.hwnd === t.hwnd);
    screenWatch.cmd(action === 'maximize' && live?.max ? 'restore' : cmd, t.hwnd);
  }
  const name = targets[0].proc || targets[0].title;
  return { min: `صغّرت ${name}`, max: `كبّرت ${name}`, restore: `رجّعت ${name}`, close: `قفلت ${targets.length > 1 ? `${targets.length} شبابيك من ` : ''}${name}` }[cmd];
}
async function lookAtScreen(question) {
  try {
    const { text, target } = await screenWatch.look(question, captureWindow);
    const page = { kind: 'answer', text: text || 'مش شايف حاجة واضحة', sub: target ? `🖥️ ${target.proc}: ${target.title.slice(0, 50)}` : '🖥️ الشاشة' };
    return { page, text };
  } catch (e) {
    const t = e.message === 'nokey' ? 'علشان أقرا الشاشة محتاج مفتاح Gemini في config.json' : `مقدرتش أقرا الشاشة: ${e.message}`;
    return { page: { text: `😕 ${t}` }, text: t };
  }
}
// ---- assistant: reminders, memory, weather, PC health, reply drafts, clipboard ----
const fmtList = (list) => list.map((r, i) => `${i + 1}. ${r.text} - ${reminders.when(r.at)}`).join('\n');
async function draftReply({ who, key, style, points, ask } = {}) {
  if (!email.configured()) return 'لسه مفيش إيميل متوصل - ضيفه من الإعدادات';
  const mail = email.findImportant(key || who);
  if (!mail) return who ? `مش لاقي إيميل مهم من "${who}" في آخر ٣ أيام` : 'مفيش إيميلات مهمة لسه أرد عليها';
  if (ask && !style) {
    return [{ text: `✍️ أكتب رد على ${mail.from || mail.fromAddr} بأنهي أسلوب؟`, sub: mail.subject,
      actions: Object.keys(writer.STYLES).map((st) => ({ id: 'draft_reply', input: { key: mail.key, style: st }, label: st })) }];
  }
  say({ text: '✍️ بكتبلك الرد...', sub: mail.subject });
  const body = await writer.reply(mail, style || 'ودي', points);
  let r;
  try { r = await email.saveDraft(mail, body); } catch (e) {
    if (!e.pop) throw e;
    // IMAP is off for this mailbox -> no Drafts folder: hand over the text + the webmail
    say({ kind: 'answer', text: body, sub: `✍️ رد على ${mail.from || mail.fromAddr} - الإيميل ده مفيهوش Drafts (IMAP مقفول)، انسخه وابعته من الويب ميل`,
      actions: [{ id: 'copy', input: { text: body }, label: 'انسخ' }, { id: 'open', url: e.webmail, label: 'افتح الويب ميل' }] });
    return 'كتبت الرد - انسخه وابعته من الويب ميل (الإيميل ده مفيهوش Drafts)';
  }
  const page = { kind: 'answer', text: body, sub: `✍️ رد على ${mail.from || mail.fromAddr} - اتحط في ${r.folder}، راجعه وابعته انت`,
    actions: [...(r.gmail ? [{ id: 'open', url: 'https://mail.google.com/mail/u/0/#drafts', label: 'افتح Drafts' }] : []), { id: 'copy', input: { text: body }, label: 'انسخ' }] };
  say(page);
  return `كتبت الرد وحطيته في Drafts (${mail.account}). راجعه وابعته بنفسك.`;
}
let ownClip = '';
// ---- morning: Bob says good morning / evening first, and reads the briefing only when you ask ----
// the slow pages open with their last result at once, and the new one replaces it when it's ready
const pageCache = require('./services/pagecache').create({ dir: require('./config').DATA_DIR, onFresh: (m) => send('bob:fresh', m) });
async function briefingPages(fresh) { // up to date (for the voice): waits for a new one when the last is over 30 minutes old
  return (!fresh && pageCache.fresh('briefing', 30 * 60e3)) || (await pageCache.load('briefing', briefing.morning)).pages;
}
function greet() {
  const h = new Date().getHours();
  const n = ownerName();
  const hi = h >= 4 && h < 12 ? `صباح الخير يا ${n}` : `مساء الخير يا ${n}`;
  const line = `${hi}! ${you('أنا معاك لو احتجت أي حاجة', 'أنا معاكي لو احتجتي أي حاجة')}`;
  say([{ kind: 'greet', text: `${h >= 4 && h < 12 ? '☀️' : '🌙'} ${line}` }]);
  speak(line);
  // get it ready meanwhile - the pages, and (if he reads it out loud) the voice too, so "read it to me" starts right away
  briefingPages(true).then((p) => { if (settings.get('briefingVoice') && !gaming.active) require('./services/tts').briefing(p); }).catch(() => {});
  setTimeout(warmVoice, 3 * 60e3);
}
// the fixed lines (water, plants, good morning / evening) get their voice made once and kept, so they play instantly
function warmVoice() {
  if (!settings.get('briefingVoice') || gaming.active) return;
  const n = ownerName();
  const lines = [
    settings.get('waterOn') && settings.get('waterVoice') && 'وقت المية! يلا نشرب كوباية سوا',
    config.plants?.on && you('الزرع عطشان! تعالى نسقيه سوا', 'الزرع عطشان! تعالي نسقيه سوا'),
    ...['صباح الخير', 'مساء الخير'].map((g) => `${g} يا ${n}! ${you('أنا معاك لو احتجت أي حاجة', 'أنا معاكي لو احتجتي أي حاجة')}`),
  ];
  require('./services/tts').warm(lines.filter(Boolean).map(speechText)).catch(() => {});
}
const own = (t) => { ownClip = t; lastClip = t; }; // Bob's own clipboard writes don't trigger the copy helper
const tokenNote = (r) => (r.before && r.after ? ` - ${r.before} ← ${r.after} توكن${r.after < r.before ? ` (أقل ${Math.round((1 - r.after / r.before) * 100)}٪)` : ''}` : '');

// ---- dictation: hotkey -> Bob listens -> hotkey again -> the text is typed where your cursor is ----
let dictating = null;
function dictate(mode) {
  if (dictating) { send('bob:dictate', { on: false }); return; }
  if (voice.active) voice.stop();
  dictating = mode;
  win?.showInactive();
  send('bob:dictate', { on: true, mode, hotkey: hotkeys()[mode] });
}
ipcMain.handle('bob:dictated', async (_e, wav) => {
  const mode = dictating; dictating = null;
  if (!wav) return null;
  try {
    const text = await writer.transcribe(wav, mode);
    if (!text) { say('🎙️ مسمعتش كلام واضح - جرب تاني'); return null; }
    await keys.type(text, own);
    say({ text: `${mode === 'translate' ? '🌍 ترجمت وكتبت' : '✍️ كتبت'}: ${text.length > 140 ? `${text.slice(0, 140)}…` : text}`, actions: [{ id: 'copy', input: { text }, label: 'انسخ' }] });
    return text;
  } catch (e) { say(`🎙️ مقدرتش أكتب: ${e.message}`); return null; }
});
ipcMain.on('bob:dictate-cancel', () => { dictating = null; });

// ---- prompt enhancer: select your prompt anywhere -> hotkey -> it's replaced by a tighter one ----
let enhancing = false;
async function enhanceSelection() {
  if (enhancing) return;
  enhancing = true;
  try {
    const sel = (await keys.selection(own)).trim();
    if (!sel) { say(`✨ حدد البرومبت الأول (Ctrl+A مثلاً) وبعدين دوس ${keyName(hotkeys().prompt)}`); return; }
    say({ text: '✨ بحسّن البرومبت...', sub: sel.slice(0, 80) });
    const r = await writer.enhancePrompt(sel);
    await keys.type(r.text, own);
    say({ text: `✨ حسّنت البرومبت${tokenNote(r)}`, sub: 'اتحط مكان القديم - لو مش عاجبك Ctrl+Z', actions: [{ id: 'copy', input: { text: sel }, label: 'انسخ الأصلي' }] });
  } catch (e) { say(`✨ مقدرتش أحسّن البرومبت: ${e.message}`); } finally { enhancing = false; }
}
// ---- shortcuts that work from anywhere: yours (settings) > config.json > these ----
const HOTKEYS = { voice: () => toggleVoice(), type: () => dictate('type'), translate: () => dictate('translate'), prompt: () => enhanceSelection() };
const hotkeys = () => ({ type: 'Control+Alt+D', translate: 'Control+Alt+T', prompt: 'Control+Alt+P', ...(config.dictation?.hotkeys || {}), voice: config.voice?.hotkey || 'Control+Shift+Space', ...(settings.get('hotkeys') || {}) });
const keyName = (k) => String(k || '').replace(/Control/g, 'Ctrl');
let hotTaken = {}; // the ones another program is holding
function bindHotkeys() {
  globalShortcut.unregisterAll(); hotTaken = {};
  const now = hotkeys();
  for (const id of Object.keys(HOTKEYS)) { let ok = false; try { ok = globalShortcut.register(now[id], HOTKEYS[id]); } catch {} if (!ok) hotTaken[id] = true; }
}
function warnHotkeys() { // once per shortcut, not on every start
  const now = hotkeys(), names = Object.keys(hotTaken).map((id) => now[id]), told = store.get('hotTold') || [];
  const neu = names.filter((n) => !told.includes(n)); if (!neu.length) return;
  store.set('hotTold', [...told, ...neu]);
  notify({ text: `⌨️ فيه برنامج تاني واخد ${neu.map(keyName).join(' و ')}، فالاختصار ده مش هيشتغل معايا. ${you('تقدر تختار', 'تقدري تختاري')} غيره من الإعدادات ← الاختصارات.` });
}
const handlers = {
  plants_done: async () => { store.set('plantsWatered', Date.now()); return '🌿 تسلم إيدك! الزرع مبسوط'; },
  plants_later: async () => 'ماشي، هفكرك كمان شوية 🪴',
  remind: async ({ text, in_minutes: mins, time, date, at } = {}) => {
    const r = reminders.add({ text, in_minutes: mins, time, date, at });
    if (!r) return 'مقدرتش أفهم الميعاد - قولي مثلاً "بعد ساعة" أو "الساعة ٥"';
    return `⏰ تمام، هفكرك ${reminders.when(r.at)}: ${r.text}`;
  },
  reminders: async () => { const l = reminders.pending(); return l.length ? `⏰ التذكيرات الجاية:\n${fmtList(l)}` : 'مفيش تذكيرات'; },
  cancel_reminder: async ({ query } = {}) => { const g = reminders.cancel(query); return g.length ? `🗑️ لغيت: ${g.map((r) => r.text).join('، ')}` : 'مش لاقي تذكير بالكلام ده'; },
  snooze: async ({ id, minutes = 10 } = {}) => { const r = reminders.snooze(id, minutes); return r ? `⏰ ماشي، هفكرك تاني بعد ${minutes} دقايق` : 'التذكير ده مش موجود'; },
  remember: async ({ fact } = {}) => (memory.remember(fact) ? `🧠 هفتكر: ${fact}` : 'مفيش حاجة أفتكرها'),
  forget: async ({ query } = {}) => { const g = memory.forget(query); return g.length ? `🧽 نسيت: ${g.join('، ')}` : 'مش فاكر حاجة زي دي'; },
  memories: async () => { const l = memory.all(); return l.length ? `🧠 فاكر عنك:\n${l.map((m) => `• ${m.fact}`).join('\n')}` : 'لسه مقولتليش حاجة عن نفسك'; },
  weather: async () => {
    const w = require('./services/weather'); const f = await w.forecast();
    return [`🌤️ النهارده: ${w.line(f.today)}`, w.tip(f.today), `بكرة: ${w.line(f.tomorrow)}`, w.tip(f.tomorrow)].filter(Boolean).join('\n');
  },
  pc_health: async () => { const r = await pchealth.report(); say(r.page); return r.text; },
  clean_downloads: async () => { const r = await pchealth.cleanDownloads((f) => shell.trashItem(f)); return r.n ? `🧹 رميت ${r.n} ملف قديم (${r.size} جيجا) في سلة المهملات - تقدر ترجعهم من هناك` : 'مفيش ملفات قديمة'; },
  open_downloads: async () => { shell.openPath(pchealth.DOWNLOADS); return null; },
  draft_reply: draftReply,
  // Claude Code (read only). First call shows the task with a "do it" button; nothing runs until it's pressed.
  ask_claude: async ({ task, go } = {}) => {
    const cc = require('./services/claudecode');
    task = String(task || '').trim().slice(0, 2000);
    if (!task) return 'قولي عايز كلود يعمل إيه';
    if (!cc.exe()) return 'مش لاقي Claude Code على الجهاز';
    const st = cc.status();
    if (st) return `🤖 كلود لسه شغال على: "${st.task.slice(0, 60)}" (من ${st.secs} ثانية)`;
    if (!go) {
      say({ text: `🤖 أبعت لكلود المهمة دي؟\n«${task}»`, sub: 'قراية بس: يدوّر في الملفات والنت، مش هيغير حاجة',
        actions: [{ id: 'ask_claude', input: { task, go: true }, label: 'نفّذ' }] });
      ownBubble = true;
      return 'عرضت المهمة على المستخدم ومستني يدوس "نفّذ" - قوله يدوس نفّذ لو موافق، ومتنفذهاش بنفسك';
    }
    say({ text: '🤖 بعتها لكلود... هقولك أول ما يخلص', sub: task.slice(0, 80) }); ownBubble = true;
    cc.run(task).then((r) => {
      say({ kind: 'answer', text: r.text || 'خلص من غير رد', sub: `🤖 كلود (${r.secs} ثانية): ${task.slice(0, 50)}`, actions: [{ id: 'copy', input: { text: r.text }, label: 'انسخ' }] });
      speak(`كلود خلص`);
    }).catch((e) => say({ text: `🤖 كلود مقدرش يخلصها: ${e.message}` }));
    return null;
  },
  cancel_claude: async () => (require('./services/claudecode').cancel() ? 'وقفت كلود' : 'كلود مش شغال على حاجة'),
  read_briefing: async () => { readingBriefing = true; send('bob:read', await briefingPages()); return null; },
  copy: async ({ text } = {}) => { ownClip = String(text || ''); clipboard.writeText(ownClip); return '📋 اتنسخ'; },
  clip: async ({ action, text } = {}) => {
    if (action === 'prompt') {
      const r = await writer.enhancePrompt(text);
      return [{ kind: 'answer', text: r.text, sub: `✨ البرومبت بعد التحسين${tokenNote(r)}`, actions: [{ id: 'copy', input: { text: r.text }, label: 'انسخ' }] }];
    }
    const out = await writer.clip(action, text);
    return [{ kind: 'answer', text: out, sub: `📋 ${writer.CLIP_LABELS[action] || ''}`, actions: [{ id: 'copy', input: { text: out }, label: 'انسخ' }] }];
  },
  screen_summary: async ({ question } = {}) => { const r = await lookAtScreen(question); say(r.page); return r.text; },
  window_control: async ({ action, app } = {}) => windowAction(action, app),
  open_windows: async () => (screenWatch.apps.length ? `المفتوح دلوقتي:\n${screenWatch.apps.map((a, i) => `${i + 1}. ${a.proc} - ${a.title.slice(0, 40)}`).join('\n')}` : 'مفيش شبابيك مفتوحة'),
  open_app: async ({ name } = {}) => {
    const list = await search.apps(name);
    if (!list[0]) return `مش لاقي برنامج اسمه "${name}"`;
    require('child_process').spawn('explorer.exe', [`shell:AppsFolder\\${list[0].id}`], { detached: true, stdio: 'ignore' }).unref();
    return `فتحت ${list[0].name} 🚀`;
  },
  close_app: async ({ name } = {}) => windowAction('close', name),
  bob_self: async ({ action } = {}) => {
    if (action === 'quit') { setTimeout(() => app.quit(), 2500); return 'ماشي... سلام 👋 (افتحني تاني من الاختصار)'; }
    setTimeout(() => { voice.stop(); win?.hide(); }, 2500);
    return 'هستخبى 🙈 لو عايزني دوس على أيقونتي جنب الساعة أو ' + keyName(hotkeys().voice);
  },
  find_files: async ({ query }) => { const r = await search.local(query); say(r); return r[0].rows ? `لقيت:\n${search.textOf(r[0].rows)}` : r[0].text; },
  youtube: async ({ query }) => { const r = await search.youtube(query); say(r); return r[0].rows ? `فيديوهات:\n${search.textOf(r[0].rows)}` : r[0].text; },
  web_answer: async ({ query }) => { const r = await search.answer(query); return r.map((p) => p.text).filter(Boolean).join('\n\n').slice(0, 3000) || 'ملقتش حاجة'; },
  open_site: async ({ site, query }) => {
    const U = { google: 'https://www.google.com/search?q=', gemini: 'https://www.google.com/search?udm=50&q=', chatgpt: 'https://chatgpt.com/?q=', claude: 'https://claude.ai/new?q=', youtube: 'https://www.youtube.com/results?search_query=', maps: 'https://www.google.com/maps/search/', images: 'https://www.google.com/search?tbm=isch&q=', wikipedia: 'https://ar.wikipedia.org/w/index.php?search=' };
    shell.openExternal((U[site] || U.google) + encodeURIComponent(query || '')); return `فتحت ${site || 'google'}`;
  },
  open_result: async ({ number }) => {
    const row = search.last()[(number || 1) - 1];
    if (!row) return 'مفيش نتيجة بالرقم ده';
    openItem(row.open); return `فتحت ${row.label}`;
  },
  football: async () => pagesToText([...(await briefing.fixturesPage()), ...(await briefing.footballPages())]),
  news: async () => pagesToText(await briefing.newsPages()),
  emails: async () => (email.configured() ? pagesToText(await briefing.emailPages()) : 'الإيميلات لسه مش متوصلة - ضيف إيميل من الإعدادات'),
  // items = exactly the mails on the page whose button was pressed; asked by voice / text -> the last ones he sorted
  clean_emails: async ({ items } = {}) => { const n = await email.cleanJunk(Array.isArray(items) ? items : undefined); pageCache.drop('emails'); pageCache.without('briefing', (p) => p.action?.id === 'clean_emails'); return `🧹 نقلت ${n} إيميل للـ Trash`; },
  free_games: async () => pagesToText(await freeGamesNow()),
  play_music: async ({ query, source }) => { const r = `🎧 ${await music.play(query, source)}`; musicLoop(); return r; },
  play_mix: async ({ mood, searches }) => { const r = await music.mix(mood || searches || 'music', String(searches || '').split('|').map((x) => x.trim()).filter(Boolean)); musicLoop(); return `🎶 ${r.text}`; },
  playlist: async ({ action, name, query, source, shuffle }) => {
    const P = music.playlists;
    if (action === 'list') { const l = P.list(); return l.length ? l.map((p) => `📝 ${p.name} — ${p.count} أغنية (${p.sources.map((x) => music.NAMES[x]).join('، ') || 'فاضية'})`).join('\n') : 'لسه معندكش بلاي ليستس - قولي "اعمل بلاي ليست اسمها..."'; }
    if (!name) return 'قولي اسم البلاي ليست';
    if (action === 'create') return P.create(name);
    if (action === 'add') return `➕ ${await P.add(name, query, source)}`;
    if (action === 'remove') return P.remove(name, query || '');
    if (action === 'delete') return P.delete(name);
    const r = await P.play(name, shuffle); musicLoop(); return `🎶 ${r}`;
  },
  pause_music: async () => (await music.pause()) || '⏸️ وقفت المزيكا',
  next_track: async () => { await music.next(); return '⏭️ اللي بعدها'; },
  gaming_mode: async ({ on }) => {
    if (on) { await gaming.enable(null, true); return '🎮 جيمنج مود شغال'; }
    await gaming.disable(); return 'جيمنج مود اتقفل';
  },
  game: async ({ game } = {}) => { send('bob:game', String(game || 'menu')); return null; }, // a button
  play_game: async ({ game } = {}) => { ownBubble = true; if (voice.active) setTimeout(() => voice.stop(), 2500); send('bob:game', String(game || 'menu')); return 'فتحت اللعبة 🎮'; },
  prices: async () => pagesToText(await briefing.pricesPage()),
  subscriptions: async () => pagesToText(await briefing.subsPage()),
  weekly: async () => pagesToText(await weekly.recap()),
  focus: async ({ on, minutes }) => {
    if (on === false || (on == null && focus.state)) { focus.stop(); return '✋ وقفت وضع التركيز'; }
    focus.start(minutes || settings.get('focusMinutes')); return `🍅 يلا نركز ${focus.state.minutes} دقيقة - هقعد على اللابتوب جنبك، ولو فتحت يوتيوب هزعقلك 😤`;
  },
  quiet: async ({ on, minutes } = {}) => {
    const go = on == null ? quietNow() !== 'hour' : on;
    store.set('quietUntil', go ? Date.now() + Math.max(5, Math.min(720, Number(minutes) || 60)) * 60e3 : 0); checkQuiet();
    return go ? `🌙 ماشي، ساكت لحد ${new Date(store.get('quietUntil')).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' })} - ${you('هتلاقي', 'هتلاقي')} الرسايل مستنياك${you('', 'ي')}` : '👋 رجعت! لو فيه حاجة جديدة هقولك';
  },
  note: async ({ text }) => { notes.create(text || ''); return '📝 فتحتلك نوتة جديدة'; },
  drank: async () => {
    const day = new Date().toISOString().slice(0, 10);
    const w = store.get('water') || {};
    w[day] = (w[day] || 0) + 1;
    for (const d of Object.keys(w)) if (Date.now() - Date.parse(d) > 35 * 864e5) delete w[d];
    store.set('water', w); store.set('lastWater', Date.now());
    send('bob:drink');
    const n = w[day];
    return `👏 برافو! ${n === 1 ? 'أول كوباية' : `كده ${n} كوبايات`} النهارده 💧${n >= 8 ? ' - عديت الـ 8 يا وحش!' : ''}`;
  },
};
// Rich pages for the menu buttons (cards / lists in the bubble instead of plain text)
const PAGES = {
  briefing: () => pageCache.get('briefing', 30 * 60e3, briefing.morning),
  games: () => freeGamesNow(),
  football: () => pageCache.get('football', 10 * 60e3, async () => (await Promise.all([briefing.fixturesPage(), briefing.footballPages()])).flat()),
  prices: () => briefing.pricesPage(),
  subscriptions: () => briefing.subsPage(),
  weekly: () => weekly.recap(),
  news: () => pageCache.get('news', 20 * 60e3, () => briefing.newsPages()),
  emails: async () => (email.configured() ? pageCache.get('emails', 2 * 60e3, briefing.emailPages) : [{ text: '📭 لسه مفيش إيميل متوصل. ضيفه من الإعدادات ← المفاتيح والإيميلات', actions: [{ id: 'setup_accounts', label: 'ضيف إيميل' }] }]),
};

// ---------- IPC ----------
ipcMain.on('bob:interactive', (_e, on) => win?.setIgnoreMouseEvents(!on, { forward: true }));
ipcMain.handle('bob:config', () => ({ persona: { id: who.id, name: who.name, en: who.en, female: who.female }, owner: { name: ownerName(), female: config.owner?.gender === 'f' }, pets: config.pets || null, appearance: config.appearance, teams: config.football.teams, behaviour: config.behaviour, brain: brain.enabled(), search: { ...(config.search || {}), default: settings.get('searchSource') }, house: { x: config.house?.x ?? null }, settings: settings.all(), hotkeys: hotkeys(), quiet: quietState() }));
const oops = (e) => (/fetch failed|timeout|timed out|aborted|network|ENOTFOUND|ECONN/i.test(`${e.message} ${e.code || ''}`) ? 'مش عارف أوصل للنت دلوقتي، جرّب كمان شوية 📡' : `حصلت مشكلة: ${e.message}`);
let asking = null;
ipcMain.on('bob:cancel', () => { if (asking) asking.off = true; });
ipcMain.handle('bob:ask', async (_e, text) => {
  readingBriefing = false; ownBubble = false;
  const run = asking = { off: false };
  // the same tools, but the window hears what he's doing, and nothing new starts after you cancel
  const tools = new Proxy(handlers, { get: (t, k) => (typeof t[k] !== 'function' ? t[k] : async (a) => { if (run.off) throw new Error('المستخدم لغى الطلب'); send('bob:doing', k); return t[k](a); }) });
  try { const r = await brain.ask(text, tools); return run.off || readingBriefing || ownBubble ? null : r; } catch (e) { return oops(e); } // reading the briefing: the reader is the answer
});
ipcMain.handle('bob:action', async (_e, action) => {
  if (action.id === 'setup_accounts') { send('bob:game', 'accounts'); return null; }
  if (action.id === 'update') { runUpdate(); return null; }
  if (action.id === 'update_later') { store.set('updateSkip', { version: updateFound?.version, until: Date.now() + 24 * 3600e3 }); return 'ماشي، هفكرك بكرة 👌'; }
  try {
    if (action.id === 'open') { shell.openExternal(action.url); return null; }
    if (action.id === 'pages' && PAGES[action.name]) {
      const p = await PAGES[action.name]();
      return p.length ? p : [{ text: 'مفيش حاجة جديدة دلوقتي' }];
    }
    if (handlers[action.id]) return await handlers[action.id](action.input || {});
  } catch (e) { return oops(e); }
  return null;
});
// the games: scores, today's challenge and gifts are kept in data/state.json
ipcMain.handle('bob:play', (_e, st) => { if (st && typeof st === 'object') store.set('play', st); return store.get('play') || null; });
const quiz = require('./services/songquiz');
ipcMain.handle('bob:quiz', async (_e, { cmd, value } = {}) => {
  if (!['next', 'replay', 'answer', 'end'].includes(cmd)) return null;
  try { const r = await quiz[cmd](value); if (cmd !== 'answer') musicLoop(); return r || null; } catch (e) { if (cmd === 'next') quiz.end().catch(() => {}); return { error: e.message }; }
});
ipcMain.handle('bob:briefing', () => PAGES.briefing());
// Bob reads the briefing out loud: pages -> spoken script (Gemini) -> speech (Gemini TTS) as PCM16 base64
ipcMain.handle('bob:speak-text', (_e, text) => require('./services/tts').speak(String(text || '').slice(0, 1500)).catch((e) => ({ error: e.message })));
ipcMain.handle('bob:speak-briefing', (_e, pages) => require('./services/tts').briefing(pages));
ipcMain.handle('bob:briefing-part', (_e, key, i) => require('./services/tts').briefingPart(String(key), Number(i) | 0));
// Mini music player: run a command, then return the fresh player state (+ error text if it failed).
ipcMain.handle('bob:queue', () => quiz.active ? [] : music.queue().catch((e) => ({ error: e.message })));
ipcMain.handle('bob:lyrics', (_e, track) => require('./services/lyrics').get(track || {}).catch(() => ({ found: false })));
// the little YouTube / SoundCloud screen reports its state (progress, ended...)
ipcMain.on('bob:embed-state', (_e, m) => m && typeof m === 'object' && music.onEmbedState(m));
ipcMain.handle('bob:player', async (_e, { cmd, value } = {}) => {
  let error = null;
  try {
    if (cmd === 'toggle') await music.toggle();
    else if (cmd === 'next') await music.next();
    else if (cmd === 'previous') await music.previous();
    else if (cmd === 'volume') await music.volume(value);
    else if (cmd === 'shuffle') await music.shuffle(value);
    else if (cmd === 'repeat') await music.repeat(value);
    else if (cmd === 'skip') await music.skip(value);
    else if (cmd === 'skipad') await music.skipAd();
    else if (cmd === 'play') await music.play(value);
    else if (cmd === 'connect') await spotify.connect();
    else if (cmd === 'stop') await music.stop();
    if (cmd && cmd !== 'volume') await new Promise((r) => setTimeout(r, 350)); // let Spotify catch up
  } catch (e) { error = e.message; }
  const st = await music.status().catch((e) => ({ state: 'error', error: e.message }));
  if (cmd && cmd !== 'volume') musicLoop();
  if (quiz.active) return { ...st, title: '؟؟؟', artist: 'خمّن الأغنية', art: null, id: null, error: null }; // no peeking
  return { ...st, error: error || st.error || null };
});
// Notes list in the menu: open / hide / delete / new
ipcMain.handle('bob:notes', (_e, { cmd, id } = {}) => {
  if (cmd === 'new') notes.create();
  else if (cmd === 'show') notes.show(id);
  else if (cmd === 'hide') notes.hide(id);
  else if (cmd === 'delete') notes.remove(id);
  else if (cmd === 'showAll') notes.showAll();
  else if (cmd === 'hideAll') notes.hideAll();
  return notes.list();
});
notes.setOnChange(() => send('bob:notes', notes.list()));

// Bob's house shows only on the empty desktop (and when it's switched on, and not while gaming)
const houseOn = () => screenWatch.desktop && settings.get('house') !== false && !gaming.active;

// the renderer draws the house wallpaper (full screen PNG) and we set it as the Windows wallpaper
ipcMain.handle('bob:weather', () => weather.now());
ipcMain.handle('bob:wallpaper', (_e, { url, key } = {}) => (settings.get('house') !== false ? wallpaper.apply(url, key) : false));

// Settings menu
ipcMain.handle('bob:settings', (_e, { key, value } = {}) => {
  if (key) settings.set(key, value);
  if (key === 'waterEvery' || key === 'waterOn') store.set('lastWater', Date.now());
  if (key === 'autoGaming') value ? gaming.start() : gaming.stopWatching?.();
  if (key === 'house') {
    send('bob:house-cfg', value !== false); send('bob:desktop', houseOn());
    if (value === false) wallpaper.restore(); // your own wallpaper back
  }
  if (key === 'screen') moveHome();
  const screens = screenChoices();
  const s = settings.all();
  if (!screens.some((x) => x.id === s.screen)) s.screen = 0; // the picked one is unplugged: he's on the primary
  return { ...s, screens, spotify: spotify.connected(), hotkeys: hotkeys(), hotTaken, version: app.getVersion() };
});
// keys + mailboxes from the settings (accounts.js). The answer never has a key or a password in it
const accounts = require('./accounts');
ipcMain.handle('bob:accounts', async (_e, { cmd, value = {} } = {}) => {
  let error = null;
  try {
    if (cmd === 'key') await accounts.setKey(value.name, value.key);
    else if (cmd === 'mail') await accounts.addMail(value);
    else if (cmd === 'unmail') accounts.removeMail(value.user);
    if (cmd === 'mail' || cmd === 'unmail') pageCache.drop('emails');
  } catch (e) { error = e.message; }
  return { ...accounts.info(), error };
});
ipcMain.handle('bob:hotkey', (_e, { cmd, id, combo } = {}) => {
  if (cmd === 'pause') { globalShortcut.unregisterAll(); return null; } // while you press the new one
  let error = null;
  if (cmd === 'set' && HOTKEYS[id]) {
    const now = hotkeys(), same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
    if (Object.keys(now).some((k) => k !== id && same(now[k], combo))) error = 'الاختصار ده مستخدم عندي في حاجة تانية';
    else {
      let ok = false; try { ok = globalShortcut.register(combo, () => {}); } catch {}
      if (ok) settings.set('hotkeys', { ...settings.get('hotkeys'), [id]: combo }); else error = 'فيه برنامج تاني واخد الاختصار ده';
    }
  }
  bindHotkeys();
  return { hotkeys: hotkeys(), hotTaken, error };
});
ipcMain.on('bob:app', (_e, cmd) => {
  if (cmd === 'config') shell.openPath(CONFIG_FILE);
  if (cmd === 'spotify') spotify.connect().then(() => say('🎧 سبوتيفاي اتوصل!')).catch((e) => say(`سبوتيفاي: ${e.message}`));
  if (cmd === 'hide') win.hide();
  if (cmd === 'quit') app.quit();
});

ipcMain.on('bob:open', (_e, url) => (/^https?:\/\//.test(url) || /^spotify:track:[A-Za-z0-9]+$/.test(url)) && shell.openExternal(url));

// ---------- Background loops ----------
let lastScore = null;
async function matchLoop() {
  try {
    const cur = await football.currentMatch();
    if (!cur) { if (lastScore) send('bob:match', null); lastScore = null; return; }
    const m = await football.live(cur.match);
    const weAreHome = [cur.team.espnId, cur.team.sportsDbId].includes(String(m.homeId));
    m.weAreHome = weAreHome;
    const score = `${m.homeScore ?? 0}-${m.awayScore ?? 0}`;
    if (!lastScore) notify(`⚽ ماتش ${cur.team.name} بدأ! ${m.home} × ${m.away}`, { mood: 'hype' });
    else if (score !== lastScore && lastScore !== null) {
      const [ph, pa] = lastScore.split('-').map(Number);
      const [h, a] = score.split('-').map(Number);
      const weScored = weAreHome ? h > ph : a > pa;
      if (!quietNow()) send('bob:goal', { us: weScored });
      notify(weScored ? `جوووووول! ⚽🔥 ${m.home} ${score} ${m.away}` : `اتجاب فينا جول 😤 ${m.home} ${score} ${m.away}`, { mood: weScored ? 'celebrate' : 'sad', voice: weScored ? `جوووول! ${m.home} ${m.homeScore ?? 0}، ${m.away} ${m.awayScore ?? 0}` : `اتجاب فينا جول. ${m.home} ${m.homeScore ?? 0}، ${m.away} ${m.awayScore ?? 0}` });
    }
    if (m.state === 'post' && lastScore) notify(`صفارة النهاية: ${m.home} ${score} ${m.away}`, { voice: `خلص الماتش: ${m.home} ${m.homeScore ?? 0}، ${m.away} ${m.awayScore ?? 0}` });
    lastScore = score;
    send('bob:match', { team: cur.team, match: m });
  } catch (e) { console.warn('[match]', e.message); }
}

// Free games (Epic + Steam): Bob doesn't claim them - he pops a notification + a direct link
// as soon as a new one shows up, and you press Get yourself.
const gamePages = (list) => list.map((g) => ({
  text: `🎮 ببلاش على ${g.platform}: ${g.title}${g.until ? `\nلحد ${briefing.when(new Date(g.until).getTime())}` : ''}${g.worth && g.worth !== 'N/A' ? `\n(سعرها ${g.worth})` : ''}`,
  link: g.url, action: { id: 'open', url: g.url, label: 'افتحها واعمل Get' },
}));
async function freeGamesNow() {
  const list = await freegames.all().catch(() => []);
  return list.length ? gamePages(list) : [{ text: 'مفيش ألعاب ببلاش دلوقتي' }];
}
async function freeGamesLoop() {
  if (!settings.get('gamesNotify')) return;
  const neu = await freegames.fresh().catch(() => []);
  if (!neu.length) return;
  notify(gamePages(neu), { mood: 'hype', voice: neu.length === 1 ? `فيه لعبة ببلاش على ${neu[0].platform}: ${neu[0].title}` : `فيه ${neu.length} ألعاب ببلاش: ${neu.map((g) => g.title).join('، ')}` });
}

// New mail -> Windows notification + Bob says who it's from and what it's about.
async function emailLoop() {
  if (!email.configured() || !settings.get('mailNotify')) return;
  const neu = await email.fresh().catch((e) => { console.warn('[email]', e.message); return []; });
  if (!neu.length) return;
  const r = await email.triage(brain.classifyEmails, neu).catch(() => null);
  if (!r) return;
  pageCache.refresh('emails', briefing.emailPages); // so the emails page is ready when you open it
  const said = [...r.important.slice(0, 3).map((m) => `جالك إيميل من ${m.from || m.fromAddr}: ${m.summary || m.subject}`), ...(r.important.length > 3 ? [`وفيه ${r.important.length - 3} إيميلات كمان`] : [])].join('. ');
  if (r.important.length) notify(briefing.emailPagesFrom({ ...r, junk: [], errors: [] }), { voice: said });
  else if (r.junk.length) notify({ text: `📰 جالك ${r.junk.length} إيميل عروض/نشرات - مش مهمين`, action: { id: 'pages', name: 'emails', label: 'وريني' } }, { level: 'low' }); // offers: in the list of messages, no bubble
}

// Bob tells you out loud (no Windows toasts). Lines that come together (3 new mails...) are joined into
// one so they don't cut each other off. Quiet while a game is running.
const speechText = (t) => String(t || '').replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '').replace(/\s+/g, ' ').trim();
let spoken = [], spokenTimer = null;
function speak(line, always) {
  if ((gaming.active && !always) || !settings.get('briefingVoice')) return;
  const t = speechText(line); if (!t) return;
  spoken.push(t);
  clearTimeout(spokenTimer);
  spokenTimer = setTimeout(() => { const all = spoken.join('. '); spoken = []; send('bob:speak', all.slice(0, 1200)); }, 400); // just long enough to join lines that come together
}

async function musicLoop() {
  const np = await music.nowPlaying().catch(() => null);
  if (quiz.active) { send('bob:music', np && { id: 'quiz', playing: np.playing, title: '', artist: '', art: null, mood: null }); return; } // the song game: he dances, and gives nothing away
  if (np?.playing) np.mood = await vibe.moodOf(np, () => (np.artistId ? spotify.artistGenres(np.artistId) : [])).catch(() => null);
  weekly.logMusic(np, 8000);
  send('bob:music', np);
}

// Once an hour: subscription reminders + the Friday-evening weekly recap.
async function hourlyLoop() {
  for (const s of await subs.dueReminders().catch(() => [])) {
    const when = s.daysLeft === 0 ? 'النهارده' : s.daysLeft === 1 ? 'بكرة' : `بعد ${s.daysLeft} أيام`;
    notify({ text: `💳 اشتراك ${s.name} هيتجدد ${when}${s.price != null ? ` (${s.price} ${s.currency || 'ج'})` : ''} - لو مش عايزه الغيه قبلها`, action: s.url ? { id: 'open', url: s.url, label: 'افتح صفحة الاشتراك' } : undefined });
  }
  const now = new Date(new Date().toLocaleString('en-US', { timeZone: config.owner.timezone }));
  const week = `${now.getFullYear()}-${Math.floor((now - new Date(now.getFullYear(), 0, 1)) / (7 * 864e5))}`;
  if (now.getDay() === (config.weeklyRecapDay ?? 5) && now.getHours() >= 18 && store.get('weeklySent') !== week) {
    store.set('weeklySent', week);
    notify(await weekly.recap(), { mood: 'hype' });
  }
}

// Water reminder every N minutes (not while gaming or in the middle of a focus session's first minutes).
// reminders that came due -> bubble + Windows notification + Bob says it
reminders.on('due', (r) => {
  const late = r.late ? ` (كان المفروض ${reminders.when(r.at)})` : '';
  notify([{ text: `⏰ فكرتك: ${r.text}`, sub: late.trim(), actions: [{ id: 'snooze', input: { id: r.id, minutes: 10 }, label: 'بعد ١٠ دقايق' }, { id: 'snooze', input: { id: r.id, minutes: 60 }, label: 'بعد ساعة' }] }],
    { level: 'urgent', mood: 'hype', voice: `يا ${ownerName()}، فكرتك: ${r.text}` });
});
async function healthLoop() {
  const warn = await pchealth.check().catch(() => []);
  if (warn[0]) notify(warn[0]);
}
async function batteryLoop() {
  const w = await pchealth.batteryCheck().catch(() => null);
  if (w) notify(w.text, { level: 'urgent', mood: w.mood, voice: w.text });
}
// Clipboard helper: copy some text -> a small row of buttons next to Bob (translate / summarize / fix / reply).
// Nothing leaves the PC until you press one.
let lastClip = null;
function clipLoop() {
  let t = ''; try { t = clipboard.readText(); } catch { return; }
  if (lastClip === null) { lastClip = t; return; }
  if (t === lastClip) return;
  lastClip = t;
  if (!settings.get('clipboardHelper') || gaming.active || t === ownClip) return;
  const s = t.trim();
  // real sentences only: skip passwords / tokens / links / paths / single words / huge dumps
  if (s.length < 25 || s.length > 8000 || s.split(/\s+/).length < 4 || /^(https?:\/\/|[a-z]:\\)\S*$/i.test(s)) return;
  send('bob:clip', { text: s });
}

// Noga: "time to water the plants" every few days (config.plants), between 9 in the morning and 9 at night
function plantsLoop() {
  if (!config.plants?.on || quietNow()) return;
  const h = new Date().getHours();
  if (h < 9 || h >= 21) return;
  const last = store.get('plantsWatered') || 0;
  if (!last) { store.set('plantsWatered', Date.now()); return; }
  const every = (config.plants.everyDays || 3) * 864e5;
  if (Date.now() - last < every || Date.now() - (store.get('plantsAsked') || 0) < 4 * 3600e3) return;
  store.set('plantsAsked', Date.now());
  notify({ text: '🪴 الزرع عطشان! بقاله كام يوم من غير مية 💧', actions: [{ id: 'plants_done', label: 'سقيته ✅' }, { id: 'plants_later', label: 'بعدين' }] }, { level: 'ping', mood: 'water', voice: you('الزرع عطشان! تعالى نسقيه سوا', 'الزرع عطشان! تعالي نسقيه سوا') });
}

function waterLoop() {
  if (!settings.get('waterOn') || quietNow() || powerMonitor.getSystemIdleTime() > 300) return; // quiet, or you're not at the PC: it comes when you're back
  const last = store.get('lastWater') || 0;
  if (!last) { store.set('lastWater', Date.now()); return; }
  if (Date.now() - last < settings.get('waterEvery') * 60e3) return;
  store.set('lastWater', Date.now());
  notify({ text: '💧 وقت المية! يلا نشرب كوباية سوا 🥤', action: { id: 'drank', label: 'شربت ✅' } }, { level: 'ping', mood: 'water', voice: settings.get('waterVoice') && 'وقت المية! يلا نشرب كوباية سوا' });
}

// Focus mode -> Bob's laptop + timer, and yelling when you open YouTube & co.
focus.on('change', (s) => { send('bob:focus', s); checkQuiet(); });
focus.on('phase', ({ phase, round, minutes, long }) => {
  if (phase === 'break') say(`🍅 خلصت جلسة ${round}! ${you('خد', 'خدي')} ${minutes} دقايق ${long ? 'راحة طويلة 😌' : 'بريك'} - ${you('قوم اتحرك واشرب', 'قومي اتحركي واشربي')} مية 💧`, { mood: 'celebrate' });
  else say(`⏰ البريك خلص - يلا الجلسة رقم ${round} (${minutes} دقيقة) 💪`, { mood: 'hype' });
});
focus.on('distracted', ({ site }) => {
  win?.showInactive();
  const lines = [`يا ${ownerName()}!! 😤 ${site} إيه دلوقتي؟ إحنا في وقت تركيز!`, you(`اقفل ${site} حالاً 😠 فاضل شوية وتاخد بريك`, `اقفلي ${site} حالاً 😠 فاضل شوية وتاخدي بريك`), you(`${site}؟! ركّز يا عم 🍅 مش هسيبك`, `${site}؟! ركّزي يا بنتي 🍅 مش هسيبك`)];
  say(lines[Math.floor(Math.random() * lines.length)], { mood: 'angry' });
});

// Global mouse clicks (only clicks + positions): lets Bob notice you clicked
// somewhere else and duck behind the taskbar. Optional - Bob works without it.
function startClickWatcher() {
  let hook;
  try { ({ uIOhook: hook } = require('uiohook-napi')); } catch (e) { console.warn('[hook] unavailable:', e.message); return; }
  hook.on('mousedown', (e) => {
    if (!win || win.isDestroyed() || !win.isVisible()) return;
    const p = screen.screenToDipPoint({ x: e.x, y: e.y }); // hook reports physical pixels
    const b = win.getBounds();
    send('bob:click', { x: p.x - b.x, y: p.y - b.y });
  });
  // typing: he drums along. Only "a key was pressed" leaves this function - which key is never read, kept or sent
  let keyAt = 0;
  hook.on('keydown', () => {
    const t = Date.now(); if (t - keyAt < 70 || !win || win.isDestroyed() || !win.isVisible() || gaming.active || settings.get('typing') === false) return;
    keyAt = t; send('bob:typing');
  });
  hook.start();
  app.on('before-quit', () => { try { hook.stop(); } catch {} });
}

// Cursor position relative to Bob's window, also when it's over the taskbar
// (the window itself only sees the mouse above the taskbar). Used for "pop up when I come close".
function startCursorWatcher() {
  let lastX = null, lastY = null;
  setInterval(() => {
    if (!win || win.isDestroyed() || !win.isVisible()) return;
    const p = screen.getCursorScreenPoint();
    const b = win.getBounds();
    const x = p.x - b.x, y = p.y - b.y;
    if (x === lastX && y === lastY) return;
    lastX = x; lastY = y;
    send('bob:cursor', { x, y });
  }, 50);
}

// Waits (up to ~2 min) for the internet - right after Windows sign-in Wi-Fi may not be up yet.
async function waitForNetwork() {
  for (let i = 0; i < 24; i++) {
    try { await fetch('https://news.google.com/', { method: 'HEAD', signal: AbortSignal.timeout(4000) }); return true; } catch {}
    await new Promise((r) => setTimeout(r, 5000));
  }
  return false;
}

// ---------- Voice: talk to Bob (Gemini Live) ----------
function toggleVoice(on = !voice.active) {
  if (!on) return voice.stop();
  if (gaming.active) return;
  if (!voice.configured()) {
    return say({ text: '🎙️ علشان أتكلم معاك بالصوت محتاج مفتاح Gemini (ببلاش):\n1. افتح aistudio.google.com/apikey واعمل Create API key\n2. حطه في الإعدادات ← المفاتيح والإيميلات', link: 'https://aistudio.google.com/apikey', action: { id: 'open', url: 'https://aistudio.google.com/apikey', label: 'هات المفتاح' } });
  }
  win?.showInactive();
  voice.start(handlers);
}
ipcMain.handle('bob:screen', async (_e, { cmd, hwnd, q } = {}) => {
  if (cmd === 'look') return (await lookAtScreen(q)).page;
  if (cmd && hwnd) { screenWatch.cmd(cmd === 'max' && screenWatch.apps.find((a) => a.hwnd === hwnd)?.max ? 'restore' : cmd, hwnd); await new Promise((r) => setTimeout(r, 700)); }
  else if (cmd) windowAction({ min: 'minimize', max: 'maximize', close: 'close', minall: 'minimize_all' }[cmd] || cmd);
  return { target: screenWatch.target, apps: screenWatch.apps, desktop: screenWatch.desktop };
});
ipcMain.handle('bob:search', async (_e, { kind, q } = {}) => {
  try {
    if (kind === 'files') return await search.local(q);
    if (kind === 'youtube') return await search.youtube(q);
    if (kind === 'gemini') return await search.answer(q);
  } catch (e) { return [{ text: `حصلت مشكلة في البحث: ${e.message}` }]; }
  return [];
});
ipcMain.handle('bob:open-item', (_e, item) => openItem(item));
ipcMain.handle('bob:voice', (_e, cmd) => { if (cmd === 'toggle') toggleVoice(); else if (cmd === 'stop') toggleVoice(false); return { on: voice.active, state: voice.state, configured: voice.configured() }; });
ipcMain.on('bob:voice-audio', (_e, b64) => voice.audio(b64));
ipcMain.on('bob:voice-end', () => voice.audioEnd());
ipcMain.on('bob:voice-done', () => voice.playbackDone());
voice.on('state', (state) => { send('bob:voice', { type: 'state', state }); music.duck(state !== 'off').catch(() => {}); });
voice.on('audio', (data) => send('bob:voice', { type: 'audio', data }));
voice.on('interrupted', () => send('bob:voice', { type: 'interrupted' }));
voice.on('you', (text) => send('bob:voice', { type: 'you', text }));
voice.on('bob', (text) => send('bob:voice', { type: 'bob', text }));
voice.on('turn', () => send('bob:voice', { type: 'turn' }));
voice.on('tool', (name) => send('bob:voice', { type: 'tool', name }));
voice.on('error', (e) => {
  if (e === 'goaway') return;
  const msg = /API key not valid|API_KEY_INVALID/i.test(e) ? 'مفتاح Gemini مش شغال، غيّره من الإعدادات ← المفاتيح والإيميلات'
    : /not found|not supported/i.test(e) ? `الموديل "${config.voice?.model || 'gemini-4-live'}" مش متاح، غيّره من config.json (voice.model)`
    : /quota|exhausted|429/i.test(e) ? 'خلصت الحصة المجانية بتاعة Gemini دلوقتي، جرّب بعد شوية'
    : `مش عارف أوصل لـ Gemini: ${e}`;
  say(`🎙️ ${msg}`);
});

// ---------- Updates (installed app only) ----------
let updateFound = null, updating = false;
async function updateLoop(asked = false) {
  if (!packaged || updating) return;
  try { updateFound = await updater.check(app.getVersion()); } catch (e) {
    if (asked) say('مش عارف أوصل لجيت هب دلوقتي، جرّب كمان شوية 📡');
    return;
  }
  if (!updateFound) { if (asked) say(`انت على آخر إصدار (${app.getVersion()}) ✓`); return; }
  const skip = store.get('updateSkip');
  if (!asked && ( (skip?.version === updateFound.version && Date.now() < skip.until))) return;
  (asked ? say : notify)([{ text: `🎁 نزل إصدار جديد: ${updateFound.version}\nأحدّث نفسي؟ هقفل وأرجع لوحدي، وإعداداتك زي ما هي.`, actions: [{ id: 'update', label: 'حدّث دلوقتي' }, { id: 'update_later', label: 'بعدين' }] }]);
}
async function runUpdate() {
  if (!updateFound || updating) return;
  updating = true;
  try {
    let shown = 0;
    say('⬇️ بنزّل الإصدار الجديد...');
    const file = await updater.download(updateFound, (p) => { if (p - shown >= 0.25 && p < 1) { shown = p; say(`⬇️ بنزّل الإصدار الجديد... ${Math.round(p * 100)}%`); } });
    say('🔧 ثواني وراجعلك...');
    await new Promise((r) => setTimeout(r, 1500));
    await updater.install(file);
    app.quit();
  } catch (e) {
    updating = false;
    console.warn('[update]', e.message);
    say([{ text: e.message === 'checksum' ? 'الملف نزل ناقص أو متغير، فمسطبتوش. جرّب تاني' : 'التحديث منفعش. جرّب تاني، أو نزّله بنفسك من جيت هب', actions: [{ id: 'update', label: 'جرّب تاني' }, { id: 'open', label: 'افتح جيت هب', url: updater.PAGE }] }]);
  }
}

function createTray() {
  // the .ico has its own small drawings, Windows picks the one that fits the screen's scale
  tray = new Tray(path.join(__dirname, '..', '..', 'assets', `${who.id}.ico`));
  tray.setToolTip(who.en);
  const menu = () => Menu.buildFromTemplate([
    { label: 'الملخص دلوقتي', click: () => greet() },
    { label: focus.state ? 'إيقاف وضع التركيز 🍅' : 'وضع التركيز 🍅', click: () => handlers.focus({}).then((t) => say(t)) },
    { label: voice.active ? 'اقفل الكلام بالصوت 🎙️' : `كلّم ${who.name} بالصوت 🎙️`, click: () => toggleVoice() },
    { label: quietNow() === 'hour' ? 'خلاص، ارجع كلّمني 👋' : 'سيبني ساعة 🌙', click: () => handlers.quiet({}).then((t) => say(t)) },
    { label: 'نوتة جديدة 📝', click: () => notes.create() },
    { label: 'الألعاب المجانية دلوقتي 🎮', click: async () => say(await freeGamesNow(), { mood: 'hype' }) },
    { label: gaming.active ? 'إيقاف جيمنج مود' : 'تشغيل جيمنج مود', click: () => handlers.gaming_mode({ on: !gaming.active }).then((t) => say(t)) },
    { label: 'YouTube Music (سجّل دخول / افتح)', click: () => require('./services/ytmusic').show() },
    { label: spotify.connected() ? 'Spotify متوصل ✓' : 'Connect Spotify', enabled: !spotify.connected(), click: () => spotify.connect().then(() => say('🎧 سبوتيفاي اتوصل! قولي "شغل..."')).catch((e) => say(`سبوتيفاي: ${e.message}`)) },
    { type: 'separator' },
    { label: win?.isVisible() ? `خبّي ${who.name}` : `اظهر ${who.name}`, click: () => (win.isVisible() ? win.hide() : win.showInactive()) },
    { label: 'افتح config.json', click: () => shell.openPath(CONFIG_FILE) },
    { label: 'الإعداد من جديد (بوب / نوجا، الاسم، المفاتيح...)', click: () => { app.relaunch({ args: [...process.argv.slice(1).filter((x) => x !== '--startup'), '--setup'] }); app.exit(0); } },
    ...(packaged ? [{ label: `شوف لو فيه تحديث (${app.getVersion()})`, click: () => updateLoop(true) }] : []),
    { label: 'خروج', click: () => app.quit() },
  ]);
  tray.on('click', () => tray.popUpContextMenu(menu()));
  tray.on('right-click', () => tray.popUpContextMenu(menu()));
}

app.whenReady().then(() => {
  // Lets the renderer read system audio (loopback) so Bob can dance to the beat.
  session.defaultSession.setDisplayMediaRequestHandler((_req, cb) => {
    desktopCapturer.getSources({ types: ['screen'] }).then((s) => cb({ video: s[0], audio: 'loopback' })).catch(() => cb({}));
  });

  // Opening with Windows is done by the Startup-folder shortcut (npm run shortcuts).
  createWindow();
  createTray();
  startClickWatcher();
  startCursorWatcher();
  win.on('blur', () => send('bob:blur')); // fallback when the hook isn't available

  win.webContents.once('did-finish-load', async () => {
    send('bob:desktop', houseOn());
    if (!settings.get('briefingOnStartup')) return;
    const online = await waitForNetwork();
    if (!online) return say('📡 مفيش نت لسه - اضغط عليّ واختار ☕ الملخص لما النت يرجع');
    setTimeout(greet, STARTUP ? 500 : 2500);
  });

  if (packaged) {
    require('./setup').repair();
    const was = store.get('version'), now = app.getVersion();
    if (was !== now) { store.set('version', now); updater.clean(); if (was && updater.newer(now, was)) setTimeout(() => say(`اتحدثت لإصدار ${now} ✨`), 6000); }
    setTimeout(updateLoop, 3 * 60e3); setInterval(updateLoop, 6 * 3600e3);
  }
  matchLoop(); setInterval(matchLoop, 60e3);
  setTimeout(freeGamesLoop, 2 * 60e3); // first check shortly after start, then every few hours
  setInterval(freeGamesLoop, (config.freeGames.checkEveryHours || 6) * 3600e3);
  setInterval(musicLoop, 8000);
  setTimeout(emailLoop, 45e3); setInterval(emailLoop, (config.email.checkEveryMinutes || 4) * 60e3);
  setTimeout(hourlyLoop, 90e3); setInterval(hourlyLoop, 3600e3);
  setTimeout(() => search.prepare(), 90e3); // the list of files, so the first search is quick
  setInterval(waterLoop, 60e3);
  setInterval(plantsLoop, 10 * 60e3); setTimeout(plantsLoop, 3 * 60e3);
  reminders.start();
  setTimeout(healthLoop, 5 * 60e3); setInterval(healthLoop, 3 * 3600e3);
  setInterval(batteryLoop, 3 * 60e3);
  setInterval(clipLoop, 1200);
  notes.restore();
  screenWatch.start();
  screenWatch.on('desktop', () => send('bob:desktop', houseOn()));
  setTimeout(() => search.warm(), 20e3); // starts the search helper so the first search is instant
  bindHotkeys(); setTimeout(warnHotkeys, 40e3);
  setTimeout(() => keys.warm(), 15e3);

  // Bob says what he did, then gets out of the way while the game loads.
  gaming.on('on', ({ game, closed, braveOpen }) => {
    send('bob:gaming', true); voice.stop();
    const lines = [`🎮 جيمنج مود: ${game}`];
    lines.push(closed.length ? `قفلت ${closed.length} برنامج في الخلفية: ${closed.slice(0, 8).join('، ')}${closed.length > 8 ? '...' : ''}` : 'مفيش برامج زيادة شغالة');
    lines.push('⚡ أداء عالي + إشعارات مقفولة + أولوية عالية للعبة');
    if (braveOpen) lines.push('🦁 متنساش تقفل Brave');
    say(lines.join('\n'), { mood: 'hype' });
    setTimeout(() => gaming.active && win.hide(), 7000);
  });
  let gameStart = 0;
  gaming.on('on', () => { gameStart = Date.now(); });
  gaming.on('off', ({ game, relaunched }) => {
    weekly.logGame(game, gameStart, Date.now());
    send('bob:gaming', false); win.showInactive();
    say(`GG! 🎮 خلصت ${game}؟ رجّعت الإعدادات${relaunched ? ` وفتحت ${relaunched} برنامج تاني` : ''}`);
  });
  if (settings.get('autoGaming')) gaming.start();
});

app.on('window-all-closed', (e) => e.preventDefault());
app.on('will-quit', () => { globalShortcut.unregisterAll(); keys.stop(); voice.stop(); screenWatch.stop(); });