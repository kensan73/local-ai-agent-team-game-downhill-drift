// Kayak physics: stroke-driven thrust and yaw, anisotropic drag (tracks
// straight), river current (stronger mid-channel), bank/rock collisions and
// stamina. Owns the stroke phase machine that the paddler animation reads.
import {
  RIVER, meander, meanderPrime, currentAt, terrainHeight, clamp,
} from '../lib/noise.js';

const W = RIVER.halfWidth;
const HULL_R = 0.5;
const HULL_REACH = 1.5;   // sample the hull ~1.5 m ahead/behind centre (bow/stern)
const GROUND_EPS = -0.12; // ground above this at a hull point => beaching
const BEACH_LIMIT = W - 1.3; // centreline limit while grounded (bow stays in water)

export function createPhysics(colliders, spawn) {
  const state = {
    x: meander(spawn.z), z: spawn.z,
    heading: 0,
    vx: 0, vz: 0, omega: 0,
    stamina: 1,
    strokeCount: 0,
    speed: 0,
    bump: 0, // camera shake impulse, decays
    grounded: false, // true while a hull point is over/above the beach terrain
  };
  let scrapeCd = 0; // throttle for the scrape event

  const stroke = { active: false, side: 1, phase: 0, type: 'forward', power: false };
  let lastSide = 1;
  const cur = { x: 0, z: 1, speed: 0 };
  const fwd = { x: 0, z: 1 };
  const left = { x: 1, z: 0 };

  function startStroke(desired, power) {
    stroke.active = true;
    stroke.side = desired.side;
    stroke.type = desired.type;
    stroke.phase = 0;
    stroke.power = power;
    lastSide = desired.side;
  }

  function update(dt, input, time) {
    const keys = input.keys;
    const power = keys.has('ShiftLeft') || keys.has('ShiftRight');
    const canPower = power && state.stamina > 0.18;

    // --- choose desired stroke ------------------------------------------------
    let desired = null;
    if (keys.has('KeyQ')) desired = { side: +1, type: 'sweep' };
    else if (keys.has('KeyE')) desired = { side: -1, type: 'sweep' };
    else if (keys.has('KeyA')) desired = { side: +1, type: 'forward' };
    else if (keys.has('KeyD')) desired = { side: -1, type: 'forward' };
    else if (keys.has('KeyW')) desired = { side: -lastSide, type: 'forward' };
    else if (keys.has('KeyS')) desired = { side: -lastSide, type: 'back' };

    if (stroke.active) {
      const rate = (stroke.power ? 1.5 : 1.15);
      stroke.phase += dt * rate;
      if (stroke.phase >= 1) {
        stroke.active = false;
        stroke.phase = 0;
        state.strokeCount++;
      }
    }
    if (!stroke.active && desired) {
      startStroke(desired, canPower);
    }

    // --- forces ----------------------------------------------------------------
    const sh0 = Math.sin(state.heading), ch0 = Math.cos(state.heading);
    const fwdX = sh0, fwdZ = ch0;
    currentAt(state.x, state.z, cur);
    const relF0 = (state.vx - cur.x * cur.speed) * fwdX + (state.vz - cur.z * cur.speed) * fwdZ;

    let thrustA = 0, yawA = 0;
    if (stroke.active && stroke.phase < 0.5) {
      const profile = Math.sin(Math.PI * (stroke.phase / 0.5));
      const staminaFactor = state.stamina > 0.2 ? 1 : 0.55;
      const powerMul = stroke.power ? 1.5 : 1;
      let base = 3.4, yawK = 0.55;
      if (stroke.type === 'sweep') { base = 1.9; yawK = 2.6; }
      if (stroke.type === 'back') { base = relF0 > 0.25 ? -1.2 : -2.6; yawK = 0.4; }
      thrustA = base * profile * powerMul * staminaFactor;
      // heading+ tilts the bow toward +x = the boat's LEFT (right = -x here);
      // a left stroke (side +1) pushes the bow right => heading decreases.
      // A back stroke reverses that coupling.
      const yawSign = stroke.type === 'back' ? 1 : -1;
      yawA = yawSign * stroke.side * yawK * profile;
    }

    // stamina
    if (stroke.active) {
      const drain = stroke.power ? 0.10 : 0.02;
      state.stamina = clamp(state.stamina - drain * dt, 0, 1);
      if (stroke.power && stroke.phase < dt * 2) {
        state.stamina = clamp(state.stamina - 0.05, 0, 1); // cost of starting
      }
    } else {
      state.stamina = clamp(state.stamina + (desired ? 0.05 : 0.11) * dt, 0, 1);
    }

    // --- integrate ---------------------------------------------------------------
    const sh = Math.sin(state.heading), ch = Math.cos(state.heading);
    fwd.x = sh; fwd.z = ch;
    left.x = ch; left.z = -sh; // left = forward x up ... local +X in world

    currentAt(state.x, state.z, cur);
    const cx = cur.x * cur.speed, cz = cur.z * cur.speed;
    let rx = state.vx - cx, rz = state.vz - cz;
    const rf = rx * fwd.x + rz * fwd.z;
    const rl = rx * left.x + rz * left.z;

    // anisotropic drag: much stronger sideways so the boat tracks straight
    const aF = -(0.30 * rf + 0.10 * rf * Math.abs(rf));
    const aL = -(1.5 * rl + 0.9 * rl * Math.abs(rl));

    let ax = fwd.x * (aF + thrustA) + left.x * aL;
    let az = fwd.z * (aF + thrustA) + left.z * aL;

    state.vx += ax * dt;
    state.vz += az * dt;
    state.x += state.vx * dt;
    state.z += state.vz * dt;

    state.omega += yawA * dt;
    state.omega *= Math.exp(-1.7 * dt);
    state.heading += state.omega * dt;

    state.speed = Math.hypot(state.vx, state.vz);
    state.bump *= Math.exp(-4 * dt);

    // --- collisions ---------------------------------------------------------------
    // banks: push back toward the channel centreline
    const dx = state.x - meander(state.z);
    const d = Math.abs(dx);
    const limit = W - HULL_R;
    if (d > limit) {
      const m = meanderPrime(state.z);
      const nlen = Math.hypot(1, m);
      const nx = Math.sign(dx) / nlen;
      const nz = (-Math.sign(dx) * m) / nlen; // outward normal of |x - meander(z)|
      const over = d - limit;
      state.x -= nx * over * 0.7;
      state.z -= nz * over * 0.7;
      const vn = state.vx * nx + state.vz * nz;
      if (vn > 0) {
        state.vx -= nx * vn * 1.5;
        state.vz -= nz * vn * 1.5;
        state.vx *= 0.8; state.vz *= 0.8;
        if (vn > 0.7) state.bump = Math.min(1, state.bump + vn / 3);
      }
    }

    // rocks
    for (const c of colliders) {
      const rx2 = state.x - c.x, rz2 = state.z - c.z;
      const rr = c.r + HULL_R;
      const dist2 = rx2 * rx2 + rz2 * rz2;
      if (dist2 < rr * rr && dist2 > 1e-6) {
        const dist = Math.sqrt(dist2);
        const nx = rx2 / dist, nz = rz2 / dist;
        state.x = c.x + nx * rr;
        state.z = c.z + nz * rr;
        const vn = state.vx * nx + state.vz * nz;
        if (vn < 0) {
          state.vx -= nx * vn * 1.4;
          state.vz -= nz * vn * 1.4;
          state.vx *= 0.6; state.vz *= 0.6;
          if (-vn > 0.7) state.bump = Math.min(1, state.bump + (-vn) / 3);
        }
      }
    }

    // --- terrain / beach awareness ---------------------------------------------
    // The 2-D bank clamp only guards the CENTRE; a 1.6 m bow pointing outward
    // can still park on dry sand. Sample the ground under bow/mid/stern and,
    // if any point is at/above the waterline, treat it as a beach: keep the
    // velocity along the meander tangent, reflect the outward component x0.25,
    // pull the centre back inside BEACH_LIMIT, bleed speed, bump + scrape.
    scrapeCd = Math.max(0, scrapeCd - dt);
    const gSh = Math.sin(state.heading), gCh = Math.cos(state.heading);
    let grounded = false;
    for (let i = -1; i <= 1 && !grounded; i++) {
      if (terrainHeight(state.x + gSh * HULL_REACH * i, state.z + gCh * HULL_REACH * i) > GROUND_EPS) {
        grounded = true;
      }
    }
    state.grounded = grounded;
    if (grounded) {
      // meander tangent (direction of increasing z along the channel)
      const gm = meanderPrime(state.z);
      const gl = Math.hypot(1, gm);
      const tx = 1 / gl, tz = gm / gl;
      const vt = state.vx * tx + state.vz * tz; // keep the along-channel part
      // outward normal of |x - meander(z)| and its velocity component
      const sdx = Math.sign(state.x - meander(state.z)) || 1;
      const nx = sdx / gl, nz = (-sdx * gm) / gl;
      const vn = state.vx * nx + state.vz * nz;
      if (vn > 0) { // moving outward: reflect it, damped to x0.25
        state.vx -= nx * vn * 1.25;
        state.vz -= nz * vn * 1.25;
      }
      // sand drag: gentle speed loss while grounded
      const bf = Math.pow(0.97, dt * 60); // frame-rate independent sand drag
      state.vx *= bf; state.vz *= bf;
      // never rest on ground above water: pull the centre back inside the limit
      const gdx = state.x - meander(state.z);
      const gd = Math.abs(gdx);
      if (gd > BEACH_LIMIT) {
        const over = gd - BEACH_LIMIT;
        state.x -= (sdx / gl) * over;
        state.z -= ((-sdx * gm) / gl) * over;
      }
      if (scrapeCd <= 0) {
        scrapeCd = 0.35;
        state.bump = Math.min(1, state.bump + 0.2 + Math.min(Math.max(vn, 0), 2) * 0.12);
        if (api.onScrape) api.onScrape(sdx); // pan hint: which bank we touched
      }
    }

    // world bounds (soft)
    const B = 240;
    if (Math.abs(state.x) > B) { state.vx -= Math.sign(state.x) * (Math.abs(state.x) - B) * 4 * dt; }
    if (Math.abs(state.z) > B) { state.vz -= Math.sign(state.z) * (Math.abs(state.z) - B) * 4 * dt; }
  }

  const api = { state, stroke, update, onScrape: null };

  api.reset = () => {
    state.x = meander(spawn.z);
    state.z = spawn.z;
    state.heading = 0;
    state.vx = 0; state.vz = 0; state.omega = 0;
    state.stamina = 1;
    state.strokeCount = 0;
    state.speed = 0;
    state.bump = 0;
    state.grounded = false;
    stroke.active = false;
    stroke.phase = 0;
    stroke.type = 'forward';
    stroke.power = false;
    scrapeCd = 0;
    lastSide = 1;
  };
  return api;
}