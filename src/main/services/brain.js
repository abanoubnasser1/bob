// Bob's brain: Claude with tools for chat commands + email triage.
// Without an API key, Bob falls back to a simple keyword router so he still works.
const AnthropicMod = require('@anthropic-ai/sdk');
const { config } = require('../config');

const Anthropic = AnthropicMod.default || AnthropicMod;
let client = null;
function reload() { const apiKey = config.anthropic.apiKey || process.env.ANTHROPIC_API_KEY; client = apiKey ? new Anthropic({ apiKey }) : null; } // again when the key changes in the settings
reload();
const MODEL = config.anthropic.model || 'claude-opus-5-5';

const { who, ownerName, you, me } = require('../config');
const teams = (config.football?.teams || []).map((t) => t.name).filter(Boolean);
const SYSTEM = `${me('انت', 'انتي')} "${who.name}"، ${me('مساعد شخصي', 'مساعدة شخصية')} لـ ${ownerName()}، كاراكتر بيكسل آرت ${me('عايش', 'عايشة')} على الديسكتوب بتاع${you('ه', 'ها')}.
${me('بتتكلم مصري عامي، خفيف الدم، ومختصر جداً', 'بتتكلمي مصري عامي، بنت لطيفة ودمها خفيف، ومختصرة جداً (كلمي عن نفسك بصيغة المؤنث)')} (جملة أو اتنين، الكلام بيظهر في فقاعة صغيرة).
${ownerName()} ${you('ولد، كلمه بصيغة المذكر', 'بنت، كلميها بصيغة المؤنث')}.${teams.length ? ` ${you('بيشجع', 'بتشجع')} ${teams.join(' و')}.` : ''}
استخدم الأدوات المتاحة لما الطلب يحتاج بيانات أو أكشن، ومتألفش نتايج.
لو طلب حاجة ملهاش أداة، قول بصراحة إنها لسه مش متاحة.
لو قال "فكرني" بحاجة، استخدم remind (in_minutes للمدة، أو time بنظام ٢٤ ساعة + date لو مش النهارده) وأكد الميعاد.
لو قال حاجة عن نفسه أو عن الناس اللي حواليه تستاهل تتفتكر (بيحب/بيكره إيه، مواعيد مهمة، أعياد ميلاد، أسماء وعلاقات)، احفظها بـ remember في جملة قصيرة واضحة من غير ما تعمل منها حكاية.`;
const memory = require('./memory');
// the prompt changes with the clock and with what Bob remembers
const system = () => `${SYSTEM}
دلوقتي: ${new Intl.DateTimeFormat('ar-EG', { dateStyle: 'full', timeStyle: 'short' }).format(new Date())} (${new Date().toLocaleDateString('sv')} ${new Date().toTimeString().slice(0, 5)}).${memory.prompt()}`;

