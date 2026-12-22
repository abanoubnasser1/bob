// Bob reads things out loud (the morning briefing): Gemini rewrites the bubble pages into a short
// spoken script in Egyptian Arabic, then a Gemini TTS model turns it into speech.
// Returns raw 24 kHz mono PCM16 as base64 (same format the live voice uses, so the renderer plays it
// with the same player and Bob's mouth moves with it).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { config, who, ownerName, you, me, DATA_DIR } = require('../config');
const article = require('./article');

// ---- speed-ups ----
// 1. lines Bob says again and again (water, plants, good morning...) are kept on disk after the first time:
//    the next time they play instantly and don't use any of the daily TTS quota.
const CACHE_DIR = path.join(DATA_DIR, 'voice-cache');
const CACHE_MAX = 150; // files (a short line is ~100-200 KB)
const voiceName = () => config.voice?.voiceName || 'Puck';
const cacheFile = (text) => path.join(CACHE_DIR, `${crypto.createHash('sha1').update(`${voiceName()}|${text}`).digest('hex')}.json`);
function cacheGet(text) {
  try {
    const f = cacheFile(text); const r = JSON.parse(fs.readFileSync(f, 'utf8'));
    const now = new Date(); fs.utimesSync(f, now, now); // most recently used = kept longest
    return r.pcm ? r : null;
  } catch { return null; }
}
function cachePut(text, r) {
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(cacheFile(text), JSON.stringify({ pcm: r.pcm, rate: r.rate }));
    const files = fs.readdirSync(CACHE_DIR).map((n) => path.join(CACHE_DIR, n)).map((f) => ({ f, t: fs.statSync(f).mtimeMs })).sort((a, b) => b.t - a.t);
    for (const x of files.slice(CACHE_MAX)) fs.unlinkSync(x.f);
  } catch (e) { console.warn('[tts] cache', e.message); }
}
// 2. a TTS model that ran out of its daily quota is skipped for a while instead of being tried (and waited on) every time
const resting = new Map(); // model -> until
const tired = (e) => /quota|exhausted|rate.?limit|429/i.test(e?.message || '');

const API = 'https://generativelanguage.googleapis.com/v1beta/models';
const key = () => config.gemini?.apiKey || process.env.GEMINI_API_KEY || '';
const TTS_MODELS = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts', 'gemini-2.5-flash-preview-tts'];

async function call(model, body, ms) {
  const r = await fetch(`${API}/${model}:generateContent`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key() },
    body: JSON.stringify(body), signal: AbortSignal.timeout(ms),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error?.message || `HTTP ${r.status}`);
  return j.candidates?.[0]?.content?.parts || [];
}

const clean = (s) => String(s || '').replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '').replace(/[•▲▼]/g, '').trim();

// the bubble pages -> plain text Gemini can read
// numbered = "[3] ..." in front of each page, so the script can say which page each piece is about
function pagesText(pages, numbered) {
  return (pages || []).map((p, i) => {
    const t = pageText(p);
    return t && numbered ? `[${i}] ${t}` : t;
  }).filter(Boolean).join('\n\n');
}
function pageText(p) {
  {
    if (p.kind === 'fixtures' && p.fixtures) {
      return `${clean(p.title)}:\n${p.fixtures.map((f) => `${f.home} ضد ${f.away}، ${f.day} الساعة ${f.time}${f.league ? ` (${f.league})` : ''}`).join('\n')}`;
    }
    if (p.rows) return `${clean(p.title)}:\n${p.rows.map((r) => [r.label, r.sub, r.value].filter(Boolean).map(clean).join(' - ')).join('\n')}${p.foot ? `\n${clean(p.foot)}` : ''}`;
    if (p.story) return `خبر - العنوان: ${clean(p.text)}
تفاصيل الخبر من المصدر: ${p.story}`;
    if (p.kind === 'hello') return '';
    return [clean(p.text), p.sub && p.kind !== 'news' && p.kind !== 'football' ? clean(p.sub) : ''].filter(Boolean).join(' - ');
  }
}

