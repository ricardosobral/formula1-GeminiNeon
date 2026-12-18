import { legsBehindBarriers } from '../track/barrierLine.js';
import * as THREE from 'three';
import { resolvePitConfig, isInPitWrapSpan } from '../track/pitLanePath.js';
import { createBotanicalCanopyGeo } from './monzaScenery.js';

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
 * Checks whether world point (px, pz) keeps at least `minClear` meters outside the main track edge (`sp.hw`)
 * across EVERY sample of the circuit (prevents intersecting parallel straights or tight infield loops!).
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
 * Strict reservoir exclusion buffers for Eastern Billings & Southern Guarapiranga lakes.
 */
function isInsideInterlagosLake(x, z, shoreMargin = 0) {
  const inEast =
    Math.hypot((x - 1120) / 0.9, (z - 80) / 1.35) < 960 + shoreMargin ||
    (x > 460 - shoreMargin * 0.5 && z > -650 - shoreMargin * 0.5 && z < 880 + shoreMargin * 0.5);
  const inSouth = Math.hypot((x + 420) / 1.4, (z - 1180) / 0.85) < 860 + shoreMargin;
  return inEast || inSouth;
}

/**
 * Shared canvas sign texture helper (`flipY = true` standard for upright planes & boxes).
 */
function makeSignTexture(w, h, bg, topBar, botBar, title, sub = '', fg = '#f8fafc', subFg = 'rgba(241,245,249,0.86)') {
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

  // Subtle Brazilian diagonal sheen stripe
  g.fillStyle = 'rgba(255,255,255,0.06)';
  g.beginPath();
  g.moveTo(0, h);
  g.lineTo(w * 0.18, 0);
  g.lineTo(w * 0.29, 0);
  g.lineTo(w * 0.11, h);
  g.closePath();
  g.fill();

  g.fillStyle = fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const mainPx = Math.round(h * (sub ? 0.34 : 0.44));
  g.font = `900 italic ${mainPx}px -apple-system, BlinkMacSystemFont, sans-serif`;
  g.fillText(title, w * 0.5, sub ? h * 0.43 : h * 0.52, w * 0.90);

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
 * Creates a crisp 3D extruded 5-point star mesh (iconic Heineken red star crown on Interlagos bridges & village!).
 */
function createStarGeometry(outerR = 1.45, innerR = 0.58, depth = 0.28) {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = (i * Math.PI) / 5 + Math.PI / 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

/**
 * 2048x256 F1 2026 São Paulo GP / Interlagos flush painted concrete + Armco safety barrier atlas!
 * CRITICAL: `buildBarrierWall()` maps `v = 0` to TOP and `v = 1` to BOTTOM -> `t.flipY = false`!
 * Features the unmistakable Brazilian Green / White / Yellow top cap, diagonal speed-chevron dividers,
 * weathered dark galvanized ribs, tire scuffs, and 8 crisp flush sponsor hoardings.
 */
export function createInterlagosBarrierTexture() {
  const W = 2048;
  const H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  const rng = mulberry32(19402026);

  // Base galvanized weathered dark concrete/steel body
  const bodyGrad = g.createLinearGradient(0, 0, 0, H);
  bodyGrad.addColorStop(0.0, '#1f2937');
  bodyGrad.addColorStop(0.12, '#333d4b');
  bodyGrad.addColorStop(0.55, '#46505e');
  bodyGrad.addColorStop(0.84, '#2d3540');
  bodyGrad.addColorStop(1.0, '#232932');
  g.fillStyle = bodyGrad;
  g.fillRect(0, 0, W, H);

  // Iconic Interlagos Brazilian Green / White / Yellow top safety cap ribbon (v = 0 top!)
  g.fillStyle = '#00843d';
  g.fillRect(0, 0, W, 10);
  g.fillStyle = '#f4f6f9';
  g.fillRect(0, 10, W, 6);
  g.fillStyle = '#ffd000';
  g.fillRect(0, 16, W, 9);
  g.fillStyle = '#0f172a';
  g.fillRect(0, 25, W, 3);

  // 8 flush F1 2026 São Paulo GP sponsor hoardings separated by vertical post joints & Brazilian speed chevrons
  const panels = [
    { bg: '#054022', accent: '#ef4444', fg: '#ffffff', title: 'HEINEKEN 0.0',    sub: 'WHEN YOU DRIVE, NEVER DRINK', star: true },
    { bg: '#0b2545', accent: '#ffd000', fg: '#ffffff', title: 'SÃO PAULO GP',    sub: 'AUTÓDROMO JOSÉ CARLOS PACE' },
    { bg: '#006838', accent: '#38bdf8', fg: '#f8fafc', title: 'aramco',          sub: 'GLOBAL PARTNER • FORMULA 1' },
    { bg: '#141418', accent: '#ffd000', fg: '#ffd000', title: 'PIRELLI',         sub: 'P ZERO • INTERLAGOS' },
    { bg: '#0b1e3b', accent: '#f8fafc', fg: '#ffffff', title: 'MSC CRUISES',     sub: 'OFFICIAL PARTNER' },
    { bg: '#8f1122', accent: '#f4f6f9', fg: '#ffffff', title: 'Lenovo',          sub: 'SMARTER TECHNOLOGY FOR ALL' },
    { bg: '#5c0c2d', accent: '#e2e8f0', fg: '#ffffff', title: 'QATAR AIRWAYS',   sub: 'OFFICIAL AIRLINE PARTNER' },
    { bg: '#06331c', accent: '#ffd000', fg: '#ffd000', title: 'INTERLAGOS',      sub: 'BRASIL • EST. 1940' },
  ];

  const pw = W / panels.length;
  panels.forEach((p, idx) => {
    const x0 = idx * pw;
    const padX = 12;
    const y0 = 34;
    const ph = 170;

    // Concrete post seam + painted Brazilian green/yellow/blue diagonal accent between panels
    g.fillStyle = '#1d242e';
    g.fillRect(x0, 28, padX, 182);
    g.fillStyle = '#00843d';
    g.fillRect(x0 + 2, 34, 3, ph);
    g.fillStyle = '#ffd000';
    g.fillRect(x0 + 5, 34, 3, ph);
    g.fillStyle = '#003da5';
    g.fillRect(x0 + 8, 34, 2, ph);

    // Flush sponsor hoarding plate
    g.fillStyle = p.bg;
    g.fillRect(x0 + padX, y0, pw - padX - 4, ph);

    // Diagonal light sheen across panel
    g.fillStyle = 'rgba(255,255,255,0.05)';
    g.beginPath();
    g.moveTo(x0 + padX, y0 + ph);
    g.lineTo(x0 + padX + 46, y0);
    g.lineTo(x0 + padX + 78, y0);
    g.lineTo(x0 + padX + 32, y0 + ph);
    g.closePath();
    g.fill();

    // Top & bottom trim bars on panel
    g.fillStyle = p.accent;
    g.fillRect(x0 + padX, y0, pw - padX - 4, 8);
    g.fillRect(x0 + padX, y0 + ph - 7, pw - padX - 4, 7);

    // Optional mini red star motif for Heineken panel
    if (p.star) {
      g.fillStyle = '#ef4444';
      g.font = '900 28px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('★', x0 + padX + (pw - padX) * 0.5, y0 + 28);
    }

    // Crisp right-side-up text (`flipY = false` -> top of canvas is top of wall!)
    g.fillStyle = p.fg;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '900 italic 42px -apple-system, BlinkMacSystemFont, sans-serif';
    g.fillText(p.title, x0 + padX + (pw - padX - 4) * 0.5, y0 + (p.star ? 84 : 78), pw - 34);

    g.fillStyle = 'rgba(241,245,249,0.84)';
    g.font = '800 15px -apple-system, BlinkMacSystemFont, sans-serif';
    g.fillText(p.sub, x0 + padX + (pw - padX - 4) * 0.5, y0 + 132, pw - 30);

    // Subtle steel corrugation highlight lines pressed across panel
    for (const ry of [62, 118, 174]) {
      g.fillStyle = 'rgba(255,255,255,0.055)';
      g.fillRect(x0 + padX, ry, pw - padX - 4, 3);
      g.fillStyle = 'rgba(0,0,0,0.14)';
      g.fillRect(x0 + padX, ry + 3, pw - padX - 4, 2);
    }
  });

  // Weathered concrete Jersey plinth base (y = 208..256)
  const baseGrad = g.createLinearGradient(0, 208, 0, H);
  baseGrad.addColorStop(0.0, '#6a737e');
  baseGrad.addColorStop(0.35, '#59626c');
  baseGrad.addColorStop(1.0, '#3e464f');
  g.fillStyle = baseGrad;
  g.fillRect(0, 208, W, H - 208);

  // Concrete expansion seams + subtle rubber tire scuff streaks along bottom edge
  g.fillStyle = 'rgba(20,24,30,0.45)';
  for (let x = 0; x < W; x += 128) {
    g.fillRect(x, 208, 3, H - 208);
  }
  for (let i = 0; i < 65; i++) {
    const sx = rng() * W;
    const sy = 152 + rng() * 88;
    const sw = 18 + rng() * 68;
    const sh = 4 + rng() * 11;
    g.fillStyle = `rgba(14,16,20,${(0.10 + rng() * 0.18).toFixed(2)})`;
    g.fillRect(sx, sy, sw, sh);
  }

  const t = new THREE.CanvasTexture(c);
  t.flipY = false; // Mandatory for buildBarrierWall (v=0 is TOP, v=1 is BOTTOM)!
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 8;
  return t;
}

/**
 * Painted Interlagos green/yellow/white diagonal speed-stripe asphalt runoff border texture.
 */
function createBrasilRunoffTexture() {
  const W = 512;
  const H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');

  // Deep Brazilian emerald painted asphalt apron
  g.fillStyle = '#0d6b3c';
  g.fillRect(0, 0, W, H);

  // Diagonal yellow & white FIA anti-cut runoff chevron stripes
  for (let y = -W; y < H + W; y += 96) {
    g.fillStyle = '#e5b80b';
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(W, y + W * 0.45);
    g.lineTo(W, y + W * 0.45 + 24);
    g.lineTo(0, y + 24);
    g.closePath();
    g.fill();

    g.fillStyle = '#eef2f6';
    g.beginPath();
    g.moveTo(0, y + 28);
    g.lineTo(W, y + W * 0.45 + 28);
    g.lineTo(W, y + W * 0.45 + 40);
    g.lineTo(0, y + 40);
    g.closePath();
    g.fill();
  }

  // Crisp inner white edge line + subtle asphalt grain wear
  g.fillStyle = '#f1f5f9';
  g.fillRect(0, 0, 26, H);
  g.fillStyle = '#074425';
  g.fillRect(W - 22, 0, 22, H);

  const rng = mulberry32(4007);
  for (let i = 0; i < 650; i++) {
    const shade = rng() > 0.5 ? 255 : 12;
    g.fillStyle = `rgba(${shade},${shade},${shade},${(0.04 + rng() * 0.08).toFixed(2)})`;
    g.fillRect(rng() * W, rng() * H, 4 + rng() * 14, 3 + rng() * 9);
  }

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/**
 * Vertical 4-sided live-styled F1 2026 São Paulo GP LED Position Timing Tower texture.
 */
function createBrasilTimingTowerTexture() {
  const W = 256;
  const H = 1024;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');

  g.fillStyle = '#0b0f17';
  g.fillRect(0, 0, W, H);

  // Header badge
  g.fillStyle = '#00843d';
  g.fillRect(0, 0, W, 92);
  g.fillStyle = '#ffd000';
  g.fillRect(0, 86, W, 10);
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '900 italic 38px -apple-system, BlinkMacSystemFont, sans-serif';
  g.fillText('F1 • BRA', W * 0.5, 42);
  g.font = '800 18px -apple-system, BlinkMacSystemFont, sans-serif';
  g.fillText('LAP 58 / 71', W * 0.5, 72);

  const rows = [
    ['1',  'VER', '#3671c6', 'INT'],
    ['2',  'NOR', '#ff8000', '+0.7'],
    ['3',  'LEC', '#e8002d', '+1.4'],
    ['4',  'PIA', '#ff8000', '+2.3'],
    ['5',  'HAM', '#e8002d', '+3.8'],
    ['6',  'BOR', '#00e701', '+5.1'],
    ['7',  'RUS', '#27f4d2', '+6.4'],
    ['8',  'ANT', '#27f4d2', '+7.9'],
    ['9',  'ALO', '#229971', '+9.6'],
    ['10', 'SAI', '#64c4ff', '+11.2'],
    ['11', 'GAS', '#ff87bc', '+13.0'],
    ['12', 'ALB', '#64c4ff', '+14.8'],
  ];

  const rowH = 72;
  rows.forEach(([pos, code, barCol, gap], idx) => {
    const y = 108 + idx * rowH;
    g.fillStyle = idx % 2 === 0 ? '#121826' : '#0f1420';
    g.fillRect(10, y, W - 20, rowH - 6);

    g.fillStyle = barCol;
    g.fillRect(10, y, 10, rowH - 6);

    g.fillStyle = idx < 3 ? '#ffd000' : '#f1f5f9';
    g.textAlign = 'left';
    g.font = '900 32px -apple-system, BlinkMacSystemFont, sans-serif';
    g.fillText(pos, 28, y + (rowH - 6) * 0.52);

    g.fillStyle = '#ffffff';
    g.font = '900 34px -apple-system, BlinkMacSystemFont, sans-serif';
    g.fillText(code, 78, y + (rowH - 6) * 0.52);

    g.fillStyle = idx === 0 ? '#34d399' : '#94a3b8';
    g.textAlign = 'right';
    g.font = '700 20px monospace';
    g.fillText(gap, W - 18, y + (rowH - 6) * 0.52);
  });

  // Footer
  g.fillStyle = '#ffd000';
  g.fillRect(0, H - 44, W, 44);
  g.fillStyle = '#0b1320';
  g.textAlign = 'center';
  g.font = '900 22px -apple-system, BlinkMacSystemFont, sans-serif';
  g.fillText('INTERLAGOS', W * 0.5, H - 21);

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/**
 * Custom architectural F1 2026 Interlagos overhead bridges:
 * - `'heineken'` (`s = 745, 1285, 3780`): Iconic emerald-green curved Heineken 0.0 Star Arch Bridge crowned with a 3D glowing red 5-point star!
 * - `'spgp'`     (`s = 1040`): Brazilian Green / Yellow / Blue glazed pedestrian truss bridge over Reta Oposta.
 * - `'pirelli'`  (`s = 1790`): Bold yellow/black PIRELLI P ZERO arched crown gantry bridge.
 */
export function buildInterlagosOverheadBridge(world, track, s, style = 'heineken') {
  const sp = track.sampleAtS(s);
  const g = new THREE.Group();
  g.position.set(sp.x, sp.y, sp.z);
  g.rotation.y = Math.atan2(sp.fx, sp.fz);

  const pitCfg = resolvePitConfig(track);
  const overPit = isInPitWrapSpan(s, pitCfg.ribbonStartS - 6, pitCfg.exitRibbonEndS + 6);
  const rightHasGravel = track.hasGravelAt(s, 1, 8.0);
  // Local +X = LEFT (side = -1), local -X = RIGHT (side = +1)
  const [behindL, behindR] = legsBehindBarriers(track, s); // never on the road side of a barrier
  const leftExt = Math.max(behindL, overPit ? sp.hw + 14.6 : sp.hw + 13.8);
  const rightExt = Math.max(behindR, rightHasGravel ? sp.hw + 22.8 : sp.hw + 14.4);
  const span = leftExt + rightExt;
  const cx = 0.5 * (leftExt - rightExt);

  const darkSteel = new THREE.MeshStandardMaterial({ color: 0x1b222d, metalness: 0.72, roughness: 0.32 });
  const whiteSteel = new THREE.MeshStandardMaterial({ color: 0xeef2f6, metalness: 0.40, roughness: 0.36 });
  const emeraldMat = new THREE.MeshStandardMaterial({ color: 0x00843d, roughness: 0.30, metalness: 0.22 });
  const deepEmeraldMat = new THREE.MeshStandardMaterial({ color: 0x054624, roughness: 0.34, metalness: 0.28 });
  const yellowMat = new THREE.MeshStandardMaterial({ color: 0xffd000, roughness: 0.28, metalness: 0.30 });
  const blueMat = new THREE.MeshStandardMaterial({ color: 0x003da5, roughness: 0.34, metalness: 0.22 });
  const starRedMat = new THREE.MeshStandardMaterial({
    color: 0xe11d48,
    emissive: 0x9f1239,
    emissiveIntensity: 0.55,
    roughness: 0.24,
    metalness: 0.20,
  });
  const footMat = new THREE.MeshStandardMaterial({ color: 0x5c646d, roughness: 0.90 });

  // Twin steel lattice piers strictly outside safety barriers
  const pierMat = style === 'heineken' ? deepEmeraldMat : style === 'spgp' ? whiteSteel : darkSteel;
  for (const lx of [leftExt, -rightExt]) {
    const col = new THREE.Mesh(new THREE.BoxGeometry(1.35, 9.6, 2.3), pierMat);
    col.position.set(lx, 4.8, 0);
    col.castShadow = true;
    g.add(col);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.3, 3.1), footMat);
    foot.position.set(lx, 0.65, 0);
    g.add(foot);
  }

  // Main deck beam (bottom clearance y = 7.58 m — well above cars!)
  const deckMat = style === 'heineken' ? deepEmeraldMat : style === 'spgp' ? whiteSteel : darkSteel;
  const deck = new THREE.Mesh(new THREE.BoxGeometry(span + 1.4, 2.2, 2.55), deckMat);
  deck.position.set(cx, 8.70, 0);
  deck.castShadow = true;
  g.add(deck);

  if (style === 'heineken') {
    // Soaring emerald tubular parabolic arch crowned by the unmistakable 3D glowing red Heineken Star!
    const archPts = [];
    for (let i = 0; i <= 20; i++) {
      const u = (i / 20) * 2 - 1;
      archPts.push(new THREE.Vector3(cx + u * (span * 0.49), 9.4 + (1 - u * u) * 5.1, 0));
    }
    const curve = new THREE.CatmullRomCurve3(archPts);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 26, 0.36, 8, false), emeraldMat);
    tube.castShadow = true;
    g.add(tube);

    // Subtle white inner trim rib + vertical steel hanger rods
    const lowerBand = new THREE.Mesh(new THREE.BoxGeometry(span + 0.8, 0.24, 2.75), emeraldMat);
    lowerBand.position.set(cx, 7.56, 0);
    g.add(lowerBand);
    const upperBand = new THREE.Mesh(new THREE.BoxGeometry(span + 0.8, 0.26, 2.75), whiteSteel);
    upperBand.position.set(cx, 9.86, 0);
    g.add(upperBand);

    for (let i = 2; i <= 18; i += 2) {
      const pt = archPts[i];
      const rodH = pt.y - 9.6;
      if (rodH > 0.3) {
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, rodH, 6), whiteSteel);
        rod.position.set(pt.x, 9.6 + rodH * 0.5, 0);
        g.add(rod);
      }
    }

    // 3D extruded glowing red 5-point star centered at the arch apex (facing both directions!)
    const starMesh = new THREE.Mesh(createStarGeometry(1.75, 0.68, 0.36), starRedMat);
    starMesh.position.set(cx, 15.1, 0);
    starMesh.castShadow = true;
    g.add(starMesh);
    // White circular halo ring backing the star
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.85, 0.14, 8, 28), whiteSteel);
    ring.position.set(cx, 15.1, 0);
    g.add(ring);

    const bTex = makeSignTexture(
      1024, 192, '#043c1f', '#00a651', '#ef4444',
      '★  HEINEKEN 0.0  ★', 'GRANDE PRÊMIO DE SÃO PAULO • INTERLAGOS', '#ffffff'
    );
    for (const [pz, ry] of [[-1.30, Math.PI], [1.30, 0]]) {
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(Math.min(span - 3.6, 22.5), 1.96),
        new THREE.MeshBasicMaterial({ map: bTex })
      );
      sign.position.set(cx, 8.70, pz);
      sign.rotation.y = ry;
      g.add(sign);
    }
  } else if (style === 'spgp') {
    // Brazilian Green / Yellow / Blue segmented top canopy + glazed pedestrian bridge silhouette
    const segW = (span + 0.8) / 3;
    [emeraldMat, yellowMat, blueMat].forEach((m, i) => {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(segW, 0.42, 2.82), m);
      bar.position.set(cx + (i - 1) * segW, 9.98, 0);
      g.add(bar);
    });
    const botTrim = new THREE.Mesh(new THREE.BoxGeometry(span + 0.8, 0.24, 2.75), yellowMat);
    botTrim.position.set(cx, 7.56, 0);
    g.add(botTrim);

    // Subtle arched truss top chord
    const archPts = [];
    for (let i = 0; i <= 16; i++) {
      const u = (i / 16) * 2 - 1;
      archPts.push(new THREE.Vector3(cx + u * (span * 0.46), 10.1 + (1 - u * u) * 2.4, 0));
    }
    const truss = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(archPts), 20, 0.22, 6, false), whiteSteel);
    g.add(truss);

    const bTex = makeSignTexture(
      1024, 192, '#0b2545', '#00843d', '#ffd000',
      'SÃO PAULO GP • BRASIL', 'AUTÓDROMO JOSÉ CARLOS PACE • INTERLAGOS', '#ffffff'
    );
    for (const [pz, ry] of [[-1.30, Math.PI], [1.30, 0]]) {
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(Math.min(span - 3.6, 22.5), 1.94),
        new THREE.MeshBasicMaterial({ map: bTex })
      );
      sign.position.set(cx, 8.70, pz);
      sign.rotation.y = ry;
      g.add(sign);
    }
  } else {
    // Bold PIRELLI P ZERO yellow/black arched gantry crown
    const topBand = new THREE.Mesh(new THREE.BoxGeometry(span + 0.8, 0.36, 2.78), yellowMat);
    topBand.position.set(cx, 9.92, 0);
    g.add(topBand);
    const botBand = new THREE.Mesh(new THREE.BoxGeometry(span + 0.8, 0.26, 2.74), starRedMat);
    botBand.position.set(cx, 7.56, 0);
    g.add(botBand);

    const bTex = makeSignTexture(
      1024, 192, '#141418', '#ffd000', '#e11d48',
      'PIRELLI • P ZERO', 'SÃO PAULO GRAND PRIX • INTERLAGOS', '#ffd000'
    );
    for (const [pz, ry] of [[-1.30, Math.PI], [1.30, 0]]) {
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(Math.min(span - 3.6, 22.5), 1.94),
        new THREE.MeshBasicMaterial({ map: bTex })
      );
      sign.position.set(cx, 8.70, pz);
      sign.rotation.y = ry;
      g.add(sign);
    }
  }

  world.add(g);
}

