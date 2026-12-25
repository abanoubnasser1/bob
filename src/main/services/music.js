// One music player over three sources: Spotify (the Spotify app, Web API), YouTube Music and SoundCloud
// (their official embedded players inside Bob's window, kept visible on a little screen next to him).
// Bob's own playlists can mix all three; the queue plays them in order and moves on when a song ends.
const fs = require('fs');
const path = require('path');
const http = require('http');
const { config, DATA_DIR } = require('../config');
const spotify = require('./spotify');
const youtube = require('./youtube');
const soundcloud = require('./soundcloud');
const ytm = require('./ytmusic');

const SOURCES = { spotify, youtube, soundcloud };
const NAMES = { spotify: 'سبوتيفاي', youtube: 'يوتيوب ميوزيك', soundcloud: 'ساوند كلاود' };
const PL_FILE = path.join(DATA_DIR, 'playlists.json');

let send = () => {};
const q = { items: [], index: -1, name: null, shuffle: false, repeat: 'off', startedAt: 0, seen: false };
const embed = { playing: false, progress: 0, duration: 0, at: 0, volume: 70, source: null };
const current = () => (q.index >= 0 ? q.items[q.index] : null);
const onEmbed = () => current() && current().source !== 'spotify';
// YouTube songs play in YouTube Music itself (ytmusic.js, a hidden window); SoundCloud in its widget next to Bob
function ctl(m) {
  const src = m.item?.source || current()?.source;
  if (m.cmd === 'stop') { ytm.cmd(m); send('bob:embed', m); return; }
  if (src === 'youtube') { if (m.cmd === 'load') send('bob:embed', { cmd: 'stop' }); ytm.cmd(m); return; }
  if (m.cmd === 'load') ytm.cmd({ cmd: 'stop' });
  send('bob:embed', m);
}
ytm.onState((m) => onEmbedState(m));