// news headlines -> the real story text (looked up in parallel, a few seconds)
const headline = (p) => clean(p.text).replace(p.kind === 'football' ? /^[^:]{1,40}:\s*/ : /^$/, '');
async function withStories(pages) {
  return Promise.all((pages || []).map(async (p) => {
    if (p.kind !== 'news' && p.kind !== 'football') return p;
    // 8 s at most: a story that isn't in by then is told from its headline (they keep loading into the cache)
    const st = await Promise.race([article.story(headline(p)).catch(() => null), new Promise((r) => setTimeout(() => r(null), 8000))]);
    return st ? { ...p, story: st.text } : p;
  }));
}

async function script(pages) {
  const full = await withStories(pages);
  const raw = pagesText(full, true);
  const name = ownerName();
  // the main model, then a second one when Gemini says it's busy
  for (const model of [...new Set([config.search?.answerModel || 'gemini-3.5-flash-lite', 'gemini-3.8-flash'])]) try {
    const parts = await call(model, {
      systemInstruction: { parts: [{ text: `${me('انت', 'انتي')} ${who.name}، ${me('مساعد لطيف بيحكي', 'مساعدة لطيفة بتحكي')} ل${you('صاحبك', 'صاحبتك')}${name ? ` ${name}` : ''} الملخص بصوتك (${you('كلمه بصيغة المذكر', 'كلمها بصيغة المؤنث')}، و${me('انت سلمت', 'انتي سلمتي')} ${you('عليه', 'عليها')} قبل كده، فابدأ على طول بجملة قصيرة زي "يلا بينا" من غير تحية). اكتب نص هيتقال بصوت عالي بالمصري العامي، طبيعي ودافي وخفيف، كأنكم بتتكلموا وانتو بتشربوا القهوة. اربط الحاجات ببعض بكلام بسيط (وكمان، وبالنسبة لـ...). في الأخبار: متقولش العنوان، قول اللي حصل فعلاً من "تفاصيل الخبر" في جملة أو اتنين بالكتير، وتجاهل أي تهويل أو عنوان مضلل (لو العنوان بيقول حاجة والتفاصيل بتقول غيرها، صدق التفاصيل). لو التفاصيل مش عن نفس الموضوع أو مفيش تفاصيل، قول الخبر باختصار ووضح إنه لسه عنوان. قول أهم الإيميلات بس من غير تفاصيل كتير. ممنوع إيموجي أو رموز أو عناوين أو نقط أو لينكات. الأرقام اكتبها بالكلام لو قصيرة، وكل الكلام بالحروف العربي بس (ولا حرف إنجليزي، حتى أسماء الشركات تتكتب بالعربي زي "أبل"). خليه أقل من ٢٢٠ كلمة.
كل صفحة قدامها رقمها بين [ ]. رجّع JSON بس: array of objects بالترتيب اللي هيتقال بيه، كل واحد {"page": رقم الصفحة اللي الكلام ده عنها, "say": "جملة أو اتنين عنها"}. كل صفحة ليها عنصر واحد بس (متقسمش الصفحة الواحدة على كذا عنصر)، والجملة الافتتاحية القصيرة والختام page = -1.` }] },
      contents: [{ role: 'user', parts: [{ text: raw }] }],
      generationConfig: { temperature: 0.7, responseMimeType: 'application/json' },
    }, 15000);
    const t = parts.map((p) => p.text || '').join('').trim();
    const arr = JSON.parse(t.match(/\[[\s\S]*\]/)?.[0] || 'null');
    if (Array.isArray(arr) && arr.length) {
      return arr.map((x) => ({ page: Number.isInteger(+x?.page) && full[+x.page] ? +x.page : -1, text: clean(String(x?.say ?? x?.text ?? x ?? '')) })).filter((x) => x.text);
    }
  } catch (e) { console.error('[tts] script', model, e.message); }
  // fallback: the pages themselves, one piece each
  return full.map((p, i) => ({ page: i, text: pageText(p).replace(/\n/g, '، ') })).filter((x) => x.text).slice(0, 12);
}

// some TTS models answer raw PCM, others a WAV file -> always hand back raw PCM16 + its sample rate
function toPcm(buf) {
  if (buf.length > 44 && buf.toString('ascii', 0, 4) === 'RIFF') {
    const rate = buf.readUInt32LE(24);
    for (let i = 12; i + 8 <= buf.length;) {
      const id = buf.toString('ascii', i, i + 4), size = buf.readUInt32LE(i + 4);
      if (id === 'data') return { pcm: buf.subarray(i + 8, Math.min(buf.length, i + 8 + size)).toString('base64'), rate };
      i += 8 + size + (size & 1);
    }
  }
  return { pcm: buf.toString('base64'), rate: 24000 };
}

