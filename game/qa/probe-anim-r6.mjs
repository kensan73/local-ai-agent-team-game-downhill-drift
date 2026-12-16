// Close-up probe for the paddler/kayak rebuild: screenshots the ?shot= presets
// at 1920x1080 into qa/out/anim-r6/, then a 3 s gameplay fps read.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve('qa/out/anim-r6');
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({
  channel: 'msedge', headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'],
});
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.stack || e).slice(0, 800)));

for (const preset of ['paddler-close', 'paddler-side', 'paddler-back']) {
  await page.goto(`http://127.0.0.1:8000/?shot=${preset}`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
  await sleep(1600);
  await page.screenshot({ path: path.join(outDir, `${preset}.png`) });
  console.log('shot', preset);
}

// gameplay fps read
await page.goto('http://127.0.0.1:8000/?play', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
await sleep(1200);
await page.keyboard.down('w');
await sleep(3000);
await page.keyboard.up('w');
const k = await page.evaluate(() => JSON.parse(JSON.stringify(window.__kayak)));
console.log('fps', k.fps, 'speed', k.speed?.toFixed?.(2), 'strokes', k.strokeCount);
await page.screenshot({ path: path.join(outDir, 'gameplay.png') });

console.log('errors', errors.length ? errors : 'none');
await browser.close();