import * as THREE from 'three';

const COMPOUND_HEX = {
  soft: '#ff2e3a',
  medium: '#ffd000',
  hard: '#f1f5f9',
};

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function easeInOut(t) {
  const u = clamp01(t);
  return u * u * (3 - 2 * u);
}

function easeOutCubic(t) {
  const u = 1 - clamp01(t);
  return 1 - u * u * u;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** Crisp circular Pirelli-style sidewall ring texture for detached/incoming pit tires. */
function makePitSidewallTex(hex) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 256, 256);

  g.fillStyle = '#14171d';
  g.beginPath();
  g.arc(128, 128, 124, 0, Math.PI * 2);
  g.fill();

  g.strokeStyle = hex;
  g.lineWidth = 11;
  g.beginPath();
  g.arc(128, 128, 102, 0, Math.PI * 2);
  g.stroke();

  g.fillStyle = '#1e242e';
  g.beginPath();
  g.arc(128, 128, 74, 0, Math.PI * 2);
  g.fill();

  g.strokeStyle = '#6b778a';
  g.lineWidth = 3;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    g.beginPath();
    g.moveTo(128 + Math.cos(a) * 18, 128 + Math.sin(a) * 18);
    g.lineTo(128 + Math.cos(a) * 71, 128 + Math.sin(a) * 71);
    g.stroke();
  }

  g.fillStyle = '#ef4444';
  g.beginPath();
  g.arc(128, 128, 14, 0, Math.PI * 2);
  g.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  return tex;
}

/** Woven fireproof FIA Brasil GP Nomex pit-crew suit texture (carbon side panels, gold chest/shoulder stripes, quilted seams & badge). */
function makeCrewSuitTex() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d');

  // Deep emerald fireproof Nomex base
  g.fillStyle = '#075c31';
  g.fillRect(0, 0, 256, 256);

  // Subtle quilted horizontal FIA baffle stitching
  for (let y = 0; y < 256; y += 16) {
    g.fillStyle = 'rgba(0,0,0,0.14)';
    g.fillRect(0, y, 256, 2);
    g.fillStyle = 'rgba(255,255,255,0.04)';
    g.fillRect(0, y + 2, 256, 1);
  }

  // Dark charcoal breathable carbon-knit torso side panels (UV x = 0..42, 108..148, 214..256)
  g.fillStyle = '#151b23';
  g.fillRect(0, 0, 34, 256);
  g.fillRect(102, 0, 52, 256);
  g.fillRect(222, 0, 34, 256);

  // Crisp gold/white chest & back racing stripes
  g.fillStyle = '#ffd000';
  g.fillRect(34, 72, 68, 14);
  g.fillRect(154, 72, 68, 14);
  g.fillStyle = '#f8fafc';
  g.fillRect(34, 88, 68, 4);
  g.fillRect(154, 88, 68, 4);

  // Dark FIA waist belt & brushed aluminum buckle
  g.fillStyle = '#0f141b';
  g.fillRect(0, 206, 256, 22);
  g.fillStyle = '#cbd5e1';
  g.fillRect(60, 210, 16, 14);

  // Subtle white "BRASIL" chest & back sponsor print
  g.fillStyle = 'rgba(248,250,252,0.92)';
  g.font = 'italic 900 13px -apple-system, sans-serif';
  g.textAlign = 'center';
  g.fillText('BRASIL GP', 68, 56);
  g.fillText('BRASIL GP', 188, 56);

  // Small red FIA fire-proof shoulder rescue tabs
  g.fillStyle = '#e10600';
  g.fillRect(38, 10, 16, 10);
  g.fillRect(82, 10, 16, 10);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Sleek modern F1 mechanic Bell-style carbon/emerald/gold helmet texture. */
function makeCrewHelmetTex() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d');
  // Gloss carbon-charcoal lower & pearl white upper crown with Brasil GP emerald/gold stripe!
  g.fillStyle = '#f1f5f9';
  g.fillRect(0, 0, 256, 128);
  g.fillStyle = '#121821';
  g.fillRect(0, 74, 256, 54);
  g.fillStyle = '#007a3d';
  g.fillRect(0, 28, 256, 16);
  g.fillStyle = '#ffd000';
  g.fillRect(0, 44, 256, 7);
  g.fillStyle = '#0b3b9c';
  g.fillRect(0, 66, 256, 8);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Soft radial ground ambient-occlusion disc under each mechanic's boots & detached tire. */
function makeGroundAoTex() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(0,0,0,0.72)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.34)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/**
 * Lazy-loaded, high-craft animated FIA Formula 1 Pit Crew & Detachable Wheel-Change Rig for BOX #12.
 * - ZERO geometries or draw calls exist at startup until the player first enters the pit lane!
 * - Kept `root.visible = false` (0 GPU draw calls) whenever `pit.phase === 'none'`, so normal racing FPS is untouched.
 * - Rear jack operator waits safely off to the left garage side (+X) during `entry` so the car NEVER drives over him!
 */
