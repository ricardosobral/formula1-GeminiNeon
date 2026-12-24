// Node graph/automation checks, not a substitute for an in-car listening test.
import assert from 'node:assert/strict';
import { F1Audio } from '../../src/audio/f1Audio.js';

class Param {
  value = 0;
  setValueAtTime(value, t) {
    assert.ok(Number.isFinite(value) && Number.isFinite(t));
    this.lastStep = this.value = value;
  }
  setTargetAtTime(value, t, tau) {
    assert.ok(Number.isFinite(value) && Number.isFinite(t) && tau > 0);
    this.value = value;
  }
}
class Context {
  currentTime = 1;
  state = 'running';
  sampleRate = 48000;
  nodes = [];
  destination = {};
  async suspend() { this.state = 'suspended'; }
  async resume() { this.state = 'running'; }
  createBuffer(channels, length) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { getChannelData: i => data[i] };
  }
  node() {
    const node = {
      gain: new Param(), frequency: new Param(), Q: new Param(), playbackRate: new Param(), pan: new Param(),
      threshold: new Param(), knee: new Param(), ratio: new Param(), attack: new Param(), release: new Param(),
      outputs: [], connect(dest) { this.outputs.push(dest); return dest; }, start() {}, setPeriodicWave() {},
    };
    this.nodes.push(node);
    return node;
  }
}
for (const name of ['Gain', 'BiquadFilter', 'StereoPanner', 'BufferSource', 'Oscillator', 'PeriodicWave',
  'Convolver', 'DynamicsCompressor', 'WaveShaper']) Context.prototype[`create${name}`] = Context.prototype.node;

globalThis.window = { AudioContext: Context };
const audio = new F1Audio();
assert.equal(audio.setTrackAudioLevel('0.43'), 0.43);
await audio.init();
const fx = audio.trackAudio;
const nodes = audio.ctx.nodes;
const size = nodes.length;
for (const param of fx.trims) {
  assert.equal(param.value, 0.43);
  const bus = nodes.find(n => n.gain === param).outputs[0];
  assert.ok(bus.outputs.includes(audio.master));
}
assert.equal(audio.setTrackAudioLevel(-1), 0);
assert.ok(fx.trims.every(p => !p.value));
assert.equal(audio.setTrackAudioLevel(2), 1);
assert.equal(audio.setTrackAudioLevel(NaN), 1);
assert.ok(fx.trims.every(p => p.value === 1));
let roadScratch = fx.road;
const track = { id: 'monaco', sampleAtS(s, out) {
  assert.equal(out, roadScratch);
  return Object.assign(out, { racingLine: 0, x: 0, z: 0, rx: -1, rz: 0 });
} };
const p = { track, trackS: 200, rain: 0, speed: 70, vx: 0, vz: 70, x: 0, z: 0, yaw: 0,
  throttle: 1, rpm: 11000, turboBoost: 1, brake: 0, gear: 6, frontScrubAudio: 0, rearHowlAudio: 0 };
const ai = { track, visible: true, rain: 1, cars: [] };
const tick = (cam = 'COCKPIT', listener = null, replay = null) => audio.update(p, cam, 1 / 60, ai, listener, replay);
tick();
assert.equal(fx.hiss.gain.value + fx.drops.gain.value, 0);
const clean = fx.buffet.gain.value;
p.slipstream = 1;
p.rain = 1;
tick();
assert.ok(fx.buffet.gain.value > clean && fx.hiss.gain.value > 0 && fx.drops.gain.value > 0);
p.speed = 0;
tick();
assert.equal(fx.hiss.gain.value + fx.buffet.gain.value, 0);
assert.ok(fx.drops.gain.value > 0);
p.speed = 70;
p.trackS = 1700;
tick();
assert.equal(fx.drops.gain.value + fx.hiss.gain.value, 0);
p.trackS = 200;
const car = z => ({ worldX: -2, worldZ: z, speed: 40, yaw: 0,
  _replaySpeed: 85, model: { root: { position: { x: 3, z: 5 }, rotation: { y: 0 } } } });
ai.cars = [car(100), car(80), car(55), car(12), car(28)];
tick();
assert.deepEqual(audio.nearest.map(it => it.idx), [3, 4, 2]);
const approaching = fx.pass[0].hz.value;
const plume = fx.spray.gain.value;
assert.ok(plume > 0 && fx.spray.pan.value > 0 && fx.pass[0].gain.value > 0);
ai.cars[3].worldZ = -12;
tick();
assert.ok(fx.pass[0].hz.value < approaching && fx.spray.gain.value < plume);
ai.visible = false;
tick();
assert.ok(fx.pass.every(v => v.gain.value === 0) && fx.spray.gain.value === 0);
ai.visible = true;
ai.cars.length = 1;
delete p.track;
delete p.rain;
p.wheels = [0, 0.055, 0, 0].map(bumpY => ({ bumpY }));
tick('T-CAM', null, { targetIdx: -1 });
assert.ok(fx.spray.pan.value < 0 && fx.hiss.gain.value > 0);
assert.ok(fx.edge.gain.lastStep > 0 && fx.edge.pan.value > 0);
const replay = { targetIdx: 0, activeFocusPhys: p, proxyPhys: { x: -3, z: 7, speed: 28, yaw: 0 } };
tick('T-CAM', null, replay);
assert.ok(fx.spray.pan.value > 0 && fx.pass[0].gain.value > 0);
tick('TRACKSIDE', { x: 5, z: 100, rgtX: -1, rgtZ: 0, isReplay: true }, replay);
assert.equal(fx.drops.gain.value + fx.buffet.gain.value + fx.spray.gain.value, 0);
audio.toggleMute();
audio.setVolume('master', 0.5);
assert.equal(audio.master.gain.value, 0);
audio.toggleMute();
assert.equal(audio.master.gain.value, 0.22);
audio.setPaused(true);
tick();
assert.equal(fx.drops.gain.value, 0);
audio.setPaused(false);
for (let i = 0; i < 500; i++) {
  audio.ctx.currentTime += 1 / 60;
  tick();
}
assert.ok(fx.drops.gain.value > 0);
assert.equal(nodes.length, size);
Context.prototype.createStereoPanner = undefined;
const mono = new F1Audio();
await mono.init();
roadScratch = mono.trackAudio.road;
mono.update(p, 'T-CAM', 1 / 60, ai, null, replay);
assert.ok(mono.trackAudio.hiss.gain.value > 0 && !mono.trackAudio.hiss.pan);
console.log('Track audio: weather, wake, kerb, Doppler, replay, mixer and graph reuse passed');
