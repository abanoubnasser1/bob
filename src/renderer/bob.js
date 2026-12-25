/* global Sprite, Snow, Games, Play */
// Bob's behaviour: stays in his spot (standing / sitting with coffee), can be picked up and dropped,
// watches matches, listens to music, focus mode on his laptop, talks.
(async () => {
  const api = window.bob;
  const cfg = await api.config();
  const A = cfg.appearance;
  const NAME = cfg.persona?.name || 'بوب'; // بوب or نوجا
  const S = A.scale || 4;
  // Christmas patch: 9 Dec 2026 .. 7 Jan 2027 -> Santa outfit, festive menu, jingle
  const keyName = (k) => String(k || '').replace(/Control/g, 'Ctrl');
  let hot = cfg.hotkeys || { voice: 'Control+Shift+Space', type: 'Control+Alt+D', translate: 'Control+Alt+T', prompt: 'Control+Alt+P' };
  const isXmas = () => { const d = new Date(); return d >= new Date(2026, 11, 9) && d < new Date(2027, 0, 8); };
  let XMAS = isXmas();
  document.body.classList.toggle('xmas', XMAS);
  setInterval(() => { const x = isXmas(); if (x !== XMAS) { XMAS = x; document.body.classList.toggle('xmas', XMAS); } }, 60e3);
  const SANTA = { type: 'solid', colors: ['#c8102e'], trim: '#f6f6f6', dress: '#c8102e', dressShade: '#9a0c22' };
  const outfit = () => bob.match?.team?.jersey || (XMAS ? SANTA : null);

  const canvas = document.getElementById('stage');
  const ctx = canvas.getContext('2d');
  const $ = (id) => document.getElementById(id);
  const bubble = $('bubble'), panel = $('panel'), player = $('player');
  const isHidden = (el) => el.classList.contains('hidden');

  let W = 0, H = 0;
  function resize() {
    const dpr = window.devicePixelRatio || 1;
    W = innerWidth; H = innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
  }
  addEventListener('resize', resize); resize();
  const house = House.create({ S, A, pets: cfg.pets });
  house.layout(W, H);
  // the room is the real Windows wallpaper: redrawn when the light changes (day / evening / night) or the screen does
  if (cfg.persona?.female) document.documentElement.style.setProperty('--accent', '#ff9ec7'); // Noga's UI is pink
  let wpKey = null;
  async function houseWallpaper(force = false) {
    if (cfg.settings?.house === false || !api.wallpaper) return;
    const wp = house.wallpaper({ sx: window.screenX - (screen.availLeft || 0), sy: window.screenY - (screen.availTop || 0), sw: screen.width, sh: screen.height, dpr: window.devicePixelRatio || 1 });
    if (!force && wp.key === wpKey) return;
    const ok = await api.wallpaper(wp.url, wp.key);
    wpKey = ok ? wp.key : null; // didn't take (Explorer busy...) -> try again on the next check
  }
  // Self-repair: the screen can change under us (resolution / scaling / taskbar / display reconnect after
  // sleep or a network hiccup) without a proper resize event. Every 3 s compare what we laid out for with
  // what's real; if anything moved, redo the canvas + house layout, then redraw the wallpaper to match.
  const metrics = () => [innerWidth, innerHeight, window.devicePixelRatio, window.screenX, window.screenY, screen.width, screen.height, screen.availLeft, screen.availTop].join(',');
  let laidFor = null, healTimer = null;
  function heal(force) {
    const m = metrics();
    if (!force && m === laidFor) return;
    laidFor = m;
    resize(); house.layout(W, H);
    clearTimeout(healTimer);
    healTimer = setTimeout(() => { if (metrics() === laidFor) houseWallpaper(); else heal(); }, 1500);
  }
  setInterval(() => heal(), 3000);
  setInterval(() => houseWallpaper(), 60e3); // a wallpaper that failed to apply gets retried
  addEventListener('resize', () => { house.layout(W, H); setTimeout(() => houseWallpaper(), 1500); });
  setTimeout(() => houseWallpaper(), 3000);
  api.on('bob:moved', () => setTimeout(() => heal(true), 1200)); // window snapped back into place
  setInterval(() => { if (house.phase() !== wpKey?.split('-')[0]) houseWallpaper(); }, 5 * 60e3);
  api.on('bob:house-cfg', (on) => { cfg.settings = { ...(cfg.settings || {}), house: on }; if (on) houseWallpaper(true); else wpKey = null; });
  if (location.protocol.startsWith('http')) window.__dbg = () => ({ bob, house }); // dev preview only

  // ---------------- state ----------------
  const spriteW = 16 * S;
  let savedX = null;
  try { savedX = Number(localStorage.getItem('bob.x')); } catch {}
  const bob = {
    x: savedX > 0 && savedX < W - spriteW ? savedX : W * 0.75,
    mode: 'idle',          // idle | sit   (he doesn't wander around any more)
    until: performance.now() + 20000,
    blinkAt: performance.now() + 3000,
    jump: 0, vy: 0,
    sip: 0,
    match: null,           // {team, match}
    music: false, beat: 0,
    musicMood: null,       // happy | sad | calm | romantic | energetic | religious | default
    focus: null,           // {phase:'focus'|'break', endsAt, round}
    mood: null, moodUntil: 0,
    ducked: false,         // you clicked elsewhere -> Bob hides behind the taskbar
    sink: 0,               // 0 = fully up, 1 = only the top of his head peeks out
    waveUntil: 0,
    // picked up with the mouse
    held: false, air: false, airX: 0, airY: 0, airVy: 0, swing: 0, lastMouseX: 0,
    landing: null,         // {type:'soft'|'dizzy'|'dead', at}
    dropFrom: 0,
    drinkUntil: 0, waterUntil: 0, // drinking with you / holding a glass after a reminder
  };
  window.__bob = bob; // handy for dev/preview.html debugging
  const PEEK_ROWS = 7.5;    // hair + eyes + glasses stay visible when ducked
  const STAND_TOP = () => H - 24 * S;
  let cursor = null;        // {x, y} relative to the window (from main, also over the taskbar)
  const cursorNear = () => cursor && Math.abs(cursor.x - (bob.x + spriteW / 2)) < 130 && cursor.y > H - 170 && cursor.y < H + 60;

  // ---------------- clipboard helper: copy text -> translate / summarize / fix / reply ----------------
  const clipBar = $('clip');
  let clipText = '', clipTimer = null;
  function hideClip() { clipBar.classList.add('hidden'); clearTimeout(clipTimer); }
  for (const b of clipBar.querySelectorAll('button[data-a]')) {
    b.onclick = async () => {
      const action = b.dataset.a; hideClip();
      const w = thinking({ translate: '🌍 بترجم', summarize: '📝 بلخّص', fix: '✏️ بصحّح', reply: '✍️ بكتب رد', prompt: '✨ بحسّن البرومبت' }[action]);
      done(w, await api.action({ id: 'clip', input: { action, text: clipText } }));
    };
  }
  $('clip-x').onclick = hideClip;
  api.on('bob:clip', ({ text }) => {
    if (quiet.reason || bob.match) return;
    clipText = text;
    $('clip-prev').textContent = text.replace(/\s+/g, ' ').slice(0, 60) + (text.length > 60 ? '…' : '');
    clipBar.classList.remove('hidden');
    clearTimeout(clipTimer);
    clipTimer = setTimeout(() => { if (!hovering) hideClip(); else clipTimer = setTimeout(hideClip, 6000); }, 9000);
  });

  // ---------------- speech bubble ----------------
  let pages = [], page = 0, hideTimer = null, sticky = false, own = false, work = null;
  const R = { src: null, token: 0 }; // briefing read out loud (see readAloud)
  const RD = { on: false, paused: false, i: -1, later: null, timer: null }; // reader: caption + pause / stop
  // ---- messages: the ones he starts by himself wait for the bubble to be free, and everything stays in a list ----
  // entry: { id, at, pages, unread }. Kept on this PC only, the last 25
  let msgs = []; try { msgs = JSON.parse(localStorage.getItem('bob.msgs') || '[]'); } catch {}
  const waiting = []; let shown = null, quiet = cfg.quiet || { reason: null, until: 0 };
  const saveMsgs = () => { try { localStorage.setItem('bob.msgs', JSON.stringify(msgs)); } catch {} paintMsgs(); };
  const unread = () => msgs.filter((m) => m.unread).length;
  const seen = (m) => { if (m?.unread) { m.unread = false; saveMsgs(); } };
  function remember(p, isNew) {
    const m = { id: Date.now() + Math.random(), at: Date.now(), pages: p.map(({ set, updating, ...x }) => x), unread: isNew };
    if (JSON.stringify(msgs[0]?.pages) === JSON.stringify(m.pages)) msgs.shift(); // the same thing again: once is enough
    msgs = [m, ...msgs].slice(0, 25); saveMsgs(); return m;
  }
  const taken = () => pages.length || RD.on || V.state !== 'off' || D.rec || games.active;
  setInterval(() => { if (waiting.length && !taken()) nextMsg(); }, 1200);
  function nextMsg() { const w = waiting.shift(); if (w) say(w.p, { ...w.opts, notice: null, entry: w.m, sticky: w.opts.notice === 'urgent', own: true }); }
  function say(list, opts = {}) {
    const p = [].concat(list).map((x) => (typeof x === 'string' ? { text: x } : x));
    if (opts.notice) {
      const m = opts.notice === 'ping' ? null : remember(p, true);
      if (opts.keep) return;
      waiting.push({ p, opts, m });
      if (!taken()) nextMsg(); else renderWaiting();
      return;
    }
    if (RD.on && !opts.reading) { RD.later = list; return; } // he's reading the briefing: show it when he's done
    if (!opts.own && !opts.replay && !opts.live && !p[0]?.set && !p.some((x) => x.kind === 'art' || x.kind === 'greet') && p.reduce((n, x) => n + (x.text || '').length, 0) > 60) shown = remember(p, false); // an answer worth going back to
    else shown = opts.entry || null;
    clearInterval(work?.tick); work = null; sticky = Boolean(opts.sticky); own = Boolean(opts.own);
    pages = withRead(p); page = 0; freshPages = null;
    bob.ducked = false; // he comes up to tell you
    if (opts.mood) { bob.mood = opts.mood; bob.moodUntil = performance.now() + (opts.mood === 'angry' ? 4000 : 8000); }
    if (opts.mood === 'celebrate' || opts.mood === 'angry') bob.vy = -9;
    if (opts.mood === 'water') bob.waterUntil = performance.now() + 60000;
    if (opts.mood === 'coffee' && !bob.match && !bob.music) { bob.mode = 'sit'; bob.until = performance.now() + 60000; }
    render();
  }
  // the briefing / emails / news open with their last result: its time shows under it until the new one is here
  let freshPages = null; // the new result, when you're already past the first page of the old one
  function renderAge(p) {
    const e = $('bubble-age'), min = Math.round((Date.now() - p.at) / 60e3), h = Math.round(min / 60), n = (v, one, two, few) => (v === 1 ? one : v === 2 ? two : `${v.toLocaleString('ar-EG')} ${v < 11 ? few : one}`);
    const neu = freshPages && freshPages[0].set === p.set, on = p.at && (p.updating || p.stuck || neu);
    e.classList.toggle('hidden', !on); e.classList.toggle('new', Boolean(neu)); if (!on) return;
    const ago = min < 1 ? 'دلوقتي' : min < 60 ? `من ${n(min, 'دقيقة', 'دقيقتين', 'دقايق')}` : h < 24 ? `من ${n(h, 'ساعة', 'ساعتين', 'ساعات')}` : `من ${n(Math.round(h / 24), 'يوم', 'يومين', 'أيام')}`;
    e.textContent = neu ? '✨ فيه أحدث من ده - دوس هنا' : p.stuck ? `⚠️ مقدرتش أحدّث - ده آخر وضع ${ago}` : `🔄 آخر وضع ${ago} - بحدّث...`;
    e.onclick = neu ? () => say(freshPages) : null;
  }
  const withRead = (b) => (b[0]?.set === 'briefing' ? [{ ...b[0], actions: [{ id: 'read_briefing', label: 'اقرالي الملخص' }] }, ...b.slice(1)] : b);
  api.on('bob:fresh', ({ name, pages: p, failed }) => {
    if (!pages.length || pages[0].set !== name) return; // something else is showing: nothing to replace
    if (failed) { pages = pages.map((x) => ({ ...x, updating: false, stuck: true })); renderAge(pages[page]); return; }
    pages = pages.map((x) => ({ ...x, updating: false }));
    if (page === 0) { pages = withRead(p); render(); } else { freshPages = withRead(p); renderAge(pages[page]); }
  });
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  function renderWaiting() { // "2 more are waiting" under what you're reading
    const n = waiting.length, b = $('bubble-wait'); b.classList.toggle('hidden', !n || !pages.length); if (!n) return;
    const u = waiting.find((w) => w.opts.notice === 'urgent');
    b.classList.toggle('urgent', Boolean(u));
    b.textContent = u ? `${firstLine(u.p[0])} ←` : n === 1 ? '💬 فيه رسالة كمان ←' : `💬 فيه ${n.toLocaleString('ar-EG')} رسايل كمان ←`;
    b.onclick = () => { if (u) { waiting.splice(waiting.indexOf(u), 1); waiting.unshift(u); } seen(shown); nextMsg(); };
  }
  const firstLine = (p) => (p.title || p.text || '').split('\n')[0];
  // long text is set in a clear font; a short first line on top of it stays a pixel title
  function renderText(t, text) {
    const long = text.length > 70 || text.includes('\n'), nl = text.indexOf('\n');
    t.textContent = ''; t.classList.toggle('long', long);
    if (long && nl > 0 && nl < 60 && text.length > nl + 12) t.append(el('b', 'tx-title', text.slice(0, nl)), text.slice(nl + 1).replace(/^\n+/, ''));
    else t.textContent = text;
  }
  function render() {
    clearTimeout(hideTimer); renderWaiting();
    if (!pages.length) { bubble.classList.add('hidden'); stopReading(); return; }
    const p = pages[page];
    bubble.classList.remove('hidden', 'thinking');
    const t = $('bubble-text');
    bubble.classList.toggle('wide', Boolean(p.fixtures || p.rows || p.kind === 'answer' || p.kind === 'art'));
    if (p.fixtures) renderFixtures(t, p);
    else if (p.rows) renderList(t, p);
    else if (p.kind === 'answer') renderAnswer(t, p);
    else if (p.kind === 'art') { // painting of the day: the picture + its name
      t.innerHTML = ''; const fig = el('div', 'art'); const im = el('img'); im.src = p.img; im.alt = ''; fig.append(im, el('div', 'art-cap', p.text)); t.append(fig);
    }
    else renderText(t, String(p.text ?? ''));
    if (p.fixtures || p.rows || p.kind === 'answer' || p.kind === 'art') t.classList.remove('long');
    t.classList.toggle('link', Boolean(p.link));
    t.onclick = p.link ? () => api.open(p.link) : null;
    $('bubble-sub').textContent = p.sub || '';
    renderAge(p);
    const acts = $('bubble-actions'); acts.innerHTML = '';
    if (p.reading) {
      const ctl = (icon, label, fn) => { const b = document.createElement('button'); b.innerHTML = `<svg><use href="#${icon}"/></svg>`; b.append(label); b.onclick = fn; acts.appendChild(b); };
      if (p.ready) ctl(RD.paused ? 'i-play' : 'i-pause', RD.paused ? 'كمّل' : 'استنى', () => readerPause());
      if (p.ready) ctl('i-next', 'اللي بعده', () => RD.skip?.());
      ctl('i-stop', 'كفاية', () => readerStop());
    }
    if (p.wait) { const b = el('button', 'ghost', yx('خلاص، مش عايز', 'خلاص، مش عايزة')); b.onclick = cancelWork; acts.appendChild(b); }
    for (const action of [].concat(p.actions || p.action || [])) {
      const b = document.createElement('button');
      b.innerHTML = `<svg><use href="#${action.id === 'open' ? 'i-link' : action.id === 'copy' ? 'i-copy' : 'i-bolt'}"/></svg>`;
      b.append(action.label);
      b.onclick = async () => {
        b.disabled = true; seen(shown);
        if (action.id === 'msgs') { pages = []; render(); openMenu(true); if (isHidden($('msgs-card'))) toggleCard($('msgs-card')); return; }
        const slow = action.id === 'pages' || action.id === 'draft_reply' || action.id === 'ask_claude';
        const w = slow ? thinking(DOING[action.name] || DOING[action.id]) : null, r = await api.action(action);
        if (w) { done(w, r); return; }
        b.disabled = false;
        if (r) say(Array.isArray(r) ? r : [{ text: r }]);
      };
      acts.appendChild(b);
    }
    if (own && !quiet.reason) { const b = el('button', 'ghost', gx('🌙 سيبني ساعة', '🌙 سيبيني ساعة')); b.title = 'الرسايل هتستناك في القايمة'; b.onclick = () => { seen(shown); pages = []; render(); setQuiet(true); }; acts.appendChild(b); }
    $('bubble-nav').style.display = pages.length > 1 ? 'flex' : 'none';
    $('page-num').textContent = `${page + 1} / ${pages.length}`;
    bubble.classList.toggle('reading', Boolean(p.reading));
    if (p.reading || p.wait || sticky) return; // a reminder stays until you've seen it
    // time to read it: longer text stays longer. While the mouse is on it, it waits
    const words = p.rows ? p.rows.reduce((n, r) => n + String(r.label).length + String(r.sub || '').length, 0) : String(p.text || '').length;
    const ms = page === pages.length - 1 ? Math.min(120e3, Math.max(own ? 25e3 : 40e3, words * 90)) : 90e3;
    const hide = () => { if (hovering) { hideTimer = setTimeout(hide, 5000); return; } pages = []; render(); };
    hideTimer = setTimeout(hide, ms);
  }
  // match cards: team-coloured stripe, both crests, kickoff time in the middle
  function renderFixtures(box, p) {
    box.textContent = '';
    box.append(el('div', 'fx-title', p.title || 'الماتشات'));
    for (const f of p.fixtures) {
      const card = el('div', `fx${f.soon ? ' soon' : ''}`);
      card.style.setProperty('--tc', f.color); card.style.setProperty('--tc2', f.color2);
      const top = el('div', 'fx-top');
      top.append(el('span', 'fx-league', f.league || f.team), el('span', `fx-day${f.live ? ' live' : ''}`, f.live ? '● مباشر' : f.day));
      const side = (name, short, logo, us) => {
        const s = el('div', `fx-team${us ? ' us' : ''}`);
        if (logo) { const i = el('img', 'fx-logo'); i.src = logo; i.alt = ''; i.onerror = () => i.replaceWith(el('span', 'fx-badge', (short || name || '?').slice(0, 3))); s.append(i); }
        else s.append(el('span', 'fx-badge', (short || name || '?').slice(0, 3)));
        s.append(el('span', 'fx-name', name || '?'));
        return s;
      };
      const mid = el('div', 'fx-mid');
      mid.append(el('div', 'fx-time', f.time), el('div', 'fx-vs', 'VS'));
      const row = el('div', 'fx-row');
      row.append(side(f.home, f.homeShort, f.homeLogo, f.homeIsUs), mid, side(f.away, f.awayShort, f.awayLogo, !f.homeIsUs));
      card.append(top, row);
      if (f.venue) card.append(el('div', 'fx-venue', `🏟️ ${f.venue}`));
      box.append(card);
    }
  }
  // Gemini answer: text + source chips
  function renderAnswer(box, p) {
    box.textContent = '';
    box.append(el('div', 'an-text', p.text));
    if (p.sources?.length) {
      const chips = el('div', 'an-src');
      for (const s of p.sources) {
        const c = el('button', 'an-chip'); c.title = s.title;
        c.innerHTML = '<svg><use href="#i-link"/></svg>'; c.append(s.title.replace(/^www\./, ''));
        c.onclick = () => api.openItem({ kind: 'url', target: s.uri });
        chips.append(c);
      }
      box.append(chips);
    }
  }
  // list pages: icon | label + sub | value  (prices, subscriptions, weekly recap)
  // tiny weekly chart: line + area, last point dotted, "الأسبوع ده ▲ 1.2%"; hover a day for its value
  function sparkline({ v, d, change }) {
    const NS = 'http://www.w3.org/2000/svg', w = 96, h = 26, pad = 3;
    const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
    const pts = v.map((y, i) => [pad + (i * (w - 2 * pad)) / (v.length - 1), pad + (1 - (y - lo) / span) * (h - 2 * pad)]);
    const up = change >= 0, col = up ? '#4ade80' : '#f87171';
    const wrap = el('div', 'spark');
    const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', `0 0 ${w} ${h}`); svg.setAttribute('width', w); svg.setAttribute('height', h);
    const mk = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, val] of Object.entries(attrs)) n.setAttribute(k, val); svg.append(n); return n; };
    const line = pts.map((p) => p.map((n) => n.toFixed(1)).join(',')).join(' ');
    mk('polygon', { points: `${pad},${h} ${line} ${w - pad},${h}`, fill: col, opacity: '.14' });
    mk('polyline', { points: line, fill: 'none', stroke: col, 'stroke-width': '1.6', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' });
    const days = ['حد', 'اتنين', 'تلات', 'أربع', 'خميس', 'جمعة', 'سبت'];
    pts.forEach(([x, y], i) => {
      const last = i === pts.length - 1;
      const c = mk('circle', { cx: x, cy: y, r: last ? 2.4 : 5, fill: last ? col : 'transparent' });
      const t = document.createElementNS(NS, 'title'); t.textContent = `${days[new Date(d[i]).getDay()]} ${d[i].slice(5)}: ${v[i].toLocaleString('ar-EG', { maximumFractionDigits: 2 })}`; c.append(t);
    });
    svg.dir = 'ltr';
    wrap.append(svg, el('span', `spark-pct ${up ? 'up' : 'down'}`, `الأسبوع ده ${up ? '▲' : '▼'} ${Math.abs(change).toFixed(1)}%`));
    return wrap;
  }

  function renderList(box, p) {
    box.textContent = '';
    box.append(el('div', 'ls-title', p.title || ''));
    p.rows.forEach((r, i) => {
      const row = el('div', `ls-row${r.tone ? ` ${r.tone}` : ''}${r.open ? ' click' : ''}${r.img ? ' vid' : ''}`);
      const mid = el('div'); mid.className = 'ls-mid';
      mid.append(el('div', 'ls-label', r.label));
      if (r.sub) { const sub = el('div', 'ls-sub', r.sub); if (r.open?.kind === 'path') sub.dir = 'ltr'; mid.append(sub); }
      if (r.spark) mid.append(sparkline(r.spark));
      let lead;
      if (r.img) { lead = el('div', 'ls-thumb'); const im = el('img'); im.src = r.img; im.alt = ''; lead.append(im); if (r.value) lead.append(el('span', 'ls-dur', r.value)); }
      else lead = el('div', 'ls-icon', r.icon || '•');
      const end = el('div', 'ls-end');
      if (!r.img) end.append(el('div', 'ls-value', r.value ?? ''));
      if (r.reveal) end.append(iconBtn('i-folder', 'افتح الفولدر', () => api.openItem({ ...r.open, reveal: true })));
      if (r.act) end.append(iconBtn(r.act.icon || 'i-bolt', r.act.title || '', async () => { const w = thinking(DOING[r.act.id]); done(w, await api.action(r.act)); }));
      row.append(lead, mid, end);
      if (r.title) row.title = r.title;
      if (r.open) {
        row.onclick = async () => { row.classList.add('opening'); await api.openItem(r.open); setTimeout(() => row.classList.remove('opening'), 600); };
        if (i < 9 && p.rows.length > 1) row.dataset.n = i + 1;
      }
      box.append(row);
    });
    if (p.foot) box.append(el('div', 'ls-foot', p.foot));
  }

  $('next').onclick = () => { if (page < pages.length - 1) { page++; render(); } };
  $('prev').onclick = () => { if (page > 0) { page--; render(); } };
  $('bubble-close').onclick = () => { if (work) return cancelWork(); seen(shown); pages = []; render(); };
  bubble.addEventListener('pointerenter', () => seen(shown));

  // ---- waiting for something: says what he's doing, counts when it takes long, and can be cancelled ----
  // const w = thinking('...'); const r = await ...; done(w, r) - an answer you cancelled (or moved on from) is dropped
  const DOING = { football: '⚽ بجيب الماتشات', news: '📰 بقرا الأخبار', emails: '📩 ببص على الإيميلات', prices: '💵 بشوف الأسعار', play_music: '🎧 بدوّر على الأغنية', play_mix: '🎶 بجمّع الأغاني', weather: '🌤️ بشوف الجو', web_answer: '🔎 بدوّر في النت', find_files: '📁 بدوّر في الجهاز', youtube: '▶️ بدوّر على يوتيوب', screen_summary: '🖥️ ببص على الشاشة', draft_reply: '✍️ بكتب الرد', free_games: '🎮 بدوّر على الألعاب', pc_health: '💻 بفحص الجهاز', weekly: '📅 بجمّع الأسبوع', subscriptions: '💳 بشوف الاشتراكات' };
  function thinking(label = '🤔 بفكر') {
    clearInterval(work?.tick);
    const w = work = { at: Date.now(), label };
    seen(shown); shown = null; sticky = own = false;
    pages = [{ text: label, wait: true }]; page = 0; render();
    bubble.classList.add('thinking');
    w.tick = setInterval(() => {
      const s = Math.round((Date.now() - w.at) / 1000);
      if (work !== w || !pages[0]?.wait) { clearInterval(w.tick); return; }
      if (s >= 5) $('bubble-sub').textContent = `${s.toLocaleString('ar-EG')} ثانية${s >= 15 ? ` - النت بطيء شوية، لسه ${gx('شغال', 'شغالة')}` : ''}`;
    }, 1000);
    return w;
  }
  function done(w, r, opts) {
    if (work !== w) return false; clearInterval(w.tick); work = null;
    if (r == null) { if (pages[0]?.wait) { pages = []; render(); } return false; } // he answered some other way
    say(r, opts); return true;
  }
  function cancelWork() { clearInterval(work?.tick); work = null; api.cancel(); pages = []; render(); }
  api.on('bob:doing', (name) => { if (!work || !pages[0]?.wait || !DOING[name]) return; pages[0].text = DOING[name]; $('bubble-text').textContent = DOING[name]; });

  // ---- "leave me for an hour" + the list of messages ----
  const setQuiet = (on) => api.action({ id: 'quiet', input: { on, minutes: 60 } });
  function paintMsgs() {
    const n = unread(), b = $('msgs-btn'), q = $('quiet-btn');
    b.querySelector('span').textContent = n ? `الرسايل (${n.toLocaleString('ar-EG')})` : 'الرسايل'; b.classList.toggle('new', n > 0);
    const at = new Date(quiet.until).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' });
    q.classList.toggle('on', Boolean(quiet.reason));
    q.textContent = quiet.reason === 'hour' ? `🌙 لحد ${at}` : quiet.reason === 'focus' ? '🍅 وقّف التركيز' : quiet.reason === 'gaming' ? `🎮 ${gx('ساكت', 'ساكتة')}` : gx('🌙 سيبني ساعة', '🌙 سيبيني ساعة');
    q.title = quiet.reason === 'hour' ? yx('دوس عشان أرجع أكلمك', 'دوسي عشان أرجع أكلمك') : quiet.reason ? '' : 'مفيش رسايل ولا صوت لمدة ساعة، غير تذكيراتك. الباقي هيستنى في الرسايل';
    if (!isHidden($('msgs-card'))) renderMsgs();
  }
  $('quiet-btn').onclick = async () => {
    if (quiet.reason === 'focus') { const r = await api.action({ id: 'focus' }); if (r) say([{ text: r }]); return; }
    if (quiet.reason !== 'gaming') setQuiet(quiet.reason !== 'hour');
  };
  $('msgs-btn').onclick = () => toggleCard($('msgs-card'));
  let quietFrom = 0;
  api.on('bob:quiet', (q) => {
    const was = quiet.reason; quiet = q; if (q.reason && !was) quietFrom = Date.now();
    paintMsgs(); renderTalk(); if (pages.length && own) render();
    if (!was || q.reason) return; // over: what came meanwhile, in one line
    const n = msgs.filter((m) => m.unread && m.at >= quietFrom).length;
    if (n) { waiting.unshift({ p: [{ text: `👋 ${yx('وانت مشغول جالك', 'وانتي مشغولة جالك')} ${n === 1 ? 'رسالة' : n === 2 ? 'رسالتين' : `${n.toLocaleString('ar-EG')} ${n < 11 ? 'رسايل' : 'رسالة'}`}`, actions: [{ id: 'msgs', label: 'وريني' }] }], opts: { notice: 'normal' }, m: null }); if (!taken()) nextMsg(); }
  });
  function renderMsgs() {
    const box = $('msgs-list'); box.textContent = '';
    if (!msgs.length) { box.append(el('div', 'nt-empty', 'مفيش رسايل لسه\nأي حاجة أقولها هتلاقيها هنا')); return; }
    for (const m of msgs) {
      const p = m.pages[0] || {}, line = firstLine(p) || '🖼️', emoji = /^\p{Extended_Pictographic}\uFE0F?/u.exec(line)?.[0];
      const row = el('button', `ms${m.unread ? ' new' : ''}`), mid = el('div', 'ms-mid');
      const rest = p.rows ? p.rows.map((r) => r.label).join('، ') : String(p.text || '').split('\n').slice(1).join(' ') || p.sub || '';
      mid.append(el('div', 'ms-line', emoji ? line.slice(emoji.length).trim() : line), el('div', 'ms-sub', `${ago(m.at)}${rest ? ` · ${rest}` : ''}`));
      row.append(el('div', 'ms-ic', emoji || '💬'), mid);
      row.onclick = () => { seen(m); say(m.pages, { replay: true, entry: m }); };
      box.append(row);
    }
  }
  $('msgs-clear').onclick = () => { msgs = []; saveMsgs(); };

  // ---------------- menu ----------------
  // The menu stays open while you use it: results (bubble) and the music player open ON TOP of it.
  function openMenu(noFocus) {
    bob.ducked = false;
    if (isHidden(panel)) {
      renderIdeas(); renderTalk(); paintMsgs();
      panel.classList.remove('hidden');
      jingle();
      if (!noFocus && V.state === 'off') setTimeout(() => $('ask-input').focus(), 30);
    }
  }
  async function ask(text) {
    const w = thinking();
    const reply = await api.ask(text); // null: he's already doing it (e.g. reading the briefing)
    if (done(w, reply == null ? null : String(reply).split(/\n{2,}/).filter(Boolean).map((t) => ({ text: t })))) gesture(reply);
  }
  // Gemini has no official "?q=" link, so it opens Google AI Mode (Gemini-powered) with the query.
  const SOURCES = [
    { id: 'files', label: 'الجهاز', color: '#f59e0b', inside: true, hint: 'دوّر على ملف أو برنامج...' },
    { id: 'gemini', label: 'Gemini', color: '#8ab4f8', inside: true, url: 'https://www.google.com/search?udm=50&q=', hint: 'اسأل Gemini وأنا أجاوبك هنا...' },
    { id: 'google', label: 'Google', color: '#34a853', url: 'https://www.google.com/search?q=' },
    { id: 'chatgpt', label: 'ChatGPT', color: '#10a37f', url: 'https://chatgpt.com/?q=' },
    { id: 'claude', label: 'Claude', color: '#d97757', url: 'https://claude.ai/new?q=' },
    { id: 'perplexity', label: 'Perplexity', color: '#20b8cd', url: 'https://www.perplexity.ai/search?q=' },
    { id: 'youtube', label: 'YouTube', color: '#ff3d3d', inside: true, url: 'https://www.youtube.com/results?search_query=', hint: 'دوّر على فيديو...' },
    { id: 'bob', label: NAME, color: cfg.persona?.female ? '#ff9ec7' : '#ffcb47' },
  ];
  // The box talks to Bob. Searching is a choice you make on purpose: 🔎 -> pick where (until you close the
  // menu or tap ✕ on the tag), or start with "?" to search with your default (settings).
  let source = 'bob';
  let searchDefault = cfg.search?.default && cfg.search.default !== 'bob' ? cfg.search.default : 'gemini';
  try { const d = localStorage.getItem('bob.searchDefault'); if (d) searchDefault = d; } catch {}
  function renderSources() {
    const box = $('sources'); box.innerHTML = '';
    for (const s of SOURCES.filter((x) => x.id !== 'bob')) {
      const b = document.createElement('button');
      b.type = 'button'; b.setAttribute('role', 'radio');
      b.style.setProperty('--sc', s.color);
      b.append(el('i', 'dot'), s.label);
      b.setAttribute('aria-checked', String(s.id === source));
      b.onclick = () => { setSource(s.id); box.classList.add('hidden'); $('ask-input').focus(); };
      box.appendChild(b);
    }
    const cur = SOURCES.find((s) => s.id === source) || SOURCES[0];
    $('source-tag').classList.toggle('hidden', cur.id === 'bob');
    $('source-tag').style.setProperty('--sc', cur.color);
    $('source-name').textContent = cur.label;
    $('search-btn').classList.toggle('on', !isHidden($('sources')));
    $('ask-input').placeholder = cur.id === 'bob' ? `اكتب لـ${NAME}...` : cur.hint || `دوّر في ${cur.label}...`;
  }
  const setSource = (id) => { source = id; renderSources(); };
  renderSources();
  $('search-btn').onclick = () => { $('sources').classList.toggle('hidden'); renderSources(); };
  $('source-tag').onclick = () => { setSource('bob'); $('ask-input').focus(); };

  $('ask-form').onsubmit = (e) => {
    e.preventDefault();
    const v = $('ask-input').value.trim();
    if (!v) return;
    $('ask-input').value = '';
    const s = SOURCES.find((x) => x.id === source) || SOURCES[0];
    if (s.id === 'bob') return ask(v);
    if (s.inside) return searchInside(s, v);
    api.open(s.url + encodeURIComponent(v));
    say([{ text: `🔎 فتحتلك "${v}" على ${s.label}` }]);
  };

  // ideas of what to say (they change with the time of day); tapping one asks Bob
  function renderIdeas() {
    const h = new Date().getHours();
    const female = cfg.owner?.female;
    const list = h >= 5 && h < 12
      ? [['☕', 'اقرالي الملخص', { id: 'read_briefing' }], ['🌤️', 'الجو عامل إيه النهارده؟'], ['📩', 'فيه إيميلات مهمة؟']]
      : h >= 12 && h < 18
        ? [['🍅', 'ابدأ تركيز ٢٥ دقيقة', { id: 'focus' }], ['📰', 'إيه آخر الأخبار؟'], ['🎧', 'شغّل مزيكا تركيز']]
        : [[cfg.teams?.length ? '⚽' : '📰', cfg.teams?.length ? 'فيه ماتشات النهارده؟' : 'إيه آخر الأخبار؟'], ['🎧', 'شغّل حاجة هادية'], ['📝', female ? 'فكّريني بكرة الصبح' : 'فكّرني بكرة الصبح']];
    if (XMAS) list.unshift(new Date().getMonth() === 0 ? ['🎄', female ? 'كل سنة وانتي طيبة!' : 'كل سنة وانت طيب!']
      : [['🎄', 'شغّل أغاني كريسماس'], ['🎅', 'فاضل كام يوم على الكريسماس؟'], ['❄️', 'إيه أحلى أفلام كريسماس؟'], ['🎁', 'اقترح هدية كريسماس']][new Date().getDate() % 4]);
    const box = $('ideas'); box.textContent = '';
    let known = true; try { known = Boolean(localStorage.getItem('bob.helpSeen')); } catch {}
    const [icon, text, action] = known ? list[Math.floor(Date.now() / 36e5) % list.length] : ['✨', yx('أول مرة؟ شوف أقدر أعمل إيه', 'أول مرة؟ شوفي أقدر أعمل إيه'), 'help'];
    {
      const b = el('button', null, `${icon} ${known ? 'جرّب: ' : ''}${text}`);
      b.onclick = async () => {
        if (action === 'help') { if (isHidden(helpCard)) toggleCard(helpCard); return; }
        if (!action) return ask(text);
        const r = await api.action(action); if (r) say(Array.isArray(r) ? r : [{ text: r }]);
      };
      box.append(b);
    }
  }

  // tiles: the same four are always up front, in the same place; the rest is under "كمان"
  const FIRST = ['briefing', 'emails', 'player', 'play'];
  const ALL_TILES = [...document.querySelectorAll('#tiles button')].filter((b) => b.dataset.key !== 'football' || cfg.teams?.length);
  $('chips').append(...FIRST.map((k) => ALL_TILES.find((b) => b.dataset.key === k)), $('more-btn'));
  $('more').append(...ALL_TILES.filter((b) => !FIRST.includes(b.dataset.key)));

  // results shown inside Bob: files/apps on this PC, Gemini answer, YouTube videos
  let searchSeq = 0;
  async function searchInside(s, q, live = false) {
    const seq = ++searchSeq;
    const w = live ? null : thinking({ files: `📁 بدوّر على "${q}" في الجهاز`, youtube: `▶️ بدوّر على "${q}" في يوتيوب` }[s.id] || '🔎 بدوّر في النت');
    const r = await api.search(s.id, q);
    if (seq !== searchSeq) return; // a newer search already started
    if (live && !(r[0]?.rows?.length)) return; // while typing, only show when there's something
    if (w) done(w, r); else say(r, { live: true });
  }
  let liveTimer = null;
  $('ask-input').addEventListener('input', () => {
    clearTimeout(liveTimer);
    const v = $('ask-input').value.trim();
    if (source !== 'files' || v.length < 2) return;
    if (!isHidden($('sources'))) { $('sources').classList.add('hidden'); renderSources(); }
    liveTimer = setTimeout(() => searchInside(SOURCES.find((x) => x.id === 'files'), v, true), 280);
  });

  async function busy(btn, fn) {
    btn.classList.add('busy');
    try { await fn(); } finally { btn.classList.remove('busy'); }
  }
  // "المزيد" opens the rest of the menu under the 4 main tiles
  $('more-btn').onclick = () => {
    const open = isHidden($('more'));
    $('more').classList.toggle('hidden', !open); $('more-btn').classList.toggle('on', open);
  };
  ALL_TILES.forEach((b) => (b.onclick = () => busy(b, async () => {
    const d = b.dataset;
    if (d.card) toggleCard($(d.card));
    else if (d.action === 'drink') { const r = await api.action({ id: 'drank' }); if (r) say([{ text: r }]); }
    else if (d.pages) {
      const w = thinking(DOING[d.pages]);
      done(w, (await api.action({ id: 'pages', name: d.pages })) || 'مفيش حاجة جديدة');
    } else if (d.tool) {
      const w = thinking(DOING[d.tool]);
      done(w, (await api.action({ id: d.tool })) || 'تمام');
    } else if (d.action === 'briefing') { const w = thinking('☕ بجمّعلك الجو والإيميلات والأخبار'); done(w, await api.briefing(), { mood: 'coffee' }); }
    else if (d.action === 'player') { isHidden(player) ? openPlayer() : closePlayer(); }
    else if (d.action === 'focus') { const r = await api.action({ id: 'focus' }); if (r) say([{ text: r }]); }
    else if (d.ask) ask(d.ask);
  })));
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (games.active) { games.stop(); return; }
    const card = CARDS.find((c) => !isHidden(c));
    if (work && !isHidden(bubble)) cancelWork(); else if (!isHidden(bubble)) { seen(shown); pages = []; render(); } else if (!isHidden(player)) closePlayer();
    else if (card) { card.classList.add('hidden'); if (card === playCard) play.leave(); } else if (!isHidden(panel)) closeMenu(); else if (V.state !== 'off') api.voice('stop');
  });
  function closeMenu() {
    panel.classList.add('hidden'); $('sources').classList.add('hidden'); setSource('bob');
    $('more').classList.add('hidden'); $('more-btn').classList.remove('on');
    CARDS.forEach((c) => c.classList.add('hidden')); play.leave();
  }

  // ---------------- cards above the menu: notes list + settings ----------------
  const notesCard = $('notes-card'), settingsCard = $('settings-card'), screenCard = $('screen-card'), helpCard = $('help-card');
  const playCard = $('play-card');
  const CARDS = [notesCard, settingsCard, screenCard, helpCard, playCard, $('msgs-card')];
  function toggleCard(card) {
    const open = isHidden(card);
    for (const c of CARDS) c.classList.add('hidden');
    if (play.view === 'song') play.leave(); // your own music comes back
    if (!open) return;
    card.classList.remove('hidden');
    $('more').classList.add('hidden'); $('more-btn').classList.remove('on'); // give the card the room
    if (card === notesCard) api.notes().then(renderNotes);
    else if (card === screenCard) refreshScreen();
    else if (card === helpCard) renderHelp();
    else if (card === playCard) play.menu();
    else if (card === $('msgs-card')) renderMsgs();
    else { setOpen = setWant || 'alerts'; setWant = null; api.settings().then(renderSettings); }
  }

  // "what can I do?": everything he does, how to get to it, and lines to try (tapping one asks him)
  function renderHelp(all = false) {
    const girl = cfg.persona?.female, f = cfg.owner?.female;
    const say_ = (m, w) => (f ? w : m); // you: boy / girl
    $('help-title').textContent = `✨ ${NAME} ${girl ? 'تقدر' : 'يقدر'} ${girl ? 'تعمل' : 'يعمل'} إيه؟`;
    const T = [
      ['🎙️', 'كلّمه بصوتك', `دوس على المايك الكبير، أو اضغط مطوّل على ${NAME}، أو ${keyName(hot.voice)} من أي مكان. ${say_('اتكلم', 'اتكلمي')} عادي وهو ${girl ? 'هترد' : 'هيرد'} ${girl ? 'وتنفّذ' : 'وينفّذ'}.`, []],
      ['☕', 'ملخص الصبح', `أول ما الجهاز يفتح: الجو والإيميلات والأخبار${cfg.teams?.length ? ' والماتشات' : ''}. ${girl ? 'تقراه' : 'يقراه'} بصوت ${girl ? 'وتقدر' : 'وتقدر'} ${say_('تتخطى', 'تتخطي')} أي خبر بـ ⏭.`, ['اقرالي الملخص']],
      ['📩', 'الإيميلات', 'بيقولك على المهم بس، ويكتبلك مسودة رد (عمره ما يبعت لوحده)، ويلم الرسايل اللي ملهاش لازمة.', ['فيه إيميلات مهمة؟']],
      ...(girl ? [
        ['🛍️', 'عروض الجمال', 'عروض السكين كير والميكب الجديدة كل يوم.', ['فيه عروض سكين كير جديدة؟']],
        ['🖼️', 'لوحة اليوم', 'لوحة فنية جديدة كل يوم من متحف المتروبوليتان.', []],
        ['🪴', 'الزرع والبطتين', 'بتفكّرك تسقي الزرع، وبيتها فيه بطتين بيلعبوا.', []],
      ] : []),
      ...(cfg.teams?.length ? [['⚽', 'الكورة', 'مواعيد الماتشات، والجول أول ما يتجاب، والنتيجة في الآخر.', ['فيه ماتشات النهارده؟']]] : []),
      ['📰', 'الأخبار والأسعار', 'أهم الأخبار بالمصري، وأسعار الدولار والدهب.', ['إيه آخر الأخبار؟', 'الدولار بكام النهارده؟']],
      ['🎧', 'المزيكا', 'بيشغّل من سبوتيفاي، ويعرض الكلمات، ويرقص على الإيقاع.', ['شغّل حاجة هادية']],
      ['🍅', 'وضع التركيز', `تايمر بومودورو، ولو فتحت يوتيوب وقت التركيز ${girl ? 'هتزعقلك' : 'هيزعقلك'} 😤`, ['ابدأ تركيز ٢٥ دقيقة']],
      ['📝', 'نوتات وتفكير', 'نوتات لاصقة على الديسكتوب، و"فكّرني" في أي وقت.', [say_('فكّرني بعد ساعة أكلم ماما', 'فكّريني بعد ساعة أكلم ماما')]],
      ['💧', 'تذكير المية', 'كل شوية يفكّرك تشرب مية (من الإعدادات تغيّر المدة).', []],
      ['⌨️', 'الكتابة بالصوت', keyName(hot.type) + ' ' + say_('اتكلم', 'اتكلمي') + ' وهو يكتب مكان الماوس · ' + keyName(hot.translate) + ' يترجم وهو بيكتب · ' + keyName(hot.prompt) + ' يحسّن الكلام المتعلّم.', []],
      ['📋', 'مساعد النسخ', 'لما ' + say_('تنسخ', 'تنسخي') + ' كلام يعرض عليك: ترجم / لخّص / صحّح.', []],
      ['🖥️', 'الشاشة والملفات', 'يلخّص اللي على الشاشة، ويقفل ويصغّر البرامج، ويدوّر على أي ملف أو برنامج في الجهاز (🔎 ← الجهاز).', []],
      ['🔎', 'البحث والأسئلة', 'اكتبله أو قوله أي حاجة وهو يفهم: يجاوبك بنفسه، أو يدوّر في جوجل/يوتيوب/الجهاز، أو يشغّل من سبوتيفاي. ولو عايز مكان معين دوس 🔎.', ['دوّرلي على مطاعم سوشي قريبة', 'مين كسب كاس العالم ٢٠٢٢؟']],
      ['🎯', 'نلعب سوا', 'حرب تلج وضربات جزاء وامسكني وXO وحجر ورقة مقص وخمّن الأغنية. وكل يوم تحدي بيكسبك هدية للبسه أو بيته.', ['يلا نلعب']],
      ['🎮', 'الألعاب المجانية', 'يقولك على الألعاب اللي بقت ببلاش، ولما تلعب يسكت ويقفل الحاجات اللي بتتقّل الجهاز.', []],
      ['💳', 'الاشتراكات والأسبوع', 'يفكّرك بمواعيد الاشتراكات، ويعملك ملخص للأسبوع.', []],
      ['🏠', `بيت ${NAME}`, `لما الديسكتوب يبقى فاضي ${girl ? 'بيتها' : 'بيته'} بيظهر ${girl ? 'وتعيش' : 'ويعيش'} فيه. ${say_('شيله', 'شيليه')} واسحبه لأي مكان.`, []],
    ];
    // the descriptions are written for Bob talking to a guy: flip the verbs for Noga / for a girl
    const SHE = [['عمره ما يبعت لوحده', 'عمرها ما تبعت لوحدها'], ['بيقولك', 'بتقولك'], ['ويكتبلك', 'وتكتبلك'], ['ويلم', 'وتلم'], ['بيشغّل', 'بتشغّل'], ['ويعرض', 'وتعرض'], ['ويرقص', 'وترقص'], ['يفكّرك', 'تفكّرك'], ['وهو يكتب', 'وهي تكتب'], ['يعرض عليك', 'تعرض عليك'], ['يلخّص', 'تلخّص'], ['ويقفل ويصغّر', 'وتقفل وتصغّر'], ['ويدوّر', 'وتدوّر'], ['يدوّر في', 'تدوّر في'], ['يقولك', 'تقولك'], ['يسكت ويقفل', 'تسكت وتقفل'], ['ويعملك', 'وتعملك'], ['وهو', 'وهي']];
    const HER = [['تشرب مية', 'تشربي مية'], ['تغيّر المدة', 'تغيّري المدة'], ['لما تلعب', 'لما تلعبي'], ['دوس 🔎 واختار', 'دوسي 🔎 واختاري'], ['ابدأ كلامك', 'ابدئي كلامك'], ['فتحت يوتيوب', 'فتحتي يوتيوب'], ['دوس على المايك', 'دوسي على المايك'], ['أو اضغط', 'أو اضغطي'], ['شيله', 'شيليه']];
    const fix = (s) => { for (const [a, b] of [...(girl ? SHE : []), ...(f ? HER : [])]) s = s.split(a).join(b); return s; };
    // how to play with him (mouse, voice, keys) — written per gender directly
    const v = (m, w) => (girl ? w : m), him = v('ه', 'ها'), he = v('هو', 'هي');
    const HOW = [
      ['👆', 'دوسة واحدة', `${say_('دوس', 'دوسي')} على ${NAME} ${v('يفتح', 'تفتح')} القايمة، ودوسة تانية ${v('يقفلها', 'تقفلها')}.`, []],
      ['✋', 'اضغط مطوّل = اتكلم', `${say_('اضغط', 'اضغطي')} على ${NAME} وسيب${say_('', 'ي')}${him} لما ${say_('تخلص', 'تخلصي')} كلام، زي اللاسلكي.`, []],
      ['🫳', 'شيله وحرّكه', `اسحب${say_('', 'ي')}${him} لأي مكان على الشاشة. لو سبت${say_('', 'ي')}${him} في الهوا ${v('هيقع ويدوخ', 'هتقع وتدوخ')} 😵، وفي البيت ${v('بيتحط', 'بتتحط')} مكان ما ${say_('تسيب', 'تسيبي')}${him}.`, []],
      ['🏠', 'جوه البيت', `${say_('دوس', 'دوسي')} على أي حاجة في البيت (السرير، المكتب، التلاجة، الكنبة...) و${he} ${v('يروح يعملها', 'تروح تعملها')}، ولو ${say_('دوست', 'دوستي')} على ${cfg.pets === 'ducks' || (cfg.pets == null && girl) ? 'البطتين' : 'بندق'} ${v('يلعب', 'تلعب')} ${cfg.pets === 'ducks' || (cfg.pets == null && girl) ? 'معاهم' : 'معاه'}.`, []],
      ['🗣️', 'كلّم' + him + ' عادي', `مش محتاج أوامر محددة: "${v('شغّل', 'شغّلي')} عمرو دياب"، "دوّر على لابتوب في جوجل"، "الجو بكرة إيه؟"، "${v('افتكر', 'افتكري')} إن قهوتي من غير سكر"، "${v('فكّرني', 'فكّريني')} الساعة ٥ أكلم ماما".`, [v('افتكر إن قهوتي من غير سكر', 'افتكري إن قهوتي من غير سكر')]],
      ['⌨️', 'من أي مكان', keyName(hot.voice) + ' تكلّم' + him + ' من غير ما تفتح القايمة · Esc يقفل أي حاجة مفتوحة.', []],
    ];
    const box = $('help-list'); box.textContent = '';
    try { localStorage.setItem('bob.helpSeen', '1'); } catch {}
    const rowsOf = (list, flip) => { for (const [icon, title, raw, tries] of list) {
      const row = el('div', 'hp'), txt = el('div', 'hp-text'); txt.append(el('b', null, title), el('div', 'hp-how', flip ? fix(raw) : raw));
      if (tries.length) { const t = el('div', 'hp-try'); for (const q of tries) { const b = el('button', 'mini', `جرّب: ${q}`); b.onclick = () => { helpCard.classList.add('hidden'); if (q === 'اقرالي الملخص') api.action({ id: 'read_briefing' }); else ask(q); }; t.append(b); } txt.append(t); }
      row.append(el('div', 'hp-icon', icon), txt); box.append(row);
    } };
    if (!all) { // five things are enough to start; the rest is one tap away
      rowsOf([
        ['💬', yx('اكتبله أو قوله', 'اكتبيله أو قوليله').replace(/له/g, gx('له', 'لها')), `سؤال، أغنية، تذكير... بالكتابة أو بالمايك (${keyName(hot.voice)}).`, []],
        ['☕', 'الملخص والإيميلات', 'الجو والأخبار والإيميلات المهمة في مكان واحد.', []],
        ['🎧', 'المزيكا', `${yx('اكتب', 'اكتبي')} اسم أغنية أو مزاجك، من سبوتيفاي أو يوتيوب.`, []],
        ['🌙', `لو ${yx('مشغول', 'مشغولة')}`, `"${gx('سيبني', 'سيبيني')} ساعة"، واللي يفوتك هتلاقيه في "الرسايل".`, []],
        ['🏠', 'البيت واللعب', `${gx('بيته', 'بيتها')} بيظهر لما الديسكتوب يفضى، و"نلعب" فيها ألعاب وهدايا.`, []],
      ]);
      const more = el('button', 'mini hp-more', `كل اللي ${gx('بيعمله', 'بتعمله')} (${(HOW.length + T.length).toLocaleString('ar-EG')})`); more.onclick = () => { renderHelp(true); box.scrollTop = 0; };
      box.append(more); return;
    }
    box.append(el('div', 'st-group', `🤝 إزاي ${say_('تتعامل', 'تتعاملي')} مع ${NAME}`));
    rowsOf(HOW);
    box.append(el('div', 'st-group', `✨ ${NAME} ${v('يقدر', 'تقدر')} ${v('يعمل', 'تعمل')} إيه`));
    rowsOf(T, true);
  }
  document.querySelectorAll('.close-card').forEach((b) => (b.onclick = () => { b.closest('.sub').classList.add('hidden'); if (b.closest('#play-card')) play.leave(); }));
  document.querySelectorAll('[data-notes]').forEach((b) => (b.onclick = () => api.notes(b.dataset.notes).then(renderNotes)));

  const ago = (t) => {
    const m = Math.round((Date.now() - (t || 0)) / 60000);
    if (m < 1) return 'دلوقتي';
    if (m < 60) return `من ${m} دقيقة`;
    if (m < 1440) return `من ${Math.round(m / 60)} ساعة`;
    const d = Math.round(m / 1440);
    return d === 1 ? 'امبارح' : d < 30 ? `من ${d} يوم` : new Date(t).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' });
  };
  const iconBtn = (icon, title, fn, cls = '') => {
    const b = el('button', `icon-btn ${cls}`); b.title = title; b.innerHTML = `<svg><use href="#${icon}"/></svg>`;
    b.onclick = (e) => { e.stopPropagation(); fn(); };
    return b;
  };
  function renderNotes(list = []) {
    const box = $('notes-list'); box.textContent = '';
    if (!list.length) {
      box.append(el('div', 'nt-empty', 'مفيش نوتات لسه ✍️\nدوس "جديدة" واكتب اللي في دماغك'));
      return;
    }
    for (const n of list) {
      const row = el('div', `nt${n.open ? '' : ' closed'}`);
      row.style.setProperty('--nc', n.color);
      const first = (n.text || '').trim().split('\n')[0];
      const txt = el('div', 'nt-text');
      txt.append(el('div', `nt-line${first ? '' : ' empty'}`, first || 'نوتة فاضية'),
        el('div', 'nt-meta', `${n.open ? '👁️ ظاهرة' : '🙈 مستخبية'} · ${n.pinned ? '📌 · ' : ''}${ago(n.at)}`));
      const acts = el('div', 'nt-acts');
      acts.append(
        n.open ? iconBtn('i-x', 'خبّيها', () => api.notes('hide', n.id).then(renderNotes))
               : iconBtn('i-eye', 'اظهرها', () => api.notes('show', n.id).then(renderNotes)),
        iconBtn('i-trash', 'امسحها', () => {
          if (!n.text.trim() || confirm(`تمسح "${first.slice(0, 30)}"؟`)) api.notes('delete', n.id).then(renderNotes);
        }, 'del'),
      );
      row.append(el('div', 'nt-color'), txt, acts);
      row.onclick = () => api.notes('show', n.id).then(renderNotes);
      box.append(row);
    }
    const foot = el('div', 'sub-foot');
    const hideAll = el('button', 'mini', '🙈 خبّي الكل'); hideAll.onclick = () => api.notes('hideAll').then(renderNotes);
    foot.append(hideAll); box.append(foot);
  }
  api.on('bob:notes', (list) => { if (!isHidden(notesCard)) renderNotes(list); });

  // settings: one section open at a time, so nothing scrolls forever
  let setOpen = 'alerts', setWant = null;
  function openSettings(section) {
    pages = []; render(); bob.ducked = false; panel.classList.remove('hidden'); renderIdeas(); renderTalk(); paintMsgs();
    setWant = section; if (!isHidden(settingsCard)) settingsCard.classList.add('hidden'); toggleCard(settingsCard);
  }
  function renderSettings(s = {}) {
    if (s.hotkeys) hot = s.hotkeys;
    const list = $('settings-list'), top = list.scrollTop; list.textContent = '';
    let box = null;
    // a section: its title is a button; only the open one has its rows
    const section = (id, title, note, fill) => {
      const open = setOpen === id, head = el('button', `st-sec${open ? ' open' : ''}`, title);
      if (note) head.append(el('small', null, note));
      head.setAttribute('aria-expanded', String(open));
      head.onclick = () => { setOpen = open ? null : id; renderSettings(s); };
      list.append(head); if (!open) return;
      box = el('div', 'st-body'); list.append(box); fill();
    };
    const row = (icon, label, hint, control) => {
      const r = el('div', 'st'); const l = el('div', 'st-label', label);
      if (hint) l.append(el('small', null, hint));
      r.append(el('div', 'st-icon', icon), l, control); box.append(r);
    };
    const set = (k, v) => {
      if (k === 'searchSource') { searchDefault = v; try { localStorage.setItem('bob.searchDefault', v); } catch {} }
      return api.settings(k, v).then(renderSettings);
    };
    const toggle = (k, label) => { const b = el('button', `switch${s[k] ? ' on' : ''}`); b.setAttribute('role', 'switch'); b.setAttribute('aria-label', label || k); b.setAttribute('aria-checked', String(Boolean(s[k]))); b.onclick = () => set(k, !s[k]); return b; };
    const sw = (icon, label, hint, k) => row(icon, label, hint, toggle(k, label));
    const seg = (k, opts) => {
      const w = el('div', 'seg');
      for (const [v, label] of opts) { const b = el('button', s[k] === v ? 'on' : '', label); b.onclick = () => set(k, v); w.append(b); }
      return w;
    };

    section('alerts', '🔔 التنبيهات', null, () => {
      sw('💧', gx('فكّرني أشرب مية', 'فكّريني أشرب مية'), s.waterOn ? `كل ${s.waterEvery} دقيقة` : 'مقفول', 'waterOn');
      if (s.waterOn) {
        row('⏱️', 'كل قد إيه؟', null, seg('waterEvery', [[30, '30د'], [45, '45د'], [60, 'ساعة'], [90, '1.5س']]));
        sw('🗣️', gx('يقولها بصوته كمان', 'تقولها بصوتها كمان'), null, 'waterVoice');
      }
      sw('📩', gx('يقولي على الإيميل المهم', 'تقولي على الإيميل المهم'), 'العروض والنشرات بتروح للرسايل من غير إزعاج', 'mailNotify');
      sw('🎮', 'لما تنزل لعبة ببلاش', 'Epic و Steam', 'gamesNotify');
      sw('☕', 'صباح الخير أول ما الجهاز يفتح', gx('وبيجهّز الملخص', 'وبتجهّز الملخص'), 'briefingOnStartup');
    });
    section('me', `${GIRL ? '👧' : '🧑'} ${NAME}`, null, () => {
      sw('🔊', gx(`${NAME} يتكلم بصوته`, `${NAME} تتكلم بصوتها`), 'الملخص والتذكيرات', 'briefingVoice');
      const vol = s.voiceVolume ?? 100;
      const w = el('div', 'st-vol'); const num = el('span', 'st-volnum', `${vol}%`);
      const r = document.createElement('input'); r.type = 'range'; r.min = 0; r.max = 100; r.step = 5; r.value = vol;
      r.setAttribute('aria-label', 'علو الصوت');
      r.oninput = () => { num.textContent = `${r.value}%`; setVolume(Number(r.value)); };
      r.onchange = () => { setVolume(Number(r.value), true); api.settings('voiceVolume', Number(r.value)); };
      w.append(r, num);
      row(vol === 0 ? '🔇' : '🔉', 'علو الصوت', null, w);
      sw('🏠', `بيت ${NAME} على الديسكتوب`, 'بيظهر لما مفيش برامج مفتوحة', 'house');
      if (s.screens?.length > 1) row('🖥️', gx(`${NAME} يقف على أنهي شاشة؟`, `${NAME} تقف على أنهي شاشة؟`), 'من الشمال لليمين', seg('screen', s.screens.map((x) => [x.id, x.label])));
      sw('🥁', gx('يطبّل مع كتابتك', 'تطبّل مع كتابتك'), gx('بيعرف إن فيه زرار اتداس بس، مش أنهي زرار', 'بتعرف إن فيه زرار اتداس بس، مش أنهي زرار'), 'typing');
      sw('📋', 'مساعد النسخ', yx('ترجم / لخّص / صحّح لما تنسخ كلام', 'ترجم / لخّص / صحّح لما تنسخي كلام'), 'clipboardHelper');
      sw('🕹️', 'وضع الجيمنج لوحده', gx('بيسكت لما ', 'بتسكت لما ') + yx('تلعب', 'تلعبي'), 'autoGaming');
      row('🍅', 'مدة التركيز', 'بالدقايق', seg('focusMinutes', [[25, '25'], [45, '45'], [50, '50'], [90, '90']]));
    });
    section('keys', '⌨️ الاختصارات', Object.keys(s.hotTaken || {}).length ? '⚠️ فيه اختصار مش شغال' : null, () => hotRows(s, row));
    section('accounts', '🔑 المفاتيح والإيميلات', null, () => { const b = box; b.append(el('div', 'nt-empty', '...')); api.accounts('info').then((x) => accountRows(b, x)); });
    section('other', '⚙️ حاجات تانية', null, () => {
      const btns = el('div', 'st-btns');
      const mk = (label, fn, cls = '') => { const b = el('button', `mini ${cls}`, label); b.onclick = fn; btns.append(b); };
      mk(s.spotify ? '🎧 سبوتيفاي متوصل ✓' : '🎧 وصّل سبوتيفاي', () => api.app('spotify'));
      mk('📝 افتح config.json', () => api.app('config'));
      mk(gx(`🙈 خبّي ${NAME}`, `🙈 خبّي ${NAME}`), () => api.app('hide'));
      mk(`⏻ اقفل ${NAME}`, () => { if (confirm(`تقفل ${NAME} خالص؟`)) api.app('quit'); }, 'danger');
      box.append(btns); if (s.version) box.append(el('div', 'ls-foot', `إصدار ${s.version}`));
    });
    list.scrollTop = top;
  }
  // shortcuts: press the button, then the keys you want
  function hotRows(s, row) {
    const names = { voice: ['🎙️', `${yx('كلّم', 'كلّمي')}${gx('ه', 'ها')} بالصوت`], type: ['✍️', 'اكتب بصوتك في أي مكان'], translate: ['🌍', 'اتكلم عربي واكتب إنجليزي'], prompt: ['✨', 'حسّن البرومبت المتحدد'] };
    for (const [id, [icon, label]] of Object.entries(names)) {
      const b = el('button', 'mini hot', keyName(s.hotkeys?.[id])); b.dir = 'ltr';
      row(icon, label, s.hotTaken?.[id] ? '⚠️ فيه برنامج تاني واخده - غيّره' : null, b);
      const hint = b.parentElement.querySelector('.st-label'); if (s.hotTaken?.[id]) hint.classList.add('bad');
      b.onclick = async () => {
        await api.hotkey('pause'); b.textContent = '...'; b.classList.add('rec');
        const say_ = (t) => { let x = hint.querySelector('small'); if (!x) { x = el('small'); hint.append(x); } x.textContent = t; };
        say_(yx('دوس الاختصار الجديد (Esc للإلغاء)', 'دوسي الاختصار الجديد (Esc للإلغاء)'));
        const end = async (combo) => {
          removeEventListener('keydown', on, true); removeEventListener('blur', off);
          const r = await api.hotkey(combo ? 'set' : 'resume', id, combo);
          renderSettings({ ...s, hotkeys: r.hotkeys, hotTaken: r.hotTaken });
          if (r.error) { const x = [...document.querySelectorAll('#settings-list .hot')][Object.keys(names).indexOf(id)]?.parentElement.querySelector('.st-label'); if (x) { x.classList.add('bad'); let m = x.querySelector('small'); if (!m) { m = el('small'); x.append(m); } m.textContent = `⚠️ ${r.error}`; } }
        };
        const off = () => end(null);
        const on = (e) => {
          e.preventDefault(); e.stopImmediatePropagation();
          if (e.key === 'Escape') return end(null);
          if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return;
          const k = /^Key[A-Z]$/.test(e.code) ? e.code.slice(3) : /^Digit\d$/.test(e.code) ? e.code.slice(5) : /^F\d+$/.test(e.code) ? e.code : e.code === 'Space' ? 'Space' : null;
          if (!k || !(e.ctrlKey || e.altKey)) return say_('لازم Ctrl أو Alt مع حرف أو رقم');
          end([e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', k].filter(Boolean).join('+'));
        };
        addEventListener('keydown', on, true); addEventListener('blur', off);
      };
    }
  }
  // keys + mailboxes: what's saved is never shown, only that it's there
  function accountRows(box, info, msg) {
    box.textContent = '';
    const note = el('div', `ac-msg${msg?.bad ? ' bad' : ''}`, msg?.text || '');
    const send = async (btn, cmd, value, ok) => { // answers under the form that asked
      const was = btn.textContent; btn.disabled = true; btn.textContent = '... بجرّب';
      const r = await api.accounts(cmd, value); btn.disabled = false; btn.textContent = was;
      if (r.error) { note.className = 'ac-msg bad'; note.textContent = `✗ ${r.error}`; btn.closest('form')?.after(note); return; }
      accountRows(box, r, { text: `✓ ${ok}` });
    };
    const field = (ph, secret) => { const i = document.createElement('input'); i.type = secret ? 'password' : 'text'; i.placeholder = ph; i.autocomplete = 'off'; i.dir = 'ltr'; i.setAttribute('aria-label', ph); return i; };
    const form = (inputs, label, go) => { const f = el('form', 'ac-form'); const b = el('button', 'mini accent', label); b.type = 'submit'; f.append(...inputs, b); f.onsubmit = (e) => { e.preventDefault(); go(b); }; return f; };
    const link = (label, url) => { const a = el('button', 'mini', label); a.type = 'button'; a.onclick = () => api.open(url); return a; };
    if (msg) box.append(note);
    const KEYS = [
      ['gemini', '✨', 'Gemini', gx('صوته وفهمه (ببلاش)', 'صوتها وفهمها (ببلاش)'), 'https://aistudio.google.com/apikey'],
      ['youtube', '▶️', 'يوتيوب ميوزيك', 'عشان المزيكا (ببلاش)', 'https://console.cloud.google.com/apis/library/youtube.googleapis.com'],
      ['spotify', '🎧', 'Spotify Client ID', 'محتاج حساب Premium', 'https://developer.spotify.com/dashboard'],
      ['claude', '🧠', 'Claude', 'اختياري، بفلوس', 'https://console.anthropic.com/settings/keys'],
    ];
    for (const [name, icon, title, hint, url] of KEYS) {
      const have = info.keys?.[name], r = el('div', 'st'), l = el('div', 'st-label', title); l.append(el('small', null, have ? '✓ محفوظ' : hint));
      const b = el('button', 'mini', have ? 'غيّره' : 'ضيفه'); let f = null;
      b.onclick = () => {
        if (f) { f.remove(); f = null; return; }
        const i = field('الصق المفتاح هنا', true); f = form([i], 'احفظ', (btn) => i.value.trim() && send(btn, 'key', { name, key: i.value }, `${title} شغال`));
        const x = el('div', 'ac-links'); x.append(link('منين أجيبه؟', url));
        if (have) { const d = el('button', 'mini danger', 'شيله'); d.type = 'button'; d.onclick = () => { if (confirm(`أشيل مفتاح ${title}؟`)) send(d, 'key', { name, key: '' }, `شيلت مفتاح ${title}`); }; x.append(d); }
        f.append(x); r.after(f); i.focus();
      };
      r.append(el('div', 'st-icon', icon), l, b); box.append(r);
    }
    box.append(el('div', 'st-group', 'الإيميلات'));
    for (const m of info.mails || []) {
      const r = el('div', 'st'), l = el('div', 'st-label ltr', m.user), d = el('button', 'mini danger', 'شيله');
      d.onclick = () => { if (confirm(`أشيل ${m.user} من عندي؟ (الإيميل نفسه مش هيتأثر)`)) send(d, 'unmail', { user: m.user }, 'شيلته'); };
      r.append(el('div', 'st-icon', '📩'), l, d); box.append(r);
    }
    const u = field('الإيميل'), p = field('الباسورد', true), h = field('سيرفر IMAP (لو مش عارفه سيبه فاضي)');
    const gm = () => /@(gmail|googlemail)\./i.test(u.value); const paint = () => { h.classList.toggle('hidden', gm() || !u.value.includes('@')); p.placeholder = gm() ? 'App Password (١٦ حرف)' : 'الباسورد'; help.classList.toggle('hidden', !gm()); };
    const help = link('منين أجيب App Password؟', 'https://myaccount.google.com/apppasswords');
    u.oninput = paint; const f = form([u, p, h], 'ضيف الإيميل', (btn) => send(btn, 'mail', { user: u.value, pass: p.value, host: gm() ? '' : h.value }, 'الإيميل اتوصل')); f.append(help); paint();
    box.append(f, el('div', 'ls-foot', 'كل ده بيتحفظ على الجهاز ده بس'));
  }

  // ---------------- the screen card: what's in front + open windows ----------------
  let scState = null;
  async function refreshScreen(cmd, hwnd) {
    scState = await api.screen(cmd, hwnd);
    const t = scState.target, box = $('sc-target'); box.textContent = '';
    const txt = el('div'); txt.style.minWidth = '0';
    txt.append(el('div', 'sc-proc', t ? `الشباك اللي قدامك · ${t.proc}` : 'مفيش شباك مفتوح'), el('div', 'sc-title', t?.title || '—'));
    box.append(el('div', 'st-icon', '🪟'), txt);
    const live = scState.apps.find((a) => a.hwnd === t?.hwnd);
    screenCard.querySelector('[data-sc=max]').textContent = live?.max ? '🗗 رجّع' : '⬜ كبّر';
    const list = $('sc-apps'); list.textContent = '';
    if (!scState.apps.length) list.append(el('div', 'nt-empty', 'مفيش برامج مفتوحة على الشاشة 🏠'));
    for (const a of scState.apps) {
      const row = el('div', `sc-app${a.hwnd === t?.hwnd ? ' cur' : ''}`);
      const tt = el('div', 't'); tt.append(el('small', null, a.proc), a.title); tt.title = a.title;
      const acts = el('div', 'a');
      const b = (label, title, cmd, cls = '') => { const x = el('button', `icon-btn ${cls}`, label); x.title = title; x.onclick = () => refreshScreen(cmd, a.hwnd); return x; };
      acts.append(b('↗', 'هاته قدام', 'restore'), b('➖', 'صغّر', 'min'), b('✕', 'اقفل', 'close', 'del'));
      row.append(tt, acts); list.append(row);
    }
  }
  screenCard.querySelectorAll('[data-sc]').forEach((b) => (b.onclick = () => busy(b, async () => {
    const c = b.dataset.sc;
    if (c === 'look') { const w = thinking(DOING.screen_summary); done(w, await api.screen('look')); return; }
    if (c === 'close' && scState?.target && !confirm(`تقفل "${scState.target.title.slice(0, 40)}"؟`)) return;
    await refreshScreen(c === 'max' ? 'max' : c, c === 'minall' ? 0 : scState?.target?.hwnd);
  })));
  $('sc-ask').onsubmit = async (e) => {
    e.preventDefault();
    const q = $('sc-q').value.trim(); if (!q) return;
    $('sc-q').value = ''; const w = thinking(DOING.screen_summary); done(w, await api.screen('look', 0, q));
  };

  // ---------------- mini music player (headphones / 🎧) ----------------
  let pl = null, plAt = 0, plTimer = null, lastVol = 50, volTimer = null, dragVol = false;
  function showPlayer(st) {
    pl = st; plAt = performance.now();
    const ok = st.state === 'ok';
    player.classList.toggle('off', !ok && st.state !== 'idle');
    const none = st.state === 'disconnected' || st.state === 'noid'; // nowhere to play from yet
    $('np-connect').classList.toggle('hidden', !none);
    $('np-connect').textContent = st.state === 'noid' ? '🔑 ظبط المزيكا' : '🔗 وصّل سبوتيفاي'; $('np-connect').dataset.to = st.state;
    $('np-title').textContent = ok ? st.title : none ? 'المزيكا لسه مش متوصلة' : st.state === 'idle' ? yx('تحب تسمع إيه؟', 'تحبي تسمعي إيه؟') : 'المزيكا مش بترد';
    $('np-artist').textContent = ok ? st.artist : none ? 'سبوتيفاي أو يوتيوب، واحد كفاية' : st.state === 'idle' ? `${yx('اكتب', 'اكتبي')} اسم أغنية تحت${st.from?.length ? ` · ${st.from.join(' و')}` : ''}` : '';
    $('np-art').src = (ok && st.art) || '';
    $('np-toggle').textContent = ok && st.playing ? '⏸' : '▶';
    if (st.volume != null && !dragVol) { $('np-range').value = st.volume; $('np-volnum').textContent = st.volume; }
    $('np-mute').textContent = st.volume === 0 ? '🔇' : '🔊';
    $('np-vol').style.opacity = ok && st.canVolume === false ? 0.35 : '';
    $('np-msg').textContent = st.error || '';
    const ad = $('np-ad'); ad.classList.toggle('hidden', !(ok && st.ad)); ad.disabled = !st.canSkip; ad.textContent = st.canSkip ? '⏩ تخطّي الإعلان' : 'إعلان من يوتيوب، لسه مينفعش يتخطّى';
    $('np-shuffle').classList.toggle('on', Boolean(ok && st.shuffle));
    $('np-repeat').classList.toggle('on', Boolean(ok && st.repeat && st.repeat !== 'off'));
    $('np-repeat').classList.toggle('one', ok && st.repeat === 'track');
    $('np-repeat').title = { off: 'تكرار: مقفول', context: 'تكرار: القايمة كلها', track: 'تكرار: الأغنية دي' }[st.repeat || 'off'];
    if (ok && st.id !== tab.track) { tab.track = st.id; if (tab.name) loadTab(); } // new song -> refresh lyrics / queue
  }

  // ---- the little screen for YouTube Music / SoundCloud songs (driven by the main process) ----
  const screenEl = $('screen'), screenFrame = $('screen-frame');
  let mediaOrigin = null, mediaReady = false, mediaQueue = [];
  const toMedia = (m) => { if (mediaReady) screenFrame.contentWindow.postMessage({ bobMedia: true, ...m }, mediaOrigin); else mediaQueue.push(m); };
  window.addEventListener('message', (e) => {
    if (!mediaOrigin || e.origin !== mediaOrigin || e.source !== screenFrame.contentWindow || !e.data?.bobMedia) return;
    const m = e.data;
    if (m.type === 'hello') { mediaReady = true; mediaQueue.splice(0).forEach(toMedia); return; }
    api.embedState({ type: m.type, source: m.source, playing: Boolean(m.playing), progress: Number(m.progress) || 0, duration: Number(m.duration) || 0 });
  });
  api.on('bob:embed', (m) => {
    if (m.cmd === 'load') {
      $('screen-src').textContent = m.item.source === 'youtube' ? '▶ YouTube Music' : '☁ SoundCloud';
      screenEl.classList.remove('hidden');
      if (!mediaOrigin) { mediaOrigin = new URL(m.url).origin; screenFrame.src = m.url; }
      toMedia({ cmd: 'volume', value: m.volume });
      toMedia({ cmd: 'load', item: m.item });
    } else if (m.cmd === 'stop') { toMedia({ cmd: 'stop' }); screenEl.classList.add('hidden'); }
    else toMedia(m);
  });
  $('screen-stop').onclick = () => { api.player('stop'); };

  // ---- lyrics + queue inside the player ----
  const tab = { name: null, track: null, lyrics: null, nowIdx: -1, queueAt: 0 };
  const fmt = (ms) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  async function loadTab() {
    const box = $('np-extra'); tab.nowIdx = -1;
    if (tab.name === 'lyrics') {
      if (pl?.state !== 'ok') { box.innerHTML = ''; box.append(el('div', 'ly-empty', 'شغّل أغنية الأول 🎵')); return; }
      const want = pl.id;
      box.innerHTML = ''; box.append(el('div', 'ly-empty', 'بدوّر على الكلمات...'));
      const r = await api.lyrics({ id: pl.id, title: pl.title, artist: pl.artist, album: pl.album, duration: pl.duration });
      if (tab.name !== 'lyrics' || pl?.id !== want) return;
      tab.lyrics = r; box.innerHTML = '';
      if (!r.found) {
        // LRCLIB doesn't have it: offer Spotify's own lyrics view (licensed, only inside the Spotify app) or a web search
        box.append(el('div', 'ly-empty', `الكلمات بتاعة الأغنية دي مش متاحة لـ${NAME} 😕`));
        const btns = el('div', 'ly-btns');
        const b1 = el('button', 'mini', '🎧 افتحها في سبوتيفاي'); b1.onclick = () => api.open(`spotify:track:${pl.id}`);
        const b2 = el('button', 'mini', '🔎 دوّر عليها');
        b2.onclick = () => api.open(`https://www.google.com/search?q=${encodeURIComponent(`كلمات ${pl.title} ${String(pl.artist || '').split(',')[0]}`)}`);
        btns.append(b1, b2); box.append(btns);
        return box.append(el('div', 'ly-hint', 'في سبوتيفاي دوس على زرار الكلمات 🎤 تحت'));
      }
      if (r.instrumental) return box.append(el('div', 'ly-empty', '🎼 موسيقى من غير كلام'));
      for (const l of r.lines) box.append(el('div', `ly${r.synced ? '' : ' plain'}`, l.text || '♪'));
      tickLyrics(performance.now());
    } else if (tab.name === 'queue') {
      box.innerHTML = ''; box.append(el('div', 'ly-empty', 'ثواني...'));
      const q = await api.queue(); tab.queueAt = performance.now();
      if (tab.name !== 'queue') return;
      box.innerHTML = '';
      if (q.error || !q.length) return box.append(el('div', 'ly-empty', q.error || 'مفيش حاجة جاية في القايمة'));
      q.forEach((t, i) => {
        const row = el('div', 'q'); row.title = 'شغّلها';
        if (t.art) { const im = el('img'); im.src = t.art; im.alt = ''; row.append(im); } else row.append(el('div', 'q-ph'));
        const mid = el('div'); mid.style.minWidth = '0'; mid.append(el('div', 'q-t', t.title), el('div', 'q-a', t.artist));
        row.append(mid, el('div', 'q-d', fmt(t.duration)));
        row.onclick = async () => { row.style.opacity = 0.5; await playerCmd('skip', i + 1); };
        box.append(row);
      });
    }
  }
  function tickLyrics(now) {
    const L = tab.lyrics;
    if (tab.name !== 'lyrics' || !L?.synced || pl?.state !== 'ok' || isHidden(player)) return;
    const at = Math.min(pl.duration, pl.progress + (pl.playing ? now - plAt : 0)) + 250;
    let i = -1; for (let k = 0; k < L.lines.length && L.lines[k].t <= at; k++) i = k;
    if (i === tab.nowIdx) return;
    tab.nowIdx = i;
    const rows = $('np-extra').children;
    for (let k = 0; k < rows.length; k++) rows[k].className = `ly${k === i ? ' now' : k < i ? ' past' : ''}`;
    const cur = rows[i];
    if (cur) { // keep the line being sung in the middle of the box (position measured inside the box, not the player)
      const box = $('np-extra'), off = cur.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
      box.scrollTo({ top: off - box.clientHeight / 2 + cur.offsetHeight / 2, behavior: 'smooth' });
    }
  }
  document.querySelectorAll('.np-tabs button').forEach((b) => (b.onclick = () => {
    tab.name = tab.name === b.dataset.tab ? null : b.dataset.tab;
    document.querySelectorAll('.np-tabs button').forEach((x) => x.classList.toggle('on', x.dataset.tab === tab.name));
    $('np-extra').classList.toggle('hidden', !tab.name); player.classList.toggle('wide', Boolean(tab.name));
    if (tab.name) loadTab();
  }));
  $('np-shuffle').onclick = () => playerCmd('shuffle', !pl?.shuffle);
  $('np-repeat').onclick = () => playerCmd('repeat');
  $('np-ad').onclick = () => playerCmd('skipad');
  async function playerCmd(cmd, value) {
    $('np-msg').textContent = '';
    if (cmd === 'toggle' && pl?.state === 'ok') { pl.playing = !pl.playing; $('np-toggle').textContent = pl.playing ? '⏸' : '▶'; } // instant feedback
    showPlayer(await api.player(cmd, value));
  }
  function openPlayer() {
    bob.ducked = false;
    const card = CARDS.find((c) => !isHidden(c)); if (card) toggleCard(card); // the two together don't fit the screen
    player.classList.remove('hidden');
    playerCmd();
    clearInterval(plTimer);
    plTimer = setInterval(() => !isHidden(player) && api.player().then(showPlayer), 3000);
  }
  function closePlayer() { player.classList.add('hidden'); clearInterval(plTimer); }
  $('player-close').onclick = closePlayer;
  $('np-ctrls').querySelectorAll('button').forEach((b) => (b.onclick = () => playerCmd(b.dataset.cmd)));
  $('np-range').oninput = (e) => {
    dragVol = true;
    const v = Number(e.target.value); $('np-volnum').textContent = v;
    clearTimeout(volTimer);
    volTimer = setTimeout(() => { dragVol = false; if (v > 0) lastVol = v; playerCmd('volume', v); }, 250);
  };
  $('np-mute').onclick = () => {
    const cur = Number($('np-range').value);
    if (cur > 0) { lastVol = cur; playerCmd('volume', 0); } else playerCmd('volume', lastVol || 50);
  };
  $('np-search').onsubmit = (e) => {
    e.preventDefault();
    const q = $('np-q').value.trim(); if (!q) return;
    $('np-q').value = '';
    $('np-title').textContent = `بدوّر على "${q}"...`;
    playerCmd('play', q);
  };
  $('np-connect').onclick = () => {
    if ($('np-connect').dataset.to === 'noid') { closePlayer(); openSettings('accounts'); return; } $('np-msg').textContent = 'كمّل تسجيل الدخول في المتصفح...'; playerCmd('connect'); };
  function tickProgress(now) {
    if (isHidden(player) || pl?.state !== 'ok' || !pl.duration) return;
    const p = Math.min(pl.duration, pl.progress + (pl.playing ? now - plAt : 0));
    $('np-fill').style.width = `${(p / pl.duration) * 100}%`;
    tickLyrics(now);
  }

  // ---------------- mouse: click = menu, drag = pick him up ----------------
  let hovering = false, interactive = false;
  const lying = () => bob.music && bob.musicMood === 'calm' && !bob.ducked && !bob.match && !bob.focus && !bob.held && !bob.air;
  const bobRect = () => {
    if (bob.held || bob.air) return { x: bob.airX - 10, y: bob.airY - 10, w: spriteW + 20, h: 24 * S + 20 };
    if (house.on && !bob.match) return house.bobRect(); // at home: wherever he is in the room
    if (lying()) return { x: bob.x - 3 * S, y: H - 19 * S, w: 28 * S, h: 19 * S };
    const visible = 27 * S - bob.sink * (27 - PEEK_ROWS) * S;
    return { x: bob.x, y: H - visible, w: spriteW, h: visible };
  };
  const headRect = () => { // where the headphones are (clicking them opens the music player)
    const r = bobRect();
    return lying() ? { x: r.x + 2 * S, y: r.y, w: 12 * S, h: r.h } : { x: r.x, y: r.y, w: r.w, h: 9 * S };
  };
  const inside = (r, x, y) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  const elRect = (e) => { if (isHidden(e) || e.style.visibility === 'hidden') return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
  const onUi = (x, y) => [bubble, panel, player, screenEl, clipBar, ...CARDS].map(elRect).some((r) => r && inside(r, x, y));

  let press = null; // {x, y, at, onHead}
  // Is the mouse on something clickable? Then the window takes clicks, otherwise they pass through it.
  function hover(x, y) {
    if (games.active) { hovering = true; canvas.style.cursor = 'crosshair'; if (!interactive) { interactive = true; api.interactive(true); } return; } // the game gets every click until it ends
    const homeHit = !bob.held && !press && house.hit(x, y);
    canvas.style.cursor = homeHit && !inside(bobRect(), x, y) ? 'pointer' : '';
    const over = bob.held || Boolean(press) || Boolean(homeHit) || inside(bobRect(), x, y) || onUi(x, y);
    hovering = over;
    if (over !== interactive) { interactive = over; api.interactive(over); }
  }
  addEventListener('mousemove', (e) => {
    hover(e.clientX, e.clientY);
    if (games.active) { games.move(e.clientX, e.clientY); return; }
    tickle(e.clientX, e.clientY);
    if (press && !bob.held && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6) pickUp();
    if (bob.held) {
      bob.swing = bob.swing * 0.8 + (e.clientX - bob.lastMouseX) * 0.2;
      shakeIt(e.clientX - bob.lastMouseX);
      bob.lastMouseX = e.clientX;
      bob.airX = Math.max(0, Math.min(W - spriteW, e.clientX - spriteW / 2));
      bob.airY = Math.min(STAND_TOP(), e.clientY - S); // grabbed by the hair
    }
  });
  canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    if (games.active) { games.down(e.clientX, e.clientY); return; }
    if (!inside(bobRect(), e.clientX, e.clientY)) { const act = house.hit(e.clientX, e.clientY); if (act) house.go(act); return; }
    press = { x: e.clientX, y: e.clientY, at: performance.now(), onHead: bob.music && inside(headRect(), e.clientX, e.clientY) };
    // hold still on Bob -> he starts listening (moving instead picks him up, a quick click opens the menu)
    const me = press;
    me.hold = setTimeout(() => {
      if (press !== me || bob.held) return;
      me.talk = true; bob.ducked = false;
      if (V.state === 'off') api.voice('toggle');
      openMenu(true);
    }, 450);
  });
  function pickUp() {
    clearTimeout(press?.hold);
    bob.held = true; bob.air = false; bob.landing = null; bob.ducked = false;
    const r = house.on && !bob.match ? house.bobRect() : null; // picked up from inside the house
    bob.shakes = []; bob.dizzy = false;
    bob.airX = r ? r.x : bob.x; bob.airY = r ? r.y : STAND_TOP(); bob.lastMouseX = press.x; bob.swing = 0;
  }
  addEventListener('mouseup', () => {
    const p = press; press = null;
    clearTimeout(p?.hold);
    if (p?.talk) return; // that was "hold to talk"
    if (bob.held && house.on && !bob.match) { // at home: put down on the floor where you let go
      bob.held = false; house.place(bob.airX + spriteW / 2, bob.airY, performance.now()); if (bob.dizzy) { house.h.said = '😵‍💫 البيت بيلف...'; house.h.saidAt = performance.now(); } return;
    }
    if (bob.held) { // let go -> he falls
      bob.held = false; bob.air = true; bob.airVy = 0; bob.x = bob.airX;
      bob.dropFrom = STAND_TOP() - bob.airY; // how high you let go of him (px above the ground)
      try { localStorage.setItem('bob.x', String(Math.round(bob.x))); } catch {}
      return;
    }
    if (!p || performance.now() - p.at > 400) return;
    // a click: on the headphones -> music player (on top of the menu); anywhere else -> the menu
    if (!isHidden(bubble) && pages[page]?.kind === 'greet') { api.action({ id: 'read_briefing' }); return; } // "press me when you're free"
    if (house.on && !bob.match) house.attend(performance.now()); // at home: he comes to the middle of the room to talk
    if (p.onHead) { openMenu(); isHidden(player) ? openPlayer() : closePlayer(); return; }
    if (!isHidden(panel)) { closeMenu(); if (!isHidden(player)) closePlayer(); return; } // menu already open -> a second click closes it
    openMenu();
  });

  // ---------------- voice: talk to Bob (Gemini Live runs in main) ----------------
  const V = { state: 'off', mic: null, level: 0, out: null, outAn: null, playHead: 0, sources: new Set(), you: '', said: '', newTurn: true, tool: null };
  const b64ToBytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  function bytesToB64(bytes) { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); }

  async function startMic() {
    if (V.mic) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
      const ac = new AudioContext({ sampleRate: 16000 }); // Chromium resamples the mic for us
      const src = ac.createMediaStreamSource(stream);
      const proc = ac.createScriptProcessor(2048, 1, 1); // ~128 ms chunks
      proc.onaudioprocess = (e) => {
        const f = e.inputBuffer.getChannelData(0);
        const pcm = new Int16Array(f.length); let sum = 0;
        for (let i = 0; i < f.length; i++) { const v = Math.max(-1, Math.min(1, f[i])); pcm[i] = v < 0 ? v * 0x8000 : v * 0x7fff; sum += v * v; }
        const rms = Math.sqrt(sum / f.length);
        V.level = V.level * 0.6 + Math.min(1, rms * 8) * 0.4;
        api.voiceAudio(bytesToB64(new Uint8Array(pcm.buffer)));
      };
      src.connect(proc); proc.connect(ac.destination);
      V.mic = { stream, ac, proc };
    } catch (e) {
      say([{ text: `🎙️ مش قادر أوصل للمايك: ${e.message}` }]);
      api.voice('stop');
    }
  }
  function stopMic() {
    if (!V.mic) return;
    V.mic.proc.disconnect(); V.mic.stream.getTracks().forEach((t) => t.stop()); V.mic.ac.close();
    V.mic = null; V.level = 0;
  }
  function audioOut() {
    if (!V.out) {
      V.out = new AudioContext({ sampleRate: 24000 }); V.outAn = V.out.createAnalyser(); V.outAn.fftSize = 512;
      // volume sits after the analyser, so the mouth still moves even when the voice is turned down
      V.gain = V.out.createGain(); V.gain.gain.value = volGain(cfg.settings?.voiceVolume);
      V.outAn.connect(V.gain); V.gain.connect(V.out.destination);
    }
    return V.out;
  }
  const volGain = (v) => { const n = Math.max(0, Math.min(100, Number(v ?? 100))) / 100; return n * n; }; // feels linear to the ear
  function setVolume(v, beep) {
    cfg.settings = { ...(cfg.settings || {}), voiceVolume: v };
    if (!V.out && !beep) return;
    const out = audioOut(); V.gain.gain.setTargetAtTime(volGain(v), out.currentTime, 0.02);
    if (!beep || !v) return;
    if (out.state === 'suspended') out.resume().catch(() => {});
    const o = out.createOscillator(), env = out.createGain(), t = out.currentTime; // short "blip" at the new level
    o.frequency.value = 660; env.gain.setValueAtTime(0.25, t); env.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    o.connect(env); env.connect(V.gain); o.start(t); o.stop(t + 0.2);
  }
  // Christmas sound, kept light: a soft two-note bell when the menu opens (at most once every 2 minutes), synthesized, no files
  let jingleAt = 0;
  // Christmas sounds (all synthesized, quiet, at most one every 2 minutes): the first time each day a music-box
  // "Jingle Bells" chorus (1857, public domain), after that sleigh bells or the soft two-note bell
  function xmasOut(level) {
    const out = audioOut(); if (out.state === 'suspended') out.resume().catch(() => {});
    const mix = out.createGain(); mix.gain.value = level; mix.connect(V.gain);
    return [out, mix, out.currentTime + 0.03];
  }
  function musicBox() {
    const [out, mix, t0] = xmasOut(0.05);
    const E = 659.25, G = 783.99, C = 523.25, D = 587.33, F = 698.46, b = 0.27;
    const tune = [[E, 1], [E, 1], [E, 2], [E, 1], [E, 1], [E, 2], [E, 1], [G, 1], [C, 1.5], [D, 0.5], [E, 4],
      [F, 1], [F, 1], [F, 1.5], [F, 0.5], [F, 1], [E, 1], [E, 1], [E, 0.5], [E, 0.5], [E, 1], [D, 1], [D, 1], [E, 1], [D, 2], [G, 2]];
    let t = t0;
    for (const [f, n] of tune) {
      for (const [mul, amp] of [[1, 1], [2, 0.35], [3.01, 0.12]]) { // a little tine: fundamental + bright overtones, fast decay
        const o = out.createOscillator(), e = out.createGain();
        o.type = 'sine'; o.frequency.value = f * mul;
        e.gain.setValueAtTime(0.0001, t); e.gain.exponentialRampToValueAtTime(amp, t + 0.008); e.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
        o.connect(e); e.connect(mix); o.start(t); o.stop(t + 0.95);
      }
      t += n * b;
    }
  }
  function sleighBells() {
    const [out, mix, t0] = xmasOut(0.045);
    const len = Math.floor(out.sampleRate * 0.12), noise = out.createBuffer(1, len, out.sampleRate), d = noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    for (let k = 0; k < 9; k++) { // a shake = a few bursts of tiny bells
      const t = t0 + k * 0.11 + Math.random() * 0.03;
      const src = out.createBufferSource(), hp = out.createBiquadFilter(), e = out.createGain();
      src.buffer = noise; hp.type = 'highpass'; hp.frequency.value = 6000;
      e.gain.setValueAtTime(k % 2 ? 0.6 : 1, t); e.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      src.connect(hp); hp.connect(e); e.connect(mix); src.start(t);
      for (const f of [2637, 3520, 4186]) { const o = out.createOscillator(), g2 = out.createGain(); o.frequency.value = f * (1 + Math.random() * 0.02); g2.gain.setValueAtTime(0.12, t); g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.15); o.connect(g2); g2.connect(mix); o.start(t); o.stop(t + 0.16); }
    }
  }
  let xmasSound = 0;
  function jingle() {
    if (!XMAS || !Number(cfg.settings?.voiceVolume ?? 100) || Date.now() - jingleAt < 2 * 60e3) return;
    jingleAt = Date.now();
    const today = new Date().toDateString();
    let played = ''; try { played = localStorage.getItem('bob.carolDay') || ''; } catch {}
    if (played !== today) { try { localStorage.setItem('bob.carolDay', today); } catch {} return musicBox(); }
    if (xmasSound++ % 2 === 0) return sleighBells();
    const out = audioOut(); if (out.state === 'suspended') out.resume().catch(() => {});
    const t0 = out.currentTime + 0.02, mix = out.createGain(); mix.gain.value = 0.06; mix.connect(V.gain);
    [[1318.5, 0], [1760, 0.12]].forEach(([f, dt]) => {
      const o = out.createOscillator(), e = out.createGain(), t = t0 + dt;
      o.type = 'sine'; o.frequency.value = f;
      e.gain.setValueAtTime(0.0001, t); e.gain.exponentialRampToValueAtTime(1, t + 0.01); e.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
      o.connect(e); e.connect(mix); o.start(t); o.stop(t + 0.65);
    });
  }
  function playChunk(b64) {
    audioOut();
    const bytes = b64ToBytes(b64);
    const pcm = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 1);
    const buf = V.out.createBuffer(1, pcm.length, 24000); const ch = buf.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 0x8000;
    const s = V.out.createBufferSource(); s.buffer = buf; s.connect(V.outAn);
    V.playHead = Math.max(V.playHead, V.out.currentTime + 0.05);
    s.start(V.playHead); V.playHead += buf.duration;
    V.sources.add(s);
    s.onended = () => { V.sources.delete(s); if (!V.sources.size) api.voiceDone(); };
  }
  function stopPlayback() { for (const s of V.sources) { try { s.stop(); } catch {} } V.sources.clear(); V.playHead = 0; }
  // ---- Bob reads the briefing out loud (Gemini writes a short spoken script, Gemini TTS says it) ----
  async function readAloud(list, line) { // line = say exactly this (reminders); otherwise the briefing pages
    const token = ++R.token; stopReading(true);
    try { if (!(await api.settings()).briefingVoice) return; } catch {}
    const r = await (line ? api.speakText(line) : api.speakBriefing(list)).catch((e) => ({ error: e.message }));
    // gave up / closed the bubble / started talking to him meanwhile -> stay quiet
    if (token !== R.token || !r || r.error || !r.pcm || V.state !== 'off' || !pages.length) { if (r?.error) console.warn('briefing voice:', r.error); return; }
    await playPcm(r);
    for (let i = 1; i < (r.parts?.length || 0); i++) {
      const p = await api.briefingPart(r.key, i).catch(() => null);
      if (token !== R.token || !p || p.error || !p.pcm || V.state !== 'off') return;
      await playPcm(p);
    }
  }
  // plays Gemini TTS audio through the same analyser as the live voice (so his mouth moves); resolves when done
  async function playPcm(r) {
    const out = audioOut(); if (out.state === 'suspended') await out.resume().catch(() => {});
    const bytes = b64ToBytes(r.pcm);
    const pcm = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 1);
    const buf = out.createBuffer(1, pcm.length, r.rate || 24000); const ch = buf.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 0x8000;
    const src = out.createBufferSource(); src.buffer = buf; src.connect(V.outAn);
    bob.ducked = false; if (!bob.match && !bob.music) { bob.mode = 'sit'; bob.until = performance.now() + buf.duration * 1000 + 3000; }
    return new Promise((res) => { src.onended = () => { if (R.src === src) R.src = null; res(); }; R.src = src; src.start(); });
  }
  // Bob's notifications (new mail, reminders, goals...): said one after the other, never cutting off the
  // briefing or a voice call - they wait their turn (and are dropped if they waited over a minute)
  const lineQ = []; let lineBusy = false;
  async function speakLine(line) {
    lineQ.push({ at: performance.now(), audio: api.speakText(line).catch((e) => ({ error: e.message })) });
    if (lineBusy) return;
    lineBusy = true;
    try {
      while (lineQ.length) {
        const job = lineQ.shift(); const r = await job.audio;
        if (!r || r.error || !r.pcm) { if (r?.error) console.warn('voice line:', r.error); continue; }
        while ((R.src || V.state !== 'off') && performance.now() - job.at < 60000) await new Promise((ok) => setTimeout(ok, 400));
        if (performance.now() - job.at >= 60000) continue;
        await playPcm(r);
      }
    } finally { lineBusy = false; }
  }
  api.on('bob:speak', (line) => speakLine(line));

  // ---- reading the briefing: what he's saying shows above him, with pause / stop ----
  // the page he's talking about (news card, match card, mail list...) with the reader controls instead of its buttons
  function showRead(pg, ready, pos) { const { action, actions, ...rest } = pg; pages = [{ ...rest, reading: true, ready, pos }]; page = 0; bob.ducked = false; render(); }
  async function startReader(list) {
    stopReading();
    const token = ++R.token;
    RD.on = true; RD.paused = false; RD.i = -1; RD.later = null; RD.shown = undefined;
    showRead({ text: '☕ ثواني بجهزلك الملخص...' }, false);
    const r = await api.speakBriefing(list).catch((e) => ({ error: e.message }));
    if (token !== R.token || !RD.on) return;
    if (!r || r.error || !r.pcm || !r.segments?.length) { readerEnd(); say([{ text: `🔇 مقدرتش أقرا الملخص دلوقتي${r?.error ? `: ${r.error}` : ''}`, actions: [{ id: 'pages', name: 'briefing', label: 'وريني من غير صوت' }] }]); return; }
    const out = audioOut(); if (out.state === 'suspended') await out.resume().catch(() => {});
    const toBuf = (a) => {
      const bytes = b64ToBytes(a.pcm);
      const pcm = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 1);
      const buf = out.createBuffer(1, pcm.length, a.rate || 24000); const ch = buf.getChannelData(0);
      for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 0x8000;
      return buf;
    };
    const segs = r.segments;
    // the voice comes in parts: part 0 is here already, the others are still being made (asked for in order)
    const parts = r.parts?.length ? r.parts : [{ from: 0, to: segs.length }];
    const partOf = segs.map((_, i) => parts.findIndex((p) => i >= p.from && i < p.to));
    const bufs = parts.map((_, i) => (i === 0 ? Promise.resolve(toBuf(r)) : null));
    const getBuf = (i) => (bufs[i] ||= api.briefingPart(r.key, i).then((a) => (a && !a.error && a.pcm ? toBuf(a) : null)).catch(() => null));
    // inside a part: when each piece ends, by its share of the letters (the voice keeps a steady pace)
    const endsIn = (p, dur) => {
      const w = segs.slice(parts[p].from, parts[p].to).map((x) => x.text.length + 6); const tot = w.reduce((a, b) => a + b, 0);
      let acc = 0; return w.map((x) => (acc += x) / tot * dur);
    };
    let src = null, t0 = 0, cur = 0, ends = [];
    const done = () => { readerEnd(); say([{ text: '☕ ده كان الملخص', actions: [{ id: 'pages', name: 'briefing', label: 'وريني الصفحات' }] }]); };
    // plays part p from `offset` seconds, then goes on to the next part (waits for it if it isn't ready yet)
    const playPart = async (p, offset = 0) => {
      if (p + 1 < parts.length) getBuf(p + 1); // ask for the next one now
      const buf = await getBuf(p);
      if (token !== R.token || !RD.on) return;
      if (!buf) { if (p + 1 < parts.length) return playPart(p + 1); return done(); } // a part failed -> skip it
      const s2 = out.createBufferSource(); s2.buffer = buf; s2.connect(V.outAn);
      cur = p; ends = endsIn(p, buf.duration);
      s2.onended = () => { if (R.src !== s2) return; R.src = null; if (token !== R.token || !RD.on) return; if (p + 1 < parts.length) playPart(p + 1); else done(); };
      t0 = out.currentTime + 0.05 - offset; src = s2; R.src = s2; s2.start(out.currentTime + 0.05, offset);
      if (!bob.match && !bob.music) { bob.mode = 'sit'; bob.until = performance.now() + (buf.duration - offset) * 1000 + 15000; }
    };
    playPart(0);
    // ⏭ skip: on to the next thing he talks about (the next news / page), or the end if this was the last one
    RD.skip = async () => {
      if (token !== R.token || !RD.on) return;
      const i = Math.max(0, RD.i); const c = segs[i].page;
      let j = i + 1; while (j < segs.length && c !== -1 && segs[j].page === c) j++;
      const old = src; R.src = null; src = null; try { old.onended = null; old.stop(); } catch {}
      if (j >= segs.length) { done(); return; }
      if (RD.paused) { RD.paused = false; V.out.resume().catch(() => {}); }
      RD.i = -1; RD.shown = undefined;
      const q = partOf[j], buf = await getBuf(q);
      const k = j - parts[q].from;
      playPart(q, k > 0 && buf ? endsIn(q, buf.duration)[k - 1] : 0);
    };
    const tick = () => {
      if (!RD.on || token !== R.token) return;
      if (src && R.src === src) {
        const t = out.currentTime - t0;
        let k = ends.findIndex((e) => t < e); if (k < 0) k = ends.length - 1;
        const i = parts[cur].from + Math.max(0, k);
        if (i !== RD.i) {
          RD.i = i;
          // a piece about no page in particular ("يلا بينا") keeps the last page up; at the start, a title card
          const at = segs.slice(0, i + 1).reverse().find((x) => list[x.page]);
          if (!RD.shown || at?.page !== RD.shown) { RD.shown = at?.page ?? null; showRead(at ? list[at.page] : { text: '☕ الملخص', sub: '' }, true, `${i + 1} / ${segs.length}`); }
        }
      }
      RD.timer = setTimeout(tick, 120);
    };
    tick();
  }
  function readerPause() {
    if (!V.out || !RD.on) return;
    RD.paused = !RD.paused;
    (RD.paused ? V.out.suspend() : V.out.resume()).catch(() => {});
    render();
  }
  function readerEnd() {
    clearTimeout(RD.timer); RD.on = false; RD.paused = false; RD.skip = null;
    if (V.out?.state === 'suspended') V.out.resume().catch(() => {});
    const later = RD.later; RD.later = null;
    if (later) setTimeout(() => say(later), 300);
  }
  function readerStop() { readerEnd(); stopReading(); pages = []; render(); }
  api.on('bob:read', (list) => startReader(list));

  // ---- dictation: record until the hotkey is pressed again, then main turns it into text and types it ----
  const D = { rec: null, chunks: [], timer: null };
  async function dictStart(mode, hotkey) {
    if (D.rec) return;
    stopReading();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
      const ac = new AudioContext({ sampleRate: 16000 });
      const src = ac.createMediaStreamSource(stream);
      const proc = ac.createScriptProcessor(4096, 1, 1);
      D.chunks = [];
      proc.onaudioprocess = (e) => {
        const f = e.inputBuffer.getChannelData(0); D.chunks.push(new Float32Array(f));
        let sum = 0; for (let i = 0; i < f.length; i += 4) sum += f[i] * f[i];
        V.level = V.level * 0.6 + Math.min(1, Math.sqrt(sum / (f.length / 4)) * 8) * 0.4;
      };
      src.connect(proc); proc.connect(ac.destination);
      D.rec = { stream, ac, proc };
      say([{ text: mode === 'translate' ? '🌍 بسمعك وهترجم... اتكلم' : '🎙️ بسمعك... اتكلم وأنا هكتب', sub: `لما تخلص دوس ${keyName(hotkey)} تاني` }]);
      D.timer = setTimeout(() => dictStop(), 120000); // 2 minutes max
    } catch (e) { api.dictateCancel(); say([{ text: `🎙️ مش قادر أوصل للمايك: ${e.message}` }]); }
  }
  function wavB64(chunks) {
    const n = chunks.reduce((a, c) => a + c.length, 0);
    const buf = new ArrayBuffer(44 + n * 2); const v = new DataView(buf);
    const str = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
    str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
    let o = 44; for (const c of chunks) for (let i = 0; i < c.length; i++, o += 2) { const x = Math.max(-1, Math.min(1, c[i])); v.setInt16(o, x < 0 ? x * 0x8000 : x * 0x7fff, true); }
    return bytesToB64(new Uint8Array(buf));
  }
  async function dictStop() {
    clearTimeout(D.timer);
    if (!D.rec) { api.dictateCancel(); return; }
    const { stream, ac, proc } = D.rec; D.rec = null;
    proc.disconnect(); stream.getTracks().forEach((t) => t.stop()); ac.close(); V.level = 0;
    const secs = D.chunks.reduce((a, c) => a + c.length, 0) / 16000;
    if (secs < 0.6) { api.dictateCancel(); pages = []; render(); return; }
    const w = thinking(yx('✍️ بكتب اللي قلته', '✍️ بكتب اللي قلتيه'));
    await api.dictated(wavB64(D.chunks)); done(w, null);
    D.chunks = [];
  }
  api.on('bob:dictate', ({ on, mode, hotkey }) => (on ? dictStart(mode, hotkey) : dictStop()));
  function stopReading(keepToken) {
    if (!keepToken) R.token++;
    if (RD.on && !keepToken) { clearTimeout(RD.timer); RD.on = false; RD.paused = false; if (V.out?.state === 'suspended') V.out.resume().catch(() => {}); }
    if (R.src) { try { R.src.stop(); } catch {} R.src = null; }
  }
  const outLevel = () => {
    if (!V.outAn || (!V.sources.size && !R.src)) return 0;
    const d = new Uint8Array(V.outAn.fftSize); V.outAn.getByteTimeDomainData(d);
    let m = 0; for (const v of d) m = Math.max(m, Math.abs(v - 128)); return Math.min(1, m / 50);
  };
  // ---- the conversation in the menu: what you said / what he answered, and what he's doing right now ----
  V.log = [];
  function logAdd(who, text) {
    const last = V.log[V.log.length - 1];
    if (last && last.who === who && !last.closed) last.text += text; else V.log.push({ who, text });
    if (V.log.length > 30) V.log.shift();
    renderTalk();
  }
  function renderTalk() {
    const on = V.state !== 'off';
    panel.classList.toggle('talking', on);
    $('talk').classList.toggle('hidden', !on || !V.log.length); // only during the call; after it, the menu goes back to normal
    const female = cfg.persona?.female;
    const st = {
      off: [`اتكلم مع ${NAME}`, cfg.owner?.female ? quiet.reason ? 'مش هقاطعك، والرسايل هتستناكي' : 'دوسي على المايك واتكلمي' : quiet.reason ? 'مش هقاطعك، والرسايل هتستناك' : 'دوس على المايك واتكلم'],
      connecting: ['⏳ بوصل...', 'ثانية واحدة'],
      listening: ['🎙️ بسمعك...', cfg.owner?.female ? 'اتكلمي عادي، ودوسي على المايك لما تخلصي' : 'اتكلم عادي، ودوس على المايك لما تخلص'],
      thinking: [`${TOOL_LABEL[V.tool] || '🤔 بفكر'}...`, ''],
      speaking: [female ? '🗣️ بتتكلم' : '🗣️ بيتكلم', cfg.owner?.female ? 'اتكلمي فوق الكلام لو عايزة تقاطعي' : 'اتكلم فوق الكلام لو عايز تقاطع'],
    }[V.state] || ['', ''];
    $('talk-title').textContent = st[0]; $('talk-hint').textContent = st[1];
    $('mic-btn').title = on ? 'خلاص (اقفل المكالمة)' : `كلّمني بالصوت (${keyName(hot.voice)})`;
    const box = $('talk-log'); box.textContent = '';
    for (const m of V.log.slice(-4)) box.append(el('div', `msg ${m.who}`, m.text.trim() || '...')); // just the last exchange or two
    box.scrollTop = box.scrollHeight;
  }
  function showTalk() { // live transcript in the bubble (only when the menu - which has the whole conversation - is closed)
    if (!isHidden(panel)) return;
    if (!V.said && !V.you) return;
    pages = [{ text: V.said || '...', sub: V.you ? `🗣️ انت: ${V.you}` : '' }]; page = 0;
    bob.ducked = false; render();
  }
  api.on('bob:voice', (m) => {
    if (m.type === 'state') {
      V.state = m.state;
      $('mic-btn').classList.toggle('on', m.state !== 'off');
      if (m.state === 'listening' || m.state === 'speaking' || m.state === 'thinking') { bob.ducked = false; startMic(); }
      if (m.state === 'connecting') { bob.ducked = false; V.you = ''; V.said = ''; V.log = []; stopReading(); openMenu(true); }
      if (m.state === 'off') { stopMic(); stopPlayback(); V.tool = null; V.log.forEach((x) => { x.closed = true; }); }
      if (m.state !== 'thinking') V.tool = null;
      renderTalk();
    } else if (m.type === 'audio') playChunk(m.data);
    else if (m.type === 'interrupted') stopPlayback();
    else if (m.type === 'you') { if (V.newTurn) { V.you = ''; V.said = ''; V.newTurn = false; V.log.forEach((x) => { x.closed = true; }); } V.you += m.text; logAdd('you', m.text); showTalk(); }
    else if (m.type === 'bob') { V.said += m.text; logAdd('bob', m.text); showTalk(); }
    else if (m.type === 'turn') { V.newTurn = true; gesture(V.said); }
    else if (m.type === 'tool') { V.tool = m.name; renderTalk(); }
  });
  $('mic-btn').onclick = () => api.voice('toggle');
  const TOOL_LABEL = { football: '⚽ بجيب الماتشات', news: '📰 بقرا الأخبار', emails: '📩 ببص على الإيميلات', prices: '💵 بشوف الأسعار', play_music: '🎧 بشغّل', pause_music: '⏸️', next_track: '⏭️', focus: '🍅', note: '📝', free_games: '🎮 بدوّر', weekly: '📅', subscriptions: '💳', gaming_mode: '🕹️' };

  // ---------------- events from main ----------------
  api.on('bob:say', ({ pages: p, mood, speak, speakText, notice, keep }) => { say(p, { mood, notice, keep }); if (speak) readAloud(pages); else if (speakText) readAloud(pages, speakText); });
  // ---------------- games ----------------
  const outOf = () => ({ typing: performance.now() - (bob.typedAt || -9e3) < 650 });
  function sfx(name) { // tiny synthesized sounds, at Bob's own volume
    if (!Number(cfg.settings?.voiceVolume ?? 100)) return;
    const N = { tick: [[520, 520, 0.08]], throw: [[300, 700, 0.12]], hit: [[220, 90, 0.16], [0, 0, 0.1]], splat: [[140, 60, 0.25], [0, 0, 0.22]], miss: [[180, 130, 0.1]], kick: [[160, 60, 0.12], [0, 0, 0.05]], goal: [[523, 523, 0.1], [659, 659, 0.1, 0.1], [784, 784, 0.22, 0.2]], catch: [[440, 880, 0.12]], drum: [[190, 95, 0.09]], drum2: [[270, 140, 0.08]], laugh: [[620, 480, 0.08], [680, 500, 0.08, 0.12], [640, 440, 0.1, 0.24]] }[name];
    if (!N) return;
    try {
      const out = audioOut(); if (out.state === 'suspended') out.resume().catch(() => {});
      for (const [f0, f1, len, at = 0] of N) {
        const t = out.currentTime + 0.01 + at, e = out.createGain(); e.gain.setValueAtTime(f0 ? 0.13 : 0.07, t); e.gain.exponentialRampToValueAtTime(0.0001, t + len); e.connect(V.gain);
        let src;
        if (f0) { src = out.createOscillator(); src.type = 'square'; src.frequency.setValueAtTime(f0, t); src.frequency.exponentialRampToValueAtTime(f1, t + len); } else {
          const b = out.createBuffer(1, Math.ceil(out.sampleRate * len), out.sampleRate), c = b.getChannelData(0); for (let i = 0; i < c.length; i++) c[i] = Math.random() * 2 - 1; src = out.createBufferSource(); src.buffer = b;
        }
        src.connect(e); src.start(t); src.stop(t + len + 0.02);
      }
    } catch {}
  }
  const games = Games.create({
    ctx, A, S, GIRL: Boolean(cfg.persona?.female), YOU_F: Boolean(cfg.owner?.female), NAME, size: () => [W, H], sfx, xmas: () => XMAS, outfit,
    jersey: () => cfg.teams?.[0]?.jersey || { type: 'solid', colors: ['#2f7d3a'], trim: '#ffffff' },
    hud(o) { $('hud').classList.toggle('hidden', !o); if (o) { $('hud-title').textContent = o.title; $('hud-l').textContent = o.l; $('hud-r').textContent = o.r; $('hud-time').textContent = o.time === '' ? '' : Number(o.time).toLocaleString('ar-EG'); } },
    onEnd(r) { canvas.style.cursor = ''; if (cursor) hover(cursor.x, cursor.y); play.ended(r); },
  });
  $('hud-x').onclick = () => games.stop();
  function startGame(id, best) {
    if (V.state !== 'off') api.voice('stop');
    stopReading(); closeMenu(); closePlayer(); pages = []; render(); clipBar.classList.add('hidden');
    bob.held = bob.air = false; bob.landing = null; bob.ducked = false; press = null; // never two of him
    if (games.start(id, best)) hover(0, 0);
  }
  async function recordWav(ms) { // a few seconds from the mic (the song game's answers)
    if (D.rec || V.mic) return null;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    const ac = new AudioContext({ sampleRate: 16000 }), src = ac.createMediaStreamSource(stream), proc = ac.createScriptProcessor(4096, 1, 1), chunks = [];
    try { proc.onaudioprocess = (e) => chunks.push(new Float32Array(e.inputBuffer.getChannelData(0))); src.connect(proc); proc.connect(ac.destination); await new Promise((r) => setTimeout(r, ms)); } finally { proc.disconnect(); stream.getTracks().forEach((t) => t.stop()); ac.close(); }
    return chunks.length ? wavB64(chunks) : null;
  }
  const play = Play.create({
    $, el, api, NAME, GIRL: Boolean(cfg.persona?.female), YOU_F: Boolean(cfg.owner?.female), start: startGame, say, record: recordWav,
    react(mood) { bob.mood = mood; bob.moodUntil = performance.now() + (mood === 'angry' ? 2200 : 3500); bob.vy = -8; sfx(mood === 'angry' ? 'miss' : 'goal'); },
    music: () => Boolean(cfg.settings?.spotify || cfg.music),
    look(p) { A.wear = Object.fromEntries(Object.entries(p.wear).filter(([, v]) => v)); house.setGifts(p.room); }, // everything that draws him reads A
  });
  play.load();
  function openGame(id) {
    if (['snow', 'pens', 'catch'].includes(id)) { play.open(id); return; }
    pages = []; render(); openMenu(true); if (isHidden(playCard)) toggleCard(playCard); play.open(id);
  }
  // tickling: the mouse going back and forth over him, no button pressed
  const tk = { x: 0, dir: 0, turns: [], until: 0 };
  function tickle(x, y) {
    const now = performance.now(), dx = x - tk.x; if (press || bob.held || now < tk.until + 1500 || !inside(bobRect(), x, y)) { tk.x = x; tk.turns = []; return; }
    if (Math.abs(dx) < 5) return; tk.x = x;
    const dir = Math.sign(dx); if (dir !== tk.dir) { tk.dir = dir; tk.turns = [...tk.turns.filter((t) => now - t < 1300), now]; }
    if (tk.turns.length < 6) return;
    tk.turns = []; tk.until = now + 2200; bob.tickled = tk.until; bob.ducked = false; sfx('laugh');
    if (house.on) { house.h.said = 'هههههه بس بس! 😂'; house.h.saidAt = now; house.h.cheerAt = now; house.h.cheerUntil = tk.until; }
    play.count({ tickle: 1 });
  }
  // shaken while you hold him: dizzy, also after you put him down
  function shakeIt(dx) {
    if (Math.abs(dx) < 6) return; const now = performance.now(), dir = Math.sign(dx);
    if (dir !== bob.shakeDir) { bob.shakeDir = dir; bob.shakes = [...(bob.shakes || []).filter((t) => now - t < 1600), now]; if (bob.shakes.length >= 6 && !bob.dizzy) { bob.dizzy = true; sfx('splat'); } }
  }
  api.on('bob:goal', (g) => { try { if (house.on) house.celebrate(g?.us !== false); } catch (e) { console.error(e); } });
  api.on('bob:desktop', (on) => { if (on) bob.ducked = false; house.setOn(Boolean(on), bob, performance.now()); });

  // Click anywhere that isn't Bob / his bubble / the menu -> close the menu and duck.
  function duck() {
    if (bob.held || press || games.active) return;
    closeMenu(); closePlayer();
    if (V.state !== 'off' || house.on) return; // stays up while you're talking to him / he's home
    bob.ducked = true;
  }
  api.on('bob:click', ({ x, y }) => {
    const onBob = inside(bobRect(), x, y) || onUi(x, y);
    if (!onBob) duck();
  });
  api.on('bob:blur', duck);
  // Mouse-sharing programs (KM...) move the cursor in a way Windows doesn't forward to a click-through window,
  // so the polled position decides too, not only mousemove.
  api.on('bob:cursor', (c) => { cursor = c; hover(c.x, c.y); });
  api.on('bob:drink', () => { bob.ducked = false; bob.drinkUntil = performance.now() + 4500; bob.waterUntil = 0; });
  api.on('bob:typing', () => { if (!house.on && !games.active) { bob.typedAt = performance.now(); bob.taps = (bob.taps || 0) + 1; } });
  api.on('bob:game', (id) => (id === 'accounts' ? openSettings('accounts') : openGame(id)));
  api.on('bob:match', (m) => { bob.match = m; if (m) { bob.mode = 'sit'; } });
  api.on('bob:music', (np) => {
    const was = bob.music;
    bob.music = Boolean(np?.playing);
    bob.musicMood = bob.music ? np.mood || null : null;
    if (bob.music && !was) startBeat();
    // the song's cover: next to him on the desktop, and on his PC screen at home
    const url = bob.music ? np.art : null;
    if (url !== bob.coverUrl) {
      bob.coverUrl = url; bob.cover = null;
      if (url) { const im = new Image(); im.onload = () => { if (bob.coverUrl === url) { bob.cover = im; bob.coverAt = performance.now(); bob.coverTitle = `${np.title || ''} - ${String(np.artist || '').split(',')[0]}`; } }; im.src = url; }
    }
  });
  // small spinning record with the cover on it, floating by his head; the song name shows for a few seconds when it changes
  function drawCover(now, topY, cx) {
    if (!bob.cover || !bob.music) return;
    const s = 34, x = cx + 26, y = topY - 6 + Math.sin(now / 700) * 2;
    ctx.save();
    ctx.translate(x + s / 2, y + s / 2);
    ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(0, 0, s / 2 + 3, 0, 6.283); ctx.fill(); // the record
    ctx.rotate((now / 2400) % 6.283);
    ctx.beginPath(); ctx.arc(0, 0, s / 2 - 1, 0, 6.283); ctx.clip();
    ctx.imageSmoothingEnabled = true; ctx.drawImage(bob.cover, -s / 2, -s / 2, s, s);
    ctx.restore();
    ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(x + s / 2, y + s / 2, 2.5, 0, 6.283); ctx.fill();
    if (now - (bob.coverAt || 0) < 6000) pill(`🎵 ${bob.coverTitle}`.slice(0, 42), x + s / 2, y - 12, 'rgba(30,215,96,.92)', '#08130b');
  }
  api.on('bob:focus', (f) => {
    bob.focus = f;
    $('chip-focus').classList.toggle('on', Boolean(f));
    $('chip-focus').querySelector('span').textContent = f ? 'وقّف التركيز' : 'تركيز';
  });

  // ---------------- beat from system audio (loopback) ----------------
  let analyser = null;
  async function startBeat() {
    if (analyser) return;
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: { width: 1, height: 1, frameRate: 1 } });
      stream.getVideoTracks().forEach((t) => t.stop());
      const ac = new AudioContext();
      analyser = ac.createAnalyser(); analyser.fftSize = 1024;
      ac.createMediaStreamSource(stream).connect(analyser);
    } catch (e) { console.warn('loopback audio unavailable, using fake beat', e); analyser = 'fake'; }
  }
  let energyAvg = 0, lastBeat = 0;
  const freq = new Uint8Array(512);
  bob.freq = freq; // the house's spectrum + speakers read it
  function detectBeat(now) {
    if (!bob.music) return;
    if (analyser === 'fake' || !analyser) { if (now - lastBeat > 480) { lastBeat = now; bob.beat = 1; } return; }
    analyser.getByteFrequencyData(freq);
    let e = 0; for (let i = 1; i < 12; i++) e += freq[i];
    energyAvg = energyAvg * 0.95 + e * 0.05;
    if (e > energyAvg * 1.3 && e > 600 && now - lastBeat > 250) { lastBeat = now; bob.beat = 1; }
  }

  // ---------------- behaviour ----------------
  const rand = (a, b) => a + Math.random() * (b - a);
  // He stays where you put him - just stands, or sits down for a coffee now and then.
  function decide(now) {
    if (bob.ducked) { bob.mode = 'idle'; return; }
    if (bob.match || bob.music || bob.focus) { bob.mode = 'sit'; return; }
    if (now < bob.until) return;
    if (bob.mode === 'sit') { bob.mode = 'idle'; bob.until = now + rand(20000, 50000); }
    else { bob.mode = 'sit'; bob.until = now + rand(30000, 70000); }
  }

  // How Bob reacts to each kind of song (mood comes from main: services/vibe.js)
  const VIBES = {
    happy:     { nod: 'beat', emoji: ['🎶', '🎉', '✨', '💃'] },
    energetic: { nod: 'beat', hard: true, emoji: ['🔥', '⚡', '🎸', '🤘'] },
    sad:       { nod: 'slow', eyes: 'half', tear: true, emoji: ['💧', '🥀', '💔'] },
    romantic:  { nod: 'slow', emoji: ['❤️', '💕', '🎵'] },
    calm:      { nod: 'none', eyes: 'closed', emoji: ['💤', '🎵', '☁️'] },
    religious: { nod: 'slow', eyes: 'closed', cross: true, glow: true, emoji: ['✨', '🕊️', '✨'] },
    default:   { nod: 'beat', emoji: ['🎵', '🎶'] },
  };
  function floatEmoji(now, vibe, x, y) {
    const period = vibe.hard ? 1200 : 2200;
    const p = (now % period) / period;
    ctx.save();
    ctx.globalAlpha = 1 - p;
    ctx.font = '17px "Segoe UI Emoji"'; ctx.textAlign = 'center';
    ctx.fillText(vibe.emoji[Math.floor(now / period) % vibe.emoji.length], x + Math.sin(p * 6) * 5, y - p * 40);
    ctx.restore();
  }
  let pillTop = Infinity; // highest pill drawn this frame: the bubble/menu stack goes above it
  function pill(text, cx, y, bg = 'rgba(22,23,29,.92)', fg = '#f3f3f6') {
    pillTop = Math.min(pillTop, y);
    ctx.save();
    ctx.font = '600 12px "PixelAE", "Segoe UI", sans-serif';
    const w = ctx.measureText(text).width + 18, h = 22, x = cx - w / 2;
    ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(x, y, w, h, 11); ctx.fill();
    ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, cx, y + h / 2 + 1);
    ctx.restore();
  }
  const mmss = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };

  // he drums along with your typing: on two little drums when he's standing, on the taskbar's edge when only his head shows
  function drums(x, groundY, now) {
    const hit = now - bob.typedAt < 90, k = bob.taps % 2, u = S / 2;
    if (bob.sink > 0.5) { // two hands on the edge
      for (const s of [0, 1]) { const up = hit && s === k ? 3 * S : 0, hx = x + (s ? spriteW + 0.5 * S : -3.5 * S); ctx.fillStyle = A.skinShade || '#b98260'; ctx.fillRect(hx, H - 2.5 * S - up, 3 * S, 2.5 * S); ctx.fillStyle = A.skin || '#d6a27a'; ctx.fillRect(hx, H - 2.5 * S - up, 3 * S, 1.8 * S); }
    } else if (!bob.music && !bob.focus) {
      for (const s of [0, 1]) { const w = (s ? 7 : 6) * S, dx = x + (s ? 8.4 : 1.4) * S, dy = groundY + 16.5 * S + (hit && s === k ? u : 0); ctx.fillStyle = '#8a3b2a'; ctx.fillRect(dx, dy, w, 6 * S); ctx.fillStyle = '#b5533a'; ctx.fillRect(dx, dy, w * 0.6, 6 * S); ctx.fillStyle = '#ffcb47'; ctx.fillRect(dx, dy + 5 * S, w, u); ctx.fillRect(dx, dy + 1.4 * S, w, u); ctx.fillStyle = '#f6ecd6'; ctx.fillRect(dx - u, dy, w + 2 * u, 1.4 * S); }
    }
    if (hit) { ctx.fillStyle = '#ffcb47'; for (const s of [-1, 1]) ctx.fillRect(x + spriteW / 2 + s * (spriteW / 2 + 6 * S) - u, (bob.sink > 0.5 ? H - 8 * S : groundY + 14 * S) - (k ? S : 0), S, S); }
  }

  // laptop on a little desk in front of him (focus mode); lid faces Bob, we see its back
  function laptop(x, groundY, now) {
    const deskY = groundY + 19.5 * S;
    ctx.fillStyle = '#6b4a2f'; ctx.fillRect(x - 3 * S, deskY, spriteW + 6 * S, 1.5 * S);              // desk top
    ctx.fillStyle = '#563a24'; ctx.fillRect(x - 2 * S, deskY + 1.5 * S, S, H - deskY);               // legs
    ctx.fillRect(x + spriteW + S, deskY + 1.5 * S, S, H - deskY);
    ctx.fillStyle = '#9aa1ab'; ctx.fillRect(x + 2 * S, deskY - 0.6 * S, 12 * S, 0.6 * S);            // base
    ctx.fillStyle = '#c3c8d0'; ctx.fillRect(x + 3 * S, deskY - 7.5 * S, 10 * S, 7 * S);             // lid
    ctx.fillStyle = '#aeb4bd'; ctx.fillRect(x + 3 * S, deskY - 7.5 * S, 10 * S, 0.6 * S);
    const glow = 0.55 + Math.sin(now / 600) * 0.25;                                                   // logo
    ctx.fillStyle = `rgba(255,203,71,${glow})`; ctx.fillRect(x + 7.4 * S, deskY - 4.8 * S, 1.2 * S, 1.2 * S);
    // screen light on his face + typing hands peeking over the lid
    ctx.fillStyle = 'rgba(120,180,255,.13)'; ctx.fillRect(x + 3 * S, groundY + 4 * S, 10 * S, 8 * S);
    const tap = Math.floor(now / 140) % 2;
    ctx.fillStyle = A.skin;
    ctx.fillRect(x + (3.2 + tap * 0.3) * S, deskY - 1.4 * S, 1.3 * S, 0.9 * S);
    ctx.fillRect(x + (11.5 - tap * 0.3) * S, deskY - 1.4 * S + (tap ? 0 : 0.3 * S), 1.3 * S, 0.9 * S);
  }

  const GIRL = Boolean(cfg.persona?.female), YOU_F = Boolean(cfg.owner?.female);
  const gx = (m, f) => (GIRL ? f : m); // the assistant: Bob / Noga
  const yx = (m, f) => (YOU_F ? f : m); // you
  const HELD_LINES = [yx('سيبني!', 'سيبيني!'), yx('نزّلني يا عم 😠', 'نزّليني يا بنتي 😠'), 'آآآه!', yx('إيه ده؟! سيبني', 'إيه ده؟! سيبيني'), 'هوووه 😵'];
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(50, now - last); last = now;
    if (games.active) {
      ctx.clearRect(0, 0, W, H); requestAnimationFrame(frame); placeUi(H); // (also takes the snow off the cards that just closed)
      try { games.step(now, dt); } catch (e) { console.error('game', e); games.stop(); }
      return;
    }
    if (!house.on) decide(now);
    detectBeat(now);
    ctx.clearRect(0, 0, W, H);
    try { house.step(now, dt, bob, [bubble, panel, player, ...CARDS].some((e) => !isHidden(e))); } catch (e) { console.error('house step', e); }
    if (house.on && !bob.match) house.drawBack(ctx, now);
    tickProgress(now);

    // gravity for little jumps (celebrate / angry)
    if (bob.vy || bob.jump) { bob.vy += 0.6 * dt / 16; bob.jump += bob.vy * dt / 16; if (bob.jump >= 0) { bob.jump = 0; bob.vy = 0; } }
    if (bob.mood === 'celebrate' && now < bob.moodUntil && bob.jump === 0) bob.vy = -7;
    if (now > bob.moodUntil) bob.mood = null;
    const angry = bob.mood === 'angry';

    // blink
    let blink = false;
    if (now > bob.blinkAt) { blink = true; if (now > bob.blinkAt + 140) bob.blinkAt = now + rand(2500, 6000); }

    // ---- held by the mouse: dangles, kicks and complains ----
    if (bob.held) {
      const ang = Math.max(-0.6, Math.min(0.6, -bob.swing * 0.03)) + Math.sin(now / 160) * 0.06;
      ctx.save();
      ctx.translate(bob.airX + spriteW / 2, bob.airY);
      ctx.rotate(ang);
      Sprite.draw(ctx, -spriteW / 2, 0, A, { frame: Math.floor(now / 140) % 2 ? 'walkA' : 'walkB', look: 0, blink: false, angry: true, headphones: bob.music, jersey: outfit(), santa: XMAS });
      ctx.restore();
      if (bob.dizzy) { ctx.font = '16px "Segoe UI Emoji"'; ctx.textAlign = 'center'; for (let i = 0; i < 3; i++) { const a = now / 180 + i * 2.09; ctx.fillText('💫', bob.airX + spriteW / 2 + Math.cos(a) * 34, bob.airY + 6 + Math.sin(a) * 9); } }
      pill(bob.dizzy ? yx('بسسس! دوّختني 😵‍💫', 'بسسس! دوّختيني 😵‍💫') : HELD_LINES[Math.floor(now / 1500) % HELD_LINES.length], bob.airX + spriteW / 2, bob.airY - 34, 'rgba(229,72,77,.95)', '#fff');
      ctx.font = '18px "Segoe UI Emoji"'; ctx.textAlign = 'center'; ctx.fillText('💢', bob.airX + spriteW + 6, bob.airY + 6);
      placeUi(bob.airY + 0, bob.airX + spriteW / 2);
      requestAnimationFrame(frame); return;
    }
    // ---- falling after you let go ----
    if (bob.air) {
      bob.airVy += 0.9 * dt / 16;
      bob.airY += bob.airVy * dt / 16 * 1.6;
      if (bob.airY >= STAND_TOP()) {
        bob.air = false; bob.airY = STAND_TOP();
        // low drop: lands fine · medium: dizzy for a bit · very high: he "dies", shuts off, then reboots
        const h = bob.dropFrom, dead = Math.max(380, H * 0.55), dizzy = Math.max(130, H * 0.2);
        bob.landing = { type: h >= dead ? 'dead' : h >= dizzy || bob.dizzy ? 'dizzy' : 'soft', at: now };
      }
      Sprite.draw(ctx, Math.round(bob.airX), Math.round(bob.airY), A, { frame: 'walkA', look: 0, blink: false, angry: true, headphones: bob.music, jersey: outfit(), santa: XMAS });
      placeUi(bob.airY, bob.airX + spriteW / 2);
      requestAnimationFrame(frame); return;
    }
    // ---- landing ----
    if (bob.landing) {
      const L = bob.landing, t = now - L.at;
      const flat = (o = {}) => { // lying on his back
        ctx.save(); ctx.globalAlpha = o.alpha ?? 1; ctx.translate(bob.x, H - 1); ctx.rotate(-Math.PI / 2);
        Sprite.draw(ctx, 0, 0, A, { frame: 'stand', look: 0, blink: true, angry: !o.calm, headphones: bob.music, jersey: outfit(), santa: XMAS });
        ctx.restore();
      };
      const stars = (n, emoji = '⭐') => {
        ctx.font = '16px "Segoe UI Emoji"'; ctx.textAlign = 'center';
        for (let i = 0; i < n; i++) { const a = now / 250 + i * (6.28 / n); ctx.fillText(emoji, bob.x + 6 * S + Math.cos(a) * 20, H - 18 * S + Math.sin(a) * 6); }
      };
      if (L.type === 'soft' && t < 450) { // small hop, nothing happens
        const squash = Math.sin(Math.min(1, t / 200) * Math.PI) * 1.2 * S;
        Sprite.draw(ctx, Math.round(bob.x), Math.round(STAND_TOP() + squash), A, { frame: 'stand', look: 0, blink: false, headphones: bob.music, jersey: outfit(), santa: XMAS });
        placeUi(STAND_TOP()); requestAnimationFrame(frame); return;
      }
      if (L.type === 'dizzy' && t < 4200) {
        if (t < 2200) { flat(); stars(3); pill('😵‍💫 الدنيا بتلف...', bob.x + 12 * S, H - 19 * S - 30); placeUi(H - 19 * S - 30, bob.x + 12 * S); }
        else { // gets up wobbling, eyes rolling
          const k = (t - 2200) / 2000, wob = Math.sin(now / 110) * 0.18 * (1 - k);
          ctx.save(); ctx.translate(bob.x + spriteW / 2, H); ctx.rotate(wob);
          Sprite.draw(ctx, -spriteW / 2, -24 * S + Math.max(0, 4 * S * (1 - k * 3)), A, { frame: 'stand', look: Math.round(Math.sin(now / 150)), blink: false, headphones: bob.music, jersey: outfit(), santa: XMAS });
          ctx.restore();
          if (k < 0.7) stars(2, '💫');
          placeUi(STAND_TOP());
        }
        requestAnimationFrame(frame); return;
      }
      if (L.type === 'dead' && t < 9500) {
        if (!L.said) { L.said = true; pages = []; render(); closeMenu(); closePlayer(); }
        if (t < 3200) { // knocked out: X eyes, the ghost floats up
          flat({ calm: true });
          ctx.font = 'bold 15px "Segoe UI", sans-serif'; ctx.fillStyle = '#111'; ctx.textAlign = 'center';
          for (const e of [5.6, 10.4]) ctx.fillText('✕', bob.x + 4.4 * S, H + 4 - e * S); // on his eyes (he's lying on his side)
          const g = Math.min(1, t / 3000);
          ctx.save(); ctx.globalAlpha = 1 - g * 0.6; ctx.font = '26px "Segoe UI Emoji"';
          ctx.fillText('👻', bob.x + 12 * S + Math.sin(now / 300) * 8, H - 16 * S - g * 140); ctx.restore();
          if (t > 600) pill(gx('💀 مات...', '💀 ماتت...'), bob.x + 12 * S, H - 19 * S - 30, 'rgba(60,60,70,.95)');
        } else if (t < 5000) { // shutting off like an old TV
          const k = (t - 3200) / 1800;
          flat({ calm: true, alpha: Math.max(0, 1 - k * 1.4) });
          ctx.fillStyle = `rgba(255,255,255,${Math.max(0, 0.9 - k)})`;
          ctx.fillRect(bob.x - 3 * S + k * 12 * S, H - 9 * S, Math.max(2, 30 * S * (1 - k)), 2);
          pill('🔌 فصل', bob.x + 12 * S, H - 19 * S - 30, 'rgba(60,60,70,.95)');
        } else if (t < 8300) { // nothing... then booting dots
          const dots = '.'.repeat(1 + Math.floor((t - 5000) / 400) % 3);
          if (t > 6200) pill(`🔄 ${gx('بيعمل', 'بتعمل')} ريستارت${dots}`, bob.x + spriteW / 2, H - 40, 'rgba(22,23,29,.92)');
        } else { // pops back up
          const k = (t - 8300) / 1200;
          ctx.save(); ctx.globalAlpha = Math.min(1, k * 2);
          Sprite.draw(ctx, Math.round(bob.x), Math.round(STAND_TOP() + (1 - Math.min(1, k * 1.5)) * 10 * S), A, { frame: 'stand', look: 0, blink: false, headphones: bob.music, jersey: outfit(), santa: XMAS });
          ctx.restore();
        }
        placeUi(H - 19 * S - 30, bob.x + 12 * S);
        requestAnimationFrame(frame); return;
      }
      if (L.type === 'dead') say([{ text: `أنا رجعت... 😒 ${yx('متحدفنيش', 'متحدفينيش')} من فوق كده تاني، أنا مش ${gx('بلاستيك', 'عروسة بلاستيك')}!` }], { mood: 'angry' });
      else if (L.type === 'dizzy') say([{ text: `أوووف 😵‍💫 راسي... خلاص ${gx('تمام', 'أنا تمام')}، بس ${yx('براحة', 'براحة')} عليا المرة الجاية` }]);
      bob.landing = null; bob.until = now + 15000; bob.mode = 'idle';
    }
    // ---- at home on the desktop: the house runs his life ----
    if (house.on && !bob.match) {
      bob.sink = 0; bob.ducked = false;
      requestAnimationFrame(frame); // first, so a drawing glitch can never stop him for good
      try {
        const r = house.drawBob(ctx, now, bob, { blink, angry, pill, busy: !isHidden(bubble), talk: V.state === 'speaking' || R.src ? Math.round(outLevel() * 3) / 3 : 0 });
        overhead(now, r.top, r.center);
        placeUi(r.top, r.center);
      } catch (e) { console.error('house frame', e); }
      return;
    }

    // music: he stays put (sitting / lying) and only nods his head
    if (bob.music) bob.beat *= 0.85;
    const vibe = bob.music ? (VIBES[bob.musicMood] || VIBES.default) : null;
    const nod = bob.gesture?.kind === 'nod' && now - bob.gesture.at < 1000 ? Math.floor((now - bob.gesture.at) / 220) % 2
      : !vibe ? 0
      : vibe.nod === 'beat' ? (bob.beat > (vibe.hard ? 0.25 : 0.4) ? 1 : 0)
      : vibe.nod === 'slow' ? Math.floor(now / 900) % 2 : 0;
    const focusing = bob.focus?.phase === 'focus';

    // duck behind the taskbar / back up for good when the mouse comes close
    if (bob.ducked && cursorNear()) {
      bob.ducked = false;
      if (bob.sink > 0.9) bob.waveUntil = now + 1400;
    }
    bob.sink += bob.ducked ? Math.min(1 - bob.sink, dt * 0.004) : -Math.min(bob.sink, dt * 0.012);

    let mug = null, water = false;
    if (now < bob.drinkUntil) { mug = Math.floor(now / 500) % 3 ? 'sip' : 'hand'; water = true; }      // drinking with you
    else if (now < bob.waterUntil && !focusing) { mug = 'hand'; water = true; }                     // "time for water!"
    else if (bob.mode === 'sit' && !bob.match && !bob.music && !focusing) {
      bob.sip = (bob.sip + dt) % 7000;
      mug = bob.sip > 5500 ? 'sip' : 'hand';
    }
    if (vibe && vibe.eyes === 'closed' && !focusing) blink = true;
    if (vibe && vibe.eyes === 'half') blink = blink || Math.floor(now / 1300) % 3 === 0;

    // calm songs: lies down on a mat with his head on a pillow
    if (lying()) {
      const lx = Math.round(bob.x), base = H - 2 * S;
      ctx.fillStyle = '#3d5a80'; ctx.fillRect(lx - 3 * S, base, 28 * S, 2 * S);
      ctx.fillStyle = '#98c1d9'; ctx.fillRect(lx - 3 * S, base - 4 * S, 6 * S, 4 * S);
      ctx.save();
      ctx.translate(lx, base - Math.floor(now / 1800) % 2);
      ctx.rotate(-Math.PI / 2);
      Sprite.draw(ctx, 0, 0, A, { frame: 'stand', look: 0, blink: true, headphones: true, nod: 0 });
      ctx.restore();
      floatEmoji(now, vibe, lx + 6 * S, H - 18 * S);
      placeUi(H - 19 * S, lx + 12 * S);
      requestAnimationFrame(frame); return;
    }

    const sitting = ((bob.mode === 'sit' && !outOf().typing) || bob.music || bob.focus) && !bob.ducked;
    if (bob.ducked || outOf().typing) mug = null;
    const legs = sitting ? 'sit' : 'stand';
    // standing around: changes pose now and then (hands on hips, arms folded, phone, thumbs up...) instead of standing to attention
    let pose = null;
    if (!sitting && !mug && !angry && !bob.ducked) {
      if (!bob.poseUntil || now > bob.poseUntil) {
        const POSES = [null, null, null, 'hips', 'crossed', 'pockets', 'thumbs', 'phone', 'phone', 'scratch'];
        bob.pose = POSES[Math.floor(Math.random() * POSES.length)];
        bob.poseUntil = now + (bob.pose ? rand(5000, 14000) : rand(8000, 20000));
      }
      pose = now < bob.waveUntil ? 'wave' : now < (bob.tickled || 0) ? 'cheer' : outOf().typing ? 'drum' : bob.pose;
    }
    const sink = bob.sink * ((sitting ? 26 : 24) - PEEK_ROWS) * S; // drawn below the window edge = behind the taskbar
    const groundY = H - (sitting ? 26 : 24) * S + sink;
    const laugh = now < (bob.tickled || 0), typing = outOf().typing;
    const shake = angry ? Math.sin(now / 30) * 2 : laugh ? Math.sin(now / 38) * 4 : 0;
    const bx = Math.round(bob.x + shake);

    // eyes follow the mouse when it's around
    let look = 0;
    if (cursor && Math.abs(cursor.x - (bob.x + spriteW / 2)) < 500 && cursor.y > H - 400) {
      look = Math.max(-1, Math.min(1, Math.round((cursor.x - (bob.x + spriteW / 2)) / 60)));
    }
    if (focusing && !angry) look = 0;

    // match TV beside Bob
    if (bob.match) {
      const tvW = 116, tvH = 70;
      const left = bob.x > tvW + 30;
      const tx = left ? bob.x - tvW - 18 : bob.x + spriteW + 18;
      Sprite.tv(ctx, tx, H - tvH - 22 + sink * 1.6, tvW, tvH, bob.match.match);
      if (!cursor || bob.sink < 0.5) look = left ? -1 : 1;
    }

    // hymns: soft golden light around him + a halo
    if (vibe?.glow && bob.sink < 0.5) {
      const cx = bob.x + spriteW / 2, cy = groundY + 11 * S, pulse = 1 + Math.sin(now / 700) * 0.08;
      const g = ctx.createRadialGradient(cx, cy, 6, cx, cy, 20 * S * pulse);
      g.addColorStop(0, 'rgba(255,236,150,.55)'); g.addColorStop(0.5, 'rgba(255,214,90,.22)'); g.addColorStop(1, 'rgba(255,214,90,0)');
      ctx.fillStyle = g; ctx.fillRect(cx - 22 * S, cy - 22 * S, 44 * S, 44 * S);
      ctx.strokeStyle = `rgba(255,215,80,${0.75 + Math.sin(now / 500) * 0.2})`; ctx.lineWidth = S * 0.7;
      ctx.beginPath(); ctx.ellipse(cx, groundY + 2 * S, 4.5 * S, 1.3 * S, 0, 0, Math.PI * 2); ctx.stroke();
    }

    Sprite.draw(ctx, bx, Math.round(groundY + bob.jump), A, {
      frame: legs, pose, t: pose === 'drum' ? (bob.taps % 2) * 220 : now, look: pose === 'phone' ? -1 : look, blink: blink || laugh, mug, water, nod: typing ? bob.taps % 2 : focusing ? Math.floor(now / 2600) % 2 : nod, angry,
      jersey: outfit(), santa: XMAS,
      headphones: bob.music,
      tear: vibe?.tear ? (now % 1600) / 1600 : 0,
      cross: Boolean(vibe?.cross), crossGlow: Math.floor(now / 600) % 2 === 0,
      talk: laugh ? 1 : V.state === 'speaking' || R.src ? Math.round(outLevel() * 3) / 3 : 0,
    });
    if (typing) drums(bx, groundY, now);
    if (laugh) { pill('هههههه بس بس! 😂', bob.x + spriteW / 2, groundY - 34); }
    if (focusing && !bob.ducked) laptop(bx, groundY + bob.jump, now);

    // water: little drops / gulps;  coffee: steam
    if (water && bob.sink < 0.5) {
      ctx.font = '15px "Segoe UI Emoji"'; ctx.textAlign = 'center';
      const p = (now % 1400) / 1400;
      ctx.save(); ctx.globalAlpha = 1 - p;
      ctx.fillText(now < bob.drinkUntil ? (Math.floor(now / 700) % 2 ? '💦' : '💧') : '💧', bob.x + spriteW + 6, groundY + (8 - p * 6) * S);
      ctx.restore();
    } else if (mug === 'hand') {
      ctx.fillStyle = 'rgba(255,255,255,.55)';
      for (let i = 0; i < 3; i++) {
        const p = ((now / 900) + i / 3) % 1;
        ctx.fillRect(bob.x + 14 * S + Math.sin(p * 6 + i) * 3, groundY + (16 - p * 6) * S, S / 1.5, S / 1.5);
      }
    }
    // mood emoji
    if (bob.mood === 'sad' || bob.mood === 'celebrate' || angry) {
      ctx.font = '22px "Segoe UI Emoji"'; ctx.textAlign = 'center';
      ctx.fillText(angry ? '💢' : bob.mood === 'sad' ? '😤' : '🎉', bob.x + spriteW / 2 + (angry ? 30 : 0), groundY + bob.jump - (angry ? 0 : 10));
    }
    if (vibe && bob.sink < 0.5) floatEmoji(now, vibe, bob.x + spriteW + 8, groundY + 4 * S);
    if (now < bob.waveUntil && sitting) { ctx.font = '20px "Segoe UI Emoji"'; ctx.textAlign = 'center'; ctx.fillText('👋', bob.x + spriteW + 10, groundY + 6 * S); }
    if (bob.sink < 0.5) { drawCover(now, groundY, bob.x + spriteW / 2); overhead(now, groundY, bob.x + spriteW / 2); }
    placeUi(groundY - (bob.focus ? 30 : 0));
    requestAnimationFrame(frame);
  }

  // pills over his head: voice state (mic level / thinking / connecting) + focus timer
  // ---- a little gesture when he finishes saying something, picked from what he said ----
  const GESTURES = [
    [/شكر|تسلم|حبيبي|بحبك|❤|💕/, '💖', 'hop'], [/ههه|😂|🤣|ضحك|هزار/, '😂', 'hop'],
    [/مبروك|جوووول|كسبنا|🎉|يا سلام|برافو/, '🎉', 'jump'], [/آسف|معلش|مقدرتش|مش متاح|مشكلة|للأسف/, '🤷', 'shake'],
    [/تمام|حاضر|أكيد|خلاص|ماشي|اتعمل|شغّلت|فتحت|حطيت|فكّرتك|هفكّرك|👍/, '👍', 'nod'], [/\?|؟/, '🤔', 'tilt'],
  ];
  function gesture(text) {
    const t = String(text || ''); if (!t.trim()) return;
    const g = GESTURES.find(([re]) => re.test(t)) || [null, '👍', 'nod'];
    bob.gesture = { emoji: g[1], kind: g[2], at: performance.now() };
    if (g[2] === 'jump' && !bob.jump) bob.vy = -7; else if (g[2] === 'hop' && !bob.jump) bob.vy = -4;
  }
  function drawGesture(now, topY, cx) {
    const G = bob.gesture; if (!G) return;
    const t = now - G.at; if (t > 1800) { bob.gesture = null; return; }
    const pop = Math.min(1, t / 160), fade = t > 1400 ? 1 - (t - 1400) / 400 : 1;
    const dx = G.kind === 'shake' ? Math.sin(t / 45) * 4 : G.kind === 'tilt' ? Math.sin(t / 300) * 3 : 0;
    const dy = G.kind === 'nod' ? Math.abs(Math.sin(t / 130)) * 4 : 0;
    ctx.save(); ctx.globalAlpha = fade; ctx.font = `${Math.round(14 + 8 * pop)}px "Segoe UI Emoji"`; ctx.textAlign = 'center';
    ctx.fillText(G.emoji, cx + 22 + dx, topY + 4 + dy - pop * 6); ctx.restore();
  }
  function overhead(now, topY, cx) {
    if (!bob.focus && !quiet.reason && V.state === 'off' && isHidden(bubble) && isHidden(panel) && unread()) pill(`💬 ${unread().toLocaleString('ar-EG')}`, cx, topY - 30);
    drawGesture(now, topY, cx);
    if (V.state !== 'off') {
      const y = topY - (bob.focus ? 58 : 30);
      if (V.state === 'listening') {
        const bars = '▁▂▃▄▅▆▇'; let lv = '';
        for (let i = 0; i < 5; i++) lv += bars[Math.max(0, Math.min(6, Math.round(V.level * 6 * (0.6 + 0.4 * Math.sin(now / 90 + i * 1.7)))))];
        pill(`🎙️ بسمعك ${lv}`, cx, y, 'rgba(229,72,77,.92)');
      } else if (V.state === 'thinking') pill(`${TOOL_LABEL[V.tool] || '🤔'}...`, cx, y);
      else if (V.state === 'connecting') pill(`⏳ بوصل${'.'.repeat(1 + Math.floor(now / 400) % 3)}`, cx, y);
    }
    if (bob.focus) {
      const f = bob.focus;
      pill(`${f.phase === 'focus' ? '🍅' : '☕'} ${mmss(f.endsAt - Date.now())}`, cx, topY - 30,
        f.phase === 'focus' ? 'rgba(229,72,77,.92)' : 'rgba(22,23,29,.92)');
    }
  }

  // Menu at the bottom, music player on top of it, bubble on top of everything.
  function placeUi(topY, center = bob.x + spriteW / 2) {
    topY = Math.min(topY, pillTop - 4); pillTop = Infinity;
    let bottom = H - topY + 14;
    for (const e of [panel, ...CARDS, player, bubble, clipBar]) {
      if (isHidden(e)) continue;
      e.style.visibility = bob.sink > 0.3 ? 'hidden' : 'visible'; // waits until he's back up
      if (e === bubble) $('bubble-text').style.setProperty('--maxh', `${Math.max(90, H - bottom - 110)}px`);
      if (CARDS.includes(e)) e.style.setProperty('--maxh', `${Math.max(120, Math.min(460, H - bottom - 80))}px`);
      const w = e.offsetWidth;
      const left = Math.max(8, Math.min(W - w - 8, center - w / 2));
      e.style.left = `${left}px`;
      e.style.bottom = `${bottom}px`;
      if (e === bubble) e.style.setProperty('--tail', `${Math.max(12, Math.min(w - 30, center - left - 9))}px`);
      bottom += e.offsetHeight + 10;
    }
    Snow.step(performance.now(), [panel, ...CARDS, player, bubble, clipBar], XMAS && bob.sink <= 0.3, GIRL);
  }

  requestAnimationFrame(frame);
})();
