import * as THREE from 'three';

/**
 * FIA 2026 car — main body, version 2 (nose kept, cockpit sides + sidepods + engine cover rebuilt from scratch).
 *
 * How the body is described
 * -------------------------
 * The body is a row of cross-sections ("rings") from nose to tail. Each cross-section is a smooth closed curve drawn
 * through 15 named points per side (top centre, engine-cover flank, waist, sidepod top, sidepod edge, flank, undercut,
 * floor...). The tables below give where each named point sits at a handful of stations along the car; in between,
 * every point glides smoothly. Nothing else shapes the body: no bulges added on top of other bulges.
 *
 * Proportions were measured from the FIA reference renders (side and top views):
 *   - sidepod half-width: 0.72 m beside the cockpit, pinching in hard to ~0.29 m by z = -1.3 (tight "coke bottle")
 *   - sidepod leading edge swept back: inner corner ~z 0.64, outer corner ~z 0.34
 *   - sidepod ridge (upper stripe) 0.55 m high at the cockpit, 0.43 m ahead of the rear wheel
 *   - engine cover: tent-shaped, flanks ~45-55 degrees, spine level behind the airbox then falling steadily to the tail
 *
 * Coordinates: x = sideways (+x is the car's left), y = up, z = along the car (+z is forward). Units are metres.
 * Texture coordinates: u runs round the section (0 = left edge, 0.25 = top centre, 0.5 = right edge, 0.75 = belly),
 * v runs from the nose tip (0) to the tail (1).
 */

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Smooth interpolation through points without overshoot (monotone cubic). xs must be ascending. */
function pchip(xs, ys) {
  const n = xs.length;
  const h = [], d = [];
  for (let i = 0; i < n - 1; i++) {
    h.push(xs[i + 1] - xs[i]);
    d.push((ys[i + 1] - ys[i]) / h[i]);
  }
  const m = new Array(n).fill(0);
  if (n === 2) {
    m[0] = m[1] = d[0];
  } else {
    for (let i = 1; i < n - 1; i++) {
      if (d[i - 1] * d[i] > 0) {
        const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1];
        m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
      }
    }
    const end = (h0, h1, d0, d1) => {
      let v = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1);
      if (v * d0 <= 0) v = 0;
      else if (d0 * d1 <= 0 && Math.abs(v) > 3 * Math.abs(d0)) v = 3 * d0;
      return v;
    };
    m[0] = end(h[0], h[1], d[0], d[1]);
    m[n - 1] = end(h[n - 2], h[n - 3], d[n - 2], d[n - 3]);
  }
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (x > xs[i + 1]) i++;
    const t = (x - xs[i]) / h[i];
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h[i] * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h[i] * m[i + 1];
  };
}

// ---------------------------------------------------------------------------------------------------------------
// 1. Nose and front of the tub: unchanged from the previous model (simple rounded-box sections).
//    [z, half-width, bottom height, deck height]
// ---------------------------------------------------------------------------------------------------------------
const NOSE = [
  [2.905, 0.028, 0.096, 0.114],
  [2.878, 0.114, 0.090, 0.138],
  [2.785, 0.146, 0.098, 0.200],
  [2.590, 0.168, 0.130, 0.315],
  [2.280, 0.188, 0.178, 0.440],
  [1.920, 0.206, 0.214, 0.542],
  [1.680, 0.220, 0.222, 0.598],
  [1.280, 0.252, 0.205, 0.650],
  [0.900, 0.290, 0.150, 0.668],
  [0.620, 0.295, 0.095, 0.656],
  [0.420, 0.300, 0.072, 0.642],
];
const TAIL = [
  [-1.96, 0.170, 0.240, 0.540],
  [-2.14, 0.116, 0.328, 0.502],
];
const noseZ = NOSE.map((r) => r[0]).reverse();
const fNoseW = pchip(noseZ, NOSE.map((r) => r[1]).reverse());
const fNoseB = pchip(noseZ, NOSE.map((r) => r[2]).reverse());
const fNoseD = pchip(noseZ, NOSE.map((r) => r[3]).reverse());

/** Point on a rounded-box section at a given angle (degrees; 0 = left edge, 90 = top centre, -90 = bottom centre). */
function boxPoint(w, yBot, yDeck, angDeg) {
  const a = (angDeg * Math.PI) / 180;
  const c = Math.cos(a), s = Math.sin(a);
  const p = s >= 0 ? 3.2 : 3.1;
  const cy = 0.5 * (yBot + yDeck), ry = Math.max(0.008, 0.5 * (yDeck - yBot));
  return [Math.sign(c) * Math.pow(Math.abs(c), 2 / p) * w, cy + Math.sign(s) * Math.pow(Math.abs(s), 2 / p) * ry];
}
const nosePoint = (z, angDeg) => boxPoint(Math.max(0.012, fNoseW(z)), fNoseB(z), fNoseD(z), angDeg);

