import { rainTyre } from '../track/rain.js';
import { COMPOUNDS, ERS_DRAIN } from '../physics/f1Physics.js';
import {
  MANDATORY_PIT_MIN_LAPS,
  resolvePitConfig,
  pitSmoothstep,
} from '../track/pitLanePath.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const RPM_ARC_LEN = 353.26;
const BOOST_ARC_LEN = 272.63;
const PEDAL_ARC_LEN = 95.12;

// S / M / H / I / W. Only use labels and class names from the physics catalog.
function tyre(id) {
  return Object.hasOwn(COMPOUNDS, id) ? COMPOUNDS[id] : COMPOUNDS.soft;
}

function compoundLetter(comp) {
  return comp.id[0].toUpperCase();
}

function compoundName(comp) {
  if (comp.id === 'intermediate') return 'Intermediate';
  if (comp.id === 'wet') return 'Full Wet';
  return comp.label;
}

function formatLapTime(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '--:--.---';
  const m = Math.floor(sec / 60);
  const rem = sec - m * 60;
  const s = Math.floor(rem);
  const ms = Math.floor((rem - s) * 1000);
  return `${m}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

/**
 * Write a label only when it really changes. The browser repaints an element on every write, even of the same text,
 * and with some forty labels written per frame those repaints cost more than the whole of the scenery.
 */
function setText(el, text) {
  const t = String(text);
  if (el.textContent !== t) el.textContent = t;
}

function setClass(el, cls) {
  if (el.className !== cls) el.className = cls;
}

function formatSector(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '--.---';
  return sec.toFixed(3);
}

const TIRE_VIEW_KEY = 'f1_gn_tire_view_v1';
const TIRE_VIEWS = ['slim', 'full', 'off'];

/** Cold blue -> ideal green -> hot amber -> overheated red, measured from the temperature this compound grips best at. */
function tempToColor(temp, optTemp) {
  const d = temp - optTemp;
  if (d < -26) return '#38bdf8';
  if (d < -14) return '#2dd4bf';
  if (d < 9) return '#00e676';
  if (d < 21) return '#ffd000';
  return '#ff2236';
}

function gearLabel(g) {
  if (g === -1) return 'R';
  if (g === 0) return 'N';
  if (g >= 1 && g <= 8) return String(g);
  return '';
}

export class TelemetryHUD {
  constructor(track) {
    this.track = track;
    this.root = document.getElementById('hud');
    this.minimalMode = false;

    // Top-left Timing Tower & Proximity refs
    this.elPos = document.getElementById('hud-pos');
    this.elLap = document.getElementById('hud-lap');
    this.elLapTotal = document.getElementById('hud-lap-total');
    this.elModeBadge = document.getElementById('hud-mode-badge');
    this.elLapTime = document.getElementById('hud-laptime');
    this.elDelta = document.getElementById('hud-delta');
    this.elBest = document.getElementById('hud-best');
    this.elGamepad = document.getElementById('hud-gamepad');
    this.elSec = [
      document.getElementById('sec-1'),
      document.getElementById('sec-2'),
      document.getElementById('sec-3'),
    ];
    this.elPosWrap = document.getElementById('hud-pos-wrap');
    this.elPosTotal = document.getElementById('hud-pos-total');
    this.elProxRow = document.getElementById('proximity-row');
    this.elProxRowAhead = document.getElementById('prox-row-ahead');
    this.elProxRowBehind = document.getElementById('prox-row-behind');
    this.elProxAheadPos = document.getElementById('prox-ahead-pos');
    this.elProxAheadDot = document.getElementById('prox-ahead-dot');
    this.elProxAheadCode = document.getElementById('prox-ahead-code');
    this.elProxAheadComp = document.getElementById('prox-ahead-comp');
    this.elProxAheadGap = document.getElementById('prox-ahead-gap');
    this.elProxSelfPos = document.getElementById('prox-self-pos');
    this.elProxSelfCode = document.getElementById('prox-self-code');
    this.elProxSelfComp = document.getElementById('prox-self-comp');
    this.elProxSelfLbl = document.getElementById('prox-self-lbl');
    this.elProxBehindPos = document.getElementById('prox-behind-pos');
    this.elProxBehindDot = document.getElementById('prox-behind-dot');
    this.elProxBehindCode = document.getElementById('prox-behind-code');
    this.elProxBehindComp = document.getElementById('prox-behind-comp');
    this.elProxBehindGap = document.getElementById('prox-behind-gap');
    this.elProxOtTag = document.getElementById('prox-ot-tag');
    this._playerCode = 'YOU';
    this._lastPos = 0;
    this._posFlashTimer = 0;
    this._posFlashDir = 0;
    this._smoothAheadGap = Infinity;
    this._smoothBehindGap = Infinity;
    this._lastAheadCode = '';
    this._lastBehindCode = '';
    this._aheadGapRate = 0;
    this._behindGapRate = 0;

    this.elLapHistory = document.getElementById('lap-history');
    this._renderedHistoryVersion = -1;
    this.elCornerId = document.getElementById('hud-corner-id');
    this.elCornerName = document.getElementById('hud-corner-name');
    this.elCornerGear = document.getElementById('hud-corner-gear');
    this.elCornerNote = document.getElementById('hud-corner-note');
    this.elToast = document.getElementById('hud-toast');
    this.elSplit = document.getElementById('hud-split');
    this.elSplitLabel = document.getElementById('hs-label');
    this.elSplitTime = document.getElementById('hs-time');
    this.elSplitDelta = document.getElementById('hs-delta');
    this.elSplitSectors = document.getElementById('hs-sectors');
    this.elSplitAhead = document.getElementById('hs-ahead');
    this.elSplitBehind = document.getElementById('hs-behind');
    this.elSplitGaps = this.elSplitAhead?.parentElement || null;
    this.splitTimer = 0;
    this._gaps = null;
    this.elElev = document.getElementById('hud-elev');
    this.elCamName = document.getElementById('hud-cam-name');
    this.elHudBtn = document.getElementById('btn-hud-mode');
    this.elCompound = document.getElementById('hud-compound-tag');
    this.elTireInfo = document.getElementById('mfd-tire-info');
    this._aquaWarned = false;
    this.elMfdAccent = document.getElementById('mfd-accent');
    this._lastCompoundId = '';

    // Bottom-right F1 2026 Halo-Arc Speedometer & Power Unit refs
    this.elGear = document.getElementById('hud-gear');
    this.elGearPrev = document.getElementById('hud-gear-prev');
    this.elGearNext = document.getElementById('hud-gear-next');
    this.elSpeed = document.getElementById('hud-speed');
    this.elRpm = document.getElementById('hud-rpm');
    this.elSlipFlag = document.getElementById('hud-slip-flag');
    this.arcRpm = document.getElementById('arc-rpm');
    this.arcAeroHalo = document.getElementById('arc-aero-halo');
    this.barBrake = document.getElementById('bar-brake');
    this.barThrottle = document.getElementById('bar-throttle');
    this.arcBoost = document.getElementById('arc-boost');
    this.tileAero = document.getElementById('tile-aero');
    this.tileBoost = document.getElementById('tile-boost');
    this.elAeroState = document.getElementById('aero-state');
    this.elBoostState = document.getElementById('boost-state');
    this.elBoostName = document.getElementById('boost-name');
    this.pillOt = document.getElementById('pill-ot');
    this.barErs = document.getElementById('bar-ers');
    this.elErsPct = document.getElementById('hud-ers-pct');

    // MFD Balance & Telemetry refs
    this.elBalanceState = document.getElementById('hud-balance-state');
    this.elBalanceBar = document.getElementById('hud-balance-bar');
    this.elLatG = document.getElementById('hud-latg');
    this.elLongG = document.getElementById('hud-longg');
    this.elBeta = document.getElementById('hud-beta');
    this.elDf = document.getElementById('hud-df');
    this.elSurf = document.getElementById('hud-surf');
    this.elWake = document.getElementById('hud-wake');
    this.elPenalty = document.getElementById('hud-penalty');
    this.elStratBadge = document.getElementById('hud-strat-badge');
    this.elFlagBanner = document.getElementById('flag-banner');
    this.elFlagDetail = document.getElementById('flag-detail');
    this.proxCanvas = document.getElementById('prox-arrows-canvas');
    this.proxCtx = this.proxCanvas ? this.proxCanvas.getContext('2d') : null;
    this._proxHasDrawn = false;
    this.elStandingsTower = document.getElementById('standings-tower');
    this.elStandingsRows = document.getElementById('st-rows');
    this.elTowerBtn = document.getElementById('btn-tower');
    this._towerAccum = 0;

    // Performance Profiler refs (collapsed by default, press F or click FPS pill)
    this.elFps = document.getElementById('hud-fps');
    this.elFpsBtn = document.getElementById('btn-fps-toggle');
    this.elPerfPanel = document.getElementById('perf-panel');
    this.elFrameMs = document.getElementById('hud-framems');
    this.elFpsLow = document.getElementById('hud-fpslow');
    this.elSimMs = document.getElementById('hud-simms');
    this.elMirrorInfo = document.getElementById('hud-mirror');
    this.elTimes = document.getElementById('hud-times');
    this.elScale = document.getElementById('hud-scale');
    this.elCadence = document.getElementById('perf-cadence');
    this.elGpuInfo = document.getElementById('hud-gpuinfo');
    this.fpsCanvas = document.getElementById('fps-canvas');
    this.fpsCtx = this.fpsCanvas ? this.fpsCanvas.getContext('2d') : null;
    this.frameMsHistory = new Float32Array(88);
    this.frameMsHead = 0;
    this.frameMsCount = 0;
    this._perfTextTick = 0;
    this.elSpeedRush = document.getElementById('speed-rush');
    this.elAeroGlow = document.getElementById('aero-glow');
    this.elBoostGlow = document.getElementById('boost-glow');
    this.elSpeedoBox = document.querySelector('.speedo-dial-box');
    this.elBottomCenter = document.querySelector('.hud-bottomcenter');

    // Tire schematic cells
    this.tireEls = ['fl', 'fr', 'rl', 'rr'].map((id) => {
      const cell = document.getElementById(`tire-${id}`);
      return {
        temp: cell.querySelector('.tire-temp'),
        vis: cell.querySelector('.tire-vis'),
        load: cell.querySelector('.tire-load-fill'),
        ring: cell.querySelector('.tire-slip-ring'),
        slip: cell.querySelector('.tire-slip'),
        life: cell.querySelector('.tire-life'),
        wearFill: cell.querySelector('.tire-wear-bar i'),
      };
    });

    // Slim tire overlay
    this.elTireMini = document.getElementById('tire-mini');
    this.elMiniCompound = document.getElementById('tm-compound');
    this.elTireViewName = document.getElementById('hud-tire-view');
    this.miniTires = ['fl', 'fr', 'rl', 'rr'].map((id) => {
      const cell = this.elTireMini.querySelector(`[data-tm="${id}"]`);
      return { cell, temp: cell.querySelector('.tm-temp'), tyre: cell.querySelector('.tm-tyre'), tread: cell.querySelector('.tm-tyre b') };
    });
    let savedView = null;
    try { savedView = localStorage.getItem(TIRE_VIEW_KEY); } catch {}
    this.setTireView(savedView || 'slim');

    // Build 15 curved SVG shift LEDs along the top crown of the Halo-Arc dial (228° -> 312°)
    const ledWrap = document.getElementById('rpm-leds');
    this.rpmLeds = [];
    if (ledWrap) {
      const cx = 142;
      const cy = 126;
      const rLed = 109;
      for (let i = 0; i < 15; i++) {
        const deg = 228 + (i / 14) * 84;
        const rad = (deg * Math.PI) / 180;
        const dot = document.createElementNS(SVG_NS, 'circle');
        dot.setAttribute('cx', (cx + Math.cos(rad) * rLed).toFixed(2));
        dot.setAttribute('cy', (cy + Math.sin(rad) * rLed).toFixed(2));
        dot.setAttribute('r', '2.55');
        dot.setAttribute('fill', 'rgba(255,255,255,0.14)');
        ledWrap.appendChild(dot);
        this.rpmLeds.push(dot);
      }
    }

    // Minimap static pre-render
    this.mmCanvas = document.getElementById('minimap-canvas');
    this.mmCtx = this.mmCanvas.getContext('2d');
    this._bakeMinimapBase();

    // G-G Friction Circle Canvas
    this.ggCanvas = document.getElementById('gg-canvas');
    this.ggCtx = this.ggCanvas.getContext('2d');
    this.ggHistory = [];

    this.toastTimer = 0;
  }

  _projectToMinimap(x, z) {
    const b = this.track.bounds;
    const pad = 18;
    const w = this.mmCanvas.width - pad * 2;
    const h = this.mmCanvas.height - pad * 2;
    const span = Math.max(b.maxX - b.minX, b.maxZ - b.minZ);
    const ox = (w - (b.maxX - b.minX) * (w / span)) * 0.5;
    const oz = (h - (b.maxZ - b.minZ) * (h / span)) * 0.5;
    return [
      pad + ox + (x - b.minX) * (w / span),
      pad + oz + (z - b.minZ) * (h / span),
    ];
  }

  _bakeMinimapBase() {
    const off = document.createElement('canvas');
    off.width = this.mmCanvas.width;
    off.height = this.mmCanvas.height;
    const ctx = off.getContext('2d');
    const pts = this.track.points;

    // Dark drop-halo outer border so the floating borderless circuit stays razor-sharp against bright sky & foliage
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    pts.forEach((p, i) => {
      const [mx, my] = this._projectToMinimap(p.x, p.z);
      if (i === 0) ctx.moveTo(mx, my);
      else ctx.lineTo(mx, my);
    });
    ctx.closePath();
    ctx.strokeStyle = 'rgba(6, 9, 15, 0.84)';
    ctx.lineWidth = 10;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 6.2;
    ctx.stroke();

    // Draw circuit Pit Entry -> Garage Lane -> Pit Exit bypass loop (supports BOTH left -1 and right +1 pit lanes!)
    {
      const total = this.track.totalLength;
      const pCfg = resolvePitConfig(this.track);
      const pSide = pCfg.side ?? -1;
      ctx.beginPath();
      const span = (total - pCfg.entryStartS) + pCfg.exitHandoffS;
      const steps = 68;
      for (let i = 0; i <= steps; i++) {
        const s = (pCfg.entryStartS + (i / steps) * span) % total;
        const sp = this.track.sampleSmoothAtS(s);
        let lat;
        if (s >= pCfg.entryStartS) {
          const tIn = pitSmoothstep(pCfg.entryStartS, pCfg.wallStartS, s);
          lat = pSide * (sp.hw * (1 - tIn) + (sp.hw + pCfg.fastLaneOff + 4.5) * tIn);
        } else if (s <= pCfg.limitEndS) {
          lat = pSide * (sp.hw + pCfg.fastLaneOff + 4.5);
        } else {
          const tOut = pitSmoothstep(pCfg.exitWallEndS - 3, pCfg.exitHandoffS, s);
          lat = pSide * ((sp.hw + pCfg.exitLaneOff + 4.0) * (1 - tOut) + sp.hw * tOut);
        }
        const [mx, my] = this._projectToMinimap(sp.x + sp.rx * lat, sp.z + sp.rz * lat);
        if (i === 0) ctx.moveTo(mx, my);
        else ctx.lineTo(mx, my);
      }
      ctx.strokeStyle = 'rgba(6, 9, 15, 0.8)';
      ctx.lineWidth = 3.8;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(192, 132, 252, 0.85)';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }

    // Sector-colored inner ribbon (S1 emerald, S2 F1 gold, S3 cyan)
    const secColors = ['#00e676', '#ffd000', '#00d8ff'];
    const sectors = this.track.sectors || [];
    for (let si = 0; si < Math.min(3, sectors.length); si++) {
      const sec = sectors[si];
      ctx.beginPath();
      let started = false;
      for (let i = 0; i <= pts.length; i++) {
        const s = i === pts.length ? this.track.totalLength : this.track.sValues[i]; // the closing point ends the last sector
        if (s >= sec.start && (s <= sec.end || si === sectors.length - 1)) {
          const p = pts[i % pts.length];
          const [mx, my] = this._projectToMinimap(p.x, p.z);
          if (!started) { ctx.moveTo(mx, my); started = true; }
          else ctx.lineTo(mx, my);
        }
      }
      ctx.strokeStyle = secColors[si];
      ctx.lineWidth = 3.0;
      ctx.stroke();
    }

    // Start/Finish checkered tick
    const p0 = pts[0];
    const [sx, sy] = this._projectToMinimap(p0.x, p0.z);
    ctx.fillStyle = '#e10600';
    ctx.fillRect(sx - 5.5, sy - 2.2, 11, 4.4);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(sx - 4, sy - 1.2, 8, 2.4);

    // High-contrast S/F & T1 callouts with dark shadow halo
    ctx.font = '800 8.5px -apple-system, sans-serif';
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = 'rgba(6, 9, 15, 0.9)';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.strokeText('S/F', sx - 21, sy + 3);
    ctx.fillText('S/F', sx - 21, sy + 3);
    const t1S = this.track.corners?.[0]?.apex ?? 328;
    const pT1 = this.track.sampleAtS(t1S);
    const [t1x, t1y] = this._projectToMinimap(pT1.x, pT1.z);
    ctx.strokeText('T1', t1x - 10, t1y + 9);
    ctx.fillText('T1', t1x - 10, t1y + 9);

    this.mmBase = off;
  }

  /** Re-bake minimap and update circuit labels whenever the player switches tracks! */
  setTrack(newTrack) {
    this.track = newTrack;
    this._bakeMinimapBase();
    const tagEl = document.getElementById('hud-circuit-name');
    if (tagEl) tagEl.textContent = newTrack.gpName || 'GRAND PRIX';
    const capEl = document.getElementById('hud-map-caption');
    if (capEl) {
      const km = ((newTrack.def?.lengthM || newTrack.totalLength) / 1000).toFixed(3);
      capEl.textContent = `${newTrack.direction || 'CCW'} • ${km} KM`;
    }
  }

  showToast(text, duration = 2.0) {
    this.elToast.textContent = text;
    this.elToast.classList.add('show');
    this.toastTimer = duration;
  }

  /**
   * A sector or lap time, shown as plain text at the top for a few seconds.
   * `delta`: text beside the time; `tone`: 'best', 'slower' or 'invalid'; `sectors`: [{ name, text, best }] for a lap.
   * In a race the gaps to the cars ahead and behind at that moment are added.
   */
  showSplit({ label, time, delta = '', tone = '', sectors = null, isLap = false }, duration = 3) {
    if (!this.elSplit) return;
    setText(this.elSplitLabel, label);
    setClass(this.elSplitLabel, `hs-label${tone === 'invalid' ? ' is-invalid' : tone === 'best' ? ' is-best' : ''}`);
    setText(this.elSplitTime, time);
    setText(this.elSplitDelta, delta);
    setClass(this.elSplitDelta, `hs-delta mono${tone ? ` is-${tone}` : ''}`);
    this.elSplitSectors.replaceChildren(...(sectors || []).map((s) => {
      const el = document.createElement('span');
      const name = document.createElement('b');
      name.textContent = s.name;
      el.append(name, s.text);
      el.className = s.best ? 'is-best' : 'is-slower';
      return el;
    }));
    const g = this._gaps;
    const aheadTxt = g?.ahead ? `▲ ${g.ahead.code} ${g.ahead.gap.toFixed(2)}s` : g?.leading ? '▲ LEADING' : '';
    const behindTxt = g?.behind ? `▼ ${g.behind.code} ${g.behind.gap.toFixed(2)}s` : '';
    setText(this.elSplitAhead, aheadTxt);
    setText(this.elSplitBehind, behindTxt);
    if (this.elSplitGaps) this.elSplitGaps.hidden = !aheadTxt && !behindTxt;
    setClass(this.elSplit, `hud-split show${isLap ? ' is-lap' : ''}`);
    this.splitTimer = duration;
  }

  hideSplit() {
    this.splitTimer = 0;
    this.elSplit?.classList.remove('show');
  }

  setVisible(v) {
    this.root.classList.toggle('hidden', !v);
    if (!v) this.hideSplit();
    if (!v) {
      if (this.elAeroGlow) this.elAeroGlow.style.opacity = '0';
      if (this.elBoostGlow) this.elBoostGlow.style.opacity = '0';
    }
  }

  togglePerfPanel() {
    if (!this.elPerfPanel) return false;
    const hidden = this.elPerfPanel.classList.toggle('hidden');
    if (this.elFpsBtn) this.elFpsBtn.classList.toggle('active', !hidden);
    return !hidden;
  }

  toggleStandingsTower(force = null) {
    if (!this.elStandingsTower) return false;
    const show = force === null ? this.elStandingsTower.classList.contains('hidden') : Boolean(force);
    this.elStandingsTower.classList.toggle('hidden', !show);
    if (this.elTowerBtn) this.elTowerBtn.classList.toggle('active', show);
    this._towerAccum = 1; // force instant render
    return show;
  }

  /** 'slim' = small tire overlay, 'full' = the whole chassis & tires panel, 'off' = neither. */
  setTireView(view, remember = false) {
    this.tireView = TIRE_VIEWS.includes(view) ? view : 'slim';
    for (const v of TIRE_VIEWS) this.root.classList.toggle(`tires-${v}`, v === this.tireView);
    if (this.elTireViewName) this.elTireViewName.textContent = this.tireView.toUpperCase();
    if (!remember) return;
    try { localStorage.setItem(TIRE_VIEW_KEY, this.tireView); } catch {}
  }

  cycleTireView() {
    // Phones have no room for the full panel, so there it is just on / off
    const views = document.documentElement.classList.contains('touch-mode') ? ['slim', 'off'] : TIRE_VIEWS;
    this.setTireView(views[(views.indexOf(this.tireView) + 1) % views.length], true);
    return this.tireView;
  }

  toggleMinimalMode(force = null) {
    this.minimalMode = force === null ? !this.minimalMode : Boolean(force);
    this.root.classList.toggle('hud-minimal', this.minimalMode);
    if (this.elHudBtn) {
      this.elHudBtn.classList.toggle('active', this.minimalMode);
      this.elHudBtn.textContent = this.minimalMode ? 'MIN' : 'HUD';
    }
    return this.minimalMode;
  }

  setPlayerCode(code) {
    const clean = String(code || 'YOU').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3) || 'YOU';
    this._playerCode = clean;
    if (this.elProxSelfCode) this.elProxSelfCode.textContent = clean;
  }

  _computeProximity(phys, aiCars, race = null) {
    const active = Boolean(aiCars && aiCars.visible && aiCars.cars && aiCars.cars.length > 0);
    if (!active) {
      return {
        active: false, isRace: false, pos: 0, totalCars: 1,
        aheadGap: Infinity, behindGap: Infinity,
        aheadColor: '', behindColor: '', aheadCode: '', behindCode: '',
        aheadComp: 'medium', behindComp: 'medium',
        inOvertakeWindow: false,
      };
    }

    const total = this.track.totalLength;
    const isRace = Boolean(race && race.isRace);
    const pDist = isRace ? race.playerRaceDist : (phys.trackS + 80) % total;
    let aheadCount = 0;
    let minAheadDist = Infinity;
    let minBehindDist = Infinity;
    let aheadColor = '#94a3b8';
    let behindColor = '#94a3b8';
    let aheadCode = '';
    let behindCode = '';
    let aheadComp = 'medium';
    let behindComp = 'medium';
    let aheadSpd = 55;
    let behindSpd = 55;

    let activeRivals = 0;
    for (let i = 0; i < aiCars.cars.length; i++) {
      const c = aiCars.cars[i];
      if (c.hidden) continue;
      activeRivals++;
      if (isRace) {
        const diff = c.raceDist - pDist;
        if (diff > 0.05) {
          aheadCount++;
          if (diff < minAheadDist) {
            minAheadDist = diff;
            aheadColor = c.dotColor || '#38bdf8';
            aheadCode = c.code || '';
            aheadComp = c.compound || 'medium';
            aheadSpd = c.speed || 55;
          }
        } else {
          const bwd = -diff;
          if (bwd < minBehindDist) {
            minBehindDist = bwd;
            behindColor = c.dotColor || '#94a3b8';
            behindCode = c.code || '';
            behindComp = c.compound || 'medium';
            behindSpd = c.speed || 55;
          }
        }
      } else {
        const cProg = (c.s + 80) % total;
        if (cProg > pDist) aheadCount++;

        const fwd = (c.s - phys.trackS + total) % total;
        if (fwd > 0.5 && fwd < total * 0.5) {
          if (fwd < minAheadDist) {
            minAheadDist = fwd;
            aheadColor = c.dotColor || '#38bdf8';
            aheadCode = c.code || '';
            aheadComp = c.compound || 'medium';
            aheadSpd = c.speed || 55;
          }
        } else if (fwd >= total * 0.5) {
          const bwd = total - fwd;
          if (bwd < minBehindDist) {
            minBehindDist = bwd;
            behindColor = c.dotColor || '#94a3b8';
            behindCode = c.code || '';
            behindComp = c.compound || 'medium';
            behindSpd = c.speed || 55;
          }
        }
      }
    }

    const vPlayer = Math.abs(phys.speed || 0);
    const aheadGap = Number.isFinite(minAheadDist) ? minAheadDist / Math.max(36, vPlayer, aheadSpd) : Infinity;
    const behindGap = Number.isFinite(minBehindDist) ? minBehindDist / Math.max(36, vPlayer, behindSpd) : Infinity;
    const inOvertakeWindow = aheadGap <= 1.0 && minAheadDist > 1.5;

    return {
      active: true,
      isRace,
      pos: aheadCount + 1,
      totalCars: activeRivals + 1,
      aheadGap,
      behindGap,
      aheadColor,
      behindColor,
      aheadCode,
      behindCode,
      aheadComp,
      behindComp,
      inOvertakeWindow,
    };
  }

  _styleMiniComp(el, compId) {
    if (!el) return;
    if (!compId) {
      el.classList.add('hidden');
      return;
    }
    const comp = tyre(compId);
    setClass(el, `bt-comp mono ${comp.id}`);
    setText(el, compoundLetter(comp));
    const name = compoundName(comp);
    if (el.title !== name) el.title = name;
  }

  update(dt, timeSec, phys, timing, aiCars, camName, usingGamepad, fps, perf = null, race = null) {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.elToast.classList.remove('show');
    }
    if (this.splitTimer > 0) {
      this.splitTimer -= dt;
      if (this.splitTimer <= 0) this.elSplit.classList.remove('show');
    }

    // Live Hero Position Block (P1-P10 + /10 + overtake gain/loss flash!) & 3-Row 2-Decimal Battle Tower
    const prox = this._computeProximity(phys, aiCars, race);
    // For the sector and lap read-out: who is ahead and behind in the race, and by how much
    this._gaps = prox?.isRace ? {
      leading: prox.pos === 1,
      ahead: Number.isFinite(prox.aheadGap) ? { code: prox.aheadCode, gap: prox.aheadGap } : null,
      behind: Number.isFinite(prox.behindGap) ? { code: prox.behindCode, gap: prox.behindGap } : null,
    } : null;
    if (prox.active && this._lastPos > 0 && prox.pos !== this._lastPos) {
      this._posFlashDir = prox.pos < this._lastPos ? 1 : -1;
      this._posFlashTimer = 0.65;
    }
    this._lastPos = prox.active ? prox.pos : 0;
    if (this._posFlashTimer > 0) this._posFlashTimer = Math.max(0, this._posFlashTimer - dt);

    if (this.elPos) {
      setText(this.elPos, prox.active ? `P${prox.pos}` : this.qualifying ? 'Q' : 'TT');
    }
    if (this.elPosTotal) {
      setText(this.elPosTotal, prox.active ? `/${prox.totalCars}` : '');
    }
    const posTarget = this.elPosWrap || this.elPos;
    if (posTarget) {
      posTarget.classList.toggle('leader', prox.active && prox.pos === 1);
      posTarget.classList.toggle('podium-2', prox.active && prox.pos === 2);
      posTarget.classList.toggle('podium-3', prox.active && prox.pos === 3);
      posTarget.classList.toggle('flash-gain', this._posFlashTimer > 0 && this._posFlashDir > 0);
      posTarget.classList.toggle('flash-loss', this._posFlashTimer > 0 && this._posFlashDir < 0);
    }

    if (this.elProxRow) {
      this.elProxRow.classList.toggle('hidden', !prox.active);
      if (prox.active) {
        const safeDt = Math.max(0.004, Math.min(0.1, dt || 0.016));
        const gapAlpha = 1 - Math.exp(-8.5 * safeDt);
        const rateAlpha = 1 - Math.exp(-2.8 * safeDt);

        // Smooth 2-decimal rival-ahead gap (snaps instantly on overtake / rival change!)
        const hasAhead = Number.isFinite(prox.aheadGap);
        if (!hasAhead) {
          this._smoothAheadGap = Infinity;
          this._lastAheadCode = '';
          this._aheadGapRate = 0;
        } else if (!Number.isFinite(this._smoothAheadGap) || prox.aheadCode !== this._lastAheadCode) {
          this._smoothAheadGap = prox.aheadGap;
          this._lastAheadCode = prox.aheadCode;
          this._aheadGapRate = 0;
        } else {
          const prev = this._smoothAheadGap;
          this._smoothAheadGap += (prox.aheadGap - prev) * gapAlpha;
          const instRate = (this._smoothAheadGap - prev) / safeDt;
          this._aheadGapRate += (instRate - this._aheadGapRate) * rateAlpha;
        }

        // Smooth 2-decimal rival-behind gap
        const hasBehind = Number.isFinite(prox.behindGap);
        if (!hasBehind) {
          this._smoothBehindGap = Infinity;
          this._lastBehindCode = '';
          this._behindGapRate = 0;
        } else if (!Number.isFinite(this._smoothBehindGap) || prox.behindCode !== this._lastBehindCode) {
          this._smoothBehindGap = prox.behindGap;
          this._lastBehindCode = prox.behindCode;
          this._behindGapRate = 0;
        } else {
          const prev = this._smoothBehindGap;
          this._smoothBehindGap += (prox.behindGap - prev) * gapAlpha;
          const instRate = (this._smoothBehindGap - prev) / safeDt;
          this._behindGapRate += (instRate - this._behindGapRate) * rateAlpha;
        }

        // Row 1: Driver Ahead (P-1)
        this.elProxRowAhead?.classList.toggle('is-empty', !hasAhead);
        if (this.elProxAheadPos) {
          setText(this.elProxAheadPos, hasAhead ? (prox.isRace ? `P${prox.pos - 1}` : '▲') : '★');
        }
        if (this.elProxAheadCode) setText(this.elProxAheadCode, hasAhead ? prox.aheadCode : 'LEAD');
        if (this.elProxAheadDot) this.elProxAheadDot.style.background = hasAhead ? prox.aheadColor : '#ffd000';
        this._styleMiniComp(this.elProxAheadComp, hasAhead ? prox.aheadComp : null);
        if (this.elProxAheadGap) {
          setText(this.elProxAheadGap, hasAhead ? `-${this._smoothAheadGap.toFixed(2)}s` : 'CLEAR AHEAD');
          setClass(this.elProxAheadGap, 'bt-gap mono ' + (
            !hasAhead ? 'is-lead' :
            prox.inOvertakeWindow ? 'is-ot-window' :
            this._aheadGapRate < -0.06 ? 'is-closing-ahead' : ''
          ));
        }
        if (this.elProxOtTag) {
          this.elProxOtTag.classList.toggle('armed', hasAhead && prox.inOvertakeWindow);
          setText(this.elProxOtTag, 'OT <1s');
        }

        // Row 2: Player Highlighted Row
        if (this.elProxSelfPos) setText(this.elProxSelfPos, `P${prox.pos}`);
        if (this.elProxSelfCode) setText(this.elProxSelfCode, this._playerCode || 'YOU');
        this._styleMiniComp(this.elProxSelfComp, phys.setup.compound || 'soft');
        if (this.elProxSelfLbl) {
          setText(this.elProxSelfLbl, prox.pos === 1 ? 'RACE LEADER' : 'INTERVAL');
        }

        // Row 3: Driver Behind (P+1)
        this.elProxRowBehind?.classList.toggle('is-empty', !hasBehind);
        if (this.elProxBehindPos) {
          setText(this.elProxBehindPos, hasBehind ? (prox.isRace ? `P${prox.pos + 1}` : '▼') : '—');
        }
        if (this.elProxBehindCode) setText(this.elProxBehindCode, hasBehind ? prox.behindCode : '---');
        if (this.elProxBehindDot) this.elProxBehindDot.style.background = hasBehind ? prox.behindColor : '#475569';
        this._styleMiniComp(this.elProxBehindComp, hasBehind ? prox.behindComp : null);
        if (this.elProxBehindGap) {
          setText(this.elProxBehindGap, hasBehind ? `+${this._smoothBehindGap.toFixed(2)}s` : 'CLEAR BEHIND');
          setClass(this.elProxBehindGap, 'bt-gap mono ' + (
            !hasBehind ? 'is-muted' :
            (this._smoothBehindGap < 1.25 && this._behindGapRate < -0.05) ? 'is-threat' :
            this._behindGapRate > 0.08 ? 'is-safe' : ''
          ));
        }
      }
    }

    // Timing & Sectors (display LAP X / N during Grand Prix race!)
    if (race && race.isRace) {
      const dispLap = Math.max(1, Math.min(race.totalLaps, race.displayLap || timing.lap));
      setText(this.elLap, String(dispLap));
      if (this.elLapTotal) {
        setText(this.elLapTotal, ` / ${race.totalLaps}`);
        this.elLapTotal.classList.remove('hidden');
      }
    } else {
      setText(this.elLap, String(timing.lap));
      if (this.elLapTotal) this.elLapTotal.classList.add('hidden');
    }
    setText(this.elModeBadge, phys.setup.handling === 'pro' ? 'PRO SIM' : 'SIM-FUN');
    setText(this.elLapTime, formatLapTime(timing.lapTime));
    setText(this.elBest, formatLapTime(timing.bestLap));
    setText(this.elGamepad, usingGamepad ? '🎮 PAD' : 'KB');
    setText(this.elCamName, camName);
    setText(this.elElev, `+${Math.round(phys.y)}m`);

    if (Number.isFinite(timing.liveDelta)) {
      const sign = timing.liveDelta >= 0 ? '+' : '';
      setText(this.elDelta, `${sign}${timing.liveDelta.toFixed(3)}`);
      setClass(this.elDelta, `mono lap-delta ${timing.liveDelta <= -0.02 ? 'fast' : timing.liveDelta >= 0.02 ? 'slow' : 'neutral'}`);
    } else {
      setText(this.elDelta, 'LIVE');
      setClass(this.elDelta, 'mono lap-delta neutral');
    }

    for (let i = 0; i < 3; i++) {
      const val = timing.lastSectors[i];
      const best = timing.bestSectors[i];
      const pill = this.elSec[i];
      setText(pill.querySelector('strong'), formatSector(val));
      const isBest = val > 0 && best > 0 && val <= best + 0.001;
      pill.classList.toggle('purple', isBest);
      pill.classList.toggle('yellow', val > 0 && !isBest);
    }

    // Recent completed laps comparison list (updates only when a new lap finishes!)
    const hv = timing.historyVersion || 0;
    if (this.elLapHistory && hv !== this._renderedHistoryVersion) {
      this._renderedHistoryVersion = hv;
      const list = timing.recentLaps || [];
      this.elLapHistory.classList.toggle('hidden', list.length === 0);
      if (list.length > 0) {
        this.elLapHistory.innerHTML = list
          .map((item) => {
            const isBest = Math.abs(item.time - timing.bestLap) < 0.0005;
            const diffStr = isBest ? 'BEST ★' : `+${(item.time - timing.bestLap).toFixed(3)}`;
            return `<div class="lap-hist-row${isBest ? ' best' : ''}">` +
              `<span class="lap-hist-num mono">L${item.lap}</span>` +
              `<span class="lap-hist-time mono">${formatLapTime(item.time)}</span>` +
              `<span class="lap-hist-diff mono">${diffStr}</span>` +
              `</div>`;
          })
          .join('');
      }
    }

    // Current Interlagos corner info
    const corner = this.track.getCornerAtS(phys.trackS);
    setText(this.elCornerId, corner.id);
    setText(this.elCornerName, corner.name);
    setText(this.elCornerGear, `G${corner.gear}`);
    setText(this.elCornerNote, corner.note);

    // One alert per loss of contact, without replacing race-control messages.
    if (phys.rain || this._aquaWarned) {
      let aqua = 0;
      for (const w of phys.wheels) aqua = Math.max(aqua, w.aquaplaning || 0);
      if (aqua < 0.15) this._aquaWarned = false;
      if (aqua > 0.55 && !this._aquaWarned && this.toastTimer <= 0) {
        this.showToast('AQUAPLANING — EASE OFF', 1.4);
        this._aquaWarned = true;
      }
    }

    // Pirelli-style Compound Ring Badge & MFD top accent color
    const comp = tyre(phys.setup.compound);
    if (comp.id !== this._lastCompoundId) {
      this._lastCompoundId = comp.id;
      const letter = compoundLetter(comp);
      const name = compoundName(comp);
      const isRainTyre = rainTyre(comp.id);
      setText(this.elTireInfo, isRainTyre ? `TARGET ${comp.optTemp}°C` : 'CHASSIS & TIRES');
      this.elTireMini.title = this.elCompound.title = `${name} · Target ${comp.optTemp}°C`;
      this.elCompound.innerHTML = `<i class="comp-ring">${letter}</i> ${name.toUpperCase()}`;
      setClass(this.elCompound, `compound-tag ${comp.id}`);
      if (this.elMfdAccent) setClass(this.elMfdAccent, `mfd-accent ${comp.id}`);
      setText(this.elMiniCompound, letter);
      setClass(this.elMiniCompound, `tm-compound ${comp.id}`);
    }

    const showFull = this.tireView === 'full' && !this.minimalMode;
    if (this.tireView === 'slim' && !this.minimalMode) this._updateMiniTires(phys, comp);

    // 4-Tire Dynamic Slip / Load / Temp Schematic
    for (let i = 0; showFull && i < 4; i++) {
      const w = phys.wheels[i];
      const te = this.tireEls[i];
      const col = tempToColor(w.temp, comp.optTemp);
      setText(te.temp, `${Math.round(w.temp)}°`);
      te.vis.style.borderColor = w.lockup > 0.25 ? '#ffffff' : w.wheelspin > 0.16 ? '#fbbf24' : col;
      const loadPct = Math.max(10, Math.min(100, (w.fz / 9500) * 100));
      te.load.style.height = `${loadPct.toFixed(0)}%`;
      te.load.style.background = col;
      te.ring.style.opacity = Math.min(0.95, Math.max(w.lockup, w.wheelspin * 0.92, w.skidIntensity * 0.55)).toFixed(2);
      const deg = Math.abs(w.alpha) * (180 / Math.PI);
      const isAlert = w.lockup > 0.28 || w.wheelspin > 0.16;
      setText(te.slip, w.lockup > 0.28 ? 'LOCK!' : w.wheelspin > 0.16 ? ((phys.tcCut || 0) > 0.08 ? 'TC!' : 'SPIN!') : `${deg.toFixed(1)}°`);
      te.slip.style.color = w.lockup > 0.28 ? '#ffffff' : isAlert ? '#fbbf24' : '';
      if (te.life && te.wearFill) {
        const lifePct = Math.round(Math.max(0, Math.min(100, (1 - (w.wear || 0)) * 100)));
        setText(te.life, `${lifePct}%`);
        setClass(te.life, lifePct <= 35 ? 'tire-life mono crit' : lifePct <= 60 ? 'tire-life mono warn' : 'tire-life mono');
        te.wearFill.style.width = `${lifePct}%`;
        te.wearFill.style.background = lifePct <= 35 ? '#ff4d5e' : lifePct <= 60 ? '#fbbf24' : '#00e676';
      }
    }

    // Understeer ◀ Neutral ▶ Oversteer Balance Rail
    const b = phys.balanceIndex; // -1..+1
    const absB = Math.abs(b);
    this.elBalanceBar.style.width = `${(absB * 50).toFixed(1)}%`;
    if (b < -0.14) {
      this.elBalanceBar.style.left = `${(50 - absB * 50).toFixed(1)}%`;
      this.elBalanceBar.style.background = 'linear-gradient(90deg, #0284c7, #38bdf8)';
      setText(this.elBalanceState, absB > 0.52 ? 'HEAVY US' : 'UNDERSTEER');
      setClass(this.elBalanceState, 'balance-pill understeer');
    } else if (b > 0.14) {
      this.elBalanceBar.style.left = '50%';
      this.elBalanceBar.style.background = 'linear-gradient(90deg, #fb923c, #ff2236)';
      setText(this.elBalanceState, absB > 0.52 ? 'SLIDE!' : 'OVERSTEER');
      setClass(this.elBalanceState, 'balance-pill oversteer');
    } else {
      this.elBalanceBar.style.left = '50%';
      this.elBalanceBar.style.width = '0%';
      setText(this.elBalanceState, 'NEUTRAL');
      setClass(this.elBalanceState, 'balance-pill');
    }

    // Subtle radial high-speed edge sensation ramping above 205 km/h
    if (this.elSpeedRush) {
      const rush = Math.max(0, Math.min(1, (phys.speedKmh - 205) / 125));
      this.elSpeedRush.style.opacity = (rush * 0.72).toFixed(2);
    }

    // Balanced peripheral screen-edge ambient glows: GREEN = Active Aero Straight Mode, BLUE = Boost / 350 kW Overtake!
    if (this.elAeroGlow) {
      const aeroPulse = phys.drsActive ? 0.22 : 0;
      this.elAeroGlow.style.opacity = aeroPulse.toFixed(2);
    }
    if (this.elBoostGlow) {
      const baseB = phys.overtakeActive ? 0.34 : phys.ersActive ? 0.24 : 0;
      const boostPulse = baseB > 0 ? (baseB + Math.sin(timeSec * 6.8) * 0.02) : 0;
      this.elBoostGlow.style.opacity = Math.min(1, boostPulse).toFixed(2);
    }
    if (this.elSpeedoBox) {
      this.elSpeedoBox.classList.toggle('is-aero', Boolean(phys.drsActive));
      this.elSpeedoBox.classList.toggle('is-boost', Boolean(phys.ersActive));
    }

    // Gentle opacity soften in COCKPIT mode (speedo sits bottom-right clear of steering wheel!)
    if (this.elBottomCenter) {
      this.elBottomCenter.classList.toggle('cockpit-minimal', camName === 'COCKPIT');
    }

    // F1 2026 Halo-Arc Speedometer, Gear Strip & Curved Pedal Arcs
    const g = phys.gear;
    setText(this.elGear, gearLabel(g) || 'N');
    this.elGear.classList.toggle('is-reverse', g === -1);
    if (this.elGearPrev) setText(this.elGearPrev, g > 1 ? gearLabel(g - 1) : g === 1 ? 'N' : g === 0 ? 'R' : '');
    if (this.elGearNext) setText(this.elGearNext, g >= 0 && g < 8 ? gearLabel(g + 1) : g === -1 ? 'N' : '');
    setText(this.elSpeed, String(Math.round(phys.speedKmh)));

    const tcActive = (phys.tcCut || 0) > 0.08;
    const rawSpin = (phys.wheelspinAmount || 0) > 0.18;
    if (this.elSlipFlag) {
      if (tcActive) {
        setClass(this.elSlipFlag, 'dial-rpm-line mono flag-tc');
        setText(this.elSlipFlag, 'TC ACTIVE');
      } else if (rawSpin) {
        setClass(this.elSlipFlag, 'dial-rpm-line mono flag-spin');
        setText(this.elSlipFlag, 'WHEELSPIN');
      } else {
        setClass(this.elSlipFlag, 'dial-rpm-line mono');
        if (!this.elSlipFlag.contains(this.elRpm)) {
          this.elSlipFlag.innerHTML = '';
          this.elSlipFlag.appendChild(this.elRpm);
          const em = document.createElement('em');
          setText(em, ' RPM');
          this.elSlipFlag.appendChild(em);
        }
        setText(this.elRpm, String(Math.round(phys.rpm)));
      }
    }

    // Main 220° segmented RPM sweep arc (3,800 -> 12,800 RPM)
    const arcFrac = Math.max(0, Math.min(1, (phys.rpm - 3800) / 9000));
    const shiftFlash = phys.rpm > 12250 && Math.sin(timeSec * 36) > 0;
    if (this.arcRpm) {
      this.arcRpm.style.strokeDashoffset = (RPM_ARC_LEN * (1 - arcFrac)).toFixed(2);
      this.arcRpm.style.stroke = shiftFlash ? '#c084fc' : 'url(#rpmGrad)';
    }

    // Curved Left Brake & Right Throttle outer arcs (fills bottom-to-top)
    if (this.barBrake) {
      this.barBrake.style.strokeDashoffset = (PEDAL_ARC_LEN * (1 - Math.max(0, Math.min(1, phys.brake)))).toFixed(2);
    }
    if (this.barThrottle) {
      this.barThrottle.style.strokeDashoffset = (PEDAL_ARC_LEN * (1 - Math.max(0, Math.min(1, phys.throttle)))).toFixed(2);
      this.barThrottle.style.stroke = tcActive ? '#fbbf24' : rawSpin ? '#ff5a1f' : '#00e676';
    }

    // 15 Curved Shift LEDs along top crown (flashes amber outer LEDs on TC, violet at redline!)
    const rpmLedFrac = Math.max(0, Math.min(1, (phys.rpm - 7800) / 4800));
    const lit = Math.round(rpmLedFrac * 15);
    const tcLedFlash = tcActive && Math.sin(timeSec * 42) > -0.2;
    for (let i = 0; i < this.rpmLeds.length; i++) {
      let fill = 'rgba(255,255,255,0.14)';
      if (tcLedFlash && (i < 2 || i >= 13)) fill = '#fbbf24';
      else if (shiftFlash) fill = '#c084fc';
      else if (i < lit) fill = i < 5 ? '#00e676' : i < 10 ? '#ff2236' : '#00d8ff';
      if (this.rpmLeds[i].getAttribute('fill') !== fill) this.rpmLeds[i].setAttribute('fill', fill);
    }

    // Active aero: wing tile (its flap lies flat while open) with the metres of straight left, and a green dial ring
    const aero = phys.drsActive ? 'on' : phys.drsAvailable ? 'ready' : 'off';
    if (aero !== this._aeroMode) {
      this._aeroMode = aero;
      setClass(this.tileAero, `mode-tile aero is-${aero}`);
      if (this.arcAeroHalo) {
        this.arcAeroHalo.style.stroke = aero === 'on' ? 'url(#aeroGrad)' : aero === 'ready' ? 'rgba(0, 230, 118, 0.38)' : 'rgba(255,255,255,0.08)';
        this.arcAeroHalo.style.strokeWidth = aero === 'on' ? '4' : '2';
      }
    }
    const aeroText = aero === 'on' ? `${Math.round(this.track.drsZoneRemaining(phys.trackS) / 10) * 10} M` : aero === 'ready' ? 'READY' : 'CLOSED';
    if (this.elAeroState.textContent !== aeroText) this.elAeroState.textContent = aeroText;

    // Boost: battery tile with the seconds left at this rate, and a blue dial ring that empties
    const isRecharging = !phys.ersActive && (phys.brake > 0.05 || (phys.throttle < 0.06 && phys.speedKmh > 45)) && phys.ersEnergy < 0.999;
    const charge = Math.max(0, Math.min(1, phys.ersEnergy));
    const ersPct = Math.round(charge * 100);
    const boost = phys.overtakeActive ? 'on is-overtake' : phys.ersActive ? 'on' : isRecharging ? 'charging' : ersPct < 3 ? 'empty' : 'ready';
    if (boost !== this._boostMode) {
      this._boostMode = boost;
      setClass(this.tileBoost, `mode-tile boost is-${boost}`);
      setText(this.elBoostName, phys.overtakeActive ? 'OVERTAKE' : 'BOOST');
      this.arcBoost.classList.toggle('show', Boolean(phys.ersActive));
    }
    const boostText = phys.ersActive
      ? `${(charge / (phys.overtakeActive ? ERS_DRAIN.overtake : ERS_DRAIN.boost)).toFixed(1)} S`
      : boost === 'charging' ? 'CHARGING' : boost === 'empty' ? 'EMPTY' : 'READY';
    if (this.elBoostState.textContent !== boostText) this.elBoostState.textContent = boostText;
    if (phys.ersActive) this.arcBoost.style.strokeDashoffset = (BOOST_ARC_LEN * (1 - charge)).toFixed(1);
    this.barErs.style.width = `${ersPct}%`;
    this.barErs.classList.toggle('is-rec', isRecharging);
    this.barErs.classList.toggle('is-dep', phys.ersActive);
    if (this.elErsPct) setText(this.elErsPct, `${ersPct}%`);

    if (this.pillOt) {
      const otReady = Boolean(phys.overtakeAvailable);
      if (phys.overtakeActive) {
        setClass(this.pillOt, 'sp-pill ot-on');
        setText(this.pillOt, 'OT ON');
      } else if (otReady) {
        setClass(this.pillOt, 'sp-pill ot-ready');
        setText(this.pillOt, 'OT <1s');
      } else if (phys.overtakeLockReason) {
        setClass(this.pillOt, 'sp-pill ot-off');
        setText(this.pillOt, phys.overtakeLockReason);
      } else {
        setClass(this.pillOt, 'sp-pill ot-off');
        setText(this.pillOt, 'OT');
      }
    }

    // Telemetry numbers inside MFD footer
    const latG = phys.ayFilt / 9.81;
    const longG = phys.axFilt / 9.81;
    setText(this.elLatG, `${Math.abs(latG).toFixed(1)}G`);
    setText(this.elLongG, `${longG >= 0 ? '+' : ''}${longG.toFixed(1)}G`);
    setText(this.elBeta, `${(phys.beta * (180 / Math.PI)).toFixed(1)}°`);
    setText(this.elDf, `${Math.round(phys.downforceKg)} kg`);
    setText(this.elSurf, phys.currentSurface);
    if (this.elWake) {
      const slip = phys.slipstream || 0;
      if (slip > 0.12 && phys.speedKmh > 75) {
        const isDirty = (phys.dirtyAir || 0) > 0.22 && Math.abs(latG) > 1.4;
        this.elWake.classList.remove('hidden');
        this.elWake.classList.toggle('dirty', isDirty);
        setText(this.elWake, isDirty ? `DIRTY AIR -${Math.round(slip * 11)}%` : `TOW -${Math.round(slip * 17)}%`);
      } else {
        this.elWake.classList.add('hidden');
      }
    }

    const fpsInt = Math.round(fps);
    setText(this.elFps, String(fpsInt));
    this.elFps.style.color = fpsInt >= 55 ? '#00e676' : fpsInt >= 35 ? '#ffd000' : '#ff4d5e';

    // Update extended frame-time & GPU/CPU diagnostic sparkline
    if (perf) {
      const fms = perf.frameMs;
      this.frameMsHistory[this.frameMsHead] = fms;
      this.frameMsHead = (this.frameMsHead + 1) % this.frameMsHistory.length;
      if (this.frameMsCount < this.frameMsHistory.length) this.frameMsCount++;

      this._perfTextTick++;
      if (this._perfTextTick % 4 === 0 || this.frameMsCount < 5) {
        if (this.elFrameMs) {
          setText(this.elFrameMs, `${perf.avgFrameMs.toFixed(1)} ms`);
          this.elFrameMs.style.color = perf.avgFrameMs <= 18.2 ? '#00e676' : perf.avgFrameMs <= 28.5 ? '#ffd000' : '#ff4d5e';
        }
        if (this.elFpsLow) {
          const low = Math.round(perf.low1Fps);
          setText(this.elFpsLow, low ? `${low} FPS` : '—');
          this.elFpsLow.style.color = low >= 45 ? '#00e676' : low >= 28 ? '#ffd000' : '#ff4d5e';
        }
        if (this.elSimMs) {
          setText(this.elSimMs, `${perf.simMs.toFixed(2)} ms`);
        }
        if (perf.stats) {
          this.elCadence.classList.toggle('hidden', !perf.fixedCadence);
          const {p50, p95, p99, hitches} = perf.stats;
          setText(this.elTimes, p99 ? `${p50.toFixed(1)} / ${p95.toFixed(1)} / ${p99.toFixed(1)}` : '—');
          setText(this.elScale, `${hitches} / ${Math.round(perf.scale * 100)}%`);
          setText(this.elMirrorInfo, perf.mirrorCalls ? `${perf.mirrorCalls} dc • ${Math.round(perf.mirrorTriangles / 1000)}kΔ` : '—');
        }
        if (this.elGpuInfo) {
          const kTris = (perf.triangles / 1000).toFixed(0);
          setText(this.elGpuInfo, `${perf.calls} dc • ${kTris}kΔ`);
        }
      }
      if (this.fpsCtx && (!this.elPerfPanel || !this.elPerfPanel.classList.contains('hidden'))) {
        this._drawFpsGraph();
      }
    }

    // Draw G-G Friction Circle (skip when MFD hidden in minimal broadcast mode!)
    if (showFull) {
      this._drawGG(latG, longG, b);
    }

    // Penalty badge on timing tower header (+5s, +10s, etc.)
    if (this.elPenalty) {
      const pen = race && race.isRace ? (race.penaltySec || 0) : 0;
      this.elPenalty.classList.toggle('hidden', pen <= 0);
      if (pen > 0) setText(this.elPenalty, `+${pen}s`);
    }

    // FIA Mandatory 1 Pit Stop + 2-Compound Strategy Pill for 18L / 36L Grand Prix races!
    if (this.elStratBadge) {
      const mandatory = Boolean(race && race.isRace && !race.wet && !phys.rain && race.totalLaps >= MANDATORY_PIT_MIN_LAPS);
      this.elStratBadge.classList.toggle('hidden', !mandatory);
      if (mandatory) {
        const stints = Array.isArray(race.stints) && race.stints.length ? race.stints : [phys.setup.compound || 'soft'];
        const uniq = new Set(stints).size;
        const stops = Math.max(0, stints.length - 1);
        const legal = stops >= 1 && uniq >= 2;
        const lapsLeft = Math.max(0, (race.totalLaps || 18) - (race.displayLap || 1));
        this.elStratBadge.classList.toggle('ok', legal);
        this.elStratBadge.classList.toggle('urgent', !legal && lapsLeft <= 3);
        if (legal) {
          setText(this.elStratBadge, `✓ ${uniq} COMP`);
        } else if (stops >= 1 && uniq < 2) {
          setText(this.elStratBadge, 'NEED 2ND COMP');
        } else {
          setText(this.elStratBadge, lapsLeft <= 3 ? `BOX NOW • ${lapsLeft}L` : 'PIT 0/1 • 2 COMP');
        }
      }
    }

    // FIA Local Yellow Flag Banner when a rival car ahead (15..320 m) is spinning or stalled!
    let yellowHazard = null;
    if (aiCars && aiCars.visible && aiCars.cars && (!race || race.phase !== 'lights')) {
      const total = this.track.totalLength;
      let bestDs = 330;
      for (let i = 0; i < aiCars.cars.length; i++) {
        const c = aiCars.cars[i];
        if (!c || c.gridHold || c.finished) continue;
        const isSpun = Math.abs(c.spinAngle || 0) > 0.42 || (c.launchElapsed > 3.5 && c.speed < 7.0);
        if (!isSpun) continue;
        let ds = c.s - phys.trackS;
        if (ds < 0) ds += total;
        if (ds >= 12 && ds < bestDs) {
          bestDs = ds;
          yellowHazard = { code: c.code, dist: Math.round(ds) };
        }
      }
    }
    if (this.elFlagBanner) {
      this.elFlagBanner.classList.toggle('hidden', !yellowHazard);
      if (yellowHazard && this.elFlagDetail) {
        setText(this.elFlagDetail, `${yellowHazard.code} SPUN • ${yellowHazard.dist}m AHEAD`);
      }
    }

    // Draw live Minimap dots, Directional F1 Proximity Arrows & Expandable P1-P10 Standings Tower (5 Hz)
    this._drawMinimap(phys, aiCars, timeSec);
    if (this.proxCanvas && this._radarCam !== camName) {
      this.proxCanvas.classList.toggle('driver-view', camName === 'COCKPIT');
      this._radarCam = camName;
    }
    this._drawProximityArrows(phys, aiCars, race, timeSec);
    this._updateStandingsTower(dt, phys, timing, aiCars, race);
  }

  _updateStandingsTower(dt, phys, timing, aiCars, race) {
    if (!this.elStandingsTower || !this.elStandingsRows || this.elStandingsTower.classList.contains('hidden')) return;
    this._towerAccum += dt;
    if (this._towerAccum < 0.18) return;
    this._towerAccum = 0;

    const total = this.track.totalLength;
    const isRace = Boolean(race && race.isRace);
    const inPit = Boolean(race && race.inPitLane);
    const entries = [
      {
        code: 'YOU',
        color: '#00e676',
        compound: phys.setup.compound || 'soft',
        dist: isRace ? race.playerRaceDist : (phys.trackS + 80) % total,
        speed: Math.max(36, phys.speed || 55),
        isPlayer: true,
        inPit,
        hurt: phys.damage?.effects.worst >= 0.35,
        pen: isRace ? race.penaltySec || 0 : 0,
        hasPB: Number.isFinite(timing.bestLap) && timing.bestLap < 90,
      },
    ];
    if (aiCars && aiCars.visible && aiCars.cars) {
      for (const c of aiCars.cars) {
        if (c.hidden) continue;
        entries.push({
          code: c.code,
          color: c.dotColor || '#94a3b8',
          compound: c.compound || 'medium',
          dist: isRace ? c.raceDist : (c.s + 80) % total,
          speed: Math.max(36, c.speed || 55),
          isPlayer: false,
          inPit: Boolean(c.inPit),
          hurt: c.damage?.effects.worst >= 0.35,
          pen: isRace ? c.penaltySec || 0 : 0,
          hasPB: false,
          handlingTag: c.handlingTag || '',
        });
      }
    }
    entries.sort((a, b) => b.dist - a.dist);
    const leadDist = entries[0]?.dist || 0;
    const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    this.elStandingsRows.innerHTML = entries
      .map((e, idx) => {
        const comp = tyre(e.compound);
        let gapTxt = 'LEAD';
        let gapCls = 'st-gap mono lead';
        if (e.inPit) {
          gapTxt = 'IN PIT';
          gapCls = 'st-gap mono pit';
        } else if (idx > 0) {
          // Use Interlagos average lap speed (56 m/s ≈ 202 km/h) so broadcast gaps stay strictly monotonic & jitter-free!
          const gapSec = Math.max(0, (leadDist - e.dist) / 56.0);
          gapTxt = `+${gapSec.toFixed(1)}s`;
          gapCls = e.hasPB && e.isPlayer ? 'st-gap mono fl' : 'st-gap mono';
        }
        const hBadge = e.handlingTag ? `<em class="st-hbadge mono">${esc(e.handlingTag)}</em>` : '';
        return (
          `<div class="st-row${e.isPlayer ? ' player' : ''}${idx === 0 ? ' p1' : ''}">` +
          `<span class="st-pos mono">P${idx + 1}</span>` +
          `<span class="st-bar" style="background:${esc(e.color)}"></span>` +
          `<span class="st-code">${esc(e.code)}${hBadge}${e.hurt ? '<em class="st-hurt" title="Damaged">✚</em>' : ''}</span>` +
          `<span class="st-tyre ${comp.id}" title="${esc(compoundName(comp))}">${compoundLetter(comp)}</span>` +
          `<span class="${gapCls}">${e.pen ? `<em class="pen-badge mono" title="Time penalty">+${e.pen}s</em> ` : ''}${gapTxt}</span>` +
          `</div>`
        );
      })
      .join('');
  }

  _drawFpsGraph() {
    const ctx = this.fpsCtx;
    const w = this.fpsCanvas.width;
    const h = this.fpsCanvas.height;
    const n = this.frameMsHistory.length;
    const maxMs = 42;

    ctx.clearRect(0, 0, w, h);

    const y60 = h - (16.67 / maxMs) * h;
    const y30 = h - (33.33 / maxMs) * h;
    ctx.strokeStyle = 'rgba(0, 230, 118, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, y60); ctx.lineTo(w, y60); ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 208, 0, 0.25)';
    ctx.beginPath(); ctx.moveTo(0, y30); ctx.lineTo(w, y30); ctx.stroke();

    const barW = w / n;
    for (let i = 0; i < this.frameMsCount; i++) {
      const idx = (this.frameMsHead - this.frameMsCount + i + n) % n;
      const ms = this.frameMsHistory[idx];
      const bh = Math.max(1.5, Math.min(h - 1, (ms / maxMs) * h));
      ctx.fillStyle = ms <= 18.2 ? '#00e676' : ms <= 28.5 ? '#ffd000' : '#ff2236';
      ctx.fillRect((n - this.frameMsCount + i) * barW, h - bh, Math.max(1, barW - 0.35), bh);
    }
  }

  /** Small overlay: each tire's fill height is the tread left, its colour the temperature. */
  _updateMiniTires(phys, comp) {
    for (let i = 0; i < 4; i++) {
      const w = phys.wheels[i];
      const el = this.miniTires[i];
      const deg = Math.round(w.temp);
      const life = Math.round(Math.max(0, Math.min(1, 1 - (w.wear || 0))) * 100);
      const alert = w.lockup > 0.28 ? 'lock' : w.wheelspin > 0.16 ? 'spin' : '';
      const state = `${deg}|${life}|${alert}|${comp.id}`;
      if (state === el.state) continue;
      el.state = state;
      const col = tempToColor(w.temp, comp.optTemp);
      setText(el.temp, `${deg}°`);
      el.temp.style.color = col === '#00e676' ? '' : col; // only stands out when it needs attention
      el.tread.style.height = `${life}%`;
      el.tread.style.background = col;
      setClass(el.tyre, `tm-tyre ${alert}`);
    }
  }

  _drawGG(latG, longG, balance) {
    const ctx = this.ggCtx;
    const w = this.ggCanvas.width;
    const cx = w * 0.5;
    const cy = w * 0.5;
    const maxR = w * 0.44;
    const scaleG = maxR / 5.0;

    ctx.clearRect(0, 0, w, w);

    ctx.strokeStyle = 'rgba(255,255,255,0.13)';
    ctx.lineWidth = 1;
    for (const gRing of [1.6, 3.2, 4.8]) {
      ctx.beginPath();
      ctx.arc(cx, cy, gRing * scaleG, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx, 5); ctx.lineTo(cx, w - 5);
    ctx.moveTo(5, cy); ctx.lineTo(w - 5, cy);
    ctx.stroke();

    const px = Math.max(7, Math.min(w - 7, cx + latG * scaleG));
    const py = Math.max(7, Math.min(w - 7, cy + longG * scaleG));
    this.ggHistory.push([px, py]);
    if (this.ggHistory.length > 22) this.ggHistory.shift();

    for (let i = 1; i < this.ggHistory.length; i++) {
      ctx.strokeStyle = `rgba(0, 216, 255, ${(i / this.ggHistory.length) * 0.55})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(this.ggHistory[i - 1][0], this.ggHistory[i - 1][1]);
      ctx.lineTo(this.ggHistory[i][0], this.ggHistory[i][1]);
      ctx.stroke();
    }

    ctx.fillStyle = balance < -0.25 ? '#38bdf8' : balance > 0.25 ? '#ff5a1f' : '#00e676';
    ctx.beginPath();
    ctx.arc(px, py, 4.2, 0, Math.PI * 2);
    ctx.fill();
  }

  _drawMinimap(phys, aiCars, timeSec = 0) {
    const ctx = this.mmCtx;
    ctx.clearRect(0, 0, this.mmCanvas.width, this.mmCanvas.height);
    ctx.drawImage(this.mmBase, 0, 0);

    // AI Rival dots (team livery color-coded, pulsing yellow hazard ring when spun/stalled!)
    if (aiCars && aiCars.visible) {
      const fallback = ['#3b82f6', '#ef4444', '#ff7700', '#cbd5e1', '#14b8a6', '#f472b6', '#38bdf8', '#f8fafc', '#4ade80'];
      aiCars.cars.forEach((c, i) => {
        const [ax, ay] = this._projectToMinimap(c.worldX, c.worldZ);
        const isSpun = !c.gridHold && !c.finished && (Math.abs(c.spinAngle || 0) > 0.42 || (c.launchElapsed > 3.5 && c.speed < 7.0));
        if (isSpun) {
          const pulse = 5.5 + Math.sin(timeSec * 14) * 2.0;
          ctx.strokeStyle = 'rgba(255, 224, 51, 0.92)';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(ax, ay, pulse, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(5, 8, 14, 0.9)';
        ctx.lineWidth = 1.3;
        ctx.fillStyle = isSpun ? '#ffe033' : (c.dotColor || fallback[i % fallback.length]);
        ctx.beginPath();
        ctx.arc(ax, ay, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });
    }

    // Player car directional F1 chevron
    const [px, py] = this._projectToMinimap(phys.x, phys.z);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-phys.yaw + Math.PI);
    ctx.fillStyle = '#00ff7f';
    ctx.strokeStyle = '#041d10';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(4.8, 4.8);
    ctx.lineTo(0, 2);
    ctx.lineTo(-4.8, 4.8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  /** Set proximity arrows mode: 'off' | 'auto' (24m range) | 'on' (wide 34m range, also shown on grid) */
  setRadarMode(mode) {
    this.radarMode = mode === 'off' || mode === 'on' ? mode : 'auto';
    if (this.radarMode === 'off' && this.proxCanvas) {
      this.proxCanvas.style.opacity = '0';
    }
  }

  /** EA F1-style directional proximity chevron arrows orbiting the halo/cockpit ring.
   *  Color smoothly transitions White (far) → Yellow → Orange → Red (wheel-to-wheel / bumper close). */
  _drawProximityArrows(phys, aiCars, race = null, timeSec = 0) {
    if (!this.proxCanvas || !this.proxCtx) return;
    const mode = this.radarMode || 'auto';
    const hasRivals = Boolean(aiCars && aiCars.visible && aiCars.cars && aiCars.cars.length);
    const hideOnLights = mode !== 'on' && race && race.phase === 'lights';
    if (mode === 'off' || !hasRivals || hideOnLights) {
      this.proxCanvas.style.opacity = '0';
      return;
    }

    const maxGapM = mode === 'on' ? 34.0 : 24.0;
    const sinY = Math.sin(phys.yaw), cosY = Math.cos(phys.yaw);
    const fwdX = sinY, fwdZ = cosY;
    const rgtX = -cosY, rgtZ = sinY;

    const arrows = [];
    for (let i = 0; i < aiCars.cars.length; i++) {
      const c = aiCars.cars[i];
      if (!c) continue;
      const dx = c.worldX - phys.x;
      const dz = c.worldZ - phys.z;
      const along = dx * fwdX + dz * fwdZ;   // + = rival ahead, - = behind
      const across = dx * rgtX + dz * rgtZ;  // + = rival to RIGHT, - = LEFT
      // Hide cars clearly visible ahead in the forward windshield (> 5.6 m nose-ahead)
      if (along > 5.6) continue;
      if (Math.abs(across) > 15.0) continue;

      // Edge-to-edge car footprint clearance (4.96 m long x 1.92 m wide)
      const gapLong = Math.max(0, Math.abs(along) - 4.96);
      const gapLat = Math.max(0, Math.abs(across) - 1.92);
      const gapM = Math.hypot(gapLong, gapLat);
      if (gapM > maxGapM) continue;

      // Fade smoothly as rival pulls cleanly ahead of front wing or approaches outer range limit
      const fwdFade = along > 2.6 ? Math.max(0, 1 - (along - 2.6) / 3.0) : 1.0;
      const distFadeStart = maxGapM * 0.72;
      const distFade = gapM > distFadeStart
        ? Math.max(0, 1 - (gapM - distFadeStart) / (maxGapM - distFadeStart))
        : 1.0;
      const vis = fwdFade * distFade;
      if (vis < 0.04) continue;

      // Bearing in canvas space (+X = right, +Y = behind/down)
      const bearing = Math.atan2(-along, across);
      arrows.push({ bearing, gapM, vis });
    }

    if (!arrows.length) {
      this.proxCanvas.style.opacity = '0';
      if (this._proxHasDrawn) {
        this.proxCtx.setTransform(1, 0, 0, 1, 0, 0);
        this.proxCtx.clearRect(0, 0, this.proxCanvas.width, this.proxCanvas.height);
        this._proxHasDrawn = false;
      }
      return;
    }

    this.proxCanvas.style.opacity = '1';
    this._proxHasDrawn = true;

    // Sort farthest -> closest so urgent RED/ORANGE arrows always render crisp on top
    arrows.sort((a, b) => b.gapM - a.gapM);

    const ctx = this.proxCtx;
    const dprX = this.proxCanvas.width / 520;
    const dprY = this.proxCanvas.height / 260;
    ctx.setTransform(dprX, 0, 0, dprY, 0, 0);
    ctx.clearRect(0, 0, 520, 260);

    // Wide halo-hugging orbit ellipse centered over the cockpit opening
    const cx = 260;
    const cy = 130;
    const rx = 206;
    const ry = 88;

    // Smooth 4-tier proximity color ramp: White (far) -> Yellow -> Orange -> Red (wheel-to-wheel!)
    const lerpRgb = (a, b, t) => [
      Math.round(a[0] + (b[0] - a[0]) * t),
      Math.round(a[1] + (b[1] - a[1]) * t),
      Math.round(a[2] + (b[2] - a[2]) * t),
    ];
    const cRed    = [255,  38,  56];
    const cOrange = [255, 140,  26];
    const cYellow = [255, 214,  41];
    const cWhite  = [244, 248, 255];

    for (let i = 0; i < arrows.length; i++) {
      const a = arrows[i];
      const g = a.gapM;
      let rgb;
      let baseAlpha;
      let scale;
      let glowAlpha = 0;
      let glowBlur = 6;

      if (g <= 1.8) {
        rgb = cRed;
        baseAlpha = 0.96;
        scale = 1.14 + (g < 0.9 ? Math.sin(timeSec * 14) * 0.045 : 0);
        glowAlpha = 0.62;
        glowBlur = 13;
      } else if (g <= 5.0) {
        const t = (g - 1.8) / 3.2;
        rgb = lerpRgb(cRed, cOrange, t);
        baseAlpha = 0.95 - t * 0.07;
        scale = 1.13 - t * 0.08;
        glowAlpha = 0.56 - t * 0.22;
        glowBlur = 12 - t * 3;
      } else if (g <= 10.0) {
        const t = (g - 5.0) / 5.0;
        rgb = lerpRgb(cOrange, cYellow, t);
        baseAlpha = 0.88 - t * 0.10;
        scale = 1.05 - t * 0.08;
        glowAlpha = 0.32 - t * 0.14;
        glowBlur = 8;
      } else if (g <= 15.5) {
        const t = (g - 10.0) / 5.5;
        rgb = lerpRgb(cYellow, cWhite, t);
        baseAlpha = 0.78 - t * 0.18;
        scale = 0.97 - t * 0.09;
        glowAlpha = 0.14 * (1 - t);
        glowBlur = 6;
      } else {
        rgb = cWhite;
        baseAlpha = 0.60;
        scale = 0.88;
      }

      const alpha = Math.max(0.05, Math.min(0.98, baseAlpha * a.vis));
      const px = cx + Math.cos(a.bearing) * rx;
      const py = cy + Math.sin(a.bearing) * ry;

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(a.bearing);
      ctx.scale(scale, scale);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      // Dark contrast shadow (or warm urgency glow for Orange/Red!)
      if (glowAlpha > 0.08) {
        ctx.shadowColor = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${(glowAlpha * a.vis).toFixed(2)})`;
        ctx.shadowBlur = glowBlur;
      } else {
        ctx.shadowColor = `rgba(0, 0, 0, ${(0.72 * a.vis).toFixed(2)})`;
        ctx.shadowBlur = 7;
      }

      // 1) Bold outer open chevron bracket (>) pointing outward toward rival
      ctx.fillStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha.toFixed(2)})`;
      ctx.strokeStyle = `rgba(4, 8, 14, ${(0.52 * alpha).toFixed(2)})`;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(11.5, 0);
      ctx.lineTo(-6.8, -17.2);
      ctx.lineTo(-11.2, -13.0);
      ctx.lineTo(2.4, 0);
      ctx.lineTo(-11.2, 13.0);
      ctx.lineTo(-6.8, 17.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // 2) Nested solid directional inner triangle (▸) inside the chevron mouth
      ctx.shadowBlur = 0;
      ctx.fillStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${(alpha * 0.78).toFixed(2)})`;
      ctx.beginPath();
      ctx.moveTo(-1.2, 0);
      ctx.lineTo(-12.6, -6.8);
      ctx.lineTo(-12.6, 6.8);
      ctx.closePath();
      ctx.fill();

      ctx.restore();
    }
  }
}
