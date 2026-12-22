// Claims free games on Epic / Steam by itself, in Bob's own browser session.
// You sign in once (login window - you type the password / 2FA yourself); the session is kept in
// the "persist:bob-stores" partition. After that Bob opens each giveaway hidden, presses Get /
// Place Order (Epic) or Add to Account (Steam), and only tells you what he got.
// If a store asks for a captcha, Bob shows you the window and waits for you to solve it.
const { BrowserWindow, session } = require('electron');
const { store } = require('../config');

const PART = 'persist:bob-stores';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const LOGIN = {
  epic: 'https://www.epicgames.com/id/login?redirectUrl=https%3A%2F%2Fstore.epicgames.com%2Fen-US%2F',
  steam: 'https://store.steampowered.com/login/?redir=',
};
const NAME = { epic: 'Epic Games', steam: 'Steam' };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ses;
function sess() {
  if (!ses) { ses = session.fromPartition(PART); ses.setUserAgent(UA); }
  return ses;
}
const platformOf = (g) => (/epic/i.test(g.platform) ? 'epic' : /steam/i.test(g.platform) ? 'steam' : null);

async function loggedIn(p) {
  const c = p === 'epic'
    ? await sess().cookies.get({ domain: 'epicgames.com' })
    : await sess().cookies.get({ domain: 'steampowered.com' });
  return p === 'epic'
    ? c.some((x) => /^(EPIC_SSO_RM|EPIC_SSO|EPIC_EG1)$/.test(x.name) && x.value)
    : c.some((x) => x.name === 'steamLoginSecure' && x.value);
}

function makeWindow(show) {
  const win = new BrowserWindow({
    show, width: 1100, height: 820, autoHideMenuBar: true, title: 'Bob - Store',
    webPreferences: { partition: PART, backgroundThrottling: false, contextIsolation: true },
  });
  win.webContents.setAudioMuted(true);
  return win;
}

// Opens the store's sign-in page; resolves true once you're signed in (or false if you close it).
function login(p) {
  return new Promise((resolve) => {
    const win = makeWindow(true);
    win.setTitle(`Bob - سجّل دخول ${NAME[p]}`);
    win.loadURL(LOGIN[p]);
    const t = setInterval(async () => {
      if (await loggedIn(p)) { clearInterval(t); setTimeout(() => !win.isDestroyed() && win.close(), 1500); resolve(true); }
    }, 1500);
    win.on('closed', async () => { clearInterval(t); resolve(await loggedIn(p)); });
  });
}

async function logout(p) {
  const all = await sess().cookies.get({});
  const dom = p === 'epic' ? /epicgames\.com$/ : /steam(powered|community)\.com$/;
  for (const c of all.filter((x) => dom.test(x.domain.replace(/^\./, '')))) {
    await sess().cookies.remove(`https://${c.domain.replace(/^\./, '')}${c.path}`, c.name).catch(() => {});
  }
}

// loadURL waits for the whole page; store pages keep loading trackers forever, so cap it.
const load = (win, url, ms = 30000) => Promise.race([win.loadURL(url).catch(() => {}), sleep(ms)]);

// ---------- page helpers (run inside the page / iframe) ----------
const run = (frame, code) => frame.executeJavaScript(code, true).catch(() => null);
const textOf = (frame) => run(frame, 'document.body ? document.body.innerText.slice(0, 20000) : ""');
// Click the first visible button/link whose text matches. Returns the text it clicked, or null.
const clickText = (frame, re) => run(frame, `(() => {
  const re = ${re};
  const els = [...document.querySelectorAll('button, a, [role=button], input[type=button], input[type=submit]')]
    .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !e.disabled && e.getAttribute('aria-disabled') !== 'true'; });
  const el = els.find((e) => re.test((e.innerText || e.value || e.getAttribute('aria-label') || '').trim()));
  if (!el) return null;
  el.scrollIntoView({ block: 'center' }); el.click();
  return (el.innerText || el.value || '').trim().slice(0, 40);
})()`);
async function waitFor(fn, ms, step = 700) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(step); }
  return null;
}
const frames = (win) => win.webContents.mainFrame.framesInSubtree;
const hasCaptcha = (win) => frames(win).some((f) => /hcaptcha|captcha|talon|arkoselabs|recaptcha/i.test(f.url));

