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
    cooldown: 0, remaining: 0, yaw: 0, loss: 0, drift: 0 };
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

export function stepWetDriver(c, track, amount, sp, dt, curvature, braking, spray, ahead, behind) {
  const w = c.wetDriver;
  w.cooldown -= dt;
  w.next -= dt;
  const clear = ahead > 16 && behind > 12;
  const water = w.water = waterAt(amount, c.s, c.avoidOffset, track.id);
  if (w.next <= 0) {
    w.next += 0.2;
    const load = Math.min(1, Math.abs(curvature) * c.speed ** 2 / 12);
    w.line = clear && water && (load > 0.2 || braking || spray > 0.2)
      ? chooseLine(w, track, amount, c, sp, spray) : 0;
    // One hazard draw per observation. Only a loaded car with room to catch
    // the rear can make a mistake. Following spray and a pursuer add pressure.
    const pressure = 1 + 1.4 * spray + Math.max(0, 1 - behind / 50);
    const risk = water ** 2 * load * (1.5 - w.skill) * pressure * (2 - wetRubber(c.avoidOffset, water));
    if (clear && c.speed > 20 && load > 0.45 && w.cooldown <= 0 && draw(w) < risk * 0.00155) {
      const major = draw(w) < (braking ? 0.42 : 0.22);
      const kind = major ? (braking ? 'wide' : 'slides') : 'corrections';
      c.wetStats[kind]++;
      w.kind = kind;
      w.outside = -Math.sign(curvature);
      w.duration = w.remaining = kind === 'wide' ? 2.1 : kind === 'slides' ? 1.55 : 0.95;
      w.cooldown = 22 + draw(w) * 18;
    }
  }
  w.yaw = w.loss = w.drift = 0;
  w.remaining = Math.max(0, w.remaining - dt);
  if (w.remaining > 0) {
    const phase = 1 - w.remaining / w.duration;
    const wave = Math.sin(Math.PI * phase);
    const wide = w.kind === 'wide', slide = w.kind === 'slides';
    w.loss = wave * (wide ? 0.15 : slide ? 0.155 : 0.09);
    w.drift = w.outside * wave * (wide ? 3.6 : slide ? 2.2 : 0.95);
    // Yaw is separate from collision spin: rear steps out, driver catches
    // it, small opposite overshoot. Positive track offset means right.
    if (!wide) w.yaw = w.outside * (slide ? 0.22 : 0.10) * wave * Math.sin(phase * 4.5);
  }
  w.offset = clear ? w.line * (1 - w.loss * 5) + w.drift : 0;
  return w;
}
