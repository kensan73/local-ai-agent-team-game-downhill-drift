// Shared procedural noise, river geometry constants and wave functions.
// The JS noise here is mirrored by a GLSL implementation inside the water
// shader (src/world/water.js) so depth colouring can be evaluated per-pixel.

export const RIVER = {
  halfWidth: 11,          // water half-width (channel defined by |x - meander(z)|)
  a1: 22, f1: 0.014,      // meander harmonics
  a2: 11, f2: 0.036, p2: 1.7,
  a3: 4.5, f3: 0.075, p3: 0.6,
  bedDepth: 2.6,          // deepest point of the channel
  bankRise: 1.5,          // height of the bank crest (mirrored in water.js GLSL)
  bankWidth: 6.5,         // width of the sandy bank slope (mirrored in water.js GLSL)
  wallSlope: 0.22,        // valley wall rise per unit beyond the bank
  currentMax: 2.3,        // m/s of current at mid-channel
};

export const WORLD = { size: 520, half: 260 };

// --- tiny deterministic hash / value noise ---------------------------------

function hash2i(x, y) {
  // integer hash -> [0,1)
  let h = (x * 374761393 + y * 668265263) | 0;
  h = (h ^ (h >>> 13)) | 0;
  h = (h * 1274126177) | 0;
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

function smooth(t) { return t * t * (3 - 2 * t); }

export function valueNoise2(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = smooth(xf), v = smooth(yf);
  const a = hash2i(xi, yi), b = hash2i(xi + 1, yi);
  const c = hash2i(xi, yi + 1), d = hash2i(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function fbm2(x, y, octaves = 4) {
  let amp = 0.5, freq = 1, sum = 0, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise2(x * freq, y * freq);
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm; // [0,1]
}

export function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
export function lerp(a, b, t) { return a + (b - a) * t; }
export function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

// --- river shape -------------------------------------------------------------

export function meander(z) {
  const R = RIVER;
  return R.a1 * Math.sin(R.f1 * z) +
         R.a2 * Math.sin(R.f2 * z + R.p2) +
         R.a3 * Math.sin(R.f3 * z + R.p3);
}

export function meanderPrime(z) {
  const R = RIVER;
  return R.a1 * R.f1 * Math.cos(R.f1 * z) +
         R.a2 * R.f2 * Math.cos(R.f2 * z + R.p2) +
         R.a3 * R.f3 * Math.cos(R.f3 * z + R.p3);
}

// Signed distance-ish measure from the channel centreline.
export function riverDist(x, z) { return Math.abs(x - meander(z)); }

// Terrain height WITHOUT hills noise (the smooth river profile), used for
// placement tests and as the base of terrainHeight().
export function riverProfile(d) {
  const R = RIVER;
  const W = R.halfWidth;
  if (d < W) {
    const t = d / W;
    return -R.bedDepth * (1 - t * t);
  }
  if (d < W + R.bankWidth) {
    const t = (d - W) / R.bankWidth;
    return R.bankRise * smooth(t);
  }
  return R.bankRise + (d - W - R.bankWidth) * R.wallSlope;
}

// Full terrain height: river profile + hill noise masked away from channel.
export function terrainHeight(x, z) {
  const R = RIVER;
  const d = riverDist(x, z);
  const base = riverProfile(d);
  const mask = smoothstep(R.halfWidth + 2, R.halfWidth + 34, d);
  const hills = (fbm2(x * 0.02 + 13.1, z * 0.02 + 7.7, 4) - 0.5) * 20 * mask;
  const detail = (fbm2(x * 0.09 + 3.3, z * 0.09 + 9.1, 3) - 0.5) * 2.4 * (0.25 + 0.75 * mask);
  const bed = (1 - mask) * (fbm2(x * 0.14, z * 0.14, 2) - 0.5) * 0.5;
  return base + hills + detail + bed;
}

export function terrainSlope(x, z) {
  const e = 0.9;
  const hx = terrainHeight(x + e, z) - terrainHeight(x - e, z);
  const hz = terrainHeight(x, z + e) - terrainHeight(x, z - e);
  return Math.hypot(hx, hz) / (2 * e);
}

// Current field: downstream direction + strength (stronger mid-channel).
export function currentAt(x, z, out) {
  const d = riverDist(x, z);
  const W = RIVER.halfWidth;
  const m = meanderPrime(z);
  const inv = 1 / Math.hypot(m, 1);
  out.x = m * inv;
  out.z = inv;
  const t = clamp(d / W, 0, 1);
  out.speed = RIVER.currentMax * Math.max(0, 1 - t * t);
  return out;
}

// --- waves -------------------------------------------------------------------
// Three gerstner-ish sines; identical constants are used in the water vertex
// shader (GLSL) so the kayak can bob on the same surface it renders.

export const WAVES = [
  { dx: 0.94, dz: 0.34, amp: 0.055, len: 9.0,  spd: 1.35 },
  { dx: -0.42, dz: 0.91, amp: 0.040, len: 5.2, spd: 1.8 },
  { dx: 0.71, dz: -0.70, amp: 0.028, len: 3.1, spd: 2.3 },
];

export function waveHeight(x, z, t) {
  let h = 0;
  for (const w of WAVES) {
    const k = (Math.PI * 2) / w.len;
    h += w.amp * Math.sin(k * (w.dx * x + w.dz * z) - w.spd * t);
  }
  return h;
}