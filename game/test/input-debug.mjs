// Quick input debug probe: dispatch keys, inspect live state.
const PORT = 9333;
const URL_GAME = new URL('../index.html', import.meta.url).href;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

for (let i = 0; i < 40; i++) {
  try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (r.ok) break; } catch {}
  await sleep(500);
}
const newRes = await fetch(`http://127.0.0.1:${PORT}/json/new?url=${encodeURIComponent(URL_GAME)}`, { method: 'PUT' });
const target = await newRes.json();
const ws = await new Promise((resolve, reject) => {
  const w = new WebSocket(target.webSocketDebuggerUrl);
  w.onopen = () => resolve(w);
  w.onerror = reject;
});
let msgId = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const { resolve, reject } = pending.get(m.id);
    pending.delete(m.id);
    if (m.error) reject(new Error(m.error.message)); else resolve(m.result);
  }
};
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++msgId;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
  setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error('timeout ' + method)); } }, 20000);
});
const evalJs = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value;

await send('Runtime.enable');
await send('Page.enable');
await send('Page.navigate', { url: URL_GAME });
await sleep(4000);
// wait for ready
for (let i = 0; i < 40; i++) {
  if (await evalJs('window.__ready === true')) break;
  await sleep(1000);
}

console.log('before:', await evalJs('JSON.stringify({keys:[...window.__debug.keys], stroke: window.__debug.stroke, ready: window.__ready})'));
await evalJs(`window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', bubbles: true }))`);
await sleep(300);
console.log('after keydown:', await evalJs('JSON.stringify({keys:[...window.__debug.keys], stroke: window.__debug.stroke})'));
await sleep(1500);
console.log('1.5s later:', await evalJs('JSON.stringify({keys:[...window.__debug.keys], stroke: window.__debug.stroke, sc: window.__kayak.strokeCount})'));
ws.close();
process.exit(0);