import * as THREE from 'three';
import { SURFACE } from '../track/trackSpline.js';

const MAX_SKID_QUADS = 2200;
const MAX_SMOKE = 260;
const MAX_SPARKS = 80;
const MAX_DEBRIS = 72;

export class VFXSystem {
  constructor(scene, smokeMap, skidMap) {
    this.scene = scene;

    // 1. Smooth Rubber-Streaked Skidmark Ribbons (UV mapped + alpha fade endpoints = zero scotch-tape look!)
    const pos = new Float32Array(MAX_SKID_QUADS * 6 * 3);
    const uv = new Float32Array(MAX_SKID_QUADS * 6 * 2);
    const col = new Float32Array(MAX_SKID_QUADS * 6 * 4);
    this.skidGeo = new THREE.BufferGeometry();
    this.skidGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.skidGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    this.skidGeo.setAttribute('color', new THREE.BufferAttribute(col, 4));
    this.skidMat = new THREE.MeshBasicMaterial({
      map: skidMap || null,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      side: THREE.DoubleSide,
    });
    this.skidMesh = new THREE.Mesh(this.skidGeo, this.skidMat);
    this.skidMesh.frustumCulled = false;
    scene.add(this.skidMesh);

    this.skidCursor = 0;
    this.prevWheel = [null, null, null, null];

    // 2. Wispy FBM Turbulent Tire Smoke / Lockup Plumes / Gravel Dust (rotated organic sprites!)
    this.smokePool = [];
    for (let i = 0; i < MAX_SMOKE; i++) {
      const mat = new THREE.SpriteMaterial({
        map: smokeMap,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sp = new THREE.Sprite(mat);
      sp.visible = false;
      scene.add(sp);
      this.smokePool.push({
        sprite: sp,
        vx: 0, vy: 0, vz: 0,
        curlPhase: Math.random() * Math.PI * 2,
        curlAmp: 0,
        rotSpeed: 0,
        age: 1,
        life: 1,
        size0: 0.45,
        size1: 2.8,
        alpha0: 0.55,
      });
    }
    this.smokeCursor = 0;
    this.smokeAccum = 0;
    this.aiSmokeAccum = 0;

    // 3. Elongated Additive Titanium Floor-Plank Spark Streaks (InstancedMesh!)
    const sparkGeo = new THREE.BoxGeometry(0.032, 0.025, 0.55);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffd25a,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkInst = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARKS);
    this.sparkInst.frustumCulled = false;
    this._sparkDummy = new THREE.Object3D();
    scene.add(this.sparkInst);

    this.sparks = Array.from({ length: MAX_SPARKS }, () => ({
      x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, age: 1, life: 0.25,
    }));
    this.sparkCursor = 0;
    this._hideAllSparks();

    // 4. Flying Tumbling Carbon-Fiber & Livery Paint Debris Chips on heavy impacts (1 InstancedMesh draw call!)
    const shardShape = new THREE.Shape();
    shardShape.moveTo(-0.085, -0.032);
    shardShape.lineTo(0.068, -0.048);
    shardShape.lineTo(0.095, 0.018);
    shardShape.lineTo(-0.015, 0.052);
    shardShape.lineTo(-0.092, 0.022);
    shardShape.closePath();
    const debrisGeo = new THREE.ExtrudeGeometry(shardShape, {
      depth: 0.012,
      bevelEnabled: false,
    });
    debrisGeo.center();
    const debrisMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
    });
    this.debrisInst = new THREE.InstancedMesh(debrisGeo, debrisMat, MAX_DEBRIS);
    this.debrisInst.frustumCulled = false;
    this.debrisInst.visible = false;
    this._debrisDummy = new THREE.Object3D();
    this._debrisColor = new THREE.Color();
    scene.add(this.debrisInst);

