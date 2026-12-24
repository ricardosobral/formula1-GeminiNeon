import { getTrackCatalogEntry } from '../track/trackRegistry.js';

const CALENDAR = ['interlagos', 'imola', 'silverstone', 'monza', 'monaco', 'spa'].map(getTrackCatalogEntry);
const DISTANCES = [3,5,10,18,36];
const LEVELS = ['rookie','club','pro','legend'];
const POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
const KEY = 'f1_gn_championship_v1';
const PLAYER = '@player';
const validCode = code => typeof code === 'string' && /^[A-Z0-9]{2,5}$/.test(code);
const label = id => id === PLAYER ? 'You' : id;

// Store just the ordered finish and retirements, never driver profile data or mutable totals.
function classify(rows, track) {
  if (!Array.isArray(rows)) return null;
  const seen = new Set(), order = [], out = [];
  for (const row of rows) {
    if (!row || row.isRemote) return null;
    const id = row.isPlayer ? PLAYER : typeof row.code === 'string' ? row.code.trim().toUpperCase() : null;
    if (!row.isPlayer && !validCode(id)) return null;
    if (seen.has(id)) continue;
    seen.add(id);
    // main freezes when the player crosses. Cars still circulating have a projected
    // time including penalties, not a DNF. Preserve that official classification.
    const projected = !row.isPlayer && Number.isFinite(row.dist) && row.dist > 0 && Number.isFinite(row.time) && row.time > 0;
    const retired = row.dnf || row.retired || /^(dnf|retired|dsq|dns)$/i.test(row.status) ||
      (row.finished === false && !projected) || (row.time != null && (!Number.isFinite(row.time) || row.time <= 0));
    (retired ? out : order).push(id);
  }
  if (!seen.has(PLAYER) || seen.size < 2 || seen.size > POINTS.length) return null;
  return { track, order, out };
}

function validSeason(rounds) {
  return Array.isArray(rounds) && rounds.length <= CALENDAR.length && rounds.every((r, i) => {
    if (r?.track !== CALENDAR[i].id || !Array.isArray(r.order) || !Array.isArray(r.out)) return false;
    const ids = [...r.order, ...r.out];
    return ids.length >= 2 && ids.length <= POINTS.length && ids.includes(PLAYER) &&
      new Set(ids).size === ids.length && ids.every(id => id === PLAYER || validCode(id));
  });
}

function compare(a, b) {
  if (a.points !== b.points) return b.points - a.points;
  for (let i = 0; i < POINTS.length; i++) {
    if (a.places[i] !== b.places[i]) return b.places[i] - a.places[i];
  }
  return 0; // Equal countback shares the rank, never break a tie by player or grid order.
}

export function standings(rounds) {
  const drivers = new Map();
  for (const { order, out } of rounds) {
    for (const driver of drivers.values()) driver.last = '—';
    for (const id of [...order, ...out]) {
      if (!drivers.has(id)) drivers.set(id, { id, points: 0, places: POINTS.map(() => 0) });
      const driver = drivers.get(id);
      const place = order.indexOf(id);
      driver.last = place < 0 ? 'DNF' : `P${place + 1}`;
      if (place >= 0) {
        driver.points += POINTS[place];
        driver.places[place]++;
      }
    }
  }
  const table = [...drivers.values()].sort(compare);
  table.forEach((driver, i) => {
    driver.rank = i && !compare(driver, table[i - 1]) ? table[i - 1].rank : i + 1;
  });
  return table;
}

