// QA harness: boots the game in headless Firefox (geckodriver, W3C WebDriver),
// waits for window.__ready, drives the car with an in-page autopilot
// (throttle + track-following steer, handbrake drift, quality toggle, reset),
// takes screenshots into qa/out/<label>/ and prints a defect report.
// Console/page errors are captured via qa/trap.html.
//
// Usage: node qa/qa-check.mjs <label> [--serve=http://127.0.0.1:8000/]

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  createSession, deleteSession, navigate, setWindowSize, evaluate, screenshot,
} from './wd.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const label = args.find((a) => !a.startsWith('--')) || 'run';
const serveArg = args.find((a) => a.startsWith('--serve='));
const SERVE = (serveArg ? serveArg.slice(8) : 'http://127.0.0.1:8000/').replace(/\/$/, '');

const outDir = path.join(__dirname, 'out', label);
fs.mkdirSync(outDir, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// In-page autopilot: steers toward the centerline 16 m ahead, holds throttle,
// toggles keys only on change. Uses window.__qa (track hook) + window.__drift.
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

async function main() {
  let sessionId = null;
  let exitCode = 0;
  const results = [];

  try {
    sessionId = await createSession();
    await setWindowSize(sessionId, 1280, 720);
    await navigate(sessionId, SERVE + '/qa/trap.html');

    // Wait for the first rendered frame.
    let ready = false;
    for (let i = 0; i < 90; i++) {
      await sleep(500);
      try { ready = await evaluate(sessionId, 'return window.__ready === true'); } catch {}
      if (ready) break;
    }
    results.push(['__ready', ready ? 'PASS' : 'FAIL']);
    if (!ready) throw new Error('window.__ready never became true');

    await evaluate(sessionId, AUTOPILOT_SRC);
    const shot = async (name) => {
      const f = path.join(outDir, name);
      await screenshot(sessionId, f);
      console.log('  shot:', f);
    };
    const state = () => evaluate(sessionId, 'return JSON.parse(JSON.stringify(window.__drift))');
    const auto = (on) => evaluate(sessionId, `return window.__autopilot(${on})`);
    const hold = async (code, ms) => {
      await evaluate(sessionId, `return (window.dispatchEvent(new KeyboardEvent('keydown',{code:${JSON.stringify(code)}})), true)`);
      await sleep(ms);
      await evaluate(sessionId, `return (window.dispatchEvent(new KeyboardEvent('keyup',{code:${JSON.stringify(code)}})), true)`);
    };

    // 1. Idle at the summit.
    await sleep(800);
    let s = await state();
    await shot('01-idle.png');
    results.push(['boot state', `pos ${s.position.x.toFixed(0)},${s.position.y.toFixed(0)},${s.position.z.toFixed(0)} progress ${s.progress.toFixed(3)}`]);

    // 2. Autopilot drive along the course.
    await auto(true);
    await sleep(6000);
    s = await state();
    await shot('02-driving.png');
    results.push(['autopilot 6s', `speed ${(s.speed * 3.6).toFixed(0)} km/h fps ${s.fps.toFixed(0)} progress ${s.progress.toFixed(3)} slip ${(s.driftAngle * 57.3).toFixed(0)}°`]);

    // 3. Handbrake drift on the course (autopilot keeps throttle + counter-steers).
    await hold('Space', 1400);
    await sleep(300);
    s = await state();
    await shot('03-drift.png');
    results.push(['handbrake drift', `driftAngle ${(s.driftAngle * 57.3).toFixed(0)}° drifting ${s.drifting} score ${Math.round(s.score)} fps ${s.fps.toFixed(0)}`]);

    // 4. Recovery under autopilot.
    await sleep(1500);
    s = await state();
    await shot('04-recovery.png');
    results.push(['recovery', `speed ${(s.speed * 3.6).toFixed(0)} km/h slip ${(s.driftAngle * 57.3).toFixed(0)}° progress ${s.progress.toFixed(3)}`]);

    // 5. Quality toggle.
    await hold('KeyG', 120);
    await sleep(1200);
    s = await state();
    await shot('05-lowq.png');
    results.push(['quality toggle', `fps ${s.fps.toFixed(0)}`]);
    await hold('KeyG', 120);
    await sleep(800);

    // 6. Reset key.
    await hold('KeyR', 120);
    await sleep(700);
    s = await state();
    results.push(['reset (R)', `speed ${(s.speed * 3.6).toFixed(0)} km/h progress ${s.progress.toFixed(3)}`]);

    // 7. Sustained fps while driving.
    await sleep(3000);
    s = await state();
    await auto(false);
    await shot('06-final.png');
    results.push(['sustained fps', s.fps.toFixed(1)]);

    // Error capture from the trap page.
    const errs = await evaluate(sessionId, 'return JSON.stringify(window.__errs || [])');
    const parsed = JSON.parse(errs);
    results.push(['page errors', String(parsed.length)]);
    for (const e of parsed.slice(0, 10)) console.log('  ERR:', e.slice(0, 300));
    if (parsed.length) exitCode = 1;
  } catch (e) {
    console.error('QA ERROR:', e.message);
    exitCode = 1;
  } finally {
    if (sessionId) await deleteSession(sessionId);
  }

  console.log('\n== QA results ==');
  for (const [k, v] of results) console.log(`  ${k}: ${v}`);
  console.log(exitCode === 0 ? '\nQA PASS' : '\nQA FAIL');
  process.exit(exitCode);
}

main();