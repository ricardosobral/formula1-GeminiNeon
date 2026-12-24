import assert from 'node:assert/strict';
import { LapLab, atDistance, analyse } from '../../src/ui/lapLab.js';
import { CORNERS, SECTORS } from '../../src/track/interlagosData.js';

const cache = new Map();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: k => cache.get(k), setItem: (k,v) => cache.set(k,v),
} });
const track = { totalLength: 4306.03, sectors: SECTORS, corners: CORNERS };
const physics = { setup: { handling: 'pro' }, vLong: 55, speedKmh: 198, gear: 5, throttle: .72, brake: .14 };
const timing = { lapValid: true };
const game = { track, trackId: 'interlagos', physics, timing };
const lab = new LapLab(game);
function frame(s, t) {
  physics.trackS = s;
  timing.lapTime = t;
  lab.update(1/60);
}
frame(4200, 1);
frame(4209, 1.2);
assert.equal(atDistance(lab.current, 0), null);
assert.deepEqual(atDistance(lab.current, 4204.5), [4204.5,1.1,198,72,14,5]);
lab.onLine(2, false, true);
assert.equal(lab.last, null);
for (let s = 1; s <= 400; s++) frame(s,s/50);
frame(300, 8.1);
assert.equal(lab.current.points.at(-1)[0],396);
assert.equal(analyse(track,lab.current,null).corners.length,1);
assert.equal(analyse(track,lab.current,null).loss,null);
lab.reset();
frame(1500, 0.3);
frame(3000, 0.5);
assert.equal(lab.current.points.length,1);
lab.onLine(50,true,true);
assert.equal(lab.best,null,'No teleport best');

// Inject a known local time difference in T1 only; later sectors must not inherit it.
function drive(extra, valid=true) {
  const time = s => s/50 + extra * Math.max(0, Math.min(1, (s-270)/60));
  timing.lapValid = valid;
  for (let s = 1; s < track.totalLength; s++) frame(s,time(s));
  lab.onLine(time(track.totalLength),true,valid);
}
drive(0);
assert.equal(lab.last,lab.best);
const first = lab.best;
drive(.75);
const { loss, sectors } = analyse(track, lab.last, lab.best);
assert.equal(loss.name, 'T1 S do Senna');
assert.equal(loss.delta,.75);
assert.deepEqual(sectors.map(s => s.delta), [.75,0,0]);
assert.equal(lab.best,first);
drive(-.1,false);
assert.equal(lab.best,first);
assert.equal(lab.last.valid,false);
assert.equal(cache.size,1);
assert.ok(cache.get(lab.key).length < 160000);
const restored = new LapLab(game);
restored.sync();
assert.deepEqual(restored.best,first);
assert.deepEqual(restored.last,lab.last);
game._currentWeather = 'heavyRain';
restored.sync();
assert.equal(restored.best,null);
game._currentWeather = 'golden';
restored.sync();
assert.deepEqual(restored.best,first);
physics.setup.handling = 'simfun';
restored.sync();
assert.equal(restored.last,null);
physics.setup.handling = 'pro';
cache.set(lab.key,'{"last":{"points":[null,null],"valid":true}}');
restored.sync();
assert.equal(restored.last,null);
localStorage.setItem = () => { throw Error('quota'); };
drive(-.2);
assert.equal(lab.previous,first);
assert.equal(lab.best,lab.last);
game.track = { ...track };
game.trackId = 'other';
frame(10,.5);
assert.equal(lab.last,null);
assert.equal(lab.current.points.length,1);
console.log('Lap Lab: partial traces, crossing, resets, interpolation, corner loss, sectors, validity and storage passed');
