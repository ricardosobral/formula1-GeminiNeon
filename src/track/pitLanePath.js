// Shared single-source-of-truth geometry & speed profiles for the authentic
// Interlagos (Autódromo José Carlos Pace) pit entry, garage lane & long Senna S / Curva do Sol pit exit.

export const PIT_LIMIT_KMH = 80;
export const PIT_LIMIT_MPS = PIT_LIMIT_KMH / 3.6; // 22.222 m/s FIA pit speed limit

// Key longitudinal track markers (meters along CCW 4,306.03 m centerline)
export const PIT_ENTRY_START_S = 3982;        // Peel off left edge of Arquibancadas when BOX armed
export const PIT_ENTRY_MANUAL_START_S = 4035; // Manual entry capture zone start
export const PIT_ENTRY_CHICANE_END_S = 4156;  // End of subtle entry deceleration chicane
export const PIT_LIMIT_START_S = 4158;        // White FIA 80 km/h speed limit line
export const PIT_WALL_START_S = 4160;         // Concrete divider wall begins

export const PLAYER_PIT_BOX_S = 4260;         // BRASIL GP #12 working stall
// 9 staggered AI garage stalls (18–22 m apart, zero overlap with player's BOX #12 at 4260 m)
export const AI_PIT_BOX_S = [4184, 4202, 4220, 4238, 4282, 4300, 14, 34, 54];

export const PIT_GARAGE_WALL_END_S = 215;     // End of main-straight pit wall & garages
export const PIT_LIMIT_END_S = 222;           // SC Line 2 / green "LIMITER OFF" line!
export const PIT_EXIT_WALL_END_S = 618;       // Extended divider wall through T1/T2 Senna S & T3 Curva do Sol
export const PIT_EXIT_BLEND_END_S = 716;      // Solid white FIA exit blend line ends exiting Curva do Sol
export const PIT_EXIT_HANDOFF_S = 720;        // Full racing rejoin heading down Reta Oposta
export const PIT_EXIT_RIBBON_END_S = 736;     // Asphalt taper fully flush into main road

export const PIT_FAST_LANE_OFF = 4.45;        // Center of fast lane inside garages: -(hw + 4.45)
export const PIT_WORK_BOX_OFF = 9.40;         // Center of working pit boxes: -(hw + 9.40)
export const PIT_EXIT_LANE_OFF = 5.25;        // Center of downhill Senna S / Curva do Sol exit chute: -(hw + 5.25)

export const MANDATORY_PIT_MIN_LAPS = 18;     // 18-lap & 36-lap GP races enforce mandatory 1 stop + 2 compounds
export const MANDATORY_RULE_PENALTY_SEC = 30; // FIA post-race time penalty if 2-compound rule not satisfied

