// Device-specific: URLs override preferences for a single visit. Never write
// a URL override (including a recovery redirect) into a driver's profile.
const KEY = 'gn_renderer_v1';
const FAILED = 'gn_webgpu_failed_v1';
const modes = ['auto','webgpu','webgl'];
export function rendererUrl(href, mode = 'auto', failed = false) {
  const url = new URL(href);
  url.searchParams.delete('renderer');
  url.searchParams.delete('gpuFallback');
  if (mode === 'webgpu' || mode === 'webgl') url.searchParams.set('renderer', mode);
  if (failed) url.searchParams.set('gpuFallback', '1');
  return url.href;
}

export function preference(href) {
  const params = new URL(href).searchParams;
  const override = params.get('renderer');
  if (modes.includes(override)) return override;
  // The diagnostic profiler uses WebGL-specific timing functions.
  if (params.get('profile') === '1') return 'webgl';
  try {
    const saved = localStorage.getItem(KEY);
    if (modes.includes(saved)) return saved;
  } catch { /* storage optional */ }
  return 'auto';
}

export function gpuFailure() {
  try { sessionStorage.setItem(FAILED, '1'); } catch { /* recovery URL still works */ }
}

export function wantsWebGPU(href, supported) {
  if (!supported || new URL(href).searchParams.has('gpuFallback')) return false;
  const mode = preference(href);
  if (mode === 'auto') {
    try { return !sessionStorage.getItem(FAILED); } catch { return true; }
  }
  return mode === 'webgpu';
}

export async function chooseRenderer(url, supported, load) {
  if (!wantsWebGPU(url, supported)) {
    return {fallback: new URL(url).searchParams.has('gpuFallback') || preference(url) !== 'webgl'};
  }
  try {
    const gpu = await load();
    if (gpu.renderer.backend.isWebGPUBackend) return {gpu};
  } catch (err) {
    console.warn('WebGPU could not start. Using WebGL.', err);
  }
  gpuFailure();
  return {fallback:true};
}

export function renderChoice(game) {
  const active = !!game.gpu;
  const locked = game.started || game._mpActive;
  const current = preference(location.href);
  document.getElementById('graphics-backend').textContent = active ? 'WebGPU' : game.gpuFallback ? 'WebGL · fallback' : 'WebGL';
  document.getElementById('perf-backend').textContent = active ? 'WebGPU' : 'WebGL';
  document.getElementById('graphics-reload').textContent = locked
    ? 'Return home and leave online play to switch renderer.'
    : !navigator.gpu ? 'WebGPU is unavailable in this browser. Auto uses WebGL.'
    : game.gpuFallback ? 'WebGPU did not start. Select WebGPU to retry.'
    : 'Auto prefers WebGPU. Switching reloads the game and saves your choice on this device.';
  for (const button of document.querySelectorAll('#graphics-switch button')) {
    const mode = button.dataset.val;
    button.disabled = locked || (mode === 'webgpu' && !navigator.gpu);
    button.classList.toggle('active', current === mode);
    button.setAttribute('aria-pressed', String(current === mode));
    button.onclick = () => {
      if (game.started || game._mpActive) return;
      try { sessionStorage.removeItem(FAILED); } catch { /* storage optional */ }
      let href = rendererUrl(location.href);
      try { localStorage.setItem(KEY, mode); } catch { href = rendererUrl(location.href, mode); }
      if (location.href === href) location.reload();
      else location.assign(href);
    };
  }
}
