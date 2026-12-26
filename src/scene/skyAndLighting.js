import { IS_PHONE } from '../phone.js';
import * as THREE from 'three';

const SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    // Drop view translation: no cloud parallax on hills, in mirrors or in replay.
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  }
`;

// Equirectangular fullscreen bake pass: evaluates SKY_FRAG once per weather preset into a 2048x1024 HDR texture!
const SKY_BAKE_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// Ultra-fast runtime sky dome sampler (1 texture lookup instead of 15 procedural FBM octaves per sky pixel!)
const SKY_SAMPLE_FRAG = /* glsl */ `
  uniform sampler2D uSkyTex;
  varying vec3 vWorldDir;
  void main() {
    vec3 d = normalize(vWorldDir);
    vec2 uv = vec2(
      atan(d.z, d.x) * 0.15915494309189535 + 0.5,
      asin(clamp(d.y, -1.0, 1.0)) * 0.3183098861837907 + 0.5
    );
    gl_FragColor = texture2D(uSkyTex, uv);
  }
`;

// Physically-inspired Rayleigh + Mie sky shader (supports HDR env-map specular boost mode!)
const SKY_FRAG = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uHorizonWarm;
  uniform vec3 uGround;
  uniform vec3 uSunColor;
  uniform float uCloudAmount;
  uniform float uGolden;
  uniform float uHdrBoost; // 1.0 for visible sky dome, >1.0 for crisp automotive PMREM clearcoat specular bands!
  varying vec3 vWorldDir;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 5; i++) {
      v += a * noise(p);
      p = rot * p * 2.07 + vec2(19.3, 27.9);
      a *= 0.49;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float y = dir.y;
    float sunCos = clamp(dot(dir, uSunDir), 0.0, 1.0);
    float veil = smoothstep(0.5, 0.86, uCloudAmount);
    vec3 horizon = mix(uHorizon, uHorizonWarm, pow(sunCos, 1.65) * (0.48 + 0.52 * uGolden));

    vec3 col;
    if (y >= 0.0) {
      float horizonPow = pow(1.0 - y, 2.55);
      // Keep the haze continuous across the horizon, cooler away from the sun.
      col = mix(uZenith, horizon, horizonPow);
      col = mix(col, horizon, exp(-y * 13.0) * 0.54);

      // Dust catches low light near the sun; the opposite twilight sky stays cool.
      float band = (y - 0.095) / 0.105;
      col = mix(col, vec3(0.86, 0.48, 0.43), uGolden * (1.0 - sunCos) * exp(-band * band) * smoothstep(0.0, 0.09, y) * 0.24);
      col += uSunColor * (1.0 - veil) * (0.10 + 0.27 * uGolden) * pow(sunCos, 3.0) * exp(-y * 5.0) * smoothstep(0.0, 0.07, y);

      // Multi-octave silver-lined cumulus clouds + high wispy stratospheric cirrus streaks!
      vec2 uv = dir.xz / (y + 0.19) * 1.25;
      float c = fbm(uv);
      float cEdge = fbm(uv + uSunDir.xz * 0.08);
      float thresh = 0.56 - uCloudAmount * 0.24;
      float cMask = smoothstep(thresh, thresh + 0.23, c);
      cMask *= smoothstep(0.025, 0.22, y) * (1.0 - smoothstep(0.75, 0.99, y) * 0.32);

      // High-altitude wispy cirrus streaks (authentic São Paulo bright afternoon sky!)
      vec2 cuv = (dir.xz / (y + 0.11)) * vec2(0.55, 2.45) + vec2(0.0, 4.2);
      float cirrus = smoothstep(0.58, 0.84, fbm(cuv)) * smoothstep(0.08, 0.36, y) * (1.0 - cMask) * 0.34;
      vec3 cirrusCol = mix(vec3(0.96, 0.98, 1.0), uSunColor * 1.08, 0.25 + 0.55 * uGolden);
      col = mix(col, cirrusCol, cirrus);

      // Dense cores absorb more skylight. Keep the sparse edges bright and
      // fade low banks into the same air as the distant terrain.
      float core = smoothstep(thresh + 0.09, thresh + 0.37, c);
      float selfShade = clamp((c - cEdge) * 3.6 + 0.76 - 0.38 * core, 0.0, 1.0);
      vec3 cloudLit = mix(vec3(1.0, 1.0, 1.02), uSunColor * 1.18, 0.22 + 0.48 * uGolden) * (1.0 + 0.55 * (uHdrBoost - 1.0));
      vec3 cloudDark = mix(uZenith * 0.68 + vec3(0.16), vec3(0.28, 0.32, 0.44), 0.52);
      // The thickest cloud cores and a high overcast layer soften the highlights.
      float direct = (1.0 - 0.86 * veil) * (1.0 - 0.76 * cMask);
      vec3 cloudCol = mix(cloudDark, cloudLit, selfShade * (1.0 - 0.22 * veil));
      cloudCol += uSunColor * pow(sunCos, 6.0) * (1.0 - c * 0.72) * 0.58 * direct;
      float rim = smoothstep(0.0, 0.14, c - cEdge) * (1.0 - core);
      cloudCol += uSunColor * rim * (0.12 + 0.48 * pow(sunCos, 4.0)) * (1.0 - veil);
      cloudCol = mix(cloudCol, horizon, 0.56 * exp(-y * 6.0));
      col = mix(col, cloudCol, cMask * (0.64 + uCloudAmount * 0.30));

      // Broad scattered light, a tighter aureole and a small sun behind thin clouds.
      vec3 sunlight = uSunColor * direct * uHdrBoost * smoothstep(0.0, 0.085, y);
      col += sunlight * (pow(sunCos, 8.0) * (0.22 + 0.26 * uGolden) + pow(sunCos, 100.0) * 0.76);
      col += mix(sunlight, vec3(1.0), 0.26) * smoothstep(0.99978, 0.99996, sunCos) * 2.6 * (1.0 - veil);

      // A diffuse sky reflection in the environment bake only.
      if (uHdrBoost > 1.1) {
        float h = (y - 0.16) / 0.055;
        col += mix(vec3(0.95, 0.97, 1.0), uSunColor, uGolden) * exp(-h * h) * (0.28 - 0.16 * veil);
      }
    } else {
      float bounce = uHdrBoost > 1.1 ? 0.42 : 1.0;
      col = mix(horizon, uGround * bounce, smoothstep(0.0, 0.22 * bounce, -y));
    }
    gl_FragColor = vec4(col, 1.0);
  }
`;

