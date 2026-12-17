import * as THREE from 'three';
import { resolvePitConfig, isInPitWrapSpan } from '../track/pitLanePath.js';
import {
  MONACO_CHICANE_S0,
  MONACO_CHICANE_S1,
  sampleMonacoWallPoint,
  isInsideMonacoChicanePlaza,
} from '../track/monacoChicane.js';
import { MonacoCity, buildMonacoPeople, buildMonacoStreetPaint, buildMonacoTrees } from './monacoCity.js';
import { IS_PHONE } from '../phone.js';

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

/** Sunlit French Riviera limestone rock & paved urban terrace terrain texture (replaces rural green farm grass!). */
export function createMonacoTerrainTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#928879';
  g.fillRect(0, 0, 512, 512);

  const rng = mulberry32(192901);
  const tones = ['#a09686', '#857b6d', '#ada290', '#746c60', '#8f8576', '#7e766a'];
  for (let i = 0; i < 420; i++) {
    g.fillStyle = tones[Math.floor(rng() * tones.length)];
    g.globalAlpha = 0.28 + rng() * 0.34;
    g.fillRect(rng() * 512, rng() * 512, 18 + rng() * 72, 14 + rng() * 64);
  }
  g.globalAlpha = 0.24;
  for (let i = 0; i < 180; i++) {
    g.fillStyle = i % 2 === 0 ? '#505b47' : '#616953';
    g.beginPath();
    g.ellipse(rng() * 512, rng() * 512, 8 + rng() * 22, 6 + rng() * 14, rng() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 0.16;
  g.strokeStyle = '#433e37';
  g.lineWidth = 1.5;
  for (let k = 0; k < 512; k += 64) {
    g.beginPath(); g.moveTo(k, 0); g.lineTo(k, 512); g.stroke();
    g.beginPath(); g.moveTo(0, k); g.lineTo(512, k); g.stroke();
  }
  g.globalAlpha = 1.0;

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(95, 95);
  t.anisotropy = 4;
  return t;
}

/** Warm Monte-Carlo travertine/concrete street sidewalk & curb verge texture. */
export function createMonacoSidewalkTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#9e9689';
  g.fillRect(0, 0, 256, 256);

  const rng = mulberry32(192902);
  for (let y = 0; y < 256; y += 32) {
    for (let x = 0; x < 256; x += 32) {
      const shade = 146 + Math.floor(rng() * 24);
      g.fillStyle = `rgb(${shade},${shade - 5},${shade - 13})`;
      g.fillRect(x + 1, y + 1, 30, 30);
    }
  }
  g.strokeStyle = 'rgba(58,54,48,0.38)';
  g.lineWidth = 1.5;
  for (let k = 0; k < 256; k += 32) {
    g.beginPath(); g.moveTo(k, 0); g.lineTo(k, 256); g.stroke();
    g.beginPath(); g.moveTo(0, k); g.lineTo(256, k); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1.5, 1.5);
  t.anisotropy = 4;
  return t;
}

/** Realistic dark galvanized FIA Grade 1 Monaco debris catch-fence mesh (never glowing bright white chicken-wire!). */
export function createMonacoCatchFenceTexture() {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d');
  g.clearRect(0, 0, S, S);

  // Subtle dark ambient tint veil so distant mipmaps keep a continuous silhouette instead of vanishing!
  g.fillStyle = 'rgba(26, 33, 44, 0.16)';
  g.fillRect(0, 0, S, S);

  // Fine dark gunmetal diamond chain-link debris mesh
  g.strokeStyle = 'rgba(42, 52, 66, 0.72)';
  g.lineWidth = 2.6;
  const step = 32;
  for (let k = -S; k <= S * 2; k += step) {
    g.beginPath(); g.moveTo(k, 0); g.lineTo(k + S, S); g.stroke();
    g.beginPath(); g.moveTo(k, S); g.lineTo(k + S, 0); g.stroke();
  }
  // Subtle metallic highlight edge on one side of wire strands
  g.strokeStyle = 'rgba(130, 145, 165, 0.24)';
  g.lineWidth = 1.0;
  for (let k = -S; k <= S * 2; k += step) {
    g.beginPath(); g.moveTo(k + 1.5, 0); g.lineTo(k + S + 1.5, S); g.stroke();
  }

  // Heavy horizontal FIA steel anti-penetration tension cables (stay crisp at 200 m distance!)
  for (const cy of [12, 132, 256, 380, 496]) {
    g.fillStyle = cy === 12 || cy === 496 ? 'rgba(30, 39, 51, 0.94)' : 'rgba(38, 48, 62, 0.86)';
    g.fillRect(0, cy - (cy === 12 ? 6 : 3.5), S, cy === 12 ? 12 : 7);
    g.fillStyle = 'rgba(180, 194, 210, 0.35)';
    g.fillRect(0, cy - (cy === 12 ? 6 : 3.5), S, 2);
  }

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 8;
  return t;
}

/**
 * Builds continuous, high-resolution FIA Grade 1 Monaco debris catch-fences with:
 * - ZERO catchfence running inside Tunnel Louis II (s = 1574..1976)!
 * - 1,280-step curved geometry matching Armco barriers tightly around hairpins (zero inward chord clipping!)
 * - Two-tier vertical mesh (1.02..3.25 m) + angled inward debris overhang wing (3.25..3.92 m)
 * - Dense dark galvanized vertical I-beam stanchions every 4.2 m with angled top brackets & continuous top/mid rails
 */
export function buildMonacoCatchFences(world, track, getLeftOff, getRightOff, tunStart = 1569, tunEnd = 1963) {
  const totalLen = track.totalLength;
  const fenceTex = createMonacoCatchFenceTexture();
  const fenceMat = new THREE.MeshStandardMaterial({
    map: fenceTex,
    transparent: true,
    opacity: 0.78,
    alphaTest: 0.03,
    roughness: 0.56,
    metalness: 0.42,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const buildOpenFenceSpan = (startS, endS, steps, getOff, sideSign) => {
    const span = endS - startS;
    const count = steps + 1;
    // 3 verts per ring: [0: base 1.02m, 1: knee 3.25m, 2: overhang tip 3.92m canted 0.25m inward (stays > hw+1.87m!)]
    const positions = new Float32Array(count * 3 * 3);
    const uvs = new Float32Array(count * 3 * 2);
    const indices = [];
    for (let i = 0; i < count; i++) {
      const frac = i / steps;
      const s = startS + frac * span;
      const sp = track.sampleSmoothAtS(s);
      const mPt = sampleMonacoWallPoint(track, s, sideSign);
      let bx, by, bz, cx, cz;
      if (mPt) {
        bx = mPt.x;
        by = mPt.y;
        bz = mPt.z;
        cx = bx - mPt.rx * sideSign * 0.25;
        cz = bz - mPt.rz * sideSign * 0.25;
      } else {
        const off = getOff(sp, s);
        bx = sp.x + sp.rx * off;
        by = sp.y + sp.ry * off;
        bz = sp.z + sp.rz * off;
        const cantOff = off - sideSign * 0.25;
        cx = sp.x + sp.rx * cantOff;
        cz = sp.z + sp.rz * cantOff;
      }
      const u = (frac * span) * 0.34;
      const vi = i * 9;
      positions[vi]     = bx; positions[vi + 1] = by + 1.02; positions[vi + 2] = bz;
      positions[vi + 3] = bx; positions[vi + 4] = by + 3.25; positions[vi + 5] = bz;
      positions[vi + 6] = cx; positions[vi + 7] = by + 3.92; positions[vi + 8] = cz;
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

  // Two open spans cleanly bracketing Tunnel Louis II (zero wire mesh inside tunnel!)
  const spans = [
    [0, tunStart, Math.round(tunStart / 2.6)],
    [tunEnd, totalLen, Math.round((totalLen - tunEnd) / 2.6)],
  ];
  for (const [s0, s1, st] of spans) {
    world.add(
      buildOpenFenceSpan(s0, s1, st, getLeftOff, -1),
      buildOpenFenceSpan(s0, s1, st, getRightOff, 1)
    );
  }

  // Dense FIA vertical dark-steel I-beam stanchions every 4.2 m + inward-angled top debris bracket arms!
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x2d3748, metalness: 0.68, roughness: 0.36 });
  const postGeo = new THREE.BoxGeometry(0.11, 2.32, 0.09);
  const armGeo = new THREE.BoxGeometry(0.09, 0.72, 0.08);
  const postMats = [];
  const armMats = [];
  const dummy = new THREE.Object3D();

  for (const [s0, s1] of spans) {
    for (let s = s0; s <= s1; s += 4.2) {
      const sp = track.sampleSmoothAtS(s);
      const yaw = Math.atan2(sp.fx, sp.fz);
      for (const side of [-1, 1]) {
        const mPt = sampleMonacoWallPoint(track, s, side);
        let bx, by, bz, rx, rz, postYaw;
        if (mPt) {
          bx = mPt.x; by = mPt.y; bz = mPt.z;
          rx = mPt.rx; rz = mPt.rz;
          postYaw = Math.atan2(mPt.fx, mPt.fz);
        } else {
          const off = side === -1 ? getLeftOff(sp, s) : getRightOff(sp, s);
          bx = sp.x + sp.rx * off;
          by = sp.y + sp.ry * off;
          bz = sp.z + sp.rz * off;
          rx = sp.rx; rz = sp.rz;
          postYaw = yaw;
        }

        dummy.position.set(bx, by + 2.16, bz);
        dummy.rotation.set(0, postYaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        postMats.push(dummy.matrix.clone());

        // Angled upper debris overhang bracket (local +X = LEFT = -r!)
        dummy.position.set(bx - rx * side * 0.125, by + 3.58, bz - rz * side * 0.125);
        dummy.rotation.set(0, postYaw, side === -1 ? 0.36 : -0.36, 'YXZ');
        dummy.updateMatrix();
        armMats.push(dummy.matrix.clone());
      }
    }
  }
  const postInst = new THREE.InstancedMesh(postGeo, steelMat, postMats.length);
  postMats.forEach((m, i) => postInst.setMatrixAt(i, m));
  const armInst = new THREE.InstancedMesh(armGeo, steelMat, armMats.length);
  armMats.forEach((m, i) => armInst.setMatrixAt(i, m));
  world.add(postInst, armInst);
}

/** Tunnel wall on the hill side: cream panels that glow under the amber lamps, dirtier towards the road. */
function createTunnelWallTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#7d5f35');
  gr.addColorStop(0.16, '#d9b271');
  gr.addColorStop(0.45, '#f3d9a2');
  gr.addColorStop(0.72, '#cfa866');
  gr.addColorStop(1, '#6f5836');
  g.fillStyle = gr;
  g.fillRect(0, 0, 1024, 256);
  const rng = mulberry32(1580);
  for (let i = 0; i < 420; i++) {
    g.fillStyle = rng() > 0.5 ? 'rgba(255,240,205,0.05)' : 'rgba(70,46,18,0.06)';
    g.fillRect(rng() * 1024, rng() * 256, 3 + rng() * 16, 10 + rng() * 60);
  }
  for (let x = 0; x < 1024; x += 64) { g.fillStyle = 'rgba(60,40,16,0.35)'; g.fillRect(x, 0, 2, 256); }
  g.fillStyle = '#0d7a4b'; // way-out sign
  g.fillRect(440, 92, 76, 32);
  g.fillStyle = '#f2fff8';
  g.font = '800 17px Helvetica, Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('SORTIE', 478, 109);
  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 8;
  return t;
}

/** Sunlit Monte-Carlo ashlar limestone retaining wall & wrought-iron terrace texture (fills tight switchback gaps!). */
function createStoneRetainingWallTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#bfb4a0';
  g.fillRect(0, 0, 512, 256);

  const rng = mulberry32(192944);
  const rowH = 32;
  for (let row = 0; row < 8; row++) {
    const y = row * rowH;
    const offset = (row % 2) * 32;
    for (let x = -32; x < 512; x += 64) {
      const sh = 172 + Math.floor(rng() * 32);
      g.fillStyle = `rgb(${sh},${sh - 10},${sh - 24})`;
      g.fillRect(x + offset + 1, y + 1, 62, rowH - 2);
    }
    g.fillStyle = 'rgba(72,62,48,0.34)';
    g.fillRect(0, y, 512, 2);
  }
  // Crisp white stone coping cornice cap on top
  g.fillStyle = '#ebe4d6';
  g.fillRect(0, 0, 512, 16);
  g.fillStyle = 'rgba(55,46,35,0.28)';
  g.fillRect(0, 16, 512, 4);

  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 4;
  return t;
}

/** Ornate Beaux-Arts Grand Casino de Monte-Carlo portico facade texture! */
function createCasinoPorticoTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#efe3cb';
  g.fillRect(0, 0, 512, 512);

  // Subtle carved limestone ashlar joints
  g.strokeStyle = 'rgba(120,104,80,0.22)';
  g.lineWidth = 1.5;
  for (let y = 0; y < 512; y += 24) {
    g.beginPath(); g.moveTo(0, y); g.lineTo(512, y); g.stroke();
  }
  // Ornate gold & cream upper frieze band with "CASINO DE MONTE-CARLO" lettering
  g.fillStyle = '#d9c59e';
  g.fillRect(0, 34, 512, 58);
  g.fillStyle = '#c59b2d';
  g.fillRect(0, 34, 512, 6);
  g.fillRect(0, 86, 512, 6);
  g.fillStyle = '#4a3812';
  g.font = '800 28px Georgia, serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('CASINO DE MONTE-CARLO', 256, 63);

  // Upper Belle Époque arched stained-glass atrium windows (5 grand bays)
  for (let i = 0; i < 5; i++) {
    const cx = 64 + i * 96;
    g.fillStyle = '#f8f2e4';
    g.fillRect(cx - 32, 128, 64, 150);
    g.fillStyle = '#253240';
    g.beginPath();
    g.arc(cx, 162, 26, Math.PI, 0);
    g.lineTo(cx + 26, 274);
    g.lineTo(cx - 26, 274);
    g.closePath();
    g.fill();
    // Warm golden glowing ballroom panes
    g.fillStyle = 'rgba(255, 214, 128, 0.85)';
    g.fillRect(cx - 21, 164, 42, 102);
    g.fillStyle = '#5c4b2c';
    g.fillRect(cx - 1.5, 136, 3, 136);
    g.fillRect(cx - 24, 212, 48, 3);
    // Decorative wrought-iron balcony railing
    g.fillStyle = '#1f252e';
    g.fillRect(cx - 30, 250, 60, 3);
    for (let bx = cx - 28; bx <= cx + 28; bx += 6) g.fillRect(bx, 250, 1.5, 24);
  }
  // Stone mezzanine balustrade cornice
  g.fillStyle = '#dfd1b4';
  g.fillRect(0, 296, 512, 18);
  g.fillStyle = '#9c8a6b';
  g.fillRect(0, 314, 512, 5);

  // Ground-floor grand arched entrance doors & warm golden lobby light
  for (let i = 0; i < 3; i++) {
    const cx = 112 + i * 144;
    g.fillStyle = '#232730';
    g.beginPath();
    g.arc(cx, 376, 44, Math.PI, 0);
    g.lineTo(cx + 44, 512);
    g.lineTo(cx - 44, 512);
    g.closePath();
    g.fill();
    g.fillStyle = 'rgba(255, 210, 122, 0.78)';
    g.fillRect(cx - 34, 380, 68, 128);
    g.fillStyle = '#b4892a';
    g.fillRect(cx - 2, 336, 4, 174);
  }

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Textured Mediterranean rocky limestone cliff face for Le Rocher / Prince's Palace headland. */
function createRockyCliffTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#a39a89';
  g.fillRect(0, 0, 512, 512);
  const rng = mulberry32(192977);
  // Tall cracked faces of pale limestone
  const shades = ['#b5ac9b', '#968d7c', '#857c6c', '#c1b9a9', '#766d5e'];
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = shades[Math.floor(rng() * shades.length)];
    g.globalAlpha = 0.3 + rng() * 0.4;
    g.fillRect(rng() * 512, rng() * 512, 2 + rng() * 10, 6 + rng() * 34);
  }
  // Scrub growing in the cracks and along ledges: many small tufts, never one big patch
  g.globalAlpha = 0.8;
  for (let k = 0; k < 46; k++) {
    const cx = rng() * 512, cy = rng() * 512, w = 12 + rng() * 46;
    for (let i = 0; i < 34; i++) {
      const v = rng();
      g.fillStyle = `rgb(${62 + v * 40},${80 + v * 44},${44 + v * 26})`;
      g.beginPath();
      g.arc(cx + (rng() - 0.5) * w * 2, cy + (rng() - 0.5) * 12 + rng() * rng() * 22, 1.2 + rng() * 2.8, 0, 6.283);
      g.fill();
    }
  }
  g.globalAlpha = 1.0;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(16, 2);
  return t;
}

