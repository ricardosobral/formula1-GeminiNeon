import * as THREE from 'three';

/**
 * Wings, floor and fin shaped after the "F1 2026 concept (polygon model)" by Qvist_designs (Sketchfab, CC BY 4.0).
 * Nothing of that model's mesh is used: these are simple generated surfaces laid through a few hundred measurements
 * of it (see CREDITS.md), scaled to this game's 3.60 m wheelbase.
 *
 * Everything is in car coordinates: metres, +z towards the nose, +x the car's left, y up from the ground.
 */

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (t) => Math.max(0, Math.min(1, t));
const sstep = (e0, e1, x) => { const u = clamp01((x - e0) / (e1 - e0)); return u * u * (3 - 2 * u); };

/** Smooth curve through [x, y] pairs (cubic, flat beyond the ends). */
function curve(pairs) {
  const p = [...pairs].sort((a, b) => a[0] - b[0]);
  const n = p.length;
  const m = p.map((_, i) => {
    if (i === 0) return (p[1][1] - p[0][1]) / (p[1][0] - p[0][0]);
    if (i === n - 1) return (p[n - 1][1] - p[n - 2][1]) / (p[n - 1][0] - p[n - 2][0]);
    return (p[i + 1][1] - p[i - 1][1]) / (p[i + 1][0] - p[i - 1][0]);
  });
  return (x) => {
    if (x <= p[0][0]) return p[0][1];
    if (x >= p[n - 1][0]) return p[n - 1][1];
    let i = 1;
    while (x > p[i][0]) i++;
    const h = p[i][0] - p[i - 1][0], t = (x - p[i - 1][0]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * p[i - 1][1] + (t3 - 2 * t2 + t) * h * m[i - 1] + (-2 * t3 + 3 * t2) * p[i][1] + (t3 - t2) * h * m[i];
  };
}

/**
 * Like curve(), but it never overshoots: between two points it stays between their values, so a steep rise followed
 * by a level stretch gives a clean shoulder instead of a bump and a dip.
 */
export function easyCurve(pairs) {
  const p = [...pairs].sort((a, b) => a[0] - b[0]);
  const n = p.length;
  const d = [];
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0]));
  const m = p.map((_, i) => {
    if (i === 0) return d[0];
    if (i === n - 1) return d[n - 2];
    return d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]);
  });
  return (x) => {
    if (x <= p[0][0]) return p[0][1];
    if (x >= p[n - 1][0]) return p[n - 1][1];
    let i = 1;
    while (x > p[i][0]) i++;
    const h = p[i][0] - p[i - 1][0], t = (x - p[i - 1][0]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * p[i - 1][1] + (t3 - 2 * t2 + t) * h * m[i - 1] + (-2 * t3 + 3 * t2) * p[i][1] + (t3 - t2) * h * m[i];
  };
}

/** Straight-line lookup through [x, y] pairs. */
function table(pairs) {
  const p = [...pairs].sort((a, b) => a[0] - b[0]);
  return (x) => {
    if (x <= p[0][0]) return p[0][1];
    for (let i = 1; i < p.length; i++) if (x <= p[i][0]) return lerp(p[i - 1][1], p[i][1], (x - p[i - 1][0]) / (p[i][0] - p[i - 1][0]));
    return p[p.length - 1][1];
  };
}

/**
 * A thin solid sheet: the surface f(u, v) thickened by off(u, v) (half each way), closed round its rim.
 * uvFn(u, v, side, edge) gives texture coordinates (side: 1 = the face on the +off side, -1 = the other face,
 * 0 = the rim; on the rim, edge says which face that rim point belongs to: 1 or -1).
 * Without uvFn the faces are mapped [u, v] and the rim is given the texture's AVERAGE colour: its two sides are set
 * many repeats of the texture apart, so the graphics card reaches for its smallest, fully blended copy. (Giving both
 * sides of the rim the same coordinates smears one line of the texture across it, which on carbon weave shows as a
 * row of light and dark teeth along every thin edge; a true-to-scale strip of weave shows as a row of dashes.)
 */
