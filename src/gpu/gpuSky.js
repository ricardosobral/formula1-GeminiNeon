import { BackSide, NodeMaterial, PMREMGenerator } from 'three/webgpu';
import {
  cameraProjectionMatrix, cameraViewMatrix, equirectUV, float, positionGeometry, positionLocal,
  positionWorld, reference, texture, uniform, uv, vec3, vec4, wgslFn,
} from 'three/tsl';
import { registerGpuSky } from '../scene/skyAndLighting.js';

// WGSL counterpart of SKY_FRAG. Run only when the preset changes: once for
// the visible panorama and again at PMREM resolution with reflection gain.
const skyRadiance = wgslFn(/* wgsl */ `
  fn skyRadiance(dir: vec3f, sunDir: vec3f, zenith: vec3f, horizon: vec3f,
    warm: vec3f, ground: vec3f, sun: vec3f, clouds: f32, golden: f32, boost: f32) -> vec4f {
    let y = dir.y;
    let sunCos = saturate(dot(dir, sunDir));
    let veil = smoothstep(0.5, 0.86, clouds);
    let haze = mix(horizon, warm, pow(sunCos, 1.65) * (0.48 + 0.52 * golden));
    if (y < 0.0) {
      let bounce = select(1.0, 0.42, boost > 1.1);
      return vec4f(mix(haze, ground * bounce, smoothstep(0.0, 0.22 * bounce, -y)), 1.0);
    }
    var col = mix(zenith, haze, pow(1.0 - y, 2.55));
    col = mix(col, haze, exp(-y * 13.0) * 0.54);
    let band = (y - 0.095) / 0.105;
    col = mix(col, vec3f(0.86, 0.48, 0.43), golden * (1.0 - sunCos) * exp(-band * band) * smoothstep(0.0, 0.09, y) * 0.24);
    col += sun * (1.0 - veil) * (0.10 + 0.27 * golden) * pow(sunCos, 3.0) * exp(-y * 5.0) * smoothstep(0.0, 0.07, y);
    let p = dir.xz / (y + 0.19) * 1.25;
    let c = skyFbm(p);
    let edge = skyFbm(p + sunDir.xz * 0.08);
    let thresh = 0.56 - clouds * 0.24;
    let mask = smoothstep(thresh, thresh + 0.23, c) * smoothstep(0.025, 0.22, y)
      * (1.0 - smoothstep(0.75, 0.99, y) * 0.32);
    let streak = dir.xz / (y + 0.11) * vec2f(0.55, 2.45) + vec2f(0.0, 4.2);
    let cirrus = smoothstep(0.58, 0.84, skyFbm(streak)) * smoothstep(0.08, 0.36, y) * (1.0 - mask) * 0.34;
    col = mix(col, mix(vec3f(0.96, 0.98, 1.0), sun * 1.08, 0.25 + 0.55 * golden), cirrus);
    let core = smoothstep(thresh + 0.09, thresh + 0.37, c);
    let shade = saturate((c - edge) * 3.6 + 0.76 - 0.38 * core);
    let lit = mix(vec3f(1.0, 1.0, 1.02), sun * 1.18, 0.22 + 0.48 * golden) * (1.0 + 0.55 * (boost - 1.0));
    let dark = mix(zenith * 0.68 + vec3f(0.16), vec3f(0.28, 0.32, 0.44), 0.52);
    let direct = (1.0 - 0.86 * veil) * (1.0 - 0.76 * mask);
    var cloudCol = mix(dark, lit, shade * (1.0 - 0.22 * veil));
    cloudCol += sun * pow(sunCos, 6.0) * (1.0 - c * 0.72) * 0.58 * direct;
    let rim = smoothstep(0.0, 0.14, c - edge) * (1.0 - core);
    cloudCol += sun * rim * (0.12 + 0.48 * pow(sunCos, 4.0)) * (1.0 - veil);
    cloudCol = mix(cloudCol, haze, 0.56 * exp(-y * 6.0));
    col = mix(col, cloudCol, mask * (0.64 + clouds * 0.30));
    let sunlight = sun * direct * boost * smoothstep(0.0, 0.085, y);
    col += sunlight * (pow(sunCos, 8.0) * (0.22 + 0.26 * golden) + pow(sunCos, 100.0) * 0.76);
    col += mix(sunlight, vec3f(1.0), 0.26) * smoothstep(0.99978, 0.99996, sunCos) * 2.6 * (1.0 - veil);
    if (boost > 1.1) {
      let h = (y - 0.16) / 0.055;
      col += mix(vec3f(0.95, 0.97, 1.0), sun, golden) * exp(-h * h) * (0.28 - 0.16 * veil);
    }
    return vec4f(col, 1.0);
  }

  fn skyHash(p: vec2f) -> f32 {
    return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453123);
  }

  fn skyFbm(start: vec2f) -> f32 {
    var p = start;
    var v = 0.0;
    var a = 0.5;
    let rot = mat2x2f(0.8, 0.6, -0.6, 0.8);
    for (var i = 0; i < 5; i++) {
      let cell = floor(p);
      let f = fract(p);
      let w = f * f * (vec2f(3.0) - 2.0 * f);
      let low = mix(skyHash(cell), skyHash(cell + vec2f(1.0, 0.0)), w.x);
      let high = mix(skyHash(cell + vec2f(0.0, 1.0)), skyHash(cell + vec2f(1.0)), w.x);
      v += a * mix(low, high, w.y);
      p = rot * p * 2.07 + vec2f(19.3, 27.9);
      a *= 0.49;
    }
    return v;
  }
`);