/**
 * Full F1 2026-grade Autódromo José Carlos Pace (Interlagos, São Paulo) scenery builder!
 */
export function* buildInterlagosScenery(world, track, { buildTrackRibbon, tex } = {}) {
  const totalLen = track.totalLength;
  const rng = mulberry32(194026);

  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.42, metalness: 0.14 });
  const darkSteelMat = new THREE.MeshStandardMaterial({ color: 0x1e2430, roughness: 0.36, metalness: 0.72 });
  const emeraldMat = new THREE.MeshStandardMaterial({ color: 0x00843d, roughness: 0.34, metalness: 0.16 });
  const deepEmeraldMat = new THREE.MeshStandardMaterial({ color: 0x054624, roughness: 0.38, metalness: 0.20 });
  const yellowMat = new THREE.MeshStandardMaterial({ color: 0xffd000, roughness: 0.30, metalness: 0.22 });
  const blueMat = new THREE.MeshStandardMaterial({ color: 0x003da5, roughness: 0.36, metalness: 0.18 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.34, metalness: 0.16 });
  const starGlowMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0x991b1b,
    emissiveIntensity: 0.55,
    roughness: 0.25,
    metalness: 0.18,
  });
  const timberMat = new THREE.MeshStandardMaterial({ color: 0x9a6b3e, roughness: 0.84, metalness: 0.02 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x93c5fd,
    roughness: 0.08,
    metalness: 0.65,
    transparent: true,
    opacity: 0.52,
  });

  yield;
  // =========================================================================
  // 1. BILLINGS & GUARAPIRANGA RESERVOIRS ("Interlagos" = Between the Lakes!)
  // =========================================================================
  {
    const lakeMat = new THREE.MeshPhysicalMaterial({
      color: 0x155675,
      roughness: 0.08,
      metalness: 0.58,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.65,
    });
    const shoreMat = new THREE.MeshStandardMaterial({ color: 0x8b7e66, roughness: 0.96, metalness: 0.0 });

    const eastShore = new THREE.Mesh(new THREE.RingGeometry(768, 815, 48), shoreMat);
    eastShore.rotation.x = -Math.PI * 0.5;
    eastShore.scale.set(0.9, 1.35, 1);
    eastShore.position.set(1120, 4.05, 80);
    world.add(eastShore);

    const lakeEast = new THREE.Mesh(new THREE.CircleGeometry(780, 48), lakeMat);
    lakeEast.rotation.x = -Math.PI * 0.5;
    lakeEast.scale.set(0.9, 1.35, 1);
    lakeEast.position.set(1120, 4.2, 80);
    world.add(lakeEast);

    const southShore = new THREE.Mesh(new THREE.RingGeometry(708, 752, 44), shoreMat);
    southShore.rotation.x = -Math.PI * 0.5;
    southShore.scale.set(1.4, 0.85, 1);
    southShore.position.set(-420, 8.35, 1180);
    world.add(southShore);

    const lakeSouth = new THREE.Mesh(new THREE.CircleGeometry(720, 44), lakeMat);
    lakeSouth.rotation.x = -Math.PI * 0.5;
    lakeSouth.scale.set(1.4, 0.85, 1);
    lakeSouth.position.set(-420, 8.5, 1180);
    world.add(lakeSouth);
  }

  yield;
  // =========================================================================
  // 2. ICONIC INTERLAGOS SUSPENDED PODIUM CANTILEVER (s = 4292, left side -1!)
  // =========================================================================
  {
    const sp = track.sampleAtS(4292);
    const pod = new THREE.Group();
    // Anchor at pit building face (-(hw + 14.5) on left = -1); cantilever INWARD toward track (local -X = RIGHT!)
    const baseOff = -(sp.hw + 14.5);
    pod.position.set(sp.x + sp.rx * baseOff, sp.y + sp.ry * baseOff, sp.z + sp.rz * baseOff);
    pod.rotation.y = Math.atan2(sp.fx, sp.fz);

    // Main horizontal cantilevered platform overhanging pit lane (clearance y = 7.48 m!)
    const plat = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.72, 16.5), whiteMat);
    plat.position.set(-4.8, 7.85, 0);
    plat.castShadow = true;
    pod.add(plat);

    // Emerald & gold semicircular nose tip projecting out above the pit wall toward Setor B / Setor M fans!
    const tip = new THREE.Mesh(
      new THREE.CylinderGeometry(4.5, 4.1, 0.76, 20, 1, false, Math.PI, Math.PI),
      emeraldMat
    );
    tip.position.set(-9.7, 7.85, 0);
    tip.castShadow = true;
    pod.add(tip);

    // Twin inclined white steel support struts anchored deep into the pit complex
    for (const sz of [-5.2, 5.2]) {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 11.4, 8), whiteMat);
      strut.position.set(-3.8, 5.1, sz);
      strut.rotation.z = 1.04;
      strut.castShadow = true;
      pod.add(strut);
    }

    // Wrap-around glass safety balustrade + Brazilian illuminated podium fascia
    const railGlass = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.15, 16.0), glassMat);
    railGlass.position.set(-10.1, 8.75, 0);
    pod.add(railGlass);

    const fasciaTex = makeSignTexture(
      1024, 160, '#04381d', '#00843d', '#ffd000',
      'SÃO PAULO GP • PODIUM', 'AUTÓDROMO JOSÉ CARLOS PACE • INTERLAGOS', '#ffffff'
    );
    const fascia = new THREE.Mesh(new THREE.PlaneGeometry(16.0, 1.25), new THREE.MeshBasicMaterial({ map: fasciaTex }));
    fascia.position.set(-10.22, 7.88, 0);
    fascia.rotation.y = -Math.PI * 0.5;
    pod.add(fascia);

    // 3 Stepped Podium Blocks (P2, P1 gold center, P3)
    const stepsSpec = [
      { z: -2.4, h: 0.78, col: 0xcbd5e1 },
      { z:  0.0, h: 1.18, col: 0xfbbf24 },
      { z:  2.4, h: 0.58, col: 0xd97706 },
    ];
    for (const st of stepsSpec) {
      const blk = new THREE.Mesh(
        new THREE.BoxGeometry(1.5, st.h, 2.0),
        new THREE.MeshStandardMaterial({ color: st.col, roughness: 0.24, metalness: 0.56 })
      );
      blk.position.set(-7.8, 8.21 + st.h * 0.5, st.z);
      pod.add(blk);
    }

    // Back backdrop wall with Brazilian Green / Yellow / Blue vertical stripes + illuminated canopy
    const backdrop = new THREE.Mesh(new THREE.BoxGeometry(0.45, 4.1, 15.2), darkSteelMat);
    backdrop.position.set(-2.2, 10.25, 0);
    pod.add(backdrop);
    [emeraldMat, yellowMat, blueMat].forEach((m, i) => {
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.12, 3.8, 4.8), m);
      band.position.set(-2.48, 10.25, (i - 1) * 4.9);
      pod.add(band);
    });
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.42, 17.6), emeraldMat);
    canopy.position.set(-5.4, 12.45, 0);
    canopy.rotation.z = -0.08;
    canopy.castShadow = true;
    pod.add(canopy);
    const canopyTrim = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.46, 17.65), yellowMat);
    canopyTrim.position.set(-11.45, 12.92, 0);
    pod.add(canopyTrim);
    const canopyGlow = new THREE.Mesh(
      new THREE.BoxGeometry(11.6, 0.10, 16.4),
      new THREE.MeshBasicMaterial({ color: 0xfff5d6 })
    );
    canopyGlow.position.set(-5.4, 12.22, 0);
    canopyGlow.rotation.z = -0.08;
    pod.add(canopyGlow);

    world.add(pod);
  }

  yield;
  // =========================================================================
  // 3. TALL VERTICAL F1 LED POSITION TIMING TOWER (s = 26, left side -1!)
  // =========================================================================
  {
    const sp = track.sampleAtS(26);
    const tower = new THREE.Group();
    const off = -(sp.hw + 14.2);
    tower.position.set(sp.x + sp.rx * off, sp.y + sp.ry * off, sp.z + sp.rz * off);
    tower.rotation.y = Math.atan2(sp.fx, sp.fz);

    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.72, 27.5, 10), darkSteelMat);
    mast.position.set(0, 13.75, 0);
    mast.castShadow = true;
    tower.add(mast);

    const pedestal = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.2, 2.4), whiteMat);
    pedestal.position.set(0, 1.1, 0);
    tower.add(pedestal);

    const towerTex = createBrasilTimingTowerTexture();
    const screenMat = new THREE.MeshBasicMaterial({ map: towerTex });
    const core = new THREE.Mesh(
      new THREE.BoxGeometry(2.35, 17.2, 2.35),
      [screenMat, screenMat, darkSteelMat, darkSteelMat, screenMat, screenMat]
    );
    core.position.set(0, 17.5, 0);
    core.castShadow = true;
    tower.add(core);

    const cap = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.55, 2.7), emeraldMat);
    cap.position.set(0, 26.35, 0);
    tower.add(cap);
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.22, 3.8, 8), yellowMat);
    spire.position.set(0, 28.4, 0);
    tower.add(spire);

    world.add(tower);
  }

  yield;
  // =========================================================================
  // 4. SIGNATURE PAINTED BRAZILIAN GREEN/YELLOW ASPHALT RUNOFF APRONS
  // =========================================================================
  if (typeof buildTrackRibbon === 'function') {
    const runoffTex = createBrasilRunoffTexture();
    const runoffMat = new THREE.MeshStandardMaterial({
      map: runoffTex,
      roughness: 0.78,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    const aprons = [
      { start: 275,  end: 445,  side:  1, w: 6.2 }, // T1-T2 Senna S outer apron
      { start: 1350, end: 1535, side:  1, w: 6.4 }, // T4-T5 Descida do Lago outer apron
      { start: 2685, end: 2805, side: -1, w: 5.2 }, // T10 Bico de Pato outer apron
      { start: 3195, end: 3410, side:  1, w: 6.6 }, // T12 Junção outer apron
    ];
    for (const ap of aprons) {
      const geo = buildTrackRibbon(
        track, ap.start, ap.end, 34,
        (sp) =>
          ap.side > 0
            ? [sp.hw + 1.45, sp.hw + 1.45 + ap.w]
            : [-(sp.hw + 1.45 + ap.w), -(sp.hw + 1.45)],
        () => [0.024, 0.024],
        0.10,
        false
      );
      const m = new THREE.Mesh(geo, runoffMat);
      m.receiveShadow = true;
      world.add(m);
    }
  }

  yield;
  // =========================================================================
  // 5. GIANT ILLUMINATED INTERLAGOS OBSERVATION FERRIS WHEEL (165, 240)
  //    Verified 139.6 m clear from every track sample — visible across the bowl!
  // =========================================================================
  {
    const fx = 165;
    const fz = 240;
    const baseY = track.sampleTerrainElevation(fx, fz);
    const wheel = new THREE.Group();
    wheel.position.set(fx, baseY - 0.6, fz);
    wheel.rotation.y = 0.58; // Angled dramatically toward Senna S, Reta Oposta & Main Straight!

    const R = 23.0;
    const hubY = 27.5;
    const rimGap = 2.8;

    // Concrete plaza pad + entry pavilion
    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(18, 20, 1.4, 24),
      new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.90 })
    );
    pad.position.set(0, 0.4, 0);
    wheel.add(pad);

    // Sturdy inclined A-frame white steel support legs on both sides
    for (const sz of [-rimGap - 1.6, rimGap + 1.6]) {
      for (const sx of [-1, 1]) {
        const legLen = Math.hypot(12.2, hubY);
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.68, legLen, 8), whiteMat);
        leg.position.set(sx * 6.1, hubY * 0.5, sz);
        leg.rotation.z = sx * Math.atan2(12.2, hubY);
        leg.castShadow = true;
        wheel.add(leg);
      }
    }

    // Horizontal axle + illuminated emerald/gold central hub
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, (rimGap + 2.4) * 2, 14), darkSteelMat);
    axle.rotation.x = Math.PI * 0.5;
    axle.position.set(0, hubY, 0);
    wheel.add(axle);
    for (const sz of [-rimGap - 0.5, rimGap + 0.5]) {
      const hubDisc = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.6, 0.45, 24), emeraldMat);
      hubDisc.rotation.x = Math.PI * 0.5;
      hubDisc.position.set(0, hubY, sz);
      wheel.add(hubDisc);
      const star = new THREE.Mesh(createStarGeometry(2.4, 0.95, 0.25), starGlowMat);
      star.position.set(0, hubY, sz + Math.sign(sz) * 0.30);
      wheel.add(star);
    }

    // Twin outer white steel wheel rims + inner accent LED rings
    for (const sz of [-rimGap, rimGap]) {
      const outerRim = new THREE.Mesh(new THREE.TorusGeometry(R, 0.42, 8, 40), whiteMat);
      outerRim.position.set(0, hubY, sz);
      outerRim.castShadow = true;
      wheel.add(outerRim);
      const innerRim = new THREE.Mesh(new THREE.TorusGeometry(R * 0.72, 0.24, 6, 36), yellowMat);
      innerRim.position.set(0, hubY, sz);
      wheel.add(innerRim);
      const ledRim = new THREE.Mesh(
        new THREE.TorusGeometry(R * 0.96, 0.14, 6, 40),
        new THREE.MeshBasicMaterial({ color: 0x34d399 })
      );
      ledRim.position.set(0, hubY, sz);
      wheel.add(ledRim);
    }

    // 18 radial spoke pairs + cross bars + colorful passenger gondolas
    const gondolaColors = [0x00843d, 0xffd000, 0x003da5, 0xf8fafc, 0xef4444];
    const gondolaGeo = new THREE.BoxGeometry(2.15, 2.35, 3.4);
    const spokeGeo = new THREE.CylinderGeometry(0.11, 0.11, R * 2, 6);
    const barGeo = new THREE.CylinderGeometry(0.13, 0.13, rimGap * 2 + 0.4, 6);
    const nCabins = 18;
    for (let i = 0; i < nCabins; i++) {
      const ang = (i / nCabins) * Math.PI * 2;
      const gx = Math.cos(ang) * R;
      const gy = hubY + Math.sin(ang) * R;

      if (i < nCabins / 2) {
        for (const sz of [-rimGap, rimGap]) {
          const spoke = new THREE.Mesh(spokeGeo, whiteMat);
          spoke.position.set(0, hubY, sz);
          spoke.rotation.z = ang;
          wheel.add(spoke);
        }
      }
      const cross = new THREE.Mesh(barGeo, whiteMat);
      cross.rotation.x = Math.PI * 0.5;
      cross.position.set(gx, gy, 0);
      wheel.add(cross);

      const cabin = new THREE.Mesh(
        gondolaGeo,
        new THREE.MeshStandardMaterial({ color: gondolaColors[i % gondolaColors.length], roughness: 0.36, metalness: 0.18 })
      );
      cabin.position.set(gx, gy - 1.35, 0);
      cabin.castShadow = true;
      wheel.add(cabin);
    }

    world.add(wheel);
  }

  yield;
  // =========================================================================
  // 6. TWO HEINEKEN VILLAGE INFIELD FAN-ZONE & AMPHITHEATRE COMPLEXES
  //    - Infield Bowl C (220, 60): 130.4 m clear
  //    - Heineken Village North (-10, -310): 94.1 m clear (Bico de Pato / Junção!)
  // =========================================================================
  const buildHeinekenVillage = (vx, vz, rotY, title) => {
    const baseY = track.sampleTerrainElevation(vx, vz);
    const vg = new THREE.Group();
    vg.position.set(vx, baseY - 0.5, vz);
    vg.rotation.y = rotY;

    // Elevated warm-timber & emerald terraced viewing deck
    const lawn = new THREE.Mesh(
      new THREE.CylinderGeometry(36, 40, 2.2, 24),
      new THREE.MeshStandardMaterial({ color: 0x2f6834, roughness: 0.95 })
    );
    lawn.position.set(0, 0.2, 0);
    vg.add(lawn);

    const deck = new THREE.Mesh(new THREE.BoxGeometry(44, 1.35, 28), timberMat);
    deck.position.set(0, 1.75, 0);
    deck.receiveShadow = true;
    vg.add(deck);

    // Emerald deck perimeter rail
    const railFront = new THREE.Mesh(new THREE.BoxGeometry(44.2, 0.95, 0.35), emeraldMat);
    railFront.position.set(0, 2.85, 13.9);
    vg.add(railFront);
    const railBack = new THREE.Mesh(new THREE.BoxGeometry(44.2, 0.95, 0.35), emeraldMat);
    railBack.position.set(0, 2.85, -13.9);
    vg.add(railBack);

    // Curved Concert Stage Pavilion with glowing red star + signage
    const stageBase = new THREE.Mesh(new THREE.BoxGeometry(20, 1.6, 11), darkSteelMat);
    stageBase.position.set(0, 3.1, -6.5);
    vg.add(stageBase);
    for (const sx of [-9.2, 9.2]) {
      for (const sz of [-11.2, -1.8]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.65, 8.2, 0.65), darkSteelMat);
        post.position.set(sx, 7.6, sz);
        vg.add(post);
      }
    }
    const stageRoof = new THREE.Mesh(new THREE.BoxGeometry(22.4, 0.85, 13.0), deepEmeraldMat);
    stageRoof.position.set(0, 11.8, -6.5);
    stageRoof.rotation.x = 0.08;
    stageRoof.castShadow = true;
    vg.add(stageRoof);

    const vStar = new THREE.Mesh(createStarGeometry(1.9, 0.75, 0.32), starGlowMat);
    vStar.position.set(0, 14.0, -0.4);
    vg.add(vStar);

    const stageTex = makeSignTexture(
      1024, 192, '#043a1f', '#00a651', '#ef4444',
      title, 'FAN ZONE • SÃO PAULO GRAND PRIX', '#ffffff'
    );
    const stageSign = new THREE.Mesh(new THREE.PlaneGeometry(19.5, 2.4), new THREE.MeshBasicMaterial({ map: stageTex }));
    stageSign.position.set(0, 11.75, 0.12);
    vg.add(stageSign);

    // Row of 5 crisp white hospitality pagoda tents flanking the timber plaza
    const tentBodyGeo = new THREE.BoxGeometry(6.2, 3.2, 6.2);
    const tentRoofGeo = new THREE.ConeGeometry(4.75, 2.6, 4);
    tentRoofGeo.rotateY(Math.PI * 0.25);
    const tentSlots = [
      [-16.5,  5.5],
      [ -9.0,  7.2],
      [  9.0,  7.2],
      [ 16.5,  5.5],
      [-16.5, -4.5],
      [ 16.5, -4.5],
    ];
    for (const [tx, tz] of tentSlots) {
      const tb = new THREE.Mesh(tentBodyGeo, whiteMat);
      tb.position.set(tx, 3.9, tz);
      tb.castShadow = true;
      vg.add(tb);
      const tr = new THREE.Mesh(tentRoofGeo, Math.abs(tx) > 12 ? emeraldMat : whiteMat);
      tr.position.set(tx, 6.75, tz);
      tr.castShadow = true;
      vg.add(tr);
    }

    world.add(vg);
  };

  buildHeinekenVillage(220, 60, -0.62, 'HEINEKEN VILLAGE');
  buildHeinekenVillage(-10, -310, 0.34, 'HEINEKEN VILLAGE • NORTH');

  yield;
  // =========================================================================
  // 7. UPGRADED KARTÓDROMO AYRTON SENNA COMPLEX (85, 310 — 192.8 m clear!)
  // =========================================================================
  {
    const roadMat = new THREE.MeshStandardMaterial({ color: 0x3b424b, roughness: 0.90 });
    const kartBaseY = Math.max(
      track.sampleTerrainElevation(85, 310),
      track.sampleTerrainElevation(140, 310),
      track.sampleTerrainElevation(30, 310),
      track.sampleTerrainElevation(85, 350),
      track.sampleTerrainElevation(85, 270)
    ) + 0.55;

    const kartLawn = new THREE.Mesh(
      new THREE.CylinderGeometry(58, 63, 2.2, 32),
      new THREE.MeshStandardMaterial({ color: 0x3e6b36, roughness: 0.96 })
    );
    kartLawn.scale.set(1.32, 1, 0.82);
    kartLawn.position.set(85, kartBaseY - 1.15, 310);
    world.add(kartLawn);

    const kartOuter = new THREE.Mesh(new THREE.RingGeometry(31, 41, 36), roadMat);
    kartOuter.rotation.x = -Math.PI * 0.5;
    kartOuter.scale.set(1.38, 0.84, 1);
    kartOuter.position.set(85, kartBaseY + 0.02, 310);
    world.add(kartOuter);

    const kartInner = new THREE.Mesh(new THREE.RingGeometry(13, 21, 24), roadMat);
    kartInner.rotation.x = -Math.PI * 0.5;
    kartInner.position.set(104, kartBaseY + 0.04, 306);
    world.add(kartInner);

    const kartKerb = new THREE.Mesh(
      new THREE.RingGeometry(29.2, 31.0, 36),
      new THREE.MeshBasicMaterial({ color: 0xe63946 })
    );
    kartKerb.rotation.x = -Math.PI * 0.5;
    kartKerb.scale.set(1.38, 0.84, 1);
    kartKerb.position.set(85, kartBaseY + 0.03, 310);
    world.add(kartKerb);

    // Covered kart pit-lane paddock shed + green/yellow roof stripe + mini start gantry
    const shed = new THREE.Mesh(new THREE.BoxGeometry(28, 3.8, 7.5), whiteMat);
    shed.position.set(84, kartBaseY + 1.9, 349);
    shed.castShadow = true;
    world.add(shed);
    const shedRoof = new THREE.Mesh(new THREE.BoxGeometry(29.6, 0.55, 9.2), emeraldMat);
    shedRoof.position.set(84, kartBaseY + 4.0, 349);
    world.add(shedRoof);

    const kSignTex = makeSignTexture(
      512, 128, '#04381d', '#00843d', '#ffd000',
      'KARTÓDROMO AYRTON SENNA', 'INTERLAGOS • SÃO PAULO', '#ffd000'
    );
    const kSign = new THREE.Mesh(new THREE.PlaneGeometry(18, 2.2), new THREE.MeshBasicMaterial({ map: kSignTex, side: THREE.DoubleSide }));
    kSign.position.set(84, kartBaseY + 5.2, 344.2);
    world.add(kSign);

    // Mini kart start/finish gantry arch
    for (const gz of [334, 345]) {
      const gp = new THREE.Mesh(new THREE.BoxGeometry(0.5, 4.6, 0.5), whiteMat);
      gp.position.set(85, kartBaseY + 2.3, gz);
      world.add(gp);
    }
    const gBar = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.9, 11.6), yellowMat);
    gBar.position.set(85, kartBaseY + 4.5, 339.5);
    world.add(gBar);

    // 4 perimeter stadium floodlight masts around the kartodrome
    const lampGlow = new THREE.MeshBasicMaterial({ color: 0xfff8e1 });
    for (const [lx, lz] of [[34, 274], [136, 274], [34, 346], [136, 346]]) {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 15.5, 6), darkSteelMat);
      mast.position.set(lx, kartBaseY + 7.75, lz);
      world.add(mast);
      const head = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.1, 0.6), lampGlow);
      head.position.set(lx, kartBaseY + 15.4, lz);
      head.lookAt(85, kartBaseY + 2, 310);
      world.add(head);
    }
  }

  yield;
  // =========================================================================
  // 8. INTERLOCKING TECPRO SAFETY BARRIERS + DIGITAL FIA LED FLAG PANELS
  // =========================================================================
  {
    const tecGeo = new THREE.BoxGeometry(1.15, 1.06, 1.48);
    const greenBlocks = [];
    const yellowBlocks = [];
    const whiteBlocks = [];
    const dummy = new THREE.Object3D();

    const tecZones = [
      { start: 268,  end: 452,  side:  1, extra: 20.6 }, // Senna S outside
      { start: 1345, end: 1545, side:  1, extra: 20.6 }, // Descida do Lago outside
      { start: 1975, end: 2175, side: -1, extra: 11.6 }, // Ferradura outside
      { start: 2682, end: 2805, side: -1, extra: 11.6 }, // Bico de Pato outside
      { start: 3190, end: 3380, side:  1, extra: 20.6 }, // Junção outside
    ];
    for (const tz of tecZones) {
      let idx = 0;
      for (let s = tz.start; s <= tz.end; s += 1.56) {
        const sp = track.sampleSmoothAtS(s);
        const off = tz.side * (sp.hw + tz.extra);
        dummy.position.set(sp.x + sp.rx * off, sp.y + sp.ry * off + 0.53, sp.z + sp.rz * off);
        dummy.rotation.set(0, Math.atan2(sp.fx, sp.fz), 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        const mod = idx % 3;
        if (mod === 0) greenBlocks.push(dummy.matrix.clone());
        else if (mod === 1) whiteBlocks.push(dummy.matrix.clone());
        else yellowBlocks.push(dummy.matrix.clone());
        idx++;
      }
    }
    const pushInst = (list, mat) => {
      if (!list.length) return;
      const inst = new THREE.InstancedMesh(tecGeo, mat, list.length);
      list.forEach((m, i) => inst.setMatrixAt(i, m));
      inst.castShadow = inst.receiveShadow = true;
      world.add(inst);
    };
    pushInst(greenBlocks, emeraldMat);
    pushInst(whiteBlocks, whiteMat);
    pushInst(yellowBlocks, yellowMat);

    // Illuminated Digital FIA Marshall LED Flag Panels every 300 m (facing oncoming drivers!)
    const fiaPostGeo = new THREE.CylinderGeometry(0.08, 0.10, 3.6, 6);
    const fiaBoxGeo = new THREE.BoxGeometry(1.18, 0.92, 0.22);
    const fiaGlowGeo = new THREE.PlaneGeometry(0.98, 0.74);
    const fiaGlowMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
    const pitCfg = resolvePitConfig(track);

    for (let s = 140; s < totalLen - 60; s += 300) {
      const sp = track.sampleAtS(s);
      const nearPit = isInPitWrapSpan(s, pitCfg.ribbonStartS - 20, pitCfg.exitHandoffS + 20);
      const side = nearPit ? 1 : (Math.floor(s / 300) % 2 === 0 ? 1 : -1);
      const off = side === -1 ? -(sp.hw + 13.4) : sp.hw + (track.hasGravelAt(s, 1, 8.0) ? 22.6 : 14.3);
      const grp = new THREE.Group();
      grp.position.set(sp.x + sp.rx * off, sp.y + sp.ry * off, sp.z + sp.rz * off);
      grp.rotation.y = Math.atan2(sp.fx, sp.fz);

      const post = new THREE.Mesh(fiaPostGeo, darkSteelMat);
      post.position.y = 1.8;
      grp.add(post);
      const box = new THREE.Mesh(fiaBoxGeo, darkSteelMat);
      box.position.y = 3.65;
      grp.add(box);
      const ledFront = new THREE.Mesh(fiaGlowGeo, fiaGlowMat);
      ledFront.position.set(0, 3.65, -0.12);
      ledFront.rotation.y = Math.PI;
      grp.add(ledFront);
      world.add(grp);
    }
  }

  yield;
  // =========================================================================
  // 9. SIX GIANT BROADCAST LED JUMBOTRON SCREENS (verified clear of track!)
  // =========================================================================
  {
    const screens = [
      { s: 120,  side: -1, dist: 24.5, title: 'SÃO PAULO GP LIVE',    sub: 'SETOR M • MAIN STRAIGHT' },
      { s: 335,  side: -1, dist: 23.0, title: 'S DO SENNA • T1–T2',   sub: 'ELEVATION DROP −15 M' },
      { s: 995,  side: -1, dist: 23.5, title: 'RETA OPOSTA • 335 KM/H', sub: 'SETOR G • SLIPSTREAM' },
      { s: 1455, side: -1, dist: 23.5, title: 'DESCIDA DO LAGO • T4', sub: 'SETOR H • HEAVY BRAKING' },
      { s: 3310, side: -1, dist: 24.0, title: 'CURVA DA JUNÇÃO • T12', sub: 'SETOR R • FINAL CLIMB' },
      { s: 3960, side: -1, dist: 25.0, title: 'SUBIDA DOS BOXES',     sub: 'SETOR A • ARQUIBANCADAS' },
    ];
    for (const sc of screens) {
      const sp = track.sampleAtS(sc.s);
      const off = sc.side * (sp.hw + sc.dist);
      const wx = sp.x + sp.rx * off;
      const wz = sp.z + sp.rz * off;
      if (!isClearOfTrack(track, wx, wz, 17.5)) continue;
      const wy = Math.max(sp.y, track.sampleTerrainElevation(wx, wz));

      const sg = new THREE.Group();
      sg.position.set(wx, wy, wz);
      // Face across the track toward the opposing grandstand fans
      sg.lookAt(sp.x - sp.rx * sc.side * 12, wy + 5.5, sp.z - sp.rz * sc.side * 12);

      for (const px of [-4.2, 4.2]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 9.2, 8), darkSteelMat);
        leg.position.set(px, 4.6, -0.35);
        leg.castShadow = true;
        sg.add(leg);
      }
      const frame = new THREE.Mesh(new THREE.BoxGeometry(11.8, 6.4, 0.65), darkSteelMat);
      frame.position.set(0, 8.8, 0);
      frame.castShadow = true;
      sg.add(frame);

      const sTex = makeSignTexture(
        1024, 512, '#081b2a', '#00843d', '#ffd000',
        sc.title, sc.sub, '#ffffff', '#fde047'
      );
      const ledMat = new THREE.MeshBasicMaterial({ map: sTex });
      const ledFront = new THREE.Mesh(new THREE.PlaneGeometry(11.1, 5.7), ledMat);
      ledFront.position.set(0, 8.8, 0.35);
      sg.add(ledFront);
      const ledBack = new THREE.Mesh(new THREE.PlaneGeometry(11.1, 5.7), ledMat);
      ledBack.position.set(0, 8.8, -0.35);
      ledBack.rotation.y = Math.PI;
      sg.add(ledBack);

      world.add(sg);
    }
  }

  yield;
  // =========================================================================
  // 10. BRAZILIAN HERITAGE FLAG AVENUES (Green / Yellow / Blue / White!)
  // =========================================================================
  {
    const poleGeo = new THREE.CylinderGeometry(0.06, 0.08, 7.4, 6);
    const flagGeo = new THREE.BoxGeometry(0.08, 1.35, 2.35);
    const poleMats = [];
    const flagMats = [];
    const flagCols = [];
    const palette = [0x00843d, 0xffd000, 0x003da5, 0xf8fafc];
    const dummy = new THREE.Object3D();

    const avenues = [
      { start: 18,   end: 235,  side: 1, step: 22, extra: 14.6 },
      { start: 825,  end: 1265, side: 1, step: 26, extra: 15.2 },
      { start: 3680, end: 4135, side: 1, step: 24, extra: 15.0 },
    ];
    let fIdx = 0;
    for (const av of avenues) {
      for (let s = av.start; s <= av.end; s += av.step) {
        const sp = track.sampleAtS(s);
        const off = av.side * (sp.hw + av.extra);
        const fx = sp.x + sp.rx * off;
        const fz = sp.z + sp.rz * off;
        const fy = sp.y + sp.ry * off;
        const ry = Math.atan2(sp.fx, sp.fz);

        dummy.position.set(fx, fy + 3.7, fz);
        dummy.rotation.set(0, ry, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        poleMats.push(dummy.matrix.clone());

        dummy.position.set(fx + sp.fx * 1.12, fy + 6.55, fz + sp.fz * 1.12);
        dummy.rotation.set(0, ry + 0.14 * Math.sin(fIdx), 0);
        dummy.updateMatrix();
        flagMats.push(dummy.matrix.clone());
        flagCols.push(palette[fIdx % palette.length]);
        fIdx++;
      }
    }
    if (poleMats.length) {
      const pInst = new THREE.InstancedMesh(poleGeo, whiteMat, poleMats.length);
      const fInst = new THREE.InstancedMesh(flagGeo, new THREE.MeshStandardMaterial({ roughness: 0.65 }), flagMats.length);
      const cTmp = new THREE.Color();
      poleMats.forEach((m, i) => pInst.setMatrixAt(i, m));
      flagMats.forEach((m, i) => {
        fInst.setMatrixAt(i, m);
        cTmp.setHex(flagCols[i]);
        fInst.setColorAt(i, cTmp);
      });
      fInst.instanceColor.needsUpdate = true;
      world.add(pInst, fInst);
    }
  }

  yield;
  // =========================================================================
  // 11. SCULPTED ICONIC PINHEIRO-DO-PARANÁ (ARAUCARIA) AT TURN 9 PINHEIRINHO
  //     + CLOSE-UP ATLANTIC FOREST & GOLDEN IPÊ-AMARELO HILLSIDE GROVES
  // =========================================================================
  {
    // Iconic Araucaria angustifolia umbrella pine at (-115, -85) — verified 37.0 m clear near Turn 9 Pinheirinho!
    const px = -115;
    const pz = -85;
    const py = track.sampleTerrainElevation(px, pz);
    const pine = new THREE.Group();
    pine.position.set(px, py - 0.5, pz);

    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5d432c, roughness: 0.94 });
    const needleMat = new THREE.MeshStandardMaterial({ color: 0x1d4d2c, roughness: 0.88 });
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.92, 18.5, 10), trunkMat);
    trunk.position.y = 9.25;
    trunk.castShadow = true;
    pine.add(trunk);

    // Characteristic upturned candelabrum boughs + flat broad umbrella crown tufts!
    const crownCap = new THREE.Mesh(new THREE.CylinderGeometry(8.2, 3.8, 2.2, 14), needleMat);
    crownCap.position.y = 18.8;
    crownCap.castShadow = true;
    pine.add(crownCap);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const bx = Math.cos(a) * 6.4;
      const bz = Math.sin(a) * 6.4;
      const bough = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.28, 7.6, 6), trunkMat);
      bough.position.set(bx * 0.52, 15.8, bz * 0.52);
      bough.rotation.z = -Math.cos(a) * 0.92;
      bough.rotation.x = Math.sin(a) * 0.92;
      pine.add(bough);

      const tuft = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 1.9, 1.35, 10), needleMat);
      tuft.position.set(bx, 17.6 + (i % 2) * 0.6, bz);
      tuft.castShadow = true;
      pine.add(tuft);
    }
    world.add(pine);

    // Dense close-up Atlantic Forest + blooming golden Ipê-Amarelo framing Curva do Sol, Lago, Ferradura & Laranjinha!
    const pitCfg = resolvePitConfig(track);
    const gsList = track.grandstands || [];
    const insideGrandstand = (s, side) => {
      for (const gs of gsList) {
        if (gs.side !== side) continue;
        if (isInPitWrapSpan(s, wrapS(gs.start - 18, totalLen), wrapS(gs.end + 18, totalLen))) return true;
      }
      return false;
    };

    const treeItems = [];
    for (let s = 460; s < totalLen - 520; s += 19) {
      const sp = track.sampleAtS(s);
      for (const side of [-1, 1]) {
        if (side === -1 && isInPitWrapSpan(s, pitCfg.ribbonStartS - 35, pitCfg.exitHandoffS + 35)) continue;
        if (insideGrandstand(s, side)) continue;
        const hasGrav = track.hasGravelAt(s, side, 10.0);
        const minOff = hasGrav ? 26.5 : 19.5;
        for (let row = 0; row < 2; row++) {
          const dist = minOff + row * 9.5 + rng() * 5.2;
          const tx = sp.x + sp.rx * side * dist + (rng() - 0.5) * 4.5;
          const tz = sp.z + sp.rz * side * dist + (rng() - 0.5) * 4.5;
          if (!isClearOfTrack(track, tx, tz, hasGrav ? 24.5 : 17.5)) continue;
          if (isInsideInterlagosLake(tx, tz, 40)) continue;
          // Keep open clearings around infield landmarks
          if (Math.hypot(tx - 85, tz - 310) < 88) continue;
          if (Math.hypot(tx - 165, tz - 240) < 42) continue;
          if (Math.hypot(tx - 220, tz - 60) < 52) continue;
          if (Math.hypot(tx + 10, tz + 310) < 50) continue;
          treeItems.push({
            x: tx,
            z: tz,
            y: track.sampleTerrainElevation(tx, tz),
            scale: 0.85 + rng() * 0.65,
            isIpe: rng() < 0.14, // Iconic São Paulo golden Ipê-Amarelo blossoms!
            rot: rng() * Math.PI * 2,
          });
        }
      }
    }

    if (treeItems.length) {
      const tGeo = new THREE.CylinderGeometry(0.22, 0.40, 4.8, 7);
      const cGeo = createBotanicalCanopyGeo();
      const tMat = new THREE.MeshStandardMaterial({ color: 0x4b3826, roughness: 0.96 });
      const cMat = new THREE.MeshStandardMaterial({
        map: tex?.foliageMap || null,
        alphaTest: 0.36,
        side: THREE.DoubleSide,
        roughness: 0.86,
        metalness: 0.0,
      });
      const tInst = new THREE.InstancedMesh(tGeo, tMat, treeItems.length);
      const cInst = new THREE.InstancedMesh(cGeo, cMat, treeItems.length * 2);
      const dummy = new THREE.Object3D();
      const cTmp = new THREE.Color();
      const greenShades = [0x9ec094, 0x8bb084, 0xb2cc9e, 0x7ea076, 0xc2d8b4];
      const ipeShades = [0xffd54a, 0xfacc15, 0xf5c400];

      treeItems.forEach((tr, i) => {
        dummy.position.set(tr.x, tr.y + 2.1 * tr.scale - 0.5, tr.z);
        dummy.rotation.set(0, tr.rot, 0);
        dummy.scale.set(tr.scale, tr.scale, tr.scale);
        dummy.updateMatrix();
        tInst.setMatrixAt(i, dummy.matrix);

        const layers = [
          [0, 5.4, 0, 1.18, 1.08],
          [Math.cos(tr.rot) * 1.2, 4.05, Math.sin(tr.rot) * 1.2, 0.94, 0.86],
        ];
        for (let k = 0; k < 2; k++) {
          const [ox, oy, oz, sx, sy] = layers[k];
          dummy.position.set(tr.x + ox * tr.scale, tr.y + oy * tr.scale - 0.5, tr.z + oz * tr.scale);
          dummy.rotation.set(0, tr.rot + k * 1.55, 0);
          dummy.scale.set(tr.scale * sx, tr.scale * sy, tr.scale * sx);
          dummy.updateMatrix();
          const ci = i * 2 + k;
          cInst.setMatrixAt(ci, dummy.matrix);
          cTmp.setHex(
            tr.isIpe
              ? ipeShades[(i + k) % ipeShades.length]
              : greenShades[(i + k) % greenShades.length]
          );
          cInst.setColorAt(ci, cTmp);
        }
      });
      cInst.instanceColor.needsUpdate = true;
      world.add(tInst, cInst);
    }
  }

  yield;
  // =========================================================================
  // 12. MID-GROUND CIDADE DUTRA / INTERLAGOS TERRACED URBAN NEIGHBORHOOD
  //     + DENSE TIERED SÃO PAULO HIGH-RISE SKYLINE (strict lake exclusions!)
  // =========================================================================
  {
    const hoodItems = [];
    for (let i = 0; i < 1600 && hoodItems.length < 240; i++) {
      const ang = rng() * Math.PI * 2;
      const dist = 560 + rng() * 470;
      const x = Math.cos(ang) * dist;
      const z = Math.sin(ang) * dist - 40;
      if (isInsideInterlagosLake(x, z, 30)) continue;
      if (!isClearOfTrack(track, x, z, 118)) continue;
      hoodItems.push({
        x,
        z,
        y: track.sampleTerrainElevation(x, z),
        w: 12 + rng() * 18,
        d: 10 + rng() * 16,
        h: 7 + rng() * 14,
        rot: rng() * Math.PI,
      });
    }
    if (hoodItems.length) {
      const hbGeo = new THREE.BoxGeometry(1, 1, 1);
      const hrGeo = new THREE.BoxGeometry(1.06, 0.16, 1.06);
      const hbInst = new THREE.InstancedMesh(hbGeo, new THREE.MeshStandardMaterial({ roughness: 0.80 }), hoodItems.length);
      const hrInst = new THREE.InstancedMesh(hrGeo, new THREE.MeshStandardMaterial({ roughness: 0.82 }), hoodItems.length);
      const dummy = new THREE.Object3D();
      const cTmp = new THREE.Color();
      const wallPalette = [0xe8ddd0, 0xdad2c8, 0xe5d3be, 0xd2d8e0, 0xeadfce];
      const roofPalette = [0xa84c35, 0x91422e, 0xb65b41, 0x6b7280, 0x7c4435];

      hoodItems.forEach((h, i) => {
        dummy.position.set(h.x, h.y + h.h * 0.5 - 2.0, h.z);
        dummy.rotation.set(0, h.rot, 0);
        dummy.scale.set(h.w, h.h, h.d);
        dummy.updateMatrix();
        hbInst.setMatrixAt(i, dummy.matrix);
        cTmp.setHex(wallPalette[i % wallPalette.length]);
        hbInst.setColorAt(i, cTmp);

        dummy.position.set(h.x, h.y + h.h - 1.9, h.z);
        dummy.scale.set(h.w, Math.max(1.2, h.h * 0.16), h.d);
        dummy.updateMatrix();
        hrInst.setMatrixAt(i, dummy.matrix);
        cTmp.setHex(roofPalette[i % roofPalette.length]);
        hrInst.setColorAt(i, cTmp);
      });
      hbInst.instanceColor.needsUpdate = true;
      hrInst.instanceColor.needsUpdate = true;
      world.add(hbInst, hrInst);
    }

    // Dense Tiered São Paulo High-Rise Skyline (strictly excluded from Billings & Guarapiranga water!)
    const bldgGeo = new THREE.BoxGeometry(1, 1, 1);
    const bldgMat = new THREE.MeshStandardMaterial({
      map: tex?.skylineMap || null,
      roughness: 0.65,
      metalness: 0.18,
    });
    const skyRng = mulberry32(2026);
    const count = 340;
    const skyInst = new THREE.InstancedMesh(bldgGeo, bldgMat, count);
    const dummy = new THREE.Object3D();
    const cTmp = new THREE.Color();
    const bldgTones = [0xd4d8de, 0xbec5cf, 0xd8d0c4, 0xb3bdc9, 0xc9ccd2];

    for (let i = 0; i < count; i++) {
      const ang = -Math.PI * 1.12 + skyRng() * Math.PI * 1.65;
      const isPodium = i >= 190;
      const dist = isPodium ? (1020 + skyRng() * 540) : (1220 + skyRng() * 760);
      const x = Math.cos(ang) * dist;
      const z = Math.sin(ang) * dist - 140;
      if (isInsideInterlagosLake(x, z, 0)) {
        dummy.scale.set(0.001, 0.001, 0.001);
        dummy.position.set(0, -900, 0);
        dummy.updateMatrix();
        skyInst.setMatrixAt(i, dummy.matrix);
        cTmp.setHex(0xc4ccd4);
        skyInst.setColorAt(i, cTmp);
        continue;
      }
      const w = isPodium ? (26 + skyRng() * 34) : (16 + skyRng() * 24);
      const d = isPodium ? (24 + skyRng() * 32) : (16 + skyRng() * 22);
      const h = isPodium ? (18 + skyRng() * 28) : (44 + Math.pow(skyRng(), 1.42) * 160);
      const baseY = track.sampleTerrainElevation(x, z);
      dummy.position.set(x, baseY + h * 0.5 - 8, z);
      dummy.rotation.set(0, skyRng() * Math.PI, 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      skyInst.setMatrixAt(i, dummy.matrix);
      cTmp.setHex(bldgTones[Math.floor(skyRng() * bldgTones.length)]);
      skyInst.setColorAt(i, cTmp);
    }
    skyInst.instanceColor.needsUpdate = true;
    world.add(skyInst);
  }
}
