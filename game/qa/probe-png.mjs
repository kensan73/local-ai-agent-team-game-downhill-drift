import { readFileSync } from 'node:fs';
import zlib from 'node:zlib';
const buf = readFileSync(process.argv[2]);
let off = 8, w, h, bitDepth, colorType, idat = [];
while (off < buf.length) {
  const len = buf.readUInt32BE(off), type = buf.toString('ascii', off + 4, off + 8);
  if (type === 'IHDR') { w = buf.readUInt32BE(off + 8); h = buf.readUInt32BE(off + 12); bitDepth = buf[off + 16]; colorType = buf[off + 17]; }
  if (type === 'IDAT') idat.push(buf.subarray(off + 8, off + 8 + len));
  off += 12 + len;
}
const raw = zlib.inflateSync(Buffer.concat(idat));
const ch = colorType === 6 ? 4 : colorType === 2 ? 3 : 1;
const stride = w * ch;
const img = Buffer.alloc(h * stride);
let p = 0;
for (let y = 0; y < h; y++) {
  const f = raw[p++];
  const row = raw.subarray(p, p + stride); p += stride;
  for (let x = 0; x < stride; x++) {
    const a = x >= ch ? img[y * stride + x - ch] : 0;
    const b = y > 0 ? img[(y - 1) * stride + x] : 0;
    const c = x >= ch && y > 0 ? img[(y - 1) * stride + x - ch] : 0;
    let v = row[x];
    if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
    else if (f === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
    img[y * stride + x] = v & 255;
  }
}
// sample points given as x,y pairs
for (const spec of process.argv.slice(3)) {
  const [x, y] = spec.split(',').map(Number);
  const i = y * stride + x * ch;
  console.log(`${spec}: rgb(${img[i]},${img[i + 1]},${img[i + 2]})`);
}
// scan a horizontal band for saturated hues (report runs of blue/red/green pixels)
const scan = (y) => {
  const runs = [];
  let cur = null, start = 0;
  for (let x = 0; x < w; x++) {
    const i = y * stride + x * ch, r = img[i], g = img[i + 1], b = img[i + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    let tag = null;
    if (mx - mn > 60 && mx > 90) tag = b >= r && b >= g ? 'B' : g >= r ? 'G' : 'R';
    if (tag !== cur) { if (cur) runs.push(cur + (runs.length ? '' : '') + ':' + start + '-' + (x - 1)); cur = tag; start = x; }
  }
  if (cur) runs.push(cur + ':' + start + '-' + (w - 1));
  return runs.join(' ');
};
for (const y of process.argv[3] && process.env.SCAN ? process.env.SCAN.split(',').map(Number) : []) console.log('scan y=' + y + ':', scan(y));