function slab(nu, nv, f, off, uvFn = null) {
  const pos = [], uv = [], idx = [];
  const P = (u, v, s) => { const p = f(u, v), o = off(u, v); return [p[0] + s * o[0], p[1] + s * o[1], p[2] + s * o[2]]; };
  // which way round the triangles go, so that every face looks outwards
  const e = 1e-3, c0 = f(0.5, 0.5), cu = f(0.5 + e, 0.5), cv = f(0.5, 0.5 + e), o0 = off(0.5, 0.5);
  const a = [cu[0] - c0[0], cu[1] - c0[1], cu[2] - c0[2]], b = [cv[0] - c0[0], cv[1] - c0[1], cv[2] - c0[2]];
  const nrm = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const flip = nrm[0] * o0[0] + nrm[1] * o0[1] + nrm[2] * o0[2] < 0;
  const tri = (i, j, k) => (flip ? idx.push(i, k, j) : idx.push(i, j, k));
  for (const s of [0.5, -0.5]) {
    const base = pos.length / 3;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv;
      pos.push(...P(u, v, s));
      uv.push(...(uvFn ? uvFn(u, v, Math.sign(s)) : [u, v]));
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const p0 = base + j * (nu + 1) + i, p1 = p0 + 1, p2 = p0 + nu + 1, p3 = p2 + 1;
      if (s > 0) { tri(p0, p1, p2); tri(p1, p3, p2); } else { tri(p0, p2, p1); tri(p1, p2, p3); }
    }
  }
  const rim = [];
  for (let i = 0; i <= nu; i++) rim.push([i / nu, 0]);
  for (let j = 1; j <= nv; j++) rim.push([1, j / nv]);
  for (let i = nu - 1; i >= 0; i--) rim.push([i / nu, 1]);
  for (let j = nv - 1; j >= 1; j--) rim.push([0, j / nv]);
  const base = pos.length / 3;
  const FAR = 37; // repeats of the texture between the two sides of the rim
  for (const [u, v] of rim) {
    pos.push(...P(u, v, 0.5), ...P(u, v, -0.5));
    if (uvFn) uv.push(...uvFn(u, v, 0, 1), ...uvFn(u, v, 0, -1));
    else uv.push(u, v, u + FAR, v + FAR);
  }
  for (let k = 0; k < rim.length; k++) {
    const p0 = base + 2 * k, p1 = p0 + 1, p2 = base + 2 * ((k + 1) % rim.length), p3 = p2 + 1;
    tri(p0, p1, p2); tri(p1, p3, p2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function merge(geos) {
  const pos = [], uv = [], nrm = [], idx = [];
  let base = 0;
  for (const g of geos) {
    const p = g.attributes.position, t = g.attributes.uv, n = g.attributes.normal, ix = g.index;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      uv.push(t.getX(i), t.getY(i));
      nrm.push(n.getX(i), n.getY(i), n.getZ(i));
    }
    for (let i = 0; i < ix.count; i++) idx.push(base + ix.getX(i));
    base += p.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  out.setIndex(idx);
  return out;
}

/** Re-express a part about a hinge at (y, z), turned back by angle, so the game can hinge it there at that angle. */
function aboutHinge(geo, hy, hz, angle = 0) {
  geo.translate(0, -hy, -hz);
  if (angle) geo.rotateX(-angle);
  return geo;
}

/**
 * One wing element between x0 and x1: leading edge le(|x|), chord(|x|), height of its upper surface at the leading
 * and trailing edge. Texture: u across the whole wing (halfSpan), v 0..0.5 over the top (front to back), 0.5..1 underneath.
 */
function wingElement({ x0, x1, halfSpan, nu = 20, nv = 7, le, chord, topLE, topTE, thick = 0.02, bow = 0 }) {
  const th = (v) => thick * (0.45 + 0.55 * 4 * v * (1 - v));
  const bowAt = typeof bow === 'function' ? bow : () => bow;
  return slab(
    nu, nv,
    (u, v) => {
      const x = lerp(x0, x1, u), ax = Math.abs(x);
      return [x, lerp(topLE(ax), topTE(ax), v) + bowAt(ax) * 4 * v * (1 - v) - 0.5 * th(v), le(ax) - chord(ax) * v];
    },
    (u, v) => [0, th(v), 0],
    (u, v, side) => [(lerp(x0, x1, u) + halfSpan) / (2 * halfSpan), side < 0 ? 1 - 0.5 * v : 0.5 * v]
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Front wing: three swept elements, low inner endplates, and an outer footplate with its own small plate.
// ---------------------------------------------------------------------------------------------------------------
export const FRONT_WING = {
  flap2Hinge: { y: 0.150, z: 2.740, rest: 0.14 }, // "rest" = the angle the game holds the flap at when it is closed
  flap3Hinge: { y: 0.185, z: 2.615, rest: 0.22 },
};

export function buildRefFrontWing() {
  const HALF = 0.722; // all three elements run right across, passing under the nose
  const le1 = curve([[0, 3.050], [0.10, 3.040], [0.223, 3.000], [0.338, 2.950], [0.445, 2.900], [0.553, 2.850], [0.66, 2.800], [0.722, 2.772]]);
  const chord1 = curve([[0, 0.270], [0.2, 0.263], [0.4, 0.222], [0.6, 0.243], [0.722, 0.235]]);
  const top1LE = curve([[0, 0.150], [0.2, 0.172], [0.4, 0.216], [0.6, 0.223], [0.722, 0.222]]);
  const top1TE = curve([[0, 0.125], [0.2, 0.126], [0.4, 0.172], [0.6, 0.182], [0.722, 0.183]]);
  const le2 = (ax) => le1(ax) - chord1(ax) + 0.006;
  const chord2 = curve([[0, 0.106], [0.15, 0.112], [0.2, 0.118], [0.4, 0.150], [0.6, 0.118], [0.722, 0.104]]);
  const top2LE = curve([[0, 0.143], [0.15, 0.148], [0.2, 0.154], [0.4, 0.197], [0.6, 0.210], [0.722, 0.212]]);
  const top2TE = curve([[0, 0.137], [0.15, 0.141], [0.2, 0.146], [0.4, 0.195], [0.6, 0.206], [0.722, 0.208]]);
  const le3 = (ax) => le2(ax) - chord2(ax) + 0.006;
  const chord3 = curve([[0, 0.122], [0.15, 0.130], [0.2, 0.146], [0.4, 0.188], [0.6, 0.152], [0.722, 0.120]]);
  const top3LE = curve([[0, 0.177], [0.15, 0.182], [0.2, 0.188], [0.4, 0.243], [0.6, 0.248], [0.722, 0.250]]);
  const top3TE = curve([[0, 0.216], [0.15, 0.226], [0.2, 0.236], [0.4, 0.325], [0.6, 0.312], [0.722, 0.300]]);

  const fwMain = wingElement({ x0: -HALF, x1: HALF, halfSpan: HALF, nu: 44, le: le1, chord: chord1, topLE: top1LE, topTE: top1TE, thick: 0.026, bow: (ax) => lerp(-0.012, -0.006, sstep(0, 0.2, ax)) });
  const half = (le, chord, topLE, topTE, thick) =>
    wingElement({ x0: -HALF, x1: HALF, halfSpan: HALF, nu: 44, le, chord, topLE, topTE, thick, bow: -0.004 });
  const h2 = FRONT_WING.flap2Hinge, h3 = FRONT_WING.flap3Hinge;
  const fwFlap2 = aboutHinge(half(le2, chord2, top2LE, top2TE, 0.022), h2.y, h2.z, h2.rest);
  const fwFlap3 = aboutHinge(half(le3, chord3, top3LE, top3TE, 0.022), h3.y, h3.z, h3.rest);

  // Inner endplate: a low plate standing on the wing's tip, its top edge rising towards the back in two steps.
  const epTop = table([[2.85, 0.235], [2.80, 0.268], [2.60, 0.365], [2.575, 0.328], [2.40, 0.352], [2.375, 0.320]]);
  const endplate = (s) => merge([
    slab(18, 5,
      (u, v) => { const z = lerp(2.85, 2.375, u); return [s * (0.728 - 0.010 * sstep(2.62, 2.85, z)), lerp(0.117, epTop(z), v), z]; },
      () => [s * 0.012, 0, 0]),
    // the pylon that hangs the wing from the nose
    slab(6, 3,
      (u, v) => { const z = lerp(2.99, 2.80, u); return [s * 0.062, lerp(0.125, lerp(0.262, 0.282, u), v), z]; },
      () => [s * 0.010, 0, 0]),
  ]);

  // Outside it: a footplate out to the car's full width, running back to just ahead of the tyre, with a small plate
  // standing on its outer edge.
  const footY = (x, z) => lerp(lerp(0.128, 0.166, sstep(0.72, 0.90, x)), 0.181, sstep(2.50, 2.66, z));
  const outerEdge = table([[2.78, 0.760], [2.75, 0.825], [2.70, 0.924], [2.65, 0.943], [2.10, 0.945], [2.07, 0.925]]);
  const outerPlateTop = curve([[2.635, 0.262], [2.60, 0.313], [2.40, 0.352], [2.30, 0.318], [2.20, 0.250], [2.13, 0.185]]);
  const footplate = (s) => merge([
    slab(16, 6,
      (u, v) => { const z = lerp(2.78, 2.07, u), x = lerp(0.722, outerEdge(z), v); return [s * x, footY(x, z) - 0.006, z]; },
      () => [0, 0.012, 0]),
    slab(18, 4,
      (u, v) => { const z = lerp(2.635, 2.130, u); return [s * 0.938, lerp(0.150, outerPlateTop(z), v), z]; },
      () => [s * 0.012, 0, 0]),
  ]);

  return {
    fwMain, fwFlap2, fwFlap3,
    fwEndplateL: endplate(1), fwEndplateR: endplate(-1),
    fwFootplateL: footplate(1), fwFootplateR: footplate(-1),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Rear wing: three elements that sit higher towards the tips, between endplates that stand upright beside the wing
// and sweep inwards below it (clearing the rear tyres) to a narrow foot.
// ---------------------------------------------------------------------------------------------------------------
export const REAR_WING = {
  flapHinge: { y: 0.830, z: -2.285 }, // elements 2 and 3 hinge here (they flatten in straight-line mode)
  endplateX: (y) => lerp(0.390, 0.606, sstep(0.47, 0.79, y)), // centre of the endplate at height y
  top: 0.972, bottom: 0.232, rearEdge: -2.674,
};

export function buildRefRearWing() {
  const HALF = 0.597;
  const tip = (ax) => Math.pow(Math.min(1, ax / 0.56), 1.6); // 0 at the centre, 1 near the tips
  const element = (le, chord, topLE0, topLE1, topTE0, topTE1, thick, bow) => wingElement({
    x0: -HALF, x1: HALF, halfSpan: HALF, nu: 34, nv: 7,
    le: () => le, chord: () => chord,
    topLE: (ax) => lerp(topLE0, topLE1, tip(ax)), topTE: (ax) => lerp(topTE0, topTE1, tip(ax)), thick, bow,
  });
  const rwMain = element(-2.050, 0.228, 0.855, 0.912, 0.812, 0.874, 0.034, 0.004);
  const h = REAR_WING.flapHinge;
  const rwMidFlap = aboutHinge(element(-2.272, 0.141, 0.841, 0.903, 0.846, 0.905, 0.020, -0.004), h.y, h.z);
  const rwTopFlap = aboutHinge(element(-2.420, 0.118, 0.890, 0.920, 0.978, 0.976, 0.016, -0.006), h.y, h.z);

  const zFront = curve([[0.232, -2.300], [0.50, -2.215], [0.77, -2.025], [0.92, -2.045], [0.955, -2.090], [0.972, -2.170]]);
  const zRear = curve([[0.232, -2.550], [0.50, -2.572], [0.66, -2.630], [0.79, -2.672], [0.94, -2.674], [0.972, -2.640]]);
  const endplate = (s) => slab(
    14, 22,
    (u, v) => { const y = lerp(REAR_WING.bottom, REAR_WING.top, v); return [s * REAR_WING.endplateX(y), y, lerp(zFront(y), zRear(y), u)]; },
    () => [s * 0.020, 0, 0]
  );
  return { rwMain, rwMidFlap, rwTopFlap, rwEndplateL: endplate(1), rwEndplateR: endplate(-1) };
}

// ---------------------------------------------------------------------------------------------------------------
// Floor: a thin plate whose edge steps in towards the back, a deeper plank down the middle, a strip reaching forward
// under each wheel-wake board, and the boards themselves (tall plates curving in from behind the front tyres).
// ---------------------------------------------------------------------------------------------------------------
const FLOOR_TOP = 0.102;
const floorEdge = table([
  [1.35, 0.895], [1.075, 0.905], [1.04, 0.920], [0.95, 0.931], [0.78, 0.918], [0.64, 0.877], [0.50, 0.822], [0.40, 0.794], [0.30, 0.792], [0.0, 0.781],
  [-0.60, 0.762], [-0.64, 0.750], [-0.70, 0.729], [-1.42, 0.729], [-1.465, 0.705], [-1.50, 0.430], [-1.80, 0.400],
]);

export function buildRefFloor() {
  const plate = slab(
    46, 12,
    (u, v) => { const z = lerp(0.70, -1.80, u); return [lerp(-1, 1, v) * floorEdge(z), FLOOR_TOP - 0.010, z]; },
    () => [0, 0.020, 0]
  );
  const strip = (s) => slab(
    10, 3,
    (u, v) => { const z = lerp(1.35, 0.68, u); return [s * lerp(lerp(0.700, floorEdge(z) - 0.03, sstep(0.93, 1.06, z)), floorEdge(z), v), FLOOR_TOP - 0.010, z]; },
    () => [0, 0.020, 0]
  );
  // The plank: narrow under the front of the tub, widest under the cockpit, 6 cm deep
  const plankW = curve([[1.27, 0.085], [1.20, 0.131], [0.95, 0.208], [0.64, 0.222], [0.50, 0.265], [0.30, 0.345], [0.0, 0.372], [-0.5, 0.360], [-1.1, 0.280], [-1.6, 0.200], [-1.9, 0.160]]);
  const plank = slab(
    40, 4,
    (u, v) => { const z = lerp(1.27, -1.90, u); return [lerp(-1, 1, v) * plankW(z), 0.066, z]; },
    () => [0, 0.054, 0]
  );
  const floor = merge([plate, strip(1), strip(-1), plank]);

  // Wheel-wake boards
  const boardX = curve([[1.35, 0.889], [1.075, 0.900], [1.04, 0.918], [0.95, 0.925], [0.78, 0.912], [0.64, 0.871], [0.50, 0.816], [0.38, 0.789]]);
  const boardTop = easyCurve([[1.35, 0.108], [1.20, 0.205], [1.075, 0.300], [1.04, 0.430], [1.00, 0.495], [0.95, 0.513], [0.86, 0.450], [0.78, 0.392], [0.64, 0.385], [0.50, 0.300], [0.40, 0.170], [0.38, 0.125]]);
  // Sample points are spread evenly ALONG the outline, not evenly along the car: the steep rise at the front gets
  // as many as the long slopes, so the top edge is a smooth line from every angle.
  const Z0 = 1.35, Z1 = 0.38, FINE = 400;
  const along = [0];
  for (let i = 1; i <= FINE; i++) {
    const za = lerp(Z0, Z1, (i - 1) / FINE), zb = lerp(Z0, Z1, i / FINE);
    along.push(along[i - 1] + Math.hypot(zb - za, boardTop(zb) - boardTop(za)));
  }
  const zAt = (u) => {
    const target = u * along[FINE];
    let i = 1;
    while (i < FINE && along[i] < target) i++;
    return lerp(Z0, Z1, (i - 1 + (target - along[i - 1]) / Math.max(1e-9, along[i] - along[i - 1])) / FINE);
  };
  // Texture by real distance, so the carbon weave is the same size all over the board (stretching it from the floor
  // to the top edge made it coarse where the board is tall and fine where it is low). The thin edge gets the
  // weave's average colour, like the rim of every other sheet (see slab).
  const WEAVE = 1.0; // metres of board per repeat of the texture
  const boardUv = (u, v, side, edge = 0) => {
    const z = zAt(u);
    return [(Z0 - z) / WEAVE + (edge < 0 ? 37 : 0), (lerp(FLOOR_TOP - 0.004, boardTop(z), v) - FLOOR_TOP) / WEAVE + (edge < 0 ? 37 : 0)];
  };
  const board = (s) => slab(
    84, 6,
    (u, v) => { const z = zAt(u); return [s * boardX(z), lerp(FLOOR_TOP - 0.004, boardTop(z), v), z]; },
    () => [s * 0.012, 0, 0],
    boardUv
  );
  return { floor, bargeboardL: board(1), bargeboardR: board(-1) };
}

// ---------------------------------------------------------------------------------------------------------------
// The thin blade that carries the fin's line on behind it, and the low deck between the rear wheels.
// ---------------------------------------------------------------------------------------------------------------
export function buildRefFinBlade() {
  const top = table([[-0.62, 1.062], [-0.85, 1.002], [-1.43, 0.843], [-1.68, 0.843]]);
  const foot = table([[-0.62, 0.86], [-0.90, 0.80], [-1.10, 0.76], [-1.30, 0.72], [-1.55, 0.675], [-1.68, 0.655]]); // inside the body
  return slab(
    22, 4,
    (u, v) => { const z = lerp(-0.62, -1.68, u); return [0, lerp(foot(z), top(z), v), z]; },
    () => [0.012, 0, 0]
  );
}

export function buildRefRearDeck() {
  return slab(
    6, 8,
    (u, v) => { const z = lerp(-1.73, -2.028, u); return [lerp(-0.525, 0.525, v), 0.545 - 0.012 * u, z]; },
    () => [0, 0.018, 0]
  );
}
