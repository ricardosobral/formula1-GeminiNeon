// Split-grip rig: hold the road flat and the contact surface fixed on each side.
import assert from 'node:assert/strict';
import { F1Physics } from '../../src/physics/f1Physics.js';
import { TrackSpline, SURFACE, KERB_PROFILES } from '../../src/track/trackSpline.js';
import { TRACK_DEF } from '../../src/track/monzaData.js';

const monza = new TrackSpline(TRACK_DEF);
function run({ side = 0, type = 'standard', brake = 0, throttle = 0, steer = 0, speed = 100,
  assisted = false, weather = 'dry', steps = 72, handling = 'simfun' }) {
  const track = Object.create(monza);
  const sample = { ...track.sampleSmoothAtS(30), fy: 0, ry: 0, pitchRate: 0, racingLine: 0 };
  const proj = { ...track.projectPoint(sample.x, sample.z, 30), sample, lat: 3.3 };
  track.projectPoint = () => proj;
  const car = new F1Physics(track);
  Object.assign(car.setup, { handling, absLevel: assisted ? 1 : 0, tcLevel: assisted ? 2 : 0,
    compound: weather === 'dry' ? 'soft' : 'wet' });
  car.setWeather(weather);
  car.resetAtS(30, speed, 0);
  const p = KERB_PROFILES[type];
  const kerb = { ...proj, surface: SURFACE.KERB, grip: p.grip, drag: p.drag, bumpY: p.peakH,
    kerbType: type, kerbHeight: p.peakH, rumble: p.rumbleBase };
  const road = { ...proj, surface: SURFACE.ASPHALT, grip: 1, drag: 1, bumpY: 0, rumble: 0 };
  track.queryWheelSurface = (x, z) => {
    const right = (car.x - x) * Math.cos(car.yaw) + (z - car.z) * Math.sin(car.yaw);
    return Math.sign(right) === side ? kerb : road;
  };
  const peaks = [0, 0, 0, 0];
  let yaw = 0;
  for (let i = 0; i < steps; i++) {
    car.step(1 / 240, { throttle, steer, brake });
    if (Math.abs(car.yawRate) > Math.abs(yaw)) yaw = car.yawRate;
    car.wheels.forEach((w, j) => { peaks[j] = Math.max(peaks[j], brake ? w.lockup : w.wheelspin); });
  }
  return { peaks, yaw, rate: car.yawRate, beta: car.beta, tc: car.tcCut };
}

// Positive yaw turns left. Braking pulls toward the asphalt; drive does the opposite.
for (const side of [-1, 1]) {
  const on = side < 0 ? 0 : 1;
  const off = 1 - on;
  const test = controls => run({ side, speed: 90, ...controls });
  const coast = test({});
  const stop = test({ brake: 0.68 });
  const drive = test({ throttle: 0.86 });
  assert.ok(Math.abs(coast.yaw) < 0.005);
  assert.ok(stop.peaks[on] > 0.9 && stop.peaks[off] === 0 && stop.yaw * side > 0.06);
  assert.ok(drive.peaks[2 + on] > 0.02 && drive.peaks[2 + off] === 0 && drive.yaw * side < -0.05);
  assert.ok(Math.abs(test({ brake: 0.68, type: 'painted' }).yaw) < 0.01);
  assert.ok(test({ brake: 0.68, assisted: true }).peaks[on] === 0, 'ABS');
  const tc = test({ throttle: 1, assisted: true });
  assert.ok(tc.tc > 0 && tc.peaks[2 + on] < test({ throttle: 1 }).peaks[2 + on] / 2, 'TC');
  console.log(`Kerb side ${side}, peak yaw rad/s: coast ${coast.yaw.toFixed(3)}, brake ${stop.yaw.toFixed(3)}, drive ${drive.yaw.toFixed(3)}`);
}

for (const handling of ['simfun', 'pro']) {
  const turn = (throttle, weather = 'heavyRain') => run({ handling, speed: 110, steer: 0.57, steps: 115, throttle, weather });
  const dry = turn(0, 'dry');
  const wet = turn(0);
  const mid = turn(0.65);
  const hard = turn(1);
  // More steering washout than dry without the old requirement that even
  // a partial pedal must rotate the car faster than the dry entry.
  const response = wet.rate/dry.rate;
  assert.ok(response > 0.68 && response < 0.88, 'controlled wet understeer');
  assert.ok(hard.rate < mid.rate - 0.05 && hard.beta < mid.beta && mid.beta < wet.beta, 'wet power oversteer');
  assert.ok(Math.abs(hard.beta) < 0.09 && Math.abs(hard.rate) < 1.1 * Math.abs(dry.rate), 'no violent power snap');
  console.log(`${handling} yaw rad/s (dry, wet, wet 65%, wet 100%):`, [dry, wet, mid, hard].map(t => t.rate.toFixed(3)));
}
