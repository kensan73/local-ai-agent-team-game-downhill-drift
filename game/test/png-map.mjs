// Coarse ASCII luminance/hue map of the screenshot (32x16 blocks).
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

const buf = readFileSync(new URL('./shot.png', import.meta.url));
let pos = 8, width = 0, height = 0, colorType = 0;
const idat = [];
while (pos < buf.length) {
  const len = buf.readUInt32BE(pos);
  const type = buf.toString('ascii', pos + 4, pos + 8);
  const data = buf.subarray(pos + 8, pos + 8 + len);
  if (type === 'IHDR') { width = data.readUInt32BE(0); height = data.readUInt32BE(4); colorType = data[9]; }
  else if (type === 'IDAT') idat.push(data);
  pos += 12 + len;
}
const ch = colorType === 6 ? 4 : 3;
const raw = inflateSync(Buffer.concat(idat));
const stride = width * ch;
const img = Buffer.alloc(height * stride);
let prev = Buffer.alloc(stride);
for (let y = 0; y < height; y++) {
  const ft = raw[y * (stride + 1)];
  const line = raw.subarray(y * (stride + 1) + 1, y * (stride + 1) + 1 + stride);
  const cur = img.subarray(y * stride, (y + 1) * stride);
  for (let x = 0; x < stride; x++) {
    const a = x >= ch ? cur[x - ch] : 0, b = prev[x], c = x >= ch ? prev[x - ch] : 0;
    let v = line[x];
    if (ft === 1) v += a; else if (ft === 2) v += b; else if (ft === 3) v += (a + b) >> 1;
    else if (ft === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c); }
    cur[x] = v & 255;
  }
  prev = cur;
}

const CX = 40, CY = 20;
const chars = ' .:-=+*#%@';
for (let by = 0; by < CY; by++) {
  let row = '';
  for (let bx = 0; bx < CX; bx++) {
    let r = 0, g = 0, b = 0, n = 0;
    const x0 = Math.floor(bx * width / CX), x1 = Math.floor((bx + 1) * width / CX);
    const y0 = Math.floor(by * height / CY), y1 = Math.floor((by + 1) * height / CY);
    for (let y = y0; y < y1; y += 3) for (let x = x0; x < x1; x += 3) {
      const k = y * stride + x * ch;
      r += img[k]; g += img[k + 1]; b += img[k + 2]; n++;
    }
    r /= n; g /= n; b /= n;
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    let ci = Math.min(9, Math.floor(lum * 10));
    // tint marker: G-dominant = 'g', B-dominant = 'b', R-dominant = 'r'
    if (g > r + 12 && g > b + 6) ci = 'g';
    else if (b > r + 12 && b > g + 6) ci = 'b';
    else if (r > g + 18 && r > b + 18) ci = 'r';
    row += typeof ci === 'number' ? chars[ci] : ci;
  }
  console.log(row);
}