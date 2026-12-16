// Rocks and trees scattered around the valley. Rocks in/near the channel are
// registered as circular colliders for the kayak physics + water foam collar.
// Trees: curved tapered bark trunks (canvas bark albedo + normal map) with a
// recursive branch structure and instanced alpha-tested leaf/needle cards
// (low-freq trunk bend + high-freq per-card flutter + back-light translucency
// via onBeforeCompile); conifers get layered needle-card whorls. LOD: beyond
// ~70 m (45 m on low) trees swap to camera-facing billboard impostors.
// Boulders: welded+displaced icospheres (multi-octave value noise + ridged
// cracks/strata) with SMOOTH normals and a triplanar procedural rock shader
// (grey-brown variation, moss on up-faces, wet band at the waterline).
// Also exports the leaf/flower texture and card-material factory reused by
// grass.js waterline undergrowth.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { RIVER, WORLD, meander, terrainHeight, terrainSlope, riverDist } from '../lib/noise.js';

export const SPAWN = { z: -60 };

// Mirrors src/world/sky.js (10 deg elevation, -30 deg azimuth): used for the
// leaf back-light term so cards glow when seen against the sun.
const SUN_DIR = new THREE.Vector3(-0.4924, 0.1736, 0.8529).normalize();
const SUN_TINT = new THREE.Color(1.0, 0.78, 0.52);

function smooth01(t) { const c = t < 0 ? 0 : (t > 1 ? 1 : t); return c * c * (3 - 2 * c); }

// deterministic tiny rng (seeded so QA close-ups are reproducible)
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
}

// --- 3D value noise (rock displacement) --------------------------------------

function hash3(x, y, z) {
  let h = (x * 374761393 + y * 668265263 + z * 1274126177) | 0;
  h = (h ^ (h >>> 13)) | 0;
  h = Math.imul(h, 1274126177) | 0;
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}
function smoothT(t) { return t * t * (3 - 2 * t); }
function vnoise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = smoothT(xf), v = smoothT(yf), w = smoothT(zf);
  let n = 0;
  for (let dz = 0; dz < 2; dz++) for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
    const wgt = (dx ? u : 1 - u) * (dy ? v : 1 - v) * (dz ? w : 1 - w);
    n += wgt * hash3(xi + dx, yi + dy, zi + dz);
  }
  return n;
}
function fbm3(x, y, z, oct = 4) {
  let a = 0.5, f = 1, s = 0, n = 0;
  for (let i = 0; i < oct; i++) { s += a * vnoise3(x * f, y * f, z * f); n += a; a *= 0.5; f *= 2.03; }
  return s / n;
}
function ridged3(x, y, z, oct = 3) {
  let a = 0.5, f = 1, s = 0, n = 0;
  for (let i = 0; i < oct; i++) {
    const v = 1 - Math.abs(2 * vnoise3(x * f, y * f, z * f) - 1);
    s += a * v * v; n += a; a *= 0.5; f *= 2.1;
  }
  return s / n;
}

// --- code-generated textures -------------------------------------------------

function canvas2d(S) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  return [cv, cv.getContext('2d')];
}

// shared bark height field (stretched vertical streaks + fissures)
function barkFields(S, seed) {
  const h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = x / S * 6, v = y / S * 1.4;
      let n = fbm3(u, v, seed * 0.13, 4);
      const crack = Math.pow(1 - Math.abs(2 * fbm3(u * 2.2 + 9, v * 0.55, 3.3, 3) - 1), 3);
      h[y * S + x] = n * 0.55 + crack * 0.45;
    }
  }
  return h;
}
let _barkNormal = null;
function getBarkNormal() {
  if (_barkNormal) return _barkNormal;
  const S = 256;
  const h = barkFields(S, 4.2);
  const [cv, ctx] = canvas2d(S);
  const img = ctx.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const xl = h[y * S + ((x - 1 + S) % S)], xr = h[y * S + ((x + 1) % S)];
      const yu = h[((y - 1 + S) % S) * S + x], yd = h[((y + 1) % S) * S + x];
      const dx = (xr - xl) * 2.2, dy = (yd - yu) * 2.2;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const i = (y * S + x) * 4;
      img.data[i] = (-dx * inv * 0.5 + 0.5) * 255;
      img.data[i + 1] = (-dy * inv * 0.5 + 0.5) * 255;
      img.data[i + 2] = (inv * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  _barkNormal = tex;
  return tex;
}
const _barkAlbedo = {};
function getBarkAlbedo(pale) {
  const key = pale ? 'pale' : 'brown';
  if (_barkAlbedo[key]) return _barkAlbedo[key];
  const S = 256;
  const h = barkFields(S, pale ? 9.7 : 4.2);
  const [cv, ctx] = canvas2d(S);
  const img = ctx.createImageData(S, S);
  const rnd = rng(pale ? 11 : 5);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      const v = h[y * S + x];
      let r, g, b;
      if (pale) {
        // birch: parchment white with dark lenticel dashes
        const band = Math.floor(y / S * 9);
        const dash = fbm3(x / S * 30 + band * 7, band * 3.1, 2.2, 2);
        const dark = dash > 0.72 && rnd() > 0.55;
        const lum = dark ? 0.16 : 0.78 + v * 0.18;
        r = lum * 255; g = lum * 246; b = lum * 232;
      } else {
        const lum = 0.30 + v * 0.42;
        r = lum * 255 * 0.92; g = lum * 255 * 0.74; b = lum * 255 * 0.56;
      }
      img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  _barkAlbedo[key] = tex;
  return tex;
}

let _leafTex = null;
export function getLeafTexture() {
  if (_leafTex) return _leafTex;
  const S = 128;
  const data = new Uint8Array(S * S * 4);
  const rnd = rng(7);
  const blobs = [];
  // 60 small blobs with varied luminance: internal contrast up close, and
  // enough total coverage that mipmapped alpha stays above alphaTest at
  // distance (alphaTest is 0.35 in the card + depth materials)
  for (let k = 0; k < 60; k++) {
    blobs.push({
      x: 0.10 + rnd() * 0.80, y: 0.10 + rnd() * 0.80,
      r: 0.04 + rnd() * 0.04, rot: rnd() * Math.PI,
      asp: 0.5 + rnd() * 0.3, lum: 0.5 + rnd() * 0.4,
    });
  }
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / S, v = (y + 0.5) / S;
      let cov = 0, lum = 1;
      for (let b = 0; b < blobs.length; b++) {
        const bl = blobs[b];
        const dx = u - bl.x, dy = v - bl.y;
        const cs = Math.cos(bl.rot), sn = Math.sin(bl.rot);
        const ex = (dx * cs + dy * sn) / (bl.r * bl.asp);
        const ey = (-dx * sn + dy * cs) / bl.r;
        const e = ex * ex + ey * ey;
        // wide alpha falloff: no paper-cutout edges where alphaTest clips
        const a = 1 - smooth01((e - 0.25) / 0.75);
        if (a > cov) { cov = a; lum = bl.lum; }
      }
      const i = (y * S + x) * 4;
      const l = Math.min(255, lum * 255);
      data[i] = l; data[i + 1] = l; data[i + 2] = l;
      data[i + 3] = cov * 255;
    }
  }
  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  _leafTex = tex;
  return tex;
}

