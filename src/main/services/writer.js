// Short writing jobs on Gemini (the same free key as search / voice):
// - reply drafts for your important emails (in the style you pick)
// - the clipboard helper: translate / summarize / fix / reply to text you copied
const { config } = require('../config');
const memory = require('./memory');

const key = () => config.gemini?.apiKey || process.env.GEMINI_API_KEY || '';
const MODELS = () => [...new Set([config.search?.answerModel || 'gemini-3.5-flash-lite', 'gemini-3.8-flash'])];

async function gen(system, user, temperature = 0.5, extraParts = []) {
  if (!key()) throw new Error('محتاج مفتاح Gemini في config.json');
  let last;
  for (const model of MODELS()) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key() }, signal: AbortSignal.timeout(40000),
        body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [...extraParts, { text: user }] }], generationConfig: { temperature } }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error?.message || `HTTP ${r.status}`);
      const t = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
      if (t) return t;
      last = new Error('رد فاضي');
    } catch (e) { last = e; }
  }
  throw last;
}

const STYLES = {
  رسمي: 'رسمي ومحترم ومهني',
  ودي: 'ودّي ولطيف وطبيعي، زي ما بتكلم حد تعرفه',
  مختصر: 'مختصر جداً: سطرين أو تلاتة بالكتير، في الموضوع على طول',
};
// the body of a reply (no subject line), in the same language the email was written in
function reply(mail, style = 'ودي', points = '') {
  const name = config.owner.name || '';
  return gen(
    `انت بتكتب رد على إيميل بالنيابة عن ${name}. الأسلوب: ${STYLES[style] || STYLES['ودي']}.
اكتب بنفس لغة الإيميل الأصلي (لو إنجليزي رد إنجليزي، لو عربي رد عربي فصحى بسيطة). ابدأ بتحية مناسبة باسم الراسل، واختم بتوقيع باسم ${name}.
اكتب نص الرد بس: من غير Subject، من غير شرح، من غير علامات markdown. لو محتاج معلومة مش عندك (سعر، ميعاد...) حط مكانها [ ... ] عشان يكملها بنفسه. متوعدش بحاجة محدش طلبها.${memory.prompt()}`,
    `الإيميل من: ${mail.from} <${mail.fromAddr}>\nالموضوع: ${mail.subject}\n\n${mail.text || mail.summary || ''}${points ? `\n\n---\nعايز الرد يقول: ${points}` : ''}`,
    0.6,
  );
}

const CLIP = {
  translate: ['ترجم', (t) => [`ترجم النص ده. لو هو عربي ترجمه لإنجليزي طبيعي، ولو بأي لغة تانية ترجمه لعربي مصري بسيط مفهوم. اكتب الترجمة بس من غير أي كلام زيادة.`, t]],
  summarize: ['لخّص', (t) => [`لخّص النص ده بالمصري العامي في ٢-٤ نقط قصيرة (كل نقطة سطر يبدأ بـ "• "). اكتب الملخص بس.`, t]],
  fix: ['صحّح', (t) => [`صحّح الأخطاء الإملائية والنحوية واللغوية في النص ده وخليه أوضح، بنفس لغته ونفس أسلوبه ونفس معناه. اكتب النص المصحح بس من غير شرح.`, t]],
  reply: ['اكتب رد', (t) => [`ده كلام اتبعت لـ ${config.owner.name || 'صاحبك'} (رسالة أو إيميل أو كومنت). اكتب رد مناسب قصير بنفس لغة الرسالة وبأسلوب ودي ومحترم، يتبعت على طول. اكتب الرد بس.${memory.prompt()}`, t]],
};
async function clip(action, text) {
  const c = CLIP[action];
  if (!c) throw new Error('مش فاهم الطلب');
  const [system, user] = c[1](String(text).slice(0, 8000));
  return gen(system, user, action === 'reply' ? 0.7 : 0.3);
}

// ---- dictation: what you said -> text (same language) or translated ----
// wav = base64 16 kHz mono WAV from the renderer's recorder
function transcribe(wav, mode = 'type') {
  const d = config.dictation || {};
  const target = d.translateTo && d.translateTo !== 'auto' ? d.translateTo : null;
  const system = mode === 'translate'
    ? `انت مترجم فوري. اسمع الكلام و${target ? `ترجمه لـ ${target}` : 'لو هو عربي ترجمه لإنجليزي، ولو بأي لغة تانية ترجمه لعربي'} بشكل طبيعي وسليم كأنه مكتوب من الأول باللغة دي، مش ترجمة حرفية. اكتب الترجمة بس، من غير أي شرح أو علامات تنصيص.`
    : 'انت بتكتب اللي بيتقال بالظبط بنفس لغته (اللي اتقال بالمصري يتكتب بالحروف العربي زي ما اتقال، والإنجليزي بالإنجليزي، والكلمات الإنجليزي وسط الكلام العربي تتكتب بالإنجليزي). حط علامات الترقيم المناسبة وشيل "إممم" و"آآه" والتكرار اللي من غير قصد. اكتب النص بس، من غير أي شرح. لو مفيش كلام واضح اكتب كلمة واحدة: EMPTY';
  return gen(system, mode === 'translate' ? 'ترجم الكلام ده:' : 'اكتب الكلام ده:', 0.1, [{ inline_data: { mime_type: 'audio/wav', data: wav } }])
    .then((t) => (/^EMPTY.?$/i.test(t.trim()) ? '' : t.trim()));
}

// ---- prompt enhancer: your prompt for an AI -> shorter (fewer tokens) and clearer ----
const PROMPT_SYS = `You rewrite prompts that a user is about to send to an AI model (ChatGPT, Claude, Gemini, image models...). Goal: the SAME request, using fewer tokens and getting a better result.
Rules:
- Keep every real requirement, fact, constraint, name, number, code, file path and quoted text exactly. Never invent requirements or add things the user didn't ask for.
- Remove filler: greetings, politeness, apologies, "can you please", repetition, rambling, and vague words.
- Make it clear: start with the task (imperative), then needed context, then constraints, then the wanted output format/length — only the parts that apply. Use short lines or "- " bullets when there are several requirements; plain sentence when it's simple.
- Write the prompt in English (cheaper in tokens), BUT keep the answer language: if the original prompt is written in Arabic (and doesn't ask for another language), end with "Answer in Egyptian Arabic."; if it asks for a specific language, say it Keep Arabic text that must stay Arabic (names, quotes, content to edit) as is.
- If the prompt is already tight, return it nearly unchanged.
Output ONLY the rewritten prompt — no preface, no quotes, no explanation.`;
async function count(text) {
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODELS()[0]}:countTokens`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key() }, signal: AbortSignal.timeout(10000),
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text }] }] }),
    });
    const j = await r.json(); return j.totalTokens ?? null;
  } catch { return null; }
}
async function enhancePrompt(text) {
  const src = String(text).slice(0, 12000);
  const out = await gen(PROMPT_SYS, src, 0.2);
  const [a, b] = await Promise.all([count(src), count(out)]);
  return { text: out, before: a, after: b };
}

module.exports = { transcribe, enhancePrompt, reply, clip, gen, STYLES, CLIP_LABELS: Object.fromEntries(Object.entries(CLIP).map(([k, v]) => [k, v[0]])) };
