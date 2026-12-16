// Slalom race course: 7 hanging poles + a finish line, race timing, gate
// pass/miss detection and a debug teleport hook. Self-contained: the caller
// adds `group` to the scene, calls update(dt, kayakState) every frame and may
// set `onEvent(type, data)` plus setKayakProvider(fn) for the debug teleport.
//
// Wire-up (lead):
//   const race = createRace(scene, SPAWN);
//   scene.add(race.group);
//   race.setKayakProvider((x, z, h) => { physics.state.x = x; physics.state.z = z; physics.state.heading = h; });
//   race.onEvent = (type, data) => { ... };   // 'gate' | 'miss' | 'finish'
//   // in the frame loop: race.update(dt, physics.state);
//   // R key: race.reset();
// HUD reads: race.gatesPassed, race.gatesMissed, race.raceTime, race.penalties,
//            race.total, race.finished, race.bestTime, race.gates ([{x,z,halfGap}]).
import * as THREE from 'three';
import { RIVER, meander } from '../lib/noise.js';

const W = RIVER.halfWidth;

export const COURSE = {
  count: 7,
  startAhead: 30,     // first gate at spawn.z + 30
  spacing: 35,        // ~35 m of z between gates ("along the meander")
  lateral: 0.45,      // gate centre offset = ±W * lateral, alternating
  poleGap: 3.0,       // clear gap between the two poles
  finishAhead: 25,    // finish line this far past the last gate
};

const HALF_GAP = COURSE.poleGap / 2;
const POLE_R = 0.045;
const POLE_H = 2.2;
const WIRE_Y = 2.1;
const MISS_PENALTY = 5;      // seconds added per missed gate
const BEST_KEY = 'kayak-best';

// --- chime (ANIM-C owns src/audio.js; never let a missing export throw) ------
let chimeFn = null;
import('../audio.js')
  .then((m) => { if (m && typeof m.chime === 'function') chimeFn = m.chime; })
  .catch(() => { /* audio.js not (yet) present — stay silent */ });

function chime(kind) {
  try { if (chimeFn) chimeFn(kind); } catch { /* never throw from the race */ }
}

// --- pure crossing test (exported so a node probe can exercise it) ----------
// Returns 'pass' | 'miss' | null for a segment (prevX,prevZ)->(posX,posZ)
// relative to one gate. Only a forward crossing of the gate's z-plane counts.
export function crossingOutcome(prevX, prevZ, posX, posZ, gate) {
  if (!(prevZ < gate.z && posZ >= gate.z)) return null;
  const span = posZ - prevZ;
  const t = span > 1e-9 ? (gate.z - prevZ) / span : 1;
  const xAt = prevX + (posX - prevX) * t;
  return Math.abs(xAt - gate.x) <= gate.halfGap ? 'pass' : 'miss';
}

