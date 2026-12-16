// Instanced grass carpet, reeds and waterline undergrowth (cattails, bush
// clusters, wildflowers, driftwood). Wind is a travelling gust injected into
// Lambert materials via onBeforeCompile; blades carry a baked vertex-colour
// gradient (dark base -> warm sunlit tip) and shrink with distance so far
// banks read as carpet. A small sky-floor term keeps shadowed blades from
// reading black. Placement rejects anything on the water.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RIVER, WORLD, meander, terrainHeight, terrainSlope, riverDist, fbm2 } from '../lib/noise.js';
import { makeCardMaterial, getFlowerTexture, cardDepthMaterial } from './scatter.js';

const W = RIVER.halfWidth;
const LOW = 0.28; // quality G keeps grass/reeds/undergrowth at ~28%

// 4-triangle blade (base + mid segment at half-bend) so silhouettes curve
// instead of reading as straight spikes; narrow 0.10w tip, baked base->tip
// colour gradient.
function bladeGeometry(height, width, bend) {
  const g = new THREE.BufferGeometry();
  const h = height, w = width;
  const tw = w * 0.10;
  const mw = w * 0.55;
  const mh = h * 0.5;
  const mz = bend * 0.25; // quadratic ease: mid segment leans less than linear
  const verts = new Float32Array([
    -w, 0, 0,
     w, 0, 0,
    -mw, mh, mz,
     mw, mh, mz * 0.92,
    -tw, h, bend,
     tw, h, bend * 0.92,
  ]);
  // muted base->tip gradient: clumps read grass-on-grass against the carpet
  // albedo instead of glowing shards
  const cols = new Float32Array([
    0.50, 0.56, 0.44,
    0.50, 0.56, 0.44,
    0.66, 0.72, 0.55,
    0.66, 0.72, 0.55,
    0.82, 0.88, 0.66,
    0.82, 0.88, 0.66,
  ]);
  g.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  g.setIndex([0, 1, 3, 0, 3, 2, 2, 3, 5, 2, 5, 4]);
  g.computeVertexNormals();
  return g;
}

function makeWindMaterial(key, sway, height, gustDir) {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true });
  mat.customProgramCacheKey = () => 'windc' + key;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    shader.uniforms.uSway = { value: sway };
    shader.uniforms.uCamPos = { value: new THREE.Vector3() };
    shader.uniforms.uGustDir = { value: new THREE.Vector2(gustDir[0], gustDir[1]) };
    // (95, 135): blades stay full size out to 95 m and shrink to zero by
    // 135 m, so the hills keep a carpet past 55 m; the shrink-to-zero LOD
    // caps the fragment cost of the wider band (fps guard)
    shader.uniforms.uLod = { value: new THREE.Vector2(95, 135) };
    shader.vertexShader = `
      uniform float uTime;
      uniform float uSway;
      uniform vec3 uCamPos;
      uniform vec2 uGustDir;
      uniform vec2 uLod;
    ` + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 iPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        float ph = dot(iPos.xz, uGustDir) * 0.9 - uTime * 2.4;
        float gust = 0.55 + 0.45 * sin(ph) + 0.25 * sin(ph * 2.33 + 1.7);
        float dCam = distance(iPos.xz, uCamPos.xz);
        float lod = 1.0 - smoothstep(uLod.x, uLod.y, dCam);
        float bendAmt = pow(max(transformed.y, 0.0) / ${height.toFixed(2)}, 2.0) * uSway * gust * lod;
        transformed.x += bendAmt;
        transformed.z += bendAmt * 0.55;
        transformed *= lod;
      #endif`);
    // sky floor: shadowed blades keep a hemi-like lift, never black
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      outgoingLight += diffuseColor.rgb * vec3(0.07, 0.09, 0.11);
      #include <opaque_fragment>`);
    mat.userData.shader = shader;
  };
  return mat;
}

