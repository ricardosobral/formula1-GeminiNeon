import './boardInspector.css';
import { analyse, atDistance } from './lapLab.js';
import { unflattenLapTrace } from '../services/profileStore.js';
import { loadTrackDefinition } from '../track/trackRegistry.js';

const COMPOUND_LABEL = {
  soft: 'Soft',
  medium: 'Medium',
  hard: 'Hard',
  intermediate: 'Intermediate',
  wet: 'Full Wet',
};

const WEATHER_LABEL = {
  sunny: 'Dry (Sunny)',
  overcast: 'Dry (Overcast)',
  sunset: 'Dry (Sunset)',
  lightRain: 'Light Rain',
  rain: 'Rain',
  heavyRain: 'Heavy Rain',
};

const WEATHER_TO_LAB_COND = {
  lightRain: 'Light rain',
  rain: 'Rain',
  heavyRain: 'Heavy rain',
};

const TC_LABEL = ['Off', 'Medium', 'Full'];
const ABS_LABEL = ['Off', 'On'];

function fmtLap(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '–';
  const m = Math.floor(sec / 60);
  return `${m}:${(sec - m * 60).toFixed(3).padStart(6, '0')}`;
}

function fmtSec(sec) {
  return Number.isFinite(sec) && sec > 0 ? `${sec.toFixed(3)}s` : '–';
}

function fmtDelta(sec) {
  if (!Number.isFinite(sec)) return '—';
  return `${sec > 0 ? '+' : ''}${sec.toFixed(3)}s`;
}

function ms(n) {
  return Math.round(n * 1000) / 1000;
}

function readOwnPb(trackId, mode) {
  try {
    const key = trackId === 'interlagos' ? `interlagos_pb_${mode}_v1` : `f1_pb_${trackId}_${mode}_v1`;
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
}

function readOwnLabBest(trackId, mode, weather) {
  const cond = WEATHER_TO_LAB_COND[weather] || 'Dry';
  const keys = [
    `f1_laplab_v1_${trackId}_${mode}_${cond}`,
    cond !== 'Dry' ? `f1_laplab_v1_${trackId}_${mode}_Dry` : null,
  ].filter(Boolean);
  for (const key of keys) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw || raw.length > 160000) continue;
      const parsed = JSON.parse(raw);
      const lap = parsed?.best === 'last' ? parsed.last : parsed?.best;
      if (Array.isArray(lap?.points) && lap.points.length >= 2) return lap;
    } catch {
      // ignore unreadable local Lap Lab entry
    }
  }
  return null;
}

