// Things you tell Bob about yourself ("بحب القهوة من غير سكر", "عيد ميلاد ماما ١٢ مارس", "مينا ده صاحبي
// من الشغل"). The AI saves them with the remember tool and every chat / voice call starts with them,
// so Bob can use them later. Saved in data/state.json; "انسى ..." removes them.
const { store } = require('../config');

const MAX = 80;
const all = () => store.get('memory') || [];

function remember(fact) {
  const f = String(fact || '').trim();
  if (!f) return null;
  const list = all().filter((m) => m.fact !== f);
  list.push({ fact: f, at: Date.now() });
  store.set('memory', list.slice(-MAX));
  return f;
}
function forget(query) {
  const q = String(query || '').trim();
  if (!q) return [];
  const list = all();
  const gone = list.filter((m) => m.fact.includes(q) || q === 'الكل');
  store.set('memory', list.filter((m) => !gone.includes(m)));
  return gone.map((m) => m.fact);
}
// the block that goes into the system prompt
function prompt() {
  const list = all();
  if (!list.length) return '';
  return `\nحاجات انت فاكرها عن صاحبك (استخدمها بطبيعية لما تفيد، من غير ما تعدّها):\n${list.map((m) => `- ${m.fact}`).join('\n')}`;
}

module.exports = { remember, forget, all, prompt };
