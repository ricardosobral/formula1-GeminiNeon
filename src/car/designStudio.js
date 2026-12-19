/**
 * The Design Studio: car-studio.html?designer=1, styled in the same flat near-black / red-line / yellow-CTA
 * visual language as the home screen and Garage.
 *
 * Message protocol with the parent game (when opened in an iframe from Garage):
 *   studio -> game   f1-designer-ready
 *   game   -> studio f1-designer-init       { design, activeId, designs, startFresh, canChat, why }
 *   studio -> game   f1-designer-chat       { id, body }
 *   game   -> studio f1-designer-chat-reply { id, status, json }
 *   studio -> game   f1-designer-save       { design, activeId, designs, close }
 *   studio -> game   f1-designer-library    { activeId, designs }
 *   studio -> game   f1-designer-close
 *
 * Opened directly (standalone), it reads/writes the multi-design library in localStorage and calls /api/designer.
 */
import * as THREE from 'three';
import {
  DEFAULT_DESIGN, FINISHES, AREAS, LAYER_TYPES, HELMET_PATTERNS, MAX_LAYERS, MAX_SAVED_DESIGNS,
  SPONSORS, SPONSOR_PLACES, DECAL_PLACES, SPONSOR_INKS, MARK_STYLES, MARK_EMBLEMS, cleanMark, cleanDecal, decalsOf,
  sanitizeDesign, optimiseDesign, encodeDesign, designSwatch,
  newDesignId, normalizeDesignLibrary, loadLocalDesignLibrary, saveLocalDesignLibrary,
} from './customDesign.js';
import { DECAL_SLOTS, preloadDesignDecals } from './teamDecals.js';
import { setCustomDesign } from './carModel.js';
import { initTabSounds } from '../ui/uiSound.js';

const PANEL_W = 424;
const SHEET_H = 0.48;

