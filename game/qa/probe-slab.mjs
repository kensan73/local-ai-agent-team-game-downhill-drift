// One-shot diagnostic: raycast the beige slab in 08-closeup-front framing.
import { createSession, deleteSession, navigate, evaluate } from './wd.mjs';
const id = await createSession();
try {
  await navigate(id, 'http://127.0.0.1:8000/');
  for (let i = 0; i < 40; i++) { await new Promise(r => setTimeout(r, 500));
    if (await evaluate(id, 'return window.__ready === true')) break; }
  const out = await evaluate(id, `return (async () => {
    try {
    const THREE = await import('/node_modules/three/build/three.module.js');
    window.__qaCam = { off: { f: 4.5, r: 3.0, u: 1.1 }, look: { f: 0, r: 0, u: 0.6 }, fov: 45 };
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))));
    const rc = new THREE.Raycaster();
    const hits = [];
    for (const ndc of [[0.375, 0.445], [0.55, 0.45], [0.6, 0.35]]) {
      rc.setFromCamera(new THREE.Vector2(ndc[0], ndc[1]), window.__camera);
      hits.push(rc.intersectObjects(window.__scene.children, true).slice(0, 2).map(h =>
        ({ n: h.object.name || h.object.type, par: h.object.parent && h.object.parent.name,
           m: h.object.material && h.object.material.type, v: h.object.geometry && h.object.geometry.attributes.position.count,
           p: h.point.toArray().map(v => Math.round(v)), d: Math.round(h.distance) })));
    }
    return hits;
    } catch (e) { return 'ERR ' + (e && e.message); }
  })()`);
  console.log(JSON.stringify(out));
} finally { await deleteSession(id); }