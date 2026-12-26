// Main menu panel: the fastest drivers on the selected circuit (or the record holder of every circuit), and how many
// laps this driver has done ("experience"). Times come from the online leaderboard; anyone can read it, signing in posts.
import { profileStore } from '../services/profileStore.js';

const SHOWN = 5;

function fmtLap(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '–';
  const m = Math.floor(sec / 60);
  return `${m}:${(sec - m * 60).toFixed(3).padStart(6, '0')}`;
}

function codeOf(row) {
  return row.driverCode || 'DRV';
}

/**
 * The board is public: it shows a driver's short code and first name, never the rest of the name on their account.
 * Returns '' when there is no real first name to show.
 */
function firstNameOf(row) {
  const first = String(row.driverName || '').trim().split(/\s+/)[0].replace(/[^\p{L}'-]/gu, '').slice(0, 18);
  if (first.length < 2 || /^(driver|you)$/i.test(first) || first.toUpperCase() === codeOf(row)) return '';
  return first[0].toUpperCase() + first.slice(1);
}

/** For the name column: the code, then the first name in lighter letters. */
function driverOf(row) {
  const first = firstNameOf(row);
  return first ? [el('b', 'gm-board-code', codeOf(row)), el('span', 'gm-board-first', ` ${first}`)] : codeOf(row);
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

export class FastestLaps {
  constructor(root, { tracks, handling, pickTrack, onInspect }) {
    this.root = root;
    this.tracks = tracks;
    this.handling = handling;
    this.pickTrack = pickTrack;
    this.onInspect = onInspect;
    this.index = 0;
    this.all = false; // false: the selected circuit, true: the record on every circuit
    this.mode = null; // 'simfun' | 'pro' once picked here; until then the driver's own handling model
    this.visible = true;
    this._ask = 0;
    if (!root) return;
    this._build();
    profileStore.subscribe(() => this._soon());
  }

  _build() {
    const head = el('div', 'gm-board-head');
    this.tabs = [false, true].map((all) => {
      const b = el('button', 'gm-board-tab', all ? 'All circuits' : 'Fastest laps');
      b.addEventListener('click', () => {
        this.all = all;
        this.refresh();
      });
      head.append(b);
      return b;
    });
    this.modeBtn = el('button', 'gm-board-mode');
    this.modeBtn.title = 'Switch between the Sim-Fun and Pro Sim leaderboards';
    this.modeBtn.addEventListener('click', () => {
      this.mode = this._mode() === 'pro' ? 'simfun' : 'pro';
      this.refresh();
    });
    head.append(this.modeBtn);
    this.list = el('div', 'gm-board-list');
    this.foot = el('div', 'gm-board-foot');
    this.root.append(head, this.list, this.foot);
  }

  _mode() {
    return this.mode || this.handling();
  }

  showTrack(index) {
    this.index = index;
    this.refresh();
  }

  setVisible(on) {
    const back = on && !this.visible;
    this.visible = on;
    if (back) this.refresh();
  }

  /** The profile reports several changes in a row (sign-in, sync): draw once. */
  _soon() {
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.refresh(), 150);
  }

  async refresh() {
    if (!this.root || !this.visible) return;
    const ask = ++this._ask;
    const mode = this._mode();
    const track = this.tracks[this.index];
    this.tabs[0].classList.toggle('active', !this.all);
    this.tabs[1].classList.toggle('active', this.all);
    this.modeBtn.textContent = mode === 'pro' ? 'Pro Sim' : 'Sim-Fun';
    this._drawFoot(track);
    if (!profileStore.configured) {
      this._say('The online leaderboard is not connected here.');
      return;
    }
    const wait = setTimeout(() => ask === this._ask && this._say('Loading times…'), 120);
    try {
      const boards = this.all
        ? await Promise.all(this.tracks.map((t) => profileStore.fetchBoard(t.id, mode)))
        : await profileStore.fetchBoard(track.id, mode);
      if (ask !== this._ask) return; // the driver has moved on to another circuit
      if (this.all) this._drawAll(boards);
      else this._drawTrack(track, mode, boards);
    } catch {
      if (ask === this._ask) this._say('Could not load the times. Check your connection.');
    } finally {
      clearTimeout(wait);
    }
  }

  _say(text) {
    this.list.replaceChildren(el('div', 'gm-board-note', text));
  }

  _layout(name) {
    this.list.className = `gm-board-list ${name}`;
  }

  _row(cls, pos, name, laps, time) {
    const r = el('div', `gm-board-row${cls}`);
    // `name` and `laps` are text, or a driver as made by driverOf
    const cell = (c, v) => { const n = el('span', c); n.append(...[].concat(v)); return n; };
    const nameEl = cell('gm-board-name', name), lapsEl = cell('gm-board-exp', laps);
    r.title = cls.includes('is-head') ? '' : nameEl.textContent;
    r.append(el('span', 'gm-board-pos', pos), nameEl, lapsEl, el('span', 'gm-board-time mono', time));
    return r;
  }

  _drawTrack(track, mode, rows) {
    const uid = profileStore.user?.uid;
    const lapsOf = (r) => (r.uid === uid ? profileStore.getExperience(track.id) : r.laps) || '–';
    const out = [this._row(' is-head', '', 'Driver', 'Experience', 'Lap')];
    const makeRow = (r, rank, extraCls = '') => {
      const hasData = Boolean(r.setup || (Array.isArray(r.lapTrace) && r.lapTrace.length >= 12));
      const rowEl = this._row(
        `${uid && r.uid === uid ? ' is-me' : ''}${extraCls} is-link${hasData ? ' has-lab' : ''}`,
        String(rank),
        driverOf(r),
        String(lapsOf(r)),
        fmtLap(r.bestLap),
      );
      if (this.onInspect) {
        rowEl.setAttribute('role', 'button');
        rowEl.tabIndex = 0;
        rowEl.title = `${rowEl.title} — View lap splits, setup & telemetry`;
        const open = () => this.onInspect(r, { track, mode, rank });
        rowEl.addEventListener('click', open);
        rowEl.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            open();
          }
        });
      }
      return rowEl;
    };
    rows.slice(0, SHOWN).forEach((r, i) => {
      out.push(makeRow(r, i + 1));
    });
    const mine = uid ? rows.findIndex((r) => r.uid === uid) : -1;
    const own = this._ownBest(track.id, mode);
    if (mine >= SHOWN) {
      out.push(makeRow(rows[mine], mine + 1, ' is-apart'));
    } else if (mine < 0 && own) {
      out.push(this._row(' is-me is-apart', '', uid ? 'You' : 'You (not posted)', String(profileStore.getExperience(track.id) || '–'), fmtLap(own)));
    }
    // Until a driver's laps are known there is nothing to show in that column
    this._layout(out.some((r) => /\d/.test(r.children[2]?.textContent)) ? '' : 'no-exp');
    if (!rows.length) out.splice(own ? 1 : 0, own ? 0 : 1, el('div', 'gm-board-note', 'No times here yet. A clean lap takes first place.'));
    this.list.replaceChildren(...out);
  }

  _drawAll(boards) {
    const out = [this._row(' is-head', '', 'Circuit', 'Record holder', 'Lap')];
    this._layout('is-all');
    this.tracks.forEach((t, i) => {
      const best = boards[i][0];
      const r = this._row(' is-link', t.flag, t.shortName, best ? driverOf(best) : 'No time yet', best ? fmtLap(best.bestLap) : '–');
      r.setAttribute('role', 'button');
      r.addEventListener('click', () => {
        this.all = false;
        if (i === this.index) this.refresh();
        else this.pickTrack(i);
      });
      out.push(r);
    });
    this.list.replaceChildren(...out);
  }

  _drawFoot(track) {
    const total = profileStore.getExperience();
    const here = profileStore.getExperience(track.id);
    const exp = el('div', 'gm-board-xp');
    exp.title = 'Every full lap you drive counts';
    exp.append(el('span', '', 'Your experience'), el('strong', '', `${total} ${total === 1 ? 'lap' : 'laps'}`), el('span', '', `${here} here`));
    this.foot.replaceChildren(exp);
    if (profileStore.configured && !profileStore.user) {
      const b = el('button', 'gm-board-join', 'Sign in to post');
      b.title = 'Sign in with Google: your 3-letter code, first name and best laps appear on the leaderboard';
      b.addEventListener('click', () => document.getElementById('btn-google-signin')?.click());
      this.foot.append(b);
    }
  }

  _ownBest(trackId, mode) {
    try {
      const key = trackId === 'interlagos' ? `interlagos_pb_${mode}_v1` : `f1_pb_${trackId}_${mode}_v1`;
      const best = JSON.parse(localStorage.getItem(key) || 'null')?.bestLap;
      return Number.isFinite(best) ? best : null;
    } catch {
      return null;
    }
  }
}
