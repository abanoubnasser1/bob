// Subscriptions (config.subscriptions): monthly cost in EGP + a reminder before each renewal.
// Each entry: { name, price, currency: "USD"|"EGP"|..., cycle: "monthly"|"yearly", renews: "YYYY-MM-DD" }
// `renews` is any past or next renewal date - Bob rolls it forward by the cycle.
const { config, store } = require('../config');
const prices = require('./prices');

const DAY = 864e5;
function nextDate(s) {
  if (!s.renews) return null;
  const d = new Date(`${s.renews}T12:00:00`);
  if (isNaN(d)) return null;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  while (d < today) {
    if (s.cycle === 'yearly') d.setFullYear(d.getFullYear() + 1);
    else d.setMonth(d.getMonth() + 1);
  }
  return d;
}

async function list() {
  const subs = (config.subscriptions || []).filter((s) => s.name);
  let usd = null;
  if (subs.some((s) => s.currency && s.currency !== 'EGP')) usd = (await prices.usdEgp().catch(() => null))?.value;
  const toEgp = (p, cur) => (p == null ? null : !cur || cur === 'EGP' ? p : cur === 'USD' && usd ? p * usd : null);
  return subs.map((s) => {
    const next = nextDate(s);
    const egp = toEgp(s.price, s.currency);
    return {
      ...s, next, daysLeft: next ? Math.round((next - new Date().setHours(12, 0, 0, 0)) / DAY) : null,
      egp, monthlyEgp: egp == null ? null : s.cycle === 'yearly' ? egp / 12 : egp,
    };
  }).sort((a, b) => (a.daysLeft ?? 999) - (b.daysLeft ?? 999));
}

// Subscriptions renewing within `remindDays` that we haven't reminded about for that date yet.
async function dueReminders() {
  const days = config.subscriptionsRemindDays ?? 3;
  const sent = store.get('subReminded') || {};
  const out = [];
  for (const s of await list()) {
    if (s.daysLeft == null || s.daysLeft > days || s.daysLeft < 0) continue;
    const key = `${s.name}@${s.next.toISOString().slice(0, 10)}`;
    if (sent[key]) continue;
    sent[key] = Date.now(); out.push(s);
  }
  store.set('subReminded', sent);
  return out;
}

module.exports = { list, dueReminders };
