import { legsBehindBarriers } from '../track/barrierLine.js';
import { IS_PHONE } from '../phone.js';
import * as THREE from 'three';
import { createMonacoCatchFenceTexture } from './monacoScenery.js';
import { resolvePitConfig, isInPitWrapSpan } from '../track/pitLanePath.js';
import {
  MONZA_ESCAPE_HW,
  getMonzaChicaneData,
  sampleMonzaWallPoint,
} from '../track/monzaChicane.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function wrapS(s, total) {
  return ((s % total) + total) % total;
}

/**
 * Shared reusable helper: checks whether world point (px, pz) keeps at least `minClear` meters
 * outside the main track edge (`sp.hw`) across EVERY sample of the circuit (prevents overlapping parallel straights!).
 */
function isClearOfTrack(track, px, pz, minClear) {
  for (let i = 0; i < track.count; i++) {
    const p = track.points[i];
    const d = Math.hypot(px - p.x, pz - p.z);
    if (d < p.hw + minClear) return false;
  }
  return true;
}

/**
 * Shared canvas sign texture helper (`flipY = true` standard for upright planes & boxes).
 */
function makeSignTexture(w, h, bg, topBar, botBar, title, sub = '', fg = '#f8fafc', subFg = 'rgba(241,245,249,0.84)') {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  if (topBar) {
    g.fillStyle = topBar;
    g.fillRect(0, 0, w, Math.max(8, Math.round(h * 0.11)));
  }
  if (botBar) {
    g.fillStyle = botBar;
    const bh = Math.max(8, Math.round(h * 0.10));
    g.fillRect(0, h - bh, w, bh);
  }
  g.fillStyle = 'rgba(255,255,255,0.05)';
  g.beginPath();
  g.moveTo(0, h);
  g.lineTo(w * 0.18, 0);
  g.lineTo(w * 0.30, 0);
  g.lineTo(w * 0.12, h);
  g.closePath();
  g.fill();

  g.fillStyle = fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const mainPx = Math.round(h * (sub ? 0.34 : 0.44));
  g.font = `900 italic ${mainPx}px -apple-system, BlinkMacSystemFont, sans-serif`;
  g.fillText(title, w * 0.5, sub ? h * 0.44 : h * 0.52, w * 0.90);
  if (sub) {
    g.fillStyle = subFg;
    g.font = `800 ${Math.round(h * 0.16)}px -apple-system, BlinkMacSystemFont, sans-serif`;
    g.fillText(sub, w * 0.5, h * 0.74, w * 0.88);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/**
 * Shared 4-plane crossed botanical leaf-cluster geometry with outward-biased spherical lighting normals.
 * Paired with `tex.foliageMap` (`alphaTest: 0.36, side: THREE.DoubleSide`) for lush, realistic oak & Atlantic Forest canopies!
 */
export function createBotanicalCanopyGeo() {
  const specs = [
    [0, 0, 0, 0, 0, 0, 6.4, 6.2],
    [0, 0.16, 0, 0, Math.PI / 3, 0.12, 6.2, 6.0],
    [0, -0.10, 0, 0, -Math.PI / 3, -0.12, 6.2, 6.0],
    [0, 0.72, 0, Math.PI * 0.44, 0.4, 0, 5.8, 5.8],
  ];
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  let vOff = 0;
  const mat4 = new THREE.Matrix4();
  const euler = new THREE.Euler();
  const vTmp = new THREE.Vector3();
  for (const [px, py, pz, rx, ry, rz, w, h] of specs) {
    euler.set(rx, ry, rz);
    mat4.makeRotationFromEuler(euler);
    mat4.setPosition(px, py, pz);
    const hw = w * 0.5;
    const hh = h * 0.5;
    const corners = [
      [-hw, -hh, 0, 0, 0],
      [ hw, -hh, 0, 1, 0],
      [-hw,  hh, 0, 0, 1],
      [ hw,  hh, 0, 1, 1],
    ];
    for (const [cx, cy, cz, u, v] of corners) {
      vTmp.set(cx, cy, cz).applyMatrix4(mat4);
      positions.push(vTmp.x, vTmp.y, vTmp.z);
      const nLen = Math.hypot(vTmp.x, vTmp.y + 1.8, vTmp.z) || 1;
      normals.push(vTmp.x / nLen, (vTmp.y + 1.8) / nLen, vTmp.z / nLen);
      uvs.push(u, v);
    }
    indices.push(vOff, vOff + 1, vOff + 2, vOff + 1, vOff + 3, vOff + 2);
    vOff += 4;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  return g;
}

/**
 * Weathered 1955 concrete oval banking slab texture with expansion joints, cracks & vintage double white stripes.
 */
function createSopraelevataTexture() {
  const W = 512;
  const H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  const baseGrad = g.createLinearGradient(0, 0, 0, H);
  baseGrad.addColorStop(0.0, '#9ba2ab');
  baseGrad.addColorStop(0.5, '#b6bdc6');
  baseGrad.addColorStop(1.0, '#8d949e');
  g.fillStyle = baseGrad;
  g.fillRect(0, 0, W, H);

  const rng = mulberry32(195509);
  for (let i = 0; i < 360; i++) {
    const shade = 102 + Math.floor(rng() * 52);
    g.fillStyle = `rgba(${shade},${shade - 2},${shade - 5},${(0.14 + rng() * 0.24).toFixed(2)})`;
    g.fillRect(rng() * W, rng() * H, 10 + rng() * 44, 6 + rng() * 28);
  }
  // Slab expansion joints across the concrete banking
  g.fillStyle = 'rgba(38,42,48,0.52)';
  for (let x = 0; x < W; x += 64) {
    g.fillRect(x, 0, 2.5, H);
  }
  // Longitudinal concrete pour seams + mossy weather streaks near top/bottom rims
  for (const y of [86, 178, 268, 358, 444]) {
    g.fillStyle = 'rgba(42,46,52,0.34)';
    g.fillRect(0, y, W, 2);
  }
  // Vintage faded double white oval lane markings
  g.fillStyle = 'rgba(232,236,240,0.46)';
  g.fillRect(0, 62, W, 8);
  g.fillRect(0, 448, W, 9);
  g.fillStyle = 'rgba(218,175,65,0.32)';
  g.fillRect(0, 254, W, 6);

  // Subtle dark moss/weather edge at bottom
  const moss = g.createLinearGradient(0, 0, 0, 42);
  moss.addColorStop(0, 'rgba(54,68,46,0.52)');
  moss.addColorStop(1, 'rgba(54,68,46,0)');
  g.fillStyle = moss;
  g.fillRect(0, 0, W, 42);

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4, 1);
  t.anisotropy = 4;
  return t;
}

/**
 * Live-styled vertical LED F1 Position Timing Tower screen texture (Monza Italian GP!).
 */
function createMonzaTimingTowerTexture() {
  const W = 256;
  const H = 1024;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#090c12';
  g.fillRect(0, 0, W, H);

  // Top F1 Italian GP header
  g.fillStyle = '#cd212a';
  g.fillRect(0, 0, W, 96);
  g.fillStyle = '#008c45';
  g.fillRect(0, 96, W / 3, 12);
  g.fillStyle = '#f8fafc';
  g.fillRect(W / 3, 96, W / 3, 12);
  g.fillStyle = '#cd212a';
  g.fillRect((W * 2) / 3, 96, W / 3, 12);
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '900 italic 42px -apple-system, sans-serif';
  g.fillText('F1 MONZA', W * 0.5, 48);

  const rows = [
    ['1', 'LEC', '#dc2626', 'INT'],
    ['2', 'VER', '#1d4ed8', '+0.4'],
    ['3', 'NOR', '#f97316', '+0.9'],
    ['4', 'HAM', '#dc2626', '+1.5'],
    ['5', 'PIA', '#f97316', '+2.1'],
    ['6', 'RUS', '#14b8a6', '+3.0'],
    ['7', 'ANT', '#14b8a6', '+3.8'],
    ['8', 'SAI', '#2563eb', '+4.6'],
    ['9', 'ALO', '#059669', '+5.9'],
    ['10', 'ALB', '#2563eb', '+7.2'],
  ];
  const rowH = 82;
  rows.forEach(([pos, code, col, gap], i) => {
    const y0 = 128 + i * rowH;
    g.fillStyle = i % 2 === 0 ? '#111621' : '#0d111a';
    g.fillRect(10, y0, W - 20, rowH - 8);
    g.fillStyle = col;
    g.fillRect(10, y0, 12, rowH - 8);
    g.fillStyle = i === 0 ? '#fbbf24' : '#f8fafc';
    g.textAlign = 'left';
    g.font = '900 32px -apple-system, sans-serif';
    g.fillText(pos, 32, y0 + (rowH - 8) * 0.52);
    g.fillStyle = '#ffffff';
    g.font = '900 italic 34px -apple-system, sans-serif';
    g.fillText(code, 78, y0 + (rowH - 8) * 0.52);
    g.fillStyle = i === 0 ? '#4ade80' : '#94a3b8';
    g.textAlign = 'right';
    g.font = '700 22px monospace';
    g.fillText(gap, W - 18, y0 + (rowH - 8) * 0.52);
  });

  // Footer
  g.fillStyle = '#141923';
  g.fillRect(0, H - 62, W, 62);
  g.fillStyle = '#ffd000';
  g.textAlign = 'center';
  g.font = '900 24px -apple-system, sans-serif';
  g.fillText('PIRELLI • 2026', W * 0.5, H - 31);

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/**
 * Giant Broadcast LED Jumbotron screen texture for Monza grandstands.
 */
function createMonzaJumbotronTexture() {
  const W = 512;
  const H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0a0e18');
  bg.addColorStop(0.55, '#190c12');
  bg.addColorStop(1, '#0c1813');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  // Tricolore header bar
  g.fillStyle = '#008c45'; g.fillRect(0, 0, W / 3, 14);
  g.fillStyle = '#f8fafc'; g.fillRect(W / 3, 0, W / 3, 14);
  g.fillStyle = '#cd212a'; g.fillRect((W * 2) / 3, 0, W / 3, 14);

  // F1 Live timing bug on left
  g.fillStyle = 'rgba(0,0,0,0.68)';
  g.fillRect(18, 28, 138, 206);
  g.fillStyle = '#cd212a';
  g.fillRect(18, 28, 138, 28);
  g.fillStyle = '#fff';
  g.font = '900 italic 15px -apple-system, sans-serif';
  g.textAlign = 'center';
  g.fillText('F1 LIVE • MONZA', 87, 47);

  const mini = [
    ['1 LEC', '#ef4444'],
    ['2 VER', '#3b82f6'],
    ['3 NOR', '#f97316'],
    ['4 HAM', '#ef4444'],
    ['5 PIA', '#f97316'],
    ['6 RUS', '#14b8a6'],
  ];
  g.textAlign = 'left';
  mini.forEach(([txt, col], idx) => {
    const yy = 78 + idx * 26;
    g.fillStyle = col;
    g.fillRect(26, yy - 13, 6, 18);
    g.fillStyle = '#f1f5f9';
    g.font = '800 15px monospace';
    g.fillText(txt, 40, yy);
  });

  // Main broadcast centerpiece graphics
  g.textAlign = 'center';
  g.fillStyle = '#ffffff';
  g.font = '900 italic 36px -apple-system, sans-serif';
  g.fillText('ITALIAN GP 2026', 334, 96);
  g.fillStyle = '#f87171';
  g.font = '800 17px -apple-system, sans-serif';
  g.fillText('TEMPLE OF SPEED • 352 KM/H', 334, 132);
  g.fillStyle = '#ffd000';
  g.fillRect(238, 158, 192, 34);
  g.fillStyle = '#111827';
  g.font = '900 italic 20px -apple-system, sans-serif';
  g.fillText('FASTEST LAP • 1:18.4', 334, 181);
  g.fillStyle = '#94a3b8';
  g.font = '700 13px monospace';
  g.fillText('AUTODROMO NAZIONALE MONZA • EST. 1922', 334, 222);

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/**
 * Diagonal green/white FIA chevron chicane escape-road asphalt texture (Rettifilo / Roggia / Ascari).
 */
function createMonzaChevronRunoffTexture() {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#2d333c';
  g.fillRect(0, 0, S, S);
  g.strokeStyle = 'rgba(0, 140, 69, 0.78)';
  g.lineWidth = 24;
  for (let k = -S; k < S * 2; k += 64) {
    g.beginPath();
    g.moveTo(k, 0);
    g.lineTo(k + S, S);
    g.stroke();
  }
  g.strokeStyle = 'rgba(244, 245, 240, 0.85)';
  g.lineWidth = 7;
  for (let k = -S; k < S * 2; k += 64) {
    g.beginPath();
    g.moveTo(k + 18, 0);
    g.lineTo(k + S + 18, S);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 1);
  t.anisotropy = 4;
  return t;
}

/**
 * Authentic F1 2026 Monza GP continuous triple-rail galvanized Armco + flush curved sponsor barrier atlas!
 * Uses `flipY = false` so `buildBarrierWall` (`v = 0` top, `v = 1` bottom) keeps the Italian Tricolore top
 * safety cap at the top, weathered concrete plinth on the floor, and sponsor lettering right-side-up!
 */
export function createMonzaArmcoTexture() {
  const W = 2048;
  const H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');

  // 1. Italian Tricolore FIA top safety rail cap (y = 0..24)
  const capSeg = 128;
  const capCols = ['#008c45', '#f4f6f9', '#cd212a', '#f4f6f9'];
  for (let i = 0; i < W / capSeg; i++) {
    g.fillStyle = capCols[i % 4];
    g.fillRect(i * capSeg, 0, capSeg, 24);
  }
  g.fillStyle = '#18202c';
  g.fillRect(0, 24, W, 4);

  // 2. Triple corrugated galvanized steel Armco base (y = 28..208)
  const armGrad = g.createLinearGradient(0, 28, 0, 208);
  armGrad.addColorStop(0.00, '#c6ced8');
  armGrad.addColorStop(0.12, '#737d8a');
  armGrad.addColorStop(0.24, '#d9e0e8');
  armGrad.addColorStop(0.38, '#6a7482');
  armGrad.addColorStop(0.52, '#d2dae4');
  armGrad.addColorStop(0.67, '#646e7c');
  armGrad.addColorStop(0.82, '#cdd5df');
  armGrad.addColorStop(0.95, '#68717e');
  armGrad.addColorStop(1.00, '#99a2ae');
  g.fillStyle = armGrad;
  g.fillRect(0, 28, W, 180);

  for (let x = 0; x < W; x += 64) {
    g.fillStyle = 'rgba(26,32,42,0.52)';
    g.fillRect(x, 28, 3, 180);
    g.fillStyle = 'rgba(255,255,255,0.38)';
    g.fillRect(x + 3, 28, 1.5, 180);
  }

  // 3. Flush F1 2026 Italian GP sponsor panels (8 × 256 px = 2048 px ~45 m repeat cycle!)
  const panels = [
    { kind: 'board', bg: '#151518', accent: '#ffd000', text: 'PIRELLI', sub: 'P ZERO • GRAN PREMIO D’ITALIA', fg: '#ffd000' },
    { kind: 'board', bg: '#991b1b', accent: '#008c45', text: 'MONZA • 1922', sub: 'TEMPLE OF SPEED', fg: '#f8fafc' },
    { kind: 'armco' },
    { kind: 'board', bg: '#006341', accent: '#f0b90b', text: 'ARAMCO', sub: 'POWERED BY HOW • F1', fg: '#f8fafc' },
    { kind: 'board', bg: '#0a4d2c', accent: '#ef4444', text: 'HEINEKEN 0.0', sub: 'WHEN YOU DRIVE NEVER DRINK', fg: '#f8fafc' },
    { kind: 'board', bg: '#1b1026', accent: '#e11d48', text: 'LENOVO', sub: 'ITALIAN GRAND PRIX 2026', fg: '#f8fafc' },
    { kind: 'armco' },
    { kind: 'board', bg: '#0b2545', accent: '#38bdf8', text: 'MSC CRUISES', sub: 'OFFICIAL PARTNER • MONZA', fg: '#f8fafc' },
  ];
  const slotW = W / panels.length;
  panels.forEach((p, idx) => {
    if (p.kind !== 'board') return;
    const x0 = idx * slotW + 5;
    const pw = slotW - 10;
    const y0 = 38;
    const ph = 158;
    g.fillStyle = '#1f2937';
    g.fillRect(x0 - 2, y0 - 2, pw + 4, ph + 4);
    g.fillStyle = p.bg;
    g.fillRect(x0, y0, pw, ph);
    g.fillStyle = p.accent;
    g.fillRect(x0, y0, pw, 12);
    g.fillRect(x0, y0 + ph - 10, pw, 10);
    g.fillStyle = 'rgba(255,255,255,0.06)';
    g.beginPath();
    g.moveTo(x0, y0 + ph);
    g.lineTo(x0 + 54, y0);
    g.lineTo(x0 + 96, y0);
    g.lineTo(x0 + 42, y0 + ph);
    g.closePath();
    g.fill();

    g.fillStyle = p.fg;
    g.font = '900 italic 31px -apple-system, BlinkMacSystemFont, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(p.text, x0 + pw * 0.5, y0 + ph * 0.44, pw - 18);
    g.fillStyle = 'rgba(241,245,249,0.80)';
    g.font = '700 13px -apple-system, BlinkMacSystemFont, sans-serif';
    g.fillText(p.sub, x0 + pw * 0.5, y0 + ph * 0.74, pw - 18);
    g.fillStyle = 'rgba(0,0,0,0.22)';
    g.fillRect(x0 + pw * 0.5, y0, 1.5, ph);
  });

  // 4. Weathered concrete plinth base + tire scuffs
  const baseGrad = g.createLinearGradient(0, 208, 0, H);
  baseGrad.addColorStop(0.0, '#6e747d');
  baseGrad.addColorStop(0.35, '#595f68');
  baseGrad.addColorStop(1.0, '#3e434a');
  g.fillStyle = baseGrad;
  g.fillRect(0, 208, W, H - 208);

  const rng = mulberry32(192219);
  for (let i = 0; i < 65; i++) {
    g.fillStyle = `rgba(18,20,24,${(0.07 + rng() * 0.15).toFixed(2)})`;
    g.fillRect(rng() * W, 150 + rng() * 72, 18 + rng() * 90, 3 + rng() * 10);
  }

  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 8;
  return t;
}

/**
 * Shared FIA Grade 1 Two-Tier Dark Gunmetal Debris Catch-Fences for fast permanent F1 circuits (Monza & Interlagos).
 * Replaces bright glowing chicken-wire with lit PBR gunmetal diamond mesh, horizontal tension cables,
 * angled inward debris overhang (1.02 -> 3.88 m), and instanced vertical steel I-beam stanchions every 6.5 m!
 */
export function buildCircuitCatchFences(world, track, getLeftOff, getRightOff, postStepM = 6.5) {
  const totalLen = track.totalLength;
  const steps = Math.round(totalLen / 4.2);
  const fenceTex = createMonacoCatchFenceTexture();
  const fenceMat = new THREE.MeshStandardMaterial({
    map: fenceTex,
    transparent: true,
    opacity: 0.74,
    alphaTest: 0.03,
    roughness: 0.56,
    metalness: 0.40,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const buildSpan = (getOff, sideSign) => {
    const count = steps + 1;
    const positions = new Float32Array(count * 3 * 3);
    const uvs = new Float32Array(count * 3 * 2);
    const indices = [];
    for (let i = 0; i < count; i++) {
      const frac = i / steps;
      const s = frac * totalLen;
      const mPt = sampleMonzaWallPoint(track, s, sideSign);
      let bx, by, bz, cx, cz;
      if (mPt) {
        bx = mPt.x;
        by = mPt.y;
        bz = mPt.z;
        cx = bx - mPt.rx * sideSign * 0.28;
        cz = bz - mPt.rz * sideSign * 0.28;
      } else {
        const sp = track.sampleSmoothAtS(s);
        const off = getOff(sp, s);
        bx = sp.x + sp.rx * off;
        by = sp.y + sp.ry * off;
        bz = sp.z + sp.rz * off;
        const cantOff = off - sideSign * 0.28;
        cx = sp.x + sp.rx * cantOff;
        cz = sp.z + sp.rz * cantOff;
      }
      const u = (frac * totalLen) * 0.30;
      const vi = i * 9;
      positions[vi]     = bx; positions[vi + 1] = by + 1.02; positions[vi + 2] = bz;
      positions[vi + 3] = bx; positions[vi + 4] = by + 3.22; positions[vi + 5] = bz;
      positions[vi + 6] = cx; positions[vi + 7] = by + 3.88; positions[vi + 8] = cz;
      const ti = i * 6;
      uvs[ti]     = u; uvs[ti + 1] = 0.0;
      uvs[ti + 2] = u; uvs[ti + 3] = 0.78;
      uvs[ti + 4] = u; uvs[ti + 5] = 1.0;
    }
    for (let i = 0; i < steps; i++) {
      const a0 = i * 3, b0 = (i + 1) * 3;
      indices.push(a0, b0, a0 + 1, a0 + 1, b0, b0 + 1);
      indices.push(a0 + 1, b0 + 1, a0 + 2, a0 + 2, b0 + 1, b0 + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, fenceMat);
    mesh.renderOrder = 2;
    return mesh;
  };

  world.add(buildSpan(getLeftOff, -1), buildSpan(getRightOff, 1));

  // Dense vertical steel I-beam stanchions + angled inward debris arms
  const postMat = new THREE.MeshStandardMaterial({ color: 0x3b4452, metalness: 0.72, roughness: 0.36 });
  const postGeo = new THREE.BoxGeometry(0.11, 2.32, 0.14);
  const armGeo = new THREE.BoxGeometry(0.10, 0.74, 0.12);
  const postMats = [];
  const armMats = [];
  const dummy = new THREE.Object3D();
  for (let s = 0; s < totalLen; s += postStepM) {
    const sp = track.sampleSmoothAtS(s);
    for (const side of [-1, 1]) {
      const mPt = sampleMonzaWallPoint(track, s, side);
      const yaw = mPt ? Math.atan2(mPt.fx, mPt.fz) : Math.atan2(sp.fx, sp.fz);
      let px, py, pz, ax, az;
      if (mPt) {
        px = mPt.x;
        py = mPt.y;
        pz = mPt.z;
        ax = px - mPt.rx * side * 0.14;
        az = pz - mPt.rz * side * 0.14;
      } else {
        const off = side === -1 ? getLeftOff(sp, s) : getRightOff(sp, s);
        px = sp.x + sp.rx * off;
        py = sp.y + sp.ry * off;
        pz = sp.z + sp.rz * off;
        const midOff = off - side * 0.14;
        ax = sp.x + sp.rx * midOff;
        az = sp.z + sp.rz * midOff;
      }
      dummy.position.set(px, py + 2.16, pz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      postMats.push(dummy.matrix.clone());

      dummy.position.set(ax, py + 3.54, az);
      dummy.rotation.set(0, yaw, side * 0.38);
      dummy.updateMatrix();
      armMats.push(dummy.matrix.clone());
    }
  }
  const pInst = new THREE.InstancedMesh(postGeo, postMat, postMats.length);
  const aInst = new THREE.InstancedMesh(armGeo, postMat, armMats.length);
  postMats.forEach((m, i) => pInst.setMatrixAt(i, m));
  armMats.forEach((m, i) => aInst.setMatrixAt(i, m));
  world.add(pInst, aInst);
}

/**
 * Custom architectural Monza overhead bridges:
 * - `s = 380`  : Twin-Arc Rosso-Corsa / Gold PIRELLI P ZERO Arch Gantry
 * - `s = 1560` : Curved White Steel Pedestrian Arch ("Ponte Biassono")
 * - `s = 4380` : Tricolore AUTODROMO NAZIONALE MONZA 1922 Truss Gantry
 * (`s = 3290` is handled by the hero 1955 Sopraelevata Historic Banking Bridge!)
 */
export function buildMonzaOverheadBridge(world, track, s, style = 'tricolore') {
  const sp = track.sampleAtS(s);
  const g = new THREE.Group();
  g.position.set(sp.x, sp.y, sp.z);
  g.rotation.y = Math.atan2(sp.fx, sp.fz);

  const pitCfg = resolvePitConfig(track);
  const overPit = isInPitWrapSpan(s, pitCfg.ribbonStartS - 6, pitCfg.exitRibbonEndS + 6);
  const [behindL, behindR] = legsBehindBarriers(track, s); // never on the road side of a barrier
  const leftExt = Math.max(behindL, sp.hw + 13.8);
  const rightExt = Math.max(behindR, overPit ? sp.hw + 14.5 : sp.hw + 13.8);
  const span = leftExt + rightExt;
  const cx = 0.5 * (leftExt - rightExt);

  const darkSteel = new THREE.MeshStandardMaterial({ color: 0x1e2430, metalness: 0.72, roughness: 0.32 });
  const whiteSteel = new THREE.MeshStandardMaterial({ color: 0xeef2f6, metalness: 0.42, roughness: 0.38 });
  const redTrim = new THREE.MeshStandardMaterial({ color: 0xcd212a, roughness: 0.34, metalness: 0.15 });
  const greenTrim = new THREE.MeshStandardMaterial({ color: 0x008c45, roughness: 0.34, metalness: 0.15 });
  const goldTrim = new THREE.MeshStandardMaterial({ color: 0xffd000, roughness: 0.28, metalness: 0.35 });

  // Twin A-frame lattice piers strictly outside barriers
  for (const lx of [leftExt, -rightExt]) {
    const col = new THREE.Mesh(new THREE.BoxGeometry(1.3, 9.4, 2.2), style === 'biassono' ? whiteSteel : darkSteel);
    col.position.set(lx, 4.7, 0);
    col.castShadow = true;
    g.add(col);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.2, 3.0), new THREE.MeshStandardMaterial({ color: 0x646b73, roughness: 0.88 }));
    foot.position.set(lx, 0.6, 0);
    g.add(foot);
  }

  // Main deck beam (bottom clearance y = 7.45m, well above cars!)
  const deckMat = style === 'biassono' ? whiteSteel : darkSteel;
  const deck = new THREE.Mesh(new THREE.BoxGeometry(span + 1.4, 2.15, 2.5), deckMat);
  deck.position.set(cx, 8.65, 0);
  deck.castShadow = true;
  g.add(deck);

  if (style === 'pirelli') {
    // Bold Pirelli P Zero yellow/black curved top arch crown
    const archCurve = new THREE.Mesh(new THREE.BoxGeometry(span + 0.6, 0.34, 2.75), goldTrim);
    archCurve.position.set(cx, 9.85, 0);
    g.add(archCurve);
    const lowerBand = new THREE.Mesh(new THREE.BoxGeometry(span + 0.6, 0.26, 2.72), redTrim);
    lowerBand.position.set(cx, 7.52, 0);
    g.add(lowerBand);
    const bTex = makeSignTexture(1024, 192, '#141417', '#ffd000', '#cd212a', 'PIRELLI • P ZERO', 'GRAN PREMIO D’ITALIA • MONZA', '#ffd000');
    for (const [pz, ry] of [[-1.28, Math.PI], [1.28, 0]]) {
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(span - 3.5, 22), 1.95), new THREE.MeshBasicMaterial({ map: bTex }));
      sign.position.set(cx, 8.65, pz);
      sign.rotation.y = ry;
      g.add(sign);
    }
  } else if (style === 'biassono') {
    // Iconic soaring white steel parabolic pedestrian arch ("Ponte Biassono")!
    const archPts = [];
    for (let i = 0; i <= 18; i++) {
      const u = (i / 18) * 2 - 1; // -1..+1
      const ax = cx + u * (span * 0.48);
      const ay = 9.3 + (1 - u * u) * 5.2;
      archPts.push(new THREE.Vector3(ax, ay, 0));
    }
    const curve = new THREE.CatmullRomCurve3(archPts);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.34, 8, false), whiteSteel);
    tube.castShadow = true;
    g.add(tube);
    // Vertical steel hanger rods linking parabolic arch to pedestrian walkway
    for (let i = 2; i <= 16; i += 2) {
      const pt = archPts[i];
      const rodH = pt.y - 9.4;
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, rodH, 6), whiteSteel);
      rod.position.set(pt.x, 9.4 + rodH * 0.5, 0);
      g.add(rod);
    }
    const bTex = makeSignTexture(1024, 192, '#0c1f16', '#008c45', '#cd212a', 'PARCO DI MONZA', 'CURVA BIASSONO • TEMPLE OF SPEED', '#f8fafc');
    for (const [pz, ry] of [[-1.28, Math.PI], [1.28, 0]]) {
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(span - 3.5, 22), 1.85), new THREE.MeshBasicMaterial({ map: bTex }));
      sign.position.set(cx, 8.65, pz);
      sign.rotation.y = ry;
      g.add(sign);
    }
  } else {
    // Italian Tricolore top bar + Monza 1922 illuminated double-sided banner
    const segW = (span + 0.8) / 3;
    [greenTrim, whiteSteel, redTrim].forEach((m, i) => {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(segW, 0.36, 2.75), m);
      bar.position.set(cx + (i - 1) * segW, 9.88, 0);
      g.add(bar);
    });
    const bTex = makeSignTexture(1024, 192, '#180b0e', '#008c45', '#cd212a', 'MONZA • EST. 1922', 'AUTODROMO NAZIONALE MONZA • ITALIAN GP', '#ffffff');
    for (const [pz, ry] of [[-1.28, Math.PI], [1.28, 0]]) {
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(span - 3.5, 22), 1.92), new THREE.MeshBasicMaterial({ map: bTex }));
      sign.position.set(cx, 8.65, pz);
      sign.rotation.y = ry;
      g.add(sign);
    }
  }

  world.add(g);
}

