// In-game visual check of rock foam: steer the kayak toward the nearest
// collider (read from the uRockFoam feed) and screenshot when close.
import { chromium } from 'playwright-core';
import path from 'node:path';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await chromium.launch({ channel: 'msedge', headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)));
await p.goto('http://127.0.0.1:8000/', { waitUntil: 'load' });
await p.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
await sleep(1500);

const nearest = () => p.evaluate(() => {
  const k = window.__kayak;
  let water = null; window.__post.scene.traverse((o) => { if (o.name === 'water') water = o; });
  const f = water.material.uniforms.uRockFoam.value;
  let best = null, bd = 1e9;
  for (const v of f) {
    if (v.w <= 0.001) continue;
    const d = Math.hypot(v.x - k.position.x, v.y - k.position.z);
    if (d < bd) { bd = d; best = { x: v.x, z: v.y, r: v.z, amp: v.w }; }
  }
  return { kx: k.position.x, kz: k.position.z, h: k.heading, spd: k.speed, best, bd };
});

let st = await nearest();
console.log('start nearest:', JSON.stringify(st));
const t0 = Date.now();
while (Date.now() - t0 < 40000 && st.best && st.bd > 9) {
  // steer toward the collider
  const want = Math.atan2(st.best.x - st.kx, st.best.z - st.kz);
  let err = want - st.h;
  while (err > Math.PI) err -= 2 * Math.PI;
  while (err < -Math.PI) err += 2 * Math.PI;
  const key = Math.abs(err) > 0.35 ? (err > 0 ? 'd' : 'a') : 'w';
  await p.keyboard.down(key); await sleep(350); await p.keyboard.up(key);
  await sleep(150);
  st = await nearest();
  console.log(`t=${((Date.now() - t0) / 1000).toFixed(1)}s d=${st.bd.toFixed(1)} spd=${st.spd.toFixed(1)}`);
}
await p.keyboard.down('w'); await sleep(600); await p.keyboard.up('w');
await sleep(400);
st = await nearest();
console.log('final:', JSON.stringify(st));
await p.screenshot({ path: path.resolve('qa/out/se-a-rockprobe/probe-rock6.png') });
await b.close();