let _needleTex = null;
function getNeedleTexture() {
  if (_needleTex) return _needleTex;
  const S = 64;
  const data = new Uint8Array(S * S * 4);
  const rnd = rng(21);
  const needles = [];
  // 44 long spikes + 26 short filler spikes at offset angles: the fillers
  // close the radial gaps so a whorl reads as a needle spray, not a palm fan
  for (let k = 0; k < 44; k++) {
    needles.push({ a: (k / 44) * Math.PI * 2 + rnd() * 0.3, len: 0.35 + rnd() * 0.3, lum: 0.6 + rnd() * 0.4, w: 0.026 });
  }
  for (let k = 0; k < 26; k++) {
    needles.push({ a: (k / 26) * Math.PI * 2 + 0.12 + rnd() * 0.2, len: 0.18 + rnd() * 0.22, lum: 0.5 + rnd() * 0.4, w: 0.03 });
  }
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / S - 0.5, v = (y + 0.5) / S - 0.5;
      let cov = 0, lum = 1;
      // radiating needle spikes from centre
      const d = Math.sqrt(u * u + v * v);
      const ang = Math.atan2(v, u);
      for (let k = 0; k < needles.length; k++) {
        const nd = needles[k];
        let da = ang - nd.a;
        while (da > Math.PI) da -= 2 * Math.PI;
        while (da < -Math.PI) da += 2 * Math.PI;
        const across = Math.abs(da) * d;
        const along = d / nd.len;
        const a = (1 - smooth01((along - 0.7) / 0.5)) * (1 - smooth01((across - nd.w) / 0.03));
        if (a > cov) { cov = a; lum = nd.lum; }
      }
      // small core so whorls read solid up close
      const core = 1 - smooth01((d - 0.06) / 0.08);
      if (core > cov) { cov = core; lum = 0.5; }
      const i = (y * S + x) * 4;
      const l = Math.min(255, lum * 255);
      data[i] = l * 0.8; data[i + 1] = l; data[i + 2] = l * 0.7;
      data[i + 3] = cov * 255;
    }
  }
  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  _needleTex = tex;
  return tex;
}

let _flowerTex = null;
export function getFlowerTexture() {
  if (_flowerTex) return _flowerTex;
  const S = 64;
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / S - 0.5, v = (y + 0.5) / S - 0.5;
      let cov = 0, r = 0, g = 0, b = 0;
      // five petals
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        const cx = Math.cos(a) * 0.24, cy = Math.sin(a) * 0.24;
        const dx = u - cx, dy = v - cy;
        const ex = dx / 0.20, ey = dy / 0.12;
        const e = ex * ex + ey * ey;
        const al = 1 - smooth01((e - 0.6) / 0.4);
        if (al > cov) { cov = al; r = 245; g = 242; b = 232; }
      }
      // golden centre
      const dc = Math.sqrt(u * u + v * v);
      const ac = 1 - smooth01((dc - 0.08) / 0.06);
      if (ac > cov) { cov = ac; r = 216; g = 178; b = 60; }
      const i = (y * S + x) * 4;
      data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = cov * 255;
    }
  }
  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  _flowerTex = tex;
  return tex;
}

// --- wind + translucency injection for leaf cards ------------------------------

// gust bend + per-card flutter, injected into BOTH the colour material and the
// shadow depth material so card shadows follow the sway (needs uTime/uSway)
const CARD_WIND_CHUNK = `
  #ifdef USE_INSTANCING
    vec3 iPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
    float gust = 0.5 + 0.5 * sin(dot(iPos.xz, vec2(0.8, 0.55)) * 0.5 - uTime * 1.6);
    transformed.xz += vec2(0.8, 0.55) * (gust * uSway);
    // high-frequency per-card flutter, different rate + phase from the
    // low-freq trunk bend so branches and cards never move in lockstep
    float ph = dot(iPos.xz, vec2(2.3, 1.9));
    float fl = sin(uTime * 6.3 + ph) + 0.6 * sin(uTime * 10.7 + ph * 1.7);
    transformed.xy += vec2(fl * 0.045, fl * 0.06) * (0.4 + 0.6 * gust);
  #endif`;

