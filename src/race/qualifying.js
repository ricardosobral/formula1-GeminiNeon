// Qualifying for the race weekend: the car rolls towards the line by itself while a countdown runs, the driver takes
// over for one flying lap, and the times set the grid. Alone, the rivals' times are worked out from their pace. Online,
// everyone drives at the same moment on an empty track, and the server keeps the clock and the order.
import { liveryMark } from '../car/carModel.js';
import { profileStore } from '../services/profileStore.js';

const ROLL_IN = 6; // s of rolling towards the line before the driver takes over
const HANDOVER = 95; // m before the line
const SOLO_WAIT = 15; // s on the results before the race starts by itself
const BOARD_ROWS = 5;
const PREF_KEY = 'f1_gn_weekend_v1';

const at = (arr, s, total) => arr[Math.floor(((((s % total) + total) % total) / total) * arr.length) % arr.length];

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

const ordinal = (n) => {
  const t = n % 100;
  return `${n}${t > 10 && t < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
};

export class Qualifying {
  constructor(app) {
    this.app = app;
    this.chosen = false; // "Full weekend" is the session picked in the menu
    try { this.chosen = localStorage.getItem(PREF_KEY) === '1'; } catch { /* storage unavailable */ }
    this.stage = null; // null | 'rollin' | 'lap' | 'done'
    this.online = false;
    this.grid = null; // after qualifying: rows in starting order, kept so that the race can be restarted from it
    this.countdown = document.getElementById('quali-countdown');
    this.panel = document.getElementById('quali-results');
    this.startBtn = document.getElementById('btn-quali-start');
    this.waitBtn = document.getElementById('btn-quali-wait');
    this.startBtn?.addEventListener('click', () => this._toGrid());
    this.waitBtn?.addEventListener('click', () => {
      this._raceAt = Infinity;
      this.redraw();
    });
    setInterval(() => {
      if (app.menuOpen || app.replay?.active) this._raceAt += 100; // the clock stops while something is in front of it
      if (this.active) this.redraw();
    }, 100);
  }

  choose(on) {
    this.chosen = on;
    try { localStorage.setItem(PREF_KEY, on ? '1' : '0'); } catch { /* storage unavailable */ }
  }

  get active() {
    return this.stage !== null;
  }

  /** The car drives itself while it rolls towards the line, and again once the lap is over. */
  get autoDrive() {
    return this.stage === 'rollin' || this.stage === 'done';
  }

  // ---------- start ----------
  startAlone() {
    this.online = false;
    this.grid = null;
    this._rivals = this._rivalTimes();
    this._begin(ROLL_IN);
  }

  /** `room.quali.goEpochMs` is the moment everyone takes over. Whoever took long to load starts a little later. */
  startOnline(room) {
    this.online = true;
    this.grid = null;
    this._rivals = null;
    if (this.app.mp.isHost && room.config.aiFill) this.app.mp.sendQualiAiTimes(this._rivalTimes().map((r) => r.lapSec));
    const left = (room.quali.goEpochMs - this.app.mp.serverNowMs) / 1000;
    this._begin(Math.max(2.5, Math.min(12, left)));
  }

  _begin(rollIn) {
    const { app } = this;
    const { track, physics: p, race, timing: t } = app;
    const total = track.totalLength;
    this.stage = 'rollin';
    this.left = rollIn;
    this.myLap = null;
    this.myValid = true;
    this.lapOpen = false;
    this._board = null;
    this._boardFailed = false;
    this._shownCount = null;
    this._raceAt = Infinity;
    this._panelFor = '';

    race.isRace = false;
    race.phase = 'free';
    race.excursion = null;
    race.offTrackTime = 0;
    race.recentContactGrace = 0;
    document.getElementById('race-lights')?.classList.add('hidden');
    document.getElementById('race-results')?.classList.add('hidden');
    app._resetPitState();
    app.ai.setVisible(false);
    app.damage.repairAll();
    app.vfx.resetMarks();
    app.vfx.clearDebris();
    app._clearReplayBuffer();
    app.ghost.resetSession();

    // Far enough back to reach the handover point just as the countdown ends
    let s = total - HANDOVER;
    for (let k = 0; k < rollIn * 60; k++) s -= this._rollSpeed(s) / 60;
    s = ((s % total) + total) % total;
    const line = track.sampleSmoothAtS(s).racingLine;
    p.resetAtS(s, this._rollSpeed(s) * 3.6, line);
    p.resetTires(p.setup.compound === 'wet' ? 65 : p.setup.compound === 'intermediate' ? 75 : 92);
    p.ersEnergy = 1;
    app.camSmoothYaw = p.yaw;
    app.camSmoothPitch = p.roadPitch || 0;
    app._syncTimingAfterJump(s);
    t.lap = 1;
    t.lapValid = true;
    t.lastSectors = [0, 0, 0];
    t.recentLaps = [];
    t.sessionLapsCompleted = 0;
    t.sessionBestLap = Infinity;
    t.historyVersion = (t.historyVersion || 0) + 1;

    // Ask for the world's times now, so that they are there when the lap ends
    profileStore.fetchBoard?.(app.trackId, this._handling()).then((rows) => { this._board = rows; }, () => { this._boardFailed = true; });
    this.redraw();
  }

  _handling() {
    return this.app.physics.setup.handling === 'pro' ? 'pro' : 'simfun';
  }

  /** Lap times for the nine AI cars: their usual pace, closer together than in a race, plus a little luck. */
  _rivalTimes() {
    const { ai } = this.app;
    const base = ai.estimateLapTimeSec();
    return ai.cars.map((c, i) => {
      const spec = ai.defaultSpecs[i];
      const pace = 1 + (spec.relPace - 0.985) * 0.55;
      const luck = 1 + (Math.random() + Math.random() - 1) * 0.006;
      return { ai: i, code: spec.code, color: spec.dotColor, lapSec: Math.round((base / pace) * luck * 1000) / 1000, done: true };
    });
  }

  _rollSpeed(s) {
    const { ai, track } = this.app;
    return Math.max(14, at(ai.speedTables.club, s, track.totalLength) * 0.94);
  }

  // ---------- every frame ----------
  /** Returns true while the car drives itself. */
  step(dt) {
    if (this.stage === 'rollin') {
      this.left -= dt;
      const p = this.app.physics;
      if (this.left > 0) {
        this.app._autoDriveCar(dt, this._rollSpeed(p.trackS));
        return true;
      }
      this.stage = 'lap';
      p.axFilt = 0;
      p.yawRate = 0;
      p.ersEnergy = 1;
      this.redraw();
      return false;
    }
    if (this.stage === 'lap') {
      // Stopped or lost: a driver who is far slower than any sensible lap has no time
      const slowest = this.app.ai.estimateLapTimeSec('rookie') * 1.9;
      if (this.app.timing.lapTime > slowest) this._finish(null);
      return false;
    }
    return false;
  }

  /** The car crossed the line. `lapSec` is null when no full lap lies behind it. */
  onLine(lapSec, valid) {
    if (this.stage !== 'lap') return;
    if (lapSec === null && !this.lapOpen) {
      this.lapOpen = true;
      this.app.timing.lapValid = true; // what happened before the line does not count
      const best = this._rivals && Math.min(...this._rivals.map((r) => r.lapSec));
      this.app.hud.showToast(best ? `FLYING LAP — TIME TO BEAT ${this.app._formatLap(best)}` : 'FLYING LAP — GO!', 2.6);
      return;
    }
    this._finish(lapSec, valid);
  }

  _finish(lapSec, valid = true) {
    this.stage = 'done';
    this.myLap = valid ? lapSec : null;
    this.myValid = valid;
    this.app.keys.clear();
    if (this.online) {
      this.app.mp.sendQualiLap(this.myLap);
    } else {
      const me = { me: true, code: profileStore.driver?.code || 'YOU', color: this._myColor(), lapSec: this.myLap, done: true };
      const rows = [...this._rivals, me].sort((a, b) => (a.lapSec ?? 1e9) - (b.lapSec ?? 1e9));
      this.grid = rows;
      this._raceAt = performance.now() + SOLO_WAIT * 1000;
    }
    this._drawResults();
    this.redraw();
    if (!this.online) this.startBtn?.focus({ preventScroll: true });
  }

  _myColor() {
    return liveryMark(this.app._currentLivery);
  }

  /** News from the server: somebody finished, or the grid is settled. */
  onRoom() {
    if (!this.online || !this.active) return;
    if (this.app.mp.room?.status === 'grid' && this.stage !== 'done') {
      this.stage = 'done'; // time is up for everyone
      this.myValid = true;
      this.app.keys.clear();
    }
    if (this.stage === 'done') this._drawResults();
    this.redraw();
  }

  /** The connection dropped: carry on alone, against the AI cars. */
  goOffline() {
    if (!this.online || !this.active) return;
    this.online = false;
    for (const c of this.app.ai.cars) {
      c.hidden = false;
      c.netControlled = false;
    }
    this._rivals = this._rivalTimes();
    if (this.stage === 'done') this._finish(this.myLap, this.myValid);
  }

  // ---------- on to the race ----------
  _toGrid() {
    if (this.online || !this.grid) return;
    this.app.startRaceFromGrid();
  }

  /** Which grid box is ours, and which of the nine AI cars stands on each of the others. */
  gridPlan() {
    return { slot: this.grid.findIndex((r) => r.me), cars: this.grid.map((r) => r.ai ?? null) };
  }

  /** The race takes over, or the session is left: clear the screen. The grid stays for a restart unless `forget`. */
  close(forget = false) {
    this.stage = null;
    if (forget) this.grid = null;
    this.redraw();
  }

  // ---------- on screen ----------
  _rows() {
    if (!this.online) return this.grid || [];
    const { mp, ai } = this.app;
    return (mp.room?.quali?.rows || []).map((r) =>
      r.ai !== undefined
        ? { ...r, code: ai.defaultSpecs[r.ai]?.code, color: ai.defaultSpecs[r.ai]?.dotColor }
        : { ...r, me: r.id === mp.clientId, color: liveryMark(r.livery) }
    );
  }

  redraw() {
    const { app } = this;
    const rolling = this.stage === 'rollin';
    app.hud.qualifying = this.active;
    this.countdown?.classList.toggle('hidden', !rolling || app.menuOpen);
    if (rolling) {
      const n = Math.max(1, Math.ceil(this.left));
      if (n !== this._shownCount) {
        this._shownCount = n;
        this.countdown.querySelector('strong').textContent = String(n);
        if (n <= 3) app.audio.triggerStartLightTone(false);
      }
    } else if (this._shownCount !== null && this.stage === 'lap') {
      this._shownCount = null;
      app.audio.triggerStartLightTone(true);
      app.hud.showToast('YOUR CAR — PUSH!', 1.4);
    }

    const show = this.stage === 'done' && !app.menuOpen && !app.replay?.active;
    this.panel?.classList.toggle('hidden', !show);
    if (this.stage !== 'done') return;
    const clock = document.getElementById('quali-clock');
    let text;
    if (this.online) {
      const room = app.mp.room;
      const out = room?.quali?.lightsOutEpochMs;
      const waiting = (room?.quali?.rows || []).filter((r) => !r.done).length;
      text = out
        ? `Lights out in ${Math.max(0, Math.ceil((out - app.mp.serverNowMs) / 1000))} s`
        : `Waiting for ${waiting} ${waiting === 1 ? 'driver' : 'drivers'} to finish`;
    } else if (!Number.isFinite(this._raceAt)) {
      text = 'Take your time';
    } else {
      const left = (this._raceAt - performance.now()) / 1000;
      text = `The race starts in ${Math.max(0, Math.ceil(left))} s`;
      if (left <= 0 && show) {
        this._toGrid();
        return;
      }
    }
    if (clock && clock.textContent !== text) clock.textContent = text;
    this.startBtn?.classList.toggle('hidden', this.online);
    this.waitBtn?.classList.toggle('hidden', this.online || !Number.isFinite(this._raceAt));
  }

  _line(pos, color, code, time, cls = '') {
    const r = el('div', `ql-row${cls}`);
    const dot = el('i', 'ql-dot');
    dot.style.background = color || 'transparent';
    r.append(el('span', 'ql-pos', pos), dot, el('span', 'ql-code', code), el('span', 'ql-time mono', time));
    return r;
  }

  _drawResults() {
    const { app } = this;
    const fmt = (s) => app._formatLap(s);
    const rows = this._rows();
    const pole = rows.find((r) => r.lapSec)?.lapSec;
    const mine = rows.findIndex((r) => r.me);
    const settled = !this.online || rows.every((r) => r.done);
    document.getElementById('quali-track').textContent = `Qualifying, ${app.track.shortName}`;
    document.getElementById('quali-pos').textContent = mine >= 0 ? `P${mine + 1}` : '';
    document.getElementById('quali-lap').textContent = this.myLap ? fmt(this.myLap) : 'No time';
    document.getElementById('quali-note').textContent = !this.myValid
      ? 'Lap deleted for track limits, so you start from the back.'
      : !this.myLap
        ? 'You start from the back.'
        : !settled
          ? 'Provisional: others are still on their lap.'
          : mine === 0
            ? 'Pole position!'
            : `${(this.myLap - pole).toFixed(3)} s from pole.`;

    document.getElementById('quali-grid').replaceChildren(...rows.map((r, i) =>
      this._line(
        String(i + 1), r.color, r.code || 'DRV',
        r.lapSec ? (i === 0 ? fmt(r.lapSec) : `+${(r.lapSec - pole).toFixed(3)}`) : r.done ? 'No time' : 'On lap',
        r.me ? ' is-me' : ''
      )
    ));
    this._drawWorld(fmt);
  }

  /** Every driver's best lap on this circuit, and where this lap would stand among them. */
  async _drawWorld(fmt) {
    const list = document.getElementById('quali-world');
    const note = document.getElementById('quali-world-note');
    if (!profileStore.configured) {
      note.textContent = 'The online leaderboard is not connected here.';
      list.replaceChildren();
      return;
    }
    if (this._boardFailed) {
      note.textContent = 'The times could not be loaded.';
      list.replaceChildren();
      return;
    }
    if (!this._board) {
      note.textContent = 'Loading times…';
      setTimeout(() => this.stage === 'done' && this._drawWorld(fmt), 400);
      return;
    }
    const uid = profileStore.user?.uid;
    const others = this._board.filter((r) => !uid || r.uid !== uid);
    const place = this.myLap ? others.filter((r) => r.bestLap < this.myLap).length + 1 : 0;
    const full = this._board.length >= 50 && place > others.length; // the board only holds the fastest 50
    const out = others.map((r, i) => ({ pos: place && i + 1 >= place ? i + 2 : i + 1, code: r.driverCode || 'DRV', lap: r.bestLap }));
    const me = { pos: full ? '50+' : place, code: profileStore.driver?.code || 'YOU', lap: this.myLap, me: true };
    if (place) out.splice(place - 1, 0, me);
    const shown = out.slice(0, BOARD_ROWS);
    if (place > BOARD_ROWS) shown.push(me);
    list.replaceChildren(...shown.map((r, i) =>
      this._line(String(r.pos), '', r.code, fmt(r.lap), `${r.me ? ' is-me' : ''}${r.me && i === BOARD_ROWS ? ' is-apart' : ''}`)
    ));
    const count = others.length + (place ? 1 : 0);
    note.textContent = !count
      ? 'No times here yet.'
      : !place
        ? `${count} ${count === 1 ? 'driver has' : 'drivers have'} a time here.`
        : full
          ? 'This lap is outside the fastest 50.'
          : `This lap is ${ordinal(place)} of ${count}${uid ? '' : '. Sign in from the main menu to post it'}.`;
  }
}
