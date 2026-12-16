// Procedural audio (Web Audio only, NO audio files). Everything is built
// lazily on the first user gesture; every public entry point guards against a
// missing/suspended context so audio can never throw into the render loop.
// Layers: river ambience (speed-reactive), wind with gusts, paddle splash on
// blade entry, drips on blade exit, occasional bird calls, bank scrape, and a
// gate chime() for race.js. Master gain ~0.5; setMuted(bool) wires the M key.
import { clamp } from './lib/noise.js';

const AC = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null;

let ctx = null;
let master = null;
let riverGain = null;
let noiseBuf = null;
let birdIn = 6; // seconds until the next bird call
let muted = false;

function makeNoiseBuffer() {
  const len = Math.floor(ctx.sampleRate * 2);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

function noiseSource() {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  return src;
}

function panNode(v) {
  const p = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
  if (p.pan) p.pan.value = clamp(v, -1, 1);
  return p;
}

export function init() {
  if (ctx || !AC) return;
  try {
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);
    noiseBuf = makeNoiseBuffer();

    // river: white noise -> bandpass ~500 Hz -> lowpass swept 300-700 by an LFO
    const river = noiseSource();
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 500; bp.Q.value = 0.7;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 500;
    riverGain = ctx.createGain(); riverGain.gain.value = 0.10;
    river.connect(bp); bp.connect(lp); lp.connect(riverGain); riverGain.connect(master);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.09;
    const lfoAmt = ctx.createGain(); lfoAmt.gain.value = 200; // 500 +/- 200 Hz
    lfo.connect(lfoAmt); lfoAmt.connect(lp.frequency); lfo.start();
    river.start(ctx.currentTime + Math.random() * 0.1);

    // wind: noise -> lowpass 250 Hz, gain ~0.04 with a slow gust LFO
    const wind = noiseSource();
    const wlp = ctx.createBiquadFilter();
    wlp.type = 'lowpass'; wlp.frequency.value = 250;
    const wg = ctx.createGain(); wg.gain.value = 0.04;
    wind.connect(wlp); wlp.connect(wg); wg.connect(master);
    const gust = ctx.createOscillator(); gust.frequency.value = 0.05;
    const gustAmt = ctx.createGain(); gustAmt.gain.value = 0.022;
    gust.connect(gustAmt); gustAmt.connect(wg.gain); gust.start();
    wind.start(ctx.currentTime + Math.random() * 0.1);

    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  } catch (e) {
    ctx = null; master = null; riverGain = null; noiseBuf = null;
  }
}

// --- one-shots ---------------------------------------------------------------

// paddle splash on blade entry: 120 ms noise burst, lowpass ~900 Hz, panned
// to the stroke side (side +1 = boat LEFT = screen left => negative pan).
export function splash(side = 1) {
  if (!ctx || muted) return;
  try {
    const t = ctx.currentTime;
    const src = noiseSource();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 900;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.5, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    const p = panNode(side > 0 ? -0.55 : 0.55);
    src.connect(lp); lp.connect(g); g.connect(p); p.connect(master);
    src.start(t, Math.random() * 1.5); src.stop(t + 0.13);
  } catch (e) { /* never throw into the loop */ }
}

// drips on blade exit: a few short filtered blips falling in pitch
export function drip(side = 1) {
  if (!ctx || muted) return;
  try {
    const t0 = ctx.currentTime;
    const n = 2 + ((Math.random() * 3) | 0);
    for (let i = 0; i < n; i++) {
      const t = t0 + 0.03 + i * (0.05 + Math.random() * 0.09);
      const o = ctx.createOscillator(); o.type = 'sine';
      const f = 500 + Math.random() * 700;
      o.frequency.setValueAtTime(f, t);
      o.frequency.exponentialRampToValueAtTime(f * 0.6, t + 0.05);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.08, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      const p = panNode(side > 0 ? -0.5 : 0.5);
      o.connect(g); g.connect(p); p.connect(master);
      o.start(t); o.stop(t + 0.06);
    }
  } catch (e) { /* never throw */ }
}

