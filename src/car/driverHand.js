import * as THREE from 'three';

/**
 * The driver's gloved hand on the steering wheel: ONE continuous skin, like a glove. Built in the steering wheel's own
 * frame: x across the wheel (the right-hand grip is at x = +0.144), y up the wheel's face, z along the column (the
 * driver is at -z). Returns the right hand; pass side = -1 for the left.
 *
 * How it is made: the hand is described as a solid (fingers, palm, thumb and cuff as rounded bones that melt into one
 * another), the wheel's grip and plate are carved out of that solid with 1 mm to spare, and a skin is then drawn over
 * what is left. So there are no separate parts and no seams, and the glove CANNOT pass into the wheel: wherever it
 * meets the grip or the plate it lies against them.
 * (Two earlier hands were assembled from tubes and blobs pushed through each other. The owner: "chunky", "the parts
 * are all separate", "going into the steering wheel".)
 *
 * The hand holds the grip as a hand holds an upright bar: knuckles at its outer side, the four fingers round its far
 * side and back through the opening in the wheel (WHEEL_FINGER_HOLE), the thumb up its driver's side.
 *
 * The glove's CUFF is not part of this mesh. It is the last 8 cm of the arm's sleeve (carModel.js, _updateDriverArms),
 * so it always lies along the forearm; the hand ends in a rounded wrist that turns inside it, like a ball joint.
 * (The cuff used to be fixed to the hand. The hand turns with the wheel, the forearm does not: on a tight turn the
 * cuff swung out sideways through the bodywork.)
 */

// The wheel's hand grip (a capsule, leaning 0.08 rad outwards at the top; see carModel.js) and its plate
const GRIP_X = 0.144, GRIP_Y = -0.004, GRIP_Z = -0.004, GRIP_LEAN = 0.08;
const GRIP_RX = 0.0175 * 0.95, GRIP_RZ = 0.0175 * 1.15, GRIP_HALF = 0.0475;
const PLATE_Z = 0.0145;

const FINGER_Y = [0.030, 0.010, -0.0095, -0.0275];    // index, middle, ring, little finger
const FINGER_R = [0.0095, 0.0098, 0.0091, 0.0081];
// (The fingertips rest on the FAR side of the grip, as on pictures of real drivers taken from in front of the wheel.
// They used to go on round to 290 degrees, through the wheel and back towards the driver: no finger is that long.)
const FINGER_END = [206, 211, 206, 198];
// A relaxed grip: little finger curls further in, index sits higher.
const KNUCKLE = [69, 72, 76, 81];

/** The opening in the wheel between the grip and the middle of the wheel, right-hand side: the fingers pass through it. */
export const WHEEL_FINGER_HOLE = { x0: 0.107, x1: 0.1275, y0: -0.048, y1: 0.036 };

// The wrist, and the way the forearm leaves it (it comes up from below and behind: the wheel is close to the driver)
const WRIST = [0.1720, GRIP_Y - 0.034, -0.0800];
// Rest orientation of the glove's rounded wrist. The sleeve follows its own IK axis.
const FOREARM = [0.160, -0.880, -0.440];
const BACK = [0.90, 0.0, -0.40];     // out of the back of the hand, roughly
const WIDE = (() => {                // across the wrist, towards the thumb's side
  const w = [BACK[1] * FOREARM[2] - BACK[2] * FOREARM[1], BACK[2] * FOREARM[0] - BACK[0] * FOREARM[2], BACK[0] * FOREARM[1] - BACK[1] * FOREARM[0]];
  const l = Math.hypot(w[0], w[1], w[2]);
  return w.map((v) => v / l);
})();
/** The middle of the wrist: the arm, whose end is the glove's cuff, is steered to this point. */
export const HAND_WRIST = [WRIST[0] + FOREARM[0] * 0.004, WRIST[1] + FOREARM[1] * 0.004, WRIST[2] + FOREARM[2] * 0.004];

