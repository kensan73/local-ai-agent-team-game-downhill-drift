// scratch probe (agent B): identify black-blade cause. usage: node probe-b.mjs <tag>
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const tag = process.argv[2] || 'probe';
const outDir = path.resolve('qa/out', 'probe-' + tag);
fs.mkdirSync(outDir, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

const browser = await chromium.launch({ channel: 'msedge', headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('console', m => { if (m.type() === 'error') console.log('[console.error]', m.text().slice(0, 300)); });
page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 300)));

await page.goto('http://127.0.0.1:8000/', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
await sleep(2500);
// orbit to a bank side view similar to qa 05
await page.mouse.move(640, 360); await page.mouse.down();
await page.mouse.move(380, 450, { steps: 20 }); await page.mouse.up();
await sleep(800);

const info = await page.evaluate(() => {
  const scene = window.__post.scene;
  const out = { meshes: [], lights: [] };
  scene.traverse(o => {
    if (o.isLight) out.lights.push({ type: o.type, intensity: o.intensity, color: o.color.getHexString() });
    if (o.isMesh || o.isInstancedMesh) {
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      out.meshes.push({
        name: o.name || o.type, count: o.count ?? null, mat: m.type,
        side: m.side, alphaTest: m.alphaTest, recv: o.receiveShadow, cast: o.castShadow,
        hasInstanceColor: !!o.instanceColor,
        color: m.color ? m.color.getHexString() : null,
        emissive: m.emissive ? m.emissive.getHexString() : null,
      });
    }
  });
  return out;
});
console.log(JSON.stringify(info, null, 1));

await page.screenshot({ path: path.join(outDir, 'a-all.png') });
// hide reeds only
await page.evaluate(() => {
  window.__post.scene.traverse(o => { if (o.isInstancedMesh && o.material && o.material.color && o.material.color.getHexString() === '6a7a3a') o.visible = false; });
});
await sleep(400); await page.screenshot({ path: path.join(outDir, 'b-noreeds.png') });
// hide grass too (both meshes with wind material)
await page.evaluate(() => {
  window.__post.scene.traverse(o => { if (o.isInstancedMesh && o.material && o.material.customProgramCacheKey && o.visible) o.visible = false; });
});
await sleep(400); await page.screenshot({ path: path.join(outDir, 'c-nograss.png') });
await browser.close();
console.log('shots:', outDir);