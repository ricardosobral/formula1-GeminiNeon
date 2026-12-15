import { IS_PHONE } from '../phone.js';
import * as THREE from 'three';

const SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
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
  uniform float uTime;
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
    float sunCos = max(dot(dir, uSunDir), 0.0);

    vec3 col;
    if (y >= 0.0) {
      float horizonPow = pow(1.0 - y, 2.55);
      vec3 horizMix = mix(uHorizon, uHorizonWarm, pow(sunCos, 1.65) * (0.48 + 0.52 * uGolden));
      col = mix(uZenith, horizMix, horizonPow);

      // Luminous bright horizon band (authentic sunny Brazilian TV broadcast dynamic range!)
      float hazeBand = exp(-y * 11.5);
      col = mix(col, horizMix * (1.16 + 0.35 * (uHdrBoost - 1.0)), hazeBand * 0.55);

      // Multi-octave silver-lined cumulus clouds + high wispy stratospheric cirrus streaks!
      vec2 uv = dir.xz / (y + 0.19) * 1.25 + vec2(uTime * 0.002, -uTime * 0.001);
      float c = fbm(uv);
      float cEdge = fbm(uv + uSunDir.xz * 0.08);
      float thresh = 0.56 - uCloudAmount * 0.24;
      float cMask = smoothstep(thresh, thresh + 0.23, c);
      cMask *= smoothstep(0.025, 0.22, y) * (1.0 - smoothstep(0.75, 0.99, y) * 0.32);

      // High-altitude wispy cirrus streaks (authentic São Paulo bright afternoon sky!)
      vec2 cuv = (dir.xz / (y + 0.11)) * vec2(0.55, 2.45) + vec2(uTime * 0.0008, 4.2);
      float cirrus = smoothstep(0.58, 0.84, fbm(cuv)) * smoothstep(0.08, 0.36, y) * (1.0 - cMask) * 0.34;
      vec3 cirrusCol = mix(vec3(0.96, 0.98, 1.0), uSunColor * 1.08, 0.25 + 0.55 * uGolden);
      col = mix(col, cirrusCol, cirrus);

      float selfShade = clamp((c - cEdge) * 4.2 + 0.60, 0.0, 1.0);
      vec3 cloudLit = mix(vec3(1.0, 1.0, 1.02), uSunColor * 1.18, 0.22 + 0.48 * uGolden) * (1.0 + 0.55 * (uHdrBoost - 1.0));
      vec3 cloudDark = mix(uZenith * 0.68 + vec3(0.16), vec3(0.28, 0.32, 0.44), 0.52);
      vec3 cloudCol = mix(cloudDark, cloudLit, selfShade) + uSunColor * pow(sunCos, 6.0) * (1.0 - c * 0.72) * 0.72;
      col = mix(col, cloudCol, cMask * (0.64 + uCloudAmount * 0.30));

      // Crisp HDR solar disc & corona -> paints liquid-gloss specular ribbons without bloom blowout!
      float clearFactor = 1.0 - cMask * 0.55;
      col += uSunColor * pow(sunCos, 7.0) * (0.28 + 0.34 * uGolden) * clearFactor * uHdrBoost;
      col += uSunColor * pow(sunCos, 72.0) * 0.92 * clearFactor * uHdrBoost;
      col += vec3(1.0, 0.98, 0.94) * smoothstep(0.9974, 0.9994, sunCos) * (2.2 * uHdrBoost) * clearFactor;

      // Subtle high-contrast horizon softbox band ONLY inside baked PMREM env-map for studio-grade clearcoat definition!
      if (uHdrBoost > 1.1) {
        float reflBand = exp(-pow((y - 0.16) / 0.038, 2.0)) * 0.42;
        col += mix(vec3(0.95, 0.97, 1.0), uSunColor, uGolden) * reflBand;
      }
    } else {
      // Darker ground bounce creates crisp top-vs-bottom automotive clearcoat horizon line along sidepods!
      vec3 darkBounce = uGround * (uHdrBoost > 1.1 ? 0.42 : 1.0);
      col = mix(uHorizon * (uHdrBoost > 1.1 ? 0.38 : 1.0), darkBounce, smoothstep(0.0, -0.22, y));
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
    sunIntensity: 4.45,                     // crisp high-contrast broadcast sunlight vs deep cool shadows!
    hemiSky: 0x7ab4f0,
    hemiGround: 0x263122,
    hemiIntensity: 0.36,                    // deeper shaded asphalt & grounded under-car shadows!
    rimColor: 0x8ec0f5,
    rimIntensity: 0.56,
    fogColor: 0xcbe0f2,
    fogDensity: 0.00036,
    cloudAmount: 0.42,
    golden: 0.0,
    exposure: 1.02,
  },
  golden: {
    sunDir: new THREE.Vector3(-0.66, 0.22, -0.71).normalize(),
    zenith: new THREE.Color(0x163163),
    horizon: new THREE.Color(0x94a9cc),
    horizonWarm: new THREE.Color(0xffb45c),
    ground: new THREE.Color(0x25221d),
    sunColor: new THREE.Color(0xffa84c),
    sunIntensity: 4.35,
    hemiSky: 0x7290c6,
    hemiGround: 0x2a2319,
    hemiIntensity: 0.32,
    rimColor: 0x7ca2e0,
    rimIntensity: 0.60,
    fogColor: 0xdca97a,
    fogDensity: 0.00042,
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
    sunIntensity: 2.65,
    hemiSky: 0xc2d0de,
    hemiGround: 0x323d32,
    hemiIntensity: 0.82,
    rimColor: 0xb0c4d8,
    rimIntensity: 0.65,
    fogColor: 0xb0becd,
    fogDensity: 0.00050,
    cloudAmount: 0.86,
    golden: 0.0,
    exposure: 1.02,
  },
};

