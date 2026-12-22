// QA harness: boots the game in headless Firefox (geckodriver, W3C WebDriver),
// waits for window.__ready, drives the car with an in-page autopilot
// (throttle + track-following steer, handbrake drift, quality toggle, reset),
// takes screenshots into qa/out/<label>/ and prints a defect report.
// Console/page errors are captured via qa/trap.html.
//
// Usage: node qa/qa-check.mjs <label> [--serve=http://127.0.0.1:8000/]
//        [--closeups]  additionally saves 07-closeup-wheels / 08-closeup-front /
//        09-corner-line via the window.__qaCam override hook (additive; the
//        default sequence and assertions are unchanged).
//        [--finish]    additionally runs the endgame flow via window.__qaFinish:
//        coast through the finish line, assert the results overlay (time/score/
//        hairpins), then R must restart cleanly (10-finish / 11-restart shots).

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  createSession, deleteSession, navigate, setWindowSize, evaluate, screenshot,
} from './wd.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const label = args.find((a) => !a.startsWith('--')) || 'run';
const closeups = args.includes('--closeups');
const finishMode = args.includes('--finish');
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
    //    slipHB = max |slip| sampled DURING the hold (the true "slip on
    //    handbrake"); the post-release reading is recovery continuity.
    await evaluate(sessionId, `return (window.dispatchEvent(new KeyboardEvent('keydown',{code:'Space'})), true)`);
    let slipHB = 0;
    for (let i = 0; i < 7; i++) {
      await sleep(200);
      const t = await state();
      slipHB = Math.max(slipHB, Math.abs(t.driftAngle));
      // Shoot MID-HOLD so tyre smoke and skid marks are alive in the frame.
      if (i === 3) await shot('03-drift.png');
    }
    await evaluate(sessionId, `return (window.dispatchEvent(new KeyboardEvent('keyup',{code:'Space'})), true)`);
    await sleep(300);
    s = await state();
    results.push(['handbrake drift', `slipHB ${(slipHB * 57.3).toFixed(0)}° post ${(s.driftAngle * 57.3).toFixed(0)}° drifting ${s.drifting} score ${Math.round(s.score)} fps ${s.fps.toFixed(0)}`]);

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

    // 8. Optional close-ups (--closeups): wheel contact + corner racing line.
    if (closeups) {
      await auto(false);
      await sleep(600);
      // 07: low rear three-quarter, tight on the rear tyres / contact patches.
      await evaluate(sessionId, `
        window.__qaCam = { off: { f: -4.4, r: -2.3, u: 1.0 }, look: { f: -0.6, r: 0, u: 0.15 }, fov: 50 };
        return true;
      `);
      await sleep(450);
      await shot('07-closeup-wheels.png');
      // 08: front three-quarter at wheel height.
      await evaluate(sessionId, `
        window.__qaCam = { off: { f: 4.5, r: 3.0, u: 1.1 }, look: { f: 0, r: 0, u: 0.6 }, fov: 45 };
        return true;
      `);
      await sleep(450);
      await shot('08-closeup-front.png');
      // 09: hairpin corner with the racing line in frame.
      const hp = await evaluate(sessionId,
        'return window.__track && window.__track.hairpins && window.__track.hairpins.length ? window.__track.hairpins[0].sApex : -1');
      if (hp > 0) {
        await evaluate(sessionId, `return window.__qaTeleport(${hp} - 30)`);
        await sleep(900);
        // Oblique from OUTSIDE the fold (away from the entry/exit chord
        // midpoint) so entry blue, apex red and exit green are all in frame
        // within ~25-45 m, where the thin ribbon still resolves.
        await evaluate(sessionId, `
          const t = window.__track, DS = 2.0;
          const i = Math.round(${hp} / DS);
          const p = t.points[i];
          const e = t.points[Math.max(0, i - 15)], x = t.points[Math.min(t.points.length - 1, i + 15)];
          let ox = p.x - (e.x + x.x) / 2, oz = p.z - (e.z + x.z) / 2;
          const ol = Math.hypot(ox, oz) || 1; ox /= ol; oz /= ol;
          window.__qaCam = {
            pos: { x: p.x + ox * 26, y: p.y + 26, z: p.z + oz * 26 },
            target: { x: p.x, y: p.y, z: p.z },
            fov: 55,
          };
          return true;
        `);
        await sleep(450);
        await shot('09-corner-line.png');
        results.push(['closeups', 'shots 07-09 saved']);
      } else {
        results.push(['closeups', 'no hairpin found']);
      }
      await evaluate(sessionId, 'window.__qaCam = null; return true');
    }

    // 9. Optional endgame flow (--finish): teleport near the line via the
    //    __qaFinish hook, coast through, assert the results overlay shows
    //    time/score/hairpins, then R must restart cleanly.
    if (finishMode) {
      await auto(false);
      const hasHook = await evaluate(sessionId, 'return typeof window.__qaFinish === "function"');
      if (!hasHook) {
        results.push(['finish flow', 'FAIL: window.__qaFinish hook missing']);
        exitCode = 1;
      } else {
        await evaluate(sessionId, 'return window.__qaFinish()');
        let overlay = false;
        for (let i = 0; i < 24; i++) {
          await sleep(500);
          overlay = await evaluate(sessionId,
            `return !!(document.getElementById('results') && !document.getElementById('results').classList.contains('hidden'))`);
          if (overlay) break;
        }
        const tx = JSON.parse(await evaluate(sessionId, `
          return JSON.stringify({
            time: document.getElementById('res-time').textContent,
            score: document.getElementById('res-score').textContent,
            hairpins: document.getElementById('res-hairpins').textContent,
          });
        `));
        // Labels alone are not enough: showResults always writes them, so a
        // zeroed/stale stats overlay would false-PASS. Require real values.
        const drift = JSON.parse(await evaluate(sessionId,
          'return JSON.stringify({ timeMs: window.__drift.timeMs, progress: window.__drift.progress })'));
        const statsOk = /Time/.test(tx.time) && /score/i.test(tx.score) && /hairpin/i.test(tx.hairpins)
          && tx.time !== 'Time  0:00.0' && drift.timeMs > 1000 && drift.progress > 0.9;
        await shot('10-finish.png');
        results.push(['finish overlay',
          overlay && statsOk
            ? `PASS ${tx.time} | ${tx.score} | ${tx.hairpins}`
            : `FAIL overlay=${overlay} stats=${JSON.stringify(tx)}`]);
        if (!(overlay && statsOk)) exitCode = 1;

        await hold('KeyR', 120);
        await sleep(900);
        const after = await state();
        const hidden = await evaluate(sessionId,
          `return document.getElementById('results').classList.contains('hidden')`);
        const restartOk = hidden && after.progress < 0.05 && after.speed < 3;
        await shot('11-restart.png');
        results.push(['restart (R)',
          restartOk
            ? `PASS progress ${after.progress.toFixed(3)} speed ${(after.speed * 3.6).toFixed(0)} km/h`
            : `FAIL hidden=${hidden} progress ${after.progress.toFixed(3)} speed ${(after.speed * 3.6).toFixed(0)} km/h`]);
        if (!restartOk) exitCode = 1;
      }
    }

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
  // Machine-readable copy for cross-checking between runs.
  fs.writeFileSync(
    path.join(outDir, 'report.json'),
    JSON.stringify(
      { label, verdict: exitCode === 0 ? 'PASS' : 'FAIL', time: new Date().toISOString(), results },
      null,
      2,
    ),
  );
  console.log(exitCode === 0 ? '\nQA PASS' : '\nQA FAIL');
  process.exit(exitCode);
}

main();