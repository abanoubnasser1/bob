// The "let's play" card: the list of games, the small games played inside it (XO, rock-paper-scissors, guess the
// song), today's challenge, and the gifts it earns (things Bob wears + things for his house).
// eslint-disable-next-line no-unused-vars
const Play = (() => {
  const num = (n) => Number(n || 0).toLocaleString('ar-EG');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const pick = (l) => l[Math.floor(Math.random() * l.length)];
  const dayKey = (d = new Date()) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

  // in the order they're won, one a day. slot = where he wears it; room = it goes in the house
  const GIFTS = [
    { id: 'beanie', icon: '🧶', name: 'طاقية صوف', slot: 'hat' }, { id: 'trophy', icon: '🏆', name: 'كاس فوق المكتبة', room: true },
    { id: 'shades', icon: '🕶️', name: 'نضارة شمس', slot: 'face' }, { id: 'scarf', icon: '🧣', name: 'كوفية', slot: 'neck' },
    { id: 'arcade', icon: '🕹️', name: 'جهاز ألعاب قديم', room: true }, { id: 'cap', icon: '🧢', name: 'كاب', slot: 'hat' },
    { id: 'bowtie', icon: '🎀', name: 'ببيونة', slot: 'neck' }, { id: 'fish', icon: '🐠', name: 'حوض سمك', room: true },
    { id: 'tophat', icon: '🎩', name: 'برنيطة', slot: 'hat' }, { id: 'medal', icon: '🥇', name: 'ميدالية', slot: 'neck' },
    { id: 'guitar', icon: '🎸', name: 'جيتار', room: true }, { id: 'crown', icon: '👑', name: 'تاج', slot: 'hat' },
    { id: 'neon', icon: '⭐', name: 'نجمة نيون على الحيطة', room: true },
  ];

  // d: { $, el, api, NAME, GIRL, YOU_F, react(mood), start(id, best), say(pages, opts), record(ms) -> wav, music() -> bool, look(play) }
  function create(d) {
    const { $, el, api, NAME } = d;
    const gx = (m, f) => (d.GIRL ? f : m), yx = (m, f) => (d.YOU_F ? f : m);
    let P = { best: {}, day: null, gifts: [], wear: {}, room: [], days: 0 }, view = 'menu', song = null, seq = 0;
    const body = () => $('play-body'), save = () => api.play(P).catch(() => {});

    const DAILY = [
      { id: 'snow10', icon: '❄️', text: `${yx('صيب', 'صيبي')} ${NAME} ١٠ مرات في حرب تلج واحدة`, m: 'snowHits', need: 10, go: 'snow' },
      { id: 'xo1', icon: '❌', text: `${yx('اكسب', 'اكسبي')} ${NAME} مرتين في XO`, m: 'xoWin', need: 2, add: true, go: 'xo' },
      { id: 'pens3', icon: '⚽', text: `${yx('هات', 'هاتي')} ٣ أجوان في ضربات الجزاء`, m: 'penGoals', need: 3, go: 'pens' },
      { id: 'catch8', icon: '🏃', text: `${yx('امسك', 'امسكي')} ${NAME} ٨ مرات في نص دقيقة`, m: 'catch', need: 8, go: 'catch' },
      { id: 'rps1', icon: '✊', text: `${yx('اكسب', 'اكسبي')} ماتش حجر ورقة مقص`, m: 'rpsWin', need: 1, add: true, go: 'rps' },
      { id: 'song3', icon: '🎵', text: `${yx('اعرف', 'اعرفي')} ٣ أغاني من صوتها`, m: 'song', need: 3, add: true, go: 'song', music: true },
      { id: 'save2', icon: '🧤', text: `${yx('صدّ', 'صدّي')} ضربتين جزاء من ${NAME}`, m: 'penSaves', need: 2, go: 'pens' },
      { id: 'snowWin', icon: '☃️', text: `${yx('اكسب', 'اكسبي')} حرب التلج`, m: 'snowWin', need: 1, go: 'snow' },
      { id: 'tickle3', icon: '😂', text: `${yx('زغزغ', 'زغزغي')} ${NAME} ٣ مرات (${yx('حرّك', 'حرّكي')} الماوس ${gx('عليه', 'عليها')} رايح جاي بسرعة)`, m: 'tickle', need: 3, add: true },
    ];
    // today's challenge, kept until midnight; the song one only when there's music connected
    function today() {
      const k = dayKey();
      if (P.day?.date !== k) {
        const list = DAILY.filter((c) => !c.music || d.music()), t = new Date(), n = Math.floor(new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime() / 864e5 + 0.5);
        P.day = { date: k, id: list[n % list.length].id, n: 0, done: false }; save();
      }
      return DAILY.find((c) => c.id === P.day.id) || DAILY[0];
    }
    // counts what you just did towards today's challenge -> a line to show when that finished it, else ''
    function report(stats) {
      const c = today(), v = stats[c.m];
      if (P.day.done || !v) return '';
      P.day.n = c.add ? P.day.n + v : Math.max(P.day.n, v);
      if (P.day.n < c.need) { save(); if (view === 'menu') menu(); return ''; }
      P.day.done = true; P.days++;
      const gift = GIFTS.find((x) => !P.gifts.includes(x.id));
      if (gift) { P.gifts.push(gift.id); if (gift.room) P.room.push(gift.id); else P.wear[gift.slot] = gift.id; }
      save(); d.look(P); if (view === 'menu') menu();
      return gift ? `🎁 خلصت${yx('', 'ي')} تحدي النهارده! كسبت${yx('', 'ي')} ${gift.icon} ${gift.name}` : `🎉 خلصت${yx('', 'ي')} تحدي النهارده! (${num(P.days)} تحدي لحد دلوقتي)`;
    }
    const best = (id, v) => { if (v > (P.best[id] || 0)) { P.best[id] = v; save(); } };
    const note = (box, stats) => { const t = report(stats); if (t) { box.append(el('div', 'pl-gift', t)); d.react('celebrate'); } };

    // ---- the list ----
    const LIST = () => [
      { id: 'snow', icon: '❄️', name: 'حرب تلج', sub: P.best.snow ? `أحسن رقم ${num(P.best.snow)}` : `ارمي ${NAME} بالتلج` },
      { id: 'pens', icon: '⚽', name: 'ضربات جزاء', sub: P.best.pens ? `أكتر أجوان ${num(P.best.pens)}` : `${yx('شوط وصدّ', 'شوطي وصدّي')}` },
      { id: 'catch', icon: '🏃', name: 'امسكني', sub: P.best.catch ? `أحسن رقم ${num(P.best.catch)}` : 'نص دقيقة جري' },
      { id: 'song', icon: '🎵', name: `خمّن${yx('', 'ي')} الأغنية`, sub: P.best.song ? `أحسن رقم ${num(P.best.song)} من ٥` : 'من مزيكتك، وبصوتك' },
      { id: 'xo', icon: '❌', name: 'XO', sub: P.best.xo ? `كسبت${yx('', 'ي')} ${num(P.best.xo)} مرة` : `ضد ${NAME}` },
      { id: 'rps', icon: '✊', name: 'حجر ورقة مقص', sub: P.best.rps ? `كسبت${yx('', 'ي')} ${num(P.best.rps)} مرة` : 'أول واحد يوصل ٣' },
    ];
    function menu() {
      view = 'menu'; $('play-title').textContent = `🎮 ${yx('تلعب', 'تلعبي')} إيه؟`; $('play-back').classList.add('hidden');
      const box = body(); box.textContent = '';
      const c = today(), day = el('button', `pl-day${P.day.done ? ' done' : ''}`), mid = el('div', 'pl-mid'), bar = el('div', 'pl-bar'), fill = el('i');
      fill.style.width = `${Math.min(100, (P.day.n / c.need) * 100)}%`; bar.append(fill);
      mid.append(el('small', null, P.day.done ? 'تحدي النهارده خلص، بكرة واحد جديد' : 'تحدي النهارده'), el('b', null, c.text), bar);
      day.append(el('span', 'pl-ic', P.day.done ? '✅' : c.icon), mid, el('span', 'pl-n', P.day.done ? '' : `${num(Math.min(P.day.n, c.need))}/${num(c.need)}`));
      if (c.go && !P.day.done) day.onclick = () => open(c.go);
      box.append(day);
      const grid = el('div', 'pl-grid');
      for (const x of LIST()) {
        const b = el('button', 'pl-game'), t = el('div', 'pl-mid'); t.append(el('b', null, x.name), el('small', null, x.sub));
        b.append(el('span', 'pl-ic', x.icon), t); b.onclick = () => open(x.id); grid.append(b);
      }
      box.append(grid);
      const g = el('button', 'mini pl-gifts', `🎁 الهدايا ${num(P.gifts.length)}/${num(GIFTS.length)}`); g.onclick = gifts;
      const foot = el('div', 'sub-foot'); foot.append(g); box.append(foot);
    }
    function sub(title) { seq++; $('play-title').textContent = title; $('play-back').classList.remove('hidden'); const box = body(); box.textContent = ''; return box; }
    function open(id) {
      if (id === 'xo') return xo(); if (id === 'rps') return rps(); if (id === 'song') return songs(); if (id === 'gifts') return gifts(); if (id === 'menu' || !id) return menu();
      d.start(id, P.best[id] || 0);
    }
    const back = () => { leave(); menu(); };
    function leave() { seq++; if (song) { song = null; api.quiz('end').catch(() => {}); } view = 'menu'; }

    // ---- gifts ----
    function gifts() {
      view = 'gifts'; const box = sub('🎁 الهدايا');
      box.append(el('div', 'pl-hint', P.gifts.length ? `${yx('دوس', 'دوسي')} على الهدية ${yx('تلبّسها', 'تلبّسيها')} ل${NAME} أو ${yx('تشيلها', 'تشيليها')}` : 'كل تحدي يومي بيكسبك هدية'));
      const grid = el('div', 'pl-wear');
      for (const x of GIFTS) {
        const has = P.gifts.includes(x.id), on = has && (x.room ? P.room.includes(x.id) : P.wear[x.slot] === x.id);
        const b = el('button', `pl-item${on ? ' on' : ''}${has ? '' : ' locked'}`); b.append(el('span', null, has ? x.icon : '🔒'), el('small', null, has ? x.name : '؟؟؟'));
        b.disabled = !has;
        b.onclick = () => {
          if (x.room) P.room = on ? P.room.filter((i) => i !== x.id) : [...P.room, x.id]; else P.wear[x.slot] = on ? null : x.id;
          save(); d.look(P); gifts();
        };
        grid.append(b);
      }
      box.append(grid);
    }

    // ---- XO: good, but he slips now and then ----
    const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
    const won = (b, p) => LINES.find((l) => l.every((i) => b[i] === p));
    const open9 = (b) => b.map((v, i) => (v ? -1 : i)).filter((i) => i >= 0);
    function score(b, turn, depth) { // minimax, from Bob's side ('o')
      if (won(b, 'o')) return 10 - depth; if (won(b, 'x')) return depth - 10; const f = open9(b); if (!f.length) return 0;
      const s = f.map((i) => { b[i] = turn; const v = score(b, turn === 'o' ? 'x' : 'o', depth + 1); b[i] = null; return v; });
      return turn === 'o' ? Math.max(...s) : Math.min(...s);
    }
    function bobMove(b) {
      const f = open9(b), winNow = f.find((i) => { b[i] = 'o'; const w = won(b, 'o'); b[i] = null; return w; });
      if (winNow != null) return winNow;
      if (Math.random() < 0.3) return pick(f);
      let top = -99, m = f[0]; for (const i of f) { b[i] = 'o'; const v = score(b, 'x', 1); b[i] = null; if (v > top) { top = v; m = i; } } return m;
    }
    const tally = { xo: [0, 0], first: 'x' };
    function xo() {
      view = 'xo'; const box = sub('❌⭕ XO'), me = seq, b = Array(9).fill(null); let over = false, turn = tally.first;
      const line = el('div', 'pl-say'), grid = el('div', 'xo'), foot = el('div', 'sub-foot'); grid.dir = 'ltr';
      const cells = b.map((_, i) => { const c = el('button'); c.setAttribute('aria-label', `خانة ${i + 1}`); c.onclick = () => put(i, 'x'); grid.append(c); return c; });
      const again = el('button', 'mini accent', '🔁 تاني'); again.onclick = xo; again.style.visibility = 'hidden';
      const sc = el('span', 'pl-score'); const showScore = () => { sc.textContent = `${yx('انت', 'انتي')} ${num(tally.xo[0])} - ${num(tally.xo[1])} ${NAME}`; };
      foot.append(sc, again); box.append(line, grid, foot); showScore();
      const finish = () => {
        const wx = won(b, 'x'), wo = won(b, 'o'); if (!wx && !wo && open9(b).length) return false;
        over = true; again.style.visibility = ''; tally.first = tally.first === 'x' ? 'o' : 'x';
        for (const i of wx || wo || []) cells[i].classList.add('win');
        if (wx) { tally.xo[0]++; best('xo', (P.best.xo || 0) + 1); d.react('angry'); line.textContent = pick(['كنت سايبك تكسب 🙄', 'لأ لأ، تاني!', `ماشي... ${yx('ذكي', 'ذكية')} ${yx('انت', 'انتي')} 😤`]); note(box, { xoWin: 1 }); }
        else if (wo) { tally.xo[1]++; d.react('celebrate'); line.textContent = pick(['هههه سهلة! 😎', `${yx('ركز', 'ركزي')} شوية يا نجم 😂`, 'أنا مولود كسبان 💅', `عايز${yx('', 'ة')} دروس خصوصية؟ 🤓`]); }
        else line.textContent = 'تعادل... المرة الجاية بقى 😏';
        showScore(); return true;
      };
      function put(i, p) {
        if (over || b[i] || turn !== p) return;
        b[i] = p; cells[i].textContent = p === 'x' ? '✕' : '○'; cells[i].className = p; if (finish()) return;
        turn = p === 'x' ? 'o' : 'x'; if (turn === 'o') bobTurn(); else line.textContent = `دورك ${yx('يا بطل', 'يا بطلة')}`;
      }
      async function bobTurn() { line.textContent = pick(['امممم 🤔', 'بفكر...', 'ثانية كده...']); await wait(500 + Math.random() * 600); if (me === seq && !over) put(bobMove(b), 'o'); }
      if (turn === 'o') bobTurn(); else line.textContent = `${yx('ابدأ انت', 'ابدئي انتي')} (✕)`;
    }

    // ---- rock paper scissors: first to 3 ----
    const HANDS = [['✊', 'حجر'], ['✋', 'ورقة'], ['✌️', 'مقص']]; // each one beats the one before it
    function rps() {
      view = 'rps'; const box = sub('✊✋✌️ حجر ورقة مقص'), me = seq, hist = []; let a = 0, b = 0, busy = false;
      const ring = el('div', 'rps'), you = el('div', 'hand', '✊'), him = el('div', 'hand bob', '✊'), sc = el('b', 'rps-n', '٠ - ٠'), line = el('div', 'pl-say', `${yx('اختار', 'اختاري')}، وأول واحد يوصل ٣ يكسب`);
      const col = (h, n) => { const c = el('div'); c.append(h, el('small', null, n)); return c; };
      ring.append(col(you, yx('انت', 'انتي')), sc, col(him, NAME));
      const btns = el('div', 'rps-btns'); HANDS.forEach(([ic, n], i) => { const x = el('button', null, ic); x.title = n; x.onclick = () => go(i); btns.append(x); });
      box.append(ring, line, btns);
      async function go(i) {
        if (busy || me !== seq) return; busy = true;
        const usual = hist.length > 2 && Math.random() < 0.3 ? [0, 1, 2].sort((p, q) => hist.filter((h) => h === q).length - hist.filter((h) => h === p).length)[0] : null; // he notices your favourite
        const j = usual != null ? (usual + 1) % 3 : Math.floor(Math.random() * 3); hist.push(i);
        you.textContent = him.textContent = '✊'; ring.classList.add('shake');
        for (const t of ['حجر...', 'ورقة...', 'مقص!']) { line.textContent = t; await wait(290); if (me !== seq) return; }
        ring.classList.remove('shake'); you.textContent = HANDS[i][0]; him.textContent = HANDS[j][0];
        const r = (i - j + 3) % 3; if (r === 1) a++; else if (r === 2) b++;
        sc.textContent = `${num(a)} - ${num(b)}`;
        line.textContent = r === 0 ? 'زي بعض! تاني' : r === 1 ? pick(['ماشي ليك دي', 'حظ 🙄', 'لسه بدري']) : pick(['هاهاها 😎', 'قريت أفكارك 🧠', 'سهلة!']);
        if (a < 3 && b < 3) { busy = false; return; }
        btns.textContent = ''; const x = el('button', 'mini accent', '🔁 ماتش تاني'); x.onclick = rps; btns.append(x);
        if (a > b) { best('rps', (P.best.rps || 0) + 1); d.react('angry'); line.textContent = `${yx('كسبتني', 'كسبتيني')} ${num(a)} - ${num(b)}! عايز${gx('', 'ة')} أعيد 😤`; note(box, { rpsWin: 1 }); } else { d.react('celebrate'); line.textContent = `كسبتك ${num(b)} - ${num(a)} 😂 ${yx('متزعلش', 'متزعليش')}`; }
      }
    }

    // ---- guess the song: a few seconds of your own music, you say (or type) its name ----
    function songs() {
      view = 'song'; const box = sub('🎵 خمّن الأغنية'), me = seq; song = { n: 0, ok: 0 };
      const eq = el('div', 'eq'), line = el('div', 'pl-say'), form = el('form', 'song-ask'), inp = el('input'), mic = el('button', 'mini accent', '🎙️ قولها'), foot = el('div', 'sub-foot'), sc = el('span', 'pl-score'), replay = el('button', 'mini', '🔁 سمّعني تاني'), skip = el('button', 'mini', '🏳️ مش عارف');
      if (d.YOU_F) { mic.textContent = '🎙️ قوليها'; skip.textContent = '🏳️ مش عارفة'; replay.textContent = '🔁 سمّعني تاني'; $('play-title').textContent = '🎵 خمّني الأغنية'; }
      for (let i = 0; i < 14; i++) { const x = el('i'); x.style.animationDelay = `${-Math.random()}s`; eq.append(x); }
      mic.type = 'button'; inp.placeholder = 'أو اكتب اسمها هنا...'; inp.autocomplete = 'off'; form.append(inp, mic); foot.append(sc, replay, skip); box.append(eq, line, form, foot);
      const alive = () => me === seq && song;
      const lock = (on) => { for (const x of [inp, mic, replay, skip]) x.disabled = on; };
      const show = () => { sc.textContent = `${num(song.ok)} صح · أغنية ${num(Math.min(5, song.n))} من ٥`; };
      const fail = (t) => { eq.classList.remove('on'); line.textContent = t; const b = el('button', 'mini', 'رجوع'); b.onclick = back; form.replaceWith(b); foot.remove(); };
      async function clip(cmd) {
        lock(true); line.textContent = cmd === 'next' ? 'بجهّز أغنية...' : 'تاني أهي...';
        const r = await api.quiz(cmd).catch((e) => ({ error: e.message })); if (!alive()) return;
        if (r?.error || !r) return fail(`😕 ${r?.error || 'مقدرتش أشغّل أغنية'}`);
        eq.classList.add('on'); line.textContent = '👂 اسمع كويس...'; if (d.YOU_F) line.textContent = '👂 اسمعي كويس...';
        await wait(r.ms); if (!alive()) return;
        eq.classList.remove('on'); lock(false); line.textContent = 'إيه اسم الأغنية؟'; inp.focus();
      }
      async function next() { if (song.n >= 5) return finish(); song.n++; inp.value = ''; show(); await clip('next'); }
      async function answer(a) {
        lock(true); line.textContent = '🤔 ثانية...';
        const r = await api.quiz('answer', a).catch((e) => ({ error: e.message })); if (!alive()) return;
        if (r?.error) { lock(false); line.textContent = `😕 ${r.error}`; return; }
        if (r.unclear) { lock(false); line.textContent = `مسمعتش كويس، ${yx('قولها', 'قوليها')} تاني`; return; }
        if (r.right) { song.ok++; d.react('celebrate'); } line.textContent = `${r.right ? '✅ صح!' : a.skip ? '🏳️' : `❌ لأ${r.heard ? ` (سمعت: ${r.heard})` : ''}.`} ${r.right ? '' : 'دي '}${r.title}${r.artist ? ` - ${r.artist}` : ''}`;
        show(); if (r.right) note(box, { song: 1 });
        await wait(3200); if (alive()) next();
      }
      mic.onclick = async () => {
        lock(true); line.textContent = `🎙️ ${yx('قول', 'قولي')} الاسم دلوقتي...`; mic.classList.add('rec');
        const wav = await d.record(3800).catch(() => null); mic.classList.remove('rec'); if (!alive()) return;
        if (!wav) { lock(false); line.textContent = '🎙️ مش قادر أوصل للمايك، اكتبها'; return; } answer({ wav });
      };
      form.onsubmit = (e) => { e.preventDefault(); const t = inp.value.trim(); if (t && !inp.disabled) answer({ text: t }); };
      replay.onclick = () => clip('replay'); skip.onclick = () => answer({ skip: true });
      function finish() {
        const ok = song.ok; song = null; api.quiz('end').catch(() => {}); best('song', ok); eq.classList.remove('on');
        line.textContent = ok >= 4 ? `🔥 ${num(ok)} من ٥! ودانك دهب` : ok >= 2 ? `👏 ${num(ok)} من ٥، مش وحش` : `😅 ${num(ok)} من ٥... ${yx('انت', 'انتي')} متأكد${yx('', 'ة')} إن دي مزيكتك؟`;
        const b = el('button', 'mini accent', '🔁 تاني'); b.onclick = songs; form.replaceWith(b); foot.remove();
      }
      next();
    }

    // a big game ended (null = you quit): the result, with a way back in
    function ended(r) {
      if (!r) return;
      const line = report(r.stats || {}); best(r.id, r.score || 0);
      d.say([{ text: r.text, sub: line, actions: [{ id: 'game', input: { game: r.id }, label: 'تاني!' }, line ? { id: 'game', input: { game: 'gifts' }, label: 'شوف الهدايا' } : { id: 'game', input: { game: 'menu' }, label: 'لعبة تانية' }] }], { mood: line || !r.won ? 'celebrate' : 'angry' });
    }
    $('play-back').onclick = back;
    return {
      open, menu, leave, ended, back,
      count(stats) { const t = report(stats); if (t) d.say([{ text: t, actions: [{ id: 'game', input: { game: 'gifts' }, label: 'شوف الهدايا' }] }], { mood: 'celebrate' }); },
      async load() { const s = await api.play().catch(() => null); if (s) P = { ...P, ...s, best: s.best || {}, gifts: s.gifts || [], wear: s.wear || {}, room: s.room || [] }; d.look(P); },
      get state() { return P; }, get view() { return view; }, GIFTS,
    };
  }
  return { create };
})();
