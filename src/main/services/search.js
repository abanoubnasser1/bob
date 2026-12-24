// Search that shows results INSIDE Bob instead of opening a website:
//  - files: Everything if it's there, otherwise Bob's own list of every drive (fileindex.js) + the Windows Search index
//  - apps:  Start-menu apps (incl. Store apps)
//  - web:   Gemini answer (+ Google Search grounding when the model allows it on the free tier)
//  - youtube: video list from the YouTube results page
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { config } = require('../config');
const fileindex = require('./fileindex');

// ---------------- persistent PowerShell (Windows index + Start apps) ----------------
const PS_SCRIPT = String.raw`
[Console]::InputEncoding = [Text.Encoding]::UTF8
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$apps = $null; $appsAt = [DateTime]::MinValue
# Everything's own IPC (WM_COPYDATA to its window): searches every drive it indexes, no es.exe needed
Add-Type -ReferencedAssemblies System.Windows.Forms -TypeDefinition @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Windows.Forms;
public class BobEv : NativeWindow {
  [StructLayout(LayoutKind.Sequential)] public struct CDS { public IntPtr dwData; public int cbData; public IntPtr lpData; }
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr FindWindow(string c, string w);
  [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h, int msg, IntPtr w, ref CDS l);
  const int REPLY = 0x424F42;
  List<string> res; bool done;
  public BobEv() { CreateHandle(new CreateParams()); }
  protected override void WndProc(ref Message m) {
    if (m.Msg == 0x4A) {
      CDS cds = (CDS)Marshal.PtrToStructure(m.LParam, typeof(CDS));
      if ((long)cds.dwData == REPLY) {
        IntPtr p = cds.lpData; int n = Marshal.ReadInt32(p, 20); res = new List<string>();
        for (int i = 0; i < n; i++) {
          int b = 28 + i * 12; int flags = Marshal.ReadInt32(p, b);
          string name = Marshal.PtrToStringUni(p + Marshal.ReadInt32(p, b + 4)), dir = Marshal.PtrToStringUni(p + Marshal.ReadInt32(p, b + 8));
          res.Add(((flags & 1) != 0 ? "D|" : "F|") + (dir.Length > 0 ? dir.TrimEnd('\\') + "\\" + name : name));
        }
        done = true; m.Result = (IntPtr)1; return;
      }
    }
    base.WndProc(ref m);
  }
  public List<string> Query(string q, int max) {
    IntPtr ev = FindWindow("EVERYTHING_TASKBAR_NOTIFICATION", null); if (ev == IntPtr.Zero) return null;
    byte[] s = Encoding.Unicode.GetBytes(q + "\0"); int len = 20 + s.Length; IntPtr buf = Marshal.AllocHGlobal(len);
    Marshal.WriteInt32(buf, 0, (int)Handle); Marshal.WriteInt32(buf, 4, REPLY); Marshal.WriteInt32(buf, 8, 0); Marshal.WriteInt32(buf, 12, 0); Marshal.WriteInt32(buf, 16, max);
    Marshal.Copy(s, 0, buf + 20, s.Length);
    CDS c = new CDS(); c.dwData = (IntPtr)2; c.cbData = len; c.lpData = buf;
    done = false; res = null;
    SendMessage(ev, 0x4A, Handle, ref c);
    Marshal.FreeHGlobal(buf);
    DateTime t = DateTime.Now; while (!done && (DateTime.Now - t).TotalMilliseconds < 3000) { Application.DoEvents(); System.Threading.Thread.Sleep(5); }
    return res;
  }
}
'@
$ev = $null
while (($line = [Console]::In.ReadLine()) -ne $null) {
  $out = @()
  try {
    $q = $line | ConvertFrom-Json
    if ($q.kind -eq 'everything') {
      if (-not $ev) { $ev = New-Object BobEv }
      $r = $ev.Query(($q.words -join ' '), 600)
      if ($r -eq $null) { $out = @([pscustomobject]@{ none = 1 }) }
      else { $out = @($r | ForEach-Object { [pscustomobject]@{ path = $_.Substring(2); dir = $_.StartsWith('D|') } }) }
    } elseif ($q.kind -eq 'files') {
      $c = New-Object -ComObject ADODB.Connection
      $c.Open("Provider=Search.CollatorDSO;Extended Properties='Application=Windows';")
      $where = ($q.words | ForEach-Object { "System.FileName LIKE '%" + ($_ -replace "'", "''" -replace '[%_\[]', '') + "%'" }) -join ' AND '
      $rs = $c.Execute("SELECT TOP 120 System.ItemPathDisplay, System.DateModified, System.Size, System.Kind FROM SYSTEMINDEX WHERE $where ORDER BY System.DateModified DESC")
      while (-not $rs.EOF) {
        $out += [pscustomobject]@{ path = $rs.Fields.Item('System.ItemPathDisplay').Value; at = $rs.Fields.Item('System.DateModified').Value; size = $rs.Fields.Item('System.Size').Value; kind = ($rs.Fields.Item('System.Kind').Value -join ',') }
        $rs.MoveNext()
      }
      $c.Close()
    } elseif ($q.kind -eq 'apps') {
      if (-not $apps -or ((Get-Date) - $appsAt).TotalMinutes -gt 10) { $apps = Get-StartApps; $appsAt = Get-Date }
      $out = @($apps | Where-Object { $n = $_.Name; ($q.words | Where-Object { $n -notlike "*$_*" }).Count -eq 0 } | Select-Object -First 6 | ForEach-Object { [pscustomobject]@{ name = $_.Name; id = $_.AppID } })
    }
  } catch { $out = @([pscustomobject]@{ error = $_.Exception.Message }) }
  [Console]::Out.WriteLine((ConvertTo-Json -InputObject @($out) -Compress -Depth 3))
  [Console]::Out.Flush()
}`;
let ps = null, buf = '';
const queue = [];
function psRun(obj) {
  if (!ps) {
    ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS_SCRIPT], { windowsHide: true });
    ps.stdout.setEncoding('utf8');
    ps.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line) continue;
        const job = queue.shift(); if (!job) continue;
        clearTimeout(job.t);
        try { job.res(JSON.parse(line) || []); } catch { job.res([]); }
      }
    });
    ps.on('exit', () => { ps = null; buf = ''; while (queue.length) { const j = queue.shift(); clearTimeout(j.t); j.res([]); } });
  }
  return new Promise((res) => {
    const job = { res, t: setTimeout(() => { const k = queue.indexOf(job); if (k >= 0) queue.splice(k, 1); res([]); }, 8000) };
    queue.push(job);
    ps.stdin.write(`${JSON.stringify(obj)}\n`);
  });
}

