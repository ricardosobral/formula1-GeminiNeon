// Game-style main menu controller: circuit carousel (3 visible, rotates through all),
// session mode cards (Just Drive / Race / Full weekend), step-2 session setup, and the in-session pause menu.
// All game state still lives in the app; this module only drives the menu views and calls existing app hooks.
import { FastestLaps } from './fastestLaps.js';
import { BoardInspector } from './boardInspector.js';
import { TRACK_CATALOG, loadTrackDefinition } from '../track/trackRegistry.js';

const MENU_PREF_KEY = 'f1_gn_menu_v1';
const COMMIT_DELAY_MS = 220; // rotate freely, only rebuild the 3D world once the carousel settles

function fmtLap(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return null;
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}

/** Length, turns, direction and height difference of a circuit, for under its name. */
export function circuitLine(t) {
  const dir = t.direction === 'CW' ? 'Clockwise' : 'Anticlockwise';
  // These roads are drawn from OpenStreetMap, whose licence asks for a credit where players can see it
  const credit = ['monaco', 'monza', 'silverstone', 'spa'].includes(t.id) ? ' • Road © OpenStreetMap contributors' : '';
  return `${t.lengthKm} • ${t.turns} turns • ${dir} • ${t.elevationDeltaM} m elevation${credit}`;
}

export class MainMenu {
  constructor(app) {
    this.app = app;
    this.root = document.getElementById('title-overlay');
    this.stage = document.getElementById('gm-car-stage');
    this.dots = document.getElementById('gm-car-dots');
    this.tracks = TRACK_CATALOG.filter((t) => !t.comingSoon);
    this.index = Math.max(0, this.tracks.findIndex((t) => t.id === app.trackId));
    this.view = 'home';
    this.mode = 'race';
    this.driveSub = 'trackday';
    this._commitTimer = null;
    this._cards = [];
    try {
      const saved = JSON.parse(localStorage.getItem(MENU_PREF_KEY) || '{}');
      if (saved.driveSub === 'timetrial' || saved.driveSub === 'trackday') this.driveSub = saved.driveSub;
    } catch {
      // ignore corrupt menu prefs
    }
    if (!this.root || !this.stage) return;
    this.inspector = new BoardInspector(app);
    this.board = new FastestLaps(document.getElementById('gm-board'), {
      tracks: this.tracks,
      handling: () => (app.physics?.setup?.handling === 'pro' ? 'pro' : 'simfun'),
      pickTrack: (i) => this.goTo(i),
      onInspect: (row, meta) => this.inspector.open(row, meta),
    });
    this._buildCarousel();
    this._bind();
    this._layoutCarousel();
    this.onSessionChanged(app.sessionMode || 'race');
    this._refreshTexts();
    // Draw the circuit outlines once the first frames are out of the way (track chunks are small and cached)
    setTimeout(() => this._loadOutlines(), 900);
  }

  // ---------- carousel ----------
  _buildCarousel() {
    this.stage.innerHTML = '';
    this.dots.innerHTML = '';
    this._cards = this.tracks.map((t, i) => {
      const card = document.createElement('button');
      card.className = 'gm-card';
      card.dataset.track = t.id;
      card.setAttribute('aria-label', `${t.shortName}, ${t.gpName}`);
      card.innerHTML =
        `<svg class="gm-card-map" viewBox="0 0 100 56" aria-hidden="true"><path d=""/></svg>` +
        `<span class="gm-card-foot"><span class="gm-card-flag">${t.flag}</span>` +
        `<span class="gm-card-name">${t.shortName}</span>` +
        `<span class="gm-card-pb mono" data-pb></span></span>` +
        `<span class="gm-card-loading mono">LOADING</span>`;
      card.addEventListener('click', () => {
        if (i === this.index) return;
        this.goTo(i);
      });
      this.stage.appendChild(card);

      const dot = document.createElement('button');
      dot.className = 'gm-dot';
      dot.setAttribute('aria-label', t.shortName);
      dot.addEventListener('click', () => this.goTo(i));
      this.dots.appendChild(dot);
      return card;
    });
  }

