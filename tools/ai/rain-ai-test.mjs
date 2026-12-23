// node tools/ai/rain-ai-test.mjs — real circuits and rival physics, no renderer.
import assert from 'node:assert/strict';
import { TrackSpline } from '../../src/track/trackSpline.js';
import { resetWetDriver, stepWetDriver } from '../../src/car/wetRacecraft.js';
import { CarDamage } from '../../src/car/damage.js';

globalThis.window = { location: { search: '?phone=0' } };
globalThis.document = {};
globalThis.localStorage = { getItem: () => null };
const { AIRivalManager, AI_DIFFICULTY } = await import('../../src/car/aiAndGhost.js');
const model = {
  root: { position: { set() {} }, rotation: {} },
  brakeDiscMats: [{}, {}, {}, {}], rainLightMat: {},
  setCompound(key) { this.fitted = key; }, setFrontFlaps() {}, steerWheel() {},
};
const car = { model, relPace: 1, damage: new CarDamage(), spin: 0, gridSlot: 0, gridLat: 0 };
const ai = Object.assign(Object.create(AIRivalManager.prototype), {
  cars: [car], defaultSpecs: [{ s: 36, compound: 'soft' }], difficulty: 'club', rain: 0, visible: true,
});
// Pre-rain Club profile times, in seconds.
const baseline = { interlagos: 75.135, monza: 82.291, imola: 85.358, spa: 115.333, silverstone: 98.366, monaco: 73.430 };
for (const [id, dry] of Object.entries(baseline)) {
  const { TRACK_DEF } = await import(`../../src/track/${id}Data.js`);
  ai.setTrack(new TrackSpline(TRACK_DEF));
  if (ai.rain) assert.equal(model.fitted, 'wet'); // retained on track change
  let previous = {}, launch = Infinity;
  const times = [];
  for (const [key, tyre] of Object.entries({ dry: 'soft', lightRain: 'intermediate', rain: 'intermediate', heavyRain: 'wet' })) {
    ai.setWeather(key);
    for (const level of Object.keys(AI_DIFFICULTY)) {
      const time = ai.estimateLapTimeSec(level);
      assert.ok(Number.isFinite(time) && time > (previous[level] || 0), `${id} ${key} ${level}`);
      previous[level] = time;
    }
    if (key === 'dry') assert.ok(Math.abs(previous.club - dry) < 0.001, id);
    ai.setupRollingPack();
    const target = car.raceDist + ai.track.totalLength;
    let elapsed = 0;
    while (car.raceDist < target && elapsed < previous.club + 2) {
      ai.stepPhysics(1 / 120, elapsed);
      elapsed += 1 / 120;
    }
    assert.ok(car.raceDist >= target && Math.abs(elapsed - previous.club) < 1, `${id} ${key} lap`);
    times.push(elapsed.toFixed(1));
    assert.equal(car.compound, tyre);
    assert.equal(model.fitted, tyre);
    ai.setupStandingGrid(4, 5);
    assert.deepEqual(car.wetStats, { corrections: 0, wide: 0, slides: 0 });
    ai.releaseGrid();
    for (let i = 0; i < 240; i++) ai.stepPhysics(1 / 240, i / 240);
    assert.ok(car.speed > 0 && car.speed < launch, `${id} ${key} launch`);
    launch = car.speed;
    for (const laps of [5, 18, 36]) {
      ai.setupStandingGrid(4, laps);
      assert.equal(model.fitted, tyre);
      assert.deepEqual(car.usedCompounds, [tyre]);
      assert.equal(Boolean(car.plannedPitLap), laps > 5);
      car.pitPhase = 'service'; // includes unplanned repair stop in short race
      ai._stepCarPit(car, 4, ai.track.totalLength);
      assert.equal(car.pitPhase, 'exit');
      assert.equal(model.fitted, key === 'dry' ? (laps === 18 ? 'medium' : 'hard') : tyre);
      assert.equal(car.compound, model.fitted);
    }
  }
  console.log(id, 'Club solo laps (dry/light/rain/heavy):', times.join(' / '));
}
car.netControlled = true;
ai.setWeather('dry');
assert.equal(model.fitted, 'wet');
assert.equal(car.compound, 'wet');

// Repeat the same loaded corner for many observations. This probes the hazard
// distribution, not representative lap times or the number of events in a race.
function exerciseDriver(index, gap = Infinity, amount = 1) {
  const c = { s: 595, avoidOffset: 0, speed: 36 };
  const sp = { racingLine: 0, hw: 6 };
  const track = { id: 'interlagos', totalLength: 4306, sampleAtS: () => sp };
  resetWetDriver(c, index);
  let peakYaw = 0, peakLoss = 0, peakLine = 0;
  for (let i = 0; i < 30000; i++) {
    const w = stepWetDriver(c, track, amount, sp, 0.2, 0.012, i % 2 === 0, 0, gap, gap);
    peakYaw = Math.max(peakYaw, Math.abs(w.yaw));
    peakLoss = Math.max(peakLoss, w.loss);
    peakLine = Math.max(peakLine, Math.abs(w.offset));
    if (w.remaining === 0) assert.equal(w.yaw, 0);
  }
  return { ...c.wetStats, peakYaw, peakLoss, peakLine, skill: c.wetDriver.skill };
}
const loaded = exerciseDriver(0);
assert.deepEqual(exerciseDriver(0), loaded);
assert.notEqual(exerciseDriver(1).skill, loaded.skill);
assert.ok(loaded.corrections > loaded.slides + loaded.wide && loaded.slides && loaded.wide);
assert.ok(loaded.peakYaw > 0.1 && loaded.peakYaw < 0.23 && loaded.peakLoss > 0.1);
assert.ok(loaded.peakLine > 2 && loaded.peakLine < 4.5);
for (const quiet of [exerciseDriver(0, 6), exerciseDriver(0, Infinity, 0)]) {
  assert.equal(quiet.corrections + quiet.slides + quiet.wide + quiet.peakLine, 0);
}