// ---------- the little web page that hosts the YouTube / SoundCloud players (127.0.0.1 only) ----------
let port = 0;
function serve() {
  return new Promise((resolve) => {
    if (port) return resolve(port);
    const page = path.join(__dirname, '..', '..', 'renderer', 'media.html');
    const srv = http.createServer((req, res) => {
      if (req.url.split('?')[0] !== '/media.html') { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      fs.createReadStream(page).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => { port = srv.address().port; resolve(port); });
  });
}
const mediaUrl = async () => `http://127.0.0.1:${await serve()}/media.html`;

// ---------- search ----------
const pickSource = (s) => (SOURCES[s] ? s : config.music?.defaultSource && SOURCES[config.music.defaultSource] ? config.music.defaultSource : 'spotify');
async function search(query, source, limit = 5) {
  const s = pickSource(source);
  if (s === 'spotify' && !spotify.connected()) throw new Error('سبوتيفاي مش متوصل');
  return SOURCES[s].search(query, limit);
}
// a pasted link instead of a name: SoundCloud (no key needed: their public oEmbed gives title + cover, the
// widget plays it) or YouTube / YouTube Music (the video id is in the link)
const SC_LINK = /https?:\/\/(?:www\.|m\.|on\.)?soundcloud\.com\/[^\s]+/i;
const YT_LINK = /https?:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com\/(?:watch\?[^\s]*v=|shorts\/)|youtu\.be\/)([\w-]{11})/i;
async function fromLink(text) {
  const sc = SC_LINK.exec(String(text || ''));
  if (sc) {
    const url = sc[0].replace(/[)\].,،]+$/, '');
    const r = await fetch(`https://soundcloud.com/oembed?${new URLSearchParams({ format: 'json', url })}`).catch(() => null);
    const j = r?.ok ? await r.json().catch(() => null) : null;
    if (!j) throw new Error('اللينك ده مش شغال على ساوند كلاود (ممكن تكون الأغنية خاصة أو اتشالت)');
    const artist = j.author_name || '';
    const tail = ` by ${artist}`, t0 = String(j.title || '');
    const title = (artist && t0.endsWith(tail) ? t0.slice(0, -tail.length) : t0) || url;
    return { source: 'soundcloud', id: url, url, title, artist, art: j.thumbnail_url || null, duration: 0 };
  }
  const yt = YT_LINK.exec(String(text || ''));
  if (yt) {
    const id = yt[1];
    let it = { source: 'youtube', id, title: 'يوتيوب', artist: '', art: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`, duration: 0, url: `https://music.youtube.com/watch?v=${id}` };
    const r = await fetch(`https://www.youtube.com/oembed?${new URLSearchParams({ format: 'json', url: `https://www.youtube.com/watch?v=${id}` })}`).catch(() => null);
    const j = r?.ok ? await r.json().catch(() => null) : null;
    if (j) it = { ...it, title: j.title || it.title, artist: String(j.author_name || '').replace(/ - Topic$/, '') };
    return it;
  }
  return null;
}

async function find(query, source) {
  const linked = await fromLink(query); if (linked) return linked;
  const [first] = await search(query, source, 3);
  if (!first) throw new Error(`ملقتش "${query}" على ${NAMES[pickSource(source)]}`);
  return first;
}
const label = (it) => `${it.title}${it.artist ? ` — ${it.artist}` : ''}`;
const via = (it) => (it.source === 'spotify' ? '' : ` (${NAMES[it.source]})`);

// ---------- playing ----------
async function playIndex(i) {
  const it = q.items[i];
  if (!it) return stopQueue();
  q.index = i; q.startedAt = Date.now(); q.seen = false;
  if (it.source === 'spotify') {
    ctl({ cmd: 'stop' }); embed.playing = false;
    await spotify.playUri(it.uri || `spotify:track:${it.id}`);
  } else {
    await spotify.pauseQuiet().catch(() => {});
    embed.source = it.source; embed.progress = 0; embed.ad = embed.canSkip = false; embed.duration = it.duration || 0; embed.at = Date.now(); embed.playing = true;
    ctl({ cmd: 'load', item: it, url: await mediaUrl(), volume: duckSt.on ? Math.min(DUCK, embed.volume) : embed.volume });
  }
  if (duckSt.on) setTimeout(applyDuck, 1500);
  return it;
}
// the song game: remember what's on, play bits of other songs, then put it back
async function hold() {
  const it = current(), saved = { q: { ...q }, embed: onEmbed() ? { playing: embed.playing } : null, spotify: !it || it.source === 'spotify' ? await spotify.snapshot().catch(() => null) : null };
  saved.q.playing = Boolean(it && (it.source === 'spotify' ? saved.spotify : embed.playing));
  return saved;
}
async function clip(it, at) {
  if (onEmbed()) ctl({ cmd: 'stop' });
  if (it.source === 'spotify') { q.items = []; q.index = -1; embed.playing = false; await spotify.playUri(it.uri || `spotify:track:${it.id}`, at); return; } // no queue: nothing may move on by itself
  if (current()?.id === it.id && embed.progress > 0) ctl({ cmd: 'play' }); // the same song again
  else { q.items = [it]; q.repeat = 'off'; await playIndex(0); }
  const mine = it.id;
  for (let i = 0; i < 160 && (embed.ad || !(embed.progress > 200)); i++) { await new Promise((r) => setTimeout(r, 250)); if (current()?.id !== mine) throw new Error('الأغنية وقفت'); } // a web player takes a few seconds to really start
  if (embed.ad || !(embed.progress > 200)) throw new Error('الأغنية مش راضية تشتغل');
  if (!embed.duration || embed.duration > at + 15e3) {
    ctl({ cmd: 'seek', value: Math.round(at) });
    for (let i = 0; i < 48; i++) { // it buffers after the jump: come back when there's really sound
      await new Promise((r) => setTimeout(r, 250)); if (current()?.id !== mine) throw new Error('الأغنية وقفت');
      if (embed.playing && embed.progress > at + 150) break;
      if (i % 8 === 7 && !embed.playing) ctl({ cmd: 'play' });
    }
  }
}
const sources = () => ['spotify', 'youtube', 'soundcloud'].filter(usable);
async function resume(s) {
  if (onEmbed()) ctl({ cmd: 'stop' });
  embed.playing = false; const { playing, ...was } = s.q; Object.assign(q, was, { startedAt: Date.now(), seen: false });
  if (!was.items.length) return spotify.restore(s.spotify).catch(() => {});
  if (!playing) { q.items = []; q.index = -1; return; } // it was paused: leave it quiet
  if (current().source === 'spotify') return spotify.restore(s.spotify).catch(() => {});
  await playIndex(q.index).catch(() => {});
}
function stopQueue() {
  if (onEmbed()) ctl({ cmd: 'stop' });
  q.items = []; q.index = -1; q.name = null; embed.playing = false;
}
function order(items) {
  if (!q.shuffle) return items;
  const a = [...items]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
async function advance(step = 1) {
  if (!q.items.length) return null;
  if (q.repeat === 'track' && step === 1) return playIndex(q.index);
  let i = q.index + step;
  if (i >= q.items.length) { if (q.repeat !== 'context') { stopQueue(); return null; } i = 0; }
  if (i < 0) i = 0;
  return playIndex(i);
}

// how well a result matches what was asked (share of the query's words found in title + artist)
const words = (s) => norm(s).replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 1 && !/^(song|music|by|the|اغنيه|اغنية|بتاعة|بتاع|لـ?)$/.test(w));
function matchScore(query, it) {
  const want = words(query); if (!want.length) return 1;
  const have = norm(`${it.title} ${it.artist}`);
  return want.filter((w) => have.includes(w)).length / want.length;
}
// Spotify can be connected and still refuse to play (no Premium, no app open): then the others take over for a while
let spOff = 0;
const usable = (s) => (s === 'spotify' ? spotify.connected() && Date.now() > spOff : SOURCES[s].configured());
const others = () => ['youtube', 'soundcloud'].filter(usable);
const NOTHING = 'اكتب اسم أغنية تحت وأنا أشغلهالك';

// "play X". With a source: that site. Without one: Spotify first, then YouTube, then SoundCloud — the first
// one that really has it (title/artist match). Spotify playlists / "play artist" requests keep the old behaviour.
async function play(query, source, skipSource) {
  const linked = query ? await fromLink(query) : null;
  if (linked) { q.items = [linked]; q.name = null; q.repeat = 'off'; await playIndex(0); return label(linked) + via(linked); }
  if (!query) { // resume whatever was on
    if (onEmbed()) { ctl({ cmd: 'play' }); embed.playing = true; return label(current()) + via(current()); }
    if (!usable('spotify') && others().length) throw new Error(NOTHING);
    const r = await spotify.play(''); if (duckSt.on) setTimeout(applyDuck, 1500); return r;
  }
  if (source && SOURCES[source]) {
    if (source === 'spotify') { stopQueue(); const r = await spotify.play(query); if (duckSt.on) setTimeout(applyDuck, 1500); return r; }
    const it = await find(query, source);
    q.items = [it]; q.name = null; await playIndex(0);
    return label(it) + via(it);
  }
  if (/playlist|بلاي ?ليست|قايمة/i.test(query) && usable('spotify')) { stopQueue(); const r = await spotify.play(query); if (duckSt.on) setTimeout(applyDuck, 1500); return r; }
  let best = null;
  for (const s of ['spotify', 'youtube', 'soundcloud']) {
    if (!usable(s) || s === skipSource) continue;
    const res = await SOURCES[s].search(query, 5).catch(() => []);
    for (const it of res) { const sc = matchScore(query, it); if (!best || sc > best.sc + 0.01) best = { it, sc }; }
    if (best && best.sc >= 0.75) break; // found it here, no need to look further
  }
  if (!best) throw new Error(['spotify', 'youtube', 'soundcloud'].some(usable) ? `ملقتش "${query}" في أي حتة` : 'المزيكا لسه مش متوصلة - وصّل سبوتيفاي أو حط مفتاح يوتيوب من الإعدادات');
  const it = best.it;
  q.items = [it]; q.name = null; q.repeat = 'off';
  try { await playIndex(0); } catch (e) {
    if (it.source !== 'spotify' || !others().length) throw e;
    spOff = Date.now() + 30 * 60e3; stopQueue(); return play(query, null, 'spotify'); // the same song from somewhere else
  }
  return label(it) + via(it);
}

// "play calm music" / "something to focus" -> a fresh mix from every source that has something fitting.
// searches: a few search phrases (the AI writes them from the mood; English works best on all three sites)
async function mix(mood, searches) {
  const terms = (Array.isArray(searches) && searches.length ? searches : [mood]).map(String).filter(Boolean).slice(0, 4);
  const pools = [];
  for (const s of ['spotify', 'youtube', 'soundcloud']) {
    if (!usable(s)) continue;
    const per = Math.max(2, Math.ceil(8 / terms.length));
    const lists = await Promise.all(terms.map((t) => SOURCES[s].search(t, per).catch(() => [])));
    pools.push(lists.flat().filter((it) => !it.duration || (it.duration > 90e3 && it.duration < 12 * 60e3))); // songs, not 1-hour videos
  }
  const seen = new Set(), items = [];
  for (let i = 0; pools.some((p) => p.length > i); i++) for (const p of pools) { // interleave the sources
    const it = p[i]; if (!it) continue;
    const k = norm(it.title).slice(0, 30); if (seen.has(k)) continue;
    seen.add(k); items.push(it);
  }
  if (!items.length) throw new Error(`ملقتش حاجة مناسبة لـ"${mood}"`);
  q.shuffle = false; q.repeat = 'context'; q.items = order(items.slice(0, 24)); q.name = mood;
  let first;
  try { first = await playIndex(0); } catch (e) {
    const rest = q.items.filter((x) => x.source !== 'spotify');
    if (current()?.source !== 'spotify' || !rest.length) throw e;
    spOff = Date.now() + 30 * 60e3; q.items = rest; first = await playIndex(0);
  }
  const mixOf = [...new Set(q.items.map((i) => NAMES[i.source]))];
  return { text: `عملتلك ميكس "${mood}" (${q.items.length} أغنية من ${mixOf.join(' و')}): ${label(first)}`, items: q.items };
}

async function toggle() {
  if (onEmbed()) { ctl({ cmd: 'toggle' }); embed.playing = !embed.playing; return; }
  if (!usable('spotify') && others().length) throw new Error(NOTHING);
  return spotify.toggle();
}
async function pause() {
  if (onEmbed()) { ctl({ cmd: 'pause' }); embed.playing = false; return null; }
  return spotify.pause();
}
async function next() { if (q.items.length) { if (!(await advance(1))) throw new Error('خلصت القايمة'); return; } if (!usable('spotify') && others().length) throw new Error(NOTHING); return spotify.next(); }
async function previous() {
  if (q.items.length) {
    if (onEmbed() && embed.progress > 4000) { ctl({ cmd: 'seek', value: 0 }); return; }
    return advance(-1);
  }
  if (!usable('spotify') && others().length) throw new Error(NOTHING);
  return spotify.previous();
}
async function volume(v) {
  duckSt.on = false; duckSt.embed = null; duckSt.spotify = null; // you set the volume yourself -> keep it
  if (onEmbed()) { embed.volume = Math.max(0, Math.min(100, Math.round(v))); ctl({ cmd: 'volume', value: embed.volume }); return; }
  if (!usable('spotify') && others().length) { embed.volume = Math.max(0, Math.min(100, Math.round(v))); return; } // for the next song
  return spotify.volume(v);
}
async function shuffle(on) {
  if (!q.items.length) return spotify.shuffle(on);
  q.shuffle = on == null ? !q.shuffle : Boolean(on);
  if (q.shuffle) { const cur = current(); const rest = order(q.items.filter((_, i) => i !== q.index)); q.items = [cur, ...rest]; q.index = 0; }
}
async function repeat(mode) {
  if (!q.items.length) return spotify.repeat(mode);
  q.repeat = mode || { off: 'context', context: 'track', track: 'off' }[q.repeat] || 'off';
}
async function skip(n) { if (q.items.length) return playIndex(Math.min(q.items.length - 1, q.index + Math.max(1, n))); return spotify.skip(n); }

// an ad got through: press YouTube's own skip button (it only shows when YouTube allows it)
async function skipAd() { if (onEmbed() && embed.canSkip) { ctl({ cmd: 'skipad' }); embed.canSkip = false; } }

// what the mini player shows (same shape as spotify.status())
async function status() {
  const it = current();
  if (it && it.source !== 'spotify') {
    const progress = Math.min(embed.duration || Infinity, embed.progress + (embed.playing ? Date.now() - embed.at : 0));
    return { state: 'ok', playing: embed.playing, title: it.title, artist: it.artist, art: it.art, progress, duration: embed.duration || it.duration || 0,
      volume: embed.volume, canVolume: true, device: NAMES[it.source], shuffle: q.shuffle, repeat: q.repeat, id: `${it.source}:${it.id}`, album: '', source: it.source, list: q.name, ad: Boolean(embed.ad), canSkip: Boolean(embed.canSkip) };
  }
  const st = await spotify.status().catch((e) => ({ state: 'error', error: e.message }));
  // Spotify isn't there (or says no): the player still works from the other places
  const from = others().map((s) => NAMES[s]);
  if (from.length && st.state !== 'ok' && (!usable('spotify') || st.state !== 'idle')) return { state: 'idle', volume: embed.volume, canVolume: true, source: others()[0], from };
  return q.items.length ? { ...st, shuffle: q.shuffle, repeat: q.repeat, source: 'spotify', list: q.name } : { ...st, source: 'spotify' };
}
async function queue() {
  if (!q.items.length) return spotify.queue();
  return q.items.slice(q.index + 1, q.index + 16).map((t) => ({ title: t.title, artist: `${t.artist}${via(t)}`, art: t.art, duration: t.duration || 0 }));
}
async function nowPlaying() {
  const it = current();
  if (it && it.source !== 'spotify') return { id: `${it.source}:${it.id}`, playing: embed.playing, title: it.title, artist: it.artist, artistId: null, art: it.art };
  return spotify.nowPlaying();
}
// the song on right now, as a playlist item
async function nowItem() {
  const it = current(); if (it) return it;
  const np = await spotify.nowPlaying().catch(() => null);
  if (!np) return null;
  return { source: 'spotify', id: np.id, uri: `spotify:track:${np.id}`, title: np.title, artist: np.artist, art: np.art, duration: 0 };
}

// state from the little screen (renderer): progress, play/pause, song ended
function onEmbedState(m) {
  if (!onEmbed()) return;
  if (m.type === 'state' && m.source === current().source) { embed.playing = m.playing; embed.progress = m.progress; embed.ad = Boolean(m.ad); embed.canSkip = Boolean(m.canSkip); embed.duration = m.duration || embed.duration; embed.at = Date.now(); }
  if (m.type === 'ended' || m.type === 'error') advance(1).catch(() => {});
}
// a Spotify song inside a mixed queue: when Spotify finishes it (or moves on by itself), play the next item
async function watch() {
  const it = current();
  if (!it || it.source !== 'spotify' || Date.now() - q.startedAt < 4000) return;
  const st = await spotify.status().catch(() => null);
  if (!st) return;
  const same = st.state === 'ok' && (st.id === it.id || st.id === it.uri);
  if (same && st.playing) q.seen = true;
  const over = q.seen && (!same || (!st.playing && st.progress === 0) || (!st.playing && st.duration && st.progress > st.duration - 2500));
  if (over) advance(1).catch(() => {});
}
setInterval(watch, 2500);

// ---------- turn the music down while you talk to Bob (else the mic hears the song and he never answers) ----------
const DUCK = 12;
const duckSt = { on: false, spotify: null, embed: null };
async function applyDuck() {
  if (!duckSt.on) return;
  if (onEmbed()) {
    if (duckSt.embed == null) duckSt.embed = embed.volume;
    ctl({ cmd: 'volume', value: Math.min(DUCK, duckSt.embed) });
  }
  if (spotify.connected()) {
    const st = await spotify.status().catch(() => null);
    if (st?.volume != null && st.volume > DUCK) { if (duckSt.spotify == null) duckSt.spotify = st.volume; await spotify.volume(DUCK).catch(() => {}); }
  }
}
async function duck(on) {
  if (on) { duckSt.on = true; return applyDuck(); }
  if (!duckSt.on) return;
  duckSt.on = false;
  if (duckSt.embed != null) { embed.volume = duckSt.embed; ctl({ cmd: 'volume', value: embed.volume }); }
  if (duckSt.spotify != null) await spotify.volume(duckSt.spotify).catch(() => {});
  duckSt.embed = null; duckSt.spotify = null;
}

// ---------- Bob's playlists (data/playlists.json), any mix of sources ----------
const readPl = () => { try { return JSON.parse(fs.readFileSync(PL_FILE, 'utf8')); } catch { return {}; } };
const writePl = (p) => fs.writeFileSync(PL_FILE, JSON.stringify(p, null, 2));
const norm = (s) => String(s || '').trim().toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/^(بلاي ?ليست|playlist|قايمة)\s+/i, '');
function findPl(p, name) {
  const n = norm(name); if (!n) return null;
  return Object.keys(p).find((k) => norm(k) === n) || Object.keys(p).find((k) => norm(k).includes(n) || n.includes(norm(k))) || null;
}
const playlists = {
  items() { return Object.values(readPl()).flatMap((p) => p.items || []); },
  list() { const p = readPl(); return Object.entries(p).map(([name, v]) => ({ name, count: v.items.length, sources: [...new Set(v.items.map((i) => i.source))] })); },
  create(name) {
    const p = readPl(); const have = findPl(p, name);
    if (have && norm(have) === norm(name)) return `البلاي ليست "${have}" موجودة أصلاً`;
    p[String(name).trim()] = { items: [], created: Date.now() }; writePl(p);
    return `عملت بلاي ليست "${String(name).trim()}" 📝 قولي ضيف فيها أغاني من أي مكان`;
  },
  async add(name, query, source) {
    const p = readPl(); let key = findPl(p, name);
    if (!key) { key = String(name).trim(); p[key] = { items: [], created: Date.now() }; }
    const it = query ? await find(query, source) : await nowItem();
    if (!it) throw new Error('مفيش أغنية شغالة دلوقتي أضيفها - قولي اسمها');
    const clean = { source: it.source, id: it.id, uri: it.uri, title: it.title, artist: it.artist, art: it.art, duration: it.duration || 0, url: it.url };
    if (p[key].items.some((x) => x.source === clean.source && x.id === clean.id)) return `"${clean.title}" موجودة في "${key}" أصلاً`;
    p[key].items.push(clean); writePl(p);
    return `ضفت ${label(clean)}${via(clean)} لـ"${key}" (${p[key].items.length} أغنية)`;
  },
  remove(name, query) {
    const p = readPl(); const key = findPl(p, name);
    if (!key) throw new Error(`مفيش بلاي ليست اسمها "${name}"`);
    const n = norm(query); const i = p[key].items.findIndex((x) => norm(x.title).includes(n) || norm(`${x.title} ${x.artist}`).includes(n));
    if (i < 0) throw new Error(`مش لاقي "${query}" في "${key}"`);
    const [gone] = p[key].items.splice(i, 1); writePl(p);
    return `شيلت ${gone.title} من "${key}"`;
  },
  delete(name) {
    const p = readPl(); const key = findPl(p, name);
    if (!key) throw new Error(`مفيش بلاي ليست اسمها "${name}"`);
    delete p[key]; writePl(p); return `مسحت البلاي ليست "${key}"`;
  },
  async play(name, shuffleIt) {
    const p = readPl(); const key = findPl(p, name);
    if (!key) throw new Error(`مفيش بلاي ليست اسمها "${name}"${Object.keys(p).length ? ` - عندك: ${Object.keys(p).join('، ')}` : ''}`);
    const items = p[key].items.filter((it) => it.source !== 'spotify' || spotify.connected());
    if (!items.length) throw new Error(`"${key}" فاضية - ضيف فيها أغاني الأول`);
    q.shuffle = Boolean(shuffleIt); q.repeat = 'context'; q.items = order(items); q.name = key;
    const it = await playIndex(0);
    const mix = [...new Set(items.map((i) => NAMES[i.source]))];
    return `بشغّل "${key}" (${items.length} أغنية${mix.length > 1 ? ` من ${mix.join(' و')}` : ''}): ${label(it)}`;
  },
};

module.exports = { sources, hold, clip, resume, duck, stop: async () => stopQueue(), init: (fn) => { send = fn; }, mediaUrl, search, play, mix, pause, toggle, next, previous, volume, shuffle, repeat, skip, skipAd, status, queue, nowPlaying, onEmbedState, playlists, NAMES };
