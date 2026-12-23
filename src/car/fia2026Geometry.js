import * as THREE from 'three';
import { cockpitOutlineCurve } from './fia2026BodyV2.js';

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
/**
 * Raised cockpit sides ("shoulders"): the bodywork either side of the driver climbs steadily from the front of the
 * cockpit to head height behind the helmet, where it meets the base of the air intake, then falls away into the
 * engine cover. Highest next to the opening, sloping down and outwards towards the sidepods.
 * Used by the body, the cockpit rim and the headrest so all three stay on the same surface.
 */
// Gentler, broader FIA 2026 cockpit shoulder bolster: eliminates the steep angled cliff dropping down to the sidepods!
const COCKPIT_RISE_Z = [-0.75, -0.55, -0.35, -0.18, 0.05, 0.32, 0.62, 0.82];
const COCKPIT_RISE_H = [0.000, 0.028, 0.058, 0.064, 0.052, 0.018, 0.003, 0.000];
const fCockpitRise = buildPchip(COCKPIT_RISE_Z, COCKPIT_RISE_H);
export function cockpitShoulderRise(x, z) {
  if (z <= -0.75 || z >= 0.82) return 0;
  return Math.max(0, fCockpitRise(z)) * (1 - smoothstep(0.18, 0.66, Math.abs(x)));
}

// Shared unified-body control stations & PCHIP evaluators so buildFia2026UnifiedBody() and
// buildFia2026SidepodIntake() share the EXACT same analytical sidepod surface (zero glued-on seam/blister!)
const UNIFIED_BODY_CTRL = [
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
  // Front cockpit rim (z=+0.72) -> slim unbroken monocoque alongside intake mouth (z=0.62..0.38), then smooth lush flank!
  { z:  0.620, wMax: 0.295, yBot: 0.095, yDeck: 0.656, dorsalH: 0.000, dorsalW: 0.190, uc: 0.00, podMix: 0.00 },
  { z:  0.420, wMax: 0.305, yBot: 0.072, yDeck: 0.642, dorsalH: 0.000, dorsalW: 0.185, uc: 0.02, podMix: 0.05 },
  { z:  0.220, wMax: 0.560, yBot: 0.062, yDeck: 0.628, dorsalH: 0.000, dorsalW: 0.178, uc: 0.11, podMix: 0.68 },
  { z:  0.040, wMax: 0.765, yBot: 0.057, yDeck: 0.614, dorsalH: 0.000, dorsalW: 0.162, uc: 0.13, podMix: 0.94 },
  { z: -0.160, wMax: 0.834, yBot: 0.055, yDeck: 0.602, dorsalH: 0.000, dorsalW: 0.145, uc: 0.13, podMix: 0.99 },
  // Peak lush teardrop width (0.842m) shifted smoothly behind cockpit (z=-0.35), FULL deep convex belly down to floor!
  // Full, muscular FIA 2026 dolphin engine cover spine holding height cleanly to z=-1.26 (Refs 2, 6, 10!)
  { z: -0.180, wMax: 0.836, yBot: 0.055, yDeck: 0.600, dorsalH: 0.000, dorsalW: 0.110, uc: 0.12, podMix: 1.00 },
  { z: -0.295, wMax: 0.841, yBot: 0.055, yDeck: 0.594, dorsalH: 0.025, dorsalW: 0.110, uc: 0.12, podMix: 1.00 },
  { z: -0.365, wMax: 0.842, yBot: 0.055, yDeck: 0.590, dorsalH: 0.412, dorsalW: 0.112, uc: 0.12, podMix: 1.00 },
  { z: -0.620, wMax: 0.816, yBot: 0.056, yDeck: 0.566, dorsalH: 0.418, dorsalW: 0.150, uc: 0.12, podMix: 1.00 },
  { z: -0.920, wMax: 0.745, yBot: 0.058, yDeck: 0.534, dorsalH: 0.418, dorsalW: 0.175, uc: 0.13, podMix: 1.00 },
  { z: -1.260, wMax: 0.618, yBot: 0.064, yDeck: 0.492, dorsalH: 0.392, dorsalW: 0.150, uc: 0.14, podMix: 0.98 },
  { z: -1.580, wMax: 0.440, yBot: 0.078, yDeck: 0.446, dorsalH: 0.335, dorsalW: 0.105, uc: 0.11, podMix: 0.84 },
  // Extended sleek dorsal spine reaching cleanly to just ahead of rear axle (z=-1.84) before compact Ref 2 dorsal step!
  { z: -1.800, wMax: 0.285, yBot: 0.122, yDeck: 0.425, dorsalH: 0.252, dorsalW: 0.068, uc: 0.05, podMix: 0.54 },
  { z: -1.910, wMax: 0.210, yBot: 0.195, yDeck: 0.455, dorsalH: 0.092, dorsalW: 0.068, uc: 0.00, podMix: 0.22 },
  // Compact blunt rectangular-oval gearbox/exhaust tail between rear wishbones (Refs 6 & 8!)
  { z: -2.040, wMax: 0.148, yBot: 0.285, yDeck: 0.495, dorsalH: 0.025, dorsalW: 0.072, uc: 0.00, podMix: 0.04 },
  { z: -2.140, wMax: 0.116, yBot: 0.328, yDeck: 0.502, dorsalH: 0.004, dorsalW: 0.074, uc: 0.00, podMix: 0.00 },
];
const _ubZs     = UNIFIED_BODY_CTRL.map((c) => c.z);
const _fWMax    = buildPchip(_ubZs, UNIFIED_BODY_CTRL.map((c) => c.wMax));
const _fYBot    = buildPchip(_ubZs, UNIFIED_BODY_CTRL.map((c) => c.yBot));
const _fYDeck   = buildPchip(_ubZs, UNIFIED_BODY_CTRL.map((c) => c.yDeck));
const _fDH      = buildPchip(_ubZs, UNIFIED_BODY_CTRL.map((c) => c.dorsalH));
const _fDW      = buildPchip(_ubZs, UNIFIED_BODY_CTRL.map((c) => c.dorsalW));
const _fUc      = buildPchip(_ubZs, UNIFIED_BODY_CTRL.map((c) => c.uc));
const _fPM      = buildPchip(_ubZs, UNIFIED_BODY_CTRL.map((c) => c.podMix));

/** Exact analytical sidepod cross-section point on unifiedBody at (z, polarAngle a) for seamless C1 cowl welding! */
function evalUnifiedSidepodPoint(z, a) {
  const wMax = Math.max(0.012, _fWMax(z));
  const yBot = _fYBot(z);
  const yDeck = _fYDeck(z);
  const uc = Math.max(0, _fUc(z));
  const pm = Math.max(0, Math.min(1, _fPM(z)));
  const cy = 0.5 * (yBot + yDeck);
  const ry = Math.max(0.008, 0.5 * (yDeck - yBot));
  const ca = Math.cos(a), sa = Math.sin(a);
  const isTop = sa >= 0;
  const p = isTop ? (3.2 - pm * 0.62) : (3.1 - pm * 0.55);
  const sx = Math.sign(ca) * Math.pow(Math.abs(ca), 2 / p);
  const sy = Math.sign(sa) * Math.pow(Math.abs(sa), 2 / p);
  let px = sx * wMax;
  let py = cy + sy * ry;
  if (isTop && pm > 0.01) {
    const ax = Math.abs(px);
    const outerT = smoothstep(0.28, Math.max(0.34, wMax), ax);
    py -= Math.pow(Math.max(0, sy), 0.75) * outerT * outerT * 0.024 * pm;
  }
  if (!isTop && uc > 0.001) {
    const bottomOnly = Math.pow(Math.max(0, -sa), 1.95) * Math.sin(Math.min(1, -sa) * Math.PI);
    px *= 1 - uc * bottomOnly * Math.abs(sx);
  }
  if (isTop && z > -0.75 && z < 0.82) {
    py += Math.pow(Math.max(0, sy), 0.75) * cockpitShoulderRise(px, z);
  }
  return { x: px, y: py };
}

