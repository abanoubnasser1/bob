// Gaming mode. When a game starts Bob:
//  - closes every background / tray app in your session, except keepApps + essentials
//    (Windows, drivers, game launchers & anti-cheat, mouse/keyboard software, antivirus, dev tools).
//    Apps with an open window are left alone (unsaved work) unless listed in closeApps.
//  - switches to High Performance power (or the "Best performance" overlay on laptops)
//  - turns off Windows notifications, boosts the game's priority, lowers Discord/browsers
// When the game exits everything is restored and the closed apps are started again.
const { execFile } = require('child_process');
const { EventEmitter } = require('events');
const path = require('path');
const { config, store } = require('../config');

const HIGH_PERF = '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c';
const BEST_PERF_OVERLAY = 'ded574b5-45a0-4f42-8737-46345c09c238';
const GAME_DIRS = /\\steamapps\\common\\|\\Epic Games\\|\\XboxGames\\|\\Riot Games\\|\\Ubisoft Game Launcher\\games\\|\\EA Games\\|\\GOG Galaxy\\Games\\/i;
const NOT_GAMES = /^(steam|steamwebhelper|steamservice|gameoverlayui|EpicGamesLauncher|EpicWebHelper|EpicOnlineServices.*|UnrealCEFSubProcess|CrashReportClient|UnityCrashHandler.*|vc_redist.*|dxsetup|.*setup.*|.*installer.*|EasyAntiCheat.*|BEService|.*Launcher.*|RiotClient.*)$/i;

// Never closed (process name, case-insensitive).
const ESSENTIAL = new RegExp('^(' + [
  // Windows shell & input
  'explorer', 'dwm', 'csrss', 'winlogon', 'sihost', 'ctfmon', 'taskhostw', 'runtimebroker', 'search(host|app|ui)', 'startmenuexperiencehost',
  'shellexperiencehost', 'shellhost', 'textinputhost', 'securityhealth.*', 'smartscreen', 'applicationframehost', 'systemsettings', 'lockapp',
  'dllhost', 'fontdrvhost', 'audiodg', 'conhost', 'openconsole', 'windowsterminal', 'backgroundtaskhost', 'useroobebroker', 'tabtip', 'osk',
  'widgets', 'widgetservice', 'msedgewebview2', 'crossdeviceresume', '.*ime.*',
  // dev tools & Bob himself
  'powershell', 'pwsh', 'cmd', 'node', 'bash', 'mintty', 'git', 'code', 'cursor', 'claude', 'electron',
  // GPU / audio / touchpad drivers & laptop control centres
  'nv.*', 'nvidia.*', 'radeonsoftware', 'amd.*', 'atiec.*', 'cncmd', 'igfx.*', 'intel.*', 'rtk.*', 'realtek.*', 'ravbg.*', 'nahimic.*',
  'dolby.*', 'waves.*', 'maxx.*', 'syntp.*', 'etd.*', 'elan.*', 'asus.*', 'armourycrate.*', 'rog.*', 'lenovo.*', 'legion.*', 'vantage.*',
  'msi.*', 'dragoncenter.*', 'dell.*', 'alienware.*', 'hp.*', 'omen.*', 'acer.*', 'predator.*', 'nitrosense.*',
  // mice / keyboards / headsets
  'lghub.*', 'logi.*', 'razer.*', 'rzsynapse.*', 'synapse.*', 'corsair.*', 'icue.*', 'steelseries.*', 'hyperx.*', 'ngenuity.*', 'wooting.*',
  // game launchers, anti-cheat, overlays, recording
  'steam.*', 'gameoverlayui', 'epicgames.*', 'epicwebhelper', 'epiconlineservices.*', 'easyanticheat.*', 'beservice', 'battleye.*', 'vgtray', 'vgc',
  'riotclient.*', 'battle\\.net', 'agent', 'eadesktop', 'eabackgroundservice', 'origin.*', 'upc', 'ubisoftconnect', 'galaxyclient.*',
  'xbox.*', 'gamebar.*', 'gamingservices.*', 'obs.*', 'msiafterburner', 'rtss', 'rtsshooksloader.*', 'medal.*',
  // antivirus
  'msmpeng', 'nissrv', 'mbam.*', 'avast.*', 'avg.*', 'avp.*', 'kaspersky.*', 'eset.*', 'ekrn', 'egui', 'bitdefender.*', 'bdagent', 'norton.*', 'mcafee.*',
].join('|') + ')$', 'i');

