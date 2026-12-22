// Scratch diagnostic probe (round-3 defect 2: dark horizon band).
// Reproduces the 02-driving view, then hides one world element at a time and
// screenshots, so we can see exactly which mesh owns the dark band pixels.
// Usage: WD_PORT=4448 node qa/probe-band.mjs

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  createSession, deleteSession, navigate, setWindowSize, evaluate, screenshot,
} from './wd.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(__dirname, 'out', 'probe-band');
fs.mkdirSync(outDir, { recursive: true });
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

// Hide helpers, evaluated in page. Each returns a description of what it hid.
const HIDE = {
  floor: `(() => {
    let n = 0;
    window.__scene.traverse((o) => {
      if (o.isMesh && o.geometry.type === 'PlaneGeometry' &&
          o.geometry.parameters.width === 14000) { o.visible = false; n++; }
    });
    return 'floor hidden x' + n;
  })()`,
  ridges: `(() => {
    const g = window.__scene.getObjectByName('ridges');
    g.visible = false; return 'ridges hidden';
  })()`,
  terrain: `(() => {
    const m = window.__scene.getObjectByName('terrain');
    m.visible = false; return 'terrain hidden';
  })()`,
};
const SHOW = {
  floor: `(() => {
    window.__scene.traverse((o) => {
      if (o.isMesh && o.geometry.type === 'PlaneGeometry' &&
          o.geometry.parameters.width === 14000) { o.visible = true; }
    });
    return 'floor shown';
  })()`,
  ridges: `(() => {
    window.__scene.getObjectByName('ridges').visible = true; return 'ridges shown';
  })()`,
  terrain: `(() => {
    window.__scene.getObjectByName('terrain').visible = true; return 'terrain shown';
  })()`,
};

async function main() {
  let sessionId = null;
  try {
    sessionId = await createSession();
    await setWindowSize(sessionId, 1280, 720);
    await navigate(sessionId, 'http://127.0.0.1:8000/qa/trap.html');
    let ready = false;
    for (let i = 0; i < 90; i++) {
      await sleep(500);
      try { ready = await evaluate(sessionId, 'return window.__ready === true'); } catch {}
      if (ready) break;
    }
    if (!ready) throw new Error('not ready');
    await evaluate(sessionId, AUTOPILOT_SRC);
    await evaluate(sessionId, 'return window.__autopilot(true)');
    await sleep(6000);

    const info = await evaluate(sessionId, `return JSON.stringify({
      fog: window.__scene.fog ? { type: window.__scene.fog.type, color: window.__scene.fog.color.getHexString(), density: window.__scene.fog.density } : null,
      camFar: window.__camera.far,
      envIntensity: window.__scene.environmentIntensity,
      floor: (() => {
        let f = null;
        window.__scene.traverse((o) => {
          if (o.isMesh && o.geometry.type === 'PlaneGeometry' && o.geometry.parameters.width === 14000) f = o;
        });
        return f ? { fog: f.material.fog, color: f.material.color.getHexString(), y: f.position.y, type: f.material.type } : null;
      })(),
    })`);
    console.log('INFO:', info);

    const shot = async (name) => {
      const f = path.join(outDir, name);
      await screenshot(sessionId, f);
      console.log('  shot:', f);
    };

    await shot('a-base.png');
    for (const k of ['floor', 'ridges', 'terrain']) {
      console.log(await evaluate(sessionId, HIDE[k]));
      await sleep(400);
      await shot('b-' + k + '.png');
      await evaluate(sessionId, SHOW[k]);
      await sleep(200);
    }
    // Both floor + terrain hidden: what remains at the horizon (ridges only).
    await evaluate(sessionId, HIDE.floor);
    await evaluate(sessionId, HIDE.terrain);
    await sleep(400);
    await shot('c-floor+terrain-hidden.png');
  } catch (e) {
    console.error('PROBE ERROR:', e.message);
  } finally {
    if (sessionId) await deleteSession(sessionId);
  }
}

main();