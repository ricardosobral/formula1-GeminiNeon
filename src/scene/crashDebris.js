import * as THREE from 'three';
import { IS_PHONE } from '../phone.js';
import { resolvePitConfig, isInPitWallSpan, getPitWallOffset } from '../track/pitLanePath.js';
import { isInMonacoOpenChicane } from '../track/monacoChicane.js';
import { isInMonzaOpenChicane } from '../track/monzaChicane.js';

/**
 * Pieces that come off in a crash. Looks only: they never push the cars.
 *
 * Each piece is a small thin box with its own weight-to-area ratio. It leaves with the speed of the car it came from,
 * is slowed by the air (far more when it flies flat-on than edge-on, which is what makes it flutter), falls, strikes
 * the road with whichever corner is lowest, tumbles, slides and comes to rest. It also bounces off the barriers and
 * is knocked away by cars that drive into it.
 */
const STEP = 1 / 120;
const GRAVITY = 9.81;
const CAR_REACH = 3.4;

// half = half length, height and thickness (m). air = drag per metre travelled: low for heavy pieces, high for light.
const KINDS = {
  shard:    { max: 150, half: [0.09, 0.045, 0.006], air: 0.085, bounce: 0.32, grip: 0.45, life: [5, 9] },
  rubber:   { max: 32,  half: [0.045, 0.032, 0.022], air: 0.016, bounce: 0.52, grip: 0.80, life: [5, 9] },
  panel:    { max: 18,  half: [0.25, 0.15, 0.016], air: 0.045, bounce: 0.24, grip: 0.42, life: [14, 22] },
  endplate: { max: 16,  half: [0.23, 0.12, 0.009], air: 0.038, bounce: 0.28, grip: 0.40, life: [14, 22] },
  flap:     { max: 16,  half: [0.36, 0.055, 0.010], air: 0.034, bounce: 0.26, grip: 0.40, life: [14, 22] },
};
const CARBON = [0x3b424d, 0x4a525f, 0x5b6573, 0x2c323b]; // lighter than the cars' carbon, or it vanishes against the road
const RUBBER = [0x101114, 0x17181b];

const rnd = (a, b) => a + Math.random() * (b - a);
const ramp = (x, a, b) => Math.max(0, Math.min(1, (x - a) / (b - a)));

const FULL_CRASH = 15; // m/s: the closing speed (54 km/h) that counts as the hardest hit

/** Only a wheel touched (another wheel, a wall or bodywork): a rub, not a crash. A wheel against a wing breaks the wing. */
export function isWheelRub(kindA, kindB) {
  return (kindA === 'tire' || kindB === 'tire') && kindA !== 'wing' && kindB !== 'wing';
}

/**
 * How hard a hit is, 0 to 1, from how fast the two parts met (m/s, straight into each other). It rises slowly at
 * first: cars racing side by side often touch at 5 to 15 km/h, and that must stay a light touch.
 * `kindA` / `kindB` are what touched: tyres give, and wings bend before they break.
 */
export function crashSeverity(closing, kindA = 'body', kindB = 'body') {
  const tyres = isWheelRub(kindA, kindB);
  const wing = kindA === 'wing' || kindB === 'wing';
  return Math.min(1, ((closing * (tyres ? 0.8 : wing ? 0.88 : 1)) / FULL_CRASH) ** 1.35);
}

/**
 * What a hit of strength `sev` throws off. Up to 0.14 (about 13 km/h) it is a brush: dust only. Then a knock: a few
 * small chips. From 0.42 (about 28 km/h) a real hit, with the first larger piece. From 0.62 a crash, with several.
 * A wheel rub (`rub`) leaves tyre smoke and a few crumbs of rubber. Only a blow that would break the suspension
 * (from 0.6, about 46 km/h straight in) throws off a larger piece or two.
 */
