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
// 1. Nose and front of the tub: simple rounded-box sections.
//    [z, half-width, bottom height, deck height]
//    A slim, flat "bill" over the front wing that deepens into the tub behind the front axle (z = 1.68).
// ---------------------------------------------------------------------------------------------------------------
const NOSE_Z = 3.056;  // nose tip
const TAIL_Z = -2.14;  // end of the body
const NOSE = [
  [NOSE_Z, 0.020, 0.268, 0.300],
  [3.030, 0.060, 0.250, 0.314],
  [2.950, 0.108, 0.222, 0.343],
  [2.800, 0.130, 0.245, 0.394],
  [2.600, 0.138, 0.288, 0.458],
  [2.400, 0.143, 0.312, 0.517],
  [2.150, 0.149, 0.322, 0.581],
  [1.900, 0.156, 0.308, 0.633],
  [1.680, 0.166, 0.300, 0.668],
  [1.450, 0.192, 0.292, 0.695],
  [1.200, 0.229, 0.270, 0.706],
  [0.950, 0.264, 0.165, 0.715],
  [0.780, 0.291, 0.105, 0.710],
  [0.640, 0.314, 0.082, 0.690],
  [0.500, 0.338, 0.072, 0.666],
];
// The tail keeps narrowing and falling to the end, where the exhaust exits.
const TAIL = [
  [-1.96, 0.120, 0.300, 0.625],
  [TAIL_Z, 0.075, 0.360, 0.600],
];
const noseZ = NOSE.map((r) => r[0]).reverse();
const fNoseW = pchip(noseZ, NOSE.map((r) => r[1]).reverse());
const fNoseB = pchip(noseZ, NOSE.map((r) => r[2]).reverse());
const fNoseD = pchip(noseZ, NOSE.map((r) => r[3]).reverse());

/** Point on a rounded-box section at a given angle (degrees; 0 = left edge, 90 = top centre, -90 = bottom centre). */
function boxPoint(w, yBot, yDeck, angDeg) {
  const a = (angDeg * Math.PI) / 180;
  const c = Math.cos(a), s = Math.sin(a);
  const p = s >= 0 ? 4.2 : 3.4; // flat deck and upright sides with tight corners; a little rounder underneath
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
  { name: 'T',  ang: 90,  tex: 0.2500 },             // top centre (deck in the cockpit zone, top of the fin behind it)
  { name: 'C1', ang: 80,  tex: 0.2222 },             // deck / shoulder of the fin
  { name: 'C2', ang: 72,  tex: 0.2000 },             // foot of the fin (the lower corners of the roll-hoop intake)
  { name: 'D1', ang: 65,  tex: 0.1806 },             // rear deck, middle
  { name: 'D2', ang: 59,  tex: 0.1639 },             // rear deck, outer corner
  { name: 'D3', ang: 53,  tex: 0.1472 },             // top of the upright body side, just under that corner
  { name: 'W',  ang: 47,  tex: 0.1306 },             // foot of the body side: where the sidepod's top (or its ramp) leaves it
  { name: 'P1', ang: 43,  tex: 0.1120, pod: true },  // sidepod top, inner
  { name: 'P2', ang: 39,  tex: 0.0920, pod: true },  // sidepod top, outer
  { name: 'S',  ang: 35,  tex: 0.0720, pod: true },  // sidepod shoulder
  { name: 'E',  ang: 31,  tex: 0.0520, pod: true },  // sidepod edge: the widest point
  { name: 'R',  ang: 27,  tex: 0.0340, pod: true },  // flank just under the edge
  { name: 'U1', ang: 22,  tex: 0.0120, pod: true },  // underside of the pod, outer
  { name: 'U0', ang: 17,  tex: -0.0120, pod: true }, // underside of the pod, inner
  { name: 'V',  ang: 12,  tex: -0.0360 },            // deepest point of the undercut (on the tub wall at the pod's front)
  { name: 'U2', ang: -30, tex: -0.0833 },            // lower tub side / start of the sweep out onto the floor
  { name: 'F',  ang: -58, tex: -0.1611 },            // where the body meets the floor
  { name: 'B1', ang: -76, tex: -0.2111 },            // underside
  { name: 'B',  ang: -90, tex: -0.2500 },            // bottom centre
];
// "ang" also fixes where each point's control sits round the section (s = ang / 360).
// "tex" is the texture coordinate used behind the pod's front, where the pod points spread out over the pod surface.
const IDX = Object.fromEntries(KP.map((k, i) => [k.name, i]));

/** Where the sidepods begin: the leading edge of the pod's upper lip. */
export const POD_START_Z = 0.56;
const POD_SWEEP = 0.075; // how much further back the rounded outer front corner sits (m)
const POD_RAKE = 0.055;  // how far the intake's lower lip reaches ahead of its upper lip (m)

/**
 * Where the fin begins: its front face is the roll-hoop air intake, above and just behind the driver's head.
 * The fin and the intake are one shape - the fin simply starts here at full height, and the opening in its front is
 * the mouth (the same way the sidepod's front is its intake). Ahead of this the deck behind the driver's head rises
 * to the mouth's lower edge.
 */