export function makeCardMaterial(key, sway, tex) {
  const map = tex || getLeafTexture();
  const mat = new THREE.MeshLambertMaterial({
    color: 0xffffff, map, alphaTest: 0.35, side: THREE.DoubleSide,
  });
  mat.customProgramCacheKey = () => 'leafcard' + key + (map === _needleTex ? 'N' : 'L');
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    shader.uniforms.uSway = { value: sway };
    shader.uniforms.uSunDir = { value: SUN_DIR };
    shader.uniforms.uSunTint = { value: SUN_TINT };
    shader.vertexShader = `
      uniform float uTime;
      uniform float uSway;
      uniform vec3 uSunDir;
      varying vec3 vSunV;
      varying vec3 vViewV;
    ` + shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>' + CARD_WIND_CHUNK)
      .replace('#include <project_vertex>', `
        vec4 wPos4 = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wPos4 = instanceMatrix * wPos4;
        #endif
        wPos4 = modelMatrix * wPos4;
        vSunV = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
        vViewV = normalize((viewMatrix * vec4(cameraPosition - wPos4.xyz, 0.0)).xyz);
        #include <project_vertex>`);
    shader.fragmentShader = `
      uniform vec3 uSunTint;
      varying vec3 vSunV;
      varying vec3 vViewV;
    ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
      float trGl = pow(clamp(dot(normalize(vViewV), -normalize(vSunV)), 0.0, 1.0), 3.0);
      outgoingLight += uSunTint * trGl * 0.22 * diffuseColor.rgb;
      // sky floor: shadowed cards keep a hemi-like lift so back-lit sides
      // never read as black silhouettes
      outgoingLight += diffuseColor.rgb * vec3(0.09, 0.11, 0.14);
      #include <opaque_fragment>`);
    mat.userData.shader = shader;
  };
  return mat;
}

export function cardDepthMaterial(tex, sway = 0.07) {
  const mat = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking, map: tex || getLeafTexture(), alphaTest: 0.35, side: THREE.DoubleSide,
  });
  // same wind as the colour material so card shadows sway with the cards
  mat.customProgramCacheKey = () => 'carddepth' + sway + (tex === _needleTex ? 'N' : 'L');
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    shader.uniforms.uSway = { value: sway };
    shader.vertexShader = `
      uniform float uTime;
      uniform float uSway;
    ` + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>' + CARD_WIND_CHUNK);
    mat.userData.shader = shader;
  };
  return mat;
}

// simple travelling-gust bend for trunks / stems (low freq) + sky-floor lift
function injectWind(mat, sway, height) {
  mat.customProgramCacheKey = () => 'vegwind' + sway + '_' + height;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    shader.uniforms.uSway = { value: sway };
    shader.vertexShader = `
      uniform float uTime;
      uniform float uSway;
    ` + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 iPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        float gust = 0.5 + 0.5 * sin(dot(iPos.xz, vec2(0.8, 0.55)) * 0.5 - uTime * 1.6);
        float bendAmt = pow(max(transformed.y, 0.0) / ${height.toFixed(2)}, 2.0) * uSway * gust;
        transformed.x += bendAmt;
        transformed.z += bendAmt * 0.6;
      #endif`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      outgoingLight += diffuseColor.rgb * vec3(0.09, 0.11, 0.13);
      #include <opaque_fragment>`);
    mat.userData.shader = shader;
  };
}

// --- tree geometries -----------------------------------------------------------

// curved tapered trunk: cylinder sheared along a gentle S-curve + radial bump
function curvedTrunkGeo(H, rBase, rTop, curveA, curveB, seed, segs = 8, radial = 7) {
  const g = new THREE.CylinderGeometry(rTop, rBase, H, radial, segs, false);
  g.translate(0, H / 2, 0);
  const pos = g.attributes.position;
  const rnd = rng(seed);
  const ph = rnd() * 6.28;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const t = y / H;
    const bend = t * t;
    const ox = curveA * bend + 0.06 * Math.sin(t * 5 + ph) * t;
    const oz = curveB * bend + 0.06 * Math.cos(t * 4.3 + ph) * t;
    const r = Math.sqrt(x * x + z * z);
    if (r > 1e-5) {
      const bump = 1 + 0.10 * (fbm3(x * 3 + seed, y * 1.5, z * 3, 2) - 0.5) * 2;
      pos.setX(i, x * bump + ox);
      pos.setZ(i, z * bump + oz);
    } else {
      pos.setX(i, ox); pos.setZ(i, oz);
    }
  }
  g.computeVertexNormals();
  return g;
}

// recursive branch structure (3 levels); returns branch geos + tip points
function branchParts(seed, H, curveA, curveB, tips) {
  const rnd = rng(seed);
  const parts = [];
  const up = new THREE.Vector3(0, 1, 0);
  const q = new THREE.Quaternion();
  const m = new THREE.Matrix4();
  const one = new THREE.Vector3(1, 1, 1);
  function addBranch(origin, dir, len, rad, depth) {
    const g = new THREE.CylinderGeometry(rad * 0.45, rad, len, 5, 1);
    g.translate(0, len / 2, 0);
    q.setFromUnitVectors(up, dir);
    m.compose(origin, q, one);
    g.applyMatrix4(m);
    parts.push(g);
    const end = origin.clone().addScaledVector(dir, len);
    if (depth === 0 || len < 0.35) { tips.push(end); return; }
    // foliage point at every fork so cards grow along limbs, not just at ends
    tips.push(origin);
    for (let k = 0; k < 2; k++) {
      const nd = dir.clone();
      nd.x += (rnd() - 0.5) * 1.5; nd.y += (rnd() - 0.2) * 0.8; nd.z += (rnd() - 0.5) * 1.5;
      nd.normalize();
      const t0 = 0.55 + rnd() * 0.4;
      addBranch(origin.clone().addScaledVector(dir, len * t0), nd, len * (0.55 + rnd() * 0.2), rad * 0.55, depth - 1);
    }
  }
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + rnd() * 1.3;
    const y0 = H * (0.55 + 0.3 * (k / 3)) + rnd() * 0.2;
    const dir = new THREE.Vector3(Math.cos(a), 0.75 + rnd() * 0.35, Math.sin(a)).normalize();
    const b = (y0 / H) * (y0 / H);
    const origin = new THREE.Vector3(curveA * b, y0, curveB * b);
    addBranch(origin, dir, 1.05 + rnd() * 0.4, 0.055, 2);
  }
  return parts;
}

function buildBroadleafTrunkGeo(seed, birch) {
  const curveA = birch ? 0.18 : 0.30;
  const curveB = birch ? 0.10 : -0.22;
  const H = birch ? 3.0 : 2.7;
  const trunk = curvedTrunkGeo(H, birch ? 0.10 : 0.20, birch ? 0.045 : 0.09, curveA, curveB, seed);
  const tips = [];
  const g = mergeGeometries([trunk, ...branchParts(seed, H, curveA, curveB, tips)]);
  return { geo: g, tips, H };
}

