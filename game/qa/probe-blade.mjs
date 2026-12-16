// Probe: close-up shots of the paddle blades (teardrop outline, spoon, feather)
// from side and top angles, mid-stroke and at rest. usage: node qa/probe-blade.mjs
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const outDir = 'qa/out/anim-blade-probe';
fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', e => console.log('PAGEERROR', String(e).slice(0, 300)));
await page.goto('http://127.0.0.1:8000/', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
await sleep(2500);

const shot = (n) => page.screenshot({ path: `${outDir}/${n}.png` });

// orbit to the side and zoom in close
await page.mouse.move(640, 360); await page.mouse.down();
await page.mouse.move(900, 340, { steps: 15 }); await page.mouse.up();
for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, -300); await sleep(120); }
await sleep(1200);
await shot('side-rest');
// mid left stroke
await page.keyboard.down('a'); await sleep(330); await shot('side-left-stroke'); await page.keyboard.up('a');
await sleep(700);
// mid right stroke
await page.keyboard.down('d'); await sleep(330); await shot('side-right-stroke'); await page.keyboard.up('d');
await sleep(700);
// top-down-ish for the blade outline
await page.mouse.move(640, 360); await page.mouse.down();
await page.mouse.move(640, 560, { steps: 12 }); await page.mouse.up();
await sleep(1200);
await shot('top-rest');
await page.keyboard.down('w'); await sleep(500); await shot('top-stroke'); await page.keyboard.up('w');
console.log('shots:', fs.readdirSync(outDir).join(', '));
await browser.close();