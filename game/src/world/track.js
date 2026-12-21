// Course generation: a switchback descent built from straight/arc primitives,
// resampled at a fixed spacing with frames, curvature, hairpin detection and a
// spatial hash for fast nearest-point queries.

import * as THREE from 'three';
import { clamp, lerp, wrapAngle, smoothstep, SpatialHash, fbm2 } from '../utils.js';

export const DS = 2.0; // centreline sample spacing (m)

// [straightLength, arcRadius, arcSignedDegrees]. Alternating ~165 deg arcs
// produce the switchbacks; radii ~22-26 m are the hairpins.
const SEGMENTS = [
  [150, 0, 0],
  [0, 85, -40],
  [110, 0, 0],
  [0, 24, -158],    // hairpin 1
  [175, 0, 0],
  [0, 100, 32],
  [75, 0, 0],
  [0, 26, 163],     // hairpin 2
  [190, 0, 0],
  [0, 22, -168],    // hairpin 3
  [140, 0, 0],
  [0, 95, -27],
  [85, 0, 0],
  [0, 24, 166],     // hairpin 4
  [185, 0, 0],
  [0, 80, 21],
  [115, 0, 0],
  [0, 23, -162],    // hairpin 5
  [160, 0, 0],
  [0, 105, -17],
  [90, 0, 0],
  [0, 26, 155],     // hairpin 6
  [170, 0, 0],
  [0, 90, 14],
  [120, 0, 0],
];

const SUMMIT_Y = 296;
const DROP = 248;

export class Track {
  constructor() {
    this._buildCentreline();
    this._buildFrames();
    this._findHairpins();
    this._buildHash();
  }

  _buildCentreline() {
    const pts = [];
    let x = 0, z = 0, h = Math.PI; // heading PI -> facing -z (down the mountain)
    const step = 1.0;
    for (const [len, R, deg] of SEGMENTS) {
      if (len > 0) {
        const n = Math.max(1, Math.round(len / step));
        for (let i = 0; i < n; i++) {
          pts.push(new THREE.Vector2(x, z));
          x += Math.sin(h) * step;
          z += Math.cos(h) * step;
        }
      }
      if (R > 0 && deg !== 0) {
        const total = (deg * Math.PI) / 180;
        const n = Math.max(2, Math.round((Math.abs(total) * R) / step));
        const dh = total / n;
        for (let i = 0; i < n; i++) {
          pts.push(new THREE.Vector2(x, z));
          h += dh;
          // move along the arc midpoint heading for accuracy
          x += Math.sin(h - dh * 0.5) * step;
          z += Math.cos(h - dh * 0.5) * step;
        }
      }
    }
    pts.push(new THREE.Vector2(x, z));
    this._raw = pts;

    // Resample to DS spacing and compute elevation profile.
    const n = Math.floor((pts.length - 1) / DS);
    this.length = n * DS;
    this.points = new Array(n + 1);
    const p = new THREE.Vector2(0, 0);
    let s = 0;
    for (let i = 0; i <= n; i++) {
      s = i * DS;
      const fi = s / 1.0; // raw spacing is 1 m
      const i0 = Math.min(pts.length - 2, Math.floor(fi));
      const t = clamp(fi - i0, 0, 1);
      p.lerpVectors(pts[i0], pts[i0 + 1], t);
      const u = s / this.length;
      const y =
        SUMMIT_Y - DROP * Math.pow(u, 1.06) +
        5 * Math.sin(s / 210) + 3 * Math.sin(s / 85 + 2.0);
      this.points[i] = new THREE.Vector3(p.x, y, p.y);
    }
  }