export function crashAmounts(sev, rub = false) {
  if (rub) {
    return {
      sparks: sev < 0.4 ? 0 : Math.round(sev * 8),
      chips: sev < 0.14 ? 0 : Math.round(1 + sev * 6),
      parts: sev < 0.6 ? 0 : sev < 0.8 ? 1 : 2,
    };
  }
  return {
    sparks: Math.round(sev < 0.14 ? sev * 14 : 2 + sev * 29),
    chips: sev < 0.14 ? 0 : Math.round(1 + (sev - 0.14) * 30 + Math.max(0, sev - 0.45) * 64),
    parts: sev < 0.42 ? 0 : sev < 0.62 ? 1 + Math.round((sev - 0.42) * 5) : 2 + Math.round((sev - 0.62) * 18),
  };
}

function shapeFor(kind) {
  if (kind === 'rubber') return new THREE.IcosahedronGeometry(1, 0).scale(0.045, 0.032, 0.022);
  const outline = {
    shard: [[-0.085, -0.032], [0.068, -0.045], [0.09, 0.018], [-0.015, 0.045], [-0.09, 0.022]],
    panel: [[-0.25, -0.12], [-0.06, -0.15], [0.21, -0.1], [0.25, 0.04], [0.1, 0.15], [-0.04, 0.09], [-0.19, 0.14]],
    endplate: [[-0.23, -0.12], [0.2, -0.12], [0.23, -0.05], [0.12, 0.09], [-0.1, 0.12], [-0.23, 0.1]],
    flap: [[-0.36, -0.05], [0.3, -0.055], [0.36, 0.0], [0.27, 0.05], [-0.31, 0.055]],
  }[kind];
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  const depth = KINDS[kind].half[2] * (kind === 'panel' ? 0.5 : 2);
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 1 });
  geo.translate(0, 0, -depth / 2);
  if (kind === 'panel') {
    // Bodywork is curved, not flat
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + 0.026 * (1 - (p.getY(i) / 0.11) ** 2));
    geo.computeVertexNormals();
  }
  return geo;
}

export class CrashDebris {
  constructor(scene) {
    this.pools = {};
    this.active = 0;
    this.clock = 0;
    this._left = 0;
    this._m = new THREE.Matrix4();
    this._s = new THREE.Vector3();
    this._p = new THREE.Vector3();
    this._c = new THREE.Color();
    this._q = new THREE.Quaternion();
    this._n = new THREE.Vector3();
    this._r = new THREE.Vector3();
    this._t = new THREE.Vector3();
    this._a = new THREE.Vector3();
    this._vc = new THREE.Vector3();
    const mat = new THREE.MeshPhongMaterial({ color: 0xffffff, specular: 0x8a94a0, shininess: 38, side: THREE.DoubleSide }); // glints as it tumbles
    for (const [kind, spec] of Object.entries(KINDS)) {
      const max = IS_PHONE ? Math.ceil(spec.max / 2) : spec.max;
      const mesh = new THREE.InstancedMesh(shapeFor(kind), mat, max);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.castShadow = spec.half[0] > 0.2 && !IS_PHONE;
      const items = [];
      for (let i = 0; i < max; i++) {
        items.push({
          on: false, rest: false, spec, pos: new THREE.Vector3(), vel: new THREE.Vector3(), rot: new THREE.Quaternion(),
          spin: new THREE.Vector3(), half: new THREE.Vector3(), size: 1, age: 0, life: 1, calm: 0, carWait: 0, look: 0,
          s: 0, gx: 0, gy: 0, gz: 0, up: new THREE.Vector3(0, 1, 0), rx: 1, rz: 0, lat: 0, left: -1e9, right: 1e9,
        });
        mesh.setColorAt(i, this._c.setHex(0x1f242d)); // makes room for a colour per piece from the start
      }
      scene.add(mesh);
      this.pools[kind] = { mesh, items, next: 0, live: 0 };
    }
  }

  clear() {
    for (const pool of Object.values(this.pools)) {
      for (const it of pool.items) it.on = false;
      pool.mesh.visible = false;
      pool.live = 0;
    }
    this.active = 0;
  }

