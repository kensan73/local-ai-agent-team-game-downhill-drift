// Arcade drift model: heading and velocity are independent 2D vectors on the
// road plane. Steering rotates the heading; grip gradually rotates velocity
// toward the heading and falls off with speed and handbrake. The heading /
// velocity difference is the slip angle (the drift). Gravity pulls the car
// downhill along the road slope.

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { clamp, damp } from '../utils.js';

const G = 9.8;

// Arcade-feel tuning (r3): steering must apply near-instantly and the
// throttle should build quickly. Kept local so drift stability constants
// in CONFIG stay untouched; verified against the QA handbrake test.
const FEEL = {
  steerDamp: 31,   // steering response rate (r5: ~95% lock in 0.10 s — near-instant with a short ramp)
  engineMul: 1.25, // throttle builds faster at low/mid speed
  yawMul: 1.1,     // crisper turn-in
  hbKickMul: 1.5, // handbrake breaks traction harder (QA needs >= 20° slip)
};

export class CarPhysics {
  constructor(track, obstacles) {
    this.track = track;
    this.obstacles = obstacles;
    this.pos = new THREE.Vector3();
    this.heading = 0;
    this.vel = new THREE.Vector2(); // x,z plane
    this.steer = 0;
    this.s = 0;          // arc length along course
    this.d = 0;          // signed lateral offset (+ = right of travel)
    this.offroad = false;
    this.slip = 0;       // signed slip angle (rad)
    this.speed = 0;
    this.drifting = false;
    this.finished = false;
    this.prevS = 0;
    this.wheelSpin = 0;
    this._gripLag = 1;   // time since handbrake release (grip recovery lag)
    this.events = { hairpinBonus: 0, collision: 0 };
    this._hits = [];
    this.reset(0);
  }

  reset(s = 0) {
    const f = { pos: new THREE.Vector3(), tangent: new THREE.Vector3() };
    this.track.sample(s, f);
    this.pos.copy(f.pos);
    this.heading = Math.atan2(f.tangent.x, f.tangent.z);
    this.vel.set(0, 0);
    this.steer = 0;
    this._gripLag = 1; // no stale handbrake grip floor after a teleport/reset
    this.s = s;
    this.prevS = s;
    this.finished = false;
    this.slip = 0;
    this.speed = 0;
    this.events.hairpinBonus = 0;
    this.events.collision = 0;
  }

