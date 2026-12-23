import { waterAt, wetRubber } from '../track/rain.js';

// A separate stream per driver: changing the order of the grid doesn't change talent.
function draw(w) {
  w.seed = (Math.imul(w.seed, 1664525) + 1013904223) >>> 0;
  return w.seed / 4294967296;
}

export function resetWetDriver(c, index) {
  if (c.isRemote || c.netControlled) return;
  c.wetStats = { corrections: 0, wide: 0, slides: 0 };
  const w = c.wetDriver = { seed: Math.imul(index + 1, 0x9e3779b1), line: 0, next: 0,
    cooldown: 0, remaining: 0, yaw: 0, counterSteer: 0, loss: 0, drift: 0 };
  // Skip the two correlated initial samples for neighbouring driver indices.
  draw(w); draw(w);
  w.skill = draw(w);
  w.side = draw(w) > 0.5 ? 1 : -1;
}

function quality(amount, id, s, offset) {
  const water = waterAt(amount, s, offset, id);
  return wetRubber(offset, water) * (1 - 0.18 * water);
}

// Sample at 5 Hz, not every physics tick. Price the next bend as well as
// current grip so we don't cross the road for every isolated patch of water.
function chooseLine(w, track, amount, c, sp, spray) {
  const ahead = (c.s + c.speed * 0.9) % track.totalLength;
  const next = track.sampleAtS(ahead);
  let best = -Infinity, line = 0;
  for (const x of [0, 2.25, -2.25, 2.95, -2.95]) {
    if (x && (Math.abs(sp.racingLine + x) > sp.hw - 1.8 ||
              Math.abs(next.racingLine + x) > next.hw - 1.8)) continue;
    const surface = 0.4 * quality(amount, track.id, c.s, x) + 0.6 * quality(amount, track.id, ahead, x);
    const effort = Math.abs(x) * (0.015 - 0.006 * w.skill) + 0.009 * Math.abs(x - w.line);
    const score = surface - effort + (x ? 0.04 * spray : 0) + x * w.side * 0.001;
    if (score > best) { best = score; line = x; }
  }
  return line;
}

// Smooth rise to a peak and unwind, with no discontinuity at either end.
function pulse(t, start, peak, end) {
  if (t <= start || t >= end) return 0;
  const x = t < peak ? (t - start) / (peak - start) : (end - t) / (end - peak);
  return x * x * (3 - 2 * x);
}

const control = { rookie: 0, club: 0.35, pro: 0.72, legend: 1 };

export function stepWetDriver(c, track, amount, sp, dt, curvature, braking, spray, ahead, behind, difficulty = 'club') {
  const w = c.wetDriver;
  w.cooldown -= dt;
  w.next -= dt;
  const clear = ahead > 16 && behind > 12;
  const water = w.water = waterAt(amount, c.s, c.avoidOffset, track.id);
  if (w.next <= 0) {
    w.next += 0.2;
    const lateral = Math.abs(curvature) * c.speed ** 2;
    w.line = clear && water && (lateral > 2.4 || braking || spray > 0.2)
      ? chooseLine(w, track, amount, c, sp, spray) : 0;
    // Aero adds headroom in fast bends. Price a damp film too, not just pools.
    const load = Math.min(1.3, lateral / (12 + 0.003 * c.speed ** 2));
    const pressure = 1 + 1.4 * spray + Math.max(0, 1 - behind / 50);
    const risk = water * (0.7 + 0.3 * water) * load * (1.4 - 0.8 * w.skill) * pressure *
      (2 - wetRubber(c.avoidOffset, water)) * (braking ? 1.25 : 1);
    if (clear && c.speed > 18 && load > 0.35 && w.cooldown <= 0 && draw(w) < risk * 0.008) {
      // Quick drivers still find the limit; they catch it earlier and rarely run wide.
      const catchSkill = 0.7 * (control[difficulty] ?? control.club) + 0.3 * w.skill;
      const major = draw(w) < (braking ? 0.38 : 0.26) * (1 - 0.72 * catchSkill);
      const kind = major ? (braking ? 'wide' : 'slides') : 'corrections';
      c.wetStats[kind]++;
      w.kind = kind;
      w.outside = -Math.sign(curvature);
      w.catchSkill = catchSkill;
      w.duration = w.remaining = (kind === 'wide' ? 2.1 : major ? 1.45 : 1.05) * (1 - 0.32 * catchSkill);
      w.angle = (major ? 0.225 : 0.155) * (0.77 + 0.23 * water);
      w.cooldown = 9 + draw(w) * 12;
    }
  }
  w.yaw = w.counterSteer = w.loss = w.drift = 0;
  w.remaining = Math.max(0, w.remaining - dt);
  if (w.remaining > 0) {
    const phase = 1 - w.remaining / w.duration;
    const wide = w.kind === 'wide', slide = w.kind === 'slides';
    const cost = 1 - 0.57 * w.catchSkill;
    const wave = pulse(phase, 0, wide ? 0.5 : 0.34, 1);
    w.loss = wave * cost * (wide ? 0.15 : slide ? 0.14 : 0.055);
    w.drift = w.outside * wave * cost * (wide ? 3.6 : slide ? 2.2 : 0.95);
    if (!wide) {
      // Positive yaw turns left, positive steer turns right. Lock toward the
      // escaping rear, unwind before it grips, then damp a smaller rebound.
      const snap = w.outside * w.angle;
      const rebound = 0.35 - 0.21 * w.catchSkill;
      w.yaw = snap * (pulse(phase, 0, 0.28, 0.65) - rebound * pulse(phase, 0.65, 0.79, 1));
      w.counterSteer = snap * 1.65 * (pulse(phase, 0.12, 0.32, 0.60) - rebound * pulse(phase, 0.60, 0.73, 0.95));
    }
  }
  w.offset = clear ? w.line * (1 - w.loss * 5) + w.drift : 0;
  return w;
}
