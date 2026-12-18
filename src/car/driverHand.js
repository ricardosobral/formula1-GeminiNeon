import * as THREE from 'three';

/**
 * The driver's gloved hand on the steering wheel, as ONE mesh. Built in the steering wheel's own frame: x across the
 * wheel (the right-hand grip is at x = +0.144), y up the wheel's face, z along the column (the driver is at -z).
 * Returns the right hand; pass side = -1 for the left.
 *
 * The hand holds the grip as a hand holds an upright bar: the palm lies against the grip's outer rear, the knuckles
 * stand at its outer side, the four fingers go round its far side and come back through the opening in the wheel
 * (WHEEL_FINGER_HOLE), so the fingertips show on the driver's side; the thumb lies up along the grip.
 *
 * Three parts of the mesh take three materials: 0 the glove's cloth, 1 the grip palm, 2 grey trim (knuckle patch, band).
 */

const GRIP_X = 0.144, GRIP_Y = -0.004, GRIP_Z = -0.004; // centre line of the wheel's hand grip
const FINGER_Y = [0.0270, 0.0085, -0.0100, -0.0275];    // index, middle, ring, little finger
const FINGER_R = [0.0093, 0.0097, 0.0092, 0.0082];
const FINGER_END = [246, 254, 248, 232];                // how far round the grip each fingertip reaches, degrees

/** The opening in the wheel between the grip and the middle of the wheel, right-hand side: the fingers pass through it. */
export const WHEEL_FINGER_HOLE = { x0: 0.107, x1: 0.1275, y0: -0.048, y1: 0.036 };

// The wrist, and the way the forearm leaves it (it comes up from below and behind: the wheel is close to the driver)
const WRIST = [0.1790, GRIP_Y - 0.047, -0.0840];
const FOREARM = [0.0, -0.82, -0.57];
/** Where the forearm's sleeve ends, just inside the glove's cuff (the arm is steered to this point). */
export const HAND_WRIST = [WRIST[0] + FOREARM[0] * 0.016, WRIST[1] + FOREARM[1] * 0.016, WRIST[2] + FOREARM[2] * 0.016];

class Builder {
  constructor() { this.parts = [[], [], []]; }

  /**
   * A tube swept along a smooth line through `pts`. `size(t)` gives the half sizes [across `wide`, across the other
   * way] at t = 0..1; `box` > 0 squares the section off (0 = ellipse). Ends are rounded shut unless told otherwise.
   */
  tube(mat, pts, size, { wide = new THREE.Vector3(0, 1, 0), rings = 14, segs = 12, box = 0, capA = true, capB = true } = {}) {
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const rows = [];
    const T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3(), c = new THREE.Vector3();
    const ring = (t, along, shrink) => {
      curve.getPoint(t, c);
      curve.getTangent(t, T);
      N.copy(wide).addScaledVector(T, -wide.dot(T)).normalize();
      B.crossVectors(T, N).normalize();
      const [ra, rb] = size(t);
      const row = [];
      const e = 1 - box * 0.55;
      for (let k = 0; k <= segs; k++) {
        const a = (k / segs) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const x = Math.sign(ca) * Math.pow(Math.abs(ca), e) * ra * shrink;
        const y = Math.sign(sa) * Math.pow(Math.abs(sa), e) * rb * shrink;
        row.push([
          c.x + N.x * x + B.x * y + T.x * along,
          c.y + N.y * x + B.y * y + T.y * along,
          c.z + N.z * x + B.z * y + T.z * along,
          k / segs, t,
        ]);
      }
      rows.push(row);
    };
    const cap = (t, dir) => {
      const r = Math.min(...size(t));
      const steps = dir < 0 ? [0.02, 0.45, 0.80] : [0.80, 0.45, 0.02];
      for (const s of steps) ring(t, dir * r * Math.sqrt(1 - s * s), s);
    };
    if (capA) cap(0, -1);
    for (let i = 0; i <= rings; i++) ring(i / rings, 0, 1);
    if (capB) cap(1, 1);
    const out = [];
    for (let i = 0; i + 1 < rows.length; i++) {
      for (let k = 0; k < segs; k++) {
        const a = rows[i][k], b = rows[i][k + 1], d = rows[i + 1][k], e2 = rows[i + 1][k + 1];
        out.push(a, b, d, b, e2, d);
      }
    }
    this.add(mat, out);
  }

