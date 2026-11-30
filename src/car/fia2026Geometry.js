import * as THREE from 'three';

/**
 * FIA 2026 Concept Car — v5 Class-A Precision Parametric Geometry Module
 * Engineered directly against all 10 official FIA 2026 press views + Reviewer Round 2 specifications:
 *   1. SINGLE CONTINUOUS UNIFIED BODY MESH: Thin flush wide flat-deck spoon nose -> silky U-cockpit w/ dedicated
 *      spline-lofted smooth rolled cockpit coaming bezel + integrated flush headrest (ZERO jagged cutout!) ->
 *      lush elliptical-teardrop full-width sidepods w/ FULL convex lower belly dropping cleanly to floor ->
 *      generous soft shoulder fillet -> slim flat-sided dorsal spine extended cleanly to z=-1.86 -> blunt tail!
 *   2. FLUSH thin-walled narrow horseshoe/inverted-U hollow airbox intake sitting cleanly on roll hoop (NO stovepipe!).
 *   3. Smooth rolled-in wide horizontal-D sidepod intake shroud + deep pitch-black cavity (NO mesh tearing!).
 *   4. Trimmed rear-set carbon floor + TALL (~40% tire height) vertical-leading-edge curving 3D in-wash bargeboard!
 *   5. TALL inward-cambered curved front wing endplates (~65% tire OD) + LOW crisp inverted-arch longer outwash
 *      footplates (NO elf-shoe curl!) + cambered deep-chord 3-element blades!
 *   6. Smoothly rolled organic upper rear wing-to-endplate corners + tire-hugging lower curved endplates!
 *   7. Lowered sleek aero Halo w/ smooth rear shoulder fairing blends + angular Bell HP77 F1 helmet!
 */

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Monotone Cubic Hermite (Fritsch-Carlson PCHIP) 1D interpolator (C1 smooth, ZERO overshoot!) */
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
    return (2 * t3 - 3 * t2 + 1) * ys[lo]
      + (t3 - 2 * t2 + t) * dx * m[lo]
      + (-2 * t3 + 3 * t2) * ys[lo + 1]
      + (t3 - t2) * dx * m[lo + 1];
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
 * 1. SINGLE CONTINUOUS UNIFIED FIA 2026 BODY SHELL (v5 Class-A)!
 *   - Sleek thinned spoon nose resting flush onto front wing center valley (Refs 2, 3, 7, 8!)
 *   - Lush full-bellied elliptical-teardrop sidepod Top planform (max width 0.842m shifted cleanly to z=-0.35!)
 *   - FULL DEEP CONVEX LOWER SIDEPOD BELLY dropping cleanly down to ~1.5cm above floor (ZERO caved-in void/crease!)
 *   - Generous smooth roll-hoop shoulder fillet -> SLIM dorsal spine extended cleanly to z=-1.86 -> compact step -> blunt tail!
 */
