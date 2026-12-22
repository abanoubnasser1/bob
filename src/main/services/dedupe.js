// Stops Bob from telling the same story twice:
//  1) inside one briefing (two sites writing the same story with different headlines)
//  2) across briefings (a story already shown in the last few days is skipped)
// Similarity = shared normalised words between headlines (Arabic + English aware).
const { store } = require('../config');

const REMEMBER_MS = 3 * 864e5; // forget shown stories after 3 days
const STOP = new Set(('في من على الي إلى عن مع بعد قبل هذا هذه ذلك التي الذي ان او ما لا لم لن يا كل بين حول عند حتى ثم قد هل '
  + 'عاجل فيديو صور بالصور شاهد رسميا رسمي تعرف اليوم الان جديد خبر اخبار '
  + 'the a an of to in and for on is are with at by from as after new').split(/\s+/));

function normalize(s) {
  return s.toLowerCase()
    .replace(/[ً-ْـ]/g, '') // tashkeel + tatweel
    .replace(/[إأآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي');
}

function stem(w) {
  const p = w.replace(/^(وال|بال|كال|فال|لل|ال)/, '');
  if (p !== w && p.length >= 3) w = p;
  else if (w.startsWith('و') && w.length >= 4) w = w.slice(1); // "ودان" -> "دان", "ومرتضي" -> "مرتضي"
  if (w.length > 4) w = w.replace(/(ها|ات|ه)$/, '');
  return w;
}

function tokens(title) {
  const out = new Set();
  for (const raw of normalize(title).split(/[^\p{L}\p{N}]+/u)) {
    if (!raw || STOP.has(raw)) continue;
    const w = stem(raw);
    if (w.length > 2 && !STOP.has(w)) out.add(w);
  }
  return out;
}

// ignore: words every headline of this topic shares (team name, query) - they say nothing
// about whether two headlines are the same story.
// Headlines are short and paraphrased ("إصابة لامين جمال" vs "إصابة لامين يامال"), so
// 2+ shared meaningful words covering a quarter of the shorter headline = same story.
function similar(a, b, ignore = new Set()) {
  let inter = 0, sa = 0, sb = 0;
  for (const w of a) if (!ignore.has(w)) { sa++; if (b.has(w)) inter++; }
  for (const w of b) if (!ignore.has(w)) sb++;
  return inter >= 2 && inter / Math.max(1, Math.min(sa, sb)) >= 0.25;
}

// One Picker per briefing; commit() remembers what was shown.
class Picker {
  constructor() {
    const now = Date.now();
    this.old = store.get('seenNews', []).filter((s) => now - s.at < REMEMBER_MS).map((s) => ({ t: new Set(s.t), title: s.title }));
    this.links = new Set(store.get('seenNewsLinks', []));
    this.fresh = [];
  }

  // Headlines already shown (earlier briefings + this one) - given to Claude as context.
  recentTitles() { return [...this.old, ...this.fresh].map((s) => s.title).filter(Boolean).slice(-60); }

  // Items that pass the word-overlap check against everything shown so far.
  // topic: text whose words shouldn't count as overlap (e.g. the team name + search query)
  candidates(items, topic = '') {
    const ignore = tokens(topic);
    const seen = [...this.old, ...this.fresh];
    return items.filter((it) => {
      if (it.link && this.links.has(it.link)) return false;
      const t = tokens(it.title);
      return t.size >= 2 && !seen.some((s) => similar(t, s.t, ignore));
    });
  }

  // Takes up to n items in order, skipping any that duplicate one taken before.
  pick(items, n, topic = '') {
    const out = [];
    for (const it of items) {
      if (out.length >= n) break;
      if (!this.candidates([it], topic).length) continue;
      this.fresh.push({ t: tokens(it.title), title: it.title, link: it.link });
      out.push(it);
    }
    return out;
  }

  commit() {
    if (!this.fresh.length) return;
    const now = Date.now();
    const kept = store.get('seenNews', []).filter((s) => now - s.at < REMEMBER_MS);
    store.set('seenNews', [...kept, ...this.fresh.map((f) => ({ t: [...f.t], title: f.title, at: now }))].slice(-400));
    store.set('seenNewsLinks', [...this.links, ...this.fresh.map((f) => f.link).filter(Boolean)].slice(-400));
    this.fresh = [];
  }
}

module.exports = { Picker, tokens, similar };
