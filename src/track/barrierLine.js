/**
 * Where the barriers stand, for scenery that must keep behind them (bridge and gantry legs). The same distances as
 * the car's own wall contact in f1Physics.js; the pit wall is not included.
 * Returns how far each barrier's face is from the middle of the road at lap position `s`, in metres.
 */
export function barrierOffsets(track, s) {
  const sp = track.sampleAtS(s);
  const streetPad = track.theme?.streetBarrierPad || 0;
  if (streetPad) return { left: sp.hw + streetPad, right: sp.hw + streetPad };
  const isInterlagos = (track.theme?.scenery || 'interlagos') === 'interlagos';
  return {
    left: sp.hw + (track.hasGravelAt(s, -1, 8.0) ? (isInterlagos ? 11.18 : 20.28) : 12.30),
    right: sp.hw + (track.hasGravelAt(s, 1, 8.0) ? 20.28 : 13.30),
  };
}

/** Where to stand a leg so that it and its foot are wholly behind the barrier: [left, right] from the middle. */
export function legsBehindBarriers(track, s, clear = 1.9) {
  const b = barrierOffsets(track, s);
  return [b.left + clear, b.right + clear];
}
