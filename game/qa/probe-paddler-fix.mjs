// Close-up probe for the paddler art fixes: frozen ?shot= presets at 1080p,
// full frame + tight clips (helmet / vest front / gripping hand) per preset.
// usage: node qa/probe-paddler-fix.mjs <label>
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const label = (process.argv[2] || 'paddler-fix').replace(/[^\w.-]/g, '_');
const outDir = path.resolve('qa/out', label);
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({
  channel: 'msedge', headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'],
});
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.stack || e).slice(0, 800)));

// tight clips per preset (1920x1080 framing from the frozen presets)
const CLIPS = {
  'paddler-close': [
    ['helmet', { x: 800, y: 420, w: 260, h: 220 }],
    ['vest', { x: 760, y: 540, w: 320, h: 260 }],
    ['hand', { x: 1000, y: 700, w: 340, h: 260 }],
  ],
  'paddler-side': [
    ['helmet', { x: 820, y: 430, w: 260, h: 220 }],
    ['vest', { x: 760, y: 540, w: 340, h: 260 }],
  ],
  'paddler-back': [
    ['helmet', { x: 860, y: 420, w: 260, h: 220 }],
    ['vest', { x: 800, y: 540, w: 320, h: 260 }],
  ],
};

for (const preset of ['paddler-close', 'paddler-side', 'paddler-back']) {
  await page.goto(`http://127.0.0.1:8000/?shot=${preset}`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
  await sleep(1600);
  await page.screenshot({ path: path.join(outDir, `${preset}.png`) });
  for (const [name, c] of CLIPS[preset]) {
    await page.screenshot({ path: path.join(outDir, `${preset}-${name}.png`), clip: { x: c.x, y: c.y, width: c.w, height: c.h } });
  }
  const fps = await page.evaluate(() => (window.__kayak && window.__kayak.fps) || null);
  console.log(preset, 'fps', fps);
}

console.log('errors', errors.length ? errors : 'none');
await browser.close();