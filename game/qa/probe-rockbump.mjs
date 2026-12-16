// Fast 1080p close-up probe for the boulder/tree presets only (no gameplay).
// usage: node qa/probe-rockbump.mjs <label>
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';

const label = (process.argv[2] || 'rockbump').replace(/[^\w.-]/g, '_');
const outDir = path.resolve('qa/out', label);
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const url = 'http://127.0.0.1:8000/';
const b = await chromium.launch({ channel: 'msedge', headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)));
p.on('console', (m) => { if (m.type() === 'error') console.log('[console.error]', m.text().slice(0, 300)); });
for (const name of ['boulder-close', 'tree-close', 'bank-wide']) {
  await p.goto(`${url}?shot=${name}`, { waitUntil: 'load', timeout: 60000 });
  await p.waitForFunction(() => window.__ready === true, null, { timeout: 90000 }).catch(() => {});
  await sleep(1800);
  await p.screenshot({ path: path.join(outDir, `${name}.png`) });
  console.log('shot', name);
}
await b.close();