export function buildFia2026UnifiedBody() {
  const ctrl = [
    // Thin sleek flat-deck spoon nose tip resting flush onto central gull-wing valley (Refs 2, 3, 7, 8!)
    { z:  2.905, wMax: 0.028, yBot: 0.096, yDeck: 0.114, dorsalH: 0.000, dorsalW: 0.020, uc: 0.00, podMix: 0.00 },
    { z:  2.878, wMax: 0.114, yBot: 0.090, yDeck: 0.138, dorsalH: 0.000, dorsalW: 0.080, uc: 0.00, podMix: 0.00 },
    { z:  2.785, wMax: 0.146, yBot: 0.098, yDeck: 0.200, dorsalH: 0.000, dorsalW: 0.100, uc: 0.00, podMix: 0.00 },
    { z:  2.590, wMax: 0.168, yBot: 0.130, yDeck: 0.315, dorsalH: 0.000, dorsalW: 0.115, uc: 0.00, podMix: 0.00 },
    { z:  2.280, wMax: 0.188, yBot: 0.178, yDeck: 0.440, dorsalH: 0.000, dorsalW: 0.125, uc: 0.00, podMix: 0.00 },
    { z:  1.920, wMax: 0.206, yBot: 0.214, yDeck: 0.542, dorsalH: 0.000, dorsalW: 0.135, uc: 0.00, podMix: 0.00 },
    // Front axle (z=+1.68): taut single convex arch from nose tip to cockpit bulkhead (Ref 2!)
    { z:  1.680, wMax: 0.220, yBot: 0.222, yDeck: 0.598, dorsalH: 0.000, dorsalW: 0.145, uc: 0.00, podMix: 0.00 },
    { z:  1.280, wMax: 0.252, yBot: 0.205, yDeck: 0.650, dorsalH: 0.000, dorsalW: 0.165, uc: 0.00, podMix: 0.00 },
    { z:  0.900, wMax: 0.290, yBot: 0.150, yDeck: 0.668, dorsalH: 0.000, dorsalW: 0.190, uc: 0.00, podMix: 0.00 },
    // Front cockpit rim (z=+0.72) -> lush sweeping sidepod shoulders starting behind mirrors (Ref 8 Top!)
    { z:  0.620, wMax: 0.320, yBot: 0.095, yDeck: 0.656, dorsalH: 0.000, dorsalW: 0.190, uc: 0.02, podMix: 0.06 },
    { z:  0.440, wMax: 0.485, yBot: 0.072, yDeck: 0.642, dorsalH: 0.000, dorsalW: 0.185, uc: 0.10, podMix: 0.45 },
    { z:  0.200, wMax: 0.695, yBot: 0.060, yDeck: 0.626, dorsalH: 0.000, dorsalW: 0.175, uc: 0.14, podMix: 0.85 },
    { z: -0.080, wMax: 0.818, yBot: 0.056, yDeck: 0.608, dorsalH: 0.000, dorsalW: 0.155, uc: 0.13, podMix: 0.98 },
    // Peak lush teardrop width (0.842m) shifted smoothly behind cockpit (z=-0.35), FULL deep convex belly down to floor!
    // Keep dorsalH low ahead of z=-0.46 so the flush hollow horseshoe airbox throat is 100% open pitch black!
    { z: -0.350, wMax: 0.842, yBot: 0.055, yDeck: 0.592, dorsalH: 0.030, dorsalW: 0.115, uc: 0.12, podMix: 1.00 },
    { z: -0.490, wMax: 0.834, yBot: 0.055, yDeck: 0.580, dorsalH: 0.180, dorsalW: 0.112, uc: 0.12, podMix: 1.00 },
    // Smooth generous shoulder fillet rising seamlessly behind airbox into SLIM flat-sided dolphin engine cover spine!
    { z: -0.620, wMax: 0.816, yBot: 0.056, yDeck: 0.566, dorsalH: 0.436, dorsalW: 0.114, uc: 0.12, podMix: 1.00 },
    { z: -0.920, wMax: 0.745, yBot: 0.058, yDeck: 0.534, dorsalH: 0.412, dorsalW: 0.110, uc: 0.13, podMix: 1.00 },
    { z: -1.260, wMax: 0.618, yBot: 0.064, yDeck: 0.492, dorsalH: 0.368, dorsalW: 0.098, uc: 0.14, podMix: 0.98 },
    { z: -1.580, wMax: 0.440, yBot: 0.078, yDeck: 0.446, dorsalH: 0.312, dorsalW: 0.082, uc: 0.11, podMix: 0.84 },
    // Extended sleek dorsal spine reaching cleanly to just ahead of rear axle (z=-1.84) before compact Ref 2 dorsal step!
    { z: -1.800, wMax: 0.285, yBot: 0.122, yDeck: 0.425, dorsalH: 0.252, dorsalW: 0.068, uc: 0.05, podMix: 0.54 },
    { z: -1.910, wMax: 0.210, yBot: 0.195, yDeck: 0.455, dorsalH: 0.092, dorsalW: 0.068, uc: 0.00, podMix: 0.22 },
    // Compact blunt rectangular-oval gearbox/exhaust tail between rear wishbones (Refs 6 & 8!)
    { z: -2.040, wMax: 0.148, yBot: 0.285, yDeck: 0.495, dorsalH: 0.025, dorsalW: 0.072, uc: 0.00, podMix: 0.04 },
    { z: -2.140, wMax: 0.116, yBot: 0.328, yDeck: 0.502, dorsalH: 0.004, dorsalW: 0.074, uc: 0.00, podMix: 0.00 },
  ];

  const zs = ctrl.map((c) => c.z);
  const fWMax  = buildPchip(zs, ctrl.map((c) => c.wMax));
  const fYBot  = buildPchip(zs, ctrl.map((c) => c.yBot));
  const fYDeck = buildPchip(zs, ctrl.map((c) => c.yDeck));
  const fDH    = buildPchip(zs, ctrl.map((c) => c.dorsalH));
  const fDW    = buildPchip(zs, ctrl.map((c) => c.dorsalW));
  const fUc    = buildPchip(zs, ctrl.map((c) => c.uc));
  const fPM    = buildPchip(zs, ctrl.map((c) => c.podMix));

  // Extra-dense longitudinal sampling across nose tip, cockpit cutout, roll-hoop fillet, and rear dorsal step!
  const sampleZs = [];
  const pushSpan = (z0, z1, steps) => {
    for (let k = 0; k < steps; k++) sampleZs.push(z0 + ((z1 - z0) * k) / steps);
  };
  pushSpan(2.905, 2.78, 8);
  pushSpan(2.78, 2.15, 10);
  pushSpan(2.15, 0.86, 16);
  pushSpan(0.86, -0.18, 34); // ultra-dense around cockpit & sidepod sweep!
  pushSpan(-0.18, -0.68, 18); // silky roll-hoop shoulder transition!
  pushSpan(-0.68, -1.72, 24);
  pushSpan(-1.72, -1.96, 12); // crisp compact Ref 2 rear dorsal step!
  pushSpan(-1.96, -2.14, 6);
  sampleZs.push(-2.14);

  const nS = sampleZs.length;
  const radialSegs = 96; // 96 radial segments -> silky Class-A reflections & smooth cockpit/shoulder transitions!
  const ring = radialSegs + 1;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i < nS; i++) {
    const z = sampleZs[i];
    const vCoord = (2.905 - z) / (2.905 - (-2.14));
    const wMax = Math.max(0.012, fWMax(z));
    const yBot = fYBot(z);
    const yDeck = fYDeck(z);
    const dorsalH = Math.max(0, fDH(z));
    const dorsalW = Math.max(0.02, fDW(z));
    const uc = Math.max(0, fUc(z));
    const pm = Math.max(0, Math.min(1, fPM(z)));

    const cy = 0.5 * (yBot + yDeck);
    const ry = Math.max(0.008, 0.5 * (yDeck - yBot));

    // Gentle smooth forward chin undercut ONLY below y=0.34 behind bargeboard (ZERO mid-height void or sawtooth tear!)
    const frontChinMask = smoothstep(0.18, 0.42, z) * (1 - smoothstep(0.50, 0.64, z));

    for (let j = 0; j <= radialSegs; j++) {
      const uCoord = j / radialSegs;
      const a = uCoord * Math.PI * 2; // 0=+X left, PI/2=+Y top spine, PI=-X right, 3PI/2=-Y belly
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const isTop = sa >= 0;

      // Full convex super-ellipse: crisp flat-deck nose (p=3.2) transitioning to lush convex full-bellied sidepod (p=2.55)!
      const pTop = 3.2 - pm * 0.62;
      const pBot = 3.1 - pm * 0.55;
      const p = isTop ? pTop : pBot;
      const sx = Math.sign(ca) * Math.pow(Math.abs(ca), 2 / p);
      const sy = Math.sign(sa) * Math.pow(Math.abs(sa), 2 / p);

      let px = sx * wMax;
      let py = cy + sy * ry;

      // A. SLIM FLAT-SIDED DOLPHIN ENGINE COVER SPINE + GENEROUS SILKY CONCAVE SHOULDER FILLET (C1-CONTINUOUS AT EQUATOR!)
      // Multiply upper-deck offsets by smooth `sy` weight (0 at sa=0 equator -> 1 across top deck) so py(0+) === py(0-)!
      // Completely eliminates ANY horizontal mid-flank ledge, step, or shadow void along the sidepods!
      if (isTop && dorsalH > 0.001) {
        const ax = Math.abs(px);
        const uSpine = ax / Math.max(0.055, dorsalW * 1.48);
        const coreSpine = Math.exp(-Math.pow(uSpine, 2.25));
        const softFillet = Math.exp(-Math.pow(ax / Math.max(0.14, dorsalW * 3.10), 2.0)) * 0.16;
        const spineShape = Math.min(1.0, coreSpine * 0.88 + softFillet);
        const outerDrop = Math.pow(Math.min(1, ax / Math.max(0.28, wMax)), 2.2) * 0.065 * pm;
        const topBlend = Math.pow(Math.max(0, sy), 0.75); // 0 cleanly at equator -> 1 on top deck!
        py = cy + sy * ry + topBlend * (dorsalH * spineShape - outerDrop);
      } else if (isTop && pm > 0.01) {
        // Gentle downward sweep across outer sidepod upper shoulder beside cockpit (0 at equator -> smooth C1!)
        const ax = Math.abs(px);
        const outerT = smoothstep(0.28, Math.max(0.34, wMax), ax);
        const topBlend = Math.pow(Math.max(0, sy), 0.75);
        py -= topBlend * outerT * outerT * 0.052 * pm;
      }

      // B. TAUT, SUBTLE LOWER SIDEPOD UNDERCUT ONLY NEAR FLOOR (ONE UNBROKEN CONVEX C-CURVE DOWN TO FLOOR!)
      if (!isTop && uc > 0.001) {
        const axFrac = Math.abs(sx);
        const bottomOnly = Math.pow(Math.max(0, -sa), 1.95) * Math.sin(Math.min(1, -sa) * Math.PI);
        px *= 1 - uc * bottomOnly * axFrac;
      }

      // C. SUBTLE FORWARD CHIN UNDERCUT + HIDDEN INTAKE CAVITY RECESS (so unifiedBody NEVER plugs the dark sidepod air intake!)
      // Strictly tucked behind the smooth 32-seg rolled inlet.lip bezel -> 100% open 26cm-deep pitch-black throat, ZERO sawtooth!
      if (z > 0.16 && z < 0.64 && Math.abs(px) > 0.285) {
        const outM = smoothstep(0.285, 0.40, Math.abs(px));
        // 1. Open hollow recess strictly inside the intake mouth footprint (py in 0.34..0.54, z in 0.20..0.60)
        const mouthZ = smoothstep(0.18, 0.30, z) * (1 - smoothstep(0.55, 0.63, z));
        const mouthY = smoothstep(0.32, 0.38, py) * (1 - smoothstep(0.50, 0.555, py));
        const cavityPull = mouthZ * mouthY * outM;
        if (cavityPull > 0.001) {
          const targetX = Math.sign(px) * 0.275;
          px = px * (1 - cavityPull * 0.96) + targetX * (cavityPull * 0.96);
        }
        // 2. Subtle forward chin undercut strictly below bargeboard height (keeps lower convex sidepod belly unbroken!)
        if (frontChinMask > 0.001 && Math.abs(px) > 0.34 && py < 0.28) {
          const lowM = smoothstep(0.28, 0.08, py);
          px *= 1 - frontChinMask * outM * lowM * 0.14;
        }
      }

      // D. SMOOTH ROUNDED U-SHAPED COCKPIT OPENING (covered cleanly by dedicated spline-lofted coaming rim bezel!)
      if (py > 0.36 && z > -0.18 && z < 0.82 && Math.abs(px) < 0.31) {
        const zIn = smoothstep(-0.16, 0.04, z) * (1 - smoothstep(0.62, 0.80, z));
        const wellHW = 0.188 + 0.036 * smoothstep(0.76, 0.16, z);
        const xIn = 1 - smoothstep(wellHW - 0.065, wellHW + 0.065, Math.abs(px));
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

  // Smooth nose cap & blunt exhaust rear bulkhead cap
  const fCenter = positions.length / 3;
  positions.push(0, 0.5 * (ctrl[0].yBot + ctrl[0].yDeck), ctrl[0].z + 0.004);
  uvs.push(0.25, 0);
  for (let j = 0; j < radialSegs; j++) indices.push(fCenter, j, j + 1);

  const rCenter = positions.length / 3;
  const last = ctrl[ctrl.length - 1];
  const base = (nS - 1) * ring;
  positions.push(0, 0.5 * (last.yBot + last.yDeck), last.z);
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
 * 1b. CLEAN SPLINE-LOFTED COCKPIT COAMING BEZEL + INTEGRATED FLUSH HIGH-DENSITY HEADREST SURROUND!
 * Completely eliminates jagged quad-cut edges around the cockpit opening & replaces the floating black donut!
 */
export function buildFia2026CockpitRim() {
  // Smooth closed U-loop tracing exact FIA 2026 cockpit aperture edge!
  const rimCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3( 0.000, 0.646,  0.765),
    new THREE.Vector3( 0.148, 0.644,  0.700),
    new THREE.Vector3( 0.218, 0.624,  0.480),
    new THREE.Vector3( 0.236, 0.610,  0.220),
    new THREE.Vector3( 0.212, 0.614, -0.045),
    new THREE.Vector3( 0.125, 0.628, -0.185),
    new THREE.Vector3( 0.000, 0.634, -0.225),
    new THREE.Vector3(-0.125, 0.628, -0.185),
    new THREE.Vector3(-0.212, 0.614, -0.045),
    new THREE.Vector3(-0.236, 0.610,  0.220),
    new THREE.Vector3(-0.218, 0.624,  0.480),
    new THREE.Vector3(-0.148, 0.644,  0.700),
  ], true);

  const loftStrip = (curve, closed, nS, profPts) => {
    const nR = profPts.length;
    const stride = nR + 1;
    const pos = [], uvs = [], idx = [];
    const p = new THREE.Vector3();
    const tang = new THREE.Vector3();
    const upVec = new THREE.Vector3(0, 1, 0);
    const out = new THREE.Vector3();
    const up = new THREE.Vector3();

    for (let i = 0; i <= nS; i++) {
      const t = i / nS;
      curve.getPointAt(t % 1, p);
      curve.getTangentAt(t % 1, tang);
      // Outward normal away from cockpit center (0, 0.55, 0.28)
      out.set(p.x, 0, p.z - 0.28);
      if (out.lengthSq() < 1e-4) out.set(0, 0, 1);
      // Project perpendicular to tangent
      out.addScaledVector(tang, -out.dot(tang)).normalize();
      up.copy(upVec).addScaledVector(tang, -upVec.dot(tang)).normalize();

      for (let j = 0; j <= nR; j++) {
        const [ro, ry] = profPts[j % nR];
        pos.push(
          p.x + out.x * ro + up.x * ry,
          p.y + out.y * ro + up.y * ry,
          p.z + out.z * ro + up.z * ry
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
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };

  // Smooth automotive rolled body-colored outer lip blending seamlessly into unified body + turning down inside tub!
  const outerProf = [
    [ 0.068, -0.024],
    [ 0.048, -0.002],
    [ 0.020,  0.012],
    [-0.006,  0.010],
    [-0.022, -0.010],
    [-0.026, -0.055],
    [ 0.025, -0.060],
  ];
  const cockpitRim = loftStrip(rimCurve, true, 72, outerProf);

  // Flush sculpted U-shaped high-density FIA Alcantara headrest bolster nested cleanly INSIDE rear cockpit arc!
  const hrCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3( 0.198, 0.592,  0.340),
    new THREE.Vector3( 0.206, 0.596,  0.160),
    new THREE.Vector3( 0.184, 0.606, -0.030),
    new THREE.Vector3( 0.110, 0.620, -0.155),
    new THREE.Vector3( 0.000, 0.628, -0.190),
    new THREE.Vector3(-0.110, 0.620, -0.155),
    new THREE.Vector3(-0.184, 0.606, -0.030),
    new THREE.Vector3(-0.206, 0.596,  0.160),
    new THREE.Vector3(-0.198, 0.592,  0.340),
  ], false);
  const hrProf = [
    [ 0.016,  0.014],
    [-0.008,  0.022],
    [-0.036,  0.014],
    [-0.048, -0.012],
    [-0.038, -0.068],
    [ 0.016, -0.068],
  ];
  const headrest = loftStrip(hrCurve, false, 44, hrProf);

  return { cockpitRim, headrest };
}

/**
 * 2. FLUSH NARROW THIN-WALLED HORSESHOE / INVERTED-U HOLLOW AIRBOX INTAKE (v5 — NO STOVEPIPE OVERHANG!)
 * Pulled rearward ~13cm so mouth sits cleanly FLUSH on the front face of the roll hoop with only a ~2.5cm brow visor!
 */
export function buildFia2026AirboxIntake() {
  const segs = 40;
  const makeHorseshoe = ({ rxTop, rxBot, yBot, yTop, zTop, zBot }) => {
    const pts = [];
    const cy = 0.5 * (yBot + yTop);
    const ry = 0.5 * (yTop - yBot);
    for (let k = 0; k < segs; k++) {
      const a = (k / segs) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const isTop = sa >= 0;
      const p = isTop ? 2.10 : 3.2;
      const sx = Math.sign(ca) * Math.pow(Math.abs(ca), 2 / p);
      const sy = Math.sign(sa) * Math.pow(Math.abs(sa), 2 / p);
      const tY = 0.5 * (sy + 1);
      const rx = rxBot + (rxTop - rxBot) * tY;
      const x = sx * rx;
      const y = cy + sy * ry;
      const z = zBot + (zTop - zBot) * tY;
      pts.push([x, y, z]);
    }
    return pts;
  };

  const loft = (rings, { flip = false, capBack = false } = {}) => {
    const nR = rings.length, nV = rings[0].length, st = nV + 1;
    const pos = [], uvs = [], idx = [];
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
        const a = i * st + j, b = a + 1, c = (i + 1) * st + j, d = c + 1;
        if (flip) idx.push(a, b, c, b, d, c);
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
      const base = (nR - 1) * st;
      for (let j = 0; j < nV; j++) {
        if (flip) idx.push(ci, base + j, base + j + 1);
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

  // FLUSH thin-walled narrow horseshoe mouth (pulled ~13cm aft to z=-0.295..-0.320 — only 2.5cm brow rake, ZERO stovepipe!)
  const rOutFront = makeHorseshoe({ rxTop: 0.088, rxBot: 0.108, yBot: 0.745, yTop: 1.002, zTop: -0.292, zBot: -0.320 });
  const rOutMid   = makeHorseshoe({ rxTop: 0.098, rxBot: 0.122, yBot: 0.695, yTop: 1.008, zTop: -0.450, zBot: -0.460 });
  const rOutBlend = makeHorseshoe({ rxTop: 0.112, rxBot: 0.138, yBot: 0.585, yTop: 0.996, zTop: -0.680, zBot: -0.680 });
  const rInLip    = makeHorseshoe({ rxTop: 0.078, rxBot: 0.097, yBot: 0.757, yTop: 0.990, zTop: -0.293, zBot: -0.321 });
  const rInMid    = makeHorseshoe({ rxTop: 0.074, rxBot: 0.092, yBot: 0.755, yTop: 0.982, zTop: -0.360, zBot: -0.380 });
  const rInDeep   = makeHorseshoe({ rxTop: 0.064, rxBot: 0.080, yBot: 0.748, yTop: 0.955, zTop: -0.545, zBot: -0.545 });

  // Flush vertical-raked roll-hoop pedestal blending smoothly down from the airbox chin into the rear headrest bulkhead!
  const pTop  = makeHorseshoe({ rxTop: 0.096, rxBot: 0.112, yBot: 0.715, yTop: 0.768, zTop: -0.318, zBot: -0.312 });
  const pMid  = makeHorseshoe({ rxTop: 0.114, rxBot: 0.140, yBot: 0.610, yTop: 0.745, zTop: -0.335, zBot: -0.290 });
  const pBack = makeHorseshoe({ rxTop: 0.128, rxBot: 0.165, yBot: 0.560, yTop: 0.765, zTop: -0.640, zBot: -0.640 });

  const airboxOuterRaw = loft([rOutFront, rOutMid, rOutBlend], { capBack: true });
  const airboxPedestal = loft([pTop, pMid, pBack], { capBack: true });
  const airboxOuter = mergeUvGeos([airboxOuterRaw, airboxPedestal]);
  airboxOuterRaw.dispose();
  airboxPedestal.dispose();

  return {
    airboxOuter,
    airboxLip: loft([rInMid, rInLip, rOutFront], { flip: false }),
    airboxDuct: loft([rInMid, rInDeep], { flip: true, capBack: true }),
  };
}

/**
 * 3. CLEAN ROLLED-IN WIDE HORIZONTAL-D SIDEPOD RADIATOR INTAKE (v5 — +30% wider, -5.5cm lower, ZERO sawtooth!)
 * Sculpted smooth rolled body-colored overbite intake lip seamlessly resting on the swept unified sidepod brow,
 * framing a deep unobstructed pitch-black horizontal-D cavity (Refs 3, 4, 7, 9)!
 */
export function buildFia2026SidepodIntake(s) {
  const nV = 32;
  const makeD = (xIn, xOut, yBot, yTop, zIn, zOut, zBotBack) => {
    const cx = 0.5 * (xIn + xOut), rx = 0.5 * (xOut - xIn);
    const cy = 0.5 * (yBot + yTop), ry = 0.5 * (yTop - yBot);
    const pts = [];
    for (let k = 0; k < nV; k++) {
      const a = (k / nV) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const sx = Math.sign(ca) * Math.pow(Math.abs(ca), 0.64);
      const sy = Math.sign(sa) * Math.pow(Math.abs(sa), 0.78);
      const xAbs = cx + sx * rx;
      const uOut = Math.max(0, Math.min(1, (xAbs - xIn) / Math.max(1e-4, xOut - xIn)));
      // Sleek downward outer sweep matching Ref 3 & Ref 7 overbite sidepod brow!
      const arch = Math.sin(uOut * Math.PI) * 0.020 - uOut * 0.028;
      const y = cy + sy * ry + arch;
      const z = zIn + (zOut - zIn) * Math.pow(uOut, 1.08) - (sa < 0 ? (-sa) * zBotBack : 0);
      pts.push([s * xAbs, y, z]);
    }
    if (s < 0) pts.reverse();
    return pts;
  };
  const loft = (rings, flip = false, capBack = false) => {
    const nR = rings.length, st = nV + 1;
    const pos = [], uvs = [], idx = [];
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
        const a = i * st + j, b = a + 1, c = (i + 1) * st + j, d = c + 1;
        if (flip) idx.push(a, b, c, b, d, c);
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
      const base = (nR - 1) * st;
      for (let j = 0; j < nV; j++) {
        if (flip) idx.push(ci, base + j, base + j + 1);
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

  // Sculpted FIA 2026 Overbite Horizontal-D Sidepod Air Intake (Refs 3, 4, 5, 7, 9!):
  // Wide 38cm x 19cm unmistakable hollow pitch-black cavity framed by a smooth rolled painted overbite brow lip
  // extending ~8.5cm further forward at top than bottom, blending seamlessly flush into the 38° swept sidepod shoulder!
  const rBlend = makeD(0.272, 0.690, 0.325, 0.578, 0.410, 0.085, 0.030);
  const rLip   = makeD(0.282, 0.672, 0.348, 0.556, 0.595, 0.285, 0.085);
  const rIn    = makeD(0.296, 0.654, 0.362, 0.540, 0.584, 0.276, 0.078);
  const rMid   = makeD(0.305, 0.625, 0.370, 0.530, 0.475, 0.205, 0.045);
  const rDeep  = makeD(0.312, 0.575, 0.378, 0.515, 0.245, 0.065, 0.015);

  return {
    lip: loft([rMid, rIn, rLip, rBlend], false, false),
    throat: loft([rIn, rMid, rDeep], true, true),
    mouthFace: loft([rMid, rDeep], false, true),
  };
}

/**
 * 4. TRIMMED REAR-SET CARBON FLOOR + TALL (~40% TIRE HEIGHT) CURVING 3D IN-WASH BARGEBOARD & FLOOR-EDGE SCROLL!
 * Directly matches Refs 1, 2, 4, 5, 6, 8, 9:
 *   - Protruding grey front floor apron COMPLETELY REMOVED (floor starts cleanly beneath sidepods at z=+0.52 -> +0.02!)
 *   - TALL (~0.40m world height = ~40% tire OD!) vertical-leading-edge curving dark satin-carbon in-wash bargeboard
 *     whose gently convex top curve sweeps smoothly down & inward behind a crisp cutaway notch into the floor-edge scroll!
 */
export function buildFia2026FloorAndBargeboard() {
  // Trimmed carbon floor perimeter (NO protruding front apron ahead of sidepods — exact Ref 8 Top view!)
  const flShape = new THREE.Shape();
  flShape.moveTo(-0.31,  0.52);
  flShape.quadraticCurveTo(-0.62,  0.42, -0.842,  0.02);
  flShape.lineTo(-0.848, -1.36);
  flShape.quadraticCurveTo(-0.78, -1.56, -0.52, -1.76);
  flShape.lineTo(-0.46, -2.02);
  flShape.lineTo( 0.46, -2.02);
  flShape.lineTo( 0.52, -1.76);
  flShape.quadraticCurveTo( 0.78, -1.56,  0.848, -1.36);
  flShape.lineTo( 0.842,  0.02);
  flShape.quadraticCurveTo( 0.62,  0.42,  0.31,  0.52);
  flShape.closePath();

  const floor = new THREE.ExtrudeGeometry(flShape, {
    depth: 0.018,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.005,
    bevelSegments: 2,
  });
  floor.rotateX(Math.PI * 0.5);

  const makeLoftedBlade = (s, ctrlPts, nS = 26, nH = 8, curlAmp = 0.020) => {
    const sz = ctrlPts.map((p) => p.z);
    const fxB = buildPchip(sz, ctrlPts.map((p) => p.xBot));
    const fxT = buildPchip(sz, ctrlPts.map((p) => p.xTop));
    const fyB = buildPchip(sz, ctrlPts.map((p) => p.yBot));
    const fyT = buildPchip(sz, ctrlPts.map((p) => p.yTop));
    const fTh = buildPchip(sz, ctrlPts.map((p) => p.thick));
    const z0 = ctrlPts[0].z, z1 = ctrlPts[ctrlPts.length - 1].z;

    const ringPts = nH * 2;
    const stride = ringPts + 1;
    const pos = [], uvs = [], idx = [];
    for (let i = 0; i < nS; i++) {
      const v = i / (nS - 1);
      const z = z0 + (z1 - z0) * v;
      const xB = fxB(z), xT = fxT(z), yB = fyB(z), yT = fyT(z), ht = fTh(z) * 0.5;
      const ring = [];
      for (let k = 0; k < nH; k++) {
        const t = k / (nH - 1);
        const curl = Math.sin(t * Math.PI) * curlAmp;
        ring.push([s * (xB + (xT - xB) * t + curl + ht), yB + (yT - yB) * t, z]);
      }
      for (let k = nH - 1; k >= 0; k--) {
        const t = k / (nH - 1);
        const curl = Math.sin(t * Math.PI) * curlAmp;
        ring.push([s * (xB + (xT - xB) * t + curl - ht), yB + (yT - yB) * t, z]);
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
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };

  const makeBargeboardAndScroll = (s) => {
    // Part A: TALL (~42% tire height!) vertical-leading-edge curving 3D in-wash bargeboard w/ sleek CONVEX top arch!
    // Matches Refs 1, 2, 4, 5, 6, 8, 9 cleanly — NO blocky rectangular floor shelf!
    const inwashVane = makeLoftedBlade(s, [
      { z:  1.08, xBot: 0.900, xTop: 0.925, yBot: 0.044, yTop: 0.398, thick: 0.017 },
      { z:  0.94, xBot: 0.875, xTop: 0.900, yBot: 0.044, yTop: 0.390, thick: 0.018 },
      { z:  0.74, xBot: 0.825, xTop: 0.840, yBot: 0.045, yTop: 0.345, thick: 0.017 },
      { z:  0.50, xBot: 0.755, xTop: 0.755, yBot: 0.046, yTop: 0.260, thick: 0.015 },
      { z:  0.26, xBot: 0.680, xTop: 0.675, yBot: 0.048, yTop: 0.160, thick: 0.014 },
      { z:  0.08, xBot: 0.625, xTop: 0.620, yBot: 0.050, yTop: 0.095, thick: 0.012 },
    ], 26, 8, 0.022);

    // Subtle slim horizontal floor-foot vane ONLY tucked along bottom edge of bargeboard (Ref 4 & Ref 5!)
    const footBlade = makeLoftedBlade(s, [
      { z:  1.08, xBot: 0.740, xTop: 0.905, yBot: 0.044, yTop: 0.056, thick: 0.012 },
      { z:  0.80, xBot: 0.680, xTop: 0.845, yBot: 0.044, yTop: 0.056, thick: 0.012 },
      { z:  0.48, xBot: 0.560, xTop: 0.760, yBot: 0.045, yTop: 0.055, thick: 0.012 },
      { z:  0.15, xBot: 0.520, xTop: 0.665, yBot: 0.046, yTop: 0.055, thick: 0.012 },
    ], 16, 4, 0.004);

    // Part B: Continuous Outward-Curled Floor-Edge Scroll Ribbon starting outboard of cutaway notch -> rear tire!
    const edgeScroll = makeLoftedBlade(s, [
      { z:  0.34, xBot: 0.830, xTop: 0.872, yBot: 0.048, yTop: 0.104, thick: 0.015 },
      { z:  0.02, xBot: 0.838, xTop: 0.885, yBot: 0.048, yTop: 0.112, thick: 0.016 },
      { z: -0.45, xBot: 0.842, xTop: 0.892, yBot: 0.050, yTop: 0.116, thick: 0.016 },
      { z: -0.95, xBot: 0.840, xTop: 0.890, yBot: 0.054, yTop: 0.132, thick: 0.016 },
      { z: -1.32, xBot: 0.822, xTop: 0.872, yBot: 0.064, yTop: 0.168, thick: 0.016 },
      { z: -1.52, xBot: 0.750, xTop: 0.798, yBot: 0.078, yTop: 0.195, thick: 0.014 },
    ], 26, 8, 0.026);

    const merged = mergeUvGeos([inwashVane, footBlade, edgeScroll]);
    inwashVane.dispose();
    footBlade.dispose();
    edgeScroll.dispose();
    return merged;
  };

  return {
    floor,
    bargeboardL: makeBargeboardAndScroll(1),
    bargeboardR: makeBargeboardAndScroll(-1),
  };
}

/**
 * 5. TRUE FIA 2026 FRONT WING (v5):
 *   - TALL (~65% front tire height!), THIN, INWARD-CAMBERED boldly rear-swept vertical endplates (Refs 2, 3, 5, 7!)
 *   - LOW CRISP INVERTED-ARCH OUTWASH FOOTPLATES (+45% longer fore-to-aft, ZERO upturned elf-shoe curl! Refs 3, 4, 7, 8!)
 *   - 3D cambered deep-chord 3-element blades w/ tighter central V-dip & rising sculpted outer flaps (Ref 7!)
 */
export function buildFia2026FrontWing() {
  const HALF_SPAN = 0.752;

  // C2-smooth gull-wing wave: crisp tight U-valley under flush spoon nose, bold smooth mid-span arches!
  const evalWaveY = (ux, ampArch = 0.062, centerDip = 0.036, tipDrop = 0.020) => {
    const u2 = ux * ux;
    const arch = Math.sin(u2 * Math.PI) * ampArch;
    const dip = -centerDip * Math.exp(-u2 * 10.5);
    const tip = -tipDrop * Math.pow(u2, 2.8);
    return arch + dip + tip;
  };

  const makeSweptElement = ({
    span = HALF_SPAN * 2,
    chordCenter = 0.295,
    chordTip = 0.245,
    thick = 0.028,
    camber = 0.034,
    sweepBack = 0.19,
    ampArch = 0.062,
    centerDip = 0.036,
    tipDrop = 0.020,
    tipLift = 0.0,
    segsX = 48,
    segsC = 10,
  }) => {
    const pos = [], uvs = [], idx = [];
    const ring = segsC * 2 + 1;
    for (let ix = 0; ix <= segsX; ix++) {
      const ux = (ix / segsX) * 2 - 1;
      const u2 = ux * ux;
      const x = ux * (span * 0.5);
      const cLen = chordCenter + (chordTip - chordCenter) * Math.pow(u2, 0.8);
      const zLead = -Math.pow(u2, 0.92) * sweepBack;
      // Progressive smooth 3D airfoil rise toward mid-outer span so rich curved blue upper surface reads in Ref 7!
      const outerArchLift = Math.sin(Math.min(1, Math.abs(ux) * 1.15) * Math.PI * 0.85) * tipLift;
      const yBase = evalWaveY(ux, ampArch, centerDip, tipDrop) + outerArchLift;

      for (let ic = 0; ic <= segsC * 2; ic++) {
        const upper = ic <= segsC;
        const t = upper ? (ic / segsC) : (1 - (ic - segsC) / segsC);
        const dz = (0.5 - t) * cLen;
        const halfT = thick * 0.5 * (Math.sqrt(Math.max(0.001, t)) * (1 - t) * 2.6 + (1 - t) * 0.20);
        // Positive upper convexity + concave underside airfoil camber
        const dy = camber * 4 * t * (1 - t) * (1 - 0.35 * t) + (upper ? halfT : -halfT);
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

  // Deeper, richer 3D-cambered 3-element nesting (prominent sculpted blue upper decks in Ref 7!)
  const fwMain = makeSweptElement({
    span: HALF_SPAN * 2, chordCenter: 0.295, chordTip: 0.248, thick: 0.028, camber: 0.024,
    sweepBack: 0.19, ampArch: 0.060, centerDip: 0.036, tipDrop: 0.020,
  });
  const fwFlap2 = makeSweptElement({
    span: HALF_SPAN * 2 - 0.01, chordCenter: 0.205, chordTip: 0.198, thick: 0.024, camber: 0.030,
    sweepBack: 0.15, ampArch: 0.056, centerDip: 0.022, tipDrop: 0.012, tipLift: 0.034,
  });
  const fwFlap3 = makeSweptElement({
    span: HALF_SPAN * 2 - 0.02, chordCenter: 0.188, chordTip: 0.192, thick: 0.022, camber: 0.032,
    sweepBack: 0.11, ampArch: 0.048, centerDip: 0.010, tipDrop: 0.006, tipLift: 0.068,
  });

  // EXACT-HEIGHT (~50% front tire OD = 0.295m local -> 0.378m world, DEAD LEVEL w/ wheel hub & strictly BELOW nose in Ref 2!)
  // Smooth rounded convex upper sweep (NO overly tall pointy shark-fin peak!) + subtle inward camber (Refs 2, 3, 5, 7, 9!)
  const makeCurvedFwEndplate = (s) => {
    const epShape = new THREE.Shape();
    // sx = -z: front at sx=-0.02 (z=+0.02), rear at sx=+0.66 (z=-0.66)
    epShape.moveTo(-0.02, 0.010);
    epShape.quadraticCurveTo(0.02, -0.008, 0.14, -0.008);
    epShape.lineTo(0.61, -0.006);
    epShape.quadraticCurveTo(0.66, 0.006, 0.66, 0.068);
    epShape.lineTo(0.64, 0.245);
    epShape.quadraticCurveTo(0.61, 0.296, 0.48, 0.290);
    // Smooth gentle convex dolphin-fin upper sweep staying strictly below nosecone profile (Ref 2 & Ref 5!)
    epShape.bezierCurveTo(0.32, 0.272, 0.15, 0.185, 0.03, 0.090);
    epShape.quadraticCurveTo(-0.02, 0.044, -0.02, 0.010);
    epShape.closePath();

    const geo = new THREE.ExtrudeGeometry(epShape, {
      depth: 0.011,
      bevelEnabled: true,
      bevelThickness: 0.003,
      bevelSize: 0.003,
      bevelSegments: 2,
      curveSegments: 24,
    });
    geo.rotateY(Math.PI * 0.5);
    geo.translate(-0.0055, 0, 0);

    // Subtle graceful inward camber matching Ref 3 & Ref 7 Front views
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const ly = pos.getY(i);
      const tH = smoothstep(0.05, 0.296, ly);
      const camberIn = -s * tH * tH * 0.024;
      pos.setX(i, lx + camberIn);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    return geo;
  };

  // ICONIC FIA 2026 LOW CRISP INVERTED-ARCH OUTWASH FOOTPLATE (Refs 3, 4, 7, 8, 9!)
  // Raised outer bottom edge +1.4cm so it stays cleanly above ground contact line with razor-crisp outer aero curl!
  const makeLowArchFootplate = (s) => {
    const nU = 26;
    const nV = 20;
    const thick = 0.011;
    const pos = [], uvs = [], idx = [];

    const evalSurf = (u, v) => {
      const widthScale = 0.86 + 0.14 * smoothstep(0.0, 0.25, v);
      const xLocal = s * u * 0.262 * widthScale;
      const rearT = smoothstep(0.05, 0.85, v);
      const lowDip = -0.016 * Math.exp(-Math.pow((u - 0.26) / 0.22, 2));
      const tunnelArch = Math.exp(-Math.pow((u - 0.74) / 0.28, 2)) * (0.028 + 0.022 * rearT);
      const outerRoll = -0.008 * Math.pow(Math.max(0, (u - 0.80) / 0.20), 1.8);
      const yLocal = 0.012 + lowDip + tunnelArch + outerRoll;
      const zFront = 0.02 - u * 0.08;
      const zBack = -0.74 + u * 0.02;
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
    fwEndplateL: makeCurvedFwEndplate(1),
    fwEndplateR: makeCurvedFwEndplate(-1),
    fwFootplateL: makeLowArchFootplate(1),
    fwFootplateR: makeLowArchFootplate(-1),
  };
}

/**
 * 6. ORGANICALLY ROLLED FIA 2026 REAR WING + TIRE-HUGGING FULL-DEPTH CURVED ENDPLATES (v5)!
 * Directly matches Refs 1, 2, 3, 6, 7, 8, 10:
 *   - Smooth 12cm continuous quarter-circle rolled upper wing-to-endplate corners (NO 90° flat cardboard joint!)
 *   - Deeper cohesive 3-element blades w/ tight gaps (solid rich dark-blue planes in Front view Ref 3!)
 *   - Smooth concave tire-hugging leading curve & clean rounded bottom skirt!
 */
export function buildFia2026RearWing() {
  const makeWingElement = (span, chord, thick, camber, spoonDrop = 0.018, tipRollDown = 0.055, segsX = 40, segsC = 10) => {
    const pos = [], uvs = [], idx = [];
    const ring = segsC * 2 + 1;
    const halfS = span * 0.5;
    for (let ix = 0; ix <= segsX; ix++) {
      const ux = (ix / segsX) * 2 - 1;
      const ax = Math.abs(ux);
      // Smooth curved downturned outer wingtip roll (blends seamlessly into rolled top of endplates per Ref 6!)
      const rollT = smoothstep(0.76, 1.0, ax);
      const rollAng = rollT * (Math.PI * 0.38);
      const x = Math.sign(ux) * (halfS * (0.76 + 0.24 * Math.sin(rollAng) / Math.sin(Math.PI * 0.38)) || 0);
      const tipDropY = -(1 - Math.cos(rollAng)) * tipRollDown;
      const spoon = spoonDrop * Math.pow(Math.cos(ux * Math.PI * 0.5), 1.6);

      for (let ic = 0; ic <= segsC * 2; ic++) {
        const upper = ic <= segsC;
        const t = upper ? (ic / segsC) : (1 - (ic - segsC) / segsC);
        const z = (0.5 - t) * chord;
        const halfT = thick * 0.5 * (Math.sqrt(Math.max(0.001, t)) * (1 - t) * 2.6 + (1 - t) * 0.20);
        const midY = -camber * 4 * t * (1 - t) - spoon + tipDropY;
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

  // Deeper solid cohesive 3-element wing (1.26m span!) w/ organically rolled wingtips!
  const rwMain    = makeWingElement(1.26, 0.335, 0.030, 0.026, 0.020, 0.075);
  const rwMidFlap = makeWingElement(1.25, 0.195, 0.024, 0.020, 0.008, 0.045);
  const rwTopFlap = makeWingElement(1.24, 0.185, 0.022, 0.018, 0.004, 0.030);

  // Full-depth sculpted curved FIA 2026 rear endplate with generous rolled upper shoulder + tire-hugging front arc!
  // Local coords inside rwGroup (rwGroup sits at y = 0.805, z = -2.35):
  //   z spans +0.18 (top-front z=-2.17 above rear tire) to -0.34 (rear trailing edge z=-2.69)
  //   y spans +0.235 (rolled upper crest y=1.04) down to -0.495 (broad rounded lower skirt y=0.31!)
  const makeRolledRwEndplate = (s) => {
    const sh = new THREE.Shape();
    // sx = -z: front is sx=-0.18, rear is sx=+0.34
    sh.moveTo(-0.13,  0.232);
    sh.lineTo( 0.25,  0.232);
    // Sleek subtle flush upper rear contour (NO clunky sharp staircase notch! Ref 2 & Ref 6!)
    sh.quadraticCurveTo(0.32, 0.222, 0.335, 0.135);
    sh.lineTo( 0.340, -0.380);
    sh.quadraticCurveTo(0.335, -0.495, 0.215, -0.495);
    // Broad rounded lower skirt sweeping +9cm further forward in a smooth tire-hugging arc (Refs 2 & 6!)
    sh.lineTo(-0.045, -0.495);
    sh.quadraticCurveTo(-0.115, -0.485, -0.125, -0.340);
    // Smooth continuous tire-hugging concave-to-convex leading arc up to rounded upper corner!
    sh.bezierCurveTo(-0.135, -0.185, -0.165, -0.040, -0.178,  0.105);
    sh.quadraticCurveTo(-0.182,  0.224, -0.13,  0.232);
    sh.closePath();

    const geo = new THREE.ExtrudeGeometry(sh, {
      depth: 0.018,
      bevelEnabled: true,
      bevelThickness: 0.006,
      bevelSize: 0.006,
      bevelSegments: 3,
      curveSegments: 28,
    });
    geo.rotateY(Math.PI * 0.5);
    geo.translate(-0.009, 0, 0);

    // Sculpt generous 12cm continuous rolled upper inward curve (merging organically into wingtips per Ref 6!)
    // + smooth lower inward barrel taper!
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const ly = pos.getY(i);
      const lz = pos.getZ(i);
      const tLow = smoothstep(-0.06, -0.495, ly);
      const tTop = smoothstep(0.07, 0.232, ly);
      // Generous smooth quarter-roll inward at top (0.062m roll!) + graceful lower taper (0.072m!)
      const xCenter = s * (0.642 - 0.072 * tLow * tLow - 0.062 * tTop * tTop);
      pos.setX(i, xCenter + lx);
      uv.setXY(i, (0.340 - lz) / 0.520, (ly + 0.495) / 0.727);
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
    rwEndplateL: makeRolledRwEndplate(1),
    rwEndplateR: makeRolledRwEndplate(-1),
  };
}

/**
 * 7. TRUE MONOLITHIC FIA 2026 HALO (v9 — CHUNKY PARALLEL-U AERO FAIRING + SMOOTH 155mm SCIMITAR Y-PILLAR + REAR BOSSES!)
 * Engineered strictly to exact multi-angle CAD tolerances across ALL 10 official FIA 2026 references:
 *   - Chunky flattened-top aero-oval cross-section: 53mm tall x 66mm wide main hoop, 56mm x 88mm broad flat FIA brow pad!
 *   - Elongated open-backed parabolic U-horseshoe w/ PARALLEL rear legs (|x|=0.276..0.280m — ZERO inward ( | ) pinch!).
 *   - Raised +32mm (brow y_world_top ≈ 0.95m, ~64% deck-to-airbox height) w/ gentle ~9.8° downhill ramp clearly
 *     ABOVE the driver's helmet crown (zero helmet poking over Halo!).
 *   - Long 150mm tapered nose-spine aero foot launching at ~52° through ONE continuous ~155mm radius bend into the
 *     broad flat brow pad w/ sweeping ±145mm parabolic Gothic-Y underside fillets (ZERO kink, ZERO crease!).
 *   - Full-bodied parallel rear arms landing smoothly onto sculpted longitudinal teardrop rear mounting bosses flush
 *     along the top crest of the outer rear cockpit shoulders (ZERO skinny straw tips!).
 */
export function buildFia2026Halo() {
  // Elongated open-backed parabolic U-hoop with PARALLEL rear legs (|x| = 0.276 -> 0.280m, gentle ~9.8° slope!)
  const hoopCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.272, 0.625, -0.515), // rear teardrop fairing tail buried flush in shoulder deck
    new THREE.Vector3(-0.278, 0.688, -0.395), // full-bodied entry onto raised rear mounting boss
    new THREE.Vector3(-0.280, 0.742, -0.250), // parallel rear leg passing cleanly outside rear headrest!
    new THREE.Vector3(-0.279, 0.784, -0.055), // gentle ~9.8° straight linear ramp (constant |x|!)
    new THREE.Vector3(-0.276, 0.822,  0.145), // cleanly ABOVE driver helmet crown (y_top=0.849 vs helmet 0.813!)
    new THREE.Vector3(-0.258, 0.854,  0.340), // muscular outer brow shoulder (Ref 3 & Ref 8!)
    new THREE.Vector3(-0.195, 0.876,  0.490), // broad flat-crowned arch transition!
    new THREE.Vector3(-0.105, 0.888,  0.588), // parabolic brow curve (z ≈ 0.625 - 3.36*x^2, y ≈ 0.892 - 0.36*x^2)
    new THREE.Vector3( 0.000, 0.892,  0.625), // BROAD FLAT-TOPPED FRONT BROW APEX (y_world_top ≈ 0.950m!)
    new THREE.Vector3( 0.105, 0.888,  0.588),
    new THREE.Vector3( 0.195, 0.876,  0.490),
    new THREE.Vector3( 0.258, 0.854,  0.340),
    new THREE.Vector3( 0.276, 0.822,  0.145),
    new THREE.Vector3( 0.279, 0.784, -0.055),
    new THREE.Vector3( 0.280, 0.742, -0.250),
    new THREE.Vector3( 0.278, 0.688, -0.395),
    new THREE.Vector3( 0.272, 0.625, -0.515),
  ]);

  const nS = 96, nR = 28, stride = nR + 1;
  const pos = [], uvs = [], idx = [];
  const p = new THREE.Vector3();
  const tang = new THREE.Vector3();
  const upWorld = new THREE.Vector3(0, 1, 0);
  const outVec = new THREE.Vector3();
  const orthoUp = new THREE.Vector3();

  for (let i = 0; i <= nS; i++) {
    const t = i / nS;
    hoopCurve.getPointAt(t, p);
    hoopCurve.getTangentAt(t, tang).normalize();

    // Analytical twist-free outward horizontal & upward frame (ZERO Frenet flipping!)
    outVec.crossVectors(tang, upWorld);
    if (outVec.lengthSq() < 1e-5) outVec.set(0, 0, 1);
    outVec.normalize();
    orthoUp.crossVectors(outVec, tang).normalize();

    const frontPad = Math.exp(-Math.pow((t - 0.5) / 0.125, 2));
    const rearTaper = smoothstep(0.0, 0.10, t) * smoothstep(0.0, 0.10, 1 - t);
    // Chunky muscular FIA 2026 flattened-top titanium aero fairing (53x66mm side arms -> 56x88mm broad flat brow pad!)
    const rW = (0.0325 + frontPad * 0.0115) * (0.86 + 0.14 * rearTaper);
    const rH = (0.0265 + frontPad * 0.0018) * (0.84 + 0.16 * rearTaper);

    for (let j = 0; j <= nR; j++) {
      const a = (j / nR) * Math.PI * 2;
      const ca = Math.cos(a); // +1 outward (front on brow), -1 inward (cockpit side)
      const sa = Math.sin(a); // +1 top, -1 bottom

      // Crisp flattened-top machined aero-oval super-ellipse (p=2.85 on top for clean Ref 4/8 flat brow crown!)
      const pExp = sa >= 0 ? 2.85 : 2.30;
      const sx = Math.sign(ca) * Math.pow(Math.abs(ca), 2 / pExp);
      const sy = Math.sign(sa) * Math.pow(Math.abs(sa), 2 / pExp);

      const lx = sx * rW;
      const ly = sy * rH;
      pos.push(
        p.x + outVec.x * lx + orthoUp.x * ly,
        p.y + outVec.y * lx + orthoUp.y * ly,
        p.z + outVec.z * lx + orthoUp.z * ly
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

  // SINGLE CONTINUOUS 155mm-RADIUS CURVED FRONT PILLAR + LONG 150mm NOSE FOOT + WIDE ±145mm PARABOLIC GOTHIC-Y FILLETS!
  const pilCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.626, 1.055), // long tapered nose-spine aero foot buried flush forward (Refs 4 & 8!)
    new THREE.Vector3(0, 0.672, 0.960), // sleek dorsal fin ramp launching off monocoque nose ridge
    new THREE.Vector3(0, 0.748, 0.872), // steeper ~52° aerodynamic launch (ZERO straight ruler look!)
    new THREE.Vector3(0, 0.828, 0.782), // continuous ~155mm smooth bend curving gracefully rearward
    new THREE.Vector3(0, 0.878, 0.695), // approaching horizontal flush into broad front brow pad
    new THREE.Vector3(0, 0.892, 0.625), // EXACT hoop apex — horizontal tangent merges 100% flush with ZERO crease!
  ]);
  const pS = 38, pR = 26, pStride = pR + 1;
  const pPos = [], pUvs = [], pIdx = [];
  const pTang = new THREE.Vector3();
  const xAxis = new THREE.Vector3(1, 0, 0);
  const perpYZ = new THREE.Vector3();

  for (let i = 0; i <= pS; i++) {
    const t = i / pS;
    pilCurve.getPointAt(t, p);
    pilCurve.getTangentAt(t, pTang).normalize();
    perpYZ.crossVectors(xAxis, pTang).normalize();

    // Long sleek nose-foot taper + wide sweeping concave parabolic Gothic-Y fillets (±142mm out along brow arms!)
    const footBlend = Math.pow(Math.max(0, 1 - t / 0.28), 1.85);
    const yFlare = Math.pow(smoothstep(0.42, 1.0, t), 2.25);
    const arcBend = smoothstep(0.40, 1.0, t);

    // Beefy 42mm-wide aero blade stem tapering into 150mm nose foot & flaring smoothly to ±142mm flush inside hoop!
    // Slim waist through the middle of the stem (24 mm wide instead of 42 mm) so the driver can see past it;
    // it keeps its full width at the nose foot and where it fans out into the hoop.
    const waist = smoothstep(0.08, 0.30, t) * (1 - smoothstep(0.55, 0.80, t));
    const rx   = 0.0210 - 0.0090 * waist + footBlend * 0.012 + yFlare * 0.122;
    // Perpendicular thickness transitions seamlessly to 27.2mm (1mm inside 28.3mm hoop brow -> ZERO top specular seam!)
    const rTop = 0.0285 + footBlend * 0.014 - yFlare * 0.0014;
    const rBot = 0.0440 + footBlend * 0.022 - yFlare * 0.0168;

    for (let j = 0; j <= pR; j++) {
      const a = (j / pR) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const isTop = sa >= 0;
      const pExp = (isTop ? 2.15 : 2.0) + yFlare * (isTop ? 0.65 : 0.30);
      const sx = Math.sign(ca) * Math.pow(Math.abs(ca), 2 / pExp);
      const sy = Math.sign(sa) * Math.pow(Math.abs(sa), 2 / pExp);
      const tailPinch = isTop ? 1.0 : (1.0 - (1 - yFlare) * 0.40 * (-sa));

      const lx = sx * rx * tailPinch;
      const ly = sy * (isTop ? rTop : rBot);

      // Bend wide Y-fillet wings along exact hoopCurve parabola (z -= 3.36*x^2, y -= 0.36*x^2) so 100% flush!
      const bendZ = -arcBend * 3.36 * lx * lx;
      const bendY = -arcBend * 0.36 * lx * lx;

      pPos.push(
        p.x + lx,
        p.y + perpYZ.y * ly + bendY,
        p.z + perpYZ.z * ly + bendZ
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

  // SCULPTED LONGITUDINAL TEARDROP REAR MOUNTING FAIRINGS cradling both parallel rear Halo arms flush into outer cockpit shoulder!
  const makeRearMountingBoss = (s) => {
    const stations = [
      { z: -0.220, cx: s * 0.278, yBot: 0.598, yTop: 0.648, rw: 0.022 },
      { z: -0.295, cx: s * 0.279, yBot: 0.590, yTop: 0.725, rw: 0.032 },
      { z: -0.385, cx: s * 0.278, yBot: 0.582, yTop: 0.706, rw: 0.033 },
      { z: -0.475, cx: s * 0.274, yBot: 0.576, yTop: 0.658, rw: 0.029 },
      { z: -0.565, cx: s * 0.268, yBot: 0.570, yTop: 0.600, rw: 0.018 },
    ];
    const sz = stations.map((st) => st.z);
    const fCx = buildPchip(sz, stations.map((st) => st.cx));
    const fYB = buildPchip(sz, stations.map((st) => st.yBot));
    const fYT = buildPchip(sz, stations.map((st) => st.yTop));
    const fRW = buildPchip(sz, stations.map((st) => st.rw));

    const bS = 18, bR = 18, bStride = bR + 1;
    const bPos = [], bUvs = [], bIdx = [];
    for (let i = 0; i <= bS; i++) {
      const v = i / bS;
      const z = -0.220 + (-0.565 - (-0.220)) * v;
      const cx = fCx(z), yB = fYB(z), yT = fYT(z), rw = fRW(z);
      const cy = 0.5 * (yB + yT), ry = Math.max(0.008, 0.5 * (yT - yB));
      for (let j = 0; j <= bR; j++) {
        const a = (j / bR) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const sx = Math.sign(ca) * Math.pow(Math.abs(ca), 0.78);
        const sy = Math.sign(sa) * Math.pow(Math.abs(sa), 0.78);
        bPos.push(cx + sx * rw, cy + sy * ry, z);
        bUvs.push(j / bR, v);
      }
    }
    for (let i = 0; i < bS; i++) {
      for (let j = 0; j < bR; j++) {
        const a = i * bStride + j, b = a + 1, c = (i + 1) * bStride + j, d = c + 1;
        bIdx.push(a, c, b, b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(bPos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(bUvs, 2));
    g.setIndex(bIdx);
    g.computeVertexNormals();
    return g;
  };

  const bossL = makeRearMountingBoss(1);
  const bossR = makeRearMountingBoss(-1);
  const merged = mergeUvGeos([hoopGeo, pillarGeo, bossL, bossR]);
  hoopGeo.dispose();
  pillarGeo.dispose();
  bossL.dispose();
  bossR.dispose();
  return merged;
}

/**
 * 8. FIA 2026 SMOOTH DOMED AERODYNAMIC WHEEL COVERS (sized for wider muscular 2026 slicks!)
 */
export function buildFia2026WheelCover(width, outSide) {
  const xRim = width * 0.452;
  const pts = [
    new THREE.Vector2(0.038, xRim - 0.032),
    new THREE.Vector2(0.058, xRim - 0.030),
    new THREE.Vector2(0.074, xRim - 0.014),
    new THREE.Vector2(0.098, xRim - 0.008),
    new THREE.Vector2(0.155, xRim - 0.001),
    new THREE.Vector2(0.206, xRim - 0.005),
    new THREE.Vector2(0.224, xRim - 0.012),
    new THREE.Vector2(0.236, xRim - 0.002),
    new THREE.Vector2(0.236, xRim - 0.026),
  ];
  const geo = new THREE.LatheGeometry(pts, 44);
  geo.rotateZ(outSide > 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, 0.5 + pos.getZ(i) / 0.48, 0.5 + pos.getY(i) / 0.48);
  }
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * 9. ULTRA-SLEEK WIDE LOW-PROFILE FIA 2026 WING MIRROR SHELL (Refs 3, 7!)
 */
export function buildFia2026MirrorShell() {
  const sh = new THREE.Shape();
  const hw = 0.108, hh = 0.018, r = 0.008;
  sh.moveTo(-hw + r, -hh);
  sh.lineTo(hw - r, -hh);
  sh.quadraticCurveTo(hw, -hh, hw, -hh + r);
  sh.lineTo(hw * 0.96, hh - r);
  sh.quadraticCurveTo(hw * 0.94, hh, hw * 0.94 - r, hh);
  sh.lineTo(-hw * 0.94 + r, hh);
  sh.quadraticCurveTo(-hw * 0.94, hh, -hw * 0.96, hh - r);
  sh.lineTo(-hw, -hh + r);
  sh.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  const shell = new THREE.ExtrudeGeometry(sh, {
    depth: 0.052,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.005,
    bevelSegments: 3,
  });
  shell.translate(0, 0, -0.026);

  const glass = new THREE.ShapeGeometry(sh, 8);
  glass.scale(0.90, 0.80, 1);
  const gPos = glass.attributes.position;
  const gUv = glass.attributes.uv;
  for (let i = 0; i < gPos.count; i++) {
    gUv.setXY(i, (gPos.getX(i) + 0.097) / 0.194, (gPos.getY(i) + 0.015) / 0.030);
  }
  gUv.needsUpdate = true;
  return { mirrorShell: shell, mirrorGlass: glass };
}

/**
 * 10. CLASSIC ROUND FULL-FACE F1 HELMET (early-90s Bell/Shoei style, as in the owner's reference photo)
 * Round dome, near-vertical sides running straight down from the visor to a flat base, a tall plain chin bar,
 * a wide eyeport across the whole front, and no aero add-ons (no pointed chin, no rear spoiler).
 */
export function buildFia2026Helmet() {
  // Proportions taken from the reference photo: ~11% taller than wide, widest at visor height,
  // an 11 cm dome over a long 16.5 cm near-vertical wall, squarish face, tight bottom corner.
  const R = 0.130;       // base radius
  const SX = 0.95;       // width factor  (helmet is ~0.247 m wide)
  const SZ_REAR = 1.12;  // length factor of the back half (the front runs 1.24 at the brow to 1.31 at the chin, see lengthAt)
  const Y0 = 0.035;      // height where the dome reaches full width (40% down from the crown, as in the photo)
  const RT = 0.110;      // dome height above Y0
  const BASE_D = -0.165; // wall depth below Y0 (flat underside at y = -0.130)
  const CORNER = 0.016;  // radius of the rounded bottom corner
  // NOTE: getHelmetCrownTexture() in carModel.js repeats Y0 / RT / BASE_D to place the paint bands.

  // Point on the outer shell for latitude ny (1 = crown, 0 = widest line, -1 = centre of the underside)
  // and horizontal unit direction (ux, uz).
  // Front-to-back stretch. A real helmet is clearly longer than it is wide (egg-shaped from above), the chin bar
  // is its most forward point and the visor/forehead lean back from it; the back is shorter and rounder.
  const lengthAt = (y, uz) => {
    const lean = Math.min(1, Math.max(0, (0.06 - y) / 0.11));
    const front = 1.22 + 0.10 * lean * lean * (3 - 2 * lean); // 1.22 at the brow -> 1.32 at the chin bar (jaw bigger than the top)
    return SZ_REAR + (front - SZ_REAR) * smoothstep(-0.3, 0.3, uz);
  };
  const surface = (ny, ux, uz) => {
    // Plan shape: a plain ellipse at the back, squarer across the face (broad flat-ish front like the reference)
    const front = smoothstep(-0.2, 0.4, uz);
    const n = 2 + 0.35 * front * (ny >= 0 ? 1 - ny : 1);
    const sum = Math.pow(Math.abs(ux), n) + Math.pow(Math.abs(uz), n);
    const k = sum > 1e-9 ? Math.pow(sum, -1 / n) : 0; // exactly on the vertical axis (the two poles)
    if (ny >= 0) {
      const y = Y0 + ny * RT;
      const h = Math.sqrt(Math.max(0, 1 - ny * ny));
      return [ux * k * R * SX * h, y, uz * k * R * lengthAt(y, uz) * h];
    }
    const t = -ny;
    const wallT = Math.min(1, t / 0.80);
    const y = Y0 + BASE_D * wallT;
    const ax = ux * k * R * SX, az = uz * k * R * lengthAt(y, uz);
    // Long, almost vertical wall (only ~3% tuck-in) ending in a tight rounded bottom corner
    const q = Math.max(0, (wallT - (1 - CORNER / -BASE_D)) / (CORNER / -BASE_D));
    let inset = 0.03 * wallT * wallT * R + CORNER * (1 - Math.sqrt(Math.max(0, 1 - q * q)));
    // The back of the shell curves in towards the neck over its lower half
    inset += 0.024 * smoothstep(0.45, 1.0, wallT) * (1 - smoothstep(-0.6, 0.2, uz));
    // Sculpted scallop low on each cheek, its upper edge rising towards the side
    const side = Math.abs(Math.atan2(ux, uz));
    const thr = 0.84 - 0.16 * smoothstep(0.5, 1.3, side);
    inset += 0.006 * smoothstep(thr, thr + 0.05, wallT) * smoothstep(0.45, 0.75, side) * (1 - smoothstep(1.35, 1.7, side));
    const hr = Math.hypot(ax, az) || 1;
    const wallR = Math.max(0, 1 - inset / hr);
    const under = t > 0.80 ? 1 - smoothstep(0.80, 1.0, t) : 1;
    return [ax * wallR * under, y - (1 - under) * 0.003, az * wallR * under];
  };
  const nyOfY = (y) => (y >= Y0 ? (y - Y0) / RT : (-0.8 * (y - Y0)) / BASE_D);

  const shell = new THREE.SphereGeometry(R, 64, 48);
  const pos = shell.attributes.position;
  const uv = shell.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
    const r = Math.hypot(px, py, pz) || 1;
    const nx = px / r, ny = py / r, nz = pz / r;
    const h = Math.max(1e-4, Math.hypot(nx, nz));
    const p = surface(ny, nx / h, nz / h);
    pos.setXYZ(i, p[0], p[1], p[2]);
    // Keep the sphere's own seam (texture must use RepeatWrapping): front of the helmet at u = 0.75
    uv.setXY(i, uv.getX(i) + 0.5, Math.acos(Math.max(-1, Math.min(1, ny))) / Math.PI);
  }
  pos.needsUpdate = true;
  uv.needsUpdate = true;
  shell.computeVertexNormals();

  // A curved sheet lying just proud of the shell between two heights, wrapping round to the temples
  const makeVisorArc = (yTop, yBot, proud, azMax) => {
    const segU = 48, segV = 16;
    const vPos = [], vUv = [], vIdx = [];
    for (let iv = 0; iv <= segV; iv++) {
      const tv = iv / segV;
      const ny = nyOfY(yTop + (yBot - yTop) * tv);
      for (let iu = 0; iu <= segU; iu++) {
        const tu = iu / segU;
        const az = (tu * 2 - 1) * azMax;
        const p = surface(ny, Math.sin(az), Math.cos(az));
        vPos.push(p[0] * proud, p[1] + (ny > 0 ? (proud - 1) * ny * RT : 0), p[2] * proud);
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

  // Tall visor (about a third of the helmet's height) with the dark sun strip across its top
  const visor      = makeVisorArc(0.068, -0.028, 1.010, 1.42);
  const zylonStrip = makeVisorArc(0.069, 0.040, 1.0125, 1.42);
  // Thin black rubber seal along the lower edge of the visor opening
  const visorSeal = makeVisorArc(-0.0265, -0.0335, 1.012, 1.43);
  // Mounting points the car model uses for the crown vents and visor pivots (right-hand side; mirror x for the left)
  const anchors = {
    vent: surface(0.727, Math.sin(0.40), Math.cos(0.40)),
    pivot: surface(nyOfY(0.020), Math.sin(1.30), Math.cos(1.30)),
    baseFront: surface(-0.80, 0, 1)[2],
    baseRear: surface(-0.80, 0, -1)[2],
  };
  // A classic helmet has no rear aero spoiler: keep the part (the car model still asks for it) but leave it empty.
  const spoiler = new THREE.BufferGeometry();
  spoiler.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
  spoiler.setAttribute('uv', new THREE.Float32BufferAttribute([], 2));

  return { shell, visor, zylonStrip, visorSeal, spoiler, anchors };
}
