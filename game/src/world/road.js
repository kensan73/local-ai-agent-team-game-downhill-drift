// The road itself: asphalt ribbon with procedural shader (grain, patches, tar
// lines, edge lines, dashed centre line, worn groove under the racing line),
// cliff-side guardrail, roadside markers and the finish line.

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { GLSL_NOISE } from '../shaders/common.js';
import { DS } from './track.js';

function makeLineTexture(track, line) {
  const W = 2048;
  const data = new Float32Array(W);
  const n = track.points.length;
  for (let i = 0; i < W; i++) {
    const fi = (i / W) * (n - 1);
    const i0 = Math.floor(fi), t = fi - i0;
    const o = line.offsets[i0] * (1 - t) + line.offsets[Math.min(n - 1, i0 + 1)] * t;
    data[i] = (o / line.maxOff) * 0.5 + 0.5;
  }
  const tex = new THREE.DataTexture(data, W, 1, THREE.RedFormat, THREE.FloatType);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

export function buildRoad(track, line) {
  const group = new THREE.Group();
  group.name = 'road';
  const half = CONFIG.road.halfWidth;
  const n = track.points.length;

  // ---- Ribbon geometry -------------------------------------------------
  const positions = new Float32Array(n * 2 * 3);
  const lateral = new Float32Array(n * 2);
  const along = new Float32Array(n * 2);
  const normals = new Float32Array(n * 2 * 3);
  const uvs = new Float32Array(n * 2 * 2);
  const indices = new Uint32Array((n - 1) * 6);

  for (let i = 0; i < n; i++) {
    const p = track.points[i];
    const r = track.rights[i];
    for (let k = 0; k < 2; k++) {
      const side = k === 0 ? -1 : 1;
      const v = (i * 2 + k);
      positions[v * 3] = p.x + r.x * half * side;
      positions[v * 3 + 1] = p.y + 0.02;
      positions[v * 3 + 2] = p.z + r.z * half * side;
      normals[v * 3 + 1] = 1;
      lateral[v] = half * side;
      along[v] = i * DS;
      uvs[v * 2] = k;
      uvs[v * 2 + 1] = i * DS;
    }
    if (i < n - 1) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      const o = i * 6;
      indices[o] = a; indices[o + 1] = b; indices[o + 2] = c;
      indices[o + 3] = b; indices[o + 4] = d; indices[o + 5] = c;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aLateral', new THREE.BufferAttribute(lateral, 1));
  geo.setAttribute('aAlong', new THREE.BufferAttribute(along, 1));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));

  const lineTex = makeLineTexture(track, line);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.94, metalness: 0.0 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uLine = { value: lineTex };
    shader.uniforms.uHalf = { value: half };
    shader.uniforms.uLen = { value: track.length };
    shader.uniforms.uMaxOff = { value: line.maxOff };
    shader.uniforms.uGroove = { value: CONFIG.road.grooveHalf };
    shader.uniforms.uEdgeInset = { value: CONFIG.road.edgeLineInset };
    shader.uniforms.uEdgeW = { value: CONFIG.road.edgeLineWidth };

    shader.vertexShader =
      'attribute float aLateral;\nattribute float aAlong;\nvarying float vLat;\nvarying float vAlong;\nvarying vec3 vWPos;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vLat = aLateral; vAlong = aAlong;
        vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );

    shader.fragmentShader =
      `uniform sampler2D uLine;\nuniform float uHalf;\nuniform float uLen;\nuniform float uMaxOff;\nuniform float uGroove;\nuniform float uEdgeInset;\nuniform float uEdgeW;\nvarying float vLat;\nvarying float vAlong;\nvarying vec3 vWPos;\n` +
      GLSL_NOISE + '\n' +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float grain = vnoise(vWPos.xz * 6.0);
          // Fine aggregate octave, distance-faded so it adds texture up close
          // without shimmering at range (r5: road read as a flat grey sheet).
          float grain2 = vnoise(vWPos.xz * 26.0);
          // Close-range only: at 26x frequency the derivative-based terms
          // sparkle across the whole road under the low sun if they reach
          // beyond a few tens of metres (r5 QA speckle regression).
          float nearFade = 1.0 - smoothstep(10.0, 42.0, length(vWPos - cameraPosition));
          float patchN = fbm(vWPos.xz * 0.045);
          vec3 asphalt = mix(vec3(0.130, 0.135, 0.145), vec3(0.175, 0.178, 0.190), patchN);
          asphalt *= 0.88 + 0.26 * grain;
          asphalt *= 1.0 + (grain2 - 0.5) * 0.12 * nearFade;
          float tarN = vnoise(vWPos.xz * 0.17 + fbm(vWPos.xz * 0.05) * 1.6);
          float tar = smoothstep(0.05, 0.0, abs(tarN - 0.5));
          asphalt = mix(asphalt, vec3(0.050), tar * 0.55);
          float wear = 0.72 + 0.28 * vnoise(vec2(vAlong * 2.7, vLat * 5.0));
          float edgeC = uHalf - uEdgeInset;
          float edge = smoothstep(uEdgeW, uEdgeW * 0.35, abs(abs(vLat) - edgeC)) * wear;
          float dash = step(mod(vAlong, 12.0), 5.0) * smoothstep(0.11, 0.05, abs(vLat)) * wear;
          vec3 lineCol = vec3(0.72, 0.72, 0.66);
          vec3 col = mix(asphalt, lineCol, clamp(edge + dash, 0.0, 1.0));
          float roff = (texture2D(uLine, vec2(vAlong / uLen, 0.5)).r * 2.0 - 1.0) * uMaxOff;
          float groove = smoothstep(uGroove, uGroove * 0.3, abs(vLat - roff));
          col *= 1.0 - groove * 0.32;
          // Warm sun-bleached patches breaking up the grey.
          col = mix(col, vec3(0.12, 0.10, 0.08), smoothstep(0.4, 0.9, fbm(vWPos.xz * 0.02)) * 0.35);
          // Shoulder grime: the ribbon edges collect dirt, grounding the road.
          col *= 1.0 - smoothstep(uHalf - 1.1, uHalf - 0.15, abs(vLat)) * 0.22;
          diffuseColor.rgb = col;`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          roughnessFactor *= (0.75 + 0.35 * grain) * (1.0 - groove * 0.4)
            * (1.0 + (grain2 - 0.5) * 0.15 * nearFade);`
        )
        .replace(
          '#include <normal_fragment_begin>',
          `#include <normal_fragment_begin>
          // Fine aggregate normal break-up: screen-space gradients of the
          // high-freq grain tilt the normal so the low sun sparkles off the
          // surface instead of a flat sheet (r5 road micro-detail).
          // View-space axes (normal is view-space after normal_fragment_begin):
          // screen-x/y gradients belong in .x/.y, not in view-Z.
          normal = normalize(normal + vec3(dFdx(grain2), dFdy(grain2), 0.0) * (0.35 * nearFade));`
        );
  };
  mat.customProgramCacheKey = () => 'road';

  const road = new THREE.Mesh(geo, mat);
  road.receiveShadow = true;
  road.name = 'roadSurface';
  group.add(road);

  // ---- Guardrail on the cliff side -------------------------------------
  // W-beam-like profile: three vertex rows per station; the middle row bulges
  // toward the road so the flat-shaded metal catches a highlight ridge.
  const railOff = half + 1.15;
  const railPos = new Float32Array(n * 3 * 3);
  const railIdx = new Uint32Array((n - 1) * 2 * 6);
  const RAIL_Y = [0.48, 0.66, 0.88];
  let rIdx = 0;
  for (let i = 0; i < n; i++) {
    const p = track.points[i];
    const r = track.rights[i];
    const hs = track.hillSide[i];
    const d = -hs * railOff;
    const xs = [d, d + hs * 0.07, d]; // middle row bulges toward the road
    for (let k = 0; k < 3; k++) {
      const v = i * 3 + k;
      railPos[v * 3] = p.x + r.x * xs[k];
      railPos[v * 3 + 1] = p.y + RAIL_Y[k];
      railPos[v * 3 + 2] = p.z + r.z * xs[k];
    }
    // Skip the connector where hillSide flips (the hairpin fold): the rail
    // changes travel-side there, and connecting across would stretch a ~12 m
    // plank over the road (round-4 defect). A 2 m expansion gap is correct.
    if (i < n - 1 && track.hillSide[i] === track.hillSide[i + 1]) {
      for (let k = 0; k < 2; k++) {
        const a = i * 3 + k, b = a + 1, c = (i + 1) * 3 + k, dd = c + 1;
        railIdx[rIdx] = a; railIdx[rIdx + 1] = b; railIdx[rIdx + 2] = c;
        railIdx[rIdx + 3] = b; railIdx[rIdx + 4] = dd; railIdx[rIdx + 5] = c;
        rIdx += 6;
      }
    }
  }
  const railGeo = new THREE.BufferGeometry();
  railGeo.setAttribute('position', new THREE.BufferAttribute(railPos, 3));
  railGeo.setIndex(new THREE.BufferAttribute(railIdx.subarray(0, rIdx), 1));
  // flatShading derives normals per-fragment; no vertex normals needed.
  const railMat = new THREE.MeshStandardMaterial({
    color: 0x7e848b, metalness: 0.75, roughness: 0.38, side: THREE.DoubleSide, flatShading: true,
  });
  const rail = new THREE.Mesh(railGeo, railMat);
  rail.castShadow = true;
  rail.receiveShadow = true;
  group.add(rail);

  // Guardrail posts every ~6 m, behind the beam, yawed to the track tangent.
  const postCount = Math.floor(n / 3);
  const postGeo = new THREE.BoxGeometry(0.12, 0.92, 0.16);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x5a5f66, metalness: 0.55, roughness: 0.62 });
  const posts = new THREE.InstancedMesh(postGeo, postMat, postCount);
  const m4 = new THREE.Matrix4();
  const pq = new THREE.Quaternion();
  const pe = new THREE.Euler();
  const pp = new THREE.Vector3();
  const pScl = new THREE.Vector3(1, 1, 1);
  let pi = 0;
  for (let i = 0; i < n && pi < postCount; i += 3) {
    const p = track.points[i];
    const r = track.rights[i];
    const d = -track.hillSide[i] * (railOff + 0.05);
    const p0 = track.points[Math.max(0, i - 1)];
    const p1 = track.points[Math.min(n - 1, i + 1)];
    pe.set(0, Math.atan2(p1.x - p0.x, p1.z - p0.z), 0);
    pq.setFromEuler(pe);
    pp.set(p.x + r.x * d, p.y + 0.44, p.z + r.z * d);
    m4.compose(pp, pq, pScl);
    posts.setMatrixAt(pi++, m4);
  }
  posts.count = pi;
  posts.instanceMatrix.needsUpdate = true;
  posts.castShadow = true;
  posts.receiveShadow = true;
  group.add(posts);

  // ---- White roadside markers on the hill side every ~30 m -------------
  const markCount = Math.floor(n / 15);
  const markGeo = new THREE.BoxGeometry(0.09, 1.0, 0.09);
  const markMat = new THREE.MeshStandardMaterial({ color: 0xd9d9d2, roughness: 0.7 });
  const marks = new THREE.InstancedMesh(markGeo, markMat, markCount);
  let mi = 0;
  for (let i = 0; i < n && mi < markCount; i += 15) {
    const p = track.points[i];
    const r = track.rights[i];
    const d = track.hillSide[i] * (half + 0.85);
    m4.makeTranslation(p.x + r.x * d, p.y + 0.5, p.z + r.z * d);
    marks.setMatrixAt(mi++, m4);
  }
  marks.count = mi;
  marks.instanceMatrix.needsUpdate = true;
  group.add(marks);

  // ---- Finish line ------------------------------------------------------
  const checkData = new Uint8Array(64 * 8 * 4);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 64; x++) {
      const on = ((x >> 3) + (y >> 3)) % 2 === 0;
      const c = on ? 235 : 22;
      const o = (y * 64 + x) * 4;
      checkData[o] = c; checkData[o + 1] = c; checkData[o + 2] = c; checkData[o + 3] = 255;
    }
  }
  const checkTex = new THREE.DataTexture(checkData, 64, 8);
  checkTex.colorSpace = THREE.SRGBColorSpace;
  checkTex.magFilter = THREE.NearestFilter;
  checkTex.needsUpdate = true;

  const fs = track.length - 26;
  const fr = { pos: new THREE.Vector3(), tangent: new THREE.Vector3() };
  track.sample(fs, fr);
  const finGeo = new THREE.PlaneGeometry(half * 2 + 0.6, 2.4);
  finGeo.rotateX(-Math.PI / 2);
  const finMat = new THREE.MeshStandardMaterial({ map: checkTex, roughness: 0.85 });
  const finish = new THREE.Mesh(finGeo, finMat);
  const yaw = Math.atan2(fr.tangent.x, fr.tangent.z);
  finish.position.set(fr.pos.x, fr.pos.y + 0.045, fr.pos.z);
  finish.rotation.y = yaw;
  finish.receiveShadow = true;
  group.add(finish);

  return group;
}