// --- boulder geometry ----------------------------------------------------------

function boulderGeo(seed, detail = 5) {
  let g = mergeVertices(new THREE.IcosahedronGeometry(1, detail), 1e-4); // weld -> smooth normals
  const pos = g.attributes.position;
  const v = new THREE.Vector3();
  const sx = 0.8 + hash3(seed, 1, 2) * 0.5, sy = 0.6 + hash3(seed, 3, 4) * 0.4, sz = 0.8 + hash3(seed, 5, 6) * 0.5;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    // frequencies kept low / amplitudes gentle so features stay resolved by
    // the 720-tri shell: high-freq notches read as angular facets in silhouette
    const base = fbm3(v.x * 1.7 + seed, v.y * 1.7, v.z * 1.7 + seed * 0.7, 4) - 0.5;
    const mid = vnoise3(v.x * 2.0 + seed, v.y * 2.0, v.z * 2.0 + 3.1) - 0.5;
    const strata = ridged3(v.x * 1.5, v.y * 2.4 + seed, v.z * 1.5, 3);
    const crack = ridged3(v.x * 1.8 + 17, v.y * 1.8, v.z * 1.8 + 5, 2);
    let r = 1 + base * 0.55 + mid * 0.06 - strata * 0.03 - crack * crack * 0.04;
    r *= 1 - 0.12 * smooth01((-v.y - 0.4) / 0.6); // flatten underside for burial
    v.multiplyScalar(r);
    pos.setXYZ(i, v.x * sx, v.y * sy, v.z * sz);
  }
  // one light Laplacian relaxation: melts crease corners the displaced shell
  // would otherwise show as faceted notches in the silhouette
  const idx = g.index.array;
  const N = pos.count;
  const ax = new Float32Array(N), ay = new Float32Array(N), az = new Float32Array(N);
  const ac = new Float32Array(N);
  const px = pos.array;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    ax[a] += px[b * 3] + px[c * 3]; ay[a] += px[b * 3 + 1] + px[c * 3 + 1]; az[a] += px[b * 3 + 2] + px[c * 3 + 2]; ac[a] += 2;
    ax[b] += px[a * 3] + px[c * 3]; ay[b] += px[a * 3 + 1] + px[c * 3 + 1]; az[b] += px[a * 3 + 2] + px[c * 3 + 2]; ac[b] += 2;
    ax[c] += px[a * 3] + px[b * 3]; ay[c] += px[a * 3 + 1] + px[b * 3 + 1]; az[c] += px[a * 3 + 2] + px[b * 3 + 2]; ac[c] += 2;
  }
  for (let i = 0; i < N; i++) {
    const inv = 1 / ac[i];
    pos.setXYZ(i,
      px[i * 3] + 0.3 * (ax[i] * inv - px[i * 3]),
      px[i * 3 + 1] + 0.3 * (ay[i] * inv - px[i * 3 + 1]),
      px[i * 3 + 2] + 0.3 * (az[i] * inv - px[i * 3 + 2]));
  }
  g.computeVertexNormals();
  return g;
}

// --- billboard impostors for far LOD -------------------------------------------

