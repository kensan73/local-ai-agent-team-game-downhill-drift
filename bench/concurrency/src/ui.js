// HUD: speed + stamina bars, compass heading, FPS, minimap and help overlay.
import { meander, RIVER } from './lib/noise.js';

const W = RIVER.halfWidth;

function fmtTime(t) {
  if (t === null || t === undefined || !isFinite(t)) return 'n/a';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}

export function createUI(rocks) {
  const speedText = document.getElementById('speedtext');
  const speedBar = document.getElementById('speedbar');
  const staminaBar = document.getElementById('staminabar');
  const compass = document.getElementById('compass');
  const fpsEl = document.getElementById('fps');
  const help = document.getElementById('help');
  const toast = document.getElementById('toast');
  const mapCanvas = document.getElementById('minimap');
  const mctx = mapCanvas.getContext('2d');
  const titleEl = document.getElementById('title');
  const pauseEl = document.getElementById('pause');
  const finishEl = document.getElementById('finish');
  const finishBody = document.getElementById('finish-body');
  const raceHud = document.getElementById('racehud');
  const raceGates = document.getElementById('race-gates');
  const raceTime = document.getElementById('race-time');
  const racePen = document.getElementById('race-pen');

  let helpVisible = true;
  let toastTimer = 0;

  // let the help overlay fade out once the player has had time to read it
  setTimeout(() => {
    helpVisible = false;
    help.classList.add('hidden');
  }, 8000);

  const CARDINALS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

  function showToast(msg) {
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 1600);
  }

  function drawMinimap(state) {
    const size = mapCanvas.width;
    const scale = size / 240; // world units across
    mctx.clearRect(0, 0, size, size);
    mctx.fillStyle = 'rgba(16,26,32,0.85)';
    mctx.fillRect(0, 0, size, size);

    const cx = size / 2, cy = size / 2;
    let mx = 0, my = 0;
    // north-up map: screen right must be east, and east is -x in this world
    const map = (x, z) => { mx = cx - (x - state.x) * scale; my = cy - (z - state.z) * scale; };

    // river ribbon
    mctx.beginPath();
    const z0 = state.z - 140, z1 = state.z + 140;
    for (let z = z0; z <= z1; z += 4) {
      map(meander(z) - W, z);
      if (z === z0) mctx.moveTo(mx, my); else mctx.lineTo(mx, my);
    }
    for (let z = z1; z >= z0; z -= 4) {
      map(meander(z) + W, z);
      mctx.lineTo(mx, my);
    }
    mctx.closePath();
    mctx.fillStyle = 'rgba(64,138,148,0.75)';
    mctx.fill();

    // rocks
    mctx.fillStyle = 'rgba(200,200,190,0.7)';
    for (const r of rocks) {
      map(r.x, r.z);
      if (mx < -4 || mx > size + 4 || my < -4 || my > size + 4) continue;
      mctx.fillRect(mx - 1, my - 1, 2, 2);
    }

    // kayak
    map(state.x, state.z);
    const kx = mx, ky = my;
    mctx.save();
    mctx.translate(kx, ky);
    mctx.rotate(-state.heading); // clockwise bearing on the north-up map
    mctx.beginPath();
    mctx.moveTo(0, -6);
    mctx.lineTo(4, 5);
    mctx.lineTo(-4, 5);
    mctx.closePath();
    mctx.fillStyle = '#ffd97a';
    mctx.fill();
    mctx.restore();

    // north marker
    mctx.fillStyle = 'rgba(255,255,255,0.75)';
    mctx.font = '10px sans-serif';
    mctx.fillText('N', cx - 3, 10);
  }

  return {
    showToast,
    hideTitle() { titleEl.classList.add('hidden'); },
    setPaused(on) { pauseEl.classList.toggle('hidden', !on); },
    showFinish(d) {
      finishBody.innerHTML =
        `total <b>${fmtTime(d.total)}</b> &nbsp;·&nbsp; race ${fmtTime(d.raceTime)}` +
        (d.penalties > 0 ? ` &nbsp;·&nbsp; +${d.penalties.toFixed(0)} s pen` : '') +
        `<br/>best <b>${d.best === null ? 'n/a' : fmtTime(d.best)}</b>`;
      finishEl.classList.remove('hidden');
    },
    hideFinish() { finishEl.classList.add('hidden'); },
    toggleHelp() {
      helpVisible = !helpVisible;
      help.classList.toggle('hidden', !helpVisible);
    },
    update(state, fps, race, gameState) {
      const knots = state.speed * 1.94384;
      speedText.firstChild.nodeValue = knots.toFixed(1) + ' ';
      speedBar.style.width = Math.min(100, knots / 9 * 100) + '%';
      staminaBar.style.width = (state.stamina * 100) + '%';
      staminaBar.classList.toggle('low', state.stamina < 0.3);

      raceHud.classList.toggle('hidden', gameState === 'title');
      if (race) {
        raceGates.textContent = `GATES ${race.gatesPassed}/${race.gates.length}`;
        raceTime.textContent = fmtTime(race.total);
        racePen.textContent = race.penalties > 0 ? `+${race.penalties.toFixed(0)} s` : '';
      }

      // heading: 0 = +z = north here. The boat's right is -x (east = -x), so a
      // right turn (heading decreases) must INCREASE the clockwise bearing.
      let deg = (-state.heading * 180 / Math.PI) % 360;
      if (deg < 0) deg += 360;
      const ci = Math.round(deg / 22.5) % 16;
      compass.textContent = CARDINALS[ci] + ' · ' + (Math.round(deg) % 360) + '°';
      fpsEl.textContent = Math.round(fps) + ' fps';

      drawMinimap(state);
    },
  };
}