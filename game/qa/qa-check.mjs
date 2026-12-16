// QA harness: loads the game (served at http://127.0.0.1:8000/) in headless Edge,
// drives the controls, saves screenshots + report.json to qa/out/<label>/.
// usage: node qa/qa-check.mjs <label> [--quick]
// After it runs, READ the .png files with your read tool to inspect them visually.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const label = (process.argv[2] || 'check').replace(/[^\w.-]/g, '_');
const quick = process.argv.includes('--quick');
const url = 'http://127.0.0.1:8000/';
const outDir = path.resolve('qa/out', label);
fs.mkdirSync(outDir, { recursive: true });
const report = { label, console: [], pageErrors: [], failedRequests: [], tests: [], shots: [] };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const browser = await chromium.launch({ channel: 'msedge', headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('console', m => { if (report.console.length < 200) report.console.push(`[${m.type()}] ${m.text()}`.slice(0, 400)); });
page.on('pageerror', e => report.pageErrors.push(String(e.stack || e).slice(0, 1200)));
page.on('response', r => { if (r.status() >= 400) report.failedRequests.push(`${r.status()} ${r.url()}`); });

const state = () => page.evaluate(() => { const k = window.__kayak; if (!k) return null;
  return JSON.parse(JSON.stringify(typeof k === 'function' ? k() : k)); }).catch(e => ({ error: String(e) }));
const shot = async (name, note) => { const f = path.join(outDir, `${name}.png`); await page.screenshot({ path: f }); report.shots.push({ file: path.relative(process.cwd(), f), note }); };
const hold = async (key, ms) => { await page.keyboard.down(key); await sleep(ms); await page.keyboard.up(key); };
const test = (name, before, after, pass, detail) => report.tests.push({ name, pass, detail, before, after });

try {
  const t0 = Date.now();
  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  report.ready = await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 }).then(() => true, () => false);
  report.readyMs = Date.now() - t0;
  await sleep(1500);
  // title screen: the click below dismisses it (first input starts the game)
  report.stateAfterLoad = await page.evaluate(() => window.__kayak && window.__kayak.state).catch(() => null);
  await sleep(1500);
  // em dash sweep: collect every UI text surface (title, playing, paused, finish)
  const emTexts = [];
  const grabText = async (tag) => emTexts.push([tag, await page.evaluate(() =>
    document.body.innerText + '\n' + document.title).catch(() => '')]);
  await grabText('title');
  await page.mouse.click(640, 360).catch(() => {});
  await sleep(500);
  report.stateAfterClick = await page.evaluate(() => window.__kayak && window.__kayak.state).catch(() => null);
  await shot('01-start', 'default third-person view after load');
  await page.evaluate(() => window.__debug.ui.showFinish({ total: 75.5, raceTime: 70.5, penalties: 5, best: null }));
  await sleep(150);
  await grabText('finish');
  await page.evaluate(() => window.__debug.ui.hideFinish());
  await page.keyboard.press('Escape');
  await sleep(250);
  await grabText('paused');
  await page.keyboard.press('Escape');
  await sleep(250);
  await grabText('playing');
  const emBad = emTexts.filter(([, t]) => t.includes('—'));
  test('no em dashes in UI text', emTexts.map(e => e[0]), emBad.map(e => e[0]), emBad.length === 0,
    emBad.length ? `em dash in: ${emBad.map(e => e[0]).join(', ')}` : 'clean across title/playing/paused/finish');

  let a = await state(); await hold('w', quick ? 4000 : 8000); let b = await state();
  const moved = a && b && !a.error ? Math.hypot(b.position.x - a.position.x, b.position.z - a.position.z) : null;
  test('W moves kayak forward', a, b, moved !== null && moved > 2, `moved ${moved?.toFixed?.(2)} m, strokes ${a?.strokeCount}->${b?.strokeCount}`);
  await shot('02-paddling', 'after holding W');

  a = await state(); for (let i = 0; i < 4; i++) { await hold('a', 250); await sleep(900); } b = await state();
  const dl = a && b ? b.heading - a.heading : null;
  test('A (left strokes) turns kayak', a, b, dl !== null && Math.abs(dl) > 0.1, `heading change ${dl?.toFixed?.(3)} rad (expect bow to turn RIGHT)`);
  // compass must agree with physics: +z is north and boat-right is -x, so a
  // right-turning bow (heading decreasing) must show INCREASING clockwise degrees
  const compassDeg = async () => page.evaluate(() => {
    const m = document.getElementById('compass').textContent.match(/·\s*(\d+)°/);
    return m ? Number(m[1]) : null;
  }).catch(() => null);
  const d0 = await compassDeg();
  await page.keyboard.down('a'); await sleep(1600); await page.keyboard.up('a'); await sleep(300);
  const d1 = await compassDeg();
  const dd = (d0 !== null && d1 !== null) ? (((d1 - d0) + 540) % 360) - 180 : null;
  test('compass degrees increase on bow-right turn', { d0, d1 }, { d0, d1 }, dd !== null && dd > 5, `compass ${d0}° -> ${d1}° (delta ${dd})`);
  await page.keyboard.down('a'); await sleep(350); await shot('03-left-stroke', 'mid left stroke: blade should be in water on the LEFT, hands on shaft'); await page.keyboard.up('a'); await sleep(800);

  a = await state(); for (let i = 0; i < 4; i++) { await hold('d', 250); await sleep(900); } b = await state();
  const dr = a && b ? b.heading - a.heading : null;
  test('D (right strokes) turns kayak opposite to A', a, b, dr !== null && dl !== null && Math.sign(dr) === -Math.sign(dl) && Math.abs(dr) > 0.1, `heading change ${dr?.toFixed?.(3)} rad`);
  await page.keyboard.down('d'); await sleep(350); await shot('04-right-stroke', 'mid right stroke'); await page.keyboard.up('d'); await sleep(800);

  if (!quick) {
    // back-paddle is a brake: build forward speed, then assert the FORWARD
    // velocity component drops (scalar speed also rises when reversing)
    const fwdComp = s => (s && !s.error) ? s.vx * Math.sin(s.heading) + s.vz * Math.cos(s.heading) : null;
    await hold('w', 2500);
    a = await state(); await hold('s', 3000); b = await state();
    const fa = fwdComp(a), fb = fwdComp(b);
    test('S back-paddles / brakes', a, b, fa !== null && fb !== null && fb < fa + 0.05, `forward vel ${fa?.toFixed?.(2)} -> ${fb?.toFixed?.(2)} (speed ${a?.speed?.toFixed?.(2)} -> ${b?.speed?.toFixed?.(2)})`);

    // race: timer must run while playing, and a gate must register when the
    // kayak threads it (teleport upstream of gate 0, paddle through)
    const rt0 = (await state())?.raceTime;
    await sleep(1200);
    const rt1 = (await state())?.raceTime;
    test('race timer runs', rt0, rt1, rt1 !== null && rt0 !== null && rt1 > rt0 + 0.5, `raceTime ${rt0} -> ${rt1}`);
    const gate0 = await page.evaluate(() => {
      const d = window.__raceDebug;
      if (!d || !d.gates || !d.gates.length) return null;
      const gt = d.gates[0];
      d.teleport(gt.x, gt.z - 2.5, 0); // close: current drifts the boat sideways
      return gt;
    }).catch(() => null);
    if (gate0) {
      await hold('w', 4000);
      const st = await state();
      test('gate registers when kayak threads it', gate0, st, st && st.gatesPassed >= 1, `gatesPassed ${st?.gatesPassed}`);
    }

    // --closeups: capture every camera preset at 1920x1080 into closeups/
    if (process.argv.includes('--closeups')) {
      const closeDir = path.join(outDir, 'closeups');
      fs.mkdirSync(closeDir, { recursive: true });
      await page.setViewportSize({ width: 1920, height: 1080 });
      for (const name of ['paddler-close', 'paddler-side', 'paddler-back', 'tree-close', 'boulder-close', 'bank-wide', 'sun-rays']) {
        await page.goto(`${url}?shot=${name}`, { waitUntil: 'load', timeout: 60000 });
        await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 }).catch(() => {});
        await sleep(1800);
        const f = path.join(closeDir, `${name}.png`);
        await page.screenshot({ path: f });
        report.shots.push({ file: path.relative(process.cwd(), f), note: `closeup ${name}` });
      }
      await page.setViewportSize({ width: 1280, height: 720 });
      // restore the default view so the orbit shots below are not taken on a preset
      await page.goto(url, { waitUntil: 'load', timeout: 60000 });
      await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 }).catch(() => {});
      await sleep(1200);
    }
    await page.mouse.move(640, 360); await page.mouse.down(); await page.mouse.move(900, 330, { steps: 20 }); await page.mouse.up();
    await sleep(1200); await shot('05-side-view', 'orbit camera: side view of paddler, kayak, water');
    await page.mouse.move(640, 360); await page.mouse.down(); await page.mouse.move(380, 450, { steps: 20 }); await page.mouse.up();
    await page.mouse.wheel(0, -400); await sleep(1200); await shot('06-low-toward-sun', 'low angle: water reflections, sun, god rays, grass');
  }
  const fps = []; for (let i = 0; i < 5; i++) { await sleep(1000); const s = await state(); if (s?.fps) fps.push(s.fps); }
  report.fps = fps;
  report.finalState = await state();
} catch (e) { report.fatal = String(e.stack || e); }
finally {
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  await browser.close();
  const errs = report.console.filter(c => c.startsWith('[error]'));
  console.log(`QA ${label}: ready=${report.ready} (${report.readyMs} ms) pageErrors=${report.pageErrors.length} consoleErrors=${errs.length} failedRequests=${report.failedRequests.length} fps=${JSON.stringify(report.fps)}`);
  for (const t of report.tests) console.log(`  ${t.pass ? 'PASS' : 'FAIL'}  ${t.name}: ${t.detail}`);
  for (const e of [...report.pageErrors, ...errs].slice(0, 8)) console.log('  ERROR ' + e.split('\n')[0]);
  if (report.fatal) console.log('  FATAL ' + report.fatal.split('\n')[0]);
  console.log(`Screenshots (read them to inspect visually): ${report.shots.map(s => s.file).join(', ')}`);
  console.log(`Full report: ${path.relative(process.cwd(), path.join(outDir, 'report.json'))}`);
}
