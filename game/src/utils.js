// Small math / noise helpers shared across modules.

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
// Frame-rate independent exponential approach.
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const wrapAngle = (a) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};

// Deterministic PRNG (mulberry32).
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Integer lattice hash -> [0,1). Used by value noise below and mirrored in GLSL.
export function hash2i(ix, iy) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

// Bilinear value noise over the integer lattice.
export function valueNoise2(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2i(ix, iy), b = hash2i(ix + 1, iy);
  const c = hash2i(ix, iy + 1), d = hash2i(ix + 1, iy + 1);
  return lerp(lerp(a, b, sx), lerp(c, d, sx), sy);
}

// Fractal brownian motion of valueNoise2.
export function fbm2(x, y, octaves = 4) {
  let sum = 0, amp = 0.5, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise2(x, y);
    norm += amp;
    x = x * 2.03 + 17.3;
    y = y * 2.03 - 9.1;
    amp *= 0.5;
  }
  return sum / norm;
}

// Uniform grid hash for fast nearest-point / obstacle queries.
export class SpatialHash {
  constructor(cellSize) {
    this.cell = cellSize;
    this.map = new Map();
  }
  _key(cx, cy) { return cx * 73856093 ^ cy * 19349663; }
  insert(x, y, data) {
    const cx = Math.floor(x / this.cell), cy = Math.floor(y / this.cell);
    const k = this._key(cx, cy);
    let arr = this.map.get(k);
    if (!arr) { arr = []; this.map.set(k, arr); }
    arr.push({ x, y, data });
  }
  // Nearest inserted point to (x,y); searches expanding cell rings.
  nearest(x, y, maxRings = 6) {
    const cx = Math.floor(x / this.cell), cy = Math.floor(y / this.cell);
    let best = null, bestD = Infinity;
    for (let r = 0; r <= maxRings; r++) {
      for (let ix = cx - r; ix <= cx + r; ix++) {
        for (let iy = cy - r; iy <= cy + r; iy++) {
          // Only scan the ring cells (interior already covered).
          if (r > 0 && Math.abs(ix - cx) !== r && Math.abs(iy - cy) !== r) continue;
          const arr = this.map.get(this._key(ix, iy));
          if (!arr) continue;
          for (const p of arr) {
            const dx = p.x - x, dy = p.y - y;
            const d = dx * dx + dy * dy;
            if (d < bestD) { bestD = d; best = p; }
          }
        }
      }
      if (best && bestD < (r * this.cell) * (r * this.cell)) break;
    }
    return best;
  }
  // All points within radius.
  query(x, y, radius, out = []) {
    out.length = 0;
    const c = Math.ceil(radius / this.cell);
    const cx = Math.floor(x / this.cell), cy = Math.floor(y / this.cell);
    const r2 = radius * radius;
    for (let ix = cx - c; ix <= cx + c; ix++) {
      for (let iy = cy - c; iy <= cy + c; iy++) {
        const arr = this.map.get(this._key(ix, iy));
        if (!arr) continue;
        for (const p of arr) {
          const dx = p.x - x, dy = p.y - y;
          if (dx * dx + dy * dy <= r2) out.push(p);
        }
      }
    }
    return out;
  }
}