// Silverstone's own landmarks, placed after an onboard lap: the Wing's folded roof over the pits, the old National
// pits before Copse, the big wheel behind Luffield, the tents along the Hangar Straight and the aircraft parked after
// Stowe. Everything is drawn in code and ends up in ONE mesh (colours per vertex), so it costs a single draw call.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const WHITE = 0xf3f5f7;
const SILVER = 0xc9d1da;
const DARK = 0x2a313b;
const GLASS = 0x3d5a78;

/** Collects coloured pieces and merges them at the end. */
export class Pieces {
  constructor() {
    this.list = [];
    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.e = new THREE.Euler();
    this.col = new THREE.Color();
  }

  /** Adds a geometry, turned by (rx, ry, rz) and moved to `pos`, in one colour. */
  add(geo, pos, colour, ry = 0, rx = 0, rz = 0, scale = null) {
    const g = geo.clone();
    this.q.setFromEuler(this.e.set(rx, ry, rz, 'YXZ'));
    this.m.compose(pos, this.q, scale || new THREE.Vector3(1, 1, 1));
    g.applyMatrix4(this.m);
    this.paint(g, colour);
    this.list.push(g);
  }

  paint(g, colour) {
    this.col.set(colour);
    const n = g.attributes.position.count;
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.set([this.col.r, this.col.g, this.col.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  }

  mesh() {
    const uniform = this.list.every((g) => g.index) || this.list.every((g) => !g.index);
    const parts = uniform ? this.list : this.list.map((g) => (g.index ? g.toNonIndexed() : g));
    const geo = mergeGeometries(parts, false);
    for (const g of parts) g.dispose();
    if (parts !== this.list) for (const g of this.list) g.dispose();
    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.12, side: THREE.DoubleSide })
    );
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    return mesh;
  }
}

/** A spot beside the road: `lat` metres to the right of the centre line (negative is left), `up` above the road. */
export function spot(track, s, lat, up = 0) {
  const L = track.totalLength;
  const sp = track.sampleSmoothAtS(((s % L) + L) % L);
  return {
    pos: new THREE.Vector3(sp.x + sp.rx * lat, sp.y + up, sp.z + sp.rz * lat),
    yaw: Math.atan2(sp.fx, sp.fz),
    hw: sp.hw,
  };
}

const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);

