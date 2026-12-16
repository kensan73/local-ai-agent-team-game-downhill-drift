// Probe: A/B the godray density/weight live (uniform override, no file edit)
// on the sun-rays preset. usage: node qa/probe-fx7b.mjs [outLabel]
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';

const label = process.argv[2] || 'fx-probe2';
const outDir = path.resolve('qa/out', label);
fs.mkdirSync(outDir, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

const browser = await chromium.launch({ channel: 'msedge', headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('pageerror', e => console.log('PAGEERROR', String(e).slice(0, 300)));

await page.goto('http://127.0.0.1:8000/?shot=sun-rays', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 }).catch(() => {});
await sleep(2000);

for (const [dens, weight] of [[0.5, 0.10], [0.75, 0.10], [0.75, 0.16], [0.9, 0.12]]) {
  await page.evaluate(([d, w]) => {
    const u = window.__post.godrays.pass.material.uniforms;
    u.uDensity.value = d; u.uWeight.value = w;
  }, [dens, weight]);
  await sleep(400);
  await page.screenshot({ path: path.join(outDir, `d${dens}-w${weight}.png`) });
}
await browser.close();
console.log('done ->', outDir);