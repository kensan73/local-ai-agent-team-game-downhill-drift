// Scratch probe: in-frame JS duration (rAF timestamp vs callback start),
// plus CPU usage of the headless process during the run.
import {
  createSession, deleteSession, navigate, setWindowSize, evaluate,
} from './wd.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let sid = null;
try {
  sid = await createSession();
  await setWindowSize(sid, 1280, 720);
  await navigate(sid, 'http://127.0.0.1:8000/qa/trap.html');
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    try { if (await evaluate(sid, 'return window.__ready === true')) break; } catch {}
  }
  await evaluate(sid, `
    window.__d = [];
    const t = (rafTs) => {
      window.__d.push(performance.now() - rafTs);
      requestAnimationFrame(t);
    };
    requestAnimationFrame(t);
    return 1;
  `);
  await sleep(4000);
  const d = await evaluate(sid, `
    const a = window.__d.slice(-30).map((x) => x.toFixed(0)).join(',');
    return a;
  `);
  console.log('in-frame ms (game cb + earlier cbs):', d);

  // Now hide everything and re-measure.
  await evaluate(sid, `
    window.__scene.traverse((o) => { if (o.isMesh || o.isPoints || o.isInstancedMesh) o.visible = false; });
    window.__d.length = 0;
    return 1;
  `);
  await sleep(4000);
  const d2 = await evaluate(sid, `
    const a = window.__d.slice(-30).map((x) => x.toFixed(0)).join(',');
    return a;
  `);
  console.log('hidden:', d2);

  // Disable the composer too: force plain render by toggling quality (low = no bloom/godrays).
  await evaluate(sid, `return (window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyG'})), true)`);
  await sleep(120);
  await evaluate(sid, `return (window.dispatchEvent(new KeyboardEvent('keyup',{code:'KeyG'})), true)`);
  await sleep(4000);
  const d3 = await evaluate(sid, `
    const a = window.__d.slice(-30).map((x) => x.toFixed(0)).join(',');
    return a;
  `);
  console.log('hidden + lowq (no composer):', d3);
} finally {
  if (sid) await deleteSession(sid);
}