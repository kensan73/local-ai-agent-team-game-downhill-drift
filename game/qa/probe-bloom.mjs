// Probe: isolate who washes the sun-facing bank — god-rays add (rt1 - rt2) or
// the bloom halo (rt2 with bloom.strength on vs off). usage: node qa/probe-bloom.mjs
import { chromium } from 'playwright-core';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ channel: 'msedge', headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', e => console.log('PAGEERROR', String(e).slice(0, 300)));
await page.goto('http://127.0.0.1:8000/', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
await sleep(3000);
const out = await page.evaluate(() => {
  const P = window.__post;
  const h2f = (u) => {
    const s = (u & 0x8000) ? -1 : 1, e = (u >> 10) & 0x1f, f = u & 0x3ff;
    if (e === 0) return s * 6.103515625e-5 * (f / 1024);
    if (e === 31) return f ? NaN : s * Infinity;
    return s * Math.pow(2, e - 15) * (1 + f / 1024);
  };
  const meanL = (rt, x0, y0, x1, y1) => {
    const w = rt.width, h = rt.height;
    const bw = x1 - x0, bh = y1 - y0;
    const buf = new Uint16Array(bw * bh * 4);
    P.renderer.readRenderTargetPixels(rt, x0, y0, bw, bh, buf);
    let s = 0;
    for (let i = 0; i < bw * bh; i++) {
      s += 0.2126 * h2f(buf[i * 4]) + 0.7152 * h2f(buf[i * 4 + 1]) + 0.0722 * h2f(buf[i * 4 + 2]);
    }
    return s / (bw * bh);
  };
  // radial glare zone, top-centre: screen x 450-850, y 0-250 -> buffer y 470-720
  const box = [450, 470, 850, 720];
  const bank = [880, 170, 1260, 470];
  const b1 = (rt, bx) => {
    const on = meanL(rt, ...bx);
    P.bloom.strength = 0; P.composer.render();
    const off = meanL(rt, ...bx);
    P.bloom.strength = 0.12; P.composer.render();
    return { on: +on.toFixed(3), off: +off.toFixed(3) };
  };
  const pre = b1(P.composer.renderTarget2, box);   // glare zone, pre-god-rays
  const bankPre = b1(P.composer.renderTarget2, bank);
  const post = meanL(P.composer.renderTarget1, ...box);
  const postBank = meanL(P.composer.renderTarget1, ...bank);
  return {
    glareZone: { ...pre, postGodrays: +post.toFixed(3), godrayAdd: +(post - pre.on).toFixed(3) },
    bank: { ...bankPre, postGodrays: +postBank.toFixed(3), godrayAdd: +(postBank - bankPre.on).toFixed(3) },
  };
});
console.log(JSON.stringify(out, null, 2));
await browser.close();