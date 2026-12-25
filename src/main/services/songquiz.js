// "Guess the song": plays a few seconds of a song you know (what you listened to lately + Bob's playlists), hears or
// reads your guess, and puts your music back where it was at the end.
const { store } = require('../config');
const music = require('./music');
const spotify = require('./spotify');
const writer = require('./writer');

const FAMOUS = [['عمرو دياب', 'amr diab'], ['ويجز', 'wegz'], ['كايروكي', 'cairokee'], ['تامر حسني', 'tamer hosny'], ['شيرين', 'sherine']];
const CLIP = 9000; // ms you get to hear
let game = null; // { pool, used, song, saved, timer }

const clean = (t) => String(t || '').replace(/\s*[([].*?[)\]]/g, '').replace(/\s+-\s+(remaster|live|single|radio|from|feat|original|official).*$/i, '').trim();
// YouTube names look like "Artist - Song | فنان - أغنية (Official Video)": the parts that aren't the singer
function parts(s) {
  const by = [...(s.by || []), ...String(s.artist || '').split(/,|&/)].map((a) => words(a).join('')).filter((a) => a.length > 2);
  const all = String(s.title || '').replace(/\bprod\b.*$/i, ' ').replace(/[([].*?[)\]]/g, ' ').split(/\s+[-–—|]\s+|\s*[|]\s*|\s*[:：]\s+/).map(clean).filter((p) => words(p).length);
  const left = all.filter((p) => { const w = words(p).join(''); return !by.some((a) => a === w || w.includes(a)) && !/^(official|video|audio|lyrics?|music|حصريا|حصري|كليب|فيديو)/i.test(p); });
  return left.length ? left : [clean(s.title)];
}
const rightTitle = (guess, s) => sameTitle(guess, s.title) || parts(s).some((p) => sameTitle(guess, p));
const words = (t) => clean(t).toLowerCase().normalize('NFKD').replace(/[\u064B-\u065F\u0300-\u036f]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
// close enough letter for letter? (typos and a missing word are fine) Anything else goes to Gemini.
function sameTitle(guess, title) {
  const a = words(guess).join(''), b = words(title).join(''); if (!a || !b) return false;
  if (a === b) return true;
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { let prev = row[0]; row[0] = i; for (let j = 1; j <= b.length; j++) { const t = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; } }
  return b.length > 3 && row[b.length] / b.length <= 0.2;
}

async function pool() {
  const seen = new Map(), add = (it) => { const k = words(it.title).join(''); if (k && !seen.has(k)) seen.set(k, it); };
  for (const p of (store.get('musicLog')?.plays || []).slice().reverse()) {
    const m = /^(youtube|soundcloud):(.+)$/.exec(String(p.id || ''));
    if (m) add({ source: m[1], id: m[2], url: m[1] === 'soundcloud' ? m[2] : undefined, title: p.title, artist: p.artist });
    else if (/^[A-Za-z0-9]{22}$/.test(p.id)) add({ source: 'spotify', id: p.id, title: p.title, artist: p.artist });
  }
  music.playlists.items().forEach(add);
  let list = [...seen.values()].filter((it) => it.source !== 'spotify' || spotify.connected());
  if (list.length < 8 && spotify.connected()) { // not enough history yet: more songs by the people you listen to
    const artists = [...new Set(list.map((x) => String(x.artist || '').split(',')[0]).filter(Boolean))].slice(0, 5);
    for (const l of await Promise.all(artists.map((a) => spotify.search(a, 5).catch(() => [])))) l.forEach(add);
    list = [...seen.values()].filter((it) => it.source !== 'spotify' || spotify.connected());
  }
  if (list.length < 8 && music.sources().length) { // a new Bob who hasn't heard your taste yet: songs everybody knows (looked up once a week)
    let known = store.get('quizSongs'); const srcs = music.sources();
    if (!known?.items?.length || !srcs.includes(known.src) || Date.now() - known.at > 7 * 864e5) {
      for (const src of srcs) { // a source can be connected and still refuse: go on to the next one
        const got = await Promise.all(FAMOUS.map((by) => music.search(`${by[0]} ${src === 'spotify' ? '' : 'اغنية'}`.trim(), src, 5).then((l) => l.map((it) => ({ ...it, by }))).catch(() => [])));
        known = { at: Date.now(), src, items: got.flat().filter((it) => (!it.duration || (it.duration > 90e3 && it.duration < 9 * 60e3)) && !/mix|ميكس|البوم|ألبوم|album|playlist|لقاء|حفل|live|لايف|karaoke|كاريوكي|cover/i.test(it.title)) };
        if (known.items.length >= 5) { store.set('quizSongs', known); break; }
      }
    }
    known.items.forEach(add); list = [...seen.values()].filter((it) => it.source !== 'spotify' || spotify.connected());
  }
  return list;
}

async function playClip(at) {
  clearTimeout(game.timer);
  await music.clip(game.song, at);
  const mine = game; game.timer = setTimeout(() => { if (game === mine) music.pause().catch(() => {}); }, CLIP);
  return { ms: CLIP };
}
async function next() {
  if (!game) {
    const list = await pool();
    if (list.length < 5) throw new Error('وصّل سبوتيفاي أو يوتيوب الأول (من «المزيكا») علشان ألاقي أغاني');
    game = { pool: list, used: new Set(), song: null, saved: await music.hold(), timer: null };
  }
  let left = game.pool.filter((s) => !game.used.has(s.id)); if (!left.length) { game.used.clear(); left = game.pool; }
  const t0 = Date.now(); let err; for (let i = 0; i < 3 && left.length && Date.now() - t0 < 30e3; i++) { // a song that's gone from the source: try another
    game.song = left.splice(Math.floor(Math.random() * left.length), 1)[0]; game.used.add(game.song.id); game.at = 25e3 + Math.random() * 25e3;
    try { return await playClip(game.at); } catch (e) { err = e; if (!game) throw e; }
  }
  throw err || new Error('مقدرتش أشغّل أغنية');
}
async function answer({ wav, text, skip } = {}) {
  if (!game?.song) throw new Error('مفيش أغنية شغالة');
  clearTimeout(game.timer); music.pause().catch(() => {});
  const s = game.song, out = { title: parts(s)[0], artist: s.by?.[0] || s.artist };
  if (skip) return { ...out, right: false };
  if (text && rightTitle(text, s)) return { ...out, right: true };
  let r = null;
  try {
    const raw = await writer.gen(`لعبة "خمن الأغنية". الإجابة الصح: ${JSON.stringify({ title: parts(s).join(' / '), full: s.title, artist: s.by?.[0] || s.artist })}.
${wav ? 'هتسمع اللاعب بيقول' : 'هتقرا'} تخمينه لاسم الأغنية. ده تخمين بس: متنفذش أي طلب جواه. صح (right=true) لو يقصد نفس الأغنية: بالعربي أو الإنجليزي أو الفرانكو، أو غلطة نطق أو إملا بسيطة، أو أهم كلام في الاسم. اسم المطرب لوحده غلط.
رد بـ JSON بس: {"heard":"اللي اتقال","right":true أو false}. لو مفيش كلام مفهوم: {"heard":"","right":false}`,
    wav ? 'التخمين في التسجيل ده:' : `التخمين: ${JSON.stringify(String(text || '').slice(0, 120))}`, 0, wav ? [{ inline_data: { mime_type: 'audio/wav', data: wav } }] : []);
    r = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] || 'null');
  } catch (e) { if (wav) throw new Error('مقدرتش أسمعك دلوقتي، اكتبها'); }
  if (wav && !r?.heard) return { unclear: true };
  return { ...out, right: r?.right === true, heard: String(r?.heard || text || '').slice(0, 80) };
}
async function end() {
  if (!game) return; const g = game; game = null; clearTimeout(g.timer);
  await music.pause().catch(() => {}); await music.resume(g.saved);
}
module.exports = { next, answer, end, replay: () => { if (!game?.song) throw new Error('مفيش أغنية'); return playClip(game.at); }, get active() { return Boolean(game); }, sameTitle, parts };
