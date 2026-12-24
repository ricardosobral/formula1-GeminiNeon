// Isolated flying segments. Distances below are relative to the timed gate,
// not lap distance: even a run-up across the finish line is just one attempt.
const wrap = (s, length) => ((s % length) + length) % length;
const seconds = time => `${time.toFixed(3)} s`;
const label = c => `${c.id} · ${c.name}`;

export function practicePlan(track, corner, rain = 0) {
  const length = track.totalLength;
  const gate = corner.start - 110;
  // Prefer a straight with room to settle the car, including in linked turns.
  // Limit the rolling speed by curvature over the first second of driving.
  let best = Infinity, runUp, speed;
  for (let d = 135; d <= 275; d += 10) {
    let bend = 0;
    for (let m = 0; m <= 70; m += 5) {
      bend = Math.max(bend, Math.abs(track.sampleSmoothAtS(gate - d + m).curvature));
    }
    const score = bend + (d - 135) * 0.000015;
    if (score < best) {
      best = score;
      runUp = d;
      speed = Math.round(Math.min(245, 3.6 * Math.sqrt(9 / Math.max(bend, 0.001))) * (1 - 0.25 * rain));
    }
  }
  // A straight may end in a different hairpin before the selected corner.
  // Allow reaction time and conservative braking for the whole approach.
  for (let m = 75; m <= runUp + 110; m += 5) {
    const bend = Math.abs(track.sampleSmoothAtS(gate - runUp + m).curvature);
    const safe = Math.sqrt(11 / Math.max(bend, 0.001) + 24 * (m - 55));
    speed = Math.min(speed, Math.round(safe * 3.6 * (1 - 0.25 * rain)));
  }
  return { length, spawn: wrap(gate - runUp, length), speed, runUp,
    entry: 110, apex: corner.apex - gate, exit: corner.end - gate };
}

export function practiceKey(game, corner) {
  const { handling, compound } = game.physics.setup;
  return ['gn:corner:v1', game.trackId, corner.id, game._currentWeather, handling, compound].join(':');
}

function readBest(key) {
  try {
    const time = Number(localStorage.getItem(key));
    if (Number.isFinite(time) && time > 0) return time;
  } catch { /* Storage may be disabled. */ }
  return Infinity;
}

export class PracticeRun {
  constructor(plan) {
    this.plan = plan;
    this.lastS = plan.spawn;
    this.speed = plan.speed;
    this.distance = -plan.runUp;
    this.started = false;
    this.elapsed = 0;
    this.speeds = {};
    this.reason = '';
    this.done = false;
  }

  step(dt, p) {
    if (this.done || !(dt > 0)) return;
    const { length, exit } = this.plan;
    const ds = wrap(p.trackS - this.lastS + length / 2, length) - length / 2;
    const before = this.distance;
    const after = before + ds;
    if (!Number.isFinite(after) || Math.abs(ds) > 4 + 180 * dt) this.reason = 'Position changed';
    else if (p.offTrack || p.offWheelCount >= 4) this.reason = 'Track limits';
    else if (p.wallStrike?.fresh) this.reason = 'Wall contact';
    else if (after < -this.plan.runUp - 10 || (this.started && after < 0)) this.reason = 'Wrong way';
    if (this.reason) {
      this.done = true;
      return;
    }
    // Interpolate both boundaries within the frame. Never restart the clock
    // or overwrite a speed sample if the driver backs across a marker.
    if (after >= 0) {
      const from = this.started ? 0 : -before / ds;
      const to = after >= exit ? (exit - before) / ds : 1;
      this.elapsed += dt * (to - from);
      this.started = true;
      for (const name of ['entry', 'apex', 'exit']) {
        const marker = this.plan[name];
        if (before < marker && after >= marker && this.speeds[name] == null) {
          this.speeds[name] = Math.round(this.speed + (p.speedKmh - this.speed) * ((marker - before) / ds));
        }
      }
      this.done = after >= exit;
    }
    this.distance = after;
    this.speed = p.speedKmh;
    this.lastS = p.trackS;
  }
}

