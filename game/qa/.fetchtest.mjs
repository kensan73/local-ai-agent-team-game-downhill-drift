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

const s = await req('/session', {
  capabilities: {
    alwaysMatch: {
      browserName: 'firefox',
      'moz:firefoxOptions': {
        binary: '/snap/firefox/8863/usr/lib/firefox/firefox',
        args: ['-headless', '--no-remote'],
      },
    },
  },
});
const SID = JSON.parse(s.body).value.sessionId;
console.log('SID', SID);

await req('/session/' + SID + '/url', { url: 'http://127.0.0.1:8000/qa/wrap.html' });
await new Promise((r) => setTimeout(r, 2000));

// 1) fetch() every file main.js needs; report HTTP status per file.
const files = [
  '/src/main.js', '/src/config.js', '/src/utils.js', '/src/input.js', '/src/camera.js', '/src/ui.js',
  '/src/world/track.js', '/src/world/terrain.js', '/src/world/road.js', '/src/line/racingline.js',
  '/src/world/scenery.js', '/src/world/sky.js', '/src/fx/post.js', '/src/fx/skidmarks.js', '/src/fx/smoke.js',
  '/src/car/car.js', '/src/car/physics.js',
  '/node_modules/three/build/three.module.js',
  '/node_modules/three/examples/jsm/postprocessing/EffectComposer.js',
  '/node_modules/three/examples/jsm/postprocessing/RenderPass.js',
  '/node_modules/three/examples/jsm/postprocessing/UnrealBloomPass.js',
  '/node_modules/three/examples/jsm/postprocessing/ShaderPass.js',
  '/node_modules/three/examples/jsm/postprocessing/OutputPass.js',
  '/node_modules/three/examples/jsm/utils/BufferGeometryUtils.js',
  '/node_modules/three/examples/jsm/objects/Sky.js',
];
const fetchScript = `
window.__fetchRes = {};
(async () => {
  const files = ${JSON.stringify(files)};
  for (const f of files) {
    try { const r = await fetch(f); window.__fetchRes[f] = r.status; }
    catch (e) { window.__fetchRes[f] = 'ERR ' + e.message; }
  }
  window.__fetchDone = true;
})();
return 'fetching';
`;
await req('/session/' + SID + '/execute/sync', { script: fetchScript, args: [] });
for (let i = 0; i < 15; i++) {
  await new Promise((r) => setTimeout(r, 1000));
  const d = await req('/session/' + SID + '/execute/sync', { script: 'return window.__fetchDone === true', args: [] });
  if (d.body.includes('true')) break;
}
const fr = await req('/session/' + SID + '/execute/sync', { script: 'return JSON.stringify(window.__fetchRes)', args: [] });
console.log('fetch results:', JSON.parse(fr.body).value);

// 2) full stack of the main.js import error
const st = await req('/session/' + SID + '/execute/async', {
  script: 'const cb=arguments[arguments.length-1]; import("/src/main.js").then(()=>cb("OK")).catch(e=>cb("ERR " + (e && e.stack || e.message)))',
  args: [],
});
console.log('main.js import (marionette realm):', st.body.slice(0, 500));

await req('/session/' + SID, null, 'DELETE');
console.log('done');