export class Championship {
  constructor(game) {
    this.game = game;
    this.rounds = [];
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        if (validSeason(saved)) this.rounds = saved;
        else this.warning = 'Invalid save. Start a fresh season.';
      }
    } catch { this.warning = 'Local save unavailable or unreadable.'; }
    this.home = document.getElementById('btn-championship');
    this.results = document.getElementById('btn-res-championship');
    this.home?.addEventListener('click', () => this.open());
    this.results?.addEventListener('click', () => {
      if (!this.run?.scored) return;
      game.exitToMainMenu(); // Never let _installTrack auto-start a race behind the panel.
      this.abandon();
      this.open();
    });
    this.panel = document.createElement('section');
    this.panel.className = 'exp-panel championship hidden';
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-labelledby', 'champ-title');
    game.stageEl.append(this.panel);
    this.panel.addEventListener('click', e => {
      const action = e.target.closest('button')?.dataset.action;
      if (action === 'back') return this.close();
      if (this.pending || this.panel.classList.contains('hidden')) return;
      if (action === 'start') this.start();
      if (action === 'reset') this.render(true);
      if (action === 'cancel') this.render();
      if (action === 'erase' && this.confirming) {
        this.rounds = [];
        this.save();
        this.render();
      }
    });
    document.addEventListener('keydown', e => {
      if (this.panel.classList.contains('hidden')) return;
      e.stopPropagation(); // Also shield the home carousel's window listener.
      if (e.key === 'Escape') {
        e.preventDefault();
        if (!e.repeat) this.confirming ? this.render() : this.close();
      }
    });
    this.buttons();
  }

  get active() { return Boolean(this.run); }
  get next() { return CALENDAR[this.rounds.length]; }

  buttons() {
    if (this.home) this.home.textContent = !this.next ? 'Championship · Final' :
      this.rounds.length ? `Championship · R${this.rounds.length + 1}` : 'Championship';
    if (this.results) {
      this.results.classList.toggle('hidden', !this.run?.scored);
      this.results.textContent = this.next ? `Next round · R${this.rounds.length + 1}` : 'Final standings';
    }
  }

  save() {
    try {
      if (this.rounds.length) localStorage.setItem(KEY, JSON.stringify(this.rounds));
      else localStorage.removeItem(KEY);
      this.warning = '';
    } catch { this.warning = 'Not saved. Changes last only in this tab.'; }
    this.buttons();
  }

  abandon() {
    if (!this.panel.classList.contains('hidden') && !this.launching) this.close(false);
    if (!this.run) return;
    this.run = null;
    this.buttons();
  }

  onResults(rows) {
    const g = this.game;
    if (!this.run || this.run.scored || this.run.track !== this.next?.id || g.trackId !== this.run.track || this.run.laps !== g.race.lapRecords ||
        g._mpActive || g.mp?.room || g._isShotPreview || g.sessionMode !== 'race' || !g.race.isRace || g.race.phase !== 'finished') return false;
    const round = classify(rows, g.trackId);
    if (!round) return false;
    this.run.scored = true;
    this.rounds.push(round);
    this.save();
    return true;
  }

  open() {
    const g = this.game;
    if (g.started || g._mpActive || g.mp?.room || !this.panel.classList.contains('hidden')) return;
    this.background = [...g.stageEl.children].filter(el => el !== this.panel && !el.inert);
    for (const el of this.background) el.inert = true;
    this.panel.classList.remove('hidden');
    this.render();
  }

  close(restoreFocus = true) {
    this.pending = null;
    this.panel.classList.add('hidden');
    for (const el of this.background || []) el.inert = false;
    this.background = [];
    if (restoreFocus) this.home?.focus();
  }

  async start() {
    const g = this.game, track = this.next?.id;
    if (!track || this.pending || this.confirming || this.panel.classList.contains('hidden') || g.started || g._mpActive || g.mp?.room) return;
    const status = this.panel.querySelector('[role="status"]');
    const button = this.panel.querySelector('[data-action="start"]');
    const job = {};
    this.pending = job;
    const previousMode = g.sessionMode;
    const distance = Number(this.panel.querySelector('#champ-laps').value);
    const difficulty = this.panel.querySelector('#champ-level').value;
    button.disabled = true;
    const reset = this.panel.querySelector('[data-action="reset"]');
    if (reset) reset.disabled = true;
    status.textContent = `Loading ${this.next.shortName}…`;
    const weather = g._currentWeather, compound = g.physics.setup.compound;
    try {
      // Supersede a pending home carousel selection, including its delayed commit.
      if (g.mainMenu) {
        clearTimeout(g.mainMenu._commitTimer);
        g.mainMenu._setLoading?.(false);
      }
      await g.selectTrack(track, { silent: true });
      if (this.pending !== job || this.panel.classList.contains('hidden')) return;
      if (g.started || g._mpActive || g.mp?.room) return this.close(false);
      if (g.trackId !== track || g._switchingTrack || this.next?.id !== track) throw new Error('Track changed');
      // Installing a circuit may suggest fresh rain tyres. Keep the player's explicit setup.
      if (g._currentWeather !== weather) g._useWeather(weather);
      if (g.physics.setup.compound !== compound) {
        g.physics.setup.compound = compound;
        g.carModel.setCompound(compound);
        g._syncPillGroup('setup-compound', compound);
        g._syncPillGroup('menu-compound', compound);
        g._updateGarageBlueprint?.();
      }
      if (DISTANCES.includes(distance)) g._setRaceLapsUI?.(distance);
      if (LEVELS.includes(difficulty)) g._setAiDifficultyUI?.(difficulty,false,false);
      g.sessionMode = 'race';
      g.keys.clear();
      this.launching = true;
      g.startStandingRace(g.race.totalLaps);
      this.run = { track, laps: g.race.lapRecords, scored: false }; // Arm only after the normal race reset hook.
      this.close(false);
    } catch {
      if (this.pending !== job) return;
      this.pending = null;
      if (g._mpActive || g.mp?.room || (g.started && !this.launching)) return this.close(false);
      g.sessionMode = previousMode;
      if (g.started) g.exitToMainMenu();
      this.render();
      this.panel.querySelector('[role="status"]').textContent = 'Round could not start. Please retry.';
    } finally {
      this.launching = false;
    }
  }

  render(confirming = false) {
    this.confirming = confirming;
    const n = this.rounds.length, next = this.next, g = this.game;
    const table = standings(this.rounds);
    const me = table.find(d => d.id === PLAYER);
    const leaders = table.filter(d => d.rank === 1).map(d => label(d.id));
    const summary = next ? `Round ${n + 1} / 6 · ${next.gpName}` :
      `${leaders.length === 1 ? 'Champion' : 'Joint champions'} · ${leaders.join(' / ')}`;
    const schedule = CALENDAR.map(({ shortName }, i) => {
      const round = this.rounds[i], place = round?.order.indexOf(PLAYER);
      const result = round ? (place < 0 ? 'DNF' : `P${place + 1} · +${POINTS[place]}`) : i === n ? 'Next' : '—';
      return `<li ${i === n ? 'aria-current="step"' : ''}><span>0${i + 1}</span>${shortName}<b>${result}</b></li>`;
    }).join('');
    const board = table.map(d => `<tr class="${d === me ? 'champ-me' : ''}"><td>${d.rank}</td>
      <th scope="row">${label(d.id)}</th><td>${d.last}</td><td>${d.places[0]}</td><td>${d.points}</td></tr>`).join('');
    this.panel.innerHTML = `<div class="champ-shell">
      <header><div><div class="champ-kicker">F1 GeminiNeon / Offline</div><h1 id="champ-title">Championship</h1></div>
        <button type="button" data-action="back">Back</button></header>
      <div class="champ-summary"><strong>${summary}</strong><b>${me ? `You · P${me.rank} / ${me.points} pts` : '6 rounds'}</b></div>
      <div class="champ-grid">
        <section class="champ-scroll" tabindex="0" aria-label="Season calendar"><h2>Calendar</h2><ol>${schedule}</ol>
          ${next ? `<div class="champ-options">
            <label>Distance<select id="champ-laps">${DISTANCES.map(laps => `<option value="${laps}" ${laps === g.race.totalLaps ? 'selected' : ''}>${laps} laps</option>`).join('')}</select></label>
            <label>Rivals<select id="champ-level">${LEVELS.map(key => `<option value="${key}" ${key === g.ai.difficulty ? 'selected' : ''}>${key[0].toUpperCase()+key.slice(1)}</option>`).join('')}</select></label>
          </div>` : ''}
          <p class="champ-setup"></p></section>
        <section class="champ-scroll" tabindex="0" aria-label="Driver standings">
          ${board ? `<table><caption>${next ? 'Drivers' : 'Final standings'}</caption><thead><tr>
            ${['Pos', 'Driver', 'Last', 'Wins', 'Pts'].map(h => `<th scope="col">${h}</th>`).join('')}
            </tr></thead><tbody>${board}</tbody></table>` : `<h2>Drivers</h2><div class="champ-intro"><strong>10 cars. One title.</strong>
            <p>Race nine rivals from Interlagos to Spa. Only races started here count. Return after each finish to resume on this device.</p></div>`}
          <p>Top 10 · ${POINTS.join(' / ')} pts<br>DNF: 0. Ties go to most wins, then seconds and so on.</p>
        </section>
      </div>
      <footer>${confirming ? `<button type="button" data-action="erase">Erase season</button>` : ''}<span role="status"></span>
        ${confirming ? `<button type="button" data-action="cancel">Keep season</button>` :
          `${n ? `<button type="button" data-action="reset">${next ? 'Reset' : 'New season'}</button>` : ''}
          ${next ? `<button type="button" data-action="start">${n ? 'Resume' : 'Start'} · ${next.shortName}</button>` : ''}`}
      </footer></div>`;
    this.panel.querySelector('.champ-setup').textContent = next ?
      `Setup: ${g._currentWeather.replace(/([A-Z])/g,' $1')} · ${g.physics.setup.compound}` : 'Season complete · 6 / 6';
    this.panel.querySelector('[role="status"]').textContent = confirming ? 'Erase all season results?' :
      this.warning || (n ? 'Saved on this device' : 'Local autosave');
    const focus = confirming ? 'cancel' : next ? 'start' : 'back';
    this.panel.querySelector(`[data-action="${focus}"]`).focus();
  }
}
