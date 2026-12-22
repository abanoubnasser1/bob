// Bob's house as the real Windows wallpaper (so it sits behind your icons and windows and only shows
// on the desktop). The renderer draws the full-screen image; we save it, remember your original
// wallpaper the first time, and put the original back when the house is switched off.
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const { store, DATA_DIR } = require('../config');

const DIR = path.join(DATA_DIR, 'house');
const PS = String.raw`
param([string]$cmd, [string]$file, [string]$style)
Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public class BobWp { [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int SystemParametersInfo(int a, int b, string c, int d); }'
$k = 'HKCU:\Control Panel\Desktop'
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

// remember the wallpaper you had before Bob's house (a copy, in case the original file moves)
async function saveOriginal() {
  if (store.get('origWallpaper')) return;
  let cur = null; try { cur = JSON.parse(await ps('get')); } catch {}
  if (!cur || ours(cur.path)) return;
  let src = cur.path && fs.existsSync(cur.path) ? cur.path : path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Themes', 'TranscodedWallpaper');
  let copy = null;
  try { if (fs.existsSync(src)) { copy = path.join(DIR, `original${path.extname(cur.path || '') || '.jpg'}`); fs.copyFileSync(src, copy); } } catch { copy = null; }
  store.set('origWallpaper', { path: cur.path || '', copy, style: cur.style || '10' });
}

let applied = null;
async function apply(dataUrl, key) {
  const m = /^data:image\/png;base64,(.+)$/.exec(String(dataUrl || ''));
  if (!m) return false;
  fs.mkdirSync(DIR, { recursive: true });
  await saveOriginal();
  // a new file name per look (day / evening / night / screen size) so Windows really refreshes it
  const file = path.join(DIR, `bob-house-${String(key).replace(/[^\w-]/g, '')}.png`);
  fs.writeFileSync(file, Buffer.from(m[1], 'base64'));
  for (const f of fs.readdirSync(DIR)) if (f.startsWith('bob-house-') && path.join(DIR, f) !== file) try { fs.unlinkSync(path.join(DIR, f)); } catch {}
  applied = file;
  return (await ps('set', file, '10')) === 'ok';
}

async function restore() {
  const o = store.get('origWallpaper');
  if (!o) return false;
  const file = o.path && fs.existsSync(o.path) ? o.path : o.copy;
  if (!file || !fs.existsSync(file)) return false;
  const ok = (await ps('set', file, o.style || '10')) === 'ok';
  if (ok) { store.set('origWallpaper', null); applied = null; }
  return ok;
}

module.exports = { apply, restore, applied: () => applied };