// ---------------------------------------------------------------------------------------------------------------
// 2. Named points of a cross-section (left half, from top centre round to bottom centre).
//    "ang" places the point on the plain tub ahead of the sidepods and fixes its texture coordinate (u = ang / 360).
//    "pod" marks the points that jump outwards where the sidepod starts.
// ---------------------------------------------------------------------------------------------------------------
const KP = [
  { name: 'T',  ang: 90,  tex: 0.250 },             // top centre (deck centre in the cockpit zone, spine of the engine cover)
  { name: 'C1', ang: 72,  tex: 0.222 },             // deck / crown of the engine cover
  { name: 'C2', ang: 52,  tex: 0.168 },             // cockpit side top / middle of the engine-cover flank
  { name: 'W',  ang: 36,  tex: 0.100 },             // waist: where the cockpit side or engine cover meets the sidepod top
  { name: 'P1', ang: 31,  tex: 0.075, pod: true },  // sidepod top, inner
  { name: 'P2', ang: 26,  tex: 0.050, pod: true },  // sidepod top, outer
  { name: 'S',  ang: 21,  tex: 0.025, pod: true },  // sidepod shoulder (the ridge the upper stripe runs along)
  { name: 'E',  ang: 16,  tex: 0.000, pod: true },  // sidepod edge: the widest point
  { name: 'R',  ang: 11,  tex: -0.025, pod: true }, // flank just under the edge
  { name: 'U1', ang: 7,   tex: -0.056, pod: true }, // lower flank, where the undercut starts
  { name: 'V',  ang: 3,   tex: -0.086 },            // deepest point of the undercut (on the tub wall at the pod's front)
  { name: 'U2', ang: -42, tex: -0.1167 },           // lower tub side
  { name: 'F',  ang: -62, tex: -0.1722 },           // where the tub meets the floor
  { name: 'B1', ang: -76, tex: -0.2111 },           // underside
  { name: 'B',  ang: -90, tex: -0.250 },            // bottom centre
];
// "ang" also fixes where each point's control sits round the section (s = ang / 360).
// "tex" is the texture coordinate used behind the pod's front, where the pod points spread out over the pod surface.
const IDX = Object.fromEntries(KP.map((k, i) => [k.name, i]));

/** Where the sidepods begin (their inner front corner). The front edge sweeps back from here towards the outside. */
export const POD_START_Z = 0.64;
const POD_SWEEP = 0.30; // how much further back the outer front corner sits (m)

// Stations along the car where the shape is specified (front to back).
const ST = [0.42, 0.20, 0.00, -0.20, -0.36, -0.50, -0.68, -0.90, -1.10, -1.30, -1.55, -1.80];
const ST_POD = [POD_START_Z, ...ST];

// Each row: one value per station in ST (points that exist ahead of the sidepod), or per station in ST_POD.
const TABLE = {
  // Top centre height. Stays low behind the head until z = -0.20, then stands up inside the airbox snout to become
  // the engine cover (the snout is only the front 30 cm; from there back the cover itself is the body).
  Ty:  [0.650, 0.660, 0.680, 0.705, 1.000, 1.000, 0.985, 0.930, 0.880, 0.822, 0.765, 0.680],
  C1x: [0.145, 0.150, 0.150, 0.140, 0.088, 0.086, 0.082, 0.082, 0.078, 0.072, 0.062, 0.058],
  C1y: [0.650, 0.660, 0.680, 0.705, 0.962, 0.962, 0.950, 0.895, 0.845, 0.790, 0.735, 0.652],
  C2x: [0.235, 0.245, 0.250, 0.245, 0.200, 0.202, 0.200, 0.202, 0.188, 0.162, 0.125, 0.100],
  C2y: [0.640, 0.655, 0.678, 0.700, 0.800, 0.805, 0.800, 0.770, 0.725, 0.675, 0.630, 0.575],
  Wx:  [0.300, 0.310, 0.315, 0.320, 0.326, 0.322, 0.312, 0.300, 0.270, 0.215, 0.165, 0.125],
  Wy:  [0.600, 0.615, 0.635, 0.655, 0.670, 0.658, 0.630, 0.590, 0.545, 0.500, 0.470, 0.455],
  U2x: [0.260, 0.330, 0.420, 0.500, 0.520, 0.510, 0.490, 0.430, 0.340, 0.215, 0.160, 0.135],
  U2y: [0.140, 0.115, 0.100, 0.090, 0.085, 0.085, 0.085, 0.090, 0.100, 0.125, 0.150, 0.200],
  Fx:  [0.200, 0.260, 0.330, 0.400, 0.420, 0.410, 0.400, 0.350, 0.280, 0.180, 0.135, 0.115],
  Fy:  [0.095, 0.080, 0.072, 0.066, 0.064, 0.064, 0.065, 0.068, 0.075, 0.095, 0.115, 0.160],
  By:  [0.072, 0.062, 0.057, 0.055, 0.055, 0.055, 0.056, 0.058, 0.061, 0.066, 0.078, 0.122],
  // Sidepod (first value is at the pod's front, z = POD_START_Z)
  Sy:  [0.555, 0.557, 0.558, 0.555, 0.545, 0.530, 0.515, 0.503, 0.478, 0.455, 0.430, 0.405, 0.390], // ridge height
  Ex:  [0.600, 0.660, 0.705, 0.720, 0.720, 0.705, 0.680, 0.640, 0.560, 0.450, 0.290, 0.205, 0.160], // half-width
  Rx:  [0.585, 0.650, 0.695, 0.710, 0.710, 0.695, 0.670, 0.630, 0.550, 0.440, 0.282, 0.198, 0.156],
  Ry:  [0.445, 0.435, 0.425, 0.415, 0.405, 0.390, 0.375, 0.360, 0.330, 0.300, 0.290, 0.285, 0.295],
  U1x: [0.500, 0.560, 0.630, 0.665, 0.675, 0.665, 0.640, 0.605, 0.525, 0.415, 0.262, 0.188, 0.150],
  U1y: [0.425, 0.380, 0.330, 0.300, 0.285, 0.270, 0.260, 0.250, 0.235, 0.225, 0.235, 0.240, 0.262],
  Vx:  [0.297, 0.360, 0.470, 0.540, 0.585, 0.590, 0.570, 0.540, 0.470, 0.370, 0.238, 0.176, 0.145],
  Vy:  [0.405, 0.300, 0.220, 0.190, 0.175, 0.165, 0.160, 0.155, 0.150, 0.150, 0.172, 0.192, 0.230],
};
const EDGE_DROP = 0.05; // the edge sits this far below the ridge

