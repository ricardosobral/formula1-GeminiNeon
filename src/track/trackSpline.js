import { INTERLAGOS_PIT_CONFIG, isInPitWrapSpan, getPitAsphaltEdges } from './pitLanePath.js';
import { isInMonacoOpenChicane, evaluateMonacoChicaneWalls } from './monacoChicane.js';
import { isInMonzaOpenChicane, evaluateMonzaChicaneWalls, isOnMonzaEscapeOrPavedApron } from './monzaChicane.js';

export const SURFACE = {
  RACING_LINE: 'RACING LINE',
  ASPHALT: 'ASPHALT',
  KERB: 'KERB',
  RUNOFF: 'RUNOFF',
  GRAVEL: 'GRAVEL',
  GRASS: 'GRASS',
};

/**
 * FIA Grade 1 kerb profile classes (single source of truth for 3D ribbon heights,
 * wheel sawtooth vibration, grip/drag, stereo audio pitch, and floor-plank straddling!).
 * Per-zone `height` (meters) overrides `peakH` when specified in a circuit's `KERB_ZONES`.
 */
/**
 * What leaving the road costs. `grip` is the share of the road's grip that is left. The tyres also sink in and push
 * the ground ahead of them, which slows the car by `hold` (in g) even at a crawl, plus `rush` for every m/s of speed.
 */
export const SOFT_GROUND = {
  GRASS: { grip: 0.35, hold: 0.04, rush: 0.0022 },
  GRAVEL: { grip: 0.38, hold: 0.17, rush: 0.0065 },
};

export const KERB_PROFILES = {
  painted:  { peakH: 0.008, innerRatio: 0.50, toothM: 0.45, rippleAmp: 0.0006, grip: 0.94, drag: 1.02, rumbleBase: 0.12, rumbleVar: 0.08 },
  low:      { peakH: 0.028, innerRatio: 0.30, toothM: 0.72, rippleAmp: 0.0028, grip: 0.91, drag: 1.06, rumbleBase: 0.34, rumbleVar: 0.18 },
  standard: { peakH: 0.052, innerRatio: 0.29, toothM: 0.85, rippleAmp: 0.0052, grip: 0.87, drag: 1.12, rumbleBase: 0.56, rumbleVar: 0.26 },
  tall:     { peakH: 0.076, innerRatio: 0.28, toothM: 0.92, rippleAmp: 0.0086, grip: 0.82, drag: 1.18, rumbleBase: 0.74, rumbleVar: 0.30 },
  extreme:  { peakH: 0.096, innerRatio: 0.27, toothM: 0.96, rippleAmp: 0.0115, grip: 0.78, drag: 1.24, rumbleBase: 0.88, rumbleVar: 0.32 },
};

export function wrapS(s, total = 4306.03) {
  let r = s % total;
  if (r < 0) r += total;
  return r;
}

function inRangePeriodic(s, start, end, total) {
  s = wrapS(s, total);
  if (start <= end) return s >= start && s <= end;
  return s >= start || s <= end;
}

/** Minimise the sum of curvature squared times length along the line, sliding each sample across the road. */
function* refineLinePerMetre(lat, px, pz, rx, rz, limL, limR, passes) {
  const n = lat.length;
  const x = new Float64Array(n), z = new Float64Array(n);
  const nx = new Float64Array(n), nz = new Float64Array(n), w = new Float64Array(n);
  for (let i = 0; i < n; i++) { x[i] = px[i] + rx[i] * lat[i]; z[i] = pz[i] + rz[i] * lat[i]; }
  const refresh = () => {
    for (let i = 0; i < n; i++) {
      const a = (i + n - 1) % n, b = (i + 1) % n;
      const dx = x[b] - x[a], dz = z[b] - z[a];
      const len = Math.hypot(dx, dz) || 1;
      nx[i] = -dz / len;
      nz[i] = dx / len;
      const ds = Math.max(0.6, len * 0.5);
      w[i] = 1 / (ds * ds * ds);
    }
  };
  const bend = (i) => {
    const a = (i + n - 1) % n, b = (i + 1) % n;
    return (x[a] - 2 * x[i] + x[b]) * nx[i] + (z[a] - 2 * z[i] + z[b]) * nz[i];
  };
  for (const stride of [4, 2, 1]) {
    for (let it = 0; it < passes; it++) {
      if (it % 10 === 0) {
        refresh();
        yield;
      }
      for (let i0 = 0; i0 < n; i0 += stride) {
        const i = (i0 + (it % stride)) % n;
        // Move a smooth bump `stride` samples wide, so long gentle changes settle quickly too
        let g = 0, h = 0;
        for (let j = -stride; j <= stride; j++) {
          const q = (i + j + n) % n, a = (q + n - 1) % n, b = (q + 1) % n;
          const B = (k) => Math.max(0, 1 - Math.abs(k) / stride);
          const d = B(j - 1) * (rx[a] * nx[q] + rz[a] * nz[q]) - 2 * B(j) * (rx[q] * nx[q] + rz[q] * nz[q])
            + B(j + 1) * (rx[b] * nx[q] + rz[b] * nz[q]);
          g += w[q] * bend(q) * d;
          h += w[q] * d * d;
        }
        if (h < 1e-12) continue;
        const move = -g / h;
        for (let j = 1 - stride; j < stride; j++) {
          const q = (i + j + n) % n;
          const v = Math.max(-limL[q], Math.min(limR[q], lat[q] + move * (1 - Math.abs(j) / stride)));
          lat[q] = v;
          x[q] = px[q] + rx[q] * v;
          z[q] = pz[q] + rz[q] * v;
        }
      }
    }
  }
}

// Where the wheels touch the ground, measured from the middle of the car (metres)
const FRONT_AXLE = 1.68;
const REAR_AXLE = -1.92;
const HALF_TRACK = 0.84;

/** The plane through the ground heights under the four wheels. See TrackSpline.seatCar. */
export function seatOnWheels(fl, fr, rl, rr, out = {}) {
  const rise = (fl + fr - rl - rr) / 2 / (FRONT_AXLE - REAR_AXLE);
  const tilt = (fr + rr - fl - rl) / 2 / (2 * HALF_TRACK);
  out.y = (fl + fr + rl + rr) / 4 - rise * (FRONT_AXLE + REAR_AXLE) / 2;
  out.pitch = Math.asin(Math.max(-0.4, Math.min(0.4, rise)));
  out.bank = Math.asin(Math.max(-0.4, Math.min(0.4, tilt)));
  out.warp = (fl - fr - rl + rr) / 4;
  return out;
}