function makeFlowerMaterial(key, sway) {
  const mat = new THREE.MeshLambertMaterial({
    color: 0xffffff, map: getFlowerTexture(), alphaTest: 0.35, side: THREE.DoubleSide,
  });
  mat.customProgramCacheKey = () => 'flower' + key;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    shader.uniforms.uSway = { value: sway };
    shader.vertexShader = `
      uniform float uTime;
      uniform float uSway;
    ` + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 iPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        float gust = 0.5 + 0.5 * sin(dot(iPos.xz, vec2(0.85, 0.6)) * 0.9 - uTime * 2.4);
        transformed.x += gust * uSway * 0.1;
      #endif`);
    mat.userData.shader = shader;
  };
  return mat;
}

function paintCattail() {
  const stem = new THREE.CylinderGeometry(0.014, 0.022, 1.15, 5);
  stem.translate(0, 0.575, 0);
  const head = new THREE.CapsuleGeometry(0.05, 0.22, 3, 6);
  head.translate(0, 1.24, 0);
  const g = mergeGeometries([stem, head]);
  const pos = g.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const green = new THREE.Color(0x4a6a2e);
  const brown = new THREE.Color(0x6a4526);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    c.lerpColors(green, brown, pos.getY(i) > 1.08 ? 1 : 0);
    cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
}

function driftwoodGeo() {
  const bark = new THREE.Color(0x5a4632);
  const moss = new THREE.Color(0x55683a);
  const parts = [];
  let placed = 0;
  for (let k = 0; k < 8 && placed < 8; k++) {
    const z = (Math.random() * 2 - 1) * (WORLD.half - 20);
    const x = meander(z) + (Math.random() < 0.5 ? -1 : 1) * (W + 0.3 + Math.random() * 3.7);
    const h = terrainHeight(x, z);
    if (h < -0.05 || h > 0.7) continue;
    placed++;
    const r = 0.13 + Math.random() * 0.09;
    const len = 2.2 + Math.random() * 1.6;
    const g = new THREE.CylinderGeometry(r, r * 1.15, len, 7);
    const pos = g.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const up = Math.max(0, pos.getX(i) / r);
      c.lerpColors(bark, moss, Math.pow(up, 1.6) * 0.85);
      cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    g.rotateZ(Math.PI / 2);
    g.rotateY(Math.random() * Math.PI * 2);
    g.translate(x, h + r * 0.7, z);
    parts.push(g);
  }
  return parts.length ? mergeGeometries(parts) : null;
}

