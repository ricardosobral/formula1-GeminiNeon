// Renderer selection belongs to this URL, not to the driver's cloud profile.
export function rendererUrl(href, gpu, failed = false) {
  const url = new URL(href);
  url.searchParams.delete('renderer');
  url.searchParams.delete('gpuFallback');
  if (gpu) url.searchParams.set('renderer', 'webgpu');
  if (failed) url.searchParams.set('gpuFallback', '1');
  return url.href;
}

export async function chooseRenderer(url, supported, load) {
  const params = new URL(url).searchParams;
  if (params.get('renderer') !== 'webgpu') return { fallback: params.has('gpuFallback') };
  if (!supported) return { fallback: true };
  try {
    const gpu = await load();
    if (gpu.renderer.backend.isWebGPUBackend) return {gpu};
  } catch (err) {
    console.warn('WebGPU could not start. Using WebGL.', err);
  }
  return { fallback: true };
}

export function renderChoice(game) {
  const active = !!game.gpu;
  const toggle = document.getElementById('graphics-switch');
  const label = document.getElementById('graphics-backend');
  label.textContent = active ? 'WebGPU · Experimental' : game.gpuFallback ? 'WebGL · WebGPU unavailable' : 'WebGL';
  document.getElementById('perf-backend').textContent = active ? 'WebGPU' : 'WebGL';
  toggle.disabled = game.started || game._mpActive || (!active && !navigator.gpu);
  toggle.textContent = active ? 'Use WebGL' : 'Try WebGPU';
  document.getElementById('graphics-reload').textContent = game.started || game._mpActive
    ? 'Return to Home and leave online play to switch renderer.'
    : !active && !navigator.gpu ? 'WebGPU requires a compatible browser and device on HTTPS or localhost.'
    : 'Switching reloads the game. The choice stays in this link only.';
  toggle.onclick = () => {
    if (!game.started && !game._mpActive) location.assign(rendererUrl(location.href, !active));
  };
}
