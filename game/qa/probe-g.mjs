import { chromium } from 'playwright-core';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ channel: 'msedge', headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
let errs = 0;
page.on('console', m => { if (m.text().includes('Shader Error') || m.text().includes('PAGEERROR')) errs++; });
page.on('pageerror', e => { errs++; console.log('PAGEERROR', String(e).slice(0, 200)); });
await page.goto('http://127.0.0.1:8000/', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
await sleep(1500);
const texel = () => page.evaluate(() => {
  const w = window.__post.scene.getObjectByName('water');
  const t = w.material.uniforms.uShadowTexel.value;
  return [t.x.toFixed(6), t.y.toFixed(6)].join(',');
});
console.log('texel high', await texel());
await page.keyboard.press('g'); await sleep(1200);
console.log('texel low ', await texel());
await page.keyboard.press('g'); await sleep(1200);
console.log('texel back', await texel());
console.log('shader/page errors:', errs);
await browser.close();