// Two corrective poses for the heel of the glove. In the wheel frame the
// raised wrist tucks in; the lowered one turns out and back towards the elbow.
// Rotate about the metacarpals, leaving the gripping surface immobile.
const hinge = new THREE.Vector3(0.167, -0.014, -0.036);
function wristPose(x, y, z) {
  const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
  const offset = new THREE.Vector3(...HAND_WRIST).sub(hinge);
  const shift = offset.clone().applyQuaternion(rotation).sub(offset);
  const wide = new THREE.Vector3(...WIDE).applyQuaternion(rotation);
  return { rotation, shift, wide };
}
const lowered = wristPose(0.43, -0.36, 0.24);
const raised = wristPose(-0.11, 0.43, -0.20);

/** Quadratic through the two lock poses and neutral. Both the IK target and
 * the cuff's broad axis follow the same blend as the skin, even on reversals. */
export function poseDriverWrist(arm, steer, wide) {
  const t = steer * arm.side;
  const lo = t * (t - 1) * 0.5, hi = t * (t + 1) * 0.5;
  const weights = arm.hand.morphTargetInfluences;
  weights[weights.length - 2] = lo;
  weights[weights.length - 1] = hi;
  const joint = arm.wristAnchor.position;
  joint.fromArray(HAND_WRIST).addScaledVector(lowered.shift, lo).addScaledVector(raised.shift, hi);
  joint.x *= arm.side;
  wide.fromArray(WIDE).multiplyScalar(1 - t * t).addScaledVector(lowered.wide, lo).addScaledVector(raised.wide, hi);
  wide.x *= arm.side;
}

/**
 * The boost button on the wheel's face, above the opening beside the grip (given for the +x hand; mirror x for the
 * other). The right hand’s first morph target is "thumb on the boost button": the thumb leaves its rest on the grip and
 * its tip goes to this button. carModel.js adds the button and drives the morph on the driver's right hand.
 */
export const BOOST_BUTTON = [0.121, 0.053];
const THUMB_ON_BUTTON = [BOOST_BUTTON[0] + 0.001, BOOST_BUTTON[1] - 0.003, -0.0295]; // where the thumb's last bone ends then

export const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

/** A bone: distance from (x, y, z) to a rounded stick from a (radius ra) to b (radius rb). c = [ax,ay,az,bx,by,bz,ra,rb]. */
export function bone(c, x, y, z) {
  const ex = c[3] - c[0], ey = c[4] - c[1], ez = c[5] - c[2];
  const px = x - c[0], py = y - c[1], pz = z - c[2];
  let t = (px * ex + py * ey + pz * ez) / (ex * ex + ey * ey + ez * ez || 1e-9);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = px - ex * t, dy = py - ey * t, dz = pz - ez * t;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - (c[6] + (c[7] - c[6]) * t);
}

/** Distance to the wheel near the right hand: its grip, and its plate with the finger opening. */
function wheelDistance(x, y, z) {
  // grip: a capsule with an oval section
  const ly = y - GRIP_Y;
  const lx = (x - GRIP_X - GRIP_LEAN * ly) / GRIP_RX, lz = (z - GRIP_Z) / GRIP_RZ;
  const over = Math.max(Math.abs(ly) - GRIP_HALF, 0) / GRIP_RX;
  const grip = (Math.sqrt(lx * lx + lz * lz + over * over) - 1) * GRIP_RX;
  // plate: a slab, less the opening
  const H = WHEEL_FINGER_HOLE;
  const slab = Math.max(Math.abs(z) - PLATE_Z, x - 0.150, y - 0.086, -0.078 - y);
  const hole = Math.max(H.x0 - x, x - H.x1, H.y0 - y, y - H.y1); // negative inside the opening
  return Math.min(grip, Math.max(slab, -hole));
}