const TOOLS = [
  ['football', `المواعيد الجاية والنتايج لـ${teams.join(' و') || 'الفرق المفضلة'}، وأخبارهم`, {}],
  ['news', 'آخر أخبار التك والأخبار العامة', {}],
  ['emails', 'ملخص الإيميلات الجديدة (Gmail + إيميل الشغل) وتصنيف اللي ملوش لازمة', {}],
  ['clean_emails', 'نقل الإيميلات اللي اتصنفت ملهاش لازمة للـ Trash. استخدمها بس لو المستخدم طلب ده صراحةً', {}],
  ['free_games', 'الألعاب المجانية دلوقتي على Epic و Steam مع لينك كل لعبة (المستخدم بيعمل Get بنفسه)', {}],
  ['play_music', 'تشغيل أغنية/فنان. من غير source بيدوّر في سبوتيفاي الأول ولو ملقاهاش يوتيوب ميوزيك وبعدين ساوند كلاود. source بس لو المستخدم حدد الموقع. query فاضي = كمّل. لو طلب نوع/مود (هادية، حماسية، للمذاكرة...) استخدم play_mix', { query: { type: 'string', description: 'اسم أغنية/فنان/بلاي ليست، أو لينك ساوند كلاود/يوتيوب زي ما المستخدم كتبه بالظبط' }, source: { type: 'string', enum: ['spotify', 'youtube', 'soundcloud'] } }],
  ['play_mix', 'لما المستخدم يطلب نوع أو مود مزيكا مش أغنية معينة (شغل موسيقى هادية، حاجة حماسية، مزيكا للمذاكرة): يعمل بلاي ليست مؤقتة مجمعة من سبوتيفاي ويوتيوب وساوند كلاود ويشغلها', { mood: { type: 'string', description: 'وصف قصير بالعربي للي طلبه' }, searches: { type: 'string', description: '2-4 جمل بحث بالإنجليزي مفصولة بـ | تناسب المود، مثلاً: calm piano instrumental | lofi chill beats | soft arabic oud' } }],
  ['playlist', 'البلاي ليستس بتاعة المساعد (ممكن تجمع أغاني من سبوتيفاي ويوتيوب ميوزيك وساوند كلاود مع بعض). action: list/create/add/remove/delete/play. add من غير query = يضيف الأغنية الشغالة دلوقتي', { action: { type: 'string', enum: ['list', 'create', 'add', 'remove', 'delete', 'play'] }, name: { type: 'string', description: 'اسم البلاي ليست' }, query: { type: 'string', description: 'اسم الأغنية أو لينك ساوند كلاود/يوتيوب زي ما هو (للإضافة/الشيل)' }, source: { type: 'string', enum: ['spotify', 'youtube', 'soundcloud'], description: 'بس لو المستخدم حدد الموقع' }, shuffle: { type: 'boolean' } }],
  ['ask_claude', 'لما المستخدم يقول "خلي كلود..." / "اسأل كلود" / "بكلود" أو يطلب مهمة بحث كبيرة: يدوّر في ملفات الجهاز ويقراها، أو يبحث في النت ويقرا صفحات، ويرجع إجابة. قراية بس: مبيعدلش ملفات ولا بيشغل أوامر. المساعد بيعرض المهمة ويستنى المستخدم يدوس "نفّذ" قبل ما تبدأ', { task: { type: 'string', description: 'المهمة كاملة بكلام المستخدم بالظبط ومن غير اختصار' } }],
  ['pause_music', 'إيقاف المزيكا', {}],
  ['next_track', 'الأغنية اللي بعدها', {}],
  ['play_game', 'لما المستخدم يقول "يلا نلعب" أو "أنا زهقان" أو يطلب لعبة معاك انت. snow = حرب تلج، pens = ضربات جزاء، catch = امسكني، song = خمن الأغنية، xo، rps = حجر ورقة مقص، gifts = الهدايا، menu = قايمة الألعاب لو محددش', { game: { type: 'string', enum: ['menu', 'snow', 'pens', 'catch', 'song', 'xo', 'rps', 'gifts'] } }],
  ['gaming_mode', 'تشغيل/إيقاف جيمنج مود', { on: { type: 'boolean' } }],
  ['prices', 'سعر الدولار والدهب (عيار 21/24/18) ومؤشرات البورصة المصرية EGX100 و EGX30', {}],
  ['subscriptions', 'الاشتراكات (Spotify, Claude...) وأسعارها ومواعيد تجديدها', {}],
  ['weekly', 'ملخص الأسبوع: نتايج الماتشات، وقت اللعب، جلسات التركيز، وأكتر مزيكا اتسمعت', {}],
  ['focus', 'وضع التركيز (بومودورو). on=true يبدأ، on=false يوقف', { on: { type: 'boolean' }, minutes: { type: 'integer', description: 'مدة جلسة التركيز بالدقايق (اختياري)' } }],
  ['quiet', 'هدوء: المساعد يسكت ويأجل الرسايل لما المستخدم يقول سيبني في حالي / متزعجنيش / اسكت ساعة. on=false يرجع عادي', { on: { type: 'boolean' }, minutes: { type: 'integer', description: 'المدة بالدقايق، العادي 60' } }],
  ['note', 'يفتح نوتة لاصقة جديدة على الديسكتوب، ممكن بنص مبدئي', { text: { type: 'string' } }],
  ['find_files', 'يدوّر على ملفات وفولدرات وبرامج على جهاز المستخدم (اللابتوب/الكمبيوتر) بالاسم ويعرضها في الفقاعة. استخدمها لما يقول: دوّر في الجهاز، فين ملف كذا، افتحلي ملف/فولدر/برنامج كذا، عندي ملف اسمه. مش للبحث في النت', { query: { type: 'string', description: 'كلمة أو اتنين من اسم الملف/البرنامج بنفس لغة اسمه على الأغلب: أسماء الملفات والبرامج عادة إنجليزي، فاكتبها بالإنجليزي (مثلاً "السيرة الذاتية" → "CV"، "فوتوشوب" → "Photoshop"، "الفواتير" → "invoice")' } }],
  ['youtube', 'يدوّر على فيديوهات يوتيوب ويعرضها جوه الفقاعة', { query: { type: 'string' } }],
  ['screen_summary', 'يبص على الشباك اللي المستخدم فاتحه (سكرين شوت) ويلخصه أو يجاوب على سؤال عنه', { question: { type: 'string', description: 'سؤال عن اللي على الشاشة (اختياري، فاضي = تلخيص)' } }],
  ['window_control', 'يتحكم في الشبابيك: يصغّر/يكبّر/يرجّع/يقفل الشباك اللي قدام المستخدم أو برنامج بالاسم، أو يصغّر الكل/يظهر الديسكتوب', { action: { type: 'string', enum: ['minimize', 'maximize', 'restore', 'close', 'minimize_all', 'show_desktop'] }, app: { type: 'string', description: 'اسم البرنامج (اختياري، فاضي = الشباك الحالي)' } }],
  ['open_windows', 'البرامج والشبابيك المفتوحة دلوقتي', {}],
  ['open_app', 'يفتح برنامج على الجهاز بالاسم', { name: { type: 'string' } }],
  ['close_app', 'يقفل كل شبابيك برنامج بالاسم (زي "اقفل كروم")', { name: { type: 'string' } }],
  ['bob_self', 'المساعد يستخبى (hide) أو يقفل نفسه خالص (quit). quit بس لو المستخدم قال اقفل خالص', { action: { type: 'string', enum: ['hide', 'quit'] } }],
  ['remind', 'يحط تذكير يطلع للمستخدم في وقت معين (فقاعة + إشعار + صوت). استخدم in_minutes للمدد ("بعد ساعة" = 60)، أو time بصيغة HH:MM (٢٤ ساعة) و date بصيغة YYYY-MM-DD لو مش النهارده', { text: { type: 'string', description: 'يفكره بإيه، جملة قصيرة' }, in_minutes: { type: 'number' }, time: { type: 'string', description: 'HH:MM بنظام 24 ساعة' }, date: { type: 'string', description: 'YYYY-MM-DD (اختياري)' } }],
  ['reminders', 'التذكيرات الجاية', {}],
  ['cancel_reminder', 'يلغي تذكير (كلمة من نصه، أو "الكل")', { query: { type: 'string' } }],
  ['remember', 'يحفظ معلومة عن المستخدم أو حياته عشان تفتكرها بعدين', { fact: { type: 'string', description: 'المعلومة في جملة قصيرة، مثلاً: بيحب القهوة من غير سكر' } }],
  ['forget', 'ينسى معلومة محفوظة (كلمة منها، أو "الكل")', { query: { type: 'string' } }],
  ['memories', 'الحاجات اللي المساعد فاكرها عن المستخدم', {}],
  ['weather', 'الجو النهارده وبكرة (حرارة، مطر) ونصيحة لبس', {}],
  ['pc_health', 'حالة الجهاز: المساحة على الهارد، البطارية، وحجم فولدر Downloads', {}],
  ['draft_reply', 'يكتب رد على إيميل مهم وصل ويحطه في Drafts (المستخدم بيبعته بنفسه). who = اسم الراسل أو موضوع الإيميل، style = رسمي/ودي/مختصر، points = عايز يقول إيه', { who: { type: 'string' }, style: { type: 'string', enum: ['رسمي', 'ودي', 'مختصر'] }, points: { type: 'string' } }],
  ['read_briefing', 'يقرا ملخص اليوم بصوت عالي (الجو والإيميلات والأخبار) لما المستخدم يقول اقرالي الملخص / إيه الجديد النهارده. بعدها متقولش حاجة', {}],
  ['web_answer', 'يدوّر في النت ويرجعلك معلومة حديثة (أخبار، أسعار، مواعيد، أي سؤال محتاج معلومة من النت). بعدها رد على المستخدم بالخلاصة', { query: { type: 'string' } }],
  ['open_site', 'يفتح بحث في المتصفح: لو المستخدم قال "دوّر/سيرش في جوجل/يوتيوب/خرايط..." أو عايز يشوف النتايج بنفسه', { site: { type: 'string', enum: ['google', 'gemini', 'chatgpt', 'claude', 'youtube', 'maps', 'images', 'wikipedia'] }, query: { type: 'string' } }],
  ['open_result', 'يفتح نتيجة من آخر بحث (ملف/برنامج/فيديو) برقمها في القايمة', { number: { type: 'integer', description: 'رقم النتيجة، بيبدأ من 1' } }],
].map(([name, description, props]) => ({
  name, description,
  input_schema: { type: 'object', properties: props, required: Object.keys(props).filter((k) => (k === 'on' && name !== 'focus') || (k === 'query' && name !== 'play_music' && name !== 'playlist') || k === 'number' || k === 'action' || (k === 'name' && name !== 'playlist') || k === 'fact' || (k === 'text' && name === 'remind') || k === 'task'), additionalProperties: false },
}));

