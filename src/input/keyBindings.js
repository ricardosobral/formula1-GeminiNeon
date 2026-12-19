/**
 * Customizable Keyboard Bindings & Accessibility Presets for Formula 1 GeminiNeon.
 *
 * Default layout: Classic two-hand F1 split — Q (Throttle), A (Brake), O (Steer Left), P (Steer Right).
 * Previously bound shortcuts overwritten by O/P steering are cleanly remapped:
 *   - Garage Setup Hub: O -> U (SetUp)
 *   - Quick Pause:      P -> K (plus Esc always opens Pause / Main Menu)
 *
 * Includes 1-click accessibility presets (Arrows ↑↓←→ single-hand, Q/A + O/P, WASD, Legacy Q/A + ,/.),
 * automatic conflict swapping on rebind, and persistent localStorage saving.
 */

const STORAGE_KEY = 'f1_gn_keybindings_v1';

export const ACTION_DEFS = [
  { id: 'throttle',   label: 'Throttle',             short: 'Throttle',       group: 'drive',  hold: true },
  { id: 'brake',      label: 'Brake / Reverse',      short: 'Brake',          group: 'drive',  hold: true },
  { id: 'steerLeft',  label: 'Steer Left',           short: 'Left',           group: 'drive',  hold: true },
  { id: 'steerRight', label: 'Steer Right',          short: 'Right',          group: 'drive',  hold: true },
  { id: 'shift',      label: 'Shift Gears',          short: 'Shift Gears',    group: 'drive',  hold: false },
  { id: 'drs',        label: 'Active Aero (SM)',     short: 'Straight Mode',  group: 'drive',  hold: false },
  { id: 'ers',        label: 'ERS Boost / Overtake', short: 'Boost / OT',     group: 'drive',  hold: true },
  { id: 'camera',     label: 'Cycle Camera',         short: 'Camera',         group: 'race',   hold: false },
  { id: 'lookBack',   label: 'Look Back (Rear View)',short: 'Look Back',      group: 'race',   hold: true },
  { id: 'replay',     label: 'Full-Race TV Replay',  short: 'Replay',         group: 'race',   hold: false },
  { id: 'pit',        label: 'Box / Pit Stop',       short: 'Box / Pit',      group: 'race',   hold: false },
  { id: 'standings',  label: 'Standings Tower',      short: 'Standings',      group: 'race',   hold: false },
  { id: 'racingLine', label: 'Racing Line',          short: 'Racing Line',    group: 'race',   hold: false },
  { id: 'ghost',      label: 'Best-Lap Ghost',       short: 'Ghost',          group: 'race',   hold: false },
  { id: 'nameTags',   label: 'Driver Names',         short: 'Names',          group: 'race',   hold: false },
  { id: 'tireView',   label: 'Tire Display',         short: 'Tires',          group: 'system', hold: false },
  { id: 'hudMode',    label: 'HUD Mode',             short: 'HUD Mode',       group: 'system', hold: false },
  { id: 'setup',      label: 'Garage Setup Hub',     short: 'Car Setup',      group: 'system', hold: false },
  { id: 'pause',      label: 'Quick Pause',          short: 'Pause',          group: 'system', hold: false },
  { id: 'perf',       label: 'Perf Profiler',        short: 'Perf',           group: 'system', hold: false },
  { id: 'reset',      label: 'Reset On Track',       short: 'Reset',          group: 'system', hold: false },
  { id: 'mute',       label: 'Mute / Unmute Audio',  short: 'Mute',           group: 'system', hold: false },
  { id: 'engineSound',label: 'Change Engine Sound',  short: 'Engine Sound',   group: 'system', hold: false },
];

export const DEFAULT_BINDINGS = {
  throttle:   'KeyQ',
  brake:      'KeyA',
  steerLeft:  'KeyO',
  steerRight: 'KeyP',
  shift:      'Space',
  drs:        'Tab',
  ers:        'KeyW',
  camera:     'KeyC',
  lookBack:   'KeyZ',
  replay:     'KeyV',
  pit:        'KeyB',
  standings:  'KeyT',
  racingLine: 'KeyL',
  ghost:      'KeyG',
  nameTags:   'KeyJ',
  tireView:   'KeyY',
  hudMode:    'KeyH',
  setup:      'KeyU', // remapped from overwritten KeyO
  pause:      'KeyK', // remapped from overwritten KeyP
  perf:       'KeyF',
  reset:      'KeyR',
  mute:       'KeyM',
  engineSound: 'KeyN',
};