export class TrackSpline {
  /** `slowly`: leaves the long calculation to whoever runs `this.steps` to the end, a little at a time. */
  constructor(trackDef, slowly = false) {
    if (!trackDef || !Array.isArray(trackDef.samples) || trackDef.samples.length < 16) {
      throw new Error('TrackSpline requires a loaded trackDef with samples[]');
    }
    this.def = trackDef;
    this.id = trackDef.id || 'interlagos';
    this.name = trackDef.name || 'Autódromo José Carlos Pace';
    this.shortName = trackDef.shortName || this.id.toUpperCase();
    this.gpName = trackDef.gpName || 'GRAND PRIX';
    this.subtitle = trackDef.subtitle || '';
    this.country = trackDef.country || '';
    this.location = trackDef.location || '';
    this.direction = trackDef.direction || 'CCW';
    this.turns = trackDef.turns || 15;
    this.elevationDeltaM = trackDef.elevationDeltaM || 0;
    this.defaultTeleportS = trackDef.defaultTeleportS ?? 0;

    this.raw = trackDef.samples;
    this.corners = trackDef.corners || [];
    this.sectors = trackDef.sectors || [];
    this.drsZones = trackDef.drsZones || [];
    this.kerbs = trackDef.kerbs || [];
    this.gravel = trackDef.gravel || [];
    this.brakingZones = trackDef.brakingZones || [];
    this.grandstands = trackDef.grandstands || [];
    this.bridges = trackDef.bridges || [];
    this.tvCameras = trackDef.tvCameras || [];
    this.pitConfig = trackDef.pitConfig || INTERLAGOS_PIT_CONFIG;
    this.theme = trackDef.theme || {};

    this.count = this.raw.length;
    this.points = [];
    this.sValues = [];
    this.tangents = [];
    this.rights = [];
    this.ups = [];
    this.curvatures = []; // signed: negative = LEFT turn, positive = RIGHT turn
    this.pitchRates = []; // d(dy/ds)/ds for crest/dip vertical g-force
    this.racingLineOffset = []; // meters from center (- left, + right)

    this.steps = this._build();
    if (!slowly) for (const _ of this.steps);
  }

