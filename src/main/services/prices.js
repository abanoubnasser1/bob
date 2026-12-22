// Dollar, gold and the Egyptian exchange - free sources, no keys.
//  USD/EGP: open.er-api.com (daily reference rate)
//  Gold:    gold-api.com (global spot, USD/oz) -> converted to EGP per gram for 24/21/18k
//           (the local "sagha" price can be a little higher than the global one)
//  EGX100 / EGX30: Yahoo Finance chart API
const { fetchJson, cached } = require('./http');
const { store } = require('../config');

const OZ = 31.1034768;

async function yahoo(symbol) {
  const j = await fetchJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=5d&interval=1d`);
  const m = j.chart?.result?.[0]?.meta;
  if (!m?.regularMarketPrice) throw new Error(`no data for ${symbol}`);
  const prev = m.chartPreviousClose || m.previousClose;
  return { value: m.regularMarketPrice, change: prev ? ((m.regularMarketPrice - prev) / prev) * 100 : null, at: m.regularMarketTime * 1000 };
}

async function usdEgp() {
  const j = await fetchJson('https://open.er-api.com/v6/latest/USD');
  if (!j.rates?.EGP) throw new Error('no EGP rate');
  return { value: j.rates.EGP, at: (j.time_last_update_unix || Date.now() / 1000) * 1000 };
}

async function goldUsdOz() {
  const j = await fetchJson('https://api.gold-api.com/price/XAU');
  if (!j.price) throw new Error('no gold price');
  return { value: j.price, at: Date.parse(j.updatedAt) || Date.now() };
}

// change vs. the last value we saw on a previous day (for sources that don't give one)
function dayChange(key, value) {
  const hist = store.get('priceHist') || {};
  const today = new Date().toISOString().slice(0, 10);
  const h = hist[key] || {};
  if (h.day !== today) { hist[key] = { day: today, prev: h.last ?? null, last: value }; }
  else hist[key].last = value;
  store.set('priceHist', hist);
  const prev = hist[key].prev;
  return prev ? ((value - prev) / prev) * 100 : null;
}

async function all() {
  return cached('prices', 10 * 60e3, async () => {
    const [usd, gold, egx100, egx30] = await Promise.allSettled([usdEgp(), goldUsdOz(), yahoo('^EGX100EWI.CA'), yahoo('^CASE30')]);
    const out = {};
    if (usd.value) out.usd = { ...usd.value, change: dayChange('usd', usd.value.value) };
    if (gold.value) {
      out.goldOz = { ...gold.value, change: dayChange('gold', gold.value.value) };
      if (usd.value) {
        const g24 = (gold.value.value / OZ) * usd.value.value;
        out.gold = { k24: g24, k21: g24 * 21 / 24, k18: g24 * 18 / 24, change: out.goldOz.change };
      }
    }
    if (egx100.value) out.egx100 = egx100.value;
    if (egx30.value) out.egx30 = egx30.value;
    return out;
  });
}

// last ~7 trading days, for the little charts: dollar (EGP) and gold 21k (EGP/gram, from global spot x dollar)
async function series(symbol) {
  const j = await fetchJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=8d&interval=1d`);
  const r = j.chart?.result?.[0];
  const c = r?.indicators?.quote?.[0]?.close || [];
  return (r?.timestamp || []).map((t, i) => ({ d: new Date(t * 1000).toISOString().slice(0, 10), v: c[i] })).filter((x) => x.v);
}
async function week() {
  return cached('pricesWeek', 60 * 60e3, async () => {
    const [usd, gc] = await Promise.all([series('EGP=X'), series('GC=F')]);
    const egpOn = (d) => { let v = usd[0]?.v; for (const x of usd) if (x.d <= d) v = x.v; return v; };
    const gold21 = gc.map((x) => ({ d: x.d, v: (x.v / OZ) * egpOn(x.d) * 21 / 24 }));
    return { usd: usd.slice(-7), gold21: gold21.slice(-7) };
  });
}

module.exports = { all, usdEgp, week };
