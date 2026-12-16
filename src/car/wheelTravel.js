/**
 * How far each wheel is drawn above or below its resting height. Looks only: the physics never reads this.
 *
 * The wheel is a damped weight that eases towards the surface under it. It is worked out from elapsed time, so it
 * moves the same at 30, 60 or 120 frames a second, and it never jumps or overshoots.
 */
const RISE = 62; // how quickly the wheel climbs (1/s): fast enough to stay on top of a kerb
const FALL = 34; // and how quickly it comes back down
// One dial for the gentle movement over ordinary asphalt (1 = as tuned, 0 = none)
const ROAD_WAVE = 1.0;
// Kerb teeth are shown one by one only while they pass slowly enough for the screen to show them (times a second).
// Faster than that the wheel rides at their average height; drawing them would look like random jumping.
const TEETH_FULL_HZ = 7;
const TEETH_GONE_HZ = 16;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class WheelTravel {
  constructor() {
    this.y = [0, 0, 0, 0];
    this.v = [0, 0, 0, 0];
  }

  /** Moves wheel i towards `target` (metres) over dt seconds and returns its height. */
  ease(i, target, dt) {
    const w = target > this.y[i] ? RISE : FALL;
    // Exact solution of a critically damped spring over dt
    const x = this.y[i] - target;
    const c = this.v[i] + w * x;
    const e = Math.exp(-w * dt);
    this.y[i] = target + (x + c * dt) * e;
    this.v[i] = (this.v[i] - w * c * dt) * e;
    return this.y[i];
  }

  /** Puts wheel i straight at a height (paused or scrubbed replay). */
  snap(i, y) {
    this.y[i] = y;
    this.v[i] = 0;
    return y;
  }
}

/** Height of the surface as drawn under a wheel. `lift` = kerb or verge height, `s` = the wheel's place on the lap. */
export function wheelTarget({ lift, rumble, fz, s, side, speed, toothM }) {
  const squash = clamp((fz - 2800) * -0.0000007, -0.005, 0.005);
  // Long, low swells of a millimetre or so: the wheels look alive without bouncing
  const road =
    (Math.sin(s * 0.165 + 1.1) * 0.0011 + Math.sin(s * 0.273 + 0.7 + side * 2.3) * 0.0008) *
    Math.min(1, speed / 24) * ROAD_WAVE;
  // Rides a few millimetres proud of a kerb, so the tyre never sinks into it; blended in so there is no step
  const onKerb = clamp(lift / 0.008, 0, 1);
  let teeth = 0;
  if (lift > 0.008 && rumble > 0.08 && speed > 2) {
    const size = Math.min(0.011, lift * 0.14);
    const hz = speed / toothM;
    const seen = 1 - clamp((hz - TEETH_FULL_HZ) / (TEETH_GONE_HZ - TEETH_FULL_HZ), 0, 1);
    const each = Math.max(0, Math.sin((s / toothM) * Math.PI * 2));
    teeth = size * (each * seen + (1 - seen) / Math.PI);
  }
  return clamp(lift + onKerb * 0.005 + teeth + road * (1 - onKerb) + squash * (1 - 0.8 * onKerb), -0.014, 0.12);
}