// ---------- Epic ----------
async function epicCtaText(win) {
  // the buy button: old pages tag it with data-testid, newer ones only by its text
  return run(win.webContents.mainFrame, `(() => {
    const t = document.querySelector('[data-testid="purchase-cta-button"]');
    if (t) return t.innerText.trim();
    const re = /^(get|free|in library|owned|in your library|buy now|purchase|coming soon|unavailable)$/i;
    const b = [...document.querySelectorAll('button, [role=button]')].find((e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && re.test((e.innerText || '').trim());
    });
    return b ? b.innerText.trim() : '';
  })()`);
}

async function claimEpic(win, url) {
  const m = url.match(/store\.epicgames\.com\/(?:[a-z]{2}(?:-[A-Z]{2})?\/)?(.+)$/);
  if (m) await load(win, `https://store.epicgames.com/${m[1].split('?')[0]}?lang=en-US`);
  const main = win.webContents.mainFrame;

  // age gate ("Continue") shows up for some games
  await sleep(2500);
  if (/continue/i.test(await textOf(main))) await clickText(main, '/^continue$/i');

  const cta = await waitFor(() => epicCtaText(win), 25000);
  if (!cta) return { status: 'failed', why: 'زرار Get مش ظاهر' };
  if (/in library|owned|in your library/i.test(cta)) return { status: 'owned' };
  if (!/^get$|^free$/i.test(cta)) return { status: 'failed', why: `الزرار مكتوب عليه "${cta}"` };

  await clickText(main, '/^get$|^free$/i');
  // the checkout opens in an iframe from store.epicgames.com/purchase
  const order = await waitFor(async () => {
    if (hasCaptcha(win)) return 'captcha';
    if (/\/id\/login/.test(win.webContents.getURL())) return 'login';
    for (const f of frames(win)) {
      if (!/purchase/.test(f.url)) continue;
      if (await clickText(f, '/^place order$/i')) return 'placed';
    }
    return null;
  }, 40000, 1000);
  if (order === 'login') return { status: 'login' };
  if (order === 'captcha') return { status: 'captcha' };
  if (!order) return { status: 'failed', why: 'صفحة الدفع مفتحتش' };

  // optional "I Accept / I Agree" (refund policy in some regions), then wait for success
  const done = await waitFor(async () => {
    if (hasCaptcha(win)) return 'captcha';
    for (const f of frames(win)) {
      if (!/purchase/.test(f.url)) continue;
      await clickText(f, '/^(i accept|i agree|accept)$/i');
      if (/thank you|thanks for your order|order (is )?complete/i.test(await textOf(f) || '')) return 'ok';
    }
    if (/in library|owned/i.test(await epicCtaText(win) || '')) return 'ok';
    return null;
  }, 40000, 1200);
  if (done === 'captcha') return { status: 'captcha' };
  return done ? { status: 'claimed' } : { status: 'failed', why: 'مأكدش إن الطلب اتسجل' };
}

// ---------- Steam (only real 100%-off promos on the Steam store) ----------
async function claimSteam(win) {
  const main = win.webContents.mainFrame;
  // age check page
  if (/agecheck/.test(win.webContents.getURL())) {
    await run(main, `(() => { const s = document.querySelector('#ageYear'); if (s) s.value = '1990'; })()`);
    await clickText(main, '/view page/i');
    await sleep(3000);
  }
  const state = await waitFor(() => run(main, `(() => {
    if (document.querySelector('.game_area_already_owned')) return 'owned';
    return [...document.querySelectorAll('a, button, span')].some((e) => /^add to account$/i.test((e.innerText || '').trim())) ? 'free' : null;
  })()`), 15000);
  if (state === 'owned') return { status: 'owned' };
  if (state !== 'free') return { status: 'manual' }; // not a free-to-keep promo on Steam itself
  await clickText(main, '/^add to account$/i');
  const done = await waitFor(async () => {
    if (/\/login/.test(win.webContents.getURL())) return 'login';
    const t = await textOf(main) || '';
    if (/added to your (steam )?account|successfully|now available in your steam library|already own/i.test(t)) return 'ok';
    return run(main, `!!document.querySelector('.game_area_already_owned')`).then((o) => (o ? 'ok' : null));
  }, 20000);
  if (done === 'login') return { status: 'login' };
  return done ? { status: 'claimed' } : { status: 'failed', why: 'Steam مأكدش' };
}

