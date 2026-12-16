/**
 * Shared single-source-of-truth geometry for Monaco's open Nouvelle Chicane harbor esplanade
 * (immediately after Tunnel Louis II exit, s = 1974 .. 2204 m).
 *
 * In real Monaco / F1 2026, once cars burst out of Tunnel Louis II onto Quai des États-Unis,
 * the track opens into a wide paved asphalt harbor plaza rather than tight snake walls hugging
 * the Left-Right-Left wiggle. The chicane itself is defined by painted lines, raised red/white
 * kerbs, and apex bollards, with a straight-on escape road and distant outer Tecpro/Armco walls.
 *
 * Used identically by:
 * - `interlagosWorld.js` (extruded Armco barrier walls, verge skirts, braking marker boards)
 * - `monacoScenery.js`   (catch-fences, open asphalt plaza, painted chevrons, foam slalom boards,
 *                         Tecpro barriers, harbor quay deck/seawall, palms, lamps, building exclusion)
 * - `f1Physics.js`       (exact solid wall collision against the wide straight harbor/inland walls)
 * - `trackSpline.js`     (smooth drivable paved asphalt surface throughout the open harbor plaza)
 */

export const MONACO_CHICANE_S0 = 1974;
export const MONACO_CHICANE_S1 = 2204;

export function isMonacoTrack(track) {
  return (track?.theme?.scenery || '') === 'monaco';
}

export function isInMonacoOpenChicane(track, s) {
  return isMonacoTrack(track) && s >= MONACO_CHICANE_S0 && s <= MONACO_CHICANE_S1;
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

export function getMonacoChicaneData(track) {
  if (!isMonacoTrack(track)) return null;
  if (track._monacoChicaneCache) return track._monacoChicaneCache;

  const streetPad = track.theme?.streetBarrierPad || 2.15;
  const sp0 = track.sampleSmoothAtS(MONACO_CHICANE_S0);
  const sp1 = track.sampleSmoothAtS(MONACO_CHICANE_S1);
  const off0 = sp0.hw + streetPad;
  const off1 = sp1.hw + streetPad;

  // Left (-1) Port Hercule seaside quay wall: gentle smooth curve clearing T10-T11 by ~5..18m
  // while keeping harbor water & superyachts close on the left (max z ~ -19m, water at z = 2m).
  const L0 = [sp0.x - sp0.rx * off0, sp0.z - sp0.rz * off0];
  const L3 = [sp1.x - sp1.rx * off1, sp1.z - sp1.rz * off1];
  const L1 = [L0[0] + sp0.fx * 74, L0[1] + sp0.fz * 74 + 5];
  const L2 = [L3[0] - sp1.fx * 88 + 10, L3[1] - sp1.fz * 88 + 31];

  // Right (+1) inland Quai des États-Unis straight-on escape-road wall: opens wide (~21..24m)
  // straight ahead exiting Tunnel Louis II before tapering smoothly back to Tribune K1-K3 (s=2215).
  const R0 = [sp0.x + sp0.rx * off0, sp0.z + sp0.rz * off0];
  const R3 = [sp1.x + sp1.rx * off1, sp1.z + sp1.rz * off1];
  // Control point nudged 2.2 m outward so the straight-on wall keeps the full street margin through the tunnel-exit kink
  const R1 = [R0[0] + sp0.fx * 98 + sp0.rx * 2.2, R0[1] + sp0.fz * 98 + sp0.rz * 2.2];
  const R2 = [R3[0] - sp1.fx * 72 + 18, R3[1] - sp1.fz * 72 - 34];

  const N = 120;
  const ptsL = new Array(N + 1);
  const ptsR = new Array(N + 1);
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const s = MONACO_CHICANE_S0 + u * (MONACO_CHICANE_S1 - MONACO_CHICANE_S0);
    const sp = track.sampleSmoothAtS(s);
    const [lx, lz] = evalCubic(L0, L1, L2, L3, u);
    const [dlx, dlz] = evalCubicDeriv(L0, L1, L2, L3, u);
    const lLen = Math.hypot(dlx, dlz) || 1;
    const lfx = dlx / lLen;
    const lfz = dlz / lLen;
    // Right normal of forward (fx, fz) in TrackSpline convention: right = (-fz, fx)
    ptsL[i] = { x: lx, y: sp.y, z: lz, fx: lfx, fz: lfz, rx: -lfz, rz: lfx, u, s };

    const [rxp, rzp] = evalCubic(R0, R1, R2, R3, u);
    const [drx, drz] = evalCubicDeriv(R0, R1, R2, R3, u);
    const rLen = Math.hypot(drx, drz) || 1;
    const rfx = drx / rLen;
    const rfz = drz / rLen;
    ptsR[i] = { x: rxp, y: sp.y, z: rzp, fx: rfx, fz: rfz, rx: -rfz, rz: rfx, u, s };
  }

  const data = { L0, L1, L2, L3, R0, R1, R2, R3, ptsL, ptsR, N };
  track._monacoChicaneCache = data;
  return data;
}

