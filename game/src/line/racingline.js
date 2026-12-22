// Ideal racing line: outside-inside-outside lateral offsets per centreline
// sample (apex cut normalised per corner, so hairpins AND gentle arcs both
// get a full cut), plus a colour phase attribute (blue approach / red apex /
// green exit) derived from local curvature extrema so EVERY corner gets the
// full colour gradient. The ribbon mesh is a thin additive glow guide: half
// the old width, feathered edges, faded at both ends, drawn in one call.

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

export function computeRacingLine(track) {
  const n = track.points.length;
  const half = CONFIG.road.halfWidth;
  const maxOff = half - 1.35;
  const c = track.curvatures;

  // Per-sample corner peak |curvature| within +-80 m. Doubles as the phase /
  // strength reference: signed distance to the nearest local extremum is the
  // entry(-) / apex(0) / exit(+) phase.
  const W = Math.round(80 / DS);
  const peak = new Float32Array(n);
  const phase = new Float32Array(n);
  const strength = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const lo = Math.max(0, i - W), hi = Math.min(n - 1, i + W);
    let best = i, bestK = Math.abs(c[i]);
    for (let j = lo; j <= hi; j++) {
      const ak = Math.abs(c[j]);
      if (ak > bestK) { bestK = ak; best = j; }
    }
    peak[i] = bestK;
    const d = (i - best) * DS; // signed distance to apex (m)
    phase[i] = clamp(d / 45, -1, 1);
    const corner = clamp(bestK / 0.008, 0, 1); // hairpin ~0.04, arc ~0.01
    strength[i] = corner * (1 - smoothstep(45, 80, Math.abs(d)));
  }

  // Inside bump: |curvature| relative to the LOCAL corner peak, so every
  // corner reaches 1.0 at its apex (hairpin and gentle arc alike); 0 on
  // straights. `winN` blurred tight (the apex cut), `winW` blurred wide (the
  // outside envelope reach).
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

  return { offsets: off, phases: phase, strengths: strength, maxOff };
}

// Thin additive glow ribbon on the road: blue entering a corner, red at the
// apex, green on exit, gaussian-feathered across the width, faded in a few
// metres ahead of the car and out again at draw distance. One draw call,
// buffers built once.
export function buildRacingLineMesh(track, line) {
  const n = track.points.length;
  const w = 0.14; // half width (half of the old 0.27 solid stripe)
  const COLS = 5; // 5 columns so the feather has geometry to resolve
  const positions = new Float32Array(n * COLS * 3);
  const phaseAttr = new Float32Array(n * COLS);
  const alongAttr = new Float32Array(n * COLS);
  const acrossAttr = new Float32Array(n * COLS);
  const strengthAttr = new Float32Array(n * COLS);
  const indices = new Uint32Array((n - 1) * (COLS - 1) * 6);

  for (let i = 0; i < n; i++) {
    const p = track.points[i];
    const r = track.rights[i];
    const o = line.offsets[i];
    for (let k = 0; k < COLS; k++) {
      // k: 0..4 across the ribbon, side -1..1; acrossAttr 0..1 left->right.
      const side = (k / (COLS - 1)) * 2 - 1;
      const v = i * COLS + k;
      positions[v * 3] = p.x + r.x * (o + w * side);
      positions[v * 3 + 1] = p.y + 0.045;
      positions[v * 3 + 2] = p.z + r.z * (o + w * side);
      phaseAttr[v] = line.phases[i];
      alongAttr[v] = i * DS;
      acrossAttr[v] = k / (COLS - 1);
      strengthAttr[v] = line.strengths[i];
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
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phaseAttr, 1));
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
      attribute float aPhase;
      attribute float aAlong;
      attribute float aAcross;
      attribute float aStrength;
      varying float vPhase;
      varying float vAlong;
      varying float vAcross;
      varying float vStrength;
      varying vec3 vWPos;
      void main() {
        vPhase = aPhase;
        vAlong = aAlong;
        vAcross = aAcross;
        vStrength = aStrength;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uCarPos;
      varying float vPhase;
      varying float vAlong;
      varying float vAcross;
      varying float vStrength;
      varying vec3 vWPos;
      void main() {
        // Corner colour: blue entry -> red apex -> green exit (linear light;
        // OutputPass tone-maps + sRGB-encodes downstream).
        vec3 blue = vec3(0.02, 0.16, 1.0);
        vec3 red = vec3(1.0, 0.06, 0.04);
        vec3 green = vec3(0.06, 1.0, 0.2);
        float p = vPhase;
        vec3 cornerCol = p < 0.0 ? mix(blue, red, 1.0 + p) : mix(red, green, p);
        // Neutral cool guide where there is no corner.
        vec3 neutralCol = vec3(0.30, 0.38, 0.52);
        vec3 col = mix(neutralCol, cornerCol, vStrength);

        float dist = distance(vWPos.xz, uCarPos.xz);
        // Near fade: nothing under the camera, glow starts a few metres ahead.
        float nearF = smoothstep(5.0, 16.0, dist);
        // Far fade at draw distance.
        float farF = 1.0 - smoothstep(70.0, 160.0, dist);
        float pulse = 0.85 + 0.15 * sin(uTime * 2.6 - vAlong * 0.30);

        // Soft glow edge: gaussian across the width, forced to 0 at the rims.
        float x = vAcross;
        float q = (x - 0.5) / 0.30;
        float feather = exp(-q * q);
        feather *= smoothstep(0.0, 0.12, x) * (1.0 - smoothstep(0.88, 1.0, x));

        // Additive: alpha scales the added glow, road/car stay visible through.
        float a = (0.30 + 0.55 * vStrength) * feather * nearF * farF * pulse;
        if (a < 0.004) discard;
        gl_FragColor = vec4(col, a);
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