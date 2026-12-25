// Keys and mailboxes from the settings menu: checked first, then written to config.json and used right away.
// What's saved never goes back to the window - it only learns which ones are there.
const fs = require('fs');
const { config, CONFIG_FILE, you } = require('./config');

const KEYS = {
  gemini: { at: ['gemini', 'apiKey'], check: (k) => ask('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', { 'x-goog-api-key': k }) },
  youtube: { at: ['youtube', 'apiKey'], check: (k) => ask('https://www.googleapis.com/youtube/v3/videoCategories?part=snippet&regionCode=EG', { 'x-goog-api-key': k }) },
  claude: { at: ['anthropic', 'apiKey'], check: (k) => ask('https://api.anthropic.com/v1/models?limit=1', { 'x-api-key': k, 'anthropic-version': '2023-06-01' }) },
  spotify: { at: ['spotify', 'clientId'], check: async (k) => { if (!/^[0-9a-f]{32}$/i.test(k)) throw new Error('الـ Client ID بيبقى ٣٢ حرف ورقم'); } },
};
async function ask(url, headers) {
  let r;
  try { r = await fetch(url, { headers, signal: AbortSignal.timeout(12000) }); } catch { throw new Error('مش عارف أوصل للنت أجرّبه - جرّب تاني'); }
  if (r.ok || r.status === 429) return; // 429: the key is right, its quota is just used up
  throw new Error(r.status === 403 ? 'المفتاح موجود بس مش مسموحله بالخدمة دي' : 'المفتاح ده مش شغال');
}

// change config.json without touching anything else in it (a broken file is never overwritten)
function edit(fn) {
  let raw = {};
  if (fs.existsSync(CONFIG_FILE)) { try { raw = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8').replace(/^\uFEFF/, '')); } catch { throw new Error('config.json فيه غلطة في الكتابة - صلّحها الأول'); } }
  fn(raw);
  fs.writeFileSync(`${CONFIG_FILE}.tmp`, JSON.stringify(raw, null, 2)); fs.renameSync(`${CONFIG_FILE}.tmp`, CONFIG_FILE);
}
const boxes = () => (config.email?.accounts || []).filter((a) => a.host && a.user && a.pass);
const listed = () => (config.email?.accounts || []).filter((a) => a.user); // also half-filled ones someone wrote by hand: they stay
const info = () => ({
  keys: Object.fromEntries(Object.entries(KEYS).map(([n, k]) => [n, Boolean(config[k.at[0]]?.[k.at[1]])])),
  mails: boxes().map((a) => ({ user: a.user, host: a.host })),
});

async function setKey(name, value) {
  const k = KEYS[name]; if (!k) throw new Error('مفتاح مش معروف');
  const v = String(value || '').trim();
  if (v) await k.check(v);
  const [a, b] = k.at;
  edit((raw) => { raw[a] = { ...(raw[a] || {}), [b]: v }; });
  config[a] = { ...(config[a] || {}), [b]: v };
  if (name === 'claude') require('./services/brain').reload();
}

function saveBoxes(list) {
  edit((raw) => { raw.email = { ...(raw.email || {}), accounts: list }; });
  config.email = { ...(config.email || {}), accounts: list };
}
async function addMail({ user, pass, host } = {}) {
  user = String(user || '').trim(); pass = String(pass || ''); host = String(host || '').trim();
  const gmail = /@(gmail|googlemail)\.com$/i.test(user) || /gmail/i.test(host);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user)) throw new Error('الإيميل مكتوب غلط');
  if (!pass.trim()) throw new Error('الباسورد فاضي');
  if (gmail) { host = 'imap.gmail.com'; pass = pass.replace(/\s+/g, ''); }
  if (!host) host = `imap.${user.split('@')[1]}`;
  const same = (a) => a.user.toLowerCase() === user.toLowerCase();
  const old = listed().find(same), rest = listed().filter((a) => !same(a));
  let label = old?.label || (gmail ? 'Gmail' : user.split('@')[1]);
  for (let i = 2; rest.some((a) => a.label === label); i++) label = `${gmail ? 'Gmail' : user.split('@')[1]} ${i}`; // labels tell the mailboxes apart
  const acc = { ...(old || {}), label, host, port: old?.host === host ? old.port || 993 : 993, user, pass };
  try { await require('./services/email').test(acc); } catch (e) {
    const m = `${e.responseText || ''} ${e.message || ''}`;
    if (e.authenticationFailed || /auth|credential|password|login/i.test(m)) throw new Error(gmail ? 'جيميل رفض الباسورد - لازم App Password مش باسورد الإيميل' : 'الإيميل أو الباسورد غلط');
    if (/ENOTFOUND|ECONNREFUSED|EAI_AGAIN|timeout/i.test(`${e.code || ''} ${m}`)) throw new Error(`مش عارف أوصل للسيرفر ${host} - ${you('اتأكد', 'اتأكدي')} من اسمه`);
    throw new Error(`السيرفر رفض: ${m.trim().slice(0, 80)}`);
  }
  saveBoxes([...rest, acc]);
}
const removeMail = (user) => saveBoxes(listed().filter((a) => a.user !== user));

module.exports = { info, setKey, addMail, removeMail };