/**
 * Samples the smooth world-space wall position & orientation at arc-length `s` for `side` (-1 left, +1 right).
 * Returns `null` outside Monaco's open Nouvelle Chicane span `[1974, 2204]`.
 */
export function sampleMonacoWallPoint(track, s, side) {
  if (!isInMonacoOpenChicane(track, s)) return null;
  const data = getMonacoChicaneData(track);
  const u = Math.max(0, Math.min(1, (s - MONACO_CHICANE_S0) / (MONACO_CHICANE_S1 - MONACO_CHICANE_S0)));
  const sp = track.sampleSmoothAtS(s);
  const [p0, p1, p2, p3] = side < 0
    ? [data.L0, data.L1, data.L2, data.L3]
    : [data.R0, data.R1, data.R2, data.R3];
  const [x, z] = evalCubic(p0, p1, p2, p3, u);
  const [dx, dz] = evalCubicDeriv(p0, p1, p2, p3, u);
  const len = Math.hypot(dx, dz) || 1;
  const fx = dx / len;
  const fz = dz / len;
  // Exact TrackSpline right-hand basis: right = forward x up = (-fz, fx)
  return { x, y: sp.y, z, fx, fz, rx: -fz, rz: fx, u };
}

function closestOnPolyline(pts, px, pz) {
  let bestD2 = Infinity;
  let bestX = 0;
  let bestZ = 0;
  let bestRx = 0;
  let bestRz = 0;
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
    }
  }
  // Signed offset along wall's right normal (+ = toward right/inland, - = toward left/harbor)
  const signedRight = (px - bestX) * bestRx + (pz - bestZ) * bestRz;
  return { signedRight, rx: bestRx, rz: bestRz, dist: Math.sqrt(bestD2) };
}

/**
 * Computes exact signed clearance / penetration of world point `(px, pz)` against the two
 * wide outer walls of Monaco's open Nouvelle Chicane harbor plaza.
 * - `penL > 0` means past the left (harbor) wall; push inward along `(+nxL, +nzL)` (right normal).
 * - `penR > 0` means past the right (inland escape) wall; push inward along `(+nxR, +nzR)` (-right normal).
 * - `inside === true` means strictly inside the drivable paved harbor esplanade!
 */
export function evaluateMonacoChicaneWalls(track, px, pz, wallInset = 0.28) {
  const data = getMonacoChicaneData(track);
  if (!data) return null;
  const cL = closestOnPolyline(data.ptsL, px, pz);
  const cR = closestOnPolyline(data.ptsR, px, pz);
  // Car must have cL.signedRight >= wallInset (to the right of left wall)
  // AND cR.signedRight <= -wallInset (to the left of right wall).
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
 * Quick test for scenery/building/palm placement: true if `(x, z)` falls within `margin` meters
 * of the open Nouvelle Chicane paved harbor esplanade (between L and R walls across s = 1974..2204).
 */
export function isInsideMonacoChicanePlaza(track, x, z, margin = 0) {
  if (!isMonacoTrack(track)) return false;
  // Tight world AABB reject for O(1) speed across the rest of the map
  if (x < -125 - margin || x > 130 + margin || z < -112 - margin || z > 6 + margin) return false;
  const data = getMonacoChicaneData(track);
  // Check longitudinal span between start chord & end chord
  const s0 = data.ptsL[0];
  const s1 = data.ptsL[data.N];
  const ahead0 = (x - s0.x) * s0.fx + (z - s0.z) * s0.fz;
  const behind1 = (x - s1.x) * s1.fx + (z - s1.z) * s1.fz;
  if (ahead0 < -margin || behind1 > margin) return false;
  const ev = evaluateMonacoChicaneWalls(track, x, z, -margin);
  return !!(ev && ev.inside);
}
