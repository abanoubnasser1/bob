// Bob's house: a cosy boho isometric pixel-art room (bed corner · desk · kitchen · living room · bathroom)
// with Bob and his golden retriever living in it.
// The room itself is rendered once into the real Windows wallpaper (behind your icons and windows), so it
// only ever shows on the desktop. While you're on the empty desktop the live bits are drawn on top of it at
// the exact same spot, at the same pixel size: Bob, the dog, swaying plants, clouds / rain / stars in the
// windows, the clock, the PC + speakers + spectrum moving with your music, the outside temperature...
// Bob finds his way around the furniture with A* on a walk grid (straight lines wherever he can).
// Click anything in the room and he goes to it; click him and he comes to the middle and talks to you.
(() => {
  // ---------------- geometry (art pixels; 1 tile = 16x8 px, z = px up) ----------------
  const GX = 16, GY = 12, WH = 48;
  // Christmas patch: 9 Dec 2026 .. 7 Jan 2027 (inclusive)
  const XMAS = () => { const d = new Date(); return d >= new Date(2026, 11, 9) && d < new Date(2027, 0, 8); };
  const AW = 242, AH = 178, OX = 106, OY = 56;
  // the art is rendered at RES x: shapes (floor, walls, furniture, lines) get half-pixel edges and finer lines,
  // hand-placed pixels (dot / fillRect / sprites) stay one art pixel. Everything is still written in art pixels.
  const RES = 2;
  const mkArt = () => { const c = document.createElement('canvas'); c.width = AW * RES; c.height = AH * RES; c.getContext('2d').setTransform(RES, 0, 0, RES, 0, 0); return c; };
  const P = (x, y, z = 0) => [OX + (x - y) * 8, OY + (x + y) * 4 - z];
  const unP = (ax, ay) => { const a = (ax - OX) / 8, b = (ay - OY) / 4; return [(a + b) / 2, (b - a) / 2]; };

  const shade = (hex, amt) => {
    const n = parseInt(hex.slice(1), 16), f = (c) => Math.max(0, Math.min(255, Math.round(c * (1 + amt))));
    return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
  };
  // pixel-exact polygon fill (no anti-aliasing): one 1px-high rect per scanline
  function poly(g, pts, color) {
    g.fillStyle = color;
    let y0 = Infinity, y1 = -Infinity;
    for (const p of pts) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    const st = 1 / RES;
    for (let Y = Math.round(y0 * RES); Y < Math.round(y1 * RES); Y++) {
      const y = Y / RES, yc = y + st / 2; let xl = Infinity, xr = -Infinity;
      for (let i = 0; i < pts.length; i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
        if ((yc >= ay && yc < by) || (yc >= by && yc < ay)) { const x = ax + ((yc - ay) * (bx - ax)) / (by - ay); xl = Math.min(xl, x); xr = Math.max(xr, x); }
      }
      const l = Math.round(xl * RES) / RES, r = Math.round(xr * RES) / RES;
      if (r > l) g.fillRect(l, y, r - l, st);
    }
  }
  function line(g, [x0, y0], [x1, y1], color) {
    g.fillStyle = color; x0 = Math.round(x0 * RES); y0 = Math.round(y0 * RES); x1 = Math.round(x1 * RES); y1 = Math.round(y1 * RES);
    const st = 1 / RES;
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let e = dx + dy;
    for (;;) { g.fillRect(x0 * st, y0 * st, st, st); if (x0 === x1 && y0 === y1) break; const e2 = 2 * e; if (e2 >= dy) { e += dy; x0 += sx; } if (e2 <= dx) { e += dx; y0 += sy; } }
  }
  const dot = (g, x, y, c) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), 1, 1); };
  const fdot = (g, x, y, c) => { g.fillStyle = c; g.fillRect(Math.round(x * RES) / RES, Math.round(y * RES) / RES, 1 / RES, 1 / RES); }; // one fine (sub) pixel
  const pt = (g, x, y, z, c) => { const [a, b] = P(x, y, z); dot(g, a, b, c); };
  // iso box: +y face (front-left) / +x face (front-right) / top, with a light edge along the top
  function box(g, x, y, z, w, d, h, c, o = {}) {
    const top = o.top || c, left = o.left || shade(c, -0.14), right = o.right || shade(c, -0.3);
    poly(g, [P(x, y + d, z), P(x + w, y + d, z), P(x + w, y + d, z + h), P(x, y + d, z + h)], left);
    poly(g, [P(x + w, y, z), P(x + w, y + d, z), P(x + w, y + d, z + h), P(x + w, y, z + h)], right);
    poly(g, [P(x, y, z + h), P(x + w, y, z + h), P(x + w, y + d, z + h), P(x, y + d, z + h)], top);
    if (!o.flat) {
      const hi = o.edge || shade(c, 0.16);
      line(g, P(x, y + d, z + h), P(x + w, y + d, z + h), hi); line(g, P(x + w, y, z + h), P(x + w, y + d, z + h), hi);
    }
  }
  const faceY = (g, y, x1, x2, z1, z2, c) => poly(g, [P(x1, y, z1), P(x2, y, z1), P(x2, y, z2), P(x1, y, z2)], c); // plane y = const
  const faceX = (g, x, y1, y2, z1, z2, c) => poly(g, [P(x, y1, z1), P(x, y2, z1), P(x, y2, z2), P(x, y1, z2)], c); // plane x = const
  const floor = (g, x1, y1, x2, y2, c, z = 0) => poly(g, [P(x1, y1, z), P(x2, y1, z), P(x2, y2, z), P(x1, y2, z)], c);
  function disc(g, cx, cy, r, z, c) { const pts = []; for (let i = 0; i < 20; i++) { const a = (i / 20) * 6.2832; pts.push(P(cx + Math.cos(a) * r, cy + Math.sin(a) * r, z)); } poly(g, pts, c); }
  function cyl(g, cx, cy, r, z, h, c, top) { // round thing: the half of the side you can see + the top
    const side = [];
    for (let i = 0; i <= 10; i++) { const a = -Math.PI / 4 + (i / 10) * Math.PI; side.push(P(cx + Math.cos(a) * r, cy + Math.sin(a) * r, z)); }
    for (let i = 10; i >= 0; i--) { const a = -Math.PI / 4 + (i / 10) * Math.PI; side.push(P(cx + Math.cos(a) * r, cy + Math.sin(a) * r, z + h)); }
    poly(g, side, shade(c, -0.18)); disc(g, cx, cy, r, z + h, top || c);
  }
  const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

  // ---------------- palette ----------------
  const C = {
    wallR: '#ecdcc4', wallL: '#dcc6a6', lowR: '#d9c19c', lowL: '#c9b08b', cap: '#f5eee3',
    wood: '#b88457', woodD: '#8a5a32', woodL: '#d4a877', walnut: '#6b4428',
    rattan: '#cf9f5f', rattanD: '#a97a40', cream: '#f0e4ca', linen: '#f6f1e7',
    terra: '#c8643c', mustard: '#d9a43b', sage: '#8fa77a', sageD: '#6f8a5d', rust: '#a44a2a', teal: '#2f6f73', plum: '#7a4b63', blush: '#e5a990',
    leaf: '#4f8a3c', leafD: '#36692b', leafL: '#78b257',
  };

  const phaseOf = (hr = new Date().getHours()) => (hr >= 7 && hr < 17 ? 'day' : (hr >= 17 && hr < 19) || (hr >= 5 && hr < 7) ? 'eve' : 'night');
  function skyOf(ph, wx) {
    const s = wx?.sky || 'clear';
    if (ph === 'night') return s === 'clear' ? ['#141f45', '#24366a'] : ['#1a2038', '#2a3150'];
    if (ph === 'eve') return s === 'rain' ? ['#7b6f80', '#a8939a'] : ['#f29e6d', '#ffd3a1'];
    return s === 'rain' || s === 'fog' ? ['#8d9aa8', '#b9c3cc'] : s === 'cloud' ? ['#9ec4dc', '#cfe3ef'] : ['#79c6f2', '#c4ebff'];
  }

  // ---------------- windows (static in the wallpaper, redrawn live with moving clouds / rain / stars) ----------------
  const WINS = [{ side: 'x', a1: 1.1, a2: 3.0, z1: 18, z2: 38 }, { side: 'y', a1: 7.35, a2: 9.25, z1: 16, z2: 38 }];
  function win(g, w, ph, wx, t) {
    const F = w.side === 'x' ? (u1, u2, za, zb, c) => faceX(g, 0, u1, u2, za, zb, c) : (u1, u2, za, zb, c) => faceY(g, 0, u1, u2, za, zb, c);
    const Q = w.side === 'x' ? (u, z) => P(0, u, z) : (u, z) => P(u, 0, z);
    const frame = '#7a5233', { a1, a2, z1, z2 } = w;
    const g1 = a1 + 0.12, g2 = a2 - 0.12, h1 = z1 + 1.5, h2 = z2 - 1.5;
    const clip = (u1, u2, za, zb, c) => { u1 = Math.max(u1, g1); u2 = Math.min(u2, g2); za = Math.max(za, h1); zb = Math.min(zb, h2); if (u2 > u1 && zb > za) F(u1, u2, za, zb, c); };
    F(a1 - 0.1, a2 + 0.1, z1 - 0.8, z2 + 0.8, frame);
    const sky = skyOf(ph, wx);
    F(g1, g2, h1, h2, sky[0]); F(g1, g2, h1 + (h2 - h1) * 0.55, h2, sky[1]);
    const kind = wx?.sky || 'clear';
    if (ph === 'night' && kind === 'clear') {
      for (let i = 0; i < 7; i++) {
        const u = g1 + hash(i + w.a1) * (g2 - g1), z = h1 + 3 + hash(i * 3 + w.z1) * (h2 - h1 - 4);
        const tw = Math.sin(t / 700 + i * 2.1) > 0.6;
        const [px, py] = Q(u, z); dot(g, px, py, tw ? '#ffffff' : '#c9d4ff');
      }
      if (w.side === 'x') { const [mx, my] = Q(g2 - 0.45, h2 - 4); g.fillStyle = '#fff6c2'; g.fillRect(mx, my, 3, 3); g.fillStyle = sky[1]; g.fillRect(mx + 1, my, 2, 2); }
    }
    if (ph === 'day' && kind === 'clear' && w.side === 'y') { const [sx, sy] = Q(g1 + 0.45, h2 - 4); g.fillStyle = '#fff1a8'; g.fillRect(sx, sy, 3, 3); g.fillRect(sx + 1, sy - 1, 1, 5); g.fillRect(sx - 1, sy + 1, 5, 1); }
    // clouds drift across
    const nc = kind === 'clear' ? 1 : 3, cc = ph === 'night' ? '#3a4466' : kind === 'rain' ? '#d5dbe1' : '#ffffff';
    for (let i = 0; i < nc; i++) {
      const span = g2 - g1 + 1.4, u = g1 - 0.7 + (((t / 1000) * (0.012 + i * 0.006) + hash(i * 7 + w.a1)) % 1) * span;
      const z = h1 + (h2 - h1) * (0.45 + 0.17 * i);
      clip(u, u + 0.75, z, z + 1.5, cc); clip(u + 0.12, u + 0.5, z + 1.5, z + 2.8, cc); clip(u + 0.4, u + 0.62, z + 1.5, z + 2.2, cc);
    }
    if (kind === 'rain') {
      for (let i = 0; i < 9; i++) {
        const u = g1 + hash(i * 5.3 + w.a1) * (g2 - g1), z = h2 - (((t / 650) + hash(i * 1.7)) % 1) * (h2 - h1 - 3);
        if (z - 2.5 > h1) line(g, Q(u, z), Q(u - 0.04, z - 2.5), '#cfe3f5');
      }
    }
    // muntins, sill, curtains + rod
    const um = (a1 + a2) / 2, zm = (z1 + z2) / 2;
    F(um - 0.06, um + 0.06, h1, h2, frame); F(g1, g2, zm - 0.5, zm + 0.5, frame);
    if (w.side === 'x') box(g, 0, a1 - 0.15, z1 - 2, 0.4, a2 - a1 + 0.3, 1.2, '#e8dcc8', { flat: true });
    else box(g, a1 - 0.15, 0, z1 - 2, a2 - a1 + 0.3, 0.4, 1.2, '#e8dcc8', { flat: true });
    for (const [u1, u2] of [[a1 - 0.5, a1 - 0.05], [a2 + 0.05, a2 + 0.5]]) {
      F(u1, u2, z1 - 6, z2 + 3, '#efe2c9');
      for (let k = 1; k < 3; k++) { const u = u1 + ((u2 - u1) * k) / 3; line(g, Q(u, z1 - 6), Q(u, z2 + 3), '#dccaa9'); }
      F(u1, u2, z1 - 6, z1 - 5, C.terra);
    }
    line(g, Q(a1 - 0.6, z2 + 3.5), Q(a2 + 0.6, z2 + 3.5), C.walnut);
  }

  // ---------------- string lights along the top of both walls ----------------
  const BULB_COLS = ['#ffd27a', '#ff9f6b', '#fff1b8', '#ffb3c7'];
  const BULBS = (() => {
    const out = [];
    const run = (side, from, to) => {
      let i = 0;
      for (let u = from; u <= to; u += 0.55, i++) {
        const seg = ((u - from) % 2.2) / 2.2, z = 43.5 - Math.sin(seg * Math.PI) * 2.2;
        out.push({ p: side === 'x' ? P(0.05, u, z) : P(u, 0.05, z), c: BULB_COLS[i % 4], i: out.length });
      }
    };
    run('y', 0.4, 9.3); run('x', 0.6, 7.6);
    return out;
  })();
  function stringLights(g) {
    for (let i = 1; i < BULBS.length; i++) {
      const a = BULBS[i - 1].p, b = BULBS[i].p;
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 12) line(g, a, b, '#4a3a2c');
    }
    for (const b of BULBS) { dot(g, b.p[0], b.p[1] + 1, b.c); dot(g, b.p[0], b.p[1] + 2, shade(b.c, -0.15)); }
  }

  // tiny pixel font (temperature) + icons
  const FONT = {
    0: ['111', '101', '101', '101', '111'], 1: ['010', '110', '010', '010', '111'], 2: ['111', '001', '111', '100', '111'], 3: ['111', '001', '111', '001', '111'],
    4: ['101', '101', '111', '001', '001'], 5: ['111', '100', '111', '001', '111'], 6: ['111', '100', '111', '101', '111'], 7: ['111', '001', '010', '010', '010'],
    8: ['111', '101', '111', '101', '111'], 9: ['111', '101', '111', '001', '111'], '-': ['000', '000', '111', '000', '000'], '°': ['11', '11'],
  };
  const ICON = {
    sun: [['..1..', '.111.', '11111', '.111.', '..1..'], '#ffd23f'], moon: [['.111.', '11...', '11...', '11...', '.111.'], '#fff1b8'],
    cloud: [['.....', '.11..', '1111.', '11111', '.....'], '#f1f5f9'], rain: [['.11..', '1111.', '11111', '.....', '1.1.1'], '#9ad0f5'],
  };
  const glyph = (g, rows, x, y, c) => rows.forEach((r, j) => [...r].forEach((ch, i) => { if (ch === '1') dot(g, x + i, y + j, c); }));
  const SIGN = { x0: 2.05, x1: 4.3, z0: 27, z1: 36, y: 0.16 }; // the little weather board on the wall (tiles / z px)
  // text painted flat on the wall: every pixel follows the wall's slope, so it sits on it like the rest of the room
  // (each character stays upright and readable; the characters step down the wall's 2:1 slope)
  function wallText(g, parts, x, ztop) {
    const [bx, by] = P(x, SIGN.y, ztop).map(Math.round); let col = 0;
    for (const [rows, c] of parts) {
      rows.forEach((r, j) => [...r].forEach((ch, i) => { if (ch === '1') dot(g, bx + col + i, by + j + Math.round((col + 1) / 2), c); }));
      col += rows[0].length + 1;
    }
  }

  // ---------------- plants (static in the wallpaper, swaying live) ----------------
  function leafBlob(g, x, y, c, cd) { g.fillStyle = cd; g.fillRect(x - 1, y, 3, 2); g.fillStyle = c; g.fillRect(x - 1, y - 1, 3, 2); g.fillRect(x, y - 2, 1, 1); }
  const PLANTS = [
    { id: 'monstera', fp: [15.3, 4.75, 15.8, 5.25], draw(g, s) { // small monstera in a woven basket
      cyl(g, 15.55, 5.0, 0.22, 0, 3.5, C.rattan, '#5a3f2a');
      for (let z = 0.8; z < 3.5; z += 1.2) { const [a, b] = P(15.37, 5.2, z), [c2, d2] = P(15.75, 5.02, z); line(g, [a, b], [c2, d2], C.rattanD); }
      const base = P(15.55, 5.0, 3.5);
      [[-5, -7, 0], [5, -8, 1], [0, -11, 2], [-6, -3, 3], [6, -3, 4]].forEach(([dx, dy, k]) => {
        const sw = Math.round(Math.sin(s * 1.0 + k) * (Math.abs(dy) / 11) * 1.2);
        const lx = base[0] + dx + sw, ly = base[1] + dy;
        line(g, base, [lx, ly + 1], C.leafD);
        poly(g, [[lx - 3, ly], [lx, ly - 2], [lx + 3, ly], [lx + 2, ly + 2], [lx - 2, ly + 2]], k % 2 ? C.leaf : C.leafL);
        dot(g, lx - 1, ly + 1, C.leafD); dot(g, lx + 1, ly, C.leafD);
      });
    } },
    { id: 'snake', fp: [9.5, 0.22, 10.1, 0.82], front: ['kitchenFront'], draw(g, s) { // snake plant in a terracotta pot
      cyl(g, 9.8, 0.52, 0.27, 0, 4.5, C.terra, '#4a3324');
      const base = P(9.8, 0.52, 4.5);
      [[-3, 15], [-1, 20], [1, 17], [3, 13], [0, 11], [2, 22]].forEach(([dx, hh], k) => {
        const sw = Math.sin(s * 0.8 + k * 1.3) * (hh / 22) * 1.3;
        poly(g, [[base[0] + dx - 1, base[1]], [base[0] + dx + 1, base[1]], [base[0] + dx + sw + 0.5, base[1] - hh], [base[0] + dx + sw - 0.5, base[1] - hh + 1]], k % 2 ? '#3d7a3a' : '#5a9a45');
        dot(g, base[0] + dx + sw * 0.5, base[1] - hh * 0.5, '#c9d47a');
      });
    } },
    { id: 'pothos', fp: [8.0, 0.2, 8.6, 0.7], hang: true, draw(g, s) { // hanging pothos in a macramé hanger, over the window
      const hook = P(8.3, 0.05, 46), pot = P(8.3, 0.45, 34);
      line(g, hook, [pot[0] - 3, pot[1] - 2], C.cream); line(g, hook, [pot[0] + 3, pot[1] - 2], C.cream);
      cyl(g, 8.3, 0.45, 0.28, 31.5, 2.6, '#e8d9bd', '#3a2a20');
      [[-3, 13], [0, 17], [3, 11], [-1, 8]].forEach(([dx, len], k) => {
        let x = pot[0] + dx, y = pot[1] + 1;
        for (let j = 0; j < len; j++) {
          const sw = Math.sin(s * 1.1 + k + j * 0.15) * (j / len) * 2.2;
          const xx = x + sw;
          dot(g, xx, y + j, C.leafD);
          if (j % 3 === 1) { dot(g, xx + (j % 2 ? 1 : -1), y + j, (j + k) % 2 ? C.leafL : C.leaf); dot(g, xx + (j % 2 ? 1 : -1), y + j + 1, C.leaf); }
        }
      });
    } },
    { id: 'palm', fp: [15.1, 7.2, 15.8, 7.9], draw(g, s) { // kentia palm by the door
      cyl(g, 15.45, 7.55, 0.3, 0, 5.5, C.cream, '#4a3324');
      for (let z = 1.5; z < 5; z += 1.8) { const [a, b] = P(15.2, 7.85, z), [c2, d2] = P(15.75, 7.6, z); line(g, [a, b], [c2, d2], C.terra); }
      const base = P(15.45, 7.55, 5.5);
      [[-12, -14], [11, -16], [-6, -22], [6, -24], [0, -27], [-13, -5], [13, -7]].forEach(([dx, dy], k) => {
        const sw = Math.sin(s * 0.9 + k * 0.8) * (Math.abs(dy) / 27) * 1.8;
        const tip = [base[0] + dx + sw, base[1] + dy];
        line(g, base, tip, C.leafD);
        const n = Math.hypot(dx, dy);
        for (let f = 0.3; f < 1; f += 0.14) {
          const px = base[0] + (tip[0] - base[0]) * f, py = base[1] + (tip[1] - base[1]) * f;
          dot(g, px - 1, py + 1, k % 2 ? C.leaf : C.leafL); dot(g, px + 1, py + 1, C.leaf); if (n > 20) dot(g, px, py + 2, C.leafL);
        }
      });
    } },
    ...(XMAS() ? [{ id: 'xmastree', fp: [14.55, 2.5, 15.55, 3.5], draw(g, s) { // Christmas tree: red pot, 4 tiers, twinkling lights, baubles, star, gifts
      const cx = 15.05, cy = 3.0;
      box(g, 14.45, 3.25, 0, 0.45, 0.4, 2.6, '#2a9d8f', { top: '#3cc1b1' }); line(g, P(14.67, 3.25, 0), P(14.67, 3.25, 2.6), '#ffd23f'); // gifts
      box(g, 15.25, 3.35, 0, 0.4, 0.35, 2, '#e63946', { top: '#ff6b78' }); line(g, P(15.45, 3.35, 0), P(15.45, 3.35, 2), '#f6f6f6');
      cyl(g, cx, cy, 0.24, 0, 3, '#c8102e', '#7a0818');
      const base = P(cx, cy, 3);
      g.fillStyle = '#5a3a22'; g.fillRect(base[0] - 1, base[1] - 4, 3, 4);
      const TIERS = [[4, 13, 11], [12, 11, 10], [19, 9, 9], [25, 6, 8]]; // [z, half width px, height px]
      const LIGHTS = ['#ffd23f', '#ff4d6d', '#5ec8ff', '#7dff9a', '#ffffff'];
      let n = 0;
      for (const [z, w, hh] of TIERS) {
        const [bx, by] = P(cx, cy, z);
        poly(g, [[bx - w, by], [bx, by - hh], [bx, by + 2]], '#2f7d3a');
        poly(g, [[bx + w, by], [bx, by - hh], [bx, by + 2]], '#1f5e2b');
        for (let i = -w + 2; i < w - 1; i += 2) dot(g, bx + i, by - ((i * 7) & 1), i % 4 ? '#3f9a4a' : '#1a4f24'); // needles on the edge
        for (let i = 0; i < 5; i++) { // lights along a drooping garland + baubles
          const fx = -w + 3 + (i * (2 * w - 5)) / 4, fy = by - 2 - Math.round(Math.abs(fx) / w * 2) - (i % 2);
          const on = (Math.floor(s * 2.2) + n) % 3 !== 0;
          dot(g, bx + Math.round(fx), fy, on ? LIGHTS[(n + Math.floor(s * 0.7)) % LIGHTS.length] : '#3a5a3a');
          if (i === 1 || i === 3) { const c = n % 2 ? '#e63946' : '#ffcf40'; g.fillStyle = c; g.fillRect(bx + Math.round(fx) - 1, fy - 4, 2, 2); }
          n++;
        }
      }
      const [tx, ty] = P(cx, cy, 25); const sy = ty - 9, glow = 0.5 + Math.sin(s * 3) * 0.5; // star
      g.fillStyle = glow > 0.5 ? '#fff3a8' : '#ffd23f'; g.fillRect(tx - 1, sy - 2, 3, 5); g.fillRect(tx - 2, sy - 1, 5, 3);
      dot(g, tx, sy - 3, '#ffd23f'); dot(g, tx - 3, sy, '#ffd23f'); dot(g, tx + 3, sy, '#ffd23f'); dot(g, tx, sy + 3, '#ffd23f');
    } }] : []),
  ];

  // ---------------- furniture ----------------
  // fp = footprint [x0,y0,x1,y1] for walking around it; occ = gets redrawn in front of someone standing behind it
  const PIECES = {
    chairBack: (g) => { box(g, 4.95, 2.28, 6.5, 0.9, 0.2, 8.5, GR('#3b3f48', '#f4a6c4')); box(g, 5.0, 2.3, 9.5, 0.8, 0.16, 4.5, GR('#4b505b', '#ffd0e2'), { flat: true }); },
    sofaBack: (g) => {
      box(g, 5.95, 5.0, 3, 0.4, 2.6, 6.5, C.sage);
      box(g, 5.0, 7.3, 3, 1.35, 0.35, 4.5, C.sageD, { top: C.sage });
    },
    fridgeDoor: (g) => {
      box(g, 15.9, 1.5, 1, 0.12, 1.2, 20.3, '#efe3c8', { right: '#e3d6b8', left: '#d6c8a8' }); // only the fridge part opens, the freezer stays shut
      box(g, 15.98, 1.6, 12, 0.06, 0.08, 7, '#c9c9c9', { flat: true });
    },
    kitchenFront: (g) => { // counter, sink, stove, espresso machine, shelves (everything but the wall tiles)
      box(g, 10.4, 0.1, 0, 4.1, 1.3, 10, C.sage, { top: C.sage });
      for (const x of [10.5, 11.5, 12.75, 13.55]) { faceY(g, 1.42, x, x + 0.85, 1, 8.8, C.sageD); faceY(g, 1.42, x + 0.07, x + 0.78, 1.6, 8.2, C.sage); pt(g, x + 0.7, 1.42, 6.5, '#d4a857'); }
      box(g, 10.35, 0.05, 10, 4.2, 1.45, 1.3, C.woodL); // butcher-block top
      floor(g, 10.6, 0.35, 11.5, 1.15, '#9aa4aa', 11.3); floor(g, 10.7, 0.45, 11.4, 1.05, '#c4ccd0', 11.3); // sink + brass tap
      box(g, 10.95, 0.15, 11.3, 0.12, 0.12, 4, '#c99a3e'); box(g, 10.95, 0.15, 15.3, 0.12, 0.45, 0.7, '#c99a3e');
      for (const [x, y] of [[11.85, 0.35], [12.35, 0.35], [11.85, 0.85], [12.35, 0.85]]) { disc(g, x + 0.18, y + 0.18, 0.2, 11.32, '#2a2a2a'); disc(g, x + 0.18, y + 0.18, 0.1, 11.33, '#555555'); }
      box(g, 13.4, 0.3, 11.3, 0.85, 0.75, 6.5, '#d8d4cc', { top: '#3b3b3b' }); box(g, 13.4, 0.3, 17.8, 0.85, 0.75, 0.6, '#9da3a8', { flat: true }); // espresso machine
      box(g, 13.7, 1.0, 14, 0.3, 0.15, 1.2, '#555555'); faceY(g, 1.05, 13.5, 13.62, 15.5, 16.3, '#e63946'); box(g, 13.75, 1.0, 11.3, 0.2, 0.2, 1.2, '#f4f1ea');
      cyl(g, 14.25, 0.4, 0.18, 11.3, 2.2, '#e9d8bd', '#c79a5e'); // jar
      // open shelves with plates, jars and a trailing plant
      for (const z of [26, 31.5]) { box(g, 10.5, 0, z, 3.9, 0.5, 0.5, C.woodL, { flat: true }); }
      for (let k = 0; k < 4; k++) disc(g, 10.8 + k * 0.22, 0.25, 0.2, 26.5 + k * 0.2, k % 2 ? '#f4efe6' : C.blush);
      for (let k = 0; k < 3; k++) cyl(g, 12.3 + k * 0.45, 0.25, 0.15, 26.5, 2 + (k % 2), ['#e8d9bd', '#d7e7e1', '#f0d7b7'][k], '#8a5a32');
      cyl(g, 11.1, 0.25, 0.17, 32, 1.6, C.terra, '#3a2a20'); for (let j = 0; j < 9; j++) pt(g, 11.0 + (j % 2) * 0.08, 0.45, 32 - j * 1.2, j % 2 ? C.leaf : C.leafL);
      for (let k = 0; k < 3; k++) cyl(g, 12.6 + k * 0.5, 0.25, 0.13, 32, 1.8, ['#f2e6d0', '#e2c9a0', '#fff6e6'][k]);
    },
    tubFront: (g) => {
      faceY(g, 9.75, 0.2, 2.75, 1.5, 7.2, '#f4f6f6'); faceX(g, 2.75, 8.35, 9.75, 1.5, 7.2, '#d9dfe1');
      box(g, 0.2, 9.5, 7.2, 2.55, 0.25, 0.6, '#ffffff', { flat: true }); box(g, 2.5, 8.35, 7.2, 0.25, 1.4, 0.6, '#ffffff', { flat: true });
      for (const [x, y] of [[0.4, 9.6], [2.55, 9.6]]) box(g, x, y, 0, 0.14, 0.14, 1.6, '#b87333');
      line(g, P(0.3, 9.75, 3.2), P(2.7, 9.75, 3.2), '#e6eaeb');
    },
  };

  const FURN = [
    { id: 'bed', fp: [0.1, 0.05, 2.45, 3.65], draw(g) {
      box(g, 0.15, 0.08, 0, 2.25, 0.27, 15, C.rattan); // rattan headboard
      for (let x = 0.3; x < 2.3; x += 0.32) for (let z = 2; z < 14; z += 2.4) faceY(g, 0.35, x, x + 0.16, z, z + 1.2, C.rattanD);
      box(g, 0.15, 0.35, 0, 2.25, 3.25, 3.5, C.walnut); // frame + mattress
      box(g, 0.2, 0.4, 3.5, 2.15, 3.15, 2.5, C.linen);
      box(g, 0.35, 0.5, 6, 0.95, 0.72, 1.7, C.terra); // pillows
      for (let i = 0; i < 4; i++) pt(g, 0.5 + i * 0.22, 1.22, 6.9, '#f0c9a8');
      box(g, 1.32, 0.55, 6, 0.95, 0.66, 1.5, C.cream);
      line(g, P(1.4, 1.21, 6.8), P(2.2, 1.21, 6.8), C.sage);
      box(g, 0.18, 1.35, 6, 2.2, 1.85, 1.0, C.mustard, { edge: GR('#ebbd5c', '#f6cfe0') }); // rumpled duvet
      box(g, 0.5, 1.6, 7.0, 0.9, 0.7, 0.7, GR('#e2b04e', '#efb6cd'), { flat: true }); box(g, 1.3, 2.3, 7.0, 0.8, 0.6, 0.5, GR('#cf9a33', '#e59fbc'), { flat: true });
      line(g, P(0.3, 2.0, 7.0), P(1.0, 2.6, 7.0), GR('#b8862a', '#d987a8'));
      if (GIRL_ROOM) { // little hearts on the duvet
        for (const [x, y] of [[0.6, 1.55], [1.5, 1.75], [1.0, 2.75], [2.0, 2.4]]) { pt(g, x, y, 7.05, '#ff7eb0'); pt(g, x + 0.08, y, 7.05, '#ff7eb0'); pt(g, x + 0.04, y + 0.06, 7.05, '#ff7eb0'); }
      }
      box(g, 0.18, 3.0, 6, 2.2, 0.55, 1.1, C.rust); // boho throw over the foot
      for (let y = 3.08; y < 3.55; y += 0.16) line(g, P(0.2, y, 7.1), P(2.38, y, 7.1), '#d98a4e');
      faceY(g, 3.62, 0.2, 2.38, 2.2, 7.1, C.rust);
      for (let x = 0.3; x < 2.35; x += 0.22) { line(g, P(x, 3.62, 2.2), P(x, 3.62, 1.2), C.cream); }
      line(g, P(0.2, 3.62, 4.5), P(2.38, 3.62, 4.5), '#d98a4e');
      if (GIRL_ROOM) { // Noga: a teddy bear on the pillows and a pink cardigan folded at the foot (no clothes on the floor)
        cyl(g, 1.85, 0.95, 0.22, 7.2, 1.6, '#c99a72', '#d8ad86'); cyl(g, 1.85, 0.95, 0.17, 8.8, 1.5, '#d2a47b', '#e0b892');
        pt(g, 1.72, 0.85, 10.5, '#c99a72'); pt(g, 1.98, 0.85, 10.5, '#c99a72'); pt(g, 1.85, 1.12, 9.6, '#3a2a20'); pt(g, 1.85, 1.12, 9.2, '#ff7eb0');
        floor(g, 1.2, 3.05, 2.1, 3.5, '#ff9ec7', 7.2); floor(g, 1.25, 3.1, 2.05, 3.2, '#ffc2da', 7.25);
        return;
      }
      // clothes: blue tee + a sock on the duvet, jeans hanging off the side, a hoodie on the floor
      floor(g, 1.45, 2.55, 2.15, 2.95, '#3d6fb6', 7.2); floor(g, 1.3, 2.6, 1.5, 2.8, '#3d6fb6', 7.2); floor(g, 2.1, 2.6, 2.3, 2.8, '#3d6fb6', 7.2);
      floor(g, 1.7, 2.65, 1.9, 2.75, '#f4f4f4', 7.25);
      floor(g, 0.55, 2.75, 0.9, 2.88, '#ffffff', 7.2);
      faceX(g, 2.42, 2.1, 2.6, 1.0, 6.4, '#40618f'); faceX(g, 2.42, 2.65, 3.0, 2.2, 6.4, '#3a5884');
      floor(g, 2.55, 3.15, 3.25, 3.75, '#7d8f62'); floor(g, 2.7, 3.3, 3.1, 3.6, '#6a7c52'); floor(g, 3.2, 3.3, 3.45, 3.5, '#7d8f62');
    } },
    { id: 'nightstand', fp: [2.45, 0.05, 3.3, 0.9], draw(g, ph) {
      box(g, 2.5, 0.1, 0, 0.75, 0.75, 8, C.woodL); faceY(g, 0.85, 2.58, 3.17, 4.2, 4.8, C.woodD); pt(g, 2.88, 0.85, 5.5, '#e2c48a');
      box(g, 2.6, 0.2, 8, 0.3, 0.25, 1.2, C.teal); box(g, 2.6, 0.2, 9.2, 0.3, 0.25, 0.8, C.mustard, { flat: true }); // books
      cyl(g, 3.0, 0.45, 0.12, 8, 4, '#e8d9bd'); // lamp
      cyl(g, 3.0, 0.45, 0.3, 12, 3.5, ph === 'day' ? C.rattan : '#f2c46d', ph === 'day' ? '#e2b97c' : '#ffe1a0');
    } },
    { id: 'desk', fp: [3.55, 0.05, 7.05, 1.35], draw(g) {
      for (const x of [3.65, 6.8]) for (const y of [0.15, 1.1]) box(g, x, y, 0, 0.15, 0.15, 10, C.walnut);
      box(g, 6.25, 0.25, 0, 0.5, 0.85, 8.5, '#2a2c33'); faceY(g, 1.1, 6.32, 6.68, 6.5, 7.2, '#a06cd5'); faceY(g, 1.1, 6.32, 6.68, 3, 3.4, '#4cc9f0'); // PC tower
      box(g, 3.6, 0.1, 10, 3.4, 1.2, 1.5, C.walnut, { top: '#7d5233' });
      box(g, 5.25, 0.35, 11.5, 0.3, 0.25, 2.5, '#2b2b30'); box(g, 4.95, 0.3, 11.5, 0.9, 0.45, 0.4, '#2b2b30', { flat: true });
      box(g, 4.5, 0.25, 13.5, 1.8, 0.2, 10, '#1d1e23'); faceY(g, 0.45, 4.62, 6.18, 14.5, 22.6, '#16213a');
      for (const x of [3.8, 6.45]) { // speakers
        box(g, x, 0.25, 11.5, 0.5, 0.5, 6, '#3a2f2a', { top: '#4a3c35' });
        faceY(g, 0.75, x + 0.1, x + 0.4, 12.3, 15, '#1c1c1c'); faceY(g, 0.75, x + 0.18, x + 0.32, 13.2, 14.2, '#4a4a4a'); faceY(g, 0.75, x + 0.2, x + 0.3, 15.8, 16.7, '#5a5a5a');
      }
      box(g, 4.75, 0.78, 11.5, 1.25, 0.3, 0.35, '#d9dce1', { flat: true }); for (let x = 4.85; x < 5.95; x += 0.18) pt(g, x, 0.92, 11.9, '#aeb3bb');
      box(g, 6.15, 0.85, 11.5, 0.15, 0.22, 0.3, '#d9dce1', { flat: true });
      cyl(g, 4.35, 0.95, 0.1, 11.5, 1.4, C.cream); // mug
      // pennants: Barça + Al Ahly, and a little shelf with a trailing plant
      if (GIRL_ROOM) { // Noga: two little framed paintings of hers instead (a pink flower, a sunset over the sea)
        faceY(g, 0, 4.45, 5.3, 30, 40, '#c9a27a'); faceY(g, 0, 4.53, 5.22, 31, 39, '#fbf3e6');
        faceY(g, 0, 4.85, 4.9, 31.5, 35, '#5f9e5a'); faceY(g, 0, 4.72, 5.03, 35, 37.6, '#f28aa8'); faceY(g, 0, 4.84, 4.92, 35.8, 36.8, '#ffd23f');
        faceY(g, 0, 5.5, 6.3, 31, 39, '#c9a27a'); faceY(g, 0, 5.57, 6.23, 32, 38, '#ffb48a'); faceY(g, 0, 5.57, 6.23, 32, 34.4, '#5aa4c8');
        faceY(g, 0, 5.8, 6.0, 34.4, 35.6, '#ffe066');
      } else {
      faceY(g, 0, 4.5, 4.75, 30, 40, '#004d98'); faceY(g, 0, 4.75, 5.0, 30, 40, '#a50044'); faceY(g, 0, 5.0, 5.25, 30, 40, '#004d98'); faceY(g, 0, 4.5, 5.25, 39, 41, '#edbb00');
      faceY(g, 0, 5.5, 6.25, 30, 40, '#c8102e'); faceY(g, 0, 5.72, 6.03, 33, 37, '#ffffff');
      }
    } },
    { id: 'chair', fp: [4.8, 1.45, 5.9, 2.6], occ: true, draw(g) {
      for (let k = 0; k < 5; k++) { const an = (k / 5) * 6.283 + 0.3, ex = 5.33 + Math.cos(an) * 0.45, ey = 1.98 + Math.sin(an) * 0.45; line(g, P(5.33, 1.98, 0.8), P(ex, ey, 0.6), '#1f1f1f'); line(g, P(5.33, 1.98, 0.6), P(ex, ey, 0.4), '#2c2c2c'); pt(g, ex, ey, 0, '#111111'); }
      box(g, 5.25, 1.9, 0.5, 0.15, 0.15, 4.5, '#2a2a2a');
      box(g, 4.85, 1.5, 5, 1.0, 0.95, 1.5, GR('#4b505b', '#ffd0e2'));
      PIECES.chairBack(g);
    } },
    { id: 'bookcase', fp: [7.25, 0.05, 9.35, 0.85], draw(g) {
      box(g, 7.3, 0.1, 0, 2.0, 0.7, 12, C.woodL);
      faceY(g, 0.8, 7.4, 9.2, 1, 5.3, '#6b4a2f'); faceY(g, 0.8, 7.4, 9.2, 6.3, 10.8, '#6b4a2f');
      const books = [C.teal, C.mustard, C.terra, C.sage, C.plum, '#e9e1cf', C.rust, '#3d6fb6'];
      for (let k = 0; k < 7; k++) faceY(g, 0.8, 7.45 + k * 0.17, 7.58 + k * 0.17, 6.3, 9.4 + (k * 5 % 3) * 0.5, books[k]);
      line(g, P(8.7, 0.8, 6.3), P(9.1, 0.8, 9.3), C.walnut);
      for (const x of [7.5, 8.35]) { faceY(g, 0.8, x, x + 0.7, 1.2, 4.6, C.rattan); for (let z = 1.8; z < 4.5; z += 1.1) faceY(g, 0.8, x, x + 0.7, z, z + 0.4, C.rattanD); } // baskets
      cyl(g, 7.65, 0.42, 0.17, 12, 1.8, C.terra, '#4a3324'); for (const d of [-1, 0, 1]) { const [a, b] = P(7.65, 0.42, 13.8); line(g, [a + d, b], [a + d, b - 3 + Math.abs(d)], '#5f9a4c'); }
      cyl(g, 8.75, 0.4, 0.1, 12, 1.4, '#efe7da'); pt(g, 8.75, 0.4, 14.4, '#ffcf6b');
    } },
    { id: 'kitchen', fp: [10.35, 0.05, 14.55, 1.45], draw(g) {
      for (let x = 10.4; x < 14.5; x += 0.34) for (let z = 11.5; z < 24; z += 1.6) faceY(g, 0.0, x + 0.02, x + 0.32, z + 0.15, z + 1.45, ((x * 3 + z) | 0) % 3 ? GR('#cfe3df', '#fde4ee') : GR('#a8cbc6', '#f6b9cf')); // zellige
      PIECES.kitchenFront(g);
    } },
    { id: 'fridge', fp: [14.55, 0.05, 15.95, 1.55], draw(g) {
      box(g, 14.6, 0.1, 0, 1.3, 1.4, 33, '#efe3c8', { right: '#cdbf9f', left: '#e3d6b8' });
      faceY(g, 1.5, 14.65, 15.85, 21.6, 22.2, '#cdbf9f');
      box(g, 14.75, 1.5, 23.5, 0.1, 0.1, 6, '#c9c9c9', { flat: true }); box(g, 14.75, 1.5, 12, 0.1, 0.1, 7, '#c9c9c9', { flat: true });
      faceY(g, 1.5, 15.2, 15.4, 26, 27.4, '#ffb703'); faceY(g, 1.5, 15.5, 15.7, 24.5, 26, '#90e0ef'); faceY(g, 1.5, 15.15, 15.6, 16, 19, '#ffffff'); // magnets + a note
      cyl(g, 15.25, 0.75, 0.2, 33, 3, C.terra, '#3a2a20'); for (let j = 0; j < 6; j++) pt(g, 15.0 + j * 0.1, 0.95, 36 - (j % 3), C.leafL); // plant on top
    } },
    { id: 'peacock', fp: [0.1, 3.85, 1.5, 4.95], draw(g) { // rattan peacock chair facing the room
      box(g, 0.45, 4.1, 0, 0.6, 0.6, 2.5, C.rattanD);
      const fan = []; for (let i = 0; i <= 12; i++) { const a = Math.PI * (i / 12); fan.push(P(0.25, 4.4 - Math.cos(a) * 0.62, 6 + Math.sin(a) * 15)); }
      poly(g, [P(0.25, 3.78, 4), ...fan, P(0.25, 5.02, 4)], C.rattan);
      for (let i = 1; i < 12; i += 2) { const a = Math.PI * (i / 12); line(g, P(0.25, 4.4, 6), P(0.25, 4.4 - Math.cos(a) * 0.55, 6 + Math.sin(a) * 13.5), C.rattanD); }
      box(g, 0.3, 3.95, 2.5, 1.15, 0.95, 2, C.rattan); box(g, 0.35, 4.0, 4.5, 1.05, 0.85, 0.8, C.terra, { edge: '#e08a5f' });
      box(g, 0.3, 3.88, 4.5, 0.25, 1.05, 3.4, '#f0ddb7');
    } },
    { id: 'pampas', fp: [0.2, 4.97, 0.75, 5.4], draw(g) {
      cyl(g, 0.48, 5.18, 0.18, 0, 4, C.cream, '#4a3324');
      const b = P(0.48, 5.18, 4);
      [[-4, -13], [-1, -16], [2, -14], [5, -11], [0, -10]].forEach(([dx, dy]) => { line(g, b, [b[0] + dx, b[1] + dy + 3], '#b9a27c'); for (let j = 0; j < 4; j++) { dot(g, b[0] + dx + (j % 2), b[1] + dy + j, '#f2e3c4'); dot(g, b[0] + dx - 1 + (j % 2), b[1] + dy + j + 1, '#e6d2ab'); } });
    } },
    { id: 'tv', fp: [0.05, 5.4, 1.1, 7.65], draw(g) {
      box(g, 0.1, 5.45, 0, 0.95, 2.15, 6, C.walnut);
      for (const [y1, y2] of [[5.55, 6.45], [6.6, 7.5]]) { faceX(g, 1.05, y1, y2, 0.8, 5.2, C.rattan); for (let y = y1 + 0.1; y < y2; y += 0.18) line(g, P(1.05, y, 0.8), P(1.05, y, 5.2), C.rattanD); }
      box(g, 0.45, 6.4, 6, 0.2, 0.45, 1.5, '#222222');
      box(g, 0.32, 5.7, 7.5, 0.22, 1.75, 11, '#1b1c20'); faceX(g, 0.55, 5.82, 7.33, 8.5, 17.6, '#1c2532');
      box(g, 0.55, 7.25, 6, 0.35, 0.3, 0.5, '#f1f1f1', { flat: true }); // console
      cyl(g, 0.65, 5.68, 0.13, 6, 1.6, C.cream, '#3a2a20'); for (let j = 0; j < 3; j++) pt(g, 0.6 + j * 0.08, 5.68, 8.5 + j, C.leafL);
      // wall art above: sun print + arch
      faceX(g, 0, 5.6, 6.5, 25, 35, '#6b4428'); faceX(g, 0, 5.68, 6.42, 25.8, 34.2, '#f3e7d1');
      
      for (let r = 0; r < 3; r++) faceX(g, 0, 5.92 + r * 0.04, 6.18 - r * 0.04, 28 + r, 31.5 - r, r ? '#e07a46' : '#c8643c');
      faceX(g, 0, 6.7, 7.45, 23, 33, '#6b4428'); faceX(g, 0, 6.76, 7.39, 23.7, 32.3, '#efe4cf');
      faceX(g, 0, 6.88, 7.27, 24.3, 29, C.sage); faceX(g, 0, 6.95, 7.2, 29, 30.5, C.sage);
    } },
    { id: 'lamp', fp: [6.6, 4.4, 7.0, 4.8], occ: true, draw(g, ph) { // rattan floor lamp by the sofa
      disc(g, 6.8, 4.6, 0.2, 0, '#3a2a20'); box(g, 6.77, 4.57, 0, 0.06, 0.06, 15, '#3a2a20');
      cyl(g, 6.8, 4.6, 0.42, 15, 4.5, ph === 'day' ? C.rattan : '#f2c46d', ph === 'day' ? '#e2b97c' : '#ffe1a0');
      for (let z = 16; z < 19.5; z += 1.5) line(g, P(6.48, 4.9, z), P(7.12, 4.58, z), C.rattanD);
    } },
    { id: 'rugtable', fp: [2.55, 5.55, 3.85, 6.85], occ: true, draw(g) { // round coffee table
      box(g, 3.12, 6.12, 0, 0.16, 0.16, 3, C.walnut);
      cyl(g, 3.2, 6.2, 0.62, 3, 0.9, C.woodL, '#dcb184');
      box(g, 2.85, 5.95, 3.9, 0.5, 0.35, 0.4, C.teal, { flat: true }); box(g, 2.88, 5.97, 4.3, 0.42, 0.3, 0.35, C.cream, { flat: true }); // books
      cyl(g, 3.5, 6.45, 0.1, 3.9, 1.1, '#f4f1ea'); cyl(g, 3.25, 6.55, 0.12, 3.9, 0.8, '#e0b354', '#fff1c4'); // mug + candle
    } },
    { id: 'pouf', fp: [2.95, 7.3, 3.65, 8.0], occ: true, draw(g) {
      cyl(g, 3.3, 7.65, 0.32, 0, 3, C.mustard, '#e6b452');
      for (let z = 0.8; z < 3; z += 0.9) { const [a, b] = P(3.05, 7.95, z), [c2, d2] = P(3.6, 7.7, z); line(g, [a, b], [c2, d2], '#b8862a'); }
    } },
    { id: 'sofa', fp: [4.95, 4.95, 6.4, 7.7], occ: true, draw(g) { // sage sofa facing the TV
      box(g, 5.0, 5.0, 0, 1.3, 2.6, 3, C.sageD, { top: C.sage });
      box(g, 5.05, 5.35, 3, 0.9, 0.95, 1.4, '#9db589'); box(g, 5.05, 6.35, 3, 0.9, 0.95, 1.4, '#9db589');
      box(g, 5.0, 4.95, 3, 1.35, 0.35, 4.5, C.sageD, { top: C.sage }); // far arm
      box(g, 5.65, 5.4, 4.4, 0.3, 0.75, 3.2, C.terra, { edge: '#e08a5f' }); box(g, 5.65, 6.6, 4.4, 0.3, 0.7, 3.0, C.mustard); // cushions
      pt(g, 5.65, 5.75, 6.2, '#f0c9a8'); pt(g, 5.65, 6.95, 6, '#f6e2b0');
      PIECES.sofaBack(g);
      faceX(g, 6.35, 5.3, 6.4, 0.5, 8, '#c8b48a'); for (let z = 1; z < 8; z += 1.2) line(g, P(6.35, 5.3, z), P(6.35, 6.4, z), '#b39d70'); // knit throw over the back
    } },
    { id: 'dining', fp: [10.1, 3.95, 12.75, 5.3], occ: true, draw(g) {
      for (const x of [10.4, 12.45]) { box(g, x - 0.05, 4.55, 0, 0.1, 0.1, 4.5, C.rattanD); cyl(g, x, 4.6, 0.28, 4.5, 1, C.rattan, '#e6c08a'); }
      box(g, 11.35, 4.55, 0, 0.18, 0.18, 7, C.walnut); disc(g, 11.44, 4.64, 0.35, 0, C.walnut);
      cyl(g, 11.44, 4.64, 0.68, 7, 0.8, C.woodL, '#dcb184');
      cyl(g, 11.44, 4.64, 0.28, 7.8, 0.8, '#e9e1cf', '#fff6e6'); // fruit bowl
      for (const [dx, dy, c] of [[-0.1, -0.05, '#e63946'], [0.1, 0.05, '#ffb703'], [0.05, -0.12, '#7cb518']]) pt(g, 11.44 + dx, 4.64 + dy, 9, c);
    } },
    { id: 'dogbed', fp: [6.7, 8.1, 9.05, 9.15], draw(g) {
      cyl(g, 7.32, 8.62, 0.6, 0, 1.6, C.rust, '#c8643c'); disc(g, 7.32, 8.62, 0.42, 1.6, '#f0d9b5');
      for (let i = 0; i < 6; i++) pt(g, 7.32 + Math.cos(i) * 0.25, 8.62 + Math.sin(i) * 0.25, 1.7, '#e3c79c');
      // food + water next to the bed: dog bowls with kibble, or for the ducks a grain dish and a wide water basin
      floor(g, 8.05, 8.3, 9.0, 9.05, GR('#e8d9bd', '#fde4ee')); // little mat
      if (DUCKS) {
        cyl(g, 8.32, 8.55, 0.22, 0, 0.7, '#d9b38c', '#c99a6a'); for (let i = 0; i < 7; i++) pt(g, 8.32 + Math.cos(i * 0.9) * 0.12, 8.55 + Math.sin(i * 0.9) * 0.12, 0.75, i % 2 ? '#f2d16b' : '#e0b84a'); // grain
        cyl(g, 8.68, 8.78, 0.3, 0, 0.5, '#cfd8dc', '#7ec8e3'); pt(g, 8.6, 8.72, 0.55, '#d8f1ff'); pt(g, 8.75, 8.85, 0.55, '#d8f1ff'); // water basin
      } else {
        cyl(g, 8.32, 8.55, 0.2, 0, 0.8, '#d1495b', '#8a5a32'); for (let i = 0; i < 6; i++) pt(g, 8.32 + Math.cos(i) * 0.1, 8.55 + Math.sin(i) * 0.1, 0.85, '#b5713c'); // kibble
        cyl(g, 8.68, 8.8, 0.2, 0, 0.8, '#3d6fb6', '#7ec8e3'); pt(g, 8.64, 8.76, 0.85, '#d8f1ff'); // water
      }
    } },
    { id: 'bathA', fp: [0, 7.95, 4.4, 8.2], draw(g) { // low partition between living room and bathroom
      box(g, 0, 7.95, 0, 4.35, 0.25, 7, '#efe6d6', { top: C.cap });
    } },
    { id: 'tub', fp: [0.1, 8.25, 2.85, 9.85], draw(g) { // clawfoot tub
      box(g, 0.2, 8.35, 1.5, 2.55, 1.4, 5.7, '#f4f6f6', { flat: true });
      floor(g, 0.4, 8.5, 2.55, 9.55, '#a9d8ea', 6.6);
      PIECES.tubFront(g);
      box(g, 0.2, 8.4, 7.8, 0.15, 0.15, 3, '#b87333'); box(g, 0.2, 8.4, 10.8, 0.15, 0.6, 0.3, '#b87333'); // tap
    } },
    { id: 'toilet', fp: [0.1, 10.2, 1.0, 11.05], draw(g) {
      box(g, 0.12, 10.25, 5, 0.32, 0.75, 6, '#fafafa');
      box(g, 0.4, 10.33, 0, 0.55, 0.6, 5, '#ffffff'); disc(g, 0.67, 10.63, 0.24, 5.05, '#e9ecef');
      faceX(g, 0, 10.0, 10.2, 12, 20, C.rattan); // toilet-paper basket-ish
    } },
    { id: 'bsink', fp: [0.1, 11.15, 0.85, 11.95], draw(g) { // sink + round rattan mirror + towel
      box(g, 0.3, 11.45, 0, 0.18, 0.18, 8, '#efefef'); box(g, 0.12, 11.2, 8, 0.65, 0.7, 2.2, '#ffffff');
      disc(g, 0.47, 11.55, 0.2, 10.25, '#cfe8f0'); box(g, 0.15, 11.5, 10.2, 0.1, 0.1, 1.8, '#b87333');
      const ring = []; for (let i = 0; i < 16; i++) { const a = (i / 16) * 6.283; ring.push(P(0, 11.55 + Math.cos(a) * 0.55, 20 + Math.sin(a) * 4.5)); } poly(g, ring, C.rattan);
      const m = []; for (let i = 0; i < 16; i++) { const a = (i / 16) * 6.283; m.push(P(0, 11.55 + Math.cos(a) * 0.42, 20 + Math.sin(a) * 3.4)); } poly(g, m, '#bfd9e2');
      line(g, P(0, 11.4, 21.5), P(0, 11.6, 19.5), '#eef7fa');
    } },
    { id: 'bathDeco', fp: [3.55, 8.25, 4.15, 8.85], draw(g) { // plant + laundry basket with clothes
      cyl(g, 3.85, 8.55, 0.25, 0, 3.5, C.cream, '#3a2a20');
      const b = P(3.85, 8.55, 3.5); [[-3, -8], [0, -11], [3, -9], [-1, -6], [2, -5]].forEach(([dx, dy], k) => { line(g, b, [b[0] + dx, b[1] + dy], C.leafD); leafBlob(g, b[0] + dx, b[1] + dy, k % 2 ? C.leaf : C.leafL, C.leafD); });
      cyl(g, 3.15, 8.6, 0.3, 0, 3.5, C.rattan, '#5b6f8f'); pt(g, 3.0, 8.6, 3.8, '#e8e1d0'); pt(g, 3.2, 8.75, 3.9, C.terra);
    } },
    { id: 'bathB', fp: [4.35, 7.95, 4.6, 9.9], occ: true, draw(g) { box(g, 4.35, 7.95, 0, 0.25, 1.95, 7, '#efe6d6', { top: C.cap }); } },
    { id: 'bathC', fp: [4.35, 11.1, 4.6, 12], occ: true, draw(g) { box(g, 4.35, 11.1, 0, 0.25, 0.9, 7, '#efe6d6', { top: C.cap }); } },
    { id: 'coat', fp: [15.0, 9.3, 15.9, 11.0], occ: true, draw(g) { // shoe bench by the door: a basket, a cap and a jacket thrown on it
      for (const [x, y] of [[15.1, 9.4], [15.7, 9.4], [15.1, 10.8], [15.7, 10.8]]) box(g, x, y, 0, 0.12, 0.12, 3.5, C.walnut);
      box(g, 15.05, 9.35, 3.5, 0.8, 1.6, 0.9, C.woodL);
      box(g, 15.15, 9.5, 0.3, 0.6, 1.3, 0.3, C.walnut, { flat: true });
      box(g, 15.15, 9.6, 0.6, 0.3, 0.5, 0.7, '#3b2a20'); box(g, 15.15, 10.3, 0.6, 0.3, 0.5, 0.7, '#5b3b2a'); // shoes underneath
      cyl(g, 15.45, 9.75, 0.3, 4.4, 2.2, C.rattan, '#7a5a3a'); for (let z = 5; z < 6.6; z += 0.8) line(g, P(15.2, 10.0, z), P(15.7, 9.8, z), C.rattanD);
      floor(g, 15.1, 10.2, 15.8, 10.9, '#3a4a5e', 4.45); floor(g, 15.0, 10.35, 15.15, 10.75, '#3a4a5e', 4.4); faceX(g, 15.85, 10.3, 10.9, 1.5, 4.4, '#2f3d4f');
      cyl(g, 15.45, 9.75, 0.15, 6.6, 0.7, '#c8102e');
    } },
  ];
  // more of a home: a telescope by the window, an umbrella stand, a record player, the robot's dock
  FURN.push(
    { id: 'telescope', fp: [8.3, 1.75, 8.85, 2.3], occ: true, draw(g) {
      const top = P(8.57, 2.0, 11);
      for (const [x, y] of [[8.3, 1.8], [8.85, 1.85], [8.55, 2.3]]) line(g, top, P(x, y, 0), C.walnut);
      for (let k = 0; k < 3; k++) line(g, [top[0] + 7, top[1] - 7 + k], [top[0] - 4, top[1] + k], ['#f4efe2', '#d9cfb8', '#a99c82'][k]); // the tube, pointing at the window
      g.fillStyle = '#d4a857'; g.fillRect(top[0] + 6, top[1] - 9, 3, 4); g.fillRect(top[0] - 6, top[1], 2, 3);
    } },
    { id: 'records', fp: [7.1, 4.85, 7.85, 6.0], occ: true, draw(g) { // record player on a low cabinet behind the sofa
      box(g, 7.1, 4.85, 1, 0.75, 1.15, 5.5, C.walnut, { top: C.wood }); for (const [x, y] of [[7.1, 5.85], [7.7, 5.85], [7.7, 4.9]]) box(g, x, y, 0, 0.12, 0.12, 1, '#3a2a20', { flat: true });
      const cols = [C.terra, C.teal, C.mustard, C.plum, C.sage, C.cream]; for (let k = 0; k < 9; k++) faceX(g, 7.86, 4.95 + k * 0.1, 5.02 + k * 0.1, 1.8, 5.4 - (k % 3) * 0.4, cols[k % 6]); // records
      box(g, 7.18, 4.95, 6.5, 0.6, 0.65, 0.9, C.rust); disc(g, 7.46, 5.27, 0.26, 7.45, '#17171b'); disc(g, 7.46, 5.27, 0.08, 7.5, C.mustard); line(g, P(7.72, 5.02, 7.8), P(7.55, 5.3, 7.8), '#d8d8d8');
      cyl(g, 7.45, 5.82, 0.12, 6.5, 1.8, C.cream, '#4a3324'); for (let j = 0; j < 4; j++) pt(g, 7.36 + j * 0.06, 5.82, 9 + (j % 2) * 1.4, j % 2 ? C.leafL : C.leaf);
    } },
    { id: 'umbrella', fp: [15.2, 11.3, 15.75, 11.85], occ: true, draw(g) {
      cyl(g, 15.45, 11.55, 0.22, 0, 5, C.teal, '#1c3133'); const [x, y] = P(15.45, 11.55, 5);
      line(g, [x - 1, y], [x - 2, y - 7], GR('#c8102e', '#ff8fb8')); line(g, [x, y], [x - 1, y - 7], GR('#8f0b20', '#e06a96')); g.fillStyle = C.walnut; g.fillRect(x - 3, y - 10, 1, 3); g.fillRect(x - 3, y - 10, 3, 1);
      line(g, [x + 1, y], [x + 2, y - 5], C.mustard);
    } },
  );
  const DOCK = [15.55, 8.62], MAT = [10.3, 8.75, 12.6, 9.75];
  const SOLIDS = [...FURN.map((f) => f.fp), ...PLANTS.filter((p) => !p.hang).map((p) => p.fp)];

  // ---------------- lighting (the wallpaper and the live layer use exactly the same math) ----------------
  const LAMPS = [[3.0, 0.45, 14, 30], [6.8, 4.6, 17, 36], [5.4, 0.5, 18, 22], [12.3, 0.4, 25, 26], [4.5, 0.2, WH - 4, 46], [0.2, 4.0, WH - 4, 40]];
  function light(g, ph) {
    if (ph === 'day') return;
    g.save(); g.globalCompositeOperation = 'source-atop';
    g.fillStyle = ph === 'night' ? 'rgba(18,22,60,.45)' : 'rgba(120,60,40,.17)'; g.fillRect(0, 0, AW, AH);
    for (const [x, y, z, r] of LAMPS) {
      const [cx, cy] = P(x, y, z), gr = g.createRadialGradient(cx, cy, 1, cx, cy, r);
      gr.addColorStop(0, ph === 'night' ? 'rgba(255,196,120,.30)' : 'rgba(255,196,120,.14)'); gr.addColorStop(1, 'rgba(255,196,120,0)');
      g.fillStyle = gr; g.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
    g.restore();
  }

  function drawRoom(g, ph, { plants = true, wx = null, t = 0 } = {}) {
    // floor slab + planks
    box(g, 0, 0, -6, GX, GY, 6, '#9c6b40', { right: '#5e4129', left: '#74522f', flat: true });
    for (let j = 0; j < GY; j += 0.5) {
      floor(g, 0, j, GX, j + 0.5, (j * 2) % 2 ? '#b27b48' : '#bb8651');
      for (let i = ((j * 2) % 3) * 1.1; i < GX; i += 3.2) line(g, P(i, j), P(i, j + 0.5), '#94643b');
    }
    // fine detail (half-pixel): wood grain streaks + a few knots on every plank, a soft shadow where the floor meets the walls
    for (let j = 0; j < GY; j += 0.5) for (let i = 0; i < GX; i += 0.55) {
      const r = hash(i * 7.1 + j * 13.3);
      if (r < 0.35) continue;
      const y = j + 0.1 + hash(i + j * 3.7) * 0.3, len = 0.4 + r * 0.9;
      line(g, P(i, y), P(Math.min(GX, i + len), y), r > 0.8 ? 'rgba(120,78,42,.55)' : 'rgba(150,100,58,.45)');
      if (r > 0.93) { const [kx, ky] = P(i + len / 2, y); fdot(g, kx, ky, '#7d5230'); fdot(g, kx + 0.5, ky, '#8c5c36'); }
    }
    floor(g, 0, 0, GX, 0.18, 'rgba(40,22,10,.18)'); floor(g, 0, 0, 0.18, GY, 'rgba(40,22,10,.18)');
    floor(g, 0, 0, GX, 0.07, 'rgba(40,22,10,.18)'); floor(g, 0, 0, 0.07, GY, 'rgba(40,22,10,.18)');
    for (let i = 0; i < 10; i++) for (let j = 0; j < 4; j++) floor(g, 10.2 + i * 0.58, j * 0.6, Math.min(GX, 10.78 + i * 0.58), j * 0.6 + 0.6, (i + j) % 2 ? GR('#dcb894', '#fbe3ec') : GR('#c99470', '#f2bfd2')); // kitchen tiles
    for (let i = 0; i < 9; i++) for (let j = 0; j < 8; j++) floor(g, i * 0.5, 8.0 + j * 0.5, i * 0.5 + 0.5, 8.5 + j * 0.5, (i + j) % 2 ? GR('#e8efe9', '#f1e9f8') : GR('#cfdcd0', '#dccdee')); // bathroom tiles
    // walls with a low panelled band, a rail and a skirting board
    box(g, -0.6, -0.6, 0, 0.6, GY + 0.6, WH, C.wallL, { top: C.cap, left: shade(C.wallL, -0.12), right: C.wallL });
    box(g, 0, -0.6, 0, GX, 0.6, WH, C.wallR, { top: C.cap, left: C.wallR, right: shade(C.wallL, -0.12) });
    faceY(g, 0, 0, 10.35, 2, 14, C.lowR); faceX(g, 0, 0, 8.0, 2, 14, C.lowL);
    for (let x = 0.25; x < 10.35; x += 0.5) line(g, P(x, 0, 2), P(x, 0, 14), shade(C.lowR, -0.07));
    for (let y = 0.25; y < 8.0; y += 0.5) line(g, P(0, y, 2), P(0, y, 14), shade(C.lowL, -0.07));
    faceY(g, 0, 0, GX, 14, 15, GR('#c4a982', '#ffffff')); faceX(g, 0, 0, 8.0, 14, 15, GR('#b59a73', '#f6eef2'));
    faceY(g, 0, 0, GX, 0, 2, GR('#9a7452', '#e9a3bd')); faceX(g, 0, 0, GY, 0, 2, GR('#8d6a49', '#dc93af'));
    for (let y = 8.0; y < GY; y += 0.5) for (let z = 2; z < 30; z += 3.5) faceX(g, 0, y + 0.03, y + 0.47, z + 0.3, z + 3.2, ((y * 2 + z / 3.5) | 0) % 2 ? GR('#dbe7df', '#efe6f8') : GR('#c3d6ca', '#d9c8ee')); // bathroom tiles
    // plaster texture on the upper walls (fine speckle, a touch darker / lighter than the paint)
    for (let i = 0; i < 900; i++) {
      const a = hash(i * 1.31), b = hash(i * 2.77 + 5), c = hash(i * 0.73 + 9);
      const col = c > 0.5 ? 'rgba(90,60,30,.10)' : 'rgba(255,255,255,.16)';
      if (i % 3) { const [x, y] = P(a * GX, 0, 15.5 + b * (WH - 16)); fdot(g, x, y, col); }
      else { const [x, y] = P(0, a * 8.0, 15.5 + b * (WH - 16)); fdot(g, x, y, col); }
    }
    // plaster texture on the upper walls (fine speckle, a touch darker / lighter than the paint)
    for (let i = 0; i < 900; i++) {
      const a = hash(i * 1.31), b = hash(i * 2.77 + 5), c = hash(i * 0.73 + 9);
      const col = c > 0.5 ? 'rgba(90,60,30,.10)' : 'rgba(255,255,255,.16)';
      if (i % 3) { const [x, y] = P(a * GX, 0, 15.5 + b * (WH - 16)); fdot(g, x, y, col); }
      else { const [x, y] = P(0, a * 8.0, 15.5 + b * (WH - 16)); fdot(g, x, y, col); }
    }
    // windows, macramé over the bed, string lights, clock, weather board
    for (const w of WINS) win(g, w, ph, wx, t);
    line(g, P(0.35, 0.03, 41), P(1.95, 0.03, 41), C.walnut);
    for (let i = 0; i < 13; i++) {
      const x = 0.47 + i * 0.115, len = 11 + Math.abs(i - 6) * -0.9 + 6;
      line(g, P(x, 0.02, 41), P(x, 0.02, 41 - len), C.cream);
      for (let z = 39; z > 41 - len + 2; z -= 2.2) if ((i + Math.round(z / 2.2)) % 3 === 0) pt(g, x, 0.02, z, '#d4c19c');
      pt(g, x, 0.02, 41 - len - 1, '#e8dcc0');
    }
    for (let k = 0; k < 5; k++) pt(g, 1.16, 0.02, 37 - k * 2.5, C.terra);
    stringLights(g);
    if (XMAS()) { // a wreath with a red bow over the kitchen + three stockings on the wall over the desk
      for (let i = 0; i < 22; i++) { const a = (i / 22) * 6.283; const x = 12.4 + Math.cos(a) * 0.55, z = 36 + Math.sin(a) * 4.4;
        faceY(g, 0.02, x - 0.09, x + 0.09, z - 0.7, z + 0.7, i % 4 === 0 ? '#e63946' : i % 4 === 2 ? '#ffd23f' : i % 2 ? '#2f7d3a' : '#1f5e2b'); }
      faceY(g, 0.03, 12.25, 12.55, 30.6, 32.2, '#c8102e'); faceY(g, 0.03, 12.1, 12.25, 29.4, 31.2, '#a00c22'); faceY(g, 0.03, 12.55, 12.7, 29.4, 31.2, '#a00c22');
      [['#c8102e', 5.2], ['#2f7d3a', 5.8], ['#c8102e', 6.4]].forEach(([c, x]) => {
        faceY(g, 0.02, x, x + 0.28, 25, 30, c); faceY(g, 0.02, x - 0.1, x + 0.28, 23.5, 25.2, c); // leg + foot
        faceY(g, 0.025, x, x + 0.28, 29, 30.6, '#f6f6f6'); // fur cuff
      });
    }
    if (GIRL_ROOM) { // a pink neon heart on the wall above the bookcase
      const HEART = ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'];
      const glow = ph === 'day' ? '#ff8fb8' : '#ff5fa2';
      HEART.forEach((row, r) => [...row].forEach((ch, c) => {
        if (ch === 'X') faceY(g, 0.02, 9.35 + c * 0.13, 9.48 + c * 0.13, 34 - r * 1.45, 35.45 - r * 1.45, (r + c) % 3 ? glow : '#ffc2da');
      }));
    }
    { const [cx, cy] = P(0, 3.95, 34); const ring = []; for (let i = 0; i < 16; i++) { const a = (i / 16) * 6.283; ring.push(P(0, 3.95 + Math.cos(a) * 0.5, 34 + Math.sin(a) * 4)); } poly(g, ring, C.walnut);
      const f = []; for (let i = 0; i < 16; i++) { const a = (i / 16) * 6.283; f.push(P(0, 3.95 + Math.cos(a) * 0.38, 34 + Math.sin(a) * 3)); } poly(g, f, '#f7f1e3'); dot(g, cx, cy, '#333'); }
    box(g, SIGN.x0, 0, SIGN.z0, SIGN.x1 - SIGN.x0, SIGN.y, SIGN.z1 - SIGN.z0, C.walnut, { flat: true }); faceY(g, SIGN.y, SIGN.x0 + 0.13, SIGN.x1 - 0.13, SIGN.z0 + 1, SIGN.z1 - 1, '#1b2622');
    // rugs + door mat
    floor(g, 2.2, 4.4, 6.85, 8.2, GR('#a8553a', '#e98fb0')); floor(g, 2.38, 4.58, 6.67, 8.02, GR('#ead8b5', '#fde6ef'));
    for (let x = 2.8; x < 6.5; x += 0.85) { const cy = 6.3; poly(g, [P(x, cy - 0.9), P(x + 0.42, cy), P(x, cy + 0.9), P(x - 0.42, cy)], C.terra); poly(g, [P(x, cy - 0.5), P(x + 0.22, cy), P(x, cy + 0.5), P(x - 0.22, cy)], C.mustard); }
    for (let x = 2.5; x < 6.6; x += 0.3) { pt(g, x, 4.75, 0, C.teal); pt(g, x + 0.15, 7.85, 0, C.teal); }
    for (let x = 2.3; x < 6.8; x += 0.15) line(g, P(x, 8.2), P(x, 8.32), C.cream);
    for (let y = 4.5; y < 8.2; y += 0.15) line(g, P(6.85, y), P(6.97, y), C.cream);
    for (let x = 2.42; x < 6.65; x += 0.12) for (let y = 4.62; y < 8.0; y += 0.24) { // woven texture on the rug
      const [a, b] = P(x, y + ((x * 8.33) % 2 < 1 ? 0 : 0.12)); fdot(g, a, b, 'rgba(80,40,20,.13)');
    }
    for (let x = 2.42; x < 6.65; x += 0.12) for (let y = 4.62; y < 8.0; y += 0.24) { // woven texture on the rug
      const [a, b] = P(x, y + ((x * 8.33) % 2 < 1 ? 0 : 0.12)); fdot(g, a, b, 'rgba(80,40,20,.13)');
    }
    floor(g, 12.9, 10.85, 14.9, 11.75, '#8a6a46'); floor(g, 13.05, 10.97, 14.75, 11.63, '#a7845a');
    for (let x = 13.2; x < 14.7; x += 0.3) line(g, P(x, 11.0), P(x, 11.6), '#8a6a46');
    floor(g, 1.55, 9.95, 2.75, 10.55, '#9cc5b8'); // bath mat
    { // exercise corner: a mat, dumbbells, a water bottle
      const [x0, y0, x1, y1] = MAT, c = GR('#3f7f8c', '#b79ae0'); floor(g, x0, y0, x1, y1, shade(c, -0.12), 0.2); floor(g, x0 + 0.08, y0 + 0.08, x1 - 0.08, y1 - 0.08, c, 0.4);
      for (let x = x0 + 0.3; x < x1 - 0.1; x += 0.3) line(g, P(x, y0 + 0.1, 0.4), P(x, y1 - 0.1, 0.4), shade(c, 0.1));
      for (const y of [8.85, 9.3]) { box(g, 12.95, y, 0.4, 0.5, 0.1, 0.5, '#b9bec4', { flat: true }); for (const x of [12.85, 13.35]) box(g, x, y - 0.08, 0, 0.16, 0.26, 1.6, GR('#33363f', '#ff8fb8')); }
      cyl(g, 10.05, 9.55, 0.1, 0, 2.6, '#7ec8e3', '#e8f6fb');
    }
    floor(g, 10.6, 1.65, 13.9, 2.45, GR('#b5653f', '#e98fb0')); floor(g, 10.7, 1.75, 13.8, 2.35, GR('#ead8b5', '#fde6ef')); for (let x = 11; x < 13.7; x += 0.5) floor(g, x, 1.95, x + 0.22, 2.17, C.teal); // kitchen runner
    { // a photo of the two of them over the fridge, the pyramids over the kitchen shelves
      const pic = (x0, x1, z0, z1, c) => { faceY(g, 0.02, x0, x1, z0, z1, C.walnut); faceY(g, 0.03, x0 + 0.08, x1 - 0.08, z0 + 0.8, z1 - 0.8, c); };
      pic(14.75, 15.65, 37.5, 45.5, '#fbeedd');
      for (const [x, body, hair, c] of [[14.93, '#2f7d3a', '#2a1c14', '#c98f68'], [15.24, '#e98fb0', '#4a2a1c', '#e0b090']]) { faceY(g, 0.04, x, x + 0.22, 38.4, 40.8, body); faceY(g, 0.04, x + 0.02, x + 0.2, 40.8, 42.4, c); faceY(g, 0.04, x, x + 0.22, 42.2, 43, hair); }
      faceY(g, 0.04, 15.13, 15.25, 43.4, 44.3, '#e63946');
      pic(13.25, 14.4, 38, 44.5, '#bfe0ee'); faceY(g, 0.04, 13.33, 14.32, 38.8, 40.2, '#e9cf8e');
      poly(g, [P(13.42, 0.04, 40.2), P(13.68, 0.04, 42.9), P(13.94, 0.04, 40.2)], '#d2a457'); poly(g, [P(13.85, 0.04, 40.2), P(14.02, 0.04, 41.8), P(14.2, 0.04, 40.2)], '#b9883f'); faceY(g, 0.04, 14.08, 14.22, 42.2, 43, '#fff3b0');
    }
    box(g, 12.4, 11.25, 0, 0.42, 0.2, 0.9, '#f4f4f4'); box(g, 12.4, 11.5, 0, 0.42, 0.2, 0.9, '#f4f4f4'); // sneakers
    floor(g, 12.42, 11.27, 12.8, 11.4, GR('#e63946', '#ff8fb8'), 0.95); floor(g, 12.42, 11.52, 12.8, 11.65, GR('#e63946', '#ff8fb8'), 0.95);
    // furniture + plants, back to front
    const order = ['bed', 'nightstand', 'desk', 'bookcase', 'snake', 'kitchen', 'fridge', 'peacock', 'pampas', 'tv', 'chair', 'lamp', 'rugtable', 'pouf', 'sofa', 'dining', 'monstera', 'dogbed', 'bathA', 'tub', 'toilet', 'bsink', 'bathDeco', 'bathB', 'bathC', 'palm', 'coat', 'telescope', 'records', 'umbrella'];
    for (const id of order) {
      const f = FURN.find((q) => q.id === id); if (f) { f.draw(g, ph); continue; }
      const p = PLANTS.find((q) => q.id === id); if (p && plants) p.draw(g, 0);
    }
    if (plants) PLANTS.find((p) => p.id === 'pothos').draw(g, 0);
    // night: dim + warm lamps; day: sunlight on the floor
    light(g, ph);
    if (ph === 'day') {
      g.save(); g.globalCompositeOperation = 'source-atop';
      poly(g, [P(7.35, 0.3), P(9.25, 0.3), P(11.0, 3.8), P(9.1, 3.8)], 'rgba(255,244,214,.12)');
      poly(g, [P(0.3, 1.1), P(0.3, 3.0), P(3.6, 4.6), P(3.6, 2.7)], 'rgba(255,244,214,.12)');
      g.restore();
    }
  }

  // ---------------- pixel sprites (built once per look, with an automatic dark outline) ----------------
  const OUTLINE = '#2a1d16';
  function build(w, h, paint) {
    const m = new Array(w * h).fill(null);
    paint((x, y, c) => { x |= 0; y |= 0; if (c && x >= 0 && y >= 0 && x < w && y < h) m[y * w + x] = c; });
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const g = cv.getContext('2d');
    g.fillStyle = OUTLINE;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (m[y * w + x]) continue;
      if ((x > 0 && m[y * w + x - 1]) || (x < w - 1 && m[y * w + x + 1]) || (y > 0 && m[(y - 1) * w + x]) || (y < h - 1 && m[(y + 1) * w + x])) g.fillRect(x, y, 1, 1);
    }
    for (let i = 0; i < m.length; i++) if (m[i]) { g.fillStyle = m[i]; g.fillRect(i % w, (i / w) | 0, 1, 1); }
    return cv;
  }
  const paintRows = (set, rows, pal, ox = 0, oy = 0) => rows.forEach((r, y) => [...r].forEach((ch, x) => { if (ch !== '.' && pal[ch]) set(ox + x, oy + y, pal[ch]); }));

  // Bob, seen 3/4 from the front (facing down-left) and from the back (facing up-left); mirrored for the other two
  // Bob: short cropped hair with a high hairline, ears showing, thin glasses, mustache over a
  // big smile, light stubble on the jaw (same look as the main sprite in sprite.js)
  const HEAD_F = [
    '...hHHHh....', '..HHHHHHHH..', '.HHHHHHHHHH.', '.HhSSSSShHH.', '.SSSSSSSSSH.', '.ShhSShhSSe.',
    '.GELGGELGSe.', '.SSSSSSSSse.', '.SSSSssSSS..', '.bSMMMMSSb..', '.bmWWWWmb...', '..bbbbbb....',
  ];
  const HEAD_B = [
    '...hHHHh....', '..HHHHHHHH..', '.HHHHHHHHHH.', '.HHHHHHhHHH.', '.HHHHHHHHHH.', 'eHHHHHHHHHHe',
    'eHHHHHHHHHHe', '.HHHHHHHHHH.', '.sHHHHHHHHs.', '..sSSSSSSs..', '...SSSSSS...', '...sSSSSs...',
  ];
  const TORSO_F = ['...tWWWTT...', '.TTTTWWTTTT.', 'TtTTTWWTTTtT', 'TtTTTWwTTTtT', 'TtTTTTTTTTtT', 'StTTTTTTTTtS', '..PPPPPPPP..'];
  const TORSO_B = ['...TTTTTT...', '.TTTTTTTTTT.', 'TtTTTTTTTTtT', 'TtTTTtTTTTtT', 'TtTTTtTTTTtT', 'StTTTTTTTTtS', '..PPPPPPPP..'];
  const LEGS_F = {
    stand: ['..PPPppPPP..', '..PPP..PPP..', '..PPP..PPP..', '..PpP..PpP..', '.OOO..OOO...'],
    walkA: ['..PPPPpPPP..', '.PPPP..PPP..', '.PPP....PPP.', 'PPP.....PPP.', 'OOO.....OOO.'],
    walkB: ['..PPPPPPPP..', '...PPPPPP...', '...PPPPPP...', '...PPpPPP...', '..OOOOOO....'],
    sit: ['PPPPPPPPPP..', 'PP.PP.......', 'OO.OO.......'],
  };
  const LEGS_B = {
    stand: ['..PPPPPPPP..', '..PPP..PPP..', '..PPP..PPP..', '..PpP..PpP..', '..OOO..OOO..'],
    walkA: ['..PPPPPPPP..', '.PPPP..PPP..', '.PPP....PPP.', '.PPP.....PPP', '.OOO.....OOO'],
    walkB: ['..PPPPPPPP..', '...PPPPPP...', '...PPPPPP...', '...PPpPPP...', '...OOOOOO...'],
    sit: ['..PPPPPPPP..'],
  };
  // Noga: long dark curly hair, rosy cheeks (u), lips (l), white lace dress (T/P) with little pink buttons (q)
  const GIRL = {
    HEAD_F: [
      '..hHHHHHh...', '.HHHHHHHHHh.', 'HHHHHHHHHHHH', 'HHhSSSSShHHH', 'HSSSSSSSSHHH', 'HSSSSSSSSsHH',
      'HSESSSESSsHH', 'HSSSSSSSSsHh', 'HSSSSssSSsHH', 'HuSSSSSSuHHH', 'hHSmWWWWmHHh', '.HHSSllSHHH.',
    ],
    HEAD_B: [
      '..hHHHHHh...', '.HHHHHHHHHh.', 'HHHHHHHHHHHH', 'HHHHhHHHHHHH', 'HHHHHHHHhHHH', 'HhHHHHHHHHHH',
      'HHHHHHhHHHHH', 'HHHHHHHHHHhH', 'HHhHHHHHHHHH', 'HHHHHHHHhHHH', 'hHHHHHHHHHHh', '.HHHHHHHHHH.',
    ],
    TORSO_F: ['.HTTnnnTTHH.', 'HTTTTqTTTTHH', 'TtTTTTTTTTHh', 'TtTTTqTTTTtH', 'TtTTTTTTTTtT', 'StTTTqTTTTtS', '.TTTTTTTTTT.'],
    TORSO_B: ['.THHHHHHHHT.', 'TTHHhHHHHHTT', 'TtHHHHHhHHtT', 'TtHhHHHHHHtT', 'TtTHHHHHHTtT', 'StTTTTTTTTtS', '.TTTTTTTTTT.'],
    LEGS_F: {
      stand: ['.PPPPPPPPPP.', '.PpPPPPPPpP.', 'PPpPPPPPPpPP', 'PPPPPPPPPPPP', '.OO....OO...'],
      walkA: ['.PPPPPPPPPP.', 'PPpPPPPPPpP.', 'PPPPPPPPPPPP', 'PPPPPPPPPPPP', 'OO.......OO.'],
      walkB: ['.PPPPPPPPPP.', '.PpPPPPPPpP.', '.PPPPPPPPPP.', 'PPPPPPPPPPP.', '..OOOOO.....'],
      sit: ['PPPPPPPPPP..', 'SS.SS.......', 'OO.OO.......'],
    },
    LEGS_B: {
      stand: ['.PPPPPPPPPP.', '.PpPPPPPPpP.', 'PPpPPPPPPpPP', 'PPPPPPPPPPPP', '..OO....OO..'],
      walkA: ['.PPPPPPPPPP.', '.PPPPPPPPPPP', 'PPPPPPPPPPPP', 'PPPPPPPPPPPP', '.OO......OO.'],
      walkB: ['.PPPPPPPPPP.', '.PpPPPPPPpP.', '.PPPPPPPPPP.', '.PPPPPPPPPPP', '...OOOOO....'],
      sit: ['.PPPPPPPPPP.'],
    },
  };
  const BOY = { HEAD_F, HEAD_B, TORSO_F, TORSO_B, LEGS_F, LEGS_B };
  let GIRL_ROOM = false; // set by create() for Noga
  let DUCKS = false; // pets are ducks (set by create())
  function GR(boy, girl) { return GIRL_ROOM ? girl : boy; } // Bob's colour / Noga's colour

  // shower curtain on an L-shaped rail around the tub: pulled closed while someone's in the bath, bunched up by the wall otherwise
  function showerCurtain(g, closed) {
    const Z0 = 7, Z1 = 31, FY = 9.85, SX = 2.85, c = GR('#dfe9ee', '#ffd6e6'), fold = GR('#c3d2da', '#f4b3cc'), dots = GR('#9fb6c2', '#ff8fb8');
    line(g, P(0.2, FY, Z1 + 0.5), P(SX, FY, Z1 + 0.5), '#b9bec2'); line(g, P(SX, 8.25, Z1 + 0.5), P(SX, FY, Z1 + 0.5), '#b9bec2'); // rail
    if (closed) {
      faceX(g, SX, 8.25, FY, Z0, Z1, shade(c, -0.12));
      for (let y = 8.4; y < FY; y += 0.22) line(g, P(SX, y, Z0), P(SX, y, Z1), shade(fold, -0.08));
      faceY(g, FY, 0.2, SX, Z0, Z1, c);
      for (let x = 0.35; x < SX; x += 0.22) line(g, P(x, FY, Z0), P(x, FY, Z1), fold);
      for (let x = 0.45; x < SX - 0.1; x += 0.44) for (let z = Z0 + 3; z < Z1 - 2; z += 5) pt(g, x + ((z / 5) % 2) * 0.22, FY, z, dots); // a little print
      for (let x = 0.2; x < SX; x += 0.11) pt(g, x, FY, Z1 + 0.2, '#8e9499'); // rings
    } else { // pushed to the wall end
      faceY(g, FY, 0.2, 0.55, Z0 + 2, Z1, c);
      for (const x of [0.28, 0.4, 0.5]) line(g, P(x, FY, Z0 + 2), P(x, FY, Z1), fold);
      for (let x = 0.2; x < 0.56; x += 0.09) pt(g, x, FY, Z1 + 0.2, '#8e9499');
    }
  }
  const bobCache = new Map();
  function bobPal(A, o) {
    const a = A || {};
    return {
      H: a.hair || '#241812', h: shade(a.hair || '#241812', 0.9), S: a.skin || '#d6a27a', s: a.skinShade || '#b98260', e: a.skinShade || '#b98260',
      E: '#1a1210', G: a.glasses || '#5a5a5a', L: '#e8f1f3', M: a.beard || '#241812', b: a.stubble || '#9c7258',
      m: '#9a4f42', o: '#3a1a14', W: a.inner || '#f7f7f7', w: '#d9d9d9', T: a.shirt || '#d8c39a', t: a.shirtShade || '#bba67c',
      P: a.pants || '#6e4a2c', p: shade(a.pants || '#6e4a2c', -0.2), O: a.shoes || '#3b2a20', K: '#222222', R: '#e63946',
      k: '#264653', n: '#f4ecd8', c: '#f4f1ea',
      u: a.blush || '#f0a3a0', l: a.lips || '#c9606a', q: a.buttons || '#e79aaa',
      ...(o && o.santa ? { T: '#c8102e', t: '#9a0c22', W: '#f6f6f6', q: '#f6f6f6' } : {}),
    };
  }
  // o: { back, frame: stand|walkA|walkB|sit, blink, talk 0..1, phones, mug: hand|sip, book, throw }
  const SANTA_J = { type: 'solid', colors: ['#c8102e'], trim: '#f6f6f6', dress: '#c8102e', dressShade: '#9a0c22' };
  const BOB_TOP = 6; // art px of room above his head (Santa hat / headphones)
  function bobSprite(A, o) {
    const key = JSON.stringify([o, A && A.wear]);
    if (bobCache.has(key)) return bobCache.get(key);
    if (typeof Sprite !== 'undefined') { // the same drawing as on the taskbar (sprite.js), one canvas pixel per cell
      const girl = A && A.girl;
      const cv = document.createElement('canvas'); cv.width = 56; cv.height = 2.5 * (BOB_TOP + 28); // wider than his 16: arms, hat and hair stick out
      const g = cv.getContext('2d');
      if (!o.back) { g.translate(56, 0); g.scale(-1, 1); } // the house's default is facing down-left
      Sprite.draw(g, 8, 2.5 * BOB_TOP, A || {}, {
        scale: 2.5, frame: o.frame || 'stand', blink: o.blink, talk: o.talk, headphones: o.phones, santa: o.santa, back: o.back, noStool: true,
        mug: o.mug, jersey: o.santa && !girl ? SANTA_J : null, pose: o.cheer ? 'cheer' : o.throw ? 'wave' : o.pose || null, t: o.pt || 0, step: o.step, look: o.look || 0, book: o.book,
      });
      cv.hi = 2.5;
      bobCache.set(key, cv);
      return cv;
    }
    const K = A && A.girl ? GIRL : BOY;
    const legs = (o.back ? K.LEGS_B : K.LEGS_F)[o.frame] || K.LEGS_F.stand;
    const head = (o.back ? K.HEAD_B : K.HEAD_F).map((r, y) => {
      if (o.back) return r;
      let row = r;
      if (o.blink && y === 6) row = row.replace(/E/g, 's');
      if (o.noGlasses && y >= 5 && y <= 7) row = row.replace(/[GL]/g, 'S');
      if (o.talk > 0.15 && y === 10) row = row.replace(/m/g, 'o');
      if (o.talk > 0.6 && y === 11) row = row.slice(0, 3) + 'oo' + row.slice(5);
      return row;
    });
    const rows = [...head, ...(o.back ? K.TORSO_B : K.TORSO_F), ...legs];
    const pal = bobPal(A, o);
    const spr = build(16, rows.length + 2, (set) => {
      paintRows(set, rows, pal, 2, 1);
      const X = (x) => x + 2, Y = (y) => y + 1;
      if (o.phones) {
        for (let x = 3; x <= 8; x++) set(X(x), Y(0), pal.K);
        set(X(2), Y(1), pal.K); set(X(9), Y(1), pal.K);
        const cx = o.back ? 0 : 9;
        for (let y = 5; y <= 7; y++) { set(X(cx), Y(y), pal.R); set(X(cx + 1), Y(y), pal.R); }
      }
      if (o.santa && !o.phones) { // Santa hat: fur band over the forehead, red cone flopping to the side, pompom
        for (let x = 4; x <= 8; x++) set(X(x), Y(-1), x > 7 ? '#9a0c22' : '#c8102e');
        for (let x = 2; x <= 9; x++) set(X(x), Y(0), x > 7 ? '#9a0c22' : '#c8102e');
        set(X(10), Y(0), '#f6f6f6'); set(X(11), Y(0), '#f6f6f6'); set(X(10), Y(1), '#dcdcdc'); set(X(11), Y(1), '#f6f6f6');
        for (let x = 1; x <= 9; x++) set(X(x), Y(1), x % 3 ? '#f6f6f6' : '#e2e2e2');
      }
      if (o.mug === 'hand') for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) set(X(12 + i), Y(15 + j), pal.c);
      if (o.mug === 'sip') { for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) set(X(1 + i), Y(10 + j), pal.c); set(X(3), Y(12), pal.S); }
      if (o.book) { for (let x = 2; x <= 9; x++) { set(X(x), Y(15), pal.k); set(X(x), Y(16), x === 5 || x === 6 ? pal.k : pal.n); } set(X(1), Y(16), pal.S); set(X(10), Y(16), pal.S); }
      if (o.throw) { set(X(11), Y(12), pal.T); set(X(12), Y(11), pal.T); set(X(12), Y(10), pal.S); }
    });
    bobCache.set(key, spr);
    return spr;
  }
  // 2x 'EPX' upscale (smooth diagonals instead of chunky steps) + light from the top, shade underneath, a bit of fur
  function hiRes(cv, fur) {
    const w = cv.width, h = cv.height, src = cv.getContext('2d').getImageData(0, 0, w, h).data;
    const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h || !src[(y * w + x) * 4 + 3] ? -1 : (src[(y * w + x) * 4] << 16) | (src[(y * w + x) * 4 + 1] << 8) | src[(y * w + x) * 4 + 2]);
    const W2 = w * 2, H2 = h * 2, m = new Int32Array(W2 * H2).fill(-1);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const P0 = at(x, y), A1 = at(x, y - 1), B1 = at(x + 1, y), C1 = at(x - 1, y), D1 = at(x, y + 1);
      let o1 = P0, o2 = P0, o3 = P0, o4 = P0;
      if (C1 === A1 && C1 !== D1 && A1 !== B1) o1 = A1; if (A1 === B1 && A1 !== C1 && B1 !== D1) o2 = B1;
      if (D1 === C1 && D1 !== B1 && C1 !== A1) o3 = C1; if (B1 === D1 && B1 !== A1 && D1 !== C1) o4 = D1;
      m[2 * y * W2 + 2 * x] = o1; m[2 * y * W2 + 2 * x + 1] = o2; m[(2 * y + 1) * W2 + 2 * x] = o3; m[(2 * y + 1) * W2 + 2 * x + 1] = o4;
    }
    const OUT = parseInt(OUTLINE.slice(1), 16), solid = (x, y) => x >= 0 && y >= 0 && x < W2 && y < H2 && m[y * W2 + x] !== -1 && m[y * W2 + x] !== OUT;
    const out = document.createElement('canvas'); out.width = W2; out.height = H2;
    const og = out.getContext('2d'), id = og.createImageData(W2, H2), d = id.data;
    for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
      const c = m[y * W2 + x]; if (c === -1) continue;
      let k = 1;
      if (c !== OUT) {
        if (!solid(x, y - 1)) k = 1.14; else if (!solid(x, y + 1) || !solid(x + 1, y)) k = 0.84;
        if (fur && k === 1 && ((x * 7 + y * 13) % 11 === 0)) k = 0.9;
      }
      const i = (y * W2 + x) * 4;
      d[i] = Math.min(255, ((c >> 16) & 255) * k); d[i + 1] = Math.min(255, ((c >> 8) & 255) * k); d[i + 2] = Math.min(255, (c & 255) * k); d[i + 3] = 255;
    }
    og.putImageData(id, 0, 0);
    out.hi = 2;
    return out;
  }
  let sleepSpr = null;
  function sleepHead(A) { // head on the pillow, eyes shut, glasses off (they're on the nightstand), mouth a bit open
    if (sleepSpr) return sleepSpr;
    if (typeof Sprite !== 'undefined') {
      sleepSpr = document.createElement('canvas'); sleepSpr.width = 56; sleepSpr.height = 31; sleepSpr.hi = 2.5;
      Sprite.draw(sleepSpr.getContext('2d'), 8, 3.5, A || {}, { scale: 2.5, frame: 'stand', blink: true, noGlasses: true, talk: 0.3 });
      return sleepSpr;
    }
    const girl = A && A.girl;
    const rows = (girl ? GIRL.HEAD_F : HEAD_F).map((r, y) => {
      if (girl && y === 6) return r.replace(/E/g, 's');
      if (girl) return y === 10 ? r.replace(/m/g, 'o') : r;
      if (y === 5) return '.SSSSSSSSSe.';
      if (y === 6) return '.SsssSsssSe.';
      if (y === 10) return r.replace(/m/g, 'o');
      return r;
    });
    sleepSpr = hiRes(build(16, rows.length + 2, (set) => paintRows(set, rows, bobPal(A, {}), 2, 1)));
    return sleepSpr;
  }

  // the golden retriever, facing down-left (mirrored for down-right)
  const DOG_PAL = { F: '#d9a55b', f: '#b9853f', l: '#f0c987', D: '#2a1c14', T: '#e07070', C: '#3a86ff', s: '#8a5f2c', B: '#e63946' };
  const DOG = {
    stand: ['..ffff.........', '.fFFFFf........', 'fFDFFffF.......', 'DFFFFffFlFFFFl.', 'lTFFCfFFFFFFFFF', '.lFFCFFFFFFFFFF', '..lFFFFFFFFFFFf', '...FlFFFFFFFFf.', '...Ff.Ff..Ff.Ff', '...ff.ff..ff.ff'],
    walk: ['..ffff.........', '.fFFFFf........', 'fFDFFffF.......', 'DFFFFffFlFFFFl.', 'lTFFCfFFFFFFFFF', '.lFFCFFFFFFFFFF', '..lFFFFFFFFFFFf', '...FlFFFFFFFFf.', '..Ff..Ff.Ff..Ff', '.ff...ff.ff..ff'],
    sit: ['..ffff....', '.fFFFFf...', 'fFDFFffF..', 'DFFFFffF..', 'lTFFCfFF..', '.lFFCFFFF.', '..lFFFFFFf', '..FlFFFFFF', '..FlFFFFFF', '..Ff.FFFFF', '..ff.ffFFf'],
    lie: ['..ffff.........', '.fFFFFfFFFFFf..', 'fFsFFffFFFFFFFf', 'DFFFFfFFFFFFFFf', 'lllfFFFlFFlFFff'],
  };
  const TAIL = { stand: [[[15, 3], [16, 2], [17, 1]], [[15, 3], [16, 3], [17, 2]]], walk: [[[15, 3], [16, 2], [17, 1]], [[15, 3], [16, 3], [17, 2]]], sit: [[[10, 10], [11, 10], [12, 9]], [[10, 10], [11, 9], [12, 8]]], lie: [[[15, 4], [16, 4]], [[15, 4], [16, 3]]] };
  const dogCache = new Map();
  function dogSprite(pose, wag, ball, pant) {
    const key = `${pose}${wag}${ball}${pant}`;
    if (dogCache.has(key)) return dogCache.get(key);
    let rows = DOG[pose];
    if (!pant) rows = rows.map((r) => r.replace('T', 'l'));
    const spr = hiRes(build(20, rows.length + 4, (set) => {
      paintRows(set, rows, DOG_PAL, 1, 2);
      for (const [x, y] of TAIL[pose][wag]) set(x + 1, y + 2, DOG_PAL.F);
      if (ball) { set(1, 6 + (pose === 'lie' ? -1 : 0), DOG_PAL.B); set(2, 6 + (pose === 'lie' ? -1 : 0), DOG_PAL.B); }
    }), true);
    dogCache.set(key, spr);
    return spr;
  }
  // Noga's two white ducks (facing down-left, mirrored for down-right): W white, w shade, O beak / feet, E eye
  const DUCK_PAL = { W: '#fbfaf5', w: '#d8d3c6', O: '#f3a23a', E: '#1a1210' };
  const DUCK_BODY = ['..WWW.......', '.WWEW.......', 'OOWWW.......', '..WWW..ww...', '..WWWWWWWw..', '..WWWWWWWWw.', '...wWWWWWw..', '....wwwww...'];
  const DUCK = {
    stand: [...DUCK_BODY, '.....O.O....', '....OO.OO...'],
    walkA: [...DUCK_BODY, '....O...O...', '...OO...OO..'],
    walkB: [...DUCK_BODY, '......OO....', '.....OO.....'],
    sit: DUCK_BODY,
    lie: ['....WWWWw...', '..WWWWWWWw..', '.wWWWWWWWWw.', '..wwwwwwww..'],
  };
  const duckCache = new Map();
  function duckSprite(pose) {
    if (duckCache.has(pose)) return duckCache.get(pose);
    const rows = DUCK[pose] || DUCK.stand;
    const spr = hiRes(build(14, rows.length + 2, (set) => paintRows(set, rows, DUCK_PAL, 1, 1)));
    duckCache.set(pose, spr);
    return spr;
  }
  const duckAnchor = (pose) => [7, (DUCK[pose] || DUCK.stand).length + 1];
  const DOG_ANCHOR = { stand: [9, 12], walk: [9, 12], sit: [6, 13], lie: [9, 7] }; // canvas px that sits on the floor point

  // ---------------- walking: a grid over the floor + A* + string pulling ----------------
  const R = 0.3, CS = 0.25, NX = GX / CS, NY = GY / CS;
  const free = (x, y) => x >= R && y >= R && x <= GX - R && y <= GY - R && !SOLIDS.some((b) => x > b[0] - R && x < b[2] + R && y > b[1] - R && y < b[3] + R);
  const BLOCK = new Uint8Array(NX * NY);
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) BLOCK[j * NX + i] = free((i + 0.5) * CS, (j + 0.5) * CS) ? 0 : 1;
  function reblock() { for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) BLOCK[j * NX + i] = free((i + 0.5) * CS, (j + 0.5) * CS) ? 0 : 1; } // furniture he won just arrived / left
  const cellOf = ([x, y]) => [Math.max(0, Math.min(NX - 1, Math.floor(x / CS))), Math.max(0, Math.min(NY - 1, Math.floor(y / CS)))];
  const centre = (i, j) => [(i + 0.5) * CS, (j + 0.5) * CS];
  function nearestFree(p) {
    if (free(p[0], p[1])) return p;
    const [ci, cj] = cellOf(p); let best = null, bd = Infinity;
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) if (!BLOCK[j * NX + i]) { const d = (i - ci) ** 2 + (j - cj) ** 2; if (d < bd) { bd = d; best = [i, j]; } }
    return centre(...best);
  }
  const los = (a, b) => { const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.07); for (let k = 1; k < n; k++) { const f = k / n; if (!free(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f)) return false; } return true; };
  function findPath(from, to) {
    from = nearestFree(from); to = nearestFree(to);
    if (los(from, to)) return [to];
    const [si, sj] = cellOf(from), [ti, tj] = cellOf(to), S0 = sj * NX + si, T0 = tj * NX + ti;
    const gS = new Float32Array(NX * NY).fill(Infinity), prev = new Int32Array(NX * NY).fill(-1), done = new Uint8Array(NX * NY);
    const open = [S0]; gS[S0] = 0;
    const hf = (n) => { const dx = Math.abs((n % NX) - ti), dy = Math.abs(((n / NX) | 0) - tj); return Math.max(dx, dy) + 0.414 * Math.min(dx, dy); };
    while (open.length) {
      let bi = 0; for (let k = 1; k < open.length; k++) if (gS[open[k]] + hf(open[k]) < gS[open[bi]] + hf(open[bi])) bi = k;
      const n = open.splice(bi, 1)[0];
      if (n === T0) break;
      if (done[n]) continue; done[n] = 1;
      const i = n % NX, j = (n / NX) | 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= NX || b >= NY) continue;
        const m = b * NX + a; if (BLOCK[m] && m !== T0) continue;
        if (di && dj && (BLOCK[j * NX + a] || BLOCK[b * NX + i])) continue; // no cutting corners
        const ng = gS[n] + (di && dj ? 1.414 : 1);
        if (ng < gS[m]) { gS[m] = ng; prev[m] = n; open.push(m); }
      }
    }
    if (prev[T0] < 0 && T0 !== S0) return [to]; // no way: just go
    const cells = []; for (let n = T0; n !== -1 && n !== S0; n = prev[n]) cells.unshift(centre(n % NX, (n / NX) | 0));
    const pts = [from, ...cells.slice(0, -1), to];
    const out = []; let i = 0; // string pulling: straight lines wherever he can see far enough
    while (i < pts.length - 1) { let j = pts.length - 1; while (j > i + 1 && !los(pts[i], pts[j])) j--; out.push(pts[j]); i = j; }
    return out;
  }

  // ---------------- what he does where ----------------
  // spot = where he does it (may be inside furniture), door = the free floor point he walks to first
  // face: f = we see his front, b = his back; flip = facing right instead of left
  const ACTS = {
    work:   { spot: [5.35, 1.95], door: [5.35, 3.0], z: 6.5, pose: 'sit', face: 'b', flip: true, own: 'chair', front: ['chairBack'], min: 30000, max: 60000, obj: [3.6, 0.1, 0, 3.4, 1.3, 24] },
    sleep:  { spot: [1.2, 1.6], door: [2.95, 2.1], pose: 'lie', own: 'bed', min: 40000, max: 90000, obj: [0.15, 0.1, 0, 2.25, 3.5, 15] },
    coffee: { spot: [13.8, 1.9], pose: 'stand', face: 'b', flip: true, min: 15000, max: 15000, obj: [13.4, 0.3, 11, 0.85, 0.75, 8] },
    cook:   { spot: [12.1, 1.9], pose: 'stand', face: 'b', flip: true, min: 18000, max: 24000, obj: [11.7, 0.1, 0, 1.2, 1.4, 12] },
    fridge: { spot: [14.95, 2.2], pose: 'stand', face: 'b', flip: true, min: 8000, max: 8000, obj: [14.6, 0.1, 0, 1.3, 1.4, 33] },
    read:   { spot: [0.9, 4.42], door: [1.95, 4.42], z: 4.6, pose: 'sit', face: 'f', flip: true, own: 'peacock', min: 20000, max: 40000, obj: [0.1, 3.85, 0, 1.4, 1.1, 20] },
    game:   { spot: [5.62, 6.3], door: [4.35, 6.3], z: 4.4, pose: 'sit', face: 'b', flip: false, own: 'sofa', front: ['sofaBack'], min: 30000, max: 60000, obj: [0.1, 5.45, 0, 1.0, 2.2, 20] },
    sofa:   { spot: [5.62, 6.3], door: [4.35, 6.3], z: 4.4, pose: 'sit', face: 'b', flip: false, own: 'sofa', front: ['sofaBack'], min: 15000, max: 30000, obj: [4.95, 4.95, 0, 1.4, 2.75, 10] },
    bath:   { spot: [1.45, 9.05], door: [1.65, 10.2], pose: 'bath', own: 'tub', front: ['tubFront'], min: 15000, max: 22000, obj: [0.2, 8.35, 0, 2.55, 1.4, 8] },
    toilet: { spot: [0.78, 10.62], door: [1.6, 10.62], z: 5, pose: 'sit', face: 'f', flip: true, own: 'toilet', min: 12000, max: 15000, obj: [0.1, 10.2, 0, 0.9, 0.85, 11] },
    sink:   { spot: [1.15, 11.55], pose: 'stand', face: 'b', flip: false, min: 8000, max: 8000, obj: [0.1, 11.15, 0, 0.75, 0.8, 24] },
    play:   { spot: [10.0, 7.3], pose: 'stand', face: 'f', flip: true, min: 22000, max: 32000, obj: [6.7, 8.1, 0, 1.25, 1.05, 3] },
    gym:    { spot: [11.4, 9.3], pose: 'stand', face: 'f', flip: false, min: 18000, max: 26000, obj: [10.3, 8.75, 0, 3.2, 1.0, 1.5] },
    eat:    { spot: [10.4, 4.62], door: [9.7, 4.62], z: 5.5, pose: 'sit', face: 'f', flip: true, own: 'dining', min: 18000, max: 28000, obj: [10.1, 4.0, 0, 2.6, 1.3, 9] },
    dance:  { spot: [8.8, 4.2], pose: 'stand', face: 'f', flip: false, min: 14000, max: 22000, obj: [7.1, 4.85, 0, 0.75, 1.15, 9] },
    stars:  { spot: [7.9, 2.6], pose: 'stand', face: 'b', flip: true, min: 16000, max: 26000, obj: [8.25, 1.7, 0, 0.7, 0.7, 14] },
    water:  { spot: [14.85, 8.45], pose: 'stand', face: 'b', flip: true, min: 12000, max: 16000, obj: [15.1, 7.2, 0, 0.7, 0.7, 26] },
    // only with the furniture he won (play.js gifts)
    arcade: { spot: [15.3, 6.1], pose: 'stand', face: 'b', flip: true, need: 'arcade', min: 20000, max: 35000, obj: [14.9, 4.6, 0, 0.9, 0.9, 24] },
    guitar: { spot: [3.3, 7.65], door: [2.55, 7.65], z: 3, pose: 'sit', face: 'f', flip: true, own: 'pouf', need: 'guitar', min: 20000, max: 30000, obj: [9.2, 2.0, 0, 0.7, 0.6, 14] },
    fish:   { spot: [7.4, 10.75], pose: 'stand', face: 'f', flip: false, need: 'fish', min: 9000, max: 14000, obj: [6.6, 11.2, 0, 1.6, 0.7, 11] },
    talk:   { spot: [8.3, 6.1], pose: 'stand', face: 'f', flip: false, min: 1500, max: 1500 },
  };
  for (const a of Object.values(ACTS)) a.door = a.door || a.spot;
  const MOODS = [
    [0, 6, { sleep: 80, stars: 6, fridge: 6, toilet: 7, sink: 7 }],
    [6, 10, { gym: 12, eat: 10, water: 8, fish: 6, dance: 4, coffee: 28, bath: 14, sink: 10, work: 18, cook: 10, toilet: 5, read: 8, play: 7 }],
    [10, 17, { eat: 9, gym: 4, water: 5, fish: 5, dance: 5, arcade: 6, guitar: 5, work: 36, coffee: 13, read: 10, fridge: 8, cook: 8, sofa: 5, toilet: 5, game: 7, play: 8 }],
    [17, 22, { eat: 11, gym: 6, stars: 8, dance: 7, arcade: 12, guitar: 10, fish: 4, game: 22, cook: 14, work: 14, read: 10, fridge: 8, coffee: 4, bath: 9, sofa: 9, play: 10 }],
    [22, 24, { stars: 12, guitar: 6, arcade: 6, sleep: 40, game: 14, bath: 10, read: 14, fridge: 8, sofa: 9, play: 5 }],
  ];
  const SAY = {
    sleep: ['تصبح على خير', 'هريّح شوية...'], work: ['نشتغل شوية', 'ورايا كود'], coffee: ['إسبريسو', 'محتاج كافيين'],
    cook: ['هعمل أكل', 'مكرونة بالبشاميل؟'], fridge: ['فيه إيه في التلاجة؟'], read: ['هقرا شوية'], sofa: ['هريّح على الكنبة'],
    game: ['ماتش فيفا؟', 'جيم صغير'], bath: ['هاخد حمام'], sink: ['أغسل وشي'], toilet: ['ثواني'], play: ['تعالى يا بندق!', 'هات الكورة يا بندق!'], talk: [''],
    gym: ['يلا تمرين 💪', 'واحد... اتنين...'], eat: ['جعان جداً', 'بالهنا والشفا'], dance: ['الأغنية دي بحبها! 🎶', 'يلا نرقص'], stars: ['أما أبص من التلسكوب 🔭'], water: ['أسقي الزرع 🪴'],
    arcade: ['هكسر الرقم القياسي 🕹️'], guitar: ['أسمعكم حاجة 🎸'], fish: ['وقت أكل السمك 🐠'],
  };
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const rnd = (a, b) => a + Math.random() * (b - a);

  // ---------------- the house ----------------
  function create({ S, A, pets }) {
    GIRL_ROOM = Boolean(A && A.girl);
    if (A && A.girl) { // Noga's room: blush walls, rose / lavender accents, a little white fluffy dog
      Object.assign(C, { wallR: '#f8dbe5', wallL: '#efc7d6', lowR: '#f3c5d5', lowL: '#e6b2c5', cap: '#fff4f8', rattan: '#f7eef2', rattanD: '#e7c9d6',
        terra: '#d98a9a', mustard: '#e8b4c8', rust: '#b5657a', teal: '#8e7cc3', plum: '#a05c7b', blush: '#f2b5b5', sage: '#c3b1e3', sageD: '#a48fcf' }); // lavender sofa + kitchen
      Object.assign(DOG_PAL, { F: '#f5f1ea', f: '#d9d1c4', l: '#ffffff', s: '#c4b9a8', C: '#ff7eb6' });
      // her day: lots of coffee, watering the plants by the door, painting at the desk, a film on the sofa
      for (const m of MOODS) { const w = m[2]; if (m[0] >= 6 && m[0] < 22) { w.water = 12; w.coffee = (w.coffee || 0) + 8; } }
      Object.assign(SAY, {
        sleep: ['تصبحوا على خير', 'هنام شوية...'], work: ['هرسم شوية 🎨', 'لوحة جديدة'], coffee: ['قهوتي ☕', 'لاتيه بقى', 'محتاجة قهوة'],
        cook: ['هعمل كيكة', 'هعمل أكل حلو'], fridge: ['فيه إيه حلو في التلاجة؟'], read: ['هقرا رواية'], sofa: ['هريّح شوية'],
        game: ['نتفرج على فيلم', 'حلقة كمان'], bath: ['هاخد شاور'], sink: ['روتين البشرة ✨', 'أغسل وشي'], toilet: ['ثواني'],
        play: ['تعالوا يا بطط!', 'مين عايز عيش؟'], water: ['أسقي الزرع 🪴', 'الزرع عطشان'],
        gym: ['شوية يوجا 🧘‍♀️', 'يلا تمرين 💪'], eat: ['جعانة جداً', 'بالهنا والشفا'],
      });
    }
    const ducks = pets === 'ducks' || (pets == null && A && A.girl);
    DUCKS = ducks;
    const duck2 = { pos: null, flip: false, pose: 'sit', trail: [] };
    const h = { on: false, u: S, hx: 0, hy: 0, act: null, path: [], pos: [13.9, 11.3], arrived: false, arrivedAt: 0, actEnds: 0, dur: 0, said: null, saidAt: 0, lastSay: 0, rect: null, face: 'f', flip: false, walked: 0, busy: false, trace: [] };
    const dog = { pos: [7.32, 8.62], path: [], state: 'bed', pose: 'lie', until: 0, flip: false, speed: 1.6, carry: false, happy: 0, goal: null, wagT: 0 };
    const ball = { st: 'bob', from: null, to: null, t0: 0, pos: null };
    let wx = null;
    // ---- what he won in the games + the robot vacuum ----
    const gifts = new Set(), has = (act) => !ACTS[act].need || gifts.has(ACTS[act].need), recent = [];
    const GIFT_FP = { arcade: [14.9, 4.6, 15.8, 5.5], guitar: [9.25, 2.05, 9.75, 2.5], fish: [6.6, 11.2, 8.2, 11.9] };
    function setGifts(list) {
      gifts.clear(); for (const id of list || []) gifts.add(id);
      for (const [id, fp] of Object.entries(GIFT_FP)) { const i = SOLIDS.indexOf(fp); if (gifts.has(id) && i < 0) SOLIDS.push(fp); else if (!gifts.has(id) && i >= 0) SOLIDS.splice(i, 1); }
      reblock(); if (h.act && !has(h.act)) h.act = null;
    }
    const robot = { pos: [...DOCK], path: [], on: false, until: 0, next: performance.now() + rnd(60e3, 180e3), dust: 0 };
    function stepRobot(now, dt) {
      if (!robot.on) { if (now > robot.next && h.act !== 'sleep') { robot.on = true; robot.until = now + rnd(45e3, 80e3); robot.path = []; } return; }
      if (!robot.path.length) {
        if (now > robot.until && dist(robot.pos, DOCK) < 0.2) { robot.on = false; robot.next = now + rnd(5, 10) * 60e3; return; }
        robot.path = findPath(robot.pos, now > robot.until ? DOCK : nearestFree([rnd(4.8, 15), rnd(2, 11.6)]));
      }
      const me = h.pos, near = h.arrived ? 0.75 : 0.9; // waits for whoever is in the way
      const t = robot.path[0]; if (dist(robot.pos, me) < near && dist(t, me) < dist(robot.pos, me)) { if ((robot.wait = (robot.wait || 0) + dt) > 1500) { robot.wait = 0; robot.path = []; } return; }
      walk(robot, dt, 1.1);
      if (dog.pose !== 'walk' && !dog.inBed && h.act !== 'play' && dist(robot.pos, dog.pos) < 1) { dog.happy = 0.6; dogGo(nearestFree([rnd(2, 14), rnd(3, 11)]), 'wander', 3.2); } // out of its way!
    }

    function layout(W, H) {
      const dpr = window.devicePixelRatio || 1;
      let k = Math.max(2, Math.floor((H - 6) * dpr / AH));
      while (k > 2 && AW * k > W * dpr - 16) k--;
      h.u = k / dpr; // DIP per art pixel (k real screen pixels)
      h.hx = Math.round((W * dpr - AW * k) / 2) / dpr;
      h.hy = Math.round(H * dpr - AH * k - 4 * dpr) / dpr;
    }
    async function weather() { try { const w = await window.bob?.weather?.(); if (w) wx = w; } catch {} }
    weather(); setInterval(weather, 15 * 60e3);

    // ---- the wallpaper: whole screen, the room exactly where Bob's window draws him ----
    function wallpaper({ sx, sy, sw, sh, dpr }) {
      const ph = h.forcePhase || phaseOf();
      const c = document.createElement('canvas'); c.width = Math.round(sw * dpr); c.height = Math.round(sh * dpr);
      const g = c.getContext('2d');
      const tones = { day: ['#5b5147', '#352e29'], eve: ['#4a3b4f', '#2a2433'], night: ['#1c2033', '#10121c'] }[ph];
      const bg = g.createLinearGradient(0, 0, 0, c.height);
      bg.addColorStop(0, tones[0]); bg.addColorStop(1, tones[1]); g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height);
      const k = h.u * dpr, ox = Math.round((sx + h.hx) * dpr), oy = Math.round((sy + h.hy) * dpr);
      const [scx, scy] = P(GX / 2, GY / 2), shx = ox + scx * k, shy = oy + (scy + 14) * k;
      const sg = g.createRadialGradient(shx, shy, 10, shx, shy, 130 * k);
      sg.addColorStop(0, 'rgba(0,0,0,.35)'); sg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = sg; g.fillRect(0, 0, c.width, c.height);
      const art = mkArt();
      drawRoom(art.getContext('2d'), ph, { wx });
      g.imageSmoothingEnabled = false; g.drawImage(art, ox, oy, AW * k, AH * k);
      return { url: c.toDataURL('image/png'), key: `${ph}-${c.width}x${c.height}-${ox}-${oy}${A && A.girl ? '-g' : ''}-v2` }; // phase first: bob.js compares it
    }

    // ---------------- Bob's life ----------------
    function chooseAct() {
      const hr = new Date().getHours();
      const w = (MOODS.find(([a, b]) => hr >= a && hr < b) || MOODS[2])[2];
      const opts = Object.entries(w).filter(([k]) => k !== h.act && has(k) && !recent.includes(k));
      let n = Math.random() * opts.reduce((s, [, v]) => s + v, 0);
      for (const [k, v] of opts) { n -= v; if (n <= 0) return k; }
      return opts[0][0];
    }
    function go(act, now, byUser = false) {
      if (act !== 'talk' && !(ACTS[act].need && !has(act))) { recent.push(act); if (recent.length > 3) recent.shift(); }
      const a = ACTS[act], cur = h.act ? ACTS[h.act] : null;
      if (h.act === act && h.arrived) return;
      const leaving = h.arrived && cur && cur.door !== cur.spot; // get up / out the way he came in
      const from = leaving ? cur.door : h.pos;
      h.act = act; h.arrived = false; h.dur = rnd(a.min, a.max);
      h.path = [...(leaving ? [cur.door] : []), ...findPath(from, a.door)];
      if (a.spot !== a.door) h.path.push(a.spot);
      h.trace = [[...h.pos], ...h.path.map((p) => [...p])];
      if (act === 'play') { ball.st = 'bob'; }
      const line0 = pick(SAY[act]);
      if (line0 && (byUser || now - h.lastSay > 25000)) { h.said = line0; h.saidAt = now; h.lastSay = now; }
    }
    function setOn(on, bob, now) {
      if (on === h.on) return;
      h.on = on;
      if (on) {
        h.pos = [13.9, 11.3]; h.act = null; h.arrived = false; // walks in from the door mat
        go(bob.focus ? 'work' : chooseAct(), now);
        h.said = phaseOf() === 'night' ? 'أخيراً في البيت' : A && A.girl ? 'أهلاً بيك في بيتي 🌸' : 'أهلاً بيك في بيتي'; h.saidAt = now;
      }
    }
    function attend(now) { // you clicked him: he comes to the middle of the room and stays there while you talk
      if (!h.on) return;
      if (h.act !== 'talk') go('talk', now, true);
      h.said = null;
    }

    // picks up speed, eases off just before he gets there
    function pace(who, dt, top) {
      let left = 0, at = who.pos; for (const p of who.path) { left += dist(at, p); at = p; if (left > 1) break; }
      const want = top * Math.min(1, 0.4 + left * 0.8);
      who.v = (who.v || 0) + (want - (who.v || 0)) * Math.min(1, dt / 180); return Math.max(0.3, who.v);
    }
    function walk(who, dt, speed) {
      const t = who.path[0];
      if (!t) return true;
      const v = (speed * dt) / 1000, d = dist(t, who.pos);
      const dx = t[0] - who.pos[0], dy = t[1] - who.pos[1];
      const sdx = (dx - dy) * 8, sdy = (dx + dy) * 4;
      if (Math.abs(sdx) > 0.3) who.flip = sdx > 0;
      who.face = sdy < -0.3 ? 'b' : 'f';
      if (d <= v) { who.pos = [...t]; who.path.shift(); } else who.pos = [who.pos[0] + (dx / d) * v, who.pos[1] + (dy / d) * v];
      who.walked = (who.walked || 0) + Math.min(v, d);
      return !who.path.length;
    }

    function step(now, dt, bob, busy = false) {
      if (!h.on) return false;
      h.busy = busy;
      bob.beat = (bob.beat || 0) * 0.86;
      if (!busy && h.act !== 'talk') {
        if (bob.focus?.phase === 'focus' && h.act !== 'work') go('work', now);
        if (bob.music && bob.musicMood !== 'calm' && h.arrived && h.act !== 'dance' && now - (h.dancedAt || -9e9) > 4 * 60e3 && !bob.focus) { h.dancedAt = now; go('dance', now); }
        if (bob.music && bob.musicMood === 'calm' && !['sleep', 'sofa'].includes(h.act)) go('sofa', now);
      }
      if (!h.act) go(chooseAct(), now);
      if (!h.arrived) {
        if (busy && h.act !== 'talk' && !h.userGo) { h.face = 'f'; } // a message popped up: he stops and reads it
        else if (walk(h, dt, pace(h, dt, h.act === 'talk' ? 3.2 : 1.75))) {
          h.v = 0;
          h.arrived = true; h.arrivedAt = now; h.actEnds = now + h.dur; h.userGo = false;
          const a = ACTS[h.act]; h.face = a.face || 'f'; h.flip = Boolean(a.flip);
        }
      } else if (h.act === 'talk') {
        if (busy) h.actEnds = now + 1500;
        else if (now > h.actEnds) go(chooseAct(), now);
      } else if (!busy && now > h.actEnds && !(bob.focus?.phase === 'focus' && h.act === 'work') && !(bob.music && bob.musicMood === 'calm')) {
        go(chooseAct(), now);
      }
      stepDog(now, dt); stepRobot(now, dt);
      return true;
    }

    // ---------------- the dog ----------------
    const DOGBED = { spot: [7.32, 8.62], door: [7.32, 7.75] };
    function dogGo(target, state, speed = 1.6, viaDoor = null) {
      dog.state = state; dog.speed = speed; dog.goal = target;
      dog.path = [...findPath(dog.inBed ? DOGBED.door : dog.pos, viaDoor || target)];
      if (dog.inBed) dog.path.unshift(DOGBED.door);
      if (viaDoor) dog.path.push(target);
      dog.inBed = false;
    }
    const nearBob = (off = [0.9, 0.7]) => nearestFree([Math.min(GX - 0.5, (h.arrived ? ACTS[h.act].door : h.pos)[0] + off[0]), Math.min(GY - 0.5, (h.arrived ? ACTS[h.act].door : h.pos)[1] + off[1])]);
    function stepDog(now, dt) {
      dog.happy = Math.max(0, dog.happy - dt / 1000);
      const playing = h.act === 'play' && h.arrived;
      if (playing) return playFetch(now, dt);
      if (dog.state === 'fetch' || dog.state === 'back') { dog.state = 'idle'; dog.until = 0; dog.carry = false; }
      if (dog.path.length) {
        if (walk(dog, dt, dog.speed)) {
          dog.pose = dog.state === 'bed' ? 'lie' : dog.state === 'eat' ? 'stand' : dog.state === 'wander' && Math.random() < 0.4 ? 'lie' : 'sit';
          if (dog.state === 'bed') { dog.inBed = true; dog.flip = false; }
          if (dog.state === 'follow') dog.flip = h.pos[0] - h.pos[1] > dog.pos[0] - dog.pos[1];
          dog.until = now + (dog.state === 'bed' ? rnd(25000, 70000) : rnd(9000, 20000));
        } else dog.pose = 'walk';
        return;
      }
      // follows Bob around a bit if he wandered off while the dog was keeping him company
      if (dog.state === 'follow' && dist(dog.pos, h.pos) > 3 && h.arrived) { dogGo(nearBob(), 'follow', 2.4); return; }
      if (now < dog.until) return;
      const night = h.act === 'sleep' && h.arrived;
      const r = Math.random();
      if (night || r < 0.3) dogGo(DOGBED.spot, 'bed', 1.5, DOGBED.door);
      else if (r < 0.42) dogGo([8.35, 9.4], 'eat', 1.8); // a snack
      else if (r < 0.78) dogGo(nearBob(), 'follow', 2.2);
      else dogGo(nearestFree([rnd(2, 15), rnd(3, 11)]), 'wander', 1.4);
    }
    // fetch: Bob throws the ball, the dog runs for it and brings it back
    function playFetch(now, dt) {
      const me = ACTS.play.spot, side = nearestFree([me[0] - 0.9, me[1] + 0.5]);
      if (ball.st === 'bob') {
        if (dog.state !== 'wait' && dog.state !== 'come') { dogGo(side, 'come', 3.2); ball.readyAt = Infinity; }
        if (dog.state === 'come' && walk(dog, dt, dog.speed)) { dog.state = 'wait'; dog.pose = 'sit'; dog.flip = true; ball.readyAt = now + 900; }
        if (dog.state === 'come') dog.pose = 'walk';
        if (dog.state === 'wait' && now > ball.readyAt) { // throw!
          let to = null; for (let k = 0; k < 20 && !to; k++) { const a = rnd(0, 6.28), r = rnd(2.2, 3.8), p = [me[0] + Math.cos(a) * r, me[1] + Math.sin(a) * r]; if (free(p[0], p[1]) && p[1] > 3.2) to = p; }
          to = to || [12.5, 8.5];
          Object.assign(ball, { st: 'fly', from: [me[0] + 0.3, me[1]], to, t0: now, pos: [me[0] + 0.3, me[1], 12] }); h.throwAt = now;
          dogGo(to, 'fetch', 3.4);
        }
        return;
      }
      if (ball.st === 'fly') { const k = Math.min(1, (now - ball.t0) / 800); ball.pos = [ball.from[0] + (ball.to[0] - ball.from[0]) * k, ball.from[1] + (ball.to[1] - ball.from[1]) * k, 14 * 4 * k * (1 - k) + 12 * (1 - k)]; if (k >= 1) ball.st = 'floor'; }
      if (ball.st === 'floor') ball.pos = [...ball.to, 0];
      if (dog.state === 'fetch') {
        dog.pose = 'walk';
        if (walk(dog, dt, dog.speed) && ball.st === 'floor') { ball.st = 'dog'; dog.carry = true; dogGo(side, 'back', 3.0); }
        else if (!dog.path.length) dog.pose = 'sit';
      } else if (dog.state === 'back') {
        dog.pose = 'walk';
        if (walk(dog, dt, dog.speed)) { dog.carry = false; ball.st = 'bob'; dog.state = 'wait'; dog.pose = 'sit'; dog.flip = true; dog.happy = 1.2; ball.readyAt = now + 1400; }
      }
    }

    // dropped after you dragged him: lands on the floor under the mouse and carries on
    function place(sx, sy, now) {
      const [x, y] = unP((sx - h.hx) / h.u, (sy - h.hy) / h.u + 24);
      h.pos = nearestFree([Math.max(0.5, Math.min(GX - 0.5, x)), Math.max(0.5, Math.min(GY - 0.5, y))]);
      h.arrived = false;
      const act = h.act && h.act !== 'talk' ? h.act : chooseAct(); h.act = null; go(act, now);
    }

    // ---------------- drawing ----------------
    const mk = mkArt;
    const dyn = mk(), emis = mk(), fx = mk();
    dyn.width = AW * RES * 2; dyn.height = AH * RES * 2; // finer than the room: Bob's drawing has smaller pixels
    const dg = dyn.getContext('2d'), eg = emis.getContext('2d'), xg = fx.getContext('2d');
    dg.setTransform(RES * 2, 0, 0, RES * 2, 0, 0); dg.imageSmoothingEnabled = false;
    let bgArt = null, bgKey = '', snowMask = null, snowMaskKey = '';
    const PATCH = PLANTS.map((p) => { // where each swaying plant lives (art px), to paint the room behind it back first
      const pts = []; for (const X of [p.fp[0], p.fp[2]]) for (const Y of [p.fp[1], p.fp[3]]) for (const Z of p.hang ? [18, 48] : [0, 32]) pts.push(P(X, Y, Z));
      const x0 = Math.floor(Math.min(...pts.map((q) => q[0]))) - 16, y0 = Math.floor(Math.min(...pts.map((q) => q[1]))) - 4;
      const x1 = Math.ceil(Math.max(...pts.map((q) => q[0]))) + 16, y1 = Math.ceil(Math.max(...pts.map((q) => q[1]))) + 2;
      return { x: Math.max(0, x0), y: Math.max(0, y0), w: Math.min(AW, x1) - Math.max(0, x0), h: Math.min(AH, y1) - Math.max(0, y0) };
    });

    function blit(g, spr, x, y, flip) {
      const w = spr.width / (spr.hi || 1), hh = spr.height / (spr.hi || 1); // hi-res sprites: 2 canvas px per art px
      const q = RES * 2; x = Math.round(x * q) / q; y = Math.round(y * q) / q; // the live layer's own (fine) pixels: he glides instead of jumping a whole room pixel at a time
      if (!flip) { g.drawImage(spr, x, y, w, hh); return; }
      g.save(); g.translate(x + w, y); g.scale(-1, 1); g.drawImage(spr, 0, 0, w, hh); g.restore();
    }
    function spectrum(bob, n) {
      const f = bob.freq, out = [];
      const edges = [1, 2, 4, 7, 12, 20, 34, 58, 100, 160];
      let any = 0; if (f) for (let i = 1; i < 100; i++) any += f[i];
      for (let i = 0; i < n; i++) {
        let v;
        if (any > 0) { let s = 0; for (let k = edges[i]; k < edges[i + 1]; k++) s += f[k]; v = s / (edges[i + 1] - edges[i]) / 255; }
        else v = bob.music ? Math.max(0, 0.25 + 0.5 * (bob.beat || 0) * (1 - i / n) + 0.2 * Math.sin(performance.now() / (180 + i * 40) + i)) : 0;
        out.push(Math.max(0, Math.min(1, v)));
      }
      return out;
    }

    // Bob, the dog, and everything that moves. returns {top, center} (where his speech bubble goes)
    function drawBob(c, now, bob, o) {
      const ph = h.forcePhase || phaseOf(), u = h.u;
      const key = ph + (wx?.sky || '');
      if (!bgArt || bgKey !== key) { bgArt = mk(); drawRoom(bgArt.getContext('2d'), ph, { plants: false, wx }); bgKey = key; }
      const here = h.arrived ? h.act : null, a = here ? ACTS[here] : null, t = now - h.arrivedAt;
      dg.clearRect(0, 0, AW, AH); eg.clearRect(0, 0, AW, AH); xg.clearRect(0, 0, AW, AH);
      const beat = bob.music ? bob.beat || 0 : 0;

      // ---- screens (they glow: not dimmed at night) ----
      const bars = spectrum(bob, 9);
      if (here === 'work' && A && A.girl) { // Noga paints: a flower appears stroke by stroke
        const k = (now / 900) % 14;
        faceY(eg, 0.45, 4.62, 6.18, 14.5, 22.6, '#fbf3e6');
        if (k > 1) faceY(eg, 0.45, 5.38, 5.46, 15.2, 15.2 + Math.min(4, (k - 1) * 1.3), '#5f9e5a');
        if (k > 4) faceY(eg, 0.45, 5.12, 5.38, 16.6, 17.4, '#7cbf6e');
        const petals = [[5.2, 19.3], [5.55, 19.3], [5.38, 20.4], [5.38, 18.4], [5.05, 20.1], [5.7, 20.1]];
        petals.forEach(([u, z], i) => { if (k > 5 + i) faceY(eg, 0.45, u - 0.12, u + 0.12, z - 0.5, z + 0.5, i % 2 ? '#f28aa8' : '#ff9ec7'); });
        if (k > 11) faceY(eg, 0.45, 5.32, 5.44, 19.1, 19.7, '#ffd23f');
        if (k > 12) faceY(eg, 0.45, 4.75, 4.95, 21.3, 22.1, '#ffd23f');
      } else if (here === 'work') {
        faceY(eg, 0.45, 4.62, 6.18, 14.5, 22.6, '#141b2e');
        const cols = ['#8ecae6', '#ffb703', '#90be6d', '#f28482', '#cdb4db'];
        for (let i = 0; i < 5; i++) { const k = (Math.floor(now / 500) + i) % 9; faceY(eg, 0.45, 4.72 + (k % 3) * 0.1, 4.95 + ((k * 7) % 9) * 0.1, 21.2 - i * 1.5, 22 - i * 1.5, cols[k % cols.length]); }
        if (bob.music) bars.forEach((v, i) => faceY(eg, 0.45, 4.7 + i * 0.16, 4.82 + i * 0.16, 14.8, 15 + v * 4, '#7ae582'));
      } else if (bob.music && bob.cover) { // the song's cover on the screen, with a thin spectrum under it
        faceY(eg, 0.45, 4.62, 6.18, 14.5, 22.6, '#10142a');
        const A0 = P(4.85, 0.45, 22.2), B0 = P(5.95, 0.45, 22.2), C0 = P(4.85, 0.45, 16.6), iw = bob.cover.width, ih = bob.cover.height;
        eg.save(); eg.imageSmoothingEnabled = true;
        eg.transform((B0[0] - A0[0]) / iw, (B0[1] - A0[1]) / iw, (C0[0] - A0[0]) / ih, (C0[1] - A0[1]) / ih, A0[0], A0[1]);
        eg.drawImage(bob.cover, 0, 0); eg.restore();
        bars.forEach((v, i) => faceY(eg, 0.45, 4.7 + i * 0.165, 4.83 + i * 0.165, 14.8, 15 + v * 1.4, '#1ed760'));
      } else if (bob.music) {
        faceY(eg, 0.45, 4.62, 6.18, 14.5, 22.6, '#10142a');
        bars.forEach((v, i) => { const c2 = ['#ff595e', '#ff924c', '#ffca3a', '#c5ca30', '#8ac926', '#52a675', '#1982c4', '#4267ac', '#6a4c93'][i]; faceY(eg, 0.45, 4.7 + i * 0.165, 4.83 + i * 0.165, 15, 15.4 + v * 6.5, c2); });
      } else { const p = (now / 5000) % 1; faceY(eg, 0.45, 4.62, 6.18, 14.5, 22.6, '#16213a'); faceY(eg, 0.45, 4.75 + p * 1.2, 4.95 + p * 1.2, 17, 19, '#4cc9f0'); }
      if (here === 'game' && A && A.girl) { // a film: night sky + hearts floating up
        faceX(eg, 0.55, 5.82, 7.33, 8.5, 17.6, '#2b2140');
        for (let i = 0; i < 4; i++) { const z = 9 + ((now / 900 + i * 2.2) % 8); faceX(eg, 0.55, 6.0 + i * 0.32, 6.1 + i * 0.32, z, z + 0.6, '#ff8fb8'); }
      } else if (here === 'game') {
        faceX(eg, 0.55, 5.82, 7.33, 8.5, 17.6, '#2d6a4f'); faceX(eg, 0.55, 5.82, 7.33, 8.5, 10.5, '#40916c'); faceX(eg, 0.55, 6.55, 6.6, 8.5, 17.6, '#d8f3dc');
        const bx = 6.0 + ((Math.sin(now / 700) + 1) / 2) * 1.1; faceX(eg, 0.55, bx, bx + 0.1, 11 + Math.abs(Math.sin(now / 300)) * 4, 12 + Math.abs(Math.sin(now / 300)) * 4, '#ffffff');
        const p1 = 6.0 + Math.sin(now / 900) * 0.5; faceX(eg, 0.55, p1, p1 + 0.1, 12, 13.5, '#e63946'); const p2 = 6.9 + Math.sin(now / 800 + 1) * 0.4; faceX(eg, 0.55, p2, p2 + 0.1, 12, 13.5, '#457b9d');
      }

      // ---- the live layer (dimmed at night exactly like the wallpaper) ----
      for (const w of WINS) win(dg, w, ph, wx, now);
      { // clock hands (left wall: the viewer's right is -y there)
        const d = new Date(), cy = 3.95, cz = 34;
        const hand = (ang, len, col) => line(dg, P(0, cy, cz), P(0, cy - Math.sin(ang) * len * 0.125, cz + Math.cos(ang) * len), col);
        hand((((d.getHours() % 12) + d.getMinutes() / 60) / 12) * 6.283, 1.8, '#222222'); hand((d.getMinutes() / 60) * 6.283, 2.6, '#555555');
      }
      for (const x of [3.8, 6.45]) { // speakers bump with the beat
        const k = beat > 0.45 ? 1 : 0;
        box(dg, x, 0.25, 11.5, 0.5, 0.5, 6 + k, '#3a2f2a', { top: '#4a3c35' });
        faceY(dg, 0.75, x + 0.1 - k * 0.04, x + 0.4 + k * 0.04, 12.3 - k * 0.4, 15 + k * 0.4, '#1c1c1c');
        faceY(dg, 0.75, x + 0.18, x + 0.32, 13.2, 14.2, k ? '#7a7a7a' : '#4a4a4a'); faceY(dg, 0.75, x + 0.2, x + 0.3, 15.8 + k, 16.7 + k, '#5a5a5a');
        if (k) { const [sx, sy] = P(x + 0.25, 0.75, 13.7); dot(dg, sx - 4, sy, '#ffffff'); dot(dg, sx + 3, sy - 2, '#ffffff'); }
      }
      if (here === 'cook') {
        disc(dg, 12.03, 0.53, 0.2, 11.33, Math.floor(now / 150) % 2 ? '#ff6b35' : '#ffd23f');
        cyl(dg, 12.03, 0.53, 0.28, 11.6, 1.1, '#3a3a3a', '#f4d35e');
      }
      if (here === 'coffee' && t < 6000) { faceY(dg, 1.12, 13.82, 13.88, 12.5, 14, '#6f4518'); }
      if (here === 'fridge' && t > 1000) { // door open, light on
        faceY(dg, 1.5, 14.65, 15.85, 1, 21.3, '#fffbea'); for (const z of [7.5, 14.5]) faceY(dg, 1.5, 14.7, 15.8, z, z + 0.5, '#d9d2bf');
        faceY(dg, 1.5, 14.8, 15.1, 9, 12, '#e63946'); faceY(dg, 1.5, 15.2, 15.35, 9, 13, '#2a9d8f'); faceY(dg, 1.5, 15.4, 15.7, 15, 17, '#f4a261'); faceY(dg, 1.5, 14.8, 15.2, 15, 16.5, '#ffe66d');
      }
      if (here === 'bath') floor(dg, 0.4, 8.5, 2.55, 9.55, '#c4e8f4', 6.6);
      if (here === 'sink' && t > 800) line(dg, P(0.47, 11.55, 11.6), P(0.47, 11.55, 10.4), '#9fd8ef');
      if (here === 'water' && t > 500) { // a little green watering can in her hand, drops falling on the palm
        const [wx0, wy0] = P(h.pos[0], h.pos[1]);
        const cx = Math.round(wx0) + 4, cy = Math.round(wy0) - 12;
        xg.fillStyle = '#6aa86a'; xg.fillRect(cx, cy, 4, 3); xg.fillStyle = '#4f8a4f'; xg.fillRect(cx, cy + 2, 4, 1);
        line(xg, [cx + 4, cy + 1], [cx + 7, cy - 1], '#6aa86a');
        for (let i = 0; i < 3; i++) { const k = ((now / 420) + i / 3) % 1; dot(xg, cx + 8 + Math.round(k * 2), cy + Math.round(k * 7), '#7cc6ef'); }
      }

      // plants (sway), Bob, the dog and the ball, back to front, with furniture redrawn over whoever is behind it
      const sway = now / 1600;
      const items = PLANTS.map((p, i) => ({ fp: p.fp, draw: () => p.draw(dg, sway), hang: p.hang, front: p.front, clip: PATCH[i] }));
      { // wall / shelf things he won: nothing stands in front of them
        if (gifts.has('trophy')) { cyl(dg, 8.2, 0.45, 0.16, 12, 1.2, '#5b3b2a', '#7a5233'); const [a1, b1] = P(8.2, 0.45, 13.2); dg.fillStyle = '#f2b632'; dg.fillRect(a1 - 1, b1 - 2, 2, 2); dg.fillRect(a1 - 3, b1 - 7, 6, 5); dg.fillStyle = '#c98a1c'; dg.fillRect(a1 + 1, b1 - 7, 2, 5); dg.fillStyle = '#ffe9a0'; dg.fillRect(a1 - 2, b1 - 6, 1, 3); dg.fillStyle = '#f2b632'; dg.fillRect(a1 - 5, b1 - 6, 1, 3); dg.fillRect(a1 + 4, b1 - 6, 1, 3); if (Math.floor(now / 700) % 5 === 0) dot(xg, a1 - 2, b1 - 7, '#ffffff'); }
        if (gifts.has('neon')) { const on = Math.floor(now / 90) % 61 ? 1 : 0.35, star = []; for (let i = 0; i < 10; i++) { const an = (i / 10) * 6.283, r = i % 2 ? 0.42 : 1; star.push(P(0.03, 10.8 - Math.sin(an) * 0.72 * r, 38 + Math.cos(an) * 5.8 * r)); } xg.globalAlpha = on; star.forEach((q, i) => { const n = star[(i + 1) % 10]; line(xg, q, n, '#ffe45e'); }); const [nx, ny] = P(0.03, 10.8, 38), gr = xg.createRadialGradient(nx, ny, 1, nx, ny, 13); gr.addColorStop(0, 'rgba(255,228,94,.34)'); gr.addColorStop(1, 'rgba(255,228,94,0)'); xg.fillStyle = gr; xg.fillRect(nx - 13, ny - 13, 26, 26); xg.globalAlpha = 1; }
      }
      if (ph === 'day' && (now / 1000) % 95 < 26) { // a bird drops by on the windowsill
        const s2 = (now / 1000) % 95, land = Math.min(1, s2 / 1.2, (26 - s2) / 1.2), hop = Math.floor(s2 * 1.4) % 5, [a1, b1] = P(8.75 - hop * 0.09, 0.42, 15.6 + (1 - land) * 14), dn = Math.floor(s2 * 2.3) % 3 === 0 ? 1 : 0;
        dg.fillStyle = '#5b8fd0'; dg.fillRect(a1 - 1, b1 - 3, 4, 2); dg.fillRect(a1 - 2, b1 - 4 + dn, 2, 2); dot(dg, a1 + 3, b1 - 4, '#3d6fb6'); dot(dg, a1, b1 - 2, '#f3d9b0'); dot(dg, a1 - 3, b1 - 3 + dn, '#f2a33a'); if (land < 1 && Math.floor(now / 80) % 2) dg.fillRect(a1, b1 - 6, 2, 3);
      }
      if (here === 'dance' || (bob.music && !lying)) { const an = now / 260, q = P(7.46 + Math.cos(an) * 0.2, 5.27 + Math.sin(an) * 0.2, 7.5); dot(dg, q[0], q[1], '#8a8a95'); } // the record spins
      { // the robot vacuum
        const [a1, b1] = P(robot.pos[0], robot.pos[1]);
        items.push({ fp: [robot.pos[0] - 0.2, robot.pos[1] - 0.2, robot.pos[0] + 0.2, robot.pos[1] + 0.2], actor: { x: a1 - 5, y: b1 - 6, w: 11, h: 9 }, draw: () => { cyl(dg, robot.pos[0], robot.pos[1], 0.27, 0.2, 1.1, '#e9ebee', '#ffffff'); disc(dg, robot.pos[0], robot.pos[1], 0.12, 1.4, '#c9ced6'); dot(dg, a1, b1 - 2, robot.on ? (Math.floor(now / 300) % 2 ? '#30d158' : '#1e8f3c') : '#ff9f0a'); } });
        h.robotRect = { x: a1 - 5, y: b1 - 6, w: 11, h: 9 };
      }
      if (gifts.has('arcade')) items.push({ fp: GIFT_FP.arcade, draw: () => {
        const c1 = GR('#5b3fa8', '#e0679a'), y = 5.4;
        box(dg, 14.95, 4.65, 0, 0.8, 0.75, 22, c1); faceY(dg, y, 15.0, 15.7, 19, 21.4, '#ffd23f'); faceY(dg, y, 15.08, 15.62, 19.7, 20.7, '#e63946'); // title light
        faceY(dg, y, 15.03, 15.67, 11.5, 18.3, '#10142a'); box(dg, 14.95, 5.4, 9, 0.8, 0.3, 1.2, '#23242e'); pt(dg, 15.15, 5.55, 11, '#e63946'); pt(dg, 15.15, 5.55, 11.8, '#e63946'); pt(dg, 15.45, 5.6, 10.6, '#ffd23f'); pt(dg, 15.6, 5.6, 10.6, '#4cc9f0');
        faceY(dg, y, 15.15, 15.55, 3, 6, shade(c1, -0.35)); faceY(dg, y, 15.3, 15.4, 4, 5, '#ffd23f');
        // the game on it: a row of invaders and a ship
        const k = Math.floor(now / 420), ox = (k % 4) * 0.05; for (let r = 0; r < 2; r++) for (let i = 0; i < 4; i++) if (here !== 'arcade' || (k + i * 3 + r * 5) % 9) faceY(dg, y, 15.08 + ox + i * 0.12, 15.14 + ox + i * 0.12, 16.6 - r * 1.4, 17.3 - r * 1.4, r ? '#ff5d8f' : '#7ae582');
        const sx = 15.33 + Math.sin(now / 500) * 0.2; faceY(dg, y, sx - 0.05, sx + 0.05, 12, 12.7, '#ffffff'); faceY(dg, y, sx - 0.01, sx + 0.03, 12.8 + ((now / 90) % 3.4), 13.4 + ((now / 90) % 3.4), '#ffd23f');
      } });
      if (gifts.has('fish')) items.push({ fp: GIFT_FP.fish, draw: () => {
        box(dg, 6.6, 11.25, 0, 1.6, 0.6, 4, C.walnut, { top: '#3a2a20' }); faceY(dg, 11.85, 6.7, 7.35, 0.6, 3.4, C.wood); faceY(dg, 11.85, 7.45, 8.1, 0.6, 3.4, C.wood);
        box(dg, 6.65, 11.28, 4, 1.5, 0.54, 6, '#7ed0ee', { left: '#57b7e0', right: '#3f9cc9', top: '#c9f0fb', flat: true }); faceY(dg, 11.82, 6.65, 8.15, 4, 4.8, '#e9cf8e'); faceX(dg, 8.15, 11.28, 11.82, 4, 4.8, '#cdb06c');
        for (const [x, n] of [[6.85, 4], [7.9, 3]]) for (let z = 0; z < n; z++) pt(dg, x + Math.sin(now / 600 + z) * 0.05, 11.83, 5 + z, '#3f9a4a');
        for (let i = 0; i < 3; i++) { const w2 = now / (1500 + i * 420) + i * 2, x = 7.4 + Math.sin(w2) * 0.55, d2 = Math.cos(w2) > 0 ? 1 : -1, z = 5.8 + i * 1.2 + (here === 'fish' ? 0.8 : 0), [a1, b1] = P(x, 11.83, z), cc = ['#ff8c2b', '#ffd23f', '#ff5d8f'][i]; dg.fillStyle = cc; dg.fillRect(a1 - 1, b1 - 1, 3, 1); dot(dg, a1 - d2 * 2 + (d2 < 0 ? 1 : 0), b1 - 1, cc); }
        for (let i = 0; i < 2; i++) { const p = ((now / 1700) + i / 2) % 1; pt(dg, 7.65, 11.83, 5 + p * 4.5, '#ffffff'); }
      } });
      const guitar = (x, y) => { dg.fillStyle = '#8a4a1f'; dg.fillRect(x - 3, y - 3, 6, 5); dg.fillRect(x - 2, y - 6, 4, 3); dg.fillStyle = '#c9783a'; dg.fillRect(x - 2, y - 3, 4, 4); dg.fillRect(x - 1, y - 6, 2, 3); dg.fillStyle = '#3a1f10'; dg.fillRect(x - 1, y - 3, 2, 1); };
      if (gifts.has('guitar') && here !== 'guitar') items.push({ fp: GIFT_FP.guitar, draw: () => { const [a1, b1] = P(9.5, 2.28); line(dg, [a1 - 3, b1], [a1, b1 - 6], '#2a2a2a'); line(dg, [a1 + 3, b1], [a1, b1 - 6], '#2a2a2a'); guitar(a1, b1 - 2); dg.fillStyle = '#5b3b2a'; dg.fillRect(a1 - 1, b1 - 15, 1, 7); dg.fillRect(a1 - 1, b1 - 17, 2, 2); } });
      if (here === 'eat') { const [a1, b1] = P(11.1, 4.75, 7.9); dg.fillStyle = '#f4f1ea'; dg.fillRect(a1 - 3, b1 - 1, 6, 2); dg.fillStyle = '#f2d16b'; dg.fillRect(a1 - 2, b1 - 2, 4, 1); dot(dg, a1, b1 - 3, '#d1495b'); }
      let bobTop = 0, bobCenter = 0, bobBox = null;
      const lying = here === 'sleep';
      // Bob
      {
        const pose = h.arrived ? a.pose : 'walk';
        const zz = h.arrived && a.z ? a.z : 0;
        const [px, py] = P(h.pos[0], h.pos[1], zz);
        const opts = { back: h.face === 'b', frame: 'stand', blink: Boolean(o.blink), talk: o.talk || 0, phones: Boolean(bob.music), santa: XMAS() };
        if (pose === 'bath') opts.santa = false;
        let spr, x = px - 8, y = py - 24 - BOB_TOP, clipH = null; // x, y: his 16-wide box; the picture itself is wider
        const paused = h.busy && h.act !== 'talk' && !h.userGo && !h.arrived;
        if (pose === 'walk' && !paused) { opts.frame = 'walk'; opts.step = Math.floor((h.walked || 0) * 11) % 12; opts.look = opts.back ? 0 : 1; opts.talk = 0; } // 12 steps a cycle, tied to the distance so his feet don't slide
        if (pose === 'sit') { opts.frame = 'sit'; if (here === 'read') opts.book = true; if (here === 'eat' && Math.floor(now / 380) % 5 < 2) opts.talk = 1; if (here === 'guitar') opts.talk = Math.floor(now / 420) % 3 ? 0 : 0.5; y = py - 20 - BOB_TOP; }
        if (pose === 'stand') {
          if (here === 'coffee' && t > 6000) { opts.back = false; opts.mug = Math.floor(now / 2500) % 3 === 0 ? 'sip' : 'hand'; }
          if (here === 'fridge' && t > 4000) opts.back = false;
          if (here === 'play' && h.throwAt && now - h.throwAt < 350) opts.throw = true;
          if (here === 'gym' && t > 400) { const k = Math.floor(now / 420) % 2, set = Math.floor(t / 6000) % 3; if (set < 2) { opts.cheer = k === 1; y -= k ? 2 : 0; } else { opts.pose = 'crossed'; y += k; } }
          if (here === 'dance') { const k = Math.floor(now / 300); opts.pose = ['cheer', 'wave', 'cheer', 'drum'][Math.floor(k / 4) % 4]; opts.pt = (k % 2) * 220; h.flip = Math.floor(k / 2) % 2 === 0; y -= k % 2 ? 2 : 0; x += [0, 1, 0, -1][k % 4]; }
          if (here === 'arcade') { y -= Math.floor(now / 260) % 7 === 0 ? 1 : 0; if (t > 9000 && Math.floor(t / 1000) % 9 === 0) { opts.back = false; opts.cheer = true; } }
          if (here === 'fish') opts.pose = Math.floor(now / 700) % 2 ? 'wave' : null;
          if (here === 'talk' || (h.busy && !h.userGo)) { opts.back = false; opts.cheer = false; opts.pose = null; }
        }
        // goal! little hops + arms up, facing you
        if (h.cheerUntil > now && pose !== 'walk') { y -= Math.round(Math.abs(Math.sin((now - h.cheerAt) / 160)) * 4); opts.back = false; opts.cheer = true; }
        if (pose === 'bath') { opts.back = false; opts.blink = Math.floor(now / 3000) % 2 ? opts.blink : true; y = P(h.pos[0], h.pos[1], 6.6)[1] - 16 - BOB_TOP; clipH = 16 + BOB_TOP; }
        if (paused) opts.back = false;
        const flip = paused || here === 'talk' ? false : h.flip;
        if (!lying) {
          spr = bobSprite(A, opts);
          const w = spr.width / (spr.hi || 1), left = x - (w - 16) / 2;
          const drawIt = () => {
            if (clipH) { dg.save(); dg.beginPath(); dg.rect(Math.round(left), Math.round(y), w, clipH); dg.clip(); blit(dg, spr, left, y, flip); dg.restore(); }
            else { if (pose === 'walk' || pose === 'stand') disc(dg, h.pos[0], h.pos[1], 0.3, 0, 'rgba(30,16,8,.24)'); blit(dg, spr, left, y, flip); }
            if (here === 'guitar') { const gx0 = Math.round(px), gy0 = Math.round(py) - 1, s2 = Math.floor(now / 180) % 2; guitar(gx0 - 2, gy0); line(dg, [gx0 + 1, gy0 - 3], [gx0 + 9, gy0 - 8], '#5b3b2a'); dg.fillStyle = A.skin || '#d6a27a'; dg.fillRect(gx0 - 2, gy0 - 2 + s2, 2, 2); dg.fillRect(gx0 + 6, gy0 - 7, 2, 2); }
          };
          bobBox = { x: Math.round(x), y: Math.round(y) + BOB_TOP, w: 16, h: (clipH || spr.height / (spr.hi || 1)) - BOB_TOP };
          items.push({ fp: [h.pos[0] - 0.2, h.pos[1] - 0.2, h.pos[0] + 0.2, h.pos[1] + 0.2], draw: drawIt, actor: { ...bobBox, x: Math.round(left), w: Math.ceil(w) }, own: a?.own, front: [...(a?.front || []), ...(here === 'fridge' && t > 1000 ? ['fridgeDoor'] : [])] });
          bobTop = y + BOB_TOP; bobCenter = px;
        }
      }
      // the dog
      {
        const [px, py] = P(dog.pos[0], dog.pos[1], dog.inBed ? 1.6 : 0);
        const wagFast = dog.happy > 0 || dog.state === 'wait' || dog.pose === 'walk';
        const wag = Math.floor(now / (wagFast ? 110 : 420)) % 2;
        const dpose = ducks ? (dog.pose === 'walk' ? (wag ? 'walkA' : 'walkB') : dog.pose) : null;
        const spr = ducks ? duckSprite(dpose) : dogSprite(dog.pose, dog.pose === 'lie' && dog.state === 'bed' ? 0 : wag, dog.carry, dog.pose !== 'lie' && dog.state !== 'bed');
        const [ax, ay] = ducks ? duckAnchor(dpose) : DOG_ANCHOR[dog.pose];
        const hop = dog.happy > 0.6 ? -Math.round(Math.abs(Math.sin(now / 90)) * 2) : 0;
        const sw = spr.width / (spr.hi || 1), sh = spr.height / (spr.hi || 1);
        const x = dog.flip ? px - (sw - ax) : px - ax, y = py - ay + hop;
        const box2 = { x: Math.round(x), y: Math.round(y), w: sw, h: sh };
        items.push({ fp: [dog.pos[0] - 0.25, dog.pos[1] - 0.25, dog.pos[0] + 0.25, dog.pos[1] + 0.25], draw: () => blit(dg, spr, x, y, dog.flip), actor: box2, own: dog.inBed ? 'dogbed' : null });
        h.dogRect = box2;
      }
      if (ducks) { // the second duck waddles behind the first one, and sits next to her when she stops
        const d2 = duck2;
        if (!d2.pos) d2.pos = [dog.pos[0] + 0.5, dog.pos[1] + 0.35];
        const last = d2.trail[d2.trail.length - 1];
        if (!last || dist(last, dog.pos) > 0.05) d2.trail.push([...dog.pos]);
        if (d2.trail.length > 40) d2.trail.shift();
        let target = [dog.pos[0] + 0.5, dog.pos[1] + 0.35];
        if (dog.pose === 'walk') { for (let i = d2.trail.length - 1; i >= 0; i--) if (dist(d2.trail[i], dog.pos) >= 0.6) { target = d2.trail[i]; break; } }
        const was = [...d2.pos];
        d2.pos = [d2.pos[0] + (target[0] - d2.pos[0]) * 0.07, d2.pos[1] + (target[1] - d2.pos[1]) * 0.07];
        const moved = dist(was, d2.pos);
        if (moved > 0.002) d2.flip = (d2.pos[0] - d2.pos[1]) > (was[0] - was[1]);
        d2.pose = moved > 0.004 ? (Math.floor(now / 130) % 2 ? 'walkA' : 'walkB') : dog.pose === 'lie' ? 'lie' : 'sit';
        const [qx, qy] = P(d2.pos[0], d2.pos[1], dog.inBed ? 1.6 : 0);
        const spr2 = duckSprite(d2.pose), [ax2, ay2] = duckAnchor(d2.pose);
        const x2 = d2.flip ? qx - (spr2.width / (spr2.hi || 1) - ax2) : qx - ax2, y2 = qy - ay2;
        items.push({ fp: [d2.pos[0] - 0.2, d2.pos[1] - 0.2, d2.pos[0] + 0.2, d2.pos[1] + 0.2], draw: () => blit(dg, spr2, x2, y2, d2.flip) });
      }
      if (here === 'play' && (ball.st === 'fly' || ball.st === 'floor') && ball.pos) {
        const [bx, by] = P(ball.pos[0], ball.pos[1], ball.pos[2] || 0);
        items.push({ fp: [ball.pos[0] - 0.1, ball.pos[1] - 0.1, ball.pos[0] + 0.1, ball.pos[1] + 0.1], draw: () => { dg.fillStyle = ducks ? '#e2b872' : '#e63946'; dg.fillRect(Math.round(bx) - 1, Math.round(by) - 2, 2, 2); dot(dg, bx - 1, by - 2, ducks ? '#f6dca6' : '#ff8a8a'); if (ball.pos[2] > 2) dot(dg, P(ball.pos[0], ball.pos[1])[0], P(ball.pos[0], ball.pos[1])[1], 'rgba(0,0,0,.35)'); } });
      }
      // sort: A is behind B when A ends before B starts along x or y
      const behind = (A2, B2) => A2.fp[2] <= B2.fp[0] + 0.001 || A2.fp[3] <= B2.fp[1] + 0.001;
      const sorted = [], left = [...items];
      while (left.length) {
        let k = left.findIndex((it) => !left.some((o2) => o2 !== it && behind(o2, it) && !behind(it, o2)));
        if (k < 0) k = 0;
        sorted.push(left.splice(k, 1)[0]);
      }
      const OCC = FURN.filter((f) => f.occ);
      for (const it of sorted) {
        it.draw();
        if (it.clip && it.front) { dg.save(); dg.beginPath(); dg.rect(it.clip.x, it.clip.y, it.clip.w, it.clip.h); dg.clip(); for (const k of it.front) PIECES[k](dg); dg.restore(); }
        if (!it.actor) continue;
        const r = it.actor;
        // furniture standing in front of this actor (and overlapping him on screen) is painted over him again
        const p0 = [(it.fp[0] + it.fp[2]) / 2, (it.fp[1] + it.fp[3]) / 2];
        for (const f of OCC) {
          if (f.id === it.own) continue;
          if (!(p0[0] < f.fp[2] && p0[1] < f.fp[3])) continue;
          dg.save(); dg.beginPath(); dg.rect(r.x - 1, r.y - 1, r.w + 2, r.h + 2); dg.clip(); f.draw(dg, ph); dg.restore();
        }
        for (const k of it.front || []) PIECES[k](dg);
      }
      if (lying) { // asleep in bed: glasses on the nightstand, head on the pillow, the duvet over him
        if (A.hasGlasses !== false) { const gx = P(2.75, 0.55, 8.1); dg.fillStyle = '#5a5a5a'; dg.fillRect(gx[0], gx[1] - 1, 2, 1); dg.fillRect(gx[0] + 3, gx[1] - 1, 2, 1); dot(dg, gx[0] + 2, gx[1] - 1, '#5a5a5a'); }
        const hp = P(0.82, 0.95, 7.4), hs = sleepHead(A);
        const tilt = Math.sin(now / 900) > 0 ? 0 : 1; // breathing
        blit(dg, hs, hp[0] - hs.width / hs.hi / 2, hp[1] - 9 + tilt);
        const br = Math.sin(now / 900) > 0 ? 0.25 : 0; // breathing
        box(dg, 0.3, 1.3, 6, 1.6, 1.95, 2.2 + br, C.mustard, { edge: '#ebbd5c' }); box(dg, 0.5, 1.5, 8.2 + br, 1.1, 1.3, 0.6, '#e2b04e', { flat: true });
        line(dg, P(0.4, 1.35, 8.2), P(1.85, 1.35, 8.2), '#f0c768');
        bobTop = hp[1] - 14; bobCenter = hp[0] - 4; bobBox = { x: Math.round(hp[0] - 14), y: Math.round(hp[1] - 12), w: 26, h: 18 };
      }
      showerCurtain(dg, here === 'bath');
      light(dg, ph);

      // ---- effects that glow (not dimmed) ----
      if (ph !== 'day') for (const b of BULBS) { const tw = 0.65 + 0.35 * Math.sin(now / 600 + b.i * 1.7); xg.globalAlpha = 0.35 * tw; xg.fillStyle = b.c; xg.fillRect(b.p[0] - 1, b.p[1], 3, 3); xg.globalAlpha = 1; dot(xg, b.p[0], b.p[1] + 1, b.c); }
      if (wx) { // outside temperature on the little board by the window
        const txt = `${wx.temp}°`, icon = wx.sky === 'rain' || wx.sky === 'snow' ? 'rain' : wx.sky === 'cloud' || wx.sky === 'fog' ? 'cloud' : ph === 'night' ? 'moon' : 'sun';
        wallText(xg, [ICON[icon], ...[...txt].filter((ch) => FONT[ch]).map((ch) => [FONT[ch], '#9ef01a'])], SIGN.x0 + 0.3, SIGN.z1 - 2);
      }
      const zs = (x, y) => { for (let i = 0; i < 3; i++) { const p = ((now / 1600) + i / 3) % 1; xg.globalAlpha = 1 - p; glyph(xg, i % 2 ? ['1111', '..1.', '.1..', '1111'] : ['11111', '...1.', '..1..', '.1...', '11111'], x + p * 7 + i * 2, y - p * 12 - i * 2, '#ffffff'); } xg.globalAlpha = 1; };
      if (lying) zs(bobCenter + 8, bobTop + 6);
      if (dog.inBed && dog.pose === 'lie' && (here === 'sleep' || ph === 'night')) { const [dx2, dy2] = P(dog.pos[0], dog.pos[1], 6); xg.globalAlpha = 0.8; zs(dx2 + 2, dy2 - 2); }
      const note = ['..1.', '..11', '..1.', '111.', '11..'];
      if (here === 'bath') {
        for (let i = 0; i < 6; i++) { const p = ((now / 1800) + i / 6) % 1; const [bx, by] = P(0.8 + i * 0.3, 9.0, 7 + p * 9); xg.globalAlpha = 1 - p * 0.7; dot(xg, bx, by, '#ffffff'); dot(xg, bx + 1, by, '#d8f1ff'); dot(xg, bx, by - 1, '#d8f1ff'); }
        xg.globalAlpha = 1; if (Math.floor(now / 1200) % 2) glyph(xg, note, bobCenter + 7, bobTop + 1, '#ffe66d');
      }
      if (bob.music && !lying && here !== 'bath' && Math.floor(now / 1500) % 3 === 0) glyph(xg, note, bobCenter + 7, bobTop + 2, '#ffe66d');
      const steam = (x, y, z, sp = 800) => { for (let i = 0; i < 3; i++) { const p = ((now / sp) + i / 3) % 1; const [sx, sy] = P(x, y, z + p * 9); xg.globalAlpha = 0.7 * (1 - p); dot(xg, sx + Math.sin(p * 8 + i) * 1.5, sy, '#ffffff'); } xg.globalAlpha = 1; };
      if (here === 'cook') steam(12.03, 0.53, 13);
      if (here === 'eat') steam(11.1, 4.75, 9);
      if (here === 'dance' || here === 'guitar') for (let i = 0; i < 2; i++) { const p = ((now / 1900) + i / 2) % 1; xg.globalAlpha = 1 - p; glyph(xg, note, bobCenter + (i ? 9 : -12) + Math.sin(p * 6) * 2, bobTop + 8 - p * 13, i ? '#ffe66d' : '#7dd3fc'); xg.globalAlpha = 1; }
      if (here === 'gym' && t > 3000) for (let i = 0; i < 2; i++) { const p = ((now / 900) + i / 2) % 1; dot(xg, bobCenter + (i ? 9 : -9), bobTop + 3 + p * 6, '#bfe9ff'); }
      if (here === 'stars' && t > 1500) for (let i = 0; i < 3; i++) { const p = ((now / 2600) + i / 3) % 1; xg.globalAlpha = Math.sin(p * 3.14); const a1 = bobCenter - 14 + i * 6, b1 = bobTop - 5 - (i % 2) * 5; dot(xg, a1, b1, '#fff3b0'); dot(xg, a1 - 1, b1, '#ffe066'); dot(xg, a1 + 1, b1, '#ffe066'); dot(xg, a1, b1 - 1, '#ffe066'); dot(xg, a1, b1 + 1, '#ffe066'); xg.globalAlpha = 1; }
      if (here === 'fish') for (let i = 0; i < 3; i++) { const p = ((now / 1300) + i / 3) % 1; const [a1, b1] = P(7.2 + i * 0.2, 11.6, 14 - p * 5); dot(xg, a1, b1, '#d9843b'); }
      for (const [x, y, z] of [[3.25, 6.55, 5.2]]) { const [a1, b1] = P(x, y, z); dot(xg, a1, b1 - 1 - Math.floor(now / 170) % 2, '#ffd76b'); dot(xg, a1, b1, '#ff9f43'); } // the candle on the coffee table
      if (here === 'coffee') steam(13.85, 1.1, 13.5, 900);
      if (here === 'fridge' && t > 4000) { const s2 = Math.floor(now / 400) % 2; dot(xg, bobCenter + 6, bobTop + 15, '#7b3f00'); dot(xg, bobCenter + 7, bobTop + 15 + s2, '#7b3f00'); }
      if (here === 'sink' && t > 800) for (let i = 0; i < 3; i++) { const p = ((now / 500) + i / 3) % 1; const [sx, sy] = P(0.47, 11.55, 10.5 - p * 1.5); dot(xg, sx, sy, '#bfe9ff'); }
      if (dog.happy > 0.2) { const [hx2, hy2] = [h.dogRect.x + (dog.flip ? 14 : 3), h.dogRect.y - 3 - (1.2 - dog.happy) * 6]; glyph(xg, ['.1.1.', '11111', '.111.', '..1..'], hx2, hy2, '#ff5d73'); }

      // Christmas: snow falling around the house (only on the empty backdrop, never inside the room)
      if (XMAS()) {
        if (!snowMask || snowMaskKey !== bgKey) {
          const id = bgArt.getContext('2d').getImageData(0, 0, bgArt.width, bgArt.height).data; snowMask = new Uint8Array(AW * AH); snowMaskKey = bgKey;
          for (let y = 0; y < AH; y++) for (let x = 0; x < AW; x++) snowMask[y * AW + x] = id[((y * RES) * bgArt.width + x * RES) * 4 + 3] > 0 ? 1 : 0;
        }
        for (let i = 0; i < 90; i++) {
          const sp = 0.006 + (i % 5) * 0.0022, x0 = (i * 97.3) % AW, y = ((i * 53.1) + now * sp) % AH;
          const x = (x0 + Math.sin(now / 1400 + i) * 3 + AW) % AW;
          if (snowMask[Math.floor(y) * AW + Math.floor(x)]) continue;
          xg.globalAlpha = i % 3 ? 0.75 : 0.45; dot(xg, x, y, '#ffffff'); if (i % 7 === 0) dot(xg, x + 1, y, '#e8f2ff');
        }
        xg.globalAlpha = 1;
      }

      // ---- onto the screen ----
      c.save(); c.imageSmoothingEnabled = false;
      for (const r of PATCH) c.drawImage(bgArt, r.x * RES, r.y * RES, r.w * RES, r.h * RES, h.hx + r.x * u, h.hy + r.y * u, r.w * u, r.h * u);
      for (const cv of [emis, dyn, fx]) c.drawImage(cv, h.hx, h.hy, AW * u, AH * u);
      c.restore();

      // while you're talking to him the bubble stays put in the middle of the room
      let top = h.hy + bobTop * u, center = h.hx + bobCenter * u;
      if (h.act === 'talk') { const [tx, ty] = P(...ACTS.talk.spot); top = h.hy + (ty - 25) * u; center = h.hx + tx * u; }
      h.rect = bobBox ? { x: h.hx + bobBox.x * u, y: h.hy + bobBox.y * u, w: bobBox.w * u, h: bobBox.h * u } : null;
      if (h.said && now - h.saidAt < 3500 && !o.busy) o.pill(h.said, center, top - 30);
      return { top, center };
    }

    // clickable furniture (smallest first) + the dog
    const HITS = Object.entries(ACTS).filter(([, a]) => a.obj).map(([act, a]) => {
      const [x, y, z, w, d, hh] = a.obj, pts = [];
      for (const X of [x, x + w]) for (const Y of [y, y + d]) for (const Z of [z, z + hh]) pts.push(P(X, Y, Z));
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      const r = { act, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
      r.area = (r.x1 - r.x0) * (r.y1 - r.y0); return r;
    }).sort((p, q) => p.area - q.area);
    function hit(x, y) {
      if (!h.on) return null;
      const ax = (x - h.hx) / h.u, ay = (y - h.hy) / h.u, d = h.dogRect;
      if (d && ax >= d.x && ax <= d.x + d.w && ay >= d.y && ay <= d.y + d.h) return 'dog';
      const q = h.robotRect; if (q && ax >= q.x && ax <= q.x + q.w && ay >= q.y && ay <= q.y + q.h) return 'robot';
      return HITS.find((r) => has(r.act) && ax >= r.x0 && ax <= r.x1 && ay >= r.y0 && ay <= r.y1)?.act || null;
    }
    // our team scored: Bob cheers, then goes to throw the ball for بندق
    function celebrate(us = true) {
      const now = performance.now();
      if (!us) { h.said = 'ياااه...'; h.saidAt = now; return; }
      h.said = 'جووووول!'; h.saidAt = now; h.cheerAt = now; h.cheerUntil = now + 3500;
      dog.happy = 2; if (dog.pose === 'lie') dog.until = 0;
      setTimeout(() => { if (h.act !== 'play') go('play', performance.now(), true); }, 3600);
    }
    function goUser(act) {
      const now = performance.now();
      if (act === 'dog') { dog.happy = 1.5; if (dog.pose === 'lie') { dog.until = 0; } h.said = ducks ? 'بطوطة! بطبوط!' : 'بندق!'; h.saidAt = now; if (!(h.act === 'play')) go('play', now, true); return; }
      if (act === 'robot') { if (robot.on) robot.until = 0; else robot.next = 0; robot.path = []; h.said = robot.on ? 'ارجع مكانك يا مكنسة' : 'يلا نضّفي 🧹'; h.saidAt = now; return; }
      h.userGo = true; go(act, now, true);
    }

    return {
      h, dog, duck2, layout, step, setOn, attend, celebrate, hit, place, wallpaper, setGifts, robot, phase: phaseOf,
      drawBack() {}, drawBob, go: goUser,
      bobRect: () => h.rect || { x: -999, y: -999, w: 0, h: 0 },
      drawRoom, ART: { AW, AH, RES, mkArt }, findPath, ACTS, free,
      get on() { return h.on; }, get visible() { return h.on; },
    };
  }

  window.House = { create };
})();
