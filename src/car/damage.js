/**
 * Damage to one car: which parts are hurt, what that costs on the road, and what it takes to repair.
 * The same rules serve the player, the AI drivers and the other drivers online. Nothing here draws or drives:
 * f1Physics.js and aiAndGhost.js read `effects`, carModel.js reads `parts`.
 *
 * Every part goes from 0 (sound) to 1 (destroyed). The strength of a hit (0 to 1) is crashSeverity() in crashDebris.js.
 */
export const DAMAGE_LEVELS = {
  off: { name: 'No damage', rate: 0, cap: 0 },
  low: { name: 'Low damage', rate: 0.6, cap: 0.5 }, // parts bend and lose an end, but nothing is ever destroyed
  high: { name: 'High damage', rate: 1, cap: 1 },
};

/** Order matters: it is how damage is sent online and kept for the replay. */
export const DAMAGE_PARTS = ['wingL', 'wingR', 'rear', 'floor', 'engine', 'fl', 'fr', 'rl', 'rr'];
const WHEELS = ['fl', 'fr', 'rl', 'rr'];

/** From these amounts on, part of a wing is visibly gone: first its outer end, then all of it. */
export const WING_END_GONE = 0.4;
export const WING_GONE = 0.8;

const SAME_BLOW = 0.45; // s: a crash lasts several steps of the simulation; this long without contact ends it
const clamp01 = (x) => Math.max(0, Math.min(1, x));

/** Bent parts break more easily: the same knock does up to this much more to a part that is nearly gone. */
const WEAKENED = 0.8;
/** A scuffed wing drives like a new one. From here on every further bit of damage is felt. */
const LIGHT = 0.15;
const felt = (x) => clamp01((x - LIGHT) / (1 - LIGHT)) ** 0.8;

/**
 * What one blow does to a car. `ahead` and `right` (m) say where on the car it landed, `kind` which part met it
 * ('wing' | 'tire' | 'body'), `sev` how hard it was. A front wing is fragile, a suspension arm is not.
 */
function blowTo(ahead, right, kind, sev, against) {
  const out = {};
  const add = (part, from, span, share = 1) => {
    const d = clamp01((sev - from) / span) * share;
    if (d > 0) out[part] = Math.max(out[part] || 0, d);
  };
  const front = ahead > 0;
  const corner = front ? (right < 0 ? 'fl' : 'fr') : (right < 0 ? 'rl' : 'rr');
  if (kind === 'tire') {
    // Wings give way to a tyre long before the suspension behind it does
    if (against !== 'wing') add(corner, 0.30, 0.60);
    return out;
  }
  if (ahead > 1.9) {
    // Square on the nose, or very hard, hurts both ends of the wing; a lighter knock on one corner mostly its own
    const other = 0.25 + 0.75 * clamp01((sev - 0.65) / 0.35);
    add('wingL', 0.12, 0.40, right < 0.25 ? 1 : other);
    add('wingR', 0.12, 0.40, right > -0.25 ? 1 : other);
    if (Math.abs(right) > 0.5) add(corner, 0.45, 0.75);
    return out;
  }
  if (ahead < -1.9) {
    add('rear', 0.22, 0.55);
    add('engine', 0.40, 0.95);
    if (Math.abs(right) > 0.5) add(corner, 0.45, 0.75);
    return out;
  }
  add('floor', 0.26, 0.80);
  add('engine', 0.50, 1.10);
  return out;
}

export class CarDamage {
  constructor() {
    this.level = 'off';
    this.parts = {};
    this.version = 0; // goes up with every change: whoever draws or sends it can tell when to look again
    this.effects = {};
    this._blows = new Map();
    this._clock = 0;
    this.repair();
  }

  setLevel(level) {
    const next = DAMAGE_LEVELS[level] ? level : 'off';
    if (next === this.level) return;
    this.level = next;
    const { cap } = DAMAGE_LEVELS[next];
    for (const k of DAMAGE_PARTS) this.parts[k] = Math.min(this.parts[k], cap);
    this._changed();
  }

  repair() {
    for (const k of DAMAGE_PARTS) this.parts[k] = 0;
    this._blows.clear();
    this._changed();
  }

  get any() {
    return this.effects.worst > 0.02;
  }

  tick(dt) {
    this._clock += dt;
  }

