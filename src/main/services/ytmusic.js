// YouTube Music itself (music.youtube.com), so YouTube songs need no little video next to Bob.
// Where it plays:
//   - Brave (default when it's installed): its Shields block most of the ads. Bob starts it with a profile of its
//     own (data/brave-ytmusic: your normal Brave is never touched), off-screen, and drives it over the DevTools
//     protocol on 127.0.0.1 only. Sign in once from the tray menu: "YouTube Music".
//   - otherwise (or config music.youtubeIn = "bob"): a hidden window of Bob's own (Electron).
// music.js drives it: load a song, play/pause/seek/volume; it reports progress + when a song is over.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { BrowserWindow, shell, app } = require('electron');
const WebSocket = require('ws');
const { config, DATA_DIR } = require('../config');

const BRAVE = [
  path.join(process.env.ProgramFiles || 'C:\\Program Files', 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
  path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
  path.join(process.env.LOCALAPPDATA || '', 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
].find((p) => { try { return fs.existsSync(p); } catch { return false; } });
const useBrave = () => Boolean(BRAVE) && config.music?.youtubeIn !== 'bob';
const HOME_URL = 'https://music.youtube.com/';
let quitting = false;
app.on('before-quit', () => { quitting = true; brave.close(); if (own.win && !own.win.isDestroyed()) own.win.destroy(); }); // destroy: the page's own "leave site?" would cancel the quit

// ---------- host 1: Brave over the DevTools protocol ----------
const brave = {
  proc: null, ws: null, seq: 0, wait: new Map(), win: null,
  dir: path.join(DATA_DIR, 'brave-ytmusic'),
  async start(url) {
    if (this.ws?.readyState === WebSocket.OPEN) return;
    fs.mkdirSync(this.dir, { recursive: true });
    const portFile = path.join(this.dir, 'DevToolsActivePort');
    if (!this.proc || this.proc.exitCode != null) {
      try { fs.unlinkSync(portFile); } catch {}
      this.proc = spawn(BRAVE, [`--user-data-dir=${this.dir}`, '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1', '--no-first-run',
        '--no-default-browser-check', '--autoplay-policy=no-user-gesture-required',
        // off-screen counts as "covered", and a covered page stalls the song at 0:00: keep it running like a visible one
        '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--window-size=1000,720', '--window-position=-32000,-32000', `--app=${url || HOME_URL}`], { detached: false, stdio: 'ignore' });
      this.proc.on('exit', () => { this.proc = null; this.ws = null; });
    }
    let port = null;
    for (let i = 0; i < 40 && !port; i++) { await new Promise((r) => setTimeout(r, 250)); try { port = Number(fs.readFileSync(portFile, 'utf8').split('\n')[0]); } catch {} }
    if (!port) throw new Error('Brave مفتحش');
    let page = null;
    for (let i = 0; i < 20 && !page; i++) {
      const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()).catch(() => []);
      page = list.find((t) => t.type === 'page' && /music\.youtube\.com/.test(t.url)) || list.find((t) => t.type === 'page');
      if (!page) await new Promise((r) => setTimeout(r, 300));
    }
    if (!page) throw new Error('Brave مفتحش يوتيوب ميوزيك');
    await new Promise((res, rej) => {
      const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false });
      ws.on('open', () => { this.ws = ws; res(); });
      ws.on('error', rej);
      ws.on('close', () => { if (this.ws === ws) this.ws = null; });
      ws.on('message', (b) => { let m; try { m = JSON.parse(b); } catch { return; }
        // "leave this page?" between two songs: nobody can see it to answer, and the page freezes until someone does
        if (m.method === 'Page.javascriptDialogOpening') { this.dialogs = (this.dialogs || 0) + 1; this.send('Page.handleJavaScriptDialog', { accept: true }); return; }
        const w = this.wait.get(m.id); if (w) { this.wait.delete(m.id); w(m); } });
    });
    await this.send('Page.enable');
    const t = await this.send('Browser.getWindowForTarget'); this.win = t?.result?.windowId;
    this.hide(); // hidden off-screen (still 'visible' to Brave, so it keeps playing); the tray's "YouTube Music" brings it up
  },
  send(method, params = {}) {
    return new Promise((res) => {
      if (this.ws?.readyState !== WebSocket.OPEN) return res(null);
      const id = ++this.seq; this.wait.set(id, res); this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => { if (this.wait.delete(id)) res(null); }, 8000);
    });
  },
  state(windowState) { if (this.win != null) this.send('Browser.setWindowBounds', { windowId: this.win, bounds: { windowState } }); },
  hide() { if (this.win != null) this.send('Browser.setWindowBounds', { windowId: this.win, bounds: { windowState: 'normal', left: -32000, top: -32000 } }); },
  async navigate(url) { await this.start(url); await this.send('Page.navigate', { url }); },
  async js(code) { const r = await this.send('Runtime.evaluate', { expression: code, returnByValue: true, awaitPromise: true, userGesture: true }); return r?.result?.result?.value ?? null; },
  async show() { await this.start(HOME_URL); if (this.win != null) await this.send('Browser.setWindowBounds', { windowId: this.win, bounds: { windowState: 'normal', left: 120, top: 80, width: 1000, height: 720 } }); this.send('Page.bringToFront'); },
  close() { try { this.proc?.kill(); } catch {} },
};

