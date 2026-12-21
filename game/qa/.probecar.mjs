// Scratch probe: list every scene object near the car (world bbox, material,
// visibility, rotation) to identify stray geometry. Not part of the harness.
import {
  createSession, deleteSession, navigate, setWindowSize, evaluate,
} from './wd.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROBE = `
  const d = window.__drift;
  const out = [];
  const THREE_BOX = (o) => {
    o.updateWorldMatrix(true, false);
    if (!o.geometry) return null;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    const bb = o.geometry.boundingBox.clone();
    bb.applyMatrix4(o.matrixWorld);
    return bb;
  };
  window.__scene.traverse((o) => {
    if (!o.isMesh && !o.isPoints) return;
    const bb = THREE_BOX(o);
    if (!bb) return;
    const cx = (bb.min.x + bb.max.x) / 2, cz = (bb.min.z + bb.max.z) / 2;
    if (Math.hypot(cx - d.position.x, cz - d.position.z) > 4) return;
    const m = o.material;
    out.push({
      name: o.name || o.type,
      vis: o.visible,
      min: [bb.min.x.toFixed(2), bb.min.y.toFixed(2), bb.min.z.toFixed(2)],
      max: [bb.max.x.toFixed(2), bb.max.y.toFixed(2), bb.max.z.toFixed(2)],
      col: m && m.color ? m.color.getHexString() : (m && m.type) || '?',
      emissive: m && m.emissive ? m.emissive.getHexString() : null,
    });
  });
  return JSON.stringify(out);
`;

let sid = null;
try {
  sid = await createSession();
  await setWindowSize(sid, 1280, 720);
  await navigate(sid, 'http://127.0.0.1:8000/qa/trap.html');
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    try { if (await evaluate(sid, 'return window.__ready === true')) break; } catch {}
  }
  await sleep(1500);
  const raw = await evaluate(sid, PROBE);
  const list = JSON.parse(raw);
  console.log('objects near car:', list.length);
  for (const o of list) {
    console.log(`  ${o.name} vis=${o.vis} col=${o.col} em=${o.emissive} bbox ${o.min} .. ${o.max}`);
  }
  const st = await evaluate(sid, 'return JSON.stringify({p: window.__drift.position, h: window.__drift.heading, s: window.__drift.speed})');
  console.log('state:', st);
} finally {
  if (sid) await deleteSession(sid);
}