export const KEY_PRESETS = {
  qaop: {
    id: 'qaop',
    name: 'Q/A + O/P (Default)',
    desc: 'Classic two-hand F1 layout — Q/A pedals, O/P steering',
    overrides: {
      throttle: 'KeyQ',
      brake: 'KeyA',
      steerLeft: 'KeyO',
      steerRight: 'KeyP',
      ers: 'KeyW',
      drs: 'Tab',
    },
  },
  arrows: {
    id: 'arrows',
    name: 'Arrows ↑↓←→ (One-Hand Right)',
    desc: 'One-hand right-side driving — Arrows to drive, Right Shift boost, / Straight Mode',
    overrides: {
      throttle: 'ArrowUp',
      brake: 'ArrowDown',
      steerLeft: 'ArrowLeft',
      steerRight: 'ArrowRight',
      ers: 'ShiftRight',
      drs: 'Slash',
    },
  },
  wasd: {
    id: 'wasd',
    name: 'WASD (One-Hand Left)',
    desc: 'One-hand left-side driving — W/S pedals, A/D steering, Left Shift boost, Tab Straight Mode',
    overrides: {
      throttle: 'KeyW',
      brake: 'KeyS',
      steerLeft: 'KeyA',
      steerRight: 'KeyD',
      ers: 'ShiftLeft',
      drs: 'Tab',
    },
  },
  legacy: {
    id: 'legacy',
    name: 'Q/A + ,/.',
    desc: 'Two-hand comma / period steering layout',
    overrides: {
      throttle: 'KeyQ',
      brake: 'KeyA',
      steerLeft: 'Comma',
      steerRight: 'Period',
      ers: 'KeyW',
      drs: 'Tab',
    },
  },
};

const SPECIAL_LABELS = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Space: 'Space',
  Tab: 'Tab',
  Enter: 'Enter',
  NumpadEnter: 'Num↵',
  Backspace: 'Bksp',
  Escape: 'Esc',
  ShiftLeft: 'L-Shift',
  ShiftRight: 'R-Shift',
  ControlLeft: 'L-Ctrl',
  ControlRight: 'R-Ctrl',
  AltLeft: 'L-Alt',
  AltRight: 'R-Alt',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Semicolon: ';',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Minus: '-',
  Equal: '=',
  Backquote: '`',
  Pause: 'Pause',
  Home: 'Home',
  End: 'End',
  PageUp: 'PgUp',
  PageDown: 'PgDn',
  Insert: 'Ins',
  Delete: 'Del',
};

