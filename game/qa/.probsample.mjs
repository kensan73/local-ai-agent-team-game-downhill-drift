// Scratch probe: sample rAF regime across FRESH sessions (fresh Firefox each):
// minimal noise page vs game page, and game at low quality.
import {
  createSession, deleteSession, navigate, setWindowSize, evaluate,
} from './wd.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const NOISE_PAGE = `data:text/html,<canvas id=c></canvas><script>
const c = document.getElementById('c');
c.width = 1280; c.height = 720;
const gl = c.getContext('webgl2', { antialias: false });
const vs = gl.createShader(gl.VERTEX_SHADER);
gl.shaderSource(vs, '#version 300 es\\nvoid main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));gl_Position=vec4(p*2.0-1.0,0,1);}');
gl.compileShader(vs);
const fs = gl.createShader(gl.FRAGMENT_SHADER);
gl.shaderSource(fs, '#version 300 es\\nprecision highp float;\\nout vec4 o;\\nuniform float t;\\nvoid main(){o=vec4(fract(sin(dot(gl_FragCoord.xy+t,vec2(12.9898,78.233)))*43758.5453));}');
gl.compileShader(fs);
const pr = gl.createProgram();
gl.attachShader(pr, vs); gl.attachShader(pr, fs); gl.linkProgram(pr); gl.useProgram(pr);
function f() { gl.uniform1f(gl.getUniformLocation(pr, 't'), performance.now() / 1000); gl.drawArrays(gl.TRIANGLES, 0, 3); requestAnimationFrame(f); }
requestAnimationFrame(f);
</script>`;

const MEASURE = `
  window.__g = [];
  let p = performance.now();
  const t = () => { const n = performance.now(); window.__g.push(n - p); p = n; requestAnimationFrame(t); };
  requestAnimationFrame(t);
  return 1;
`;
const READ = `
  const a = window.__g.slice(-40).sort((x, y) => x - y);
  if (!a.length) return '[]';
  return JSON.stringify({ n: a.length, p50: a[Math.floor(a.length / 2)].toFixed(1), min: a[0].toFixed(1) });
`;

async function measure(url, label, { lowq = false } = {}) {
  let sid = null;
  try {
    sid = await createSession();
    await setWindowSize(sid, 1280, 720);
    await navigate(sid, url);
    if (url.includes('trap.html')) {
      for (let i = 0; i < 60; i++) {
        await sleep(500);
        try { if (await evaluate(sid, 'return window.__ready === true')) break; } catch {}
      }
    }
    await sleep(800);
    await evaluate(sid, MEASURE);
    await sleep(3000);
    const g = await evaluate(sid, READ);
    console.log(label, g);
    if (lowq) {
      await evaluate(sid, `return (window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyG'})), true)`);
      await sleep(150);
      await evaluate(sid, `return (window.dispatchEvent(new KeyboardEvent('keyup',{code:'KeyG'})), true)`);
      await sleep(300);
      await evaluate(sid, `window.__g.length = 0; return 1`);
      await sleep(3000);
      console.log(label + ' lowq:', await evaluate(sid, READ));
    }
  } finally {
    if (sid) await deleteSession(sid);
  }
}

for (let i = 0; i < 2; i++) {
  await measure(NOISE_PAGE, `noise#${i}:`);
  await measure('http://127.0.0.1:8000/qa/trap.html', `game#${i}:`, { lowq: true });
}