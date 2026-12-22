// Free-to-keep games: Epic's own promotions endpoint + GamerPower (Steam giveaways).
// These are the same sources the Discord "Free Stuff" bot announces from.
const { fetchJson, cached } = require('./http');
const { store } = require('../config');

async function epic() {
  const r = await fetchJson('https://store-site-backend-static.ext.epicgames.com/freeGamesPromotions?locale=en-US&country=EG');
  const now = Date.now();
  return (r.data?.Catalog?.searchStore?.elements || []).flatMap((g) => {
    const offers = g.promotions?.promotionalOffers?.[0]?.promotionalOffers || [];
    const active = offers.find((o) => o.discountSetting?.discountPercentage === 0 &&
      new Date(o.startDate).getTime() <= now && now < new Date(o.endDate).getTime());
    if (!active) return [];
    const slug = g.catalogNs?.mappings?.[0]?.pageSlug || g.productSlug || g.urlSlug;
    return [{ id: `epic:${g.id}`, platform: 'Epic', title: g.title, until: active.endDate,
      url: `https://store.epicgames.com/p/${slug}` }];
  });
}

async function gamerPower(platform, label) {
  const r = await fetchJson(`https://www.gamerpower.com/api/giveaways?platform=${platform}&type=game`);
  return (Array.isArray(r) ? r : []).map((g) => ({
    id: `gp:${g.id}`, platform: label,
    title: g.title.replace(/\s*\((Steam|Epic Games)\)/i, '').replace(/\s*(Key\s*)?Giveaway$/i, '').trim(),
    until: g.end_date && g.end_date !== 'N/A' ? g.end_date.replace(' ', 'T') : null, worth: g.worth, url: g.open_giveaway_url,
  }));
}
const steam = () => gamerPower('steam', 'Steam');
// Epic's endpoint is blocked on some networks/ISPs -> fall back to GamerPower's Epic feed.
const epicAny = () => epic().catch(() => gamerPower('epic-games-store', 'Epic'));

async function all() {
  return cached('freegames', 60 * 60e3, async () => {
    const [a, b] = await Promise.allSettled([epicAny(), steam()]);
    return [...(a.value || []), ...(b.value || [])];
  });
}

// Only the giveaways we haven't told the user about yet.
async function fresh() {
  const seen = new Set(store.get('seenGames', []));
  const list = await all();
  const neu = list.filter((g) => !seen.has(g.id));
  store.set('seenGames', [...seen, ...neu.map((g) => g.id)].slice(-300));
  return neu;
}

module.exports = { all, fresh };