export function createGrass(scene) {
  const group = new THREE.Group();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const eul = new THREE.Euler();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const col = new THREE.Color();
  const mats = [];

  // --- grass carpet: dense clumps on the visible bank band -------------------
  const NEAR_CLUMPS = 18000;
  const NEAR_MAX = NEAR_CLUMPS * 15; // headroom for 12-17 blades per clump
  const carpetMat = makeWindMaterial('carpet', 0.16, 0.5, [0.85, 0.6]);
  mats.push(carpetMat);
  const grassNear = new THREE.InstancedMesh(bladeGeometry(0.5, 0.095, 0.13), carpetMat, NEAR_MAX);
  grassNear.frustumCulled = false;
  grassNear.receiveShadow = true;

  let gi = 0, attempts = 0, clumps = 0;
  while (clumps < NEAR_CLUMPS && attempts < NEAR_CLUMPS * 8) {
    attempts++;
    const z = (Math.random() * 2 - 1) * (WORLD.half - 10);
    const off = W + 0.4 + Math.pow(Math.random(), 1.5) * 17.6;
    const cx = meander(z) + (Math.random() < 0.5 ? -1 : 1) * off;
    const d = riverDist(cx, z);
    if (d < W + 0.45) continue;
    const h = terrainHeight(cx, z);
    if (h < 0.12 || h > 9) continue;
    if (terrainSlope(cx, z) > 0.8) continue;
    clumps++;
    const nb = 12 + Math.floor(Math.random() * 6);
    const dry = fbm2(cx * 0.05 + 3, z * 0.05 + 8, 2);
    for (let b = 0; b < nb && gi < NEAR_MAX; b++) {
      const x = cx + (Math.random() - 0.5) * 0.6;
      const zz = z + (Math.random() - 0.5) * 0.6;
      const sc = 0.6 + Math.random() * 0.85;
      p.set(x, terrainHeight(x, zz) - 0.13, zz);
      eul.set((Math.random() - 0.5) * 0.25, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.25);
      q.setFromEuler(eul);
      s.set(sc, sc * (0.75 + Math.random() * 0.6), sc);
      m.compose(p, q, s);
      grassNear.setMatrixAt(gi, m);
      if (dry > 0.62) col.setHSL(0.14 + Math.random() * 0.04, 0.5 + Math.random() * 0.12, 0.42 + Math.random() * 0.12);
      else col.setHSL(0.26 + Math.random() * 0.06, 0.5 + Math.random() * 0.15, 0.34 + Math.random() * 0.16);
      grassNear.setColorAt(gi, col);
      gi++;
    }
  }
  grassNear.count = gi;
  const nearFull = gi;
  if (grassNear.instanceColor) grassNear.instanceColor.needsUpdate = true;
  group.add(grassNear);

  // --- sparse filler carpet wider into the hills -----------------------------
  const FILLER = 45000;
  const grassFill = new THREE.InstancedMesh(bladeGeometry(0.5, 0.095, 0.13), carpetMat, FILLER);
  grassFill.frustumCulled = false;
  grassFill.receiveShadow = true;
  gi = 0; attempts = 0;
  while (gi < FILLER && attempts < FILLER * 6) {
    attempts++;
    const z = (Math.random() * 2 - 1) * (WORLD.half - 10);
    const off = W + 8 + Math.pow(Math.random(), 1.35) * 110;
    const x = meander(z) + (Math.random() < 0.5 ? -1 : 1) * off;
    const d = riverDist(x, z);
    if (d < W + 1.5) continue;
    const h = terrainHeight(x, z);
    if (h < 0.12 || h > 13) continue;
    if (terrainSlope(x, z) > 0.85) continue;
    const sc = 0.6 + Math.random() * 0.8;
    p.set(x, h - 0.13, z);
    eul.set((Math.random() - 0.5) * 0.25, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.25);
    q.setFromEuler(eul);
    s.set(sc, sc * (0.75 + Math.random() * 0.6), sc);
    m.compose(p, q, s);
    grassFill.setMatrixAt(gi, m);
    const dry = fbm2(x * 0.05 + 3, z * 0.05 + 8, 2);
    if (dry > 0.62) col.setHSL(0.14 + Math.random() * 0.04, 0.5 + Math.random() * 0.12, 0.42 + Math.random() * 0.12);
    else col.setHSL(0.26 + Math.random() * 0.06, 0.5 + Math.random() * 0.15, 0.34 + Math.random() * 0.16);
    grassFill.setColorAt(gi, col);
    gi++;
  }
  grassFill.count = gi;
  const fillFull = gi;
  if (grassFill.instanceColor) grassFill.instanceColor.needsUpdate = true;
  group.add(grassFill);

  // --- reeds: waterline clumps (taller, thinner) -----------------------------
  const REED_CLUMPS = 280;
  const REED_MAX = REED_CLUMPS * 9;
  const reedMat = makeWindMaterial('reed', 0.24, 0.95, [0.85, 0.6]);
  mats.push(reedMat);
  const reeds = new THREE.InstancedMesh(bladeGeometry(0.95, 0.028, 0.2), reedMat, REED_MAX);
  reeds.frustumCulled = false;
  reeds.receiveShadow = true;
  let rii = 0;
  let rcl = 0;
  attempts = 0;
  while (rcl < REED_CLUMPS && attempts < REED_CLUMPS * 8) {
    attempts++;
    const z = (Math.random() * 2 - 1) * (WORLD.half - 10);
    const cz = meander(z) + (Math.random() < 0.5 ? -1 : 1) * (W - 1.6 + Math.random() * 6.5);
    if (terrainHeight(cz, z) < -0.12 || terrainHeight(cz, z) > 0.85) continue;
    rcl++;
    const nb = 6 + Math.floor(Math.random() * 4);
    for (let b = 0; b < nb && rii < REED_MAX; b++) {
      const x = cz + (Math.random() - 0.5) * 0.5;
      const zz = z + (Math.random() - 0.5) * 0.5;
      const h = terrainHeight(x, zz);
      if (h < -0.15 || h > 0.9) continue;
      const sc = 0.7 + Math.random() * 0.8;
      p.set(x, h - 0.06, zz);
      eul.set((Math.random() - 0.5) * 0.3, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.3);
      q.setFromEuler(eul);
      s.set(sc, sc, sc);
      m.compose(p, q, s);
      reeds.setMatrixAt(rii, m);
      col.setHSL(0.19 + Math.random() * 0.06, 0.42 + Math.random() * 0.18, 0.32 + Math.random() * 0.12);
      reeds.setColorAt(rii, col);
      rii++;
    }
  }
  reeds.count = rii;
  const reedFull = rii;
  if (reeds.instanceColor) reeds.instanceColor.needsUpdate = true;
  group.add(reeds);

  // --- cattails: stem + brown head, waterline clumps -------------------------
  const CAT_MAX = 460;
  const cattailMat = makeWindMaterial('cattail', 0.10, 1.3, [0.85, 0.6]);
  mats.push(cattailMat);
  const cattails = new THREE.InstancedMesh(paintCattail(), cattailMat, CAT_MAX);
  cattails.frustumCulled = false;
  cattails.receiveShadow = true;
  cattails.castShadow = true;
  let cti = 0;
  let ctcl = 0;
  attempts = 0;
  while (ctcl < 110 && attempts < 110 * 8) {
    attempts++;
    const z = (Math.random() * 2 - 1) * (WORLD.half - 12);
    const cx = meander(z) + (Math.random() < 0.5 ? -1 : 1) * (W - 1.0 + Math.random() * 3.6);
    const h = terrainHeight(cx, z);
    if (h < -0.1 || h > 0.5) continue;
    ctcl++;
    const nb = 3 + Math.floor(Math.random() * 4);
    for (let b = 0; b < nb && cti < CAT_MAX; b++) {
      const x = cx + (Math.random() - 0.5) * 0.6;
      const zz = z + (Math.random() - 0.5) * 0.6;
      const hh = terrainHeight(x, zz);
      if (hh < -0.15 || hh > 0.6) continue;
      const sc = 0.8 + Math.random() * 0.45;
      p.set(x, hh - 0.04, zz);
      eul.set((Math.random() - 0.5) * 0.12, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.12);
      q.setFromEuler(eul);
      s.set(sc, sc, sc);
      m.compose(p, q, s);
      cattails.setMatrixAt(cti, m);
      cti++;
    }
  }
  cattails.count = cti;
  const catFull = cti;
  group.add(cattails);

  // --- bush clusters: dark leaf cards at the bank foot -----------------------
  const BUSH_CL = 60, BUSH_MAX = BUSH_CL * 7;
  const bushMat = makeCardMaterial('shrub', 0.10);
  mats.push(bushMat);
  const bushes = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), bushMat, BUSH_MAX);
  bushes.frustumCulled = false;
  bushes.receiveShadow = true;
  bushes.castShadow = true;
  bushes.customDepthMaterial = cardDepthMaterial();
  let bui = 0;
  attempts = 0;
  while (bui < BUSH_MAX && attempts < BUSH_CL * 10) {
    attempts++;
    const z = (Math.random() * 2 - 1) * (WORLD.half - 12);
    const cx = meander(z) + (Math.random() < 0.5 ? -1 : 1) * (W + 1 + Math.random() * 9);
    const h = terrainHeight(cx, z);
    if (h < 0.3 || h > 2.2) continue;
    if (terrainSlope(cx, z) > 0.9) continue;
    const n = 6 + Math.floor(Math.random() * 2);
    for (let b = 0; b < n && bui < BUSH_MAX; b++) {
      const x = cx + (Math.random() - 0.5) * 1.4;
      const zz = z + (Math.random() - 0.5) * 1.4;
      const hh = terrainHeight(x, zz);
      p.set(x, hh + 0.3 + Math.random() * 0.4, zz);
      eul.set((Math.random() - 0.5) * 0.9, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.9);
      q.setFromEuler(eul);
      const cs = 0.7 + Math.random() * 0.6;
      s.set(cs, cs, cs);
      m.compose(p, q, s);
      bushes.setMatrixAt(bui, m);
      col.setHSL(0.27 + Math.random() * 0.04, 0.42, 0.16 + Math.random() * 0.08);
      bushes.setColorAt(bui, col);
      bui++;
    }
  }
  bushes.count = bui;
  const bushFull = bui;
  if (bushes.instanceColor) bushes.instanceColor.needsUpdate = true;
  group.add(bushes);

  // --- wildflower quads -------------------------------------------------------
  const FLOWERS = 200;
  const flowerMat = makeFlowerMaterial('wf', 0.18);
  mats.push(flowerMat);
  const flowers = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.24, 0.24), flowerMat, FLOWERS);
  flowers.frustumCulled = false;
  let fi = 0;
  attempts = 0;
  while (fi < FLOWERS && attempts < FLOWERS * 10) {
    attempts++;
    const z = (Math.random() * 2 - 1) * (WORLD.half - 12);
    const x = meander(z) + (Math.random() < 0.5 ? -1 : 1) * (W + 0.8 + Math.random() * 29);
    const h = terrainHeight(x, z);
    if (h < 0.35 || h > 6) continue;
    if (terrainSlope(x, z) > 0.8) continue;
    p.set(x, h + 0.16, z);
    eul.set((Math.random() - 0.5) * 0.4, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.4);
    q.setFromEuler(eul);
    const cs = 0.8 + Math.random() * 0.5;
    s.set(cs, cs, cs);
    m.compose(p, q, s);
    flowers.setMatrixAt(fi, m);
    if (Math.random() < 0.5) col.setHex(0xf2efe4); else col.setHex(0xd8b23c);
    flowers.setColorAt(fi, col);
    fi++;
  }
  flowers.count = fi;
  const flowerFull = fi;
  if (flowers.instanceColor) flowers.instanceColor.needsUpdate = true;
  group.add(flowers);

  // --- driftwood: mossy-topped logs near the water ---------------------------
  const logGeo = driftwoodGeo();
  if (logGeo) {
    const logMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const logs = new THREE.Mesh(logGeo, logMat);
    logs.castShadow = true;
    logs.receiveShadow = true;
    group.add(logs);
  }
  scene.add(group);

  const setCounts = (high) => {
    grassNear.count = high ? nearFull : Math.floor(nearFull * LOW);
    grassFill.count = high ? fillFull : Math.floor(fillFull * LOW);
    reeds.count = high ? reedFull : Math.floor(reedFull * LOW);
    cattails.count = high ? catFull : Math.floor(catFull * LOW);
    bushes.count = high ? bushFull : Math.floor(bushFull * LOW);
    flowers.count = high ? flowerFull : Math.floor(flowerFull * LOW);
  };

  return {
    group,
    update(t) {
      const cam = window.__post && window.__post.camera;
      for (const mat of mats) {
        const sh = mat.userData.shader;
        if (!sh) continue;
        sh.uniforms.uTime.value = t;
        if (sh.uniforms.uCamPos && cam) sh.uniforms.uCamPos.value.copy(cam.position);
      }
    },
    setQuality(high) { setCounts(high); },
  };
}