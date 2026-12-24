// Distance-ordered samples: metres, seconds, km/h, throttle %, brake %, gear.
// Keep the clock from lap timing, not wall time or a second dt accumulator.
const STEP = 6;
const MAX_GAP = 32;
const end = lap => lap.points.at(-1);
const ms = n => Math.round(n * 1000) / 1000;
const gap = n => n == null ? '—' : `${n > 0 ? '+' : ''}${n.toFixed(3)}s`;
const clock = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(3).padStart(6, '0')}`;
const pct = n => Math.round(Math.max(0, Math.min(1, n)) * 100);

function sample(p, s, t) {
  return [s, ms(t), Math.round(p.speedKmh), pct(p.throttle), pct(p.brake), p.gear];
}

function complete(lap, length) {
  const a = lap?.points;
  return typeof lap?.valid === 'boolean' && Array.isArray(a) && a.length >= 2 && a.length <= 1600 &&
    a[0]?.[0] === 0 && a[0][1] === 0 && a.at(-1)?.[0] === length &&
    a.every((p, i) => Array.isArray(p) && p.length === 6 && p.every(Number.isFinite) &&
      p[1] < 86400 && Math.abs(p[2]) < 600 && p[3] >= 0 && p[3] <= 100 &&
      p[4] >= 0 && p[4] <= 100 && Number.isInteger(p[5]) && p[5] >= -1 && p[5] <= 8 &&
      (!i || (p[0] > a[i-1][0] && p[0] - a[i-1][0] <= MAX_GAP && p[1] > a[i-1][1])));
}

// Interpolate only inside measured coverage. Gears are discrete.
export function atDistance(lap, s) {
  const a = lap?.points;
  if (!a?.length || s < a[0][0] || s > a.at(-1)[0]) return null;
  let l = 0, r = a.length - 1;
  while (r - l > 1) {
    const m = (l + r) >> 1;
    if (a[m][0] <= s) l = m;
    else r = m;
  }
  const x = a[l], y = a[r];
  if (s === x[0]) return x;
  if (s === y[0]) return y;
  const f = (s - x[0]) / (y[0] - x[0]);
  const mix = i => x[i] + (y[i] - x[i]) * f;
  return [s, mix(1), Math.round(mix(2)), Math.round(mix(3)), Math.round(mix(4)), f < .5 ? x[5] : y[5]];
}

export function analyse(track, lap, ref) {
  const start = lap.points[0][0], finish = end(lap)[0];
  const span = (name, from, to, target) => {
    const a = atDistance(lap, from), b = atDistance(lap, to);
    if (!a || !b || to <= from) return null;
    const duration = b[1] - a[1];
    const x = atDistance(ref, from), y = atDistance(ref, to);
    const delta = x && y ? ms(duration - (y[1] - x[1])) : null;
    return { name, from, to, target, duration, delta, exit: b[2], refExit: y?.[2] };
  };
  const sectors = track.sectors.map((sec, i) => {
    const from = Math.max(start, i ? track.sectors[i-1].end : 0);
    const limit = i === track.sectors.length - 1 ? track.totalLength : sec.end;
    const to = Math.min(finish, limit);
    return span(`S${i+1}${to < limit || from > sec.start ? ' · part' : ''}`, from, to, (from+to)/2);
  }).filter(Boolean);
  const corners = track.corners.map(c => span(`${c.id} ${c.name}`, c.start, c.end, c.apex)).filter(Boolean);
  const loss = corners.filter(c => c.delta > 0).sort((a,b) => b.delta - a.delta)[0] ?? null;
  return { sectors, corners, loss };
}

export class LapLab {
  constructor(game) {
    this.game = game;
    this.reset();
    if (typeof document !== 'undefined') this.mount();
  }

  reset() {
    this.current = { points: [], valid: true };
    this.elapsed = 0;
  }

  sync() {
    const { track, physics, trackId } = this.game;
    const mode = physics.setup?.handling === 'pro' ? 'pro' : 'simfun';
    const conditions = {lightRain:'Light rain',rain:'Rain',heavyRain:'Heavy rain'}[this.game._currentWeather] || 'Dry';
    if (this.track === track && this.mode === mode && this.conditions === conditions) return;
    this.conditions = conditions;
    this.reset();
    this.track = track;
    this.mode = mode;
    this.key = `f1_laplab_v1_${trackId}_${mode}_${conditions}`;
    this.best = this.last = this.previous = null;
    try {
      const raw = localStorage.getItem(this.key);
      if (!raw || raw.length > 160000) return;
      const { last, best } = JSON.parse(raw);
      if (complete(last, track.totalLength)) this.last = last;
      if (best === 'last' && this.last?.valid) this.best = this.last;
      else if (best?.valid && complete(best, track.totalLength)) this.best = best;
    } catch { /* Private storage or damaged entry: keep recording in memory. */ }
  }

  // Call immediately after _updateLapTiming, once per driving frame.
  update(dt) {
    this.sync();
    const { physics: p, timing: t } = this.game;
    if (t.lapTime < this.elapsed) this.reset();
    this.elapsed = t.lapTime;
    this.current.valid = t.lapValid;
    if (!(dt > 0 && p.vLong > 0 && p.trackS >= 0 && p.trackS < this.track.totalLength)) return;
    const s = Math.floor(p.trackS * 100) / 100;
    if (!this.current.points.length && s === 0 && t.lapTime <= dt) {
      this.current.points.push(sample(p, 0, 0));
      return;
    }
    const prev = end(this.current);
    if (prev && s < prev[0] + STEP) return;
    if (prev && s - prev[0] > MAX_GAP) this.current = { points: [], valid: t.lapValid };
    this.current.points.push(sample(p, s, t.lapTime));
  }

  // Call for EVERY forward crossing before timing mutates lapValid.
  onLine(time, counted, valid) {
    this.sync();
    const lap = this.current, length = this.track.totalLength;
    const p = this.game.physics;
    this.reset();
    this.current.points.push(sample(p, 0, 0));
    if (!counted || !lap.points.length) return;
    lap.valid = valid;
    // Millisecond rounding can place the last frame on the finish timestamp.
    if (end(lap)[1] === ms(time)) lap.points.pop();
    lap.points.push(sample(p, length, time));
    if (!complete(lap, length)) return;
    this.previous = this.last;
    this.last = lap;
    if (valid && (!this.best || end(lap)[1] < end(this.best)[1])) {
      this.previous = this.best || this.previous;
      this.best = lap;
    }
    try {
      const data = JSON.stringify({ last: lap, best: this.best === lap ? 'last' : this.best });
      if (data.length <= 160000) localStorage.setItem(this.key, data);
    } catch { /* Storage denied or full: never disrupt a drive. */ }
  }

  mount() {
    const panel = this.panel = document.createElement('section');
    panel.className = 'exp-panel lap-lab hidden';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', 'lab-title');
    panel.innerHTML = `<header><h2 id="lab-title">LAP LAB</h2><span class="lab-track"></span><button type="button">BACK</button></header>
      <p class="lab-empty">Drive a few metres, then pause to inspect your first trace.</p>
      <div class="lab-body"><div class="lab-trace">
        <div class="lab-choices"><label>TRACE <select></select></label><label>VS <select></select></label></div>
        <figure><figcaption>Speed · km/h <span>– – Reference</span><b></b></figcaption>
        <svg viewBox="0 0 1000 240" preserveAspectRatio="none" aria-hidden="true"></svg>
        <input type="range" min="0" step="1" aria-label="Telemetry distance"></figure>
        <table aria-label="Telemetry at cursor"><thead><tr><th scope="col">Distance</th><th scope="col">km/h</th><th scope="col">Gear</th><th scope="col">Throttle</th><th scope="col">Brake</th><th scope="col">Δ time</th></tr></thead>
        <tbody><tr><th scope="row"></th><td></td><td></td><td></td><td></td><td></td></tr>
        <tr><th scope="row">Ref</th><td></td><td></td><td></td><td></td><td></td></tr></tbody></table>
        <p class="lab-note">Drag or use arrow keys · Δ from trace start · + slower / − faster</p>
      </div><aside aria-label="Section analysis"><button type="button" class="lab-tip"></button>
        <h3>SECTORS <span>Time / Δ</span></h3><div class="lab-sectors"></div>
        <h3>CORNERS <span>Exit km/h / Δ</span></h3><div class="lab-corners"></div>
      </aside></div>`;
    this.game.stageEl.append(panel);
    const $ = this.$ = selector => panel.querySelector(selector);
    const [trace, ref] = panel.querySelectorAll('select');
    this.trace = trace;
    this.ref = ref;
    trace.onchange = () => this.choose();
    ref.onchange = () => this.draw();
    const range = this.range = $('input');
    range.oninput = () => this.cursor(+range.value);
    const svg = $('svg');
    const scrub = e => {
      const matrix = svg.getScreenCTM();
      if (!matrix) return;
      const x = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse()).x;
      this.cursor(Math.round(x / 1000 * Number(range.max)));
    };
    svg.onpointerdown = e => { svg.setPointerCapture(e.pointerId); range.focus(); scrub(e); };
    svg.onpointermove = e => { if (svg.hasPointerCapture(e.pointerId)) scrub(e); };
    $('header button').onclick = () => this.close();
    for (const id of ['btn-lap-lab', 'btn-res-lab']) {
      document.getElementById(id)?.addEventListener('click', e => this.open(e.currentTarget));
    }
    document.addEventListener('keydown', e => {
      if (panel.classList.contains('hidden')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.close();
      }
    });
  }

  close() {
    this.panel.classList.add('hidden');
    for (const el of this.background) el.inert = false;
    this.trigger?.focus();
  }

  open(trigger = document.activeElement) {
    if (!this.panel.classList.contains('hidden')) return;
    this.sync();
    this.trigger = trigger;
    this.background = [...this.game.stageEl.children].filter(el => el !== this.panel && !el.inert);
    for (const el of this.background) el.inert = true;
    this.panel.classList.remove('hidden');
    this.$('.lab-track').textContent = `${this.track.name} / ${this.mode === 'pro' ? 'Pro Sim' : 'Sim-Fun'} / ${this.conditions}`;
    const partial = this.current.points.length > 1 ? { ...this.current, points: this.current.points.slice() } : null;
    this.references = [...new Set([this.best, this.last, this.previous].filter(Boolean))];
    this.laps = [...new Set([partial, this.last, this.best, this.previous].filter(Boolean))];
    this.labels = this.laps.map(lap => {
      const name = lap === partial ? 'Partial' : lap === this.last ? (lap === this.best ? 'Last • best' : 'Last') : lap === this.best ? 'Best' : 'Previous';
      return `${name} ${clock(end(lap)[1])}${lap.valid ? '' : ' × invalid'}`;
    });
    this.$('.lab-body').hidden = !this.laps.length;
    this.$('.lab-empty').hidden = !!this.laps.length;
    this.trace.replaceChildren(...this.labels.map((label,i) => new Option(label, i)));
    if (this.laps.length) {
      this.trace.selectedIndex = this.last && (trigger?.id === 'btn-res-lab' || (partial && end(partial)[0] < 60)) ? this.laps.indexOf(this.last) : 0;
      this.choose();
    }
    this.$('.lab-trace').scrollTop = 0;
    this.$('.lab-body').scrollTop = 0;
    this.$('header button').focus();
  }

  choose() {
    const lap = this.laps[this.trace.value];
    const others = this.references.filter(l => l !== lap);
    this.ref.replaceChildren(...others.map(l => {
      const i = this.laps.indexOf(l);
      return new Option(this.labels[i], i);
    }), new Option('No reference', '-1'));
    this.ref.disabled = !others.length;
    this.draw();
  }

  draw() {
    const lap = this.laps[this.trace.value], ref = this.laps[this.ref.value];
    const { sectors, corners, loss } = analyse(this.track, lap, ref);
    const a = lap.points, start = a[0][0], width = end(lap)[0] - start;
    const x = s => (1000 * (s-start) / width).toFixed(2);
    const peak = Math.max(...a.map(p => p[2]));
    const speedMax = Math.max(50, peak, ...(ref?.points.map(p => p[2]) || []));
    const line = (points, cls, y) => `<polyline class="${cls}" points="${points.map(p => `${x(p[0])},${y(p).toFixed(2)}`).join(' ')}"/>`;
    const speedY = p => 152 - 144 * p[2] / speedMax;
    this.$('svg').innerHTML = sectors.map(s => `<path d="M${x(s.to)} 0v240"/>`).join('') +
      (ref ? line(ref.points, 'lab-ghost', speedY) : '') + line(a, 'lab-speed', speedY) +
      line(a, 'lab-gas', p => 232 - .6*p[3]) + line(a, 'lab-brake', p => 232 - .6*p[4]) + '<line y2="240"/>';
    this.$('figcaption span').hidden = !ref;
    this.$('tbody tr:last-child').hidden = !ref;
    this.range.max = Math.ceil(width);
    const jump = s => { this.cursor(Math.round(s - start)); this.range.focus(); };
    const tip = this.$('.lab-tip');
    tip.disabled = !loss;
    tip.textContent = loss ? `Largest corner loss · ${loss.name}  ${gap(loss.delta)}  ›  Exit ${loss.exit} vs ${loss.refExit} km/h` :
      !ref ? `Peak ${peak} km/h · Record another full lap to compare.` :
      corners.length ? 'No time lost in measured corners.' : 'Complete a corner to compare its entry and exit.';
    tip.onclick = loss ? () => jump(loss.target) : null;
    const rows = (selector, data, isCorner) => {
      this.$(selector).replaceChildren(...data.map(item => {
        const btn = document.createElement('button');
        btn.type = 'button';
        const name = document.createElement('span'), value = document.createElement('span'), delta = document.createElement('b');
        name.textContent = item.name;
        value.textContent = isCorner ? item.exit : `${item.duration.toFixed(3)}s`;
        delta.textContent = gap(item.delta);
        delta.className = item.delta > 0 ? 'lab-plus' : item.delta < 0 ? 'lab-minus' : '';
        btn.append(name, value, delta);
        btn.onclick = () => jump(item.target);
        return btn;
      }));
    };
    rows('.lab-sectors', sectors, false);
    rows('.lab-corners', corners, true);
    if (!corners.length) this.$('.lab-corners').textContent = 'No complete corners yet.';
    this.$('aside').scrollTop = 0;
    this.cursor(loss ? Math.round(loss.target-start) : +this.range.max);
  }

  cursor(offset) {
    const lap = this.laps[this.trace.value], ref = this.laps[this.ref.value];
    this.range.value = offset;
    const start = lap.points[0], s = Math.min(end(lap)[0], start[0] + Number(this.range.value));
    const p = atDistance(lap, s), q = atDistance(ref, s);
    const delta = q ? ms(p[1] - start[1] - (q[1] - atDistance(ref, start[0])[1])) : null;
    const x = 1000 * (s - start[0]) / (end(lap)[0] - start[0]);
    const marker = this.$('svg line');
    marker.setAttribute('x1', x);
    marker.setAttribute('x2', x);
    const corner = this.track.corners.find(c => s >= c.start && s <= c.end);
    this.$('figcaption b').textContent = corner ? `${corner.id} ${corner.name}` : `${Math.round(s)} m`;
    const values = point => [point[2], point[5] < 0 ? 'R' : point[5] || 'N', `${point[3]}%`, `${point[4]}%`];
    const [row, reference] = this.panel.querySelectorAll('tbody tr');
    const cells = [`${Math.round(s)} m`, ...values(p), gap(delta)];
    cells.forEach((v,i) => row.cells[i].textContent = v);
    if (q) values(q).forEach((v,i) => reference.cells[i+1].textContent = v);
    this.range.setAttribute('aria-valuetext', `${cells[0]}, ${p[2]} km/h, gear ${cells[2]}, throttle ${cells[3]}, brake ${cells[4]}${q ? `, delta ${cells[5]}` : ''}`);
  }
}