  _layoutCarousel() {
    const n = this.tracks.length;
    this._cards.forEach((card, i) => {
      let off = i - this.index;
      if (off > n / 2) off -= n;
      if (off < -n / 2) off += n;
      const pos = off === 0 ? 'center' : off === -1 ? 'left' : off === 1 ? 'right' : off < 0 ? 'far-left' : 'far-right';
      card.dataset.pos = pos;
      card.tabIndex = pos === 'center' || pos === 'left' || pos === 'right' ? 0 : -1;
    });
    [...this.dots.children].forEach((d, i) => d.classList.toggle('active', i === this.index));
    this.board.showTrack(this.index);
    this._refreshPbChips();
  }

  rotate(delta) {
    const n = this.tracks.length;
    this.goTo((this.index + delta + n) % n);
  }

  goTo(i) {
    if (i === this.index || this.app.started) return;
    this.index = i;
    this._layoutCarousel();
    this._refreshTexts();
    this._setLoading(this.tracks[i].id !== this.app.trackId);
    this._showTitle(this.tracks[i]);
    clearTimeout(this._commitTimer);
    this._commitTimer = setTimeout(() => this._commitTrack(), COMMIT_DELAY_MS);
  }

  /** The big title follows the carousel at once; the circuit itself takes a moment longer. */
  async _showTitle(t) {
    const set = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };
    const hero = document.getElementById('title-main')?.parentElement;
    document.title = `${t.shortName} F1 — ${t.gpName} Driving Simulator`;
    set('title-main', t.shortName);
    set('title-sub', circuitLine(t));
    hero?.getAnimations().forEach((a) => a.cancel());
    hero?.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'ease-out' });
    const def = await loadTrackDefinition(t.id).catch(() => null);
    if (def && this.tracks[this.index] === t) set('title-eyebrow', `${def.name.toUpperCase()} • ${def.location}`);
  }

  _commitTrack() {
    const want = this.tracks[this.index]?.id;
    if (!want || (want === this.app.trackId && !this.app._switchingTrack)) {
      this._setLoading(false);
      return;
    }
    this.app.selectTrack(want, { silent: true });
  }

  _setLoading(on) {
    this.root.classList.toggle('gm-loading', Boolean(on));
    this.refreshDriveLabel();
  }

  /** Called by the app whenever the active circuit (and its chrome) changed. */
  onTrackChanged(trackId) {
    const want = this.tracks[this.index]?.id;
    if (want && want !== trackId && !this.app.started && this.root.classList.contains('gm-loading')) {
      // user rotated on while a circuit was still loading -> load the one they settled on
      clearTimeout(this._commitTimer);
      this._commitTimer = setTimeout(() => this._commitTrack(), 60);
    } else {
      const idx = this.tracks.findIndex((t) => t.id === trackId);
      if (idx >= 0) this.index = idx;
      this._setLoading(false);
      this._layoutCarousel();
    }
    this._refreshTexts();
  }

  _refreshPbChips() {
    const mode = this.app.physics?.setup?.handling === 'pro' ? 'pro' : 'simfun';
    for (const card of this._cards) {
      const chip = card.querySelector('[data-pb]');
      if (!chip) continue;
      const id = card.dataset.track;
      let txt = '';
      try {
        const key = id === 'interlagos' ? `interlagos_pb_${mode}_v1` : `f1_pb_${id}_${mode}_v1`;
        const d = JSON.parse(localStorage.getItem(key) || 'null');
        const lap = fmtLap(d?.bestLap);
        if (lap) txt = `PB ${lap}`;
      } catch {
        // ignore unreadable PB
      }
      chip.textContent = txt; // only shown when a personal best exists
    }
  }

  async _loadOutlines() {
    for (const card of this._cards) {
      try {
        const def = await loadTrackDefinition(card.dataset.track);
        const pts = def?.samples;
        if (!Array.isArray(pts) || pts.length < 8) continue;
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (const p of pts) {
          if (p[0] < minX) minX = p[0];
          if (p[0] > maxX) maxX = p[0];
          if (p[2] < minZ) minZ = p[2];
          if (p[2] > maxZ) maxZ = p[2];
        }
        const pad = 5;
        const sc = Math.min((100 - pad * 2) / Math.max(1, maxX - minX), (56 - pad * 2) / Math.max(1, maxZ - minZ));
        const ox = (100 - (maxX - minX) * sc) / 2;
        const oz = (56 - (maxZ - minZ) * sc) / 2;
        const step = Math.max(1, Math.floor(pts.length / 220));
        let d = '';
        for (let i = 0; i < pts.length; i += step) {
          const x = (ox + (pts[i][0] - minX) * sc).toFixed(1);
          const y = (oz + (pts[i][2] - minZ) * sc).toFixed(1);
          d += `${i === 0 ? 'M' : 'L'}${x} ${y}`;
        }
        card.querySelector('.gm-card-map path')?.setAttribute('d', `${d}Z`);
      } catch {
        // outline is decorative; skip on failure
      }
    }
  }

  // ---------- views ----------
  setView(view) {
    this.view = view;
    this.root.dataset.view = view;
    if (view !== 'home') this.setControlsOpen(false);
    this.board?.setVisible(view === 'home');
    if (view === 'setup' || view === 'home') {
      requestAnimationFrame(() => this.app._syncQuickStrips?.(true));
    }
  }

  /** Called from the app when the overlay switches between main menu and in-session pause menu. */
  setPaused(isPause) {
    if (isPause) {
      this.setView('pause');
    } else if (this.view === 'pause') {
      this.setView('home');
    }
    this._refreshTexts();
  }

  openMode(mode) {
    if (mode !== 'drive') this.app.quali.choose(mode === 'weekend');
    const session = mode === 'drive' ? this.driveSub : 'race';
    this.app._setSessionUI?.(session);
    this.setView('setup');
    this._refreshTexts();
  }

  /** Keep mode cards / setup panel in sync with the app session (also fired by cloud-synced settings). */
  onSessionChanged(session) {
    this.mode = session !== 'race' ? 'drive' : this.app.quali.chosen ? 'weekend' : 'race';
    if (session === 'trackday' || session === 'timetrial') {
      this.driveSub = session;
      try {
        localStorage.setItem(MENU_PREF_KEY, JSON.stringify({ driveSub: session }));
      } catch {
        // storage unavailable
      }
    }
    if (!this.root) return;
    this.root.dataset.mode = this.mode;
    document.getElementById('mode-drive')?.classList.toggle('active', this.mode === 'drive');
    document.getElementById('mode-race')?.classList.toggle('active', this.mode === 'race');
    document.getElementById('mode-weekend')?.classList.toggle('active', this.mode === 'weekend');
    this._refreshTexts();
  }

  _modeLabel() {
    const s = this.app.sessionMode;
    if (this.app.quali.active) return 'QUALIFYING';
    return s === 'race' ? 'GRAND PRIX' : s === 'timetrial' ? 'TIME TRIAL' : 'TRACK DAY';
  }

  _refreshTexts() {
    if (!this.root) return;
    const shown = this.tracks[this.index] || this.tracks[0];
    const title = document.getElementById('gm-setup-title');
    if (title) title.textContent = { race: 'Race setup', weekend: 'Full weekend', drive: 'Just drive around' }[this.mode];
    const pTrack = document.getElementById('gm-pause-track');
    if (pTrack) pTrack.textContent = this.app.track?.shortName || shown.shortName;
    const pMode = document.getElementById('gm-pause-mode');
    if (pMode) pMode.textContent = `${this._modeLabel()} • ${this.app.track?.gpName || shown.gpName}`;
    this.refreshDriveLabel();
  }

  refreshDriveLabel() {
    const btn = document.getElementById('btn-drive');
    if (!btn) return;
    const loading = Boolean(this.app._switchingTrack) || this.root.classList.contains('gm-loading');
    // Weather is saved per circuit. Cover both the carousel debounce and
    // async world build so a click cannot be applied to the outgoing track.
    for (const choice of document.querySelectorAll('#start-weather button')) choice.disabled = loading;
    btn.className = 'btn-primary';
    if (loading) {
      btn.textContent = 'LOADING CIRCUIT';
      btn.disabled = true;
      return;
    }
    btn.disabled = false;
    btn.textContent = { race: 'START RACE', weekend: 'START QUALIFYING', drive: 'DRIVE' }[this.mode];
  }

  setControlsOpen(open) {
    document.getElementById('gm-controls')?.classList.toggle('hidden', !open);
    document.getElementById('btn-open-controls')?.classList.toggle('active', Boolean(open));
  }

  _controlsOpen() {
    return !document.getElementById('gm-controls')?.classList.contains('hidden');
  }

  /** Esc inside the menu. Returns true when the menu consumed it. */
  handleEscape() {
    if (this._controlsOpen()) {
      this.setControlsOpen(false);
      return true;
    }
    if (!this.app.started && this.view === 'setup') {
      this.setView('home');
      return true;
    }
    return false;
  }

  _menuHasFocus() {
    if (!this.root || this.root.classList.contains('hidden')) return false;
    for (const id of ['mp-overlay', 'setup-drawer', 'profile-modal']) {
      const el = document.getElementById(id);
      if (el && !el.classList.contains('hidden')) return false;
    }
    const a = document.activeElement;
    if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT')) return false;
    return true;
  }

  _bind() {
    document.getElementById('gm-car-prev')?.addEventListener('click', () => this.rotate(-1));
    document.getElementById('gm-car-next')?.addEventListener('click', () => this.rotate(1));
    this.stage.addEventListener(
      'wheel',
      (e) => {
        const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        if (Math.abs(d) < 12) return;
        e.preventDefault();
        const now = performance.now();
        if (now - (this._lastWheel || 0) < 260) return;
        this._lastWheel = now;
        this.rotate(d > 0 ? 1 : -1);
      },
      { passive: false }
    );

    document.getElementById('mode-drive')?.addEventListener('click', () => this.openMode('drive'));
    document.getElementById('mode-race')?.addEventListener('click', () => this.openMode('race'));
    document.getElementById('mode-weekend')?.addEventListener('click', () => this.openMode('weekend'));
    document.getElementById('btn-setup-back')?.addEventListener('click', () => this.setView('home'));

    document.getElementById('btn-open-controls')?.addEventListener('click', () => this.setControlsOpen(!this._controlsOpen()));
    document.getElementById('btn-pause-controls')?.addEventListener('click', () => this.setControlsOpen(!this._controlsOpen()));
    document.getElementById('btn-close-controls')?.addEventListener('click', () => this.setControlsOpen(false));
    document.getElementById('btn-start-custom-keys')?.addEventListener('click', () => this.setControlsOpen(false));

    window.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey || this._controlsOpen() || document.querySelector('.exp-panel:not(.hidden), dialog[open]')) return;
      if (this.app.started || this.app._listeningKeyAction || !this._menuHasFocus()) return;
      if (this.view === 'home') {
        if (e.code === 'ArrowLeft') {
          e.preventDefault();
          this.rotate(-1);
        } else if (e.code === 'ArrowRight') {
          e.preventDefault();
          this.rotate(1);
        } else if (e.code === 'Enter' && document.activeElement?.tagName !== 'BUTTON') {
          e.preventDefault();
          this.openMode(this.mode);
        }
      } else if (this.view === 'setup' && e.code === 'Enter' && document.activeElement?.tagName !== 'BUTTON') {
        const btn = document.getElementById('btn-drive');
        if (btn && !btn.disabled) {
          e.preventDefault();
          btn.click();
        }
      }
    });
  }
}
