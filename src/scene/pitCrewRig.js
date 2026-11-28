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

/** Generate a crisp circular Pirelli-style sidewall ring texture for detached/incoming pit tires. */
function makePitSidewallTex(hex) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 256, 256);

  // Dark matte tire shoulder disc
  g.fillStyle = '#15181e';
  g.beginPath();
  g.arc(128, 128, 124, 0, Math.PI * 2);
  g.fill();

  // Colored compound stripe arc
  g.strokeStyle = hex;
  g.lineWidth = 11;
  g.beginPath();
  g.arc(128, 128, 102, 0, Math.PI * 2);
  g.stroke();

  // Inner metallic 18" rim cutout illusion
  g.fillStyle = '#1f2630';
  g.beginPath();
  g.arc(128, 128, 74, 0, Math.PI * 2);
  g.fill();

  g.strokeStyle = '#64748b';
  g.lineWidth = 3;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    g.beginPath();
    g.moveTo(128 + Math.cos(a) * 18, 128 + Math.sin(a) * 18);
    g.lineTo(128 + Math.cos(a) * 71, 128 + Math.sin(a) * 71);
    g.stroke();
  }

  // Center-lock nut
  g.fillStyle = '#ef4444';
  g.beginPath();
  g.arc(128, 128, 14, 0, Math.PI * 2);
  g.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  return tex;
}

/**
 * Lazy-loaded, ultra-lightweight animated F1 Pit Crew & Detachable Wheel-Change Rig for BOX #12.
 * - ZERO geometries or draw calls exist at startup until the player first enters the pit lane!
 * - Kept `root.visible = false` (0 GPU draw calls) whenever `pit.phase === 'none'`, so normal racing FPS is untouched.
 */
