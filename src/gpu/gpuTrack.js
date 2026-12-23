import { MeshBasicNodeMaterial, MeshStandardNodeMaterial } from 'three/webgpu';
import {
  attribute, dot, floor, fract, materialColor, materialOpacity, materialRoughness,
  mix, positionView, positionWorld, sin, smoothstep, texture, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { setTrackShaders } from '../scene/interlagosWorld.js';

// Copy the classic material properties only: NodeMaterial.copy expects an existing
// node graph. Keep maps, normal scale, render state and weather adjustments intact.
function asNodes(source) {
  const mat = source.isMeshStandardMaterial ? new MeshStandardNodeMaterial() : new MeshBasicNodeMaterial();
  return source.copy.call(mat, source);
}

function hash(p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453));
}

function noise(scale) {
  const p = positionWorld.xz.mul(scale);
  const i = floor(p);
  const f = fract(p);
  const w = f.mul(f).mul(f.mul(-2).add(3));
  return mix(
    mix(hash(i), hash(i.add(vec2(1, 0))), w.x),
    mix(hash(i.add(vec2(0, 1))), hash(i.add(vec2(1, 1))), w.x), w.y,
  );
}

function asphalt(source) {
  const mat = asNodes(source);
  const macro = noise(0.018).mul(0.65).add(noise(0.075).mul(0.35));
  const patch = noise(0.0055);
  const tint = vec3(0.010, 0.008, 0.004).mul(macro.sub(0.5));
  // The shared WebGL map contains two faint, fixed centre tracks. Approximate
  // their original profile in UV space and lift it before applying real wear.
  const u = uv().x;
  const bakedTrack = center => {
    const d = u.sub(center).div(0.085);
    return d.mul(d).negate().exp();
  };
  const baked = bakedTrack(0.41).add(bakedTrack(0.59));
  const road = attribute('roadWear', 'vec3');
  const brake = road.y;
  const surface = smoothstep(0.032, 0.065, u.min(u.oneMinus()));

  // Sample the existing tiled normal map at two unrelated scales. One repeat
  // per lap stretches its grain into narrow scuffs; world projection breaks
  // the repeating ribbon pattern. Both use mip filtering, with a further
  // distance fade on individual grains to keep the horizon quiet at speed.
  const streakUV = vec2(road.x.mul(0.012).add(0.37), road.z);
  const scuff = texture(mat.normalMap, streakUV).r.sub(0.5);
  const near = smoothstep(5, 24, positionView.z.negate()).oneMinus();
  const grain = texture(mat.normalMap, positionWorld.xz.mul(0.089)).g.sub(0.5).mul(near);
  const lateral = road.x.add(macro.sub(0.5).mul(0.38)).abs();
  const path = smoothstep(0.9, 3.1, lateral).oneMinus();
  const wheels = smoothstep(0.09, 0.81, lateral.sub(0.83).abs()).oneMinus();
  const density = path.mul(brake.mul(0.14).add(0.11)).add(wheels.mul(brake.mul(0.12).add(0.12)));
  const rubber = density.mul(scuff.mul(0.86).add(macro.mul(0.38)).add(0.81)).mul(surface);

  const base = materialColor.rgb.mul(macro.mul(0.25).add(0.86)).mul(patch.mul(0.12).add(0.94)).add(tint);
  const aggregate = grain.mul(0.43).mul(surface).add(1);
  mat.colorNode = base.mul(baked.mul(0.37).add(1)).mul(aggregate).mul(rubber.oneMinus());
  mat.roughnessNode = materialRoughness.add(baked.mul(0.16)).add(macro.sub(0.5).mul(0.15))
    .sub(rubber.mul(0.54)).clamp(0.36, 0.98);
  return mat;
}

function grass(source) {
  const mat = asNodes(source);
  const macro = noise(0.0085).mul(0.6).add(noise(0.032).mul(0.4));
  const fine = noise(0.22);
  const mow = sin(positionWorld.x.add(positionWorld.z).mul(0.385)).mul(0.04).add(0.96);
  const dry = smoothstep(0.66, 0.90, macro).mul(0.34);
  const shade = smoothstep(0.12, 0.36, macro).oneMinus().mul(0.28);
  const soil = mix(materialColor.rgb, vec3(0.36, 0.31, 0.18), dry);
  const turf = mix(soil, vec3(0.24, 0.36, 0.15).mul(0.68), shade);
  mat.colorNode = turf.mul(mow).mul(fine.mul(0.26).add(0.86));
  if (source.defines.VERGE) {
    const worn = smoothstep(0.04, fine.mul(0.72).add(0.32), attribute('edgeDistance', 'float')).oneMinus();
    mat.colorNode = mix(mat.colorNode, vec3(0.20, 0.135, 0.065), worn.mul(0.68));
  }
  return mat;
}

// Several fence spans share one material, including both sides of the circuit.
const fences = new WeakMap();
function fence(source) {
  if (fences.has(source)) return fences.get(source);
  const mat = asNodes(source);
  mat.colorNode = texture(mat.map).bias(0.7);
  const fade = smoothstep(25, 125, positionView.z.negate()).mul(0.56).oneMinus();
  mat.opacityNode = materialOpacity.mul(fade);
  fences.set(source, mat);
  return mat;
}

function racingLine(source) {
  const mat = asNodes(source);
  // r172's automatic vertexColors path reads RGB only. The fourth component
  // controls the live ahead-of-car window and corners-only mode.
  mat.vertexColors = false;
  const paint = materialColor.mul(attribute('color', 'vec4'));
  const pebble = noise(26);
  const grit = hash(floor(positionWorld.xz.mul(52)));
  const wear = noise(0.16);
  const rgb = paint.rgb.mul(pebble.mul(0.22).add(0.86)).mul(wear.mul(0.14).add(0.93));
  const pores = smoothstep(0.10, 0.40, pebble.mul(0.75).add(grit.mul(0.25)));
  mat.colorNode = vec4(rgb, paint.a.mul(pores.mul(0.32).add(0.68)).mul(wear.mul(0.12).add(0.88)));
  mat.alphaTest = 0.012;
  mat.roughnessNode = materialRoughness.mul(pebble.mul(0.24).add(0.86)).clamp(0.56, 0.98);
  mat.emissiveNode = rgb.mul(0.36);
  return mat;
}

export function installGpuTrack() {
  setTrackShaders({ asphalt, grass, fence, racingLine });
}
