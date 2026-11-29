/**
 * Shared single-source-of-truth geometry for Monza's open Variante del Rettifilo (Turn 1–2)
 * chicane complex and straight-on paved asphalt escape road (s = 515 .. 765 m).
 *
 * In real Monza / F1 2026:
 * - Turn 1 straight-on is NOT a wall or gravel trap: the Rettifilo Tribune main straight
 *   continues straight ahead as an open dark-asphalt escape road (~11.8 m wide) fitted with
 *   4 staggered rows of red-and-white chevron polystyrene slalom boards before rejoining
 *   Curva Biassono past Turn 2 (s ~ 725–755 m).
 * - Inside Turn 1 (right) and Turn 2 (left), the Tricolore kerbs are hugged by smooth curved
 *   low-profile rounded orange banana crescents (NOT boxy rectangular blocks or tall yellow
 *   cylinder bollards), backed by bright emerald-green painted aprons and an open dark-asphalt
 *   infield pad — with the outer Armco barrier pushed wide away from both apexes.
 *
 * Used identically by:
 * - `interlagosWorld.js` (extruded Armco barrier walls, verge skirts, marshal huts)
 * - `monzaScenery.js`   (catch-fences, flat turf plaza, dark-asphalt escape road, emerald-green
 *                         aprons, curved orange apex crescents, 4 staggered chevron foam slalom
 *                         boards, outer Tricolore Tecpro barriers)
 * - `f1Physics.js`       (exact solid outer-wall containment + gentle soft-foam slalom board touch)
 * - `trackSpline.js`     (smooth drivable `SURFACE.RUNOFF` across the escape road & T1 infield pad)
 */

export const MONZA_CHICANE_S0 = 515;
export const MONZA_CHICANE_S1 = 765;
export const MONZA_ESCAPE_HW = 5.9; // 11.8 m wide paved straight-on escape road

export function isMonzaTrack(track) {
  return (track?.theme?.scenery || '') === 'monza';
}

export function isInMonzaOpenChicane(track, s) {
  return isMonzaTrack(track) && s >= MONZA_CHICANE_S0 && s <= MONZA_CHICANE_S1;
}

function evalCubic(p0, p1, p2, p3, u) {
  const m = 1 - u;
  const m2 = m * m;
  const u2 = u * u;
  return [
    m2 * m * p0[0] + 3 * m2 * u * p1[0] + 3 * m * u2 * p2[0] + u2 * u * p3[0],
    m2 * m * p0[1] + 3 * m2 * u * p1[1] + 3 * m * u2 * p2[1] + u2 * u * p3[1],
  ];
}

function evalCubicDeriv(p0, p1, p2, p3, u) {
  const m = 1 - u;
  return [
    3 * m * m * (p1[0] - p0[0]) + 6 * m * u * (p2[0] - p1[0]) + 3 * u * u * (p3[0] - p2[0]),
    3 * m * m * (p1[1] - p0[1]) + 6 * m * u * (p2[1] - p1[1]) + 3 * u * u * (p3[1] - p2[1]),
  ];
}

function samplePolyline(p0, p1, p2, p3, y0, y1, N, sStart, sEnd) {
  const pts = new Array(N + 1);
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const [x, z] = evalCubic(p0, p1, p2, p3, u);
    const [dx, dz] = evalCubicDeriv(p0, p1, p2, p3, u);
    const len = Math.hypot(dx, dz) || 1;
    const fx = dx / len;
    const fz = dz / len;
    // Exact TrackSpline right-hand basis: right = (-fz, fx)
    pts[i] = {
      x,
      y: y0 + (y1 - y0) * u,
      z,
      fx,
      fz,
      rx: -fz,
      rz: fx,
      u,
      s: sStart + u * (sEnd - sStart),
    };
  }
  return pts;
}