function handBones() {
  const add = (p, v, k) => [p[0] + v[0] * k, p[1] + v[1] * k, p[2] + v[2] * k];
  // A finger's centre line round the grip: 0 degrees is the driver's side, 90 the outside, 180 the far side, 270 the inside
  const round = (deg, y, r) => {
    const a = (deg * Math.PI) / 180;
    return [GRIP_X + GRIP_LEAN * (y - GRIP_Y) + Math.sin(a) * (GRIP_RX + r + 0.0010), y, GRIP_Z - Math.cos(a) * (GRIP_RZ + r + 0.0010)];
  };
  const fingers = [], palm = [];
  FINGER_Y.forEach((fy, i) => {
    const y = GRIP_Y + fy, r = FINGER_R[i], start = KNUCKLE[i];
    // Slightly flattened phalanges with a bend at each joint, not four
    // identical arcs. The last segment tucks towards the index finger.
    const angles = [start, 103, 132, 152, 178, FINGER_END[i]];
    const radius = [1, 0.98, 0.96, 0.88, 0.9, 0.8];
    const line = angles.map((angle, k) => {
      const rise = (i - 1.5) * 0.002 * k / 5;
      return round(angle, y + rise, r * radius[k] + (k === 2 ? 0.001 : 0));
    });
    fingers.push(line.slice(1).map((p, k) => [...line[k], ...p, r * radius[k], r * radius[k + 1]]));
    // Fan out from a narrow wrist across a gently arched metacarpal pad.
    const carpal = add(add(WRIST, WIDE, (1.5-i)*0.009), FOREARM, -0.007);
    const arch = [0.171, 0.174, 0.173, 0.169][i];
    const pad = [arch, y * 0.81 - 0.005, -0.042 + i * 0.0015];
    const knuckle = round(start - 3, y, r + 0.0016);
    palm.push([...knuckle, ...pad, r + 0.0022, 0.0124]);
    palm.push([...pad, ...carpal, 0.0124, 0.0105]);
  });
  // Web between the index finger and thumb, then the padded inner palm.
  palm.push([0.160, 0.020, -0.026, 0.161, -0.013, -0.045, 0.013, 0.014]);
  palm.push([0.158, -0.010, -0.053, 0.163, -0.029, -0.062, 0.013, 0.012]);
  // A curved thumb with a broad base and rounded distal pad. The tip stays
  // just clear of the knurled wheel and reaches the same boost plunger.
  const t0 = [0.159, -0.012, -0.058], t1 = [0.151, 0.015, -0.044];
  const t2 = [0.139, 0.033, -0.037], t3 = [0.123, 0.036, -0.030];
  const thumb = [[...t0, ...t1, 0.0145, 0.0127], [...t1, ...t2, 0.0127, 0.0112], [...t2, ...t3, 0.0112, 0.0094]];
  // The wrist: a short rounded stub, oval in section, that sits inside the cuff
  const cuff = [-1, 1].map((sd) => {
    const a = add(add(WRIST, WIDE, sd * 0.0065), FOREARM, -0.010), b = add(add(WRIST, WIDE, sd * 0.0060), FOREARM, 0.006);
    return [...a, ...b, 0.0156, 0.0146]; // (a fifth slimmer than before: the top of the wrist stood out)
  });
  return { fingers, palm, thumb, cuff, thumbTip: t3, thumbJoint: t1 };
}

/** The solid: negative inside the glove. */
function makeHandDistance() {
  const B = handBones();
  return (x, y, z) => {
    let palm = 1;
    for (const c of B.palm) palm = smin(palm, bone(c, x, y, z), 0.0075);
    for (const c of B.thumb) palm = smin(palm, bone(c, x, y, z), 0.006);
    let cuff = 1;
    for (const c of B.cuff) cuff = smin(cuff, bone(c, x, y, z), 0.008);
    let d = smin(palm, cuff, 0.007);
    // the fingers stay four fingers: each melts into the hand, but hardly into its neighbour
    let fingers = 1;
    for (const list of B.fingers) {
      let f = 1;
      if (Math.abs(y - list[0][1]) < 0.03) for (const c of list) f = Math.min(f, bone(c, x, y, z));
      fingers = smin(fingers, f, 0.0016);
    }
    d = smin(d, fingers, 0.007);
    // carve the wheel out, with 1 mm to spare
    const w = 0.0010 - wheelDistance(x, y, z);
    return -smin(-d, -w, 0.0015);
  };
}