// Fore stations (plain tub, taken from the nose sections) so each curve arrives at the pod zone without a kink.
const FORE = [0.95, 0.78, POD_START_Z];

function buildCurves() {
  const tailPt = (row, ang) => boxPoint(row[1], row[2], row[3], ang);
  const make = (zs, vals) => {
    const pairs = zs.map((z, i) => [z, vals[i]]).sort((a, b) => a[0] - b[0]);
    return pchip(pairs.map((p) => p[0]), pairs.map((p) => p[1]));
  };
  // value(z) for a point that exists the whole way: nose-derived fore stations + table + tail
  const whole = (ang, comp, tableRow) => make(
    [...FORE, ...ST, TAIL[0][0], TAIL[1][0]],
    [...FORE.map((z) => nosePoint(z, ang)[comp]), ...tableRow, tailPt(TAIL[0], ang)[comp], tailPt(TAIL[1], ang)[comp]],
  );
  // value(z) for a sidepod point: table (from the pod's front) + tail
  const pod = (ang, comp, tableRow) => make(
    [...ST_POD, TAIL[0][0], TAIL[1][0]],
    [...tableRow, tailPt(TAIL[0], ang)[comp], tailPt(TAIL[1], ang)[comp]],
  );
  // value(z) for V: on the tub wall ahead of the pod (nose-derived), then its table (whose first value is at the pod's front)
  const wholeFromPod = (ang, comp, tableRow) => make(
    [0.95, 0.78, ...ST_POD, TAIL[0][0], TAIL[1][0]],
    [nosePoint(0.95, ang)[comp], nosePoint(0.78, ang)[comp], ...tableRow, tailPt(TAIL[0], ang)[comp], tailPt(TAIL[1], ang)[comp]],
  );
  return {
    Ty: whole(90, 1, TABLE.Ty),
    C1x: whole(72, 0, TABLE.C1x), C1y: whole(72, 1, TABLE.C1y),
    C2x: whole(52, 0, TABLE.C2x), C2y: whole(52, 1, TABLE.C2y),
    Wx: whole(36, 0, TABLE.Wx), Wy: whole(36, 1, TABLE.Wy),
    U2x: whole(-42, 0, TABLE.U2x), U2y: whole(-42, 1, TABLE.U2y),
    Fx: whole(-62, 0, TABLE.Fx), Fy: whole(-62, 1, TABLE.Fy),
    By: whole(-90, 1, TABLE.By),
    Sy: pod(21, 1, TABLE.Sy),
    Ex: pod(16, 0, TABLE.Ex),
    Ey: pod(16, 1, TABLE.Sy.map((v) => v - EDGE_DROP)),
    Rx: pod(11, 0, TABLE.Rx), Ry: pod(11, 1, TABLE.Ry),
    U1x: pod(7, 0, TABLE.U1x), U1y: pod(7, 1, TABLE.U1y),
    Vx: wholeFromPod(3, 0, TABLE.Vx), Vy: wholeFromPod(3, 1, TABLE.Vy),
  };
}

