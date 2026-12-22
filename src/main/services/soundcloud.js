// SoundCloud search through the official API (client credentials). Needs config.soundcloud.clientId +
// clientSecret from a SoundCloud developer app. Playback is SoundCloud's own embedded widget in Bob's window.
const { config, store } = require('../config');

const configured = () => Boolean(config.soundcloud?.clientId && config.soundcloud?.clientSecret);

async function token() {
  const t = store.get('soundcloud');
  if (t?.access_token && Date.now() < t.expires_at) return t.access_token;
  if (!configured()) throw new Error('حط soundcloud.clientId و clientSecret في config.json الأول');
  const auth = Buffer.from(`${config.soundcloud.clientId}:${config.soundcloud.clientSecret}`).toString('base64');
  const res = await fetch('https://secure.soundcloud.com/oauth/token', {
    method: 'POST', headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded', accept: 'application/json; charset=utf-8' },
    body: new URLSearchParams({ grant_type: 'client_credentials' }),
  });
  const j = await res.json().catch(() => null);
  if (!res.ok || !j?.access_token) throw new Error('مفاتيح ساوند كلاود مش شغالة - اتأكد منها في config.json');
  store.set('soundcloud', { access_token: j.access_token, expires_at: Date.now() + ((j.expires_in || 3600) - 60) * 1000 });
  return j.access_token;
}

async function search(query, limit = 5) {
  const res = await fetch(`https://api.soundcloud.com/tracks?${new URLSearchParams({ q: query, limit: String(limit), access: 'playable' })}`, {
    headers: { Authorization: `OAuth ${await token()}`, accept: 'application/json; charset=utf-8' },
  });
  if (res.status === 401) { store.set('soundcloud', null); throw new Error('ساوند كلاود رفض الدخول - جرب تاني'); }
  if (!res.ok) throw new Error(`soundcloud ${res.status}`);
  const j = await res.json();
  const list = Array.isArray(j) ? j : j.collection || [];
  return list.filter((t) => t.id && t.streamable !== false).map((t) => ({
    source: 'soundcloud', id: String(t.id), title: t.title, artist: t.user?.username || '',
    art: (t.artwork_url || t.user?.avatar_url || '').replace('-large', '-t200x200') || null, duration: t.duration || 0, url: t.permalink_url,
  }));
}

module.exports = { configured, search };
