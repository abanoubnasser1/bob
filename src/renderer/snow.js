// Christmas snow that piles up on top of Bob's cards (menu, bubble, player...), with two small snowmen on the highest one.
// Pixel art like Bob: every card gets its own small canvas (1 art pixel = 2 screen pixels) sitting on its top edge.
// It never takes clicks, and nothing is drawn while no card is open.
// eslint-disable-next-line no-unused-vars
const Snow = (() => {
  const PX = 2, SIDE = 14, SKY = 62, DROP = 12; // room beside, above and below the card's top edge (art pixels)
  const RADIUS = 8, STEP = 50; // the cards' round corners (16px); ms between two drawings
  const C = { snow: '#f5f8fc', mid: '#dbe5f1', low: '#b7c7db', coal: '#22242c', carrot: '#f08a3c', stick: '#7a5638' };
  const caps = new Map();

  function make(el) {
    const c = document.createElement('canvas');
    c.className = 'snowcap'; document.body.append(c);
    return { el, c, g: c.getContext('2d'), w: 0, open: false, drawn: 0, flakes: [] };
  }
  // soft hills: thick near the two ends, low in the middle, different every time a card opens
  function hills(w) {
    const p = [0, 1, 2].map(() => Math.random() * 6.28), bump = 0.56 + Math.random() * 0.08;
    return Array.from({ length: w }, (_, x) => {
      const u = x / w, end = Math.max(0, 1 - Math.min(u, 1 - u) / 0.24);
      const h = 2.6 + 3.6 * end * end * (3 - 2 * end) + 0.9 * Math.sin(u * 9 + p[0]) + 0.6 * Math.sin(u * 23 + p[1])
        + 4.5 * Math.exp(-(((u - bump) / 0.045) ** 2));
      return Math.max(1.4, h) * Math.min(1, (Math.min(x, w - 1 - x) + 1) / 5);
    });
  }
  const corner = (x, w) => { const d = RADIUS - Math.min(x, w - 1 - x) - 0.5; return d > 0 ? RADIUS - Math.sqrt(RADIUS * RADIUS - d * d) : 0; };

  function ball(g, cx, cy, r) {
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
      if (x * x + y * y > r * r + r * 0.6) continue;
      const s = (x + y * 1.3) / r;
      g.fillStyle = s > 1.15 ? C.low : s > 0.65 ? C.mid : C.snow; g.fillRect(cx + x, cy + y, 1, 1);
    }
  }
  function snowman(g, x, y, m, now) { // x = middle, y = where he stands
    const dot = (c, a, b, w = 1, h = 1) => { g.fillStyle = c; g.fillRect(x + a, y + b, w, h); };
    const wave = m.scarf && now % 9000 < 1200 ? Math.floor(now / 150) % 2 : 0, blink = (now + m.t) % 3700 < 140, d = m.dir;
    for (const s of [-1, 1]) { // twig arms
      const up = s === d ? wave * 2 : 0;
      dot(C.stick, s * 6, -7 - (up ? 1 : 0)); dot(C.stick, s * 7, -8 - up); dot(C.stick, s * 8, -9 - up); dot(C.stick, s * 9, -9 - up); dot(C.stick, s * 8, -10 - up);
    }
    ball(g, x, y - 4, 6); ball(g, x, y - 13, 4);
    dot(C.coal, 0, -6); dot(C.coal, 0, -3);
    if (!blink) { dot(C.coal, -2 + d, -14); dot(C.coal, 1 + d, -14); }
    dot(C.carrot, d > 0 ? 1 : -3, -12, 3, 1);
    if (m.scarf) { dot(m.scarf, -4, -10, 9, 2); dot(m.scarf, d * -3, -8, 2, 4); }
    else { dot(C.coal, -4, -17, 9, 1); dot(C.coal, -2, -21, 5, 4); dot(m.band, -2, -18, 5, 1); }
  }

  function draw(s, now, top) {
    const { g, w } = s, W = w + SIDE * 2, H = SKY + DROP, age = (now - s.since) / 1000;
    const k = 0.4 + 0.6 * Math.min(1, age / 25); // it keeps piling up for the first 25 seconds
    const h = (x) => s.hills[Math.max(0, Math.min(w - 1, x))] * k * (top ? 1 : 0.7); // a card under another one gets a thinner layer
    g.clearRect(0, 0, W, H);
    if (top) {
      if (s.flakes.length < W / 11 && Math.random() < 0.6) s.flakes.push({ x: Math.random() * W, y: 0, v: 0.35 + Math.random() * 0.5, t: Math.random() * 6, big: Math.random() < 0.25 });
      s.flakes = s.flakes.filter((f) => {
        f.y += f.v; f.x += Math.sin(now / 900 + f.t) * 0.25;
        const x = Math.round(f.x), on = x >= SIDE && x < SIDE + w, floor = on ? SKY + corner(x - SIDE, w) - h(x - SIDE) : H;
        if (f.y >= floor) return false;
        g.globalAlpha = 0.9 * Math.min(1, f.y / 14, on ? 1 : (H - f.y) / 14);
        g.fillStyle = C.snow; g.fillRect(x, Math.round(f.y), f.big ? 2 : 1, f.big ? 2 : 1);
        return true;
      });
      g.globalAlpha = 1;
      for (const m of s.men) { // they come up out of the snow one after the other
        const out = Math.min(1, Math.max(0, (age - m.after) / 0.7)); if (!out) continue;
        const x = Math.round(m.at * w), y = Math.round(SKY - h(x) + 1 + (1 - out) * 22);
        g.save(); g.beginPath(); g.rect(0, 0, W, SKY); g.clip(); snowman(g, SIDE + x, y, m, now); g.restore();
      }
    }
    for (let x = 0; x < w; x++) {
      const c = corner(x, w), y0 = Math.round(SKY + c - h(x)), y1 = Math.round(SKY + c + 1 + s.drip[x]);
      g.fillStyle = C.snow; g.fillRect(SIDE + x, y0, 1, y1 - y0);
      g.fillStyle = C.mid; g.fillRect(SIDE + x, y1 - 1, 1, 1);
    }
  }

  // cards = every card from the lowest to the highest on screen; called on every frame, draws about 20 times a second
  function step(now, cards, on, girl) {
    const open = on ? cards.filter((e) => !e.classList.contains('hidden') && e.style.visibility !== 'hidden' && e.offsetWidth) : [];
    for (const s of caps.values()) if (s.open && !open.includes(s.el)) { s.open = false; s.c.style.display = 'none'; }
    open.forEach((el, i) => {
      let s = caps.get(el); if (!s) caps.set(el, s = make(el));
      const w = Math.round(el.offsetWidth / PX), top = i === open.length - 1;
      if (!s.open || s.w !== w) {
        if (!s.open) { s.since = now; s.flakes = []; }
        Object.assign(s, { open: true, w, hills: hills(w), drawn: 0 });
        const p = Math.random() * 6; s.drip = Array.from({ length: w }, (_, x) => 1 + Math.max(0, Math.round(Math.sin(x / 5 + p) + Math.sin(x / 11 + p * 2))));
        s.men = [{ at: 0.34, dir: 1, after: 0.6, t: 0, band: '#c8102e' }, { at: 0.72, dir: -1, after: 1.3, t: 1500, scarf: girl ? '#ff6fae' : '#c8102e' }];
        s.c.width = w + SIDE * 2; s.c.height = SKY + DROP;
        s.c.style.width = `${s.c.width * PX}px`; s.c.style.height = `${s.c.height * PX}px`; s.c.style.display = 'block';
      }
      s.c.style.left = `${Math.round(el.offsetLeft - SIDE * PX)}px`; s.c.style.top = `${Math.round(el.offsetTop - SKY * PX)}px`;
      if (now - s.drawn >= STEP) { s.drawn = now; draw(s, now, top); }
    });
  }
  return { step };
})();
