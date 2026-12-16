// scratch probe (agent B): G quality toggle sanity
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
const outDir = path.resolve('qa/out', 'probe-quality');
fs.mkdirSync(outDir, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ channel: 'msedge', headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
page.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
page.on('pageerror', e => errs.push(String(e).slice(0, 200)));
await page.goto('http://127.0.0.1:8000/', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
await sleep(2500);
await page.keyboard.press('g');
await sleep(1200);
await page.screenshot({ path: path.join(outDir, 'a-low.png') });
await page.keyboard.press('g');
await sleep(1200);
await page.screenshot({ path: path.join(outDir, 'b-high.png') });
console.log('errors:', errs.length, errs.slice(0, 5));
await browser.close();
console.log('done', outDir);