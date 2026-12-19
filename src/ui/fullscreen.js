/**
 * Full screen: the game covers the whole screen, without the browser's bars.
 *
 * Any button with the class `fs-toggle` switches it; its <span> (or the button itself) is relabelled to say what
 * a press will do. Alt+Enter does the same from the keyboard. Where the browser cannot do it (iPhone Safari),
 * the buttons are hidden.
 */
const root = document.documentElement;
const request = root.requestFullscreen || root.webkitRequestFullscreen;
const leave = document.exitFullscreen || document.webkitExitFullscreen;
const isFull = () => Boolean(document.fullscreenElement || document.webkitFullscreenElement);

export function toggleFullscreen() {
  if (!request) return;
  try {
    const done = isFull() ? leave.call(document) : request.call(root, { navigationUI: 'hide' });
    done?.catch?.(() => {}); // (refused: not from a key or click, or blocked by the browser)
  } catch { /* nothing to do */ }
}

export function initFullscreen() {
  const buttons = [...document.querySelectorAll('.fs-toggle')];
  if (!request) {
    for (const b of buttons) b.style.display = 'none';
    return;
  }
  const label = () => {
    const text = isFull() ? 'EXIT FULL SCREEN' : 'FULL SCREEN';
    for (const b of buttons) (b.querySelector('span') || b).textContent = text;
  };
  for (const b of buttons) b.addEventListener('click', () => { toggleFullscreen(); b.blur(); });
  document.addEventListener('fullscreenchange', label);
  document.addEventListener('webkitfullscreenchange', label);
  window.addEventListener('keydown', (e) => {
    if (e.altKey && e.key === 'Enter' && !e.repeat) { e.preventDefault(); toggleFullscreen(); }
  });
  label();
}
