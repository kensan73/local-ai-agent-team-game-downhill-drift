// One-shot diagnostic: measures rail-mesh station jumps and hillSide flips.
import { createSession, deleteSession, navigate, evaluate } from './wd.mjs';
const id = await createSession();
try {
  await navigate(id, 'http://127.0.0.1:8000/');
  for (let i = 0; i < 40; i++) {
    await new Promise(r => setTimeout(r, 500));
    const ready = await evaluate(id, 'return window.__ready === true');
    if (ready) break;
  }
  const out = await evaluate(id, `return (() => {
    try {
    const t = window.__track, n = t.points.length;
    let rail = null;
    window.__scene.traverse(o => {
      if (o.isMesh && !o.name && o.geometry.attributes.position.count === n * 3) rail = o;
    });
    if (!rail) return { err: 'rail mesh not found', n };
    const p = rail.geometry.attributes.position.array;
    let maxJump = 0, jumpAt = -1;
    for (let i = 0; i < n - 1; i++) {
      for (let k = 0; k < 3; k++) {
        const a = (i * 3 + k) * 3, b = ((i + 1) * 3 + k) * 3;
        const d = Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]);
        if (d > maxJump) { maxJump = d; jumpAt = i; }
      }
    }
    const flips = [];
    for (let i = 1; i < n; i++) if (t.hillSide[i] !== t.hillSide[i - 1]) flips.push(i);
    const hp = (t.hairpins || []).map(h => ({ s0: h.s0, s1: h.s1 }));
    const jx = jumpAt >= 0 ? [p[(jumpAt * 3 + 1) * 3], p[(jumpAt * 3 + 1) * 3 + 1], p[(jumpAt * 3 + 1) * 3 + 2]] : null;
    return { n, maxJump: +maxJump.toFixed(2), jumpAt, jx, flips, hp, apexS: t.hairpins && t.hairpins[0] && t.hairpins[0].sApex };
    } catch (e) { return 'ERR ' + (e && e.message); }
  })()`);
  console.log(JSON.stringify(out));
} finally {
  await deleteSession(id);
}