  /**
   * Throws one piece. `from` is the velocity of the car it came off, `push` the way it is knocked (sideways, unit
   * length) and `hit` the speed of the impact in m/s.
   */
  throwPiece(kind, x, groundY, z, s, from, push, hit, color, size = 1) {
    const pool = this.pools[kind];
    const idx = pool.next;
    pool.next = (idx + 1) % pool.items.length;
    const it = pool.items[idx];
    it.on = true;
    it.rest = false;
    it.size = size;
    it.half.fromArray(it.spec.half).multiplyScalar(size);
    it.pos.set(x + rnd(-0.22, 0.22), groundY + rnd(0.14, 0.5), z + rnd(-0.22, 0.22));
    // Most go the way they are knocked, some along the cars, all a little upwards; harder hits throw them faster
    const fast = 0.6 + hit * rnd(0.10, 0.62);
    const ang = rnd(-1.25, 1.25);
    const cs = Math.cos(ang);
    const sn = Math.sin(ang);
    const keep = rnd(0.82, 1.0);
    it.vel.set(
      from.x * keep + (push.x * cs - push.z * sn) * fast,
      rnd(0.5, 1.4) + hit * rnd(0.08, 0.46),
      from.z * keep + (push.z * cs + push.x * sn) * fast
    );
    it.rot.setFromEuler(new THREE.Euler(rnd(0, 6.28), rnd(0, 6.28), rnd(0, 6.28)));
    const whirl = (4 + hit * 1.7) / (kind === 'shard' || kind === 'rubber' ? 1 : 2.2);
    it.spin.set(rnd(-whirl, whirl), rnd(-whirl, whirl), rnd(-whirl, whirl));
    it.age = 0;
    it.life = rnd(it.spec.life[0], it.spec.life[1]);
    it.calm = 0;
    it.carWait = 0.4; // clear of the two cars it came from before a car can strike it
    it.look = 0;
    it.s = s;
    it.gx = x; it.gy = groundY; it.gz = z;
    it.up.set(0, 1, 0);
    it.left = -1e9; it.right = 1e9;
    pool.mesh.setColorAt(idx, this._c.setHex(color));
    pool.mesh.instanceColor.needsUpdate = true;
    pool.mesh.visible = true;
    this.active++;
  }

  /** The road and the barriers around a piece. Looked up only as often as it moves, as that is the costly part. */
  _findGround(it, track) {
    const proj = track.projectPoint(it.pos.x, it.pos.z, it.s);
    const sp = proj.sample;
    it.s = proj.s;
    it.gx = it.pos.x; it.gz = it.pos.z;
    it.gy = track.exactGroundY(it.pos.x, it.pos.z, proj);
    it.up.set(sp.ux, sp.uy, sp.uz);
    if (it.up.lengthSq() < 0.5) it.up.set(0, 1, 0);
    it.rx = sp.rx; it.rz = sp.rz;
    it.lat = proj.lat;
    const pad = track.theme?.streetBarrierPad || 0;
    const open = isInMonacoOpenChicane(track, proj.s) || isInMonzaOpenChicane(track, proj.s);
    let left = open ? -1e9 : -(sp.hw + (pad || 12.3));
    let right = open ? 1e9 : sp.hw + (pad || 12.3);
    const pit = resolvePitConfig(track);
    if (isInPitWallSpan(proj.s, pit)) {
      const wall = getPitWallOffset(sp, proj.s, pit);
      if (proj.lat > wall) left = (pit.side ?? -1) < 0 ? wall : left;
      else right = (pit.side ?? -1) > 0 ? wall : right;
    }
    // A piece already behind a barrier stays behind it
    it.left = proj.lat < left ? -1e9 : left;
    it.right = proj.lat > right ? 1e9 : right;
    it.look = 10 + Math.floor(Math.random() * 5);
  }