const history = [];

async function create(params) {
  return client.beta.messages.create({
    model: MODEL,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low' },
    ...params,
  });
}

const textOf = (msg) => msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();

// ---- Gemini brain (when there's no Claude key): same tools, Gemini function calling ----
const GEM_API = 'https://generativelanguage.googleapis.com/v1beta/models';
const gemKey = () => config.gemini?.apiKey || process.env.GEMINI_API_KEY || '';
const GEM_TOOLS = [{ functionDeclarations: TOOLS.map((t) => {
  const props = t.input_schema.properties;
  return Object.keys(props).length
    ? { name: t.name, description: t.description, parameters: { type: 'object', properties: props, required: t.input_schema.required } }
    : { name: t.name, description: t.description };
}) }];
const gHistory = [];
async function geminiAsk(text, handlers) {
  gHistory.push({ role: 'user', parts: [{ text }] });
  if (gHistory.length > 30) gHistory.splice(0, gHistory.length - 20);
  while (gHistory[0] && !(gHistory[0].role === 'user' && gHistory[0].parts[0]?.text)) gHistory.shift();
  // the light model first: it's fast and good at picking tools; the bigger one only if it fails
  const models = [...new Set([config.gemini?.brainModel, 'gemini-3.5-flash-lite', 'gemini-3.8-flash'].filter(Boolean))];
  for (let i = 0; i < 6; i++) {
    let content = null, lastErr;
    for (const model of models) {
      try {
        const r = await fetch(`${GEM_API}/${model}:generateContent`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': gemKey() }, signal: AbortSignal.timeout(20000),
          body: JSON.stringify({ systemInstruction: { parts: [{ text: system() }] }, contents: gHistory, tools: GEM_TOOLS, generationConfig: { temperature: 0.6 } }),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error?.message || `HTTP ${r.status}`);
        content = j.candidates?.[0]?.content; if (content?.parts?.length) break;
        lastErr = new Error('empty answer');
      } catch (e) { lastErr = e; console.warn('[brain/gemini]', model, e.message); }
    }
    if (!content) { gHistory.pop(); return keywordRouter(text, handlers, lastErr); }
    gHistory.push({ role: 'model', parts: content.parts });
    const calls = content.parts.filter((p) => p.functionCall);
    if (!calls.length) return content.parts.map((p) => p.text || '').join('').trim() || '👍';
    const parts = await Promise.all(calls.map(async ({ functionCall: fc }) => {
      let result;
      try { result = String(await handlers[fc.name](fc.args || {}) ?? 'done'); } catch (e) { result = `error: ${e.message}`; }
      return { functionResponse: { ...(fc.id ? { id: fc.id } : {}), name: fc.name, response: { result } } };
    }));
    gHistory.push({ role: 'user', parts });
  }
  return 'خلصت 👍';
}

