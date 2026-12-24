import { buildWheelFace } from './steeringWheel.js';
import * as THREE from 'three';
import { buildDriverBodyGeometry, buildStrapsGeometry, bodySurfacePoint, CHEST_OUT } from './driverBody.js';
import { buildDriverHandGeometry, getGloveClothTexture, WHEEL_FINGER_HOLE, poseDriverWrist } from './driverHand.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { TireFinish } from './tireFinish.js';
import { WheelTravel, wheelTarget } from './wheelTravel.js';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import {
  bakeBodyContacts,
  buildFia2026UnifiedBody,
  buildFia2026CockpitRim,
  buildFia2026AirboxIntake,
  buildFia2026SidepodIntake,
  buildFia2026Halo,
  buildFia2026WheelCover,
  buildFia2026MirrorShell,
  buildCockpitLining,
  buildFia2026Helmet,
} from './fia2026Geometry.js';
import { buildFia2026BodyV2, buildFia2026SidepodIntakeV2, buildFia2026AirboxIntakeV2 } from './fia2026BodyV2.js';
import { WING_END_GONE, WING_GONE } from './damage.js';
import { buildRefFrontWing, buildRefRearWing, buildRefFloor, buildRefFinBlade, buildRefRearDeck, FRONT_WING, REAR_WING, easyCurve } from './refShapeParts.js';

import { IS_PHONE } from '../phone.js';
import { DEFAULT_DESIGN, liveryFromDesign, helmetFromDesign, paintDesignLayers, sanitizeDesign } from './customDesign.js';
import { DECAL_SLOTS, SHEET_W, SHEET_H, sidePatches, nosePatch, paintDecalSheet, teamSheetOf, hasArtwork, hasSponsors } from './teamDecals.js';

let _sennaHelmetPromise = null;
/**
 * The helmet shell: ONE smooth mesh shared by every helmet design. Three textures come with it:
 *  - map: the Classic Yellow livery, painted;
 *  - shine: how each spot shines (red = lacquer, green = roughness, blue = metalness): glossy paint, mirror visor, matt hardware;
 *  - mask: what the other designs may repaint (red = shell paint, green = clear rear panel, blue = brightness of the parts
 *    that keep their own colour: visor, sun strip, hardware).
 */
function loadSennaHelmetTemplate() {
  if (_sennaHelmetPromise) return _sennaHelmetPromise;
  if (IS_PHONE) return (_sennaHelmetPromise = new Promise(() => {})); // phones keep the simple helmet: this one unpacks to over 60 MB
  const base = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.BASE_URL) || '/';
  const url = `${base.replace(/\/$/, '')}/models/senna-helmet.glb`;
  _sennaHelmetPromise = new Promise((resolve, reject) => {
    const loader = new GLTFLoader();
    loader.load(
      url,
      (gltf) => {
        // Two copies of the same shell: "helmet_baked" (100,000 triangles, for the player's car and close-ups) and
        // "helmet_lod" (5,000 triangles, for the other cars on the grid, which are only ever seen from a distance).
        const parts = {};
        gltf.scene.traverse((obj) => {
          if (!obj.isMesh) return;
          if (!obj.geometry.attributes.normal) obj.geometry.computeVertexNormals();
          const src = obj.material;
          const maps = {
            map: src.map || null,
            shine: src.roughnessMap || src.metalnessMap || null,
            mask: src.emissiveMap || null,
          };
          if (maps.map) maps.map.anisotropy = 8;
          if (maps.mask) {
            maps.mask.colorSpace = THREE.NoColorSpace; // plain numbers, not a colour picture
            maps.mask.needsUpdate = true;
          }
          parts[obj.name.startsWith('helmet_lod') ? 'lod' : 'full'] = { geometry: obj.geometry, maps };
        });
        if (!parts.full) parts.full = parts.lod;
        if (!parts.lod) parts.lod = parts.full;
        if (!parts.full) { reject(new Error('helmet model has no mesh')); return; }
        resolve(parts);
      },
      undefined,
      (err) => {
        console.warn('[Helmet] Failed to load the helmet model, keeping the simple helmet:', err);
        reject(err);
      },
    );
  });
  return _sennaHelmetPromise;
}

/**
 * A lighter triangle list for a heavy car part: about a fifth of the triangles, all of them between points of the
 * original (the points, normals and texture coordinates are shared with it, nothing is copied or moved), never
 * straying more than 12 mm from the original surface. Parts with identical geometry on different cars reuse one result.
 */
const _liteIndexCache = new Map();
const _liteGeoCache = new WeakMap();
function makeLiteGeometry(g) {
  if (_liteGeoCache.has(g)) return _liteGeoCache.get(g);
  const lite = buildLiteGeometry(g);
  _liteGeoCache.set(g, lite);
  return lite;
}
function buildLiteGeometry(g) {
  const pos = g.attributes.position;
  const nrm = g.attributes.normal, uv = g.attributes.uv;
  const n = pos.count;
  const idxSrc = g.index.array;
  // cheap content signature (sizes + a sample of the points)
  let sig = 0;
  const pa = pos.array, step = Math.max(3, Math.floor(pa.length / 600));
  for (let i = 0; i < pa.length; i += step) sig = (sig * 31 + Math.round(pa[i] * 4096)) | 0;
  const key = `${idxSrc.length}|${n}|${sig}`;
  let liteIdx = _liteIndexCache.get(key);
  if (liteIdx === undefined) {
    liteIdx = null;
    try {
      const indices = idxSrc instanceof Uint32Array ? idxSrc : new Uint32Array(idxSrc);
      const positions = pa instanceof Float32Array && pos.itemSize === 3 ? pa : new Float32Array(pa);
      const target = Math.floor(indices.length * 0.2 / 3) * 3;
      let out;
      if (nrm && uv && !nrm.isInterleavedBufferAttribute && !uv.isInterleavedBufferAttribute) {
        const att = new Float32Array(n * 5);
        for (let i = 0; i < n; i++) {
          att[i * 5] = nrm.array[i * 3]; att[i * 5 + 1] = nrm.array[i * 3 + 1]; att[i * 5 + 2] = nrm.array[i * 3 + 2];
          att[i * 5 + 3] = uv.array[i * 2]; att[i * 5 + 4] = uv.array[i * 2 + 1];
        }
        out = MeshoptSimplifier.simplifyWithAttributes(indices, positions, 3, att, 5, [0.5, 0.5, 0.5, 0.5, 0.5], null, target, 0.012, ['ErrorAbsolute']);
      } else {
        out = MeshoptSimplifier.simplify(indices, positions, 3, target, 0.012, ['ErrorAbsolute']);
      }
      const res = out[0];
      if (res && res.length >= 3 && res.length < indices.length * 0.8) liteIdx = n > 65535 ? new Uint32Array(res) : new Uint16Array(res);
    } catch (e) {
      console.warn('[car] could not build the light model for a part:', e);
    }
    _liteIndexCache.set(key, liteIdx);
  }
  if (!liteIdx) return null;
  const lite = new THREE.BufferGeometry();
  for (const name of Object.keys(g.attributes)) lite.setAttribute(name, g.attributes[name]);
  lite.setIndex(new THREE.BufferAttribute(liteIdx, 1));
  lite.boundingBox = g.boundingBox;
  lite.boundingSphere = g.boundingSphere || (g.computeBoundingSphere(), g.boundingSphere);
  return lite;
}

let helmetMaterialFactory;
export function setHelmetMaterialFactory(factory) { helmetMaterialFactory = factory; }

const HELMET_PATTERN_ID = { bands: 1, stripe: 2, cap: 3 };
/** Draws nothing in the picture; a mesh using it only casts a shadow. */
const HELMET_SHADOW_ONLY_MAT = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });

/** One material per car, so every car on the grid can wear its own design on the shared shell. */
function makeHelmetShellMaterial(maps) {
  const options = {
    map: maps.map,
    color: 0xf0f0f0, // a touch under white: the bright crown stops washing out under the overhead light
    roughnessMap: maps.shine,
    metalnessMap: maps.shine,
    roughness: maps.shine ? 1.0 : 0.14,
    metalness: maps.shine ? 1.0 : 0.05,
    clearcoat: 1.0,
    clearcoatMap: maps.shine,
    clearcoatRoughness: 0.04,
    envMapIntensity: 0.85,
  };
  const u = {
    uHelmetMask: { value: maps.mask },
    uHelmetPattern: { value: 0 }, // 0 = the painted Classic Yellow texture; 1 bands, 2 stripe, 3 cap
    uHelmetBase: { value: new THREE.Color() },
    uHelmetA: { value: new THREE.Color() },
    uHelmetB: { value: new THREE.Color() },
    uHelmetPin: { value: new THREE.Color() },
  };
  const mat = helmetMaterialFactory ? helmetMaterialFactory(options, u) : new THREE.MeshPhysicalMaterial(options);
  mat.userData.helmetUniforms = u;
  if (helmetMaterialFactory || !maps.map || !maps.mask) return mat;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHelmetPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHelmetPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uHelmetMask;
        uniform float uHelmetPattern;
        uniform vec3 uHelmetBase, uHelmetA, uHelmetB, uHelmetPin;
        varying vec3 vHelmetPos;
        float helmetBand(float v, float lo, float hi) {
          float w = max(fwidth(v), 1e-4) * 0.75;
          return smoothstep(lo - w, lo + w, v) - smoothstep(hi - w, hi + w, v);
        }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        if (uHelmetPattern > 0.5) {
          vec3 mk = texture2D(uHelmetMask, vMapUv).rgb;
          float h = (vHelmetPos.y + 0.113) / 0.001007;   // height above the helmet base, mm
          float lat = abs(vHelmetPos.x) / 0.001007;      // distance from the centre line, mm
          vec3 ink = vec3(0.006, 0.007, 0.009);
          vec3 pc = uHelmetBase;
          if (uHelmetPattern < 1.5) {
            // bands: the classic layout - a broad band over the visor, another under it, each edged light then dark
            pc = mix(pc, ink, helmetBand(h, 137.55, 175.7));
            pc = mix(pc, uHelmetPin, helmetBand(h, 139.35, 173.9));
            pc = mix(pc, uHelmetA, helmetBand(h, 141.75, 171.5));
            pc = mix(pc, ink, helmetBand(h, 60.55, 98.7));
            pc = mix(pc, uHelmetPin, helmetBand(h, 62.35, 96.9));
            pc = mix(pc, uHelmetB, helmetBand(h, 64.75, 94.5));
          } else if (uHelmetPattern < 2.5) {
            // stripe: a broad stripe from the chin over the crown to the nape, a fine line each side, one low ring
            pc = mix(pc, uHelmetPin, helmetBand(h, 20.0, 25.0));
            pc = mix(pc, uHelmetB, helmetBand(lat, 33.0, 38.0));
            pc = mix(pc, uHelmetA, helmetBand(lat, -5.0, 26.0));
          } else {
            // cap: the top of the helmet in a second colour, edged with two fine rings; one ring low down
            pc = mix(pc, uHelmetA, helmetBand(h, 176.0, 500.0));
            pc = mix(pc, uHelmetPin, helmetBand(h, 172.0, 176.0));
            pc = mix(pc, uHelmetB, helmetBand(h, 165.5, 169.0));
            pc = mix(pc, uHelmetB, helmetBand(h, 56.0, 64.0));
            pc = mix(pc, uHelmetPin, helmetBand(h, 52.5, 56.0));
          }
          vec3 clearPanel = vec3(0.68, 0.78, 0.86);
          vec3 col = vec3(pow(mk.b, 2.2)) + pc * mk.r + mix(clearPanel, pc, 0.62) * mk.g;
          diffuseColor.rgb = diffuse * col;
        }`);
  };
  mat.customProgramCacheKey = () => 'helmet-shell-v1';
  return mat;
}

/** Point a helmet shell material at one of HELMET_DESIGNS. */
function applyHelmetShellDesign(mat, key) {
  const u = mat?.userData?.helmetUniforms;
  if (!u) return;
  const d = HELMET_DESIGNS[key] || HELMET_DESIGNS.classic;
  u.uHelmetPattern.value = key === 'classic' || !HELMET_DESIGNS[key] ? 0 : (HELMET_PATTERN_ID[d.pattern] || 1);
  u.uHelmetBase.value.set(d.base);
  u.uHelmetA.value.set(d.a);
  u.uHelmetB.value.set(d.b);
  u.uHelmetPin.value.set(d.pin);
}

export const LIVERIES = {
  brasil: {
    name: 'Brasil Emerald',
    design: 'brasil', // emerald over a blue underbody, a broad yellow sweep between them, yellow along the fin
    primary: 0x006633,
    secondary: 0xffd000,
    accent: 0x0a399e,
    hexPrimary: '#006633',
    hexPrimaryDark: '#003d1f',
    hexSecondary: '#ffd000',
    hexAccent: '#0a399e',
    gloveHex: 0x00a651,
    number: '12',
    metalness: 0.34,
    roughness: 0.21,
  },
  crimson: {
    name: 'Scuderia Red',
    design: 'sf', // red, a white panel round the cockpit and over the top of the engine cover, dark underbody, black wings
    wing: 0x14161b,
    hexWing: '#14161b',
    primary: 0xc80815,
    secondary: 0xffd000,
    accent: 0x12141a,
    hexPrimary: '#c80815',
    hexPrimaryDark: '#7a040c',
    hexSecondary: '#ffd000',
    hexAccent: '#12141a',
    gloveHex: 0xdc2626,
    number: '16',
    metalness: 0.30,
    roughness: 0.20,
  },
  papaya: {
    name: 'Papaya Gold',
    design: 'mcl', // papaya with a silver wedge over the engine cover and a black underbody
    primary: 0xff7a00,
    secondary: 0x11151d,
    accent: 0x22d3ee,
    hexPrimary: '#ff7a00',
    hexPrimaryDark: '#9e4000',
    hexSecondary: '#11151d',
    hexAccent: '#22d3ee',
    gloveHex: 0xf97316,
    number: '4',
    metalness: 0.28,
    roughness: 0.21,
  },
  silver: {
    name: 'Silver Arrow',
    design: 'w17', // gloss black, fine teal lines, a field of stars fading in to silver over the engine cover
    primary: 0x0b0d10,
    secondary: 0x00d2be,
    accent: 0xc5cad1,
    hexPrimary: '#0b0d10',
    hexPrimaryDark: '#050607',
    hexSecondary: '#00d2be',
    hexAccent: '#c5cad1',
    gloveHex: 0x00d2be,
    number: '63',
    metalness: 0.55,
    roughness: 0.13,
    sponsorText: 'PETRONAS', // plain lettering along each sidepod; '' leaves it off
  },
  cobalt: {
    name: 'Midnight Bull',
    design: 'rb', // deep gloss navy with blue shards, yellow nose and roll hoop, a red bull along the engine cover
    wing: 0x0a0c14,
    hexWing: '#0a0c14',
    envMapIntensity: 1.15,
    primary: 0x0b1240,
    secondary: 0xffc20e,
    accent: 0xdc2626,
    hexPrimary: '#0b1240',
    hexPrimaryDark: '#060a24',
    hexSecondary: '#ffc20e',
    hexAccent: '#dc2626',
    gloveHex: 0xffc20e,
    number: '1',
    metalness: 0.36,
    roughness: 0.22,
  },
  aston: {
    name: 'British Racing Green',
    design: 'amr', // racing green, lime over the sidepod tops breaking into dots, a fin that darkens towards the tail
    primary: 0x004d43,
    secondary: 0xcedc00,
    accent: 0x0b171a,
    hexPrimary: '#004d43',
    hexPrimaryDark: '#002c26',
    hexSecondary: '#cedc00',
    hexAccent: '#0b171a',
    gloveHex: 0xcedc00,
    number: '14',
    metalness: 0.40,
    roughness: 0.20,
  },
  alpine: {
    name: 'Azure Pink',
    design: 'a526', // blue front, pink tail behind leaning slashes, black underbody
    primary: 0x006cc2,
    secondary: 0xf472b6,
    accent: 0x111827,
    hexPrimary: '#006cc2',
    hexPrimaryDark: '#003e73',
    hexSecondary: '#f472b6',
    hexAccent: '#111827',
    gloveHex: 0xf472b6,
    number: '10',
    metalness: 0.34,
    roughness: 0.21,
  },
  williams: {
    name: 'Royal Blue',
    design: 'fw48', // cobalt blue, a white panel over the rear of the engine cover behind a black slash, fine white and red lines
    primary: 0x004ee0,
    secondary: 0x38bdf8,
    accent: 0x0c1426,
    hexPrimary: '#004ee0',
    hexPrimaryDark: '#00297a',
    hexSecondary: '#38bdf8',
    hexAccent: '#0c1426',
    gloveHex: 0x38bdf8,
    number: '23',
    metalness: 0.36,
    roughness: 0.20,
  },
  haas: {
    name: 'Apex White',
    design: 'vf26', // white, a red swoosh over a black underbody, red roll hoop, black tail
    primary: 0xeef2f6,
    secondary: 0xd4141c,
    accent: 0x111318,
    hexPrimary: '#eef2f6',
    hexPrimaryDark: '#94a3b8',
    hexSecondary: '#d4141c',
    hexAccent: '#111318',
    gloveHex: 0xef4444,
    number: '27',
    metalness: 0.20,
    roughness: 0.22,
  },
  sauber: {
    name: 'Titan Lava',
    design: 'audi', // titanium silver front, black over the engine cover, a red block low at the rear, black wings
    wing: 0x0c0d10,
    hexWing: '#0c0d10',
    finInk: '#f4f6fa',
    primary: 0xb3b8be,
    secondary: 0xf23a14,
    accent: 0x0c0d10,
    hexPrimary: '#b3b8be',
    hexPrimaryDark: '#6f747b',
    hexSecondary: '#f23a14',
    hexAccent: '#0c0d10',
    gloveHex: 0xf23a14,
    number: '5',
    metalness: 0.62,
    roughness: 0.22,
  },
  bulls: {
    name: 'Faenza White',
    design: 'vcarb', // white, royal blue rising from the underbody to the tail through a field of dots, navy wings
    wing: 0x101c52,
    hexWing: '#101c52',
    primary: 0xf1f3f6,
    secondary: 0x1736d6,
    accent: 0xe11d48,
    hexPrimary: '#f1f3f6',
    hexPrimaryDark: '#aab0ba',
    hexSecondary: '#1736d6',
    hexAccent: '#e11d48',
    gloveHex: 0x1736d6,
    number: '30',
    metalness: 0.18,
    roughness: 0.22,
  },
  fia2026: {
    name: 'FIA 2026 Concept',
    primary: 0x061c58,
    secondary: 0xfacc15,
    accent: 0xea580c,
    hexPrimary: '#061c58',
    hexPrimaryDark: '#04123c',
    hexSecondary: '#facc15',
    hexAccent: '#ea580c',
    gloveHex: 0xfacc15,
    number: '26',
    // Deep solid glossy navy as in the FIA renders: almost no metallic flake, soft reflections
    metalness: 0.0,
    roughness: 0.20,
    envMapIntensity: 0.22,
    flake: 0.012,
    clearcoat: 0.45, // softer lacquer highlights, so the navy stays dark under strong light
    specular: 0.45,
  },
};

// The player's own design (see customDesign.js) is one more livery, 'custom', painted from its recipe.
LIVERIES.custom = liveryFromDesign(DEFAULT_DESIGN);

/** The colour that tells a team apart in a list: the first of its colours that shows on a dark background. */
export function liveryMark(key) {
  const l = LIVERIES[key] || LIVERIES.silver;
  const shows = (hex) => [1, 3, 5].some((i) => parseInt(hex.slice(i, i + 2), 16) > 0x70);
  return [l.hexPrimary, l.hexAccent, l.hexSecondary].find(shows) || '#cbd5e1';
}

/**
 * Driver helmet paint schemes. base = main colour; a / b / pin = the colours of the pattern laid over it.
 * pattern: 'bands' (rings above and below the visor), 'stripe' (chin-to-nape stripe over the crown), 'cap' (coloured top).
 */
export const HELMET_DESIGNS = {
  classic: { name: 'Classic Yellow', base: '#f6c400', pattern: 'bands', a: '#0a8a3a', b: '#0a1c66', pin: '#f8fafc', text: 'BRASIL' },
  rosso: { name: 'Rosso', base: '#c8102e', pattern: 'bands', a: '#f8fafc', b: '#111418', pin: '#f6c400' },
  ice: { name: 'Ice White', base: '#f4f6f8', pattern: 'stripe', a: '#0b3fae', b: '#d81e2c', pin: '#0b3fae' },
  stealth: { name: 'Stealth', base: '#15181d', pattern: 'stripe', a: '#4ae54a', b: '#8a9099', pin: '#4ae54a' },
  sunset: { name: 'Sunset', base: '#ff7a00', pattern: 'cap', a: '#101a4a', b: '#22d3ee', pin: '#f8fafc' },
  royal: { name: 'Royal Gold', base: '#0b1f6b', pattern: 'cap', a: '#e8b923', b: '#f8fafc', pin: '#e8b923' },
  azure: { name: 'Azure', base: '#1677d2', pattern: 'bands', a: '#f472b6', b: '#0c1426', pin: '#f8fafc' },
  lime: { name: 'Racing Lime', base: '#0a4d43', pattern: 'stripe', a: '#cedc00', b: '#f8fafc', pin: '#cedc00' },
};
HELMET_DESIGNS.custom = helmetFromDesign(DEFAULT_DESIGN);
/** The helmet a car wears when its driver has not picked one: one per team, so the grid is not ten identical helmets. */
const LIVERY_HELMET = {
  brasil: 'classic', crimson: 'rosso', papaya: 'sunset', silver: 'ice', cobalt: 'royal',
  aston: 'lime', alpine: 'azure', williams: 'ice', haas: 'rosso', sauber: 'stealth', fia2026: 'classic', custom: 'custom',
};

/**
 * Paint layouts for the team liveries (the FIA 2026 concept car has its own fixed layout).
 * Every layout uses the same three team colours; only where the colour goes on the car changes.
 */
export const LIVERY_DESIGNS = {
  sweep: 'A - Sweep band',
  split: 'B - Two-tone',
  fade: 'C - Carbon tail',
  spine: 'D - Racing stripe',
};
/**
 * Makes `design` the 'custom' livery and helmet. Returns the design as the game will show it (checked; the
 * saving step optimises it first, see optimiseDesign). Cars already wearing it must be told with `car.refreshCustomDesign()`.
 * The old pictures are thrown away, so there is never more than one custom livery in memory.
 */
/**
 * The rear crash structure as one skin: cross-sections with rounded corners (a superellipse), wide and tall where
 * it leaves the gearbox, slimmer towards the back, and closed by a rounded end. In the car's frame (z backwards negative).
 */
function crashStructureGeometry() {
  // [z, centre height, half width, half height, roundness (2 = ellipse, higher = squarer)]
  const sections = [
    [-2.060, 0.372, 0.118, 0.142, 2.6],
    [-2.180, 0.360, 0.104, 0.126, 2.8],
    [-2.330, 0.346, 0.090, 0.110, 3.2],
    [-2.500, 0.335, 0.078, 0.097, 3.6],
    [-2.625, 0.330, 0.071, 0.090, 3.8],
  ];
  // the end: a quarter-round fillet 2.6 cm deep, then a flat face for the light
  const [zE, yE, wE, hE, nE] = sections[sections.length - 1];
  const R = 0.026;
  for (let k = 1; k <= 4; k++) {
    const a = (k / 4) * Math.PI * 0.5;
    sections.push([zE - R * Math.sin(a), yE, wE - R * (1 - Math.cos(a)), hE - R * (1 - Math.cos(a)), nE]);
  }
  const N = 36;
  const pos = [], uv = [], idx = [];
  sections.forEach(([z, cy, hw, hh, n], i) => {
    for (let j = 0; j <= N; j++) {
      const t = (j / N) * Math.PI * 2;
      const c = Math.cos(t), sn = Math.sin(t);
      pos.push(Math.sign(c) * Math.abs(c) ** (2 / n) * hw, cy + Math.sign(sn) * Math.abs(sn) ** (2 / n) * hh, z);
      uv.push((j / N) * 2, i * 0.6);
    }
  });
  const ring = N + 1;
  for (let i = 0; i < sections.length - 1; i++) {
    for (let j = 0; j < N; j++) {
      const a = i * ring + j, b = a + 1, c = a + ring, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  // flat end face (facing rearward along -z)
  const last = (sections.length - 1) * ring;
  const centre = pos.length / 3;
  pos.push(0, yE, zE - R);
  uv.push(0.5, 0.5);
  for (let j = 0; j < N; j++) idx.push(last + j, centre, last + j + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // the seam's two columns are the same points: give them the same normal, or a line shows along the beam
  const nrm = g.attributes.normal;
  for (let i = 0; i < sections.length; i++) {
    const a = i * ring, b = a + N;
    const x = nrm.getX(a) + nrm.getX(b), y = nrm.getY(a) + nrm.getY(b), z = nrm.getZ(a) + nrm.getZ(b);
    const l = Math.hypot(x, y, z) || 1;
    nrm.setXYZ(a, x / l, y / l, z / l);
    nrm.setXYZ(b, x / l, y / l, z / l);
  }
  return g;
}

export function setCustomDesign(design) {
  const d = sanitizeDesign(design);
  LIVERIES.custom = liveryFromDesign(d);
  HELMET_DESIGNS.custom = helmetFromDesign(d);
  for (const cache of [_liveryTexCache, _decalSheetCache, _wingDecalCache, _fwMainTexCache, _fwFlapTexCache, _helmetTexCache]) {
    for (const [key, tex] of cache) {
      if (key === 'custom' || key.startsWith('custom|') || key.startsWith('custom_')) { tex.dispose?.(); cache.delete(key); }
    }
  }
  return d;
}

/** Sets only the 'custom' helmet entry (so any saved design's helmet can be worn on any team livery). */
export function setCustomHelmetDesign(design) {
  const d = sanitizeDesign(design);
  HELMET_DESIGNS.custom = helmetFromDesign(d);
  for (const [key, tex] of _helmetTexCache) {
    if (key === 'custom' || key.startsWith('custom|') || key.startsWith('custom_')) { tex.dispose?.(); _helmetTexCache.delete(key); }
  }
  return HELMET_DESIGNS.custom;
}

let _designPreview = null;
/** Car studio only: show every team livery in one chosen layout (null = each livery's own). */
export function setLiveryDesignPreview(design) {
  _designPreview = LIVERY_DESIGNS[design] ? design : null;
}
function liveryDesignOf(liveryKey, liv) {
  if (liveryKey === 'fia2026') return 'fia';
  return _designPreview || liv.design || 'sweep';
}

const COMPOUND_HEX = {
  soft: '#ff2e3a',
  medium: '#ffd000',
  hard: '#f1f5f9',
  intermediate: '#22c55e',
  wet: '#278aff',
};

/** Smooth Catmull-Rom interpolation across control stations for organic automotive aero lofting */
function interpolateStations(ctrl, outCount) {
  const m = ctrl.length;
  const cr = (v0, v1, v2, v3, t) => {
    const t2 = t * t, t3 = t2 * t;
    return 0.5 * ((2 * v1) + (-v0 + v2) * t + (2 * v0 - 5 * v1 + 4 * v2 - v3) * t2 + (-v0 + 3 * v1 - 3 * v2 + v3) * t3);
  };
  const out = [];
  for (let k = 0; k < outCount; k++) {
    const u = (k / (outCount - 1)) * (m - 1);
    const i = Math.min(m - 2, Math.floor(u));
    const t = u - i;
    const s0 = ctrl[Math.max(0, i - 1)];
    const s1 = ctrl[i];
    const s2 = ctrl[i + 1];
    const s3 = ctrl[Math.min(m - 1, i + 2)];
    out.push({
      z: cr(s0.z, s1.z, s2.z, s3.z, t),
      cx: cr(s0.cx ?? 0, s1.cx ?? 0, s2.cx ?? 0, s3.cx ?? 0, t),
      cy: cr(s0.cy, s1.cy, s2.cy, s3.cy, t),
      rx: Math.max(0.015, cr(s0.rx, s1.rx, s2.rx, s3.rx, t)),
      ryTop: Math.max(0.012, cr(s0.ryTop, s1.ryTop, s2.ryTop, s3.ryTop, t)),
      ryBot: Math.max(0.012, cr(s0.ryBot, s1.ryBot, s2.ryBot, s3.ryBot, t)),
      powTop: Math.max(1.2, cr(s0.powTop ?? 2.0, s1.powTop ?? 2.0, s2.powTop ?? 2.0, s3.powTop ?? 2.0, t)),
      powBot: Math.max(1.2, cr(s0.powBot ?? 2.4, s1.powBot ?? 2.4, s2.powBot ?? 2.4, s3.powBot ?? 2.4, t)),
      undercut: cr(s0.undercut ?? 0, s1.undercut ?? 0, s2.undercut ?? 0, s3.undercut ?? 0, t),
      gully: cr(s0.gully ?? 0, s1.gully ?? 0, s2.gully ?? 0, s3.gully ?? 0, t),
      cannon: cr(s0.cannon ?? 0, s1.cannon ?? 0, s2.cannon ?? 0, s3.cannon ?? 0, t),
    });
  }
  return out;
}

/** High-res sculpted super-ellipse loft with concave undercut, waterslide gully & twin cooling cannon shoulders */
function createLoftedShell(ctrlStations, radialSegs = 34, subStations = 30, capEnds = true, sideSign = 0) {
  const stations = subStations > ctrlStations.length ? interpolateStations(ctrlStations, subStations) : ctrlStations;
  const nS = stations.length;
  const ring = radialSegs + 1;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i < nS; i++) {
    const st = stations[i];
    const vCoord = i / (nS - 1);
    const powTop = st.powTop ?? 2.0;
    const powBot = st.powBot ?? 2.4;
    const cx = st.cx ?? 0;
    const uc = st.undercut ?? 0;
    const gl = st.gully ?? 0;
    const cn = st.cannon ?? 0;

    for (let j = 0; j <= radialSegs; j++) {
      const uCoord = j / radialSegs;
      const a = uCoord * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const isTop = sa >= 0;
      const ry = isTop ? st.ryTop : st.ryBot;
      const p = isTop ? powTop : powBot;
      let sx = Math.sign(ca) * Math.pow(Math.abs(ca), 2 / p);
      let sy = Math.sign(sa) * Math.pow(Math.abs(sa), 2 / p);

      // Authentic 2025 deep concave lower sidepod undercut waist!
      if (!isTop && uc > 0 && sideSign !== 0) {
        const outerMask = Math.max(0, sx * sideSign);
        const lowMask = Math.sin(Math.min(1, -sa) * Math.PI);
        sx -= sideSign * outerMask * lowMask * uc;
      }
      // Subtle waterslide cooling gully on top deck of sidepod
      if (isTop && gl > 0) {
        const topCenter = Math.max(0, 1 - Math.abs(sx) * 1.45);
        sy -= topCenter * topCenter * sa * gl;
      }
      // Sculpted twin shoulder "cannon" bulges on upper rear engine cover
      if (isTop && cn > 0 && sideSign === 0) {
        const shoulder = Math.exp(-Math.pow((Math.abs(sx) - 0.56) / 0.24, 2));
        sy += shoulder * sa * cn;
      }

      positions.push(cx + sx * st.rx, st.cy + sy * ry, st.z);
      uvs.push(uCoord, vCoord);
    }
  }

  for (let i = 0; i < nS - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * ring + j;
      const b = a + 1;
      const c = (i + 1) * ring + j;
      const d = c + 1;
      const dz = stations[i + 1].z - stations[i].z;
      if (dz < 0) indices.push(a, c, b, b, c, d);
      else indices.push(a, b, c, b, d, c);
    }
  }

  if (capEnds) {
    const fCenter = positions.length / 3;
    positions.push(stations[0].cx ?? 0, stations[0].cy, stations[0].z);
    uvs.push(0.5, 0);
    for (let j = 0; j < radialSegs; j++) indices.push(fCenter, j, j + 1);

    const rCenter = positions.length / 3;
    const last = stations[nS - 1];
    const base = (nS - 1) * ring;
    positions.push(last.cx ?? 0, last.cy, last.z);
    uvs.push(0.5, 1);
    for (let j = 0; j < radialSegs; j++) indices.push(rCenter, base + j + 1, base + j);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** True cambered aerodynamic airfoil wing with optional central spoon dip, upward gull-wing arch & sweep */
function createAirfoilWingGeo(
  span,
  chord,
  thick,
  camber,
  spoonDrop = 0,
  sweepBack = 0,
  segsX = 26,
  segsC = 9,
  centerGapArch = 0
) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const ring = segsC * 2 + 1;

  for (let ix = 0; ix <= segsX; ix++) {
    const ux = (ix / segsX) * 2 - 1; // -1..+1
    const ax = Math.abs(ux);
    const x = ux * (span * 0.5);
    const spoon = spoonDrop * Math.pow(Math.cos(ux * Math.PI * 0.5), 1.7);
    const arch = centerGapArch * Math.sin(ax * Math.PI * 0.85);
    const chordScale = 1.0 - ax * (spoonDrop > 0 ? 0.14 : 0.09);
    const cLen = chord * chordScale;
    const zOff = -Math.pow(ax, 1.28) * sweepBack;

    for (let ic = 0; ic <= segsC * 2; ic++) {
      const upper = ic <= segsC;
      const t = upper ? (ic / segsC) : (1 - (ic - segsC) / segsC); // 0 = leading edge (+Z), 1 = trailing (-Z)
      const z = zOff + (0.5 - t) * cLen;
      const halfT = thick * 0.5 * (Math.sqrt(Math.max(0.001, t)) * (1 - t) * 2.55 + (1 - t) * 0.16);
      const midY = -camber * 4 * t * (1 - t) - spoon + arch;
      const y = midY + (upper ? halfT : -halfT);
      positions.push(x, y, z);
      uvs.push(ix / segsX, ic / (segsC * 2));
    }
  }

  for (let ix = 0; ix < segsX; ix++) {
    for (let ic = 0; ic < segsC * 2; ic++) {
      const a = ix * ring + ic;
      const b = a + 1;
      const c = (ix + 1) * ring + ic;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Shared outer sidewall profile (radius fraction -> half-width fraction) so sidewall decals hug the real 3D bulge! */
const TIRE_SIDEWALL_CURVE = [
  [0.648, 0.920],
  [0.755, 1.016],
  [0.865, 1.046],
  [0.935, 0.996],
];

/** High-resolution 18-inch Pirelli P Zero F1 slick tire with softly crowned tread, rim-protector bead & bulging rounded sidewalls! */
function createTireProfileGeometry(radius, width) {
  const hw = width * 0.5;
  const rRim = radius * 0.625;
  const pts = [
    new THREE.Vector2(rRim, -hw * 0.875),
    ...TIRE_SIDEWALL_CURVE.map(([rf, wf]) => new THREE.Vector2(radius * rf, -hw * wf)),
    new THREE.Vector2(radius * 0.972, -hw * 0.885),
    new THREE.Vector2(radius * 0.994, -hw * 0.620),
    new THREE.Vector2(radius * 1.005, 0),
    new THREE.Vector2(radius * 0.994, hw * 0.620),
    new THREE.Vector2(radius * 0.972, hw * 0.885),
    ...TIRE_SIDEWALL_CURVE.slice().reverse().map(([rf, wf]) => new THREE.Vector2(radius * rf, hw * wf)),
    new THREE.Vector2(rRim, hw * 0.875),
  ];
  const geo = new THREE.LatheGeometry(pts, 40);
  geo.rotateZ(Math.PI * 0.5);
  return geo;
}

/** Curved 3D sidewall decal shell hugging the real tire bulge (replaces flat plane stickers). */
function createTireSidewallGeometry(radius, width, side, offset = 0.0018) {
  const hw = width * 0.5;
  // Listed outer shoulder -> inner bead so normals face +Y before rotateZ, then outward along +/-X.
  const pts = TIRE_SIDEWALL_CURVE.slice().reverse().map(([rf, wf]) => new THREE.Vector2(radius * rf, hw * wf + offset));
  const geo = new THREE.LatheGeometry(pts, 28);
  geo.rotateZ(side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const span = radius * 1.94;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, 0.5 + (side > 0 ? -pos.getZ(i) : pos.getZ(i)) / span, 0.5 + pos.getY(i) / span);
  }
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** Sculpted stepped F1 center-lock wheel nut with flanged retaining collar, spline crown & recessed axle bore. */
function createCenterLockNutGeometry(outSide) {
  const pts = [
    new THREE.Vector2(0.048, -0.014),
    new THREE.Vector2(0.048, -0.004),
    new THREE.Vector2(0.041,  0.000),
    new THREE.Vector2(0.039,  0.012),
    new THREE.Vector2(0.032,  0.017),
    new THREE.Vector2(0.026,  0.017),
    new THREE.Vector2(0.022,  0.002),
    new THREE.Vector2(0.000,  0.002),
  ];
  const geo = new THREE.LatheGeometry(pts, 12);
  geo.rotateZ(outSide > 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/** Shared static caches across all 10 F1 cars (fast startup + low VRAM!) */
let _sharedTreadTex = null;
let _sharedTreadBumpTex = null;
let _sharedTreadRoughTex = null;
let _sharedRotorTex = null;
let _sharedRadCoreTex = null;
let _sharedWheelAoTex = null;
let _sharedGloveTex = null;
let _sharedHaloTex = null;
const _helmetTexCache = new Map();
let _cockpitWellUV = null; // filled in when the body is built
let _sharedCoamingTex = null;
let _sharedWheelCoverTex = null;
let _sharedWheelCoverBumpTex = null;
const _sidewallCache = new Map();
const _sidewallBlurCache = new Map();
const _liveryTexCache = new Map();
const _sidepodTexCache = new Map();
const _decalSheetCache = new Map();
const _wingDecalCache = new Map();
const _fwMainTexCache = new Map();
const _fwFlapTexCache = new Map();

function getWheelAoTexture() {
  if (_sharedWheelAoTex) return _sharedWheelAoTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 96;
  const ctx = c.getContext('2d');
  // Outer soft ambient occlusion penumbra around tire base
  ctx.save();
  ctx.translate(32, 48);
  ctx.scale(30, 44);
  const g = ctx.createRadialGradient(0, 0, 0.12, 0, 0, 1);
  g.addColorStop(0, 'rgba(0,0,0,0.86)');
  g.addColorStop(0.45, 'rgba(0,0,0,0.60)');
  g.addColorStop(0.75, 'rgba(0,0,0,0.20)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  // A loaded slick touches the road across most of its width, not in a long oval.
  // Layer a short, feathered contact patch over the softer shadow of the carcass.
  const patch = ctx.getImageData(0, 0, c.width, c.height);
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      const d = ((x - 31.5) / 18) ** 4 + ((y - 47.5) / 14) ** 4;
      const alpha = (y * c.width + x) * 4 + 3;
      patch.data[alpha] += (255 - patch.data[alpha]) / (1 + d * d);
    }
  }
  ctx.putImageData(patch, 0, 0);
  _sharedWheelAoTex = new THREE.CanvasTexture(c);
  return _sharedWheelAoTex;
}

function getNomexGloveTexture() {
  if (_sharedGloveTex) return _sharedGloveTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#1b2028';
  ctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 6) {
    ctx.fillStyle = y % 12 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.16)';
    ctx.fillRect(0, y, 128, 2);
  }
  for (let x = 0; x < 128; x += 8) {
    ctx.fillStyle = 'rgba(255,255,255,0.025)';
    ctx.fillRect(x, 0, 1, 128);
  }
  ctx.strokeStyle = 'rgba(180,192,210,0.14)';
  ctx.setLineDash([4, 3]);
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(0, 42); ctx.lineTo(128, 42); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, 88); ctx.lineTo(128, 88); ctx.stroke();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  _sharedGloveTex = t;
  return t;
}

/** High-res woven carbon Halo texture with refined, tight-tracked F1 broadcast sponsor decals (authentic EA F1 scale!) */
function getHaloDecalTexture() {
  if (_sharedHaloTex) return _sharedHaloTex;
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#11151c';
  ctx.fillRect(0, 0, 1024, 128);
  // Crisp 2x2 diagonal twill carbon weave sheen
  for (let y = 0; y < 128; y += 4) {
    for (let x = 0; x < 1024; x += 4) {
      const ph = ((x >> 2) + (y >> 2)) & 3;
      ctx.fillStyle = ph === 0 ? 'rgba(255,255,255,0.055)' : ph === 1 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.18)';
      ctx.fillRect(x, y, 4, 4);
    }
  }
  // Subtle refined sponsor wordmarks (authentic sleek metallic silver/white proportions, never loud chunky text!)
  const labels = [
    [168, 'BRASIL GP', 'rgba(226,234,244,0.84)', 14],
    [332, 'INTERLAGOS', 'rgba(226,234,244,0.82)', 13],
    [512, 'SÃO PAULO GP', 'rgba(241,245,249,0.88)', 13],
    [692, 'INTERLAGOS', 'rgba(226,234,244,0.82)', 13],
    [856, 'BRASIL GP', 'rgba(226,234,244,0.84)', 14],
  ];
  for (const yRow of [32, 96]) {
    for (const [x, txt, col, sz] of labels) {
      ctx.save();
      ctx.translate(x, yRow);
      ctx.fillStyle = col;
      ctx.font = `italic 800 ${sz}px -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, 0, 0);
      ctx.restore();
    }
  }
  // Hairline emerald brow crest trim at center u = 0.5
  ctx.fillStyle = 'rgba(0, 184, 92, 0.85)';
  ctx.fillRect(486, 0, 52, 4);
  ctx.fillRect(486, 124, 52, 4);

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  _sharedHaloTex = t;
  return t;
}

