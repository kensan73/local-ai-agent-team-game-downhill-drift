// Probe: read the god-rays INPUT buffer (composer.renderTarget1 = scene+clamp+bloom,
// HalfFloat) and report HDR luma stats around the sun disc so we can pick uThreshold.
// usage: node qa/probe-aureole.mjs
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
  // r187 EffectComposer starts write=rt1/read=rt2; after RenderPass->clamp->bloom
  // the god-rays INPUT is renderTarget2 (bloom output, pre-god-rays)
  const rt = P.composer.renderTarget2;
  const w = rt.width, h = rt.height;
  const buf = new Uint16Array(w * h * 4);
  P.renderer.readRenderTargetPixels(rt, 0, 0, w, h, buf);
  const h2f = (u) => {
    const s = (u & 0x8000) ? -1 : 1, e = (u >> 10) & 0x1f, f = u & 0x3ff;
    if (e === 0) return s * 6.103515625e-5 * (f / 1024);
    if (e === 31) return f ? NaN : s * Infinity;
    return s * Math.pow(2, e - 15) * (1 + f / 1024);
  };
  const L = new Float32Array(w * h);
  let maxL = 0, mx = 0, my = 0;
  for (let i = 0; i < w * h; i++) {
    const r = h2f(buf[i * 4]), g = h2f(buf[i * 4 + 1]), b = h2f(buf[i * 4 + 2]);
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    L[i] = l;
    if (l > maxL) { maxL = l; mx = i % w; my = (i / w) | 0; }
  }
  const R = 160;
  const vals = [];
  for (let y = Math.max(0, my - R); y < Math.min(h, my + R); y++)
    for (let x = Math.max(0, mx - R); x < Math.min(w, mx + R); x++) vals.push(L[y * w + x]);
  vals.sort((a, b) => a - b);
  const pct = p => vals[Math.floor((vals.length - 1) * p)].toFixed(2);
  const count = (lo, hi) => vals.filter(v => v >= lo && v < hi).length;
  return {
    sunPx: [mx, my], maxL: maxL.toFixed(2),
    p50: pct(0.5), p75: pct(0.75), p90: pct(0.9), p95: pct(0.95), p99: pct(0.99),
    n_0_5: count(0, 5), n_5_12: count(5, 12), n_12_20: count(12, 20), n_20_30: count(20, 30),
    n_30_40: count(30, 40), n_gt40: count(40, 1e9), total: vals.length,
  };
});
console.log(JSON.stringify(out, null, 2));
await browser.close();