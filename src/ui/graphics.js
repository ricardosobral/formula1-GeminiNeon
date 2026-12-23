import { addMirrorCar, MIRROR_LAYER } from '../car/mirrorCar.js';
import { renderChoice } from './rendererChoice.js';
// Device-local: a phone and a desktop sharing an account should not share a resolution.
const KEY = 'gn_graphics_v1';
const presets = ['auto', 'lite', 'performance', 'balanced', 'quality', 'ultra'];
const targets = [60, 90, 120];

// Rolling 30 seconds at up to 240 Hz. Sort a reusable copy once a second, not in the HUD loop.
export class FrameStats {
  constructor() {
    this.frames = new Float64Array(7200);
    this.sorted = new Float64Array(this.frames.length);
    this.reset();
  }
  reset() {
    this.head = this.count = this.duration = this.since = this.hitches = 0;
    this.p50 = this.p95 = this.p99 = 0;
  }
  record(ms) {
    const a = this.frames;
    while (this.count && (this.count === a.length || this.duration + ms > 30000)) {
      const removed = a[(this.head - this.count + a.length) % a.length];
      this.duration -= removed;
      if (removed > 33.34) this.hitches--;
      this.count--;
    }
    a[this.head] = ms;
    this.head = (this.head + 1) % a.length;
    this.count++;
    this.duration += ms;
    if (ms > 33.34) this.hitches++;
    this.since += ms;
    if (this.since < 1000 && this.count !== 1) return;
    this.since = 0;
    const sorted = this.sorted.subarray(0, this.count);
    for (let i = 0; i < this.count; i++) sorted[i] = a[(this.head - 1 - i + a.length) % a.length];
    sorted.sort();
    this.p50 = sorted[Math.ceil(this.count * 0.50) - 1];
    this.p95 = sorted[Math.ceil(this.count * 0.95) - 1];
    this.p99 = sorted[Math.ceil(this.count * 0.99) - 1];
  }
}

