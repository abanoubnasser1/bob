// Dev helper for the house: load it in dev/preview.html (console: import('/dev/house-snap.js')) to
// render the room + live layer at full size and save it as a PNG next to the dev server (%TEMP%\bob-<name>.png).
window.snap = async (name, phase, opts = {}) => {
  const { house, bob } = window.__dbg(); const H = house.h; const u = opts.u || 4, AW = 242, AH = 178;
  H.forcePhase = phase;
  const c = document.createElement('canvas'); c.width = AW * u; c.height = AH * u; const g = c.getContext('2d');
  const art = house.ART.mkArt();
  house.drawRoom(art.getContext('2d'), phase, { wx: opts.wx || { temp: 24, sky: 'clear' } });
  g.fillStyle = '#333'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingEnabled = false; g.drawImage(art, 0, 0, AW * u, AH * u);
  const sx = H.hx, sy = H.hy, su = H.u; H.hx = 0; H.hy = 0; H.u = u;
  house.drawBob(g, performance.now(), bob, { blink: false, talk: opts.talk || 0, pill: () => {}, busy: false });
  H.hx = sx; H.hy = sy; H.u = su;
  let out = c;
  if (opts.crop) { const [x, y, w, h] = opts.crop; out = document.createElement('canvas'); out.width = w * u; out.height = h * u; out.getContext('2d').drawImage(c, x * u, y * u, w * u, h * u, 0, 0, w * u, h * u); }
  return fetch(`/__snap?name=${name}`, { method: 'POST', body: out.toDataURL() }).then((r) => r.text());
};
window.setBob = (act, pos) => {
  const { house } = window.__dbg(); const H = house.h; const a = house.ACTS[act];
  Object.assign(H, { act, pos: pos || [...a.spot], path: [], arrived: true, arrivedAt: performance.now() - 7000, actEnds: performance.now() + 6e5, face: a.face || 'f', flip: Boolean(a.flip) });
};
window.setDog = (pos, pose = 'sit', extra = {}) => {
  const d = window.__dbg().house.dog;
  Object.assign(d, { pos, path: [], pose, state: 'follow', until: performance.now() + 6e5, inBed: false, ...extra });
};
window.homeOn = () => { listeners['bob:desktop'](true); };