/** The 15 named points of the left half-section at z. withPod = false gives the plain tub (ahead of the sidepod). */
function namedPoints(C, z, withPod) {
  const pts = new Array(KP.length);
  const T = [0, C.Ty(z)], C1 = [C.C1x(z), C.C1y(z)], C2 = [C.C2x(z), C.C2y(z)], W = [C.Wx(z), C.Wy(z)];
  const U2 = [C.U2x(z), C.U2y(z)], F = [C.Fx(z), C.Fy(z)], By = C.By(z);
  pts[IDX.T] = T; pts[IDX.C1] = C1; pts[IDX.C2] = C2; pts[IDX.W] = W;
  pts[IDX.U2] = U2; pts[IDX.F] = F;
  const V = [C.Vx(z), C.Vy(z)];
  pts[IDX.V] = V;
  pts[IDX.B1] = [F[0] * 0.58, By + 0.004];
  pts[IDX.B] = [0, By];
  if (withPod) {
    const E = [C.Ex(z), C.Ey(z)];
    const Sy = C.Sy(z);
    const span = Math.max(0, E[0] - W[0]);
    const S = [W[0] + 0.92 * span, Sy];
    pts[IDX.P1] = [W[0] + 0.34 * (S[0] - W[0]), W[1] + 0.34 * (S[1] - W[1]) + 0.006];
    pts[IDX.P2] = [W[0] + 0.68 * (S[0] - W[0]), W[1] + 0.68 * (S[1] - W[1]) + 0.008];
    pts[IDX.S] = S;
    pts[IDX.E] = E;
    pts[IDX.R] = [C.Rx(z), C.Ry(z)];
    pts[IDX.U1] = [C.U1x(z), C.U1y(z)];
  } else {
    // No sidepod here: these points simply lie on the tub side, between the waist and the lower tub side
    // (behind the pod's front this "tub only" outline is still needed for a short blend: carry the tub-side arc along,
    // shifted so that it still ends exactly on the waist and undercut points)
    const zb = Math.max(z, POD_START_Z);
    const bW = nosePoint(zb, 36), bV = nosePoint(zb, 3);
    for (const k of KP) {
      if (!k.pod) continue;
      const f = (36 - k.ang) / (36 - 3);
      const base = nosePoint(zb, k.ang);
      pts[IDX[k.name]] = [
        base[0] + (1 - f) * (W[0] - bW[0]) + f * (V[0] - bV[0]),
        base[1] + (1 - f) * (W[1] - bW[1]) + f * (V[1] - bV[1]),
      ];
    }
  }
  return pts;
}

/**
 * Smooth closed curve through the named points (both sides). Returns a function u -> [x, y].
 * A cubic B-spline keeps the curvature continuous (clean reflections); the control points are pre-adjusted so the
 * curve passes very close to the named points.
 */
function sectionCurve(pts) {
  const n = KP.length;
  const loopPts = [], loopU = [];
  for (let i = n - 1; i >= 0; i--) { // B ... E ... T  (u from -0.25 up to 0.25)
    loopPts.push([pts[i][0], pts[i][1]]);
    loopU.push(KP[i].ang / 360);
  }
  for (let i = 1; i < n - 1; i++) { // mirrored C1' ... B1'  (u from 0.25 up to 0.75)
    loopPts.push([-pts[i][0], pts[i][1]]);
    loopU.push(0.5 - KP[i].ang / 360);
  }
  const m = loopPts.length;
  const ctrl = loopPts.map((p, i) => {
    const a = loopPts[(i - 1 + m) % m], b = loopPts[(i + 1) % m];
    return [(8 * p[0] - a[0] - b[0]) / 6, (8 * p[1] - a[1] - b[1]) / 6];
  });
  return (uIn) => {
    let u = uIn - Math.floor(uIn);
    if (u >= 0.75) u -= 1;
    let i = m - 1;
    for (let k = 0; k < m - 1; k++) {
      if (u < loopU[k + 1]) { i = k; break; }
    }
    const u0 = loopU[i], u1 = i === m - 1 ? 0.75 : loopU[i + 1];
    const t = Math.min(1, Math.max(0, (u - u0) / (u1 - u0)));
    const t2 = t * t, t3 = t2 * t;
    const b0 = (1 - 3 * t + 3 * t2 - t3) / 6, b1 = (3 * t3 - 6 * t2 + 4) / 6, b2 = (-3 * t3 + 3 * t2 + 3 * t + 1) / 6, b3 = t3 / 6;
    const p0 = ctrl[(i - 1 + m) % m], p1 = ctrl[i], p2 = ctrl[(i + 1) % m], p3 = ctrl[(i + 2) % m];
    return [b0 * p0[0] + b1 * p1[0] + b2 * p2[0] + b3 * p3[0], b0 * p0[1] + b1 * p1[1] + b2 * p2[1] + b3 * p3[1]];
  };
}

/** How far back a point of the sidepod's front region is sheared, so the pod's leading edge is swept. */
function podSweep(x, z) {
  const g = Math.min(1.15, Math.max(0, (Math.abs(x) - 0.31) / 0.31));
  return POD_SWEEP * g * smoothstep(0.0, POD_START_Z, z);
}