  step(dt, input) {
    const C = CONFIG.car;
    const track = this.track;
    this.events.hairpinBonus = 0;
    this.events.collision = 0;

    // --- steering (smoothed toward target) ---
    const steerTarget = clamp(input.steerTarget, -1, 1);
    this.steer = damp(this.steer, steerTarget, FEEL.steerDamp, dt);
    const steer = this.steer;
    const hb = input.handbrake;

    let speed = this.vel.length();
    this.speed = speed;

    // --- yaw: steering rotates the heading ---
    let yawRate = steer * C.yawGain * FEEL.yawMul * Math.min(1, speed / 5) / (1 + speed * C.yawSpeedFalloff);
    if (hb && speed > 7) yawRate += steer * C.handbrakeYawKick * FEEL.hbKickMul * Math.min(1, speed / 25);
    const fwd0x = Math.sin(this.heading), fwd0z = Math.cos(this.heading);
    const vf0 = this.vel.x * fwd0x + this.vel.y * fwd0z;
    if (vf0 < -0.5) yawRate *= -1;
    this.heading += yawRate * dt;

    // --- decompose velocity along the NEW heading ---
    const fwdX = Math.sin(this.heading), fwdZ = Math.cos(this.heading);
    const rgtX = -fwdZ, rgtZ = fwdX;
    let vf = this.vel.x * fwdX + this.vel.y * fwdZ;
    let vl = this.vel.x * rgtX + this.vel.y * rgtZ;

    // --- grip: lateral velocity decays toward zero ---
    const near = track.nearest(this.pos.x, this.pos.z);
    const half = CONFIG.road.halfWidth;
    this.offroad = Math.abs(near.d) > half + 0.5;
    let grip = C.gripBase * (1 - C.gripSpeedFalloff * speed);
    if (hb) grip *= C.handbrakeGripMul;
    if (this.offroad) grip *= C.offroadGripMul;
    // Handbrake drops the grip floor so it breaks traction at drift speeds
    // (the base floor of 0.6 otherwise dominates the handbrake multiplier).
    // After release the floor recovers with a short lag: tyres/weight transfer
    // do not regain grip instantly, and the drift stays readable for a beat.
    if (hb) this._gripLag = 0; else this._gripLag += dt;
    const floor = hb ? 0.35 : (this._gripLag < 0.5 ? 0.5 : 0.6);
    grip = Math.max(floor, grip);
    vl *= Math.exp(-grip * dt);

    // --- longitudinal forces ---
    let accel = 0;
    if (input.throttle) {
      accel += C.engineAccel * FEEL.engineMul * Math.max(0, 1 - Math.max(0, vf) / C.topSpeed);
    }
    if (input.brake) {
      if (vf > 0.4) accel -= C.brakeAccel;
      else accel -= C.engineAccel * 0.45; // reverse at rest
    }
    accel -= C.dragK * vf * Math.abs(vf);
    accel -= C.rollK * 0.12 * vf;
    if (hb) accel -= Math.sign(vf) * 3.2;
    if (this.offroad) accel -= C.offroadDrag * vf * Math.min(1, Math.abs(vf) / 8);
    vf += accel * dt;
    if (vf < -C.reverseMax) vf = -C.reverseMax;

    // --- gravity along the road slope ---
    const slope = track.slope[near.i];
    const tan = track.tangents[near.i];
    const gAlong = -G * slope * 0.9;

    this.vel.x = fwdX * vf + rgtX * vl + tan.x * gAlong * dt;
    this.vel.y = fwdZ * vf + rgtZ * vl + tan.z * gAlong * dt;

    // --- integrate position ---
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.y * dt;
    this.pos.y = track.terrainHeight(this.pos.x, this.pos.z) + 0.02;

    // --- track-relative state ---
    const near2 = track.nearest(this.pos.x, this.pos.z);
    this.s = near2.s;
    this.d = near2.d;
    const i = near2.i;

    // --- collisions: guardrail / hillside clamp ---
    const side = track.hillSide[i];
    const sd = this.d * side; // + hill, - cliff
    // Cliff-side limit coupled to road.js railOff = half + 1.15: clamp centre
    // at -(half + 0.15) so the body edge (half-width ~0.89) reaches
    // -(half + 1.04) and stops just short of the rail instead of through it.
    const railLimit = -(half + 0.15);
    const hillLimit = half + 4.2;
    if (sd < railLimit) this._clampLateral(i, sd, railLimit);
    else if (sd > hillLimit) this._clampLateral(i, sd, hillLimit);

    // --- trees and rocks ---
    const hits = this.obstacles.query(this.pos.x, this.pos.z, 3.5, this._hits);
    for (const h of hits) {
      const dx = this.pos.x - h.x, dz = this.pos.z - h.y;
      const dist = Math.hypot(dx, dz);
      const minDist = h.data.r + 0.95;
      if (dist < minDist && dist > 1e-4) {
        const push = minDist - dist;
        this.pos.x += (dx / dist) * push;
        this.pos.z += (dz / dist) * push;
        const nx = dx / dist, nz = dz / dist;
        const vn = this.vel.x * nx + this.vel.y * nz;
        if (vn < 0) {
          this.vel.x -= nx * vn * 1.4;
          this.vel.y -= nz * vn * 1.4;
        }
        this.vel.multiplyScalar(0.62);
        this.events.collision = 1;
      }
    }

    // --- slip / drift state ---
    const vf2 = this.vel.x * fwdX + this.vel.y * fwdZ;
    const vl2 = this.vel.x * rgtX + this.vel.y * rgtZ;
    this.slip = Math.atan2(vl2, Math.max(0.6, Math.abs(vf2)));
    this.drifting = Math.abs(this.slip) > C.slipScoreThreshold && this.speed > C.slipMinSpeed;
    this.wheelSpin += (vf2 / C.wheelRadius) * dt;

    // --- hairpin bonuses & finish ---
    for (const hp of track.hairpins) {
      if (this.prevS < hp.sApex && this.s >= hp.sApex) this.events.hairpinBonus++;
    }
    this.prevS = this.s;
    if (!this.finished && this.s > track.length - 27) this.finished = true;
  }

  // Clamp lateral offset back inside a limit (sd space), killing outward velocity.
  _clampLateral(i, sd, limit) {
    const r = this.track.rights[i];
    const side = this.track.hillSide[i];
    const corrSd = limit - sd;
    const dCorr = corrSd * side;
    this.pos.x += r.x * dCorr;
    this.pos.z += r.z * dCorr;
    const sgn = sd > limit ? 1 : -1;
    const nx = r.x * side * sgn, nz = r.z * side * sgn;
    const vn = this.vel.x * nx + this.vel.y * nz;
    if (vn > 0) {
      this.vel.x -= nx * vn * 1.3;
      this.vel.y -= nz * vn * 1.3;
      this.vel.multiplyScalar(0.88);
      this.events.collision = 1;
    }
  }
}