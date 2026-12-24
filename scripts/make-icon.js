// Takes Bob's and Noga's faces from the app's own drawing (src/renderer/sprite.js) and writes assets/bob.png + bob.ico
// (from config.appearance) and assets/noga.png + noga.ico (Noga's look from src/main/persona.js).
// 256px PNG, ICO with 16/20/24/32/48/64/256. No dependencies: tiny PNG encoder below.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { config, ROOT } = require('../src/main/config');
const { PERSONAS } = require('../src/main/persona');

const a = config.persona === 'noga' ? PERSONAS.bob.appearance || require('../config.example.json').appearance : config.appearance;

// sprite.js draws on a canvas: a stand-in that just keeps the pixels
const doc = { createElement: () => { const c = { width: 0, height: 0 }; c.getContext = () => ({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: (d) => { c.data = d.data; } }); return c; } };
const Sprite = new Function('document', `${fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'sprite.js'), 'utf8')};return Sprite`)(doc);
function figure(look) { let c; Sprite.draw({ drawImage: (img) => { c = img; } }, 0, 0, look, { scale: 1 }); return c; }

// a square of the figure, `side` cells wide around his middle, from row `y0` down. Small sizes get the face alone.
const NEAR = { side: 32, y0: 22 }, FAR = { side: 42, y0: 22 };
let fig = null;
function rgba(size) {
  const { side, y0 } = size < 48 ? NEAR : FAR, x0 = 28 - side / 2;
  const whole = size >= side ? Math.floor(size / side) * side : size, pad = Math.floor((size - whole) / 2), k = side / whole; // whole pixels per cell when it fits
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < whole; y++) for (let x = 0; x < whole; x++) {
    let r = 0, g = 0, b = 0, al = 0, sum = 0; const N = 8; // average what falls in this pixel (when shrinking, dark lines count more: eyes, glasses)
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const q = (Math.floor(y0 + (y + (j + 0.5) / N) * k) * fig.width + Math.floor(x0 + (x + (i + 0.5) / N) * k)) * 4;
      if (!fig.data[q + 3]) continue;
      const w = k > 1 && fig.data[q] + fig.data[q + 1] + fig.data[q + 2] < 230 ? 3 : 1;
      r += fig.data[q] * w; g += fig.data[q + 1] * w; b += fig.data[q + 2] * w; sum += w; al++;
    }
    if (!al) continue;
    const p = ((y + (size - whole - pad)) * size + x + pad) * 4;
    buf[p] = r / sum; buf[p + 1] = g / sum; buf[p + 2] = b / sum; buf[p + 3] = Math.round(255 * al / (N * N));
  }
  return buf;
}

const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = (b) => { let c = -1; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size) {
  const px = rgba(size);
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
function ico(sizes) {
  const imgs = sizes.map(png);
  const head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
  let off = head.length;
  sizes.forEach((s, i) => {
    const e = 6 + i * 16;
    head[e] = s >= 256 ? 0 : s; head[e + 1] = s >= 256 ? 0 : s;
    head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(imgs[i].length, e + 8); head.writeUInt32LE(off, e + 12);
    off += imgs[i].length;
  });
  return Buffer.concat([head, ...imgs]);
}

const out = path.join(ROOT, 'assets');
fs.mkdirSync(out, { recursive: true });
for (const [name, look] of [['bob', a], ['noga', PERSONAS.noga.appearance]]) {
  fig = figure(look);
  fs.writeFileSync(path.join(out, `${name}.png`), png(256));
  fs.writeFileSync(path.join(out, `${name}.ico`), ico([16, 20, 24, 32, 48, 64, 256]));
  if (process.env.ICON_TEST) for (const z of [16, 20, 24, 32]) fs.writeFileSync(path.join(process.env.ICON_TEST, `${name}-${z}.png`), png(z));
  console.log(`wrote assets/${name}.png + assets/${name}.ico`);
}
