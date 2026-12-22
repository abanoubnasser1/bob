// Keeps an eye on the PC: free space on each drive, the battery (laptops), and how big the Downloads
// folder got. Bob warns once in a while (never spams) and can move old Downloads files to the Recycle
// Bin when you press the button (shell.trashItem = you can restore them).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { store } = require('../config');

const GB = 1024 ** 3;
const gb = (b) => (b / GB >= 10 ? Math.round(b / GB) : Math.round((b / GB) * 10) / 10);
const DOWNLOADS = path.join(os.homedir(), 'Downloads');
const OLD_DAYS = 60;

function ps(cmd) {
  return new Promise((res) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { windowsHide: true, timeout: 15000 }, (e, out) => res(e ? '' : String(out))));
}

async function drives() {
  const out = await ps('Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" | Select-Object DeviceID,Size,FreeSpace | ConvertTo-Json -Compress');
  let list = []; try { list = [].concat(JSON.parse(out || '[]')); } catch {}
  return list.filter((d) => d.Size > 0).map((d) => ({ drive: d.DeviceID, size: d.Size, free: d.FreeSpace, pct: Math.round((d.FreeSpace / d.Size) * 100) }));
}

async function battery() {
  const out = await ps('Get-CimInstance Win32_Battery | Select-Object EstimatedChargeRemaining,BatteryStatus | ConvertTo-Json -Compress');
  try {
    const b = [].concat(JSON.parse(out))[0];
    if (!b) return null;
    // BatteryStatus 1 = discharging, 2 = on AC
    return { pct: b.EstimatedChargeRemaining, charging: b.BatteryStatus !== 1 };
  } catch { return null; }
}

// Downloads: total size + the files you haven't touched in OLD_DAYS (top level only: folders you made stay)
function downloads() {
  let total = 0; const old = [];
  const cutoff = Date.now() - OLD_DAYS * 864e5;
  const walk = (dir, depth) => {
    let ents = []; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = path.join(dir, e.name);
      try {
        if (e.isDirectory()) { if (depth < 4) walk(p, depth + 1); continue; }
        const st = fs.statSync(p); total += st.size;
        if (depth === 0 && Math.max(st.mtimeMs, st.atimeMs) < cutoff) old.push({ path: p, size: st.size });
      } catch {}
    }
  };
  walk(DOWNLOADS, 0);
  old.sort((a, b) => b.size - a.size);
  return { dir: DOWNLOADS, total, old, oldSize: old.reduce((s, f) => s + f.size, 0) };
}

// rich page for the bubble
async function report() {
  const [ds, bat] = await Promise.all([drives(), battery()]);
  const dl = downloads();
  const rows = ds.map((d) => ({ icon: '💽', label: `الهارد ${d.drive}`, sub: `فاضي ${gb(d.free)} من ${gb(d.size)} جيجا`, value: `${d.pct}٪`, tone: d.pct < 10 ? 'down' : d.pct > 30 ? 'up' : null }));
  if (bat) rows.push({ icon: bat.charging ? '🔌' : '🔋', label: 'البطارية', sub: bat.charging ? 'بتشحن' : 'على البطارية', value: `${bat.pct}٪`, tone: bat.pct < 20 && !bat.charging ? 'down' : null });
  rows.push({ icon: '📥', label: 'Downloads', sub: dl.old.length ? `${dl.old.length} ملف ماتلمسوش من أكتر من ${OLD_DAYS} يوم (${gb(dl.oldSize)} جيجا)` : 'مفيش ملفات قديمة', value: `${gb(dl.total)} ج`, open: { kind: 'path', target: dl.dir } });
  const page = { kind: 'list', title: '🖥️ حالة الجهاز', rows };
  if (dl.old.length) page.actions = [{ id: 'clean_downloads', label: `ارمي القديم في سلة المهملات (${gb(dl.oldSize)} ج)` }, { id: 'open_downloads', label: 'افتح Downloads' }];
  const text = `حالة الجهاز:\n${rows.map((r) => `${r.label}: ${r.sub} (${r.value})`).join('\n')}`;
  return { page, text };
}

// trash (not delete) the old top-level Downloads files
async function cleanDownloads(trashItem) {
  const { old } = downloads();
  let n = 0, size = 0;
  for (const f of old) { try { await trashItem(f.path); n++; size += f.size; } catch {} }
  return { n, size: gb(size) };
}

// warnings worth a bubble, at most once per kind per `every` hours
function once(kind, hours) {
  const seen = store.get('pcWarned') || {};
  if (Date.now() - (seen[kind] || 0) < hours * 3600e3) return false;
  seen[kind] = Date.now(); store.set('pcWarned', seen);
  return true;
}
async function check() {
  const out = [];
  for (const d of await drives()) {
    if ((d.pct < 10 || d.free < 15 * GB) && once(`disk${d.drive}`, 24)) out.push({ text: `💽 المساحة على ${d.drive} قربت تخلص: فاضي ${gb(d.free)} جيجا بس (${d.pct}٪)`, action: { id: 'pc_health', label: 'وريني' } });
  }
  const dl = downloads();
  if (dl.oldSize > 3 * GB && once('downloads', 24 * 7)) out.push({ text: `📥 فولدر Downloads فيه ${gb(dl.oldSize)} جيجا ملفات قديمة ماتلمستش من ${OLD_DAYS} يوم`, action: { id: 'pc_health', label: 'وريني' } });
  return out;
}
async function batteryCheck() {
  const b = await battery();
  if (!b || b.charging) { if (b?.charging) store.set('pcWarned', { ...(store.get('pcWarned') || {}), battery: 0 }); return null; }
  if (b.pct <= 15 && once('battery', 1)) return { text: `🔋 البطارية ${b.pct}٪ - وصّل الشاحن`, mood: 'angry' };
  return null;
}

module.exports = { report, check, batteryCheck, cleanDownloads, drives, battery, downloads, DOWNLOADS };