function ps(script) {
  return new Promise((resolve, reject) =>
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (err, out) => (err ? reject(err) : resolve(out.trim()))));
}
const psq = (s) => `'${String(s).replace(/'/g, "''")}'`;

// All processes in this user session, with window + command line info.
async function listProcesses() {
  const out = await ps(`
    $s = (Get-Process -Id $PID).SessionId
    $cim = @{}; Get-CimInstance Win32_Process -Filter "SessionId=$s" | ForEach-Object { $cim[[int]$_.ProcessId] = $_ }
    Get-Process | Where-Object { $_.SessionId -eq $s -and $_.Path } | ForEach-Object {
      $c = $cim[$_.Id]
      [pscustomobject]@{ Id = $_.Id; Name = $_.ProcessName; Path = $_.Path; Win = [int64]$_.MainWindowHandle; Cmd = $c.CommandLine; Parent = [int]$c.ParentProcessId }
    } | ConvertTo-Json -Compress`);
  return out ? [].concat(JSON.parse(out)) : [];
}

function findGame(procs) {
  const extra = new Set((config.gaming.extraGames || []).map((s) => s.toLowerCase()));
  return procs.find((p) => extra.has(p.Name.toLowerCase()) || (GAME_DIRS.test(p.Path) && !NOT_GAMES.test(p.Name)));
}

// Decide what to close. Returns { close: [proc], keptWindowed: [names] }
function plan(procs, game) {
  const g = config.gaming;
  const keep = (g.keepApps || []).map((s) => s.toLowerCase());
  const force = new Set((g.closeApps || []).map((s) => s.toLowerCase()));
  const gameDir = game ? path.dirname(game.Path).toLowerCase() : null;
  const isKept = (p) => {
    const n = p.Name.toLowerCase(), pth = p.Path.toLowerCase();
    if (force.has(n)) return false;
    return ESSENTIAL.test(p.Name) || keep.some((k) => n.includes(k)) ||
      pth.startsWith('c:\\windows\\') || pth.includes('\\windowsapps\\') || GAME_DIRS.test(p.Path) ||
      (gameDir && pth.startsWith(gameDir)) || p.Id === process.pid;
  };
  // Group by install folder: if any process of an app has a visible window, keep the whole app.
  const dirOf = (p) => path.dirname(p.Path).toLowerCase();
  const windowedDirs = new Set(procs.filter((p) => p.Win !== 0 && !force.has(p.Name.toLowerCase())).map(dirOf));
  const close = [], keptWindowed = new Set();
  for (const p of procs) {
    if (isKept(p)) continue;
    if (windowedDirs.has(dirOf(p)) && !force.has(p.Name.toLowerCase())) { keptWindowed.add(p.Name); continue; }
    close.push(p);
  }
  return { close, keptWindowed: [...keptWindowed] };
}

// The process(es) to start again later: the "root" of each app (not Chromium/Electron helpers).
function relaunchList(closed) {
  const ids = new Set(closed.map((p) => p.Id));
  const seen = new Set();
  return closed.filter((p) => !ids.has(p.Parent) && !/--type=/.test(p.Cmd || '')).filter((p) => {
    const k = p.Path.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true;
  }).map((p) => {
    const cmd = (p.Cmd || '').trim();
    const args = cmd.startsWith('"') ? cmd.slice(cmd.indexOf('"', 1) + 1).trim() : cmd.split(/\s+/).slice(1).join(' ');
    return { path: p.Path, args };
  });
}

class Gaming extends EventEmitter {
  constructor() { super(); this.active = null; this.manual = false; }

  start(intervalMs = 15000) {
    const tick = async () => {
      try {
        const procs = await listProcesses();
        const game = findGame(procs);
        if (game && !this.active) await this.enable(game, false, procs);
        else if (!game && this.active && !this.manual) await this.disable();
      } catch (e) { console.warn('[gaming]', e.message); }
    };
    clearInterval(this.timer);
    tick();
    this.timer = setInterval(tick, intervalMs);
  }
  // stop watching for games (settings: auto gaming mode off). Manual gaming mode still works.
  stopWatching() { clearInterval(this.timer); this.timer = null; }

  // What gaming mode would close right now (nothing is closed).
  async preview() {
    const procs = await listProcesses();
    const game = findGame(procs);
    return { game: game?.Name || null, ...plan(procs, game) };
  }

