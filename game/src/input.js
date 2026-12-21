// Keyboard input: W throttle, S brake/reverse, A/D or arrows steer,
// Space handbrake, R reset, H hide help.

export class Input {
  constructor() {
    this.keys = new Set();
    this.steerTarget = 0;
    this._onKeyDown = (e) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);
    };
    this._onKeyUp = (e) => this.keys.delete(e.code);
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
  }

  get throttle() { return this.keys.has('KeyW') || this.keys.has('ArrowUp'); }
  get brake() { return this.keys.has('KeyS') || this.keys.has('ArrowDown'); }
  get handbrake() { return this.keys.has('Space'); }

  sample() {
    // Heading grows on LEFT turns (right = forward x up = -x at +z), so A=+1.
    let t = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) t += 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) t -= 1;
    this.steerTarget = t;
    return {
      throttle: this.throttle,
      brake: this.brake,
      handbrake: this.handbrake,
      steerTarget: this.steerTarget,
    };
  }
}