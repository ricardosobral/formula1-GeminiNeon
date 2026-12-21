// Spa-Francorchamps' own scenery, placed after an onboard lap (F1 26): the Ardennes spruce forest that walls the road
// in, the upper floors of the pit building, the village above La Source, the old pits on the way down to Eau Rouge,
// the white building at the top of Raidillon, campsites on the hillsides and the camera crane at the chicane.
// Everything is drawn in code. The landmarks end up in ONE mesh and the forest in ONE instanced mesh: two draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Pieces, spot } from './silverstoneScenery.js';
import { barrierOffsets } from '../track/barrierLine.js';
import { IS_PHONE } from '../phone.js';

const WHITE = 0xf1f3f5;
const GREY = 0x8d949c;
const DARK = 0x2a313b;
const SLATE = 0x3b4048;
const GLASS = 0x3d5a78;
const YELLOW = 0xf2c21a;

const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);

/** A place beside the road standing on the LAND there (not at the road's height): for things far from the edge. */
function onLand(track, s, lat, up = 0) {
  const a = spot(track, s, lat);
  a.pos.y = track.sampleTerrainElevation(a.pos.x, a.pos.z) + up;
  return a;
}

/** Upper floors of the pit building: two glazed storeys with a yellow band, and a control tower at the La Source end. */
function addPitBuilding(track, P, open) {
  const L = track.totalLength;
  for (let k = 0; k < 13; k++) {
    const s = (6924 + k * 21) % L;
    const a = spot(track, s, 0);
    const lat = a.hw + 23.5;
    const body = spot(track, s, lat, 10.6);
    P.add(box(15, 6.4, 21.2), body.pos, GREY, body.yaw);
    const glass = spot(track, s, lat - 7.6, 10.9);
    P.add(box(0.3, 4.4, 20.4), glass.pos, GLASS, glass.yaw);
    const band = spot(track, s, lat - 7.8, 7.7);
    P.add(box(0.35, 0.9, 21.2), band.pos, YELLOW, band.yaw);
    const roof = spot(track, s, lat - 1.5, 14.1);
    P.add(box(19.5, 0.4, 21.4), roof.pos, DARK, roof.yaw);
    open.push([body.pos.x, body.pos.z, 46]);
  }
  const t = spot(track, 196, 0);
  const tower = spot(track, 196, t.hw + 24, 9.5);
  P.add(box(11, 19, 11), tower.pos, 0xdfe3e7, tower.yaw);
  const cab = spot(track, 196, t.hw + 24, 20.3);
  P.add(box(13, 3.0, 13), cab.pos, GLASS, cab.yaw);
  const cap = spot(track, 196, t.hw + 24, 22.1);
  P.add(box(14, 0.5, 14), cap.pos, DARK, cap.yaw);
}

/** A house: white walls under a dark slate roof, as in the villages round the circuit. */
function addHouse(P, pos, yaw, w, d, h, wall = WHITE) {
  P.add(box(w, h, d), new THREE.Vector3(pos.x, pos.y + h * 0.5 - 0.6, pos.z), wall, yaw);
  const roof = new THREE.ConeGeometry(0.72, 1, 4);
  roof.rotateY(Math.PI * 0.25);
  P.add(roof, new THREE.Vector3(pos.x, pos.y + h + h * 0.22 - 0.6, pos.z), SLATE, yaw, 0, 0, new THREE.Vector3(w * 1.06, h * 0.5, d * 1.06));
}

/** Francorchamps village above the outside of La Source. */
function addVillage(track, P, open) {
  const spots = [
    [372, -86, 13, 10, 7.5], [396, -104, 16, 11, 9], [420, -92, 12, 10, 7], [444, -110, 18, 12, 10.5],
    [352, -116, 12, 9, 6.5], [468, -96, 11, 9, 6.8], [410, -128, 14, 10, 7.2],
  ];
  spots.forEach(([s, lat, w, d, h], i) => {
    const a = onLand(track, s, lat);
    addHouse(P, a.pos, a.yaw + (i % 3) * 0.4, w, d, h, i % 4 === 3 ? 0xe6dccb : WHITE);
    open.push([a.pos.x, a.pos.z, 20]);
  });
}