// --- canvas textures ---------------------------------------------------------
function stripeTexture(color) {
  const c = document.createElement('canvas');
  c.width = 16; c.height = 64;
  const g = c.getContext('2d');
  for (let i = 0; i < 4; i++) {           // four bands: white / colour alternating
    g.fillStyle = (i % 2 === 0) ? '#f2efe6' : color;
    g.fillRect(0, i * 16, 16, 16);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function finishTexture() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = '#f2efe6';
  g.fillRect(0, 0, 1024, 96);
  const s = 24;                            // checkered edge, top + bottom rows
  g.fillStyle = '#1c2126';
  for (let i = 0; i < 1024 / s; i++) {
    if (i % 2 === 0) g.fillRect(i * s, 0, s, s);
    else g.fillRect(i * s, 96 - s, s, s);
  }
  g.fillStyle = '#c8352b';
  g.font = 'bold 56px "Segoe UI", system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('F I N I S H', 512, 48);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// --- factory ------------------------------------------------------------------
export function createRace(scene, spawn) {
  const group = new THREE.Group();
  group.name = 'race';

  // gate data: ordered by z, alternating lateral offset around the meander
  const baseZ = (spawn && typeof spawn.z === 'number') ? spawn.z : 0;
  const gates = [];
  for (let i = 0; i < COURSE.count; i++) {
    const z = baseZ + COURSE.startAhead + i * COURSE.spacing;
    const side = (i % 2 === 0) ? 1 : -1;   // +x is the boat's LEFT (see physics.js)
    gates.push({ x: meander(z) + side * W * COURSE.lateral, z, halfGap: HALF_GAP });
  }
  const finishZ = gates[gates.length - 1].z + COURSE.finishAhead;

  // poles: two instanced meshes (red-striped left/+x poles, green-striped right)
  const poleGeo = new THREE.CylinderGeometry(POLE_R, POLE_R, POLE_H, 8);
  const redMat = new THREE.MeshStandardMaterial({ map: stripeTexture('#c8352b'), roughness: 0.55 });
  const greenMat = new THREE.MeshStandardMaterial({ map: stripeTexture('#2f8f4e'), roughness: 0.55 });
  const redPoles = new THREE.InstancedMesh(poleGeo, redMat, gates.length);
  const greenPoles = new THREE.InstancedMesh(poleGeo, greenMat, gates.length);
  const m4 = new THREE.Matrix4();
  const poleY = POLE_H / 2 - 0.1;          // spans y -0.1 .. 2.1, hanging over the water
  for (let i = 0; i < gates.length; i++) {
    const g = gates[i];
    m4.makeTranslation(g.x + HALF_GAP, poleY, g.z);   // left pole (+x)
    redPoles.setMatrixAt(i, m4);
    m4.makeTranslation(g.x - HALF_GAP, poleY, g.z);   // right pole (-x)
    greenPoles.setMatrixAt(i, m4);
  }
  redPoles.instanceMatrix.needsUpdate = true;
  greenPoles.instanceMatrix.needsUpdate = true;
  redPoles.castShadow = greenPoles.castShadow = true;
  redPoles.frustumCulled = greenPoles.frustumCulled = false;

  // thin dark wire across each gate's pole tops
  const wirePos = new Float32Array(gates.length * 6);
  for (let i = 0; i < gates.length; i++) {
    const g = gates[i];
    wirePos[i * 6 + 0] = g.x + HALF_GAP; wirePos[i * 6 + 1] = WIRE_Y; wirePos[i * 6 + 2] = g.z;
    wirePos[i * 6 + 3] = g.x - HALF_GAP; wirePos[i * 6 + 4] = WIRE_Y; wirePos[i * 6 + 5] = g.z;
  }
  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute('position', new THREE.BufferAttribute(wirePos, 3));
  const wire = new THREE.LineSegments(wireGeo, new THREE.LineBasicMaterial({ color: 0x262b31 }));
  wire.frustumCulled = false;

  // finish line: two ~3 m posts + a 0.8 m banner box reading FINISH
  const fx = meander(finishZ);
  const postSpan = 8.25;                   // inside the channel (W = 11)
  const postGeo = new THREE.CylinderGeometry(0.06, 0.06, 3, 8);
  const postMat = new THREE.MeshStandardMaterial({ color: 0xf2efe6, roughness: 0.5 });
  const postL = new THREE.Mesh(postGeo, postMat);
  const postR = new THREE.Mesh(postGeo, postMat);
  postL.position.set(fx + postSpan, 1.5, finishZ);
  postR.position.set(fx - postSpan, 1.5, finishZ);
  postL.castShadow = postR.castShadow = true;
  const banFace = new THREE.MeshStandardMaterial({ map: finishTexture(), roughness: 0.8 });
  const banSide = new THREE.MeshStandardMaterial({ color: 0xf2efe6, roughness: 0.8 });
  const banner = new THREE.Mesh(
    new THREE.BoxGeometry(postSpan * 2 + 0.3, 0.8, 0.14),
    [banSide, banSide, banSide, banSide, banFace, banFace], // +z / -z faces carry the text
  );
  banner.position.set(fx, 2.6, finishZ);   // 2.2 .. 3.0, flush with the post tops
  banner.castShadow = true;

  group.add(redPoles, greenPoles, wire, postL, postR, banner);

  // --- race state ----------------------------------------------------------------
  let raceTime = 0;
  let penalties = 0;
  let gatesPassed = 0;
  let gatesMissed = 0;
  let finished = false;
  let nextGate = 0;
  let hasPrev = false;
  let prevX = 0, prevZ = 0;
  let lastX = meander(baseZ), lastZ = baseZ;   // last observed kayak position
  let bestTime = loadBest();
  let provider = null;
  let onEvent = null;

  function emit(type, data) {
    try { if (typeof onEvent === 'function') onEvent(type, data); } catch { /* listener's problem */ }
  }

  function finishRace() {
    if (finished) return;
    finished = true;
    const total = raceTime + penalties;
    let isBest = false;
    if (bestTime === null || total < bestTime) { bestTime = total; isBest = true; saveBest(total); }
    emit('finish', { total, raceTime, penalties, isBest });
    chime('finish');
  }

  function update(dt, kayakState) {
    try {
      if (typeof dt !== 'number' || !isFinite(dt)) dt = 0;
      if (dt < 0) dt = 0; else if (dt > 0.25) dt = 0.25;
      const ks = kayakState || {};
      const pos = ks.position;
      const px = pos ? pos.x : ks.x;
      const pz = pos ? pos.z : ks.z;
      if (typeof px !== 'number' || typeof pz !== 'number' || !isFinite(px) || !isFinite(pz)) return;
      if (!hasPrev) { prevX = px; prevZ = pz; hasPrev = true; }
      lastX = px; lastZ = pz;

      if (!finished) raceTime += dt;

      // silently skip gates the kayak is already past (teleport / reset mid-course)
      while (nextGate < gates.length && prevZ >= gates[nextGate].z && pz >= gates[nextGate].z) nextGate++;

      // forward crossing of the next gate's z-plane?
      if (nextGate < gates.length) {
        const g = gates[nextGate];
        const outcome = crossingOutcome(prevX, prevZ, px, pz, g);
        if (outcome === 'pass') {
          gatesPassed++;
          emit('gate', { index: nextGate, x: g.x, z: g.z });
          chime('gate');
        } else if (outcome === 'miss') {
          gatesMissed++;
          penalties += MISS_PENALTY;
          emit('miss', { index: nextGate, x: g.x, z: g.z, penalty: MISS_PENALTY });
        }
        if (outcome) nextGate++;
      }

      // finish line: forward crossing, or already sitting past it (teleport)
      if (!finished && (pz >= finishZ)) finishRace();

      prevX = px; prevZ = pz;
    } catch { /* the race must never throw into the frame loop */ }
  }

  function reset(pos) {
    raceTime = 0; penalties = 0; gatesPassed = 0; gatesMissed = 0;
    finished = false; hasPrev = true;
    prevX = (pos && typeof pos.x === 'number') ? pos.x : lastX;
    prevZ = (pos && typeof pos.z === 'number') ? pos.z : lastZ;
    nextGate = 0;
    while (nextGate < gates.length && gates[nextGate].z <= prevZ) nextGate++;
  }

  function teleport(x, z, heading) {
    if (typeof x !== 'number' || typeof z !== 'number') return;
    try { if (provider) provider(x, z, heading || 0); } catch { /* provider's problem */ }
    prevX = x; prevZ = z; hasPrev = true;
    lastX = x; lastZ = z;
    nextGate = 0;
    while (nextGate < gates.length && gates[nextGate].z <= z) nextGate++;
  }

  function loadBest() {
    try {
      const v = parseFloat(localStorage.getItem(BEST_KEY));
      return isFinite(v) && v > 0 ? v : null;
    } catch { return null; }
  }
  function saveBest(v) {
    try { localStorage.setItem(BEST_KEY, String(v)); } catch { /* private mode etc. */ }
  }

  if (typeof window !== 'undefined') {
    window.__raceDebug = { teleport, get gates() { return gates; }, get finishZ() { return finishZ; } };
  }

  return {
    group,
    update,
    reset,
    teleport,
    setKayakProvider(fn) { provider = (typeof fn === 'function') ? fn : null; },
    gates,                    // [{x, z, halfGap}] ordered by z, for the QA harness
    finishZ,
    get onEvent() { return onEvent; },
    set onEvent(fn) { onEvent = (typeof fn === 'function') ? fn : null; },
    get gatesPassed() { return gatesPassed; },
    get gatesMissed() { return gatesMissed; },
    get raceTime() { return raceTime; },
    get penalties() { return penalties; },
    get total() { return raceTime + penalties; },
    get finished() { return finished; },
    get bestTime() { return bestTime; },
  };
}