import { Championship } from './race/championship.js';
import { LapLab } from './ui/lapLab.js';
import './race/championship.css';
import './ui/lapLab.css';
import { SurfaceRain } from './car/surfaceRain.js';
import { wetPlane, wetShader } from './scene/wetReflections.js';
import { rainAmount, rainTyre, recommendedTyre, shelter } from './track/rain.js';
import { RainEffects } from './scene/rain.js';
import { VisorRain } from './ui/visorRain.js';
import { projectExhaust } from './scene/exhaustWake.js';
import { updateCockpitMotion } from './car/cockpitMotion.js';
import { setupSceneDepth, enableSceneDepth, contactShader } from './scene/contactShade.js';
import { decorateWeatherPills, setWeatherPillName } from './ui/weatherArt.js';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

// The single finishing pass (tone mapping + sRGB + broadcast grade), run on the raw HDR picture.
// Each picture sample is first sanitised (one invalid pixel - NaN, or a glint that overflows the half-float buffer -
// becomes black, and brightness is capped), gets the bloom glow added, is tone-mapped and converted to screen colour;
// the grade then works on that, in screen colour, so shadows never crush or shift purple.
// Adds speed-coupled peripheral radial motion blur (>175 km/h, centre razor-sharp), subtle corner colour fringing,
// warm solar lens halation and anti-banding dither.
const BroadcastGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    tBloom: { value: null },
    tLens: { value: null }, uLens: { value: new THREE.Vector2() },
    uBloomOn: { value: 1.0 },
    uFast: { value: false },
    uDetail: { value: 1.0 },
    uSpeedNorm: { value: 0.0 },
    uRain: { value: 0 },
    uRoadPlane: { value: new THREE.Vector4() },
    uWake: { value: new THREE.Vector4() },
    uSunScreen: { value: new THREE.Vector2(0.5, 0.5) },
    uSunVis: { value: 0.0 },
    uTunnel: { value: 0.0 },
    uTunnelExit: { value: 0.0 },
    uTime: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    ${contactShader}
    uniform sampler2D tDiffuse;
    ${wetShader}
    uniform float uSpeedNorm;
    uniform float uTime;
    uniform vec4 uWake;
    uniform vec2 uSunScreen;
    uniform float uSunVis;
    uniform float uTunnel;
    uniform float uTunnelExit;
    uniform float uDetail;
    uniform sampler2D tBloom;
    uniform sampler2D tLens;
    uniform vec2 uLens;
    uniform float uBloomOn;
    uniform bool uFast;
    varying vec2 vUv;
    vec3 tap(vec2 p) {
      vec3 c = textureLod(tDiffuse, p, 0.0).rgb;
      return any(isnan(c)) ? vec3(0.0) : clamp(c, 0.0, 48.0);
    }

    // Cross in source texels, not output pixels. Fade continuously from a
    // bounded unsharp mask into AA so small contrast changes don't pop.
    vec3 resolveDetail(vec3 c) {
      vec2 px = 1.0 / vec2(textureSize(tDiffuse, 0));
      vec3 l = tap(vUv - vec2(px.x, 0.0)), r = tap(vUv + vec2(px.x, 0.0));
      vec3 t = tap(vUv - vec2(0.0, px.y)), b = tap(vUv + vec2(0.0, px.y));
      const vec3 weights = vec3(0.2126, 0.7152, 0.0722);
      float yl = dot(l, weights), yr = dot(r, weights);
      float yt = dot(t, weights), yb = dot(b, weights);
      float y = dot(c, weights);
      float hi = max(y, max(max(yl, yr), max(yt, yb)));
      float lo = min(y, min(min(yl, yr), min(yt, yb)));
      float edge = smoothstep(0.16, 0.52, (hi - lo) / (hi + 0.055));
      vec3 mean = (l + r + t + b) * 0.25;
      vec3 delta = mean - c;
      vec3 limit = c * 0.12 + 0.006;
      vec3 sharp = c - clamp(delta, -limit, limit) * (0.10 + 0.035 * uDetail);
      vec3 aa = c + delta * 0.32;
      // Follow the edge on Quality; Ultra extends the footprint along it.
      if (uDetail > 1.5 && edge > 0.0) {
        vec2 tangent = vec2(yt - yb, yr - yl);
        float span = max(abs(tangent.x), abs(tangent.y));
        vec2 dir = px * tangent / max(span, 0.001);
        vec3 along = (tap(vUv + dir * 0.65) + tap(vUv - dir * 0.65)) * 0.5;
        if (uDetail > 2.5) {
          vec3 farPair = (tap(vUv + dir * 1.4) + tap(vUv - dir * 1.4)) * 0.5;
          along = mix(along, farPair, 0.28);
        }
        aa = mix(aa, along, 0.46 * smoothstep(0.0, hi - lo, span));
      }
      // Don't spread a hot specular sample across a dark silhouette.
      return max(mix(sharp, min(aa, c * 1.5 + 0.14), edge), vec3(0.0));
    }

    void main() {
      vec2 d = vUv - 0.5;
      float r2 = dot(d, d);
      vec3 c = tap(vUv);
      if (!uFast && uDetail > 0.5) {
        c = resolveDetail(c);
        float mask = smoothstep(0.29, 0.74, sqrt(r2)) * uSpeedNorm;
        if (mask > 0.002) {
          vec2 stepDir = d * (mask * 0.0115);
          c = c * 0.40 + tap(vUv - stepDir * 0.55) * 0.27
            + tap(vUv - stepDir * 1.15) * 0.20 + tap(vUv - stepDir * 1.85) * 0.13;
        }
      }
      if (uWake.w > 0.0) {
        vec2 dims = vec2(textureSize(tDiffuse,0));
        vec2 delta = (vUv-uWake.xy)*dims*uWake.z/(uDepthCamera.z*vec2(0.32,0.24));
        float r = dot(delta,delta);
        if (r<1.0) {
          float dep = textureLod(tSceneDepth,vUv,0.0).r;
          float z = uDepthCamera.x*uDepthCamera.y / (uDepthCamera.y-dep*(uDepthCamera.y-uDepthCamera.x));
          float offset = sin(delta.y*12.0-uTime*17.0+delta.x*4.0);
          c = mix(c,tap(vUv+vec2(offset/dims.x,0.0)),uWake.w*(1.0-r)*smoothstep(-0.4,0.0,z-uWake.z));
        }
      }
      if (uRain > 0.0) c = wetBounce(c, vUv);
      if (uDetail > 1.5) c *= contactLight(vUv);
      // Composite bloom and transform HDR to display space just once.
      if (uBloomOn > 0.0) {
        vec4 glow = textureLod(tBloom, vUv, 0.0);
        c += glow.rgb * glow.a * uBloomOn;
      }
      // The lens data starts at top left, unlike the WebGL scene target.
      if (uLens.x > 0.0) {
        vec4 bead = textureLod(tLens, vec2(vUv.x, 1.0 - vUv.y), 0.0);
        if (bead.a > 0.01) {
          vec2 n = bead.rg * 2.0 - bead.a;
          vec3 bent = tap(vUv - n * vec2(uLens.x, -uLens.y));
          c = mix(c, bent * (0.94 - 0.52 * dot(n,n)), bead.a) + vec3(0.86,0.95,1.0) * bead.b;
        }
      }
      #ifdef TONE_MAPPING
        c = toneMapping(c);
      #endif
      c = clamp(linearToOutputTexel(vec4(c, 1.0)).rgb, 0.0, 1.0);

      // Warm solar broadcast lens halation + delicate anamorphic streak when facing sun azimuth
      if (uSunVis > 0.005) {
        vec2 sd = vUv - uSunScreen;
        float sDist = length(sd * vec2(1.77, 1.0));
        float halo = exp(-sDist * 2.4) * 0.075 + exp(-sDist * 7.0) * 0.065;
        float anam = exp(dot(abs(sd), vec2(-2.2, -32.0))) * 0.032;
        float visibility = 1.0;
        if (uDetail > 1.5 && all(lessThan(abs(uSunScreen - 0.5), vec2(0.5)))) {
          // Blend nearby rays so a single fence wire cannot switch off the sun.
          vec4 depths = vec4(textureLod(tSceneDepth,uSunScreen+vec2(0.003,0.0),0.0).r,
                            textureLod(tSceneDepth,uSunScreen-vec2(0.003,0.0),0.0).r,
                            textureLod(tSceneDepth,uSunScreen+vec2(0.0,0.005),0.0).r,
                            textureLod(tSceneDepth,uSunScreen-vec2(0.0,0.005),0.0).r);
          visibility = dot(smoothstep(vec4(0.9996),vec4(0.99995),depths),vec4(0.25));
        }
        c += vec3(1.0, 0.87, 0.66) * (halo + anam) * uSunVis * visibility;
      }

      // Monaco Tunnel Louis II eye-adaptation: gentle interior shadow lift + brief sunlit glare on exit
      if (uTunnel > 0.005) {
        c *= 1.0 + uTunnel * 0.14;
        c += vec3(0.012, 0.008, 0.002) * uTunnel;
      }
      if (uTunnelExit > 0.005) {
        c += vec3(1.0, 0.95, 0.84) * (uTunnelExit * 0.24 * (1.0 - r2 * 0.35));
      }

      float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
      // Subtle sRGB split-tone: neutral-cool deep shadows, warm sunlit highlights
      c += mix(vec3(-0.004, -0.001, 0.006), vec3(0.010, 0.004, -0.005), smoothstep(0.18, 0.85, luma));
      // Gentle vibrance boost without oversaturating
      c = mix(vec3(luma), c, 1.06);
      // Smooth non-crushing perceptual S-curve micro-contrast
      vec3 scurve = smoothstep(vec3(0.0), vec3(1.0), c);
      c = mix(c, scurve, 0.14);
      // Subtle photographic lens vignette
      float vig = 1.0 - r2 * 0.19;
      c *= vig;

      // Screen-locked interleaved dither: no animated shimmer on sky or paint.
      float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
      c += grain * 0.004;

      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }
  `,
};
import { TrackSpline } from './track/trackSpline.js';
import { F1Physics, COMPOUNDS, bodyPitchForAccel, bodyRollForAccel } from './physics/f1Physics.js';
import { createTrackTextures } from './scene/textures.js';
import { SkyAndLighting } from './scene/skyAndLighting.js';
import { buildInterlagosWorld, disposeWorld, worldSteps, setRoadRain } from './scene/interlagosWorld.js';
import { F1CarModel, LIVERIES, liveryMark, HELMET_DESIGNS, setCustomDesign, setCustomHelmetDesign } from './car/carModel.js';
import { initTabSounds, playTabClick, setUiSoundVolume } from './ui/uiSound.js';
import { initFullscreen } from './ui/fullscreen.js';
import {
  decodeDesign, encodeDesign, optimiseDesign, designSwatch, nearestLivery, helmetFromDesign,
  normalizeDesignLibrary, packDesignLibrary, loadLocalDesignLibrary, saveLocalDesignLibrary, newDesignId,
} from './car/customDesign.js';
import { MultiplayerClient } from './net/mpClient.js';
import { MultiplayerOverlay, escapeHtml } from './net/mpOverlay.js';
import { KeyBindingsManager, ACTION_DEFS, KEY_PRESETS, formatKeyCode } from './input/keyBindings.js';
import { TouchControls } from './input/touchControls.js';
import { IS_PHONE, slimTextures, tunePhoneRenderer, showProblem } from './phone.js';
import { VFXSystem } from './scene/vfx.js';
import { crashSeverity, isWheelRub } from './scene/crashDebris.js';
import { Qualifying } from './race/qualifying.js';
import { Stewards, PENALTY_LEVELS, DEFAULT_PENALTIES } from './race/stewards.js';
import { Crossfade } from './ui/crossfade.js';
import { circuitWeather, forgetWeather, rememberWeather } from './track/circuitWeather.js';
import { bootCircuit, bootStage, finishBoot, abortBoot } from './ui/boot.js';
import { chooseRenderer, rendererUrl, wantsWebGPU, gpuFailure } from './ui/rendererChoice.js';
import { Graphics } from './ui/graphics.js';
import { bindFrameAdvice } from './ui/frameAdvice.js';
import { NameTags } from './net/nameTags.js';
import { ModeFx } from './car/modeFx.js';
import { F1Audio, DEFAULT_AUDIO_MIX, ENGINE_SOUNDS } from './audio/f1Audio.js';
import { TeamRadio } from './audio/teamRadio.js';
import { AIRivalManager, AI_DIFFICULTY, GhostCar } from './car/aiAndGhost.js';
import { TelemetryHUD } from './ui/hud.js';
import { MainMenu, circuitLine } from './ui/mainMenu.js';
import { GarageStudioPreview, bindGarageCarousel } from './ui/garagePreview.js';
import { renderKeyboardLayout } from './ui/keyboardLayout.js';
import { isInMonzaOpenChicane } from './track/monzaChicane.js';
import { loadTrackDefinition, getTrackCatalogEntry } from './track/trackRegistry.js';
import { PitCrewRig, PIT_WHEEL_GUN_TIMES } from './scene/pitCrewRig.js';
import {
  resolvePitConfig,
  PIT_LIMIT_MPS,
  MANDATORY_PIT_MIN_LAPS,
  MANDATORY_RULE_PENALTY_SEC,
  isInPitWrapSpan,
  isInPitWallSpan,
  getPitWallOffset,
  signedTrackDelta,
  getPitEntryTarget,
  getPitExitTarget,
} from './track/pitLanePath.js';
import { profileStore } from './services/profileStore.js';
import { DamageDirector } from './car/damageDirector.js';
import { DAMAGE_LEVELS, describeDamage } from './car/damage.js';

const SETUP_PRESETS = {
  highdf:   { label: 'High DF',  frontWingPct: 50, brakeBiasPct: 57, arbFrontPct: 50, diffLockPct: 55 },
  balanced: { label: 'Balanced', frontWingPct: 45, brakeBiasPct: 58, arbFrontPct: 54, diffLockPct: 60 },
  lowdrag:  { label: 'Low Drag', frontWingPct: 39, brakeBiasPct: 59, arbFrontPct: 58, diffLockPct: 70 },
};

// Rows of buttons for the same choice in the main menu, the race setup and the garage
const PRESET_ROWS = ['setup-preset', 'menu-preset'];
/** What "Reset settings" in the Garage goes back to: the values a new player starts with. */
const CUSTOM_DESIGN_KEY = 'f1_gn_custom_design_v1'; // (the design studio page keeps its design under the same name)
const TEAM_MATE = 3; // which rival wears the player's own design with them
const DEFAULT_SETTINGS = {
  handling: 'simfun', aiLevel: 'club', racingLineMode: 'off', tireWearRate: 1, damage: 'off', penalties: DEFAULT_PENALTIES, ghostEnabled: true, radarMode: 'auto',
  frontWingPct: 45, brakeBiasPct: 58, arbFrontPct: 54, diffLockPct: 60, steerSensPct: 100, tcLevel: 1, absLevel: 1, gearbox: 'hybrid',
  engineSound: 'deep',
  teamRadio: 'on',
  radioChatter: 'med',
};
const DAMAGE_ROWS = ['menu-damage'];

const TRACK_LIMIT_GAIN_MIN = 0.10; // only count an off-track excursion when it is > 0.10 s faster than a fair legal line
const CUT_GAIN_LIMIT = 2.0; // seconds gained by leaving the road that cost 5 seconds on the spot
const CAMERA_MODES = ['T-CAM', 'T-CAM HI', 'COCKPIT', 'CHASE', 'NOSE', 'TRACKSIDE'];
const REPLAY_CAMS = ['tv', 'heli', 'low', 'tcam', 'chase'];
const REPLAY_HZ = 20; // 20 Hz smoothly interpolated at display FPS -> ~4.4 MB for a full 5L GP, ~33 MB for a full 36L GP!
const REPLAY_CHUNK_FRAMES = 1200; // 60s per flat Float32Array chunk (zero GC during recording!)
const REPLAY_MAX_FRAMES = 60 * 60 * REPLAY_HZ; // up to 60 full minutes (covers a full 36-lap GP!)
const REPLAY_AI_STRIDE = 14; // x,y,z,yaw,pitch,roll,spin,steer,drs,speed,s,gear,rpm,flags

class InterlagosSim {
  constructor(initialTrackDef, {gpu, fallback}) {
    this.gpu = gpu;
    this.gpuFallback = fallback;
    // How long each part of starting up takes, in milliseconds (shown by ?profile=1 and __INTERLAGOS__.bootTimes())
    this.bootMs = {};
    let bootPrev = performance.now();
    const bootMark = (name) => {
      const now = performance.now();
      this.bootMs[name] = +(now - bootPrev).toFixed(1);
      bootPrev = now;
    };
    this.canvas = document.getElementById('sim-canvas');
    this.stageEl = document.getElementById('game-stage');
    const initStage = this._computeStageSize();
    this.renderer = gpu?.renderer ?? new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: !IS_PHONE, // the scene is drawn into the finishing chain's buffer, so this only costs memory on a phone
      powerPreference: 'high-performance',
    });
    tunePhoneRenderer(this.renderer);
    this.canvas.addEventListener('webglcontextlost', () => showProblem('the phone or browser took the graphics memory back.'));
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(initStage.w, initStage.h, false);
    this.renderer.shadowMap.enabled = true;
    if (!IS_PHONE) this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.info.autoReset = false; // report cumulative draw calls & triangles across shadow + scene + bloom passes!

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, initStage.w / initStage.h, 0.12, 4800);
    this.camera.layers.enable(1);
    this.camera.layers.enable(2);
    this.camera.layers.enable(3);
    this.graphics = new Graphics();

    if (gpu) {
      Object.assign(this, gpu.createGpuComposer(this.renderer, this.scene, this.camera));
    } else {
      // Half-resolution HDR Bloom Post-Processing (1.32 threshold -> glows brake rotors, rain lights, sparks & shift LEDs, never paint!)
      this.composer = new EffectComposer(this.renderer);
      this.composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, Math.floor(initStage.w * 0.5)), Math.max(1, Math.floor(initStage.h * 0.5))),
        0.16,
        0.26,
        1.32
      );
      // The finishing chain used to copy the whole full-resolution picture four times per frame (clean-up, bloom
      // overlay, tone mapping, grade). On a large or Retina screen those copies cost as much as drawing the whole
      // scene. They are now ONE pass: the grade reads the raw picture and does the clean-up, the bloom overlay and
      // the tone mapping itself, with the same maths as before.
      //  - bloom: its bright-pass does the clean-up for its own input, and its last step (laying the glow over the
      //    full-size picture) is switched off; the grade adds the glow instead.
      const hp = this.bloomPass.materialHighPassFilter;
      hp.fragmentShader = hp.fragmentShader.replace(
        'vec4 texel = texture2D( tDiffuse, vUv );',
        `vec4 texel = texture2D( tDiffuse, vUv );
         if ( isnan( texel.r ) || isnan( texel.g ) || isnan( texel.b ) ) texel = vec4( 0.0 );
         texel = vec4( clamp( texel.rgb, 0.0, 48.0 ), 1.0 );`
      );
      hp.needsUpdate = true;
      this.bloomPass.blendMaterial.visible = false;
      this.composer.addPass(this.bloomPass);
      this.gradePass = new ShaderPass(BroadcastGradeShader);
      this.gradePass.uniforms.tBloom.value = this.bloomPass.renderTargetsHorizontal[0].texture;
      setupSceneDepth(this.composer, this.gradePass, this.camera);
      this.composer.addPass(this.gradePass);
    }

    // Live linear HDR rear-facing render target for player F1 wing mirrors (160x80 = ~2x supersampled on screen, refreshed every 3rd frame!)
    const MirrorTarget = gpu?.RenderTarget ?? THREE.WebGLRenderTarget;
    this.mirrorRT = new MirrorTarget(160, 80, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      stencilBuffer: false,
    });
    this.mirrorRT.texture.wrapS = THREE.RepeatWrapping;
    this.mirrorRT.texture.repeat.x = -1; // true horizontal optical mirror flip!
    this.mirrorRT.texture.offset.x = 1;
    this.mirrorCam = new THREE.PerspectiveCamera(50, 160 / 80, 0.35, 240);
    this.mirrorCam.userData.detailScale = 0.05; // the mirror picture is only 80 pixels tall: rivals in it use their light model sooner
    this._mirrorFrame = 0;
    this._tmpSunProj = new THREE.Vector3();
    this._tmpCamFwd = new THREE.Vector3();
    this._tmpCamRgt = new THREE.Vector3();
    this._tmpCamUp = new THREE.Vector3();
    this._tmpCamPos = new THREE.Vector3();
    this._tmpCamLook = new THREE.Vector3();
    this._tmpMirrorPos = new THREE.Vector3();
    this._tmpMirrorLook = new THREE.Vector3();
    this._tmpMirrorUp = new THREE.Vector3();

    bootMark('renderer');
    // Core systems
    this.track = new TrackSpline(initialTrackDef);
    this.trackId = this.track.id;
    this.tvCameras = this.track.tvCameras || [];
    this._switchingTrack = false;
    const maxAniso = Math.min(16, gpu ? this.renderer.getMaxAnisotropy() : this.renderer.capabilities.getMaxAnisotropy());
    bootMark('track');
    this.textures = createTrackTextures(maxAniso);
    bootMark('textures');
    this.stewards = new Stewards((sec, car) => this._givePenalty(sec, 'collision', car), (car) => this._isOut(car), (car) => this._warnCollision(car));
    this.crossfade = new Crossfade(this.canvas);
    this._currentWeather = circuitWeather(this.trackId);
    this.sky = new SkyAndLighting(this.scene, this.renderer, this._currentWeather);
    this.shadowUpdates = gpu ? this.sky.sunLight.shadow : this.renderer.shadowMap;
    bootMark('sky');
    const built = buildInterlagosWorld(this.scene, this.track, this.textures);
    slimTextures(this.scene);
    bootMark('world');
    this.world = built.world;
    this.graphics.tagWorld(this.world, this.textures);
    this.graphics.stats.reset();
    this.startLightMats = built.startLightMats;
    this.setRacingLineWorldMode = built.setRacingLineMode;
    this.updateRacingLineWorld = built.updateRacingLine;
    this.racingLineMode = 'off';
    try {
      const savedLine = typeof localStorage !== 'undefined' && localStorage.getItem('interlagos_racing_line_v1');
      if (savedLine === 'off' || savedLine === 'corners' || savedLine === 'full') {
        this.racingLineMode = savedLine;
      }
    } catch (_e) {
      // ignore storage errors
    }

    const carExtra = {
      carbonNormal: this.textures.carbonNormal,
      flakeNormal: this.textures.flakeNormal,
      carAoMap: this.textures.carAoMap,
    };
    this.physics = new F1Physics(this.track);
    this.surfaceRain = new SurfaceRain(gpu?.coatSurface);
    this.carModel = new F1CarModel(this.textures.carbonMap, {
      surfaceRain: this.surfaceRain,
      livery: 'silver',
      mirrorTex: this.mirrorRT.texture,
      ...carExtra,
    });
    this.scene.add(this.carModel.root);
    this.garagePreview = new GarageStudioPreview(this.renderer, this.scene, this.carModel, gpu?.PMREMGenerator);
    this.modeFx = new ModeFx(this.carModel.root);
    this._reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    slimTextures(this.scene);
    bootMark('playerCar');

    this.vfx = new VFXSystem(this.scene, this.textures.smokeMap, this.textures.skidMap);
    this.audio = new F1Audio();
    this.radio = new TeamRadio(
      () => this.audio?.ctx,
      () => this.audio?.volumes?.master ?? 0.9,
      async () => (profileStore.user?.getIdToken ? profileStore.user.getIdToken() : ''),
      (active) => this.audio?.setRadioDucking?.(active)
    );
    bootMark('vfxAudio');
    this.ai = new AIRivalManager(this.scene, this.track, this.textures.carbonMap, carExtra);
    slimTextures(this.scene);
    bootMark('rivals');
    this.ai.onPitEvent = ({ code, fromComp, toComp, duration, lap }) => {
      if (this.race && this.race.isRace) {
        const pL = (fromComp || 'soft')[0].toUpperCase();
        const nL = (toComp || 'medium')[0].toUpperCase();
        this.race.events.push({ lap, kind: 'info', text: `🔧 ${code} PITTED ${duration.toFixed(1)}s (${pL} → ${nL})` });
        if (this.race.phase === 'racing') {
          this.hud.showToast(`📻 ${code} BOXED FOR ${(toComp || 'hard').toUpperCase()} TIRES (${duration.toFixed(1)}s)`, 2.2);
        }
      }
    };
    this.pitCrewRig = null; // Lazy-loaded on first pit entry -> 0 GPU draw calls during normal racing!
    this.ghost = new GhostCar(this.scene, this.textures.carbonMap);
    this.hud = new TelemetryHUD(this.track);
    this.damage = new DamageDirector(this);
    this.quali = new Qualifying(this);
    this.nameTags = new NameTags(this.scene);

    // State
    this.started = false;
    this.paused = false;
    this._pausedBySetup = false;
    this.menuOpen = false;
    this.ghostEnabled = true;
    this.sessionMode = 'race'; // 'race' (Standing-Start GP) | 'trackday' | 'timetrial'
    this.race = {
      isRace: false,
      phase: 'free', // 'free' | 'lights' | 'racing' | 'finished'
      totalLaps: 5,
      gridSlot: 4, // 0=P1 .. 9=P10 (default P5 midfield!)
      lightsLit: 0,
      lightsTimer: 0,
      holdDuration: 1.25,
      goBannerTimer: 0,
      raceClock: 0,
      playerRaceDist: 0,
      prevRaceS: 0,
      displayLap: 1,
      finishTime: 0,
      finishPos: 1,
      trackLimitWarnings: 0,
      penaltySec: 0,
      offTrackCooldown: 0,
      offTrackTime: 0,
      offTrackEntrySpeed: 0,
      recentContactGrace: 0,
      contactGraceAnnounced: false,
      drsZoneLatched: false,
      wasInDrsZone: false,
      inPitLane: false,
      lapRecords: [],
      pitLog: [],
      events: [],
      stints: ['soft'],
      maxSpeedKmh: 0,
      curLapMaxSpeed: 0,
      curLapWarnings: 0,
      curLapPenalty: 0,
      curLapPit: null,
      contactCount: 0,
      contactDebouncer: 0,
      forcedWideCount: 0,
      launchLabel: 'NORMAL',
      launchRpm: 0,
    };
    this.pit = {
      requested: false,
      phase: 'none', // 'none' | 'entry' | 'service' | 'exit'
      prevCompound: 'soft',
      nextCompound: 'hard',
      s: 4090,
      lat: -10,
      speed: 22.22,
      serviceTimer: 0,
      serviceDuration: 2.4,
      gunsFired: 0,
      stops: 0,
      limiterOffAnnounced: false,
      jackLiftY: 0,
      entryLatOffset: 0,
      entryYawOffset: 0,
    };
    this.camIndex = 0; // Starts in T-CAM (iconic F1 broadcast + best apex & elevation feel!)
    this.customCamera = null; // Used by showcase/critic inspection hook
    this.camSmoothYaw = this.physics.yaw;
    this.camSmoothPitch = this.physics.roadPitch || 0;
    this.camPos = new THREE.Vector3();
    this.camLook = new THREE.Vector3();
    this.shakePhase = 0;

    // Input state
    this.keys = new Set();
    this.drsToggleQueued = false;
    this.shiftQueued = null;
    this.usingGamepad = false;
    this.prevGpDrs = false;
    this.prevGpCam = false;
    this.prevGpReset = false;

    // Timing & Sector tracking
    this.timing = {
      lap: 1,
      lapTime: 0,
      bestLap: Infinity,
      sessionBestLap: Infinity,
      sessionLapsCompleted: 0,
      currentSector: 0,
      sectorsHit: 0,
      sectorStartTime: 0,
      lastSectors: [0, 0, 0],
      bestSectors: [Infinity, Infinity, Infinity],
      bestSplitsByS: null,
      curSplitsByS: new Float32Array(Math.max(44, Math.ceil(this.track.totalLength / 100))), // split time every ~100m
      liveDelta: NaN,
      lapValid: true,
      lastTrackS: this.physics.trackS,
      recentLaps: [], // up to 5 most recent completed laps [{ lap, time, isBest }]
    };

    // Fixed-timestep 240 Hz physics loop!
    this.fixedDt = 1 / 240;
    this.accumulator = 0;
    this.simTime = 0;
    this.lastFrameMs = performance.now();
    this.fps = 60;
    this.avgFrameMs = 16.67;
    this.simMs = 0.2;
    this.mirrorCalls = this.mirrorTriangles = 0;
    this.lastCalls = 0;
    this.lastTriangles = 0;

    // Full-race (up to 60 min / 36 laps!) 20 Hz chunked Float32Array multi-car F1 TV broadcast recorder!
    // Layout per frame (stride = 28 + numAI * 14 floats):
    //   [0]=t, [1..3]=x,y,z, [4..6]=yaw,pitch,roll, [7..9]=rp,rb,heave, [10]=s, [11]=kmh, [12]=gear, [13]=rpm,
    //   [14..15]=thr,brk, [16..17]=stIn,stAng, [18]=flags(1:drs|2:ers|4:ot), [19]=lap,
    //   [20..23]=wSpin[0..3], [24..27]=wBTemp[0..3],
    //   [28..]=ai[i*14 + 0..13]: x,y,z,yaw,pitch,roll,spin,steer,drs,speed,s,gear,rpm,flags(1:brk|2:ers|4:pit|8:hidden)
    const numAI = this.ai.cars.length;
    const replayStride = 28 + numAI * REPLAY_AI_STRIDE;
    const makeProxyPhys = () => ({
      x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, pitch: 0, roll: 0, roadPitch: 0, roadBank: 0, heave: 0,
      trackS: 0, speed: 0, speedKmh: 0, vLong: 0, vLat: 0, beta: 0,
      gear: 1, rpm: 4200, throttle: 0, brake: 0, steerInput: 0, steerAngle: 0,
      drsActive: false, drsAvailable: false, ersActive: false, overtakeActive: false, ersEnergy: 1,
      axFilt: 0, ayFilt: 0, kerbRumbleAudio: 0, kerbPan: 0, gravelAudio: 0,
      frontScrubAudio: 0, frontLoadPan: 0, rearHowlAudio: 0, lockupAudio: 0,
      wheelspinAudio: 0, wheelspinAmount: 0, rearSpinSlipVel: 0, rearSpinPan: 0,
      tcCut: 0, limiterCut: false, barrierHit: 0,
      upshiftTimer: 0, downshiftTimer: 0, backfireTimer: 0, boostLiftTimer: 0, turboBoost: 0.3,
      slipstream: 0, dirtyAir: 0,
      setup: this.physics.setup,
      wheels: [0, 1, 2, 3].map((i) => ({
        isFront: i < 2, spinAngle: 0, steerAngle: 0, brakeTemp: 180, bumpY: 0, fz: 2800,
        lockup: 0, wheelspin: 0, skidIntensity: 0, surface: 0,
      })),
    });
    this.replay = {
      active: false,
      playing: true,
      speed: 1,
      camMode: 'tv', // 'tv' | 'heli' | 'low' | 'tcam' | 'chase'
      targetIdx: -1, // -1 = local player, 0..numAI-1 = watched rival (remote human or AI!)
      drivers: [],
      cursorSec: 0,
      accum: 0,
      count: 0,
      recClock: 0,
      stride: replayStride,
      numAI,
      chunks: [new Float32Array(REPLAY_CHUNK_FRAMES * replayStride)],
      fromResults: false,
      fromMpPodium: false,
      fromMpLobby: false,
      prevPaused: false,
      savedLive: null,
      activeTowerIdx: 0,
      towerHoldSec: 0,
      lowCamS: -1,
      lowCamSide: 1,
      lowCamLat: 0,
      smoothLook: new THREE.Vector3(),
      smoothLookInit: false,
      proxyPhys: makeProxyPhys(),
      focusPhys: makeProxyPhys(),
      activeFocusPhys: null,
    };
    this.docHidden = false;

    this.keyBindings = new KeyBindingsManager();
    this._listeningKeyAction = null;

    this._bindEvents();
    this._bindUI();
    this._initKeybindingsUI();
    this._initMultiplayer();
    this._useWeather(this._currentWeather);
    this.mainMenu = new MainMenu(this);
    this.championship = new Championship(this);
    this.lapLab = new LapLab(this);
    this._applyTrackChrome();
    this._exposeDebugAPI();

    // Sync initial visual pose
    this.carModel.syncFromPhysics(this.physics, 0);
    this._applyUrlShotPreset();
    // ?profile=1[&pcam=CHASE][&shot=...]: start a session, measure where the frame time goes and print it on the page
    {
      const q = new URLSearchParams(window.location.search);
      if (q.get('profile') === '1' && !gpu) {
        setTimeout(() => {
          const api = window.__INTERLAGOS__;
          if (!q.get('shot')) api.start();
          if (q.get('ps')) api.teleport(Number(q.get('ps')), Number(q.get('pv')) || 200, 0); // ?ps=metres round the lap
          if (q.get('pcam')) api.setCameraMode(q.get('pcam'));
          const pdpr = Number(q.get('pdpr')); // pretend to be a bigger / sharper screen: render at this pixel ratio
          if (pdpr > 0) {
            this.renderer.setPixelRatio(pdpr);
            this.composer?.setPixelRatio(pdpr);
            window.dispatchEvent(new Event('resize'));
          }
          setTimeout(() => {
            const pre = document.createElement('pre');
            pre.id = 'perf-profile';
            pre.style.cssText = 'position:fixed;inset:0;z-index:99999;margin:0;padding:8px;overflow:auto;background:#000c;color:#9f9;font:10px monospace;white-space:pre-wrap';
            try {
              const p = api.profile(40);
              // ms = what a frame costs with the graphics card included (middle of three runs, +- how far the runs differed);
              // main thread = the part of it spent handing the drawing commands over
              const row = (o) => `${o.ms} ms +-${o.spread} (main thread ${o.cpu}), ${o.calls} calls, ${o.tris} tris`;
              const car = (c) => c ? `tris ${c.tris}, verts ${c.verts}, calls ${c.calls}, shadowTris ${c.shadowTris}, shadowCalls ${c.shadowCalls}\n` + c.top.map((t) => `   ${t.tris} ${t.shadow ? 'S' : '-'} ${t.mat} ${t.name} ${t.path}`).join('\n') : 'none';
              pre.textContent = [
                `PROFILE view=${p.view} size=${p.size} dpr=${p.pixelRatio} rivals=${p.rivals} shadowMap=${p.shadowMap} fpsNow=${this.fps.toFixed(1)} frameMsNow=${this.avgFrameMs.toFixed(1)} gameLogicMs=${(this.simMs || 0).toFixed(2)} screen=${window.innerWidth}x${window.innerHeight}@${window.devicePixelRatio}`,
                ...['all', 'noPostFx', 'noPlayerCar', 'noRivals', 'noCars', 'carsOnly', 'noShadowPass', 'noShadowNoPostFx', 'mirrorPass'].map((k) => p[k] ? `${k}: ${row(p[k])}` : `${k}: n/a`),
                'STARTUP ms ' + Object.entries(this.bootMs).map(([k, v]) => `${k}:${v}`).join('  '),
                `PLAYER ${car(p.playerCar)}`,
                `RIVAL ${car(p.rivalCar)}`,
                'REST ' + p.rest.map((x) => `${x.name}:${x.tris}/${x.calls}`).join('  '),
                `SCENERY in view (base ${p.sceneryBase} ms; saves = ms gained with it hidden)`,
                ...p.scenery.map((x) => `   ${x.tris} tris ${x.calls} calls ${x.saves !== undefined ? 'saves ' + x.saves : ''} | ${x.name} | ${x.mat}`),
                'END',
              ].join('\n');
            } catch (e) {
              pre.textContent = 'PROFILE ERROR ' + (e && e.stack || e);
            }
            document.body.appendChild(pre);
          }, 4000);
        }, 3000);
      }
    }
    this._checkUrlInviteCode();
    bootMark('hudMenus');

    // Build every shader in the background before the first picture is drawn. Built on first use, each one made the
    // page wait for the graphics driver in turn: half a second or more of frozen page on top of the loading above.
    // Here they are all handed over at once, the page stays responsive while the driver works through them, and
    // drawing starts as soon as they are ready. (Nothing is simulated meanwhile, so a session cannot start unseen.)
    if (gpu) {
      // Compile with the actual coordinate system and world transforms, not
      // an identity camera at the circuit origin. Prime rival pipelines too.
      this.camera.coordinateSystem = this.renderer.coordinateSystem;
      this.camera.updateProjectionMatrix();
      this._updateCamera(0.016);
      this.camera.updateMatrixWorld();
      this.scene.updateMatrixWorld(true);
    }
    bootStage(4, gpu ? 'WebGPU' : fallback ? 'WebGL fallback' : 'WebGL', this.track.shortName);
    this._shadersReady = false;
    this._drewFirstFrame = false;
    const bootStart = bootPrev - Object.values(this.bootMs).reduce((a, b) => a + b, 0);
    const startDrawing = () => {
      if (this._shadersReady) return;
      this._shadersReady = true;
      this.bootMs.shaderWait = +(performance.now() - bootPrev).toFixed(1); // page responsive during this wait
    };
    try {
      // the scene is drawn into the finishing chain's own buffer, not straight to the screen: build the shaders for that
      this.renderer.setRenderTarget(this.composer.renderTarget1);
      const prepared = this.renderer.compileAsync(this.scene, this.camera);
      prepared.then(startDrawing, gpu ? err => this._gpuError(err) : startDrawing);
      this.renderer.setRenderTarget(null);
      setTimeout(startDrawing, 5000); // never leave a black picture if the driver does not report back
    } catch (_e) {
      this.renderer.setRenderTarget(null);
      startDrawing();
    }
    bootMark('shaderSetup');
    this.bootMs.frozen = +Object.values(this.bootMs).reduce((a, b) => a + b, 0).toFixed(1); // one unbroken freeze
    this._bootStart = bootStart;
    this._nextRender = gpu ? (t) => {
      if (this._gpuFailed) return;
      try { this._loop(t); } catch (err) { this._gpuError(err); }
    } : (t) => this._loop(t);
    this._nextRender(performance.now());
  }

  /**
   * Go to another circuit. Asking for a different one while the first is still being built drops that work and turns to
   * the new wish; the promise settles once the last one asked for is there.
   */
  selectTrack(trackId, opts = {}) {
    const id = getTrackCatalogEntry(trackId).id;
    this._trackWish = { id, opts };
    if (!this._switchingTrack && id === this.trackId && !opts.force) {
      this._applyTrackChrome();
      return Promise.resolve();
    }
    if (!this._switchingTrack) {
      this._switchingTrack = true;
      this._switchJob = this._switchTracks();
    }
    return this._switchJob;
  }

  async _switchTracks() {
    this.mainMenu?.refreshDriveLabel();
    try {
      for (let wish = this._trackWish; wish.id !== this.trackId || wish.opts.force; wish = this._trackWish) {
        wish.opts.force = false;
        await this._switchTrack(wish);
      }
    } catch (err) {
      console.error('[TrackSwitch] failed to load circuit:', err);
      this.hud?.showToast('FAILED TO LOAD CIRCUIT MODULE', 2.4);
    } finally {
      this.crossfade.release();
      this._switchingTrack = false;
      this._applyTrackChrome();
    }
  }

  /** The next frame, or a moment later when the page is hidden and draws none. */
  _nextFrame() {
    return new Promise((done) => {
      const t = setTimeout(done, 60);
      requestAnimationFrame(() => {
        clearTimeout(t);
        done();
      });
    });
  }

  /** Runs a generator to its end a few milliseconds per frame, so the menu stays alive. Null: `wanted` said stop. */
  async _inSlices(steps, wanted) {
    let t0 = performance.now();
    for (let r = steps.next(); ; r = steps.next()) {
      if (r.done) return r.value ?? true;
      if (performance.now() - t0 > (this.started ? 40 : 6)) {
        await this._nextFrame();
        if (!wanted()) return null;
        t0 = performance.now();
      }
    }
  }

  async _switchTrack(wish) {
    const wanted = () => this._trackWish === wish;
    const def = await loadTrackDefinition(wish.id);
    if (!wanted()) return;

    // 1. Build the new circuit out of sight. The old one stays on the screen meanwhile, and moves.
    const track = new TrackSpline(def, true);
    if (!(await this._inSlices(track.steps, wanted))) return;
    const built = await this._inSlices(worldSteps(track, this.textures), wanted);
    if (!built) return; // (nothing of it has reached the graphics card yet)
    slimTextures(built.world);

    // A phone has no room for two circuits on its graphics chip: there the old one goes first, behind a still picture
    const dropOld = () => {
      if (this.world) disposeWorld(this.scene, this.world, this.textures);
      this.world = null;
    };
    const still = !document.hidden && this._drewFirstFrame;
    if (IS_PHONE) {
      if (still) this.crossfade.hold(() => this._drawPicture());
      dropOld();
    }

    // 2. Hand its textures and shaders to the graphics card before it is needed on the screen
    const textures = new Set();
    built.world.traverse((o) => {
      for (const m of [].concat(o.material || [])) for (const v of Object.values(m)) if (v?.isTexture) textures.add(v);
    });
    let t0 = performance.now();
    for (const tex of textures) {
      this.renderer.initTexture(tex);
      if (performance.now() - t0 > 6) {
        await this._nextFrame();
        t0 = performance.now();
      }
    }
    this.renderer.setRenderTarget(this.composer.renderTarget1);
    const shaders = this.renderer.compileAsync(built.world, this.camera, this.scene);
    this.renderer.setRenderTarget(null);
    await Promise.race([shaders.catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);

    // 3. Change over in one go, behind a still picture that then fades
    if (still && !IS_PHONE) this.crossfade.hold(() => this._drawPicture());
    dropOld();
    this._installTrack(track, built);
    if (!wish.opts.silent) this.hud.showToast(`🏁 LOADED ${track.shortName} • ${track.gpName}`, 2.1);
    for (let i = 0; i < 3; i++) await this._nextFrame(); // the first frames are the heavy ones
    this.crossfade.release();
  }

  _drawPicture() {
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  _installTrack(track, built) {
    try { localStorage.setItem('f1_gn_active_track_v1', track.id); } catch {}
    this._resetPitState();
    if (this.pitCrewRig) {
      this.pitCrewRig.dispose();
      this.pitCrewRig = null;
    }
    this.track = track;
    this.trackId = track.id;
    this.tvCameras = track.tvCameras || [];
    this.scene.add(built.world);
    this.world = built.world;
    this.graphics.syncDetail(this);
    this.graphics.tagWorld(this.world, this.textures);
    this.graphics.stats.reset();
    this.startLightMats = built.startLightMats;
    this.setRacingLineWorldMode = built.setRacingLineMode;
    this.updateRacingLineWorld = built.updateRacingLine;
    this.setRacingLineWorldMode?.(this.racingLineMode);
    this.physics.setTrack(track);
    this.ai.setTrack(track);
    this._useWeather(circuitWeather(track.id));
    this.hud.setTrack(track);
    this.vfx.resetMarks();
    this.vfx.clearDebris();
    this.ghost.resetSession();
    this._clearReplayBuffer();

    const splitBins = Math.max(44, Math.ceil(track.totalLength / 100));
    this.timing.curSplitsByS = new Float32Array(splitBins);
    this.timing.recentLaps = [];
    this.timing.sessionLapsCompleted = 0;
    this.timing.sessionBestLap = Infinity;
    this._loadPersonalBest(this.physics.setup.handling);
    this._syncTimingAfterJump(this.physics.trackS);

    if (this.started) {
      if ((this.quali.active || this.quali.grid) && !this.mp?.room) {
        this.quali.startAlone(); // a new circuit needs a new grid
      } else if (this.sessionMode === 'race') {
        this.startStandingRace(this.race.totalLaps);
      } else {
        this.race.isRace = false;
        this.race.phase = 'free';
        this.ai.setVisible(this.sessionMode !== 'timetrial');
      }
    }

    this.camSmoothYaw = this.physics.yaw;
    this.camSmoothPitch = this.physics.roadPitch || 0;
    this.carModel.syncFromPhysics(this.physics, this.simTime);
    this.sky.update(
      { x: this.physics.x, y: this.physics.y, z: this.physics.z },
      this.simTime,
      { fx: Math.sin(this.physics.yaw), fz: Math.cos(this.physics.yaw) }
    );
    this._updateCamera(0.016);
    this.shadowUpdates.needsUpdate = true;
    if (this._garageOpen && !this.garagePreview?.isActive()) this._garageFreezeDirty = true;
    this._renderAccountUI(profileStore.getSnapshot());
  }

  /** Sync Title Screen, Flag Stripe, HUD labels, Garage Hub & AI time estimates to the active circuit. */
  _applyTrackChrome() {
    const tr = this.track;
    const km = ((tr.def?.lengthM || tr.totalLength) / 1000).toFixed(3);
    const dirWord = tr.direction === 'CW' ? 'Clockwise' : 'Counter-Clockwise';
    const colors = tr.theme?.flagColors || ['#00843d', '#ffd000', '#0b3b9c'];

    document.title = `${tr.shortName} F1 — ${tr.gpName} Driving Simulator`;
    this.canvas.setAttribute('aria-label', document.title);
    const f1 = document.getElementById('flag-s1');
    const f2 = document.getElementById('flag-s2');
    const f3 = document.getElementById('flag-s3');
    if (f1) f1.style.background = colors[0];
    if (f2) f2.style.background = colors[1];
    if (f3) f3.style.background = colors[2];

    const titleMain = document.getElementById('title-main');
    if (titleMain) titleMain.textContent = tr.shortName;
    const titleSub = document.getElementById('title-sub');
    if (titleSub) titleSub.textContent = circuitLine(getTrackCatalogEntry(tr.id));
    const metaEl = document.getElementById('start-track-meta');
    if (metaEl) metaEl.textContent = `${km} KM • ${tr.turns} TURNS • ${tr.direction || 'CCW'}`;
    this.mainMenu?.onTrackChanged(tr.id);

    const isPausedMenu = Boolean(this.started && this.menuOpen);
    this._setMenuPausedChrome(isPausedMenu);
    this._syncPillGroup('start-track', tr.id);

    const hudCircuit = document.getElementById('hud-circuit-name');
    if (hudCircuit) hudCircuit.textContent = tr.gpName;
    const hudCap = document.getElementById('hud-map-caption');
    if (hudCap) hudCap.textContent = `${tr.direction || 'CCW'} • ${km} KM`;
    const rlEye = document.getElementById('rl-eyebrow');
    if (rlEye) rlEye.textContent = `${tr.gpName} • STANDING START`;
    const pmLbCircuit = document.querySelector('.pm-lb-circuit');
    if (pmLbCircuit) pmLbCircuit.textContent = `${tr.shortName} • ${km} KM`;

    // Update weather afternoon label (e.g. São Paulo Sun ↔ Emilia Sun)
    const sunLbl = tr.theme?.weatherLabels?.afternoon || 'Afternoon Sun';
    const startSun = document.querySelector('#start-weather .pill[data-val="afternoon"]');
    setWeatherPillName(startSun, sunLbl);

    this._refreshRivalPace();
  }

  _refreshRivalPace() {
    for (const key of Object.keys(AI_DIFFICULTY)) {
      const seconds = Math.round(this.ai.estimateLapTimeSec(key));
      const pill = document.querySelector(`#start-ai .pill[data-val="${key}"] .pill-sub`);
      if (pill) pill.textContent = `~${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
    }
    this._setAiDifficultyUI?.(this.ai.difficulty, false, false);
  }

  _initKeybindingsUI() {
    const applyPresetAndSync = (presetId) => {
      if (!this.keyBindings.applyPreset(presetId)) return;
      this._setListeningKeyAction(null);
      this._syncKeybindUI();
      const pr = KEY_PRESETS[presetId];
      if (pr) this.hud?.showToast?.(`⌨ KEYS: ${pr.name.toUpperCase()}`, 1.9);
    };

    for (const containerId of ['start-key-preset', 'setup-key-preset']) {
      document.getElementById(containerId)?.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-val]');
        if (!btn) return;
        applyPresetAndSync(btn.dataset.val);
      });
    }

    document.getElementById('btn-start-custom-keys')?.addEventListener('click', () => {
      this._setSetupDrawerOpen(true);
      this._switchGarageTab?.('assists');
    });

    const altChk = document.getElementById('chk-kb-arrow-alt');
    if (altChk) {
      altChk.checked = Boolean(this.keyBindings.arrowAltEnabled);
      altChk.addEventListener('change', () => {
        this.keyBindings.arrowAltEnabled = altChk.checked;
        this.keyBindings.save();
        this._syncKeybindUI();
      });
    }

    document.getElementById('btn-kb-reset')?.addEventListener('click', () => {
      this._setListeningKeyAction(null);
      this.keyBindings.resetDefaults();
      this._syncKeybindUI();
      this.hud?.showToast?.('⌨ KEYBINDINGS RESET TO Q/A + O/P DEFAULTS', 2.0);
    });

    document.getElementById('g-keymap-grid')?.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-kb-action]');
      if (!btn) return;
      const act = btn.dataset.kbAction;
      if (this._listeningKeyAction === act) {
        this._setListeningKeyAction(null);
      } else {
        this._setListeningKeyAction(act);
      }
    });

    this._syncKeybindUI();
  }

  _setListeningKeyAction(actionId) {
    this._listeningKeyAction = actionId || null;
    const hint = document.getElementById('kb-status-hint');
    if (hint) {
      if (actionId) {
        const def = ACTION_DEFS.find((d) => d.id === actionId);
        hint.textContent = `PRESS NEW KEY FOR ${(def?.short || actionId).toUpperCase()}… (ESC TO CANCEL)`;
        hint.classList.add('is-listening');
      } else {
        hint.textContent = 'CLICK ANY KEY TO REBIND';
        hint.classList.remove('is-listening');
      }
    }
    const grid = document.getElementById('g-keymap-grid');
    if (grid) {
      for (const b of grid.querySelectorAll('button[data-kb-action]')) {
        const isMe = b.dataset.kbAction === actionId;
        b.classList.toggle('listening', isMe);
        const kbdEl = b.querySelector('kbd');
        if (kbdEl) {
          kbdEl.textContent = isMe ? 'PRESS…' : this.keyBindings.label(b.dataset.kbAction);
        }
      }
    }
  }

  _cycleTireView() {
    const view = this.hud.cycleTireView();
    this.hud.showToast({ slim: 'TIRES: SLIM', full: 'TIRES: FULL PANEL', off: 'TIRES: OFF' }[view], 1.2);
  }

  _syncKeybindUI() {
    const kb = this.keyBindings;
    const activePreset = kb.getActivePresetId();

    for (const containerId of ['start-key-preset', 'setup-key-preset']) {
      const wrap = document.getElementById(containerId);
      if (!wrap) continue;
      for (const b of wrap.querySelectorAll('button[data-val]')) {
        b.classList.toggle('active', b.dataset.val === activePreset);
      }
    }

    const altChk = document.getElementById('chk-kb-arrow-alt');
    if (altChk) altChk.checked = Boolean(kb.arrowAltEnabled);

    // 1. Rebuild interactive click-to-rebind grid inside Garage Setup Hub -> Assists & Keys
    const grid = document.getElementById('g-keymap-grid');
    if (grid) {
      grid.innerHTML = ACTION_DEFS.map((def) => {
        const isListening = this._listeningKeyAction === def.id;
        const keyTxt = isListening ? 'PRESS…' : kb.label(def.id);
        return (
          `<button type="button" class="g-key g-keybind-btn${isListening ? ' listening' : ''}" data-kb-action="${def.id}" title="Click to rebind ${escapeHtml(def.label)}">` +
            `<span class="g-keys"><kbd>${escapeHtml(keyTxt)}</kbd></span>` +
            `<em>${escapeHtml(def.label)}</em>` +
          `</button>`
        );
      }).join('');
    }

    // 2. Sync Controls dialog's interactive visual keyboard layout
    const kbMap = document.getElementById('kb-visual-map');
    if (kbMap) {
      renderKeyboardLayout(kbMap, document.getElementById('kb-readout'), kb);
    }

    // 3. Sync HUD Quick Tools <kbd> badges & key tooltips
    for (const el of document.querySelectorAll('[data-kb-badge]')) {
      const act = el.dataset.kbBadge;
      if (act) el.textContent = kb.label(act);
    }
    const setupLbl = kb.label('setup');
    const menuSetupBtn = document.getElementById('btn-menu-setup');
    if (menuSetupBtn) menuSetupBtn.title = `Open Full Car Setup, Assists & Keybindings (${setupLbl})`;
    const hudSetupBtn = document.getElementById('btn-setup');
    if (hudSetupBtn) hudSetupBtn.title = `Garage Setup Hub & Keybindings (${setupLbl})`;
    const closeSetupBtn = document.getElementById('btn-close-setup');
    if (closeSetupBtn) closeSetupBtn.title = `Close Garage Hub (Esc / ${setupLbl})`;
    const fpsBtn = document.getElementById('btn-fps-toggle');
    if (fpsBtn) fpsBtn.title = `Toggle Frame Profiler (${kb.label('perf')})`;
    const sndBtn = document.getElementById('btn-sound');
    if (sndBtn) sndBtn.title = `Toggle Audio (${kb.label('mute')})`;
  }

  _initMultiplayer() {
    this._mpActive = false;
    this._mpSendAccum = 0;
    this._mpLastSendMs = 0;
    this._mpTxTick = 0;
    this._mpTxBatch = [];
    this._mpTxPool = Array.from({ length: 12 }, () => ({}));
    this._mpHitSentAt = new Map();
    this._mpLocalContactAt = new Map();
    this._mpRaceMeta = null;
    this._mpSlotToCar = new Map();
    this._mpPodiumTimer = null;
    this._mpPodiumEndPerf = 0;
    this._mpPodiumPaused = false;
    this._mpPodiumEntries = [];
    this._mpPendingLobbyOnReplayExit = false;
    this.mp = new MultiplayerClient();

    this.mp.onEvent((evt) => {
      if (evt.type === 'pit_toast' && this._mpActive && this.started) {
        this.hud.showToast(
          `📻 ${evt.code} BOXED FOR ${String(evt.toComp || 'hard').toUpperCase()} TIRES (${evt.duration}s)`,
          2.4
        );
      } else if (evt.type === 'car_damage' && this._mpActive && this.started) {
        this.damage.receive(evt);
      } else if (evt.type === 'penalty' && this._mpActive && this.started) {
        this._onRivalPenalty(evt);
      } else if (evt.type === 'car_hit' && this._mpActive && this.started) {
        this._applyIncomingCarHit(evt);
      } else if (['quali_update', 'quali_end', 'room_state'].includes(evt.type) && this.quali.online && evt.room?.status !== 'lobby') {
        this.quali.onRoom();
      } else if (evt.type === 'race_results_update' && this._mpActive) {
        this._onMultiplayerResultsUpdate(evt);
      } else if (evt.type === 'room_state' && this._mpActive && evt.room?.status === 'lobby') {
        if (this.replay?.active) {
          this._mpPendingLobbyOnReplayExit = true;
          this.hud.showToast('🌐 PADDOCK READY FOR NEXT RACE — EXIT REPLAY WHEN DONE', 3.0);
        } else {
          this._returnToMultiplayerLobby(false);
        }
      } else if (evt.type === 'status' && (evt.status === 'disconnected' || evt.status === 'error') && this._mpActive) {
        this._clearMpPodiumCountdown();
        this._mpActive = false;
        this._syncRainControls();
        this.quali.goOffline();
        this.hud.showToast('⚠ LOST CONNECTION TO GCP MULTIPLAYER SERVER — CONTINUING OFFLINE', 3.2);
      }
    });

    this.mpOverlay = new MultiplayerOverlay(this.mp, {
      getDriverCard: () => {
        const d = profileStore.driver || {};
        return {
          name: d.name || 'Guest Driver',
          code: d.code || 'YOU',
          number: d.number || 12,
          teamName: d.teamName || 'Brasil GP',
          livery: this._sharedLivery() || d.livery || 'brasil',
          handling: this.physics?.setup?.handling || 'simfun',
          compound: rainTyre(this.physics?.setup?.compound) ? 'soft' : this.physics?.setup?.compound || 'soft',
          photoURL: profileStore.user?.photoURL || d.portraitUrl || null,
        };
      },
      getIdToken: async () => {
        try {
          if (profileStore.user?.getIdToken) {
            return await profileStore.user.getIdToken();
          }
        } catch {
          // guest mode
        }
        return null;
      },
      onLocalCompoundChange: (comp) => {
        if (!comp) return;
        this.physics.setup.compound = comp;
        this.carModel.setCompound(comp);
        this._syncPillGroup?.('setup-compound', comp);
        this._syncPillGroup?.('menu-compound', comp);
      },
      onLocalHandlingChange: (h) => {
        if (!h) return;
        this.physics.setHandlingMode?.(h);
        this.physics.setup.handling = h;
        this._syncPillGroup?.('start-handling', h);
        this._syncPillGroup?.('setup-handling', h);
      },
      onEnterRace: (room) => {
        this._enterMultiplayerRace(room); // or the qualifying lap before it
      },
      onReturnToMenu: () => {
        if (!this.started || (this.paused && this.race?.phase === 'finished')) {
          this.started = false;
          this.paused = false;
          this.hud.setVisible(false);
          this.menuOpen = false;
          this._setMenuPausedChrome(false);
          document.getElementById('title-overlay')?.classList.remove('hidden');
        }
      },
      onWatchLastReplay: () => {
        if ((this.replay?.count || 0) >= 12) {
          this.mpOverlay?.close();
          this.enterReplay({ fromMpLobby: true });
        } else {
          this.hud.showToast('📺 FINISH OR DRIVE A RACE FIRST TO WATCH REPLAY', 2.0);
        }
      },
      hasReplay: () => (this.replay?.count || 0) >= 12,
      showToast: (msg, sec = 2.4) => this.hud.showToast(msg, sec),
    });
  }

  _checkUrlInviteCode() {
    try {
      const code = new URLSearchParams(window.location.search).get('join');
      if (code && code.trim().length >= 4) {
        document.getElementById('title-overlay')?.classList.add('hidden');
        this.mpOverlay?.open(code.trim());
      }
    } catch {
      // ignore invalid search params
    }
  }

  _leaveMultiplayerToSinglePlayer() {
    if (this.quali.online) this.quali.close(true);
    this._clearMpPodiumCountdown();
    this._mpPendingLobbyOnReplayExit = false;
    document.getElementById('mp-podium-overlay')?.classList.add('hidden');
    if (this._mpActive) {
      this._mpActive = false;
      this._mpRaceMeta = null;
      this._mpSlotToCar.clear();
      this.ai.restoreDefaultSpecs();
      this._dressTeamMate();
      this._useWeather(circuitWeather(this.trackId));
      this.stewards.setLevel(this._penaltyLevel());
    }
    const paddockBtn = document.getElementById('btn-res-paddock');
    if (paddockBtn) paddockBtn.classList.add('hidden');
  }

  _clearMpPodiumCountdown() {
    if (this._mpPodiumTimer) {
      clearInterval(this._mpPodiumTimer);
      this._mpPodiumTimer = null;
    }
  }

  _returnToMultiplayerLobby(notifyServer = true) {
    this.quali.close(true);
    this._clearMpPodiumCountdown();
    this._mpPendingLobbyOnReplayExit = false;
    document.getElementById('mp-podium-overlay')?.classList.add('hidden');
    document.getElementById('race-results')?.classList.add('hidden');
    document.getElementById('race-lights')?.classList.add('hidden');
    this.paused = true;
    this.audio.setPaused(true);
    this.hud.setVisible(false);
    if (notifyServer && this.mp?.status === 'connected' && this.mp.room && this.mp.room.status !== 'lobby') {
      if (this.mp.isHost || this.mp.room.status === 'finished') {
        this.mp.returnToLobby();
      }
    }
    this.mpOverlay?.open();
    this.mpOverlay?.render();
  }

  _renderMultiplayerPodiumStage() {
    const stageEl = document.getElementById('mp-podium-stage');
    const restEl = document.getElementById('mp-podium-rest');
    if (!stageEl) return;
    const entries = this._mpPodiumEntries || [];
    if (!entries.length) {
      stageEl.innerHTML = '';
      if (restEl) restEl.innerHTML = '';
      return;
    }

    // Identify overall fastest lap holder for purple FL pill
    let fastestVal = Infinity;
    let fastestIdx = -1;
    for (let i = 0; i < entries.length; i++) {
      const bl = entries[i].bestLapSec;
      if (Number.isFinite(bl) && bl > 0 && bl < fastestVal) {
        fastestVal = bl;
        fastestIdx = i;
      }
    }

    const winTime = entries[0]?.time || 0;
    const top = entries.slice(0, 3);
    // Iconic stepped podium order: [P2, P1, P3] when 3 drivers, [P1, P2] when 2, [P1] when 1
    const order = top.length >= 3 ? [1, 0, 2] : top.length === 2 ? [0, 1] : [0];
    stageEl.className = `mp-podium-stage count-${top.length}`;

    stageEl.innerHTML = order
      .map((rankIdx) => {
        const e = top[rankIdx];
        if (!e) return '';
        const pos = rankIdx + 1;
        const accent = e.dotColor || '#00e676';
        const safePhoto =
          typeof e.photoURL === 'string' && /^https:\/\/[^\s<>"'`]+$/i.test(e.photoURL)
            ? e.photoURL
            : null;
        const initCode = escapeHtml((e.code || e.name || 'DRV').slice(0, 3).toUpperCase());
        const photoHtml = safePhoto
          ? `<img src="${escapeHtml(safePhoto)}" alt="${escapeHtml(e.name || e.code)}" referrerpolicy="no-referrer" onerror="this.remove();" /><span class="mp-pod-fallback mono">${initCode}</span>`
          : `<span class="mp-pod-fallback mono">${initCode}</span>`;
        const compLetter = e.compound === 'hard' ? 'H' : e.compound === 'medium' ? 'M' : 'S';
        const timeStr = pos === 1 ? this._formatLap(e.time) : `+${Math.max(0, e.time - winTime).toFixed(3)}s`;
        const roleTag = e.isPlayer
          ? '<span class="mp-pod-tag you mono">YOU</span>'
          : e.isRemote
          ? '<span class="mp-pod-tag mono">HUMAN</span>'
          : '<span class="mp-pod-tag ai mono">AI</span>';
        const flTag = rankIdx === fastestIdx
          ? `<span class="mp-pod-tag fl mono">★ FL ${this._formatLap(e.bestLapSec)}</span>`
          : '';
        const penTag = (e.penaltySec || 0) > 0
          ? `<span class="res-tag pen">+${e.penaltySec}s</span>`
          : '';
        const medal = pos === 1 ? '🥇 P1' : pos === 2 ? '🥈 P2' : '🥉 P3';
        return (
          `<div class="mp-pod-col p${pos}${e.isPlayer ? ' is-me' : ''}">` +
            (pos === 1 ? '<div class="mp-pod-crown" aria-hidden="true">👑</div>' : '') +
            `<div class="mp-pod-photo-ring">` +
              `<div class="mp-pod-photo-inner" style="background:radial-gradient(circle at 30% 25%, ${escapeHtml(accent)}55, #0f172a 78%)">${photoHtml}</div>` +
            `</div>` +
            `<div class="mp-pod-plinth" style="--pod-accent:${escapeHtml(accent)}">` +
              `<span class="mp-pod-rank mono">${medal}</span>` +
              `<div class="mp-pod-name">${escapeHtml(e.name || e.code)}</div>` +
              `<div class="mp-pod-meta mono"><span>${escapeHtml(e.code)}</span>${roleTag}<span class="res-comp sm ${escapeHtml(e.compound || 'soft')}">${compLetter}</span>${penTag}</div>` +
              `<div class="mp-pod-meta">${escapeHtml(e.team || '')}</div>` +
              (flTag ? `<div class="mp-pod-meta">${flTag}</div>` : '') +
              `<div class="mp-pod-time mono">${timeStr}</div>` +
            `</div>` +
          `</div>`
        );
      })
      .join('');

    if (restEl) {
      const rest = entries.slice(3);
      restEl.innerHTML = rest
        .map((e, idx) => {
          const pos = idx + 4;
          const gap = `+${Math.max(0, e.time - winTime).toFixed(2)}s`;
          return (
            `<span class="mp-pod-chip mono${e.isPlayer ? ' is-me' : ''}">` +
              `<strong>P${pos}</strong>` +
              `<i class="mp-slot-dot" style="background:${escapeHtml(e.dotColor || '#64748b')}"></i>` +
              `<span>${escapeHtml(e.code)}</span>` +
              `<span style="opacity:.78">${gap}</span>` +
            `</span>`
          );
        })
        .join('');
    }
  }

  _startMultiplayerPodiumCountdown(durationMs = 6000) {
    this._clearMpPodiumCountdown();
    this._mpPodiumPaused = false;
    const totalMs = Math.max(1000, durationMs);
    this._mpPodiumEndPerf = performance.now() + totalMs;

    const tick = () => {
      if (this._mpPodiumPaused) {
        this._clearMpPodiumCountdown();
        return;
      }
      const remMs = Math.max(0, this._mpPodiumEndPerf - performance.now());
      const secs = Math.ceil(remMs / 1000);
      const txtEl = document.getElementById('mp-pod-cd-text');
      const fillEl = document.getElementById('mp-pod-cd-fill');
      if (txtEl) {
        txtEl.textContent = remMs <= 0
          ? 'RETURNING TO MULTIPLAYER ROOM…'
          : `RETURNING TO MULTIPLAYER ROOM IN ${secs}s…`;
      }
      if (fillEl) {
        fillEl.style.width = `${Math.max(0, Math.min(100, (remMs / totalMs) * 100)).toFixed(1)}%`;
      }
      if (remMs <= 0) {
        this._clearMpPodiumCountdown();
        this._returnToMultiplayerLobby(true);
      }
    };
    tick();
    this._mpPodiumTimer = setInterval(tick, 80);
  }

  _showMultiplayerPodium(entries, opts = {}) {
    this._mpPodiumEntries = entries.slice();
    const eyEl = document.getElementById('mp-pod-eyebrow');
    const tiEl = document.getElementById('mp-pod-title');
    const subEl = document.getElementById('mp-pod-sub');
    const statusEl = document.getElementById('mp-pod-cd-status');
    const winner = entries[0];
    if (eyEl) eyEl.textContent = `🏆 MULTIPLAYER PODIUM • ${this.track.shortName}`;
    if (tiEl) tiEl.textContent = winner ? `${(winner.name || winner.code).toUpperCase()} WINS!` : 'GRAND PRIX PODIUM';
    if (subEl) {
      const laps = opts.totalLaps || this.race?.totalLaps || 5;
      const roomName = this.mp?.room?.config?.name || this.track.gpName;
      subEl.textContent = `${laps} LAPS • ${String(roomName).toUpperCase()}`;
    }
    if (statusEl && this.mp?.room?.players) {
      const totalH = this.mp.room.players.length;
      const doneH = this.mp.room.players.filter((p) => p.finished || p.id === this.mp.clientId).length;
      statusEl.textContent = doneH >= totalH ? `${totalH}/${totalH} DRIVERS FINISHED` : `${doneH}/${totalH} FINISHED`;
    }
    this._renderMultiplayerPodiumStage();
    document.getElementById('race-results')?.classList.add('hidden');
    document.getElementById('mp-podium-overlay')?.classList.remove('hidden');
    this._startMultiplayerPodiumCountdown(6000);
  }

  _onMultiplayerResultsUpdate(evt) {
    if (!evt || !Array.isArray(evt.results)) return;
    const statusEl = document.getElementById('mp-pod-cd-status');
    const totalH = evt.results.length;
    const doneH = evt.results.filter((r) => r.finished).length;
    if (statusEl && totalH > 0) {
      statusEl.textContent = evt.allFinished ? `${totalH}/${totalH} DRIVERS FINISHED` : `${doneH}/${totalH} FINISHED`;
    }

    // Merge authoritative finish times, best laps & profile photos into current podium entries
    if (this._mpPodiumEntries && this._mpPodiumEntries.length) {
      const bySlot = new Map(evt.results.map((r) => [r.slotId, r]));
      for (const e of this._mpPodiumEntries) {
        const auth = bySlot.get(e.slotId);
        if (!auth) continue;
        if (auth.photoURL) e.photoURL = auth.photoURL;
        if (auth.name) e.name = auth.name;
        if (Number.isFinite(auth.bestLapSec)) e.bestLapSec = auth.bestLapSec;
        if (auth.finished && Number.isFinite(auth.totalSec)) {
          e.time = auth.totalSec;
          e.penaltySec = auth.penaltySec || 0;
          e.finished = true;
        }
      }
      this._mpPodiumEntries.sort((a, b) => a.time - b.time);
      const podVisible = !document.getElementById('mp-podium-overlay')?.classList.contains('hidden');
      if (podVisible) {
        this._renderMultiplayerPodiumStage();
        const winner = this._mpPodiumEntries[0];
        const tiEl = document.getElementById('mp-pod-title');
        if (tiEl && winner) tiEl.textContent = `${(winner.name || winner.code).toUpperCase()} WINS!`;
      }
    }

    if (evt.allFinished && evt.podiumEndsAtMs && !this._mpPodiumPaused) {
      const podVisible = !document.getElementById('mp-podium-overlay')?.classList.contains('hidden');
      if (podVisible) {
        const serverNow = this.mp ? this.mp.serverNowMs : Date.now();
        const rem = Math.max(1200, Math.min(6000, evt.podiumEndsAtMs - serverNow));
        this._mpPodiumEndPerf = Math.min(this._mpPodiumEndPerf || (performance.now() + 6000), performance.now() + rem);
      }
    }
  }

  /** Into the race, or into the qualifying lap before it (room.status 'quali'). */
  async _enterMultiplayerRace(room) {
    this.championship.abandon();
    if (!room) return;
    const qualifying = room.status === 'quali';
    const cfg = room.config || {};
    if (cfg.trackId && cfg.trackId !== this.trackId) {
      await this.selectTrack(cfg.trackId);
    }

    // Apply room weather, AI difficulty & handling parity enforcement!
    this._useWeather(cfg.weather || 'afternoon'); // Online rooms use the existing dry protocol.
    if (cfg.aiDifficulty) {
      this.ai.setDifficulty?.(cfg.aiDifficulty);
      this._setAiDifficultyUI?.(cfg.aiDifficulty, false);
    }

    const me = this.mp.myPlayer;
    const mySlot = me ? me.slotId : 0;
    const enforcedHandling =
      cfg.handlingParity === 'pro'
        ? 'pro'
        : cfg.handlingParity === 'simfun'
        ? 'simfun'
        : (me?.driver?.handling || this.physics.setup.handling || 'simfun');

    this.physics.setHandlingMode?.(enforcedHandling);
    this.physics.setup.handling = enforcedHandling;
    this._syncPillGroup?.('start-handling', enforcedHandling);
    this._syncPillGroup?.('setup-handling', enforcedHandling);

    const myComp = me?.driver?.compound || (rainTyre(this.physics.setup.compound) ? 'soft' : this.physics.setup.compound || 'soft');
    this.physics.setup.compound = myComp;
    this.carModel.setCompound(myComp);
    this._syncPillGroup?.('setup-compound', myComp);
    this._syncPillGroup?.('menu-compound', myComp);

    // (a player in their own design keeps it on their own screen; the others see the nearest team livery)
    const myLivery = this._currentLivery === 'custom' ? 'custom' : (me?.driver?.livery || this._currentLivery || 'silver');
    this._currentLivery = myLivery;
    this.carModel.setLivery(myLivery);

    // Boot standard standing race on our assigned server grid box
    this._clearMpPodiumCountdown();
    this._mpPendingLobbyOnReplayExit = false;
    this._mpHitSentAt.clear();
    this._mpLocalContactAt.clear();
    this.sessionMode = 'race';
    this._mpActive = true;
    this._syncRainControls();
    this._mpSendAccum = 0;
    this._mpLastSendMs = 0;
    this._mpTxTick = 0;
    this._mpRaceMeta = room.raceMeta || null;
    this.ai.restoreDefaultSpecs();
    this._dressTeamMate();

    document.getElementById('title-overlay')?.classList.add('hidden');
    document.getElementById('race-results')?.classList.add('hidden');
    document.getElementById('mp-podium-overlay')?.classList.add('hidden');
    this.started = true;
    this.paused = false;
    this.menuOpen = false;
    this.audio.unlock?.();
    this.audio.setPaused(false);
    this.hud.setVisible(true);
    if (qualifying) {
      this.race.totalLaps = cfg.laps || 5;
      this._mpSlotToCar.clear();
      // Everyone is alone on the track: the others would start in the very same spot
      for (const c of this.ai.cars) {
        c.hidden = true;
        c.netControlled = true;
        c.isRemote = false;
      }
      this.quali.startOnline(room);
      return;
    }
    const aiGrid = room.raceMeta?.aiGrid;
    let cars = null;
    if (aiGrid) {
      // The people online use whichever cars the AI drivers leave over
      const spare = this.ai.cars.map((_, i) => i).filter((i) => !aiGrid.includes(i));
      cars = Array.from({ length: 10 }, (_, slot) => (slot === mySlot ? null : aiGrid[slot] ?? spare.shift()));
    }
    this.startStandingRace(cfg.laps || 5, { slot: mySlot, cars });

    // Map the 9 pre-batched car slots to remote humans + optional AI grid-fill bots!
    this._mpSlotToCar.clear();
    const remotesBySlot = new Map();
    for (const p of room.players || []) {
      if (p.id !== this.mp.clientId) remotesBySlot.set(p.slotId, p);
    }
    const isHost = this.mp.isHost;
    const showParityBadge = cfg.handlingParity === 'open';
    const total = this.track.totalLength;

    for (const c of this.ai.cars) {
      const slot = c.gridSlot;
      const remoteP = remotesBySlot.get(slot);
      if (remoteP) {
        const drv = remoteP.driver;
        const liv = LIVERIES[drv.livery] || LIVERIES.crimson;
        c.hidden = false;
        c.netControlled = true;
        c.isRemote = true;
        c.remoteId = remoteP.id;
        c.hazardGhost = cfg.collisions === 'ghost';
        c.code = drv.code || 'DRV';
        c.driverName = drv.name || drv.code || 'Driver';
        c.photoURL = drv.photoURL || null;
        c.team = `${drv.teamName || 'Racing'} #${drv.number || 1}`;
        c.dotColor = liveryMark(drv.livery);
        c.livery = drv.livery || 'crimson';
        c.handlingTag = showParityBadge ? (drv.handling === 'pro' ? 'PRO' : 'SF') : '';
        c.compound = drv.compound || 'soft';
        c.model.root.visible = true;
        c.model.setLivery(c.livery);
        c.model.setCompound(c.compound);
        this._mpSlotToCar.set(slot, c);
      } else if (cfg.aiFill) {
        c.hidden = false;
        c.isRemote = false;
        c.remoteId = null;
        c.driverName = c.name || c.code || 'AI Driver';
        c.photoURL = null;
        // Host simulates AI locally and broadcasts adaptively @ 30/15/7.5 Hz; guests interpolate host-authoritative AI!
        c.netControlled = !isHost;
        c.hazardGhost = cfg.collisions === 'ghost';
        c.handlingTag = showParityBadge ? 'AI' : '';
        c.model.root.visible = true;
        this._mpSlotToCar.set(slot, c);
      } else {
        // Pure human-only grid: park unused AI pool slots completely out of world & audio/wake/HUD bounds
        c.hidden = true;
        c.netControlled = true;
        c.isRemote = false;
        c.remoteId = null;
        c.hazardGhost = true;
        c.s = 0;
        c.raceDist = -1e9;
        c.worldX = 99999;
        c.worldY = -500;
        c.worldZ = 99999;
        c.speed = 0;
        c.model.root.visible = false;
      }
    }

    const humanCnt = (room.players || []).length;
    const gridLbl = cfg.aiFill ? `${humanCnt} HUMAN + ${Math.max(0, 10 - humanCnt)} AI` : `${humanCnt} HUMANS`;
    const collLbl = cfg.collisions === 'ghost' ? 'GHOST' : cfg.collisions === 'realistic' ? 'REALISTIC CONTACT' : 'SOFT CONTACT';
    this.hud.showToast(`🌐 GCP MULTIPLAYER • ${gridLbl} • ${collLbl} • P${mySlot + 1}`, 3.0);
    void total;
  }

  /**
   * Apply smooth Cubic Hermite interpolated poses to all netControlled cars (remote humans + guest AI)
   * BEFORE the 240 Hz physics/collision/VFX/audio step so contacts, radar, slipstream & visuals align 1:1!
   */
  _applyMultiplayerSnapshots(rawDt) {
    if (!this._mpActive || !this.mp || this.mp.status !== 'connected' || !this.mp.room) return;
    const room = this.mp.room;
    const cfg = room.config || {};
    const total = this.track.totalLength;
    const isHost = this.mp.isHost;

    // 1. Re-evaluate AI authority automatically after host migration!
    for (let i = 0; i < this.ai.cars.length; i++) {
      const c = this.ai.cars[i];
      if (!c.hidden && !c.isRemote) {
        c.netControlled = !isHost;
      }
    }

    // 2. Sample sender-timestamped Cubic Hermite pose for every remote car (reused output record, zero GC!)
    const nowPerf = performance.now();
    const ghostRoom = cfg.collisions === 'ghost';
    const realisticRoom = cfg.collisions === 'realistic';
    for (let i = 0; i < this.ai.cars.length; i++) {
      const c = this.ai.cars[i];
      if (c.hidden || !c.netControlled) continue;
      const rec = this.mp.sampleSlot(c.gridSlot, total, nowPerf, rawDt);
      if (!rec) continue;

      const sp = this.track.sampleSmoothAtS(rec.s);
      const hasWorld = Number.isFinite(rec.worldX) && Number.isFinite(rec.worldZ);
      const wx = hasWorld ? rec.worldX : (sp.x + sp.rx * rec.lat);
      const wz = hasWorld ? rec.worldZ : (sp.z + sp.rz * rec.lat);
      const wy = Number.isFinite(rec.worldY) ? rec.worldY : (sp.y + sp.ry * rec.lat);
      const pitch = Number.isFinite(rec.pitch) ? rec.pitch : -Math.asin(Math.max(-0.35, Math.min(0.35, sp.fy)));
      const roll = Number.isFinite(rec.roll) ? rec.roll : -sp.bank;
      const sinY = Math.sin(rec.yaw);
      const cosY = Math.cos(rec.yaw);

      c.s = rec.s;
      c.lat = rec.lat;
      c.avoidOffset = rec.lat - sp.racingLine;
      c.speed = rec.speed;
      c.netVx = Number.isFinite(rec.vx) ? rec.vx : sinY * rec.speed;
      c.netVz = Number.isFinite(rec.vz) ? rec.vz : cosY * rec.speed;
      c.netGear = rec.gear;
      c.netRpm = rec.rpm;
      c.netErs = Boolean(rec.ersActive);
      c.netBraking = Boolean(rec.braking);
      c.steerVisual = rec.steerAngle;
      c.raceDist = rec.raceDist;
      c.yaw = rec.yaw;
      c.pitch = pitch;
      c.roll = roll;
      c.spinVel = rec.yawRate;
      c.spinAngle = rec.spinAngle;
      c.flickSpinActive = rec.flickSpinActive;
      c.inPit = rec.inPit;
      c.pitPhase = rec.pitPhase;
      c.finished = rec.finished;
      if (rec.finished && !c.finishTime) c.finishTime = this.race?.raceClock || 0;
      c.tireWear = rec.tireWear;
      c.brakeTemp = rec.brakeTemp;
      c.worldX = wx;
      c.worldY = wy;
      c.worldZ = wz;
      // In 'realistic' mode, keep on-track spun/stopped cars SOLID & pushable (only pit lane or stalled >450ms link ghosts!)
      c.hazardGhost = ghostRoom || rec.inPit || (realisticRoom ? rec.staleMs > 450 : (rec.hazardGhost || rec.staleMs > 320));

      if (rec.compound && rec.compound !== c.compound) {
        c.compound = rec.compound;
        c.model.setCompound(rec.compound);
      }

      c.model.root.position.set(wx, wy, wz);
      c.model.root.rotation.order = 'YXZ';
      c.model.root.rotation.set(pitch, rec.yaw, roll);
      c.model.placeWheels(this.track.seatCar(wx, wz, rec.yaw, rec.s, this._seatTmp || (this._seatTmp = {})).warp);

      // Signed wheel spin (rotates backward when reversing!), steer angle, dirty-checked brake glow & DRS flap!
      const signedSpd = c.netVx * sinY + c.netVz * cosY;
      c.spin = (c.spin || 0) + (signedSpd / 0.36) * rawDt;
      c.rearSpin = c.flickSpinActive ? ((c.rearSpin ?? c.spin) + 52 * rawDt) : c.spin;
      const glow = Math.max(0, Math.min(2.6, (rec.brakeTemp - 420) / 260));
      const glowDirty = Math.abs(glow - (c._lastNetGlow ?? -1)) > 0.015;
      if (glowDirty) c._lastNetGlow = glow;
      for (let w = 0; w < 4; w++) {
        if (w < 2) c.model.steerWheel(w, rec.steerAngle);
        c.model.wheelNodes[w].spinPivot.rotation.x = w < 2 ? c.spin : c.rearSpin;
        if (glowDirty && c.model.brakeDiscMats?.[w]) c.model.brakeDiscMats[w].emissiveIntensity = glow;
      }
      if (c.model.sidewallBlurMat) {
        const blurFrac = Math.max(0, Math.min(1, (Math.abs(signedSpd) - 10) / 22));
        if (Math.abs(blurFrac - (c._lastBlurFrac ?? -1)) > 0.01) {
          c._lastBlurFrac = blurFrac;
          c.model.sidewallBlurMat.opacity = blurFrac;
          c.model.sidewallMat.opacity = 1.0 - blurFrac * 0.88;
        }
      }
      if (c.model.drsFlap) {
        const tgtFlap = rec.drsActive ? -0.46 : 0.0;
        if (c.model.drsFlap.rotation.x !== tgtFlap) c.model.drsFlap.rotation.x = tgtFlap;
      }
      if (c.model.rainLightMat) {
        const tgtRain = rec.braking || rec.inPit || c.hazardGhost ? 3.2 : 0.25;
        if (c.model.rainLightMat.emissiveIntensity !== tgtRain) c.model.rainLightMat.emissiveIntensity = tgtRain;
      }
    }
  }

  /** A crash seen on another driver's computer. `car` is the AI car it was with, or null for our own. */
  _damageFromNet(car, evt) {
    if (!Number.isFinite(evt.cpX) || !Number.isFinite(evt.cpZ)) return;
    // The same crash may also have been felt here: the same name makes it count once
    const from = this.ai.cars.indexOf(this._mpSlotToCar.get(evt.fromSlotId));
    const kind = evt.kind || 'body';
    const against = evt.against || 'body';
    const sev = crashSeverity(evt.closing ?? evt.impactSpeed ?? 0, kind, against);
    this.damage.contact(`p${from}`, car, { netControlled: true }, { cpX: evt.cpX, cpZ: evt.cpZ, kindA: kind, kindB: against }, sev);
  }

  /**
   * Apply validated server-relayed collision impulse (`car_hit`) from a human rival (or guest→host AI bot!).
   * Deduplicates against simultaneous local contact resolution (within 90ms) so crashes never double-impulse!
   */
  _applyIncomingCarHit(evt) {
    if (!evt || this.paused || this.replay?.active) return;
    if (this.mp?.room?.config?.collisions === 'ghost') return;

    // Guest hit an AI-fill bot -> authoritative Host applies impulse onto the local AI car!
    if (evt.targetIsAI) {
      if (!this.mp?.isHost) return;
      const aiCar = this._mpSlotToCar.get(evt.targetSlotId);
      if (!aiCar || aiCar.hidden || aiCar.isRemote || aiCar.netControlled || aiCar.inPit) return;
      const AI_MASS = 798;
      const jx = (evt.dvx || 0) * AI_MASS;
      const jz = (evt.dvz || 0) * AI_MASS;
      this.ai.applyContactImpulse(aiCar, jx, jz, 0, 0, evt.sepX || 0, evt.sepZ || 0, evt.impactSpeed || 0);
      aiCar.spinVel = Math.max(-6.4, Math.min(6.4, (aiCar.spinVel || 0) + (evt.dYawRate || 0)));
      if (Math.abs(evt.dYawRate || 0) > 0.35 || (evt.impactSpeed || 0) > 1.2) {
        aiCar.recoveryPhase = 'skid';
        aiCar.flickSpinActive = false;
        aiCar.recoveryTimer = 0;
      }
      this._damageFromNet(aiCar, evt);
      return;
    }

    // Incoming shunt onto OUR local human car!
    if (this.race?.inPitLane || this.pit?.phase !== 'none' || this.race?.phase !== 'racing') return;
    const p = this.physics;
    const nowPerf = performance.now();
    const lastLocal = this._mpLocalContactAt.get(evt.fromSlotId) || 0;
    // If both laptops already detected the exact same crash locally within 90ms, apply only a complementary residual
    const scale = (nowPerf - lastLocal) < 90 ? 0.35 : 1.0;

    const dvx = (evt.dvx || 0) * scale;
    const dvz = (evt.dvz || 0) * scale;
    const dYaw = (evt.dYawRate || 0) * scale;
    const sepX = (evt.sepX || 0) * scale;
    const sepZ = (evt.sepZ || 0) * scale;

    // The other driver's game felt this contact; ours may have missed it, so it is judged here as well
    const from = this._mpSlotToCar.get(evt.fromSlotId);
    const push = Math.hypot(evt.dvx || 0, evt.dvz || 0);
    if (from && push > 0.3) {
      const yaw = from.yaw ?? 0;
      const vel = {
        vx: Number.isFinite(from.netVx) ? from.netVx : Math.sin(yaw) * (from.speed || 0),
        vz: Number.isFinite(from.netVz) ? from.netVz : Math.cos(yaw) * (from.speed || 0),
      };
      this._judgeContact(from, vel, { x: evt.dvx / push, z: evt.dvz / push }, evt.closing || 0, 0, evt.kind, evt.against);
    }

    p.x += sepX;
    p.z += sepZ;
    p.vx += dvx;
    p.vz += dvz;
    p.yawRate = Math.max(-6.2, Math.min(6.2, (p.yawRate || 0) + dYaw));

    const sinY = Math.sin(p.yaw);
    const cosY = Math.cos(p.yaw);
    p.vLong = p.vx * sinY + p.vz * cosY;
    p.vLat = p.vx * (-cosY) + p.vz * sinY;
    p.speed = Math.hypot(p.vx, p.vz);
    p.speedKmh = p.speed * 3.6;

    this._damageFromNet(null, evt);
    const effImp = (evt.impactSpeed || Math.hypot(dvx, dvz)) * scale;
    const severity = Math.min(1.0, effImp / 10.5);
    if (severity > 0.05) {
      p.barrierHit = Math.max(p.barrierHit || 0, severity);
      const hx = Number.isFinite(evt.cpX) ? evt.cpX : p.x;
      const hz = Number.isFinite(evt.cpZ) ? evt.cpZ : p.z;
      const dv = Math.hypot(dvx, dvz) || 1;
      // Struck next to one of our wheels: a wheel rub
      const ahead = (hx - p.x) * sinY + (hz - p.z) * cosY;
      const across = Math.abs((hz - p.z) * sinY - (hx - p.x) * cosY);
      const kindA = across > 0.6 && (Math.abs(ahead - 1.68) < 0.5 || Math.abs(ahead + 1.92) < 0.5) ? 'tire' : 'body';
      const tint = this.carModel?.solidPaintMat?.color?.getHex?.() ?? 0x0b7a3e;
      this.vfx?.emitCrash('net', {
        x: hx, y: p.y, z: hz, s: p.trackS, nx: dvx / dv, nz: dvz / dv, sev: crashSeverity(effImp, kindA), kindA, kindB: 'body',
        velA: { x: p.vx - dvx, z: p.vz - dvz }, velB: { x: p.vx, z: p.vz }, tintA: tint, tintB: 0xffd000,
      });
    }
    if (this.race && effImp > 0.45) {
      if ((this.race.contactDebouncer || 0) <= 0) {
        this.race.contactCount = (this.race.contactCount || 0) + 1;
        this.race.contactDebouncer = 1.8;
      }
      this.race.recentContactGrace = 4.2;
      this.race.contactGraceAnnounced = false;
    }
  }

  /**
   * Transmit 48-byte v2 binary state @ rock-steady 30 Hz using a zero-alloc pre-allocated record pool!
   * Humans ALWAYS transmit at full 30 Hz; host AI-fill bots use adaptive distance-aware cadence
   * (30 Hz within 220m of any human, 15 Hz mid-range 220-650m, 7.5 Hz far/grid-hold/finished -> ~50% less bandwidth!).
   */
  _sendMultiplayerTelemetry() {
    if (!this._mpActive || !this.mp || this.mp.status !== 'connected' || !this.mp.room) return;
    if (this.mp.room.status === 'lobby') return;
    const nowPerf = performance.now();
    if (this._mpLastSendMs > 0 && (nowPerf - this._mpLastSendMs) < 31) return;
    this._mpLastSendMs = nowPerf;
    this._mpTxTick = (this._mpTxTick + 1) & 0xffff;

    const room = this.mp.room;
    const cfg = room.config || {};
    const isHost = this.mp.isHost;
    const realisticRoom = cfg.collisions === 'realistic';
    const simTimeMs = Math.max(0, Math.round(nowPerf - (this.accumulator || 0) * 1000)) >>> 0;

    const p = this.physics;
    const me = this.mp.myPlayer;
    const mySlot = me ? me.slotId : (this.race.gridSlot || 0);
    const localHazard = realisticRoom
      ? Boolean(this.race?.inPitLane)
      : (
          Boolean(this.race?.inPitLane) ||
          Boolean(p.flickSpinActive) ||
          (this.race?.phase === 'racing' && (p.headingAlign < 0.25 || p.speed < 2.8))
        );

    let maxBrakeTemp = 180;
    const pw = p.wheels;
    if (pw) {
      for (let wi = 0; wi < pw.length; wi++) {
        const bt = pw[wi].brakeTemp || 180;
        if (bt > maxBrakeTemp) maxBrakeTemp = bt;
      }
    }

    const batch = this._mpTxBatch;
    batch.length = 0;
    const rec0 = this._mpTxPool[0];
    rec0.slotId = mySlot;
    rec0.isAI = false;
    rec0.drsActive = Boolean(p.drsActive);
    rec0.ersActive = Boolean(p.ersActive || p.overtakeActive);
    rec0.braking = (p.brake || 0) > 0.15;
    rec0.flickSpinActive = Boolean(p.flickSpinActive);
    rec0.inPit = Boolean(this.race?.inPitLane);
    rec0.finished = this.race?.phase === 'finished';
    rec0.hazardGhost = localHazard;
    rec0.gear = p.gear ?? 1;
    rec0.pitPhase = this.pit?.phase || 'none';
    rec0.compound = p.setup.compound || 'soft';
    rec0.rpm = p.rpm || 4200;
    rec0.s = p.trackS || 0;
    rec0.lat = p.trackLat || 0;
    rec0.speed = p.speed || 0;
    rec0.yaw = p.yaw || 0;
    rec0.yawRate = p.yawRate || 0;
    rec0.steerAngle = p.steerAngle || 0;
    rec0.tireWear = p.maxTireWear || 0;
    rec0.brakeTemp = maxBrakeTemp;
    rec0.pitTimer = this.pit?.serviceTimer || 0;
    rec0.raceDist = this.race?.playerRaceDist || 0;
    rec0.worldX = p.x || 0;
    rec0.worldY = p.y || 0;
    rec0.worldZ = p.z || 0;
    rec0.vx = p.vx || 0;
    rec0.vz = p.vz || 0;
    rec0.simTimeMs = simTimeMs;
    rec0.spinAngle = 0;
    rec0.pitch = -(p.roadPitch || 0);
    rec0.roll = -(p.roadBank || 0);
    batch.push(rec0);

    if (isHost && cfg.aiFill) {
      const total = this.track.totalLength;
      const halfTotal = total * 0.5;
      const tick = this._mpTxTick;
      // Collect active human s positions for proximity-aware adaptive AI update rate
      const humanSs = [p.trackS || 0];
      for (let i = 0; i < this.ai.cars.length; i++) {
        const hc = this.ai.cars[i];
        if (!hc.hidden && hc.isRemote) humanSs.push(hc.s || 0);
      }

      let poolIdx = 1;
      for (let i = 0; i < this.ai.cars.length; i++) {
        const c = this.ai.cars[i];
        if (c.hidden || c.isRemote) continue;

        let minDist = Infinity;
        const cs = c.s || 0;
        for (let hi = 0; hi < humanSs.length; hi++) {
          let d = Math.abs(cs - humanSs[hi]);
          if (d > halfTotal) d = total - d;
          if (d < minDist) minDist = d;
        }
        const isHot = c.inPit || Math.abs(c.spinAngle || 0) > 0.08 || (c.contactThrottleHold || 0) > 0.01;
        if (!isHot && (c.gridHold || c.finished || minDist > 650)) {
          if ((tick & 3) !== (c.gridSlot & 3)) continue; // 7.5 Hz staggered
        } else if (!isHot && minDist > 220) {
          if ((tick & 1) !== (c.gridSlot & 1)) continue; // 15 Hz staggered
        }

        const sp = this.track.sampleSmoothAtS(cs);
        const aiLat = c.inPit ? (c.pitLat || 0) : (sp.racingLine + (c.avoidOffset || 0));
        const vel = this.ai.getCarWorldVelocity(c);
        const ar = this._mpTxPool[poolIdx++] || {};
        ar.slotId = c.gridSlot;
        ar.isAI = true;
        ar.drsActive = Boolean(c.drsOpen);
        ar.ersActive = Boolean(c.ersActive);
        ar.braking = (c.brakeTemp || 180) > 480;
        ar.flickSpinActive = Boolean(c.flickSpinActive);
        ar.inPit = Boolean(c.inPit);
        ar.finished = Boolean(c.finished);
        ar.hazardGhost = Boolean(c.inPit) || (!realisticRoom && Math.abs(c.spinAngle || 0) > 0.65);
        ar.gear = Math.max(1, Math.min(8, Math.round((c.speed || 0) / 11) + 1));
        ar.pitPhase = c.pitPhase || 'none';
        ar.compound = c.compound || 'medium';
        ar.rpm = 4800 + Math.min(1, (c.speed || 0) / 92) * 7600;
        ar.s = cs;
        ar.lat = aiLat;
        ar.speed = c.speed || 0;
        ar.yaw = c.yaw ?? 0;
        ar.yawRate = c.spinVel || 0;
        ar.steerAngle = -(c.steerVisual || 0);
        ar.tireWear = c.tireWear || 0;
        ar.brakeTemp = c.brakeTemp || 180;
        ar.pitTimer = c.pitServiceTimer || 0;
        ar.raceDist = c.raceDist || 0;
        ar.worldX = Number.isFinite(c.worldX) ? c.worldX : (sp.x + sp.rx * aiLat);
        ar.worldY = Number.isFinite(c.worldY) ? c.worldY : (sp.y + sp.ry * aiLat);
        ar.worldZ = Number.isFinite(c.worldZ) ? c.worldZ : (sp.z + sp.rz * aiLat);
        ar.vx = vel.vx;
        ar.vz = vel.vz;
        ar.simTimeMs = simTimeMs;
        ar.spinAngle = c.spinAngle || 0;
        ar.pitch = c.pitch ?? -Math.asin(Math.max(-0.35, Math.min(0.35, sp.fy)));
        ar.roll = c.roll ?? -sp.bank;
        batch.push(ar);
      }
    }
    this.mp.sendCarBatch(batch);
  }

  _stepMultiplayerSync(rawDt) {
    this._applyMultiplayerSnapshots(rawDt);
    this._sendMultiplayerTelemetry();
  }

  _applyUrlShotPreset() {
    const shot = new URLSearchParams(window.location.search).get('shot');
    if (!shot) return;
    const api = window.__INTERLAGOS__;
    if (!api) return;
    if (shot.startsWith('body_')) {
      // Still picture of how the body sits on its suspension: ?shot=body_rest | body_launch | body_brake | body_corner
      // (add &track=monza&s=4100 to pick a straight). Seen from the side, or from behind for the corner.
      const bq = new URLSearchParams(window.location.search);
      const s0 = Number(bq.get('s')) || 120;
      api.start();
      api.setPaused(true);
      api.setWeather('afternoon');
      api.setHudVisible(false);
      this.ai.setVisible(false);
      if (shot === 'body_launch') {
        api.teleport(s0, 0, 0);
        api.simulate(1.0, { throttle: 1, brake: 0, steer: 0 });
      } else if (shot === 'body_brake') {
        api.teleport(s0, 200, 0);
        api.simulate(0.25, { throttle: 0, brake: 1, steer: 0 });
      } else if (shot === 'body_corner') {
        api.teleport(s0, 190, 0);
        api.simulate(0.45, { throttle: 0.4, brake: 0, steer: 1, gamepad: true });
      } else {
        api.teleport(s0, 0, 0);
        api.simulate(0.6, { throttle: 0, brake: 1, steer: 0 });
      }
      const bp = this.physics;
      const bfx = Math.sin(bp.yaw), bfz = Math.cos(bp.yaw);
      const fromBehind = shot === 'body_corner';
      api.setCustomCamera(
        fromBehind ? [bp.x - bfx * 7.5, bp.y + 0.75, bp.z - bfz * 7.5] : [bp.x + bfz * 7.5, bp.y + 0.55, bp.z - bfx * 7.5],
        [bp.x, bp.y + 0.42, bp.z],
        fromBehind ? 20 : 26
      );
      const st = api.getState();
      const note = document.createElement('div');
      note.style.cssText = 'position:fixed;left:12px;top:12px;z-index:99999;font:13px/1.4 monospace;color:#fff;background:rgba(0,0,0,.6);padding:6px 10px;border-radius:6px';
      note.textContent = `${shot}  ${st.speedKmh} km/h  pitch ${st.body.pitchDeg} deg (+ nose up)  roll ${st.body.rollDeg} deg (+ left side up)  heave ${st.body.heaveMm} mm`;
      document.body.appendChild(note);
    } else if (shot === 'senna_tcam') {
      api.start();
      api.setPaused(true);
      api.setWeather('afternoon');
      api.setCameraMode('T-CAM');
      api.teleport(238, 282, 1.8);
      api.simulate(0.62, { throttle: 0, brake: 1.0, steer: -0.72, ers: false });
    } else if (shot === 'pinheirinho_drift') {
      api.start();
      api.setPaused(true);
      api.setWeather('afternoon');
      api.setCameraMode('CHASE');
      api.teleport(2420, 102, -1.2);
      this.physics.setup.tcLevel = 0;
      api.simulate(0.68, { throttle: 1.0, brake: 0, steer: -0.78, ers: true });
    } else if (shot === 'look' || shot === 'above') {
      // A still view anywhere on any circuit, for checking scenery against reference pictures:
      //   ?track=spa&shot=look&s=1000&cam=COCKPIT&v=280&lat=0     from the car at lap position s
      //   ?track=spa&shot=above&s=1100&h=160&back=260&side=0      from the air, looking at the road at s
      const q = new URLSearchParams(window.location.search);
      const at = Number(q.get('s')) || 0;
      api.start();
      api.setPaused(true);
      api.setWeather(q.get('w') || 'afternoon');
      this.ai.setVisible(false);
      api.teleport(at, Number(q.get('v')) || 200, Number(q.get('lat')) || 0);
      if (shot === 'look') {
        // Reproducible hand and cuff inspection, using the normal steering and
        // animation paths without advancing the car or the race clock.
        const steer = Number(q.get('steer'));
        if (Number.isFinite(steer) && steer !== 0) {
          const controls = { steer: THREE.MathUtils.clamp(steer, -1, 1) };
          for (let i = 0; i < 60; i++) {
            for (let k = 0; k < 4; k++) this.physics.steerOnly(this.fixedDt, controls);
            this.carModel.syncFromPhysics(this.physics, this.simTime);
          }
        }
        this.hud.elToast.classList.remove('show');
        this.hud.toastTimer = 0;
        api.setCameraMode(q.get('cam') || 'COCKPIT');
        if (q.get('hud') === '0') api.setHudVisible(false);
      } else {
        api.setHudVisible(false);
        const sp = this.track.sampleAtS(at);
        const h = Number(q.get('h')) || 160, back = Number(q.get('back')) || 260, side = Number(q.get('side')) || 0;
        api.setCustomCamera(
          [sp.x - sp.fx * back + sp.rx * side, sp.y + h, sp.z - sp.fz * back + sp.rz * side],
          [sp.x, sp.y, sp.z],
          Number(q.get('fov')) || 50
        );
      }
    } else if (shot === 'cockpit') {
      api.start();
      api.setPaused(true);
      api.setWeather('afternoon');
      api.setCameraMode('COCKPIT');
      api.teleport(4190, 295, -0.4);
      api.simulate(0.15, { throttle: 1.0, brake: 0, steer: -0.16, ers: true, drsToggle: true });
    } else if (shot === 'golden_hero') {
      api.start();
      api.setPaused(true);
      api.setWeather('golden');
      api.setHudVisible(false);
      api.teleport(282, 185, -0.4);
      api.simulate(0.45, { throttle: 0, brake: 0.95, steer: -0.48, ers: false });
      const st = api.getState();
      const sp = this.track.sampleAtS(this.physics.trackS);
      // Low telephoto 3/4 motorsport hero angle showing ENTIRE sculpted front wing, clearcoat livery & glowing brake rotor!
      api.setCustomCamera(
        [st.pos[0] + sp.fx * 6.5 + sp.rx * 4.6, st.pos[1] + 1.25, st.pos[2] + sp.fz * 6.5 + sp.rz * 4.6],
        [st.pos[0] + sp.fx * 0.25, st.pos[1] + 0.48, st.pos[2] + sp.fz * 0.25],
        38
      );
    } else if (shot === 'bowl_aerial') {
      api.start();
      api.setPaused(true);
      api.setWeather('afternoon');
      api.setHudVisible(false);
      api.teleport(325, 130, -1.0);
      api.setCustomCamera([-155, 178, 800], [95, 16, 135], 54);
    } else if (shot === 'grid_start') {
      api.start();
      api.setPaused(true);
      api.setWeather('afternoon');
      api.setCameraMode('T-CAM');
      api.teleport(4282, 0, -1.6);
    } else if (shot === 'ghost_preview') {
      api.start();
      api.setPaused(true);
      api.setWeather('afternoon');
      api.setCameraMode('T-CAM');
      api.teleport(4282, 0, -1.4);
      this.ai.setVisible(false);
      const gsp = this.track.sampleSmoothAtS(4291.5);
      this.ghost.model.root.visible = true;
      this.ghost.model.root.position.set(gsp.x + gsp.rx * 0.9, gsp.y + gsp.ry * 0.9 + 0.02, gsp.z + gsp.rz * 0.9);
      this.ghost.model.root.rotation.order = 'YXZ';
      this.ghost.model.root.rotation.set(-Math.asin(gsp.fy), Math.atan2(gsp.fx, gsp.fz), -gsp.bank);
    } else if (shot === 'prox_arrows') {
      api.start();
      api.setPaused(true);
      api.setWeather('afternoon');
      api.setCameraMode('T-CAM');
      api.teleport(120, 240, 0);
      this.ai.setVisible(true);
      this.hud.setRadarMode('auto');
      // Place 4 rivals showcasing all 4 proximity tiers: Red (left alongside), Orange (right close), Yellow (left-rear), White (direct rear)
      const placements = [
        { ds: -0.4, lat: -2.9 },  // RED   (gap ~1.0m, directly left alongside)
        { ds: -5.4, lat:  6.2 },  // ORANGE (gap ~4.3m, right-rear close)
        { ds: -13.0, lat: -5.6 }, // YELLOW (gap ~8.8m, left-rear closing)
        { ds: -21.0, lat:  0.0 }, // WHITE  (gap ~16.0m, direct rear draft)
      ];
      this.ai.cars.forEach((c, idx) => {
        const pl = placements[idx];
        const s = pl ? (120 + pl.ds) : (600 + idx * 140);
        const lat = pl ? pl.lat : 0;
        const sp = this.track.sampleSmoothAtS(s);
        c.gridHold = false;
        c.s = s;
        c.worldX = sp.x + sp.rx * lat;
        c.worldY = sp.y + sp.ry * lat;
        c.worldZ = sp.z + sp.rz * lat;
        c.yaw = Math.atan2(sp.fx, sp.fz);
        c.model.root.position.set(c.worldX, c.worldY, c.worldZ);
        c.model.root.rotation.set(-Math.asin(sp.fy), c.yaw, -sp.bank);
      });
    } else if (shot === 'crash_debris') {
      api.start();
      api.setPaused(true);
      api.setWeather('afternoon');
      api.setCameraMode('CHASE');
      api.teleport(120, 140, -1.0);
      this.ai.setVisible(true);
      const spC = this.track.sampleSmoothAtS(123.6);
      const rival = this.ai.cars[1]; // crimson Ferrari-style car
      rival.gridHold = false;
      rival.s = 123.6;
      rival.worldX = spC.x + spC.rx * 0.85;
      rival.worldY = spC.y + spC.ry * 0.85;
      rival.worldZ = spC.z + spC.rz * 0.85;
      rival.yaw = Math.atan2(spC.fx, spC.fz) - 0.34;
      rival.model.root.position.set(rival.worldX, rival.worldY, rival.worldZ);
      rival.model.root.rotation.set(-Math.asin(spC.fy), rival.yaw, -spC.bank);
      this.ai.cars.forEach((cc, idx) => {
        if (idx !== 1) cc.model.root.position.set(0, -999, 0);
      });
      const mx = 0.5 * (this.physics.x + rival.worldX);
      const mz = 0.5 * (this.physics.z + rival.worldZ);
      const going = { x: spC.fx * 18, z: spC.fz * 18 };
      this.vfx.emitCrash('shot', {
        x: mx, y: this.physics.y, z: mz, s: this.physics.trackS, nx: spC.rx, nz: spC.rz, sev: 0.95,
        kindA: 'wing', kindB: 'body', velA: going, velB: going, tintA: 0x0b7a3e, tintB: 0xef4444,
      });
      for (let k = 0; k < 14; k++) this.vfx.update(0.016, this.physics, 'afternoon', this.ai);
      this._updateCamera(0.016);
    } else if (shot === 'pit_entry') {
      api.start();
      api.setPaused(true);
      api.setWeather('afternoon');
      this.ai.setVisible(false);
      const sEntry = 4032;
      const spE = this.track.sampleSmoothAtS(sEntry);
      const latE = -(spE.hw + 3.2);
      api.teleport(sEntry, 165, latE);
      api.setCustomCamera(
        [spE.x + spE.rx * (latE + 1.5) - spE.fx * 28, spE.y + 8.5, spE.z + spE.rz * (latE + 1.5) - spE.fz * 28],
        [spE.x + spE.rx * (latE - 1.5) + spE.fx * 95, spE.y + 2.2, spE.z + spE.rz * (latE - 1.5) + spE.fz * 95],
        46
      );
    } else if (shot === 'pit_entry_approach') {
      api.start();
      api.setPaused(true);
      api.setWeather('afternoon');
      this.ai.setVisible(false);
      const pCfg = resolvePitConfig(this.track);
      const pSide = pCfg.side ?? -1;
      const sApp = pCfg.playerBoxS - 9.5; // 9.5m before BOX #12 stop line, angling into stall!
      const spA = this.track.sampleSmoothAtS(sApp);
      const appLat = pSide * (spA.hw + pCfg.workBoxOff - 1.15);
      api.teleport(sApp, 34, appLat);
      this.pit.phase = 'entry';
      this.pit.prevCompound = 'soft';
      this.pit.nextCompound = 'hard';
      this.pit.s = sApp;
      this.pit.lat = appLat;
      this.pit.speed = 34 / 3.6;
      const rig = this._ensurePitCrewRig();
      rig.update(this.pit, this.carModel, 'soft', 'hard');
      this._setPitNextCompound('hard');
      this._renderPitOverlay();
      this.carModel.syncFromPhysics(this.physics, this.simTime);
      api.setCustomCamera(
        [this.physics.x - spA.fx * 6.5 - pSide * spA.rx * 1.4, this.physics.y + 2.4, this.physics.z - spA.fz * 6.5 - pSide * spA.rz * 1.4],
        [this.physics.x + spA.fx * 11.5 + pSide * spA.rx * 0.8, this.physics.y + 0.85, this.physics.z + spA.fz * 11.5 + pSide * spA.rz * 0.8],
        52
      );
    } else if (shot === 'pit_box_service') {
      api.start();
      api.setPaused(true);
      api.setWeather('afternoon');
      this.ai.setVisible(false);
      const pCfg = resolvePitConfig(this.track);
      const pSide = pCfg.side ?? -1;
      const spB = this.track.sampleSmoothAtS(pCfg.playerBoxS);
      const workLat = pSide * (spB.hw + pCfg.workBoxOff);
      this.physics.setup.compound = 'soft';
      this.carModel.setCompound('soft');
      this.carModel._pitSwappedCompound = null;
      api.teleport(pCfg.playerBoxS, 0, workLat);
      this.pit.phase = 'service';
      this.pit.prevCompound = 'soft';
      this.pit.nextCompound = 'hard';
      this.pit.s = pCfg.playerBoxS;
      this.pit.lat = workLat;
      this.pit.speed = 0;
      this.pit.serviceTimer = 1.24; // mid tire-swap: old RED soft pulled off, fresh WHITE hard rolling onto exposed brake rotor!
      this.pit.serviceDuration = 2.4;
      this.race.isRace = true;
      this.race.totalLaps = 36;
      this.race.displayLap = 12;
      this.race.stints = ['soft'];
      this.race.inPitLane = true;
      const rig = this._ensurePitCrewRig();
      this.pit.jackLiftY = rig.update(this.pit, this.carModel, 'soft', 'hard');
      this._setPitNextCompound('hard');
      this._renderPitOverlay();
      this.carModel.syncFromPhysics(this.physics, this.simTime);
      if (this.pit && this.pit.jackLiftY) {
        this.carModel.root.position.y += this.pit.jackLiftY;
      }
      // Position camera on track/fast-lane side (-pSide) looking across the car toward the recessed garages!
      api.setCustomCamera(
        [this.physics.x - pSide * spB.rx * 4.5 + spB.fx * 5.2, this.physics.y + 2.15, this.physics.z - pSide * spB.rz * 4.5 + spB.fz * 5.2],
        [this.physics.x + spB.fx * 0.25, this.physics.y + 0.72, this.physics.z + spB.fz * 0.25],
        44
      );
    } else if (shot === 'monaco_casino') {
      api.start();
      api.setPaused(true);
      api.setWeather('golden');
      this.ai.setVisible(true);
      api.teleport(845, 138, 0.2);
      const spT = this.track.sampleSmoothAtS(832);
      const spLook = this.track.sampleSmoothAtS(924);
      api.setCustomCamera(
        [spT.x - spT.fx * 10 + spT.rx * 3.0, spT.y + 4.4, spT.z - spT.fz * 10 + spT.rz * 3.0],
        [spLook.x - spLook.rx * 9.0, spLook.y + 8.5, spLook.z - spLook.rz * 9.0],
        54
      );
    } else if (shot === 'monaco_harbor') {
      api.start();
      api.setPaused(true);
      api.setWeather('afternoon');
      this.ai.setVisible(true);
      api.teleport(2564, 182, 0.0);
      const spT = this.track.sampleSmoothAtS(2542);
      const spLook = this.track.sampleSmoothAtS(2659);
      api.setCustomCamera(
        [spT.x - spT.fx * 14 + spT.rx * 2.5, spT.y + 4.6, spT.z - spT.fz * 14 + spT.rz * 2.5],
        [spLook.x - spLook.rx * 12.0, spLook.y + 1.8, spLook.z - spLook.rz * 12.0],
        54
      );
    } else if (shot === 'monaco_tunnel') {
      api.start();
      api.setPaused(true);
      api.setWeather('golden');
      this.ai.setVisible(true);
      api.teleport(1707, 268, 0.0);
      const spT = this.track.sampleSmoothAtS(1690);
      const spLook = this.track.sampleSmoothAtS(1774);
      api.setCustomCamera(
        [spT.x, spT.y + 2.35, spT.z],
        [spLook.x, spLook.y + 1.65, spLook.z],
        58
      );
    } else if (shot === 'imola_tamburello') {
      api.start();
      api.setPaused(true);
      api.setWeather('afternoon');
      this.ai.setVisible(true);
      api.teleport(855, 162, -2.4);
      const spT = this.track.sampleSmoothAtS(860);
      const spLook = this.track.sampleSmoothAtS(892);
      api.setCustomCamera(
        [spT.x - spT.fx * 18 + spT.rx * 11.5, spT.y + 5.8, spT.z - spT.fz * 18 + spT.rz * 11.5],
        [spLook.x, spLook.y + 0.7, spLook.z],
        46
      );
    } else if (shot === 'imola_aerial') {
      api.start();
      api.setPaused(true);
      api.setWeather('golden');
      api.setHudVisible(false);
      api.teleport(4860, 290, 0);
      api.setCustomCamera(
        [240, 290, -1080],
        [-120, 18, 40],
        48
      );
    } else if (shot === 'pit_exit_senna') {
      api.start();
      api.setPaused(true);
      api.setWeather('afternoon');
      this.ai.setVisible(true);
      const spEx = this.track.sampleSmoothAtS(298);
      const exLat = -(spEx.hw + 5.25);
      api.teleport(298, 146, exLat);
      // Place a racing rival on the main S do Senna racing line right across the red/white-capped pit exit wall!
      const spRiv = this.track.sampleSmoothAtS(318);
      this.ai.cars[0].gridHold = false;
      this.ai.cars[0].inPit = false;
      this.ai.cars[0].s = 318;
      this.ai.cars[0].worldX = spRiv.x + spRiv.rx * 1.2;
      this.ai.cars[0].worldY = spRiv.y;
      this.ai.cars[0].worldZ = spRiv.z + spRiv.rz * 1.2;
      this.ai.cars[0].yaw = Math.atan2(spRiv.fx, spRiv.fz);
      this.ai.cars[0].model.root.position.set(this.ai.cars[0].worldX, this.ai.cars[0].worldY, this.ai.cars[0].worldZ);
      this.ai.cars[0].model.root.rotation.set(0, this.ai.cars[0].yaw, 0);
      this.ai.cars.forEach((cc, idx) => {
        if (idx !== 0) cc.model.root.position.set(0, -999, 0);
      });
      // Open infield chase/drone angle (completely clear of Setor M grandstand roof!) framing T1/T2 Senna S & Curva do Sol pit exit!
      const spCam = this.track.sampleSmoothAtS(260);
      const spLook = this.track.sampleSmoothAtS(390);
      api.setCustomCamera(
        [spCam.x - spCam.rx * 22, spCam.y + 13.5, spCam.z - spCam.rz * 22],
        [spLook.x - spLook.rx * 6, spLook.y + 0.5, spLook.z - spLook.rz * 6],
        52
      );
    } else if (shot === 'gantry_clear') {
      api.start();
      api.setPaused(true);
      api.setWeather('afternoon');
      this.ai.setVisible(false);
      const spG = this.track.sampleSmoothAtS(4292);
      const gLat = -(spG.hw + 4.45);
      api.teleport(4292, 80, gLat);
      api.setCustomCamera(
        [this.physics.x - spG.fx * 12 + spG.rx * 0.5, this.physics.y + 2.4, this.physics.z - spG.fz * 12 + spG.rz * 0.5],
        [this.physics.x + spG.fx * 28 + spG.rx * 3.0, this.physics.y + 3.0, this.physics.z + spG.fz * 28 + spG.rz * 3.0],
        52
      );
    } else if (shot === 'tcam_showcase') {
      api.start();
      api.setWeather('afternoon');
      api.setCameraMode('T-CAM');
      this.race.gridSlot = 6; // P7 on grid with 6 rivals arrayed cleanly ahead in bright afternoon sun + crisp shadows!
      this.startStandingRace(5);
      api.setPaused(true);
      this.race.phase = 'racing';
      document.getElementById('race-lights')?.classList.add('hidden');
      this.camera.fov = 67.5;
      this.camera.updateProjectionMatrix();
      this.carModel.syncFromPhysics(this.physics, this.simTime);
      this.sky.update(
        { x: this.physics.x, y: this.physics.y, z: this.physics.z },
        this.simTime,
        { fx: Math.sin(this.physics.yaw), fz: Math.cos(this.physics.yaw) }
      );
      this._updateCamera(0.016);
      this.shadowUpdates.needsUpdate = true;
    } else if (shot === 'tcam_high') {
      api.start();
      api.setWeather('golden');
      api.setCameraMode('T-CAM HI');
      this.race.gridSlot = 6;
      this.startStandingRace(5);
      api.setPaused(true);
      this.race.phase = 'racing';
      document.getElementById('race-lights')?.classList.add('hidden');
      this.camera.fov = 72.0;
      this.camera.updateProjectionMatrix();
      this.carModel.syncFromPhysics(this.physics, this.simTime);
      this.sky.update(
        { x: this.physics.x, y: this.physics.y, z: this.physics.z },
        this.simTime,
        { fx: Math.sin(this.physics.yaw), fz: Math.cos(this.physics.yaw) }
      );
      this._updateCamera(0.016);
      this.shadowUpdates.needsUpdate = true;
    } else if (shot === 'car_front' || shot === 'car_side' || shot === 'car_top' || shot === 'car_rear') {
      api.start();
      api.setPaused(true);
      api.setWeather(new URLSearchParams(location.search).get('w') || 'afternoon');
      api.setHudVisible(false);
      api.teleport(4240, 0, 0);
      this.ai.setVisible(false);
      const st = api.getState();
      const sp = this.track.sampleAtS(this.physics.trackS);
      if (shot === 'car_front') {
        api.setCustomCamera(
          [st.pos[0] + sp.fx * 6.4, st.pos[1] + 0.62, st.pos[2] + sp.fz * 6.4],
          [st.pos[0], st.pos[1] + 0.44, st.pos[2]],
          28
        );
      } else if (shot === 'car_side') {
        api.setCustomCamera(
          [st.pos[0] + sp.rx * 9.4 + sp.fx * 0.28, st.pos[1] + 0.54, st.pos[2] + sp.rz * 9.4 + sp.fz * 0.28],
          [st.pos[0] + sp.fx * 0.28, st.pos[1] + 0.44, st.pos[2] + sp.fz * 0.28],
          27
        );
      } else if (shot === 'car_top') {
        api.setCustomCamera(
          [st.pos[0] - sp.fx * 0.08 + sp.rx * 0.01, st.pos[1] + 9.2, st.pos[2] - sp.fz * 0.08 + sp.rz * 0.01],
          [st.pos[0] + sp.fx * 0.28, st.pos[1] + 0.35, st.pos[2] + sp.fz * 0.28],
          38
        );
      } else if (shot === 'car_rear') {
        api.setCustomCamera(
          [st.pos[0] - sp.fx * 5.8 + sp.rx * 1.9, st.pos[1] + 0.72, st.pos[2] - sp.fz * 5.8 + sp.rz * 1.9],
          [st.pos[0], st.pos[1] + 0.44, st.pos[2]],
          30
        );
      }
    } else if (shot === 'senna_rivals') {
      api.start();
      api.setPaused(true);
      api.setWeather('afternoon');
      api.setHudVisible(false);
      // Place 6 rival cars spaced through the Turn 1 Senna S braking -> apex -> T2 switchback to verify the racing line!
      const sSpots = [180, 235, 285, 330, 385, 440];
      for (let i = 0; i < sSpots.length && i < this.ai.cars.length; i++) {
        this.ai.cars[i].s = sSpots[i];
        this.ai.cars[i].avoidOffset = 0;
      }
      this.ai.update(0.016, 1.0, null);
      this.carModel.root.visible = false;
      const spLook = this.track.sampleAtS(310);
      const spCam = this.track.sampleAtS(165);
      api.setCustomCamera(
        [spCam.x + spCam.rx * 16, spCam.y + 22, spCam.z + spCam.rz * 16],
        [spLook.x, spLook.y + 0.5, spLook.z],
        46
      );
    } else if (shot === 'tcam_ref') {
      api.start();
      api.setPaused(true);
      api.setWeather('afternoon');
      api.setCameraMode('T-CAM');
      api.teleport(1920, 165, -2.2);
      // Place 4 rival F1 cars racing ahead around Ferradura sweeping curve (matching F1 25 reference framing!)
      const rOffsets = [
        [1942, 0.0],
        [1974, 0.5],
        [2004, -0.4],
        [2036, 0.0],
      ];
      for (let i = 0; i < rOffsets.length && i < this.ai.cars.length; i++) {
        this.ai.cars[i].s = rOffsets[i][0];
        this.ai.cars[i].avoidOffset = rOffsets[i][1];
      }
      this.ai.update(0.016, 1.0, null);
      api.simulate(0.12, { throttle: 0.72, brake: 0, steer: 0.24, ers: false });
    } else if (shot === 'senna_verstappen') {
      // Exact comparison frame matching Verstappen's 8.0s Turn 1 Senna S exit onboard (iRyLTA5mTgk)!
      api.start();
      api.setPaused(true);
      api.setWeather('afternoon');
      api.setCameraMode('T-CAM');
      api.teleport(326, 174, -5.65);
      this.ai.setVisible(false);
      api.simulate(0.24, { throttle: 0.55, brake: 0, steer: -0.46, ers: false });
    } else if (shot === 'subida_check') {
      api.start();
      api.setPaused(true);
      api.setWeather('afternoon');
      api.setCameraMode('T-CAM');
      api.teleport(3640, 265, 0.0);
      this.ai.setVisible(false);
    } else if (shot === 'bico_check') {
      // Exact Turn 10 Bico de Pato (R≈22m tightest hairpin!) apex view verifying smooth white line & zero kerb grass!
      api.start();
      api.setPaused(true);
      api.setWeather('afternoon');
      api.setCameraMode('T-CAM');
      api.teleport(2706, 0, 1.4);
      this.ai.setVisible(false);
    } else if (shot === 'launch_spin') {
      // Standing-start burnout / launch wheelspin verification (twin rubber marks + smoke billowing past rear wing!)
      api.start();
      api.setPaused(true);
      api.setWeather('afternoon');
      api.setCameraMode('CHASE');
      api.teleport(4278, 0, -1.6);
      this.ai.setVisible(false);
      api.simulate(0.85, { throttle: 1.0, brake: 0, steer: 0.04, ers: true });
    } else if (shot === 'hud_minimal') {
      api.start();
      api.setPaused(true);
      api.setWeather('golden');
      api.setCameraMode('T-CAM');
      this.hud.toggleMinimalMode(true);
      api.teleport(1920, 212, -2.0);
      api.simulate(0.16, { throttle: 1.0, brake: 0, steer: 0.18, ers: true });
    } else if (shot === 'pit_exit') {
      const pCfg = resolvePitConfig(this.track);
      const midS = 0.5 * (pCfg.exitWallEndS + pCfg.exitBlendEndS);
      const tgtMid = getPitExitTarget(this.track, midS, pCfg.playerBoxS, pCfg);
      const spCam = this.track.sampleSmoothAtS(pCfg.exitWallEndS - 18);
      const spLook = this.track.sampleSmoothAtS(pCfg.exitBlendEndS - 6);
      const side = pCfg.side ?? -1;
      const camLat = side * (spCam.hw + 4.2);
      const lookLat = side * (spLook.hw - 2.6);
      api.start();
      api.setPaused(true);
      api.setWeather('afternoon');
      api.setHudVisible(false);
      this.ai.setVisible(false);
      api.teleport(midS, 165, tgtMid.lat);
      api.setCustomCamera(
        [spCam.x + spCam.rx * camLat, spCam.y + spCam.ry * camLat + 7.5, spCam.z + spCam.rz * camLat],
        [spLook.x + spLook.rx * lookLat, spLook.y + spLook.ry * lookLat + 0.6, spLook.z + spLook.rz * lookLat],
        48
      );
    } else if (shot === 'drs_line_check') {
      api.start();
      api.setPaused(true);
      api.setWeather('golden');
      api.setCameraMode('T-CAM');
      api.teleport(725, 240, 0.0);
      this.ai.setVisible(false);
    } else if (shot === 'sector2_check') {
      api.start();
      api.setPaused(true);
      api.setWeather('golden');
      api.setCameraMode('T-CAM');
      api.teleport(1303, 285, 0.0);
      this.ai.setVisible(false);
    } else if (shot === 'offtrack_check') {
      // Verify flush off-track grass corridor right next to the Senna S inner wall (previously 7.4m gap / 46° cliff!)
      api.start();
      api.setPaused(true);
      api.setWeather('golden');
      api.setCameraMode('CHASE');
      api.teleport(320, 45, -15.5);
      this.ai.setVisible(false);
    } else if (shot === 'racing_line_check') {
      // Verify live speed-reactive cyan -> green -> amber -> red -> crimson racing line!
      const spParams = new URLSearchParams(window.location.search);
      const shotS = Number(spParams.get('s'));
      const shotKmh = Number(spParams.get('kmh'));
      const shotMode = spParams.get('lineMode') === 'corners' ? 'corners' : 'full';
      api.start();
      api.setPaused(true);
      api.setWeather('golden');
      api.setCameraMode('T-CAM');
      this._applyRacingLineMode(shotMode, false, false);
      api.teleport(
        Number.isFinite(shotS) && spParams.has('s') ? shotS : 195,
        Number.isFinite(shotKmh) && spParams.has('kmh') ? shotKmh : 295,
        1.5
      );
      this._updateRacingLineVisuals(0.016, true);
      this.ai.setVisible(false);
    } else if (shot === 'race_grid') {
      // Standing-start Grand Prix P5 midfield view with 4 of 5 red FIA lights lit (3D gantry + HUD bar!)
      this.sessionMode = 'race';
      this.race.totalLaps = 5;
      this.race.gridSlot = 4;
      this._useWeather(new URLSearchParams(location.search).get('w') || 'golden');
      this.startStandingRace(5);
      this.paused = true;
      this.race.lightsLit = 4;
      this._setStartLightsVisual(4, false);
      this.physics.rpm = 10420;
      this.physics.throttle = 0.88;
      this.carModel.syncFromPhysics(this.physics, 0.5);
      this._updateCamera(0.016);
    } else if (shot === 'race_finish') {
      // Official F1 2026 Checkered Flag classification screen showcase
      this._isShotPreview = true;
      this.sessionMode = 'race';
      this.race.totalLaps = 5;
      this.race.gridSlot = 4;
      this._useWeather(new URLSearchParams(location.search).get('w') || 'golden');
      this.startStandingRace(5);
      this.paused = true;
      this.race.phase = 'finished';
      this.race.finishTime = 386.42;
      this.race.playerRaceDist = 5 * this.track.totalLength;
      this.race.trackLimitWarnings = 4;
      this.race.penaltySec = 5;
      this.race.maxSpeedKmh = 337;
      this.race.contactCount = 1;
      this.race.forcedWideCount = 1;
      this.race.launchLabel = 'OPTIMAL';
      this.race.launchRpm = 9920;
      this.race.stints = ['soft', 'medium'];
      this.pit.stops = 1;
      this.race.pitLog = [{ lap: 3, fromComp: 'soft', toComp: 'medium', duration: 2.4 }];
      this.physics.setup.compound = 'medium';
      this.physics.avgTireWear = 0.24;
      this.race.lapRecords = [
        { lap: 1, time: 79.418, s1: 20.912, s2: 39.844, s3: 18.662, compound: 'soft', valid: true, pitted: false, warnings: 0, penaltyAdded: 0, maxSpeedKmh: 329 },
        { lap: 2, time: 76.504, s1: 19.624, s2: 38.712, s3: 18.168, compound: 'soft', valid: true, pitted: false, warnings: 1, penaltyAdded: 0, maxSpeedKmh: 334 },
        { lap: 3, time: 80.192, s1: 19.510, s2: 38.605, s3: 22.077, compound: 'soft', valid: true, pitted: true, pitTo: 'medium', pitDur: 2.4, warnings: 2, penaltyAdded: 0, maxSpeedKmh: 331 },
        { lap: 4, time: 74.982, s1: 19.188, s2: 37.940, s3: 17.854, compound: 'medium', valid: true, pitted: false, warnings: 0, penaltyAdded: 0, maxSpeedKmh: 337 },
        { lap: 5, time: 75.324, s1: 19.310, s2: 38.282, s3: 17.732, compound: 'medium', valid: true, pitted: false, warnings: 1, penaltyAdded: 5, maxSpeedKmh: 336 },
      ];
      this.race.events = [
        { lap: 1, kind: 'good', text: '⚡ OPTIMAL LAUNCH (9,920 RPM)' },
        { lap: 2, kind: 'warn', text: '⚠ TRACK LIMITS 1/3 T4' },
        { lap: 2, kind: 'good', text: '🟢 FORCED WIDE — NO PENALTY (T8)' },
        { lap: 3, kind: 'warn', text: '⬛⬜ B&W FLAG (3/3) T12' },
        { lap: 3, kind: 'info', text: '🔧 PIT STOP 2.4s (S → M)' },
        { lap: 5, kind: 'penalty', text: '🟥 +5.0s TRACK LIMITS T1' },
      ];
      this.timing.bestLap = 74.982;
      const total = this.track.totalLength;
      this.ai.cars.forEach((c, idx) => {
        c.gridHold = false;
        if (idx === 0) {
          c.finished = true;
          c.finishTime = 384.88;
          c.raceDist = 5 * total + 110;
        } else {
          c.finished = false;
          c.raceDist = 5 * total - (idx * 95 + 42);
        }
      });
      document.getElementById('race-lights')?.classList.add('hidden');
      this._showRaceResults();
    } else if (shot === 'replay') {
      // Showcase live F1 TV Broadcast Replay Director overlooking Senna S with player & AI pack!
      this.sessionMode = 'race';
      this._useWeather(new URLSearchParams(location.search).get('w') || 'golden');
      this.started = true;
      this.hud.setVisible(true);
      document.getElementById('title-overlay')?.classList.add('hidden');
      this._clearReplayBuffer();
      const total = this.track.totalLength;
      const startS = 180;
      for (let i = 0; i < 180; i++) {
        const dtStep = 1 / REPLAY_HZ;
        const s = (startS + i * 2.15) % total;
        const sp = this.track.sampleSmoothAtS(s);
        this.physics.x = sp.x + sp.rx * -1.4;
        this.physics.y = sp.y + sp.ry * -1.4;
        this.physics.z = sp.z + sp.rz * -1.4;
        this.physics.yaw = Math.atan2(sp.fx, sp.fz);
        this.physics.roadPitch = Math.asin(Math.max(-0.3, Math.min(0.3, sp.fy)));
        this.physics.roadBank = sp.bank;
        this.physics.trackS = s;
        this.physics.speed = 64.5;
        this.physics.speedKmh = 232;
        this.physics.gear = 6;
        this.physics.rpm = 11420;
        this.physics.throttle = 0.96;
        this.physics.brake = 0;
        this.physics.drsActive = i < 45;
        this.physics.ersActive = i >= 60 && i <= 140;
        this.ai.cars.forEach((c, idx) => {
          const cs = (s + (idx - 2) * 14.5 + total) % total;
          const csp = this.track.sampleSmoothAtS(cs);
          const clat = (idx % 2 === 0 ? 2.1 : -2.2);
          c.worldX = csp.x + csp.rx * clat;
          c.worldY = csp.y + csp.ry * clat;
          c.worldZ = csp.z + csp.rz * clat;
          c.yaw = Math.atan2(csp.fx, csp.fz);
          c.pitch = -Math.asin(Math.max(-0.3, Math.min(0.3, csp.fy)));
          c.roll = -csp.bank;
          c.speed = 63;
          c.spin = i * 4.5;
        });
        this._recordReplayFrame(dtStep);
      }
      this.enterReplay({ camMode: 'tv', startSec: 2.95, playing: false });
      this._stepReplay(0.016);
    }
  }

  /** Hybrid 16:9 broadcast floor: letterbox top/bottom on narrow windows (<16:9), fill natively (Hor+) on >=16:9 / ultrawide. */
  _computeStageSize() {
    const MIN_ASPECT = 16 / 9;
    const winW = Math.max(1, window.innerWidth || document.documentElement.clientWidth);
    const winH = Math.max(1, window.innerHeight || document.documentElement.clientHeight);
    // A phone held upright, or with its rotation locked: the whole game is drawn turned on its side to fill the screen.
    if (this.touch?.active && winH > winW) return { w: winH, h: winW, letterboxed: false, turned: true };
    const letterboxed = winW / winH < MIN_ASPECT - 0.002;
    const w = winW;
    const h = letterboxed ? Math.max(1, Math.round(winW / MIN_ASPECT)) : winH;
    return { w, h, letterboxed };
  }

  /** On-screen thumb controls for phones and tablets (see touchControls.js) */
  _setupTouch() {
    this.touch = new TouchControls(this.stageEl, {
      onPause: () => { if (this.started && !this.menuOpen) this.openPauseMenu(); },
      onReset: () => this.resetOnTrack(),
      onCamera: () => this.cycleCamera(),
      onBoost: () => {
        if (!this.touch.boost && this.physics.ersEnergy < 0.08) {
          this.hud.showToast('BATTERY EMPTY', 1.1);
          return;
        }
        this.touch.boost = !this.touch.boost;
      },
      onAero: () => {
        if (this.physics.drsAvailable) this.touch.queueAero();
        else this.hud.showToast('ACTIVE AERO: STRAIGHTS ONLY', 1.2);
      },
    });
  }

  _bindEvents() {
    this._setupTouch();
    const resize = () => {
      const { w, h, letterboxed, turned } = this._computeStageSize();
      this.viewportW = w;
      this.viewportH = h;
      document.documentElement.style.setProperty('--stage-w', `${w}px`);
      document.documentElement.style.setProperty('--stage-h', `${h}px`);
      this.stageEl?.classList.toggle('is-letterboxed', letterboxed);
      this.stageEl?.classList.toggle('is-turned', Boolean(turned));
      if (this.touch) this.touch.turned = Boolean(turned);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h, false);
      if (this.composer) {
        this.composer.setSize(w, h);
        if (this.bloomPass) this.bloomPass.setSize(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)));
      }
      // Continuously scale the entire HUD, start overlay, Driver Passport & Garage Hub proportionally inside the stage!
      const uiScale = Math.max(0.36, Math.min(1.18, Math.min(w / 1280, h / (this.touch?.active && h < 500 ? 620 : 720)))); // larger text on a phone
      document.documentElement.style.setProperty('--ui-scale', uiScale.toFixed(4));
      if (this._garageOpen && !this.garagePreview?.isActive()) this._garageFreezeDirty = true;
    };
    window.addEventListener('resize', resize);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', resize);
    }
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(resize).observe(document.documentElement);
    }
    resize();

    // Efficient background processing: pause animation accumulation when tab hidden
    document.addEventListener('visibilitychange', () => {
      this.docHidden = document.hidden;
      if (this.docHidden) this.frameAdvice?.(0);
      this.graphics.suspended = true;
      if (!document.hidden) this.lastFrameMs = performance.now();
    });

    window.addEventListener('keydown', (e) => {
      if (document.querySelector('.exp-panel:not(.hidden)')) return;
      // 1. Keybinding capture mode inside Garage Setup Hub -> Assists & Keys
      if (this._listeningKeyAction) {
        e.preventDefault();
        e.stopImmediatePropagation();
        const actId = this._listeningKeyAction;
        if (e.code === 'Escape') {
          this._setListeningKeyAction(null);
          return;
        }
        const res = this.keyBindings.rebind(actId, e.code);
        this._setListeningKeyAction(null);
        if (res.ok) {
          const def = ACTION_DEFS.find((d) => d.id === actId);
          const swapMsg = res.swappedWith ? ` (swapped with ${res.swappedWith.short})` : '';
          this.hud?.showToast?.(`⌨ ${def?.label?.toUpperCase() || actId} → ${formatKeyCode(e.code)}${swapMsg}`, 2.1);
          this._syncKeybindUI();
        } else {
          this.hud?.showToast?.('⚠ THAT KEY IS RESERVED — CHOOSE ANOTHER', 1.8);
        }
        return;
      }

      // 2. Ignore global hotkeys while typing in text inputs (e.g. Paddock Chat, Driver Name, Server URL)
      const activeEl = document.activeElement;
      const isTyping = Boolean(
        activeEl &&
        (activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          activeEl.tagName === 'SELECT' ||
          activeEl.isContentEditable) &&
        activeEl.type !== 'checkbox' &&
        activeEl.type !== 'range' &&
        activeEl.type !== 'button'
      );
      if (isTyping) {
        if (e.code === 'Escape') activeEl.blur();
        return;
      }

      // Before a session these keys belong to the carousel, not steering.
      // Don't prevent their default here or leave them in the driving key set.
      if (!this.started && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) return;

      const kb = this.keyBindings;
      if (kb.shouldPreventDefault(e.code)) {
        e.preventDefault();
      }
      if (!this.keys.has(e.code)) {
        if (this.replay?.active) {
          if (kb.matches('replay', e.code) || e.code === 'Escape') {
            e.preventDefault();
            this.exitReplay();
          } else if (e.code === 'Space') {
            e.preventDefault();
            this._toggleReplayPlay();
          } else if (kb.matches('camera', e.code)) {
            this._cycleReplayCamera();
          } else if (e.code === 'ArrowLeft') {
            this._seekReplayBy(-10.0);
          } else if (e.code === 'ArrowRight') {
            this._seekReplayBy(10.0);
          } else if (e.code === 'BracketLeft' || e.code === 'ArrowUp') {
            e.preventDefault();
            this._cycleReplayTarget(-1);
          } else if (e.code === 'BracketRight' || e.code === 'ArrowDown') {
            e.preventDefault();
            this._cycleReplayTarget(1);
          } else if (e.code === 'KeyF') {
            e.preventDefault();
            this._jumpToReplayFastestLap();
          } else if (e.code === 'Home' || e.code === 'Digit0') {
            this._seekReplayTo(0);
          } else if (kb.matches('mute', e.code)) {
            this._toggleAudio();
          } else if (kb.matches('engineSound', e.code)) {
            this._cycleEngineSound();
          }
          this.keys.add(e.code);
          return;
        }
        const keyEBoundElsewhere = Object.entries(kb.bindings).some(([k, v]) => k !== 'drs' && v === 'KeyE');
        if (kb.matches('drs', e.code) || (!keyEBoundElsewhere && e.code === 'KeyE')) this.drsToggleQueued = true;
        if (kb.matches('shift', e.code) && this.started) this.shiftQueued = 'smart';
        if (kb.matches('camera', e.code) && this.started) this.cycleCamera();
        if (kb.matches('replay', e.code) && this.started) {
          this.enterReplay({ fromPause: this.menuOpen });
        }
        if (kb.matches('reset', e.code) && this.started) this.resetOnTrack();
        if (kb.matches('mute', e.code)) this._toggleAudio();
        if (kb.matches('engineSound', e.code)) this._cycleEngineSound();
        if (kb.matches('setup', e.code)) this._toggleSetupDrawer();
        const setupOpenNow = !document.getElementById('setup-drawer')?.classList.contains('hidden');
        if ((kb.matches('pause', e.code) || e.code === 'Pause') && this.started && !this.menuOpen && !setupOpenNow) {
          this.paused = !this.paused;
          this.audio.setPaused(this.paused);
          this.hud.showToast(this.paused ? 'PAUSED' : 'RESUMED', 1.4);
        }
        if (kb.matches('perf', e.code) && this.started) {
          const shown = this.hud.togglePerfPanel();
          this.hud.showToast(shown ? 'PERF PROFILER: ON' : 'PERF PROFILER: OFF', 1.2);
        }
        if (kb.matches('hudMode', e.code) && this.started) {
          const minimal = this.hud.toggleMinimalMode();
          this.hud.showToast(minimal ? 'HUD: MINIMAL BROADCAST' : 'HUD: F1 2026 FULL', 1.2);
        }
        if (kb.matches('tireView', e.code) && this.started) this._cycleTireView();
        if (kb.matches('standings', e.code) && this.started) {
          const shown = this.hud.toggleStandingsTower();
          this.hud.showToast(shown ? 'STANDINGS TOWER: ON' : 'STANDINGS TOWER: OFF', 1.2);
        }
        if (kb.matches('pit', e.code) && this.started && !this.menuOpen) {
          this._togglePitRequest();
        }
        if (this.started && (this.pit.requested || this.pit.phase === 'entry')) {
          if (e.code === 'Digit1') this._setPitNextCompound('soft');
          if (e.code === 'Digit2') this._setPitNextCompound('medium');
          if (e.code === 'Digit3') this._setPitNextCompound('hard');
          if (e.code === 'Digit4') this._setPitNextCompound('intermediate');
          if (e.code === 'Digit5') this._setPitNextCompound('wet');
        }
        if (kb.matches('racingLine', e.code) && this.started) {
          const order = ['off', 'corners', 'full'];
          const next = order[(order.indexOf(this.racingLineMode) + 1) % order.length];
          this._applyRacingLineMode(next, true);
        }
        if (kb.matches('nameTags', e.code) && this.started) {
          this.nameTags.on = !this.nameTags.on;
          this.hud.showToast(this.nameTags.on ? 'DRIVER NAMES: ON' : 'DRIVER NAMES: OFF', 1.2);
        }
        if (kb.matches('ghost', e.code) && this.started) {
          this._setGhostEnabled(!this.ghostEnabled, true);
        }
        if (e.code === 'Escape') {
          e.preventDefault();
          const isMpOpen = !document.getElementById('mp-overlay')?.classList.contains('hidden');
          const isSetupOpen = !document.getElementById('setup-drawer')?.classList.contains('hidden');
          if (isMpOpen) {
            this.mpOverlay?.close();
            if (!this.started) document.getElementById('title-overlay')?.classList.remove('hidden');
          } else if (isSetupOpen) {
            this._setSetupDrawerOpen(false);
          } else if (this.mainMenu?.handleEscape()) {
            // menu consumed Esc (closed controls popover / stepped back from session setup)
          } else if (this.started) {
            if (this.menuOpen) {
              this.resumeFromMenu();
            } else {
              this.openPauseMenu();
            }
          }
        }
      }
      this.keys.add(e.code);
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
    });
    const onFullscreenChange = () => {
      this.keys.delete('Escape');
      // Safari and Firefox ignore Keyboard Lock, so tapping Esc exits full screen directly; pause safely while driving.
      const isFull = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
      const canLockEsc = Boolean(navigator.keyboard?.lock);
      if (!isFull && !canLockEsc && this.started && !this.paused && !this.menuOpen) {
        this.openPauseMenu();
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);
  }

  _bindPillGroup(containerId, onSelect) {
    const el = document.getElementById(containerId);
    if (!el) return;
    el.addEventListener('click', (e) => {
      const btn = e.target.closest('.pill');
      if (!btn || !el.contains(btn)) return;
      el.querySelectorAll('.pill').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      onSelect(btn.dataset.val);
    });
  }

  _syncPillGroup(containerId, val) {
    const el = document.getElementById(containerId);
    if (!el) return;
    el.querySelectorAll('.pill').forEach((b) => {
      b.classList.toggle('active', b.dataset.val === String(val));
    });
  }

  _bindUI() {
    this._currentLivery = 'silver';
    this._applyingCloudSettings = false;
    this._isShotPreview = false;

    const setHandling = (val) => {
      this.physics.setup.handling = val;
      if (val === 'pro') {
        this.physics.setup.tcLevel = 0;
        this.physics.setup.absLevel = 0;
      } else {
        this.physics.setup.tcLevel = 1;
        this.physics.setup.absLevel = 1;
      }
      this._syncPillGroup('start-handling', val);
      this._syncPillGroup('setup-handling', val);
      this._syncPillGroup('setup-tc', this.physics.setup.tcLevel);
      this._syncPillGroup('setup-abs', this.physics.setup.absLevel);
      this._loadPersonalBest(val);
      this._scheduleCloudSettings();
    };
    this._setHandlingUI = setHandling;

    this._syncPillGroup('start-weather', this._currentWeather);
    const setWeather = (val) => {
      rememberWeather(this.trackId, val);
      const soft = !this.started && !this._switchingTrack && this._drewFirstFrame && val !== this._currentWeather;
      if (soft) this.crossfade.hold(() => this._drawPicture());
      this._useWeather(val);
      if (soft) this._nextFrame().then(() => this._nextFrame()).then(() => this.crossfade.release());
    };

    const updateLiveryStageMeta = (val) => {
      const trackEl = document.getElementById('setup-livery');
      const items = trackEl ? Array.from(trackEl.querySelectorAll('.pill:not(.hidden)')) : [];
      const matchVal = val === 'custom' && this._activeCustomId ? `custom:${this._activeCustomId}` : val;
      const idx = items.findIndex((b) => b.dataset.val === matchVal);
      const card = idx >= 0 ? items[idx] : null;
      const numEl = document.getElementById('g-liv-active-num');
      const titleEl = document.getElementById('g-liv-active-name');
      const subEl = document.getElementById('g-liv-active-sub');
      const cntEl = document.getElementById('g-liv-counter');
      if (numEl && card) numEl.textContent = card.dataset.num || '';
      if (titleEl && card) titleEl.textContent = card.dataset.name || card.querySelector('strong')?.textContent || '';
      if (subEl && card) subEl.textContent = card.dataset.sub || '';
      if (cntEl && items.length) cntEl.textContent = `${Math.max(1, idx + 1)} / ${items.length}`;
    };

    const setLivery = (val) => {
      let chosenCustomId = null;
      if (typeof val === 'string' && val.startsWith('custom:')) {
        chosenCustomId = val.slice(7);
        val = 'custom';
      }
      if (val === 'custom') {
        const entry = (chosenCustomId && this._customDesigns?.find((e) => e.id === chosenCustomId))
          || (this._activeCustomId && this._customDesigns?.find((e) => e.id === this._activeCustomId))
          || this._customDesigns?.[0];
        if (entry) {
          this._activeCustomId = entry.id;
          this._customDesign = setCustomDesign(entry.design);
          saveLocalDesignLibrary(this._customDesigns, this._activeCustomId, CUSTOM_DESIGN_KEY);
          this._syncCustomDesignChrome();
        } else if (!this._customDesign) {
          val = 'silver'; // (no design made on this device yet)
        }
      }
      // If the player explicitly chose a specific saved custom helmet, preserve it when switching car liveries
      if (this._currentHelmet === 'custom' && this._activeCustomHelmetId) {
        const hEntry = this._customDesigns?.find((e) => e.id === this._activeCustomHelmetId);
        if (hEntry) setCustomHelmetDesign(hEntry.design);
      }
      this._currentLivery = val;
      if (val === 'custom') {
        if (this.carModel.liveryKey === 'custom') this.carModel.refreshCustomDesign();
        else this.carModel.setLivery('custom');
      } else {
        this.carModel.setLivery(val);
      }
      this._dressTeamMate();
      const setupVal = val === 'custom' && this._activeCustomId ? `custom:${this._activeCustomId}` : val;
      this._syncPillGroup('setup-livery', setupVal);
      this._syncPillGroup('menu-livery', setupVal);
      const named = document.querySelector('#menu-livery .active');
      const label = named?.title || (val === 'custom' ? (this._customDesign?.name || 'My Design') : (LIVERIES[val]?.name || val));
      const nameEl = document.getElementById('menu-livery-name');
      if (nameEl) nameEl.textContent = label;
      updateLiveryStageMeta(setupVal);
      this._liveryCarousel?.syncToValue(setupVal);
      this._menuLiveryStrip?.syncToValue(setupVal);
      if (this._currentHelmet === 'team') this._syncHelmetStageMeta?.('team');
      this._updateGarageBlueprint?.();
      this._scheduleCloudSettings();
    };
    this._setLiveryUI = setLivery;
    this._updateLiveryStageMeta = updateLiveryStageMeta;
    this._initDesignStudio();
    // the tab click follows the game's master volume and mute
    document.addEventListener('click', () => setUiSoundVolume(this.audio?.muted ? 0 : this.audio?.volumes?.master ?? 1), true);
    initTabSounds();
    initFullscreen();

    this._bindPillGroup('start-handling', setHandling);
    this._bindPillGroup('setup-handling', setHandling);
    decorateWeatherPills(['start-weather', 'mp-weather-pills']);
    this._bindPillGroup('start-weather', setWeather);
    this._bindPillGroup('setup-livery', setLivery);
    this._bindPillGroup('menu-livery', setLivery);

    // Driver helmet: "Team" wears the helmet that goes with the chosen livery; the others are fixed paint schemes.
    // The choice is remembered on this device.
    const helmetSwatchBg = (d) => (d
      ? `linear-gradient(160deg, ${d.base} 0 44%, ${d.a} 44% 62%, ${d.b} 62% 76%, ${d.base} 76%)`
      : 'linear-gradient(135deg, #cbd5e1 0 50%, #334155 50%)');
    const patternLabel = (d) => (!d ? 'MATCHES LIVERY' : d.pattern === 'stripe' ? 'CROWN STRIPE' : d.pattern === 'cap' ? 'TOP CAP' : 'CLASSIC BANDS');
    for (const id of ['menu-helmet', 'setup-helmet']) {
      const row = document.getElementById(id);
      if (!row) continue;
      const opts = [['team', 'Team', null], ...Object.entries(HELMET_DESIGNS).filter(([k]) => k !== 'custom').map(([k, d]) => [k, d.name, d])];
      for (const [val, label, d] of opts) {
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.val = val;
        if (id === 'menu-helmet') {
          b.className = 'pill gm-yc-swatch gm-yc-helmet';
          b.title = label;
          b.setAttribute('aria-label', label);
          b.style.background = helmetSwatchBg(d);
          row.appendChild(b);
          continue;
        }
        // Garage Helmet tab: horizontal showroom carousel cards
        b.className = 'pill g-hlm-slide';
        b.dataset.name = val === 'team' ? 'Team Helmet' : label;
        b.dataset.sub = patternLabel(d);
        const sw = document.createElement('div');
        sw.className = 'g-hlm-swatch';
        sw.style.background = helmetSwatchBg(d);
        const visor = document.createElement('span');
        visor.className = 'g-hlm-visor';
        visor.setAttribute('aria-hidden', 'true');
        sw.appendChild(visor);
        const foot = document.createElement('div');
        foot.className = 'g-slide-foot';
        const strong = document.createElement('strong');
        strong.textContent = val === 'team' ? 'Team Match' : label;
        const sub = document.createElement('span');
        sub.className = 'mono';
        sub.textContent = patternLabel(d);
        foot.append(strong, sub);
        b.append(sw, foot);
        row.appendChild(b);
      }
    }
    // Inject all saved custom design helmets into #menu-helmet, #start-helmet, and #setup-helmet now that they exist
    this._syncCustomDesignChrome();

    const syncHelmetStageMeta = (keyOrVal) => {
      const isCustomSlot = typeof keyOrVal === 'string' && keyOrVal.startsWith('custom:');
      const customId = isCustomSlot ? keyOrVal.slice(7) : (keyOrVal === 'custom' ? this._activeCustomHelmetId : null);
      const customEntry = customId ? this._customDesigns?.find((e) => e.id === customId) : null;
      const key = isCustomSlot ? 'custom' : keyOrVal;
      const effectiveKey = key === 'team' ? (this.carModel.helmetKey || 'classic') : key;
      const d = (key === 'custom' && customEntry)
        ? helmetFromDesign(customEntry.design)
        : (HELMET_DESIGNS[effectiveKey] || HELMET_DESIGNS.classic);
      const dispName = key === 'custom' && customEntry ? customEntry.design.name : d.name;
      const tagEl = document.getElementById('g-hlm-active-tag');
      const nameEl = document.getElementById('g-hlm-active-name');
      const subEl = document.getElementById('g-hlm-active-sub');
      const pTitle = document.getElementById('g-hlm-panel-title');
      const pDesc = document.getElementById('g-hlm-panel-desc');
      const palEl = document.getElementById('g-hlm-palette');
      const cntEl = document.getElementById('g-hlm-counter');

      if (tagEl) tagEl.textContent = key === 'team' ? 'AUTO' : key === 'custom' ? 'CUSTOM' : patternLabel(d).split(' ')[0];
      if (nameEl) nameEl.textContent = key === 'team' ? `Team (${dispName})` : dispName;
      if (subEl) subEl.textContent = key === 'team' ? 'FOLLOWS CHOSEN LIVERY' : key === 'custom' ? 'YOUR OWN DESIGN' : patternLabel(d);
      if (pTitle) pTitle.textContent = key === 'team' ? 'Team Match' : dispName;
      if (pDesc) {
        pDesc.textContent = key === 'team'
          ? `Automatically wears the signature ${dispName} helmet for your selected team livery. Pick any fixed helmet below or design your own.`
          : `${patternLabel(d)} paint scheme worn across every team livery. Drag the 3D helmet to inspect all angles, or build a custom helmet in the Design Studio.`;
      }
      if (palEl && d) {
        const chips = [
          ['Shell', d.base],
          ['Primary', d.a],
          ['Accent', d.b],
          ...(d.pin && d.pin !== d.a ? [['Pin', d.pin]] : []),
        ];
        palEl.replaceChildren(...chips.map(([lbl, hex]) => {
          const span = document.createElement('span');
          span.className = 'g-hlm-chip mono';
          const sw = document.createElement('i');
          sw.style.background = hex;
          span.append(sw, document.createTextNode(lbl));
          return span;
        }));
      }
      const trackEl = document.getElementById('setup-helmet');
      const items = trackEl ? Array.from(trackEl.querySelectorAll('.pill:not(.hidden)')) : [];
      const matchVal = key === 'custom' && customEntry ? `custom:${customEntry.id}` : key;
      const idx = items.findIndex((b) => b.dataset.val === matchVal);
      if (cntEl && items.length) cntEl.textContent = `${Math.max(1, idx + 1)} / ${items.length}`;
    };
    this._syncHelmetStageMeta = syncHelmetStageMeta;

    const setHelmet = (val) => {
      let chosenCustomId = null;
      if (typeof val === 'string' && val.startsWith('custom:')) {
        chosenCustomId = val.slice(7);
        val = 'custom';
      }
      let customEntry = null;
      if (val === 'custom') {
        customEntry = (chosenCustomId && this._customDesigns?.find((e) => e.id === chosenCustomId))
          || (this._activeCustomHelmetId && this._customDesigns?.find((e) => e.id === this._activeCustomHelmetId))
          || (this._activeCustomId && this._customDesigns?.find((e) => e.id === this._activeCustomId))
          || this._customDesigns?.[0]
          || null;
        if (customEntry) {
          this._activeCustomHelmetId = customEntry.id;
          setCustomHelmetDesign(customEntry.design);
        } else if (!this._customDesign) {
          val = 'team';
          this._activeCustomHelmetId = null;
        }
      } else {
        this._activeCustomHelmetId = null;
        // Switching back to Team helmet on a custom livery restores that livery's own matching helmet
        if (val === 'team' && this._currentLivery === 'custom' && this._customDesign) {
          setCustomHelmetDesign(this._customDesign);
        }
      }
      const key = HELMET_DESIGNS[val] ? val : 'team';
      this._currentHelmet = key;
      if (key === 'custom') {
        if (this.carModel.helmetKey === 'custom') this.carModel.refreshCustomHelmet();
        else this.carModel.setHelmet('custom');
      } else {
        this.carModel.setHelmet(key === 'team' ? null : key);
      }
      const syncVal = key === 'custom' && customEntry ? `custom:${customEntry.id}` : key;
      this._syncPillGroup('menu-helmet', syncVal);
      this._syncPillGroup('setup-helmet', syncVal);
      const dispName = key === 'team' ? 'Team' : (customEntry ? customEntry.design.name : HELMET_DESIGNS[key].name);
      const menuHelmetName = document.getElementById('menu-helmet-name');
      if (menuHelmetName) menuHelmetName.textContent = dispName;
      syncHelmetStageMeta(syncVal);
      this._helmetCarousel?.syncToValue(syncVal);
      this._menuHelmetStrip?.syncToValue(syncVal);
      try { localStorage.setItem('f1_gn_helmet_v1', syncVal); } catch {}
    };
    this._setHelmetUI = setHelmet;
    this._bindPillGroup('menu-helmet', setHelmet);
    this._bindPillGroup('setup-helmet', setHelmet);

    const bindQuickStrip = (trackId, onSelect) => {
      const wrap = document.querySelector(`.swatch-strip[data-strip="${trackId}"]`);
      const track = document.getElementById(trackId);
      if (!wrap || !track) return { syncToValue: () => {}, step: () => {} };
      const prev = wrap.querySelector('.strip-arrow[data-dir="-1"]');
      const next = wrap.querySelector('.strip-arrow[data-dir="1"]');
      track.addEventListener('wheel', (e) => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && track.scrollWidth > track.clientWidth) {
          e.preventDefault();
          track.scrollLeft += e.deltaY;
        }
      }, { passive: false });
      return bindGarageCarousel({ track, prevBtns: [prev], nextBtns: [next], onSelect });
    };

    this._menuLiveryStrip = bindQuickStrip('menu-livery', setLivery);
    this._menuHelmetStrip = bindQuickStrip('menu-helmet', setHelmet);
    this._syncQuickStrips = (instant = false) => {
      const livVal = this._currentLivery === 'custom' && this._activeCustomId ? `custom:${this._activeCustomId}` : (this._currentLivery || 'silver');
      const hlmVal = this._currentHelmet === 'custom' && this._activeCustomHelmetId ? `custom:${this._activeCustomHelmetId}` : (this._currentHelmet || 'team');
      this._menuLiveryStrip?.syncToValue(livVal, instant);
      this._menuHelmetStrip?.syncToValue(hlmVal, instant);
    };

    this._liveryCarousel = bindGarageCarousel({
      track: document.getElementById('setup-livery'),
      prevBtns: [document.getElementById('btn-liv-prev'), document.getElementById('btn-liv-track-prev')],
      nextBtns: [document.getElementById('btn-liv-next'), document.getElementById('btn-liv-track-next')],
      statusEl: document.getElementById('g-liv-status'),
      onSelect: setLivery,
    });
    this._helmetCarousel = bindGarageCarousel({
      track: document.getElementById('setup-helmet'),
      prevBtns: [document.getElementById('btn-hlm-prev'), document.getElementById('btn-hlm-track-prev')],
      nextBtns: [document.getElementById('btn-hlm-next'), document.getElementById('btn-hlm-track-next')],
      statusEl: document.getElementById('g-hlm-status'),
      onSelect: setHelmet,
    });
    updateLiveryStageMeta(this._currentLivery === 'custom' && this._activeCustomId ? `custom:${this._activeCustomId}` : (this._currentLivery || 'silver'));
    this._syncQuickStrips(true);

    let savedHelmet = 'team';
    try { savedHelmet = localStorage.getItem('f1_gn_helmet_v1') || 'team'; } catch {}
    setHelmet(savedHelmet);

    const setSessionMode = (val) => {
      this.sessionMode = val;
      const isRace = val === 'race';
      const hasRivals = val !== 'timetrial';
      this._syncPillGroup('start-session', val);
      document.querySelectorAll('.race-only-group').forEach((g) => g.classList.toggle('hidden', !isRace));
      document.querySelectorAll('.rivals-only-group').forEach((g) => g.classList.toggle('hidden', !hasRivals));
      this.ai.setVisible(hasRivals);
      this.mainMenu?.onSessionChanged(val);
      this._scheduleCloudSettings();
    };
    this._setSessionUI = setSessionMode;
    this._bindPillGroup('start-session', setSessionMode);

    const setRaceLaps = (val) => {
      const laps = Math.max(1, Math.min(71, Number(val) || 5));
      this.race.totalLaps = laps;
      this._syncPillGroup('start-laps', laps);
      this._scheduleCloudSettings();
    };
    this._setRaceLapsUI = setRaceLaps;
    this._bindPillGroup('start-track', (val) => {
      if (val) this.selectTrack(val);
    });
    this._bindPillGroup('start-laps', setRaceLaps);
    this._bindPillGroup('start-grid', (val) => {
      this.race.gridSlot = Math.max(0, Math.min(9, Number(val) || 0));
      this._scheduleCloudSettings();
    });
    document.getElementById('btn-res-paddock')?.addEventListener('click', () => {
      this._returnToMultiplayerLobby(true);
    });
    document.getElementById('btn-pod-lobby')?.addEventListener('click', () => {
      this._returnToMultiplayerLobby(true);
    });
    document.getElementById('btn-pod-replay')?.addEventListener('click', () => {
      this._mpPodiumPaused = true;
      this._clearMpPodiumCountdown();
      document.getElementById('mp-podium-overlay')?.classList.add('hidden');
      this.enterReplay({ fromMpPodium: true });
    });
    document.getElementById('btn-pod-timing')?.addEventListener('click', () => {
      this._mpPodiumPaused = true;
      this._clearMpPodiumCountdown();
      document.getElementById('mp-podium-overlay')?.classList.add('hidden');
      document.getElementById('race-results')?.classList.remove('hidden');
    });
    document.getElementById('btn-res-again')?.addEventListener('click', () => {
      this._leaveMultiplayerToSinglePlayer();
      this.sessionMode = 'race';
      this.startDrive({ restart: true });
    });
    document.getElementById('btn-res-replay')?.addEventListener('click', () => {
      this.enterReplay({ fromResults: true });
    });
    document.getElementById('btn-replay')?.addEventListener('click', () => {
      if (this.started && !this.menuOpen) this.enterReplay();
    });
    document.getElementById('rp-start')?.addEventListener('click', () => this._seekReplayTo(0));
    document.getElementById('rp-play')?.addEventListener('click', () => this._toggleReplayPlay());
    document.getElementById('rp-back')?.addEventListener('click', () => this._seekReplayBy(-10));
    document.getElementById('rp-fwd')?.addEventListener('click', () => this._seekReplayBy(10));
    document.getElementById('rp-exit')?.addEventListener('click', () => this.exitReplay());
    document.getElementById('rp-drv-prev')?.addEventListener('click', (e) => {
      this._cycleReplayTarget(-1);
      e.currentTarget?.blur?.();
    });
    document.getElementById('rp-drv-next')?.addEventListener('click', (e) => {
      this._cycleReplayTarget(1);
      e.currentTarget?.blur?.();
    });
    document.getElementById('rp-drv-select')?.addEventListener('change', (e) => {
      this._setReplayTarget(Number(e.target.value));
      e.target?.blur?.();
    });
    document.getElementById('rp-drv-fl')?.addEventListener('click', (e) => {
      this._jumpToReplayFastestLap();
      e.currentTarget?.blur?.();
    });
    document.getElementById('rp-scrub')?.addEventListener('input', (ev) => {
      const dur = this._getReplayDuration();
      if (dur <= 0) return;
      this.replay.cursorSec = (Number(ev.target.value) / 10000) * dur;
      this.shadowUpdates.needsUpdate = true;
      this._applyReplayAtCursor(this.replay.cursorSec, 0.016, true);
    });
    document.querySelectorAll('#rp-speeds .rp-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sp = Number(btn.dataset.val) || 1;
        this.replay.speed = sp;
        document.querySelectorAll('#rp-speeds .rp-pill').forEach((b) => b.classList.toggle('active', b === btn));
      });
    });
    document.querySelectorAll('#rp-cams .rp-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        this._setReplayCamera(btn.dataset.val || 'tv');
      });
    });
    document.getElementById('btn-res-continue')?.addEventListener('click', () => {
      this.championship.abandon();
      document.getElementById('race-results')?.classList.add('hidden');
      this.race.isRace = false;
      this.race.phase = 'free';
      this.paused = false;
      this.hud.showToast('FREE LAPPING — KEEP PUSHING!', 1.6);
    });
    document.getElementById('btn-res-menu')?.addEventListener('click', () => {
      this.championship.abandon();
      document.getElementById('race-results')?.classList.add('hidden');
      document.getElementById('race-lights')?.classList.add('hidden');
      this._leaveMultiplayerToSinglePlayer();
      this.quali.close(true);
      this.started = false;
      this.paused = false;
      this.menuOpen = false;
      this.race.isRace = false;
      this.race.phase = 'free';
      this.audio.setPaused(true);
      this.hud.setVisible(false);
      this._setMenuPausedChrome(false);
      document.getElementById('title-overlay')?.classList.remove('hidden');
    });

    const setCompound = (val) => {
      if (this._mpActive && rainTyre(val)) return;
      this.physics.setup.compound = val;
      this.physics.resetTires(this._blanketTemp());
      this.carModel.setCompound(val);
      this._updateGarageBlueprint?.();
      this._scheduleCloudSettings();
      this._syncPillGroup('setup-compound', val);
      this._syncPillGroup('menu-compound', val);
      if (this.started) this.hud.showToast(`FRESH ${val.toUpperCase()} TIRES FITTED (100%)`, 1.7);
    };
    this._bindPillGroup('setup-compound', setCompound);
    this._bindPillGroup('menu-compound', setCompound);
    document.getElementById('btn-fresh-tires')?.addEventListener('click', () => {
      this.physics.resetTires(this._blanketTemp());
      this.hud.showToast(`FRESH ${(this.physics.setup.compound || 'soft').toUpperCase()} SET FITTED (100%)`, 1.6);
    });
    const setTireWearRate = (val, announce = false) => {
      const rate = [0, 1, 2].includes(Number(val)) ? Number(val) : 1;
      this.physics.setup.tireWearRate = rate;
      this._syncPillGroup('setup-wear', rate);
      try { localStorage.setItem('interlagos_tire_wear_v1', String(rate)); } catch {}
      this._scheduleCloudSettings();
      if (announce) {
        const label = rate === 0 ? 'OFF' : rate === 2 ? '2× FAST' : '1× REAL';
        this.hud.showToast(`TIRE WEAR: ${label}`, 1.5);
      }
    };
    this._setTireWearUI = setTireWearRate;
    this._bindPillGroup('setup-wear', (val) => setTireWearRate(val, true));
    const setDamageLevel = (val, announce = true) => {
      this.damage.choose(val);
      for (const id of DAMAGE_ROWS) this._syncPillGroup(id, this.damage.choice);
      this._scheduleCloudSettings();
      if (announce && this.started) this.hud.showToast(`CAR DAMAGE: ${DAMAGE_LEVELS[this.damage.choice].name.toUpperCase()}`, 1.5);
    };
    this._setDamageUI = setDamageLevel;
    for (const id of DAMAGE_ROWS) this._bindPillGroup(id, (val) => setDamageLevel(val));
    setDamageLevel(this.damage.choice, false);
    const setPenalties = (val, announce = true) => {
      this.penaltyChoice = Object.hasOwn(PENALTY_LEVELS, val) ? val : DEFAULT_PENALTIES;
      try { localStorage.setItem('f1_penalties_v1', this.penaltyChoice); } catch { /* storage unavailable */ }
      this._syncPillGroup('setup-penalties', this.penaltyChoice);
      if (!this._mpActive) this.stewards.setLevel(this._penaltyLevel());
      this._scheduleCloudSettings();
      if (announce && this.started) {
        this.hud.showToast(
          this._mpActive
            ? `SOLO PENALTIES: ${this.penaltyChoice.toUpperCase()} (ONLINE USES ROOM)`
            : `PENALTIES: ${this.penaltyChoice.toUpperCase()}`,
          1.8
        );
      }
    };
    this._setPenaltiesUI = setPenalties;
    this._bindPillGroup('setup-penalties', (val) => setPenalties(val));
    let savedPenalties = DEFAULT_PENALTIES;
    try { savedPenalties = localStorage.getItem('f1_penalties_v1') || DEFAULT_PENALTIES; } catch { /* storage unavailable */ }
    setPenalties(savedPenalties, false);
    let savedWear = 1;
    try {
      const sw = localStorage.getItem('interlagos_tire_wear_v1');
      if (sw !== null && [0, 1, 2].includes(Number(sw))) savedWear = Number(sw);
    } catch {}
    setTireWearRate(savedWear, false);

    this._bindPillGroup('setup-tc', (val) => {
      this.physics.setup.tcLevel = Number(val);
      this._saveSetupToStorage();
    });
    this._bindPillGroup('setup-abs', (val) => {
      this.physics.setup.absLevel = Number(val);
      this._saveSetupToStorage();
    });
    const setAiDifficulty = (val, announce = false, save = true) => {
      const key = AI_DIFFICULTY[val] ? val : 'club';
      this.ai.setDifficulty(key);
      this._syncPillGroup('start-ai', key);
      if (save) {
        try { localStorage.setItem('interlagos_ai_level_v1', key); } catch {}
        this._scheduleCloudSettings();
      }
      const cfg = AI_DIFFICULTY[key];
      const est = this.ai.estimateLapTimeSec(key);
      const m = Math.floor(est / 60);
      const s = (est - m * 60).toFixed(1).padStart(4, '0');
      const startDesc = document.getElementById('start-ai-desc');
      if (startDesc) startDesc.textContent = `${cfg.desc} • ~${m}:${s}`;
      if (announce) {
        this.hud.showToast(`OTHER DRIVERS: ${cfg.name.toUpperCase()} (~${m}:${s})`, 1.8);
      }
    };
    this._setAiDifficultyUI = setAiDifficulty;
    this._bindPillGroup('start-ai', (val) => setAiDifficulty(val, false));
    let savedAi = 'club';
    try {
      const stored = localStorage.getItem('interlagos_ai_level_v1');
      if (stored && AI_DIFFICULTY[stored]) savedAi = stored;
    } catch {}
    setAiDifficulty(savedAi, false);
    this._bindPillGroup('setup-line', (val) => {
      this._applyRacingLineMode(val, true);
    });
    this._applyRacingLineMode(this.racingLineMode, false);

    this._bindPillGroup('setup-ghost', (val) => {
      this._setGhostEnabled(val === 'on', true);
    });
    let savedGhost = true;
    try {
      const sg = localStorage.getItem('interlagos_ghost_enabled_v1');
      if (sg === '0' || sg === 'off') savedGhost = false;
    } catch {}
    this._setGhostEnabled(savedGhost, false);

    this._bindPillGroup('setup-radar', (val) => {
      this._setRadarMode(val, true);
    });
    let savedRadar = 'auto';
    try {
      const sr = localStorage.getItem('interlagos_radar_mode_v1');
      if (sr === 'off' || sr === 'auto' || sr === 'on') savedRadar = sr;
    } catch {}
    this._setRadarMode(savedRadar, false);

    this._bindPillGroup('setup-gearbox', (val) => {
      this.physics.setup.gearbox = val;
      this._saveSetupToStorage();
      this.hud.showToast(val === 'manual' ? 'GEARBOX: MANUAL (SPACE)' : 'GEARBOX: AUTO + SPACE', 1.6);
    });
    this._bindPillGroup('setup-sound', (val) => this._setEngineSound(val));
    this._setEngineSound(this.audio.profile, false);
    this._bindPillGroup('setup-radio', (val) => {
      const next = this.radio.setMode(val);
      this._syncPillGroup('setup-radio', next);
      this._scheduleCloudSettings();
    });
    this._syncPillGroup('setup-radio', this.radio.mode);
    this._bindPillGroup('setup-radio-chatter', (val) => {
      const next = this.radio.setChatter(val);
      this._syncPillGroup('setup-radio-chatter', next);
      this._scheduleCloudSettings();
    });
    this._syncPillGroup('setup-radio-chatter', this.radio.chatter);
    document.getElementById('btn-test-radio')?.addEventListener('click', async () => {
      const btn = document.getElementById('btn-test-radio');
      const statusEl = document.getElementById('radio-status');
      this.audio.init();
      this.radio.setMuted(Boolean(this.audio?.muted));
      if (btn) btn.disabled = true;
      try {
        await this.radio.test((msg) => { if (statusEl) statusEl.textContent = msg; });
        this._syncPillGroup('setup-radio', this.radio.mode);
      } finally {
        if (btn) btn.disabled = false;
      }
    });
    document.getElementById('btn-engine-sound').addEventListener('click', () => this._cycleEngineSound());

    // Live setup sliders (auto-persisted to localStorage)
    const bindSlider = (id, labelId, key) => {
      const sl = document.getElementById(id);
      const lb = document.getElementById(labelId);
      sl.addEventListener('input', () => {
        const v = Number(sl.value);
        this.physics.setup[key] = v;
        lb.textContent = `${v}%`;
        this._saveSetupToStorage();
      });
    };
    bindSlider('sl-frontwing', 'val-frontwing', 'frontWingPct');
    bindSlider('sl-brakebias', 'val-brakebias', 'brakeBiasPct');
    bindSlider('sl-arb', 'val-arb', 'arbFrontPct');
    bindSlider('sl-diff', 'val-diff', 'diffLockPct');
    bindSlider('sl-steersens', 'val-steersens', 'steerSensPct');

    const setPreset = (val) => {
      const pre = SETUP_PRESETS[val];
      if (!pre) return;
      Object.assign(this.physics.setup, {
        frontWingPct: pre.frontWingPct,
        brakeBiasPct: pre.brakeBiasPct,
        arbFrontPct: pre.arbFrontPct,
        diffLockPct: pre.diffLockPct,
      });
      this._syncSetupSlidersFromPhysics();
      this._saveSetupToStorage();
      this._updateGarageBlueprint?.();
      if (this.started) this.hud.showToast(`SETUP PRESET: ${pre.label.toUpperCase()}`, 1.5);
    };
    for (const id of PRESET_ROWS) this._bindPillGroup(id, setPreset);
    document.getElementById('btn-clear-pb')?.addEventListener('click', () => {
      this._clearPersonalBest();
    });
    this._loadSetupFromStorage();
    this._syncPresetUI();
    this._syncPillGroup('menu-compound', this.physics.setup.compound || 'soft');
    this._loadPersonalBest(this.physics.setup.handling);

    // Pit compound selector inside #pit-overlay
    document.querySelectorAll('#pit-comp-row .pit-cbtn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this._setPitNextCompound(btn.dataset.val);
        btn.blur();
      });
    });

    // Live per-channel Audio Mixer sliders (Master, Engine, Tires, Kerbs, Rivals, Wind)
    const audioChannels = ['master', 'engine', 'tires', 'kerbs', 'rivals', 'wind'];
    const syncAudioSliders = () => {
      const vols = this.audio.getVolumes();
      for (const ch of audioChannels) {
        const sl = document.getElementById(`sl-vol-${ch}`);
        const lb = document.getElementById(`val-vol-${ch}`);
        const pct = Math.round((vols[ch] ?? 1) * 100);
        if (sl) sl.value = String(pct);
        if (lb) lb.textContent = `${pct}%`;
      }
    };
    for (const ch of audioChannels) {
      const sl = document.getElementById(`sl-vol-${ch}`);
      const lb = document.getElementById(`val-vol-${ch}`);
      if (!sl) continue;
      sl.addEventListener('input', () => {
        const pct = Number(sl.value);
        this.audio.setVolume(ch, pct / 100);
        if (lb) lb.textContent = `${pct}%`;
        this._scheduleCloudSettings();
      });
    }
    const ambience = document.getElementById('track-audio-level');
    const setAmbience = (level, save = true) => {
      const value = this.audio.setTrackAudioLevel(level);
      ambience.value = String(value);
      document.getElementById('track-audio-value').textContent = `${Math.round(value * 100)}%`;
      if (save) try { localStorage.setItem('gn_track_audio_v1', String(value)); } catch { /* device-only */ }
    };
    let level = 0.7;
    try { level = Number(localStorage.getItem('gn_track_audio_v1') ?? 0.7); } catch { /* optional */ }
    setAmbience(level,false);
    this.resetAmbience = () => setAmbience(0.7);
    ambience.addEventListener('input', () => setAmbience(ambience.valueAsNumber));
    const resetMixBtn = document.getElementById('btn-reset-mix');
    if (resetMixBtn) {
      resetMixBtn.addEventListener('click', () => {
        this.audio.resetVolumes();
        this.resetAmbience();
        syncAudioSliders();
        this._scheduleCloudSettings();
        this.hud.showToast('AUDIO MIX RESET TO DEFAULT', 1.4);
      });
    }
    this._syncAudioSlidersUI = syncAudioSliders;

    // Asks once more before it resets: the second press within a few seconds does it
    const resetAll = document.getElementById('btn-reset-all');
    const resetLabel = resetAll?.textContent;
    let sureTimer = 0;
    const calm = () => {
      clearTimeout(sureTimer);
      resetAll.classList.remove('is-asking');
      resetAll.textContent = resetLabel;
    };
    resetAll?.addEventListener('click', () => {
      if (this._mpActive) {
        this.hud.showToast('SETTINGS CAN BE RESET AFTER THE ONLINE RACE', 2.2);
      } else if (resetAll.classList.contains('is-asking')) {
        calm();
        this._resetAllSettings();
        resetAll.textContent = '✓ SETTINGS RESET';
        sureTimer = setTimeout(calm, 2500);
      } else {
        resetAll.classList.add('is-asking');
        resetAll.textContent = 'PRESS AGAIN TO RESET';
        sureTimer = setTimeout(calm, 4000);
      }
    });
    syncAudioSliders();
    this._initGarageHub();
    this._initAccountAndCloudSync();

    // Circuit map teleports (both interactive SVG circuit pins & quick corner chip buttons!)
    const teleportToS = (s, label) => {
      if (this.pit.phase !== 'none' || this.race.inPitLane) this._resetPitState();
      this.physics.resetAtS(s, s === 4260 ? 0 : 190, 0);
      if (!this.race.isRace) this.physics.damage.repair();
      this.vfx.resetMarks();
      this.camSmoothYaw = this.physics.yaw;
      this.camSmoothPitch = this.physics.roadPitch || 0;
      this._syncTimingAfterJump(this.physics.trackS);
      this.race.prevRaceS = this.physics.trackS;
      if (this.started) this._setSetupDrawerOpen(false);
      this.hud.showToast(`TELEPORTED: ${label.toUpperCase()}`, 1.6);
    };
    document.querySelectorAll('#tp-grid .tp-btn').forEach((btn) => {
      btn.addEventListener('click', () => teleportToS(Number(btn.dataset.s), btn.textContent || 'CORNER'));
    });
    document.querySelectorAll('.g-map-pins .g-pin').forEach((pin) => {
      pin.addEventListener('click', () => teleportToS(Number(pin.dataset.s), pin.dataset.label || 'CORNER'));
    });

    document.getElementById('btn-resume')?.addEventListener('click', () => this.resumeFromMenu());
    document.getElementById('btn-menu-replay')?.addEventListener('click', () => {
      if (this.started) this.enterReplay({ fromPause: true });
    });
    document.getElementById('btn-menu-setup')?.addEventListener('click', () => this._toggleSetupDrawer());
    document.getElementById('btn-multiplayer')?.addEventListener('click', () => {
      document.getElementById('title-overlay')?.classList.add('hidden');
      this.mpOverlay?.open();
    });
    document.getElementById('btn-drive').addEventListener('click', () => {
      this._leaveMultiplayerToSinglePlayer();
      this.startDrive();
    });
    document.getElementById('btn-pause-restart')?.addEventListener('click', () => {
      if (this.championship.active && !this.championship.run.scored) {
        const track = this.trackId;
        this.startStandingRace(this.race.totalLaps);
        this.championship.run = { track, laps: this.race.lapRecords, scored: false };
        return;
      }
      this._leaveMultiplayerToSinglePlayer();
      this.startDrive({ restart: true });
    });
    document.getElementById('btn-pause-setup')?.addEventListener('click', () => this._toggleSetupDrawer());
    document.getElementById('btn-pause-mp')?.addEventListener('click', () => {
      document.getElementById('title-overlay')?.classList.add('hidden');
      this.mpOverlay?.open();
    });
    document.getElementById('btn-pause-exit')?.addEventListener('click', () => this.exitToMainMenu());
    document.getElementById('btn-cam').addEventListener('click', () => this.cycleCamera());
    document.getElementById('btn-tower')?.addEventListener('click', () => {
      const shown = this.hud.toggleStandingsTower();
      this.hud.showToast(shown ? 'STANDINGS TOWER: ON' : 'STANDINGS TOWER: OFF', 1.2);
    });
    document.getElementById('hud-pos-wrap')?.addEventListener('click', () => {
      this.hud.toggleStandingsTower();
    });
    document.getElementById('btn-box')?.addEventListener('click', (e) => {
      this._togglePitRequest();
      e.currentTarget?.blur?.();
    });
    document.getElementById('btn-line')?.addEventListener('click', () => {
      const order = ['off', 'corners', 'full'];
      const next = order[(order.indexOf(this.racingLineMode) + 1) % order.length];
      this._applyRacingLineMode(next, true);
    });
    document.getElementById('btn-tires')?.addEventListener('click', () => this._cycleTireView());
    document.getElementById('btn-hud-mode')?.addEventListener('click', () => {
      const minimal = this.hud.toggleMinimalMode();
      this.hud.showToast(minimal ? 'HUD: MINIMAL BROADCAST' : 'HUD: F1 2026 FULL', 1.2);
    });
    document.getElementById('btn-fps-toggle')?.addEventListener('click', () => {
      const shown = this.hud.togglePerfPanel();
      this.hud.showToast(shown ? 'PERF PROFILER: ON' : 'PERF PROFILER: OFF', 1.2);
    });
    document.getElementById('btn-setup').addEventListener('click', () => {
      this._setQuickToolsOpen?.(false);
      this._toggleSetupDrawer();
    });
    const toolsBtn = document.getElementById('btn-hud-tools');
    const toolsMenu = document.getElementById('quick-tools-menu');
    const setQuickToolsOpen = (open) => {
      if (!toolsMenu || !toolsBtn) return;
      const isOpen = Boolean(open);
      toolsMenu.classList.toggle('hidden', !isOpen);
      toolsBtn.classList.toggle('active', isOpen);
      toolsBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    };
    this._setQuickToolsOpen = setQuickToolsOpen;
    toolsBtn?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      setQuickToolsOpen(toolsMenu?.classList.contains('hidden'));
    });
    document.getElementById('btn-replay')?.addEventListener('click', () => setQuickToolsOpen(false));
    document.addEventListener('click', (ev) => {
      if (!toolsMenu || toolsMenu.classList.contains('hidden')) return;
      if (!toolsMenu.contains(ev.target) && ev.target !== toolsBtn && !toolsBtn?.contains(ev.target)) {
        setQuickToolsOpen(false);
      }
    });
    document.getElementById('btn-close-setup').addEventListener('click', () => {
      this._setSetupDrawerOpen(false);
    });
    document.getElementById('btn-sound').addEventListener('click', () => this._toggleAudio());
  }

  _setMenuPausedChrome(isPauseMenu) {
    const resumeBtn = document.getElementById('btn-resume');
    const replayBtn = document.getElementById('btn-menu-replay');
    const driveBtn = document.getElementById('btn-drive');
    const eyebrow = document.getElementById('title-eyebrow');
    if (resumeBtn) resumeBtn.classList.toggle('hidden', !isPauseMenu);
    if (replayBtn) {
      replayBtn.classList.toggle('hidden', !isPauseMenu);
      const hasRec = (this.replay?.count || 0) >= 12;
      replayBtn.disabled = !hasRec;
      replayBtn.style.opacity = hasRec ? '' : '0.45';
      const durTxt = hasRec ? ` (${this._formatReplayClock(this._getReplayDuration())})` : '';
      replayBtn.textContent = `REPLAY${durTxt}`;
    }
    if (driveBtn) driveBtn.className = 'btn-primary';
    if (eyebrow) {
      const loc = this.track?.location || 'SÃO PAULO, BRAZIL';
      const fullName = (this.track?.name || 'AUTÓDROMO JOSÉ CARLOS PACE').toUpperCase();
      eyebrow.textContent = `${fullName} • ${loc}`;
    }
    // Dedicated views: main menu (home / session setup) vs in-session pause menu
    this.mainMenu?.setPaused(isPauseMenu);
  }

  /** Pause the active simulation & open the main menu overlay (bound to Esc) */
  openPauseMenu() {
    if (!this.started) return;
    this.paused = true;
    this._pausedBySetup = false;
    this.menuOpen = true;
    this.quali.redraw();
    this.keys.clear();
    this.audio.setPaused(true);
    document.getElementById('race-results')?.classList.add('hidden');
    this._setMenuPausedChrome(true);
    document.getElementById('title-overlay')?.classList.remove('hidden');
    // Preserve setup drawer if it was already open; keep side-by-side layout synced!
    const drawerOpen = !document.getElementById('setup-drawer')?.classList.contains('hidden');
    this._setSetupDrawerOpen(drawerOpen);
  }

  /** Time an AI car of the given level needs to cover `ds` metres of the real track from `s0`. */
  _refSectionTime(s0, ds, level = 'pro') {
    const tbl = this.ai?.speedTables?.[level];
    if (!tbl || !tbl.length) return 0;
    const total = this.track.totalLength;
    const n = tbl.length;
    const step = total / n;
    let t = 0;
    for (let d = 0; d < ds; d += step) {
      const i = Math.floor((((s0 + d) % total) / total) * n) % n;
      t += Math.min(step, ds - d) / Math.max(10, tbl[i]);
    }
    return t;
  }

  /** How much slower than a Pro AI lap this driver's own best lap is (1.0 = Pro pace). Unknown pace assumes 1.10. */
  _playerPaceFactor() {
    const best = Math.min(this.timing?.bestLap ?? Infinity, this.timing?.sessionBestLap ?? Infinity);
    const proLap = this.ai?.estimateLapTimeSec?.('pro') || 0;
    if (!Number.isFinite(best) || proLap <= 0) return 1.10;
    return Math.max(1.0, Math.min(1.4, best / proLap));
  }

  /** Apply a track-limits call: race = 3 warnings then +5 s each; any other session = current lap deleted. */
  _issueTrackLimits(corner, isCornerCut, gainedSec = 0) {
    const r = this.race;
    const cName = corner?.short || (corner?.dir && corner.dir !== 'S' ? corner.id : '');
    const cTag = cName ? ` ${cName}` : '';
    const gainTag = gainedSec > 0 ? ` (+${gainedSec.toFixed(2)}s)` : '';
    const what = isCornerCut ? 'CORNER CUT' : 'TRACK LIMITS';
    if (r.isRace && r.phase === 'racing') {
      r.trackLimitWarnings = (r.trackLimitWarnings || 0) + 1;
      r.curLapWarnings = (r.curLapWarnings || 0) + 1;
      // Whatever the call costs in the race, a lap with one is no fastest lap (also with penalties off)
      const gone = this._deleteLapTime() ? ' · LAP TIME DELETED' : '';
      if (r.trackLimitWarnings <= 2) {
        r.events.push({ lap: r.displayLap, kind: 'warn', text: `⚠ ${what} ${r.trackLimitWarnings}/3${cTag}${gainTag}` });
        this.hud.showToast(`⚠ ${what} WARNING (${r.trackLimitWarnings}/3)${gainTag}${gone}`, 2.6);
      } else if (r.trackLimitWarnings === 3) {
        r.events.push({ lap: r.displayLap, kind: 'warn', text: `⬛⬜ B&W FLAG (3/3)${cTag}${gainTag}` });
        this.hud.showToast(`⬛⬜ BLACK & WHITE FLAG — FINAL ${what} WARNING (3/3)${gainTag}${gone}`, 2.8);
      } else if (this._penaltyLevel() === 'off') {
        r.events.push({ lap: r.displayLap, kind: 'warn', text: `⚠ ${what}${cTag}${gainTag}` });
        this.hud.showToast(`⚠ ${what}${cTag}${gainTag}${gone}`, 2.4);
      } else {
        this._givePenalty(5, 'limits', null, `${what}${cTag}${gainTag}`);
      }
    } else if (!r.isRace && this._deleteLapTime()) {
      // Track Day and Time Trial: the lap no longer counts as a personal best
      this.hud.showToast(`⚠ ${what}${cTag}${gainTag} — LAP TIME DELETED`, 2.4);
    }
  }

  /**
   * This lap is no best lap any more: not a personal best, not on the fastest-laps board, no best sectors. A call in
   * the last 250 m before the line also takes the next lap, which starts with the speed that was gained.
   * Returns whether the lap still counted until now.
   */
  _deleteLapTime() {
    const t = this.timing;
    if (this.track.totalLength - this.physics.trackS < 250) t.nextLapInvalid = true;
    const counted = t.lapValid;
    t.lapValid = false;
    return counted;
  }

  /** 'off', 'low' or 'high': the player's own choice, or online the room's (a server that does not know it yet: low). */
  _penaltyLevel() {
    const room = this._mpActive ? this.mp?.room : null;
    if (!room) return this.penaltyChoice || DEFAULT_PENALTIES;
    return Object.hasOwn(PENALTY_LEVELS, room.config?.penalties) ? room.config.penalties : DEFAULT_PENALTIES;
  }

  /** A finished sector (0 or 1; the third is shown with the lap), against our best time for it so far. */
  _showSectorTime(i, sec) {
    const valid = this.timing.lapValid;
    const best = this.timing.bestSectors[i];
    const isBest = valid && sec < best;
    this.hud.showSplit({
      label: `SECTOR ${i + 1}${!valid ? ' · INVALID' : ''}`,
      time: sec.toFixed(3),
      delta: !Number.isFinite(best) ? '' : `${sec < best ? '−' : '+'}${Math.abs(sec - best).toFixed(3)}`,
      tone: !valid ? 'invalid' : !Number.isFinite(best) ? '' : isBest ? 'best' : 'slower',
    }, 4);
    if (this.simTime > 15) this.radio?.onSector(i, sec, isBest);
  }

  /** Seconds added to our race time. Online, everybody is told. `car`: the one we hit, for a collision. */
  _givePenalty(sec, reason, car = null, what = `COLLISION WITH ${car?.code || 'ANOTHER CAR'}`) {
    const r = this.race;
    r.penaltySec = (r.penaltySec || 0) + sec;
    r.curLapPenalty = (r.curLapPenalty || 0) + sec;
    r.events.push({ lap: r.displayLap, kind: 'penalty', text: `🟥 +${sec}.0s ${what}` });
    this.hud.showToast(`🟥 +${sec}s PENALTY — ${what} (TOTAL +${r.penaltySec}s)`, 3.4);
    this.radio?.onPenalty(sec, reason);
    if (reason === 'collision') { // going wide after it was not somebody else's doing
      r.recentContactGrace = 0;
      if (r.excursion) r.excursion.contact = false;
    }
    if (this._mpActive && this.mp?.status === 'connected') this.mp.sendPenalty(sec, reason, car?.gridSlot);
  }

  /** The first lighter crash of a race that was our doing: a warning. The next one costs time. */
  _warnCollision(car) {
    const r = this.race;
    const who = car?.code || 'ANOTHER CAR';
    r.collisionWarnings = (r.collisionWarnings || 0) + 1;
    r.events.push({ lap: r.displayLap, kind: 'warn', text: `⚠ WARNING: COLLISION WITH ${who}` });
    this.hud.showToast(`⚠ WARNING — COLLISION WITH ${who} · THE NEXT ONE IS A TIME PENALTY`, 3.4);
    this.radio?.onWarning(who);
    r.recentContactGrace = 0; // going wide after it was not somebody else's doing
    if (r.excursion) r.excursion.contact = false;
  }

  /** Another driver online got a penalty. */
  _onRivalPenalty(evt) {
    const car = this._mpSlotToCar.get(evt.slotId);
    if (car) car.penaltySec = evt.totalSec;
    const hitMe = evt.withSlotId != null && evt.withSlotId === this.mp.myPlayer?.slotId;
    const hit = hitMe ? 'YOU' : this._mpSlotToCar.get(evt.withSlotId)?.code || 'ANOTHER CAR';
    const why = evt.reason === 'collision' ? `COLLISION WITH ${hit}` : 'TRACK LIMITS';
    this.race.events.push({ lap: this.race.displayLap, kind: 'warn', text: `${evt.code} +${evt.sec}s ${why}` });
    this.hud.showToast(`🟥 ${evt.code} +${evt.sec}s PENALTY — ${why}`, 3);
  }

  /** Is that car off the road, or turned well away from the way it should go? */
  _isOut(car) {
    const q = this.track.sampleSmoothAtS(car.s || 0);
    const yaw = car.yaw ?? Math.atan2(q.fx, q.fz);
    const lat = (car.worldX - q.x) * q.rx + (car.worldZ - q.z) * q.rz;
    return Math.abs(lat) > q.hw + 1.2 || Math.sin(yaw) * q.fx + Math.cos(yaw) * q.fz < 0.7;
  }

  /** A contact between our car and `car`, for the stewards. `n` points from that car to ours. */
  _judgeContact(car, vel, n, closing, lost, kindA, kindB, mine = this.physics) {
    const r = this.race;
    if (!r?.isRace || r.phase !== 'racing' || !car) return;
    this.stewards.contact(
      r.raceClock, car, { vx: mine.vx, vz: mine.vz, yaw: this.physics.yaw }, { ...vel, yaw: car.yaw ?? this.physics.yaw },
      n, this.track.sampleSmoothAtS(this.physics.trackS), closing, lost, kindA, kindB
    );
  }

  /** Leave the current session from the pause menu and return to the main menu (circuit carousel + session cards). */
  exitToMainMenu() {
    if (!this.started) return;
    this.championship.abandon();
    this._leaveMultiplayerToSinglePlayer();
    this.quali.close(true);
    this.started = false;
    this.paused = false;
    this._pausedBySetup = false;
    this.menuOpen = false;
    this.race.isRace = false;
    this.race.phase = 'free';
    this.keys.clear();
    this.audio.setPaused(true);
    this.hud.setVisible(false);
    this._setSetupDrawerOpen(false);
    document.getElementById('race-results')?.classList.add('hidden');
    document.getElementById('race-lights')?.classList.add('hidden');
    // Park the car back on the grid so the title camera orbits it cleanly
    this.physics.resetAtS(this.track.defaultTeleportS ?? 0);
    this.damage.repairAll();
    this.carModel.syncFromPhysics(this.physics, this.simTime);
    this._setMenuPausedChrome(false);
    document.getElementById('title-overlay')?.classList.remove('hidden');
  }

  /** Resume the exact paused race/lap from the menu overlay (bound to Esc / Resume button) */
  resumeFromMenu() {
    if (!this.started || !this.menuOpen) return;
    this.menuOpen = false;
    this.quali.redraw();
    this.paused = false;
    this._pausedBySetup = false;
    this.lastFrameMs = performance.now();
    this.accumulator = 0;
    this._setSetupDrawerOpen(false);
    document.getElementById('title-overlay')?.classList.add('hidden');
    this._setMenuPausedChrome(false);
    this.audio.setPaused(false);
    this.hud.showToast('RESUMED', 1.1);
  }

  /** Every circuit has its own weather, which the player can change (see circuitWeather.js). */
  _blanketTemp() {
    const key = this.physics.setup.compound;
    return rainTyre(key) ? COMPOUNDS[key].optTemp : 92;
  }

  _syncRainControls() {
    for (const btn of document.querySelectorAll('#pit-comp-row [data-val], #menu-compound [data-val], #setup-compound [data-val], #start-weather [data-val]')) {
      if (rainTyre(btn.dataset.val) || rainAmount(btn.dataset.val)) btn.classList.toggle('hidden', !!this._mpActive);
    }
  }

  _useWeather(val) {
    if (this._mpActive && rainAmount(val)) return;
    const previous = this._rainAmount;
    this._currentWeather = val;
    this._rainAmount = rainAmount(val);
    this.race.wet = this._rainAmount > 0;
    if (val !== this.sky.currentPreset) this.sky.applyWeather(val);
    // The track can change without the weather changing. Bind all consumers
    // even when we can reuse the sky panorama.
    setRoadRain(this.world, this._rainAmount);
    this.physics.setWeather(val);
    this.ai.setWeather(val);
    this._refreshRivalPace();
    this._syncPillGroup('start-weather', val);
    this._syncRainControls();
    if (this._rainAmount && !this.rainEffects) {
      this.rainEffects = new RainEffects(this.scene);
      this.visorRain = new VisorRain();
    }
    // A change of conditions suggests a suitable set; manual choices after
    // that point survive the start, including deliberately running slicks.
    if (previous !== this._rainAmount) {
      const current = this.physics.setup.compound;
      if (this._rainAmount && !rainTyre(current)) this._dryCompound = current;
      const next = recommendedTyre(val) || (previous && rainTyre(current) ? this._dryCompound || 'soft' : null);
      if (next) {
        this.physics.setup.compound = next;
        this.physics.resetTires(this._blanketTemp());
        this.carModel.setCompound(next);
        this._syncPillGroup('setup-compound', next);
        this._syncPillGroup('menu-compound', next);
        this._updateGarageBlueprint?.();
      }
      if (!this._rainAmount) this._updateRain(0);
    }
    if (this._garageOpen && !this.garagePreview?.isActive()) this._garageFreezeDirty = true;
  }

  _updateRain(dt) {
    if (!this.rainEffects) return;
    this.rainEffects.update(this, dt, this._rainAmount);
    const replay = this.replay?.active;
    const car = replay ? this.replay.proxyPhys : this.physics;
    const exposed = 1 - shelter(car.trackS, this.trackId);
    const moving = replay ? this.replay.playing : !this.paused;
    this.surfaceRain.update(moving ? dt : 0, this._rainAmount * exposed,
      car.speed || 0, car.vLat || 0, this.graphics.detail, this._reducedMotion?.matches);
    this.visorRain.update(this, dt, this._rainAmount * exposed);
  }

  startDrive(opts = {}) {
    this.championship.abandon();
    this.lapLab.reset();
    slimTextures(this.scene); // a newly chosen livery
    const instant = Boolean(opts && opts.instant);
    this.audio.init();
    this.audio.setPaused(false);
    this.started = true;
    this.paused = false;
    this._pausedBySetup = false;
    this.menuOpen = false;
    this.customCamera = null;
    this._setMenuPausedChrome(false);
    this._setSetupDrawerOpen(false);
    document.getElementById('title-overlay').classList.add('hidden');
    document.getElementById('race-results')?.classList.add('hidden');
    this.hud.setVisible(true);

    if (!instant && this.sessionMode === 'race') {
      if (!this.quali.chosen) {
        this.startStandingRace(this.race.totalLaps);
      } else if (opts.restart && this.quali.grid && !this.quali.active) {
        this.startRaceFromGrid(); // racing again does not mean qualifying again
      } else {
        this.quali.startAlone();
      }
      return;
    }
    this.quali.close(true);

    // Track Day / Time Trial / instant debug preset start
    this.race.isRace = false;
    this.race.phase = 'free';
    this.race.excursion = null;
    this.race.trackLimitWarnings = 0;
    this.race.penaltySec = 0;
    if (this.pit.phase !== 'none' || this.race.inPitLane) {
      this._resetPitState();
    }
    const t = this.timing;
    t.sessionLapsCompleted = 0;
    t.sessionBestLap = Infinity;
    if (!instant) {
      const startS = this.track.defaultTeleportS ?? 0;
      this.physics.resetAtS(startS, 0, 0);
      this.physics.resetTires(this._blanketTemp());
      this.physics.gear = 1;
      this.vfx.resetMarks();
      this.vfx.clearDebris();
      t.lap = 1;
      t.lapTime = 0;
      t.lapValid = true;
      t.nextLapInvalid = false;
      t.currentSector = 0;
      t.sectorsHit = 0;
      t.sectorStartTime = 0;
      t.lastSectors = [0, 0, 0];
      t.curSplitsByS.fill(0);
      t.liveDelta = NaN;
      t.lastTrackS = startS;
      t.recentLaps = [];
      t.historyVersion = (t.historyVersion || 0) + 1;
      this.carModel.syncFromPhysics(this.physics, this.simTime);
      this.hud.hideSplit();
    }
    this.ghost.resetSession();
    this.damage.repairAll();
    this._clearReplayBuffer();
    document.getElementById('race-lights')?.classList.add('hidden');
    if (!instant) {
      if (this.sessionMode === 'timetrial') {
        this.ai.setVisible(false);
      } else {
        this.ai.setupRollingPack();
        this.ai.setVisible(true);
      }
    }
    this.camSmoothYaw = this.physics.yaw;
    this.camSmoothPitch = this.physics.roadPitch || 0;
    for (const lm of this.startLightMats) {
      lm.emissiveIntensity = 0.0;
    }
    this.hud.showToast(
      this.sessionMode === 'timetrial'
        ? 'TIME TRIAL — BEAT YOUR GHOST!'
        : `LIGHTS OUT AT ${this.track.shortName}! — PUSH TO TURN 1`,
      2.2
    );
  }

  /** The race of a race weekend, from the grid that qualifying set. */
  startRaceFromGrid() {
    this.startStandingRace(this.race.totalLaps, this.quali.gridPlan());
  }

  /** Line up all 10 F1 cars on the staggered Interlagos grid & run the official FIA 5-red-lights countdown! */
  startStandingRace(totalLaps = this.race.totalLaps, plan = null) {
    this.championship.abandon();
    this.lapLab.reset();
    this.quali.close(!plan);
    this.audio.init();
    this.audio.setPaused(false);
    this.started = true;
    this.paused = false;
    this._pausedBySetup = false;
    this.menuOpen = false;
    this.customCamera = null;
    this._setMenuPausedChrome(false);
    this._setSetupDrawerOpen(false);
    document.getElementById('title-overlay')?.classList.add('hidden');
    document.getElementById('race-results')?.classList.add('hidden');
    this.hud.setVisible(true);
    this.hud.hideSplit();

    const total = this.track.totalLength;
    const slot = plan ? plan.slot : Math.max(0, Math.min(9, Math.round(this.race.gridSlot)));
    this.race.startSlot = slot;
    const laps = Math.max(1, Math.min(71, Math.round(totalLaps)));
    const backDist = 14 + slot * 8.0; // exact painted staggered white grid box coordinate!
    const gs = ((total - backDist) % total + total) % total;
    const gridLat = slot % 2 === 0 ? -2.2 : 2.2;

    this.physics.resetAtS(gs, 0, gridLat);
    this.physics.resetTires(this._blanketTemp());
    this.physics.gear = 1;
    this.vfx.resetMarks();
    this.vfx.clearDebris();
    this.camSmoothYaw = this.physics.yaw;
    this.camSmoothPitch = this.physics.roadPitch || 0;

    // Reset session lap timing cleanly for Lap 1
    const t = this.timing;
    t.lap = 1;
    t.lapTime = 0;
    t.currentSector = 0;
    t.sectorsHit = 0;
    t.sectorStartTime = 0;
    t.lastSectors = [0, 0, 0];
    t.curSplitsByS.fill(0);
    t.liveDelta = NaN;
    t.lastTrackS = gs;
    t.recentLaps = [];
    t.sessionLapsCompleted = 0;
    t.sessionBestLap = Infinity;
    this.ghost.resetSession();
    t.historyVersion = (t.historyVersion || 0) + 1;

    // Place all 9 AI rivals into the remaining 9 staggered grid boxes
    this.ai.setupStandingGrid(slot, laps, plan?.cars);
    this.damage.repairAll();

    this.race.isRace = true;
    this.race.phase = 'lights';
    this.race.totalLaps = laps;
    this.race.lightsLit = 0;
    this.race.lightsTimer = 0.55; // first red light clicks on ~0.45s after entering grid!
    this.race.holdDuration = 0.65 + Math.random() * 1.50; // unpredictable FIA hold before LIGHTS OUT!
    this.race.goBannerTimer = 0;
    this.race.raceClock = 0;
    this.race.playerRaceDist = -backDist;
    this.race.prevRaceS = gs;
    this.race.displayLap = 1;
    this.race.finishTime = 0;
    this.race.finishPos = slot + 1;
    this.race.trackLimitWarnings = 0;
    this.race.penaltySec = 0;
    this.stewards.setLevel(this._penaltyLevel());
    this.graphics.stats.reset();
    this.stewards.reset();
    this.radio?.reset();
    for (const c of this.ai.cars) c.penaltySec = 0;
    this.race.offTrackCooldown = 0;
    this.race.offTrackTime = 0;
    this.race.excursion = null;
    this.race.offTrackEntrySpeed = 0;
    this.race.recentContactGrace = 0;
    this.race.contactGraceAnnounced = false;
    this.race.drsZoneLatched = false;
    this.race.wasInDrsZone = false;
    this.race.inPitLane = false;
    this.race.lapRecords = [];
    this.race.pitLog = [];
    this.race.events = [];
    this.race.stints = [this.physics.setup.compound || 'soft'];
    this.race.maxSpeedKmh = 0;
    this.race.curLapMaxSpeed = 0;
    this.race.curLapWarnings = 0;
    this.race.curLapPenalty = 0;
    this.race.curLapPit = null;
    this.race.contactCount = 0;
    this.race.contactDebouncer = 0;
    this.race.forcedWideCount = 0;
    this.race.launchLabel = 'NORMAL';
    this.race.launchRpm = 0;
    this.race.mandatoryRuleReminded = 0;
    this.race.mandatoryPenaltyApplied = false;
    if (!this._rainAmount && laps >= MANDATORY_PIT_MIN_LAPS && (this.physics.setup.tireWearRate ?? 1) <= 0) {
      this.physics.setup.tireWearRate = 1;
      this._syncPillGroup('setup-wear', 1);
    }
    this.pit.stops = 0;
    this._resetPitState();
    this._clearReplayBuffer();
    this.physics.drsRaceAllowed = true;
    this.physics.drsLockReason = '';
    this.physics.overtakeAvailable = false;
    this.physics.overtakeLockReason = 'LAP 1';

    const rl = document.getElementById('race-lights');
    if (rl) rl.classList.remove('hidden');
    const hint = document.getElementById('rl-hint');
    const ruleTag = !this._rainAmount && laps >= MANDATORY_PIT_MIN_LAPS ? ' • 1 PIT & 2 COMPOUNDS MANDATORY' : '';
    if (hint) hint.textContent = `P${slot + 1} GRID • ${laps} LAPS${ruleTag} — HOLD THROTTLE TO BUILD LAUNCH RPM`;
    this._setStartLightsVisual(0, false);
    this.carModel.syncFromPhysics(this.physics, this.simTime);
    if (this.pit && this.pit.jackLiftY) {
      this.carModel.root.position.y += this.pit.jackLiftY;
    }
    this._updateCamera(0.016);
  }

  _setStartLightsVisual(litCount, isGo = false) {
    for (let i = 0; i < 5; i++) {
      if (this.startLightMats[i]) {
        this.startLightMats[i].emissiveIntensity = !isGo && i < litCount ? 4.4 : 0.0;
      }
      const pod = document.getElementById(`rl-pod-${i}`);
      if (pod) {
        pod.classList.toggle('lit', !isGo && i < litCount);
        pod.classList.toggle('go', isGo);
      }
    }
    const hint = document.getElementById('rl-hint');
    if (hint && isGo) {
      hint.textContent = 'LIGHTS OUT & AWAY WE GO!';
    }
  }

  _updateRaceLights(dt, controls) {
    const r = this.race;
    if (!r.isRace) return;

    if (r.goBannerTimer > 0) {
      r.goBannerTimer -= dt;
      if (r.goBannerTimer <= 0) {
        document.getElementById('race-lights')?.classList.add('hidden');
      }
    }

    if (r.phase !== 'lights') return;

    // Pre-launch clutch hold: keyboard-friendly ramp so feathering Q/↑ can nail the 9,350-10,600 RPM bite window!
    const p = this.physics;
    p.vx = 0;
    p.vz = 0;
    p.vLong = 0;
    p.vLat = 0;
    p.speed = 0;
    p.speedKmh = 0;
    p.gear = 1;
    p.throttle = controls.throttle;
    p.brake = controls.brake;
    p.steerInput += (controls.steer - p.steerInput) * Math.min(1, dt * 14);
    const launchFlutter = controls.throttle > 0.88 ? Math.sin(this.simTime * 48) * 140 : 0;
    const targetRpm = 4400 + controls.throttle * 6950 + launchFlutter;
    const rpmRate = targetRpm > p.rpm ? (controls.gamepad ? 9.5 : 4.4) : (controls.gamepad ? 8.5 : 3.2);
    p.rpm += (targetRpm - p.rpm) * Math.min(1, dt * rpmRate);
    p.limiterCut = p.rpm > 11220;
    p.turboBoost += (controls.throttle - p.turboBoost) * Math.min(1, dt * 6);

    // Update Launch RPM Sweet-Spot Gauge (optimal 9,350 - 10,600 RPM!)
    const rpmFrac = Math.max(0, Math.min(1, (p.rpm - 4400) / 6950));
    const isOpt = p.rpm >= 9350 && p.rpm <= 10600;
    const isHigh = p.rpm > 10600;
    const fillEl = document.getElementById('rl-rpm-fill');
    if (fillEl) {
      fillEl.style.width = `${(rpmFrac * 100).toFixed(1)}%`;
      fillEl.className = isOpt ? 'rl-rpm-fill opt' : isHigh ? 'rl-rpm-fill high' : 'rl-rpm-fill';
    }
    const valEl = document.getElementById('rl-rpm-val');
    if (valEl) {
      const rInt = Math.round(p.rpm).toLocaleString();
      valEl.textContent = isOpt
        ? `${rInt} RPM • OPTIMAL BITE!`
        : isHigh
        ? `${rInt} RPM • TOO HIGH (SPIN)`
        : p.rpm >= 7600
        ? `${rInt} RPM • ALMOST THERE`
        : `${rInt} RPM • BUILD REVS`;
      valEl.className = isOpt ? 'opt' : isHigh ? 'high' : '';
    }

    r.lightsTimer += dt;
    if (this._mpActive && this._mpRaceMeta) {
      // Server-synchronized 5-red-lights sequence via NTP RTT/2 offset -> all racers launch within ~5ms!
      const sNow = this.mp.serverNowMs;
      const startMs = this._mpRaceMeta.lightsStartEpochMs;
      const outMs = this._mpRaceMeta.lightsOutEpochMs;
      const targetLit = sNow < startMs ? 0 : Math.min(5, Math.floor((sNow - startMs) / 1000) + 1);
      if (targetLit > r.lightsLit && sNow < outMs) {
        r.lightsLit = targetLit;
        this._setStartLightsVisual(r.lightsLit, false);
        this.audio.triggerStartLightTone(false);
        if (r.lightsLit === 5) {
          const hint = document.getElementById('rl-hint');
          if (hint) hint.textContent = '5 RED LIGHTS — HOLD GREEN RPM WINDOW!';
        }
      }
      if (sNow < outMs) return;
      r.lightsLit = 5;
      r.lightsTimer = r.holdDuration;
    }
    if (r.lightsLit < 5) {
      if (r.lightsTimer >= 1.0) {
        r.lightsTimer -= 1.0;
        r.lightsLit++;
        this._setStartLightsVisual(r.lightsLit, false);
        this.audio.triggerStartLightTone(false);
        if (r.lightsLit === 5) {
          const hint = document.getElementById('rl-hint');
          if (hint) hint.textContent = '5 RED LIGHTS — HOLD GREEN RPM WINDOW!';
        }
      }
    } else if (r.lightsTimer >= r.holdDuration) {
      // LIGHTS OUT! Evaluate Launch RPM clutch release quality & release all 10 F1 cars!
      r.phase = 'racing';
      r.goBannerTimer = 0.85;
      p.limiterCut = false;
      p.launchControlTimer = 4.2; // Launch control shields standing starts from low-speed 180° flick-spin!
      const launchRpm = Math.round(p.rpm);
      r.launchRpm = launchRpm;
      r.launchLabel = 'NORMAL';
      let launchMsg = `LIGHTS OUT! — ${r.totalLaps}-LAP ${this.track.gpName}`;
      if (launchRpm >= 9350 && launchRpm <= 10600) {
        p.launchQualityTimer = 1.65;
        p.launchGripBonus = 0.14;
        p.launchMuMod = 0.08;
        p.turboBoost = 1.0;
        p.wheels[2].omega = Math.max(p.wheels[2].omega, 11);
        p.wheels[3].omega = Math.max(p.wheels[3].omega, 11);
        r.launchLabel = 'OPTIMAL';
        r.events.push({ lap: 1, kind: 'good', text: `⚡ OPTIMAL LAUNCH (${launchRpm.toLocaleString()} RPM)` });
        launchMsg = `⚡ OPTIMAL LAUNCH! (${launchRpm.toLocaleString()} RPM)`;
      } else if (launchRpm < 7600) {
        const bogFrac = Math.max(0, Math.min(1, (7600 - launchRpm) / 3200));
        p.launchQualityTimer = 1.45 + bogFrac * 0.65;
        p.launchGripBonus = -(0.34 + bogFrac * 0.16);
        p.launchMuMod = 0;
        p.turboBoost = 0.08;
        r.launchLabel = 'BOGGED';
        r.events.push({ lap: 1, kind: 'warn', text: `⚠ BOGGED START (${launchRpm.toLocaleString()} RPM)` });
        launchMsg = `⚠ BOGGED START (${launchRpm.toLocaleString()} RPM) — AIM ~10,000`;
      } else if (launchRpm > 10600) {
        const spinFrac = Math.max(0, Math.min(1, (launchRpm - 10600) / 750));
        p.launchQualityTimer = 1.25 + spinFrac * 0.60;
        p.launchGripBonus = -(0.14 + spinFrac * 0.14);
        p.launchMuMod = -(0.12 + spinFrac * 0.13);
        const spinOmega = 24 + spinFrac * 10;
        p.wheels[2].omega = Math.max(p.wheels[2].omega, spinOmega);
        p.wheels[3].omega = Math.max(p.wheels[3].omega, spinOmega);
        r.launchLabel = 'WHEELSPIN';
        r.events.push({ lap: 1, kind: 'info', text: `🔥 WHEELSPIN START (${launchRpm.toLocaleString()} RPM)` });
        launchMsg = `🔥 WHEELSPIN START! (${launchRpm.toLocaleString()} RPM) — LOST TRACTION`;
      } else {
        p.launchQualityTimer = 0;
        p.launchGripBonus = 0;
        p.launchMuMod = 0;
      }
      this._setStartLightsVisual(0, true);
      this.audio.triggerStartLightTone(true);
      this.ai.releaseGrid();
      this.hud.showToast(launchMsg, 2.4);
    }
  }

  /**
   * 2D Oriented Bounding Box (OBB) SAT intersection + manifold contact point.
   * Returns { nx, nz, pen, cpX, cpZ } with unit normal pointing FROM B -> A, or null if separated.
   */
  _computeObbContact(ax, az, aYaw, bx, bz, bYaw, hlA = 2.48, hwA = 0.96, hlB = hlA, hwB = hwA) {
    const afx = Math.sin(aYaw), afz = Math.cos(aYaw);
    const arx = -afz, arz = afx;
    const bfx = Math.sin(bYaw), bfz = Math.cos(bYaw);
    const brx = -bfz, brz = bfx;

    const dx = ax - bx;
    const dz = az - bz;

    const axes = [
      [afx, afz, 0], // ref = A
      [arx, arz, 0],
      [bfx, bfz, 1], // ref = B
      [brx, brz, 1],
    ];

    let minPen = Infinity;
    let nx = 0, nz = 1, refIdx = 0;

    for (let k = 0; k < 4; k++) {
      const ux = axes[k][0], uz = axes[k][1];
      const rA = Math.abs(afx * ux + afz * uz) * hlA + Math.abs(arx * ux + arz * uz) * hwA;
      const rB = Math.abs(bfx * ux + bfz * uz) * hlB + Math.abs(brx * ux + brz * uz) * hwB;
      const dist = dx * ux + dz * uz;
      const pen = rA + rB - Math.abs(dist);
      if (pen <= 0) return null;
      if (pen < minPen) {
        minPen = pen;
        const sgn = dist >= 0 ? 1 : -1; // orient normal from B -> A
        nx = ux * sgn;
        nz = uz * sgn;
        refIdx = axes[k][2];
      }
    }

    // Exact 1D clipped incident-face manifold midpoint (Box2D-style) supporting asymmetric part extents
    const computeClippedMidpoint = (incX, incZ, ifx, ifz, irx, irz, iHl, iHw, dirX, dirZ, refX, refZ, rfx, rfz, rrx, rrz, rHl, rHw) => {
      let best = -Infinity;
      const pts = [];
      for (let sf = -1; sf <= 1; sf += 2) {
        for (let sr = -1; sr <= 1; sr += 2) {
          const px = incX + ifx * (sf * iHl) + irx * (sr * iHw);
          const pz = incZ + ifz * (sf * iHl) + irz * (sr * iHw);
          const d = (px - incX) * dirX + (pz - incZ) * dirZ;
          pts.push([px, pz, d]);
          if (d > best) best = d;
        }
      }
      const deep = pts.filter((p) => p[2] >= best - 0.14);
      if (deep.length === 1) {
        return [deep[0][0], deep[0][1]];
      }
      // Two corners form an incident face segment: clip along reference box's tangential axis
      const refTanIsFwd = Math.abs(rfx * dirX + rfz * dirZ) < Math.abs(rrx * dirX + rrz * dirZ);
      const tx = refTanIsFwd ? rfx : rrx;
      const tz = refTanIsFwd ? rfz : rrz;
      const tHalf = refTanIsFwd ? rHl : rHw;
      const p0 = deep[0], p1 = deep[1];
      const t0 = (p0[0] - refX) * tx + (p0[1] - refZ) * tz;
      const t1 = (p1[0] - refX) * tx + (p1[1] - refZ) * tz;
      const lo = Math.max(-tHalf, Math.min(t0, t1));
      const hi = Math.min(tHalf, Math.max(t0, t1));
      if (hi >= lo && Math.abs(t1 - t0) > 1e-4) {
        const tMid = 0.5 * (lo + hi);
        const u = Math.max(0, Math.min(1, (tMid - t0) / (t1 - t0)));
        return [p0[0] + (p1[0] - p0[0]) * u, p0[1] + (p1[1] - p0[1]) * u];
      }
      return [0.5 * (p0[0] + p1[0]), 0.5 * (p0[1] + p1[1])];
    };

    const [cpX, cpZ] = refIdx === 0
      ? computeClippedMidpoint(bx, bz, bfx, bfz, brx, brz, hlB, hwB, nx, nz, ax, az, afx, afz, arx, arz, hlA, hwA)
      : computeClippedMidpoint(ax, az, afx, afz, arx, arz, hlA, hwA, -nx, -nz, bx, bz, bfx, bfz, brx, brz, hlB, hwB);

    return { nx, nz, pen: minPen, cpX, cpZ };
  }

  /**
   * 8-Part Compound F1 Silhouette Collider (replaces single 4.96x1.92 rectangle!).
   * Leaves real open air behind front wing endplates, beside the narrow nose, and outside the 0.98m rear wing!
   * Returns deepest contact { nx, nz, pen, cpX, cpZ, kindA, kindB } or null if separated.
   */
  _computeCompoundCarContact(ax, az, aYaw, bx, bz, bYaw) {
    const parts = InterlagosSim.CAR_COLLIDER_PARTS;
    const afx = Math.sin(aYaw), afz = Math.cos(aYaw);
    const arx = -afz, arz = afx;
    const bfx = Math.sin(bYaw), bfz = Math.cos(bYaw);
    const brx = -bfz, brz = bfx;

    let best = null;
    let wheel = null; // deepest contact where only wheels are involved
    for (let i = 0; i < parts.length; i++) {
      const pa = parts[i];
      const pax = ax + afx * pa.lx + arx * pa.lz;
      const paz = az + afz * pa.lx + arz * pa.lz;
      for (let j = 0; j < parts.length; j++) {
        const pb = parts[j];
        const pbx = bx + bfx * pb.lx + brx * pb.lz;
        const pbz = bz + bfz * pb.lx + brz * pb.lz;
        const dx = pax - pbx;
        const dz = paz - pbz;
        const rSum = pa.r + pb.r;
        if (dx * dx + dz * dz >= rSum * rSum) continue;
        const c = this._computeObbContact(pax, paz, aYaw, pbx, pbz, bYaw, pa.hl, pa.hw, pb.hl, pb.hw);
        if (!c) continue;
        c.kindA = pa.kind;
        c.kindB = pb.kind;
        c.wheelA = pa.kind === 'tire' ? i : -1; // same order as the wheels of the car: FL, FR, RL, RR
        if (!best || c.pen > best.pen) best = c;
        if (isWheelRub(pa.kind, pb.kind) && (!wheel || c.pen > wheel.pen)) wheel = c;
      }
    }
    // A wheel pressed in as far as the rest, give or take a few centimetres, is what carries the touch
    return wheel && wheel.pen > best.pen - 0.04 ? wheel : best;
  }

  /**
   * Compliant Multi-Part Equal-Mass 2D F1 Collision Solver:
   * - Uses exact 8-primitive F1 silhouette (4 open wheels, front wing, nosecone, sidepod core, rear wing)
   * - Progressive penetration compliance: 1mm micro-graze = gentle elastic rub (~8% impulse), >=5cm or fast slam = 100% impact!
   * - Part-specific material properties: compliant low-friction carbon wings, grippy tire-on-tire sidewalls, smooth body rub
   * - 3-tier sparks, audio, camera shake & tumbling carbon-fiber debris chips ; what it breaks is worked out in damageDirector.js
   */
  _resolveCarContacts() {
    if (!this.ai || !this.ai.visible || !this.ai.cars.length) return;
    const p = this.physics;
    const mass = p.mass || 798;
    const iz = p.iz || 1040;
    const invM = 1 / mass;
    const invI = 1 / iz;
    const smoothstep = (e0, e1, x) => {
      const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
      return t * t * (3 - 2 * t);
    };
    const parseColorHex = (hexStr, fallback = 0x252c37) => {
      if (typeof hexStr === 'number' && Number.isFinite(hexStr)) return hexStr;
      if (typeof hexStr === 'string' && hexStr.startsWith('#')) {
        const n = parseInt(hexStr.slice(1), 16);
        if (Number.isFinite(n)) return n;
      }
      return fallback;
    };
    const playerTint = this.carModel?.solidPaintMat?.color?.getHex?.() ?? 0x0b7a3e;

    // Classify part-pair physics properties (tire-to-tire vs wing flex vs sidepod paint rub!)
    const getMaterialProfile = (kindA, kindB) => {
      if (kindA === 'tire' && kindB === 'tire') {
        return { muC: 0.44, yawScale: 1.05, stiffScale: 1.04, restMult: 1.35 };
      }
      if (kindA === 'wing' || kindB === 'wing') {
        return { muC: 0.10, yawScale: 0.45, stiffScale: 0.62, restMult: 0.65 };
      }
      if (kindA === 'body' && kindB === 'body') {
        return { muC: 0.15, yawScale: 0.72, stiffScale: 0.92, restMult: 0.90 };
      }
      return { muC: 0.26, yawScale: 0.88, stiffScale: 0.96, restMult: 1.00 };
    };

    const solveImpulse = (ax, az, aVx, aVz, aOmega, bx, bz, bVx, bVz, bOmega, contact) => {
      const { nx, nz, cpX, cpZ, pen, kindA, kindB } = contact;
      const rAx = cpX - ax, rAz = cpZ - az;
      const rBx = cpX - bx, rBz = cpZ - bz;

      // Contact-point velocities in Three.js Y-up: v_pt = v_cm + (0, omega, 0) x (rx, 0, rz) = (vx + w*rz, vz - w*rx)
      const vRelX = (aVx + aOmega * rAz) - (bVx + bOmega * rBz);
      const vRelZ = (aVz - aOmega * rAx) - (bVz - bOmega * rBx);
      const vN = vRelX * nx + vRelZ * nz;
      if (vN >= 0) return null; // separating

      const impactSpeed = -vN;
      const mat = getMaterialProfile(kindA, kindB);
      // Progressive penetration compliance: 1mm micro-graze flexes sidewall/wing gently (~8% impulse),
      // ramping smoothly across 0..50mm overlap or high closing speeds (0.25..4.8 m/s) up to 100%!
      const penFrac = smoothstep(0.0, 0.050, pen);
      const velFrac = smoothstep(0.25, 4.8, impactSpeed);
      const compliance = Math.max(0.08, Math.min(1.0, penFrac * 0.78 + velFrac * 0.52));

      const baseE = impactSpeed < 1.5 ? 0.04 : impactSpeed < 9.0 ? 0.09 : 0.14;
      const e = Math.min(0.24, baseE * mat.restMult);
      const rnA = rAz * nx - rAx * nz;
      const rnB = rBz * nx - rBx * nz;
      const invMassN = 2 * invM + (rnA * rnA + rnB * rnB) * invI;
      const jN = ((-(1 + e) * vN) / invMassN) * compliance * mat.stiffScale;

      // Part-specific Coulomb tangential friction (also softened smoothly on micro-grazes!)
      const tx = -nz, tz = nx;
      const vT = vRelX * tx + vRelZ * tz;
      const rtA = rAz * tx - rAx * tz;
      const rtB = rBz * tx - rBx * tz;
      const invMassT = 2 * invM + (rtA * rtA + rtB * rtB) * invI;
      const effMu = mat.muC * (0.35 + 0.65 * compliance);
      const jTRaw = -vT / invMassT;
      const jT = Math.max(-effMu * jN, Math.min(effMu * jN, jTRaw));

      // Yaw transfer scaled subtly down on tiny grazes & flexible wing endplate clips
      const yawScale = mat.yawScale * (0.38 + 0.62 * compliance);
      const effectiveImpact = impactSpeed * compliance * mat.stiffScale;

      return {
        jx: jN * nx + jT * tx,
        jz: jN * nz + jT * tz,
        rAx, rAz, rBx, rBz,
        yawScale,
        compliance,
        impactSpeed,
        effectiveImpact,
      };
    };

    // What a contact throws up, by how fast the two parts met. The push itself builds up softly over several steps, so
    // it would show a hard crash as a light one at first: the closing speed says straight away how hard the hit is.
    const showHit = (key, carA, carB, contact, imp, y, s, vA, vB, tintA, tintB) => {
      if (!this.vfx) return;
      const sev = crashSeverity(imp.impactSpeed, contact.kindA, contact.kindB);
      this.vfx.emitCrash(key, {
        x: contact.cpX, y, z: contact.cpZ, s, nx: contact.nx, nz: contact.nz, sev,
        kindA: contact.kindA, kindB: contact.kindB,
        velA: { x: vA.vx, z: vA.vz }, velB: { x: vB.vx, z: vB.vz }, tintA, tintB,
      });
      this.damage.contact(key, carA, carB, contact, sev);
    };

    // 1. Player vs AI / remote human rival multi-part compliant contacts (skip across concrete pit wall / inside pit lane / ghosted cars!)
    const cars = this.ai.cars;
    const playerInPitNow = Boolean(this.race?.inPitLane);
    const mpCollMode = this._mpActive ? (this.mp?.room?.config?.collisions || 'soft') : 'soft';
    const mpGhostRoom = this._mpActive && mpCollMode === 'ghost';
    const mpRealisticRoom = this._mpActive && mpCollMode === 'realistic';
    const realPushScale = mpRealisticRoom ? 1.18 : 1.0;
    const realYawBoost = mpRealisticRoom ? 1.28 : 1.0;
    const pCfgWall = resolvePitConfig(this.track);
    const pInWallSpan = isInPitWallSpan(p.trackS, pCfgWall);
    const pWallLat = pInWallSpan ? getPitWallOffset(this.track.sampleSmoothAtS(p.trackS), p.trackS, pCfgWall) : 0;
    const pOnPitSide = pInWallSpan && ((pCfgWall.side ?? -1) < 0 ? p.trackLat < pWallLat : p.trackLat > pWallLat);
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      if (c.hidden || c.gridHold || playerInPitNow || c.inPit || mpGhostRoom || c.hazardGhost) continue;
      if (pInWallSpan && isInPitWallSpan(c.s ?? 0, pCfgWall)) {
        const cWallLat = getPitWallOffset(this.track.sampleSmoothAtS(c.s), c.s, pCfgWall);
        const cOnPitSide = (pCfgWall.side ?? -1) < 0 ? (c.lat ?? 0) < cWallLat : (c.lat ?? 0) > cWallLat;
        if (pOnPitSide !== cOnPitSide) continue;
      }
      const dx = p.x - c.worldX;
      const dz = p.z - c.worldZ;
      if (dx * dx + dz * dz > 35) continue;

      const cYaw = c.yaw ?? p.yaw;
      const contact = this._computeCompoundCarContact(p.x, p.z, p.yaw, c.worldX, c.worldZ, cYaw);
      if (!contact) continue;

      const cVel = c.netControlled
        ? {
            vx: Number.isFinite(c.netVx) ? c.netVx : Math.sin(cYaw) * (c.speed || 0),
            vz: Number.isFinite(c.netVz) ? c.netVz : Math.cos(cYaw) * (c.speed || 0),
          }
        : this.ai.getCarWorldVelocity(c);
      const imp = solveImpulse(
        p.x, p.z, p.vx, p.vz, p.yawRate,
        c.worldX, c.worldZ, cVel.vx, cVel.vz, c.spinVel || 0,
        contact
      );

      // Progressive separation rate: gentle micro-grazes push apart softly instead of snapping!
      const penFrac = smoothstep(0.0, 0.050, contact.pen);
      const sepScale = 0.26 + 0.66 * Math.min(1.0, penFrac + (imp ? imp.compliance * 0.45 : 0));
      const corr = Math.min(0.45, Math.max(0, contact.pen - 0.004) * sepScale);
      const halfSepX = contact.nx * corr * 0.5;
      const halfSepZ = contact.nz * corr * 0.5;
      p.x += halfSepX;
      p.z += halfSepZ;

      const effImp = imp ? imp.effectiveImpact : 0;

      // Grant 4.2s FIA track-limit grace on genuine pushes/contacts (ignore sub-2mm brushes for contactCount)
      if (this.race && (effImp > 0.45 || contact.pen > 0.025)) {
        if ((this.race.contactDebouncer || 0) <= 0 && this.race.isRace && this.race.phase === 'racing') {
          this.race.contactCount = (this.race.contactCount || 0) + 1;
          this.race.contactDebouncer = 1.8;
        }
        this.race.recentContactGrace = 4.2;
        this.race.contactGraceAnnounced = false;
      }

      let aiMoved = null;
      if (imp) {
        const velBefore = { vx: p.vx, vz: p.vz };
        // Player gets +J; in 'realistic' MP collisions apply full shunt momentum & spin transfer (no 5.5 m/s soft cap!)
        let dvx = imp.jx * invM * realPushScale;
        let dvz = imp.jz * invM * realPushScale;
        if (c.netControlled) {
          const maxNetDv = mpRealisticRoom ? 22.0 : 5.5;
          const dvMag = Math.hypot(dvx, dvz);
          if (dvMag > maxNetDv) {
            const sc = maxNetDv / dvMag;
            dvx *= sc;
            dvz *= sc;
          }
        }
        p.vx += dvx;
        p.vz += dvz;
        this._judgeContact(c, cVel, { x: contact.nx, z: contact.nz }, imp.impactSpeed, Math.hypot(dvx, dvz), contact.kindA, contact.kindB, velBefore);
        const netYawMult = c.netControlled ? (mpRealisticRoom ? 1.05 * realYawBoost : 0.55) : realYawBoost;
        // A rubbed wheel upsets the car by how much weight is on it, and holds the road less well for a moment
        const rub = isWheelRub(contact.kindA, contact.kindB);
        const rubbed = rub && contact.wheelA >= 0 ? p.wheels[contact.wheelA] : null;
        const onWheel = rubbed ? p.loadOn(rubbed) : 1;
        if (rubbed) p.rubWheel(rubbed, imp.impactSpeed);
        const tauP = (imp.rAz * imp.jx - imp.rAx * imp.jz) * imp.yawScale * netYawMult * onWheel;
        p.yawRate = Math.max(-6.2, Math.min(6.2, p.yawRate + tauP * invI));

        // Sync body-local velocity telemetry immediately inside this substep
        const sinY = Math.sin(p.yaw), cosY = Math.cos(p.yaw);
        p.vLong = p.vx * sinY + p.vz * cosY;
        p.vLat = p.vx * (-cosY) + p.vz * sinY;
        p.speed = Math.hypot(p.vx, p.vz);
        p.speedKmh = p.speed * 3.6;

        // Apply equal-and-opposite push to local AI rivals, OR relay validated `car_hit` impulse over WebSocket
        // to the remote human rival (or Host for AI bots) so crashes genuinely push each other off on both screens!
        if (!c.netControlled) {
          aiMoved = this.ai.applyContactImpulse(
            c,
            -imp.jx * realPushScale,
            -imp.jz * realPushScale,
            imp.rBx * imp.yawScale * realYawBoost,
            imp.rBz * imp.yawScale * realYawBoost,
            -halfSepX,
            -halfSepZ,
            effImp * realPushScale
          );
        } else if (this._mpActive && this.mp?.status === 'connected') {
          const nowHitMs = performance.now();
          this._mpLocalContactAt.set(c.gridSlot, nowHitMs);
          const prevSent = this._mpHitSentAt.get(c.gridSlot) || 0;
          if (nowHitMs - prevSent >= 60) {
            const otherDvx = -imp.jx * invM * realPushScale;
            const otherDvz = -imp.jz * invM * realPushScale;
            const tauOther = (imp.rBz * (-imp.jx) - imp.rBx * (-imp.jz)) * imp.yawScale * realYawBoost;
            const otherDYaw = tauOther * invI * (mpRealisticRoom ? 1.0 : 0.55);
            if (Math.hypot(otherDvx, otherDvz) >= 0.32 || Math.abs(otherDYaw) >= 0.10) {
              this._mpHitSentAt.set(c.gridSlot, nowHitMs);
              this.mp.sendCarHit({
                targetSlotId: c.gridSlot,
                dvx: otherDvx,
                dvz: otherDvz,
                dYawRate: otherDYaw,
                sepX: -halfSepX,
                sepZ: -halfSepZ,
                impactSpeed: effImp * realPushScale,
                cpX: contact.cpX,
                cpZ: contact.cpZ,
                closing: imp.impactSpeed, // for the damage, worked out by whoever drives that car
                kind: contact.kindB,
                against: contact.kindA,
              });
            }
          }
        }

        // 3-tier sensory feedback: subtle brush (0.05..0.18), firm rub (0.18..0.44), heavy crash (>=0.44)
        const severity = rub ? Math.min(0.32, effImp / 24) : Math.min(1.0, effImp / 11.5); // a rub has no crash sound
        if (severity > 0.045) {
          p.barrierHit = Math.max(p.barrierHit, severity);
        }
        showHit(`p${i}`, null, c, contact, imp, p.y, p.trackS, velBefore, cVel, playerTint, parseColorHex(c.dotColor, 0x252c37));
      } else if (corr > 0 && !c.netControlled) {
        aiMoved = this.ai.applyContactImpulse(c, 0, 0, 0, 0, -halfSepX, -halfSepZ, 0);
      }
      // Transfer any separation blocked by a barrier back onto the player so wall-pinning stays solid & jitter-free!
      if (aiMoved) {
        p.x += halfSepX + aiMoved.appliedX;
        p.z += halfSepZ + aiMoved.appliedZ;
      }
    }

    // 2. AI vs AI multi-part compliant contacts (skip hidden, ghosted & guest netControlled cars!)
    for (let i = 0; i < cars.length; i++) {
      const a = cars[i];
      if (a.hidden || a.gridHold || a.inPit || a.netControlled || a.hazardGhost) continue;
      for (let j = i + 1; j < cars.length; j++) {
        const b = cars[j];
        if (b.hidden || b.gridHold || b.inPit || b.netControlled || b.hazardGhost) continue;
        const dx = a.worldX - b.worldX;
        const dz = a.worldZ - b.worldZ;
        if (dx * dx + dz * dz > 35) continue;

        const contact = this._computeCompoundCarContact(a.worldX, a.worldZ, a.yaw ?? 0, b.worldX, b.worldZ, b.yaw ?? 0);
        if (!contact) continue;
        const vA = this.ai.getCarWorldVelocity(a);
        const vB = this.ai.getCarWorldVelocity(b);
        const imp = solveImpulse(
          a.worldX, a.worldZ, vA.vx, vA.vz, a.spinVel || 0,
          b.worldX, b.worldZ, vB.vx, vB.vz, b.spinVel || 0,
          contact
        );
        const penFrac = smoothstep(0.0, 0.050, contact.pen);
        const sepScale = 0.26 + 0.64 * Math.min(1.0, penFrac + (imp ? imp.compliance * 0.45 : 0));
        const corr = Math.min(0.45, Math.max(0, contact.pen - 0.005) * sepScale);
        const sx = contact.nx * corr * 0.5;
        const sz = contact.nz * corr * 0.5;
        let movedA = null;
        let movedB = null;
        if (imp) {
          movedA = this.ai.applyContactImpulse(a, imp.jx, imp.jz, imp.rAx * imp.yawScale, imp.rAz * imp.yawScale, sx, sz, imp.effectiveImpact);
          movedB = this.ai.applyContactImpulse(b, -imp.jx, -imp.jz, imp.rBx * imp.yawScale, imp.rBz * imp.yawScale, -sx, -sz, imp.effectiveImpact);
          if (imp.impactSpeed > 1.2) {
            showHit(
              `${i}-${j}`, a, b, contact, imp, a.worldY ?? p.y, a.s, vA, vB,
              parseColorHex(a.dotColor, 0x252c37), parseColorHex(b.dotColor, 0x252c37)
            );
          }
        } else if (corr > 0) {
          movedA = this.ai.applyContactImpulse(a, 0, 0, 0, 0, sx, sz, 0);
          movedB = this.ai.applyContactImpulse(b, 0, 0, 0, 0, -sx, -sz, 0);
        }
        if (movedA && movedB) {
          const remAx = -sx - movedB.appliedX;
          const remAz = -sz - movedB.appliedZ;
          if (remAx * remAx + remAz * remAz > 1e-6) {
            this.ai.applyContactImpulse(a, 0, 0, 0, 0, -remAx, -remAz, 0);
          }
          const remBx = sx - movedA.appliedX;
          const remBz = sz - movedA.appliedZ;
          if (remBx * remBx + remBz * remBz > 1e-6) {
            this.ai.applyContactImpulse(b, 0, 0, 0, 0, -remBx, -remBz, 0);
          }
        }
      }
    }
  }

  _updateRaceProgress(dt) {
    const r = this.race;
    const p = this.physics;
    const total = this.track.totalLength;
    r.offTrackCooldown = Math.max(0, (r.offTrackCooldown || 0) - dt);

    // Authentic 2026 FIA Regulations:
    // - Active Aero Straight Mode (Tab): open to EVERY driver on designated straights (NO <1.0s gap needed!)
    // - Overtake Mode (W): unlocked when within <= 1.0s of the car ahead (Lap 2+ in Grand Prix, always in Track Day)!
    p.drsRaceAllowed = true;
    p.drsLockReason = '';
    const inZone = this.track.isInDrsZone(p.trackS);
    if (!this.ai?.visible || !this.ai.cars.length) {
      p.overtakeAvailable = false;
      p.overtakeLockReason = '';
      r.drsZoneLatched = false;
    } else if (r.isRace && r.displayLap < 2) {
      p.overtakeAvailable = false;
      p.overtakeLockReason = 'LAP 1';
      r.drsZoneLatched = false;
    } else {
      let minAheadDist = Infinity;
      let aheadSpd = Math.max(40, p.speed);
      for (const c of this.ai.cars) {
        const diff = r.isRace
          ? (c.raceDist - r.playerRaceDist)
          : ((c.s - p.trackS + total) % total);
        if (diff > 0.4 && diff < total * 0.5 && diff < minAheadDist) {
          minAheadDist = diff;
          aheadSpd = Math.max(34, c.speed, p.speed);
        }
      }
      const aheadGapSec = minAheadDist / aheadSpd;
      if (aheadGapSec <= 1.0) {
        r.drsZoneLatched = true;
      } else if (!inZone && aheadGapSec > 1.25) {
        // Hold latched Overtake eligibility down the full straight once detected within 1.0s!
        r.drsZoneLatched = false;
      }
      p.overtakeAvailable = Boolean(r.drsZoneLatched);
      p.overtakeLockReason = '';
    }
    r.wasInDrsZone = inZone;

    // Fair FIA Track-Limits Stewarding (lasting-advantage based):
    // - +46 cm generous tire-width & white-line margin beyond asphalt/kerb edge on BOTH sides
    // - Waits until rejoin and compares total time across the stretch against a fair legal reference line;
    //   only counts when the off-track route is faster by more than TRACK_LIMIT_GAIN_MIN (0.10 s)
    // - Blatant cuts gaining > CUT_GAIN_LIMIT (2.0 s) still receive an immediate +5 s penalty (without double-counting)
    // - Forgives being forced off-track within 4.2 s of car-to-car contact, or spinning / losing time
    r.recentContactGrace = Math.max(0, (r.recentContactGrace || 0) - dt);
    const TRACK_LIMIT_MARGIN_M = 0.46;
    // Geometric test on ALL surfaces: paved run-off, escape roads and chevron aprons are outside track limits too
    // (the old gate only counted wheels on grass/gravel, so straight-lining a chicane over tarmac was never seen).
    let allFourClearlyOff = false;
    const nearEdge = Math.abs(p.trackLat) > (this.track.sampleSmoothAtS(p.trackS).hw - 1.2);
    if (nearEdge && !r.inPitLane && !this._isInPitCorridor(p.trackS, p.trackLat)) {
      allFourClearlyOff = true;
      for (let wi = 0; wi < 4; wi++) {
        const w = p.wheels[wi];
        const wp = this.track.projectPoint(w.worldX, w.worldZ, p.trackS);
        const side = wp.lat < 0 ? -1 : 1;
        const kerb = this.track.hasKerbAt(wp.s, side);
        const legalEdge = wp.sample.hw + (kerb ? kerb.width : 0) + TRACK_LIMIT_MARGIN_M;
        if (Math.abs(wp.lat) <= legalEdge) {
          allFourClearlyOff = false;
          break;
        }
      }
    }

    // --- Excursion tracking: from leaving the track with all four wheels until rejoining ---
    // Lets the stewards judge the WHOLE off-track moment (distance saved vs the real track), so going
    // straight on through a corner or chicane is caught even when braking or coasting across it.
    const totalLenTL = this.track.totalLength;
    if (allFourClearlyOff && p.speed > 6 && !r.excursion) {
      r.excursion = {
        s0: p.trackS,
        side: p.trackLat < 0 ? -1 : 1,
        path: 0,
        time: 0,
        onTimer: 0,
        minSpeed: p.speed,
        spun: false,
        contact: false,
        flagged: false,
      };
    }
    if (r.excursion) {
      const ex = r.excursion;
      ex.path += p.speed * dt;
      ex.time += dt;
      ex.minSpeed = Math.min(ex.minSpeed, p.speed);
      if (Math.abs(p.beta) > 0.5 || (p.headingAlign ?? 1) < 0.2) ex.spun = true;
      if (r.recentContactGrace > 0) ex.contact = true;
      ex.onTimer = allFourClearlyOff ? 0 : ex.onTimer + dt;
      const ds = (p.trackS - ex.s0 + totalLenTL) % totalLenTL;
      if (ex.time > 14 || (ds > 500 && ds < totalLenTL - 60)) {
        r.excursion = null; // reset / teleport / long recovery drive -> nothing to judge
      } else if (ex.onTimer >= 0.45) {
        // Back on track for good: judge the WHOLE off-track stretch by whether it actually gained time
        // (> TRACK_LIMIT_GAIN_MIN = 0.10 s) compared to a fair legal reference line over the same distance.
        r.excursion = null;
        const inRange = ds > 10 && ds < 500 && ex.time >= 0.25 && !ex.contact;
        const lostIt = ex.spun || ex.minSpeed < 8;
        const penLvl = this._penaltyLevel();
        // Cap the pace scaling tightly (1.05 on low/off, 1.12 on high) so a slower driver's personal best
        // cannot make a harmless, time-losing run-off look "faster" than the legal route.
        const paceCap = penLvl === 'high' ? 1.12 : 1.05;
        const fairT = inRange && !lostIt
          ? this._refSectionTime(ex.s0, ds, 'pro') * Math.min(paceCap, this._playerPaceFactor())
          : 0;
        const gained = fairT > 0 ? fairT - ex.time : 0;
        let instantPenalized = false;
        // A cut that gained more than 2 seconds costs 5 seconds at once, whatever the count of warnings stands at.
        if (inRange && !lostIt && r.isRace && r.phase === 'racing' && penLvl !== 'off' && gained > CUT_GAIN_LIMIT) {
          const c = this.track.getCornerAtS(ex.s0 + ds * 0.5);
          const where = c?.short || (c?.dir && c.dir !== 'S' ? c.id : '');
          this._deleteLapTime();
          this._givePenalty(5, 'limits', null, `CORNER CUT${where ? ` ${where}` : ''}, GAINED ${gained.toFixed(1)}s`);
          instantPenalized = true;
          r.offTrackCooldown = 4.2;
        }
        if (inRange && !ex.flagged && !instantPenalized && !lostIt) {
          const saved = ds - ex.path;
          const shorter = saved >= Math.max(2.5, ds * 0.05);
          // Designated escape road (Monza T1 slalom boards): legal to use unless > 0.10 s quicker than a Legend lap.
          const onEscapeRoad = isInMonzaOpenChicane(this.track, ex.s0) && ex.side < 0;
          const effGain = onEscapeRoad ? (this._refSectionTime(ex.s0, ds, 'legend') - ex.time) : gained;
          const punish = effGain > TRACK_LIMIT_GAIN_MIN;
          const corner = this.track.getCornerAtS(ex.s0 + ds * 0.5);
          if (punish && r.offTrackCooldown <= 0) {
            r.offTrackCooldown = 4.2;
            this._issueTrackLimits(corner, shorter || corner?.dir !== 'S', effGain);
          } else if (!punish && ds > 30 && ex.time >= 0.7 && r.offTrackCooldown <= 0) {
            // Seen by the stewards, but it cost time rather than gained > 0.10 s
            this.hud.showToast('🟢 OFF TRACK — NO ADVANTAGE GAINED, NO ACTION', 1.8);
          }
        }
      }
    }

    if (allFourClearlyOff && p.speed > 18) {
      if (r.offTrackTime === 0) {
        r.offTrackEntrySpeed = p.speed;
      }
      r.offTrackTime += dt;

      // Show a reassuring toast when shoved off-track in car-to-car contact;
      // actual track-limits warnings wait for rejoin above so we never punish a slow off-track trip.
      if (r.recentContactGrace > 0) {
        if (!r.contactGraceAnnounced && r.offTrackTime >= 0.25 && r.isRace && r.phase === 'racing') {
          r.contactGraceAnnounced = true;
          r.forcedWideCount = (r.forcedWideCount || 0) + 1;
          const corner = this.track.getCornerAtS(p.trackS);
          const tag = corner?.short ? ` (${corner.short})` : '';
          r.events.push({ lap: r.displayLap, kind: 'good', text: `🟢 FORCED WIDE — NO PENALTY${tag}` });
          this.hud.showToast('🟢 NO PENALTY — FORCED WIDE IN CONTACT', 2.2);
        }
      }
    } else {
      r.offTrackTime = 0;
      r.offTrackEntrySpeed = 0;
    }

    if (r.isRace && r.phase === 'racing') this.stewards.tick(r.raceClock);
    if (r.contactDebouncer > 0) r.contactDebouncer = Math.max(0, r.contactDebouncer - dt);
    if (!r.isRace || r.phase !== 'racing') return;
    if (p.speedKmh > (r.maxSpeedKmh || 0)) r.maxSpeedKmh = p.speedKmh;
    if (p.speedKmh > (r.curLapMaxSpeed || 0)) r.curLapMaxSpeed = p.speedKmh;
    const curS = p.trackS;
    let ds = curS - r.prevRaceS;
    if (ds < -total * 0.5) ds += total;
    if (ds > total * 0.5) ds -= total;
    r.prevRaceS = curS;
    r.playerRaceDist += ds;
    r.raceClock += dt;
    const prevLap = r.displayLap;
    r.displayLap = Math.max(1, Math.min(r.totalLaps, Math.floor(Math.max(0, r.playerRaceDist) / total) + 1));
    if (r.displayLap !== prevLap && !this._rainAmount && r.totalLaps >= MANDATORY_PIT_MIN_LAPS) {
      const uniqComp = new Set(r.stints && r.stints.length ? r.stints : [p.setup.compound || 'soft']).size;
      const ruleMet = (this.pit.stops || 0) >= 1 && uniqComp >= 2;
      if (!ruleMet) {
        const remLaps = r.totalLaps - r.displayLap;
        if (remLaps === 0 && (r.mandatoryRuleReminded || 0) < 2) {
          r.mandatoryRuleReminded = 2;
          this.hud.showToast(`🚨 FINAL LAP — BOX FOR 2ND TIRE COMPOUND OR +${MANDATORY_RULE_PENALTY_SEC}s FIA PENALTY!`, 3.6);
        } else if (remLaps <= 3 && remLaps > 0 && (r.mandatoryRuleReminded || 0) < 1) {
          r.mandatoryRuleReminded = 1;
          this.hud.showToast(`⚠ ${remLaps} LAPS LEFT — MANDATORY 1 PIT STOP & 2ND COMPOUND REQUIRED (PRESS B)`, 3.4);
        }
      }
    }

    const targetDist = r.totalLaps * total;
    if (r.playerRaceDist >= targetDist) {
      r.phase = 'finished';
      r.finishTime = r.raceClock;
      this.audio.triggerStartLightTone(true);
      this._showRaceResults();
      this.radio?.onFinish(r.finishPos || 1);
    }
  }

  _showRaceResults() {
    document.querySelector('#race-results .results-eyebrow').textContent = `🏁 CHEQUERED FLAG • ${this.track.name.toUpperCase()}`;
    const r = this.race;
    const t = this.timing;
    const total = this.track.totalLength;
    const targetDist = r.totalLaps * total;
    const avgEstSpeed = Math.max(44, total / this.ai.estimateLapTimeSec());
    // Enforce FIA mandatory 1 pit stop + 2 distinct dry compounds rule on 18L / 36L Grand Prix races!
    let ruleViolation = false;
    if (r.isRace && !this._rainAmount && r.totalLaps >= MANDATORY_PIT_MIN_LAPS) {
      const uniq = new Set(r.stints && r.stints.length ? r.stints : [this.physics.setup.compound || 'soft']).size;
      const legal = (this.pit.stops || 0) >= 1 && uniq >= 2;
      if (!legal) {
        ruleViolation = true;
        if (!r.mandatoryPenaltyApplied) {
          r.mandatoryPenaltyApplied = true;
          r.penaltySec = (r.penaltySec || 0) + MANDATORY_RULE_PENALTY_SEC;
          r.events.push({
            lap: r.totalLaps,
            kind: 'penalty',
            text: `🟥 +${MANDATORY_RULE_PENALTY_SEC}.0s FIA PENALTY — MANDATORY 2-COMPOUND RULE NOT MET`,
          });
        }
      }
    }
    this.stewards.tick(r.raceClock, true);
    const penSec = r.penaltySec || 0;
    const playerTotalTime = r.finishTime + penSec;

    // Build complete lap records list (if final lap wrapped 1 frame after raceDist check, capture closing split gracefully)
    const laps = Array.isArray(r.lapRecords) ? r.lapRecords.slice() : [];
    if (laps.length < r.totalLaps && t.lapTime > 20) {
      const s1 = t.lastSectors[0] > 0 ? t.lastSectors[0] : 0;
      const s2 = t.lastSectors[1] > 0 ? t.lastSectors[1] : 0;
      const s3 = s1 > 0 && s2 > 0 ? Math.max(0, t.lapTime - s1 - s2) : 0;
      laps.push({
        lap: laps.length + 1,
        time: t.lapTime,
        s1,
        s2,
        s3,
        compound: r.curLapPit ? r.curLapPit.fromComp : (this.physics.setup.compound || 'soft'),
        valid: t.lapValid,
        pitted: Boolean(r.curLapPit),
        pitTo: r.curLapPit ? r.curLapPit.toComp : null,
        pitDur: r.curLapPit ? r.curLapPit.duration : 0,
        warnings: r.curLapWarnings || 0,
        penaltyAdded: r.curLapPenalty || 0,
        maxSpeedKmh: Math.round(r.curLapMaxSpeed || this.physics.speedKmh || 0),
      });
    }

    // Compute best race lap & best individual sectors (S1 / S2 / S3 -> theoretical optimal lap!)
    let bestRaceLap = Infinity;
    let bestRaceLapNum = 0;
    let bestS1 = Infinity;
    let bestS2 = Infinity;
    let bestS3 = Infinity;
    for (const lr of laps) {
      if (lr.time > 0 && lr.time < bestRaceLap) {
        bestRaceLap = lr.time;
        bestRaceLapNum = lr.lap;
      }
      if (lr.s1 > 0 && lr.s1 < bestS1) bestS1 = lr.s1;
      if (lr.s2 > 0 && lr.s2 < bestS2) bestS2 = lr.s2;
      if (lr.s3 > 0 && lr.s3 < bestS3) bestS3 = lr.s3;
    }
    const theoBest = Number.isFinite(bestS1) && Number.isFinite(bestS2) && Number.isFinite(bestS3)
      ? bestS1 + bestS2 + bestS3
      : Infinity;

    const drvCard = profileStore.driver;
    const mySlotId = this._mpActive ? (this.mp?.myPlayer?.slotId ?? r.gridSlot ?? 0) : (r.gridSlot ?? 0);
    const myPhoto = profileStore.user?.photoURL || drvCard?.portraitUrl || null;
    const myBestLap = Number.isFinite(bestRaceLap) ? bestRaceLap : (Number.isFinite(t.bestLap) ? t.bestLap : null);
    const myLiv = LIVERIES[this._currentLivery || drvCard?.livery || 'brasil'] || LIVERIES.brasil;
    const entries = [
      {
        slotId: mySlotId,
        code: drvCard?.code || 'YOU',
        name: drvCard?.name || drvCard?.code || 'You',
        photoURL: myPhoto,
        team: `${drvCard?.teamName || 'Brasil GP'} #${drvCard?.number || 12}`,
        dotColor: myLiv.hexAccent || '#00e676',
        compound: this.physics.setup.compound || 'soft',
        stops: this.pit.stops || 0,
        penaltySec: penSec,
        bestLapSec: myBestLap,
        isPlayer: true,
        isRemote: false,
        finished: true,
        time: playerTotalTime,
        dist: r.playerRaceDist,
      },
      ...this.ai.cars
        .filter((c) => !c.hidden)
        .map((c) => {
          const rem = Math.max(0, targetDist - c.raceDist);
          const pen = c.penaltySec || 0;
          const estT = pen + (c.finished ? c.finishTime : r.finishTime + rem / (avgEstSpeed * (c.relPace || 1)));
          const roomP = this._mpActive && c.isRemote
            ? this.mp?.room?.players?.find((pl) => pl.slotId === c.gridSlot)
            : null;
          return {
            slotId: c.gridSlot,
            code: c.code,
            name: roomP?.driver?.name || c.driverName || c.name || c.code,
            photoURL: roomP?.driver?.photoURL || c.photoURL || null,
            team: c.team,
            dotColor: c.dotColor,
            compound: c.compound || 'medium',
            stops: c.pitStops || 0,
            penaltySec: pen,
            bestLapSec: Number.isFinite(roomP?.bestLapSec) ? roomP.bestLapSec : null,
            isPlayer: false,
            isRemote: Boolean(c.isRemote),
            handlingTag: c.handlingTag || '',
            finished: c.finished,
            time: estT,
            dist: c.raceDist,
          };
        }),
    ];
    entries.sort((a, b) => a.time - b.time);
    const seasonResult = this.championship.onResults(entries);
    document.getElementById('btn-res-again').classList.toggle('hidden', seasonResult || !!this.championship.run?.scored);

    if (this._mpActive && this.mp?.status === 'connected') {
      this.mp.sendRaceFinish(r.finishTime, penSec, myBestLap);
    }
    const paddockBtn = document.getElementById('btn-res-paddock');
    if (paddockBtn) paddockBtn.classList.toggle('hidden', !this._mpActive);

    const pIdx = entries.findIndex((e) => e.isPlayer);
    const pPos = pIdx + 1;
    r.finishPos = pPos;
    const startPos = (r.startSlot ?? r.gridSlot) + 1;
    const deltaPos = startPos - pPos;
    const deltaTxt = deltaPos > 0 ? `▲${deltaPos} POS` : deltaPos < 0 ? `▼${Math.abs(deltaPos)} POS` : '— HELD';
    const bestShown = Number.isFinite(bestRaceLap) ? bestRaceLap : t.bestLap;
    const bestStr = Number.isFinite(bestShown) ? this._formatLap(bestShown) : '--:--.---';

    if (!this._isShotPreview && !this.championship.active) {
      profileStore.recordCompletedRace({
        trackId: this.trackId,
        trackName: this.track.name,
        handling: this.physics.setup.handling,
        sessionType: this.sessionMode || 'race',
        aiLevel: this.ai.difficulty || 'club',
        laps: r.totalLaps,
        startPos,
        finishPos: pPos,
        totalTime: playerTotalTime,
        fastestLap: Number.isFinite(bestShown) ? bestShown : null,
        bestSectors: [
          Number.isFinite(bestS1) ? bestS1 : null,
          Number.isFinite(bestS2) ? bestS2 : null,
          Number.isFinite(bestS3) ? bestS3 : null,
        ],
        theoreticalBest: Number.isFinite(theoBest) ? theoBest : null,
        speedTrapKmh: Math.round(r.maxSpeedKmh || this.physics.speedKmh || 0),
        pitStops: this.pit.stops || 0,
        stints: r.stints && r.stints.length ? r.stints.slice() : [this.physics.setup.compound || 'soft'],
        penaltySec: penSec,
        trackLimits: r.trackLimitWarnings || 0,
        contacts: r.contactCount || 0,
        weather: this._currentWeather || 'golden',
        livery: this._sharedLivery() || 'brasil',
        lapTimes: laps.map((lr) => lr.time || 0),
      });
    }

    const badge = document.getElementById('res-pos-badge');
    if (badge) {
      badge.textContent = `P${pPos}`;
      badge.className = `res-pos-badge mono${pPos === 1 ? ' gold' : pPos === 2 ? ' silver' : pPos === 3 ? ' bronze' : ''}`;
    }
    const hl = document.getElementById('res-headline');
    if (hl) {
      hl.textContent = pPos === 1 ? `VICTORY AT ${this.track.shortName}!` : pPos <= 3 ? `PODIUM FINISH — P${pPos}!` : `FINISHED P${pPos} / 10`;
    }
    const sub = document.getElementById('res-sub');
    if (sub) {
      const diffName = (AI_DIFFICULTY[this.ai.difficulty]?.name || this.ai.difficulty).toUpperCase();
      const penTag = penSec > 0
        ? (ruleViolation ? ` (+${penSec}s PEN • 2-COMP RULE)` : ` (+${penSec}s PEN)`)
        : '';
      sub.textContent = `${r.totalLaps} LAPS • ${diffName} AI • ${this._formatLap(playerTotalTime)}${penTag} • BEST ${bestStr} • P${startPos} → P${pPos} (${deltaTxt})`;
    }

    // 1. 6-Card Official F1 Race Summary KPI Strip
    const strip = document.getElementById('res-summary-strip');
    if (strip) {
      const stints = (r.stints && r.stints.length ? r.stints : [this.physics.setup.compound || 'soft'])
        .map((c) => {
          const l = (COMPOUNDS[c]?.id || 'soft')[0].toUpperCase();
          return `<span class="res-comp sm ${c}">${l}</span>`;
        })
        .join('<span class="res-stint-arr">→</span>');
      const stops = this.pit.stops || 0;
      const lastPitDur = r.pitLog && r.pitLog.length ? ` • ${r.pitLog.map((x) => `${x.duration.toFixed(1)}s`).join('/')}` : '';
      const warns = r.trackLimitWarnings || 0;
      const penCls = penSec > 0 ? ' is-pen' : warns >= 3 ? ' is-warn' : ' is-clean';
      const penVal = penSec > 0 ? `+${penSec.toFixed(1)}s` : 'NONE';
      const penSub = warns === 0 ? 'CLEAN RACE' : warns === 3 ? 'B&W FLAG (3/3)' : `${warns} TL WARN${warns > 1 ? 'S' : ''}`;
      const peakKmh = Math.round(r.maxSpeedKmh || this.physics.speedKmh || 0);
      const lifePct = Math.round((1 - (this.physics.avgTireWear || 0)) * 100);
      const contacts = r.contactCount || 0;
      const forcedTxt = r.forcedWideCount > 0 ? ` • ${r.forcedWideCount} EXON.` : '';
      const rawTimeSub = penSec > 0 ? `TRACK ${this._formatLap(r.finishTime)}` : `P${startPos} → P${pPos} (${deltaTxt})`;
      const theoSub = Number.isFinite(theoBest) ? `OPT ${this._formatLap(theoBest)}` : (bestRaceLapNum ? `SET ON LAP ${bestRaceLapNum}` : '—');

      strip.innerHTML =
        `<div class="res-kpi">` +
          `<span class="res-kpi-lbl">TOTAL TIME</span>` +
          `<span class="res-kpi-val mono">${this._formatLap(playerTotalTime)}</span>` +
          `<span class="res-kpi-sub mono">${rawTimeSub}</span>` +
        `</div>` +
        `<div class="res-kpi is-purple">` +
          `<span class="res-kpi-lbl">FASTEST LAP${bestRaceLapNum ? ` • L${bestRaceLapNum}` : ''}</span>` +
          `<span class="res-kpi-val mono">${bestStr}</span>` +
          `<span class="res-kpi-sub mono">${theoSub}</span>` +
        `</div>` +
        `<div class="res-kpi">` +
          `<span class="res-kpi-lbl">PIT STOPS • STINTS</span>` +
          `<span class="res-kpi-val mono">${stops} STOP${stops === 1 ? '' : 'S'}${lastPitDur}</span>` +
          `<span class="res-kpi-sub res-stint-row">${stints}</span>` +
        `</div>` +
        `<div class="res-kpi${penCls}">` +
          `<span class="res-kpi-lbl">PENALTIES</span>` +
          `<span class="res-kpi-val mono">${penVal}</span>` +
          `<span class="res-kpi-sub mono">${penSub}</span>` +
        `</div>` +
        `<div class="res-kpi">` +
          `<span class="res-kpi-lbl">SPEED TRAP • START</span>` +
          `<span class="res-kpi-val mono">${peakKmh} <small>KM/H</small></span>` +
          `<span class="res-kpi-sub mono">${r.launchLabel || 'NORMAL'}${r.launchRpm ? ` (${r.launchRpm.toLocaleString()})` : ''}</span>` +
        `</div>` +
        `<div class="res-kpi">` +
          `<span class="res-kpi-lbl">CONTACTS • TYRES</span>` +
          `<span class="res-kpi-val mono">${contacts} <small>INC</small> • ${lifePct}%</span>` +
          `<span class="res-kpi-sub mono">${contacts === 0 ? 'NO CONTACT' : `${contacts} CAR RUB${contacts > 1 ? 'S' : ''}${forcedTxt}`}</span>` +
        `</div>`;
    }

    // 2. Left Column: Official F1 Classification (P1–P10)
    const winTime = entries[0].time;
    const tbl = document.getElementById('res-table');
    if (tbl) {
      const header = `<div class="res-row header"><span>POS</span><span></span><span>DRV</span><span>TEAM</span><span>TYR</span><span style="text-align:center">PIT</span><span style="text-align:right">TIME / GAP</span></div>`;
      const rows = entries.map((e, i) => {
        const letter = (COMPOUNDS[e.compound]?.id || 'soft')[0].toUpperCase();
        const gapStr = i === 0 ? this._formatLap(e.time) : `+${(e.time - winTime).toFixed(3)}s`;
        const penBadge = e.penaltySec > 0 ? `<span class="res-tag pen">+${e.penaltySec}s</span>` : '';
        const hBadge = e.handlingTag ? `<span class="st-hbadge mono">${escapeHtml(e.handlingTag)}</span>` : '';
        return `<div class="res-row${e.isPlayer ? ' player' : ''}">` +
          `<span class="mono">P${i + 1}</span>` +
          `<span class="res-dot" style="background:${escapeHtml(e.dotColor)}"></span>` +
          `<span class="res-code">${escapeHtml(e.code)}${hBadge}</span>` +
          `<span class="res-team">${escapeHtml(e.team)}${penBadge}</span>` +
          `<span class="res-comp ${escapeHtml(e.compound)}">${letter}</span>` +
          `<span class="res-pit-cnt mono">${e.stops > 0 ? e.stops : '—'}</span>` +
          `<span class="res-gap mono">${gapStr}</span>` +
          `</div>`;
      }).join('');
      tbl.innerHTML = header + rows;
    }

    // 3. Right Column: Official F1 Lap Times & Sectors Board (S1 / S2 / S3 color-coded Purple / Green / Yellow!)
    const fmtSec = (v) => (Number.isFinite(v) && v > 0 ? v.toFixed(3) : '—');
    const lapsMeta = document.getElementById('res-laps-meta');
    if (lapsMeta) {
      lapsMeta.textContent = `${laps.length} / ${r.totalLaps} RECORDED`;
    }
    const lapsBoard = document.getElementById('res-laps-board');
    if (lapsBoard) {
      const lHeader =
        `<div class="res-lap-row header">` +
          `<span>LAP</span><span>TYR</span><span>S1</span><span>S2</span><span>S3</span><span>LAP TIME</span><span style="text-align:right">DELTA / NOTE</span>` +
        `</div>`;
      if (laps.length === 0) {
        lapsBoard.innerHTML = lHeader + `<div class="res-lap-empty mono">No complete lap sectors recorded.</div>`;
      } else {
        let runS1 = Infinity;
        let runS2 = Infinity;
        let runS3 = Infinity;
        let runLap = Infinity;
        const lRows = laps.map((lr) => {
          const isBestLap = lr.lap === bestRaceLapNum && Number.isFinite(bestRaceLap);
          const s1Cls = lr.s1 <= 0 ? '' : Math.abs(lr.s1 - bestS1) < 1e-4 ? 'sec-purple' : lr.s1 < runS1 ? 'sec-green' : 'sec-yellow';
          const s2Cls = lr.s2 <= 0 ? '' : Math.abs(lr.s2 - bestS2) < 1e-4 ? 'sec-purple' : lr.s2 < runS2 ? 'sec-green' : 'sec-yellow';
          const s3Cls = lr.s3 <= 0 ? '' : Math.abs(lr.s3 - bestS3) < 1e-4 ? 'sec-purple' : lr.s3 < runS3 ? 'sec-green' : 'sec-yellow';
          const lapCls = isBestLap ? 'sec-purple' : lr.time < runLap ? 'sec-green' : '';
          if (lr.s1 > 0 && lr.s1 < runS1) runS1 = lr.s1;
          if (lr.s2 > 0 && lr.s2 < runS2) runS2 = lr.s2;
          if (lr.s3 > 0 && lr.s3 < runS3) runS3 = lr.s3;
          if (lr.time > 0 && lr.time < runLap) runLap = lr.time;

          const compLetter = (COMPOUNDS[lr.compound]?.id || 'soft')[0].toUpperCase();
          const tags = [];
          if (isBestLap) tags.push('<span class="res-tag fl">FL</span>');
          if (lr.pitted) {
            const toL = lr.pitTo ? lr.pitTo[0].toUpperCase() : '';
            tags.push(`<span class="res-tag pit">PIT${toL ? `→${toL}` : ''}</span>`);
          }
          if (lr.penaltyAdded > 0) tags.push(`<span class="res-tag pen">+${lr.penaltyAdded}s</span>`);
          else if (lr.warnings > 0) tags.push(`<span class="res-tag warn">TL×${lr.warnings}</span>`);
          if (!lr.valid) tags.push('<span class="res-tag pen">INV</span>');

          const deltaStr = isBestLap
            ? ''
            : Number.isFinite(bestRaceLap)
              ? `<span class="res-lap-delta mono">+${(lr.time - bestRaceLap).toFixed(2)}</span>`
              : '';
          const noteHtml = tags.length ? `${tags.join('')}${deltaStr}` : (deltaStr || '—');

          return `<div class="res-lap-row${isBestLap ? ' best-lap' : ''}${lr.pitted ? ' pit-lap' : ''}">` +
            `<span class="mono res-lap-num">L${lr.lap}</span>` +
            `<span class="res-comp sm ${lr.compound}">${compLetter}</span>` +
            `<span class="mono ${s1Cls}">${fmtSec(lr.s1)}</span>` +
            `<span class="mono ${s2Cls}">${fmtSec(lr.s2)}</span>` +
            `<span class="mono ${s3Cls}">${fmtSec(lr.s3)}</span>` +
            `<span class="mono res-lap-time ${lapCls}">${this._formatLap(lr.time)}</span>` +
            `<span class="res-lap-note">${noteHtml}</span>` +
          `</div>`;
        }).join('');

        const optRow = Number.isFinite(theoBest)
          ? `<div class="res-lap-row opt-row">` +
              `<span class="mono">OPT</span>` +
              `<span class="mono" style="color:#c084fc">★</span>` +
              `<span class="mono sec-purple">${fmtSec(bestS1)}</span>` +
              `<span class="mono sec-purple">${fmtSec(bestS2)}</span>` +
              `<span class="mono sec-purple">${fmtSec(bestS3)}</span>` +
              `<span class="mono res-lap-time sec-purple">${this._formatLap(theoBest)}</span>` +
              `<span class="res-lap-note mono" style="color:#d8b4fe">THEOR. BEST</span>` +
            `</div>`
          : '';
        lapsBoard.innerHTML = lHeader + `<div class="res-laps-scroll">${lRows}</div>` + optRow;
      }
    }

    // 4. Stewards, Pit Stops & Race Events Log Strip
    const evEl = document.getElementById('res-events');
    if (evEl) {
      const evs = Array.isArray(r.events) ? r.events : [];
      if (evs.length === 0) {
        evEl.innerHTML = `<span class="res-ev-lbl">RACE LOG</span><span class="res-ev-chip good mono">✓ CLEAN RACE — NO STEWARDS PENALTIES OR PIT EVENTS</span>`;
      } else {
        const chips = evs
          .slice(0, 12)
          .map((ev) => `<span class="res-ev-chip ${ev.kind || 'info'} mono"><strong>L${ev.lap}</strong> ${ev.text}</span>`)
          .join('');
        evEl.innerHTML = `<span class="res-ev-lbl">RACE LOG</span><div class="res-ev-list">${chips}</div>`;
      }
    }

    if (this._mpActive) {
      // Multiplayer-only podium ceremony with driver pictures & 6-second auto-return to the Multiplayer Room!
      this._showMultiplayerPodium(entries, { totalLaps: r.totalLaps });
    } else {
      document.getElementById('race-results')?.classList.remove('hidden');
    }
  }

  cycleCamera() {
    this.customCamera = null;
    this.camIndex = (this.camIndex + 1) % CAMERA_MODES.length;
    this.hud.showToast(`CAMERA: ${CAMERA_MODES[this.camIndex]}`, 1.2);
  }

  resetOnTrack() {
    if (this.quali.autoDrive) return;
    if (this.pit.phase !== 'none' || this.race.inPitLane) {
      this._resetPitState();
    }
    this.physics.resetAtS(this.physics.trackS, 0, 0);
    if (!this.race.isRace) this.physics.damage.repair(); // in a race, repairs are made in the pits
    this.vfx.resetMarks();
    this.camSmoothYaw = this.physics.yaw;
    this.timing.lastTrackS = this.physics.trackS;
    this.hud.hideSplit();
    this.hud.showToast('CAR RESET ON TRACK', 1.2);
  }

  _syncTimingAfterJump(newS) {
    this.lapLab?.reset();
    const t = this.timing;
    if (this.race) this.race.excursion = null;
    this.hud.hideSplit();
    t.lastTrackS = newS;
    t.lapTime = 0;
    t.sectorStartTime = 0;
    t.sectorsHit = 0;
    const secs = this.track.sectors;
    t.currentSector = newS < secs[0].end ? 0 : newS < secs[1].end ? 1 : 2;
    t.curSplitsByS.fill(0);
    t.liveDelta = NaN;
  }

  _updateRacingLineVisuals(dt = 0.016, instant = false, phys = this.physics) {
    if (!this.updateRacingLineWorld || this.racingLineMode === 'off' || !phys) return;
    const compKey = phys.setup?.compound || this.physics?.setup?.compound || 'medium';
    const compoundMu = (COMPOUNDS[compKey]?.peakMu ?? 1.97) *
      (1 - this._rainAmount * (rainTyre(compKey) ? 0.18 : 0.58));
    const tireWear = Number.isFinite(phys.maxTireWear) ? phys.maxTireWear : (this.physics?.maxTireWear ?? 0);
    const forceStatic = !this.started || (this.race?.isRace && this.race?.phase === 'lights' && !this.replay?.active);
    this.updateRacingLineWorld(phys.trackS ?? 0, phys.speed ?? 0, dt, {
      vLong: phys.vLong ?? phys.speed ?? 0,
      compoundMu,
      tireWear,
      instant,
      forceStatic,
    });
  }

  _applyRacingLineMode(mode, notify = false, persist = true) {
    const valid = mode === 'corners' || mode === 'full' ? mode : 'off';
    this.racingLineMode = valid;
    if (this.setRacingLineWorldMode) this.setRacingLineWorldMode(valid);
    if (valid !== 'off') this._updateRacingLineVisuals(0.016, true);
    this._syncPillGroup('setup-line', valid);
    const btn = document.getElementById('btn-line');
    if (btn) {
      btn.classList.toggle('active', valid !== 'off');
      btn.textContent = valid === 'full' ? 'LINE: ON' : valid === 'corners' ? 'LINE: CRN' : 'LINE';
    }
    if (persist) {
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem('interlagos_racing_line_v1', valid);
        }
      } catch (_e) {
        // ignore storage errors
      }
      this._scheduleCloudSettings();
    }
    if (notify) {
      const labels = { off: 'RACING LINE: OFF', corners: 'RACING LINE: CORNERS ONLY', full: 'RACING LINE: FULL LAP' };
      this.hud.showToast(labels[valid], 1.4);
    }
  }

  _setSetupDrawerOpen(open) {
    const drawer = document.getElementById('setup-drawer');
    const overlay = document.getElementById('title-overlay');
    const menuBtn = document.getElementById('btn-menu-setup');
    const wasOpen = drawer ? !drawer.classList.contains('hidden') : false;
    const isOpen = Boolean(open);
    this._garageOpen = isOpen;
    if (drawer) drawer.classList.toggle('hidden', !isOpen);
    if (overlay) overlay.classList.toggle('drawer-open', isOpen);
    if (menuBtn) {
      menuBtn.classList.toggle('active', isOpen);
      menuBtn.textContent = isOpen ? 'CLOSE GARAGE' : 'GARAGE';
    }
    const rpBtn = document.getElementById('btn-garage-replay');
    if (rpBtn) rpBtn.classList.toggle('hidden', !this.started);
    if (isOpen) {
      this._updateGarageBlueprint?.();
      if (!wasOpen) {
        this._garageFreezeDirty = false;
        this.keys.clear();
        if (this.started && !this.menuOpen && !this.replay?.active && !this.paused) {
          this._pausedBySetup = true;
          this.paused = true;
          this.audio.setPaused(true);
        } else if (this.replay?.active && this.replay.playing) {
          this._replayPausedBySetup = true;
          this.replay.playing = false;
          this.audio.setPaused(true);
        }
      }
    } else if (wasOpen) {
      this._garageFreezeDirty = false;
      this.lastFrameMs = performance.now();
      this.accumulator = 0;
      if (this._pausedBySetup) {
        this._pausedBySetup = false;
        if (this.started && !this.menuOpen && !this.replay?.active) {
          this.paused = false;
          this.audio.setPaused(false);
        }
      }
      if (this._replayPausedBySetup) {
        this._replayPausedBySetup = false;
        if (this.replay?.active) {
          this.replay.playing = true;
          this.audio.setPaused(false);
        }
      }
    }
    this._syncGaragePreview?.();
  }

  _syncGaragePreview() {
    const drawer = document.getElementById('setup-drawer');
    const isOpen = Boolean(drawer && !drawer.classList.contains('hidden'));
    const tab = this._garageActiveTab || 'car';
    const studioMode = isOpen && (tab === 'livery' || tab === 'helmet') ? tab : null;
    const wasStudio = Boolean(this.garagePreview?.isActive());
    if (drawer) drawer.classList.toggle('is-studio-tab', Boolean(studioMode));
    if (studioMode) {
      this.garagePreview?.activate(studioMode);
      if (studioMode === 'livery') {
        const livVal = (this._currentLivery === 'custom' && this._activeCustomId)
          ? `custom:${this._activeCustomId}`
          : (this._currentLivery || 'silver');
        this._updateLiveryStageMeta?.(livVal);
        this._liveryCarousel?.syncToValue(livVal, true);
      } else {
        const hlmVal = (this._currentHelmet === 'custom' && this._activeCustomHelmetId)
          ? `custom:${this._activeCustomHelmetId}`
          : (this._currentHelmet || 'team');
        this._syncHelmetStageMeta?.(hlmVal);
        this._helmetCarousel?.syncToValue(hlmVal, true);
      }
      if (this._shadersReady) this.garagePreview?.render(0);
    } else {
      this.garagePreview?.deactivate();
      // Returning from a blank-canvas studio tab to a regular Garage tab: redraw one frozen background frame
      if (isOpen && wasStudio) this._garageFreezeDirty = true;
    }
  }

  _initGarageHub() {
    this.graphics.bind(this);
    this.frameAdvice = bindFrameAdvice(this);
    const order = ['car', 'assists', 'livery', 'helmet', 'audio', 'graphics'];
    this.garagePreview?.attachCanvas('livery', document.getElementById('garage-livery-canvas'), document.getElementById('g-liv-views'));
    this.garagePreview?.attachCanvas('helmet', document.getElementById('garage-helmet-canvas'), document.getElementById('g-hlm-views'));

    const switchTab = (tab) => {
      const valid = order.includes(tab) ? tab : 'car';
      // (a mouse click has already made the sound and marked nothing yet; the number keys come straight here)
      const viaKey = !document.querySelector('#garage-tabs .g-tab:hover');
      if (viaKey && this._garageActiveTab && this._garageActiveTab !== valid && !document.getElementById('setup-drawer')?.classList.contains('hidden')) playTabClick();
      this._garageActiveTab = valid;
      document.querySelectorAll('#garage-tabs .g-tab').forEach((b) => {
        const active = b.dataset.gtab === valid;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
        if (active) b.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      });
      for (const id of order) {
        document.getElementById(`g-pane-${id}`)?.classList.toggle('hidden', id !== valid);
      }
      if (valid === 'car') this._updateGarageBlueprint();
      if (valid === 'graphics') this.graphics.sync(this);
      this._syncGaragePreview();
    };
    this._switchGarageTab = switchTab;

    document.querySelectorAll('#garage-tabs .g-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.gtab));
    });

    const overlay = document.getElementById('setup-drawer');
    // Mount outside #game-stage (which uses a 16:9 transform containing block) so the Garage fills the full browser viewport
    if (overlay && overlay.parentElement !== document.body) {
      document.body.appendChild(overlay);
    }
    overlay?.addEventListener('click', (ev) => {
      if (ev.target === overlay) this._setSetupDrawerOpen(false);
    });
    document.getElementById('btn-garage-done')?.addEventListener('click', () => {
      this._setSetupDrawerOpen(false);
    });
    document.getElementById('btn-garage-profile')?.addEventListener('click', () => {
      this._setSetupDrawerOpen(false);
      this._openProfileModal('history');
    });
    document.getElementById('btn-garage-driver-card')?.addEventListener('click', () => {
      this._setSetupDrawerOpen(false);
      this._openProfileModal('driver');
    });
    document.getElementById('btn-garage-replay')?.addEventListener('click', () => {
      if (this.started) {
        this._setSetupDrawerOpen(false);
        this.enterReplay({ fromPause: this.menuOpen });
      }
    });

    // Number keys 1-6 quickly switch Garage Setup Hub tabs while open
    window.addEventListener('keydown', (ev) => {
      if (!overlay || overlay.classList.contains('hidden')) return;
      if (ev.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(ev.target.tagName)) return;
      const idx = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6'].indexOf(ev.code);
      if (idx >= 0) {
        ev.preventDefault();
        switchTab(order[idx]);
      }
    });

    // Hover/focus highlighting between Car Setup sliders & interactive SVG car zones
    const zoneLabels = {
      wing: 'FRONT WING AERO',
      brakes: 'BRAKE BIAS',
      arb: 'ANTI-ROLL BAR',
      diff: 'REAR DIFFERENTIAL',
    };
    const setLitZone = (zone) => {
      document.querySelectorAll('.g-sliders-card .g-sl').forEach((row) => {
        row.classList.toggle('is-active', Boolean(zone) && row.dataset.zone === zone);
      });
      for (const z of ['wing', 'brakes', 'arb', 'diff']) {
        document.getElementById(`gcar-zone-${z}`)?.classList.toggle('is-lit', zone === z);
      }
      const badge = document.getElementById('gcar-zone-badge');
      if (badge) badge.textContent = zone ? zoneLabels[zone] : this._garageBalShort || 'BALANCED';
    };
    document.querySelectorAll('.g-sliders-card .g-sl').forEach((row) => {
      const z = row.dataset.zone;
      row.addEventListener('mouseenter', () => setLitZone(z));
      row.addEventListener('mouseleave', () => setLitZone(null));
      const inp = row.querySelector('input');
      inp?.addEventListener('focus', () => setLitZone(z));
      inp?.addEventListener('blur', () => setLitZone(null));
      inp?.addEventListener('input', () => this._updateGarageBlueprint());
    });
    this._updateGarageBlueprint();
  }

  _updateGarageBlueprint() {
    const s = this.physics?.setup;
    if (!s) return;
    const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    setTxt('gcar-t-wing', `${s.frontWingPct}%`);
    setTxt('gcar-t-brk', `${s.brakeBiasPct}%`);
    setTxt('gcar-t-arb', `${s.arbFrontPct}%`);
    setTxt('gcar-t-diff', `${s.diffLockPct}%`);

    // Tint SVG body to match active constructor livery
    const liveryColors = { brasil: '#0d6e43', crimson: '#c80815', papaya: '#f97316', silver: '#00d2be', cobalt: '#1e3a8a', sauber: '#f50537', bulls: '#1736d6', fia2026: '#062666' };
    const bodyEl = document.getElementById('gcar-body');
    if (bodyEl) bodyEl.setAttribute('fill', liveryColors[this._currentLivery] || '#0d6e43');

    // Tint 4 tire sidewall rings to match active Pirelli compound
    const compColors = { soft: '#ef4444', medium: '#facc15', hard: '#f8fafc', intermediate: '#22c55e', wet: '#278aff' };
    const cHex = compColors[s.compound] || '#ef4444';
    document.querySelectorAll('#gcar-tires .gcar-tire').forEach((el) => el.setAttribute('stroke', cHex));

    // Calculate live net balance score (-1 = strong understeer, 0 = neutral, +1 = sharp oversteer)
    const fwN = (s.frontWingPct - 44) / 8;     // + = more front bite (oversteer)
    const bbN = -(s.brakeBiasPct - 57) / 7;    // lower front bias = looser entry (oversteer)
    const arbN = -(s.arbFrontPct - 50) / 15;   // softer front ARB = sharper rotation (oversteer)
    const diffN = (s.diffLockPct - 60) / 35;   // higher lock = more exit snap (oversteer)
    const score = Math.max(-1, Math.min(1, fwN * 0.44 + arbN * 0.24 + bbN * 0.18 + diffN * 0.14));
    const pct = Math.round(50 + score * 44);
    const pin = document.getElementById('gcar-bal-pin');
    if (pin) pin.style.left = `${pct}%`;

    const shortLbl = score < -0.35 ? 'UNDERSTEER' : score < -0.12 ? 'STABLE' : score <= 0.12 ? 'BALANCED' : score <= 0.35 ? 'AGILE' : 'OVERSTEER';
    const fullLbl = score < -0.35 ? 'UNDERSTEER • VERY STABLE' : score < -0.12 ? 'SLIGHT UNDERSTEER • PLANTED' : score <= 0.12 ? 'NEUTRAL • BALANCED' : score <= 0.35 ? 'POINTY • AGILE ROTATION' : 'OVERSTEER • AGGRESSIVE';
    this._garageBalShort = shortLbl;
    setTxt('gcar-bal-text', fullLbl);
    const badge = document.getElementById('gcar-zone-badge');
    if (badge && !document.querySelector('.g-sliders-card .g-sl.is-active')) {
      badge.textContent = shortLbl;
    }
  }

  _setGhostEnabled(enabled, announce = false) {
    this.ghostEnabled = Boolean(enabled);
    this._syncPillGroup('setup-ghost', this.ghostEnabled ? 'on' : 'off');
    try { localStorage.setItem('interlagos_ghost_enabled_v1', this.ghostEnabled ? '1' : '0'); } catch {}
    this._scheduleCloudSettings();
    if (!this.ghostEnabled && this.ghost) {
      this.ghost.hide();
    }
    if (announce && this.hud) {
      this.hud.showToast(this.ghostEnabled ? 'GHOST CAR: ON (LAP 2+)' : 'GHOST CAR: OFF', 1.4);
    }
  }

  _setRadarMode(mode, announce = false) {
    const valid = mode === 'off' || mode === 'on' ? mode : 'auto';
    this.radarMode = valid;
    this._syncPillGroup('setup-radar', valid);
    try { localStorage.setItem('interlagos_radar_mode_v1', valid); } catch {}
    this._scheduleCloudSettings();
    if (this.hud) {
      this.hud.setRadarMode(valid);
      if (announce) {
        const lbl = valid === 'on' ? 'WIDE (34M)' : valid === 'off' ? 'OFF' : 'AUTO (24M)';
        this.hud.showToast(`PROXIMITY ARROWS: ${lbl}`, 1.4);
      }
    }
  }

  _syncSetupSlidersFromPhysics() {
    const s = this.physics.setup;
    const pairs = [
      ['sl-frontwing', 'val-frontwing', s.frontWingPct],
      ['sl-brakebias', 'val-brakebias', s.brakeBiasPct],
      ['sl-arb', 'val-arb', s.arbFrontPct],
      ['sl-diff', 'val-diff', s.diffLockPct],
      ['sl-steersens', 'val-steersens', s.steerSensPct ?? 100],
    ];
    for (const [slId, lbId, val] of pairs) {
      const sl = document.getElementById(slId);
      const lb = document.getElementById(lbId);
      if (sl) sl.value = String(val);
      if (lb) lb.textContent = `${val}%`;
    }
  }

  /** Marks the preset the car is on. Sliders moved away from all three: none is marked, and the menu says "Custom". */
  _syncPresetUI() {
    const s = this.physics.setup;
    const keys = ['frontWingPct', 'brakeBiasPct', 'arbFrontPct', 'diffLockPct'];
    const on = Object.keys(SETUP_PRESETS).find((id) => keys.every((k) => SETUP_PRESETS[id][k] === s[k])) || '';
    for (const id of PRESET_ROWS) this._syncPillGroup(id, on);
    document.getElementById('menu-preset-custom')?.classList.toggle('hidden', Boolean(on));
  }

  _saveSetupToStorage() {
    this._syncPresetUI();
    const s = this.physics.setup;
    try {
      localStorage.setItem('interlagos_setup_v1', JSON.stringify({
        frontWingPct: s.frontWingPct,
        brakeBiasPct: s.brakeBiasPct,
        arbFrontPct: s.arbFrontPct,
        diffLockPct: s.diffLockPct,
        steerSensPct: s.steerSensPct ?? 100,
        tcLevel: s.tcLevel,
        absLevel: s.absLevel,
        gearbox: s.gearbox,
      }));
    } catch {}
    this._scheduleCloudSettings();
  }

  _loadSetupFromStorage() {
    try {
      const raw = localStorage.getItem('interlagos_setup_v1');
      if (!raw) return;
      const d = JSON.parse(raw);
      const s = this.physics.setup;
      if (Number.isFinite(d.frontWingPct)) s.frontWingPct = Math.max(36, Math.min(52, d.frontWingPct));
      if (Number.isFinite(d.brakeBiasPct)) s.brakeBiasPct = Math.max(50, Math.min(64, d.brakeBiasPct));
      if (Number.isFinite(d.arbFrontPct)) s.arbFrontPct = Math.max(35, Math.min(65, d.arbFrontPct));
      if (Number.isFinite(d.diffLockPct)) s.diffLockPct = Math.max(40, Math.min(95, d.diffLockPct));
      if (Number.isFinite(d.steerSensPct)) s.steerSensPct = Math.max(40, Math.min(180, d.steerSensPct));
      if ([0, 1, 2].includes(d.tcLevel)) s.tcLevel = d.tcLevel;
      if ([0, 1].includes(d.absLevel)) s.absLevel = d.absLevel;
      if (d.gearbox === 'hybrid' || d.gearbox === 'manual') s.gearbox = d.gearbox;
      this._syncSetupSlidersFromPhysics();
      this._syncPillGroup('setup-tc', s.tcLevel);
      this._syncPillGroup('setup-abs', s.absLevel);
      this._syncPillGroup('setup-gearbox', s.gearbox);
    } catch {}
  }

  _pbKey(handling = this.physics.setup.handling, trackId = this.trackId) {
    const mode = handling === 'pro' ? 'pro' : 'simfun';
    const tid = trackId || 'interlagos';
    return tid === 'interlagos' ? `interlagos_pb_${mode}_v1` : `f1_pb_${tid}_${mode}_v1`;
  }

  _snapshotCarSetup() {
    const s = this.physics.setup;
    return {
      frontWingPct: s.frontWingPct,
      brakeBiasPct: s.brakeBiasPct,
      arbFrontPct: s.arbFrontPct,
      diffLockPct: s.diffLockPct,
      compound: s.compound || 'soft',
      tcLevel: s.tcLevel,
      absLevel: s.absLevel,
      gearbox: s.gearbox,
      weather: this._currentWeather || 'sunny',
    };
  }

  applyLeaderboardSetup(setup) {
    if (!setup || typeof setup !== 'object') return false;
    const s = this.physics.setup;
    if (Number.isFinite(setup.frontWingPct)) s.frontWingPct = Math.max(36, Math.min(52, Math.round(setup.frontWingPct)));
    if (Number.isFinite(setup.brakeBiasPct)) s.brakeBiasPct = Math.max(50, Math.min(64, Math.round(setup.brakeBiasPct)));
    if (Number.isFinite(setup.arbFrontPct)) s.arbFrontPct = Math.max(35, Math.min(65, Math.round(setup.arbFrontPct)));
    if (Number.isFinite(setup.diffLockPct)) s.diffLockPct = Math.max(40, Math.min(95, Math.round(setup.diffLockPct)));
    if (typeof setup.compound === 'string' && COMPOUNDS[setup.compound]) {
      s.compound = setup.compound;
      this.physics.resetTires(this._blanketTemp());
      this.carModel.setCompound(setup.compound);
      this._syncPillGroup('menu-compound', setup.compound);
      this._syncPillGroup('setup-compound', setup.compound);
    }
    if ([0, 1, 2].includes(setup.tcLevel)) {
      s.tcLevel = setup.tcLevel;
      this._syncPillGroup('setup-tc', s.tcLevel);
    }
    if ([0, 1].includes(setup.absLevel)) {
      s.absLevel = setup.absLevel;
      this._syncPillGroup('setup-abs', s.absLevel);
    }
    if (setup.gearbox === 'hybrid' || setup.gearbox === 'manual') {
      s.gearbox = setup.gearbox;
      this._syncPillGroup('setup-gearbox', s.gearbox);
    }
    this._syncSetupSlidersFromPhysics();
    this._saveSetupToStorage();
    this._updateGarageBlueprint?.();
    this.hud?.showToast('LEADERBOARD SETUP APPLIED', 1.8);
    return true;
  }

  _savePersonalBest() {
    const t = this.timing;
    if (!Number.isFinite(t.bestLap) || t.bestLap > 240) return;
    try {
      const lapTrace = this.lapLab?.best?.points?.length >= 2
        ? this.lapLab.best.points
        : (this.lapLab?.last?.valid && this.lapLab.last.points?.length >= 2 ? this.lapLab.last.points : null);
      const payload = {
        bestLap: Math.round(t.bestLap * 1000) / 1000,
        bestSectors: t.bestSectors.map((v) => (Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null)),
        splits: t.bestSplitsByS ? Array.from(t.bestSplitsByS, (v) => Math.round(v * 100) / 100) : null,
        ghost: this.ghost.exportBestFrames(),
        setup: this._snapshotCarSetup(),
        lapTrace,
      };
      localStorage.setItem(this._pbKey(), JSON.stringify(payload));
      if (!this.championship.active) profileStore.saveTrackRecord(this.trackId, this.physics.setup.handling, payload);
    } catch {}
  }

  _loadPersonalBest(handling = this.physics.setup.handling) {
    const t = this.timing;
    t.bestLap = Infinity;
    t.bestSectors = [Infinity, Infinity, Infinity];
    t.bestSplitsByS = null;
    this.ghost.bestFrames = null;
    try {
      const raw = localStorage.getItem(this._pbKey(handling));
      if (!raw) return;
      const d = JSON.parse(raw);
      if (Number.isFinite(d.bestLap) && d.bestLap > 38 && d.bestLap < 240) {
        t.bestLap = d.bestLap;
        if (Array.isArray(d.bestSectors) && d.bestSectors.length === 3) {
          t.bestSectors = d.bestSectors.map((v) => (Number.isFinite(v) && v > 5 ? v : Infinity));
        }
        if (Array.isArray(d.splits) && d.splits.length === t.curSplitsByS.length) {
          t.bestSplitsByS = new Float32Array(d.splits);
        }
        if (Array.isArray(d.ghost)) {
          this.ghost.importBestFrames(d.ghost);
        }
      }
    } catch {}
  }

  _clearPersonalBest() {
    try { localStorage.removeItem(this._pbKey()); } catch {}
    profileStore.clearTrackRecord(this.trackId, this.physics.setup.handling);
    this.timing.bestLap = Infinity;
    this.timing.bestSectors = [Infinity, Infinity, Infinity];
    this.timing.bestSplitsByS = null;
    this.ghost.bestFrames = null;
    this.hud.showToast('SAVED PERSONAL BEST & GHOST CLEARED', 1.8);
  }

  _escapeHtml(str) {
    return String(str ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }

  _collectAllSettings() {
    const s = this.physics.setup;
    return {
      handling: s.handling === 'pro' ? 'pro' : 'simfun',
      sessionMode: this.sessionMode || 'race',
      totalLaps: this.race?.totalLaps || 5,
      gridSlot: this.race?.gridSlot ?? 4,
      aiLevel: this.ai?.difficulty || 'club',
      weather: this._currentWeather || 'golden',
      livery: this._currentLivery || 'brasil',
      ...(this._customDesign ? { customDesign: encodeDesign(this._customDesign) } : {}),
      ...(this._customDesigns?.length ? { customDesigns: packDesignLibrary(this._customDesigns, { maxBytes: 420_000, activeId: this._activeCustomId }), activeDesignId: this._activeCustomId || '' } : {}),
      compound: s.compound || 'soft',
      racingLineMode: this.racingLineMode || 'off',
      tireWearRate: s.tireWearRate ?? 1,
      damage: this.damage?.choice || 'off',
      penalties: this.penaltyChoice || DEFAULT_PENALTIES,
      ghostEnabled: Boolean(this.ghostEnabled),
      radarMode: this.radarMode || 'auto',
      frontWingPct: s.frontWingPct,
      brakeBiasPct: s.brakeBiasPct,
      arbFrontPct: s.arbFrontPct,
      diffLockPct: s.diffLockPct,
      steerSensPct: s.steerSensPct ?? 100,
      tcLevel: s.tcLevel,
      absLevel: s.absLevel,
      gearbox: s.gearbox,
      engineSound: this.audio?.profile || 'deep',
      teamRadio: this.radio?.mode || 'on',
      radioChatter: this.radio?.chatter || 'med',
      audioVolumes: this.audio ? this.audio.getVolumes() : {},
    };
  }

  /** Everything back to how the game comes, here and in the account. Lap times, history, driver and car's look stay. */
  _resetAllSettings() {
    const d = { ...DEFAULT_SETTINGS, audioVolumes: { ...DEFAULT_AUDIO_MIX } };
    if (!this.started) Object.assign(d, { totalLaps: 5, gridSlot: 4, compound: 'soft' }); // not in the middle of a race
    this._applyCloudSettings(d);
    this.graphics.reset(this);
    this.resetAmbience();
    this._setListeningKeyAction(null);
    this.keyBindings.resetDefaults();
    this._syncKeybindUI();
    this.hud.setTireView('slim', true);
    this.hud.toggleMinimalMode(false);
    forgetWeather();
    this._useWeather(circuitWeather(this.trackId));
    this._updateGarageBlueprint();
    this._scheduleCloudSettings();
    this.hud.showToast('ALL SETTINGS ARE BACK TO DEFAULT', 2.4);
  }

  // ---------------------------------------------------------------- the player's own car design

  /** The livery other people are told about: a player's own design is only painted on their own screen for now. */
  _sharedLivery() {
    if (this._currentLivery !== 'custom') return this._currentLivery;
    return this._customDesign ? nearestLivery(this._customDesign, LIVERIES) : 'silver';
  }

  /**
   * In the player's own design, one rival is the team mate and wears it too (the same pictures: no extra cost).
   * Alone only: online, that car may be another player.
   */
  _dressTeamMate() {
    const mate = this.ai?.cars?.[TEAM_MATE];
    const spec = this.ai?.defaultSpecs?.[TEAM_MATE];
    if (!mate || !spec || mate.isRemote || mate.netControlled) return;
    const own = this._currentLivery === 'custom' && Boolean(this._customDesign);
    const wear = own ? 'custom' : spec.livery;
    if (mate.livery !== wear) {
      mate.livery = wear;
      mate.model.setLivery(wear);
    } else if (own) {
      mate.model.refreshCustomDesign();
    }
    mate.team = own ? (this._customDesign.name || spec.team) : spec.team;
    mate.dotColor = own ? liveryMark('custom') : spec.dotColor;
  }

  /** Updates the Garage livery carousel, Design Studio promo card, home swatches & helmet chip for saved custom designs. */
  _syncCustomDesignChrome() {
    const list = this._customDesigns || [];
    const active = list.find((e) => e.id === this._activeCustomId) || list[0] || null;
    const d = active?.design || this._customDesign || null;

    // Hide legacy single-slot placeholders (all saved designs now render as individual custom:<id> slots)
    for (const phId of ['setup-livery-custom', 'menu-livery-custom']) {
      document.getElementById(phId)?.classList.add('hidden');
    }

    // Render one card/swatch per saved custom design at the front of #setup-livery, #start-livery, and #menu-livery
    const track = document.getElementById('setup-livery');
    if (track) {
      track.querySelectorAll('.is-custom-slot').forEach((n) => n.remove());
      const anchor = track.firstElementChild;
      for (const entry of list) {
        const ed = entry.design;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pill g-liv-slide is-custom-slot';
        btn.dataset.val = `custom:${entry.id}`;
        btn.dataset.num = `#${ed.number || 7}`;
        btn.dataset.name = ed.name;
        btn.dataset.sub = 'YOUR DESIGN';
        const sw = document.createElement('div');
        sw.className = 'g-liv-swatch';
        sw.style.background = designSwatch(ed);
        const foot = document.createElement('div');
        foot.className = 'g-slide-foot';
        const strong = document.createElement('strong');
        strong.textContent = ed.name;
        const sub = document.createElement('span');
        sub.className = 'mono';
        sub.textContent = `#${ed.number || 7} • YOUR DESIGN`;
        foot.append(strong, sub);
        btn.append(sw, foot);
        track.insertBefore(btn, anchor);
      }
      if (this._currentLivery === 'custom' && active) {
        this._syncPillGroup('setup-livery', `custom:${active.id}`);
      }
    }

    const menuLivRow = document.getElementById('menu-livery');
    if (menuLivRow) {
      menuLivRow.querySelectorAll('.is-custom-slot').forEach((n) => n.remove());
      const anchor = menuLivRow.firstElementChild;
      for (const entry of list) {
        const ed = entry.design;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pill gm-yc-swatch is-custom-slot';
        btn.dataset.val = `custom:${entry.id}`;
        btn.title = ed.name;
        btn.setAttribute('aria-label', ed.name);
        btn.style.background = designSwatch(ed);
        menuLivRow.insertBefore(btn, anchor);
      }
      if (this._currentLivery === 'custom' && active) {
        this._syncPillGroup('menu-livery', `custom:${active.id}`);
      }
    }

    const savedRow = document.getElementById('g-studio-saved-row');
    const studioBtn = document.getElementById('btn-design-studio');
    const newBtn = document.getElementById('btn-design-studio-new');
    if (d && list.length) {
      const swatch = designSwatch(d);
      if (savedRow) {
        savedRow.classList.remove('hidden');
        document.getElementById('g-studio-saved-swatch').style.background = swatch;
        document.getElementById('g-studio-saved-name').textContent = d.name;
        const lbl = savedRow.querySelector('.g-studio-saved-lbl');
        if (lbl) lbl.textContent = list.length > 1 ? `ACTIVE · ${list.length} SAVED DESIGNS` : 'SAVED DESIGN';
      }
      if (studioBtn) studioBtn.textContent = 'EDIT IN DESIGN STUDIO →';
      if (newBtn) newBtn.classList.remove('hidden');
    } else {
      savedRow?.classList.add('hidden');
      if (studioBtn) studioBtn.textContent = 'OPEN DESIGN STUDIO →';
      newBtn?.classList.add('hidden');
    }

    // Render one helmet option per saved custom design right after "Team" in #menu-helmet and #setup-helmet
    const hlmBgOf = (hd) => `linear-gradient(160deg, ${hd.base} 0 44%, ${hd.a} 44% 62%, ${hd.b} 62% 76%, ${hd.base} 76%)`;
    const activeHlmVal = this._currentHelmet === 'custom' && this._activeCustomHelmetId
      ? `custom:${this._activeCustomHelmetId}`
      : (this._currentHelmet || 'team');

    const menuHlmRow = document.getElementById('menu-helmet');
    if (menuHlmRow) {
      menuHlmRow.querySelectorAll('.is-custom-slot').forEach((n) => n.remove());
      const teamBtn = menuHlmRow.querySelector('[data-val="team"]');
      const anchor = teamBtn ? teamBtn.nextSibling : menuHlmRow.firstElementChild;
      for (const entry of list) {
        const hd = helmetFromDesign(entry.design);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pill gm-yc-swatch gm-yc-helmet is-custom-slot';
        btn.dataset.val = `custom:${entry.id}`;
        btn.title = entry.design.name;
        btn.setAttribute('aria-label', entry.design.name);
        btn.style.background = hlmBgOf(hd);
        menuHlmRow.insertBefore(btn, anchor);
      }
      this._syncPillGroup('menu-helmet', activeHlmVal);
    }

    const setupHlmTrack = document.getElementById('setup-helmet');
    if (setupHlmTrack) {
      setupHlmTrack.querySelectorAll('.is-custom-slot').forEach((n) => n.remove());
      const teamBtn = setupHlmTrack.querySelector('[data-val="team"]');
      const anchor = teamBtn ? teamBtn.nextSibling : setupHlmTrack.firstElementChild;
      for (const entry of list) {
        const hd = helmetFromDesign(entry.design);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pill g-hlm-slide is-custom-slot';
        btn.dataset.val = `custom:${entry.id}`;
        btn.dataset.name = entry.design.name;
        btn.dataset.sub = 'YOUR OWN DESIGN';
        const sw = document.createElement('div');
        sw.className = 'g-hlm-swatch';
        sw.style.background = hlmBgOf(hd);
        const visor = document.createElement('span');
        visor.className = 'g-hlm-visor';
        visor.setAttribute('aria-hidden', 'true');
        sw.appendChild(visor);
        const foot = document.createElement('div');
        foot.className = 'g-slide-foot';
        const strong = document.createElement('strong');
        strong.textContent = entry.design.name;
        const sub = document.createElement('span');
        sub.className = 'mono';
        sub.textContent = 'YOUR DESIGN';
        foot.append(strong, sub);
        btn.append(sw, foot);
        setupHlmTrack.insertBefore(btn, anchor);
      }
      this._syncPillGroup('setup-helmet', activeHlmVal);
    }
    this._syncQuickStrips?.(true);
  }

  /** Applies a full saved design library (from studio, localStorage, or cloud) and activates one entry. */
  _applyCustomDesignLibrary(list, activeId = null, { save = true, wear = false } = {}) {
    const clean = normalizeDesignLibrary(list);
    this._customDesigns = clean;
    const picked = (activeId && clean.find((e) => e.id === activeId)) || clean[0] || null;
    this._activeCustomId = picked?.id || null;
    if (picked) {
      const d = setCustomDesign(optimiseDesign(picked.design).design);
      picked.design = d;
      this._customDesign = d;
    } else {
      this._customDesign = null;
    }
    if (save) saveLocalDesignLibrary(this._customDesigns, this._activeCustomId, CUSTOM_DESIGN_KEY);
    this._syncCustomDesignChrome();
    if (picked && (wear || this._currentLivery === 'custom')) {
      this.carModel.refreshCustomDesign();
      this._setLiveryUI?.(`custom:${picked.id}`);
      slimTextures(this.scene);
    } else if (!picked && this._currentLivery === 'custom') {
      this._setLiveryUI?.('silver');
    } else {
      const curVal = this._currentLivery === 'custom' && this._activeCustomId ? `custom:${this._activeCustomId}` : (this._currentLivery || 'silver');
      this._updateLiveryStageMeta?.(curVal);
    }
    if (this._currentHelmet === 'custom') {
      if (this._activeCustomHelmetId && !clean.some((e) => e.id === this._activeCustomHelmetId)) {
        this._setHelmetUI?.(picked ? `custom:${picked.id}` : 'team');
      } else if (this._activeCustomHelmetId) {
        this._setHelmetUI?.(`custom:${this._activeCustomHelmetId}`);
      }
    } else if (this._currentHelmet === 'team') {
      this._syncHelmetStageMeta?.('team');
    }
    if (save) this._scheduleCloudSettings();
  }

  /** Takes a single design into use (legacy path / single design): puts it into the library and activates it. */
  _useCustomDesign(design, { save = true, wear = false } = {}) {
    const d = optimiseDesign(design).design;
    const list = [...(this._customDesigns || [])];
    const id = this._activeCustomId && list.some((e) => e.id === this._activeCustomId) ? this._activeCustomId : newDesignId();
    const idx = list.findIndex((e) => e.id === id);
    const entry = { id, design: d, updatedAt: Date.now() };
    if (idx >= 0) list[idx] = entry;
    else list.unshift(entry);
    this._applyCustomDesignLibrary(list, id, { save, wear });
  }

  _initDesignStudio() {
    this._customDesigns = [];
    this._activeCustomId = null;
    const localLib = loadLocalDesignLibrary(CUSTOM_DESIGN_KEY);
    if (localLib.length) this._applyCustomDesignLibrary(localLib, localLib[0].id, { save: false });
    document.getElementById('btn-design-studio')?.addEventListener('click', () => this._openDesignStudio({ fresh: false, part: 'car' }));
    document.getElementById('btn-design-studio-new')?.addEventListener('click', () => this._openDesignStudio({ fresh: true, part: 'car' }));
    document.getElementById('btn-helmet-design-studio')?.addEventListener('click', () => this._openDesignStudio({ fresh: false, part: 'helmet' }));

    window.addEventListener('message', async (e) => {
      const frame = this._studioFrame;
      if (!frame || e.origin !== window.location.origin || e.source !== frame.contentWindow) return;
      const m = e.data || {};
      const tell = (type, data = {}) => frame.contentWindow.postMessage({ type, ...data }, window.location.origin);
      if (m.type === 'f1-designer-ready') {
        const dev = ['localhost', '127.0.0.1'].includes(window.location.hostname);
        const canChat = Boolean(profileStore.user) || dev;
        tell('f1-designer-init', {
          design: this._customDesign,
          activeId: this._activeCustomId,
          designs: this._customDesigns,
          startFresh: Boolean(this._studioStartFresh),
          canChat,
          why: 'Sign in to talk to the Team designer.',
        });
      } else if (m.type === 'f1-designer-chat') {
        let status = 0, json = { message: 'The designer cannot be reached.' };
        try {
          const token = profileStore.user?.getIdToken ? await profileStore.user.getIdToken() : '';
          const r = await fetch('/api/designer', {
            method: 'POST',
            headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
            body: JSON.stringify(m.body || {}),
          });
          status = r.status;
          json = await r.json().catch(() => ({ message: 'The designer could not answer. Please try again.' }));
        } catch {}
        if (this._studioFrame === frame) tell('f1-designer-chat-reply', { id: m.id, status, json });
      } else if (m.type === 'f1-designer-save') {
        if (Array.isArray(m.designs)) {
          this._applyCustomDesignLibrary(m.designs, m.activeId, { save: true, wear: true });
        } else if (m.design) {
          this._useCustomDesign(m.design, { save: true, wear: true });
        }
        if (m.close !== false) this._closeDesignStudio();
        const savedName = (m.design?.name || this._customDesign?.name || 'MY DESIGN').toUpperCase();
        this.hud.showToast(`DESIGN SAVED: ${savedName}`, 2.4);
      } else if (m.type === 'f1-designer-library') {
        if (Array.isArray(m.designs)) {
          this._applyCustomDesignLibrary(m.designs, m.activeId, { save: true, wear: this._currentLivery === 'custom' });
        }
      } else if (m.type === 'f1-designer-close') {
        this._closeDesignStudio();
      }
    });
  }

  /** The design studio is the car studio page in a frame over the game. Signed-in players only. */
  _openDesignStudio({ fresh = false, part = 'car' } = {}) {
    const dev = ['localhost', '127.0.0.1'].includes(window.location.hostname);
    if (!profileStore.user && !dev) {
      this.hud.showToast('SIGN IN TO DESIGN YOUR OWN CAR', 2.6);
      this._openProfileModal?.('account');
      return;
    }
    if (this.started) { // from the Garage before a session, not in the middle of one
      this.hud.showToast('FINISH THE SESSION FIRST', 2.2);
      return;
    }
    if (this._studioFrame) return;
    this._studioStartFresh = Boolean(fresh);
    const frame = document.createElement('iframe');
    frame.src = `/car-studio.html?designer=1${part === 'helmet' ? '&part=helmet' : ''}`;
    frame.title = 'Design studio';
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:5000;background:#0b0f17;';
    document.body.appendChild(frame);
    this._studioFrame = frame;
  }

  _closeDesignStudio() {
    this._studioFrame?.remove();
    this._studioFrame = null;
    this._studioStartFresh = false;
  }

  _scheduleCloudSettings() {
    if (this._applyingCloudSettings || this.championship?.pending || this.championship?.active) return;
    profileStore.scheduleSettingsSync(this._collectAllSettings());
  }

  _applyCloudSettings(d) {
    if (!d || typeof d !== 'object') return;
    this._applyingCloudSettings = true;
    try {
      const s = this.physics.setup;
      if (d.handling === 'simfun' || d.handling === 'pro') {
        this._setHandlingUI?.(d.handling);
      }
      if (d.sessionMode && ['race', 'trackday', 'timetrial'].includes(d.sessionMode)) {
        this._setSessionUI?.(d.sessionMode);
      }
      if (Number.isFinite(d.totalLaps)) {
        this._setRaceLapsUI?.(d.totalLaps);
      }
      if (Number.isFinite(d.gridSlot)) {
        this.race.gridSlot = Math.max(0, Math.min(9, Math.round(d.gridSlot)));
        this._syncPillGroup('start-grid', this.race.gridSlot);
      }
      if (d.aiLevel && AI_DIFFICULTY[d.aiLevel]) {
        this._setAiDifficultyUI?.(d.aiLevel, false);
      }
      if (Array.isArray(d.customDesigns) && d.customDesigns.length) {
        this._applyCustomDesignLibrary(d.customDesigns, d.activeDesignId || null, { save: false });
      } else if (typeof d.customDesign === 'string') {
        const fromAccount = decodeDesign(d.customDesign);
        if (fromAccount) this._useCustomDesign(fromAccount, { save: false });
      }
      if (d.livery === 'custom' && this._customDesign) {
        this._setLiveryUI?.('custom');
      } else if (d.livery && document.querySelector(`#setup-livery [data-val="${CSS.escape(String(d.livery))}"]`)) {
        this._setLiveryUI?.(d.livery);
      }
      if (Object.hasOwn(COMPOUNDS, d.compound) && !this._mpActive && rainTyre(d.compound) === Boolean(this._rainAmount) && (!this._rainAmount || d.weather === this._currentWeather)) {
        s.compound = d.compound;
        this.carModel.setCompound(d.compound);
        this._syncPillGroup('setup-compound', d.compound);
        this._syncPillGroup('menu-compound', d.compound);
      }
      if (d.racingLineMode) {
        this._applyRacingLineMode(d.racingLineMode, false, true);
      }
      if ([0, 1, 2].includes(Number(d.tireWearRate))) {
        this._setTireWearUI?.(Number(d.tireWearRate), false);
      }
      if (DAMAGE_LEVELS[d.damage]) this._setDamageUI?.(d.damage, false);
      if (Object.hasOwn(PENALTY_LEVELS, d.penalties)) this._setPenaltiesUI?.(d.penalties, false);
      if (typeof d.ghostEnabled === 'boolean') {
        this._setGhostEnabled(d.ghostEnabled, false);
      }
      if (d.radarMode) {
        this._setRadarMode(d.radarMode, false);
      }
      if (Number.isFinite(d.frontWingPct)) s.frontWingPct = Math.max(36, Math.min(52, d.frontWingPct));
      if (Number.isFinite(d.brakeBiasPct)) s.brakeBiasPct = Math.max(50, Math.min(64, d.brakeBiasPct));
      if (Number.isFinite(d.arbFrontPct)) s.arbFrontPct = Math.max(35, Math.min(65, d.arbFrontPct));
      if (Number.isFinite(d.diffLockPct)) s.diffLockPct = Math.max(40, Math.min(95, d.diffLockPct));
      if (Number.isFinite(d.steerSensPct)) s.steerSensPct = Math.max(40, Math.min(180, d.steerSensPct));
      if ([0, 1, 2].includes(d.tcLevel)) s.tcLevel = d.tcLevel;
      if ([0, 1].includes(d.absLevel)) s.absLevel = d.absLevel;
      if (d.gearbox === 'hybrid' || d.gearbox === 'manual') s.gearbox = d.gearbox;
      this._syncSetupSlidersFromPhysics();
      this._syncPillGroup('setup-tc', s.tcLevel);
      this._syncPillGroup('setup-abs', s.absLevel);
      this._syncPillGroup('setup-gearbox', s.gearbox);
      this._saveSetupToStorage();

      // 'audioProfile' is from before there was a choice of three: 'v6' then only meant nothing had been picked
      const sound = d.engineSound || (d.audioProfile === 'v10' ? 'v10' : null);
      if (ENGINE_SOUNDS[sound]) {
        this._setEngineSound(sound, false);
        this.audio.saveProfile();
      }
      if (d.teamRadio && this.radio) {
        const nextRadio = this.radio.setMode(d.teamRadio);
        this._syncPillGroup('setup-radio', nextRadio);
      }
      if (d.radioChatter && this.radio) {
        const nextChatter = this.radio.setChatter(d.radioChatter);
        this._syncPillGroup('setup-radio-chatter', nextChatter);
      }
      if (d.audioVolumes && typeof d.audioVolumes === 'object') {
        for (const [ch, val] of Object.entries(d.audioVolumes)) {
          if (typeof val === 'number' && Number.isFinite(val)) {
            this.audio.setVolume(ch, val);
          }
        }
        this._syncAudioSlidersUI?.();
      }
    } finally {
      this._applyingCloudSettings = false;
    }
  }

  _initAccountAndCloudSync() {
    this._pmActiveTab = 'history';
    this._pmLbMode = 'simfun';

    profileStore.bindHooks({
      collectSettings: () => this._collectAllSettings(),
      applySettings: (settings) => this._applyCloudSettings(settings),
      readLocalPB: (handling, trackId = this.trackId) => {
        try {
          const raw = localStorage.getItem(this._pbKey(handling, trackId));
          return raw ? JSON.parse(raw) : null;
        } catch {
          return null;
        }
      },
      writeLocalPB: (handling, payload, trackId = this.trackId) => {
        try {
          localStorage.setItem(this._pbKey(handling, trackId), JSON.stringify(payload));
        } catch {}
        if ((trackId || 'interlagos') === this.trackId && (handling === 'pro') === (this.physics.setup.handling === 'pro')) {
          this._loadPersonalBest(handling);
        }
      },
    });

    const signInBtn = document.getElementById('btn-google-signin');
    const signOutBtn = document.getElementById('btn-google-signout');
    const openProfileBtn = document.getElementById('btn-open-profile');
    const closeProfileBtn = document.getElementById('pm-close');
    const modal = document.getElementById('profile-modal');

    signInBtn?.addEventListener('click', async () => {
      signInBtn.disabled = true;
      const res = await profileStore.signInWithGoogle();
      signInBtn.disabled = false;
      if (!res.ok) {
        if (res.reason === 'unconfigured') {
          this.hud?.showToast('FIREBASE NOT CONFIGURED YET — USING LOCAL SAVE', 2.8);
        } else if (res.reason !== 'cancelled') {
          this.hud?.showToast(`SIGN-IN ERROR (${res.reason})`, 3.0);
        }
      } else if (!res.redirected) {
        this.hud?.showToast('☁ SIGNED IN WITH GOOGLE — SETTINGS & HISTORY SYNCED', 2.4);
      }
    });

    signOutBtn?.addEventListener('click', async () => {
      await profileStore.signOutUser();
      this.hud?.showToast('SIGNED OUT — LOCAL SAVE ACTIVE', 2.0);
    });

    openProfileBtn?.addEventListener('click', () => this._openProfileModal('history'));
    closeProfileBtn?.addEventListener('click', () => modal?.classList.add('hidden'));
    modal?.addEventListener('click', (ev) => {
      if (ev.target === modal) modal.classList.add('hidden');
    });
    window.addEventListener('keydown', (ev) => {
      if (ev.code === 'Escape' && modal && !modal.classList.contains('hidden')) {
        ev.stopPropagation();
        modal.classList.add('hidden');
      }
    }, true);

    document.querySelectorAll('#pm-tabs .pm-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        this._switchProfileTab(btn.dataset.tab || 'history');
      });
    });

    document.querySelectorAll('#pm-lb-mode .pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.val === 'pro' ? 'pro' : 'simfun';
        this._pmLbMode = val;
        this._syncPillGroup('pm-lb-mode', val);
        this._renderLeaderboard(val);
      });
    });

    const driverForm = document.getElementById('pm-driver-form');
    driverForm?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const statusEl = document.getElementById('pm-save-status');
      const res = await profileStore.updateDriverCard({
        name: document.getElementById('pm-in-name')?.value || 'Driver',
        code: document.getElementById('pm-in-code')?.value || 'YOU',
        number: Number(document.getElementById('pm-in-num')?.value) || 12,
        nationality: document.getElementById('pm-in-nat')?.value || 'BRA',
        teamName: document.getElementById('pm-in-team')?.value || 'Brasil GP',
        livery: this._currentLivery || 'brasil',
      });
      if (statusEl) {
        statusEl.textContent = res.ok
          ? (res.localOnly ? 'SAVED LOCALLY' : '☁ SAVED TO CLOUD')
          : 'SAVE FAILED';
        setTimeout(() => { if (statusEl) statusEl.textContent = ''; }, 2400);
      }
    });

    profileStore.subscribe((snap) => this._renderAccountUI(snap));
    profileStore.init();
  }

  _openProfileModal(tab = 'history') {
    const modal = document.getElementById('profile-modal');
    if (!modal) return;
    modal.classList.remove('hidden');
    this._renderAccountUI(profileStore.getSnapshot());
    this._switchProfileTab(tab);
    if (profileStore.user) {
      profileStore.refreshHistory();
    }
  }

  _switchProfileTab(tab) {
    this._pmActiveTab = tab;
    document.querySelectorAll('#pm-tabs .pm-tab').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === tab);
    });
    for (const key of ['history', 'leaderboard', 'driver']) {
      document.getElementById(`pm-pane-${key}`)?.classList.toggle('hidden', key !== tab);
    }
    if (tab === 'leaderboard') {
      this._renderLeaderboard(this._pmLbMode || 'simfun');
    } else if (tab === 'driver') {
      const d = profileStore.driver;
      const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
      setVal('pm-in-name', d.name || '');
      setVal('pm-in-code', d.code || 'YOU');
      setVal('pm-in-num', String(d.number || 12));
      setVal('pm-in-nat', d.nationality || 'BRA');
      setVal('pm-in-team', d.teamName || 'Brasil GP');
    }
  }

  _setAvatarContent(el, photoURL, fallbackCode) {
    if (!el) return;
    const safeUrl = typeof photoURL === 'string' && /^https:\/\//i.test(photoURL) ? photoURL : null;
    if (safeUrl) {
      el.innerHTML = `<img src="${this._escapeHtml(safeUrl)}" alt="" referrerpolicy="no-referrer" />`;
    } else {
      el.textContent = (fallbackCode || 'YOU').slice(0, 3).toUpperCase();
    }
  }

  _renderAccountUI(snap) {
    const d = snap.driver;
    const c = snap.career;
    const isSignedIn = Boolean(snap.user);
    const photo = snap.user?.photoURL || d.portraitUrl || null;
    const displayName = d.name || snap.user?.displayName || 'Guest Driver';
    const tag = `${d.code || 'YOU'} #${d.number || 12}`;

    this._setAvatarContent(document.getElementById('acct-avatar'), photo, d.code);
    this._setAvatarContent(document.getElementById('pm-avatar'), photo, d.code);

    const nameEl = document.getElementById('acct-name');
    if (nameEl) nameEl.textContent = displayName;
    const tagEl = document.getElementById('acct-tag');
    if (tagEl) tagEl.textContent = tag;
    this.hud?.setPlayerCode(d.code || 'YOU');

    const syncEl = document.getElementById('acct-sync');
    if (syncEl) {
      syncEl.className = 'acct-sync mono';
      syncEl.title = '';
      if (snap.syncState === 'synced') {
        syncEl.textContent = `☁ CLOUD SYNCED • ${c.points} PTS`;
        syncEl.classList.add('is-synced');
      } else if (snap.syncState === 'syncing') {
        syncEl.textContent = '⟳ SYNCING TO CLOUD…';
        syncEl.classList.add('is-syncing');
      } else if (snap.syncState === 'error') {
        syncEl.textContent = '⚠ SYNC ERROR • SAVED LOCALLY';
        syncEl.title = snap.syncError
          ? `Cloud sync error (${snap.syncError.code}): ${snap.syncError.message}`
          : 'Cloud sync error — changes are saved locally.';
        syncEl.classList.add('is-error');
      } else if (snap.syncState === 'offline') {
        syncEl.textContent = `LOCAL SAVE • ${c.racesCompleted} RACES`;
      } else {
        syncEl.textContent = 'LOCAL SAVE • SIGN IN TO SYNC';
      }
    }

    const gSync = document.getElementById('garage-sync-pill');
    if (gSync && syncEl) {
      gSync.className = syncEl.className;
      gSync.textContent = `${syncEl.textContent} • KEYS 1–6 SWITCH TABS`;
      gSync.title = syncEl.title;
    }

    document.getElementById('btn-google-signin')?.classList.toggle('hidden', isSignedIn);
    document.getElementById('btn-google-signout')?.classList.toggle('hidden', !isSignedIn);

    // Update Profile Modal header & KPI strip
    const pmTitle = document.getElementById('pm-title');
    if (pmTitle) pmTitle.textContent = displayName;
    const pmSub = document.getElementById('pm-sub');
    if (pmSub) pmSub.textContent = `${tag} • ${d.teamName} • ${d.nationality} • Season ${c.season}`;
    const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    setTxt('pm-pts-val', String(c.points || 0));
    setTxt('pm-k-races', String(c.racesCompleted || 0));
    setTxt('pm-k-laps', `${profileStore.getExperience()} laps`);
    setTxt('pm-k-wins', String(c.wins || 0));
    setTxt('pm-k-pods', String(c.podiums || 0));
    setTxt('pm-k-poles', String(c.poles || 0));

    const readPbTime = (mode) => {
      const rec = snap.trackRecords?.[`${this.trackId}_${mode}`];
      if (rec && Number.isFinite(rec.bestLap)) return rec.bestLap;
      try {
        const raw = localStorage.getItem(this._pbKey(mode, this.trackId));
        const parsed = raw ? JSON.parse(raw) : null;
        return parsed && Number.isFinite(parsed.bestLap) ? parsed.bestLap : null;
      } catch {
        return null;
      }
    };
    const pbSim = readPbTime('simfun');
    const pbPro = readPbTime('pro');
    setTxt('pm-k-pbsim', pbSim ? this._formatLap(pbSim) : '--:--.---');
    setTxt('pm-k-pbpro', pbPro ? this._formatLap(pbPro) : '--:--.---');

    // Render Race History list
    const listEl = document.getElementById('pm-history-list');
    if (listEl) {
      if (!snap.history || snap.history.length === 0) {
        listEl.innerHTML = `<div class="pm-empty">No completed Grand Prix races yet.<br/>Finish a race at Interlagos to record your telemetry, fastest laps &amp; career points here.</div>`;
      } else {
        const hdr = `<div class="pm-row header"><span>POS</span><span>CIRCUIT • SESSION</span><span>TOTAL TIME</span><span>FASTEST LAP</span><span>TRAP</span><span style="text-align:right">PTS</span></div>`;
        const rows = snap.history.map((item) => {
          const pCls = item.finishPos === 1 ? 'p1' : item.finishPos === 2 ? 'p2' : item.finishPos === 3 ? 'p3' : '';
          const dtStr = item.createdAtIso ? new Date(item.createdAtIso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
          const pen = item.penaltySec > 0 ? ` • +${item.penaltySec}s` : '';
          const sub = `${item.laps}L • ${String(item.aiLevel || 'club').toUpperCase()} • ${item.handling === 'pro' ? 'PRO' : 'SIM-FUN'}${pen}${dtStr ? ` • ${dtStr}` : ''}`;
          return `<div class="pm-row">` +
            `<span class="pm-pos mono ${pCls}">P${item.finishPos}</span>` +
            `<span><strong>${this._escapeHtml(item.trackId === 'interlagos' ? 'Interlagos GP' : (item.trackName || item.trackId))}</strong><span class="pm-row-sub mono">${this._escapeHtml(sub)}</span></span>` +
            `<span class="mono">${this._formatLap(item.totalTime)}</span>` +
            `<span class="mono">${item.fastestLap ? this._formatLap(item.fastestLap) : '--:--.---'}</span>` +
            `<span class="mono">${item.speedTrapKmh || 0} <small>km/h</small></span>` +
            `<span class="mono" style="text-align:right;color:#5ef2a5">+${item.pointsAwarded || 0}</span>` +
          `</div>`;
        }).join('');
        listEl.innerHTML = hdr + rows;
      }
    }
  }

  async _renderLeaderboard(handling = 'simfun') {
    const lbEl = document.getElementById('pm-lb-list');
    if (!lbEl) return;
    if (!profileStore.configured) {
      lbEl.innerHTML = `<div class="pm-empty">Global hotlap leaderboards go live once Firebase environment keys are connected.</div>`;
      return;
    }
    const labelTrack = this.track?.shortName || 'INTERLAGOS';
    lbEl.innerHTML = `<div class="pm-empty mono">Loading ${this._escapeHtml(labelTrack)} ${handling === 'pro' ? 'Pro Sim' : 'Sim-Fun'} leaderboard…</div>`;
    const rows = await profileStore.fetchLeaderboard(this.trackId, handling, 25);
    if (!rows.length) {
      lbEl.innerHTML = `<div class="pm-empty">No times posted yet on ${this._escapeHtml(labelTrack)} (${handling === 'pro' ? 'Pro Sim' : 'Sim-Fun'}).<br/>Sign in with Google and set a clean lap to claim P1!</div>`;
      return;
    }
    const myUid = profileStore.user?.uid;
    const hdr = `<div class="pm-row header"><span>POS</span><span>DRIVER</span><span>S1</span><span>S2</span><span>S3</span><span style="text-align:right">LAP</span></div>`;
    const fmtS = (v) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(3) : '—');
    const html = rows.map((row, i) => {
      const pos = i + 1;
      const pCls = pos === 1 ? 'p1' : pos === 2 ? 'p2' : pos === 3 ? 'p3' : '';
      const sec = Array.isArray(row.bestSectors) ? row.bestSectors : [];
      const meCls = myUid && row.uid === myUid ? ' is-me' : '';
      return `<div class="pm-row${meCls}">` +
        `<span class="pm-pos mono ${pCls}">P${pos}</span>` +
        `<span><strong>${this._escapeHtml(row.driverName || 'Driver')}</strong><span class="pm-row-sub mono">${this._escapeHtml(row.driverCode || 'DRV')} #${Number(row.driverNumber) || 12}</span></span>` +
        `<span class="mono">${fmtS(sec[0])}</span>` +
        `<span class="mono">${fmtS(sec[1])}</span>` +
        `<span class="mono">${fmtS(sec[2])}</span>` +
        `<span class="mono" style="text-align:right;font-weight:800">${this._formatLap(row.bestLap)}</span>` +
      `</div>`;
    }).join('');
    lbEl.innerHTML = hdr + html;
  }

  /** Lazy-instantiate the lightweight animated pit-crew & wheel-swap rig strictly on first pit entry! */
  _ensurePitCrewRig() {
    if (!this.pitCrewRig) {
      const pCfg = resolvePitConfig(this.track);
      const rig = new PitCrewRig(this.scene, this.track, pCfg.playerBoxS, pCfg.workBoxOff, pCfg.side, this.carModel);
      this.pitCrewRig = rig;
      // Build its shaders while the car is still in the pit entry, instead of stopping the picture for them
      if (this._shadersReady) {
        rig.ready = false;
        const show = () => { rig.ready = true; };
        this.renderer.setRenderTarget(this.composer.renderTarget1);
        this.renderer.compileAsync(rig.root, this.camera, this.scene).then(show, show);
        this.renderer.setRenderTarget(null);
        setTimeout(show, 2000);
      }
    }
    return this.pitCrewRig;
  }

  /** Recommend a fresh legal compound aligned with Interlagos 18L / 36L race strategy & mandatory 2-compound rule. */
  _suggestLegalPitCompound() {
    if (this._rainAmount) return recommendedTyre(this._currentWeather);
    const curComp = this.physics.setup.compound || 'soft';
    const isLong = Boolean(this.race?.isRace && this.race.totalLaps >= 28);
    if (isLong) {
      return curComp === 'hard' ? 'medium' : 'hard';
    }
    return curComp === 'soft' ? 'medium' : 'soft';
  }

  /** True when car lies on the pit-lane side inside the pit entry / garage / exit corridor. */
  _isInPitCorridor(s, lat) {
    const pCfg = resolvePitConfig(this.track);
    if (!isInPitWrapSpan(s, pCfg.ribbonStartS - 2, pCfg.exitRibbonEndS + 2)) return false;
    const sp = this.track.sampleSmoothAtS(s);
    const pSide = pCfg.side ?? -1;
    return pSide < 0 ? lat < -(sp.hw - 0.5) : lat > (sp.hw - 0.5);
  }

  /** Zero any carried-over kerb, grass, scrub, lockup, or camera-shake channels while on smooth pit asphalt. */
  _clearPitVibrationState(p, longAccel = 0, latAccel = 0) {
    p.kerbRumbleAudio = 0;
    p.kerbRumbleLeft = 0;
    p.kerbRumbleRight = 0;
    p.kerbRumbleFront = 0;
    p.kerbRumbleRear = 0;
    p.kerbHeightMax = 0;
    p.kerbStraddle = 0;
    p.kerbPlankStrike = 0;
    p.kerbPan = 0;
    p.kerbWheelFrac = 0;
    p.frontScrubAudio = 0;
    p.rearHowlAudio = 0;
    p.wheelspinAmount = 0;
    p.wheelspinAudio = 0;
    p.rearSpinSlipVel = 0;
    p.rearSpinPan = 0;
    p.gravelAudio = 0;
    p.lockupAudio = 0;
    p.barrierHit = 0;
    p.sparkIntensity = 0;
    p.heave = 0;
    p.roll = bodyRollForAccel(latAccel);
    p.pitch = bodyPitchForAccel(longAccel); // nose down when slowing, rear down under power
    p.axBody = longAccel;
    p.ayBody = latAccel;
    p.axFilt = longAccel;
    p.ayFilt = latAccel;
    p.offTrack = false;
    p.offWheelCount = 0;
    for (const w of p.wheels) {
      w.bumpY = 0;
      w.rumble = 0;
      w.lockup = 0;
      w.wheelspin = 0;
      w.skidIntensity = 0;
      w.surface = 'ASPHALT';
    }
  }

  _resetPitState() {
    this.pit.requested = false;
    this.pit.phase = 'none';
    this.pit.serviceTimer = 0;
    this.pit.gunsFired = 0;
    this.pit.limiterOffAnnounced = false;
    this.pit.jackLiftY = 0;
    this.pit.entryLatOffset = 0;
    this.pit.entryYawOffset = 0;
    this.race.inPitLane = false;
    if (this.carModel) this.carModel._pitSwappedCompound = null;
    if (this.pitCrewRig) this.pitCrewRig.hide(this.carModel);
    document.getElementById('pit-overlay')?.classList.add('hidden');
    document.getElementById('btn-box')?.classList.remove('box-armed');
  }

  _setPitNextCompound(comp) {
    if (!Object.hasOwn(COMPOUNDS, comp) || (this._mpActive && rainTyre(comp))) return;
    this.pit.nextCompound = comp;
    const mandatory = Boolean(this.race?.isRace && !this._rainAmount && this.race.totalLaps >= MANDATORY_PIT_MIN_LAPS);
    const usedSet = new Set(this.race?.stints && this.race.stints.length ? this.race.stints : [this.physics.setup.compound || 'soft']);
    document.querySelectorAll('#pit-comp-row .pit-cbtn').forEach((b) => {
      const v = b.dataset.val;
      b.classList.toggle('active', v === comp);
      b.classList.toggle('used', mandatory && usedSet.has(v));
      b.classList.toggle('legal-pick', mandatory && usedSet.size < 2 && !usedSet.has(v));
    });
  }

  _togglePitRequest() {
    if (this.quali.active) return;
    if (this.race.isRace && this.race.phase === 'lights') return;
    if (this.pit.phase !== 'none') return; // already actively inside pit lane!
    if (!this.pit.requested) {
      this.pit.requested = true;
      this._setPitNextCompound(this._suggestLegalPitCompound());
      document.getElementById('btn-box')?.classList.add('box-armed');
      this._renderPitOverlay();
      const mandatory = Boolean(this.race?.isRace && !this._rainAmount && this.race.totalLaps >= MANDATORY_PIT_MIN_LAPS);
      const hint = mandatory ? ' (2 COMPOUNDS REQ)' : '';
      this.hud.showToast(`📻 BOX THIS LAP — SELECT NEXT TIRE ${this._mpActive ? '1–3' : '1–5'}${hint}`, 2.4);
    } else {
      // Second press of B near pit entry immediately smoothly guides into pit lane!
      const s = this.physics.trackS;
      const pCfg = resolvePitConfig(this.track);
      if (s >= pCfg.entryStartS - 27 && s <= pCfg.playerBoxS - 22) {
        this._enterPitLane(false);
      } else {
        this.pit.requested = false;
        document.getElementById('btn-box')?.classList.remove('box-armed');
        document.getElementById('pit-overlay')?.classList.add('hidden');
        this.hud.showToast('📻 STAY OUT — PIT REQUEST CANCELLED', 1.6);
      }
    }
  }

  _enterPitLane(manualEntry = false) {
    if (this.quali.active) return; // no stops on a qualifying lap
    const p = this.physics;
    const curComp = p.setup.compound || 'soft';
    if (!this.pit.requested && !this.pit.nextCompound) {
      this._setPitNextCompound(this._suggestLegalPitCompound());
    } else if (manualEntry && this.pit.nextCompound === curComp && this.race?.isRace && !this._rainAmount && this.race.totalLaps >= MANDATORY_PIT_MIN_LAPS) {
      this._setPitNextCompound(this._suggestLegalPitCompound());
    } else {
      this._setPitNextCompound(this.pit.nextCompound || this._suggestLegalPitCompound());
    }
    const pCfg = resolvePitConfig(this.track);
    const total = this.track.totalLength;
    const initTgt = getPitEntryTarget(this.track, p.trackS, pCfg.playerBoxS);
    this.pit.requested = false;
    this.pit.phase = 'entry';
    this.pit.prevCompound = curComp;
    this.pit.s = p.trackS;
    this.pit.lat = p.trackLat;
    this.pit.entryLatOffset = p.trackLat - initTgt.lat;
    const spInitB = this.track.sampleSmoothAtS(p.trackS - 2.5);
    const spInitA = this.track.sampleSmoothAtS(p.trackS + 2.5);
    const sInitB = signedTrackDelta(pCfg.entryStartS - 24, ((p.trackS - 2.5) % total + total) % total, total) < 0
      ? (pCfg.entryStartS - 24)
      : ((p.trackS - 2.5) % total + total) % total;
    const sInitA = ((p.trackS + 2.5) % total + total) % total;
    const latInitB = getPitEntryTarget(this.track, sInitB, pCfg.playerBoxS).lat + this.pit.entryLatOffset;
    const latInitA = getPitEntryTarget(this.track, sInitA, pCfg.playerBoxS).lat + this.pit.entryLatOffset;
    const initYaw = Math.atan2(
      (spInitA.x + spInitA.rx * latInitA) - (spInitB.x + spInitB.rx * latInitB),
      (spInitA.z + spInitA.rz * latInitA) - (spInitB.z + spInitB.rz * latInitB)
    );
    let initYawDiff = p.yaw - initYaw;
    while (initYawDiff > Math.PI) initYawDiff -= Math.PI * 2;
    while (initYawDiff < -Math.PI) initYawDiff += Math.PI * 2;
    this.pit.entryYawOffset = initYawDiff;
    this.pit.speed = Math.min(68, Math.max(18, p.speed));
    this.pit.serviceTimer = 0;
    this.pit.gunsFired = 0;
    this.pit.limiterOffAnnounced = false;
    this.pit.jackLiftY = 0;
    this.race.inPitLane = true;
    if (this.carModel) this.carModel._pitSwappedCompound = null;
    p.drsRequested = false;
    p.drsActive = false;
    p.ersActive = false;
    this._clearPitVibrationState(p);
    const rig = this._ensurePitCrewRig();
    rig.update(this.pit, this.carModel, curComp, this.pit.nextCompound);
    document.getElementById('btn-box')?.classList.add('box-armed');
    this._renderPitOverlay();
    this.hud.showToast(
      manualEntry
        ? `🟣 PIT ENTRY — BRAKING TO 80 KM/H LINE (SELECT TIRE ${this._mpActive ? '1–3' : '1–5'})`
        : `🟣 BOXING NOW — ENTERING ${this.track.shortName} PIT LANE TO BOX #12`,
      2.2
    );
  }

  _renderPitOverlay() {
    const ov = document.getElementById('pit-overlay');
    const tag = document.getElementById('pit-tag');
    const timer = document.getElementById('pit-timer');
    const sub = document.getElementById('pit-sub');
    const trackEl = document.getElementById('pit-bar-track');
    const fillEl = document.getElementById('pit-bar-fill');
    if (!ov) return;

    if (!this.pit.requested && this.pit.phase === 'none') {
      ov.classList.add('hidden');
      return;
    }
    ov.classList.remove('hidden', 'in-pit', 'go');
    const pCfg = resolvePitConfig(this.track);
    const pSideWord = (pCfg.side ?? -1) > 0 ? 'right' : 'left';
    const mandatory = Boolean(this.race?.isRace && !this._rainAmount && this.race.totalLaps >= MANDATORY_PIT_MIN_LAPS);
    const usedSet = new Set(this.race?.stints && this.race.stints.length ? this.race.stints : [this.physics.setup.compound || 'soft']);
    const needDiff = mandatory && usedSet.size < 2 && usedSet.has(this.pit.nextCompound);

    if (this.pit.phase === 'none') {
      if (tag) tag.textContent = '📻 BOX THIS LAP';
      if (timer) timer.textContent = 'PRESS B TO CANCEL';
      if (sub) {
        sub.textContent = needDiff
          ? '⚠ Choose a DIFFERENT compound to satisfy FIA 2-compound rule!'
          : `Auto-steers ${pSideWord} ${pCfg.entryLabel || 'into pit lane'} (or drive in manually) • Next tire:`;
      }
      trackEl?.classList.add('hidden');
    } else if (this.pit.phase === 'entry') {
      ov.classList.add('in-pit');
      const underLim = this.pit.s >= pCfg.limitStartS || this.pit.s < 500;
      if (tag) tag.textContent = underLim ? '🟣 PIT LIMITER' : '🟡 PIT ENTRY';
      if (timer) timer.textContent = `${Math.round(this.pit.speed * 3.6)} / 80 KM/H`;
      if (sub) {
        sub.textContent = needDiff
          ? '⚠ Select a different dry compound (1–3):'
          : (underLim ? 'Cruising to BOX #12 Pit Stall • Next tire:' : 'Braking for white 80 km/h FIA line • Next tire:');
      }
      trackEl?.classList.add('hidden');
    } else if (this.pit.phase === 'service') {
      ov.classList.add('in-pit');
      const repairLeft = Math.max(0, this.pit.repairLeft || 0);
      const whole = this.pit.serviceDuration + (this.pit.repairTotal || 0);
      const rem = Math.max(0, this.pit.serviceDuration - this.pit.serviceTimer) + repairLeft;
      const pct = Math.min(100, (1 - rem / whole) * 100);
      const repairing = repairLeft > 0 && this.pit.serviceTimer >= 1.0;
      if (tag) tag.textContent = repairing ? `🔧 REPAIRING ${this.pit.repairing.toUpperCase()}` : '🔧 CHANGING TIRES';
      if (timer) timer.textContent = `${rem.toFixed(2)}s`;
      if (sub) sub.textContent = `Jacks up • Swapping ${this.pit.prevCompound.toUpperCase()} → ${this.pit.nextCompound.toUpperCase()} tires…`;
      trackEl?.classList.remove('hidden');
      if (fillEl) fillEl.style.width = `${pct.toFixed(1)}%`;
    } else if (this.pit.phase === 'exit') {
      ov.classList.add('go');
      const pastLim = this.pit.s >= pCfg.limitEndS && this.pit.s < 1200;
      if (tag) tag.textContent = pastLim ? '🟢 PIT EXIT — LIMITER OFF' : '🟢 GO! RELEASED';
      if (timer) timer.textContent = pastLim ? `${Math.round(this.pit.speed * 3.6)} KM/H` : '80 KM/H LIMITER';
      if (sub) {
        sub.textContent = pastLim
          ? `${pCfg.exitLabel ? pCfg.exitLabel[0].toUpperCase() + pCfg.exitLabel.slice(1) : 'Accelerating down pit exit'}…`
          : 'Stay in fast lane until green LIMITER OFF line past garages…';
      }
      trackEl?.classList.remove('hidden');
      if (fillEl) fillEl.style.width = '100%';
    }
  }

  /** Step Pit Entry -> Lazy-Loaded Animated Box #12 Wheel Swap -> Pit Exit (left OR right pit lanes!). */
  _stepPitSequence(dt) {
    const pit = this.pit;
    const p = this.physics;
    const total = this.track.totalLength;
    const pCfg = resolvePitConfig(this.track);
    const pSide = pCfg.side ?? -1;
    const boxS = pCfg.playerBoxS;

    if (pit.phase === 'none') {
      // 1) Auto-guided entry when player pressed B ("BOX THIS LAP")
      if (pit.requested && p.trackS >= pCfg.entryStartS && p.trackS <= pCfg.wallStartS + 10) {
        this._enterPitLane(false);
      } else if (p.trackS >= pCfg.entryManualStartS && p.trackS <= pCfg.wallStartS + 6 && p.speed > 5) {
        // 2) Authentic manual entry: simply drive into the open pit entrance mouth!
        const spChk = this.track.sampleSmoothAtS(p.trackS);
        const insideMouth = pSide < 0 ? (p.trackLat < -(spChk.hw + 1.48)) : (p.trackLat > (spChk.hw + 1.48));
        if (insideMouth) {
          this._enterPitLane(true);
        } else {
          return false;
        }
      } else {
        return false;
      }
    }

    const prevSpeed = pit.speed;
    let underLimiterNow = true;

    // Curved diagonal arc-length scale (including lateral pull-in/out slope!) so real 3D ground speed matches HUD km/h everywhere!
    const evalBaseLat = (sq) => {
      const spQ = this.track.sampleSmoothAtS(sq);
      if (pit.phase === 'entry') {
        if (signedTrackDelta(sq, boxS, total) <= 0) return pSide * (spQ.hw + pCfg.workBoxOff);
        const minEntryS = pCfg.entryStartS - 24;
        const clampedS = signedTrackDelta(minEntryS, sq, total) < 0 ? minEntryS : sq;
        return getPitEntryTarget(this.track, clampedS, boxS).lat;
      }
      if (signedTrackDelta(boxS, sq, total) <= 0) return pSide * (spQ.hw + pCfg.workBoxOff);
      return getPitExitTarget(this.track, sq, boxS).lat;
    };
    const computeArcScale = (sVal, latOff = 0) => {
      const hA = 0.85;
      const sB = ((sVal - hA) % total + total) % total;
      const sA = ((sVal + hA) % total + total) % total;
      const spB = this.track.sampleSmoothAtS(sB);
      const spA = this.track.sampleSmoothAtS(sA);
      const lB = evalBaseLat(sB) + latOff;
      const lA = evalBaseLat(sA) + latOff;
      const dx = (spA.x + spA.rx * lA) - (spB.x + spB.rx * lB);
      const dz = (spA.z + spA.rz * lA) - (spB.z + spB.rz * lB);
      return Math.max(0.32, Math.min(1.85, Math.hypot(dx, dz) / (2 * hA)));
    };
    const arcScale = pit.phase === 'service' ? 1 : computeArcScale(pit.s, pit.entryLatOffset || 0);

    if (pit.phase === 'entry') {
      const tgt = getPitEntryTarget(this.track, pit.s, boxS);
      underLimiterNow = tgt.underLimiter;
      const rate = tgt.targetSpeed < pit.speed ? 19.0 : 9.0;
      pit.speed += Math.sign(tgt.targetSpeed - pit.speed) * Math.min(Math.abs(tgt.targetSpeed - pit.speed), rate * dt);
      pit.s = ((pit.s + (pit.speed * dt) / arcScale) % total + total) % total;
      pit.entryLatOffset = (pit.entryLatOffset || 0) * Math.exp(-4.2 * dt);
      if (Math.abs(pit.entryLatOffset) < 1e-4) pit.entryLatOffset = 0;
      const tgtAfter = getPitEntryTarget(this.track, pit.s, boxS);
      underLimiterNow = tgtAfter.underLimiter;
      pit.lat = tgtAfter.lat + pit.entryLatOffset;

      if (tgtAfter.distToBox <= 0.35 || (pit.speed < 0.38 && tgtAfter.distToBox < 2.0)) {
        const spBox = this.track.sampleSmoothAtS(boxS);
        pit.s = boxS;
        pit.lat = pSide * (spBox.hw + pCfg.workBoxOff);
        pit.entryLatOffset = 0;
        pit.entryYawOffset = 0;
        pit.speed = 0;
        pit.phase = 'service';
        pit.serviceTimer = 0;
        pit.repairTotal = p.damage.any ? p.damage.repairTime() : 0;
        pit.repairLeft = pit.repairTotal;
        pit.repairing = describeDamage(p.damage.parts)[0]?.name || '';
        pit.gunsFired = 0;
        pit.prevCompound = p.setup.compound || 'soft';
        if (this.carModel) this.carModel._pitSwappedCompound = null;
      }
    } else if (pit.phase === 'service') {
      pit.speed = 0;
      pit.entryLatOffset = 0;
      pit.entryYawOffset = 0;
      if (pit.repairLeft > 0 && pit.serviceTimer >= 1.0) {
        // Repairs: the car waits on its jacks, wheels off, until they are done
        pit.repairLeft -= dt;
        if (pit.repairLeft <= 0) {
          p.damage.repair();
          this.damage.syncModels();
        }
      } else {
        pit.serviceTimer += dt;
      }
      // 4 crisp stereo-panned pneumatic F1 wheel-gun bursts timed to wheel detach & re-tighten!
      const gunTimes = PIT_WHEEL_GUN_TIMES;
      const gunPans = [-0.72, 0.72, -0.72, 0.72];
      while (pit.gunsFired < 4 && pit.serviceTimer >= gunTimes[pit.gunsFired]) {
        this.audio.triggerWheelGun(gunPans[pit.gunsFired]);
        pit.gunsFired++;
      }
      if (pit.serviceTimer >= pit.serviceDuration) {
        const prevC = pit.prevCompound || p.setup.compound || 'soft';
        const nextC = pit.nextCompound || 'hard';
        p.setup.compound = nextC;
        p.resetTires(this._blanketTemp());
        this.carModel.setCompound(nextC);
        this.carModel._pitSwappedCompound = nextC;
        this._syncPillGroup('setup-compound', nextC);
        this._syncPillGroup('menu-compound', nextC);
        pit.stops++;
        if (this.race && this.race.isRace) {
          const lapNum = this.race.displayLap || this.timing.lap || 1;
          const dur = Number((pit.serviceDuration + pit.repairTotal).toFixed(1));
          const pL = prevC[0].toUpperCase();
          const nL = nextC[0].toUpperCase();
          this.race.pitLog.push({ lap: lapNum, fromComp: prevC, toComp: nextC, duration: dur });
          this.race.stints.push(nextC);
          this.race.curLapPit = { fromComp: prevC, toComp: nextC, duration: dur };
          this.race.events.push({ lap: lapNum, kind: 'info', text: `🔧 PIT STOP ${dur.toFixed(1)}s (${pL} → ${nL})` });
          if (this._mpActive && this.mp?.status === 'connected') {
            this.mp.sendPitEvent(prevC, nextC, dur);
          }
        }
        pit.phase = 'exit';
        pit.limiterOffAnnounced = false;
        pit.entryLatOffset = 0;
        pit.entryYawOffset = 0;
        this.audio.triggerStartLightTone(true);
        this.hud.showToast(`🟢 ${(pit.serviceDuration + pit.repairTotal).toFixed(1)}s STOP — FRESH ${nextC.toUpperCase()} TIRES${pit.repairTotal ? ' & CAR REPAIRED' : ''}!`, 2.4);
      }
    } else if (pit.phase === 'exit') {
      const raceFinished = Boolean(this.race?.isRace && this.race.phase === 'finished');
      const tgt = getPitExitTarget(this.track, pit.s, boxS);
      underLimiterNow = tgt.underLimiter;
      const accelRate = tgt.underLimiter ? 14.8 : (tgt.targetSpeed > pit.speed ? 12.2 : 14.5);
      pit.speed += Math.sign(tgt.targetSpeed - pit.speed) * Math.min(Math.abs(tgt.targetSpeed - pit.speed), accelRate * dt);
      pit.s = ((pit.s + (pit.speed * dt) / arcScale) % total + total) % total;
      pit.entryLatOffset = (pit.entryLatOffset || 0) * Math.exp(-4.2 * dt);
      if (Math.abs(pit.entryLatOffset) < 1e-4) pit.entryLatOffset = 0;
      const tgtAfter = getPitExitTarget(this.track, pit.s, boxS);
      underLimiterNow = tgtAfter.underLimiter;
      pit.lat = tgtAfter.lat + pit.entryLatOffset;

      // Return full manual control immediately at the green PIT LIMITER OFF line (no 500 m post-limiter lockout!).
      // If the checkered flag already fell while inside the pit lane, guide cleanly past the concrete wall first so cooldown never teleports across it.
      const readyForHandoff = raceFinished ? tgtAfter.rejoinReady : !tgtAfter.underLimiter;
      if (!tgtAfter.underLimiter && !pit.limiterOffAnnounced && raceFinished) {
        pit.limiterOffAnnounced = true;
        this.hud.showToast('🏁 RACE FINISHED — GUIDING TO COOLDOWN LAP', 2.0);
      }

      if (readyForHandoff) {
        const spBH = this.track.sampleSmoothAtS(pit.s - 2.5);
        const spAH = this.track.sampleSmoothAtS(pit.s + 2.5);
        const sBH = ((pit.s - 2.5) % total + total) % total;
        const sAH = ((pit.s + 2.5) % total + total) % total;
        const latBH = getPitExitTarget(this.track, sBH, boxS).lat;
        const latAH = getPitExitTarget(this.track, sAH, boxS).lat;
        const handoffYaw = Math.atan2(
          (spAH.x + spAH.rx * latAH) - (spBH.x + spBH.rx * latBH),
          (spAH.z + spAH.rz * latAH) - (spBH.z + spBH.rz * latBH)
        );
        const handoffSpeed = pit.speed;
        const handoffSteer = p.steerAngle || 0;
        const handoffSteerIn = p.steerInput || 0;
        const savedErs = p.ersEnergy;
        p.resetAtS(pit.s, handoffSpeed * 3.6, pit.lat);
        p.yaw = handoffYaw;
        p.vx = Math.sin(handoffYaw) * handoffSpeed;
        p.vz = Math.cos(handoffYaw) * handoffSpeed;
        p.vLong = handoffSpeed;
        p.vLat = 0;
        p.steerAngle = handoffSteer;
        p.steerInput = handoffSteerIn;
        p.gear = p._idealGearForSpeed ? p._idealGearForSpeed(handoffSpeed) : 2;
        p.rpm = p._rpmFromWheelSpeed ? p._rpmFromWheelSpeed(handoffSpeed / 0.36, p.gear) : 8400;
        p.ersEnergy = savedErs;
        p.prevTrackS = p.trackS;
        this._resetPitState();
        this.hud.showToast(
          raceFinished
            ? '🏁 RACE FINISHED — COOLDOWN LAP'
            : '⚡ PIT LIMITER OFF — FULL CONTROL!',
          2.0
        );
        return false; // Same-frame handoff into 240 Hz live F1Physics controls!
      }
    }

    // Update lazy-loaded animated pit crew, jacks & wheel swap (0 draw calls once exited!)
    if (this.pitCrewRig) {
      pit.jackLiftY = this.pitCrewRig.update(pit, this.carModel, pit.prevCompound || 'soft', pit.nextCompound || 'hard', dt);
    } else {
      pit.jackLiftY = 0;
    }

    // Exact guided world trajectory: tight 0.45m chord for zero-crab heading + 3.0m chord for smooth Ackermann steering!
    const spNow = this.track.sampleSmoothAtS(pit.s);
    const arcNow = pit.phase === 'service' ? 1 : computeArcScale(pit.s, pit.entryLatOffset || 0);
    const sampleGuidedWorld = (u) => {
      const sq = ((pit.s + u) % total + total) % total;
      const spQ = this.track.sampleSmoothAtS(sq);
      const baseLat = evalBaseLat(sq);
      const decayArg = Math.max(-0.55, Math.min(0.55, (-4.2 * (u * arcNow)) / Math.max(6.0, pit.speed)));
      const latQ = baseLat + (pit.entryLatOffset || 0) * Math.exp(decayArg);
      return { x: spQ.x + spQ.rx * latQ, z: spQ.z + spQ.rz * latQ };
    };

    const pt0 = { x: spNow.x + spNow.rx * pit.lat, z: spNow.z + spNow.rz * pit.lat };
    const hYaw = 0.45;
    const ptYB = sampleGuidedWorld(-hYaw);
    const ptYA = sampleGuidedWorld(hYaw);
    const hCurv = 3.0;
    const ptB = sampleGuidedWorld(-hCurv);
    const ptA = sampleGuidedWorld(hCurv);
    const yawB = Math.atan2(pt0.x - ptB.x, pt0.z - ptB.z);
    const yawA = Math.atan2(ptA.x - pt0.x, ptA.z - pt0.z);
    let dYaw = yawA - yawB;
    while (dYaw > Math.PI) dYaw -= Math.PI * 2;
    while (dYaw < -Math.PI) dYaw += Math.PI * 2;
    const segLen = Math.max(0.5, 0.5 * (Math.hypot(pt0.x - ptB.x, pt0.z - ptB.z) + Math.hypot(ptA.x - pt0.x, ptA.z - pt0.z)));
    const kappaRight = pit.phase === 'service' ? 0 : (-dYaw / segLen); // + right turn, - left turn

    const targetYaw = pit.phase === 'service'
      ? Math.atan2(spNow.fx, spNow.fz)
      : Math.atan2(ptYA.x - ptYB.x, ptYA.z - ptYB.z);
    if (pit.phase === 'service') {
      let dySvc = targetYaw - p.yaw;
      while (dySvc > Math.PI) dySvc -= Math.PI * 2;
      while (dySvc < -Math.PI) dySvc += Math.PI * 2;
      p.yaw += dySvc * (1 - Math.exp(-14 * dt));
    } else {
      pit.entryYawOffset = (pit.entryYawOffset || 0) * Math.exp(-7.5 * dt);
      if (Math.abs(pit.entryYawOffset) < 1e-4) pit.entryYawOffset = 0;
      p.yaw = targetYaw + pit.entryYawOffset;
    }

    p.x = pt0.x;
    p.y = spNow.y + spNow.ry * pit.lat;
    p.z = pt0.z;
    p.prevTrackS = p.trackS;
    p.trackS = pit.s;
    p.trackLat = pit.lat;
    p.sitOnRoad();
    p.vx = Math.sin(p.yaw) * pit.speed;
    p.vz = Math.cos(p.yaw) * pit.speed;
    p.vLong = pit.speed;
    p.vLat = 0;
    p.speed = pit.speed;
    p.speedKmh = pit.speed * 3.6;
    p.yawRate = -kappaRight * pit.speed; // Three.js Y-up: +yawRate turns LEFT (-kappaRight)
    p.beta = 0;

    // True Ackermann road-wheel steering angle (tracks circuit curvature + pull-in/out counter-steer naturally!)
    const WHEELBASE_M = 3.60;
    const MAX_PIT_STEER = 0.34;
    const tgtSteer = (pit.phase === 'service' || pit.speed < 0.35)
      ? 0
      : Math.max(-MAX_PIT_STEER, Math.min(MAX_PIT_STEER, Math.atan(WHEELBASE_M * kappaRight)));
    p.steerAngle = (p.steerAngle || 0) + (tgtSteer - (p.steerAngle || 0)) * (1 - Math.exp(-14 * dt));
    p.steerInput = Math.max(-1, Math.min(1, p.steerAngle / MAX_PIT_STEER));

    const longAccel = dt > 1e-4 ? (pit.speed - prevSpeed) / dt : 0;
    const latAccel = pit.speed * pit.speed * kappaRight;
    this._clearPitVibrationState(p, longAccel, latAccel);

    p.gear = pit.speed < 1 ? 1 : (p._idealGearForSpeed ? p._idealGearForSpeed(pit.speed) : (underLimiterNow ? 1 : 4));
    p.throttle = pit.phase === 'service' ? 0 : (underLimiterNow ? 0.34 : 0.78);
    p.brake = pit.phase === 'entry' && pit.speed > PIT_LIMIT_MPS + 1.5 ? 0.65 : 0;
    const atPitLimit = pit.phase !== 'service' && underLimiterNow && pit.speed >= PIT_LIMIT_MPS - 0.6;
    if (pit.phase === 'service') {
      p.rpm = 4600;
    } else if (underLimiterNow) {
      const wheelRpm = p._rpmFromWheelSpeed
        ? p._rpmFromWheelSpeed(pit.speed / 0.36, p.gear)
        : 7200 + (pit.speed / PIT_LIMIT_MPS) * 2000;
      const ecuFlutter = atPitLimit ? Math.sin(this.simTime * 26) * 22 : 0;
      p.rpm = Math.max(4600, wheelRpm + ecuFlutter);
    } else {
      p.rpm = p._rpmFromWheelSpeed ? p._rpmFromWheelSpeed(pit.speed / 0.36, p.gear) : 9800;
    }
    p.limiterCut = false; // No harsh 28 Hz full spark-cut rev-limiter stutter at 80 km/h
    p.tcCut = atPitLimit ? 0.18 : 0; // Subtle selective-cylinder F1 pit-limiter ECU purr
    p.currentSurface = 'PIT LANE';
    for (const w of p.wheels) {
      w.omega = pit.speed / 0.36;
      w.spinAngle += w.omega * dt;
      w.steerAngle = w.isFront ? p.steerAngle : 0;
    }
    this._renderPitOverlay();
    return true;
  }

  /** Smooth post-race F1 victory / cooldown lap auto-driver so crossing the checkered flag never crashes into T1! */
  _stepCooldownAutoDrive(dt) {
    if (this.quali.stage !== 'done' && (!this.race.isRace || this.race.phase !== 'finished')) return false;
    const p = this.physics;
    const total = this.track.totalLength;
    const n = this.track.count;

    // Sample gentle corner-aware cooldown speed (~65 km/h hairpins -> ~108 km/h straights)
    const idx = Math.floor(((p.trackS % total) / total) * n) % n;
    const tblV = this.ai?.speedTable ? this.ai.speedTable[idx] : 55;
    const targetV = Math.max(18.0, Math.min(30.0, tblV * 0.44));
    this._autoDriveCar(dt, targetV);
    return true;
  }

  /** Moves the car along the racing line without its physics, towards speed `targetV` (m/s). */
  _autoDriveCar(dt, targetV) {
    const p = this.physics;
    const total = this.track.totalLength;
    const idx = Math.floor(((p.trackS % total) / total) * this.track.count) % this.track.count;
    const curV = Number.isFinite(p.speed) ? p.speed : targetV;
    const decelRate = curV > targetV ? (curV > 45 ? 24.0 : 12.5) : targetV > 31 ? 14 : 6.5;
    const nextV = curV + Math.sign(targetV - curV) * Math.min(Math.abs(targetV - curV), decelRate * dt);

    const nextS = ((p.trackS + nextV * dt) % total + total) % total;
    const sp = this.track.sampleSmoothAtS(nextS);
    const prevLat = Number.isFinite(p.trackLat) ? p.trackLat : sp.racingLine;
    const clampedLat = Math.max(-(sp.hw - 1.5), Math.min(sp.hw - 1.5, prevLat));
    const nextLat = clampedLat + (sp.racingLine - clampedLat) * Math.min(1, dt * 2.4);

    // Centered C1 heading + gentle front-wheel steer visual
    const halfSpan = 2.6;
    const spBack = this.track.sampleSmoothAtS(nextS - halfSpan);
    const spAhead = this.track.sampleSmoothAtS(nextS + halfSpan);
    const bx = spBack.x + spBack.rx * nextLat;
    const bz = spBack.z + spBack.rz * nextLat;
    const ax = spAhead.x + spAhead.rx * nextLat;
    const az = spAhead.z + spAhead.rz * nextLat;
    const targetYaw = Math.atan2(ax - bx, az - bz);
    let dy = targetYaw - p.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    p.yaw += dy * (1 - Math.exp(-10 * dt));

    p.x = sp.x + sp.rx * nextLat;
    p.y = sp.y + sp.ry * nextLat;
    p.z = sp.z + sp.rz * nextLat;
    p.prevTrackS = p.trackS;
    p.trackS = nextS;
    p.trackLat = nextLat;
    p.sitOnRoad();

    const sinY = Math.sin(p.yaw), cosY = Math.cos(p.yaw);
    p.vx = sinY * nextV;
    p.vz = cosY * nextV;
    p.vLong = nextV;
    p.vLat = 0;
    p.speed = nextV;
    p.speedKmh = nextV * 3.6;
    p.yawRate = dy * 2.5;
    p.beta = 0;
    p.axFilt = (nextV - curV) / Math.max(1e-4, dt);
    p.ayFilt = 0;
    p.drsRequested = false;
    p.drsActive = false;
    p.ersActive = false;
    p.throttle = curV < targetV - 0.3 ? 0.24 : 0.12;
    p.brake = curV > targetV + 1.2 ? Math.min(0.7, (curV - targetV) / 28) : 0;
    if (nextV < 31) {
      p.gear = nextV < 21 ? 2 : nextV < 28 ? 3 : 4;
      p.rpm = 5600 + (nextV / 30) * 2800;
    } else {
      p.gear = 3;
      while (p.gear < 8 && p._rpmFromWheelSpeed(nextV / 0.36, p.gear) > 10800) p.gear++;
      p.rpm = p._rpmFromWheelSpeed(nextV / 0.36, p.gear);
      p.throttle = curV < targetV ? 0.8 : 0.3;
    }
    p.limiterCut = false;
    p.barrierHit = 0;
    p.offWheelCount = 0;
    p.currentSurface = 'ASPHALT';

    const curvNow = this.ai?.lineCurv ? this.ai.lineCurv[idx] : 0;
    const tgtSteer = Math.max(-0.32, Math.min(0.32, -curvNow * 4.2));
    p.steerAngle += (tgtSteer - p.steerAngle) * Math.min(1, dt * 8);
    p.steerInput = p.steerAngle / 0.32;

    for (const w of p.wheels) {
      w.omega = nextV / 0.36;
      w.spinAngle += w.omega * dt;
      w.steerAngle = w.isFront ? p.steerAngle : 0;
      w.lockup = 0;
      w.wheelspin = 0;
      w.skidIntensity = 0;
    }
  }

  _toggleSetupDrawer() {
    const drawer = document.getElementById('setup-drawer');
    if (!drawer) return;
    this._setSetupDrawerOpen(drawer.classList.contains('hidden'));
  }

  /** Picks how the engine sounds: 'deep', 'v6' or 'v10'. Remembered on this device and in the player's account. */
  _setEngineSound(val, announce = true) {
    this.audio.setProfile(val);
    const now = this.audio.profile;
    this._syncPillGroup('setup-sound', now);
    const label = document.getElementById('hud-engine-sound');
    if (label) label.textContent = ENGINE_SOUNDS[now].short;
    if (!announce) return;
    this.audio.saveProfile();
    this._scheduleCloudSettings();
    this.hud.showToast(`ENGINE SOUND: ${ENGINE_SOUNDS[now].name}`, 1.8);
  }

  _cycleEngineSound() {
    this.audio.init();
    const all = Object.keys(ENGINE_SOUNDS);
    this._setEngineSound(all[(all.indexOf(this.audio.profile) + 1) % all.length]);
  }

  /** Feed live telemetry (position, gaps, tyre wear, damage) to the race engineer TeamRadio. */
  _tickTeamRadio(dt) {
    if (!this.radio || this.radio.mode === 'off' || this.radio.chatter === 'none') return;
    const p = this.physics;
    const r = this.race;
    let pos = 1;
    let ahead = null;
    let behind = null;
    if (r?.isRace && r.phase === 'racing' && this.ai?.cars?.length) {
      const myDist = r.playerRaceDist || 0;
      const refSpeed = Math.max(28, p.speed || 45);
      let bestAheadM = Infinity;
      let bestBehindM = Infinity;
      for (const c of this.ai.cars) {
        if (!c || c.hidden) continue;
        const d = (c.raceDist ?? 0) - myDist;
        if (d > 0) {
          pos++;
          if (d < bestAheadM) {
            bestAheadM = d;
            ahead = { code: c.code || 'DRV', gap: d / Math.max(28, c.speed || refSpeed) };
          }
        } else if (d < 0 && -d < bestBehindM) {
          bestBehindM = -d;
          behind = { code: c.code || 'DRV', gap: -d / refSpeed };
        }
      }
    }
    let worstWheelIdx = 0;
    let worstWear = 0;
    if (p.wheels) {
      for (let i = 0; i < 4; i++) {
        const w = p.wheels[i]?.wear || 0;
        if (w > worstWear) { worstWear = w; worstWheelIdx = i; }
      }
    }
    const dParts = p.damage?.parts || null;
    const damageSum = dParts ? ((dParts.wingL || 0) + (dParts.wingR || 0) + (dParts.floor || 0) + (dParts.rear || 0)) : 0;
    const spinning = Math.abs(p.yawRate || 0) > 1.8 || (p.speedKmh > 25 && (p.offWheelCount || 0) >= 4);
    this.radio.update(dt, {
      trackName: this.track?.name || this.trackId || '',
      started: this.started,
      paused: this.paused,
      replay: Boolean(this.replay?.active),
      isRace: Boolean(r?.isRace),
      phase: r?.phase || 'free',
      pos,
      ahead,
      behind,
      displayLap: r?.displayLap || 1,
      totalLaps: r?.totalLaps || 0,
      maxTireWear: p.maxTireWear || worstWear,
      worstWheelIdx,
      compound: p.setup?.compound || p.compound || 'soft',
      damageParts: dParts,
      damageSum,
      spinning,
      inPit: Boolean(this.pit && this.pit.phase && this.pit.phase !== 'none') || Boolean(r?.inPitLane),
      overtakeAvailable: Boolean(p.overtakeAvailable),
      ersEnergy: p.ersEnergy ?? 0,
      speedKmh: p.speedKmh || 0,
    });
  }

  _toggleAudio() {
    this.audio.init();
    const muted = this.audio.toggleMute();
    this.radio?.setMuted(muted);
    document.getElementById('btn-sound').textContent = muted ? '🔇' : '🔊';
  }

  _readControls() {
    // Customizable driving layout (default: Q = Throttle, A = Brake, O = Steer Left, P = Steer Right).
    // Arrow keys also remain active as an accessibility alternate when arrowAltEnabled is checked.
    const kb = this.keyBindings;
    let throttle = kb.isDriveHeld(this.keys, 'throttle') ? 1 : 0;
    let brake = kb.isDriveHeld(this.keys, 'brake') ? 1 : 0;
    let steer = 0;
    if (kb.isDriveHeld(this.keys, 'steerLeft')) steer -= 1;
    if (kb.isDriveHeld(this.keys, 'steerRight')) steer += 1;
    let ers = this.keys.has(kb.get('ers'));
    let drsToggle = this.drsToggleQueued;
    this.drsToggleQueued = false;
    let shiftDir = this.shiftQueued;
    this.shiftQueued = null;

    // Auto-detect Gamepad (DualSense / Xbox / Steering Wheel)
    let gpActive = false;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads && Array.from(pads).find((p) => p && p.connected);
    if (gp) {
      const dead = (v, dz = 0.06) => (Math.abs(v) < dz ? 0 : Math.sign(v) * ((Math.abs(v) - dz) / (1 - dz)));
      const rawStick = dead(gp.axes[0] || 0, 0.07);
      // Slight cubic precision near center for silky F1 steering
      const gpSteer = Math.sign(rawStick) * Math.pow(Math.abs(rawStick), 1.35);
      const gpThr = gp.buttons[7] ? gp.buttons[7].value : 0; // R2 / RT
      const gpBrk = gp.buttons[6] ? gp.buttons[6].value : 0; // L2 / LT

      if (Math.abs(gpSteer) > 0.01 || gpThr > 0.02 || gpBrk > 0.02) {
        gpActive = true;
        steer = gpSteer;
        throttle = gpThr;
        brake = gpBrk;
      }
      if (gp.buttons[1]?.pressed || gp.buttons[5]?.pressed) ers = true; // Circle/B or R1/RB

      const gpDrs = Boolean(gp.buttons[0]?.pressed || gp.buttons[3]?.pressed); // Cross/A or Triangle/Y
      if (gpDrs && !this.prevGpDrs) drsToggle = true;
      this.prevGpDrs = gpDrs;

      const gpCam = Boolean(gp.buttons[2]?.pressed); // Square/X
      if (gpCam && !this.prevGpCam && this.started) this.cycleCamera();
      this.prevGpCam = gpCam;

      const gpReset = Boolean(gp.buttons[8]?.pressed);
      if (gpReset && !this.prevGpReset && this.started) this.resetOnTrack();
      this.prevGpReset = gpReset;

      // Dual-motor haptic feedback for understeer scrub, oversteer breakaway, and kerbs!
      const act = gp.vibrationActuator;
      if (act && act.playEffect && this.started && !this.paused) {
        const kHScale = Math.max(0.25, Math.min(1.5, (this.physics.kerbHeightMax || 0.052) / 0.056));
        const weak = Math.min(1, this.physics.frontScrubAudio * 0.85 + (this.physics.kerbRumbleFront || this.physics.kerbRumbleAudio) * 0.45 + this.physics.damage.effects.shake * 0.35 * Math.min(1, this.physics.speed / 60));
        const strong = Math.min(1, this.physics.rearHowlAudio * 0.65 + this.physics.kerbRumbleAudio * 0.68 * kHScale + (this.physics.kerbPlankStrike || 0) * 0.55 + this.physics.barrierHit);
        if (weak > 0.05 || strong > 0.05) {
          act.playEffect('dual-rumble', { duration: 45, weakMagnitude: weak, strongMagnitude: strong }).catch(() => {});
        }
      }
    }
    this.usingGamepad = gpActive;

    if (this.touch?.active && !gpActive) {
      const t = this.touch.read(this.physics);
      return { throttle: t.throttle, brake: t.brake, steer: t.steer, ers: t.ers, drsToggle: drsToggle || t.drsToggle, shiftDir, gamepad: true };
    }

    return { throttle, brake, steer, ers, drsToggle, shiftDir, gamepad: gpActive };
  }

  _formatLap(sec) {
    const m = Math.floor(sec / 60);
    const rem = sec - m * 60;
    const s = Math.floor(rem);
    const ms = Math.floor((rem - s) * 1000 + 1e-6); // saved times are exact thousandths: do not lose one to rounding
    return `${m}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
  }

  _updateLapTiming(dt) {
    const p = this.physics;
    const t = this.timing;
    if (!this.started || this.paused) return;

    const total = this.track.totalLength;
    const prevS = t.lastTrackS;
    const s = p.trackS;
    const prevLapTime = t.lapTime;
    t.lapTime += dt;

    // Record live 100m split table for instant delta display (only while moving forward!)
    if (p.vLong > 1) {
      const bin = Math.min(t.curSplitsByS.length - 1, Math.floor(s / 100));
      if (t.curSplitsByS[bin] === 0) {
        t.curSplitsByS[bin] = t.lapTime;
      }
      if (t.bestSplitsByS && t.bestSplitsByS[bin] > 0) {
        t.liveDelta = t.lapTime - t.bestSplitsByS[bin];
      }
    }

    // Reliable frame-persistent sector transitions (never clobbered by 240 Hz substeps!)
    const secs = this.track.sectors;
    if (p.vLong > 0 && secs.length >= 2) {
      if (t.currentSector === 0 && prevS < secs[0].end && s >= secs[0].end && s < secs[1].end) {
        const frac = (secs[0].end - prevS) / Math.max(1e-4, s - prevS);
        const crossT = prevLapTime + dt * Math.max(0, Math.min(1, frac));
        const st = crossT - t.sectorStartTime;
        t.lastSectors[0] = st;
        this._showSectorTime(0, st);
        if (t.lapValid && st < t.bestSectors[0]) t.bestSectors[0] = st;
        t.sectorStartTime = crossT;
        t.currentSector = 1;
        t.sectorsHit++;
      } else if (t.currentSector === 1 && prevS < secs[1].end && s >= secs[1].end) {
        const frac = (secs[1].end - prevS) / Math.max(1e-4, s - prevS);
        const crossT = prevLapTime + dt * Math.max(0, Math.min(1, frac));
        const st = crossT - t.sectorStartTime;
        t.lastSectors[1] = st;
        this._showSectorTime(1, st);
        if (t.lapValid && st < t.bestSectors[1]) t.bestSectors[1] = st;
        t.sectorStartTime = crossT;
        t.currentSector = 2;
        t.sectorsHit++;
      }
    }

    // Reliable Start/Finish line wrap detection using frame-persistent lastTrackS!
    const crossedForward = prevS > total - 420 && s < 420 && p.vLong > 0.5;
    if (crossedForward) {
      const distBefore = total - prevS;
      const frac = distBefore / Math.max(1e-4, distBefore + s);
      const crossLapTime = prevLapTime + dt * Math.max(0, Math.min(1, frac));
      const remainderDt = dt * (1 - Math.max(0, Math.min(1, frac)));

      const isCompleteLap = crossLapTime > 38 && t.sectorsHit >= 2;
      this.lapLab.onLine(crossLapTime, isCompleteLap, t.lapValid);
      if (isCompleteLap) {
        const s3 = crossLapTime - t.sectorStartTime;
        t.lastSectors[2] = s3;
        const s3Best = t.lapValid && s3 < t.bestSectors[2];

        const isNewBest = t.lapValid && crossLapTime < t.bestLap;
        // The lap time at the top, with its three sectors (the best ones marked) and, in a race, the gaps
        const sectorBest = t.lapValid
          ? [t.lastSectors[0] > 0 && t.lastSectors[0] <= t.bestSectors[0], t.lastSectors[1] > 0 && t.lastSectors[1] <= t.bestSectors[1], s3Best]
          : [false, false, false];
        this.hud.showSplit({
          label: `LAP ${t.lap}${!t.lapValid ? ' · INVALID' : isNewBest ? ' · BEST LAP' : ''}`,
          time: this._formatLap(crossLapTime),
          delta: !Number.isFinite(t.bestLap) ? '' : `${crossLapTime < t.bestLap ? '−' : '+'}${Math.abs(crossLapTime - t.bestLap).toFixed(3)}`,
          tone: !t.lapValid ? 'invalid' : isNewBest ? 'best' : 'slower',
          sectors: [0, 1, 2].map((i) => ({ name: `S${i + 1}`, text: (i === 2 ? s3 : t.lastSectors[i]) > 0 ? (i === 2 ? s3 : t.lastSectors[i]).toFixed(3) : '—', best: sectorBest[i] })),
          isLap: true,
        }, 6.5);
        if (s3Best) t.bestSectors[2] = s3;
        if (isNewBest) {
          t.bestLap = crossLapTime;
          t.bestSplitsByS = new Float32Array(t.curSplitsByS);
        }

        // Record into recent laps history (newest first, up to 5 laps) & full F1 post-race timing sheet!
        t.recentLaps.unshift({ lap: t.lap, time: crossLapTime });
        if (t.recentLaps.length > 5) t.recentLaps.pop();
        t.historyVersion = (t.historyVersion || 0) + 1;

        if (this.race && this.race.isRace && (this.race.phase === 'racing' || this.race.lapRecords.length < this.race.totalLaps)) {
          const r = this.race;
          const lapComp = r.curLapPit ? r.curLapPit.fromComp : (p.setup.compound || 'soft');
          r.lapRecords.push({
            lap: r.lapRecords.length + 1,
            time: crossLapTime,
            s1: t.lastSectors[0] > 0 ? t.lastSectors[0] : 0,
            s2: t.lastSectors[1] > 0 ? t.lastSectors[1] : 0,
            s3: s3 > 0 ? s3 : 0,
            compound: lapComp,
            valid: t.lapValid,
            pitted: Boolean(r.curLapPit),
            pitTo: r.curLapPit ? r.curLapPit.toComp : null,
            pitDur: r.curLapPit ? r.curLapPit.duration : 0,
            warnings: r.curLapWarnings || 0,
            penaltyAdded: r.curLapPenalty || 0,
            maxSpeedKmh: Math.round(r.curLapMaxSpeed || p.speedKmh || 0),
          });
          r.curLapWarnings = 0;
          r.curLapPenalty = 0;
          r.curLapPit = null;
          r.curLapMaxSpeed = 0;
        }

        const isNewSessionBest = t.lapValid && crossLapTime < t.sessionBestLap;
        if (isNewSessionBest) t.sessionBestLap = crossLapTime;
        t.sessionLapsCompleted = (t.sessionLapsCompleted || 0) + 1;
        if (!this.championship.active) profileStore.countLap(this.trackId);
        this.ghost.commitLap(isNewBest, isNewSessionBest);
        if (isNewBest) this._savePersonalBest();
        const wasValid = t.lapValid;
        t.lapValid = !t.nextLapInvalid;
        t.nextLapInvalid = false;
        t.lap++;
        this.quali.onLine(crossLapTime, wasValid);
      } else {
        // Out-lap from standing grid P1 or corner teleport: reset timer cleanly to 0:00.000!
        this.ghost.commitLap(false, false);
        t.lastSectors = [0, 0, 0];
        if (this.quali.active) {
          this.quali.onLine(null);
        } else if (crossLapTime > 3.5) {
          this.hud.showToast(`LAP ${t.lap} STARTED`, 1.8);
        }
      }

      t.lapTime = remainderDt;
      t.currentSector = 0;
      t.sectorsHit = 0;
      t.sectorStartTime = 0;
      t.curSplitsByS.fill(0);
      t.liveDelta = NaN;
    }

    t.lastTrackS = s;
    this.ghost.recordFrame(dt, t.lapTime, p);
    // Initiate ghost car ONLY after the first full lap of the current race/session is completed!
    // In Grand Prix / Track Day, use only this session's best lap so a new race never picks up the last race's ghost.
    if (this.ghostEnabled && (t.sessionLapsCompleted || 0) >= 1) {
      const useSessionOnly = this.sessionMode !== 'timetrial';
      this.ghost.updatePlayback(t.lapTime, useSessionOnly);
    } else {
      this.ghost.hide();
    }
  }

  _updateCamera(dt) {
    if (this.customCamera) {
      if (this.carModel.tCamPod) this.carModel.tCamPod.visible = true;
      if (this.carModel.helmetGrp) this.carModel.helmetGrp.visible = true;
      this.camera.position.set(...this.customCamera.pos);
      this.camera.lookAt(...this.customCamera.look);
      if (this.customCamera.fov && Math.abs(this.camera.fov - this.customCamera.fov) > 0.1) {
        this.camera.fov = this.customCamera.fov;
        this.camera.updateProjectionMatrix();
      }
      return;
    }

    const p = this.physics;

    // Title screen dramatic slow cinematic pan around the F1 car on the Interlagos P1 Grid!
    if (!this.started) {
      if (this.carModel.tCamPod) this.carModel.tCamPod.visible = true;
      if (this.carModel.helmetGrp) this.carModel.helmetGrp.visible = true;
      const a = this.simTime * 0.18 + 0.55;
      const cx = p.x + Math.sin(p.yaw + a) * 6.8;
      const cz = p.z + Math.cos(p.yaw + a) * 6.8;
      this.camera.position.set(cx, p.y + 2.05 + Math.sin(this.simTime * 0.4) * 0.25, cz);
      this.camera.lookAt(p.x, p.y + 0.65, p.z + Math.cos(p.yaw) * 0.8);
      return;
    }

    const mode = CAMERA_MODES[this.camIndex];
    const isLookBack = Boolean(
      !this.menuOpen &&
      !this.setupOpen &&
      !this.mpOverlay?.isOpen &&
      !this.replay?.active &&
      this.keys.has(this.keyBindings.get('lookBack'))
    );
    if (this._wasLookBack !== isLookBack || (isLookBack && this._lastLookBackMode !== mode)) {
      this._wasLookBack = isLookBack;
      this._lastLookBackMode = mode;
      if (this.hud?.elCamName) {
        this.hud.elCamName.textContent = isLookBack ? `${mode} ◀` : mode;
      }
    }

    const sinY = Math.sin(p.yaw);
    const cosY = Math.cos(p.yaw);
    const fwd = this._tmpCamFwd.set(sinY, Math.sin(p.roadPitch), cosY).normalize();
    const rgt = this._tmpCamRgt.set(-cosY, Math.sin(p.roadBank), sinY).normalize();
    const up = this._tmpCamUp.crossVectors(rgt, fwd).normalize();
    this.camera.up.set(0, 1, 0);

    // Controlled side-biased chassis tremor on kerbs, scrub & rear axle-tramp wheelspin (frozen when paused/parked/pit!)
    const spinAmt = p.wheelspinAmount || 0;
    const isActiveMotion = !this.paused && (p.speed > 0.25 || spinAmt > 0.08);
    if (isActiveMotion) {
      this.shakePhase += dt * (38 + p.speed * 0.45 + spinAmt * 22);
    }
    const kRumbleL = isActiveMotion ? (p.kerbRumbleLeft || 0) : 0;
    const kRumbleR = isActiveMotion ? (p.kerbRumbleRight || 0) : 0;
    const kPlank = isActiveMotion ? (p.kerbPlankStrike || 0) : 0;
    const kTooth = p.kerbToothPitch || 0.85;
    const kHScale = Math.max(0.22, Math.min(1.5, (p.kerbHeightMax || 0.052) / 0.056));
    const kSaw = isActiveMotion ? Math.sin(((p.trackS || 0) / kTooth) * Math.PI * 2) : 0;
    // Asymmetric roll tremor: when LEFT wheels hit a tall kerb, the LEFT side of the horizon bounces/trembles harder!
    const kSideDiff = kRumbleL - kRumbleR;
    const camKerbRoll = isActiveMotion
      ? (kSideDiff * (0.35 + 0.65 * kSaw) * 0.0088 * kHScale + kPlank * Math.sin(this.shakePhase * 2.9) * 0.0045)
      : 0;
    const wingShake = p.damage.effects.shake * Math.min(1, (p.speed / 75) ** 2); // a broken wing shakes the car at speed
    const shakeMag = isActiveMotion
      ? p.kerbRumbleAudio * 0.0068 * kHScale + kPlank * 0.0055 + p.frontScrubAudio * 0.005 + spinAmt * 0.0042 + p.barrierHit * 0.075 + wingShake * 0.0075
      : 0;
    const shX = Math.sin(this.shakePhase * 1.7) * shakeMag - kSideDiff * kSaw * 0.0038 * kHScale;
    const shY = Math.cos(this.shakePhase * 2.3) * shakeMag + kPlank * Math.abs(kSaw) * 0.0055;

    // Show T-Cam roll-hoop pod & airbox rim in external/nose/customCamera views; hide inside T-CAM, T-CAM HI, or COCKPIT rear glance!
    const isTCamMode = (mode === 'T-CAM' || mode === 'T-CAM HI') && !this.customCamera;
    const hideRollHoopForLens = isTCamMode || (mode === 'COCKPIT' && isLookBack && !this.customCamera);
    if (this.carModel.tCamPod) {
      this.carModel.tCamPod.visible = !hideRollHoopForLens;
    }
    if (this.carModel.airboxRimGroup) {
      this.carModel.airboxRimGroup.visible = !hideRollHoopForLens;
    }
    // The COCKPIT camera sits at the driver's eyes, inside the helmet: hide our own helmet so the visor never blocks the view
    if (this.carModel.helmetGrp) {
      this.carModel.helmetGrp.visible = !(mode === 'COCKPIT' && !isLookBack);
    }

    // Fixed broadcast vertical FOV (Hor+): T-CAM (67.5° crisp broadcast) & T-CAM HI (72° classic higher/further-back overhead view!)
    const targetFov =
      mode === 'COCKPIT'  ? (isLookBack ? 70 : 66) + p.speed * 0.09 :
      mode === 'T-CAM'    ? (isLookBack ? 72.0 : 67.5) + p.speed * 0.085 :
      mode === 'T-CAM HI' ? (isLookBack ? 75.0 : 72.0) + p.speed * 0.10 :
      mode === 'NOSE' && isLookBack ? 68 + p.speed * 0.10 :
                            58 + p.speed * 0.16;
    // The view widens a touch as Boost or Active Aero comes in, so you feel it as well as see it
    const modeFov = this._reducedMotion?.matches ? 0 : this.modeFx.boost * 2.0 + this.modeFx.aero * 1.0;
    this.camera.fov += (targetFov + modeFov - this.camera.fov) * Math.min(1, dt * 8);
    this.camera.updateProjectionMatrix();

    if (isTCamMode) {
      const isHigh = mode === 'T-CAM HI';
      if (isLookBack) {
        // Rear-facing F1 TV roll-hoop onboard looking back over the 2026 dorsal spine, shark fin & rear wing!
        const rFwd = isHigh ? -0.26 : -0.42;
        const rUp = isHigh ? 1.38 : 1.24;
        const rPitch = isHigh ? -0.105 : -0.075;
        const pos = this._tmpCamPos.set(p.x, p.y, p.z)
          .addScaledVector(fwd, rFwd)
          .addScaledVector(up, rUp + p.heave * 0.42 + (this.pit?.jackLiftY || 0) * 0.85)
          .addScaledVector(rgt, shX * 0.5);
        pos.y += shY * 0.5;
        const look = this._tmpCamLook.set(
          pos.x - sinY * 28,
          pos.y + Math.sin(-p.roadPitch + rPitch) * 28,
          pos.z - cosY * 28
        );
        this.camera.position.copy(pos);
        this.camera.lookAt(look);
        return;
      }

      // Both T-CAM and T-CAM HI stay strictly centered laterally (ZERO side offset!) with airbox rim hidden behind lens:
      // - T-CAM: crisp forward broadcast framing (~44% car, ~56% track)
      // - T-CAM HI: classic slightly further back & slightly higher overhead view showing full painted helmet crown & cockpit!
      const pitBlendTarget = this.pit?.phase === 'service' ? 1 : 0;
      this._pitCamBlend = (this._pitCamBlend || 0) + (pitBlendTarget - (this._pitCamBlend || 0)) * Math.min(1, dt * 6.5);
      const pb = this._pitCamBlend;
      // T-CAM sits where the real one does (on the roll hoop, a little behind and above the helmet) and looks down 17
      // degrees, so the crown of the helmet fills the bottom of the picture as on TV. It used to look 7 degrees down from
      // right above the helmet, which left the helmet out of the picture altogether.
      const baseFwd = isHigh ? -0.34 : -0.22;
      const baseUp = isHigh ? 1.245 : 1.13;
      const basePitch = isHigh ? -0.158 : -0.30;
      const pos = this._tmpCamPos.set(p.x, p.y, p.z)
        .addScaledVector(fwd, baseFwd - pb * 0.55)
        .addScaledVector(up, baseUp + pb * 0.36 + (p.heave * 0.42) + (this.pit?.jackLiftY || 0) * 0.85)
        .addScaledVector(rgt, shX + p.beta * -0.042);
      pos.y += shY;

      const velYaw = p.vLong > 8 ? Math.atan2(p.vx, p.vz) : p.yaw;
      let slipLag = velYaw - p.yaw;
      while (slipLag > Math.PI) slipLag -= Math.PI * 2;
      while (slipLag < -Math.PI) slipLag += Math.PI * 2;
      const lookYaw = p.yaw + Math.max(-0.14, Math.min(0.14, slipLag * 0.19));

      const look = this._tmpCamLook.set(
        pos.x + Math.sin(lookYaw) * 28,
        pos.y + Math.sin(p.roadPitch + basePitch - pb * 0.065) * 28,
        pos.z + Math.cos(lookYaw) * 28
      );
      this.camera.position.copy(pos);
      this.camera.up.set(rgt.x * camKerbRoll, 1, rgt.z * camKerbRoll).normalize();
      this.camera.lookAt(look);
      return;
    }

    if (mode === 'COCKPIT') {
      const motion = this.graphics.motion;
      if (isLookBack) {
        // Clear helmet-top rear glance rising cleanly above the carbon headrest & hollow airbox duct
        const pos = this._tmpCamPos.set(p.x, p.y, p.z)
          .addScaledVector(fwd, -0.34)
          .addScaledVector(up, 1.16 + p.heave * 0.48 * motion)
          .addScaledVector(rgt, shX * 0.32 * motion);
        pos.y += shY * 0.32 * motion;
        const look = this._tmpCamLook.set(
          pos.x - sinY * 26,
          pos.y + Math.sin(-p.roadPitch - 0.065) * 26,
          pos.z - cosY * 26
        );
        this.camera.position.copy(pos);
        this.camera.lookAt(look);
        return;
      }

      // Sim-playable steady visor view: gentle damped apex gaze (max ±1.5°) & subtle lateral lean so keyboard taps never whip the horizon!
      const gazeAlpha = 1 - Math.exp(-4.2 * dt);
      const latAlpha = 1 - Math.exp(-5.0 * dt);
      const targetLat = Math.max(-0.014, Math.min(0.014, -p.ayFilt * 0.00038));
      this._cockpitLatShift = (this._cockpitLatShift || 0) + (targetLat - (this._cockpitLatShift || 0)) * latAlpha;

      // Real driver's-eye position: behind the visor, BELOW the halo hoop (the old 0.90 m point was above the helmet
      // crown, level with the halo, so the hoop sat right across the horizon).
      const eye = this.carModel.driverEye || { up: 0.739, fwd: 0.235 };
      const pos = this._tmpCamPos.set(p.x, p.y, p.z)
        .addScaledVector(fwd, eye.fwd)
        .addScaledVector(up, eye.up + p.heave * 0.48 * motion)
        .addScaledVector(rgt, (this._cockpitLatShift + shX * 0.32) * motion);
      pos.y += shY * 0.32 * motion;

      const velYaw = p.vLong > 8 ? Math.atan2(p.vx, p.vz) : p.yaw;
      let slipLag = velYaw - p.yaw;
      while (slipLag > Math.PI) slipLag -= Math.PI * 2;
      while (slipLag < -Math.PI) slipLag += Math.PI * 2;
      const targetGaze = -p.steerInput * 0.026 + Math.max(-0.028, Math.min(0.028, slipLag * 0.032));
      this._cockpitGaze = (this._cockpitGaze || 0) + (targetGaze - (this._cockpitGaze || 0)) * gazeAlpha;

      const lookYaw = p.yaw + this._cockpitGaze * motion;
      const look = this._tmpCamLook.set(
        pos.x + Math.sin(lookYaw) * 26,
        pos.y + Math.sin(p.roadPitch - 0.055) * 26,
        pos.z + Math.cos(lookYaw) * 26
      );
      this.camera.position.copy(pos);
      this.camera.up.set(rgt.x * camKerbRoll * motion, 1, rgt.z * camKerbRoll * motion).normalize();
      this.camera.lookAt(look);
      return;
    }

    if (mode === 'NOSE') {
      if (isLookBack) {
        // Iconic F1 nose-cone reverse onboard staring straight back at wishbones, Halo, helmet & 2026 hexagonal airbox!
        const pos = this._tmpCamPos.set(p.x, p.y, p.z)
          .addScaledVector(fwd, 2.38)
          .addScaledVector(up, 0.74 + p.heave * 0.8);
        const look = this._tmpCamLook.set(
          pos.x - sinY * 26,
          pos.y + Math.sin(-p.roadPitch + 0.035) * 26,
          pos.z - cosY * 26
        );
        this.camera.position.copy(pos);
        this.camera.lookAt(look);
        return;
      }

      const pos = this._tmpCamPos.set(p.x, p.y, p.z)
        .addScaledVector(fwd, 2.35)
        .addScaledVector(up, 0.56 + p.heave);
      const look = this._tmpCamLook.copy(pos).addScaledVector(fwd, 32).addScaledVector(up, -0.7);
      this.camera.position.copy(pos);
      this.camera.up.set(rgt.x * camKerbRoll, 1, rgt.z * camKerbRoll).normalize();
      this.camera.lookAt(look);
      return;
    }

    if (mode === 'CHASE') {
      // Rigid polar-arm F1 chase camera (NO world-space camPos.lerp!) so the car stays dead-planted & centered
      // regardless of speed (300 km/h) or frame-time variation — zero surging, drifting, or hunting!
      const slipCue = p.vLong > 12 ? Math.max(-0.08, Math.min(0.08, p.beta * 0.12)) : 0;
      const targetYaw = p.yaw + slipCue;
      let dy = targetYaw - this.camSmoothYaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      const yawAlpha = 1 - Math.exp(-22 * dt);
      this.camSmoothYaw += dy * yawAlpha;

      const pitchAlpha = 1 - Math.exp(-10 * dt);
      this.camSmoothPitch += (p.roadPitch - this.camSmoothPitch) * pitchAlpha;

      const cSin = Math.sin(this.camSmoothYaw);
      const cCos = Math.cos(this.camSmoothYaw);
      if (isLookBack) {
        // Front-to-rear reverse chase camera framing the full front silhouette of the 2026 F1 car & rivals behind!
        const frontDist = 5.45 + p.speed * 0.008;
        const camH = 1.88 + Math.sin(this.camSmoothPitch) * 1.15;
        this.camPos.set(
          p.x + cSin * frontDist + shX * 0.35,
          p.y + camH + shY * 0.35,
          p.z + cCos * frontDist
        );
        this.camLook.set(
          p.x - cSin * 6.5,
          p.y + 0.86 - Math.sin(this.camSmoothPitch) * 2.2,
          p.z - cCos * 6.5
        );
        this.camera.position.copy(this.camPos);
        this.camera.lookAt(this.camLook);
        return;
      }

      const backDist = 5.75 + p.speed * 0.008;
      const camH = 1.96 - Math.sin(this.camSmoothPitch) * 1.15;

      this.camPos.set(
        p.x - cSin * backDist + shX * 0.35,
        p.y + camH + shY * 0.35,
        p.z - cCos * backDist
      );
      this.camLook.set(
        p.x + cSin * 6.5,
        p.y + 0.88 + Math.sin(this.camSmoothPitch) * 2.2,
        p.z + cCos * 6.5
      );
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
      return;
    }

    // TRACKSIDE TV broadcast cameras! (Hold Z for low rear-gearbox slipstream check!)
    if (isLookBack) {
      const pos = this._tmpCamPos.set(p.x, p.y, p.z)
        .addScaledVector(fwd, -2.85)
        .addScaledVector(up, 0.72 + p.heave * 0.5);
      const look = this._tmpCamLook.set(
        pos.x - sinY * 28,
        pos.y + Math.sin(-p.roadPitch - 0.015) * 28,
        pos.z - cosY * 28
      );
      this.camera.position.copy(pos);
      this.camera.up.set(rgt.x * camKerbRoll, 1, rgt.z * camKerbRoll).normalize();
      this.camera.lookAt(look);
      return;
    }
    const cams = this.tvCameras.length ? this.tvCameras : [{ id: '01', s: 20, lat: -15, h: 5.4, name: 'Start/Finish' }];
    let bestCam = cams[0];
    let bestDist = Infinity;
    const total = this.track.totalLength;
    for (const tc of cams) {
      let ds = Math.abs(p.trackS - tc.s);
      ds = Math.min(ds, total - ds);
      if (ds < bestDist) {
        bestDist = ds;
        bestCam = tc;
      }
    }
    const sp = this.track.sampleAtS(bestCam.s);
    this.camera.position.set(
      sp.x + sp.rx * bestCam.lat,
      sp.y + sp.ry * bestCam.lat + bestCam.h,
      sp.z + sp.rz * bestCam.lat
    );
    this.camera.lookAt(p.x, p.y + 0.65, p.z);
  }

  _clearReplayBuffer() {
    const rp = this.replay;
    if (!rp) return;
    rp.count = 0;
    rp.accum = 0;
    rp.recClock = 0;
    rp.cursorSec = 0;
    rp.pitLog = [];
    this.damage?.clearLog();
    // Shrink back to 1 initial 60s chunk on new race so memory stays lean
    if (rp.chunks.length > 1) rp.chunks.length = 1;
  }

  _getReplayTimeAt(idx) {
    const rp = this.replay;
    const ci = Math.floor(idx / REPLAY_CHUNK_FRAMES);
    const off = (idx - ci * REPLAY_CHUNK_FRAMES) * rp.stride;
    return rp.chunks[ci][off];
  }

  _getReplayDuration() {
    const rp = this.replay;
    if (!rp || rp.count < 2) return 0;
    return Math.max(0.01, this._getReplayTimeAt(rp.count - 1) - this._getReplayTimeAt(0));
  }

  _formatReplayClock(sec) {
    const s = Math.max(0, sec);
    const mins = Math.floor(s / 60);
    const rem = s - mins * 60;
    return `${mins}:${rem.toFixed(1).padStart(4, '0')}`;
  }

  /** Keeps what the replay needs to show our pit stops: the crew is drawn from these few values. */
  _recordPitStop(at) {
    const { pit, replay: rp } = this;
    const log = rp.pitLog || (rp.pitLog = []);
    const last = log[log.length - 1];
    if (pit.phase === 'none') {
      if (last && last.phase !== 'none') log.push({ at, phase: 'none', next: last.next });
      return;
    }
    const now = this.physics.setup.compound || 'soft';
    log.push({
      at, phase: pit.phase, s: pit.s, serviceTimer: pit.serviceTimer, serviceDuration: pit.serviceDuration,
      repairLeft: pit.phase === 'service' ? pit.repairLeft || 0 : 0,
      prev: pit.phase === 'entry' ? now : pit.prevCompound || now,
      next: pit.nextCompound || 'hard',
    });
  }

  /** Our tyres and, during a pit stop, the crew as they were at `at`. */
  _replayPitStop(at, dt) {
    const log = this.replay.pitLog;
    const cm = this.carModel;
    if (!log || !log.length) return;
    let lo = -1;
    let hi = log.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (log[mid].at <= at) lo = mid;
      else hi = mid - 1;
    }
    const a = log[lo];
    const b = log[lo + 1];
    const wear = (compound) => {
      if (cm._pitSwappedCompound === compound) return;
      cm.setCompound(compound);
      cm._pitSwappedCompound = compound;
    };
    if (!a || a.phase === 'none') {
      this.pitCrewRig?.hide(cm);
      wear(a ? a.next : log[0].prev);
      return;
    }
    const pit = { ...a };
    if (b && b.phase === a.phase) {
      const u = Math.max(0, Math.min(1, (at - a.at) / Math.max(1e-3, b.at - a.at)));
      pit.serviceTimer += (b.serviceTimer - a.serviceTimer) * u;
      pit.s += signedTrackDelta(a.s, b.s, this.track.totalLength) * u;
    }
    if (pit.phase === 'entry' || (pit.phase === 'service' && pit.serviceTimer < 1)) wear(pit.prev);
    if (pit.phase === 'exit') wear(pit.next);
    cm.root.position.y += this._ensurePitCrewRig().update(pit, cm, pit.prev, pit.next, dt);
  }

  _recordReplayFrame(dt) {
    const rp = this.replay;
    if (!rp || rp.active || rp.count >= REPLAY_MAX_FRAMES) return;
    rp.recClock += dt;
    rp.accum += dt;
    const step = 1 / REPLAY_HZ;
    if (rp.accum < step && rp.count > 0) return;
    rp.accum = rp.accum >= step ? Math.min(step * 0.5, rp.accum - step) : 0;

    this.damage.record(rp.recClock);
    this._recordPitStop(rp.recClock);
    const idx = rp.count;
    const ci = Math.floor(idx / REPLAY_CHUNK_FRAMES);
    if (ci >= rp.chunks.length) {
      rp.chunks.push(new Float32Array(REPLAY_CHUNK_FRAMES * rp.stride));
    }
    const buf = rp.chunks[ci];
    const b = (idx - ci * REPLAY_CHUNK_FRAMES) * rp.stride;

    const p = this.physics;
    buf[b]      = rp.recClock;
    buf[b + 1]  = p.x;
    buf[b + 2]  = p.y;
    buf[b + 3]  = p.z;
    buf[b + 4]  = p.yaw;
    buf[b + 5]  = p.pitch || 0;
    buf[b + 6]  = p.roll || 0;
    buf[b + 7]  = p.roadPitch || 0;
    buf[b + 8]  = p.roadBank || 0;
    buf[b + 9]  = p.heave || 0;
    buf[b + 10] = p.trackS || 0;
    buf[b + 11] = p.speedKmh || 0;
    buf[b + 12] = p.gear || 1;
    buf[b + 13] = p.rpm || 4200;
    buf[b + 14] = p.throttle || 0;
    buf[b + 15] = p.brake || 0;
    buf[b + 16] = p.steerInput || 0;
    buf[b + 17] = p.steerAngle || 0;
    buf[b + 18] = (p.drsActive ? 1 : 0) | (p.ersActive ? 2 : 0) | (p.overtakeActive ? 4 : 0);
    buf[b + 19] = this.race?.isRace ? (this.race.displayLap || 1) : (this.timing?.lap || 1);
    for (let i = 0; i < 4; i++) {
      buf[b + 20 + i] = p.wheels[i].spinAngle || 0;
      buf[b + 24 + i] = p.wheels[i].brakeTemp || 180;
    }
    const cars = this.ai.cars;
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      const o = b + 28 + i * REPLAY_AI_STRIDE;
      buf[o]      = c.worldX ?? c.model.root.position.x;
      buf[o + 1]  = c.worldY ?? c.model.root.position.y;
      buf[o + 2]  = c.worldZ ?? c.model.root.position.z;
      buf[o + 3]  = c.yaw ?? c.model.root.rotation.y;
      buf[o + 4]  = c.pitch ?? c.model.root.rotation.x;
      buf[o + 5]  = c.roll ?? c.model.root.rotation.z;
      buf[o + 6]  = c.spin || 0;
      buf[o + 7]  = c.steerVisual || 0;
      buf[o + 8]  = c.model.drsFlap && c.model.drsFlap.rotation.x < -0.15 ? 1 : 0;
      buf[o + 9]  = c.speed || 0;
      buf[o + 10] = c.s || 0;
      buf[o + 11] = c.isRemote && Number.isFinite(c.netGear)
        ? c.netGear
        : Math.max(1, Math.min(8, Math.round((c.speed || 0) / 11) + 1));
      buf[o + 12] = c.isRemote && Number.isFinite(c.netRpm)
        ? c.netRpm
        : (4800 + Math.min(1, (c.speed || 0) / 92) * 7600);
      const isBrk = c.isRemote ? Boolean(c.netBraking) : (c.brakeTemp || 180) > 480;
      const isErs = c.isRemote ? Boolean(c.netErs) : false;
      buf[o + 13] = (isBrk ? 1 : 0) | (isErs ? 2 : 0) | (c.inPit ? 4 : 0) | (c.hidden ? 8 : 0);
    }
    rp.count++;
  }

  /**
   * Scan the flat Float32Array replay buffer in a single O(N) pass (<2ms for 5L) to find
   * every active driver's recorded fastest lap & exact timeline timestamp so you can jump straight to it!
   */
  _buildReplayDriverList() {
    const rp = this.replay;
    const total = this.track.totalLength;
    const drvCard = profileStore.driver;
    const myLiv = LIVERIES[this._currentLivery || drvCard?.livery || 'brasil'] || LIVERIES.brasil;
    const list = [
      {
        idx: -1,
        code: drvCard?.code || 'YOU',
        name: drvCard?.name || 'You',
        team: `${drvCard?.teamName || 'Brasil GP'} #${drvCard?.number || 12}`,
        dotColor: myLiv.hexAccent || '#00e676',
        role: 'YOU',
        isRemote: false,
        bestLapSec: Infinity,
        bestLapNum: 0,
        bestLapStartSec: null,
        overallFastest: false,
      },
    ];

    for (let i = 0; i < this.ai.cars.length; i++) {
      const c = this.ai.cars[i];
      if (c.hidden) continue;
      list.push({
        idx: i,
        code: c.code || `C${i + 1}`,
        name: c.driverName || c.name || c.code || `Car ${i + 1}`,
        team: c.team || '',
        dotColor: c.dotColor || '#94a3b8',
        role: c.isRemote ? 'HUMAN' : 'AI',
        isRemote: Boolean(c.isRemote),
        bestLapSec: Infinity,
        bestLapNum: 0,
        bestLapStartSec: null,
        overallFastest: false,
      });
    }

    if (rp.count >= 2 && total > 100) {
      const t0 = this._getReplayTimeAt(0);
      const wrapHi = total * 0.72;
      const wrapLo = total * 0.28;
      const trackers = list.map(() => ({
        prevS: null,
        lapStartRel: null,
        lapNum: 0,
      }));

      for (let fi = 0; fi < rp.count; fi++) {
        const ci = Math.floor(fi / REPLAY_CHUNK_FRAMES);
        const buf = rp.chunks[ci];
        const b = (fi - ci * REPLAY_CHUNK_FRAMES) * rp.stride;
        const relSec = buf[b] - t0;

        for (let di = 0; di < list.length; di++) {
          const drv = list[di];
          const tr = trackers[di];
          let curS;
          if (drv.idx < 0) {
            curS = buf[b + 10];
          } else {
            const o = b + 28 + drv.idx * REPLAY_AI_STRIDE;
            if (Math.round(buf[o + 13]) & 8) continue; // hidden slot
            curS = buf[o + 10];
          }

          if (tr.prevS !== null && tr.prevS > wrapHi && curS < wrapLo) {
            // Interpolate sub-frame Start/Finish line crossing timestamp for millisecond accuracy
            const dS = (total - tr.prevS) + curS;
            const crossFrac = dS > 0.01 ? Math.max(0, Math.min(1, (total - tr.prevS) / dS)) : 0;
            const prevRel = fi > 0 ? (this._getReplayTimeAt(fi - 1) - t0) : relSec;
            const crossRel = prevRel + (relSec - prevRel) * crossFrac;

            if (tr.lapStartRel !== null) {
              const lapDur = crossRel - tr.lapStartRel;
              if (lapDur >= 25 && lapDur <= 360) {
                tr.lapNum++;
                if (lapDur < drv.bestLapSec) {
                  drv.bestLapSec = lapDur;
                  drv.bestLapNum = tr.lapNum;
                  drv.bestLapStartSec = Math.max(0, tr.lapStartRel - 0.35);
                }
              }
            }
            tr.lapStartRel = crossRel;
          }
          tr.prevS = curS;
        }
      }

      // Mark overall purple session fastest lap holder
      let bestAll = Infinity;
      let bestDrv = null;
      for (const drv of list) {
        if (Number.isFinite(drv.bestLapSec) && drv.bestLapSec < bestAll) {
          bestAll = drv.bestLapSec;
          bestDrv = drv;
        }
      }
      if (bestDrv) bestDrv.overallFastest = true;
    }

    rp.drivers = list;
    if (!list.some((d) => d.idx === rp.targetIdx)) {
      rp.targetIdx = -1;
    }
    this._syncReplayDriverUI();
  }

  _syncReplayDriverUI() {
    const rp = this.replay;
    const sel = document.getElementById('rp-drv-select');
    const dot = document.getElementById('rp-drv-dot');
    const flBtn = document.getElementById('rp-drv-fl');
    const bug = document.querySelector('#replay-overlay .rp-bug');
    const list = rp.drivers || [];
    const cur = list.find((d) => d.idx === rp.targetIdx) || list[0];

    if (sel) {
      sel.innerHTML = list
        .map((d) => {
          const flPart = Number.isFinite(d.bestLapSec)
            ? ` • ${d.overallFastest ? '★ ' : ''}${this._formatLap(d.bestLapSec)}`
            : '';
          const tag = d.role === 'YOU' ? 'YOU' : d.role === 'HUMAN' ? 'HUMAN' : 'AI';
          return `<option value="${d.idx}"${d.idx === cur?.idx ? ' selected' : ''}>${escapeHtml(d.code)} [${tag}]${flPart}</option>`;
        })
        .join('');
    }
    if (dot && cur) dot.style.background = cur.dotColor || '#00e676';
    if (bug && cur) bug.style.borderLeftColor = cur.dotColor || 'var(--f1-red)';
    if (flBtn) {
      const hasFl = Boolean(cur && cur.bestLapStartSec !== null && Number.isFinite(cur.bestLapSec));
      flBtn.disabled = !hasFl;
      if (hasFl) {
        flBtn.textContent = `★ FL ${this._formatLap(cur.bestLapSec)}`;
        flBtn.title = `Jump to ${cur.code}'s Fastest Lap (Lap ${cur.bestLapNum}: ${this._formatLap(cur.bestLapSec)}) [Key: F]`;
      } else {
        flBtn.textContent = '★ NO FULL LAP';
        flBtn.title = 'Complete a full lap to jump directly to this driver\'s fastest lap';
      }
    }
  }

  _setReplayTarget(idx) {
    const rp = this.replay;
    if (!rp) return;
    const valid = (rp.drivers || []).some((d) => d.idx === idx);
    rp.targetIdx = valid ? idx : -1;
    rp.towerHoldSec = 99;
    rp.lowCamS = -1;
    rp.smoothLookInit = false;
    this._syncReplayDriverUI();
    if (rp.active) {
      this.shadowUpdates.needsUpdate = true;
      this._applyReplayAtCursor(rp.cursorSec, 0.016, true);
    }
  }

  _cycleReplayTarget(delta = 1) {
    const list = this.replay?.drivers || [];
    if (list.length <= 1) return;
    const curPos = Math.max(0, list.findIndex((d) => d.idx === this.replay.targetIdx));
    const nextPos = (curPos + delta + list.length) % list.length;
    this._setReplayTarget(list[nextPos].idx);
  }

  _jumpToReplayFastestLap() {
    const rp = this.replay;
    if (!rp || !rp.active) return;
    const cur = (rp.drivers || []).find((d) => d.idx === rp.targetIdx);
    if (!cur || cur.bestLapStartSec === null || !Number.isFinite(cur.bestLapSec)) {
      this.hud.showToast('📺 NO COMPLETE RECORDED LAP FOR THIS DRIVER YET', 1.8);
      return;
    }
    this._seekReplayTo(cur.bestLapStartSec);
    if (!rp.playing) this._toggleReplayPlay();
    this.hud.showToast(
      `🟣 ${cur.code} FASTEST LAP (L${cur.bestLapNum} • ${this._formatLap(cur.bestLapSec)})`,
      2.2
    );
  }

  enterReplay(opts = {}) {
    const rp = this.replay;
    if (!rp || rp.active) return;
    if (rp.count < 12) {
      this.hud.showToast('📺 DRIVE A SECOND FIRST TO RECORD REPLAY', 1.8);
      return;
    }
    this.vfx.clearDebris(); // the replay does not record loose pieces: do not leave them hanging in it
    // Snapshot live visual transforms so exiting replay returns seamlessly without a glitch!
    rp.savedLive = {
      px: this.carModel.root.position.x,
      py: this.carModel.root.position.y,
      pz: this.carModel.root.position.z,
      pyaw: this.carModel.root.rotation.y,
      prx: this.carModel.root.rotation.x,
      prz: this.carModel.root.rotation.z,
      camFov: this.camera.fov,
      ai: this.ai.cars.map((c) => ({
        x: c.model.root.position.x, y: c.model.root.position.y, z: c.model.root.position.z,
        rx: c.model.root.rotation.x, ry: c.model.root.rotation.y, rz: c.model.root.rotation.z,
        drs: c.model.drsFlap ? c.model.drsFlap.rotation.x : 0,
        f2: c.model.frontFlap2 ? c.model.frontFlap2.rotation.x : 0,
        f3: c.model.frontFlap3 ? c.model.frontFlap3.rotation.x : 0,
      })),
    };
    rp.fromResults = Boolean(opts.fromResults);
    rp.fromMpPodium = Boolean(opts.fromMpPodium);
    rp.fromMpLobby = Boolean(opts.fromMpLobby);
    rp.fromPause = Boolean(opts.fromPause);
    rp.prevPaused = this.paused;
    rp.active = true;
    rp.playing = opts.playing !== undefined ? Boolean(opts.playing) : true;
    rp.camMode = opts.camMode || rp.camMode || 'tv';
    if (opts.targetIdx !== undefined) rp.targetIdx = opts.targetIdx;
    else rp.targetIdx = -1;
    const dur = this._getReplayDuration();
    // From Checkered Flag / Podium / MP Lobby -> start at 0:00.0 (full race from Lights Out!); mid-race V / Pause -> instant -12s replay
    rp.cursorSec = opts.startSec !== undefined
      ? Math.max(0, Math.min(dur, opts.startSec))
      : (rp.fromResults || rp.fromMpPodium || rp.fromMpLobby) ? 0 : Math.max(0, dur - 12);
    rp.activeTowerIdx = -1;
    rp.towerHoldSec = 99;
    rp.lowCamS = -1;
    rp.smoothLookInit = false;
    rp.uiAccum = 1; // force immediate HUD readout refresh on entry
    rp.prevBloomEnabled = this.bloomPass ? this.bloomPass.enabled : true;
    rp.prevShadowAuto = this.shadowUpdates.autoUpdate;
    // Bypass expensive 7-pass UnrealBloomPass during replay; shadows are redrawn only while it plays
    if (this.bloomPass) this.bloomPass.enabled = false;
    this.shadowUpdates.autoUpdate = false;
    this.shadowUpdates.needsUpdate = true;
    this.keys.clear();

    if (rp.fromPause) {
      this.menuOpen = false;
      document.getElementById('title-overlay')?.classList.add('hidden');
    }

    if (!this._rpEls) {
      this._rpEls = {
        lap: document.getElementById('rp-lap-badge'),
        slug: document.getElementById('rp-cam-slug'),
        kmh: document.getElementById('rp-kmh'),
        gear: document.getElementById('rp-gear'),
        rpm: document.getElementById('rp-rpm'),
        thr: document.getElementById('rp-thr'),
        brk: document.getElementById('rp-brk'),
        sm: document.getElementById('rp-flag-sm'),
        ers: document.getElementById('rp-flag-ers'),
        scrub: document.getElementById('rp-scrub'),
        cur: document.getElementById('rp-cur-time'),
        rel: document.getElementById('rp-rel-time'),
        dur: document.getElementById('rp-dur-time'),
      };
    }

    if (rp.fromResults) document.getElementById('race-results')?.classList.add('hidden');
    if (rp.fromMpPodium) document.getElementById('mp-podium-overlay')?.classList.add('hidden');
    this._setSetupDrawerOpen(false);
    this.hud.setVisible(false);
    this.ghost.hide();
    document.getElementById('aero-glow')?.style.setProperty('opacity', '0');
    document.getElementById('boost-glow')?.style.setProperty('opacity', '0');
    document.getElementById('speed-rush')?.style.setProperty('opacity', '0');
    document.getElementById('replay-overlay')?.classList.remove('hidden');
    this._buildReplayDriverList();
    this._syncReplayDockUI();
    this.audio.setPaused(!rp.playing);
    this._applyReplayAtCursor(rp.cursorSec, 0.016, true);
  }

  exitReplay() {
    const rp = this.replay;
    if (!rp || !rp.active) return;
    rp.active = false;
    if (this.bloomPass) this.bloomPass.enabled = rp.prevBloomEnabled ?? true;
    this.shadowUpdates.autoUpdate = rp.prevShadowAuto ?? true;
    this.shadowUpdates.needsUpdate = true;
    document.getElementById('replay-overlay')?.classList.add('hidden');
    if (this.carModel.tCamPod) {
      const curCam = CAMERA_MODES[this.camIndex];
      const hidePod = curCam === 'T-CAM' || curCam === 'T-CAM HI';
      this.carModel.tCamPod.visible = !hidePod;
      if (this.carModel.airboxRimGroup) this.carModel.airboxRimGroup.visible = !hidePod;
    }
    for (const c of this.ai.cars) {
      if (c.model?.tCamPod) c.model.tCamPod.visible = true;
      if (c.model?.airboxRimGroup) c.model.airboxRimGroup.visible = true;
    }
    if (rp.savedLive) {
      this.camera.fov = rp.savedLive.camFov || 72;
      this.camera.updateProjectionMatrix();
      this.ai.cars.forEach((c, idx) => {
        const s = rp.savedLive.ai[idx];
        if (!s) return;
        c.model.root.position.set(s.x, s.y, s.z);
        c.model.root.rotation.set(s.rx, s.ry, s.rz);
        if (c.model.drsFlap) c.model.drsFlap.rotation.x = s.drs;
        if (c.model.frontFlap2) c.model.frontFlap2.rotation.x = s.f2;
        if (c.model.frontFlap3) c.model.frontFlap3.rotation.x = s.f3;
      });
      rp.savedLive = null;
    }
    if (rp.pitLog?.length) {
      this.carModel.setCompound(this.physics.setup.compound || 'soft');
      this.carModel._pitSwappedCompound = null;
      if (this.pit.phase === 'none') this.pitCrewRig?.hide(this.carModel);
      else this.pitCrewRig?.update(this.pit, this.carModel, this.pit.prevCompound, this.pit.nextCompound, 0);
    }
    this.damage.syncModels();
    this.carModel.syncFromPhysics(this.physics, this.simTime);
    if (this.pit && this.pit.jackLiftY) {
      this.carModel.root.position.y += this.pit.jackLiftY;
    }
    this._updateCamera(0.016);
    if (this._mpPendingLobbyOnReplayExit || rp.fromMpLobby) {
      this._mpPendingLobbyOnReplayExit = false;
      this._returnToMultiplayerLobby(false);
      return;
    }
    this.hud.setVisible(true);
    this.paused = rp.prevPaused;
    this.audio.setPaused(this.paused || rp.fromResults || rp.fromMpPodium || rp.fromPause);
    if (rp.fromMpPodium) {
      document.getElementById('mp-podium-overlay')?.classList.remove('hidden');
      const txtEl = document.getElementById('mp-pod-cd-text');
      if (txtEl) txtEl.textContent = 'COUNTDOWN PAUSED — CLICK RETURN TO ROOM WHEN READY';
    } else if (rp.fromResults) {
      document.getElementById('race-results')?.classList.remove('hidden');
    } else if (rp.fromPause) {
      this.openPauseMenu();
    } else {
      this.hud.showToast('LIVE RACE RESUMED', 1.2);
    }
  }

  _toggleReplayPlay() {
    const rp = this.replay;
    if (!rp || !rp.active) return;
    rp.playing = !rp.playing;
    if (rp.playing && rp.cursorSec >= this._getReplayDuration() - 0.04) {
      rp.cursorSec = 0;
    }
    this.audio.setPaused(!rp.playing);
    this._syncReplayDockUI();
  }

  _seekReplayTo(targetSec) {
    const rp = this.replay;
    if (!rp || !rp.active) return;
    const dur = this._getReplayDuration();
    rp.cursorSec = Math.max(0, Math.min(dur, targetSec));
    rp.towerHoldSec = 99;
    rp.smoothLookInit = false;
    this.shadowUpdates.needsUpdate = true;
    this._applyReplayAtCursor(rp.cursorSec, 0.016, true);
  }

  _seekReplayBy(deltaSec) {
    if (!this.replay?.active) return;
    this._seekReplayTo(this.replay.cursorSec + deltaSec);
  }

  _setReplayCamera(mode) {
    const rp = this.replay;
    if (!rp) return;
    rp.camMode = REPLAY_CAMS.includes(mode) ? mode : 'tv';
    rp.towerHoldSec = 99;
    rp.lowCamS = -1;
    rp.smoothLookInit = false;
    this._syncReplayDockUI();
    if (rp.active) {
      this.shadowUpdates.needsUpdate = true;
      this._applyReplayAtCursor(rp.cursorSec, 0.016, true);
    }
  }

  _cycleReplayCamera() {
    const idx = REPLAY_CAMS.indexOf(this.replay.camMode);
    this._setReplayCamera(REPLAY_CAMS[(idx + 1) % REPLAY_CAMS.length]);
  }

  _syncReplayDockUI() {
    const rp = this.replay;
    const playBtn = document.getElementById('rp-play');
    if (playBtn) playBtn.textContent = rp.playing ? '⏸' : '▶';
    document.querySelectorAll('#rp-cams .rp-pill').forEach((b) => {
      b.classList.toggle('active', b.dataset.val === rp.camMode);
    });
    document.querySelectorAll('#rp-speeds .rp-pill').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.val) === rp.speed);
    });
  }

  _stepReplay(realDt) {
    const rp = this.replay;
    const dur = this._getReplayDuration();
    if (rp.playing && dur > 0) {
      rp.cursorSec += realDt * rp.speed;
      if (rp.cursorSec >= dur) {
        rp.cursorSec = 0; // loop seamlessly like an F1 TV broadcast highlight reel!
        rp.towerHoldSec = 99;
        rp.smoothLookInit = false;
      }
      // Every frame: at speed the cars move about a metre between frames, so a shadow one frame old sits beside its wheel
      this.shadowUpdates.needsUpdate = true;
    }
    this._applyReplayAtCursor(rp.cursorSec, Math.min(0.08, realDt), false);
    if (rp.playing) {
      try {
        const audCam = rp.camMode === 'tcam' ? 'T-CAM' : rp.camMode === 'chase' ? 'CHASE' : 'TRACKSIDE';
        let camListener = null;
        if (audCam === 'TRACKSIDE') {
          this.camera.getWorldDirection(this._tmpCamFwd);
          const fLen = Math.hypot(this._tmpCamFwd.x, this._tmpCamFwd.z) || 1;
          // Screen-right in Three.js Y-up: cross(fwd, up) = (-fwd.z, 0, fwd.x)
          const rgtX = -this._tmpCamFwd.z / fLen;
          const rgtZ = this._tmpCamFwd.x / fLen;
          const isHeli = rp.camMode === 'heli';
          const audFocus = rp.activeFocusPhys || rp.proxyPhys;
          camListener = {
            x: this.camera.position.x,
            y: this.camera.position.y,
            z: this.camera.position.z,
            vx: isHeli ? (audFocus.vx || 0) * 0.85 : 0,
            vz: isHeli ? (audFocus.vz || 0) * 0.85 : 0,
            rgtX,
            rgtZ,
            isReplay: true,
          };
        }
        this.audio.update(rp.activeFocusPhys || rp.proxyPhys, audCam, Math.min(0.05, realDt), this.ai, camListener, rp);
      } catch (_e) {
        // Never allow WebAudio parameter edge cases to stall replay rendering!
      }
    }
  }

  /** Where the LOW replay camera stands at distance `s`: on the wanted side, or the other one beside the pit wall, always on the track side of the walls. */
  _lowCamSpot(s, wantedSide) {
    const total = this.track.totalLength;
    const pit = resolvePitConfig(this.track);
    const pitSide = pit.side ?? -1;
    // The pit wall stands 1.4 m off the track edge: no room for a camera, and it hides cars before and after it too
    const besidePitWall = isInPitWrapSpan(s, (pit.wallStartS - 30 + total) % total, (pit.exitWallEndS + 30) % total);
    const side = besidePitWall ? -pitSide : wantedSide;
    const streetPad = this.track.theme?.streetBarrierPad || 0;
    const offset = streetPad ? Math.min(2.4, streetPad - 0.85) : 2.4;
    return { side, lat: side * (this.track.sampleSmoothAtS(s).hw + offset) };
  }

  _applyReplayAtCursor(sec, dt, forceUi = false) {
    const rp = this.replay;
    if (!rp || rp.count < 2) return;
    const dur = this._getReplayDuration();
    const clamped = Math.max(0, Math.min(dur, sec));
    const t0 = this._getReplayTimeAt(0);
    const targetT = t0 + clamped;
    this.damage.showAt(targetT);

    // O(log N) binary search over true monotonic wall-clock timestamps across chunked Float32Arrays
    let lo = 0;
    let hi = rp.count - 2;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this._getReplayTimeAt(mid) <= targetT) lo = mid;
      else hi = mid - 1;
    }
    const ci0 = Math.floor(lo / REPLAY_CHUNK_FRAMES);
    const ba = rp.chunks[ci0];
    const oa = (lo - ci0 * REPLAY_CHUNK_FRAMES) * rp.stride;
    const ci1 = Math.floor((lo + 1) / REPLAY_CHUNK_FRAMES);
    const bb = rp.chunks[ci1];
    const ob = (lo + 1 - ci1 * REPLAY_CHUNK_FRAMES) * rp.stride;
    const span = Math.max(1e-4, bb[ob] - ba[oa]);
    const frac = Math.max(0, Math.min(1, (targetT - ba[oa]) / span));

    const lerp = (u, v, t) => u + (v - u) * t;
    const lerpAng = (u, v, t) => {
      let d = v - u;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      return u + d * t;
    };

    const pp = rp.proxyPhys;
    pp.x         = lerp(ba[oa + 1],  bb[ob + 1],  frac);
    pp.y         = lerp(ba[oa + 2],  bb[ob + 2],  frac);
    pp.z         = lerp(ba[oa + 3],  bb[ob + 3],  frac);
    pp.yaw       = lerpAng(ba[oa + 4], bb[ob + 4], frac);
    pp.pitch     = lerp(ba[oa + 5],  bb[ob + 5],  frac);
    pp.roll      = lerp(ba[oa + 6],  bb[ob + 6],  frac);
    pp.roadPitch = lerp(ba[oa + 7],  bb[ob + 7],  frac);
    pp.roadBank  = lerp(ba[oa + 8],  bb[ob + 8],  frac);
    pp.heave     = lerp(ba[oa + 9],  bb[ob + 9],  frac);
    pp.trackS    = bb[ob + 10];
    pp.roadWarp  = this.track.seatCar(pp.x, pp.z, pp.yaw, pp.trackS, this._seatTmp || (this._seatTmp = {})).warp;
    pp.speedKmh  = lerp(ba[oa + 11], bb[ob + 11], frac);
    pp.speed     = pp.speedKmh / 3.6;
    pp.vLong     = pp.speed;
    pp.vx        = Math.sin(pp.yaw) * pp.speed;
    pp.vz        = Math.cos(pp.yaw) * pp.speed;
    pp.gear      = Math.round(frac < 0.5 ? ba[oa + 12] : bb[ob + 12]);
    pp.rpm       = lerp(ba[oa + 13], bb[ob + 13], frac);
    pp.throttle  = lerp(ba[oa + 14], bb[ob + 14], frac);
    pp.brake     = lerp(ba[oa + 15], bb[ob + 15], frac);
    pp.steerInput = lerp(ba[oa + 16], bb[ob + 16], frac);
    pp.steerAngle = lerp(ba[oa + 17], bb[ob + 17], frac);
    const flags = Math.round(frac < 0.5 ? ba[oa + 18] : bb[ob + 18]);
    pp.drsActive = Boolean(flags & 1);
    pp.ersActive = Boolean(flags & 2);
    pp.overtakeActive = Boolean(flags & 4);
    const replayLap = Math.max(1, Math.round(frac < 0.5 ? ba[oa + 19] : bb[ob + 19]));
    pp.turboBoost = Math.max(0.25, pp.throttle);
    // Compute exact per-wheel kerb elevation in replay (zero extra replay-buffer bytes; fixes tires clipping into kerbs on TV/LOW/CHASE replays!)
    const rSinY = Math.sin(pp.yaw);
    const rCosY = Math.cos(pp.yaw);
    const rRgtX = -rCosY;
    const rRgtZ = rSinY;
    const carProj = this.track.projectPoint(pp.x, pp.z, pp.trackS);
    const nearEdgeReplay = Math.abs(carProj.lat) > carProj.sample.hw - 1.5;
    for (let i = 0; i < 4; i++) {
      pp.wheels[i].spinAngle = lerp(ba[oa + 20 + i], bb[ob + 20 + i], frac);
      pp.wheels[i].steerAngle = i < 2 ? pp.steerAngle : 0;
      pp.wheels[i].brakeTemp = lerp(ba[oa + 24 + i], bb[ob + 24 + i], frac);
      if (nearEdgeReplay) {
        const pw = this.physics.wheels[i];
        const wx = pp.x + rSinY * pw.lx + rRgtX * pw.lz;
        const wz = pp.z + rCosY * pw.lx + rRgtZ * pw.lz;
        const wp = this.track.projectPoint(wx, wz, carProj.s);
        pp.wheels[i].bumpY = this.track.getKerbHeightAt(wp.s, wp.lat, wp.sample.hw, 0.17);
      } else {
        pp.wheels[i].bumpY = 0;
      }
    }
    if (rp.camMode === 'tcam' && rp.targetIdx < 0) {
      this.carModel.syncFromPhysics(pp, this.simTime);
    } else {
      // Lightweight exterior sync (skips invisible cockpit LCD canvas texture upload & IK arm vertex upload!)
      const cm = this.carModel;
      cm.root.position.set(pp.x, pp.y, pp.z);
      cm.root.rotation.order = 'YXZ';
      cm.root.rotation.set(-pp.roadPitch, pp.yaw, -pp.roadBank);
      const rVisY = 0.030 + cm.getVisualHeave(pp.heave || 0);
      const rRotX = 0.0085 - (pp.pitch || 0);
      const rRotZ = pp.roll || 0;
      cm.chassis.position.y = rVisY;
      cm.chassis.rotation.x = rRotX;
      cm.chassis.rotation.z = rRotZ;
      if (cm.sidewallBlurMat) {
        const bf = Math.max(0, Math.min(1, (pp.speed - 10) / 22));
        cm.sidewallBlurMat.opacity = bf;
        cm.sidewallMat.opacity = 1.0 - bf * 0.88;
      }
      if (cm.drsFlap) cm.drsFlap.rotation.x = pp.drsActive ? -0.46 : 0;
      cm.setFrontFlaps(pp.drsActive);
      this.modeFx.update(rp.playing ? dt : 0, pp, { replay: true, snap: !rp.playing });
      if (cm.rainLightMat) {
        cm.rainLightMat.emissiveIntensity = pp.brake > 0.15 || pp.ersActive ? (Math.sin(this.simTime * 24) > 0 ? 3.8 : 0.45) : 0.95;
      }
      for (let i = 0; i < 4; i++) {
        const wn = cm.wheelNodes[i];
        if (!wn) continue;
        wn.spinPivot.rotation.x = pp.wheels[i].spinAngle;
        if (wn.isFront) this.carModel.steerWheel(i, pp.steerAngle);
        const rawBump = pp.wheels[i].bumpY || 0;
        const wTarget = rawBump + Math.min(1, rawBump / 0.008) * 0.006;
        const wDisp = rp.playing ? cm.wheelTravel.ease(i, wTarget, Math.min(0.1, dt)) : cm.wheelTravel.snap(i, wTarget);
        cm._wheelDispY[i] = wDisp;
        if (cm.brakeDiscMats[i] && !(i > 0 && cm.sharedBrakeDisc)) {
          const glow = Math.max(0, Math.min(1, (pp.wheels[i].brakeTemp - 640) / 420));
          cm.brakeDiscMats[i].emissiveIntensity = Math.pow(glow, 2.3) * 4.4;
          cm.brakeDiscMats[i].emissive.setHSL(0.012 + glow * 0.060, 1.0, 0.36 + glow * 0.24);
        }
      }
      // Keep double-wishbone & pushrod arms accurately linked to lifted/raked chassis & wheel kerb lift in exterior replays!
      cm.placeWheels(pp.roadWarp);
      cm.updateSuspensionLinks(rVisY, rRotX, rRotZ);
    }
    this._replayPitStop(targetT, rp.playing ? dt * rp.speed : 0);

    // Sync all 9 rivals (remote humans & AI) cleanly to the exact interpolated replay frame!
    const cars = this.ai.cars;
    const total = this.track.totalLength;
    let focus = pp;
    const targetIdx = rp.targetIdx ?? -1;
    const targetMeta = (rp.drivers || []).find((d) => d.idx === targetIdx) || null;

    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      const oA = oa + 28 + i * REPLAY_AI_STRIDE;
      const oB = ob + 28 + i * REPLAY_AI_STRIDE;
      const ax = lerp(ba[oA], bb[oB], frac);
      const ay = lerp(ba[oA + 1], bb[oB + 1], frac);
      const az = lerp(ba[oA + 2], bb[oB + 2], frac);
      const ayaw = lerpAng(ba[oA + 3], bb[oB + 3], frac);
      const apit = lerp(ba[oA + 4], bb[oB + 4], frac);
      const arol = lerp(ba[oA + 5], bb[oB + 5], frac);
      const aspin = lerp(ba[oA + 6], bb[oB + 6], frac);
      const asteer = lerp(ba[oA + 7], bb[oB + 7], frac);
      const adrs = (frac < 0.5 ? ba[oA + 8] : bb[oB + 8]) > 0.5;
      const aspd = lerp(ba[oA + 9], bb[oB + 9], frac);
      const as = bb[oA === oB ? oA + 10 : oB + 10];
      const agear = Math.max(-1, Math.min(8, Math.round(frac < 0.5 ? ba[oA + 11] : bb[oB + 11])));
      const arpm = lerp(ba[oA + 12], bb[oB + 12], frac);
      const aflags = Math.round(frac < 0.5 ? ba[oA + 13] : bb[oB + 13]);
      const abrkFlag = Boolean(aflags & 1);
      const aersFlag = Boolean(aflags & 2);
      const apitFlag = Boolean(aflags & 4);

      c._replaySpeed = aspd;
      c.model.root.position.set(ax, ay, az);
      c.model.root.rotation.order = 'YXZ';
      c.model.root.rotation.set(apit, ayaw, arol);
      c.model.placeWheels(this.track.seatCar(ax, az, ayaw, as, this._seatTmp).warp);
      if (c.model.drsFlap) c.model.drsFlap.rotation.x = adrs ? -0.46 : 0;
      c.model.setFrontFlaps(adrs);
      if (c.model.rainLightMat) {
        c.model.rainLightMat.emissiveIntensity = abrkFlag || apitFlag || aersFlag ? 3.2 : 0.25;
      }
      if (c.model.sidewallBlurMat) {
        const bf = Math.max(0, Math.min(1, (aspd - 10) / 22));
        c.model.sidewallBlurMat.opacity = bf;
        c.model.sidewallMat.opacity = 1.0 - bf * 0.88;
      }
      for (let wi = 0; wi < 4; wi++) {
        const wn = c.model.wheelNodes[wi];
        if (!wn) continue;
        wn.spinPivot.rotation.x = aspin;
        if (wn.isFront) c.model.steerWheel(wi, asteer);
        if (c.model.brakeDiscMats[wi]) c.model.brakeDiscMats[wi].emissiveIntensity = abrkFlag ? 1.85 : 0;
      }

      // Hide roll-hoop pod ONLY on the watched rival when viewing their T-CAM onboard!
      const hideThisPod = rp.camMode === 'tcam' && targetIdx === i;
      if (c.model.tCamPod) c.model.tCamPod.visible = !hideThisPod;
      if (c.model.airboxRimGroup) c.model.airboxRimGroup.visible = !hideThisPod;

      if (targetIdx === i) {
        const fp = rp.focusPhys;
        const accel = (bb[oB + 9] - ba[oA + 9]) / span;
        const brkVal = abrkFlag
          ? Math.max(0.45, Math.min(1.0, Math.max(0.55, -accel / 22)))
          : (accel < -3.2 ? Math.max(0, Math.min(1, -accel / 24)) : 0);
        const thrVal = brkVal > 0.15
          ? 0
          : Math.max(0, Math.min(1, 0.28 + accel / 13.5 + (aspd / 95) * 0.48));
        fp.x = ax;
        fp.y = ay;
        fp.z = az;
        fp.yaw = ayaw;
        fp.pitch = 0;
        fp.roll = 0;
        fp.roadPitch = -apit;
        fp.roadBank = -arol;
        fp.heave = 0;
        fp.trackS = as;
        fp.speed = aspd;
        fp.speedKmh = aspd * 3.6;
        fp.vLong = aspd;
        fp.vx = Math.sin(ayaw) * aspd;
        fp.vz = Math.cos(ayaw) * aspd;
        fp.gear = agear;
        fp.rpm = arpm > 1000 ? arpm : (4800 + Math.min(1, aspd / 92) * 7600);
        fp.throttle = thrVal;
        fp.brake = brkVal;
        fp.steerAngle = asteer;
        fp.steerInput = Math.max(-1, Math.min(1, asteer / 0.36));
        fp.drsActive = adrs;
        fp.ersActive = aersFlag;
        fp.overtakeActive = false;
        fp.turboBoost = Math.max(0.25, thrVal);
        focus = fp;
      }
    }
    rp.activeFocusPhys = focus;

    // Update speed-reactive dynamic racing line relative to the WATCHED car (great for studying rivals' braking points!)
    this._updateRacingLineVisuals(dt, forceUi, focus);
    this.sky.update({ x: focus.x, y: focus.y, z: focus.z }, this.simTime);
    const hidePlayerPod = rp.camMode === 'tcam' && targetIdx < 0;
    if (this.carModel.helmetGrp) this.carModel.helmetGrp.visible = true;
    if (this.carModel.tCamPod) this.carModel.tCamPod.visible = !hidePlayerPod;
    if (this.carModel.airboxRimGroup) this.carModel.airboxRimGroup.visible = !hidePlayerPod;

    // Drive authentic F1 TV Broadcast Director Cameras following `focus` (any driver — player, human rival, or AI!)
    const sinY = Math.sin(focus.yaw), cosY = Math.cos(focus.yaw);
    const drvTag = targetMeta ? `${targetMeta.code} [${targetMeta.role}]` : 'YOU';
    let slug = `CAM 01 • TV DIRECTOR • ${drvTag}`;

    if (rp.camMode === 'tv') {
      const cams = this.tvCameras.length ? this.tvCameras : [{ id: '01', s: 20, lat: -15, h: 5.4, name: 'Start/Finish' }];
      rp.towerHoldSec += dt;
      let bestIdx = 0, bestDist = Infinity;
      for (let ti = 0; ti < cams.length; ti++) {
        let ds = Math.abs(focus.trackS - cams[ti].s);
        ds = Math.min(ds, total - ds);
        if (ds < bestDist) { bestDist = ds; bestIdx = ti; }
      }
      // Hysteresis: hold current shot for at least 2.0s (unless car is > 240m away!) so cuts feel like a real F1 TV director
      const curTower = rp.activeTowerIdx >= 0 && rp.activeTowerIdx < cams.length ? cams[rp.activeTowerIdx] : null;
      let curDist = curTower ? Math.min(Math.abs(focus.trackS - curTower.s), total - Math.abs(focus.trackS - curTower.s)) : 999;
      if (rp.activeTowerIdx < 0 || rp.activeTowerIdx >= cams.length || curDist > 250 || (bestIdx !== rp.activeTowerIdx && rp.towerHoldSec >= 2.0 && bestDist + 24 < curDist)) {
        rp.activeTowerIdx = bestIdx;
        rp.towerHoldSec = 0;
        rp.smoothLookInit = false;
      }
      const tc = cams[rp.activeTowerIdx];
      const sp = this.track.sampleAtS(tc.s);
      const cx = sp.x + sp.rx * tc.lat;
      const cy = sp.y + sp.ry * tc.lat + tc.h;
      const cz = sp.z + sp.rz * tc.lat;
      const dist3d = Math.hypot(focus.x - cx, focus.y - cy, focus.z - cz);
      // Authentic F1 TV telephoto zoom: compresses tight (21°) at 140m, widens gracefully (46°) as the car rockets past!
      const teleFov = Math.max(21, Math.min(48, 49 - (dist3d / 135) * 26));
      this.camera.fov += (teleFov - this.camera.fov) * (rp.smoothLookInit ? Math.min(1, dt * 7) : 1);
      this.camera.updateProjectionMatrix();
      this.camera.position.set(cx, cy, cz);

      const lead = Math.min(3.5, focus.speed * 0.045);
      const lx = focus.x + sinY * lead;
      const ly = focus.y + 0.62;
      const lz = focus.z + cosY * lead;
      if (!rp.smoothLookInit) {
        rp.smoothLook.set(lx, ly, lz);
        rp.smoothLookInit = true;
      } else {
        const panAlpha = 1 - Math.exp(-11.5 * dt);
        rp.smoothLook.x += (lx - rp.smoothLook.x) * panAlpha;
        rp.smoothLook.y += (ly - rp.smoothLook.y) * panAlpha;
        rp.smoothLook.z += (lz - rp.smoothLook.z) * panAlpha;
      }
      this.camera.lookAt(rp.smoothLook);
      slug = `CAM ${tc.id} • ${tc.name.toUpperCase()} (${Math.round(teleFov)}° TELE)`;
    } else if (rp.camMode === 'heli') {
      const orbitAng = clamped * 0.14;
      // Keep the sight line above the Interlagos garages, blending into
      // the normal orbit either side of the pit straight, including lap wrap.
      const pitDistance = Math.min(focus.trackS, total - focus.trackS);
      const overhead = this.trackId === 'interlagos' ? 1 - THREE.MathUtils.smoothstep(pitDistance, 225, 360) : 0;
      const radius = 34 - overhead * 25;
      const ox = Math.sin(focus.yaw + 0.68 + orbitAng) * radius;
      const oz = Math.cos(focus.yaw + 0.68 + orbitAng) * radius;
      this.camera.position.set(focus.x + ox, focus.y + 25.5 + overhead * 8, focus.z + oz);
      this.camera.fov += (42 - this.camera.fov) * Math.min(1, dt * 8);
      this.camera.updateProjectionMatrix();
      this.camera.lookAt(focus.x + sinY * 4.5, focus.y + 0.6, focus.z + cosY * 4.5);
      slug = `HELI CAM • ${drvTag} • ${this.track.shortName}`;
    } else if (rp.camMode === 'low') {
      // Ground-level kerbside action cam 0.55m off asphalt, leaping 110m ahead once car passes!
      let dsSigned = focus.trackS - rp.lowCamS;
      if (dsSigned < -total * 0.5) dsSigned += total;
      if (dsSigned > total * 0.5) dsSigned -= total;
      if (rp.lowCamS < 0 || dsSigned > 55 || dsSigned < -175) {
        rp.lowCamS = (focus.trackS + 88) % total;
        const spot = this._lowCamSpot(rp.lowCamS, rp.lowCamSide > 0 ? -1 : 1);
        rp.lowCamSide = spot.side;
        rp.lowCamLat = spot.lat;
        rp.smoothLookInit = false;
      }
      const sp = this.track.sampleSmoothAtS(rp.lowCamS);
      const lat = rp.lowCamLat;
      const cx = sp.x + sp.rx * lat;
      const cy = sp.y + sp.ry * lat + 0.58;
      const cz = sp.z + sp.rz * lat;
      const d3 = Math.hypot(focus.x - cx, focus.y - cy, focus.z - cz);
      const fov = Math.max(24, Math.min(54, 54 - (d3 / 115) * 28));
      this.camera.fov += (fov - this.camera.fov) * (rp.smoothLookInit ? Math.min(1, dt * 8) : 1);
      this.camera.updateProjectionMatrix();
      this.camera.position.set(cx, cy, cz);
      rp.smoothLookInit = true;
      this.camera.lookAt(focus.x + sinY * 1.4, focus.y + 0.45, focus.z + cosY * 1.4);
      const corner = this.track.getCornerAtS(focus.trackS);
      slug = `LOW KERB • ${(corner?.name || 'TRACKSIDE').toUpperCase()}`;
    } else if (rp.camMode === 'tcam') {
      const fwd = this._tmpCamFwd.set(sinY, Math.sin(focus.roadPitch), cosY).normalize();
      const rgt = this._tmpCamRgt.set(-cosY, Math.sin(focus.roadBank), sinY).normalize();
      const up = this._tmpCamUp.crossVectors(rgt, fwd).normalize();
      const pos = this._tmpCamPos.set(focus.x, focus.y, focus.z).addScaledVector(fwd, -0.22).addScaledVector(up, 1.18 + focus.heave * 0.45);
      this.camera.fov += ((72 + focus.speed * 0.11) - this.camera.fov) * Math.min(1, dt * 8);
      this.camera.updateProjectionMatrix();
      this.camera.position.copy(pos);
      this.camera.lookAt(pos.x + sinY * 28, pos.y + Math.sin(focus.roadPitch - 0.178) * 28, pos.z + cosY * 28);
      slug = `ONBOARD • TV-POD T-CAM • ${drvTag}`;
    } else {
      const back = 5.9 + focus.speed * 0.008;
      this.camera.position.set(focus.x - sinY * back, focus.y + 2.02, focus.z - cosY * back);
      this.camera.fov += ((58 + focus.speed * 0.16) - this.camera.fov) * Math.min(1, dt * 8);
      this.camera.updateProjectionMatrix();
      this.camera.lookAt(focus.x + sinY * 6.5, focus.y + 0.88, focus.z + cosY * 6.5);
      slug = `CHASE CAM • ${drvTag}`;
    }

    // Update cached F1 TV Broadcast Bug & Timeline Scrubber DOM at 15 Hz (zero per-frame getElementById / layout thrash!)
    rp.uiAccum = (rp.uiAccum || 0) + dt;
    if (forceUi || rp.uiAccum >= 0.066) {
      rp.uiAccum = 0;
      const els = this._rpEls;
      if (els) {
        if (els.lap) {
          const lapTxt = this.race?.isRace
            ? `LAP ${replayLap} / ${this.race.totalLaps} • ${this.track.gpName}`
            : `LAP ${replayLap} • ${this.track.shortName}`;
          if (els.lap.textContent !== lapTxt) els.lap.textContent = lapTxt;
        }
        if (els.slug && els.slug.textContent !== slug) els.slug.textContent = slug;
        if (els.kmh) els.kmh.textContent = String(Math.round(focus.speedKmh));
        if (els.gear) els.gear.textContent = focus.gear === -1 ? 'R' : String(focus.gear);
        if (els.rpm) els.rpm.textContent = String(Math.round(focus.rpm));
        if (els.thr) els.thr.style.width = `${Math.round(focus.throttle * 100)}%`;
        if (els.brk) els.brk.style.width = `${Math.round(focus.brake * 100)}%`;
        if (els.sm) els.sm.classList.toggle('hidden', !focus.drsActive);
        if (els.ers) {
          els.ers.classList.toggle('hidden', !focus.ersActive);
          els.ers.textContent = focus.overtakeActive ? 'OVERTAKE' : 'BOOST';
        }
        if (els.scrub && document.activeElement !== els.scrub && dur > 0) {
          els.scrub.value = String(Math.round((clamped / dur) * 10000));
        }
        if (els.cur) els.cur.textContent = this._formatReplayClock(clamped);
        if (els.rel) els.rel.textContent = `-${this._formatReplayClock(Math.max(0, dur - clamped))} LIVE`;
        if (els.dur) els.dur.textContent = this._formatReplayClock(dur);
      }
    }
  }

  /**
   * Where the frame time goes. Renders the current view many times in different set-ups (waiting for the graphics
   * card to finish each batch) and reports milliseconds per frame, the main-thread share of it, draw calls and
   * triangles for each, plus the triangle / draw-call make-up of the player's car and of one rival. For tuning only;
   * nothing in the game calls it. It blocks the page for roughly ten seconds.
   */
  _profileRender(frames = 40) {
    if (this.gpu) return {view: 'WebGPU', message: 'Use F for live frame timings. Synchronous readback is WebGL only.'};
    const r = this.renderer;
    const shadowAuto = r.shadowMap.autoUpdate;
    const aiRoots = (this.ai?.cars || []).map((c) => c.model.root);
    const others = this.scene.children.filter((o) => o !== this.carModel.root && !aiRoots.includes(o) && !o.isLight && !o.isCamera);
    // Waiting for the graphics card. gl.finish() returns at once in Chrome, so by itself it only timed handing the
    // drawing commands over (the same figure at any resolution, about a quarter of the real frame). Reading a pixel
    // back does wait. The pixel comes from a 1x1 target that is drawn to AFTER the frame, so the read is queued
    // behind everything the frame drew, whichever target that went to.
    if (!this._profileProbe) {
      const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial());
      quad.frustumCulled = false;
      const scene = new THREE.Scene();
      scene.add(quad);
      this._profileProbe = { rt: new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false }), scene, cam: new THREE.Camera(), px: new Uint8Array(4) };
    }
    const probe = this._profileProbe;
    // Closes a frame the way showing it on screen does. Without it, frames drawn straight to the screen with nothing in
    // between pile up in one drawing pass and read about twice as slow as they are.
    const endFrame = () => {
      r.setRenderTarget(probe.rt);
      r.render(probe.scene, probe.cam);
      r.setRenderTarget(null);
    };
    const sync = () => {
      r.setRenderTarget(probe.rt);
      r.render(probe.scene, probe.cam);
      r.readRenderTargetPixels(probe.rt, 0, 0, 1, 1, probe.px);
      r.setRenderTarget(null);
    };
    // ms: N frames sent one after the other, then ONE wait for the graphics card, divided by N. That is what limits
    // the frame rate: the main thread and the graphics card work side by side, so a frame costs whichever of the two
    // is slower. (Waiting after every frame instead adds the two together, plus 3-4 ms for each wait itself.)
    // cpu: the main-thread share of it (handing the drawing commands over), which grows with the number of draw calls.
    const measure = (fn, n = frames) => {
      for (let i = 0; i < 3; i++) fn();
      sync();
      const t0 = performance.now();
      for (let i = 0; i < n; i++) { fn(); endFrame(); }
      const cpu = (performance.now() - t0) / n;
      sync();
      return { ms: (performance.now() - t0) / n, cpu };
    };
    const count = (fn) => {
      r.info.reset();
      fn();
      return { calls: r.info.render.calls, tris: r.info.render.triangles };
    };
    const full = () => { if (this.composer) this.composer.render(); else r.render(this.scene, this.camera); };
    const plain = () => r.render(this.scene, this.camera);
    const mirror = () => { r.setRenderTarget(this.mirrorRT); r.render(this.scene, this.mirrorCam); r.setRenderTarget(null); };
    // Run fn with some objects hidden and the shadow pass on or off, then put everything back
    const under = (hidden, shadows, fn) => {
      const was = hidden.map((o) => o.visible);
      hidden.forEach((o) => { o.visible = false; });
      r.shadowMap.autoUpdate = shadows;
      const res = fn();
      hidden.forEach((o, i) => { o.visible = was[i]; });
      return res;
    };
    const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
    const out = { view: CAMERA_MODES[this.camIndex], size: [r.domElement.width, r.domElement.height], pixelRatio: r.getPixelRatio(), rivals: aiRoots.length, shadowMap: this.sky?.shadowMapRes };
    const cars = [this.carModel.root, ...aiRoots];
    const setups = [
      ['all', full, [], true],
      ['noPostFx', plain, [], true],
      ['noPlayerCar', full, [this.carModel.root], true],
      ['noRivals', full, aiRoots, true],
      ['noCars', full, cars, true],
      ['carsOnly', full, others, true],
      ['noShadowPass', full, [], false],
      ['noShadowNoPostFx', plain, [], false],
    ];
    // The mirror picture exactly as the game draws it: the player's own car hidden, shadows not redone
    if (this.mirrorRT && this.mirrorCam) setups.push(['mirrorPass', mirror, [this.carModel.root], false]);
    // The graphics card speeds up and slows down with load and heat, which moves every figure by up to a millisecond.
    // So: warm up first, time every set-up three times in turn, and report the middle value with the spread.
    for (let i = 0; i < 30; i++) full();
    sync();
    const runs = setups.map(() => []);
    for (let k = 0; k < 3; k++) {
      setups.forEach(([, fn, hidden, shadows], i) => runs[i].push(under(hidden, shadows, () => measure(fn))));
    }
    setups.forEach(([key, fn, hidden, shadows], i) => {
      const ms = runs[i].map((x) => x.ms);
      out[key] = {
        ms: +median(ms).toFixed(2),
        spread: +(Math.max(...ms) - Math.min(...ms)).toFixed(2),
        cpu: +median(runs[i].map((x) => x.cpu)).toFixed(2),
        ...under(hidden, shadows, () => count(fn)),
      };
    });
    r.shadowMap.autoUpdate = shadowAuto;
    r.shadowMap.needsUpdate = true;
    const describe = (root) => {
      const list = [];
      let tris = 0, calls = 0, shadowTris = 0, shadowCalls = 0, verts = 0;
      root.updateWorldMatrix(true, true);
      root.traverseVisible((o) => {
        if (!o.isMesh || !o.geometry) return;
        const g = o.geometry;
        const n = Math.round((g.index ? g.index.count : g.attributes.position?.count || 0) / 3) * (o.isInstancedMesh ? o.count : 1);
        tris += n; calls++; verts += g.attributes.position?.count || 0;
        if (o.castShadow) { shadowTris += n; shadowCalls++; }
        const m = Array.isArray(o.material) ? o.material[0] : o.material;
        if (!m) return;
        let par = o.parent, path = '';
        for (let k = 0; k < 3 && par && par !== root; k++, par = par.parent) path = (par.name || par.type) + '/' + path;
        list.push({ tris: n, shadow: o.castShadow, mat: `${m.type.replace('Mesh', '').replace('Material', '')} #${m.color ? m.color.getHexString() : ''}${m.map ? ' map' : ''}${m.transparent ? ' transp' : ''}`, name: o.name || '', path, visibleParent: true });
      });
      list.sort((a, b) => b.tris - a.tris);
      return { tris, verts, calls, shadowTris, shadowCalls, top: list.slice(0, 22) };
    };
    out.playerCar = describe(this.carModel.root);
    if (aiRoots[0]) out.rivalCar = describe(aiRoots[0]);
    out.rest = others.map((o) => {
      let tris = 0, calls = 0;
      o.traverseVisible((m) => {
        if (!(m.isMesh || m.isPoints || m.isLine) || !m.geometry) return;
        const g = m.geometry;
        tris += Math.round((g.index ? g.index.count : g.attributes.position?.count || 0) / 3) * (m.isInstancedMesh ? m.count : 1);
        calls++;
      });
      return { name: o.name || o.type, tris, calls };
    }).filter((x) => x.tris > 0).sort((a, b) => b.tris - a.tris).slice(0, 14);
    // The scenery, piece by piece: triangles and draw calls actually in view, and the frame time with that piece hidden
    const inView = (o) => {
      let tris = 0, calls = 0;
      const fr = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
      o.traverseVisible((m) => {
        if (!(m.isMesh || m.isPoints || m.isLine) || !m.geometry) return;
        if (m.frustumCulled !== false && !fr.intersectsObject(m)) return;
        const g = m.geometry;
        tris += Math.round((g.index ? g.index.count : g.attributes.position?.count || 0) / 3) * (m.isInstancedMesh ? m.count : 1);
        calls++;
      });
      return { tris, calls };
    };
    const pieces = [];
    for (const o of others) {
      const kids = o.children.length > 3 ? o.children : [o];
      for (const k of kids) {
        if (!k.visible) continue;
        const v = inView(k);
        let tag = '';
        const g0 = k.geometry || k.children.find((c) => c.geometry)?.geometry;
        if (g0) {
          if (!g0.boundingBox) g0.computeBoundingBox();
          const sz = g0.boundingBox.getSize(new THREE.Vector3());
          tag = ` box ${sz.x.toFixed(0)}x${sz.y.toFixed(1)}x${sz.z.toFixed(0)}`;
        }
        const m0 = k.material || k.children.find((c) => c.material)?.material;
        if (m0) tag += ` #${m0.color ? m0.color.getHexString() : ''}${m0.map ? ' map' : ''}${m0.vertexColors ? ' vcol' : ''}`;
        if (v.tris > 0) pieces.push({ obj: k, name: (k.name || k.type) + (k.isInstancedMesh ? ` x${k.count}` : '') + tag, mat: k.material ? `${k.material.type.replace('Mesh', '').replace('Material', '')}${k.material.transparent ? ' transp' : ''}${k.castShadow ? ' S' : ''}` : `${k.children.length} kids`, ...v });
      }
    }
    pieces.sort((a, b) => b.tris - a.tris);
    // Each piece is timed against a fresh "everything shown" reading taken right before it, twice over, so a drift in
    // the graphics card's speed during the run cancels out instead of showing up as a saving or a loss.
    const quick = Math.max(8, frames >> 1);
    const bases = [];
    out.scenery = pieces.slice(0, 26).map((pc, i) => {
      const row = { name: pc.name, mat: pc.mat, tris: pc.tris, calls: pc.calls };
      if (i < 14) {
        let saved = 0;
        for (let k = 0; k < 2; k++) {
          const shown = under([], true, () => measure(full, quick)).ms;
          bases.push(shown);
          saved += shown - under([pc.obj], true, () => measure(full, quick)).ms;
        }
        row.saves = +(saved / 2).toFixed(2);
      }
      return row;
    });
    out.sceneryBase = bases.length ? +median(bases).toFixed(2) : 0;
    r.shadowMap.autoUpdate = shadowAuto;
    r.shadowMap.needsUpdate = true;
    return out;
  }

  _exposeDebugAPI() {
    // Inspection & visual-critic screenshot hook (keeps gameplay pure while allowing precise corner snapshots!)
    window.__INTERLAGOS__ = {
      start: () => this.startDrive({ instant: true }),
      selectTrack: (id, opts) => this.selectTrack(id, opts),
      getTrackId: () => this.trackId,
      setPaused: (v) => { this.paused = Boolean(v); },
      profile: (frames) => this._profileRender(frames),
      bootTimes: () => ({ ...this.bootMs }),
      setCameraMode: (nameOrIndex) => {
        this.customCamera = null;
        if (typeof nameOrIndex === 'string') {
          const idx = CAMERA_MODES.indexOf(nameOrIndex.toUpperCase());
          if (idx >= 0) this.camIndex = idx;
        } else if (typeof nameOrIndex === 'number') {
          this.camIndex = nameOrIndex % CAMERA_MODES.length;
        }
        this._updateCamera(0.016);
      },
      setCustomCamera: (pos, look, fov = 56) => {
        this.customCamera = { pos, look, fov };
        this._updateCamera(0.016);
      },
      clearCustomCamera: () => { this.customCamera = null; },
      setWeather: (w) => this._useWeather(w),
      setLivery: (l) => this.carModel.setLivery(l),
      setCompound: (c) => { this.physics.setup.compound = c; this.carModel.setCompound(c); },
      setHudVisible: (v) => this.hud.setVisible(v),
      teleport: (sMeters, speedKmh = 180, lat = 0) => {
        this.physics.resetAtS(sMeters, speedKmh, lat);
        this.vfx.resetMarks();
        this.camSmoothYaw = this.physics.yaw;
        this.camSmoothPitch = this.physics.roadPitch || 0;
        this._syncTimingAfterJump(this.physics.trackS);
        this.carModel.refreshWheelDisplay = true; // the inspection camera may teleport within a single LCD tick
        this.carModel.syncFromPhysics(this.physics, this.simTime);
    if (this.pit && this.pit.jackLiftY) {
      this.carModel.root.position.y += this.pit.jackLiftY;
    }
        this.sky.update(
      { x: this.physics.x, y: this.physics.y, z: this.physics.z },
      this.simTime,
      { fx: Math.sin(this.physics.yaw), fz: Math.cos(this.physics.yaw) }
    );
        this._updateCamera(0.016);
      },
      /** Simulate N seconds of fixed controls (great for showcasing brake lockups, oversteer drift, smoke & skidmarks!) */
      simulate: (seconds, controls) => {
        const steps = Math.max(1, Math.round(seconds / this.fixedDt));
        for (let i = 0; i < steps; i++) {
          this.physics.step(this.fixedDt, controls);
          if (i % 4 === 0) this.vfx.update(this.fixedDt * 4, this.physics, this.sky.currentPreset, this.ai);
        }
        this.carModel.syncFromPhysics(this.physics, this.simTime);
    if (this.pit && this.pit.jackLiftY) {
      this.carModel.root.position.y += this.pit.jackLiftY;
    }
        this.sky.update(
      { x: this.physics.x, y: this.physics.y, z: this.physics.z },
      this.simTime,
      { fx: Math.sin(this.physics.yaw), fz: Math.cos(this.physics.yaw) }
    );
        this._updateCamera(0.016);
        this.hud.update(0.016, this.simTime, this.physics, this.timing, this.ai, CAMERA_MODES[this.camIndex], false, this.fps);
      },
      getState: () => ({
        renderer: this.gpu ? 'webgpu' : 'webgl',
        s: Math.round(this.physics.trackS),
        lat: Number(this.physics.trackLat.toFixed(2)),
        speedKmh: Math.round(this.physics.speedKmh),
        gear: this.physics.gear,
        balance: Number(this.physics.balanceIndex.toFixed(2)),
        betaDeg: Number((this.physics.beta * 180 / Math.PI).toFixed(1)),
        frontSlipDeg: Number(this.physics.frontSlipDeg.toFixed(1)),
        rearSlipDeg: Number(this.physics.rearSlipDeg.toFixed(1)),
        surface: this.physics.currentSurface,
        drsActive: this.physics.drsActive,
        pos: [Number(this.physics.x.toFixed(1)), Number(this.physics.y.toFixed(1)), Number(this.physics.z.toFixed(1))],
        yaw: Number(this.physics.yaw.toFixed(4)),
        // How the body sits on its suspension: + pitch = nose up, + roll = left side up, heave in mm (negative = lower)
        body: {
          pitchDeg: Number((this.physics.pitch * 180 / Math.PI).toFixed(2)),
          rollDeg: Number((this.physics.roll * 180 / Math.PI).toFixed(2)),
          heaveMm: Number((this.physics.heave * 1000).toFixed(1)),
        },
      }),
    };
  }

  _gpuError(err) {
    if (this._gpuFailed) return;
    this._gpuFailed = true;
    gpuFailure();
    console.error('WebGPU rendering failed:', err);
    const fallback = rendererUrl(location.href, 'auto', true);
    if (!this._drewFirstFrame || !this.started) {
      location.replace(fallback);
      return;
    }
    // Never silently reload an active race on device loss.
    this.audio?.setPaused(true);
    showProblem('WebGPU stopped. Reload in WebGL to continue.');
    const btn = document.querySelector('#phone-problem button');
    if (btn) btn.onclick = () => location.replace(fallback);
  }

  _loop(nowMs) {
    requestAnimationFrame(this._nextRender);
    if (this.docHidden || this._studioFrame || this._garageOpen) this.frameAdvice(0);
    if (this.docHidden || this._studioFrame) return; // (the design studio covers the game: one 3D picture at a time)
    const driving = Boolean(this.touch?.active && this.started && !this.paused && !this.menuOpen && !this.replay?.active);
    if (driving !== this._touchShown) {
      this._touchShown = driving;
      this.touch?.el.classList.toggle('show', driving);
      if (!driving) this.touch?.release();
    }
    if (!this._shadersReady) {
      this.lastFrameMs = nowMs; // still building shaders: draw nothing, and let no time pass in the game
      return;
    }
    // Blank-canvas Garage showroom (Livery / Helmet tabs): skip track, AI, sky & bloom completely for fast preview
    if (this.garagePreview?.isActive()) {
      this.graphics.suspended = true;
      const elapsedMs = Math.max(0.5, nowMs - this.lastFrameMs);
      const rawDt = Math.min(0.05, elapsedMs / 1000);
      this.lastFrameMs = nowMs;
      this.garagePreview.render(rawDt);
      return;
    }
    // Pause and freeze the previous screen (home orbit, race, or replay) while the Garage overlay is open
    if (this._garageOpen) {
      if (this._rainAmount) this.visorRain.update(this, 0, 0);
      this.graphics.suspended = true;
      this.lastFrameMs = nowMs;
      if (this._garageFreezeDirty) {
        this._garageFreezeDirty = false;
        if (this.composer && !this.replay?.active) {
          this.composer.render();
        } else {
          this.renderer.render(this.scene, this.camera);
        }
      }
      return;
    }
    const firstFrameT0 = this._drewFirstFrame ? 0 : performance.now();

    const elapsedMs = Math.max(0.5, nowMs - this.lastFrameMs);
    const rawDt = Math.min(0.05, elapsedMs / 1000);
    this.lastFrameMs = nowMs;
    this.avgFrameMs += (Math.min(100, elapsedMs) - this.avgFrameMs) * 0.10;
    this.fps = 1000 / this.avgFrameMs;
    if (this.graphics.sample(elapsedMs, this.started && !this.paused && !this.replay?.active && !this.customCamera, this._rainAmount)) {
      this.graphics.apply(this);
    }
    this.frameAdvice(elapsedMs);
    const detail = this.graphics.detail ?? 1;
    this.carModel.detailLevel = detail;
    // Freeze simulation clock when paused mid-session so car vibration, helmet bob & clouds stop cleanly
    // (keep ticking before start so the title-screen cinematic orbit around the P1 grid stays alive!)
    if (!this.paused || !this.started) {
      this.simTime += rawDt;
    }

    const simStartMs = performance.now();

    if (this.replay?.active) {
      this.nameTags.update(this.ai.cars, this.camera, false);
      // Advance replay by true unclamped frame delta (up to 0.25s) so 1x playback is ALWAYS exact real-time speed!
      const realReplayDt = Math.min(0.25, elapsedMs / 1000);
      this._stepReplay(realReplayDt);
      if (this._rainAmount) this._updateRain(realReplayDt);
      const stepMs = performance.now() - simStartMs;
      this.simMs += (stepMs - this.simMs) * 0.12;
      this.renderer.info.reset();
      // Fast direct WebGL render (with native ACESFilmicToneMapping + sRGB!) skips full EffectComposer + 7-pass bloom overhead on wide trackside shots!
      this.renderer.render(this.scene, this.camera);
      this.lastCalls = (this.renderer.info.render.drawCalls ?? this.renderer.info.render.calls);
      this.lastTriangles = this.renderer.info.render.triangles;
      if (!this._drewFirstFrame) this._finishFirstFrame(firstFrameT0);
      return;
    }

    const controls = this.started && !this.paused
      ? this._readControls()
      : { throttle: 0, brake: 0.4, steer: 0, ers: false, drsToggle: false, gamepad: false };

    if (!this.paused) {
      if (this.started && this.race.isRace) {
        this._updateRaceLights(rawDt, controls);
      }

      const holdingGrid = this.started && this.race.isRace && this.race.phase === 'lights';
      const inPitActive = this.started && !holdingGrid && this._stepPitSequence(rawDt);
      const inCooldown = this.started && !holdingGrid && !inPitActive && this._stepCooldownAutoDrive(rawDt);
      const rollingIn = this.started && this.quali.step(rawDt);
      const playerAutoDriven = inPitActive || inCooldown || rollingIn;
      if (this._mpActive && this.started) {
        this._applyMultiplayerSnapshots(rawDt);
      }
      if (this.started && !holdingGrid && !playerAutoDriven) {
        this.physics.updateAeroWake(this.ai.cars, this.ai.visible);
      } else {
        this.physics.slipstreamTarget = 0;
      }
      this.accumulator += rawDt;
      let substeps = 0;
      while (this.accumulator >= this.fixedDt && substeps < 16) {
        if (this.started && !holdingGrid && !playerAutoDriven) {
          this.physics.step(this.fixedDt, controls);
          this.ai.stepPhysics(this.fixedDt, this.simTime, this.physics);
          this._resolveCarContacts();
          controls.drsToggle = false;
          controls.shiftDir = null;
        } else {
          // Held on the grid for the start lights: the car stays put, but the steering still answers the driver
          if (holdingGrid) this.physics.steerOnly(this.fixedDt, controls);
          this.ai.stepPhysics(this.fixedDt, this.simTime, this.started ? this.physics : null);
        }
        this.accumulator -= this.fixedDt;
        substeps++;
      }

      if (this.started && !holdingGrid && !this.physics._cliffWarned && this.physics.maxTireWear >= 0.65) {
        this.physics._cliffWarned = true;
        const lifeLeft = Math.round((1 - this.physics.maxTireWear) * 100);
        this.hud.showToast(`⚠ TIRES HITTING THE CLIFF (${lifeLeft}% LIFE) — GRIP DROPPING`, 2.8);
      }

      if (this.started) {
        if (!holdingGrid) {
          this._updateLapTiming(rawDt);
          this.lapLab.update(rawDt);
          this._updateRaceProgress(rawDt);
          const wall = this.physics.wallStrike;
          if (wall?.fresh) {
            wall.fresh = false;
            const ph = this.physics;
            this.damage.hit(null, 'wall', wall.ahead, wall.right, wall.kind, crashSeverity(wall.speed, wall.kind, 'wall'), 'wall');
            this.vfx.emitCrash('wall', {
              x: wall.x, y: ph.y, z: wall.z, s: ph.trackS, nx: wall.nx, nz: wall.nz, sev: crashSeverity(wall.speed, wall.kind, 'wall'),
              kindA: wall.kind, kindB: 'wall',
              velA: { x: ph.vx, z: ph.vz }, velB: null,
              tintA: this.carModel?.solidPaintMat?.color?.getHex?.() ?? 0x0b7a3e, tintB: 0x252c37,
            });
          }
          this.damage.update(rawDt);
          this.vfx.update(rawDt, this.physics, this.sky.currentPreset, this.ai);
          if (!this._rainAmount) this.vfx.emitAISmoke(rawDt, this.ai, this.sky.currentPreset);
          // 180° F1 Burnout Flick-Spin feedback & wrong-way recovery hint toast
          if (this.physics.flickSpinActive && !this._wasFlickSpin) {
            this.hud.showToast('🔥 180° FLICK SPIN', 1.2);
          }
          this._wasFlickSpin = Boolean(this.physics.flickSpinActive);
          this._wrongWayHintCd = Math.max(0, (this._wrongWayHintCd || 0) - rawDt);
          if (
            this._wrongWayHintCd <= 0 &&
            !this.physics.flickSpinActive &&
            this.physics.launchControlTimer <= 0 &&
            this.physics.headingAlign < 0.25 &&
            this.physics.speed < 4.0 &&
            !this.race?.inPitLane &&
            this.race?.phase !== 'finished'
          ) {
            this._wrongWayHintCd = 12.0;
            this.hud.showToast('🔄 WRONG WAY — HOLD THROTTLE + STEER FOR 180° FLICK', 2.6);
          }
        }
        const liveCamMode = CAMERA_MODES[this.camIndex];
        let liveCamListener = null;
        if (liveCamMode === 'TRACKSIDE') {
          this.camera.getWorldDirection(this._tmpCamFwd);
          const fLen = Math.hypot(this._tmpCamFwd.x, this._tmpCamFwd.z) || 1;
          liveCamListener = {
            x: this.camera.position.x,
            y: this.camera.position.y,
            z: this.camera.position.z,
            vx: 0,
            vz: 0,
            rgtX: -this._tmpCamFwd.z / fLen,
            rgtZ: this._tmpCamFwd.x / fLen,
            isReplay: false,
          };
        }
        // Monaco Tunnel Louis II acoustics (smooth 25 m entry/exit ramp between s = 1545 and 1974)
        let tun = 0;
        if (this.trackId === 'monaco') {
          const ts = this.physics.trackS || 0;
          if (ts > 1520 && ts < 2000) {
            tun = Math.min(1, (ts - 1520) / 30, (2000 - ts) / 30);
          }
        }
        this.audio.tunnelFactor = Math.max(0, tun);
        this.audio.update(this.physics, liveCamMode, rawDt, this.ai, liveCamListener);
        this._tickTeamRadio(rawDt);
      }
      this.ai.syncVisuals(rawDt, this.simTime);
      if (this._mpActive && this.started) {
        this._sendMultiplayerTelemetry();
      }
      if (this.started && !holdingGrid) {
        this._recordReplayFrame(rawDt);
      }
    }

    if (!this.paused || !this.started) {
      this.carModel.syncFromPhysics(this.physics, this.simTime);
      if (this.pit && this.pit.jackLiftY) {
        this.carModel.root.position.y += this.pit.jackLiftY;
      }
      this._updateRacingLineVisuals(rawDt, false, this.physics);
      this.sky.update(
        { x: this.physics.x, y: this.physics.y, z: this.physics.z },
        this.simTime,
        { fx: Math.sin(this.physics.yaw), fz: Math.cos(this.physics.yaw) }
      );
    }
    if (this.started) this.modeFx.update(this.paused ? 0 : rawDt, this.physics);
    this._updateCamera(this.paused && this.started ? 0 : rawDt);
    updateCockpitMotion(this, CAMERA_MODES[this.camIndex], rawDt, this.graphics.motion);
    if (this._rainAmount) this._updateRain(this.paused ? 0 : rawDt);
    this.nameTags.update(this.ai.cars, this.camera, this.started && this.ai.visible);
    const stepMs = performance.now() - simStartMs;
    this.simMs += (stepMs - this.simMs) * 0.12;

    if (this.started) {
      const stats = this.graphics.stats;
      this.hud.update(
        rawDt,
        this.simTime,
        this.physics,
        this.timing,
        this.ai,
        CAMERA_MODES[this.camIndex],
        this.usingGamepad,
        this.fps,
        {
          frameMs: Math.min(100, elapsedMs),
          avgFrameMs: this.avgFrameMs,
          low1Fps: stats.p99 ? 1000 / stats.p99 : 0,
          stats, scale: this.graphics.scale, fixedCadence: this.graphics.fixedCadence,
          mirrorCalls: this.mirrorCalls, mirrorTriangles: this.mirrorTriangles,
          simMs: this.simMs,
          calls: this.lastCalls,
          triangles: this.lastTriangles,
        },
        this.race
      );
    }

    // Update live HDR rearview wing mirrors every 3rd frame (4th at reduced scale) in T-CAM / COCKPIT (always on frame 0 for paused shots!)
    const activeMode = CAMERA_MODES[this.camIndex];
    const mirrorStep = this.graphics.scale <= 0.8 ? 4 : 3;
    const shouldRenderMirror =
      this.started &&
      !this.customCamera &&
      (activeMode === 'T-CAM' || activeMode === 'T-CAM HI' || activeMode === 'COCKPIT') &&
      (this._mirrorFrame % mirrorStep === 0);
    this._mirrorFrame++;

    this.renderer.info.reset();
    this.mirrorCalls = this.mirrorTriangles = 0;
    if (shouldRenderMirror) {
      const p = this.physics;
      const sinY = Math.sin(p.yaw);
      const cosY = Math.cos(p.yaw);
      const pitchSin = Math.sin(p.roadPitch);
      const bankSin = Math.sin(p.roadBank);
      const mFwdX = sinY, mFwdY = pitchSin, mFwdZ = cosY;
      const mRgtX = -cosY, mRgtY = bankSin, mRgtZ = sinY;
      this._tmpMirrorUp.set(
        mRgtY * mFwdZ - mRgtZ * mFwdY,
        mRgtZ * mFwdX - mRgtX * mFwdZ,
        mRgtX * mFwdY - mRgtY * mFwdX
      ).normalize();
      this._tmpMirrorPos.set(
        p.x + mFwdX * 0.56 + this._tmpMirrorUp.x * 0.96,
        p.y + mFwdY * 0.56 + this._tmpMirrorUp.y * 0.96,
        p.z + mFwdZ * 0.56 + this._tmpMirrorUp.z * 0.96
      );
      this._tmpMirrorLook.set(
        this._tmpMirrorPos.x - mFwdX * 42,
        this._tmpMirrorPos.y - mFwdY * 42 - 2.1,
        this._tmpMirrorPos.z - mFwdZ * 42
      );
      this.mirrorCam.up.copy(this._tmpMirrorUp);
      this.mirrorCam.position.copy(this._tmpMirrorPos);
      this.mirrorCam.lookAt(this._tmpMirrorLook);

      const prevShadowAuto = this.shadowUpdates.autoUpdate;
      this.shadowUpdates.autoUpdate = false;
      this.carModel.root.visible = false;
      this.renderer.setRenderTarget(this.mirrorRT);
      this.renderer.render(this.scene, this.mirrorCam);
      this.mirrorCalls = (this.renderer.info.render.drawCalls ?? this.renderer.info.render.calls);
      this.mirrorTriangles = this.renderer.info.render.triangles;
      this.renderer.setRenderTarget(null);
      this.carModel.root.visible = true;
      this.shadowUpdates.autoUpdate = prevShadowAuto;
    }

    // Drive speed-coupled radial motion blur, tunnel eye-adaptation & solar broadcast lens halation uniforms
    if (this.gradePass) {
      const u = this.gradePass.uniforms;
      if (u.uDetail) u.uDetail.value = detail;
      if (!this.gpu && detail >= 2) enableSceneDepth(this.composer);
      const speedBlur = this.graphics.motionBlur && this.started && !this.customCamera && activeMode !== 'TRACKSIDE'
        ? Math.max(0, Math.min(1, (this.physics.speedKmh - 175) / 155))
        : 0;
      u.uSpeedNorm.value = speedBlur;
      if (u.uBloomOn) u.uBloomOn.value = this.bloomPass && this.bloomPass.enabled ? 1.0 : 0.0;
      u.uTime.value = this.simTime;
      wetPlane(this, u);
      if (this._rainAmount) u.uWake.value.w = 0;
      else projectExhaust(this, u.uWake.value, activeMode);

      // Follow the continuous tunnel ramp even when a frame advances much less
      // than a metre. Do not flash on a reset, replay seek or camera change.
      const onboard = this.started && !this.customCamera && !this.replay?.active && activeMode !== 'TRACKSIDE';
      const ts = this.physics.trackS;
      const tunNow = onboard && this.trackId === 'monaco' ? Math.max(0, Math.min(1,(ts-1520)/30,(2000-ts)/30)) : 0;
      const inExit = onboard && this.trackId === 'monaco' && ts >= 1970 && ts < 2080;
      if (!inExit || this._reducedMotion?.matches || detail === 0) this._tunnelExitGlare = 0;
      else if (!this.paused) {
        const release = Math.max(0,(this._prevTunnelFactor ?? tunNow)-tunNow);
        this._tunnelExitGlare = Math.min(1,(this._tunnelExitGlare || 0)*Math.exp(-rawDt*3.8) + (release < 0.25 ? release : 0));
      }
      this._prevTunnelFactor = tunNow;
      u.uTunnel.value = tunNow;
      u.uTunnelExit.value = this._tunnelExitGlare || 0;

      const sunDir = this.sky.skyUniforms.uSunDir.value;
      this.camera.getWorldDirection(this._tmpCamFwd);
      const facingSun = this._tmpCamFwd.dot(sunDir);
      if (!this._rainAmount && tunNow < 0.1 && facingSun > 0.25 && this.sky.currentPreset !== 'overcast') {
        this._tmpSunProj.copy(this.camera.position).addScaledVector(sunDir, 2000).project(this.camera);
        u.uSunScreen.value.set(this._tmpSunProj.x * 0.5 + 0.5, this._tmpSunProj.y * 0.5 + 0.5);
        const goldenBoost = this.sky.currentPreset === 'golden' ? 1.45 : 0.85;
        u.uSunVis.value = Math.max(0, Math.min(1.5, ((facingSun - 0.25) / 0.75) * goldenBoost));
      } else {
        u.uSunVis.value = 0.0;
      }
    }

    // Cumulative counts include the rear-view pass on mirror frames.
    if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    this.lastCalls = (this.renderer.info.render.drawCalls ?? this.renderer.info.render.calls);
    this.lastTriangles = this.renderer.info.render.triangles;
    if (!this._drewFirstFrame) this._finishFirstFrame(firstFrameT0);
  }

  _finishFirstFrame(firstFrameT0) {
    // Both normal and direct replay startup must release the loading overlay.
    this._drewFirstFrame = true;
    bootStage(5, this.gpu ? 'WebGPU' : this.gpuFallback ? 'WebGL fallback' : 'WebGL', this.track.shortName);
    finishBoot();
    const now = performance.now();
    this.bootMs.firstFrame = +(now - firstFrameT0).toFixed(1);
    this.bootMs.pictureAt = +(now - this._bootStart).toFixed(1);
  }
}

// 8-primitive exact 2D F1 compound collider (4 open wheels + front wing + nosecone + sidepod core + rear wing)
InterlagosSim.CAR_COLLIDER_PARTS = [
  { kind: 'tire', lx:  1.68, lz: -0.84, hl: 0.365, hw: 0.165, r: 0.401 }, // FL
  { kind: 'tire', lx:  1.68, lz:  0.84, hl: 0.365, hw: 0.165, r: 0.401 }, // FR
  { kind: 'tire', lx: -1.92, lz: -0.83, hl: 0.365, hw: 0.210, r: 0.422 }, // RL
  { kind: 'tire', lx: -1.92, lz:  0.83, hl: 0.365, hw: 0.210, r: 0.422 }, // RR
  { kind: 'wing', lx:  2.60, lz:  0.00, hl: 0.210, hw: 0.990, r: 1.012 }, // Front wing blade
  { kind: 'body', lx:  1.58, lz:  0.00, hl: 0.840, hw: 0.230, r: 0.871 }, // Central nosecone
  { kind: 'body', lx: -0.25, lz:  0.00, hl: 1.540, hw: 0.775, r: 1.725 }, // Monocoque / sidepods / floor
  { kind: 'wing', lx: -2.18, lz:  0.00, hl: 0.255, hw: 0.490, r: 0.553 }, // Narrow rear wing / diffuser
];

(async () => {
  const urlTrack = new URLSearchParams(window.location.search).get('track');
  let savedTrack = 'interlagos';
  try {
    const st = localStorage.getItem('f1_gn_active_track_v1');
    if (st) savedTrack = st;
  } catch {}
  const entry = getTrackCatalogEntry(urlTrack || savedTrack);
  const preferred = wantsWebGPU(location.href, !!navigator.gpu) ? 'WebGPU' : 'WebGL';
  bootStage(1, preferred, entry.shortName);
  const initialDef = await loadTrackDefinition(entry.id);
  bootCircuit(entry, initialDef.samples);
  bootStage(2, preferred, entry.shortName);
  const choice = await chooseRenderer(location.href, !!navigator.gpu, async () => {
    const {prepareWebGPU} = await import('./gpu/renderer.js');
    return prepareWebGPU(document.getElementById('sim-canvas'));
  });
  bootStage(3, choice.gpu ? 'WebGPU' : choice.fallback ? 'WebGL fallback' : 'WebGL', entry.shortName);
  // Let the browser paint the scene-building stage before synchronous geometry work.
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  if (!choice.gpu) {
    new InterlagosSim(initialDef, choice);
    return;
  }
  try {
    choice.gpu.activate();
    let game;
    const fail = err => game ? game._gpuError(err) : location.replace(rendererUrl(location.href, 'auto', true));
    choice.gpu.renderer.onDeviceLost = fail;
    choice.gpu.renderer.backend.device.addEventListener('uncapturederror', event => fail(event.error));
    game = new InterlagosSim(initialDef, choice);
  } catch (err) {
    // Once TSL materials are installed, reset all GPU-bound resources on a clean WebGL page.
    gpuFailure();
    console.error('WebGPU startup failed:', err);
    location.replace(rendererUrl(location.href, 'auto', true));
  }
})().catch((err) => {
  abortBoot();
  console.error(err);
  showProblem(String(err?.message || err));
});
