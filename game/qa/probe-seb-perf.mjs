// Probe: A/B fps cost of cloud band and rock mesh (SE-B visual changes).
// usage: node qa/probe-seb-perf.mjs   (game must already be served at :8000)
import { chromium } from 'playwright-core';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ channel: 'msedge', headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', e => console.log('PAGEERROR', String(e).slice(0, 300)));
await page.goto('http://127.0.0.1:8000/', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
await sleep(2500);
const fpsAvg = async (ms) => {
  const s = [];
  for (let i = 0; i < Math.ceil(ms / 500); i++) {
    await sleep(500);
    const f = await page.evaluate(() => window.__kayak && window.__kayak.fps);
    if (f) s.push(f);
  }
  return +(s.reduce((a, b) => a + b, 0) / s.length).toFixed(1);
};
const setVis = (name, on) => page.evaluate(([n, v]) => {
  const o = window.__post.scene.getObjectByName(n);
  if (o) o.visible = v;
}, [name, on]);
const base = await fpsAvg(3000);
await setVis('clouds', false);
const noClouds = await fpsAvg(3000);
await setVis('clouds', true);
await setVis('rocks', false);
const noRocks = await fpsAvg(3000);
await setVis('rocks', true);
console.log(JSON.stringify({ base, noClouds, noRocks }));
await browser.close();