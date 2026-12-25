/* global Sprite */
// The games Bob plays with his whole body, drawn on the big canvas over the desktop:
//   snow = snowball fight, pens = penalty shootout, catch = catch me if you can.
// While one is on, it takes every click on Bob's screen; Esc, ✕ or the clock always ends it.
// eslint-disable-next-line no-unused-vars
const Games = (() => {
  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, k) => a + (b - a) * k;
  const ease = (k) => 1 - (1 - k) ** 3;
  const num = (n) => Number(n).toLocaleString('ar-EG');

  // d: { ctx, A, S, GIRL, YOU_F, NAME, size() -> [W, H], hud(state | null), sfx(name), onEnd(result), jersey() }
  function create(d) {
    const { ctx, A } = d;
    const gx = (m, f) => (d.GIRL ? f : m), yx = (m, f) => (d.YOU_F ? f : m);
    let g = null, W = 0, H = 0;
    const mouse = { x: 0, y: 0 };

    // ---- shared drawing ----
    const px = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
    function disc(cx, cy, r, u, c, light) { // a chunky pixel ball: u = size of one of its pixels
      const n = Math.max(1, Math.round(r / u));
      for (let y = -n; y <= n; y++) {
        const w = Math.floor(Math.sqrt(Math.max(0, (n + 0.35) ** 2 - y * y)));
        px(cx - w * u - u / 2, cy + y * u - u / 2, (2 * w + 1) * u, u, c);
        if (light && y < -n * 0.2 && w > 1) px(cx - (w - 1) * u, cy + y * u - u / 2, Math.max(1, Math.round(w * 0.8)) * u, u, light);
      }
    }
    function text(t, x, y, size, color = '#fff', alpha = 1) {
      ctx.save(); ctx.globalAlpha = alpha; ctx.font = `700 ${size}px "PixelAE", "Segoe UI", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.direction = 'rtl';
      ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(4, size / 7); ctx.strokeStyle = 'rgba(14,16,24,.85)'; ctx.strokeText(t, x, y); ctx.fillStyle = color; ctx.fillText(t, x, y); ctx.restore();
    }
    // Bob standing with his feet at (x, y)
    function man(x, y, s, o = {}, rot = 0) {
      ctx.save(); ctx.translate(Math.round(x), Math.round(y));
      if (rot) { ctx.translate(0, -12 * s); ctx.rotate(rot); ctx.translate(0, 12 * s); }
      Sprite.draw(ctx, -8 * s, -24 * s, A, { scale: s, frame: 'stand', look: 0, blink: false, ...o }); ctx.restore();
    }
    const pop = (t, color = '#ffcb47', at = null) => { g.pop = { t, color, at: g.now, pos: at }; };
    function drawPop() {
      if (!g.pop) return; const k = (g.now - g.pop.at) / 1100; if (k > 1) { g.pop = null; return; }
      const p = g.pop.pos || [W / 2, H * 0.24];
      text(g.pop.t, p[0], p[1] - k * 26, 34 * Math.min(1.15, 0.5 + k * 6), g.pop.color, k > 0.7 ? (1 - k) / 0.3 : 1);
    }
    const dim = (c) => { ctx.fillStyle = c; ctx.fillRect(0, 0, W, H); }; // (also what makes Windows give the clicks to this window)
    const puff = (x, y, n, c = '#ffffff', sp = 0.22) => { for (let i = 0; i < n; i++) g.bits.push({ x, y, vx: rand(-sp, sp), vy: rand(-sp * 1.4, 0.05), at: g.now, life: rand(280, 620), s: rand(3, 7), c }); };
    function drawBits(dt) {
      g.bits = g.bits.filter((b) => g.now - b.at < b.life);
      for (const b of g.bits) { b.vy += 0.0009 * dt; b.x += b.vx * dt; b.y += b.vy * dt; const k = 1 - (g.now - b.at) / b.life; px(b.x, b.y, b.s * k + 1, b.s * k + 1, b.c); }
    }
    const hud = (o) => { const k = JSON.stringify(o); if (g && g.hudKey === k) return; if (g) g.hudKey = k; d.hud(o); };

    // ================= snowball fight =================
    const snow = {
      title: '❄️ حرب التلج', intro: () => yx('دوس على بوب ترميه', 'دوسي على بوب ترميه').replace('بوب', d.NAME).replace('ترميه', gx('ترميه', 'ترميها')), sub: () => yx('والكورة اللي جاية عليك دوس عليها تكسرها', 'والكورة اللي جاية عليكي دوسي عليها تكسريها'),
      init() {
        Object.assign(g, { left: 45e3, you: 0, bob: 0, balls: [], splats: [], forts: [0.2, 0.5, 0.8], at: 1, st: 'hide', until: 0, off: 1, x: 0.5, cool: 0, hitAt: -9e3,
          flakes: Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), v: rand(0.03, 0.09), s: Math.random() < 0.3 ? 5 : 3 })) });
      },
      geo() { const s = Math.max(3, Math.min(d.S * 1.7, H / 105)); return { s, gy: H * 0.7, feet: H * 0.7 + 5 * s }; },
      step(dt, live) {
        const { s, gy, feet } = snow.geo(), hard = 1 - g.left / 45e3, now = g.now;
        if (live) {
          g.left -= dt; if (g.left <= 0) return snow.finish();
          if (g.st === 'hide' && now > g.until) {
            if (Math.random() < 0.34) { const to = [0, 1, 2].filter((i) => i !== g.at); g.at = to[Math.floor(Math.random() * 2)]; g.st = 'run'; }
            else { g.st = 'peek'; g.until = now + rand(1000, 1500) - hard * 350; g.threw = Math.random() < 0.2; }
          } else if (g.st === 'peek') {
            if (!g.threw && now > g.until - 650) {
              g.threw = true; g.throwAt = now; d.sfx('throw');
              g.balls.push({ foe: true, x0: g.x * W, y0: feet - 18 * s, tx: rand(W * 0.2, W * 0.8), ty: rand(H * 0.3, H * 0.8), at: now, dur: 1300 - hard * 450 });
            }
            if (now > g.until) { g.st = 'hide'; g.until = now + rand(450, 1000) - hard * 250; }
          } else if (g.st === 'hurt' && now > g.until) { g.at = (g.at + (Math.random() < 0.5 ? 1 : 2)) % 3; g.st = 'run'; }
          if (g.st === 'run') {
            const to = g.forts[g.at], v = (0.3 + hard * 0.18) * dt / 1000; g.x += clamp(to - g.x, -v, v);
            if (Math.abs(to - g.x) < 0.002) { g.st = 'hide'; g.until = now + rand(400, 900); }
          }
          g.off += ((g.st === 'hide' ? 1 : 0) - g.off) * Math.min(1, dt / 70);
          for (const b of g.balls) if (now - b.at >= b.dur) { b.done = true; if (b.foe) snow.splat(b); else snow.land(b, s, gy, feet); }
          g.balls = g.balls.filter((b) => !b.done);
        }
        // ---- the scene ----
        dim('rgba(20,28,48,.62)');
        for (const f of g.flakes) { f.y = (f.y + f.v * dt / 1000) % 1; px((f.x + Math.sin(now / 1500 + f.v * 90) * 0.006) * W, f.y * gy, f.s, f.s, f.s > 4 ? '#ffffff' : '#c9d8ea'); }
        const u = 6; for (let x = 0; x < W; x += u) { const y = gy + Math.round(Math.sin(x / 190) * 2 + Math.sin(x / 67)) * u / 2; px(x, y, u, H - y, '#eaf1f9'); px(x, y, u, u, '#ffffff'); }
        px(0, gy + (H - gy) * 0.45, W, H, '#dbe6f2'); px(0, gy + (H - gy) * 0.75, W, H, '#cad8e8');
        const run = g.st === 'run', hurt = g.st === 'hurt', x = g.x * W, y = feet + g.off * 10 * s + (hurt ? -Math.abs(Math.sin((now - g.hitAt) / 90)) * 3 * s : run ? -Math.abs(Math.sin(now / 70)) * s : 0);
        const thr = now - (g.throwAt || -9e3) < 320;
        ctx.save(); if (!run || g.off > 0.05) { ctx.beginPath(); ctx.rect(0, 0, W, feet + 3 * s); ctx.clip(); } // ducked: his legs don't show under the wall
        man(x, y, s, { santa: d.xmas(), jersey: d.outfit(), frame: run ? (Math.floor(now / 110) % 2 ? 'walkA' : 'walkB') : 'stand', angry: hurt, pose: hurt ? 'cheer' : thr ? 'wave' : null, t: now, talk: hurt ? 1 : 0, look: clamp(Math.round((mouse.x - x) / 200), -1, 1) });
        ctx.restore();
        if (hurt) for (const [a, b, r] of [[-2, -17, 2.4], [3, -14, 1.8], [0, -8, 2.2]]) disc(x + a * s, y + b * s, r * s, s, '#f7fbff');
        for (const f of g.forts) snow.fort(f * W, feet + 3 * s, s);
        for (const b of g.balls) {
          const k = clamp((now - b.at) / b.dur, 0, 1), bx = lerp(b.x0, b.tx, k), by = lerp(b.y0, b.ty, k) - Math.sin(k * Math.PI) * (b.foe ? 60 : 90), r = b.foe ? lerp(8, 58, k * k) : lerp(30, 9, k);
          b.x = bx; b.y = by; b.r = r;
          disc(bx, by, r, Math.max(3, r / 6), b.foe && k > 0.6 && Math.floor(now / 80) % 2 ? '#ffe0e0' : '#dfe9f5', '#ffffff');
        }
        drawBits(dt);
        g.splats = g.splats.filter((q) => now - q.at < 2600);
        for (const q of g.splats) { const k = (now - q.at) / 2600; ctx.save(); ctx.globalAlpha = 0.95 * (1 - k * k); for (const [a, b, r] of q.blobs) disc(q.x + a, q.y + b + k * r * 1.5, r * (1 - k * 0.3), 7, '#f7fbff'); ctx.restore(); }
        snow.aim();
        hud({ title: snow.title, l: `${yx('انت', 'انتي')} ${num(g.you)}`, r: `${d.NAME} ${num(g.bob)}`, time: Math.ceil(g.left / 1000) });
      },
      fort(x, y, s) { // blocks of snow
        for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) {
          const w = 4.4 * s, h = 3.6 * s, X = x - 13.2 * s + c * w + (r % 2 ? 0 : 0), Y = y - (r + 1) * h;
          if (r === 3 && (c === 0 || c === 5)) continue;
          px(X, Y, w, h, '#c6d6e8'); px(X, Y, w - s / 2, h - s / 2, (r + c) % 3 ? '#edf4fb' : '#e2ecf7'); px(X, Y, w - s / 2, s / 2, '#ffffff');
        }
      },
      aim() { const r = 13, c = g.now < g.cool ? 'rgba(255,255,255,.4)' : '#ff5d5d'; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) px(mouse.x + a * r - 2 - (a ? 4 : 0), mouse.y + b * r - 2 - (b ? 4 : 0), a ? 12 : 4, b ? 12 : 4, c); px(mouse.x - 2, mouse.y - 2, 4, 4, '#fff'); },
      land(b, s, gy, feet) {
        const x = g.x * W, top = feet + g.off * 10 * s - 25 * s, behind = g.forts.some((f) => Math.abs(f * W - b.tx) < 13 * s), bottom = behind ? feet - 11.4 * s : feet;
        if (g.st !== 'hurt' && Math.abs(b.tx - x) < 8 * s && b.ty > top - s && b.ty < bottom) {
          g.you++; g.st = 'hurt'; g.hitAt = g.now; g.until = g.now + 750; g.off = 0; puff(b.tx, b.ty, 22); d.sfx('hit');
          pop(['آآآه!', 'في وشي؟! 😤', 'بارد بارد بارد 🥶', yx('ماشي هتشوف!', 'ماشي هتشوفي!')][g.you % 4], '#8fd3ff', [clamp(x, 160, W - 160), top - 30]);
        } else { puff(b.tx, b.ty, 9); d.sfx('miss'); }
      },
      splat(b) {
        g.bob++; d.sfx('splat');
        g.splats.push({ x: b.tx, y: b.ty, at: g.now, blobs: [[0, 0, 62], ...Array.from({ length: 9 }, () => { const a = rand(0, 6.28), r = rand(50, 125); return [Math.cos(a) * r, Math.sin(a) * r, rand(8, 28)]; })] });
        pop(['جبتك! 😂', yx('خد دي!', 'خدي دي!'), 'ههههههه', 'في عينك!'][g.bob % 4], '#ffcb47');
      },
      down(x, y) {
        const inc = g.balls.find((b) => b.foe && Math.hypot(b.x - x, b.y - y) < b.r + 16);
        if (inc) { inc.done = true; g.balls = g.balls.filter((b) => b !== inc); puff(x, y, 16); d.sfx('hit'); return; }
        if (g.now < g.cool) return;
        g.cool = g.now + 280; d.sfx('throw'); g.balls.push({ x0: W / 2 + (x - W / 2) * 0.35, y0: H + 20, tx: x, ty: y, at: g.now, dur: 330 });
      },
      finish() {
        const won = g.you > g.bob, even = g.you === g.bob;
        end({ id: 'snow', won, score: g.you, stats: { snowHits: g.you, snowWin: won ? 1 : 0 },
          text: won ? `❄️ كسبت${yx('', 'ي')} حرب التلج ${num(g.you)} - ${num(g.bob)}!` : even ? `❄️ تعادل ${num(g.you)} - ${num(g.bob)}... ${yx('محظوظ', 'محظوظة')}!` : `❄️ أنا كسبت ${num(g.bob)} - ${num(g.you)} 😎 ${yx('روح اتدفى', 'روحي اتدفي')}` });
      },
    };

    // ================= penalties =================
    const pens = {
      title: '⚽ ضربات جزاء', intro: () => yx('دوس والدايرة صغيرة = شوطة دقيقة', 'دوسي والدايرة صغيرة = شوطة دقيقة'), sub: () => `وبعدها ${gx('بوب يشوط', 'نوجا تشوط')} ${yx('وانت الحارس: حرّك', 'وانتي الحارس: حرّكي')} الماوس بس`,
      init() { Object.assign(g, { you: [], bob: [], turn: 'you', ph: 'aim', at: g.now, k: { x: 0, y: 0, rot: 0 }, glove: { x: W / 2, y: H * 0.45 }, idle: g.now }); },
      geo() { const gw = Math.min(W * 0.5, 680, H * 0.95), gh = gw * 0.38, line = H * 0.6; return { gw, gh, x0: (W - gw) / 2, x1: (W + gw) / 2, y0: line - gh, line, spot: [W / 2, H * 0.86], ks: (gh * 0.8) / 24 }; },
      ring() { return 0.5 + 0.5 * Math.cos((g.now - g.at) / 230); }, // 1 = wide, 0 = tight
      next() {
        const a = g.you.length, b = g.bob.length, sum = (l) => l.filter(Boolean).length;
        if (a === b) { // a full round
          const s1 = sum(g.you), s2 = sum(g.bob), left = Math.max(0, 5 - a);
          if (Math.abs(s1 - s2) > left || (a >= 5 && s1 !== s2) || a >= 9) return pens.finish(s1, s2);
          if (a === 5) pop('موت فجأة! 😱', '#ff7a7a');
        }
        g.turn = a > b ? 'bob' : 'you'; g.ph = g.turn === 'you' ? 'aim' : 'run'; g.at = g.now; g.idle = g.now; g.k = { x: 0, y: 0, rot: 0 }; g.shot = null;
      },
      shoot(tx, ty) {
        const G = pens.geo(), side = Math.sign(tx - W / 2) || 1, read = Math.random() < 0.62;
        const kx = read ? clamp(tx - W / 2, -G.gw * 0.35, G.gw * 0.35) : -side * rand(0.12, 0.35) * G.gw;
        g.shot = { tx, ty, at: g.now, dur: 520, kx, ky: read && ty < G.line - G.gh * 0.55 ? G.gh * 0.16 : 0 }; g.ph = 'fly'; d.sfx('kick');
      },
      result(goal, line) {
        (g.turn === 'you' ? g.you : g.bob).push(goal); g.ph = 'res'; g.at = g.now; d.sfx(goal ? 'goal' : 'miss');
        pop(line, (g.turn === 'you') === goal ? '#7dff9a' : '#ff8a8a');
      },
      step(dt, live) {
        const G = pens.geo(), now = g.now, sh = g.shot;
        dim('rgba(12,20,26,.66)');
        const n = 12, sw = W / n; for (let i = 0; i < n; i++) px(i * sw, G.line, sw + 1, H - G.line, i % 2 ? '#3f9b4a' : '#48a854'); px(0, G.line, W, 5, '#e9f6ea'); px(0, G.line - 5, W, 5, '#2f7a39');
        disc(...G.spot, 7, 4, '#e9f6ea');
        // net + posts
        ctx.fillStyle = 'rgba(255,255,255,.17)'; for (let x = G.x0; x <= G.x1; x += 18) ctx.fillRect(x, G.y0, 2, G.gh); for (let y = G.y0; y <= G.line; y += 18) ctx.fillRect(G.x0, y, G.gw, 2);
        for (const x of [G.x0 - 10, G.x1]) { px(x, G.y0 - 10, 10, G.gh + 12, '#f4f6f8'); px(x + 7, G.y0 - 10, 3, G.gh + 12, '#b9c3cc'); } px(G.x0 - 10, G.y0 - 10, G.gw + 20, 10, '#f4f6f8'); px(G.x0 - 10, G.y0 - 3, G.gw + 20, 3, '#b9c3cc');
        const jersey = d.jersey();

        if (g.turn === 'you') {
          let kx = Math.sin(now / 420) * G.gw * 0.05, ky = 0, rot = 0;
          if (sh) { const k = ease(clamp((now - sh.at - 70) / (sh.dur - 70), 0, 1)); kx = lerp(0, sh.kx, k); ky = sh.ky * k; rot = clamp(sh.kx / (G.gw * 0.35), -1, 1) * 1.15 * k; }
          man(W / 2 + kx, G.line + 3 - ky, G.ks, { jersey, pose: sh ? 'cheer' : null, t: sh ? 0 : now, frame: 'stand', look: clamp(Math.round((mouse.x - W / 2) / 90), -1, 1), angry: g.ph === 'res' && g.you.at(-1) }, rot);
          let bx = G.spot[0], by = G.spot[1] - 20, r = 24;
          if (sh) { const k = clamp((now - sh.at) / sh.dur, 0, 1); bx = lerp(bx, sh.tx, k); by = lerp(by, sh.ty, k) - Math.sin(k * Math.PI) * 26; r = lerp(24, 12, k);
            if (g.ph === 'res' && !g.saved) by = Math.min(G.line - 12, sh.ty + ((now - g.at) / 26) ** 1.5); if (g.ph === 'res' && g.saved) { by += (now - g.at) * 0.35; bx += (now - g.at) * 0.2 * (sh.tx > W / 2 ? 1 : -1); }
            if (g.ph === 'fly' && k >= 1) {
              const cx = W / 2 + sh.kx, inside = sh.tx > G.x0 + 8 && sh.tx < G.x1 - 8 && sh.ty > G.y0 + 6 && sh.ty < G.line + 4;
              const mid = G.line - G.gh * 0.42 - sh.ky, save = inside && Math.abs(sh.tx - cx) < G.gw * 0.115 && Math.abs(sh.ty - mid) < G.gh * 0.46; g.saved = save;
              pens.result(inside && !save, !inside ? 'برّه! 🙈' : save ? ['مسكتها! 🧤', 'عليّا أنا؟ 😎', `${yx('شوط', 'شوطي')} أقوى!`][Math.floor(rand(0, 3))] : 'جووووول! ⚽');
            } }
          pens.ball(bx, by, r, sh ? now / 60 : 0);
          if (g.ph === 'aim' && live) {
            const rr = 9 + pens.ring() * G.gw * 0.1; ctx.save(); ctx.strokeStyle = pens.ring() < 0.25 ? '#7dff9a' : '#ffcb47'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(mouse.x, mouse.y, rr, 0, 6.283); ctx.stroke(); ctx.restore(); px(mouse.x - 2, mouse.y - 2, 5, 5, '#fff');
            if (now - g.idle > 40e3) return stop();
          }
        } else {
          const t = now - g.at, sx = G.spot[0], sy = G.spot[1]; // Bob takes it: he's seen from behind, you are the gloves
          const max = G.gw * 1.5 * dt / 1000, mx = clamp(mouse.x, G.x0 + 20, G.x1 - 20) - g.glove.x, my = clamp(mouse.y, G.y0 + 20, G.line - 20) - g.glove.y, dist = Math.hypot(mx, my) || 1, mv = Math.min(1, max / dist);
          if (live && g.ph !== 'res') { g.glove.x += mx * mv; g.glove.y += my * mv; }
          if (g.ph === 'run' && t > 1500 && live) { const wide = Math.random() < 0.08; g.shot = { at: now, dur: 640 - Math.min(4, g.bob.length) * 25, tx: wide ? (Math.random() < 0.5 ? G.x0 - 40 : G.x1 + 40) : W / 2 + rand(-0.44, 0.44) * G.gw, ty: G.line - rand(0.12, 0.88) * G.gh }; g.ph = 'fly'; d.sfx('kick'); }
          const s2 = g.shot; let bx = sx, by = sy - 20, r = 24;
          if (s2) { const k = clamp((now - s2.at) / s2.dur, 0, 1); bx = lerp(sx, s2.tx, k); by = lerp(sy - 20, s2.ty, k) - Math.sin(k * Math.PI) * 22; r = lerp(24, 13, k);
            if (g.ph === 'res') { if (g.saved) { bx = g.glove.x; by = g.glove.y; } else by = Math.min(G.line - 12, s2.ty + ((now - g.at) / 26) ** 1.5); }
            if (g.ph === 'fly' && k >= 1) {
              const out = s2.tx < G.x0 || s2.tx > G.x1; g.saved = !out && Math.hypot(s2.tx - g.glove.x, s2.ty - g.glove.y) < G.gw * 0.085 + 10;
              pens.result(!out && !g.saved, out ? 'برّه! الأرض زحلقتني 😅' : g.saved ? yx('صدّيتها يا وحش! 🧤', 'صدّيتيها يا وحشة! 🧤') : 'جووووول ليا! 😎');
            } }
          pens.gloves(g.glove.x, g.glove.y, G.gw / 170);
          if (s2) pens.ball(bx, by, r, now / 60);
          const run = g.ph === 'run' ? clamp((t - 700) / 800, 0, 1) : 1, bs = G.ks * 1.35;
          if (!s2) pens.ball(sx, sy - 20, 24, 0);
          man(sx - (1 - run) * 150 - 46, sy + 34 + (1 - run) * 46, bs, { back: true, jersey, frame: run > 0 && run < 1 ? (Math.floor(now / 100) % 2 ? 'walkA' : 'walkB') : s2 && now - s2.at < 260 ? 'walkA' : 'stand', pose: g.ph === 'res' && g.bob.at(-1) ? 'cheer' : null, t: now }, s2 && now - s2.at < 220 ? -0.14 : 0);
        }
        drawBits(dt);
        if (g.ph === 'res' && now - g.at > 1350) pens.next();
        if (!g) return;
        const dots = (l) => Array.from({ length: Math.max(5, l.length) }, (_, i) => (l[i] == null ? '⚪' : l[i] ? '🟢' : '🔴')).join('');
        hud({ title: pens.title, l: `${yx('انت', 'انتي')} ${dots(g.you)}`, r: `${d.NAME} ${dots(g.bob)}`, time: '' });
      },
      ball(x, y, r, a) { const u = Math.max(2, r / 6); disc(x, y, r, u, '#f3f5f7', '#ffffff'); for (let i = 0; i < 4; i++) { const q = a + i * 1.57; disc(x + Math.cos(q) * r * 0.62, y + Math.sin(q) * r * 0.62, r * 0.2, u, '#22262e'); } disc(x, y, r * 0.2, u, '#22262e'); },
      gloves(x, y, u) { for (const s of [-1, 1]) { const X = x + s * 7 * u; px(X - 5 * u, y - 4 * u, 10 * u, 9 * u, '#ff9f1c'); for (let i = 0; i < 4; i++) px(X - 5 * u + i * 2.6 * u, y - 9 * u + (i === 0 || i === 3 ? u : 0), 2 * u, 6 * u, '#ffb84d'); px(X - s * 5 * u - (s > 0 ? 3 * u : 0), y - 2 * u, 3 * u, 4 * u, '#ffb84d'); px(X - 4 * u, y + 5 * u, 8 * u, 3 * u, '#22262e'); px(X - 3 * u, y - 2 * u, 6 * u, 4 * u, '#e07f00'); } },
      down(x, y) {
        if (g.turn !== 'you' || g.ph !== 'aim') return;
        const G = pens.geo(), r = Math.sqrt(Math.random()) * pens.ring() * G.gw * 0.1, a = rand(0, 6.283); pens.shoot(x + Math.cos(a) * r, y + Math.sin(a) * r);
      },
      finish(a, b) {
        const saves = g.bob.length - b, won = a > b;
        end({ id: 'pens', won, score: a, stats: { penGoals: a, penSaves: saves, penWin: won ? 1 : 0 },
          text: won ? `⚽ كسبت${yx('', 'ي')} ${num(a)} - ${num(b)}! ${gx('معلش يا بوب', 'معلش يا نوجا')} 😭` : a === b ? `⚽ تعادل ${num(a)} - ${num(b)} بعد تعب` : `⚽ كسبتك ${num(b)} - ${num(a)} 😎 ${yx('اتمرن وتعالى', 'اتمرني وتعالي')}` });
      },
    };

    // ================= catch me =================
    const catchMe = {
      title: '🏃 امسكني', intro: () => `${yx('امسك', 'امسكي')} ${d.NAME} بالماوس قبل الوقت ما يخلص`, sub: () => `كل مسكة ${gx('بيبقى أسرع', 'بتبقى أسرع')}`,
      init() { Object.assign(g, { left: 30e3, n: 0, x: W * 0.5, y: H * 0.6, vx: 0, vy: 0, free: 0, tired: 0, goal: [W * 0.2, H * 0.4], turnAt: 0 }); },
      step(dt, live) {
        const s = d.S * 1.05, now = g.now, k = dt / 1000;
        dim('rgba(16,18,28,.35)');
        if (live) {
          g.left -= dt; if (g.left <= 0) return catchMe.finish();
          const cx = g.x, cy = g.y - 12 * s, dx = cx - mouse.x, dy = cy - mouse.y, near = Math.hypot(dx, dy) || 1, sp = Math.min(W * 0.52, 330 + g.n * 34);
          if (now > g.turnAt || Math.hypot(g.goal[0] - g.x, g.goal[1] - g.y) < 40) { g.turnAt = now + rand(500, 1300); g.goal = [rand(60, W - 60), rand(26 * s + 70, H - 10)]; }
          let ax = g.goal[0] - g.x, ay = g.goal[1] - g.y; const al = Math.hypot(ax, ay) || 1; ax /= al; ay /= al;
          if (near < 190) { const f = (1 - near / 190) * 2.6; ax += (dx / near) * f; ay += (dy / near) * f; } // runs from your mouse
          for (const [v, lo, hi, i] of [[g.x, 60, W - 60, 0], [g.y, 26 * s + 60, H - 8, 1]]) { const m = 110; const push = v < lo + m ? (lo + m - v) / m : v > hi - m ? -(v - hi + m) / m : 0; if (i) ay += push * 1.5; else ax += push * 1.5; }
          if (!g.tired && Math.random() < k * 0.22) g.tired = now + 750; if (g.tired && now > g.tired) g.tired = 0;
          const want = g.tired && now > g.free ? 40 : now < g.free ? sp * 1.9 : sp, l = Math.hypot(ax, ay) || 1;
          g.vx += ((ax / l) * want - g.vx) * Math.min(1, dt / 90); g.vy += ((ay / l) * want - g.vy) * Math.min(1, dt / 90);
          g.x = clamp(g.x + g.vx * k, 40, W - 40); g.y = clamp(g.y + g.vy * k, 26 * s + 50, H - 4);
          if (Math.hypot(g.vx, g.vy) > 200 && Math.random() < dt / 60) puff(g.x, g.y, 1, 'rgba(230,230,240,.75)', 0.06);
        }
        drawBits(dt);
        const run = Math.hypot(g.vx, g.vy) > 90, hop = run ? Math.abs(Math.sin(now / 65)) * 1.4 * s : 0;
        px(g.x - 6 * s, g.y - 2, 12 * s, 5, 'rgba(0,0,0,.28)');
        man(g.x, g.y - hop, s, { santa: d.xmas(), jersey: d.outfit(), frame: run ? 'walk' : 'stand', step: run ? (g.vx < 0 ? 11 - (Math.floor(now / 32) % 12) : Math.floor(now / 32) % 12) : 0, look: Math.sign(g.vx), talk: g.tired ? 1 : 0, pose: now < g.free ? 'cheer' : null, t: now }, clamp(g.vx / 2200, -0.22, 0.22));
        if (g.tired && now > g.free) text('😮‍💨', g.x + 9 * s, g.y - 24 * s, 22);
        hud({ title: catchMe.title, l: `مسكت ${num(g.n)}`, r: `أحسن رقم ${num(Math.max(g.best || 0, g.n))}`, time: Math.ceil(g.left / 1000) });
      },
      down(x, y) {
        const s = d.S * 1.05;
        if (g.now > g.free && Math.abs(x - g.x) < 9 * s + 6 && y > g.y - 27 * s && y < g.y + 8) {
          g.n++; g.free = g.now + 520; g.tired = 0; g.turnAt = 0; puff(x, y, 16, '#ffcb47'); d.sfx('catch');
          pop([yx('آه مسكتني!', 'آه مسكتيني!'), 'لأ لأ لأ!', 'إيدك تقيلة 😂', yx('سيبني!', 'سيبيني!')][g.n % 4], '#ffcb47', [clamp(g.x, 140, W - 140), Math.max(90, g.y - 32 * s)]);
          g.goal = [g.x < W / 2 ? W - 90 : 90, rand(H * 0.3, H - 20)]; g.turnAt = g.now + 700;
        } else { puff(x, y, 5, '#9aa3b5'); d.sfx('miss'); }
      },
      finish() {
        const rec = g.n > (g.best || 0);
        end({ id: 'catch', won: rec, score: g.n, stats: { catch: g.n }, text: rec && g.best ? `🏃 رقم قياسي جديد: ${num(g.n)} مسكة!` : g.n ? `🏃 مسكتني ${num(g.n)} ${g.n > 2 && g.n < 11 ? 'مرات' : 'مرة'}${rec ? '' : ` - الرقم القياسي ${num(g.best)}`}` : `🏃 ولا مرة؟ أنا أسرع من النت بتاعك 😂` });
      },
    };

    const GAMES = { snow, pens, catch: catchMe };
    function start(id, best = 0) {
      if (!GAMES[id]) return false;
      [W, H] = d.size(); mouse.x = W / 2; mouse.y = H * 0.45;
      g = { id, best, now: performance.now(), bits: [], pop: null, count: performance.now() + 3200, last: 0 };
      GAMES[id].init(); return true;
    }
    function end(result) { g = null; d.hud(null); d.onEnd(result); }
    function stop() { if (!g) return; g = null; d.hud(null); d.onEnd(null); }
    function step(now, dt) {
      if (!g) return;
      [W, H] = d.size(); g.now = now;
      const G = GAMES[g.id], left = g.count - now, live = left <= 0;
      ctx.save();
      try { G.step(dt, live); if (g && live) drawPop(); } finally { ctx.restore(); }
      if (!g || live) return;
      const n = Math.ceil(left / 1000);
      if (n !== g.last) { g.last = n; d.sfx(n > 0 && n < 4 ? 'tick' : 'none'); if (g.id === 'pens') g.idle = now; }
      dim('rgba(8,10,18,.35)');
      text(G.intro(), W / 2, H * 0.3, 30); text(G.sub(), W / 2, H * 0.3 + 44, 19, '#cfd5e4');
      if (n <= 3) text(num(n), W / 2, H * 0.52, 60 + (left % 1000) / 16, '#ffcb47');
    }
    return {
      start, stop, step, get active() { return Boolean(g); }, get id() { return g?.id; }, get state() { return g; },
      move(x, y) { mouse.x = x; mouse.y = y; },
      down(x, y) { mouse.x = x; mouse.y = y; if (g && performance.now() >= g.count) { g.now = performance.now(); GAMES[g.id].down(x, y); } },
    };
  }
  return { create };
})();
