// Probe: does the kayak climb onto sand/grass when turning hard into a bank?
// usage: node qa/probe-bank.mjs   (game must already be served at :8000)
import { chromium } from 'playwright-core';
const sleep = ms => new Promise(r => setTimeout(r, ms));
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
  const dx = s.position.x - m.meander(s.position.z);
  return { x: +s.position.x.toFixed(2), y: +s.position.y.toFixed(3), z: +s.position.z.toFixed(2),
    h: +s.heading.toFixed(2), sp: +s.speed.toFixed(2),
    d: +m.riverDist(s.position.x, s.position.z).toFixed(2), side: Math.sign(dx).toFixed(0),
    th: +m.terrainHeight(s.position.x, s.position.z).toFixed(2) };
}).catch(e => ({ err: String(e) }));
const phase = async (turnKey, tag, shots) => {
  const out = [];
  await page.keyboard.down(turnKey); await sleep(3000); await page.keyboard.up(turnKey);
  await page.keyboard.down('w');
  for (let i = 0; i < 16; i++) { await sleep(500); out.push(await sample());
    if (shots.includes(i)) await page.screenshot({ path: `qa/out/r4-base/${tag}-${i + 1}.png` }); }
  await page.keyboard.up('w'); await sleep(1000);
  const end = await sample();
  await page.screenshot({ path: `qa/out/r4-base/${tag}-end.png` });
  const dmax = Math.max(...out.map(s => s.d || 0));
  const at = out.find(s => s.d === dmax) || end;
  return { samples: out, end, dmax, terrainAtDmax: at.th, yAtDmax: at.y, exceeded: dmax > 10.6 };
};
const p1 = await phase('a', 'probe-bank', [3, 7, 11]);
const p2 = await phase('d', 'probe-bank2', [0, 5, 10]);
console.log(JSON.stringify({ p1: { dmax: p1.dmax, exceeded: p1.exceeded, terrainAtDmax: p1.terrainAtDmax, yAtDmax: p1.yAtDmax, end: p1.end, samples: p1.samples },
  p2: { dmax: p2.dmax, exceeded: p2.exceeded, terrainAtDmax: p2.terrainAtDmax, yAtDmax: p2.yAtDmax, end: p2.end, samples: p2.samples } }, null, 1));
await browser.close();
