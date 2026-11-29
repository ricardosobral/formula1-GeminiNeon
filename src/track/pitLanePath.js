// Shared single-source-of-truth geometry & speed profiles for multi-track F1 pit lanes!
// Supports BOTH left-side (side: -1, e.g. Interlagos) AND right-side (side: +1, e.g. Imola / Silverstone) pit lanes.

export const PIT_LIMIT_KMH = 80;
export const PIT_LIMIT_MPS = PIT_LIMIT_KMH / 3.6; // 22.222 m/s FIA pit speed limit

export const MANDATORY_PIT_MIN_LAPS = 18;     // 18-lap & 36-lap GP races enforce mandatory 1 stop + 2 compounds
export const MANDATORY_RULE_PENALTY_SEC = 30; // FIA post-race time penalty if 2-compound rule not satisfied

// Default Interlagos (Autódromo José Carlos Pace) pit configuration (left side = -1)
export const INTERLAGOS_PIT_CONFIG = {
  side: -1,
  ribbonStartS: 3972,
  entryStartS: 3982,
  entryManualStartS: 4035,
  limitStartS: 4158,
  wallStartS: 4160,
  playerBoxS: 4260,
  aiBoxS: [4184, 4202, 4220, 4238, 4282, 4300, 14, 34, 54],
  garageWallEndS: 215,
  limitEndS: 222,
  exitWallEndS: 618,
  exitBlendEndS: 716,
  exitHandoffS: 720,
  exitRibbonEndS: 736,
  fastLaneOff: 4.45,
  workBoxOff: 9.40,
  exitLaneOff: 5.25,
  entryChicaneAmp: 1.45,
  wallExitExtraOff: 0.62,
  garageStartS: 4165,
  garageCount: 12,
  garageStepS: 26.8,
  standStartS: 4205,
  standCount: 8,
  standStepS: 38.0,
  exitTargetKmh: 206,
  entryLabel: 'past Arquibancadas',
  exitLabel: 'descending S do Senna & Curva do Sol → Reta Oposta',
};

// Legacy named Interlagos constants preserved for backwards compatibility
export const PIT_ENTRY_START_S = INTERLAGOS_PIT_CONFIG.entryStartS;
export const PIT_ENTRY_MANUAL_START_S = INTERLAGOS_PIT_CONFIG.entryManualStartS;
export const PIT_ENTRY_CHICANE_END_S = 4156;
export const PIT_LIMIT_START_S = INTERLAGOS_PIT_CONFIG.limitStartS;
export const PIT_WALL_START_S = INTERLAGOS_PIT_CONFIG.wallStartS;
export const PLAYER_PIT_BOX_S = INTERLAGOS_PIT_CONFIG.playerBoxS;
export const AI_PIT_BOX_S = INTERLAGOS_PIT_CONFIG.aiBoxS;
export const PIT_GARAGE_WALL_END_S = INTERLAGOS_PIT_CONFIG.garageWallEndS;
export const PIT_LIMIT_END_S = INTERLAGOS_PIT_CONFIG.limitEndS;
export const PIT_EXIT_WALL_END_S = INTERLAGOS_PIT_CONFIG.exitWallEndS;
export const PIT_EXIT_BLEND_END_S = INTERLAGOS_PIT_CONFIG.exitBlendEndS;
export const PIT_EXIT_HANDOFF_S = INTERLAGOS_PIT_CONFIG.exitHandoffS;
export const PIT_EXIT_RIBBON_END_S = INTERLAGOS_PIT_CONFIG.exitRibbonEndS;
export const PIT_FAST_LANE_OFF = INTERLAGOS_PIT_CONFIG.fastLaneOff;
export const PIT_WORK_BOX_OFF = INTERLAGOS_PIT_CONFIG.workBoxOff;
export const PIT_EXIT_LANE_OFF = INTERLAGOS_PIT_CONFIG.exitLaneOff;