/** Subtle wave-rippled Mediterranean Sea normal/albedo texture so water stays rich azure-turquoise at low grazing angles! */
function createMediterraneanSeaTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#066d93';
  g.fillRect(0, 0, 512, 512);
  const rng = mulberry32(192988);
  for (let i = 0; i < 900; i++) {
    g.fillStyle = rng() > 0.45 ? 'rgba(20, 148, 186, 0.24)' : 'rgba(3, 66, 94, 0.28)';
    g.fillRect(rng() * 512, rng() * 512, 14 + rng() * 46, 2 + rng() * 4);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(90, 90);
  t.anisotropy = 4;
  return t;
}

/** Builds a graceful multi-segment arched feathered date-palm frond geometry (replaces stiff rectangular boxes!). */
function createArchedPalmFrondGeometry() {
  const segs = 6;
  const len = 3.85;
  const positions = [];
  const uvs = [];
  const indices = [];
  // Diamond-tapered V-folded frond cross-section along curved parabolic droop
  const widths = [0.10, 0.42, 0.56, 0.52, 0.36, 0.18, 0.02];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const z = t * len;
    const y = Math.sin(t * Math.PI * 0.72) * 0.72 - t * t * 1.18;
    const hw = widths[i];
    const droopEdge = hw * 0.28;
    // Left edge, central spine ridge, right edge
    positions.push(-hw, y - droopEdge, z);
    positions.push(0,   y + 0.05,      z);
    positions.push(hw,  y - droopEdge, z);
    uvs.push(0, t, 0.5, t, 1, t);
  }
  for (let i = 0; i < segs; i++) {
    const r0 = i * 3;
    const r1 = (i + 1) * 3;
    indices.push(r0, r1, r0 + 1, r0 + 1, r1, r1 + 1);
    indices.push(r0 + 1, r1 + 1, r0 + 2, r0 + 2, r1 + 1, r1 + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Feathered alpha-cutout palm frond leaflet texture. */
function createPalmFrondTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 128, 256);

  // Central rachis stem
  g.strokeStyle = '#4f6d31';
  g.lineWidth = 4;
  g.beginPath(); g.moveTo(64, 0); g.lineTo(64, 252); g.stroke();

  // Individual feathered pinnate leaflets angling outward from spine
  for (let y = 12; y < 246; y += 9) {
    const t = y / 256;
    const span = Math.sin(t * Math.PI) * 58 + 4;
    g.strokeStyle = y % 18 === 0 ? '#2f6b32' : '#3d7d3a';
    g.lineWidth = 5.2;
    g.beginPath(); g.moveTo(64, y); g.lineTo(64 - span, y + 11); g.stroke();
    g.beginPath(); g.moveTo(64, y); g.lineTo(64 + span, y + 11); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Ringed date-palm trunk bark texture. */
function createPalmTrunkTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#795a3d';
  g.fillRect(0, 0, 64, 256);
  for (let y = 0; y < 256; y += 10) {
    g.fillStyle = y % 20 === 0 ? '#5c422c' : '#8a6848';
    g.fillRect(0, y, 64, 4);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Strictly checks whether a circular footprint (x, z, radius) inside vertical span [minY, maxY] stays clear of ALL
 *  445 Monaco track samples, Armco street walls, and the right-side Pit Lane corridor! */
function isClearOfTrackAndPit(track, pitCfg, x, z, radius, minY = -20, maxY = 120, extraMargin = 1.6) {
  const streetPad = track.theme?.streetBarrierPad || 2.15;
  const pitSide = pitCfg.side ?? 1;
  // Never spawn buildings, yachts, palms or stone walls inside Monaco's open Nouvelle Chicane harbor plaza!
  if (maxY >= 5.2 && minY <= 15.8 && isInsideMonacoChicanePlaza(track, x, z, radius + extraMargin + 0.6)) {
    return false;
  }
  for (let i = 0; i < track.count; i++) {
    const p = track.points[i];
    if (maxY < p.y - 0.8 || minY > p.y + 6.9) continue;
    const minDist = p.hw + streetPad + radius + extraMargin;
    const dx = x - p.x;
    const dz = z - p.z;
    if (dx * dx + dz * dz < minDist * minDist) return false;

    const sj = track.sValues[i];
    if (isInPitWrapSpan(sj, pitCfg.ribbonStartS - 18, pitCfg.exitRibbonEndS + 18)) {
      const r = track.rights[i];
      const lat = dx * r.x + dz * r.z;
      const fwd = track.tangents[i];
      const along = Math.abs(dx * fwd.x + dz * fwd.z);
      if (along < radius + 8.0) {
        const pLat = pitSide * lat;
        if (pLat > -radius && pLat < p.hw + 29.8 + radius) return false;
      }
    }
  }
  return true;
}

/** Oriented rectangle clearance test (lets sleek shallow buildings fit tight Monte-Carlo switchbacks without false rejections!). */
function isBoxClearOfTrackAndPit(track, pitCfg, cx, cz, halfW, halfD, rotYaw, minY, maxY, extraMargin = 0.65) {
  const sinR = Math.sin(rotYaw);
  const cosR = Math.cos(rotYaw);
  const pts = [
    [0, 0],
    [-halfW, -halfD], [halfW, -halfD], [-halfW, halfD], [halfW, halfD],
    [0, -halfD], [0, halfD], [-halfW, 0], [halfW, 0],
  ];
  for (const [lx, lz] of pts) {
    const wx = cx + lx * cosR + lz * sinR;
    const wz = cz - lx * sinR + lz * cosR;
    if (!isClearOfTrackAndPit(track, pitCfg, wx, wz, 0.35, minY, maxY, extraMargin)) return false;
  }
  return true;
}

/** True if point lies inside the Port Hercule harbor water basin or open Mediterranean Sea. */
function isInHarborOrSea(x, z, shoreBuffer = 0) {
  if (x > -246 - shoreBuffer && z > 2 - shoreBuffer) return true;
  if (x > 372 - shoreBuffer && z > -505 - shoreBuffer) return true;
  if (z > 508 - shoreBuffer && x > -315 - shoreBuffer) return true;
  if (z > -455 - shoreBuffer && (x + z) > (48 - shoreBuffer * 1.4)) return true;
  return false;
}

/** Builds a detailed multi-deck white Riviera superyacht group anchored at sea level (y = 2.85m). */
function createSuperyachtMesh(mats) {
  const yg = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.BoxGeometry(5.8, 2.55, 25.5), mats.hull);
  hull.position.y = 1.05;
  yg.add(hull);
  const waterline = new THREE.Mesh(new THREE.BoxGeometry(5.92, 0.40, 25.7), mats.navy);
  waterline.position.y = 0.16;
  yg.add(waterline);
  const bow = new THREE.Mesh(new THREE.ConeGeometry(4.10, 8.2, 4), mats.hull);
  bow.rotation.x = Math.PI * 0.5;
  bow.rotation.z = Math.PI * 0.25;
  bow.scale.set(1.0, 0.44, 1.0);
  bow.position.set(0, 1.25, 16.8);
  yg.add(bow);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(5.3, 0.24, 23.2), mats.teak);
  deck.position.y = 2.38;
  yg.add(deck);
  const sternGlow = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 2.4), mats.sternGlow);
  sternGlow.rotation.x = -Math.PI * 0.5;
  sternGlow.position.set(0, 0.08, -13.8);
  yg.add(sternGlow);
  const cabin1 = new THREE.Mesh(new THREE.BoxGeometry(4.65, 2.1, 15.6), mats.hull);
  cabin1.position.set(0, 3.45, -0.8);
  yg.add(cabin1);
  const win1 = new THREE.Mesh(new THREE.BoxGeometry(4.78, 0.88, 13.0), mats.glass);
  win1.position.set(0, 3.55, -0.1);
  yg.add(win1);
  const cabin2 = new THREE.Mesh(new THREE.BoxGeometry(3.75, 1.75, 10.2), mats.hull);
  cabin2.position.set(0, 5.28, -1.6);
  yg.add(cabin2);
  const win2 = new THREE.Mesh(new THREE.BoxGeometry(3.88, 0.68, 8.0), mats.glass);
  win2.position.set(0, 5.38, -0.8);
  yg.add(win2);
  // Hospitality sun-deck canopy umbrella on aft flybridge
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.14, 4.4), mats.hull);
  canopy.position.set(0, 7.15, -4.8);
  yg.add(canopy);
  const arch = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.36, 1.2), mats.hull);
  arch.position.set(0, 6.75, -1.8);
  yg.add(arch);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.17, 4.8, 6), mats.hull);
  mast.position.set(0, 9.1, -1.8);
  yg.add(mast);
  for (const dx of [-0.82, 0.82]) {
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 6), mats.hull);
    dome.position.set(dx, 7.15, -1.8);
    yg.add(dome);
  }
  return yg;
}

/**
 * Full authentic F1 2026 Principality of Monaco 3D surroundings:
 * - Zero track/pit intrusions (every structure strictly validated outside hw + 1.82 m & pit corridor!)
 * - Molded interlocking red/white & Monaco-blue Tecpro barriers at all 9 iconic impact zones + Sainte-Dévote escape trap
 * - Continuous ashlar limestone retaining walls, wrought-iron balustrades & clipped cypress hedges eliminating empty sidewall gaps
 * - Close-up Belle Époque street facades (oriented box clearance fits tight switchbacks!)
 * - Properly oriented Église Sainte-Dévote & arched stone railway viaduct facing oncoming Turn 1 drivers
 * - Ornate textured Grand Casino de Monte-Carlo portico & twin verdigris domes + Place du Casino fountain garden
 * - Multi-wing Fairmont Monte-Carlo curved hairpin hotel + inner tropical planter
 * - Upgraded Tunnel Louis II (ribbed concrete acoustic wall texture, ceiling ribs, jet fans, seaside arches, zero wire fence!)
 * - Tightened Port Hercule stone promenade so sparkling turquoise water & 38 superyachts sit right beside the track!
 * - Stade Nautique Rainier III Olympic Swimming Pool + colorful parasols & diving tower
 * - La Rascasse corner café & rocky cypress-draped Le Rocher / Prince's Palace cliff massif
 * - Painted Monte-Carlo city street pedestrian zebra crossings, red/yellow apex bollards & curved feathered Date Palms
 */