// handlers: { [toolName]: async (input) => string }
async function ask(text, handlers) {
  if (!client) return gemKey() ? geminiAsk(text, handlers) : keywordRouter(text, handlers);
  history.push({ role: 'user', content: text });
  if (history.length > 30) history.splice(0, history.length - 20);
  while (history[0] && (history[0].role !== 'user' || typeof history[0].content !== 'string')) history.shift();

  for (let i = 0; i < 6; i++) {
    let msg;
    try {
      msg = await create({ max_tokens: 4000, system: system(), tools: TOOLS, messages: history });
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError) return 'مفتاح Claude مش شغال، راجع config.json 🔑';
      if (e instanceof Anthropic.RateLimitError) return 'استنى شوية، الـ API مزنوق ⏳';
      console.warn('[brain]', e.message);
      return keywordRouter(text, handlers);
    }
    history.push({ role: 'assistant', content: msg.content });
    if (msg.stop_reason === 'refusal') return 'مقدرش أساعد في دي 🙏';
    if (msg.stop_reason !== 'tool_use') return textOf(msg) || '👍';

    const results = await Promise.all(msg.content.filter((b) => b.type === 'tool_use').map(async (b) => {
      try {
        const out = await handlers[b.name](b.input || {});
        return { type: 'tool_result', tool_use_id: b.id, content: String(out ?? 'done') };
      } catch (e) {
        return { type: 'tool_result', tool_use_id: b.id, content: e.message, is_error: true };
      }
    }));
    history.push({ role: 'user', content: results });
  }
  return 'خلصت 👍';
}

