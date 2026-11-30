import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  buildFia2026Fuselage,
  buildFia2026AirboxAndCover,
  buildFia2026Sidepod,
  buildFia2026FloorAndBargeboard,
  buildFia2026FrontWing,
  buildFia2026RearWing,
  buildFia2026Halo,
  buildFia2026WheelCover,
  buildFia2026MirrorShell,
  buildFia2026Helmet,
} from './fia2026Geometry.js';

export const LIVERIES = {
  brasil: {
    name: 'Brasil Emerald',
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
    primary: 0xf96800,
    secondary: 0x11151d,
    accent: 0x22d3ee,
    hexPrimary: '#f96800',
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
    primary: 0xcbd5e1,
    secondary: 0x00d2be,
    accent: 0x0f131a,
    hexPrimary: '#cbd5e1',
    hexPrimaryDark: '#64748b',
    hexSecondary: '#00d2be',
    hexAccent: '#0f131a',
    gloveHex: 0x00d2be,
    number: '44',
    metalness: 0.78,
    roughness: 0.16,
  },
  cobalt: {
    name: 'Midnight Bull',
    primary: 0x0e183b,
    secondary: 0xfacc15,
    accent: 0xdc2626,
    hexPrimary: '#0e183b',
    hexPrimaryDark: '#070c20',
    hexSecondary: '#facc15',
    hexAccent: '#dc2626',
    gloveHex: 0xfacc15,
    number: '1',
    metalness: 0.36,
    roughness: 0.22,
  },
  aston: {
    name: 'British Racing Green',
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
    primary: 0xeef2f6,
    secondary: 0xef4444,
    accent: 0x111318,
    hexPrimary: '#eef2f6',
    hexPrimaryDark: '#94a3b8',
    hexSecondary: '#ef4444',
    hexAccent: '#111318',
    gloveHex: 0xef4444,
    number: '27',
    metalness: 0.20,
    roughness: 0.22,
  },
  sauber: {
    name: 'Volt Carbon',
    primary: 0x161a20,
    secondary: 0x4ae54a,
    accent: 0x4ae54a,
    hexPrimary: '#161a20',
    hexPrimaryDark: '#0a0d11',
    hexSecondary: '#4ae54a',
    hexAccent: '#4ae54a',
    gloveHex: 0x4ae54a,
    number: '5',
    metalness: 0.30,
    roughness: 0.24,
  },
  fia2026: {
    name: 'FIA 2026 Concept',
    primary: 0x09347a,
    secondary: 0xfacc15,
    accent: 0xea580c,
    hexPrimary: '#09347a',
    hexPrimaryDark: '#041c47',
    hexSecondary: '#facc15',
    hexAccent: '#ea580c',
    gloveHex: 0xfacc15,
    number: '26',
    metalness: 0.38,
    roughness: 0.16,
  },
};