const POD_EASE = 0.10;
/** 0 outside the sidepod's part of the section, rising smoothly to 1 inside it (s = position round the section). */
function podAmount(sIn) {
  let u = sIn - Math.floor(sIn);
  if (u >= 0.75) u -= 1;
  if (u > 0.25) u = 0.5 - u; // right-hand side mirrors the left
  const lo = KP[IDX.V].ang / 360, hi = KP[IDX.W].ang / 360;
  return smoothstep(0, 0.012, Math.min(u - lo, hi - u));
}

/** Texture coordinate round the section for a ring behind the pod's front (s = position round the section). */
function podTexU(sIn) {
  let u = sIn - Math.floor(sIn);
  if (u >= 0.75) u -= 1;
  const right = u > 0.25;
  if (right) u = 0.5 - u;
  let t = KP[KP.length - 1].tex;
  for (let i = KP.length - 1; i > 0; i--) { // from bottom centre up to top centre
    const s0 = KP[i].ang / 360, s1 = KP[i - 1].ang / 360;
    if (u <= s1 || i === 1) { t = KP[i].tex + ((u - s0) / (s1 - s0)) * (KP[i - 1].tex - KP[i].tex); break; }
  }
  return right ? 0.5 - t : t;
}

let _cache = null;

function computeBody() {
  if (_cache) return _cache;
  const C = buildCurves();
  const N = 128; // points round each section (every car on the grid uses this mesh, so it is kept moderate)
  const ring = N + 1;
  // Point j of a ring sits at position s round the section: j = 0 is the bottom centre, then up the left side,
  // over the top (j = N/2) and down the right side back to the bottom centre (j = N).
  // The points are not spread evenly: about half of each side's points go to the sidepod, where the shape is busiest.
  const SHARE = { B: 0, B1: 0.04, F: 0.08, U2: 0.14, V: 0.22, U1: 0.30, R: 0.36, E: 0.42, S: 0.47, P2: 0.55, P1: 0.63, W: 0.70, C2: 0.80, C1: 0.90, T: 1 };
  const sLeft = (f) => { // f = 0 (bottom centre) .. 1 (top centre)
    for (let i = KP.length - 1; i > 0; i--) {
      const f0 = SHARE[KP[i].name], f1 = SHARE[KP[i - 1].name];
      if (f <= f1 || i === 1) return (KP[i].ang + ((f - f0) / (f1 - f0)) * (KP[i - 1].ang - KP[i].ang)) / 360;
    }
    return 0.25;
  };
  const sOf = (j) => (j <= N / 2 ? sLeft(j / (N / 2)) : 0.5 - sLeft((N - j) / (N / 2)));

  // Ring positions along the car. The sidepod front needs two rings at the same z: the tub, then the pod.
  const zs = [];
  const span = (z0, z1, steps) => { for (let k = 0; k < steps; k++) zs.push(z0 + ((z1 - z0) * k) / steps); };
  span(2.905, 2.78, 8);
  span(2.78, 2.15, 10);
  span(2.15, 0.95, 16);
  span(0.95, POD_START_Z, 16);
  const iTub = zs.length; zs.push(POD_START_Z);   // ring A: plain tub at the pod's front
  const iPod = zs.length;                          // ring B: first sidepod ring (same z)
  span(POD_START_Z, 0.0, 30);
  span(0.0, -0.18, 7);
  span(-0.18, -0.40, 18); // the engine cover stands up here, inside the airbox snout
  span(-0.40, -0.75, 12);
  span(-0.75, -1.90, 32);
  span(-1.90, -2.14, 8);
  zs.push(-2.14);
  const nRings = zs.length;

  const pos = new Float32Array(nRings * ring * 3);
  const uvs = new Float32Array(nRings * ring * 2);

  for (let i = 0; i < nRings; i++) {
    const z = zs[i];
    const withPod = i >= iPod;
    const v = (2.905 - z) / (2.905 + 2.14);
    let curve = null, curveTub = null;
    if (z <= 0.95) curve = sectionCurve(namedPoints(C, z, withPod));
    const wNew = z <= 0.95 ? 1 - smoothstep(0.75, 0.95, z) : 0; // hand over from the old nose sections
    // Just behind the pod's front, the parts of the section outside the pod ease from the plain tub into the pod section
    const ease = withPod ? smoothstep(0, POD_EASE, POD_START_Z - z) : 1;
    if (withPod && ease < 1) curveTub = sectionCurve(namedPoints(C, z, false));
    for (let j = 0; j <= N; j++) {
      const sj = sOf(j);
      let px, py;
      if (wNew < 1) {
        const o = nosePoint(z, sj * 360);
        px = o[0]; py = o[1];
        if (wNew > 0) {
          const q = curve(sj);
          px += (q[0] - px) * wNew; py += (q[1] - py) * wNew;
        }
      } else {
        const q = curve(sj);
        px = q[0]; py = q[1];
        if (curveTub) {
          const w = Math.max(podAmount(sj), ease);
          if (w < 1) {
            const o = curveTub(sj);
            px = o[0] + (px - o[0]) * w; py = o[1] + (py - o[1]) * w;
          }
        }
      }
      if (j === 0 || j === N || j === N / 2) px = 0; // exactly on the centreline
      let pz = z;
      if (withPod) pz -= podSweep(px, z);

      // Cockpit opening: sink the deck inside the opening (the rolled lip is a separate part laid on this edge)
      if (py > 0.36 && z > -0.18 && z < 0.82 && Math.abs(px) < 0.31) {
        const zIn = smoothstep(-0.16, 0.04, z) * (1 - smoothstep(0.62, 0.80, z));
        const wellHW = 0.188 + 0.036 * smoothstep(0.76, 0.16, z);
        const mask = zIn * (1 - smoothstep(wellHW - 0.040, wellHW + 0.028, Math.abs(px)));
        if (mask > 0.001) py = py * (1 - mask) + 0.28 * mask;
      }

      const k = (i * ring + j) * 3;
      pos[k] = px; pos[k + 1] = py; pos[k + 2] = pz;
      // Texture coordinate round the section. It runs from -0.25 (bottom centre, left) to 0.75 (bottom centre, right);
      // the body texture repeats, so values below 0 simply wrap round.
      const sFull = sOf(j);
      const t = (i * ring + j) * 2;
      uvs[t] = withPod ? (j === N ? 0.75 : podTexU(sFull)) : sFull;
      uvs[t + 1] = v;
    }
  }

  // The intake opening: the run of first-pod-ring points that stand clear of the tub wall (per side).
  const distToTubRing = (x, y) => {
    let best = Infinity, bestJ = 0;
    for (let jj = 0; jj < N; jj++) {
      const a = (iTub * ring + jj) * 3, b = (iTub * ring + jj + 1) * 3;
      const ax = pos[a], ay = pos[a + 1], dx = pos[b] - ax, dy = pos[b + 1] - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      const d = Math.hypot(x - (ax + dx * t), y - (ay + dy * t));
      if (d < best) { best = d; bestJ = t < 0.5 ? jj : jj + 1; }
    }
    return [best, bestJ];
  };
  const inRun = new Array(ring).fill(false);
  const runs = {};
  for (const left of [true, false]) {
    // this side's points ordered from the underside up to the top
    const js = [];
    if (left) for (let jj = 1; jj < N / 2; jj++) js.push(jj);
    else for (let jj = N - 1; jj > N / 2; jj--) js.push(jj);
    const clear = js.map((jj) => {
      const b = (iPod * ring + jj) * 3;
      return podAmount(sOf(jj)) > 0 && distToTubRing(pos[b], pos[b + 1])[0] > 0.006;
    });
    let best = [0, -1], start = -1;
    for (let k = 0; k <= js.length; k++) {
      if (k < js.length && clear[k]) { if (start < 0) start = k; }
      else if (start >= 0) { if (k - 1 - start > best[1] - best[0]) best = [start, k - 1]; start = -1; }
    }
    if (best[1] >= best[0] && best[0] > 0 && best[1] < js.length - 1) {
      for (let k = best[0]; k <= best[1]; k++) inRun[js[k]] = true;
      runs[left ? 'L' : 'R'] = { js, k0: best[0], k1: best[1] };
    }
  }

  const index = [];
  for (let i = 0; i < nRings - 1; i++) {
    for (let jj = 0; jj < N; jj++) {
      if (i === iTub && (inRun[jj] || inRun[jj + 1])) continue; // the intake opening (built separately)
      const a = i * ring + jj, b = a + 1, c = (i + 1) * ring + jj, d = c + 1;
      index.push(a, c, b, b, c, d);
    }
  }
  // Nose cap and tail cap
  const P = Array.from(pos), U = Array.from(uvs);
  const noseC = P.length / 3;
  P.push(0, 0.5 * (NOSE[0][2] + NOSE[0][3]), NOSE[0][0] + 0.004); U.push(0.25, 0);
  for (let j = 0; j < N; j++) index.push(noseC, j, j + 1);
  const tailC = P.length / 3;
  const last = (nRings - 1) * ring;
  P.push(0, 0.5 * (TAIL[1][2] + TAIL[1][3]), TAIL[1][0]); U.push(0.25, 1);
  for (let j = 0; j < N; j++) index.push(tailC, last + j + 1, last + j);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  // Intake outline for each side: up over the pod from where it leaves the tub wall, then back down the tub wall.
  const outline = (side) => {
    const r = runs[side];
    if (!r) return null;
    const at = (i, jj, podPt) => {
      const k = (i * ring + jj) * 3;
      return { p: [pos[k], pos[k + 1], pos[k + 2]], uv: [uvs[(i * ring + jj) * 2], uvs[(i * ring + jj) * 2 + 1]], podPt };
    };
    const loop = [];
    const jLo = r.js[r.k0 - 1], jHi = r.js[r.k1 + 1];
    loop.push(at(iPod, jLo, false));
    for (let k = r.k0; k <= r.k1; k++) loop.push(at(iPod, r.js[k], true));
    loop.push(at(iPod, jHi, false));
    // back along the tub wall between the two contact points
    const bLo = (iPod * ring + jLo) * 3, bHi = (iPod * ring + jHi) * 3;
    const tLo = r.js.indexOf(distToTubRing(pos[bLo], pos[bLo + 1])[1]);
    const tHi = r.js.indexOf(distToTubRing(pos[bHi], pos[bHi + 1])[1]);
    for (let k = tHi - 1; k > tLo; k--) loop.push(at(iTub, r.js[k], false));
    return loop;
  };

  _cache = { geo, outlineL: outline('L'), outlineR: outline('R'), zs, N };
  return _cache;
}

