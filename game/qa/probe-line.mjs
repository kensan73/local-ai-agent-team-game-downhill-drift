// One-shot diagnostic: dump baked racing-line colours/strengths around hairpin 0 apex.
import { createSession, deleteSession, navigate, evaluate } from './wd.mjs';
const id = await createSession();
try {
  await navigate(id, 'http://127.0.0.1:8000/');
  for (let i = 0; i < 40; i++) {
    await new Promise(r => setTimeout(r, 500));
    if (await evaluate(id, 'return window.__ready === true')) break;
  }
  const out = await evaluate(id, `return (() => {
    try {
      const t = window.__track, DS = 2.0;
      const apexS = t.hairpins[0].sApex;
      const mesh = window.__scene.getObjectByName('racingLine');
      const col = mesh.geometry.attributes.aColor.array;
      const str = mesh.geometry.attributes.aStrength.array;
      const rows = [];
      for (let d = -60; d <= 40; d += 8) {
        const i = Math.round((apexS + d) / DS);
        const v = i * 5; // COLS=5, first column carries the baked colour
        rows.push([d, col[v * 3].toFixed(2), col[v * 3 + 1].toFixed(2), col[v * 3 + 2].toFixed(2), str[v].toFixed(2)]);
      }
      return { apexS, rows };
    } catch (e) { return 'ERR ' + (e && e.message); }
  })()`);
  console.log(JSON.stringify(out));
} finally {
  await deleteSession(id);
}