// ---------------- files ----------------
const NOISE = /\\(node_modules|\.git|\$Recycle\.Bin|AppData\\Local\\(Temp|Packages|Microsoft)|__pycache__|\.cache|dist|build)\\/i;
const words = (q) => String(q || '').trim().split(/\s+/).filter(Boolean).slice(0, 5);

function esPath() {
  const cands = [config.search?.esPath, path.join(__dirname, '..', '..', '..', 'tools', 'es.exe'),
    'C:\\Program Files\\Everything\\es.exe', 'C:\\Program Files (x86)\\Everything\\es.exe'].filter(Boolean);
  return cands.find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } }) || null;
}
function everything(ws) {
  const exe = esPath(); if (!exe) return Promise.resolve(null);
  const tmp = path.join(os.tmpdir(), `bob-es-${process.pid}.txt`);
  return new Promise((res) => {
    execFile(exe, ['-n', '150', '/o-d', '-export-txt', tmp, '-utf8-bom', ...ws], { windowsHide: true, timeout: 5000 }, (err) => {
      if (err && err.code !== 9 && !fs.existsSync(tmp)) return res(null);
      let lines = [];
      try { lines = fs.readFileSync(tmp, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean); fs.unlinkSync(tmp); } catch {}
      res(lines.map((p) => { let st = null; try { st = fs.statSync(p); } catch {} return { path: p, at: st?.mtime, size: st?.isFile() ? st.size : null, kind: st?.isDirectory() ? 'folder' : '' }; }));
    });
  });
}

// Everything (running in the tray) over its IPC: all drives, newest first; null if Everything isn't running
async function everythingIpc(ws) {
  // it answers with the first few hundred names it has, so each drive is asked by itself
  const r = [];
  for (const d of await fileindex.drives()) {
    const part = await psRun({ kind: 'everything', words: [...ws, d.slice(0, 2)] });
    if (part[0]?.none || part[0]?.error) return null;
    r.push(...part);
  }
  return r.filter((f) => f.path && !NOISE.test(f.path)).map((f) => {
    let st = null; try { st = fs.statSync(f.path); } catch {}
    return { path: f.path, at: st?.mtime, size: f.dir ? null : st?.size, kind: f.dir ? 'folder' : '' };
  }).sort((a, b) => (b.at || 0) - (a.at || 0));
}