/** The whole painted body shell (nose, tub, sidepods, engine cover, tail). */
export function buildFia2026BodyV2() {
  return computeBody().geo;
}

/**
 * Sidepod air intake for one side (s = +1 left, -1 right): a rolled lip round the opening, a dark throat going back
 * into the pod and a dark end face. Built from the body's own outline, so it always fits the body exactly.
 */
export function buildFia2026SidepodIntakeV2(s) {
  const body = computeBody();
  const loop = s > 0 ? body.outlineL : body.outlineR;
  const empty = () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([], 2));
    return g;
  };
  if (!loop) return { lip: empty(), throat: empty(), mouthFace: empty() };

  const n = loop.length;
  let cx = 0, cy = 0, cz = 0, area = 0;
  for (let i = 0; i < n; i++) {
    const a = loop[i].p, b = loop[(i + 1) % n].p;
    cx += a[0]; cy += a[1]; cz += a[2];
    area += a[0] * b[1] - b[0] * a[1];
  }
  cx /= n; cy /= n; cz /= n;
  const ccw = area > 0;

  // Inward direction (within the cross-section) and lip weight for each outline point
  const inward = [], weight = [];
  for (let i = 0; i < n; i++) {
    const a = loop[(i - 1 + n) % n].p, b = loop[(i + 1) % n].p;
    let nx = -(b[1] - a[1]), ny = b[0] - a[0];
    const len = Math.hypot(nx, ny) || 1;
    nx /= len; ny /= len;
    if (nx * (cx - loop[i].p[0]) + ny * (cy - loop[i].p[1]) < 0) { nx = -nx; ny = -ny; }
    inward.push([nx, ny]);
    weight.push(loop[i].podPt ? 1 : 0);
  }
  // Fade the lip in over a few points next to the tub so it grows out of the tub wall instead of starting abruptly
  const wSm = weight.map((w, i) => {
    let sum = 0, cnt = 0;
    for (let k = -3; k <= 3; k++) { sum += weight[(i + k + n * 2) % n]; cnt++; }
    return Math.min(w, sum / cnt * 1.6);
  });

  // Lip profile: [distance inwards, distance forwards] going from the body surface round the leading edge and inside
  const PROFILE = [[0, 0], [0.003, 0.010], [0.009, 0.016], [0.017, 0.012], [0.022, 0.000], [0.025, -0.060]];
  const THROAT = [[0.025, -0.060], [0.045, -0.300]];

  const strip = (profile, useWeight) => {
    const pos = [], uvs = [], idx = [];
    for (let k = 0; k < profile.length; k++) {
      for (let i = 0; i < n; i++) {
        const w = useWeight ? wSm[i] : 1;
        const d = profile[k][0] * (useWeight ? w : Math.max(w, 0.5));
        const f = profile[k][1] > 0 ? profile[k][1] * w : profile[k][1];
        pos.push(loop[i].p[0] + inward[i][0] * d, loop[i].p[1] + inward[i][1] * d, loop[i].p[2] + f);
        uvs.push(loop[i].uv[0], loop[i].uv[1]);
      }
    }
    for (let k = 0; k < profile.length - 1; k++) {
      for (let i = 0; i < n; i++) {
        const a = k * n + i, b = k * n + ((i + 1) % n), c = (k + 1) * n + i, d = (k + 1) * n + ((i + 1) % n);
        if (ccw) idx.push(a, b, c, b, d, c);
        else idx.push(a, c, b, b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };

  const lip = strip(PROFILE, true);
  const throat = strip(THROAT, false);

  // Dark end face closing the back of the throat
  const fPos = [], fIdx = [];
  const back = THROAT[THROAT.length - 1];
  for (let i = 0; i < n; i++) {
    const d = back[0] * Math.max(wSm[i], 0.35);
    fPos.push(loop[i].p[0] + inward[i][0] * d, loop[i].p[1] + inward[i][1] * d, loop[i].p[2] + back[1]);
  }
  fPos.push(cx, cy, cz + back[1]);
  for (let i = 0; i < n; i++) fIdx.push(n, i, (i + 1) % n);
  const mouthFace = new THREE.BufferGeometry();
  mouthFace.setAttribute('position', new THREE.Float32BufferAttribute(fPos, 3));
  mouthFace.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((n + 1) * 2).fill(0), 2));
  mouthFace.setIndex(fIdx);
  mouthFace.computeVertexNormals();

  return { lip, throat, mouthFace };
}

