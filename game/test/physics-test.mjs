// Headless smoke test of the kayak physics (no rendering).
// Run with: node test/physics-test.mjs
import { createPhysics } from '../src/kayak/physics.js';
import { meander, riverDist, RIVER } from '../src/lib/noise.js';

const colliders = [];
function mkInput(codes) { return { keys: new Set(codes) }; }
const dt = 1 / 60;

function sim(physics, input, seconds) {
  const n = Math.round(seconds / dt);
  for (let i = 0; i < n; i++) physics.update(dt, input, i * dt);
}

let fails = 0;
function check(name, cond) {
  console.log((cond ? 'PASS' : 'FAIL') + ' ' + name);
  if (!cond) fails++;
}

// 1) forward paddling moves downstream and gains speed
{
  const p = createPhysics(colliders, { z: -60 });
  sim(p, mkInput(['KeyW']), 8);
  const s = p.state;
  check('forward: z increased', s.z > -60 + 4);
  check('forward: speed reasonable', s.speed > 0.8 && s.speed < 6);
  check('forward: strokes counted', s.strokeCount >= 4);
  check('forward: no NaN', Number.isFinite(s.x) && Number.isFinite(s.heading) && Number.isFinite(s.speed));
  check('forward: stayed in channel', riverDist(s.x, s.z) < RIVER.halfWidth + 1);
}

// 2) left stroke (A) turns the bow right => heading decreases (right = -X)
{
  const p = createPhysics(colliders, { z: -60 });
  const h0 = p.state.heading;
  sim(p, mkInput(['KeyA']), 2.5);
  check('left stroke turns right (heading decreases)', p.state.heading < h0 - 0.15);
}

// 3) right stroke turns left
{
  const p = createPhysics(colliders, { z: -60 });
  const h0 = p.state.heading;
  sim(p, mkInput(['KeyD']), 2.5);
  check('right stroke turns left (heading increases)', p.state.heading > h0 + 0.15);
}

// 4) sweep turns much sharper
{
  const p = createPhysics(colliders, { z: -60 });
  sim(p, mkInput(['KeyQ']), 2.5);
  check('sweep: sharp turn', p.state.heading < -0.6);
}

// 5) back paddle brakes / reverses
{
  const p = createPhysics(colliders, { z: -60 });
  sim(p, mkInput(['KeyW']), 4);
  const vFwd = p.state.vx * Math.sin(p.state.heading) + p.state.vz * Math.cos(p.state.heading);
  sim(p, mkInput(['KeyS']), 3);
  const vFwd2 = p.state.vx * Math.sin(p.state.heading) + p.state.vz * Math.cos(p.state.heading);
  check('back paddle reduces forward speed', vFwd2 < vFwd);
}

// 6) power strokes drain stamina, idle recovers
{
  const p = createPhysics(colliders, { z: -60 });
  sim(p, mkInput(['KeyW', 'ShiftLeft']), 6);
  const drained = p.state.stamina < 0.85;
  sim(p, mkInput([]), 6);
  check('power drains stamina', drained);
  check('idle recovers stamina', p.state.stamina > 0.3);
}

// 7) bank collision keeps the boat in the channel
{
  const p = createPhysics(colliders, { z: -60 });
  p.state.x = meander(-60) + RIVER.halfWidth - 1.2; // hugging the bank
  sim(p, mkInput(['KeyW']), 6);
  check('bank: stayed afloat', riverDist(p.state.x, p.state.z) <= RIVER.halfWidth + 0.2);
  check('bank: no NaN', Number.isFinite(p.state.x) && Number.isFinite(p.state.vz));
}

// 8) rock collision
{
  const p = createPhysics([{ x: meander(0), z: 0, r: 1.2 }], { z: -10 });
  p.state.x = meander(0); p.state.heading = 0;
  sim(p, mkInput(['KeyW']), 4);
  const d = Math.hypot(p.state.x - meander(0), p.state.z - 0);
  check('rock: pushed out', d > 1.0);
  check('rock: no NaN', Number.isFinite(p.state.x));
}

// 9) current drifts a drifting boat downstream
{
  const p = createPhysics(colliders, { z: -60 });
  sim(p, mkInput([]), 5);
  check('current pushes downstream', p.state.z > -60 + 2);
}

console.log(fails === 0 ? 'ALL PASS' : fails + ' FAILURES');
process.exit(fails === 0 ? 0 : 1);