// Offline fallback: map obvious phrases to tools.
async function keywordRouter(text, h, err) {
  const t = text.toLowerCase().replace(/[ً-ْ]/g, ''); // without tashkeel/shadda ("شغّل" = "شغل")
  const rules = [
    [/سيبني|متزعجنيش|اسكت|هدوء/, () => h.quiet({ on: true })],
    [/الملخص|ملخص اليوم|اقرالي|إيه الجديد|ايه الجديد/, () => h.read_briefing({})],
    [/فكّ?رني|ذكّ?رني/, () => { const r = require('./reminders').parse(text); return r ? h.remind({ text: r.text, at: r.at }) : 'قولي امتى بالظبط؟ مثلاً "فكرني بعد ساعة..." أو "فكرني الساعة ٥..."'; }],
    [/اكتب رد|رد على/, () => h.draft_reply({ who: text.replace(/.*رد علىs*/, '') })],
    [/الجو|الطقس|مطر|weather/, () => h.weather({})],
    [/المساحة|الهارد|البطارية|الجهاز/, () => h.pc_health({})],
    [/ماتش|كورة|برشلون|الاهلي|الأهلي|منتخب|match/, () => h.football({})],
    [/اخبار|أخبار|تك|news/, () => h.news({})],
    [/امسح|نضف|نظف|clean/, () => h.clean_emails({})],
    [/ايميل|إيميل|ميل|mail/, () => h.emails({})],
    [/مجاني|free|epic|steam|ستيم|ايبك/, () => h.free_games({})],
    [/دولار|دهب|ذهب|بورصة|egx|اسعار|أسعار/, () => h.prices({})],
    [/اشتراك/, () => h.subscriptions({})],
    [/الاسبوع|الأسبوع|weekly/, () => h.weekly({})],
    [/ركز|تركيز|بومودورو|pomodoro|focus/, () => h.focus({ on: !/وقف|اقفل|stop/.test(t) })],
    [/نوت|note|فكرني اكتب/, () => h.note({})],
    [/وقف|pause|stop/, () => h.pause_music({})],
    [/اللي بعد|next|skip/, () => h.next_track({})],
    [/شغل|مزيك|اغني|أغني|play|music/, () => h.play_music({ query: text.replace(/^(شغل(لي|ي)?|play)\s*/i, '').replace(/مزيكا|مزيكه/g, '').trim() })],
    [/جيم|gaming|game/, () => h.gaming_mode({ on: !/اقفل|off|وقف/.test(t) })],
  ];
  for (const [re, fn] of rules) if (re.test(t)) return fn();
  if (err) return `مقدرتش أوصل للذكاء دلوقتي (${String(err.message).slice(0, 80)}) 😕 جرب تاني كمان شوية`;
  return 'مفهمتش 😅 جرب: "الماتشات"، "الأخبار"، "الإيميلات"، "شغل عمرو دياب". ولو حطيت مفتاح Gemini (ببلاش) هفهم أي كلام.';
}

