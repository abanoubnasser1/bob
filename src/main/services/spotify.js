// Spotify Web API with PKCE (no client secret needed). Playback control needs Spotify Premium.
const http = require('http');
const crypto = require('crypto');
const { shell } = require('electron');
const { config, store } = require('../config');

const REDIRECT = 'http://127.0.0.1:8888/callback';
const SCOPES = 'user-read-playback-state user-modify-playback-state user-read-currently-playing';
const API = 'https://api.spotify.com/v1';

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const configured = () => Boolean(config.spotify.clientId);
const connected = () => Boolean(store.get('spotify')?.refresh_token);

async function tokenRequest(params) {
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: config.spotify.clientId, ...params }),
  });
  const j = await res.json();
  if (!res.ok) throw new Error(j.error_description || j.error || 'spotify auth failed');
  const prev = store.get('spotify') || {};
  store.set('spotify', { ...prev, ...j, expires_at: Date.now() + (j.expires_in - 60) * 1000 });
}

// Opens the browser for login and waits for the redirect on 127.0.0.1:8888.
function connect() {
  if (!configured()) return Promise.reject(new Error('حط spotify.clientId في config.json الأول'));
  const verifier = b64url(crypto.randomBytes(48));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const stateParam = b64url(crypto.randomBytes(12));
  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      const u = new URL(req.url, REDIRECT);
      if (u.pathname !== '/callback') return res.end();
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<h2 style="font-family:sans-serif">تمام! سبوتيفاي اتوصل، تقدر تقفل الصفحة دي 🎧</h2>');
      server.close();
      if (u.searchParams.get('state') !== stateParam || !u.searchParams.get('code')) return reject(new Error('spotify login cancelled'));
      try {
        await tokenRequest({ grant_type: 'authorization_code', code: u.searchParams.get('code'), redirect_uri: REDIRECT, code_verifier: verifier });
        resolve();
      } catch (e) { reject(e); }
    }).listen(8888, '127.0.0.1');
    const q = new URLSearchParams({ client_id: config.spotify.clientId, response_type: 'code', redirect_uri: REDIRECT,
      code_challenge_method: 'S256', code_challenge: challenge, scope: SCOPES, state: stateParam });
    shell.openExternal(`https://accounts.spotify.com/authorize?${q}`);
    setTimeout(() => { server.close(); reject(new Error('spotify login timeout')); }, 5 * 60e3);
  });
}

async function token() {
  const t = store.get('spotify');
  if (!t?.refresh_token) throw new Error('سبوتيفاي مش متوصل - اختار "Connect Spotify" من الأيقونة اللي جنب الساعة');
  if (Date.now() > t.expires_at) await tokenRequest({ grant_type: 'refresh_token', refresh_token: t.refresh_token });
  return store.get('spotify').access_token;
}

