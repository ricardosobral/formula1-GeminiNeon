/**
 * Full screen: the game covers the whole screen, without the browser's bars.
 *
 * Any button with the class `fs-toggle` switches it; its <span> (or the button itself) is relabelled to say what
 * a press will do. Alt+Enter does the same from the keyboard. Where the browser cannot do it (iPhone Safari),
 * the buttons are hidden.
 *
 * In browsers that support the Keyboard Lock API (Chrome, Edge, Brave), Escape is locked while in full screen so
 * tapping Esc opens/closes in-game menus on the first press instead of leaving full screen; holding Esc (or
 * pressing Alt+Enter / Exit Full Screen) still exits full screen.
 */
const root = document.documentElement;
const request = root.requestFullscreen || root.webkitRequestFullscreen;
const leave = document.exitFullscreen || document.webkitExitFullscreen;
const isFull = () => Boolean(document.fullscreenElement || document.webkitFullscreenElement);

function lockEscape() {
  try {
    navigator.keyboard?.lock?.(['Escape'])?.catch?.(() => {});
  } catch { /* unsupported or blocked */ }
}

function unlockEscape() {
  try {
    navigator.keyboard?.unlock?.();
  } catch { /* unsupported */ }
}

export function toggleFullscreen() {
  if (!request) return;
  try {
    if (isFull()) {
      unlockEscape();
      leave.call(document)?.catch?.(() => {});
    } else {
      const done = request.call(root, { navigationUI: 'hide' });
      done?.then?.(() => { if (isFull()) lockEscape(); })?.catch?.(() => {});
    }
  } catch { /* nothing to do */ }
}

export function initFullscreen() {
  const buttons = [...document.querySelectorAll('.fs-toggle')];
  if (!request) {
    for (const b of buttons) b.style.display = 'none';
    return;
  }
  const sync = () => {
    const full = isFull();
    if (full) lockEscape();
    else unlockEscape();
    const text = full ? 'EXIT FULL SCREEN' : 'FULL SCREEN';
    for (const b of buttons) (b.querySelector('span') || b).textContent = text;
  };
  for (const b of buttons) b.addEventListener('click', () => { toggleFullscreen(); b.blur(); });
  document.addEventListener('fullscreenchange', sync);
  document.addEventListener('webkitfullscreenchange', sync);
  window.addEventListener('keydown', (e) => {
    if (e.altKey && e.key === 'Enter' && !e.repeat) { e.preventDefault(); toggleFullscreen(); }
  });
  sync();
}
