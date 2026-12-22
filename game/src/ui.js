// HUD: speed, drift score + combo, elapsed time, controls help (H hides),
// finish results overlay.

export class UI {
  constructor() {
    this.root = document.getElementById('ui');
    this.root.innerHTML = `
      <div id="hud">
        <div id="time">0:00.0</div>
        <div id="score-box">
          <div id="score">0</div>
          <div id="combo"></div>
        </div>
        <div id="speed-box"><span id="speed">0</span><span id="unit"> km/h</span></div>
      </div>
      <div id="toast"></div>
      <div id="help">
        <b>TOUGE DRIFT</b><br>
        W / &uarr; throttle &nbsp; S / &darr; brake &amp; reverse<br>
        A D / &larr; &rarr; steer &nbsp; SPACE handbrake<br>
        R reset to road &nbsp; G graphics quality &nbsp; H hide help<br>
        <span class="dim">Follow the racing line. Blue in, red apex, green out.<br>
        Drift through hairpins for big points. Finish at the bottom.</span>
      </div>
      <div id="results" class="hidden">
        <div id="results-inner">
          <h1>FINISH</h1>
          <div id="res-time"></div>
          <div id="res-score"></div>
          <div id="res-hairpins"></div>
          <div class="dim">Press R to drive again</div>
        </div>
      </div>
    `;
    const css = document.createElement('style');
    css.textContent = `
      #ui { position: fixed; inset: 0; pointer-events: none;
        font-family: 'Segoe UI', system-ui, sans-serif; color: #eee; }
      #hud { position: absolute; inset: 0; }
      #time { position: absolute; top: 18px; left: 50%; transform: translateX(-50%);
        font-size: 22px; font-weight: 600; letter-spacing: 1px;
        text-shadow: 0 1px 4px #000; font-variant-numeric: tabular-nums; }
      #score-box { position: absolute; top: 44px; left: 50%; transform: translateX(-50%);
        text-align: center; }
      #score { font-size: 30px; font-weight: 800; color: #ffd75e;
        text-shadow: 0 1px 6px #000; font-variant-numeric: tabular-nums; }
      #combo { font-size: 16px; font-weight: 700; color: #ff9d3c;
        text-shadow: 0 1px 4px #000; }
      #score.pop { animation: scorePop 0.3s ease-out; }
      @keyframes scorePop {
        0% { transform: scale(1); }
        35% { transform: scale(1.22); }
        100% { transform: scale(1); }
      }
      #speed-box { position: absolute; right: 26px; bottom: 22px;
        text-shadow: 0 1px 5px #000; font-variant-numeric: tabular-nums; }
      #speed { font-size: 42px; font-weight: 800; }
      #unit { font-size: 15px; opacity: 0.8; }
      #help { position: absolute; left: 18px; bottom: 18px; font-size: 13px;
        line-height: 1.5; background: rgba(0,0,0,0.45); padding: 10px 14px;
        border-radius: 8px; transition: opacity 0.6s; }
      #help .dim { opacity: 0.75; }
      #toast { position: absolute; top: 26%; left: 50%; transform: translateX(-50%);
        font-size: 30px; font-weight: 800; color: #7cf58a;
        text-shadow: 0 2px 8px #000; opacity: 0; transition: opacity 0.25s; }
      #results { position: absolute; inset: 0; background: rgba(0,0,0,0.55);
        display: flex; align-items: center; justify-content: center; }
      #results.hidden { display: none; }
      #results-inner { text-align: center; background: rgba(10,10,14,0.85);
        padding: 34px 60px; border-radius: 14px; }
      #results h1 { margin: 0 0 14px; font-size: 44px; letter-spacing: 6px; color: #ffd75e; }
      #results .dim { margin-top: 16px; opacity: 0.7; font-size: 14px; }
      #res-time, #res-score, #res-hairpins { font-size: 22px; margin: 6px 0; }
    `;
    document.head.appendChild(css);

    this.elTime = this.root.querySelector('#time');
    this.elScore = this.root.querySelector('#score');
    this.elCombo = this.root.querySelector('#combo');
    this.elSpeed = this.root.querySelector('#speed');
    this.elHelp = this.root.querySelector('#help');
    this.elToast = this.root.querySelector('#toast');
    this.elResults = this.root.querySelector('#results');
    this.elResTime = this.root.querySelector('#res-time');
    this.elResScore = this.root.querySelector('#res-score');
    this.elResHairpins = this.root.querySelector('#res-hairpins');
    this.helpVisible = true;
    this._toastTimer = 0;
    this._lastCombo = 1;
  }

  toggleHelp() {
    this.helpVisible = !this.helpVisible;
    this.elHelp.style.display = this.helpVisible ? '' : 'none';
    this.elHelp.style.opacity = this.helpVisible ? '' : '0';
  }

  toast(text, ms = 1200) {
    this.elToast.textContent = text;
    this.elToast.style.opacity = 1;
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => { this.elToast.style.opacity = 0; }, ms);
  }

  fmtTime(ms) {
    const t = Math.max(0, ms);
    const m = Math.floor(t / 60000);
    const s = (t % 60000) / 1000;
    return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
  }

  update(state) {
    // Auto-fade the help panel after 8 s of driving (H toggles it back).
    if (state.timeMs > 8000 && this.helpVisible) {
      this.helpVisible = false;
      this.elHelp.style.opacity = '0';
    }
    this.elTime.textContent = this.fmtTime(state.timeMs);
    this.elScore.textContent = Math.floor(state.score).toLocaleString('en-US');
    // Scale-pop the score when the combo increments.
    if (state.combo > this._lastCombo) {
      this.elScore.classList.remove('pop');
      void this.elScore.offsetWidth; // restart the animation
      this.elScore.classList.add('pop');
    }
    this._lastCombo = state.combo;
    this.elCombo.textContent = state.combo > 1 ? `x${state.combo}` : '';
    this.elSpeed.textContent = Math.round(state.speed * 3.6);
  }

  showResults(state) {
    this.elResTime.textContent = `Time  ${this.fmtTime(state.timeMs)}`;
    this.elResScore.textContent = `Drift score  ${Math.floor(state.score).toLocaleString('en-US')}`;
    this.elResHairpins.textContent = `Hairpins  ${state.hairpins}`;
    this.elResults.classList.remove('hidden');
  }

  hideResults() {
    this.elResults.classList.add('hidden');
    // Bring the help panel back for the next run (timeMs restarts at 0, so the
    // auto-fade would otherwise never re-arm).
    this.helpVisible = true;
    this.elHelp.style.display = '';
    this.elHelp.style.opacity = '';
  }
}