export function pitSmoothstep(edge0, edge1, x) {
  if (edge1 === edge0) return x >= edge1 ? 1 : 0;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** True if track coordinate s lies alongside the solid concrete pit divider wall (garages + Senna S / Curva do Sol exit). */
export function isInPitWallSpan(s) {
  return s >= PIT_WALL_START_S || s <= PIT_EXIT_WALL_END_S;
}

/** Center lateral offset (negative = LEFT) of the concrete pit divider wall at s.
 *  Smoothly shifts outward from -(hw + 1.40) on Reta dos Boxes to -(hw + 2.02) around T1/T2/T3
 *  so the 1.55 m raised inside kerbs stay completely unobstructed on the racing side! */
export function getPitWallOffset(sp, s) {
  if (s >= PIT_WALL_START_S || s <= 212) {
    return -(sp.hw + 1.40);
  }
  const t = pitSmoothstep(212, 260, s);
  return -(sp.hw + 1.40 + 0.62 * t);
}

/** Outer (left) and inner (right) asphalt edges [e0, e1] for the continuous pit entry, garage apron & long exit chute. */
export function getPitAsphaltEdges(sp, s) {
  const hw = sp.hw;
  // 1. Pit entry peel-off & subtle Interlagos deceleration chicane (s = 3972 .. 4160)
  if (s >= 3970) {
    if (s < PIT_WALL_START_S) {
      const tOut = pitSmoothstep(3972, 4055, s);
      const tWide = pitSmoothstep(4055, 4158, s);
      const tSep = pitSmoothstep(4052, 4158, s);
      // Outer left boundary widens seamlessly toward the outer pit barrier -(hw + 12.6)
      const e0 = -(hw + 0.6 + 9.2 * tOut + 2.8 * tWide);
      // Inner right boundary detaches past s = 4052 to reveal the painted triangular gore chevron zone
      const e1 = -(hw - 0.35 + 1.92 * tSep);
      return [e0, e1];
    }
    // 2a. Main pit lane garages before start/finish line (s = 4160 .. 4306)
    return [-(hw + 12.6), -(hw + 1.52)];
  }

  // 2b. Main pit lane garages after start/finish line (s = 0 .. 218)
  if (s <= 218) {
    return [-(hw + 12.6), -(hw + 1.52)];
  }

  // 3. Long Interlagos downhill pit exit hugging inside S do Senna (T1/T2) & Curva do Sol (T3) (s = 218 .. 736)
  if (s <= PIT_EXIT_WALL_END_S) {
    const tNarrow = pitSmoothstep(218, 286, s);
    const tWall = pitSmoothstep(212, 260, s);
    const e0 = -(hw + 12.6 - 4.0 * tNarrow); // narrows from 12.6 -> 8.6 (leaves 4.0m grass to outer wall!)
    const e1 = -(hw + 1.52 + 0.42 * tWall);  // tracks right alongside divider wall -(hw + 1.94)
    return [e0, e1];
  }

  // 4. Smooth merge taper back onto left edge of Curva do Sol exit heading onto Reta Oposta (s = 618 .. 736)
  const tMerge = pitSmoothstep(PIT_EXIT_WALL_END_S, PIT_EXIT_RIBBON_END_S, s);
  const e0 = -(hw + 8.6 * (1 - tMerge));
  const e1 = -(hw + 1.94 * (1 - tMerge) - 0.42 * tMerge);
  return [e0, e1];
}

/** Signed forward distance along track from sFrom to sTo in [-total/2, +total/2]. */
export function signedTrackDelta(sFrom, sTo, totalLength) {
  let d = sTo - sFrom;
  if (d > totalLength * 0.5) d -= totalLength;
  if (d < -totalLength * 0.5) d += totalLength;
  return d;
}

/** Forward distance along track from sFrom to sTo in [0, totalLength). */
export function forwardTrackDelta(sFrom, sTo, totalLength) {
  let d = (sTo - sFrom) % totalLength;
  if (d < 0) d += totalLength;
  return d;
}

/** Ideal guided lateral offset & target speed for pit ENTRY from Arquibancadas through the chicane into a specific pit box. */
export function getPitEntryTarget(track, s, boxS) {
  const total = track.totalLength;
  const sp = track.sampleSmoothAtS(s);
  const hw = sp.hw;
  const fastLat = -(hw + PIT_FAST_LANE_OFF);
  const workLat = -(hw + PIT_WORK_BOX_OFF);

  const distToBox = signedTrackDelta(s, boxS, total);

  // Before the 80 km/h speed limit line: peel off left & trace the signature Interlagos pit entry S-kink
  if (s >= 3960 && s < PIT_LIMIT_START_S) {
    const peel = pitSmoothstep(PIT_ENTRY_START_S, 4065, s);
    // Authentic gentle left-right-left deceleration chicane inside the entry mouth (stays well clear of walls!)
    const kinkWindow = pitSmoothstep(4048, 4076, s) * (1 - pitSmoothstep(4124, PIT_LIMIT_START_S, s));
    const kinkPhase = ((s - 4048) / (PIT_LIMIT_START_S - 4048)) * Math.PI * 2.0;
    const kinkSwing = Math.sin(kinkPhase) * 1.45 * kinkWindow;
    const baseOff = -(hw - 0.9) * (1 - peel) + (-(hw + 5.15)) * peel;
    const straighten = pitSmoothstep(4130, PIT_LIMIT_START_S, s);
    const lat = (baseOff + kinkSwing) * (1 - straighten) + fastLat * straighten;

    // Progressive braking curve from racing speed down to exact 80 km/h by the white FIA line (s = 4158 m)
    const distToLine = Math.max(0, PIT_LIMIT_START_S - s);
    const brakeTarget = Math.sqrt(PIT_LIMIT_MPS * PIT_LIMIT_MPS + 2 * 14.5 * distToLine);
    const targetSpeed = Math.max(PIT_LIMIT_MPS, Math.min(72, brakeTarget));
    return { lat, targetSpeed, underLimiter: false, distToBox };
  }

  // Inside the 80 km/h garage lane: stay in fast lane until 28 m before our stall, then angle neatly into the working box
  let lat = fastLat;
  if (distToBox <= 28 && distToBox >= -6) {
    const pullIn = pitSmoothstep(28, 3.0, distToBox);
    lat = fastLat + (workLat - fastLat) * pullIn;
  }
  const stopTarget = distToBox < 24
    ? Math.max(0, Math.sqrt(Math.max(0, 2 * 13.0 * Math.max(0, distToBox))))
    : PIT_LIMIT_MPS;

  return {
    lat,
    targetSpeed: Math.min(PIT_LIMIT_MPS, stopTarget),
    underLimiter: true,
    distToBox,
  };
}

/** Ideal guided lateral offset & target speed for pit EXIT:
 *  - 80 km/h limiter from stall to SC Line 2 (s = 222 m)
 *  - Limiter OFF at s = 222 m! Accelerate downhill inside T1/T2 Senna S & T3 Curva do Sol
 *  - Merge smoothly onto left edge of Curva do Sol exit (s = 620..720 m) heading down Reta Oposta. */
export function getPitExitTarget(track, s, boxS) {
  const total = track.totalLength;
  const sp = track.sampleSmoothAtS(s);
  const hw = sp.hw;
  const fastLat = -(hw + PIT_FAST_LANE_OFF);
  const workLat = -(hw + PIT_WORK_BOX_OFF);
  const exitLat = -(hw + PIT_EXIT_LANE_OFF);

  const distFromBox = forwardTrackDelta(boxS, s, total);

  // Pull out of working stall cleanly into the fast lane over the first 22 m
  if (s >= 4155 || s < PIT_LIMIT_END_S) {
    const pullOut = pitSmoothstep(0, 22, distFromBox);
    const lat = workLat + (fastLat - workLat) * pullOut;
    return {
      lat,
      targetSpeed: PIT_LIMIT_MPS,
      underLimiter: true,
      rejoinReady: false,
      segment: 'limiter',
    };
  }

  // Past SC Line 2 (s = 222 m): LIMITER OFF — real Interlagos downhill Senna S & Curva do Sol exit chute!
  const chuteBlend = pitSmoothstep(PIT_LIMIT_END_S, 280, s);
  let lat = fastLat + (exitLat - fastLat) * chuteBlend;

  // Curvature-aware realistic pit-exit acceleration profile:
  // ~80 -> 142 km/h approaching tight inner T1/T2 chute, holding ~138–158 km/h through inner Senna S apexes,
  // then building cleanly to ~198 km/h around Curva do Sol ready to blast onto Reta Oposta!
  let targetKmh = 148;
  if (s < 305) {
    targetKmh = 84 + pitSmoothstep(PIT_LIMIT_END_S, 305, s) * 62;
  } else if (s < 465) {
    targetKmh = 144 - Math.sin(pitSmoothstep(305, 465, s) * Math.PI) * 14;
  } else if (s < PIT_EXIT_WALL_END_S) {
    targetKmh = 146 + pitSmoothstep(465, PIT_EXIT_WALL_END_S, s) * 34;
  } else {
    targetKmh = 180 + pitSmoothstep(PIT_EXIT_WALL_END_S, PIT_EXIT_HANDOFF_S, s) * 26;
    const mergeT = pitSmoothstep(PIT_EXIT_WALL_END_S + 8, PIT_EXIT_HANDOFF_S, s);
    // Rejoin cleanly onto the left lane of Curva do Sol exit (well inside left edge, safe from outside traffic)
    const rejoinLat = -(hw - 2.35);
    lat = exitLat + (rejoinLat - exitLat) * mergeT;
  }

  return {
    lat,
    targetSpeed: targetKmh / 3.6,
    underLimiter: false,
    rejoinReady: s >= PIT_EXIT_HANDOFF_S && s < 1200,
    segment: s < PIT_EXIT_WALL_END_S ? 'chute' : 'merge',
  };
}
