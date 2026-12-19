/**
 * A soft click when the player moves to another tab (Garage, profile, lap boards, design studio).
 * One tiny sound made in code; it has its own audio context so it also works before the engine sound has started.
 */
const TABS = '.g-tab, .pm-tab, .gm-board-tab, .gm-board-mode, #ds-tabs button, [role="tab"]';
let ctx = null;
let volume = 1;

/** 0 to 1.5, the game's master volume. */
export function setUiSoundVolume(v) {
  volume = Math.max(0, Math.min(1.5, Number(v) || 0));
}

export function playTabClick() {
  if (volume <= 0) return;
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    const t = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.09 * volume, t + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    gain.connect(ctx.destination);
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1500, t);
    osc.frequency.exponentialRampToValueAtTime(620, t + 0.05);
    osc.connect(gain);
    osc.start(t);
    osc.stop(t + 0.08);
  } catch { /* no sound on this device */ }
}

/** Clicks on any tab in this page make the sound, but only when the tab was not already the open one. */
export function initTabSounds(root = document) {
  root.addEventListener('click', (e) => {
    const tab = e.target.closest?.(TABS);
    if (!tab || tab.disabled) return;
    if (tab.classList.contains('active') || tab.classList.contains('on') || tab.getAttribute('aria-selected') === 'true') return;
    playTabClick();
  }, true);
}
