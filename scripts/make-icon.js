// Draws the faces and writes assets/bob.png + bob.ico (from config.appearance) and assets/noga.png + noga.ico
// (Noga's look from src/main/persona.js). 256px PNG, ICO with 16/32/48/256. No dependencies: tiny PNG encoder below.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { config, ROOT } = require('../src/main/config');
const { PERSONAS } = require('../src/main/persona');

const a = config.persona === 'noga' ? PERSONAS.bob.appearance || require('../config.example.json').appearance : config.appearance;
const BOB_MAP = [
  '................',
  '......HHHH......',
  '....HHHHHHHH....',
  '...HHSSSSSSHH...',
  '...HSSSSSSSSH...',
  '..sGGGGSSGGGGs..',
  '..sGSESGGSESGs..',
  '..sSGGGssGGGSs..',
  '...bSBBBBBBSb...',
  '...bbSWWWWSbb...',
  '....bbbbbbbb....',
  '......SSSS......',
  '...TTTRRRRTTT...',
  '..TTTTtRRtTTTT..',
  '..TTTTtRRtTKTT..',
  '..TTTTTRRTTTTT..',
];
const BOB_COLORS = {
  H: a.hair, S: a.skin, s: a.skinShade, E: '#141414', W: '#fafafa', K: '#3b2a20',
  G: a.hasGlasses ? '#6f6f6f' : a.skin, // a touch lighter than in-game so it reads as metal at icon size
  B: a.hasMustache !== false ? a.beard : a.skin, b: a.hasBeard ? (a.stubble || a.beard) : a.skin,
  T: a.shirt, t: a.shirtShade, R: a.inner || a.shirtShade,
};

// Noga: curls around the face, rosy cheeks, smile, the lace neckline + a pink button
const n = PERSONAS.noga.appearance;
const NOGA_MAP = [
  '.....hHHHHh.....',
  '...hHHHHHHHHh...',
  '..HHHHHHHHHHHH..',
  '..HHHSSSSSSHHH..',
  '.hHHSSSSSSSSHHh.',
  '.HHsSSSSSSSSsHH.',
  '.HHSSESSSSESSHH.',
  'hHHSSSSssSSSSHHh',
  'HHHpSSSSSSSSpHHH',
  'HHHSSLWWWWLSSHHH',
  'hHHHsSSLLSSsHHHh',
  '.HhHH.SSSS.HHhH.',
  'hHHTTTRRRRTTTHHh',
  'HHTTTTTTTTTTTTHH',
  'HHTTTTTKTTTTTTHH',
  'HTTTTTTTTTTTTTTH',
];
const NOGA_COLORS = { H: n.hair, h: n.hairShine, S: n.skin, s: n.skinShade, E: '#141414', W: '#fafafa', p: n.blush, L: n.lips, T: n.dress, R: n.inner, K: n.buttons };
let MAP = BOB_MAP, COLORS = BOB_COLORS;

function rgba(size) {
  const k = size / 16;
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const c = COLORS[MAP[Math.floor(y / k)][Math.floor(x / k)]];
    if (!c) continue;
    const n = parseInt(c.slice(1), 16), i = (y * size + x) * 4;
    buf[i] = n >> 16; buf[i + 1] = (n >> 8) & 255; buf[i + 2] = n & 255; buf[i + 3] = 255;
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
for (const [name, map, colors] of [['bob', BOB_MAP, BOB_COLORS], ['noga', NOGA_MAP, NOGA_COLORS]]) {
  MAP = map; COLORS = colors;
  fs.writeFileSync(path.join(out, `${name}.png`), png(256));
  fs.writeFileSync(path.join(out, `${name}.ico`), ico([16, 32, 48, 256]));
  console.log(`wrote assets/${name}.png + assets/${name}.ico`);
}