export const WEATHER_PRESETS = {
  afternoon: {
    sunDir: new THREE.Vector3(0.65, 0.42, -0.63).normalize(),
    zenith: new THREE.Color(0x1f62b8),
    horizon: new THREE.Color(0xd2e8fa),     // bright, airy sunlit São Paulo broadcast horizon!
    horizonWarm: new THREE.Color(0xfff5e4),
    ground: new THREE.Color(0x283625),
    sunColor: new THREE.Color(0xfff4de),
    sunIntensity: 4.24,                     // crisp high-contrast broadcast sunlight vs deep cool shadows!
    hemiSky: 0x7ab4f0,
    hemiGround: 0x263122,
    hemiIntensity: 0.43,
    rimColor: 0x8ec0f5,
    rimIntensity: 0.56,
    fogColor: 0xcbe0f2,
    fogDensity: 0.00073,
    cloudAmount: 0.42,
    golden: 0.0,
    exposure: 1.02,
  },
  golden: {
    sunDir: new THREE.Vector3(-0.66, 0.22, -0.71).normalize(),
    zenith: new THREE.Color(0x224579),
    horizon: new THREE.Color(0xb2b6ce),
    horizonWarm: new THREE.Color(0xffb877),
    ground: new THREE.Color(0x25221d),
    sunColor: new THREE.Color(0xffc184),
    sunIntensity: 4.10,
    hemiSky: 0x879fd5,
    hemiGround: 0x473224,
    hemiIntensity: 0.49,
    rimColor: 0x7ca2e0,
    rimIntensity: 0.60,
    fogColor: 0xdcbba7,
    fogDensity: 0.00083,
    cloudAmount: 0.46,
    golden: 1.0,
    exposure: 1.03,
  },
  overcast: {
    sunDir: new THREE.Vector3(0.32, 0.72, -0.61).normalize(),
    zenith: new THREE.Color(0x4b5c72),
    horizon: new THREE.Color(0xb4c2d0),
    horizonWarm: new THREE.Color(0xd0dae4),
    ground: new THREE.Color(0x2b362d),
    sunColor: new THREE.Color(0xeaf0f6),
    sunIntensity: 2.08,
    hemiSky: 0xc2d0de,
    hemiGround: 0x323d32,
    hemiIntensity: 1.24,
    rimColor: 0xb0c4d8,
    rimIntensity: 0.44,
    fogColor: 0xb0becd,
    fogDensity: 0.00098,
    cloudAmount: 0.86,
    golden: 0.0,
    exposure: 1.02,
  },
};

