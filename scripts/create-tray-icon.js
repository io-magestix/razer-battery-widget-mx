/**
 * Draws the app's battery icon (no dependencies) and writes it as PNG:
 *   assets/tray-icon.png  32x32   tray icon shown while there are no device icons
 *   build/icon.png       256x256  .exe icon (electron-builder turns it into the .ico)
 * Run: node scripts/create-tray-icon.js
 */
const fs = require('fs');
const zlib = require('zlib');
const path = require('path');

const GREEN = [0, 255, 0];
const DARK = [16, 22, 16];

/** Is (x, y) inside the rounded rectangle x0..x1, y0..y1 with corner radius r? All in 0..1 units. */
function inRoundRect(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

/**
 * Colour at a point of the unit square: an upright battery with a green outline and terminal,
 * a dark inside and a green charge level filling the lower two thirds. Null = transparent.
 */
function colorAt(x, y) {
  const body = [0.2, 0.17, 0.8, 0.95, 0.11];
  const stroke = 0.075;
  if (inRoundRect(x, y, 0.38, 0.05, 0.62, 0.2, 0.04)) return GREEN; // terminal
  if (!inRoundRect(x, y, ...body)) return null;
  const [x0, y0, x1, y1, r] = body;
  const inner = [x0 + stroke, y0 + stroke, x1 - stroke, y1 - stroke, r - stroke];
  if (!inRoundRect(x, y, ...inner)) return GREEN; // outline
  const gap = 0.055;
  if (inRoundRect(x, y, inner[0] + gap, 0.42, inner[2] - gap, inner[3] - gap, 0.04)) return GREEN; // charge
  return DARK;
}

/** RGBA pixels with 4x4 supersampling, so edges stay smooth at every size. */
function renderPixels(size) {
  const N = 4;
  const px = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let pxl = 0; pxl < size; pxl++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < N; sy++) {
        for (let sx = 0; sx < N; sx++) {
          const c = colorAt((pxl + (sx + 0.5) / N) / size, (py + (sy + 0.5) / N) / size);
          if (!c) continue;
          r += c[0];
          g += c[1];
          b += c[2];
          a += 1;
        }
      }
      const o = (py * size + pxl) * 4;
      if (a > 0) {
        px[o] = Math.round(r / a);
        px[o + 1] = Math.round(g / a);
        px[o + 2] = Math.round(b / a);
        px[o + 3] = Math.round((255 * a) / (N * N));
      }
    }
  }
  return px;
}

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(size, rgba) {
  // Each scanline: filter byte 0, then the row's RGBA bytes.
  const raw = Buffer.alloc(size * (1 + size * 4));
  for (let y = 0; y < size; y++) rgba.copy(raw, y * (1 + size * 4) + 1, y * size * 4, (y + 1) * size * 4);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const root = path.join(__dirname, '..');
for (const [rel, size] of [['assets/tray-icon.png', 32], ['build/icon.png', 256]]) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, encodePng(size, renderPixels(size)));
  console.log(`Created ${rel} (${size}x${size})`);
}
