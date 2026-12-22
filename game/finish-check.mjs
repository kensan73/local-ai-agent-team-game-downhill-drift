// Ad-hoc check: __qaFinish teleport -> coast through finish -> overlay -> R restart.
import { createSession, deleteSession, navigate, setWindowSize, evaluate, screenshot } from './qa/wd.mjs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const s = await createSession();
try {
  await setWindowSize(s, 1280, 720);
  await navigate(s, 'http://127.0.0.1:8000/qa/trap.html');
  for (let i = 0; i < 90; i++) {
    await sleep(500);
    try { if (await evaluate(s, 'return window.__ready === true')) break; } catch {}
  }
  await evaluate(s, 'window.__qaFinish(); return true');
  let fin = false;
  for (let i = 0; i < 24; i++) {
    await sleep(500);
    fin = await evaluate(s, 'return window.__drift.finished');
    if (fin) break;
  }
  await sleep(800);
  const res = await evaluate(s, `return JSON.stringify({
    fin: window.__drift.finished,
    hidden: document.getElementById('results').classList.contains('hidden'),
    time: document.getElementById('res-time').textContent,
    score: document.getElementById('res-score').textContent,
    hp: document.getElementById('res-hairpins').textContent,
    errs: (window.__errs || []).length })`);
  console.log('after finish:', res);
  await screenshot(s, 'qa/out/r5-anim/10-finish-overlay.png');
  await evaluate(s, `return (window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyR'})), true)`);
  await sleep(900);
  const st = await evaluate(s, 'return JSON.stringify({ prog: window.__drift.progress, speed: window.__drift.speed, hidden: document.getElementById("results").classList.contains("hidden"), fin: window.__drift.finished })');
  console.log('after R:', st);
} finally {
  await deleteSession(s);
}