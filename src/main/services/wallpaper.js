// Bob's house as the real Windows wallpaper (so it sits behind your icons and windows and only shows
// on the desktop). The renderer draws the full-screen image; we save it, remember your original
// wallpaper the first time, and put the original back when the house is switched off.
// With more than one screen the house goes only on the one Bob is on; the others keep your own wallpaper.
const { execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { store, DATA_DIR } = require('../config');

const DIR = path.join(DATA_DIR, 'house');
const PS = String.raw`
param([string]$cmd, [string]$file, [string]$style)
Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public class BobWp { [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int SystemParametersInfo(int a, int b, string c, int d); }'
$k = 'HKCU:\Control Panel\Desktop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
if ($cmd -eq 'list' -or $cmd -eq 'each') {
Add-Type -TypeDefinition 'using System; using System.Collections.Generic; using System.Runtime.InteropServices;
[StructLayout(LayoutKind.Sequential)] public struct BobRect { public int L, T, R, B; }
[ComImport, Guid("B92B56A9-8B55-4E14-9A89-0199BBB6F93B"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] public interface IBobDw {
  void SetWallpaper([MarshalAs(UnmanagedType.LPWStr)] string id, [MarshalAs(UnmanagedType.LPWStr)] string file);
  [return: MarshalAs(UnmanagedType.LPWStr)] string GetWallpaper([MarshalAs(UnmanagedType.LPWStr)] string id);
  [return: MarshalAs(UnmanagedType.LPWStr)] string GetMonitorDevicePathAt(uint i);
  uint GetMonitorDevicePathCount();
  BobRect GetMonitorRECT([MarshalAs(UnmanagedType.LPWStr)] string id);
  void SetBackgroundColor(uint c); uint GetBackgroundColor();
  void SetPosition(int p); int GetPosition(); }
[ComImport, Guid("C2CF3110-460E-4fc1-B9D0-8A1C0C9CC4BD")] public class BobDwCls { }
public static class BobDw {
  static IBobDw D() { return (IBobDw)new BobDwCls(); }
  public static string[] List() { var d = D(); var o = new List<string>(); uint n = d.GetMonitorDevicePathCount();
    for (uint i = 0; i < n; i++) try { var id = d.GetMonitorDevicePathAt(i); var r = d.GetMonitorRECT(id); if (r.R <= r.L) continue; // unplugged
      string p = ""; try { p = d.GetWallpaper(id); } catch { } o.Add(id + "|" + r.L + "," + r.T + "|" + p); } catch { }
    return o.ToArray(); }
  public static void Each(string[] a) { var d = D(); for (int i = 0; i + 1 < a.Length; i += 2) d.SetWallpaper(a[i], a[i + 1]); }
  public static void Pos(int p) { D().SetPosition(p); } }'
if ($cmd -eq 'list') { [Console]::Out.Write(([BobDw]::List() -join [char]10)); exit }
[BobDw]::Pos([int]$style); [BobDw]::Each($file.Split('|')); [Console]::Out.Write('ok'); exit }
if ($cmd -eq 'get') { $d = Get-ItemProperty $k; [Console]::Out.Write((@{ path = $d.WallPaper; style = "$($d.WallpaperStyle)"; tile = "$($d.TileWallpaper)" } | ConvertTo-Json -Compress)); exit }
Set-ItemProperty $k -Name WallpaperStyle -Value $style
Set-ItemProperty $k -Name TileWallpaper -Value '0'
[void][BobWp]::SystemParametersInfo(20, 0, $file, 3)
[Console]::Out.Write('ok')`;

function ps(cmd, file = '', style = '10') {
  return new Promise((res) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', `& {${PS}} '${cmd}' '${file.replace(/'/g, "''")}' '${style}'`],
    { windowsHide: true, timeout: 20000 }, (err, out) => res(err ? null : String(out))));
}
const ours = (p) => String(p || '').toLowerCase().startsWith(DIR.toLowerCase());
const isHouse = (p) => ours(p) && path.basename(p).toLowerCase().startsWith('bob-house-');
// connected screens: [{ id, x, y, path }]
const listScreens = async () => String(await ps('list') || '').split('\n').filter(Boolean).map((l) => { const [id, at, file] = l.trim().split('|'); const [x, y] = at.split(',').map(Number); return { id, x, y, path: file || '' }; });
// Bob's screen: the one whose corner is at (or, if Windows reports scaled numbers, nearest to) where main.js says he is
let where = () => ({ x: 0, y: 0 });
const mine = (screens) => { const w = where(); const d = (s) => Math.hypot(s.x - w.x, s.y - w.y); return [...screens].sort((a, b) => d(a) - d(b))[0]; };
const original = () => { const o = store.get('origWallpaper'); return o && [o.path, o.copy].find((p) => p && fs.existsSync(p)); };
const POS = { 0: 0, 2: 2, 6: 3, 10: 4, 22: 5 }; // registry WallpaperStyle -> IDesktopWallpaper position

// `main` on Bob's screen; any other screen showing the house gets your own wallpaper back, the rest are left alone
function plan(screens, main, orig) {
  if (screens.length < 2) return null; // one screen: the plain way
  const bob = mine(screens);
  return screens.flatMap((s) => (s === bob ? [s.id, main] : isHouse(s.path) && orig ? [s.id, orig] : []));
}
async function put(file, style) {
  const p = plan(await listScreens(), file, original());
  if (p && (await ps('each', p.join('|'), String(POS[style] ?? 4))) === 'ok') return true;
  return (await ps('set', file, style)) === 'ok';
}

// remember the wallpaper you had before Bob's house (a copy, in case the original file moves)
async function saveOriginal() {
  if (store.get('origWallpaper')) return;
  let cur = null; try { cur = JSON.parse(await ps('get')); } catch {}
  if (!cur || ours(cur.path)) return;
  const main = mine(await listScreens()); // screens can have different wallpapers: remember Bob's one
  if (main?.path && !ours(main.path)) cur.path = main.path;
  let src = cur.path && fs.existsSync(cur.path) ? cur.path : path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Themes', 'TranscodedWallpaper');
  let copy = null;
  try { if (fs.existsSync(src)) { copy = path.join(DIR, `original${path.extname(cur.path || '') || '.jpg'}`); fs.copyFileSync(src, copy); } } catch { copy = null; }
  store.set('origWallpaper', { path: cur.path || '', copy, style: cur.style || '10' });
}

let applied = null;
let queue = Promise.resolve(); // one change at a time
const inTurn = (fn) => { const p = queue.then(fn); queue = p.catch(() => {}); return p.catch((e) => { console.warn('[wallpaper]', e.message); return false; }); };
async function applyNow(dataUrl, key) {
  const m = /^data:image\/png;base64,(.+)$/.exec(String(dataUrl || ''));
  if (!m) return false;
  fs.mkdirSync(DIR, { recursive: true });
  await saveOriginal();
  // a new file name per picture: Windows really refreshes it, and we never write over the one it's
  // showing (Explorer keeps that open, and saving over it failed with "UNKNOWN: unknown error, open")
  const png = Buffer.from(m[1], 'base64');
  const file = path.join(DIR, `bob-house-${String(key).replace(/[^\w-]/g, '')}-${crypto.createHash('sha1').update(png).digest('hex').slice(0, 8)}.png`);
  if (!fs.existsSync(file)) { fs.writeFileSync(`${file}.tmp`, png); fs.renameSync(`${file}.tmp`, file); }
  if (!(await put(file, '10'))) return false;
  applied = file;
  for (const f of fs.readdirSync(DIR)) if (f.startsWith('bob-house-') && path.join(DIR, f) !== file) try { fs.unlinkSync(path.join(DIR, f)); } catch {}
  return true;
}
const apply = (dataUrl, key) => inTurn(() => applyNow(dataUrl, key));
// a screen was plugged in / unplugged / became the primary one: house on Bob's screen only
const refresh = () => inTurn(() => (applied && fs.existsSync(applied) ? put(applied, '10') : false));

const restore = () => inTurn(restoreNow);
async function restoreNow() {
  const o = store.get('origWallpaper');
  if (!o) return false;
  const file = original();
  if (!file) return false;
  const ok = await put(file, o.style || '10');
  if (ok) { store.set('origWallpaper', null); applied = null; }
  return ok;
}

module.exports = { apply, restore, refresh, plan, listScreens, setWhere: (fn) => { where = fn; }, applied: () => applied };
