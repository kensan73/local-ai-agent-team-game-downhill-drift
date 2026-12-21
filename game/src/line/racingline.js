// Ideal racing line: lateral offset per centreline sample derived from
// curvature (late-apex style), smoothed, plus a colour phase attribute
// (blue approach / red apex / green exit) derived from local curvature
// extrema so EVERY corner gets the full colour gradient.

import * as THREE from 'three';
import { clamp, smoothstep } from '../utils.js';
import { CONFIG } from '../config.js';
import { DS } from '../world/track.js';

export function computeRacingLine(track) {
  const n = track.points.length;
  const half = CONFIG.road.halfWidth;
  const maxOff = half - 1.35;
  const K = maxOff * 24; // saturates around hairpin radius

  const off = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    off[i] = -clamp(track.curvatures[i] * K, -maxOff, maxOff);
  }
  // Smoothing passes create wide entry / tight apex / wide exit.
  for (let pass = 0; pass < 6; pass++) {
    const src = off.slice();
    for (let i = 0; i < n; i++) {
      const a = src[Math.max(0, i - 2)], b = src[Math.max(0, i - 1)];
      const c = src[i], d = src[Math.min(n - 1, i + 1)], e = src[Math.min(n - 1, i + 2)];
      off[i] = (a + 2 * b + 3 * c + 2 * d + e) / 9;
    }
  }
  for (let i = 0; i < n; i++) off[i] = clamp(off[i], -maxOff, maxOff);

  // Phase: signed normalised distance to the nearest LOCAL |curvature|
  // extremum within ~80 m (negative = before apex = entry, 0 = apex,
  // positive = exit). Works for hairpins AND gentle arcs alike.
  // Strength: 0 on straights (subtle neutral), 1 at any real corner,
  // fading out ~45-80 m from the apex.
  const W = Math.round(80 / DS); // +-40 samples = +-80 m window
  const phase = new Float32Array(n);
  const strength = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const lo = Math.max(0, i - W), hi = Math.min(n - 1, i + W);
    let best = i, bestK = Math.abs(track.curvatures[i]);
    for (let j = lo; j <= hi; j++) {
      const ak = Math.abs(track.curvatures[j]);
      if (ak > bestK) { bestK = ak; best = j; }
    }
    const d = i * DS - best * DS; // signed distance to apex (m)
    phase[i] = clamp(d / 45, -1, 1);
    const corner = clamp(bestK / 0.008, 0, 1); // hairpin ~0.04, arc ~0.01
    strength[i] = corner * (1 - smoothstep(45, 80, Math.abs(d)));
  }
  return { offsets: off, phases: phase, strengths: strength, maxOff };
}

// Thin ribbon projected on the road: blue entering a corner, red at the
// apex, green on exit, soft lateral edges, fading with distance from car.
export function buildRacingLineMesh(track, line) {
  const n = track.points.length;
  const w = 0.27; // half width
  const positions = new Float32Array(n * 3 * 3);
  const phaseAttr = new Float32Array(n * 3);
  const alongAttr = new Float32Array(n * 3);
  const acrossAttr = new Float32Array(n * 3);
  const strengthAttr = new Float32Array(n * 3);
  const indices = new Uint32Array((n - 1) * 12);

  for (let i = 0; i < n; i++) {
    const p = track.points[i];
    const r = track.rights[i];
    const o = line.offsets[i];
    for (let k = 0; k < 3; k++) {
      // k: 0 = left edge, 1 = centre, 2 = right edge
      const side = k === 0 ? -1 : k === 2 ? 1 : 0;
      const v = i * 3 + k;
      positions[v * 3] = p.x + r.x * (o + w * side);
      positions[v * 3 + 1] = p.y + 0.045;
      positions[v * 3 + 2] = p.z + r.z * (o + w * side);
      phaseAttr[v] = line.phases[i];
      alongAttr[v] = i * DS;
      acrossAttr[v] = k === 1 ? 1 : 0;
      strengthAttr[v] = line.strengths[i];
    }
    if (i < n - 1) {
      const a = i * 3, o2 = i * 12;
      // a=L_i, a+1=M_i, a+2=R_i; a+3..a+5 are the same columns at i+1.
      // Left half: (L, M, L'), (M, M', L'); right half: (M, R, M'), (R, R', M').
      indices[o2] = a; indices[o2 + 1] = a + 1; indices[o2 + 2] = a + 3;
      indices[o2 + 3] = a + 1; indices[o2 + 4] = a + 4; indices[o2 + 5] = a + 3;
      indices[o2 + 6] = a + 1; indices[o2 + 7] = a + 2; indices[o2 + 8] = a + 4;
      indices[o2 + 9] = a + 2; indices[o2 + 10] = a + 5; indices[o2 + 11] = a + 4;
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
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uCarPos: { value: new THREE.Vector3() },
      },
    ]),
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
      #include <fog_pars_vertex>
      void main() {
        vPhase = aPhase;
        vAlong = aAlong;
        vAcross = aAcross;
        vStrength = aStrength;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWPos = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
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
      #include <fog_pars_fragment>
      void main() {
        // Corner colour: blue entry -> red apex -> green exit.
        vec3 blue = vec3(0.08, 0.35, 1.0);
        vec3 red = vec3(1.0, 0.08, 0.05);
        vec3 green = vec3(0.05, 1.0, 0.25);
        float p = vPhase;
        vec3 cornerCol = p < 0.0 ? mix(blue, red, 1.0 + p) : mix(red, green, p);
        // Neutral guide where there is no corner.
        vec3 neutralCol = vec3(0.55, 0.60, 0.68);
        vec3 col = mix(neutralCol, cornerCol, vStrength);
        float base = mix(0.16, 0.62, vStrength);

        float dist = distance(vWPos.xz, uCarPos.xz);
        float fade = 1.0 - smoothstep(55.0, 150.0, dist);
        float pulse = 0.85 + 0.15 * sin(uTime * 2.6 - vAlong * 0.30);
        // Soft lateral edge fade (0 at ribbon edges, 1 at centre).
        float edge = smoothstep(0.0, 0.6, vAcross);
        // Fade out right under the car so the line is a guide, not a sticker.
        float alpha = base * fade * pulse * edge * smoothstep(2.0, 6.0, dist);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
        #include <fog_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    fog: true,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 4;
  mesh.name = 'racingLine';
  mesh.frustumCulled = false;
  return mesh;
}