/** Modern metallic multi-tone Senna/Brasil GP helmet crown graphic texture (UV y=0..180 maps directly to the top crown seen in T-CAM!) */
function getHelmetCrownTexture(designKey = 'classic') {
  const d = HELMET_DESIGNS[designKey] || HELMET_DESIGNS.classic;
  if (_helmetTexCache.has(designKey)) return _helmetTexCache.get(designKey);
  // Bands are placed by real height on the helmet (metres, helmet-local y). No sponsor logos.
  // Y0 / RT / BASE_D must match buildFia2026Helmet() in fia2026Geometry.js. Front of the helmet = canvas x at 3/4 width,
  // back of the helmet = 1/4 width.
  const W = 2048, H = 1024;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  const Y0 = 0.035, RT = 0.110, BASE_D = -0.145;
  const nyOf = (y) => (y >= Y0 ? (y - Y0) / RT : (-0.8 * (y - Y0)) / BASE_D);
  // NOTE: with the default flipped canvas texture, larger canvas y = higher on the helmet.
  const Y = (y) => (1 - Math.acos(Math.max(-1, Math.min(1, nyOf(y)))) / Math.PI) * H;
  const band = (yTop, yBot, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, Y(yBot), W, Math.max(1, Y(yTop) - Y(yBot)));
  };
  const panel = (cxPx, halfWPx, yTop, yBot, radius, fill, stroke, lw) => {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(cxPx - halfWPx, Y(yBot), halfWPx * 2, Y(yTop) - Y(yBot), radius);
    else ctx.rect(cxPx - halfWPx, Y(yBot), halfWPx * 2, Y(yTop) - Y(yBot));
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lw;
      ctx.stroke();
    }
  };
  const cx = W * 0.75;

  ctx.fillStyle = d.base;
  ctx.fillRect(0, 0, W, H);

  if (d.pattern === 'bands') {
    // Above the visor: thin black + light pinstripes, then a broad band (its lower edge runs under the visor)
    band(0.1015, 0.0995, '#101418');
    band(0.0995, 0.0965, d.pin);
    band(0.0965, 0.0580, d.a);
    // Below the visor: a thin band, then pinstripes
    band(-0.0260, -0.0460, d.b); // its top few millimetres sit under the black visor seal
    band(-0.0460, -0.0492, d.pin);
    band(-0.0492, -0.0542, d.a);
    band(-0.0542, -0.0572, d.pin);
    // Badge with an outline across the front of the crown
    panel(cx, W * 0.074, 0.1385, 0.1200, 8, d.b, d.pin, 4);
  } else if (d.pattern === 'stripe') {
    // A broad stripe from the chin, up over the crown and down the back, with a fine line each side
    for (const x0 of [W * 0.75, W * 0.25]) {
      ctx.fillStyle = d.a;
      ctx.fillRect(x0 - W * 0.030, 0, W * 0.060, H);
      ctx.fillStyle = d.b;
      ctx.fillRect(x0 - W * 0.046, 0, W * 0.007, H);
      ctx.fillRect(x0 + W * 0.039, 0, W * 0.007, H);
    }
    band(-0.0460, -0.0510, d.pin);
  } else {
    // 'cap': the whole top of the helmet in a second colour, edged with two fine rings; one ring low down
    band(0.2000, 0.0900, d.a);
    band(0.0900, 0.0860, d.pin);
    band(0.0835, 0.0800, d.b);
    band(-0.0400, -0.0480, d.b);
    band(-0.0480, -0.0510, d.pin);
  }

  // Black chin panel (lettering only on the classic helmet) and mesh strips under it
  const halfW = W * 0.106;
  panel(cx, halfW, -0.0600, -0.0870, 4, '#0d1014');
  if (d.text) {
    ctx.save();
    ctx.translate(cx, (Y(-0.0600) + Y(-0.0870)) / 2);
    ctx.scale(1.35, -1); // canvas is flipped vertically; stretch sideways to offset the tighter vertical mapping
    ctx.fillStyle = '#f4f6f8';
    ctx.font = '900 ' + Math.round((Y(-0.0600) - Y(-0.0870)) * 0.78) + 'px Arial, Helvetica, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(d.text, 0, 2);
    ctx.restore();
  }
  ctx.fillStyle = '#2a2f36';
  for (const sx of [-0.58, 0.58]) {
    ctx.fillRect(cx + halfW * sx - halfW * 0.22, Y(-0.0915) - 3, halfW * 0.44, 5);
  }
  if (designKey === 'classic') {
    // Plain white tags low on each cheek
    for (const sx of [-1, 1]) {
      panel(cx + sx * W * 0.150, W * 0.013, -0.0740, -0.0960, 4, '#f4f6f8', '#c81e2a', 3);
    }
  }

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.wrapS = THREE.RepeatWrapping;
  _helmetTexCache.set(designKey, t);
  return t;
}

let _sharedSuitTex = null;
let _sharedFabricNorm = null;
let _sharedFineCarbonTex = null;

