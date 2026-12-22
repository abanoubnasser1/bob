// Builds a small update .exe for PCs that already have Bob & Noga installed:  npm run update
//   - bumps the patch version in package.json (0.1.0 -> 0.1.1); pass --version 1.2.3 to pick one, --no-bump to keep it
//   - packs src / assets / package.json / config.example.json (the same files the installer ships)
//   - --full also packs node_modules (only needed after adding or upgrading a dependency in package.json)
// Output: dist/Bob-Noga-Update-<version>.exe  (send it to the other PC and double-click it)
// config.json and data/ are never packed: each PC keeps its own settings and keys.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2);
const full = args.includes('--full');
const PKG = path.join(ROOT, 'package.json');
const pkg = JSON.parse(fs.readFileSync(PKG, 'utf8'));

// 1. version
const vi = args.indexOf('--version');
if (vi >= 0) pkg.version = args[vi + 1];
else if (!args.includes('--no-bump')) { const v = pkg.version.split('.').map(Number); v[2] += 1; pkg.version = v.join('.'); }
if (!/^\d+\.\d+\.\d+$/.test(pkg.version)) throw new Error(`bad version: ${pkg.version}`);
fs.writeFileSync(PKG, `${JSON.stringify(pkg, null, 2)}\n`);
console.log('version', pkg.version);

// 2. icons (same as npm run dist)
execFileSync(process.execPath, [path.join(__dirname, 'make-icon.js')], { stdio: 'inherit' });

// 3. stage the files
const DIST = path.join(ROOT, 'dist');
const STAGE = path.join(DIST, 'update-stage');
fs.rmSync(STAGE, { recursive: true, force: true });
fs.mkdirSync(STAGE, { recursive: true });
const skip = (p) => /\.md$/i.test(p);
fs.cpSync(path.join(ROOT, 'src'), path.join(STAGE, 'src'), { recursive: true, filter: (p) => !skip(p) });
fs.cpSync(path.join(ROOT, 'assets'), path.join(STAGE, 'assets'), { recursive: true });
for (const f of ['package.json', 'config.example.json']) fs.copyFileSync(path.join(ROOT, f), path.join(STAGE, f));
if (full) {
  // production node_modules only: let electron-builder lay out the app folder, then take it from there
  console.log('packing node_modules (electron-builder --dir)...');
  execFileSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['electron-builder', '--win', 'dir', '--x64'], { cwd: ROOT, stdio: 'inherit', shell: true });
  fs.cpSync(path.join(DIST, 'win-unpacked', 'resources', 'app', 'node_modules'), path.join(STAGE, 'node_modules'), { recursive: true });
}
// never ship anyone's settings or keys
for (const bad of ['config.json', 'data', '.env']) if (fs.existsSync(path.join(STAGE, bad))) throw new Error(`refusing to pack ${bad}`);

// 4. compile with the NSIS that electron-builder already downloaded
const cache = path.join(process.env.LOCALAPPDATA || '', 'electron-builder', 'Cache');
const find = (dir) => {
  if (!fs.existsSync(dir)) return null;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isFile() && e.name.toLowerCase() === 'makensis.exe' && path.basename(dir).toLowerCase() !== 'bin') return p;
    if (e.isDirectory() && e.name.startsWith('nsis')) { const r = find(p); if (r) return r; }
  }
  return null;
};
const makensis = find(cache);
if (!makensis) throw new Error('makensis not found - run "npm run dist" once so electron-builder downloads NSIS');
const OUT = path.join(DIST, `Bob-Noga-Update-${pkg.version}.exe`);
execFileSync(makensis, [
  '-V2', '-INPUTCHARSET', 'UTF8',
  `-DVERSION=${pkg.version}`, `-DSTAGE=${STAGE}`, `-DOUTFILE=${OUT}`,
  `-DICON=${path.join(ROOT, 'assets', 'bob.ico')}`, `-DFULL=${full ? 1 : 0}`,
  path.join(ROOT, 'build', 'update.nsi'),
], { stdio: 'inherit' });
fs.rmSync(STAGE, { recursive: true, force: true });
console.log(`\n✓ ${path.relative(ROOT, OUT)}  (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB)`);
