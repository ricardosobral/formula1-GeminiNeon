// Spa-Francorchamps' own scenery, placed after an onboard lap (F1 26): the Ardennes spruce forest that walls the road
// in, the upper floors of the pit building, the village above La Source, the old pits on the way down to Eau Rouge,
// the white building at the top of Raidillon, campsites on the hillsides and the camera crane at the chicane.
// Everything is drawn in code. The landmarks share one mesh; the forest uses two instanced detail tiers.
import * as THREE from 'three';
import { Pieces, spot } from './silverstoneScenery.js';
import { barrierOffsets } from '../track/barrierLine.js';
import { spruceAtlas } from './spruceAtlas.js';
import { IS_PHONE } from '../phone.js';

// Installed only after the optional WebGPU renderer has successfully initialized.
let gpuForest;
export function setGpuForest(factory) { gpuForest = factory; }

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

// Local +x faces the road on the right-hand side. Keep every detail on the same foundation,
// even where the surveyed ground slopes away sharply.
function detail(P, anchor, x, y, z, w, h, d, colour) {
  const { pos, yaw } = anchor;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  P.add(box(w, h, d), new THREE.Vector3(pos.x + x * c + z * s, pos.y + y, pos.z + z * c - x * s), colour, yaw);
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
    detail(P, glass, 0.3, 0, 0, 0.6, 0.32, 20.8, DARK);
    for (const z of [-8, -4, 0, 4, 8]) detail(P, glass, 0.19, 0, z, 0.2, 4.4, 0.18, 0xc3cbd0);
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
  detail(P, cab, 0, -1.5, 0, 14, 0.32, 14, DARK);
  for (const z of [-6.4, -3.2, 0, 3.2, 6.4]) detail(P, cab, 6.52, 0, z, 0.22, 3, 0.22, WHITE);
  // A Belgian tricolour down the timing tower, plus rooftop radio masts.
  [0x15191d, YELLOW, 0xdc2436].forEach((colour, i) => detail(P, tower, (1 - i) * 1.8, 2, -5.55, 1.8, 10, 0.12, colour));
  for (const x of [-4, 4]) detail(P, cab, x, 4.5, 1, 0.18, 5.3, 0.18, GREY);
  const cap = spot(track, 196, t.hw + 24, 22.1);
  P.add(box(14, 0.5, 14), cap.pos, DARK, cap.yaw);
}