/** Draws a skin over the solid ("surface nets": one point in every little cube the surface passes through). */
export function skinOf(dist, lo, hi, cell) {
  const nx = Math.ceil((hi[0] - lo[0]) / cell) + 1, ny = Math.ceil((hi[1] - lo[1]) / cell) + 1, nz = Math.ceil((hi[2] - lo[2]) / cell) + 1;
  const F = new Float32Array(nx * ny * nz);
  const at = (i, j, k) => i + nx * (j + ny * k);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    F[at(i, j, k)] = dist(lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell);
  }
  const vert = new Int32Array(nx * ny * nz).fill(-1);
  const pos = [], index = [];
  const C = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const v = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let inside = 0;
    for (let c = 0; c < 8; c++) { v[c] = F[at(i + C[c][0], j + C[c][1], k + C[c][2])]; if (v[c] < 0) inside++; }
    if (inside === 0 || inside === 8) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of E) {
      if ((v[a] < 0) === (v[b] < 0)) continue;
      const t = v[a] / (v[a] - v[b]);
      sx += C[a][0] + (C[b][0] - C[a][0]) * t; sy += C[a][1] + (C[b][1] - C[a][1]) * t; sz += C[a][2] + (C[b][2] - C[a][2]) * t;
      n++;
    }
    vert[at(i, j, k)] = pos.length / 3;
    pos.push(lo[0] + (i + sx / n) * cell, lo[1] + (j + sy / n) * cell, lo[2] + (k + sz / n) * cell);
  }
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) index.push(a, c, b, a, d, c); else index.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const f = F[at(i, j, k)] < 0;
    if (f !== (F[at(i + 1, j, k)] < 0)) quad(vert[at(i, j - 1, k - 1)], vert[at(i, j, k - 1)], vert[at(i, j, k)], vert[at(i, j - 1, k)], !f);
    if (f !== (F[at(i, j + 1, k)] < 0)) quad(vert[at(i - 1, j, k - 1)], vert[at(i - 1, j, k)], vert[at(i, j, k)], vert[at(i, j, k - 1)], !f);
    if (f !== (F[at(i, j, k + 1)] < 0)) quad(vert[at(i - 1, j - 1, k)], vert[at(i, j - 1, k)], vert[at(i, j, k)], vert[at(i - 1, j, k)], !f);
  }
  return { pos, index };
}

let _right = null;
const _hands = new Map();

/** Positions and triangles of the right hand (worked out once). */
export function driverHandSkin() {
  if (!_right) _right = skinOf(makeHandDistance(), [0.100, -0.118, -0.150], [0.228, 0.054, 0.046], 0.0021);
  return _right;
}

