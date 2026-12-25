// Builds the "pages" Bob shows in his speech bubble. Each page: { text, link?, kind? }
const { config } = require('./config');
const news = require('./services/news');
const football = require('./services/football');
const freegames = require('./services/freegames');
const email = require('./services/email');
const brain = require('./services/brain');
const { Picker } = require('./services/dedupe');
const prices = require('./services/prices');
const subs = require('./services/subs');

const tz = config.owner.timezone;
const fmtTime = (ms) => new Intl.DateTimeFormat('ar-EG', { timeZone: tz, weekday: 'long', hour: 'numeric', minute: '2-digit' }).format(ms);
const fmtDay = (ms) => {
  const d = (x) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(x);
  const days = Math.round((new Date(d(ms)) - new Date(d(Date.now()))) / 864e5);
  return days === 0 ? 'النهارده' : days === 1 ? 'بكرة' : days > 6
    ? new Intl.DateTimeFormat('ar-EG', { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long' }).format(ms) : null;
};
const when = (ms) => {
  const day = fmtDay(ms);
  const t = new Intl.DateTimeFormat('ar-EG', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(ms);
  return day ? `${day} ${t}` : fmtTime(ms);
};

function greeting() {
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).format(Date.now()));
  const n = require('./config').ownerName();
  if (h < 12) return `صباح الفل يا ${n} ☕ ${require('./config').you('تعالى', 'تعالي')} أقولك إيه الجديد`;
  if (h < 18) return `أهلاً يا ${n} 👋 ده ملخص النهارده`;
  return `مساء الفل يا ${n} 🌙 خليني أحكيلك اللي فاتك`;
}

// Each news function takes an optional shared Picker (so one briefing never repeats
// a story across sections). Without one it makes its own and remembers what it showed.
async function withPicker(picker, fn) {
  const own = !picker;
  const p = picker || new Picker();
  const out = await fn(p);
  if (own) p.commit();
  return out;
}

// groups: [{ topic, n, items }] -> picked items per group, no story repeated.
// Layer 1: word overlap (always). Layer 2: Claude judges by meaning (when a key is set).
async function selectDistinct(p, groups) {
  const lex = groups.map((g) => ({ ...g, cands: p.candidates(g.items, g.topic).slice(0, g.n * 4) }));
  let choice = null;
  if (brain.enabled() && lex.some((g) => g.cands.length)) {
    choice = await brain.pickDistinctNews(lex.map((g) => ({ n: g.n, titles: g.cands.map((c) => c.title) })), p.recentTitles())
      .catch((e) => { console.warn('[news] claude dedupe', e.message); return null; });
  }
  return lex.map((g, gi) => {
    const order = choice ? choice[gi].map((i) => g.cands[i]).filter(Boolean) : g.cands;
    return p.pick(order, g.n, g.topic);
  });
}

const footballPages = (picker) => withPicker(picker, async (p) => {
  const teams = config.football.teams;
  const feeds = await Promise.all(teams.map((t) => news.search(t.newsQuery).catch(() => [])));
  const picked = await selectDistinct(p, teams.map((t, i) => ({ topic: `${t.name} ${t.newsQuery}`, n: config.football.newsPerTeam, items: feeds[i] })));
  return teams.flatMap((team, i) => picked[i].map((it) => ({ kind: 'football', text: `⚽ ${team.name}: ${it.title}`, sub: it.source, link: it.link })));
});

async function fixturesPage() {
  const list = await football.nextMatches().catch(() => []);
  if (!list.length) return [];
  const lines = list.map(({ team, match: m }) =>
    `• ${team.name}: ${m.home} × ${m.away} — ${when(m.kickoff)}${m.league ? ` (${m.league})` : ''}`);
  // `fixtures` = data for the match cards in the bubble; `text` stays as the plain version (chat / Claude)
  const time = (ms) => new Intl.DateTimeFormat('ar-EG', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(ms);
  const day = (ms) => fmtDay(ms) || new Intl.DateTimeFormat('ar-EG', { timeZone: tz, weekday: 'long' }).format(ms);
  const fixtures = list.map(({ team, match: m }) => ({
    team: team.name, color: team.jersey?.colors?.[0] || '#888', color2: team.jersey?.colors?.[1] || team.jersey?.trim || '#fff',
    home: m.home, away: m.away, homeShort: m.homeShort, awayShort: m.awayShort, homeLogo: m.homeLogo, awayLogo: m.awayLogo,
    homeIsUs: [team.espnId, team.sportsDbId].includes(String(m.homeId)),
    day: day(m.kickoff), time: time(m.kickoff), league: m.league || '', venue: m.venue || '',
    soon: m.kickoff - Date.now() < 24 * 3600e3, live: m.kickoff <= Date.now(),
  }));
  return [{ kind: 'fixtures', title: '📅 أقرب الماتشات', fixtures, text: `📅 أقرب الماتشات:\n${lines.join('\n')}` }];
}

const newsPages = (picker) => withPicker(picker, async (p) => {
  const [t, g] = await Promise.all([news.tech().catch(() => []), news.general().catch(() => [])]);
  const [tech, gen] = await selectDistinct(p, [
    { topic: '', n: config.news.techCount, items: t },
    { topic: '', n: config.news.generalCount, items: g },
  ]);
  return [
    ...tech.map((it) => ({ kind: 'news', text: `💻 ${it.title}`, sub: it.source, link: it.link })),
    ...gen.map((it) => ({ kind: 'news', text: `📰 ${it.title}`, sub: it.source, link: it.link })),
  ];
});

async function emailPages() {
  if (!email.configured()) return [];
  const r = await email.triage(brain.classifyEmails).catch(() => null);
  if (!r) return [];
  return emailPagesFrom(r);
}
// Each email with a one-line summary - so you see what's in the "junk" before agreeing to remove it.
function emailPagesFrom(r) {
  const pages = [];
  const row = (m, icon) => ({ icon, label: `${m.from || m.fromAddr}`, sub: m.summary || m.subject, value: m.account === 'Gmail' ? 'Gmail' : m.account, ...(icon === '📩' ? { act: { id: 'draft_reply', input: { key: `${m.account}:${m.uid}`, ask: true }, icon: 'i-pen', title: 'اكتبلي رد' } } : {}) });
  const asText = (p) => `${p.title}\n${p.rows.map((x) => `• ${x.label}: ${x.sub}`).join('\n')}`;
  if (r.important.length) {
    const p = { kind: 'list', title: `📬 ${r.important.length} إيميل مهم`, rows: r.important.slice(0, 8).map((m) => row(m, '📩')) };
    p.text = asText(p); pages.push(p);
  } else pages.push({ kind: 'email', text: '📭 مفيش إيميلات مهمة جديدة' });
  if (r.junk.length) {
    const p = {
      kind: 'list', title: `🧹 ${r.junk.length} شكلهم ملهمش لازمة - بص عليهم الأول`,
      rows: r.junk.slice(0, 12).map((m) => row(m, '📰')),
      foot: 'هيتنقلوا للـ Trash بس (تقدر ترجّعهم) - لو فيه حاجة مهمة متدوسش',
      action: { id: 'clean_emails', input: { items: r.junk.map(({ account, uid }) => ({ account, uid })) }, label: `شيل الـ ${r.junk.length}` },
    };
    p.text = asText(p); pages.push(p);
  }
  for (const e of r.errors) pages.push({ kind: 'email', failed: true, text: `⚠️ مش قادر أدخل ${e.account}: ${e.error}` });
  return pages;
}

async function freeGamesPages(onlyFresh = false) {
  const list = await (onlyFresh ? freegames.fresh() : freegames.all()).catch(() => []);
  return list.slice(0, 4).map((g) => ({
    kind: 'game', text: `🎮 ببلاش على ${g.platform}: ${g.title}${g.until ? `\nلحد ${when(new Date(g.until).getTime())}` : ''}`,
    link: g.url, action: { id: 'open', url: g.url, label: 'خدها (Get)' },
  }));
}

// today's weather + what to wear / take (umbrella, jacket...)
async function weatherPage() {
  try {
    const w = require('./services/weather');
    const f = await w.forecast();
    const tip = w.tip(f.today);
    return [{ kind: 'weather', text: `🌤️ الجو النهارده: ${w.line(f.today)}${tip ? `
${tip}` : ''}` }];
  } catch { return []; }
}

// Noga's sections (or anyone with offers / artOfDay / interests in config): beauty deals, a painting of the
// day, and news about the things she loves - instead of football
const interestPages = (picker) => withPicker(picker, async (p) => {
  const it = require('./services/interests');
  const list = config.interests || [];
  const [deals, art, feeds] = await Promise.all([
    config.offers?.on ? it.offers(3).catch(() => []) : [],
    config.artOfDay ? it.artOfDay().catch(() => null) : null,
    Promise.all(list.map((x) => it.pickNews(x))),
  ]);
  const picked = await selectDistinct(p, list.map((x, i) => ({ topic: x.name, n: x.n || 1, items: feeds[i] })));
  const out = [];
  if (art) out.push({ kind: 'art', title: '🎨 لوحة اليوم', img: art.img, text: `🎨 لوحة اليوم: «${art.title}» - ${art.artist}${art.date ? ` (${art.date})` : ''}`, sub: 'The Met - دوس عليها تشوفها كبيرة', link: art.url });
  for (const d of deals) out.push({ kind: 'news', text: `🛍️ عرض: ${d.title}`, sub: d.source, link: d.link });
  list.forEach((x, i) => picked[i].forEach((n) => out.push({ kind: 'news', text: `${x.icon || '✨'} ${n.title}`, sub: n.source, link: n.link })));
  return out;
});

async function morning() {
  const picker = new Picker();
  const rest = Promise.all([fixturesPage(), emailPages(), weatherPage()]); // these don't need the news, so they start right away
  const football = config.football?.teams?.length ? await footballPages(picker) : []; // football first so it wins ties with general news
  const loves = await interestPages(picker);
  // free games aren't listed any more - Bob claims them himself (main.js autoClaim) and only says what he got
  const [headlines, [fixtures, mails, sky]] = await Promise.all([newsPages(picker), rest]);
  const parts = [fixtures, headlines, mails.map((p) => ({ ...p, failed: undefined }))]; // one mailbox being down doesn't spoil the briefing
  picker.commit();
  const pages = [...loves, football, ...parts].flat();
  if (!football.length && !loves.length && !parts[1].length) pages.unshift({ kind: 'news', text: '🗞️ مفيش أخبار جديدة من آخر مرة' });
  return [{ kind: 'hello', text: greeting() }, ...sky, ...pages];
}

// ---------- prices & subscriptions (rich "list" pages: rows of icon / label / value) ----------
const num = (v, d = 0) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: d, minimumFractionDigits: d }).format(v);
const pct = (c) => (c == null ? null : `${c >= 0 ? '▲' : '▼'} ${num(Math.abs(c), 2)}٪`);
const tone = (c) => (c == null || Math.abs(c) < 0.005 ? null : c > 0 ? 'up' : 'down');

