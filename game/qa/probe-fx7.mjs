// Probe: fast 1920x1080 shots of the two sun-facing close-up presets plus the
// godray uniform state, for iterating on god rays / sky / water without the
// full gameplay suite. usage: node qa/probe-fx7.mjs [outLabel]
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';

const label = process.argv[2] || 'fx-probe';
const outDir = path.resolve('qa/out', label);
fs.mkdirSync(outDir, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

const browser = await chromium.launch({ channel: 'msedge', headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('pageerror', e => console.log('PAGEERROR', String(e).slice(0, 300)));
page.on('console', m => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 300)); });

for (const name of ['sun-rays', 'bank-wide']) {
  await page.goto(`http://127.0.0.1:8000/?shot=${name}`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 }).catch(() => {});
  await sleep(2000);
  const info = await page.evaluate(() => {
    const p = window.__post;
    const u = p.godrays.pass.material.uniforms;
    return { strength: u.uStrength.value, sunPos: u.uSunPos.value.toArray(), enabled: p.godrays.pass.enabled };
  }).catch(() => null);
  console.log(name, JSON.stringify(info));
  await page.screenshot({ path: path.join(outDir, `${name}.png`) });
}
await browser.close();
console.log('done ->', outDir);