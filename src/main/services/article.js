// The real story behind a headline, so Bob can tell you what actually happened instead of reading a
// (sometimes misleading) title. Google News links are redirects we can't follow, so we look the
// headline up in Bing News' public RSS, which links straight to the article, then read the article:
// JSON-LD articleBody -> <p> paragraphs -> og:description -> Bing's own snippet.
const { cached } = require('./http');

const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36', 'Accept-Language': 'ar,en;q=0.8' };
const MAX = 1800;

const ent = (s) => String(s || '')
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const strip = (s) => ent(String(s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const tag = (x, t) => new RegExp(`<${t}>([\\s\\S]*?)</${t}>`).exec(x)?.[1] || '';

async function get(url, ms = 9000) {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms), redirect: 'follow' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}

// words shared by two headlines (so a search hit on a different story is ignored)
const words = (s) => new Set(String(s).replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 2));
function overlap(a, b) {
  const A = words(a), B = words(b); if (!A.size || !B.size) return 0;
  let n = 0; for (const w of A) if (B.has(w)) n++;
  return n / Math.min(A.size, B.size);
}

async function find(title) {
  const x = await get(`https://www.bing.com/news/search?q=${encodeURIComponent(title)}&format=rss&setlang=ar`);
  const items = [...x.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 5).map((m) => {
    let link = ent(tag(m[1], 'link')).trim();
    try { link = new URL(link).searchParams.get('url') || link; } catch {}
    return { title: strip(tag(m[1], 'title')), link, snippet: strip(tag(m[1], 'description')) };
  });
  return items.map((it) => ({ ...it, score: overlap(title, it.title) })).sort((a, b) => b.score - a.score).find((it) => it.score >= 0.35) || null;
}

function extract(html) {
  // 1) structured data most news sites ship for Google
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const walk = (o) => {
        if (!o || typeof o !== 'object') return null;
        if (typeof o.articleBody === 'string' && o.articleBody.length > 150) return o.articleBody;
        for (const v of Array.isArray(o) ? o : Object.values(o)) { const r = walk(v); if (r) return r; }
        return null;
      };
      const body = walk(JSON.parse(m[1].trim()));
      if (body) return strip(body);
    } catch {}
  }
  // 2) the article's paragraphs (menus / tickers dropped: short or no full stop-ish text)
  const clean = html.replace(/<(script|style|nav|header|footer|aside|form)[\s\S]*?<\/\1>/gi, ' ');
  const ps = [...clean.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => strip(m[1])).filter((p) => p.length > 70 && /\p{L}{3,}.*\s.*\p{L}{3,}/u.test(p));
  if (ps.join(' ').length > 200) return ps.join(' ');
  // 3) the page's own short description
  return strip(/<meta[^>]+(?:property|name)=["'](?:og:description|description)["'][^>]*content=["']([^"']+)/i.exec(html)?.[1] || '');
}

// headline -> { text, source } (text = what the story says, trimmed) or null
function story(title) {
  return cached(`story:${title}`, 3 * 3600e3, async () => {
    const hit = await find(title).catch(() => null);
    if (!hit) return null;
    let text = '';
    if (hit.link) text = await get(hit.link).then(extract).catch(() => '');
    if (text.length < hit.snippet.length) text = hit.snippet;
    return text ? { text: text.slice(0, MAX), source: hit.link } : null;
  }).catch(() => null);
}

module.exports = { story, extract };
