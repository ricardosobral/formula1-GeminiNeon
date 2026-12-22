import {
  Box3, DoubleSide, Float32BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry,
  LOD, Mesh, MeshBasicNodeMaterial, Object3D, Sphere, Vector3,
} from 'three/webgpu';
import { attribute, cameraPosition, mix, positionGeometry, smoothstep, time, varying, vec3 } from 'three/tsl';
import { isInMonzaOpenChicane } from '../track/monzaChicane.js';
import { isInPitWrapSpan, resolvePitConfig } from '../track/pitLanePath.js';

const FAR = 38;
const LAYER = 4;

function bladeMaterial() {
  const mat = new MeshBasicNodeMaterial({ side: DoubleSide });
  const root = attribute('grassRoot', 'vec4');
  const tip = positionGeometry.y;
  const fade = smoothstep(15, FAR, cameraPosition.sub(root.xyz).length()).oneMinus();
  const gust = time.mul(2.2).add(root.x.mul(0.71)).add(root.z.mul(0.39)).sin();
  const shape = positionGeometry.mul(vec3(1, 0.085, 1)).add(vec3(gust.mul(tip).mul(0.012), 0, 0));
  // Collapse each blade to its root without transparent sorting or alpha tests.
  mat.positionNode = root.xyz.add(shape.mul(root.w).mul(fade));
  mat.colorNode = varying(mix(vec3(0.035, 0.061, 0.011), vec3(0.22, 0.31, 0.062), tip).mul(root.w));
  return mat;
}

// The CPU culls whole sections, including both shoulders, before submitting
// their instances. The vertex fade reaches zero before the LOD switches.
function addSection(world, material, roots) {
  const geo = new InstancedBufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute([
    -0.045, 0, 0, -0.022, 0, 0, -0.063, 0.86, 0.012,
    0, 0, -0.018, 0, 0, 0.008, 0.014, 1, -0.012,
    0.014, 0, -0.012, 0.037, 0, 0.012, 0.059, 0.77, 0.019,
    -0.019, 0, 0.025, -0.002, 0, 0.008, -0.004, 0.71, 0.048,
  ], 3));
  const attr = new InstancedBufferAttribute(new Float32Array(roots), 4);
  geo.setAttribute('grassRoot', attr);
  geo.instanceCount = attr.count;
  geo.boundingSphere = new Box3().setFromBufferAttribute(attr).getBoundingSphere(new Sphere());
  geo.boundingSphere.radius += 0.2;
  const lod = new LOD();
  lod.position.copy(geo.boundingSphere.center);
  lod.layers.set(LAYER);
  const mesh = new Mesh(geo, material);
  mesh.name = 'gpu-verge-blades';
  mesh.layers.set(LAYER);
  mesh.position.copy(lod.position).negate(); // roots are already in world coordinates
  lod.addLevel(mesh, 0);
  lod.addLevel(new Object3D(), geo.boundingSphere.radius + FAR);
  world.add(lod);
}

export function addGpuGrass({ world, track }) {
  if (track.theme?.streetBarrierPad || track.id === 'monaco') return;
  // buildStripMesh marks the road-facing edge with zero distance on the
  // drivable strips only. Anchor directly to their triangles, not an ideal
  // spline: even small elevation differences would leave blades floating.
  const strips = world.children.map(o => o.geometry?.attributes).filter(a =>
    a?.edgeDistance && (a.edgeDistance.getX(0) === 0) !== (a.edgeDistance.getX(1) === 0));
  if (!strips.length) return;
  const material = bladeMaterial();
  const pit = resolvePitConfig(track);
  const length = track.totalLength;
  const count = strips[0].position.count / 2;
  const step = length / count;
  const root = new Vector3(), b = new Vector3(), c = new Vector3();
  let seed = Math.round(length * 100);
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let start = 0; start < count; start += 20) {
    const roots = [];
    for (const { position, edgeDistance } of strips) {
      const side = edgeDistance.getX(0) === 0 ? 1 : -1;
      for (let i = start; i < Math.min(start + 20, count); i++) {
        const s = (i + 0.5) * step;
        if (side === pit.side && isInPitWrapSpan(s, pit.ribbonStartS - 15, pit.exitRibbonEndS + 15)) continue;
        if (isInMonzaOpenChicane(track, s - step) || isInMonzaOpenChicane(track, s + step)) continue;
        // Painted runoff and gravel share track.gravel. Leave the entire
        // section clear, including a margin for the ends of tapered beds.
        if (track.gravel.some(g => g.side === side && isInPitWrapSpan(s, g.start - step, g.end + step))) continue;
        const a = i * 2, next = ((i + 1) % count) * 2;
        const outer = side === 1 ? 1 : 0;
        const width = Math.min(edgeDistance.getX(a + outer), edgeDistance.getX(next + outer));
        if (width < 5) continue;
        for (let j = 0; j < step * 2.5; j++) {
          const along = rand();
          const across = (0.48 + rand() ** 2 * 2.4) / width;
          const t = side === 1 ? across : 1 - across;
          const first = t + along <= 1;
          // Strip indices are (a,b,c), (b,d,c). Barycentric interpolation
          // keeps the roots on the rendered surface, including camber.
          root.fromBufferAttribute(position, first ? a : next + 1).multiplyScalar(Math.abs(1 - along - t));
          root.addScaledVector(b.fromBufferAttribute(position, a + 1), first ? t : 1 - along);
          root.addScaledVector(c.fromBufferAttribute(position, next), first ? along : 1 - t);
          roots.push(root.x, root.y - 0.005, root.z, 0.68 + rand() * 0.57);
        }
      }
    }
    if (roots.length) addSection(world, material, roots);
  }
}