function el(tag, text, className = '') {
  const node = document.createElement(tag);
  node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function button(text, action, className) {
  const node = el('button', text, className);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}

export class CornerPractice {
  constructor(game) {
    this.game = game;
    this.active = false;
    this.launch = document.getElementById('btn-corner-practice');
    this.launch?.addEventListener('click', () => this.open());
    this.panel = el('section', null, 'cp-panel exp-panel hidden');
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-modal', 'true');
    this.panel.setAttribute('aria-label', 'Corner practice');
    this.hud = el('div', null, 'cp-hud hidden');
    this.name = el('strong');
    this.live = el('span');
    const strip = el('div');
    strip.append(this.name, this.live, button('Retry', () => this.retry()), button('Corners', () => this.open()));
    this.hud.append(strip);
    game.stageEl.append(this.panel, this.hud);
    document.addEventListener('keydown', e => {
      if (this.panel.classList.contains('hidden')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) this.home();
      } else if (e.key === 'Tab') {
        const buttons = this.panel.querySelectorAll('button');
        const first = buttons[0], last = buttons[buttons.length - 1];
        if (document.activeElement === (e.shiftKey ? first : last)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      }
    });
  }

  _show(title) {
    const g = this.game;
    if (this.active) {
      g.paused = true;
      g.audio.setPaused(true);
      g.keys.clear();
      g.touch?.release();
      g.hud.setVisible(false);
    }
    document.getElementById('title-overlay').classList.add('hidden');
    this.hud.classList.add('hidden');
    this.panel.classList.remove('hidden');
    const card = el('div', null, 'cp-card');
    const header = el('header');
    header.append(el('strong', `F1 GeminiNeon / ${g.track.shortName}`), button('Home · Esc', () => this.home()));
    const { handling, compound } = g.physics.setup;
    card.append(header, el('h2', title), el('p', `Offline · ${g._currentWeather.replace(/([A-Z])/g,' $1')} · ${handling === 'simfun' ? 'Sim-Fun' : 'Pro'} · ${compound} · Local bests`));
    this.panel.replaceChildren(card);
    this.panel.scrollTop = 0;
    return card;
  }

  open() {
    const g = this.game;
    if (g._mpActive || g.replay?.active || (g.started && !this.active)) return;
    if (g._switchingTrack) {
      const card = this._show('Circuit loading');
      const refresh = button('Check again', () => this.open());
      card.append(refresh);
      refresh.focus();
      return;
    }
    const card = this._show('Corner practice');
    card.append(el('p', 'Choose a rolling start. Timing begins 110 m before entry and ends at exit. Stay on track.'));
    const list = el('div', null, 'cp-list');
    let focus;
    for (const corner of g.track.corners) {
      const best = readBest(practiceKey(g, corner));
      const pick = button('', () => {
        this.corner = corner;
        this.retry();
      });
      pick.append(el('strong', label(corner)), el('span', `${corner.dir} · G${corner.gear}  /  ${best < Infinity ? `PB ${seconds(best)}` : 'No time'}`));
      list.append(pick);
      if (corner === this.corner) focus = pick;
    }
    card.append(list);
    (focus || list.firstChild || card.querySelector('button')).focus();
  }

  retry() {
    const g = this.game;
    if ((!this.active && this.panel.classList.contains('hidden')) || !this.corner || g._switchingTrack || g._mpActive || !g.track.corners.includes(this.corner)) return;
    if (!this.active) {
      this.active = true;
      this.aiVisible = g.ai.visible;
      g.startDrive({ instant: true, cornerPractice: true });
      g.ai.setVisible(false);
      g.ghost.hide();
      g.stageEl.classList.add('cp-driving');
      g.hud.showToast('CORNER PRACTICE · OFFLINE', 1.2);
    }
    const plan = practicePlan(g.track, this.corner, g._rainAmount);
    this.key = practiceKey(g, this.corner);
    this.run = new PracticeRun(plan);
    g._resetPitState();
    g.damage.repairAll();
    g.physics.resetAtS(plan.spawn, plan.speed, 0);
    g.physics.resetTires(g._blanketTemp());
    if (g.physics.wallStrike) g.physics.wallStrike.fresh = false;
    g.vfx.resetMarks();
    g.camSmoothYaw = g.physics.yaw;
    g.camSmoothPitch = g.physics.roadPitch;
    g.keys.clear();
    g.touch?.release();
    if (g.touch) g.touch.boost = false;
    g.drsToggleQueued = false;
    g.shiftQueued = null;
    g.accumulator = 0;
    g.lastFrameMs = performance.now();
    g.paused = false;
    g.audio.setPaused(false);
    g.hud.setVisible(true);
    this.panel.classList.add('hidden');
    this.hud.classList.remove('hidden');
    this.name.textContent = label(this.corner);
    this.live.textContent = `Start in ${plan.runUp} m`;
    document.activeElement?.blur();
  }

  update(dt) {
    const g = this.game;
    if (!this.active || !g.started || g.paused || this.run.done) return;
    const run = this.run;
    run.step(dt, g.physics);
    if (this.key !== practiceKey(g, this.corner)) {
      run.reason = 'Conditions changed';
      run.done = true;
    }
    if (run.done) return this._result();
    const marker = !run.started ? 'Start' : run.distance < run.plan.entry ? 'Entry' : run.distance < run.plan.apex ? 'Apex' : 'Exit';
    const metres = Math.ceil((run.plan[marker.toLowerCase()] || 0) - run.distance);
    this.live.textContent = `${run.started ? `${seconds(run.elapsed)} · ` : ''}${marker} ${metres} m`;
  }

  _result() {
    const { run, corner, key } = this;
    const card = this._show(label(corner));
    const best = readBest(key);
    let result = `${run.reason} · No time`;
    if (!run.reason) {
      const faster = run.elapsed < best;
      let note = faster ? 'New PB' : `PB ${seconds(best)}`;
      if (best < Infinity) note += ` · ${faster ? '−' : '+'}${seconds(Math.abs(run.elapsed - best))}`;
      if (faster) {
        try { localStorage.setItem(key, String(run.elapsed)); }
        catch { note = 'Storage unavailable · Not saved'; }
      }
      result = `${seconds(run.elapsed)} · ${note}`;
    }
    const headline = el('strong', result, 'cp-result');
    headline.setAttribute('role', 'status');
    const splits = el('div', null, 'cp-splits');
    for (const name of ['entry', 'apex', 'exit']) {
      const cell = el('div', name);
      cell.append(el('strong', run.speeds[name] == null ? '—' : `${run.speeds[name]} km/h`));
      splits.append(cell);
    }
    const retry = button('Retry', () => this.retry(), 'cp-primary');
    const actions = el('footer');
    actions.append(retry, button('Choose corner', () => this.open()));
    card.append(headline, splits, el('p', corner.note), actions);
    retry.focus();
  }

  leave() {
    this.panel.classList.add('hidden');
    this.hud.classList.add('hidden');
    if (!this.active) return;
    this.active = false;
    this.game.stageEl.classList.remove('cp-driving');
    this.game.ai.setVisible(this.aiVisible);
    this.run = null;
  }

  home() {
    const g = this.game;
    this.leave();
    if (g.started) {
      g.exitToMainMenu();
      g._syncTimingAfterJump(g.physics.trackS);
    }
    g.mainMenu.setView('home');
    document.getElementById('title-overlay').classList.remove('hidden');
    this.launch?.focus();
  }
}