async function pricesPage() {
  const [p, wk] = await Promise.all([prices.all(), prices.week().catch(() => null)]);
  const rows = [];
  // weekly mini chart: values + % change over the week
  const spark = (pts) => {
    if (!pts || pts.length < 2) return null;
    const a = pts[0].v, b = pts[pts.length - 1].v;
    return { v: pts.map((x) => x.v), d: pts.map((x) => x.d), change: ((b - a) / a) * 100 };
  };
  if (p.usd) rows.push({ icon: '💵', label: 'الدولار', sub: pct(p.usd.change) || 'السعر الرسمي', value: `${num(p.usd.value, 2)} ج`, tone: tone(p.usd.change), spark: spark(wk?.usd) });
  if (p.gold) {
    rows.push({ icon: '🥇', label: 'دهب عيار 21', sub: pct(p.gold.change) || 'للجرام', value: `${num(p.gold.k21)} ج`, tone: tone(p.gold.change), spark: spark(wk?.gold21) });
    rows.push({ icon: '✨', label: 'عيار 24 / 18', sub: 'للجرام', value: `${num(p.gold.k24)} / ${num(p.gold.k18)}` });
  }
  if (p.goldOz) rows.push({ icon: '🌍', label: 'الأونصة', sub: 'عالمي', value: `$${num(p.goldOz.value)}` });
  if (p.egx100) rows.push({ icon: '📈', label: 'EGX100', sub: pct(p.egx100.change), value: num(p.egx100.value), tone: tone(p.egx100.change) });
  if (p.egx30) rows.push({ icon: '🏛️', label: 'EGX30', sub: pct(p.egx30.change), value: num(p.egx30.value), tone: tone(p.egx30.change) });
  if (!rows.length) return [{ text: '💹 مش قادر أجيب الأسعار دلوقتي - جرب كمان شوية' }];
  const page = { kind: 'list', title: '💹 الأسعار دلوقتي', foot: 'الدهب محسوب من السعر العالمي - سعر الصاغة ممكن يزيد شوية', rows };
  page.text = `${page.title}\n${rows.map((r) => `${r.icon} ${r.label}: ${r.value}`).join('\n')}`;
  return [page];
}

