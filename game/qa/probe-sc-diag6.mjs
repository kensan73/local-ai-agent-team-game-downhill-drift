import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--ignore-gpu-blocklist','--enable-gpu','--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const sleep = ms => new Promise(r=>setTimeout(r,ms));
await page.goto('http://127.0.0.1:8000/?shot=bank-wide', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 }).catch(()=>{});
await sleep(2000);
const dump = async () => page.evaluate(() => {
  const S = window.__scatter;
  const mm = S.cones.instanceMatrix.array;
  const rows = [];
  for (let i = 0; i < S.cones.count; i++) {
    const o = i * 16;
    const sx = Math.hypot(mm[o], mm[o+1], mm[o+2]);
    const sy = Math.hypot(mm[o+4], mm[o+5], mm[o+6]);
    rows.push([i, mm[o+12].toFixed(1), mm[o+13].toFixed(1), mm[o+14].toFixed(1), 's=' + sx.toFixed(2) + ',' + sy.toFixed(2), 'upY=' + (mm[o+5]/sy).toFixed(3), 'm10=' + mm[o+4].toFixed(2), 'm11=' + mm[o+5].toFixed(2), 'm12=' + mm[o+6].toFixed(2)].join(' '));
  }
  return rows;
});
console.log('HIGH:'); console.log((await dump()).join('\n'));
await page.keyboard.press('g'); await sleep(800);
console.log('LOW:'); console.log((await dump()).join('\n'));
await browser.close();