  /** Adds one shape's triangles, turned so that they all face outwards. */
  add(mat, tris) {
    let cx = 0, cy = 0, cz = 0;
    for (const p of tris) { cx += p[0]; cy += p[1]; cz += p[2]; }
    cx /= tris.length; cy /= tris.length; cz /= tris.length;
    let vol = 0;
    for (let i = 0; i < tris.length; i += 3) {
      const [a, b, c] = [tris[i], tris[i + 1], tris[i + 2]].map((p) => [p[0] - cx, p[1] - cy, p[2] - cz]);
      vol += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
    }
    const out = this.parts[mat];
    for (let i = 0; i < tris.length; i += 3) {
      if (vol >= 0) out.push(tris[i], tris[i + 1], tris[i + 2]);
      else out.push(tris[i], tris[i + 2], tris[i + 1]);
    }
  }

  /** A squashed ball: knuckle pads, the heel of the hand, the panel on the back of the hand. */
  blob(mat, centre, radii, segs = 10) {
    const rows = [];
    for (let i = 0; i <= segs; i++) {
      const v = (i / segs) * Math.PI, row = [];
      for (let k = 0; k <= segs; k++) {
        const u = (k / segs) * Math.PI * 2;
        row.push([
          centre[0] + radii[0] * Math.sin(v) * Math.cos(u),
          centre[1] + radii[1] * Math.cos(v),
          centre[2] + radii[2] * Math.sin(v) * Math.sin(u),
          k / segs, i / segs,
        ]);
      }
      rows.push(row);
    }
    const out = [];
    for (let i = 0; i < segs; i++) {
      for (let k = 0; k < segs; k++) {
        const a = rows[i][k], b = rows[i][k + 1], d = rows[i + 1][k], e = rows[i + 1][k + 1];
        out.push(a, d, b, b, d, e);
      }
    }
    this.add(mat, out);
  }

  geometry(side) {
    // Corners that coincide are shared, so that the light runs smoothly over each shape instead of showing every facet
    const pos = [], uv = [], index = [], seen = new Map();
    const geo = new THREE.BufferGeometry();
    let start = 0;
    this.parts.forEach((tris, m) => {
      for (let i = 0; i < tris.length; i += 3) {
        // The left hand is the mirror image: flip x and the order of each triangle's corners
        const order = side > 0 ? [0, 1, 2] : [0, 2, 1];
        for (const o of order) {
          const p = tris[i + o];
          const key = `${m}|${Math.round(p[0] * 2e5)}|${Math.round(p[1] * 2e5)}|${Math.round(p[2] * 2e5)}`;
          let at = seen.get(key);
          if (at === undefined) {
            at = pos.length / 3;
            seen.set(key, at);
            pos.push(p[0] * side, p[1], p[2]);
            uv.push(p[3] * 3, p[4] * 4);
          }
          index.push(at);
        }
      }
      geo.addGroup(start, tris.length, m);
      start += tris.length;
    });
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(index);
    return geo;
  }
}

/**
 * A point on a finger's line round the grip. `deg` starts at the driver's side of the grip (0) and runs round its
 * outside (90) and far side (180) back to its inside (270).
 */
function roundGrip(deg, y, r, lift = 0) {
  const a = (deg * Math.PI) / 180;
  return new THREE.Vector3(
    GRIP_X + Math.sin(a) * (0.0170 + r * 0.92 + lift),
    y,
    GRIP_Z - Math.cos(a) * (0.0205 + r * 0.92 + lift)
  );
}

