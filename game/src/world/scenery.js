// Scenery: instanced pines / shrubs / rocks scattered on the hillside (kept
// clear of the road), distant ridgeline silhouettes and a valley floor plane.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, smoothstep, fbm2, SpatialHash } from '../utils.js';
import { CONFIG } from '../config.js';

function pineGeometry() {
  const parts = [];
  // Slightly fatter, taller trunk so it reads at distance under the foliage.
  const trunk = new THREE.CylinderGeometry(0.17, 0.26, 2.0, 5);
  trunk.translate(0, 1.0, 0);
  const cTrunk = new Float32Array(trunk.attributes.position.count * 3);
  for (let i = 0; i < cTrunk.length; i += 3) { cTrunk[i] = 0.32; cTrunk[i + 1] = 0.24; cTrunk[i + 2] = 0.16; }
  trunk.setAttribute('color', new THREE.BufferAttribute(cTrunk, 3));
  parts.push(trunk);

  const tiers = [
    [1.7, 2.6, 1.25],
    [1.3, 2.2, 2.6],
    [0.9, 1.9, 3.9],
  ];
  for (const [r, h, y] of tiers) {
    const cone = new THREE.ConeGeometry(r, h, 7);
    cone.translate(0, y + h / 2, 0);
    const c = new Float32Array(cone.attributes.position.count * 3);
    for (let i = 0; i < c.length; i += 3) { c[i] = 0.09; c[i + 1] = 0.20; c[i + 2] = 0.09; }
    cone.setAttribute('color', new THREE.BufferAttribute(c, 3));
    parts.push(cone);
  }
  return mergeGeometries(parts, false);
}

// Second species: squat broadleaf sapling (short trunk + two rounded canopy
// lobes) so the valley is not a monoculture of pine cones.
function shrubGeometry() {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.10, 0.16, 1.3, 5);
  trunk.translate(0, 0.65, 0);
  const cT = new Float32Array(trunk.attributes.position.count * 3);
  for (let i = 0; i < cT.length; i += 3) { cT[i] = 0.30; cT[i + 1] = 0.22; cT[i + 2] = 0.15; }
  trunk.setAttribute('color', new THREE.BufferAttribute(cT, 3));
  parts.push(trunk);

  const lobes = [
    [1.05, 0, 1.9, 0],
    [0.72, 0.45, 2.5, 0.18],
  ];
  for (const [r, ox, oy, oz] of lobes) {
    const g = new THREE.IcosahedronGeometry(r, 0);
    g.scale(1, 0.8, 1);
    g.translate(ox, oy, oz);
    const c = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < c.length; i += 3) { c[i] = 0.26; c[i + 1] = 0.32; c[i + 2] = 0.15; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    parts.push(g);
  }
  // mergeGeometries needs uniform indexness; the trunk is indexed, the
  // icosahedron lobes are not.
  return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)), false);
}

function rockGeometry() {
  const g = new THREE.DodecahedronGeometry(0.8, 0);
  g.scale(1, 0.75, 1.15);
  g.translate(0, 0.4, 0);
  return g;
}

