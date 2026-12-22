// Song lyrics from LRCLIB (free, no key): synced (timed) lines when available, otherwise plain text.
// https://lrclib.net/docs
const cache = new Map(); // track id -> result
const HEAD = { 'User-Agent': 'Bob desktop assistant (https://github.com/)' };

function parseLrc(lrc) {
  const lines = [];
  for (const raw of String(lrc || '').split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    if (!stamps.length) continue;
    const text = raw.replace(/\[[^\]]*\]/g, '').trim();
    for (const m of stamps) lines.push({ t: Math.round((Number(m[1]) * 60 + Number(m[2])) * 1000), text });
  }
  return lines.sort((a, b) => a.t - b.t);
}
const clean = (s) => String(s || '').replace(/\s*[([].*?(remaster|live|version|feat|ft\.|from|official|مع).*?[)\]]/gi, '').replace(/\s+-\s+.*$/, '').trim();

async function get({ id, title, artist, album, duration }) {
  if (cache.has(id)) return cache.get(id);
  const firstArtist = String(artist || '').split(',')[0].trim();
  let hit = null;
  try {
    const q = new URLSearchParams({ track_name: clean(title), artist_name: firstArtist, album_name: album || '', duration: String(Math.round((duration || 0) / 1000)) });
    const r = await fetch(`https://lrclib.net/api/get?${q}`, { headers: HEAD, signal: AbortSignal.timeout(8000) });
    if (r.ok) hit = await r.json();
  } catch {}
  if (!hit || (!hit.syncedLyrics && !hit.plainLyrics)) {
    try {
      const find = (params) => fetch(`https://lrclib.net/api/search?${new URLSearchParams(params)}`, { headers: HEAD, signal: AbortSignal.timeout(8000) }).then((r) => r.json()).catch(() => []);
      let list = await find({ track_name: clean(title), artist_name: firstArtist });
      if (!list?.length) list = await find({ q: `${clean(title)} ${firstArtist}` });
      if (!list?.length) list = await find({ q: clean(title) });
      const dur = (duration || 0) / 1000;
      const norm = (s) => clean(s).toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[^\p{L}\p{N}]+/gu, '');
      const want = norm(title);
      hit = (list || []).filter((x) => (x.syncedLyrics || x.plainLyrics) && want && (norm(x.trackName).includes(want) || want.includes(norm(x.trackName))))
        .sort((a, b) => (Boolean(b.syncedLyrics) - Boolean(a.syncedLyrics)) || (Math.abs((a.duration || 0) - dur) - Math.abs((b.duration || 0) - dur)))[0] || null;
    } catch {}
  }
  const out = !hit ? { found: false }
    : hit.instrumental ? { found: true, instrumental: true, lines: [] }
    : hit.syncedLyrics ? { found: true, synced: true, lines: parseLrc(hit.syncedLyrics) }
    : { found: true, synced: false, lines: String(hit.plainLyrics).split(/\r?\n/).map((text) => ({ t: null, text })) };
  cache.set(id, out);
  if (cache.size > 60) cache.delete(cache.keys().next().value);
  return out;
}

module.exports = { get };