  _air(it, dt) {
    const v = it.vel;
    const speed = v.length();
    // Flat-on it catches the air, edge-on it slices through
    this._n.set(0, 0, 1).applyQuaternion(it.rot);
    const face = v.dot(this._n);
    const k = it.spec.air / it.size;
    v.addScaledVector(this._n, -face * Math.min(0.5, k * Math.abs(face) * dt));
    v.multiplyScalar(1 - Math.min(0.5, k * 0.16 * speed * dt));
    // The air also turns a piece as it flies, stronger the more it is tilted to the flow
    this._t.crossVectors(this._n, v).multiplyScalar(Math.min(40, k * Math.abs(face) * 1.6) * dt);
    it.spin.add(this._t);
    it.spin.multiplyScalar(1 - Math.min(0.5, 0.55 * dt));
    const w = it.spin.length();
    if (w > 45) it.spin.multiplyScalar(45 / w);
    v.y -= GRAVITY * dt;
  }

  /** How easily a push along `dir` at offset `r` moves that point of the piece (per unit of weight). */
  _give(it, r, dir) {
    const h = it.half;
    this._a.crossVectors(r, dir);
    const ax = this._a.applyQuaternion(this._q);
    const ix = 3 / (h.y * h.y + h.z * h.z);
    const iy = 3 / (h.x * h.x + h.z * h.z);
    const iz = 3 / (h.x * h.x + h.y * h.y);
    return 1 + ax.x * ax.x * ix + ax.y * ax.y * iy + ax.z * ax.z * iz;
  }

  _push(it, r, dir, j) {
    const h = it.half;
    it.vel.addScaledVector(dir, j);
    this._a.crossVectors(r, dir).multiplyScalar(j).applyQuaternion(this._q);
    this._a.x *= 3 / (h.y * h.y + h.z * h.z);
    this._a.y *= 3 / (h.x * h.x + h.z * h.z);
    this._a.z *= 3 / (h.x * h.x + h.y * h.y);
    it.spin.add(this._a.applyQuaternion(it.rot));
  }

  _ground(it, dt) {
    const up = it.up;
    const h = it.half;
    let touching = false;
    for (let pass = 0; pass < 3; pass++) {
      this._q.copy(it.rot).conjugate();
      // The lowest corner is the one on the opposite side of "up" along each of the piece's own axes
      const u = this._n.copy(up).applyQuaternion(this._q);
      const flip = pass === 1 ? -1 : 1; // also try the far end, so a flat piece rests on both ends
      const r = this._r.set(
        (u.x > 0 ? -h.x : h.x) * flip, (u.y > 0 ? -h.y : h.y) * (pass === 2 ? -1 : 1), u.z > 0 ? -h.z : h.z
      ).applyQuaternion(it.rot);
      const depth =
        (it.gx - it.pos.x - r.x) * up.x + (it.gy + 0.008 - it.pos.y - r.y) * up.y + (it.gz - it.pos.z - r.z) * up.z;
      if (depth <= 0) continue;
      touching = true;
      it.pos.addScaledVector(up, depth * (pass === 0 ? 0.8 : 0.4));
      const vc = this._vc.crossVectors(it.spin, r).add(it.vel);
      const vn = vc.dot(up);
      if (vn >= 0) continue;
      const j = (-(1 + (vn < -0.8 ? it.spec.bounce : 0)) * vn) / this._give(it, r, up);
      const slide = this._t.copy(vc).addScaledVector(up, -vn);
      const vt = slide.length();
      this._push(it, r, up, j);
      if (vt > 0.01) {
        slide.multiplyScalar(-1 / vt);
        this._push(it, r, slide, Math.min(it.spec.grip * j, vt / this._give(it, r, slide)));
      }
    }
    if (touching) it.spin.multiplyScalar(1 - Math.min(0.5, 2.6 * dt));
    return touching;
  }