const CSS = `
:root {
  --ds-bg: #0b0f17;
  --ds-panel: rgba(11, 14, 20, 0.97);
  --ds-surface: rgba(255, 255, 255, 0.035);
  --ds-line: rgba(255, 255, 255, 0.14);
  --ds-line-soft: rgba(255, 255, 255, 0.09);
  --ds-text: #e8edf6;
  --ds-dim: #93a0b2;
  --ds-red: #ff1e2d;
  --ds-yellow: #ffc928;
  --ds-yellow-hover: #ffdb6b;
  --ds-sb-thumb: #4a5568;
  --ds-sb-track: #0d121b;
}

body { background: var(--ds-bg) !important; color: var(--ds-text); }

/* Custom dark scrollbars across the studio (standard + WebKit fallback) */
.ds-scroll, #ds-text, #ds-log, .ds-body {
  scrollbar-color: var(--ds-sb-thumb) var(--ds-sb-track);
  scrollbar-width: thin;
}
@supports not (scrollbar-color: auto) {
  .ds-scroll, #ds-text, #ds-log, .ds-body { scrollbar-width: auto; }
  .ds-scroll::-webkit-scrollbar, #ds-text::-webkit-scrollbar, #ds-log::-webkit-scrollbar, .ds-body::-webkit-scrollbar { width: 7px; height: 7px; }
  .ds-scroll::-webkit-scrollbar-track, #ds-text::-webkit-scrollbar-track, #ds-log::-webkit-scrollbar-track, .ds-body::-webkit-scrollbar-track { background: var(--ds-sb-track); }
  .ds-scroll::-webkit-scrollbar-thumb, #ds-text::-webkit-scrollbar-thumb, #ds-log::-webkit-scrollbar-thumb, .ds-body::-webkit-scrollbar-thumb { background: var(--ds-sb-thumb); border-radius: 3px; }
  .ds-scroll::-webkit-scrollbar-thumb:hover, #ds-text::-webkit-scrollbar-thumb:hover, #ds-log::-webkit-scrollbar-thumb:hover, .ds-body::-webkit-scrollbar-thumb:hover { background: #64748b; }
}

/* Reset inherited car-studio.html button/select chrome inside Designer */
#ds-topbar button, #ds-panel button, #ds-pop button, dialog.ds-dlg button {
  font-family: inherit;
  border-radius: 3px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  background: rgba(255, 255, 255, 0.05);
  color: #dbe2ea;
  font-size: 12px;
  font-weight: 700;
  padding: 7px 12px;
  cursor: pointer;
  transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}
#ds-topbar button:hover, #ds-panel button:hover, #ds-pop button:hover, dialog.ds-dlg button:hover {
  background: rgba(255, 255, 255, 0.11);
  border-color: rgba(255, 255, 255, 0.42);
  color: #fff;
}
#ds-topbar button:focus-visible, #ds-panel button:focus-visible, #ds-pop button:focus-visible,
dialog.ds-dlg button:focus-visible, #ds-name:focus-visible, #ds-text:focus-visible {
  outline: 2px solid var(--ds-yellow);
  outline-offset: 2px;
}
button:disabled { opacity: 0.42; cursor: default; pointer-events: none; }

/* ---- Top-left Back button + Camera angle buttons (matching Home & Garage style) ---- */
#ds-topbar {
  position: fixed;
  top: 14px;
  left: 14px;
  z-index: 22;
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  max-width: calc(100vw - ${PANEL_W + 28}px);
}
#ds-back {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 8px 14px;
  background: rgba(11, 14, 20, 0.90);
  border: 1px solid rgba(255, 255, 255, 0.24);
  border-left: 3px solid var(--ds-red);
  color: #fff;
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
#ds-back:hover {
  background: rgba(22, 27, 38, 0.96);
  border-color: rgba(255, 255, 255, 0.55);
  border-left-color: var(--ds-red);
}
.ds-top-sep {
  width: 1px;
  height: 22px;
  background: rgba(255, 255, 255, 0.16);
}
#ds-views {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px;
  background: rgba(11, 14, 20, 0.88);
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 3px;
}
#ds-views button {
  padding: 6px 11px;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 2px;
  background: transparent;
  color: var(--ds-dim);
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
}
#ds-views button:hover { background: rgba(255, 255, 255, 0.06); color: #fff; }
#ds-views button.active {
  background: rgba(255, 255, 255, 0.08);
  color: #fff;
  border-bottom-color: var(--ds-red);
}

/* ---- Right-hand Studio Panel ---- */
#ds-panel {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  width: ${PANEL_W}px;
  z-index: 20;
  display: flex;
  flex-direction: column;
  background: var(--ds-panel);
  border-left: 1px solid var(--ds-line);
  border-top: 3px solid var(--ds-red);
  color: var(--ds-text);
  font-size: 13px;
  box-shadow: -24px 0 60px rgba(0, 0, 0, 0.55);
}
#ds-panel * { box-sizing: border-box; }

#ds-head {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 13px 16px 12px;
  border-bottom: 1px solid var(--ds-line);
}
.ds-head-top {
  display: flex;
  align-items: center;
  gap: 10px;
}
.ds-head-eyebrow {
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.18em;
  color: var(--ds-yellow);
  text-transform: uppercase;
}
.ds-dirty-pill {
  margin-left: auto;
  padding: 2px 7px;
  border-radius: 2px;
  border: 1px solid rgba(255, 201, 40, 0.45);
  background: rgba(255, 201, 40, 0.10);
  color: var(--ds-yellow);
  font-size: 9.5px;
  font-weight: 800;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  visibility: hidden;
}
.ds-dirty-pill.on { visibility: visible; }
#ds-close-x {
  width: 28px;
  height: 28px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 15px;
  line-height: 1;
}
.ds-name-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
}
#ds-name {
  flex: 1;
  min-width: 0;
  padding: 6px 9px;
  border-radius: 3px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.04);
  color: #fff;
  font-size: 17px;
  font-weight: 900;
  font-style: italic;
  letter-spacing: 0.02em;
}
#ds-name:hover { border-color: rgba(255, 255, 255, 0.30); }
#ds-name:focus {
  border-color: var(--ds-yellow);
  background: rgba(255, 255, 255, 0.07);
  outline: none;
}

/* ---- Top-level Studio Tabs (Garage tab bar language) ---- */
#ds-tabs {
  display: flex;
  gap: 4px;
  padding: 0 16px;
  border-bottom: 1px solid var(--ds-line);
  background: rgba(255, 255, 255, 0.015);
}
#ds-tabs button {
  flex: 1;
  padding: 11px 6px 10px;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  background: transparent;
  color: var(--ds-dim);
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  margin-bottom: -1px;
  white-space: nowrap;
}
#ds-tabs button:hover { background: transparent; color: #fff; }
#ds-tabs button.on {
  color: #fff;
  border-bottom-color: var(--ds-red);
}

.ds-body {
  flex: 1;
  overflow-y: auto;
  padding: 14px 16px;
  display: none;
  -webkit-overflow-scrolling: touch;
}
.ds-body.on { display: block; }
#ds-chat.on { display: flex; flex-direction: column; padding: 0; }

/* ---- Team Designer Chat & Upgraded Prompt Box ---- */
#ds-log {
  flex: 1;
  overflow-y: auto;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.ds-msg {
  max-width: 90%;
  padding: 9px 12px;
  border-radius: 3px;
  line-height: 1.46;
  font-size: 12.8px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.ds-msg.me {
  align-self: flex-end;
  background: rgba(255, 201, 40, 0.14);
  border: 1px solid rgba(255, 201, 40, 0.36);
  color: #fff;
}
.ds-msg.ai {
  align-self: flex-start;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.10);
  border-left: 2px solid var(--ds-red);
  color: #e2e8f0;
}
.ds-msg.note {
  align-self: stretch;
  max-width: 100%;
  background: none;
  border: 0;
  padding: 2px 4px;
  color: var(--ds-dim);
  font-size: 11.5px;
  text-align: center;
}
/* ---- Nano Banana generation step card inside chat ---- */
.ds-nb-step {
  align-self: stretch;
  max-width: 100%;
  background: rgba(255, 201, 40, 0.05);
  border: 1px solid rgba(255, 201, 40, 0.24);
  border-left: 3px solid var(--ds-yellow);
  border-radius: 3px;
  padding: 9px 11px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
}
.ds-nb-step.done {
  background: rgba(255, 255, 255, 0.035);
  border-color: rgba(255, 255, 255, 0.14);
  border-left-color: #22c55e;
}
.ds-nb-step.err {
  background: rgba(255, 30, 45, 0.06);
  border-color: rgba(255, 30, 45, 0.28);
  border-left-color: var(--ds-red);
}
.ds-nb-head {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.ds-nb-badge {
  font-size: 9.5px;
  font-weight: 900;
  letter-spacing: 0.10em;
  text-transform: uppercase;
  padding: 2px 6px;
  border-radius: 2px;
  background: var(--ds-yellow);
  color: #0b0f17;
}
.ds-nb-panel {
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.07em;
  text-transform: uppercase;
  padding: 2px 6px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.08);
  color: #e2e8f0;
}
.ds-nb-status {
  margin-left: auto;
  font-size: 10.5px;
  font-weight: 700;
  color: var(--ds-yellow);
  letter-spacing: 0.04em;
}
.ds-nb-step.done .ds-nb-status { color: #4ade80; }
.ds-nb-step.err .ds-nb-status { color: #f87171; }
@keyframes dsNbPulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.45; } }
.ds-nb-step.working .ds-nb-status { animation: dsNbPulse 1.1s ease-in-out infinite; }
.ds-nb-detail {
  color: #cbd5e1;
  font-size: 11.8px;
  line-height: 1.4;
}
.ds-nb-preview {
  position: relative;
  height: 76px;
  border-radius: 3px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 6px 10px;
  overflow: hidden;
}
.ds-nb-preview img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  display: block;
}
.ds-nb-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 10.5px;
  color: var(--ds-dim);
}
.ds-nb-btns {
  display: flex;
  gap: 5px;
}
#ds-panel .ds-nb-btns button {
  padding: 3px 8px;
  font-size: 10.5px;
  font-weight: 700;
}
.ds-shop-art {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  max-width: 100%;
}
.ds-shop-art img {
  height: 20px;
  max-width: 48px;
  object-fit: contain;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.08);
  padding: 1px 3px;
}
.ds-pop-art {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 4px 0 8px;
  padding: 8px;
  border-radius: 3px;
  background: rgba(255, 201, 40, 0.06);
  border: 1px solid rgba(255, 201, 40, 0.24);
}
.ds-pop-art-row {
  display: flex;
  gap: 6px;
}
.ds-pop-art-row input { flex: 1; min-width: 0; }
.ds-pop-art-preview {
  height: 54px;
  border-radius: 3px;
  border: 1px solid rgba(255, 255, 255, 0.15);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 4px 8px;
}
.ds-pop-art-preview img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}
.ds-msg img {
  display: inline-block;
  width: 56px;
  height: 56px;
  object-fit: cover;
  border-radius: 2px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  margin: 0 5px 5px 0;
  vertical-align: top;
}

#ds-send {
  border-top: 1px solid var(--ds-line);
  padding: 12px 14px 14px;
  background: rgba(7, 10, 15, 0.65);
}
.ds-composer {
  display: flex;
  flex-direction: column;
  background: #0d121b;
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 3px;
  transition: border-color 0.14s ease, box-shadow 0.14s ease;
}
.ds-composer:focus-within {
  border-color: rgba(255, 201, 40, 0.68);
  box-shadow: 0 0 0 1px rgba(255, 201, 40, 0.22);
}
#ds-thumbs {
  display: flex;
  gap: 8px;
  padding: 10px 12px 0;
}
#ds-thumbs:empty { display: none; }
#ds-thumbs span { position: relative; }
#ds-thumbs img {
  width: 48px;
  height: 48px;
  object-fit: cover;
  border-radius: 2px;
  border: 1px solid rgba(255, 255, 255, 0.25);
  display: block;
}
#ds-thumbs button {
  position: absolute;
  top: -6px;
  right: -6px;
  width: 19px;
  height: 19px;
  padding: 0;
  border-radius: 50%;
  font-size: 12px;
  line-height: 1;
  background: #0b0e14;
  border: 1px solid rgba(255, 255, 255, 0.35);
  color: #fff;
}
#ds-text {
  field-sizing: content;
  width: 100%;
  height: auto;
  min-block-size: 4.5lh;
  max-block-size: 10lh;
  resize: none;
  border: 0;
  background: transparent;
  color: #fff;
  padding: 11px 13px 8px;
  font: inherit;
  font-size: 13.5px;
  line-height: 1.48;
  overflow-y: auto;
}
#ds-text::placeholder { color: #7c8aa0; }
#ds-text:focus { outline: none; }

.ds-comp-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px 9px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}
#ds-attach {
  padding: 5px 10px;
  font-size: 11.5px;
  background: rgba(255, 255, 255, 0.04);
  border-color: rgba(255, 255, 255, 0.16);
  color: #c3ccd9;
}
#ds-char-hint {
  flex: 1;
  font-size: 10.5px;
  color: #6e7d94;
  text-align: right;
  letter-spacing: 0.03em;
}
#ds-panel #ds-send-btn {
  padding: 6px 16px;
  background: var(--ds-yellow);
  border-color: var(--ds-yellow);
  color: #14171d;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
#ds-panel #ds-send-btn:hover {
  background: var(--ds-yellow-hover);
  border-color: var(--ds-yellow-hover);
  color: #14171d;
}

/* ---- Paint Shop Controls ---- */
.ds-h {
  margin: 16px 0 6px;
  font-size: 10.5px;
  font-weight: 800;
  letter-spacing: 0.16em;
  color: var(--ds-yellow);
  text-transform: uppercase;
}
.ds-h:first-child { margin-top: 2px; }
.ds-row { display: flex; align-items: center; gap: 8px; margin: 7px 0; }
.ds-row label { flex: 0 0 88px; color: var(--ds-dim); font-size: 12px; font-weight: 600; }
.ds-row input[type=text] {
  flex: 1;
  min-width: 0;
  border-radius: 3px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  background: rgba(255, 255, 255, 0.05);
  color: #fff;
  padding: 6px 8px;
  font: inherit;
}
.ds-row input[type=text]:focus { border-color: var(--ds-yellow); outline: none; }
.ds-row input[type=range] { flex: 1; min-width: 0; accent-color: var(--ds-yellow); }
.ds-layer {
  border: 1px solid var(--ds-line-soft);
  border-radius: 3px;
  padding: 8px 10px;
  margin: 7px 0;
  background: var(--ds-surface);
}
.ds-layer.open { border-color: var(--ds-yellow); background: rgba(255, 201, 40, 0.05); }
.ds-layer .top { display: flex; align-items: center; gap: 6px; }
.ds-layer .top button { padding: 4px 8px; }
.ds-layer-name {
  flex: 1;
  text-align: left;
  border: 0 !important;
  background: none !important;
  font-weight: 700;
  color: #fff !important;
  padding: 4px 2px !important;
}
.ds-dot {
  width: 26px;
  height: 26px;
  flex: none;
  padding: 0 !important;
  border-radius: 50% !important;
  border: 2px solid rgba(255, 255, 255, 0.34) !important;
}
.ds-dot:hover { border-color: #fff !important; }
.ds-chips { display: flex; flex-wrap: wrap; gap: 5px; margin: 6px 0; }
.ds-chip {
  padding: 4px 9px !important;
  border-radius: 3px !important;
  border: 1px solid rgba(255, 255, 255, 0.15) !important;
  background: rgba(255, 255, 255, 0.04) !important;
  color: #c3ccd9 !important;
  font-size: 11.5px !important;
  font-weight: 600 !important;
}
.ds-chip:hover { border-color: rgba(255, 255, 255, 0.45) !important; color: #fff !important; }
.ds-chip.on {
  background: var(--ds-yellow) !important;
  border-color: var(--ds-yellow) !important;
  color: #14171d !important;
  font-weight: 800 !important;
}
.ds-wide { width: 100%; margin-top: 8px; padding: 8px !important; text-align: center; }

/* ---- Saved Designs Library Tab ---- */
.ds-saved-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 12px;
}
.ds-saved-count {
  font-size: 10.5px;
  font-weight: 800;
  letter-spacing: 0.14em;
  color: var(--ds-dim);
  text-transform: uppercase;
}
.ds-new-btn {
  background: rgba(255, 201, 40, 0.12) !important;
  border-color: rgba(255, 201, 40, 0.48) !important;
  color: var(--ds-yellow) !important;
  font-size: 11px !important;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
.ds-new-btn:hover {
  background: var(--ds-yellow) !important;
  color: #14171d !important;
}
.ds-saved-list {
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.ds-saved-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  background: var(--ds-surface);
  border: 1px solid var(--ds-line);
  border-top: 2px solid transparent;
  border-radius: 3px;
  cursor: pointer;
  transition: border-color 0.12s ease, background 0.12s ease;
}
.ds-saved-card:hover {
  border-color: rgba(255, 255, 255, 0.36);
  background: rgba(255, 255, 255, 0.06);
}
.ds-saved-card.active {
  border-color: var(--ds-yellow);
  border-top: 3px solid var(--ds-yellow);
  background: rgba(255, 201, 40, 0.08);
}
.ds-saved-swatch {
  height: 36px;
  border-radius: 2px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  position: relative;
}
.ds-saved-num {
  position: absolute;
  top: 5px;
  left: 6px;
  padding: 2px 6px;
  background: rgba(11, 14, 20, 0.84);
  border: 1px solid rgba(255, 255, 255, 0.22);
  border-radius: 2px;
  font-size: 10.5px;
  font-weight: 800;
  color: #fff;
}
.ds-saved-badge {
  position: absolute;
  top: 5px;
  right: 6px;
  padding: 2px 6px;
  background: var(--ds-yellow);
  color: #14171d;
  border-radius: 2px;
  font-size: 9.5px;
  font-weight: 900;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.ds-saved-row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.ds-saved-info { flex: 1; min-width: 0; }
.ds-saved-info strong {
  display: block;
  font-size: 13.5px;
  font-weight: 800;
  color: #fff;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ds-saved-info span {
  display: block;
  font-size: 10.5px;
  color: var(--ds-dim);
  letter-spacing: 0.04em;
}
.ds-saved-acts { display: flex; gap: 4px; }
.ds-saved-acts button { padding: 4px 8px !important; font-size: 11px !important; }
.ds-saved-acts button.del:hover {
  background: rgba(255, 30, 45, 0.22) !important;
  border-color: var(--ds-red) !important;
  color: #fff !important;
}
.ds-empty {
  padding: 24px 14px;
  text-align: center;
  border: 1px dashed rgba(255, 255, 255, 0.16);
  border-radius: 3px;
  color: var(--ds-dim);
  line-height: 1.5;
}
.ds-empty strong { display: block; color: #fff; margin-bottom: 4px; font-size: 14px; font-style: italic; }

/* ---- Floating Paint Popover on Car ---- */
#ds-pop {
  position: fixed;
  z-index: 30;
  display: none;
  width: 274px;
  padding: 12px;
  border-radius: 3px;
  background: rgba(11, 14, 20, 0.90);
  -webkit-backdrop-filter: blur(10px);
  backdrop-filter: blur(10px);
  border: 1px solid rgba(255, 255, 255, 0.22);
  border-top: 3px solid var(--ds-yellow);
  box-shadow: 0 18px 50px rgba(0, 0, 0, 0.65);
  color: var(--ds-text);
  font-size: 12px;
}
#ds-pop.on { display: block; }
.ds-pop-x {
  position: absolute;
  top: 6px;
  right: 6px;
  width: 26px;
  height: 26px;
  padding: 0 !important;
  border: 0 !important;
  background: none !important;
  color: #c3ccd9 !important;
  font-size: 20px !important;
  line-height: 1;
}
.ds-pop-x:hover { background: rgba(255, 255, 255, 0.12) !important; color: #fff !important; }
.ds-pop-title { font-size: 15px; font-weight: 900; font-style: italic; margin-bottom: 8px; padding-right: 28px; color: #fff; }
.ds-pop-sub { margin: 8px 0 0; font-size: 10px; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; color: var(--ds-dim); }
#ds-pop input[type=text] {
  width: 100%;
  margin: 5px 0 2px;
  padding: 6px 8px;
  border-radius: 3px;
  border: 1px solid rgba(255, 255, 255, 0.2);
  background: rgba(255, 255, 255, 0.06);
  color: #fff;
  font-size: 12.5px;
}
.ds-sw { display: inline-block; width: 11px; height: 11px; margin-right: 6px; border-radius: 50%; border: 1px solid rgba(255, 255, 255, 0.5); vertical-align: -1px; }
.ds-paints { display: grid; grid-template-columns: repeat(7, 1fr); gap: 6px; margin: 8px 0 2px; }
.ds-paint { aspect-ratio: 1; padding: 0 !important; border-radius: 50% !important; border: 2px solid rgba(255, 255, 255, 0.18) !important; transition: transform 0.08s; }
.ds-paint:hover { transform: scale(1.16); border-color: #fff !important; }
.ds-paint.on { border-color: #fff !important; box-shadow: 0 0 0 2px #0b0e14, 0 0 0 4px var(--ds-yellow); }
.ds-mix { position: relative; overflow: hidden; background: conic-gradient(#f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00) !important; }
.ds-mix input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
.ds-size { width: 100%; accent-color: var(--ds-yellow); margin: 4px 0; }

#ds-tip {
  position: fixed;
  z-index: 25;
  display: none;
  padding: 5px 10px;
  border-radius: 3px;
  background: rgba(11, 14, 20, 0.90);
  border: 1px solid rgba(255, 255, 255, 0.22);
  color: #fff;
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
  pointer-events: none;
}
#ds-tip.on { display: block; }
#ds-hint {
  position: fixed;
  left: 14px;
  bottom: 14px;
  z-index: 20;
  padding: 7px 12px;
  border-radius: 3px;
  background: rgba(11, 14, 20, 0.86);
  border: 1px solid rgba(255, 255, 255, 0.14);
  color: #dbe2ea;
  font-size: 11.5px;
  letter-spacing: 0.03em;
  pointer-events: none;
}

/* ---- Footer Action Bar ---- */
#ds-foot {
  display: flex;
  gap: 8px;
  padding: 11px 16px;
  border-top: 1px solid var(--ds-line);
  align-items: center;
  background: rgba(7, 10, 15, 0.72);
}
#ds-foot .grow { flex: 1; color: var(--ds-dim); font-size: 11.5px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ds-btn-primary {
  background: var(--ds-yellow) !important;
  color: #14171d !important;
  font-weight: 800 !important;
  border-color: var(--ds-yellow) !important;
  padding: 8px 16px !important;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
.ds-btn-primary:hover {
  background: var(--ds-yellow-hover) !important;
  border-color: var(--ds-yellow-hover) !important;
  color: #14171d !important;
}
.ds-btn-danger:hover {
  background: rgba(255, 30, 45, 0.20) !important;
  border-color: var(--ds-red) !important;
  color: #fff !important;
}

/* ---- Native <dialog> Modals (Save & Unsaved-Changes Confirmation) ---- */
dialog.ds-dlg {
  margin: auto;
  padding: 0;
  width: min(440px, calc(100vw - 28px));
  background: #0b0e14;
  color: var(--ds-text);
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-top: 3px solid var(--ds-yellow);
  border-radius: 3px;
  box-shadow: 0 28px 80px rgba(0, 0, 0, 0.75);
}
dialog.ds-dlg.is-leave { border-top-color: var(--ds-red); }
dialog.ds-dlg:modal { overscroll-behavior: contain; }
dialog.ds-dlg::backdrop {
  background: rgba(5, 7, 11, 0.78);
  overflow: hidden;
  overscroll-behavior: contain;
}
.ds-dlg-in { padding: 18px 20px 16px; display: flex; flex-direction: column; gap: 12px; }
.ds-dlg h1 { margin: 0; font-size: 19px; font-weight: 900; font-style: italic; color: #fff; letter-spacing: 0.02em; }
.ds-dlg p { margin: 0; font-size: 12.8px; line-height: 1.48; color: #c3ccd9; }
.ds-dlg ul { margin: 0 0 0 18px; padding: 0; font-size: 12.5px; color: #dbe2ea; line-height: 1.5; }
.ds-dlg-field { display: flex; flex-direction: column; gap: 5px; }
.ds-dlg-field label { font-size: 10px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: var(--ds-yellow); }
.ds-dlg-field input {
  width: 100%;
  padding: 9px 11px;
  border-radius: 3px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: rgba(255, 255, 255, 0.06);
  color: #fff;
  font-size: 14px;
  font-weight: 700;
}
.ds-dlg-field input:focus { border-color: var(--ds-yellow); outline: none; }
.ds-dlg-note { font-size: 11.5px; color: var(--ds-dim); }
.ds-dlg-btns { display: flex; gap: 8px; justify-content: flex-end; flex-wrap: wrap; padding-top: 4px; }

@media (max-width: 760px) {
  #ds-topbar { max-width: calc(100vw - 24px); }
  #ds-panel {
    top: auto;
    left: 0;
    width: auto;
    height: ${Math.round(SHEET_H * 100)}%;
    border-left: 0;
    border-top: 3px solid var(--ds-red);
  }
  .ds-row label { flex-basis: 78px; }
  #ds-hint { display: none; }
  #ds-text { min-block-size: 3lh; max-block-size: 6lh; }
}
`;

