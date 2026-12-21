import http from 'http';

function req(path, body, method = 'POST') {
  return new Promise((res) => {
    const data = body ? JSON.stringify(body) : null;
    const r = http.request({
      host: '127.0.0.1', port: 4444, path, method,
      headers: data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {},
    }, (resp) => {
      let d = ''; resp.on('data', (c) => (d += c));
      resp.on('end', () => res({ status: resp.statusCode, body: d }));
    });
    r.on('error', (e) => res({ status: 'ERR', body: e.code }));
    r.setTimeout(30000, () => { r.destroy(); res({ status: 'TIMEOUT', body: '' }); });
    if (data) r.write(data);
    r.end();
  });
}

const SID = process.argv[2];

const deps = [
  '/src/config.js', '/src/utils.js', '/src/input.js', '/src/camera.js', '/src/ui.js',
  '/src/world/track.js', '/src/world/terrain.js', '/src/world/road.js',
  '/src/line/racingline.js', '/src/world/scenery.js', '/src/world/sky.js',
  '/src/fx/post.js', '/src/fx/skidmarks.js', '/src/fx/smoke.js',
  '/src/car/car.js', '/src/car/physics.js',
];

// Import each dep in the page realm via injected module scripts (so the doc import map applies).
const script = `
window.__depResults = {};
const deps = ${JSON.stringify(deps)};
(async () => {
  for (const d of deps) {
    try { await import(d); window.__depResults[d] = 'OK'; }
    catch (e) { window.__depResults[d] = 'ERR ' + (e && e.message || e); }
  }
  window.__depDone = true;
})();
return 'started';
`;
await req('/session/' + SID + '/url', { url: 'http://127.0.0.1:8000/qa/wrap.html' });
await new Promise((r) => setTimeout(r, 1500));
console.log('start:', (await req('/session/' + SID + '/execute/sync', { script, args: [] })).body.slice(0, 80));
for (let i = 0; i < 20; i++) {
  await new Promise((r) => setTimeout(r, 1000));
  const done = await req('/session/' + SID + '/execute/sync', { script: 'return window.__depDone === true', args: [] });
  if (done.body.includes('true')) break;
}
const res = await req('/session/' + SID + '/execute/sync', { script: 'return JSON.stringify(window.__depResults, null, 1)', args: [] });
console.log(JSON.parse(res.body).value);