// Bob's and Noga's pixel-art sprite: big heads, big eyes, small bodies. Callers measure in the old 16x24 units
// (W/H/scale); the drawing itself is finer: 2.5 cells per unit, built from shapes lit from the top-left, with an
// outline in a darker tone of whatever it touches. Every look is drawn once and kept (CACHE), then just copied.
// Coloured from config.appearance (skin / hair / beard / glasses / clothes) and the jersey you pass.

const Sprite = (() => {
  const W = 16, H = 24;                 // logical size (callers use these with `scale`)
  const Q = 2.5, GW = 56, GH = 94;      // cells per unit, grid size
  const X = 28, TOP = 25;               // his middle, and the row that is y = 0 (the hat goes above it)
  const HW = 14, HH = 13, HY = 37;      // head: half width, half height, middle
  const SY = 51, WY = 64, FY = 82;      // shoulders, waist, feet

  // ---- colours ----
  const rgb = (c) => { if (Array.isArray(c)) return c; c = String(c); if (c[0] === '#') { if (c.length === 4) c = `#${[...c.slice(1)].map((q) => q + q).join('')}`; const n = parseInt(c.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; } return c.match(/\d+/g).slice(0, 3).map(Number); };
  const mix = (a, b, k) => { a = rgb(a); b = rgb(b); return a.map((v, i) => Math.round(v + (b[i] - v) * k)); };
  const ramp = (c) => [mix(c, [58, 28, 52], 0.5), mix(c, [58, 28, 52], 0.25), rgb(c), mix(c, [255, 244, 220], 0.28)]; // deep shade, shade, base, light
  const WHITE = [255, 255, 255], INK = [27, 18, 15];

  function grid() {
    const g = new Array(GW * GH).fill(null);
    const set = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && x < GW && y >= 0 && y < GH) g[y * GW + x] = c && rgb(c); };
    const row = (y, x0, x1, c) => { for (let x = Math.round(x0); x <= Math.round(x1); x++) set(x, y, c); };
    const rect = (x0, y0, x1, y1, c) => { for (let y = y0; y <= y1; y++) row(y, x0, x1, c); };
    const el = (cx, cy, rx, ry, r, n = 2) => { // a lit ellipse (n > 2: squarer)
      for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
        const u = (x - cx) / rx, v = (y - cy) / ry; if (Math.abs(u) ** n + Math.abs(v) ** n > 1) continue;
        const l = -(u * 0.62 + v * 0.78); set(x, y, r[l > 0.62 ? 3 : l > -0.42 ? 2 : l > -0.82 ? 1 : 0]);
      }
    };
    const slab = (y0, y1, L, R, r) => { // rows between two edges, light on the left, shade on the right. r: ramp, or (x) => ramp
      for (let y = Math.round(y0); y <= y1; y++) { const a = Math.round(L(y)), b = Math.round(R(y)); for (let x = a; x <= b; x++) { const k = (x - a) / Math.max(1, b - a), q = typeof r === 'function' ? r(x) : r; set(x, y, q[x === a ? 3 : k > 0.86 ? 0 : k > 0.68 ? 1 : 2]); } }
    };
    const limb = (x0, y0, x1, y1, w, r) => { // an arm / leg piece, w cells thick
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2)), flat = Math.abs(x1 - x0) > Math.abs(y1 - y0);
      for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * i / n, y = y0 + (y1 - y0) * i / n; for (let d = 0; d < w; d++) { const c = r[d === 0 ? 3 : d === w - 1 ? 1 : 2]; if (flat) set(x, Math.round(y - w / 2 + 0.01) + d, c); else set(Math.round(x - w / 2 + 0.01) + d, y, c); } }
    };
    const outline = (k) => { const s = g.slice(), at = (x, y) => (x >= 0 && x < GW && y >= 0 && y < GH ? s[y * GW + x] : null); for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) if (!s[y * GW + x]) { const n = at(x, y + 1) || at(x + 1, y) || at(x - 1, y) || at(x, y - 1); if (n) g[y * GW + x] = mix(n, [26, 14, 22], k); } };
    return { g, set, row, rect, el, slab, limb, outline, get: (x, y) => g[y * GW + x] };
  }

  // ---- one figure ----
  // opts: { frame:'stand'|'walkA'|'walkB'|'walk'|'sit' (walk: a real 12-step walk cycle, `step` 0..11, going to the picture's right, or left when `back`), look:-1..1, blink, jersey, mug:'hand'|'sip'|null, water (glass instead of mug),
  //         headphones, santa, back, book, noGlasses, pose: 'hips'|'crossed'|'pockets'|'thumbs'|'phone'|'wave'|'cheer'|'scratch'
  //         (arms; standing only), t: ms (animates wave / phone), nod: 0|1 (head bob), tear: 0..1, cross, crossGlow, angry, talk: 0..1, noStool }
  function figure(a, o) {
    const G = grid(), { set, row, rect, el, slab, limb } = G;
    const girl = Boolean(a.girl), pj = girl && o.santa, J = pj ? null : o.jersey; // Christmas: Noga wears pyjamas (hoodie, red plaid trousers)
    const walk = o.frame === 'walk', ph = ((o.step || 0) / 12) * Math.PI * 2, go = o.back ? -1 : 1;
    const sit = o.frame === 'sit', dy = sit ? 5 : walk ? Math.round((1 - Math.abs(Math.cos(ph))) * 1.6) : 0, sy = SY + dy, wy = WY + dy, hy = HY + dy + (o.nod ? 2 : 0), back = Boolean(o.back);
    const sw = girl ? 7.4 : 9, aw = girl ? 3 : 4;
    const skin = ramp(a.skin || '#d6a27a'), hb = mix(a.hair || '#241812', '#8a5a44', 0.15), hair = [mix(hb, '#140a08', 0.45), mix(hb, '#140a08', 0.2), hb, mix(hb, '#a06a4c', 0.32)];
    const beard = mix(a.beard || a.hair || '#241812', '#8a5a44', 0.1);
    const trim = ramp(J?.trim || a.inner || '#f7f7f7'), pants = ramp(pj ? '#c8102e' : a.pants || '#6e4a2c'), shoe = ramp(pj ? '#f3ede2' : a.shoes || '#3b2a20');
    const cols = (J?.colors || []).map(ramp), blazer = !girl && !J && a.outfit === 'blazer';
    const base = pj ? ramp('#33323d') : cols[0] || ramp(a.shirt || '#d8c39a');
    const cloth = J?.type === 'stripes' && cols.length > 1 ? (x) => cols[Math.floor((x - X + 61.5) / 3) % cols.length] : base;
    const dress = ramp(J?.dress || (J ? J.colors[0] : a.dress || a.shirt || '#f6f2ea')), pink = rgb(a.buttons || '#e79aaa');
    const sleeve = girl ? (pj ? base : J ? dress : ramp(mix(a.dress || '#f6f2ea', a.skin || '#e9b995', 0.22))) : base;
    const bare = J && !o.santa && !girl; // a football shirt has short sleeves

    // ---- legs ----
    const shoeAt = (x, y, s) => { el(x + s, y - 1, girl && !pj ? 2.6 : 4.5, girl && !pj ? 1.6 : 2.4, shoe, 3); if (!girl || pj) row(y + 1, x + s - 4, x + s + 4, shoe[0]); };
    // walking: each leg swings through (planted while it goes back, lifted with a bent knee while it comes forward)
    const swing = (s) => { const p = ph + (s > 0 ? 0 : Math.PI); return { f: Math.sin(p) * go, lift: Math.max(0, Math.cos(p)) }; };
    const legsOrder = swing(1).f * go > swing(-1).f * go ? [-1, 1] : [1, -1]; // the leg behind first
    if (walk && !(girl && !pj)) {
      const w = girl ? 3 : 3.2, sp = sw * 0.42;
      for (const s of legsOrder) {
        const { f, lift } = swing(s), far = s === -go, r = far ? [pants[0], pants[0], pants[1], pants[2]] : pants;
        const hx = X + s * sp, fx = X + s * sp * 0.75 + f * 5.6, fy = FY - Math.round(lift * 3.4) + Math.round(f * go * (back ? -0.8 : 0.8)), kx = (hx + fx) / 2 + go * (0.6 + lift * 2.4), ky = (wy + fy) / 2;
        const at = (y) => (y < ky ? hx + (kx - hx) * Math.max(0, (y - wy) / (ky - wy)) : kx + (fx - kx) * Math.min(1, (y - ky) / Math.max(1, fy - 3 - ky)));
        slab(wy, fy - 3, (y) => at(y) - w, (y) => at(y) + w, r); shoeAt(fx, fy, go * 1.2);
        for (let y = Math.round(wy) + 3; y <= fy - 3; y++) set(at(y) - go * w, y, r[0]);
      }
    } else if (girl && !pj) {
      const step = o.frame === 'walkA' ? 5 : o.frame === 'walkB' ? 2 : 3, foot = sit ? FY + 3 : FY;
      if (walk) for (const s of legsOrder) { const { f, lift } = swing(s), x = X + s * 2.4 + f * 4.6, y = foot - Math.round(lift * 2.6); slab(foot - 9, y - 1, (q) => x - 1.3 - f * Math.max(0, y - q) * 0.25, (q) => x + 1.3 - f * Math.max(0, y - q) * 0.25, skin); shoeAt(x, y + 1, go * 0.8); }
      else for (const s of [-1, 1]) { const x = X + s * step, up = o.frame === 'walkA' && s > 0 ? 1 : 0; slab(foot - 7, foot - 1 - up, () => x - 1.3, () => x + 1.3, skin); shoeAt(x, foot + 1 - up, s * 0.5); }
      const sway = walk ? -Math.cos(ph) * go * 1.7 : 0, hem = sit ? wy + 9 : FY - 5 + (walk ? dy - 1 : 0), fl = (y) => sw * 0.72 + (sit ? Math.min(6, (y - wy) * 1.3) : (y - wy) * (o.frame === 'walkA' ? 0.5 : 0.42));
      for (let y = wy; y <= hem; y++) { const w = fl(y); for (let x = Math.ceil(X - w); x <= X + w; x++) { const k = (x - X) / w, fold = Math.round((x - X) * ((sw * 1.1) / w) + 20) % 4 === 0 && y > wy + 2; set(x + sway * Math.max(0, (y - wy) / (hem - wy)), y, dress[k > 0.82 ? 0 : fold || k > 0.55 ? 1 : k < -0.7 ? 3 : 2]); } }
      for (let x = Math.ceil(X - fl(hem)); x <= X + fl(hem); x++) { if ((x + 100) % 3) set(x + sway, hem + 1, dress[x > X + 4 ? 1 : 2]); if ((x + 100) % 3 === 1) set(x + sway, hem - 1, mix(dress[1], skin[2], J ? 0.15 : 0.45)); } // scalloped lace
      if (sit) row(wy + 4, X - 6, X + 6, dress[1]); // lap
    } else {
      const w = girl ? 3 : 3.2, sp = sw * 0.42;
      if (sit) {
        for (const s of [-1, 1]) { const x = X + s * (sp + 1); slab(wy, wy + 6, () => x - w - 0.8, () => x + w + 0.8, pants); row(wy + 6, x - w, x + w, pants[1]); slab(wy + 7, FY, () => x - w + 0.4, () => x + w - 0.4, pants); shoeAt(x, FY + 3, s); }
        for (let y = wy + 2; y <= FY - 1; y++) set(X, y, pants[0]);
      } else {
        for (const s of [-1, 1]) {
          const end = o.frame === 'walkA' ? 6.5 : o.frame === 'walkB' ? 2.6 : sp, up = (o.frame === 'walkA' && s > 0) || (o.frame === 'walkB' && s < 0) ? 1 : 0, at = (y) => X + s * (sp + (end - sp) * Math.max(0, (y - wy) / (FY - 3 - wy)));
          slab(wy, FY - 3 - up, (y) => at(y) - w + (s > 0 ? 0.4 : 0), (y) => at(y) + w, pants); shoeAt(at(FY - 3), FY - up, s);
        }
        for (let y = wy + 2; y < (o.frame === 'walkA' ? wy + 6 : FY - 3); y++) set(X, y, pants[0]);
      }
      if (pj) for (let y = wy + 3; y < FY - 3 + dy; y += 4) for (let x = X - 14; x <= X + 14; x++) { const c = G.get(x, y); if (c && c[0] > 90 && c[1] < 90) set(x, y, mix(c, '#ffffff', 0.5)); }
    }

    // ---- hair behind her ----
    const by = sy + 7, curl = (x, y, r) => el(x, y, r, r, hair);
    if (girl && !back) {
      el(X, hy + 1, HW + 2, HH + 2, [hair[0], hair[0], hair[1], hair[1]], 2.4);
      for (let y = hy - HH * 0.45; y <= by; y += 2.6) { const t = Math.max(0, (hy - y) / HH), w = (HW + 0.6) * Math.sqrt(1 - t * t * 1.6) + Math.min(2.2, Math.max(0, y - hy) * 0.2) - (y > by - 3 ? 2 : 0); for (const s of [-1, 1]) curl(X + s * w, y + (s > 0 ? 1.2 : 0), 3.1); }
      for (const s of [-1, 1]) for (let y = hy; y <= by; y += 2.6) curl(X + s * (HW - 2), y, 3);
    }

    // ---- body ----
    const len = wy + (girl ? 0 : 3);
    if (girl) {
      const w = (y) => sw - 1.2 - Math.max(0, y - sy - 3) * (pj ? 0 : 0.22);
      slab(sy, wy + (pj ? 2 : 0), (y) => X - w(y), (y) => X + w(y), pj ? base : J ? cloth : dress);
      if (pj) { row(wy + 2, X - 6, X + 6, base[0]); if (!back) { for (let y = sy + 2; y <= sy + 5; y++) { set(X - 2, y, '#e8e2d6'); set(X + 2, y, '#e8e2d6'); } row(wy - 3, X - 4, X + 4, base[3]); set(X - 5, wy - 2, base[3]); set(X + 5, wy - 2, base[3]); } } else {
        row(wy, X - sw * 0.72, X + sw * 0.72, J ? trim[2] : pink);
        if (!back && !J) for (let y = sy + 3; y < wy; y += 2) set(X, y, pink);
      }
    } else {
      const hw = (y) => Math.min(sw, sw - 2.6 + (y - sy) * 1.3) - (y > sy + 8 ? Math.min(1, (y - sy - 8) * 0.2) : 0);
      slab(sy, len, (y) => X - hw(y), (y) => X + hw(y), cloth);
      if (back) { for (let y = sy + 3; y <= len; y++) if (blazer) set(X, y, base[1]); } else if (blazer) {
        const vb = sy + Math.round((len - sy) * 0.55);
        for (let y = sy; y <= vb; y++) { const w = (1 - (y - sy) / (vb - sy + 1)) * sw * 0.42; for (let x = Math.ceil(X - w); x <= X + w; x++) set(x, y, trim[x > X + w * 0.4 ? 1 : 2]); set(Math.floor(X - w), y, base[1]); set(Math.ceil(X + w), y, base[0]); set(Math.floor(X - w) - 1, y, base[3]); } // white shirt, lapels
        for (let y = vb; y <= len; y++) set(X, y, base[0]); set(X + 1, vb + 1, '#6b5640');
        row(sy + 5, X + 5, X + 7, '#5a3a2a'); set(X + 6, sy + 4, WHITE); // pocket square
        for (const s of [-1, 1]) row(len - 3, X + (s < 0 ? -7 : 3), X + (s < 0 ? -3 : 7), base[1]);
      } else { // shirt / jersey / Santa coat: collar, hem
        for (let i = -3; i <= 3; i++) set(X + i, sy + 1 + (Math.abs(i) < 2 ? 1 : 0), trim[2]);
        if (o.santa) { for (let y = sy + 2; y <= len; y++) row(y, X - 1, X + 1, trim[y % 3 ? 2 : 1]); row(wy - 1, X - 8, X + 8, '#2a1d1a'); rect(X - 1, wy - 2, X + 1, wy, '#d9b13b'); set(X, wy - 1, '#2a1d1a'); }
        row(len, X - 7, X + 7, o.santa ? trim[2] : base[1]);
      }
    }
    if (o.cross && !back) { // thin chain + small golden cross
      const c = o.crossGlow ? '#fff3a8' : '#ffd54a'; for (const s of [-1, 1]) { set(X + s * 3, sy + 1, '#c9a227'); set(X + s * 2, sy + 2, '#c9a227'); set(X + s, sy + 3, '#c9a227'); }
      for (let y = sy + 4; y <= sy + 8; y++) set(X, y, c); row(sy + 5, X - 1, X + 1, c);
    }

    // ---- arms ----
    const shX = sw + aw * (girl ? 0.1 : 0.3), F = girl ? 0.86 : 1, over = []; // `over`: arms that go in front of his face
    const arm = (s, ex, ey, hx, hy2, hand = true) => { // shoulder -> elbow -> wrist, offsets from his middle
      const x0 = X + s * (shX - 1), y0 = sy + 2, x1 = X + s * ex * F, y1 = sy + ey, x2 = X + s * hx * F, y2 = sy + hy2;
      const half = bare ? 0.75 : 1, mx = x0 + (x1 - x0) * half, my = y0 + (y1 - y0) * half;
      if (bare) { limb(mx, my, x1, y1, aw, skin); limb(x1, y1, x2, y2, aw - 1, skin); } else limb(x1, y1, x2, y2, aw, sleeve);
      limb(x0, y0, mx, my, aw, sleeve);
      if (!bare && (blazer || o.santa || girl)) { const d = Math.hypot(x2 - x1, y2 - y1) || 1; limb(x2, y2, x2 + (x2 - x1) / d * 0.6, y2 + (y2 - y1) / d * 0.6, aw, pj ? [base[0], base[0], base[1], base[1]] : girl ? dress : trim); }
      if (hand) { const d = Math.hypot(x2 - x1, y2 - y1) || 1; el(x2 + (x2 - x1) / d * 2, y2 + (y2 - y1) / d * 2, aw * 0.5 + 0.2, 2, skin); }
    };
    const hang = (s, sw2 = 0) => { arm(s, shX / F + 0.4, 8 - sw2 * 0.3, (shX + 1) / F + sw2 * 0.3, 14 - Math.abs(sw2)); for (let y = sy + 5; y < sy + 13; y++) if (!sw2) { const x = Math.round(X + s * (shX - aw * 0.5)); if (G.get(x, y)) set(x, y, sleeve[0]); } if (girl && !pj && !J) for (let y = sy + 4; y < sy + 13; y += 2) set(X + s * (shX + 0.4), y, dress[3]); };
    const stride = (s) => { const k = -swing(s).f; arm(s, shX / F + 0.2 + s * k * 1.6, 8, (shX + 0.4) / F + s * k * 4.6, 13.4 - Math.abs(k) * 1.2 - (k * go > 0 ? k * go * 1.6 : 0)); }; // arms go against the legs
    const pose = !back && !walk && !o.mug && !o.book && !sit ? o.pose : o.pose === 'cheer' ? 'cheer' : null, w2 = Math.floor((o.t || 0) / 220) % 2, front = [];
    const cup = (x, y) => { // coffee mug / glass of water
      for (let i = 0; i < 5; i++) for (let j = 0; j < 6; j++) set(x + i, y + j, o.water ? (j === 0 ? '#d9f1ff' : i === 0 ? '#8fd0fa' : '#5ab8f5') : j === 0 ? '#5b3a1e' : i === 4 ? '#d3ccbf' : i === 0 ? '#ffffff' : '#f4f1ea');
      if (!o.water) { row(y + 1, x + 5, x + 6, '#e8e3d8'); set(x + 6, y + 2, '#e8e3d8'); row(y + 3, x + 5, x + 6, '#e8e3d8'); }
    };
    if (o.book) front.push(() => { for (const s of [-1, 1]) arm(s, 11, 8, 6, 10); rect(X - 8, sy + 5, X + 8, sy + 12, a.girl ? '#8a4a6a' : '#264653'); rect(X - 7, sy + 6, X - 1, sy + 11, '#f4ecd8'); rect(X + 1, sy + 6, X + 7, sy + 11, '#f4ecd8'); for (let y = sy + 7; y <= sy + 10; y += 2) { row(y, X - 6, X - 2, '#c9bfa8'); row(y, X + 2, X + 6, '#c9bfa8'); } for (const s of [-1, 1]) el(X + s * 8, sy + 10, 1.8, 2, skin); });
    else if (o.mug) { hang(-1); if (back) { arm(1, 11, 8, 12, 9); cup(X + 12, sy + 9); } else if (o.mug === 'sip') over.push(() => { arm(1, 14 / F, 6, 10 / F, -3, false); cup(X + 1, hy + 6); el(X + 7, hy + 9, 2, 2.2, skin); }); else front.push(() => { arm(1, 12, 9, 12.5, 11, false); cup(X + 11, sy + 8); el(X + 12, sy + 13, 2, 1.8, skin); }); } else if (pose === 'hips') for (const s of [-1, 1]) arm(s, 15.5, 8, 9, 12);
    else if (pose === 'crossed') front.push(() => { for (const s of [-1, 1]) limb(X + s * (shX - 1), sy + 2, X + s * (shX + 0.5), sy + 8, aw, sleeve); limb(X + shX, sy + 10, X - shX + 3, sy + 8, aw, sleeve); limb(X - shX, sy + 9, X + shX - 4, sy + 7, aw, sleeve); row(sy + 10, X - shX + 2, X + 2, sleeve[0]); el(X + shX - 3, sy + 6, 2, 1.8, skin); el(X - shX + 1.5, sy + 10.5, 1.8, 1.6, skin); });
    else if (pose === 'drum') front.push(() => { for (const s of [-1, 1]) arm(s, 13, 7, 7, (s < 0) === Boolean(w2) ? 7 : 12); });
    else if (pose === 'pockets') for (const s of [-1, 1]) { arm(s, 13, 8, 8.6, 14, false); row(wy + 3, X + s * 7 * F - 2, X + s * 7 * F + 2, (girl && !pj ? dress : pants)[0]); }
    else if (pose === 'thumbs') front.push(() => { for (const s of [-1, 1]) { arm(s, 13, 9, 9.5, 6, false); el(X + s * 8 * F, sy + 5, 2.2, 2, skin); limb(X + s * 8 * F, sy + 1, X + s * 8 * F, sy + 3, 2, skin); } });
    else if (pose === 'phone') { hang(-1); front.push(() => { arm(1, 12, 9, 5, 9); rect(X - 1, sy + 3, X + 3, sy + 10, '#1b1b22'); for (let y = sy + 4; y <= sy + 9; y++) row(y, X, X + 2, (Math.floor((o.t || 0) / 700) + y) % 3 ? '#7fb3ff' : '#cfe3ff'); el(X + 4, sy + 9, 1.8, 2, skin); }); } else if (pose === 'wave' || pose === 'cheer') {
      const up = (s) => { arm(s, 15 / F, 1, (18 + w2) / F, -5, false); const x = X + s * (19 + w2); el(x, sy - 8, 2.4, 2.4, skin); for (const d of [-2, 0, 2]) set(x + d, sy - 11, skin[2]); };
      if (pose === 'wave') { hang(-1); over.push(() => up(1)); } else over.push(() => { up(-1); up(1); });
    } else if (pose === 'scratch') { hang(-1); over.push(() => { arm(1, 18 / F, -3, 16.5 / F, -14, false); el(X + 13.5 - w2, hy - 6, 2.6, 2.2, skin); set(X + 10.5 - w2, hy - 7, skin[2]); set(X + 10.5 - w2, hy - 5, skin[2]); }); } else if (walk) { stride(-go); stride(go); } else { const k = o.frame === 'walkA' ? 2 : o.frame === 'walkB' ? -2 : 0; hang(-1, k); hang(1, -k); }
    front.forEach((f) => f());

    // ---- head ----
    slab(hy + HH - 3, sy + (back ? 0 : 1), () => X - (girl ? 1.8 : 2.6), () => X + (girl ? 1.8 : 2.6), [skin[0], skin[0], skin[1], skin[1]]); // neck
    if (girl && !back && !pj) for (let i = -3; i <= 3; i++) set(X + i, sy + 1 - (Math.abs(i) > 2 ? 1 : 0), (J ? trim : dress)[i % 2 ? 3 : 1]); // lace neckline
    if (!girl) for (const s of [-1, 1]) { el(X + s * (HW + 0.4), hy + 1.5, 2, 2.8, skin); set(X + s * (HW + 0.6), hy + 1.5, skin[0]); }
    if (back) {
      if (girl) { el(X, hy, HW + 1.6, HH + 2, hair); let n = 0; for (let y = hy - 3; y <= by + 2; y += 3) { const t = Math.max(0, (y - by + 6) / 8), w = (HW + 1) * Math.sqrt(1 - t * t * 0.55); for (let i = -4; i <= 4; i++) curl(X + (i / 4) * w, y + ((i + n) % 2 ? 1.5 : 0), 2.7 + ((i * 3 + n * 5) % 3) * 0.25); n++; } } else {
        el(X, hy, HW, HH, skin, 2.6);
        for (let y = hy - HH - 2; y <= hy + 8; y++) for (let x = X - HW - 1; x <= X + HW + 1; x++) { const u = (x - X) / (HW + 0.9), v = (y - hy) / (HH + 1.6); if (Math.abs(u) ** 2.5 + Math.abs(v) ** 2.5 > 1 || (y > hy + 3 && Math.abs(x - X) > HW - 1 - (y - hy - 3) * 0.7)) continue; const l = -(u * 0.6 + v * 0.8); set(x, y, y > hy + 6 ? mix(hair[1], skin[1], 0.4) : hair[(x * 3 + y * 5) % 17 === 0 ? 3 : l > 0.8 ? 3 : l > 0 ? 2 : 1]); }
      }
    } else if (girl) nogaFace(); else bobFace();

    function eyes(L, R, y, w, h) { // same step for both, so he never looks cross-eyed
      const lx = Math.round(o.look || 0) * (girl ? 1 : 2);
      for (const x0 of [L, R]) { rect(x0 + lx, y, x0 + lx + w - 1, y + h - 1, INK); if (girl) row(y + h - 1, x0 + lx, x0 + lx + w - 1, '#6b3d2a'); set(x0 + lx, y, WHITE); if (girl) set(x0 + lx + w - 1, y + h - 2, mix(INK, WHITE, 0.45)); }
    }
    function mouth(y, m, lip) {
      if (o.angry) { row(y, X - m + 2, X + m - 2, '#5a2a22'); set(X - m + 1, y + 1, '#5a2a22'); set(X + m - 1, y + 1, '#5a2a22'); return; }
      if (o.talk > 0.1) { row(y, X - m + 1, X + m - 1, WHITE); const n = o.talk > 0.45 ? 3 : 1; for (let i = 1; i <= n; i++) row(y + i, X - m + 1 + (i > 1 ? 1 : 0), X + m - 1 - (i > 1 ? 1 : 0), i === 3 ? '#c4545a' : '#3a1a14'); return; }
      row(y, X - m + 1, X + m - 1, WHITE); row(y + 1, X - m + 2, X + m - 2, lip);
    }
    function bobFace() {
      el(X, hy, HW, HH, skin, 2.6);
      const inside = (x, y) => Math.abs((x - X) / HW) ** 2.5 + Math.abs((y - hy) / HH) ** 2.5 <= 1;
      if (a.hasBeard !== false) for (let y = hy; y <= hy + HH; y++) for (let x = X - HW; x <= X + HW; x++) if (inside(x, y)) { const u = Math.abs(x - X) / HW, v = (y - hy) / HH; if (v > 0.62 || (u > 0.8 && v > 0.12)) set(x, y, mix(skin[x > X + HW * 0.45 ? 1 : 2], beard, x > X + HW * 0.45 ? 0.5 : 0.38)); } // stubble
      for (let y = hy - HH - 2; y <= hy; y++) for (let x = X - HW - 1; x <= X + HW + 1; x++) { // short hair, thinning on top
        const u = (x - X) / (HW + 0.9), v = (y - hy) / (HH + 1.6); if (Math.abs(u) ** 2.5 + Math.abs(v) ** 2.5 > 1) continue;
        const side = Math.abs(x - X) > HW - 1.8 && y < hy - 0.5; if (!(y < hy - HH * 0.56 - Math.sin((x - X + HW) / (2 * HW) * 3) * 1.4 || side)) continue;
        const l = -(u * 0.6 + v * 0.8); let c = hair[l > 0.86 ? 3 : l > 0.35 ? 2 : 1]; if (!side && Math.abs(u) < 0.45 && v > -0.86) c = mix(hair[2], skin[2], (x * 2 + y) % 5 === 0 ? 0.38 : 0.12); set(x, y, c);
      }
      const ey = hy - 1, ex = 6, gw = 4, gh = 4, glasses = a.hasGlasses && !o.noGlasses, GL = mix(a.glasses || '#5a5a5a', '#2a1410', 0.45);
      for (const s of [-1, 1]) { const cx = X + s * ex;
        for (let y = -gh; y <= gh; y++) for (let x = -gw; x <= gw; x++) { const e = Math.abs(x) === gw || Math.abs(y) === gh; if (Math.abs(x) === gw && Math.abs(y) === gh) continue; if (glasses) set(cx + x, ey + y, e ? GL : mix(skin[3], WHITE, 0.22)); else if (Math.abs(x) < 3 && Math.abs(y) < 3 && !o.blink) set(cx + x, ey + y, mix(skin[3], WHITE, 0.4)); }
        for (let x = -3; x <= 3; x++) set(cx + x, ey - gh - 2 + (o.angry ? Math.round(-s * x * 0.5) + 1 : 0), hair[1]); // brows
        if (o.blink) { row(ey + 1, cx - 2, cx + 2, hair[1]); set(cx - 3, ey, hair[1]); set(cx + 3, ey, hair[1]); }
        if (glasses) row(ey - 1, s < 0 ? X - HW + 1 : cx + gw, s < 0 ? cx - gw : X + HW - 1, GL); }
      if (glasses) row(ey - 1, X - ex + gw, X + ex - gw, GL);
      if (!o.blink) eyes(X - 7, X + 6, ey - 2, 2, 4);
      const ny = ey + gh + 1, m = 5; set(X, ny - 1, skin[3]); set(X - 1, ny, skin[1]); set(X, ny, skin[2]); set(X + 1, ny, skin[1]);
      for (const s of [-1, 1]) for (const d of [2, 3]) set(X + s * (ex + d), ny, mix(skin[2], [226, 120, 96], 0.35)); // cheeks
      if (a.hasMustache !== false) { row(ny + 1, X - m + 1, X + m - 1, beard); row(ny + 2, X - m, X + m, mix(beard, '#140a08', 0.3)); set(X - m - 1, ny + 3, beard); set(X + m + 1, ny + 3, beard); row(ny + 1, X - m + 2, X - 2, mix(beard, '#a06a4c', 0.35)); }
      mouth(ny + 3, m, '#8c3a38');
    }
    function nogaFace() {
      for (const s of [-1, 1]) for (let y = hy + HH - 1; y <= by + 1; y += 2.4) el(X + s * (sw + 1.2), y, 2.4, 2.2, hair); // locks over the shoulders
      el(X, hy + 0.8, HW - 1.2, HH - 0.6, skin, 2.2);
      for (let y = hy - HH - 2; y <= hy + 6; y++) for (let x = X - HW - 2; x <= X + HW + 2; x++) { // side part, sweeping down both sides
        const u = (x - X) / (HW + 1.6), v = (y - hy) / (HH + 2); if (u * u + v * v > 1) continue;
        const d = x - (X + 2); if (y >= hy - HH * 0.72 + Math.abs(d) ** 1.65 * (d < 0 ? 0.105 : 0.2) * (9 / HW)) continue;
        const l = -(u * 0.6 + v * 0.8), wave = (x + Math.round(y * 1.3) + 40) % 5 === 0; set(x, y, hair[l > 0.72 && wave ? 3 : wave ? 1 : 2]);
      }
      for (const s of [-1, 1]) for (let y = hy - HH * 0.25; y <= hy + HH * 0.8; y += 2.4) el(X + s * (HW - 0.1), y, 2, 1.9, hair);
      for (let x = -HW + 4; x <= 1; x++) set(X + x, hy - HH + 1 + Math.round((x + 2) ** 2 * 0.045), mix(hair[3], '#a06a4c', 0.45)); // shine
      const y0 = hy - 2, L = X - 6, R = X + 4;
      if (o.blink) for (const x0 of [L, R]) { row(y0 + 3, x0, x0 + 2, INK); set(x0 - 1, y0 + 2, INK); set(x0 + 3, y0 + 2, INK); } else { eyes(L, R, y0, 3, 5); set(L - 1, y0, INK); set(L - 2, y0 - 1, INK); set(R + 3, y0, INK); set(R + 4, y0 - 1, INK); }
      for (let i = 0; i < 3; i++) { set(L + i, y0 - 3 + (o.angry ? i - 1 : 0), hair[2]); set(R + i, y0 - 3 + (o.angry ? 1 - i : 0), hair[2]); }
      const bl = mix(skin[2], a.blush || '#f0787d', a.blush ? 0.8 : 0.45); row(y0 + 6, L - 1, L + 1, bl); row(y0 + 6, R + 1, R + 3, bl);
      set(X, y0 + 6, skin[1]); if (!o.angry) { set(X - 3, y0 + 8, '#a8454f'); set(X + 3, y0 + 8, '#a8454f'); } mouth(y0 + 8, 3, a.lips || '#c9606a'); if (!o.angry && !(o.talk > 0.1)) row(y0 + 9, X - 2, X + 2, a.lips || '#c9606a');
    }

    // ---- gifts he won in the games (a.wear, see play.js) ----
    const wr = a.wear || {}, hb0 = hy - 9, HF = girl ? 15 : 14;
    if (wr.neck === 'scarf') { const r = ramp('#2f8f83'); for (let y = 0; y < 4; y++) for (let x = -9; x <= 9; x++) set(X + x, sy - 1 + y, r[y === 3 ? 0 : (x + 40) % 5 < 2 ? 3 : 2]); if (!back) { slab(sy + 3, sy + 11, () => X + 3, () => X + 7, r); row(sy + 7, X + 3, X + 7, r[3]); row(sy + 10, X + 3, X + 7, r[3]); } }
    else if (wr.neck === 'bowtie' && !back) { const r = ramp('#d6335c'); for (const s of [-1, 1]) for (let i = 1; i <= 4; i++) for (let y = -Math.ceil(i / 2) - 1; y <= Math.ceil(i / 2) + 1; y++) set(X + s * i, sy + 2 + y, r[s < 0 && y < 0 ? 3 : y > 1 ? 1 : 2]); rect(X - 1, sy + 1, X + 1, sy + 3, r[1]); }
    else if (wr.neck === 'medal' && !back) { for (let i = 0; i < 7; i++) for (const s of [-1, 1]) { set(X + s * (7 - i), sy + 1 + i, i % 2 ? '#3d6fb6' : '#5f90d6'); set(X + s * (6 - i), sy + 1 + i, '#f4f6f8'); } el(X, sy + 10, 3, 3, ramp('#f2b632')); set(X, sy + 10, '#fff3b0'); set(X, sy + 9, '#fff3b0'); }
    if (wr.face === 'shades' && !back) { const y0 = hy - (girl ? 3 : 4), c = girl ? [-5, 5] : [-6, 6]; row(y0 + 1, X - HW + 1, X + HW - 1, INK); for (const q of c) { rect(X + q - 4, y0, X + q + 4, y0 + 5, '#16161d'); row(y0 + 6, X + q - 3, X + q + 3, '#16161d'); set(X + q - 2, y0 + 2, '#8fa3d8'); set(X + q - 3, y0 + 3, '#8fa3d8'); set(X + q - 1, y0 + 1, '#5a6a9c'); } }
    if (wr.hat === 'beanie') { const r = ramp('#3d6fb6'); for (let y = 0; y <= 9; y++) { const w = HF * Math.sqrt(1 - (y / 10.5) ** 2); slab(hb0 - 1 - y, hb0 - 1 - y, () => X - w, () => X + w, r); for (let x = -12; x <= 12; x += 4) if (Math.abs(x) < w - 1) set(X + x, hb0 - 1 - y, r[1]); } for (let y = hb0; y <= hb0 + 3; y++) for (let x = -HF - 1; x <= HF + 1; x++) set(X + x, y, ramp('#f2efe6')[x % 3 ? 2 : 1]); el(X, hb0 - 11, 3, 2.6, ramp('#f2efe6')); }
    else if (wr.hat === 'cap') { const r = ramp('#d6382f'); for (let y = 0; y <= 8; y++) { const w = HF * Math.sqrt(1 - (y / 9.5) ** 2); slab(hb0 + 1 - y, hb0 + 1 - y, () => X - w, () => X + w, r); } if (!back) { rect(X - 3, hb0 - 5, X + 3, hb0 - 1, WHITE); set(X, hb0 - 3, r[2]); set(X, hb0 - 4, r[2]); rect(X - 6, hb0 + 1, X + HF + 7, hb0 + 2, r[1]); row(hb0 + 3, X - 3, X + HF + 5, r[0]); } set(X, hb0 - 8, r[0]); }
    else if (wr.hat === 'crown') { const r = ramp('#f2b632'); for (let y = 0; y < 8; y++) for (let x = -12; x <= 12; x++) { const spike = Math.abs(((x + 12) % 8) - 4); if (y > 3 && spike > 4 - (8 - y) + 0 && y > 7 - (4 - spike)) continue; if (y > 3 && (4 - spike) < y - 3) continue; set(X + x, hb0 + 1 - y, r[x < -8 ? 3 : x > 7 ? 1 : 2]); } for (const [x, c] of [[-8, '#e5484d'], [0, '#3d8bfd'], [8, '#30a46c']]) { rect(X + x - 1, hb0 - 1, X + x, hb0, c); } row(hb0 + 1, X - 12, X + 12, r[1]); }
    else if (wr.hat === 'tophat') { const r = ramp('#2b2c38'); slab(hb0 - 14, hb0, () => X - 10, () => X + 10, r); rect(X - 10, hb0 - 4, X + 10, hb0 - 2, '#c8102e'); for (let y = hb0 + 1; y <= hb0 + 2; y++) row(y, X - HF - 3, X + HF + 3, r[y === hb0 + 1 ? 3 : 0]); }
    // ---- on the head: Santa hat, headphones ----
    if (o.santa && !wr.hat) {
      const red = ramp('#c8102e'), fur = ramp('#f6f6f6'), b = hy - 9, half = girl ? 15 : 14;
      for (let y = 0; y <= 11; y++) { const w = half * (1 - (y / 12) ** 1.5), lean = y * y * 0.09; slab(b - 1 - y, b - 1 - y, () => X - w + lean, () => X + w * 0.9 + lean, red); }
      limb(X + 11, b - 11, X + 17, b - 6, 4, red); el(X + 18, b - 3, 3, 3, fur);
      for (let y = b; y <= b + 3; y++) for (let x = X - half - 1 + (y === b || y === b + 3 ? 1 : 0); x <= X + half + 1 - (y === b || y === b + 3 ? 1 : 0); x++) set(x, y, fur[y === b + 3 ? 1 : (x + y) % 4 ? 2 : 3]);
    }
    if (o.headphones) {
      const hw = HW + (girl ? 2.5 : 1.5); if (!o.santa && !wr.hat) for (let x = -hw; x <= hw; x += 0.4) { const y = hy - 1 - Math.sqrt(Math.max(0, 1 - (x / hw) ** 2)) * (HH + 2); set(X + x, y, '#3a3a40'); set(X + x, y - 1, '#222226'); }
      for (const s of [-1, 1]) { const x = X + s * (hw - 0.5); el(x, hy + 1, 3, 5, ramp('#e63946'), 3); el(x + s * 1.5, hy + 1, 1, 3, ramp('#8e1b25'), 3); }
    }
    if (o.tear && !back) { const y = hy + 3 + Math.round(o.tear * 7); set(X - 7, y, '#a8dcff'); rect(X - 8, y + 1, X - 7, y + 2, '#6ec6ff'); }
    over.forEach((f) => f());
    G.outline(0.66);
    if (sit && !o.noStool) { // stool, behind him
      const put = (x0, y0, x1, y1, c) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (!G.get(x, y)) set(x, y, c); };
      put(X - 13, 77, X + 13, 80, '#8b5a2b'); put(X - 12, 81, X - 10, 89, '#6b4220'); put(X + 10, 81, X + 12, 89, '#6b4220');
    }
    return G.g;
  }

  const CACHE = new Map();
  function image(a, opts) {
    const o = { ...opts }; delete o.scale;
    if (o.pose !== 'wave' && o.pose !== 'cheer' && o.pose !== 'phone' && o.pose !== 'scratch' && o.pose !== 'drum') delete o.t; else o.t = o.pose === 'phone' ? (Math.floor((o.t || 0) / 700) % 3) * 700 : (Math.floor((o.t || 0) / 220) % 2) * 220;
    if (o.tear) o.tear = Math.ceil(o.tear * 8) / 8;
    o.talk = o.talk > 0.45 ? 1 : o.talk > 0.1 ? 0.3 : 0;
    const { scale, _note, ...look } = a, key = JSON.stringify([look, o]);
    let cv = CACHE.get(key);
    if (cv) return cv;
    const g = figure(a, o);
    cv = document.createElement('canvas'); cv.width = GW; cv.height = GH;
    const c = cv.getContext('2d'), id = c.createImageData(GW, GH);
    g.forEach((p, i) => { if (p) { id.data.set(p, i * 4); id.data[i * 4 + 3] = 255; } });
    c.putImageData(id, 0, 0);
    if (CACHE.size > 300) CACHE.delete(CACHE.keys().next().value);
    CACHE.set(key, cv);
    return cv;
  }

  function draw(ctx, x, y, a, opts = {}) {
    const s = opts.scale || a.scale || 4, k = s / Q, smooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(image(a, opts), x + 8 * s - X * k, y - TOP * k, GW * k, GH * k);
    ctx.imageSmoothingEnabled = smooth;
    return { w: W * s, h: (H + (opts.frame === 'sit' ? 2 : 0)) * s };
  }

  // Small CRT TV showing the live score.
  function tv(ctx, x, y, w, h, m) {
    ctx.fillStyle = '#3d3d3d'; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#222'; ctx.fillRect(x + 4, y + 4, w - 8, h - 8);
    ctx.fillStyle = '#0d2b18'; ctx.fillRect(x + 6, y + 6, w - 12, h - 12);
    ctx.fillStyle = '#5a3d22'; ctx.fillRect(x + w * 0.2, y + h, w * 0.6, 6); // stand
    ctx.fillRect(x + w * 0.25, y + h + 6, 4, 14); ctx.fillRect(x + w * 0.75 - 4, y + h + 6, 4, 14);
    ctx.strokeStyle = '#555'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x + w / 2, y); ctx.lineTo(x + w / 2 - 14, y - 16); ctx.moveTo(x + w / 2, y); ctx.lineTo(x + w / 2 + 14, y - 14); ctx.stroke();
    if (!m) return;
    ctx.textAlign = 'center'; ctx.direction = 'ltr';
    ctx.fillStyle = '#d7ffd9'; ctx.font = 'bold 13px Consolas, monospace';
    ctx.fillText(`${m.homeShort || ''}  ${m.awayShort || ''}`, x + w / 2, y + 22);
    ctx.fillStyle = '#ffffff'; ctx.font = 'bold 20px Consolas, monospace';
    ctx.fillText(`${m.homeScore ?? 0} - ${m.awayScore ?? 0}`, x + w / 2, y + 44);
    ctx.fillStyle = m.state === 'in' ? '#ffdf5d' : '#9fd8a5'; ctx.font = 'bold 12px Consolas, monospace';
    ctx.fillText(m.state === 'pre' ? 'SOON' : m.state === 'post' ? 'FT' : (m.clock || 'LIVE'), x + w / 2, y + h - 12);
    // scanlines
    ctx.fillStyle = 'rgba(0,0,0,.18)';
    for (let i = y + 6; i < y + h - 6; i += 3) ctx.fillRect(x + 6, i, w - 12, 1);
  }

  return { draw, tv, W, H };
})();