  _walls(it) {
    const lat = it.lat + (it.pos.x - it.gx) * it.rx + (it.pos.z - it.gz) * it.rz;
    const side = lat < it.left ? -1 : lat > it.right ? 1 : 0;
    if (!side) return;
    const over = lat - (side < 0 ? it.left : it.right);
    it.pos.x -= it.rx * over;
    it.pos.z -= it.rz * over;
    const out = it.vel.x * it.rx + it.vel.z * it.rz;
    if (out * side <= 0) return;
    it.vel.x -= it.rx * out * 1.32;
    it.vel.z -= it.rz * out * 1.32;
    it.vel.multiplyScalar(0.78);
    it.spin.set(it.spin.x * 0.6 + rnd(-5, 5), it.spin.y * 0.6 + rnd(-7, 7), it.spin.z * 0.6 + rnd(-5, 5));
  }

  _cars(it, cars) {
    for (const c of cars) {
      const dx = it.pos.x - c.x;
      const dz = it.pos.z - c.z;
      if (dx * dx + dz * dz > CAR_REACH * CAR_REACH) continue;
      const along = dx * c.fx + dz * c.fz;
      const across = -dx * c.fz + dz * c.fx;
      const height = it.pos.y - c.y;
      if (along > 2.85 || along < -2.5 || Math.abs(across) > 1.0 || height > 0.85 || height < -0.5) continue;
      // Something lying flat passes under the body: only the tyres and the front wing reach it
      const tyre = Math.abs(across) > 0.6 && (Math.abs(along - 1.68) < 0.5 || Math.abs(along + 1.92) < 0.5);
      if (height < 0.07 && !tyre && along < 2.3) continue;
      const closing = Math.hypot(c.vx - it.vel.x, c.vz - it.vel.z);
      if (closing < 1.5) continue;
      const out = across < 0 ? -1 : 1;
      const kick = Math.min(26, closing) * rnd(0.12, 0.3);
      const carry = rnd(0.35, 0.8);
      it.vel.set(
        it.vel.x + (c.vx - it.vel.x) * carry - c.fz * out * kick,
        Math.max(it.vel.y, 0.8 + Math.min(34, closing) * rnd(0.05, 0.16)),
        it.vel.z + (c.vz - it.vel.z) * carry + c.fx * out * kick
      );
      const w = Math.min(24, 4 + closing * 0.4);
      it.spin.set(rnd(-w, w), rnd(-w, w), rnd(-w, w));
      it.rest = false;
      it.calm = 0;
      it.carWait = 0.35;
      return;
    }
  }

  _step(it, dt, track, cars) {
    const moved = Math.abs(it.pos.x - it.gx) + Math.abs(it.pos.z - it.gz);
    if (--it.look <= 0 || moved > 1.5) this._findGround(it, track);
    this._air(it, dt);
    it.pos.addScaledVector(it.vel, dt);
    const s = it.spin;
    const w = s.length();
    if (w > 1e-4) it.rot.premultiply(this._q.setFromAxisAngle(this._a.copy(s).multiplyScalar(1 / w), w * dt)).normalize();
    this._walls(it);
    const touching = this._ground(it, dt);
    if (touching && it.vel.lengthSq() < 0.12 && it.spin.lengthSq() < 2.5) {
      it.calm += dt;
      if (it.calm > 0.12) {
        // Lie down flat rather than stopping balanced on an edge
        this._n.set(0, 0, 1).applyQuaternion(it.rot);
        const flat = this._n.dot(it.up) < 0 ? this._t.copy(it.up).negate() : this._t.copy(it.up);
        this._q.setFromUnitVectors(this._n, flat);
        const tilt = 2 * Math.acos(Math.min(1, Math.abs(this._q.w)));
        it.rot.premultiply(this._q.slerp(new THREE.Quaternion(), 0.8)).normalize();
        if (tilt < 0.03) {
          it.rest = true;
          it.vel.set(0, 0, 0);
          it.spin.set(0, 0, 0);
        }
      }
    } else it.calm = 0;
  }

