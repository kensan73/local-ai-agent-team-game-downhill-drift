import { chromium } from 'playwright-core';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ channel: 'msedge', headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto('http://127.0.0.1:8000/', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
await sleep(2000);
const fps = [];
for (let i = 0; i < 6; i++) { await sleep(1000); const s = await page.evaluate(() => window.__kayak); fps.push(s.fps); }
console.log('default-view fps', JSON.stringify(fps));
await browser.close();
