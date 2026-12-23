#!/usr/bin/env node
// Deterministic 240 Hz contact and braking checks; no renderer or browser.
import assert from 'node:assert/strict';
import { F1Physics } from '../../src/physics/f1Physics.js';
import { TrackSpline, SURFACE } from '../../src/track/trackSpline.js';

const tracks = {};
for (const id of ['interlagos', 'imola', 'silverstone', 'monza', 'monaco', 'spa']) {
  const { TRACK_DEF } = await import(`../../src/track/${id}Data.js`);
  tracks[id] = new TrackSpline(TRACK_DEF);
}
const dt = 1 / 240;
function run(weather, compound, { track = tracks.monza, s = 30, speed = 220, steps = 240, brake = 1, initialTemp } = {}) {
  const car = new F1Physics(track);
  car.setup.compound = compound;
  if (weather) car.setWeather(weather);
  car.resetAtS(s, speed, 0);
  if (initialTemp != null) car.resetTires(initialTemp);
  const controls = { throttle: 0, steer: 0, brake };
  for (let i = 0; i < steps; i++) car.step(dt, controls);
  for (const w of car.wheels) {
    assert.ok(w.aquaplaning >= 0 && w.aquaplaning <= 1);
    assert.ok(Number.isFinite(w.temp + w.wear + w.fx + w.fy));
  }
  return car;
}

// Original dry Monza speed after one second of full braking from 220 km/h.
const baseline = { soft: 110.870330999828, medium: 111.513415118488, hard: 112.630653455390 };
for (const [compound, speed] of Object.entries(baseline)) {
  const car = run(null, compound);
  assert.ok(Math.abs(car.speedKmh - speed) < 1e-6, `dry ${compound}`);
  assert.ok(car.wheels.every(w => w.aquaplaning === 0));
}
for (const track of Object.values(tracks)) {
  for (const weather of ['lightRain', 'rain', 'heavyRain']) {
    const speed = compound => run(weather, compound, { track }).speedKmh;
    const inter = speed('intermediate');
    const wet = speed('wet');
    const slick = Math.min(...Object.keys(baseline).map(speed));
    const label = `${track.id} ${weather}`;
    assert.ok(weather === 'heavyRain' ? wet + 1 < inter : inter + 1 < wet, label);
    assert.ok(slick > Math.max(inter, wet) + 3, `${label} slicks`);
    console.log(`${label} km/h after braking: slick ${slick.toFixed(1)}, inter ${inter.toFixed(1)}, wet ${wet.toFixed(1)}`);
  }
}

function lift(track, compound, speed, s = 30) {
  const car = run('heavyRain', compound, { track, s, speed, steps: 1 });
  return car.wheels.reduce((sum, w) => sum + w.aquaplaning, 0) / 4;
}
for (const track of Object.values(tracks)) {
  const slick = lift(track, 'soft', 260);
  const inter = lift(track, 'intermediate', 260);
  const wet = lift(track, 'wet', 260);
  assert.equal(lift(track, 'soft', 60), 0);
  assert.ok(slick > inter && inter > wet, track.id);
  assert.ok(lift(track, 'intermediate', 200) < inter, track.id);
}
assert.equal(lift(tracks.monaco, 'soft', 260, 1700), 0, 'tunnel');

// Isolate tread flex and cooling from lockup heat by coasting.
for (const compound of ['intermediate', 'wet']) {
  const fitted = run('heavyRain',compound,{steps:0});
  assert.equal(fitted.wheels[0].temp,compound === 'wet' ? 65 : 75);
  // Compare cooling from identical hot tyre temperatures, not the different blanket targets.
  const dry = run('dry', compound, { brake: 0, initialTemp:93 });
  const rain = run('heavyRain', compound, { brake: 0, initialTemp:93 });
  assert.ok(dry.wheels[0].temp > 93 && rain.wheels[0].temp < 93);
  assert.ok(dry.avgTireWear > 2 * rain.avgTireWear);
}