const ICON = (p, kind) => {
  if (/folder/.test(kind)) return '📁';
  const ext = path.extname(p).toLowerCase();
  if (/\.(pdf)$/.test(ext)) return '📕';
  if (/\.(docx?|rtf|odt)$/.test(ext)) return '📘';
  if (/\.(xlsx?|csv)$/.test(ext)) return '📗';
  if (/\.(pptx?)$/.test(ext)) return '📙';
  if (/\.(png|jpe?g|gif|webp|svg|heic)$/.test(ext)) return '🖼️';
  if (/\.(mp4|mkv|mov|avi)$/.test(ext)) return '🎬';
  if (/\.(mp3|wav|flac|m4a)$/.test(ext)) return '🎵';
  if (/\.(zip|rar|7z)$/.test(ext)) return '🗜️';
  if (/\.(exe|msi|lnk)$/.test(ext)) return '⚙️';
  if (/\.(js|ts|py|html|css|json|md|txt)$/.test(ext)) return '📄';
  return '📄';
};
const size = (n) => (n == null ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);
const day = (t) => { if (!t) return ''; const ms = typeof t === 'string' && t.match(/Date\((-?\d+)/); const d = new Date(ms ? Number(ms[1]) : t); return isNaN(d) ? '' : d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }); };

// results Bob is allowed to open (so the renderer can't ask main to open arbitrary paths)
const opened = { paths: new Set(), apps: new Set(), urls: new Set() };
let last = []; // last result list (voice: "افتح رقم 2")

// Everything installed but only its service running (e.g. it didn't start at login): start the app itself
// quietly in the tray
const everythingExe = () => ['C:\\Program Files\\Everything\\Everything.exe', 'C:\\Program Files (x86)\\Everything\\Everything.exe'].find((p) => fs.existsSync(p));
let evStarted = 0;
function startEverything() {
  if (Date.now() - evStarted < 5 * 60e3) return false;
  const exe = everythingExe();
  if (!exe) return false;
  evStarted = Date.now();
  try { require('child_process').spawn(exe, ['-startup'], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); return true; } catch { return false; }
}

// newest first, but every drive with results gets a place: otherwise the busiest one (C:) fills the list
function fair(list, n) {
  const by = new Map();
  for (const f of list) { const d = f.path[0].toUpperCase(); if (!by.has(d)) by.set(d, []); by.get(d).push(f); }
  const keep = new Set([...by.values()].flatMap((l) => l.slice(0, Math.floor(n / 2 / by.size))));
  for (const f of list) { if (keep.size >= n) break; keep.add(f); }
  return list.filter((f) => keep.has(f));
}

