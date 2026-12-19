/**
 * Interactive visual keyboard layout for the Controls dialog.
 * Renders a recognizable QWERTY + inverted-T Arrow keyboard that updates live
 * for every driving preset (including one-handed Arrows and WASD) and custom keybinds.
 */
import { ACTION_DEFS, KEY_PRESETS, formatKeyCode } from '../input/keyBindings.js';

// Concise keycap action labels that stay legible inside a 1u keycap
const CAP_TAGS = {
  throttle: 'GAS',
  brake: 'BRK',
  steerLeft: 'LEFT',
  steerRight: 'RIGHT',
  shift: 'SHIFT',
  drs: 'AERO',
  ers: 'BOOST',
  camera: 'CAM',
  lookBack: 'REAR',
  replay: 'RPLY',
  pit: 'PIT',
  standings: 'GRID',
  racingLine: 'LINE',
  ghost: 'GHST',
  nameTags: 'TAGS',
  tireView: 'TIRES',
  hudMode: 'HUD',
  setup: 'SETUP',
  pause: 'PAUSE',
  perf: 'FPS',
  reset: 'RESET',
  mute: 'MUTE',
  engineSound: 'AUDIO',
};

const CAT_OF = {
  throttle: 'drive',
  brake: 'drive',
  steerLeft: 'drive',
  steerRight: 'drive',
  ers: 'perf',
  drs: 'perf',
  shift: 'perf',
  camera: 'race',
  lookBack: 'race',
  replay: 'race',
  pit: 'race',
  standings: 'race',
  racingLine: 'race',
  ghost: 'race',
  nameTags: 'race',
  tireView: 'sys',
  hudMode: 'sys',
  setup: 'sys',
  pause: 'sys',
  perf: 'sys',
  reset: 'sys',
  mute: 'sys',
  engineSound: 'sys',
};

// Proportional key widths (in standard 1u key units) — every main row sums to 14.5u for true QWERTY stagger
const MAIN_ROWS = [
  [
    { code: 'Tab', cap: 'Tab', u: 1.5 },
    { code: 'KeyQ', cap: 'Q', u: 1 },
    { code: 'KeyW', cap: 'W', u: 1 },
    { code: 'KeyE', cap: 'E', u: 1 },
    { code: 'KeyR', cap: 'R', u: 1 },
    { code: 'KeyT', cap: 'T', u: 1 },
    { code: 'KeyY', cap: 'Y', u: 1 },
    { code: 'KeyU', cap: 'U', u: 1 },
    { code: 'KeyI', cap: 'I', u: 1 },
    { code: 'KeyO', cap: 'O', u: 1 },
    { code: 'KeyP', cap: 'P', u: 1 },
    { code: 'BracketLeft', cap: '[', u: 1 },
    { code: 'BracketRight', cap: ']', u: 1 },
    { code: 'Backslash', cap: '\\', u: 1 },
  ],
  [
    { code: 'CapsLock', cap: 'Caps', u: 1.75, inert: true },
    { code: 'KeyA', cap: 'A', u: 1 },
    { code: 'KeyS', cap: 'S', u: 1 },
    { code: 'KeyD', cap: 'D', u: 1 },
    { code: 'KeyF', cap: 'F', u: 1 },
    { code: 'KeyG', cap: 'G', u: 1 },
    { code: 'KeyH', cap: 'H', u: 1 },
    { code: 'KeyJ', cap: 'J', u: 1 },
    { code: 'KeyK', cap: 'K', u: 1 },
    { code: 'KeyL', cap: 'L', u: 1 },
    { code: 'Semicolon', cap: ';', u: 1 },
    { code: 'Quote', cap: "'", u: 1 },
    { code: 'Enter', cap: 'Enter', u: 1.75 },
  ],
  [
    { code: 'ShiftLeft', cap: 'L-Shift', u: 2.25 },
    { code: 'KeyZ', cap: 'Z', u: 1 },
    { code: 'KeyX', cap: 'X', u: 1 },
    { code: 'KeyC', cap: 'C', u: 1 },
    { code: 'KeyV', cap: 'V', u: 1 },
    { code: 'KeyB', cap: 'B', u: 1 },
    { code: 'KeyN', cap: 'N', u: 1 },
    { code: 'KeyM', cap: 'M', u: 1 },
    { code: 'Comma', cap: ',', u: 1 },
    { code: 'Period', cap: '.', u: 1 },
    { code: 'Slash', cap: '/', u: 1 },
    { code: 'ShiftRight', cap: 'R-Shift', u: 2.25 },
  ],
  [
    { code: 'ControlLeft', cap: 'Ctrl', u: 1.5 },
    { code: 'AltLeft', cap: 'Alt', u: 1.5 },
    { code: 'Space', cap: 'Space', u: 8.5 },
    { code: 'AltRight', cap: 'Alt', u: 1.5 },
    { code: 'ControlRight', cap: 'Ctrl', u: 1.5 },
  ],
];

