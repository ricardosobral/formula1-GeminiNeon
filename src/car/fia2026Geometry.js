import * as THREE from 'three';

/**
 * FIA 2026 Concept Car — High-Precision Sculpted Parametric Geometry Module (v2)
 * Calibrated directly against all 10 official FIA 2026 press views in F1CarModel space:
 *   +Z = forward (nose tip at z = +2.90, front axle z = +1.68)
 *   -Z = rear    (rear axle z = -1.92, rear wing trailing edge z = -2.65)
 *   +X = left, -X = right, +Y = up (chassis local Y sits +0.042m above road via VISUAL_RIDE_LIFT)
 */

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Monotone Cubic Hermite (Fritsch-Carlson PCHIP) 1D interpolator (C1 smooth, zero overshoot!) */
function buildPchip(xs, ys) {
  const n = xs.length;
  const h = new Array(n - 1);
  const delta = new Array(n - 1);
  for (let i = 0; i < n - 1; i++) {
    h[i] = xs[i + 1] - xs[i];
    delta[i] = Math.abs(h[i]) > 1e-9 ? (ys[i + 1] - ys[i]) / h[i] : 0;
  }
  const m = new Array(n).fill(0);
  if (n === 2) {
    m[0] = m[1] = delta[0];
  } else {
    for (let i = 1; i < n - 1; i++) {
      if (delta[i - 1] * delta[i] <= 0) {
        m[i] = 0;
      } else {
        const w1 = 2 * h[i] + h[i - 1];
        const w2 = h[i] + 2 * h[i - 1];
        m[i] = (w1 + w2) / (w1 / delta[i - 1] + w2 / delta[i]);
      }
    }
    const endSlope = (h0, h1, d0, d1) => {
      let s = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1);
      if (Math.sign(s) !== Math.sign(d0)) s = 0;
      else if (Math.sign(d0) !== Math.sign(d1) && Math.abs(s) > Math.abs(3 * d0)) s = 3 * d0;
      return s;
    };
    m[0] = endSlope(h[0], h[1], delta[0], delta[1]);
    m[n - 1] = endSlope(h[n - 2], h[n - 3], delta[n - 2], delta[n - 3]);
  }
  return (x) => {
    const desc = xs[n - 1] < xs[0];
    if ((!desc && x <= xs[0]) || (desc && x >= xs[0])) return ys[0];
    if ((!desc && x >= xs[n - 1]) || (desc && x <= xs[n - 1])) return ys[n - 1];
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if ((!desc && xs[mid] <= x) || (desc && xs[mid] >= x)) lo = mid;
      else hi = mid;
    }
    const dx = xs[lo + 1] - xs[lo];
    const t = (x - xs[lo]) / dx;
    const t2 = t * t, t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    return h00 * ys[lo] + h10 * dx * m[lo] + h01 * ys[lo + 1] + h11 * dx * m[lo + 1];
  };
}

