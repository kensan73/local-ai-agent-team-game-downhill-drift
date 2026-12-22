// Ideal racing line: outside-inside-outside lateral offsets per centreline
// sample (apex cut normalised per corner, so hairpins AND gentle arcs both
// get a full cut), plus colours BAKED as a vertex attribute at build time:
// blue on the approach to each corner, red at its apex, green on the exit,
// neutral cool guide between corners. Colours come from arc position relative
// to corner spans detected from smoothed |curvature| - the old fragment-side
// phase from a per-sample curvature extremum collapsed to red-only because
// |curvature| is constant inside an arc, so the extremum search tie-locked
// onto the sample itself. The ribbon is a thin additive glow guide: feathered
// edges, strong near fade (nothing saturated under the chase camera), far
// fade, one draw call, buffers built once.

import * as THREE from 'three';
import { clamp, smoothstep } from '../utils.js';
import { CONFIG } from '../config.js';
import { DS } from '../world/track.js';

// In-place [1,2,3,2,1]/9 blur, `passes` times (build-time only).
function smoothPass(a, n, passes) {
  for (let p = 0; p < passes; p++) {
    const src = a.slice();
    for (let i = 0; i < n; i++) {
      const b0 = src[Math.max(0, i - 2)], b1 = src[Math.max(0, i - 1)];
      const c0 = src[i], d1 = src[Math.min(n - 1, i + 1)], e1 = src[Math.min(n - 1, i + 2)];
      a[i] = (b0 + 2 * b1 + 3 * c0 + 2 * d1 + e1) / 9;
    }
  }
}

// Corner spans from smoothed |curvature|: contiguous regions above threshold
// (gentlest arc on this track is R=80 -> |c|=0.0125; straights are ~0, so
// 0.006 separates cleanly). Apex = midpoint of the span, same convention as
// Track._findHairpins, so phase is well-defined even on constant-curvature
// arcs where a naive extremum search tie-locks.
function findCorners(c, n) {
  const smAbs = new Float32Array(n);
  for (let i = 0; i < n; i++) smAbs[i] = Math.abs(c[i]);
  smoothPass(smAbs, n, 4);
  const corners = [];
  const TH = 0.006;
  let i = 0;
  while (i < n) {
    if (smAbs[i] > TH) {
      const start = i;
      while (i < n && smAbs[i] > TH * 0.55) i++;
      const end = Math.min(n - 1, i);
      if (end - start > 3) corners.push({ i0: start, i1: end, sApex: ((start + end) / 2) * DS });
    } else i++;
  }
  return corners;
}