  update(dt, track, cars) {
    if (!this.active || !track) return;
    this._left = Math.min(0.05, this._left + dt);
    const steps = Math.floor(this._left / STEP);
    this._left -= steps * STEP;
    this.active = 0;
    for (const pool of Object.values(this.pools)) {
      if (!pool.mesh.visible) continue;
      let live = 0;
      for (let i = 0; i < pool.items.length; i++) {
        const it = pool.items[i];
        if (it.on) {
          it.age += dt;
          if (it.age >= it.life || !Number.isFinite(it.pos.x + it.pos.y + it.pos.z)) it.on = false;
        }
        if (!it.on) {
          pool.mesh.setMatrixAt(i, this._m.makeScale(0, 0, 0));
          continue;
        }
        live++;
        if (it.carWait > 0) it.carWait -= dt;
        else this._cars(it, cars);
        if (!it.rest) for (let k = 0; k < steps; k++) this._step(it, STEP, track, cars);
        const fade = Math.min(1, (it.life - it.age) / 0.5) * it.size;
        pool.mesh.setMatrixAt(i, this._m.compose(this._p.copy(it.pos), it.rot, this._s.set(fade, fade, fade)));
      }
      pool.live = live;
      pool.mesh.visible = live > 0;
      pool.mesh.instanceMatrix.needsUpdate = true;
      this.active += live;
    }
  }

  /**
   * Everything a hit of strength `sev` breaks off, less what the same hit has already thrown (`done`), because one
   * crash is felt over several steps of the simulation and grows as the cars press together.
   */
  burst(hit, done = { chips: 0, parts: 0 }) {
    const { x, y, z, s, nx, nz, sev, kindA, kindB, velA, velB, tintA, tintB } = hit;
    const rub = isWheelRub(kindA, kindB);
    const want = crashAmounts(sev, rub);
    const scale = IS_PHONE ? 0.5 : 1;
    const speed = FULL_CRASH * sev ** (1 / 1.35);
    const sides = velB ? 2 : 1;
    const from = (i) => (sides === 2 && i % 2 ? 1 : 0);
    const one = (kind, i, color, size) => {
      const b = from(i);
      // Pieces fly off along the side of the cars and back towards the car they came from
      const along = Math.random() < 0.5 ? 1 : -1;
      const back = (b ? -1 : 1) * rnd(0.15, 1);
      const px = nx * back - nz * along * 0.7;
      const pz = nz * back + nx * along * 0.7;
      const l = Math.hypot(px, pz) || 1;
      this.throwPiece(kind, x, y, z, s, b ? velB : velA, { x: px / l, z: pz / l }, speed, color, size);
    };
    for (let i = done.chips; i < Math.round(want.chips * scale); i++) {
      const tint = from(i) ? tintB : tintA;
      const rubber = rub ? sev < 0.6 || Math.random() < 0.65 : (kindA === 'tire' || kindB === 'tire') && Math.random() < 0.25;
      if (rubber) one('rubber', i, RUBBER[i % 2], rnd(0.3 + sev * 0.2, 0.45 + sev * 1.0));
      else one('shard', i, Math.random() < 0.5 ? CARBON[i % 4] : tint, rnd(0.2 + sev * 0.3, 0.35 + sev * 1.6));
    }
    for (let i = done.parts; i < Math.ceil(want.parts * scale); i++) {
      const b = from(i);
      const part = b ? kindB : kindA;
      const kind = part === 'wing' ? (i % 4 < 2 ? 'endplate' : 'flap') : part === 'body' ? (i % 3 ? 'panel' : 'flap') : (i % 2 ? 'flap' : 'panel');
      one(kind, i, Math.random() < 0.7 && kind !== 'flap' ? (b ? tintB : tintA) : CARBON[i % 4], rnd(0.35 + sev * 0.4, 0.5 + sev * 0.7));
    }
    done.chips = Math.max(done.chips, Math.round(want.chips * scale));
    done.parts = Math.max(done.parts, Math.ceil(want.parts * scale));
    return done;
  }
}
