import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--ignore-gpu-blocklist','--enable-gpu','--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const sleep = ms => new Promise(r=>setTimeout(r,ms));
await page.goto('http://127.0.0.1:8000/?shot=bank-wide', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 }).catch(()=>{});
await sleep(2000);
await page.keyboard.press('g'); await sleep(800);
const info = await page.evaluate(() => {
  const S = window.__scatter;
  const cam = window.__kayak.camera;
  const V = S.group.position.constructor;
  const rows = [];
  const mm = S.cones.instanceMatrix.array;
  for (let i = 0; i < S.cones.count; i++) {
    const o = i * 16;
    const px = mm[o+12], py = mm[o+13], pz = mm[o+14];
    const sx = Math.hypot(mm[o], mm[o+1], mm[o+2]);
    const sy = Math.hypot(mm[o+4], mm[o+5], mm[o+6]);
    const upY = mm[o+5]/sy;
    const p = new V(px, py, pz).project(cam);
    rows.push([i, 'pos=' + px.toFixed(1) + ',' + py.toFixed(1) + ',' + pz.toFixed(1), 's=' + sx.toFixed(2) + ',' + sy.toFixed(2), 'upY=' + upY.toFixed(2), 'ndc=' + p.x.toFixed(2) + ',' + p.y.toFixed(2)].join(' '));
  }
  return rows;
});
console.log(info.join('\n'));
await browser.close();
