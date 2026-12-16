// Round-6 review probe (v5): ?shot= presets load clean, camera framed, frozen state.
import { chromium } from 'playwright-core';
const url = 'http://127.0.0.1:8000/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ channel: 'msedge', headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
page.on('pageerror', e => errs.push(String(e).slice(0, 300)));
page.on('console', m => { if (m.type() === 'error') errs.push('[console] ' + m.text().slice(0, 300)); });
try {
  for (const name of ['paddler-close', 'paddler-side', 'paddler-back', 'tree-close', 'boulder-close', 'bank-wide', 'sun-rays', 'bogus-shot']) {
    await page.goto(`${url}?shot=${name}`, { waitUntil: 'load', timeout: 60000 });
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 }).catch(() => {});
    await sleep(1600);
    const info = await page.evaluate(() => {
      const c = window.__post.camera;
      const k = window.__kayak;
      return {
        cam: [+c.position.x.toFixed(1), +c.position.y.toFixed(1), +c.position.z.toFixed(1)],
        kayak: [+k.position.x.toFixed(1), +k.position.y.toFixed(2), +k.position.z.toFixed(1)],
        state: k.state, phase: window.__debug.stroke.phase, active: window.__debug.stroke.active,
        fps: Math.round(k.fps),
      };
    }).catch(e => ({ err: String(e).slice(0, 120) }));
    console.log(name, JSON.stringify(info));
  }
} catch (e) { console.log('FATAL', String(e.stack || e).slice(0, 600)); }
finally {
  console.log('ERRS', JSON.stringify(errs.slice(0, 8)));
  await browser.close();
}