/** The Wing: a long white roof in folds over the pit building, running out into a raised point at the Club end. */
function addWing(track, P) {
  const s0 = -62, s1 = 268, step = 11;
  const pos = [], idx = [];
  let row = 0;
  for (let s = s0; s <= s1 + 0.01; s += step, row++) {
    const a = spot(track, s, 0);
    const tip = Math.min(1, (s - s0) / 58);               // 0 at the point, 1 where the roof has its full width
    const tail = Math.min(1, (s1 - s) / 22);
    const wide = Math.min(tip, tail);
    const fold = row % 4 < 2 ? 1 : 0;                      // the roof steps up and down in long folds
    const mid = a.hw + 22;
    const front = mid - 11.5 * wide - 0.4;
    const back = mid + 10.5 * wide + 0.4;
    const lift = (1 - tip) * 7.5;                          // the point climbs
    const yF = 13.2 + fold * 1.5 + lift;
    const yB = 15.4 + fold * 2.2 + lift;
    for (const [lat, y] of [[front, yF], [back, yB], [front, yF - 0.7], [back, yB - 0.7]]) {
      const p = spot(track, s, lat, y).pos;
      pos.push(p.x, p.y, p.z);
    }
    if (row > 0) {
      const b = (row - 1) * 4, c = row * 4;
      idx.push(b, c, b + 1, b + 1, c, c + 1);               // top
      idx.push(b + 2, b + 3, c + 2, b + 3, c + 3, c + 2);   // underside
      idx.push(b, b + 2, c, c, b + 2, c + 2);               // front edge
      idx.push(b + 1, c + 1, b + 3, c + 1, c + 3, b + 3);   // back edge
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  P.paint(g, WHITE);
  P.list.push(g);

  // Glass upper floor under the roof, and slim columns down to the pit building
  for (let s = 4; s <= 250; s += 24) {
    const a = spot(track, s, 0);
    const c = spot(track, s, a.hw + 22.5, 11.4);
    P.add(box(13.5, 2.6, 23.6), c.pos, GLASS, c.yaw);
    const k = spot(track, s + 12, a.hw + 13.2, 6.4);
    P.add(box(0.5, 13.0, 0.5), k.pos, SILVER, k.yaw);
  }
}

/** The old National pits on the right before Copse: a long low white building with dark garage doors and a tower. */
function addNationalPits(track, P) {
  for (let s = 2690; s < 2800; s += 20) {
    const a = spot(track, s, 0);
    const c = spot(track, s, a.hw + 27, 2.6);
    P.add(box(11, 5.2, 20.2), c.pos, 0xe7e9ea, c.yaw);
    const d = spot(track, s, a.hw + 21.4, 1.7);
    P.add(box(0.3, 3.2, 16.5), d.pos, DARK, d.yaw);
    const r = spot(track, s, a.hw + 26.4, 5.4);
    P.add(box(13.5, 0.35, 20.4), r.pos, 0x8a2a22, r.yaw);
  }
  const a = spot(track, 2812, 0);
  const t = spot(track, 2812, a.hw + 27, 5.5);
  P.add(box(11, 11, 12), t.pos, 0xe7e9ea, t.yaw);
  const w = spot(track, 2812, a.hw + 21.3, 8.6);
  P.add(box(0.3, 2.4, 10.5), w.pos, GLASS, w.yaw);
}

/** The big wheel that stands behind the Luffield stands on race weekends. */
function addBigWheel(track, P) {
  const a = spot(track, 2215, 0);
  const R = 25, hub = 30;
  const c = spot(track, 2215, -(a.hw + 82), 0);
  const face = spot(track, 2075, 0).yaw;                  // turned towards the cars arriving from Brooklands
  const at = (x, y, z) => new THREE.Vector3(x, y, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), face).add(c.pos);
  for (const z of [-1.1, 1.1]) {
    P.add(new THREE.TorusGeometry(R, 0.28, 5, 44), at(0, hub, z), WHITE, face);
  }
  const spoke = box(0.16, R, 0.16);
  const pod = box(1.7, 2.0, 2.0);
  for (let i = 0; i < 22; i++) {
    const t = (i / 22) * Math.PI * 2;
    P.add(spoke, at(Math.sin(t) * R * 0.5, hub + Math.cos(t) * R * 0.5, 0), SILVER, face, 0, -t);
    P.add(pod, at(Math.sin(t) * R, hub + Math.cos(t) * R - 1.2, 0), i % 2 ? 0xd83a1e : WHITE, face);
  }
  const leg = box(0.7, hub + 1, 0.7);
  for (const [x, z] of [[-9, -2.4], [9, -2.4], [-9, 2.4], [9, 2.4]]) {
    P.add(leg, at(x * 0.5, hub * 0.5, z), SILVER, face, 0, x < 0 ? -0.29 : 0.29);
  }
  P.add(box(3, 3, 6), at(0, hub, 0), DARK, face);
}

/** White hospitality tents along the right of the Hangar Straight. */
function addTents(track, P) {
  const roof = new THREE.ConeGeometry(0.72, 1, 4);
  roof.rotateY(Math.PI * 0.25);
  let i = 0;
  for (let s = 4500; s <= 4890; s += 26, i++) {
    const a = spot(track, s, 0);
    const lat = a.hw + 31 + (i % 3) * 5;
    const w = 13 + (i % 2) * 4;
    const b = spot(track, s, lat, 1.6);
    P.add(box(w, 3.2, 16), b.pos, WHITE, b.yaw);
    const r = spot(track, s, lat, 4.6);
    P.add(roof, r.pos, i % 4 === 2 ? 0x1d4f9e : 0xfafbfc, r.yaw, 0, 0, new THREE.Vector3(w * 1.05, 2.8, 16.8));
  }
}

/** Light aircraft parked on an apron to the right after Stowe: the circuit is still an airfield. */
function addAircraft(track, P) {
  const a0 = spot(track, 5245, 0);
  const pad = spot(track, 5245, a0.hw + 62, 0.06);
  P.add(box(52, 0.12, 120), pad.pos, 0x666c74, pad.yaw);
  const body = new THREE.CylinderGeometry(0.62, 0.3, 8.6, 8);
  body.rotateX(Math.PI * 0.5);
  const stripes = [0xd83a1e, 0x1d4f9e, 0x1f7d48, 0xd9b21c, 0xd83a1e];
  let i = 0;
  for (let s = 5200; s <= 5292; s += 23, i++) {
    const a = spot(track, s, 0);
    const lat = a.hw + 52 + (i % 2) * 17;
    const yaw = spot(track, s, 0).yaw + Math.PI * 0.5 + (i % 2 ? 0.35 : -0.2);
    const c = spot(track, s, lat, 0).pos;
    const at = (x, y, z) => new THREE.Vector3(x, y, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw).add(c);
    P.add(body, at(0, 1.55, 0), WHITE, yaw + Math.PI);
    P.add(box(11.2, 0.16, 1.55), at(0, 2.25, 1.0), WHITE, yaw);
    P.add(box(11.3, 0.17, 0.4), at(0, 2.25, 1.0), stripes[i % stripes.length], yaw);
    P.add(box(3.6, 0.12, 0.9), at(0, 1.75, -3.9), WHITE, yaw);
    P.add(box(0.14, 1.5, 1.1), at(0, 2.45, -3.9), stripes[i % stripes.length], yaw);
    P.add(box(0.12, 1.9, 0.12), at(0, 1.55, 4.4), DARK, yaw, 0, 0.6);
    for (const x of [-1.3, 1.3]) P.add(box(0.3, 1.0, 0.5), at(x, 0.5, 0.8), DARK, yaw);
  }
}

export function* buildSilverstoneScenery(world, track) {
  const P = new Pieces();
  addWing(track, P);
  yield;
  addNationalPits(track, P);
  addBigWheel(track, P);
  yield;
  addTents(track, P);
  addAircraft(track, P);
  yield;
  world.add(P.mesh());
}
