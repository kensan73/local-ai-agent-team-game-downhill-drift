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
await page.screenshot({ path: path.join(out, 'lowq-hidscatter.png') });
await page.evaluate(() => { window.__scatter.group.visible = false; });
await sleep(400);
await page.screenshot({ path: path.join(out, 'lowq-noscatter.png') });
// also dump cones/cards/needles counts + any instance projecting into the suspect screen box
const info = await page.evaluate(() => {
  const S = window.__scatter; const cam = window.__kayak && window.__kayak.camera;
  const out = { counts: { cones: S.cones.count, cards: S.cards.count, needles: S.needles.count,
    trunksBL: S.trunksBL.count, trunksBI: S.trunksBI.count, farCO: S.farCO.count } };
  return out;
});
console.log(JSON.stringify(info));
await browser.close();