  *_build() {
    const n = this.count;
    let accum = 0;
    for (let i = 0; i < n; i++) {
      const [x, y, z, bank, hw] = this.raw[i];
      this.points.push({ x, y, z, bank, hw });
      this.sValues.push(accum);
      const next = this.raw[(i + 1) % n];
      accum += Math.hypot(next[0] - x, next[2] - z);
    }
    this.totalLength = accum;

    for (let i = 0; i < n; i++) {
      const prev = this.points[(i - 1 + n) % n];
      const curr = this.points[i];
      const next = this.points[(i + 1) % n];

      const tx = next.x - prev.x;
      const ty = next.y - prev.y;
      const tz = next.z - prev.z;
      const tLen = Math.hypot(tx, ty, tz) || 1;
      const fx = tx / tLen, fy = ty / tLen, fz = tz / tLen;

      // Flat horizontal right vector: cross(tangent, worldUp(0,1,0)) = (-fz, 0, fx)
      const hLen = Math.hypot(fx, fz) || 1;
      const frx = -fz / hLen;
      const frz = fx / hLen;
      // flatUp = cross(flatRight, tangent)
      const fux = -frz * fy;
      const fuy = frz * fx - frx * fz;
      const fuz = frx * fy;
      const fuLen = Math.hypot(fux, fuy, fuz) || 1;

      // Apply road banking (positive bank lifts RIGHT side up, lowering LEFT inside)
      const c = Math.cos(curr.bank);
      const s = Math.sin(curr.bank);
      let rx = frx * c + (fux / fuLen) * s;
      let ry = (fuy / fuLen) * s;
      let rz = frz * c + (fuz / fuLen) * s;
      const rLen = Math.hypot(rx, ry, rz) || 1;
      rx /= rLen; ry /= rLen; rz /= rLen;

      // Orthogonal up = cross(right, tangent)
      let ux = ry * fz - rz * fy;
      let uy = rz * fx - rx * fz;
      let uz = rx * fy - ry * fx;
      const uLen = Math.hypot(ux, uy, uz) || 1;
      ux /= uLen; uy /= uLen; uz /= uLen;

      this.tangents.push({ x: fx, y: fy, z: fz });
      this.rights.push({ x: rx, y: ry, z: rz });
      this.ups.push({ x: ux, y: uy, z: uz });

      // Horizontal signed curvature (negative = left turn, positive = right turn)
      const v1x = curr.x - prev.x;
      const v1z = curr.z - prev.z;
      const v2x = next.x - curr.x;
      const v2z = next.z - curr.z;
      const l1 = Math.hypot(v1x, v1z) || 1;
      const l2 = Math.hypot(v2x, v2z) || 1;
      const cross = (v1x * v2z - v1z * v2x) / (l1 * l2);
      const ds = 0.5 * (l1 + l2);
      this.curvatures.push(cross / ds);

      // Vertical curvature (crest < 0 unloads car, dip > 0 compresses car)
      const slope1 = (curr.y - prev.y) / l1;
      const slope2 = (next.y - curr.y) / l2;
      this.pitchRates.push((slope2 - slope1) / ds);
    }

    // Compute TRUE 4th-Order Minimum-Curvature Optimal Racing Line via multi-stride biharmonic relaxation!
    // Minimizes sum ||P_{i+1} - 2*P_i + P_{i-1}||^2 (bending energy / curvature^2) inside track margins.
    // Produces authentic F1 outside-braking -> late inside-apex -> wide outside-exit across all 15 Interlagos turns!
    const lat = new Float64Array(n);
    const px = new Float64Array(n), pz = new Float64Array(n);
    const rx = new Float64Array(n), rz = new Float64Array(n);
    const limL = new Float64Array(n), limR = new Float64Array(n);
    const lineCfg = this.def.racingLine || null; // optional per-track line settings (tight street circuits)
    for (let i = 0; i < n; i++) {
      px[i] = this.points[i].x;
      pz[i] = this.points[i].z;
      rx[i] = this.rights[i].x;
      rz[i] = this.rights[i].z;
      const si = this.sValues[i];
      // Kiss painted green-yellow-white apex kerbs closely (1.30m margin where kerbs exist, 1.56m on bare wall edges!)
      const mL = this.hasKerbAt(si, -1) ? lineCfg?.kerbMargin ?? 1.30 : lineCfg?.edgeMargin ?? 1.56;
      const mR = this.hasKerbAt(si,  1) ? lineCfg?.kerbMargin ?? 1.30 : lineCfg?.edgeMargin ?? 1.56;
      limL[i] = Math.max(2.2, this.points[i].hw - mL);
      limR[i] = Math.max(2.2, this.points[i].hw - mR);
    }

    const wLen = 0.004; // tiny 2nd-order tension prevents oscillation on long straights
    for (const [stride, iters, omega] of [
      [8, 220, 0.45],
      [4, 280, 0.45],
      [2, 360, 0.45],
      [1, 750, 0.42],
    ]) {
      for (let it = 0; it < iters; it++) {
        if (it % 40 === 0) yield;
        for (let i = 0; i < n; i++) {
          const im2 = (i - 2 * stride + 4 * n) % n;
          const im1 = (i - stride + 4 * n) % n;
          const ip1 = (i + stride) % n;
          const ip2 = (i + 2 * stride) % n;

          const xM2 = px[im2] + rx[im2] * lat[im2], zM2 = pz[im2] + rz[im2] * lat[im2];
          const xM1 = px[im1] + rx[im1] * lat[im1], zM1 = pz[im1] + rz[im1] * lat[im1];
          const xP1 = px[ip1] + rx[ip1] * lat[ip1], zP1 = pz[ip1] + rz[ip1] * lat[ip1];
          const xP2 = px[ip2] + rx[ip2] * lat[ip2], zP2 = pz[ip2] + rz[ip2] * lat[ip2];

          const bx = (4 * (xM1 + xP1) - (xM2 + xP2)) / 6;
          const bz = (4 * (zM1 + zP1) - (zM2 + zP2)) / 6;
          const lx = 0.5 * (xM1 + xP1);
          const lz = 0.5 * (zM1 + zP1);
          const tx = bx * (1 - wLen) + lx * wLen;
          const tz = bz * (1 - wLen) + lz * wLen;

          const cx = px[i] + rx[i] * lat[i];
          const cz = pz[i] + rz[i] * lat[i];
          const pull = (tx - cx) * rx[i] + (tz - cz) * rz[i];
          let v = lat[i] + pull * omega;
          if (v > limR[i]) v = limR[i];
          else if (v < -limL[i]) v = -limL[i];
          lat[i] = v;
        }
      }
    }

    // The passes above bend-smooth per sample, not per metre. Round a hairpin the samples bunch up on the inside, so
    // that makes hugging the apex look free and the line ends up far too tight. This refines it in real metres.
    if (lineCfg?.perMetre) yield* refineLinePerMetre(lat, px, pz, rx, rz, limL, limR, lineCfg.passes ?? 900);

    // Gentle 2-pass polish filter for C2-continuous steering transitions
    let cur = Array.from(lat);
    for (let p = 0; p < 2; p++) {
      const nxt = new Array(n);
      for (let i = 0; i < n; i++) {
        nxt[i] = 0.25 * cur[(i - 1 + n) % n] + 0.5 * cur[i] + 0.25 * cur[(i + 1) % n];
      }
      cur = nxt;
    }
    this.racingLineOffset = cur;

    // Bounding box for terrain & minimap
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of this.points) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    this.bounds = { minX, maxX, minZ, maxZ };
  }

  sampleAtS(sInput, out = null) {
    const s = wrapS(sInput, this.totalLength);
    const n = this.count;
    // Uniform spacing makes O(1) index estimate super fast
    let idx = Math.floor((s / this.totalLength) * n) % n;
    while (idx < n - 1 && this.sValues[idx + 1] < s) idx++;
    while (idx > 0 && this.sValues[idx] > s) idx--;

    const nextIdx = (idx + 1) % n;
    const s0 = this.sValues[idx];
    const s1 = nextIdx === 0 ? this.totalLength : this.sValues[nextIdx];
    const t = Math.max(0, Math.min(1, (s - s0) / Math.max(1e-5, s1 - s0)));

    const p0 = this.points[idx];
    const p1 = this.points[nextIdx];
    const f0 = this.tangents[idx];
    const f1 = this.tangents[nextIdx];
    const r0 = this.rights[idx];
    const r1 = this.rights[nextIdx];
    const u0 = this.ups[idx];
    const u1 = this.ups[nextIdx];

    const res = out || {
      s: 0,
      x: 0, y: 0, z: 0,
      fx: 0, fy: 0, fz: 1,
      rx: -1, ry: 0, rz: 0,
      ux: 0, uy: 1, uz: 0,
      bank: 0,
      hw: 7.2,
      curvature: 0,
      pitchRate: 0,
      racingLine: 0,
    };

    res.s = s;
    res.x = p0.x + (p1.x - p0.x) * t;
    res.y = p0.y + (p1.y - p0.y) * t;
    res.z = p0.z + (p1.z - p0.z) * t;

    let fx = f0.x + (f1.x - f0.x) * t;
    let fy = f0.y + (f1.y - f0.y) * t;
    let fz = f0.z + (f1.z - f0.z) * t;
    const fl = Math.hypot(fx, fy, fz) || 1;
    res.fx = fx / fl; res.fy = fy / fl; res.fz = fz / fl;

    let rx = r0.x + (r1.x - r0.x) * t;
    let ry = r0.y + (r1.y - r0.y) * t;
    let rz = r0.z + (r1.z - r0.z) * t;
    const rl = Math.hypot(rx, ry, rz) || 1;
    res.rx = rx / rl; res.ry = ry / rl; res.rz = rz / rl;

    let ux = u0.x + (u1.x - u0.x) * t;
    let uy = u0.y + (u1.y - u0.y) * t;
    let uz = u0.z + (u1.z - u0.z) * t;
    const ul = Math.hypot(ux, uy, uz) || 1;
    res.ux = ux / ul; res.uy = uy / ul; res.uz = uz / ul;

    res.bank = p0.bank + (p1.bank - p0.bank) * t;
    res.hw = p0.hw + (p1.hw - p0.hw) * t;
    res.curvature = this.curvatures[idx] + (this.curvatures[nextIdx] - this.curvatures[idx]) * t;
    res.pitchRate = this.pitchRates[idx] + (this.pitchRates[nextIdx] - this.pitchRates[idx]) * t;
    res.racingLine = this.racingLineOffset[idx] + (this.racingLineOffset[nextIdx] - this.racingLineOffset[idx]) * t;
    return res;
  }

  /** C1-continuous cubic Catmull-Rom spline query with analytical tangent/right/up frame — eliminates 10m polygon kinks! */
  sampleSmoothAtS(sInput) {
    const s = wrapS(sInput, this.totalLength);
    const n = this.count;
    let idx = Math.floor((s / this.totalLength) * n) % n;
    while (idx < n - 1 && this.sValues[idx + 1] < s) idx++;
    while (idx > 0 && this.sValues[idx] > s) idx--;

    const i0 = (idx - 1 + n) % n;
    const i1 = idx;
    const i2 = (idx + 1) % n;
    const i3 = (idx + 2) % n;

    const s1 = this.sValues[i1];
    const s2 = i2 === 0 ? this.totalLength : this.sValues[i2];
    const t = Math.max(0, Math.min(1, (s - s1) / Math.max(1e-5, s2 - s1)));
    const t2 = t * t;
    const t3 = t2 * t;
    const cr = (v0, v1, v2, v3) =>
      0.5 * (2 * v1 + (-v0 + v2) * t + (2 * v0 - 5 * v1 + 4 * v2 - v3) * t2 + (-v0 + 3 * v1 - 3 * v2 + v3) * t3);
    const dcr = (v0, v1, v2, v3) =>
      0.5 * ((-v0 + v2) + 2 * (2 * v0 - 5 * v1 + 4 * v2 - v3) * t + 3 * (-v0 + 3 * v1 - 3 * v2 + v3) * t2);

    const p0 = this.points[i0], p1 = this.points[i1], p2 = this.points[i2], p3 = this.points[i3];

    let fx = dcr(p0.x, p1.x, p2.x, p3.x);
    let fy = dcr(p0.y, p1.y, p2.y, p3.y);
    let fz = dcr(p0.z, p1.z, p2.z, p3.z);
    const fl = Math.hypot(fx, fy, fz) || 1;
    fx /= fl; fy /= fl; fz /= fl;

    // Flat horizontal right = normalize(cross(tangent, worldUp)) = normalize((-fz, 0, fx))
    const hLen = Math.hypot(fx, fz) || 1;
    const frx = -fz / hLen;
    const frz = fx / hLen;
    // flatUp = cross(flatRight, tangent)
    const fux = -frz * fy;
    const fuy = frz * fx - frx * fz;
    const fuz = frx * fy;
    const ful = Math.hypot(fux, fuy, fuz) || 1;

    const bank = cr(p0.bank, p1.bank, p2.bank, p3.bank);
    const cb = Math.cos(bank);
    const sb = Math.sin(bank);
    let rx = frx * cb + (fux / ful) * sb;
    let ry = (fuy / ful) * sb;
    let rz = frz * cb + (fuz / ful) * sb;
    const rl = Math.hypot(rx, ry, rz) || 1;
    rx /= rl; ry /= rl; rz /= rl;

    // Orthogonal up = cross(right, tangent)
    let ux = ry * fz - rz * fy;
    let uy = rz * fx - rx * fz;
    let uz = rx * fy - ry * fx;
    const ul = Math.hypot(ux, uy, uz) || 1;
    ux /= ul; uy /= ul; uz /= ul;

    return {
      s,
      x: cr(p0.x, p1.x, p2.x, p3.x),
      y: cr(p0.y, p1.y, p2.y, p3.y),
      z: cr(p0.z, p1.z, p2.z, p3.z),
      fx, fy: Math.max(-0.35, Math.min(0.35, fy)), fz,
      rx, ry, rz,
      ux, uy, uz,
      bank,
      hw: cr(p0.hw, p1.hw, p2.hw, p3.hw),
      curvature: cr(this.curvatures[i0], this.curvatures[i1], this.curvatures[i2], this.curvatures[i3]),
      pitchRate: cr(this.pitchRates[i0], this.pitchRates[i1], this.pitchRates[i2], this.pitchRates[i3]),
      racingLine: cr(
        this.racingLineOffset[i0],
        this.racingLineOffset[i1],
        this.racingLineOffset[i2],
        this.racingLineOffset[i3]
      ),
    };
  }

  /** Project world (x, z) onto nearest centerline point; uses hintS for O(1) local search */
  projectPoint(x, z, hintS = null) {
    const n = this.count;
    let bestIdx = 0;
    let bestDistSq = Infinity;

    if (hintS !== null && Number.isFinite(hintS)) {
      const center = Math.floor((wrapS(hintS, this.totalLength) / this.totalLength) * n) % n;
      for (let d = -18; d <= 18; d++) {
        const i = (center + d + n) % n;
        const p = this.points[i];
        const dx = x - p.x;
        const dz = z - p.z;
        const dsq = dx * dx + dz * dz;
        if (dsq < bestDistSq) {
          bestDistSq = dsq;
          bestIdx = i;
        }
      }
    }

    // Fallback full scan if far from hint (e.g. after teleport or huge spin)
    if (bestDistSq > 1600) {
      bestDistSq = Infinity;
      for (let i = 0; i < n; i++) {
        const p = this.points[i];
        const dx = x - p.x;
        const dz = z - p.z;
        const dsq = dx * dx + dz * dz;
        if (dsq < bestDistSq) {
          bestDistSq = dsq;
          bestIdx = i;
        }
      }
    }

    // Refine along bestIdx -> bestIdx+1 and bestIdx-1 -> bestIdx
    const prevIdx = (bestIdx - 1 + n) % n;
    const nextIdx = (bestIdx + 1) % n;
    let bestS = this.sValues[bestIdx];
    let minSegD = Infinity;

    for (const [iA, iB] of [[prevIdx, bestIdx], [bestIdx, nextIdx]]) {
      const a = this.points[iA];
      const b = this.points[iB];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const lenSq = abx * abx + abz * abz || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.z) * abz) / lenSq));
      const px = a.x + abx * t;
      const pz = a.z + abz * t;
      const dsq = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (dsq < minSegD) {
        minSegD = dsq;
        const sA = this.sValues[iA];
        const sB = iB === 0 ? this.totalLength : this.sValues[iB];
        bestS = wrapS(sA + (sB - sA) * t, this.totalLength);
      }
    }

    // Refine onto the exact C1 cubic Catmull-Rom curve so physics kerbs & white lines align <1mm with visuals!
    let sample = this.sampleSmoothAtS(bestS);
    for (let it = 0; it < 2; it++) {
      const ex = x - sample.x;
      const ez = z - sample.z;
      const horizSq = Math.max(0.25, sample.fx * sample.fx + sample.fz * sample.fz);
      const stepS = Math.max(-4.0, Math.min(4.0, (ex * sample.fx + ez * sample.fz) / horizSq));
      bestS = wrapS(bestS + stepS, this.totalLength);
      sample = this.sampleSmoothAtS(bestS);
    }
    const dx = x - sample.x;
    const dz = z - sample.z;
    // Signed lateral distance: negative = LEFT (inside CCW), positive = RIGHT (outside CCW)
    const lat = dx * sample.rx + dz * sample.rz;
    const groundY = sample.y + lat * sample.ry;

    return { sample, s: bestS, lat, groundY };
  }

  hasKerbAt(s, side) {
    const kerbs = this.kerbs;
    for (let i = 0; i < kerbs.length; i++) {
      const k = kerbs[i];
      if (k.side === side && inRangePeriodic(s, k.start, k.end, this.totalLength)) {
        return k;
      }
    }
    return null;
  }

  /** The wide run-off zone at this spot, if any: a gravel bed, or painted asphalt when the zone has `paint`. */
  runoffZoneAt(s, side, absOverEdge) {
    const gravel = this.gravel;
    for (let i = 0; i < gravel.length; i++) {
      const g = gravel[i];
      if (
        g.side === side &&
        inRangePeriodic(s, g.start, g.end, this.totalLength) &&
        absOverEdge >= g.offset &&
        absOverEdge <= g.offset + g.width
      ) {
        return g;
      }
    }
    return null;
  }

  /** True wherever a wide run-off zone lies (gravel or painted asphalt): the barriers stand further back there. */
  hasGravelAt(s, side, absOverEdge) {
    return this.runoffZoneAt(s, side, absOverEdge) !== null;
  }

  /** Resolve effective FIA kerb profile (type + optional per-zone height override in meters). */
  getKerbProfile(kerb = null) {
    const type = kerb?.type && KERB_PROFILES[kerb.type] ? kerb.type : 'standard';
    const base = KERB_PROFILES[type];
    const peakH = typeof kerb?.height === 'number' && Number.isFinite(kerb.height)
      ? Math.max(0.004, Math.min(0.125, kerb.height))
      : base.peakH;
    return {
      type,
      peakH,
      innerRatio: base.innerRatio,
      toothM: kerb?.toothM ?? base.toothM,
      rippleAmp: base.rippleAmp * (peakH / base.peakH),
      grip: kerb?.grip ?? base.grip,
      drag: kerb?.drag ?? base.drag,
      rumbleBase: base.rumbleBase,
      rumbleVar: base.rumbleVar,
    };
  }

  /** Single-source-of-truth kerb cross-section heights [hInner, hOuter] for longitudinal frac in [0,1]. */
  getKerbHeights(frac, kerb = null) {
    const f = Math.max(0, Math.min(1, frac));
    const prof = this.getKerbProfile(kerb);
    if (prof.type === 'painted') {
      // Flush anti-slip painted apron: virtually flat 4-8mm paint coat (zero step-up!)
      return [0.004, prof.peakH];
    }
    const taper =
      Math.sin(Math.min(1, f * 6) * Math.PI * 0.5) *
      Math.sin(Math.min(1, (1 - f) * 6) * Math.PI * 0.5);
    const minLip = Math.min(0.007, prof.peakH * 0.22);
    const innerPeak = Math.max(minLip, prof.peakH * prof.innerRatio);
    const hInner = minLip + (innerPeak - minLip) * taper;
    const hOuter = minLip * 1.35 + (prof.peakH - minLip * 1.35) * taper;
    return [hInner, hOuter];
  }

  /**
   * Exact vertical height above the banked asphalt plane at (s, lat) matching the 3D kerb ribbon mesh (<1mm).
   * Optional footprintHalfW (>0) returns the peak height under a tire contact patch (0.17m) or floor plank (0.44m).
   */
  getKerbHeightAt(s, lat, hw, footprintHalfW = 0) {
    const side = lat < 0 ? -1 : 1;
    const absLat = Math.abs(lat);
    const innerEdge = hw - 0.12;
    if (absLat + footprintHalfW < innerEdge) return 0;

    const k = this.hasKerbAt(s, side);
    if (!k) return 0;

    const outerEdge = hw + k.width;
    if (absLat - footprintHalfW > outerEdge) return 0;

    const total = this.totalLength;
    const len = k.end >= k.start ? k.end - k.start : k.end + total - k.start;
    if (len <= 0) return 0;
    const dist = s >= k.start ? s - k.start : s + total - k.start;
    const frac = Math.max(0, Math.min(1, dist / len));
    const [hInner, hOuter] = this.getKerbHeights(frac, k);

    // Sample the highest point of the ascending ramp covered by the tire/wheel/plank footprint
    const sampleAbs = Math.min(outerEdge, Math.max(innerEdge, absLat + footprintHalfW));
    const u = Math.max(0, Math.min(1, (sampleAbs - innerEdge) / (k.width + 0.12)));
    // Slight smooth falloff right off the back outer edge so leaving the kerb doesn't step sharply
    let backFade = 1;
    if (absLat > outerEdge && footprintHalfW > 0) {
      backFade = Math.max(0, 1 - (absLat - outerEdge) / footprintHalfW);
    }
    return (hInner + (hOuter - hInner) * u) * backFade;
  }

  /**
   * Exact road height under (x, z), given what projectPoint found there. On the inside of a very tight bend
   * projectPoint stops short (up to 0.7 m along the lap), which on a steep hill is centimetres of height.
   */
  exactGroundY(x, z, proj) {
    let { s, lat, sample } = proj;
    if (sample.curvature * lat < 0.12) return proj.groundY;
    for (let i = 0; i < 8; i++) {
      const along = (x - sample.x) * sample.fx + (z - sample.z) * sample.fz;
      if (Math.abs(along) < 0.002) break;
      // A step along the road's middle covers less ground on the inside of the bend, so more of it is needed
      const step = along / Math.max(0.2, 1 - sample.curvature * lat);
      s += Math.max(-1, Math.min(1, step));
      sample = this.sampleSmoothAtS(wrapS(s, this.totalLength));
      lat = (x - sample.x) * sample.rx + (z - sample.z) * sample.rz;
    }
    return sample.y + lat * sample.ry;
  }

  /**
   * How a car standing at (x, z) and pointing along `yaw` sits on the road: the plane through the ground under its
   * four wheels. Using the slope at the middle of the road instead buries a wheel wherever the road climbs round a
   * tight corner, because the inside of the corner is much steeper than the middle.
   * Returns height, nose-up pitch, right-side-up bank, and `warp`: how far the ground at one diagonal pair of wheels
   * (front left, rear right) is above that plane; it is the same amount below it at the other pair.
   */
  seatCar(x, z, yaw, hintS, out = {}) {
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const at = (lx, lz) => {
      const px = x + fx * lx - fz * lz;
      const pz = z + fz * lx + fx * lz;
      return this.exactGroundY(px, pz, this.projectPoint(px, pz, hintS));
    };
    return seatOnWheels(
      at(FRONT_AXLE, -HALF_TRACK), at(FRONT_AXLE, HALF_TRACK), at(REAR_AXLE, -HALF_TRACK), at(REAR_AXLE, HALF_TRACK), out
    );
  }

  /** Returns surface type, grip multiplier, rolling drag multiplier, kerb metadata, and vertical bump height */
  queryWheelSurface(x, z, hintS) {
    const proj = this.projectPoint(x, z, hintS);
    const { sample, s, lat } = proj;
    const hw = sample.hw;
    const absLat = Math.abs(lat);
    const side = lat < 0 ? -1 : 1;

    // Barrier lateral limit (keeps car inside circuit corridor — supports gravel on both sides!)
    const leftBarrier = -(hw + (this.hasGravelAt(s, -1, 8.0) && this.id !== 'interlagos' ? 21.5 : 12.5));
    const rightBarrier = hw + (this.hasGravelAt(s, 1, 8.0) ? 21.5 : 13.5);
    const nearKerb = absLat + 0.17 >= hw - 0.12 ? this.hasKerbAt(s, side) : null;
    const nearProf = nearKerb ? this.getKerbProfile(nearKerb) : null;
    const kerbH = nearKerb ? this.getKerbHeightAt(s, lat, hw, 0.17) : 0;
    const lipRumble = kerbH > 0.005 && nearProf ? Math.min(0.42, (kerbH / 0.052) * nearProf.rumbleBase * 0.55) : 0;

    if (absLat <= hw) {
      const distFromLine = Math.abs(lat - sample.racingLine);
      if (distFromLine < 2.2) {
        return {
          ...proj,
          surface: SURFACE.RACING_LINE,
          grip: 1.03,
          drag: 1.0,
          bumpY: kerbH,
          rumble: lipRumble,
          kerbType: nearProf && kerbH > 0.005 ? nearProf.type : null,
          kerbHeight: kerbH,
          kerbToothM: nearProf ? nearProf.toothM : 0.85,
          leftBarrier,
          rightBarrier,
        };
      }
      // Subtle marbles near very outside edge off-line
      const nearEdge = absLat > hw - 1.0 ? 0.96 : 1.0;
      return {
        ...proj,
        surface: SURFACE.ASPHALT,
        grip: nearEdge,
        drag: 1.0,
        bumpY: kerbH,
        rumble: lipRumble,
        kerbType: nearProf && kerbH > 0.005 ? nearProf.type : null,
        kerbHeight: kerbH,
        kerbToothM: nearProf ? nearProf.toothM : 0.85,
        leftBarrier,
        rightBarrier,
      };
    }

    // Continuous paved pit entry, garage apron, fast lane, box stalls & exit chute asphalt!
    // Prevents grass/kerb rumble, drag & false off-track flags when entering or exiting the pits manually.
    const pitCfg = this.pitConfig || INTERLAGOS_PIT_CONFIG;
    if (isInPitWrapSpan(s, pitCfg.ribbonStartS - 2, pitCfg.exitRibbonEndS + 2)) {
      const [pLeft, pRight] = getPitAsphaltEdges(sample, s, pitCfg);
      if (lat >= pLeft - 0.25 && lat <= pRight + 0.25) {
        return {
          ...proj,
          surface: SURFACE.ASPHALT,
          grip: 0.99,
          drag: 1.0,
          bumpY: 0,
          rumble: 0,
          kerbType: null,
          kerbHeight: 0,
          kerbToothM: 0.85,
          leftBarrier,
          rightBarrier,
        };
      }
    }

    const over = absLat - hw;
    const kerb = nearKerb || this.hasKerbAt(s, side);
    if (kerb && over <= kerb.width) {
      const prof = nearProf || this.getKerbProfile(kerb);
      // Exact visual ramp height + upward-only sawtooth ripple spaced by kerb's real tooth pitch!
      const saw = Math.sin((s / prof.toothM) * Math.PI * 2);
      const depthFrac = Math.max(0.25, Math.min(1, (over + 0.12) / (kerb.width + 0.12)));
      const lift = kerbH + Math.max(0, saw) * prof.rippleAmp * (0.55 + 0.45 * depthFrac);
      // Rumble scales smoothly with how deep up the ramp the tire rides AND the kerb's real height!
      const rampScale = prof.type === 'painted' ? 1.0 : (0.62 + 0.38 * depthFrac);
      const rumble = (prof.rumbleBase + prof.rumbleVar * Math.abs(saw)) * rampScale;
      return {
        ...proj,
        surface: SURFACE.KERB,
        grip: prof.grip,
        drag: prof.drag,
        bumpY: lift,
        rumble,
        kerbType: prof.type,
        kerbHeight: prof.peakH,
        kerbToothM: prof.toothM,
        leftBarrier,
        rightBarrier,
      };
    }

    // Monaco open Nouvelle Chicane paved harbor esplanade (smooth tarmac between straight outer walls!)
    if (isInMonacoOpenChicane(this, s)) {
      const ev = evaluateMonacoChicaneWalls(this, x, z, 0.05);
      if (ev && ev.inside) {
        return {
          ...proj,
          surface: SURFACE.RUNOFF,
          grip: 0.90,
          drag: 1.04,
          bumpY: kerbH > 0 ? kerbH : -0.01,
          rumble: kerbH > 0 ? 0.25 : 0.04,
          leftBarrier,
          rightBarrier,
        };
      }
    }

    // Monza open Variante del Rettifilo (T1-T2) straight-on paved asphalt escape road & painted aprons!
    if (isInMonzaOpenChicane(this, s)) {
      const ev = evaluateMonzaChicaneWalls(this, x, z, 0.05);
      if (ev && ev.inside && isOnMonzaEscapeOrPavedApron(this, x, z, s, lat, hw)) {
        return {
          ...proj,
          surface: SURFACE.RUNOFF,
          grip: 0.90,
          drag: 1.04,
          bumpY: kerbH > 0 ? kerbH : 0,
          rumble: kerbH > 0 ? 0.25 : 0.03,
          leftBarrier,
          rightBarrier,
        };
      }
    }

    // How far the paved strip beside the white line reaches: most circuits have a painted apron, old Monza has grass
    if (over <= (this.def.pavedVerge ?? 4.2)) {
      return {
        ...proj,
        surface: SURFACE.RUNOFF,
        grip: 0.83,
        drag: 1.25,
        bumpY: kerbH > 0 ? kerbH : -0.01,
        rumble: kerbH > 0 ? 0.28 : 0.12,
        leftBarrier,
        rightBarrier,
      };
    }

    const zone = this.runoffZoneAt(s, side, over);
    if (zone && zone.paint) {
      // Painted asphalt run-off: it holds a car nearly as well as the road, and scrubs a little speed
      return {
        ...proj,
        surface: SURFACE.RUNOFF,
        grip: 0.86,
        drag: 1.15,
        bumpY: -0.01,
        rumble: 0.10,
        leftBarrier,
        rightBarrier,
      };
    }
    if (zone) {
      const ripple = 0.028 * Math.sin(s * 3.1 + lat * 4.7);
      return {
        ...proj,
        surface: SURFACE.GRAVEL,
        grip: SOFT_GROUND.GRAVEL.grip,
        drag: 1.0,
        sink: SOFT_GROUND.GRAVEL,
        bumpY: -0.03 + ripple,
        rumble: 0.85,
        leftBarrier,
        rightBarrier,
      };
    }

    const grassBump = 0.025 * Math.sin(s * 1.9) * Math.cos(lat * 2.3);
    return {
      ...proj,
      surface: SURFACE.GRASS,
      grip: SOFT_GROUND.GRASS.grip,
      drag: 1.0,
      sink: SOFT_GROUND.GRASS,
      bumpY: -0.03 + grassBump,
      rumble: 0.45,
      leftBarrier,
      rightBarrier,
    };
  }

  getCornerAtS(sInput) {
    const s = wrapS(sInput, this.totalLength);
    for (const c of this.corners) {
      if (s >= c.start && s <= c.end) return c;
    }
    if (typeof this.theme?.straightFallback === 'function') {
      return this.theme.straightFallback(s);
    }
    return { id: 'SECTOR', name: this.shortName, dir: 'S', gear: 6, speed: 240, note: 'Flow smoothly — set up the next apex' };
  }

  isInDrsZone(sInput) {
    const s = wrapS(sInput, this.totalLength);
    for (const z of this.drsZones) {
      // Zones that run across the start/finish line are written with start > end (e.g. Monza 5220 -> 550)
      if (z.start <= z.end ? (s >= z.start && s <= z.end) : (s >= z.start || s <= z.end)) return true;
    }
    return false;
  }

  /** Metres left in the active aero zone that `sInput` lies in, or 0 outside one. */
  drsZoneRemaining(sInput) {
    const s = wrapS(sInput, this.totalLength);
    for (const z of this.drsZones) {
      if (z.start <= z.end ? (s >= z.start && s <= z.end) : (s >= z.start || s <= z.end)) return wrapS(z.end - s, this.totalLength);
    }
    return 0;
  }

  /** Compute an ambient bowl elevation strictly carved BELOW every nearby track, runoff & pit footprint */
  sampleTerrainElevation(x, z) {
    let wSum = 0;
    let ySum = 0;
    let minD2 = Infinity;
    let nearestY = 20;
    let lowestNearY = Infinity;
    let pitMinD2 = Infinity;
    let pitLowestY = Infinity;
    const pCfg = this.pitConfig || INTERLAGOS_PIT_CONFIG;
    const pitSide = pCfg.side ?? -1;
    const pitSpanStart = pCfg.ribbonStartS ?? 4060;
    const pitSpanEnd = (pCfg.limitEndS ?? 222) + 65;

    for (let i = 0; i < this.count; i++) {
      const p = this.points[i];
      const dx = x - p.x;
      const dz = z - p.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD2) {
        minD2 = d2;
        nearestY = p.y;
      }
      // Track lowest asphalt elevation within 62m so tight S-curves never bridge across slopes!
      if (d2 < 62 * 62 && p.y < lowestNearY) {
        lowestNearY = p.y;
      }
      // Pit lane & Pit Complex corridor (both left -1 and right +1 pit sides!)
      const s = this.sValues[i];
      if (isInPitWrapSpan(s, pitSpanStart, pitSpanEnd)) {
        const r = this.rights[i];
        const px = p.x + r.x * (pitSide * 22);
        const pz = p.z + r.z * (pitSide * 22);
        const pd2 = (x - px) * (x - px) + (z - pz) * (z - pz);
        if (pd2 < pitMinD2) pitMinD2 = pd2;
        if (pd2 < 48 * 48 && p.y < pitLowestY) pitLowestY = p.y;
      }

      if (i % 2 === 0) {
        const w = 1 / (d2 + 1600);
        wSum += w;
        ySum += w * p.y;
      }
    }

    const minD = Math.sqrt(minD2);
    const smooth = (edge0, edge1, v) => {
      const t = Math.max(0, Math.min(1, (v - edge0) / (edge1 - edge0)));
      return t * t * (3 - 2 * t);
    };

    const blend = smooth(32, 115, minD);
    let base = nearestY * (1 - blend) + (ySum / wSum) * blend;

    // Gentle multi-octave rolling hills well outside the circuit corridor
    const hills =
      blend *
      (Math.sin(x * 0.0068 + 0.6) * Math.cos(z * 0.0062 - 0.3) * 11.0 +
        Math.sin((x * 0.7 - z * 0.6) * 0.0045) * 7.5 +
        Math.cos(x * 0.015 + z * 0.013) * 2.4);

    let y = base + hills;
    const scenery = this.theme?.scenery || 'interlagos';
    const land = this.def.terrain;
    if (land) {
      // A circuit with surveyed ground (`terrain` in its TRACK_DEF: a square grid of heights): the land is the real
      // valley, eased into the road's own height close to it.
      const gx = Math.max(0, Math.min(land.n - 1.001, (x - land.x0) / land.step));
      const gz = Math.max(0, Math.min(land.n - 1.001, (z - land.z0) / land.step));
      const ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz;
      const h = land.heights, o = iz * land.n + ix;
      const ground = (h[o] * (1 - fx) + h[o + 1] * fx) * (1 - fz) + (h[o + land.n] * (1 - fx) + h[o + land.n + 1] * fx) * fz;
      // outside the surveyed square the last height carries on, with the gentle made-up hills on top
      const outside = Math.max(land.x0 - x, x - (land.x0 + (land.n - 1) * land.step), land.z0 - z, z - (land.z0 + (land.n - 1) * land.step), 0);
      y = nearestY * (1 - blend) + ground * blend + hills * 0.5 * smooth(0, 400, outside);
    } else if (scenery === 'silverstone') {
      // Open Northamptonshire WWII airfield plain — gentler rolling English pasture outside the perimeter
      y = base + hills * 0.42;
    } else if (scenery === 'monza') {
      // Flat Lombardy Po Valley Royal Park terrain surrounding Parco di Monza
      y = base + hills * 0.28;
    } else if (scenery === 'monaco') {
      // Dramatic Riviera sea-to-cliff topography: Port Hercule & Mediterranean Sea depressed under water (y = 2.6m),
      // while the Alpes-Maritimes / Monte-Carlo hillside rises steeply to the North & West!
      const isHarborEast = x > -255 && z > -15;
      const isOpenSeaEast = x > 380 && z > -510;
      const isOpenSeaSouth = z > 515 && x > -340;
      const isTunnelSeaDiag = z > -465 && (x + z) > 42;
      const trackSafeSea = smooth(15, 34, minD);
      if (isHarborEast || isOpenSeaEast || isOpenSeaSouth || isTunnelSeaDiag) {
        const seaMask = Math.max(
          isHarborEast ? smooth(-255, -210, x) * smooth(-15, 25, z) : 0,
          isOpenSeaEast ? smooth(380, 425, x) : 0,
          isOpenSeaSouth ? smooth(515, 565, z) : 0,
          isTunnelSeaDiag ? smooth(42, 82, x + z) * smooth(-465, -420, z) : 0
        ) * trackSafeSea;
        y = y * (1 - seaMask) + (-2.4) * seaMask;
      } else {
        // Steep limestone Monte-Carlo cliff backdrop north & west of the circuit
        // The mountain stands right behind the town: about 250 m up within a kilometre of the harbour
        const northCliff = z < -470 ? smooth(-470, -1400, z) * 215.0 : 0;
        const westCliff = x < -400 ? smooth(-400, -1350, x) * 205.0 : 0;
        const gap = Math.max(0, -260 - (x + z)); // the ground between the two arms of the circuit climbs inland too
        const ravines = 1 + 0.16 * Math.sin(x * 0.0061 + z * 0.0035) + 0.1 * Math.sin(z * 0.013 - x * 0.007);
        y = base + hills * 0.55 + (northCliff + westCliff + Math.min(70, gap * 0.11)) * blend * ravines;
      }
    } else if (scenery === 'interlagos') {
      // Lower basin toward Guarapiranga & Billings lakes (South-East & South-West valleys)
      const eastLake = x > 490 ? -smooth(490, 920, x) * 28.0 : 0;
      const southLake = z > 690 ? -smooth(690, 1150, z) * 22.0 : 0;
      y += eastLake + southLake;
    } else if (scenery === 'imola') {
      // Rolling southern Emilia-Romagna Apennine hills + continuous carved Fiume Santerno riverbed (water @ y = 4.6m)!
      if (z > 520) y += smooth(520, 1350, z) * 34.0 * blend;
      const santernoZ = -565 + Math.sin(x * 0.0028) * 32;
      const distRiver = Math.abs(z - santernoZ);
      const trackSafe = smooth(58, 108, minD);
      // Raise low exterior banks gently above water surface (y >= 7.6m) outside channel
      if (distRiver >= 44 && distRiver < 220) {
        const bankMask = (1 - smooth(95, 220, distRiver)) * trackSafe;
        y = Math.max(y, y * (1 - bankMask) + 8.4 * bankMask);
      }
      // Smoothly carve the riverbed floor to y = 1.4m (3.2m below water @ y = 4.6m) along the entire valley!
      if (distRiver < 105) {
        const chBlend = (1 - smooth(32, 95, distRiver)) * trackSafe;
        const bedTarget = 1.4 + smooth(26, 48, distRiver) * 5.8;
        y = y * (1 - chBlend) + bedTarget * chBlend;
      }
    }

    // HARD CARVE under track, runoff, gravel traps & verges — guarantees ZERO bleed-through at S do Senna!
    if (lowestNearY < Infinity) {
      const carveY = lowestNearY - 1.65;
      const carveBlend = smooth(29, 58, minD);
      y = Math.min(y, carveY * (1 - carveBlend) + y * carveBlend);
    }
    // Flatten & depress under Pit Complex footprint so terrain NEVER pokes through pit floor or roof!
    const pitD = Math.sqrt(pitMinD2);
    if (pitLowestY < Infinity && pitD < 44) {
      const pBlend = smooth(24, 44, pitD);
      const pFloor = pitLowestY - 1.25;
      y = Math.min(y, pFloor * (1 - pBlend) + y * pBlend);
    }

    return y;
  }
}
