// YouTube (Music) search through the official YouTube Data API v3. Needs config.youtube.apiKey
// (Google Cloud -> enable "YouTube Data API v3" -> Credentials -> API key). Playback happens in Bob's
// window with YouTube's own embedded player (music.js + media.html), which stays visible while it plays.
const { config } = require('../config');

const configured = () => Boolean(config.youtube?.apiKey);
const API = 'https://www.googleapis.com/youtube/v3';
const decode = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

async function get(path, params) {
  if (!configured()) throw new Error('حط youtube.apiKey في config.json الأول (شوف الشرح جوه الملف)');
  const res = await fetch(`${API}/${path}?${new URLSearchParams({ ...params, key: config.youtube.apiKey })}`);
  const j = await res.json().catch(() => null);
  if (!res.ok) {
    const reason = j?.error?.errors?.[0]?.reason;
    throw new Error(reason === 'quotaExceeded' ? 'خلصت بحث يوتيوب بتاع النهارده (الحد المجاني) - جرب سبوتيفاي' : reason === 'keyInvalid' || res.status === 400 ? 'مفتاح يوتيوب مش شغال - اتأكد منه في config.json' : j?.error?.message || `youtube ${res.status}`);
  }
  return j;
}

// "4:05" from "PT4M5S"
const isoMs = (d) => { const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(d || ''); return m ? ((+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0)) * 1000 : 0; };

async function search(query, limit = 5) {
  const r = await get('search', { part: 'snippet', type: 'video', videoEmbeddable: 'true', videoCategoryId: '10', maxResults: String(limit), q: query });
  const items = (r.items || []).filter((v) => v.id?.videoId);
  if (!items.length) return [];
  const det = await get('videos', { part: 'contentDetails', id: items.map((v) => v.id.videoId).join(',') }).catch(() => ({ items: [] }));
  const dur = Object.fromEntries((det.items || []).map((v) => [v.id, isoMs(v.contentDetails?.duration)]));
  return items.map((v) => {
    const s = v.snippet || {};
    const channel = decode(s.channelTitle).replace(/ - Topic$/, '').replace(/VEVO$/i, '');
    return { source: 'youtube', id: v.id.videoId, title: decode(s.title), artist: channel, art: s.thumbnails?.medium?.url || s.thumbnails?.default?.url || null, duration: dur[v.id.videoId] || 0, url: `https://music.youtube.com/watch?v=${v.id.videoId}` };
  });
}

module.exports = { configured, search };
