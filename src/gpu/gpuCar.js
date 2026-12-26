// Only imported by the WebGPU boot path. Geometry and animation stay in the car modules.
import { MeshPhysicalNodeMaterial, NodeMaterial } from 'three/webgpu';
import {
  Fn, If, output, normalGeometry, normalView, positionView, vec2,
  attribute, cameraProjectionMatrix, dot, float, floor, fract, fwidth, materialColor, mix, modelViewMatrix,
  positionGeometry, select, sin, smoothstep, texture, uniform, varying, vec3, vec4,
} from 'three/tsl';
import { setHelmetMaterialFactory } from '../car/carModel.js';
import { setTrailMaterialFactory } from '../car/modeFx.js';

export function installGpuCar() {
  setTrailMaterialFactory(trailMaterial);
  setHelmetMaterialFactory(helmetMaterial);
}

function trailMaterial(options, uniforms) {
  const mat = new NodeMaterial();
  mat.setValues(options);
  mat.forceSinglePass = true;
  // ModeFx.update writes .value directly on the nodes, just like ShaderMaterial uniforms.
  for (const key in uniforms) uniforms[key] = uniform(uniforms[key].value);
  const { uAeroFlow, uBoostFlow, uAero, uBoost, uOvertake, uReplay } = uniforms;
  const lane = attribute('aLane', 'vec4'), size = attribute('aSize', 'vec2');
  const u = positionGeometry.y, alongStrip = u.mul(size.x);
  const aero = lane.z.lessThan(0.5), dash = lane.z.lessThan(1.5);
  const z = select(aero,
    mix(5.4, size.x.add(7).negate(), uAeroFlow.add(lane.w).fract()).add(alongStrip),
    select(dash, mix(9, -9, uBoostFlow.add(lane.w).fract()).add(alongStrip),
      float(-2.55).sub(alongStrip.mul(uBoost))));
  const fade = select(aero,
    smoothstep(3, 5.4, z).oneMinus().mul(smoothstep(-7, -3, z)).mul(u.mul(3.14159).sin()),
    select(dash,
      smoothstep(5, 9, z).oneMinus().mul(smoothstep(-9, -5, z)).mul(u.oneMinus()).mul(smoothstep(0, 0.12, u)),
      u.oneMinus().pow2().mul(uBoostFlow.mul(37.699).sub(u.mul(16)).add(lane.w.mul(6)).sin().mul(0.18).add(0.82))));

  function lanePoint(at) {
    const wing = smoothstep(-1.9, 0.6, at).oneMinus();
    const x = lane.x.sub(lane.x.sign().mul(0.4).mul(wing));
    const y = mix(mix(lane.y, 0.68, smoothstep(1.9, 5.4, at)), lane.y.add(0.22), wing);
    return select(aero, vec3(x, y, at), vec3(lane.xy, at));
  }
  const mv = modelViewMatrix.mul(vec4(lanePoint(z), 1));
  const along = modelViewMatrix.mul(vec4(lanePoint(z.sub(0.05)).sub(lanePoint(z.add(0.05))), 0)).xyz;
  const side = along.cross(mv.xyz).add(vec3(0, 1e-5, 0)).normalize();
  const distance = mv.z.negate();
  const width = size.y.max(distance.mul(0.0011));
  mat.vertexNode = cameraProjectionMatrix.mul(vec4(mv.xyz.add(side.mul(positionGeometry.x).mul(width)), mv.w));

  const glow = varying(fade.mul(select(aero, uAero, uBoost)).mul(smoothstep(0.6, 2.6, distance)));
  const core = varying(positionGeometry.x).abs().oneMinus();
  const green = mix(vec3(0.02, 0.95, 0.42), vec3(0.55, 1, 0.75), core.pow2());
  const blue = mix(vec3(0.02, 0.42, 1), vec3(0.45, 0.90, 1), core.pow2());
  const color = select(varying(lane.z).lessThan(0.5), green.mul(0.95),
    mix(blue, vec3(0.62, 0.88, 1), uOvertake.mul(0.6)).mul(1.3));
  mat.fragmentNode = vec4(mix(color, color.min(1).pow(2.2), uReplay), glow.mul(core).mul(0.72));
  return mat;
}

