// Keeps the last picture of the game in front of it while something big changes behind (another circuit, other
// weather), then lets the new picture come through slowly.
import { IS_PHONE } from '../phone.js';

const FADE_MS = 650;

export class Crossfade {
  constructor(source) {
    this.source = source;
    this.still = null;
  }

  /** `draw` must draw the game once: its canvas can only be copied straight after that. */
  hold(draw) {
    const { source } = this;
    const k = IS_PHONE ? 0.5 : 1;
    const c = document.createElement('canvas');
    c.className = 'still-picture';
    c.width = Math.max(1, Math.round(source.width * k));
    c.height = Math.max(1, Math.round(source.height * k));
    const g = c.getContext('2d');
    draw();
    g.drawImage(source, 0, 0, c.width, c.height);
    if (this.still) { // the last change has not faded out yet: start from what is on the screen now
      g.globalAlpha = Number(getComputedStyle(this.still).opacity);
      g.drawImage(this.still, 0, 0, c.width, c.height);
      this._drop(this.still);
    }
    source.after(c);
    this.still = c;
  }

  release() {
    const c = this.still;
    if (!c || c.classList.contains('is-leaving')) return;
    c.style.transitionDuration = `${FADE_MS}ms`;
    c.classList.add('is-leaving');
    setTimeout(() => this._drop(c), FADE_MS + 60);
  }

  _drop(c) {
    c.remove();
    c.width = c.height = 0; // hand the memory back at once
    if (this.still === c) this.still = null;
  }
}