export function computeRacingLine(track) {
  const n = track.points.length;
  const half = CONFIG.road.halfWidth;
  const maxOff = half - 1.35;
  const c = track.curvatures;

  // Inside bump: |curvature| relative to the LOCAL corner peak, so every
  // corner reaches 1.0 at its apex (hairpin and gentle arc alike); 0 on
  // straights. `winN` blurred tight (the apex cut), `winW` blurred wide (the
  // outside envelope reach).
  const W = Math.round(80 / DS);
  const peak = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const lo = Math.max(0, i - W), hi = Math.min(n - 1, i + W);
    let bestK = Math.abs(c[i]);
    for (let j = lo; j <= hi; j++) {
      const ak = Math.abs(c[j]);
      if (ak > bestK) bestK = ak;
    }
    peak[i] = bestK;
  }
  const win = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    win[i] = clamp((Math.abs(c[i]) * 24) / Math.max(peak[i], 1e-6), 0, 1);
  }
  const winN = win.slice();
  smoothPass(winN, n, 4);
  const winW = win.slice();
  smoothPass(winW, n, 60);

  // Turn sign from blurred signed curvature, so the outside envelope already
  // leans the right way on the straights leading into a corner.
  const sgn = new Float32Array(n);
  const sm = new Float32Array(n);
  sm.set(c);
  smoothPass(sm, n, 30);

  // Ideal line = outside envelope minus inside bump: +maxOff (outside) well
  // before the corner, -maxOff (inside) at the apex, +maxOff after the exit,
  // 0 on clean straights. The envelope is gated by a wide corner-ness reach
  // (winW) so the outside shoulders fade in ~35 m before entry and out again
  // after the exit; both terms in [0, 1], so the result stays in [-1, 1].
  const off = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const reach = smoothstep(0.06, 0.25, winW[i]);
    const wOut = reach * (1 - smoothstep(0.40, 0.80, winN[i]));
    sgn[i] = sm[i] > 1e-5 ? 1 : sm[i] < -1e-5 ? -1 : 0;
    off[i] = sgn[i] * maxOff * (wOut - winN[i]);
  }
  smoothPass(off, n, 2);
  for (let i = 0; i < n; i++) off[i] = clamp(off[i], -maxOff, maxOff);

  // Baked colours: for each sample, signed arc distance to the nearest corner
  // apex -> phase in [-1, 1] (entry=-1, apex=0, exit=+1); strength fades out
  // ~20-80 m beyond the corner span and is 0 between corners. Asymmetric
  // ramps (long entry, short exit) plus a steep blend window keep blue / red
  // / green as distinct bands: the exit corner of a switchback hairpin leaves
  // the QA closeup frame quickly, so pure green must arrive within ~15 m of
  // the apex, and the blend must not spend 20 m in muddy blue+red magenta.
  const corners = findCorners(c, n);
  const colors = new Float32Array(n * 3);
  const strengths = new Float32Array(n);
  const RAMP_IN = 35, RAMP_OUT = 14;
  const BLUE = [0.02, 0.16, 1.0], RED = [1.0, 0.06, 0.04], GREEN = [0.06, 1.0, 0.2];
  const NEUTRAL = [0.30, 0.38, 0.52];
  for (let i = 0; i < n; i++) {
    const s = i * DS;
    let bd = Infinity, bc = null;
    for (let k = 0; k < corners.length; k++) {
      const d = Math.abs(s - corners[k].sApex);
      if (d < bd) { bd = d; bc = corners[k]; }
    }
    let r, g, b;
    if (bc && bd < 130) {
      const d = s - bc.sApex;
      const dout = Math.max(bc.i0 * DS - s, s - bc.i1 * DS, 0);
      strengths[i] = 1 - smoothstep(20, 80, dout);
      // Pure hue for |phase| beyond the blend window, quick cross inside it.
      const u = d < 0 ? clamp(-d / RAMP_IN, 0, 1) : clamp(d / RAMP_OUT, 0, 1);
      const uu = smoothstep(0.35, 0.85, u);
      const t0 = RED;
      const t1 = d < 0 ? BLUE : GREEN;
      r = t0[0] + (t1[0] - t0[0]) * uu;
      g = t0[1] + (t1[1] - t0[1]) * uu;
      b = t0[2] + (t1[2] - t0[2]) * uu;
    } else {
      r = NEUTRAL[0]; g = NEUTRAL[1]; b = NEUTRAL[2];
    }
    colors[i * 3] = r; colors[i * 3 + 1] = g; colors[i * 3 + 2] = b;
  }

  return { offsets: off, colors, strengths, maxOff };
}