function scatter(track, count, geo, mat, opts, rng, obstacleEntries, kind) {
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const col = new THREE.Color();

  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  for (const p of track.points) {
    if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z; if (p.z > maxZ) maxZ = p.z;
  }
  minX -= 380; maxX += 380; minZ -= 380; maxZ += 380;

  let placed = 0, attempts = 0;
  const maxAttempts = count * 14;
  while (placed < count && attempts < maxAttempts) {
    attempts++;
    const x = minX + rng() * (maxX - minX);
    const z = minZ + rng() * (maxZ - minZ);
    const near = track.nearest(x, z);
    const ad = Math.abs(near.d);
    const sd = near.d * track.hillSide[near.i];
    if (ad < opts.minRoadDist) continue;

    const y = track.terrainHeight(x, z);
    if (opts.cliffOnly && sd > 0) continue;
    // Cliff side: only allow trees close to the road edge (slope gate below).
    if (sd < 0 && ad > 45) continue;

    const slope = Math.abs(track.terrainHeight(x + 3, z) - track.terrainHeight(x - 3, z)) / 6;
    if (slope > opts.maxSlope) continue;

    const cluster = fbm2(x * 0.008 + 13, z * 0.008 - 7, 3);
    if (cluster < opts.clusterMin && rng() > 0.12) continue;

    const s = opts.scaleMin + rng() * (opts.scaleMax - opts.scaleMin);
    const tilt = opts.tilt || 0;
    e.set((rng() - 0.5) * tilt, rng() * Math.PI * 2, (rng() - 0.5) * tilt);
    q.setFromEuler(e);
    pos.set(x, y - 0.15 * s, z);
    // Per-instance non-uniform scale (aspect) breaks silhouette repetition.
    const asp = opts.aspect || 0;
    scl.set(
      s * (1 + (rng() - 0.5) * asp),
      s * (0.85 + rng() * 0.3),
      s * (1 + (rng() - 0.5) * asp)
    );
    m4.compose(pos, q, scl);
    mesh.setMatrixAt(placed, m4);
    // setHSL works in the linear working space by default, which blows bright
    // light values out to paper-white; interpret the HSL triplet as sRGB.
    // A small share of instances get an olive/autumn hue so the valley is not
    // one spray-painted green (r5 art direction).
    const autumn = opts.autumnChance && rng() < opts.autumnChance;
    col.setHSL(
      autumn ? 0.13 + rng() * 0.03 : opts.hue + (rng() - 0.5) * opts.hueVar,
      (autumn ? 0.34 : opts.sat) + (rng() - 0.5) * 0.12,
      opts.light + (rng() - 0.5) * opts.lightVar,
      THREE.SRGBColorSpace
    );
    mesh.setColorAt(placed, col);
    if (opts.collision && obstacleEntries) {
      // Keep entries in instance order so applyQuality can cull the hash
      // to exactly the visible instances (instance i <-> entry i).
      obstacleEntries.push({ kind, index: placed, x, z, r: opts.collision * s });
    }
    placed++;
  }
  mesh.count = placed;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.highCount = placed;
  return mesh;
}

