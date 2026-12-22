// Focus mode (Pomodoro): 25 min focus / 5 min break (every 4th break = 15 min).
// While focusing, watches the window in front (title only) and Bob yells when it's YouTube & co.
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const { config, store } = require('../config');

const WATCH_PS = `
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public class BobFG {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
}
"@
$last = $null
while ($true) {
  $sb = New-Object System.Text.StringBuilder 512
  [void][BobFG]::GetWindowText([BobFG]::GetForegroundWindow(), $sb, 512)
  $t = $sb.ToString()
  if ($t -ne $last) { [Console]::Out.WriteLine($t); [Console]::Out.Flush(); $last = $t }
  Start-Sleep -Milliseconds 1500
}`;

class Focus extends EventEmitter {
  constructor() { super(); this.state = null; this.timer = null; this.watcher = null; this.lastYell = 0; this.title = ''; }

  get cfg() { return { focus: 25, short: 5, long: 15, blockList: ['YouTube', 'Facebook', 'TikTok', 'Instagram', 'Netflix', 'Shahid', 'Reddit', 'Twitch'], ...(config.focus || {}) }; }

  start(minutes) {
    this.stop(true);
    this.state = { phase: 'focus', round: 1, minutes: minutes || this.cfg.focus, endsAt: Date.now() + (minutes || this.cfg.focus) * 60e3 };
    this.schedule(); this.watch(true);
    this.emit('change', this.state);
  }

  stop(silent) {
    clearTimeout(this.timer); this.watch(false);
    const was = this.state; this.state = null;
    if (!silent && was) this.emit('change', null);
  }

  schedule() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.next(), Math.max(0, this.state.endsAt - Date.now()));
  }

  next() {
    const s = this.state; if (!s) return;
    if (s.phase === 'focus') {
      const log = store.get('focusLog') || [];
      log.push({ at: Date.now(), min: s.minutes });
      store.set('focusLog', log.filter((x) => Date.now() - x.at < 60 * 864e5));
      const long = s.round % 4 === 0;
      const min = long ? this.cfg.long : this.cfg.short;
      this.state = { ...s, phase: 'break', minutes: min, endsAt: Date.now() + min * 60e3 };
      this.watch(false);
      this.emit('phase', { phase: 'break', round: s.round, minutes: min, long });
    } else {
      const min = this.cfg.focus;
      this.state = { ...s, phase: 'focus', round: s.round + 1, minutes: min, endsAt: Date.now() + min * 60e3 };
      this.watch(true);
      this.emit('phase', { phase: 'focus', round: s.round + 1, minutes: min });
    }
    this.schedule();
    this.emit('change', this.state);
  }

  // foreground-window watcher, only while focusing
  watch(on) {
    if (!on) { if (this.watcher) { this.watcher.kill(); this.watcher = null; } return; }
    if (this.watcher) return;
    const w = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', WATCH_PS], { windowsHide: true });
    w.stdout.setEncoding('utf8');
    let buf = '';
    w.stdout.on('data', (d) => {
      buf += d; const lines = buf.split(/\r?\n/); buf = lines.pop();
      for (const t of lines) this.onTitle(t.trim());
    });
    w.on('exit', () => { if (this.watcher === w) this.watcher = null; });
    this.watcher = w;
  }

  onTitle(t) {
    this.title = t;
    if (this.state?.phase !== 'focus' || !t) return;
    const hit = this.cfg.blockList.find((b) => new RegExp(`\\b${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(t));
    if (!hit) return;
    if (Date.now() - this.lastYell < 20000) return; // don't spam - again after 20s if you're still there
    this.lastYell = Date.now();
    const yells = store.get('focusYells') || 0; store.set('focusYells', yells + 1);
    this.emit('distracted', { site: hit, title: t });
  }
}

module.exports = new Focus();
