(async () => {
  const api = window.note;
  const n = await api.get();
  if (!n) return;
  const $ = (id) => document.getElementById(id);
  const COLORS = ['#fff3a3', '#ffc9de', '#c8f0c2', '#bfe3ff', '#e2d4ff'];

  const setColor = (c) => document.getElementById('note').style.setProperty('--c', c);
  setColor(n.color);
  $('text').value = n.text || '';
  $('pin').classList.toggle('on', Boolean(n.pinned));
  if (!n.text) $('text').focus();

  let t;
  $('text').addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => api.update({ text: $('text').value }), 300); });
  addEventListener('beforeunload', () => api.update({ text: $('text').value }));

  for (const c of COLORS) {
    const b = document.createElement('button');
    b.className = 'dot'; b.style.background = c; b.title = 'لون';
    b.onclick = () => { setColor(c); api.update({ color: c }); };
    $('dots').appendChild(b);
  }
  $('pin').onclick = () => { n.pinned = !n.pinned; $('pin').classList.toggle('on', n.pinned); api.update({ pinned: n.pinned }); };
  $('add').onclick = () => api.create();
  $('hide').onclick = () => { api.update({ text: $('text').value }); api.hide(); };
  $('del').onclick = () => { if (!$('text').value.trim() || confirm('تمسح النوتة دي؟')) api.remove(); };
})();
