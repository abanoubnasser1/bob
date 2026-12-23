// Bob updates himself (installed app only): looks at the latest release on GitHub, asks you, then downloads
// the installer, checks its size and SHA-256 against what GitHub reports, runs it silently and comes back.
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { HOME } = require('../config');

const REPO = 'abanoubnasser1/bob';
const API = `https://api.github.com/repos/${REPO}/releases/latest`;
const FROM = `https://github.com/${REPO}/releases/download/`;
const DIR = path.join(HOME, 'updates');

const nums = (v) => String(v).replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
function newer(a, b) { // is version a newer than b?
  const [x, y] = [nums(a), nums(b)];
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}

// a release -> { version, url, size, sha256 }, or null if it has no installer we can check
function pick(rel) {
  const version = String(rel?.tag_name || '').replace(/^v/, '');
  if (!/^\d+\.\d+\.\d+$/.test(version) || rel.draft || rel.prerelease) return null;
  const a = (rel.assets || []).find((x) => x.name === `Bob-Noga-Setup-${version}.exe`);
  const sha256 = /^sha256:([0-9a-f]{64})$/i.exec(a?.digest || '')?.[1]?.toLowerCase();
  if (!a || !sha256 || !String(a.browser_download_url).startsWith(FROM)) return null;
  return { version, url: a.browser_download_url, size: a.size, sha256 };
}

async function check(current) {
  const r = await fetch(API, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'bob-updater' }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const u = pick(await r.json());
  return u && newer(u.version, current) ? u : null;
}

async function sha(file) {
  const h = crypto.createHash('sha256');
  for await (const c of fs.createReadStream(file)) h.update(c);
  return h.digest('hex');
}

// -> path of the checked installer. A dropped connection (nothing for 60 s) fails instead of hanging.
async function download(u, onProgress = () => {}) {
  fs.mkdirSync(DIR, { recursive: true });
  const file = path.join(DIR, `Bob-Noga-Setup-${u.version}.exe`), tmp = `${file}.part`;
  if (fs.existsSync(file) && (await sha(file)) === u.sha256) return file;
  const ctl = new AbortController(); let timer;
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => ctl.abort(new Error('timeout')), 60e3); };
  const out = fs.openSync(tmp, 'w');
  try {
    alive();
    const r = await fetch(u.url, { signal: ctl.signal, headers: { 'User-Agent': 'bob-updater' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const h = crypto.createHash('sha256'); let got = 0;
    for await (const c of r.body) { alive(); got += c.length; if (got > u.size) break; h.update(c); fs.writeSync(out, c); onProgress(got / u.size); }
    if (got !== u.size || h.digest('hex') !== u.sha256) throw new Error('checksum');
  } catch (e) { fs.closeSync(out); fs.rmSync(tmp, { force: true }); throw e; } finally { clearTimeout(timer); }
  fs.closeSync(out);
  fs.renameSync(tmp, file);
  return file;
}

// silent install over the current one, then the installer starts Bob again. Resolves once it's running.
function install(file) {
  return new Promise((res, rej) => {
    const p = spawn(file, ['/S', '--updated', '--force-run'], { detached: true, stdio: 'ignore' });
    p.once('error', rej); // e.g. Windows blocked it
    p.once('spawn', () => { p.unref(); res(); });
  });
}

const clean = () => { try { fs.rmSync(DIR, { recursive: true, force: true }); } catch {} };

module.exports = { check, download, install, clean, newer, pick, PAGE: `https://github.com/${REPO}/releases/latest` };
