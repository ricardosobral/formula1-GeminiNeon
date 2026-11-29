import * as THREE from 'three';
import { resolvePitConfig, isInPitWrapSpan } from '../track/pitLanePath.js';
import {
  MONACO_CHICANE_S0,
  MONACO_CHICANE_S1,
  sampleMonacoWallPoint,
  isInsideMonacoChicanePlaza,
} from '../track/monacoChicane.js';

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

/**
 * Authentic F1 2026 Monaco GP continuous triple-rail galvanized Armco + flush curved trackside sponsor atlas!
 * IMPORTANT: `buildBarrierWall` maps `v = 0` to TOP (`p1`) and `v = 1` to BOTTOM (`p0`).
 * Setting `flipY = false` maps canvas `y = 0` directly to TOP (`v = 0`) and `y = height` to BOTTOM (`v = 1`),
 * keeping the red/white/blue ACM top rail cap on TOP, concrete plinth on the FLOOR, and sponsor text right-side-up!
 */
export function createMonacoArmcoTexture() {
  const W = 2048;
  const H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');

  // 1. Top steel rail lip + Principality of Monaco alternating Crimson / White / Cobalt safety cap (y = 0..26)
  const capSeg = 128;
  const capCols = ['#ce1126', '#f4f6f9', '#0b4ea2', '#f4f6f9'];
  for (let i = 0; i < W / capSeg; i++) {
    g.fillStyle = capCols[i % 4];
    g.fillRect(i * capSeg, 0, capSeg, 24);
  }
  g.fillStyle = '#18202c';
  g.fillRect(0, 24, W, 4);

  // 2. Triple corrugated galvanized steel Armco base across full width (y = 28..208)
  const armGrad = g.createLinearGradient(0, 28, 0, 208);
  armGrad.addColorStop(0.00, '#c8d0da');
  armGrad.addColorStop(0.11, '#798390');
  armGrad.addColorStop(0.22, '#dce2ea');
  armGrad.addColorStop(0.36, '#6d7785');
  armGrad.addColorStop(0.50, '#d5dce6');
  armGrad.addColorStop(0.65, '#687280');
  armGrad.addColorStop(0.80, '#d0d8e2');
  armGrad.addColorStop(0.94, '#6b7480');
  armGrad.addColorStop(1.00, '#9ba4b0');
  g.fillStyle = armGrad;
  g.fillRect(0, 28, W, 180);

  // Bolted galvanized steel splice seams every 64 px
  for (let x = 0; x < W; x += 64) {
    g.fillStyle = 'rgba(26,32,42,0.52)';
    g.fillRect(x, 28, 3, 180);
    g.fillStyle = 'rgba(255,255,255,0.40)';
    g.fillRect(x + 3, 28, 1.5, 180);
  }

  // 3. Flush-mounted F1 2026 Monaco GP barrier sponsor panels (alternating with bare corrugated steel Armco sections!)
  //    8 slots x 256 px = 2048 px (~45 m real-world repeat cycle along the extruded wall!)
  const panels = [
    { kind: 'board', bg: '#0c1626', accent: '#ce1126', text: 'ACM • MONACO', sub: 'GRAND PRIX DE MONACO', fg: '#f8fafc' },
    { kind: 'board', bg: '#006341', accent: '#f0b90b', text: 'ARAMCO', sub: 'ENERGY • F1 PARTNER', fg: '#f8fafc' },
    { kind: 'armco' },
    { kind: 'board', bg: '#151518', accent: '#ffd000', text: 'PIRELLI', sub: 'P ZERO • MONTE-CARLO', fg: '#ffd000' },
    { kind: 'board', bg: '#b91c1c', accent: '#f8fafc', text: 'TAG HEUER', sub: 'OFFICIAL TIMEKEEPER', fg: '#f8fafc' },
    { kind: 'board', bg: '#0a4d2c', accent: '#ef4444', text: 'HEINEKEN 0.0', sub: 'WHEN YOU DRIVE NEVER DRINK', fg: '#f8fafc' },
    { kind: 'armco' },
    { kind: 'board', bg: '#0b2545', accent: '#38bdf8', text: 'MSC CRUISES', sub: 'PORT HERCULE • 2026', fg: '#f8fafc' },
  ];
  const slotW = W / panels.length;
  panels.forEach((p, idx) => {
    if (p.kind !== 'board') return;
    const x0 = idx * slotW + 5;
    const pw = slotW - 10;
    const y0 = 38;
    const ph = 158;
    // Aluminum trim bezel
    g.fillStyle = '#1f2937';
    g.fillRect(x0 - 2, y0 - 2, pw + 4, ph + 4);
    g.fillStyle = p.bg;
    g.fillRect(x0, y0, pw, ph);
    // Accent racing bars top & bottom
    g.fillStyle = p.accent;
    g.fillRect(x0, y0, pw, 12);
    g.fillRect(x0, y0 + ph - 10, pw, 10);
    // Diagonal graphic highlight wedge
    g.fillStyle = 'rgba(255,255,255,0.06)';
    g.beginPath();
    g.moveTo(x0, y0 + ph);
    g.lineTo(x0 + 54, y0);
    g.lineTo(x0 + 96, y0);
    g.lineTo(x0 + 42, y0 + ph);
    g.closePath();
    g.fill();
    // Main sponsor title & micro-subtitle
    g.fillStyle = p.fg;
    g.font = '900 italic 31px -apple-system, BlinkMacSystemFont, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(p.text, x0 + pw * 0.5, y0 + ph * 0.44, pw - 18);
    g.fillStyle = 'rgba(241,245,249,0.78)';
    g.font = '700 13px -apple-system, BlinkMacSystemFont, sans-serif';
    g.fillText(p.sub, x0 + pw * 0.5, y0 + ph * 0.74, pw - 18);
    // Subtle vertical panel seam lines
    g.fillStyle = 'rgba(0,0,0,0.22)';
    g.fillRect(x0 + pw * 0.5, y0, 1.5, ph);
  });

  // 4. Lower weathered concrete Jersey plinth base (y = 208..256)
  const baseGrad = g.createLinearGradient(0, 208, 0, H);
  baseGrad.addColorStop(0.0, '#6e747d');
  baseGrad.addColorStop(0.35, '#595f68');
  baseGrad.addColorStop(1.0, '#3e434a');
  g.fillStyle = baseGrad;
  g.fillRect(0, 208, W, H - 208);

  // Subtle horizontal black rubber tire-graze scuff marks along barrier wall face
  const rng = mulberry32(192911);
  for (let i = 0; i < 65; i++) {
    const sx = rng() * W;
    const sy = 152 + rng() * 68;
    const sw = 18 + rng() * 90;
    const sh = 3 + rng() * 11;
    g.fillStyle = `rgba(18,20,24,${(0.07 + rng() * 0.16).toFixed(2)})`;
    g.fillRect(sx, sy, sw, sh);
  }

  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 8;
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
export function buildMonacoCatchFences(world, track, getLeftOff, getRightOff, tunStart = 1574, tunEnd = 1976) {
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

/** Procedural vertical ribbed acoustic concrete texture for Tunnel Louis II interior cliffside wall. */
function createTunnelWallTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const g = c.getContext('2d');

  // Dark acoustic charcoal-gray concrete panels
  g.fillStyle = '#333b45';
  g.fillRect(0, 0, 1024, 256);

  // Subtle vertical ribbed concrete expansion slots
  for (let x = 0; x < 1024; x += 16) {
    g.fillStyle = x % 128 === 0 ? 'rgba(12,15,20,0.65)' : 'rgba(20,24,30,0.28)';
    g.fillRect(x, 0, x % 128 === 0 ? 4 : 2, 256);
    g.fillStyle = 'rgba(200,210,220,0.06)';
    g.fillRect(x + 2, 0, 2, 256);
  }
  // Upper dark soot/ventilation band
  const topGrad = g.createLinearGradient(0, 0, 0, 68);
  topGrad.addColorStop(0, 'rgba(14,17,22,0.72)');
  topGrad.addColorStop(1, 'rgba(14,17,22,0)');
  g.fillStyle = topGrad;
  g.fillRect(0, 0, 1024, 68);

  // Lower angled concrete Jersey safety wall plinth (y = 188..256)
  g.fillStyle = '#535b66';
  g.fillRect(0, 188, 1024, 68);
  g.fillStyle = '#1f252d';
  g.fillRect(0, 186, 1024, 4);
  // Continuous luminous amber reflective tunnel strip!
  g.fillStyle = '#f59e0b';
  g.fillRect(0, 174, 1024, 7);

  // Illuminated tunnel banners + glowing green emergency SORTIE / EXIT sign
  const banners = [
    { x: 64, w: 320, bg: '#0c2340', fg: '#f8fafc', acc: '#ce1126', txt: 'MONTE-CARLO • TUNNEL' },
    { x: 544, w: 320, bg: '#0b4a2b', fg: '#f8fafc', acc: '#ef4444', txt: 'HEINEKEN 0.0 • MONACO' },
  ];
  for (const b of banners) {
    g.fillStyle = '#111827';
    g.fillRect(b.x - 3, 98, b.w + 6, 56);
    g.fillStyle = b.bg;
    g.fillRect(b.x, 101, b.w, 50);
    g.fillStyle = b.acc;
    g.fillRect(b.x, 101, b.w, 6);
    g.fillStyle = b.fg;
    g.font = '800 21px -apple-system, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(b.txt, b.x + b.w * 0.5, 129);
  }
  // Glowing green SOS / SORTIE niche sign
  g.fillStyle = '#059669';
  g.fillRect(436, 108, 60, 28);
  g.fillStyle = '#ecfdf5';
  g.font = '800 13px -apple-system, sans-serif';
  g.textAlign = 'center';
  g.fillText('EXIT →', 466, 123);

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
  g.fillStyle = '#8b8173';
  g.fillRect(0, 0, 512, 512);
  const rng = mulberry32(192977);
  const shades = ['#9d9384', '#7a7164', '#696157', '#aba08f', '#5d564d'];
  for (let i = 0; i < 420; i++) {
    g.fillStyle = shades[Math.floor(rng() * shades.length)];
    g.globalAlpha = 0.45 + rng() * 0.4;
    g.fillRect(rng() * 512, rng() * 512, 16 + rng() * 88, 8 + rng() * 34);
  }
  // Mediterranean cliffside dark-olive & cypress foliage bands clinging to rock ledges
  for (let i = 0; i < 160; i++) {
    g.fillStyle = i % 2 === 0 ? '#394f35' : '#4a6042';
    g.globalAlpha = 0.62;
    g.beginPath();
    g.ellipse(rng() * 512, rng() * 512, 14 + rng() * 44, 5 + rng() * 14, (rng() - 0.5) * 0.4, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1.0;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(6, 2);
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

/** Classic Belle Époque Monte-Carlo plaster facade with French shuttered windows, balconies & boutique arcades. */
function createBelleEpoqueFacadeTex() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#eeeae2';
  g.fillRect(0, 0, 512, 512);

  const rng = mulberry32(192903);
  for (let i = 0; i < 650; i++) {
    g.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(90,78,64,0.07)';
    g.fillRect(rng() * 512, rng() * 512, 8 + rng() * 24, 6 + rng() * 14);
  }

  const floorH = 64;
  for (let row = 0; row < 7; row++) {
    const y0 = row * floorH;
    g.fillStyle = '#dad2c4';
    g.fillRect(0, y0, 512, 6);
    g.fillStyle = 'rgba(55,46,38,0.22)';
    g.fillRect(0, y0 + 6, 512, 3);

    const cols = 6;
    const colW = 512 / cols;
    for (let col = 0; col < cols; col++) {
      const cx = col * colW + colW * 0.5;
      const winW = 30;
      const winH = 38;
      const wx = cx - winW * 0.5;
      const wy = y0 + 16;

      g.fillStyle = '#f8f5ef';
      g.fillRect(wx - 4, wy - 4, winW + 8, winH + 6);

      g.fillStyle = row % 2 === 0 ? '#6e8378' : '#7a6c5d';
      g.fillRect(wx - 11, wy, 7, winH);
      g.fillRect(wx + winW + 4, wy, 7, winH);

      const lit = rng() < 0.28;
      g.fillStyle = lit ? '#f6d58e' : '#2a3a4a';
      g.fillRect(wx, wy, winW, winH);
      if (!lit) {
        g.fillStyle = 'rgba(135,178,215,0.26)';
        g.fillRect(wx + 2, wy + 2, winW * 0.44, winH * 0.5);
      }
      g.fillStyle = '#e5dfd4';
      g.fillRect(cx - 1, wy, 2, winH);
      g.fillRect(wx, wy + winH * 0.45, winW, 2);

      g.fillStyle = '#262b33';
      g.fillRect(wx - 6, wy + winH - 12, winW + 12, 2.5);
      g.fillRect(wx - 6, wy + winH, winW + 12, 3.5);
      for (let bx = wx - 4; bx <= wx + winW + 4; bx += 5) {
        g.fillRect(bx, wy + winH - 12, 1.3, 12);
      }
    }
  }

  const gy = 7 * floorH;
  g.fillStyle = '#cfc6b8';
  g.fillRect(0, gy, 512, 64);
  for (let col = 0; col < 4; col++) {
    const ax = col * 128 + 16;
    g.fillStyle = '#242933';
    g.fillRect(ax, gy + 16, 96, 48);
    g.fillStyle = '#f3d085';
    g.globalAlpha = 0.72;
    g.fillRect(ax + 6, gy + 24, 84, 34);
    g.globalAlpha = 1.0;
    for (let sx = 0; sx < 96; sx += 12) {
      g.fillStyle = (sx / 12) % 2 === 0 ? '#b91c1c' : '#f8f5ef';
      g.fillRect(ax + sx, gy + 8, 12, 14);
    }
  }

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** Modern Monte-Carlo terraced sea-glass & travertine wraparound balcony high-rise facade texture. */
function createModernRivieraTowerTex() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#e8e4dc';
  g.fillRect(0, 0, 256, 512);

  for (let y = 0; y < 512; y += 32) {
    g.fillStyle = '#233b52';
    g.fillRect(0, y + 10, 256, 19);
    g.fillStyle = 'rgba(130, 196, 232, 0.34)';
    g.fillRect(0, y + 11, 256, 6);
    g.fillStyle = '#cbd5e1';
    for (let x = 0; x < 256; x += 32) g.fillRect(x, y + 10, 2, 19);
    g.fillStyle = '#f4f1ea';
    g.fillRect(0, y, 256, 10);
    g.fillStyle = 'rgba(40,48,58,0.22)';
    g.fillRect(0, y + 9, 256, 2);
  }

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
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
export function buildMonacoScenery(world, track, helpers) {
  const { buildTrackRibbon, buildBarrierWall, tex } = helpers;
  const pitCfg = resolvePitConfig(track);
  const streetPad = track.theme?.streetBarrierPad || 2.15;
  const totalLen = track.totalLength;
  const tmpObj = new THREE.Object3D();

  const belleTex = createBelleEpoqueFacadeTex();
  const modernTex = createModernRivieraTowerTex();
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
  const hedgeMat = new THREE.MeshStandardMaterial({ color: 0x2e5b34, roughness: 0.88 });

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
    for (const zs of [185, 282, 912, 976, 1362, 1515, 2905, 3076]) {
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
      [2088, 2144, -1, 3.8], // T10 inside left chevron island
      [2126, 2174,  1, 4.4], // T11 inside right / escape chevron island
      [2156, 2200, -1, 3.4], // Exit left chevron apron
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
      { start: 194,  end: 262,  side: -1, altBlue: false }, // Sainte-Dévote T1 outer wall
      { start: 1126, end: 1198, side: -1, altBlue: true  }, // Mirabeau Haute T5 outer
      { start: 1272, end: 1354, side:  1, altBlue: false }, // Fairmont Hairpin T6 outer
      { start: 1368, end: 1416, side: -1, altBlue: false }, // Mirabeau Bas T7 outer
      { start: 1442, end: 1504, side: -1, altBlue: true  }, // Portier T8 outer
      { start: 2088, end: 2178, side:  1, altBlue: false }, // Nouvelle Chicane T10-11 tunnel exit!
      { start: 2380, end: 2436, side:  1, altBlue: true  }, // Tabac T12 outer
      { start: 2536, end: 2616, side:  1, altBlue: false }, // Louis Chiron T13-14 outer
      { start: 2712, end: 2784, side: -1, altBlue: false }, // Piscine Chicane T15-16 harbor side
      { start: 2714, end: 2782, side:  1, altBlue: true  }, // Piscine Chicane T15-16 inland side
      { start: 2918, end: 2982, side: -1, altBlue: false }, // La Rascasse T17 outer
      { start: 3014, end: 3068, side: -1, altBlue: false }, // Antony Noghès T18-19 outer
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
  const getQuayW = (s) => (s >= 2585 && s <= 2725 ? 26.5 : 9.2);

  // Build quay deck starting cleanly OUTSIDE sampleMonacoWallPoint(-1) across the open Nouvelle Chicane!
  const quaySteps = 160;
  const qPos = new Float32Array((quaySteps + 1) * 2 * 3);
  const qUvs = new Float32Array((quaySteps + 1) * 2 * 2);
  const qIdx = [];
  for (let i = 0; i <= quaySteps; i++) {
    const frac = i / quaySteps;
    const s = 1990 + frac * (2945 - 1990);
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

  for (let s = 2005; s <= 2930; s += 16) {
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

    if (Math.round(s) % 32 === 5 && !(s >= 2610 && s <= 2700)) {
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

  const mhDownGeo = buildBarrierWall(track, 1110, 1255, 26, (sp) => sp.hw + streetPad + 0.9, 24.0, false);
  mhDownGeo.translate(0, -23.8, 0);
  world.add(new THREE.Mesh(mhDownGeo, limestoneMat));

  // Uphill continuous stone terrace walls + clipped Mediterranean cypress hedges + wrought-iron balustrades!
  const terraceWallGeo = new THREE.BoxGeometry(1.15, 3.1, 6.2);
  const terraceCapGeo = new THREE.BoxGeometry(1.38, 0.24, 6.3);
  const hedgeBlockGeo = new THREE.BoxGeometry(0.95, 1.35, 5.8);
  const tWallM = [], tCapM = [], tHedgeM = [];

  for (let s = 12; s < totalLen; s += 6.0) {
    if (s >= 1570 && s <= 1980) continue; // skip Tunnel Louis II
    const sp = track.sampleSmoothAtS(s);
    const yaw = Math.atan2(sp.fx, sp.fz);
    for (const side of [-1, 1]) {
      // Keep Port Hercule harbor open on left (-1) from Portier to Rascasse so yachts & sea shine!
      if (side === -1 && s >= 1510 && s <= 2965) continue;
      // Keep pit lane corridor open on right (+1)
      if (side === pitCfg.side && isInPitWrapSpan(s, pitCfg.ribbonStartS - 14, pitCfg.exitRibbonEndS + 14)) continue;
      // Keep grandstand sightlines open
      if (isInsideGrandstandSpan(s, side)) continue;
      // Keep Sainte-Dévote Chapel front vista open
      if (side === -1 && s >= 205 && s <= 248) continue;

      const mPt = sampleMonacoWallPoint(track, s, side);
      const wx = mPt ? (mPt.x + mPt.rx * side * 1.55) : (sp.x + sp.rx * side * (sp.hw + streetPad + 1.52));
      const wz = mPt ? (mPt.z + mPt.rz * side * 1.55) : (sp.z + sp.rz * side * (sp.hw + streetPad + 1.52));
      const wYaw = mPt ? Math.atan2(mPt.fx, mPt.fz) : yaw;
      if (isInHarborOrSea(wx, wz, 1.5)) continue;
      if (!isBoxClearOfTrackAndPit(track, pitCfg, wx, wz, 0.72, 3.18, wYaw, sp.y, sp.y + 5.8, 0.28)) continue;

      // Taller hillside retaining walls on uphill cliff sides (Beau Rivage left, Massenet left, Mirabeau right!)
      const isCliffSide = (side === -1 && s >= 285 && s <= 725) || (side === 1 && s >= 990 && s <= 1255);
      const wallScaleY = isCliffSide ? 1.85 : 0.78;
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

  // =========================================================================
  // 6. STADE NAUTIQUE RAINIER III — OLYMPIC SWIMMING POOL (s = 2655, left quay)
  // =========================================================================
  {
    const spPool = track.sampleSmoothAtS(2655);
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

  const quayYachtS = [2025, 2065, 2105, 2185, 2225, 2265, 2305, 2345, 2385, 2435, 2475, 2515, 2555, 2745, 2785, 2825, 2865, 2905];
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

  // =========================================================================
  // 8. F1 2026-GRADE TUNNEL LOUIS II (s = 1580..1970 m, ZERO catchfence inside!)
  // =========================================================================
  const tunStart = 1580;
  const tunEnd = 1970;
  const tunSteps = 60;
  const tunH = 6.55;
  const tunWallTex = createTunnelWallTexture();
  const tunWallMat = new THREE.MeshStandardMaterial({
    map: tunWallTex,
    emissive: 0x161c24,
    emissiveIntensity: 0.45,
    roughness: 0.82,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });
  const tunRoofMat = new THREE.MeshStandardMaterial({
    color: 0x262c34,
    emissive: 0x101318,
    emissiveIntensity: 0.55,
    roughness: 0.90,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const tunExtMat = new THREE.MeshStandardMaterial({ map: stoneWallTex, color: 0xd0c6b5, roughness: 0.82, metalness: 0.03 });
  const tunLedMat = new THREE.MeshBasicMaterial({ color: 0xffe6b3, side: THREE.DoubleSide });
  const tunChevMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide });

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
  for (const lx of [-2.25, 2.25]) {
    const ledGeo = buildTrackRibbon(
      track, tunStart + 5, tunEnd - 5, tunSteps,
      () => [lx - 0.18, lx + 0.18],
      () => [tunH - 0.08, tunH - 0.08],
      0.1,
      false
    );
    world.add(new THREE.Mesh(ledGeo, tunLedMat));
  }

  // Transverse reinforced-concrete ceiling ribs + suspended turbine ventilation fans + seaside limestone arcade pillars!
  const pillarGeo = new THREE.BoxGeometry(1.18, tunH, 1.55);
  const ribGeo = new THREE.BoxGeometry(16.0, 0.42, 0.72);
  const fanGeo = new THREE.CylinderGeometry(0.42, 0.42, 2.35, 10);
  fanGeo.rotateX(Math.PI * 0.5);
  const chevGeo = new THREE.BoxGeometry(0.10, 0.55, 0.85);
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
      const pil = new THREE.Mesh(pillarGeo, tunExtMat);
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
    if (i % 3 === 1) {
      const cOff = sp.hw + 2.22;
      const ch = new THREE.Mesh(chevGeo, tunChevMat);
      ch.position.set(sp.x + sp.rx * cOff, sp.y + 1.92, sp.z + sp.rz * cOff);
      ch.rotation.y = ry;
      world.add(ch);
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

  // Luxury terraced Riviera hotel blocks perched above the Tunnel Louis II roof slab (authentic 3-5 story height!)
  const modernMat = new THREE.MeshStandardMaterial({ map: modernTex, roughness: 0.56, metalness: 0.14 });
  for (let s = tunStart + 26; s <= tunEnd - 26; s += 36) {
    const sp = track.sampleSmoothAtS(s);
    const h = 10 + ((s * 17) % 10);
    const off = sp.hw * 0.35 + 4.0;
    const bx = sp.x + sp.rx * off;
    const bz = sp.z + sp.rz * off;
    const blk = new THREE.Mesh(new THREE.BoxGeometry(16.5, h, 31.0), modernMat);
    blk.position.set(bx, sp.y + tunH + 1.35 + h * 0.5, bz);
    blk.rotation.y = Math.atan2(sp.fx, sp.fz);
    world.add(blk);
    const roofTrim = new THREE.Mesh(new THREE.BoxGeometry(17.1, 0.75, 31.6), whiteTrimMat);
    roofTrim.position.set(bx, sp.y + tunH + 1.35 + h + 0.35, bz);
    roofTrim.rotation.y = Math.atan2(sp.fx, sp.fz);
    world.add(roofTrim);
  }

  // =========================================================================
  // 9. SIGNATURE MONACO LANDMARKS (properly oriented to face oncoming drivers!)
  // =========================================================================

  // 9a. ÉGLISE SAINTE-DÉVOTE CHAPEL & MULTI-ARCH RAILWAY VIADUCT (facing straight down Boulevard Albert 1er!)
  {
    const spApproach = track.sampleSmoothAtS(180);
    const spSD = track.sampleSmoothAtS(218);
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
    const spCas = track.sampleSmoothAtS(925);
    const casOff = -(spCas.hw + streetPad + 18.2);
    const cx = spCas.x + spCas.rx * casOff;
    const cz = spCas.z + spCas.rz * casOff;
    if (isClearOfTrackAndPit(track, pitCfg, cx, cz, 12.2, spCas.y - 2, spCas.y + 26, 1.2)) {
      const casino = new THREE.Group();
      casino.position.set(cx, spCas.y - 0.6, cz);
      casino.rotation.y = Math.atan2(spCas.fx, spCas.fz);

      const porticoTex = createCasinoPorticoTexture();
      const porticoMat = new THREE.MeshStandardMaterial({ map: porticoTex, roughness: 0.62 });
      const casinoFacadeMat = new THREE.MeshStandardMaterial({ map: belleTex, color: 0xf7ecd4, roughness: 0.66 });
      const mainWing = new THREE.Mesh(new THREE.BoxGeometry(20.0, 13.2, 56.0), casinoFacadeMat);
      mainWing.position.y = 6.6;
      casino.add(mainWing);
      const cornice = new THREE.Mesh(new THREE.BoxGeometry(21.4, 0.95, 57.4), whiteTrimMat);
      cornice.position.y = 13.3;
      casino.add(cornice);

      // Textured Beaux-Arts projecting portico facing inward (-X = right toward track, staying behind Armco wall!)
      const portico = new THREE.Mesh(new THREE.BoxGeometry(4.8, 14.6, 23.0), porticoMat);
      portico.position.set(-10.8, 7.3, 0);
      casino.add(portico);
      const gable = new THREE.Mesh(new THREE.ConeGeometry(13.8, 3.6, 4), goldTrimMat);
      gable.rotation.y = Math.PI * 0.25;
      gable.scale.set(0.32, 1.0, 1.22);
      gable.position.set(-11.0, 16.3, 0);
      casino.add(gable);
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
        const turret = new THREE.Mesh(new THREE.BoxGeometry(9.8, 16.8, 9.8), casinoFacadeMat);
        turret.position.set(-5.8, 8.4, dz);
        casino.add(turret);
        const dome = new THREE.Mesh(new THREE.SphereGeometry(4.6, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), copperDomeMat);
        dome.position.set(-5.8, 16.6, dz);
        casino.add(dome);
        const spire = new THREE.Mesh(new THREE.ConeGeometry(0.38, 2.8, 8), goldTrimMat);
        spire.position.set(-5.8, 21.8, dz);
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

  // 9c. FAIRMONT MONTE-CARLO MULTI-WING CURVED HAIRPIN HOTEL (s = 1280..1338 m, authentic 6-7 story scale!)
  for (const [hs, extraOff, w, d, h] of [
    [1304, 13.0, 17.5, 38.0, 18.5],
    [1262, 12.2, 13.5, 24.0, 16.0],
    [1344, 12.2, 13.5, 24.0, 15.0],
  ]) {
    const spFH = track.sampleSmoothAtS(hs);
    const fOff = spFH.hw + streetPad + extraOff;
    const fx = spFH.x + spFH.rx * fOff;
    const fz = spFH.z + spFH.rz * fOff;
    const yaw = Math.atan2(spFH.fx, spFH.fz);
    if (isBoxClearOfTrackAndPit(track, pitCfg, fx, fz, w * 0.5, d * 0.5, yaw, spFH.y - 4, spFH.y + h, 0.8)) {
      const hotel = new THREE.Group();
      hotel.position.set(fx, spFH.y - 4.0, fz);
      hotel.rotation.y = yaw;
      const core = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), modernMat);
      core.position.y = h * 0.5;
      hotel.add(core);
      for (let fy = 4.5; fy <= h - 1.5; fy += 3.5) {
        const balc = new THREE.Mesh(new THREE.BoxGeometry(w + 1.6, 0.48, d + 1.6), whiteTrimMat);
        balc.position.y = fy;
        hotel.add(balc);
      }
      world.add(hotel);
    }
  }

  // 9d. LA RASCASSE CORNER CAFÉ PAVILION (s = 2947 m, outside left harbor side!)
  {
    const spR = track.sampleSmoothAtS(2947);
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
    rock.position.set(-475, 0, 710);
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
    const palaceMat = new THREE.MeshStandardMaterial({ map: belleTex, color: 0xf2dfc0, roughness: 0.72 });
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

  // =========================================================================
  // 10. CONTINUOUS CLOSE-UP BELLE ÉPOQUE STREET FACADES + TIERED HILLSIDE SKYLINE!
  //     Uses oriented box clearance so even shallow 7.5m townhouses hug tight switchbacks!
  // =========================================================================
  const belleBlocks = [];
  const modernBlocks = [];
  const rng = mulberry32(192908);

  // Pass A: First-row street-hugging Belle Époque facades (tries full depth first, then shallow 7.5m townhouse!)
  for (let s = 14; s < totalLen; s += 18.5) {
    const sp = track.sampleSmoothAtS(s);
    const roadYaw = Math.atan2(sp.fx, sp.fz);
    for (const side of [-1, 1]) {
      if (side === -1 && s >= 1495 && s <= 2985) continue; // keep Port Hercule & open sea clear
      if (side === -1 && s >= 198 && s <= 258) continue;   // Sainte-Dévote Chapel vista
      if (s >= 870 && s <= 972) continue;                  // Casino Square hero zone
      if (side === 1 && s >= 1245 && s <= 1360) continue;  // Fairmont Hotel multi-wing zone
      if (s >= tunStart - 12 && s <= tunEnd + 12) continue;
      if (side === pitCfg.side && isInPitWrapSpan(s, pitCfg.ribbonStartS - 18, pitCfg.exitRibbonEndS + 18)) continue;
      if (isInsideGrandstandSpan(s, side)) continue;

      const width = 16.5 + rng() * 3.5;
      // Authentic Monte-Carlo street-front heights: 3-5 stories along the harborfront, 4-6 stories on uphill streets!
      const isHarborfront = s >= 1985 && s <= 2965;
      const height = isHarborfront ? (10.2 + rng() * 6.2) : (11.5 + rng() * 8.2);
      const mWall = sampleMonacoWallPoint(track, s, side);
      const bYaw = mWall ? Math.atan2(mWall.fx, mWall.fz) : roadYaw;
      let placed = false;
      for (const depth of [11.5 + rng() * 4.5, 7.6]) {
        const bx = mWall
          ? (mWall.x + mWall.rx * side * (depth * 0.5 + 2.4))
          : (sp.x + sp.rx * side * (sp.hw + streetPad + depth * 0.5 + 2.35));
        const bz = mWall
          ? (mWall.z + mWall.rz * side * (depth * 0.5 + 2.4))
          : (sp.z + sp.rz * side * (sp.hw + streetPad + depth * 0.5 + 2.35));
        if (isInHarborOrSea(bx, bz, 5)) continue;
        if (!isBoxClearOfTrackAndPit(track, pitCfg, bx, bz, depth * 0.5, width * 0.48, bYaw, sp.y - 2, sp.y + height, 0.55)) {
          continue;
        }
        const rec = { x: bx, y: sp.y - 4.0, z: bz, w: depth, h: height + 4.0, d: width, rot: bYaw, toneIdx: Math.floor(rng() * 7) };
        if (rng() < 0.80) belleBlocks.push(rec);
        else modernBlocks.push(rec);
        placed = true;
        break;
      }
      void placed;
    }
  }

  // Pass B: Dense second-row & cliffside terraced Belle Époque + realistic modern Riviera skyline
  for (let i = 0; i < 5200 && (belleBlocks.length + modernBlocks.length) < 490; i++) {
    const x = -1140 + rng() * 1980;
    const z = -1200 + rng() * 1880;
    if (isInHarborOrSea(x, z, 20)) continue;
    const baseY = track.sampleTerrainElevation(x, z);
    if (baseY < 5.5) continue;
    // Scale taller modern towers back onto the distant hillside slope instead of towering directly beside the track!
    let minD2 = Infinity;
    for (let k = 0; k < track.count; k += 4) {
      const p = track.points[k];
      const d2 = (x - p.x) ** 2 + (z - p.z) ** 2;
      if (d2 < minD2) minD2 = d2;
    }
    const isFarHillside = minD2 > 135 * 135;
    const isModern = rng() < (isFarHillside ? 0.48 : 0.30);
    const w = isModern ? (16 + rng() * 16) : (14 + rng() * 16);
    const d = isModern ? (14 + rng() * 16) : (13 + rng() * 16);
    const h = isModern
      ? (isFarHillside ? (24 + rng() * 24) : (17 + rng() * 15))
      : (12.5 + rng() * 12.5);
    const halfR = Math.hypot(w, d) * 0.52;
    if (!isClearOfTrackAndPit(track, pitCfg, x, z, halfR, baseY - 2, baseY + h, 4.2)) continue;
    const rec = { x, y: baseY - 8.0, z, w, h: h + 8.0, d, rot: rng() * Math.PI, toneIdx: Math.floor(rng() * 7) };
    if (isModern) modernBlocks.push(rec);
    else belleBlocks.push(rec);
  }

  const rivieraTints = [0xf7eedc, 0xf2dfc2, 0xf0d2b6, 0xeadbc5, 0xf9f3e8, 0xe8c5a8, 0xe5dfd5];
  const roofTints = [0xa84b36, 0x943f2d, 0xb85a40, 0x873b2c];
  const cTmp = new THREE.Color();

  if (belleBlocks.length) {
    const bMat = new THREE.MeshStandardMaterial({ map: belleTex, roughness: 0.72, metalness: 0.04 });
    const bInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), bMat, belleBlocks.length);
    const rGeo = new THREE.ConeGeometry(0.74, 0.34, 4);
    rGeo.rotateY(Math.PI * 0.25);
    const rInst = new THREE.InstancedMesh(rGeo, new THREE.MeshStandardMaterial({ roughness: 0.78 }), belleBlocks.length);
    belleBlocks.forEach((b, i) => {
      tmpObj.position.set(b.x, b.y + b.h * 0.5, b.z);
      tmpObj.rotation.set(0, b.rot, 0);
      tmpObj.scale.set(b.w, b.h, b.d);
      tmpObj.updateMatrix();
      bInst.setMatrixAt(i, tmpObj.matrix);
      cTmp.setHex(rivieraTints[b.toneIdx % rivieraTints.length]);
      bInst.setColorAt(i, cTmp);

      const rh = Math.min(5.2, Math.min(b.w, b.d) * 0.34);
      tmpObj.position.set(b.x, b.y + b.h + rh * 0.45, b.z);
      tmpObj.scale.set(b.w * 1.04, rh, b.d * 1.04);
      tmpObj.updateMatrix();
      rInst.setMatrixAt(i, tmpObj.matrix);
      cTmp.setHex(roofTints[i % roofTints.length]);
      rInst.setColorAt(i, cTmp);
    });
    bInst.instanceColor.needsUpdate = true;
    rInst.instanceColor.needsUpdate = true;
    world.add(bInst, rInst);
  }

  if (modernBlocks.length) {
    const mInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), modernMat, modernBlocks.length);
    modernBlocks.forEach((b, i) => {
      tmpObj.position.set(b.x, b.y + b.h * 0.5, b.z);
      tmpObj.rotation.set(0, b.rot, 0);
      tmpObj.scale.set(b.w, b.h, b.d);
      tmpObj.updateMatrix();
      mInst.setMatrixAt(i, tmpObj.matrix);
      cTmp.setHex(i % 3 === 0 ? 0xe5edf4 : rivieraTints[b.toneIdx % rivieraTints.length]);
      mInst.setColorAt(i, cTmp);
    });
    mInst.instanceColor.needsUpdate = true;
    world.add(mInst);
  }

  // =========================================================================
  // 11. SCULPTED ARCHED FEATHERED DATE PALMS (10 curved pinnate fronds/crown!) & GLOBE LAMPS
  // =========================================================================
  const palmSpots = [];
  for (let s = 2005; s <= 2925; s += 26) {
    if (s >= 2612 && s <= 2698) continue;
    const sp = track.sampleSmoothAtS(s);
    const mPt = sampleMonacoWallPoint(track, s, -1);
    const px = mPt ? (mPt.x - mPt.rx * 4.4) : (sp.x - sp.rx * (sp.hw + streetPad + 4.4));
    const pz = mPt ? (mPt.z - mPt.rz * 4.4) : (sp.z - sp.rz * (sp.hw + streetPad + 4.4));
    const py = mPt ? mPt.y : sp.y;
    if (isClearOfTrackAndPit(track, pitCfg, px, pz, 1.5, py, py + 11, 1.2)) {
      palmSpots.push({ x: px, y: py - 0.1, z: pz, sc: 0.90 + rng() * 0.34, rot: rng() * Math.PI * 2 });
    }
  }
  for (let s = 240; s <= 1520; s += 34) {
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
    const spCas = track.sampleSmoothAtS(925);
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
    const side = (s >= 1990 && s <= 2940) ? -1 : ((Math.round(s / 40) % 2 === 0) ? -1 : 1);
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
}
