import assert from 'node:assert/strict';
import { TrackSpline } from '../../src/track/trackSpline.js';
import { F1Physics } from '../../src/physics/f1Physics.js';
import { practicePlan, practiceKey, PracticeRun, CornerPractice } from '../../src/race/cornerPractice.js';

let count = 0;
for (const id of ['interlagos', 'imola', 'monza', 'monaco', 'silverstone', 'spa']) {
  const track = new TrackSpline((await import(`../../src/track/${id}Data.js`)).TRACK_DEF);
  const p = new F1Physics(track);
  for (const corner of track.corners) {
    const plan = practicePlan(track, corner);
    assert.ok(plan.speed >= 40 && plan.speed <= 245, `${id} ${corner.id}: ${plan.speed}`);
    assert.ok(practicePlan(track, corner, 1).speed < plan.speed);
    assert.ok(plan.entry < plan.apex && plan.apex < plan.exit);
    p.resetAtS(plan.spawn, plan.speed, 0);
    assert.equal(p.trackLat, 0);
    const launch = new PracticeRun(plan);
    for (let i = 0; i < 72; i++) {
      p.step(1 / 240, { throttle: 0.5, brake: 0, steer: 0 });
      launch.step(1 / 240, p);
    }
    assert.equal(launch.reason, '', `${id} ${corner.id} launch`);
    assert.ok(p.trackS !== plan.spawn);
    // Synthetic constant velocity across the real gates, including lap wrap.
    const run = new PracticeRun(plan);
    for (let frame = 1; frame <= 2000 && !run.done; frame++) {
      run.step(0.047, { trackS: (plan.spawn + frame * 0.047 * 50) % plan.length, speedKmh: 180 });
    }
    assert.ok(run.done && !run.reason);
    assert.ok(Math.abs(run.elapsed - plan.exit / 50) < 1e-8);
    assert.deepEqual(run.speeds, { entry: 180, apex: 180, exit: 180 });
    count++;
  }
}
const plan = { length: 1000, spawn: 999, runUp: 2, speed: 100, entry: 1, apex: 3, exit: 5 };
const run = new PracticeRun(plan);
run.step(.05, { trackS: 3, speedKmh: 140 });
run.step(.05, { trackS: 7, speedKmh: 180 });
assert.deepEqual(run.speeds, { entry: 130, apex: 150, exit: 170 });
assert.equal(run.elapsed, .0625);
for (const bad of [{ offTrack: true }, { wallStrike: { fresh: true } }, { trackS: 300 }]) {
  const invalid = new PracticeRun(plan);
  invalid.step(.05, { trackS: 1, ...bad });
  assert.ok(invalid.done && invalid.reason);
}
const game = { trackId: 'spa', _currentWeather: 'rain', physics: { setup: { handling: 'pro', compound: 'wet' } } };
const corner = { id: 'T1' };
const key = practiceKey(game, corner);
assert.notEqual(practiceKey(game, { id: 'T2' }), key);
for (const [field, value] of Object.entries({ trackId: 'monza', _currentWeather: 'clear' })) {
  assert.notEqual(practiceKey({ ...game, [field]: value }, corner), key);
}
for (const change of [{ handling: 'simfun' }, { compound: 'soft' }]) {
  const physics = { setup: { ...game.physics.setup, ...change } };
  assert.notEqual(practiceKey({ ...game, physics }, corner), key);
}
// The shared frame hook must be inert in all other sessions.
CornerPractice.prototype.update.call({ active: false }, .016);
// Exercise the actual results path without a renderer. Only an improved,
// valid segment can write a record, and only to the practice namespace.
const records = new Map();
globalThis.localStorage = {
  getItem: k => records.get(k), setItem: (k, value) => records.set(k, value),
};
const noop = () => {};
globalThis.document = { createElement: () => ({ append: noop, addEventListener: noop, setAttribute: noop, focus: noop }) };
function result(elapsed, reason = '') {
  CornerPractice.prototype._result.call({
    key, corner, run: { elapsed, reason, speeds: {} }, _show: () => ({ append: noop }),
  });
}
result(3, 'Track limits');
assert.equal(records.size, 0);
result(6);
result(7);
assert.equal(records.get(key), '6');
result(5);
assert.deepEqual([...records], [['gn:corner:v1:spa:T1:rain:pro:wet', '5']]);
console.log(`Corner practice: ${count} starts, timing, invalidation and local bests passed`);
