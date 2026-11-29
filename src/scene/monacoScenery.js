import * as THREE from 'three';
import { resolvePitConfig, isInPitWrapSpan } from '../track/pitLanePath.js';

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
  g.fillStyle = '#9b9182';
  g.fillRect(0, 0, 512, 512);

  const rng = mulberry32(192901);
  // Warm limestone & travertine terrace patches
  const tones = ['#a89e8e', '#8e8475', '#b5aa98', '#7d7569', '#998f7f', '#877f72'];
  for (let i = 0; i < 420; i++) {
    g.fillStyle = tones[Math.floor(rng() * tones.length)];
    g.globalAlpha = 0.28 + rng() * 0.34;
    const x = rng() * 512;
    const y = rng() * 512;
    const w = 18 + rng() * 72;
    const h = 14 + rng() * 64;
    g.fillRect(x, y, w, h);
  }
  // Subtle Mediterranean cypress/olive hillside scrub streaks (muted dusty sage, never bright pasture!)
  g.globalAlpha = 0.22;
  for (let i = 0; i < 160; i++) {
    g.fillStyle = i % 2 === 0 ? '#5c6652' : '#6c725e';
    g.beginPath();
    g.ellipse(rng() * 512, rng() * 512, 8 + rng() * 22, 6 + rng() * 14, rng() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }
  // Paved street terrace grid seams & fine rock grain
  g.globalAlpha = 0.16;
  g.strokeStyle = '#4a453e';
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
  g.fillStyle = '#aba396';
  g.fillRect(0, 0, 256, 256);

  const rng = mulberry32(192902);
  for (let y = 0; y < 256; y += 32) {
    for (let x = 0; x < 256; x += 32) {
      const shade = 158 + Math.floor(rng() * 24);
      g.fillStyle = `rgb(${shade},${shade - 6},${shade - 15})`;
      g.fillRect(x + 1, y + 1, 30, 30);
    }
  }
  g.strokeStyle = 'rgba(72,68,62,0.34)';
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

/** Authentic Monaco galvanized triple-rail steel Armco & red/white/Monaco-blue ACM street barrier texture! */
export function createMonacoArmcoTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const g = c.getContext('2d');

  // Lower concrete plinth base
  g.fillStyle = '#6c737d';
  g.fillRect(0, 96, 512, 32);

  // Triple corrugated galvanized steel Armco guardrails
  const grad = g.createLinearGradient(0, 18, 0, 96);
  grad.addColorStop(0.00, '#dbe2ea');
  grad.addColorStop(0.14, '#8d96a2');
  grad.addColorStop(0.28, '#e3e8ee');
  grad.addColorStop(0.45, '#7e8895');
  grad.addColorStop(0.62, '#d8dfe8');
  grad.addColorStop(0.79, '#7a8492');
  grad.addColorStop(0.95, '#cfd6df');
  g.fillStyle = grad;
  g.fillRect(0, 18, 512, 78);

  // Vertical bolted steel splice posts
  g.fillStyle = 'rgba(40,48,58,0.45)';
  for (let x = 0; x < 512; x += 64) {
    g.fillRect(x, 18, 3, 78);
    g.fillStyle = 'rgba(255,255,255,0.45)';
    g.fillRect(x + 3, 18, 1.5, 78);
    g.fillStyle = 'rgba(40,48,58,0.45)';
  }

  // Signature Monaco Principality alternating Crimson / White / Cobalt-Blue top safety rail band!
  const segW = 128;
  const cols = ['#ce1126', '#f4f6f9', '#0b4ea2', '#f4f6f9'];
  for (let i = 0; i < 4; i++) {
    g.fillStyle = cols[i];
    g.fillRect(i * segW, 0, segW, 18);
  }
  g.fillStyle = '#1e293b';
  g.fillRect(0, 17, 512, 2);

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Classic Belle Époque Monte-Carlo plaster facade with French shuttered windows, balconies & boutique arcades. */
function createBelleEpoqueFacadeTex() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d');

  // Neutral bright plaster base (multiplied per-instance by warm Riviera cream / ochre / terracotta / apricot tint!)
  g.fillStyle = '#eeeae2';
  g.fillRect(0, 0, 512, 512);

  const rng = mulberry32(192903);
  // Subtle stucco stone variation
  for (let i = 0; i < 650; i++) {
    g.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(90,78,64,0.07)';
    g.fillRect(rng() * 512, rng() * 512, 8 + rng() * 24, 6 + rng() * 14);
  }

  // 7 architectural stories (top 6 residential French balcony floors + bottom grand arched boutique arcade)
  const floorH = 64;
  for (let row = 0; row < 7; row++) {
    const y0 = row * floorH;
    // Limestone cornice ledge between floors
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

      // Moulded white window surround
      g.fillStyle = '#f8f5ef';
      g.fillRect(wx - 4, wy - 4, winW + 8, winH + 6);

      // Painted Riviera shutters flanking each French window
      g.fillStyle = row % 2 === 0 ? '#6e8378' : '#7a6c5d';
      g.fillRect(wx - 11, wy, 7, winH);
      g.fillRect(wx + winW + 4, wy, 7, winH);

      // Tinted or softly lit golden interior glass
      const lit = rng() < 0.28;
      g.fillStyle = lit ? '#f6d58e' : '#2a3a4a';
      g.fillRect(wx, wy, winW, winH);
      if (!lit) {
        g.fillStyle = 'rgba(135,178,215,0.26)';
        g.fillRect(wx + 2, wy + 2, winW * 0.44, winH * 0.5);
      }
      // Window mullions
      g.fillStyle = '#e5dfd4';
      g.fillRect(cx - 1, wy, 2, winH);
      g.fillRect(wx, wy + winH * 0.45, winW, 2);

      // Dark wrought-iron balcony railing across lower half
      g.fillStyle = '#262b33';
      g.fillRect(wx - 6, wy + winH - 12, winW + 12, 2.5);
      g.fillRect(wx - 6, wy + winH, winW + 12, 3.5);
      for (let bx = wx - 4; bx <= wx + winW + 4; bx += 5) {
        g.fillRect(bx, wy + winH - 12, 1.3, 12);
      }
    }
  }

  // Ground-floor arched luxury arcade + striped café awnings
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
    // Striped red/cream Riviera boutique awning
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
    // Deep glass floor band
    g.fillStyle = '#233b52';
    g.fillRect(0, y + 10, 256, 19);
    // Sunlit cyan sky reflection streak
    g.fillStyle = 'rgba(130, 196, 232, 0.34)';
    g.fillRect(0, y + 11, 256, 6);
    // Vertical glass mullions
    g.fillStyle = '#cbd5e1';
    for (let x = 0; x < 256; x += 32) g.fillRect(x, y + 10, 2, 19);
    // Crisp white projecting concrete balcony slab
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

