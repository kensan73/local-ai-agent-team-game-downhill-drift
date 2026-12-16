import { chromium } from 'playwright-core';
import path from 'node:path'; import fs from 'node:fs';
const out = path.resolve('qa/out', 'sc-diag3'); fs.mkdirSync(out, {recursive:true});
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--ignore-gpu-blocklist','--enable-gpu','--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const sleep = ms => new Promise(r=>setTimeout(r,ms));
await page.goto('http://127.0.0.1:8000/?shot=bank-wide', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 }).catch(()=>{});
await sleep(2000);
for (let i = 0; i < 6; i++) {
  await page.keyboard.press('g'); await sleep(700);
  await page.screenshot({ path: path.join(out, 'rep-' + i + '.png'), clip: { x: 250, y: 120, width: 500, height: 300 } });
  await page.keyboard.press('g'); await sleep(400);
}
console.log('done');
await browser.close();
