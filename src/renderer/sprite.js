// Bob's pixel-art sprite. Drawn on a 32x48 grid (half-size pixels) but measured in the old 16x24 units,
// so callers keep using W/H/scale exactly as before. Coloured at draw time from config.appearance
// (jersey / shirt / hair / beard can change live). Light comes from the top-left: every shape gets a
// lit edge, a shaded edge and an outline in a darker tone of its own colour.
/* exported Sprite */
const Sprite = (() => {
  const W = 16, H = 24;   // logical size (callers use these with `scale`)
  const GW = 32;          // drawing grid width (48 rows tall)

  // Each part is { row: [[x0, x1, ch], ...] }. Letters are looked up in the palette below.
  // Bob: tall and slim, short dark hair thinning on top, ears, thin glasses (G),
  // thick black mustache (B) over a big smile (W teeth, M mouth), dark stubble (b), nose shade (N);
  // beige blazer (T/t) buttoned once (Z) over a white shirt (R), dark pocket square (X), black belt (K).
  const BOB = {
    // a bigger head (rows -3..16): short dark hair thinning on top, ears, glasses, thick mustache, big smile, stubble
    '-3': [[12, 20, 'H']], '-2': [[10, 22, 'H']], '-1': [[9, 12, 'H'], [13, 19, 'h'], [20, 23, 'H']],
    0: [[8, 10, 'H'], [11, 21, 'h'], [22, 24, 'H']], 1: [[8, 10, 'H'], [11, 21, 'S'], [22, 24, 'H']],
    2: [[8, 9, 'H'], [10, 22, 'S'], [23, 24, 'H']], 3: [[8, 8, 'H'], [9, 22, 'S'], [23, 23, 's'], [24, 24, 'H']],
    4: [[8, 8, 'H'], [9, 10, 'S'], [11, 14, 'Y'], [15, 17, 'S'], [18, 21, 'Y'], [22, 22, 'S'], [23, 23, 's'], [24, 24, 'H']],
    5: [[7, 7, 'E'], [8, 9, 'S'], [10, 15, 'G'], [16, 16, 'S'], [17, 22, 'G'], [23, 24, 's'], [25, 25, 'E']],
    6: [[7, 7, 'E'], [8, 9, 'S'], [10, 10, 'G'], [11, 14, 'S'], [15, 15, 'G'], [16, 16, 'S'], [17, 17, 'G'], [18, 21, 'S'], [22, 22, 'G'], [23, 24, 's'], [25, 25, 'E']],
    7: [[7, 7, 'E'], [8, 9, 'S'], [10, 10, 'G'], [11, 14, 'S'], [15, 15, 'G'], [16, 16, 'N'], [17, 17, 'G'], [18, 21, 'S'], [22, 22, 'G'], [23, 24, 's'], [25, 25, 'E']],
    8: [[7, 7, 'E'], [8, 9, 'S'], [10, 15, 'G'], [16, 16, 'N'], [17, 22, 'G'], [23, 24, 's'], [25, 25, 'E']],
    9: [[8, 8, 'b'], [9, 14, 'S'], [15, 17, 'N'], [18, 22, 'S'], [23, 23, 's'], [24, 24, 'b']],
    10: [[8, 9, 'b'], [10, 11, 'S'], [12, 20, 'B'], [21, 22, 'S'], [23, 24, 'b']],
    11: [[8, 10, 'b'], [11, 12, 'B'], [13, 13, 'M'], [14, 18, 'W'], [19, 19, 'M'], [20, 21, 'B'], [22, 24, 'b']],
    12: [[9, 12, 'b'], [13, 19, 'M'], [20, 23, 'b']],
    13: [[9, 23, 'b']], 14: [[10, 22, 'b']], 15: [[11, 21, 'b']], 16: [[13, 19, 'b']],
    17: [[15, 17, 'S'], [18, 18, 's']],
    18: [[11, 14, 'T'], [15, 15, 'R'], [16, 17, 'S'], [18, 18, 'R'], [19, 22, 'T']],
    19: [[10, 14, 'T'], [15, 18, 'R'], [19, 23, 'T']],
    20: [[9, 14, 'T'], [15, 15, 't'], [16, 17, 'R'], [18, 18, 't'], [19, 24, 'T']],
    21: [[9, 14, 'T'], [15, 15, 't'], [16, 17, 'R'], [18, 18, 't'], [19, 19, 'T'], [20, 21, 'X'], [22, 24, 'T']],
    22: [[9, 10, 'T'], [11, 11, 't'], [12, 15, 'T'], [16, 17, 'R'], [18, 18, 't'], [19, 21, 'T'], [22, 22, 't'], [23, 24, 'T']],
    23: [[9, 10, 'T'], [11, 11, 't'], [12, 15, 'T'], [16, 16, 't'], [17, 17, 'R'], [18, 21, 'T'], [22, 22, 't'], [23, 24, 'T']],
    24: [[9, 10, 'T'], [11, 11, 't'], [12, 16, 'T'], [17, 17, 'R'], [18, 21, 'T'], [22, 22, 't'], [23, 24, 'T']],
    25: [[9, 10, 'T'], [11, 11, 't'], [12, 16, 'T'], [17, 17, 't'], [18, 21, 'T'], [22, 22, 't'], [23, 24, 'T']],
    26: [[9, 10, 'T'], [11, 11, 't'], [12, 16, 'T'], [17, 17, 'Z'], [18, 21, 'T'], [22, 22, 't'], [23, 24, 'T']],
    27: [[9, 10, 'T'], [11, 11, 't'], [12, 16, 'T'], [17, 17, 't'], [18, 21, 'T'], [22, 22, 't'], [23, 24, 'T']],
    28: [[9, 10, 'T'], [11, 11, 't'], [12, 14, 't'], [15, 16, 'T'], [17, 17, 't'], [18, 18, 'T'], [19, 21, 't'], [22, 22, 't'], [23, 24, 'T']],
    29: [[9, 10, 'T'], [11, 11, 't'], [12, 16, 'T'], [17, 17, 't'], [18, 21, 'T'], [22, 22, 't'], [23, 24, 'T']],
    30: [[9, 10, 'T'], [11, 11, 't'], [12, 16, 'T'], [17, 17, 't'], [18, 21, 'T'], [22, 22, 't'], [23, 24, 'T']],
    31: [[9, 10, 'S'], [11, 11, 't'], [12, 16, 'T'], [17, 17, 't'], [18, 21, 'T'], [22, 22, 't'], [23, 24, 'S']],
    32: [[9, 10, 'S'], [12, 21, 'K'], [23, 24, 'S']], 33: [[9, 10, 's'], [12, 21, 'P'], [23, 24, 's']],
  };
  // Noga: big dark curls past the shoulders, side part, blush (U), warm smile (W teeth, L lips),
  // white lace dress with long sleeves (T top, D skirt), sandals.
  const NOGA = {
    0: [[12, 19, 'H']], 1: [[10, 21, 'H']], 2: [[9, 22, 'H']], 3: [[8, 23, 'H']], 4: [[8, 23, 'H']],
    5: [[7, 13, 'H'], [14, 19, 'S'], [20, 24, 'H']], 6: [[7, 12, 'H'], [13, 20, 'S'], [21, 24, 'H']],
    7: [[7, 12, 'H'], [13, 13, 'S'], [14, 15, 'Y'], [16, 17, 'S'], [18, 19, 'Y'], [20, 20, 'S'], [21, 24, 'H']],
    8: [[7, 11, 'H'], [12, 20, 'S'], [21, 24, 'H']],
    9: [[7, 11, 'H'], [12, 16, 'S'], [17, 17, 'N'], [18, 20, 'S'], [21, 25, 'H']],
    10: [[7, 11, 'H'], [12, 13, 'U'], [14, 16, 'S'], [17, 17, 'N'], [18, 18, 'S'], [19, 20, 'U'], [21, 25, 'H']],
    11: [[7, 11, 'H'], [12, 15, 'S'], [16, 17, 's'], [18, 20, 'S'], [21, 25, 'H']],
    12: [[7, 11, 'H'], [12, 13, 'S'], [14, 14, 'L'], [15, 18, 'W'], [19, 19, 'L'], [20, 20, 'S'], [21, 25, 'H']],
    13: [[7, 11, 'H'], [12, 14, 'S'], [15, 18, 'L'], [19, 20, 'S'], [21, 25, 'H']],
    14: [[6, 12, 'H'], [13, 19, 'S'], [20, 25, 'H']], 15: [[6, 13, 'H'], [14, 18, 'S'], [19, 25, 'H']],
    16: [[6, 13, 'H'], [14, 17, 'S'], [18, 18, 's'], [19, 25, 'H']],
    17: [[6, 12, 'H'], [13, 19, 'T'], [20, 25, 'H']], 18: [[6, 11, 'H'], [12, 20, 'T'], [21, 25, 'H']],
    19: [[6, 11, 'H'], [12, 20, 'T'], [21, 25, 'H']], 20: [[7, 11, 'H'], [12, 20, 'T'], [21, 24, 'H']],
    21: [[7, 10, 'H'], [11, 21, 'T'], [22, 24, 'H']], 22: [[8, 10, 'H'], [11, 21, 'T'], [22, 23, 'H']],
    23: [[9, 10, 'H'], [11, 22, 'T'], [23, 23, 'H']],
    24: [[9, 10, 't'], [11, 21, 'T'], [22, 23, 't']], 25: [[9, 10, 't'], [11, 21, 'T'], [22, 23, 't']], 26: [[9, 10, 't'], [11, 21, 'T'], [22, 23, 't']],
    27: [[9, 10, 't'], [11, 21, 'T'], [22, 23, 't']], 28: [[9, 10, 't'], [11, 21, 'T'], [22, 23, 't']], 29: [[9, 10, 't'], [11, 21, 'T'], [22, 23, 't']],
    30: [[9, 10, 'S'], [11, 21, 'T'], [22, 23, 'S']], 31: [[9, 10, 'S'], [11, 21, 't'], [22, 23, 'S']],
    32: [[10, 22, 'D']], 33: [[10, 22, 'D']],
  };
  // legs: 14 rows (grid rows 34..47) per frame
  const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  const legs = (fn) => { const o = {}; for (let y = 0; y < 14; y++) { const r = fn(y); if (r && r.length) o[y] = r; } return o; };
  const LEGS = {
    stand: legs((y) => (y < 2 ? [[12, 21, 'P']] : y <= 10 ? [[12, 15, 'P'], [16, 16, 'p'], [17, 21, 'P']] : y <= 12 ? [[11, 16, 'O'], [17, 22, 'O']] : [[11, 16, 'o'], [17, 22, 'o']])),
    walkA: legs((y) => { if (y < 2) return [[12, 21, 'P']]; if (y <= 10) { const k = 1 + ((y - 2) / 3 | 0); return [[12 - k, 16 - k, 'P'], [17 + k, 21 + k, 'P']]; } return y <= 12 ? [[8, 13, 'O'], [20, 25, 'O']] : [[8, 13, 'o'], [20, 25, 'o']]; }),
    walkB: legs((y) => (y < 2 ? [[12, 21, 'P']] : y <= 10 ? [[13, 15, 'P'], [16, 16, 'p'], [17, 20, 'P']] : y <= 12 ? [[12, 21, 'O']] : [[12, 21, 'o']])),
    sit: legs((y) => (y === 0 ? [[11, 22, 'P']] : y <= 3 ? [[10, 23, 'P']] : y <= 8 ? [[11, 15, 'P'], [18, 22, 'P']] : y <= 10 ? [[10, 16, 'O'], [17, 23, 'O']] : y === 11 ? [[10, 16, 'o'], [17, 23, 'o']] : null)),
  };
  const lace = (a, b) => [[a, 12, 'D'], [13, 13, 'd'], [14, 18, 'D'], [19, 19, 'd'], [20, b, 'D']]; // vertical lace stripes
  const LEGS_DRESS = {
    stand: legs((y) => (y < 4 ? lace(10, 22) : y <= 10 ? lace(9, 23) : y === 11 ? [[9, 23, 'd']] : y === 12 ? [[12, 13, 'S'], [19, 20, 'S']] : [[11, 14, 'O'], [18, 21, 'O']])),
    walkA: legs((y) => (y < 4 ? lace(10, 22) : y <= 10 ? lace(8, 24) : y === 11 ? [[8, 24, 'd']] : y === 12 ? [[10, 11, 'S'], [21, 22, 'S']] : [[9, 12, 'O'], [20, 23, 'O']])),
    walkB: legs((y) => (y < 4 ? lace(10, 22) : y <= 10 ? lace(9, 23) : y === 11 ? [[9, 23, 'd']] : y === 12 ? [[14, 15, 'S'], [17, 18, 'S']] : [[13, 15, 'O'], [17, 19, 'O']])),
    sit: legs((y) => (y <= 4 ? lace(8, 24) : y === 5 ? [[8, 24, 'd']] : y <= 7 ? [[11, 12, 'S'], [20, 21, 'S']] : y === 8 ? [[10, 13, 'O'], [19, 22, 'O']] : null)),
  };

  // ---- colours ----
  const rgb = (c) => { c = String(c); if (c[0] === '#') { const n = parseInt(c.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; } return c.match(/\d+/g).slice(0, 3).map(Number); };
  const hex = (v) => '#' + v.map((q) => Math.max(0, Math.min(255, Math.round(q))).toString(16).padStart(2, '0')).join('');
  const shade = (c, amt) => hex(rgb(c).map((q) => q * (1 + amt)));
  const mix = (c1, c2, k) => { const A1 = rgb(c1), A2 = rgb(c2); return hex(A1.map((v, i) => v + (A2[i] - v) * k)); };
  const CACHE = new Map();
  const tone = (c, kind) => { // lit / shaded / outline versions of a colour (warm shadows, like the references)
    const key = c + kind; if (CACHE.has(key)) return CACHE.get(key);
    const v = kind === 'lit' ? mix(c, '#fff6e6', 0.16) : kind === 'dim' ? mix(shade(c, -0.16), '#4a2a3a', 0.08) : mix(shade(c, -0.55), '#1a0f14', 0.25);
    CACHE.set(key, v); return v;
  };

  function palette(a, jersey) {
    const base = jersey ? jersey.colors[0] : a.shirt;
    return {
      H: a.hair, h: a.girl ? (a.hairShine || shade(a.hair, 0.9)) : mix(a.hair, a.skin, 0.28),
      S: a.skin, s: a.skinShade, E: mix(a.skin, a.skinShade, 0.6), N: mix(a.skin, a.skinShade, 0.7), U: a.blush || a.skinShade,
      Y: a.hair, M: '#4a1c1a', W: '#fbf8f2', L: a.lips || '#b0505a',
      G: a.hasGlasses ? mix(mix(a.glasses || '#5a5a5a', '#5a3a28', 0.35), a.skin, 0.3) : a.skin, // thin metal frames: lighter than the hair
      B: a.hasMustache !== false ? a.beard : a.skin,
      b: a.hasBeard ? mix(a.skin, a.beard || a.hair, 0.55) : a.skin, // short dark stubble
      P: a.pants, p: a.pants && shade(a.pants, -0.22), O: a.shoes, o: a.shoes && shade(a.shoes, -0.35),
      D: jersey?.dress || a.dress || a.shirt, d: jersey?.dressShade || a.dressShade || a.shirtShade,
      R: jersey ? jersey.trim : (a.inner || a.shirtShade),
      K: a.girl ? (a.buttons || '#e79aaa') : '#1e1a1a', X: '#2e2420', Z: '#6b5640',
      t: jersey ? shade(base, -0.25) : a.shirtShade,
      T: (x) => {
        if (!jersey) return a.shirt;
        if (jersey.type === 'stripes') return jersey.colors[Math.floor((x / 2 - 2) / 2) % jersey.colors.length];
        return base;
      },
    };
  }
  const FACE = new Set(['S', 's', 'E', 'N', 'U', 'Y', 'M', 'W', 'L', 'G', 'B', 'b', 'h']);
  const LIT = new Set(['H', 'S', 'T', 'R', 'P', 'D', 'O', 'E', 'b']); // materials that get light + shadow edges

  // opts: { frame:'stand'|'walkA'|'walkB'|'sit', look:-1..1, blink, jersey, mug:'hand'|'sip'|null, headphones, scale, santa, back,
  //         pose: 'hips'|'crossed'|'pockets'|'thumbs'|'phone'|'wave'|'scratch' (arms; standing only), t: ms (animates wave / phone),
  //         nod: 0|1 (head bob), tear: 0..1 (falling tear), cross, crossGlow, angry, water (glass instead of mug), talk: 0..1 (mouth open), noStool }
  function draw(ctx, x, y, a, opts = {}) {
    const s = opts.scale || a.scale || 4;
    const g = s / 2;
    const girl = !!a.girl;
    const pj = girl && opts.santa; // Christmas: Noga wears pyjamas (black hoodie, red trousers)
    const pal = palette(a, pj ? null : opts.jersey);
    if (pj) Object.assign(pal, { T: '#24232a', t: '#34333c', D: '#24232a', d: '#34333c', P: '#c8102e', p: '#9a0c22', O: '#f3ede2', o: '#d6cdbd' });
    const sitting = opts.frame === 'sit';
    const by = sitting ? 2 : 0, nod = opts.nod || 0;
    const hy2 = (by + nod) * 2, by2 = by * 2;
    const H2 = (cy) => cy + hy2, B2 = (cy) => cy + by2;
    const blazer = !girl && !opts.jersey && a.outfit === 'blazer';
    const tee = !girl && !blazer;

    // ---- grid: material letter + colour per cell ----
    const ROWS = 64, OFF = 12; // a few spare rows above (hat) and below (sitting)
    const col = new Array(GW * ROWS).fill(null), mat = new Array(GW * ROWS).fill(null);
    const ok = (cx, cy) => cx >= 0 && cx < GW && cy >= -OFF && cy < ROWS - OFF;
    const set = (cx, cy, c, m = '*') => { if (ok(cx, cy)) { col[(cy + OFF) * GW + cx] = c; mat[(cy + OFF) * GW + cx] = m; } };
    const at = (cx, cy) => (ok(cx, cy) ? col[(cy + OFF) * GW + cx] : null);
    const mt = (cx, cy) => (ok(cx, cy) ? mat[(cy + OFF) * GW + cx] : null);
    const colour = (ch, cx) => { const c = pal[ch]; return typeof c === 'function' ? c(cx) : c; };
    const body = girl ? NOGA : BOB;
    const legRows = (girl && !pj ? LEGS_DRESS : LEGS)[opts.frame || 'stand'] || LEGS.stand;
    const put = (part, rowOf, map) => {
      for (const [ry, spans] of Object.entries(part)) for (const [x0, x1, ch0] of spans) for (let cx = x0; cx <= x1; cx++) {
        const ch = map ? map(ch0, cx, +ry) : ch0;
        set(cx, rowOf(+ry), colour(ch, cx), ch);
      }
    };
    put(legRows, (ry) => 34 + ry + by2);
    put(body, (ry) => (ry <= 16 ? ry + hy2 : ry + by2), (ch, cx, ry) => {
      if (ry >= 17) { // clothes
        if (opts.back && (ch === 'R' || ch === 'X' || ch === 'Z')) return 'T';
        if (tee && (ch === 'R' || ch === 'X' || ch === 'Z') && ry > 18) return 'T';
        if (opts.back && girl && ry <= 27 && cx >= 11 && cx <= 21) return 'H'; // her curls down the back
        return ch;
      }
      if (!opts.back) return ch;
      if (girl) return 'H';
      if (ch === 'E') return 's';
      // the back of his head: round, short hair tapering down to the nape, ears showing, then the neck
      if (ch === 'E') return 's';
      if (ry <= 8) return 'H';
      const taper = { 9: [8, 24], 10: [9, 23], 11: [10, 22], 12: [11, 21], 13: [12, 20] }[ry];
      if (taper) return cx >= taper[0] && cx <= taper[1] ? (ry === 13 ? 'b' : 'H') : null;
      return cx >= 13 && cx <= 19 ? (ry >= 15 ? 's' : 'S') : null;
    });

    // ---- poses: the arms (instead of always standing to attention) ----
    const pose = !opts.back && !opts.mug && opts.frame !== 'sit' ? opts.pose : null;
    if (pose) {
      const sl = girl && !pj ? 't' : 'T', [aL, aR] = girl ? [9, 22] : [9, 23];
      const r0 = girl ? 24 : 20;
      for (let cy = r0; cy <= 33; cy++) for (const cx of [aL, aL + 1, aR, aR + 1]) if (mt(cx, B2(cy)) && 'TtSs'.includes(mt(cx, B2(cy)))) { col[(B2(cy) + OFF) * GW + cx] = null; mat[(B2(cy) + OFF) * GW + cx] = null; }
      if (!girl) for (let cy = 20; cy <= 31; cy++) for (const cx of [11, 22]) set(cx, B2(cy), colour('T', cx), 'T');
      const A = (cx, cy, ch = sl) => set(cx, B2(cy), ch === 'S' ? pal.S : colour(ch, cx), ch);
      const arm = (pts) => pts.forEach(([x0, x1, cy, ch]) => { for (let cx = x0; cx <= x1; cx++) A(cx, cy, ch); });
      const side = (L) => (L ? [[aL, aL + 1, r0, sl], [aL, aL + 1, r0 + 1, sl], [aL, aL + 1, r0 + 2, sl]] : [[aR, aR + 1, r0, sl], [aR, aR + 1, r0 + 1, sl], [aR, aR + 1, r0 + 2, sl]]);
      const hangL = () => { for (let cy = r0; cy <= 30; cy++) A(aL, cy), A(aL + 1, cy); A(aL, 31, 'S'); A(aL + 1, 31, 'S'); A(aL, 32, 'S'); A(aL + 1, 32, 'S'); };
      const hangR = () => { for (let cy = r0; cy <= 30; cy++) A(aR, cy), A(aR + 1, cy); A(aR, 31, 'S'); A(aR + 1, 31, 'S'); A(aR, 32, 'S'); A(aR + 1, 32, 'S'); };
      const m = girl ? 3 : 0; // her arms start lower (under the hair)
      if (pose === 'hips') { // hands on the hips, elbows out
        arm([...side(1), [aL - 1, aL, 23 + m, sl], [aL - 2, aL, 24 + m, sl], [aL - 3, aL - 1, 25 + m, sl], [aL - 3, aL - 1, 26 + m, sl], [aL - 2, aL, 27 + m, sl], [aL, aL + 2, 28 + m, 'S'],
          ...side(0), [aR + 1, aR + 2, 23 + m, sl], [aR + 1, aR + 3, 24 + m, sl], [aR + 2, aR + 4, 25 + m, sl], [aR + 2, aR + 4, 26 + m, sl], [aR + 1, aR + 3, 27 + m, sl], [aR - 1, aR + 1, 28 + m, 'S']]);
      } else if (pose === 'crossed') { // arms folded on the chest
        arm([...side(1), ...side(0), [aL, aR + 1, 24 + m, sl], [aL, aR + 1, 25 + m, 't'], [aL, aR + 1, 26 + m, sl], [aL + 3, aL + 4, 24 + m, 'S'], [aR - 4, aR - 3, 26 + m, 'S']]);
      } else if (pose === 'pockets') { // hands in the trouser pockets
        arm([...side(1), ...side(0), [aL, aL + 1, 27 + m, sl], [aL + 1, aL + 2, 28 + m, sl], [aL + 1, aL + 2, 29 + m, sl], [aL + 2, aL + 2, 30 + m, 't'], [aR, aR + 1, 27 + m, sl], [aR - 1, aR, 28 + m, sl], [aR - 1, aR, 29 + m, sl], [aR - 1, aR - 1, 30 + m, 't']]);
        for (let cy = 20; cy <= 30; cy++) { A(aL, cy); A(aR + 1, cy); }
      } else if (pose === 'thumbs') { // both thumbs up
        arm([...side(1), [aL, aL + 1, 23 + m, sl], [aL, aL + 3, 24 + m, sl], [aL + 1, aL + 4, 25 + m, sl], [aL + 3, aL + 5, 22 + m, 'S'], [aL + 3, aL + 5, 23 + m, 'S'], [aL + 4, aL + 4, 21 + m, 'S'], [aL + 4, aL + 4, 20 + m, 'S'],
          ...side(0), [aR, aR + 1, 23 + m, sl], [aR - 2, aR + 1, 24 + m, sl], [aR - 3, aR, 25 + m, sl], [aR - 4, aR - 2, 22 + m, 'S'], [aR - 4, aR - 2, 23 + m, 'S'], [aR - 3, aR - 3, 21 + m, 'S'], [aR - 3, aR - 3, 20 + m, 'S']]);
      } else if (pose === 'phone') { // scrolling on his phone
        hangL();
        arm([...side(0), [aR, aR + 1, 23 + m, sl], [aR - 3, aR + 1, 24 + m, sl], [aR - 4, aR, 25 + m, sl], [aR - 6, aR - 4, 23 + m, 'S'], [aR - 6, aR - 4, 24 + m, 'S']]);
        for (let cy = 19 + m; cy <= 23 + m; cy++) for (let cx = aR - 7; cx <= aR - 5; cx++) set(cx, B2(cy), cy === 19 + m || cx === aR - 7 ? '#1b1b22' : (Math.floor((opts.t || 0) / 700) + cy) % 3 ? '#7fb3ff' : '#cfe3ff', 'Q');
      } else if (pose === 'wave') { // waving hello
        hangL();
        const w = Math.floor((opts.t || 0) / 220) % 2;
        arm([[aR, aR + 1, r0, sl], [aR + 1, aR + 2, r0 - 1, sl], [aR + 1, aR + 2, r0 - 2, sl], [aR + 1, aR + 2, r0 - 3, sl], [aR + 1 + w, aR + 2 + w, r0 - 4, sl], [aR + 1 + w, aR + 3 + w, r0 - 5, 'S'], [aR + 1 + w, aR + 3 + w, r0 - 6, 'S'], [aR + 1 + w, aR + 1 + w, r0 - 7, 'S'], [aR + 3 + w, aR + 3 + w, r0 - 7, 'S']]);
      } else if (pose === 'scratch') { // scratching his head, thinking
        hangL();
        arm([[aR, aR + 1, r0, sl], [aR + 1, aR + 2, r0 - 1, sl], [aR + 1, aR + 2, r0 - 2, sl], [aR + 1, aR + 2, r0 - 3, sl], [aR, aR + 1, r0 - 4, sl], [aR - 1, aR + 1, r0 - 5, sl]]);
        for (const [cx, cy] of [[aR - 2, 4], [aR - 1, 4], [aR - 2, 5], [aR - 1, 5], [aR - 1, 6], [aR, 6]]) set(cx, H2(cy - (girl ? 0 : 4)), pal.S, 'S');
      }
    }

    // ---- light from the top-left: lit left edges, shaded right edges and undersides ----
    const snap = col.slice(), smat = mat.slice();
    for (let cy = -OFF; cy < ROWS - OFF; cy++) for (let cx = 0; cx < GW; cx++) {
      const i = (cy + OFF) * GW + cx, m = smat[i];
      if (!m || !LIT.has(m)) continue;
      const same = (dx, dy) => ok(cx + dx, cy + dy) && smat[(cy + dy + OFF) * GW + cx + dx] === m;
      if (!same(1, 0) || !same(0, 1)) col[i] = tone(snap[i], 'dim');
      else if (!same(-1, 0) || !same(0, -1)) col[i] = tone(snap[i], 'lit');
    }

    // ---- details ----
    if (girl) {
      const curl = mix(a.hair, pal.h, 0.75), deep = shade(a.hair, -0.35);
      for (let cy = -OFF; cy < 30; cy++) for (let cx = 0; cx < GW; cx++) if (mt(cx, cy) === 'H' && mt(cx + 1, cy) === 'H' && (cx * 7 + cy * 11) % 13 === 0) { // little curls: a shiny arc with a shadow under it
        set(cx, cy, curl, 'h'); set(cx + 1, cy, pal.h, 'h'); if (mt(cx + 2, cy + 1) === 'H') set(cx + 2, cy + 1, curl, 'h'); if (mt(cx, cy + 1) === 'H') set(cx, cy + 1, deep, 'H');
      }
      [[6, 8], [5, 12], [5, 16], [5, 20], [26, 9], [26, 13], [26, 17], [25, 21], [7, 2], [24, 2], [10, 0], [21, 0]].forEach(([cx, cy]) => { if (!at(cx, H2(cy))) set(cx, H2(cy), pal.H, 'H'); });
      if (pj && !opts.back) { // hoodie: drawstrings, kangaroo pocket, ribbed hem; plaid lines on the trousers
        for (let cy = 18; cy <= 21; cy++) { set(15, B2(cy), '#e8e2d6'); set(18, B2(cy), '#e8e2d6'); }
        for (let cx = 13; cx <= 19; cx++) set(cx, B2(27), '#3e3d47'); set(13, B2(28), '#3e3d47'); set(19, B2(28), '#3e3d47');
        for (let cx = 10; cx <= 22; cx++) if (at(cx, B2(33))) set(cx, B2(33), '#3e3d47');
        for (let cy = 34; cy <= 44; cy += 3) for (let cx = 0; cx < GW; cx++) if (mt(cx, B2(cy)) === 'P') set(cx, B2(cy), '#f0c8c8', 'P');
      }
      if (!opts.back && !opts.jersey && !pj) {
        for (let cx = 13; cx <= 19; cx += 2) set(cx, B2(17), '#e9e2d4');   // lace neckline
        for (const cy of [19, 21, 23, 25]) set(16, B2(cy), pal.K);       // pink buttons
        for (let cy = 24; cy <= 29; cy += 2) { set(9, B2(cy), mix(pal.t, a.skin, 0.35)); set(23, B2(cy), mix(pal.t, a.skin, 0.35)); } // see-through lace sleeves
      }
    } else {
      if (opts.back) { const lt = shade(a.hair, 0.3), dk = shade(a.hair, -0.3); [[14, -2], [15, -2], [13, -1], [16, -1], [17, 0], [11, 1], [12, 2], [19, 2], [20, 3], [10, 4], [13, 5], [18, 5], [15, 7], [21, 6], [11, 8]].forEach(([cx, cy]) => { if (mt(cx, H2(cy)) === 'H') set(cx, H2(cy), lt, 'h'); }); [[16, -2], [14, 0], [16, 1], [12, 4], [20, 7], [14, 10], [18, 10], [16, 11]].forEach(([cx, cy]) => { if (mt(cx, H2(cy)) === 'H') set(cx, H2(cy), dk, 'H'); }); }
      [[12, -2], [16, -1], [10, 0], [20, -1], [9, 2], [23, 2]].forEach(([cx, cy]) => set(cx, H2(cy), shade(a.hair, 0.35), 'h')); // hair texture
      if (!opts.back) {
        set(7, H2(7), tone(pal.E, 'dim')); set(25, H2(7), tone(pal.E, 'dim')); // inner ears
        if (blazer) { set(17, B2(22), '#d9d9d9'); set(17, B2(24), '#d9d9d9'); set(21, B2(19), '#c9a24a'); } // shirt buttons, lapel pin
      }
      set(16, B2(32), '#b9b2a6'); set(17, B2(32), '#b9b2a6'); // belt buckle
    }
    if (opts.back) {
      if (opts.mug) for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) set(girl ? 23 : 24 + i, B2(27) + j, '#f4f1ea');
    } else {
      const lx = Math.round(opts.look || 0);
      if (girl) { // big dark eyes with a light catch, lashes
        if (!opts.blink) {
          for (const ex of [14, 18]) for (let i = 0; i < 2; i++) { set(ex + i + lx, H2(8), '#1c120d'); set(ex + i + lx, H2(9), '#2a1a14'); }
          set(14 + lx, H2(8), '#ffffff'); set(18 + lx, H2(8), '#ffffff'); set(13, H2(8), '#1c120d'); set(20, H2(8), '#1c120d');
        } else for (const ex of [13, 18]) for (let i = 0; i < 3; i++) set(ex + i, H2(9), '#2a1a14');
      } else if (!opts.blink) {
        const l2 = Math.min(0, lx);
        for (const [ex, dx] of [[12, lx], [19, lx]]) { set(ex + dx, H2(6), '#ffffff'); set(ex + 1 + dx, H2(6), '#1c120d'); set(ex + dx, H2(7), '#1c120d'); set(ex + 1 + dx, H2(7), '#2a1a14'); }
      } else { for (let cx = 11; cx <= 14; cx++) set(cx, H2(7), '#3a2a22'); for (let cx = 18; cx <= 21; cx++) set(cx, H2(7), '#3a2a22'); }
      // mouth
      if (opts.angry) {
        if (girl) {
          for (let cx = 14; cx <= 19; cx++) { set(cx, H2(12), pal.S); set(cx, H2(13), pal.S); } for (let cx = 15; cx <= 18; cx++) set(cx, H2(13), '#5a2a22');
          set(14, H2(7), pal.S); set(19, H2(7), pal.S); set(14, H2(6), a.hair); set(19, H2(6), a.hair);
        } else {
          for (let cx = 13; cx <= 19; cx++) { set(cx, H2(11), pal.B); set(cx, H2(12), pal.b); } for (let cx = 14; cx <= 18; cx++) set(cx, H2(12), '#5a2a22');
          set(14, H2(4), pal.S); set(18, H2(4), pal.S); set(14, H2(3), a.hair); set(18, H2(3), a.hair);
        }
      } else if (opts.talk) {
        const [r0, c0, c1] = girl ? [13, 15, 18] : [12, 14, 18];
        for (let cx = c0; cx <= c1; cx++) set(cx, H2(r0), '#3a1a14');
        if (opts.talk > 0.45) for (let cx = c0; cx <= c1; cx++) set(cx, H2(r0 + 1), cx === c0 || cx === c1 ? '#3a1a14' : girl ? pal.L : '#c4545a');
      }
      // coffee mug / glass of water
      if (opts.mug) {
        const sip = opts.mug === 'sip';
        const mx = sip ? (girl ? 17 : 19) : 24, my = sip ? H2(girl ? 11 : 9) : B2(26);
        for (let i = 0; i < 4; i++) for (let j = 0; j < 5; j++) set(mx + i, my + j, opts.water ? (j === 0 ? '#d9f1ff' : i === 0 ? '#8fd0fa' : '#5ab8f5') : j === 0 ? '#5b3a1e' : i === 3 ? '#d8d2c6' : '#f4f1ea');
        if (!opts.water) { set(mx + 4, my + 1, '#e8e3d8'); set(mx + 4, my + 2, '#e8e3d8'); }
        if (sip) { // the hand goes up to the face
          for (const cy of [30, 31, 32]) for (const cx of (girl ? [22, 23] : [23, 24])) if (at(cx, B2(cy))) set(cx, B2(cy), colour(girl ? 't' : 'T', cx));
          for (const cy of (girl ? [15, 16] : [13, 14])) for (const cx of [21, 22]) set(cx, H2(cy), pal.S);
        } else for (const cy of [31, 32]) for (const cx of [23, 24]) set(cx, B2(cy), pal.S);
      }
    }

    // ---- a sturdier build: everything below the head is stretched a little sideways ----
    const K = girl ? 1.12 : 1.36;
    for (let cy = B2(17); cy < ROWS - OFF; cy++) {
      const r = (cy + OFF) * GW, src = col.slice(r, r + GW);
      for (let tx = 0; tx < GW; tx++) { const sx = Math.round(16 + (tx + 0.5 - 16) / K - 0.5); col[r + tx] = sx >= 0 && sx < GW ? src[sx] : null; }
    }

    // ---- paint: outline in a dark tone of the neighbour, then the pixels ----
    const rx = (cx) => Math.round(x + cx * g), ry = (cy) => Math.round(y + cy * g);
    const px = (cx, cy, c) => { ctx.fillStyle = c; ctx.fillRect(rx(cx), ry(cy), rx(cx + 1) - rx(cx), ry(cy + 1) - ry(cy)); };
    if (sitting && !opts.noStool) { // stool
      ctx.fillStyle = '#8b5a2b'; ctx.fillRect(x + 3 * s, y + 21 * s, 10 * s, 2 * s);
      ctx.fillStyle = '#6b4220'; ctx.fillRect(x + 4 * s, y + 23 * s, s, 3 * s); ctx.fillRect(x + 11 * s, y + 23 * s, s, 3 * s);
    }
    for (let cy = -OFF; cy < ROWS - OFF; cy++) for (let cx = 0; cx < GW; cx++) {
      let c = at(cx, cy);
      if (!c) { const n = at(cx, cy + 1) || at(cx + 1, cy) || at(cx - 1, cy) || at(cx, cy - 1); if (n) c = tone(n, 'out'); }
      if (c) px(cx, cy, c);
    }

    // ---- hat / headphones / extras on top ----
    const OUT = '#2a1d16';
    if (opts.santa) { // red Santa hat flopping to the right with a pompom, white fur band
      const RD = '#c8102e', rd = '#9a0c22', lt = '#e0283f';
      const [b0, b1] = girl ? [7, 24] : [7, 25];
      const hz = girl ? 0 : -4; // his head now starts 4 rows higher
      const cone = [[2, b0 + 1, b1 - 1], [1, b0 + 2, b1 - 2], [0, b0 + 4, b1 - 2], [-1, b0 + 7, b1 - 1], [-2, b0 + 10, b1 + 1], [-3, b0 + 13, b1 + 2], [-4, b0 + 15, b1 + 3]];
      for (const [cy, a0, a1] of cone) for (let cx = a0 - 1; cx <= a1 + 1; cx++) px(cx, H2(cy + hz), cx === a0 - 1 || cx === a1 + 1 ? OUT : cx === a0 ? lt : cx > a1 - 3 ? rd : RD);
      const pp = b1 + 3;
      for (let cx = pp; cx <= pp + 3; cx++) for (let cy = -7; cy <= -4; cy++) px(cx, H2(cy + hz), (cx === pp || cx === pp + 3) && (cy === -7 || cy === -4) ? OUT : cy === -4 || cx === pp + 3 ? '#dcdcdc' : '#f6f6f6');
      for (let cx = b0; cx <= b1; cx++) { px(cx, H2(3 + hz), (cx + hy2) % 3 ? '#f6f6f6' : '#e2e2e2'); px(cx, H2(4 + hz), cx === b1 ? '#d2d2d2' : (cx + hy2 + 1) % 3 ? '#ececec' : '#d8d8d8'); }
    }
    if (opts.headphones) {
      const [l0, r0] = girl ? [5, 23] : [5, 23];
      const hz = girl ? 0 : -4, P2 = (cy) => H2(cy + hz);
      for (let cx = l0 + 3; cx <= r0; cx++) { px(cx, P2(0) + (girl ? 0 : 1), '#2a2a2a'); px(cx, P2(-1) + (girl ? 0 : 1), '#1a1a1a'); }
      for (let cy = 1; cy <= 4; cy++) { px(l0 + 2, P2(cy), '#2a2a2a'); px(r0 + 1, P2(cy), '#2a2a2a'); }
      for (let cy = 5; cy <= 11; cy++) for (const c0 of [l0, r0]) for (let cx = c0; cx <= c0 + 3; cx++) px(cx, P2(cy), cx === c0 || cx === c0 + 3 || cy === 5 || cy === 11 ? '#8e1b25' : cx === c0 + 1 ? '#ff6b6b' : '#e63946');
    }
    if (!opts.back) {
      if (opts.tear) { ctx.fillStyle = '#6ec6ff'; ctx.fillRect(x + 7 * s, y + (5.5 + by + nod + opts.tear * 2.5) * s, s * 0.6, s * 0.9); }
      if (opts.cross) { // thin chain + small golden cross on the chest
        const cy0 = 9 + by;
        ctx.fillStyle = '#c9a227';
        ctx.fillRect(x + 7.2 * s, y + cy0 * s, s / 4, s); ctx.fillRect(x + 9.5 * s, y + cy0 * s, s / 4, s);
        ctx.fillRect(x + 7.2 * s, y + (cy0 + 1) * s, 2.5 * s, s / 4);
        ctx.fillStyle = opts.crossGlow ? '#fff3a8' : '#ffd54a';
        ctx.fillRect(x + 8.15 * s, y + (cy0 + 1.2) * s, 0.6 * s, 2.4 * s);
        ctx.fillRect(x + 7.6 * s, y + (cy0 + 1.8) * s, 1.7 * s, 0.6 * s);
      }
    }
    return { w: W * s, h: (H + (sitting ? 2 : 0)) * s };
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