/** Merge non-indexed geometries preserving position, normal, and uv */
export function mergeUvGeos(geos) {
  const expanded = geos.map((src) => {
    const g = src.index ? src.toNonIndexed() : src.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      const cnt = g.attributes.position.count;
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(cnt * 2), 2));
    }
    return g;
  });
  let total = 0;
  for (const g of expanded) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3);
  const norm = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  let off = 0;
  for (const g of expanded) {
    pos.set(g.attributes.position.array, off * 3);
    norm.set(g.attributes.normal.array, off * 3);
    uv.set(g.attributes.uv.array, off * 2);
    off += g.attributes.position.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

/**
 * 1. UNIFIED MONOCOQUE: Drooping Spoon Nose + Survival Cell + Recessed Cockpit + Lower Engine Cover Core!
 * IMPORTANT: Behind the cockpit (z < -0.15), fuselage top stays cleanly at yTop ≈ 0.68..0.52 so it NEVER pokes
 * into the hollow oval roll-hoop airbox intake above (y = 0.74..1.04)!
 */
export function buildFia2026Fuselage() {
  const ctrl = [
    // Smooth rounded spoon/duckbill nose tip resting cleanly onto front wing gull-wing valley
    { z:  2.905, yBot: 0.125, yTop: 0.145, rx: 0.015, powTop: 2.0, powBot: 2.0 },
    { z:  2.885, yBot: 0.112, yTop: 0.175, rx: 0.088, powTop: 2.2, powBot: 2.6 },
    { z:  2.815, yBot: 0.108, yTop: 0.232, rx: 0.118, powTop: 2.3, powBot: 3.0 },
    { z:  2.650, yBot: 0.135, yTop: 0.332, rx: 0.136, powTop: 2.4, powBot: 3.2 },
    { z:  2.350, yBot: 0.180, yTop: 0.448, rx: 0.150, powTop: 2.5, powBot: 3.2 },
    { z:  1.950, yBot: 0.218, yTop: 0.555, rx: 0.166, powTop: 2.6, powBot: 3.2 },
    { z:  1.680, yBot: 0.232, yTop: 0.618, rx: 0.180, powTop: 2.7, powBot: 3.2 },
    { z:  1.260, yBot: 0.222, yTop: 0.672, rx: 0.216, powTop: 2.8, powBot: 3.2 },
    { z:  0.900, yBot: 0.165, yTop: 0.692, rx: 0.272, powTop: 2.8, powBot: 3.2 },
    // Cockpit survival cell (outer shoulders smooth & broad, center deeply carved below)
    { z:  0.580, yBot: 0.085, yTop: 0.668, rx: 0.315, powTop: 2.7, powBot: 3.2 },
    { z:  0.200, yBot: 0.072, yTop: 0.652, rx: 0.328, powTop: 2.6, powBot: 3.2 },
    { z: -0.080, yBot: 0.072, yTop: 0.682, rx: 0.325, powTop: 2.5, powBot: 3.0 },
    // Lower engine-cover structural belly & smooth shoulders (kept cleanly BELOW airbox throat y=0.75!)
    { z: -0.260, yBot: 0.074, yTop: 0.695, rx: 0.330, powTop: 2.4, powBot: 2.8 },
    { z: -0.580, yBot: 0.078, yTop: 0.685, rx: 0.335, powTop: 2.3, powBot: 2.7 },
    { z: -0.940, yBot: 0.088, yTop: 0.655, rx: 0.305, powTop: 2.2, powBot: 2.6 },
    { z: -1.300, yBot: 0.105, yTop: 0.610, rx: 0.245, powTop: 2.2, powBot: 2.5 },
    { z: -1.660, yBot: 0.140, yTop: 0.560, rx: 0.175, powTop: 2.3, powBot: 2.4 },
    { z: -1.960, yBot: 0.245, yTop: 0.515, rx: 0.118, powTop: 2.5, powBot: 2.4 },
    { z: -2.140, yBot: 0.330, yTop: 0.490, rx: 0.092, powTop: 2.8, powBot: 2.5 },
  ];

  const zs = ctrl.map((c) => c.z);
  const fYBot = buildPchip(zs, ctrl.map((c) => c.yBot));
  const fYTop = buildPchip(zs, ctrl.map((c) => c.yTop));
  const fRx   = buildPchip(zs, ctrl.map((c) => c.rx));
  const fPT   = buildPchip(zs, ctrl.map((c) => c.powTop));
  const fPB   = buildPchip(zs, ctrl.map((c) => c.powBot));

  const sampleZs = [];
  const pushSpan = (z0, z1, steps) => {
    for (let k = 0; k < steps; k++) sampleZs.push(z0 + ((z1 - z0) * k) / steps);
  };
  pushSpan(2.905, 2.81, 8);
  pushSpan(2.81, 2.30, 10);
  pushSpan(2.30, 0.92, 16);
  pushSpan(0.92, -0.14, 24);
  pushSpan(-0.14, -2.14, 28);
  sampleZs.push(-2.14);

  const nS = sampleZs.length;
  const radialSegs = 64;
  const ring = radialSegs + 1;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i < nS; i++) {
    const z = sampleZs[i];
    const vCoord = (2.905 - z) / (2.905 - (-2.14));
    const yBot = fYBot(z);
    const yTop = fYTop(z);
    const cy = 0.5 * (yBot + yTop);
    const ryHalf = Math.max(0.008, 0.5 * (yTop - yBot));
    const rx = Math.max(0.008, fRx(z));
    const powTop = Math.max(1.4, fPT(z));
    const powBot = Math.max(1.4, fPB(z));

    for (let j = 0; j <= radialSegs; j++) {
      const uCoord = j / radialSegs;
      const a = uCoord * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const isTop = sa >= 0;
      const p = isTop ? powTop : powBot;
      const sx = Math.sign(ca) * Math.pow(Math.abs(ca), 2 / p);
      const sy = Math.sign(sa) * Math.pow(Math.abs(sa), 2 / p);

      const px = sx * rx;
      let py = cy + sy * ryHalf;

      // Clean deeply recessed U-shaped survival-cell cockpit well (z in [-0.04, 0.78], |x| < 0.24)
      if (py > 0.36 && z > -0.10 && z < 0.84 && Math.abs(px) < 0.280) {
        const zIn = smoothstep(-0.07, 0.06, z) * (1 - smoothstep(0.68, 0.81, z));
        const wellHW = 0.200 + 0.032 * smoothstep(0.75, 0.25, z);
        const xIn = 1 - smoothstep(wellHW - 0.035, wellHW + 0.035, Math.abs(px));
        const mask = zIn * xIn;
        if (mask > 0.001) {
          py = py * (1 - mask) + 0.28 * mask;
        }
      }

      positions.push(px, py, z);
      uvs.push(uCoord, vCoord);
    }
  }

  for (let i = 0; i < nS - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * ring + j;
      const b = a + 1;
      const c = (i + 1) * ring + j;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const fCenter = positions.length / 3;
  positions.push(0, 0.5 * (ctrl[0].yBot + ctrl[0].yTop), ctrl[0].z + 0.003);
  uvs.push(0.25, 0);
  for (let j = 0; j < radialSegs; j++) indices.push(fCenter, j, j + 1);

  const rCenter = positions.length / 3;
  const last = ctrl[ctrl.length - 1];
  const base = (nS - 1) * ring;
  positions.push(0, 0.5 * (last.yBot + last.yTop), last.z);
  uvs.push(0.25, 1);
  for (let j = 0; j < radialSegs; j++) indices.push(rCenter, base + j + 1, base + j);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * 2. TRUE HOLLOW OPEN HORSESHOE / OVAL FIA 2026 AIRBOX INTAKE + SMOOTH DOLPHIN ENGINE COVER!
 * Matches ee9668ad.jpg, ef067827.jpg, aaf642c6.jpg, a7c81eff.jpg, ad437cff.jpg, 9468cdde.jpg:
 *   - Wide, unmistakably OPEN hollow oval/inverted-U roll-hoop air intake mouth above driver's head!
 *   - Forward-hooded sculpted painted scoop rim rolling smoothly into a deep pitch-black recessed duct!
 *   - Smooth organic teardrop dolphin-back dorsal cowling blending seamlessly onto the wide shoulders & rear tail!
 */
export function buildFia2026AirboxAndCover() {
  const segs = 44;

  // Smooth rounded oval/horseshoe intake ring (wider rounded cheeks, subtle flat lower chin!)
  const makeArchRing = ({ rx, yBot, yTop, zTop, zBot, archPower = 2.05, botWidth = 0.94 }) => {
    const pts = [];
    const cy = 0.5 * (yBot + yTop);
    const ry = 0.5 * (yTop - yBot);
    for (let k = 0; k < segs; k++) {
      const a = (k / segs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const isTop = sa >= 0;
      const p = isTop ? archPower : 2.8;
      let sx = Math.sign(ca) * Math.pow(Math.abs(ca), 2 / p);
      let sy = Math.sign(sa) * Math.pow(Math.abs(sa), 2 / p);
      if (!isTop) {
        sx *= 1 + (botWidth - 1) * (-sa);
      }
      const x = sx * rx;
      const y = cy + sy * ry;
      const tY = Math.max(0, Math.min(1, (y - yBot) / Math.max(1e-4, yTop - yBot)));
      const z = zBot + (zTop - zBot) * tY;
      pts.push([x, y, z]);
    }
    return pts;
  };

  const loftRings = (rings, { flipNormals = false, capBack = false } = {}) => {
    const nR = rings.length;
    const nV = rings[0].length;
    const stride = nV + 1;
    const pos = [];
    const uvs = [];
    const idx = [];
    for (let i = 0; i < nR; i++) {
      const v = nR > 1 ? i / (nR - 1) : 0;
      for (let j = 0; j <= nV; j++) {
        const pt = rings[i][j % nV];
        pos.push(pt[0], pt[1], pt[2]);
        uvs.push(j / nV, v);
      }
    }
    for (let i = 0; i < nR - 1; i++) {
      for (let j = 0; j < nV; j++) {
        const a = i * stride + j;
        const b = a + 1;
        const c = (i + 1) * stride + j;
        const d = c + 1;
        if (flipNormals) idx.push(a, b, c, b, d, c);
        else idx.push(a, c, b, b, c, d);
      }
    }
    if (capBack) {
      const last = rings[nR - 1];
      let cx = 0, cy = 0, cz = 0;
      for (const p of last) { cx += p[0]; cy += p[1]; cz += p[2]; }
      const ci = pos.length / 3;
      pos.push(cx / nV, cy / nV, cz / nV);
      uvs.push(0.5, 1);
      const base = (nR - 1) * stride;
      for (let j = 0; j < nV; j++) {
        if (flipNormals) idx.push(ci, base + j, base + j + 1);
        else idx.push(ci, base + j + 1, base + j);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };

  // Forward-hooded rounded oval airbox scoop mouth (zTop = -0.19 overhangs zBot = -0.265 like real F1 airbox!)
  // Thin 22mm wall thickness so the hollow black intake throat is WIDE, DEEP, and unmistakable from EVERY angle!
  const mouthOuter    = makeArchRing({ rx: 0.148, yBot: 0.748, yTop: 1.032, zTop: -0.195, zBot: -0.260, archPower: 2.0, botWidth: 0.90 });
  const mouthLipCrest = makeArchRing({ rx: 0.154, yBot: 0.742, yTop: 1.044, zTop: -0.235, zBot: -0.285, archPower: 2.0, botWidth: 0.92 });
  const mouthBevelIn  = makeArchRing({ rx: 0.130, yBot: 0.766, yTop: 1.012, zTop: -0.192, zBot: -0.258, archPower: 2.0, botWidth: 0.88 });
  const mouthInner    = makeArchRing({ rx: 0.122, yBot: 0.774, yTop: 1.002, zTop: -0.228, zBot: -0.285, archPower: 2.0, botWidth: 0.88 });
  const ductMid       = makeArchRing({ rx: 0.110, yBot: 0.768, yTop: 0.985, zTop: -0.450, zBot: -0.480, archPower: 2.0, botWidth: 0.88 });
  const ductBack      = makeArchRing({ rx: 0.080, yBot: 0.750, yTop: 0.935, zTop: -0.720, zBot: -0.720, archPower: 2.0, botWidth: 0.88 });

  // Sleek continuous dolphin-back engine cover spine flaring gracefully down onto the wide sidepod shoulders!
  // Matches aaf642c6.jpg (gentle sleek convex slope from roll hoop crown back to tail, ZERO bulbous hump!)
  const spineCtrl = [
    { z: -0.235, rx: 0.154, yBot: 0.742, yTop: 1.044, ap: 2.00, bw: 0.92 },
    { z: -0.340, rx: 0.172, yBot: 0.675, yTop: 1.048, ap: 2.00, bw: 1.06 },
    { z: -0.520, rx: 0.215, yBot: 0.545, yTop: 1.036, ap: 2.05, bw: 1.24 },
    { z: -0.780, rx: 0.255, yBot: 0.450, yTop: 0.992, ap: 2.05, bw: 1.32 },
    { z: -1.060, rx: 0.242, yBot: 0.405, yTop: 0.925, ap: 2.05, bw: 1.26 },
    { z: -1.360, rx: 0.198, yBot: 0.382, yTop: 0.840, ap: 2.05, bw: 1.15 },
    { z: -1.660, rx: 0.148, yBot: 0.370, yTop: 0.745, ap: 2.15, bw: 1.04 },
    { z: -1.920, rx: 0.108, yBot: 0.375, yTop: 0.640, ap: 2.25, bw: 0.98 },
    { z: -2.100, rx: 0.086, yBot: 0.392, yTop: 0.550, ap: 2.40, bw: 0.94 },
  ];
  const sZs = spineCtrl.map((c) => c.z);
  const fRx = buildPchip(sZs, spineCtrl.map((c) => c.rx));
  const fYB = buildPchip(sZs, spineCtrl.map((c) => c.yBot));
  const fYT = buildPchip(sZs, spineCtrl.map((c) => c.yTop));
  const fAP = buildPchip(sZs, spineCtrl.map((c) => c.ap));
  const fBW = buildPchip(sZs, spineCtrl.map((c) => c.bw));

  const outerRings = [mouthOuter, mouthLipCrest];
  const nSub = 28;
  for (let i = 1; i <= nSub; i++) {
    const z = -0.235 + ((-2.100 - (-0.235)) * i) / nSub;
    outerRings.push(makeArchRing({
      rx: fRx(z),
      yBot: fYB(z),
      yTop: fYT(z),
      zTop: z,
      zBot: z,
      archPower: fAP(z),
      botWidth: fBW(z),
    }));
  }

  const airboxOuter = loftRings(outerRings, { capBack: true });
  // Smooth rounded painted intake lip rolling seamlessly forward and inward into the black duct!
  const airboxLip = loftRings([mouthInner, mouthBevelIn, mouthOuter], { flipNormals: false });
  // Deep hollow pitch-black recessed internal intake duct (48cm deep!)
  const airboxDuct = loftRings([mouthInner, ductMid, ductBack], { flipNormals: true, capBack: true });

  // Sculpted lower roll-hoop neck pedestal tucked neatly beneath the intake chin behind the headrest
  const airboxNeck = loftRings([
    makeArchRing({ rx: 0.125, yBot: 0.610, yTop: 0.765, zTop: -0.255, zBot: -0.185, archPower: 2.2, botWidth: 1.08 }),
    makeArchRing({ rx: 0.190, yBot: 0.540, yTop: 0.755, zTop: -0.460, zBot: -0.440, archPower: 2.2, botWidth: 1.22 }),
    makeArchRing({ rx: 0.245, yBot: 0.460, yTop: 0.720, zTop: -0.760, zBot: -0.760, archPower: 2.2, botWidth: 1.28 }),
  ], { capBack: true });

  return { airboxOuter, airboxLip, airboxDuct, airboxNeck };
}

/**
 * 3. SEAMLESS FULL-BELLIED FIA 2026 TEARDROP SIDEPODS + INTEGRATED OVERBITE CRESCENT INLETS!
 * Fixed in v2:
 *   - Inner edge blends flush into the monocoque/engine cover (ZERO detached trough!)
 *   - Leading edge sweeps gracefully back at ~40° behind the mirrors (matches 162b0131.jpg!)
 *   - Full, plump lower painted flank in mid-body (yBot down to ~0.09m, matching aaf642c6.jpg & a7c81eff.jpg!)
 *     with sleek concave undercut focused naturally behind the front bargeboard & rear coke-bottle waist!
 */
export function buildFia2026Sidepod(s) {
  const ctrl = [
    // Sleek swept teardrop leading edge starting smoothly beside cockpit!
    { z:  0.600, xIn: 0.180, xOut: 0.490, yBot: 0.425, yTop: 0.590, uc: 0.18, gully: 0.00, browSkew: 0.10 },
    { z:  0.460, xIn: 0.180, xOut: 0.680, yBot: 0.240, yTop: 0.615, uc: 0.44, gully: 0.01, browSkew: 0.08 },
    { z:  0.280, xIn: 0.175, xOut: 0.768, yBot: 0.105, yTop: 0.622, uc: 0.42, gully: 0.04, browSkew: 0.03 },
    { z:  0.020, xIn: 0.165, xOut: 0.780, yBot: 0.085, yTop: 0.615, uc: 0.34, gully: 0.07, browSkew: 0.00 },
    { z: -0.280, xIn: 0.155, xOut: 0.768, yBot: 0.085, yTop: 0.595, uc: 0.30, gully: 0.09, browSkew: 0.00 },
    { z: -0.600, xIn: 0.145, xOut: 0.715, yBot: 0.092, yTop: 0.562, uc: 0.32, gully: 0.09, browSkew: 0.00 },
    { z: -0.920, xIn: 0.130, xOut: 0.615, yBot: 0.105, yTop: 0.515, uc: 0.34, gully: 0.08, browSkew: 0.00 },
    { z: -1.240, xIn: 0.105, xOut: 0.465, yBot: 0.128, yTop: 0.455, uc: 0.28, gully: 0.05, browSkew: 0.00 },
    { z: -1.540, xIn: 0.082, xOut: 0.290, yBot: 0.172, yTop: 0.395, uc: 0.16, gully: 0.02, browSkew: 0.00 },
    { z: -1.840, xIn: 0.055, xOut: 0.130, yBot: 0.245, yTop: 0.355, uc: 0.00, gully: 0.00, browSkew: 0.00 },
  ];

  const zs = ctrl.map((c) => c.z);
  const fXIn  = buildPchip(zs, ctrl.map((c) => c.xIn));
  const fXOut = buildPchip(zs, ctrl.map((c) => c.xOut));
  const fYBot = buildPchip(zs, ctrl.map((c) => c.yBot));
  const fYTop = buildPchip(zs, ctrl.map((c) => c.yTop));
  const fUc   = buildPchip(zs, ctrl.map((c) => c.uc));
  const fGl   = buildPchip(zs, ctrl.map((c) => c.gully));
  const fSkew = buildPchip(zs, ctrl.map((c) => c.browSkew));

  const nS = 46;
  const radialSegs = 44;
  const ring = radialSegs + 1;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i < nS; i++) {
    const vCoord = i / (nS - 1);
    const uT = Math.pow(vCoord, 1.10);
    const zBase = 0.600 + (-1.840 - 0.600) * uT;
    const xIn = fXIn(zBase);
    const xOut = fXOut(zBase);
    const cx = s * 0.5 * (xIn + xOut);
    const rx = Math.max(0.015, 0.5 * (xOut - xIn));
    const yBot = fYBot(zBase);
    const yTop = fYTop(zBase);
    const cy = 0.5 * (yBot + yTop);
    const ry = Math.max(0.015, 0.5 * (yTop - yBot));
    const uc = fUc(zBase);
    const gl = fGl(zBase);
    const skew = fSkew(zBase);

    for (let j = 0; j <= radialSegs; j++) {
      const uCoord = j / radialSegs;
      const a = uCoord * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const isTop = sa >= 0;
      const p = isTop ? 2.55 : 2.30;
      let sx = Math.sign(ca) * Math.pow(Math.abs(ca), 2 / p);
      let sy = Math.sign(sa) * Math.pow(Math.abs(sa), 2 / p);

      // Sleek organic lower undercut (focused naturally on lower third without hollowing out the mid-flank!)
      if (!isTop && uc > 0) {
        const outerMask = Math.max(0, sx * s);
        const lowMask = Math.pow(Math.max(0, -sa), 1.35) * Math.sin(Math.min(1, -sa) * Math.PI);
        sx -= s * outerMask * lowMask * uc * 0.72;
      }
      // Smooth continuous upper shoulder blending smoothly into the central engine cover!
      if (isTop) {
        const outerDrop = Math.max(0, sx * s);
        sy -= Math.pow(outerDrop, 2.4) * 0.12 * sa;
        // Rise slightly on the inner deck edge so it blends flush into the engine cover waist!
        const innerBlend = Math.max(0, -sx * s);
        sy += Math.pow(innerBlend, 1.8) * 0.14 * sa;
        if (gl > 0) {
          const midMask = Math.exp(-Math.pow((sx * s + 0.05) / 0.42, 2));
          sy -= midMask * sa * gl * 0.55;
        }
      }

      const zLocal = zBase - Math.max(0, sx * s) * skew * 1.45;
      positions.push(cx + sx * rx, cy + sy * ry, zLocal);
      uvs.push(uCoord, vCoord);
    }
  }

  for (let i = 0; i < nS - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * ring + j;
      const b = a + 1;
      const c = (i + 1) * ring + j;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const fCenter = positions.length / 3;
  positions.push(s * 0.5 * (ctrl[0].xIn + ctrl[0].xOut), 0.5 * (ctrl[0].yBot + ctrl[0].yTop), ctrl[0].z - 0.02);
  uvs.push(0.5, 0);
  for (let j = 0; j < radialSegs; j++) indices.push(fCenter, j, j + 1);

  const rCenter = positions.length / 3;
  const last = ctrl[ctrl.length - 1];
  const base = (nS - 1) * ring;
  positions.push(s * 0.5 * (last.xIn + last.xOut), 0.5 * (last.yBot + last.yTop), last.z);
  uvs.push(0.5, 1);
  for (let j = 0; j < radialSegs; j++) indices.push(rCenter, base + j + 1, base + j);

  const podGeo = new THREE.BufferGeometry();
  podGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  podGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  podGeo.setIndex(indices);
  podGeo.computeVertexNormals();

  // Integrated wide sleek dark crescent overbite radiator intake tucked seamlessly into the front sidepod face!
  const nV = 26;
  const makeCrescentRing = (xIn, xOut, yBot, yTop, zIn, zOut, zBotOff) => {
    const cx = 0.5 * (xIn + xOut);
    const rx = 0.5 * (xOut - xIn);
    const cy = 0.5 * (yBot + yTop);
    const ry = 0.5 * (yTop - yBot);
    const pts = [];
    for (let k = 0; k < nV; k++) {
      const a = (k / nV) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const sx = Math.sign(ca) * Math.pow(Math.abs(ca), 0.72);
      const sy = Math.sign(sa) * Math.pow(Math.abs(sa), 0.78);
      const xAbs = cx + sx * rx;
      const uOut = (xAbs - xIn) / Math.max(1e-4, xOut - xIn);
      const archY = Math.sin(uOut * Math.PI) * 0.020 - uOut * 0.018;
      const y = cy + sy * ry + archY;
      const z = zIn + (zOut - zIn) * Math.pow(uOut, 1.35) - (sa < 0 ? (-sa) * zBotOff : 0);
      pts.push([s * xAbs, y, z]);
    }
    if (s < 0) pts.reverse();
    return pts;
  };

  const loftMouth = (rings, flip = false, capBack = false) => {
    const nR = rings.length;
    const stride = nV + 1;
    const pArr = [], uArr = [], iArr = [];
    for (let i = 0; i < nR; i++) {
      const v = nR > 1 ? i / (nR - 1) : 0;
      for (let j = 0; j <= nV; j++) {
        const pt = rings[i][j % nV];
        pArr.push(pt[0], pt[1], pt[2]);
        uArr.push(j / nV, v);
      }
    }
    for (let i = 0; i < nR - 1; i++) {
      for (let j = 0; j < nV; j++) {
        const a = i * stride + j, b = a + 1, c = (i + 1) * stride + j, d = c + 1;
        if (flip) iArr.push(a, b, c, b, d, c);
        else iArr.push(a, c, b, b, c, d);
      }
    }
    if (capBack) {
      const lastR = rings[nR - 1];
      let cx = 0, cy = 0, cz = 0;
      for (const pt of lastR) { cx += pt[0]; cy += pt[1]; cz += pt[2]; }
      const ci = pArr.length / 3;
      pArr.push(cx / nV, cy / nV, cz / nV);
      uArr.push(0.5, 1);
      const baseI = (nR - 1) * stride;
      for (let j = 0; j < nV; j++) {
        if (flip) iArr.push(ci, baseI + j, baseI + j + 1);
        else iArr.push(ci, baseI + j + 1, baseI + j);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pArr, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uArr, 2));
    g.setIndex(iArr);
    g.computeVertexNormals();
    return g;
  };

  const rOutF = makeCrescentRing(0.285, 0.705, 0.430, 0.585, 0.650, 0.475, 0.085);
  const rOutB = makeCrescentRing(0.270, 0.745, 0.410, 0.605, 0.480, 0.340, 0.040);
  const rInF  = makeCrescentRing(0.305, 0.680, 0.450, 0.565, 0.635, 0.465, 0.080);
  const rInD  = makeCrescentRing(0.320, 0.655, 0.440, 0.555, 0.350, 0.250, 0.020);

  return {
    podGeo,
    inlet: {
      shroud: loftMouth([rOutF, rOutB], false, true),
      lip: loftMouth([rInF, rOutF], false, false),
      throat: loftMouth([rInF, rInD], true, true),
    },
  };
}

/**
 * 4. FIA 2026 FLAT FLOOR + SINGLE SCULPTED SWEEPING IN-WASH BARGEBOARD & FLOOR-EDGE SCROLL!
 */
export function buildFia2026FloorAndBargeboard() {
  const flShape = new THREE.Shape();
  flShape.moveTo(-0.34,  1.06);
  flShape.quadraticCurveTo(-0.76,  0.94, -0.825,  0.54);
  flShape.lineTo(-0.825, -1.40);
  flShape.quadraticCurveTo(-0.76, -1.58, -0.54, -1.78);
  flShape.lineTo(-0.48, -2.06);
  flShape.lineTo( 0.48, -2.06);
  flShape.lineTo( 0.54, -1.78);
  flShape.quadraticCurveTo( 0.76, -1.58,  0.825, -1.40);
  flShape.lineTo( 0.825,  0.54);
  flShape.quadraticCurveTo( 0.76,  0.94,  0.34,  1.06);
  flShape.closePath();

  const floor = new THREE.ExtrudeGeometry(flShape, {
    depth: 0.020,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.006,
    bevelSegments: 2,
  });
  floor.rotateX(Math.PI * 0.5);

  // Smooth sweeping dark-carbon in-wash fence merging organically into curved floor-edge scroll!
  const makeSweepingInwash = (s) => {
    const st = [
      { z:  1.04, xBot: 0.865, xTop: 0.900, yBot: 0.042, yTop: 0.255, thick: 0.013 },
      { z:  0.92, xBot: 0.845, xTop: 0.892, yBot: 0.042, yTop: 0.305, thick: 0.015 },
      { z:  0.72, xBot: 0.825, xTop: 0.865, yBot: 0.042, yTop: 0.255, thick: 0.015 },
      { z:  0.48, xBot: 0.812, xTop: 0.840, yBot: 0.044, yTop: 0.175, thick: 0.015 },
      { z:  0.22, xBot: 0.810, xTop: 0.832, yBot: 0.046, yTop: 0.118, thick: 0.015 },
      { z: -0.10, xBot: 0.810, xTop: 0.832, yBot: 0.048, yTop: 0.098, thick: 0.015 },
      { z: -0.55, xBot: 0.810, xTop: 0.835, yBot: 0.050, yTop: 0.098, thick: 0.015 },
      { z: -1.00, xBot: 0.810, xTop: 0.838, yBot: 0.054, yTop: 0.118, thick: 0.015 },
      { z: -1.32, xBot: 0.800, xTop: 0.832, yBot: 0.062, yTop: 0.150, thick: 0.015 },
      { z: -1.50, xBot: 0.740, xTop: 0.775, yBot: 0.072, yTop: 0.175, thick: 0.013 },
    ];
    const sz = st.map((p) => p.z);
    const fxB = buildPchip(sz, st.map((p) => p.xBot));
    const fxT = buildPchip(sz, st.map((p) => p.xTop));
    const fyB = buildPchip(sz, st.map((p) => p.yBot));
    const fyT = buildPchip(sz, st.map((p) => p.yTop));
    const fTh = buildPchip(sz, st.map((p) => p.thick));

    const nS = 40;
    const nH = 7;
    const ringPts = nH * 2;
    const stride = ringPts + 1;
    const pos = [], uvs = [], idx = [];

    for (let i = 0; i < nS; i++) {
      const v = i / (nS - 1);
      const z = 1.04 + (-1.50 - 1.04) * v;
      const xB = fxB(z), xT = fxT(z), yB = fyB(z), yT = fyT(z), ht = fTh(z) * 0.5;
      const frontFade = smoothstep(0.0, 0.07, v);
      const ring = [];
      for (let k = 0; k < nH; k++) {
        const t = k / (nH - 1);
        const curl = Math.sin(t * Math.PI) * 0.014;
        const x = xB + (xT - xB) * t + curl;
        const y = yB + (yT - yB) * t;
        const zLean = z - (1 - frontFade) * t * 0.055;
        ring.push([s * (x + ht), y, zLean]);
      }
      for (let k = nH - 1; k >= 0; k--) {
        const t = k / (nH - 1);
        const curl = Math.sin(t * Math.PI) * 0.014;
        const x = xB + (xT - xB) * t + curl;
        const y = yB + (yT - yB) * t;
        const zLean = z - (1 - frontFade) * t * 0.055;
        ring.push([s * (x - ht), y, zLean]);
      }
      if (s < 0) ring.reverse();
      for (let j = 0; j <= ringPts; j++) {
        const pt = ring[j % ringPts];
        pos.push(pt[0], pt[1], pt[2]);
        uvs.push(j / ringPts, v);
      }
    }

    for (let i = 0; i < nS - 1; i++) {
      for (let j = 0; j < ringPts; j++) {
        const a = i * stride + j, b = a + 1, c = (i + 1) * stride + j, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    for (const [endI, flip] of [[0, false], [nS - 1, true]]) {
      const base = endI * stride;
      let cx = 0, cy = 0, cz = 0;
      for (let j = 0; j < ringPts; j++) {
        cx += pos[(base + j) * 3]; cy += pos[(base + j) * 3 + 1]; cz += pos[(base + j) * 3 + 2];
      }
      const ci = pos.length / 3;
      pos.push(cx / ringPts, cy / ringPts, cz / ringPts);
      uvs.push(0.5, endI === 0 ? 0 : 1);
      for (let j = 0; j < ringPts; j++) {
        if (flip) idx.push(ci, base + j + 1, base + j);
        else idx.push(ci, base + j, base + j + 1);
      }
    }

    const fenceGeo = new THREE.BufferGeometry();
    fenceGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    fenceGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    fenceGeo.setIndex(idx);
    fenceGeo.computeVertexNormals();

    const wedgeShape = new THREE.Shape();
    wedgeShape.moveTo(0.0, 0.0);
    wedgeShape.lineTo(0.42, 0.0);
    wedgeShape.quadraticCurveTo(0.36, 0.09, 0.0, 0.05);
    wedgeShape.closePath();
    const wedge = new THREE.ExtrudeGeometry(wedgeShape, { depth: 0.22, bevelEnabled: false });
    wedge.rotateY(Math.PI * 0.5);
    wedge.translate(s > 0 ? 0.62 : -0.84, 0.042, 0.96);

    const merged = mergeUvGeos([fenceGeo, wedge]);
    fenceGeo.dispose();
    wedge.dispose();
    return merged;
  };

  return {
    floor,
    bargeboardL: makeSweepingInwash(1),
    bargeboardR: makeSweepingInwash(-1),
  };
}

/**
 * 5. SCULPTED 3-ELEMENT FIA 2026 FRONT WING + CURVED ENDPLATES + S-CURVED OUTWASH FOOTPLATES!
 * v2: Tighter authentic 2026 span (endplates at |x|=0.79m, S-curved footplate sweeping out to |x|=0.95m,
 * cleanly tucked inside front tire outer edge ±1.00m just like ee9668ad.jpg & ef067827.jpg!).
 */
export function buildFia2026FrontWing() {
  const HALF_SPAN = 0.79;

  const evalWaveY = (ax, ampArch = 0.070, centerDip = 0.022, tipDrop = 0.042) => {
    const arch = Math.pow(Math.sin(ax * Math.PI * 0.96), 1.45) * ampArch;
    const dip = -centerDip * Math.pow(Math.max(0, 1 - ax * 2.2), 2);
    const tip = -tipDrop * Math.pow(Math.max(0, (ax - 0.58) / 0.42), 1.8);
    return arch + dip + tip;
  };

  const makeSweptElement = ({
    span = HALF_SPAN * 2,
    chordCenter = 0.23,
    chordTip = 0.185,
    thick = 0.024,
    camber = 0.020,
    sweepBack = 0.34,
    ampArch = 0.070,
    centerDip = 0.022,
    tipDrop = 0.042,
    tipLift = 0.0,
    segsX = 40,
    segsC = 8,
  }) => {
    const pos = [], uvs = [], idx = [];
    const ring = segsC * 2 + 1;
    for (let ix = 0; ix <= segsX; ix++) {
      const ux = (ix / segsX) * 2 - 1;
      const ax = Math.abs(ux);
      const x = ux * (span * 0.5);
      const cLen = chordCenter + (chordTip - chordCenter) * Math.pow(ax, 1.15);
      const zLead = -Math.pow(ax, 1.55) * sweepBack;
      const yBase = evalWaveY(ax, ampArch, centerDip, tipDrop) + Math.pow(ax, 2.0) * tipLift;

      for (let ic = 0; ic <= segsC * 2; ic++) {
        const upper = ic <= segsC;
        const t = upper ? (ic / segsC) : (1 - (ic - segsC) / segsC);
        const dz = (0.5 - t) * cLen;
        const halfT = thick * 0.5 * (Math.sqrt(Math.max(0.001, t)) * (1 - t) * 2.6 + (1 - t) * 0.18);
        const dy = -camber * 4 * t * (1 - t) + (upper ? halfT : -halfT);
        pos.push(x, yBase + dy, zLead + dz);
        uvs.push(ix / segsX, ic / (segsC * 2));
      }
    }
    for (let ix = 0; ix < segsX; ix++) {
      for (let ic = 0; ic < segsC * 2; ic++) {
        const a = ix * ring + ic, b = a + 1, c = (ix + 1) * ring + ic, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };

  const fwMain = makeSweptElement({
    span: 1.58, chordCenter: 0.23, chordTip: 0.185, thick: 0.025, camber: 0.020,
    sweepBack: 0.34, ampArch: 0.072, centerDip: 0.024, tipDrop: 0.044,
  });
  const fwFlap2 = makeSweptElement({
    span: 1.57, chordCenter: 0.152, chordTip: 0.150, thick: 0.020, camber: 0.018,
    sweepBack: 0.30, ampArch: 0.066, centerDip: 0.012, tipDrop: 0.028, tipLift: 0.024,
  });
  const fwFlap3 = makeSweptElement({
    span: 1.56, chordCenter: 0.138, chordTip: 0.142, thick: 0.017, camber: 0.016,
    sweepBack: 0.26, ampArch: 0.054, centerDip: 0.004, tipDrop: 0.012, tipLift: 0.052,
  });

  const epShape = new THREE.Shape();
  epShape.moveTo(-0.02, 0.012);
  epShape.quadraticCurveTo(0.02, -0.006, 0.12, -0.006);
  epShape.lineTo(0.54, -0.004);
  epShape.quadraticCurveTo(0.59, 0.005, 0.59, 0.055);
  epShape.lineTo(0.57, 0.250);
  epShape.quadraticCurveTo(0.54, 0.282, 0.45, 0.276);
  epShape.bezierCurveTo(0.32, 0.260, 0.15, 0.168, 0.03, 0.078);
  epShape.quadraticCurveTo(-0.02, 0.038, -0.02, 0.012);
  epShape.closePath();

  const fwEndplate = new THREE.ExtrudeGeometry(epShape, {
    depth: 0.016,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.005,
    bevelSegments: 3,
  });
  fwEndplate.rotateY(Math.PI * 0.5);
  fwEndplate.translate(-0.008, 0, 0);

  const makeSCurvedFootplate = (s) => {
    const nU = 18;
    const nV = 16;
    const thick = 0.012;
    const pos = [], uvs = [], idx = [];

    const evalSurf = (u, v) => {
      const widthScale = 0.65 + 0.35 * smoothstep(0.0, 0.35, v);
      const xLocal = s * u * 0.155 * widthScale;
      const rearFactor = smoothstep(0.05, 0.85, v);
      const sWave = -0.010 * Math.sin(u * Math.PI * 1.4) + Math.pow(u, 2.2) * (0.028 + 0.062 * rearFactor);
      const yLocal = 0.004 + sWave;
      const zFront = -0.01 - u * 0.11;
      const zBack = -0.57 + u * 0.03;
      const zLocal = zFront + (zBack - zFront) * v;
      return [xLocal, yLocal, zLocal];
    };

    const gridN = (nU + 1) * (nV + 1);
    for (let layer = 0; layer < 2; layer++) {
      const yOff = layer === 0 ? thick * 0.5 : -thick * 0.5;
      for (let iv = 0; iv <= nV; iv++) {
        const v = iv / nV;
        for (let iu = 0; iu <= nU; iu++) {
          const u = iu / nU;
          const [x, y, z] = evalSurf(u, v);
          pos.push(x, y + yOff, z);
          uvs.push(u, v);
        }
      }
    }
    const stride = nU + 1;
    for (let iv = 0; iv < nV; iv++) {
      for (let iu = 0; iu < nU; iu++) {
        const a = iv * stride + iu, b = a + 1, c = (iv + 1) * stride + iu, d = c + 1;
        if (s > 0) idx.push(a, c, b, b, c, d);
        else idx.push(a, b, c, b, d, c);
      }
    }
    for (let iv = 0; iv < nV; iv++) {
      for (let iu = 0; iu < nU; iu++) {
        const a = gridN + iv * stride + iu, b = a + 1, c = gridN + (iv + 1) * stride + iu, d = c + 1;
        if (s > 0) idx.push(a, b, c, b, d, c);
        else idx.push(a, c, b, b, c, d);
      }
    }
    for (let iv = 0; iv < nV; iv++) {
      const t0 = iv * stride + nU, t1 = (iv + 1) * stride + nU;
      const b0 = gridN + t0, b1 = gridN + t1;
      if (s > 0) idx.push(t0, b0, t1, t1, b0, b1);
      else idx.push(t0, t1, b0, t1, b1, b0);
    }
    for (let iu = 0; iu < nU; iu++) {
      const t0 = iu, t1 = iu + 1, b0 = gridN + t0, b1 = gridN + t1;
      if (s > 0) idx.push(t0, t1, b0, t1, b1, b0);
      else idx.push(t0, b0, t1, t1, b0, b1);
      const rt0 = nV * stride + iu, rt1 = rt0 + 1, rb0 = gridN + rt0, rb1 = gridN + rt1;
      if (s > 0) idx.push(rt0, rb0, rt1, rt1, rb0, rb1);
      else idx.push(rt0, rt1, rb0, rt1, rb1, rb0);
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };

  return {
    fwMain,
    fwFlap2,
    fwFlap3,
    fwEndplate,
    fwFootplateL: makeSCurvedFootplate(1),
    fwFootplateR: makeSCurvedFootplate(-1),
  };
}

/**
 * 6. SCULPTED 3-ELEMENT FIA 2026 REAR WING + CURVED FULL-SKIRTED ENDPLATES!
 */
export function buildFia2026RearWing() {
  const makeWingElement = (span, chord, thick, camber, spoonDrop = 0.015, segsX = 30, segsC = 8) => {
    const pos = [], uvs = [], idx = [];
    const ring = segsC * 2 + 1;
    for (let ix = 0; ix <= segsX; ix++) {
      const ux = (ix / segsX) * 2 - 1;
      const x = ux * (span * 0.5);
      const spoon = spoonDrop * Math.pow(Math.cos(ux * Math.PI * 0.5), 1.6);
      for (let ic = 0; ic <= segsC * 2; ic++) {
        const upper = ic <= segsC;
        const t = upper ? (ic / segsC) : (1 - (ic - segsC) / segsC);
        const z = (0.5 - t) * chord;
        const halfT = thick * 0.5 * (Math.sqrt(Math.max(0.001, t)) * (1 - t) * 2.55 + (1 - t) * 0.18);
        const midY = -camber * 4 * t * (1 - t) - spoon;
        pos.push(x, midY + (upper ? halfT : -halfT), z);
        uvs.push(ix / segsX, ic / (segsC * 2));
      }
    }
    for (let ix = 0; ix < segsX; ix++) {
      for (let ic = 0; ic < segsC * 2; ic++) {
        const a = ix * ring + ic, b = a + 1, c = (ix + 1) * ring + ic, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };

  const rwMain = makeWingElement(1.24, 0.255, 0.025, 0.022, 0.022);
  const rwMidFlap = makeWingElement(1.24, 0.145, 0.019, 0.016, 0.008);
  const rwTopFlap = makeWingElement(1.24, 0.140, 0.017, 0.015, 0.004);

  const makeCurvedRwEndplate = (s) => {
    const sh = new THREE.Shape();
    sh.moveTo(-0.22,  0.235);
    sh.lineTo( 0.16,  0.235);
    sh.quadraticCurveTo(0.20, 0.230, 0.21, 0.140);
    sh.quadraticCurveTo(0.23, 0.085, 0.265, 0.055);
    sh.lineTo( 0.265, -0.350);
    sh.quadraticCurveTo(0.260, -0.430, 0.165, -0.435);
    sh.bezierCurveTo(0.05, -0.435, -0.02, -0.375, -0.055, -0.255);
    sh.bezierCurveTo(-0.085, -0.155, -0.185, -0.105, -0.225, -0.015);
    sh.bezierCurveTo(-0.265,  0.075, -0.260,  0.220, -0.22,  0.235);
    sh.closePath();

    const geo = new THREE.ExtrudeGeometry(sh, {
      depth: 0.018,
      bevelEnabled: true,
      bevelThickness: 0.005,
      bevelSize: 0.005,
      bevelSegments: 3,
      curveSegments: 22,
    });
    geo.rotateY(Math.PI * 0.5);
    geo.translate(-0.009, 0, 0);

    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const ly = pos.getY(i);
      const lz = pos.getZ(i);
      const tLow = smoothstep(-0.02, -0.43, ly);
      const xCenter = s * (0.630 - 0.090 * tLow * tLow);
      const flare = s * 0.008 * smoothstep(0.05, 0.23, ly);
      pos.setX(i, xCenter + flare + lx);
      uv.setXY(i, (0.265 - lz) / 0.530, (ly + 0.435) / 0.670);
    }
    pos.needsUpdate = true;
    uv.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    return geo;
  };

  return {
    rwMain,
    rwMidFlap,
    rwTopFlap,
    rwEndplateL: makeCurvedRwEndplate(1),
    rwEndplateR: makeCurvedRwEndplate(-1),
  };
}

/**
 * 7. SCULPTED BODY-COLORED FIA 2026 HALO
 */
export function buildFia2026Halo() {
  const hoopCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.245, 0.640, -0.150),
    new THREE.Vector3(-0.278, 0.775,  0.030),
    new THREE.Vector3(-0.285, 0.875,  0.270),
    new THREE.Vector3(-0.252, 0.922,  0.485),
    new THREE.Vector3(-0.155, 0.925,  0.645),
    new THREE.Vector3( 0.000, 0.910,  0.715),
    new THREE.Vector3( 0.155, 0.925,  0.645),
    new THREE.Vector3( 0.252, 0.922,  0.485),
    new THREE.Vector3( 0.285, 0.875,  0.270),
    new THREE.Vector3( 0.278, 0.775,  0.030),
    new THREE.Vector3( 0.245, 0.640, -0.150),
  ]);

  const nS = 56, nR = 18, stride = nR + 1;
  const frames = hoopCurve.computeFrenetFrames(nS, false);
  const pos = [], uvs = [], idx = [];
  const p = new THREE.Vector3();
  const upVec = new THREE.Vector3(0, 1, 0);
  const side = new THREE.Vector3();
  const orthoUp = new THREE.Vector3();

  for (let i = 0; i <= nS; i++) {
    const t = i / nS;
    hoopCurve.getPointAt(t, p);
    const tang = frames.tangents[i];
    side.crossVectors(tang, upVec);
    if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
    side.normalize();
    orthoUp.crossVectors(side, tang).normalize();

    const frontBulk = Math.exp(-Math.pow((t - 0.5) / 0.16, 2));
    const rearFlare = Math.exp(-Math.pow(t / 0.10, 2)) + Math.exp(-Math.pow((1 - t) / 0.10, 2));
    const rHoriz = 0.022 + frontBulk * 0.008 + rearFlare * 0.010;
    const rVert  = 0.026 + frontBulk * 0.006 + rearFlare * 0.008;

    for (let j = 0; j <= nR; j++) {
      const a = (j / nR) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      pos.push(
        p.x + side.x * ca * rHoriz + orthoUp.x * sa * rVert,
        p.y + side.y * ca * rHoriz + orthoUp.y * sa * rVert,
        p.z + side.z * ca * rHoriz + orthoUp.z * sa * rVert
      );
      uvs.push(t, j / nR);
    }
  }
  for (let i = 0; i < nS; i++) {
    for (let j = 0; j < nR; j++) {
      const a = i * stride + j, b = a + 1, c = (i + 1) * stride + j, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const hoopGeo = new THREE.BufferGeometry();
  hoopGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  hoopGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  hoopGeo.setIndex(idx);
  hoopGeo.computeVertexNormals();

  const pilCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.675, 0.960),
    new THREE.Vector3(0, 0.745, 0.875),
    new THREE.Vector3(0, 0.840, 0.785),
    new THREE.Vector3(0, 0.910, 0.715),
  ]);
  const pS = 18, pR = 14, pStride = pR + 1;
  const pFrames = pilCurve.computeFrenetFrames(pS, false);
  const pPos = [], pUvs = [], pIdx = [];
  for (let i = 0; i <= pS; i++) {
    const t = i / pS;
    pilCurve.getPointAt(t, p);
    const tang = pFrames.tangents[i];
    const xAxis = new THREE.Vector3(1, 0, 0);
    const zAxis = new THREE.Vector3().crossVectors(xAxis, tang).normalize();
    const baseFlare = Math.pow(1 - t, 2.2);
    const rx = 0.017 + baseFlare * 0.024;
    const rz = 0.032 + baseFlare * 0.065;
    for (let j = 0; j <= pR; j++) {
      const a = (j / pR) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      pPos.push(
        p.x + xAxis.x * ca * rx + zAxis.x * sa * rz,
        p.y + xAxis.y * ca * rx + zAxis.y * sa * rz,
        p.z + xAxis.z * ca * rx + zAxis.z * sa * rz
      );
      pUvs.push(t, j / pR);
    }
  }
  for (let i = 0; i < pS; i++) {
    for (let j = 0; j < pR; j++) {
      const a = i * pStride + j, b = a + 1, c = (i + 1) * pStride + j, d = c + 1;
      pIdx.push(a, c, b, b, c, d);
    }
  }
  const pillarGeo = new THREE.BufferGeometry();
  pillarGeo.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3));
  pillarGeo.setAttribute('uv', new THREE.Float32BufferAttribute(pUvs, 2));
  pillarGeo.setIndex(pIdx);
  pillarGeo.computeVertexNormals();

  const merged = mergeUvGeos([hoopGeo, pillarGeo]);
  hoopGeo.dispose();
  pillarGeo.dispose();
  return merged;
}

/**
 * 8. FIA 2026 SMOOTH DOMED AERODYNAMIC WHEEL COVERS
 */
export function buildFia2026WheelCover(width, outSide) {
  const xRim = width * 0.448;
  const pts = [
    new THREE.Vector2(0.036, xRim - 0.028),
    new THREE.Vector2(0.056, xRim - 0.026),
    new THREE.Vector2(0.068, xRim - 0.012),
    new THREE.Vector2(0.090, xRim - 0.008),
    new THREE.Vector2(0.145, xRim - 0.002),
    new THREE.Vector2(0.196, xRim - 0.005),
    new THREE.Vector2(0.215, xRim - 0.012),
    new THREE.Vector2(0.226, xRim - 0.002),
    new THREE.Vector2(0.226, xRim - 0.024),
  ];
  const geo = new THREE.LatheGeometry(pts, 44);
  geo.rotateZ(outSide > 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, 0.5 + pos.getZ(i) / 0.46, 0.5 + pos.getY(i) / 0.46);
  }
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * 9. CURVED FIA 2026 WING MIRROR SHELL
 */
export function buildFia2026MirrorShell() {
  const sh = new THREE.Shape();
  const hw = 0.092, hh = 0.027, r = 0.013;
  sh.moveTo(-hw + r, -hh);
  sh.lineTo(hw - r, -hh);
  sh.quadraticCurveTo(hw, -hh, hw, -hh + r);
  sh.lineTo(hw * 0.94, hh - r);
  sh.quadraticCurveTo(hw * 0.92, hh, hw * 0.92 - r, hh);
  sh.lineTo(-hw * 0.92 + r, hh);
  sh.quadraticCurveTo(-hw * 0.92, hh, -hw * 0.94, hh - r);
  sh.lineTo(-hw, -hh + r);
  sh.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  const shell = new THREE.ExtrudeGeometry(sh, {
    depth: 0.058,
    bevelEnabled: true,
    bevelThickness: 0.010,
    bevelSize: 0.008,
    bevelSegments: 3,
  });
  shell.translate(0, 0, -0.029);

  const glass = new THREE.ShapeGeometry(sh, 8);
  glass.scale(0.88, 0.80, 1);
  const gPos = glass.attributes.position;
  const gUv = glass.attributes.uv;
  for (let i = 0; i < gPos.count; i++) {
    gUv.setXY(i, (gPos.getX(i) + 0.082) / 0.164, (gPos.getY(i) + 0.022) / 0.044);
  }
  gUv.needsUpdate = true;
  return { mirrorShell: shell, mirrorGlass: glass };
}

/**
 * 10. SCULPTED AERODYNAMIC MODERN F1 HELMET (Bell HP77 / Schuberth SF4 style — ZERO ball/sphere look!)
 * Features:
 *   - Angular protruding chinbar & tapered jaw cheeks (+Z forward!)
 *   - Recessed eyeport cavity with flush wrap-around metallic curved visor + Zylon brow strip!
 *   - Flattened lower neck skirt + rubber trim ring
 *   - Rear lower aerodynamic spoiler / ducktail wing (-Z) & top twin aero vents!
 * Preserves crown UV mapping (y=0..0.35 on top) so the existing crown helmet graphic reads cleanly from T-CAM!
 */
export function buildFia2026Helmet() {
  // Start from high-res sphere (radius 1) and sculpt into true modern F1 helmet shell!
  // Coordinate system: +Z = forward (chin/visor), -Z = rear (aero ducktail), +Y = top crown, ±X = temples/jaw!
  const shell = new THREE.SphereGeometry(0.135, 36, 26);
  const pos = shell.attributes.position;
  const uv = shell.attributes.uv;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const r = Math.hypot(x, y, z) || 1;
    const nx = x / r, ny = y / r, nz = z / r;

    // 1. Base anatomical proportions: sleeker laterally (0.94), elongated fore-aft (1.16)
    x *= 0.94;
    y *= 1.02;
    z *= 1.15;

    // 2. Sculpted protruding F1 chinbar (+Z, lower front: ny in [-0.75..+0.02], nz > 0.15)
    if (nz > 0.05 && ny < 0.12) {
      const chinFwd = smoothstep(0.12, -0.45, ny) * smoothstep(0.05, 0.72, nz);
      // Angular pointed aerodynamic chin nose!
      const centerPeak = Math.exp(-Math.pow(nx / 0.52, 2));
      z += chinFwd * (0.036 + 0.018 * centerPeak);
      // Sculpted lower chinbar lip & subtle vertical jaw crease
      y -= chinFwd * 0.016;
      // Taper lower jaw/cheeks cleanly inward so it's NOT a round ball!
      x *= 1 - chinFwd * 0.20;
    }

    // 3. Recessed eyeport indentation (ny in [-0.10..+0.34], nz > 0.30) so visor sits FLUSH inside the shell!
    if (nz > 0.22 && ny > -0.14 && ny < 0.38) {
      const eyeY = smoothstep(-0.14, -0.02, ny) * (1 - smoothstep(0.24, 0.36, ny));
      const eyeZ = smoothstep(0.22, 0.50, nz);
      const eyeMask = eyeY * eyeZ;
      x *= 1 - eyeMask * 0.045;
      z -= eyeMask * 0.008;
    }

    // 4. Swept aerodynamic rear crown & lower rear ducktail/collar ridge (-Z!)
    if (nz < -0.10) {
      const rearM = smoothstep(-0.10, -0.75, nz);
      // Subtle aerodynamic taper behind ears
      x *= 1 - rearM * 0.08;
      // Lower rear neck cutout flare (angled slightly upward at back for HANS collar clearance!)
      if (ny < -0.35) {
        y += smoothstep(-0.35, -0.90, ny) * rearM * 0.022;
      }
      // Subtle rear aero ducktail spoiler crest around ny ≈ -0.12
      const tailCrest = Math.exp(-Math.pow((ny + 0.14) / 0.22, 2)) * Math.exp(-Math.pow(nx / 0.65, 2));
      z -= tailCrest * rearM * 0.018;
    }

    // 5. Flatten lower neck opening bottom cleanly (y >= -0.128)
    if (ny < -0.68) {
      const botM = smoothstep(-0.68, -0.98, ny);
      y = y * (1 - botM * 0.42) - 0.055 * botM * 0.42;
      x *= 1 - botM * 0.12;
    }

    // 6. Subtle twin top-crown aero ridge creases
    if (ny > 0.55) {
      const ridge = Math.exp(-Math.pow((Math.abs(nx) - 0.34) / 0.14, 2)) * smoothstep(0.55, 0.85, ny);
      y += ridge * 0.004;
    }

    pos.setXYZ(i, x, y, z);

    // Align UVs cleanly so top crown maps upright to getHelmetCrownTexture() (matching previous rotation.y = PI/2!)
    const uAng = Math.atan2(x, z); // 0 at front +Z
    uv.setXY(i, (uAng / (Math.PI * 2) + 0.75) % 1, Math.acos(Math.max(-1, Math.min(1, ny))) / Math.PI);
  }
  pos.needsUpdate = true;
  uv.needsUpdate = true;
  shell.computeVertexNormals();

  // Flush wrap-around curved F1 polycarbonate visor (conforms tightly to the sculpted eyeport!)
  const makeVisorArc = (yMin, yMax, rScale, zOff) => {
    const segU = 28, segV = 8;
    const vPos = [], vUv = [], vIdx = [];
    for (let iv = 0; iv <= segV; iv++) {
      const tv = iv / segV;
      const phi = yMin + (yMax - yMin) * tv; // polar angle from +Y
      const sp = Math.sin(phi), cp = Math.cos(phi);
      for (let iu = 0; iu <= segU; iu++) {
        const tu = iu / segU;
        const az = (tu * 2 - 1) * 1.18; // ±67° wrap-around!
        const sx = Math.sin(az) * sp;
        const cz = Math.cos(az) * sp;
        const vx = sx * 0.135 * 0.94 * rScale;
        const vy = cp * 0.135 * 1.02 * rScale;
        const vz = cz * 0.135 * 1.15 * rScale + zOff;
        vPos.push(vx, vy, vz);
        vUv.push(tu, tv);
      }
    }
    const st = segU + 1;
    for (let iv = 0; iv < segV; iv++) {
      for (let iu = 0; iu < segU; iu++) {
        const a = iv * st + iu, b = a + 1, c = (iv + 1) * st + iu, d = c + 1;
        vIdx.push(a, c, b, b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(vPos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(vUv, 2));
    g.setIndex(vIdx);
    g.computeVertexNormals();
    return g;
  };

  // Main tinted mirror visor (lower eyeport) + FIA Zylon protective brow strip above it!
  const visor = makeVisorArc(1.24, 1.66, 0.995, 0.004);
  const zylonStrip = makeVisorArc(1.13, 1.25, 1.005, 0.005);

  // Rear transparent/painted aerodynamic spoiler winglet wrapping cleanly around the rear tail!
  const spoiler = makeVisorArc(1.52, 1.80, 1.06, -0.010);
  spoiler.rotateY(Math.PI);

  return { shell, visor, zylonStrip, spoiler };
}
