// Scratch probe: replicate the QA sequence step-by-step, sampling fps + pos.
import {
  createSession, deleteSession, navigate, setWindowSize, evaluate,
} from './wd.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const AUTOPILOT_SRC = `
window.__autopilot = (on) => {
  clearInterval(window.__autoInt);
  const keys = window.__autoKeys = window.__autoKeys || {};
  const set = (code, down) => {
    if (!!keys[code] !== down) {
      keys[code] = down;
      window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }));
    }
  };
  if (!on) { ['KeyW', 'KeyA', 'KeyD', 'Space'].forEach((c) => set(c, false)); return 'off'; }
  window.__autoInt = setInterval(() => {
    const d = window.__drift, qa = window.__qa;
    if (!d || !qa) return;
    const s = d.progress * qa.len;
    const a = qa.sample(s + 16);
    let err = Math.atan2(a.tan[0], a.tan[1]) - d.heading;
    while (err > Math.PI) err -= 2 * Math.PI;
    while (err < -Math.PI) err += 2 * Math.PI;
    const steer = Math.max(-1, Math.min(1, err * 2.2));
    set('KeyW', true);
    set('KeyA', steer > 0.12);
    set('KeyD', steer < -0.12);
  }, 100);
  return 'on';
};
'ready';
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
  await sleep(800);
  await evaluate(sid, AUTOPILOT_SRC);

  const state = () => evaluate(sid, `
    const d = window.__drift;
    return JSON.stringify({ fps: d.fps.toFixed(1), v: (d.speed*3.6).toFixed(0),
      pr: d.progress.toFixed(4), x: d.position.x.toFixed(0), y: d.position.y.toFixed(0), z: d.position.z.toFixed(0) });
  `);

  await evaluate(sid, 'return window.__autopilot(true)');
  await sleep(6000);
  console.log('after auto 6s:', await state());

  await evaluate(sid, `return (window.dispatchEvent(new KeyboardEvent('keydown',{code:'Space'})), true)`);
  await sleep(1400);
  await evaluate(sid, `return (window.dispatchEvent(new KeyboardEvent('keyup',{code:'Space'})), true)`);
  await sleep(300);
  console.log('after handbrake:', await state());

  await sleep(1500);
  console.log('recovery:', await state());

  await evaluate(sid, `return (window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyG'})), true)`);
  await sleep(120);
  await evaluate(sid, `return (window.dispatchEvent(new KeyboardEvent('keyup',{code:'KeyG'})), true)`);
  await sleep(1200);
  console.log('low quality:', await state());
  await evaluate(sid, `return (window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyG'})), true)`);
  await sleep(120);
  await evaluate(sid, `return (window.dispatchEvent(new KeyboardEvent('keyup',{code:'KeyG'})), true)`);
  await sleep(800);
  console.log('back to high:', await state());

  await evaluate(sid, `return (window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyR'})), true)`);
  await sleep(120);
  await evaluate(sid, `return (window.dispatchEvent(new KeyboardEvent('keyup',{code:'KeyR'})), true)`);
  await sleep(700);
  console.log('after reset:', await state());

  await sleep(3000);
  console.log('sustained:', await state());
  await evaluate(sid, 'return window.__autopilot(false)');

  // Now drive normally from a fresh state for comparison: reset again, autopilot 8s.
  await evaluate(sid, 'return window.__autopilot(true)');
  for (let i = 0; i < 8; i++) {
    await sleep(1000);
    console.log('fresh drive', i, await state());
  }
  await evaluate(sid, 'return window.__autopilot(false)');
} finally {
  if (sid) await deleteSession(sid);
}