export function formatKeyCode(code) {
  if (!code || typeof code !== 'string') return '—';
  if (SPECIAL_LABELS[code]) return SPECIAL_LABELS[code];
  if (code.startsWith('Key') && code.length === 4) return code.slice(3);
  if (code.startsWith('Digit') && code.length === 6) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num${code.slice(6)}`;
  return code;
}

export function isValidBindCode(code) {
  if (typeof code !== 'string' || !code || code.length > 24) return false;
  if (code === 'Escape' || code === 'MetaLeft' || code === 'MetaRight' || code === 'OSLeft' || code === 'OSRight') {
    return false;
  }
  return true;
}

// Keys handed to an action whose usual key is already taken
const SPARE_KEYS = ['KeyU', 'KeyK', 'KeyI', 'KeyJ', 'KeyX', 'KeyY', 'Semicolon', 'Quote', 'Slash', 'KeyZ'];

export class KeyBindingsManager {
  constructor() {
    this.bindings = { ...DEFAULT_BINDINGS };
    this.arrowAltEnabled = true; // Accessibility: arrow keys remain active as secondary driving alternate!
    this.load();
  }

  load() {
    try {
      const raw = typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const src = parsed.bindings && typeof parsed.bindings === 'object' ? parsed.bindings : parsed;
        const next = { ...DEFAULT_BINDINGS };
        const added = []; // actions that did not exist yet when these keys were saved
        for (const def of ACTION_DEFS) {
          if (isValidBindCode(src[def.id])) next[def.id] = src[def.id];
          else added.push(def.id);
        }
        // Never let a new action share a key the player already gave to something else
        for (const id of added) {
          const taken = new Set(ACTION_DEFS.filter((d) => d.id !== id).map((d) => next[d.id]));
          if (taken.has(next[id])) next[id] = SPARE_KEYS.find((k) => !taken.has(k)) || next[id];
        }
        this.bindings = next;
        if (typeof parsed.arrowAltEnabled === 'boolean') {
          this.arrowAltEnabled = parsed.arrowAltEnabled;
        }
      }
    } catch {
      this.bindings = { ...DEFAULT_BINDINGS };
    }
  }

  save() {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          version: 1,
          arrowAltEnabled: this.arrowAltEnabled,
          bindings: this.bindings,
        })
      );
    } catch {
      // ignore quota/private-mode errors
    }
  }

  get(actionId) {
    return this.bindings[actionId] || DEFAULT_BINDINGS[actionId] || '';
  }

  label(actionId) {
    return formatKeyCode(this.get(actionId));
  }

  matches(actionId, code) {
    return this.bindings[actionId] === code;
  }

  /** Detect whether current driving bindings match a built-in preset, or 'custom' */
  getActivePresetId() {
    for (const [id, preset] of Object.entries(KEY_PRESETS)) {
      const ok = Object.entries(preset.overrides).every(([k, v]) => this.bindings[k] === v);
      if (ok) return id;
    }
    return 'custom';
  }

  /** Apply a named preset (e.g. 'qaop', 'arrows', 'wasd', 'legacy'), resolving any cross-action collisions cleanly */
  applyPreset(presetId) {
    const preset = KEY_PRESETS[presetId];
    if (!preset) return false;
    const prev = { ...this.bindings };
    const next = { ...prev, ...preset.overrides };

    // If any non-preset action collided with a newly assigned preset key, move it back to its default or a free key
    const presetKeys = new Set(Object.keys(preset.overrides));
    const usedByPreset = new Set(Object.values(preset.overrides));

    for (const def of ACTION_DEFS) {
      if (presetKeys.has(def.id)) continue;
      if (usedByPreset.has(next[def.id])) {
        const defCode = DEFAULT_BINDINGS[def.id];
        const taken = new Set(Object.values(next));
        if (!usedByPreset.has(defCode) && !taken.has(defCode)) {
          next[def.id] = defCode;
        } else {
          const free = SPARE_KEYS.find((k) => !usedByPreset.has(k) && !taken.has(k));
          if (free) next[def.id] = free;
        }
      }
    }

    this.bindings = next;
    this.save();
    return true;
  }

  /** Rebind a single action; automatically swaps if another action already held `newCode` */
  rebind(actionId, newCode) {
    if (!(actionId in DEFAULT_BINDINGS)) return { ok: false, reason: 'invalid_action' };
    if (!isValidBindCode(newCode)) return { ok: false, reason: 'reserved_key' };

    const oldCode = this.bindings[actionId];
    if (oldCode === newCode) return { ok: true, swappedWith: null };

    let swappedWith = null;
    for (const def of ACTION_DEFS) {
      if (def.id !== actionId && this.bindings[def.id] === newCode) {
        this.bindings[def.id] = oldCode;
        swappedWith = def;
        break;
      }
    }
    this.bindings[actionId] = newCode;
    this.save();
    return { ok: true, swappedWith };
  }

  resetDefaults() {
    this.bindings = { ...DEFAULT_BINDINGS };
    this.arrowAltEnabled = true;
    this.save();
  }

  /** Return true if an arrow key is NOT already explicitly bound to a non-driving action */
  _canUseArrowAlt(arrowCode, driveActionId) {
    if (!this.arrowAltEnabled) return false;
    for (const def of ACTION_DEFS) {
      if (def.id !== driveActionId && this.bindings[def.id] === arrowCode) return false;
    }
    return true;
  }

  isDriveHeld(keysSet, actionId) {
    const primary = this.bindings[actionId];
    if (primary && keysSet.has(primary)) return true;
    const altMap = {
      throttle: 'ArrowUp',
      brake: 'ArrowDown',
      steerLeft: 'ArrowLeft',
      steerRight: 'ArrowRight',
    };
    const alt = altMap[actionId];
    if (alt && this._canUseArrowAlt(alt, actionId) && keysSet.has(alt)) return true;
    return false;
  }

  /** Keys whose browser default scrolling/focus jump should be prevented while racing */
  shouldPreventDefault(code) {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(code)) {
      return true;
    }
    return Object.values(this.bindings).includes(code) && (code === 'Slash' || code === 'Quote');
  }
}