function createGpuSky(renderer, u, panorama) {
  const radiance = (dir, gain) => skyRadiance(
    dir, reference('value', 'vec3', u.uSunDir), reference('value', 'color', u.uZenith),
    reference('value', 'color', u.uHorizon), reference('value', 'color', u.uHorizonWarm),
    reference('value', 'color', u.uGround), reference('value', 'color', u.uSunColor),
    reference('value', 'float', u.uCloudAmount), reference('value', 'float', u.uGolden), float(gain),
  );
  // Render-target texture coordinates start at the top in WebGPU.
  const lon = uv().x.sub(0.5).mul(2 * Math.PI);
  const lat = uv().y.oneMinus().sub(0.5).mul(Math.PI);
  const bakeMat = new NodeMaterial();
  bakeMat.depthTest = bakeMat.depthWrite = false;
  bakeMat.fragmentNode = radiance(vec3(lat.cos().mul(lon.cos()), lat.sin(), lat.cos().mul(lon.sin())), 1);

  const skyMat = new NodeMaterial();
  skyMat.side = BackSide;
  skyMat.depthWrite = skyMat.fog = false;
  // Rotation only, including for cameras away from the tracked car.
  const viewDir = cameraViewMatrix.mul(vec4(positionGeometry, 0)).xyz;
  skyMat.vertexNode = cameraProjectionMatrix.mul(vec4(viewDir, 1));
  skyMat.fragmentNode = texture(panorama, equirectUV(positionGeometry.normalize()));

  const envMat = new NodeMaterial();
  envMat.side = BackSide;
  envMat.fragmentNode = radiance(positionLocal.normalize(), 1.18);
  return { pmrem: new PMREMGenerator(renderer), bakeMat, skyMat, envMat, installCookie };
}

// Modulate direct sunlight before Three applies its normal tracked shadow.
function installCookie(light, map, drift) {
  const motion = uniform(drift);
  const shade = texture(map, positionWorld.xz.div(480).add(motion.xy)).r.mul(motion.z);
  light.colorNode = reference('color', 'color', light)
    .mul(reference('intensity', 'float', light)).mul(shade.oneMinus());
}

export function installGpuSky() {
  registerGpuSky(createGpuSky);
}
