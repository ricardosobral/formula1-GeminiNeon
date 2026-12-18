/**
 * Time penalties for causing a collision in a race. Every player's own game judges its own driver, so that one crash
 * is never punished twice; online, the server then tells everybody (see `penalty` in server/index.js).
 *
 * Whose fault it is comes from how the cars met, seen along the road:
 *  - the speed difference along the road counts against the car behind (it should have braked),
 *  - sideways movement counts against whoever moved towards the other.
 * If neither did clearly more than the other it is a racing incident, and nobody is punished. The same goes for touches
 * and knocks that the other car drives on from: only an obvious crash counts, or a knock that takes the other car out.
 * How hard a crash has to be is a setting: off, low (the default) or high.
 */
import { isWheelRub } from '../scene/crashDebris.js';

/**
 * How strict the stewards are. Speeds are closing speeds in m/s.
 *  knock: from here on it counts if the other car then spins or is put off the road
 *  crash: an obvious crash, whatever comes of it (+5 s);  big: +10 s
 *  leaning: speed lost by pushing against the car ahead, using it as a brake
 *  clearly: this share of the closing has to be one driver's doing
 */
export const PENALTY_LEVELS = {
  off: null,
  low: { name: 'Low', knock: 9, crash: 15, big: 24, leaning: 15, clearly: 0.85 }, // 32, 54, 86 km/h
  high: { name: 'High', knock: 5, crash: 9, big: 15, leaning: 9, clearly: 0.75 }, // 18, 32, 54 km/h
};
export const DEFAULT_PENALTIES = 'low';
const HIT = 4; // m/s: being hit this hard by somebody else excuses what we hit next
const RUB = 0.6; // two wheels rubbing count for less
const DECIDE_AFTER = 0.6; // s: the hardest moment of a crash may come a little after the first touch
const SAME_CRASH = 2; // s without contact, after which the next one is a new crash
const EXCUSED = 2.5; // s after somebody else has hit us: what we hit then is not our doing

/**
 * `me` and `other`: { vx, vz, yaw }. (nx, nz) points from the other car to mine, (fx, fz) along the road.
 * Returns the share of the closing speed that is my doing (0 to 1), and whether I was pushing it along.
 */
export function myShare(me, other, nx, nz, fx, fz) {
  const nAlong = nx * fx + nz * fz;
  const sx = nx - nAlong * fx;
  const sz = nz - nAlong * fz; // the sideways part of the direction
  const along = -(((me.vx - other.vx) * fx + (me.vz - other.vz) * fz) * nAlong);
  let mine = Math.max(0, -(me.vx * sx + me.vz * sz));
  let theirs = Math.max(0, other.vx * sx + other.vz * sz);
  const otherAhead = nAlong < 0;
  const pushing = nAlong < -0.7; // nose against the back of the other car, not side by side
  if (along > 0) {
    const front = otherAhead ? other : me;
    const frontSpeed = front.vx * fx + front.vz * fz;
    const frontAstray = frontSpeed < 5 || Math.sin(front.yaw) * fx + Math.cos(front.yaw) * fz < 0.6;
    if (frontSpeed < -1) { // the car in front came backwards
      if (otherAhead) theirs += along;
      else mine += along;
    } else if (!frontAstray) { // (nobody is blamed for not missing a car that stands or spins in the road)
      if (otherAhead) mine += along;
      else theirs += along;
    }
  }
  const sum = mine + theirs;
  return { share: sum > 0.3 ? mine / sum : 0.5, pushing };
}

export class Stewards {
  /**
   * `punish(seconds, key)` is called once for each crash that was our driver's fault. `isOut(key)` tells whether that
   * car is off the road or facing the wrong way. With `warn(key)`, the first crash of a race that would cost 5 seconds
   * is only a warning; every one after it, and any crash worth 10 seconds, is punished.
   */
  constructor(punish, isOut, warn = null) {
    this.punish = punish;
    this.isOut = isOut;
    this.warn = warn;
    this.setLevel('high');
  }

  /** 'off', 'low' or 'high'. Changing level drops crashes still being looked at. */
  setLevel(level) {
    const next = Object.hasOwn(PENALTY_LEVELS, level) ? level : DEFAULT_PENALTIES;
    if (next === this.level && this.crashes) return;
    this.level = next;
    this.rules = PENALTY_LEVELS[this.level];
    this.reset();
  }

  reset() {
    this.crashes = new Map();
    this.excusedUntil = -1;
    this.warned = false; // the one warning of this race has been used
  }

  /** One moment of contact. `lost`: how much speed (m/s) the push took from our car or gave to it. */
  contact(now, key, me, other, n, road, closing, lost, kindA, kindB) {
    const R = this.rules;
    if (!R) return;
    const felt = closing * (isWheelRub(kindA, kindB) ? RUB : 1);
    const { share, pushing } = myShare(me, other, n.x, n.z, road.fx, road.fz);
    let c = this.crashes.get(key);
    if (!c || now - c.last > SAME_CRASH) {
      c = { first: now, last: now, worst: 0, lost: 0, excused: now < this.excusedUntil, done: 0, wasOut: this.isOut(key), knockedOut: false };
      this.crashes.set(key, c);
    }
    c.last = now;
    if (share <= 0.25 && felt >= HIT) {
      // Hit by the other one. The shove may well push us back into them, or into somebody else
      this.excusedUntil = now + EXCUSED;
      if (!c.worst) c.excused = true;
    }
    if (share < R.clearly || c.excused) return;
    if (pushing) c.lost += lost;
    c.worst = Math.max(c.worst, felt);
  }

  /** Call every step; `final`: the race is over, decide what is still open. */
  tick(now, final = false) {
    const R = this.rules;
    if (!R) return;
    for (const [key, c] of this.crashes) {
      if (c.worst >= R.knock && !c.wasOut && !c.knockedOut) c.knockedOut = this.isOut(key);
      if (final || now - c.first >= DECIDE_AFTER) {
        const sec = c.worst >= R.big ? 10 : c.worst >= R.crash || c.lost >= R.leaning || c.knockedOut ? 5 : 0;
        if (sec > c.done) {
          const more = sec - c.done;
          c.done = sec;
          if (this.warn && !this.warned && sec === 5) {
            // The first lighter one is let off with a warning. (Should the same crash turn out to be a big one after
            // all, the next look adds the 5 seconds that separate the two.)
            this.warned = true;
            this.warn(key);
          } else {
            this.punish(more, key);
          }
        }
      }
      if (now - c.last > SAME_CRASH) this.crashes.delete(key);
    }
  }
}