// Thin additive glow ribbon on the road: blue entering a corner, red at the
// apex, green on exit (baked vertex colours), gaussian-feathered across the
// width, hard-faded within ~10-24 m of the car so nothing saturated passes
// under the chase camera, faded out again at draw distance. One draw call,
// buffers built once.
export function buildRacingLineMesh(track, line) {
  const n = track.points.length;
  const w = 0.12; // half width (narrowed from 0.14)
  const COLS = 5; // 5 columns so the feather has geometry to resolve
  const positions = new Float32Array(n * COLS * 3);
  const colorAttr = new Float32Array(n * COLS * 3);
  const alongAttr = new Float32Array(n * COLS);
  const acrossAttr = new Float32Array(n * COLS);
  const strengthAttr = new Float32Array(n * COLS);
  const indices = new Uint32Array((n - 1) * (COLS - 1) * 6);

  for (let i = 0; i < n; i++) {
    const p = track.points[i];
    const r = track.rights[i];
    const o = line.offsets[i];
    const cr = line.colors[i * 3], cg = line.colors[i * 3 + 1], cb = line.colors[i * 3 + 2];
    const st = line.strengths[i];
    for (let k = 0; k < COLS; k++) {
      // k: 0..4 across the ribbon, side -1..1; acrossAttr 0..1 left->right.
      const side = (k / (COLS - 1)) * 2 - 1;
      const v = i * COLS + k;
      positions[v * 3] = p.x + r.x * (o + w * side);
      positions[v * 3 + 1] = p.y + 0.045;
      positions[v * 3 + 2] = p.z + r.z * (o + w * side);
      colorAttr[v * 3] = cr; colorAttr[v * 3 + 1] = cg; colorAttr[v * 3 + 2] = cb;
      alongAttr[v] = i * DS;
      acrossAttr[v] = k / (COLS - 1);
      strengthAttr[v] = st;
    }
    if (i < n - 1) {
      const a = i * COLS, b = a + COLS;
      let o2 = i * (COLS - 1) * 6;
      for (let k = 0; k < COLS - 1; k++) {
        indices[o2] = a + k; indices[o2 + 1] = a + k + 1; indices[o2 + 2] = b + k;
        indices[o2 + 3] = a + k + 1; indices[o2 + 4] = b + k + 1; indices[o2 + 5] = b + k;
        o2 += 6;
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(colorAttr, 3));
  geo.setAttribute('aAlong', new THREE.BufferAttribute(alongAttr, 1));
  geo.setAttribute('aAcross', new THREE.BufferAttribute(acrossAttr, 1));
  geo.setAttribute('aStrength', new THREE.BufferAttribute(strengthAttr, 1));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCarPos: { value: new THREE.Vector3() },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aAlong;
      attribute float aAcross;
      attribute float aStrength;
      varying vec3 vColor;
      varying float vAlong;
      varying float vAcross;
      varying float vStrength;
      varying vec3 vWPos;
      varying float vCamDist;
      void main() {
        vColor = aColor;
        vAlong = aAlong;
        vAcross = aAcross;
        vStrength = aStrength;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWPos = wp.xyz;
        // View-space distance: camera sits at the origin of view space, so this
        // is the true camera range - lets the near fade hug the chase camera
        // without a new uniform.
        vCamDist = length((viewMatrix * wp).xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uCarPos;
      varying vec3 vColor;
      varying float vAlong;
      varying float vAcross;
      varying float vStrength;
      varying vec3 vWPos;
      varying float vCamDist;
      void main() {
        float dist = distance(vWPos.xz, uCarPos.xz);
        // Near fade hugs the CAMERA (view-space range): nothing saturated
        // within ~6-10 m of the lens, so the line never passes under the chase
        // camera as a band, while colours ahead of the car stay fully visible.
        float nearF = smoothstep(6.0, 14.0, vCamDist);
        // Far fade at draw distance.
        float farF = 1.0 - smoothstep(70.0, 160.0, dist);
        float pulse = 0.85 + 0.15 * sin(uTime * 2.6 - vAlong * 0.30);

        // Soft glow edge: gaussian across the width, forced to 0 at the rims.
        float x = vAcross;
        float q = (x - 0.5) / 0.30;
        float feather = exp(-q * q);
        feather *= smoothstep(0.0, 0.12, x) * (1.0 - smoothstep(0.88, 1.0, x));

        // Additive: alpha scales the added glow, road/car stay visible through.
        float a = (0.25 + 0.60 * vStrength) * feather * nearF * farF * pulse;
        if (a < 0.004) discard;
        gl_FragColor = vec4(vColor, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 4;
  mesh.name = 'racingLine';
  mesh.frustumCulled = false;
  return mesh;
}