export function buildFia2026UnifiedBody() {
  const ctrl = UNIFIED_BODY_CTRL;
  const fWMax = _fWMax, fYBot = _fYBot, fYDeck = _fYDeck, fDH = _fDH, fDW = _fDW, fUc = _fUc, fPM = _fPM;

  // Extra-dense longitudinal sampling across nose tip, cockpit cutout, roll-hoop fillet, and rear dorsal step!
  const sampleZs = [];
  const pushSpan = (z0, z1, steps) => {
    for (let k = 0; k < steps; k++) sampleZs.push(z0 + ((z1 - z0) * k) / steps);
  };
  pushSpan(2.905, 2.78, 8);
  pushSpan(2.78, 2.15, 10);
  pushSpan(2.15, 0.86, 16);
  pushSpan(0.86, 0.64, 8);
  pushSpan(0.64, 0.12, 34); // ultra-dense across the sidepod overbite brow & forward-facing intake rim!
  pushSpan(0.12, -0.18, 14);
  pushSpan(-0.18, -0.36, 16); // crisp high-density roll-hoop front face
  pushSpan(-0.36, -1.72, 68); // 100% UNIFORM 2cm ring spacing across entire engine cover (ZERO z=-0.68 normal jump!)
  pushSpan(-1.72, -1.96, 12); // crisp compact Ref 2 rear dorsal step!
  pushSpan(-1.96, -2.14, 6);
  sampleZs.push(-2.14);

  const nS = sampleZs.length;
  const radialSegs = 128; // 128 radial segments + dense top-arch clustering -> silky rounded horseshoe roll-hoop arch!
  const ring = radialSegs + 1;
  const positions = [];
  const uvs = [];
  const indices = [];
  const holeFlags = [];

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
      const a0 = uCoord * Math.PI * 2; // 0=+X left, PI/2=+Y top spine, PI=-X right, 3PI/2=-Y belly
      // Smoothly cluster ~2.5x denser angular samples across the top dorsal spine (a ≈ PI/2) so the roll-hoop arch
      // has ~9 vertices across x=[-0.10..+0.10] (silky rounded horseshoe dome matching airbox, ZERO sharp tent peak!)
      const dTop = a0 - Math.PI * 0.5;
      const a = a0 - 0.24 * Math.sin(2 * dTop) * Math.exp(-Math.pow(dTop / 0.55, 2));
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
        // Rounded horseshoe-arch roll hoop right behind airbox (z=-0.35..-0.65), narrowing smoothly into sleek rear fin!
        const archMix = smoothstep(-0.95, -0.45, z); // 1.0 right behind airbox -> 0.0 toward rear fin
        const uSpine = ax / Math.max(0.055, dorsalW * (1.06 + 0.06 * archMix));
        const domeArch = uSpine < 1.0 ? Math.pow(1 - uSpine * uSpine, 0.42) : 0; // true rounded horseshoe arch!
        const superGauss = Math.exp(-Math.pow(uSpine, 3.2));
        const coreSpine = domeArch * (0.65 * archMix) + superGauss * (1 - 0.65 * archMix);
        // Behind the airbox the cover is a full volume with a broad concave waist running down into the sidepod tops
        // (it used to be a thin fin standing on a flat deck)
        const full = 1 - archMix;
        const softFillet = Math.exp(-Math.pow(ax / Math.max(0.11, dorsalW * (1.85 + 0.75 * full)), 2.2)) * (0.10 + 0.18 * full);
        const spineShape = Math.min(1.0, coreSpine * 0.92 + softFillet);
        const outerDrop = Math.pow(Math.min(1, ax / Math.max(0.28, wMax)), 2.2) * 0.036 * pm;
        const topBlend = Math.pow(Math.max(0, sy), 0.75); // 0 cleanly at equator -> 1 on top deck!
        py = cy + sy * ry + topBlend * (dorsalH * spineShape - outerDrop);
      } else if (isTop && pm > 0.01) {
        // Gentle, nearly level FIA 2026 sidepod upper shoulder (no steep angled cliff from cockpit to sidepod!)
        const ax = Math.abs(px);
        const outerT = smoothstep(0.28, Math.max(0.34, wMax), ax);
        const topBlend = Math.pow(Math.max(0, sy), 0.75);
        py -= topBlend * outerT * outerT * 0.024 * pm;
      }

      // B. TAUT, SUBTLE LOWER SIDEPOD UNDERCUT ONLY NEAR FLOOR (ONE UNBROKEN CONVEX C-CURVE DOWN TO FLOOR!)
      if (!isTop && uc > 0.001) {
        const axFrac = Math.abs(sx);
        const bottomOnly = Math.pow(Math.max(0, -sa), 1.95) * Math.sin(Math.min(1, -sa) * Math.PI);
        px *= 1 - uc * bottomOnly * axFrac;
      }

      // C. PURE WRINKLE-FREE UNIFIED SHELL (pz = z ALWAYS — ZERO ring bunching, ZERO top-deck warp!)
      const pz = z;

      // C2. RAISED COCKPIT SIDES climbing smoothly (C1 PCHIP) — masked OFF the dorsal spine so it NEVER creates a double-hump!
      if (isTop && z > -0.75 && z < 0.82) {
        const spineMask = 1 - smoothstep(0.06, 0.22, dorsalH) * (1 - smoothstep(0.08, 0.22, Math.abs(px)));
        // (no height cut-off here: it made a hard ledge where the cockpit side meets the sidepod top)
        py += Math.pow(Math.max(0, sy), 0.75) * cockpitShoulderRise(px, z) * spineMask;
      }

      // Keep unifiedBody 100% solid (ZERO holeFlags -> ZERO ragged carbon gap around the airbox collar!)
      const inIntakeHole = false;

      // D. SMOOTH ROUNDED U-SHAPED COCKPIT OPENING (covered cleanly by dedicated spline-lofted coaming rim bezel!)
      if (py > 0.36 && z > -0.18 && z < 0.82 && Math.abs(px) < 0.31) {
        const zIn = smoothstep(-0.16, 0.04, z) * (1 - smoothstep(0.62, 0.80, z));
        const wellHW = 0.188 + 0.036 * smoothstep(0.76, 0.16, z);
        // Tight edge: the deck runs right up to the opening instead of sinking into a wide moat around it
        const xIn = 1 - smoothstep(wellHW - 0.040, wellHW + 0.028, Math.abs(px));
        const mask = zIn * xIn;
        if (mask > 0.001) {
          py = py * (1 - mask) + 0.28 * mask;
        }
      }

      positions.push(px, py, pz);
      uvs.push(uCoord, vCoord);
      holeFlags.push(inIntakeHole ? 1 : 0);
    }
  }

  for (let i = 0; i < nS - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * ring + j;
      const b = a + 1;
      const c = (i + 1) * ring + j;
      const d = c + 1;
      // Omit blue bodywork faces inside the open top airbox horseshoe aperture so ZERO blue wall plugs the cavity!
      if ((holeFlags[a] + holeFlags[b] + holeFlags[c] + holeFlags[d]) >= 2) continue;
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
/** Returns f(x, z) = height of the top of a mesh at that point (null where there is no surface). */
export function makeTopHeightSampler(geo, xMax, zMin, zMax, yMin = 0.40) {
  const pos = geo.attributes.position, idx = geo.index.array;
  const tris = [];
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i], b = idx[i + 1], c = idx[i + 2];
    const az = pos.getZ(a), bz = pos.getZ(b), cz = pos.getZ(c);
    if (Math.min(az, bz, cz) > zMax || Math.max(az, bz, cz) < zMin) continue;
    const ax = pos.getX(a), bx = pos.getX(b), cx = pos.getX(c);
    if (Math.min(Math.abs(ax), Math.abs(bx), Math.abs(cx)) > xMax) continue;
    const ay = pos.getY(a), by = pos.getY(b), cy = pos.getY(c);
    if (Math.max(ay, by, cy) < yMin) continue;
    tris.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  }
  // LOOK-UP GRID. The cockpit surround asks this for a height about ten thousand times, and every question used to be
  // put to every triangle in turn (tens of millions of tests while the first car is built). Each triangle is now filed
  // under the 2 cm squares of a grid that its outline touches, so a question is only put to the handful of triangles
  // filed under its own square. The test itself is unchanged, and the answer is the highest hit, which does not depend
  // on the order the triangles are tried in: the heights returned are exactly the same numbers as before.
  // (The outline is widened by a thousandth of the triangle's size, far more than the 1e-6 slack the test allows, so
  // no triangle the test would accept can be missed.)
  const T = Float64Array.from(tris);
  const nT = T.length / 9;
  const everyTri = new Int32Array(nT);
  const bb = new Float64Array(nT * 4);
  let gx0 = Infinity, gx1 = -Infinity, gz0 = Infinity, gz1 = -Infinity;
  for (let t = 0; t < nT; t++) {
    const k = t * 9;
    everyTri[t] = k;
    const x0 = Math.min(T[k], T[k + 3], T[k + 6]), x1 = Math.max(T[k], T[k + 3], T[k + 6]);
    const z0 = Math.min(T[k + 2], T[k + 5], T[k + 8]), z1 = Math.max(T[k + 2], T[k + 5], T[k + 8]);
    const pad = Math.max(x1 - x0, z1 - z0) * 1e-3 + 1e-7;
    bb[t * 4] = x0 - pad; bb[t * 4 + 1] = x1 + pad; bb[t * 4 + 2] = z0 - pad; bb[t * 4 + 3] = z1 + pad;
    if (x0 - pad < gx0) gx0 = x0 - pad;
    if (x1 + pad > gx1) gx1 = x1 + pad;
    if (z0 - pad < gz0) gz0 = z0 - pad;
    if (z1 + pad > gz1) gz1 = z1 + pad;
  }
  let cell = 0.02;
  while (nT && Math.ceil((gx1 - gx0) / cell) * Math.ceil((gz1 - gz0) / cell) > 400000) cell *= 2; // (never for a car body)
  const inv = 1 / cell;
  const gw = nT ? Math.max(1, Math.ceil((gx1 - gx0) * inv)) : 1, gh = nT ? Math.max(1, Math.ceil((gz1 - gz0) * inv)) : 1;
  const cellOf = (v, g0, n) => Math.max(0, Math.min(n - 1, Math.floor((v - g0) * inv)));
  const cellStart = new Int32Array(gw * gh + 1);
  for (let t = 0; t < nT; t++) {
    const i0 = cellOf(bb[t * 4], gx0, gw), i1 = cellOf(bb[t * 4 + 1], gx0, gw);
    const j0 = cellOf(bb[t * 4 + 2], gz0, gh), j1 = cellOf(bb[t * 4 + 3], gz0, gh);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) cellStart[j * gw + i + 1]++;
  }
  for (let c = 0; c < gw * gh; c++) cellStart[c + 1] += cellStart[c];
  const cellTris = new Int32Array(cellStart[gw * gh]);
  const fill = cellStart.slice(0, gw * gh);
  for (let t = 0; t < nT; t++) {
    const i0 = cellOf(bb[t * 4], gx0, gw), i1 = cellOf(bb[t * 4 + 1], gx0, gw);
    const j0 = cellOf(bb[t * 4 + 2], gz0, gh), j1 = cellOf(bb[t * 4 + 3], gz0, gh);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) cellTris[fill[j * gw + i]++] = t * 9;
  }

  // ceiling: ignore any surface above this height (e.g. the air intake's brow, which overhangs the deck behind the cockpit)
  return (x, z, ceiling = Infinity) => {
    let list = everyTri, from = 0, to = nT; // (a query that is not an ordinary number is put to every triangle, as before)
    if (Number.isFinite(x) && Number.isFinite(z)) {
      if (x < gx0 || x > gx1 || z < gz0 || z > gz1) return null; // outside every triangle's outline
      const c = cellOf(z, gz0, gh) * gw + cellOf(x, gx0, gw);
      list = cellTris; from = cellStart[c]; to = cellStart[c + 1];
    }
    let top = null;
    for (let m = from; m < to; m++) {
      const k = list[m];
      const ax = T[k], az = T[k + 2], bx = T[k + 3], bz = T[k + 5], cx = T[k + 6], cz = T[k + 8];
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(d) < 1e-12) continue;
      const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
      const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
      const w = 1 - u - v;
      if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
      const y = u * T[k + 1] + v * T[k + 4] + w * T[k + 7];
      if (y > ceiling) continue;
      if (top === null || y > top) top = y;
    }
    return top;
  };
}