/** The old pits on the right of the hill down to Eau Rouge: a long low white building, and white tents beside it. */
function addOldPits(track, P, open) {
  for (let s = 600; s <= 840; s += 20) {
    const a = spot(track, s, 0);
    const lat = a.hw + 30;
    const b = spot(track, s, lat, 2.4);
    P.add(box(11, 5.6, 20.2), b.pos, 0xe9ebed, b.yaw);
    const door = spot(track, s, lat - 5.6, 1.6);
    P.add(box(0.3, 3.2, 15.5), door.pos, DARK, door.yaw);
    const roof = spot(track, s, lat - 0.8, 5.5);
    P.add(box(13.5, 0.4, 20.4), roof.pos, SLATE, roof.yaw);
    open.push([b.pos.x, b.pos.z, 30]);
  }
  const tent = new THREE.ConeGeometry(0.72, 1, 4);
  tent.rotateY(Math.PI * 0.25);
  let i = 0;
  for (let s = 870; s <= 950; s += 20, i++) {
    const a = spot(track, s, 0);
    const b = spot(track, s, a.hw + 30 + (i % 2) * 6, 1.5);
    P.add(box(10, 3.0, 12), b.pos, WHITE, b.yaw);
    P.add(tent, new THREE.Vector3(b.pos.x, b.pos.y + 2.7, b.pos.z), 0xfafbfc, b.yaw, 0, 0, new THREE.Vector3(10.6, 2.4, 12.6));
    open.push([b.pos.x, b.pos.z, 22]);
  }
}

/** The white hospitality building on the right at the top of Raidillon. */
function addRaidillonBuilding(track, P, open) {
  const a = spot(track, 1262, 0);
  for (const [ds, h] of [[0, 9], [22, 9], [44, 6.5]]) {
    const b = onLand(track, 1262 + ds, a.hw + 44, h * 0.5 - 0.5);
    P.add(box(14, h, 21.5), b.pos, WHITE, b.yaw);
    const g = onLand(track, 1262 + ds, a.hw + 36.8, h * 0.55);
    P.add(box(0.3, h * 0.45, 20), g.pos, GLASS, g.yaw);
    const r = onLand(track, 1262 + ds, a.hw + 44, h - 0.3);
    P.add(box(15.5, 0.4, 22), r.pos, DARK, r.yaw);
    open.push([b.pos.x, b.pos.z, 26]);
  }
}

/** Campsites: small coloured tents and white caravans in the clearings behind the hillside stands. */
function addCampsites(track, P, open) {
  const tent = new THREE.ConeGeometry(1.5, 1.7, 4);
  tent.rotateY(Math.PI * 0.25);
  const colours = [0xd8262c, 0x1d6fb8, 0xf2c21a, 0x2f8f5b, 0xe9ebed, 0xe07b1a, 0x6a4fb3];
  const fields = [
    [3900, 4120, 56, 96],     // above Pouhon, right
    [4935, 5030, -98, -58],   // Stavelot, left
    [1700, 1900, -92, -56],   // along Kemmel, left
    [3020, 3110, -96, -60],   // Bruxelles, left
  ];
  let n = 0;
  for (const [s0, s1, l0, l1] of fields) {
    for (let s = s0; s <= s1; s += 9) {
      for (let lat = l0; lat <= l1; lat += 10, n++) {
        const jit = ((n * 37) % 11) * 0.5 - 2.5;
        const a = onLand(track, s + jit, lat + jit * 0.6);
        open.push([a.pos.x, a.pos.z, 13]);
        if (n % 5 === 4) {
          P.add(box(2.3, 2.3, 5.6), new THREE.Vector3(a.pos.x, a.pos.y + 1.2, a.pos.z), WHITE, a.yaw + n);
        } else {
          P.add(tent, new THREE.Vector3(a.pos.x, a.pos.y + 0.8, a.pos.z), colours[n % colours.length], a.yaw + n * 0.7);
        }
      }
    }
  }
}

