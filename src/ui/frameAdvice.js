// Short independent windows: an old slow grid or a single compilation hitch
// must not recommend a downgrade after the actual driving has recovered.
export class FrameAdvice {
  constructor() { this.reset(); }
  reset() {
    this.elapsed = this.frames = this.slow = this.healthy = 0;
    this.warm = 2500;
    this.offered = null;
  }
  sample(ms, graphics) {
    if (!Number.isFinite(ms) || ms <= 0 || ms > 250) return;
    if (this.warm > 0) { this.warm -= ms; return; }
    this.elapsed += ms;
    this.frames++;
    if (this.elapsed < 1000) return;
    const fps = 1000 * this.frames / this.elapsed;
    this.elapsed = this.frames = 0;
    const target = graphics.preset === 'auto' ? Math.min(graphics.target, 1000 / graphics.fastest) : 60;
    const low = fps < target * 0.76;
    this.slow = low ? this.slow + 1 : 0;
    this.healthy = fps >= target * 0.88 ? this.healthy + 1 : 0;
    if (this.healthy >= 2) this.offered = null;
    if (this.slow >= 4 && graphics.preset !== 'lite') {
      const mode = graphics.scale <= 0.8 ? 'lite' : fps < 36 || graphics.scale <= 0.9 ? 'performance' : 'balanced';
      this.offered = { mode, fps: Math.round(fps) };
    }
    return true;
  }
}

// Inline HUD panel, inside the game's rotated coordinate system on phones.
// No modal, forced pause, automatic focus or changes to saved prefs on display.
export function bindFrameAdvice(game) {
  const meter = new FrameAdvice();
  const panel = document.getElementById('fps-advice');
  const apply = document.getElementById('fps-apply');
  const message = document.getElementById('fps-message');
  let dismissed = false;
  let lastPreset = game.graphics.preset;
  function hide() {
    if (!panel.hidden) panel.hidden = true;
    meter.reset();
  }
  function dismiss() {
    dismissed = true;
    hide();
  }
  document.getElementById('fps-keep').onclick = dismiss;
  apply.onclick = () => {
    const mode = meter.offered?.mode;
    if (!mode || panel.hidden || game.graphics.preset !== lastPreset) return;
    dismiss();
    game.graphics.select(game, mode, game.graphics.target);
    game.hud.showToast(`GRAPHICS: ${mode.toUpperCase()} · CHANGE IN GARAGE`, 2.2);
  };
  panel.addEventListener('keydown', e => {
    if (e.key === ' ' || e.key === 'Enter') e.stopPropagation();
    if (e.key === 'Escape') { e.stopPropagation(); dismiss(); }
  });
  return function update(ms) {
    const graphics = game.graphics;
    if (lastPreset !== graphics.preset) { lastPreset = graphics.preset; hide(); }
    if (dismissed || graphics.preset === 'lite') return;
    if (!game.started || game.menuOpen || game._garageOpen || game.customCamera || game.docHidden ||
        game.replay?.active || game._studioFrame || game._switchingTrack || game.pit?.requested ||
        game.race?.inPitLane || ['lights','finished'].includes(game.race?.phase)) {
      hide();
      return;
    }
    if (game.paused) return; // Allow the driver to pause to read and accept.
    if (!meter.sample(ms, graphics)) return;
    if (!meter.offered) { panel.hidden = true; return; }
    const {mode, fps} = meter.offered;
    const name = mode[0].toUpperCase() + mode.slice(1);
    const label = `Use ${name}`;
    if (panel.hidden || apply.textContent !== label) {
      apply.textContent = label;
      panel.hidden = false;
      message.textContent = `${fps} FPS · Lower graphics for smoother driving?`;
    }
  };
}