export class Graphics {
  constructor() {
    this.stats = new FrameStats();
    let saved;
    try { saved = JSON.parse(localStorage.getItem(KEY)); } catch { /* storage optional */ }
    this.setMotionDefaults(saved);
    this.configure(saved?.preset, saved?.target);
  }
  setMotionDefaults(saved) {
    const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this.motionBlur = typeof saved?.motionBlur === 'boolean' ? saved.motionBlur : !reduced;
    this.motion = Number.isFinite(saved?.motion) ? Math.max(0, Math.min(1, saved.motion)) : reduced ? 0 : 1;
  }
  get detail() {
    if (this.scale <= 0.8 || this.preset === 'performance') return 0;
    if (this.preset === 'ultra') return 3;
    return this.preset === 'quality' ? 2 : 1;
  }
  configure(preset, target) {
    this.preset = presets.includes(preset) ? preset : 'auto';
    this.target = targets.includes(target) ? target : 60;
    this.scale = this.preset === 'lite' ? 0.65 : this.preset === 'performance' ? 0.8 : this.preset === 'balanced' ? 0.9 : 1;
    this.stats.reset();
    this.slow = this.stable = this.warm = 0;
    this.thirtyMs = this.recoveryMs = 0;
    this.fixedCadence = false;
    this.fastest = 1000 / 60;
    this.suspended = true;
  }
  // Don't chase a 120 Hz target on a 60 Hz display. Never react to a single stall.
  sample(ms, racing, rain = 0) {
    if (!racing || this.suspended) {
      this.suspended = !racing;
      this.slow = this.stable = this.thirtyMs = this.recoveryMs = 0;
      this.fixedCadence = false;
      return false;
    }
    this.stats.record(ms);
    // A stable 33.3 ms cadence that survives a lighter render path may be
    // the browser/display clock. Flag the observation, not a presumed cause.
    const near30 = Math.abs(ms - 1000 / 30) < 1.25;
    this.thirtyMs = Math.max(0, this.thirtyMs + (near30 ? ms : -4 * ms));
    if (this.fixedCadence) {
      this.recoveryMs = near30 ? Math.max(0, this.recoveryMs - ms) : this.recoveryMs + ms;
      if (this.recoveryMs < 1000) return false;
      this.fixedCadence = false;
      this.thirtyMs = this.recoveryMs = 0;
    }
    if (this.thirtyMs >= 7500 && this.scale < 1) {
      this.fixedCadence = true;
      this.slow = this.stable = 0;
      // A regular 30 Hz cadence can also mean missing every other refresh.
      // Keep the lighter effects until we actually measure recovery.
      return false;
    }
    if (this.preset === 'lite' || this.preset === 'performance' || ms > 100) return false;
    if (this.preset !== 'auto') {
      // Wet grids can saturate fill rate while several spray plumes overlap.
      // Shed the expensive reflection and refraction paths before lights out.
      // Don't touch saved preferences or oscillate around the threshold.
      this.slow = Math.max(0, this.slow + (ms >= (rain ? 24 : 28) ? ms : -ms * 2));
      this.stable = Math.max(0, this.stable + (ms < 18 ? ms : -ms * 8));
      const normal = this.preset === 'balanced' ? 0.9 : 1;
      if (this.scale === normal && this.slow >= (rain ? 950 : 2000)) this.scale = 0.8;
      else if (this.scale < normal && this.stable >= 15000) this.scale = normal;
      else return false;
      this.slow = this.stable = 0;
      return true;
    }
    this.fastest = Math.min(this.fastest, ms);
    const budget = Math.max(1000 / this.target, this.fastest);
    if (this.warm > 0) { this.warm -= ms; return false; }
    this.slow = Math.max(0, this.slow + (ms > budget * 1.15 ? ms : -ms * 0.65));
    this.stable = ms < budget * 1.06 ? this.stable + ms : Math.max(0, this.stable - 8 * ms);
    const step = this.slow >= (rain ? 950 : 1800) && this.scale > 0.7 ? (rain && this.scale === 1 && ms >= 28 ? -2 : -1) : this.stable >= 10000 && this.scale < 1 ? 1 : 0;
    if (!step) return false;
    this.scale = Math.round(this.scale * 10 + step) / 10;
    this.warm = 3500;
    this.slow = this.stable = 0;
    return true;
  }
  // Exclude small detail from the 160x80 mirror. Main camera retains all layers.
  tagWorld(world, textures) {
    world.traverse(o => {
      if (!o.isMesh) return;
      const map = o.material?.map;
      if (map && (map === textures.crowdMap || map === textures.fenceMap || map === textures.brakingRubberMap)) o.layers.set(1);
      if (o.name === 'spa-forest-0' || (map && map === textures.foliageMap)) o.layers.set(2);
      if (o.name === 'spa-forest-1') o.layers.set(1);
    });
  }
  syncDetail(game) {
    const quality = this.detail >= 2;
    if (quality) game.camera.layers.enable(4);
    else game.camera.layers.disable(4);
    if (!game.gpu) return;
    game.gradePass.uniforms.uQuality.value = Number(quality);
    if (quality && game.world && !game.world.userData.grassBuilt) {
      game.gpu.addGpuGrass(game);
      game.world.userData.grassBuilt = true;
    }
  }
  apply(game) {
    this.syncDetail(game);
    const fast = this.scale <= 0.8;
    this.nativeRatio ??= game.renderer.getPixelRatio();
    const ratio = this.nativeRatio * this.scale;
    // Keep the WebGPU shadow attachment stable across live preset switches.
    // r172 retains bindings to it in the already-compiled material pipelines.
    // The final optical shader used to run at full Retina resolution even
    // after dropping scene detail. Scale the canvas too; the HUD is HTML.
    if (game.renderer.getPixelRatio() !== ratio) game.renderer.setPixelRatio(ratio);
    game.composer.setPixelRatio(ratio);
    game.bloomPass.setSize(Math.max(1, Math.floor(game.viewportW / 2)), Math.max(1, Math.floor(game.viewportH / 2)));
    if (game.replay?.active) game.replay.prevBloomEnabled = !fast;
    else game.bloomPass.enabled = !fast;
    game.gradePass.uniforms.uBloomOn.value = game.bloomPass.enabled ? 1 : 0;
    game.gradePass.uniforms.uFast.value = game.gpu ? Number(fast) : fast;
    game.mirrorCam.layers.set(0);
    game.mirrorCam.layers.enable(MIRROR_LAYER);
    if (this.detail >= 2) game.mirrorCam.layers.enable(1);
    if (!fast && this.scale >= 0.9) game.mirrorCam.layers.enable(2);
    game._garageFreezeDirty = true;
  }
  // Use the existing live race window, never a frozen Garage frame or a synthetic scene.
  recommendation() {
    const { duration, count, p50, p95 } = this.stats;
    if (duration < 10000 || count < 100) return 'Drive for at least 10 seconds in typical traffic, then check again.';
    // Don't recommend dropping detail just because a display can't reach 120 Hz.
    const budget = this.preset === 'auto' ? Math.max(1000 / this.target, this.fastest) : 1000 / 60;
    let mode = this.preset;
    if (this.scale < 0.8) mode = this.preset === 'lite' || p50 > budget * 1.4 ? 'lite' : 'auto';
    else if (this.detail === 0 || p50 > budget * 1.4) mode = 'performance';
    else if (p50 > budget * 1.1 || p95 > budget * 1.5) mode = this.detail >= 2 ? 'balanced' : 'auto';
    const label = mode[0].toUpperCase() + mode.slice(1);
    return `${Math.round(duration / 1000)} s driving · median ${Math.round(1000 / p50)} FPS · p95 ${p95.toFixed(1)} ms. Recommended: ${label}.`;
  }
  save() {
    const { preset, target, motionBlur, motion } = this;
    try { localStorage.setItem(KEY, JSON.stringify({ preset, target, motionBlur, motion })); } catch { /* private browsing */ }
  }
  reset(game) {
    this.setMotionDefaults();
    this.select(game, 'auto', 60);
  }
  select(game, preset, target) {
    this.configure(preset, target);
    this.save();
    this.apply(game);
    this.sync(game);
  }
  sync(game) {
    renderChoice(game);
    document.getElementById('graphics-blur').checked = this.motionBlur;
    document.getElementById('graphics-motion').value = this.motion;
    this.showMotion();
    document.getElementById('graphics-result').textContent = 'Uses up to 30 seconds of recent driving. No settings change.';
    document.getElementById('quality-note').textContent = game.gpu
      ? 'Soft paint highlights, contact shading and trackside grass.'
      : 'Detailed foliage, mirrors and lighting. Reduces load if FPS stays low.';
    for (const [id, value] of [['graphics-mode', this.preset], ['graphics-target', this.target]]) {
      game._syncPillGroup(id, value);
      for (const button of document.querySelectorAll(`#${id} button`)) {
        button.setAttribute('aria-pressed', String(button.dataset.val === String(value)));
        button.disabled = id === 'graphics-target' && this.preset !== 'auto';
      }
    }
    const rt = game.composer.renderTarget1;
    document.getElementById('graphics-resolution').textContent = `${Math.floor(rt.width)} × ${Math.floor(rt.height)} · ${Math.round(this.scale * 100)}%`;
  }
  showMotion() {
    const percent = `${Math.round(this.motion * 100)}%`;
    document.getElementById('graphics-motion-value').textContent = percent;
    document.getElementById('graphics-motion').setAttribute('aria-valuetext', percent);
  }
  bind(game) {
    document.getElementById('graphics-check').onclick = () => {
      document.getElementById('graphics-result').textContent = this.recommendation();
    };
    document.getElementById('graphics-blur').onchange = e => {
      this.motionBlur = e.target.checked;
      this.save();
    };
    const slider = document.getElementById('graphics-motion');
    slider.oninput = () => {
      this.motion = slider.valueAsNumber;
      this.showMotion();
    };
    slider.onchange = () => this.save();
    for (const {model} of game.ai.cars) addMirrorCar(model);
    game._bindPillGroup('graphics-mode', mode => this.select(game, mode, this.target));
    game._bindPillGroup('graphics-target', fps => this.select(game, this.preset, Number(fps)));
    this.apply(game);
    this.sync(game);
  }
}
