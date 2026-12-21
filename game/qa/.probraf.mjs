// Scratch probe: rAF rate on about:blank vs a trivial canvas page.
import {
  createSession, deleteSession, navigate, setWindowSize, evaluate,
} from './wd.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let sid = null;
try {
  sid = await createSession();
  await setWindowSize(sid, 1280, 720);

  const measure = async (label) => {
    await evaluate(sid, `
      window.__g = [];
      let p = performance.now();
      const t = () => { const n = performance.now(); window.__g.push(n - p); p = n; requestAnimationFrame(t); };
      requestAnimationFrame(t);
      return 1;
    `);
    await sleep(3000);
    const g = await evaluate(sid, `
      const a = window.__g.slice(-40).sort((x, y) => x - y);
      return JSON.stringify({ n: a.length, p50: a[Math.floor(a.length / 2)].toFixed(1), min: a[0].toFixed(1) });
    `);
    console.log(label, g);
  };

  await navigate(sid, 'about:blank');
  await measure('about:blank:');

  await navigate(sid, 'data:text/html,<canvas id=c width=1280 height=720></canvas>');
  await measure('blank canvas:');

  await navigate(sid, 'http://127.0.0.1:8000/qa/trap.html');
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    try { if (await evaluate(sid, 'return window.__ready === true')) break; } catch {}
  }
  await measure('game page:');
} finally {
  if (sid) await deleteSession(sid);
}