// A/B: reproduce the QA sequence up to 05-side-view, then screenshot with
// god-rays on vs off on the same camera to attribute the sun-facing wash.
import { chromium } from 'playwright-core';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ channel: 'msedge', headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const hold = async (key, ms) => { await page.keyboard.down(key); await sleep(ms); await page.keyboard.up(key); };
await page.goto('http://127.0.0.1:8000/', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
await sleep(3000);
await page.mouse.click(640, 360).catch(() => {});
await hold('w', 8000);
for (let i = 0; i < 4; i++) { await hold('a', 250); await sleep(900); }
for (let i = 0; i < 4; i++) { await hold('d', 250); await sleep(900); }
await hold('w', 2500);
await hold('s', 3000);
await page.mouse.move(640, 360); await page.mouse.down(); await page.mouse.move(900, 330, { steps: 20 }); await page.mouse.up();
await sleep(1200);
await page.screenshot({ path: 'qa/out/probe-ab05-on.png' });
await page.evaluate(() => { window.__post.godrays.pass.enabled = false; });
await sleep(1200);
await page.screenshot({ path: 'qa/out/probe-ab05-off.png' });
await browser.close();
console.log('done');