async function subsPage() {
  const list = await subs.list();
  if (!list.length) return [{ text: '💳 مفيش اشتراكات متسجلة - ضيفها في config.json تحت "subscriptions" (الاسم والسعر والعملة وميعاد التجديد) وأنا أفكرك قبل كل تجديد' }];
  const total = list.reduce((s, x) => s + (x.monthlyEgp || 0), 0);
  const rows = list.map((s) => ({
    icon: s.icon || '💳', label: s.name,
    sub: s.daysLeft == null ? 'حط ميعاد التجديد' : s.daysLeft === 0 ? 'بيتجدد النهارده' : s.daysLeft === 1 ? 'بيتجدد بكرة' : `بيتجدد بعد ${s.daysLeft} يوم`,
    value: s.price == null ? '—' : `${num(s.price, s.price % 1 ? 2 : 0)} ${s.currency === 'USD' ? '$' : s.currency === 'EGP' || !s.currency ? 'ج' : s.currency}${s.cycle === 'yearly' ? '/سنة' : '/شهر'}`,
    tone: s.daysLeft != null && s.daysLeft <= 3 ? 'warn' : null,
  }));
  const page = { kind: 'list', title: '💳 الاشتراكات', rows, foot: total ? `الإجمالي تقريباً ${num(total)} ج في الشهر` : null };
  page.text = `${page.title}\n${rows.map((r) => `${r.icon} ${r.label}: ${r.value} (${r.sub})`).join('\n')}${page.foot ? `\n${page.foot}` : ''}`;
  return [page];
}

module.exports = { interestPages, weatherPage, emailPagesFrom, pricesPage, subsPage, morning, footballPages, fixturesPage, newsPages, emailPages, freeGamesPages, when };
