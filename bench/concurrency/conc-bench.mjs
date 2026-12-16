// Concurrency benchmark against a running Basalt server (OpenAI API on :8080).
// usage: node conc-bench.mjs <concurrency> <rounds> <kind: code|code-warm|struct> <serverLog> <outJson>
//   code       ~45K-token coding-agent prompt (game source + edit task); a unique first line per request,
//              so nothing is reused from the prompt cache (cold prefill, worst case)
//   code-warm  same prompt, unique line at the END, so the 45K source prefix is cached (typical agent turn)
//   struct     short prompt asking for a long JSON document (structured output)
// Client side: time to first streamed token and end-to-end latency per request.
// Server side: tokens generated and decode rate per request, read from the --request-lines "done" lines.
import fs from 'node:fs';
const [, , C = '1', R = '2', kind = 'code', serverLog, outJson] = process.argv;
const conc = +C, rounds = +R;
const SRC = new URL('./src/', import.meta.url);
const files = ['main.js', 'ui.js', 'camera.js', 'input.js', 'audio.js', 'kayak/physics.js', 'kayak/kayak.js', 'kayak/paddler.js'];
const source = files.map(f => `=== FILE: src/${f} ===\n` + fs.readFileSync(new URL(f, SRC), 'utf8')).join('\n\n');
const TASK = 'You are the lead coding agent on this three.js kayak game. Task: add a pause menu (Esc) with a master volume ' +
  'slider wired to the audio module, and make the paddler stop animating while paused. Reply with a short plan, then the ' +
  'complete new versions of every function you change, as code blocks with their file names.';
const STRUCT = 'Produce a JSON object describing a 7-gate slalom course on a meandering river: for each gate give index, z, x, ' +
  'side, pole_gap_m, colour, difficulty (1-5), and a list of 6 recommended stroke actions, each with key, duration_s and note. ' +
  'Then add a "segments" array of 40 river segments with z_start, z_end, width_m, current_mps, hazards (array). Output only JSON.';
const MAXTOK = kind === 'struct' ? 3000 : 1536;
function messages(tag) {
  if (kind === 'struct') return [{ role: 'user', content: `[run ${tag}]\n` + STRUCT }];
  if (kind === 'code-warm') return [{ role: 'system', content: 'You are an expert game engineer.' },
    { role: 'user', content: source + '\n\n' + TASK + `\n[run ${tag}]` }];
  return [{ role: 'system', content: `[run ${tag}] You are an expert game engineer.` },
    { role: 'user', content: source + '\n\n' + TASK }];
}
async function one(tag) {
  const t0 = performance.now(); let tFirst = null, chars = 0;
  const res = await fetch('http://127.0.0.1:8080/v1/chat/completions', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'swift-qwen4-35b-a3b', messages: messages(tag), max_tokens: MAXTOK, stream: true }) });
  const rd = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
  for (;;) { const { done, value } = await rd.read(); if (done) break; buf += dec.decode(value, { stream: true });
    let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line.startsWith('data:') || line.includes('[DONE]')) continue;
      try { const d = JSON.parse(line.slice(5)).choices?.[0]?.delta || {}; const s = (d.content || '') + (d.reasoning_content || '') + (d.reasoning || '');
        if (s && tFirst === null) tFirst = performance.now(); chars += s.length; } catch {} } }
  const t1 = performance.now();
  return { ttft_s: (tFirst - t0) / 1000, latency_s: (t1 - t0) / 1000, chars };
}
const doneLines = (from) => fs.readFileSync(serverLog, 'utf8').slice(from).split('\n').filter(l => / s\d+ done /.test(l)).map(l => ({
  pp: +l.match(/pp=(\d+)/)[1], cached: +l.match(/pp=\d+\/(\d+)c/)[1], tg: +l.match(/tg=(\d+)/)[1],
  tg_tps: +l.match(/tg=\d+ ([\d.]+)t\/s/)[1], ttft: +l.match(/ttft=([\d.]+)s/)[1] }));
const med = a => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
// warm-up for code-warm: one request so the shared source prefix is in the cache
if (kind === 'code-warm') await one('warmup-' + Date.now());
const batches = [];
for (let r = 0; r < rounds; r++) {
  const from = fs.statSync(serverLog).size; const t0 = performance.now();
  const reqs = await Promise.all(Array.from({ length: conc }, (_, i) => one(`${Date.now()}-${r}-${i}-${Math.random().toString(36).slice(2)}`)));
  const wall = (performance.now() - t0) / 1000;
  await new Promise(r => setTimeout(r, 400));
  const srv = doneLines(from);
  const tok = srv.reduce((a, x) => a + x.tg, 0);
  batches.push({ wall_s: wall, reqs, srv, tokens: tok, aggregate_tps: tok / wall });
  console.log(`c=${conc} ${kind} round ${r + 1}: wall ${wall.toFixed(1)} s, ${tok} tokens, aggregate ${(tok / wall).toFixed(0)} tok/s, ` +
    `per-request decode ${srv.map(x => x.tg_tps).join('/')} tok/s, ttft ${reqs.map(x => x.ttft_s.toFixed(1)).join('/')} s, prompt ${srv.map(x => x.pp + '/' + x.cached + 'c').join(' ')}`);
}
const all = batches.flatMap(b => b.reqs), srvAll = batches.flatMap(b => b.srv);
const summary = { concurrency: conc, kind, rounds, max_tokens: MAXTOK,
  prompt_tokens: med(srvAll.map(x => x.pp)), cached_tokens_median: med(srvAll.map(x => x.cached)),
  aggregate_tps_median: med(batches.map(b => b.aggregate_tps)), per_request_decode_tps_median: med(srvAll.map(x => x.tg_tps)),
  ttft_s_median: med(all.map(x => x.ttft_s)), latency_s_median: med(all.map(x => x.latency_s)),
  output_tokens_median: med(srvAll.map(x => x.tg)), batches };
fs.writeFileSync(outJson, JSON.stringify(summary, null, 1));
console.log('SUMMARY ' + JSON.stringify({ ...summary, batches: undefined }));