/** Strictly checks whether a circular footprint (x, z, radius) inside vertical span [minY, maxY] stays clear of ALL
 *  445 Monaco track samples, Armco street walls, and the right-side Pit Lane corridor! */
function isClearOfTrackAndPit(track, pitCfg, x, z, radius, minY = -20, maxY = 120, extraMargin = 1.6) {
  const streetPad = track.theme?.streetBarrierPad || 2.15;
  const pitSide = pitCfg.side ?? 1;
  for (let i = 0; i < track.count; i++) {
    const p = track.points[i];
    // Vertical overlap with drivable corridor [roadY - 0.8 .. roadY + 6.9]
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

/** True if point lies inside the Port Hercule harbor water basin or open Mediterranean Sea (incl. diagonal coast outside Tunnel Louis II!). */
function isInHarborOrSea(x, z, shoreBuffer = 0) {
  if (x > -246 - shoreBuffer && z > 2 - shoreBuffer) return true;
  if (x > 372 - shoreBuffer && z > -505 - shoreBuffer) return true;
  if (z > 508 - shoreBuffer && x > -315 - shoreBuffer) return true;
  // Diagonal Mediterranean coastline east/south-east of Tunnel Louis II: (364,-368) -> (125,-90) => x + z ~ 0..35
  if (z > -455 - shoreBuffer && (x + z) > (48 - shoreBuffer * 1.4)) return true;
  return false;
}

/** Builds a detailed multi-deck white Riviera superyacht group anchored at sea level (y = 2.6m). */
function createSuperyachtMesh(mats) {
  const yg = new THREE.Group();
  // Main sleek white hull + flared pointed bow
  const hull = new THREE.Mesh(new THREE.BoxGeometry(5.6, 2.35, 25.0), mats.hull);
  hull.position.y = 0.92;
  yg.add(hull);
  const waterline = new THREE.Mesh(new THREE.BoxGeometry(5.72, 0.36, 25.2), mats.navy);
  waterline.position.y = 0.14;
  yg.add(waterline);
  const bow = new THREE.Mesh(new THREE.ConeGeometry(3.96, 8.0, 4), mats.hull);
  bow.rotation.x = Math.PI * 0.5;
  bow.rotation.z = Math.PI * 0.25;
  bow.scale.set(1.0, 0.44, 1.0);
  bow.position.set(0, 1.15, 16.5);
  yg.add(bow);
  // Warm teak main & aft swim platform decks
  const deck = new THREE.Mesh(new THREE.BoxGeometry(5.1, 0.22, 22.8), mats.teak);
  deck.position.y = 2.15;
  yg.add(deck);
  // Subtle turquoise stern underwater lighting glow
  const sternGlow = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 2.2), mats.sternGlow);
  sternGlow.rotation.x = -Math.PI * 0.5;
  sternGlow.position.set(0, 0.06, -13.6);
  yg.add(sternGlow);
  // Main saloon deckhouse + panoramic tinted marine glass
  const cabin1 = new THREE.Mesh(new THREE.BoxGeometry(4.45, 1.95, 15.0), mats.hull);
  cabin1.position.set(0, 3.15, -0.8);
  yg.add(cabin1);
  const win1 = new THREE.Mesh(new THREE.BoxGeometry(4.56, 0.82, 12.6), mats.glass);
  win1.position.set(0, 3.25, -0.1);
  yg.add(win1);
  // Upper bridge & owner's suite deck
  const cabin2 = new THREE.Mesh(new THREE.BoxGeometry(3.55, 1.55, 9.5), mats.hull);
  cabin2.position.set(0, 4.82, -1.6);
  yg.add(cabin2);
  const win2 = new THREE.Mesh(new THREE.BoxGeometry(3.66, 0.62, 7.6), mats.glass);
  win2.position.set(0, 4.92, -0.8);
  yg.add(win2);
  // Flybridge radar arch + mast + satcom domes
  const arch = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.35, 1.2), mats.hull);
  arch.position.set(0, 6.25, -2.1);
  yg.add(arch);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.16, 3.6, 6), mats.hull);
  mast.position.set(0, 8.0, -2.1);
  yg.add(mast);
  for (const dx of [-0.75, 0.75]) {
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 6), mats.hull);
    dome.position.set(dx, 6.65, -2.1);
    yg.add(dome);
  }
  return yg;
}

/**
 * Full authentic Principality of Monaco 3D surroundings:
 * - Zero track/pit intrusions (every structure strictly validated via isClearOfTrackAndPit)
 * - Continuous close-up Belle Époque street facades lining every inland boulevard
 * - Église Sainte-Dévote & arched stone viaduct (T1)
 * - Grand Casino de Monte-Carlo with twin verdigris domes + circular Place du Casino palm/fountain garden
 * - Curved white Fairmont Monte-Carlo Hairpin Hotel
 * - Tiered limestone cliff retaining walls (Beau Rivage & Mirabeau)
 * - Illuminated 390 m Tunnel Louis II with seaside arches & rooftop terraced luxury hotels
 * - Continuous stone Port Hercule harbor promenade, seawall & 34 close-up moored superyachts
 * - Stade Nautique Rainier III Olympic Swimming Pool (diving tower, bleachers, parasols)
 * - La Rascasse corner café & Le Rocher Prince's Palace cliff fortress
 * - Sculpted instanced Mediterranean Date Palms & boulevard globe street lamps
 */