function impostorTexture(species) {
  const S = 128;
  const [cv, ctx] = canvas2d(S);
  const rnd = rng(species === 'conifer' ? 31 : species === 'birch' ? 27 : 23);
  ctx.clearRect(0, 0, S, S);
  if (species === 'conifer') {
    ctx.fillStyle = '#2c4423';
    for (let t = 0; t < 4; t++) {
      const y0 = S * (0.10 + t * 0.2), w = S * (0.42 - t * 0.09);
      ctx.beginPath();
      ctx.moveTo(S / 2, y0);
      ctx.lineTo(S / 2 - w, y0 + S * 0.36);
      ctx.lineTo(S / 2 + w, y0 + S * 0.36);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#4a3624';
    ctx.fillRect(S / 2 - 3, S * 0.88, 6, S * 0.12);
  } else {
    const pale = species === 'birch';
    ctx.strokeStyle = pale ? '#cfc8b8' : '#5d4630';
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(S / 2, S); ctx.lineTo(S / 2 + 4, S * 0.45); ctx.stroke();
    for (let k = 0; k < 60; k++) {
      const a = rnd() * Math.PI * 2, rr = Math.pow(rnd(), 0.6) * S * 0.34;
      const x = S / 2 + Math.cos(a) * rr, y = S * 0.38 + Math.sin(a) * rr * 0.8;
      ctx.fillStyle = pale
        ? `rgba(${150 + rnd() * 60 | 0},${170 + rnd() * 50 | 0},${70 + rnd() * 40 | 0},0.95)`
        : `rgba(${52 + rnd() * 40 | 0},${86 + rnd() * 46 | 0},${38 + rnd() * 30 | 0},0.95)`;
      ctx.beginPath(); ctx.arc(x, y, 6 + rnd() * 8, 0, 6.283); ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// --- main ----------------------------------------------------------------------

export function createScatter() {
  const group = new THREE.Group();
  const colliders = [];
  const W = RIVER.halfWidth;
  const place = rng(1337); // seeded placement: reproducible close-ups

  // scratch objects (no per-frame allocation)
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const eul = new THREE.Euler();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const col = new THREE.Color();

  // --- rocks ----------------------------------------------------------------
  const ROCKS = 80;
  const rockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 });
  rockMat.customProgramCacheKey = () => 'rocktri';
  rockMat.onBeforeCompile = (shader) => {
    shader.vertexShader = `
      varying vec3 vWPos;
      varying vec3 vWN;
    ` + shader.vertexShader.replace(
      '#include <beginnormal_vertex>',
      `#include <beginnormal_vertex>
      #ifdef USE_INSTANCING
        vWN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
      #else
        vWN = normalize(mat3(modelMatrix) * objectNormal);
      #endif`
    ).replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vec4 wp4 = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        wp4 = instanceMatrix * wp4;
      #endif
      vWPos = (modelMatrix * wp4).xyz;`
    );
    shader.fragmentShader = `
      varying vec3 vWPos;
      varying vec3 vWN;
      float rhash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      float rvn(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float n000 = rhash(i), n100 = rhash(i + vec3(1,0,0)), n010 = rhash(i + vec3(0,1,0)), n110 = rhash(i + vec3(1,1,0));
        float n001 = rhash(i + vec3(0,0,1)), n101 = rhash(i + vec3(1,0,1)), n011 = rhash(i + vec3(0,1,1)), n111 = rhash(i + vec3(1,1,1));
        return mix(mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
                   mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y), f.z);
      }
      float rfbm(vec3 p) {
        float s = 0.0, a = 0.5, n = 0.0;
        for (int i = 0; i < 4; i++) { s += a * rvn(p); n += a; a *= 0.5; p *= 2.03; }
        return s / n;
      }
      float rridged(vec3 p) {
        float s = 0.0, a = 0.5, n = 0.0;
        for (int i = 0; i < 3; i++) { float v = 1.0 - abs(2.0 * rvn(p) - 1.0); s += a * v * v; n += a; a *= 0.5; p *= 2.1; }
        return s / n;
      }
    ` + shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      vec3 wn = normalize(vWN);
      vec3 p = vWPos;
      // high frequencies: blotches read as grain, not paint patches
      float nBig = rfbm(p * 4.5);
      float nMed = rfbm(p * 9.0 + 13.0);
      float strata = rridged(p * vec3(2.0, 5.0, 2.0) + 3.1);
      // crack freq high + amplitude low: fine speckle, not brown camo veins
      float crack = rridged(p * 13.0 + 11.7);
      // cool neutral albedo: under the warm sun this reads as grey stone,
      // not tan; the warm mix only tints a few patches
      vec3 grey = mix(vec3(0.42, 0.45, 0.50), vec3(0.62, 0.64, 0.68), nBig);
      grey = mix(grey, vec3(0.58, 0.55, 0.50), smoothstep(0.55, 0.85, rfbm(p * 0.8 + 7.0)) * 0.25);
      grey *= 1.0 - 0.12 * smoothstep(0.78, 0.97, strata);
      grey *= 1.0 - 0.22 * smoothstep(0.60, 0.80, crack);
      float up = clamp(wn.y, 0.0, 1.0);
      // moss settles into crevices + up-faces: patch noise is higher freq and
      // tighter than before, and gated by the crack field so it never
      // airbrushes across the dome
      float mossN = smoothstep(0.52, 0.72, rfbm(p * 3.4 + 5.0));
      float moss = mossN * (0.15 + 0.85 * smoothstep(0.05, 0.55, up))
                 * (0.30 + 0.70 * smoothstep(0.45, 0.80, crack));
      grey = mix(grey, vec3(0.30, 0.42, 0.18), moss);
      grey *= 1.0 - 0.10 * moss; // ground the patches
      // tight, clearly visible waterline band
      float wet = 1.0 - smoothstep(0.0, 0.35, vWPos.y);
      grey *= mix(1.0, 0.3, wet);
      diffuseColor.rgb *= grey;`
    ).replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
      float wetR = 1.0 - smoothstep(0.0, 0.35, vWPos.y);
      roughnessFactor = mix(0.9, 1.0, nMed) * mix(1.0, 0.45, wetR);`
    ).replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
      // derivative bump: screen-space gradient of the ridged crack field, bent
      // into the world xz axes (y = 0) and rotated into view space, so cracks
      // self-shadow as crevices instead of reading as flat albedo veins. The
      // gradient is divided by the pixel footprint in world units so the tilt
      // is resolution/distance independent; 0.9 * 0.018 is the crevice depth
      // in metres, faded out with distance to avoid far-dome aliasing.
      vec3 gW = vec3(dFdx(crack), 0.0, dFdy(crack));
      float foot = max(max(abs(dFdx(vWPos.x)), abs(dFdx(vWPos.z))), abs(dFdy(vWPos.z)));
      float fade = 1.0 - smoothstep(10.0, 28.0, distance(vWPos, cameraPosition));
      vec3 bv = gW / max(foot, 1e-5) * (0.9 * 0.018) * fade;
      // cap the tilt (~6 deg): a larger tilt swings NdotL/H into clipping on the
      // sun-facing crack walls and burns white specular veins along the ridges
      float bl = length(bv);
      if (bl > 0.0001) bv *= 0.0001 / bl;
      normal = normalize(normal + (viewMatrix * vec4(bv, 0.0)).xyz);`
    );
  };
  // 4 shape variants so boulders are not clones
  const rockGeos = [boulderGeo(3.7), boulderGeo(8.1), boulderGeo(13.9), boulderGeo(21.3)];
  const rockMeshes = rockGeos.map((g, i) => {
    const im = new THREE.InstancedMesh(g, rockMat, ROCKS);
    im.name = 'rocks' + i;
    im.castShadow = true;
    im.receiveShadow = true;
    im.frustumCulled = false;
    im.count = 0;
    group.add(im);
    return im;
  });

  let ri = 0;
  let attempts = 0;
  const rockCounts = [0, 0, 0, 0];
  function placeRock(x, z, r, inChannel) {
    const variant = ri % 4;
    const h = terrainHeight(x, z);
    p.set(x, h + r * 0.28, z); // partly buried
    eul.set((place() - 0.5) * 0.5, place() * Math.PI * 2, (place() - 0.5) * 0.5);
    q.setFromEuler(eul);
    s.set(r * (0.85 + place() * 0.4), r * (0.62 + place() * 0.4), r * (0.85 + place() * 0.4));
    m.compose(p, q, s);
    const mesh = rockMeshes[variant];
    mesh.setMatrixAt(rockCounts[variant], m);
    if (place() < 0.3) col.setHex(0x8a9a6a);
    // near-neutral grey: warm hue + higher sat read as a pink-tan cast
    else col.setHSL(0.08, 0.02 + place() * 0.02, 0.52 + place() * 0.16);
    col.offsetHSL(0, 0, (place() - 0.5) * 0.1);
    mesh.setColorAt(rockCounts[variant], col);
    rockCounts[variant]++;
    mesh.count = rockCounts[variant];
    // vis = approx crown top above water, used to sort so colliders[0]
    // (the ?shot=boulder-close subject) is a rock that actually breaks water
    if (inChannel) colliders.push({ x, z, r: r * 0.8, vis: h + r * 1.1 });
    ri++;
  }
  // hero boulders first so colliders[0] / ?shot=boulder-close frames a rock:
  // the shallow band (h in [-0.6,-0.12]) only exists at off ~ +/-8.5..11
  heroRock:
  for (let z = -52; z < -8; z += 1.5) {
    for (const sd of [-1, 1]) {
      for (const off of [9.6, 10.3, 9.0, 10.9]) {
        const x = meander(z) + sd * off;
        const h = terrainHeight(x, z);
        if (h < -0.6 || h > -0.12) continue;
        placeRock(x, z, 1.15 + place() * 0.35, true);
        if (ri >= 2) break heroRock;
      }
    }
  }
  while (ri < ROCKS && attempts < ROCKS * 30) {
    attempts++;
    const inChannel = place() < 0.6;
    const z = (place() * 2 - 1) * (WORLD.half - 30);
    const off = inChannel
      ? (place() * 2 - 1) * W * 0.85
      : W + 1 + place() * 7;
    const x = meander(z) + off;
    if (Math.abs(z - SPAWN.z) < 30 && Math.abs(off) < 6) continue;
    const r = 0.5 + place() * (inChannel ? 1.1 : 1.6);
    const h = terrainHeight(x, z);
    if (inChannel && h < -0.7) continue;
    placeRock(x, z, r, inChannel);
  }
  // guarantee visible in-channel boulders along the race course
  let channelCount = colliders.length;
  let guard = 0;
  while (channelCount < 12 && ri < ROCKS && guard < 400) {
    guard++;
    const z = SPAWN.z + 10 + place() * 210;
    const off = (place() * 2 - 1) * W * 0.95;
    const x = meander(z) + off;
    const r = 0.5 + place() * 1.0;
    const h = terrainHeight(x, z);
    if (h < -0.7 || h > -0.05) continue;
    placeRock(x, z, r, true);
    channelCount++;
  }
  rockMeshes.forEach((im) => {
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
  });

  // --- trees ------------------------------------------------------------------
  const TREES = 240;
  const BL_MAX = 130, BI_MAX = 70, CO_MAX = 90;
  const CARD_MAX = TREES * 48;   // worst case 130*54 + 70*50 = 10.5k cards
  const NEEDLE_MAX = CO_MAX * 60;

  const barkMat = new THREE.MeshStandardMaterial({
    map: getBarkAlbedo(false), normalMap: getBarkNormal(), roughness: 0.95,
  });
  injectWind(barkMat, 0.035, 3.2);
  const birchMat = new THREE.MeshStandardMaterial({
    map: getBarkAlbedo(true), normalMap: getBarkNormal(), roughness: 0.85,
  });
  injectWind(birchMat, 0.045, 3.4);
  const coTrunkMat = new THREE.MeshStandardMaterial({
    map: getBarkAlbedo(false), normalMap: getBarkNormal(), roughness: 0.95,
  });
  injectWind(coTrunkMat, 0.03, 3.6);
  const leafMat = makeCardMaterial('tree', 0.07);
  const needleMat = makeCardMaterial('needle', 0.05, getNeedleTexture());

  const blBuild = buildBroadleafTrunkGeo(5.1, false);
  const biBuild = buildBroadleafTrunkGeo(9.3, true);
  const coTrunk = curvedTrunkGeo(1.1, 0.10, 0.05, 0.05, 0.03, 2.2, 4, 6);

  const trunksBL = new THREE.InstancedMesh(blBuild.geo, barkMat, BL_MAX);
  const trunksBI = new THREE.InstancedMesh(biBuild.geo, birchMat, BI_MAX);
  const cones = new THREE.InstancedMesh(coTrunk, coTrunkMat, CO_MAX);
  const cards = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), leafMat, CARD_MAX);
  const needles = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), needleMat, NEEDLE_MAX);
  trunksBL.castShadow = true;
  trunksBI.castShadow = true;
  cones.castShadow = true;
  cones.receiveShadow = true;
  cards.castShadow = true;
  cards.receiveShadow = true;
  const cardDepth = cardDepthMaterial(getLeafTexture(), 0.07);
  const needleDepth = cardDepthMaterial(getNeedleTexture(), 0.05);
  cards.customDepthMaterial = cardDepth;
  needles.castShadow = true;
  needles.customDepthMaterial = needleDepth;
  [trunksBL, trunksBI, cones, cards, needles].forEach(msh => { msh.frustumCulled = false; });
  // Pre-allocate instanceColor buffers at build time (before the first draw):
  // attributes created later miss the VAO/program setup and read as zero.
  const prealloc = (im, n) => {
    im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
  };
  prealloc(trunksBL, BL_MAX); prealloc(trunksBI, BI_MAX); prealloc(cones, CO_MAX);
  prealloc(cards, CARD_MAX); prealloc(needles, NEEDLE_MAX);

  // far LOD: camera-facing billboard impostors per species
  const quadGeo = new THREE.PlaneGeometry(1, 1);
  quadGeo.translate(0, 0.5, 0);
  // card factory gives billboards the same sky-floor lift + back-light glow
  const farMatBL = makeCardMaterial('farBL', 0.02, impostorTexture('broadleaf'));
  const farMatBI = makeCardMaterial('farBI', 0.02, impostorTexture('birch'));
  const farMatCO = makeCardMaterial('farCO', 0.02, impostorTexture('conifer'));
  const farBL = new THREE.InstancedMesh(quadGeo, farMatBL, BL_MAX);
  const farBI = new THREE.InstancedMesh(quadGeo, farMatBI, BI_MAX);
  const farCO = new THREE.InstancedMesh(quadGeo, farMatCO, CO_MAX);
  [farBL, farBI, farCO].forEach(f => { f.frustumCulled = false; f.castShadow = false; f.count = 0; });
  prealloc(farBL, BL_MAX); prealloc(farBI, BI_MAX); prealloc(farCO, CO_MAX);

  // per-tree records; card/needle transforms precomputed once, rewritten by
  // the 4 Hz LOD pass (sequential indices, scratch objects only)
  const trees = [];
  const treeSpots = []; // {x, y, z, scale, species} for close-up camera presets

  function makeCardData(x, y, z, scale, species, tips) {
    const isBirch = species === 'birch';
    // tighter cluster radius + slightly larger cards: neighbouring cards
    // overlap into one mass so no sky shows through at 2-4 m
    const rr = isBirch ? 0.34 : 0.42;
    const csBase = isBirch ? 1.02 : 1.22;
    const out = [];
    const push = (tip, jitter) => {
      out.push({
        px: x + tip.x * scale + (place() - 0.5) * rr * scale * jitter,
        py: y + tip.y * scale * 0.92 + (place() - 0.5) * rr * scale * jitter,
        pz: z + tip.z * scale + (place() - 0.5) * rr * scale * jitter,
        ex: (place() - 0.5) * 1.0, ey: place() * Math.PI * 2, ez: (place() - 0.5) * 1.0,
        cs: csBase * scale * (0.85 + place() * 0.4),
        hue: isBirch ? 0.17 + place() * 0.03 : 0.26 + place() * 0.05,
        sat: 0.5 + place() * 0.15,
        lum: (isBirch ? 0.4 : 0.32) + place() * 0.12,
      });
    };
    // guaranteed coverage: two offset cards on every fork + tip (no bare twigs,
    // cards overlap), then fill the crown with wider-jitter cards
    for (const tip of tips) { push(tip, 0.7); push(tip, 1.1); }
    const n = isBirch ? 2 * tips.length + 8 : 2 * tips.length + 12;
    for (let k = out.length; k < n; k++) push(tips[k % tips.length], 1.3);
    return out;
  }
  function makeNeedleData(x, y, z, scale) {
    const out = [];
    // 6 rings x 10 cards, staggered ring angle + per-card tilt/radius/size
    // jitter: whorls read layered (offset rings, varied tilt) instead of flat
    // radial starbursts, and the overlaps close the gaps at 2-4 m
    for (let k = 0; k < 6; k++) {
      const fy = 0.62 + k * 0.52;
      const ringR = (0.98 - k * 0.16) * scale;
      const aOff = k * 0.9;
      for (let j = 0; j < 10; j++) {
        const a = (j / 10) * Math.PI * 2 + aOff;
        const rr = ringR * (0.82 + place() * 0.16);
        out.push({
          px: x + Math.cos(a) * rr,
          py: y + fy * scale,
          pz: z + Math.sin(a) * rr,
          ex: -0.45 - k * 0.05 - place() * 0.35,
          ey: a + Math.PI / 2 + (place() - 0.5) * 0.6,
          ez: (place() - 0.5) * 0.4,
          cs: (0.95 - k * 0.10) * scale * (0.85 + place() * 0.3),
          hue: 0.31 + place() * 0.04,
          sat: 0.5 + place() * 0.15,
          lum: 0.30 + place() * 0.10,
        });
      }
    }
    return out;
  }

  const speciesCount = { broadleaf: 0, birch: 0, conifer: 0 };
  function addTree(x, z, species, scale) {
    const cap = species === 'broadleaf' ? BL_MAX : species === 'birch' ? BI_MAX : CO_MAX;
    if (speciesCount[species] >= cap) return null;
    speciesCount[species]++;
    const h = terrainHeight(x, z);
    const t = { x, y: h, z, species, scale, cards: [], needles: [] };
    eul.set(0, place() * Math.PI * 2, 0);
    q.setFromEuler(eul);
    t.quat = q.clone();
    p.set(x, h - 0.12, z);
    s.set(scale, scale * (species === 'conifer' ? 0.9 + place() * 0.35 : 1), scale);
    m.compose(p, q, s);
    t.matrix = m.clone();
    col.setHSL(0.08 + place() * 0.03, 0.25 + place() * 0.2, 0.8 + place() * 0.2);
    t.trunkColor = col.clone();
    if (species === 'conifer') t.needles = makeNeedleData(x, h, z, scale);
    else t.cards = makeCardData(x, h, z, scale, species, species === 'birch' ? biBuild.tips : blBuild.tips);
    trees.push(t);
    treeSpots.push({ x, y: h, z, scale, species });
    return t;
  }

  // hero trees first (treeSpots[3] is what ?shot=tree-close frames)
  const heroSpots = [];
  attempts = 0;
  while (heroSpots.length < 6 && attempts < 800) {
    attempts++;
    const z = -46 + (place() - 0.5) * 30;
    const side = place() < 0.5 ? 1 : -1;
    const off = side * (W + 8 + place() * 5);
    const x = meander(z) + off;
    const h = terrainHeight(x, z);
    if (h < 1.5 || h > 6) continue;
    if (terrainSlope(x, z) > 0.8) continue;
    heroSpots.push({ x, z });
  }
  const heroSpecies = ['broadleaf', 'birch', 'conifer', 'broadleaf', 'broadleaf', 'conifer'];
  for (let k = 0; k < heroSpots.length; k++) {
    addTree(heroSpots[k].x, heroSpots[k].z, heroSpecies[k], 1.0 + place() * 0.3);
  }
  attempts = 0;
  while (trees.length < TREES && attempts < TREES * 40) {
    attempts++;
    const x = (place() * 2 - 1) * (WORLD.half - 20);
    const z = (place() * 2 - 1) * (WORLD.half - 20);
    const d = riverDist(x, z);
    if (d < W + 7 || d > 165) continue;
    const h = terrainHeight(x, z);
    if (h < 1.3 || h > 30) continue;
    const slope = terrainSlope(x, z);
    if (slope > 0.95) continue;
    if (Math.abs(z - SPAWN.z) < 12 && d < W + 14) continue;
    // species: conifers on high/steep ground, birch on the low river side
    const roll = place();
    const species = (h > 5 || slope > 0.55) ? 'conifer' : (d < W + 20 && h < 4.5 && roll < 0.55) ? 'birch' : 'broadleaf';
    const scale = 0.8 + place() * (species === 'conifer' ? 1.3 : 0.9);
    addTree(x, z, species, scale);
  }

  group.add(trunksBL, trunksBI, cones, cards, needles, farBL, farBI, farCO);

  // --- LOD + wind pass (4 Hz, scratch objects only) ---------------------------
  let lowQ = false;
  let lodDist = 70;
  const camPos = new THREE.Vector3();
  const fm = new THREE.Matrix4();
  const fq = new THREE.Quaternion();
  const fs = new THREE.Vector3();
  const fup = new THREE.Vector3(0, 1, 0);
  let lastTick = -1;
  function rebuildAndTick(now, camera) {
    camPos.copy(camera.position);
    let iBL = 0, iBI = 0, iCO = 0, iCard = 0, iNeedle = 0;
    let fBL = 0, fBI = 0, fCO = 0;
    const ld2 = lodDist * lodDist;
    for (let i = 0; i < trees.length; i++) {
      const t = trees[i];
      const dx = t.x - camPos.x, dz = t.z - camPos.z;
      const far = dx * dx + dz * dz > ld2;
      if (far) {
        const yaw = Math.atan2(camPos.x - t.x, camPos.z - t.z);
        fq.setFromAxisAngle(fup, yaw);
        const w = (t.species === 'conifer' ? 2.4 : 3.6) * t.scale;
        const hgt = (t.species === 'conifer' ? 4.4 : 3.8) * t.scale;
        fs.set(w, hgt, 1);
        fm.compose(p.set(t.x, t.y - 0.1, t.z), fq, fs);
        if (t.species === 'conifer') { farCO.setMatrixAt(fCO, fm); farCO.setColorAt(fCO, col.setHSL(0.30, 0.45, 0.62)); fCO++; }
        else if (t.species === 'birch') { farBI.setMatrixAt(fBI, fm); farBI.setColorAt(fBI, col.setHSL(0.18, 0.5, 0.66)); fBI++; }
        else { farBL.setMatrixAt(fBL, fm); farBL.setColorAt(fBL, col.setHSL(0.26, 0.45, 0.62)); fBL++; }
        continue;
      }
      if (t.species === 'conifer') {
        if (iCO >= CO_MAX) continue;
        cones.setMatrixAt(iCO, t.matrix);
        cones.setColorAt(iCO, t.trunkColor);
        iCO++;
        const use = lowQ ? 30 : 60;
        for (let k = 0; k < use && iNeedle < NEEDLE_MAX; k++) {
          const c = t.needles[k];
          eul.set(c.ex, c.ey, c.ez);
          q.setFromEuler(eul);
          s.set(c.cs, c.cs, c.cs);
          fm.compose(p.set(c.px, c.py, c.pz), q, s);
          needles.setMatrixAt(iNeedle, fm);
          needles.setColorAt(iNeedle, col.setHSL(c.hue, c.sat, c.lum));
          iNeedle++;
        }
      } else {
        const isBirch = t.species === 'birch';
        const mi = isBirch ? iBI : iBL;
        if (isBirch) iBI++; else iBL++;
        const mesh = isBirch ? trunksBI : trunksBL;
        mesh.setMatrixAt(mi, t.matrix);
        mesh.setColorAt(mi, t.trunkColor);
        const use = lowQ ? Math.ceil(t.cards.length * 0.6) : t.cards.length;
        for (let k = 0; k < use && iCard < CARD_MAX; k++) {
          const c = t.cards[k];
          eul.set(c.ex, c.ey, c.ez);
          q.setFromEuler(eul);
          s.set(c.cs, c.cs, c.cs);
          fm.compose(p.set(c.px, c.py, c.pz), q, s);
          cards.setMatrixAt(iCard, fm);
          cards.setColorAt(iCard, col.setHSL(c.hue, c.sat, c.lum));
          iCard++;
        }
      }
    }
    trunksBL.count = Math.min(iBL, BL_MAX);
    trunksBI.count = Math.min(iBI, BI_MAX);
    cones.count = iCO;
    cards.count = iCard;
    needles.count = iNeedle;
    farBL.count = fBL; farBI.count = fBI; farCO.count = fCO;
    [trunksBL, trunksBI, cones, cards, needles, farBL, farBI, farCO].forEach(msh => {
      msh.instanceMatrix.needsUpdate = true;
      if (msh.instanceColor) msh.instanceColor.needsUpdate = true;
    });
  }
  function onBeforeRender(renderer, scene, camera) {
    if (!camera) return;
    const now = performance.now() * 0.001;
    for (const mat of [barkMat, birchMat, coTrunkMat, leafMat, needleMat,
      farMatBL, farBI, farCO, cardDepth, needleDepth]) {
      const sh = mat.userData.shader;
      if (sh) sh.uniforms.uTime.value = now;
    }
    if (lastTick >= 0 && now - lastTick < 0.25) return;
    lastTick = now;
    try { rebuildAndTick(now, camera); } catch (e) { /* never throw in the render loop */ }
  }
  trunksBL.onBeforeRender = onBeforeRender;
  // most visible boulder first: ?shot=boulder-close frames colliders[0]
  colliders.sort((a, b) => b.vis - a.vis);
  // debug handle for visual probes (QA)
  window.__scatter = { group, colliders, trunksBL, trunksBI, cones, cards, needles, farBL, farBI, farCO, rockMeshes, leafMat, needleMat, barkMat, setQuality };
  // quality entry point: the lead calls this from applyQuality (main.js owns
  // the global KeyG toggle; scatter must NOT listen to the keyboard itself)
  function setQuality(low) {
    lowQ = !!low;
    lodDist = lowQ ? 45 : 70;
  }

  return { group, colliders, treeSpots, setQuality };
}