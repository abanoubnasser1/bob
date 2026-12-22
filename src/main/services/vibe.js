// Works out the mood of the playing song so Bob can react to it:
// happy | sad | calm | romantic | energetic | religious  (null = unknown -> just chills with notes)
// Order: cached answer -> obvious keywords (title, artist, artist genres) -> Claude -> 'calm'.
const { store } = require('../config');
const brain = require('./brain');

const RULES = [
  ['religious', /ترنيم|ترانيم|تسبيح|تسبحة|تسبحه|ابتهال|انشود|أنشود|اناشيد|أناشيد|المسيح|يسوع|الرب |يا رب|العذراء|كنيس|قداس|مديح|hymn|worship|praise|gospel|christian|\bccm\b|hillsong|bethel music|elevation worship|maverick city|ماهر فايز|زياد شحاده|زياد شحادة|فريق التسبيح|better life|بيتر لايف|كورال/i],
  ['sad', /حزين|حزن|وجع|فراق|دموع|بكا|ببكي|جرح|سامحني|وحشتني|ندم|خذلان|sad|cry|tears|alone|lonely|broken|goodbye|miss you|lost/i],
  ['energetic', /مهرجان|مهرجانات|راب|تراب|rap|trap|hip ?hop|drill|rock|metal|phonk|edm|workout|gym|hype/i],
  ['happy', /فرح|فرايحي|عيد ميلاد|زفة|زفه|شعبي|رقص|happy|party|dance|celebrat|disco|wedding|birthday|summer/i],
  ['romantic', /حب|حبيب|بحبك|عشق|قلبي|غرام|love|romantic|baby|heart/i],
  ['calm', /lofi|lo-fi|chill|ambient|sleep|relax|piano|acoustic|instrumental|meditat|study|jazz|classical/i],
];

const keywordMood = (text) => RULES.find(([, re]) => re.test(text))?.[0] || null;

const inflight = new Map();
async function moodOf(track, getGenres) {
  if (!track?.id) return null;
  if (store.get('trackMoodsVer') !== 2) { store.set('trackMoods', {}); store.set('trackMoodsVer', 2); } // drop old "calm by default" guesses
  const cache = store.get('trackMoods') || {};
  if (cache[track.id]) return cache[track.id];
  if (inflight.has(track.id)) return inflight.get(track.id);
  const p = (async () => {
    const genres = await getGenres().catch(() => []);
    const text = `${track.title} ${track.artist} ${genres.join(' ')}`;
    // Hymns first and by keyword: it's the one mood that's easy to spot and important to get right.
    let mood = /religious/.test(keywordMood(text) || '') ? 'religious' : null;
    if (!mood) mood = await brain.songMood({ title: track.title, artist: track.artist, genres }).catch(() => null);
    if (!mood) mood = keywordMood(text) || 'default'; // unknown -> sits and nods along (not lying down)
    const c = store.get('trackMoods') || {};
    c[track.id] = mood;
    const keys = Object.keys(c);
    if (keys.length > 400) keys.slice(0, keys.length - 400).forEach((k) => delete c[k]);
    store.set('trackMoods', c);
    return mood;
  })().finally(() => inflight.delete(track.id));
  inflight.set(track.id, p);
  return p;
}

module.exports = { moodOf, keywordMood };