async function api(method, path, body) {
  const res = await fetch(API + path, {
    method, headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204 || res.status === 202) return null;
  const j = await res.json().catch(() => null);
  if (!res.ok) {
    const reason = j?.error?.reason;
    const msg = reason === 'PREMIUM_REQUIRED' ? 'التحكم في التشغيل من بره سبوتيفاي محتاج اشتراك Premium'
      : res.status === 404 ? 'مش لاقي سبوتيفاي شغال - افتحه الأول'
      : j?.error?.message || `spotify ${res.status}`;
    const e = new Error(msg); e.status = res.status; e.reason = reason; throw e;
  }
  return j;
}

async function ensureDevice() {
  let { devices } = await api('GET', '/me/player/devices');
  if (!devices.length) {
    shell.openExternal('spotify:'); // launch the desktop app
    for (let i = 0; i < 10 && !devices.length; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      ({ devices } = await api('GET', '/me/player/devices'));
    }
  }
  const d = devices.find((x) => x.is_active) || devices[0];
  if (!d) throw new Error('مش لاقي سبوتيفاي شغال على الجهاز');
  return d.id;
}

const state = () => api('GET', '/me/player').catch(() => null); // null = nothing loaded
const isRestriction = (e) => e.status === 403 && e.reason !== 'PREMIUM_REQUIRED';

// query: free text ("عمرو دياب", "lofi playlist"). Empty = resume what was playing,
// or - when there's nothing to resume - play config.spotify.defaultQuery.
async function play(query) {
  const device = await ensureDevice();
  if (!query) {
    const s = await state();
    if (s?.is_playing) return `شغالة أصلاً: ${s.item?.name || ''} 🎧`;
    if (s?.item) {
      try { await api('PUT', `/me/player/play?device_id=${device}`); return `كمّلت: ${s.item.name}`; } catch (e) { if (!isRestriction(e)) throw e; }
    }
    query = config.spotify.defaultQuery || 'Arabic hits playlist';
  }
  let body;
  let label = '';
  {
    const wantsPlaylist = /playlist|بلاي ?ليست|قايمة/i.test(query);
    const q = query.replace(/playlist|بلاي ?ليست|قايمة/gi, '').trim() || query;
    const r = await api('GET', `/search?type=${wantsPlaylist ? 'playlist' : 'track,playlist'}&limit=5&q=${encodeURIComponent(q)}`);
    const track = !wantsPlaylist && r.tracks?.items?.[0];
    const pl = r.playlists?.items?.find(Boolean);
    if (track) { body = { uris: [track.uri] }; label = `${track.name} — ${track.artists.map((a) => a.name).join(', ')}`; }
    else if (pl) { body = { context_uri: pl.uri }; label = `بلاي ليست: ${pl.name}`; }
    else throw new Error(`ملقتش حاجة باسم "${query}"`);
  }
  await api('PUT', `/me/player/play?device_id=${device}`, body);
  return label;
}

async function pause() {
  const s = await state();
  if (!s?.is_playing) return 'المزيكا واقفة أصلاً';
  await api('PUT', '/me/player/pause');
  return null;
}
async function next() {
  try { await api('POST', '/me/player/next'); } catch (e) {
    if (isRestriction(e)) throw new Error('مفيش أغنية بعدها في القايمة دي');
    throw e;
  }
}
async function previous() {
  try { await api('POST', '/me/player/previous'); } catch (e) {
    if (isRestriction(e)) throw new Error('مفيش أغنية قبلها');
    throw e;
  }
}
async function toggle() {
  const s = await state();
  if (s?.is_playing) { await api('PUT', '/me/player/pause'); return; }
  await play(); // resumes, or starts defaultQuery when nothing is loaded
}
async function volume(pct) {
  const v = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
  try { await api('PUT', `/me/player/volume?volume_percent=${v}`); } catch (e) {
    if (e.reason === 'VOLUME_CONTROL_DISALLOW' || isRestriction(e)) throw new Error('الجهاز ده مش بيسمح بالتحكم في الصوت من بره');
    throw e;
  }
}

// Everything the mini player needs in one call.
async function status() {
  if (!configured()) return { state: 'noid' };
  if (!connected()) return { state: 'disconnected' };
  const s = await state();
  if (!s?.item) return { state: 'idle', volume: s?.device?.volume_percent ?? null };
  return {
    state: 'ok',
    playing: s.is_playing,
    title: s.item.name,
    artist: s.item.artists?.map((a) => a.name).join(', ') || s.item.show?.name || '',
    art: s.item.album?.images?.at(-1)?.url || s.item.images?.at(-1)?.url || null,
    progress: s.progress_ms || 0,
    duration: s.item.duration_ms || 0,
    volume: s.device?.volume_percent ?? null,
    canVolume: s.device?.supports_volume !== false,
    device: s.device?.name || '',
    shuffle: Boolean(s.shuffle_state),
    repeat: s.repeat_state || 'off', // off | context | track
    id: s.item.id || s.item.uri,
    album: s.item.album?.name || '',
  };
}

async function shuffle(on) {
  if (on == null) on = !(await state())?.shuffle_state;
  await api('PUT', `/me/player/shuffle?state=${Boolean(on)}`);
}
// off -> repeat the list -> repeat this song -> off
async function repeat(mode) {
  if (!mode) { const cur = (await state())?.repeat_state || 'off'; mode = { off: 'context', context: 'track', track: 'off' }[cur] || 'off'; }
  await api('PUT', `/me/player/repeat?state=${mode}`);
}
async function queue() {
  const q = await api('GET', '/me/player/queue');
  return (q?.queue || []).slice(0, 15).map((t) => ({
    title: t.name, artist: t.artists?.map((a) => a.name).join(', ') || t.show?.name || '',
    art: t.album?.images?.at(-1)?.url || t.images?.at(-1)?.url || null, duration: t.duration_ms || 0,
  }));
}
// the API can't jump inside the queue, so skip forward n songs
async function skip(n) {
  for (let i = 0; i < Math.min(15, Math.max(1, n)); i++) { await next(); await new Promise((r) => setTimeout(r, 250)); }
}

// Is Spotify playing on THIS computer? (the API reports the whole account: your phone, a speaker, another PC...)
// The desktop app names its device after the PC, so match the hostname; else any 'Computer' counts.
const HOST = require('os').hostname().toLowerCase();
const onThisPc = (d) => Boolean(d) && (String(d.name || '').toLowerCase() === HOST || (d.type === 'Computer' && !String(d.name || '').toLowerCase().includes('web player') && !lastDevices.some((x) => String(x.name || '').toLowerCase() === HOST)));
let lastDevices = [], devicesAt = 0;
async function refreshDevices() {
  if (Date.now() - devicesAt < 60e3) return;
  devicesAt = Date.now();
  lastDevices = (await api('GET', '/me/player/devices').catch(() => null))?.devices || lastDevices;
}

async function nowPlaying() {
  const r = await api('GET', '/me/player').catch(() => null); // like currently-playing, plus which device
  if (!r?.item) return null;
  await refreshDevices();
  if (!onThisPc(r.device)) return null; // music on your phone etc. -> Bob doesn't dance to it
  return { id: r.item.id || r.item.uri, playing: r.is_playing, title: r.item.name,
    artist: r.item.artists?.map((a) => a.name).join(', ') || r.item.show?.name || '', artistId: r.item.artists?.[0]?.id || null,
    art: (r.item.album?.images || r.item.images || []).slice(-2)[0]?.url || null }; // ~300px cover
}
async function artistGenres(id) {
  if (!id) return [];
  const a = await api('GET', `/artists/${id}`);
  return a?.genres || [];
}

// for Bob's own (mixed) playlists: find songs, play one exact song
async function search(query, limit = 5) {
  const r = await api('GET', `/search?type=track&limit=${limit}&q=${encodeURIComponent(query)}`);
  return (r.tracks?.items || []).map((t) => ({ source: 'spotify', id: t.id, uri: t.uri, title: t.name, artist: t.artists.map((a) => a.name).join(', '),
    art: t.album?.images?.at(-1)?.url || null, duration: t.duration_ms || 0, url: t.external_urls?.spotify }));
}
async function playUri(uri, at = 0) {
  const device = await ensureDevice();
  await api('PUT', `/me/player/repeat?state=off&device_id=${device}`).catch(() => {});
  await api('PUT', `/me/player/play?device_id=${device}`, { uris: [uri], ...(at ? { position_ms: Math.round(at) } : {}) });
}
// where the music is right now / carry on from there (the song game borrows the player for a minute)
async function snapshot() { const s = await state(); return s?.is_playing && s.item ? { uri: s.item.uri, context: s.context?.uri || null, at: s.progress_ms || 0 } : null; }
async function restore(s) {
  if (!s) return; const device = await ensureDevice(), go = (b) => api('PUT', `/me/player/play?device_id=${device}`, { ...b, position_ms: s.at });
  if (s.context) { try { return await go({ context_uri: s.context, offset: { uri: s.uri } }); } catch {} }
  await go({ uris: [s.uri] });
}
async function pauseQuiet() { const s = await state(); if (s?.is_playing) await api('PUT', '/me/player/pause').catch(() => {}); }

module.exports = { snapshot, restore, search, playUri, pauseQuiet, configured, connected, connect, play, pause, next, previous, toggle, volume, status, nowPlaying, artistGenres, shuffle, repeat, queue, skip };