export class PitCrewRig {
  constructor(scene, track, boxS = 4260, workBoxOffset = 9.4) {
    this.scene = scene;
    this.track = track;
    this.boxS = boxS;
    this.workBoxOffset = workBoxOffset;

    this.root = new THREE.Group();
    this.root.visible = false;

    // Position the static BOX #12 overhead gantry & crew reference frame aligned to track slope & yaw
    const sp = track.sampleSmoothAtS(boxS);
    const lat = -(sp.hw + workBoxOffset);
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

    // Shared lightweight materials (minimal shaders & zero extra shadow-caster bloat!)
    const carbonMat = new THREE.MeshStandardMaterial({ color: 0x161b22, roughness: 0.42, metalness: 0.48 });
    const suitMat = new THREE.MeshStandardMaterial({ color: 0x007a3d, roughness: 0.72, metalness: 0.06 }); // Brasil GP emerald race suit
    const accentMat = new THREE.MeshStandardMaterial({ color: 0xffd000, roughness: 0.45, metalness: 0.15 });
    const visorMat = new THREE.MeshStandardMaterial({ color: 0x0b0f17, roughness: 0.12, metalness: 0.85 });
    const helmetMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.25, metalness: 0.25 });
    const gunMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.35, metalness: 0.65 });
    const jackMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.38, metalness: 0.55 });
    const treadMat = new THREE.MeshStandardMaterial({ color: 0x14171c, roughness: 0.88, metalness: 0.04 });

    // 1. Overhead Carbon Pit-Box Swing Boom & Live FIA Release Traffic Light (RED -> AMBER -> GREEN!)
    const gantry = new THREE.Group();
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.65, 0.28), carbonMat);
    post.position.set(2.85, 1.82, 0.2); // stands on garage side (+X = left in car/track local frame!)
    gantry.add(post);

    const boom = new THREE.Mesh(new THREE.BoxGeometry(3.55, 0.16, 0.24), carbonMat);
    boom.position.set(1.20, 3.55, 0.2);
    gantry.add(boom);

    const airBar = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.08, 4.15), carbonMat);
    airBar.position.set(0.0, 3.38, 0.0);
    gantry.add(airBar);

    // Driver-facing release traffic light pod hung in front of the nose (clearly visible from T-CAM & Cockpit!)
    const lightArm = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.10, 2.35), carbonMat);
    lightArm.position.set(0, 3.38, 2.45);
    gantry.add(lightArm);

    const lightDrop = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.45, 0.08), carbonMat);
    lightDrop.position.set(0, 2.66, 3.55);
    gantry.add(lightDrop);

    const lightBox = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.30, 0.16), carbonMat);
    lightBox.position.set(0, 1.92, 3.55);
    gantry.add(lightBox);

    this.lightMats = {
      red: new THREE.MeshBasicMaterial({ color: 0xff1e2d }),
      amber: new THREE.MeshBasicMaterial({ color: 0x3a2a08 }),
      green: new THREE.MeshBasicMaterial({ color: 0x0a2e1a }),
    };
    const bulbGeo = new THREE.CircleGeometry(0.085, 14);
    const bulbSpecs = [
      ['red', 0.22],
      ['amber', 0.0],
      ['green', -0.22],
    ];
    for (const [k, bx] of bulbSpecs) {
      const bFront = new THREE.Mesh(bulbGeo, this.lightMats[k]);
      bFront.position.set(bx, 1.92, 3.46);
      bFront.rotation.y = Math.PI; // faces rear (-Z) directly toward the driver!
      gantry.add(bFront);
      const bBack = new THREE.Mesh(bulbGeo, this.lightMats[k]);
      bBack.position.set(bx, 1.92, 3.64);
      gantry.add(bBack);
    }

    // Yellow-green team header decal strip on overhead bar
    const teamStripe = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.055, 0.17), accentMat);
    teamStripe.position.set(0, 2.09, 3.55);
    gantry.add(teamStripe);
    this.root.add(gantry);

    // 2. Helper for sleek low-poly rounded F1 pit mechanic figures (shared geometries, 0 draw calls while racing!)
    const bootMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.78 });
    const gloveMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.65 });
    const torsoGeo = new THREE.CylinderGeometry(0.19, 0.16, 0.50, 10);
    torsoGeo.scale(1.12, 1.0, 0.68);
    const shoulderGeo = new THREE.SphereGeometry(0.088, 8, 7);
    const stripeGeo = new THREE.CylinderGeometry(0.194, 0.184, 0.10, 10);
    stripeGeo.scale(1.13, 1.0, 0.70);
    const thighGeo = new THREE.CylinderGeometry(0.082, 0.070, 0.34, 8);
    const shinGeo = new THREE.CylinderGeometry(0.068, 0.056, 0.34, 8);
    const bootGeo = new THREE.BoxGeometry(0.12, 0.09, 0.24);
    const headGeo = new THREE.SphereGeometry(0.145, 12, 10);
    const visorGeo = new THREE.CylinderGeometry(0.149, 0.149, 0.072, 12, 1, true, -0.78, 1.56);
    const armGeo = new THREE.CylinderGeometry(0.054, 0.044, 0.44, 8);
    armGeo.rotateX(Math.PI * 0.5);
    const gloveGeo = new THREE.SphereGeometry(0.052, 7, 6);

    const makeCrewFigure = (crouched = true, hasGun = false) => {
      const fig = new THREE.Group();
      const hipY = crouched ? 0.46 : 0.70;
      for (const sx of [-0.115, 0.115]) {
        const boot = new THREE.Mesh(bootGeo, bootMat);
        boot.position.set(sx, 0.045, crouched ? -0.10 : 0.03);
        fig.add(boot);

        const shin = new THREE.Mesh(shinGeo, suitMat);
        shin.position.set(sx, crouched ? 0.22 : 0.24, crouched ? -0.02 : 0.0);
        shin.rotation.x = crouched ? 0.42 : 0.05;
        fig.add(shin);

        const thigh = new THREE.Mesh(thighGeo, suitMat);
        thigh.position.set(sx, crouched ? 0.41 : 0.54, crouched ? -0.01 : 0.0);
        thigh.rotation.x = crouched ? -0.58 : -0.04;
        fig.add(thigh);
      }
      const torso = new THREE.Mesh(torsoGeo, suitMat);
      torso.position.set(0, hipY + 0.26, crouched ? 0.06 : 0);
      torso.rotation.x = crouched ? 0.42 : 0.08;
      fig.add(torso);

      const belt = new THREE.Mesh(stripeGeo, accentMat);
      belt.position.set(0, hipY + 0.30, crouched ? 0.08 : 0);
      belt.rotation.x = crouched ? 0.42 : 0.08;
      fig.add(belt);

      for (const sx of [-0.20, 0.20]) {
        const sh = new THREE.Mesh(shoulderGeo, suitMat);
        sh.position.set(sx, hipY + 0.45, crouched ? 0.14 : 0.02);
        fig.add(sh);
      }

      const head = new THREE.Mesh(headGeo, helmetMat);
      head.position.set(0, hipY + 0.64, crouched ? 0.20 : 0.02);
      fig.add(head);

      const visor = new THREE.Mesh(visorGeo, visorMat);
      visor.position.set(0, hipY + 0.64, crouched ? 0.20 : 0.02);
      fig.add(visor);

      const arms = new THREE.Group();
      arms.position.set(0, hipY + 0.42, crouched ? 0.15 : 0.04);
      for (const sx of [-0.20, 0.20]) {
        const arm = new THREE.Mesh(armGeo, suitMat);
        arm.position.set(sx, -0.03, 0.19);
        arms.add(arm);
        const glove = new THREE.Mesh(gloveGeo, gloveMat);
        glove.position.set(sx, -0.03, 0.41);
        arms.add(glove);
      }
      if (hasGun) {
        const gun = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 0.28), gunMat);
        gun.position.set(0, -0.03, 0.40);
        arms.add(gun);
      }
      fig.add(arms);
      return { fig, arms };
    };

    // 3. Animated Front & Rear Quick-Lift Jacks + Jack Men
    this.frontJack = new THREE.Group();
    const fBlade = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.035, 0.32), jackMat);
    fBlade.position.set(0, 0.04, 0);
    const fHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 1.38, 7), jackMat);
    fHandle.position.set(0, 0.56, 0.55);
    fHandle.rotation.x = 0.68;
    const fWheels = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.52, 8), treadMat);
    fWheels.rotation.z = Math.PI * 0.5;
    fWheels.position.set(0, 0.055, 0.14);
    this.frontJack.add(fBlade, fHandle, fWheels);
    this.frontJack.position.set(0, 0, 2.86);
    this.root.add(this.frontJack);

    this.frontJackMan = makeCrewFigure(false, false);
    this.frontJackMan.fig.position.set(0.32, 0, 3.72);
    this.frontJackMan.fig.rotation.y = Math.PI + 0.12;
    this.root.add(this.frontJackMan.fig);

    this.rearJack = new THREE.Group();
    const rBlade = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.04, 0.28), jackMat);
    rBlade.position.set(0, 0.08, 0);
    const rHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 1.25, 7), jackMat);
    rHandle.position.set(0, 0.56, -0.48);
    rHandle.rotation.x = -0.64;
    this.rearJack.add(rBlade, rHandle);
    this.rearJack.position.set(0, 0, -2.42);
    this.root.add(this.rearJack);

    this.rearJackMan = makeCrewFigure(false, false);
    this.rearJackMan.fig.position.set(0, 0, -3.22);
    this.rearJackMan.fig.rotation.y = 0;
    this.root.add(this.rearJackMan.fig);

    // 4. Car-Attached Wheel Swap Group (4 outgoing old slicks + 4 incoming fresh slicks + 8 corner mechanics!)
    // Local car frame: +Z = forward, +X = LEFT, -X = RIGHT
    const wheelSpecs = [
      { idx: 0, side:  1, z:  1.68, x:  0.83, w: 0.305, r: 0.36, delay: 0.00 }, // FL
      { idx: 1, side: -1, z:  1.68, x: -0.83, w: 0.305, r: 0.36, delay: 0.05 }, // FR
      { idx: 2, side:  1, z: -1.92, x:  0.82, w: 0.405, r: 0.36, delay: 0.03 }, // RL
      { idx: 3, side: -1, z: -1.92, x: -0.82, w: 0.405, r: 0.36, delay: 0.08 }, // RR
    ];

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
      const gunner = makeCrewFigure(true, true);
      gunner.fig.rotation.y = ws.side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
      this.root.add(gunner.fig);

      // Tire-on carrier holds fresh slick slightly ahead of hub ready to swing onto axle!
      const carrier = makeCrewFigure(true, false);
      carrier.fig.rotation.y = ws.side > 0 ? (-Math.PI * 0.5 - 0.35) : (Math.PI * 0.5 + 0.35);
      this.root.add(carrier.fig);

      return { ...ws, oldWheel, newWheel, gunner, carrier };
    });

    // Reusable subtle pneumatic wheel-gun puff/spark flash rings (4 tiny discs, 0 extra lights!)
    const flashGeo = new THREE.RingGeometry(0.04, 0.14, 12);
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

  _resetCrewWaiting() {
    this.jackLiftY = 0;
    this.frontJack.position.set(0.45, 0, 3.05);
    this.frontJack.rotation.set(0, -0.25, 0);
    this.frontJackMan.fig.position.set(0.68, 0, 3.85);
    this.rearJack.position.set(0, 0, -2.75);
    this.rearJack.rotation.set(0, 0, 0);
    this.rearJackMan.fig.position.set(0, 0, -3.55);

    for (let i = 0; i < this.corners.length; i++) {
      const c = this.corners[i];
      c.oldWheel.visible = false;
      c.newWheel.visible = true;
      // Hold fresh incoming tires visibly waiting alongside each corner as the driver rolls in!
      c.newWheel.position.set(c.side * 1.92, c.r, c.z + 0.62);
      c.newWheel.rotation.set(0, c.side * -0.18, 0);
      c.gunner.fig.position.set(c.side * 1.88, 0, c.z - 0.04);
      c.carrier.fig.position.set(c.side * 2.18, 0, c.z + 0.72);
      this.gunFlashes[i].mat.opacity = 0;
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
      this._setLight('green');
      this.restoreCarWheels(carModel);
      this.jackLiftY = 0;
      // Front jack man swings wide clear of the nose cone so the car drives cleanly past!
      this.frontJack.position.set(1.55, 0, 3.25);
      this.frontJack.rotation.set(0, -1.15, 0);
      this.frontJackMan.fig.position.set(1.92, 0, 3.65);
      this.rearJack.position.set(0, 0, -2.95);
      this.rearJackMan.fig.position.set(0, 0, -3.72);
      for (let i = 0; i < this.corners.length; i++) {
        const c = this.corners[i];
        c.oldWheel.visible = true;
        c.oldWheel.position.set(c.side * 2.28, c.r, c.z - 0.85);
        c.oldWheel.rotation.set(0, c.side * 0.25, 0);
        c.newWheel.visible = false;
        c.gunner.fig.position.set(c.side * 2.15, 0, c.z - 0.12);
        c.carrier.fig.position.set(c.side * 2.35, 0, c.z + 0.65);
        this.gunFlashes[i].mat.opacity = 0;
      }
      return 0;
    }

    // phase === 'service': normalized progress p in [0 .. 1] over serviceDuration (~2.4 s)
    const dur = Math.max(0.8, pitState.serviceDuration || 2.4);
    const p = clamp01((pitState.serviceTimer || 0) / dur);

    // Overhead release traffic light progression
    if (p < 0.80) this._setLight('red');
    else if (p < 0.94) this._setLight('amber');
    else this._setLight('green');

    // Front & rear quick-lift jacks rise smoothly (0.04..0.15), hold aloft (0.15..0.85), drop sharply (0.85..0.94)
    const liftUp = easeOutCubic((p - 0.04) / 0.11);
    const dropDown = easeInOut((p - 0.85) / 0.09);
    const jackFactor = clamp01(liftUp * (1 - dropDown));
    // Crisp suspension settle bounce right when dropped onto asphalt!
    const dropBounce = p > 0.92 ? Math.sin(((p - 0.92) / 0.08) * Math.PI) * -0.014 : 0;
    const liftY = jackFactor * 0.082 + dropBounce;
    this.jackLiftY = liftY;

    // Front jack slides under front wing nose then swings sideways right before green release
    const swingOut = easeInOut((p - 0.89) / 0.11);
    this.frontJack.position.set(swingOut * 1.48, 0, 2.74 + swingOut * 0.45);
    this.frontJack.rotation.set(-jackFactor * 0.24, -swingOut * 1.05, 0);
    this.frontJackMan.fig.position.set(0.24 + swingOut * 1.55, 0, 3.62);

    this.rearJack.position.set(0, 0, -2.38 - swingOut * 0.45);
    this.rearJack.rotation.set(jackFactor * 0.22, 0, 0);
    this.rearJackMan.fig.position.set(0, 0, -3.18 - swingOut * 0.42);

    // Per-corner synchronized tire pull-off & fresh tire fitment!
    for (let i = 0; i < this.corners.length; i++) {
      const c = this.corners[i];
      const cp = clamp01((p - c.delay * 0.45) / (1 - c.delay * 0.45));
      const baseHubX = c.x;
      const baseHubY = c.r + liftY * 0.78;
      const realNode = carModel?.wheelNodes?.[c.idx];

      // Timeline per wheel:
      // 0.00..0.14: Gunner darts in & loosens center-lock nut (puff flash!)
      // 0.14..0.44: Real spinPivot hides; OLD wheel pulls outward & backward off the exposed carbon rotor!
      // 0.44..0.72: NEW colored wheel swings inward & seats squarely onto the brake hub!
      // 0.72..0.84: Gunner tightens center-lock nut (2nd puff flash!), real wheel swaps texture & reappears!
      // 0.84..1.00: Crew steps back clear of car for green-light launch!
      const gunBurst1 = cp >= 0.08 && cp <= 0.17 ? Math.sin(((cp - 0.08) / 0.09) * Math.PI) : 0;
      const gunBurst2 = cp >= 0.71 && cp <= 0.80 ? Math.sin(((cp - 0.71) / 0.09) * Math.PI) : 0;
      const flash = Math.max(gunBurst1, gunBurst2);
      this.gunFlashes[i].mat.opacity = flash * 0.85;
      this.gunFlashes[i].mesh.scale.setScalar(0.75 + flash * 0.65);
      this.gunFlashes[i].mesh.position.y = baseHubY;

      if (cp < 0.14) {
        if (realNode?.spinPivot) realNode.spinPivot.visible = true;
        c.oldWheel.visible = false;
        c.newWheel.visible = true;
        c.newWheel.position.set(c.side * 1.92, c.r, c.z + 0.60);
        c.newWheel.rotation.set(0, c.side * -0.16, 0);

        const approach = easeOutCubic(cp / 0.14);
        c.gunner.fig.position.set(c.side * (1.88 - approach * 0.40), 0, c.z);
        c.carrier.fig.position.set(c.side * 2.15, 0, c.z + 0.68);
      } else if (cp < 0.44) {
        if (realNode?.spinPivot) realNode.spinPivot.visible = false;
        const u = easeInOut((cp - 0.14) / 0.30);
        c.oldWheel.visible = true;
        c.oldWheel.position.set(
          baseHubX + c.side * (u * 1.38),
          baseHubY - u * 0.04,
          c.z - u * 0.72
        );
        c.oldWheel.rotation.set(-u * 0.45, c.side * u * 0.24, 0);

        // Fresh tire carrier steps closer waiting for the hub to clear
        const prep = easeInOut((cp - 0.22) / 0.22);
        c.newWheel.visible = true;
        c.newWheel.position.set(
          c.side * (1.92 - prep * 0.26),
          c.r + prep * 0.03,
          c.z + 0.60 * (1 - prep * 0.42)
        );
        c.newWheel.rotation.set(0, c.side * -0.14 * (1 - prep * 0.5), 0);

        c.gunner.fig.position.set(c.side * (1.48 + u * 0.28), 0, c.z - 0.10);
        c.carrier.fig.position.set(c.side * (2.15 - prep * 0.24), 0, c.z + 0.68 - prep * 0.25);
      } else if (cp < 0.74) {
        if (realNode?.spinPivot) realNode.spinPivot.visible = false;
        const u = easeInOut((cp - 0.44) / 0.30);
        // Old tire stays visibly pulled out beside the rear carrier
        c.oldWheel.visible = true;
        c.oldWheel.position.set(baseHubX + c.side * 1.44, c.r, c.z - 0.78);
        c.oldWheel.rotation.set(0, c.side * 0.24, 0);

        // Fresh new-compound tire slides cleanly inward onto the exposed glowing carbon brake rotor!
        c.newWheel.visible = true;
        c.newWheel.position.set(
          c.side * 1.66 * (1 - u) + baseHubX * u,
          c.r * (1 - u) + baseHubY * u,
          (c.z + 0.35) * (1 - u) + c.z * u
        );
        c.newWheel.rotation.set(u * 0.35, c.side * -0.07 * (1 - u), 0);

        c.gunner.fig.position.set(c.side * (1.76 - u * 0.26), 0, c.z - 0.04 * (1 - u));
        c.carrier.fig.position.set(c.side * (1.91 - u * 0.22), 0, c.z + 0.43 * (1 - u * 0.5));
      } else {
        // Seated! Swap car's live compound sidewall & restore full high-detail wheel
        if (carModel && carModel._pitSwappedCompound !== nextCompound) {
          carModel.setCompound(nextCompound);
          carModel._pitSwappedCompound = nextCompound;
        }
        if (realNode?.spinPivot) realNode.spinPivot.visible = true;
        c.oldWheel.visible = true;
        c.oldWheel.position.set(baseHubX + c.side * 1.50, c.r, c.z - 0.82);
        c.newWheel.visible = false;

        const retreat = easeInOut((cp - 0.82) / 0.18);
        c.gunner.fig.position.set(c.side * (1.50 + retreat * 0.65), 0, c.z - retreat * 0.12);
        c.carrier.fig.position.set(c.side * (1.69 + retreat * 0.66), 0, c.z + 0.22 + retreat * 0.45);
      }
    }

    return liftY;
  }
}