/**
 * Full F1 2026-grade Autodromo Nazionale Monza scenery builder!
 */
export function* buildMonzaScenery(world, track, { buildTrackRibbon, tex } = {}) {
  const totalLen = track.totalLength;
  const rng = mulberry32(192226);

  const bankTex = createSopraelevataTexture();
  const bankMat = new THREE.MeshStandardMaterial({
    map: bankTex,
    roughness: 0.82,
    metalness: 0.05,
    envMapIntensity: 0.85,
    side: THREE.DoubleSide,
  });
  const pierMat = new THREE.MeshStandardMaterial({ color: 0x8d959f, roughness: 0.84, envMapIntensity: 0.72 });
  const rustRailMat = new THREE.MeshStandardMaterial({ color: 0x8a7d72, roughness: 0.78, metalness: 0.45 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.42, metalness: 0.14 });
  const darkSteelMat = new THREE.MeshStandardMaterial({ color: 0x1e2430, roughness: 0.36, metalness: 0.72 });
  const rossoMat = new THREE.MeshStandardMaterial({ color: 0xcd212a, roughness: 0.34, metalness: 0.18 });
  const greenMat = new THREE.MeshStandardMaterial({ color: 0x008c45, roughness: 0.36, metalness: 0.14 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x93c5fd,
    roughness: 0.08,
    metalness: 0.65,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.82,
  });

  yield;
  // =========================================================================
  // 1. ICONIC SUSPENDED MONZA PODIUM CANTILEVER (s = 5762, right side +1!)
  // =========================================================================
  {
    const sp = track.sampleAtS(5762);
    const pod = new THREE.Group();
    // Anchor at pit building face (hw + 14.2 on right = +1); cantilever INWARD toward track (local +X = LEFT!)
    const baseOff = sp.hw + 14.5;
    pod.position.set(sp.x + sp.rx * baseOff, sp.y + sp.ry * baseOff, sp.z + sp.rz * baseOff);
    pod.rotation.y = Math.atan2(sp.fx, sp.fz);

    // Main horizontal fan-shaped cantilevered platform overhanging the pit lane (clearance y = 7.45m!)
    const plat = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.72, 16.5), whiteMat);
    plat.position.set(4.8, 7.85, 0);
    plat.castShadow = true;
    pod.add(plat);

    // Red aerodynamic nose tip projecting boldly out above the pit wall toward the Tifosi!
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 4.2, 0.76, 20, 1, false, 0, Math.PI), rossoMat);
    tip.position.set(9.8, 7.85, 0);
    tip.castShadow = true;
    pod.add(tip);

    // Twin inclined white steel support struts anchored deep into the pit building
    for (const sz of [-5.2, 5.2]) {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 11.4, 8), whiteMat);
      strut.position.set(3.8, 5.1, sz);
      strut.rotation.z = -1.04;
      strut.castShadow = true;
      pod.add(strut);
    }

    // Wrap-around glass safety balustrade + Italian Tricolore illuminated ribbon fascia
    const railGlass = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.15, 16.0), glassMat);
    railGlass.position.set(10.1, 8.75, 0);
    pod.add(railGlass);

    const fasciaTex = makeSignTexture(
      1024, 160, '#14080a', '#008c45', '#cd212a',
      'MONZA • PODIUM', 'GRAN PREMIO D’ITALIA • FORMULA 1', '#ffffff'
    );
    const fascia = new THREE.Mesh(new THREE.PlaneGeometry(16.0, 1.25), new THREE.MeshBasicMaterial({ map: fasciaTex }));
    fascia.position.set(10.22, 7.88, 0);
    fascia.rotation.y = Math.PI * 0.5;
    pod.add(fascia);

    // 3 Stepped Glass Podium Blocks (P2 left, P1 tall gold center, P3 right)
    const stepsSpec = [
      { z: -2.4, h: 0.78, col: 0xcbd5e1 },
      { z:  0.0, h: 1.18, col: 0xfbbf24 },
      { z:  2.4, h: 0.58, col: 0xd97706 },
    ];
    for (const st of stepsSpec) {
      const blk = new THREE.Mesh(
        new THREE.BoxGeometry(1.5, st.h, 2.0),
        new THREE.MeshStandardMaterial({ color: st.col, roughness: 0.25, metalness: 0.55 })
      );
      blk.position.set(7.8, 8.21 + st.h * 0.5, st.z);
      pod.add(blk);
    }

    // Back backdrop wall with Tricolore vertical stripes + sweeping curved roof canopy
    const backdrop = new THREE.Mesh(new THREE.BoxGeometry(0.45, 4.1, 15.2), darkSteelMat);
    backdrop.position.set(2.2, 10.25, 0);
    pod.add(backdrop);
    [greenMat, whiteMat, rossoMat].forEach((m, i) => {
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.12, 3.8, 4.8), m);
      band.position.set(2.48, 10.25, (i - 1) * 4.9);
      pod.add(band);
    });
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.42, 17.6), rossoMat);
    canopy.position.set(5.4, 12.45, 0);
    canopy.rotation.z = 0.08;
    canopy.castShadow = true;
    pod.add(canopy);
    const canopyGlow = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.10, 16.4), new THREE.MeshBasicMaterial({ color: 0xfff3d6 }));
    canopyGlow.position.set(5.4, 12.22, 0);
    canopyGlow.rotation.z = 0.08;
    pod.add(canopyGlow);

    world.add(pod);
  }

  yield;
  // =========================================================================
  // 2. TALL VERTICAL F1 LED POSITION TIMING TOWER (s = 22, right side +1!)
  // =========================================================================
  {
    const sp = track.sampleAtS(22);
    const tower = new THREE.Group();
    const off = sp.hw + 14.2;
    tower.position.set(sp.x + sp.rx * off, sp.y + sp.ry * off, sp.z + sp.rz * off);
    tower.rotation.y = Math.atan2(sp.fx, sp.fz);

    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.72, 27.5, 10), darkSteelMat);
    mast.position.set(0, 13.75, 0);
    mast.castShadow = true;
    tower.add(mast);

    const screenTex = createMonzaTimingTowerTexture();
    const housing = new THREE.Mesh(new THREE.BoxGeometry(3.4, 15.2, 3.4), darkSteelMat);
    housing.position.set(0, 19.2, 0);
    housing.castShadow = true;
    tower.add(housing);
    const scrMat = new THREE.MeshBasicMaterial({ map: screenTex });
    for (const [px, pz, ry] of [
      [1.72, 0, Math.PI * 0.5],
      [-1.72, 0, -Math.PI * 0.5],
      [0, -1.72, Math.PI],
      [0, 1.72, 0],
    ]) {
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(3.15, 14.6), scrMat);
      scr.position.set(px, 19.2, pz);
      scr.rotation.y = ry;
      tower.add(scr);
    }
    // Red spire beacon cap
    const cap = new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.65, 3.7), rossoMat);
    cap.position.set(0, 27.0, 0);
    tower.add(cap);
    world.add(tower);
  }

  yield;
  // =========================================================================
  // 3. HERO 1955 SOPRAELEVATA HISTORIC BANKING OVERPASS (s = 3290 Serraglio!)
  //    Weathered curved banked concrete deck + flared viaduct trestle piers
  //    + extended 85m banked approach wing ramps curving into the woodland!
  // =========================================================================
  {
    const spO = track.sampleAtS(3290);
    const overpass = new THREE.Group();
    overpass.position.set(spO.x, spO.y, spO.z);
    overpass.rotation.y = Math.atan2(spO.fx, spO.fz);

    // Sweeping curved concrete banking deck spanning x = -98m .. +98m (local +X=LEFT, -X=RIGHT)
    const segs = 28;
    const halfSpan = 96;
    const deckW = 14.5;
    const bankSlope = 0.34; // ~19.5° authentic Sopraelevata approach banking!
    const pos = new Float32Array((segs + 1) * 2 * 3);
    const uvs = new Float32Array((segs + 1) * 2 * 2);
    const idx = [];
    for (let i = 0; i <= segs; i++) {
      const u = (i / segs) * 2 - 1; // -1..+1
      const x = u * halfSpan;
      // Gentle historic parabolic elevation cresting at y = 8.4m directly over the track & dipping into earthen banks
      const distOut = Math.max(0, Math.abs(x) - (spO.hw + 16));
      const drop = Math.min(5.2, distOut * 0.055);
      const yBase = 8.4 - drop;
      // Subtle curve sweep into the woodland
      const zCurve = u * u * 18.0;
      const vi = i * 6;
      pos[vi]     = x; pos[vi + 1] = yBase;                              pos[vi + 2] = zCurve - deckW * 0.5;
      pos[vi + 3] = x; pos[vi + 4] = yBase + Math.sin(bankSlope) * deckW; pos[vi + 5] = zCurve + deckW * 0.5;
      uvs[i * 4]     = (i / segs) * 8; uvs[i * 4 + 1] = 0;
      uvs[i * 4 + 2] = (i / segs) * 8; uvs[i * 4 + 3] = 1;
      if (i < segs) {
        const p0 = i * 2, p1 = p0 + 1, p2 = p0 + 2, p3 = p0 + 3;
        idx.push(p0, p1, p2, p1, p3, p2);
      }
      // Flared vintage concrete viaduct pier trestles strictly outside track barriers (|x| >= hw + 15.8m)!
      if (Math.abs(x) >= spO.hw + 15.8 && i % 3 === 0) {
        for (const [pzOff, extraH] of [[-deckW * 0.40, 0.2], [deckW * 0.40, Math.sin(bankSlope) * deckW]]) {
          const hCol = Math.max(2.5, yBase + extraH + 2.2);
          const col = new THREE.Mesh(new THREE.BoxGeometry(1.75, hCol, 2.1), pierMat);
          col.position.set(x, hCol * 0.5 - 2.2, zCurve + pzOff);
          col.castShadow = true;
          overpass.add(col);
        }
        const tieBeam = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.15, deckW * 0.92), pierMat);
        tieBeam.position.set(x, yBase + 1.4, zCurve);
        tieBeam.rotation.x = bankSlope;
        overpass.add(tieBeam);
      }
    }
    const deckGeo = new THREE.BufferGeometry();
    deckGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    deckGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    deckGeo.setIndex(idx);
    deckGeo.computeVertexNormals();
    const deckMesh = new THREE.Mesh(deckGeo, bankMat);
    deckMesh.castShadow = deckMesh.receiveShadow = true;
    overpass.add(deckMesh);

    // Underside solid concrete soffit girder + bright weathered concrete edge cornices directly above track
    const soffit = new THREE.Mesh(new THREE.BoxGeometry(spO.hw * 2 + 36, 1.35, deckW), bankMat);
    soffit.position.set(0, 8.15 + Math.sin(bankSlope) * deckW * 0.5 - 0.85, 0);
    soffit.rotation.x = bankSlope;
    soffit.castShadow = true;
    overpass.add(soffit);
    const corniceMat = new THREE.MeshStandardMaterial({ color: 0xc8cfd8, roughness: 0.78, envMapIntensity: 0.85 });
    const frontRim = new THREE.Mesh(new THREE.BoxGeometry(spO.hw * 2 + 38, 0.36, 0.55), corniceMat);
    frontRim.position.set(0, 8.55, -deckW * 0.5 + 0.15);
    overpass.add(frontRim);
    const topRim = new THREE.Mesh(new THREE.BoxGeometry(spO.hw * 2 + 38, 0.42, 0.65), corniceMat);
    topRim.position.set(0, 8.4 + Math.sin(bankSlope) * deckW + 0.18, deckW * 0.5 - 0.25);
    overpass.add(topRim);

    // Vintage weathered steel top safety rail along the upper rim of the banking bridge
    const railPts = [];
    for (let i = 0; i <= segs; i++) {
      const vi = i * 6;
      railPts.push(new THREE.Vector3(pos[vi + 3], pos[vi + 4] + 0.65, pos[vi + 5] - 0.35));
    }
    const railTube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(railPts), 32, 0.22, 6, false), rustRailMat);
    overpass.add(railTube);

    // Historic "SOPRAELEVATA • 1955" bridge fascia plaque facing oncoming 340 km/h traffic!
    const plaqueTex = makeSignTexture(
      1024, 160, '#2a2622', '#cd212a', '#008c45',
      'ANELLO ALTA VELOCITÀ • 1955', 'HISTORIC MONZA OVAL BANKING • EST. 1922', '#f3ede4'
    );
    const plaque = new THREE.Mesh(new THREE.PlaneGeometry(21.5, 1.85), new THREE.MeshBasicMaterial({ map: plaqueTex }));
    plaque.position.set(0, 8.2, -deckW * 0.5 - 0.14);
    plaque.rotation.y = Math.PI;
    overpass.add(plaque);
    const plaqueBack = new THREE.Mesh(new THREE.PlaneGeometry(21.5, 1.85), new THREE.MeshBasicMaterial({ map: plaqueTex }));
    plaqueBack.position.set(0, 11.4, deckW * 0.5 + 0.14);
    overpass.add(plaqueBack);

    world.add(overpass);
  }

  yield;
  // =========================================================================
  // 4. TWO MASSIVE 1955 SOPRAELEVATA BANKED OVAL ARC MONUMENTS (South & North)
  // =========================================================================
  const buildBankedOvalMonument = (cx, cz, radius, angStart, angEnd, segs = 32) => {
    const baseY = track.sampleTerrainElevation(cx, cz);
    const width = 18.5;
    const bankAngle = 0.50; // ~28.6° legendary concrete oval slope!
    const pos = new Float32Array((segs + 1) * 2 * 3);
    const uvs = new Float32Array((segs + 1) * 2 * 2);
    const idx = [];
    const railPts = [];
    for (let i = 0; i <= segs; i++) {
      const a = angStart + (i / segs) * (angEnd - angStart);
      const ca = Math.cos(a), sa = Math.sin(a);
      const rIn = radius - width * 0.5;
      const rOut = radius + width * 0.5;
      const topY = baseY + 1.4 + Math.sin(bankAngle) * width;
      const vi = i * 6;
      pos[vi]     = cx + ca * rIn;  pos[vi + 1] = baseY + 1.4; pos[vi + 2] = cz + sa * rIn;
      pos[vi + 3] = cx + ca * rOut; pos[vi + 4] = topY;        pos[vi + 5] = cz + sa * rOut;
      uvs[i * 4]     = (i / segs) * 6; uvs[i * 4 + 1] = 0;
      uvs[i * 4 + 2] = (i / segs) * 6; uvs[i * 4 + 3] = 1;
      railPts.push(new THREE.Vector3(cx + ca * (rOut - 0.35), topY + 0.65, cz + sa * (rOut - 0.35)));
      if (i < segs) {
        const p0 = i * 2, p1 = p0 + 1, p2 = p0 + 2, p3 = p0 + 3;
        idx.push(p0, p1, p2, p1, p3, p2);
      }
      if (i % 3 === 0) {
        const hPier = topY - baseY + 1.8;
        const pier = new THREE.Mesh(new THREE.BoxGeometry(1.9, hPier, 2.4), pierMat);
        pier.position.set(cx + ca * (rOut - 1.4), baseY + hPier * 0.5 - 1.4, cz + sa * (rOut - 1.4));
        pier.rotation.y = -a;
        world.add(pier);
        const midPier = new THREE.Mesh(new THREE.BoxGeometry(1.5, hPier * 0.54, 1.9), pierMat);
        midPier.position.set(cx + ca * radius, baseY + hPier * 0.27 - 1.2, cz + sa * radius);
        midPier.rotation.y = -a;
        world.add(midPier);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, bankMat);
    m.receiveShadow = true;
    world.add(m);
    world.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(railPts), 36, 0.24, 6, false), rustRailMat));
  };
  buildBankedOvalMonument(-95, 565, 108, -0.45, 2.05, 32);  // South Sopraelevata (246m from track!)
  buildBankedOvalMonument(-210, -560, 102, 2.45, 4.95, 32); // North Sopraelevata (301m from track!)

  yield;
  // =========================================================================
  // 5. CHICANE ESCAPE ROADS, GREEN/WHITE CHEVRON RUNOFFS & ORANGE SLALOM BLOCKS
  // =========================================================================
  yield;
  // =========================================================================
  // 5B. OPEN VARIANTE DEL RETTIFILO (TURN 1–2) STRAIGHT-ON ESCAPE ROAD,
  //     EMERALD-GREEN APRONS, STAGGERED CHEVRON FOAM BOARDS & CURVED ORANGE CRESCENTS!
  // =========================================================================
  const createSlalomChevronTex = (passDir) => {
    const W = 512;
    const H = 128;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = '#d62828'; // Iconic Monza FIA red-orange polystyrene board
    g.fillRect(0, 0, W, H);
    // Bold crisp white directional chevrons pointing toward the open slalom gap!
    g.fillStyle = '#f8fafc';
    const step = 64;
    const dir = passDir >= 0 ? 1 : -1;
    for (let x = -step; x < W + step; x += step) {
      g.beginPath();
      g.moveTo(x, 12);
      g.lineTo(x + 28, 12);
      g.lineTo(x + 28 + dir * 24, H * 0.5);
      g.lineTo(x + 28, H - 12);
      g.lineTo(x, H - 12);
      g.lineTo(x + dir * 24, H * 0.5);
      g.closePath();
      g.fill();
    }
    // Clean white top & bottom border strips + subtle polystyrene block vertical seams
    g.fillStyle = '#f8fafc';
    g.fillRect(0, 0, W, 8);
    g.fillRect(0, H - 8, W, 8);
    g.fillStyle = 'rgba(20,24,30,0.22)';
    for (let x = 128; x < W; x += 128) g.fillRect(x, 0, 2, H);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };

  /** Smooth curved low-profile rounded orange apex banana crescent hugging Tricolore kerbs (no boxy blocks!). */
  const buildCurvedOrangeCrescent = (s0, s1, side, innerPad, crescentW, peakH, steps = 28) => {
    const cols = 6; // smooth rounded arch across width
    const positions = [];
    const indices = [];
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const s = s0 + (s1 - s0) * u;
      const sp = track.sampleSmoothAtS(s);
      const endTaper = Math.pow(Math.sin(u * Math.PI), 0.52);
      const hScale = endTaper * peakH;
      const wNow = crescentW * (0.35 + 0.65 * Math.pow(Math.sin(u * Math.PI), 0.38));
      for (let j = 0; j < cols; j++) {
        const v = j / (cols - 1);
        const absLat = sp.hw + innerPad + v * wNow;
        const lat = side * absLat;
        const arch = Math.sin(v * Math.PI);
        const yOff = 0.005 + hScale * arch;
        positions.push(sp.x + sp.rx * lat, sp.y + sp.ry * lat + yOff, sp.z + sp.rz * lat);
      }
    }
    for (let i = 0; i < steps; i++) {
      for (let j = 0; j < cols - 1; j++) {
        const a = i * cols + j;
        const b = a + 1;
        const c = (i + 1) * cols + j;
        const d = c + 1;
        if (side > 0) indices.push(a, b, c, b, d, c);
        else indices.push(a, c, b, b, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  };

  const monzaChicane = getMonzaChicaneData(track);
  if (monzaChicane) {
    const { ptsL, ptsR, ptsE, slalomBoards } = monzaChicane;

    // 1) Seamless flat Lombardy park grass/turf base spanning strictly between the wide outer walls [515..765]
    {
      const gPos = [];
      const gUv = [];
      const gIdx = [];
      for (let i = 0; i < ptsL.length; i++) {
        const pL = ptsL[i];
        const pR = ptsR[i];
        const lx = pL.x - pL.rx * 1.4;
        const lz = pL.z - pL.rz * 1.4;
        const rx = pR.x + pR.rx * 1.4;
        const rz = pR.z + pR.rz * 1.4;
        const baseY = Math.min(pL.y, pR.y) - 0.072;
        gPos.push(lx, baseY, lz, rx, baseY, rz);
        const v = (i / (ptsL.length - 1)) * 11.0;
        gUv.push(0, v, 4.5, v);
      }
      for (let i = 0; i < ptsL.length - 1; i++) {
        const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
        gIdx.push(a, b, c, b, d, c);
      }
      const gGeo = new THREE.BufferGeometry();
      gGeo.setAttribute('position', new THREE.Float32BufferAttribute(gPos, 3));
      gGeo.setAttribute('uv', new THREE.Float32BufferAttribute(gUv, 2));
      gGeo.setIndex(gIdx);
      gGeo.computeVertexNormals();
      const plazaGrassTex = tex?.grassMap ? tex.grassMap.clone() : null;
      if (plazaGrassTex) {
        plazaGrassTex.wrapS = plazaGrassTex.wrapT = THREE.RepeatWrapping;
        plazaGrassTex.repeat.set(1.0, 1.0);
        plazaGrassTex.needsUpdate = true;
      }
      const plazaGrassMat = new THREE.MeshStandardMaterial({
        map: plazaGrassTex || undefined,
        color: plazaGrassTex ? 0x9ec488 : 0x5c8549,
        roughness: 0.96,
        metalness: 0.0,
      });
      const gMesh = new THREE.Mesh(gGeo, plazaGrassMat);
      gMesh.receiveShadow = true;
      world.add(gMesh);
    }

    // Helper: build flat ribbon along any world polyline (for the straight-on dark-asphalt escape road!)
    const buildPolyRibbon = (pts, latL, latR, yOff, uScale, vScale) => {
      const pos = [];
      const uv = [];
      const idx = [];
      let dist = 0;
      for (let i = 0; i < pts.length; i++) {
        if (i > 0) dist += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
        const p = pts[i];
        pos.push(
          p.x + p.rx * latL, p.y + yOff, p.z + p.rz * latL,
          p.x + p.rx * latR, p.y + yOff, p.z + p.rz * latR
        );
        uv.push(0, dist * vScale, (latR - latL) * uScale, dist * vScale);
      }
      for (let i = 0; i < pts.length - 1; i++) {
        const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
        idx.push(a, b, c, b, d, c);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    };

    const escAsphaltMat = new THREE.MeshStandardMaterial({
      map: tex?.asphaltMap || undefined,
      normalMap: tex?.asphaltNormal || undefined,
      normalScale: new THREE.Vector2(0.42, 0.42),
      color: 0x3b4048,
      roughness: 0.86,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 2,
    });
    const emeraldApronMat = new THREE.MeshStandardMaterial({
      normalMap: tex?.asphaltNormal || undefined,
      normalScale: new THREE.Vector2(0.24, 0.24),
      color: 0x1ba366, // Iconic Monza bright emerald-green painted asphalt apron!
      roughness: 0.72,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const whiteStripeMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.68,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });

    // 2) Wide open dark-asphalt straight-on Escape Road (11.8 m wide) + emerald-green edges & crisp white lines
    //    (Edge stripes clipped strictly outside main racing asphalt so ZERO lines cross Turn 1 entry or Turn 2 exit!)
    const escRoadMesh = new THREE.Mesh(
      buildPolyRibbon(ptsE, -MONZA_ESCAPE_HW, MONZA_ESCAPE_HW, -0.026, 0.085, 0.085),
      escAsphaltMat
    );
    escRoadMesh.receiveShadow = true;
    world.add(escRoadMesh);
    for (const sgn of [-1, 1]) {
      const edgePts = ptsE.filter((ep) => {
        const ex = ep.x + ep.rx * (sgn * MONZA_ESCAPE_HW);
        const ez = ep.z + ep.rz * (sgn * MONZA_ESCAPE_HW);
        const pr = track.projectPoint(ex, ez, ep.s);
        return Math.abs(pr.lat) > pr.sample.hw + 0.65;
      });
      if (edgePts.length < 2) continue;
      const a0 = sgn < 0 ? -(MONZA_ESCAPE_HW + 0.90) : MONZA_ESCAPE_HW;
      const a1 = sgn < 0 ? -MONZA_ESCAPE_HW : (MONZA_ESCAPE_HW + 0.90);
      const edgeGreen = new THREE.Mesh(buildPolyRibbon(edgePts, a0, a1, -0.024, 0.2, 0.1), emeraldApronMat);
      edgeGreen.receiveShadow = true;
      const w0 = sgn < 0 ? -(MONZA_ESCAPE_HW + 0.02) : (MONZA_ESCAPE_HW - 0.20);
      const w1 = sgn < 0 ? -(MONZA_ESCAPE_HW - 0.20) : (MONZA_ESCAPE_HW + 0.02);
      const edgeWhite = new THREE.Mesh(buildPolyRibbon(edgePts, w0, w1, -0.020, 1, 0.1), whiteStripeMat);
      edgeWhite.receiveShadow = true;
      world.add(edgeGreen, edgeWhite);
    }

    // 3) Wide open dark-asphalt infield triangle inside Turn 1 right (matches real Monza onboard right side!)
    if (buildTrackRibbon) {
      const infieldPad = new THREE.Mesh(
        buildTrackRibbon(
          track, 574, 658, 36,
          (sp, _, frac) => {
            const bell = Math.pow(Math.sin(frac * Math.PI), 0.55);
            return [sp.hw + 0.8, sp.hw + 1.2 + bell * 13.8];
          },
          () => [-0.036, -0.044],
          0.12,
          false
        ),
        escAsphaltMat
      );
      infieldPad.receiveShadow = true;
      world.add(infieldPad);

      // 4) Iconic bright emerald-green painted aprons + crisp white border lines around T1 & T2!
      const apronSpecs = [
        // Turn 1 inside right wide curved emerald apron + white border
        { s0: 586, s1: 648, side:  1, baseW: 0.85, peakExtra: 3.85, border: true,  steps: 36 },
        // Turn 1 outside left bright green border framing the escape road entrance
        { s0: 572, s1: 644, side: -1, baseW: 0.75, peakExtra: 0.55, border: false, steps: 32 },
        // Turn 2 inside left curved emerald apron + white border
        { s0: 642, s1: 688, side: -1, baseW: 0.80, peakExtra: 2.95, border: true,  steps: 28 },
        // Turn 2 exit outside right emerald border
        { s0: 648, s1: 736, side:  1, baseW: 0.90, peakExtra: 0.55, border: false, steps: 28 },
      ];
      for (const ap of apronSpecs) {
        const widthAt = (f) => ap.baseW + ap.peakExtra * Math.pow(Math.sin(f * Math.PI), 0.62);
        const geo = buildTrackRibbon(
          track, ap.s0, ap.s1, ap.steps,
          (sp, _, frac) => {
            const w = widthAt(frac);
            return ap.side > 0 ? [sp.hw, sp.hw + w] : [-(sp.hw + w), -sp.hw];
          },
          () => [-0.012, -0.014],
          0.22,
          false
        );
        const mesh = new THREE.Mesh(geo, emeraldApronMat);
        mesh.receiveShadow = true;
        world.add(mesh);
        if (ap.border) {
          const bGeo = buildTrackRibbon(
            track, ap.s0, ap.s1, ap.steps,
            (sp, _, frac) => {
              const w = widthAt(frac);
              return ap.side > 0 ? [sp.hw + w - 0.18, sp.hw + w + 0.04] : [-(sp.hw + w + 0.04), -(sp.hw + w - 0.18)];
            },
            () => [-0.008, -0.008],
            0.22,
            false
          );
          const bMesh = new THREE.Mesh(bGeo, whiteStripeMat);
          bMesh.receiveShadow = true;
          world.add(bMesh);
        }
      }
    }

    // 5) 4 staggered wide red-and-white directional chevron polystyrene slalom barrier boards across the escape road!
    const chevRightTex = createSlalomChevronTex(+1);
    const chevLeftTex = createSlalomChevronTex(-1);
    const foamSideMat = new THREE.MeshStandardMaterial({ color: 0xd62828, roughness: 0.72 });
    const foamBaseMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.88 });
    for (const b of slalomBoards) {
      const grp = new THREE.Group();
      grp.position.set(b.x, b.y - 0.025, b.z);
      grp.rotation.y = b.yaw;
      const faceTex = b.passDir > 0 ? chevRightTex : chevLeftTex;
      const faceMat = new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.62, metalness: 0.02 });
      const mats = [foamSideMat, foamSideMat, whiteMat, foamBaseMat, faceMat, faceMat];
      const board = new THREE.Mesh(new THREE.BoxGeometry(b.width, b.height, b.depth), mats);
      board.position.y = b.height * 0.5 + 0.04;
      board.castShadow = true;
      board.receiveShadow = true;
      grp.add(board);
      const baseRail = new THREE.Mesh(new THREE.BoxGeometry(b.width + 0.14, 0.06, b.depth + 0.18), foamBaseMat);
      baseRail.position.y = 0.03;
      grp.add(baseRail);
      world.add(grp);
    }
  }

  // Roggia & Ascari secondary chevron escape strips (unchanged)
  if (buildTrackRibbon) {
    const chevMat = new THREE.MeshStandardMaterial({
      map: createMonzaChevronRunoffTexture(),
      roughness: 0.88,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });
    const escapeZones = [
      { s0: 1785, s1: 1895, side: 1, inOff: 1.85, outOff: 6.8 }, // T4-T5 Roggia escape!
      { s0: 3605, s1: 3745, side: 1, inOff: 1.85, outOff: 6.6 }, // T8-T9 Ascari escape!
    ];
    for (const ez of escapeZones) {
      const geo = buildTrackRibbon(
        track, ez.s0, ez.s1, 18,
        (sp) => {
          const a = ez.side * (sp.hw + ez.inOff);
          const b = ez.side * (sp.hw + ez.outOff);
          return a < b ? [a, b] : [b, a];
        },
        () => [0.028, 0.028],
        0.09,
        false
      );
      const mesh = new THREE.Mesh(geo, chevMat);
      mesh.receiveShadow = true;
      world.add(mesh);
    }
  }

  // Roggia foam return boards
  const foamOrange = new THREE.MeshStandardMaterial({ color: 0xea6a1a, roughness: 0.50, metalness: 0.03 });
  const roggiaSlalom = [
    { s: 1815, side: 1, off: 4.4 },
    { s: 1844, side: 1, off: 5.2 },
    { s: 1872, side: 1, off: 4.3 },
  ];
  for (const sl of roggiaSlalom) {
    const sp = track.sampleSmoothAtS(sl.s);
    const lat = sl.side * (sp.hw + sl.off);
    const blk = new THREE.Group();
    blk.position.set(sp.x + sp.rx * lat, sp.y + sp.ry * lat, sp.z + sp.rz * lat);
    blk.rotation.y = Math.atan2(sp.fx, sp.fz);
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.52, 0.28), foamOrange);
    body.position.y = 0.26;
    blk.add(body);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.87, 0.14, 0.30), whiteMat);
    stripe.position.y = 0.28;
    blk.add(stripe);
    world.add(blk);
  }

  // Authentic smooth curved low-profile rounded ORANGE banana crescents hugging Tricolore apex kerbs!
  // (Replaces boxy rectangular orange blocks & tall yellow bollards at T1-T2, Roggia & Ascari!)
  const crescentSpecs = [
    { s0: 613,  s1: 637,  side:  1, innerPad: 1.16, w: 0.62, h: 0.044 }, // T1 Rettifilo right apex
    { s0: 649,  s1: 673,  side: -1, innerPad: 1.16, w: 0.58, h: 0.042 }, // T2 Rettifilo left apex
    { s0: 1810, s1: 1834, side: -1, innerPad: 1.62, w: 0.56, h: 0.038 }, // T4 Roggia left apex
    { s0: 1860, s1: 1884, side:  1, innerPad: 1.62, w: 0.56, h: 0.038 }, // T5 Roggia right apex
    { s0: 3624, s1: 3648, side: -1, innerPad: 1.62, w: 0.52, h: 0.032 }, // T8 Ascari entry
    { s0: 3732, s1: 3762, side:  1, innerPad: 1.62, w: 0.54, h: 0.034 }, // T9 Ascari mid
    { s0: 3818, s1: 3844, side: -1, innerPad: 1.62, w: 0.52, h: 0.032 }, // T10 Ascari exit
  ];
  for (const cs of crescentSpecs) {
    const cMesh = new THREE.Mesh(
      buildCurvedOrangeCrescent(cs.s0, cs.s1, cs.side, cs.innerPad, cs.w, cs.h, 28),
      foamOrange
    );
    cMesh.receiveShadow = true;
    cMesh.castShadow = true;
    world.add(cMesh);
  }

  yield;
  // =========================================================================
  // 6. INTERLOCKING TRICOLORE / RED-WHITE TECPRO BARRIERS & FIA LED LIGHT PANELS
  // =========================================================================
  {
    const tecGeo = new THREE.BoxGeometry(0.95, 1.02, 1.38);
    const tecRedMats = [];
    const tecWhtMats = [];
    const tecGrnMats = [];
    const dummy = new THREE.Object3D();
    // Follow the wide outer left wall along T1 escape road so Tecpro NEVER blocks the open runoff!
    if (monzaChicane) {
      let bi = 0;
      for (let s = 560; s <= 715; s += 1.55) {
        const mPt = sampleMonzaWallPoint(track, s, -1);
        if (!mPt) continue;
        dummy.position.set(mPt.x + mPt.rx * 0.62, mPt.y + 0.51, mPt.z + mPt.rz * 0.62);
        dummy.rotation.set(0, Math.atan2(mPt.fx, mPt.fz), 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        const mod = bi % 3;
        if (mod === 0) tecRedMats.push(dummy.matrix.clone());
        else if (mod === 1) tecWhtMats.push(dummy.matrix.clone());
        else tecGrnMats.push(dummy.matrix.clone());
        bi++;
      }
    }
    const zones = [
      [1775, 1895, 1, 20.6],
      [2155, 2325, -1, 20.6], [2520, 2635, -1, 20.6],
      [3595, 3685, 1, 20.6], [3700, 3815, -1, 20.6],
      [4800, 5100, -1, 20.6],
    ];
    for (const [s0, s1, side, dOff] of zones) {
      let bi = 0;
      for (let s = s0; s <= s1; s += 1.48) {
        const sp = track.sampleSmoothAtS(s);
        const off = side * (sp.hw + dOff - 0.55);
        dummy.position.set(sp.x + sp.rx * off, sp.y + sp.ry * off + 0.51, sp.z + sp.rz * off);
        dummy.rotation.set(0, Math.atan2(sp.fx, sp.fz), 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        const mod = bi % 3;
        if (mod === 0) tecRedMats.push(dummy.matrix.clone());
        else if (mod === 1) tecWhtMats.push(dummy.matrix.clone());
        else tecGrnMats.push(dummy.matrix.clone());
        bi++;
      }
    }
    for (const [arr, mat] of [[tecRedMats, rossoMat], [tecWhtMats, whiteMat], [tecGrnMats, greenMat]]) {
      if (!arr.length) continue;
      const inst = new THREE.InstancedMesh(tecGeo, mat, arr.length);
      arr.forEach((m, i) => inst.setMatrixAt(i, m));
      world.add(inst);
    }

    // Illuminated Digital FIA Marshall LED Flag Panels around the entire 5.79 km circuit!
    const ledGreen = new THREE.MeshBasicMaterial({ color: 0x22c55e });
    const pitCfg = resolvePitConfig(track);
    for (let s = 180; s < totalLen - 120; s += 340) {
      const sp = track.sampleSmoothAtS(s);
      const side = (Math.floor(s / 340) % 2 === 0) ? -1 : 1;
      if (side === pitCfg.side && isInPitWrapSpan(s, pitCfg.ribbonStartS - 20, pitCfg.exitRibbonEndS + 20)) continue;
      const hasGrav = track.hasGravelAt(s, side, 8.0);
      const off = side * (sp.hw + (hasGrav ? 22.8 : 14.3));
      const grp = new THREE.Group();
      grp.position.set(sp.x + sp.rx * off, sp.y + sp.ry * off, sp.z + sp.rz * off);
      grp.rotation.y = Math.atan2(sp.fx, sp.fz);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 3.8, 6), darkSteelMat);
      pole.position.y = 1.9;
      grp.add(pole);
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.92, 0.18), darkSteelMat);
      box.position.y = 3.85;
      grp.add(box);
      const led = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.72), ledGreen);
      led.position.set(0, 3.85, -0.10);
      led.rotation.y = Math.PI;
      grp.add(led);
      world.add(grp);
    }
  }

  yield;
  // =========================================================================
  // 7. 6 GIANT BROADCAST LED JUMBOTRON VIDEO SCREENS (Facing Key Grandstands!)
  // =========================================================================
  {
    const jumboTex = createMonzaJumbotronTexture();
    const jumboScreenMat = new THREE.MeshBasicMaterial({ map: jumboTex });
    const screenSpecs = [
      { s: 110,  side:  1, off: 23.0 }, // Opposite Tribuna Centrale Nord
      { s: 718,  side:  1, off: 17.5 }, // Exiting Prima Variante onto Curva Biassono
      { s: 1850, side:  1, off: 25.5 }, // Roggia Chicane
      { s: 2240, side:  1, off: 17.5 }, // Lesmo 1
      { s: 3755, side:  1, off: 18.0 }, // Opposite Ascari Tribuna
      { s: 4930, side:  1, off: 18.5 }, // Opposite Parabolica / Alboreto
    ];
    for (const sc of screenSpecs) {
      const sp = track.sampleAtS(sc.s);
      const lat = sc.side * (sp.hw + sc.off);
      const px = sp.x + sp.rx * lat;
      const pz = sp.z + sp.rz * lat;
      if (!isClearOfTrack(track, px, pz, 11.5)) continue;
      const grp = new THREE.Group();
      grp.position.set(px, sp.y + sp.ry * lat, pz);
      grp.rotation.y = Math.atan2(sp.fx, sp.fz) + (sc.side > 0 ? Math.PI * 0.36 : -Math.PI * 0.36);
      for (const mx of [-4.2, 4.2]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.55, 8.8, 0.55), darkSteelMat);
        leg.position.set(mx, 4.4, 0);
        grp.add(leg);
      }
      const frame = new THREE.Mesh(new THREE.BoxGeometry(11.6, 6.2, 0.55), darkSteelMat);
      frame.position.set(0, 9.8, 0);
      frame.castShadow = true;
      grp.add(frame);
      // Double-sided live broadcast LED screen so drivers approaching from either angle never see a blank black slab!
      const scrFront = new THREE.Mesh(new THREE.PlaneGeometry(11.0, 5.5), jumboScreenMat);
      scrFront.position.set(0, 9.8, 0.30);
      grp.add(scrFront);
      const scrBack = new THREE.Mesh(new THREE.PlaneGeometry(11.0, 5.5), jumboScreenMat);
      scrBack.position.set(0, 9.8, -0.30);
      scrBack.rotation.y = Math.PI;
      grp.add(scrBack);
      world.add(grp);
    }
  }

  yield;
  // =========================================================================
  // 8. TIFOSI FLAG AVENUES & FERRARI / TRICOLORE BANNERS
  // =========================================================================
  {
    const poleGeo = new THREE.CylinderGeometry(0.055, 0.08, 8.6, 6);
    const flagGeo = new THREE.BoxGeometry(0.05, 1.45, 2.5);
    const poleMats = [];
    const flagColors = [0xcd212a, 0x008c45, 0xf4f6f9, 0xdc2626, 0xffd000];
    const flagBins = flagColors.map(() => []);
    const dummy = new THREE.Object3D();

    const flagZones = [
      [5520, 5780, -1, 14.5, 22],
      [20,   310,  -1, 14.5, 24],
      [960,  1380, -1, 16.5, 28],
      [3680, 3890, -1, 23.0, 24],
      [4820, 5120, -1, 23.5, 26],
    ];
    let fi = 0;
    for (const [s0, s1, side, dOff, step] of flagZones) {
      for (let s = s0; s <= s1; s += step) {
        const sp = track.sampleAtS(s);
        const lat = side * (sp.hw + dOff);
        const fx = sp.x + sp.rx * lat;
        const fz = sp.z + sp.rz * lat;
        if (!isClearOfTrack(track, fx, fz, 12.0)) continue;
        const fy = sp.y + sp.ry * lat;
        const yaw = Math.atan2(sp.fx, sp.fz);
        dummy.position.set(fx, fy + 4.3, fz);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        poleMats.push(dummy.matrix.clone());

        dummy.position.set(fx, fy + 7.75, fz);
        dummy.rotation.set(0, yaw + 0.25 + (fi % 3) * 0.14, 0);
        dummy.updateMatrix();
        flagBins[fi % flagColors.length].push(dummy.matrix.clone());
        fi++;
      }
    }
    if (poleMats.length) {
      const pInst = new THREE.InstancedMesh(poleGeo, whiteMat, poleMats.length);
      poleMats.forEach((m, i) => pInst.setMatrixAt(i, m));
      world.add(pInst);
    }
    flagBins.forEach((arr, bi) => {
      if (!arr.length) return;
      const mat = new THREE.MeshStandardMaterial({ color: flagColors[bi], roughness: 0.62 });
      const inst = new THREE.InstancedMesh(flagGeo, mat, arr.length);
      arr.forEach((m, i) => inst.setMatrixAt(i, m));
      world.add(inst);
    });
  }

  yield;
  // =========================================================================
  // 9. DENSE CLOSE-UP PARCO DI MONZA ROYAL OAK & POPLAR WOODLAND CORRIDOR!
  //    Frames Curva Grande, Biassono, Lesmo 1 & 2, Serraglio & Back Straight
  //    with a cathedral tunnel of towering ancient park trees!
  // =========================================================================
  {
    const treeSpecs = [];
    const pitCfg = resolvePitConfig(track);
    const gsList = track.grandstands || [];
    const nearGrandstand = (s, side) =>
      gsList.some((gs) => gs.side === side && isInPitWrapSpan(s, wrapS(gs.start - 14, totalLen), wrapS(gs.end + 14, totalLen)));

    const woodRows = IS_PHONE ? 3 : 6;
    // The same clearings the scattered park trees keep: banking, Villa Reale, paddock
    const clearOfLandmarks = (x, z) =>
      Math.hypot(x + 95, z - 565) > 135 && Math.hypot(x + 210, z + 560) > 125 && Math.hypot(x + 740, z + 220) > 95 && Math.hypot(x + 475, z - 260) > 68;
    const woodCorridors = [
      [740,  1760, 10], // Curva Biassono (Curva Grande) & Biassono Straight
      [1945, 2145, 10], // Roggia -> Lesmo 1
      [2315, 2505, 10], // Lesmo 1 -> Lesmo 2
      [2640, 3570, 10], // Curva del Serraglio & Banking Bridge approach
      [3910, 4760, 11], // Rettilineo Opposto (Back Straight)
      [5145, 5460, 13], // Parabolica exit woodland edge
    ];
    for (const [s0, s1, step] of woodCorridors) {
      for (let s = s0; s <= s1; s += step) {
        const sp = track.sampleAtS(s);
        for (const side of [-1, 1]) {
          if (side === pitCfg.side && isInPitWrapSpan(s, pitCfg.ribbonStartS - 25, pitCfg.exitRibbonEndS + 25)) continue;
          if (nearGrandstand(s, side)) continue;
          const hasGrav = track.hasGravelAt(s, side, 8.0);
          // Six staggered rows, taller towards the back: from the car the park reads as solid forest, not a row of trees
          for (let row = 0; row < woodRows; row++) {
            const distFromEdge = (hasGrav ? 28.0 : 20.6) + row * 8.5 + rng() * 5.5;
            const lat = side * (sp.hw + distFromEdge);
            const tx = sp.x + sp.rx * lat + sp.fx * (row % 2) * step * 0.5 + (rng() - 0.5) * 4.5;
            const tz = sp.z + sp.rz * lat + sp.fz * (row % 2) * step * 0.5 + (rng() - 0.5) * 4.5;
            if (!isClearOfTrack(track, tx, tz, hasGrav ? 26.0 : 19.6)) continue;
            if (!clearOfLandmarks(tx, tz)) continue;
            const ty = track.sampleTerrainElevation(tx, tz);
            treeSpecs.push({ x: tx, y: ty, z: tz, sc: 1.25 + row * 0.16 + rng() * 0.7, rot: rng() * Math.PI * 2 });
          }
        }
      }
    }
    if (treeSpecs.length) {
      const trunkGeo = new THREE.CylinderGeometry(0.22, 0.42, 6.0, 7);
      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x3b2c1e, roughness: 0.96 });
      const crownGeo = createBotanicalCanopyGeo();
      const crownMat = new THREE.MeshLambertMaterial({
        map: tex?.foliageMap || null, alphaTest: 0.36, side: THREE.DoubleSide,
        emissiveMap: tex?.foliageMap || null, emissive: 0x2c3030, // daylight filtering through, so the shaded side is not black
      });
      const tInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeSpecs.length);
      const cInst = new THREE.InstancedMesh(crownGeo, crownMat, treeSpecs.length * 2);
      const dummy = new THREE.Object3D();
      const cTmp = new THREE.Color();
      const oakShades = [0xb4b092, 0x9c9c82, 0x8a8c74, 0xc2ba9a, 0x7e8268];
      treeSpecs.forEach((tr, i) => {
        dummy.position.set(tr.x, tr.y + 2.7 * tr.sc - 0.6, tr.z);
        dummy.rotation.set(0, tr.rot, 0);
        dummy.scale.set(tr.sc, tr.sc, tr.sc);
        dummy.updateMatrix();
        tInst.setMatrixAt(i, dummy.matrix);

        const layers = [
          [0, 6.2, 0, 1.28, 1.18],
          [Math.cos(tr.rot) * 1.35, 4.75, Math.sin(tr.rot) * 1.35, 1.04, 0.94],
        ];
        for (let k = 0; k < 2; k++) {
          const [ox, oy, oz, sx, sy] = layers[k];
          dummy.position.set(tr.x + ox * tr.sc, tr.y + oy * tr.sc - 0.6, tr.z + oz * tr.sc);
          dummy.rotation.set(0, tr.rot + k * 1.55, 0);
          dummy.scale.set(tr.sc * sx, tr.sc * sy, tr.sc * sx);
          dummy.updateMatrix();
          const ci = i * 2 + k;
          cInst.setMatrixAt(ci, dummy.matrix);
          cTmp.setHex(oakShades[(i + k) % oakShades.length]);
          cInst.setColorAt(ci, cTmp);
        }
      });
      cInst.instanceColor.needsUpdate = true;
      world.add(tInst, cInst);
    }
  }

  yield;
  // =========================================================================
  // 10. VILLA REALE PAVILION, PADDOCK CLUB PLAZA & LOMBARDY VILLAS
  // =========================================================================
  // Neoclassical Villa Reale di Monza landmark in western park clearing (-740, -220 -> 184m clear!)
  {
    const vx = -740, vz = -220;
    const vy = track.sampleTerrainElevation(vx, vz);
    const villa = new THREE.Group();
    villa.position.set(vx, vy - 0.8, vz);
    villa.rotation.y = 0.22;
    const cream = new THREE.MeshStandardMaterial({ color: 0xf1e5cc, roughness: 0.78 });
    const terra = new THREE.MeshStandardMaterial({ color: 0xa24632, roughness: 0.76 });
    const mainWing = new THREE.Mesh(new THREE.BoxGeometry(68, 16, 22), cream);
    mainWing.position.y = 8;
    villa.add(mainWing);
    const mainRoof = new THREE.Mesh(new THREE.BoxGeometry(71, 3.2, 24.5), terra);
    mainRoof.position.y = 17.5;
    villa.add(mainRoof);
    for (const sx of [-26, 26]) {
      const sideWing = new THREE.Mesh(new THREE.BoxGeometry(16, 13.5, 34), cream);
      sideWing.position.set(sx, 6.75, 22);
      villa.add(sideWing);
      const sRoof = new THREE.Mesh(new THREE.BoxGeometry(18, 2.8, 36), terra);
      sRoof.position.set(sx, 14.8, 22);
      villa.add(sRoof);
    }
    world.add(villa);
  }

  // Modern Paddock Club Motorhome Plaza inside Paddock clearing (-475, 260 -> 105m clear!)
  {
    const px0 = -475, pz0 = 260;
    const py0 = track.sampleTerrainElevation(px0, pz0);
    const plaza = new THREE.Mesh(new THREE.BoxGeometry(74, 0.35, 110), new THREE.MeshStandardMaterial({ color: 0x454b54, roughness: 0.92 }));
    plaza.position.set(px0, py0 - 0.1, pz0);
    world.add(plaza);
    const teamCols = [0xdc2626, 0xf97316, 0x1d4ed8, 0x14b8a6, 0x059669, 0x334155];
    for (let i = 0; i < 6; i++) {
      const mh = new THREE.Group();
      mh.position.set(px0 + (i % 2 === 0 ? -16 : 16), py0, pz0 - 34 + Math.floor(i / 2) * 34);
      const body = new THREE.Mesh(new THREE.BoxGeometry(18, 7.6, 12), whiteMat);
      body.position.y = 3.8;
      mh.add(body);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(18.3, 1.15, 12.3), new THREE.MeshStandardMaterial({ color: teamCols[i], roughness: 0.38 }));
      stripe.position.y = 6.9;
      mh.add(stripe);
      const terrace = new THREE.Mesh(new THREE.BoxGeometry(17.2, 2.1, 11.2), glassMat);
      terrace.position.y = 4.6;
      mh.add(terrace);
      world.add(mh);
    }
  }

  // Lombardy Royal Park perimeter terracotta-roofed villas (strictly > 140 m from track!)
  const villas = [];
  for (let i = 0; i < 1200 && villas.length < 110; i++) {
    const x = (rng() - 0.5) * 3200;
    const z = (rng() - 0.5) * 3000;
    if (!isClearOfTrack(track, x, z, 140)) continue;
    villas.push({
      x, z,
      y: track.sampleTerrainElevation(x, z),
      w: 14 + rng() * 18,
      d: 12 + rng() * 16,
      h: 7 + rng() * 9.5,
      rot: rng() * Math.PI,
    });
  }
  if (villas.length) {
    const bodyInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.78 }), villas.length);
    const roofGeo = new THREE.ConeGeometry(0.76, 0.45, 4);
    roofGeo.rotateY(Math.PI * 0.25);
    const roofInst = new THREE.InstancedMesh(roofGeo, new THREE.MeshStandardMaterial({ roughness: 0.76 }), villas.length);
    const dummy = new THREE.Object3D();
    const cTmp = new THREE.Color();
    const walls = [0xf2e6d0, 0xe8d5b7, 0xeadfd1, 0xdfd3c3];
    const roofs = [0xa84432, 0x943d2c, 0xb5533e, 0x823728];
    villas.forEach((v, i) => {
      dummy.position.set(v.x, v.y + v.h * 0.5 - 1.2, v.z);
      dummy.rotation.set(0, v.rot, 0);
      dummy.scale.set(v.w, v.h, v.d);
      dummy.updateMatrix();
      bodyInst.setMatrixAt(i, dummy.matrix);
      cTmp.setHex(walls[i % walls.length]);
      bodyInst.setColorAt(i, cTmp);
      dummy.position.set(v.x, v.y + v.h + v.h * 0.20 - 1.2, v.z);
      dummy.scale.set(v.w * 1.06, v.h * 0.55, v.d * 1.06);
      dummy.updateMatrix();
      roofInst.setMatrixAt(i, dummy.matrix);
      cTmp.setHex(roofs[i % roofs.length]);
      roofInst.setColorAt(i, cTmp);
    });
    bodyInst.instanceColor.needsUpdate = true;
    roofInst.instanceColor.needsUpdate = true;
    world.add(bodyInst, roofInst);
  }
}