async function synth(text) {
  if (!key()) throw new Error('no Gemini key');
  let last;
  const models = [...new Set([config.voice?.ttsModel, ...TTS_MODELS].filter(Boolean))];
  const awake = models.filter((m) => !(resting.get(m) > Date.now()));
  for (const model of awake.length ? awake : models) {
    try {
      const parts = await call(model, {
        // only the words to say: any instruction here gets read out loud too
        contents: [{ role: 'user', parts: [{ text }] }],
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voiceName() } } } },
      }, 90000);
      const audio = parts.find((p) => p.inlineData?.data);
      if (audio) return toPcm(Buffer.from(audio.inlineData.data, 'base64'));
      last = new Error('no audio');
    } catch (e) {
      last = e; console.error('[tts]', model, e.message);
      if (tired(e)) resting.set(model, Date.now() + 60 * 60e3);
    }
  }
  throw last || new Error('tts failed');
}

// text -> { pcm, rate }: from the disk cache when Bob said it before; the same line asked twice at once is made once
const pending = new Map();
async function speak(text, { cache = text.length <= 300 } = {}) {
  text = String(text || '').trim();
  const hit = cache && cacheGet(text);
  if (hit) return hit;
  if (pending.has(text)) return pending.get(text);
  const job = synth(text).then((r) => { if (cache) cachePut(text, r); return r; }).finally(() => pending.delete(text));
  pending.set(text, job);
  return job;
}

// make the voice for these lines ahead of time (one by one, quietly), so they're instant when they come up
async function warm(lines) {
  for (const t of lines.map((x) => String(x || '').trim()).filter(Boolean)) {
    if (cacheGet(t)) continue;
    try { await speak(t); } catch { return; } // out of quota or offline -> try again another day
    await new Promise((r) => setTimeout(r, 4000));
  }
}

// briefing pages -> { segments, pcm, rate } or { error }. segments = the script in short pieces, so the
// renderer can show the one being said above Bob (timed by length, the voice reads at a steady pace).
// 3. main starts this as soon as the morning briefing is ready, so when you press "read it to me" the
//    voice is usually already there (same pages -> same job, kept for the last couple of briefings)
// The voice is made in parts so Bob can start talking right away: part 0 is short (the opening + the first
// thing), the rest are a few pieces each, made one after the other while the earlier ones are playing.
const briefs = new Map();
function groups(segs) {
  const out = []; let i = 0;
  const first = Math.min(segs.length, segs[0]?.page === -1 ? 2 : 1);
  if (first) { out.push({ from: 0, to: first }); i = first; }
  while (i < segs.length) { const to = Math.min(segs.length, i + 3); out.push({ from: i, to }); i = to; }
  return out;
}
// briefing pages -> { key, segments, parts: [{from, to}], pcm, rate } (pcm/rate = part 0) or { error }
function briefing(pages) {
  const key = crypto.createHash('sha1').update(JSON.stringify(pages || [])).digest('hex');
  if (!briefs.has(key)) {
    const b = { audio: [] };
    b.job = (async () => {
      const segments = await script(pages || []);
      const parts = groups(segments);
      const say = (p) => speak(segments.slice(p.from, p.to).map((x) => x.text).join(' '), { cache: false });
      let prev = null; // one at a time (the TTS quota is per minute), each starts when the one before is done
      b.audio = parts.map((p) => (prev = (prev ? prev.catch(() => {}) : Promise.resolve()).then(() => say(p))));
      b.audio.forEach((x) => x.catch(() => {}));
      return { key, segments, parts, ...(await b.audio[0]) };
    })().catch((e) => { briefs.delete(key); return { error: e.message }; });
    briefs.set(key, b);
    while (briefs.size > 2) briefs.delete(briefs.keys().next().value);
  }
  return briefs.get(key).job;
}
// part i of a briefing already started -> { pcm, rate } or { error }
async function briefingPart(key, i) {
  const b = briefs.get(key);
  if (!b) return { error: 'gone' };
  await b.job;
  try { return await b.audio[i]; } catch (e) { return { error: e.message }; }
}

module.exports = { briefing, briefingPart, speak, warm, script, pagesText };
