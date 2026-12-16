// Probe: reproduce the 06-low-toward-sun camera gesture, then report where the
// sun projects on screen (godrays uSunPos/uStrength) and whether the disc is
// inside the frame. usage: node qa/probe-sunpos.mjs
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';

const outDir = path.resolve('qa/out/probe-sunpos');
fs.mkdirSync(outDir, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

const browser = await chromium.launch({ channel: 'msedge', headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', e => console.log('PAGEERROR', String(e).slice(0, 300)));

try {
  await page.goto('http://127.0.0.1:8000/', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
  await sleep(1200);
  await page.mouse.click(640, 360).catch(() => {});
  await sleep(400);
  // same gesture chain as qa-check's 06 shot
  await page.mouse.move(640, 360); await page.mouse.down(); await page.mouse.move(900, 330, { steps: 20 }); await page.mouse.up();
  await sleep(800);
  await page.mouse.move(640, 360); await page.mouse.down(); await page.mouse.move(380, 450, { steps: 20 }); await page.mouse.up();
  await page.mouse.wheel(0, -400); await sleep(1500);
  const info = await page.evaluate(() => {
    const p = window.__post;
    const u = p.godrays.pass.material.uniforms;
    const cam = p.camera;
    // find the key sun (directional light with shadows)
    let sun = null;
    p.scene.traverse((o) => { if (o.isDirectionalLight && o.castShadow) sun = o; });
    const sunDir = sun.position.clone().sub(sun.target.position).normalize();
    const v = sunDir.clone().multiplyScalar(900).add(cam.position);
    const ndc = v.clone().project(cam);
    return {
      uSunPos: u.uSunPos.value.toArray(),
      uStrength: u.uStrength.value,
      ndc: [ndc.x, ndc.y, ndc.z],
      camDir: cam.getWorldDirection(new (cam.position.constructor)()).toArray(),
      sunDir: sunDir.toArray(),
    };
  });
  console.log(JSON.stringify(info, null, 2));
  await page.screenshot({ path: path.join(outDir, 'sunpos-on.png') });
  await page.evaluate(() => window.__post.godrays.setEnabled(false));
  await sleep(600);
  await page.screenshot({ path: path.join(outDir, 'sunpos-off.png') });
} catch (e) {
  console.log('FATAL', String(e.stack || e).slice(0, 500));
} finally {
  await browser.close();
}