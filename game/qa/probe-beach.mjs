// Probe: does the hull (bow/stern/mid, +-1.5 m along heading) ever rest on
// ground above the waterline while turning hard into a bank? Also checks the
// centre-line distance stays inside the bank clamp. usage: node qa/probe-beach.mjs
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const outDir = 'qa/out/anim-beach-probe';
fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', e => console.log('PAGEERROR', String(e).slice(0, 300)));
await page.goto('http://127.0.0.1:8000/', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
await sleep(2500);
await page.evaluate(async () => { const m = await import('/src/lib/noise.js'); window.__probe = m; });
const sample = () => page.evaluate(() => {
  const k = window.__kayak, m = window.__probe;
  const s = typeof k === 'function' ? k() : k;
  const sh = Math.sin(s.heading), ch = Math.cos(s.heading);
  const th = (px, pz) => m.terrainHeight(px, pz);
  const thBow = th(s.position.x + sh * 1.5, s.position.z + ch * 1.5);
  const thMid = th(s.position.x, s.position.z);
  const thStern = th(s.position.x - sh * 1.5, s.position.z - ch * 1.5);
  const thMax = Math.max(thBow, thMid, thStern);
  return { d: +m.riverDist(s.position.x, s.position.z).toFixed(2),
    thMax: +thMax.toFixed(2), thBow: +thBow.toFixed(2), thStern: +thStern.toFixed(2),
    y: +s.position.y.toFixed(3), sp: +s.speed.toFixed(2),
    above: thMax > 0.05 };
}).catch(e => ({ err: String(e) }));
const phase = async (turnKey, tag, shots) => {
  const out = [];
  await page.keyboard.down(turnKey); await sleep(3000); await page.keyboard.up(turnKey);
  await page.keyboard.down('w');
  for (let i = 0; i < 16; i++) { await sleep(500); const s = await sample(); out.push(s);
    if (shots.includes(i) || s.above) await page.screenshot({ path: `${outDir}/${tag}-${i + 1}.png` }); }
  await page.keyboard.up('w'); await sleep(1000);
  const end = await sample();
  const dmax = Math.max(...out.map(s => s.d || 0));
  const thworst = Math.max(...out.map(s => s.thMax || -9));
  const aboveCount = out.filter(s => s.above).length;
  return { dmax, thworst, aboveCount, end, samples: out };
};
const p1 = await phase('a', 'beach-a', [3, 7, 11]);
const p2 = await phase('d', 'beach-d', [0, 5, 10]);
const worst = Math.max(p1.thworst, p2.thworst);
console.log(JSON.stringify({
  p1: { dmax: p1.dmax, thworst: p1.thworst, aboveCount: p1.aboveCount, end: p1.end },
  p2: { dmax: p2.dmax, thworst: p2.thworst, aboveCount: p2.aboveCount, end: p2.end },
  verdict: (worst <= 0.05 && p1.dmax <= 10.6 && p2.dmax <= 10.6) ? 'NO-BEACHING' : 'BEACHING-FOUND',
}, null, 1));
await browser.close();