export class SkyAndLighting {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.pmrem.compileEquirectangularShader();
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
      uTime: { value: 0 },
    };

    this.skyRT = new THREE.WebGLRenderTarget(2048, 1024, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
    });
    const bakeFrag = SKY_FRAG
      .replace('varying vec3 vWorldDir;', 'varying vec2 vUv;')
      .replace(
        'vec3 dir = normalize(vWorldDir);',
        'float lon = (vUv.x - 0.5) * 6.283185307179586;\n    float lat = (vUv.y - 0.5) * 3.141592653589793;\n    float cl = cos(lat);\n    vec3 dir = vec3(cl * cos(lon), sin(lat), cl * sin(lon));'
      );
    this._bakeScene = new THREE.Scene();
    this._bakeCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this._bakeMat = new THREE.ShaderMaterial({
      vertexShader: SKY_BAKE_VERT,
      fragmentShader: bakeFrag,
      uniforms: this.skyUniforms,
      depthTest: false,
      depthWrite: false,
    });
    this._bakeQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this._bakeMat);
    this._bakeScene.add(this._bakeQuad);

    const skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_SAMPLE_FRAG,
      uniforms: { uSkyTex: { value: this.skyRT.texture } },
      side: THREE.BackSide,
      depthWrite: false,
    });
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(4200, 44, 26), skyMat);
    scene.add(this.skyDome);

    // Forward-biased ±34m texel-snapped 3072x3072 Follow-Cam Directional Sun Light (~2.2cm/texel — 1.83x sharper shadow density!)
    this.shadowHalfSize = 34;
    this.sunLight = new THREE.DirectionalLight(0xfff4de, 4.45);
    this.sunLight.castShadow = true;
    const maxTex = renderer?.capabilities?.maxTextureSize || 2048;
    const smSize = IS_PHONE ? 1536 : maxTex >= 4096 ? 3072 : 2048;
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

    this.currentPreset = 'golden';
    this.applyWeather('golden');
  }

  applyWeather(presetKey) {
    const p = WEATHER_PRESETS[presetKey] || WEATHER_PRESETS.afternoon;
    this.currentPreset = presetKey;

    this.skyUniforms.uSunDir.value.copy(p.sunDir);
    this.skyUniforms.uZenith.value.copy(p.zenith);
    this.skyUniforms.uHorizon.value.copy(p.horizon);
    this.skyUniforms.uHorizonWarm.value.copy(p.horizonWarm);
    this.skyUniforms.uGround.value.copy(p.ground);
    this.skyUniforms.uSunColor.value.copy(p.sunColor);
    this.skyUniforms.uCloudAmount.value = p.cloudAmount;
    this.skyUniforms.uGolden.value = p.golden;

    this.sunLight.color.copy(p.sunColor);
    this.sunLight.intensity = p.sunIntensity;
    this.fillLight.position.copy(p.sunDir).multiplyScalar(-120).setY(38);
    this.fillLight.color.setHex(p.rimColor);
    this.fillLight.intensity = p.rimIntensity;

    this.hemiLight.color.setHex(p.hemiSky);
    this.hemiLight.groundColor.setHex(p.hemiGround);
    this.hemiLight.intensity = p.hemiIntensity;

    this.scene.fog = new THREE.FogExp2(p.fogColor, p.fogDensity);
    this.renderer.toneMappingExposure = p.exposure;

    // Bake full 5-octave Rayleigh + Mie + cumulus + cirrus + HDR solar disc once into 2048x1024 HalfFloat sky texture!
    if (this.skyRT && this.renderer?.setRenderTarget) {
      const prevRT = this.renderer.getRenderTarget();
      const prevAuto = this.renderer.shadowMap.autoUpdate;
      this.renderer.shadowMap.autoUpdate = false;
      this.skyUniforms.uHdrBoost.value = 1.0;
      this.renderer.setRenderTarget(this.skyRT);
      this.renderer.render(this._bakeScene, this._bakeCam);
      this.renderer.setRenderTarget(prevRT);
      this.renderer.shadowMap.autoUpdate = prevAuto;
    }

    // Bake balanced HDR PMREM environment reflections (uHdrBoost = 1.30) for crisp clearcoat ribbons without washing out metallic paint!
    const envScene = new THREE.Scene();
    const envDome = new THREE.Mesh(
      new THREE.SphereGeometry(50, 40, 24),
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERT,
        fragmentShader: SKY_FRAG,
        uniforms: {
          uSunDir: { value: p.sunDir.clone() },
          uZenith: { value: p.zenith.clone() },
          uHorizon: { value: p.horizon.clone() },
          uHorizonWarm: { value: p.horizonWarm.clone() },
          uGround: { value: p.ground.clone() },
          uSunColor: { value: p.sunColor.clone() },
          uCloudAmount: { value: p.cloudAmount },
          uGolden: { value: p.golden },
          uHdrBoost: { value: 1.30 },
          uTime: { value: 0 },
        },
        side: THREE.BackSide,
      })
    );
    envScene.add(envDome);
    if (this.envRT) this.envRT.dispose();
    this.envRT = this.pmrem.fromScene(envScene, 0.015);
    this.scene.environment = this.envRT.texture;
    envDome.geometry.dispose();
    envDome.material.dispose();
  }

  update(targetPos, timeSec, fwdDir = null) {
    this.skyUniforms.uTime.value = timeSec;
    this.skyDome.position.set(targetPos.x, targetPos.y * 0.25, targetPos.z);
    const sunDir = this.skyUniforms.uSunDir.value;
    // Shift shadow box +15m forward along heading so the 68m frustum prioritizes rivals & corners AHEAD!
    const leadX = fwdDir ? (fwdDir.fx || 0) * 15 : 0;
    const leadZ = fwdDir ? (fwdDir.fz || 0) * 15 : 0;
    const texel = (this.shadowHalfSize * 2) / (this.shadowMapRes || 2048);
    const sx = Math.round((targetPos.x + leadX) / texel) * texel;
    const sy = Math.round(targetPos.y / texel) * texel;
    const sz = Math.round((targetPos.z + leadZ) / texel) * texel;
    this.sunLight.position.set(sx + sunDir.x * 110, sy + sunDir.y * 110, sz + sunDir.z * 110);
    this.sunLight.target.position.set(sx, sy, sz);
    this.sunLight.target.updateMatrixWorld();
  }
}
