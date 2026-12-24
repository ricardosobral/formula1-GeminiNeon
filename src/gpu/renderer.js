// This whole module, including Three's node library, is lazy-loaded only when the browser is going to try WebGPU.
import { WebGPURenderer, PMREMGenerator, RenderTarget } from 'three/webgpu';
import { createGpuComposer } from './gpuComposer.js';
import { installGpuSky } from './gpuSky.js';
import { installGpuTrack } from './gpuTrack.js';
import { installGpuForest } from './gpuForest.js';
import { addGpuGrass } from './gpuGrass.js';
import { installGpuCar, coatSurface } from './gpuCar.js';

export async function prepareWebGPU(canvas) {
  // Keep the real canvas unclaimed until init succeeds. Three can internally
  // select WebGL2; in that case we want our original, tested WebGL pipeline.
  const candidate = canvas.cloneNode(false);
  const renderer = new WebGPURenderer({canvas: candidate, powerPreference: 'high-performance', alpha: false});
  let timer;
  try {
    await Promise.race([
      renderer.init(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('WebGPU init timed out')), 8000);
      }),
    ]);
  } catch (err) {
    clearTimeout(timer);
    try { renderer.dispose(); } catch {}
    throw err;
  }
  clearTimeout(timer);
  if (!renderer.backend.isWebGPUBackend) {
    renderer.dispose();
    throw new Error('No native WebGPU adapter');
  }
  return {
    renderer, coatSurface, createGpuComposer, RenderTarget, PMREMGenerator, addGpuGrass,
    activate() {
      installGpuForest();
      installGpuCar();
      installGpuTrack();
      installGpuSky();
      canvas.replaceWith(candidate);
    },
  };
}
