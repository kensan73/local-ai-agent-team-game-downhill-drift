// throwaway dev probe: sample blade tip heights through full stroke cycles
import { chromium } from 'playwright-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({ channel: 'msedge', headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
await page.goto('http://127.0.0.1:8000/', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
await sleep(2000);
await page.mouse.click(400, 225).catch(() => {});

const sample = async (key) => {
  await page.evaluate(() => { window.__kayakBlade.entries = 0; });
  await page.keyboard.down(key);
  const rows = [];
  const t0 = Date.now();
  for (let i = 0; i < 26; i++) {
    rows.push(await page.evaluate(() => {
      const b = window.__kayakBlade;
      return [b.side, +b.phase.toFixed(2), +b.worldPos.y.toFixed(3), +b.oppPos.y.toFixed(3), b.inWater ? 1 : 0, b.entries];
    }));
    await sleep(40);
  }
  await page.keyboard.up(key);
  await sleep(600);
  console.log(`--- key ${key} (side, phase, waterTipY, oppTipY, inWater, entries):`);
  for (const r of rows) console.log('   ', r.join('  '));
};

await sample('a');
await sample('d');
await browser.close();
console.log('probe done');