export function buildDriverHandGeometry(side = 1) {
  if (_hands.has(side)) return _hands.get(side);
  const { pos, index } = driverHandSkin();
  const P = new Float32Array(pos), n = P.length / 3;
  if (side < 0) for (let i = 0; i < n; i++) P[i * 3] = -P[i * 3];
  const uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    // Oblique projection down the back of the glove. The thumb morph moves
    // the fabric with it, and both hands share a mirrored panel pattern.
    const x = pos[i*3], y = pos[i*3+1], z = pos[i*3+2];
    uv[2*i] = (x - z*0.48 - 0.080) / 0.16;
    uv[2*i+1] = (y + z*0.34 + 0.102) / 0.16;
  }
  const cloth = [];
  for (let t = 0; t < index.length; t += 3) {
    if (side < 0) cloth.push(index[t], index[t + 2], index[t + 1]); else cloth.push(index[t], index[t + 1], index[t + 2]);
  }
  const step = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  function boostMorph() {
    // Morph target: how far each point moves when the thumb goes to the boost button. Only the thumb's own skin moves,
    // more the nearer it is to the tip; where the thumb grows out of the hand it stays put.
    const B = handBones(), press = new Float32Array(n * 3);
    const move = [THUMB_ON_BUTTON[0] - B.thumbTip[0], THUMB_ON_BUTTON[1] - B.thumbTip[1], THUMB_ON_BUTTON[2] - B.thumbTip[2]];
    const ax = [B.thumbTip[0] - B.thumbJoint[0], B.thumbTip[1] - B.thumbJoint[1], B.thumbTip[2] - B.thumbJoint[2]];
    const axLen2 = ax[0] * ax[0] + ax[1] * ax[1] + ax[2] * ax[2];
    for (let i = 0; i < n; i++) {
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      const dThumb = Math.min(bone(B.thumb[1], x, y, z), bone(B.thumb[2], x, y, z));
      if (dThumb > 0.006) continue;
      let dOther = 1;
      for (const list of B.fingers) for (const c of list) dOther = Math.min(dOther, bone(c, x, y, z));
      for (const c of B.palm) dOther = Math.min(dOther, bone(c, x, y, z));
      const along = ((x - B.thumbJoint[0]) * ax[0] + (y - B.thumbJoint[1]) * ax[1] + (z - B.thumbJoint[2]) * ax[2]) / axLen2;
      const w = (1 - step(0.002, 0.006, dThumb)) * step(0, 0.004, dOther - dThumb) * step(0.0, 0.85, along);
      press[i * 3] = move[0] * w * side;
      press[i * 3 + 1] = move[1] * w;
      press[i * 3 + 2] = move[2] * w;
    }
    return new THREE.BufferAttribute(press, 3);
  }
  const geo = new THREE.BufferGeometry();
  function heelMorph(pose) {
    const delta = new Float32Array(P.length);
    const point = new THREE.Vector3(), turn = new THREE.Quaternion();
    for (let i = 0; i < P.length; i += 3) {
      // Oblique falloff along the palm keeps the thumb base, boost morph
      // and all points near the rim stationary, without a hard skin seam.
      const depth = -pos[i+2];
      const weight = step(0.052, 0.093, depth - 0.4 * pos[i+1]) * step(0.036, 0.050, depth);
      if (!weight) continue;
      turn.identity().slerp(pose.rotation, weight);
      point.fromArray(pos, i).sub(hinge).applyQuaternion(turn).add(hinge);
      delta[i] = (point.x - pos[i]) * side;
      delta[i+1] = point.y - pos[i+1];
      delta[i+2] = point.z - pos[i+2];
    }
    return new THREE.BufferAttribute(delta, 3);
  }
  // Only the driver's right hand (-X) operates boost. Keep this asymmetry:
  // r172 WebGPU keys the node pipeline by morph count, not geometry identity.
  // With three on both sides it can bind the opposite glove's delta texture,
  // reversing X and pulling the raised heel away from the cuff. The two wrist
  // poses always come last, and boost remains at index zero on the right.
  const targets = [heelMorph(lowered), heelMorph(raised)];
  if (side < 0) targets.unshift(boostMorph());
  geo.morphAttributes.position = targets;
  geo.morphTargetsRelative = true;
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(cloth);
  geo.computeVertexNormals();
  // Match the shading to each bent pose. Bake once per shared hand, never
  // update the vertex buffers during steering or boost.
  const posed = new THREE.BufferGeometry();
  posed.setIndex(geo.index);
  const positions = P.slice();
  posed.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.morphAttributes.normal = geo.morphAttributes.position.map(({ array }) => {
    for (let i = 0; i < P.length; i++) positions[i] = P[i] + array[i];
    posed.computeVertexNormals();
    const delta = posed.attributes.normal.array.slice();
    for (let i = 0; i < P.length; i++) delta[i] -= geo.attributes.normal.array[i];
    return new THREE.BufferAttribute(delta, 3);
  });
  _hands.set(side, geo);
  return geo;
}