const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids) n.append(kid);
  return n;
};

/** A picture from the player's device, made small (768 px, JPEG) before it is sent anywhere. */
async function shrinkPicture(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 768 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return c.toDataURL('image/jpeg', 0.8);
}

/**
 * Clean & compress a Nano Banana decal image so it sticks seamlessly onto the 3D car:
 * - Preserves native alpha transparency (Nano Banana 3).
 * - When a fallback model returns an opaque chroma/solid backdrop, runs an edge-connected flood-fill
 *   cutout with anti-aliased fringe feathering so interior logo colours are never punched out.
 * - Tightly trims empty margin and encodes compact WebP (with PNG fallback).
 */
async function prepareDecalImage(dataUrl, chromaHint = null) {
  const img = await new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = reject;
    im.src = dataUrl;
  });
  const maxW = 512, maxH = 384;
  const scale = Math.min(1, maxW / img.naturalWidth, maxH / img.naturalHeight);
  const w = Math.max(16, Math.round(img.naturalWidth * scale));
  const h = Math.max(16, Math.round(img.naturalHeight * scale));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);

  const id = ctx.getImageData(0, 0, w, h);
  const d = id.data;

  // Sample border pixels to detect whether native transparency is already present
  let borderAlphaSum = 0, borderCount = 0;
  const borderR = [], borderG = [], borderB = [];
  const samplePx = (x, y) => {
    const o = (y * w + x) * 4;
    borderAlphaSum += d[o + 3];
    borderCount++;
    if (d[o + 3] > 200) { borderR.push(d[o]); borderG.push(d[o + 1]); borderB.push(d[o + 2]); }
  };
  const stepX = Math.max(1, Math.floor(w / 24)), stepY = Math.max(1, Math.floor(h / 24));
  for (let x = 0; x < w; x += stepX) { samplePx(x, 0); samplePx(x, h - 1); }
  for (let y = 0; y < h; y += stepY) { samplePx(0, y); samplePx(w - 1, y); }

  const hasNativeAlpha = (borderAlphaSum / Math.max(1, borderCount)) < 220;
  if (!hasNativeAlpha && borderR.length >= 6) {
    const med = (arr) => { const s = arr.slice().sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
    let bgR = med(borderR), bgG = med(borderG), bgB = med(borderB);
    const hasChromaKey = Boolean(chromaHint && /^#[0-9a-f]{6}$/i.test(chromaHint));
    let chromaMatched = false;
    if (hasChromaKey) {
      const hr = parseInt(chromaHint.slice(1, 3), 16), hg = parseInt(chromaHint.slice(3, 5), 16), hb = parseInt(chromaHint.slice(5, 7), 16);
      if (Math.hypot(bgR - hr, bgG - hg, bgB - hb) < 75) { bgR = hr; bgG = hg; bgB = hb; chromaMatched = true; }
    }
    const tol = 58, feather = 30;
    const total = w * h;
    const removed = new Uint8Array(total);
    const queue = new Int32Array(total);
    let head = 0, tail = 0;
    const distAt = (idx) => {
      const o = idx * 4;
      return Math.hypot(d[o] - bgR, d[o + 1] - bgG, d[o + 2] - bgB);
    };
    const pushIfBg = (x, y) => {
      const idx = y * w + x;
      if (removed[idx]) return;
      if (distAt(idx) <= tol) { removed[idx] = 1; queue[tail++] = idx; }
    };
    for (let x = 0; x < w; x++) { pushIfBg(x, 0); pushIfBg(x, h - 1); }
    for (let y = 1; y < h - 1; y++) { pushIfBg(0, y); pushIfBg(w - 1, y); }
    while (head < tail) {
      const idx = queue[head++];
      d[idx * 4 + 3] = 0;
      const x = idx % w, y = (idx - x) / w;
      if (x > 0) pushIfBg(x - 1, y);
      if (x + 1 < w) pushIfBg(x + 1, y);
      if (y > 0) pushIfBg(x, y - 1);
      if (y + 1 < h) pushIfBg(x, y + 1);
    }
    // When Nano Banana used an explicit chroma key (#00FF00 / #FF00FF), also remove enclosed letter holes (O, A, R, etc.)
    if (chromaMatched) {
      for (let idx = 0; idx < total; idx++) {
        if (!removed[idx] && distAt(idx) <= tol) {
          removed[idx] = 1;
          d[idx * 4 + 3] = 0;
        }
      }
    }
    // Softly feather & de-spill 1px fringe touching removed background so zero green/magenta halo remains
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * w + x;
        if (removed[idx]) continue;
        if (removed[idx - 1] || removed[idx + 1] || removed[idx - w] || removed[idx + w]) {
          const dist = distAt(idx);
          const o = idx * 4;
          if (dist < tol + feather) {
            const frac = Math.max(0, Math.min(1, (dist - tol) / feather));
            d[o + 3] = Math.round(d[o + 3] * frac);
          }
          if (chromaMatched) {
            // Clamp chroma-channel spill (green or magenta) on edge anti-aliasing pixels
            if (bgG > 200 && bgR < 50 && bgB < 50 && d[o + 1] > Math.max(d[o], d[o + 2])) {
              d[o + 1] = Math.max(d[o], d[o + 2]);
            } else if (bgR > 200 && bgB > 200 && bgG < 50) {
              const avg = Math.min(d[o], d[o + 2]);
              if (avg > d[o + 1] + 40) { d[o] = Math.min(d[o], d[o + 1] + 40); d[o + 2] = Math.min(d[o + 2], d[o + 1] + 40); }
            }
          }
        }
      }
    }
    ctx.putImageData(id, 0, 0);
  }

  // Tightly crop transparent padding (keeping ~4% clean margin)
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4 + 3] > 14) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  let out = c;
  if (maxX > minX + 4 && maxY > minY + 4) {
    const pad = Math.max(4, Math.round(Math.max(maxX - minX, maxY - minY) * 0.04));
    const sx = Math.max(0, minX - pad), sy = Math.max(0, minY - pad);
    const sw = Math.min(w - sx, maxX - minX + 1 + pad * 2);
    const sh = Math.min(h - sy, maxY - minY + 1 + pad * 2);
    out = document.createElement('canvas');
    out.width = sw; out.height = sh;
    out.getContext('2d').drawImage(c, sx, sy, sw, sh, 0, 0, sw, sh);
  }

  // Prefer compact transparent WebP; fall back to PNG if browser lacks WebP encode or exceeds budget
  const webp = out.toDataURL('image/webp', 0.86);
  if (webp.startsWith('data:image/webp') && webp.length <= 115_000) return webp;
  const png = out.toDataURL('image/png');
  if (png.length <= 115_000) return png;
  // Last-resort downscale for very dense illustrations so it always fits cleanly inside MAX_DECAL_BYTES
  const sm = document.createElement('canvas');
  sm.width = Math.max(16, Math.round(out.width * 0.72));
  sm.height = Math.max(16, Math.round(out.height * 0.72));
  sm.getContext('2d').drawImage(out, 0, 0, sm.width, sm.height);
  const webpSm = sm.toDataURL('image/webp', 0.80);
  return webpSm.startsWith('data:image/webp') ? webpSm : sm.toDataURL('image/png');
}