  async enable(game = null, manual = false, procs = null) {
    const g = config.gaming;
    this.manual = manual;
    this.active = game || { Name: 'manual' };
    const backup = {};
    let closedNames = [], braveOpen = false;
    try {
      procs = procs || await listProcesses();
      braveOpen = procs.some((p) => /^brave$/i.test(p.Name));

      // 1) close background apps
      const { close } = plan(procs, game);
      if (close.length) {
        backup.relaunch = g.relaunchAfter ? relaunchList(close) : [];
        await ps(`Stop-Process -Id ${close.map((p) => Number(p.Id)).join(',')} -Force -ErrorAction SilentlyContinue`).catch(() => {});
        closedNames = [...new Set(close.map((p) => p.Name))];
      }

      // 2) power: High Performance plan, or the Best performance overlay if the plan doesn't exist (most laptops)
      if (g.highPerformancePower) {
        const cur = (await ps('powercfg /getactivescheme').catch(() => '')).match(/[0-9a-f-]{36}/i)?.[0];
        if (cur && cur !== HIGH_PERF) backup.scheme = cur;
        await ps(`powercfg /setactive ${HIGH_PERF}`).catch(() => {});
        const now = (await ps('powercfg /getactivescheme').catch(() => '')).match(/[0-9a-f-]{36}/i)?.[0];
        if (now !== HIGH_PERF) {
          backup.overlay = (await ps("(Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Power\\User\\PowerSchemes' -ErrorAction SilentlyContinue).ActiveOverlayAcPowerScheme").catch(() => '')) || '00000000-0000-0000-0000-000000000000';
          await ps(`powercfg /overlaysetactive ${BEST_PERF_OVERLAY}`).catch(() => {});
        }
      }

      // 3) Windows Game Mode on, notifications off
      await ps("Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\GameBar' -Name AutoGameModeEnabled -Value 1 -Type DWord").catch(() => {});
      if (g.muteNotifications) {
        backup.toast = await ps("(Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\PushNotifications' -ErrorAction SilentlyContinue).ToastEnabled").catch(() => '');
        await ps("Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\PushNotifications' -Name ToastEnabled -Value 0 -Type DWord").catch(() => {});
      }

      // 4) priorities
      if (game?.Id) await ps(`(Get-Process -Id ${Number(game.Id)}).PriorityClass = 'High'`).catch(() => {});
      if (g.lowerPriority?.length) {
        await ps(`Get-Process -Name ${g.lowerPriority.map(psq).join(',')} -ErrorAction SilentlyContinue | ForEach-Object { try { $_.PriorityClass = 'BelowNormal' } catch {} }`).catch(() => {});
      }
    } catch (e) { console.warn('[gaming] enable', e.message); }
    store.set('gamingBackup', backup);
    this.emit('on', { game: this.active.Name, closed: closedNames, braveOpen });
    return closedNames;
  }

  async disable() {
    if (!this.active) return;
    const name = this.active.Name;
    const g = config.gaming;
    const b = store.get('gamingBackup', {});
    this.active = null; this.manual = false;
    let relaunched = 0;
    if (g.restoreOnExit) {
      if (b.scheme) await ps(`powercfg /setactive ${b.scheme}`).catch(() => {});
      if (b.overlay) await ps(`powercfg /overlaysetactive ${b.overlay}`).catch(() => {});
      if (g.muteNotifications) await ps(`Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\PushNotifications' -Name ToastEnabled -Value ${b.toast === '0' ? 0 : 1} -Type DWord`).catch(() => {});
      if (g.lowerPriority?.length) await ps(`Get-Process -Name ${g.lowerPriority.map(psq).join(',')} -ErrorAction SilentlyContinue | ForEach-Object { try { $_.PriorityClass = 'Normal' } catch {} }`).catch(() => {});
      for (const r of b.relaunch || []) {
        const args = r.args ? ` -ArgumentList ${psq(r.args)}` : '';
        await ps(`Start-Process -FilePath ${psq(r.path)}${args} -WorkingDirectory ${psq(path.dirname(r.path))} -WindowStyle Minimized`).then(() => relaunched++).catch(() => {});
      }
    }
    store.set('gamingBackup', {});
    this.emit('off', { game: name, relaunched });
  }
}

module.exports = new Gaming();