export class PitCrewRig {
  constructor(scene, track, boxS = 4260, workBoxOffset = 9.4, pitSide = null) {
    this.scene = scene;
    this.track = track;
    this.boxS = boxS;
    this.workBoxOffset = workBoxOffset;
    this.pitSide = pitSide ?? track?.pitConfig?.side ?? -1; // -1 = LEFT (Interlagos), +1 = RIGHT (Imola)
    // In local Three.js frame rotated by atan2(sp.fx, sp.fz): local +X = LEFT, local -X = RIGHT.
    // So garage building side is always gSign = -this.pitSide!
    this.gSign = -this.pitSide;

    this.root = new THREE.Group();
    this.root.visible = false;

    const sp = track.sampleSmoothAtS(boxS);
    const lat = this.pitSide * (sp.hw + workBoxOffset);
    this.root.position.set(
      sp.x + sp.rx * lat,
      sp.y + sp.ry * lat,
      sp.z + sp.rz * lat
    );
    this.root.rotation.order = 'YXZ';
    this.root.rotation.y = Math.atan2(sp.fx, sp.fz);
    this.root.rotation.x = -Math.asin(Math.max(-0.35, Math.min(0.35, sp.fy)));
    this.root.rotation.z = -sp.bank;

    this.sidewallTexCache = {};
    for (const [k, hex] of Object.entries(COMPOUND_HEX)) {
      this.sidewallTexCache[k] = makePitSidewallTex(hex);
    }

    const suitTex = makeCrewSuitTex();
    const helmetTex = makeCrewHelmetTex();
    const aoTex = makeGroundAoTex();

    // Shared realistic motorsport materials
    const carbonMat = new THREE.MeshStandardMaterial({ color: 0x151a22, roughness: 0.36, metalness: 0.55 });
    const alloyMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.25, metalness: 0.85 });
    const suitTorsoMat = new THREE.MeshStandardMaterial({ map: suitTex, roughness: 0.86, metalness: 0.02 });
    const suitLimbMat = new THREE.MeshStandardMaterial({ color: 0x075c31, roughness: 0.88, metalness: 0.02 });
    const darkPantMat = new THREE.MeshStandardMaterial({ color: 0x151b23, roughness: 0.88, metalness: 0.02 });
    const kneePadMat = new THREE.MeshStandardMaterial({ color: 0x0b0f16, roughness: 0.55, metalness: 0.18 });
    const accentMat = new THREE.MeshStandardMaterial({ color: 0xffd000, roughness: 0.38, metalness: 0.20 });
    const visorMat = new THREE.MeshPhysicalMaterial({ color: 0x071222, roughness: 0.06, metalness: 0.92, clearcoat: 1.0 });
    const helmetMat = new THREE.MeshPhysicalMaterial({ map: helmetTex, roughness: 0.16, metalness: 0.18, clearcoat: 0.95, clearcoatRoughness: 0.08 });
    const balaclavaMat = new THREE.MeshStandardMaterial({ color: 0x11161f, roughness: 0.94 });
    const gunBodyMat = new THREE.MeshStandardMaterial({ color: 0x1e2530, roughness: 0.28, metalness: 0.78 });
    const gunAccentMat = new THREE.MeshStandardMaterial({ color: 0xe10600, roughness: 0.32, metalness: 0.45 });
    const hoseMat = new THREE.MeshStandardMaterial({ color: 0x1b2029, roughness: 0.65, metalness: 0.12 });
    const jackMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.32, metalness: 0.58 });
    const treadMat = new THREE.MeshStandardMaterial({ color: 0x1c2026, roughness: 0.74, metalness: 0.05 });
    const bootMat = new THREE.MeshStandardMaterial({ color: 0x0f141b, roughness: 0.65, metalness: 0.12 });
    const gloveMat = new THREE.MeshStandardMaterial({ color: 0x111720, roughness: 0.82 });
    const aoMat = new THREE.MeshBasicMaterial({ map: aoTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });

    // 1. Overhead Carbon F1 Swing-Boom Pit Gantry + Coiled Air Hoses + Live FIA Traffic Light (RED -> AMBER -> GREEN!)
    const gSign = this.gSign;
    const gantry = new THREE.Group();
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.72, 0.30), carbonMat);
    post.position.set(gSign * 2.95, 1.86, 0.2); // stands on garage building side (+X left, -X right)
    gantry.add(post);

    const postStripe = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.85, 0.31), accentMat);
    postStripe.position.set(gSign * 2.95, 2.75, 0.2);
    gantry.add(postStripe);

    const boom = new THREE.Mesh(new THREE.BoxGeometry(3.65, 0.16, 0.24), carbonMat);
    boom.position.set(gSign * 1.22, 3.60, 0.2);
    gantry.add(boom);

    // Overhead twin parallel air-line manifold rails spanning left & right wheel hubs
    for (const sx of [-1.45, 1.45]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.09, 4.30), carbonMat);
      rail.position.set(sx, 3.44, -0.10);
      gantry.add(rail);
    }
    const crossA = new THREE.Mesh(new THREE.BoxGeometry(3.05, 0.09, 0.12), carbonMat);
    crossA.position.set(0, 3.44, 1.68);
    const crossB = crossA.clone();
    crossB.position.set(0, 3.44, -1.92);
    gantry.add(crossA, crossB);

    // 4 signature drooping black pneumatic wheel-gun air hoses hanging from overhead manifold toward each corner!
    for (const [hx, hz] of [[1.48, 1.68], [-1.48, 1.68], [1.48, -1.92], [-1.48, -1.92]]) {
      const side = Math.sign(hx);
      const hoseCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(hx, 3.42, hz),
        new THREE.Vector3(hx + side * 0.28, 2.25, hz - 0.14),
        new THREE.Vector3(hx + side * 0.22, 1.25, hz - 0.08),
        new THREE.Vector3(hx + side * 0.06, 0.62, hz),
      ]);
      const hose = new THREE.Mesh(new THREE.TubeGeometry(hoseCurve, 10, 0.017, 5, false), hoseMat);
      gantry.add(hose);
    }

    // Driver-facing release traffic light pod hung in front of the nose (clearly visible from T-CAM & Cockpit!)
    const lightArm = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.10, 2.35), carbonMat);
    lightArm.position.set(0, 3.44, 2.55);
    gantry.add(lightArm);

    const lightDrop = new THREE.Mesh(new THREE.BoxGeometry(0.075, 1.48, 0.075), carbonMat);
    lightDrop.position.set(0, 2.70, 3.65);
    gantry.add(lightDrop);

    const lightBox = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.30, 0.16), carbonMat);
    lightBox.position.set(0, 1.94, 3.65);
    gantry.add(lightBox);

    this.lightMats = {
      red: new THREE.MeshBasicMaterial({ color: 0xff1e2d }),
      amber: new THREE.MeshBasicMaterial({ color: 0x3a2a08 }),
      green: new THREE.MeshBasicMaterial({ color: 0x0a2e1a }),
    };
    const bulbGeo = new THREE.CircleGeometry(0.086, 14);
    for (const [k, bx] of [['red', 0.22], ['amber', 0.0], ['green', -0.22]]) {
      const bFront = new THREE.Mesh(bulbGeo, this.lightMats[k]);
      bFront.position.set(bx, 1.94, 3.56);
      bFront.rotation.y = Math.PI;
      gantry.add(bFront);
      const bBack = new THREE.Mesh(bulbGeo, this.lightMats[k]);
      bBack.position.set(bx, 1.94, 3.74);
      gantry.add(bBack);
    }
    const teamStripe = new THREE.Mesh(new THREE.BoxGeometry(0.80, 0.055, 0.17), accentMat);
    teamStripe.position.set(0, 2.11, 3.65);
    gantry.add(teamStripe);
    this.root.add(gantry);

    // 2. Shared Anatomical F1 Pit Mechanic Geometries (articulated 2-bone angled arms, knee pads, Bell helmet + visor + chin bar + radio earcups!)
    const pelvisGeo = new THREE.CylinderGeometry(0.155, 0.145, 0.14, 10);
    pelvisGeo.scale(1.12, 1.0, 0.78);
    const torsoGeo = new THREE.CylinderGeometry(0.195, 0.152, 0.44, 12);
    torsoGeo.scale(1.16, 1.0, 0.68);
    const shoulderGeo = new THREE.SphereGeometry(0.082, 9, 8);
    const neckGeo = new THREE.CylinderGeometry(0.062, 0.074, 0.10, 9);
    const headGeo = new THREE.SphereGeometry(0.132, 14, 10);
    headGeo.scale(0.92, 0.96, 1.12);
    const visorGeo = new THREE.CylinderGeometry(0.136, 0.136, 0.066, 14, 1, true, -0.84, 1.68);
    const chinGeo = new THREE.CylinderGeometry(0.128, 0.116, 0.058, 12, 1, true, -0.78, 1.56);
    const earCupGeo = new THREE.CylinderGeometry(0.040, 0.040, 0.022, 10);
    earCupGeo.rotateZ(Math.PI * 0.5);
    const thighGeo = new THREE.CylinderGeometry(0.078, 0.064, 0.36, 9);
    const kneeGeo = new THREE.SphereGeometry(0.064, 8, 6);
    const shinGeo = new THREE.CylinderGeometry(0.062, 0.050, 0.36, 9);
    const bootGeo = new THREE.BoxGeometry(0.105, 0.082, 0.245);
    const upperArmGeo = new THREE.CylinderGeometry(0.054, 0.046, 0.25, 8);
    upperArmGeo.rotateX(Math.PI * 0.5);
    const elbowGeo = new THREE.SphereGeometry(0.046, 7, 6);
    const foreArmGeo = new THREE.CylinderGeometry(0.044, 0.036, 0.24, 8);
    foreArmGeo.rotateX(Math.PI * 0.5);
    const gloveGeo = new THREE.SphereGeometry(0.048, 8, 6);
    const aoDiscGeo = new THREE.PlaneGeometry(0.92, 0.92);
    aoDiscGeo.rotateX(-Math.PI * 0.5);

    // Detailed pneumatic wheel gun (anodized body + red handle grip + steel drive socket!)
    const makeWheelGun = () => {
      const gun = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.052, 0.24, 10), gunBodyMat);
      body.rotation.x = Math.PI * 0.5;
      body.position.set(0, 0.02, 0.02);
      const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.038, 0.11, 10), alloyMat);
      socket.rotation.x = Math.PI * 0.5;
      socket.position.set(0, 0.02, 0.17);
      const gripL = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.11, 0.044), gunAccentMat);
      gripL.position.set(0, -0.055, -0.02);
      gripL.rotation.x = 0.24;
      const rearCap = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.03, 10), accentMat);
      rearCap.rotation.x = Math.PI * 0.5;
      rearCap.position.set(0, 0.02, -0.11);
      gun.add(body, socket, gripL, rearCap);
      return gun;
    };

    /** role: 'gunner' | 'carrier' | 'jack' | 'stabilizer' */
    const makeCrewFigure = (role = 'gunner') => {
      const fig = new THREE.Group();
      const crouched = role !== 'jack';
      const kneelOne = role === 'gunner';

      // Grounded boot contact shadow disc
      const ao = new THREE.Mesh(aoDiscGeo, aoMat);
      ao.position.set(0, 0.015, crouched ? 0.04 : 0.0);
      fig.add(ao);

      const hipY = kneelOne ? 0.44 : crouched ? 0.50 : 0.74;
      const upperBody = new THREE.Group();
      upperBody.position.set(0, hipY, 0);

      // Athletic split-stance legs (wheel gunners drop into an authentic deep one-knee F1 crouch!)
      for (const sx of [-0.115, 0.115]) {
        const isFrontLeg = sx > 0;
        const boot = new THREE.Mesh(bootGeo, bootMat);
        const shin = new THREE.Mesh(shinGeo, darkPantMat);
        const knee = new THREE.Mesh(kneeGeo, kneePadMat);
        const thigh = new THREE.Mesh(thighGeo, suitLimbMat);

        if (kneelOne) {
          if (isFrontLeg) {
            boot.position.set(sx + 0.02, 0.041, 0.18);
            shin.position.set(sx + 0.02, 0.22, 0.14);
            shin.rotation.x = -0.14;
            knee.position.set(sx + 0.02, 0.39, 0.12);
            thigh.position.set(sx + 0.01, 0.42, -0.02);
            thigh.rotation.x = -1.25;
          } else {
            boot.position.set(sx - 0.01, 0.041, -0.28);
            shin.position.set(sx - 0.01, 0.12, -0.11);
            shin.rotation.x = 1.28;
            knee.position.set(sx - 0.01, 0.075, 0.04);
            thigh.position.set(sx, 0.26, 0.01);
            thigh.rotation.x = -0.12;
          }
        } else if (crouched) {
          const zStag = isFrontLeg ? 0.08 : -0.06;
          boot.position.set(sx, 0.041, zStag - 0.02);
          shin.position.set(sx, 0.22, zStag + 0.03);
          shin.rotation.x = 0.32;
          knee.position.set(sx, 0.38, zStag + 0.09);
          thigh.position.set(sx, 0.44, zStag - 0.01);
          thigh.rotation.x = -0.82;
        } else {
          // Standing athletic wide-brace jack operator stance
          const zStag = isFrontLeg ? 0.12 : -0.12;
          boot.position.set(sx * 1.18, 0.041, zStag);
          shin.position.set(sx * 1.15, 0.22, zStag);
          shin.rotation.x = isFrontLeg ? -0.08 : 0.14;
          knee.position.set(sx * 1.12, 0.39, zStag + (isFrontLeg ? -0.01 : 0.03));
          thigh.position.set(sx * 1.06, 0.57, zStag * 0.5);
          thigh.rotation.x = isFrontLeg ? 0.18 : -0.20;
        }
        fig.add(boot, shin, knee, thigh);
      }

      const pelvis = new THREE.Mesh(pelvisGeo, darkPantMat);
      pelvis.position.set(0, 0.02, 0);
      upperBody.add(pelvis);

      const lean = kneelOne ? 0.46 : crouched ? 0.38 : 0.16;
      const torsoPivot = new THREE.Group();
      torsoPivot.rotation.x = lean;
      upperBody.add(torsoPivot);

      const torso = new THREE.Mesh(torsoGeo, suitTorsoMat);
      torso.position.set(0, 0.26, 0);
      torso.rotation.y = Math.PI * 0.5; // face front chest logo forward (+Z)!
      torsoPivot.add(torso);

      const neck = new THREE.Mesh(neckGeo, balaclavaMat);
      neck.position.set(0, 0.50, 0);
      torsoPivot.add(neck);

      // Head tilts upward slightly to counter torso forward lean so mechanic looks straight at the hub/car!
      const headGrp = new THREE.Group();
      headGrp.position.set(0, 0.61, 0.01);
      headGrp.rotation.x = -lean * 0.72;
      const head = new THREE.Mesh(headGeo, helmetMat);
      head.rotation.y = Math.PI * 0.5;
      headGrp.add(head);
      const visor = new THREE.Mesh(visorGeo, visorMat);
      visor.position.set(0, 0.01, 0.015);
      headGrp.add(visor);
      const chin = new THREE.Mesh(chinGeo, carbonMat);
      chin.position.set(0, -0.052, 0.022);
      headGrp.add(chin);
      for (const sx of [-0.125, 0.125]) {
        const ear = new THREE.Mesh(earCupGeo, carbonMat);
        ear.position.set(sx, -0.012, -0.01);
        headGrp.add(ear);
      }
      torsoPivot.add(headGrp);

      // Natural angled 2-segment arms (upper arm + elbow + inward-angled forearm + padded glove!)
      const arms = new THREE.Group();
      arms.position.set(0, 0.43, 0.02);
      arms.rotation.x = -lean * 0.52;
      const handSpread = role === 'carrier' ? 0.22 : role === 'jack' ? 0.18 : role === 'stabilizer' ? 0.24 : 0.045;
      const reachZ = role === 'carrier' ? 0.42 : role === 'jack' ? 0.40 : 0.39;

      for (const sx of [-1, 1]) {
        const sh = new THREE.Mesh(shoulderGeo, suitLimbMat);
        sh.position.set(sx * 0.205, 0.0, 0);
        arms.add(sh);

        const elbX = sx * (role === 'carrier' ? 0.28 : 0.24);
        const elbY = -0.10;
        const elbZ = 0.18;
        const ua = new THREE.Mesh(upperArmGeo, suitLimbMat);
        ua.position.set(0.5 * (sx * 0.205 + elbX), 0.5 * elbY, 0.5 * elbZ);
        ua.lookAt(arms.position.x + elbX, arms.position.y + elbY, arms.position.z + elbZ);
        // Simple local orientation along segment
        ua.rotation.set(Math.atan2(-elbY, elbZ), Math.atan2(elbX - sx * 0.205, elbZ), 0);
        arms.add(ua);

        const elb = new THREE.Mesh(elbowGeo, darkPantMat);
        elb.position.set(elbX, elbY, elbZ);
        arms.add(elb);

        const hX = sx * handSpread;
        const hY = role === 'jack' ? -0.16 : -0.06;
        const hZ = reachZ;
        const fa = new THREE.Mesh(foreArmGeo, suitLimbMat);
        fa.position.set(0.5 * (elbX + hX), 0.5 * (elbY + hY), 0.5 * (elbZ + hZ));
        fa.rotation.set(Math.atan2(-(hY - elbY), hZ - elbZ), Math.atan2(hX - elbX, hZ - elbZ), 0);
        arms.add(fa);

        const glv = new THREE.Mesh(gloveGeo, gloveMat);
        glv.position.set(hX, hY, hZ);
        arms.add(glv);
      }

      let gun = null;
      if (role === 'gunner') {
        gun = makeWheelGun();
        gun.position.set(0, -0.04, reachZ + 0.04);
        arms.add(gun);
      }

      torsoPivot.add(arms);
      fig.add(upperBody);
      return { fig, upperBody, torsoPivot, headGrp, arms, gun };
    };

    // 3. Detailed Quick-Lift Swivel Front & Rear F1 Jacks (twin tubular struts, T-bar handle, caster wheels & carbon lift paddle!)
    const makeQuickJack = (dirSign) => {
      const grp = new THREE.Group();
      const paddle = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.032, 0.30), carbonMat);
      paddle.position.set(0, 0.045, 0);
      const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.54, 8), alloyMat);
      axle.rotation.z = Math.PI * 0.5;
      axle.position.set(0, 0.055, dirSign * 0.16);
      grp.add(paddle, axle);
      for (const wx of [-0.25, 0.25]) {
        const cw = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.042, 10), treadMat);
        cw.rotation.z = Math.PI * 0.5;
        cw.position.set(wx, 0.056, dirSign * 0.16);
        grp.add(cw);
      }
      // Twin angled tubular lift handle arms converging to horizontal T-grip bar
      for (const sx of [-0.12, 0.12]) {
        const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.020, 1.24, 8), jackMat);
        strut.position.set(sx, 0.50, dirSign * 0.50);
        strut.rotation.x = dirSign * 0.64;
        grp.add(strut);
      }
      const tGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.020, 0.44, 8), bootMat);
      tGrip.rotation.z = Math.PI * 0.5;
      tGrip.position.set(0, 0.96, dirSign * 0.84);
      grp.add(tGrip);
      return grp;
    };

    this.frontJack = makeQuickJack(1);
    this.root.add(this.frontJack);
    this.frontJackMan = makeCrewFigure('jack');
    this.root.add(this.frontJackMan.fig);

    this.rearJack = makeQuickJack(-1);
    this.root.add(this.rearJack);
    this.rearJackMan = makeCrewFigure('jack');
    this.root.add(this.rearJackMan.fig);

    // 2 Mid-Car Sidepod Stabilizers (kneel beside sidepods during service to steady the car while up on jacks!)
    this.stabilizers = [-1, 1].map((side) => {
      const st = makeCrewFigure('stabilizer');
      st.fig.rotation.y = side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
      this.root.add(st.fig);
      return { side, ...st };
    });

    // 4. 4 Corners: Detached Old Slick + Incoming Fresh Slick + Wheel Gunner + Tire-ON Carrier + Tire-OFF Catcher!
    const wheelSpecs = [
      { idx: 0, side:  1, z:  1.68, x:  0.83, w: 0.305, r: 0.36, delay: 0.00 }, // FL
      { idx: 1, side: -1, z:  1.68, x: -0.83, w: 0.305, r: 0.36, delay: 0.05 }, // FR
      { idx: 2, side:  1, z: -1.92, x:  0.82, w: 0.405, r: 0.36, delay: 0.03 }, // RL
      { idx: 3, side: -1, z: -1.92, x: -0.82, w: 0.405, r: 0.36, delay: 0.08 }, // RR
    ];

    const tireAoGeo = new THREE.PlaneGeometry(0.64, 0.86);
    tireAoGeo.rotateX(-Math.PI * 0.5);

    const makeDetachedWheel = (width, radius, sidewallMat) => {
      const wg = new THREE.Group();
      const cylGeo = new THREE.CylinderGeometry(radius, radius, width, 24, 1, false);
      cylGeo.rotateZ(Math.PI * 0.5);
      wg.add(new THREE.Mesh(cylGeo, treadMat));

      const capGeo = new THREE.CircleGeometry(radius * 0.99, 24);
      const capL = new THREE.Mesh(capGeo, sidewallMat);
      capL.rotation.y = Math.PI * 0.5;
      capL.position.x = width * 0.505;
      wg.add(capL);

      const capR = new THREE.Mesh(capGeo, sidewallMat);
      capR.rotation.y = -Math.PI * 0.5;
      capR.position.x = -width * 0.505;
      wg.add(capR);

      const tAo = new THREE.Mesh(tireAoGeo, aoMat);
      tAo.position.set(0, -radius + 0.016, 0);
      wg.add(tAo);
      return wg;
    };

    this.oldSwMat = new THREE.MeshBasicMaterial({ map: this.sidewallTexCache.soft, transparent: true });
    this.newSwMat = new THREE.MeshBasicMaterial({ map: this.sidewallTexCache.medium, transparent: true });

    this.corners = wheelSpecs.map((ws) => {
      const oldWheel = makeDetachedWheel(ws.w, ws.r, this.oldSwMat);
      const newWheel = makeDetachedWheel(ws.w, ws.r, this.newSwMat);
      oldWheel.visible = false;
      newWheel.visible = false;
      this.root.add(oldWheel, newWheel);

      // Wheel-gunner kneels straight outside hub facing inward (-side)
      const gunner = makeCrewFigure('gunner');
      gunner.fig.rotation.y = ws.side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
      this.root.add(gunner.fig);

      // Tire-ON carrier crouches ahead of hub holding fresh slick squarely between both gloved hands
      const carrier = makeCrewFigure('carrier');
      carrier.fig.rotation.y = ws.side > 0 ? (-Math.PI * 0.5 - 0.36) : (Math.PI * 0.5 + 0.36);
      this.root.add(carrier.fig);

      // Tire-OFF mechanic crouches aft of hub to pull loosened old slick clear of the axle
      const catcher = makeCrewFigure('carrier');
      catcher.fig.rotation.y = ws.side > 0 ? (-Math.PI * 0.5 + 0.34) : (Math.PI * 0.5 - 0.34);
      this.root.add(catcher.fig);

      return { ...ws, oldWheel, newWheel, gunner, carrier, catcher };
    });

    // Subtle pneumatic wheel-gun puff rings (4 tiny discs, 0 extra lights!)
    const flashGeo = new THREE.RingGeometry(0.04, 0.15, 12);
    this.gunFlashes = this.corners.map((c) => {
      const fm = new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
      const mesh = new THREE.Mesh(flashGeo, fm);
      mesh.rotation.y = Math.PI * 0.5;
      mesh.position.set(c.side * (Math.abs(c.x) + c.w * 0.58), c.r, c.z);
      this.root.add(mesh);
      return { mesh, mat: fm };
    });

    this.jackLiftY = 0;
    this.scene.add(this.root);
    this._setLight('red');
    this._resetCrewWaiting();
  }

  _setLight(mode) {
    this.lightMats.red.color.setHex(mode === 'red' ? 0xff1e2d : 0x36090c);
    this.lightMats.amber.color.setHex(mode === 'amber' ? 0xffc800 : 0x3a2a08);
    this.lightMats.green.color.setHex(mode === 'green' ? 0x00ff7f : 0x0a2e1a);
  }

  /** Safe waiting positions while the car is driving INTO BOX #12 (rear jack man stands completely clear on the garage side!). */
  _resetCrewWaiting() {
    const gSign = this.gSign;
    this.jackLiftY = 0;
    // Front jack operator waits directly AHEAD of the stop mark (car nose stops at z=+2.68, jack paddle at z=+2.84!)
    this.frontJack.position.set(gSign * 0.10, 0, 2.86);
    this.frontJack.rotation.set(0, -gSign * 0.05, 0);
    this.frontJackMan.fig.position.set(gSign * 0.14, 0, 4.02);
    this.frontJackMan.fig.rotation.y = Math.PI;

    // Rear jack operator stands COMPLETELY CLEAR off to the garage side watching the car pull in (NEVER driven over!)
    this.rearJack.position.set(gSign * 1.58, 0, -2.62);
    this.rearJack.rotation.set(0, -gSign * 0.72, 0);
    this.rearJackMan.fig.position.set(gSign * 2.12, 0, -3.48);
    this.rearJackMan.fig.rotation.y = -gSign * 0.72;

    for (const st of this.stabilizers) {
      const extraEntrySide = st.side === -gSign ? 0.30 : 0; // extra clearance on track/fast-lane approach side!
      st.fig.position.set(st.side * (2.06 + extraEntrySide), 0, 0.16);
    }

    for (let i = 0; i < this.corners.length; i++) {
      const c = this.corners[i];
      const extraEntrySide = c.side === -gSign ? 0.28 : 0;
      c.oldWheel.visible = false;
      c.newWheel.visible = true;
      c.newWheel.position.set(c.side * (2.04 + extraEntrySide), c.r, c.z + 0.64);
      c.newWheel.rotation.set(0, c.side * -0.18, 0);
      c.gunner.fig.position.set(c.side * (2.02 + extraEntrySide), 0, c.z);
      c.carrier.fig.position.set(c.side * (2.42 + extraEntrySide), 0, c.z + 0.78);
      c.catcher.fig.position.set(c.side * (2.34 + extraEntrySide), 0, c.z - 0.78);
      this.gunFlashes[i].mat.opacity = 0;
    }
  }

  dispose() {
    if (this.scene && this.root) this.scene.remove(this.root);
    const geos = new Set();
    const mats = new Set();
    const texs = new Set();
    this.root?.traverse((obj) => {
      if (obj.geometry && !geos.has(obj.geometry)) {
        geos.add(obj.geometry);
        obj.geometry.dispose?.();
      }
      const list = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
      for (const m of list) {
        if (!m || mats.has(m)) continue;
        mats.add(m);
        if (m.map && !texs.has(m.map)) {
          texs.add(m.map);
          m.map.dispose?.();
        }
        m.dispose?.();
      }
    });
    for (const t of Object.values(this.sidewallTexCache || {})) {
      if (t && !texs.has(t)) t.dispose?.();
    }
  }

  /** Ensure real car wheels are always visible when not actively swapped! */
  restoreCarWheels(carModel) {
    if (!carModel || !carModel.wheelNodes) return;
    for (let i = 0; i < carModel.wheelNodes.length; i++) {
      if (carModel.wheelNodes[i]?.spinPivot) {
        carModel.wheelNodes[i].spinPivot.visible = true;
      }
    }
  }

  /** Hide pit crew completely (0 draw calls during normal racing!). */
  hide(carModel = null) {
    this.root.visible = false;
    this.jackLiftY = 0;
    if (carModel) this.restoreCarWheels(carModel);
  }

  /** Update animated pit crew, jacks, detached/incoming Pirelli slicks & overhead traffic light.
   *  Returns vertical chassis jack lift in meters so `carModel` smoothly rises & drops on the jacks! */
  update(pitState, carModel, prevCompound = 'soft', nextCompound = 'medium') {
    if (!pitState || pitState.phase === 'none') {
      this.hide(carModel);
      return 0;
    }

    this.root.visible = true;
    const oldTex = this.sidewallTexCache[prevCompound] || this.sidewallTexCache.soft;
    const newTex = this.sidewallTexCache[nextCompound] || this.sidewallTexCache.medium;
    if (this.oldSwMat.map !== oldTex) {
      this.oldSwMat.map = oldTex;
      this.oldSwMat.needsUpdate = true;
    }
    if (this.newSwMat.map !== newTex) {
      this.newSwMat.map = newTex;
      this.newSwMat.needsUpdate = true;
    }

    if (pitState.phase === 'entry') {
      this._setLight('red');
      this._resetCrewWaiting();
      this.restoreCarWheels(carModel);
      return 0;
    }

    if (pitState.phase === 'exit') {
      const gSign = this.gSign;
      this._setLight('green');
      this.restoreCarWheels(carModel);
      this.jackLiftY = 0;
      // Front jack man swings swivel jack wide to garage side well clear of the accelerating nose cone!
      this.frontJack.position.set(gSign * 1.68, 0, 3.22);
      this.frontJack.rotation.set(0, -gSign * 1.18, 0);
      this.frontJackMan.fig.position.set(gSign * 2.12, 0, 3.68);
      this.frontJackMan.fig.rotation.y = Math.PI - gSign * 0.65;
      // Rear jack man pulls straight back behind departing diffuser
      this.rearJack.position.set(0, 0, -2.98);
      this.rearJack.rotation.set(0, 0, 0);
      this.rearJackMan.fig.position.set(0, 0, -4.12);
      this.rearJackMan.fig.rotation.y = 0;

      for (const st of this.stabilizers) {
        st.fig.position.set(st.side * 2.15, 0, 0.16);
      }
      for (let i = 0; i < this.corners.length; i++) {
        const c = this.corners[i];
        c.oldWheel.visible = true;
        c.oldWheel.position.set(c.side * 2.24, c.r, c.z - 0.82);
        c.oldWheel.rotation.set(0, c.side * 0.25, 0);
        c.newWheel.visible = false;
        c.gunner.fig.position.set(c.side * 2.18, 0, c.z);
        c.carrier.fig.position.set(c.side * 2.44, 0, c.z + 0.76);
        c.catcher.fig.position.set(c.side * 2.60, 0, c.z - 0.90);
        this.gunFlashes[i].mat.opacity = 0;
      }
      return 0;
    }

    // phase === 'service': normalized progress p in [0 .. 1] over serviceDuration (~2.4 s)
    const dur = Math.max(0.8, pitState.serviceDuration || 2.4);
    const p = clamp01((pitState.serviceTimer || 0) / dur);

    if (p < 0.80) this._setLight('red');
    else if (p < 0.94) this._setLight('amber');
    else this._setLight('green');

    // Rear jack operator dashes smoothly in from his safe left-side waiting spot (+2.12 -> 0.0) in the first ~0.22s!
    const rearDash = easeOutCubic(p / 0.09);
    const liftUp = easeOutCubic((p - 0.06) / 0.10);
    const dropDown = easeInOut((p - 0.85) / 0.09);
    const jackFactor = clamp01(liftUp * (1 - dropDown));
    const dropBounce = p > 0.92 ? Math.sin(((p - 0.92) / 0.08) * Math.PI) * -0.014 : 0;
    const liftY = jackFactor * 0.082 + dropBounce;
    this.jackLiftY = liftY;

    // Front jack lifts under front wing, then swings wide sideways toward garage side right before GREEN release!
    const gSign = this.gSign;
    const swingOut = easeInOut((p - 0.88) / 0.12);
    this.frontJack.position.set(lerp(0.0, gSign * 1.62, swingOut), 0, 2.74 + swingOut * 0.44);
    this.frontJack.rotation.set(-jackFactor * 0.20, -gSign * swingOut * 1.12, 0);
    this.frontJackMan.fig.position.set(lerp(gSign * 0.02, gSign * 2.02, swingOut), 0, 3.92 - swingOut * 0.22);
    this.frontJackMan.fig.rotation.y = Math.PI - gSign * swingOut * 0.62;

    // Rear jack glides from safe garage-side waiting spot behind diffuser, lifts, drops & steps back!
    const rearPullBack = easeInOut((p - 0.88) / 0.12);
    this.rearJack.position.set(lerp(gSign * 1.58, 0.0, rearDash), 0, lerp(-2.62, -2.38, rearDash) - rearPullBack * 0.56);
    this.rearJack.rotation.set(jackFactor * 0.20, lerp(-gSign * 0.72, 0.0, rearDash), 0);
    this.rearJackMan.fig.position.set(lerp(gSign * 2.12, 0.0, rearDash), 0, lerp(-3.48, -3.56, rearDash) - rearPullBack * 0.52);
    this.rearJackMan.fig.rotation.y = lerp(-gSign * 0.72, 0.0, rearDash);

    // Mid-car stabilizers step in to steady sidepods while on jacks, then release!
    const stabIn = easeOutCubic(p / 0.12) * (1 - easeInOut((p - 0.84) / 0.16));
    for (const st of this.stabilizers) {
      st.fig.position.set(st.side * lerp(2.06, 1.38, stabIn), 0, 0.16);
    }

    // Per-corner synchronized Gunner + Tire-OFF Catcher + Tire-ON Carrier choreography!
    for (let i = 0; i < this.corners.length; i++) {
      const c = this.corners[i];
      const cp = clamp01((p - c.delay * 0.42) / (1 - c.delay * 0.42));
      const baseHubX = c.x;
      const baseHubY = c.r + liftY * 0.78;
      const realNode = carModel?.wheelNodes?.[c.idx];

      const gunBurst1 = cp >= 0.08 && cp <= 0.17 ? Math.sin(((cp - 0.08) / 0.09) * Math.PI) : 0;
      const gunBurst2 = cp >= 0.71 && cp <= 0.80 ? Math.sin(((cp - 0.71) / 0.09) * Math.PI) : 0;
      const flash = Math.max(gunBurst1, gunBurst2);
      this.gunFlashes[i].mat.opacity = flash * 0.88;
      this.gunFlashes[i].mesh.scale.setScalar(0.75 + flash * 0.65);
      this.gunFlashes[i].mesh.position.y = baseHubY;

      // Subtle authentic pneumatic gun recoil shudder while spinning the center-lock nut!
      const recoil = flash * Math.sin(p * 180 + i * 2) * 0.022;

      if (cp < 0.14) {
        if (realNode?.spinPivot) realNode.spinPivot.visible = true;
        c.oldWheel.visible = false;
        c.newWheel.visible = true;
        c.newWheel.position.set(c.side * 1.98, c.r, c.z + 0.62);
        c.newWheel.rotation.set(0, c.side * -0.18, 0);

        const approach = easeOutCubic(cp / 0.14);
        c.gunner.fig.position.set(c.side * (lerp(2.02, 1.48, approach) + recoil), 0, c.z);
        c.carrier.fig.position.set(c.side * lerp(2.42, 2.34, approach), 0, c.z + 0.76);
        c.catcher.fig.position.set(c.side * lerp(2.34, 1.66, approach), 0, c.z - 0.56);
      } else if (cp < 0.44) {
        if (realNode?.spinPivot) realNode.spinPivot.visible = false;
        const u = easeInOut((cp - 0.14) / 0.30);
        const owX = baseHubX + c.side * (u * 1.38);
        const owZ = c.z - u * 0.78;
        c.oldWheel.visible = true;
        c.oldWheel.position.set(owX, baseHubY - u * 0.04, owZ);
        c.oldWheel.rotation.set(-u * 0.45, c.side * u * 0.24, 0);

        // Tire-OFF catcher holds old slick cleanly between hands as he pulls back!
        c.catcher.fig.position.set(owX + c.side * 0.42, 0, owZ - 0.14);

        const prep = easeInOut((cp - 0.20) / 0.24);
        const nwX = c.side * lerp(1.98, 1.66, prep);
        const nwZ = c.z + lerp(0.62, 0.34, prep);
        c.newWheel.visible = true;
        c.newWheel.position.set(nwX, c.r + prep * 0.03, nwZ);
        c.newWheel.rotation.set(0, c.side * lerp(-0.18, -0.08, prep), 0);

        c.gunner.fig.position.set(c.side * lerp(1.48, 1.78, u), 0, c.z - 0.06);
        c.carrier.fig.position.set(nwX + c.side * 0.42, 0, nwZ + 0.14);
      } else if (cp < 0.74) {
        if (realNode?.spinPivot) realNode.spinPivot.visible = false;
        const u = easeInOut((cp - 0.44) / 0.30);
        const owX = baseHubX + c.side * 1.44;
        const owZ = c.z - 0.80;
        c.oldWheel.visible = true;
        c.oldWheel.position.set(owX, c.r, owZ);
        c.oldWheel.rotation.set(0, c.side * 0.24, 0);
        c.catcher.fig.position.set(owX + c.side * 0.42, 0, owZ - 0.14);

        // Tire-ON carrier smoothly pushes fresh compound-colored slick straight onto the exposed carbon brake rotor!
        const nwX = lerp(c.side * 1.66, baseHubX, u);
        const nwZ = lerp(c.z + 0.34, c.z, u);
        c.newWheel.visible = true;
        c.newWheel.position.set(nwX, lerp(c.r, baseHubY, u), nwZ);
        c.newWheel.rotation.set(u * 0.35, c.side * -0.07 * (1 - u), 0);

        c.gunner.fig.position.set(c.side * (lerp(1.78, 1.48, u) + recoil), 0, c.z - 0.04 * (1 - u));
        c.carrier.fig.position.set(nwX + c.side * lerp(0.42, 0.72, u), 0, nwZ + lerp(0.14, 0.46, u));
      } else {
        if (carModel && carModel._pitSwappedCompound !== nextCompound) {
          carModel.setCompound(nextCompound);
          carModel._pitSwappedCompound = nextCompound;
        }
        if (realNode?.spinPivot) realNode.spinPivot.visible = true;
        const owX = baseHubX + c.side * 1.48;
        const owZ = c.z - 0.82;
        c.oldWheel.visible = true;
        c.oldWheel.position.set(owX, c.r, owZ);
        c.newWheel.visible = false;

        const retreat = easeInOut((cp - 0.82) / 0.18);
        c.gunner.fig.position.set(c.side * (lerp(1.48, 2.16, retreat) + recoil), 0, c.z);
        c.carrier.fig.position.set(c.side * lerp(1.56, 2.44, retreat), 0, c.z + lerp(0.46, 0.76, retreat));
        c.catcher.fig.position.set(owX + c.side * (0.42 + retreat * 0.22), 0, owZ - 0.14);
      }
    }

    return liftY;
  }
}