export const COVER_START_Z = -0.235;
const COVER_RAKE = 0.06;  // the top of the mouth sits this far ahead of its lower edge
const COVER_EASE = 0.06;

/**
 * The shape, station by station (front to back). Each row gives [x, y] of every named point of the left half-section.
 * The shape has four parts:
 *   - cockpit sides that rise into a raised head surround (deck at 0.775 m from the driver's shoulders back);
 *   - a sidepod that starts as a wide, thin shelf high on the tub with a deep undercut beneath it, keeps its width past
 *     the cockpit and then falls away in one ramp to the floor, ending well ahead of the rear wheels;
 *   - behind the cockpit, a flat rear deck with upright sides that narrows steadily to the tail;
 *   - a narrow fin on that deck, from the roll-hoop intake down to the deck just ahead of the rear axle.
 * At COVER_START_Z the top steps: "Tf" and "C1f" are the deck just ahead of the fin (the mouth's lower edge).
 */
const SECTIONS = [
  { z: POD_START_Z, By: 0.075,
    T: [0, 0.668], C1: [0.100, 0.668], C2: [0.180, 0.668], D1: [0.220, 0.668], D2: [0.260, 0.667], D3: [0.300, 0.665], W: [0.330, 0.660],
    P1: [0.430, 0.660], P2: [0.530, 0.660], S: [0.615, 0.652], E: [0.640, 0.615], R: [0.628, 0.578], U1: [0.520, 0.555], U0: [0.410, 0.525],
    V: [0.335, 0.490], U2: [0.335, 0.320], F: [0.310, 0.130] },
  { z: 0.50, By: 0.072,
    T: [0, 0.664], C1: [0.100, 0.664], C2: [0.180, 0.664], D1: [0.220, 0.664], D2: [0.260, 0.664], D3: [0.300, 0.664], W: [0.335, 0.662],
    P1: [0.440, 0.662], P2: [0.550, 0.662], S: [0.635, 0.655], E: [0.658, 0.610], R: [0.645, 0.565], U1: [0.520, 0.538], U0: [0.400, 0.505],
    V: [0.339, 0.460], U2: [0.345, 0.300], F: [0.380, 0.140] },
  { z: 0.42, By: 0.068,
    T: [0, 0.664], C1: [0.100, 0.664], C2: [0.180, 0.664], D1: [0.230, 0.664], D2: [0.270, 0.664], D3: [0.310, 0.664], W: [0.350, 0.664],
    P1: [0.460, 0.664], P2: [0.570, 0.664], S: [0.665, 0.652], E: [0.693, 0.600], R: [0.675, 0.535], U1: [0.520, 0.502], U0: [0.415, 0.455],
    V: [0.360, 0.360], U2: [0.400, 0.220], F: [0.520, 0.135] },
  { z: 0.30, By: 0.062,
    T: [0, 0.664], C1: [0.100, 0.664], C2: [0.180, 0.664], D1: [0.230, 0.664], D2: [0.280, 0.664], D3: [0.320, 0.664], W: [0.360, 0.664],
    P1: [0.470, 0.664], P2: [0.580, 0.664], S: [0.685, 0.652], E: [0.708, 0.590], R: [0.690, 0.505], U1: [0.570, 0.455], U0: [0.480, 0.390],
    V: [0.442, 0.270], U2: [0.500, 0.185], F: [0.660, 0.130] },
  { z: 0.20, By: 0.058,
    T: [0, 0.692], C1: [0.100, 0.692], C2: [0.180, 0.692], D1: [0.250, 0.692], D2: [0.320, 0.691], D3: [0.370, 0.683], W: [0.420, 0.670],
    P1: [0.500, 0.664], P2: [0.600, 0.664], S: [0.688, 0.650], E: [0.711, 0.560], R: [0.700, 0.475], U1: [0.610, 0.415], U0: [0.535, 0.345],
    V: [0.506, 0.240], U2: [0.540, 0.165], F: [0.690, 0.130] },
  { z: 0.10, By: 0.055,
    T: [0, 0.775], C1: [0.100, 0.775], C2: [0.170, 0.775], D1: [0.250, 0.777], D2: [0.325, 0.782], D3: [0.365, 0.745], W: [0.435, 0.662],
    P1: [0.510, 0.656], P2: [0.610, 0.654], S: [0.685, 0.630], E: [0.711, 0.520], R: [0.704, 0.440], U1: [0.650, 0.378], U0: [0.585, 0.310],
    V: [0.556, 0.215], U2: [0.585, 0.155], F: [0.700, 0.125] },
  { z: 0.00, By: 0.055,
    T: [0, 0.775], C1: [0.100, 0.775], C2: [0.160, 0.775], D1: [0.250, 0.777], D2: [0.330, 0.780], D3: [0.375, 0.730], W: [0.450, 0.645],
    P1: [0.520, 0.632], P2: [0.610, 0.628], S: [0.682, 0.605], E: [0.707, 0.490], R: [0.700, 0.395], U1: [0.665, 0.330], U0: [0.620, 0.265],
    V: [0.594, 0.185], U2: [0.610, 0.145], F: [0.710, 0.120] },
  { z: -0.10, By: 0.055,
    T: [0, 0.775], C1: [0.090, 0.775], C2: [0.140, 0.776], D1: [0.260, 0.777], D2: [0.340, 0.778], D3: [0.382, 0.725], W: [0.430, 0.630],
    P1: [0.500, 0.597], P2: [0.590, 0.585], S: [0.665, 0.555], E: [0.699, 0.455], R: [0.697, 0.370], U1: [0.680, 0.300], U0: [0.650, 0.235],
    V: [0.625, 0.175], U2: [0.630, 0.140], F: [0.710, 0.115] },
  { z: COVER_START_Z, By: 0.055,
    Tf: [0, 0.860], C1f: [0.075, 0.852],
    T: [0, 1.060], C1: [0.098, 1.012], C2: [0.120, 0.795], D1: [0.250, 0.776], D2: [0.345, 0.776], D3: [0.384, 0.718], W: [0.405, 0.600],
    P1: [0.462, 0.540], P2: [0.565, 0.512], S: [0.640, 0.480], E: [0.682, 0.365], R: [0.681, 0.285], U1: [0.672, 0.230], U0: [0.660, 0.182],
    V: [0.653, 0.145], U2: [0.660, 0.122], F: [0.690, 0.109] },
  { z: -0.36, By: 0.055,
    T: [0, 1.070], C1: [0.100, 1.020], C2: [0.120, 0.800], D1: [0.250, 0.776], D2: [0.343, 0.775], D3: [0.380, 0.715], W: [0.385, 0.565],
    P1: [0.435, 0.480], P2: [0.535, 0.436], S: [0.615, 0.390], E: [0.658, 0.280], R: [0.660, 0.220], U1: [0.660, 0.180], U0: [0.660, 0.150],
    V: [0.662, 0.130], U2: [0.672, 0.115], F: [0.690, 0.105] },
  { z: -0.50, By: 0.055,
    T: [0, 1.066], C1: [0.100, 1.020], C2: [0.125, 0.800], D1: [0.240, 0.776], D2: [0.335, 0.772], D3: [0.368, 0.710], W: [0.372, 0.470],
    P1: [0.400, 0.410], P2: [0.470, 0.357], S: [0.545, 0.318], E: [0.595, 0.255], R: [0.615, 0.200], U1: [0.628, 0.160], U0: [0.645, 0.135],
    V: [0.660, 0.120], U2: [0.675, 0.110], F: [0.690, 0.103] },
  { z: -0.68, By: 0.056,
    T: [0, 1.043], C1: [0.100, 0.995], C2: [0.128, 0.800], D1: [0.230, 0.775], D2: [0.315, 0.768], D3: [0.348, 0.705], W: [0.352, 0.360],
    P1: [0.375, 0.295], P2: [0.420, 0.245], S: [0.470, 0.205], E: [0.520, 0.165], R: [0.560, 0.138], U1: [0.590, 0.123], U0: [0.615, 0.113],
    V: [0.635, 0.108], U2: [0.655, 0.104], F: [0.680, 0.100] },
  { z: -0.90, By: 0.058,
    T: [0, 0.964], C1: [0.095, 0.915], C2: [0.135, 0.800], D1: [0.210, 0.769], D2: [0.290, 0.762], D3: [0.322, 0.700], W: [0.326, 0.500],
    P1: [0.325, 0.420], P2: [0.324, 0.340], S: [0.323, 0.270], E: [0.325, 0.210], R: [0.332, 0.170], U1: [0.350, 0.143], U0: [0.390, 0.125],
    V: [0.440, 0.113], U2: [0.500, 0.105], F: [0.560, 0.100] },
  { z: -1.10, By: 0.061,
    T: [0, 0.872], C1: [0.075, 0.845], C2: [0.125, 0.790], D1: [0.200, 0.757], D2: [0.270, 0.748], D3: [0.303, 0.690], W: [0.307, 0.520],
    P1: [0.305, 0.450], P2: [0.297, 0.390], S: [0.291, 0.320], E: [0.290, 0.250], R: [0.290, 0.190], U1: [0.292, 0.150], U0: [0.300, 0.125],
    V: [0.330, 0.112], U2: [0.380, 0.105], F: [0.440, 0.100] },
  { z: -1.30, By: 0.066,
    T: [0, 0.788], C1: [0.070, 0.775], C2: [0.125, 0.748], D1: [0.190, 0.737], D2: [0.250, 0.727], D3: [0.283, 0.675], W: [0.288, 0.560],
    P1: [0.283, 0.500], P2: [0.264, 0.450], S: [0.250, 0.390], E: [0.246, 0.300], R: [0.246, 0.220], U1: [0.248, 0.170], U0: [0.256, 0.140],
    V: [0.280, 0.120], U2: [0.320, 0.108], F: [0.370, 0.100] },
  { z: -1.55, By: 0.100,
    T: [0, 0.706], C1: [0.070, 0.706], C2: [0.125, 0.705], D1: [0.180, 0.703], D2: [0.235, 0.693], D3: [0.260, 0.650], W: [0.265, 0.570],
    P1: [0.262, 0.520], P2: [0.250, 0.470], S: [0.235, 0.410], E: [0.225, 0.350], R: [0.220, 0.290], U1: [0.220, 0.240], U0: [0.225, 0.200],
    V: [0.235, 0.170], U2: [0.245, 0.140], F: [0.250, 0.115] },
  { z: -1.80, By: 0.180,
    T: [0, 0.674], C1: [0.070, 0.674], C2: [0.120, 0.674], D1: [0.170, 0.672], D2: [0.215, 0.662], D3: [0.240, 0.635], W: [0.243, 0.600],
    P1: [0.236, 0.560], P2: [0.228, 0.520], S: [0.220, 0.480], E: [0.216, 0.440], R: [0.214, 0.400], U1: [0.213, 0.360], U0: [0.212, 0.320],
    V: [0.210, 0.280], U2: [0.200, 0.240], F: [0.170, 0.200] },
];
const SEC_Z = SECTIONS.map((s) => s.z);
const I_COVER = SEC_Z.indexOf(COVER_START_Z);