/** A house: white walls under a dark slate roof, as in the villages round the circuit. */
function addHouse(P, pos, yaw, w, d, h, wall = WHITE) {
  P.add(box(w, h, d), new THREE.Vector3(pos.x, pos.y + h * 0.5 - 0.6, pos.z), wall, yaw);
  const house = { pos, yaw };
  for (const side of [-1, 1]) {
    for (const z of [-0.31, 0, 0.31]) detail(P, house, side * w / 2, h * 0.61, d * z, 0.16, 1.65, 1.42, DARK);
    for (const x of [-0.28, 0.28]) detail(P, house, w * x, h * 0.61, side * d / 2, 1.65, 1.65, 0.16, GLASS);
  }
  detail(P, house, w * 0.26, h * 1.2, 0, 1.1, h * 0.5, 1.2, 0x965747);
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
    for (const z of [-3.9, 0, 3.9]) detail(P, door, 0.17, 0, z, 0.28, 3.2, 0.28, GREY);
    detail(P, door, 0.22, 2.5, 0, 0.25, 0.72, 18.4, GLASS);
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
    detail(P, b, 7.12, h * 0.1, 0, 0.3, h * 0.45, 20, GLASS);
    for (const z of [-9, -6, -3, 0, 3, 6, 9]) detail(P, b, 7.29, h * 0.1, z, 0.2, h * 0.45, 0.2, WHITE);
    detail(P, b, 7.7, -h * 0.13, 0, 2, 0.3, 21, SLATE);
    detail(P, b, 8.6, 1 - h * 0.13, 0, 0.14, 0.14, 21, WHITE);
    for (const z of [-10, -5, 0, 5, 10]) detail(P, b, 8.6, 0.5 - h * 0.13, z, 0.12, 1, 0.12, WHITE);
    detail(P, b, 0, h * 0.5, 0, 15.5, 0.4, 22, DARK);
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

function* staticForest() {
  const { geometry, backdrop, map } = yield* spruceAtlas();
  const material = new THREE.MeshLambertMaterial({
    map, color: new THREE.Color(1.32, 1.32, 1.32), side: THREE.DoubleSide, alphaTest: 0.28, emissive: 0x0d1710,
  });
  return { geometry, backdrop, material };
}

// Behind the first row in Auto/Performance, opaque boughs can reject hidden
// pixels before shading. Single-sided, no alpha discard, texture fetch or wind.
function solidSpruce() {
  const positions = [], colours = [], indices = [];
  function tier(n, radius, base, top, twist, light, bark = false) {
    const apex = positions.length / 3;
    positions.push(0, top, 0);
    colours.push(light, light, light * 0.93);
    for (let j = 0; j < n; j++) {
      const a = twist + j * 2 * Math.PI / n;
      const r = radius * (1 + 0.11 * Math.sin(j * 4));
      const rise = (j % 2) * radius * 0.44;
      positions.push(r * Math.cos(a), base + rise, r * Math.sin(a));
      const value = light * (j % 2 ? 0.48 : 0.76);
      if (bark) colours.push(0.82, 0.22, 0.27);
      else colours.push(value, value, value * 1.07);
      indices.push(apex, apex + 1 + (j + 1) % n, apex + 1 + j);
    }
  }
  tier(3, 0.51, -1, 12, 0, 0.35, true);
  tier(5, 4.2, 2.1, 18, 0.77, 0.79);
  tier(4, 3.05, 9.8, 24, 0.12, 1.04);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

// Three updates LOD before traversing children, separately for the mirror and
// main camera. Switch the whole tier, never drop or swap a tree at a distance.
class ForestDetail extends THREE.LOD {
  update(camera) {
    const quality = camera.layers.isEnabled(4);
    this.children[0].visible = !quality;
    this.children[1].visible = quality;
  }
}

// Sample the actual triangles of the rotated PlaneGeometry, not the underlying
// survey: a coarse slope can otherwise leave roots hanging above the hillside.
function forestFloor(terrain) {
  const { width, height, widthSegments: nx, heightSegments: nz } = terrain.geometry.parameters;
  const pos = terrain.geometry.attributes.position;
  return (x, z) => {
    const u = THREE.MathUtils.clamp((x / width + 0.5) * nx, 0, nx);
    const v = THREE.MathUtils.clamp((z / height + 0.5) * nz, 0, nz);
    const i = Math.min(nx - 1, Math.floor(u)), j = Math.min(nz - 1, Math.floor(v));
    const a = j * (nx + 1) + i, b = a + nx + 1;
    const dx = u - i, dz = v - j;
    return dx + dz <= 1
      ? pos.getY(a) * (1 - dx - dz) + pos.getY(a + 1) * dx + pos.getY(b) * dz
      : pos.getY(b + 1) * (dx + dz - 1) + pos.getY(a + 1) * (1 - dz) + pos.getY(b) * (1 - dx);
  };
}

/**
 * The forest. Spa's trees stand right behind the fences, so most of them go in three rows along both sides of the
 * road, with more scattered behind; none where the road, a stand, a building or a campsite is.
 */
function* addForest(world, track, open, terrain) {
  const L = track.totalLength;
  const pts = track.points;
  const stands = [];
  for (const gs of track.grandstands || []) {
    const span = gs.end >= gs.start ? gs.end - gs.start : gs.end + L - gs.start;
    // Match the actual Spa stand modules in interlagosWorld. Sampling the offset curve
    // at regular intervals misses whole sections on the outside of La Source.
    const sections = Math.max(3, Math.round(span / 26));
    const length = span / sections;
    const radius = Math.hypot(gs.depth / 2 + (gs.roof ? 5 : 0), length / 2 + 0.2);
    for (let i = 0; i < sections; i++) {
      const sp = track.sampleAtS((gs.start + (i + 0.5) * length) % L);
      const lat = gs.side * (sp.hw + gs.offset + gs.depth / 2);
      stands.push([sp.x + sp.rx * lat, sp.z + sp.rz * lat, radius + 11]);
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
        trees.push([a.pos.x, a.pos.z, 0.72 + rnd() * 0.62, gap === 13]);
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

  // Keep both renderers on the same fixed tiers, with wind only on WebGPU.
  const { geometry, backdrop, material } = yield* (gpuForest || staticForest)(trees, terrain);
  const groundAt = forestFloor(terrain);
  const solids = solidSpruce();
  const solidMat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x0d1710 });
  const cells = [[], []];
  trees.forEach((tree, i) => cells[tree[3] ? 0 : 1].push(i));
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const shade = new THREE.Color(0x355946), fresh = new THREE.Color(0x708f4f);
  const blueFir = new THREE.Color(0x40635b);
  for (const [id, indices] of cells.entries()) {
    if (!indices.length) continue;
    const mesh = new THREE.InstancedMesh(id ? backdrop : geometry, material, indices.length);
    mesh.name = `spa-forest-${id}`;
    for (const [slot, i] of indices.entries()) {
      if (slot % 900 === 899) yield;
      const [x, z, k] = trees[i];
      dummy.position.set(x, groundAt(x, z) - 0.18, z);
      // Stands of similar age form irregular canopy ridges. Younger trees fill
      // the gaps underneath; independent jitter breaks the old repeating rows.
      const age = 0.5 + 0.26 * Math.sin(0.032 * x + 0.018 * z) + 0.24 * Math.cos(0.056 * z - 0.014 * x);
      const pocket = Math.max(0, Math.sin(x * 0.018 - z * 0.027) * Math.cos(z * 0.029));
      const spread = k * (0.82 + rnd() * 0.35) * (1 - pocket * 0.16);
      const height = k * (0.72 + 0.36 * age + rnd() * 0.19) * (rnd() < 0.14 ? 0.61 : 1);
      dummy.rotation.set((rnd() - 0.5) * 0.08, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.08);
      dummy.scale.set(spread, height, spread * (0.91 + rnd() * 0.18));
      dummy.updateMatrix();
      mesh.setMatrixAt(slot, dummy.matrix);
      const grove = 0.5 + 0.27 * Math.sin(x * 0.044 + z * 0.012) + 0.23 * Math.cos(z * 0.051);
      // Cooler, narrow firs in pockets rather than independent colour noise.
      // Reuse instance colours on both tiers; no additional forest cards.
      col.copy(shade).lerp(fresh, grove * 0.67 + rnd() * 0.33).lerp(blueFir, pocket * 0.78);
      mesh.setColorAt(slot, col.multiplyScalar((0.7 + 0.55 * rnd()) * (0.86 + 0.24 * age)));
    }
    mesh.computeBoundingSphere();
    // Both presets reference the same instance buffers. The fast front row
    // keeps the needle texture on two cards instead of three folded ones.
    const fast = new THREE.InstancedMesh(id ? solids : backdrop, id ? solidMat : material, 0);
    fast.name = mesh.name;
    fast.count = mesh.count;
    fast.instanceMatrix = mesh.instanceMatrix;
    fast.instanceColor = mesh.instanceColor;
    fast.computeBoundingSphere();
    const detail = new ForestDetail();
    detail.add(fast, mesh);
    world.add(detail);
    yield;
  }
}

export function* buildSpaScenery(world, track, terrain) {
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
  yield* addForest(world, track, open, terrain);
}
