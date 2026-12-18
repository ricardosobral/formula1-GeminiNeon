// The driver's body: neck, shoulders, chest, hips and thighs as ONE smooth skin, made the same way as the hands
// (driverHand.js): the body is described as a solid of rounded bones that melt into one another, and a skin is drawn
// over it once. It replaced a lofted slab for the chest with two separate balls for shoulders, which the owner found
// "really bad"; nothing here is a separate part, so nothing can show a seam.
// All positions are in the car's own frame: x across (+x is the driver's left), y up, z forward.
import * as THREE from 'three';
import { bone, skinOf, smin } from './driverHand.js';

/** Where the arms begin (carModel.js hangs the arms here). */
export const SHOULDER = [0.204, 0.505, 0.172];
const NECK = [0, 0.560, 0.150], HIPS = [0, 0.305, 0.495];   // the spine: the back leans about 35 degrees
const SPINE = [0, HIPS[1] - NECK[1], HIPS[2] - NECK[2]];
const SPINE_LEN = Math.hypot(SPINE[1], SPINE[2]);
/** Out of the chest: up and forward, square to the spine. */
export const CHEST_OUT = [0, SPINE[2] / SPINE_LEN, -SPINE[1] / SPINE_LEN];
const HIP = [0.085, 0.315, 0.470], KNEE = [0.105, 0.455, 0.800];
const ARM = [0.02, -0.59, 0.81]; // the way the upper arm leaves the shoulder

/** A point on the spine (t 0 at the neck, 1 at the hips), moved x sideways and d out of the chest. */
const spine = (t, x = 0, d = 0) => [x, NECK[1] + SPINE[1] * t + CHEST_OUT[1] * d, NECK[2] + SPINE[2] * t + CHEST_OUT[2] * d];

function bodyBones() {
  const core = [], limbs = [];
  for (const s of [-1, 1]) {
    // rib cage and belly: two columns side by side make a chest that is broad and fairly flat, not a tube
    core.push([...spine(0.16, s * 0.088, -0.012), ...spine(0.58, s * 0.070, -0.004), 0.098, 0.090]);
    core.push([...spine(0.58, s * 0.070, -0.004), ...spine(1.00, s * 0.066, -0.006), 0.090, 0.092]);
    // the slope from the neck out to the shoulder
    core.push([...spine(0.02, s * 0.030, -0.004), SHOULDER[0] * s * 0.86, SHOULDER[1] + 0.012, SHOULDER[2] - 0.004, 0.056, 0.052]);
    // the shoulder itself, running a little way down the arm so that the sleeve grows out of it
    limbs.push([SHOULDER[0] * s, SHOULDER[1], SHOULDER[2], SHOULDER[0] * s + ARM[0] * s * 0.07, SHOULDER[1] + ARM[1] * 0.07, SHOULDER[2] + ARM[2] * 0.07, 0.066, 0.064]);
    // thighs, rising from the hips towards the knees under the steering wheel
    limbs.push([HIP[0] * s, HIP[1], HIP[2], KNEE[0] * s, KNEE[1], KNEE[2], 0.082, 0.066]);
  }
  // breastbone, so that there is no furrow between the two columns
  core.push([...spine(0.14, 0, 0.004), ...spine(0.95, 0, 0.0), 0.088, 0.086]);
  // neck, up into the helmet
  const neck = [0, 0.640, 0.132, ...spine(0.03, 0, -0.008), 0.056, 0.062];
  return { core, limbs, neck };
}

let _dist = null;
function bodyDistance() {
  if (_dist) return _dist;
  const B = bodyBones();
  _dist = (x, y, z) => {
    let d = 1e9;
    for (const c of B.core) d = smin(d, bone(c, x, y, z), 0.045);
    for (const c of B.limbs) d = smin(d, bone(c, x, y, z), 0.040);
    return smin(d, bone(B.neck, x, y, z), 0.030);
  };
  return _dist;
}

let _geo = null;
/** The body's skin (worked out once, shared by every car). */
export function buildDriverBodyGeometry() {
  if (_geo) return _geo;
  const { pos, index } = skinOf(bodyDistance(), [-0.300, 0.190, 0.030], [0.300, 0.720, 0.900], 0.0085);
  const n = pos.length / 3, uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { uv[i * 2] = pos[i * 3] * 6; uv[i * 2 + 1] = (pos[i * 3 + 1] + pos[i * 3 + 2]) * 6; }
  _geo = new THREE.BufferGeometry();
  _geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  _geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  _geo.setIndex(index);
  // Normals straight from the solid's own slope. Worked out from the triangles, they followed the grid the skin is
  // drawn on, and the light showed that as faint contour rings on the shoulders and thighs.
  const dist = bodyDistance(), nrm = new Float32Array(n * 3), e = 0.004;
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const gx = dist(x + e, y, z) - dist(x - e, y, z), gy = dist(x, y + e, z) - dist(x, y - e, z), gz = dist(x, y, z + e) - dist(x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1;
    nrm[i * 3] = gx / l; nrm[i * 3 + 1] = gy / l; nrm[i * 3 + 2] = gz / l;
  }
  _geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  return _geo;
}

/** The point of the body's surface in front of spine position t, x to the side, lifted `lift` clear of the cloth. */
export function bodySurfacePoint(t, x, lift = 0) {
  const dist = bodyDistance(), o = spine(t, x, 0.34);
  let far = 0;
  for (let i = 0; i < 60; i++) {
    const d = dist(o[0], o[1] - CHEST_OUT[1] * far, o[2] - CHEST_OUT[2] * far);
    if (d < 0.0004) break;
    far += d;
    if (far > 0.5) break;
  }
  far -= lift;
  return new THREE.Vector3(o[0], o[1] - CHEST_OUT[1] * far, o[2] - CHEST_OUT[2] * far);
}

/**
 * Straps lying on the body, all in one mesh: each a ribbon through its [t, x] points, `width` wide, following the
 * surface, with its edges turned down to the cloth so that it reads as webbing with some thickness.
 */
export function buildStrapsGeometry(paths, width, lift = 0.005, steps = 26) {
  const pos = [], index = [];
  const across = [-0.5, -0.5, -0.17, 0.17, 0.5, 0.5]; // first and last are the turned-down edges
  const w = across.length;
  for (const path of paths) {
    const base = pos.length / 3;
    const at = (f) => {
      const g = Math.min(0.9999, Math.max(0, f)) * (path.length - 1), i = Math.floor(g), u = g - i;
      return [path[i][0] + (path[i + 1][0] - path[i][0]) * u, path[i][1] + (path[i + 1][1] - path[i][1]) * u];
    };
    for (let r = 0; r <= steps; r++) {
      const f = r / steps, [t, x] = at(f), a0 = at(f - 0.02), a1 = at(f + 0.02);
      // across the strap, in metres along the spine and sideways
      let pt = -(a1[1] - a0[1]), px = (a1[0] - a0[0]) * SPINE_LEN;
      const pl = Math.hypot(pt, px) || 1;
      pt /= pl; px /= pl;
      across.forEach((a, k) => {
        const edge = k === 0 || k === w - 1;
        const p = bodySurfacePoint(t + (pt * a * width) / SPINE_LEN, x + px * a * width, edge ? -0.002 : lift);
        pos.push(p.x, p.y, p.z);
      });
    }
    for (let r = 0; r < steps; r++) for (let k = 0; k < w - 1; k++) {
      const a = base + r * w + k, b = a + 1, c = a + w, d = c + 1;
      if (px0(path) >= 0) index.push(a, c, b, b, c, d); else index.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}
const px0 = () => 1; // (straps are drawn two-sided, so the winding does not matter)