// Fore stations (plain tub, taken from the nose sections) so each curve arrives at the pod zone without a kink.
const FORE = [0.95, 0.78];

function buildCurves() {
  const tailPt = (row, ang) => boxPoint(row[1], row[2], row[3], ang);
  const make = (zs, vals) => {
    const pairs = zs.map((z, i) => [z, vals[i]]).sort((a, b) => a[0] - b[0]);
    return pchip(pairs.map((p) => p[0]), pairs.map((p) => p[1]));
  };
  const tailZ = [TAIL[0][0], TAIL[1][0]];
  const tailOf = (ang, comp) => [tailPt(TAIL[0], ang)[comp], tailPt(TAIL[1], ang)[comp]];
  const C = {};
  for (const k of KP) {
    if (k.name === 'B1') continue; // follows F and B
    for (const comp of [0, 1]) {
      const key = k.name + (comp ? 'y' : 'x');
      if (k.name === 'B') {
        if (comp) C.By = make([...FORE, ...SEC_Z, ...tailZ], [...FORE.map((z) => nosePoint(z, -90)[1]), ...SECTIONS.map((s) => s.By), ...tailOf(-90, 1)]);
        continue;
      }
      const col = SECTIONS.map((s) => s[k.name][comp]);
      if (k.name === 'T' || k.name === 'C1') {
        // the top steps at the fin's front face: one curve ahead of it, one from it back
        const foreCol = SECTIONS.slice(0, I_COVER + 1).map((s, i) => (i === I_COVER ? s[k.name + 'f'][comp] : s[k.name][comp]));
        C[key + 'F'] = make([...FORE, ...SEC_Z.slice(0, I_COVER + 1)], [...FORE.map((z) => nosePoint(z, k.ang)[comp]), ...foreCol]);
        C[key + 'A'] = make([...SEC_Z.slice(I_COVER), ...tailZ], [...col.slice(I_COVER), ...tailOf(k.ang, comp)]);
      } else if (k.pod) {
        C[key] = make([...SEC_Z, ...tailZ], [...col, ...tailOf(k.ang, comp)]); // exists from the pod's front back
      } else {
        C[key] = make([...FORE, ...SEC_Z, ...tailZ], [...FORE.map((z) => nosePoint(z, k.ang)[comp]), ...col, ...tailOf(k.ang, comp)]);
      }
    }
  }
  return C;
}

