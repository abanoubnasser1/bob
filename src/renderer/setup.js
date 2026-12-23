/* global Sprite */
// Setup window: pick Bob / Noga, then the few things they need. Everything is saved locally in config.json.
(async () => {
  const $ = (id) => document.getElementById(id);
  const info = await window.setup.info();
  const STEPS = ['who', 'you', 'keys', 'mail', 'extras', 'done'];
  const NAMES = { bob: 'بوب', noga: 'نوجا' };
  let step = 0, persona = info.persona || '', gender = info.gender || 'm', warnedKey = false, saving = false;

  // ---- wording: s(boy, girl) for the assistant, u(boy, girl) for you ----
  const s = (m, f) => (persona === 'noga' ? f : m);
  const u = (m, f) => (gender === 'f' ? f : m);
  const texts = () => {
    const n = NAMES[persona] || 'بوب';
    return {
      'you-title': `${n} ${s('عايز يتعرف', 'عايزة تتعرف')} ${u('عليك', 'عليكي')} 🙂`,
      'you-gender': `${n} ${s('يكلمك', 'تكلمك')} على إنك:`,
      'keys-lead': `عشان ${n} ${s('يتكلم بصوته ويفهم', 'تتكلم بصوتها وتفهم')} كلام${u('ك', 'ك')} ${s('ويلخصلك', 'وتلخصلك')} الأخبار والإيميلات، ${s('محتاج', 'محتاجة')} مفتاح Gemini. المفتاح بيتحفظ على الجهاز ده بس.`,
      'mail-lead': `${n} ${s('هيقرالك', 'هتقرالك')} الإيميلات المهمة ${s('ويكتبلك', 'وتكتبلك')} مسودات ردود (عمر${s('ه ما بيبعت', 'ها ما بتبعت')} حاجة ${s('لوحده', 'لوحدها')}). ${u('تقدر تسيبه', 'تقدري تسيبيه')} فاضي.`,
      'extras-title': s('⚽ آخر حاجة', '🌸 آخر حاجة'),
      'loves-lead': `${u('تحب', 'تحبي')} ${n} ${s('يتابعلك', 'تتابعلك')} إيه كل صبح؟`,
      plants: `${n} ${s('يفكرك', 'تفكرك')} ${u('تسقي', 'تسقي')} الزرع كل ٣ أيام 🪴`,
      'teams-lead': `${u('تحب', 'تحبي')} ${n} ${s('يتابعلك', 'تتابعلك')} ماتشات مين؟ (والأخبار بتاعتهم في الملخص الصبح)`,
      autostart: `${n} ${s('يفتح', 'تفتح')} مع الويندوز`,
      house: `بيت ${n} يبقى خلفية الديسكتوب (بيظهر لما مفيش برامج مفتوحة)`,
      'done-title': `تمام! ${n} ${s('جاي', 'جاية')} حالاً ✨`,
      'done-lead': `${s('هيظهر', 'هتظهر')} تحت جنب التاسك بار. ${u('دوس', 'دوسي')} ${s('عليه', 'عليها')} لأي حاجة، و Ctrl+Shift+Space ${u('عشان تكلم', 'عشان تكلمي')}${s('ه', 'ها')} بالصوت.`,
    };
  };
  function paintTexts() {
    const t = texts();
    document.querySelectorAll('[data-t]').forEach((el) => { el.textContent = t[el.dataset.t] || ''; });
    document.body.classList.toggle('noga', persona === 'noga');
    $('brand').textContent = persona ? NAMES[persona] : 'بوب & نوجا';
    // Noga: her interests first, football tucked away; Bob: football like before
    const girl = persona === 'noga';
    $('loves-box').style.display = girl ? '' : 'none';
    $('teams-box').style.display = girl ? 'none' : '';
    $('teams-more').style.display = girl ? '' : 'none';
    (girl ? $('teams-girl') : $('teams-box')).append($('teams'));
  }

  // ---- the two characters, alive (walking in place, blinking) ----
  const looks = info.looks;
  const cards = [...document.querySelectorAll('.card')];
  function drawChar(cv, look, scale, o) {
    const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height); g.imageSmoothingEnabled = false;
    Sprite.draw(g, Math.round((cv.width - 16 * scale) / 2), Math.round(cv.height - 24 * scale - 4), { ...look, scale }, o);
  }
  function tick(now) {
    const blink = now % 3400 < 140;
    cards.forEach((c) => {
      const p = c.dataset.persona, hov = c.matches(':hover') || c.classList.contains('sel');
      drawChar(c.querySelector('canvas'), looks[p], 7.5, { frame: hov ? (Math.floor(now / 220) % 2 ? 'walkA' : 'walkB') : 'stand', blink, talk: hov ? (Math.sin(now / 90) + 1) / 2 : 0 });
    });
    if (persona) {
      const mini = $('mini'); const g = mini.getContext('2d'); g.clearRect(0, 0, 64, 64); g.imageSmoothingEnabled = false;
      Sprite.draw(g, 0, 7, { ...looks[persona], scale: 4 }, { frame: 'stand', blink });
      if (STEPS[step] === 'done') drawChar($('hero'), looks[persona], 8, { frame: Math.floor(now / 200) % 2 ? 'walkA' : 'walkB', blink, mug: 'hand' });
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  cards.forEach((c) => c.addEventListener('click', () => {
    persona = c.dataset.persona;
    cards.forEach((x) => x.classList.toggle('sel', x === c));
    paintTexts(); err('');
    setTimeout(() => go(1), 250);
  }));
  if (persona) cards.find((c) => c.dataset.persona === persona)?.classList.add('sel');

  // ---- form values ----
  $('name').value = info.name || '';
  $('city').value = info.city || 'Cairo';
  const seg = $('gender');
  const paintGender = () => seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === gender));
  seg.addEventListener('click', (e) => { if (e.target.dataset.v) { gender = e.target.dataset.v; paintGender(); paintTexts(); } });
  paintGender();
  if (info.hasGemini) $('gemini').placeholder = '•••••••• (محفوظ - سيبه فاضي عشان يفضل زي ما هو)';
  if (info.hasClaude) $('claude').placeholder = '•••••••• (محفوظ)';
  $('gmail').value = info.gmail || '';
  if (info.hasGmailPass) $('gmailPass').placeholder = '•••••••• (محفوظ)';
  if (info.other) {
    $('other-box').open = true; $('oHost').value = info.other.host || ''; $('oUser').value = info.other.user || '';
    if (info.other.hasPass) $('oPass').placeholder = '•••••••• (محفوظ)';
  }
  $('house').checked = info.house !== false;
  const picked = new Set(info.teams || []);
  for (const t of info.allTeams) {
    const l = document.createElement('label'); l.className = `team${picked.has(t.key) ? ' on' : ''}`;
    const sw = document.createElement('span'); sw.className = 'sw';
    for (const c of t.colors.slice(0, 2)) { const i = document.createElement('i'); i.style.background = c; sw.append(i); }
    const cb = document.createElement('input'); cb.type = 'checkbox'; cb.value = t.key; cb.checked = picked.has(t.key);
    cb.addEventListener('change', () => l.classList.toggle('on', cb.checked));
    l.append(cb, sw, document.createTextNode(t.name));
    $('teams').append(l);
  }
  const lovesOn = new Set(info.lovesOn || info.loves.map((x) => x.key)); // new install: all on
  for (const x of info.loves) {
    const l = document.createElement('label'); l.className = `team${lovesOn.has(x.key) ? ' on' : ''}`;
    const cb = document.createElement('input'); cb.type = 'checkbox'; cb.value = x.key; cb.checked = lovesOn.has(x.key);
    cb.addEventListener('change', () => l.classList.toggle('on', cb.checked));
    l.append(cb, Object.assign(document.createElement('span'), { className: 'ic', textContent: x.icon }), document.createTextNode(x.name));
    $('loves').append(l);
  }
  $('plants').checked = info.plants !== false;
  document.querySelectorAll('a[data-url]').forEach((a) => a.addEventListener('click', () => window.setup.open(a.dataset.url)));

  $('test').addEventListener('click', async () => {
    const k = $('gemini').value.trim(), out = $('test-out');
    if (!k) { out.className = 'bad'; out.textContent = '← حط المفتاح الأول'; return; }
    out.className = ''; out.textContent = '... بجرب';
    const r = await window.setup.checkGemini(k);
    out.className = r.ok ? 'ok' : 'bad'; out.textContent = r.ok ? '✓ المفتاح شغال' : `✗ ${r.error}`;
  });

  // ---- steps ----
  const dots = $('dots');
  STEPS.slice(0, -1).forEach(() => dots.append(document.createElement('i')));
  function err(t) { $('err').textContent = t; }
  function go(i) {
    step = Math.max(0, Math.min(STEPS.length - 1, i));
    document.querySelectorAll('.step').forEach((el) => el.classList.toggle('on', el.dataset.step === STEPS[step]));
    [...dots.children].forEach((d, k) => d.classList.toggle('on', k <= step));
    $('back').style.visibility = step > 0 && STEPS[step] !== 'done' ? 'visible' : 'hidden';
    $('next').style.visibility = STEPS[step] === 'who' && !persona ? 'hidden' : STEPS[step] === 'done' ? 'hidden' : 'visible';
    $('next').textContent = STEPS[step] === 'extras' ? 'خلّصنا ✓' : 'يلا';
    err('');
    const first = document.querySelector('.step.on input:not([type=checkbox])');
    if (first) setTimeout(() => first.focus(), 50);
  }
  function valid() {
    const st = STEPS[step];
    if (st === 'who' && !persona) return 'اختار واحد الأول';
    if (st === 'you' && !$('name').value.trim()) return 'اكتب اسمك';
    if (st === 'keys' && !$('gemini').value.trim() && !info.hasGemini && !warnedKey) {
      warnedKey = true;
      return `من غير المفتاح ${s('مش هيعرف يتكلم', 'مش هتعرف تتكلم')} أو ${s('يلخص', 'تلخص')} حاجة. ${u('دوس', 'دوسي')} "يلا" تاني لو ${u('عايز تكمل', 'عايزة تكملي')} من غيره.`;
    }
    if (st === 'mail' && $('gmail').value.trim() && !$('gmailPass').value.trim() && !info.hasGmailPass) return 'محتاجين الـ App Password بتاع الجيميل (أو امسح الإيميل)';
    return '';
  }
  async function finish() {
    if (saving) return; saving = true; $('next').disabled = true;
    const form = {
      persona, name: $('name').value, gender, city: $('city').value,
      gemini: $('gemini').value, claude: $('claude').value,
      gmail: $('gmail').value, gmailPass: $('gmailPass').value.replace(/\s+/g, ''),
      other: { host: $('oHost').value, user: $('oUser').value, pass: $('oPass').value },
      teams: [...document.querySelectorAll('#teams input:checked')].map((c) => c.value),
      loves: [...document.querySelectorAll('#loves input:checked')].map((c) => c.value), plants: $('plants').checked,
      autostart: $('autostart').checked, house: $('house').checked, desktop: $('desktop').checked,
    };
    const r = await window.setup.save(form);
    if (r?.error) { saving = false; $('next').disabled = false; err(`حصلت مشكلة: ${r.error}`); return; }
    go(STEPS.indexOf('done'));
  }
  $('next').addEventListener('click', () => {
    const e = valid(); if (e) return err(e);
    if (STEPS[step] === 'extras') return finish();
    go(step + 1);
  });
  $('back').addEventListener('click', () => go(step - 1));
  addEventListener('keydown', (e) => { if (e.key === 'Enter' && STEPS[step] !== 'who' && STEPS[step] !== 'done') $('next').click(); });
  $('close').addEventListener('click', () => window.setup.quit());
  paintTexts(); go(0);
})();