function helmetMaterial(options, u) {
  const mat = new MeshPhysicalNodeMaterial(options);
  if (!options.map || !u.uHelmetMask.value) return mat;
  const pattern = u.uHelmetPattern = uniform(0);
  const base = uniform(u.uHelmetBase.value), pin = uniform(u.uHelmetPin.value);
  const a = uniform(u.uHelmetA.value), b = uniform(u.uHelmetB.value);
  const ink = vec3(0.006, 0.007, 0.009);
  const h = positionGeometry.y.add(0.113).div(0.001007);
  const lat = positionGeometry.x.abs().div(0.001007);
  // Derivative-smoothed paint edges in shell millimetres, as in the WebGL map fragment.
  function paint(start, coord, bands) {
    const w = fwidth(coord).max(1e-4).mul(0.75);
    const edge = at => smoothstep(float(at).sub(w), float(at).add(w), coord);
    return bands.reduce((c, [lo, hi, color]) => mix(c, color, edge(lo).sub(edge(hi))), start);
  }
  const bands = paint(base, h, [
    [137.55, 175.7, ink], [139.35, 173.9, pin], [141.75, 171.5, a],
    [60.55, 98.7, ink], [62.35, 96.9, pin], [64.75, 94.5, b],
  ]);
  const stripe = paint(paint(base, h, [[20, 25, pin]]), lat, [[33, 38, b], [-5, 26, a]]);
  const cap = paint(base, h, [[176, 500, a], [172, 176, pin], [165.5, 169, b], [56, 64, b], [52.5, 56, pin]]);
  const pc = select(pattern.lessThan(1.5), bands, select(pattern.lessThan(2.5), stripe, cap));
  const mask = texture(u.uHelmetMask.value);
  const panel = mix(vec3(0.68, 0.78, 0.86), pc, 0.62);
  const col = pc.mul(mask.r).add(panel.mul(mask.g)).add(mask.b.pow(2.2));
  mat.colorNode = select(pattern.lessThan(0.5), materialColor, vec4(uniform(mat.color).mul(col), 1));
  return mat;
}

// Mirror SurfaceRain's local-space projection after the livery and helmet
// artwork have been shaded, plus subtle automotive clearcoat metallic micro-flake
// at close range. The rain sampling branch is skipped in dry races.
export function coatSurface(source, rain, helmet) {
  const mat = source.isNodeMaterial ? source : source.copy.call(new MeshPhysicalNodeMaterial(),source);
  const strength = uniform(rain.strength);
  const film = texture(rain.map);
  mat.outputNode = Fn(() => {
    const rgb = output.rgb.toVar();
    const viewDist = positionView.z.negate();
    const rim = normalView.dot(positionView.normalize().negate()).clamp().oneMinus();
    // Subtle physical automotive metallic flake & clearcoat grazing sheen (close range only)
    const flakeFade = smoothstep(2.5, 11.0, viewDist).oneMinus();
    If(flakeFade.greaterThan(0.01), () => {
      const cell = floor(positionGeometry.mul(helmet ? 310 : 210));
      const sparkle = smoothstep(0.86, 0.99, fract(sin(dot(cell, vec3(127.1, 311.7, 74.7))).mul(43758.5453)));
      const lit = smoothstep(0.04, 0.55, rgb.dot(vec3(0.21, 0.72, 0.07)));
      rgb.addAssign(rgb.mul(0.55).add(vec3(0.14, 0.16, 0.19)).mul(sparkle).mul(lit).mul(flakeFade).mul(rim.pow2().mul(0.65).add(0.35)).mul(0.26));
    });
    If(strength.x.greaterThan(0), () => {
      const p = positionGeometry.mul(helmet ? 3.65 : 2.45);
      const n = normalGeometry.normalize();
      const weights = n.abs().pow2().pow2();
      const w = weights.div(weights.dot(vec3(1)).max(0.001));
      const bead = film.sample(p.xz).mul(w.y)
        .add(film.sample(p.yz.add(vec2(0.33,0.58))).mul(w.x))
        .add(film.sample(p.xy.add(vec2(0.63,0.19))).mul(w.z)).toVar();
      const amount = strength.x.mul(smoothstep(2,6.5,viewDist).oneMinus())
        .mul(smoothstep(-0.4,0.2,normalGeometry.y));
      rgb.mulAssign(amount.mul(bead.r).mul(0.76).oneMinus());
      const glint = helmet ? 1 : smoothstep(0.02,0.48,rgb.dot(vec3(0.21,0.72,0.07))).mul(0.48).add(0.32);
      rgb.addAssign(vec3(0.77,0.89,1).mul(amount).mul(glint).mul(bead.g.mul(rim.add(0.85)).add(bead.b.mul(0.48))));
    });
    return vec4(rgb,output.a);
  })();
  return mat;
}
