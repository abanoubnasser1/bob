// Reminders you say or type ("فكرني الساعة ٥ أكلم فلان", "بعد ساعة فكرني بالغسيل").
// The AI tools pass a time (in_minutes, or time + date); the keyword fallback parses the sentence itself.
// Saved in data/state.json so they survive a restart; ones that came due while Bob was off pop up on start.
const EventEmitter = require('events');
const { store } = require('../config');

const ev = new EventEmitter();
const all = () => store.get('reminders') || [];
const save = (list) => store.set('reminders', list.slice(-200));
const pending = () => all().filter((r) => !r.done).sort((a, b) => a.at - b.at);

const AR = '٠١٢٣٤٥٦٧٨٩';
const digits = (s) => String(s || '').replace(/[٠-٩]/g, (d) => AR.indexOf(d));

// "17:30" / "5" / "5:15 م" + optional "2026-12-06" -> ms. Without am/pm, an hour that already
// passed today means later today (5 -> 17:00) or tomorrow.
function atTime(time, date, now = new Date()) {
  const m = /(\d{1,2})(?:[:.](\d{1,2}))?\s*(الصبح|ص|صباحا|am|م|مساء|بالليل|pm|الضهر|العصر|المغرب)?/i.exec(digits(time));
  if (!m) return null;
  let h = +m[1]; const min = +(m[2] || 0); const ap = (m[3] || '').toLowerCase();
  if (/^(م|مساء|بالليل|pm|العصر|المغرب)$/.test(ap) && h < 12) h += 12;
  if (ap === 'الضهر' && h < 6) h += 12;
  if (/^(ص|صباحا|am|الصبح)$/.test(ap) && h === 12) h = 0;
  const d = date ? new Date(`${digits(date)}T00:00:00`) : new Date(now);
  if (Number.isNaN(d.getTime())) return null;
  d.setHours(h, min, 0, 0);
  if (!date && !ap) {
    if (d <= now && h < 12) d.setHours(h + 12); // "الساعة ٥" at 2 pm = 5 pm
    if (d <= now) d.setDate(d.getDate() + 1);
  } else if (!date && d <= now) d.setDate(d.getDate() + 1);
  return d.getTime();
}

// free text -> { at, text } (offline fallback, no AI)
function parse(sentence, now = new Date()) {
  const s = digits(sentence);
  let at = null;
  const num = (w) => ({ ساعة: 1, ساعه: 1, ساعتين: 2, دقيقة: 1, دقيقه: 1, دقيقتين: 2, 'نص ساعة': 0.5, 'نص ساعه': 0.5, 'ربع ساعة': 0.25, 'ربع ساعه': 0.25 }[w]);
  let m = /بعد\s+(نص ساع[ةه]|ربع ساع[ةه]|ساعتين|دقيقتين)/.exec(s);
  if (m) at = now.getTime() + (/دقيق/.test(m[1]) ? 2 * 60e3 : num(m[1]) * 3600e3);
  if (!at && (m = /بعد\s+(\d+(?:\.\d+)?)\s*(دقيق[ةه]|دقايق|د|ساع[ةه]|ساعات|س)/.exec(s))) at = now.getTime() + +m[1] * (/س/.test(m[2]) ? 3600e3 : 60e3);
  if (!at && (m = /بعد\s+(ساع[ةه])/.exec(s))) at = now.getTime() + 3600e3;
  if (!at && (m = /الساع[ةه]\s+(\d{1,2}(?:[:.]\d{1,2})?)/.exec(s))) {
    const ap = /الصبح|صباحا|\dص|\sص(\s|$)/.test(s) ? 'الصبح' : /بالليل|بليل|المسا|\dم|\sم(\s|$)/.test(s) ? 'بالليل' : /الضهر/.test(s) ? 'الضهر' : /العصر/.test(s) ? 'العصر' : /المغرب/.test(s) ? 'المغرب' : '';
    let ymd = null;
    if (/بكر[اةه]/.test(s)) { const t = new Date(now.getTime() + 864e5); ymd = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; }
    at = atTime(`${m[1]} ${ap}`, ymd, now);
  }
  if (!at) return null;
  const text = s.replace(/^.*?فكّ?رني\s*/, '')
    .replace(/بعد\s+\S+(\s+(دقيق[ةه]|دقايق|ساع[ةه]|ساعات))?|الساع[ةه]\s+\S+|الصبح|صباحا|بالليل|بليل|الضهر|العصر|المغرب|بكر[اةه]|النهارد[هة]|^(إن|ان)\s|(^|\s)[صم](?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ').trim();
  return { at, text: text || 'الحاجة اللي قلتلي عليها' };
}

function add({ text, at, in_minutes: mins, time, date } = {}) {
  let when = at || (mins ? Date.now() + mins * 60e3 : time ? atTime(time, date) : null);
  if (!when || !text) return null;
  if (when < Date.now() - 60e3) return null;
  const r = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), text: String(text).trim(), at: when, made: Date.now() };
  save([...all(), r]);
  return r;
}
function cancel(query) {
  const q = String(query || '').trim();
  const list = all();
  const hit = list.filter((r) => !r.done && (r.id === q || (q && r.text.includes(q)) || q === 'الكل'));
  if (!hit.length) return [];
  const ids = new Set(hit.map((r) => r.id));
  save(list.filter((r) => !ids.has(r.id)));
  return hit;
}
function snooze(id, minutes = 10) {
  const list = all(); const r = list.find((x) => x.id === id);
  if (!r) return null;
  r.done = false; r.at = Date.now() + minutes * 60e3; save(list);
  return r;
}

// "الساعة ٥:٣٠ مساءً النهارده" / "بكرة ٩ الصبح"
function when(ms) {
  const d = new Date(ms), now = new Date();
  const t = new Intl.DateTimeFormat('ar-EG', { hour: 'numeric', minute: '2-digit' }).format(d);
  const day = d.toDateString() === now.toDateString() ? 'النهارده'
    : d.toDateString() === new Date(Date.now() + 864e5).toDateString() ? 'بكرة'
      : new Intl.DateTimeFormat('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' }).format(d);
  return `${day} ${t}`;
}

function tick() {
  const list = all(); let changed = false;
  for (const r of list) {
    if (r.done || r.at > Date.now()) continue;
    r.done = true; changed = true;
    ev.emit('due', { ...r, late: Date.now() - r.at > 5 * 60e3 });
  }
  if (changed) save(list.filter((r) => !r.done || Date.now() - r.at < 7 * 864e5));
}
let timer = null;
function start() { if (!timer) { setTimeout(tick, 15e3); timer = setInterval(tick, 15e3); } }

module.exports = Object.assign(ev, { add, cancel, snooze, pending, parse, atTime, when, start });
