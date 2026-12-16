// scratch probe (agent B): reeds black -> basic material swap test
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
const outDir = path.resolve('qa/out', 'probe-blackblade3');
fs.mkdirSync(outDir, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ channel: 'msedge', headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 300)));
await page.goto('http://127.0.0.1:8000/', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
await sleep(2500);
await page.mouse.move(640, 360); await page.mouse.down();
await page.mouse.move(380, 450, { steps: 20 }); await page.mouse.up();
await sleep(800);
const info = await page.evaluate(async () => {
  const out = { hemiGround: null, hemiSky: null };
  const THREE = await import('three');
  window.__post.scene.traverse(o => {
    if (o.isHemisphereLight) { out.hemiGround = o.groundColor.getHexString(); out.hemiSky = o.color.getHexString(); out.hemiI = o.intensity; }
    if (o.isInstancedMesh && o.material && o.material.customProgramCacheKey && o.material.customProgramCacheKey() === 'wind0.14') o.visible = false;
    if (o.isInstancedMesh && o.material && o.material.customProgramCacheKey && o.material.customProgramCacheKey() === 'wind0.3') {
      o.material = new THREE.MeshBasicMaterial({ color: 0xff00ff });
      const a = o.instanceColor; for (let i = 0; i < a.array.length; i++) a.array[i] = 1; a.needsUpdate = true;
    }
  });
  return out;
});
console.log(info);
await sleep(500); await page.screenshot({ path: path.join(outDir, 'a-reeds-basic.png') });
await browser.close();
console.log('done', outDir);