export function buildScenery(track, quality) {
  const group = new THREE.Group();
  group.name = 'scenery';
  const rng = mulberry32(1337);
  const obstacles = new SpatialHash(15);
  const obstacleEntries = []; // { kind, index, x, z, r } in instance order

  // Aerial perspective matched to the terrain dissolve (terrain.js): FogExp2
  // is negligible below ~300 m while the terrain fades from 80 m, so
  // mid-distance foliage used to stay saturated over hazy ground. Mix the
  // composited colour to the sky-horizon haze (linear, pre-tonemap = same
  // ACES path as the terrain/haze band; values match sky.js HAZE).
  const hazeCol = new THREE.Color().setRGB(1.30, 1.32, 1.36);
  function applyAerialHaze(mat, key) {
    const prev = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader) => {
      if (prev) prev(shader);
      shader.uniforms.uFogT = { value: hazeCol };
      shader.vertexShader = 'varying float vTreeFar;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 wPosH = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
        vTreeFar = smoothstep(80.0, 320.0, distance(wPosH.xyz, cameraPosition));`
      );
      shader.fragmentShader = 'uniform vec3 uFogT;\nvarying float vTreeFar;\n' +
        shader.fragmentShader.replace(
          '#include <tonemapping_fragment>',
          `gl_FragColor.rgb = mix(gl_FragColor.rgb, uFogT, vTreeFar);
          #include <tonemapping_fragment>`
        );
    };
    mat.customProgramCacheKey = () => key;
  }

  const pineMat = new THREE.MeshStandardMaterial({
    vertexColors: true, flatShading: true, roughness: 0.9, metalness: 0,
  });
  // Wind sway: per-tree phase from the instance translation, stronger toward
  // the treetop. uTime is advanced from the main loop.
  const pineSway = { value: 0 };
  pineMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = pineSway;
    shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      transformed.x += sin(uTime * 1.6 + instanceMatrix[3].x * 0.35 + instanceMatrix[3].z * 0.27)
        * 0.06 * pow(position.y, 1.5) / 8.0;`
    );
  };
  pineMat.customProgramCacheKey = () => 'pine';

  const shrubMat = new THREE.MeshStandardMaterial({
    vertexColors: true, flatShading: true, roughness: 0.95,
  });
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, flatShading: true, roughness: 0.95,
  });
  applyAerialHaze(pineMat, 'pine');
  applyAerialHaze(shrubMat, 'shrub');
  applyAerialHaze(rockMat, 'rock');

  const trees = scatter(track, quality.trees, pineGeometry(), pineMat, {
    minRoadDist: 9.5, maxSlope: 1.1, clusterMin: 0.33,
    scaleMin: 0.7, scaleMax: 1.45, hue: 0.30, hueVar: 0.20, sat: 0.28, light: 0.72, lightVar: 0.22,
    autumnChance: 0.15,
    tilt: 0.14, aspect: 0.28,
    collision: 0.75,
  }, rng, obstacleEntries, 'trees');

  const shrubs = scatter(track, quality.shrubs, shrubGeometry(), shrubMat, {
    minRoadDist: 6.5, maxSlope: 1.5, clusterMin: 0.36,
    scaleMin: 0.5, scaleMax: 1.8, hue: 0.24, hueVar: 0.22, sat: 0.25, light: 0.7, lightVar: 0.22,
    autumnChance: 0.12,
    tilt: 0.16, aspect: 0.35,
  }, rng, null, null);

  const rocks = scatter(track, quality.rocks, rockGeometry(), rockMat, {
    minRoadDist: 6.0, maxSlope: 2.5, clusterMin: 0.0,
    scaleMin: 0.4, scaleMax: 2.4, hue: 0.07, hueVar: 0.05, sat: 0.06, light: 0.55, lightVar: 0.20,
    tilt: 0.5, aspect: 0.7,
    collision: 0.85,
  }, rng, obstacleEntries, 'rocks');

  group.add(trees, shrubs, rocks);

  // Rebuild the obstacle hash from only the instances that are currently
  // visible, so culling for the low-quality preset also culls collisions.
  function setObstacles() {
    obstacles.map.clear();
    for (const e of obstacleEntries) {
      const active = e.kind === 'trees' ? trees.count : rocks.count;
      if (e.index < active) obstacles.insert(e.x, e.z, { r: e.r });
    }
  }
  setObstacles();

  // ---- Distant ridgelines ----------------------------------------------
  let cx = 0, cz = 0;
  for (const p of track.points) { cx += p.x; cz += p.z; }
  cx /= track.points.length; cz /= track.points.length;

  const bands = [
    { radius: 1900, amp: 300, base: 40, color: 0x5d6a72, haze: 0.5 },
    { radius: 2800, amp: 460, base: 90, color: 0x7d8a9c, haze: 0.68 },
    { radius: 3800, amp: 640, base: 150, color: 0x9fabbd, snow: true, haze: 0.8 },
  ];
  const ridgeGroup = new THREE.Group();
  ridgeGroup.name = 'ridges';
  const SEG = 240;
  const sunAz = THREE.MathUtils.degToRad(CONFIG.sky.azimuth);
  const sunX = Math.sin(sunAz), sunZ = Math.cos(sunAz);
  const warmCol = new THREE.Color(0xffc98f);
  const horizonCol = new THREE.Color(0xb9c0c6);
  const snowCol = new THREE.Color(0xe8ecef);
  const tmpCol = new THREE.Color();
  for (const b of bands) {
    const bandCol = new THREE.Color(b.color);
    const posArr = new Float32Array((SEG + 1) * 2 * 3);
    const colArr = new Float32Array((SEG + 1) * 2 * 3);
    const idx = new Uint32Array(SEG * 6);
    for (let i = 0; i <= SEG; i++) {
      const th = (i / SEG) * Math.PI * 2;
      const x = cx + Math.cos(th) * b.radius;
      const z = cz + Math.sin(th) * b.radius;
      const peak = b.base + fbm2(Math.cos(th) * 3.1 + b.radius, Math.sin(th) * 3.1 - b.radius, 4) * b.amp
                 + fbm2(Math.cos(th) * 9.7, Math.sin(th) * 9.7 + 40, 3) * b.amp * 0.3;
      const v = i * 2;
      posArr[v * 3] = x; posArr[v * 3 + 1] = -60; posArr[v * 3 + 2] = z;
      posArr[(v + 1) * 3] = x; posArr[(v + 1) * 3 + 1] = peak; posArr[(v + 1) * 3 + 2] = z;

      // Atmospheric mix: band colour at the base dissolving into horizon haze
      // towards the peaks, +/-5% per-vertex variation, warm cast on the side
      // facing the sun.
      const facing = Math.max(0, Math.cos(th) * sunX + Math.sin(th) * sunZ);
      const tTop = smoothstep(b.base, peak * 0.9, peak);
      // Aerial perspective: every band sits partly in horizon haze even at
      // its base, so distant ridges read lighter the further they are.
      tmpCol.copy(bandCol).lerp(horizonCol, b.haze);
      tmpCol.lerp(warmCol, facing * 0.12);
      tmpCol.multiplyScalar(0.97 + 0.05 * fbm2(i * 0.37, b.radius, 2));
      colArr[v * 3] = tmpCol.r; colArr[v * 3 + 1] = tmpCol.g; colArr[v * 3 + 2] = tmpCol.b;
      tmpCol.copy(bandCol).lerp(horizonCol, b.haze + (1 - b.haze) * tTop);
      tmpCol.lerp(warmCol, facing * 0.12);
      // Snow caps on the far band's highest peaks.
      if (b.snow) {
        tmpCol.lerp(snowCol, smoothstep(b.base + b.amp * 0.55, b.base + b.amp * 0.8, peak));
      }
      tmpCol.multiplyScalar(0.97 + 0.05 * fbm2(i * 0.37 + 50, b.radius - 40, 2));
      colArr[(v + 1) * 3] = tmpCol.r; colArr[(v + 1) * 3 + 1] = tmpCol.g; colArr[(v + 1) * 3 + 2] = tmpCol.b;

      if (i < SEG) {
        const o = i * 6;
        idx[o] = v; idx[o + 1] = v + 1; idx[o + 2] = v + 2;
        idx[o + 3] = v + 1; idx[o + 4] = v + 3; idx[o + 5] = v + 2;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    g.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    const m = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, fog: true, side: THREE.DoubleSide });
    ridgeGroup.add(new THREE.Mesh(g, m));
  }
  group.add(ridgeGroup);

  // ---- Valley floor -----------------------------------------------------
  // Segmented plane with radial vertex colours: the flat unlit olive plane
  // read as a hard dark band on the horizon, so haze it toward the fog colour
  // with distance (baked aerial perspective, no shader cost).
  const floorGeo = new THREE.PlaneGeometry(40000, 40000, 96, 96);
  {
    const fp = floorGeo.attributes.position;
    const fc = new Float32Array(fp.count * 3);
    const cFloor = new THREE.Color(0x59604e);
    const cHaze = new THREE.Color().setRGB(1.30, 1.32, 1.36); // sky-horizon tone
    const tc = new THREE.Color();
    for (let i = 0; i < fp.count; i++) {
      // Plane local x/y map to world x/z after the -90deg X rotation; local z
      // becomes world Y, so setZ carves large-scale valley relief (wavelengths
      // >> 417 m quad size) so the floor is not a flat unlit sheet.
      const lx = fp.getX(i), ly = fp.getY(i);
      const h = Math.sin(lx * 0.00042) * Math.cos(ly * 0.00037) * 9
              + Math.sin(lx * 0.00013 + ly * 0.00021) * 6;
      fp.setZ(i, h);
      const r = Math.hypot(lx, ly);
      tc.copy(cFloor).lerp(cHaze, smoothstep(150, 900, r));
      tc.multiplyScalar(1.0 + h * 0.004);
      fc[i * 3] = tc.r; fc[i * 3 + 1] = tc.g; fc[i * 3 + 2] = tc.b;
    }
    floorGeo.setAttribute('color', new THREE.BufferAttribute(fc, 3));
  }
  const floor = new THREE.Mesh(
    floorGeo,
    new THREE.MeshBasicMaterial({ vertexColors: true })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(cx, -22, cz);
  group.add(floor);

  return { group, trees, shrubs, rocks, obstacles, setObstacles, pineSway };
}