  _buildFrames() {
    const pts = this.points, n = pts.length;
    this.tangents = new Array(n);
    this.rights = new Array(n);
    this.curvatures = new Float32Array(n);
    this.hillSide = new Int8Array(n);
    this.slope = new Float32Array(n); // dy/ds (negative = descending)

    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      const t = new THREE.Vector3().subVectors(b, a).normalize();
      this.tangents[i] = t;
      const r = new THREE.Vector3().crossVectors(t, up);
      if (r.lengthSq() < 1e-6) r.set(1, 0, 0);
      this.rights[i] = r.normalize();
      this.slope[i] = (b.y - a.y) / Math.max(1e-3, a.distanceTo(b));
    }
    for (let i = 0; i < n; i++) {
      const h0 = Math.atan2(this.tangents[Math.max(0, i - 1)].x, this.tangents[Math.max(0, i - 1)].z);
      const h1 = Math.atan2(this.tangents[Math.min(n - 1, i + 1)].x, this.tangents[Math.min(n - 1, i + 1)].z);
      this.curvatures[i] = wrapAngle(h1 - h0) / (2 * DS);
    }
    // Hill side: global mountain rises toward +x (slightly +z). The side of the
    // road facing that gradient is the hillside; the opposite side is the cliff.
    const G = new THREE.Vector3(0.9, 0, 0.3).normalize();
    for (let i = 0; i < n; i++) {
      this.hillSide[i] = this.rights[i].dot(G) >= 0 ? 1 : -1;
    }
  }

  _findHairpins() {
    const n = this.curvatures.length;
    this.hairpins = [];
    const thresh = 1 / 42;
    let i = 0;
    while (i < n) {
      if (Math.abs(this.curvatures[i]) > thresh) {
        const start = i;
        while (i < n && Math.abs(this.curvatures[i]) > thresh * 0.55) i++;
        const end = Math.min(n - 1, i);
        if (end - start > 4) {
          this.hairpins.push({
            sStart: start * DS,
            sApex: Math.round((start + end) / 2) * DS,
            sEnd: end * DS,
            dir: Math.sign(this.curvatures[start]),
          });
        }
      } else i++;
    }
  }

  _buildHash() {
    this.hash = new SpatialHash(20);
    for (let i = 0; i < this.points.length; i++) {
      const p = this.points[i];
      this.hash.insert(p.x, p.z, i);
    }
  }

  // Nearest centreline sample. Returns { i, d (signed lateral, + = right), s }.
  // Pass `out` to avoid per-call allocation on hot paths.
  nearest(x, z, out = { i: 0, d: 0, s: 0 }) {
    const hit = this.hash.nearest(x, z, 8);
    if (!hit) { out.i = 0; out.d = 0; out.s = 0; return out; }
    const i = hit.data;
    const p = this.points[i];
    const r = this.rights[i];
    out.i = i;
    out.d = (x - p.x) * r.x + (z - p.z) * r.z;
    out.s = i * DS;
    return out;
  }

  // Interpolated frame at arc length s.
  sample(s, out = {}) {
    const n = this.points.length - 1;
    const f = clamp(s / DS, 0, n);
    const i0 = Math.floor(f), t = f - i0;
    const i1 = Math.min(n, i0 + 1);
    if (out.pos) out.pos.lerpVectors(this.points[i0], this.points[i1], t);
    if (out.tangent) out.tangent.lerpVectors(this.tangents[i0], this.tangents[i1], t).normalize();
    if (out.right) out.right.lerpVectors(this.rights[i0], this.rights[i1], t).normalize();
    out.i = t < 0.5 ? i0 : i1;
    out.s = s;
    return out;
  }

  curvatureAt(s) {
    const n = this.curvatures.length;
    const i = clamp(Math.round(s / DS), 0, n - 1);
    return this.curvatures[i];
  }

  hairpinAt(s) {
    for (const hp of this.hairpins) {
      if (s >= hp.sStart && s <= hp.sEnd) return hp;
    }
    return null;
  }

  // Terrain height at world (x,z): road bench near the centreline, hillside
  // rising on one side, cliff dropping to the valley floor on the other.
  terrainHeight(x, z) {
    const { i, d } = this.nearest(x, z);
    const p = this.points[i];
    const side = this.hillSide[i]; // +1: hill is to the right of travel
    const sd = d * side;           // + = hill side, - = cliff side
    const ad = Math.abs(d);

    let h = p.y;
    if (sd > 0) {
      // Hillside: bench near road, then rising slope with fractal relief.
      const t = Math.max(0, ad - 15);
      h += 34 * (1 - Math.exp(-t / 65)) + t * 0.16;
      const relief = (fbm2(x * 0.004, z * 0.004, 4) - 0.5) * 90 +
                   (fbm2(x * 0.017 + 40, z * 0.017 - 25, 3) - 0.5) * 22;
      h += relief * smoothstep(16, 70, ad);
    } else {
      // Cliff side: drop away to the valley floor.
      const t = Math.max(0, ad - 13);
      const drop = Math.min(t * 0.85, p.y + 22);
      h -= drop;
      const floor = -16 + (fbm2(x * 0.006 - 90, z * 0.006 + 30, 3) - 0.5) * 14;
      const k = smoothstep(180, 340, ad);
      h = lerp(h, Math.min(h, floor + 10), k);
      if (ad > 340) h = floor;
      h += (fbm2(x * 0.02, z * 0.02, 2) - 0.5) * 1.2 * smoothstep(14, 30, ad);
    }
    // Slight bench texture so the road cut is not razor flat.
    h += (fbm2(x * 0.09, z * 0.09, 2) - 0.5) * 0.5 * smoothstep(6, 13, ad) * (ad < 15 ? 0 : 1);
    return h;
  }
}