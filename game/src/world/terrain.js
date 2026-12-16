// Procedural valley heightfield: a winding river carved through noise hills.
// Vertex colours carry macro variation (lush/dry patches), baked cavity AO
// and per-vertex jitter; a code-generated noise texture adds micro-detail
// (two octaves of luma + hue jitter) per-pixel via onBeforeCompile.
import * as THREE from 'three';
import { WORLD, terrainHeight, terrainSlope, riverDist, clamp, smoothstep, fbm2 } from '../lib/noise.js';

const C_BED_DEEP = new THREE.Color(0x27403c);
const C_BED = new THREE.Color(0x4a5a48);
const C_SAND = new THREE.Color(0x9c8a62);
const C_GRASS_DRY = new THREE.Color(0x8d8a45);
const C_GRASS = new THREE.Color(0x5c8a3e);
const C_GRASS_LUSH = new THREE.Color(0x4a7f38);
const C_WET_SAND = new THREE.Color(0x4a4030);
const C_ROCK = new THREE.Color(0x6d675f);
const C_ROCK_DARK = new THREE.Color(0x4c4842);

// baked cavity AO: darker where the vertex sits in a hollow
function cavityAO(x, z, h) {
  let sum = 0;
  const R = 2.5;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    sum += terrainHeight(x + Math.cos(a) * R, z + Math.sin(a) * R);
  }
  const avg = sum / 8;
  // floor 0.8: hollows stay readable without crushing shaded slopes to black
  return clamp(1 - (avg - h) * 0.35, 0.8, 1);
}