function driverLabel(row) {
  const code = row.driverCode || 'DRV';
  const first = String(row.driverName || '').trim().split(/\s+/)[0].replace(/[^\p{L}'-]/gu, '').slice(0, 18);
  if (first.length < 2 || /^(driver|you)$/i.test(first) || first.toUpperCase() === code) return code;
  return `${code} · ${first[0].toUpperCase() + first.slice(1)}`;
}

export class BoardInspector {
  constructor(app) {
    this.app = app;
    this.dialog = null;
    this._currentRow = null;
    this._lap = null;
    this._ref = null;
    this._trackDef = null;
    this._ask = 0;
    if (typeof document !== 'undefined') this._mount();
  }

  _mount() {
    const dlg = document.createElement('dialog');
    dlg.className = 'board-inspector';
    dlg.setAttribute('closedby', 'any');
    dlg.setAttribute('aria-labelledby', 'bi-title');
    dlg.innerHTML = `
      <header class="bi-head">
        <span class="bi-rank mono">P1</span>
        <div class="bi-title-wrap">
          <h2 id="bi-title">DRIVER</h2>
          <div class="bi-sub"></div>
        </div>
        <div class="bi-head-lap">
          <div class="bi-head-time mono">–</div>
          <div class="bi-head-delta mono"></div>
        </div>
        <button type="button" class="bi-close">BACK</button>
      </header>
      <div class="bi-scroll">
        <div class="bi-top-grid">
          <section class="bi-card" aria-label="Sector times">
            <div class="bi-card-head">
              <h3>Sector Splits</h3>
              <span class="bi-sec-ref mono" style="font-size:11px;color:#aeb7c9"></span>
            </div>
            <div class="bi-sectors-strip"></div>
          </section>
          <section class="bi-card" aria-label="Car setup">
            <div class="bi-card-head">
              <h3>Car Setup</h3>
              <button type="button" class="bi-apply" hidden>Apply this setup</button>
            </div>
            <div class="bi-setup-grid"></div>
            <p class="bi-empty-note bi-setup-empty" hidden>Car setup wasn't recorded on this older lap. New personal bests posted to the board include full setup &amp; telemetry.</p>
          </section>
        </div>

        <section class="bi-card" aria-label="Lap telemetry">
          <div class="bi-card-head">
            <h3>Lap Lab Telemetry</h3>
            <span class="bi-lab-status mono" style="font-size:11px;color:#aeb7c9"></span>
          </div>
          <p class="bi-empty-note bi-lab-empty" hidden>Lap telemetry trace wasn't recorded on this older lap. New personal bests posted to the board include full speed, throttle, brake, gear, and corner analysis.</p>
          <div class="bi-lab-body" hidden>
            <div class="bi-trace">
              <figure>
                <figcaption>Speed · km/h <span>– – Your PB</span><b></b></figcaption>
                <svg viewBox="0 0 1000 240" preserveAspectRatio="none" aria-hidden="true"></svg>
                <input type="range" min="0" step="1" aria-label="Telemetry distance">
              </figure>
              <table aria-label="Telemetry at cursor">
                <thead>
                  <tr>
                    <th scope="col">Distance</th>
                    <th scope="col">km/h</th>
                    <th scope="col">Gear</th>
                    <th scope="col">Throttle</th>
                    <th scope="col">Brake</th>
                    <th scope="col">Δ vs You</th>
                  </tr>
                </thead>
                <tbody>
                  <tr><th scope="row"></th><td></td><td></td><td></td><td></td><td></td></tr>
                  <tr><th scope="row">Your PB</th><td></td><td></td><td></td><td></td><td></td></tr>
                </tbody>
              </table>
            </div>
            <aside class="bi-aside" aria-label="Corner breakdown">
              <button type="button" class="bi-tip"></button>
              <h4>CORNERS <span>Exit km/h / Δ</span></h4>
              <div class="bi-corners"></div>
            </aside>
          </div>
        </section>
      </div>
    `;
    document.body.append(dlg);
    this.dialog = dlg;
    this.$ = (sel) => dlg.querySelector(sel);

    this.$('.bi-close').addEventListener('click', () => dlg.close());
    this.$('.bi-apply').addEventListener('click', () => {
      if (!this._currentRow?.setup) return;
      this.app?.applyLeaderboardSetup?.(this._currentRow.setup);
      const btn = this.$('.bi-apply');
      btn.textContent = 'Applied ✓';
      setTimeout(() => { btn.textContent = 'Apply this setup'; }, 1600);
    });

    // Safari fallback for <dialog closedby="any"> light-dismiss
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      dlg.addEventListener('click', (event) => {
        if (event.target !== dlg) return;
        const rect = dlg.getBoundingClientRect();
        const inside = (
          rect.top <= event.clientY &&
          event.clientY <= rect.top + rect.height &&
          rect.left <= event.clientX &&
          event.clientX <= rect.left + rect.width
        );
        if (!inside) dlg.close();
      });
    }

    const range = this.range = this.$('input[type="range"]');
    range.addEventListener('input', () => this._cursor(+range.value));
    const svg = this.$('.bi-trace svg');
    const scrub = (e) => {
      const matrix = svg.getScreenCTM();
      if (!matrix) return;
      const x = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse()).x;
      this._cursor(Math.round((x / 1000) * Number(range.max)));
    };
    svg.onpointerdown = (e) => { svg.setPointerCapture(e.pointerId); range.focus(); scrub(e); };
    svg.onpointermove = (e) => { if (svg.hasPointerCapture(e.pointerId)) scrub(e); };
  }

  async open(row, { track, mode, rank }) {
    if (!this.dialog || !row || !track) return;
    const ask = ++this._ask;
    this._currentRow = row;
    this._lap = null;
    this._ref = null;

    const modeLabel = mode === 'pro' ? 'Pro Sim' : 'Sim-Fun';
    this.$('.bi-rank').textContent = rank ? `P${rank}` : 'PB';
    this.$('#bi-title').textContent = driverLabel(row);
    const expTxt = Number.isFinite(row.laps) && row.laps > 0 ? ` • ${row.laps} laps exp` : '';
    this.$('.bi-sub').textContent = `${track.shortName} • ${modeLabel}${expTxt}`;
    this.$('.bi-head-time').textContent = fmtLap(row.bestLap);

    const ownPb = readOwnPb(track.id, mode);
    const lapDelta = ownPb && Number.isFinite(ownPb.bestLap) && Number.isFinite(row.bestLap)
      ? row.bestLap - ownPb.bestLap
      : null;
    const deltaEl = this.$('.bi-head-delta');
    if (lapDelta !== null && Math.abs(lapDelta) > 0.0005) {
      deltaEl.textContent = `${fmtDelta(lapDelta)} vs your PB`;
      deltaEl.className = `bi-head-delta mono ${lapDelta < 0 ? 'bi-minus' : 'bi-plus'}`;
    } else if (lapDelta !== null) {
      deltaEl.textContent = 'Matches your PB';
      deltaEl.className = 'bi-head-delta mono';
    } else {
      deltaEl.textContent = '';
      deltaEl.className = 'bi-head-delta mono';
    }

    this._renderSectors(row, ownPb);
    this._renderSetup(row.setup);

    // Show dialog immediately while loading full track corners/sectors definition if needed
    const tracePts = unflattenLapTrace(row.lapTrace);
    this.$('.bi-lab-empty').hidden = Boolean(tracePts);
    this.$('.bi-lab-body').hidden = !tracePts;
    this.$('.bi-lab-status').textContent = tracePts ? 'Loading corners…' : '';
    if (!this.dialog.open) this.dialog.showModal();
    this.$('.bi-scroll').scrollTop = 0;

    if (!tracePts) return;

    const trackDef = this.app?.trackId === track.id && this.app?.track
      ? this.app.track
      : await loadTrackDefinition(track.id).catch(() => null);
    if (ask !== this._ask || !this.dialog.open) return;

    this._trackDef = trackDef;
    this._lap = { points: tracePts, valid: true };
    const ownLab = readOwnLabBest(track.id, mode, row.setup?.weather);
    this._ref = ownLab && ownLab.points !== tracePts ? ownLab : null;
    this.$('.bi-lab-status').textContent = this._ref ? 'Comparing vs your PB trace' : 'Driver telemetry trace';
    this._drawTrace();
  }

  _renderSectors(row, ownPb) {
    const strip = this.$('.bi-sectors-strip');
    const sectors = Array.isArray(row.bestSectors) ? row.bestSectors : [null, null, null];
    const ownSec = Array.isArray(ownPb?.bestSectors) ? ownPb.bestSectors : [];
    this.$('.bi-sec-ref').textContent = ownSec.some((v) => Number.isFinite(v)) ? 'vs your PB' : '';

    strip.replaceChildren(...[0, 1, 2].map((i) => {
      const val = sectors[i];
      const own = ownSec[i];
      const box = document.createElement('div');
      box.className = 'bi-sec-box';
      const lbl = document.createElement('span');
      lbl.textContent = `SECTOR ${i + 1}`;
      const main = document.createElement('strong');
      main.className = 'mono';
      main.textContent = fmtSec(val);
      const sub = document.createElement('small');
      sub.className = 'mono';
      if (Number.isFinite(val) && Number.isFinite(own)) {
        const d = val - own;
        sub.textContent = fmtDelta(d);
        sub.classList.add(d < 0 ? 'bi-minus' : d > 0 ? 'bi-plus' : '');
      } else {
        sub.textContent = '—';
      }
      box.append(lbl, main, sub);
      return box;
    }));
  }

  _renderSetup(setup) {
    const grid = this.$('.bi-setup-grid');
    const empty = this.$('.bi-setup-empty');
    const applyBtn = this.$('.bi-apply');
    const hasSetup = setup && typeof setup === 'object' && Object.keys(setup).length > 0;
    grid.hidden = !hasSetup;
    empty.hidden = hasSetup;
    applyBtn.hidden = !hasSetup;
    applyBtn.textContent = 'Apply this setup';
    if (!hasSetup) {
      grid.replaceChildren();
      return;
    }

    const items = [];
    if (setup.compound) items.push({ label: 'Tyres', value: COMPOUND_LABEL[setup.compound] || setup.compound, cls: `comp-${setup.compound}` });
    if (Number.isFinite(setup.frontWingPct)) items.push({ label: 'Front Wing', value: `${setup.frontWingPct}%` });
    if (Number.isFinite(setup.brakeBiasPct)) items.push({ label: 'Brake Bias', value: `${setup.brakeBiasPct}%` });
    if (Number.isFinite(setup.arbFrontPct)) items.push({ label: 'Front ARB', value: `${setup.arbFrontPct}%` });
    if (Number.isFinite(setup.diffLockPct)) items.push({ label: 'Diff Lock', value: `${setup.diffLockPct}%` });
    if (Number.isFinite(setup.tcLevel)) items.push({ label: 'Traction Ctrl', value: TC_LABEL[setup.tcLevel] ?? String(setup.tcLevel) });
    if (Number.isFinite(setup.absLevel)) items.push({ label: 'ABS', value: ABS_LABEL[setup.absLevel] ?? String(setup.absLevel) });
    if (setup.gearbox) items.push({ label: 'Gearbox', value: setup.gearbox === 'manual' ? 'Manual' : 'Hybrid Auto' });
    if (setup.weather) items.push({ label: 'Conditions', value: WEATHER_LABEL[setup.weather] || setup.weather });

    grid.replaceChildren(...items.map((it) => {
      const el = document.createElement('div');
      el.className = `bi-setup-item${it.cls ? ` ${it.cls}` : ''}`;
      const k = document.createElement('span');
      k.textContent = it.label;
      const v = document.createElement('strong');
      v.className = 'mono';
      v.textContent = it.value;
      el.append(k, v);
      return el;
    }));
  }

  _drawTrace() {
    const lap = this._lap;
    const ref = this._ref;
    const trackDef = this._trackDef;
    if (!lap?.points?.length) return;

    const a = lap.points;
    const start = a[0][0];
    const endS = a.at(-1)[0];
    const width = Math.max(1, endS - start);
    const x = (s) => (1000 * (s - start) / width).toFixed(2);
    const peak = Math.max(...a.map((p) => p[2]));
    const speedMax = Math.max(50, peak, ...(ref?.points?.map((p) => p[2]) || []));
    const line = (points, cls, y) => `<polyline class="${cls}" points="${points.map((p) => `${x(p[0])},${y(p).toFixed(2)}`).join(' ')}"/>`;
    const speedY = (p) => 152 - (144 * p[2]) / speedMax;

    const analysis = trackDef?.sectors && trackDef?.corners
      ? analyse(trackDef, lap, ref)
      : { sectors: [], corners: [], loss: null };

    this.$('.bi-trace svg').innerHTML =
      analysis.sectors.map((s) => `<path d="M${x(s.to)} 0v240"/>`).join('') +
      (ref ? line(ref.points, 'lab-ghost', speedY) : '') +
      line(a, 'lab-speed', speedY) +
      line(a, 'lab-gas', (p) => 232 - 0.6 * p[3]) +
      line(a, 'lab-brake', (p) => 232 - 0.6 * p[4]) +
      '<line y2="240"/>';

    this.$('.bi-trace figcaption span').hidden = !ref;
    this.$('.bi-trace tbody tr:last-child').hidden = !ref;
    this.range.max = String(Math.ceil(width));

    const jump = (s) => {
      this._cursor(Math.round(s - start));
      this.range.focus();
    };

    const tip = this.$('.bi-tip');
    // Find where this racer gains the most time vs your PB (most negative delta), or peak speed if no ref
    const biggestGain = ref
      ? analysis.corners.filter((c) => c.delta !== null && c.delta < 0).sort((x1, x2) => x1.delta - x2.delta)[0] ?? null
      : null;
    if (biggestGain) {
      tip.disabled = false;
      tip.textContent = `Biggest gain vs you · ${biggestGain.name}  ${fmtDelta(biggestGain.delta)}  ›  Exit ${biggestGain.exit} vs ${biggestGain.refExit} km/h`;
      tip.onclick = () => jump(biggestGain.target);
    } else if (ref && analysis.loss) {
      tip.disabled = false;
      tip.textContent = `You're quicker in · ${analysis.loss.name}  ${fmtDelta(analysis.loss.delta)}  ›  Exit ${analysis.loss.exit} vs ${analysis.loss.refExit} km/h`;
      tip.onclick = () => jump(analysis.loss.target);
    } else {
      tip.disabled = true;
      tip.textContent = ref
        ? `Peak ${peak} km/h · Scrub the chart or pick a corner to compare.`
        : `Peak ${peak} km/h · Complete a lap on this track to overlay your own PB trace.`;
      tip.onclick = null;
    }

    const cornersEl = this.$('.bi-corners');
    if (analysis.corners.length) {
      cornersEl.replaceChildren(...analysis.corners.map((item) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        const name = document.createElement('span');
        const value = document.createElement('span');
        const delta = document.createElement('b');
        name.textContent = item.name;
        value.textContent = `${item.exit}`;
        delta.textContent = fmtDelta(item.delta);
        if (item.delta !== null) delta.className = item.delta < 0 ? 'bi-minus' : item.delta > 0 ? 'bi-plus' : '';
        btn.append(name, value, delta);
        btn.onclick = () => jump(item.target);
        return btn;
      }));
    } else {
      cornersEl.textContent = 'No corner markers available.';
    }

    const initial = biggestGain ? Math.round(biggestGain.target - start) : Math.round(width * 0.5);
    this._cursor(initial);
  }

  _cursor(offset) {
    const lap = this._lap;
    const ref = this._ref;
    if (!lap?.points?.length) return;
    const clamped = Math.max(0, Math.min(Number(this.range.max), offset));
    this.range.value = String(clamped);
    const start = lap.points[0];
    const endS = lap.points.at(-1)[0];
    const s = Math.min(endS, start[0] + clamped);
    const p = atDistance(lap, s);
    if (!p) return;
    const q = ref ? atDistance(ref, s) : null;
    const qStart = ref ? atDistance(ref, start[0]) : null;
    const delta = q && qStart ? ms(p[1] - start[1] - (q[1] - qStart[1])) : null;
    const x = (1000 * (s - start[0])) / Math.max(1, endS - start[0]);
    const marker = this.$('.bi-trace svg line');
    marker.setAttribute('x1', String(x));
    marker.setAttribute('x2', String(x));
    const corner = this._trackDef?.corners?.find((c) => s >= c.start && s <= c.end);
    this.$('.bi-trace figcaption b').textContent = corner ? `${corner.id} ${corner.name}` : `${Math.round(s)} m`;

    const values = (pt) => [pt[2], pt[5] < 0 ? 'R' : pt[5] || 'N', `${pt[3]}%`, `${pt[4]}%`];
    const [rowEl, refEl] = this.dialog.querySelectorAll('.bi-trace tbody tr');
    const cells = [`${Math.round(s)} m`, ...values(p), fmtDelta(delta)];
    cells.forEach((v, i) => { rowEl.cells[i].textContent = String(v); });
    if (q) values(q).forEach((v, i) => { refEl.cells[i + 1].textContent = String(v); });
  }
}