export function pitSmoothstep(edge0, edge1, x) {
  if (edge1 === edge0) return x >= edge1 ? 1 : 0;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Order two lateral offsets [left, right] so buildTrackRibbon ALWAYS produces +Y upward face normals! */
export function orderLatPair(a, b) {
  return a <= b ? [a, b] : [b, a];
}

/** True if s lies within cyclic interval [startS, endS] across wrap-around. */
export function isInPitWrapSpan(s, startS, endS) {
  if (startS <= endS) return s >= startS && s <= endS;
  return s >= startS || s <= endS;
}

/** Resolve active PitConfig from either a TrackSpline or plain PitConfig object. */
export function resolvePitConfig(trackOrCfg) {
  if (!trackOrCfg) return INTERLAGOS_PIT_CONFIG;
  if (trackOrCfg.pitConfig) return trackOrCfg.pitConfig;
  if (typeof trackOrCfg.wallStartS === 'number') return trackOrCfg;
  return INTERLAGOS_PIT_CONFIG;
}

/** True if track coordinate s lies alongside the solid concrete pit divider wall. */
export function isInPitWallSpan(s, cfgOrTrack = INTERLAGOS_PIT_CONFIG) {
  const cfg = resolvePitConfig(cfgOrTrack);
  return isInPitWrapSpan(s, cfg.wallStartS, cfg.exitWallEndS);
}

/** Center lateral offset (signed: negative = LEFT, positive = RIGHT) of the concrete pit divider wall at s. */
export function getPitWallOffset(sp, s, cfgOrTrack = INTERLAGOS_PIT_CONFIG) {
  const cfg = resolvePitConfig(cfgOrTrack);
  const side = cfg.side ?? -1;
  const baseWall = sp.hw + 1.40;
  if (s >= cfg.wallStartS || s <= cfg.garageWallEndS - 3) {
    return side * baseWall;
  }
  const t = pitSmoothstep(cfg.garageWallEndS - 3, cfg.garageWallEndS + 45, s);
  return side * (baseWall + (cfg.wallExitExtraOff ?? 0.62) * t);
}

/**
 * Authentic FIA solid white pit-exit blend line offset (signed: - LEFT, + RIGHT).
 * Begins flush at the nose of the concrete pit divider wall (`exitWallEndS`), sweeps onto
 * the main track surface strictly on the track-center side of the exiting car's lane, and
 * runs parallel along the edge of the main track until `exitBlendEndS` so exiting cars NEVER
 * cross the solid white line while protecting them from main-track traffic!
 */
export function getPitExitBlendLineOffset(sp, s, cfgOrTrack = INTERLAGOS_PIT_CONFIG) {
  const cfg = resolvePitConfig(cfgOrTrack);
  const side = cfg.side ?? -1;
  const hw = sp.hw;
  // Continue seamlessly from the main track's white track-limit line (~0.35 m inside hw)
  // right beside the end of the concrete pit divider wall, sweeping ONTO the main track surface!
  const startAbs = hw - hw * 0.047; // aligns with baked asphalt white edge line center (u = 0.0235)
  const blendInset = hw < 6.2 ? 3.05 : 3.55;
  const trackLineAbs = hw - blendInset;
  const span = Math.max(18, cfg.exitBlendEndS - cfg.exitWallEndS);
  const tLine = pitSmoothstep(cfg.exitWallEndS, cfg.exitWallEndS + span * 0.72, s);
  return side * (startAbs + (trackLineAbs - startAbs) * tLine);
}

/** Ordered [leftEdge, rightEdge] asphalt bounds for continuous pit entry, garage apron & exit chute (+Y normal guaranteed!). */
export function getPitAsphaltEdges(sp, s, cfgOrTrack = INTERLAGOS_PIT_CONFIG) {
  const cfg = resolvePitConfig(cfgOrTrack);
  const side = cfg.side ?? -1;
  const hw = sp.hw;
  let outerAbs, innerAbs;

  if (s >= cfg.ribbonStartS - 2) {
    if (s < cfg.wallStartS) {
      const midS = cfg.ribbonStartS + (cfg.limitStartS - cfg.ribbonStartS) * 0.45;
      const tOut = pitSmoothstep(cfg.ribbonStartS, midS, s);
      const tWide = pitSmoothstep(midS, cfg.limitStartS, s);
      const tSep = pitSmoothstep(midS - 3, cfg.limitStartS, s);
      outerAbs = hw + 0.6 + 9.2 * tOut + 2.8 * tWide;
      innerAbs = hw - 0.35 + 1.92 * tSep;
    } else {
      outerAbs = hw + 12.6;
      innerAbs = hw + 1.52;
    }
  } else if (s <= cfg.garageWallEndS + 3) {
    outerAbs = hw + 12.6;
    innerAbs = hw + 1.52;
  } else if (s <= cfg.exitWallEndS) {
    const tNarrow = pitSmoothstep(cfg.garageWallEndS + 3, cfg.garageWallEndS + 70, s);
    const tWall = pitSmoothstep(cfg.garageWallEndS - 3, cfg.garageWallEndS + 45, s);
    outerAbs = hw + 12.6 - 4.0 * tNarrow;
    innerAbs = hw + 1.52 + (cfg.wallExitExtraOff ?? 0.62) * 0.68 * tWall;
  } else {
    const tMerge = pitSmoothstep(cfg.exitWallEndS, cfg.exitRibbonEndS, s);
    outerAbs = hw + 8.6 * (1 - tMerge);
    const baseIn = 1.52 + (cfg.wallExitExtraOff ?? 0.62) * 0.68;
    innerAbs = hw + baseIn * (1 - tMerge) - 0.42 * tMerge;
  }

  return orderLatPair(side * outerAbs, side * innerAbs);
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

/** Ideal guided lateral offset & target speed for pit ENTRY into a specific pit box (supports both left & right pits!). */
export function getPitEntryTarget(track, s, boxS, cfgOverride = null) {
  const cfg = cfgOverride || resolvePitConfig(track);
  const side = cfg.side ?? -1;
  const total = track.totalLength;
  const sp = track.sampleSmoothAtS(s);
  const hw = sp.hw;
  const fastLat = side * (hw + cfg.fastLaneOff);
  const workLat = side * (hw + cfg.workBoxOff);
  const distToBox = signedTrackDelta(s, boxS, total);

  if (s >= cfg.entryStartS - 25 && s < cfg.limitStartS) {
    const entryMid = cfg.entryStartS + (cfg.limitStartS - cfg.entryStartS) * 0.47;
    const peel = pitSmoothstep(cfg.entryStartS, entryMid, s);
    const kinkStart = cfg.entryStartS + (cfg.limitStartS - cfg.entryStartS) * 0.38;
    const kinkEnd = cfg.limitStartS;
    const kinkWindow = pitSmoothstep(kinkStart, kinkStart + 28, s) * (1 - pitSmoothstep(kinkEnd - 32, kinkEnd, s));
    const kinkPhase = ((s - kinkStart) / Math.max(1, kinkEnd - kinkStart)) * Math.PI * 2.0;
    const kinkSwing = Math.sin(kinkPhase) * (cfg.entryChicaneAmp ?? 1.45) * kinkWindow;
    const baseAbs = (hw - 0.9) * (1 - peel) + (hw + 5.15) * peel;
    const straighten = pitSmoothstep(kinkEnd - 28, kinkEnd, s);
    const lat = side * ((baseAbs - kinkSwing) * (1 - straighten) + (hw + cfg.fastLaneOff) * straighten);

    const distToLine = Math.max(0, cfg.limitStartS - s);
    const brakeTarget = Math.sqrt(PIT_LIMIT_MPS * PIT_LIMIT_MPS + 2 * 14.5 * distToLine);
    const targetSpeed = Math.max(PIT_LIMIT_MPS, Math.min(72, brakeTarget));
    return { lat, targetSpeed, underLimiter: false, distToBox };
  }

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

/** Ideal guided lateral offset & target speed for pit EXIT (supports both long Interlagos chute & shorter Imola/Silverstone exits!). */
export function getPitExitTarget(track, s, boxS, cfgOverride = null) {
  const cfg = cfgOverride || resolvePitConfig(track);
  const side = cfg.side ?? -1;
  const total = track.totalLength;
  const sp = track.sampleSmoothAtS(s);
  const hw = sp.hw;
  const fastLat = side * (hw + cfg.fastLaneOff);
  const workLat = side * (hw + cfg.workBoxOff);
  const exitLat = side * (hw + cfg.exitLaneOff);
  const distFromBox = forwardTrackDelta(boxS, s, total);

  if (s >= cfg.limitStartS - 5 || s < cfg.limitEndS) {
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

  const chuteBlend = pitSmoothstep(cfg.limitEndS, cfg.limitEndS + 58, s);
  let lat = fastLat + (exitLat - fastLat) * chuteBlend;

  const isLongExit = (cfg.exitHandoffS - cfg.limitEndS) > 320;
  let targetKmh = cfg.exitTargetKmh || 180;
  if (isLongExit) {
    if (s < cfg.limitEndS + 83) {
      targetKmh = 84 + pitSmoothstep(cfg.limitEndS, cfg.limitEndS + 83, s) * 62;
    } else if (s < cfg.limitEndS + 243) {
      targetKmh = 144 - Math.sin(pitSmoothstep(cfg.limitEndS + 83, cfg.limitEndS + 243, s) * Math.PI) * 14;
    } else if (s < cfg.exitWallEndS) {
      targetKmh = 146 + pitSmoothstep(cfg.limitEndS + 243, cfg.exitWallEndS, s) * 34;
    } else {
      targetKmh = 180 + pitSmoothstep(cfg.exitWallEndS, cfg.exitHandoffS, s) * 26;
    }
  } else {
    targetKmh = 86 + pitSmoothstep(cfg.limitEndS, cfg.exitHandoffS, s) * ((cfg.exitTargetKmh || 170) - 86);
  }

  if (s >= cfg.exitWallEndS) {
    const mergeT = pitSmoothstep(cfg.exitWallEndS + 6, cfg.exitHandoffS, s);
    // Stay centered inside the dedicated FIA pit-exit lane (strictly on the pit side of the solid white blend line!)
    const rejoinInset = hw < 6.2 ? 1.45 : 1.75;
    const rejoinLat = side * (hw - rejoinInset);
    lat = exitLat + (rejoinLat - exitLat) * mergeT;
  }

  return {
    lat,
    targetSpeed: targetKmh / 3.6,
    underLimiter: false,
    rejoinReady: s >= cfg.exitHandoffS && s < cfg.exitHandoffS + 450,
    segment: s < cfg.exitWallEndS ? 'chute' : 'merge',
  };
}
