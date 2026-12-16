// Close-up visual probe for scatter.js (trees + boulders): screenshots the
// tree-close / boulder-close / bank-wide presets at 1920x1080.
// usage: node qa/probe-scatter.mjs <label>
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const label = (process.argv[2] || 'scatter').replace(/[^\w.-]/g, '_');
const url = 'http://127.0.0.1:8000/';
const outDir = path.resolve('qa/out', label);
fs.mkdirSync(outDir, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

const browser = await chromium.launch({ channel: 'msedge', headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 400)));
page.on('console', m => { if (m.type() === 'error') console.log('[console.error]', m.text().slice(0, 300)); });

try {
  for (const name of ['tree-close', 'boulder-close', 'bank-wide']) {
    await page.goto(`${url}?shot=${name}`, { waitUntil: 'load', timeout: 60000 });
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 }).catch(() => {});
    await sleep(2000);
    await page.screenshot({ path: path.join(outDir, `${name}.png`) });
    console.log('shot', name);
  }
  // G quality toggle sanity: no errors, LOD distance drops
  await page.keyboard.press('g');
  await sleep(800);
  await page.screenshot({ path: path.join(outDir, 'lowq.png') });
  await page.keyboard.press('g');
  await sleep(400);
  // fps sample at 1280x720 high quality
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
    // static budget: sum scatter mesh triangles (geometry * instances)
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