// scratch probe (agent B): isolate which light makes reeds black
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
const outDir = path.resolve('qa/out', 'probe-blackblade4');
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
await page.evaluate(async () => {
  const THREE = await import('three');
  window.__post.scene.traverse(o => {
    const isReed = o.isInstancedMesh && o.material && o.material.customProgramCacheKey && o.material.customProgramCacheKey() === 'wind0.3';
    if (isReed) {
      o.material = new THREE.MeshLambertMaterial({ color: 0xffffff });
      const a = o.instanceColor; for (let i = 0; i < a.array.length; i++) a.array[i] = 1; a.needsUpdate = true;
    }
    // hide terrain, water, grass, sky, rocks: keep only reeds + lights
    if (o.name === 'terrain' || o.name === 'water' || o.name === 'sky' || o.name === 'clouds') o.visible = false;
    if (o.isInstancedMesh && o.material && o.material.customProgramCacheKey === undefined && (o.isMesh || o.isInstancedMesh) && o.count !== undefined) {
      // rocks (80) + trunks (240) + foliage (240): hide by geometry type heuristic
      if (o.count === 80 || o.count === 240) o.visible = false;
    }
    if (o.isInstancedMesh && o.material && o.material.customProgramCacheKey && o.material.customProgramCacheKey() === 'wind0.14') o.visible = false;
  });
  window.__post.scene.background = null;
  window.__post.scene.fog = null;
});
await sleep(500); await page.screenshot({ path: path.join(outDir, 'a-reeds-only-white.png') });
await page.evaluate(() => { window.__post.scene.traverse(o => { if (o.isDirectionalLight) o.intensity = 0; }); });
await sleep(400); await page.screenshot({ path: path.join(outDir, 'b-dir-off.png') });
await page.evaluate(() => { window.__post.scene.traverse(o => { if (o.isHemisphereLight) o.intensity = 4; }); });
await sleep(400); await page.screenshot({ path: path.join(outDir, 'c-hemi4.png') });
await browser.close();
console.log('done', outDir);