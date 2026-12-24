import assert from 'node:assert/strict';
import { Championship, standings } from '../../src/race/championship.js';

// Minimal stage and event targets, no browser or persistent user storage.
class Element {
  children = [];
  listeners = {};
  selectors = new Map();
  classList = {
    set: new Set(),
    add(name) { this.set.add(name); },
    remove(name) { this.set.delete(name); },
    contains(name) { return this.set.has(name); },
    toggle(name, on) { on ? this.add(name) : this.remove(name); },
  };
  set className(value) { this.classList.set = new Set(value.split(' ')); }
  setAttribute() {}
  focus() {}
  append(el) { this.children.push(el); }
  addEventListener(type, fn) { this.listeners[type] = fn; }
  click(action) { this.listeners.click({ target: { closest: () => ({ dataset: { action } }) } }); }
  set innerHTML(html) { this.markup = html; this.selectors.clear(); }
  querySelector(key) {
    if (!this.selectors.has(key)) this.selectors.set(key, new Element());
    return this.selectors.get(key);
  }
}
const storage = new Map();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key),
} });
globalThis.document = Object.assign(new Element(), { createElement: () => new Element(), getElementById: () => new Element() });
function setup() {
  const game = {
    stageEl: new Element(), race: { totalLaps: 5 }, keys: new Set(), ai: { difficulty: 'club' },
    physics: { setup: { handling: 'pro', compound: 'soft' } }, _currentWeather: 'golden',
    _useWeather(value) { this._currentWeather = value; }, carModel: { setCompound() {} }, _syncPillGroup() {},
    async selectTrack(id) { this.trackId = id; this._currentWeather = 'rain'; this.physics.setup.compound = 'wet'; },
    startStandingRace(laps) {
      season.abandon();
      this.started = true;
      Object.assign(this.race, { isRace: true, phase: 'lights', totalLaps: laps, lapRecords: [] });
    },
    exitToMainMenu() { this.started = false; this.race.isRace = false; season.abandon(); },
  };
  game.stageEl.append(new Element());
  const season = new Championship(game);
  return season;
}
const player = { code: 'VER', isPlayer: true, finished: true, name: 'Private profile' };
const ver = { code: 'VER', slotId: 4, finished: false, dist: 12000, time: 154 };
const rows = [player, { code: 'NOR', dnf: true, time: 140, dist: 9000 }, ver, ver, { code: 'ALO', finished: false }];
let cup = setup();
assert.equal(cup.onResults(rows), false);
cup.home.click();
assert.equal(cup.game.stageEl.children[0].inert, true);
let resolve;
cup.game.selectTrack = () => new Promise(done => { resolve = done; });
const pending = cup.start();
await cup.start(); // second press must not queue another transition
cup.close();
resolve();
await pending;
assert(!cup.active && !cup.game.started && !cup.game.stageEl.children[0].inert);
cup.open();
cup.game.selectTrack = async () => { cup.game.trackId = 'monza'; };
await cup.start();
assert(!cup.active && !cup.game.started);
cup.game.selectTrack = async () => { throw Error('missing circuit'); };
await cup.start();
assert(!cup.active && !cup.game.started);
cup = setup();
cup.open();
cup.game.startStandingRace = () => { cup.game.started = true; throw Error('grid failed'); };
await cup.start();
assert(!cup.active && !cup.game.started && !cup.panel.classList.contains('hidden'));
cup = setup();
cup.open();
await cup.start();
cup.abandon();
cup.game.race.phase = 'finished';
assert(!cup.onResults(rows));
assert.equal(storage.size, 0);
const tracks = ['interlagos', 'imola', 'silverstone', 'monza', 'monaco', 'spa'];
for (const [i, id] of tracks.entries()) {
  if (i < 2) { cup = setup(); cup.open(); }
  assert.equal(cup.rounds.length, i);
  await cup.start();
  const g = cup.game;
  assert(cup.active && g.started);
  assert.equal(g.trackId, id);
  assert.equal(g._currentWeather, 'golden');
  assert.deepEqual(g.physics.setup, { handling: 'pro', compound: 'soft' });
  assert(!cup.onResults(rows));
  g.race.phase = 'finished';
  const laps = g.race.lapRecords;
  g.race.lapRecords = [];
  assert(!cup.onResults(rows));
  g.race.lapRecords = laps;
  g._mpActive = true;
  assert(!cup.onResults(rows));
  g._mpActive = false;
  assert(!cup.onResults([ver]));
  assert(!cup.onResults([player, { ...ver, isRemote: true }]));
  ver.slotId = i;
  assert(cup.onResults(i === 5 ? [{ ...player, finished: false }, ver] : rows));
  assert(!cup.onResults(rows));
  assert(!cup.results.classList.contains('hidden'));
  assert(![...storage.values()][0].includes('Private profile'));
  cup.results.click();
  assert(!cup.active && !g.started && cup.results.classList.contains('hidden'));
}
assert.match(cup.panel.markup, /Champion · You/);
assert.equal(cup.next, undefined);
await cup.start();
assert(!cup.active);
const final = standings(cup.rounds);
assert.deepEqual(final.map(d => [d.id, d.points, d.rank]), [['@player', 125, 1], ['VER', 115, 2], ['NOR', 0, 3], ['ALO', 0, 3]]);
assert.equal(final[0].last, 'DNF');
const tie = standings([{ order: ['AA', 'BB'], out: [] }, { order: ['BB', 'AA'], out: [] }]);
assert.deepEqual(tie.map(d => d.rank), [1, 1]);
const field = standings([{ order: 'ABCDEFGHIJ'.split(''), out: [] }]);
assert.deepEqual(field.map(d => d.points), [25, 18, 15, 12, 10, 8, 6, 4, 2, 1]);
const countback = standings([{ order: ['AA', 'BB', 'CC', 'DD', 'EE', 'FF', 'GG', 'HH', 'II', 'JJ'], out: [] },
  { order: ['CC', 'HH', 'EE', 'FF', 'GG', 'II'], out: ['AA'] }]);
assert.equal(countback.find(d => d.id === 'AA').rank, 2); // AA and EE both 25; win beats third.
cup.panel.click('reset');
assert.equal(cup.rounds.length, 6);
document.listeners.keydown({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
assert.equal(cup.confirming, false);
assert.equal(cup.rounds.length, 6);
cup.panel.click('reset');
cup.panel.click('erase');
assert.equal(cup.rounds.length, 0);
assert.equal(storage.size, 0);
localStorage.getItem = () => '[{"track":"imola","order":["@player","VER"],"out":[]}]';
assert.equal(setup().rounds.length, 0);
localStorage.getItem = () => '{';
localStorage.setItem = () => { throw Error('quota'); };
cup = setup();
cup.open();
await cup.start();
cup.game.race.phase = 'finished';
assert(cup.onResults(rows) && cup.warning && cup.rounds.length === 1);
console.log('Championship: six rounds, standings, DNF, resume, duplicate, offline, cancellation and reset checks passed.');
