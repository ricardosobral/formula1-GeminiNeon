import {
  DataTexture, DoubleSide, LinearFilter, MeshLambertNodeMaterial, RedFormat,
} from 'three/webgpu';
import { float, instanceIndex, positionGeometry, positionLocal, positionWorld, sin, texture, time, vec3 } from 'three/tsl';
import { spruceAtlas } from '../scene/spruceAtlas.js';
import { setGpuForest } from '../scene/spaScenery.js';

// The surveyed terrain mesh has ~33 m cells. Bake soft root contact at 3 m
// instead, so it hugs slopes without floating shadow planes or more draws.
function shadeGround(trees, terrain) {
  const mat = terrain?.material;
  if (!mat?.colorNode) return;
  const size = 1024, scale = 3;
  const shade = new Uint8Array(size * size).fill(255);
  for (const [x, z, k] of trees) {
    const u = x / scale + size / 2 - 0.5, v = z / scale + size / 2 - 0.5;
    const radius = 7.5 * k / scale;
    for (let y = Math.max(0, Math.ceil(v - radius)); y <= Math.min(size - 1, v + radius); y++) {
      for (let i = Math.max(0, Math.ceil(u - radius)); i <= Math.min(size - 1, u + radius); i++) {
        const d = ((u - i) ** 2 + (v - y) ** 2) / (radius * radius);
        if (d < 1) shade[y * size + i] = Math.max(69, shade[y * size + i] * (1 - 0.61 * (1 - d) ** 2));
      }
    }
  }
  const map = new DataTexture(shade, size, size, RedFormat);
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;
  const coords = positionWorld.xz.div(size * scale).add(0.5);
  mat.colorNode = mat.colorNode.mul(texture(map, coords).r);
  mat.addEventListener('dispose', () => map.dispose());
}

function* buildForest(trees, terrain) {
  const { geometry, backdrop, map } = yield* spruceAtlas();
  shadeGround(trees, terrain);
  const material = new MeshLambertNodeMaterial({ map, side: DoubleSide, alphaTest: 0.28, emissive: 0x0d1710 });
  const needles = texture(map);
  material.colorNode = needles.rgb.mul(1.32);
  material.opacityNode = needles.a;
  // Bend the local crown only. Consecutive roadside trees share nearly the same
  // phase, but neighbouring clumps sway at different times.
  const height = positionGeometry.y.div(24).clamp(0, 1);
  const phase = float(instanceIndex).mul(0.17);
  const gust = sin(time.mul(1.06).add(phase)).mul(0.15)
    .add(sin(time.mul(2.37).add(phase.mul(2.8))).mul(0.045));
  material.positionNode = positionLocal.add(vec3(1, 0, 0.43).mul(gust.mul(height).mul(height)));
  return { geometry, backdrop, material };
}

export function installGpuForest() {
  setGpuForest(buildForest);
}