/** Authentic matte dark-charcoal 3-layer FIA Nomex race-suit fabric with soft cloth creases & stitched seams (zero toy stripes!) */
function getRaceSuitSleeveTexture() {
  if (_sharedSuitTex) return _sharedSuitTex;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#262c36';
  ctx.fillRect(0, 0, 512, 512);

  // Fine woven Nomex twill grain + broad organic cloth crease shading
  for (let y = 0; y < 512; y += 2) {
    const foldWave = Math.sin(y * 0.095) * 4.8 + Math.sin(y * 0.23 + 1.1) * 2.6;
    for (let x = 0; x < 512; x += 2) {
      const diagCrease = Math.sin((x * 0.04 + y * 0.085)) * 3.8;
      const twill = ((x + y) & 4) ? 2.4 : -1.9;
      const grain = (((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1) + 1) % 1;
      // (Smooth cloth: only the weave. Crease bands and quilt seams across it read as ribs round the arms and
      // chest, like a corrugated hose; the owner asked for a smooth suit, as on a real driver.)
      const v = Math.max(22, Math.min(62, Math.round(38 + twill * 0.5 + grain * 3)));
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
      ctx.fillRect(x, y, 2, 2);
    }
  }
  // Subtle quilted fireproof FIA horizontal baffle seams
  for (let y = 32; y < 0; y += 44) {
    const grad = ctx.createLinearGradient(0, y - 6, 0, y + 8);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.45, 'rgba(0,0,0,0.34)');
    grad.addColorStop(0.65, 'rgba(255,255,255,0.035)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, y - 6, 512, 14);
  }
  // Subtle muted dark-emerald under-arm panel + delicate twin grey stitch threads (NOT bright neon hose stripe!)
  // (the green panel and stitch lines are gone too: on the chest and legs they were stripes from nowhere)
  ctx.strokeStyle = 'rgba(195, 205, 218, 0.22)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 4]);
  for (const sx of []) {
    ctx.beginPath();
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, 512);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  _sharedSuitTex = t;
  return t;
}

/** Procedural cloth-wrinkle & fine knit normal map so sunlight softly wraps realistic fabric folds on arms & gloves! */
function getFabricNormalMap() {
  if (_sharedFabricNorm) return _sharedFabricNorm;
  const sz = 256;
  const h = new Float32Array(sz * sz);
  for (let y = 0; y < sz; y++) {
    for (let x = 0; x < sz; x++) {
      const u = (x / sz) * Math.PI * 2;
      const v = (y / sz) * Math.PI * 2;
      // (only the fine weave: the broad folds that used to be here drew rings round every sleeve)
      const fold = Math.sin(u * 48.0) * Math.cos(v * 48.0) * 0.14;
      h[y * sz + x] = fold;
    }
  }
  const c = document.createElement('canvas');
  c.width = sz;
  c.height = sz;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(sz, sz);
  const strength = 2.6;
  for (let y = 0; y < sz; y++) {
    const ym = (y - 1 + sz) % sz, yp = (y + 1) % sz;
    for (let x = 0; x < sz; x++) {
      const xm = (x - 1 + sz) % sz, xp = (x + 1) % sz;
      const dx = (h[y * sz + xp] - h[y * sz + xm]) * strength;
      const dy = (h[yp * sz + x] - h[ym * sz + x]) * strength;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const idx = (y * sz + x) * 4;
      img.data[idx] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      img.data[idx + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      img.data[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 2);
  _sharedFabricNorm = t;
  return t;
}

/** True high-res 256x256 satin 2x2 diagonal twill motorsport carbon texture (zero coarse polka-dots!) */
let _sharedFineCarbonNormal = null;
function getFineCarbonTexture() {
  if (_sharedFineCarbonTex) return _sharedFineCarbonTex;
  const sz = 256;
  const c = document.createElement('canvas');
  c.width = sz;
  c.height = sz;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#12161d';
  ctx.fillRect(0, 0, sz, sz);
  // Crisp diagonal 2x2 twill weave (4px tow pitch -> ~1.6mm real fiber scale across a 30cm F1 steering wheel!)
  const cell = 4;
  for (let y = 0; y < sz; y += cell) {
    const row = y / cell;
    for (let x = 0; x < sz; x += cell) {
      const col = x / cell;
      const phase = (col + row) & 3;
      if (phase === 0) ctx.fillStyle = '#1e242f';
      else if (phase === 1) ctx.fillStyle = '#191f29';
      else if (phase === 2) ctx.fillStyle = '#11151c';
      else ctx.fillStyle = '#0e1218';
      ctx.fillRect(x, y, cell, cell);
      // Subtle fiber strand sheen inside bright warp tows
      if (phase < 2) {
        ctx.fillStyle = 'rgba(255,255,255,0.032)';
        ctx.fillRect(x, y, cell, 1);
      }
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3.2, 1.9);
  t.anisotropy = 8;
  _sharedFineCarbonTex = t;
  return t;
}

function getFineCarbonNormalMap() {
  if (_sharedFineCarbonNormal) return _sharedFineCarbonNormal;
  const sz = 128;
  const c = document.createElement('canvas');
  c.width = sz;
  c.height = sz;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(sz, sz);
  for (let y = 0; y < sz; y++) {
    for (let x = 0; x < sz; x++) {
      const diag = ((x + y) * 0.5) * (Math.PI * 0.5);
      const cross = ((x - y) * 0.5) * (Math.PI * 0.5);
      const dx = Math.cos(diag) * 0.14 + Math.cos(cross) * 0.05;
      const dy = Math.sin(diag) * 0.14 - Math.sin(cross) * 0.05;
      const idx = (y * sz + x) * 4;
      img.data[idx] = Math.round((dx * 0.5 + 0.5) * 255);
      img.data[idx + 1] = Math.round((dy * 0.5 + 0.5) * 255);
      img.data[idx + 2] = 250;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3.2, 1.9);
  t.anisotropy = 8;
  _sharedFineCarbonNormal = t;
  return t;
}

/** Crisp white cockpit cheek / mirror stalk decal texture */
function getCoamingDecalTexture() {
  if (_sharedCoamingTex) return _sharedCoamingTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 64);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'italic 900 34px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('INTERLAGOS', 128, 34);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  _sharedCoamingTex = t;
  return t;
}

/** 512x512 Pirelli P Zero sidewall markings mapped onto the curved 3D sidewall shell (transparent background lets real rubber shading show through!). */
function getTireSidewallTexture(compoundHex) {
  if (_sidewallCache.has(compoundHex)) return _sidewallCache.get(compoundHex);
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 512, 512);

  // Subtle dark molded sidewall bead groove & shoulder rib so the sidewall reads as sculpted rubber
  ctx.strokeStyle = 'rgba(8, 9, 12, 0.55)';
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(256, 256, 174, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(256, 256, 178, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(8, 9, 12, 0.42)';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(256, 256, 240, 0, Math.PI * 2); ctx.stroke();

  // Crisp signature FIA 2026 compound color twin arc brackets along the inner-mid sidewall (r = 192)
  ctx.strokeStyle = compoundHex;
  ctx.lineWidth = 10.5;
  ctx.lineCap = 'butt';
  for (const [a0, a1] of [[0.30, 1.24], [1.88, 2.82], [3.44, 4.38], [5.02, 5.96]]) {
    ctx.beginPath();
    ctx.arc(256, 256, 192, a0, a1);
    ctx.stroke();
  }
  // Thin inner accent hairline parallel to the compound brackets
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 1.6;
  for (const [a0, a1] of [[0.30, 1.24], [1.88, 2.82], [3.44, 4.38], [5.02, 5.96]]) {
    ctx.beginPath();
    ctx.arc(256, 256, 183, a0, a1);
    ctx.stroke();
  }

  const drawArcText = (str, radius, startAng, step, color, size = 21, italic = true) => {
    ctx.save();
    ctx.fillStyle = color;
    ctx.font = `${italic ? 'italic ' : ''}900 ${size}px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < str.length; i++) {
      const a = startAng + i * step;
      ctx.save();
      ctx.translate(256 + Math.cos(a) * radius, 256 + Math.sin(a) * radius);
      ctx.rotate(a + Math.PI * 0.5);
      ctx.fillText(str[i], 0, 0);
      ctx.restore();
    }
    ctx.restore();
  };
  // Crisp outer sidewall markings sitting right on the peak rubber bulge (r = 216)
  const rain = compoundHex === COMPOUND_HEX.intermediate || compoundHex === COMPOUND_HEX.wet;
  const label = rain ? 'CINTURATO' : 'P ZERO';
  const step = rain ? 0.084 : 0.108;
  for (const angle of [0, Math.PI]) {
    drawArcText(label, 216, angle - (label.length - 1) * step / 2, step, rain ? compoundHex : '#f1f5f9', rain ? 19 : 22);
  }
  drawArcText('PIRELLI', 216, Math.PI * 0.5 - 0.30, 0.100, compoundHex, 21, true);
  drawArcText('PIRELLI', 216, Math.PI * 1.5 - 0.30, 0.100, compoundHex, 21, true);
  // Subtle moulded compound spec marks beside PIRELLI (like FIA 2026 C03/F1 markings)
  drawArcText('F1 18"', 216, 0.62, 0.052, 'rgba(226, 232, 240, 0.42)', 11, false);
  drawArcText('F1 18"', 216, Math.PI + 0.62, 0.052, 'rgba(226, 232, 240, 0.42)', 11, false);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  _sidewallCache.set(compoundHex, tex);
  return tex;
}

/** High-speed rotational shutter-blurred Pirelli sidewall ring (transparent background, crossfaded above ~45 km/h to eliminate strobing!) */
function getTireSidewallBlurTexture(compoundHex) {
  if (_sidewallBlurCache.has(compoundHex)) return _sidewallBlurCache.get(compoundHex);
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 512, 512);

  // Continuous silky motion-blurred compound stripe ring (exact high-speed onboard shutter look!)
  ctx.save();
  ctx.globalAlpha = 0.82;
  ctx.strokeStyle = compoundHex;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(256, 256, 192, 0, Math.PI * 2);
  ctx.stroke();

  // Soft outer ghosted lettering streak ring
  ctx.globalAlpha = 0.20;
  ctx.strokeStyle = '#f1f5f9';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(256, 256, 216, 0, Math.PI * 2);
  ctx.stroke();

  ctx.globalAlpha = 0.14;
  ctx.strokeStyle = compoundHex;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(256, 256, 216, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  _sidewallBlurCache.set(compoundHex, tex);
  return tex;
}

function getTireTreadTexture() {
  if (_sharedTreadTex) return _sharedTreadTex;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  // Deep authentic charcoal Pirelli slick rubber with subtle rim-bead AO & velvety contact-patch tonal shift
  ctx.fillStyle = '#11141a';
  ctx.fillRect(0, 0, 512, 512);
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0.00, 'rgba(3,4,6,0.72)');    // rim-bead crease AO
  g.addColorStop(0.14, 'rgba(12,14,18,0.34)'); // lower sidewall
  g.addColorStop(0.28, 'rgba(26,29,35,0.22)'); // shoulder round-over
  g.addColorStop(0.50, 'rgba(34,37,44,0.20)'); // scrubbed center contact patch
  g.addColorStop(0.72, 'rgba(26,29,35,0.22)');
  g.addColorStop(0.86, 'rgba(12,14,18,0.34)');
  g.addColorStop(1.00, 'rgba(3,4,6,0.72)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle circumferential mold seam + scrubbed tread streaks + fine shoulder rubber marbles
  let seed = 173;
  const noise = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const rubber = ctx.getImageData(0, 0, c.width, c.height);
  for (let y = 0; y < c.height; y++) {
    const v = (y + 0.5) / c.height;
    const edge = Math.abs(v - 0.5);
    const tread = 1 - THREE.MathUtils.smoothstep(edge, 0.16, 0.25);
    const shoulder = THREE.MathUtils.smoothstep(edge, 0.065, 0.165);
    const streak = (noise() - 0.5) * 4.5 + 1.6 * Math.sin(y * 0.42) + 0.9 * Math.sin(y * 1.15);
    // Faint factory mold centerline seam
    const seam = Math.exp(-Math.pow((v - 0.5) * 160, 2)) * -4.0;
    for (let x = 0; x < c.width; x++) {
      const grain = (noise() - 0.5) * (5.5 + shoulder * 5.5);
      // Short slanted rolls of torn rubber rather than uniform white noise.
      // The per-wheel shoulder tint brings out the flecks as rubber builds up.
      const pickup = noise() < shoulder * 0.018 ? 12 : 0;
      if (pickup && tread && x > 1 && y > 1) {
        const prev = ((y - 1) * c.width + x - 1) * 4;
        for (let k = 0; k < 3; k++) {
          rubber.data[prev + k] += 7;
          rubber.data[prev + k - 4] -= 4;
        }
      }
      const value = tread * (streak + grain + pickup + seam) + (1 - tread) * (noise() - 0.5) * 2.5;
      const i = (y * c.width + x) * 4;
      for (let k = 0; k < 3; k++) rubber.data[i + k] = Math.max(0, Math.min(255, rubber.data[i + k] + value));
    }
  }
  ctx.putImageData(rubber, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  _sharedTreadTex = t;
  return t;
}

/** Shared linear micro-grain bump map for Pirelli slick rubber (kills the smooth plastic cylinder look). */
function getTireTreadBumpTexture() {
  if (_sharedTreadBumpTex) return _sharedTreadBumpTex;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(512, 512);
  let seed = 919;
  const noise = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let y = 0; y < 512; y++) {
    const v = (y + 0.5) / 512;
    const edge = Math.abs(v - 0.5);
    const tread = 1 - THREE.MathUtils.smoothstep(edge, 0.16, 0.25);
    const rib = (1 - tread) * Math.sin(edge * 220) * 12;
    const band = tread * (Math.sin(y * 0.55) * 10 + (noise() - 0.5) * 14);
    for (let x = 0; x < 512; x++) {
      const fine = (noise() - 0.5) * (tread ? 36 : 16);
      const val = Math.max(0, Math.min(255, 128 + band + rib + fine));
      const i = (y * 512 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = val;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  _sharedTreadBumpTex = t;
  return t;
}

/** Shared linear roughness map: scrubbed contact patch has a realistic satin-rubber sheen (~0.56), shoulders & sidewalls stay matte (~0.84). */
function getTireTreadRoughnessTexture() {
  if (_sharedTreadRoughTex) return _sharedTreadRoughTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(256, 256);
  let seed = 431;
  const noise = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let y = 0; y < 256; y++) {
    const edge = Math.abs((y + 0.5) / 256 - 0.5);
    // Center contact patch ~0.56 (144), shoulder ~0.72 (184), sidewall ~0.85 (218)
    const treadBlend = THREE.MathUtils.smoothstep(edge, 0.05, 0.24);
    const baseRough = 144 + treadBlend * 74;
    const streak = (noise() - 0.5) * 12;
    for (let x = 0; x < 256; x++) {
      const val = Math.max(115, Math.min(242, baseRough + streak + (noise() - 0.5) * 14));
      const i = (y * 256 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = val;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  _sharedTreadRoughTex = t;
  return t;
}

// A quarter turn per tile. Lathe V = 0.5 at the crown, ±2/14 at the shoulders.
// Overlay the same cuts on each slick map so the colour, relief and sheen register.
function groovedTreadMap(base, wet, lip, bed) {
  const canvas = document.createElement('canvas');
  canvas.height = base.image.height;
  canvas.width = canvas.height / 2;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(base.image, 0, 0, canvas.width, canvas.height);
  ctx.scale(canvas.height / 512, canvas.height / 512);
  ctx.translate(0, 256);
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath();
  const slots = wet ? 10 : 8;
  const pitch = 256 / slots;
  for (const side of [-1, 1]) {
    // Full wets split the blocks with twin continuous drains on each half.
    if (wet) for (const y of [15, 44]) {
      ctx.moveTo(-5, side * y);
      ctx.lineTo(261, side * y);
    }
    // Continue beyond both tile edges to wrap the swept cuts without a seam.
    for (let i = -2; i <= slots; i++) {
      const x = i * pitch;
      if (wet) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x + 21, side * 44);
        ctx.lineTo(x + 25, side * 72);
        ctx.moveTo(x + 21 + pitch / 2, side * 44);
        ctx.lineTo(x + 25 + pitch / 2, side * 68);
      } else {
        // Intermediates leave a solid centre rib between staggered curved slots.
        const start = x + (side > 0 ? pitch / 2 : 0);
        ctx.moveTo(start, side * 7);
        ctx.quadraticCurveTo(start + 26, side * 29, start + 30, side * 72);
      }
    }
  }
  ctx.lineWidth = wet ? 7 : 5;
  ctx.strokeStyle = lip;
  ctx.stroke();
  ctx.lineWidth -= 2;
  ctx.strokeStyle = bed;
  ctx.stroke();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = base.colorSpace;
  tex.anisotropy = base.anisotropy;
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.x = 4;
  return tex;
}

const treadSets = new Map();
function treadFor(key) {
  const wet = key === 'wet';
  const pattern = wet || key === 'intermediate' ? key : 'slick';
  if (!treadSets.has(pattern)) {
    const map = getTireTreadTexture();
    const bumpMap = getTireTreadBumpTexture();
    const roughnessMap = getTireTreadRoughnessTexture();
    treadSets.set(pattern, pattern === 'slick' ? { map, bumpMap, roughnessMap, bumpScale: 0.0032 } : {
      map: groovedTreadMap(map, wet, '#292c32', '#050609'),
      bumpMap: groovedTreadMap(bumpMap, wet, '#606060', '#080808'),
      roughnessMap: groovedTreadMap(roughnessMap, wet, '#838383', '#ededed'),
      bumpScale: wet ? 0.010 : 0.006,
    });
  }
  return treadSets.get(pattern);
}

function fitTread(mat, key) {
  const tread = treadFor(key);
  if (mat.map === tread.map) return;
  Object.assign(mat, tread);
  mat.needsUpdate = true;
}

function getBrakeRotorTexture() {
  if (_sharedRotorTex) return _sharedRotorTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#3f4550';
  ctx.beginPath();
  ctx.arc(128, 128, 124, 0, Math.PI * 2);
  ctx.fill();
  for (let r = 64; r <= 112; r += 15) {
    ctx.strokeStyle = 'rgba(20,22,26,0.48)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(128, 128, r, 0, Math.PI * 2); ctx.stroke();
    for (let k = 0; k < 28; k++) {
      const a = (k / 28) * Math.PI * 2 + r * 0.04;
      ctx.fillStyle = '#14171d';
      ctx.beginPath();
      ctx.arc(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = '#1b2028';
  ctx.beginPath(); ctx.arc(128, 128, 48, 0, Math.PI * 2); ctx.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  _sharedRotorTex = t;
  return t;
}

function getRadiatorCoreTexture() {
  if (_sharedRadCoreTex) return _sharedRadCoreTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#07090d';
  ctx.fillRect(0, 0, 128, 64);
  ctx.fillStyle = 'rgba(135, 150, 170, 0.36)';
  for (let y = 4; y < 60; y += 4) ctx.fillRect(4, y, 120, 1.5);
  for (let x = 6; x < 122; x += 6) ctx.fillRect(x, 4, 1, 56);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  _sharedRadCoreTex = t;
  return t;
}

/**
 * Sculpted FIA 2026 aerodynamic carbon-composite wheel cover texture with beveled cooling slots,
 * subtle spun-composite radial ribs, recessed hub AO and machined outer rim highlight.
 */
function getWheelCoverTexture() {
  if (_sharedWheelCoverTex) return _sharedWheelCoverTex;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  // Radial satin charcoal-composite dish gradient with realistic hub-well & rim-crease AO
  const rg = ctx.createRadialGradient(256, 256, 36, 256, 256, 254);
  rg.addColorStop(0.00, '#07090c');
  rg.addColorStop(0.30, '#090b0f'); // deep recessed hub cup AO
  rg.addColorStop(0.42, '#14171d'); // hub lip rise
  rg.addColorStop(0.68, '#191d24'); // main satin composite dish
  rg.addColorStop(0.87, '#12151b'); // outer step crease
  rg.addColorStop(0.94, '#242933'); // machined outer rim flange catch-light
  rg.addColorStop(1.00, '#0a0c10');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle 5-spoke structural aero ribs radiating across the cover
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    ctx.save();
    ctx.translate(256, 256);
    ctx.rotate(a);
    const ribG = ctx.createLinearGradient(0, -14, 0, 14);
    ribG.addColorStop(0.0, 'rgba(0,0,0,0)');
    ribG.addColorStop(0.35, 'rgba(255,255,255,0.035)');
    ribG.addColorStop(0.65, 'rgba(0,0,0,0.22)');
    ribG.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = ribG;
    ctx.fillRect(108, -14, 118, 28);
    ctx.restore();
  }

  // Crisp concentric machined/molded step grooves
  for (const [r, col, w] of [
    [106, 'rgba(0,0,0,0.48)', 3],
    [110, 'rgba(255,255,255,0.06)', 1.5],
    [188, 'rgba(0,0,0,0.34)', 2.5],
    [224, 'rgba(0,0,0,0.45)', 3],
    [235, 'rgba(255,255,255,0.09)', 1.8],
  ]) {
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.beginPath(); ctx.arc(256, 256, r, 0, Math.PI * 2); ctx.stroke();
  }

  // 10 recessed aero brake-extraction pill slots with realistic inner bevel shadow (replaces flat dots)
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2 + Math.PI / 10;
    ctx.save();
    ctx.translate(256 + Math.cos(a) * 150, 256 + Math.sin(a) * 150);
    ctx.rotate(a + Math.PI * 0.5);
    // Outer chamfer highlight
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.beginPath(); ctx.roundRect(-11, -5.5, 22, 11, 5.5); ctx.fill();
    // Recessed dark brake-duct cavity
    const slotG = ctx.createLinearGradient(0, -4.5, 0, 4.5);
    slotG.addColorStop(0, '#030406');
    slotG.addColorStop(1, '#101319');
    ctx.fillStyle = slotG;
    ctx.beginPath(); ctx.roundRect(-9.5, -4.2, 19, 8.4, 4.2); ctx.fill();
    ctx.restore();
  }

  // 5 tiny recessed titanium retention fasteners around the hub collar
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    const fx = 256 + Math.cos(a) * 118;
    const fy = 256 + Math.sin(a) * 118;
    ctx.fillStyle = '#050609';
    ctx.beginPath(); ctx.arc(fx, fy, 4.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(195,205,220,0.42)';
    ctx.beginPath(); ctx.arc(fx, fy, 2.0, 0, Math.PI * 2); ctx.fill();
  }

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  _sharedWheelCoverTex = t;
  return t;
}

/** Matching linear bump map for the FIA 2026 wheel cover (gives real light-catching depth to ribs, grooves & cooling slots). */
function getWheelCoverBumpTexture() {
  if (_sharedWheelCoverBumpTex) return _sharedWheelCoverBumpTex;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 512, 512);
  // Subtle concentric grooves
  for (const [r, col, w] of [[108, '#404040', 4], [188, '#555555', 3], [224, '#383838', 4], [236, '#b0b0b0', 3]]) {
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.beginPath(); ctx.arc(256, 256, r, 0, Math.PI * 2); ctx.stroke();
  }
  // Recessed cooling slots
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2 + Math.PI / 10;
    ctx.save();
    ctx.translate(256 + Math.cos(a) * 150, 256 + Math.sin(a) * 150);
    ctx.rotate(a + Math.PI * 0.5);
    ctx.fillStyle = '#181818';
    ctx.beginPath(); ctx.roundRect(-10, -4.5, 20, 9, 4.5); ctx.fill();
    ctx.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  _sharedWheelCoverBumpTex = t;
  return t;
}

/**
 * Ported directly from the Nano Banana 4-view blueprint + dedicated FIA 2026 contour-stripe livery!
 * Uses flipY = false so v = 0 (NOSE, z = +2.905) maps directly to canvas y = 0,
 * and u = 0.25 (TOP SPINE, x = 256) reads upright & left-to-right from above/front!
 */
/**
 * White roundel in the style of the reference renders: a ring with gear teeth round its right-hand half, globe
 * lines on its left, and the three letters across the middle. Drawn centred on the current origin.
 */
function drawGlobeRoundel(ctx, r, color = '#ffffff') {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = r * 0.085;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
  // gear teeth round the right-hand half
  for (let k = -4; k <= 4; k++) {
    ctx.save();
    ctx.rotate((k * 17 * Math.PI) / 180);
    ctx.fillRect(r * 1.0, -r * 0.075, r * 0.17, r * 0.15);
    ctx.restore();
  }
  // globe lines on the left-hand half
  ctx.save();
  ctx.beginPath(); ctx.rect(-r, -r, r * 0.62, r * 2); ctx.clip();
  ctx.lineWidth = r * 0.045;
  for (const rx of [0.40, 0.72]) { ctx.beginPath(); ctx.ellipse(0, 0, r * rx, r * 0.96, 0, 0, Math.PI * 2); ctx.stroke(); }
  for (const yy of [-0.55, 0.55]) { ctx.beginPath(); ctx.moveTo(-r, r * yy); ctx.lineTo(0, r * yy); ctx.stroke(); }
  ctx.restore();
  ctx.font = `900 ${Math.round(r * 0.82)}px -apple-system, BlinkMacSystemFont, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('FIA', r * 0.10, r * 0.04);
  ctx.restore();
}

/**
 * Where a point SEEN FROM THE SIDE of the car lies on the body texture.
 * Returns a function (z, h) -> { u, v } for the left-hand side (z along the car, h above the ground, both in the
 * body's own coordinates), or null where the side view shows no bodywork. u runs round the body (0.25 = top centre,
 * 0 = the side, negative below it; the right-hand side is the mirror image, 0.5 - u) and v along it (0 = nose tip).
 * Where several body surfaces cover the point, the outermost is taken: the one the eye sees from the side.
 *
 * It lets artwork be laid out the way it should LOOK and still land in the right place on the texture, whatever the
 * body does underneath (see the FIA 2026 livery). The texture is far from even: round the engine cover it is three
 * times as dense low down as high up, and whole strips of it (the top of the sidepod, the shoulder under the fin)
 * cannot be seen from the side at all. The studio page offers the same lookup as
 * window.__CAR_STUDIO__.sideToTexture(z, h), for laying out new artwork.
 */
let _bodySideMap = null;
export function getBodySideMap() {
  if (_bodySideMap) return _bodySideMap;
  const geo = getSharedGeos().fuselage;
  const P = geo.attributes.position.array, U = geo.attributes.uv.array, I = geo.index ? geo.index.array : null;
  const nTri = I ? I.length / 3 : P.length / 9;
  let zMin = Infinity, zMax = -Infinity;
  for (let i = 2; i < P.length; i += 3) { if (P[i] < zMin) zMin = P[i]; if (P[i] > zMax) zMax = P[i]; }
  // triangles of the left-hand side, sorted into 2 cm slices along the car so a lookup only tries the few near it
  const SLICE = 0.02;
  const slices = Array.from({ length: Math.floor((zMax - zMin) / SLICE) + 1 }, () => []);
  for (let t = 0; t < nTri; t++) {
    const a = I ? I[3 * t] : 3 * t, b = I ? I[3 * t + 1] : 3 * t + 1, c = I ? I[3 * t + 2] : 3 * t + 2;
    if (P[3 * a] < 0.004 || P[3 * b] < 0.004 || P[3 * c] < 0.004) continue;
    const z0 = Math.min(P[3 * a + 2], P[3 * b + 2], P[3 * c + 2]), z1 = Math.max(P[3 * a + 2], P[3 * b + 2], P[3 * c + 2]);
    for (let k = Math.floor((z0 - zMin) / SLICE); k <= Math.floor((z1 - zMin) / SLICE); k++) slices[k].push(a, b, c);
  }
  const uOf = (i) => (U[2 * i] > 0.5 ? U[2 * i] - 1 : U[2 * i]); // the left side runs from -0.25 (underneath) to 0.25 (top)
  _bodySideMap = (z, h) => {
    const list = slices[Math.floor((z - zMin) / SLICE)];
    if (!list) return null;
    let outermost = -Infinity, found = null;
    for (let k = 0; k < list.length; k += 3) {
      const a = list[k], b = list[k + 1], c = list[k + 2];
      const az = P[3 * a + 2], bz = P[3 * b + 2], cz = P[3 * c + 2];
      if ((az > z && bz > z && cz > z) || (az < z && bz < z && cz < z)) continue;
      const ay = P[3 * a + 1], by = P[3 * b + 1], cy = P[3 * c + 1];
      const den = (bz - az) * (cy - ay) - (cz - az) * (by - ay);
      if (Math.abs(den) < 1e-12) continue;
      const wb = ((z - az) * (cy - ay) - (cz - az) * (h - ay)) / den;
      const wc = ((bz - az) * (h - ay) - (z - az) * (by - ay)) / den;
      const wa = 1 - wb - wc;
      if (wa < -1e-6 || wb < -1e-6 || wc < -1e-6) continue;
      const x = wa * P[3 * a] + wb * P[3 * b] + wc * P[3 * c];
      if (x > outermost) {
        outermost = x;
        found = { u: wa * uOf(a) + wb * uOf(b) + wc * uOf(c), v: wa * U[2 * a + 1] + wb * U[2 * b + 1] + wc * U[2 * c + 1] };
      }
    }
    return found;
  };
  return _bodySideMap;
}

function getLiveryBodyTexture(liveryKey, liv) {
  const design = liveryDesignOf(liveryKey, liv);
  const cacheKey = `${liveryKey}|${design}`;
  if (_liveryTexCache.has(cacheKey)) return _liveryTexCache.get(cacheKey);
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 2048;
  const ctx = c.getContext('2d');

  // Rich pure metallic primary paint along entire nosecone, cockpit tub & engine cover!
  const baseGrad = ctx.createLinearGradient(0, 0, 0, 2048);
  baseGrad.addColorStop(0.0, liv.hexPrimary);
  baseGrad.addColorStop(0.80, liv.hexPrimary);
  baseGrad.addColorStop(1.0, liv.hexPrimaryDark || '#0d1118');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, 1024, 2048);

  // Dark exposed raw-carbon under-tub belly (u near 0.75 -> x = 620..910)
  ctx.fillStyle = '#10141b';
  ctx.fillRect(620, 0, 296, 2048);

  if (liveryKey === 'fia2026') {
    // FIA 2026 stripes and logos, laid out for the rebuilt body (fia2026BodyV2.js).
    // Across the canvas (x = u * 1024): 0 = left sidepod edge, 26 = ridge, 102 = waist, 168..256 = engine cover / deck,
    // 256 = top centre; negative u (wrapping to the right-hand end of the canvas) = left flank below the edge.
    // The right side mirrors about x = 256. Down the canvas (y): nose tip 0, sidepod front ~920, tail 2048.
    const drawStripe = (pts, width, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const side of [1, -1]) {
        for (const wrap of [-1024, 0, 1024]) { // the canvas repeats sideways: draw the wrapped copies too
          ctx.beginPath();
          pts.forEach(([u, y], idx) => {
            const x = (side > 0 ? u : 0.5 - u) * 1024 + wrap;
            if (idx === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          });
          ctx.stroke();
        }
      }
    };
    // Each stripe: along the nose side, up to the cockpit side, across the sidepod's swept front edge, then back along
    // the pod (yellow on the ridge, orange on the upper flank, red lower down), fanning out towards the rear.
    const NOSE_STRIPES = [
      { color: '#facc15', px: 12, pts: [[0.082, 55], [0.088, 520], [0.100, 800], [0.118, 880], [0.128, 916]] },
      { color: '#f97316', px: 11, pts: [[0.058, 80], [0.062, 560], [0.080, 800], [0.100, 880], [0.112, 916]] },
      { color: '#dc2626', px: 9, pts: [[0.038, 120], [0.042, 580], [0.060, 800], [0.082, 880], [0.096, 916]] },
    ];
    for (const st of NOSE_STRIPES) drawStripe(st.pts, st.px, st.color);

    // The three stripes run on round the underside of the nose tip and meet their twins from the other side,
    // so the tip is outlined in the stripe colours (as in the reference) instead of wearing a solid coloured cap.
    drawStripe([[0.082, 60], [0.070, 34], [0.020, 20], [-0.100, 13], [-0.250, 11]], 12, '#facc15');
    drawStripe([[0.058, 86], [0.046, 58], [0.000, 44], [-0.110, 36], [-0.250, 34]], 11, '#f97316');
    drawStripe([[0.038, 126], [0.026, 84], [-0.020, 68], [-0.120, 59], [-0.250, 57]], 9, '#dc2626');

    // White FIA roundel on the nose tip and "26" further back (rotated to read upright from the front)
    ctx.save();
    ctx.translate(256, 118);
    ctx.rotate(Math.PI);
    drawGlobeRoundel(ctx, 40);
    ctx.restore();
    // small series wordmark between the roundel and the figures
    ctx.save();
    ctx.translate(256, 236);
    ctx.rotate(Math.PI);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = 'italic 900 30px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText('F1', 0, -12);
    ctx.font = '700 13px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText('NEON CHAMPIONSHIP', 0, 12);
    ctx.restore();

    ctx.save();
    ctx.translate(256, 382);
    ctx.rotate(Math.PI);
    // "20" over "26", each figure in its own colour as on the reference car
    ctx.font = 'italic 900 62px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const figs = [['2', -19, -30, '#ffffff'], ['0', 19, -30, '#facc15'], ['2', -19, 28, '#f97316'], ['6', 19, 28, '#22c55e']];
    for (const [ch, dx, dy, col] of figs) { ctx.fillStyle = col; ctx.fillText(ch, dx, dy); }
    ctx.restore();

    // ---- Behind the cockpit the artwork is painted as a flat picture of the car's flank - what you should see
    // looking at the car from the side - and that picture is then projected onto the body from the side, texel by
    // texel. So a circle is a circle and a level line is level whatever the body does underneath; laying artwork out
    // straight on the texture cannot do that, because the texture is far from even (round the engine cover it is
    // three times as dense low down as high up) and whole strips of it cannot be seen from the side at all.
    // Lengths are in metres, in the body's own coordinates: z along the car, h above the ground.
    const sideMap = getBodySideMap();
    const JOIN = 0.734; // where the nose stripes end (their last point, 916 px down the canvas)
    const SHEET = 512, Z_FRONT = 0.80, Z_REAR = -1.72, H_TOP = 0.80, H_BOTTOM = 0.10; // the picture: px per metre, extent
    const sheetW = Math.round((Z_FRONT - Z_REAR) * SHEET), sheetH = Math.round((H_TOP - H_BOTTOM) * SHEET);

    // The pod stripes pick up the nose stripes where those end and run back along the sidepod's shoulder, dropping
    // and fanning out towards the rear wheel: yellow on top, orange under it, red lowest.
    const heightOfU = (z, u) => { // the height at which the side view shows texture position u
      let above = null;
      for (let h = 0.80; h > 0.30; h -= 0.002) {
        const q = sideMap(z, h);
        if (!q) continue;
        if (q.u <= u) return above ? h + 0.002 * ((u - q.u) / Math.max(1e-6, above.u - q.u)) : h;
        above = q;
      }
      return 0.64;
    };
    const POD_STRIPES = [
      { color: '#facc15', wide: 0.030, thin: 0.008, path: [[0.55, 0.648], [0.30, 0.632], [0.00, 0.590], [-0.30, 0.515], [-0.60, 0.415], [-0.90, 0.335], [-1.20, 0.285], [-1.45, 0.260], [-1.62, 0.250]] },
      { color: '#f97316', wide: 0.027, thin: 0.007, path: [[0.55, 0.622], [0.30, 0.596], [0.00, 0.546], [-0.30, 0.466], [-0.60, 0.364], [-0.90, 0.284], [-1.20, 0.236], [-1.45, 0.210], [-1.62, 0.200]] },
      { color: '#dc2626', wide: 0.024, thin: 0.006, path: [[0.55, 0.596], [0.30, 0.560], [0.00, 0.502], [-0.30, 0.417], [-0.60, 0.313], [-0.90, 0.233], [-1.20, 0.187], [-1.45, 0.162], [-1.62, 0.152]] },
    ].map((st, k) => {
      const nose = NOSE_STRIPES[k].pts;
      return { ...st, centre: easyCurve([[JOIN, heightOfU(JOIN, nose[nose.length - 1][0])], ...st.path]) };
    });

    /** The flat picture of one flank: side 1 = seen from the left (nose to the left), -1 = from the right. */
    const paintFlank = (side) => {
      const sheet = document.createElement('canvas');
      sheet.width = sheetW;
      sheet.height = sheetH;
      const sc = sheet.getContext('2d');
      const sx = (z) => (side > 0 ? Z_FRONT - z : z - Z_REAR) * SHEET, sy = (h) => (H_TOP - h) * SHEET;
      for (const st of POD_STRIPES) {
        const END = st.path[st.path.length - 1][0];
        const top = [], bottom = [];
        for (let z = JOIN; z >= END - 1e-6; z -= 0.01) {
          const grow = Math.max(0, Math.min(1, (JOIN - z) / 0.30));
          const half = 0.5 * (st.thin + (st.wide - st.thin) * grow * grow * (3 - 2 * grow));
          top.push([sx(z), sy(st.centre(z) + half)]);
          bottom.push([sx(z), sy(st.centre(z) - half)]);
        }
        sc.fillStyle = st.color;
        sc.beginPath();
        [...top, ...bottom.reverse()].forEach(([x, y], n) => (n === 0 ? sc.moveTo(x, y) : sc.lineTo(x, y)));
        sc.closePath();
        sc.fill();
      }
      const at = (z, h, draw) => { sc.save(); sc.translate(sx(z), sy(h)); draw(); sc.restore(); };
      const FONT = '-apple-system, BlinkMacSystemFont, sans-serif';
      // large white roundel on the flank of the engine cover (about 27 cm across), the series wordmark under it
      at(-1.08, 0.612, () => drawGlobeRoundel(sc, 0.130 * SHEET));
      at(-1.08, 0.432, () => {
        sc.fillStyle = '#ffffff';
        sc.textBaseline = 'middle';
        sc.textAlign = 'left';
        const big = `italic 900 ${Math.round(0.070 * SHEET)}px ${FONT}`, small = `700 ${Math.round(0.036 * SHEET)}px ${FONT}`;
        sc.font = big;
        const f1 = sc.measureText('F1').width;
        sc.font = small;
        const rest = sc.measureText('NEON CHAMPIONSHIP').width, gap = 0.016 * SHEET, x0 = -(f1 + gap + rest) / 2;
        sc.fillText('NEON CHAMPIONSHIP', x0 + f1 + gap, 0.006 * SHEET);
        sc.font = big;
        sc.fillText('F1', x0, 0);
      });
      // "2026" low on the front of the sidepod flank, under the stripes
      at(0.13, 0.345, () => {
        sc.fillStyle = '#ffffff';
        sc.font = `italic 900 ${Math.round(0.150 * SHEET)}px ${FONT}`;
        sc.textAlign = 'center';
        sc.textBaseline = 'middle';
        sc.fillText('2026', 0, 0.006 * SHEET);
      });
      return sc.getImageData(0, 0, sheetW, sheetH).data;
    };

    // What lies under each texel of the left half of the body texture: its height and its place along the car.
    // Only skin that faces outwards counts - the inside of the cockpit and of the intakes stays as it is.
    const ROW0 = 880, ROWS = 1090, COLS = 512; // canvas rows 880..1969, columns -256..255 (0.25 = top centre)
    const texelH = new Float32Array(COLS * ROWS).fill(NaN), texelZ = new Float32Array(COLS * ROWS);
    {
      const body = getSharedGeos().fuselage;
      const P = body.attributes.position.array, UV = body.attributes.uv.array, IDX = body.index ? body.index.array : null;
      const nTri = IDX ? IDX.length / 3 : P.length / 9;
      const colOf = (i) => (UV[2 * i] > 0.5 ? UV[2 * i] - 1 : UV[2 * i]) * 1024 + 256, rowOf = (i) => UV[2 * i + 1] * 2048 - ROW0;
      for (let t = 0; t < nTri; t++) {
        const a = IDX ? IDX[3 * t] : 3 * t, b = IDX ? IDX[3 * t + 1] : 3 * t + 1, c = IDX ? IDX[3 * t + 2] : 3 * t + 2;
        const ax = P[3 * a], ay = P[3 * a + 1], az = P[3 * a + 2];
        if (ax < 0.004 || P[3 * b] < 0.004 || P[3 * c] < 0.004) continue; // left-hand side only
        const e1y = P[3 * b + 1] - ay, e1z = P[3 * b + 2] - az, e2y = P[3 * c + 1] - ay, e2z = P[3 * c + 2] - az;
        const e1x = P[3 * b] - ax, e2x = P[3 * c] - ax;
        const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
        if (nx <= 0.02 * Math.hypot(nx, ny, nz)) continue; // faces inwards, or straight up or down
        const ca = colOf(a), cb = colOf(b), cc = colOf(c), ra = rowOf(a), rb = rowOf(b), rc = rowOf(c);
        const den = (cb - ca) * (rc - ra) - (cc - ca) * (rb - ra);
        if (Math.abs(den) < 1e-9) continue;
        const c0 = Math.max(0, Math.floor(Math.min(ca, cb, cc))), c1 = Math.min(COLS - 1, Math.ceil(Math.max(ca, cb, cc)));
        const r0 = Math.max(0, Math.floor(Math.min(ra, rb, rc))), r1 = Math.min(ROWS - 1, Math.ceil(Math.max(ra, rb, rc)));
        for (let r = r0; r <= r1; r++) for (let col = c0; col <= c1; col++) {
          const wb = ((col + 0.5 - ca) * (rc - ra) - (cc - ca) * (r + 0.5 - ra)) / den;
          const wc = ((cb - ca) * (r + 0.5 - ra) - (col + 0.5 - ca) * (rb - ra)) / den;
          const wa = 1 - wb - wc;
          if (wa < -0.02 || wb < -0.02 || wc < -0.02) continue;
          texelH[r * COLS + col] = wa * ay + wb * P[3 * b + 1] + wc * P[3 * c + 1];
          texelZ[r * COLS + col] = wa * az + wb * P[3 * b + 2] + wc * P[3 * c + 2];
        }
      }
    }

    // Project: each texel takes the colour the flat picture has at that texel's place on the flank. A texel that
    // covers several rows of the picture (high on the engine cover) takes their average.
    const strip = ctx.getImageData(0, ROW0, 1024, ROWS), out = strip.data;
    for (const side of [1, -1]) {
      const art = paintFlank(side);
      for (let r = 0; r < ROWS; r++) for (let col = 0; col < COLS; col++) {
        const k = r * COLS + col, h = texelH[k];
        if (h !== h) continue; // nothing of the outer skin here
        const x = (side > 0 ? Z_FRONT - texelZ[k] : texelZ[k] - Z_REAR) * SHEET - 0.5;
        if (x < 0 || x >= sheetW - 1) continue;
        const hl = col > 0 ? texelH[k - 1] : NaN, hr = col < COLS - 1 ? texelH[k + 1] : NaN;
        let span = hl === hl && hr === hr ? (hr - hl) / 2 : 0; // how much height this texel covers
        if (Math.abs(span) > 0.03) span = 0;
        const x0 = Math.floor(x), fx = x - x0;
        let R = 0, G = 0, B = 0, A = 0;
        for (let n = 0; n < 4; n++) {
          const y = (H_TOP - (h + span * (n / 4 - 0.375))) * SHEET - 0.5;
          if (y < 0 || y >= sheetH - 1) continue;
          const y0 = Math.floor(y), fy = y - y0;
          for (let m = 0; m < 4; m++) {
            const o = ((y0 + (m >> 1)) * sheetW + x0 + (m & 1)) * 4;
            const w = ((m & 1 ? fx : 1 - fx) * (m >> 1 ? fy : 1 - fy) * art[o + 3]) / 1020; // 255 x 4 samples
            R += art[o] * w; G += art[o + 1] * w; B += art[o + 2] * w; A += w;
          }
        }
        if (A < 0.004) continue;
        // left side: canvas columns -256..255 (the negative ones wrap round to the far end); right side: its mirror
        const px = side > 0 ? (col - 256 + 1024) % 1024 : 767 - col;
        const o = (r * 1024 + px) * 4;
        out[o] = R + out[o] * (1 - A); out[o + 1] = G + out[o + 1] * (1 - A); out[o + 2] = B + out[o + 2] * (1 - A);
      }
    }
    ctx.putImageData(strip, 0, ROW0);
  } else {
    // ---- Team layouts drawn for the rebuilt body ------------------------------------------------------------
    // Positions are given as [u, y]: u = how far round the body (0.25 top centre, 0 the side / sidepod edge,
    // about -0.10 where the dark belly starts), y = along the car (0 nose tip, ~920 sidepod front, 2048 tail).
    // Everything is drawn on both sides, and on the wrapped copies of the canvas.
    const each = (fn) => { for (const side of [1, -1]) for (const wrap of [-1024, 0, 1024]) fn(side, wrap); };
    const trace = (pts, side, wrap) => {
      ctx.beginPath();
      pts.forEach(([u, y], idx) => {
        const x = (side > 0 ? u : 0.5 - u) * 1024 + wrap;
        if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
    };
    const stripe = (pts, width, color) => each((side, wrap) => {
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'butt'; ctx.lineJoin = 'round';
      trace(pts, side, wrap); ctx.stroke();
    });
    const fill = (pts, color) => each((side, wrap) => {
      ctx.fillStyle = color; trace(pts, side, wrap); ctx.closePath(); ctx.fill();
    });
    const lum = (hex) => {
      const n = parseInt(hex.slice(1), 16);
      return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
    };
    const inkOn = (hex) => (lum(hex) > 0.6 ? '#12151b' : '#ffffff');
    const CARBON = '#0d1015';
    // One flowing line from the nose, up past the cockpit, over the sidepod's front edge and back along the pod.
    const lineHi = [[0.082, 55], [0.088, 520], [0.100, 800], [0.118, 880], [0.132, 920], [0.122, 958], [0.085, 974],
      [0.052, 986], [0.035, 1012], [0.028, 1065], [0.028, 1420], [0.028, 1640], [0.036, 1700], [0.060, 1748]];
    const lineLo = [[0.050, 70], [0.054, 560], [0.072, 800], [0.092, 880], [0.108, 920], [0.088, 950], [0.046, 962],
      [0.012, 988], [0.000, 1045], [-0.008, 1180], [-0.024, 1420], [-0.032, 1640], [-0.026, 1712]];
    let coverInk = inkOn(liv.hexPrimary);

    if (design === 'sweep') {
      // A: one bold band in the team's second colour sweeping the whole length, with a fine pinstripe above it.
      stripe(lineLo, 34, liv.hexAccent);
      stripe(lineHi, 8, liv.hexSecondary);
    } else if (design === 'split') {
      // B: two-tone. Everything below a line running nose-to-tail is the second colour, edged with a pinstripe.
      const edge = [[0.020, 40], [0.030, 560], [0.046, 800], [0.070, 880], [0.090, 916], [0.100, 926], [0.060, 942],
        [0.020, 956], [-0.002, 978], [-0.010, 1045], [-0.016, 1180], [-0.028, 1420], [-0.028, 2048]];
      fill([...edge, [-0.125, 2048], [-0.125, 40]], liv.hexAccent);
      stripe(edge, 9, liv.hexSecondary);
    } else if (design === 'fade') {
      // C: painted front, bare-carbon tail, divided by a forward-leaning slash in the team colours.
      const slash = [[0.262, 1300], [0.170, 1360], [0.100, 1430], [0.030, 1540], [-0.030, 1640], [-0.125, 1730]];
      fill([...slash, [-0.125, 2048], [0.262, 2048]], CARBON);
      stripe(slash.map(([u, y]) => [u, y - 6]), 16, liv.hexSecondary);
      stripe(slash.map(([u, y]) => [u, y - 30]), 7, liv.hexAccent);
      stripe(lineHi.filter(([, y]) => y < 930), 8, liv.hexSecondary);
      coverInk = '#ffffff';
    } else if (design === 'w17') {
      // E: gloss black with fine teal lines; over the engine cover a field of small stars grows until it closes up
      // into solid silver at the tail. (Texture pixels are about four times longer across the body than along it,
      // so the stars are drawn tall and narrow here to come out even on the car.)
      const X0 = 0.128 * 1024, X1 = (0.5 - 0.128) * 1024, Y0 = 1190, Y1 = 1960;
      const wash = ctx.createLinearGradient(0, Y0, 0, Y1);
      wash.addColorStop(0, 'rgba(197,202,209,0)');
      wash.addColorStop(0.55, 'rgba(197,202,209,0.22)');
      wash.addColorStop(1, 'rgba(197,202,209,0.95)');
      ctx.fillStyle = wash;
      ctx.fillRect(X0, Y0, X1 - X0, 2048 - Y0);
      // The fin is a tall, flat panel that gets only a narrow strip of the picture: stars there smeared into upright
      // bars. It gets a plain wash of silver instead, growing towards the tail like the stars do.
      const FIN0 = 0.196 * 1024, FIN1 = (0.5 - 0.196) * 1024;
      const finWash = ctx.createLinearGradient(0, Y0 + 120, 0, Y1);
      finWash.addColorStop(0, 'rgba(197,202,209,0)');
      finWash.addColorStop(1, 'rgba(197,202,209,0.9)');
      ctx.fillStyle = finWash;
      ctx.fillRect(FIN0, Y0 + 120, FIN1 - FIN0, 2048 - Y0 - 120);
      ctx.fillStyle = liv.hexAccent;
      const DX = 7, DY = 26;
      for (let row = 0, y = Y0; y < 2048 + DY; y += DY * 0.5, row++) {
        const t = Math.min(1, Math.max(0, (y - Y0) / (Y1 - Y0)));
        const ry = 2 + 15 * t * t, rx = ry * 0.27;
        for (let x = X0 + (row % 2 ? DX * 0.5 : 0); x <= X1; x += DX) {
          if (x > FIN0 && x < FIN1) continue;
          ctx.beginPath(); // a four-pointed star
          ctx.moveTo(x, y - ry); ctx.lineTo(x + rx * 0.3, y - ry * 0.3); ctx.lineTo(x + rx, y); ctx.lineTo(x + rx * 0.3, y + ry * 0.3);
          ctx.lineTo(x, y + ry); ctx.lineTo(x - rx * 0.3, y + ry * 0.3); ctx.lineTo(x - rx, y); ctx.lineTo(x - rx * 0.3, y - ry * 0.3);
          ctx.closePath(); ctx.fill();
        }
      }
      // Teal lines: one from the nose past the cockpit, over the sidepod's shoulder and back along the foot of the
      // engine cover; a finer one lower down that ends on the sidepod; and one along the top of the fin.
      stripe([[0.085, 60], [0.090, 560], [0.100, 820], [0.112, 960], [0.100, 992], [0.080, 1012], [0.074, 1250],
        [0.090, 1420], [0.128, 1500], [0.128, 2048]], 6, liv.hexSecondary);
      stripe([[0.050, 70], [0.054, 560], [0.066, 820], [0.060, 960], [0.040, 1002], [0.034, 1250], [0.030, 1400],
        [0.020, 1500]], 3, liv.hexSecondary);
      stripe([[0.238, 1300], [0.238, 1730]], 4, liv.hexSecondary);
      // Lettering along the outer face of each sidepod
      if (liv.sponsorText) {
        for (const [cx, rot] of [[0.057 * 1024, Math.PI * 0.5], [(0.5 - 0.057) * 1024, -Math.PI * 0.5]]) {
          ctx.save();
          ctx.translate(cx, 1150);
          ctx.rotate(rot);
          ctx.scale(1.5, 1);
          ctx.fillStyle = '#ffffff';
          ctx.font = 'italic 800 26px -apple-system, BlinkMacSystemFont, sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(liv.sponsorText, 0, 0);
          ctx.restore();
        }
      }
    } else if (design === 'mcl') {
      // F: papaya, black underbody, and a silver wedge that starts behind the cockpit and widens over the engine cover,
      // leaving a papaya band sweeping back along the sidepod to the tail.
      const INK = liv.hexSecondary;
      fill([[0.010, 300], [0.020, 560], [0.040, 800], [0.060, 900], [0.050, 960], [0.010, 990], [-0.010, 1060],
        [-0.020, 1300], [-0.028, 2048], [-0.125, 2048], [-0.125, 300]], INK);
      const wedge = [[0.232, 1290], [0.165, 1390], [0.110, 1540], [0.078, 1780], [0.066, 2048]];
      fill([[0.262, 1250], ...wedge, [0.262, 2048]], '#e6e8ec'); // silver, for the Gemini mark on the engine cover
      stripe(wedge, 4, liv.hexAccent);
    } else if (design === 'audi') {
      // G: titanium silver; cut off square behind the sidepod's shoulder, then a red block under a falling line, with
      // black over the engine cover, along the foot and at the tail.
      const INK = liv.hexAccent;
      const CUT = 1458;
      fill([[0.262, 1330], [0.200, 1345], [0.170, CUT], [-0.030, CUT], [-0.125, CUT], [-0.125, 2048], [0.262, 2048]], INK);
      fill([[0.168, CUT], [0.166, 1540], [0.158, 1620], [0.128, 1700], [0.090, 1765], [0.052, 1810], [0.020, 1770], [0.008, 1620], [-0.004, CUT]], liv.hexSecondary);
      fill([[-0.030, 300], [-0.030, 1000], [-0.012, 1200], [-0.004, CUT], [-0.125, CUT], [-0.125, 300]], INK);
    } else if (design === 'sf') {
      // H: red; dark underbody edged with a fine white line; a white panel round the cockpit and over the top of the
      // engine cover, ending in a point on the fin.
      const edge = [[0.020, 40], [0.030, 560], [0.046, 800], [0.070, 880], [0.090, 916], [0.100, 926], [0.060, 942],
        [0.020, 956], [-0.002, 978], [-0.010, 1045], [-0.016, 1180], [-0.028, 1420], [-0.028, 2048]];
      fill([...edge, [-0.125, 2048], [-0.125, 40]], liv.hexAccent);
      stripe(edge, 4, '#f3f4f6');
fill([[0.262, 1215], [0.262, 1690], [0.216, 1655], [0.190, 1610], [0.170, 1540], [0.150, 1440], [0.135, 1360], [0.128, 1290], [0.128, 1230], [0.160, 1215]], '#f3f4f6');
    } else if (design === 'rb') {
      // I: deep navy broken up by shards of brighter blue; a yellow nose; the roll hoop and the front of
      // the engine cover yellow. The bull along the cover and all lettering are on the decal sheet.
      let seed = 7;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (let k = 0; k < 150; k++) {
        const u = -0.03 + rnd() * 0.23, y = 560 + rnd() * 1420, len = 50 + rnd() * 120, wid = 0.008 + rnd() * 0.020, lean = 0.012 + rnd() * 0.020;
        fill([[u, y], [u + wid, y + len * 0.30], [u + wid * 0.6 + lean, y + len], [u + lean * 0.5, y + len * 0.62]],
          ['#1c2f9c', '#16257c', '#070b28', '#2238b4'][k % 4]);
      }
      fill([[0.262, 0], [0.262, 236], [0.170, 214], [0.095, 178], [0.020, 120], [-0.25, 110], [-0.25, 0]], liv.hexSecondary);
      fill([[0.262, 1270], [0.262, 1500], [0.232, 1470], [0.205, 1425], [0.178, 1400], [0.150, 1385], [0.150, 1300], [0.200, 1270]], liv.hexSecondary);
    } else if (design === 'vcarb') {
      // J: white; royal blue underbody that climbs the engine cover towards the tail, breaking up into a field of
      // dots where it meets the white; a fine red line along the nose.
      const rise = [[0.000, 300], [0.010, 700], [0.030, 900], [0.000, 990], [-0.005, 1100], [0.060, 1400], [0.150, 1700],
        [0.215, 1950], [0.262, 2048]];
      fill([...rise, [-0.125, 2048], [-0.125, 300]], liv.hexSecondary);
      ctx.fillStyle = liv.hexSecondary;
      for (let y = 1010; y < 2048; y += 14) {
        let k = 0;
        while (k < rise.length - 2 && rise[k + 1][1] < y) k++;
        const [u0, y0] = rise[k], [u1, y1] = rise[k + 1];
        const ub = u0 + (u1 - u0) * Math.min(1, Math.max(0, (y - y0) / (y1 - y0)));
        for (let d = 0; d < 6; d++) {
          const u = ub + 0.004 + d * 0.0075 + ((Math.round(y / 14) + d) % 2 ? 0.003 : 0);
          const ry = 6.5 - d * 0.95;
          for (const x of [u * 1024, (0.5 - u) * 1024]) {
            ctx.beginPath(); ctx.ellipse(x, y, ry * 0.3, ry, 0, 0, Math.PI * 2); ctx.fill();
          }
        }
      }
      stripe([[0.082, 150], [0.088, 520], [0.100, 800], [0.118, 880], [0.132, 920]], 5, liv.hexAccent);
    } else if (design === 'brasil' || design === 'amr' || design === 'a526' || design === 'fw48' || design === 'vf26') {
      // K to O: the five liveries that used to share three generic layouts, redrawn for the reshaped body after
      // descriptions of the 2026 cars (colour blocks and lines only: no lettering).
      const edge = [[0.020, 40], [0.030, 560], [0.046, 800], [0.070, 880], [0.090, 916], [0.100, 926], [0.060, 942],
        [0.020, 956], [-0.002, 978], [-0.010, 1045], [-0.016, 1180], [-0.028, 1420], [-0.028, 2048]];
      const belly = (color) => fill([...edge, [-0.125, 2048], [-0.125, 40]], color);
      const shift = (pts, du, dy = 0) => pts.map(([u, y]) => [u + du, y + dy]);
      // round dots that shrink along the car (texture pixels are about four times longer across the body than along it)
      const dotsAlong = (u0, u1, y0, y1, color) => {
        ctx.fillStyle = color;
        for (let y = y0, row = 0; y < y1; y += 14, row++) {
          const ry = 6.6 * (1 - (y - y0) / (y1 - y0)) ** 0.8;
          for (let u = u0 + (row % 2 ? 0.0038 : 0); u <= u1; u += 0.0076) {
            for (const x of [u * 1024, (0.5 - u) * 1024]) { ctx.beginPath(); ctx.ellipse(x, y, ry * 0.3, ry, 0, 0, Math.PI * 2); ctx.fill(); }
          }
        }
      };
      const noseLine = lineHi.filter(([, y]) => y < 930);
      if (design === 'brasil') {
        belly(liv.hexAccent);
        stripe(shift(edge, 0.013), 26, liv.hexSecondary);
        stripe(noseLine, 6, liv.hexSecondary);
        fill([[0.262, 1290], [0.262, 2048], [0.236, 2048], [0.236, 1340]], liv.hexSecondary);
      } else if (design === 'amr') {
        // the fin and the top of the engine cover grade from a lighter green to the body's own towards the tail
        const X0 = 0.150 * 1024, X1 = (0.5 - 0.150) * 1024;
        const grade = ctx.createLinearGradient(0, 1250, 0, 2048);
        grade.addColorStop(0, 'rgba(38,150,118,0.85)');
        grade.addColorStop(1, 'rgba(38,150,118,0)');
        ctx.fillStyle = grade;
        ctx.fillRect(X0, 1250, X1 - X0, 798);
        stripe([[0.150, 1250], [0.150, 2048]], 4, liv.hexSecondary);
        // lime over the tops of the sidepods, breaking up into dots towards the rear
        fill([[0.118, 905], [0.132, 920], [0.118, 960], [0.078, 990], [0.074, 1240], [0.036, 1240], [0.036, 1012], [0.052, 986], [0.085, 974]], liv.hexSecondary);
        dotsAlong(0.039, 0.073, 1246, 1600, liv.hexSecondary);
        stripe(noseLine, 6, liv.hexSecondary);
        stripe(lineLo, 5, liv.hexSecondary);
      } else if (design === 'a526') {
        belly(liv.hexAccent);
        const slash = [[0.262, 1620], [0.170, 1685], [0.100, 1760], [0.030, 1870], [-0.028, 1965]];
        fill([...slash, [-0.028, 2048], [0.262, 2048]], liv.hexSecondary);
        stripe(shift(slash, 0, -64), 20, liv.hexSecondary);
        stripe(shift(slash, 0, -112), 8, liv.hexSecondary);
        stripe(edge, 6, liv.hexSecondary);
        stripe(noseLine, 5, '#f4f6f8');
      } else if (design === 'fw48') {
        belly(liv.hexAccent);
        const slash = [[0.262, 1530], [0.170, 1595], [0.110, 1670], [0.040, 1790], [-0.028, 1900]];
        fill([...slash, ...shift(slash, 0, 90).reverse()], liv.hexAccent); // the black break
        fill([...shift(slash, 0, 90).slice(0, 3), [0.110, 2048], [0.262, 2048]], '#f4f6f8'); // white upper tail
        stripe(shift(slash, 0, -22), 5, liv.hexSecondary);
        stripe(lineHi, 5, '#f4f6f8');
        stripe(shift(lineHi, -0.006), 3, '#e11d2e');
      } else {
        belly(liv.hexAccent);
        stripe(shift(edge, 0.016), 30, liv.hexSecondary);
        fill([[0.262, 1215], [0.262, 1500], [0.215, 1440], [0.180, 1330], [0.160, 1215]], liv.hexSecondary);
        const tail = [[0.262, 1760], [0.150, 1850], [0.060, 1960], [0.060, 2048]];
        fill([...tail, [0.262, 2048]], liv.hexAccent);
        stripe(shift(tail.slice(0, 3), 0, -14), 8, liv.hexSecondary);
        if (design === 'vf26') coverInk = '#ffffff';
      }
    } else if (design === 'custom') {
      // The player's own design: its layers, painted with the same tools and in the same places as the team layouts
      paintDesignLayers(ctx, liv.recipe, { each, trace, stripe, fill, lineHi, lineLo });
    } else if (design === 'spine') {
      // D: a racing stripe down the centre line from nose to tail, with a fine line each side.
      fill([[0.224, 44], [0.224, 2048], [0.262, 2048], [0.262, 44]], liv.hexSecondary);
      stripe([[0.214, 44], [0.214, 2048]], 4, liv.hexAccent);
      stripe(lineLo, 10, liv.hexAccent);
    }

    // Dark belly again (the fills above may have run over its edge)
    ctx.fillStyle = '#10141b';
    ctx.fillRect(620, 0, 296, 2048);

    // The lines run on round the underside of the nose tip and meet their twins from the other side, so the tip is
    // finished with fine lines in the team colours (no coloured cap or wedge on the nose).
    const teamLook = ['mcl', 'audi', 'sf', 'rb', 'vcarb', 'custom', 'brasil', 'amr', 'a526', 'fw48', 'vf26'].includes(design);
    if (!teamLook) stripe([[0.082, 60], [0.070, 34], [0.020, 20], [-0.100, 13], [-0.250, 11]], 8, liv.hexSecondary);
    if (design !== 'fade' && design !== 'w17' && !teamLook) stripe([[0.050, 76], [0.040, 54], [0.000, 42], [-0.110, 35], [-0.250, 33]], 10, liv.hexAccent);

    // Race number on the nose (reads upright from the front) and on each flank of the engine cover
    const ownNose = teamSheetOf(design); // these teams have the number on their decal sheet
    const noseInk = design === 'spine' ? inkOn(liv.hexSecondary) : inkOn(liv.hexPrimary);
    ctx.save();
    ctx.translate(256, 470);
    ctx.rotate(Math.PI);
    ctx.fillStyle = noseInk;
    if (design === 'custom') {
      // (a design can paint anything under the number: take the ink from what is really there)
      const px = ctx.getImageData(256, 470, 1, 1).data;
      ctx.fillStyle = 0.299 * px[0] + 0.587 * px[1] + 0.114 * px[2] > 153 ? '#12151b' : '#ffffff';
    }
    ctx.font = 'italic 900 ' + (design === 'spine' ? 40 : 92) + 'px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (!ownNose) ctx.fillText(liv.number, 0, 0);
    ctx.restore();
    void coverInk; // (the number on the engine cover is a separate panel on each side of the fin: see _buildSculptedBody)
  }

  // Inside of the cockpit: always dark, whatever the livery paints across the top of the car
  if (_cockpitWellUV) {
    ctx.fillStyle = '#0d0f13';
    const hw = 10;
    for (const [u, v, reach] of _cockpitWellUV.pts) {
      const hh = Math.ceil(_cockpitWellUV.dv * 2048 * reach) + 1;
      const x = (((u % 1) + 1) % 1) * 1024, y = v * 2048;
      ctx.fillRect(x - hw, y - hh, hw * 2, hh * 2);
    }
  }

  // Subtle metallic highlight spine shading & authentic crisp F1 panel seam lines + baked sculptural AO (0 extra draw calls)
  if (liveryKey !== 'fia2026') {
    ctx.save();
    // Sidepod undercut & lower-floor join ambient occlusion (both flanks, wrapped around u = 0 / 0.5)
    const bakeBandAO = (x0, x1, y0, y1, alpha, peak) => {
      const g = ctx.createLinearGradient(x0, 0, x1, 0);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(peak, `rgba(0,0,0,${alpha})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    };
    bakeBandAO(0, 108, 840, 1980, 0.28, 0.18);
    bakeBandAO(404, 512, 840, 1980, 0.28, 0.82);
    bakeBandAO(512, 624, 840, 1980, 0.24, 0.25);
    bakeBandAO(912, 1024, 840, 1980, 0.24, 0.75);
    // Waist / engine-cover shoulder crease
    bakeBandAO(86, 154, 960, 1840, 0.13, 0.5);
    bakeBandAO(358, 426, 960, 1840, 0.13, 0.5);
    // Rear tail taper & nose underside shadowing
    const tailG = ctx.createLinearGradient(0, 1860, 0, 2048);
    tailG.addColorStop(0, 'rgba(0,0,0,0)');
    tailG.addColorStop(1, 'rgba(0,0,0,0.28)');
    ctx.fillStyle = tailG;
    ctx.fillRect(0, 1860, 1024, 188);
    const noseG = ctx.createLinearGradient(0, 0, 0, 150);
    noseG.addColorStop(0, 'rgba(0,0,0,0.16)');
    noseG.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = noseG;
    ctx.fillRect(0, 0, 1024, 150);
    ctx.restore();
  }
  // (the FIA concept car is shown without panel lines)
  for (const sy of liveryKey === 'fia2026' ? [] : [220, 440, 720, 1120, 1540]) {
    ctx.strokeStyle = 'rgba(0,0,0,0.24)';
    ctx.lineWidth = 2.0;
    ctx.beginPath(); ctx.moveTo(0, sy); ctx.lineTo(1024, sy); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1.0;
    ctx.beginPath(); ctx.moveTo(0, sy + 2); ctx.lineTo(1024, sy + 2); ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  if (design === 'custom') {
    // Sample the actual painted engine cover under the race number so a dark tail on a light base gets white ink (and vice versa).
    const sideMap = getBodySideMap();
    let sum = 0;
    let count = 0;
    for (const [sz, sy] of [[-0.70, 0.91], [-0.81, 0.91], [-0.92, 0.91]]) {
      const uv = sideMap(sz, sy);
      if (!uv) continue;
      const px = Math.min(c.width - 1, Math.max(0, Math.round((((uv.u % 1) + 1) % 1) * (c.width - 1))));
      const py = Math.min(c.height - 1, Math.max(0, Math.round(uv.v * (c.height - 1))));
      const p = ctx.getImageData(px, py, 1, 1).data;
      sum += 0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2];
      count++;
    }
    if (count > 0) tex.userData.coverInk = (sum / count) > 153 ? '#12151b' : '#f4f6fa';
  }
  tex.flipY = false; // v = 0 (NOSE!) stays at canvas y = 0!
  tex.wrapS = THREE.RepeatWrapping; // the body's texture coordinate round the section runs from -0.25 to 0.75
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  _liveryTexCache.set(cacheKey, tex);
  return tex;
}

/** Crisp decal badge placed cleanly along the curved outer sidepod flank ("BRASIL GP") */
function getSidepodWordmarkTexture() {
  if (_sidepodTexCache.has('_wordmark')) return _sidepodTexCache.get('_wordmark');
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 512, 128);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'italic 900 72px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('BRASIL GP', 256, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  _sidepodTexCache.set('_wordmark', tex);
  return tex;
}

/** The sheet of race numbers, emblems and lettering a car wears (see teamDecals.js) */
function getDecalSheetTexture(liveryKey, liv) {
  const design = liveryDesignOf(liveryKey, liv);
  const key = `${liveryKey}|${design}`;
  if (_decalSheetCache.has(key)) return _decalSheetCache.get(key);
  // Teams with lettering all over get a sharp sheet; the others only carry their number, which needs far less
  const scale = (hasArtwork(design) || hasSponsors(liv) ? 1 : 0.5) * (IS_PHONE ? 0.5 : 1);
  const customCoverInk = design === 'custom'
    ? (_liveryTexCache.get(key) || getLiveryBodyTexture(liveryKey, liv))?.userData?.coverInk
    : null;
  let tex = null;
  const c = paintDecalSheet(liveryKey === 'fia2026' ? '' : design, liv, Math.max(scale, 0.375), (ctx, w, h, paint, slotName) => {
    if (liveryKey === 'fia2026') {
      drawGlobeRoundel(ctx, h * 0.39, '#f4f6fa');
      return;
    }
    // dark figures on pale paint, white on the rest
    const n = parseInt(paint.slice(1), 16);
    const pale = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 > 0.6;
    ctx.fillStyle = liv.finInk || (slotName?.startsWith('cover') && customCoverInk) || (pale ? '#12151b' : '#f4f6fa');
    ctx.font = `italic 900 ${Math.round(h * 0.725)}px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(liv.number, 0, h * 0.025);
  }, () => { if (tex) tex.needsUpdate = true; });
  tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  _decalSheetCache.set(key, tex);
  return tex;
}

/** Front wing mainplane texture (FIA 2026: deep royal blue painted mainplane + bold yellow leading-edge trim!) */
function getFrontWingMainTexture(liveryKey, liv) {
  if (_fwMainTexCache.has(liveryKey)) return _fwMainTexCache.get(liveryKey);
  const c = document.createElement('canvas');
  const team = teamSheetOf(liveryDesignOf(liveryKey, liv));
  const k = team ? 2 : 1;
  c.width = 512 * k;
  c.height = 128 * k;
  const ctx = c.getContext('2d');
  ctx.scale(k, k);
  if (liveryKey === 'fia2026') {
    ctx.fillStyle = liv.hexPrimary;
    ctx.fillRect(0, 0, 512, 128);
    // Bold bright yellow leading edge on both top (v≈0) and bottom (v≈1) wraps of the airfoil!
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, 0, 512, 3);
    ctx.fillRect(0, 125, 512, 3);
  } else {
    // Painted in the car's colour (or the livery's own wing colour), with one fine line along it
    ctx.fillStyle = liv.hexWing || liv.hexPrimary;
    ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = liv.hexSecondary;
    ctx.fillRect(0, 0, 512, 4);
    ctx.fillRect(0, 124, 512, 4);
    if (team) team.frontWing(ctx, 512, 128); // the upper face is the lower half of the picture
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  _fwMainTexCache.set(liveryKey, t);
  return t;
}

/** Front wing upper flap textures (gives crisp orange Element 2 & red Element 3 leading edge accents in FIA 2026!) */
function getFrontWingFlapTexture(liveryKey, liv, slotIdx) {
  const key = `${liveryKey}_${slotIdx}`;
  if (_fwFlapTexCache.has(key)) return _fwFlapTexCache.get(key);
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = liv.hexWing || liv.hexPrimary;
  ctx.fillRect(0, 0, 512, 128);
  if (liveryKey === 'fia2026') {
    const edgeCol = slotIdx === 2 ? '#fb923c' : '#dc2626';
    ctx.fillStyle = edgeCol;
    ctx.fillRect(0, 0, 512, 3);
    ctx.fillRect(0, 125, 512, 3);
  } else if (slotIdx === 3) {
    ctx.fillStyle = liv.hexSecondary;
    ctx.fillRect(0, 0, 512, 8);
    ctx.fillRect(0, 120, 512, 8);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  _fwFlapTexCache.set(key, t);
  return t;
}

/**
 * Rear Wing Active-Aero Upper Flap — crisp upright lettering on BOTH rear (-Z) and front (+Z) faces!
 */
function getRearWingFlapTexture(liveryKey, liv) {
  if (_wingDecalCache.has(liveryKey)) return _wingDecalCache.get(liveryKey);
  const team = teamSheetOf(liveryDesignOf(liveryKey, liv));
  const k = team && !IS_PHONE ? 2 : 1;
  const c = document.createElement('canvas');
  c.width = 512 * k;
  c.height = 256 * k;
  const ctx = c.getContext('2d');
  ctx.scale(k, k);

  const drawPanel = (y0, invert180) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, y0, 512, 128);
    ctx.clip();

    ctx.fillStyle = liv.hexWing || liv.hexPrimary;
    ctx.fillRect(0, y0, 512, 128);

    if (liveryKey === 'fia2026') {
      // Crisp FIA 2026 white thin trim + "F1 • FIA 2026" wordmark across clean royal navy flap!
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(0, y0, 512, 5);
      ctx.fillRect(0, y0 + 123, 512, 5);
      ctx.translate(256, y0 + 64);
      if (invert180) ctx.scale(-1, -1);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'italic 900 48px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('F1   FIA 2026', 0, 2);
    } else if (team) {
      ctx.translate(256, y0 + 64);
      if (invert180) ctx.scale(-1, -1);
      team.rearWing(ctx, 512, 128);
    } else {
      ctx.fillStyle = liv.hexAccent;
      ctx.fillRect(0, y0, 62, 128);
      ctx.fillRect(450, y0, 62, 128);
      ctx.fillStyle = liv.hexSecondary;
      ctx.fillRect(62, y0, 7, 128);
      ctx.fillRect(443, y0, 7, 128);
      ctx.fillStyle = '#0d1118';
      ctx.fillRect(0, y0, 512, 10);
      ctx.fillRect(0, y0 + 118, 512, 10);

      const ink = !liv.hexWing && (liv.hexPrimary === '#eef2f6' || liv.hexPrimary === '#cbd5e1') ? '#090d14' : '#ffffff';
      ctx.translate(256, y0 + 64);
      if (invert180) ctx.scale(-1, -1);
      ctx.fillStyle = ink;
      ctx.font = 'italic 900 54px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const word = liveryKey === 'brasil' ? 'BRASIL GP' : liv.name.toUpperCase();
      if (word.length > 10) ctx.font = 'italic 900 ' + Math.round(54 * 10 / word.length) + 'px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText(word, 0, 2);
    }
    ctx.restore();
  };

  drawPanel(0, true);    // v in [0.5..1.0] = lower/REAR face viewed from chase cam (-Z looking +Z)
  drawPanel(128, false); // v in [0.0..0.5] = upper/FRONT face viewed from ahead (+Z looking -Z)

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  _wingDecalCache.set(liveryKey, t);
  return t;
}

/** Inline zero-dependency non-indexed BufferGeometry merger for static sub-parts (slashes ~1,000 GPU draw calls!) */
/** One material for the small plain fittings of every rival car: each part's colour is stored in its corners. */
let _rivalTrimMat = null;
function getRivalTrimMaterial() {
  if (!_rivalTrimMat) {
    _rivalTrimMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, vertexColors: true, metalness: 0.5, roughness: 0.45, envMapIntensity: 0.9, side: THREE.DoubleSide,
    });
    _rivalTrimMat.name = 'rival-trim';
  }
  return _rivalTrimMat;
}

/** Says when two unnamed, untextured materials are the same in every way that shows: such parts can be drawn as one. */
function plainMaterialSignature(mat) {
  return `${mat.type}|${mat.color?.getHex() ?? 0}|${mat.emissive?.getHex() ?? 0}|${mat.emissiveIntensity ?? 0}|${mat.roughness ?? -1}|${mat.metalness ?? -1}|${mat.clearcoat ?? -1}|${mat.opacity}|${mat.transparent ? 1 : 0}|${mat.side}|${mat.depthWrite ? 1 : 0}`;
}

/** A lit, opaque, single-colour material nobody changes later: such parts can share the rivals' trim material. */
function isPlainFitting(m, mutableMats) {
  return Boolean(
    m && m.isMeshStandardMaterial && !mutableMats.has(m) && m !== _rivalTrimMat &&
    !m.map && !m.normalMap && !m.roughnessMap && !m.metalnessMap && !m.emissiveMap && !m.alphaMap &&
    !m.transparent && m.opacity >= 1 && !(m.clearcoat > 0.3) && !(m.transmission > 0) &&
    !(m.emissive && m.emissive.getHex() !== 0)
  );
}

/** The same shape (points shared with the original, nothing copied) carrying one colour in every corner. */
function tintedCopy(g, color) {
  const out = new THREE.BufferGeometry();
  const pos = g.attributes.position;
  out.setAttribute('position', pos);
  if (g.index) out.setIndex(g.index);
  if (g.attributes.normal) out.setAttribute('normal', g.attributes.normal);
  else out.computeVertexNormals();
  const col = new Float32Array(pos.count * 3);
  for (let k = 0; k < pos.count; k++) { col[k * 3] = color.r; col[k * 3 + 1] = color.g; col[k * 3 + 2] = color.b; }
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

function mergeSimpleGeos(geos) {
  const expanded = geos.map((src) => {
    const g = src.index ? src.toNonIndexed() : src.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    return g;
  });
  let totalVerts = 0;
  for (const g of expanded) totalVerts += g.attributes.position.count;
  const posArr = new Float32Array(totalVerts * 3);
  const normArr = new Float32Array(totalVerts * 3);
  let offset = 0;
  for (const g of expanded) {
    const p = g.attributes.position;
    const n = g.attributes.normal;
    posArr.set(p.array, offset * 3);
    normArr.set(n.array, offset * 3);
    offset += p.count;
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Build a faceted/chamfered closed polygon-ring loft along Z.
 * Each station is an array of [x, y, z] vertices ordered CCW when viewed from +Z.
 * Supports inward normals (for hollow recessed intake ducts) and optional front/back caps.
 */
function createPolygonRingLoft(rings, { capFront = false, capBack = false, flipNormals = false } = {}) {
  const nR = rings.length;
  const nV = rings[0].length;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i < nR; i++) {
    const ring = rings[i];
    const vCoord = nR > 1 ? i / (nR - 1) : 0;
    for (let j = 0; j <= nV; j++) {
      const pt = ring[j % nV];
      positions.push(pt[0], pt[1], pt[2]);
      uvs.push(j / nV, vCoord);
    }
  }

  const stride = nV + 1;
  for (let i = 0; i < nR - 1; i++) {
    for (let j = 0; j < nV; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = (i + 1) * stride + j;
      const d = c + 1;
      if (flipNormals) {
        indices.push(a, b, c, b, d, c);
      } else {
        indices.push(a, c, b, b, c, d);
      }
    }
  }

  if (capFront) {
    const first = rings[0];
    let cx = 0, cy = 0, cz = 0;
    for (const p of first) { cx += p[0]; cy += p[1]; cz += p[2]; }
    const ci = positions.length / 3;
    positions.push(cx / nV, cy / nV, cz / nV);
    uvs.push(0.5, 0);
    for (let j = 0; j < nV; j++) {
      if (flipNormals) indices.push(ci, j + 1, j);
      else indices.push(ci, j, j + 1);
    }
  }

  if (capBack) {
    const last = rings[nR - 1];
    const base = (nR - 1) * stride;
    let cx = 0, cy = 0, cz = 0;
    for (const p of last) { cx += p[0]; cy += p[1]; cz += p[2]; }
    const ci = positions.length / 3;
    positions.push(cx / nV, cy / nV, cz / nV);
    uvs.push(0.5, 1);
    for (let j = 0; j < nV; j++) {
      if (flipNormals) indices.push(ci, base + j, base + j + 1);
      else indices.push(ci, base + j + 1, base + j);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * A camera housing: a short piece of wing lying across the car (x), `span` long, with a round nose facing forwards
 * (+z), a fine tail, and both ends cut off flat.
 */
function cameraWingGeometry(span, chord, thick) {
  const M = 28, ring = [];
  for (let k = 0; k < M; k++) {
    // round the section: along the top from tail to nose, then back along the bottom
    const a = k / M, t = a < 0.5 ? 1 - a * 2 : (a - 0.5) * 2, side = a < 0.5 ? 1 : -1;
    const u = t * t; // more points near the nose, where it curves most
    const half = 5 * (thick / chord) * (0.2969 * Math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1015 * u ** 4) * chord;
    ring.push([side * Math.max(half, 0.0012), (0.42 - u) * chord]);
  }
  const pos = [], idx = [];
  for (const x of [-span / 2, span / 2]) for (const [y, z] of ring) pos.push(x, y, z);
  for (let k = 0; k < M; k++) {
    const a = k, b = (k + 1) % M, c = M + k, d = M + ((k + 1) % M);
    idx.push(a, b, c, b, d, c);
  }
  // flat ends (their own points, so that the edge stays crisp)
  for (const [e, x] of [[0, -span / 2], [1, span / 2]]) {
    const base = pos.length / 3;
    for (const [y, z] of ring) pos.push(x, y, z);
    // (each end faces OUTWARDS: the other way round they could only be seen from inside, and one looked straight
    // into the housing from either side)
    for (let k = 1; k + 1 < M; k++) { if (e) idx.push(base, base + k, base + k + 1); else idx.push(base, base + k + 1, base + k); }
  }
  // the skin's own points are doubled too, so that the sides shade smoothly and the ends flat
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0), 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** 8-vertex chamfered hexagonal ("penthouse") F1 roll-hoop / airbox station with independent top/bottom Z rake */
function makeAirboxHexRing({ hwTop, hwMid, hwBot, yBot, yLow, yHigh, yTop, zTop, zBot }) {
  const zAt = (y) => {
    const t = Math.max(0, Math.min(1, (y - yBot) / Math.max(1e-4, yTop - yBot)));
    return zBot + (zTop - zBot) * t;
  };
  // CCW when viewed from +Z (front looking aft)
  return [
    [ hwTop, yTop,  zAt(yTop)],
    [-hwTop, yTop,  zAt(yTop)],
    [-hwMid, yHigh, zAt(yHigh)],
    [-hwMid, yLow,  zAt(yLow)],
    [-hwBot, yBot,  zAt(yBot)],
    [ hwBot, yBot,  zAt(yBot)],
    [ hwMid, yLow,  zAt(yLow)],
    [ hwMid, yHigh, zAt(yHigh)],
  ];
}

/**
 * Thick continuous 3D sheet loft along a vertical/kinked cross-section profile (used for 2026 V-flared
 * rear wing endplates & flared front wing outer footplate winglets).
 * Stations: [{ x, y, zFront, zBack, nx, ny, thick }] from bottom to top.
 */
function createThickKinkedPanelGeo(stations, flipWinding = false) {
  const nS = stations.length;
  const positions = [];
  const uvs = [];
  const indices = [];

  // 4-corner closed loop per station (CCW around +Y upward sweep when nx < 0):
  // 0: outer-front, 1: outer-back, 2: inner-back, 3: inner-front
  const addRing = (st, v) => {
    const ht = (st.thick ?? 0.018) * 0.5;
    const ox = st.nx * ht;
    const oy = st.ny * ht;
    positions.push(
      st.x + ox, st.y + oy, st.zFront,
      st.x + ox, st.y + oy, st.zBack,
      st.x - ox, st.y - oy, st.zBack,
      st.x - ox, st.y - oy, st.zFront,
      st.x + ox, st.y + oy, st.zFront
    );
    uvs.push(0, v, 0.45, v, 0.5, v, 0.95, v, 1, v);
  };

  for (let i = 0; i < nS; i++) {
    addRing(stations[i], i / (nS - 1));
  }

  // Side faces (ensure outward winding for both s = -1 and s = +1!)
  const stride = 5;
  for (let i = 0; i < nS - 1; i++) {
    for (let j = 0; j < 4; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = (i + 1) * stride + j;
      const d = c + 1;
      if (flipWinding) indices.push(a, b, c, b, d, c);
      else indices.push(a, c, b, b, c, d);
    }
  }

  // Bottom cap & top cap
  const top = (nS - 1) * stride;
  if (flipWinding) {
    indices.push(0, 2, 1, 0, 3, 2);
    indices.push(top + 0, top + 1, top + 2, top + 0, top + 2, top + 3);
  } else {
    indices.push(0, 1, 2, 0, 2, 3);
    indices.push(top + 0, top + 2, top + 1, top + 0, top + 3, top + 2);
  }

  // Convert to non-indexed so every kinked/beveled face gets crisp automotive crease normals!
  const indexed = new THREE.BufferGeometry();
  indexed.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  indexed.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  indexed.setIndex(indices);
  const crisp = indexed.toNonIndexed();
  indexed.dispose();
  crisp.computeVertexNormals();
  return crisp;
}

// Shared static high-res geometries across all F1 cars (v4 Unified Class-A FIA 2026 Spec!)
let _sharedGeos = null;
// Tyres: where the wheel sits across the car (x, to the tyre's middle) and how wide it is.
const FRONT_TYRE = { x: 0.797, w: 0.335 };
const REAR_TYRE = { x: 0.767, w: 0.420 };

function getSharedGeos() {
  if (_sharedGeos) return _sharedGeos;

  // 1. SINGLE CONTINUOUS UNIFIED BODYWORK: Thin Flush Wide Nose -> Smooth U-Cockpit -> Lush Elliptical-Teardrop
  //    Sidepods w/ Full Convex Belly -> Generous Shoulder Fillet -> Slim Extended Dorsal Spine -> Blunt Tail!
  const fuselage = buildFia2026BodyV2(); // rebuilt cockpit sides, sidepods and engine cover (see fia2026BodyV2.js)
  // The inside of the cockpit: a wall down from the opening's edge and a floor (the opening itself is cut out of the body)
  const cockpitLiner = buildCockpitLining(fuselage);
  _cockpitWellUV = null; // nothing of the body is left inside the opening, so the livery needs no blacking out there

  // 1a. Clean Spline-Lofted Body-Colored Cockpit Coaming Bezel + Integrated Flush Alcantara Headrest Surround!
  const { cockpitRim, headrest } = buildFia2026CockpitRim(fuselage); // rim is laid on the actual body surface

  // 1b. Flush Thin-Walled Narrow Horseshoe/Inverted-U Hollow Airbox Intake (NO stovepipe overhang!)
  const { airboxOuter, airboxLip, airboxDuct } = buildFia2026AirboxIntakeV2();

  // 2. Clean Rolled-In Wide Horizontal-D Sidepod Radiator Intakes (+30% wider, -5.5cm lower, ZERO sawtooth!)
  const podInletL = buildFia2026SidepodIntakeV2(1);
  const podInletR = buildFia2026SidepodIntakeV2(-1);

  // 3. Trimmed Rear-Set Carbon Floor + Tall (~40% Tire Height) Curving 3D In-Wash Bargeboard & Floor-Edge Scroll!
  const { floor, bargeboardL, bargeboardR } = buildRefFloor();
  const finBlade = buildRefFinBlade();
  // It wears the body's own paint: each point takes the colour of the top of the engine cover at its station
  for (let i = 0, uv = finBlade.attributes.uv, P = finBlade.attributes.position; i < uv.count; i++) uv.setXY(i, 0.245, (1205 - 394 * P.getZ(i)) / 2048);
  const rearDeck = buildRefRearDeck();

  // 4. True FIA 2026 Front Wing: Tall Inward-Cambered Endplates + Low Inverted-Arch Longer Footplates + 3D Cambered Blades!
  const { fwMain, fwFlap2, fwFlap3, fwEndplateL, fwEndplateR, fwFootplateL, fwFootplateR } = buildRefFrontWing();

  // 5. Full-Depth Curved FIA 2026 Rear Wing + Deeper Tightly-Nested 3-Element Assembly!
  const { rwMain, rwMidFlap, rwTopFlap, rwEndplateL, rwEndplateR } = buildRefRearWing();
  // Patches for the race numbers, emblems and lettering, lying on the bodywork (see teamDecals.js)
  const bodyDecals = mergeGeometries([
    ...sidePatches('pod', 'pod', [fuselage]),
    ...sidePatches('coverL', 'coverR', [fuselage, finBlade]),
    ...sidePatches('rear', 'rear', [fuselage]),
    ...sidePatches('fin', 'fin', [fuselage, finBlade]),
    ...sidePatches('cockpit', 'cockpit', [fuselage]),
    ...sidePatches('shoulder', 'shoulder', [fuselage]),
    nosePatch([fuselage]),
  ], false);
  const [fwBadgeL, fwBadgeR] = sidePatches('frontPlate', 'frontPlate', [fwFootplateL]);
  const rwBadge = (() => {
    const { rect: [x, y, w, h], at: [, , len, hgt] } = DECAL_SLOTS.rearPlate;
    const g = new THREE.PlaneGeometry(len, hgt);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + w * uv.getX(i)) / SHEET_W, 1 - (y + h * (1 - uv.getY(i))) / SHEET_H);
    return g;
  })();

  // 6. Lowered Flat-Blade Aero FIA 2026 Halo w/ Sculpted Y-Fillet!
  const halo = buildFia2026Halo();

  // 7. Muscular FIA 2026 Pirelli Slick Tires (r=0.376m -> ~4.79:1 WB/TD ratio, wider 0.375m F / 0.475m R!)
  const frontTire = createTireProfileGeometry(0.376, FRONT_TYRE.w);
  const rearTire  = createTireProfileGeometry(0.376, REAR_TYRE.w);
  // Conforming 3D curved sidewall decal shells (hug the real tire bulge instead of flat stickers)
  const swFrontPos = createTireSidewallGeometry(0.376, FRONT_TYRE.w,  1, 0.0018);
  const swFrontNeg = createTireSidewallGeometry(0.376, FRONT_TYRE.w, -1, 0.0018);
  const swRearPos  = createTireSidewallGeometry(0.376, REAR_TYRE.w,   1, 0.0018);
  const swRearNeg  = createTireSidewallGeometry(0.376, REAR_TYRE.w,  -1, 0.0018);
  const swBlurFrontPos = createTireSidewallGeometry(0.376, FRONT_TYRE.w,  1, 0.0028);
  const swBlurFrontNeg = createTireSidewallGeometry(0.376, FRONT_TYRE.w, -1, 0.0028);
  const swBlurRearPos  = createTireSidewallGeometry(0.376, REAR_TYRE.w,   1, 0.0028);
  const swBlurRearNeg  = createTireSidewallGeometry(0.376, REAR_TYRE.w,  -1, 0.0028);
  const wheelNutPos = createCenterLockNutGeometry(1);
  const wheelNutNeg = createCenterLockNutGeometry(-1);

  // 8. Butterfly carbon F1 steering wheel
  const swShape = new THREE.Shape();
  // One half in mm, crown to lower centre. Shared tangent directions keep the
  // shoulders, grip heels and the sweep under the selectors free of hard corners.
  const profile = [
    [0, 79], [54, 79], [96, 75], [125, 71],
    [139.5, 69], [145, 65], [149, 53],
    [153, 41], [154, 28], [150, 18],
    [146, 8], [141, -4], [148, -22],
    [151.5, -31], [152, -44], [146, -55],
    [140, -66], [131, -73], [118, -73],
    [96, -73], [82, -59], [61, -55.5],
    [46, -53], [23, -52], [0, -52],
  ];
  swShape.moveTo(0, profile[0][1] / 1000);
  for (const side of [1, -1]) {
    const points = side === 1 ? profile : profile.slice().reverse();
    for (let i = 1; i < points.length; i += 3) {
      const [a, b, c] = points.slice(i, i + 3);
      swShape.bezierCurveTo(side*a[0]/1000, a[1]/1000, side*b[0]/1000, b[1]/1000, side*c[0]/1000, c[1]/1000);
    }
  }
  // An opening each side between the grip and the middle of the wheel, as on a real wheel: the fingers go through it
  for (const sd of [-1, 1]) {
    const { x0, x1, y0, y1 } = WHEEL_FINGER_HOLE, r = 0.007;
    const hole = new THREE.Path();
    hole.moveTo(sd * (x0 + r), y0);
    hole.lineTo(sd * (x1 - r), y0);
    hole.quadraticCurveTo(sd * x1, y0, sd * x1, y0 + r);
    hole.lineTo(sd * x1, y1 - r);
    hole.quadraticCurveTo(sd * x1, y1, sd * (x1 - r), y1);
    hole.lineTo(sd * (x0 + r), y1);
    hole.quadraticCurveTo(sd * x0, y1, sd * x0, y1 - r);
    hole.lineTo(sd * x0, y0 + r);
    hole.quadraticCurveTo(sd * x0, y0, sd * (x0 + r), y0);
    swShape.holes.push(hole);
  }
  const swPlate = new THREE.ExtrudeGeometry(swShape, { depth: 0.020, curveSegments: 7, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 4 });
  {
    const uv = swPlate.attributes.uv;
    const p = swPlate.attributes.position;
    for (let i = 0; i < p.count; i++) {
      uv.setXY(i, (p.getX(i) + 0.165) / 0.33, (p.getY(i) + 0.085) / 0.18);
    }
    uv.needsUpdate = true;
  }

  // 9. FIA 2026 Smooth Domed Aerodynamic Wheel Covers matched to wider muscular slicks!
  const wheelCoverFL = buildFia2026WheelCover(FRONT_TYRE.w, 1);
  const wheelCoverFR = buildFia2026WheelCover(FRONT_TYRE.w, -1);
  const wheelCoverRL = buildFia2026WheelCover(REAR_TYRE.w, 1);
  const wheelCoverRR = buildFia2026WheelCover(REAR_TYRE.w, -1);

  // 10. Rear Venturi diffuser strakes
  const strakeParts = [];
  for (const sx of [-0.42, -0.26, -0.12, 0.12, 0.26, 0.42]) {
    const b = new THREE.BoxGeometry(0.014, 0.100, 0.34);
    b.translate(sx, 0.135, -1.95);
    strakeParts.push(b);
  }
  const diffStrakes = mergeGeometries(strakeParts, false); // keeps the same attributes as the other carbon parts, so they merge
  for (const p of strakeParts) p.dispose();

  // 11. Sleek Low-Profile FIA 2026 wing mirror housing + glass lens
  const { mirrorShell, mirrorGlass } = buildFia2026MirrorShell();

  // 12. Sculpted Angular Modern FIA 8860 F1 Helmet
  const helmetGeos = buildFia2026Helmet();

  // Vertical octagonal FIA rear crash-structure rain-light lens
  const rlShape = new THREE.Shape();
  rlShape.moveTo(-0.020, -0.056);
  rlShape.lineTo( 0.020, -0.056);
  rlShape.lineTo( 0.036, -0.036);
  rlShape.lineTo( 0.036,  0.036);
  rlShape.lineTo( 0.020,  0.056);
  rlShape.lineTo(-0.020,  0.056);
  rlShape.lineTo(-0.036,  0.036);
  rlShape.lineTo(-0.036, -0.036);
  rlShape.closePath();
  const rainLightOct = new THREE.ExtrudeGeometry(rlShape, { depth: 0.014, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 1 });

  _sharedGeos = {
    fuselage,
    cockpitLiner,
    cockpitRim,
    headrest,
    airboxOuter,
    airboxLip,
    airboxDuct,
    podInletL,
    podInletR,
    floor,
    bargeboardL,
    bargeboardR,
    bodyDecals,
    rwBadge,
    finBlade,
    rearDeck,
    fwMain,
    fwFlap2,
    fwFlap3,
    fwEndplateL,
    fwEndplateR,
    fwBadgeL,
    fwBadgeR,
    fwFootplateL,
    fwFootplateR,
    rwMain,
    rwMidFlap,
    rwTopFlap,
    rwEndplateL,
    rwEndplateR,
    halo,
    frontTire,
    rearTire,
    swFrontPos,
    swFrontNeg,
    swRearPos,
    swRearNeg,
    swBlurFrontPos,
    swBlurFrontNeg,
    swBlurRearPos,
    swBlurRearNeg,
    wheelNutPos,
    wheelNutNeg,
    swPlate,
    diffStrakes,
    mirrorShell,
    mirrorGlass,
    helmetGeos,
    rainLightOct,
    wheelCoverFL,
    wheelCoverFR,
    wheelCoverRL,
    wheelCoverRR,
  };
  return _sharedGeos;
}

// Purely visual F1 ground-effect stance constants (zero physics impact!):
// Crisp low-slung FIA 2026 stance with full round unclipped tires kissing y=0!
// (Both are zero now: the bodywork, floor and wings are built at their true height above the ground.)
const VISUAL_RIDE_LIFT = 0;
const VISUAL_RAKE_RAD = 0;
// The bodywork sits this far back relative to the wheels (the wheels keep their places: z = 1.68 and -1.92).
const CHASSIS_SHIFT_Z = -0.057;
// Which way the road's twist moves each wheel: front left and rear right up, the other two down
const WARP_SIGN = [1, -1, -1, 1];
const VISUAL_HUB_SHIFT = 0.031; // matches r=0.376m tire center vs 0.345m legacy nominal hub!

const brokenShapes = new WeakMap(); // whole shape -> damage key -> the same shape without its broken parts

/**
 * The shape without the triangles of broken wing parts. `key` has one digit each for the front wing's left and right
 * half and the rear wing: 0 whole, 1 the end (front) or the upper flaps (rear) gone, 2 all gone. `toCar` puts the
 * shape in car coordinates (+z nose, +x the car's left, y up).
 */
function withoutBrokenParts(whole, key, toCar) {
  let byKey = brokenShapes.get(whole);
  if (!byKey) brokenShapes.set(whole, byKey = new Map());
  if (byKey.has(key)) return byKey.get(key);
  const [left, right, rear] = [...key].map(Number);
  const pos = whole.attributes.position;
  const index = whole.index;
  const n = index ? index.count : pos.count;
  const corner = (k) => (index ? index.getX(k) : k);
  const v = new THREE.Vector3();
  const mid = new THREE.Vector3();
  const kept = [];
  for (let k = 0; k + 2 < n; k += 3) {
    const a = corner(k), b = corner(k + 1), c = corner(k + 2);
    mid.fromBufferAttribute(pos, a).add(v.fromBufferAttribute(pos, b)).add(v.fromBufferAttribute(pos, c)).divideScalar(3).applyMatrix4(toCar);
    const half = mid.x > 0 ? left : right;
    const across = Math.abs(mid.x);
    // The foot of the endplate reaches back to just ahead of the tyre
    const frontGone = half > 0 && ((across > 0.60 && mid.z > 2.06) || (half === 2 && across > 0.20 && mid.z > 2.28));
    const rearGone = rear === 2 && mid.z < -1.98 && mid.y > 0.72;
    if (!frontGone && !rearGone) kept.push(a, b, c);
  }
  let shape = whole;
  if (kept.length < n) {
    shape = new THREE.BufferGeometry();
    for (const name in whole.attributes) shape.setAttribute(name, whole.attributes[name]);
    shape.setIndex(new THREE.BufferAttribute(pos.count > 65535 ? new Uint32Array(kept) : new Uint16Array(kept), 1));
    if (!whole.boundingSphere) whole.computeBoundingSphere();
    shape.boundingSphere = whole.boundingSphere;
    shape.boundingBox = whole.boundingBox;
  }
  byKey.set(key, shape);
  return shape;
}

/** How far the steering wheel turns on screen at full lock, radians. */
export const SW_SHOWN_LOCK = 1.12;

function softLimit(value, limit) {
  const delta = value - limit;
  return limit + (delta - Math.hypot(delta, 0.012)) * 0.5;
}

function sleeveRadius(t) {
  // (The arm is 25% thicker than it first was, at the owner's wish; only the wrist end kept its size.)
  if (t < 0.25) return 0.0588 - (t / 0.25) * 0.0063;           // shoulder -> bicep
  if (t < 0.50) return 0.0525 - ((t - 0.25) / 0.25) * 0.0063;  // bicep -> elbow
  if (t < 0.68) return 0.0462 - ((t - 0.50) / 0.18) * 0.0012;  // upper forearm
  // The last 8 cm are the glove's cuff (drawn in the glove's material, see CUFF_RINGS): it closes over the
  // sleeve, then narrows to the wrist, where the hand's rounded wrist sits inside it.
  // (It narrows to the wrist's own size. Wider, it stood open round the wrist as a bulge before the hand,
  // plainest at full lock.)
  if (t > 0.86) return 0.0320 - ((t - 0.86) / 0.14) * 0.0135;
  const u = (t - 0.68) / 0.32;
  return 0.045 - u * 0.0213;                                   // forearm taper
}

export class F1CarModel {
  constructor(carbonMap, options = {}) {
    this.isGhost = Boolean(options.ghost);
    this.isAI = Boolean(options.isAI);
    this.detailLevel = 1;
    this.surfaceRain = options.surfaceRain;
    this.carbonNormal = options.carbonNormal || null;
    this.flakeNormal = options.flakeNormal || null;
    this.mirrorTex = options.mirrorTex || null;
    this.carAoMap = options.carAoMap || null;
    this.liveryKey = options.livery || 'brasil';
    const liv = LIVERIES[this.liveryKey] || LIVERIES.brasil;
    this.root = new THREE.Group();
    this.chassis = new THREE.Group();
    this.chassis.position.z = CHASSIS_SHIFT_Z;
    this.root.add(this.chassis);

    if (this.isGhost) {
      // Lightweight single-shell translucent cyan hologram (MeshLambertMaterial: no PBR/envMap IBL,
      // lower 0.14 opacity & ~98% fewer triangles to eliminate multi-layer transparent overdraw!)
      this.paintMat = new THREE.MeshLambertMaterial({
        color: 0x38e8ff,
        emissive: 0x06b6d4,
        emissiveIntensity: 0.42,
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
      });
      this.wheelNodes = [];
      this.suspLinks = [];
      this.brakeDiscMats = [];
      this.sidewallBlurMat = null;
      this.driverArms = [];
      this._buildGhostSilhouette();
      return;
    }

    this.geos = getSharedGeos();
    {
      // Deep saturated metallic pearl-flake paint under crisp liquid-gloss automotive clearcoat
      const flakeScale = new THREE.Vector2(liv.flake ?? 0.055, liv.flake ?? 0.055);
      const paintEnv = liv.envMapIntensity ?? 1.0;
      this.paintMat = new THREE.MeshPhysicalMaterial({
        map: getLiveryBodyTexture(this.liveryKey, liv),
        normalMap: this.flakeNormal,
        normalScale: flakeScale,
        metalness: liv.metalness,
        roughness: liv.roughness,
        clearcoat: 1.0,
        clearcoatRoughness: 0.035,
        ior: 1.50,
        envMapIntensity: paintEnv,
      });
      this.solidPaintMat = new THREE.MeshPhysicalMaterial({
        color: liv.primary,
        normalMap: this.flakeNormal,
        normalScale: flakeScale,
        metalness: liv.metalness,
        roughness: liv.roughness,
        clearcoat: 1.0,
        clearcoatRoughness: 0.035,
        ior: 1.50,
        envMapIntensity: paintEnv,
      });
      // The wings' plain-painted parts (endplates, rear wing planes): the body colour unless the livery gives the
      // wings a colour of their own.
      this.wingSolidMat = this.solidPaintMat.clone();
      this.wingSolidMat.color.setHex(liv.wing ?? liv.primary);
      this.secMat = new THREE.MeshPhysicalMaterial({
        color: liv.secondary,
        metalness: 0.26,
        roughness: 0.22,
        clearcoat: 1.0,
        clearcoatRoughness: 0.045,
        envMapIntensity: 1.05,
      });
      this.rwFlapMat = new THREE.MeshPhysicalMaterial({
        map: getRearWingFlapTexture(this.liveryKey, liv),
        metalness: liv.metalness * 0.65,
        roughness: 0.30,
        clearcoat: 0.72,
        clearcoatRoughness: 0.08,
        envMapIntensity: 0.65,
      });
      this.fwMainMat = new THREE.MeshPhysicalMaterial({
        map: getFrontWingMainTexture(this.liveryKey, liv),
        normalMap: this.flakeNormal,
        normalScale: flakeScale,
        metalness: liv.metalness,
        roughness: liv.roughness,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        envMapIntensity: paintEnv * 1.4,
      });
      this.fwFlap2Mat = new THREE.MeshPhysicalMaterial({
        map: getFrontWingFlapTexture(this.liveryKey, liv, 2),
        normalMap: this.flakeNormal,
        normalScale: flakeScale,
        metalness: liv.metalness,
        roughness: liv.roughness,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        envMapIntensity: paintEnv * 1.4,
      });
      this.fwFlap3Mat = new THREE.MeshPhysicalMaterial({
        map: getFrontWingFlapTexture(this.liveryKey, liv, 3),
        normalMap: this.flakeNormal,
        normalScale: flakeScale,
        metalness: liv.metalness,
        roughness: liv.roughness,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        envMapIntensity: paintEnv * 1.4,
      });
      this.wheelCoverMat = new THREE.MeshPhysicalMaterial({
        map: getWheelCoverTexture(),
        bumpMap: getWheelCoverBumpTexture(),
        bumpScale: 0.0036,
        color: 0xffffff,
        metalness: 0.30,
        roughness: 0.38,
        clearcoat: 0.35,
        clearcoatRoughness: 0.28,
        envMapIntensity: 0.78,
      });
      this.wheelRingMat = new THREE.MeshStandardMaterial({
        color: COMPOUND_HEX.soft,
        metalness: 0.18,
        roughness: 0.30,
        envMapIntensity: 1.0,
      });
      this.accentMat = new THREE.MeshPhysicalMaterial({
        color: liv.accent,
        metalness: 0.32,
        roughness: 0.22,
        clearcoat: 0.95,
        envMapIntensity: 1.05,
      });
      this.carbonMat = new THREE.MeshPhysicalMaterial({
        map: carbonMap,
        normalMap: this.carbonNormal,
        // Resin over a dark weave, not polished metal. Keep the normal quiet at grazing angles.
        normalScale: new THREE.Vector2(0.36, 0.36),
        color: 0x171a1e,
        metalness: 0.06,
        roughness: 0.51,
        clearcoat: 0.20,
        clearcoatRoughness: 0.38,
        specularIntensity: 0.72,
        envMapIntensity: 0.51,
      });
      // Lettering under the same lacquer as the paint: it takes the light and the shade, and mirrors the sky
      this.finNumMat = new THREE.MeshStandardMaterial({
        map: getDecalSheetTexture(this.liveryKey, liv),
        transparent: true,
        alphaTest: 0.03,
        depthWrite: false,
        side: THREE.DoubleSide,
        metalness: 0,
        roughness: 0.16,
        envMapIntensity: 0.78,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -2,
      });
      if (this.surfaceRain) {
        for (const key of ['paintMat','solidPaintMat','wingSolidMat','fwMainMat','fwFlap2Mat','fwFlap3Mat','rwFlapMat','secMat','accentMat']) {
          this[key] = this.surfaceRain.coat(this[key]);
        }
      }
      this._applyPaintCoat(liv);
      const fabricNorm = getFabricNormalMap();
      this.gloveMat = new THREE.MeshStandardMaterial({
        // (plain: a striped cloth picture showed on the hand as ridges)
        normalMap: fabricNorm,
        normalScale: new THREE.Vector2(0.3, 0.3),
        color: 0x23262c, // gloves are always black
        roughness: 0.83,
        metalness: 0.0,
        envMapIntensity: 0.42,
      });
      this.gloveAccentMat = new THREE.MeshStandardMaterial({
        color: 0x4a4f58, // grey trim
        roughness: 0.90,
        metalness: 0.0,
        envMapIntensity: 0.25,
      });
      this.sleeveMat = new THREE.MeshStandardMaterial({
        map: getRaceSuitSleeveTexture(),
        normalMap: fabricNorm,
        normalScale: new THREE.Vector2(0.18, 0.18), // (stronger, the weave shimmered in rings on the round body)
        color: 0xffffff,
        roughness: 0.90,
        metalness: 0.0,
        envMapIntensity: 0.24,
      });
    }

    // Deep satin-matte Pirelli F1 slick rubber with scrubbed contact-patch roughness & micro-grain bump!
    this.tireMat = this.isGhost
      ? this.paintMat
      : new THREE.MeshPhysicalMaterial({
          ...treadFor('soft'),
          color: 0xe6e8ec,
          roughness: 1.0,
          metalness: 0,
          clearcoat: 0.08,
          clearcoatRoughness: 0.55,
          envMapIntensity: 0.42,
          side: THREE.DoubleSide,
        });

    this.rimMat = this.isGhost
      ? this.paintMat
      : new THREE.MeshStandardMaterial({
          color: 0x3b4351,
          metalness: 0.92,
          roughness: 0.19,
          envMapIntensity: 1.65,
          side: THREE.DoubleSide,
        });

    this.sidewallMat = this.isGhost
      ? this.paintMat
      : new THREE.MeshStandardMaterial({
          map: getTireSidewallTexture(COMPOUND_HEX.soft),
          transparent: true,
          opacity: 1.0,
          alphaTest: 0.04,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          roughness: 0.72,
          metalness: 0.02,
          envMapIntensity: 0.45,
          side: THREE.FrontSide,
        });

    this.sidewallBlurMat = this.isGhost
      ? null
      : new THREE.MeshStandardMaterial({
          map: getTireSidewallBlurTexture(COMPOUND_HEX.soft),
          transparent: true,
          opacity: 0.0,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          roughness: 0.68,
          metalness: 0.02,
          envMapIntensity: 0.45,
          side: THREE.FrontSide,
        });

    this.rainLightMat = new THREE.MeshStandardMaterial({
      color: 0xff1e2a,
      emissive: 0xff1828,
      emissiveIntensity: 1.8,
    });

    this.wheelNodes = [];
    this.suspLinks = [];
    this.brakeDiscMats = [];
    this.drsFlap = null;
    this.frontFlap2 = null;
    this.frontFlap3 = null;
    this.tCamPod = null;
    this.airboxRimGroup = null;
    this.helmetGrp = null;
    this._hBasePos = new THREE.Vector3(0, 0.703, 0.14); // raised 35 mm: helmet crown now sits just under the halo hoop, as in a real car
    // Where the driver's eyes are (behind the upper half of the visor), as height above the road and distance ahead of
    // the car origin. The COCKPIT camera sits exactly here, so it always follows the helmet if the seat is ever moved.
    this.driverEye = { up: VISUAL_RIDE_LIFT + this._hBasePos.y + 0.035, fwd: CHASSIS_SHIFT_Z + this._hBasePos.z + 0.095 };
    this.driverGloves = [];
    this._hRoll = 0;
    this._hYaw = 0;
    this._hPitch = 0;
    this._hX = 0;
    this._hZ = 0;
    this._hYawVel = 0;
    this._hRollVel = 0;
    this._hPitchVel = 0;
    this._lastSyncTime = null;
    this.wheelTravel = new WheelTravel();
    this._wheelDispY = this.wheelTravel.y;
    this.roadWarp = 0;
    this._tmpUp = new THREE.Vector3(0, 1, 0);
    this._tmpDir = new THREE.Vector3();
    this._tmpOuter = new THREE.Vector3();
    this._tmpWrist = new THREE.Vector3();
    this._tmpElbow = new THREE.Vector3();
    this._tmpBend = new THREE.Vector3();
    this._tmpSide = new THREE.Vector3();
    this._tmpMat4 = new THREE.Matrix4();
    this.driverArms = [];
    this.swTiltPivot = null;
    this.steeringWheelSpin = null;

    this._buildContactAO();
    this._buildSculptedBody();
    this._buildSweptWings();
    this._buildCockpitHaloAndDriver();
    this._buildSuspension();
    this._buildWheels();

    // Failsafe for ghost hologram: enforce uniform translucent blue paintMat on EVERY mesh (diffuser, rain lights, knobs, brake discs, etc.)
    if (this.isGhost) {
      const disposed = new Set();
      this.root.traverse((obj) => {
        if (!obj.isMesh) return;
        obj.castShadow = false;
        obj.receiveShadow = false;
        const prevMats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mt of prevMats) {
          if (mt && mt !== this.paintMat && !disposed.has(mt)) {
            disposed.add(mt);
            mt.dispose?.();
          }
        }
        obj.material = this.paintMat;
      });
    }

    // Pre-aim suspension wishbones to the visual lifted & raked chassis stance BEFORE static batching
    // so AI rivals' batched wishbone arms also seat dead-center inside their wheel hubs!
    this.chassis.position.y = VISUAL_RIDE_LIFT;
    this.chassis.rotation.x = VISUAL_RAKE_RAD;
    this.updateSuspensionLinks(VISUAL_RIDE_LIFT, VISUAL_RAKE_RAD, 0);

    // Lossless static draw-call batching: merges non-animated car meshes sharing the same material & shadow flags!
    // Ghost: 143 -> 1 draw call; AI rivals: ~170 -> ~24 each; Player: ~256 -> ~90 (zero visual change!)
    this._batchStaticSubtrees();
    // Paint meshes are in chassis coordinates. Bake after merging so attribute
    // differences never split the body batch or change decal projection.
    this.paintMat.vertexColors = true;
    for (const mesh of this.chassis.children) {
      if (mesh.material === this.paintMat) bakeBodyContacts(mesh.geometry);
    }
    this._buildDistanceDetail();
  }

  /** Soften downward aero squat visually (0.55x) while keeping 100% of positive kerb lift intact */
  getVisualHeave(rawHeave = 0) {
    return rawHeave < 0 ? rawHeave * 0.55 : rawHeave;
  }

  /**
   * Sets the height of the four wheels: their own travel, plus the twist of the road under the car (`warp`, see
   * TrackSpline.seatCar), so all four stay on the ground where a steep road turns tightly.
   */
  placeWheels(warp = 0) {
    this.roadWarp = Math.max(-0.09, Math.min(0.09, warp || 0));
    for (let i = 0; i < 4; i++) {
      const node = this.wheelNodes[i];
      if (node) node.steerPivot.position.y = node.baseY + this._wheelDispY[i] + WARP_SIGN[i] * this.roadWarp;
    }
  }

  /** Re-aim all 18 double-wishbone & pushrod arms from lifted/raked chassis inner mounts to wheel uprights */
  updateSuspensionLinks(chassisY, chassisRotX, chassisRotZ) {
    for (let li = 0; li < this.suspLinks.length; li++) {
      const link = this.suspLinks[li];
      const relY =
        (this._wheelDispY[link.wheelIdx] || 0) +
        WARP_SIGN[link.wheelIdx] * this.roadWarp +
        VISUAL_HUB_SHIFT -
        chassisY -
        link.outerBase.x * chassisRotZ +
        link.outerBase.z * chassisRotX;
      this._tmpOuter.set(link.outerBase.x, link.outerBase.y + relY, link.outerBase.z);
      this._tmpDir.subVectors(this._tmpOuter, link.inner);
      const curLen = this._tmpDir.length() || link.restLen;
      link.mesh.position.copy(link.inner).addScaledVector(this._tmpDir, 0.5);
      link.mesh.quaternion.setFromUnitVectors(this._tmpUp, this._tmpDir.multiplyScalar(1 / curLen));
      // Beefier wide-chord flat carbon aerodynamic F1 wishbone fairing (matches Refs 4 & 8 Top view!)
      link.mesh.scale.set(0.34, curLen / link.restLen, 4.10);
    }
  }

  /** The ghost car: the outer shell of the real car (the very same shapes), without cockpit, driver, suspension or
   *  wheel detail. Everything shares one see-through material and is merged into one mesh straight away. */
  _buildGhostSilhouette() {
    const g = getSharedGeos();
    const parts = [];
    const place = new THREE.Object3D();
    const add = (geo, x = 0, y = 0, z = 0, rx = 0) => {
      const part = new THREE.BufferGeometry();
      part.setAttribute('position', geo.attributes.position.clone());
      part.setAttribute('normal', geo.attributes.normal.clone());
      const n = geo.attributes.position.count;
      part.setIndex(geo.index ? geo.index.clone() : new THREE.BufferAttribute(Uint32Array.from({ length: n }, (_, i) => i), 1));
      place.position.set(x, y, z);
      place.rotation.set(rx, 0, 0);
      place.updateMatrix();
      part.applyMatrix4(place.matrix);
      parts.push(part);
    };
    const body = CHASSIS_SHIFT_Z; // the body sits slightly behind the wheels' own origin
    for (const k of ['fuselage', 'floor', 'bargeboardL', 'bargeboardR', 'finBlade', 'rearDeck', 'fwMain', 'fwEndplateL',
      'fwEndplateR', 'fwFootplateL', 'fwFootplateR', 'rwMain', 'rwEndplateL', 'rwEndplateR']) add(g[k], 0, 0, body);
    add(g.fwFlap2, 0, FRONT_WING.flap2Hinge.y, FRONT_WING.flap2Hinge.z + body, FRONT_WING.flap2Hinge.rest);
    add(g.fwFlap3, 0, FRONT_WING.flap3Hinge.y, FRONT_WING.flap3Hinge.z + body, FRONT_WING.flap3Hinge.rest);
    for (const k of ['rwMidFlap', 'rwTopFlap']) add(g[k], 0, REAR_WING.flapHinge.y, REAR_WING.flapHinge.z + body);
    add(g.halo, 0, 0.0145, 0.034 + body, -0.04);
    const helmet = new THREE.SphereGeometry(0.135, 12, 8);
    add(helmet, 0, 0.703, 0.14 + body);
    helmet.dispose();
    for (const s of [1, -1]) {
      add(g.frontTire, s * FRONT_TYRE.x, 0.376, 1.68);
      add(g.rearTire, s * REAR_TYRE.x, 0.376, -1.92);
    }
    const merged = mergeGeometries(parts, false);
    for (const part of parts) part.dispose();
    merged.computeBoundingSphere();
    merged.computeBoundingBox();
    this.root.add(new THREE.Mesh(merged, this.paintMat));
  }

  _batchStaticSubtrees() {
    this.root.updateMatrixWorld(true);

    // Helper to batch static meshes inside any parent container while keeping dynamic subtrees untouched
    const mutableMats = new Set([
      this.paintMat, this.solidPaintMat, this.wingSolidMat,
      this.secMat, this.rwFlapMat, this.fwMainMat, this.fwFlap2Mat, this.fwFlap3Mat,
      this.accentMat, this.wheelCoverMat, this.wheelRingMat,
      this.carbonMat, this.finNumMat, this.gloveMat, this.gloveAccentMat,
      this.sleeveMat, this.tireMat, this.rimMat, this.sidewallMat,
      this.sidewallBlurMat, this.rainLightMat, this.helmetMat, this.helmetVentMat, ...(this.brakeDiscMats || []),
    ].filter(Boolean));

    const batchContainer = (container, excludedRoots = [], cullMicroShadows = false) => {
      if (!container) return;
      container.updateMatrixWorld(true);
      const excluded = new Set();
      for (const r of excludedRoots) {
        if (!r) continue;
        r.traverse((n) => excluded.add(n));
      }

      const invParent = new THREE.Matrix4().copy(container.matrixWorld).invert();
      const relMat = new THREE.Matrix4();
      const groups = new Map();
      const anonMatPool = new Map();

      const meshes = [];
      container.traverse((obj) => {
        if (!obj.isMesh || obj.isInstancedMesh || obj.isSkinnedMesh) return;
        if (excluded.has(obj)) return;
        if (!obj.material || Array.isArray(obj.material)) return;
        if (!obj.geometry?.attributes?.position || obj.geometry.attributes.position.count === 0) return;
        if (obj.matrixWorld.determinant() <= 1e-8) return;
        meshes.push(obj);
      });

      for (let i = 0; i < meshes.length; i++) {
        const obj = meshes[i];
        let mat = obj.material;
        // Deduplicate identical anonymous untextured solid-color materials (e.g. steering knobs & black recess trims)
        if (!mutableMats.has(mat) && !mat.map && !mat.normalMap && !mat.roughnessMap && !mat.metalnessMap && !mat.emissiveMap && !mat.alphaMap) {
          const mSig = plainMaterialSignature(mat);
          if (anonMatPool.has(mSig)) {
            mat = anonMatPool.get(mSig);
          } else {
            anonMatPool.set(mSig, mat);
          }
        }

        const g = obj.geometry;
        const attrSig = Object.keys(g.attributes).sort().map((n) => `${n}:${g.attributes[n].itemSize}`).join(',');
        const key = `${mat.uuid}|${obj.castShadow ? 1 : 0}|${obj.receiveShadow ? 1 : 0}|${obj.renderOrder}|${attrSig}`;
        let list = groups.get(key);
        if (!list) {
          list = { mat, items: [] };
          groups.set(key, list);
        }
        list.items.push(obj);
      }

      const box = new THREE.Box3();
      const size = new THREE.Vector3();
      for (const { mat, items } of groups.values()) {
        if (items.length < 2) {
          if (cullMicroShadows && items[0].castShadow) {
            items[0].geometry.computeBoundingBox();
            box.copy(items[0].geometry.boundingBox).applyMatrix4(items[0].matrixWorld);
            box.getSize(size);
            if (Math.max(size.x, size.y, size.z) < 0.14) items[0].castShadow = false;
          }
          continue;
        }
        const baked = [];
        let ok = true;
        for (let i = 0; i < items.length; i++) {
          const m = items[i];
          // Keep every part indexed (shared corners stored once). The parts used to be unrolled to three separate
          // corners per triangle before merging, which made the graphics card process three to six times as many
          // points for exactly the same picture.
          const cloned = m.geometry.clone();
          if (!cloned.index) {
            const cnt = cloned.attributes.position.count;
            const seq = cnt > 65535 ? new Uint32Array(cnt) : new Uint16Array(cnt);
            for (let q = 0; q < cnt; q++) seq[q] = q;
            cloned.setIndex(new THREE.BufferAttribute(seq, 1));
          }
          cloned.morphAttributes = {};
          relMat.multiplyMatrices(invParent, m.matrixWorld);
          cloned.applyMatrix4(relMat);
          if (!cloned.attributes.position) {
            ok = false;
            cloned.dispose();
            break;
          }
          baked.push(cloned);
        }
        if (ok && baked.length >= 2) {
          const merged = mergeGeometries(baked, false);
          if (merged) {
            merged.computeBoundingSphere();
            merged.computeBoundingBox();
            const ref = items[0];
            const batchMesh = new THREE.Mesh(merged, mat);
            batchMesh.castShadow = ref.castShadow;
            if (cullMicroShadows && batchMesh.castShadow) {
              merged.boundingBox.getSize(size);
              if (Math.max(size.x, size.y, size.z) < 0.14) batchMesh.castShadow = false;
            }
            batchMesh.receiveShadow = ref.receiveShadow;
            batchMesh.renderOrder = ref.renderOrder;
            container.add(batchMesh);
            for (let i = 0; i < items.length; i++) {
              items[i].parent?.remove(items[i]);
            }
          }
        }
        for (let i = 0; i < baked.length; i++) baked[i].dispose();
      }
    };

    if (this.isAI) {
      // AI rivals only articulate Active Aero flaps (drsFlap, frontFlap2, frontFlap3) and wheel nodes!
      // The helmet group stays out of the merge: once the sculpted shell has loaded, the simple stand-in helmet is
      // hidden as one group (merged into the body it could not be hidden and would poke through the shell).
      const aiDynamic = [this.drsFlap, this.frontFlap2, this.frontFlap3, this.helmetGrp];
      this._foldRivalFittings(this.chassis, aiDynamic, mutableMats);
      batchContainer(this.chassis, aiDynamic, true);
      this._skinWheels(mutableMats, true);
    } else {
      // Player car preserves every articulated node: Active Aero flaps, T-Cam pod, spring-damper helmet,
      // steering wheel + LEDs/LCD, IK driver arms & all 18 dynamic carbon double-wishbone/pushrod links!
      const playerDynamic = [
        this.drsFlap,
        this.frontFlap2,
        this.frontFlap3,
        this.tCamPod,
        this.airboxRimGroup,
        this.helmetGrp,
        this.driverVisGroup,
        this.swTiltPivot,
        this.steeringWheelSpin,
        ...(this.suspLinks || []).map((l) => l.mesh),
        ...(this.driverArms || []).flatMap((a) => [a.armMesh, a.wristAnchor, a.mesh, a.paddle].filter(Boolean)),
      ];
      batchContainer(this.chassis, playerDynamic, false);
      this._skinWheels(mutableMats, false);
    }
  }

  /**
   * Rival cars only. Small plain-coloured fittings (dark trim, brackets, fasteners) each had a material of their own,
   * so each was a separate draw. Here they all take ONE material shared by every rival, with the part's colour stored
   * in its corners; the merge that follows then makes one part of them. They lose their individual shine, which
   * cannot be told on a car that is not the player's. Glossy lacquered parts (the halo), textured, glowing and
   * see-through parts are left alone.
   */
  _foldRivalFittings(container, excludedRoots, mutableMats) {
    const excluded = new Set();
    for (const r of excludedRoots) r?.traverse((n) => excluded.add(n));
    const trim = getRivalTrimMaterial();
    // parts of one material that differ only in whether they cast a shadow could not merge either: small ones follow
    // the material's largest part
    const lead = new Map();
    const triCount = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;
    container.traverse((o) => {
      if (!o.isMesh || excluded.has(o) || Array.isArray(o.material) || !o.geometry?.attributes?.position) return;
      const t = triCount(o.geometry);
      const cur = lead.get(o.material);
      if (!cur || t > cur.t) lead.set(o.material, { t, cast: o.castShadow, recv: o.receiveShadow });
    });
    container.traverse((o) => {
      if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || excluded.has(o) || Array.isArray(o.material)) return;
      const g = o.geometry;
      const pos = g?.attributes?.position;
      if (!pos || pos.count === 0 || pos.isInterleavedBufferAttribute) return;
      for (let p = o; p && p !== container; p = p.parent) if (!p.visible) return;
      const m = o.material;
      if (isPlainFitting(m, mutableMats) && triCount(g) <= 2000) {
        o.geometry = tintedCopy(g, m.color);
        o.material = trim;
        o.castShadow = false;
        o.receiveShadow = true;
        return;
      }
      const ld = lead.get(m);
      if (ld && !m.transparent && triCount(g) < 500 && ld.t >= 1000 && (m === this.carbonMat || m === this.solidPaintMat)) {
        o.castShadow = ld.cast;
        o.receiveShadow = ld.recv;
      }
    });
  }

  /**
   * A car's four wheels were 44 separate parts to draw (11 each). Here every part of the four wheels that shares a
   * material becomes ONE part, and each corner of it remembers which wheel pivot it belongs to (the steering pivot
   * or the spinning one), so the wheels still steer, spin and ride the bumps on their own exactly as before. The
   * pivots themselves stay where they were and the game goes on turning them.
   * - A rival (forRival): small plain fittings (rim barrel, hub, nut, caliper, brake duct) also share the rivals'
   *   trim material, and the four discs share one material. 44 draws become 7.
   * - The player's car: every part keeps its own material, so nothing looks different, and each brake disc still
   *   glows by its own temperature. 44 draws become 14.
   */
  _skinWheels(mutableMats, forRival) {
    const root = this.root;
    root.updateMatrixWorld(true);
    const bones = [];
    for (const wn of this.wheelNodes) bones.push(wn.steerPivot, wn.spinPivot);
    const boneIndex = new Map(bones.map((b, i) => [b, i]));
    const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const rel = new THREE.Matrix4();
    const trim = getRivalTrimMaterial();
    const carbonTint = new THREE.Color(0x14171c);
    const groups = new Map();
    const unnamed = new Map(); // one hub and one nut material was made per wheel: identical ones count as one
    for (const wn of this.wheelNodes) {
      wn.steerPivot.traverse((o) => {
        if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || Array.isArray(o.material)) return;
        const pos = o.geometry?.attributes?.position;
        if (!pos || pos.count === 0 || pos.isInterleavedBufferAttribute) return;
        if (o.matrixWorld.determinant() <= 1e-8) return;
        for (let q = o; q && q !== root; q = q.parent) if (!q.visible) return;
        let owner = o.parent;
        while (owner && !boneIndex.has(owner)) owner = owner.parent;
        if (!owner) return;
        let mat = o.material;
        let tint = null;
        if (forRival) {
          if (mat === this.carbonMat) { tint = carbonTint; mat = trim; }
          else if (mat === this.rimMat || isPlainFitting(mat, mutableMats)) { tint = mat.color; mat = trim; }
        } else if (!mutableMats.has(mat) && !mat.map && !mat.normalMap && !mat.roughnessMap && !mat.metalnessMap && !mat.emissiveMap && !mat.alphaMap) {
          const sig = plainMaterialSignature(mat);
          if (unnamed.has(sig)) mat = unnamed.get(sig); else unnamed.set(sig, mat);
        }
        const cast = mat === trim ? false : o.castShadow;
        const recv = mat === trim ? true : o.receiveShadow;
        const key = `${mat.uuid}|${cast ? 1 : 0}|${recv ? 1 : 0}|${o.renderOrder}`;
        let grp = groups.get(key);
        if (!grp) groups.set(key, grp = { mat, cast, recv, order: o.renderOrder, items: [] });
        grp.items.push({ o, bone: boneIndex.get(owner), tint });
      });
    }
    if (!groups.size) return;

    const skeleton = new THREE.Skeleton(bones); // the pivots as they stand now are the rest pose
    this._wheelSkins = [];
    for (const grp of groups.values()) {
      // attributes every part of the group has; the trim only needs shape and colour
      let common = null;
      for (const it of grp.items) {
        const a = it.o.geometry.attributes;
        const names = Object.keys(a).filter((n) => n !== 'skinIndex' && n !== 'skinWeight');
        common = common ? common.filter((n) => names.includes(n) && a[n].itemSize === grp.items[0].o.geometry.attributes[n].itemSize) : names;
      }
      if (grp.mat === trim) common = common.filter((n) => n === 'position' || n === 'normal');
      const parts = [];
      for (const it of grp.items) {
        const src = it.o.geometry;
        const c = new THREE.BufferGeometry();
        for (const n of common) c.setAttribute(n, src.attributes[n].clone());
        const cnt = c.attributes.position.count;
        if (src.index) {
          c.setIndex(src.index.clone());
        } else {
          const seq = cnt > 65535 ? new Uint32Array(cnt) : new Uint16Array(cnt);
          for (let q = 0; q < cnt; q++) seq[q] = q;
          c.setIndex(new THREE.BufferAttribute(seq, 1));
        }
        if (!c.attributes.normal) c.computeVertexNormals();
        rel.multiplyMatrices(invRoot, it.o.matrixWorld);
        c.applyMatrix4(rel);
        const si = new Uint16Array(cnt * 4);
        const sw = new Float32Array(cnt * 4);
        for (let k = 0; k < cnt; k++) { si[k * 4] = it.bone; sw[k * 4] = 1; }
        c.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
        c.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
        if (grp.mat === trim) {
          const col = new Float32Array(cnt * 3);
          for (let k = 0; k < cnt; k++) { col[k * 3] = it.tint.r; col[k * 3 + 1] = it.tint.g; col[k * 3 + 2] = it.tint.b; }
          c.setAttribute('color', new THREE.BufferAttribute(col, 3));
        }
        parts.push(c);
      }
      const merged = parts.length > 1 ? mergeGeometries(parts, false) : parts[0];
      if (!merged) { for (const c of parts) c.dispose(); continue; }
      if (parts.length > 1) for (const c of parts) c.dispose();
      merged.computeBoundingSphere();
      merged.computeBoundingBox();
      if (!forRival && grp.mat === this.tireMat) {
        this.tireFinish = new TireFinish(merged);
        grp.mat.vertexColors = true;
      }
      const skin = new THREE.SkinnedMesh(merged, grp.mat);
      skin.name = 'wheels';
      skin.castShadow = grp.cast;
      skin.receiveShadow = grp.recv;
      skin.renderOrder = grp.order;
      root.add(skin);
      skin.updateMatrixWorld(true);
      skin.bind(skeleton, skin.matrixWorld);
      // where the part can be, for deciding whether it is in the picture: its rest shape plus room for wheel travel
      // (left to itself the library would work this out corner by corner on the first frame)
      skin.boundingSphere = merged.boundingSphere.clone();
      skin.boundingSphere.radius += 0.2;
      skin.boundingBox = merged.boundingBox.clone().expandByScalar(0.2);
      for (const it of grp.items) it.o.parent?.remove(it.o);
      this._wheelSkins.push(skin);
    }
    if (forRival) this.sharedBrakeDisc = true;
  }

  /**
   * Rival cars only. Every heavy part of the car gets a second, lighter triangle list over the SAME points (so the
   * outline is made of real points of the full model), and the car switches between the two by how big it is in the
   * picture being drawn: full model when the car is close, light one when it is small - far away, or in the mirrors.
   * Call after the static parts have been merged.
   */
  _buildDistanceDetail() {
    if (!this.isAI || this.isGhost) return;
    this._detailPairs = [];
    this._detailLite = false;
    this.forceDetail = null; // 'full' | 'lite' | null (automatic); used by the car studio to inspect either model
    const hook = new THREE.LOD();
    hook.name = 'detail-switch';
    const here = new THREE.Vector3(), eye = new THREE.Vector3();
    hook.update = (camera) => {
      if (!this._detailPairs.length) return;
      let lite;
      if (this.forceDetail) {
        lite = this.forceDetail === 'lite';
      } else {
        here.setFromMatrixPosition(this.root.matrixWorld);
        eye.setFromMatrixPosition(camera.matrixWorld);
        const zoom = camera.zoom || 1;
        const viewH = camera.isOrthographicCamera
          ? (camera.top - camera.bottom) / zoom
          : 2 * here.distanceTo(eye) * Math.tan((camera.fov || 50) * Math.PI / 360) / zoom;
        // the car's 2 m width as a share of the picture height (a small picture, like the mirrors, counts as less)
        const share = (2.0 / Math.max(viewH, 1e-3)) * (camera.userData.detailScale ?? 1);
        // light model until the car is wider than about a third of the picture height (closer than ~5 m in the race views)
        lite = this._detailLite ? share < 0.34 : share < 0.30;
      }
      if (lite === this._detailLite) return;
      this._detailLite = lite;
      for (const pr of this._detailPairs) pr.mesh.geometry = lite ? pr.lite : pr.full;
    };
    // the switch must be met before the car's parts when a picture is drawn: put it first among the children
    this.root.add(hook);
    this.root.children.unshift(this.root.children.pop());

    MeshoptSimplifier.ready.then(() => {
      this.root.updateWorldMatrix(true, true);
      this.root.traverse((o) => {
        if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(o.material)) return;
        const g = o.userData.whole ?? o.geometry; // the car may already be damaged by the time this runs
        const pos = g?.attributes?.position;
        if (!pos || !g.index || g.index.count < 3000 * 3 || pos.isInterleavedBufferAttribute) return;
        const lite = makeLiteGeometry(g);
        if (lite) this._detailPairs.push({ mesh: o, full: g, lite, wholeFull: g, wholeLite: lite });
      });
      if (this._brokenKey) this._showBroken();
    }).catch(() => {});
  }

  /**
   * Shows the damage of damage.js on the car: missing pieces of wing and bent wheels. The wings are merged with other
   * parts of the car, so a missing piece is left out of the list of triangles to draw. That costs no extra draws, and
   * every car with the same damage shares the same list.
   */
  setDamage(parts) {
    const gone = (v) => (v >= WING_GONE ? 2 : v >= WING_END_GONE ? 1 : 0);
    const key = `${gone(parts.wingL)}${gone(parts.wingR)}${gone(parts.rear)}`;
    if (key !== (this._brokenKey || '000')) {
      this._brokenKey = key === '000' ? '' : key;
      this._showBroken();
    }
    // A bent arm leaves the wheel leaning in at the top and pointing a little outwards
    [parts.fl, parts.fr, parts.rl, parts.rr].forEach((bent, i) => {
      const node = this.wheelNodes[i];
      if (!node) return;
      if (node.soundCamber === undefined) node.soundCamber = node.baseCamber;
      node.toe = node.sideSign * 0.10 * bent;
      node.baseCamber = node.soundCamber + 0.15 * bent;
      node.steerPivot.rotation.z = node.sideSign * node.baseCamber;
      if (!node.isFront) node.steerPivot.rotation.y = node.toe;
    });
  }

  /** Points wheel `i` along the steering angle (+ right), as far as its suspension still holds it straight. */
  steerWheel(i, angle) {
    const node = this.wheelNodes[i];
    node.steerPivot.rotation.y = -angle + (node.toe || 0);
  }

  _showBroken() {
    const key = this._brokenKey;
    if (this.drsFlap) this.drsFlap.visible = !key || key[2] === '0';
    this.root.updateWorldMatrix(true, true);
    const toCar = new THREE.Matrix4().copy(this.chassis.matrixWorld).invert();
    const at = new THREE.Matrix4();
    this.chassis.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(o.material)) return;
      const pair = this._detailPairs?.find((p) => p.mesh === o);
      const whole = o.userData.whole ?? (pair ? pair.wholeFull : o.geometry);
      const pos = whole?.attributes?.position;
      if (!pos || pos.isInterleavedBufferAttribute) return;
      o.userData.whole = whole;
      at.multiplyMatrices(toCar, o.matrixWorld);
      const broken = key ? withoutBrokenParts(whole, key, at) : whole;
      if (pair) {
        pair.full = broken;
        pair.lite = key ? withoutBrokenParts(pair.wholeLite, key, at) : pair.wholeLite;
        o.geometry = this._detailLite ? pair.lite : pair.full;
      } else {
        o.geometry = broken;
      }
    });
  }

  _shadow(mesh) {
    if (!this.isGhost) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
    return mesh;
  }

  _buildContactAO() {
    if (this.isGhost || !this.carAoMap) return;
    // Ultra-low dense silhouette contact shadow glued right onto the asphalt (eliminates floating!)
    const aoMat = new THREE.MeshBasicMaterial({
      map: this.carAoMap,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });
    const bodyAo = new THREE.Mesh(new THREE.PlaneGeometry(2.68, 5.92), aoMat);
    bodyAo.rotation.x = -Math.PI * 0.5;
    bodyAo.position.set(0, 0.011, 0.15);
    bodyAo.renderOrder = 2;
    this.root.add(bodyAo);

    const wheelAoMat = new THREE.MeshBasicMaterial({
      map: getWheelAoTexture(),
      transparent: true,
      opacity: 0.99,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
    });
    const wheelCoords = [
      [ FRONT_TYRE.x,  1.68, 0.62, 0.96],
      [-FRONT_TYRE.x,  1.68, 0.62, 0.96],
      [ REAR_TYRE.x, -1.92, 0.76, 1.04],
      [-REAR_TYRE.x, -1.92, 0.76, 1.04],
    ];
    // one part for all four (they never move relative to the car): one draw instead of four
    const quads = wheelCoords.map(([wx, wz, sx, sz]) => {
      const q = new THREE.PlaneGeometry(sx, sz);
      q.rotateX(-Math.PI * 0.5);
      q.translate(wx, 0.013, wz);
      return q;
    });
    const wAo = new THREE.Mesh(mergeGeometries(quads, false), wheelAoMat);
    for (const q of quads) q.dispose();
    wAo.renderOrder = 2;
    this.root.add(wAo);
  }

  _buildSculptedBody() {
    const deepDuctMat = this.isGhost
      ? this.paintMat
      : new THREE.MeshStandardMaterial({
          color: 0x030508,
          roughness: 0.98,
          metalness: 0.02,
          envMapIntensity: 0.02,
          side: THREE.DoubleSide,
        });

    // 1. FIA 2026 Flat Carbon Floor + Single Sculpted Sweeping In-Wash Bargeboard & Floor-Edge Scroll!
    const floor = this._shadow(new THREE.Mesh(this.geos.floor, this.carbonMat)); // plate, plank and the strips under the boards
    this.chassis.add(floor);

    for (const s of [-1, 1]) {
      // Wheel-wake board: a tall plate curving in from behind the front tyre to the floor's edge
      const bb = this._shadow(new THREE.Mesh(s > 0 ? this.geos.bargeboardL : this.geos.bargeboardR, this.carbonMat));
      this.chassis.add(bb);
    }

    // Low deck between the rear wheels, under the rear wing
    this.chassis.add(this._shadow(new THREE.Mesh(this.geos.rearDeck, this.carbonMat)));

    // Recessed Rear Diffuser neatly tucked ahead of the rear crash structure
    const diffTop = this._shadow(new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.024, 0.36), this.carbonMat));
    diffTop.position.set(0, 0.165, -1.94);
    diffTop.rotation.x = 0.24;
    this.chassis.add(diffTop);

    if (!this.isGhost) {
      const diffBack = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.18, 0.20), deepDuctMat);
      diffBack.position.set(0, 0.115, -1.86);
      this.chassis.add(diffBack);
    }

    const diffBase = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.018, 0.36), deepDuctMat);
    diffBase.position.set(0, 0.040, -1.94);
    this.chassis.add(diffBase);

    this.chassis.add(this._shadow(new THREE.Mesh(this.geos.diffStrakes, this.carbonMat)));

    // 2. SINGLE CONTINUOUS UNIFIED FIA 2026 BODY SHELL!
    // Wide Flat-Deck Nose -> Smooth U-Cockpit -> 38° Rear-Swept Teardrop Sidepods -> Flat-Sided Engine Cover -> Blunt Tail!
    const fuselage = this._shadow(new THREE.Mesh(this.geos.fuselage, this.paintMat));
    this.chassis.add(fuselage);

    // The thin blade that carries the fin's line on towards the rear wing
    this.chassis.add(this._shadow(new THREE.Mesh(this.geos.finBlade, this.paintMat)));

    // Race number (roundel on the FIA car) on each side of the engine cover
    if (this.finNumMat) {
      const decals = new THREE.Mesh(this.geos.bodyDecals, this.finNumMat);
      decals.receiveShadow = true;
      this.chassis.add(decals);
    }

    // Cameras are always plain black, whatever the car's colour (the owner's choice).
    const camBlackMat = this.isGhost
      ? this.paintMat
      : new THREE.MeshStandardMaterial({ color: 0x08090b, roughness: 0.42, metalness: 0.1, envMapIntensity: 0.5 });

    // Nose cameras, after a picture of a real car: a stubby little wing standing out of each side of the nose, cut
    // off square at its end (no rounded tip), well below the nose's deck. (Pill shapes looked nothing like it.)
    for (const s of [-1, 1]) {
      // (short and full, as in a technical drawing of a real nose: it stands about 9 cm out of the nose's side, and
      // its flat end is a plump teardrop, round at the front)
      const camWing = this._shadow(new THREE.Mesh(cameraWingGeometry(0.170, 0.150, 0.058), camBlackMat));
      camWing.position.set(s * 0.165, 0.450, 2.150); // (the nose is 31 cm wide here: the stub ends at 0.25)
      this.chassis.add(camWing);
    }

    // 2b. FLUSH Narrow Thin-Walled Horseshoe/Inverted-U Hollow Airbox Intake (pulled cleanly onto roll hoop!)
    // (the airbox shell is part of the body now; an empty part would still cost a draw every frame)
    if (this.geos.airboxOuter.attributes.position?.count > 0) {
      this.chassis.add(this._shadow(new THREE.Mesh(this.geos.airboxOuter, this.solidPaintMat)));
    }

    const airboxLip = this._shadow(new THREE.Mesh(this.geos.airboxLip, this.solidPaintMat));
    this.chassis.add(airboxLip);

    const intakeVoidMat = this.isGhost
      ? this.paintMat
      : new THREE.MeshBasicMaterial({ color: 0x020306, side: THREE.DoubleSide });

    if (!this.isGhost) {
      const airboxDuct = new THREE.Mesh(this.geos.airboxDuct, intakeVoidMat);
      this.chassis.add(airboxDuct);
    }

    // Delicate slim inverted-V internal carbon roll-hoop divider vanes tucked strictly INSIDE the pitch-black airbox mouth!
    for (const s of [-1, 1]) {
      // (dark, and from the mouth's floor up into its roof: as short grey slats they hung in the middle of the opening)
      const divider = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.290, 0.036), this.intakeBarMat || (this.intakeBarMat = new THREE.MeshStandardMaterial({ color: 0x040506, roughness: 0.85, metalness: 0.0, envMapIntensity: 0.15 })));
      divider.position.set(s * 0.034, 0.925, -0.330);
      divider.rotation.z = s * -0.14;
      this.chassis.add(divider);
    }

    // Single asymmetric left-side (+X) roll-hoop broadcast camera/sensor pod tucked at lower-left corner of airbox (Refs 1, 2, 3, 8!)
    const shCamGeo = new THREE.BoxGeometry(0.050, 0.026, 0.070);
    const shCam = this._shadow(new THREE.Mesh(shCamGeo, this.carbonMat));
    shCam.position.set(0.118, 0.800, -0.370);
    // (not added to the car: it read as a block stuck on the side of the airbox, and merely hiding it was not
    // enough because static parts are merged regardless of visibility - it ended up floating inside the intake mouth)
    shCam.geometry.dispose();

    const airboxRimGroup = new THREE.Group();
    this.chassis.add(airboxRimGroup);
    this.airboxRimGroup = airboxRimGroup;

    // 3. Seamless Integrated Pitch-Black Sidepod Engine Air Intakes (NO bolt-on cuff, pure dark hollow engine bay!)
    for (const s of [-1, 1]) {
      const inlet = s > 0 ? this.geos.podInletL : this.geos.podInletR;
      // Seamless livery-mapped outer sidepod cowl (exact unifiedBody UV + paintMat -> continuous stripes, zero bolt-on seam!)
      this.chassis.add(this._shadow(new THREE.Mesh(inlet.lip, this.paintMat)));
      if (!this.isGhost) {
        // Pure zero-reflection pitch-black hollow throat going deep into the engine bay!
        this.chassis.add(new THREE.Mesh(inlet.throat, intakeVoidMat));
        this.chassis.add(new THREE.Mesh(inlet.mouthFace, intakeVoidMat));
      }
    }

    // 4. The T camera, after a picture of a real one: a small wing across the car, cut off square at both ends, on
    // a streamlined stalk on top of the roll hoop. Always black. (A round bar with a ball in the middle "looked like
    // pills"; before that it was a flat plate with two boxes.)
    const tCamGrp = new THREE.Group();
    const tStem = this._shadow(new THREE.Mesh(cameraWingGeometry(0.080, 0.090, 0.026), camBlackMat));
    tStem.rotation.z = Math.PI * 0.5;
    tStem.position.set(0, 1.118, -0.330);
    tCamGrp.add(tStem);

    const tBar = this._shadow(new THREE.Mesh(cameraWingGeometry(0.300, 0.115, 0.036), camBlackMat));
    tBar.position.set(0, 1.166, -0.325);
    tCamGrp.add(tBar);
    this.chassis.add(tCamGrp);
    this.tCamPod = tCamGrp;

    // 5. Single Central FIA 2026 Warm Copper/Bronze Exhaust Pipe + Projecting Rear Crash Structure!
    const copperExhMat = this.isGhost
      ? this.paintMat
      : new THREE.MeshPhysicalMaterial({
          color: 0xc89578,
          metalness: 0.92,
          roughness: 0.20,
          iridescence: 0.42,
          iridescenceIOR: 1.6,
          envMapIntensity: 1.55,
        });
    const exhGeo = new THREE.CylinderGeometry(0.064, 0.070, 0.36, 24, 1, true);
    exhGeo.rotateX(Math.PI * 0.5);
    const exhaust = new THREE.Mesh(exhGeo, copperExhMat);
    exhaust.position.set(0, 0.500, -2.18); // exits from the middle of the engine cover's (now taller) end
    this.chassis.add(exhaust);
    const exhRim = new THREE.Mesh(new THREE.TorusGeometry(0.064, 0.0055, 8, 24), copperExhMat);
    exhRim.position.set(0, 0.500, -2.360);
    this.chassis.add(exhRim);
    if (!this.isGhost) {
      const exhInner = new THREE.Mesh(new THREE.CircleGeometry(0.061, 18), deepDuctMat);
      exhInner.rotation.y = Math.PI;
      exhInner.position.set(0, 0.500, -2.12);
      this.chassis.add(exhInner);
      // Dark, soot-coloured lining inside the pipe. The copper pipe is a one-sided open tube, so without this its
      // inside was not drawn at all and you could see straight through its wall.
      const exhLiningGeo = new THREE.CylinderGeometry(0.0535, 0.0590, 0.336, 22, 1, true);
      exhLiningGeo.rotateX(Math.PI * 0.5);
      const exhLining = new THREE.Mesh(
        exhLiningGeo,
        new THREE.MeshStandardMaterial({ color: 0x0b0907, roughness: 0.92, metalness: 0.1, side: THREE.DoubleSide })
      );
      exhLining.position.set(0, 0.500, -2.18);
      this.chassis.add(exhLining);
    }

    // Rear crash structure: a rounded carbon beam that grows out of the gearbox and tapers to a soft-cornered end
    // carrying the rain light (after a picture of a 2026 car the owner sent; it used to be a plain square box).
    const crashBox = this._shadow(new THREE.Mesh(crashStructureGeometry(), this.carbonMat));
    this.chassis.add(crashBox);

    const crashBezel = new THREE.Mesh(new THREE.BoxGeometry(0.086, 0.120, 0.014), deepDuctMat);
    crashBezel.position.set(0, 0.330, -2.653);
    this.chassis.add(crashBezel);

    const rainLight = new THREE.Mesh(this.geos.rainLightOct, this.rainLightMat);
    rainLight.rotation.y = Math.PI;
    rainLight.position.set(0, 0.330, -2.660);
    this.chassis.add(rainLight);
  }

  _buildSweptWings() {
    // Every wing part is built in car coordinates (see refShapeParts.js); only the moving flaps sit on a hinge.
    // 1. Front wing: three swept elements, inner endplates, and an outer footplate carrying a small plate.
    const fwGroup = new THREE.Group();

    const mainPlane = this._shadow(new THREE.Mesh(this.geos.fwMain, this.fwMainMat));
    fwGroup.add(mainPlane);

    const flap2 = this._shadow(new THREE.Mesh(this.geos.fwFlap2, this.fwFlap2Mat));
    flap2.position.set(0, FRONT_WING.flap2Hinge.y, FRONT_WING.flap2Hinge.z);
    flap2.rotation.x = FRONT_WING.flap2Hinge.rest;
    fwGroup.add(flap2);
    this.frontFlap2 = flap2;

    const flap3 = this._shadow(new THREE.Mesh(this.geos.fwFlap3, this.fwFlap3Mat));
    flap3.position.set(0, FRONT_WING.flap3Hinge.y, FRONT_WING.flap3Hinge.z);
    flap3.rotation.x = FRONT_WING.flap3Hinge.rest;
    fwGroup.add(flap3);
    this.frontFlap3 = flap3;

    for (const s of [-1, 1]) {
      const ep = this._shadow(new THREE.Mesh(s > 0 ? this.geos.fwEndplateL : this.geos.fwEndplateR, this.wingSolidMat || this.solidPaintMat));
      fwGroup.add(ep);

      const foot = this._shadow(new THREE.Mesh(s > 0 ? this.geos.fwFootplateL : this.geos.fwFootplateR, this.wingSolidMat || this.solidPaintMat));
      fwGroup.add(foot);

      // Roundel (FIA car) / race number (team cars) on the outer plate
      const badgeGeo = s > 0 ? this.geos.fwBadgeL : this.geos.fwBadgeR;
      if (badgeGeo && this.finNumMat) {
        const badge = new THREE.Mesh(badgeGeo, this.finNumMat);
        badge.receiveShadow = true;
        fwGroup.add(badge);
      }
    }
    this.chassis.add(fwGroup);

    // 2. Rear wing: three elements between endplates that sweep in under the wing to a narrow foot.
    const rwGroup = new THREE.Group();

    // Twin slim pylons rising from the gearbox to the underside of the mainplane
    for (const s of [-1, 1]) {
      const swanCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(s * 0.064, 0.450, -2.050),
        new THREE.Vector3(s * 0.068, 0.600, -2.090),
        new THREE.Vector3(s * 0.070, 0.720, -2.140),
        new THREE.Vector3(s * 0.070, 0.848, -2.180),
      ]);
      const swan = this._shadow(new THREE.Mesh(new THREE.TubeGeometry(swanCurve, 14, 0.016, 8, false), this.carbonMat));
      swan.scale.set(0.50, 1.0, 1.0);
      swan.position.x = s * 0.034; // (the scale above halves x about the centreline)
      rwGroup.add(swan);
    }

    // Cross-beam between the endplates' feet
    const lowerCrossbar = this._shadow(new THREE.Mesh(new THREE.BoxGeometry(0.81, 0.020, 0.120), this.carbonMat));
    lowerCrossbar.position.set(0, 0.486, -2.47);
    rwGroup.add(lowerCrossbar);

    for (const s of [-1, 1]) {
      const rep = this._shadow(new THREE.Mesh(s > 0 ? this.geos.rwEndplateL : this.geos.rwEndplateR, this.wingSolidMat || this.solidPaintMat));
      rwGroup.add(rep);

      // Roundel (FIA car) or race number (team cars) on the outer face of each rear wing endplate
      if (this.finNumMat) {
        const [cz, cy] = DECAL_SLOTS.rearPlate.at;
        const badge = new THREE.Mesh(this.geos.rwBadge, this.finNumMat);
        badge.receiveShadow = true;
        badge.position.set(s * (REAR_WING.endplateX(cy) + 0.0125), cy, cz);
        badge.rotation.y = s * Math.PI * 0.5;
        rwGroup.add(badge);
      }

      // Red rear safety light strip along the endplate's rear edge, following the plate as it sweeps inwards
      const LED_BOTTOM = 0.83, LED_TOP = 0.97, LED_PIECES = 3; // the upright part of the plate, where its rear edge is straight
      const pieceH = (LED_TOP - LED_BOTTOM) / LED_PIECES;
      for (let k = 0; k < LED_PIECES; k++) {
        const y0 = LED_BOTTOM + k * pieceH, y1 = y0 + pieceH;
        const x0 = REAR_WING.endplateX(y0), x1 = REAR_WING.endplateX(y1);
        const piece = new THREE.Mesh(
          new THREE.BoxGeometry(0.010, Math.hypot(pieceH, x1 - x0) * 1.02, 0.012),
          this.rainLightMat
        );
        piece.position.set(s * 0.5 * (x0 + x1), 0.5 * (y0 + y1), REAR_WING.rearEdge - 0.004);
        piece.rotation.z = -s * Math.atan2(x1 - x0, pieceH);
        rwGroup.add(piece);
      }
    }

    const rwMain = this._shadow(new THREE.Mesh(this.geos.rwMain, this.wingSolidMat || this.solidPaintMat));
    rwGroup.add(rwMain);

    // Elements 2 and 3 hinge together (they flatten in straight-line mode)
    const drsPivot = new THREE.Group();
    drsPivot.position.set(0, REAR_WING.flapHinge.y, REAR_WING.flapHinge.z);
    drsPivot.add(this._shadow(new THREE.Mesh(this.geos.rwMidFlap, this.wingSolidMat || this.solidPaintMat)));
    drsPivot.add(this._shadow(new THREE.Mesh(this.geos.rwTopFlap, this.rwFlapMat)));
    rwGroup.add(drsPivot);
    this.drsFlap = drsPivot;

    this.chassis.add(rwGroup);
  }

  _buildCockpitHaloAndDriver() {
    // Authentic deeply recessed dark woven-carbon F1 monocoque survival cell (zero green nose poke-through!)
    const alcantaraMat = this.isGhost
      ? this.paintMat
      : new THREE.MeshStandardMaterial({ color: 0x141820, roughness: 0.96, metalness: 0.03, envMapIntensity: 0.16 });
    const tubCarbonMat = this.isGhost
      ? this.paintMat
      : new THREE.MeshStandardMaterial({
          map: getFineCarbonTexture(),
          color: 0xc2cbd8,
          roughness: 0.88,
          metalness: 0.10,
          envMapIntensity: 0.18,
        });
    const tubDeepMat = this.isGhost
      ? this.paintMat
      // Unlit on purpose. Lit, the slope in front of the steering wheel caught the sky and stood out as a pale shelf with
      // a black block under it; the inside of a cockpit seen from the camera above the helmet is simply dark.
      : new THREE.MeshBasicMaterial({ color: 0x07080b });

    // The inside of the cockpit: one matt black lining over everything the body sinks into the opening (floor, walls and
    // the slope in front of the steering wheel). Always black, whatever the car's colour, and never shiny: as glossy
    // paint it mirrored the sky and read as a grey panel. (A small tinted screen and a trim ring used to float in the
    // opening here; from the driver's seat they were two grey arcs that belonged to nothing.)
    this.chassis.add(new THREE.Mesh(this.geos.cockpitLiner, tubDeepMat));

    // The rolled edge of the opening is part of the painted body (only the inside is black)
    const cockpitRim = this._shadow(new THREE.Mesh(this.geos.cockpitRim, this.solidPaintMat));
    this.chassis.add(cockpitRim);

    const headrest = this._shadow(new THREE.Mesh(this.geos.headrest, alcantaraMat));
    this.chassis.add(headrest);

    // Driver torso, deltoid shoulders, HANS collar & FIA harness inside toggleable driverVisGroup (always visible in-game!)
    const driverVisGroup = new THREE.Group();
    this.chassis.add(driverVisGroup);
    this.driverVisGroup = driverVisGroup;

    if (!this.isGhost) {
      // The driver's body is one smooth skin (driverBody.js): neck, shoulders, chest, hips and thighs.
      driverVisGroup.add(new THREE.Mesh(buildDriverBodyGeometry(), this.sleeveMat));

      if (!this.isAI) {
        // Head-and-neck support (carbon) over the shoulders, the shoulder belts over it running down to the buckle
        // on the belly, and the lap belts out to the hips. All of them lie on the body's own surface.
        const strapMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.85, metalness: 0.04, side: THREE.DoubleSide });
        const buckleMat = new THREE.MeshStandardMaterial({ color: 0xb0bac8, roughness: 0.28, metalness: 0.85 });
        const yokeMat = new THREE.MeshStandardMaterial({ color: 0x15181d, roughness: 0.42, metalness: 0.25, side: THREE.DoubleSide });
        const both = (path) => [path, path.map(([t, x]) => [t, -x])];
        driverVisGroup.add(new THREE.Mesh(buildStrapsGeometry(both([[-0.09, 0.092], [0.08, 0.090], [0.25, 0.084]]), 0.062, 0.004, 14), yokeMat));
        driverVisGroup.add(new THREE.Mesh(buildStrapsGeometry([
          ...both([[-0.09, 0.090], [0.10, 0.088], [0.45, 0.064], [0.79, 0.026]]),
        ], 0.046, 0.009), strapMat));
        // lap belts (slimmer, and no further out than this: there the hip falls away)
        driverVisGroup.add(new THREE.Mesh(buildStrapsGeometry(both([[0.838, 0.030], [0.848, 0.075], [0.858, 0.112]]), 0.034, 0.008, 10), strapMat));
        const buckle = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.032, 0.014, 20), buckleMat);
        buckle.position.copy(bodySurfacePoint(0.83, 0, 0.012));
        buckle.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...CHEST_OUT));
        driverVisGroup.add(buckle);
      }

      const helmetGrp = new THREE.Group();
      helmetGrp.position.copy(this._hBasePos);
      helmetGrp.rotation.order = 'YXZ';

      // Inner natural ~11.5° reclined F1 driver head posture (preserved cleanly under spring-damper G-force rotations!)
      const helmetTilt = new THREE.Group();
      helmetTilt.rotation.x = -0.04; // head level, looking straight ahead (it used to pitch up 11 degrees)
      helmetTilt.scale.setScalar(1.10); // real helmet size: ~27 cm wide, 30 cm tall and long (it read as too small in the car)
      helmetGrp.add(helmetTilt);

      const procHelmetGrp = this.procHelmetGrp = new THREE.Group();
      helmetTilt.add(procHelmetGrp);

      const stlHelmetGrp = this.stlHelmetGrp = new THREE.Group();
      stlHelmetGrp.visible = false;
      helmetTilt.add(stlHelmetGrp);
      this._stlHelmetLoaded = false;

      this.helmetKey = LIVERY_HELMET[this.liveryKey] || 'classic';
      const hMat = this.helmetMat = new THREE.MeshPhysicalMaterial({
        map: getHelmetCrownTexture(this.helmetKey),
        color: 0xffffff,
        roughness: 0.10,
        metalness: 0.18,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        envMapIntensity: 1.45,
      });
      // Sculpted angular Bell HP77-style FIA 8860 F1 helmet (bold chinbar, faceted cheeks, recessed eyeport, rear spoiler!)
      if (this.surfaceRain) this.helmetMat = this.surfaceRain.coat(hMat,true);
      const helmet = this._shadow(new THREE.Mesh(this.geos.helmetGeos.shell, this.helmetMat));
      procHelmetGrp.add(helmet);

      // Recessed wrap-around iridescent mirror polycarbonate visor
      const visorMat = new THREE.MeshPhysicalMaterial({
        color: 0x2a3440, // smoke tint, a shade lighter than the black sun strip above it
        metalness: 0.85,
        roughness: 0.05,
        clearcoat: 1.0,
        iridescence: 0.65,
        iridescenceIOR: 1.5,
        envMapIntensity: 1.9,
        side: THREE.DoubleSide,
      });
      procHelmetGrp.add(new THREE.Mesh(this.geos.helmetGeos.visor, visorMat));

      // Mandatory FIA Zylon protective carbon brow strip above visor
      procHelmetGrp.add(new THREE.Mesh(this.geos.helmetGeos.zylonStrip, this.carbonMat));
      if (this.geos.helmetGeos.visorSeal) procHelmetGrp.add(new THREE.Mesh(this.geos.helmetGeos.visorSeal, alcantaraMat));
      const hAnch = this.geos.helmetGeos.anchors || { vent: [0.035, 0.115, 0.087], pivot: [0.121, 0.02, 0.04], baseFront: 0.12, baseRear: -0.12 };

      // Clear/tinted rear aero spoiler winglet wrapping around rear crown
      const spoilerMat = new THREE.MeshPhysicalMaterial({
        color: 0x162030,
        roughness: 0.12,
        metalness: 0.20,
        clearcoat: 1.0,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
      });
      if (this.geos.helmetGeos.spoiler?.attributes?.position?.count > 0) {
        procHelmetGrp.add(new THREE.Mesh(this.geos.helmetGeos.spoiler, spoilerMat));
      }

      // Small body-coloured (yellow) crown vents and visor pivots, as on the classic helmet
      const helmetVentMat = this.helmetVentMat = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(HELMET_DESIGNS[this.helmetKey].base), roughness: 0.2, metalness: 0.1, clearcoat: 1.0 });
      for (const s of [-1, 1]) {
        const pivotBolt = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.005, 20), this.rimMat);
        pivotBolt.rotation.z = Math.PI * 0.5;
        pivotBolt.position.set(s * hAnch.pivot[0], hAnch.pivot[1], hAnch.pivot[2]);
        procHelmetGrp.add(pivotBolt);

        // Low rounded vent bump sitting on the front of the dome, just above the green band
        const topVent = new THREE.Group();
        topVent.position.set(s * hAnch.vent[0], hAnch.vent[1], hAnch.vent[2]);
        topVent.rotation.order = 'ZXY';
        topVent.rotation.x = 0.68;
        topVent.rotation.z = -s * 0.22;
        const ventBump = new THREE.Mesh(new THREE.SphereGeometry(0.011, 16, 10), helmetVentMat);
        ventBump.scale.set(1.0, 0.42, 1.25);
        topVent.add(ventBump);
        const ventSlot = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.0028, 0.004), alcantaraMat);
        ventSlot.position.set(0, 0.0012, 0.0122);
        topVent.add(ventSlot);
        procHelmetGrp.add(topVent);
      }

      // Thin black rubber lip around the flat underside of the classic shell
      const neckGasket = new THREE.Mesh(new THREE.TorusGeometry(0.104, 0.005, 8, 40), alcantaraMat);
      neckGasket.rotation.x = Math.PI * 0.5;
      neckGasket.scale.set(1.0, (hAnch.baseFront - hAnch.baseRear) / 2 / 0.104, 1.0);
      neckGasket.position.set(0, -0.111, (hAnch.baseFront + hAnch.baseRear) / 2);
      procHelmetGrp.add(neckGasket);

      // The sculpted helmet shell, worn in every design (the simple helmet above shows until it has loaded)
      loadSennaHelmetTemplate()
        .then((parts) => {
          // Every other car on the grid wears the light copy and casts no helmet shadow: with the full shell on
          // every car, the grid alone added over a million triangles to each frame (and again to the shadow and
          // mirror passes), which cut the frame rate almost in half.
          if (this.isAI) {
            const shellMat = makeHelmetShellMaterial(parts.lod.maps);
            this.stlHelmetMats = [shellMat];
            // The helmet arrives after mirror registration. Keep it on the
            // same race-only layer as the rest of the rival in the game.
            const shell = new THREE.Mesh(parts.lod.geometry, shellMat);
            shell.layers.mask = helmet.layers.mask;
            stlHelmetGrp.add(shell);
          } else {
            // Reserve the 100,000-triangle shell for close exterior views and the showroom.
            // The small copy casts the shadow even when the detailed shell is visible.
            const shell = maps => {
              const mat = makeHelmetShellMaterial(maps);
              return this.surfaceRain ? this.surfaceRain.coat(mat,true) : mat;
            };
            const fullMat = shell(parts.full.maps);
            const liteMat = shell(parts.lod.maps);
            this.stlHelmetMats = [fullMat, liteMat];
            const full = new THREE.Mesh(parts.full.geometry, fullMat);
            const lite = new THREE.Mesh(parts.lod.geometry, liteMat);
            full.receiveShadow = lite.receiveShadow = true;
            lite.visible = false;
            lite.castShadow = true;
            const shadowOnly = new THREE.Mesh(parts.lod.geometry, HELMET_SHADOW_ONLY_MAT);
            shadowOnly.castShadow = true;
            const detail = new THREE.LOD();
            detail.add(full, lite);
            const here = new THREE.Vector3(), eye = new THREE.Vector3();
            detail.update = (camera) => {
              here.setFromMatrixPosition(detail.matrixWorld);
              eye.setFromMatrixPosition(camera.matrixWorld);
              const zoom = camera.zoom || 1;
              const viewH = camera.isOrthographicCamera
                ? (camera.top - camera.bottom) / zoom
                : 2 * here.distanceTo(eye) * Math.tan((camera.fov || 50) * Math.PI / 360) / zoom;
              // T-Cam hides its own pod and only sees the crown. The garage may
              // inherit a hidden pod, but uses a narrow portrait lens instead.
              const onboard = this.tCamPod?.visible === false && camera.fov > 50;
              const share = 0.30 / Math.max(viewH, 1e-3) * (camera.userData.detailScale ?? 1);
              const showFull = !onboard && share > (full.visible ? 0.085 : 0.10);
              full.visible = shadowOnly.visible = showFull;
              lite.visible = !showFull;
            };
            stlHelmetGrp.add(detail, shadowOnly);
          }
          this._stlHelmetLoaded = true;
          this._syncHelmetVisibility();
        })
        .catch(() => {});

      this.chassis.add(helmetGrp);
      this.helmetGrp = helmetGrp;
    }

    // Sculpted Lowered Flat-Blade Aero FIA 2026 Halo Hoop + Wide Y-Fillet Pillar!
    // The halo is ALWAYS glossy black carbon, whatever the livery (owner's request) - never body colour.
    const haloMat = this.isGhost
      ? this.carbonMat
      : new THREE.MeshPhysicalMaterial({
          color: 0x08090b,
          normalMap: this.carbonNormal,
          normalScale: new THREE.Vector2(0.13, 0.13),
          metalness: 0.18,
          roughness: 0.32,
          clearcoat: 0.78,
          clearcoatRoughness: 0.14,
          envMapIntensity: 1.05,
        });
    const haloMesh = this._shadow(new THREE.Mesh(this.geos.halo, this.surfaceRain ? this.surfaceRain.coat(haloMat) : haloMat));
    haloMesh.position.set(0, 0.0145, 0.034); // sits a touch higher at the front and lower at the back
    haloMesh.rotation.x = -0.04;
    this.chassis.add(haloMesh);

    // Sleek Low-Profile FIA 2026 Wing Mirrors with Crisp Thin L-Stay (horizontal upper blade + vertical lower stay!)
    const mirrorGlassMat = this.mirrorTex
      ? new THREE.MeshBasicMaterial({
          map: this.mirrorTex,
          color: 0xd6e2ee,
        })
      : new THREE.MeshPhysicalMaterial({
          color: 0xb8d4f0,
          metalness: 0.98,
          roughness: 0.04,
          envMapIntensity: 1.9,
        });
    const mirrorBezelMat = new THREE.MeshStandardMaterial({ color: 0x0c1016, roughness: 0.55, metalness: 0.35 });
    // Height of the top of the body at a given distance from the centreline (x) and position along the car (z)
    const bodyPosAttr = this.geos.fuselage?.attributes?.position;
    const mirrorDeckY = (x, z) => {
      if (!bodyPosAttr) return null;
      let top = null;
      for (let k = 0; k < bodyPosAttr.count; k++) {
        if (Math.abs(bodyPosAttr.getZ(k) - z) > 0.04 || Math.abs(bodyPosAttr.getX(k) - x) > 0.04) continue;
        const y = bodyPosAttr.getY(k);
        if (y > 0.30 && (top === null || y > top)) top = y;
      }
      return top;
    };
    for (const s of [-1, 1]) {
      // Two arms carry the housing, and both start IN the bodywork (their feet are measured from the body mesh and
      // sunk 12 mm into it). Each is a slim blade swept along a curve, built point by point, so the left one is the
      // exact mirror image of the right one.
      // (They used to be boxes turned towards their far end. That turn was a different one on each side, so the two
      // sides did not match, and the inner one started 5 cm above the cockpit's shoulder: a bar that went nowhere.)
      const addArm = (pts, chord0, chord1, thick = 0.007) => {
        const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(s * x, y, z)), false, 'centripetal');
        const R = 14, S = 10, pos = [], idx = [];
        const p = new THREE.Vector3(), t = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
        for (let r = 0; r <= R; r++) {
          const u = r / R;
          curve.getPoint(u, p);
          curve.getTangent(u, t);
          c.set(0, 0, 1).addScaledVector(t, -t.z).normalize(); // the blade's chord lies along the car
          n.crossVectors(t, c).normalize();
          const chord = (chord0 + (chord1 - chord0) * u) / 2;
          for (let k = 0; k < S; k++) {
            const a = (k / S) * Math.PI * 2;
            pos.push(p.x + c.x * Math.cos(a) * chord + n.x * Math.sin(a) * thick / 2,
              p.y + c.y * Math.cos(a) * chord + n.y * Math.sin(a) * thick / 2,
              p.z + c.z * Math.cos(a) * chord + n.z * Math.sin(a) * thick / 2);
          }
        }
        for (let r = 0; r < R; r++) for (let k = 0; k < S; k++) {
          const a = r * S + k, b = r * S + (k + 1) % S, d = a + S, e = b + S;
          idx.push(a, d, b, b, d, e);
        }
        // both ends closed (the foot is inside the body, but a thick blade's open end could be looked into)
        for (const [first, flip] of [[0, false], [R * S, true]]) {
          for (let k = 1; k + 1 < S; k++) idx.push(first, first + (flip ? k : k + 1), first + (flip ? k + 1 : k));
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
        g.setIndex(idx);
        g.computeVertexNormals();
        this.chassis.add(this._shadow(new THREE.Mesh(g, this.solidPaintMat)));
      };
      // (Sturdy aerofoil blades, 4 to 6 cm deep and 1.3 to 1.6 cm thick. At 7 mm thick the owner found them "super
      // thin, not realistic at all".)
      // Inner arm: out of the cockpit's shoulder, up in a curve and level into the inner end of the housing
      const rootY = (mirrorDeckY(0.325, 0.632) ?? 0.664) - 0.012;
      addArm([[0.300, rootY - 0.022, 0.635], [0.325, rootY, 0.634], [0.372, rootY + 0.034, 0.630], [0.430, 0.737, 0.625], [0.492, 0.749, 0.621]], 0.058, 0.044, 0.016);
      // Outer support: a short strut from the top of the sidepod up to the underside of the housing
      const footY = (mirrorDeckY(0.545, 0.555) ?? 0.661) - 0.012;
      // (its foot stops inside the pod's rolled edge: any deeper and it shows again inside the air intake below)
      addArm([[0.545, footY + 0.004, 0.556], [0.547, (footY + 0.734) / 2, 0.590], [0.548, 0.734, 0.612]], 0.042, 0.036, 0.013);

      // Ultra-sleek wide low-profile painted FIA 2026 mirror housing
      const mShell = this._shadow(new THREE.Mesh(this.geos.mirrorShell, this.solidPaintMat));
      mShell.position.set(s * 0.560, 0.750, 0.620);
      mShell.scale.set(0.72, 1.25, 0.86); // 15.5 cm wide, 4.5 cm tall: tall enough for the glass to show from the cameras
      this.chassis.add(mShell);

      if (!this.isGhost) {
        const mBezel = new THREE.Mesh(this.geos.mirrorGlass, mirrorBezelMat);
        mBezel.scale.set(1.06 * 0.72, 1.12 * 1.25, 1);
        mBezel.rotation.y = Math.PI;
        // The housing's rear face is at z = 0.5925: bezel and glass stand just behind it. (They used to sit in or on that
        // face, so the side the driver looks at was plain paint.)
        mBezel.position.set(s * 0.560, 0.750, 0.5915);
        this.chassis.add(mBezel);

        const mGlass = new THREE.Mesh(this.geos.mirrorGlass, mirrorGlassMat);
        mGlass.rotation.y = Math.PI;
        mGlass.scale.set(0.72, 1.25, 1);
        mGlass.position.set(s * 0.560, 0.750, 0.5900);
        this.chassis.add(mGlass);
      }
    }

    // Recessed Fine-Weave Carbon F1 Steering Wheel tucked cleanly INSIDE cockpit survival cell + downward-sloped steering column!
    const swTiltPivot = new THREE.Group();
    swTiltPivot.position.set(0, 0.578, 0.615); // (2 cm further forward than before: the owner's wish)
    // +X rotation tilts +Z forward column DOWNWARD into the footwell bulkhead & faces LCD upward toward driver eyes!
    swTiltPivot.rotation.x = 0.25;

    const colGeo = new THREE.CylinderGeometry(0.017, 0.022, 0.26, 12);
    colGeo.rotateX(Math.PI * 0.5);
    const colMesh = new THREE.Mesh(colGeo, this.carbonMat);
    colMesh.position.set(0, 0, 0.13);
    swTiltPivot.add(colMesh);
    // Anodized gold/silver quick-release steering hub collar right behind the wheel plate
    if (!this.isGhost && !this.isAI) {
      const qrGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.026, 16);
      qrGeo.rotateX(Math.PI * 0.5);
      const qrMesh = new THREE.Mesh(qrGeo, this.rimMat);
      qrMesh.position.set(0, 0, 0.024);
      swTiltPivot.add(qrMesh);
    }

    const swSpin = new THREE.Group();
    swTiltPivot.add(swSpin);

    // Dry-weave satin pre-preg 2x2 diagonal twill motorsport carbon plate (matched micro normal map, zero glossy polka-dots!)
    const swCarbonMat = this.isGhost
      ? this.paintMat
      : new THREE.MeshPhysicalMaterial({
          map: getFineCarbonTexture(),
          normalMap: getFineCarbonNormalMap(),
          normalScale: new THREE.Vector2(0.08, 0.08),
          color: 0xffffff,
          metalness: 0.16,
          roughness: 0.50,
          clearcoat: 0.12,
          clearcoatRoughness: 0.42,
          envMapIntensity: 0.42,
        });
    const swBody = new THREE.Mesh(this.geos.swPlate, swCarbonMat);
    swBody.position.z = -0.01;
    swSpin.add(swBody);

    // Subtle carbon-fiber gearshift & clutch paddles behind the steering wheel grips
    if (!this.isGhost && !this.isAI) {
      for (const s of [-1, 1]) {
        const shiftPad = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.020, 0.003), swCarbonMat);
        shiftPad.position.set(s * 0.080, 0.022, 0.022); // (inboard of the finger opening)
        shiftPad.rotation.y = s * -0.14;
        swSpin.add(shiftPad);
        const clutchPad = new THREE.Mesh(new THREE.BoxGeometry(0.040, 0.015, 0.003), swCarbonMat);
        clutchPad.position.set(s * 0.106, -0.024, 0.024);
        clutchPad.rotation.y = s * -0.14;
        swSpin.add(clutchPad);
      }
    }

    // Skip invisible interior cockpit steering buttons/dials/LCD/gloves/arms on external AI cars (-280 GPU draw calls!)
    if (!this.isAI) {
      const fabricNorm = getFabricNormalMap();
      const suedeGripMat = new THREE.MeshStandardMaterial({
        color: 0x12151a,
        normalMap: fabricNorm,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughness: 0.97,
        metalness: 0.0,
        envMapIntensity: 0.15,
      });
      const bezelDarkMat = new THREE.MeshStandardMaterial({ color: 0x252833, roughness: 0.42, metalness: 0.65 });

      // Build ONE continuous 20-ring x 16-radial organic deforming cloth sleeve mesh per arm (ZERO segmented robot sticks!)
      const RINGS = 20;
      const CUFF_RINGS = 3; // the last rings of the arm are the glove's cuff
      const SEGS = 16;
      const createOrganicArmGeo = () => {
        const vertCount = (RINGS + 1) * (SEGS + 1);
        const pos = new Float32Array(vertCount * 3);
        const norm = new Float32Array(vertCount * 3);
        const uvs = new Float32Array(vertCount * 2);
        const indices = [];
        for (let r = 0; r <= RINGS; r++) {
          const v = r / RINGS;
          for (let k = 0; k <= SEGS; k++) {
            const u = k / SEGS;
            const ti = (r * (SEGS + 1) + k) * 2;
            uvs[ti] = u;
            uvs[ti + 1] = v * 2.2;
          }
        }
        for (let r = 0; r < RINGS; r++) {
          for (let k = 0; k < SEGS; k++) {
            const a = r * (SEGS + 1) + k;
            const b = a + 1;
            const c = (r + 1) * (SEGS + 1) + k;
            const d = c + 1;
            indices.push(a, c, b, b, c, d);
          }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
        geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
        geo.setIndex(indices);
        // sleeve, then the glove's cuff: the last CUFF_RINGS rings
        const cut = (RINGS - CUFF_RINGS) * SEGS * 6, strip = SEGS * 6;
        geo.addGroup(0, cut, 0);
        geo.addGroup(cut, strip, 1);
        geo.addGroup(cut + strip, strip, 2); // a band round the wrist
        geo.addGroup(cut + strip * 2, indices.length - cut - strip * 2, 1);
        return geo;
      };

      // The cuff uses sleeve UVs; only the hands use the cut-and-sewn panel map.
      const handCloth = this.gloveMat.clone();
      handCloth.color.setHex(0xffffff);
      handCloth.map = getGloveClothTexture();
      handCloth.normalScale.setScalar(0.14);
      for (const s of [-1, 1]) {
        // Ergonomic sculpted matte Alcantara steering grip
        const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.0175, 0.095, 6, 12), suedeGripMat);
        grip.scale.set(0.95, 1.0, 1.15);
        grip.position.set(s * 0.144, -0.004, -0.004);
        grip.rotation.z = s * -0.08;
        swSpin.add(grip);

        // Rear carbon gear-shift paddle + brushed thumb rotary wheel
        const paddle = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.026, 0.004), swCarbonMat);
        paddle.position.set(s * 0.082, 0.006, 0.016); // (inboard of the finger opening)
        paddle.rotation.y = s * -0.18;
        swSpin.add(paddle);

        const thumbWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.018, 12), bezelDarkMat);
        thumbWheel.rotation.z = Math.PI * 0.5;
        thumbWheel.position.set(s * 0.104, 0.046, -0.015);
        swSpin.add(thumbWheel);

        if (!this.isGhost) {
          const handGrp = new THREE.Group();
          swSpin.add(handGrp);
          this.driverGloves.push(handGrp);

          // Different morph counts (only the right thumb presses boost). Keep one
          // material per hand so WebGL doesn't reselect its program every draw.
          // Cloning the material shares the same fabric and normal textures.
          const hand = new THREE.Mesh(buildDriverHandGeometry(s), s < 0 ? handCloth : handCloth.clone());
          if (s < 0) this.boostThumbHand = hand; // the driver's right hand (+x is the driver's left): its thumb presses boost
          handGrp.add(hand);

          // Wrist IK target tucked smoothly inside the rear of the gauntlet!
          const wristAnchor = new THREE.Object3D();
          swSpin.add(wristAnchor);

          // 5. Continuous single-mesh 20-ring x 16-seg organic deforming Nomex racing-suit arm!
          const armGeo = createOrganicArmGeo();
          const armMesh = this._shadow(new THREE.Mesh(armGeo, [this.sleeveMat, this.gloveMat, this.gloveAccentMat]));
          armMesh.frustumCulled = false;
          this.chassis.add(armMesh);

          this.driverArms.push({
            side: s,
            rings: RINGS,
            segs: SEGS,
            shoulder: new THREE.Vector3(s * 0.204, 0.505, 0.172),
            // (the elbow hangs DOWN into the tub, a little outwards, as in cutaway pictures of real cars)
            pole: new THREE.Vector3(s * 0.30, -0.94, 0.10).normalize(),
            // A short upper arm and a long forearm. The shoulder is only 32 cm from the wheel (the driver lies far
            // forward under it), so an arm of real proportions has its elbow 20 cm below the wheel and the forearm
            // climbs to the wrist at 60 degrees. With these lengths the elbow sits high and back, beside the chest
            // (where the bodywork hides the upper arm anyway), and the forearm rises at about 35 degrees.
            upperLen: 0.235,
            foreLen: 0.275,
            hand, wristAnchor, paddle,
            armMesh,
            armGeo,
          });
        }

      }
      this.wheelFace = buildWheelFace(swSpin, this.driverArms);
    }

    this.chassis.add(swTiltPivot);
    this.swTiltPivot = swTiltPivot;
    this.steeringWheelSpin = swSpin;
    this._updateDriverArms();
  }

  /** Analytical 2-bone IK + continuous 20-ring smooth Bezier lofted cloth-sleeve deformation (zero segmented sticks!) */
  _updateDriverArms() {
    if (!this.driverArms || !this.driverArms.length || !this.swTiltPivot || !this.steeringWheelSpin) return;
    this.swTiltPivot.updateMatrix();
    this.steeringWheelSpin.updateMatrix();

    const steer = this.steeringWheelSpin.rotation.z / SW_SHOWN_LOCK;
    for (let i = 0; i < this.driverArms.length; i++) {
      const arm = this.driverArms[i];
      if (!arm.armGeo) continue;

      poseDriverWrist(arm, steer, this._tmpSide);
      this._tmpSide.transformDirection(this.steeringWheelSpin.matrix).transformDirection(this.swTiltPivot.matrix);
      this._tmpWrist
        .copy(arm.wristAnchor.position)
        .applyMatrix4(this.steeringWheelSpin.matrix)
        .applyMatrix4(this.swTiltPivot.matrix);

      const toW = this._tmpDir.subVectors(this._tmpWrist, arm.shoulder);
      const maxReach = arm.upperLen + arm.foreLen - 0.008;
      const d = Math.max(0.14, Math.min(maxReach, toW.length()));
      toW.normalize();

      const L1 = arm.upperLen;
      const L2 = arm.foreLen;
      const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d);
      const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));

      const dotP = arm.pole.dot(toW);
      this._tmpBend.copy(arm.pole).addScaledVector(toW, -dotP);
      if (this._tmpBend.lengthSq() < 1e-6) this._tmpBend.set(arm.side * 0.36, -0.92, 0);
      this._tmpBend.normalize();

      this._tmpElbow.copy(arm.shoulder).addScaledVector(toW, a).addScaledVector(this._tmpBend, h);
      // Ease into the lining and floor limits rather than abruptly locking
      // either elbow coordinate as the wheel passes through a corner.
      const elbow = this._tmpElbow;
      elbow.x = arm.side * softLimit(elbow.x * arm.side, 0.196);
      elbow.y = -softLimit(-elbow.y, -0.355);

      const RINGS = arm.rings;
      const SEGS = arm.segs;
      const posAttr = arm.armGeo.attributes.position;
      const normAttr = arm.armGeo.attributes.normal;
      const pArr = posAttr.array;
      const nArr = normAttr.array;

      const sX = arm.shoulder.x, sY = arm.shoulder.y, sZ = arm.shoulder.z;
      const eX = this._tmpElbow.x, eY = this._tmpElbow.y, eZ = this._tmpElbow.z;
      const wX = this._tmpWrist.x, wY = this._tmpWrist.y, wZ = this._tmpWrist.z;
      // The arm has a real ELBOW: a straight upper arm, a straight forearm, and a short rounded bend between them.
      // (It used to be one long curve from shoulder to wrist with no elbow, like a hose: it arched up high and came
      // down onto the wrist steeply, which bent the wrist. The owner: "it's like the driver has no elbows".)
      const upLen = Math.hypot(eX - sX, eY - sY, eZ - sZ) || 1e-6, foLen = Math.hypot(wX - eX, wY - eY, wZ - eZ) || 1e-6;
      const bend = Math.min(0.055, upLen * 0.45, foLen * 0.3); // how far from the elbow the bend starts, each side
      const kA = 1 - bend / upLen, kB = bend / foLen;
      const aX = sX + (eX - sX) * kA, aY = sY + (eY - sY) * kA, aZ = sZ + (eZ - sZ) * kA; // bend starts here
      const bX = eX + (wX - eX) * kB, bY = eY + (wY - eY) * kB, bZ = eZ + (wZ - eZ) * kB; // and ends here
      const len1 = upLen - bend, len2 = bend * 1.7, len3 = foLen - bend, lenAll = len1 + len2 + len3;
      const t1 = len1 / lenAll, t2 = (len1 + len2) / lenAll;
      const tElbow = (t1 + t2) / 2;

      // Project chassis X onto the cross section (stable even on a vertical
      // forearm). Roll the sleeve gradually from the elbow to the glove.
      const axis = this._tmpDir.subVectors(this._tmpWrist, this._tmpElbow).normalize();
      const up = this._tmpBend.set(-1, 0, 0).cross(axis).normalize();
      const across = this._tmpOuter.crossVectors(axis, up);
      const roll = Math.atan2(-this._tmpSide.dot(across), this._tmpSide.dot(up));
      for (let r = 0; r <= RINGS; r++) {
        const t = r / RINGS;
        // Where this ring is: on the upper arm, in the bend, or on the forearm
        let cx, cy, cz, tx, ty, tz;
        if (t <= t1) {
          const f = t / t1;
          cx = sX + (aX - sX) * f; cy = sY + (aY - sY) * f; cz = sZ + (aZ - sZ) * f;
          tx = eX - sX; ty = eY - sY; tz = eZ - sZ;
        } else if (t < t2) {
          const f = (t - t1) / (t2 - t1), g = 1 - f;
          cx = g * g * aX + 2 * g * f * eX + f * f * bX;
          cy = g * g * aY + 2 * g * f * eY + f * f * bY;
          cz = g * g * aZ + 2 * g * f * eZ + f * f * bZ;
          tx = 2 * g * (eX - aX) + 2 * f * (bX - eX);
          ty = 2 * g * (eY - aY) + 2 * f * (bY - eY);
          tz = 2 * g * (eZ - aZ) + 2 * f * (bZ - eZ);
        } else {
          const f = (t - t2) / (1 - t2);
          cx = bX + (wX - bX) * f; cy = bY + (wY - bY) * f; cz = bZ + (wZ - bZ) * f;
          tx = wX - eX; ty = wY - eY; tz = wZ - eZ;
        }
        // Seat the sleeve root just inside the shoulder pad. At high lock the
        // outer seam would otherwise reach through the flared cockpit wall.
        if (t < tElbow) {
          const along = t / tElbow;
          cx -= arm.side * 0.013 * (1 - along * along * (3 - 2 * along));
        }
        const tl = Math.hypot(tx, ty, tz) || 1;
        tx /= tl; ty /= tl; tz /= tl;

        const inv = 1 / Math.hypot(ty, tz);
        const uy = tz * inv, uz = -ty * inv;
        const bx = ty * uz - tz * uy, by = -tx * uz, bz = tx * uy;
        const f = Math.max(0, (t - t2) / (1 - t2));
        const twist = roll * f * f * (3 - 2 * f);
        const u = t < tElbow ? (0.5 * t) / tElbow : 0.5 + (0.5 * (t - tElbow)) / (1 - tElbow);
        const baseR = t > 0.86 ? sleeveRadius(t) : sleeveRadius(Math.min(u, 0.86));
        const cuff = Math.max(0, (t - 0.85) / 0.15);
        const radiusX = baseR * (1.07 - 0.37 * cuff);
        const radiusY = baseR * (0.90 + 0.035 * cuff);
        const cos = Math.cos(twist), sin = Math.sin(twist);
        for (let k = 0; k <= SEGS; k++) {
          const ang = (k / SEGS) * 6.2831853;
          const ca = Math.cos(ang);
          const sa = Math.sin(ang);
          const rx = radiusX * ca * cos - radiusY * sa * sin;
          const ry = radiusX * ca * sin + radiusY * sa * cos;
          const normalX = radiusY * ca * cos - radiusX * sa * sin;
          const normalY = radiusY * ca * sin + radiusX * sa * cos;
          const nx = bx * normalX;
          const ny = by * normalX + uy * normalY;
          const nz = bz * normalX + uz * normalY;
          const nl = Math.hypot(nx, ny, nz) || 1;

          const vi = (r * (SEGS + 1) + k) * 3;
          pArr[vi] = cx + bx * rx;
          pArr[vi + 1] = cy + by * rx + uy * ry;
          pArr[vi + 2] = cz + bz * rx + uz * ry;
          nArr[vi] = nx / nl;
          nArr[vi + 1] = ny / nl;
          nArr[vi + 2] = nz / nl;
        }
      }
      posAttr.needsUpdate = true;
      normAttr.needsUpdate = true;
    }
  }

  _buildSuspension() {
    // Wide-chord flat carbon aero wishbones matched cleanly to widened FIA 2026 nose & blunt rear tail (Refs 3, 4, 7, 8!)
    const addArm = (p1, p2, wheelIdx, rad = 0.019) => {
      const inner = new THREE.Vector3(...p1);
      const outerBase = new THREE.Vector3(...p2);
      outerBase.z -= CHASSIS_SHIFT_Z; // the wheels sit further forward relative to the body
      outerBase.x -= Math.sign(outerBase.x) * (wheelIdx < 2 ? 0.038 : 0.058); // and closer in
      const dir = new THREE.Vector3().subVectors(outerBase, inner);
      const restLen = dir.length();
      const mesh = this._shadow(new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, restLen, 8), this.carbonMat));
      mesh.position.copy(inner).addScaledVector(dir, 0.5);
      mesh.quaternion.setFromUnitVectors(this._tmpUp, dir.normalize());
      mesh.scale.set(0.34, 1, 4.10);
      this.chassis.add(mesh);
      this.suspLinks.push({ mesh, wheelIdx, inner, outerBase, restLen });
    };

    for (const s of [-1, 1]) {
      const fIdx = s > 0 ? 0 : 1; // FL = 0 (+X), FR = 1 (-X)
      const rIdx = s > 0 ? 2 : 3; // RL = 2 (+X), RR = 3 (-X)
      // Beefier wide-chord front double wishbones + pullrod/pushrod (Refs 3, 4, 7, 8!)
      // The inner ends sit well inside the bodywork (the nose is only 15-20 cm wide to each side here and its underside
      // is at about 0.33), so no arm stops short of the car whatever the body does on its springs.
      addArm([s * 0.07, 0.45, 1.94], [s * 0.72, 0.44, 1.68], fIdx, 0.020);
      addArm([s * 0.09, 0.45, 1.36], [s * 0.72, 0.44, 1.68], fIdx, 0.020);
      addArm([s * 0.06, 0.375, 1.88], [s * 0.72, 0.25, 1.68], fIdx, 0.020);
      addArm([s * 0.08, 0.355, 1.38], [s * 0.72, 0.25, 1.68], fIdx, 0.020);
      addArm([s * 0.08, 0.48, 1.72], [s * 0.70, 0.26, 1.68], fIdx, 0.014);

      // Beefier wide-chord rear double wishbones matched to blunt FIA 2026 gearbox tail!
      addArm([s * 0.16, 0.42, -1.60], [s * 0.70, 0.43, -1.92], rIdx, 0.020);
      addArm([s * 0.03, 0.43, -2.02], [s * 0.70, 0.43, -1.92], rIdx, 0.020);
      addArm([s * 0.15, 0.22, -1.60], [s * 0.70, 0.25, -1.92], rIdx, 0.020);
      addArm([s * 0.03, 0.385, -1.99], [s * 0.70, 0.25, -1.92], rIdx, 0.020);

      // Sleek triangular carbon outer A-arm fairing webs right at front & rear upright junctions (Refs 4 & 8!)
      if (!this.isGhost) {
        const fWeb = this._shadow(new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.020, 0.18), this.carbonMat));
        fWeb.position.set(s * 0.602, 0.435, 1.68 - CHASSIS_SHIFT_Z);
        this.chassis.add(fWeb);
        const rWeb = this._shadow(new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.020, 0.18), this.carbonMat));
        rWeb.position.set(s * 0.562, 0.425, -1.92 - CHASSIS_SHIFT_Z);
        this.chassis.add(rWeb);
      }
    }
  }

  _buildWheels() {
    // Muscular FIA 2026 slicks: r=0.376m (~4.79:1 WB/TD ratio), wider 0.375m F / 0.475m R!
    // loadedDrop = 0.000 keeps all 4 tires 100% full round kissing y=0 with ZERO flat-bottom clipping!
    const loadedDrop = 0.000;
    const specs = [
      { name: 'FL', x:  FRONT_TYRE.x, z:  1.68, w: FRONT_TYRE.w, r: 0.376, isFront: true },
      { name: 'FR', x: -FRONT_TYRE.x, z:  1.68, w: FRONT_TYRE.w, r: 0.376, isFront: true },
      { name: 'RL', x:  REAR_TYRE.x, z: -1.92, w: REAR_TYRE.w, r: 0.376, isFront: false },
      { name: 'RR', x: -REAR_TYRE.x, z: -1.92, w: REAR_TYRE.w, r: 0.376, isFront: false },
    ];

    const caliperMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, metalness: 0.58, roughness: 0.24 });
    const rotorTex = this.isGhost ? null : getBrakeRotorTexture();

    for (const sp of specs) {
      const steerPivot = new THREE.Group();
      steerPivot.rotation.order = 'YXZ';
      steerPivot.position.set(sp.x, sp.r - loadedDrop, sp.z);
      // Subtle authentic F1 negative camber (-1.9° front, -1.5° rear)
      const sideSign = sp.x > 0 ? 1 : -1;
      const baseCamber = sp.isFront ? 0.032 : 0.025;
      steerPivot.rotation.z = sideSign * baseCamber;
      this.root.add(steerPivot);

      const spinPivot = new THREE.Group();
      steerPivot.add(spinPivot);

      const tire = this._shadow(new THREE.Mesh(sp.isFront ? this.geos.frontTire : this.geos.rearTire, this.tireMat));
      spinPivot.add(tire);

      const outSide = sp.x > 0 ? 1 : -1;

      // Deep concave machined metallic 18-inch BBS-style rim barrel (DoubleSide + solid inner hub drum = ZERO see-through!)
      const barrelGeo = new THREE.CylinderGeometry(0.236, 0.236, sp.w * 0.90, 36, 1, true);
      barrelGeo.rotateZ(Math.PI * 0.5);
      spinPivot.add(new THREE.Mesh(barrelGeo, this.rimMat));

      // Solid opaque dark anodized wheel-center bulkhead sealing the entire rim interior from any T-CAM/Cockpit angle!
      if (!this.isGhost) {
        const innerCoreMat = new THREE.MeshStandardMaterial({ color: 0x10141b, roughness: 0.72, metalness: 0.35 });
        const innerCoreGeo = new THREE.CylinderGeometry(0.232, 0.232, sp.w * 0.16, 32);
        innerCoreGeo.rotateZ(Math.PI * 0.5);
        const innerCore = new THREE.Mesh(innerCoreGeo, innerCoreMat);
        innerCore.position.x = -outSide * (sp.w * 0.06);
        spinPivot.add(innerCore);
      }

      if (!this.isGhost) {
        // FIA 2026 Smooth Domed Aerodynamic Wheel Cover with subtle vent slots + bold compound center ring!
        const coverGeo = sp.isFront
          ? (outSide > 0 ? this.geos.wheelCoverFL : this.geos.wheelCoverFR)
          : (outSide > 0 ? this.geos.wheelCoverRL : this.geos.wheelCoverRR);
        spinPivot.add(new THREE.Mesh(coverGeo, this.wheelCoverMat));

        // Signature prominent yellow / compound-colored recessed hub center ring (matches all 10 FIA 2026 images!)
        const ringGeo = new THREE.TorusGeometry(0.074, 0.015, 12, 32);
        ringGeo.rotateY(Math.PI * 0.5);
        const hubRing = new THREE.Mesh(ringGeo, this.wheelRingMat);
        hubRing.position.x = outSide * (sp.w * 0.452 - 0.013);
        spinPivot.add(hubRing);
      }

      // Sculpted stepped metallic center-lock wheel nut sitting inside the recessed hub ring
      const nut = new THREE.Mesh(
        outSide > 0 ? this.geos.wheelNutPos : this.geos.wheelNutNeg,
        this.isGhost ? this.paintMat : new THREE.MeshStandardMaterial({ color: 0xa8b0bd, metalness: 0.90, roughness: 0.20, envMapIntensity: 1.5 })
      );
      nut.position.x = outSide * (sp.w * 0.452 - 0.024);
      spinPivot.add(nut);

      // 3D curved Pirelli P Zero sidewall decals conforming to the real rubber bulge (+ high-speed blur shell!)
      const swOuterGeo = sp.isFront
        ? (outSide > 0 ? this.geos.swFrontPos : this.geos.swFrontNeg)
        : (outSide > 0 ? this.geos.swRearPos : this.geos.swRearNeg);
      spinPivot.add(new THREE.Mesh(swOuterGeo, this.sidewallMat));
      if (!this.isAI) {
        const swInnerGeo = sp.isFront
          ? (outSide > 0 ? this.geos.swFrontNeg : this.geos.swFrontPos)
          : (outSide > 0 ? this.geos.swRearNeg : this.geos.swRearPos);
        spinPivot.add(new THREE.Mesh(swInnerGeo, this.sidewallMat));
      }

      if (this.sidewallBlurMat) {
        const bOuterGeo = sp.isFront
          ? (outSide > 0 ? this.geos.swBlurFrontPos : this.geos.swBlurFrontNeg)
          : (outSide > 0 ? this.geos.swBlurRearPos : this.geos.swBlurRearNeg);
        spinPivot.add(new THREE.Mesh(bOuterGeo, this.sidewallBlurMat));
        if (!this.isAI) {
          const bInnerGeo = sp.isFront
            ? (outSide > 0 ? this.geos.swBlurFrontNeg : this.geos.swBlurFrontPos)
            : (outSide > 0 ? this.geos.swBlurRearNeg : this.geos.swBlurRearPos);
          spinPivot.add(new THREE.Mesh(bInnerGeo, this.sidewallBlurMat));
        }
      }

      // Cross-drilled Carbon-Ceramic Brake Rotor tucked cleanly on inboard side (never pokes wheel cover!)
      // A rival's four discs share one material (so they can be drawn together): they glow as one, by the front brakes.
      const discMat = (this.isAI && this.brakeDiscMats.length) ? this.brakeDiscMats[0] : new THREE.MeshStandardMaterial({
        map: rotorTex,
        color: 0x454a54,
        emissive: 0xff4200,
        emissiveIntensity: 0,
        metalness: 0.5,
        roughness: 0.38,
      });
      const discGeo = new THREE.CylinderGeometry(0.200, 0.200, sp.w * 0.15, 30);
      discGeo.rotateZ(Math.PI * 0.5);
      const disc = new THREE.Mesh(discGeo, discMat);
      disc.position.x = -outSide * (sp.w * 0.23);
      steerPivot.add(disc);
      this.brakeDiscMats.push(discMat);

      if (!this.isGhost) {
        const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.132, 0.088), caliperMat);
        caliper.position.set(-outSide * (sp.w * 0.25), -0.015, -0.148);
        steerPivot.add(caliper);

        // Tight sculpted matte-black carbon inner brake-duct housing hugging inner wheel face
        const scoopGeo = new THREE.CylinderGeometry(0.148, 0.162, 0.040, 18);
        scoopGeo.rotateZ(Math.PI * 0.5);
        const scoop = new THREE.Mesh(scoopGeo, this.carbonMat);
        scoop.position.set(-outSide * (sp.w * 0.35), 0.0, 0.0);
        steerPivot.add(scoop);
      }

      this.wheelNodes.push({
        steerPivot,
        spinPivot,
        baseY: sp.r - loadedDrop,
        sideSign: outSide,
        isFront: sp.isFront,
        baseCamber: sp.isFront ? 0.032 : 0.025,
      });
    }
  }

  /**
   * Shows or hides the rotating part of one wheel (the pit crew takes wheels off and puts new ones on). Merged
   * wheels are one part for all four corners and cannot be hidden one at a time, so a hidden wheel is shrunk to
   * nothing at its hub instead; the brake behind it stays, as it always did.
   */
  setWheelVisible(i, visible) {
    const spin = this.wheelNodes[i]?.spinPivot;
    if (!spin) return;
    spin.visible = visible;
    if (this._wheelSkins) spin.scale.setScalar(visible ? 1 : 0);
  }

  /**
   * A copy of wheel `i` that can be carried about: the same shape and materials as the one on the car, with the
   * tread and markings of `compound`, and its centre at the origin. `shapes` lets a second copy share the first one's geometry.
   */
  takeWheel(i, compound, shapes = []) {
    const wheel = new THREE.Group();
    if (!shapes.length) {
      const bone = this.wheelNodes[i].spinPivot;
      for (const skin of this._wheelSkins || []) {
        if (skin.material === this.sidewallBlurMat) continue;
        const b = skin.skeleton.bones.indexOf(bone);
        const src = skin.geometry;
        const which = src.attributes.skinIndex;
        const idx = src.index;
        const from = new Map();
        const index = [];
        for (let k = 0; k < idx.count; k++) {
          const v = idx.getX(k);
          if (which.getX(v) !== b) continue;
          if (!from.has(v)) from.set(v, from.size);
          index.push(from.get(v));
        }
        if (!index.length) continue;
        const geo = new THREE.BufferGeometry();
        for (const [name, attr] of Object.entries(src.attributes)) {
          if (name === 'skinIndex' || name === 'skinWeight') continue;
          const n = attr.itemSize;
          const out = new attr.array.constructor(from.size * n);
          for (const [v, w] of from) for (let q = 0; q < n; q++) out[w * n + q] = attr.array[v * n + q];
          geo.setAttribute(name, new THREE.BufferAttribute(out, n, attr.normalized));
        }
        geo.setIndex(index);
        geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(skin.skeleton.boneInverses[b], skin.bindMatrix));
        shapes.push({ geo, mat: skin.material, cast: skin.castShadow, order: skin.renderOrder });
      }
    }
    const own = [];
    for (const s of shapes) {
      let mat = s.mat;
      if (mat === this.sidewallMat || mat === this.wheelRingMat || mat === this.tireMat) {
        mat = mat.clone();
        if (s.mat === this.sidewallMat) mat.opacity = 1;
        own.push({ mat, source: s.mat });
      }
      const mesh = new THREE.Mesh(s.geo, mat);
      mesh.castShadow = s.cast;
      mesh.receiveShadow = true;
      mesh.renderOrder = s.order;
      wheel.add(mesh);
    }
    const setCompound = (key) => {
      const fitted = COMPOUND_HEX[key] ? key : compound;
      const h = COMPOUND_HEX[fitted] || COMPOUND_HEX.soft;
      for (const o of own) {
        if (o.source === this.wheelRingMat) o.mat.color.set(h);
        else if (o.source === this.tireMat) fitTread(o.mat, fitted);
        else o.mat.map = getTireSidewallTexture(h);
      }
    };
    setCompound(compound);
    return { wheel, shapes, setCompound, dispose: () => { for (const o of own) o.mat.dispose(); } };
  }

  /** Use the same restrained lacquer on body, wings and trim, including after
   * a livery swap. Keep gloss / satin / matte distinct without mirror finishes. */
  _applyPaintCoat(liv) {
    // Broad satin base with a slightly tighter dielectric highlight above the pigment.
    const rough = 0.28 + 0.72 * liv.roughness;
    const coat = (liv.clearcoat ?? 1) * 0.36;
    const env = (liv.envMapIntensity ?? 1) * 0.64;
    for (const m of [this.paintMat, this.solidPaintMat, this.wingSolidMat, this.secMat,
      this.accentMat, this.fwMainMat, this.fwFlap2Mat, this.fwFlap3Mat, this.rwFlapMat]) {
      if (!m) continue;
      const trim = m === this.secMat || m === this.accentMat || m === this.rwFlapMat;
      m.metalness = liv.metalness * (trim ? 0.34 : 0.45);
      m.roughness = rough + (trim ? 0.035 : 0);
      m.clearcoat = coat * (trim ? 0.8 : 1);
      m.clearcoatRoughness = 0.12 + m.roughness * 0.54;
      m.specularIntensity = (liv.specular ?? 1) * 0.64;
      m.envMapIntensity = env;
      m.normalScale?.setScalar(liv.flake ?? 0.055);
    }
    this.finNumMat.roughness = rough;
    this.finNumMat.envMapIntensity = env;
  }

  _syncHelmetVisibility() {
    const useStl = !!this._stlHelmetLoaded;
    if (useStl) for (const m of this.stlHelmetMats || []) applyHelmetShellDesign(m, this.helmetKey);
    if (this.stlHelmetGrp) this.stlHelmetGrp.visible = useStl;
    if (this.procHelmetGrp) this.procHelmetGrp.visible = !useStl;
  }

  /** Paint the driver's helmet. key = one of HELMET_DESIGNS; null / unknown = the team's default helmet. */
  setHelmet(key) {
    if (this.isGhost || !this.helmetMat) return;
    this._helmetChosen = HELMET_DESIGNS[key] ? key : null;
    const use = this._helmetChosen || LIVERY_HELMET[this.liveryKey] || 'classic';
    if (use === this.helmetKey) {
      this._syncHelmetVisibility();
      return;
    }
    this.helmetKey = use;
    this.helmetMat.map = getHelmetCrownTexture(use);
    this.helmetMat.needsUpdate = true;
    if (this.helmetVentMat) this.helmetVentMat.color.set(HELMET_DESIGNS[use].base);
    this._syncHelmetVisibility();
  }

  /** Puts the front wing's flaps straight to their closed or flattened angle (replays and rivals don't ease into it). */
  setFrontFlaps(open) {
    const at = open ? 'open' : 'rest';
    if (this.frontFlap2) this.frontFlap2.rotation.x = FRONT_WING.flap2Hinge[at];
    if (this.frontFlap3) this.frontFlap3.rotation.x = FRONT_WING.flap3Hinge[at];
  }

  /** After setCustomDesign(): repaint this car if it wears the player's own design. */
  refreshCustomDesign() {
    if (this.isGhost || this.liveryKey !== 'custom') return;
    this.helmetKey = null; // (the helmet's key is still 'custom', but its picture is new)
    this.setLivery('custom');
  }

  /** After setCustomHelmetDesign(): repaint the helmet even when its key was already 'custom'. */
  refreshCustomHelmet() {
    if (this.isGhost || !this.helmetMat) return;
    this.helmetKey = null;
    this.setHelmet(this._helmetChosen || 'custom');
  }

  setLivery(key) {
    if (this.isGhost) return;
    const liv = LIVERIES[key] || LIVERIES.brasil;
    this._applyPaintCoat(liv);
    this.liveryKey = key;
    this.setHelmet(this._helmetChosen); // a driver without a chosen helmet wears the team's
    this.paintMat.map = getLiveryBodyTexture(key, liv);
    this.paintMat.needsUpdate = true;

    this.solidPaintMat.color.setHex(liv.primary);
    if (this.wingSolidMat) {
      this.wingSolidMat.color.setHex(liv.wing ?? liv.primary);
    }

    this.secMat.color.setHex(liv.secondary);
    this.rwFlapMat.map = getRearWingFlapTexture(key, liv);
    this.rwFlapMat.needsUpdate = true;
    this.fwMainMat.map = getFrontWingMainTexture(key, liv);
    this.fwMainMat.needsUpdate = true;
    if (this.fwFlap2Mat) {
      this.fwFlap2Mat.map = getFrontWingFlapTexture(key, liv, 2);
      this.fwFlap2Mat.needsUpdate = true;
    }
    if (this.fwFlap3Mat) {
      this.fwFlap3Mat.map = getFrontWingFlapTexture(key, liv, 3);
      this.fwFlap3Mat.needsUpdate = true;
    }
    if (this.finNumMat) {
      this.finNumMat.map = getDecalSheetTexture(key, liv);
      this.finNumMat.needsUpdate = true;
    }
    this.accentMat.color.setHex(liv.accent);
  }

  setCompound(key) {
    if (this.isGhost) return;
    // Also recognize a new set when wear is disabled (always zero).
    if (this.tireFinish) this.tireFinish.fitted = true;
    const hex = COMPOUND_HEX[key] || COMPOUND_HEX.soft;
    fitTread(this.tireMat, key);
    this.sidewallMat.map = getTireSidewallTexture(hex);
    this.sidewallMat.needsUpdate = true;
    if (this.sidewallBlurMat) {
      this.sidewallBlurMat.map = getTireSidewallBlurTexture(hex);
      this.sidewallBlurMat.needsUpdate = true;
    }
    if (this.wheelRingMat) {
      this.wheelRingMat.color.set(hex);
    }
  }

  syncFromPhysics(phys, timeSec) {
    this.root.position.set(phys.x, phys.y, phys.z);
    this.root.rotation.order = 'YXZ';
    this.root.rotation.y = phys.yaw;
    this.root.rotation.x = -phys.roadPitch;
    this.root.rotation.z = -phys.roadBank;

    const spd = Math.abs(phys.speed || 0);
    const sTrack = phys.trackS || 0;
    const toothM = phys.kerbToothPitch || 0.85;
    const kSaw = spd > 1.5 ? Math.sin((sTrack / toothM) * Math.PI * 2) : 0;
    const kL = phys.kerbRumbleLeft || 0;
    const kR = phys.kerbRumbleRight || 0;
    const kSideDiff = kL - kR; // + = left side hammering harder, - = right side hammering harder!
    const kPlank = phys.kerbPlankStrike || 0;
    const kHScale = Math.max(0.15, Math.min(1.5, (phys.kerbHeightMax || 0.052) / 0.056));
    const kerbRollBuzz = spd > 2.0 ? kSideDiff * kSaw * 0.0068 * kHScale : 0;
    const kerbHeaveBuzz = spd > 2.0 ? ((kL + kR) * 0.0014 * kHScale + kPlank * 0.0048) * Math.abs(kSaw) : 0;

    const visHeaveY = VISUAL_RIDE_LIFT + this.getVisualHeave(phys.heave || 0) + kerbHeaveBuzz;
    const visRotX = VISUAL_RAKE_RAD - (phys.pitch || 0);
    const visRotZ = (phys.roll || 0) + kerbRollBuzz;
    this.chassis.position.y = visHeaveY;
    this.chassis.rotation.x = visRotX;
    this.chassis.rotation.z = visRotZ;

    // Scrubbing dulls the release sheen. Keep the last state when a replay
    // sample omits wear; a fresh set explicitly reports zero, even on the same compound.
    if (!this.isGhost && Number.isFinite(phys.avgTireWear)) {
      const wear = THREE.MathUtils.clamp(phys.avgTireWear, 0, 1);
      this.tireMat.roughness = 0.88 + 0.12 * wear;
      this.tireMat.clearcoatRoughness = 0.65 + 0.18 * wear;
    }

    // Crossfade sharp Pirelli sidewall lettering -> smooth shutter-blurred compound ring above ~36 km/h!
    if (!this.isGhost && this.sidewallBlurMat) {
      const blurFrac = Math.max(0, Math.min(1, (spd - 10) / 22));
      this.sidewallBlurMat.opacity = blurFrac;
      this.sidewallMat.opacity = 1.0 - blurFrac * 0.88;
    }

    const wheelDt = this._lastRoadTime == null ? 1 / 60 : Math.min(0.1, Math.abs(timeSec - this._lastRoadTime));
    this._lastRoadTime = timeSec;
    this.tireFinish?.update(phys, wheelDt, this.detailLevel);
    for (let i = 0; i < 4; i++) {
      const w = phys.wheels[i];
      const node = this.wheelNodes[i];

      // Use exact physics front wheel angle (f1Physics already applies subtle physical Ackermann — no double-stacked split!)
      const steer = node.isFront ? w.steerAngle : 0;
      this.steerWheel(i, steer);
      // Subtle dynamic caster camber gain (avoids exaggerating outside-tire lean to 6°+ in wide-angle T-CAM!)
      const casterGain = node.isFront ? w.steerAngle * 0.045 : 0;
      node.steerPivot.rotation.z = node.sideSign * node.baseCamber + casterGain;
      node.spinPivot.rotation.x = w.spinAngle;

      // Wheel height above the road: climbs kerbs, sways gently on asphalt. See wheelTravel.js. The larger movement
      // of the suspension comes from the BODY leaning on its springs (phys.pitch / roll).
      this.wheelTravel.ease(i, wheelTarget({
        lift: w.bumpY || 0,
        rumble: w.rumble || 0,
        fz: w.fz || 2800,
        s: sTrack + (node.isFront ? 1.68 : -1.92),
        side: node.sideSign > 0 ? 0 : 1,
        speed: spd,
        toothM,
      }), wheelDt);

      if (!this.isGhost && !(i > 0 && this.sharedBrakeDisc)) {
        const glow = Math.max(0, Math.min(1, (w.brakeTemp - 640) / 420));
        this.brakeDiscMats[i].emissiveIntensity = Math.pow(glow, 2.3) * 4.4;
        this.brakeDiscMats[i].emissive.setHSL(0.012 + glow * 0.060, 1.0, 0.36 + glow * 0.24);
      }
    }

    this.placeWheels(phys.roadWarp);
    // Re-aim all 18 carbon double-wishbone & pushrod arms dynamically to live single-wheel travel & raked chassis!
    this.updateSuspensionLinks(visHeaveY, visRotX, visRotZ);

    // Critically-damped 2nd-order driver helmet neck model:
    // Stone-still when parked (zero boiling-egg Lissajous tremor!), expressive response to turns, braking & acceleration!
    if (this.helmetGrp) {
      const hDt = this._lastSyncTime === null
        ? 1 / 60
        : Math.max(0.001, Math.min(0.04, Math.abs(timeSec - this._lastSyncTime) || 1 / 60));
      this._lastSyncTime = timeSec;

      const ay = phys.ayFilt || 0; // lateral accel m/s² (+ right turn -> head pulled outward left +X)
      const ax = phys.axFilt || 0; // longitudinal accel m/s² (- braking -> forward dip, + accel -> head pressed back)
      const stIn = phys.steerInput || 0;
      const shiftKick = (phys.upshiftTimer || 0) > 0 ? -0.032 : (phys.downshiftTimer || 0) > 0 ? 0.022 : 0;

      // 1) Look-to-apex yaw (driver glances smoothly into the turn, up to ±19.5°)
      const tYaw = Math.max(-0.34, Math.min(0.34, -stIn * 0.27 - ay * 0.0022));
      // 2) Lateral G-force neck tilt leaning outward toward padded Alcantara headrest (up to ±12.6°, zero roll when parked!)
      const tRoll = Math.max(-0.22, Math.min(0.22, -ay * 0.0046));
      // 3) Asymmetric longitudinal pitch (strong rearward press under launch/accel + deep forward dip under -5G braking!)
      const rawPitch = ax >= 0 ? -ax * 0.0078 : -ax * 0.0054;
      const tPitch = Math.max(-0.15, Math.min(0.25, rawPitch + shiftKick));
      // 4) Physical neck translation against headrest & HANS tether
      const tX = Math.max(-0.028, Math.min(0.028, ay * 0.00072));
      const tZ = Math.max(-0.020, Math.min(0.028, ax >= 0 ? -ax * 0.0011 : -ax * 0.00062));

      // Near-critically damped spring integration (zeta = 0.86 -> muscular weight & organic settle, zero oscillation!)
      const stepSpring = (val, vel, target, omega, zeta) => {
        const acc = omega * omega * (target - val) - 2 * zeta * omega * vel;
        const nVel = vel + acc * hDt;
        const nVal = val + nVel * hDt;
        return [nVal, nVel];
      };
      [this._hYaw, this._hYawVel] = stepSpring(this._hYaw, this._hYawVel, tYaw, 11.5, 0.90);
      [this._hRoll, this._hRollVel] = stepSpring(this._hRoll, this._hRollVel, tRoll, 9.8, 0.86);
      [this._hPitch, this._hPitchVel] = stepSpring(this._hPitch, this._hPitchVel, tPitch, 10.6, 0.85);

      const posAlpha = 1 - Math.exp(-12 * hDt);
      this._hX += (tX - this._hX) * posAlpha;
      this._hZ += (tZ - this._hZ) * posAlpha;

      // Side-biased helmet bump & subtle roll tremor strictly when crossing kerbs at speed (0.000m when parked/smooth!)
      const kerbBumpY = spd > 4.0 ? ((phys.kerbRumbleAudio || 0) * kHScale * 0.0011 + kPlank * 0.0018) * kSaw : 0;
      const kerbHelmetRoll = spd > 4.0 ? kSideDiff * kSaw * 0.0085 * kHScale : 0;

      this.helmetGrp.position.set(
        this._hBasePos.x + this._hX,
        this._hBasePos.y + kerbBumpY - Math.max(0, this._hPitch) * 0.048,
        this._hBasePos.z + this._hZ
      );
      this.helmetGrp.rotation.set(this._hPitch, this._hYaw, this._hRoll + kerbHelmetRoll);
    }

    // 2026 Active Aero: smoothly flatten BOTH rear AND upper front wing flaps in Straight Mode!
    if (this.drsFlap) {
      const targetRear = phys.drsActive ? -0.46 : 0;
      this.drsFlap.rotation.x += (targetRear - this.drsFlap.rotation.x) * 0.35;
    }
    if (this.frontFlap2 && this.frontFlap3) {
      const at = phys.drsActive ? 'open' : 'rest';
      const targetF2 = FRONT_WING.flap2Hinge[at];
      const targetF3 = FRONT_WING.flap3Hinge[at];
      this.frontFlap2.rotation.x += (targetF2 - this.frontFlap2.rotation.x) * 0.35;
      this.frontFlap3.rotation.x += (targetF3 - this.frontFlap3.rotation.x) * 0.35;
    }

    const flash = phys.brake > 0.15 || phys.ersActive ? (Math.sin(timeSec * 24) > 0 ? 3.8 : 0.45) : 0.95;
    this.rainLightMat.emissiveIntensity = phys.rain ? (Math.sin(timeSec * 18) > 0 ? 5 : 1.6) : flash;

    if (this.steeringWheelSpin) {
      // Critically-damped 2nd-order visual steering spring (±64° travel): glides like an analog wheel on keyboard taps!
      const swDt = this._lastSwVisTime == null
        ? 1 / 60
        : Math.max(0.001, Math.min(0.04, Math.abs(timeSec - this._lastSwVisTime) || 1 / 60));
      this._lastSwVisTime = timeSec;
      // (1.12 rad, 64 degrees, at full lock. The owner asked for more than 0.88 and 0.98: this is only what the wheel
      // shows, not how the car steers. The cockpit's opening is wide enough beside the wheel for the wrists at this angle.)
      const targetSw = phys.steerInput * SW_SHOWN_LOCK;
      const omegaSw = 21.0;
      const zetaSw = 0.95;
      const swCur = this._swVisAngle ?? targetSw;
      const swVel = this._swVisVel ?? 0;
      const swAcc = omegaSw * omegaSw * (targetSw - swCur) - 2 * zetaSw * omegaSw * swVel;
      this._swVisVel = swVel + swAcc * swDt;
      this._swVisAngle = swCur + this._swVisVel * swDt;
      // Tactile FFB steering wheel chatter biased to the front tire riding a raised kerb (zero on flat painted lines!)
      const frontKerbH = Math.max(phys.wheels[0]?.kerbHeight || 0, phys.wheels[1]?.kerbHeight || 0);
      const swKerbJitter = (spd > 4.0 && frontKerbH > 0.015 && (phys.kerbRumbleFront || 0) > 0.08)
        ? (kSideDiff !== 0 ? Math.sign(kSideDiff) * (0.45 + 0.55 * kSaw) : kSaw) * (phys.kerbRumbleFront || 0) * Math.min(1.4, frontKerbH / 0.056) * 0.026
        : 0;
      this.steeringWheelSpin.rotation.z = this._swVisAngle + swKerbJitter;
      // The right thumb goes to the boost button while the boost key is held (and comes back when it is let go)
      if (this.boostThumbHand?.morphTargetInfluences) {
        const want = (phys.ersHeld ?? phys.ersActive) ? 1 : 0;
        this._thumbPress = (this._thumbPress ?? 0) + (want - (this._thumbPress ?? 0)) * Math.min(1, swDt * (want ? 22 : 12));
        this.boostThumbHand.morphTargetInfluences[0] = this._thumbPress;
      }
      this._updateDriverArms();
      if (this.wheelFace) {
        const down = Math.max(0, ((this._thumbPress ?? 0) - 0.7) / 0.3);
        this.wheelFace.update(phys, timeSec, down, this.refreshWheelDisplay);
        this.refreshWheelDisplay = false;
      }
    }
  }
}
