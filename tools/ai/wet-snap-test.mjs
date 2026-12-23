// node tools/ai/wet-snap-test.mjs — sustained corner load, not real lap frequencies.
import assert from 'node:assert/strict';
import { resetWetDriver, stepWetDriver } from '../../src/car/wetRacecraft.js';

const sp = { racingLine: 0, hw: 6 };
const track = { id: 'interlagos', totalLength: 4306, sampleAtS: () => sp };
function exercise({ rain = 1, curve = 0.012, gap = Infinity, difficulty = 'legend' } = {}) {
  const car = { s: 300, avoidOffset: 0, speed: 36 };
  resetWetDriver(car, 1);
  let lift = 0, longest = 0, catches = 0;
  let peak, lock, rebound, delay;
  const dt = 1 / 120;
  for (let i = 0; i < 1800 / dt; ++i) {
    const active = car.wetDriver.remaining > 0;
    const w = stepWetDriver(car, track, rain, sp, dt, curve, false, 0, gap, gap, difficulty);
    lift += w.loss * dt;
    if (!w.remaining) {
      assert.ok(!(w.loss || w.drift || w.yaw || w.counterSteer));
      if (active) {
        assert.ok(peak > 0.11 && peak < 0.23 && rebound > 0 && rebound < peak / 2);
        assert.ok(lock > peak && delay > 0.06 && delay < 0.2);
        catches++;
      }
      continue;
    }
    if (!active) {
      peak = lock = rebound = delay = 0;
      assert.ok(w.yaw * curve < 0 && w.counterSteer === 0);
    }
    if (w.counterSteer && !delay) delay = w.duration - w.remaining;
    longest = Math.max(longest, w.duration);
    peak = Math.max(peak, w.outside * w.yaw);
    lock = Math.max(lock, w.outside * (curve * 4.4 + w.counterSteer));
    rebound = Math.max(rebound, -w.outside * w.yaw);
  }
  return { ...car.wetStats, lift, longest, catches };
}
const heavy = exercise();
assert.deepEqual(exercise(), heavy);
assert.deepEqual(exercise({ curve: -0.012 }), heavy);
const damp = exercise({ rain: 0.32 });
const rookie = exercise({ difficulty: 'rookie' });
assert.ok(damp.catches > 0 && damp.catches < heavy.catches);
assert.ok(exercise({ curve: 0.006 }).catches < heavy.catches);
assert.ok(heavy.slides < rookie.slides && heavy.lift < rookie.lift && heavy.longest < rookie.longest);
for (const options of [{ rain: 0 }, { curve: 0 }, { gap: 6 }]) assert.equal(exercise(options).catches, 0);
console.log('Wet catches under sustained load:', { damp, heavy, rookie });