/**
 * The inside of the cockpit: a wall straight down from the opening's edge and a floor, one mesh (drawn unlit black).
 * It stands 4 mm inside the edge, just behind the rolled bead's inner face.
 */
export function buildCockpitLining(bodyGeo, floorY = 0.30) { // (floor low enough for the driver's elbows)
  const topY = makeTopHeightSampler(bodyGeo, 0.45, -0.45, 1.0);
  const pts = cockpitOutlineCurve().getSpacedPoints(160);
  const n = pts.length - 1;
  const ring = [], foot = [];
  const LINING_FLARE = 0.050;
  for (let i = 0; i < n; i++) {
    const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n], q = pts[i];
    let ox = b.z - a.z, oz = -(b.x - a.x);
    const len = Math.hypot(ox, oz) || 1;
    ox /= len; oz /= len;
    if (ox * q.x + oz * (q.z - 0.28) < 0) { ox = -ox; oz = -oz; } // pointing out of the opening
    // (the same height limit as the bead uses: with a lower one the wall behind the driver's head, where the body
    // rises towards the air intake, stopped 10 cm short and one could see out through the back of the cockpit)
    const cap = 0.63 + cockpitShoulderRise(q.x, q.z) + 0.17;
    const h = topY(q.x + ox * 0.008, q.z + oz * 0.008, cap) ?? topY(q.x + ox * 0.016, q.z + oz * 0.016, cap) ?? 0.66;
    ring.push([q.x - ox * 0.004, h - 0.004, q.z - oz * 0.004]);
    // The wall leans outwards on its way down, so the cockpit is wider inside than its opening (as on a real car).
    // Straight down, it stood so close to the driver's arms that they went into it and only a sliver of them showed.
    foot.push([q.x + ox * LINING_FLARE, floorY, q.z + oz * LINING_FLARE]);
  }
  const pos = [];
  for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n], fa = foot[i], fb = foot[(i + 1) % n];
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], fa[0], floorY, fa[2]);
    pos.push(b[0], b[1], b[2], fb[0], floorY, fb[2], fa[0], floorY, fa[2]);
    pos.push(0, floorY, 0.28, fa[0], floorY, fa[2], fb[0], floorY, fb[2]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.computeBoundingSphere();
  return g;
}