// 256^2 RGBA tiled value noise: R coarse / G medium / B fine channels, each
// wrapping on its lattice so RepeatWrapping stays seamless.
function makeNoiseTexture() {
  const S = 256;
  const data = new Uint8Array(S * S * 4);
  const layers = [
    { cells: 16, off: 0.0, idx: 0 },
    { cells: 8, off: 37.7, idx: 1 },
    { cells: 4, off: 71.3, idx: 2 },
  ];
  const lat = (x, y, N, off) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const wrap = (n) => ((n % N) + N) % N;
    const hsh = (a, b) => {
      let hh = ((wrap(a) + off) * 374761393 + (wrap(b) + off) * 668265263) | 0;
      hh = (hh ^ (hh >>> 13)) | 0;
      hh = (hh * 1274126177) | 0;
      hh = hh ^ (hh >>> 16);
      return (hh >>> 0) / 4294967296;
    };
    const a = hsh(xi, yi), b = hsh(xi + 1, yi), c = hsh(xi, yi + 1), d = hsh(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      for (const L of layers) {
        const nx = (x / S) * L.cells + L.off;
        const ny = (y / S) * L.cells + L.off * 1.7;
        data[(y * S + x) * 4 + L.idx] = Math.round(lat(nx, ny, L.cells, L.off) * 255);
      }
      data[(y * S + x) * 4 + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function createTerrain() {
  const seg = 210;
  const geo = new THREE.PlaneGeometry(WORLD.size, WORLD.size, seg, seg);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const h = terrainHeight(x, z);
    pos.setY(i, h);

    const d = riverDist(x, z);
    const slope = terrainSlope(x, z);
    const n = fbm2(x * 0.06 + 31, z * 0.06 + 17, 3);
    // macro lush/dry patches at a scale wider than the mid noise
    const patch = fbm2(x * 0.016 + 71.3, z * 0.016 + 5.9, 3);

    if (h < -0.15) {
      // river bed: darker with depth
      const t = clamp(-h / 2.6, 0, 1);
      c.lerpColors(C_BED, C_BED_DEEP, t);
      c.offsetHSL(0, 0, (n - 0.5) * 0.05);
    } else if (h < 1.35) {
      // sandy bank
      const t = smoothstep(-0.15, 1.35, h);
      c.lerpColors(C_BED, C_SAND, t);
      c.lerp(C_GRASS_DRY, smoothstep(0.7, 1.35, h) * 0.55);
      // wet-sand dark band right at the waterline so the shore reads
      c.lerp(C_WET_SAND, (1.0 - smoothstep(-0.15, 0.3, h)) * 0.75);
      // grass-coloured carpet base under the clumps: noise-varied C_GRASS
      // family tones so gaps between blades read as closed carpet, not dirt
      const carpet = clamp(fbm2(x * 0.05 + 3, z * 0.05 + 8, 2) * 1.25 - 0.15, 0, 1) * smoothstep(-0.05, 0.5, h);
      c.lerp(C_GRASS_DRY, carpet * 0.5);
      c.lerp(C_GRASS, carpet * 0.4 * n);
      c.offsetHSL(0, 0, (n - 0.5) * 0.07);
    } else {
      // banks and hills: grass with rocky patches on steep / high ground
      const grassT = smoothstep(1.35, 6, h);
      c.lerpColors(C_GRASS, C_GRASS_LUSH, n);
      const dryT = clamp(smoothstep(8, 22, h) * 0.6 + clamp(patch - 0.62, 0, 1) * 1.6, 0, 1) * 0.7;
      const lushT = clamp(0.4 - patch, 0, 1) * 1.4;
      c.lerp(C_GRASS_DRY, dryT * grassT);
      c.lerp(C_GRASS_LUSH, lushT * grassT * 0.6);
      const rockT = Math.max(smoothstep(1.05, 1.7, slope), smoothstep(24, 40, h) * 0.7);
      c.lerp(n > 0.5 ? C_ROCK : C_ROCK_DARK, clamp(rockT, 0, 1));
      c.offsetHSL(0, 0, (n - 0.5) * 0.10 + (patch - 0.5) * 0.05);
    }

    c.multiplyScalar(cavityAO(x, z, h));
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const noiseTex = makeNoiseTexture();
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.96,
    metalness: 0.0,
  });
  // micro-detail: two noise scales of luma + slight hue jitter in world xz
  mat.customProgramCacheKey = () => 'terrnoise';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNoise = { value: noiseTex };
    // mirrors src/world/sky.js sun (14 deg elevation, -30 deg azimuth)
    shader.uniforms.uSunDir = { value: new THREE.Vector3(-0.4851, 0.2419, 0.8403).normalize() };
    shader.uniforms.uSkyTint = { value: new THREE.Vector3(0.12, 0.14, 0.15) };
    shader.vertexShader = 'varying vec3 vWPos;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
    );
    shader.fragmentShader = 'uniform sampler2D uNoise;\nuniform vec3 uSunDir;\nuniform vec3 uSkyTint;\nvarying vec3 vWPos;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      float nA = texture2D(uNoise, vWPos.xz * 0.0417).r;
      float nB = texture2D(uNoise, vWPos.xz * 0.35).g;
      float nC = texture2D(uNoise, vWPos.xz * 0.35).b;
      // third micro octave at ~0.9 scale: with the 0.34/0.22/0.26 amplitudes
      // the hills keep visible grain + hue break at 30-150 m instead of
      // reading as smooth gradients
      float nD = texture2D(uNoise, vWPos.xz * 0.9).r;
      diffuseColor.rgb *= 1.0 + (nA - 0.5) * 0.34 + (nB - 0.5) * 0.22 + (nD - 0.5) * 0.26;
      diffuseColor.rgb *= vec3(1.0 + (nC - 0.5) * 0.10, 1.0, 1.0 - (nC - 0.5) * 0.07);`
    ).replace('#include <opaque_fragment>', `
      // cheap wrap/sky-tint: faces turned away from the sun keep a constant
      // sky colour so shaded slopes read green, never near-black
      vec3 wN = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
      outgoingLight += diffuseColor.rgb * uSkyTint * (1.0 - clamp(dot(wN, uSunDir), 0.0, 1.0));
      #include <opaque_fragment>`);
  };

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return mesh;
}