// Returns [{label: 'important'|'junk', summary}] per email (summary = one short Egyptian-Arabic line), or null.
async function classifyEmails(list) {
  if (!client) return null;
  const lines = list.map((m, i) => `### ${i}\nFrom: ${m.from} <${m.fromAddr}>\nSubject: ${m.subject}${m.unsubscribe ? '\n[has unsubscribe link]' : ''}\n${(m.text || '').slice(0, 900)}`).join('\n\n');
  const msg = await create({
    max_tokens: 4000,
    messages: [{ role: 'user', content:
      `Read each email for a freelance developer/creator.\n`
      + `1) label: "junk" = marketing, newsletters, promos, automated notifications he doesn't need to act on. "important" = real people, clients, invoices, payments, security alerts, deadlines, anything needing action. When unsure, choose important.\n`
      + `2) summary: ONE short line in Egyptian Arabic saying what the email actually says/wants (amounts, dates, who) so he can decide without opening it.\n`
      + `Reply ONLY with a JSON array in order, e.g. [{"label":"junk","summary":"..."}].\n\n${lines}` }],
  });
  const arr = JSON.parse(textOf(msg).match(/\[[\s\S]*\]/)?.[0] || 'null');
  return Array.isArray(arr) && arr.length === list.length ? arr.map((x) => (typeof x === 'string' ? { label: x } : x)) : null;
}

// groups: [{ n, titles: [...] }], recent: headlines already shown.
// Returns per group the indices to show (distinct stories, best first), or null on failure.
async function pickDistinctNews(groups, recent) {
  if (!client) return null;
  const body = groups.map((g, gi) => `Group ${gi} (pick up to ${g.n}):\n${g.titles.map((t, i) => `  ${i}. ${t}`).join('\n')}`).join('\n\n');
  const msg = await create({
    max_tokens: 2000,
    messages: [{ role: 'user', content:
      `Pick news headlines for a daily briefing. The reader hates hearing the same story twice.\n`
      + `Two headlines are the SAME story if they report the same event/development, even when worded differently or with a different angle (e.g. "X injured" and "X's injury details revealed").\n`
      + `Rules: within each group, pick up to the allowed number, in the original ranking order where possible; never pick two headlines that are the same story (across ALL groups); never pick a story that is already in "Already shown". Fewer picks is fine.\n\n`
      + `Already shown:\n${recent.map((t) => `- ${t}`).join('\n') || '(none)'}\n\n${body}\n\n`
      + `Reply ONLY with JSON: {"groups": [[indices for group 0], [indices for group 1], ...]}` }],
  });
  const j = JSON.parse(textOf(msg).match(/\{[\s\S]*\}/)?.[0] || 'null');
  return Array.isArray(j?.groups) && j.groups.length === groups.length ? j.groups : null;
}

const MOODS = ['happy', 'sad', 'calm', 'romantic', 'energetic', 'religious'];
// One word describing how a song feels, or null on failure.
async function songMood({ title, artist, genres = [] }) {
  if (!client) return null;
  const msg = await create({
    max_tokens: 50,
    messages: [{ role: 'user', content:
      `Song: "${title}" by ${artist}${genres.length ? ` (artist genres: ${genres.join(', ')})` : ''}.\n`
      + `Which ONE mood fits best? happy = festive/wedding/upbeat pop (فرايحي), sad = heartbreak/melancholic, calm = chill/lofi/instrumental/relaxing, `
      + `romantic = love songs that aren't sad, energetic = rap/rock/mahraganat/workout, religious = hymns/worship/spiritual (ترانيم، تسبحة، أناشيد).\n`
      + `Reply with ONLY one word from: ${MOODS.join(', ')}.` }],
  });
  const w = textOf(msg).toLowerCase().match(/[a-z]+/)?.[0];
  return MOODS.includes(w) ? w : null;
}

module.exports = { reload, TOOLS, SYSTEM, system, ask, classifyEmails, pickDistinctNews, songMood, enabled: () => Boolean(client || gemKey()) };