/** White marquees on the inside of Stavelot and at Speaker's Corner. */
function addMarquees(track, P, open) {
  const roof = new THREE.ConeGeometry(0.72, 1, 4);
  roof.rotateY(Math.PI * 0.25);
  for (const [s, lat] of [[5150, 48], [5172, 52], [5194, 48], [3330, -44], [3352, -47]]) {
    const b = onLand(track, s, lat, 1.6);
    P.add(box(11, 3.2, 14), b.pos, WHITE, b.yaw);
    P.add(roof, new THREE.Vector3(b.pos.x, b.pos.y + 2.9, b.pos.z), 0xfafbfc, b.yaw, 0, 0, new THREE.Vector3(11.6, 2.6, 14.6));
    open.push([b.pos.x, b.pos.z, 20]);
  }
}

/** The blue camera crane that stands over the outside of the chicane. */
function addCrane(track, P, open) {
  const BLUE = 0x1f5fd0;
  const a = spot(track, 6812, 0);
  const base = onLand(track, 6812, a.hw + 38);
  const yaw = base.yaw + Math.PI * 0.5; // boom points away from the road
  const at = (x, y, z) => new THREE.Vector3(x, y, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw).add(base.pos);
  P.add(box(3.2, 2.2, 7.5), at(0, 1.1, 0), BLUE, yaw);
  P.add(box(1.0, 1.0, 26), at(0, 11.5, 6.5), BLUE, yaw, -0.82);
  P.add(box(0.7, 0.7, 12), at(0, 23.5, 19.5), BLUE, yaw, -0.25);
  P.add(box(1.8, 1.6, 1.8), at(0, 24.4, 25.6), DARK, yaw);
  open.push([base.pos.x, base.pos.z, 24]);
}

