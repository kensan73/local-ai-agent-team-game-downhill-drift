// Minimal test: does a synthetic KeyboardEvent reach a window listener?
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
const evalJs = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true })).result;

await send('Runtime.enable');
await send('Page.enable');
await send('Page.navigate', { url: URL_GAME });
await sleep(4000);
for (let i = 0; i < 40; i++) {
  const r = await evalJs('window.__ready === true');
  if (r.value === true) break;
  await sleep(1000);
}

// 1) raw listener test
console.log('raw listener:', (await evalJs(`
  (() => {
    let got = 'none';
    const h = (e) => { got = e.code; };
    window.addEventListener('keydown', h);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'TestKey', bubbles: true }));
    window.removeEventListener('keydown', h);
    return got;
  })()
`)).value);

// 2) game input test
await evalJs(`window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', bubbles: true }))`);
await sleep(500);
console.log('game keys after 500ms:', (await evalJs('JSON.stringify([...window.__debug.keys])')).value);
await sleep(2000);
console.log('game keys after 2.5s:', (await evalJs('JSON.stringify([...window.__debug.keys])')).value);
console.log('stroke:', (await evalJs('JSON.stringify(window.__debug.stroke)')).value);
ws.close();
process.exit(0);