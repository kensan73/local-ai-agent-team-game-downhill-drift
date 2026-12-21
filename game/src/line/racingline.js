// Ideal racing line: lateral offset per centreline sample derived from
// curvature (late-apex style), smoothed, plus a colour phase attribute
// (blue approach / red apex / green exit).

import * as THREE from 'three';
import { clamp } from '../utils.js';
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

  // Phase: signed normalised distance to the nearest hairpin apex.
  const phase = new Float32Array(n).fill(9); // 9 = neutral (between corners)
  for (let i = 0; i < n; i++) {
    const s = i * DS;
    let best = null, bestD = 1e9;
    for (const hp of track.hairpins) {
      const d = Math.abs(s - hp.sApex);
      if (d < bestD) { bestD = d; best = hp; }
    }
    if (best && bestD < 130) phase[i] = clamp((s - best.sApex) / 50, -1, 1);
  }
  return { offsets: off, phases: phase, maxOff };
}

// Thin ribbon projected on the road: blue entering a corner, red at the
// apex, green on exit, fading with distance from the car.
export function buildRacingLineMesh(track, line) {
  const n = track.points.length;
  const w = 0.34; // half width
  const positions = new Float32Array(n * 2 * 3);
  const phaseAttr = new Float32Array(n * 2);
  const alongAttr = new Float32Array(n * 2);
  const indices = new Uint32Array((n - 1) * 6);

  for (let i = 0; i < n; i++) {
    const p = track.points[i];
    const r = track.rights[i];
    const o = line.offsets[i];
    for (let k = 0; k < 2; k++) {
      const side = k === 0 ? -1 : 1;
      const v = i * 2 + k;
      positions[v * 3] = p.x + r.x * (o + w * side);
      positions[v * 3 + 1] = p.y + 0.045;
      positions[v * 3 + 2] = p.z + r.z * (o + w * side);
      phaseAttr[v] = line.phases[i];
      alongAttr[v] = i * DS;
    }
    if (i < n - 1) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      const o2 = i * 6;
      indices[o2] = a; indices[o2 + 1] = b; indices[o2 + 2] = c;
      indices[o2 + 3] = b; indices[o2 + 4] = d; indices[o2 + 5] = c;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phaseAttr, 1));
  geo.setAttribute('aAlong', new THREE.BufferAttribute(alongAttr, 1));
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
      varying float vPhase;
      varying float vAlong;
      varying vec3 vWPos;
      #include <fog_pars_vertex>
      void main() {
        vPhase = aPhase;
        vAlong = aAlong;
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
      varying vec3 vWPos;
      #include <fog_pars_fragment>
      void main() {
        vec3 col;
        float base;
        if (vPhase > 5.0) {
          col = vec3(0.75, 0.8, 0.85);
          base = 0.28;
        } else {
          vec3 blue = vec3(0.10, 0.42, 1.0);
          vec3 red = vec3(1.0, 0.10, 0.06);
          vec3 green = vec3(0.08, 0.95, 0.22);
          float p = vPhase;
          col = p < 0.0 ? mix(blue, red, 1.0 + p) : mix(red, green, p);
          base = 0.5;
        }
        float dist = distance(vWPos.xz, uCarPos.xz);
        float fade = 1.0 - smoothstep(55.0, 150.0, dist);
        float pulse = 0.82 + 0.18 * sin(uTime * 2.6 - vAlong * 0.30);
        // Fade out right under the car so the line is a guide, not a sticker.
        float alpha = base * fade * pulse * smoothstep(2.0, 6.0, dist);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col * 0.9, alpha);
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