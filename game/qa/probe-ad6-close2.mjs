// Probe: 1080p close-ups of tree-close + boulder-close for shadow/grain checks.
// usage: node qa/probe-ad6-close2.mjs [outLabel]
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';

const label = process.argv[2] || 'fx-ad6-close2';
const outDir = path.resolve('qa/out', label);
fs.mkdirSync(outDir, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

const browser = await chromium.launch({ channel: 'msedge', headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('pageerror', e => console.log('PAGEERROR', String(e).slice(0, 300)));
page.on('console', m => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 300)); });

for (const name of ['tree-close', 'boulder-close']) {
  await page.goto(`http://127.0.0.1:8000/?shot=${name}`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 }).catch(() => {});
  await sleep(2000);
  await page.screenshot({ path: path.join(outDir, `${name}.png`) });
  console.log('shot', name);
}
await browser.close();
console.log('done ->', outDir);