// When a captcha shows up: show the window, let the user solve it, keep waiting for success.
async function handOver(win, p, onCaptcha) {
  win.setTitle(`Bob - كمّل الخطوة دي في ${NAME[p]} وأنا أكمل`);
  win.show(); win.focus();
  onCaptcha?.();
  const ok = await waitFor(async () => {
    if (win.isDestroyed()) return 'closed';
    if (p === 'epic') {
      for (const f of frames(win)) {
        if (/purchase/.test(f.url)) await clickText(f, '/^place order$|^(i accept|i agree)$/i');
        if (/thank you|thanks for your order/i.test(await textOf(f) || '')) return 'ok';
      }
      if (/in library|owned/i.test(await epicCtaText(win) || '')) return 'ok';
    }
    return null;
  }, 5 * 60e3, 1500);
  return ok === 'ok' ? { status: 'claimed' } : { status: 'failed', why: 'الكابتشا متحلتش' };
}

// game: { id, platform, title, url }
async function claim(game, { onCaptcha } = {}) {
  const p = platformOf(game);
  if (!p) return { status: 'manual' };
  if (!(await loggedIn(p))) return { status: 'login' };
  const win = makeWindow(false);
  try {
    await load(win, game.url);
    await sleep(1500);
    const url = win.webContents.getURL();
    let r;
    if (/store\.epicgames\.com/.test(url)) r = await claimEpic(win, url);
    else if (/store\.steampowered\.com\/(app|agecheck)/.test(url)) r = await claimSteam(win);
    else r = { status: 'manual' }; // key giveaways on third-party sites need their own sign-up
    if (r.status === 'captcha') r = await handOver(win, p, onCaptcha);
    return r;
  } catch (e) {
    return { status: 'failed', why: e.message };
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
}

// Diagnostics (scripts/claim-probe.js): loads a giveaway hidden and reports what Bob sees, clicks nothing.
async function probe(game) {
  const win = makeWindow(false);
  try {
    await load(win, game.url);
    await sleep(1500);
    let url = win.webContents.getURL(), cta = null;
    if (/store\.epicgames\.com/.test(url)) {
      const m = url.match(/store\.epicgames\.com\/(?:[a-z]{2}(?:-[A-Z]{2})?\/)?(.+)$/);
      if (m) await load(win, `https://store.epicgames.com/${m[1].split('?')[0]}?lang=en-US`);
      url = win.webContents.getURL();
      cta = await waitFor(() => epicCtaText(win), 25000);
    }
    const buttons = await run(win.webContents.mainFrame, `[...document.querySelectorAll('button, [role=button]')]
      .map((b) => (b.getAttribute('data-testid') || '') + ':' + (b.innerText || b.getAttribute('aria-label') || '').trim().replace(/\\s+/g, ' ').slice(0, 30))
      .filter((t) => t.length > 1).slice(0, 40)`);
    return { url, cta, captcha: hasCaptcha(win), title: win.webContents.getTitle(), buttons };
  } finally { if (!win.isDestroyed()) win.destroy(); }
}

// ---------- bookkeeping ----------
const FINAL = new Set(['claimed', 'owned', 'manual', 'linked']);
const log = () => store.get('claimedGames') || {};
function record(game, r) {
  const l = log(); const prev = l[game.id] || {};
  l[game.id] = { title: game.title, platform: game.platform, status: r.status, why: r.why || null, tries: (prev.tries || 0) + (r.status === 'failed' ? 1 : 0), at: Date.now() };
  store.set('claimedGames', l);
}
const pending = (g) => { const e = log()[g.id]; return !e || (!FINAL.has(e.status) && (e.tries || 0) < 3); };

module.exports = { claim, probe, login, logout, loggedIn, record, pending, platformOf, NAME };