// ---------- host 2: a hidden Electron window ----------
const own = {
  win: null,
  ensure() {
    if (this.win && !this.win.isDestroyed()) return this.win;
    this.win = new BrowserWindow({ width: 1100, height: 760, show: false, title: 'YouTube Music', autoHideMenuBar: true,
      webPreferences: { partition: 'persist:ytmusic', autoplayPolicy: 'no-user-gesture-required', contextIsolation: true, sandbox: true } });
    this.win.on('close', (e) => { if (!quitting) { e.preventDefault(); this.win.hide(); } }); // closing just hides it
    this.win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
    return this.win;
  },
  async navigate(url) { await this.ensure().loadURL(url).catch(() => {}); },
  js(code) { return this.win && !this.win.isDestroyed() ? this.win.webContents.executeJavaScript(code, true).catch(() => null) : Promise.resolve(null); },
  show() { this.ensure(); if (!this.win.webContents.getURL()) this.win.loadURL(HOME_URL).catch(() => {}); this.win.show(); this.win.focus(); },
};
// if a song hasn't started in Brave after 15 s, that one song plays in Bob's own hidden window (which has no ad
// blocking) and the next song tries Brave again; only two in a row give Brave a rest for 20 minutes
let stuck = 0, restUntil = 0, at = null;
const pick = () => (useBrave() && Date.now() > restUntil ? brave : own);
const host = () => at || pick();
const SKIP = '.ytp-skip-ad-button, .ytp-ad-skip-button-modern, .ytp-ad-skip-button'; // YouTube's own "Skip" button

// ---------- the player ----------
let want = null, started = false, ended = false, vol = 70, timer = null, loadedAt = 0;
let report = () => {};
const js = (code) => host().js(code);

async function tick() {
  if (!want) return;
  const mine = want;
  const r = await js(`(() => { const v = document.querySelector('video'); const id = new URL(location.href).searchParams.get('v');
    if (v && Math.abs(v.volume - ${vol / 100}) > 0.01) v.volume = ${vol / 100};
    return v ? { p: !v.paused, t: v.currentTime * 1000, d: (v.duration || 0) * 1000, e: v.ended, ad: Boolean(document.querySelector('.ad-showing')), sk: [...document.querySelectorAll('${SKIP}')].some((b) => b.offsetWidth), id } : { id }; })()`);
  if (!want || want !== mine) return;
  // (the last song's page may still be there for a moment: it doesn't count)
  if (r?.p && r.t > 0 && (r.id === want || Date.now() - loadedAt > 5000)) { started = true; if (host() === brave) stuck = 0; }
  if (!started && host() === brave && Date.now() - loadedAt > 15000) { // stuck in Brave -> play it in Bob's window
    if (++stuck >= 2) { restUntil = Date.now() + 20 * 60e3; stuck = 0; }
    console.warn('[ytmusic] brave stuck, this song plays in own window'); brave.js(`document.querySelector('video')?.pause()`);
    return load(want, own);
  }
  if (!r) return;
  // the song is over: it ended, or YouTube Music moved on to its own next song (our queue decides what's next)
  if (started && !ended && ((r.e && !r.ad) || (r.id && r.id !== want))) {
    ended = true; if (r.id !== want) await js(`document.querySelector('video')?.pause()`);
    return report({ type: 'ended', source: 'youtube' });
  }
  report({ type: 'state', source: 'youtube', playing: Boolean(r.p), progress: r.t || 0, duration: r.d || 0, ad: Boolean(r.ad), canSkip: Boolean(r.ad && r.sk) });
}

async function load(id, where = pick()) {
  if (at && at !== where) at.js(`document.querySelector('video')?.pause()`); // never two songs at once
  at = where; want = id; started = false; ended = false; loadedAt = Date.now();
  clearInterval(timer); timer = setInterval(tick, 1000);
  try { await host().navigate(`https://music.youtube.com/watch?v=${encodeURIComponent(id)}`); } catch (e) {
    if (host() === brave) { console.warn('[ytmusic] brave:', e.message); at = own; await own.navigate(`https://music.youtube.com/watch?v=${encodeURIComponent(id)}`); }
  }
}
async function cmd(m) {
  if (m.cmd === 'load') return load(m.item.id).then(() => (m.volume != null ? cmd({ cmd: 'volume', value: m.volume }) : null));
  if (m.cmd === 'stop') { if (!want) return null; want = null; clearInterval(timer); return js(`document.querySelector('video')?.pause()`); }
  if (m.cmd === 'skipad') return js(`[...document.querySelectorAll('${SKIP}')].find((b) => b.offsetWidth)?.click()`);
  if (m.cmd === 'play') return js(`document.querySelector('video')?.play()`);
  if (m.cmd === 'pause') return js(`document.querySelector('video')?.pause()`);
  if (m.cmd === 'toggle') return js(`(() => { const v = document.querySelector('video'); if (v) v.paused ? v.play() : v.pause(); })()`);
  if (m.cmd === 'seek') return js(`(() => { const v = document.querySelector('video'); if (v) v.currentTime = ${Number(m.value) / 1000 || 0}; })()`);
  if (m.cmd === 'volume') { vol = Math.max(0, Math.min(100, Number(m.value) || 0)); return js(`(() => { const v = document.querySelector('video'); if (v) v.volume = ${vol / 100}; })()`); }
}
// the tray's "YouTube Music" item: show it (to sign in once, or to see the video / lyrics there)
const show = () => { stuck = 0; restUntil = 0; return (useBrave() ? brave : own).show(); }; // after signing in, try Brave again

module.exports = { cmd, show, onState: (fn) => { report = fn; }, inBrave: useBrave };
