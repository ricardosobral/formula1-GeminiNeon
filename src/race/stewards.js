/**
 * Time penalties for causing a collision in a race. Every player's own game judges its own driver, so that one crash
 * is never punished twice; online, the server then tells everybody (see `penalty` in server/index.js).
 *
 * Whose fault it is comes from how the cars met, seen along the road:
 *  - the speed difference along the road counts against the car behind (it should have braked),
 *  - sideways movement counts against whoever moved towards the other.
 * If neither did clearly more than the other it is a racing incident, and nobody is punished. The same goes for touches
 * and knocks that the other car drives on from: only an obvious crash counts, or a knock that takes the other car out.
 */
import { isWheelRub } from '../scene/crashDebris.js';

const KNOCK = 5; // m/s (18 km/h) of closing speed: from here on it counts if the other car spins or is put off the road
const CRASH = 9; // m/s (32 km/h): an obvious crash, whatever comes of it
const BIG = 15; // m/s (54 km/h)
const HIT = 4; // m/s: being hit this hard by somebody else excuses what we hit next
const CLEARLY = 0.75; // this share of the closing has to be one driver's doing
const RUB = 0.6; // two wheels rubbing count for less
const LEANING = 9; // m/s (32 km/h) of speed lost by pushing against the car ahead: using it as a brake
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
   * car is off the road or facing the wrong way.
   */
  constructor(punish, isOut) {
    this.punish = punish;
    this.isOut = isOut;
    this.reset();
  }

  reset() {
    this.crashes = new Map();
    this.excusedUntil = -1;
  }

  /** One moment of contact. `lost`: how much speed (m/s) the push took from our car or gave to it. */
  contact(now, key, me, other, n, road, closing, lost, kindA, kindB) {
    const felt = closing * (isWheelRub(kindA, kindB) ? RUB : 1);
    const { share, pushing } = myShare(me, other, n.x, n.z, road.fx, road.fz);
    let c = this.crashes.get(key);
    if (!c || now - c.last > SAME_CRASH) {
      c = { first: now, last: now, worst: 0, lost: 0, excused: now < this.excusedUntil, done: 0, wasOut: this.isOut(key), knockedOut: false };
      this.crashes.set(key, c);
    }
    c.last = now;
    if (share <= 1 - CLEARLY && felt >= HIT) {
      // Hit by the other one. The shove may well push us back into them, or into somebody else
      this.excusedUntil = now + EXCUSED;
      if (!c.worst) c.excused = true;
    }
    if (share < CLEARLY || c.excused) return;
    if (pushing) c.lost += lost;
    c.worst = Math.max(c.worst, felt);
  }

  /** Call every step; `final`: the race is over, decide what is still open. */
  tick(now, final = false) {
    for (const [key, c] of this.crashes) {
      if (c.worst >= KNOCK && !c.wasOut && !c.knockedOut) c.knockedOut = this.isOut(key);
      if (final || now - c.first >= DECIDE_AFTER) {
        const sec = c.worst >= BIG ? 10 : c.worst >= CRASH || c.lost >= LEANING || c.knockedOut ? 5 : 0;
        if (sec > c.done) {
          const more = sec - c.done;
          c.done = sec;
          this.punish(more, key);
        }
      }
      if (now - c.last > SAME_CRASH) this.crashes.delete(key);
    }
  }
}