/**
 * Roll-hoop air intake above and behind the driver's head, rebuilt for the new engine cover.
 * The mouth reaches forward over the back of the helmet (z = -0.09), as in the reference side view; the trunk grows
 * out of the deck behind the head and runs into the front face of the engine cover.
 * Returns the painted outer shell, the painted front lip and the dark duct inside.
 */
export function buildFia2026AirboxIntakeV2() {
  const SEG = 48;
  // One rounded section: half-width rx, from yBot to yTop; raked so the top sits at zTop and the bottom at zBot
  const section = ({ rx, yBot, yTop, zTop, zBot }) => {
    const pts = [];
    const cy = 0.5 * (yBot + yTop), ry = 0.5 * (yTop - yBot);
    for (let j = 0; j < SEG; j++) {
      const a = (j / SEG) * Math.PI * 2;
      const c = Math.cos(a), sn = Math.sin(a);
      const p = sn >= 0 ? 2.15 : 3.0; // round arch on top, flatter underneath
      const x = Math.sign(c) * Math.pow(Math.abs(c), 2 / p) * rx * (sn >= 0 ? 1 - 0.30 * sn : 1); // rounded-triangle: narrower at the top
      const sy = Math.sign(sn) * Math.pow(Math.abs(sn), 2 / p);
      const tY = 0.5 * (sy + 1);
      pts.push([x, cy + sy * ry, zBot + (zTop - zBot) * tY]);
    }
    return pts;
  };
  const loft = (rings, { outward = true, capBack = false } = {}) => {
    const pos = [], uvs = [], idx = [];
    const st = SEG + 1;
    rings.forEach((ringPts, i) => {
      for (let j = 0; j <= SEG; j++) {
        const pt = ringPts[j % SEG];
        pos.push(pt[0], pt[1], pt[2]);
        uvs.push(j / SEG, rings.length > 1 ? i / (rings.length - 1) : 0);
      }
    });
    for (let i = 0; i < rings.length - 1; i++) {
      for (let j = 0; j < SEG; j++) {
        const a = i * st + j, b = a + 1, c = (i + 1) * st + j, d = c + 1;
        if (outward) idx.push(a, c, b, b, c, d);
        else idx.push(a, b, c, b, d, c);
      }
    }
    if (capBack) {
      const lastRing = rings[rings.length - 1];
      let cx = 0, cy = 0, cz = 0;
      for (const pt of lastRing) { cx += pt[0]; cy += pt[1]; cz += pt[2]; }
      const ci = pos.length / 3;
      pos.push(cx / SEG, cy / SEG, cz / SEG);
      uvs.push(0.5, 1);
      const base = (rings.length - 1) * st;
      for (let j = 0; j < SEG; j++) idx.push(ci, base + j + 1, base + j);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  };

  // Only the snout is a separate part: from z = -0.36 back, the engine cover itself carries the shape on.
  // The snout is a straight trunk that runs into the steep front face of the engine cover. The cover is a little
  // larger than the trunk all round (2.5 cm taller, wider at every height), so the two meet in one crisp ring,
  // like a pipe entering a wall, with no sliver where two nearly-parallel surfaces cross.
  const outer = [
    section({ rx: 0.106, yBot: 0.795, yTop: 0.972, zTop: -0.090, zBot: -0.130 }), // mouth
    section({ rx: 0.111, yBot: 0.775, yTop: 0.976, zTop: -0.190, zBot: -0.230 }),
    section({ rx: 0.114, yBot: 0.715, yTop: 0.977, zTop: -0.300, zBot: -0.330 }), // base sunk into the deck
    section({ rx: 0.114, yBot: 0.715, yTop: 0.977, zTop: -0.450, zBot: -0.450 }), // ends inside the engine cover
  ];
  const inner = [
    section({ rx: 0.095, yBot: 0.806, yTop: 0.961, zTop: -0.091, zBot: -0.131 }),
    section({ rx: 0.091, yBot: 0.806, yTop: 0.957, zTop: -0.160, zBot: -0.200 }),
    section({ rx: 0.078, yBot: 0.810, yTop: 0.935, zTop: -0.250, zBot: -0.250 }),
  ];
  const airboxOuter = loft(outer, { outward: true, capBack: true });
  const airboxLip = loft([outer[0], inner[0]], { outward: false });
  const airboxDuct = loft(inner, { outward: false, capBack: true });
  return { airboxOuter, airboxLip, airboxDuct };
}

/** For checks and tools: the left half-section's named points at z (with the sidepod where it exists). */
export function debugNamedPoints(z) {
  const C = buildCurves();
  const pts = namedPoints(C, z, z <= POD_START_Z);
  return Object.fromEntries(KP.map((k, i) => [k.name, pts[i].map((v) => +v.toFixed(3))]));
}