async function files(q) {
  const ws = words(q); if (!ws.length) return { list: [], engine: '', done: true };
  let list = await everything(ws), engine = 'Everything';
  if (!list) list = await everythingIpc(ws);
  // installed but not running -> start it (tray) and ask again until it answers
  if (!list && startEverything()) for (let i = 0; i < 5 && !list; i++) { await new Promise((r) => setTimeout(r, 1500)); list = await everythingIpc(ws); }
  let done = true;
  if (!list) { // the Windows index is quick and fresh but only knows some folders on C:, Bob's list has every drive
    const [win, own] = await Promise.all([psRun({ kind: 'files', words: ws }), fileindex.find(ws).catch(() => ({ list: [], done: true }))]);
    const seen = new Set(), at = (f) => (typeof f.at === 'number' ? f.at : Number(/Date\((-?\d+)/.exec(f.at)?.[1]) || Date.parse(f.at) || 0);
    list = [...own.list, ...win].filter((f) => { const k = String(f.path || '').toLowerCase(); return k && !seen.has(k) && seen.add(k); }).sort((a, b) => at(b) - at(a));
    engine = 'كل الهاردات'; done = own.done;
  }
  list = (list || []).filter((f) => f.path && !f.error && !NOISE.test(f.path));
  list = fair(list, 25);
  return { list, engine, done };
}
async function apps(q) {
  const ws = words(q); if (!ws.length) return [];
  return (await psRun({ kind: 'apps', words: ws })).filter((a) => a.id && !a.error);
}

async function local(q) {
  const [f, a] = await Promise.all([files(q), apps(q)]);
  const rows = [];
  for (const x of a) { opened.apps.add(x.id); rows.push({ icon: '🚀', label: x.name, sub: 'برنامج', value: '', open: { kind: 'app', target: x.id } }); }
  for (const x of f.list) {
    opened.paths.add(x.path);
    rows.push({ icon: ICON(x.path, x.kind), label: path.basename(x.path) || x.path, sub: path.dirname(x.path), value: day(x.at), open: { kind: 'path', target: x.path }, reveal: true, title: `${x.path}${x.size ? ` · ${size(x.size)}` : ''}` });
  }
  last = rows;
  if (!rows.length) return [{ text: `📁 ملقتش حاجة باسم "${q}" على الجهاز`, sub: !f.done ? 'لسه بجهّز قايمة الملفات، جرّب تاني كمان شوية' : f.engine ? `دورت في ${f.engine}` : '' }];
  return [{ kind: 'list', title: `📁 "${q}" على الجهاز`, rows, foot: `${rows.length} نتيجة · ${f.engine || ''}${f.done ? '' : ' · لسه بكمّل باقي الملفات'}` }];
}

// ---------------- YouTube (no key: reads the public results page) ----------------
function findAll(o, key, out = []) {
  if (!o || typeof o !== 'object') return out;
  if (o[key]) out.push(o[key]);
  for (const v of Object.values(o)) if (v && typeof v === 'object') findAll(v, key, out);
  return out;
}
async function youtube(q) {
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&hl=ar`;
  const html = await fetch(url, { headers: { 'Accept-Language': 'ar,en;q=0.8', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36' }, signal: AbortSignal.timeout(10000) }).then((r) => r.text());
  const m = html.match(/var ytInitialData = (\{.*?\});<\/script>/s) || html.match(/ytInitialData"?\]?\s*=\s*(\{.*?\});/s);
  if (!m) throw new Error('يوتيوب غيّر شكل الصفحة');
  const data = JSON.parse(m[1]);
  let vids = findAll(data, 'videoRenderer').filter((v) => v.videoId);
  if (vids.length < 3) { // newer layout: "lockupViewModel" cards
    vids = vids.concat(findAll(data, 'lockupViewModel').filter((l) => /VIDEO/.test(l.contentType || '') && l.contentId).map((l) => {
      const md = l.metadata?.lockupMetadataViewModel;
      const rows = (md?.metadata?.contentMetadataViewModel?.metadataRows || []).flatMap((r) => (r.metadataParts || []).map((p) => p.text?.content)).filter(Boolean);
      const badge = JSON.stringify(l.contentImage || {}).match(/"text":"(\d+(?::\d+)+)"/);
      return { videoId: l.contentId, title: { runs: [{ text: md?.title?.content || '' }] }, ownerText: { runs: [{ text: rows[0] }] }, viewCountText: { simpleText: rows.slice(1).join(' · ') }, lengthText: { simpleText: badge?.[1] } };
    }));
  }
  vids = vids.slice(0, 8);
  const rows = vids.map((v) => {
    const link = `https://www.youtube.com/watch?v=${v.videoId}`;
    opened.urls.add(link);
    const t = v.title?.runs?.[0]?.text || '';
    const meta = [v.ownerText?.runs?.[0]?.text, v.viewCountText?.simpleText || v.shortViewCountText?.simpleText, v.publishedTimeText?.simpleText].filter(Boolean).join(' · ');
    return { img: `https://i.ytimg.com/vi/${v.videoId}/mqdefault.jpg`, label: t, sub: meta, value: v.lengthText?.simpleText || '🔴', open: { kind: 'url', target: link } };
  });
  last = rows;
  if (!rows.length) return [{ text: `▶️ ملقتش فيديوهات عن "${q}"` }];
  return [{ kind: 'list', title: `▶️ "${q}" على يوتيوب`, rows, video: true, action: { id: 'open', url, label: 'افتح في يوتيوب' } }];
}