export function* buildMonacoScenery(world, track, helpers) {
  const { buildTrackRibbon, buildBarrierWall, tex } = helpers;
  const pitCfg = resolvePitConfig(track);
  const streetPad = track.theme?.streetBarrierPad || 2.15;
  const totalLen = track.totalLength;
  const tmpObj = new THREE.Object3D();

  const city = new MonacoCity();
  const treeSpots = [];
  const placed = []; // footprints of every building so far, so none run into each other
  const quayTex = createMonacoSidewalkTexture();
  quayTex.repeat.set(2.0, 44);
  const stoneWallTex = createStoneRetainingWallTexture();
  const seaTex = createMediterraneanSeaTexture();
  const cliffTex = createRockyCliffTexture();

  const limestoneMat = new THREE.MeshStandardMaterial({ map: stoneWallTex, roughness: 0.88, metalness: 0.02 });
  const darkStoneMat = new THREE.MeshStandardMaterial({ color: 0x676158, roughness: 0.92, metalness: 0.02 });
  const terracottaMat = new THREE.MeshStandardMaterial({ color: 0xa64b35, roughness: 0.80, metalness: 0.02 });
  const copperDomeMat = new THREE.MeshStandardMaterial({ color: 0x4f9482, roughness: 0.48, metalness: 0.36 });
  const goldTrimMat = new THREE.MeshStandardMaterial({ color: 0xd9b14a, roughness: 0.32, metalness: 0.72 });
  const warmGlowMat = new THREE.MeshBasicMaterial({ color: 0xffdf99 });
  const redAwningMat = new THREE.MeshStandardMaterial({ color: 0xc81d25, roughness: 0.65 });
  const whiteTrimMat = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.62 });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x222933, metalness: 0.68, roughness: 0.36 });
  const hedgeCanvas = document.createElement('canvas');
  hedgeCanvas.width = hedgeCanvas.height = 256;
  {
    const g = hedgeCanvas.getContext('2d'), r = mulberry32(611);
    g.fillStyle = '#22381c';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 5200; i++) {
      const v = r();
      g.fillStyle = `rgb(${50 + v * 62},${78 + v * 72},${34 + v * 38})`;
      g.beginPath();
      g.ellipse(r() * 256, r() * 256, 1.5 + r() * 2.6, 1 + r() * 1.4, r() * 3.14, 0, 6.283);
      g.fill();
    }
  }
  const hedgeTex = new THREE.CanvasTexture(hedgeCanvas);
  hedgeTex.colorSpace = THREE.SRGBColorSpace;
  hedgeTex.wrapS = hedgeTex.wrapT = THREE.RepeatWrapping;
  hedgeTex.repeat.set(2, 1);
  hedgeTex.anisotropy = 4;
  const hedgeMat = new THREE.MeshStandardMaterial({ map: hedgeTex, roughness: 0.95 });

  yield;
  // =========================================================================
  // 1. RICH AZURE-TURQUOISE MEDITERRANEAN SEA & PORT HERCULE WATER (y = 3.05 m)
  // =========================================================================
  const seaMat = new THREE.MeshPhysicalMaterial({
    map: seaTex,
    color: 0x0b96bf,
    emissive: 0x044b66,
    emissiveIntensity: 0.38,
    roughness: 0.22,
    metalness: 0.08,
    clearcoat: 0.65,
    clearcoatRoughness: 0.16,
    envMapIntensity: 0.75,
  });
  const seaMesh = new THREE.Mesh(new THREE.PlaneGeometry(5400, 5400), seaMat);
  seaMesh.rotation.x = -Math.PI * 0.5;
  seaMesh.position.set(920, 3.05, 620);
  world.add(seaMesh);

  yield;
  // =========================================================================
  // 2. MONTE-CARLO CITY STREET DETAILS: PEDESTRIAN ZEBRA CROSSINGS & APEX BOLLARDS
  // =========================================================================
  {
    const zCanvas = document.createElement('canvas');
    zCanvas.width = 256;
    zCanvas.height = 64;
    const zg = zCanvas.getContext('2d');
    zg.clearRect(0, 0, 256, 64);
    zg.fillStyle = 'rgba(236, 240, 244, 0.58)';
    for (let x = 10; x < 246; x += 28) {
      zg.fillRect(x, 6, 15, 52);
    }
    const zTex = new THREE.CanvasTexture(zCanvas);
    zTex.colorSpace = THREE.SRGBColorSpace;
    const zMat = new THREE.MeshStandardMaterial({
      map: zTex,
      transparent: true,
      roughness: 0.85,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -6,
    });
    // Authentic Monte-Carlo painted pedestrian crossings along public city boulevards
    for (const zs of [185, 279, 905, 974, 1375, 1511, 2910, 3076]) {
      const zGeo = buildTrackRibbon(
        track, zs - 1.5, zs + 1.5, 2,
        (sp) => [-sp.hw + 0.45, sp.hw - 0.45],
        () => [0.022, 0.022],
        1 / 3.0,
        false
      );
      const zm = new THREE.Mesh(zGeo, zMat);
      zm.receiveShadow = true;
      zm.renderOrder = 2;
      world.add(zm);
    }

    // High-visibility Monaco yellow/white flexible apex sausage bollards (low 0.24m profile outside kerb edge!)
    const bGeo = new THREE.CylinderGeometry(0.08, 0.11, 0.24, 8);
    const bMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.42 });
    const bPos = [
      [2114, -1], [2126, -1], [2142, 1], [2154, 1], [2172, -1], [2184, -1],
      [2558, -1], [2598, 1], [2728, 1], [2760, -1],
    ];
    const bInst = new THREE.InstancedMesh(bGeo, bMat, bPos.length);
    bPos.forEach(([bs, side], idx) => {
      const sp = track.sampleSmoothAtS(bs);
      const off = side * (sp.hw + 1.38);
      tmpObj.position.set(sp.x + sp.rx * off, sp.y + sp.ry * off + 0.12, sp.z + sp.rz * off);
      tmpObj.rotation.set(0, 0, 0);
      tmpObj.scale.set(1, 1, 1);
      tmpObj.updateMatrix();
      bInst.setMatrixAt(idx, tmpObj.matrix);
    });
    world.add(bInst);

    // =========================================================================
    // 2b. OPEN NOUVELLE CHICANE PAVED HARBOR ESPLANADE (s = 1988..2212 m)
    //     Wide flat dark-asphalt harbor plaza between straight outer walls,
    //     painted FIA white diagonal chevron hatch islands & escape-road slalom boards!
    // =========================================================================
    const plazaSteps = 84;
    const pPos = new Float32Array((plazaSteps + 1) * 2 * 3);
    const pUvs = new Float32Array((plazaSteps + 1) * 2 * 2);
    const pIdx = [];
    for (let i = 0; i <= plazaSteps; i++) {
      const u = i / plazaSteps;
      const s = MONACO_CHICANE_S0 + u * (MONACO_CHICANE_S1 - MONACO_CHICANE_S0);
      const pL = sampleMonacoWallPoint(track, s, -1);
      const pR = sampleMonacoWallPoint(track, s, 1);
      const vi = i * 6;
      const lx = pL.x - pL.rx * 0.25;
      const lz = pL.z - pL.rz * 0.25;
      const rx = pR.x + pR.rx * 0.25;
      const rz = pR.z + pR.rz * 0.25;
      pPos[vi]     = lx; pPos[vi + 1] = pL.y - 0.030; pPos[vi + 2] = lz;
      pPos[vi + 3] = rx; pPos[vi + 4] = pR.y - 0.030; pPos[vi + 5] = rz;
      const ti = i * 4;
      pUvs[ti] = 0; pUvs[ti + 1] = u * 18;
      pUvs[ti + 2] = 2.4; pUvs[ti + 3] = u * 18;
      if (i < plazaSteps) {
        const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
        pIdx.push(a, b, c, b, d, c);
      }
    }
    const plazaGeo = new THREE.BufferGeometry();
    plazaGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    plazaGeo.setAttribute('uv', new THREE.BufferAttribute(pUvs, 2));
    plazaGeo.setIndex(pIdx);
    plazaGeo.computeVertexNormals();
    const plazaMat = new THREE.MeshStandardMaterial({
      color: 0x383e47,
      normalMap: tex?.asphaltNormal || null,
      normalScale: new THREE.Vector2(0.48, 0.48),
      roughness: 0.87,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: 3,
      polygonOffsetUnits: 4,
    });
    const plazaMesh = new THREE.Mesh(plazaGeo, plazaMat);
    plazaMesh.receiveShadow = true;
    world.add(plazaMesh);

    // Painted white FIA diagonal hatch chevrons along the Nouvelle Chicane kerb islands & escape apron
    const hCan = document.createElement('canvas');
    hCan.width = 256;
    hCan.height = 256;
    const hg = hCan.getContext('2d');
    hg.clearRect(0, 0, 256, 256);
    hg.fillStyle = 'rgba(238, 242, 246, 0.42)';
    for (let y = -256; y < 512; y += 52) {
      hg.beginPath();
      hg.moveTo(16, y);
      hg.lineTo(240, y + 112);
      hg.lineTo(240, y + 132);
      hg.lineTo(16, y + 20);
      hg.closePath();
      hg.fill();
    }
    hg.fillStyle = 'rgba(238, 242, 246, 0.72)';
    hg.fillRect(0, 0, 12, 256);
    const hTex = new THREE.CanvasTexture(hCan);
    hTex.colorSpace = THREE.SRGBColorSpace;
    hTex.wrapS = THREE.ClampToEdgeWrapping;
    hTex.wrapT = THREE.RepeatWrapping;
    const hatchMat = new THREE.MeshStandardMaterial({
      map: hTex,
      transparent: true,
      roughness: 0.86,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    for (const [hs0, hs1, hSide, hW] of [
      [2074, 2135, -1, 3.8], // T10 inside left chevron island
      [2115, 2167,  1, 4.4], // T11 inside right / escape chevron island
      [2148, 2192, -1, 3.4], // Exit left chevron apron
    ]) {
      const hGeo = buildTrackRibbon(
        track, hs0, hs1, 20,
        (sp) => hSide < 0 ? [-(sp.hw + 1.2 + hW), -(sp.hw + 1.2)] : [sp.hw + 1.2, sp.hw + 1.2 + hW],
        () => [0.012, 0.012],
        0.18,
        false
      );
      const hm = new THREE.Mesh(hGeo, hatchMat);
      hm.receiveShadow = true;
      world.add(hm);
    }

    // Orange/white FIA foam slalom return boards tucked far back inside the straight-on escape road!
    const foamMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.60 });
    for (const [es, insetFromRightWall] of [[2114, 4.4], [2140, 6.2], [2164, 4.8]]) {
      const mR = sampleMonacoWallPoint(track, es, 1);
      if (!mR) continue;
      const slGrp = new THREE.Group();
      slGrp.position.set(mR.x - mR.rx * insetFromRightWall, mR.y, mR.z - mR.rz * insetFromRightWall);
      slGrp.rotation.y = Math.atan2(mR.fx, mR.fz);
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.42, 0.24), foamMat);
      body.position.y = 0.21;
      slGrp.add(body);
      const band = new THREE.Mesh(new THREE.BoxGeometry(1.57, 0.11, 0.26), whiteTrimMat);
      band.position.y = 0.23;
      slGrp.add(band);
      world.add(slGrp);
    }
  }

  yield;
  // =========================================================================
  // 3. MOLDED INTERLOCKING RED/WHITE & COBALT TECPRO SAFETY BARRIERS!
  //    Flush against the outer Armco face (inner face >= hw + 1.87m -> strictly outside hw + 1.82m corridor!)
  // =========================================================================
  {
    const tecGeo = new THREE.BoxGeometry(0.28, 1.06, 1.18);
    const strapGeo = new THREE.BoxGeometry(0.30, 0.10, 1.20);
    const tecRedMat = new THREE.MeshStandardMaterial({ color: 0xd61f2c, roughness: 0.44, metalness: 0.05 });
    const tecWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.48, metalness: 0.04 });
    const tecBlueMat = new THREE.MeshStandardMaterial({ color: 0x0b4ea2, roughness: 0.46, metalness: 0.05 });
    const strapMat = new THREE.MeshStandardMaterial({ color: 0x181c22, roughness: 0.72 });

    const redM = [], whiteM = [], blueM = [], strapM = [];
    const tecZones = [
      { start: 194,  end: 259,  side: -1, altBlue: false }, // Sainte-Dévote T1 outer wall
      { start: 2074, end: 2170, side:  1, altBlue: false }, // Nouvelle Chicane T10-11 tunnel exit!
      { start: 2713, end: 2787, side:  1, altBlue: true  }, // Piscine Chicane T15-16 inland side
    ];

    for (const tz of tecZones) {
      let blockIdx = 0;
      for (let s = tz.start; s <= tz.end; s += 1.24) {
        const sp = track.sampleSmoothAtS(s);
        const mPt = sampleMonacoWallPoint(track, s, tz.side);
        let px, py, pz, ry;
        if (mPt) {
          // Sit flush against the pushed-back straight outer wall of the open Nouvelle Chicane escape road!
          px = mPt.x - mPt.rx * tz.side * 0.34;
          py = mPt.y + 0.50;
          pz = mPt.z - mPt.rz * tz.side * 0.34;
          ry = Math.atan2(mPt.fx, mPt.fz);
        } else {
          // Center at hw + 2.02 -> inner face at hw + 1.88m (3 cm proud of Armco @ hw+1.91m, safely > hw+1.82m audit limit!)
          const off = tz.side * (sp.hw + streetPad - 0.13);
          px = sp.x + sp.rx * off;
          py = sp.y + sp.ry * off + 0.50;
          pz = sp.z + sp.rz * off;
          ry = Math.atan2(sp.fx, sp.fz);
        }

        tmpObj.position.set(px, py, pz);
        tmpObj.rotation.set(0, ry, 0);
        tmpObj.scale.set(1, 1, 1);
        tmpObj.updateMatrix();
        const m = tmpObj.matrix.clone();
        if (Math.floor(blockIdx / 2) % 2 === 0) {
          (tz.altBlue ? blueM : redM).push(m);
        } else {
          whiteM.push(m);
        }
        // Horizontal black nylon Tecpro tie-straps
        for (const sy of [-0.26, 0.24]) {
          tmpObj.position.set(px, py + sy, pz);
          tmpObj.updateMatrix();
          strapM.push(tmpObj.matrix.clone());
        }
        blockIdx++;
      }
    }
    const pushInst = (geo, mat, mats) => {
      if (!mats.length) return;
      const inst = new THREE.InstancedMesh(geo, mat, mats.length);
      mats.forEach((m, i) => inst.setMatrixAt(i, m));
      inst.receiveShadow = true;
      world.add(inst);
    };
    pushInst(tecGeo, tecRedMat, redM);
    pushInst(tecGeo, tecWhiteMat, whiteM);
    pushInst(tecGeo, tecBlueMat, blueM);
    pushInst(strapGeo, strapMat, strapM);
  }

  yield;
  // =========================================================================
  // 4. CONTINUOUS PORT HERCULE STONE HARBOR PROMENADE, RAILINGS, FLAGS & MARQUEES
  //    Tightened quay width (9.2m outside Piscine) so turquoise water & yachts sit RIGHT beside the track!
  // =========================================================================
  const quayDeckMat = new THREE.MeshStandardMaterial({
    map: quayTex,
    color: 0xd9d2c5,
    roughness: 0.84,
    metalness: 0.03,
  });
  const getQuayW = (s) => (s >= 2585 && s <= 2724 ? 26.5 : 9.2);

  // Build quay deck starting cleanly OUTSIDE sampleMonacoWallPoint(-1) across the open Nouvelle Chicane!
  const quaySteps = 160;
  const qPos = new Float32Array((quaySteps + 1) * 2 * 3);
  const qUvs = new Float32Array((quaySteps + 1) * 2 * 2);
  const qIdx = [];
  for (let i = 0; i <= quaySteps; i++) {
    const frac = i / quaySteps;
    const s = 1976 + frac * (2948 - 1976);
    const sp = track.sampleSmoothAtS(s);
    const qw = getQuayW(s);
    const mPt = sampleMonacoWallPoint(track, s, -1);
    let ix, iy, iz, ox, oy, oz;
    if (mPt) {
      ix = mPt.x + mPt.rx * 0.10;
      iz = mPt.z + mPt.rz * 0.10;
      iy = mPt.y - 0.05;
      ox = mPt.x - mPt.rx * qw;
      oz = mPt.z - mPt.rz * qw;
      oy = mPt.y - 0.14;
    } else {
      const inOff = -(sp.hw + streetPad - 0.1);
      const outOff = -(sp.hw + streetPad + qw);
      ix = sp.x + sp.rx * inOff; iy = sp.y - 0.05; iz = sp.z + sp.rz * inOff;
      ox = sp.x + sp.rx * outOff; oy = sp.y - 0.14; oz = sp.z + sp.rz * outOff;
    }
    const vi = i * 6;
    qPos[vi]     = ox; qPos[vi + 1] = oy; qPos[vi + 2] = oz;
    qPos[vi + 3] = ix; qPos[vi + 4] = iy; qPos[vi + 5] = iz;
    const ti = i * 4;
    qUvs[ti] = 0; qUvs[ti + 1] = frac * (2945 - 1990) * 0.04;
    qUvs[ti + 2] = 1; qUvs[ti + 3] = frac * (2945 - 1990) * 0.04;
    if (i < quaySteps) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      qIdx.push(a, b, c, b, d, c);
    }
  }
  const quayGeo = new THREE.BufferGeometry();
  quayGeo.setAttribute('position', new THREE.BufferAttribute(qPos, 3));
  quayGeo.setAttribute('uv', new THREE.BufferAttribute(qUvs, 2));
  quayGeo.setIndex(qIdx);
  quayGeo.computeVertexNormals();
  const quayDeck = new THREE.Mesh(quayGeo, quayDeckMat);
  quayDeck.receiveShadow = true;
  world.add(quayDeck);

  // Vertical stone seawall dropping straight into Port Hercule turquoise water
  const seawallGeo = buildBarrierWall(
    track, 1990, 2945, 160,
    (sp, s) => -(sp.hw + streetPad + getQuayW(s)),
    4.6,
    false,
    (_, s) => {
      const mPt = sampleMonacoWallPoint(track, s, -1);
      if (!mPt) return null;
      const qw = getQuayW(s);
      return { x: mPt.x - mPt.rx * qw, y: mPt.y, z: mPt.z - mPt.rz * qw, rx: mPt.rx, rz: mPt.rz };
    }
  );
  seawallGeo.translate(0, -4.5, 0);
  const seawallMesh = new THREE.Mesh(seawallGeo, darkStoneMat);
  seawallMesh.receiveShadow = true;
  world.add(seawallMesh);

  // White stone harbor coping curb + steel mooring bollards + Principality red/white harbor flagpoles!
  const bollardGeo = new THREE.CylinderGeometry(0.18, 0.24, 0.58, 8);
  const bollardMats = [];
  const flagPoleGeo = new THREE.CylinderGeometry(0.05, 0.07, 6.2, 6);
  const flagRedGeo = new THREE.BoxGeometry(0.04, 0.42, 1.35);
  const flagWhtGeo = new THREE.BoxGeometry(0.04, 0.42, 1.35);
  const flagPoleM = [], flagRedM = [], flagWhtM = [];

  for (let s = 1991; s <= 2934; s += 16) {
    const sp = track.sampleSmoothAtS(s);
    const qw = getQuayW(s);
    const mPt = sampleMonacoWallPoint(track, s, -1);
    const bx = mPt ? (mPt.x - mPt.rx * (qw - 0.7)) : (sp.x - sp.rx * (sp.hw + streetPad + qw - 0.7));
    const bz = mPt ? (mPt.z - mPt.rz * (qw - 0.7)) : (sp.z - sp.rz * (sp.hw + streetPad + qw - 0.7));
    tmpObj.position.set(bx, (mPt ? mPt.y : sp.y) + 0.14, bz);
    tmpObj.rotation.set(0, 0, 0);
    tmpObj.scale.set(1, 1, 1);
    tmpObj.updateMatrix();
    bollardMats.push(tmpObj.matrix.clone());

    if (Math.round(s) % 32 === 5 && !(s >= 2609 && s <= 2699)) {
      const fx = mPt ? (mPt.x - mPt.rx * (qw - 1.3)) : (sp.x - sp.rx * (sp.hw + streetPad + qw - 1.3));
      const fz = mPt ? (mPt.z - mPt.rz * (qw - 1.3)) : (sp.z - sp.rz * (sp.hw + streetPad + qw - 1.3));
      const fwdX = mPt ? mPt.fx : sp.fx;
      const fwdZ = mPt ? mPt.fz : sp.fz;
      const baseY = mPt ? mPt.y : sp.y;
      const yaw = Math.atan2(fwdX, fwdZ);
      tmpObj.position.set(fx, baseY + 3.0, fz);
      tmpObj.rotation.set(0, yaw, 0);
      tmpObj.updateMatrix();
      flagPoleM.push(tmpObj.matrix.clone());

      tmpObj.position.set(fx + fwdX * 0.68, baseY + 5.72, fz + fwdZ * 0.68);
      tmpObj.updateMatrix();
      flagRedM.push(tmpObj.matrix.clone());

      tmpObj.position.set(fx + fwdX * 0.68, baseY + 5.30, fz + fwdZ * 0.68);
      tmpObj.updateMatrix();
      flagWhtM.push(tmpObj.matrix.clone());
    }
  }
  const bollardInst = new THREE.InstancedMesh(bollardGeo, ironMat, bollardMats.length);
  bollardMats.forEach((m, i) => bollardInst.setMatrixAt(i, m));
  world.add(bollardInst);
  if (flagPoleM.length) {
    const fp = new THREE.InstancedMesh(flagPoleGeo, whiteTrimMat, flagPoleM.length);
    const fr = new THREE.InstancedMesh(flagRedGeo, redAwningMat, flagRedM.length);
    const fw = new THREE.InstancedMesh(flagWhtGeo, whiteTrimMat, flagWhtM.length);
    flagPoleM.forEach((m, i) => fp.setMatrixAt(i, m));
    flagRedM.forEach((m, i) => fr.setMatrixAt(i, m));
    flagWhtM.forEach((m, i) => fw.setMatrixAt(i, m));
    world.add(fp, fr, fw);
  }

  yield;
  // =========================================================================
  // 5. CONTINUOUS URBAN MONTE-CARLO STONE RETAINING WALLS, BALUSTRADES & HEDGES!
  //    Eliminates ALL empty void / "missing sidewall" gaps on tight switchbacks & cliffs!
  // =========================================================================
  const isInsideGrandstandSpan = (s, side) => {
    for (const gs of track.grandstands || []) {
      if (gs.side !== side) continue;
      if (isInPitWrapSpan(s, wrapS(gs.start - 8, totalLen), wrapS(gs.end + 8, totalLen))) {
        return true;
      }
    }
    return false;
  };

  // Downhill limestone cliff masonry walls below upper Beau Rivage & Mirabeau
  const brDownGeo = buildBarrierWall(track, 280, 710, 64, (sp) => sp.hw + streetPad + 1.0, 38.0, false);
  brDownGeo.translate(0, -37.8, 0);
  world.add(new THREE.Mesh(brDownGeo, limestoneMat));

  const mhDownGeo = buildBarrierWall(track, 1110, 1250, 36, (sp) => sp.hw + streetPad + (sp.hw < 5.3 ? 0.12 : 0.5), 24.0, false);
  mhDownGeo.translate(0, -23.8, 0);
  world.add(new THREE.Mesh(mhDownGeo, limestoneMat));

  // Uphill continuous stone terrace walls + clipped Mediterranean cypress hedges + wrought-iron balustrades!
  const terraceWallGeo = new THREE.BoxGeometry(1.15, 3.1, 6.2);
  const terraceCapGeo = new THREE.BoxGeometry(1.38, 0.24, 6.3);
  const hedgeBlockGeo = new THREE.BoxGeometry(0.95, 1.35, 5.8);
  const tWallM = [], tCapM = [], tHedgeM = [];

  for (let s = 12; s < totalLen; s += 6.0) {
    if (s >= 1566 && s <= 1967) continue; // skip Tunnel Louis II
    const sp = track.sampleSmoothAtS(s);
    const yaw = Math.atan2(sp.fx, sp.fz);
    for (const side of [-1, 1]) {
      // The real street has a planted wall only round Mirabeau and the inside of the hairpin
      if (!((side === 1 && s >= 1110 && s <= 1190) || (side === -1 && s >= 1250 && s <= 1300) || (side === 1 && s >= 1375 && s <= 1418))) continue;
      // Keep Port Hercule harbor open on left (-1) from Portier to Rascasse so yachts & sea shine!
      if (side === -1 && s >= 1506 && s <= 2966) continue;
      // Keep pit lane corridor open on right (+1)
      if (side === pitCfg.side && isInPitWrapSpan(s, pitCfg.ribbonStartS - 14, pitCfg.exitRibbonEndS + 14)) continue;
      // Keep grandstand sightlines open
      if (isInsideGrandstandSpan(s, side)) continue;
      // Keep Sainte-Dévote Chapel front vista open
      if (side === -1 && s >= 205 && s <= 245) continue;

      const mPt = sampleMonacoWallPoint(track, s, side);
      const wx = mPt ? (mPt.x + mPt.rx * side * 1.55) : (sp.x + sp.rx * side * (sp.hw + streetPad + 1.52));
      const wz = mPt ? (mPt.z + mPt.rz * side * 1.55) : (sp.z + sp.rz * side * (sp.hw + streetPad + 1.52));
      const wYaw = mPt ? Math.atan2(mPt.fx, mPt.fz) : yaw;
      if (isInHarborOrSea(wx, wz, 1.5)) continue;
      if (!isBoxClearOfTrackAndPit(track, pitCfg, wx, wz, 0.72, 3.18, wYaw, sp.y, sp.y + 5.8, 0.28)) continue;

      // Taller hillside retaining walls on uphill cliff sides (Beau Rivage left, Massenet left, Mirabeau right!)
      const wallScaleY = 0.62;
      const topY = sp.y + 3.1 * wallScaleY - 0.15;

      tmpObj.position.set(wx, sp.y + 1.55 * wallScaleY - 0.15, wz);
      tmpObj.rotation.set(0, wYaw, 0);
      tmpObj.scale.set(1, wallScaleY, 1);
      tmpObj.updateMatrix();
      tWallM.push(tmpObj.matrix.clone());

      tmpObj.position.set(wx, topY + 0.10, wz);
      tmpObj.scale.set(1, 1, 1);
      tmpObj.updateMatrix();
      tCapM.push(tmpObj.matrix.clone());

      // Clipped Mediterranean cypress/laurel planter hedge crowning stone terrace wall
      tmpObj.position.set(wx, topY + 0.85, wz);
      tmpObj.updateMatrix();
      tHedgeM.push(tmpObj.matrix.clone());
    }
  }
  if (tWallM.length) {
    const tw = new THREE.InstancedMesh(terraceWallGeo, limestoneMat, tWallM.length);
    const tc = new THREE.InstancedMesh(terraceCapGeo, whiteTrimMat, tCapM.length);
    const th = new THREE.InstancedMesh(hedgeBlockGeo, hedgeMat, tHedgeM.length);
    tWallM.forEach((m, i) => tw.setMatrixAt(i, m));
    tCapM.forEach((m, i) => tc.setMatrixAt(i, m));
    tHedgeM.forEach((m, i) => th.setMatrixAt(i, m));
    tw.receiveShadow = true;
    world.add(tw, tc, th);
  }

  yield;
  // =========================================================================
  // 6. STADE NAUTIQUE RAINIER III — OLYMPIC SWIMMING POOL (s = 2654, left quay)
  // =========================================================================
  {
    const spPool = track.sampleSmoothAtS(2654);
    const poolGrp = new THREE.Group();
    const poolOff = -(spPool.hw + streetPad + 13.4);
    poolGrp.position.set(spPool.x + spPool.rx * poolOff, spPool.y - 0.06, spPool.z + spPool.rz * poolOff);
    poolGrp.rotation.y = Math.atan2(spPool.fx, spPool.fz);

    const poolApron = new THREE.Mesh(new THREE.BoxGeometry(20.6, 0.35, 54.0), whiteTrimMat);
    poolApron.receiveShadow = true;
    poolGrp.add(poolApron);

    const poolWater = new THREE.Mesh(
      new THREE.PlaneGeometry(16.2, 47.0),
      new THREE.MeshPhysicalMaterial({
        color: 0x06b6d4,
        emissive: 0x086985,
        emissiveIntensity: 0.52,
        roughness: 0.06,
        clearcoat: 1.0,
      })
    );
    poolWater.rotation.x = -Math.PI * 0.5;
    poolWater.position.y = 0.21;
    poolGrp.add(poolWater);

    const laneMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
    for (let lx = -6.0; lx <= 6.0; lx += 2.0) {
      const ln = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 45.5), laneMat);
      ln.rotation.x = -Math.PI * 0.5;
      ln.position.set(lx, 0.23, 0);
      poolGrp.add(ln);
    }
    const diveTower = new THREE.Mesh(new THREE.BoxGeometry(2.6, 7.8, 2.2), whiteTrimMat);
    diveTower.position.set(0, 3.9, -25.2);
    poolGrp.add(diveTower);
    for (const [dy, dz] of [[3.4, 2.2], [5.4, 2.6], [7.4, 3.0]]) {
      const board = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.28, 3.8), whiteTrimMat);
      board.position.set(0, dy, -25.2 + dz * 0.65);
      poolGrp.add(board);
    }
    const parasolColors = [0xef4444, 0x0284c7, 0xf59e0b, 0xf8fafc];
    for (let i = 0; i < 6; i++) {
      const pz = -18 + i * 7.2;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.5, 5), darkStoneMat);
      pole.position.set(-9.1, 1.25, pz);
      poolGrp.add(pole);
      const umb = new THREE.Mesh(
        new THREE.ConeGeometry(1.55, 0.58, 8),
        new THREE.MeshStandardMaterial({ color: parasolColors[i % parasolColors.length], roughness: 0.55 })
      );
      umb.position.set(-9.1, 2.52, pz);
      poolGrp.add(umb);
    }
    world.add(poolGrp);
  }

  yield;
  // =========================================================================
  // 7. 38 CLOSE-UP MOORED PORT HERCULE SUPERYACHTS (tucked right up to the tightened 9.2m quay!)
  // =========================================================================
  const yachtMats = {
    hull: new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.22, metalness: 0.14 }),
    navy: new THREE.MeshStandardMaterial({ color: 0x0f2942, roughness: 0.42 }),
    teak: new THREE.MeshStandardMaterial({ color: 0xb98c5e, roughness: 0.72 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x0d253d, roughness: 0.07, metalness: 0.80, clearcoat: 1.0 }),
    sternGlow: new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.60 }),
  };

  const quayYachtS = [2012, 2052, 2091, 2177, 2217, 2257, 2297, 2337, 2376, 2429, 2469, 2511, 2553, 2746, 2790, 2830, 2870, 2910];
  const yachtRng = mulberry32(192905);
  for (const ys of quayYachtS) {
    const sp = track.sampleSmoothAtS(ys);
    const sc = 0.98 + yachtRng() * 0.48;
    const mPt = sampleMonacoWallPoint(track, ys, -1);
    const rx = mPt ? mPt.rx : sp.rx;
    const rz = mPt ? mPt.rz : sp.rz;
    const quayOut = getQuayW(ys) + 14.5 * sc;
    const yx = mPt ? (mPt.x - rx * quayOut) : (sp.x - rx * (sp.hw + streetPad + quayOut));
    const yz = mPt ? (mPt.z - rz * quayOut) : (sp.z - rz * (sp.hw + streetPad + quayOut));
    if (!isClearOfTrackAndPit(track, pitCfg, yx, yz, 13.0 * sc, 2.0, 14.0, 2.2)) continue;
    const yg = createSuperyachtMesh(yachtMats);
    yg.position.set(yx, 3.05, yz);
    yg.rotation.y = Math.atan2(-rx, -rz) + (yachtRng() - 0.5) * 0.10;
    yg.scale.setScalar(sc);
    world.add(yg);
  }
  const offshoreYachts = [
    [-212, 205, 1.50, 1.42], [-208, 246, 1.48, 1.55], [-204, 286, 1.52, 1.36],
    [-162, 82, 1.44, 1.44], [-154, 125, 1.50, 1.65], [-146, 170, 1.48, 1.48], [-138, 218, 1.52, 1.78],
    [-128, 268, 1.46, 1.58], [-115, 320, 1.42, 1.52], [-98, 372, 1.36, 1.64],
    [-90, 52, 0.18, 1.55], [-36, 56, 0.16, 1.72], [24, 52, 0.24, 1.58], [88, 38, 0.30, 1.84],
    [152, 20, 0.38, 1.62], [218, -4, 0.46, 1.74],
    [-22, 165, 0.96, 2.00], [75, 185, 0.84, 2.20], [175, 145, 0.72, 1.90], [285, 120, 0.62, 2.30],
  ];
  for (const [yx, yz, yRot, sc] of offshoreYachts) {
    if (!isClearOfTrackAndPit(track, pitCfg, yx, yz, 15.0 * sc, 2.0, 15.0, 3.0)) continue;
    const yg = createSuperyachtMesh(yachtMats);
    yg.position.set(yx, 3.05, yz);
    yg.rotation.y = yRot;
    yg.scale.setScalar(sc);
    world.add(yg);
  }

  yield;
  // =========================================================================
  // 8. F1 2026-GRADE TUNNEL LOUIS II (s = 1575..1957 m, ZERO catchfence inside!)
  // =========================================================================
  const tunStart = 1575;
  const tunEnd = 1957;
  const tunSteps = 60;
  const tunH = 6.55;
  const tunWallTex = createTunnelWallTexture();
  const tunWallMat = new THREE.MeshStandardMaterial({
    map: tunWallTex,
    emissive: 0xffc069,
    emissiveMap: tunWallTex,
    emissiveIntensity: 0.62,
    roughness: 0.7,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });
  const tunRoofMat = new THREE.MeshStandardMaterial({
    color: 0x5a4a34,
    emissive: 0x4a3212,
    emissiveIntensity: 0.8,
    roughness: 0.90,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const tunExtMat = new THREE.MeshStandardMaterial({ map: stoneWallTex, color: 0xd0c6b5, roughness: 0.82, metalness: 0.03 });
  const tunLedMat = new THREE.MeshBasicMaterial({ color: 0xffdc94, side: THREE.DoubleSide });
  const tunPillarMat = new THREE.MeshStandardMaterial({ map: stoneWallTex, color: 0xd9bd8a, emissive: 0x9a6a24, emissiveIntensity: 0.4, roughness: 0.85 });

  // Solid ribbed acoustic concrete interior right wall (+1); flip U so tunnel banners & EXIT signs read left-to-right!
  const rWallGeo = buildBarrierWall(track, tunStart, tunEnd, tunSteps, (sp) => sp.hw + 2.42, tunH, false);
  const tunUv = rWallGeo.attributes.uv;
  for (let i = 0; i < tunUv.count; i++) tunUv.setX(i, -tunUv.getX(i) * 0.36);
  tunUv.needsUpdate = true;
  const rWall = new THREE.Mesh(rWallGeo, tunWallMat);
  rWall.receiveShadow = true;
  world.add(rWall);

  // Inner vaulted ceiling & exterior cliffside terrace deck above tunnel
  const roofInGeo = buildTrackRibbon(
    track, tunStart, tunEnd, tunSteps,
    (sp) => [-(sp.hw + 2.75), sp.hw + 2.95],
    () => [tunH, tunH],
    0.1,
    false
  );
  const roofOutGeo = buildTrackRibbon(
    track, tunStart, tunEnd, tunSteps,
    (sp) => [-(sp.hw + 3.25), sp.hw + 18.0],
    () => [tunH + 1.35, tunH + 1.35],
    0.1,
    false
  );
  world.add(new THREE.Mesh(roofInGeo, tunRoofMat), new THREE.Mesh(roofOutGeo, tunExtMat));

  // Seaside upper lintel & lower concrete sea parapet (side = -1)
  const lintelGeo = buildTrackRibbon(
    track, tunStart, tunEnd, tunSteps,
    (sp) => [-(sp.hw + 2.95), -(sp.hw + 2.25)],
    () => [tunH - 1.35, tunH + 0.15],
    0.1,
    false
  );
  world.add(new THREE.Mesh(lintelGeo, tunExtMat));

  // Double-row warm amber/LED recessed overhead luminaire strips
  for (const edge of [-1, 1]) { // a line of lamps along each side, as in the real tunnel
    const ledGeo = buildTrackRibbon(
      track, tunStart + 5, tunEnd - 5, tunSteps,
      (sp) => [edge * (sp.hw + 0.5) - 0.26, edge * (sp.hw + 0.5) + 0.26],
      () => [tunH - 0.08, tunH - 0.08],
      0.1,
      false
    );
    world.add(new THREE.Mesh(ledGeo, tunLedMat));
  }

  // Amber lamplight on the road, fading out at both mouths
  {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 128;
    const g = c.getContext('2d');
    for (let y = 0; y < 128; y++) {
      const k = Math.min(1, y / 16, (127 - y) / 16);
      const gr = g.createLinearGradient(0, 0, 64, 0);
      for (const [p, v] of [[0, 0.95], [0.25, 0.6], [0.5, 0.42], [0.75, 0.6], [1, 0.95]]) gr.addColorStop(p, `rgb(${Math.round(112 * v * k)},${Math.round(76 * v * k)},${Math.round(12 * v * k)})`);
      g.fillStyle = gr;
      g.fillRect(0, y, 64, 1);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    const geo = buildTrackRibbon(track, tunStart, tunEnd, 120, (sp) => [-(sp.hw + 1.9), sp.hw + 1.9], () => [0.03, 0.03], 1 / (tunEnd - tunStart), false);
    const glow = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      map: t, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -8,
    }));
    glow.renderOrder = 3;
    world.add(glow);
  }

  // Transverse reinforced-concrete ceiling ribs + suspended turbine ventilation fans + seaside limestone arcade pillars!
  const pillarGeo = new THREE.BoxGeometry(1.18, tunH, 1.55);
  const ribGeo = new THREE.BoxGeometry(16.0, 0.42, 0.72);
  const fanGeo = new THREE.CylinderGeometry(0.42, 0.42, 2.35, 10);
  fanGeo.rotateX(Math.PI * 0.5);
  const portalArchMat = new THREE.MeshStandardMaterial({ color: 0x1a202c, roughness: 0.55 });
  const portalStripeMat = new THREE.MeshBasicMaterial({ color: 0xce1126 });

  const tunSignC = document.createElement('canvas');
  tunSignC.width = 512;
  tunSignC.height = 64;
  const tsg = tunSignC.getContext('2d');
  tsg.fillStyle = '#141b26';
  tsg.fillRect(0, 0, 512, 64);
  tsg.fillStyle = '#ce1126';
  tsg.fillRect(0, 54, 512, 10);
  tsg.fillStyle = '#f8fafc';
  tsg.font = '800 28px -apple-system, sans-serif';
  tsg.textAlign = 'center';
  tsg.fillText('TUNNEL LOUIS II  •  MONTE-CARLO', 256, 39);
  const tunSignTex = new THREE.CanvasTexture(tunSignC);
  tunSignTex.colorSpace = THREE.SRGBColorSpace;
  const tunSignMat = new THREE.MeshBasicMaterial({ map: tunSignTex });

  for (let i = 0; i <= tunSteps; i++) {
    const s = tunStart + (i / tunSteps) * (tunEnd - tunStart);
    const sp = track.sampleSmoothAtS(s);
    const ry = Math.atan2(sp.fx, sp.fz);
    if (i % 2 === 0) {
      const pOff = -(sp.hw + 2.55);
      const pil = new THREE.Mesh(pillarGeo, tunPillarMat);
      pil.position.set(sp.x + sp.rx * pOff, sp.y + tunH * 0.5, sp.z + sp.rz * pOff);
      pil.rotation.y = ry;
      world.add(pil);

      // Transverse ceiling rib bridging pillar to cliffside wall (breaks up flat black roof!)
      const rib = new THREE.Mesh(ribGeo, tunRoofMat);
      rib.position.set(sp.x, sp.y + tunH - 0.18, sp.z);
      rib.rotation.y = ry;
      world.add(rib);
    }
    if (i > 2 && i < tunSteps - 2 && i % 7 === 0) {
      // Twin cylindrical tunnel jet-ventilation turbine fans mounted strictly above 5.85 m!
      for (const fxOff of [-1.25, 1.25]) {
        const fan = new THREE.Mesh(fanGeo, ironMat);
        fan.position.set(sp.x + sp.rx * fxOff, sp.y + tunH - 0.58, sp.z + sp.rz * fxOff);
        fan.rotation.y = ry;
        world.add(fan);
      }
    }
    if (i === 0 || i === tunSteps) {
      const hdr = new THREE.Group();
      hdr.position.set(sp.x, sp.y, sp.z);
      hdr.rotation.y = ry;
      const beam = new THREE.Mesh(new THREE.BoxGeometry(sp.hw * 2 + 6.8, 1.9, 1.5), portalArchMat);
      beam.position.y = tunH + 0.72;
      hdr.add(beam);
      const signF = new THREE.Mesh(new THREE.PlaneGeometry(sp.hw * 2 + 3.2, 1.38), tunSignMat);
      signF.position.set(0, tunH + 0.72, i === 0 ? -0.77 : 0.77);
      if (i === 0) signF.rotation.y = Math.PI;
      hdr.add(signF);
      const redBand = new THREE.Mesh(new THREE.BoxGeometry(sp.hw * 2 + 6.9, 0.24, 1.54), portalStripeMat);
      redBand.position.y = tunH - 0.16;
      hdr.add(redBand);
      world.add(hdr);
    }
  }

  // Terraced hotel blocks on the tunnel roof, balconies towards the sea
  for (let s = tunStart + 20; s <= tunEnd - 18; s += 31) {
    const sp = track.sampleSmoothAtS(s);
    const off = sp.hw * 0.35 + 5.0;
    city.building({
      x: sp.x + sp.rx * off, z: sp.z + sp.rz * off, nx: -sp.rx, nz: -sp.rz, w: 30, d: 14,
      street: sp.y + tunH + 1.35, floors: 4 + (Math.round(s) % 3), style: 'modern', detail: 1, shops: false,
    });
  }

  yield;
  // =========================================================================
  // 9. SIGNATURE MONACO LANDMARKS (properly oriented to face oncoming drivers!)
  // =========================================================================

  // 9a. ÉGLISE SAINTE-DÉVOTE CHAPEL & MULTI-ARCH RAILWAY VIADUCT (facing straight down Boulevard Albert 1er!)
  {
    const spApproach = track.sampleSmoothAtS(180);
    const spSD = track.sampleSmoothAtS(217);
    const cx = spSD.x - spSD.rx * 16.5 + spSD.fx * 11.5;
    const cz = spSD.z - spSD.rz * 16.5 + spSD.fz * 11.5;
    if (isClearOfTrackAndPit(track, pitCfg, cx, cz, 8.2, spSD.y - 2, spSD.y + 24, 1.5)) {
      const chapel = new THREE.Group();
      chapel.position.set(cx, spSD.y - 0.4, cz);
      // Local +Z faces BACKWARD down Boulevard Albert 1er straight toward oncoming Turn 1 drivers!
      chapel.rotation.y = Math.atan2(-spApproach.fx, -spApproach.fz);

      const body = new THREE.Mesh(new THREE.BoxGeometry(12.2, 13.8, 13.5), limestoneMat);
      body.position.y = 6.9;
      chapel.add(body);
      // Decorative twin limestone pilasters framing the chapel front
      for (const px of [-4.6, 4.6]) {
        const pil = new THREE.Mesh(new THREE.BoxGeometry(1.3, 13.8, 0.85), whiteTrimMat);
        pil.position.set(px, 6.9, 6.75);
        chapel.add(pil);
      }
      const pediment = new THREE.Mesh(new THREE.ConeGeometry(8.9, 4.4, 4), terracottaMat);
      pediment.rotation.y = Math.PI * 0.25;
      pediment.position.y = 16.0;
      chapel.add(pediment);
      const bellTower = new THREE.Mesh(new THREE.BoxGeometry(3.6, 5.4, 2.5), whiteTrimMat);
      bellTower.position.set(0, 18.2, 5.2);
      chapel.add(bellTower);
      const roseRing = new THREE.Mesh(new THREE.RingGeometry(1.45, 1.88, 20), whiteTrimMat);
      roseRing.position.set(0, 10.0, 6.84);
      chapel.add(roseRing);
      const roseWin = new THREE.Mesh(new THREE.CircleGeometry(1.46, 18), warmGlowMat);
      roseWin.position.set(0, 10.0, 6.82);
      chapel.add(roseWin);
      const portalFrame = new THREE.Mesh(new THREE.BoxGeometry(3.6, 5.1, 0.5), whiteTrimMat);
      portalFrame.position.set(0, 2.55, 6.72);
      chapel.add(portalFrame);
      const portalDoor = new THREE.Mesh(new THREE.BoxGeometry(2.6, 4.4, 0.56), darkStoneMat);
      portalDoor.position.set(0, 2.2, 6.75);
      chapel.add(portalDoor);

      // Iconic arched stone railway viaduct bridging the steep Sainte-Dévote gorge strictly BEHIND the chapel!
      // Every individual pier's world (wx, wz) is validated clear of Turn 1 exit & Beau Rivage so zero stone piers intrude!
      const chapYaw = chapel.rotation.y;
      const sinC = Math.sin(chapYaw);
      const cosC = Math.cos(chapYaw);
      const vzLocal = -19.5;
      const safePiers = [];
      for (const vx of [-20, -10, 0, 10, 20]) {
        const wx = cx + vx * cosC + vzLocal * sinC;
        const wz = cz - vx * sinC + vzLocal * cosC;
        if (isClearOfTrackAndPit(track, pitCfg, wx, wz, 2.8, spSD.y - 2, spSD.y + 24, 2.5)) {
          safePiers.push(vx);
          const vp = new THREE.Mesh(new THREE.BoxGeometry(2.6, 21, 4.4), darkStoneMat);
          vp.position.set(vx, 10.2, vzLocal);
          chapel.add(vp);
        }
      }
      if (safePiers.length >= 2) {
        const minVx = safePiers[0];
        const maxVx = safePiers[safePiers.length - 1];
        const deckW = (maxVx - minVx) + 6.0;
        const viaductDeck = new THREE.Mesh(new THREE.BoxGeometry(deckW, 2.4, 5.4), limestoneMat);
        viaductDeck.position.set((minVx + maxVx) * 0.5, 20.5, vzLocal);
        chapel.add(viaductDeck);
      }
      world.add(chapel);
    }
  }

  // 9b. ORNATE GRAND CASINO DE MONTE-CARLO PALACE (authentic historic Belle Époque palace height & zero awning overhang!)
  {
    const spCas = track.sampleSmoothAtS(921);
    const casOff = -(spCas.hw + streetPad + 18.2);
    const cx = spCas.x + spCas.rx * casOff;
    const cz = spCas.z + spCas.rz * casOff;
    if (isClearOfTrackAndPit(track, pitCfg, cx, cz, 12.2, spCas.y - 2, spCas.y + 26, 1.2)) {
      const casino = new THREE.Group();
      casino.position.set(cx, spCas.y - 0.6, cz);
      casino.rotation.y = Math.atan2(spCas.fx, spCas.fz);

      const porticoTex = createCasinoPorticoTexture();
      const porticoMat = new THREE.MeshStandardMaterial({ map: porticoTex, roughness: 0.62 });
      const casinoTint = new THREE.Color(0xffedcb);
      city.building({
        x: cx, z: cz, nx: spCas.rx, nz: spCas.rz, w: 56, d: 20, street: spCas.y - 0.6, floors: 3, style: 'grand', roof: 'flat', detail: 1, tint: casinoTint,
      });

      // Textured Beaux-Arts projecting portico facing inward (-X = right toward track, staying behind Armco wall!)
      const portico = new THREE.Mesh(new THREE.BoxGeometry(4.8, 14.6, 23.0), porticoMat);
      portico.position.set(-10.8, 7.3, 0);
      casino.add(portico);
      // 8 fluted marble Ionic columns proud of the portico face
      for (let czp = -10.5; czp <= 10.5; czp += 3.0) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.40, 10.2, 10), whiteTrimMat);
        col.position.set(-13.4, 5.4, czp);
        casino.add(col);
      }
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.48, 14.8), redAwningMat);
      canopy.position.set(-13.4, 4.4, 0);
      casino.add(canopy);

      // Twin verdigris copper Belle Époque turrets & domes + gold spires + central atrium dome
      for (const dz of [-21.0, 21.0]) {
        city.building({
          x: cx + spCas.rx * 5.8 + spCas.fx * dz, z: cz + spCas.rz * 5.8 + spCas.fz * dz, nx: spCas.rx, nz: spCas.rz,
          w: 9.8, d: 9.8, street: spCas.y - 0.6, floors: 4, style: 'grand', roof: 'flat', detail: 1, tint: casinoTint,
        });
        const dome = new THREE.Mesh(new THREE.SphereGeometry(4.6, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), copperDomeMat);
        dome.position.set(-5.8, 18.0, dz);
        casino.add(dome);
        const spire = new THREE.Mesh(new THREE.ConeGeometry(0.38, 2.8, 8), goldTrimMat);
        spire.position.set(-5.8, 23.4, dz);
        casino.add(spire);
      }
      const centerDome = new THREE.Mesh(new THREE.SphereGeometry(7.2, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), copperDomeMat);
      centerDome.scale.set(0.85, 0.68, 1.32);
      centerDome.position.set(0, 13.2, 0);
      casino.add(centerDome);
      world.add(casino);
    }

    // Manicured Place du Casino emerald lawn & marble water fountain inside Massenet/Casino loop
    const gardenOff = spCas.hw + streetPad + 14.5;
    const gx = spCas.x + spCas.rx * gardenOff;
    const gz = spCas.z + spCas.rz * gardenOff;
    if (isClearOfTrackAndPit(track, pitCfg, gx, gz, 11.0, spCas.y - 2, spCas.y + 8, 1.4)) {
      const garden = new THREE.Group();
      garden.position.set(gx, spCas.y - 0.15, gz);
      const curb = new THREE.Mesh(new THREE.CylinderGeometry(11.4, 11.8, 0.65, 28), whiteTrimMat);
      garden.add(curb);
      const lawn = new THREE.Mesh(
        new THREE.CylinderGeometry(10.5, 10.5, 0.72, 28),
        new THREE.MeshStandardMaterial({ color: 0x2f7d44, roughness: 0.92 })
      );
      garden.add(lawn);
      const basin = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 4.8, 0.95, 24), whiteTrimMat);
      basin.position.y = 0.48;
      garden.add(basin);
      const fWater = new THREE.Mesh(
        new THREE.CylinderGeometry(3.9, 3.9, 1.00, 24),
        new THREE.MeshPhysicalMaterial({ color: 0x38bdf8, roughness: 0.06, clearcoat: 1.0 })
      );
      fWater.position.y = 0.50;
      garden.add(fWater);
      world.add(garden);
    }
  }

  // 9d. LA RASCASSE CORNER CAFÉ PAVILION (s = 2950 m, outside left harbor side!)
  {
    const spR = track.sampleSmoothAtS(2950);
    const rOff = -(spR.hw + streetPad + 7.4);
    const rx = spR.x + spR.rx * rOff;
    const rz = spR.z + spR.rz * rOff;
    if (isClearOfTrackAndPit(track, pitCfg, rx, rz, 5.2, spR.y - 2, spR.y + 10, 1.3)) {
      const cafe = new THREE.Group();
      cafe.position.set(rx, spR.y - 0.3, rz);
      cafe.rotation.y = Math.atan2(spR.fx, spR.fz);
      const base = new THREE.Mesh(new THREE.BoxGeometry(9.0, 5.4, 16.0), new THREE.MeshStandardMaterial({ color: 0xf4e8d2, roughness: 0.72 }));
      base.position.y = 2.7;
      cafe.add(base);
      const awning = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.58, 17.6), redAwningMat);
      awning.position.y = 5.55;
      cafe.add(awning);
      const glow = new THREE.Mesh(new THREE.BoxGeometry(9.12, 2.2, 13.2), warmGlowMat);
      glow.position.y = 2.2;
      cafe.add(glow);
      world.add(cafe);
    }
  }

  // 9e. LE ROCHER (THE ROCK OF MONACO — textured limestone cliff massif, cypress canopy & Palais Princier ramparts!)
  {
    const rock = new THREE.Group();
    rock.position.set(-300, 0, 655); // right behind La Rascasse, as in life
    rock.scale.set(0.62, 1, 0.62);
    const cliffMat = new THREE.MeshStandardMaterial({ map: cliffTex, roughness: 0.94 });
    // Sculpted multi-crag Mediterranean limestone headland (true ~62m Rock of Monaco elevation!)
    const crags = [
      [0, 28, 0, 140, 195, 58, 1.35, 0.95],
      [-95, 22, -45, 95, 130, 48, 1.15, 1.0],
      [98, 21, -32, 88, 125, 45, 1.2, 0.9],
      [22, 31, 48, 110, 148, 62, 1.25, 0.85],
    ];
    for (const [cx, cy, cz, rt, rb, ch, sx, sz] of crags) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, ch, 14), cliffMat);
      m.position.set(cx, cy, cz);
      m.scale.set(sx, 1.0, sz);
      rock.add(m);
    }
    // Crenelated medieval limestone fortress rampart wall crowning the Rock
    const rampart = new THREE.Mesh(new THREE.BoxGeometry(176, 9.5, 62), limestoneMat);
    rampart.position.set(6, 58, -18);
    rampart.rotation.y = 0.25;
    rock.add(rampart);
    // Palais Princier de Monaco cream palace wings + towers + terracotta roofs
    const palaceMat = new THREE.MeshStandardMaterial({ color: 0xefdcb8, roughness: 0.8 });
    const palace = new THREE.Mesh(new THREE.BoxGeometry(104, 13, 42), palaceMat);
    palace.position.set(10, 66.5, -14);
    palace.rotation.y = 0.25;
    rock.add(palace);
    const pRoof = new THREE.Mesh(new THREE.BoxGeometry(108, 2.2, 46), terracottaMat);
    pRoof.position.set(10, 74, -14);
    pRoof.rotation.y = 0.25;
    rock.add(pRoof);
    for (const [tx, tz, th] of [[-44, -22, 18], [56, -8, 17], [-82, -16, 13], [92, 4, 12]]) {
      const tw = new THREE.Mesh(new THREE.BoxGeometry(18, th, 18), palaceMat);
      tw.position.set(tx, 61 + th * 0.5, tz);
      tw.rotation.y = 0.25;
      rock.add(tw);
      const tr = new THREE.Mesh(new THREE.BoxGeometry(19.5, 2.0, 19.5), terracottaMat);
      tr.position.set(tx, 61 + th + 0.9, tz);
      tr.rotation.y = 0.25;
      rock.add(tr);
    }
    world.add(rock);
  }

  yield;
  // =========================================================================
  // 10. THE TOWN
  //     First the streets, stretch by stretch as seen from the cockpit, then the city climbing the hill behind.
  // =========================================================================
  const rng = mulberry32(192908);
  const corners = (b) => {
    const l = Math.hypot(b.nx, b.nz), nx = b.nx / l, nz = b.nz / l;
    return { nx, nz, pts: [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, f]) => [b.x - nz * a * b.w / 2 + nx * f * b.d / 2, b.z + nx * a * b.w / 2 + nz * f * b.d / 2]) };
  };
  /** Do two footprints overlap? (separating axes) */
  const overlaps = (A, B, slack = 0.3) => {
    for (const q of [A, B]) {
      for (const [ax, az] of [[q.nx, q.nz], [-q.nz, q.nx]]) {
        let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
        for (const [x, z] of A.pts) { const v = x * ax + z * az; a0 = Math.min(a0, v); a1 = Math.max(a1, v); }
        for (const [x, z] of B.pts) { const v = x * ax + z * az; b0 = Math.min(b0, v); b1 = Math.max(b1, v); }
        if (a1 < b0 + slack || b1 < a0 + slack) return false;
      }
    }
    return true;
  };
  const tvSpots = (track.tvCameras || []).map((c) => {
    const p = track.sampleSmoothAtS(c.s);
    return [p.x + p.rx * c.lat, p.z + p.rz * c.lat];
  });
  const free = (b, foot) => {
    const reach = Math.hypot(b.w, b.d) / 2;
    for (const [x, z] of tvSpots) if (Math.hypot(x - b.x, z - b.z) < reach + 3) return false;
    for (const o of placed) {
      if (Math.hypot(o.x - b.x, o.z - b.z) > o.reach + reach) continue;
      if (overlaps(foot, o.foot)) return false;
    }
    return true;
  };
  const claim = (b, foot) => placed.push({ x: b.x, z: b.z, reach: Math.hypot(b.w, b.d) / 2, foot });
  const lowestGround = (foot) => Math.min(...foot.pts.map(([x, z]) => track.sampleTerrainElevation(x, z)));
  const pick = (a) => a[Math.floor(rng() * a.length)];
  {
    const c = track.sampleSmoothAtS(921);
    const off = -(c.hw + streetPad + 18.2);
    const casino = { x: c.x + c.rx * off, z: c.z + c.rz * off, nx: c.rx, nz: c.rz, w: 58, d: 24 };
    claim(casino, corners(casino));
    const a = track.sampleSmoothAtS(180), q = track.sampleSmoothAtS(217);
    const chapel = { x: q.x - q.rx * 16.5 + q.fx * 11.5, z: q.z - q.rz * 16.5 + q.fz * 11.5, nx: -a.fx, nz: -a.fz, w: 16, d: 22 };
    claim(chapel, corners(chapel));
  }

  // [side, from, to, gap behind the barrier, storeys, styles, width, depth, options]
  const M = 'modern', B = 'belle', G = 'grand', K = 'block', O = 'office';
  const streets = [
    [-1, 3092, 3462, 3.2, [7, 9], [M, B, M, K], [17, 25], 14],
    [-1, 3464, 3530, 14.5, [7, 9], [M, B], [17, 24], 14],
    [-1, 273, 467, 2.2, [5, 7], [B, B, K, B], [15, 22], 12],
    [-1, 467, 637, 2.2, [5, 7], [B, G, B, M], [16, 24], 13],
    [-1, 637, 861, 2.6, [4, 5], [G, G, B], [24, 32], 15],
    [1, 710, 857, 8.5, [5, 6], [B, G], [18, 26], 14],
    [1, 869, 973, 31, [5, 6], [G, B], [20, 28], 14],
    [-1, 976, 1120, 2.4, [6, 8], [M, B, M], [16, 24], 14],
    [1, 978, 1102, 7.0, [5, 8], [M, K, B], [18, 26], 14],
    [-1, 1120, 1244, 5.5, [7, 10], [M, M, K], [18, 26], 15],
    [1, 1238, 1375, 4.2, [7, 8], [M], [13, 15], 15], // the big hotel round the hairpin
    [-1, 1356, 1432, 4.0, [5, 7], [M, K], [15, 22], 13],
    [1, 1413, 1564, 3.4, [5, 8], [M, B, K], [16, 24], 13],
    [-1, 3006, 3091, 3.4, [5, 7], [B, M, B], [15, 20], 12, true], // built out over the water's edge
    [1, 1976, 2200, 3.0, [4, 6], [M, B, K], [18, 26], 12],
    [1, 2204, 2363, 13.5, [3, 4], [B, M, K], [18, 26], 11],
    [1, 2363, 2424, 3.2, [4, 6], [M], [14, 20], 12],
    [1, 2424, 2532, 14.0, [4, 5], [M, K], [18, 24], 11],
    [1, 2532, 2627, 3.2, [4, 5], [M, M, B], [14, 20], 11],
    [1, 2715, 2785, 3.2, [3, 4], [M], [14, 18], 9],
    [1, 2910, 3080, 3.4, [3, 4], [B, M], [12, 16], 9],
  ];
  for (const [side, from, to, gap, storeys, styles, widths, depth, shore] of streets) {
    yield;
    for (let s = from; s < to;) {
      const w = widths[0] + rng() * (widths[1] - widths[0]);
      const style = pick(styles);
      const floors = storeys[0] + Math.floor(rng() * (storeys[1] - storeys[0] + 1));
      let used = 5;
      for (const [ww, dd] of [[w, depth], [w * 0.8, depth * 0.75], [11, 7.5]]) {
        const sm = wrapS(s + ww / 2, totalLen);
        const sp = track.sampleSmoothAtS(sm);
        const wall = sampleMonacoWallPoint(track, sm, side) || { x: sp.x + sp.rx * side * (sp.hw + streetPad), z: sp.z + sp.rz * side * (sp.hw + streetPad), rx: sp.rx, rz: sp.rz };
        const b = { x: wall.x + wall.rx * side * (gap + dd / 2), z: wall.z + wall.rz * side * (gap + dd / 2), nx: -wall.rx * side, nz: -wall.rz * side, w: ww, d: dd };
        if (!shore && isInHarborOrSea(b.x, b.z, 3)) continue;
        const yaw = Math.atan2(sp.fx, sp.fz);
        const top = sp.y + 4 + floors * 3.6 + 4;
        const foot = corners(b);
        const y0 = Math.min(sp.y - 2.5, lowestGround(foot) - 1.5); // the walls may reach down to a lower street
        if (!isBoxClearOfTrackAndPit(track, pitCfg, b.x, b.z, dd * 0.5, ww * 0.5, yaw, y0 + 1.5, top, 0.35)) continue;
        if (!free(b, foot)) continue;
        claim(b, foot);
        city.building({ ...b, street: sp.y - 0.1, y0, floors, style, detail: 2, shops: gap < 8 });
        used = ww + (rng() < 0.12 ? 5 : 0.25);
        break;
      }
      s += used;
    }
  }

  // The city on the hill: streets run across the slope and balconies look at the sea
  // Asking for the ground height walks the whole lap, so the hill reads it from a 36 m grid filled in as it goes.
  const gridHeights = new Map();
  const node = (i, k) => {
    const key = i * 4096 + k;
    let y = gridHeights.get(key);
    if (y === undefined) gridHeights.set(key, y = track.sampleTerrainElevation(i * 36, k * 36));
    return y;
  };
  const hillAt = (x, z) => {
    const i = Math.floor(x / 36), k = Math.floor(z / 36), u = x / 36 - i, v = z / 36 - k;
    return (node(i, k) * (1 - u) + node(i + 1, k) * u) * (1 - v) + (node(i, k + 1) * (1 - u) + node(i + 1, k + 1) * u) * v;
  };
  const hillCount = IS_PHONE ? 460 : 1150;
  for (let i = 0, n = 0; i < 12000 && n < hillCount; i++) {
    if (i % 60 === 59) yield;
    const near = i % 3 !== 0;
    const west = i % 4 === 1; // the slope straight behind the start, in view for a third of the lap
    const x = west ? -800 + rng() * 420 : near ? -760 + rng() * 1130 : -1380 + rng() * 1800;
    const z = west ? -260 + rng() * 700 : near ? -860 + rng() * 1150 : -1420 + rng() * 1900;
    if (isInHarborOrSea(x, z, 16)) continue;
    if (placed.some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < 121)) continue; // somebody lives here already
    const ground = hillAt(x, z);
    if (ground < 5.5 || ground > 235) continue;
    let minD2 = Infinity;
    for (let k = 0; k < track.count; k += 4) {
      const p = track.points[k];
      minD2 = Math.min(minD2, (x - p.x) ** 2 + (z - p.z) ** 2);
    }
    const dist = Math.sqrt(minD2);
    if (rng() < (ground - 130) / 120) continue; // thins out up the mountain
    // Downhill direction, which is where the fronts look
    const gx = hillAt(x - 14, z) - hillAt(x + 14, z);
    const gz = hillAt(x, z - 14) - hillAt(x, z + 14);
    const steep = Math.hypot(gx, gz);
    const face = steep > 1.2 ? Math.atan2(gx, gz) : Math.atan2(0.75, 0.66);
    const a = Math.round((face + (rng() - 0.5) * 0.3) / 0.2) * 0.2;
    const r = rng();
    const tower = r < 0.2 && dist > 90;
    const style = tower ? pick([M, K, O]) : pick([B, B, M, K, M]);
    const floors = tower ? 10 + Math.floor(rng() * 9) : dist < 90 ? 4 + Math.floor(rng() * 4) : 4 + Math.floor(rng() * 6);
    const b = { x, z, nx: Math.sin(a), nz: Math.cos(a), w: tower ? 18 + rng() * 10 : 18 + rng() * 22, d: tower ? 15 + rng() * 5 : 12 + rng() * 4 };
    const h = floors * 3.3 + 8;
    if (dist < 90 && !isClearOfTrackAndPit(track, pitCfg, x, z, Math.hypot(b.w, b.d) * 0.5, ground - 4, ground + h, 3)) continue;
    const foot = corners(b);
    if (!free(b, foot)) continue;
    claim(b, foot);
    const feet = foot.pts.map(([px, pz]) => hillAt(px, pz));
    city.building({ ...b, street: Math.max(...feet) - 0.5, y0: Math.min(...feet) - 7, floors, style, detail: dist < 130 && style === M && !IS_PHONE ? 1 : 0 });
    n++;
  }

  yield;
  // Trees where the onboard shows them
  const plant = (kind, s, side, off, size = 1) => {
    const sm = wrapS(s, totalLen);
    const sp = track.sampleSmoothAtS(sm);
    off = Math.max(off, kind === 'cypress' ? 1 : 2.7 * size - 0.9); // crowns stay behind the fence
    const x = sp.x + sp.rx * side * (sp.hw + streetPad + off), z = sp.z + sp.rz * side * (sp.hw + streetPad + off);
    if (isInHarborOrSea(x, z, 1.5) || sampleMonacoWallPoint(track, sm, side)) return;
    if (!isClearOfTrackAndPit(track, pitCfg, x, z, (kind === 'cypress' ? 1 : 2.7 * size) - 1.1, sp.y, sp.y + 9, 0)) return;
    if ((track.tvCameras || []).some((c, i) => Math.sign(c.lat) === side && Math.hypot(tvSpots[i][0] - x, tvSpots[i][1] - z) < 62)) return; // keep the replay cameras' view open
    const t = { x, z, nx: 0, nz: 1, w: 1.6, d: 1.6 };
    if (!free({ ...t, w: 0.1, d: 0.1 }, corners(t))) return;
    treeSpots.push({ x, y: Math.max(track.sampleTerrainElevation(x, z), sp.y - 1.2) - 0.2, z, kind, size });
  };
  const avenue = (kind, side, from, to, step, off, size = 1) => {
    for (let s = from; s < to; s += step * (0.8 + rng() * 0.4)) plant(kind, s, side, off + (rng() - 0.5) * 0.8, size * (0.85 + rng() * 0.3));
  };
  avenue('round', -1, 3100, 3365, 24, 1.9, 0.62);
  avenue('pine', 1, 310, 690, 27, 2.4, 0.72);
  avenue('round', 1, 712, 872, 10, 4.6, 1.05);
  avenue('pine', 1, 882, 972, 11, 8, 1.15);
  avenue('round', 1, 882, 972, 9, 24, 1.2);
  avenue('round', 1, 980, 1104, 9, 4.2, 1.1);
  yield;
  avenue('cypress', 1, 1112, 1255, 7, 4.6, 1.1);
  avenue('round', 1, 1118, 1250, 10, 9, 1.2);
  avenue('pine', -1, 1126, 1262, 18, 3.2, 0.9);
  avenue('cypress', -1, 1268, 1346, 6, 4.0, 1);
  avenue('round', -1, 1270, 1346, 8, 8, 1.1);
  avenue('pine', 1, 1362, 1480, 13, 2.6, 0.8);
  avenue('pine', 1, 2374, 2440, 12, 2.6, 0.85);
  avenue('pine', 1, 2536, 2628, 22, 2.6, 0.8);
  avenue('round', 1, 2905, 3075, 12, 1.9, 0.8);

  // The climb from Sainte-Dévote looks down over the harbour: only a low stone parapet on that side
  for (const [side, from, to] of [[1, 290, 704], [-1, 1424, 1566]]) {
    let prev = null;
    for (let s = from; s <= to; s += 4) {
      const sp = track.sampleSmoothAtS(s), off = side * (sp.hw + streetPad + 1.3);
      const q = [sp.x + sp.rx * off, sp.z + sp.rz * off, sp.y - 0.2];
      if (prev) city.lowWall(prev[0], prev[1], q[0], q[1], prev[2], q[2], 1.25);
      prev = q;
    }
  }

  yield;
  // =========================================================================
  // 11. SCULPTED ARCHED FEATHERED DATE PALMS (10 curved pinnate fronds/crown!) & GLOBE LAMPS
  // =========================================================================
  const palmSpots = [];
  for (let s = 1991; s <= 2930; s += 26) {
    if (s >= 2611 && s <= 2697) continue;
    const sp = track.sampleSmoothAtS(s);
    const mPt = sampleMonacoWallPoint(track, s, -1);
    const px = mPt ? (mPt.x - mPt.rx * 4.4) : (sp.x - sp.rx * (sp.hw + streetPad + 4.4));
    const pz = mPt ? (mPt.z - mPt.rz * 4.4) : (sp.z - sp.rz * (sp.hw + streetPad + 4.4));
    const py = mPt ? mPt.y : sp.y;
    if (isClearOfTrackAndPit(track, pitCfg, px, pz, 1.5, py, py + 11, 1.2)) {
      palmSpots.push({ x: px, y: py - 0.1, z: pz, sc: 0.90 + rng() * 0.34, rot: rng() * Math.PI * 2 });
    }
  }
  for (const s of [1424, 1439, 1496, 1510, 1524, 1538]) {
    const sp = track.sampleSmoothAtS(s);
    for (const side of [-1, 1]) {
      const off = side * (sp.hw + streetPad + 3.6);
      const px = sp.x + sp.rx * off;
      const pz = sp.z + sp.rz * off;
      if (isInHarborOrSea(px, pz, 2)) continue;
      if (isClearOfTrackAndPit(track, pitCfg, px, pz, 1.2, sp.y, sp.y + 11, 0.85)) {
        palmSpots.push({ x: px, y: sp.y - 0.1, z: pz, sc: 0.84 + rng() * 0.36, rot: rng() * Math.PI * 2 });
      }
    }
  }
  {
    const spCas = track.sampleSmoothAtS(921);
    const gx = spCas.x + spCas.rx * (spCas.hw + streetPad + 14.5);
    const gz = spCas.z + spCas.rz * (spCas.hw + streetPad + 14.5);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const px = gx + Math.cos(a) * 7.6;
      const pz = gz + Math.sin(a) * 7.6;
      if (isClearOfTrackAndPit(track, pitCfg, px, pz, 1.2, spCas.y, spCas.y + 11, 0.9)) {
        palmSpots.push({ x: px, y: spCas.y + 0.15, z: pz, sc: 1.05, rot: a });
      }
    }
  }

  if (palmSpots.length) {
    const trunkMat = new THREE.MeshStandardMaterial({ map: createPalmTrunkTexture(), roughness: 0.92 });
    const frondMat = new THREE.MeshStandardMaterial({
      map: createPalmFrondTexture(),
      alphaTest: 0.25,
      roughness: 0.68,
      side: THREE.DoubleSide,
    });
    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.32, 7.6, 7);
    const frondGeo = createArchedPalmFrondGeometry();
    const planterGeo = new THREE.CylinderGeometry(0.88, 0.72, 0.56, 10);

    const frondsPerCrown = 10;
    const pTrunks = new THREE.InstancedMesh(trunkGeo, trunkMat, palmSpots.length);
    const pPlanters = new THREE.InstancedMesh(planterGeo, whiteTrimMat, palmSpots.length);
    const pFronds = new THREE.InstancedMesh(frondGeo, frondMat, palmSpots.length * frondsPerCrown);

    palmSpots.forEach((p, i) => {
      tmpObj.position.set(p.x, p.y + 0.28, p.z);
      tmpObj.rotation.set(0, p.rot, 0);
      tmpObj.scale.setScalar(1.0);
      tmpObj.updateMatrix();
      pPlanters.setMatrixAt(i, tmpObj.matrix);

      tmpObj.position.set(p.x, p.y + 3.8 * p.sc, p.z);
      tmpObj.rotation.set(0.05 * Math.sin(p.rot), p.rot, 0.05 * Math.cos(p.rot));
      tmpObj.scale.setScalar(p.sc);
      tmpObj.updateMatrix();
      pTrunks.setMatrixAt(i, tmpObj.matrix);

      for (let f = 0; f < frondsPerCrown; f++) {
        const tier = f < 5 ? 0 : 1;
        const fa = p.rot + ((f % 5) / 5) * Math.PI * 2 + tier * 0.62;
        tmpObj.position.set(p.x, p.y + (tier === 0 ? 7.38 : 7.62) * p.sc, p.z);
        tmpObj.rotation.set(tier === 0 ? 0.16 : -0.22, fa, 0, 'YXZ');
        tmpObj.scale.setScalar(p.sc * (tier === 0 ? 1.05 : 0.86));
        tmpObj.updateMatrix();
        pFronds.setMatrixAt(i * frondsPerCrown + f, tmpObj.matrix);
      }
    });
    world.add(pPlanters, pTrunks, pFronds);
  }

  // Wrought-iron Monte-Carlo boulevard street lamps with warm glowing globe lanterns
  const lampSpots = [];
  for (let s = 40; s < totalLen; s += 40) {
    if (s >= tunStart - 15 && s <= tunEnd + 15) continue;
    const sp = track.sampleSmoothAtS(s);
    const side = (s >= 1976 && s <= 2943) ? -1 : ((Math.round(s / 40) % 2 === 0) ? -1 : 1);
    if (side === pitCfg.side && isInPitWrapSpan(s, pitCfg.ribbonStartS - 18, pitCfg.exitRibbonEndS + 18)) continue;
    const mPt = sampleMonacoWallPoint(track, s, side);
    const lx = mPt ? (mPt.x + mPt.rx * side * 1.55) : (sp.x + sp.rx * side * (sp.hw + streetPad + 1.45));
    const lz = mPt ? (mPt.z + mPt.rz * side * 1.55) : (sp.z + sp.rz * side * (sp.hw + streetPad + 1.45));
    lampSpots.push({ x: lx, y: mPt ? mPt.y : sp.y, z: lz });
  }
  if (lampSpots.length) {
    const poleInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.055, 0.09, 5.4, 6), ironMat, lampSpots.length);
    const globeInst = new THREE.InstancedMesh(new THREE.SphereGeometry(0.24, 8, 6), warmGlowMat, lampSpots.length);
    lampSpots.forEach((l, i) => {
      tmpObj.position.set(l.x, l.y + 2.7, l.z);
      tmpObj.rotation.set(0, 0, 0);
      tmpObj.scale.set(1, 1, 1);
      tmpObj.updateMatrix();
      poleInst.setMatrixAt(i, tmpObj.matrix);

      tmpObj.position.set(l.x, l.y + 5.52, l.z);
      tmpObj.updateMatrix();
      globeInst.setMatrixAt(i, tmpObj.matrix);
    });
    world.add(poleInst, globeInst);
  }

  // Marshals at their posts, and people along the parapets
  const people = [];
  const stand = (s, side, off, marshal) => {
    const sm = wrapS(s, totalLen);
    const sp = track.sampleSmoothAtS(sm);
    const wall = sampleMonacoWallPoint(track, sm, side) || { x: sp.x + sp.rx * side * (sp.hw + streetPad), z: sp.z + sp.rz * side * (sp.hw + streetPad), rx: sp.rx, rz: sp.rz };
    const x = wall.x + wall.rx * side * off, z = wall.z + wall.rz * side * off;
    const t = { x, z, nx: 0, nz: 1, w: 0.1, d: 0.1 };
    if (!free(t, corners(t)) || isInPitWrapSpan(sm, pitCfg.ribbonStartS - 10, pitCfg.exitRibbonEndS + 10) && side === pitCfg.side) return;
    people.push({ x, y: sp.y - 0.1, z, yaw: Math.atan2(-wall.rx * side, -wall.rz * side), marshal });
  };
  for (const [s, side] of [[60, -1], [208, -1], [259, -1], [327, 1], [517, 1], [698, 1], [740, 1], [857, -1], [873, 1], [963, 1], [1088, 1], [1133, -1], [1168, -1], [1244, 1], [1292, 1], [1330, 1], [1387, -1], [1448, -1], [1486, -1], [1541, -1], [2047, 1], [2117, 1], [2177, 1], [2381, 1], [2434, 1], [2559, -1], [2611, 1], [2705, -1], [2770, 1], [2934, -1], [2961, -1], [3029, -1], [3064, -1], [3240, -1]]) {
    for (let k = 0; k < 2 + Math.floor(rng() * 3); k++) stand(s + k * 1.1, side, 0.95 + rng() * 0.6, true);
  }
  for (const [side, from, to, step] of [[1, 297, 702, 1.5], [1, 873, 972, 1.0], [-1, 2230, 2520, 2.2], [-1, 2640, 2920, 2.2], [-1, 1424, 1560, 2.6]]) {
    for (let s = from; s < to; s += step * (0.4 + rng() * 1.3)) stand(s, side, side > 0 && s < 710 ? 0.75 + rng() * 0.2 : 1.2 + rng() * 2.4, false);
  }
  buildMonacoPeople(world, people);

  world.add(buildMonacoStreetPaint(track));
  buildMonacoTrees(world, treeSpots);
  city.addTo(world);
}
