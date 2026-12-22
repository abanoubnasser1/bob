// Noga's side of the morning briefing (or anyone with "interests" in config.json) instead of football:
//  - skincare / beauty offers: several news searches over the last week, kept only when the title has a deal
//    word AND a beauty word (or Gemini + Google Search when grounding is on - paid key)
//  - a painting of the day from The Met's open-access collection (flowers, gardens, landscapes...)
//  - topic news: beauty tips, art, music, coffee, nature
const { config, store } = require('../config');
const news = require('./news');

const DEAL = /عرض|عروض|خصم|خصومات|تخفيض|تخفيضات|أوكازيون|%|٪|sale|offer|discount|مهرجان/i;
const BEAUTY = /بشر|تجميل|عناي|سكين|skin|beauty|بيوتي|مكياج|ميك ?اب|عطر|عطور|سيروم|كريم|شعر|صيدلي/i;

async function offers(n = 3) {
  const qs = config.offers?.queries || ['خصومات منتجات العناية بالبشرة', 'عروض مستحضرات التجميل', 'خصم مستحضرات التجميل', 'عروض سكين كير'];
  const lists = await Promise.all(qs.map((q) => news.search(q, 7).catch(() => [])));
  // same story from two papers = one (most of the words in common)
  const words = (t) => new Set(t.split(/[^\p{L}\d]+/u).filter((w) => w.length > 2));
  const same = (a, b) => { let n = 0; for (const w of a) if (b.has(w)) n++; return n / Math.min(a.size, b.size) >= 0.6; };
  const out = [];
  for (const it of lists.flat()) {
    if (!DEAL.test(it.title) || !BEAUTY.test(it.title)) continue;
    const w = words(it.title);
    if (out.some((o) => same(o.w, w))) continue;
    out.push({ ...it, w });
  }
  return out.slice(0, n);
}

// ---- painting of the day (The Met, public domain; same painting all day) ----
const MET = 'https://collectionapi.metmuseum.org/public/collection/v1.1';
const THEMES = ['flowers', 'garden', 'landscape', 'still life flowers', 'spring', 'sea', 'roses', 'trees', 'birds', 'cafe'];
async function artOfDay() {
  const day = new Date().toLocaleDateString('sv');
  const saved = store.get('artOfDay');
  if (saved?.day === day) return saved.art;
  const seed = Number(day.replace(/-/g, ''));
  const theme = THEMES[seed % THEMES.length];
  const s = await fetch(`${MET}/search?hasImages=true&isPublicDomain=true&medium=Paintings&q=${encodeURIComponent(theme)}`, { signal: AbortSignal.timeout(15000) }).then((r) => r.json());
  const ids = s.objectIDs || [];
  for (let i = 0; i < 12 && ids.length; i++) {
    const id = ids[(seed * 7 + i * 13) % Math.min(ids.length, 120)];
    const o = await fetch(`https://collectionapi.metmuseum.org/public/collection/v1/objects/${id}`, { signal: AbortSignal.timeout(15000) }).then((r) => r.json()).catch(() => null);
    if (!o?.primaryImageSmall) continue;
    const art = { title: o.title, artist: o.artistDisplayName || 'فنان غير معروف', date: o.objectDate || '', img: o.primaryImageSmall, url: o.objectURL };
    store.set('artOfDay', { day, art });
    return art;
  }
  return null;
}

// default interests per persona live in persona.js; config.json "interests" overrides them
const pickNews = async (it) => (await news.search(it.query, it.days || 3).catch(() => [])).slice(0, (it.n || 1) * 3);

module.exports = { offers, artOfDay, pickNews };
