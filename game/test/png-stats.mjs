// Minimal PNG stats: average color per horizontal band + color variety.
// Catches black/blank screens without any image library.
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

const buf = readFileSync(new URL('./shot.png', import.meta.url));
let pos = 8; // skip signature
let width = 0, height = 0, bitDepth = 0, colorType = 0;
const idat = [];
while (pos < buf.length) {
  const len = buf.readUInt32BE(pos);
  const type = buf.toString('ascii', pos + 4, pos + 8);
  const data = buf.subarray(pos + 8, pos + 8 + len);
  if (type === 'IHDR') {
    width = data.readUInt32BE(0);
    height = data.readUInt32BE(4);
    bitDepth = data[8];
    colorType = data[9];
  } else if (type === 'IDAT') idat.push(data);
  pos += 12 + len;
}
if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
  console.log('unsupported png', { bitDepth, colorType });
  process.exit(1);
}
const ch = colorType === 6 ? 4 : 3;
const raw = inflateSync(Buffer.concat(idat));
const stride = width * ch;
// unfilter
const img = Buffer.alloc(height * stride);
let prev = Buffer.alloc(stride);
for (let y = 0; y < height; y++) {
  const ft = raw[y * (stride + 1)];
  const line = raw.subarray(y * (stride + 1) + 1, y * (stride + 1) + 1 + stride);
  const cur = img.subarray(y * stride, (y + 1) * stride);
  for (let x = 0; x < stride; x++) {
    const a = x >= ch ? cur[x - ch] : 0;
    const b = prev[x];
    const c = x >= ch ? prev[x - ch] : 0;
    let v = line[x];
    if (ft === 1) v += a;
    else if (ft === 2) v += b;
    else if (ft === 3) v += (a + b) >> 1;
    else if (ft === 4) {
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
    }
    cur[x] = v & 255;
  }
  prev = cur;
}

const bands = 6;
for (let bnd = 0; bnd < bands; bnd++) {
  let r = 0, g = 0, bl = 0, n = 0;
  const y0 = Math.floor((bnd * height) / bands), y1 = Math.floor(((bnd + 1) * height) / bands);
  for (let y = y0; y < y1; y += 2) {
    for (let x = 0; x < width; x += 2) {
      const k = y * stride + x * ch;
      r += img[k]; g += img[k + 1]; bl += img[k + 2]; n++;
    }
  }
  console.log(`band ${bnd} (y ${y0}-${y1}): rgb(${(r / n) | 0}, ${(g / n) | 0}, ${(bl / n) | 0})`);
}
// global variety
const set = new Set();
for (let i = 0; i < img.length; i += stride * 7 + ch * 13) {
  set.add((img[i] << 16) | (img[i + 1] << 8) | img[i + 2]);
  if (set.size > 5000) break;
}
console.log('distinct sampled colors:', set.size);