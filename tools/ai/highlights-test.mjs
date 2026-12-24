import assert from 'node:assert/strict';
import { findHighlights, Highlights } from '../../src/ui/highlights.js';

// Two recorder chunks, a non-zero clock origin and a pass at the lap line.
function recording(seconds, sample) {
  const count = seconds * 20 + 1, stride = 42;
  const chunks = Array.from({ length: Math.ceil(count / 1200) }, () => new Float32Array(stride * 1200));
  for (let i = 0; i < count; i++) {
    const b = i % 1200 * stride;
    const f = chunks[Math.floor(i / 1200)].subarray(b, b + stride);
    f[0] = 8 + i / 20;
    f[3] = 50 * (i / 20 - 10);
    f[10] = (4000 + f[3]) % 4000;
    f[11] = 180;
    f[41] = 8;
    sample(f, i / 20);
  }
  return { count, stride, chunks };
}
function meet(f, gap, flags = 0) {
  f[28] = 3;
  f[30] = f[3] + gap;
  f[37] = 44;
  f[38] = (4000 + f[10] + gap) % 4000;
  f[41] = flags;
}
const rp = recording(68, (f, t) => {
  if (t > 6 && t < 14) meet(f, (10 - t) * 6);
  if (t > 18 && t < 23) meet(f, 6);
  if (t >= 30 && t <= 31) { f[15] = 1; f[11] -= (t - 30) * 100; }
  if (t > 42 && t < 43) f[4] = 0.36;
  if (t === 68) f[11] = 326;
});
rp.pitLog = [{ phase: 'service', at: 61 }];
const copy = structuredClone(rp);
const clips = findHighlights(rp, 4000);
assert.deepEqual(rp, copy);
assert.deepEqual(clips.map(c => c.kind), ['overtake', 'battle', 'brake', 'slide', 'pit', 'speed']);
assert.equal(clips.at(-1).time, 68);
assert.equal(clips.at(-1).end, 68);
assert.equal(clips[4].time, 53);
assert.ok(clips.every((c, i) => c.start >= 0 && (!i || clips[i - 1].end <= c.start)));
assert.deepEqual(findHighlights(recording(3, f => { f[11] = 0; }), 4000), []);
assert.deepEqual(findHighlights({ count: 11 }, 4000), []);
for (const flags of [4, 8]) {
  const hidden = recording(15, (f, t) => meet(f, (10 - t) * 6, flags));
  assert.deepEqual(findHighlights(hidden, 4000).map(c => c.kind), ['speed']);
}
const long = recording(360, (f, t) => meet(f, 4 + Math.sin(t)));
assert.equal(findHighlights(long, 4000).length, 10);

// Exercise the public hooks with stand-ins for the dock and Game's replay methods.
class Element {
  children = [];
  listeners = {};
  classList = { add() {}, remove() {}, toggle() {} };
  style = {};
  setAttribute() {}
  append(el) { this.children.push(el); }
  add(el) { this.append(el); }
  replaceChildren(...children) { this.children = children; }
  querySelector() { return new Element(); }
  querySelectorAll() { return [new Element(), new Element()]; }
  addEventListener(type, fn) { this.listeners[type] = fn; }
}
globalThis.document = { createElement: () => new Element() };
globalThis.Option = Element;
const result = new Element(), scrub = new Element(), dock = new Element();
dock.querySelector = s => s === '#rp-scrub' ? scrub : new Element();
const game = {
  stageEl: { querySelector: s => s === '#btn-res-highlights' ? result : dock },
  track: { totalLength: 4000 }, replay: rp,
  enterReplay(opts) {
    assert.deepEqual(opts, { fromResults: true });
    Object.assign(rp, { active: true, targetIdx: -1, camMode: 'low', speed: 2, playing: true, cursorSec: 0 });
    director.enter();
  },
  _getReplayDuration: () => 68, _formatReplayClock: String,
  _setReplayTarget(i) { rp.targetIdx = i; },
  _setReplayCamera(mode) { rp.camMode = mode; },
  _seekReplayTo(t) { rp.cursorSec = t; },
  _toggleReplayPlay() { rp.playing = !rp.playing; },
};
const director = new Highlights(game);
function step() {
  if (rp.playing) rp.cursorSec += 0.1 * rp.speed;
  if (rp.cursorSec >= 68) rp.cursorSec = 0;
  director.update(0.1);
}
game._mpActive = true;
result.listeners.click();
assert.ok(!rp.active);
rp.active = true;
director.enter();
assert.equal(director.clips.length, 0);
rp.active = false;
game._mpActive = false;
result.listeners.click();
assert.equal(rp.camMode, 'heli');
assert.equal(director.markers.children.length, clips.length);
rp.playing = false;
step();
assert.equal(rp.cursorSec, clips[0].start);
rp.playing = true;
for (let i = 0; i < 18; i++) step();
assert.equal(rp.camMode, 'tv');
director.skip.listeners.click();
assert.equal(rp.cursorSec, clips[1].start);
for (let i = 0; i < 250 && rp.playing; i++) step();
assert.equal(rp.cursorSec, 68);
assert.equal(rp.playing, false);
assert.equal(rp.camMode, 'low');
assert.equal(rp.speed, 2);
rp.targetIdx = 0;
director.toggle.listeners.click();
assert.equal(rp.targetIdx, -1);
rp.cursorSec = 15;
step();
assert.equal(rp.cursorSec, 15.2);
assert.equal(rp.targetIdx, 0);
assert.equal(director.saved, null);
director.play(1);
rp.camMode = 'tcam';
step();
assert.equal(rp.camMode, 'tcam');
director.play(0);
rp.cursorSec = 40;
scrub.listeners.input();
assert.equal(rp.cursorSec, 40);
assert.equal(director.saved, null);
director.exit();
assert.equal(director.markers.children.length, 0);
console.log('Highlights: sample detection, selection, playback, handoff and online guards passed.');