export function buildFia2026CockpitRim(bodyGeo = null) {
  // Smooth closed U-loop tracing exact FIA 2026 cockpit aperture edge!
  // The edge follows the opening's outline exactly (COCKPIT_OUTLINE_HALF in fia2026BodyV2.js)
  const rimCurve = cockpitOutlineCurve();
  for (const pt of rimCurve.points) pt.y = 0.63;
  for (const pt of rimCurve.points) pt.y += cockpitShoulderRise(pt.x, pt.z); // rim rides on the raised cockpit sides

  const loftStrip = (curve, closed, nS, profPts, taper = null) => {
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
      // Only a closed loop wraps round to its start. An open strip (the headrest) must stop at its far end:
      // wrapping it drew a wall straight across the cockpit in front of the driver's chin.
      const tc = closed ? t % 1 : Math.min(t, 1);
      curve.getPointAt(tc, p);
      curve.getTangentAt(tc, tang);
      // Outward normal away from cockpit center (0, 0.55, 0.28)
      out.set(p.x, 0, p.z - 0.28);
      if (out.lengthSq() < 1e-4) out.set(0, 0, 1);
      // Project perpendicular to tangent
      out.addScaledVector(tang, -out.dot(tang)).normalize();
      up.copy(upVec).addScaledVector(tang, -upVec.dot(tang)).normalize();

      // Optional taper for open strips: [size factor, drop in metres, outward shift in metres] at this point along the strip
      const tp = taper ? taper(t) : [1, 0];
      for (let j = 0; j <= nR; j++) {
        const ro = profPts[j % nR][0] * tp[0] + (tp[2] || 0);
        const ry = profPts[j % nR][1] * tp[0] - tp[1];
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
    if (!closed) {
      // Close both ends of an open strip so it is never seen as a hollow shell
      for (const ring of [0, nS]) {
        let cx = 0, cy = 0, cz = 0;
        for (let j = 0; j < nR; j++) {
          const k = (ring * stride + j) * 3;
          cx += pos[k]; cy += pos[k + 1]; cz += pos[k + 2];
        }
        const ci = pos.length / 3;
        pos.push(cx / nR, cy / nR, cz / nR);
        uvs.push(ring ? 1 : 0, 0.5);
        for (let j = 0; j < nR; j++) {
          const a = ring * stride + j, b = a + 1;
          idx.push(ci, a, b, ci, b, a); // both windings: visible from either side
        }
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
    [ 0.056, -0.034],
    [ 0.044, -0.004],
    [ 0.018,  0.007],
    [-0.006,  0.006],
    [-0.022, -0.010],
    [-0.026, -0.055],
    [ 0.025, -0.060],
  ];
  // Cockpit edge designed as part of the body: a low rolled lip (7 mm proud) whose outer edge lies exactly ON the body
  // surface all the way round, so there is no tube sitting on top of the car and no ragged line where two shapes cross.
  const conformingRim = (geo) => {
    const topY = makeTopHeightSampler(geo, 0.45, -0.45, 1.0);
    const nS = 132, PROF = 8, stride = PROF + 1;
    const pos = [], uvs = [], idx = [];
    const p = new THREE.Vector3(), tang = new THREE.Vector3(), out = new THREE.Vector3();
    const frame = (i) => {
      const t = (i / nS) % 1;
      rimCurve.getPointAt(t, p);
      rimCurve.getTangentAt(t, tang);
      out.set(p.x, 0, p.z - 0.28);
      if (out.lengthSq() < 1e-4) out.set(0, 0, 1);
      out.addScaledVector(tang, -out.dot(tang));
      out.y = 0;
      out.normalize();
    };
    const avg = (arr, i, n) => {
      let sum = 0;
      for (let k = -n; k <= n; k++) sum += arr[(i + k + nS * 2) % nS];
      return sum / (2 * n + 1);
    };
    // The deck's height just outside the edge at every station (the deck is cut exactly along the outline, so it is
    // sound right up to it), and where that would arrive at the edge itself.
    const hEdge = [], hDeck = [];
    for (let i = 0; i < nS; i++) {
      frame(i);
      const at = (ro) => topY(p.x + out.x * ro, p.z + out.z * ro, p.y + 0.17); // (only the deck, not the intake's brow)
      const a8 = at(0.008) ?? at(0.014) ?? p.y, a20 = at(0.020) ?? a8;
      hDeck.push(a8);
      hEdge.push(a8 + Math.max(-0.004, Math.min(0.004, (a8 - a20) * 0.6)));
    }
    // The edge is a slim rolled bead in the car's colour, 1.5 cm wide and 3 mm proud: it starts in the deck, rolls over
    // the cut and turns down 2 cm into the opening, where the black lining takes over. No plate, no collar.
    // (Rejected by the owner, in turn: a rolled lip 4.5 cm wide on a raised collar, and a flat plate 6 cm wide.)
    for (let i = 0; i <= nS; i++) {
      frame(i);
      const k = i % nS;
      const e = avg(hEdge, k, 3), d = avg(hDeck, k, 3);
      const prof = [
        [0.0100, d - 0.0015],
        [0.0070, d + 0.0018],
        [0.0030, e + 0.0032],
        [-0.0010, e + 0.0028],
        [-0.0040, e + 0.0004],
        [-0.0050, e - 0.0060],
        [-0.0050, e - 0.0220],
        [0.0040, e - 0.0240],
      ];
      for (let j = 0; j <= PROF; j++) {
        const [ro, y0] = prof[j % PROF];
        pos.push(p.x + out.x * ro, y0, p.z + out.z * ro);
        uvs.push(i / nS, j / PROF);
      }
    }
    for (let i = 0; i < nS; i++) {
      for (let j = 0; j < PROF; j++) {
        const a = i * stride + j, b = a + 1, c = (i + 1) * stride + j, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    // The loop starts and ends at the front centre, right in the driver's eye line. The first and last ring are the
    // same points stored twice, and each got its own shading direction - which showed as a break in the lip at the
    // centre. Give both rings one shared direction so the lip is lit as a single continuous piece.
    const nrm = g.attributes.normal;
    for (let j = 0; j <= PROF; j++) {
      const a = j, b = nS * stride + j;
      const x = nrm.getX(a) + nrm.getX(b), y = nrm.getY(a) + nrm.getY(b), z = nrm.getZ(a) + nrm.getZ(b);
      const l = Math.hypot(x, y, z) || 1;
      nrm.setXYZ(a, x / l, y / l, z / l);
      nrm.setXYZ(b, x / l, y / l, z / l);
    }
    // The bead's inner face ends in a sharp lower edge, just in front of the black lining. Shaded as a rounded corner
    // (the average of the face and the underside), that edge mirrored the sky and the sun as a bright hairline right
    // across the cockpit above the steering wheel. It is shaded as the flat face it belongs to.
    for (let i = 0; i <= nS; i++) {
      const a = i * stride + 5, b = i * stride + 6;
      nrm.setXYZ(b, nrm.getX(a), nrm.getY(a), nrm.getZ(a));
    }
    // Same along the strip: profile point 0 and point PROF of every ring coincide (the lip is a closed section).
    for (let i = 0; i <= nS; i++) {
      const a = i * stride, b = i * stride + PROF;
      const x = nrm.getX(a) + nrm.getX(b), y = nrm.getY(a) + nrm.getY(b), z = nrm.getZ(a) + nrm.getZ(b);
      const l = Math.hypot(x, y, z) || 1;
      nrm.setXYZ(a, x / l, y / l, z / l);
      nrm.setXYZ(b, x / l, y / l, z / l);
    }
    return g;
  };
  const cockpitRim = bodyGeo ? conformingRim(bodyGeo) : loftStrip(rimCurve, true, 72, outerProf);

  // Flush sculpted U-shaped high-density FIA Alcantara headrest bolster nested cleanly INSIDE rear cockpit arc!
  const hrCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3( 0.206, 0.596,  0.160),
    new THREE.Vector3( 0.184, 0.606, -0.030),
    new THREE.Vector3( 0.110, 0.620, -0.155),
    new THREE.Vector3( 0.000, 0.628, -0.190),
    new THREE.Vector3(-0.110, 0.620, -0.155),
    new THREE.Vector3(-0.184, 0.606, -0.030),
    new THREE.Vector3(-0.206, 0.596,  0.160),
  ], false);
  // The headrest pad climbs only part of the way, and hardly at all ahead of the helmet, so it never hides the chin
  for (const pt of hrCurve.points) pt.y += cockpitShoulderRise(pt.x, pt.z) * (0.5 - 0.4 * smoothstep(0.0, 0.3, pt.z));
  const hrProf = [
    [ 0.016,  0.014],
    [-0.008,  0.022],
    [-0.036,  0.014],
    [-0.048, -0.012],
    [-0.038, -0.068],
    [ 0.016, -0.068],
  ];
  // The pad wraps the back and sides of the helmet only (it stops level with the middle of the helmet). Towards its
  // two front ends it slims down and runs outwards into the cockpit wall, so no loose black strip is left sticking forward.
  const hrTaper = (t) => {
    const e = smoothstep(0, 0.30, t) * smoothstep(0, 0.30, 1 - t);
    return [0.30 + 0.70 * e, (1 - e) * 0.020, (1 - e) * 0.040];
  };
  const headrest = loftStrip(hrCurve, false, 44, hrProf, hrTaper);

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

  // ULTRA-CLEAN FLUSH HORSESHOE FRONT BEZEL + 100% PITCH-BLACK HOLLOW THROAT (v35 — bold Ref 3 oval!)
  const rOutFront = makeHorseshoe({ rxTop: 0.098, rxBot: 0.114, yBot: 0.745, yTop: 1.006, zTop: -0.285, zBot: -0.305 });
  const rOut1     = makeHorseshoe({ rxTop: 0.099, rxBot: 0.115, yBot: 0.743, yTop: 1.005, zTop: -0.312, zBot: -0.324 });
  const rOut2     = makeHorseshoe({ rxTop: 0.099, rxBot: 0.115, yBot: 0.740, yTop: 1.002, zTop: -0.342, zBot: -0.350 });
  const rOutTuck  = makeHorseshoe({ rxTop: 0.088, rxBot: 0.102, yBot: 0.735, yTop: 0.986, zTop: -0.382, zBot: -0.388 });

  const rInLip    = makeHorseshoe({ rxTop: 0.088, rxBot: 0.104, yBot: 0.757, yTop: 0.994, zTop: -0.289, zBot: -0.309 });
  const rInMid    = makeHorseshoe({ rxTop: 0.082, rxBot: 0.098, yBot: 0.756, yTop: 0.980, zTop: -0.308, zBot: -0.318 });
  const rInDeep   = makeHorseshoe({ rxTop: 0.068, rxBot: 0.082, yBot: 0.752, yTop: 0.945, zTop: -0.326, zBot: -0.326 });

  const airboxOuter = loft([rOutFront, rOut1, rOut2, rOutTuck], { capBack: false });

  return {
    airboxOuter,
    // Crisp 1.2cm rolled front rim ONLY (NO 7cm blue inner sleeve inside the mouth!)
    airboxLip: loft([rInLip, rOutFront], { flip: false }),
    // 100% pure pitch-black hollow throat starting immediately at rInLip!
    airboxDuct: loft([rInLip, rInMid, rInDeep], { flip: true, capBack: true }),
  };
}

/**
 * 3. SEAMLESS HOLLOW FIA 2026 SIDEPOD COWL + TRUE OVERBITE PITCH-BLACK ENGINE INTAKE (v16!)
 * - True dramatic FIA 2026 overbite: sleek upper brow extends ~11-14cm ahead of recessed, thinned lower chin lip
 * - Wider (+18%) horizontal-D pitch-black engine mouth framed by a taut ~45mm solid painted blue outer C-cheek
 * - Exact super-ellipse inverse UV projection (zero bloated yellow brow blotch, zero stretched lower-lip logo)
 * - C1-flush rear tangent merge matching unifiedBody's exact cross-section at z=-0.10..-0.35 (zero transverse seam!)
 */
export function buildFia2026SidepodIntake(s) {
  const nV = 56;
  const makeRing = ({ xIn, xOut, yBot, yTop, zTopIn, zTopOut, zBotIn, zBotOut, pX = 0.68, pY = 0.74, arch = 0.020, inLift = 0.0, bodyWeld = 0.0, tuck = 0.0 }) => {
    const cx = 0.5 * (xIn + xOut), rx = 0.5 * (xOut - xIn);
    const cy = 0.5 * (yBot + yTop), ry = 0.5 * (yTop - yBot);
    const pts = [];
    for (let k = 0; k < nV; k++) {
      const a = (k / nV) * Math.PI * 2; // 0 = outer cheek, PI/2 = top brow, PI = monocoque, 3PI/2 = lower chin
      const ca = Math.cos(a), sa = Math.sin(a);
      const sx = Math.sign(ca) * Math.pow(Math.abs(ca), pX);
      const sy = Math.sign(sa) * Math.pow(Math.abs(sa), pY);
      let xAbs = cx + sx * rx;
      const uOut = Math.max(0, Math.min(1, (xAbs - xIn) / Math.max(1e-4, xOut - xIn)));
      const topMix = smoothstep(-0.55, 0.55, sa);
      const zTop = zTopIn + (zTopOut - zTopIn) * Math.pow(uOut, 1.06);
      const zBot = zBotIn + (zBotOut - zBotIn) * Math.pow(uOut, 1.06);
      const z = zBot + (zTop - zBot) * topMix;
      const yArch = Math.sin(uOut * Math.PI) * arch - uOut * 0.016 + Math.pow(1 - uOut, 2.0) * inLift;
      let y = cy + sy * ry + yArch * topMix;
      let x = s * xAbs;

      // TRUE ONE-PIECE ANALYTICAL WELD: smoothly morph rear cowl rings onto unifiedBody's EXACT (x, y) surface!
      // Eliminates the competing-ellipse blister, grey lower belly lobe, and vertical stripe step 100%!
      if (bodyWeld > 0.001) {
        // Map local cowl angle a in [0..2PI] -> unifiedBody polar angle spanning outer flank [-0.46PI..+0.42PI]
        // Outer cheek (a=0) -> 0, top (a=PI/2) -> +0.34PI (shoulder), bottom (a=3PI/2) -> -0.34PI (lower belly)
        let aLocal = a <= Math.PI ? a : a - Math.PI * 2; // [-PI..+PI]
        const outerWeight = smoothstep(-0.85, 0.15, ca); // 1 on outer/top/bottom flank, 0 on hidden inboard wall
        const w = bodyWeld * outerWeight;
        if (w > 0.001) {
          // Map aLocal in [-0.65PI..+0.65PI] cleanly into unifiedBody's outer sidepod arc [-0.42PI..+0.36PI]
          const tAng = Math.max(-1, Math.min(1, aLocal / (Math.PI * 0.65)));
          const aBodyRel = tAng >= 0 ? tAng * (Math.PI * 0.36) : tAng * (Math.PI * 0.42);
          const aBody = s > 0 ? (aBodyRel < 0 ? aBodyRel + Math.PI * 2 : aBodyRel) : (Math.PI - aBodyRel);
          const bp = evalUnifiedSidepodPoint(z, aBody);
          // Micro-tuck on final ring prevents z-fighting while keeping exact C1 tangent alignment!
          const bx = bp.x - s * tuck * Math.max(0, Math.cos(aBodyRel));
          const by = bp.y - tuck * Math.max(0, Math.sin(aBodyRel));
          x = x * (1 - w) + bx * w;
          y = y * (1 - w) + by * w;
        }
      }
      pts.push([x, y, z]);
    }
    if (s < 0) pts.reverse();
    return pts;
  };

  // Loft helper with EXACT super-ellipse inverse UV projection matching unifiedBody (zero bloated stripe, zero decals on lip!)
  const loft = (rings, { flip = false, capBack = false, bodyUV = false } = {}) => {
    const nR = rings.length, st = nV + 1;
    const pos = [], uvs = [], idx = [];
    for (let i = 0; i < nR; i++) {
      const vLin = nR > 1 ? i / (nR - 1) : 0;
      for (let j = 0; j <= nV; j++) {
        const pt = rings[i][j % nV];
        pos.push(pt[0], pt[1], pt[2]);
        if (bodyUV) {
          const vCoord = Math.max(0, Math.min(1, (2.905 - pt[2]) / (2.905 - (-2.14))));
          // Use true outer cowl envelope width wRef (>= 0.71) so nx NEVER clamps to 1.0 across the brow top!
          // That eliminates the 3x-wide bloated yellow blotch and keeps all 3 stripes razor-thin & uniform!
          const tPod = smoothstep(0.62, -0.38, pt[2]);
          const wRef = 0.715 + 0.132 * tPod;
          const cyRef = 0.345 - 0.024 * tPod;
          const ryRef = 0.275 - 0.014 * tPod;
          const nx = Math.max(-1, Math.min(1, pt[0] / wRef));
          const ny = Math.max(-1, Math.min(1, (pt[1] - cyRef) / ryRef));
          const pHalf = ny >= 0 ? 1.32 : 1.30;
          const ca = Math.sign(nx) * Math.pow(Math.abs(nx), pHalf);
          const sa = Math.sign(ny) * Math.pow(Math.abs(ny), pHalf);
          let ang = Math.atan2(sa, ca);
          if (ang < 0) ang += Math.PI * 2;
          let uCoord = ang / (Math.PI * 2);
          // Keep inner rolled lip & lower chin underside in pure solid FIA navy (zero decal bleeding!)
          if (i <= 1 || ny < -0.25) {
            uCoord = s > 0 ? 0.86 : 0.64;
          } else {
            if (s > 0 && j === nV && uCoord < 0.15) uCoord = 1.0;
            if (s > 0 && j === 0 && uCoord > 0.85) uCoord = 0.0;
          }
          uvs.push(uCoord, vCoord);
        } else {
          uvs.push(j / nV, vLin);
        }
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

  // True One-Piece Welded FIA 2026 Overbite Cowl (v33):
  // Front rings (cInner..cLipOut) sculpt the overbite mouth & solid rounded C-cheek;
  // Rear rings (cCheek..cTuck) analytically weld onto evalUnifiedSidepodPoint(z, aBody) with bodyWeld 0.35 -> 1.00!
  const cInner  = makeRing({ xIn: 0.252, xOut: 0.646, yBot: 0.314, yTop: 0.530, zTopIn: 0.522, zTopOut: 0.376, zBotIn: 0.368, zBotOut: 0.248, pX: 0.64, pY: 0.74, arch: 0.022, inLift: 0.018 });
  const cLipIn  = makeRing({ xIn: 0.238, xOut: 0.668, yBot: 0.304, yTop: 0.546, zTopIn: 0.586, zTopOut: 0.418, zBotIn: 0.396, zBotOut: 0.268, pX: 0.64, pY: 0.74, arch: 0.022, inLift: 0.036 });
  const cLipOut = makeRing({ xIn: 0.226, xOut: 0.692, yBot: 0.282, yTop: 0.562, zTopIn: 0.570, zTopOut: 0.378, zBotIn: 0.375, zBotOut: 0.248, pX: 0.68, pY: 0.75, arch: 0.018, inLift: 0.044 });
  const cCheek  = makeRing({ xIn: 0.218, xOut: 0.734, yBot: 0.175, yTop: 0.584, zTopIn: 0.410, zTopOut: 0.240, zBotIn: 0.275, zBotOut: 0.185, pX: 0.74, pY: 0.76, arch: 0.010, inLift: 0.018, bodyWeld: 0.30, tuck: 0.000 });
  const cMid1   = makeRing({ xIn: 0.212, xOut: 0.768, yBot: 0.080, yTop: 0.594, zTopIn: 0.220, zTopOut: 0.100, zBotIn: 0.145, zBotOut: 0.085, pX: 0.77, pY: 0.78, arch: 0.004, inLift: 0.006, bodyWeld: 0.68, tuck: 0.000 });
  const cMid2   = makeRing({ xIn: 0.210, xOut: 0.796, yBot: 0.062, yTop: 0.596, zTopIn: 0.040, zTopOut: 0.000, zBotIn: 0.020, zBotOut: 0.000, pX: 0.78, pY: 0.78, arch: 0.000, inLift: 0.000, bodyWeld: 0.94, tuck: 0.0005 });
  const cFlush  = makeRing({ xIn: 0.210, xOut: 0.822, yBot: 0.056, yTop: 0.592, zTopIn: -0.075, zTopOut: -0.085, zBotIn: -0.075, zBotOut: -0.085, pX: 0.78, pY: 0.78, arch: 0.000, inLift: 0.000, bodyWeld: 1.00, tuck: 0.0015 });
  const cTuck   = makeRing({ xIn: 0.210, xOut: 0.834, yBot: 0.056, yTop: 0.586, zTopIn: -0.155, zTopOut: -0.165, zBotIn: -0.155, zBotOut: -0.165, pX: 0.78, pY: 0.78, arch: 0.000, inLift: 0.000, bodyWeld: 1.00, tuck: 0.0045 });

  // Deep pure pitch-black hollow engine cavity starting flush at cInner and capping cleanly ahead of unifiedBody ramp!
  const tMid    = makeRing({ xIn: 0.264, xOut: 0.618, yBot: 0.320, yTop: 0.518, zTopIn: 0.380, zTopOut: 0.260, zBotIn: 0.310, zBotOut: 0.210, pX: 0.66, pY: 0.74, arch: 0.016 });
  const tDeep   = makeRing({ xIn: 0.274, xOut: 0.545, yBot: 0.332, yTop: 0.502, zTopIn: 0.285, zTopOut: 0.195, zBotIn: 0.245, zBotOut: 0.180, pX: 0.68, pY: 0.76, arch: 0.008 });

  return {
    lip: loft([cInner, cLipIn, cLipOut, cCheek, cMid1, cMid2, cFlush, cTuck], { flip: false, capBack: false, bodyUV: true }),
    throat: loft([cInner, tMid, tDeep], { flip: true, capBack: true, bodyUV: false }),
    mouthFace: loft([tMid, tDeep], { flip: false, capBack: true, bodyUV: false }),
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
    // Part A: Sleek curving 3D in-wash bargeboard w/ gently rounded top-front leading edge (exact Ref 2 & Ref 10!)
    const inwashVane = makeLoftedBlade(s, [
      { z:  1.08, xBot: 0.895, xTop: 0.918, yBot: 0.044, yTop: 0.338, thick: 0.016 },
      { z:  0.96, xBot: 0.875, xTop: 0.896, yBot: 0.044, yTop: 0.356, thick: 0.017 },
      { z:  0.74, xBot: 0.822, xTop: 0.836, yBot: 0.045, yTop: 0.312, thick: 0.016 },
      { z:  0.50, xBot: 0.752, xTop: 0.752, yBot: 0.046, yTop: 0.236, thick: 0.015 },
      { z:  0.26, xBot: 0.678, xTop: 0.674, yBot: 0.048, yTop: 0.148, thick: 0.013 },
      { z:  0.08, xBot: 0.624, xTop: 0.620, yBot: 0.050, yTop: 0.092, thick: 0.012 },
    ], 26, 8, 0.020);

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
  const HALF_SPAN = 0.728;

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

  // Tauter, crisper 3D-cambered 3-element gull-wing nesting (matches Ref 3 & Ref 7 low-slung M-wave!)
  const fwMain = makeSweptElement({
    span: HALF_SPAN * 2, chordCenter: 0.295, chordTip: 0.248, thick: 0.028, camber: 0.024,
    sweepBack: 0.19, ampArch: 0.048, centerDip: 0.028, tipDrop: 0.018,
  });
  const fwFlap2 = makeSweptElement({
    span: HALF_SPAN * 2 - 0.01, chordCenter: 0.205, chordTip: 0.198, thick: 0.024, camber: 0.030,
    sweepBack: 0.15, ampArch: 0.046, centerDip: 0.018, tipDrop: 0.010, tipLift: 0.032,
  });
  const fwFlap3 = makeSweptElement({
    span: HALF_SPAN * 2 - 0.02, chordCenter: 0.188, chordTip: 0.192, thick: 0.022, camber: 0.032,
    sweepBack: 0.11, ampArch: 0.040, centerDip: 0.008, tipDrop: 0.005, tipLift: 0.064,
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
    epShape.lineTo(0.645, 0.300);
    epShape.quadraticCurveTo(0.62, 0.362, 0.50, 0.356);
    // Smooth gentle convex dolphin-fin upper sweep staying strictly below nosecone profile (Ref 2 & Ref 5!)
    // taller plate with a straighter diagonal leading edge
    epShape.bezierCurveTo(0.36, 0.340, 0.14, 0.170, 0.03, 0.090);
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
      const tH = smoothstep(0.05, 0.362, ly);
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
      const xLocal = s * u * 0.244 * widthScale;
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
      // Stations are spread evenly across the span. (The old tip-roll formula put every station of the middle 76% at
      // the same x, which stacked the centre's dipped profile on itself and left a visible step where each end
      // section began, so the ends looked like separate, misaligned pieces.)
      const x = ux * halfS;
      // A gentle droop over the last 12% of the span only, easing in smoothly, so each end meets the endplate cleanly
      const tipT = smoothstep(0.76, 1.0, ax);
      const tipDropY = -tipT * tipT * tipRollDown;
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
  // Span fits between the endplates, which now sit just inside the rear tyres' inner faces (they used to cut into the
  // tyres). The tips are nearly straight so each element meets the endplate squarely instead of drooping into it.
  const rwMain    = makeWingElement(1.135, 0.335, 0.030, 0.026, 0.020, 0.010);
  const rwMidFlap = makeWingElement(1.130, 0.195, 0.024, 0.020, 0.008, 0.006);
  const rwTopFlap = makeWingElement(1.110, 0.185, 0.022, 0.018, 0.004, 0.004);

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
      // Rear tyre inner face is at |x| = 0.5875: keep the plate (9 mm half-thickness + bevel) clear of it
      const xCenter = s * (0.566 - 0.060 * tLow * tLow - 0.022 * tTop * tTop);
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

  // ONE SKIN. The hoop and the front pillar are not two tubes pushed together any more: both are described as
  // a "distance from the surface" field, the two fields are melted into each other (smooth union) and the skin is
  // then wrapped around the result. The pillar therefore grows out of the hoop through a real fillet, with a single
  // continuous surface and continuous shading across the join - like a one-piece moulding.
  const pilCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.626, 1.055), // long nose foot buried in the chassis spine
    new THREE.Vector3(0, 0.672, 0.960),
    new THREE.Vector3(0, 0.748, 0.872),
    new THREE.Vector3(0, 0.828, 0.782),
    new THREE.Vector3(0, 0.878, 0.695),
    new THREE.Vector3(0, 0.892, 0.625), // hoop apex
  ]);

  const p = new THREE.Vector3();
  const tang = new THREE.Vector3();
  const upWorld = new THREE.Vector3(0, 1, 0);
  const outVec = new THREE.Vector3();
  const orthoUp = new THREE.Vector3();
  const xAxis = new THREE.Vector3(1, 0, 0);
  const R_T = 0.020; // length of each "bead" along the tube; beads sit ~3.5 mm apart so the tube is smooth

  const hoopLen = hoopCurve.getLength();
  const hoopS = [];
  const HN = 680;
  for (let i = 0; i <= HN; i++) {
    const t = i / HN;
    hoopCurve.getPointAt(t, p);
    hoopCurve.getTangentAt(t, tang).normalize();
    outVec.crossVectors(tang, upWorld);
    if (outVec.lengthSq() < 1e-5) outVec.set(0, 0, 1);
    outVec.normalize();
    orthoUp.crossVectors(outVec, tang).normalize();
    const frontPad = Math.exp(-Math.pow((t - 0.5) / 0.125, 2));
    const rearTaper = smoothstep(0.0, 0.10, t) * smoothstep(0.0, 0.10, 1 - t);
    const rW = (0.0325 + frontPad * 0.0085) * (0.86 + 0.14 * rearTaper);
    const rH = (0.0265 + frontPad * 0.0010) * (0.84 + 0.16 * rearTaper);
    hoopS.push({
      cx: p.x, cy: p.y, cz: p.z,
      ax: outVec.x, ay: outVec.y, az: outVec.z,
      bx: orthoUp.x, by: orthoUp.y, bz: orthoUp.z,
      tx: tang.x, ty: tang.y, tz: tang.z,
      ra: rW, rb: rH, s: t * hoopLen,
    });
  }

  const pilLen = pilCurve.getLength();
  const pilS = [];
  const PN = 170;
  for (let i = 0; i <= PN; i++) {
    const t = (i / PN) * 0.95; // stops just short of the apex: the last bit is the hoop itself
    pilCurve.getPointAt(t, p);
    pilCurve.getTangentAt(t, tang).normalize();
    orthoUp.crossVectors(xAxis, tang).normalize(); // "top" of the blade (faces up and forward)
    const footBlend = Math.pow(Math.max(0, 1 - t / 0.28), 1.85);
    const waist = smoothstep(0.08, 0.30, t) * (1 - smoothstep(0.55, 0.80, t));
    const fan = smoothstep(0.50, 0.95, t);
    // 24 mm wide blade through the driver's sight line, full width at the foot, opening out as it reaches the hoop.
    const rx = 0.0210 - 0.0090 * waist + footBlend * 0.012 + fan * 0.030;
    const rTop = 0.0285 + footBlend * 0.014 - fan * 0.0040;
    const rBot = 0.0440 + footBlend * 0.022 - fan * 0.0190;
    const shift = 0.5 * (rTop - rBot);
    pilS.push({
      cx: p.x, cy: p.y + orthoUp.y * shift, cz: p.z + orthoUp.z * shift,
      ax: 1, ay: 0, az: 0,
      bx: 0, by: orthoUp.y, bz: orthoUp.z,
      tx: tang.x, ty: tang.y, tz: tang.z,
      ra: rx, rb: 0.5 * (rTop + rBot), s: t * pilLen,
    });
  }

  // --- distance fields on a 7 mm grid -------------------------------------------------------------------------
  const H = 0.007, PAD = 0.055, BLEND = 0.036;
  const X0 = -0.36, Y0 = 0.50, Z0 = -0.61;
  const nx = Math.ceil(0.72 / H) + 1, ny = Math.ceil(0.48 / H) + 1, nz = Math.ceil(1.76 / H) + 1;
  const nxy = nx * ny;
  const fH = new Float32Array(nxy * nz).fill(1);
  const fP = new Float32Array(nxy * nz).fill(1);
  const splat = (list, f) => {
    for (const q of list) {
      // The bead's numbers are read out once here. Looked up afresh at each of the 25,000 grid points a bead covers
      // (18 million look-ups of each while the first car is built) they cost more than the sums themselves.
      const cx = q.cx, cy = q.cy, cz = q.cz, ax = q.ax, ay = q.ay, az = q.az, bx = q.bx, by = q.by, bz = q.bz, tx = q.tx, ty = q.ty, tz = q.tz;
      const dInside = -Math.min(q.ra, q.rb);
      const R = Math.max(q.ra, q.rb, R_T) + PAD;
      const i0 = Math.max(0, Math.floor((cx - R - X0) / H)), i1 = Math.min(nx - 1, Math.ceil((cx + R - X0) / H));
      const j0 = Math.max(0, Math.floor((cy - R - Y0) / H)), j1 = Math.min(ny - 1, Math.ceil((cy + R - Y0) / H));
      const k0 = Math.max(0, Math.floor((cz - R - Z0) / H)), k1 = Math.min(nz - 1, Math.ceil((cz + R - Z0) / H));
      const ia = 1 / q.ra, ib = 1 / q.rb, it = 1 / R_T;
      for (let k = k0; k <= k1; k++) {
        const dz = Z0 + k * H - cz;
        for (let j = j0; j <= j1; j++) {
          const dy = Y0 + j * H - cy;
          let o = k * nxy + j * nx + i0;
          for (let i = i0; i <= i1; i++, o++) {
            const dx = X0 + i * H - cx;
            const qa = (dx * ax + dy * ay + dz * az) * ia;
            const qb = (dx * bx + dy * by + dz * bz) * ib;
            const qt = (dx * tx + dy * ty + dz * tz) * it;
            const kk = Math.sqrt(qa * qa + qb * qb + qt * qt);
            const d = kk > 1e-6 ? (kk - 1) * Math.sqrt(dx * dx + dy * dy + dz * dz) / kk : dInside;
            if (d < f[o]) f[o] = d;
          }
        }
      }
    }
  };
  splat(hoopS, fH);
  splat(pilS, fP);
  const F = new Float32Array(nxy * nz);
  const inside = new Uint8Array(nxy * nz); // 1 where the grid point is inside the halo (field below zero)
  const rowInside = new Uint8Array(ny * nz + ny + 1); // 1 where a row of grid points (along x) has any point inside
  for (let o = 0; o < F.length; o++) {
    const a = fH[o], b = fP[o];
    const hh = Math.max(BLEND - Math.abs(a - b), 0) / BLEND;
    F[o] = Math.min(a, b) - hh * hh * BLEND * 0.25;
    if (F[o] < 0) { inside[o] = 1; rowInside[(o / nx) | 0] = 1; }
  }
  const tri = (f, x, y, z) => {
    const gx = Math.min(nx - 1.001, Math.max(0, (x - X0) / H));
    const gy = Math.min(ny - 1.001, Math.max(0, (y - Y0) / H));
    const gz = Math.min(nz - 1.001, Math.max(0, (z - Z0) / H));
    const i = Math.floor(gx), j = Math.floor(gy), k = Math.floor(gz);
    const u = gx - i, v = gy - j, w = gz - k;
    const o = k * nxy + j * nx + i;
    const c00 = f[o] * (1 - u) + f[o + 1] * u;
    const c10 = f[o + nx] * (1 - u) + f[o + nx + 1] * u;
    const c01 = f[o + nxy] * (1 - u) + f[o + nxy + 1] * u;
    const c11 = f[o + nxy + nx] * (1 - u) + f[o + nxy + nx + 1] * u;
    return (c00 * (1 - v) + c10 * v) * (1 - w) + (c01 * (1 - v) + c11 * v) * w;
  };

  // --- wrap the skin (surface nets: one vertex per grid cell the surface passes through) ------------------------
  const cellV = new Int32Array(nxy * nz).fill(-1);
  const vp = [];
  const CO = [0, 1, nx, nx + 1, nxy, nxy + 1, nxy + nx, nxy + nx + 1];
  const CX = [0, 1, 0, 1, 0, 1, 0, 1], CY = [0, 0, 1, 1, 0, 0, 1, 1], CZ = [0, 0, 0, 0, 1, 1, 1, 1];
  const ED = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const cv = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) {
    // (the halo is a thin tube in a big box: three rows in four have no point inside in any of the four rows of grid
    // points round them, so none of their cells can be cut by the skin)
    const row = k * ny + j;
    if (!(rowInside[row] | rowInside[row + 1] | rowInside[row + ny] | rowInside[row + ny + 1])) continue;
    for (let i = 0; i < nx - 1; i++) {
    const o = k * nxy + j * nx + i;
    // (nearly every cell is wholly outside or wholly inside: settle that from the flags before touching the field)
    const neg = inside[o] + inside[o + 1] + inside[o + nx] + inside[o + nx + 1] + inside[o + nxy] + inside[o + nxy + 1] + inside[o + nxy + nx] + inside[o + nxy + nx + 1];
    if (neg === 0 || neg === 8) continue;
    for (let c = 0; c < 8; c++) cv[c] = F[o + CO[c]];
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of ED) {
      if ((cv[a] < 0) === (cv[b] < 0)) continue;
      const m = cv[a] / (cv[a] - cv[b]);
      sx += CX[a] + (CX[b] - CX[a]) * m; sy += CY[a] + (CY[b] - CY[a]) * m; sz += CZ[a] + (CZ[b] - CZ[a]) * m; n++;
    }
    cellV[o] = vp.length / 3;
    vp.push(X0 + (i + sx / n) * H, Y0 + (j + sy / n) * H, Z0 + (k + sz / n) * H);
    }
  }
  const quads = [];
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) {
    const row = k * ny + j;
    if (!(rowInside[row] | rowInside[row + 1] | rowInside[row + ny])) continue; // no skin can cross between these rows
    for (let i = 1; i < nx - 1; i++) {
    const o = k * nxy + j * nx + i;
    const s0 = inside[o];
    if (s0 !== inside[o + 1]) quads.push(cellV[o], cellV[o - nx], cellV[o - nx - nxy], cellV[o - nxy]);
    if (s0 !== inside[o + nx]) quads.push(cellV[o], cellV[o - 1], cellV[o - 1 - nxy], cellV[o - nxy]);
    if (s0 !== inside[o + nxy]) quads.push(cellV[o], cellV[o - 1], cellV[o - 1 - nx], cellV[o - nx]);
    }
  }

  // --- per-vertex normal (slope of the field => perfectly smooth shading) and position along / around each tube --
  const nv = vp.length / 3;
  const vn = new Float32Array(nv * 3);
  const vPart = new Uint8Array(nv);       // 0 = belongs to the hoop, 1 = to the pillar
  const vUV = new Float32Array(nv * 4);   // hoop (along, around), pillar (along, around)
  // (centres of every second bead as plain number rows: this search runs 36,000 times over them)
  const centresOf = (list) => {
    const c = new Float64Array(Math.ceil(list.length / 2) * 3);
    for (let m = 0, n = 0; m < list.length; m += 2, n += 3) { c[n] = list[m].cx; c[n + 1] = list[m].cy; c[n + 2] = list[m].cz; }
    return c;
  };
  const hoopC = centresOf(hoopS), pilC = centresOf(pilS);
  const nearest = (list, x, y, z, out, at) => {
    const c = list === hoopS ? hoopC : pilC;
    let best = 1e9, bq = list[0];
    for (let n = 0; n < c.length; n += 3) {
      const dx = x - c[n], dy = y - c[n + 1], dz = z - c[n + 2];
      const d = dx * dx + dy * dy + dz * dz;
      if (d < best) { best = d; bq = list[(n / 3) * 2]; }
    }
    const dx = x - bq.cx, dy = y - bq.cy, dz = z - bq.cz;
    out[at] = (bq.s + dx * bq.tx + dy * bq.ty + dz * bq.tz) / 0.19;
    out[at + 1] = Math.atan2(dx * bq.bx + dy * bq.by + dz * bq.bz, dx * bq.ax + dy * bq.ay + dz * bq.az) / (Math.PI * 2);
  };
  for (let v = 0; v < nv; v++) {
    let x = vp[v * 3], y = vp[v * 3 + 1], z = vp[v * 3 + 2];
    // slide the vertex exactly onto the surface (removes the faint grid ripple, most visible on the thin blade)
    for (let it = 0; it < 3; it++) {
      const d0 = tri(F, x, y, z);
      const ex = (tri(F, x + H, y, z) - tri(F, x - H, y, z)) / (2 * H);
      const ey = (tri(F, x, y + H, z) - tri(F, x, y - H, z)) / (2 * H);
      const ez = (tri(F, x, y, z + H) - tri(F, x, y, z - H)) / (2 * H);
      const e2 = ex * ex + ey * ey + ez * ez;
      if (e2 < 1e-6) break;
      const st = Math.max(-0.5 * H, Math.min(0.5 * H, d0 / Math.sqrt(e2)));
      const el = Math.sqrt(e2);
      x -= st * ex / el; y -= st * ey / el; z -= st * ez / el;
    }
    vp[v * 3] = x; vp[v * 3 + 1] = y; vp[v * 3 + 2] = z;
    const gx = tri(F, x + H, y, z) - tri(F, x - H, y, z);
    const gy = tri(F, x, y + H, z) - tri(F, x, y - H, z);
    const gz = tri(F, x, y, z + H) - tri(F, x, y, z - H);
    const gl = Math.hypot(gx, gy, gz) || 1;
    vn[v * 3] = gx / gl; vn[v * 3 + 1] = gy / gl; vn[v * 3 + 2] = gz / gl;
    vPart[v] = tri(fP, x, y, z) < tri(fH, x, y, z) ? 1 : 0;
    nearest(hoopS, x, y, z, vUV, v * 4);
    nearest(pilS, x, y, z, vUV, v * 4 + 2);
  }

  // Each corner of the skin is stored once and shared by the triangles round it. A corner is the same corner when it
  // is the same skin point, textured as the same part (hoop or pillar) with the same wrap of the "around" coordinate:
  // those are told apart by number here. (This used to be done afterwards, by writing all 106,000 loose corners out
  // and having them compared as pieces of text: same 18,000 corners in the same order, but a slow way to get there.)
  const pos = [], nor = [], uvs = [], index = [];
  const cornerId = new Int32Array(nv * 6).fill(-1);
  const emit = (a, b, c) => {
    // face must look the same way as the field slope (outwards)
    const ax = vp[a * 3], ay = vp[a * 3 + 1], az = vp[a * 3 + 2];
    const e1x = vp[b * 3] - ax, e1y = vp[b * 3 + 1] - ay, e1z = vp[b * 3 + 2] - az;
    const e2x = vp[c * 3] - ax, e2y = vp[c * 3 + 1] - ay, e2z = vp[c * 3 + 2] - az;
    const fx = e1y * e2z - e1z * e2y, fy = e1z * e2x - e1x * e2z, fz = e1x * e2y - e1y * e2x;
    const dot = fx * (vn[a * 3] + vn[b * 3] + vn[c * 3]) + fy * (vn[a * 3 + 1] + vn[b * 3 + 1] + vn[c * 3 + 1]) + fz * (vn[a * 3 + 2] + vn[b * 3 + 2] + vn[c * 3 + 2]);
    if (dot < 0) { const t2 = b; b = c; c = t2; }
    const part = (vPart[a] + vPart[b] + vPart[c]) >= 2 ? 2 : 0;
    const u0 = vUV[a * 4 + part], w0 = vUV[a * 4 + part + 1];
    for (let n = 0; n < 3; n++) {
      const v = n === 0 ? a : n === 1 ? b : c;
      let w = vUV[v * 4 + part + 1];
      let wrap = 1;
      if (w - w0 > 0.5) { w -= 1; wrap = 0; } else if (w0 - w > 0.5) { w += 1; wrap = 2; }
      const key = v * 6 + (part ? 3 : 0) + wrap;
      let id = cornerId[key];
      if (id < 0) {
        id = cornerId[key] = pos.length / 3;
        pos.push(vp[v * 3], vp[v * 3 + 1], vp[v * 3 + 2]);
        nor.push(vn[v * 3], vn[v * 3 + 1], vn[v * 3 + 2]);
        uvs.push(vUV[v * 4 + part], w);
      }
      index.push(id);
    }
    void u0;
  };
  for (let q = 0; q < quads.length; q += 4) {
    const a = quads[q], b = quads[q + 1], c = quads[q + 2], d = quads[q + 3];
    if (a < 0 || b < 0 || c < 0 || d < 0) continue;
    emit(a, b, c);
    emit(a, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(index);
  return geo;
}

/**
 * 8. FIA 2026 SMOOTH DOMED AERODYNAMIC WHEEL COVERS (sized for wider muscular 2026 slicks!)
 */
export function buildFia2026WheelCover(width, outSide) {
  const xRim = width * 0.452;
  // Listed from the rim inwards so the faces look OUT of the wheel (the old order faced inwards and was culled).
  // Sculpted FIA 2026 aero cover: crisp beveled outer rim lip, subtle outer aero step, smooth concave dish
  // sweeping into a deep recessed hub cup that frames the compound ring and center-lock nut.
  const pts = [
    new THREE.Vector2(0.2375, xRim - 0.032),
    new THREE.Vector2(0.2375, xRim - 0.004),
    new THREE.Vector2(0.2325, xRim + 0.002),
    new THREE.Vector2(0.2220, xRim + 0.002),
    new THREE.Vector2(0.2120, xRim - 0.002),
    new THREE.Vector2(0.1750, xRim - 0.004),
    new THREE.Vector2(0.1320, xRim - 0.008),
    new THREE.Vector2(0.1050, xRim - 0.011),
    new THREE.Vector2(0.0955, xRim - 0.028),
    new THREE.Vector2(0.0680, xRim - 0.031),
    new THREE.Vector2(0.0000, xRim - 0.031),
  ];
  const geo = new THREE.LatheGeometry(pts, 32);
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
  const BASE_D = -0.145; // wall depth below Y0 (flat underside at y = -0.110; 2 cm shorter below the chin than before)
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

/** Soft occlusion on the painted skin beneath the three halo feet and along the
 * floor return. Chassis space (including the halo mounting offset), independent
 * of UV seams, lighting and team artwork. Linear RGB, one bake per batch. */
export function bakeBodyContacts(geometry) {
  if (geometry.attributes.color) return;
  const p = geometry.attributes.position;
  // Four-byte stride is required by WebGPU; the paint remains opaque.
  const rgba = new Uint8Array(p.count * 4);
  for (let i = 0; i < p.count; i++) {
    const x = Math.abs(p.getX(i)), y = p.getY(i), z = p.getZ(i);
    const nose = (x / 0.105) ** 2 + ((z - 1.015) / 0.21) ** 2 + ((y - 0.67) / 0.16) ** 2;
    const leg = ((x - 0.277) / 0.11) ** 2 + ((z + 0.39) / 0.22) ** 2 + ((y - 0.65) / 0.17) ** 2;
    const foot = 1 - smoothstep(0, 1, Math.min(nose, leg));
    const floor = (1 - smoothstep(0.09, 0.28, y)) * (1 - smoothstep(0.55, 0.94, z));
    const shade = Math.round(255 * (1 - 0.36 * foot - 0.23 * floor));
    rgba[4 * i] = rgba[4 * i + 1] = rgba[4 * i + 2] = shade;
    rgba[4 * i + 3] = 255;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(rgba, 4, true));
}