function presetSummary(kb) {
  const id = kb.getActivePresetId();
  const thr = kb.label('throttle');
  const brk = kb.label('brake');
  const l = kb.label('steerLeft');
  const r = kb.label('steerRight');
  const ers = kb.label('ers');
  const drs = kb.label('drs');
  const sh = kb.label('shift');
  if (id === 'arrows') {
    return `One-Hand Right (Arrows): ${thr} Gas · ${brk} Brake · ${l} ${r} Steer · ${ers} Boost · ${drs} Aero`;
  }
  if (id === 'wasd') {
    return `One-Hand Left (WASD): ${thr} Gas · ${brk} Brake · ${l} ${r} Steer · ${ers} Boost · ${drs} Aero · ${sh} Shift`;
  }
  const preset = KEY_PRESETS[id];
  const title = preset ? preset.name : 'Custom Layout';
  const altNote = kb.arrowAltEnabled ? ' · ↑↓←→ Arrows also active for one-hand play' : '';
  return `${title}: ${thr} Gas · ${brk} Brake · ${l} ${r} Steer · ${ers} Boost${altNote}`;
}

function buildBindingMap(kb) {
  const map = new Map();
  map.set('Escape', {
    actionId: 'menu',
    tag: 'MENU',
    label: 'Pause / Back / Menu',
    cat: 'sys',
    hold: false,
    isAlt: false,
  });
  for (const def of ACTION_DEFS) {
    const code = kb.get(def.id);
    if (!code) continue;
    map.set(code, {
      actionId: def.id,
      tag: CAP_TAGS[def.id] || def.short.toUpperCase(),
      label: def.label,
      cat: CAT_OF[def.id] || 'sys',
      hold: def.hold,
      isAlt: false,
    });
  }
  if (kb.arrowAltEnabled) {
    const altArrows = [
      ['ArrowUp', 'throttle', 'GAS', 'Throttle (One-Hand Arrow Alt)'],
      ['ArrowDown', 'brake', 'BRK', 'Brake / Reverse (One-Hand Arrow Alt)'],
      ['ArrowLeft', 'steerLeft', 'LEFT', 'Steer Left (One-Hand Arrow Alt)'],
      ['ArrowRight', 'steerRight', 'RIGHT', 'Steer Right (One-Hand Arrow Alt)'],
    ];
    for (const [code, actionId, tag, label] of altArrows) {
      if (!map.has(code)) {
        map.set(code, { actionId, tag, label, cat: 'drive', hold: true, isAlt: true });
      }
    }
  }
  return map;
}

function makeKeyCap(spec, bind, onFocusInfo) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'kb-cap';
  if (spec.u) el.style.flexGrow = String(spec.u);
  if (spec.inert) el.classList.add('is-inert');

  const top = document.createElement('span');
  top.className = 'kb-cap-key mono';
  top.textContent = spec.cap || formatKeyCode(spec.code);
  el.appendChild(top);

  if (bind) {
    el.classList.add('is-bound', `cat-${bind.cat}`);
    if (bind.isAlt) el.classList.add('is-alt');
    const sub = document.createElement('span');
    sub.className = 'kb-cap-act';
    sub.textContent = bind.tag;
    el.appendChild(sub);
    const full = `${formatKeyCode(spec.code)} — ${bind.label}${bind.hold ? ' (Hold)' : ''}`;
    el.title = full;
    el.setAttribute('aria-label', full);
    el.addEventListener('mouseenter', () => onFocusInfo(full));
    el.addEventListener('focus', () => onFocusInfo(full));
  } else {
    el.tabIndex = -1;
    el.setAttribute('aria-hidden', 'true');
  }
  return el;
}