// ---------------- Gemini answer ----------------
const gemKey = () => config.gemini?.apiKey || process.env.GEMINI_API_KEY || '';
async function gemini(model, q, grounded) {
  const body = {
    systemInstruction: { parts: [{ text: `جاوب بالمصري العامي باختصار ووضوح (٣-٦ سطور بالكتير)، من غير مقدمات. لو السؤال عن حاجة بتتغير (أسعار، أخبار، مواعيد) ومفيش بحث، قول إن المعلومة ممكن تكون قديمة. النهارده ${new Date().toLocaleDateString('ar-EG', { dateStyle: 'full' })}.` }] },
    contents: [{ role: 'user', parts: [{ text: q }] }],
    ...(grounded ? { tools: [{ google_search: {} }] } : {}),
  };
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': gemKey() }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error?.message || `HTTP ${r.status}`); e.status = r.status; throw e; }
  const c = j.candidates?.[0];
  const text = (c?.content?.parts || []).map((p) => p.text || '').join('').trim();
  const sources = (c?.groundingMetadata?.groundingChunks || []).map((g) => g.web).filter((w) => w?.uri).slice(0, 5);
  return { text, sources };
}
async function answer(q) {
  const webUrl = `https://www.google.com/search?udm=50&q=${encodeURIComponent(q)}`;
  if (!gemKey()) return [{ text: '🔑 علشان أجاوبك هنا محتاج مفتاح Gemini (ببلاش) في config.json → "gemini": { "apiKey": "..." }\nلحد ما تحطه، افتح السؤال في المتصفح 👇', action: { id: 'open', url: webUrl, label: 'افتحه في Google AI' } }];
  const s = config.search || {};
  // Google Search grounding isn't on the free tier for current models -> only when you turn it on (paid key)
  const model = s.answerModel || 'gemini-3.5-flash-lite';
  const tries = s.grounding ? [[model, true], [model, false]] : [[model, false]];
  // live numbers Bob already knows, so price questions aren't answered from old data
  let live = false;
  if (/دولار|دهب|ذهب|جنيه|بورصة|egx|عيار/i.test(q)) {
    try {
      const p = await require('./prices').all();
      const g = p.gold || {};
      const n = (v) => (v == null ? '؟' : Math.round(v).toLocaleString('en'));
      q = `${q}\n\n(أرقام حية من بوب دلوقتي، اعتمد عليها: الدولار ${p.usd?.value?.toFixed(2) ?? '؟'} جنيه، دهب عيار 24: ${n(g.k24)}، عيار 21: ${n(g.k21)}، عيار 18: ${n(g.k18)} جنيه للجرام (سعر عالمي من غير مصنعية)، EGX100: ${n(p.egx100?.value)})`;
      live = true;
    } catch {}
  }
  let lastErr;
  for (const [model, grounded] of tries) {
    try {
      const { text, sources } = await gemini(model, q, grounded);
      if (!text) continue;
      for (const src of sources) opened.urls.add(src.uri);
      return [{ kind: 'answer', text, sources: sources.map((w) => ({ title: w.title || new URL(w.uri).hostname, uri: w.uri })), sub: grounded && sources.length ? 'Gemini + بحث جوجل' : live ? 'Gemini + أسعار حية من بوب' : 'Gemini (من غير بحث على النت - لو حاجة بتتغير ممكن تكون قديمة)', action: { id: 'open', url: webUrl, label: 'كمّل في المتصفح' } }];
    } catch (e) { lastErr = e; if (e.status === 400 && /API key/i.test(e.message)) break; }
  }
  const msg = /API key/i.test(lastErr?.message || '') ? 'مفتاح Gemini مش شغال' : /quota|exhaust|429/i.test(lastErr?.message || '') ? 'خلصت الحصة المجانية لـ Gemini دلوقتي' : `Gemini مردش: ${lastErr?.message || 'مفيش رد'}`;
  return [{ text: `😕 ${msg}`, action: { id: 'open', url: webUrl, label: 'افتحه في المتصفح' } }];
}

// ---------------- open a result ----------------
function canOpen(kind, target) {
  return kind === 'path' ? opened.paths.has(target) : kind === 'app' ? opened.apps.has(target) : kind === 'url' ? opened.urls.has(target) && /^https:\/\//.test(target) : false;
}
const textOf = (rows, n = 6) => rows.slice(0, n).map((r, i) => `${i + 1}. ${r.label}${r.sub ? ` (${r.sub})` : ''}`).join('\n');

const prepare = () => { if (everythingExe()) startEverything(); else fileindex.refresh().catch(() => {}); };

module.exports = { prepare, fair, warm: () => apps('bob'), apps, local, youtube, answer, canOpen, last: () => last, textOf, hasEverything: () => Boolean(esPath()) };