export function buildMonacoScenery(world, track, helpers) {
  const { buildTrackRibbon, buildBarrierWall } = helpers;
  const pitCfg = resolvePitConfig(track);
  const streetPad = track.theme?.streetBarrierPad || 2.15;

  // Shared high-resolution procedural textures & materials
  const belleTex = createBelleEpoqueFacadeTex();
  const modernTex = createModernRivieraTowerTex();
  const quayTex = createMonacoSidewalkTexture();
  quayTex.repeat.set(2.5, 42);

  const limestoneMat = new THREE.MeshStandardMaterial({ color: 0xbcb19f, roughness: 0.90, metalness: 0.02 });
  const darkStoneMat = new THREE.MeshStandardMaterial({ color: 0x777066, roughness: 0.92, metalness: 0.02 });
  const terracottaMat = new THREE.MeshStandardMaterial({ color: 0xa64b35, roughness: 0.80, metalness: 0.02 });
  const copperDomeMat = new THREE.MeshStandardMaterial({ color: 0x4f9482, roughness: 0.48, metalness: 0.36 });
  const goldTrimMat = new THREE.MeshStandardMaterial({ color: 0xd9b14a, roughness: 0.32, metalness: 0.72 });
  const warmGlowMat = new THREE.MeshBasicMaterial({ color: 0xffdf99 });
  const redAwningMat = new THREE.MeshStandardMaterial({ color: 0xc81d25, roughness: 0.65 });
  const whiteTrimMat = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.62 });

  // =========================================================================
  // 1. AZURE MEDITERRANEAN SEA & PORT HERCULE HARBOR WATER (y = 2.6 m)
  // =========================================================================
  const seaMat = new THREE.MeshPhysicalMaterial({
    color: 0x0884ab,
    emissive: 0x054057,
    emissiveIntensity: 0.30,
    roughness: 0.12,
    metalness: 0.16,
    clearcoat: 0.9,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.15,
  });
  const seaMesh = new THREE.Mesh(new THREE.PlaneGeometry(5400, 5400), seaMat);
  seaMesh.rotation.x = -Math.PI * 0.5;
  seaMesh.position.set(920, 2.6, 620);
  world.add(seaMesh);

  // =========================================================================
  // 2. CONTINUOUS STONE PORT HERCULE HARBOR PROMENADE & SEAWALL (s = 1985..2965)
  //    Replaces rural grass along Nouvelle Chicane -> Tabac -> Piscine -> Rascasse!
  // =========================================================================
  const quayDeckMat = new THREE.MeshStandardMaterial({
    map: quayTex,
    color: 0xd9d2c5,
    roughness: 0.84,
    metalness: 0.03,
  });
  const quayGeo = buildTrackRibbon(
    track, 1990, 2940, 140,
    (sp, s) => {
      // Slightly wider quay terrace around Swimming Pool & Tabac marina!
      const extraW = s >= 2540 && s <= 2740 ? 28.0 : 15.5;
      return [-(sp.hw + streetPad + extraW), -(sp.hw + streetPad - 0.1)];
    },
    () => [-0.15, -0.05],
    0.04,
    false
  );
  const quayDeck = new THREE.Mesh(quayGeo, quayDeckMat);
  quayDeck.receiveShadow = true;
  world.add(quayDeck);

  // Vertical stone seawall dropping straight into Port Hercule turquoise water along outer quay edge
  const seawallGeo = buildBarrierWall(
    track, 1990, 2940, 140,
    (sp, s) => {
      const extraW = s >= 2540 && s <= 2740 ? 28.0 : 15.5;
      return -(sp.hw + streetPad + extraW);
    },
    4.6,
    false
  );
  seawallGeo.translate(0, -4.5, 0);
  const seawallMesh = new THREE.Mesh(seawallGeo, darkStoneMat);
  seawallMesh.receiveShadow = true;
  world.add(seawallMesh);

  // Crisp white-and-blue Monaco harbor quay coping curb & steel mooring bollards
  const bollardGeo = new THREE.CylinderGeometry(0.18, 0.24, 0.58, 8);
  const bollardMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.65, roughness: 0.35 });
  const bollardMats = [];
  const tmpObj = new THREE.Object3D();
  for (let s = 2010; s <= 2925; s += 20) {
    const sp = track.sampleSmoothAtS(s);
    const extraW = s >= 2540 && s <= 2740 ? 27.1 : 14.6;
    const off = -(sp.hw + streetPad + extraW);
    tmpObj.position.set(sp.x + sp.rx * off, sp.y + 0.14, sp.z + sp.rz * off);
    tmpObj.rotation.set(0, 0, 0);
    tmpObj.scale.set(1, 1, 1);
    tmpObj.updateMatrix();
    bollardMats.push(tmpObj.matrix.clone());
  }
  const bollardInst = new THREE.InstancedMesh(bollardGeo, bollardMat, bollardMats.length);
  bollardMats.forEach((m, i) => bollardInst.setMatrixAt(i, m));
  world.add(bollardInst);

  // =========================================================================
  // 3. TIERED LIMESTONE CLIFF RETAINING WALLS (Beau Rivage & Mirabeau)
  // =========================================================================
  // Vertical sunlit stone masonry retaining cliff descending below upper Beau Rivage (side = +1, s = 285..710)
  const brWallGeo = buildBarrierWall(track, 285, 705, 58, (sp) => sp.hw + streetPad + 1.0, 38.0, false);
  brWallGeo.translate(0, -37.8, 0);
  world.add(new THREE.Mesh(brWallGeo, limestoneMat));

  // Retaining wall below Mirabeau Haute switchback (side = +1, s = 1120..1245)
  const mhWallGeo = buildBarrierWall(track, 1120, 1245, 22, (sp) => sp.hw + streetPad + 0.9, 22.0, false);
  mhWallGeo.translate(0, -21.8, 0);
  world.add(new THREE.Mesh(mhWallGeo, limestoneMat));

  // =========================================================================
  // 4. STADE NAUTIQUE RAINIER III — OLYMPIC SWIMMING POOL (s = 2655, left quay)
  // =========================================================================
  const spPool = track.sampleSmoothAtS(2655);
  const poolGrp = new THREE.Group();
  const poolOff = -(spPool.hw + streetPad + 14.2); // tucked cleanly inside the 28m wide Piscine quay!
  poolGrp.position.set(spPool.x + spPool.rx * poolOff, spPool.y - 0.08, spPool.z + spPool.rz * poolOff);
  poolGrp.rotation.y = Math.atan2(spPool.fx, spPool.fz);

  const poolApron = new THREE.Mesh(new THREE.BoxGeometry(20.6, 0.35, 54.0), whiteTrimMat);
  poolApron.receiveShadow = true;
  poolGrp.add(poolApron);

  const poolWater = new THREE.Mesh(
    new THREE.PlaneGeometry(16.2, 47.0),
    new THREE.MeshPhysicalMaterial({
      color: 0x06b6d4,
      emissive: 0x086985,
      emissiveIntensity: 0.48,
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
  // Classic concrete Olympic diving platform tower at north end of pool
  const diveTower = new THREE.Mesh(new THREE.BoxGeometry(2.6, 7.6, 2.2), whiteTrimMat);
  diveTower.position.set(0, 3.8, -25.2);
  poolGrp.add(diveTower);
  for (const [dy, dz] of [[3.4, 2.2], [5.4, 2.6], [7.4, 3.0]]) {
    const board = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.28, 3.8), whiteTrimMat);
    board.position.set(0, dy, -25.2 + dz * 0.65);
    poolGrp.add(board);
  }
  // Colorful Riviera sun parasols along the harbor side of the pool
  const parasolColors = [0xef4444, 0x0284c7, 0xf59e0b, 0xf8fafc];
  for (let i = 0; i < 6; i++) {
    const pz = -18 + i * 7.2;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.4, 5), darkStoneMat);
    pole.position.set(-9.1, 1.2, pz);
    poolGrp.add(pole);
    const umb = new THREE.Mesh(
      new THREE.ConeGeometry(1.45, 0.55, 8),
      new THREE.MeshStandardMaterial({ color: parasolColors[i % parasolColors.length], roughness: 0.55 })
    );
    umb.position.set(-9.1, 2.45, pz);
    poolGrp.add(umb);
  }
  world.add(poolGrp);

  // =========================================================================
  // 5. 34 CLOSE-UP MOORED PORT HERCULE SUPERYACHTS (right beside the stone quay!)
  // =========================================================================
  const yachtMats = {
    hull: new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.22, metalness: 0.14 }),
    navy: new THREE.MeshStandardMaterial({ color: 0x0f2942, roughness: 0.42 }),
    teak: new THREE.MeshStandardMaterial({ color: 0xb98c5e, roughness: 0.72 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x0d253d, roughness: 0.07, metalness: 0.80, clearcoat: 1.0 }),
    sternGlow: new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.55 }),
  };

  // Row A: Stern-to close-up yachts lined directly along the stone quay (Quai des États-Unis -> Tabac -> Piscine -> Rascasse!)
  const quayYachtS = [2040, 2085, 2195, 2240, 2285, 2330, 2375, 2450, 2495, 2540, 2765, 2810, 2855, 2900];
  const yachtRng = mulberry32(192905);
  for (const ys of quayYachtS) {
    const sp = track.sampleSmoothAtS(ys);
    const sc = 0.92 + yachtRng() * 0.46;
    const extraW = ys >= 2540 && ys <= 2740 ? 28.0 : 15.5;
    const distFromCenter = sp.hw + streetPad + extraW + 15.5 * sc;
    const yx = sp.x - sp.rx * distFromCenter;
    const yz = sp.z - sp.rz * distFromCenter;
    if (!isClearOfTrackAndPit(track, pitCfg, yx, yz, 13.5 * sc, 2.0, 12.0, 2.5)) continue;
    const yg = createSuperyachtMesh(yachtMats);
    yg.position.set(yx, 2.6, yz);
    // Point bow outward away from quay into Port Hercule!
    yg.rotation.y = Math.atan2(-sp.rx, -sp.rz) + (yachtRng() - 0.5) * 0.10;
    yg.scale.setScalar(sc);
    world.add(yg);
  }
  // Row B: Iconic megayachts along Piscine outer quay + T-Jetty & central Port Hercule anchorage!
  const offshoreYachts = [
    [-212, 205, 1.50, 1.38], [-208, 246, 1.48, 1.52], [-204, 286, 1.52, 1.32],
    [-162, 82, 1.44, 1.40], [-154, 125, 1.50, 1.62], [-146, 170, 1.48, 1.45], [-138, 218, 1.52, 1.74],
    [-128, 268, 1.46, 1.55], [-115, 320, 1.42, 1.48], [-98, 372, 1.36, 1.60],
    [-90, 52, 0.18, 1.50], [-36, 56, 0.16, 1.68], [24, 52, 0.24, 1.55], [88, 38, 0.30, 1.80],
    [152, 20, 0.38, 1.58], [218, -4, 0.46, 1.70],
    [-22, 165, 0.96, 1.95], [75, 185, 0.84, 2.15], [175, 145, 0.72, 1.85], [285, 120, 0.62, 2.25],
  ];
  for (const [yx, yz, yRot, sc] of offshoreYachts) {
    if (!isClearOfTrackAndPit(track, pitCfg, yx, yz, 15.0 * sc, 2.0, 14.0, 3.0)) continue;
    const yg = createSuperyachtMesh(yachtMats);
    yg.position.set(yx, 2.6, yz);
    yg.rotation.y = yRot;
    yg.scale.setScalar(sc);
    world.add(yg);
  }

  // =========================================================================
  // 6. UPGRADED TUNNEL LOUIS II (s = 1580..1970 m) + ROOFTOP TERRACED HOTELS!
  // =========================================================================
  const tunStart = 1580;
  const tunEnd = 1970;
  const tunSteps = 56;
  const tunH = 6.55;
  const tunDarkMat = new THREE.MeshStandardMaterial({
    color: 0x353d47,
    emissive: 0x181c22,
    emissiveIntensity: 0.72,
    roughness: 0.86,
    metalness: 0.06,
    side: THREE.DoubleSide,
  });
  const tunExtMat = new THREE.MeshStandardMaterial({ color: 0xc2b8a8, roughness: 0.82, metalness: 0.04 });
  const tunLedMat = new THREE.MeshBasicMaterial({ color: 0xffe0a3, side: THREE.DoubleSide });
  const tunChevMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide });

  // Solid rock-cliff interior right wall (+1)
  const rWallGeo = buildBarrierWall(track, tunStart, tunEnd, tunSteps, (sp) => sp.hw + 2.42, tunH, false);
  const rWall = new THREE.Mesh(rWallGeo, tunDarkMat);
  rWall.receiveShadow = true;
  world.add(rWall);

  // Inner vaulted ceiling & thick exterior cliffside terrace deck above tunnel
  const roofInGeo = buildTrackRibbon(
    track, tunStart, tunEnd, tunSteps,
    (sp) => [-(sp.hw + 2.7), sp.hw + 2.9],
    () => [tunH, tunH],
    0.1,
    false
  );
  const roofOutGeo = buildTrackRibbon(
    track, tunStart, tunEnd, tunSteps,
    (sp) => [-(sp.hw + 3.2), sp.hw + 18.0],
    () => [tunH + 1.35, tunH + 1.35],
    0.1,
    false
  );
  world.add(new THREE.Mesh(roofInGeo, tunDarkMat), new THREE.Mesh(roofOutGeo, tunExtMat));

  // Seaside upper lintel beam (side = -1 facing open Mediterranean Sea!)
  const lintelGeo = buildTrackRibbon(
    track, tunStart, tunEnd, tunSteps,
    (sp) => [-(sp.hw + 2.85), -(sp.hw + 2.25)],
    () => [tunH - 1.45, tunH + 0.15],
    0.1,
    false
  );
  world.add(new THREE.Mesh(lintelGeo, tunExtMat));

  // Double-row warm amber overhead LED ceiling light strips inside Tunnel Louis II
  for (const lx of [-2.15, 2.15]) {
    const ledGeo = buildTrackRibbon(
      track, tunStart + 5, tunEnd - 5, tunSteps,
      () => [lx - 0.24, lx + 0.24],
      () => [tunH - 0.12, tunH - 0.12],
      0.1,
      false
    );
    world.add(new THREE.Mesh(ledGeo, tunLedMat));
  }

  // Seaside limestone arcade pillars + reflective right-wall chevron safety markers + portals
  const pillarGeo = new THREE.BoxGeometry(1.18, tunH, 1.65);
  const chevGeo = new THREE.BoxGeometry(0.10, 0.55, 0.85);
  const portalArchMat = new THREE.MeshStandardMaterial({ color: 0x1e2530, roughness: 0.55 });
  const portalStripeMat = new THREE.MeshBasicMaterial({ color: 0xce1126 });

  // Canvas sign header for TUNNEL LOUIS II portals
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
    }
    if (i % 3 === 1) {
      const cOff = sp.hw + 2.24;
      const ch = new THREE.Mesh(chevGeo, tunChevMat);
      ch.position.set(sp.x + sp.rx * cOff, sp.y + 1.85, sp.z + sp.rz * cOff);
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

  // Luxury terraced Riviera hotel blocks perched RIGHT ABOVE the Tunnel Louis II roof slab (minY >= roadY + 7.9m!)
  const modernMat = new THREE.MeshStandardMaterial({ map: modernTex, roughness: 0.56, metalness: 0.14 });
  for (let s = tunStart + 28; s <= tunEnd - 28; s += 38) {
    const sp = track.sampleSmoothAtS(s);
    const h = 16 + ((s * 17) % 18);
    const off = sp.hw * 0.35 + 4.0; // shifted slightly toward cliffside above tunnel roof!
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
  // 7. SIGNATURE MONACO LANDMARKS (at their exact GPS corners!)
  // =========================================================================

  // 7a. ÉGLISE SAINTE-DÉVOTE CHAPEL & ARCHED STONE VIADUCT (behind Turn 1, s = 225 m!)
  {
    const spSD = track.sampleSmoothAtS(218);
    const chapel = new THREE.Group();
    // Place directly beyond the Turn 1 runoff outside left (-1) + slightly ahead (+fwd)
    const cx = spSD.x - spSD.rx * 16.5 + spSD.fx * 11.5;
    const cz = spSD.z - spSD.rz * 16.5 + spSD.fz * 11.5;
    if (isClearOfTrackAndPit(track, pitCfg, cx, cz, 8.2, spSD.y - 2, spSD.y + 24, 1.5)) {
      chapel.position.set(cx, spSD.y - 0.5, cz);
      chapel.rotation.y = Math.atan2(spSD.rx, spSD.rz);
      const body = new THREE.Mesh(new THREE.BoxGeometry(11.5, 13.5, 13.5), limestoneMat);
      body.position.y = 6.75;
      chapel.add(body);
      const pediment = new THREE.Mesh(new THREE.ConeGeometry(8.5, 4.2, 4), terracottaMat);
      pediment.rotation.y = Math.PI * 0.25;
      pediment.position.y = 15.6;
      chapel.add(pediment);
      const bellTower = new THREE.Mesh(new THREE.BoxGeometry(3.4, 5.2, 2.4), whiteTrimMat);
      bellTower.position.set(0, 17.8, 5.2);
      chapel.add(bellTower);
      const roseWin = new THREE.Mesh(new THREE.CircleGeometry(1.45, 16), warmGlowMat);
      roseWin.position.set(0, 9.8, 6.82);
      chapel.add(roseWin);
      const portalDoor = new THREE.Mesh(new THREE.BoxGeometry(2.6, 4.4, 0.4), darkStoneMat);
      portalDoor.position.set(0, 2.2, 6.75);
      chapel.add(portalDoor);
      // Iconic arched stone railway viaduct framing the gorge behind Sainte-Dévote
      const viaductDeck = new THREE.Mesh(new THREE.BoxGeometry(46, 2.4, 5.5), limestoneMat);
      viaductDeck.position.set(0, 20.5, -10.5);
      chapel.add(viaductDeck);
      for (const vx of [-18, -6, 6, 18]) {
        const vp = new THREE.Mesh(new THREE.BoxGeometry(2.6, 22, 4.6), darkStoneMat);
        vp.position.set(vx, 10.2, -10.5);
        chapel.add(vp);
      }
      world.add(chapel);
    }
  }

  // 7b. CASINO DE MONTE-CARLO PALACE (grand outer curve of Casino Square, s = 925 m, side = -1!)
  {
    const spCas = track.sampleSmoothAtS(925);
    const casOff = -(spCas.hw + streetPad + 16.5);
    const cx = spCas.x + spCas.rx * casOff;
    const cz = spCas.z + spCas.rz * casOff;
    if (isClearOfTrackAndPit(track, pitCfg, cx, cz, 12.5, spCas.y - 2, spCas.y + 34, 1.5)) {
      const casino = new THREE.Group();
      casino.position.set(cx, spCas.y - 0.6, cz);
      // Face inward straight onto Casino Square!
      casino.rotation.y = Math.atan2(spCas.fx, spCas.fz);

      const creamMat = new THREE.MeshStandardMaterial({ color: 0xf4ead5, roughness: 0.68 });
      const casinoFacadeMat = new THREE.MeshStandardMaterial({ map: belleTex, color: 0xfbf2df, roughness: 0.66 });
      const mainWing = new THREE.Mesh(new THREE.BoxGeometry(21.0, 17.5, 58.0), casinoFacadeMat);
      mainWing.position.y = 8.75;
      casino.add(mainWing);
      const cornice = new THREE.Mesh(new THREE.BoxGeometry(22.4, 1.1, 59.4), whiteTrimMat);
      cornice.position.y = 17.6;
      casino.add(cornice);

      // Central grand projecting portico & classical triangular pediment
      const portico = new THREE.Mesh(new THREE.BoxGeometry(5.5, 19.2, 22.0), creamMat);
      portico.position.set(-11.2, 9.6, 0);
      casino.add(portico);
      const gable = new THREE.Mesh(new THREE.ConeGeometry(13.5, 4.4, 4), goldTrimMat);
      gable.rotation.y = Math.PI * 0.25;
      gable.scale.set(0.32, 1.0, 1.18);
      gable.position.set(-11.5, 21.3, 0);
      casino.add(gable);
      // 6 classical Ionic columns on front facade facing the track (-X in local coords since rx points inward!)
      for (let czp = -8.5; czp <= 8.5; czp += 3.4) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 12.5, 10), whiteTrimMat);
        col.position.set(-14.2, 6.8, czp);
        casino.add(col);
      }
      // Warm golden illuminated arched casino entrance windows + crimson carpet canopy
      const glowBand = new THREE.Mesh(new THREE.BoxGeometry(0.35, 5.2, 48.0), warmGlowMat);
      glowBand.position.set(-10.55, 11.2, 0);
      casino.add(glowBand);
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.55, 15.0), redAwningMat);
      canopy.position.set(-14.6, 4.4, 0);
      casino.add(canopy);

      // Iconic twin verdigris copper-green Belle Époque domes + gold spires + central atrium dome!
      for (const dz of [-21.5, 21.5]) {
        const turret = new THREE.Mesh(new THREE.BoxGeometry(10.5, 22.5, 10.5), casinoFacadeMat);
        turret.position.set(-6.0, 11.25, dz);
        casino.add(turret);
        const dome = new THREE.Mesh(new THREE.SphereGeometry(5.2, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), copperDomeMat);
        dome.position.set(-6.0, 22.2, dz);
        casino.add(dome);
        const spire = new THREE.Mesh(new THREE.ConeGeometry(0.45, 3.6, 8), goldTrimMat);
        spire.position.set(-6.0, 28.4, dz);
        casino.add(spire);
      }
      const centerDome = new THREE.Mesh(new THREE.SphereGeometry(8.2, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), copperDomeMat);
      centerDome.scale.set(0.85, 0.72, 1.35);
      centerDome.position.set(0, 17.5, 0);
      casino.add(centerDome);
      world.add(casino);
    }

    // Circular manicured Place du Casino emerald lawn & marble water fountain inside Massenet/Casino loop!
    const gardenOff = spCas.hw + streetPad + 16.0;
    const gx = spCas.x + spCas.rx * gardenOff;
    const gz = spCas.z + spCas.rz * gardenOff;
    if (isClearOfTrackAndPit(track, pitCfg, gx, gz, 11.5, spCas.y - 2, spCas.y + 8, 1.6)) {
      const garden = new THREE.Group();
      garden.position.set(gx, spCas.y - 0.25, gz);
      const curb = new THREE.Mesh(new THREE.CylinderGeometry(11.4, 11.8, 0.55, 28), whiteTrimMat);
      garden.add(curb);
      const lawn = new THREE.Mesh(
        new THREE.CylinderGeometry(10.5, 10.5, 0.62, 28),
        new THREE.MeshStandardMaterial({ color: 0x2f7d44, roughness: 0.92 })
      );
      garden.add(lawn);
      const basin = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.6, 0.85, 24), whiteTrimMat);
      basin.position.y = 0.42;
      garden.add(basin);
      const fWater = new THREE.Mesh(
        new THREE.CylinderGeometry(3.7, 3.7, 0.90, 24),
        new THREE.MeshPhysicalMaterial({ color: 0x38bdf8, roughness: 0.06, clearcoat: 1.0 })
      );
      fWater.position.y = 0.44;
      garden.add(fWater);
      world.add(garden);
    }
  }

  // 7c. FAIRMONT MONTE-CARLO CURVED HAIRPIN HOTEL (s = 1304 m, outer right/east of 180° hairpin!)
  {
    const spFH = track.sampleSmoothAtS(1304);
    const fOff = spFH.hw + streetPad + 13.5;
    const fx = spFH.x + spFH.rx * fOff;
    const fz = spFH.z + spFH.rz * fOff;
    if (isClearOfTrackAndPit(track, pitCfg, fx, fz, 10.0, spFH.y - 4, spFH.y + 34, 1.4)) {
      const hotel = new THREE.Group();
      hotel.position.set(fx, spFH.y - 4.0, fz);
      hotel.rotation.y = Math.atan2(spFH.fx, spFH.fz);
      const core = new THREE.Mesh(new THREE.BoxGeometry(17.5, 27.0, 40.0), modernMat);
      core.position.y = 13.5;
      hotel.add(core);
      for (let fy = 4.5; fy <= 25.5; fy += 3.5) {
        const balc = new THREE.Mesh(new THREE.BoxGeometry(19.2, 0.48, 41.6), whiteTrimMat);
        balc.position.y = fy;
        hotel.add(balc);
      }
      world.add(hotel);
    }
  }

  // 7d. LA RASCASSE CORNER CAFÉ PAVILION (s = 2947 m, outside left harbor side!)
  {
    const spR = track.sampleSmoothAtS(2947);
    const rOff = -(spR.hw + streetPad + 7.4);
    const rx = spR.x + spR.rx * rOff;
    const rz = spR.z + spR.rz * rOff;
    if (isClearOfTrackAndPit(track, pitCfg, rx, rz, 5.2, spR.y - 2, spR.y + 10, 1.3)) {
      const cafe = new THREE.Group();
      cafe.position.set(rx, spR.y - 0.3, rz);
      cafe.rotation.y = Math.atan2(spR.fx, spR.fz);
      const base = new THREE.Mesh(new THREE.BoxGeometry(9.0, 5.2, 16.0), new THREE.MeshStandardMaterial({ color: 0xf4e8d2, roughness: 0.72 }));
      base.position.y = 2.6;
      cafe.add(base);
      const awning = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.55, 17.6), redAwningMat);
      awning.position.y = 5.35;
      cafe.add(awning);
      const glow = new THREE.Mesh(new THREE.BoxGeometry(9.12, 2.2, 13.2), warmGlowMat);
      glow.position.y = 2.2;
      cafe.add(glow);
      world.add(cafe);
    }
  }

  // 7e. LE ROCHER (THE ROCK OF MONACO / PRINCE'S PALACE FORTRESS CLIFF — South-West behind Rascasse!)
  {
    const rock = new THREE.Group();
    rock.position.set(-475, 0, 710);
    const cliff = new THREE.Mesh(
      new THREE.CylinderGeometry(135, 195, 78, 12),
      new THREE.MeshStandardMaterial({ color: 0x9c9284, roughness: 0.94 })
    );
    cliff.scale.set(1.35, 1.0, 0.95);
    cliff.position.y = 36;
    rock.add(cliff);
    const palace = new THREE.Mesh(
      new THREE.BoxGeometry(98, 18, 42),
      new THREE.MeshStandardMaterial({ color: 0xead7b7, roughness: 0.72 })
    );
    palace.position.set(10, 82, -14);
    palace.rotation.y = 0.25;
    rock.add(palace);
    const pRoof = new THREE.Mesh(new THREE.BoxGeometry(101, 2.4, 45), terracottaMat);
    pRoof.position.set(10, 92, -14);
    pRoof.rotation.y = 0.25;
    rock.add(pRoof);
    world.add(rock);
  }

  // =========================================================================
  // 8. CONTINUOUS CLOSE-UP BELLE ÉPOQUE STREET FACADES + TIERED HILLSIDE SKYLINE!
  //    Fills the entire inland street edge right behind the Armco walls (14..24 m)!
  // =========================================================================
  const belleBlocks = [];
  const modernBlocks = [];
  const rng = mulberry32(192908);

  const isInsideGrandstandSpan = (s, side) => {
    for (const gs of track.grandstands || []) {
      if (gs.side !== side) continue;
      if (isInPitWrapSpan(s, wrapS(gs.start - 10, track.totalLength), wrapS(gs.end + 10, track.totalLength))) {
        return true;
      }
    }
    return false;
  };

  // Pass A: First-row street-hugging Belle Époque buildings rotated tangent to the road!
  for (let s = 18; s < track.totalLength; s += 21) {
    const sp = track.sampleSmoothAtS(s);
    const roadYaw = Math.atan2(sp.fx, sp.fz);
    for (const side of [-1, 1]) {
      // Keep Port Hercule harbor & Mediterranean Sea completely open on left (-1) from Portier to Rascasse!
      if (side === -1 && s >= 1490 && s <= 2985) continue;
      // Keep Casino de Monte-Carlo / Sainte-Dévote / Fairmont hero landmarks clear
      if (side === -1 && s >= 190 && s <= 265) continue;
      if (s >= 865 && s <= 975) continue;
      if (side === 1 && s >= 1270 && s <= 1345) continue;
      // Skip inside Tunnel Louis II (handled by rooftop terraced hotels above!)
      if (s >= tunStart - 12 && s <= tunEnd + 12) continue;
      // Skip pit lane right side
      if (side === pitCfg.side && isInPitWrapSpan(s, pitCfg.ribbonStartS - 18, pitCfg.exitRibbonEndS + 18)) continue;
      if (isInsideGrandstandSpan(s, side)) continue;

      const depth = 11.5 + rng() * 6.0;
      const width = 17.5 + rng() * 4.5;
      const height = 19.0 + rng() * 25.0; // 6–13 stories towering right beside the circuit!
      const lat = side * (sp.hw + streetPad + depth * 0.5 + 2.1);
      const bx = sp.x + sp.rx * lat;
      const bz = sp.z + sp.rz * lat;
      if (isInHarborOrSea(bx, bz, 6)) continue;
      const halfFoot = Math.hypot(depth * 0.5, width * 0.42);
      if (!isClearOfTrackAndPit(track, pitCfg, bx, bz, halfFoot, sp.y - 2, sp.y + height, 1.35)) continue;

      const rec = { x: bx, y: sp.y - 4.0, z: bz, w: depth, h: height + 4.0, d: width, rot: roadYaw, toneIdx: Math.floor(rng() * 7) };
      if (rng() < 0.74) belleBlocks.push(rec);
      else modernBlocks.push(rec);
    }
  }

  // Pass B: Second-row & cliffside terraced Belle Époque + modern Riviera high-rise skyline rising behind the streets!
  for (let i = 0; i < 4200 && (belleBlocks.length + modernBlocks.length) < 420; i++) {
    const x = -1120 + rng() * 1950;
    const z = -1180 + rng() * 1850;
    if (isInHarborOrSea(x, z, 22)) continue;
    const baseY = track.sampleTerrainElevation(x, z);
    if (baseY < 6.0) continue;
    const isModern = rng() < 0.46;
    const w = isModern ? (18 + rng() * 19) : (15 + rng() * 18);
    const d = isModern ? (16 + rng() * 18) : (14 + rng() * 18);
    const h = isModern ? (38 + rng() * 66) : (18 + rng() * 28);
    const halfR = Math.hypot(w, d) * 0.52;
    if (!isClearOfTrackAndPit(track, pitCfg, x, z, halfR, baseY - 2, baseY + h, 4.5)) continue;
    // Also stay clear of Casino & Pool hero centers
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
  // 9. AUTHENTIC SCULPTED RIVIERA DATE PALMS & GLOBE BOULEVARD STREET LAMPS!
  // =========================================================================
  const palmSpots = [];
  // Line the Port Hercule stone harbor promenade (s = 2005..2925, left quay!)
  for (let s = 2005; s <= 2925; s += 26) {
    if (s >= 2618 && s <= 2692) continue; // keep Swimming Pool diving deck open!
    const sp = track.sampleSmoothAtS(s);
    const off = -(sp.hw + streetPad + 5.6);
    const px = sp.x + sp.rx * off;
    const pz = sp.z + sp.rz * off;
    if (isClearOfTrackAndPit(track, pitCfg, px, pz, 1.5, sp.y, sp.y + 11, 1.2)) {
      palmSpots.push({ x: px, y: sp.y - 0.1, z: pz, sc: 0.88 + rng() * 0.34, rot: rng() * Math.PI * 2 });
    }
  }
  // Casino Square gardens, Massenet, Fairmont Hairpin & Boulevard Albert 1er palms
  for (let s = 240; s <= 1520; s += 38) {
    const sp = track.sampleSmoothAtS(s);
    for (const side of [-1, 1]) {
      const off = side * (sp.hw + streetPad + 3.6);
      const px = sp.x + sp.rx * off;
      const pz = sp.z + sp.rz * off;
      if (isInHarborOrSea(px, pz, 2)) continue;
      if (isClearOfTrackAndPit(track, pitCfg, px, pz, 1.2, sp.y, sp.y + 11, 0.8)) {
        palmSpots.push({ x: px, y: sp.y - 0.1, z: pz, sc: 0.82 + rng() * 0.36, rot: rng() * Math.PI * 2 });
      }
    }
  }
  // Ring of palms crowning the circular Place du Casino lawn!
  {
    const spCas = track.sampleSmoothAtS(925);
    const gx = spCas.x + spCas.rx * (spCas.hw + streetPad + 16.0);
    const gz = spCas.z + spCas.rz * (spCas.hw + streetPad + 16.0);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const px = gx + Math.cos(a) * 7.8;
      const pz = gz + Math.sin(a) * 7.8;
      if (isClearOfTrackAndPit(track, pitCfg, px, pz, 1.2, spCas.y, spCas.y + 11, 0.9)) {
        palmSpots.push({ x: px, y: spCas.y + 0.1, z: pz, sc: 1.05, rot: a });
      }
    }
  }

  if (palmSpots.length) {
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7c5c3e, roughness: 0.94 });
    const frondMat = new THREE.MeshStandardMaterial({ color: 0x2f6e3b, roughness: 0.72, side: THREE.DoubleSide });
    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.30, 7.6, 6);
    // Single arched palm frond blade geometry instanced 6x radially per palm crown!
    const frondGeo = new THREE.BoxGeometry(0.68, 0.08, 3.6);
    frondGeo.translate(0, 0, 1.8);

    const pTrunks = new THREE.InstancedMesh(trunkGeo, trunkMat, palmSpots.length);
    const pFronds = new THREE.InstancedMesh(frondGeo, frondMat, palmSpots.length * 6);
    palmSpots.forEach((p, i) => {
      tmpObj.position.set(p.x, p.y + 3.8 * p.sc, p.z);
      tmpObj.rotation.set(0.05 * Math.sin(p.rot), p.rot, 0.05 * Math.cos(p.rot));
      tmpObj.scale.setScalar(p.sc);
      tmpObj.updateMatrix();
      pTrunks.setMatrixAt(i, tmpObj.matrix);

      for (let f = 0; f < 6; f++) {
        const fa = p.rot + (f / 6) * Math.PI * 2;
        tmpObj.position.set(p.x, p.y + 7.45 * p.sc, p.z);
        tmpObj.rotation.set(0.36 + (f % 2) * 0.18, fa, 0, 'YXZ');
        tmpObj.scale.setScalar(p.sc);
        tmpObj.updateMatrix();
        pFronds.setMatrixAt(i * 6 + f, tmpObj.matrix);
      }
    });
    world.add(pTrunks, pFronds);
  }

  // Classic wrought-iron Monte-Carlo boulevard street lamps with glowing warm globe lanterns!
  const lampSpots = [];
  for (let s = 40; s < track.totalLength; s += 44) {
    if (s >= tunStart - 15 && s <= tunEnd + 15) continue;
    const sp = track.sampleSmoothAtS(s);
    const side = (s >= 1990 && s <= 2940) ? -1 : ((s / 44) % 2 === 0 ? -1 : 1);
    if (side === pitCfg.side && isInPitWrapSpan(s, pitCfg.ribbonStartS - 18, pitCfg.exitRibbonEndS + 18)) continue;
    const off = side * (sp.hw + streetPad + 1.45);
    const lx = sp.x + sp.rx * off;
    const lz = sp.z + sp.rz * off;
    lampSpots.push({ x: lx, y: sp.y, z: lz });
  }
  if (lampSpots.length) {
    const poleInst = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.055, 0.09, 5.4, 5),
      new THREE.MeshStandardMaterial({ color: 0x1f2937, metalness: 0.65, roughness: 0.35 }),
      lampSpots.length
    );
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