// Project each contact onto a controlled cross-section of road, preserving
// TrackSpline's actual dry surface classification, marbles and rubber bonus.
function crossSection(lat) {
  const track = Object.create(tracks.monza);
  const slice = Object.create(tracks.monza);
  const sample = { ...track.sampleAtS(30), hw: 7, racingLine: 0 };
  slice.projectPoint = () => ({ sample, lat, s: 30, groundY: sample.y + lat * sample.ry });
  track.queryWheelSurface = () => slice.queryWheelSurface();
  return track;
}
function force(lat, kappa = -0.125, alpha = 0, handling = 'simfun', weather = 'heavyRain') {
  const car = run(weather, 'wet', { track: crossSection(lat), speed: 100, steps: 0 });
  car.setup.handling = handling;
  const w = car.wheels[0];
  w.omega *= 1 + kappa;
  w.alpha = alpha;
  car.step(dt, { throttle: 0, steer: 0, brake: 1 });
  return w;
}
const braking = lat => -force(lat).fx;
const asphalt = braking(3.3);
for (const side of [-1, 1]) {
  const at = offset => braking(side * offset);
  assert.ok(at(0.83) < at(0) * 0.97 && at(0) < asphalt * 0.95, 'slick tyre paths');
  assert.ok(at(1.6) < at(2.2) && at(2.2) < at(2.8), 'feathered rubber');
  for (const edge of [2.2, 6]) {
    assert.ok(Math.abs(at(edge - 0.01) - at(edge + 0.01)) < 0.005 * asphalt, 'no dry grip step');
  }
  assert.ok(at(7 * 0.953) < asphalt * 0.8, 'stripe');
}
// Isolate wet paint from the kerb's usual mechanical grip penalty.
const kerb = crossSection(7.3);
const query = kerb.queryWheelSurface;
kerb.queryWheelSurface = () => ({ ...query(), surface: SURFACE.KERB, grip: 1, drag: 1 });
const onKerb = run('heavyRain', 'wet', { track: kerb, speed: 100, steps: 0 });
onKerb.wheels[0].omega *= 0.875;
onKerb.step(dt, { throttle: 0, steer: 0, brake: 1 });
assert.ok(-onKerb.wheels[0].fx < asphalt * 0.8, 'kerb');

// Compare lateral reserve at the same slip angle as the driver releases the brake.
for (const handling of ['simfun', 'pro']) {
  const lateral = (slip, weather) => Math.abs(force(3.3, -slip, 0.24, handling, weather).fy);
  const reserve = weather => lateral(0.11, weather) / lateral(0, weather);
  assert.ok(lateral(0.11) < lateral(0.05) && lateral(0.05) < lateral(0));
  assert.ok(reserve('heavyRain') < reserve('dry') - 0.025, `${handling} wet trail braking`);
}
function postPeak(handling, slip) {
  const fx = k => force(3.3, -k, 0, handling).fx;
  return fx(slip) / fx(0.125);
}
const pro = postPeak('pro', 0.33);
const fun = postPeak('simfun', 0.33);
assert.ok(pro > 0.7 && fun > pro + 0.03 && fun < postPeak('simfun', 0.21), 'progressive slide');

// Same water on both sides: load transfer alone should make the inside lift first.
const car = run('heavyRain', 'intermediate', { track: crossSection(3.3), speed: 220, steps: 0 });
car.ayFilt = 14;
const coast = { throttle: 0, brake: 0, steer: 0 };
car.step(dt, coast);
const [outside, inside] = car.wheels;
assert.ok(outside.fz > inside.fz && outside.aquaplaning < inside.aquaplaning);
for (let i = 0; i < 16; i++) car.step(dt, coast);
const pooled = inside.aquaplaning;
car.setWeather('lightRain'); // now below the drainage threshold, still wet
car.step(dt, coast);
assert.ok(inside.aquaplaning < pooled && inside.aquaplaning > pooled * 0.8);
for (let i = 0; i < 80; i++) car.step(dt, coast);
assert.ok(inside.aquaplaning < pooled * 0.05, 'short recovery');
car.setWeather('dry');
car.step(dt, coast);
assert.equal(inside.aquaplaning, 0);
assert.equal(run('heavyRain', 'wet', { track: tracks.monaco, s: 1700 }).speedKmh,
  run('dry', 'wet', { track: tracks.monaco, s: 1700 }).speedKmh, 'sheltered grip');
console.log('Rain physics checks passed on all six tracks.');
