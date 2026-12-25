// Keeps the last result of the slow menu pages (briefing, emails, news...) on this PC, so opening them is instant:
// you see the last result at once with its time on it, and the new one replaces it when it's ready.
const fs = require('fs');
const path = require('path');

function create({ dir, onFresh = () => {}, now = Date.now }) {
  const file = path.join(dir, 'pages.json');
  let data = {}; try { data = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch {}
  const loading = new Map();
  const save = () => { try { fs.writeFileSync(`${file}.tmp`, JSON.stringify(data)); fs.renameSync(`${file}.tmp`, file); } catch (e) { console.warn('[pages]', e.message); } };
  const mark = (name, updating) => data[name].pages.map((p) => ({ ...p, set: name, at: data[name].at, updating }));

  // one load at a time per page, whoever asks. A failed or empty result never replaces a good one.
  function load(name, fn) {
    if (loading.has(name)) return loading.get(name);
    const p = (async () => {
      const pages = await fn();
      const bad = !pages?.length || pages.some((x) => x.failed);
      if (bad && data[name]) { data[name].retry = true; return { bad: true, pages }; }
      if (!pages?.length) return { bad: true, pages: pages || [] };
      data[name] = { at: now(), pages, retry: bad }; save();
      return { bad, pages: mark(name, false) };
    })().finally(() => loading.delete(name));
    loading.set(name, p);
    return p;
  }
  function refresh(name, fn) {
    return load(name, fn).catch((e) => { console.warn('[pages]', name, e.message); return { bad: true }; })
      .then((r) => { onFresh(r.bad ? { name, failed: true } : { name, pages: r.pages }); return r; });
  }
  // the last result right away (and a refresh behind it when it's older than maxAge); the first time ever, it waits
  async function get(name, maxAge, fn) {
    const d = data[name];
    if (!d) return (await load(name, fn)).pages;
    const old = d.retry || now() - d.at > maxAge;
    if (old) refresh(name, fn);
    return mark(name, old);
  }
  const fresh = (name, maxAge) => (data[name] && !data[name].retry && now() - data[name].at < maxAge ? mark(name, false) : null);
  const drop = (name) => { delete data[name]; save(); };
  const without = (name, test) => { if (data[name]) { data[name].pages = data[name].pages.filter((p) => !test(p)); save(); } };
  return { get, load, refresh, fresh, drop, without };
}
module.exports = { create };