export function getMonzaChicaneData(track) {
  if (!isMonzaTrack(track)) return null;
  if (track._monzaChicaneCache) return track._monzaChicaneCache;

  const sp0 = track.sampleSmoothAtS(MONZA_CHICANE_S0);
  const sp1 = track.sampleSmoothAtS(MONZA_CHICANE_S1);
  const offL0 = sp0.hw + 12.6;
  const offR0 = sp0.hw + 13.6;
  const offL1 = sp1.hw + 12.6;
  const offR1 = sp1.hw + 13.6;

  // Left (-1) outer wall: continues straight north past Turn 1 along the left border of the
  // open straight-on escape road (x ~ -562..-556) before tapering gently to s = 765 m!
  const L0 = [sp0.x - sp0.rx * offL0, sp0.z - sp0.rz * offL0];
  const L3 = [sp1.x - sp1.rx * offL1, sp1.z - sp1.rz * offL1];
  const L1 = [L0[0] + sp0.fx * 82 - 4, L0[1] + sp0.fz * 82];
  const L2 = [L3[0] - sp1.fx * 78 - 25, L3[1] - sp1.fz * 78];

  // Right (+1) outer wall: sweeps wide east clearing Turn 1 inside (~38 m open!) and
  // Turn 2 outside right (~16 m clear of x = -487!), zero protruding wall next to T1 apex!
  const R0 = [sp0.x + sp0.rx * offR0, sp0.z + sp0.rz * offR0];
  const R3 = [sp1.x + sp1.rx * offR1, sp1.z + sp1.rz * offR1];
  const R1 = [R0[0] + sp0.fx * 78 + 48, R0[1] + sp0.fz * 78];
  const R2 = [R3[0] - sp1.fx * 74 + 46, R3[1] - sp1.fz * 74];

  // Straight-on dark-asphalt Escape Road centerline: branches smoothly straight north off
  // Rettifilo Tribune (s = 590) and rejoins Curva Biassono past Turn 2 exit (s = 755)!
  const spE0 = track.sampleSmoothAtS(590);
  const spE1 = track.sampleSmoothAtS(755);
  const E0 = [spE0.x - 1.2, spE0.z];
  const E3 = [spE1.x - 1.2, spE1.z];
  const E1 = [E0[0] + spE0.fx * 54 - 5, E0[1] + spE0.fz * 54];
  const E2 = [E3[0] - spE1.fx * 44 - 23, E3[1] - spE1.fz * 44];

  const N = 120;
  const ptsL = samplePolyline(L0, L1, L2, L3, sp0.y, sp1.y, N, MONZA_CHICANE_S0, MONZA_CHICANE_S1);
  const ptsR = samplePolyline(R0, R1, R2, R3, sp0.y, sp1.y, N, MONZA_CHICANE_S0, MONZA_CHICANE_S1);
  const ptsE = samplePolyline(E0, E1, E2, E3, spE0.y, spE1.y, 72, 590, 755);

  // 4 staggered red-and-white directional chevron polystyrene slalom barrier boards across the escape road
  // Each board is 4.6 m wide across the 11.8 m road, leaving a generous 6.8 m slalom gap on the opposite side!
  const boardSpecs = [
    { u: 0.34, side: -1, latOff: -3.15, passDir: +1, width: 4.6 }, // Left-anchored -> weave RIGHT (>>>)
    { u: 0.48, side: +1, latOff: +3.15, passDir: -1, width: 4.6 }, // Right-anchored -> weave LEFT (<<<)
    { u: 0.62, side: -1, latOff: -3.15, passDir: +1, width: 4.6 }, // Left-anchored -> weave RIGHT (>>>)
    { u: 0.75, side: +1, latOff: +3.15, passDir: -1, width: 4.6 }, // Right-anchored -> weave LEFT (<<<)
  ];
  const slalomBoards = boardSpecs.map((bs) => {
    const [ex, ez] = evalCubic(E0, E1, E2, E3, bs.u);
    const [edx, edz] = evalCubicDeriv(E0, E1, E2, E3, bs.u);
    const elen = Math.hypot(edx, edz) || 1;
    const fx = edx / elen;
    const fz = edz / elen;
    const rx = -fz;
    const rz = fx;
    const y = spE0.y + (spE1.y - spE0.y) * bs.u;
    return {
      x: ex + rx * bs.latOff,
      y,
      z: ez + rz * bs.latOff,
      fx,
      fz,
      rx,
      rz,
      yaw: Math.atan2(fx, fz),
      width: bs.width,
      height: 0.90,
      depth: 0.46,
      passDir: bs.passDir,
      u: bs.u,
    };
  });

  const data = { L0, L1, L2, L3, R0, R1, R2, R3, E0, E1, E2, E3, ptsL, ptsR, ptsE, slalomBoards, N };
  track._monzaChicaneCache = data;
  return data;
}

/**
 * Samples the smooth world-space outer barrier wall at arc-length `s` for `side` (-1 left, +1 right).
 * Returns `null` outside Monza's open Variante del Rettifilo span `[515, 765]`.
 */