/**
 * @param api what the studio page offers: { car, setView, setDriver, renderNow, camera, dom }
 */
export function startDesigner(api) {
  const inGame = window.parent !== window;
  const post = (type, data = {}) => window.parent.postMessage({ type, ...data }, window.location.origin);

  let savedList = loadLocalDesignLibrary();
  let activeId = savedList[0]?.id || null;
  let design = sanitizeDesign(savedList[0]?.design || DEFAULT_DESIGN);
  let cleanSnapshot = encodeDesign(design);
  let dirty = false;
  let canChat = !inGame;
  let chatWhy = '';
  const talk = [];
  let pictures = [];
  let busy = false;
  let activeTab = 'chat';

  document.head.append(el('style', {}, CSS));
  initTabSounds();
  document.getElementById('hud')?.classList.add('hidden');
  const label = document.getElementById('label');
  if (label) label.style.display = 'none';

  const setDirty = (flag) => {
    dirty = Boolean(flag);
    dirtyPill.classList.toggle('on', dirty);
  };

  // ---- the car follows the design -------------------------------------------------------------------------
  let paintTimer = 0;
  let paintSeq = 0;
  const applyPaintNow = () => {
    setCustomDesign(design);
    if (api.car.liveryKey !== 'custom') api.car.setLivery('custom');
    else api.car.refreshCustomDesign();
    api.car.setHelmet(null);
    api.renderNow();
  };
  const paint = () => {
    const seq = ++paintSeq;
    const hasDecals = Object.keys(decalsOf(design)).length > 0;
    if (!hasDecals) {
      applyPaintNow();
      return;
    }
    preloadDesignDecals(design).then(() => {
      if (seq === paintSeq) applyPaintNow();
    });
  };
  const syncNameField = () => {
    if (document.activeElement !== nameInput) nameInput.value = design.name;
  };
  const changed = (redrawForm = false) => {
    setDirty(encodeDesign(design) !== cleanSnapshot);
    syncNameField();
    clearTimeout(paintTimer);
    paintTimer = setTimeout(paint, 90);
    if (redrawForm) drawShop();
  };

  // ---- top-left Back button + top-level view buttons ------------------------------------------------------
  const VIEWS = [
    ['front_right_34', 'Front'],
    ['top_side_34', 'Above'],
    ['side', 'Side'],
    ['rear_34', 'Rear'],
    ['cockpit_34', 'Helmet'],
  ];
  const backBtn = el('button', { id: 'ds-back', type: 'button', onclick: () => requestBack() }, '← Back');
  const viewBar = el('div', { id: 'ds-views', role: 'group', 'aria-label': 'Camera angles' });
  const showView = (name) => {
    api.setView(name, { silent: true });
    frameCar();
    api.renderNow();
    for (const b of viewBar.children) {
      const on = b.dataset.v === name;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    }
  };
  for (const [v, name] of VIEWS) {
    viewBar.append(el('button', { type: 'button', 'data-v': v, 'aria-pressed': 'false', onclick: () => showView(v) }, name));
  }
  document.body.append(el('div', { id: 'ds-topbar' }, backBtn, el('span', { class: 'ds-top-sep', 'aria-hidden': 'true' }), viewBar));

  // The car sits in the part of the screen the panel leaves free.
  function frameCar() {
    const cam = api.camera();
    if (!cam.isPerspectiveCamera) return;
    const W = window.innerWidth, H = window.innerHeight;
    if (W > 760) {
      cam.aspect = (W + PANEL_W) / H;
      cam.setViewOffset(W + PANEL_W, H, PANEL_W, 0, W, H);
      cam.zoom = Math.max(0.5, (W - PANEL_W) / W);
    } else {
      cam.zoom = Math.min(1, (W / (H * (1 - SHEET_H))) / 1.78);
      const P = Math.round(H * SHEET_H);
      cam.aspect = W / (H + P);
      cam.setViewOffset(W, H + P, 0, P, W, H);
    }
    cam.updateProjectionMatrix();
  }
  if (api.onResize) api.onResize(() => { frameCar(); api.renderNow(); });
  else window.addEventListener('resize', () => { frameCar(); api.renderNow(); });

  // ---- right-hand studio panel ----------------------------------------------------------------------------
  const dirtyPill = el('span', { class: 'ds-dirty-pill' }, 'Unsaved');
  const nameInput = el('input', {
    id: 'ds-name',
    type: 'text',
    maxlength: '24',
    value: design.name,
    placeholder: 'Name your design…',
    'aria-label': 'Design name',
    oninput: (e) => {
      design.name = e.target.value;
      setDirty(true);
    },
    onchange: (e) => {
      design.name = e.target.value;
      design = sanitizeDesign(design);
      nameInput.value = design.name;
      setDirty(encodeDesign(design) !== cleanSnapshot);
      if (activeTab === 'shop') drawShop();
    },
  });

  const chatBody = el('div', { class: 'ds-body on', id: 'ds-chat', role: 'tabpanel', 'aria-labelledby': 'ds-tab-chat' });
  const shopBody = el('div', { class: 'ds-body', id: 'ds-shop', role: 'tabpanel', 'aria-labelledby': 'ds-tab-shop' });
  const savedBody = el('div', { class: 'ds-body', id: 'ds-saved', role: 'tabpanel', 'aria-labelledby': 'ds-tab-saved' });

  const tabChat = el('button', { id: 'ds-tab-chat', type: 'button', role: 'tab', 'aria-selected': 'true', class: 'on', onclick: () => tab('chat') }, 'Team Designer');
  const tabShop = el('button', { id: 'ds-tab-shop', type: 'button', role: 'tab', 'aria-selected': 'false', onclick: () => tab('shop') }, 'Paint Shop');
  const tabSaved = el('button', { id: 'ds-tab-saved', type: 'button', role: 'tab', 'aria-selected': 'false', onclick: () => tab('saved') }, 'Saved');

  const updateSavedTabLabel = () => {
    tabSaved.textContent = savedList.length ? `Saved (${savedList.length})` : 'Saved';
  };
  updateSavedTabLabel();

  const tab = (which) => {
    activeTab = which;
    for (const [key, btn, pane] of [['chat', tabChat, chatBody], ['shop', tabShop, shopBody], ['saved', tabSaved, savedBody]]) {
      const on = key === which;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-selected', String(on));
      pane.classList.toggle('on', on);
    }
    if (which === 'shop') drawShop();
    if (which === 'saved') drawSaved();
  };

  const status = el('span', { class: 'grow' }, '');
  const resetBtn = el('button', { type: 'button', onclick: () => startFreshDesign() }, 'New');
  const saveBtn = el('button', { id: 'ds-save', type: 'button', class: 'ds-btn-primary', onclick: () => openSaveDialog() }, 'Save Design');
  const panel = el('div', { id: 'ds-panel' },
    el('div', { id: 'ds-head' },
      el('div', { class: 'ds-head-top' },
        el('span', { class: 'ds-head-eyebrow' }, 'Design Studio'),
        dirtyPill,
        el('button', { id: 'ds-close-x', type: 'button', title: 'Back to Garage', 'aria-label': 'Back to Garage', onclick: () => requestBack() }, '✕'),
      ),
      el('div', { class: 'ds-name-wrap' }, nameInput),
    ),
    el('div', { id: 'ds-tabs', role: 'tablist', 'aria-label': 'Studio sections' }, tabChat, tabShop, tabSaved),
    chatBody, shopBody, savedBody,
    el('div', { id: 'ds-foot' }, resetBtn, status, saveBtn),
  );
  document.body.append(panel);

  // ---- Team designer chat + upgraded auto-growing prompt composer -----------------------------------------
  const log = el('div', { id: 'ds-log' });
  const thumbs = el('div', { id: 'ds-thumbs' });
  const text = el('textarea', {
    id: 'ds-text',
    rows: '4',
    maxlength: '900',
    'aria-label': 'Message the Team designer',
    placeholder: 'Describe the car you want — colours, mood, sponsors, theme…',
  });
  const charHint = el('span', { id: 'ds-char-hint' }, 'Enter to send · Shift+Enter new line');
  const file = el('input', { type: 'file', accept: 'image/*', multiple: true, style: 'display:none' });
  const attach = el('button', { id: 'ds-attach', type: 'button', title: 'Add up to 2 inspiration pictures', onclick: () => file.click() }, '+ Picture');
  const send = el('button', { id: 'ds-send-btn', type: 'button', onclick: () => sendChat() }, 'Send');

  // Auto-grow fallback only where CSS `field-sizing: content` is unsupported
  const nativeFieldSizing = typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content');
  const syncTextHeight = () => {
    const n = text.value.length;
    charHint.textContent = n > 450 ? `${n} / 900` : 'Enter to send · Shift+Enter new line';
    if (!nativeFieldSizing) {
      text.style.height = 'auto';
      const maxH = window.innerWidth <= 760 ? 130 : 210;
      text.style.height = `${Math.max(92, Math.min(maxH, text.scrollHeight))}px`;
    }
  };
  text.addEventListener('input', syncTextHeight);

  const composer = el('div', { class: 'ds-composer' },
    thumbs,
    text,
    el('div', { class: 'ds-comp-bar' }, attach, charHint, send),
  );
  chatBody.append(log, el('div', { id: 'ds-send' }, composer, file));

  const say = (kind, body, pics = []) => {
    const m = el('div', { class: `ds-msg ${kind}` });
    for (const p of pics) m.append(el('img', { src: p, alt: '' }));
    m.append(body);
    log.append(m);
    log.scrollTop = log.scrollHeight;
    return m;
  };
  const drawThumbs = () => {
    thumbs.replaceChildren(...pictures.map((p, i) => el('span', {},
      el('img', { src: p, alt: '' }),
      el('button', { type: 'button', title: 'Remove picture', 'aria-label': 'Remove picture', onclick: () => { pictures.splice(i, 1); drawThumbs(); } }, '×'),
    )));
    attach.textContent = pictures.length ? `+ Picture (${pictures.length}/2)` : '+ Picture';
  };
  file.addEventListener('change', async () => {
    for (const f of [...file.files].slice(0, 2 - pictures.length)) {
      try { pictures.push(await shrinkPicture(f)); } catch { say('note', 'That picture could not be read.'); }
    }
    file.value = '';
    drawThumbs();
  });
  // IME-safe Enter-to-submit (checks both isComposing and Safari's keyCode === 229)
  text.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (e.isComposing || e.keyCode === 229) return;
      sendChat();
    }
  });
  const chatAllowed = () => {
    const ok = canChat && !busy;
    send.disabled = !ok;
    attach.disabled = !ok || pictures.length >= 2;
    text.disabled = !canChat;
    text.placeholder = canChat
      ? 'Describe the car you want — colours, mood, sponsors, theme…'
      : (chatWhy || 'Sign in to talk to the Team designer.');
  };

  const pending = new Map();
  let nextId = 1;
  const ask = (body) => {
    if (inGame) {
      return new Promise((resolve) => {
        const id = nextId++;
        pending.set(id, resolve);
        post('f1-designer-chat', { id, body });
        setTimeout(() => { if (pending.delete(id)) resolve({ status: 504, json: { message: 'The designer took too long. Please try again.' } }); }, 75000);
      });
    }
    return fetch('/api/designer', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      .then(async (r) => ({ status: r.status, json: await r.json().catch(() => ({})) }))
      .catch(() => ({ status: 0, json: { message: 'The designer cannot be reached.' } }));
  };

  const lightDesignSummary = () => ({
    ...design,
    decals: Object.fromEntries(Object.entries(design.decals || {}).map(([p, d]) => [p, { label: d.label }])),
  });

  async function runNanoBananaStep(artReq, { carPreview = null, userPrompt = '' } = {}) {
    const panelName = DECAL_PLACES[artReq.place] || artReq.place;
    const statusEl = el('span', { class: 'ds-nb-status' }, 'Generating…');
    const detailEl = el('div', { class: 'ds-nb-detail' },
      `Calling Nano Banana to create "${artReq.label}" (${artReq.kind})${carPreview ? ' with live car preview' : ''}…`);
    const bodySlot = el('div', {});
    const card = el('div', { class: 'ds-nb-step working' },
      el('div', { class: 'ds-nb-head' },
        el('span', { class: 'ds-nb-badge' }, 'Nano Banana'),
        el('span', { class: 'ds-nb-panel' }, panelName),
        statusEl,
      ),
      detailEl,
      bodySlot,
    );
    log.append(card);
    log.scrollTop = log.scrollHeight;

    const { status: artCode, json: artJson } = await ask({
      mode: 'art',
      request: artReq,
      carPreview,
      design: lightDesignSummary(),
      userPrompt,
    });

    if (artCode === 200 && artJson?.image) {
      try {
        const cleanedUrl = await prepareDecalImage(artJson.image, artJson.chromaHint);
        const decalObj = cleanDecal({
          label: artJson.label || artReq.label,
          img: cleanedUrl,
          flipRight: Boolean(artJson.flipRight ?? artReq.flipRight),
        });
        if (!decalObj) throw new Error('Generated decal exceeded size limit.');
        design.decals ||= {};
        design.decals[artReq.place] = decalObj;
        if (design.marks) delete design.marks[artReq.place];
        if (design.sponsors) delete design.sponsors[artReq.place];
        await preloadDesignDecals(design);
        applyPaintNow();
        setDirty(encodeDesign(design) !== cleanSnapshot);
        drawShop();

        card.className = 'ds-nb-step done';
        statusEl.textContent = 'Applied to car';
        detailEl.textContent = `"${decalObj.label}" applied to ${panelName.toLowerCase()}.`;
        const previewBox = el('div', { class: 'ds-nb-preview', style: `background:${artReq.bgHex || design.base}` },
          el('img', { src: decalObj.img, alt: decalObj.label }),
        );
        const foot = el('div', { class: 'ds-nb-foot' },
          el('span', {}, artJson.modelLabel || 'Nano Banana'),
          el('div', { class: 'ds-nb-btns' },
            el('button', { type: 'button', onclick: () => {
              if (busy) return;
              busy = true; chatAllowed();
              const shot = api.captureCarShot?.(768, 432) || null;
              runNanoBananaStep(artReq, { carPreview: shot, userPrompt }).finally(() => { busy = false; chatAllowed(); });
            } }, 'Retry'),
            el('button', { type: 'button', onclick: () => {
              if (design.decals) delete design.decals[artReq.place];
              changed(true);
              statusEl.textContent = 'Removed';
              card.className = 'ds-nb-step';
            } }, 'Remove'),
          ),
        );
        bodySlot.replaceChildren(previewBox, foot);
        log.scrollTop = log.scrollHeight;
        return true;
      } catch (err) {
        card.className = 'ds-nb-step err';
        statusEl.textContent = 'Error';
        detailEl.textContent = `Could not apply "${artReq.label}": ${err?.message || 'image processing error'}.`;
        return false;
      }
    }

    card.className = 'ds-nb-step err';
    statusEl.textContent = artCode === 422 ? 'Declined' : artCode === 504 ? 'Timed out' : artCode === 429 ? 'Busy' : 'Failed';
    detailEl.textContent = artJson?.message || `Nano Banana could not generate "${artReq.label}". Kept the fallback design.`;
    const diag = Array.isArray(artJson?.tried) && artJson.tried.length
      ? artJson.tried.slice(0, 3).join(' · ')
      : (artJson?.reason ? `Reason: ${artJson.reason}` : 'Fallback paint & marks kept');
    bodySlot.replaceChildren(el('div', { class: 'ds-nb-foot' },
      el('span', {}, diag),
      el('div', { class: 'ds-nb-btns' },
        el('button', { type: 'button', onclick: () => {
          if (busy) return;
          busy = true; chatAllowed();
          const shot = api.captureCarShot?.(768, 432) || null;
          runNanoBananaStep(artReq, { carPreview: shot, userPrompt }).finally(() => { busy = false; chatAllowed(); });
        } }, 'Retry'),
      ),
    ));
    log.scrollTop = log.scrollHeight;
    return false;
  }

  async function sendChat() {
    const words = text.value.trim();
    if (!canChat || busy || (!words && !pictures.length)) return;
    const mine = words || 'Take your lead from these pictures.';
    const pics = pictures;
    pictures = [];
    drawThumbs();
    text.value = '';
    syncTextHeight();
    say('me', mine, pics);
    talk.push({ role: 'user', text: mine });
    busy = true;
    chatAllowed();
    const waiting = say('note', 'Team Designer is sketching the livery…');
    const prevDecals = { ...decalsOf(design) };
    const { status: code, json } = await ask({ messages: talk.slice(-12), design: lightDesignSummary(), images: pics });
    waiting.remove();
    if (code === 200 && json?.design) {
      const next = sanitizeDesign(json.design);
      // Preserve existing Nano Banana decals unless explicitly cleared or replaced by Step 2
      next.decals = { ...prevDecals };
      for (const p of Array.isArray(json.clearDecals) ? json.clearDecals : []) delete next.decals[p];
      design = next;
      talk.push({ role: 'assistant', text: json.reply || '' });
      say('ai', json.reply || 'Here is a new take.');
      syncNameField();
      setDirty(encodeDesign(design) !== cleanSnapshot);
      await preloadDesignDecals(design);
      applyPaintNow();
      drawShop();

      // Step 2: Visible Nano Banana generation step(s) using the freshly painted car screenshot
      const artList = Array.isArray(json.artRequests) ? json.artRequests : [];
      if (artList.length) {
        const carPreview = api.captureCarShot?.(768, 432) || null;
        for (const artReq of artList) {
          await runNanoBananaStep(artReq, { carPreview, userPrompt: mine });
        }
      }
    } else {
      talk.pop();
      say('note', json?.message || 'The designer could not answer. Please try again.');
      if (code === 401 || code === 503) { canChat = false; chatWhy = json?.message || ''; }
    }
    busy = false;
    chatAllowed();
  }

  // ---- colours picked from a palette on the car or from the panel -----------------------------------------
  const PAINTS = ['#f4f6f8', '#c9ced6', '#8b929b', '#3a3f47', '#111318', '#7a1630', '#e11d2e',
    '#ff5a1f', '#ff8a00', '#ffc928', '#f3e600', '#b7e000', '#35c84a', '#0a8a3a',
    '#0a4d43', '#00c2a8', '#22d3ee', '#1e9bf0', '#1456e0', '#0e2a8a', '#0b1638',
    '#6d3df5', '#a855f7', '#e04fd0', '#ff5fa2', '#6b3a1e', '#c8a165', '#e8d9b5'];
  const pop = el('div', { id: 'ds-pop' });
  document.body.append(pop);
  const closePop = () => { pop.classList.remove('on'); pop.replaceChildren(); };
  document.addEventListener('pointerdown', (e) => { if (pop.classList.contains('on') && !pop.contains(e.target)) closePop(); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pop.classList.contains('on')) closePop(); });

  function openPalette({ x, y, title, get, set, top = [], bottom = [], beside = false }) {
    const grid = el('div', { class: 'ds-paints' });
    const mark = () => { for (const b of grid.children) b.classList.toggle('on', b.dataset.c === get()); };
    for (const c of PAINTS) {
      grid.append(el('button', { type: 'button', class: 'ds-paint', 'data-c': c, title: c, style: `background:${c}`, onclick: () => { set(c); mark(); } }));
    }
    const own = el('input', { type: 'color', value: get(), title: 'Mix your own', oninput: (e) => { set(e.target.value); mark(); } });
    grid.append(el('label', { class: 'ds-paint ds-mix', title: 'Mix your own' }, own));
    mark();
    showCard([el('div', { class: 'ds-pop-title' }, title), ...top, grid, ...bottom], x, y, beside);
  }
  function showCard(kids, x, y, beside) {
    pop.replaceChildren(el('button', { type: 'button', class: 'ds-pop-x', title: 'Close', 'aria-label': 'Close', onclick: closePop }, '×'), ...kids);
    pop.classList.add('on');
    const w = pop.offsetWidth, h = pop.offsetHeight;
    const free = window.innerWidth > 760 ? window.innerWidth - PANEL_W : window.innerWidth;
    const left = !beside ? x - w / 2 : x + 36 + w <= free ? x + 36 : x - 36 - w;
    const topPx = beside ? y - h / 2 : y;
    pop.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, left))}px`;
    pop.style.top = `${Math.max(8, Math.min(window.innerHeight - h - 8, topPx))}px`;
  }
  const chips = (options, value, set) => {
    const r = el('div', { class: 'ds-chips' });
    for (const [k, name] of Object.entries(options)) {
      r.append(el('button', { type: 'button', class: `ds-chip${k === value ? ' on' : ''}`, onclick: () => set(k) }, typeof name === 'string' ? name : name.name));
    }
    return r;
  };
  const LINES = { low: 'Low', belt: 'Middle', high: 'High' };

  let onCar = false;
  function popBody(x, y) {
    const d = design;
    openPalette({
      beside: onCar, x, y, title: 'Body paint', get: () => d.base, set: (v) => { d.base = v; changed(true); },
      top: [chips(FINISHES, d.finish, (v) => { d.finish = v; changed(true); popBody(x, y); })],
      bottom: [el('button', { type: 'button', class: 'ds-wide', disabled: d.layers.length >= MAX_LAYERS, onclick: () => {
        d.layers.push({ type: 'band', color: d.base.toLowerCase() === '#f4f6f8' ? '#e11d2e' : '#f4f6f8', size: 0.4, line: 'low' });
        changed(true);
        popLayer(d.layers.length - 1, x, y);
      } }, '+ Add a shape'), ...sponsorHere()],
    });
  }
  function popLayer(i, x, y) {
    const d = design, l = d.layers[i];
    if (!l) return popBody(x, y);
    const uses = LAYER_TYPES[l.type].uses;
    const again = () => { design = sanitizeDesign(d); changed(true); popLayer(i, x, y); };
    const top = [chips(LAYER_TYPES, l.type, (v) => { d.layers[i] = { type: v, color: l.color, size: l.size, line: l.line, area: l.area }; again(); })];
    if (uses.includes('size')) top.push(el('input', { type: 'range', class: 'ds-size', min: '0', max: '1', step: '0.05', value: String(l.size ?? 0.5), title: 'Size', oninput: (e) => { l.size = Number(e.target.value); changed(); } }));
    if (uses.includes('line')) top.push(chips(LINES, l.line || 'low', (v) => { l.line = v; again(); }));
    if (uses.includes('area')) top.push(chips(AREAS, l.area || 'all', (v) => { l.area = v; again(); }));
    openPalette({
      beside: onCar, x, y, title: LAYER_TYPES[l.type].name, get: () => l.color, set: (v) => { l.color = v; changed(true); }, top,
      bottom: [el('button', { type: 'button', class: 'ds-wide', onclick: () => { d.layers.splice(i, 1); changed(true); closePop(); } }, 'Remove this shape'), ...sponsorHere()],
    });
  }

  let herePlace = null;
  const sponsorHere = () => (herePlace ? [el('button', { type: 'button', class: 'ds-wide', onclick: () => popSponsor(herePlace, lastX, lastY) }, `+ Logo / artwork on the ${DECAL_PLACES[herePlace].toLowerCase()}`)] : []);
  let lastX = 0, lastY = 0;
  const sponsorNameAt = (place) => design.decals?.[place]?.label || design.marks?.[place]?.text || SPONSORS[design.sponsors?.[place]] || '';
  function popSponsor(place, x, y) {
    const d = design;
    d.sponsors ||= {}; d.marks ||= {}; d.decals ||= {};
    const decal = d.decals[place];
    const mark = d.marks[place];
    const hasClassicSponsors = Boolean(SPONSOR_PLACES[place]);
    const again = () => { changed(true); popSponsor(place, x, y); };
    const set = (k) => {
      if (k === 'own') return;
      delete d.marks[place];
      delete d.decals[place];
      if (k === 'none') delete d.sponsors[place]; else d.sponsors[place] = k;
      again();
    };
    const artPromptInput = el('input', { type: 'text', maxlength: '180', placeholder: 'Describe a custom logo, mascot, or emblem…' });
    const triggerPanelArt = () => {
      const brief = artPromptInput.value.trim();
      if (!brief || !canChat || busy) return;
      closePop();
      tab('chat');
      busy = true;
      chatAllowed();
      const carPreview = api.captureCarShot?.(768, 432) || null;
      const artReq = {
        place,
        label: brief.slice(0, 26),
        kind: place === 'cover' || place === 'nose' ? 'emblem' : 'logo',
        prompt: brief,
        bgHex: design.base,
        flipRight: false,
      };
      runNanoBananaStep(artReq, { carPreview, userPrompt: brief }).finally(() => {
        busy = false;
        chatAllowed();
      });
    };
    artPromptInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); triggerPanelArt(); } });

    const kids = [
      el('div', { class: 'ds-pop-title' }, `${DECAL_PLACES[place]}: Logo & Artwork`),
    ];
    if (decal) {
      kids.push(el('div', { class: 'ds-pop-art' },
        el('div', { class: 'ds-pop-art-preview', style: `background:${d.base}` }, el('img', { src: decal.img, alt: decal.label })),
        el('div', { class: 'ds-nb-foot' },
          el('span', {}, `Nano Banana · ${decal.label}`),
          el('button', { type: 'button', onclick: () => { delete d.decals[place]; again(); } }, 'Remove'),
        ),
      ));
    }
    if (canChat) {
      kids.push(el('div', { class: 'ds-pop-art' },
        el('div', { class: 'ds-pop-sub', style: 'margin:0' }, 'Generate with Nano Banana'),
        el('div', { class: 'ds-pop-art-row' },
          artPromptInput,
          el('button', { type: 'button', class: 'ds-btn-primary', onclick: triggerPanelArt }, 'Create'),
        ),
      ));
    }
    if (hasClassicSponsors) {
      const name = el('input', { type: 'text', maxlength: '16', placeholder: 'Type a name', value: mark?.text || '', onchange: (e) => {
        const made = cleanMark({ ...(mark || { style: 'block', emblem: 'none' }), text: e.target.value });
        if (made) { d.marks[place] = made; delete d.sponsors[place]; delete d.decals[place]; } else delete d.marks[place];
        again();
      } });
      kids.push(
        el('div', { class: 'ds-pop-sub' }, 'Built-in sponsors'),
        chips({ none: 'None', ...(mark ? { own: mark.text } : {}), ...SPONSORS }, !decal && mark ? 'own' : !decal && d.sponsors[place] || 'none', set),
        el('div', { class: 'ds-pop-sub' }, 'Simple text mark'),
        name,
      );
      if (mark && !decal) {
        kids.push(
          el('input', { type: 'text', maxlength: '22', placeholder: 'Small second line (optional)', value: mark.sub, onchange: (e) => { d.marks[place] = cleanMark({ ...mark, sub: e.target.value }); again(); } }),
          chips(MARK_STYLES, mark.style, (v) => { mark.style = v; again(); }),
          el('div', { class: 'ds-pop-sub' }, 'Emblem'),
          chips(MARK_EMBLEMS, mark.emblem, (v) => { mark.emblem = v; again(); }),
          el('div', { class: 'ds-pop-sub' }, 'Colours'),
          el('div', { class: 'ds-chips' }, ...[['Lettering', 'color'], ['Emblem', 'emblemColor'], ['Plate', 'plate']].map(([lbl, key]) => el('button', { type: 'button', class: 'ds-chip', onclick: () => openPalette({
            beside: onCar, x, y, title: `${mark.text}: ${lbl.toLowerCase()}`, get: () => mark[key], set: (v) => { mark[key] = v; changed(true); },
            bottom: [
              ...(key === 'plate' ? [el('button', { type: 'button', class: 'ds-wide', onclick: () => { mark.plate = ''; again(); } }, 'No plate')] : []),
              el('button', { type: 'button', class: 'ds-wide', onclick: () => popSponsor(place, x, y) }, 'Back to the sponsor'),
            ],
          }) }, el('i', { class: 'ds-sw', style: `background:${mark[key] || 'transparent'}` }), lbl))),
        );
      } else if (!decal) {
        kids.push(el('div', { class: 'ds-pop-sub' }, 'Lettering'), chips(SPONSOR_INKS, d.sponsorInk, (v) => { d.sponsorInk = v; again(); }));
      }
    }
    showCard(kids, x, y, onCar);
  }
  function placeAt(local) {
    for (const place of Object.keys(SPONSOR_PLACES)) {
      const [z, yy, len, high] = DECAL_SLOTS[place].at;
      if (Math.abs(local.z - z) < len / 2 && Math.abs(local.y - yy) < high / 2) return place;
    }
    const [cz, cy, clen, chigh] = DECAL_SLOTS.coverL.at;
    if (Math.abs(local.z - cz) < clen / 2 && Math.abs(local.y - cy) < chigh / 2) return 'cover';
    const ns = DECAL_SLOTS.nose;
    if (local.z >= ns.zRear && local.z <= ns.zFront && Math.abs(local.x) <= ns.half * 1.35) return 'nose';
    return null;
  }
  function popWings(x, y) {
    openPalette({ beside: onCar, x, y, title: 'Wings', get: () => design.wings, set: (v) => { design.wings = v; changed(true); } });
  }
  let helmetPart = 'base';
  function popHelmet(x, y) {
    const h = design.helmet;
    openPalette({
      beside: onCar, x, y, title: 'Helmet', get: () => h[helmetPart], set: (v) => { h[helmetPart] = v; changed(true); },
      top: [
        chips({ base: 'Shell', a: 'Colour 1', b: 'Colour 2', pin: 'Fine line' }, helmetPart, (v) => { helmetPart = v; popHelmet(x, y); }),
        chips(HELMET_PATTERNS, h.pattern, (v) => { h.pattern = v; changed(true); popHelmet(x, y); }),
      ],
    });
  }

  // ---- click the car to paint that part ------------------------------------------------------------------
  const ray = new THREE.Raycaster();
  const isUnder = (o, group) => { for (let p = o; p; p = p.parent) if (p === group) return true; return false; };
  const isShown = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
  const rgbOf = (hex) => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };

  function paintAt(uv) {
    const img = api.car.paintMat?.map?.image;
    if (!uv || !img?.getContext) return 'base';
    const x = Math.floor((((uv.x % 1) + 1) % 1) * img.width), y = Math.floor(Math.min(0.9999, Math.max(0, uv.y)) * img.height);
    const [r, g, b] = img.getContext('2d', { willReadFrequently: true }).getImageData(x, y, 1, 1).data;
    let best = 'base', bestD = Infinity;
    const tryOne = (key, hex) => {
      const [R, G, B] = rgbOf(hex), dist = (R - r) ** 2 + (G - g) ** 2 + (B - b) ** 2;
      if (dist < bestD) { bestD = dist; best = key; }
    };
    for (let i = design.layers.length - 1; i >= 0; i--) tryOne(i, design.layers[i].color);
    tryOne('base', design.base);
    return bestD > 9000 ? 'base' : best;
  }

  function whatAt(clientX, clientY) {
    const rect = api.dom.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, api.camera());
    const matsOf = (o) => (Array.isArray(o.material) ? o.material : [o.material]);
    const toCar = (h) => (api.car.chassis || api.car.root).worldToLocal(h.point.clone());
    const hits = ray.intersectObject(api.car.root, true).filter((h) => h.object.isMesh && isShown(h.object));
    const isDecal = (h) => matsOf(h.object).includes(api.car.finNumMat);
    const place = hits[0] ? placeAt(toCar(hits[0])) : null;
    if (hits[0] && isDecal(hits[0]) && place && sponsorNameAt(place)) return { kind: 'sponsor', place, name: `Sponsor: ${sponsorNameAt(place)}` };
    const hit = hits.find((h) => !isDecal(h));
    if (!hit) return { kind: 'none' };
    const o = hit.object, mats = matsOf(o);
    if (api.car.helmetGrp && isUnder(o, api.car.helmetGrp)) return { kind: 'helmet', name: 'Helmet', color: design.helmet.base };
    if (mats.includes(api.car.paintMat)) {
      const what = paintAt(hit.uv);
      if (what === 'base') return { kind: 'body', place, name: 'Body paint', color: design.base };
      return { kind: 'layer', i: what, place, name: LAYER_TYPES[design.layers[what].type].name, color: design.layers[what].color };
    }
    const local = toCar(hit);
    if (mats.includes(api.car.wingSolidMat) || local.z > 2.15 || (local.z < -1.95 && local.y > 0.45)) return { kind: 'wings', name: 'Wings', color: design.wings };
    return { kind: 'carbon' };
  }
  function pickAt(clientX, clientY) {
    const w = whatAt(clientX, clientY);
    onCar = true; lastX = clientX; lastY = clientY;
    herePlace = w.place || null;
    tip.classList.remove('on');
    if (w.kind === 'sponsor') return popSponsor(w.place, clientX, clientY);
    if (w.kind === 'helmet') return popHelmet(clientX, clientY);
    if (w.kind === 'body') return popBody(clientX, clientY);
    if (w.kind === 'layer') return popLayer(w.i, clientX, clientY);
    if (w.kind === 'wings') return popWings(clientX, clientY);
    if (w.kind === 'carbon') hint.textContent = 'That part stays carbon black. Try the body, wings, or helmet.';
    closePop();
  }
  const hint = el('div', { id: 'ds-hint' }, 'Click any part of the car to paint it · Drag to orbit');
  const tipSw = el('i', { class: 'ds-sw' }), tipName = el('span', {});
  const tip = el('div', { id: 'ds-tip' }, tipSw, tipName);
  document.body.append(hint, tip);
  let down = null, hoverAt = null, hoverQueued = false;
  const hover = () => {
    hoverQueued = false;
    if (!hoverAt || down) return;
    const w = whatAt(hoverAt.x, hoverAt.y);
    const on = Boolean(w.name);
    tip.classList.toggle('on', on);
    api.dom.style.cursor = on ? 'pointer' : '';
    if (!on) return;
    tipName.textContent = w.kind === 'layer' ? `${w.name}: everything in this colour` : w.name;
    tipSw.style.display = w.color ? '' : 'none';
    if (w.color) tipSw.style.background = w.color;
    tip.style.left = `${Math.min(window.innerWidth - tip.offsetWidth - 8, hoverAt.x + 16)}px`;
    tip.style.top = `${Math.max(8, hoverAt.y - 34)}px`;
  };
  api.dom.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    hoverAt = { x: e.clientX, y: e.clientY };
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) >= 6) tip.classList.remove('on');
    if (!hoverQueued) { hoverQueued = true; requestAnimationFrame(hover); }
  });
  api.dom.addEventListener('pointerleave', () => { hoverAt = null; tip.classList.remove('on'); });
  api.dom.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  api.dom.addEventListener('pointerup', (e) => {
    if (!down) return;
    const still = Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6 && performance.now() - down.t < 500;
    down = null;
    if (still) pickAt(e.clientX, e.clientY);
  });

  // ---- Paint Shop tab -------------------------------------------------------------------------------------
  const dot = (title, get, set) => {
    const b = el('button', { type: 'button', class: 'ds-dot', title, style: `background:${get()}`, onclick: () => {
      const r = b.getBoundingClientRect();
      onCar = false;
      openPalette({ x: r.left + r.width / 2, y: r.bottom + 6, title, get, set: (v) => { set(v); b.style.background = v; changed(); } });
    } });
    return b;
  };
  const row = (name, ...kids) => el('div', { class: 'ds-row' }, el('label', {}, name), ...kids);
  let openLayer = -1;

  function drawShop() {
    const d = design;
    const kids = [
      el('div', { class: 'ds-h' }, 'CAR'),
      row('Body', dot('Body paint', () => d.base, (v) => { d.base = v; }), chips(FINISHES, d.finish, (v) => { d.finish = v; changed(true); })),
      row('Wings', dot('Wings', () => d.wings, (v) => { d.wings = v; })),
      row('Number', el('input', { type: 'text', maxlength: '2', inputmode: 'numeric', value: d.number, style: 'max-width:74px', onchange: (e) => { d.number = e.target.value; design = sanitizeDesign(d); changed(true); } })),
      el('div', { class: 'ds-h' }, `SHAPES (${d.layers.length} OF ${MAX_LAYERS})`),
    ];
    d.layers.forEach((l, i) => {
      const uses = LAYER_TYPES[l.type].uses;
      const move = (to) => { d.layers.splice(to, 0, d.layers.splice(i, 1)[0]); openLayer = to; changed(true); };
      const box = el('div', { class: `ds-layer${openLayer === i ? ' open' : ''}` },
        el('div', { class: 'top' },
          dot(LAYER_TYPES[l.type].name, () => l.color, (v) => { l.color = v; }),
          el('button', { type: 'button', class: 'ds-layer-name', onclick: () => { openLayer = openLayer === i ? -1 : i; drawShop(); } }, LAYER_TYPES[l.type].name),
          el('button', { type: 'button', title: 'Paint earlier (under)', disabled: i === 0, onclick: () => move(i - 1) }, '↑'),
          el('button', { type: 'button', title: 'Paint later (on top)', disabled: i === d.layers.length - 1, onclick: () => move(i + 1) }, '↓'),
          el('button', { type: 'button', title: 'Remove', onclick: () => { d.layers.splice(i, 1); openLayer = -1; changed(true); } }, '×'),
        ));
      if (openLayer === i) {
        box.append(chips(LAYER_TYPES, l.type, (v) => { d.layers[i] = { type: v, color: l.color, size: l.size, line: l.line, area: l.area }; design = sanitizeDesign(d); changed(true); }));
        if (uses.includes('size')) box.append(row('Size', el('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(l.size ?? 0.5), oninput: (e) => { l.size = Number(e.target.value); changed(); } })));
        if (uses.includes('line')) box.append(row('Line', chips(LINES, l.line || 'low', (v) => { l.line = v; changed(true); })));
        if (uses.includes('area')) box.append(row('Where', chips(AREAS, l.area || 'all', (v) => { l.area = v; changed(true); })));
      }
      kids.push(box);
    });
    kids.push(el('button', { type: 'button', class: 'ds-wide', disabled: d.layers.length >= MAX_LAYERS, onclick: () => { d.layers.push({ type: 'band', color: '#f4f6f8', size: 0.4, line: 'low' }); openLayer = d.layers.length - 1; changed(true); } }, '+ Add a shape'));
    kids.push(el('div', { class: 'ds-h' }, 'LOGOS & ARTWORK'));
    for (const [place, name] of Object.entries(DECAL_PLACES)) {
      const decal = d.decals?.[place];
      const lbl = sponsorNameAt(place);
      const b = el('button', { type: 'button', class: `ds-chip${lbl ? ' on' : ''}`, onclick: () => { const r = b.getBoundingClientRect(); onCar = false; popSponsor(place, r.left + r.width / 2, r.bottom + 6); } },
        decal
          ? el('span', { class: 'ds-shop-art' }, el('img', { src: decal.img, alt: '' }), decal.label)
          : (lbl || 'None'),
      );
      kids.push(row(name, b));
    }
    kids.push(
      el('div', { class: 'ds-h' }, 'HELMET'),
      row('Colours',
        dot('Helmet shell', () => d.helmet.base, (v) => { d.helmet.base = v; }),
        dot('Helmet colour 1', () => d.helmet.a, (v) => { d.helmet.a = v; }),
        dot('Helmet colour 2', () => d.helmet.b, (v) => { d.helmet.b = v; }),
        dot('Helmet fine line', () => d.helmet.pin, (v) => { d.helmet.pin = v; }),
      ),
      row('Pattern', chips(HELMET_PATTERNS, d.helmet.pattern, (v) => { d.helmet.pattern = v; changed(true); })),
    );
    shopBody.replaceChildren(...kids);
  }

  // ---- Saved Designs library tab --------------------------------------------------------------------------
  const pushLibraryToParent = () => {
    savedList = saveLocalDesignLibrary(savedList, activeId);
    updateSavedTabLabel();
    if (inGame) post('f1-designer-library', { activeId, designs: savedList });
  };

  function loadEntry(entry) {
    if (!entry) return;
    activeId = entry.id;
    design = sanitizeDesign(entry.design);
    cleanSnapshot = encodeDesign(design);
    setDirty(false);
    nameInput.value = design.name;
    paint();
    if (activeTab === 'shop') drawShop();
    if (activeTab === 'saved') drawSaved();
    status.textContent = `Loaded "${design.name}"`;
  }

  function startFreshDesign() {
    activeId = null;
    const n = savedList.length + 1;
    design = sanitizeDesign({ ...DEFAULT_DESIGN, name: n > 1 ? `My Design ${n}` : DEFAULT_DESIGN.name });
    cleanSnapshot = '';
    setDirty(true);
    nameInput.value = design.name;
    paint();
    if (activeTab === 'shop') drawShop();
    if (activeTab === 'saved') drawSaved();
    status.textContent = 'New design — save when ready';
  }

  function drawSaved() {
    const bar = el('div', { class: 'ds-saved-bar' },
      el('span', { class: 'ds-saved-count' }, `${savedList.length} OF ${MAX_SAVED_DESIGNS} SAVED`),
      el('button', { type: 'button', class: 'ds-new-btn', disabled: savedList.length >= MAX_SAVED_DESIGNS, onclick: () => startFreshDesign() }, '+ New Design'),
    );
    if (!savedList.length) {
      savedBody.replaceChildren(
        bar,
        el('div', { class: 'ds-empty' },
          el('strong', {}, 'No saved designs yet'),
          'Describe a livery in Team Designer or paint the car, then click Save Design to keep it here. You can save up to 12 named designs.',
        ),
      );
      return;
    }
    const listEl = el('div', { class: 'ds-saved-list' });
    for (const entry of savedList) {
      const isCur = entry.id === activeId;
      const d = entry.design;
      const swatch = el('div', { class: 'ds-saved-swatch', style: `background:${designSwatch(d)}` },
        el('span', { class: 'ds-saved-num' }, `#${d.number}`),
        isCur ? el('span', { class: 'ds-saved-badge' }, 'Editing') : '',
      );
      const renameBtn = el('button', { type: 'button', title: 'Rename design', onclick: (e) => {
        e.stopPropagation();
        loadEntry(entry);
        nameInput.focus();
        nameInput.select();
      } }, 'Rename');
      const dupBtn = el('button', { type: 'button', title: 'Duplicate as new design', disabled: savedList.length >= MAX_SAVED_DESIGNS, onclick: (e) => {
        e.stopPropagation();
        const copy = sanitizeDesign({ ...d, name: `${d.name.slice(0, 18)} Copy` });
        const item = { id: newDesignId(), design: copy, updatedAt: Date.now() };
        savedList = [item, ...savedList].slice(0, MAX_SAVED_DESIGNS);
        loadEntry(item);
        pushLibraryToParent();
      } }, 'Copy');
      const delBtn = el('button', { type: 'button', class: 'del', title: 'Delete design', onclick: (e) => {
        e.stopPropagation();
        if (delBtn.dataset.confirm !== '1') {
          delBtn.dataset.confirm = '1';
          delBtn.textContent = 'Confirm?';
          setTimeout(() => { delBtn.dataset.confirm = ''; delBtn.textContent = 'Delete'; }, 3000);
          return;
        }
        savedList = savedList.filter((x) => x.id !== entry.id);
        if (activeId === entry.id) {
          activeId = savedList[0]?.id || null;
          if (savedList[0]) loadEntry(savedList[0]);
          else setDirty(true);
        }
        pushLibraryToParent();
        drawSaved();
      } }, 'Delete');

      const card = el('div', { class: `ds-saved-card${isCur ? ' active' : ''}`, onclick: () => loadEntry(entry) },
        swatch,
        el('div', { class: 'ds-saved-row' },
          el('div', { class: 'ds-saved-info' },
            el('strong', {}, d.name),
            el('span', {}, `${FINISHES[d.finish]?.name || 'Gloss'} · ${d.layers.length} ${d.layers.length === 1 ? 'shape' : 'shapes'}`),
          ),
          el('div', { class: 'ds-saved-acts' }, renameBtn, dupBtn, delBtn),
        ),
      );
      listEl.append(card);
    }
    savedBody.replaceChildren(bar, listEl);
  }

  // ---- Saving & Native <dialog> Modals (Save Design + Back / Unsaved Changes) -----------------------------
  const saveDlg = el('dialog', { class: 'ds-dlg', 'aria-labelledby': 'ds-save-title' });
  const leaveDlg = el('dialog', { class: 'ds-dlg is-leave', 'aria-labelledby': 'ds-leave-title' });
  document.body.append(saveDlg, leaveDlg);

  function commitSave({ asNew = false, nameOverride = null, closeAfter = false } = {}) {
    if (typeof nameOverride === 'string' && nameOverride.trim()) design.name = nameOverride.trim();
    const { design: best } = optimiseDesign(design);
    design = best;
    const now = Date.now();
    const existingIdx = !asNew && activeId ? savedList.findIndex((e) => e.id === activeId) : -1;
    if (existingIdx >= 0) {
      savedList[existingIdx] = { id: activeId, design: best, updatedAt: now };
      const [moved] = savedList.splice(existingIdx, 1);
      savedList.unshift(moved);
    } else {
      activeId = newDesignId();
      savedList = [{ id: activeId, design: best, updatedAt: now }, ...savedList].slice(0, MAX_SAVED_DESIGNS);
    }
    savedList = saveLocalDesignLibrary(savedList, activeId);
    cleanSnapshot = encodeDesign(best);
    setDirty(false);
    nameInput.value = best.name;
    updateSavedTabLabel();
    paint();
    if (activeTab === 'shop') drawShop();
    if (activeTab === 'saved') drawSaved();
    status.textContent = `Saved "${best.name}"`;
    if (inGame) post('f1-designer-save', { design: best, activeId, designs: savedList, close: closeAfter });
    else if (closeAfter) window.history.back();
  }

  function openSaveDialog() {
    closePop();
    const { design: best, notes } = optimiseDesign(design);
    design = best;
    paint();
    if (activeTab === 'shop') drawShop();
    const bytes = encodeDesign(best).length;
    const dlgName = el('input', { id: 'ds-save-name', type: 'text', maxlength: '24', value: best.name, placeholder: 'Name your design' });
    const hasExisting = Boolean(activeId && savedList.some((e) => e.id === activeId));
    const canBranch = hasExisting && savedList.length < MAX_SAVED_DESIGNS;

    const notesEl = notes.length
      ? el('ul', {}, ...notes.map((n) => el('li', {}, n)))
      : '';

    saveDlg.replaceChildren(el('div', { class: 'ds-dlg-in' },
      el('h1', { id: 'ds-save-title' }, notes.length ? 'Save Design (Optimised)' : 'Save Design'),
      el('div', { class: 'ds-dlg-field' },
        el('label', { for: 'ds-save-name' }, 'Design Name'),
        dlgName,
      ),
      el('p', {}, notes.length
        ? 'Adjusted slightly so your car reads crisply at speed:'
        : 'Ready for the track — your car and team mate use the same surfaces with zero frame-rate cost.'),
      notesEl,
      el('p', { class: 'ds-dlg-note' }, `Design size: ${bytes >= 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${bytes} bytes`} · ${savedList.length} of ${MAX_SAVED_DESIGNS} slots used.`),
      el('div', { class: 'ds-dlg-btns' },
        el('button', { type: 'button', onclick: () => saveDlg.close() }, 'Cancel'),
        ...(canBranch ? [el('button', { type: 'button', onclick: () => { saveDlg.close(); commitSave({ asNew: true, nameOverride: dlgName.value, closeAfter: false }); } }, 'Save as New')] : []),
        el('button', { type: 'button', class: 'ds-btn-primary', onclick: () => { saveDlg.close(); commitSave({ asNew: !hasExisting, nameOverride: dlgName.value, closeAfter: true }); } }, hasExisting ? 'Save & Use' : 'Save Design'),
      ),
    ));
    dlgName.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (e.isComposing || e.keyCode === 229) return;
        saveDlg.close();
        commitSave({ asNew: !hasExisting, nameOverride: dlgName.value, closeAfter: true });
      }
    });
    saveDlg.showModal();
    dlgName.focus();
    dlgName.select();
  }

  function closeNow() {
    if (inGame) post('f1-designer-close');
    else window.history.back();
  }

  function requestBack() {
    closePop();
    const isDirtyNow = dirty || encodeDesign(design) !== cleanSnapshot;
    if (!isDirtyNow) {
      closeNow();
      return;
    }
    const leaveName = el('input', { id: 'ds-leave-name', type: 'text', maxlength: '24', value: design.name, placeholder: 'Name your design' });
    const hasExisting = Boolean(activeId && savedList.some((e) => e.id === activeId));
    leaveDlg.replaceChildren(el('div', { class: 'ds-dlg-in' },
      el('h1', { id: 'ds-leave-title' }, 'Save before leaving?'),
      el('p', {}, 'You have unsaved changes to this car design. Save it to your library or ignore your changes?'),
      el('div', { class: 'ds-dlg-field' },
        el('label', { for: 'ds-leave-name' }, 'Design Name'),
        leaveName,
      ),
      el('div', { class: 'ds-dlg-btns' },
        el('button', { type: 'button', autofocus: true, onclick: () => leaveDlg.close() }, 'Keep Editing'),
        el('button', { type: 'button', class: 'ds-btn-danger', onclick: () => { leaveDlg.close(); closeNow(); } }, 'Ignore Changes'),
        el('button', { type: 'button', class: 'ds-btn-primary', onclick: () => { leaveDlg.close(); commitSave({ asNew: !hasExisting, nameOverride: leaveName.value, closeAfter: true }); } }, 'Save & Leave'),
      ),
    ));
    leaveDlg.showModal();
  }

  // ---- talking to the game --------------------------------------------------------------------------------
  window.addEventListener('message', (e) => {
    if (e.origin !== window.location.origin || e.source !== window.parent) return;
    const m = e.data || {};
    if (m.type === 'f1-designer-init') {
      if (Array.isArray(m.designs)) savedList = normalizeDesignLibrary(m.designs, m.design);
      else if (m.design) savedList = normalizeDesignLibrary([], m.design);
      updateSavedTabLabel();
      if (m.startFresh) {
        startFreshDesign();
      } else {
        const picked = (m.activeId && savedList.find((x) => x.id === m.activeId)) || savedList[0];
        if (picked) {
          activeId = picked.id;
          design = sanitizeDesign(picked.design);
        } else if (m.design) {
          activeId = null;
          design = sanitizeDesign(m.design);
        }
        cleanSnapshot = encodeDesign(design);
        setDirty(false);
        nameInput.value = design.name;
      }
      canChat = Boolean(m.canChat);
      chatWhy = m.why || '';
      chatAllowed();
      paint();
      drawShop();
      if (activeTab === 'saved') drawSaved();
      document.documentElement.classList.add('designer-ready');
    } else if (m.type === 'f1-designer-chat-reply') {
      pending.get(m.id)?.({ status: m.status, json: m.json });
      pending.delete(m.id);
    }
  });

  api.setDriver(true);
  say('ai', 'Hi, I am your Team designer. Tell me the car you have in mind: colours, a mood, logos, sponsors, mascots, or a theme. You can also drop in pictures for inspiration.');
  say('note', 'No chrome or mirror paint. Ask for custom logos, emblems, or graphics and Nano Banana will generate transparent decals and apply them onto your car.');
  chatAllowed();
  paint();
  showView(api.part === 'helmet' ? 'cockpit_34' : 'front_right_34');
  if (inGame) {
    post('f1-designer-ready');
    // Safety fallback if parent message is delayed
    setTimeout(() => document.documentElement.classList.add('designer-ready'), 500);
  } else {
    document.documentElement.classList.add('designer-ready');
  }

  window.__DESIGNER__ = {
    get design() { return design; },
    get saved() { return savedList; },
    set: (d) => { design = sanitizeDesign(d); changed(true); },
    save: openSaveDialog,
    back: requestBack,
    tab,
  };
}
