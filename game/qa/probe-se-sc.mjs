// scatter.js close-up probe: the three standard presets at 1920x1080, plus
// mouse-orbit variations (waterline wet-band view, canopy twig view), a
// setQuality() sanity check and an fps/tri budget sample.
// usage: node qa/probe-se-sc.mjs <label>
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const label = (process.argv[2] || 'se-sc').replace(/[^\w.-]/g, '_');
const url = 'http://127.0.0.1:8000/';
const outDir = path.resolve('qa/out', label);
fs.mkdirSync(outDir, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

const browser = await chromium.launch({ channel: 'msedge', headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 400)));
page.on('console', m => { if (m.type() === 'error') console.log('[console.error]', m.text().slice(0, 300)); });

const orbit = async (dx, dy) => {
  await page.mouse.move(960, 540);
  await page.mouse.down();
  await page.mouse.move(960 + dx, 540 + dy, { steps: 12 });
  await page.mouse.up();
};

try {
  for (const name of ['tree-close', 'boulder-close', 'bank-wide']) {
    await page.goto(`${url}?shot=${name}`, { waitUntil: 'load', timeout: 60000 });
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 }).catch(() => {});
    await sleep(2000);
    await page.screenshot({ path: path.join(outDir, `${name}.png`) });
    console.log('shot', name);
  }

  // waterline wet-band: boulder-close then orbit down/zoom out via game controls
  await page.goto(`${url}?shot=boulder-close`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 }).catch(() => {});
  await sleep(1500);
  await orbit(0, 150);
  await page.mouse.wheel(0, 500);
  await sleep(600);
  await page.screenshot({ path: path.join(outDir, 'waterline.png') });
  console.log('shot waterline');

  // canopy twigs: tree-close then orbit up + zoom out
  await page.goto(`${url}?shot=tree-close`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 }).catch(() => {});
  await sleep(1500);
  await orbit(0, -220);
  await page.mouse.wheel(0, 400);
  await sleep(600);
  await page.screenshot({ path: path.join(outDir, 'twigs.png') });
  console.log('shot twigs');

  // setQuality sanity: cards/needles counts drop and come back, no errors
  const q = await page.evaluate(async () => {
    const S = window.__scatter;
    const before = { cards: S.cards.count, needles: S.needles.count };
    S.setQuality(true);
    await new Promise(r => setTimeout(r, 700));
    const after = { cards: S.cards.count, needles: S.needles.count };
    S.setQuality(false);
    await new Promise(r => setTimeout(r, 700));
    const back = { cards: S.cards.count, needles: S.needles.count };
    return { before, after, back };
  });
  console.log('setQuality', JSON.stringify(q));

  // fps + budget at 1280x720 high quality
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 }).catch(() => {});
  await sleep(2500);
  const fps = [];
  for (let i = 0; i < 4; i++) {
    await sleep(1000);
    fps.push(await page.evaluate(() => window.__kayak && window.__kayak.fps).catch(() => null));
  }
  console.log('fps', JSON.stringify(fps));
  const tri = await page.evaluate(() => {
    const S = window.__scatter;
    let tris = 0, calls = 0;
    const add = (o) => {
      const g = o.geometry; const n = (g.index ? g.index.count : g.attributes.position.count) / 3;
      tris += n * o.count; calls++;
    };
    [S.trunksBL, S.trunksBI, S.cones, S.cards, S.needles, S.farBL, S.farBI, S.farCO, ...S.rockMeshes].forEach(add);
    return { scatterTris: Math.round(tris), scatterDraws: calls };
  }).catch(() => null);
  console.log('budget', JSON.stringify(tri));
} catch (e) {
  console.log('FATAL', String(e.stack || e).slice(0, 800));
} finally {
  await browser.close();
}