// bank scrape: short noise burst, bandpass ~300 Hz, panned toward the bank
export function scrape(pan = 0) {
  if (!ctx || muted) return;
  try {
    const t = ctx.currentTime;
    const src = noiseSource();
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 300; bp.Q.value = 1.1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.28, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    const p = panNode(pan * 0.7);
    src.connect(bp); bp.connect(g); g.connect(p); p.connect(master);
    src.start(t, Math.random() * 1.5); src.stop(t + 0.17);
  } catch (e) { /* never throw */ }
}

// gate/finish chime (exported for race.js): triangle glide + soft sparkle,
// pitch contour varies per event kind
export function chime(kind) {
  if (!ctx || muted) return;
  try {
    const t = ctx.currentTime;
    const f0 = kind === 'finish' ? 660 : 880;
    const f1 = kind === 'finish' ? 990 : 1318.5;
    const o = ctx.createOscillator(); o.type = 'triangle';
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + 0.45);
    if (kind === 'finish') {
      o.frequency.exponentialRampToValueAtTime(1320, t + 0.8);
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.16, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    const o2 = ctx.createOscillator(); o2.type = 'sine';
    o2.frequency.setValueAtTime(1760, t);
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, t);
    g2.gain.linearRampToValueAtTime(0.05, t + 0.02);
    g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    o.connect(g); g.connect(master);
    o2.connect(g2); g2.connect(master);
    o.start(t); o.stop(t + 0.95);
    o2.start(t); o2.stop(t + 0.55);
  } catch (e) { /* never throw */ }
}

function birdCall() {
  if (!ctx || muted) return;
  try {
    const t0 = ctx.currentTime + 0.05;
    const n = 2 + ((Math.random() * 2) | 0); // 2-3 chirps per call
    for (let i = 0; i < n; i++) {
      const t = t0 + i * (0.14 + Math.random() * 0.1);
      const f0 = 2400 + Math.random() * 1400; // 2.4-3.8 kHz
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f0 * (1.15 + Math.random() * 0.3), t + 0.04);
      o.frequency.exponentialRampToValueAtTime(f0 * 0.9, t + 0.08);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.05 + Math.random() * 0.03, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08); // 80 ms envelope
      const p = panNode(Math.random() * 1.6 - 0.8);
      o.connect(g); g.connect(p); p.connect(master);
      o.start(t); o.stop(t + 0.1);
    }
  } catch (e) { /* never throw */ }
}

// --- per-frame / control ------------------------------------------------------

export function setMuted(m) {
  muted = !!m;
  if (master && ctx) {
    try { master.gain.setTargetAtTime(muted ? 0 : 0.5, ctx.currentTime, 0.05); } catch (e) { /* ignore */ }
  }
}

// Called from the render loop; drives the speed-reactive river gain and the
// bird scheduler. Guards a null/absent context and state.
export function update(dt, state) {
  if (!ctx || !master || !riverGain) return;
  try {
    if (state) {
      const sp = state.speed || 0;
      riverGain.gain.setTargetAtTime(0.10 + sp * 0.04, ctx.currentTime, 0.3);
    }
    birdIn -= dt;
    if (birdIn <= 0) {
      birdIn = 6 + Math.random() * 8; // every 6-14 s
      birdCall();
    }
  } catch (e) { /* never throw into the loop */ }
}

// Lazy auto-init on the first user gesture (idempotent; the lead may also call
// init() explicitly from the title-dismiss handler).
if (typeof window !== 'undefined') {
  const boot = () => {
    init();
    window.removeEventListener('pointerdown', boot, true);
    window.removeEventListener('keydown', boot, true);
  };
  window.addEventListener('pointerdown', boot, true);
  window.addEventListener('keydown', boot, true);
}