/** One spruce: a short trunk under three stacked cones, dark at the foot and lighter at the tip (about 24 m tall). */
function spruceGeometry() {
  const parts = [];
  const tint = (g, r, gr, b) => {
    const n = g.attributes.position.count;
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.set([r, gr, b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    return g;
  };
  const trunk = new THREE.CylinderGeometry(0.28, 0.42, 5, 5, 1, true);
  trunk.translate(0, 2.5, 0);
  parts.push(tint(trunk, 0.30, 0.22, 0.16));
  for (const [r, h, y, k] of [[4.3, 11, 8.5, 0.72], [3.1, 9, 14.5, 0.86], [1.9, 7.5, 20.2, 1.0]]) {
    const cone = new THREE.ConeGeometry(r, h, 5, 1, true);
    cone.translate(0, y, 0);
    parts.push(tint(cone, k, k, k));
  }
  const g = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return g;
}

/**
 * The forest. Spa's trees stand right behind the fences, so most of them go in two rows along both sides of the
 * road, with more scattered behind; none where the road, a stand, a building or a campsite is.
 */
function* addForest(world, track, open) {
  const L = track.totalLength;
  const pts = track.points;
  const stands = [];
  for (const gs of track.grandstands || []) {
    const span = gs.end >= gs.start ? gs.end - gs.start : gs.end + L - gs.start;
    for (let d = 0; d <= span; d += 14) {
      const a = spot(track, gs.start + d, gs.side * (track.sampleAtS((gs.start + d) % L).hw + gs.offset + gs.depth * 0.5));
      stands.push([a.pos.x, a.pos.z, gs.depth * 0.5 + 15]);
    }
  }
  const blocked = (x, z, clear) => {
    for (let k = 0; k < pts.length; k++) {
      const dx = x - pts[k].x, dz = z - pts[k].z;
      if (dx * dx + dz * dz < clear * clear) return true;
    }
    for (const [ox, oz, r] of stands) if ((x - ox) ** 2 + (z - oz) ** 2 < r * r) return true;
    for (const [ox, oz, r] of open) if ((x - ox) ** 2 + (z - oz) ** 2 < r * r) return true;
    return false;
  };
  const trees = [];
  let seed = 1921;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  // Rows behind the barriers, both sides (slightly sparser on phones to keep triangle count & memory comfortable)
  const rows = IS_PHONE ? [[13, 8, 27], [24, 11, 33], [36, 14, 40]] : [[13, 6, 27], [23, 7, 33], [35, 9, 40]];
  for (const [gap, step, clear] of rows) {
    for (let s = 0; s < L; s += step) {
      const b = barrierOffsets(track, s);
      for (const side of [-1, 1]) {
        const off = (side < 0 ? b.left : b.right) + gap + rnd() * 5;
        const a = spot(track, s + rnd() * 4, side * off);
        if (blocked(a.pos.x, a.pos.z, clear)) continue;
        trees.push([a.pos.x, a.pos.z, 0.72 + rnd() * 0.62]);
      }
    }
    yield;
  }
  // More behind them: most within 250 m of the road, where they are seen from the car, the rest far and wide
  const midCap = IS_PHONE ? 2700 : 5600;
  const maxCap = IS_PHONE ? 3200 : 6600;
  for (let i = 0; i < 5200 && trees.length < midCap; i++) {
    if (i % 1300 === 1299) yield;
    const a = spot(track, rnd() * L, (rnd() < 0.5 ? -1 : 1) * (55 + rnd() * rnd() * 220));
    if (blocked(a.pos.x, a.pos.z, 46)) continue;
    trees.push([a.pos.x, a.pos.z, 0.78 + rnd() * 0.70]);
  }
  const b = track.bounds;
  for (let i = 0; i < 4000 && trees.length < maxCap; i++) {
    if (i % 1300 === 1299) yield;
    const x = b.minX - 420 + rnd() * (b.maxX - b.minX + 840);
    const z = b.minZ - 420 + rnd() * (b.maxZ - b.minZ + 840);
    if (blocked(x, z, 60)) continue;
    trees.push([x, z, 0.88 + rnd() * 0.78]);
  }
  yield;

  const mesh = new THREE.InstancedMesh(
    spruceGeometry(),
    // a little light of its own: the cones are open, and their far sides would otherwise go black against the sky
    new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: 0x0e1810 }),
    trees.length
  );
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const greens = [0x355c3c, 0x3f6e46, 0x4a7a4c, 0x2f5337, 0x558652, 0x447450, 0x5c8a5e, 0x3b6640, 0x4d7343, 0x628b59];
  for (let i = 0; i < trees.length; i++) {
    if (i % 900 === 899) yield;
    const [x, z, k] = trees[i];
    dummy.position.set(x, track.sampleTerrainElevation(x, z) - 0.4, z);
    // Subtle organic lean & yaw variation so hills look natural from aerial/replay cameras
    const leanX = (((i * 17) % 11) - 5) * 0.008;
    const leanZ = (((i * 29) % 11) - 5) * 0.008;
    dummy.rotation.set(leanX, i * 2.4, leanZ);
    const wScale = 0.84 + ((i * 7) % 9) * 0.04;
    const hScale = 0.90 + ((i * 13) % 7) * 0.04;
    dummy.scale.set(k * wScale, k * hScale, k * (wScale * (0.94 + (i % 3) * 0.06)));
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, col.setHex(greens[i % greens.length]));
  }
  mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.name = 'spa-forest';
  world.add(mesh);
}

export function* buildSpaScenery(world, track) {
  const P = new Pieces();
  const open = []; // [x, z, radius]: ground the forest must leave clear
  addPitBuilding(track, P, open);
  addVillage(track, P, open);
  yield;
  addOldPits(track, P, open);
  addRaidillonBuilding(track, P, open);
  yield;
  addCampsites(track, P, open);
  addMarquees(track, P, open);
  addCrane(track, P, open);
  yield;
  const landmarks = P.mesh();
  landmarks.name = 'spa-landmarks';
  world.add(landmarks);
  yield* addForest(world, track, open);
}
