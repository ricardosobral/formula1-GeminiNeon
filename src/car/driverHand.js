import * as THREE from 'three';

/**
 * The driver's gloved hand on the steering wheel, as ONE mesh (it used to be 22 spheres and capsules a hand, which read
 * as blobs). Built in the steering wheel's own frame: x across the wheel (the right-hand grip is at x = +0.144), y up
 * the wheel's face, z along the column (the driver is at -z). Returns the right hand; pass side = -1 for the left.
 *
 * Three parts of the mesh take three materials: 0 the glove's cloth, 1 the dark grip palm, 2 the team panel and band.
 */

const GRIP_X = 0.144, GRIP_Y = -0.004, GRIP_Z = -0.004; // centre line of the wheel's hand grip
const FINGER_Y = [0.0265, 0.0085, -0.0095, -0.0265];    // index, middle, ring, little finger
const FINGER_R = [0.0098, 0.0103, 0.0097, 0.0086];
// How far round the grip each finger reaches, in degrees. They end behind the wheel: further round, the fingertips came
// back through the wheel's face and showed beside the buttons.
const FINGER_END = [150, 156, 150, 138];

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

/** A point on a finger's line round the grip: `deg` runs from the outside of the grip (0) round its front (90). */
function roundGrip(deg, y, r, lift = 0) {
  const a = (deg * Math.PI) / 180;
  return new THREE.Vector3(
    GRIP_X + Math.cos(a) * (0.0166 + r * 0.9 + lift),
    y,
    GRIP_Z + Math.sin(a) * (0.0200 + r * 0.9 + lift)
  );
}

export function buildDriverHandGeometry(side = 1) {
  const b = new Builder();
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  // Four fingers, each one line curling round the front of the grip, a little thicker at the two joints
  FINGER_Y.forEach((fy, i) => {
    const y = GRIP_Y + fy, r = FINGER_R[i], end = FINGER_END[i];
    const pts = [-22, 14, 50, 86, 118, end - 14, end].map((d, k) => roundGrip(d, y - k * 0.0006, r, k === 0 ? 0.004 : 0));
    b.tube(0, pts, (t) => {
      const joint = 1 + 0.10 * Math.exp(-Math.pow((t - 0.40) / 0.07, 2)) + 0.07 * Math.exp(-Math.pow((t - 0.72) / 0.06, 2));
      const taper = 1 - 0.16 * t;
      return [r * 0.98 * taper, r * joint * taper];
    }, { rings: 18, segs: 10 });
    // Padded knuckle on the back of the hand
    const k = roundGrip(-8, y, r, 0.0035);
    b.blob(0, [k.x + 0.002, k.y, k.z], [0.0085, 0.0098, 0.0105], 8);
  });

  // The body of the hand, from behind the knuckles back to the wrist: wide across the knuckles, flat, squared off
  b.tube(0, [
    V(0.1745, GRIP_Y + 0.000, -0.002),
    V(0.1770, GRIP_Y - 0.003, -0.024),
    V(0.1725, GRIP_Y - 0.010, -0.048),
    V(0.1650, GRIP_Y - 0.018, -0.068),
  ], (t) => [0.0420 - 0.011 * t * t, 0.0125 + 0.0065 * t], { rings: 12, segs: 16, box: 0.5 });

  // The heel of the hand and the ball of the thumb, pressed against the grip: the dark grip side of the glove
  b.blob(1, [0.1560, GRIP_Y - 0.010, -0.0300], [0.0150, 0.0330, 0.0220], 10);
  b.blob(1, [0.1500, GRIP_Y + 0.016, -0.0400], [0.0150, 0.0200, 0.0170], 10);

  // The thumb, lying along the driver's side of the wheel and pointing in over its face
  b.tube(0, [
    V(0.1600, GRIP_Y + 0.014, -0.046),
    V(0.1470, GRIP_Y + 0.029, -0.035),
    V(0.1350, GRIP_Y + 0.037, -0.028),
    V(0.1250, GRIP_Y + 0.041, -0.025),
  ], (t) => {
    const r = 0.0150 - 0.0036 * t + 0.0012 * Math.exp(-Math.pow((t - 0.55) / 0.08, 2));
    return [r, r * 0.94];
  }, { rings: 14, segs: 10, wide: V(0, 0, 1) });

  // Team-coloured panel on the back of the hand
  b.blob(2, [0.1880, GRIP_Y - 0.004, -0.0260], [0.0035, 0.0270, 0.0190], 10);

  // Gauntlet cuff: starts at the wrist, widens over the sleeve and is closed at its open end
  const cuff = [
    V(0.1660, GRIP_Y - 0.016, -0.060),
    V(0.1630, GRIP_Y - 0.021, -0.078),
    V(0.1605, GRIP_Y - 0.027, -0.098),
    V(0.1585, GRIP_Y - 0.032, -0.116),
  ];
  b.tube(0, cuff, (t) => [0.0300 + 0.0075 * t, 0.0265 + 0.0085 * t], { rings: 10, segs: 16, capA: false });
  // A narrow band round the cuff in the team colour
  b.tube(2, [cuff[2].clone().lerp(cuff[1], 0.35), cuff[2], cuff[2].clone().lerp(cuff[3], 0.35)],
    (t) => [0.0366 + 0.002 * t, 0.0336 + 0.002 * t], { rings: 3, segs: 16, capA: false, capB: false });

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
