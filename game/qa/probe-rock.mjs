// Shader probe: verifies the rock foam collar + wake tail render by forcing
// uRockFoam slots in front of the kayak. The per-frame nearest-12 feed is
// neutralized by swapping in Vector4 clones whose set() is a no-op.
import { chromium } from 'playwright-core';
import path from 'node:path';

const outDir = path.resolve('qa/out', 'se-a-rockprobe');
const url = 'http://127.0.0.1:8000/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ channel: 'msedge', headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto(url, { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
await sleep(2500);

const feed = await page.evaluate(() => {
  const k = window.__kayak;
  const scene = window.__post.scene;
  let water = null;
  scene.traverse((o) => { if (o.name === 'water') water = o; });
  const u = water.material.uniforms;
  const nearestFeed = u.uRockFoam.value.map((v) => [v.x, v.z, v.r, +v.w.toFixed(2)]);
  // swap in no-op clones so the per-frame feed cannot overwrite the fakes
  const proto = u.uRockFoam.value[0];
  const fake = [];
  for (let i = 0; i < 12; i++) {
    const v = proto.clone();
    v.set = () => {};
    fake.push(v);
  }
  u.uRockFoam.value = fake;
  // three fake rocks ahead of the bow (ax = along, lat = lateral)
  // uniform layout is (x, z, r, amp) -> vec4 .x,.y,.z,.w
  const dx = Math.sin(k.heading), dz = Math.cos(k.heading);
  const put2 = (i, ax, lat, r, amp) => {
    fake[i].x = k.position.x + dx * ax + dz * lat;
    fake[i].y = k.position.z + dz * ax - dx * lat;
    fake[i].z = r;
    fake[i].w = amp;
  };
  put2(0, 5, 0, 0.9, 0.45);
  put2(1, 7, -2.2, 0.7, 0.40);
  put2(2, 9, 2.4, 1.1, 0.50);
  return { kayak: { x: +k.position.x.toFixed(1), z: +k.position.z.toFixed(1), h: +k.heading.toFixed(2) }, nearestFeed };
});
console.log('nearest-12 feed (x,z,r,amp):', JSON.stringify(feed.nearestFeed));
console.log('kayak:', JSON.stringify(feed.kayak));
await sleep(400);
await page.screenshot({ path: path.join(outDir, 'probe-rock-on.png') });
console.log('shot written');
await browser.close();