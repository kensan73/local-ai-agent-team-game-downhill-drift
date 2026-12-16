import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--ignore-gpu-blocklist','--enable-gpu','--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto('http://127.0.0.1:8000/', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 }).catch(()=>{});
await new Promise(r=>setTimeout(r,1500));
const rows = await page.evaluate(() => {
  const S = window.__scatter; const out = [];
  const names = ['trunksBL','trunksBI','cones','cards','needles','farBL','farBI','farCO'];
  for (const n of names) { const o = S[n]; const g = o.geometry; const t = (g.index?g.index.count:g.attributes.position.count)/3; out.push([n, Math.round(t), o.count, Math.round(t*o.count)]); }
  S.rockMeshes.forEach((o,i)=>{ const t=(o.geometry.index?o.geometry.index.count:o.geometry.attributes.position.count)/3; out.push(['rock'+i, Math.round(t), o.count, Math.round(t*o.count)]); });
  return out;
});
console.log(rows.map(r=>r.join(':')).join('  '));
await browser.close();