  /**
   * The car was struck. `key` names the other car or 'wall', so that one crash felt over several steps counts once,
   * as hard as its hardest moment. Returns the parts that got worse, as { part: [before, after] }, or null.
   */
  hit(key, ahead, right, kind, sev, against = 'body') {
    const lv = DAMAGE_LEVELS[this.level];
    if (!lv.rate || !(sev > 0.12)) return null;
    let blow = this._blows.get(key);
    if (!blow || this._clock - blow.last > SAME_BLOW) {
      blow = { last: 0, done: {} };
      this._blows.set(key, blow);
    }
    blow.last = this._clock;
    const want = blowTo(ahead, right, kind, sev, against);
    let changes = null;
    for (const part in want) {
      const more = want[part] * lv.rate - (blow.done[part] || 0);
      if (more <= 0.004) continue;
      blow.done[part] = want[part] * lv.rate;
      const before = this.parts[part];
      const after = Math.min(lv.cap, before + more * (1 + WEAKENED * before));
      if (after <= before) continue;
      this.parts[part] = after;
      (changes || (changes = {}))[part] = [before, after];
    }
    if (changes) this._changed();
    return changes;
  }

  /** Whole numbers 0 to 100 in the order of DAMAGE_PARTS. */
  pack() {
    return DAMAGE_PARTS.map((k) => Math.round(this.parts[k] * 100));
  }

  unpack(list) {
    if (!Array.isArray(list)) return;
    DAMAGE_PARTS.forEach((k, i) => { this.parts[k] = clamp01((Number(list[i]) || 0) / 100); });
    this._changed();
  }

  /** Extra seconds in the pits: the longest job, plus a share of the others, since the crew works on them together. */
  repairTime() {
    const p = this.parts;
    const wing = Math.max(p.wingL, p.wingR);
    const jobs = [
      wing > 0.05 ? 3.5 + wing * 2 : 0,
      p.rear > 0.05 ? 4 + p.rear * 4 : 0,
      p.floor > 0.05 ? 2 + p.floor * 4 : 0,
      p.engine > 0.05 ? 3 + p.engine * 5 : 0,
      ...WHEELS.map((k) => (p[k] > 0.05 ? 3 + p[k] * 4 : 0)),
    ];
    const longest = Math.max(...jobs);
    return Math.min(16, longest + (jobs.reduce((a, b) => a + b, 0) - longest) * 0.2);
  }

  _changed() {
    this.version++;
    const p = this.parts;
    const left = felt(p.wingL), right = felt(p.wingR), rear = felt(p.rear);
    const wing = (left + right) / 2;
    const e = this.effects;
    e.worst = Math.max(...DAMAGE_PARTS.map((k) => p[k]));
    // --- on the player's car ---
    // No front wing: the nose washes wide, more so the faster the corner. No rear wing: the tail steps out.
    e.frontDf = (1 - 0.56 * wing) * (1 - 0.16 * p.floor);
    e.rearDf = (1 - 0.33 * rear) * (1 - 0.22 * p.floor);
    e.drag = 1 + 0.05 * wing + 0.06 * p.floor - 0.10 * rear; // torn edges drag; a missing rear wing does not
    e.power = 1 - 0.32 * p.engine;
    e.grip = WHEELS.map((k) => 1 - (k[0] === 'f' ? 0.18 : 0.11) * p[k]); // a loose rear axle is much harder to hold
    // The tyre behind a broken wing end loses its load, so the car turns worse one way than the other...
    e.grip[0] *= 1 - 0.10 * left;
    e.grip[1] *= 1 - 0.10 * right;
    // ...and pulls towards the side that still has its wing: above 0 to the left
    e.pull = right - left;
    e.shake = Math.max(wing, 0.8 * rear); // loose bodywork shaking in the wind
    e.scrub = WHEELS.map((k) => 420 * p[k]); // N: a bent wheel drags, which also pulls the car to that side
    e.straightMode = p.rear < WING_END_GONE; // a broken rear wing can no longer flatten its flaps
    // --- on a rival, whose speed comes from a table instead of forces ---
    const bent = (p.fl + p.fr + p.rl + p.rr) / 4;
    const worstWheel = Math.max(p.fl, p.fr, p.rl, p.rr);
    e.cornerPace = Math.max(0.72, 1 - 0.105 * wing - 0.09 * rear - 0.055 * p.floor - 0.06 * bent - 0.05 * worstWheel);
    e.brakePace = 1 - 0.16 * wing - 0.10 * rear - 0.12 * bent;
  }
}

/** What to call the damage on screen, worst first: [{ part, name, amount }]. */
export function describeDamage(parts) {
  const wheel = Math.max(...WHEELS.map((k) => parts[k]));
  return [
    { part: 'wing', name: 'Front wing', amount: Math.max(parts.wingL, parts.wingR) },
    { part: 'rear', name: 'Rear wing', amount: parts.rear },
    { part: 'suspension', name: 'Suspension', amount: wheel },
    { part: 'floor', name: 'Floor', amount: parts.floor },
    { part: 'engine', name: 'Engine', amount: parts.engine },
  ].filter((d) => d.amount > 0.05).sort((a, b) => b.amount - a.amount);
}
