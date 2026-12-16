// scratch probe (agent B): why do reeds render black? usage: node probe-b2.mjs
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
const outDir = path.resolve('qa/out', 'probe-blackblade2');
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

const find = () => {
  let grass = null, reeds = null;
  window.__post.scene.traverse(o => {
    if (o.isInstancedMesh && o.material && o.material.customProgramCacheKey) {
      const k = o.material.customProgramCacheKey();
      if (k === 'wind0.14') grass = o; else if (k === 'wind0.3') reeds = o;
    }
  });
  return { grass, reeds };
};
// 1: hide grass, keep reeds
await page.evaluate(() => {
  window.__post.scene.traverse(o => {
    if (o.isInstancedMesh && o.material && o.material.customProgramCacheKey === undefined) return;
    if (o.isInstancedMesh && o.material && o.material.customProgramCacheKey && o.material.customProgramCacheKey() === 'wind0.14') o.visible = false;
  });
});
await sleep(400); await page.screenshot({ path: path.join(outDir, 'a-reedsonly.png') });
// 2: reeds receiveShadow false
await page.evaluate(() => {
  window.__post.scene.traverse(o => {
    if (o.isInstancedMesh && o.material && o.material.customProgramCacheKey && o.material.customProgramCacheKey() === 'wind0.3') o.receiveShadow = false;
  });
});
await sleep(400); await page.screenshot({ path: path.join(outDir, 'b-reed-noshadow.png') });
// 3: reeds receiveShadow true again but instanceColor filled white
await page.evaluate(() => {
  window.__post.scene.traverse(o => {
    if (o.isInstancedMesh && o.material && o.material.customProgramCacheKey && o.material.customProgramCacheKey() === 'wind0.3') {
      o.receiveShadow = true;
      const a = o.instanceColor; for (let i = 0; i < a.array.length; i++) a.array[i] = 1; a.needsUpdate = true;
    }
  });
});
await sleep(400); await page.screenshot({ path: path.join(outDir, 'c-reed-white.png') });
await browser.close();
console.log('done', outDir);