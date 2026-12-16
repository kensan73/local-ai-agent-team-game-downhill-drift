// Debug probe: force a huge rock foam slot and read back the uniform array.
import { chromium } from 'playwright-core';
import path from 'node:path';

const url = 'http://127.0.0.1:8000/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ channel: 'msedge', headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('console', (m) => console.log('[page]', m.text().slice(0, 300)));
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)));
await page.goto(url, { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
await sleep(2000);

const info = await page.evaluate(() => {
  const k = window.__kayak;
  const scene = window.__post.scene;
  let water = null;
  scene.traverse((o) => { if (o.name === 'water') water = o; });
  const u = water.material.uniforms;
  const proto = u.uRockFoam.value[0];
  const fake = [];
  for (let i = 0; i < 12; i++) { const v = proto.clone(); v.set = () => {}; fake.push(v); }
  u.uRockFoam.value = fake;
  const dx = Math.sin(k.heading), dz = Math.cos(k.heading);
  fake[0].x = k.position.x + dx * 4; fake[0].y = k.position.z + dz * 4;
  fake[0].z = 2.5; fake[0].w = 2.0; // huge: radius 2.5, amp 2
  return { set: true, v0: [fake[0].x, fake[0].y, fake[0].z, fake[0].w] };
});
await sleep(500);
const back = await page.evaluate(() => {
  const scene = window.__post.scene;
  let water = null;
  scene.traverse((o) => { if (o.name === 'water') water = o; });
  const u = water.material.uniforms;
  return u.uRockFoam.value.slice(0, 3).map((v) => [v.x, v.y, v.z, v.w]);
});
console.log('set:', JSON.stringify(info), 'readback:', JSON.stringify(back));
await page.screenshot({ path: path.resolve('qa/out/se-a-rockprobe/probe-rock2.png') });
await browser.close();