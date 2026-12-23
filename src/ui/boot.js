const stages = ['Loading circuit', 'Starting renderer', 'Building grid', 'Compiling shaders', 'Ready'];

// The actual selected circuit, sampled once from the already-loaded definition.
export function bootCircuit(entry, samples) {
  const screen = document.getElementById('gpu-loading');
  if (!screen) return;
  screen.querySelector('.boot-distance').textContent = `${entry.lengthKm}  /  ${entry.turns} turns`;
  screen.querySelector('.boot-track').textContent = entry.shortName;
  if (!samples?.length) return;
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (const [x,,z] of samples) {
    left = Math.min(x,left); right = Math.max(x,right);
    top = Math.min(z,top); bottom = Math.max(z,bottom);
  }
  const scale = Math.min(132/(right-left || 1), 72/(bottom-top || 1));
  const stride = Math.max(1,Math.floor(samples.length/300));
  let path = '';
  for (let i=0; i<samples.length; i+=stride) {
    const [x,,z] = samples[i];
    path += `${i ? 'L' : 'M'}${(70+(x-(left+right)/2)*scale).toFixed(1)} ${(40+(z-(top+bottom)/2)*scale).toFixed(1)}`;
  }
  screen.querySelector('#boot-route').setAttribute('d',path+'Z');
}

export function bootStage(stage, renderer, track) {
  const screen = document.getElementById('gpu-loading');
  if (!screen) return;
  screen.dataset.stage = stage;
  screen.querySelector('.boot-step').textContent = stages[stage-1];
  screen.querySelector('.boot-count').textContent = `0${stage} / 05`;
  screen.querySelector('progress').value = stage;
  if (renderer) screen.querySelector('.boot-renderer').textContent = renderer;
  if (track) screen.querySelector('.boot-track').textContent = track;
}

export function abortBoot() {
  document.getElementById('game-stage')?.removeAttribute('inert');
  document.getElementById('gpu-loading')?.remove();
}

export function finishBoot() {
  const screen = document.getElementById('gpu-loading');
  if (!screen?.animate || !window.matchMedia('(prefers-reduced-motion: no-preference)').matches) {
    abortBoot();
    return;
  }
  document.getElementById('game-stage')?.removeAttribute('inert');
  screen.inert = true;
  screen.style.pointerEvents = 'none';
  // Reveal the live track underneath; never hold the first playable frame.
  const fade = screen.animate([{opacity:1, transform:'scale(1)'},
    {opacity:0, transform:'scale(1.065)'}], { duration:340, easing:'cubic-bezier(.45,0,.25,1)' });
  fade.onfinish = fade.oncancel = () => screen.remove();
}