    this.debris = Array.from({ length: MAX_DEBRIS }, () => ({
      active: false,
      x: 0, y: -999, z: 0, groundY: 0,
      vx: 0, vy: 0, vz: 0,
      rx: 0, ry: 0, rz: 0,
      vrx: 0, vry: 0, vrz: 0,
      sx: 1, sy: 1, sz: 1,
      flutterPhase: 0,
      age: 0, life: 2.8,
    }));
    this.debrisCursor = 0;
    this.activeDebrisCount = 0;
    this._hideAllDebris();
  }

  _hideAllDebris() {
    this._debrisDummy.position.set(0, -999, 0);
    this._debrisDummy.scale.set(0.0001, 0.0001, 0.0001);
    this._debrisDummy.updateMatrix();
    this._debrisColor.setHex(0x1f242d);
    for (let i = 0; i < MAX_DEBRIS; i++) {
      this.debrisInst.setMatrixAt(i, this._debrisDummy.matrix);
      this.debrisInst.setColorAt(i, this._debrisColor);
    }
    this.debrisInst.instanceMatrix.needsUpdate = true;
    if (this.debrisInst.instanceColor) this.debrisInst.instanceColor.needsUpdate = true;
    this.debrisInst.visible = false;
  }

  /** Scatter fluttering, tumbling carbon-fiber & painted livery shards on firm/heavy impacts (cosmetic only — no car damage!) */
  emitCarbonDebris(x, groundY, z, vx, vz, intensity = 0.6, tintHexA = 0x0b7a3e, tintHexB = 0x252c37) {
    const k = Math.max(0.15, Math.min(1.0, intensity));
    const count = Math.min(28, Math.max(3, Math.round(3 + k * 23)));
    const carbonPalette = [0x171b22, 0x212731, 0x2d3542, 0x11141a];
    for (let i = 0; i < count; i++) {
      const idx = this.debrisCursor;
      this.debrisCursor = (this.debrisCursor + 1) % MAX_DEBRIS;
      const p = this.debris[idx];
      if (!p.active) this.activeDebrisCount++;
      p.active = true;
      const spreadAng = Math.random() * Math.PI * 2;
      const burstSpd = (1.6 + Math.random() * (4.8 + k * 8.2));
      p.x = x + (Math.random() - 0.5) * 0.42;
      p.groundY = groundY;
      p.y = groundY + 0.16 + Math.random() * 0.42;
      p.z = z + (Math.random() - 0.5) * 0.42;
      p.vx = vx * (0.35 + Math.random() * 0.45) + Math.cos(spreadAng) * burstSpd;
      p.vy = 2.1 + Math.random() * (3.6 + k * 4.8);
      p.vz = vz * (0.35 + Math.random() * 0.45) + Math.sin(spreadAng) * burstSpd;
      p.rx = Math.random() * Math.PI * 2;
      p.ry = Math.random() * Math.PI * 2;
      p.rz = Math.random() * Math.PI * 2;
      p.vrx = (Math.random() - 0.5) * 24;
      p.vry = (Math.random() - 0.5) * 24;
      p.vrz = (Math.random() - 0.5) * 24;
      const baseSz = 0.48 + Math.random() * (0.85 + k * 0.55);
      p.sx = baseSz * (0.7 + Math.random() * 0.85);
      p.sy = baseSz * (0.55 + Math.random() * 0.75);
      p.sz = 0.7 + Math.random() * 0.6;
      p.flutterPhase = Math.random() * Math.PI * 2;
      p.age = 0;
      p.life = 2.2 + Math.random() * 1.6;

      // ~68% raw dark carbon-fiber weave shards + ~32% painted livery flecks from the two cars!
      const roll = Math.random();
      const hex = roll < 0.68
        ? carbonPalette[i % carbonPalette.length]
        : (roll < 0.84 ? tintHexA : tintHexB);
      this._debrisColor.setHex(hex);
      this.debrisInst.setColorAt(idx, this._debrisColor);
    }
    if (this.debrisInst.instanceColor) this.debrisInst.instanceColor.needsUpdate = true;
    this.debrisInst.visible = true;
  }

  _hideAllSparks() {
    this._sparkDummy.position.set(0, -999, 0);
    this._sparkDummy.scale.set(0.001, 0.001, 0.001);
    this._sparkDummy.updateMatrix();
    for (let i = 0; i < MAX_SPARKS; i++) this.sparkInst.setMatrixAt(i, this._sparkDummy.matrix);
    this.sparkInst.instanceMatrix.needsUpdate = true;
  }

  resetMarks() {
    this.prevWheel = [null, null, null, null];
  }

  /** Burst of titanium/carbon sparks & rubber dust right at a car-to-car contact point */
  emitContactSparks(x, y, z, vx, vz, intensity = 0.5) {
    const k = Math.max(0.15, Math.min(1.0, intensity));
    const count = Math.min(12, Math.max(2, Math.round(k * 10)));
    for (let i = 0; i < count; i++) {
      this._spawnSpark(
        x + (Math.random() - 0.5) * 0.25,
        y + 0.18 + Math.random() * 0.24,
        z + (Math.random() - 0.5) * 0.25,
        vx * 0.55 + (Math.random() - 0.5) * (6 + k * 7),
        1.6 + Math.random() * (2.6 + k * 2.5),
        vz * 0.55 + (Math.random() - 0.5) * (6 + k * 7)
      );
    }
    if (k > 0.28) {
      this._spawnSmoke(
        x, y + 0.25, z,
        vx * 0.22 + (Math.random() - 0.5) * 2.4,
        1.1 + Math.random() * 0.9,
        vz * 0.22 + (Math.random() - 0.5) * 2.4,
        0.48, 2.25, Math.min(0.48, 0.18 + k * 0.30),
        0xcbd5e1, 0.58
      );
    }
  }

  /** Dramatic swirling rubber smoke plumes behind spinning, sliding, or hard-locking AI rival cars! */
  emitAISmoke(dt, aiManager, weatherPreset = 'golden') {
    if (!aiManager || !aiManager.visible || !aiManager.cars || !aiManager.cars.length) return;
    const tint = weatherPreset === 'golden' ? 0xf5e9da : weatherPreset === 'overcast' ? 0xcad3de : 0xedf2f7;
    let hottest = 0;
    for (let i = 0; i < aiManager.cars.length; i++) {
      const c = aiManager.cars[i];
      if (!c || c.gridHold || c.speed < 4.5) continue;
      const slipSin = Math.abs(Math.sin(c.spinAngle || 0));
      const spinAmt = Math.max(0, Math.min(1, (slipSin - 0.16) / 0.52));
      const slideAmt = Math.max(0, Math.min(1, (Math.abs(c.latKnockVel || 0) - 2.6) / 6.2));
      const lockAmt = Math.max(0, Math.min(1, ((c.decelNow || 0) - 39) / 15)) * 0.42;
      const amt = Math.max(spinAmt, slideAmt, lockAmt);
      if (amt > hottest) hottest = amt;
    }
    if (hottest <= 0.08) return;
    this.aiSmokeAccum = (this.aiSmokeAccum || 0) + dt * (10 + hottest * 26);
    if (this.aiSmokeAccum < 1) return;
    this.aiSmokeAccum = Math.min(2, this.aiSmokeAccum - 1);

    for (let i = 0; i < aiManager.cars.length; i++) {
      const c = aiManager.cars[i];
      if (!c || c.gridHold || c.speed < 4.5) continue;
      const slipSin = Math.abs(Math.sin(c.spinAngle || 0));
      const spinAmt = Math.max(0, Math.min(1, (slipSin - 0.16) / 0.52));
      const slideAmt = Math.max(0, Math.min(1, (Math.abs(c.latKnockVel || 0) - 2.6) / 6.2));
      const lockAmt = Math.max(0, Math.min(1, ((c.decelNow || 0) - 39) / 15)) * 0.42;
      const amt = Math.max(spinAmt, slideAmt, lockAmt);
      if (amt <= 0.08) continue;

      const yaw = c.yaw ?? 0;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const rx = -fz, rz = fx;
      const side = Math.random() > 0.5 ? 0.80 : -0.80;
      const isLock = lockAmt > spinAmt && lockAmt > slideAmt;
      const along = isLock ? 1.55 : -1.78;
      const wy = Number.isFinite(c.worldY) ? c.worldY : 0;
      this._spawnSmoke(
        c.worldX + fx * along + rx * side + (Math.random() - 0.5) * 0.22,
        wy + 0.14 + Math.random() * 0.12,
        c.worldZ + fz * along + rz * side + (Math.random() - 0.5) * 0.22,
        -fx * c.speed * 0.08 + (Math.random() - 0.5) * 2.2,
        0.95 + Math.random() * 1.15,
        -fz * c.speed * 0.08 + (Math.random() - 0.5) * 2.2,
        0.55,
        2.9 + amt * 1.4,
        Math.min(0.68, 0.24 + amt * 0.42),
        tint,
        0.92
      );
    }
  }

  _addSkidQuad(prev, cur, halfW, alpha0, alpha1, isDirt) {
    const pos = this.skidGeo.attributes.position.array;
    const uv = this.skidGeo.attributes.uv.array;
    const col = this.skidGeo.attributes.color.array;
    const base = this.skidCursor * 6;

    const ax = prev.x - prev.rx * halfW, az = prev.z - prev.rz * halfW;
    const bx = prev.x + prev.rx * halfW, bz = prev.z + prev.rz * halfW;
    const cx = cur.x - cur.rx * halfW, cz = cur.z - cur.rz * halfW;
    const dx = cur.x + cur.rx * halfW, dz = cur.z + cur.rz * halfW;

    const verts = [
      ax, prev.y, az,
      bx, prev.y, bz,
      cx, cur.y, cz,
      bx, prev.y, bz,
      dx, cur.y, dz,
      cx, cur.y, cz,
    ];
    const uvs = [0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1];
    const alphas = [alpha0, alpha0, alpha1, alpha0, alpha1, alpha1];

    for (let i = 0; i < 18; i++) pos[base * 3 + i] = verts[i];
    for (let i = 0; i < 12; i++) uv[base * 2 + i] = uvs[i];

    const r = isDirt ? 0.42 : 0.09;
    const g = isDirt ? 0.35 : 0.09;
    const b = isDirt ? 0.22 : 0.11;
    for (let i = 0; i < 6; i++) {
      const ci = (base + i) * 4;
      col[ci] = r;
      col[ci + 1] = g;
      col[ci + 2] = b;
      col[ci + 3] = alphas[i];
    }

    this.skidCursor = (this.skidCursor + 1) % MAX_SKID_QUADS;
    this.skidGeo.attributes.position.needsUpdate = true;
    this.skidGeo.attributes.uv.needsUpdate = true;
    this.skidGeo.attributes.color.needsUpdate = true;
  }

  _spawnSmoke(x, y, z, vx, vy, vz, size0, size1, alpha, colorHex, life) {
    const p = this.smokePool[this.smokeCursor];
    this.smokeCursor = (this.smokeCursor + 1) % MAX_SMOKE;
    p.sprite.position.set(x, y, z);
    p.sprite.material.color.setHex(colorHex);
    p.sprite.material.rotation = Math.random() * Math.PI * 2;
    p.sprite.scale.set(size0, size0, 1);
    p.sprite.material.opacity = alpha * 0.85;
    p.sprite.visible = true;
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.curlPhase = Math.random() * Math.PI * 2;
    p.curlAmp = 1.1 + Math.random() * 1.9;
    p.rotSpeed = (Math.random() - 0.5) * 1.6;
    p.size0 = size0; p.size1 = size1;
    p.alpha0 = alpha;
    p.age = 0;
    p.life = life;
  }

  _spawnSpark(x, y, z, vx, vy, vz) {
    const s = this.sparks[this.sparkCursor];
    this.sparkCursor = (this.sparkCursor + 1) % MAX_SPARKS;
    s.x = x; s.y = y; s.z = z;
    s.vx = vx; s.vy = vy; s.vz = vz;
    s.age = 0;
    s.life = 0.15 + Math.random() * 0.22;
  }

  update(dt, phys, weather = 'afternoon', aiCars = null) {
    const sinY = Math.sin(phys.yaw);
    const cosY = Math.cos(phys.yaw);
    const rgtX = -cosY;
    const rgtZ = sinY;
    const fwdX = sinY;
    const fwdZ = cosY;
    const lockTint = weather === 'golden' ? 0xffe2be : 0xf4f7fb;
    const driftTint = weather === 'golden' ? 0xf7d6b0 : 0xe6edf5;

    this.smokeAccum += dt;
    const emitSmoke = this.smokeAccum >= 0.016;
    if (emitSmoke) this.smokeAccum = 0;

    for (let i = 0; i < 4; i++) {
      const w = phys.wheels[i];
      const offRoad = w.surface === SURFACE.GRAVEL || w.surface === SURFACE.GRASS;
      const slipVal = Math.max(w.lockup, w.wheelspin, w.skidIntensity);
      const shouldMark = slipVal > 0.10 || (offRoad && phys.speed > 5);

      if (shouldMark) {
        const curAlpha = offRoad ? 0.34 : Math.min(0.88, 0.20 + slipVal * 0.72);
        const cur = { x: w.worldX, y: w.worldY + 0.025, z: w.worldZ, rx: rgtX, rz: rgtZ, alpha: curAlpha };
        const prev = this.prevWheel[i];
        if (prev) {
          const dist = Math.hypot(cur.x - prev.x, cur.z - prev.z);
          if (dist > 0.22 && dist < 8.0) {
            const halfW = w.isFront ? 0.17 : 0.22;
            this._addSkidQuad(prev, cur, halfW, prev.alpha, curAlpha, offRoad);
            this.prevWheel[i] = cur;
          } else if (dist >= 8.0) {
            this.prevWheel[i] = { ...cur, alpha: 0 };
          }
        } else {
          // Soft fade-in start vertex (alpha 0!) eliminates abrupt rectangular strip beginnings!
          this.prevWheel[i] = { ...cur, alpha: 0 };
        }
      } else {
        this.prevWheel[i] = null;
      }

      // Billowing smoke spawned strictly at REAR-OUTER bottom edge of each tire (NEVER clips floor/sidepod!)
      if (emitSmoke) {
        const outSign = w.lz < 0 ? -1 : 1; // -1 = left side (-rgt), +1 = right side (+rgt)
        const sx = w.worldX - fwdX * 0.34 + rgtX * (outSign * 0.22);
        const sz = w.worldZ - fwdZ * 0.34 + rgtZ * (outSign * 0.22);
        const sy = w.worldY + 0.24;

        if (w.lockup > 0.18) {
          // Dramatic lockup smoke puff billowing around & past locked front wheels (clearly visible in T-CAM & exterior!)
          for (let p = 0; p < 2; p++) {
            const frontLift = w.isFront ? 0.26 : 0.08;
            const fwdBias = w.isFront && p === 1 ? 0.28 : -0.25;
            this._spawnSmoke(
              w.worldX + fwdX * fwdBias + rgtX * (outSign * (0.28 + Math.random() * 0.18)),
              sy + frontLift + Math.random() * 0.22,
              w.worldZ + fwdZ * fwdBias + rgtZ * (outSign * (0.28 + Math.random() * 0.18)),
              -phys.vx * 0.12 + rgtX * outSign * (1.5 + Math.random() * 1.8) + (Math.random() - 0.5) * 1.6,
              1.35 + Math.random() * 1.35,
              -phys.vz * 0.12 + rgtZ * outSign * (1.5 + Math.random() * 1.8) + (Math.random() - 0.5) * 1.6,
              0.52, 2.85, Math.min(0.76, 0.34 + w.lockup * 0.45),
              lockTint, 0.82
            );
          }
        } else if (!w.isFront && w.wheelspin > 0.14 && !offRoad) {
          // Billowing rear launch & exit wheelspin smoke curling wide past rear endplates (clearly visible in BOTH live rearview mirrors!)
          const puffs = w.wheelspin > 0.42 ? 2 : 1;
          for (let p = 0; p < puffs; p++) {
            const wideOut = outSign * (0.34 + p * 0.24 + Math.random() * 0.22);
            this._spawnSmoke(
              w.worldX - fwdX * (0.36 + p * 0.25) + rgtX * wideOut,
              sy + 0.06 + Math.random() * 0.24,
              w.worldZ - fwdZ * (0.36 + p * 0.25) + rgtZ * wideOut,
              -phys.vx * 0.08 + rgtX * outSign * (1.45 + Math.random() * 2.1),
              1.15 + Math.random() * 1.15,
              -phys.vz * 0.08 + rgtZ * outSign * (1.45 + Math.random() * 2.1),
              0.56, 3.45, Math.min(0.76, 0.26 + w.wheelspin * 0.50),
              driftTint, 1.02
            );
          }
        } else if (w.skidIntensity > 0.26 && !offRoad) {
          // Rich billowing drift / power-oversteer rear tire plume with warm atmospheric lighting tint!
          this._spawnSmoke(
            sx + (Math.random() - 0.5) * 0.24,
            sy + Math.random() * 0.16,
            sz + (Math.random() - 0.5) * 0.24,
            -phys.vx * 0.10 + rgtX * outSign * (1.0 + Math.random() * 1.9),
            1.0 + Math.random() * 1.1,
            -phys.vz * 0.10 + rgtZ * outSign * (1.0 + Math.random() * 1.9),
            0.54, 3.25, Math.min(0.68, 0.26 + slipVal * 0.44),
            driftTint, 0.94
          );
        } else if (offRoad && phys.speed > 7) {
          const isGravel = w.surface === SURFACE.GRAVEL;
          this._spawnSmoke(
            sx, sy + 0.1, sz,
            -phys.vx * 0.12 + (Math.random() - 0.5) * 2.4,
            1.4 + Math.random() * 1.4,
            -phys.vz * 0.12 + (Math.random() - 0.5) * 2.4,
            0.55, 3.4, 0.52,
            isGravel ? 0xc8b89b : 0x5d6e44, 0.88
          );
        }
      }
    }

    // Emit billowing rear burnout smoke & curved dark doughnut skidmarks for AI rivals executing 180° flick-spins or hard skids!
    if (aiCars && aiCars.visible && aiCars.cars) {
      for (let ci = 0; ci < aiCars.cars.length; ci++) {
        const c = aiCars.cars[ci];
        if (!c || c.gridHold || !c.flickSpinActive) {
          c._prevSkid = null;
          continue;
        }
        const cYaw = c.yaw ?? 0;
        const cFx = Math.sin(cYaw), cFz = Math.cos(cYaw);
        const cRx = -cFz, cRz = cFx;
        const baseY = (c.worldY ?? 0) + 0.022;
        if (!c._prevSkid) c._prevSkid = [null, null];
        for (let rIdx = 0; rIdx < 2; rIdx++) {
          const outSign = rIdx === 0 ? -1 : 1;
          const wx = c.worldX - cFx * 1.92 + cRx * (outSign * 0.83);
          const wz = c.worldZ - cFz * 1.92 + cRz * (outSign * 0.83);
          const curPt = { x: wx, y: baseY, z: wz, rx: cRx, rz: cRz };
          const prevPt = c._prevSkid[rIdx];
          if (prevPt) {
            const dSq = (wx - prevPt.x) * (wx - prevPt.x) + (wz - prevPt.z) * (wz - prevPt.z);
            if (dSq > 0.06 && dSq < 12.0) {
              const markA = c.flickSpinActive ? 0.72 : 0.46;
              this._addSkidQuad(prevPt, curPt, 0.21, markA, markA, false);
              c._prevSkid[rIdx] = curPt;
            } else if (dSq >= 12.0) {
              c._prevSkid[rIdx] = curPt;
            }
          } else {
            c._prevSkid[rIdx] = curPt;
          }
          if (emitSmoke) {
            const puffs = c.flickSpinActive ? 2 : 1;
            for (let pf = 0; pf < puffs; pf++) {
              this._spawnSmoke(
                wx - cFx * (0.28 + pf * 0.22) + cRx * (outSign * (0.20 + Math.random() * 0.26)),
                baseY + 0.08 + Math.random() * 0.22,
                wz - cFz * (0.28 + pf * 0.22) + cRz * (outSign * (0.20 + Math.random() * 0.26)),
                -cFx * 1.2 + cRx * outSign * (1.2 + Math.random() * 1.8) + (Math.random() - 0.5) * 1.4,
                1.15 + Math.random() * 1.25,
                -cFz * 1.2 + cRz * outSign * (1.2 + Math.random() * 1.8) + (Math.random() - 0.5) * 1.4,
                0.54, c.flickSpinActive ? 3.55 : 2.95,
                c.flickSpinActive ? 0.72 : 0.46,
                driftTint, c.flickSpinActive ? 1.15 : 0.86
              );
            }
          }
        }
      }
    }

    // Update smoke plumes with rotation & expansion
    for (let i = 0; i < MAX_SMOKE; i++) {
      const p = this.smokePool[i];
      if (!p.sprite.visible) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.sprite.visible = false;
        continue;
      }
      const t = p.age / p.life;
      // Turbulent wake curl breaks up straight conical smoke tubes!
      const curl = Math.sin(p.curlPhase + p.age * 5.2) * p.curlAmp * dt;
      p.sprite.position.x += p.vx * dt + curl;
      p.sprite.position.y += p.vy * dt + Math.cos(p.curlPhase + p.age * 4.0) * 0.45 * dt;
      p.sprite.position.z += p.vz * dt - curl * 0.6;
      p.vy *= 0.96;
      p.vx *= 0.97;
      p.vz *= 0.97;
      p.sprite.material.rotation += p.rotSpeed * dt;
      const sz = p.size0 + (p.size1 - p.size0) * Math.pow(t, 0.65);
      p.sprite.scale.set(sz, sz, 1);
      const fadeIn = Math.min(1, t * 7);
      p.sprite.material.opacity = p.alpha0 * fadeIn * (1 - t) * (1 - t);
    }

    // Elongated additive titanium floor-plank spark streaks
    if (phys.sparkIntensity > 0.08) {
      const count = Math.ceil(phys.sparkIntensity * 5);
      for (let k = 0; k < count; k++) {
        const sx = phys.x - fwdX * 1.95 + rgtX * (Math.random() - 0.5) * 0.72;
        const sz = phys.z - fwdZ * 1.95 + rgtZ * (Math.random() - 0.5) * 0.72;
        this._spawnSpark(
          sx, phys.y + 0.10, sz,
          -phys.vx * (0.42 + Math.random() * 0.35) + (Math.random() - 0.5) * 5.2,
          1.4 + Math.random() * 3.0,
          -phys.vz * (0.42 + Math.random() * 0.35) + (Math.random() - 0.5) * 5.2
        );
      }
    }

    const d = this._sparkDummy;
    for (let i = 0; i < MAX_SPARKS; i++) {
      const s = this.sparks[i];
      s.age += dt;
      if (s.age >= s.life) {
        d.position.set(0, -999, 0);
        d.scale.set(0.001, 0.001, 0.001);
        d.updateMatrix();
        this.sparkInst.setMatrixAt(i, d.matrix);
        continue;
      }
      s.vy -= 14 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      const lifeLeft = 1 - s.age / s.life;
      d.position.set(s.x, s.y, s.z);
      d.lookAt(s.x + s.vx, s.y + s.vy, s.z + s.vz);
      d.scale.set(lifeLeft, lifeLeft, 0.7 + lifeLeft * 1.4);
      d.updateMatrix();
      this.sparkInst.setMatrixAt(i, d.matrix);
    }
    this.sparkInst.instanceMatrix.needsUpdate = true;

    // 4. Update tumbling carbon-fiber debris chips (0 CPU/GPU cost when none are active!)
    if (this.activeDebrisCount > 0) {
      const dd = this._debrisDummy;
      const drag = Math.exp(-1.45 * dt);
      let alive = 0;
      for (let i = 0; i < MAX_DEBRIS; i++) {
        const p = this.debris[i];
        if (!p.active) continue;
        p.age += dt;
        if (p.age >= p.life) {
          p.active = false;
          dd.position.set(0, -999, 0);
          dd.scale.set(0.0001, 0.0001, 0.0001);
          dd.updateMatrix();
          this.debrisInst.setMatrixAt(i, dd.matrix);
          continue;
        }
        alive++;
        const airborne = p.y > p.groundY + 0.016 || p.vy > 0.1;
        if (airborne) {
          // Ballistic gravity + subtle aerodynamic wafer flutter lift
          const flutter = Math.sin(p.flutterPhase + p.age * 16.0) * 1.35;
          p.vy -= (11.5 - flutter) * dt;
          p.vx *= drag;
          p.vz *= drag;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt;
          p.rx += p.vrx * dt;
          p.ry += p.vry * dt;
          p.rz += p.vrz * dt;
          if (p.y <= p.groundY + 0.012) {
            p.y = p.groundY + 0.012;
            if (Math.abs(p.vy) > 0.75) {
              // Crisp asphalt skip bounce!
              p.vy = Math.abs(p.vy) * 0.34;
              p.vx *= 0.62;
              p.vz *= 0.62;
              p.vrx *= 0.65;
              p.vry *= 0.70;
              p.vrz *= 0.65;
            } else {
              // Settle flat onto the tarmac
              p.vy = 0;
              p.rx = Math.PI * 0.5;
              p.rz = 0;
              p.vrx = 0;
              p.vrz = 0;
              p.vry *= 0.25;
            }
          }
        } else {
          // Slide gently to rest along asphalt
          const groundScrub = Math.exp(-5.5 * dt);
          p.vx *= groundScrub;
          p.vz *= groundScrub;
          p.vry *= groundScrub;
          p.x += p.vx * dt;
          p.z += p.vz * dt;
          p.ry += p.vry * dt;
        }
        const rem = p.life - p.age;
        const shrink = rem < 0.45 ? Math.max(0.01, rem / 0.45) : 1.0;
        dd.position.set(p.x, p.y, p.z);
        dd.rotation.set(p.rx, p.ry, p.rz);
        dd.scale.set(p.sx * shrink, p.sy * shrink, p.sz * shrink);
        dd.updateMatrix();
        this.debrisInst.setMatrixAt(i, dd.matrix);
      }
      this.activeDebrisCount = alive;
      this.debrisInst.instanceMatrix.needsUpdate = true;
      if (alive === 0) this.debrisInst.visible = false;
    }
  }
}