/**
 * The named points of the left half-section at z.
 * withPod = false gives the plain tub (ahead of the sidepod); withCover = false gives the low deck (ahead of the
 * fin's front face).
 */
function namedPoints(C, z, withPod, withCover) {
  const pts = new Array(KP.length);
  const sfx = withCover ? 'A' : 'F';
  for (const k of KP) {
    const i = IDX[k.name];
    if (k.name === 'T') pts[i] = [0, C['Ty' + sfx](z)];
    else if (k.name === 'C1') pts[i] = [C['C1x' + sfx](z), C['C1y' + sfx](z)];
    else if (k.name === 'B') pts[i] = [0, C.By(z)];
    else if (k.name === 'B1') pts[i] = null;
    else if (!k.pod || withPod) pts[i] = [C[k.name + 'x'](z), C[k.name + 'y'](z)];
  }
  pts[IDX.B1] = [pts[IDX.F][0] * 0.58, pts[IDX.B][1] + 0.004];
  if (!withPod) {
    // No sidepod here: these points simply lie on the tub side, between the foot of the body side and the undercut
    // (behind the pod's front this "tub only" outline is still needed for a short blend: carry the tub-side arc along,
    // shifted so that it still ends exactly on those two points)
    const W = pts[IDX.W], V = pts[IDX.V];
    const zb = Math.max(z, POD_START_Z);
    const aW = KP[IDX.W].ang, aV = KP[IDX.V].ang;
    const bW = nosePoint(zb, aW), bV = nosePoint(zb, aV);
    for (const k of KP) {
      if (!k.pod) continue;
      const f = (aW - k.ang) / (aW - aV);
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
  // The pod's leading edge runs straight across and only its outer corner is rounded back.
  const u = Math.min(1, Math.max(0, (Math.abs(x) - 0.50) / 0.16));
  return POD_SWEEP * u * u * smoothstep(0.15, POD_START_Z, z);
}

/** How far forward a point of the pod's front is pushed, so the intake's lower lip leads its upper lip. */
function podRake(y, z) {
  const lower = smoothstep(0.645, 0.590, y) * smoothstep(0.455, 0.515, y); // the underside of the shelf, not the tub wall below it
  return POD_RAKE * lower * (1 - smoothstep(0.0, 0.20, POD_START_Z - z));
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

/** 0 outside the stepped part of the engine cover's front (the top, between the two flank-middle points), 1 inside it. */
function coverAmount(sIn) {
  let u = sIn - Math.floor(sIn);
  if (u >= 0.75) u -= 1;
  const lo = KP[IDX.C2].ang / 360;
  return smoothstep(0, 0.012, Math.min(u - lo, 0.5 - lo - u));
}

function computeBody() {
  if (_cache) return _cache;
  const C = buildCurves();
  const N = 128; // points round each section (every car on the grid uses this mesh, so it is kept moderate)
  const ring = N + 1;
  // Point j of a ring sits at position s round the section: j = 0 is the bottom centre, then up the left side,
  // over the top (j = N/2) and down the right side back to the bottom centre (j = N).
  // The points are not spread evenly: about half of each side's points go to the sidepod, where the shape is busiest.
  const SHARE = { B: 0, B1: 0.03, F: 0.07, U2: 0.12, V: 0.20, U0: 0.26, U1: 0.32, R: 0.38, E: 0.44, S: 0.50, P2: 0.555, P1: 0.61, W: 0.67, D3: 0.725, D2: 0.78, D1: 0.83, C2: 0.89, C1: 0.95, T: 1 };
  const sLeft = (f) => { // f = 0 (bottom centre) .. 1 (top centre)
    for (let i = KP.length - 1; i > 0; i--) {
      const f0 = SHARE[KP[i].name], f1 = SHARE[KP[i - 1].name];
      if (f <= f1 || i === 1) return (KP[i].ang + ((f - f0) / (f1 - f0)) * (KP[i - 1].ang - KP[i].ang)) / 360;
    }
    return 0.25;
  };
  const sOf = (j) => (j <= N / 2 ? sLeft(j / (N / 2)) : 0.5 - sLeft((N - j) / (N / 2)));

  // Ring positions along the car. Two places need a pair of rings at the same z, because the shape steps there and
  // the step is an air intake: the sidepod front (tub ring, then pod ring) and the engine cover's front face
  // (deck ring, then cover ring).
  const zs = [];
  const span = (z0, z1, steps) => { for (let k = 0; k < steps; k++) zs.push(z0 + ((z1 - z0) * k) / steps); };
  span(NOSE_Z, 2.93, 8);
  span(2.93, 2.30, 10);
  span(2.30, 0.95, 18);
  span(0.95, POD_START_Z, 14);
  const iTub = zs.length; zs.push(POD_START_Z);
  const iPod = zs.length;
  span(POD_START_Z, 0.30, 14);
  span(0.30, 0.0, 14);
  span(0.0, -0.16, 7);
  span(-0.16, COVER_START_Z, 5);
  const iChin = zs.length; zs.push(COVER_START_Z);
  const iTop = zs.length;
  span(COVER_START_Z, -0.40, 9);
  span(-0.40, -0.75, 14);
  span(-0.75, -1.90, 30);
  span(-1.90, TAIL_Z, 8);
  zs.push(TAIL_Z);
  const nRings = zs.length;

  const pos = new Float32Array(nRings * ring * 3);
  const uvs = new Float32Array(nRings * ring * 2);
  const sec = (z, pod, cover) => sectionCurve(namedPoints(C, z, pod, cover));

  for (let i = 0; i < nRings; i++) {
    const z = zs[i];
    const withPod = i >= iPod;
    const withCover = i >= iTop;
    const v = (NOSE_Z - z) / (NOSE_Z - TAIL_Z);
    const curve = z <= 0.95 ? sec(z, withPod, withCover) : null;
    const wNew = z <= 0.95 ? 1 - smoothstep(0.75, 0.95, z) : 0; // hand over from the old nose sections
    // Just behind each step, the parts of the section outside the stepped region ease from the old outline to the new
    const easeP = withPod ? smoothstep(0, POD_EASE, POD_START_Z - z) : 1;
    const curveTub = withPod && easeP < 1 ? sec(z, false, withCover) : null;
    const easeC = withCover ? smoothstep(0, COVER_EASE, COVER_START_Z - z) : 1;
    const curveDeck = withCover && easeC < 1 ? sec(z, withPod, false) : null;
    const rakeFade = withCover ? 1 - smoothstep(0, 0.22, COVER_START_Z - z) : 0;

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
          const w = Math.max(podAmount(sj), easeP);
          if (w < 1) {
            const o = curveTub(sj);
            px = o[0] + (px - o[0]) * w; py = o[1] + (py - o[1]) * w;
          }
        }
        if (curveDeck) {
          const w = Math.max(coverAmount(sj), easeC);
          if (w < 1) {
            const o = curveDeck(sj);
            px = o[0] + (px - o[0]) * w; py = o[1] + (py - o[1]) * w;
          }
        }
      }
      if (j === 0 || j === N || j === N / 2) px = 0; // exactly on the centreline
      let pz = z;
      if (withPod) {
        pz -= podSweep(px, z);
        const pa = podAmount(sj);
        if (pa > 0) pz += pa * podRake(py, z);
      }
      // The fin's front face leans forward towards the top (the mouth's upper edge leads its lower edge)
      if (rakeFade > 0) {
        pz += COVER_RAKE * rakeFade * Math.min(1, Math.max(0, (py - 0.84) / 0.20)) * (1 - smoothstep(0.16, 0.26, Math.abs(px)));
      }

      // Cockpit surround, shaped as part of the body: the deck swells up towards the edge of the opening - a little
      // at the front, clearly more beside the driver's shoulders and behind the head - and falls away smoothly
      // over ~13 cm, so the opening has a raised collar that belongs to the body instead of a ring laid on it.
      if (py > 0.40 && py < 0.80 && z > -0.20 && z < 1.00 && Math.abs(px) < 0.36) {
        const eW = 0.205 + 0.030 * smoothstep(0.76, 0.16, z);
        const ax = Math.abs(px) / eW, az = Math.abs(z - 0.27) / 0.52;
        const a3 = ax * ax * ax, z3 = az * az * az;
        const rr = Math.cbrt(a3 + z3);
        if (rr > 0.6) {
          const dOut = Math.max(0, (rr - 1) * (eW * a3 + 0.52 * z3) / (a3 + z3)); // metres outside the edge
          const collar = 0.008; // (the raised head surround itself is part of the section tables)
          py += collar * (1 - smoothstep(0.0, 0.08, dOut)) * (1 - smoothstep(-0.10, -0.19, z));
        }
      }

      // Cockpit opening: sink the deck inside the opening (the rolled lip is a separate part laid on this edge)
      if (py > 0.36 && z > -0.18 && z < 0.82 && Math.abs(px) < 0.31) {
        // The opening's rear wall stands right at the rolled edge (z about -0.21). It used to be a 20 cm ramp starting 6 cm
        // further forward, which left the rear of the rolled edge lying on flat deck as two creases in front of the air intake.
        const zIn = smoothstep(-0.215, -0.125, z) * (1 - smoothstep(0.62, 0.80, z));
        const wellHW = 0.188 + 0.036 * smoothstep(0.76, 0.16, z);
        const mask = zIn * (1 - smoothstep(wellHW - 0.040, wellHW + 0.028, Math.abs(px)));
        if (mask > 0.001) py = py * (1 - mask) + 0.28 * mask;
      }

      const k = (i * ring + j) * 3;
      pos[k] = px; pos[k + 1] = py; pos[k + 2] = pz;
      // Texture coordinate round the section. It runs from -0.25 (bottom centre, left) to 0.75 (bottom centre, right);
      // the body texture repeats, so values below 0 simply wrap round.
      const t = (i * ring + j) * 2;
      uvs[t] = withPod ? (j === N ? 0.75 : podTexU(sj)) : sj;
      uvs[t + 1] = v;
    }
  }

  // Distance from (x, y) to a ring's outline, and the nearest point index on that ring
  const distToRing = (iRing, x, y) => {
    let best = Infinity, bestJ = 0;
    for (let jj = 0; jj < N; jj++) {
      const a = (iRing * ring + jj) * 3, b = (iRing * ring + jj + 1) * 3;
      const ax = pos[a], ay = pos[a + 1], dx = pos[b] - ax, dy = pos[b + 1] - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      const d = Math.hypot(x - (ax + dx * t), y - (ay + dy * t));
      if (d < best) { best = d; bestJ = t < 0.5 ? jj : jj + 1; }
    }
    return [best, bestJ];
  };
  const at = (i, jj, lipPt) => {
    const k = (i * ring + jj) * 3;
    return { p: [pos[k], pos[k + 1], pos[k + 2]], uv: [uvs[(i * ring + jj) * 2], uvs[(i * ring + jj) * 2 + 1]], podPt: lipPt };
  };

  // Sidepod intake openings: per side, the run of first-pod-ring points that stand clear of the tub wall.
  const inRun = new Array(ring).fill(false);
  const runs = {};
  for (const left of [true, false]) {
    const js = []; // this side's points ordered from the underside up to the top
    if (left) for (let jj = 1; jj < N / 2; jj++) js.push(jj);
    else for (let jj = N - 1; jj > N / 2; jj--) js.push(jj);
    const clear = js.map((jj) => {
      const b = (iPod * ring + jj) * 3;
      return podAmount(sOf(jj)) > 0 && distToRing(iTub, pos[b], pos[b + 1])[0] > 0.006;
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

  // Just outside each end of an intake opening the pod's front edge stands a few millimetres off the tub wall
  // (less than the 6 mm that counts as "clear"). That left a thin step between the two rings which, depending on
  // which side it faced, showed as a dark slit running on from the corner of the opening - as if the body were cut
  // through there. Put those pod-edge points exactly on the tub outline so the surface is closed.
  for (const side of ['L', 'R']) {
    const r = runs[side];
    if (!r) continue;
    const snap = (k) => {
      if (k < 0 || k >= r.js.length) return;
      const jj = r.js[k], b = (iPod * ring + jj) * 3;
      const x = pos[b], y = pos[b + 1];
      let best = Infinity, bx = x, by = y;
      for (let q = 0; q < N; q++) {
        const a0 = (iTub * ring + q) * 3, a1 = (iTub * ring + q + 1) * 3;
        const ax = pos[a0], ay = pos[a0 + 1], dx = pos[a1] - ax, dy = pos[a1 + 1] - ay;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
        const d = Math.hypot(x - (ax + dx * t), y - (ay + dy * t));
        if (d < best) { best = d; bx = ax + dx * t; by = ay + dy * t; }
      }
      if (best < 0.012) { pos[b] = bx; pos[b + 1] = by; }
    };
    for (let k = r.k0 - 1; k >= r.k0 - 8; k--) snap(k);
    for (let k = r.k1 + 1; k <= r.k1 + 8; k++) snap(k);
  }

  // Roll-hoop intake opening: the run of first-cover-ring points, across the top, that stand clear of the deck.
  const inRunC = new Array(ring).fill(false);
  let runC = null;
  {
    const clearC = (jj) => {
      const b = (iTop * ring + jj) * 3;
      return coverAmount(sOf(jj)) > 0 && distToRing(iChin, pos[b], pos[b + 1])[0] > 0.006;
    };
    if (clearC(N / 2)) {
      let j0 = N / 2, j1 = N / 2;
      while (j0 > 2 && clearC(j0 - 1)) j0--;
      while (j1 < N - 2 && clearC(j1 + 1)) j1++;
      for (let jj = j0; jj <= j1; jj++) inRunC[jj] = true;
      runC = { j0, j1 };
    }
  }

  const index = [];
  for (let i = 0; i < nRings - 1; i++) {
    for (let jj = 0; jj < N; jj++) {
      // Sidepod intake openings (built separately). Only the panels with BOTH corners clear of the tub are opened: the
      // panel at each end, where the pod's edge runs back into the tub wall at a shallow angle, stays closed. (It used
      // to be open too, which left a long thin dark wedge running on from the corner of the opening.)
      if (i === iTub && inRun[jj] && inRun[jj + 1]) continue;
      if (i === iChin && (inRunC[jj] || inRunC[jj + 1])) continue; // roll-hoop intake opening (built separately)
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

  // Sidepod intake outline: up over the pod from where it leaves the tub wall, then back down the tub wall.
  const outline = (side) => {
    const r = runs[side];
    if (!r) return null;
    const loop = [];
    for (let k = r.k0; k <= r.k1; k++) loop.push(at(iPod, r.js[k], true));
    for (let k = r.k1; k >= r.k0; k--) loop.push(at(iTub, r.js[k], false));
    return loop;
  };
  // Roll-hoop intake outline: over the top of the cover's front face, then back along the deck ("chin") underneath.
  const outlineCover = () => {
    if (!runC) return null;
    const loop = [];
    loop.push(at(iTop, runC.j0 - 1, false));
    for (let jj = runC.j0; jj <= runC.j1; jj++) loop.push(at(iTop, jj, true));
    loop.push(at(iTop, runC.j1 + 1, false));
    const bLo = (iTop * ring + runC.j0 - 1) * 3, bHi = (iTop * ring + runC.j1 + 1) * 3;
    const tLo = distToRing(iChin, pos[bLo], pos[bLo + 1])[1];
    const tHi = distToRing(iChin, pos[bHi], pos[bHi + 1])[1];
    for (let k = tHi - 1; k > tLo; k--) loop.push(at(iChin, k, false));
    return loop;
  };

  _cache = { geo, outlineL: outline('L'), outlineR: outline('R'), outlineCover: outlineCover(), zs, N };
  return _cache;
}

/** The whole painted body shell (nose, tub, sidepods, engine cover, tail). */
export function buildFia2026BodyV2() {
  return computeBody().geo;
}

function emptyGeometry() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([], 2));
  return g;
}

/**
 * Builds an air intake from an opening's outline: a rolled lip round the opening, a dark throat going back inside and
 * a dark end face. The outline comes from the body itself, so the intake always fits the body exactly.
 * Outline points flagged podPt get the rolled lip; the rest (where the opening runs along a surface that simply
 * continues forwards, such as the tub wall or the deck under the roll-hoop mouth) get none.
 */
function intakeFromOutline(loop, { throatDepth = 0.30, lipSize = 1, sill = false } = {}) {
  if (!loop) return { lip: emptyGeometry(), throat: emptyGeometry(), mouthFace: emptyGeometry() };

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
  // Fade the lip in over a few points at each end so it grows out of the surface instead of starting abruptly
  const wSm = weight.map((w, i) => {
    let sum = 0, cnt = 0;
    for (let k = -3; k <= 3; k++) { sum += weight[(i + k + n * 2) % n]; cnt++; }
    return Math.min(w, sum / cnt * 1.6);
  });

  // Lip profile: [distance inwards, distance forwards] going from the body surface round the leading edge and inside
  // (the painted lip stops just inside the leading edge; everything behind it is dark, so the opening reads as a hole
  // from any angle)
  const L = lipSize; // 1 = the 2 cm rolled lip of the sidepod intakes
  const PROFILE = [[0, 0], [0.003 * L, 0.010 * L], [0.009 * L, 0.016 * L], [0.017 * L, 0.012 * L], [0.022 * L, 0.003 * L]];
  const THROAT = [[0.022 * L, 0.003 * L], [0.022 * L + 0.008, -0.025], [0.022 * L + 0.023, -throatDepth]];

  // With "sill", the part of the outline that has no rolled lip (the deck forming the mouth's lower edge) gets a
  // rounded sill instead: the painted deck rolls over and down into the duct, and the dark floor starts below it.
  // [distance inwards (negative = down into the deck), distance forwards (negative = back)]
  const SILL = [[0, 0], [-0.001, -0.007], [-0.004, -0.013], [-0.010, -0.018], [-0.018, -0.021]];
  const SILL_THROAT = [[-0.018, -0.021], [-0.030, -0.045], [-0.032, -throatDepth]];

  const strip = (profile, useWeight) => {
    const pos = [], uvs = [], idx = [];
    const alt = useWeight ? SILL : SILL_THROAT;
    for (let k = 0; k < profile.length; k++) {
      for (let i = 0; i < n; i++) {
        const w = useWeight ? wSm[i] : 1;
        let d, f, drop = 0;
        if (sill) {
          // lip part moves along the outline's inward direction; sill part moves straight down (never sideways, so it
          // cannot poke out through the cover's shoulders at the mouth's lower corners)
          const m = wSm[i];
          d = m * profile[k][0];
          drop = (1 - m) * alt[k][0];
          f = m * profile[k][1] + (1 - m) * alt[k][1];
        } else {
          // Where the opening runs along a surface with no lip (the tub wall inside a sidepod intake) the dark throat
          // starts right at that surface's edge, so no gap is left to see through.
          d = profile[k][0] * (useWeight ? w : Math.max(wSm[i], 0.08));
          // The throat's front edge follows the lip's own fade (wSm): where the lip dies away into the tub wall the
          // throat must start flush with the surface too. (It used to start 3 mm proud there, which showed as a
          // dark wedge - a "cut" - beside the inner end of the lower lip.)
          f = profile[k][1] > 0 ? profile[k][1] * wSm[i] : profile[k][1];
        }
        pos.push(loop[i].p[0] + inward[i][0] * d, loop[i].p[1] + inward[i][1] * d + drop, loop[i].p[2] + f);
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
    const d = sill ? wSm[i] * back[0] : back[0] * Math.max(wSm[i], 0.08);
    const drop = sill ? (1 - wSm[i]) * SILL_THROAT[SILL_THROAT.length - 1][0] : 0;
    fPos.push(loop[i].p[0] + inward[i][0] * d, loop[i].p[1] + inward[i][1] * d + drop, loop[i].p[2] + back[1]);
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

/** Sidepod air intake for one side (s = +1 left, -1 right). */
export function buildFia2026SidepodIntakeV2(s) {
  const body = computeBody();
  return intakeFromOutline(s > 0 ? body.outlineL : body.outlineR);
}

/**
 * Roll-hoop air intake: the opening in the front face of the engine cover, above and behind the driver's head.
 * The cover and the intake are one shape (see COVER_START_Z); this only adds the rolled lip and the dark duct.
 * Returns the keys the car model expects: airboxOuter (nothing: the body is the shell), airboxLip, airboxDuct.
 */
export function buildFia2026AirboxIntakeV2() {
  const { lip, throat, mouthFace } = intakeFromOutline(computeBody().outlineCover, { throatDepth: 0.24, lipSize: 0.5, sill: true });
  // one dark part: throat walls + end face
  const pos = [], idx = [];
  let base = 0;
  for (const g of [throat, mouthFace]) {
    const p = g.attributes.position.array;
    for (let i = 0; i < p.length; i++) pos.push(p[i]);
    const ix = g.index ? g.index.array : [];
    for (let i = 0; i < ix.length; i++) idx.push(ix[i] + base);
    base += p.length / 3;
  }
  const airboxDuct = new THREE.BufferGeometry();
  airboxDuct.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  airboxDuct.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0), 2));
  airboxDuct.setIndex(idx);
  airboxDuct.computeVertexNormals();
  for (const g of [lip, airboxDuct]) { g.computeBoundingBox(); g.computeBoundingSphere(); }
  return { airboxOuter: emptyGeometry(), airboxLip: lip, airboxDuct };
}

/** For checks and tools: the left half-section's named points at z (with the sidepod where it exists). */
export function debugNamedPoints(z) {
  const C = buildCurves();
  const pts = namedPoints(C, z, z <= POD_START_Z, z <= COVER_START_Z);
  return Object.fromEntries(KP.map((k, i) => [k.name, pts[i].map((v) => +v.toFixed(3))]));
}