const COMPOUND_HEX = {
  soft: '#ff2e3a',
  medium: '#ffd000',
  hard: '#f1f5f9',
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

/** High-resolution 18-inch Pirelli P Zero F1 slick tire with plump rounded shoulders */
function createTireProfileGeometry(radius, width) {
  const hw = width * 0.5;
  const rRim = radius * 0.615;
  const pts = [
    new THREE.Vector2(rRim, -hw * 0.88),
    new THREE.Vector2(radius * 0.69, -hw * 0.96),
    new THREE.Vector2(radius * 0.79, -hw * 1.012),
    new THREE.Vector2(radius * 0.885, -hw * 1.022),
    new THREE.Vector2(radius * 0.958, -hw * 0.962),
    new THREE.Vector2(radius * 0.993, -hw * 0.84),
    new THREE.Vector2(radius, -hw * 0.62),
    new THREE.Vector2(radius, hw * 0.62),
    new THREE.Vector2(radius * 0.993, hw * 0.84),
    new THREE.Vector2(radius * 0.958, hw * 0.962),
    new THREE.Vector2(radius * 0.885, hw * 1.022),
    new THREE.Vector2(radius * 0.79, hw * 1.012),
    new THREE.Vector2(radius * 0.69, hw * 0.96),
    new THREE.Vector2(rRim, hw * 0.88),
  ];
  const geo = new THREE.LatheGeometry(pts, 48);
  geo.rotateZ(Math.PI * 0.5);
  return geo;
}

/** Shared static caches across all 10 F1 cars (fast startup + low VRAM!) */
let _sharedTreadTex = null;
let _sharedRotorTex = null;
let _sharedRadCoreTex = null;
let _sharedWheelAoTex = null;
let _sharedGloveTex = null;
let _sharedHaloTex = null;
let _sharedHelmetTopTex = null;
let _sharedCoamingTex = null;
let _sharedWheelCoverTex = null;
const _sidewallCache = new Map();
const _sidewallBlurCache = new Map();
const _liveryTexCache = new Map();
const _sidepodTexCache = new Map();
const _finTexCache = new Map();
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
  g.addColorStop(0, 'rgba(0,0,0,0.98)');
  g.addColorStop(0.45, 'rgba(0,0,0,0.82)');
  g.addColorStop(0.75, 'rgba(0,0,0,0.34)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  // Razor-tight pitch-black rubber contact footprint directly where tire meets asphalt!
  ctx.save();
  ctx.translate(32, 48);
  ctx.scale(19, 26);
  const gc = ctx.createRadialGradient(0, 0, 0.25, 0, 0, 1);
  gc.addColorStop(0, 'rgba(0,0,0,1.0)');
  gc.addColorStop(0.7, 'rgba(0,0,0,0.92)');
  gc.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gc;
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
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
function getHelmetCrownTexture() {
  if (_sharedHelmetTopTex) return _sharedHelmetTopTex;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  // Rich metallic pearl-gold base gradient
  const baseG = ctx.createLinearGradient(0, 0, 0, 512);
  baseG.addColorStop(0.0, '#10243d'); // deep metallic sapphire pole core
  baseG.addColorStop(0.16, '#008749'); // emerald racing halo around crown
  baseG.addColorStop(0.24, '#f5c400'); // warm metallic Senna gold
  baseG.addColorStop(1.0, '#eab308');
  ctx.fillStyle = baseG;
  ctx.fillRect(0, 0, 512, 512);

  // Crisp white & gold concentric crown accent rings (immediately visible from T-CAM above!)
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 52, 512, 8);
  ctx.fillStyle = '#ffd000';
  ctx.fillRect(0, 62, 512, 10);
  ctx.fillStyle = '#071320';
  ctx.fillRect(0, 114, 512, 10);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 124, 512, 6);

  // Twin sweeping carbon-black aero crown speed stripes & intake vents facing forward/up
  ctx.fillStyle = '#0e141d';
  ctx.fillRect(184, 72, 26, 52);
  ctx.fillRect(302, 72, 26, 52);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(190, 78, 14, 6);
  ctx.fillRect(308, 78, 14, 6);

  // Upper crown crisp motorsport wordmark & shield accent (positioned right in T-CAM visible latitude!)
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'italic 900 26px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('BRASIL GP', 256, 94);

  // Subtle geometric chevron stripe across brow (y=155..205)
  ctx.fillStyle = '#007a3d';
  ctx.beginPath();
  ctx.moveTo(0, 168);
  ctx.lineTo(256, 148);
  ctx.lineTo(512, 168);
  ctx.lineTo(512, 186);
  ctx.lineTo(256, 166);
  ctx.lineTo(0, 186);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#0b3b9c';
  ctx.beginPath();
  ctx.moveTo(0, 188);
  ctx.lineTo(256, 168);
  ctx.lineTo(512, 188);
  ctx.lineTo(512, 200);
  ctx.lineTo(256, 180);
  ctx.lineTo(0, 200);
  ctx.closePath();
  ctx.fill();

  // Classic lower Senna side stripes
  ctx.fillStyle = '#008749';
  ctx.fillRect(0, 266, 512, 34);
  ctx.fillStyle = '#0b3b9c';
  ctx.fillRect(0, 312, 512, 26);

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  _sharedHelmetTopTex = t;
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
      const v = Math.max(22, Math.min(62, Math.round(38 + foldWave + diagCrease + twill + grain * 5)));
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
      ctx.fillRect(x, y, 2, 2);
    }
  }
  // Subtle quilted fireproof FIA horizontal baffle seams
  for (let y = 32; y < 512; y += 44) {
    const grad = ctx.createLinearGradient(0, y - 6, 0, y + 8);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.45, 'rgba(0,0,0,0.34)');
    grad.addColorStop(0.65, 'rgba(255,255,255,0.035)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, y - 6, 512, 14);
  }
  // Subtle muted dark-emerald under-arm panel + delicate twin grey stitch threads (NOT bright neon hose stripe!)
  ctx.fillStyle = 'rgba(11, 68, 40, 0.36)';
  ctx.fillRect(216, 0, 80, 512);
  ctx.strokeStyle = 'rgba(195, 205, 218, 0.22)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 4]);
  for (const sx of [216, 296]) {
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
      const fold = Math.sin(v * 6.0 + Math.sin(u * 2.0) * 0.7) * 0.42
        + Math.sin(v * 11.0 - u * 1.0) * 0.22
        + Math.sin(u * 48.0) * Math.cos(v * 48.0) * 0.14;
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

/** 512x512 Pirelli P Zero sidewall decal sized strictly onto the rubber ring OUTSIDE the 18" alloy rim lip! */
function getTireSidewallTexture(compoundHex) {
  if (_sidewallCache.has(compoundHex)) return _sidewallCache.get(compoundHex);
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 512, 512);

  // Subtle dark ribbed rubber sidewall band (inner rim edge at r=164, outer shoulder at r=246)
  ctx.strokeStyle = 'rgba(18, 20, 25, 0.94)';
  ctx.lineWidth = 74;
  ctx.beginPath();
  ctx.arc(256, 256, 206, 0, Math.PI * 2);
  ctx.stroke();

  // Crisp signature compound color twin arc brackets right on mid-sidewall (r=196)
  ctx.strokeStyle = compoundHex;
  ctx.lineWidth = 12;
  ctx.lineCap = 'round';
  for (const [a0, a1] of [[0.32, 1.24], [1.89, 2.82], [3.46, 4.38], [5.03, 5.96]]) {
    ctx.beginPath();
    ctx.arc(256, 256, 194, a0, a1);
    ctx.stroke();
  }

  const drawArcText = (str, radius, startAng, step, color, size = 21) => {
    ctx.save();
    ctx.fillStyle = color;
    ctx.font = `900 ${size}px -apple-system, BlinkMacSystemFont, sans-serif`;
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
  // Positioned cleanly in the 4 gaps between the red arcs (r = 219 — safely on outer rubber!)
  drawArcText('P ZERO', 220, -0.28, 0.112, '#ffffff', 22);
  drawArcText('P ZERO', 220, Math.PI - 0.28, 0.112, '#ffffff', 22);
  drawArcText('PIRELLI', 220, Math.PI * 0.5 - 0.31, 0.104, compoundHex, 21);
  drawArcText('PIRELLI', 220, Math.PI * 1.5 - 0.31, 0.104, compoundHex, 21);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  _sidewallCache.set(compoundHex, tex);
  return tex;
}

/** High-speed rotational shutter-blurred Pirelli sidewall ring (crossfaded above ~45 km/h to eliminate strobing!) */
function getTireSidewallBlurTexture(compoundHex) {
  if (_sidewallBlurCache.has(compoundHex)) return _sidewallBlurCache.get(compoundHex);
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 512, 512);

  // Dark satin rubber sidewall base
  ctx.strokeStyle = 'rgba(18, 20, 25, 0.94)';
  ctx.lineWidth = 74;
  ctx.beginPath();
  ctx.arc(256, 256, 206, 0, Math.PI * 2);
  ctx.stroke();

  // Continuous silky motion-blurred compound stripe ring (exact high-speed onboard shutter look!)
  ctx.save();
  ctx.globalAlpha = 0.88;
  ctx.strokeStyle = compoundHex;
  ctx.lineWidth = 11;
  ctx.beginPath();
  ctx.arc(256, 256, 194, 0, Math.PI * 2);
  ctx.stroke();

  // Soft outer ghosted lettering streak ring
  ctx.globalAlpha = 0.24;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.arc(256, 256, 220, 0, Math.PI * 2);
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
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  // Deep satin-matte charcoal Pirelli F1 slick rubber (matches FIA 2026 studio & trackside realism!)
  ctx.fillStyle = '#14171d';
  ctx.fillRect(0, 0, 256, 256);
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0.00, 'rgba(6,8,12,0.52)');
  g.addColorStop(0.24, 'rgba(32,36,42,0.18)');
  g.addColorStop(0.50, 'rgba(40,44,52,0.16)');
  g.addColorStop(0.76, 'rgba(32,36,42,0.18)');
  g.addColorStop(1.00, 'rgba(6,8,12,0.52)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4200; i++) {
    const v = 16 + ((i * 37) % 16);
    ctx.fillStyle = `rgba(${v},${v + 1},${v + 2},0.22)`;
    ctx.fillRect((i * 73) % 256, (i * 139) % 256, 2, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  _sharedTreadTex = t;
  return t;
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
 * Smooth FIA 2026 aerodynamic matte-charcoal wheel cover texture with subtle recessed vent slots!
 */
function getWheelCoverTexture() {
  if (_sharedWheelCoverTex) return _sharedWheelCoverTex;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  // Radial satin charcoal-to-graphite metallic dish gradient
  const rg = ctx.createRadialGradient(256, 256, 48, 256, 256, 252);
  rg.addColorStop(0.0, '#12151b');
  rg.addColorStop(0.32, '#1c2028');
  rg.addColorStop(0.68, '#282d38');
  rg.addColorStop(0.88, '#171a22');
  rg.addColorStop(1.0, '#10131a');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle concentric machined ridge grooves
  for (const r of [112, 168, 218, 238]) {
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(256, 256, r, 0, Math.PI * 2); ctx.stroke();
  }
  // 10 crisp small recessed brake-ventilation holes around r=154 (matches FIA 2026 wheel covers!)
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    const vx = 256 + Math.cos(a) * 154;
    const vy = 256 + Math.sin(a) * 154;
    ctx.fillStyle = '#06080c';
    ctx.beginPath(); ctx.arc(vx, vy, 8.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  _sharedWheelCoverTex = t;
  return t;
}

/**
 * Ported directly from the Nano Banana 4-view blueprint + dedicated FIA 2026 contour-stripe livery!
 * Uses flipY = false so v = 0 (NOSE, z = +2.905) maps directly to canvas y = 0,
 * and u = 0.25 (TOP SPINE, x = 256) reads upright & left-to-right from above/front!
 */
function getLiveryBodyTexture(liveryKey, liv) {
  if (_liveryTexCache.has(liveryKey)) return _liveryTexCache.get(liveryKey);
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
    // FIA 2026 Concept contour stripes: sweeping Yellow -> Orange -> Red tri-band along nose flanks & engine cover shoulder!
    // u=0/1 is LEFT (+X), u=0.5 is RIGHT (-X), u=0.25 is TOP SPINE!
    const drawTriBand = (xCenter, dir) => {
      // Runs smoothly from nose tip (y=40) along upper-mid flank to rear tail (y=1920)
      const bands = [
        [0, 14, '#facc15'],      // upper bright yellow contour line
        [dir * 18, 11, '#fb923c'], // mid warm orange stripe
        [dir * 32, 9, '#dc2626'],  // lower crimson accent stripe
      ];
      for (const [xOff, w, col] of bands) {
        ctx.fillStyle = col;
        ctx.fillRect(xCenter + xOff - w * 0.5, 48, w, 1860);
      }
    };
    drawTriBand(88, -1);   // Left upper flank (u ≈ 0.086)
    drawTriBand(424, 1);   // Right upper flank (u ≈ 0.414)

    // Crisp yellow leading nose-tip arc wrapping cleanly around the spoon nose!
    ctx.fillStyle = '#facc15';
    ctx.fillRect(85, 8, 342, 22);
    ctx.fillStyle = '#ea580c';
    ctx.fillRect(92, 30, 328, 12);

    // Subtle crisp white circular FIA-inspired roundel on nose tip (y ≈ 115) & "26" racing badge (y ≈ 390)!
    ctx.save();
    ctx.translate(256, 122);
    ctx.rotate(Math.PI);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(0, 0, 34, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 22px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('FIA', 0, 1);
    ctx.restore();

    ctx.save();
    ctx.translate(256, 388);
    ctx.rotate(Math.PI);
    ctx.fillStyle = '#facc15';
    ctx.font = 'italic 900 84px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('26', 0, 0);
    ctx.restore();
  } else {
    // Sleek cobalt blue lower nosecone flank wedges + razor-sharp gold pinstripe (exact Nano Banana 3/4 hero!)
    ctx.fillStyle = liv.hexAccent;
    ctx.fillRect(0, 160, 74, 880);
    ctx.fillRect(946, 160, 78, 880);
    ctx.fillRect(438, 160, 148, 880);

    ctx.fillStyle = liv.hexSecondary;
    ctx.fillRect(72, 95, 11, 1020);
    ctx.fillRect(938, 95, 11, 1020);
    ctx.fillRect(428, 95, 11, 1020);
    ctx.fillRect(584, 95, 11, 1020);

    // Subtle gold leading nose-tip trim accent arc
    ctx.fillStyle = liv.hexAccent;
    ctx.fillRect(150, 0, 212, 34);
    ctx.fillStyle = liv.hexSecondary;
    ctx.fillRect(140, 32, 232, 9);

    // Forward nosecone crisp white "INTERLAGOS" badge — rotated 180 deg to read upright from front & 3/4 hero cameras!
    ctx.save();
    ctx.translate(256, 298);
    ctx.rotate(Math.PI);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 26px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('INTERLAGOS', 0, 0);
    ctx.restore();

    // Bold iconic white racing number on the front nose ahead of the suspension
    ctx.save();
    ctx.translate(256, 520);
    ctx.rotate(Math.PI);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'italic 900 96px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(liv.number, 0, 0);
    ctx.restore();
  }

  // Subtle metallic highlight spine shading & authentic crisp F1 panel seam lines
  ctx.strokeStyle = 'rgba(0,0,0,0.18)';
  ctx.lineWidth = 2.0;
  for (const sy of [220, 440, 720, 1120, 1540]) {
    ctx.beginPath(); ctx.moveTo(0, sy); ctx.lineTo(1024, sy); ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.flipY = false; // v = 0 (NOSE!) stays at canvas y = 0!
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  _liveryTexCache.set(liveryKey, tex);
  return tex;
}

/** Sidepod outer flank texture featuring crisp swooping contour bands! */
function getSidepodTexture(liveryKey, liv, sideSign) {
  const cacheKey = `${liveryKey}_${sideSign}`;
  if (_sidepodTexCache.has(cacheKey)) return _sidepodTexCache.get(cacheKey);
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1024;
  const ctx = c.getContext('2d');

  ctx.fillStyle = liv.hexPrimary;
  ctx.fillRect(0, 0, 1024, 1024);

  if (liveryKey === 'fia2026') {
    // Sweeping FIA 2026 upper yellow shoulder stripe + curved lower orange & crimson undercut contour stripes!
    // podL (sideSign>0): outer flank is u≈0 (0..180) and u≈1 (840..1024); upper deck u=0.05..0.28, lower undercut u=0.80..0.98
    // podR (sideSign<0): outer flank is u≈0.50 (340..680); upper deck u=0.28..0.48, lower undercut u=0.52..0.72
    const drawCurvedStripe = (xFn, width, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 0; i <= 40; i++) {
        const t = i / 40;
        const y = 18 + t * 980;
        const x = xFn(t);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };
    if (sideSign > 0) {
      // Upper yellow contour sweeping cleanly along the sidepod shoulder deck
      drawCurvedStripe((t) => 115 + Math.sin(t * Math.PI) * 32, 18, '#fef08a');
      // Lower sweeping orange & red contour band flowing down around sidepod belly and rising aft
      drawCurvedStripe((t) => 12 + Math.sin(t * Math.PI * 0.9) * 20, 22, '#fb923c');
      drawCurvedStripe((t) => 992 - Math.sin(t * Math.PI * 0.9) * 18, 12, '#dc2626');
    } else {
      drawCurvedStripe((t) => 397 - Math.sin(t * Math.PI) * 32, 18, '#fef08a');
      drawCurvedStripe((t) => 500 - Math.sin(t * Math.PI * 0.9) * 20, 22, '#fb923c');
      drawCurvedStripe((t) => 532 + Math.sin(t * Math.PI * 0.9) * 18, 12, '#dc2626');
    }
    // Clean dark matte lower floor belly
    ctx.fillStyle = '#0c1018';
    ctx.fillRect(680, 0, 145, 1024);
  } else {
    ctx.fillStyle = liv.hexAccent;
    if (sideSign > 0) {
      ctx.fillRect(790, 40, 185, 920);
      ctx.fillStyle = liv.hexSecondary;
      ctx.fillRect(965, 30, 16, 940);
    } else {
      ctx.fillRect(540, 40, 185, 920);
      ctx.fillStyle = liv.hexSecondary;
      ctx.fillRect(528, 30, 16, 940);
    }
    ctx.fillStyle = '#0e1218';
    ctx.fillRect(680, 0, 130, 1024);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  _sidepodTexCache.set(cacheKey, tex);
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

/** Vertical Shark Fin "#12" racing number decal (transparent background so it sits flush on painted fin!) */
function getFinNumberTexture(liveryKey, liv) {
  if (_finTexCache.has(liveryKey)) return _finTexCache.get(liveryKey);
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 160;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 160);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'italic 900 116px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(liv.number, 128, 84);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  _finTexCache.set(liveryKey, tex);
  return tex;
}

/** Front wing mainplane texture (FIA 2026: deep royal blue painted mainplane + bold yellow leading-edge trim!) */
function getFrontWingMainTexture(liveryKey, liv) {
  if (_fwMainTexCache.has(liveryKey)) return _fwMainTexCache.get(liveryKey);
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (liveryKey === 'fia2026') {
    ctx.fillStyle = liv.hexPrimary;
    ctx.fillRect(0, 0, 512, 128);
    // Bold bright yellow leading edge on both top (v≈0) and bottom (v≈1) wraps of the airfoil!
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, 0, 512, 18);
    ctx.fillRect(0, 110, 512, 18);
  } else {
    ctx.fillStyle = '#151920';
    ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = liv.hexAccent;
    ctx.fillRect(190, 0, 132, 34);
    ctx.fillStyle = liv.hexSecondary;
    ctx.fillRect(0, 108, 512, 10);
    ctx.fillRect(0, 10, 512, 8);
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
  ctx.fillStyle = liv.hexPrimary;
  ctx.fillRect(0, 0, 512, 128);
  if (liveryKey === 'fia2026') {
    const edgeCol = slotIdx === 2 ? '#fb923c' : '#dc2626';
    ctx.fillStyle = edgeCol;
    ctx.fillRect(0, 0, 512, 16);
    ctx.fillRect(0, 112, 512, 16);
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
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d');

  const drawPanel = (y0, invert180) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, y0, 512, 128);
    ctx.clip();

    ctx.fillStyle = liv.hexPrimary;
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

      const ink = liv.hexPrimary === '#eef2f6' || liv.hexPrimary === '#cbd5e1' ? '#090d14' : '#ffffff';
      ctx.translate(256, y0 + 64);
      if (invert180) ctx.scale(-1, -1);
      ctx.fillStyle = ink;
      ctx.font = 'italic 900 54px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('BRASIL GP', 0, 2);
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

// Shared static high-res geometries across all F1 cars (Exact FIA 2026 Concept Spec!)
let _sharedGeos = null;
function getSharedGeos() {
  if (_sharedGeos) return _sharedGeos;

  // 1. Unified FIA 2026 Monocoque (Drooping Spoon Nose -> Recessed U-Cockpit -> Dolphin Engine Cover)
  const fuselage = buildFia2026Fuselage();

  // 1b. Rounded Horseshoe/Oval Airbox Hood + Continuous Dolphin-Back Engine Cover (NO boxy hexagon, NO shark fin!)
  const { airboxOuter, airboxLip, airboxDuct, airboxNeck } = buildFia2026AirboxAndCover();

  // 2. Seamless Teardrop Downwash Sidepods + Integrated Overbite Crescent Radiator Inlets!
  const sideL = buildFia2026Sidepod(1);
  const sideR = buildFia2026Sidepod(-1);

  // 3. Flat Carbon Floor + Single Sculpted Sweeping In-Wash Bargeboard & Floor-Edge Scroll!
  const { floor, bargeboardL, bargeboardR } = buildFia2026FloorAndBargeboard();

  // 4. Sculpted 3-Element Gull-Wing Front Wing + Curved Endplates + S-Curved Outwash Footplates!
  const { fwMain, fwFlap2, fwFlap3, fwEndplate, fwFootplateL, fwFootplateR } = buildFia2026FrontWing();

  // 5. Sculpted 3-Element FIA 2026 Rear Wing + Curved Full-Skirted Endplates!
  const { rwMain, rwMidFlap, rwTopFlap, rwEndplateL, rwEndplateR } = buildFia2026RearWing();

  // 6. Sculpted Painted Body-Color FIA 2026 Halo (Elliptical Airfoil Hoop + Flared Front Pillar!)
  const halo = buildFia2026Halo();

  // 7. Tires (18-inch 720mm outer diameter — preserved exactly so physics ride height stays untouched!)
  const frontTire = createTireProfileGeometry(0.36, 0.32);
  const rearTire = createTireProfileGeometry(0.36, 0.415);

  // 8. Butterfly carbon F1 steering wheel
  const swShape = new THREE.Shape();
  swShape.moveTo(-0.142, 0.068);
  swShape.quadraticCurveTo(0, 0.090, 0.142, 0.068);
  swShape.quadraticCurveTo(0.158, 0.042, 0.150, 0.018);
  swShape.quadraticCurveTo(0.128, -0.005, 0.152, -0.026);
  swShape.quadraticCurveTo(0.156, -0.062, 0.120, -0.078);
  swShape.lineTo(0.088, -0.065);
  swShape.lineTo(0.068, -0.046);
  swShape.lineTo(-0.068, -0.046);
  swShape.lineTo(-0.088, -0.065);
  swShape.lineTo(-0.120, -0.078);
  swShape.quadraticCurveTo(-0.156, -0.062, -0.152, -0.026);
  swShape.quadraticCurveTo(-0.128, -0.005, -0.150, 0.018);
  swShape.quadraticCurveTo(-0.158, 0.042, -0.142, 0.068);
  const swPlate = new THREE.ExtrudeGeometry(swShape, { depth: 0.020, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2 });
  {
    const uv = swPlate.attributes.uv;
    const p = swPlate.attributes.position;
    for (let i = 0; i < p.count; i++) {
      uv.setXY(i, (p.getX(i) + 0.165) / 0.33, (p.getY(i) + 0.085) / 0.18);
    }
    uv.needsUpdate = true;
  }

  // 9. FIA 2026 Smooth Domed Aerodynamic Wheel Covers!
  const wheelCoverFL = buildFia2026WheelCover(0.320, 1);
  const wheelCoverFR = buildFia2026WheelCover(0.320, -1);
  const wheelCoverRL = buildFia2026WheelCover(0.415, 1);
  const wheelCoverRR = buildFia2026WheelCover(0.415, -1);

  // 10. Rear Venturi diffuser strakes
  const strakeParts = [];
  for (const sx of [-0.42, -0.26, -0.12, 0.12, 0.26, 0.42]) {
    const b = new THREE.BoxGeometry(0.014, 0.145, 0.46);
    b.translate(sx, 0.112, -2.08);
    strakeParts.push(b);
  }
  const diffStrakes = mergeSimpleGeos(strakeParts);
  for (const p of strakeParts) p.dispose();

  // 11. Sleek FIA 2026 rounded-trapezoid F1 wing mirror housing + normalized-UV glass lens!
  const { mirrorShell, mirrorGlass } = buildFia2026MirrorShell();

  // 12. Sculpted Aerodynamic Modern F1 Helmet (angular chinbar, recessed eyeport, curved visor, Zylon brow, rear spoiler!)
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
    airboxOuter,
    airboxLip,
    airboxDuct,
    airboxNeck,
    podL: sideL.podGeo,
    podR: sideR.podGeo,
    podInletL: sideL.inlet,
    podInletR: sideR.inlet,
    floor,
    bargeboardL,
    bargeboardR,
    fwMain,
    fwFlap2,
    fwFlap3,
    fwEndplate,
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
// Crisp static clearances with FULL round unclipped tires sitting cleanly on y=0!
const VISUAL_RIDE_LIFT = 0.042;  // +42mm sprung chassis lift above asphalt (~1.2cm higher than v1!)
const VISUAL_RAKE_RAD = 0.0085;  // +0.49° positive forward rake (rear diffuser higher than nose)
const VISUAL_HUB_SHIFT = 0.015;  // matches loadedDrop = 0.000 (full round tire profile!)

export class F1CarModel {
  constructor(carbonMap, options = {}) {
    this.isGhost = Boolean(options.ghost);
    this.isAI = Boolean(options.isAI);
    this.carbonNormal = options.carbonNormal || null;
    this.flakeNormal = options.flakeNormal || null;
    this.mirrorTex = options.mirrorTex || null;
    this.carAoMap = options.carAoMap || null;
    this.liveryKey = options.livery || 'brasil';
    const liv = LIVERIES[this.liveryKey] || LIVERIES.brasil;
    this.root = new THREE.Group();
    this.chassis = new THREE.Group();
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
      this.swLedMats = [];
      this.driverArms = [];
      this._buildGhostSilhouette();
      this._batchStaticSubtrees();
      return;
    }

    this.geos = getSharedGeos();
    {
      // Deep saturated metallic pearl-flake paint under crisp liquid-gloss automotive clearcoat
      const flakeScale = new THREE.Vector2(0.055, 0.055);
      this.paintMat = new THREE.MeshPhysicalMaterial({
        map: getLiveryBodyTexture(this.liveryKey, liv),
        normalMap: this.flakeNormal,
        normalScale: flakeScale,
        metalness: liv.metalness,
        roughness: liv.roughness,
        clearcoat: 1.0,
        clearcoatRoughness: 0.028,
        ior: 1.54,
        reflectivity: 1.0,
        envMapIntensity: 1.12,
      });
      this.solidPaintMat = new THREE.MeshPhysicalMaterial({
        color: liv.primary,
        normalMap: this.flakeNormal,
        normalScale: flakeScale,
        metalness: liv.metalness,
        roughness: liv.roughness,
        clearcoat: 1.0,
        clearcoatRoughness: 0.028,
        ior: 1.54,
        envMapIntensity: 1.12,
      });
      this.podMatL = new THREE.MeshPhysicalMaterial({
        map: getSidepodTexture(this.liveryKey, liv, 1),
        normalMap: this.flakeNormal,
        normalScale: flakeScale,
        metalness: liv.metalness,
        roughness: liv.roughness,
        clearcoat: 1.0,
        clearcoatRoughness: 0.028,
        ior: 1.54,
        envMapIntensity: 1.12,
      });
      this.podMatR = new THREE.MeshPhysicalMaterial({
        map: getSidepodTexture(this.liveryKey, liv, -1),
        normalMap: this.flakeNormal,
        normalScale: flakeScale,
        metalness: liv.metalness,
        roughness: liv.roughness,
        clearcoat: 1.0,
        clearcoatRoughness: 0.028,
        ior: 1.54,
        envMapIntensity: 1.12,
      });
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
        metalness: liv.metalness * 0.8,
        roughness: 0.22,
        clearcoat: 0.96,
        clearcoatRoughness: 0.05,
        envMapIntensity: 1.04,
      });
      this.fwMainMat = new THREE.MeshPhysicalMaterial({
        map: getFrontWingMainTexture(this.liveryKey, liv),
        normalMap: this.flakeNormal,
        normalScale: flakeScale,
        metalness: liv.metalness,
        roughness: liv.roughness,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        envMapIntensity: 1.08,
      });
      this.fwFlap2Mat = new THREE.MeshPhysicalMaterial({
        map: getFrontWingFlapTexture(this.liveryKey, liv, 2),
        normalMap: this.flakeNormal,
        normalScale: flakeScale,
        metalness: liv.metalness,
        roughness: liv.roughness,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        envMapIntensity: 1.08,
      });
      this.fwFlap3Mat = new THREE.MeshPhysicalMaterial({
        map: getFrontWingFlapTexture(this.liveryKey, liv, 3),
        normalMap: this.flakeNormal,
        normalScale: flakeScale,
        metalness: liv.metalness,
        roughness: liv.roughness,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        envMapIntensity: 1.08,
      });
      this.wheelCoverMat = new THREE.MeshPhysicalMaterial({
        map: getWheelCoverTexture(),
        color: 0xffffff,
        metalness: 0.24,
        roughness: 0.42,
        clearcoat: 0.25,
        clearcoatRoughness: 0.35,
        envMapIntensity: 0.95,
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
        normalScale: new THREE.Vector2(0.75, 0.75),
        color: 0x0e1118,
        metalness: 0.22,
        roughness: 0.44,
        clearcoat: 0.24,
        clearcoatRoughness: 0.34,
        envMapIntensity: 0.55,
      });
      this.finNumMat = new THREE.MeshBasicMaterial({
        map: getFinNumberTexture(this.liveryKey, liv),
        transparent: true,
        alphaTest: 0.15,
        depthWrite: false,
      });
      const fabricNorm = getFabricNormalMap();
      this.gloveMat = new THREE.MeshStandardMaterial({
        map: getNomexGloveTexture(),
        normalMap: fabricNorm,
        normalScale: new THREE.Vector2(0.55, 0.55),
        color: 0xd0d5dc,
        roughness: 0.95,
        metalness: 0.0,
        envMapIntensity: 0.25,
      });
      this.gloveAccentMat = new THREE.MeshStandardMaterial({
        color: 0x0b4c2c, // muted real FIA woven team fabric accent (zero bright plastic glow!)
        roughness: 0.90,
        metalness: 0.0,
        envMapIntensity: 0.25,
      });
      this.sleeveMat = new THREE.MeshStandardMaterial({
        map: getRaceSuitSleeveTexture(),
        normalMap: fabricNorm,
        normalScale: new THREE.Vector2(0.75, 0.75),
        color: 0xffffff,
        roughness: 0.96,
        metalness: 0.0,
        envMapIntensity: 0.24,
      });
    }

    // Deep satin-matte Pirelli F1 slick rubber (authentic charcoal black, zero pale silvery plastic glare!)
    this.tireMat = this.isGhost
      ? this.paintMat
      : new THREE.MeshPhysicalMaterial({
          map: getTireTreadTexture(),
          color: 0xffffff,
          roughness: 0.74,
          metalness: 0.02,
          clearcoat: 0.03,
          clearcoatRoughness: 0.72,
          envMapIntensity: 0.32,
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
          alphaTest: 0.06,
          roughness: 0.65,
          metalness: 0.06,
          envMapIntensity: 0.8,
          side: THREE.DoubleSide,
        });

    this.sidewallBlurMat = this.isGhost
      ? null
      : new THREE.MeshStandardMaterial({
          map: getTireSidewallBlurTexture(COMPOUND_HEX.soft),
          transparent: true,
          opacity: 0.0,
          depthWrite: false,
          roughness: 0.60,
          metalness: 0.06,
          envMapIntensity: 0.85,
          side: THREE.DoubleSide,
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
    this._hBasePos = new THREE.Vector3(0, 0.692, 0.16);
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
    this._wheelDispY = [0, 0, 0, 0];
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
    this.swLedMats = [];
    this.swScreenCtx = null;
    this.swScreenTex = null;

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
  }

  /** Soften downward aero squat visually (0.55x) while keeping 100% of positive kerb lift intact */
  getVisualHeave(rawHeave = 0) {
    return rawHeave < 0 ? rawHeave * 0.55 : rawHeave;
  }

  /** Re-aim all 18 double-wishbone & pushrod arms from lifted/raked chassis inner mounts to wheel uprights */
  updateSuspensionLinks(chassisY, chassisRotX, chassisRotZ) {
    for (let li = 0; li < this.suspLinks.length; li++) {
      const link = this.suspLinks[li];
      const relY =
        (this._wheelDispY[link.wheelIdx] || 0) +
        VISUAL_HUB_SHIFT -
        chassisY -
        link.outerBase.x * chassisRotZ +
        link.outerBase.z * chassisRotX;
      this._tmpOuter.set(link.outerBase.x, link.outerBase.y + relY, link.outerBase.z);
      this._tmpDir.subVectors(this._tmpOuter, link.inner);
      const curLen = this._tmpDir.length() || link.restLen;
      link.mesh.position.copy(link.inner).addScaledVector(this._tmpDir, 0.5);
      link.mesh.quaternion.setFromUnitVectors(this._tmpUp, this._tmpDir.multiplyScalar(1 / curLen));
      link.mesh.scale.set(0.60, curLen / link.restLen, 1.90);
    }
  }

  /** Ultra-light outer-shell F1 silhouette for the ghost car (~600 tris vs 32,848 tris hero mesh!).
   *  Omits cockpit interior, driver arms/gloves, steering wheel, suspension links, brake rotors,
   *  calipers, wheel spokes, mirrors, radiator cores & diffuser strakes to slash GPU overdraw. */
  _buildGhostSilhouette() {
    const addPart = (geo, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
      const m = new THREE.Mesh(geo, this.paintMat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      m.scale.set(sx, sy, sz);
      this.chassis.add(m);
      return m;
    };

    // 1. Ground-effect floor plank
    addPart(new THREE.BoxGeometry(1.56, 0.032, 3.28), 0, 0.052, -0.24);

    // 2. Tapered low-poly nosecone (+Z forward: +0.62 -> +2.78)
    const noseGeo = new THREE.CylinderGeometry(0.11, 0.27, 2.16, 8, 1);
    noseGeo.rotateX(Math.PI * 0.5);
    addPart(noseGeo, 0, 0.30, 1.70, 0.125, 0, 0, 1.08, 0.62, 1.0);

    // 3. Central monocoque & cockpit waist (+0.66 -> -0.24)
    addPart(new THREE.BoxGeometry(0.56, 0.36, 0.92), 0, 0.36, 0.21);

    // 4. Tapered engine cover & overhead airbox cowling (-0.22 -> -2.20)
    const coverGeo = new THREE.CylinderGeometry(0.14, 0.33, 2.00, 8, 1);
    coverGeo.rotateX(-Math.PI * 0.5);
    addPart(coverGeo, 0, 0.49, -1.20, -0.155, 0, 0, 0.92, 1.04, 1.0);

    // 5. Sleek dorsal sharkfin
    addPart(new THREE.BoxGeometry(0.022, 0.26, 1.48), 0, 0.72, -1.08, -0.09, 0, 0);

    // 6. Twin tapered undercut sidepods (left +X, right -X, tucked inward toward coke-bottle rear)
    for (const s of [-1, 1]) {
      const podGeo = new THREE.CylinderGeometry(0.14, 0.27, 2.18, 8, 1);
      podGeo.rotateX(-Math.PI * 0.5);
      addPart(podGeo, s * 0.54, 0.31, -0.44, -0.075, s * 0.07, 0, 1.06, 0.78, 1.0);
    }

    // 7. Single-element swept Front Wing & endplates (exact z = 2.60, span = 2.00 m)
    addPart(new THREE.BoxGeometry(2.00, 0.036, 0.36), 0, 0.095, 2.60, 0.16, 0, 0);
    for (const s of [-1, 1]) {
      addPart(new THREE.BoxGeometry(0.024, 0.21, 0.44), s * 1.00, 0.14, 2.58, 0.08, 0, s * -0.14);
    }

    // 8. Rear Wing mainplane & endplates (exact z = -2.24, y = 0.80)
    addPart(new THREE.BoxGeometry(0.97, 0.044, 0.32), 0, 0.80, -2.24, 0.22, 0, 0);
    for (const s of [-1, 1]) {
      addPart(new THREE.BoxGeometry(0.026, 0.48, 0.36), s * 0.485, 0.62, -2.18, 0.05, 0, s * -0.10);
    }

    // 9. Simple Halo hoop wrapping around driver helmet dome (no visor, straps, arms, or steering wheel!)
    const haloGeo = new THREE.TorusGeometry(0.32, 0.026, 5, 12, Math.PI);
    haloGeo.rotateX(Math.PI * 0.5);
    addPart(haloGeo, 0, 0.685, 0.06, 0.10, 0, 0, 0.90, 1.0, 1.32);
    addPart(new THREE.SphereGeometry(0.142, 10, 7), 0, 0.688, 0.18);

    // 10. Four clean low-poly outer slick tires (16 radial segments, no spokes/rotors/calipers!)
    const wheelSpecs = [
      { x:  0.84, z:  1.68, w: 0.320 },
      { x: -0.84, z:  1.68, w: 0.320 },
      { x:  0.83, z: -1.92, w: 0.415 },
      { x: -0.83, z: -1.92, w: 0.415 },
    ];
    for (const ws of wheelSpecs) {
      const tGeo = new THREE.CylinderGeometry(0.36, 0.36, ws.w, 16, 1);
      tGeo.rotateZ(Math.PI * 0.5);
      addPart(tGeo, ws.x, 0.345, ws.z);
    }
  }

  _batchStaticSubtrees() {
    this.root.updateMatrixWorld(true);

    // 1. Ghost hologram: all meshes share 1 untextured translucent cyan material and never articulate -> merge into 1 single mesh!
    if (this.isGhost) {
      const geos = [];
      const invRoot = new THREE.Matrix4().copy(this.root.matrixWorld).invert();
      const relMat = new THREE.Matrix4();
      this.root.traverse((obj) => {
        if (!obj.isMesh || !obj.geometry?.attributes?.position) return;
        if (obj.matrixWorld.determinant() <= 1e-8) return;
        const g = obj.geometry.index ? obj.geometry.toNonIndexed() : obj.geometry.clone();
        g.morphAttributes = {};
        if (!g.attributes.normal) g.computeVertexNormals();
        for (const k of Object.keys(g.attributes)) {
          if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
        }
        relMat.multiplyMatrices(invRoot, obj.matrixWorld);
        g.applyMatrix4(relMat);
        geos.push(g);
        obj.geometry.dispose();
      });
      if (geos.length >= 2) {
        const merged = mergeGeometries(geos, false);
        if (merged) {
          merged.computeBoundingSphere();
          merged.computeBoundingBox();
          while (this.root.children.length) this.root.remove(this.root.children[0]);
          const single = new THREE.Mesh(merged, this.paintMat);
          single.castShadow = false;
          single.receiveShadow = false;
          this.root.add(single);
        }
      }
      for (let i = 0; i < geos.length; i++) geos[i].dispose();
      return;
    }

    // 2. Helper to batch static meshes inside any parent container while keeping dynamic subtrees untouched
    const mutableMats = new Set([
      this.paintMat, this.solidPaintMat, this.podMatL, this.podMatR,
      this.secMat, this.rwFlapMat, this.fwMainMat, this.fwFlap2Mat, this.fwFlap3Mat,
      this.accentMat, this.wheelCoverMat, this.wheelRingMat,
      this.carbonMat, this.finNumMat, this.gloveMat, this.gloveAccentMat,
      this.sleeveMat, this.tireMat, this.rimMat, this.sidewallMat,
      this.sidewallBlurMat, this.rainLightMat, ...(this.brakeDiscMats || []),
      ...(this.swLedMats || []),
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
          const mSig = `${mat.type}|${mat.color?.getHex() ?? 0}|${mat.emissive?.getHex() ?? 0}|${mat.emissiveIntensity ?? 0}|${mat.roughness ?? -1}|${mat.metalness ?? -1}|${mat.clearcoat ?? -1}|${mat.opacity}|${mat.transparent ? 1 : 0}|${mat.side}|${mat.depthWrite ? 1 : 0}`;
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
          const cloned = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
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
      batchContainer(this.chassis, [this.drsFlap, this.frontFlap2, this.frontFlap3], true);
      for (const wn of this.wheelNodes) {
        batchContainer(wn.spinPivot, [], true);
        batchContainer(wn.steerPivot, [wn.spinPivot], true);
      }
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
        ...(this.driverArms || []).flatMap((a) => [a.armMesh, a.wristAnchor, a.mesh].filter(Boolean)),
      ];
      batchContainer(this.chassis, playerDynamic, false);
      for (const wn of this.wheelNodes) {
        batchContainer(wn.spinPivot, [], false);
        batchContainer(wn.steerPivot, [wn.spinPivot], false);
      }
    }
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
      [ 0.84,  1.68, 0.62, 0.96],
      [-0.84,  1.68, 0.62, 0.96],
      [ 0.83, -1.92, 0.76, 1.04],
      [-0.83, -1.92, 0.76, 1.04],
    ];
    for (const [wx, wz, sx, sz] of wheelCoords) {
      const wAo = new THREE.Mesh(new THREE.PlaneGeometry(sx, sz), wheelAoMat);
      wAo.rotation.x = -Math.PI * 0.5;
      wAo.position.set(wx, 0.013, wz);
      wAo.renderOrder = 2;
      this.root.add(wAo);
    }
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
    const floor = this._shadow(new THREE.Mesh(this.geos.floor, this.carbonMat));
    floor.position.set(0, 0.046, 0);
    this.chassis.add(floor);

    // Dark carbon under-sidepod structural core tucked cleanly inside the sculpted waist
    const underCore = this._shadow(new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.130, 2.55), this.carbonMat));
    underCore.position.set(0, 0.120, -0.32);
    this.chassis.add(underCore);

    for (const s of [-1, 1]) {
      // Iconic FIA 2026 single sweeping matte-carbon in-wash bargeboard merging smoothly into floor-edge scroll!
      const bb = this._shadow(new THREE.Mesh(s > 0 ? this.geos.bargeboardL : this.geos.bargeboardR, this.carbonMat));
      this.chassis.add(bb);
    }

    // Recessed Rear Diffuser neatly tucked ahead of the rear crash structure
    const diffTop = this._shadow(new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.024, 0.56), this.carbonMat));
    diffTop.position.set(0, 0.165, -2.08);
    diffTop.rotation.x = 0.24;
    this.chassis.add(diffTop);

    if (!this.isGhost) {
      const diffBack = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.18, 0.20), deepDuctMat);
      diffBack.position.set(0, 0.115, -1.86);
      this.chassis.add(diffBack);
    }

    const diffBase = new THREE.Mesh(new THREE.BoxGeometry(0.90, 0.018, 0.52), deepDuctMat);
    diffBase.position.set(0, 0.036, -2.02);
    this.chassis.add(diffBase);

    this.chassis.add(this._shadow(new THREE.Mesh(this.geos.diffStrakes, this.carbonMat)));

    // 2. Sculpted FIA 2026 Monocoque (Slender Drooping Spoon Nose -> Recessed U-Cockpit -> Integrated Engine Cover Base)
    const fuselage = this._shadow(new THREE.Mesh(this.geos.fuselage, this.paintMat));
    this.chassis.add(fuselage);

    // FIA 2026 Twin Horizontal Flat Carbon Nose Camera Pods (matches 59e4e79d.jpg, ee9668ad.jpg, 9468cdde.jpg!)
    for (const s of [-1, 1]) {
      const camBlade = this._shadow(new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.018, 0.088), this.carbonMat));
      camBlade.position.set(s * 0.215, 0.355, 2.06);
      this.chassis.add(camBlade);

      const camTip = this._shadow(new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.030, 0.096), this.carbonMat));
      camTip.position.set(s * 0.275, 0.355, 2.06);
      this.chassis.add(camTip);
    }

    // Slim metallic vertical Pitot T-mast sensor atop nose spine (matches aaf642c6.jpg, ef067827.jpg, 3a200ef4.jpg!)
    if (!this.isGhost) {
      const pitotStem = new THREE.Mesh(new THREE.CylinderGeometry(0.0032, 0.0055, 0.165, 8), this.rimMat);
      pitotStem.position.set(0, 0.725, 1.44);
      this.chassis.add(pitotStem);
      const pitotCross = new THREE.Mesh(new THREE.CylinderGeometry(0.0026, 0.0026, 0.056, 8), this.rimMat);
      pitotCross.rotation.z = Math.PI * 0.5;
      pitotCross.position.set(0, 0.805, 1.44);
      this.chassis.add(pitotCross);
      const pitotFwd = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0022, 0.050, 8), this.rimMat);
      pitotFwd.rotation.x = Math.PI * 0.5;
      pitotFwd.position.set(0, 0.790, 1.465);
      this.chassis.add(pitotFwd);
    }

    // 2b. Rounded Horseshoe/Oval FIA 2026 Roll-Hoop Airbox + Smooth Continuous Dolphin-Back Engine Cover (NO shark fin!)
    const airboxOuter = this._shadow(new THREE.Mesh(this.geos.airboxOuter, this.solidPaintMat));
    this.chassis.add(airboxOuter);

    const airboxNeck = this._shadow(new THREE.Mesh(this.geos.airboxNeck, this.solidPaintMat));
    this.chassis.add(airboxNeck);

    // Smooth painted rounded outer intake lip rolling into dark recessed oval throat!
    const airboxLip = this._shadow(new THREE.Mesh(this.geos.airboxLip, this.solidPaintMat));
    this.chassis.add(airboxLip);

    if (!this.isGhost) {
      const airboxDuct = new THREE.Mesh(this.geos.airboxDuct, deepDuctMat);
      this.chassis.add(airboxDuct);
    }

    // Subtle internal 3-channel carbon splitters recessed cleanly inside the open oval airbox mouth!
    for (const s of [-1, 1]) {
      const divider = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.195, 0.24), this.carbonMat);
      divider.position.set(s * 0.052, 0.892, -0.36);
      divider.rotation.z = s * -0.10;
      this.chassis.add(divider);

      // Small dark rectangular roll-hoop shoulder camera/sensor pod tucked below airbox chin (matches aaf642c6.jpg, a7c81eff.jpg!)
      const shCam = this._shadow(new THREE.Mesh(new THREE.BoxGeometry(0.070, 0.054, 0.102), this.carbonMat));
      shCam.position.set(s * 0.172, 0.760, -0.295);
      this.chassis.add(shCam);
    }
    // Horizontal lower splitter vane inside the hollow intake mouth (classic F1 roll-hoop intake detail!)
    const intakeBridge = new THREE.Mesh(new THREE.BoxGeometry(0.215, 0.010, 0.18), this.carbonMat);
    intakeBridge.position.set(0, 0.835, -0.34);
    this.chassis.add(intakeBridge);

    const airboxRimGroup = new THREE.Group();
    this.chassis.add(airboxRimGroup);
    this.airboxRimGroup = airboxRimGroup;

    // 3. Seamless FIA 2026 Teardrop Downwash Sidepods + Integrated Overbite Crescent Radiator Inlets!
    const radMat = this.isGhost
      ? this.paintMat
      : new THREE.MeshStandardMaterial({ map: getRadiatorCoreTexture(), roughness: 0.65, metalness: 0.45 });

    for (const s of [-1, 1]) {
      const podMesh = this._shadow(new THREE.Mesh(s > 0 ? this.geos.podL : this.geos.podR, s > 0 ? this.podMatL : this.podMatR));
      this.chassis.add(podMesh);

      // Integrated sculpted crescent overbite inlet shroud + painted rounded lip + deep hollow dark throat!
      const inlet = s > 0 ? this.geos.podInletL : this.geos.podInletR;
      this.chassis.add(this._shadow(new THREE.Mesh(inlet.shroud, this.solidPaintMat)));
      this.chassis.add(this._shadow(new THREE.Mesh(inlet.lip, this.solidPaintMat)));
      if (!this.isGhost) {
        this.chassis.add(new THREE.Mesh(inlet.throat, deepDuctMat));
        const radCore = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.095), radMat);
        radCore.position.set(s * 0.50, 0.505, 0.485);
        radCore.rotation.x = -0.15;
        radCore.rotation.y = s * 0.14;
        this.chassis.add(radCore);
      }
    }

    // 4. Refined FIA 2026 Broadcast T-Cam Pod (wide charcoal asymmetric twin camera bar + tiny top finlet!)
    const tCamGrp = new THREE.Group();
    const tStem = this._shadow(new THREE.Mesh(new THREE.BoxGeometry(0.030, 0.115, 0.095), this.carbonMat));
    tStem.position.set(0, 1.095, -0.355);
    tStem.rotation.x = 0.14;
    tCamGrp.add(tStem);

    // Wide dark graphite twin-housing T-Cam wing bar (matches ee9668ad.jpg, a7c81eff.jpg, aaf642c6.jpg!)
    const tBarMat = this.isGhost
      ? this.paintMat
      : new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.42, metalness: 0.35 });
    const tBarMain = this._shadow(new THREE.Mesh(new THREE.BoxGeometry(0.335, 0.032, 0.092), tBarMat));
    tBarMain.position.set(0, 1.158, -0.345);
    tCamGrp.add(tBarMain);

    const tPodRight = this._shadow(new THREE.Mesh(new THREE.BoxGeometry(0.118, 0.044, 0.128), this.carbonMat));
    tPodRight.position.set(-0.088, 1.158, -0.340);
    tCamGrp.add(tPodRight);

    const tFin = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.046, 0.042), tBarMat);
    tFin.position.set(0, 1.192, -0.350);
    tFin.rotation.x = -0.12;
    tCamGrp.add(tFin);
    this.chassis.add(tCamGrp);
    this.tCamPod = tCamGrp;

    // 5. Single Central FIA 2026 Warm Copper/Titanium Exhaust Pipe + Projecting Rear Crash Structure!
    const copperExhMat = this.isGhost
      ? this.paintMat
      : new THREE.MeshPhysicalMaterial({
          color: 0xc4957a,
          metalness: 0.92,
          roughness: 0.20,
          iridescence: 0.45,
          iridescenceIOR: 1.6,
          envMapIntensity: 1.55,
        });
    const exhGeo = new THREE.CylinderGeometry(0.056, 0.062, 0.34, 22, 1, true);
    exhGeo.rotateX(Math.PI * 0.5);
    const exhaust = new THREE.Mesh(exhGeo, copperExhMat);
    exhaust.position.set(0, 0.445, -2.18);
    this.chassis.add(exhaust);
    const exhRim = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.005, 8, 24), copperExhMat);
    exhRim.position.set(0, 0.445, -2.350);
    this.chassis.add(exhRim);
    if (!this.isGhost) {
      const exhInner = new THREE.Mesh(new THREE.CircleGeometry(0.053, 18), deepDuctMat);
      exhInner.rotation.y = Math.PI;
      exhInner.position.set(0, 0.445, -2.12);
      this.chassis.add(exhInner);
    }

    // Rectangular carbon rear FIA crash structure protruding beneath rear wing (matches aaf642c6.jpg & ad437cff.jpg!)
    const crashBox = this._shadow(new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.115, 0.56), this.carbonMat));
    crashBox.position.set(0, 0.315, -2.38);
    this.chassis.add(crashBox);

    const crashBezel = new THREE.Mesh(new THREE.BoxGeometry(0.120, 0.102, 0.020), deepDuctMat);
    crashBezel.position.set(0, 0.315, -2.662);
    this.chassis.add(crashBezel);

    const rainLight = new THREE.Mesh(this.geos.rainLightOct, this.rainLightMat);
    rainLight.rotation.y = Math.PI;
    rainLight.position.set(0, 0.315, -2.668);
    this.chassis.add(rainLight);
  }

  _buildSweptWings() {
    // 1. Sculpted 3-Element FIA 2026 Gull-Wing Front Wing + Curved Endplates + S-Curved Outwash Footplates!
    const fwGroup = new THREE.Group();
    fwGroup.position.set(0, 0.068, 2.79);

    // Element 1: Sweeping Gull-Wing Mainplane (nestled directly beneath drooping spoon nose tip!)
    const mainPlane = this._shadow(new THREE.Mesh(this.geos.fwMain, this.fwMainMat));
    mainPlane.rotation.x = 0.04;
    fwGroup.add(mainPlane);

    // Subtle sculpted central nose-to-mainplane fairing neck tucked cleanly behind the spoon nose tip!
    const noseBridge = this._shadow(new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.068, 0.18), this.carbonMat));
    noseBridge.position.set(0, 0.052, -0.135);
    fwGroup.add(noseBridge);

    // Element 2: Middle Active-Aero Flap (orange leading edge in FIA 2026!)
    const flap2 = this._shadow(new THREE.Mesh(this.geos.fwFlap2, this.fwFlap2Mat));
    flap2.position.set(0, 0.036, -0.155);
    flap2.rotation.x = 0.18;
    fwGroup.add(flap2);
    this.frontFlap2 = flap2;

    // Element 3: Upper/Rear Active-Aero Flap (red leading edge in FIA 2026!)
    const flap3 = this._shadow(new THREE.Mesh(this.geos.fwFlap3, this.fwFlap3Mat));
    flap3.position.set(0, 0.076, -0.275);
    flap3.rotation.x = 0.29;
    fwGroup.add(flap3);
    this.frontFlap3 = flap3;

    // Sleek slot-gap separator brackets
    if (!this.isGhost) {
      for (const bx of [-0.54, -0.30, 0.30, 0.54]) {
        const br = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.055, 0.24), this.carbonMat);
        br.position.set(bx, 0.068, -0.19 - Math.abs(bx) * 0.25);
        br.rotation.x = 0.20;
        fwGroup.add(br);
      }
    }

    for (const s of [-1, 1]) {
      // Curved dolphin-fin FIA 2026 front endplate tucked neatly inboard of front tire centerline!
      const ep = this._shadow(new THREE.Mesh(this.geos.fwEndplate, this.solidPaintMat));
      ep.position.set(s * 0.795, -0.010, -0.22);
      ep.rotation.z = s * -0.09;
      fwGroup.add(ep);

      // Iconic S-Curved Painted FIA 2026 Outwash Footplate Skirt curving cleanly around the front tire base!
      const foot = this._shadow(new THREE.Mesh(s > 0 ? this.geos.fwFootplateL : this.geos.fwFootplateR, this.solidPaintMat));
      foot.position.set(s * 0.795, -0.010, -0.22);
      fwGroup.add(foot);
    }
    this.chassis.add(fwGroup);

    // 2. Sculpted 3-Element FIA 2026 Rear Wing + Curved Full-Skirted Endplates + Twin Curved Swan-Neck Pylons!
    //    Positioned cleanly BEHIND the rear tires (z = -2.12 .. -2.65, matching aaf642c6.jpg & 162b0131.jpg!)
    const rwGroup = new THREE.Group();
    rwGroup.position.set(0, 0.725, -2.38);

    // Twin thick curved matte-carbon swan-neck pylons arching out of rear engine cover over the exhaust pipe!
    for (const s of [-1, 1]) {
      const swanCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(s * 0.072, -0.34, 0.36),
        new THREE.Vector3(s * 0.078, -0.16, 0.33),
        new THREE.Vector3(s * 0.082,  0.04, 0.27),
        new THREE.Vector3(s * 0.082,  0.095, 0.16),
        new THREE.Vector3(s * 0.082,  0.025, 0.06),
      ]);
      const swan = this._shadow(new THREE.Mesh(new THREE.TubeGeometry(swanCurve, 18, 0.016, 8, false), this.carbonMat));
      swan.scale.set(0.65, 1.0, 1.85);
      rwGroup.add(swan);
    }

    // Sleek lower rear cross-beam / diffuser lip tucked between the rounded lower endplate ears
    const lowerCrossbar = this._shadow(new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.026, 0.115), this.carbonMat));
    lowerCrossbar.position.set(0, -0.405, -0.04);
    lowerCrossbar.rotation.x = 0.14;
    rwGroup.add(lowerCrossbar);

    // Curved full-skirted painted FIA 2026 Rear Wing Endplates
    for (const s of [-1, 1]) {
      const rep = this._shadow(new THREE.Mesh(s > 0 ? this.geos.rwEndplateL : this.geos.rwEndplateR, this.solidPaintMat));
      rwGroup.add(rep);

      // Flush vertical red FIA rear safety LED strip embedded cleanly inside rear trailing edge
      const edgeLed = new THREE.Mesh(new THREE.BoxGeometry(0.010, 0.22, 0.012), this.rainLightMat);
      edgeLed.position.set(s * 0.628, 0.055, -0.264);
      rwGroup.add(edgeLed);
    }

    // Element 1: Painted curved Rear Wing Mainplane
    const rwMain = this._shadow(new THREE.Mesh(this.geos.rwMain, this.solidPaintMat));
    rwMain.position.set(0, -0.005, 0.015);
    rwMain.rotation.x = 0.14;
    rwGroup.add(rwMain);

    // Elements 2 & 3: Hinged 2-Flap Active-Aero Assembly (Middle Flap + Upper Wordmark Flap!)
    const drsPivot = new THREE.Group();
    drsPivot.position.set(0, 0.215, -0.175);

    const midFlapMesh = this._shadow(new THREE.Mesh(this.geos.rwMidFlap, this.solidPaintMat));
    midFlapMesh.position.set(0, -0.115, 0.105);
    midFlapMesh.rotation.x = 0.42;
    drsPivot.add(midFlapMesh);

    const topFlapMesh = this._shadow(new THREE.Mesh(this.geos.rwTopFlap, this.rwFlapMat));
    topFlapMesh.position.set(0, -0.025, 0.055);
    topFlapMesh.rotation.x = 0.56;
    drsPivot.add(topFlapMesh);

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
      : new THREE.MeshStandardMaterial({ color: 0x090c11, roughness: 0.96, metalness: 0.04, envMapIntensity: 0.08 });

    // Deep recessed cockpit floor well (top at y = 0.435m — well below hands & wheel even at full ±56° lock!)
    const tubWell = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.06, 0.82), tubDeepMat);
    tubWell.position.set(0, 0.405, 0.44);
    this.chassis.add(tubWell);

    // Sculpted left & right inner matte-carbon monocoque tub side walls enclosing the driver compartment
    for (const s of [-1, 1]) {
      const innerWall = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.19, 0.78), tubCarbonMat);
      innerWall.position.set(s * 0.258, 0.495, 0.44);
      innerWall.rotation.z = s * -0.09;
      this.chassis.add(innerWall);
    }

    // Rear lower cockpit bulkhead wall behind driver shoulders
    const rearWall = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.22, 0.04), tubDeepMat);
    rearWall.position.set(0, 0.49, 0.07);
    this.chassis.add(rearWall);

    // Deep vertical front footwell bulkhead right under the dash (z = 0.81m, behind the green nose lip)
    const frontWall = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.22, 0.04), tubDeepMat);
    frontWall.position.set(0, 0.48, 0.81);
    this.chassis.add(frontWall);

    // Sleek arched matte-carbon front cockpit dashboard cowl & coaming lip framing the green nose cutout cleanly!
    const cowlGeo = new THREE.CylinderGeometry(0.252, 0.278, 0.13, 22, 1, false, -Math.PI * 0.46, Math.PI * 0.92);
    cowlGeo.rotateX(Math.PI * 0.5);
    const cowlMesh = new THREE.Mesh(cowlGeo, tubCarbonMat);
    cowlMesh.scale.set(1.04, 0.42, 1);
    cowlMesh.position.set(0, 0.525, 0.815);
    this.chassis.add(cowlMesh);

    // Subtle matte-black curved FIA cockpit front rim lip + sculpted tinted aero mini-windscreen deflector!
    const frontLipGeo = new THREE.TorusGeometry(0.255, 0.011, 8, 22, Math.PI * 0.92);
    frontLipGeo.rotateZ(Math.PI * 0.04);
    const frontLip = new THREE.Mesh(frontLipGeo, alcantaraMat);
    frontLip.scale.set(1.03, 0.40, 1.0);
    frontLip.position.set(0, 0.530, 0.758);
    this.chassis.add(frontLip);

    if (!this.isGhost) {
      const screenGeo = new THREE.CylinderGeometry(0.242, 0.256, 0.068, 22, 1, true, -Math.PI * 0.42, Math.PI * 0.84);
      screenGeo.rotateX(-Math.PI * 0.5);
      const screenMat = new THREE.MeshPhysicalMaterial({
        color: 0x0c1118,
        roughness: 0.14,
        metalness: 0.15,
        clearcoat: 1.0,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
      });
      const windscreen = new THREE.Mesh(screenGeo, screenMat);
      windscreen.scale.set(1.02, 0.46, 1.0);
      windscreen.position.set(0, 0.532, 0.790);
      windscreen.rotation.x = 0.28;
      this.chassis.add(windscreen);
    }

    // Sculpted low-profile cockpit side rim & padded inner headrest foam hugging the FIA 2026 survival cell
    for (const s of [-1, 1]) {
      if (!this.isGhost) {
        const foamPad = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.082, 0.56), alcantaraMat);
        foamPad.position.set(s * 0.232, 0.595, 0.30);
        foamPad.rotation.z = s * -0.10;
        this.chassis.add(foamPad);
      }
    }

    // Centered symmetric padded Alcantara FIA rear headrest collar hugging the helmet back cleanly!
    const collarGeo = new THREE.TorusGeometry(0.172, 0.028, 10, 22, Math.PI * 1.0);
    collarGeo.rotateX(Math.PI * 0.5);
    const collar = new THREE.Mesh(collarGeo, alcantaraMat);
    collar.position.set(0, 0.618, 0.05);
    collar.rotation.y = Math.PI; // centered behind helmet (-Z arc!)
    this.chassis.add(collar);

    // Driver torso, deltoid shoulders, HANS collar & FIA harness inside toggleable driverVisGroup (always visible in-game!)
    const driverVisGroup = new THREE.Group();
    this.chassis.add(driverVisGroup);
    this.driverVisGroup = driverVisGroup;

    if (!this.isGhost) {
      const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.19, 10, 16), this.sleeveMat);
      torso.scale.set(1.38, 0.58, 0.90);
      torso.position.set(0, 0.500, 0.360);
      torso.rotation.x = 1.24;
      driverVisGroup.add(torso);

      if (!this.isAI) {
        // Woven-carbon FIA HANS collar & dark crimson Sabelt shoulder harness straps resting ON TOP of reclined chest!
        const hansGeo = new THREE.TorusGeometry(0.118, 0.015, 8, 20, Math.PI * 1.10);
        hansGeo.rotateX(Math.PI * 0.48);
        const hans = new THREE.Mesh(hansGeo, this.carbonMat);
        hans.position.set(0, 0.578, 0.245);
        hans.rotation.y = Math.PI;
        driverVisGroup.add(hans);

        const strapMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.85, metalness: 0.04 });
        const buckleMat = new THREE.MeshStandardMaterial({ color: 0xb0bac8, roughness: 0.28, metalness: 0.85 });
        for (const s of [-1, 1]) {
          // Muscular deltoid shoulder bolster seamlessly joining chest to continuous IK arm mesh!
          const shCap = new THREE.Mesh(new THREE.SphereGeometry(0.058, 16, 12), this.sleeveMat);
          shCap.scale.set(0.96, 0.76, 1.12);
          shCap.position.set(s * 0.168, 0.556, 0.285);
          driverVisGroup.add(shCap);

          const strap = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.009, 0.22), strapMat);
          strap.position.set(s * 0.088, 0.568, 0.348);
          strap.rotation.x = 0.22;
          strap.rotation.y = s * -0.09;
          driverVisGroup.add(strap);

          const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.013, 0.022), buckleMat);
          buckle.position.set(s * 0.082, 0.560, 0.400);
          buckle.rotation.x = 0.22;
          driverVisGroup.add(buckle);
        }
      }

      const helmetGrp = new THREE.Group();
      helmetGrp.position.copy(this._hBasePos);
      helmetGrp.rotation.order = 'YXZ';

      const hMat = new THREE.MeshPhysicalMaterial({
        map: getHelmetCrownTexture(),
        color: 0xffffff,
        roughness: 0.10,
        metalness: 0.18,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        envMapIntensity: 1.45,
      });
      // Sculpted aerodynamic F1 helmet shell (angular chinbar, tapered jaw, recessed eyeport, rear aero profile!)
      const helmet = this._shadow(new THREE.Mesh(this.geos.helmetGeos.shell, hMat));
      helmetGrp.add(helmet);

      // Recessed wrap-around iridescent mirror polycarbonate visor
      const visorMat = new THREE.MeshPhysicalMaterial({
        color: 0x061526,
        metalness: 0.96,
        roughness: 0.04,
        clearcoat: 1.0,
        iridescence: 0.65,
        iridescenceIOR: 1.5,
        envMapIntensity: 1.9,
        side: THREE.DoubleSide,
      });
      helmetGrp.add(new THREE.Mesh(this.geos.helmetGeos.visor, visorMat));

      // Mandatory FIA Zylon protective carbon brow strip above visor
      helmetGrp.add(new THREE.Mesh(this.geos.helmetGeos.zylonStrip, this.carbonMat));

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
      helmetGrp.add(new THREE.Mesh(this.geos.helmetGeos.spoiler, spoilerMat));

      // Chinbar air intake vent grille + side aluminum visor pivot bolts + lower rubber neck trim gasket
      const chinVent = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.018, 0.016), alcantaraMat);
      chinVent.position.set(0, -0.058, 0.168);
      chinVent.rotation.x = 0.22;
      helmetGrp.add(chinVent);

      for (const s of [-1, 1]) {
        const pivotBolt = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.008, 12), this.rimMat);
        pivotBolt.rotation.z = Math.PI * 0.5;
        pivotBolt.position.set(s * 0.124, 0.016, 0.042);
        helmetGrp.add(pivotBolt);

        // Twin top-crown aero intake scoops
        const topVent = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.009, 0.032), alcantaraMat);
        topVent.position.set(s * 0.042, 0.128, 0.036);
        topVent.rotation.x = 0.25;
        helmetGrp.add(topVent);
      }

      const neckGasket = new THREE.Mesh(new THREE.TorusGeometry(0.104, 0.010, 8, 24), alcantaraMat);
      neckGasket.rotation.x = Math.PI * 0.5;
      neckGasket.scale.set(0.92, 1.18, 1.0);
      neckGasket.position.set(0, -0.106, 0.010);
      helmetGrp.add(neckGasket);

      this.chassis.add(helmetGrp);
      this.helmetGrp = helmetGrp;
    }

    // Sculpted Body-Colored Painted FIA 2026 Halo Hoop + Integrated Flared Front Pillar!
    const haloMesh = this._shadow(new THREE.Mesh(this.geos.halo, this.solidPaintMat));
    this.chassis.add(haloMesh);

    // Sculpted FIA 2026 Wing Mirrors with Sleek Horizontal Inboard Blade Stay + Outer Sidepod Stay!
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
    for (const s of [-1, 1]) {
      // Thin horizontal painted inboard blade stalk (matches ee9668ad.jpg & 59e4e79d.jpg!)
      const stalk = this._shadow(new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.009, 0.036), this.solidPaintMat));
      stalk.position.set(s * 0.455, 0.688, 0.595);
      stalk.rotation.z = s * 0.03;
      this.chassis.add(stalk);

      // Sculpted vertical/swept outer aero stay dropping cleanly onto the sidepod leading brow
      const vStalk = this._shadow(new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.135, 0.042), this.solidPaintMat));
      vStalk.position.set(s * 0.635, 0.635, 0.590);
      vStalk.rotation.x = -0.14;
      vStalk.rotation.z = s * -0.10;
      this.chassis.add(vStalk);

      // Wide rounded-trapezoid painted FIA 2026 mirror housing
      const mShell = this._shadow(new THREE.Mesh(this.geos.mirrorShell, this.solidPaintMat));
      mShell.position.set(s * 0.635, 0.708, 0.592);
      mShell.rotation.z = s * -0.02;
      this.chassis.add(mShell);

      if (!this.isGhost) {
        const mBezel = new THREE.Mesh(this.geos.mirrorGlass, mirrorBezelMat);
        mBezel.scale.set(1.06, 1.12, 1);
        mBezel.rotation.y = Math.PI;
        mBezel.rotation.z = s * -0.02;
        mBezel.position.set(s * 0.635, 0.708, 0.555);
        this.chassis.add(mBezel);

        const mGlass = new THREE.Mesh(this.geos.mirrorGlass, mirrorGlassMat);
        mGlass.rotation.y = Math.PI;
        mGlass.rotation.z = s * -0.02;
        mGlass.position.set(s * 0.635, 0.708, 0.552);
        this.chassis.add(mGlass);
      }
    }

    // Recessed Fine-Weave Carbon F1 Steering Wheel tucked cleanly INSIDE cockpit survival cell + downward-sloped steering column!
    const swTiltPivot = new THREE.Group();
    swTiltPivot.position.set(0, 0.562, 0.612);
    // +X rotation tilts +Z forward column DOWNWARD into the footwell bulkhead & faces LCD upward toward driver eyes!
    swTiltPivot.rotation.x = 0.26;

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
        shiftPad.position.set(s * 0.118, 0.022, 0.022);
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
      const gloveDarkMat = new THREE.MeshStandardMaterial({
        color: 0x191d24,
        normalMap: fabricNorm,
        normalScale: new THREE.Vector2(0.60, 0.60),
        roughness: 0.95,
        metalness: 0.0,
        envMapIntensity: 0.22,
      });
      const gloveStitchMat = new THREE.MeshStandardMaterial({
        color: 0x2c333f,
        normalMap: fabricNorm,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughness: 0.92,
        metalness: 0.0,
        envMapIntensity: 0.22,
      });
      const bezelDarkMat = new THREE.MeshStandardMaterial({ color: 0x0b0e13, roughness: 0.42, metalness: 0.65 });

      // Flared seamless padded FIA Nomex glove gauntlet cuff overlapping continuous sleeve wrist
      const gauntletPts = [
        [0.0, 0.0355], [0.22, 0.0372], [0.55, 0.0360], [0.85, 0.0325], [1.0, 0.0295],
      ].map(([t, r]) => new THREE.Vector2(r, t - 0.5));
      const gauntletGeo = new THREE.LatheGeometry(gauntletPts, 18);

      // Build ONE continuous 20-ring x 16-radial organic deforming cloth sleeve mesh per arm (ZERO segmented robot sticks!)
      const RINGS = 20;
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
        return geo;
      };

      for (const s of [-1, 1]) {
        // Ergonomic sculpted matte Alcantara steering grip
        const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.0175, 0.095, 6, 12), suedeGripMat);
        grip.scale.set(0.95, 1.0, 1.15);
        grip.position.set(s * 0.144, -0.004, -0.004);
        grip.rotation.z = s * -0.08;
        swSpin.add(grip);

        // Rear carbon gear-shift paddle + brushed thumb rotary wheel
        const paddle = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.026, 0.004), swCarbonMat);
        paddle.position.set(s * 0.118, 0.006, 0.016);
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

          // 1. Broad, anatomical padded dorsal back-of-hand & inner palm enveloping the butterfly grip
          const backHand = new THREE.Mesh(new THREE.SphereGeometry(0.036, 16, 14), this.gloveMat);
          backHand.scale.set(0.68, 1.12, 0.92);
          backHand.position.set(s * 0.156, -0.004, -0.012);
          backHand.rotation.z = s * -0.10;
          backHand.rotation.y = s * 0.18;
          handGrp.add(backHand);

          const palmCore = new THREE.Mesh(new THREE.SphereGeometry(0.031, 14, 12), gloveDarkMat);
          palmCore.scale.set(0.64, 1.06, 0.85);
          palmCore.position.set(s * 0.140, -0.008, -0.014);
          palmCore.rotation.z = s * -0.08;
          handGrp.add(palmCore);

          // Subtle muted woven dorsal team panel + charcoal stitched knuckle ridge (zero glowing neon stripes!)
          const dorsalPatch = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 10), this.gloveAccentMat);
          dorsalPatch.scale.set(0.42, 0.86, 0.65);
          dorsalPatch.position.set(s * 0.168, -0.004, -0.018);
          dorsalPatch.rotation.z = s * -0.10;
          handGrp.add(dorsalPatch);

          // 2. Four full-sized anatomical curved fingers (index, middle, ring, pinky) wrapping naturally over the grip
          const fingerSpecs = [
            { y:  0.024, r: 0.0102, len: 0.026, zOff: 0.001 }, // Index
            { y:  0.008, r: 0.0106, len: 0.028, zOff: 0.002 }, // Middle
            { y: -0.009, r: 0.0098, len: 0.026, zOff: 0.001 }, // Ring
            { y: -0.025, r: 0.0088, len: 0.021, zOff: -0.002 }, // Pinky
          ];
          for (const f of fingerSpecs) {
            const kn = new THREE.Mesh(new THREE.SphereGeometry(f.r * 1.06, 10, 8), gloveStitchMat);
            kn.position.set(s * 0.164, f.y, -0.006 + f.zOff);
            handGrp.add(kn);

            const prox = new THREE.Mesh(new THREE.CapsuleGeometry(f.r, f.len, 5, 10), this.gloveMat);
            prox.rotation.x = Math.PI * 0.5;
            prox.rotation.z = s * 0.26;
            prox.position.set(s * 0.158, f.y, 0.008 + f.zOff);
            handGrp.add(prox);

            const dist = new THREE.Mesh(new THREE.CapsuleGeometry(f.r * 0.90, f.len * 0.86, 5, 10), gloveDarkMat);
            dist.rotation.z = Math.PI * 0.5;
            dist.rotation.y = s * -0.24;
            dist.position.set(s * 0.141, f.y, 0.018 + f.zOff);
            handGrp.add(dist);
          }

          // 3. Natural 3-part ergonomic thumb (meaty thenar palm base -> angled proximal -> curved fingertip)
          const thenar = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 10), this.gloveMat);
          thenar.scale.set(0.85, 1.05, 0.82);
          thenar.position.set(s * 0.143, 0.008, -0.026);
          handGrp.add(thenar);

          const thumbProx = new THREE.Mesh(new THREE.CapsuleGeometry(0.0128, 0.022, 6, 10), this.gloveMat);
          thumbProx.position.set(s * 0.136, 0.022, -0.024);
          thumbProx.rotation.z = s * 0.56;
          thumbProx.rotation.x = 0.28;
          handGrp.add(thumbProx);

          const thumbTip = new THREE.Mesh(new THREE.CapsuleGeometry(0.0108, 0.020, 6, 10), gloveDarkMat);
          thumbTip.position.set(s * 0.121, 0.032, -0.019);
          thumbTip.rotation.z = s * 1.04;
          thumbTip.rotation.y = s * 0.22;
          thumbTip.rotation.x = -0.18;
          handGrp.add(thumbTip);

          // 4. Seamless broad padded FIA Nomex gauntlet wrist cuff (no glowing neon toy rings!)
          const gauntlet = new THREE.Mesh(gauntletGeo, gloveDarkMat);
          gauntlet.scale.set(1.06, 0.082, 0.90);
          gauntlet.rotation.x = Math.PI * 0.44;
          gauntlet.rotation.z = s * 0.12;
          gauntlet.position.set(s * 0.159, -0.020, -0.052);
          handGrp.add(gauntlet);

          // Subtle matte stitched cuff seam band (muted dark slate, realistic cloth thickness)
          const cuffSeam = new THREE.Mesh(new THREE.TorusGeometry(0.0355, 0.0022, 6, 18), gloveStitchMat);
          cuffSeam.scale.set(1.06, 0.90, 1);
          cuffSeam.position.set(s * 0.160, -0.022, -0.068);
          cuffSeam.rotation.y = s * -0.12;
          handGrp.add(cuffSeam);

          // Wrist IK target tucked smoothly inside the rear of the gauntlet!
          const wristAnchor = new THREE.Object3D();
          wristAnchor.position.set(s * 0.161, -0.025, -0.072);
          swSpin.add(wristAnchor);

          // 5. Continuous single-mesh 20-ring x 16-seg organic deforming Nomex racing-suit arm!
          const armGeo = createOrganicArmGeo();
          const armMesh = this._shadow(new THREE.Mesh(armGeo, this.sleeveMat));
          armMesh.frustumCulled = false;
          this.chassis.add(armMesh);

          this.driverArms.push({
            side: s,
            rings: RINGS,
            segs: SEGS,
            shoulder: new THREE.Vector3(s * 0.168, 0.556, 0.285),
            pole: new THREE.Vector3(s * 0.62, -0.46, 0.08).normalize(),
            upperLen: 0.205,
            foreLen: 0.208,
            wristAnchor,
            armMesh,
            armGeo,
          });
        }

        // Tactile realistic recessed F1 push-buttons (dark anodized shroud + subtle shaded cap — NOT giant glowing neon dots!)
        const addWheelBtn = (bx, by, capHex) => {
          const shroud = new THREE.Mesh(new THREE.CylinderGeometry(0.0068, 0.0074, 0.007, 12), bezelDarkMat);
          shroud.rotation.x = Math.PI * 0.5;
          shroud.position.set(bx, by, -0.0155);
          swSpin.add(shroud);
          const cap = new THREE.Mesh(
            new THREE.CylinderGeometry(0.0046, 0.0046, 0.0085, 10),
            new THREE.MeshStandardMaterial({ color: capHex, roughness: 0.44, metalness: 0.12 })
          );
          cap.rotation.x = Math.PI * 0.5;
          cap.position.set(bx, by, -0.0165);
          swSpin.add(cap);
        };
        addWheelBtn(s * 0.098, 0.026, s > 0 ? 0xb8222a : 0x168a44);
        addWheelBtn(s * 0.098, 0.004, s > 0 ? 0xc29a18 : 0x1d7ea8);
        addWheelBtn(s * 0.092, -0.018, s > 0 ? 0x3b4454 : 0x7c3aed);
      }

      // Three realistic knurled dark anodized rotary encoders with subtle colored indicator caps
      const dialCols = [0xc27814, 0xa82026, 0x167894];
      for (let d = 0; d < 3; d++) {
        const dx = (d - 1) * 0.036;
        const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.0086, 0.0096, 0.010, 14), bezelDarkMat);
        knob.rotation.x = Math.PI * 0.5;
        knob.position.set(dx, -0.035, -0.016);
        swSpin.add(knob);

        const cap = new THREE.Mesh(
          new THREE.CylinderGeometry(0.0052, 0.0052, 0.0115, 10),
          new THREE.MeshStandardMaterial({ color: dialCols[d], roughness: 0.38, metalness: 0.25 })
        );
        cap.rotation.x = Math.PI * 0.5;
        cap.position.set(dx, -0.035, -0.0165);
        swSpin.add(cap);
      }

      if (!this.isGhost) {
        const scBezel = new THREE.Mesh(new THREE.BoxGeometry(0.154, 0.076, 0.004), bezelDarkMat);
        scBezel.position.set(0, 0.014, -0.0145);
        swSpin.add(scBezel);

        const sc = document.createElement('canvas');
        sc.width = 256;
        sc.height = 128;
        this.swScreenCtx = sc.getContext('2d');
        this.swScreenTex = new THREE.CanvasTexture(sc);
        this.swScreenTex.colorSpace = THREE.SRGBColorSpace;
        const screen = new THREE.Mesh(
          new THREE.PlaneGeometry(0.144, 0.066),
          new THREE.MeshBasicMaterial({ map: this.swScreenTex })
        );
        screen.position.set(0, 0.014, -0.017);
        screen.rotation.y = Math.PI;
        swSpin.add(screen);

        for (let i = 0; i < 11; i++) {
          const m = new THREE.MeshBasicMaterial({ color: 0x1e293b });
          const led = new THREE.Mesh(new THREE.BoxGeometry(0.010, 0.0055, 0.004), m);
          // Facing +Z forward from cockpit/T-CAM: driver's LEFT is +X and RIGHT is -X -> sweep LEDs left-to-right!
          led.position.set((5 - i) * 0.0145, 0.060, -0.016);
          swSpin.add(led);
          this.swLedMats.push(m);
        }
      }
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

    // Anatomical padded 3-layer FIA Nomex arm radius profile (shoulder 0.056m -> elbow 0.047m -> forearm 0.043m -> wrist 0.032m!)
    const evalRadius = (t) => {
      if (t < 0.25) return 0.056 - (t / 0.25) * 0.006;             // deltoid -> bicep
      if (t < 0.50) return 0.050 - ((t - 0.25) / 0.25) * 0.003;    // bicep -> elbow gather
      if (t < 0.68) return 0.047 - ((t - 0.50) / 0.18) * 0.004;    // brachioradialis swell
      const u = (t - 0.68) / 0.32;
      return 0.043 - u * 0.011;                                    // forearm taper into matte glove cuff
    };

    for (let i = 0; i < this.driverArms.length; i++) {
      const arm = this.driverArms[i];
      if (!arm.armGeo) continue;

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
      if (Math.abs(this._tmpElbow.x) > 0.228) {
        this._tmpElbow.x = arm.side * 0.228;
      }

      const RINGS = arm.rings;
      const SEGS = arm.segs;
      const posAttr = arm.armGeo.attributes.position;
      const normAttr = arm.armGeo.attributes.normal;
      const pArr = posAttr.array;
      const nArr = normAttr.array;

      const sX = arm.shoulder.x, sY = arm.shoulder.y, sZ = arm.shoulder.z;
      const eX = this._tmpElbow.x, eY = this._tmpElbow.y, eZ = this._tmpElbow.z;
      const wX = this._tmpWrist.x, wY = this._tmpWrist.y, wZ = this._tmpWrist.z;
      // Control point pulling quadratic Bezier naturally through rounded elbow curve
      const cX = eX * 1.45 - (sX + wX) * 0.225;
      const cY = eY * 1.45 - (sY + wY) * 0.225;
      const cZ = eZ * 1.45 - (sZ + wZ) * 0.225;

      for (let r = 0; r <= RINGS; r++) {
        const t = r / RINGS;
        const omt = 1 - t;
        // Smooth quadratic Bezier spine point
        const cx = omt * omt * sX + 2 * omt * t * cX + t * t * wX;
        const cy = omt * omt * sY + 2 * omt * t * cY + t * t * wY;
        const cz = omt * omt * sZ + 2 * omt * t * cZ + t * t * wZ;
        // Analytical tangent along Bezier spine
        let tx = 2 * omt * (cX - sX) + 2 * t * (wX - cX);
        let ty = 2 * omt * (cY - sY) + 2 * t * (wY - cY);
        let tz = 2 * omt * (cZ - sZ) + 2 * t * (wZ - cZ);
        const tl = Math.hypot(tx, ty, tz) || 1;
        tx /= tl; ty /= tl; tz /= tl;

        // Twist-free orthogonal cross-section frame aligned to world up
        let bx = ty * 0 - tz * 1;
        let by = tz * 0 - tx * 0;
        let bz = tx * 1 - ty * 0;
        // side = cross(tangent, up(0,1,0)) = (-tz, 0, tx)
        bx = -tz; by = 0; bz = tx;
        const bl = Math.hypot(bx, bz) || 1;
        bx /= bl; bz /= bl;
        // local up = cross(side, tangent)
        const ux = -bz * ty;
        const uy = bz * tx - bx * tz;
        const uz = bx * ty;

        // Anatomical radius + subtle organic fabric-fold pleats around elbow & cuff!
        const elbowFold = Math.exp(-Math.pow((t - 0.48) * 6.5, 2)) * Math.sin(t * 58) * 0.0028;
        const baseR = evalRadius(t) + elbowFold;

        for (let k = 0; k <= SEGS; k++) {
          const ang = (k / SEGS) * 6.2831853;
          const ca = Math.cos(ang);
          const sa = Math.sin(ang);
          const clothRipple = 1.0 + Math.sin(ang * 3.0 + t * 15.0) * 0.028;
          const rx = baseR * 1.07 * clothRipple * ca;
          const ry = baseR * 0.90 * clothRipple * sa;

          const nx = bx * ca + ux * sa;
          const ny = by * ca + uy * sa;
          const nz = bz * ca + uz * sa;
          const nl = Math.hypot(nx, ny, nz) || 1;

          const vi = (r * (SEGS + 1) + k) * 3;
          pArr[vi] = cx + bx * rx + ux * ry;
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
    // Store inner chassis & outer wheel-upright anchors so wishbones physically pump up/down over bumps & kerbs!
    const addArm = (p1, p2, wheelIdx, rad = 0.014) => {
      const inner = new THREE.Vector3(...p1);
      const outerBase = new THREE.Vector3(...p2);
      const dir = new THREE.Vector3().subVectors(outerBase, inner);
      const restLen = dir.length();
      const mesh = this._shadow(new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, restLen, 8), this.carbonMat));
      mesh.position.copy(inner).addScaledVector(dir, 0.5);
      mesh.quaternion.setFromUnitVectors(this._tmpUp, dir.normalize());
      mesh.scale.set(0.60, 1, 1.90);
      this.chassis.add(mesh);
      this.suspLinks.push({ mesh, wheelIdx, inner, outerBase, restLen });
    };

    for (const s of [-1, 1]) {
      const fIdx = s > 0 ? 0 : 1; // FL = 0 (+X), FR = 1 (-X)
      const rIdx = s > 0 ? 2 : 3; // RL = 2 (+X), RR = 3 (-X)
      // Front double wishbones + pullrod/pushrod matched to slender FIA 2026 nose & ee9668ad.jpg geometry!
      addArm([s * 0.16, 0.45, 1.94], [s * 0.74, 0.43, 1.68], fIdx, 0.015);
      addArm([s * 0.21, 0.45, 1.38], [s * 0.74, 0.43, 1.68], fIdx, 0.015);
      addArm([s * 0.14, 0.24, 1.88], [s * 0.74, 0.25, 1.68], fIdx, 0.015);
      addArm([s * 0.18, 0.24, 1.40], [s * 0.74, 0.25, 1.68], fIdx, 0.015);
      addArm([s * 0.16, 0.44, 1.72], [s * 0.72, 0.26, 1.68], fIdx, 0.011);

      // Rear double wishbones matched cleanly to narrow FIA 2026 tapered gearbox tail!
      addArm([s * 0.14, 0.41, -1.62], [s * 0.72, 0.41, -1.92], rIdx, 0.015);
      addArm([s * 0.10, 0.40, -2.14], [s * 0.72, 0.41, -1.92], rIdx, 0.015);
      addArm([s * 0.13, 0.21, -1.62], [s * 0.72, 0.24, -1.92], rIdx, 0.015);
      addArm([s * 0.09, 0.21, -2.14], [s * 0.72, 0.24, -1.92], rIdx, 0.015);
    }
  }

  _buildWheels() {
    // 3600mm wheelbase (1.68 -> -1.92), 2000mm overall track width!
    // loadedDrop = 0.000 keeps all 4 tires 100% full round kissing y=0 with ZERO flat-bottom clipping!
    const loadedDrop = 0.000;
    const specs = [
      { name: 'FL', x:  0.84, z:  1.68, w: 0.320, r: 0.36, isFront: true },
      { name: 'FR', x: -0.84, z:  1.68, w: 0.320, r: 0.36, isFront: true },
      { name: 'RL', x:  0.83, z: -1.92, w: 0.415, r: 0.36, isFront: false },
      { name: 'RR', x: -0.83, z: -1.92, w: 0.415, r: 0.36, isFront: false },
    ];

    const spokeMat = new THREE.MeshStandardMaterial({ color: 0x677282, metalness: 0.90, roughness: 0.20, envMapIntensity: 1.65 });
    const caliperMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, metalness: 0.58, roughness: 0.24 });
    const rotorTex = this.isGhost ? null : getBrakeRotorTexture();

    for (const sp of specs) {
      const steerPivot = new THREE.Group();
      steerPivot.rotation.order = 'YXZ';
      steerPivot.position.set(sp.x, sp.r - loadedDrop, sp.z);
      // Static authentic F1 negative camber (-2.1° front, -1.6° rear; top tilts subtly inward toward tub!)
      const sideSign = sp.x > 0 ? 1 : -1;
      const baseCamber = sp.isFront ? 0.036 : 0.028;
      steerPivot.rotation.z = sideSign * baseCamber;
      this.root.add(steerPivot);

      const spinPivot = new THREE.Group();
      steerPivot.add(spinPivot);

      const tire = this._shadow(new THREE.Mesh(sp.isFront ? this.geos.frontTire : this.geos.rearTire, this.tireMat));
      spinPivot.add(tire);

      const outSide = sp.x > 0 ? 1 : -1;

      // Deep concave machined metallic 18-inch BBS-style rim barrel (DoubleSide + solid inner hub drum = ZERO see-through!)
      const barrelGeo = new THREE.CylinderGeometry(0.226, 0.226, sp.w * 0.92, 36, 1, true);
      barrelGeo.rotateZ(Math.PI * 0.5);
      spinPivot.add(new THREE.Mesh(barrelGeo, this.rimMat));

      // Solid opaque dark anodized wheel-center bulkhead sealing the entire rim interior from any T-CAM/Cockpit angle!
      if (!this.isGhost) {
        const innerCoreMat = new THREE.MeshStandardMaterial({ color: 0x10141b, roughness: 0.72, metalness: 0.35 });
        const innerCoreGeo = new THREE.CylinderGeometry(0.222, 0.222, sp.w * 0.16, 32);
        innerCoreGeo.rotateZ(Math.PI * 0.5);
        const innerCore = new THREE.Mesh(innerCoreGeo, innerCoreMat);
        innerCore.position.x = -outSide * (sp.w * 0.06);
        spinPivot.add(innerCore);
      }

      if (!this.isGhost) {
        // FIA 2026 Smooth Domed Aerodynamic Wheel Cover with subtle vent slots + prominent compound center ring!
        const coverGeo = sp.isFront
          ? (outSide > 0 ? this.geos.wheelCoverFL : this.geos.wheelCoverFR)
          : (outSide > 0 ? this.geos.wheelCoverRL : this.geos.wheelCoverRR);
        spinPivot.add(new THREE.Mesh(coverGeo, this.wheelCoverMat));

        // Signature bright yellow / compound-colored recessed hub center ring (matches all 10 FIA 2026 images!)
        const ringGeo = new THREE.TorusGeometry(0.068, 0.012, 10, 32);
        ringGeo.rotateY(Math.PI * 0.5);
        const hubRing = new THREE.Mesh(ringGeo, this.wheelRingMat);
        hubRing.position.x = outSide * (sp.w * 0.440);
        spinPivot.add(hubRing);
      }

      // Recessed metallic center-lock wheel nut
      const nutGeo = new THREE.CylinderGeometry(0.032, 0.042, 0.048, 8);
      nutGeo.rotateZ(Math.PI * 0.5);
      const nut = new THREE.Mesh(
        nutGeo,
        this.isGhost ? this.paintMat : new THREE.MeshStandardMaterial({ color: 0x9ca3af, metalness: 0.88, roughness: 0.22, envMapIntensity: 1.4 })
      );
      nut.position.x = outSide * (sp.w * 0.430);
      spinPivot.add(nut);

      // 512px Pirelli P Zero sidewall decal strictly on rubber shoulder OUTSIDE rim lip + high-speed blur overlay!
      const swGeo = new THREE.PlaneGeometry(0.688, 0.688);
      const swOuter = new THREE.Mesh(swGeo, this.sidewallMat);
      swOuter.rotation.y = outSide > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      swOuter.position.x = outSide * (sp.w * 0.506);
      spinPivot.add(swOuter);

      const swInner = new THREE.Mesh(swGeo, this.sidewallMat);
      swInner.rotation.y = outSide > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
      swInner.position.x = -outSide * (sp.w * 0.500);
      spinPivot.add(swInner);

      if (this.sidewallBlurMat) {
        const bOuter = new THREE.Mesh(swGeo, this.sidewallBlurMat);
        bOuter.rotation.y = swOuter.rotation.y;
        bOuter.position.x = outSide * (sp.w * 0.508);
        spinPivot.add(bOuter);

        const bInner = new THREE.Mesh(swGeo, this.sidewallBlurMat);
        bInner.rotation.y = swInner.rotation.y;
        bInner.position.x = -outSide * (sp.w * 0.502);
        spinPivot.add(bInner);
      }

      // Cross-drilled Carbon-Ceramic Brake Rotor tucked cleanly on inboard side (glows visibly from inside/rear, never pokes wheel cover!)
      const discMat = new THREE.MeshStandardMaterial({
        map: rotorTex,
        color: 0x454a54,
        emissive: 0xff4200,
        emissiveIntensity: 0,
        metalness: 0.5,
        roughness: 0.38,
      });
      const discGeo = new THREE.CylinderGeometry(0.195, 0.195, sp.w * 0.16, 30);
      discGeo.rotateZ(Math.PI * 0.5);
      const disc = new THREE.Mesh(discGeo, discMat);
      disc.position.x = -outSide * (sp.w * 0.22);
      steerPivot.add(disc);
      this.brakeDiscMats.push(discMat);

      if (!this.isGhost) {
        const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.132, 0.088), caliperMat);
        caliper.position.set(-outSide * (sp.w * 0.24), -0.015, -0.148);
        steerPivot.add(caliper);

        // Sleek recessed rounded carbon brake-duct drum tucked neatly inside inner rim (removed protruding floating brow flap & square box!)
        const scoopGeo = new THREE.CylinderGeometry(0.135, 0.148, 0.036, 18);
        scoopGeo.rotateZ(Math.PI * 0.5);
        const scoop = new THREE.Mesh(scoopGeo, this.carbonMat);
        scoop.position.set(-outSide * (sp.w * 0.34), 0.0, 0.0);
        steerPivot.add(scoop);
      }

      this.wheelNodes.push({
        steerPivot,
        spinPivot,
        baseY: sp.r - loadedDrop,
        sideSign: outSide,
        isFront: sp.isFront,
        baseCamber: sp.isFront ? 0.036 : 0.028,
      });
    }
  }

  setLivery(key) {
    if (this.isGhost) return;
    const liv = LIVERIES[key] || LIVERIES.brasil;
    this.liveryKey = key;
    this.paintMat.map = getLiveryBodyTexture(key, liv);
    this.paintMat.metalness = liv.metalness;
    this.paintMat.roughness = liv.roughness;
    this.paintMat.needsUpdate = true;

    this.solidPaintMat.color.setHex(liv.primary);
    this.solidPaintMat.metalness = liv.metalness;
    this.solidPaintMat.roughness = liv.roughness;

    this.podMatL.map = getSidepodTexture(key, liv, 1);
    this.podMatL.metalness = liv.metalness;
    this.podMatL.roughness = liv.roughness;
    this.podMatL.needsUpdate = true;

    this.podMatR.map = getSidepodTexture(key, liv, -1);
    this.podMatR.metalness = liv.metalness;
    this.podMatR.roughness = liv.roughness;
    this.podMatR.needsUpdate = true;

    this.secMat.color.setHex(liv.secondary);
    this.rwFlapMat.map = getRearWingFlapTexture(key, liv);
    this.rwFlapMat.needsUpdate = true;
    this.fwMainMat.map = getFrontWingMainTexture(key, liv);
    this.fwMainMat.metalness = liv.metalness;
    this.fwMainMat.roughness = liv.roughness;
    this.fwMainMat.needsUpdate = true;
    if (this.fwFlap2Mat) {
      this.fwFlap2Mat.map = getFrontWingFlapTexture(key, liv, 2);
      this.fwFlap2Mat.metalness = liv.metalness;
      this.fwFlap2Mat.roughness = liv.roughness;
      this.fwFlap2Mat.needsUpdate = true;
    }
    if (this.fwFlap3Mat) {
      this.fwFlap3Mat.map = getFrontWingFlapTexture(key, liv, 3);
      this.fwFlap3Mat.metalness = liv.metalness;
      this.fwFlap3Mat.roughness = liv.roughness;
      this.fwFlap3Mat.needsUpdate = true;
    }
    if (this.finNumMat) {
      this.finNumMat.map = getFinNumberTexture(key, liv);
      this.finNumMat.needsUpdate = true;
    }
    this.accentMat.color.setHex(liv.accent);
    // Keep dorsal glove panel muted matte cloth across all liveries (never bright neon!)
    this.gloveAccentMat.color.setHex(liv.primary).lerp(new THREE.Color(0x161a22), 0.68);
  }

  setCompound(key) {
    if (this.isGhost) return;
    const hex = COMPOUND_HEX[key] || COMPOUND_HEX.soft;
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

    // Crossfade sharp Pirelli sidewall lettering -> smooth shutter-blurred compound ring above ~36 km/h!
    if (!this.isGhost && this.sidewallBlurMat) {
      const blurFrac = Math.max(0, Math.min(1, (spd - 10) / 22));
      this.sidewallBlurMat.opacity = blurFrac;
      this.sidewallMat.opacity = 1.0 - blurFrac * 0.88;
    }

    const speedBumpGain = Math.min(1, spd / 24);
    for (let i = 0; i < 4; i++) {
      const w = phys.wheels[i];
      const node = this.wheelNodes[i];

      // Use exact physics front wheel angle (f1Physics already applies subtle physical Ackermann — no double-stacked split!)
      const steer = node.isFront ? w.steerAngle : 0;
      node.steerPivot.rotation.y = -steer;
      // Subtle dynamic caster camber gain (avoids exaggerating outside-tire lean to 6°+ in wide-angle T-CAM!)
      const casterGain = node.isFront ? w.steerAngle * 0.045 : 0;
      node.steerPivot.rotation.z = node.sideSign * node.baseCamber + casterGain;
      node.spinPivot.rotation.x = w.spinAngle;

      // Living unsprung vertical motion: kerbs + bumpy Interlagos asphalt waves + vertical load fz tire squash!
      const roadMicro =
        (Math.sin(sTrack * 0.47 + i * 1.73) * 0.0042 +
          Math.sin(sTrack * 1.38 + i * 2.91) * 0.0024 +
          Math.sin(sTrack * 3.15 + i * 0.85) * 0.0012) *
        speedBumpGain;
      const loadSquash = Math.max(-0.005, Math.min(0.005, ((w.fz || 2800) - 2800) * -0.0000007));
      const wheelBump = w.bumpY || 0;
      const wheelRumble = w.rumble || 0;
      // Independent per-wheel sawtooth hammer strictly on the wheel(s) riding a raised kerb (other side stays smooth!)
      const wheelSaw = (spd > 2.0 && wheelBump > 0.008 && wheelRumble > 0.08)
        ? Math.max(0, Math.sin(((sTrack + (w.isFront ? 1.8 : -1.8)) / toothM) * Math.PI * 2)) * Math.min(0.011, wheelBump * 0.14)
        : 0;
      const rawDisp = wheelBump > 0.004
        ? Math.max(wheelBump + 0.005, wheelBump + 0.005 + wheelSaw + roadMicro * 0.35 + loadSquash * 0.2)
        : wheelBump + roadMicro + loadSquash;
      const targetDisp = Math.max(-0.014, Math.min(0.12, rawDisp));
      const dispBlend = targetDisp > this._wheelDispY[i] ? 0.78 : 0.38;
      this._wheelDispY[i] += (targetDisp - this._wheelDispY[i]) * dispBlend;
      node.steerPivot.position.y = node.baseY + this._wheelDispY[i];

      if (!this.isGhost) {
        const glow = Math.max(0, Math.min(1, (w.brakeTemp - 640) / 420));
        this.brakeDiscMats[i].emissiveIntensity = Math.pow(glow, 2.3) * 4.4;
        this.brakeDiscMats[i].emissive.setHSL(0.012 + glow * 0.060, 1.0, 0.36 + glow * 0.24);
      }
    }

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
      const targetF2 = phys.drsActive ? 0.09 : 0.26;
      const targetF3 = phys.drsActive ? 0.11 : 0.36;
      this.frontFlap2.rotation.x += (targetF2 - this.frontFlap2.rotation.x) * 0.35;
      this.frontFlap3.rotation.x += (targetF3 - this.frontFlap3.rotation.x) * 0.35;
    }

    const flash = phys.brake > 0.15 || phys.ersActive ? (Math.sin(timeSec * 24) > 0 ? 3.8 : 0.45) : 0.95;
    this.rainLightMat.emissiveIntensity = flash;

    if (this.steeringWheelSpin) {
      // Critically-damped 2nd-order visual steering spring (±56° travel): glides like an analog wheel on keyboard taps!
      const swDt = this._lastSwVisTime == null
        ? 1 / 60
        : Math.max(0.001, Math.min(0.04, Math.abs(timeSec - this._lastSwVisTime) || 1 / 60));
      this._lastSwVisTime = timeSec;
      const targetSw = phys.steerInput * 0.98;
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
      this._updateDriverArms();
      if (!this.isGhost && this.swLedMats.length) {
        const frac = Math.max(0, Math.min(1, (phys.rpm - 8000) / 4500));
        const lit = Math.round(frac * 11);
        const shiftFlash = phys.rpm > 12250 && Math.sin(timeSec * 36) > 0;
        const tcFlash = (phys.tcCut || 0) > 0.08 && Math.sin(timeSec * 42) > -0.2;
        for (let i = 0; i < 11; i++) {
          if (tcFlash && (i === 0 || i === 1 || i === 9 || i === 10)) this.swLedMats[i].color.setHex(0xf59e0b);
          else if (shiftFlash) this.swLedMats[i].color.setHex(0xc084fc);
          else if (i < lit) this.swLedMats[i].color.setHex(i < 4 ? 0x22c55e : i < 8 ? 0xef4444 : 0x38bdf8);
          else this.swLedMats[i].color.setHex(0x1e293b);
        }

        if (Math.floor(timeSec * 15) !== this._lastSwTick) {
          this._lastSwTick = Math.floor(timeSec * 15);
          const ctx = this.swScreenCtx;
          ctx.fillStyle = '#060a10';
          ctx.fillRect(0, 0, 256, 128);
          ctx.strokeStyle = (phys.tcCut || 0) > 0.08 ? '#f59e0b' : (phys.wheelspinAmount || 0) > 0.20 ? '#ef4444' : '#1e293b';
          ctx.lineWidth = 4;
          ctx.strokeRect(2, 2, 252, 124);

          const isTc = (phys.tcCut || 0) > 0.08;
          const isSpin = (phys.wheelspinAmount || 0) > 0.20;
          ctx.fillStyle = isTc ? '#f59e0b' : isSpin ? '#ef4444' : phys.drsActive ? '#00d26a' : phys.drsAvailable ? '#facc15' : '#334155';
          ctx.fillRect(14, 12, 74, 18);
          ctx.fillStyle = isTc || isSpin || phys.drsActive || phys.drsAvailable ? '#041008' : '#cbd5e1';
          ctx.font = 'bold 12px monospace';
          ctx.textAlign = 'center';
          ctx.fillText(isTc ? 'TC ACT' : isSpin ? 'SPIN!' : phys.drsActive ? 'SM ON' : phys.drsAvailable ? 'SM RDY' : 'AERO', 51, 25);

          ctx.fillStyle = '#0ea5e9';
          ctx.fillRect(102, 12, Math.round(140 * (phys.ersEnergy ?? 1)), 18);
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(102, 12, 140, 18);

          ctx.fillStyle = '#ffd000';
          ctx.font = 'bold 58px -apple-system, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(phys.gear === -1 ? 'R' : phys.gear === 0 ? 'N' : String(phys.gear), 54, 92);

          ctx.fillStyle = '#f8fafc';
          ctx.font = 'bold 42px monospace';
          ctx.textAlign = 'right';
          ctx.fillText(String(Math.round(phys.speedKmh)), 238, 78);

          ctx.fillStyle = '#94a3b8';
          ctx.font = '13px monospace';
          ctx.fillText(`BB ${phys.setup.brakeBiasPct}% • ${Math.round(phys.rpm)}`, 238, 108);

          this.swScreenTex.needsUpdate = true;
        }
      }
    }
  }
}
