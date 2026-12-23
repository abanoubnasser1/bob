// Bob and the screen: knows which window is in front, which apps are open, whether you're on the
// empty desktop (for his house), can minimize / maximize / close windows, and can read the screen
// (window screenshot -> Gemini) to summarize it or answer a question about it.
const { spawn } = require('child_process');
const path = require('path');
const EventEmitter = require('events');
const { config } = require('../config');

const SKIP_CLS = new Set(['Shell_TrayWnd', 'Shell_SecondaryTrayWnd', 'Progman', 'WorkerW', 'Windows.UI.Core.CoreWindow', 'NotifyIconOverflowWindow', 'TopLevelWindowForOverflowXamlIsland', 'XamlExplorerHostIslandWindow']);

class Screen extends EventEmitter {
  constructor() { super(); this.proc = null; this.fg = null; this.target = null; this.apps = []; this.desktop = false; this.where = null; }

  start() {
    if (this.proc) return;
    const ps = path.join(__dirname, 'winwatch.ps1');
    const w = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', ps, '-BobPid', String(process.pid)], { windowsHide: true });
    w.stdout.setEncoding('utf8');
    let buf = '';
    w.stdout.on('data', (d) => {
      buf += d; let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (line) try { this.update(JSON.parse(line)); } catch {}
      }
    });
    w.on('exit', () => { if (this.proc === w) { this.proc = null; setTimeout(() => this.start(), 5000); } });
    this.proc = w; this.seen = Date.now();
    // watchdog: no heartbeat for 10s = stuck -> assume windows are open (no house over your apps) and restart it
    clearInterval(this.dog);
    this.dog = setInterval(() => {
      if (this.proc !== w || Date.now() - this.seen < 10e3) return;
      if (this.desktop) { this.desktop = false; this.emit('desktop', false); }
      clearInterval(this.dog); this.proc = null; w.kill();
      setTimeout(() => this.start(), 2000);
    }, 3000);
  }
  stop() { const w = this.proc; this.proc = null; w?.kill(); }

  update({ fg, apps }) {
    this.seen = Date.now();
    this.fg = fg;
    this.apps = (apps || []).filter((a) => a.hwnd);
    // the window you were last using (not Bob, not the desktop/taskbar) = what "this window" means
    if (fg?.hwnd && !fg.bob && !SKIP_CLS.has(fg.cls) && fg.title) this.target = { hwnd: fg.hwnd, title: fg.title, proc: fg.proc };
    const ignore = (config.house?.ignoreApps || []).map((x) => x.toLowerCase());
    // only windows on Bob's own screen count (`where` = its corner, { x, y }); a window we can't place counts too
    const here = this.where?.();
    const visible = this.apps.filter((a) => !ignore.includes(String(a.proc).toLowerCase()) && (!here || !a.on?.length || a.on.some((c) => { const [x, y] = c.split(',').map(Number); return Math.abs(x - here.x) < 5 && Math.abs(y - here.y) < 5; })));
    const desk = visible.length === 0; // nothing open there -> you're looking at the desktop
    if (desk !== this.desktop) { this.desktop = desk; this.emit('desktop', desk); }
    this.emit('fg', fg);
  }
  isOpen(hwnd) { return this.apps.some((a) => a.hwnd === hwnd); }

  cmd(cmd, hwnd = 0) { this.proc?.stdin.write(`${JSON.stringify({ cmd, hwnd })}\n`); }

  // find an open window by app name / title words ("كروم", "chrome", "word")
  find(name) {
    if (!name) return this.target;
    const n = String(name).toLowerCase().trim();
    const alias = { 'كروم': 'chrome', 'جوجل كروم': 'chrome', 'براف': 'brave', 'بريف': 'brave', 'ايدج': 'msedge', 'إيدج': 'msedge', 'وورد': 'winword', 'ورد': 'winword', 'اكسل': 'excel', 'إكسل': 'excel', 'باوربوينت': 'powerpnt', 'سبوتيفاي': 'spotify', 'ديسكورد': 'discord', 'فايل اكسبلورر': 'explorer', 'الملفات': 'explorer', 'تيليجرام': 'telegram', 'واتساب': 'whatsapp', 'فيجوال ستوديو': 'code', 'في اس كود': 'code', 'ستيم': 'steam' }[n] || n;
    return this.apps.filter((a) => String(a.proc).toLowerCase().includes(alias) || String(a.title).toLowerCase().includes(alias));
  }

  // window screenshot -> Gemini (image + question)
  async look(question, capture) {
    const t = this.target;
    const img = await capture(t?.hwnd);
    if (!img) throw new Error('مش قادر أصوّر الشاشة');
    const key = config.gemini?.apiKey || process.env.GEMINI_API_KEY;
    if (!key) throw new Error('nokey');
    const prompt = question
      ? `ده سكرين شوت للشباك اللي المستخدم فاتحه${t ? ` (${t.proc}: ${t.title})` : ''}. جاوب على سؤاله بالمصري العامي باختصار: ${question}`
      : `ده سكرين شوت للشباك اللي المستخدم فاتحه${t ? ` (${t.proc}: ${t.title})` : ''}. لخّص المعروض بالمصري العامي في ٣-٦ سطور: إيه ده، وأهم النقط/الأرقام اللي فيه، ولو فيه حاجة مطلوبة منه (رد، ميعاد، خطأ) قوله.`;
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${config.search?.answerModel || 'gemini-3.5-flash-lite'}:generateContent`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, signal: AbortSignal.timeout(40000),
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ inline_data: { mime_type: 'image/jpeg', data: img } }, { text: prompt }] }] }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(/quota|exhaust/i.test(j.error?.message || '') ? 'خلصت الحصة المجانية لـ Gemini دلوقتي' : j.error?.message || `HTTP ${r.status}`);
    return { text: (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim(), target: t };
  }
}

module.exports = new Screen();
