import { chromium } from 'playwright-core';
import path from 'node:path'; import fs from 'node:fs';
const out = path.resolve('qa/out', 'sc-diag3'); fs.mkdirSync(out, {recursive:true});
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--ignore-gpu-blocklist','--enable-gpu','--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const sleep = ms => new Promise(r=>setTimeout(r,ms));
await page.goto('http://127.0.0.1:8000/?shot=bank-wide', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 }).catch(()=>{});
await sleep(2000);
await page.keyboard.press('g'); await sleep(800);
for (const hide of ['cones', 'cards', 'needles', 'trunksBL', 'trunksBI', 'farCO', 'rocks']) {
  await page.evaluate((h) => {
    const S = window.__scatter;
    const objs = h === 'rocks' ? S.rockMeshes : [S[h]];
    objs.forEach(o => { o.visible = false; });
  }, hide);
  await sleep(300);
  await page.screenshot({ path: path.join(out, 'hid-' + hide + '.png'), clip: { x: 0, y: 0, width: 960, height: 540 } });
  await page.evaluate((h) => {
    const S = window.__scatter;
    const objs = h === 'rocks' ? S.rockMeshes : [S[h]];
    objs.forEach(o => { o.visible = true; });
  }, hide);
}
console.log('done');
await browser.close();