/**
 * Renders the visual keyboard diagram inside `containerEl` and wires hover/focus readouts to `readoutEl`.
 */
export function renderKeyboardLayout(containerEl, readoutEl, kb) {
  if (!containerEl || !kb) return;
  const map = buildBindingMap(kb);
  const defaultMsg = presetSummary(kb);

  const setReadout = (msg) => {
    if (readoutEl) readoutEl.textContent = msg || defaultMsg;
  };
  setReadout(defaultMsg);

  containerEl.replaceChildren();

  // Top utility row: Esc key on left + clean color legend + Gamepad note on right
  const topRow = document.createElement('div');
  topRow.className = 'kb-top-row';
  const escCap = makeKeyCap({ code: 'Escape', cap: 'Esc' }, map.get('Escape'), setReadout);
  escCap.classList.add('kb-cap-esc');
  topRow.appendChild(escCap);

  const legend = document.createElement('div');
  legend.className = 'kb-legend';
  legend.innerHTML =
    '<span class="kb-leg"><i class="dot-drive"></i>Driving</span>' +
    '<span class="kb-leg"><i class="dot-perf"></i>Boost &amp; Aero</span>' +
    '<span class="kb-leg"><i class="dot-race"></i>Race &amp; Camera</span>' +
    '<span class="kb-leg"><i class="dot-sys"></i>System</span>' +
    '<span class="kb-leg kb-leg-gp mono">GAMEPAD AUTO-DETECTED</span>';
  topRow.appendChild(legend);
  containerEl.appendChild(topRow);

  // Main keyboard deck: QWERTY block (left) + Inverted-T Arrow cluster (right)
  const deck = document.createElement('div');
  deck.className = 'kb-deck';

  const mainBlock = document.createElement('div');
  mainBlock.className = 'kb-main';
  for (const row of MAIN_ROWS) {
    const rowEl = document.createElement('div');
    rowEl.className = 'kb-row';
    for (const spec of row) {
      rowEl.appendChild(makeKeyCap(spec, map.get(spec.code), setReadout));
    }
    mainBlock.appendChild(rowEl);
  }
  deck.appendChild(mainBlock);

  // Right-hand cluster: One-hand Arrows callout tag above inverted-T ↑ / ← ↓ →
  const arrowCluster = document.createElement('div');
  arrowCluster.className = 'kb-arrows';

  const arrowTag = document.createElement('div');
  arrowTag.className = 'kb-arrow-tag';
  const activePreset = kb.getActivePresetId();
  arrowTag.innerHTML = activePreset === 'arrows'
    ? '<strong class="is-on">ONE-HAND</strong><span>RIGHT HAND</span>'
    : kb.arrowAltEnabled
      ? '<strong>ARROWS ON</strong><span>ONE-HAND READY</span>'
      : '<span>ARROWS</span><span>ALT OFF</span>';
  arrowCluster.appendChild(arrowTag);

  const arrowTop = document.createElement('div');
  arrowTop.className = 'kb-arrow-row';
  arrowTop.appendChild(document.createElement('span'));
  arrowTop.appendChild(makeKeyCap({ code: 'ArrowUp', cap: '↑' }, map.get('ArrowUp'), setReadout));
  arrowTop.appendChild(document.createElement('span'));

  const arrowBot = document.createElement('div');
  arrowBot.className = 'kb-arrow-row';
  arrowBot.appendChild(makeKeyCap({ code: 'ArrowLeft', cap: '←' }, map.get('ArrowLeft'), setReadout));
  arrowBot.appendChild(makeKeyCap({ code: 'ArrowDown', cap: '↓' }, map.get('ArrowDown'), setReadout));
  arrowBot.appendChild(makeKeyCap({ code: 'ArrowRight', cap: '→' }, map.get('ArrowRight'), setReadout));

  arrowCluster.append(arrowTop, arrowBot);
  deck.appendChild(arrowCluster);

  deck.addEventListener('mouseleave', () => setReadout(defaultMsg));
  containerEl.appendChild(deck);
}