// The middle fingertip curls through the opening. Give just the position
// stream a private copy: studio cars can share the cached glove at rest.
// No new morph slots (r172), wrist weights, or per-frame normal rebuilds.
export function bindPaddleFinger(hand) {
  const source = hand.geometry;
  const rest = source.attributes.position;
  const position = rest.clone();
  const geo = new THREE.BufferGeometry();
  geo.setIndex(source.index);
  geo.attributes = { ...source.attributes, position };
  geo.morphAttributes = source.morphAttributes;
  geo.morphTargetsRelative = source.morphTargetsRelative;
  hand.geometry = geo;

  const indices = [], weights = [];
  const { smoothstep } = THREE.MathUtils;
  for (let i = 0; i < rest.count; i++) {
    const x = Math.abs(rest.getX(i));
    const dy = Math.abs(rest.getY(i) - (GRIP_Y + FINGER_Y[1] - 0.001));
    const weight = (1 - smoothstep(x, 0.124, WHEEL_FINGER_HOLE.x1)) *
      (1 - smoothstep(dy, 0.003, 0.010)) * smoothstep(rest.getZ(i), 0.014, 0.019);
    if (weight > 0) {
      indices.push(i);
      weights.push(weight);
    }
  }
  return travel => {
    for (let k = 0; k < indices.length; k++) {
      const i = indices[k];
      position.setZ(i, rest.getZ(i) - travel * weights[k]);
    }
    // Full upload only during shifts: r172 WebGPU writes partial ranges at
    // destination offset zero, which would overwrite unrelated vertices.
    position.needsUpdate = true;
  };
}

let _cloth = null;
/** A single charcoal glove atlas: fireproof knit, suede thumb and stitched gussets. */
export function getGloveClothTexture() {
  if (_cloth) return _cloth;
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#26292f'; g.fillRect(0, 0, 512, 512);
  // Coordinates in millimetres in the same projection as the mesh.
  g.scale(3.2, -3.2); g.translate(-80, -58);
  g.lineJoin = g.lineCap = 'round';
  function panel(path, fill) {
    const shape = new Path2D(path);
    g.fillStyle = fill; g.fill(shape);
    g.strokeStyle = '#111419'; g.lineWidth = 1.9; g.stroke(shape);
    g.strokeStyle = '#777b81'; g.lineWidth = 0.65; g.setLineDash([1.4,1.1]); g.stroke(shape); g.setLineDash([]);
  }
  panel('M118 35 Q143 43 155 32 Q168 23 169 10 C169 -9 179 -19 190 -29 L183 -43 Q155 -32 142 -5 Z', '#353940');
  panel('M172 24 Q180 21 196 4 L228 -34 L217 -63 Q190 -59 180 -34 Q172 -19 177 -5 Z', '#3a3e44');
  // Four contours in the bend of the fingers, not padded armour on top.
  for (const y of [15,-5,-23]) {
    g.strokeStyle = '#15181d'; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(135,y+7); g.quadraticCurveTo(163,y+5,180,y-3); g.stroke();
  }
  g.strokeStyle = '#666b72'; g.lineWidth = 1.15;
  g.beginPath(); g.moveTo(183,0); g.quadraticCurveTo(180,-22,204,-45); g.stroke();
  g.strokeStyle = '#1c1e23'; g.lineWidth = 0.85;
  for (let i=0;i<3;i++) {
    g.beginPath(); g.moveTo(150+i*2.4,24+i*0.8); g.lineTo(154+i*2.4,17+i*0.8); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  _cloth = t;
  return t;
}