// A fixed cloud deck in all three conditions. Fog is in inverse metres;
// rain softens the key light and lets diffuse skylight dominate the car.
for (const [key, sun, haze, cover, top, horizon, ambient] of [
  ['lightRain', 1.35, 0.00165, 0.90, 0x536474, 0xacbbc5, 1.42],
  ['rain',      0.80, 0.00285, 0.95, 0x435363, 0x96a7b4, 1.48],
  ['heavyRain', 0.42, 0.00465, 1.00, 0x334252, 0x8597a5, 1.52],
]) {
  WEATHER_PRESETS[key] = {
    ...WEATHER_PRESETS.overcast, zenith: new THREE.Color(top), horizon: new THREE.Color(horizon),
    horizonWarm: new THREE.Color(horizon), ground: new THREE.Color(0x232c29),
    sunIntensity: sun, hemiIntensity: ambient, rimIntensity: 0.25,
    fogColor: horizon, fogDensity: haze, cloudAmount: cover,
  };
}


// A periodic field of overlapping banks, independent of the static panorama.
// Bake once into 16 KiB; only the world-space UV offset moves during a lap.
function cloudCookie() {
  const size = 128;
  const pixels = new Uint8Array(size * size);
  for (let j = 0; j < size; j++) {
    const y = j * 2 * Math.PI / size;
    for (let i = 0; i < size; i++) {
      const x = i * 2 * Math.PI / size;
      const bank = Math.sin(2*x + y + 0.8*Math.sin(3*y)) + 0.72*Math.cos(x - 3*y)
        + 0.42*Math.sin(5*x - 2*y) + 0.22*Math.cos(7*y + 4*x);
      pixels[j * size + i] = Math.round(255 * THREE.MathUtils.smoothstep(bank, -0.35, 1.5));
    }
  }
  const map = new THREE.DataTexture(pixels, size, size, THREE.RedFormat);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

// r172 has no directional map on WebGL. Extend just the sun (shadow casters
// sort first), retaining each receiver's existing asphalt/foliage shader.
function installCloudReceivers(scene, map, drift) {
  const seen = new WeakSet();
  const lights = THREE.ShaderChunk.lights_fragment_begin.replace(
    'getDirectionalLightInfo( directionalLight, directLight );',
    `$&
    #if defined( USE_SHADOWMAP ) && UNROLLED_LOOP_INDEX == 0 && NUM_DIR_LIGHT_SHADOWS > 0
      directLight.color *= 1.0 - cloudDrift.z * texture2D(cloudCookie, cloudUV + cloudDrift.xy).r;
    #endif`);
  function patch(mat) {
    if (!(mat?.isMeshStandardMaterial || mat?.isMeshLambertMaterial || mat?.isMeshPhongMaterial) || seen.has(mat)) return;
    seen.add(mat);
    const compile = mat.onBeforeCompile;
    const key = mat.customProgramCacheKey();
    mat.customProgramCacheKey = () => key + ':cloud';
    mat.onBeforeCompile = function (shader, renderer) {
      compile.call(this, shader, renderer);
      shader.uniforms.cloudCookie = { value: map };
      shader.uniforms.cloudDrift = { value: drift };
      shader.vertexShader = 'varying vec2 cloudUV;\n' + shader.vertexShader.replace('#include <worldpos_vertex>', `
        #include <worldpos_vertex>
        #ifdef USE_SHADOWMAP
          cloudUV = worldPosition.xz / 480.0;
        #endif`);
      shader.fragmentShader = `varying vec2 cloudUV;
        uniform sampler2D cloudCookie;
        uniform vec3 cloudDrift;
      ` + shader.fragmentShader.replace('#include <lights_fragment_begin>', lights);
    };
    mat.needsUpdate = true;
  }
  // Both initial construction and circuit swaps attach completed groups.
  scene.addEventListener('childadded', ({ child }) => child.traverse(obj => {
    if (!obj.isMesh || !obj.receiveShadow) return;
    if (Array.isArray(obj.material)) obj.material.forEach(patch);
    else patch(obj.material);
  }));
}

// Registered by the optional WebGPU entry point only. Keep the normal renderer
// and its shader imports independent of three/webgpu.
let gpuSkyFactory;
export function registerGpuSky(factory) {
  gpuSkyFactory = factory;
}

export class SkyAndLighting {
  constructor(scene, renderer, weather = 'golden') {
    this.scene = scene;
    this.renderer = renderer;
    const gpu = renderer.backend?.isWebGPUBackend;
    if (gpu && !gpuSkyFactory) throw new Error('WebGPU sky not installed');
    this.envRT = null;

    this.skyUniforms = {
      uSunDir: { value: new THREE.Vector3(0.56, 0.58, -0.59).normalize() },
      uZenith: { value: new THREE.Color(0x1f62b8) },
      uHorizon: { value: new THREE.Color(0xd2e8fa) },
      uHorizonWarm: { value: new THREE.Color(0xfff5e4) },
      uGround: { value: new THREE.Color(0x283625) },
      uSunColor: { value: new THREE.Color(0xfff3db) },
      uCloudAmount: { value: 0.42 },
      uGolden: { value: 0.0 },
      uHdrBoost: { value: 1.0 },
    };

    const Target = gpu ? THREE.RenderTarget : THREE.WebGLRenderTarget;
    this.skyRT = new Target(2048, 1024, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
    });
    const { pmrem, bakeMat, skyMat, envMat, installCookie } = gpu
      ? gpuSkyFactory(renderer, this.skyUniforms, this.skyRT.texture)
      : this._createWebGLSky();
    this.pmrem = pmrem;
    this._bakeMat = bakeMat;
    this._envScene = new THREE.Scene();
    this._envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 40, 24), envMat));
    this._bakeScene = new THREE.Scene();
    this._bakeCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this._bakeQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this._bakeMat);
    this._bakeScene.add(this._bakeQuad);

    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(4200, 44, 26), skyMat);
    scene.add(this.skyDome);

    // Forward-biased ±34m texel-snapped 3072x3072 Follow-Cam Directional Sun Light (~2.2cm/texel — 1.83x sharper shadow density!)
    this.shadowHalfSize = 34;
    this.shadowRight = new THREE.Vector3();
    this.shadowUp = new THREE.Vector3();
    this.shadowCenter = new THREE.Vector3();
    this.sunLight = new THREE.DirectionalLight(0xfff4de, 4.24);
    this.sunLight.castShadow = true;
    this.cloudDrift = new THREE.Vector3();
    const cookie = cloudCookie();
    if (gpu) installCookie(this.sunLight, cookie, this.cloudDrift);
    else installCloudReceivers(scene, cookie, this.cloudDrift);
    const maxTex = renderer?.capabilities?.maxTextureSize || renderer.backend?.device?.limits.maxTextureDimension2D || 2048;
    const smSize = IS_PHONE ? 1536 : maxTex >= 4096 && !gpu ? 3072 : 2048;
    this.shadowMapRes = smSize;
    this.sunLight.shadow.mapSize.set(smSize, smSize);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 260;
    const d = this.shadowHalfSize;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00018;
    this.sunLight.shadow.normalBias = 0.005; // glues tire & wing cast shadows tightly onto asphalt with zero gap!
    this.sunLight.shadow.radius = 1.25;     // crisp realistic direct-sunlight penumbra (never blurry grey smudge!)
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    // Dedicated cool sky rim/accent fill light sculpting the shaded sidepod undercut & carbon edges
    this.fillLight = new THREE.DirectionalLight(0x8ec0f5, 0.56);
    scene.add(this.fillLight);

    // Subtle warm asphalt ground-bounce fill light (kept low so under-floor & shaded tarmac stay deep & grounded!)
    this.bounceLight = new THREE.DirectionalLight(0xd9ceb8, 0.14);
    this.bounceLight.position.set(0, -60, 0);
    scene.add(this.bounceLight);

    this.hemiLight = new THREE.HemisphereLight(0x7ab4f0, 0x263122, 0.36);
    scene.add(this.hemiLight);

    this.applyWeather(weather);
  }

  _createWebGLSky() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();
    const bakeFrag = SKY_FRAG
      .replace('varying vec3 vWorldDir;', 'varying vec2 vUv;')
      .replace(
        'vec3 dir = normalize(vWorldDir);',
        'float lon = (vUv.x - 0.5) * 6.283185307179586;\n    float lat = (vUv.y - 0.5) * 3.141592653589793;\n    float cl = cos(lat);\n    vec3 dir = vec3(cl * cos(lon), sin(lat), cl * sin(lon));'
      );
    const bakeMat = new THREE.ShaderMaterial({
      vertexShader: SKY_BAKE_VERT,
      fragmentShader: bakeFrag,
      uniforms: this.skyUniforms,
      depthTest: false,
      depthWrite: false,
    });
    const skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_SAMPLE_FRAG,
      uniforms: { uSkyTex: { value: this.skyRT.texture } },
      side: THREE.BackSide,
      depthWrite: false,
    });
    const envMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide,
      uniforms: { ...this.skyUniforms, uHdrBoost: { value: 1.18 } },
    });
    return { pmrem, bakeMat, skyMat, envMat };
  }

  applyWeather(presetKey) {
    const p = WEATHER_PRESETS[presetKey] || WEATHER_PRESETS.afternoon;
    this.currentPreset = presetKey;

    this.skyUniforms.uSunDir.value.copy(p.sunDir);
    // Match the orthographic camera's lookAt basis, including while paused.
    this.shadowRight.crossVectors(this.sunLight.shadow.camera.up, p.sunDir).normalize();
    this.shadowUp.crossVectors(p.sunDir, this.shadowRight);
    this._positionSun();
    this.skyUniforms.uZenith.value.copy(p.zenith);
    this.skyUniforms.uHorizon.value.copy(p.horizon);
    this.skyUniforms.uHorizonWarm.value.copy(p.horizonWarm);
    this.skyUniforms.uGround.value.copy(p.ground);
    this.skyUniforms.uSunColor.value.copy(p.sunColor);
    this.skyUniforms.uCloudAmount.value = p.cloudAmount;
    this.skyUniforms.uGolden.value = p.golden;

    this.cloudDrift.z = p.cloudAmount > 0.8 ? 0.09 : 0.24 - 0.05 * p.golden;
    this.sunLight.color.copy(p.sunColor);
    this.sunLight.intensity = p.sunIntensity;
    this.fillLight.position.copy(p.sunDir).multiplyScalar(-120).setY(38);
    this.fillLight.color.setHex(p.rimColor);
    this.fillLight.intensity = p.rimIntensity;

    this.hemiLight.color.setHex(p.hemiSky);
    this.hemiLight.groundColor.setHex(p.hemiGround);
    this.hemiLight.intensity = p.hemiIntensity;

    // Squared falloff keeps even overcast haze below 3.8% at the 200 m board.
    this.scene.fog ??= new THREE.FogExp2(p.fogColor, p.fogDensity);
    this.scene.fog.color.setHex(p.fogColor);
    this.scene.fog.density = p.fogDensity;
    this.renderer.toneMappingExposure = p.exposure;

    // Bake full 5-octave Rayleigh + Mie + cumulus + cirrus + HDR solar disc once into 2048x1024 HalfFloat sky texture!
    if (this.skyRT && this.renderer?.setRenderTarget) {
      const prevRT = this.renderer.getRenderTarget();
      const prevAuto = this.renderer.shadowMap.autoUpdate;
      this.renderer.shadowMap.autoUpdate = false;
      this.renderer.setRenderTarget(this.skyRT);
      this.renderer.render(this._bakeScene, this._bakeCam);
      this.renderer.setRenderTarget(prevRT);
      this.renderer.shadowMap.autoUpdate = prevAuto;
    }

    // Keep the WebGPU environment binding stable across weather changes.
    const old = this.envRT;
    this.envRT = this.renderer.backend?.isWebGPUBackend
      ? this.pmrem.fromScene(this._envScene, 0.015, 0.1, 100, old)
      : this.pmrem.fromScene(this._envScene, 0.015);
    this.scene.environment = this.envRT.texture;
    if (old !== this.envRT) old?.dispose();
  }

  update(targetPos, timeSec = 0, fwdDir = null) {
    this.cloudDrift.x = (-4.2 * timeSec / 480) % 1;
    this.cloudDrift.y = (1.7 * timeSec / 480) % 1;
    this.skyDome.position.set(targetPos.x, targetPos.y * 0.25, targetPos.z);
    // Keep 15 m of forward bias for rivals and the next corner.
    this.shadowCenter.set(targetPos.x + (fwdDir?.fx || 0) * 15, targetPos.y, targetPos.z + (fwdDir?.fz || 0) * 15);
    this._positionSun();
  }

  _positionSun() {
    // Snap across the light's image plane, not world XYZ. Depth can follow freely.
    const { shadowRight, shadowUp, shadowCenter, sunLight } = this;
    const texel = 2 * this.shadowHalfSize / sunLight.shadow.mapSize.x;
    const x = shadowCenter.dot(shadowRight);
    const y = shadowCenter.dot(shadowUp);
    const target = sunLight.target.position.copy(shadowCenter)
      .addScaledVector(shadowRight, Math.round(x / texel) * texel - x)
      .addScaledVector(shadowUp, Math.round(y / texel) * texel - y);
    sunLight.position.copy(target).addScaledVector(this.skyUniforms.uSunDir.value, 110);
    this.sunLight.target.updateMatrixWorld();
  }
}