export function sampleMonzaWallPoint(track, s, side) {
  if (!isInMonzaOpenChicane(track, s)) return null;
  const data = getMonzaChicaneData(track);
  const u = Math.max(0, Math.min(1, (s - MONZA_CHICANE_S0) / (MONZA_CHICANE_S1 - MONZA_CHICANE_S0)));
  const sp = track.sampleSmoothAtS(s);
  const [p0, p1, p2, p3] = side < 0
    ? [data.L0, data.L1, data.L2, data.L3]
    : [data.R0, data.R1, data.R2, data.R3];
  const [x, z] = evalCubic(p0, p1, p2, p3, u);
  const [dx, dz] = evalCubicDeriv(p0, p1, p2, p3, u);
  const len = Math.hypot(dx, dz) || 1;
  const fx = dx / len;
  const fz = dz / len;
  return { x, y: sp.y, z, fx, fz, rx: -fz, rz: fx, u };
}

function closestOnPolyline(pts, px, pz) {
  let bestD2 = Infinity;
  let bestX = 0;
  let bestZ = 0;
  let bestRx = 0;
  let bestRz = 0;
  let bestU = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const ab2 = abx * abx + abz * abz;
    const t = ab2 > 1e-9 ? Math.max(0, Math.min(1, ((px - a.x) * abx + (pz - a.z) * abz) / ab2)) : 0;
    const cx = a.x + abx * t;
    const cz = a.z + abz * t;
    const dx = px - cx;
    const dz = pz - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2) {
      bestD2 = d2;
      bestX = cx;
      bestZ = cz;
      const len = Math.sqrt(ab2) || 1;
      const fx = abx / len;
      const fz = abz / len;
      bestRx = -fz;
      bestRz = fx;
      bestU = a.u + (b.u - a.u) * t;
    }
  }
  const signedRight = (px - bestX) * bestRx + (pz - bestZ) * bestRz;
  return { signedRight, rx: bestRx, rz: bestRz, dist: Math.sqrt(bestD2), u: bestU };
}

/**
 * Evaluates signed clearance/penetration of `(px, pz)` against the two wide outer walls
 * enclosing Monza's open Variante del Rettifilo & straight-on escape road.
 */
export function evaluateMonzaChicaneWalls(track, px, pz, wallInset = 0.28) {
  const data = getMonzaChicaneData(track);
  if (!data) return null;
  const cL = closestOnPolyline(data.ptsL, px, pz);
  const cR = closestOnPolyline(data.ptsR, px, pz);
  const penL = wallInset - cL.signedRight;
  const penR = cR.signedRight + wallInset;
  return {
    inside: penL <= 0 && penR <= 0,
    penL,
    nxL: cL.rx,
    nzL: cL.rz,
    penR,
    nxR: -cR.rx,
    nzR: -cR.rz,
  };
}

/**
 * Returns true if world point `(px, pz)` lies on paved asphalt inside Monza's open T1-T2 complex:
 * either the straight-on escape road OR the paved emerald-green / dark-asphalt T1/T2 infield aprons!
 */
export function isOnMonzaEscapeOrPavedApron(track, px, pz, s, lat, hw) {
  const data = getMonzaChicaneData(track);
  if (!data) return false;
  // 1. Straight-on paved dark-asphalt escape road (11.8 m wide + 0.6 m green shoulder edge)
  const cE = closestOnPolyline(data.ptsE, px, pz);
  if (cE.dist <= MONZA_ESCAPE_HW + 0.6) return true;
  // 2. Paved T1 inside right apron & dark-asphalt infield triangle
  if (s >= 584 && s <= 658 && lat > hw && lat <= hw + 14.5) return true;
  // 3. Paved T1 outside left & T2 inside left emerald-green aprons
  if (s >= 576 && s <= 686 && lat < -hw && -lat <= hw + 4.4) return true;
  // 4. Paved T2 exit outside right green border
  if (s >= 646 && s <= 732 && lat > hw && lat <= hw + 2.4) return true;
  return false;
}

/** Returns true if `(px, pz)` touches one of the 4 lightweight polystyrene slalom boards. */
export function isTouchingMonzaSlalomBoard(track, px, pz, carPad = 0.55) {
  const data = getMonzaChicaneData(track);
  if (!data) return false;
  for (const b of data.slalomBoards) {
    const dx = px - b.x;
    const dz = pz - b.z;
    const alongR = Math.abs(dx * b.rx + dz * b.rz);
    const alongF = Math.abs(dx * b.fx + dz * b.fz);
    if (alongR <= b.width * 0.5 + carPad && alongF <= b.depth * 0.5 + carPad) {
      return true;
    }
  }
  return false;
}