export function buildDriverHandGeometry(side = 1) {
  const b = new Builder();
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const bump = (t, at, width) => Math.exp(-Math.pow((t - at) / width, 2));

  // Four fingers, each one line from the knuckle round the far side of the grip and back through the wheel
  FINGER_Y.forEach((fy, i) => {
    const y = GRIP_Y + fy, r = FINGER_R[i], end = FINGER_END[i];
    const fan = (i - 1.5) * 0.0011; // the fingers spread a little towards their tips
    const stops = [48, 82, 116, 148, 178, 206, end - 18, end];
    const pts = stops.map((d, k) => roundGrip(d, y + fan * k, r, k === 0 ? 0.003 : 0));
    b.tube(0, pts, (t) => {
      const joints = 1 + 0.09 * bump(t, 0.43, 0.06) + 0.07 * bump(t, 0.73, 0.055);
      const taper = 1 - 0.14 * t;
      return [r * joints * taper, r * 0.93 * joints * taper];
    }, { rings: 22, segs: 10 });
    // The knuckle
    const k = roundGrip(52, y, r, 0.0045);
    b.blob(0, [k.x, k.y, k.z], [0.0098, 0.0100, 0.0098], 8);
  });

  // Back of the hand, from the knuckles down and back to the wrist (the forearm comes up from below and behind, so
  // the hand tilts that way): broad and flat, narrowing and rounding towards the wrist
  b.tube(0, [
    V(0.1705, GRIP_Y + 0.000, -0.0120),
    V(0.1755, GRIP_Y - 0.011, -0.0330),
    V(0.1775, GRIP_Y - 0.028, -0.0580),
    V(WRIST[0], WRIST[1], WRIST[2]),
  ], (t) => [0.0405 - 0.0100 * t * t, 0.0120 + 0.0045 * t], { rings: 12, segs: 16, box: 0.45 });

  // The palm side, pressed against the grip: the heel of the hand and the ball of the thumb
  b.blob(0, [0.1620, GRIP_Y - 0.026, -0.0450], [0.0130, 0.0240, 0.0240], 10);
  b.blob(0, [0.1520, GRIP_Y + 0.004, -0.0400], [0.0140, 0.0200, 0.0170], 10);

  // The thumb: up the driver's side of the grip, its tip turned in over the wheel towards the buttons
  b.tube(0, [
    V(0.1530, GRIP_Y + 0.006, -0.0440),
    V(0.1455, GRIP_Y + 0.022, -0.0385),
    V(0.1350, GRIP_Y + 0.034, -0.0330),
    V(0.1235, GRIP_Y + 0.041, -0.0300),
  ], (t) => {
    const r = (0.0128 - 0.0030 * t) * (1 + 0.08 * bump(t, 0.50, 0.07));
    return [r, r * 0.86];
  }, { rings: 14, segs: 10, wide: V(0.6, -0.8, 0) });

  // Grey patch on the back of the hand
  b.blob(2, [0.1905, GRIP_Y - 0.018, -0.0440], [0.0024, 0.0160, 0.0130], 10);

  // Gauntlet cuff: short, a little wider than the wrist, lying along the forearm; the sleeve goes into its end
  const along = (d) => V(WRIST[0] + FOREARM[0] * d, WRIST[1] + FOREARM[1] * d, WRIST[2] + FOREARM[2] * d);
  const across = V(0, -FOREARM[2], FOREARM[1]).normalize();
  b.tube(0, [along(-0.008), along(0.006), along(0.020), along(0.034)],
    (t) => [0.0305 + 0.0040 * t, 0.0190 + 0.0050 * t], { rings: 8, segs: 16, capA: false, wide: across });
  // A narrow grey band round the cuff
  b.tube(2, [along(0.014), along(0.019), along(0.024)],
    (t) => [0.0340 + 0.0010 * t, 0.0228 + 0.0014 * t], { rings: 3, segs: 16, capA: false, capB: false, wide: across });

  const geo = b.geometry(side);
  geo.computeVertexNormals();
  return geo;
}

let _cloth = null;
/** Pale woven cloth, so that the glove takes the colour its material gives it. */
export function getGloveClothTexture() {
  if (_cloth) return _cloth;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#e9e9e6';
  ctx.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 4) {
    ctx.fillStyle = y % 8 === 0 ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.10)';
    ctx.fillRect(0, y, 64, 1);
  }
  for (let x = 0; x < 64; x += 4) {
    ctx.fillStyle = 'rgba(0,0,0,0.06)';
    ctx.fillRect(x, 0, 1, 64);
  }
  // A stitched seam every so often
  ctx.strokeStyle = 'rgba(0,0,0,0.22)';
  ctx.setLineDash([3, 2]);
  ctx.beginPath(); ctx.moveTo(0, 30.5); ctx.lineTo(64, 30.5); ctx.stroke();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  _cloth = t;
  return t;
}
