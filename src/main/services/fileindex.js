// Bob's own list of the files on every hard drive (C:, D:...), so search works everywhere without installing
// anything. The list is made by a worker thread, kept in memory only, and made again when it gets old.
// Used by search.js when the program "Everything" isn't running.
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const fs = require('fs');
const path = require('path');

const SKIP = /^(node_modules|\.git|\$recycle\.bin|system volume information|__pycache__|\.cache|dist|build|\$winreagent|\$windows\.~\w+)$/i;
const SKIP_PATH = /^[a-z]:\\windows$|\\appdata\\local\\(temp|packages|microsoft)$/i;
const MAX_AGE = 15 * 60e3;

if (!isMainThread && workerData?.bobFiles) {
  let ready = null; // finished list: [{ dir, names }], names = one per line, folders end with "\"
  let making = null, madeAt = 0;
  const pause = () => new Promise((r) => setImmediate(r));

  async function make(drives) {
    const list = making = [];
    const todo = [...drives].reverse(); let n = 0;
    while (todo.length) {
      const dir = todo.pop();
      let items; try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; } // no permission: leave it
      const names = [];
      for (const it of items) {
        if (!it.isDirectory()) { names.push(it.name); continue; } // links to other folders are listed, not followed
        const full = path.join(dir, it.name);
        if (SKIP.test(it.name) || SKIP_PATH.test(full)) continue;
        names.push(`${it.name}\\`); todo.push(full);
      }
      if (names.length) list.push({ dir, names: names.join('\n') });
      if (++n % 40 === 0) await pause(); // questions get answered in between
    }
    ready = list; making = null; madeAt = Date.now();
    parentPort.postMessage({ made: true });
  }
  function find(words, max) { // the newest `max` of each drive
    const ws = words.map((w) => w.toLowerCase()), hits = new Map(), CAP = 600;
    for (const { dir, names } of ready || making || []) {
      const d = dir[0]; if (!hits.has(d)) hits.set(d, []);
      const got = hits.get(d); if (got.length >= CAP) continue;
      const all = names.toLowerCase();
      if (!ws.every((w) => all.includes(w))) continue;
      for (const name of names.split('\n')) { const l = name.toLowerCase(); if (ws.every((w) => l.includes(w))) got.push({ dir, name }); }
    }
    return [...hits.values()].flatMap((l) => {
      const out = [];
      for (const { dir, name } of l.slice(0, CAP)) {
        const folder = name.endsWith('\\'), p = path.join(dir, folder ? name.slice(0, -1) : name);
        try { const st = fs.statSync(p); out.push({ path: p, at: st.mtimeMs, size: folder ? null : st.size, kind: folder ? 'folder' : '' }); } catch {} // gone since
      }
      return out.sort((x, y) => y.at - x.at).slice(0, max);
    });
  }
  parentPort.on('message', (m) => {
    if (m.make) { if (!making) make(m.make); return; }
    parentPort.postMessage({ id: m.id, list: find(m.words, m.max), done: Boolean(ready), old: Boolean(ready) && Date.now() - madeAt > MAX_AGE });
  });
}

// ---------------- main side ----------------
let worker = null, seq = 0, known = null, knownAt = 0, waiting = [];
const asks = new Map();
// hard drives inside the PC only: no USB sticks, no network drives
async function drives() {
  if (known && Date.now() - knownAt < 10 * 60e3) return known;
  const l = (await require('./pchealth').drives().catch(() => [])).map((d) => `${d.drive}\\`);
  if (!l.length) return known || ['C:\\'];
  knownAt = Date.now(); return (known = l);
}
function stop() { worker = null; for (const r of asks.values()) r(null); asks.clear(); waiting.splice(0).forEach((r) => r()); }

async function refresh() {
  if (!worker) {
    worker = new Worker(__filename, { workerData: { bobFiles: true } });
    worker.unref();
    worker.on('message', (m) => { if (m.made) return waiting.splice(0).forEach((r) => r()); asks.get(m.id)?.(m); asks.delete(m.id); });
    worker.on('error', (e) => { console.warn('[files]', e.message); stop(); });
  }
  const w = worker;
  w.postMessage({ make: await drives() });
}
const ask = (words, max) => new Promise((res) => { const id = ++seq; asks.set(id, res); worker.postMessage({ id, words, max }); });

// -> { list, done }. done = false: the list is still being made, this is what it has so far
async function find(words, max = 60) {
  if (!worker) await refresh();
  let r = await ask(words, max);
  if (r && !r.done) { // first time: give it a few seconds
    await new Promise((ok) => { const t = setTimeout(ok, 6000); waiting.push(() => { clearTimeout(t); ok(); }); });
    r = worker ? await ask(words, max) : null;
  }
  if (r?.old) refresh();
  return r ? { list: r.list, done: r.done } : { list: [], done: true };
}

module.exports = { find, refresh, drives };
