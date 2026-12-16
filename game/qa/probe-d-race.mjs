// Probe: exercises the pure crossing logic of src/game/race.js in node.
// (createRace itself needs DOM + a scene, so only the pure helper is tested.)
import { crossingOutcome } from '../src/game/race.js';
import { RIVER, meander } from '../src/lib/noise.js';

let fails = 0;
const eq = (name, got, want) => {
  const ok = got === want;
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: got ${got}, want ${want}`);
};

const W = RIVER.halfWidth;
const g = { x: meander(100) + W * 0.45, z: 100, halfGap: 1.5 };

eq('center-line pass', crossingOutcome(g.x, 99, g.x, 101, g), 'pass');
eq('edge of gap passes (<=)', crossingOutcome(g.x + 1.5, 99, g.x + 1.5, 101, g), 'pass');
eq('just outside gap misses', crossingOutcome(g.x + 1.51, 99, g.x + 1.51, 101, g), 'miss');
eq('far outside misses', crossingOutcome(g.x + 5, 99, g.x + 5, 101, g), 'miss');
eq('no crossing (still upstream)', crossingOutcome(g.x, 98, g.x, 99.5, g), null);
eq('no crossing (already past, moving away)', crossingOutcome(g.x, 101, g.x, 100.5, g), null);
eq('backward crossing does not count', crossingOutcome(g.x, 101, g.x, 99, g), null);
// diagonal segment: crosses z=100 at x = g.x + 3 (outside) even though endpoints are close
eq('diagonal crossing tested at plane', crossingOutcome(g.x, 99, g.x + 6, 101, g), 'miss');
eq('diagonal crossing inside', crossingOutcome(g.x - 3, 99, g.x + 1, 101, g), 'pass');
eq('exact-plane start counts (t=1)', crossingOutcome(g.x, 100, g.x, 100.001, g), null); // prevZ not < z
eq('landing exactly on plane', crossingOutcome(g.x, 99.999, g.x, 100, g), 'pass');

// gate layout sanity: 7 gates, alternating ±0.45W around the meander, 55 m apart
const baseZ = -60;
for (let i = 0; i < 7; i++) {
  const z = baseZ + 40 + i * 55;
  const side = (i % 2 === 0) ? 1 : -1;
  const x = meander(z) + side * W * 0.45;
  const inChannel = Math.abs(x - meander(z)) + 1.5 <= W; // poles inside the water
  if (!inChannel) { fails++; console.log(`FAIL  gate ${i} poles outside channel`); }
}
console.log(fails === 0 ? 'PROBE OK' : `PROBE FAILURES: ${fails}`);
process.exit(fails === 0 ? 0 : 1);