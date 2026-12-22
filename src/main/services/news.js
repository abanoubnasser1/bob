// News from Google News RSS (free, no key). "Trending" = Google's own ranking order.
const { XMLParser } = require('fast-xml-parser');
const { fetchText, cached } = require('./http');
const { config } = require('../config');

const parser = new XMLParser({ ignoreAttributes: false });
const { lang, country } = config.news;
const suffix = `hl=${lang}&gl=${country}&ceid=${country}:${lang}`;

function parseRss(xml, limit) {
  const items = parser.parse(xml)?.rss?.channel?.item || [];
  return (Array.isArray(items) ? items : [items]).slice(0, limit).map((it) => {
    const source = typeof it.source === 'object' ? it.source['#text'] : it.source;
    let title = String(it.title || '');
    if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3));
    return { title, source: source || '', link: it.link, date: it.pubDate };
  });
}

// Returns up to 25 candidates in Google's ranking order; the briefing picks
// the top ones that aren't duplicates (see dedupe.js).
async function feed(url, ttl = 20 * 60e3) {
  return cached(url, ttl, async () => parseRss(await fetchText(url), 25));
}

const search = (q, days = 2) => feed(`https://news.google.com/rss/search?q=${encodeURIComponent(`${q} when:${days}d`)}&${suffix}`);
const tech = () => feed(`https://news.google.com/rss/headlines/section/topic/TECHNOLOGY?${suffix}`);
const general = () => feed(`https://news.google.com/rss?${suffix}`);

module.exports = { search, tech, general };
