/**
 * The design studio: the car studio page (car-studio.html?designer=1) with a panel for designing your own car.
 * The Garage opens it in a frame over the game and talks to it with messages:
 *
 *   studio -> game   f1-designer-ready                      the studio has loaded
 *   game -> studio   f1-designer-init { design, canChat }   the design to start from
 *   studio -> game   f1-designer-chat { id, body }          a message for the Team designer (the game holds the sign-in)
 *   game -> studio   f1-designer-chat-reply { id, status, json }
 *   studio -> game   f1-designer-save { design }            optimised and ready to keep
 *   studio -> game   f1-designer-close
 *
 * Opened on its own (no game round it), it keeps the design in this browser and asks the designer directly.
 */
import {
  DEFAULT_DESIGN, FINISHES, AREAS, LAYER_TYPES, HELMET_PATTERNS, MAX_LAYERS,
  sanitizeDesign, optimiseDesign, encodeDesign, decodeDesign, SPONSORS, SPONSOR_PLACES, SPONSOR_INKS } from './customDesign.js';
import { DECAL_SLOTS } from './teamDecals.js';
import * as THREE from 'three';
import { setCustomDesign } from './carModel.js';
import { initTabSounds } from '../ui/uiSound.js';

const STORE_KEY = 'f1_gn_custom_design_v1';
const PANEL_W = 400;
const SHEET_H = 0.46; // on a phone the panel is a sheet over the lower part of the screen

const CSS = `
#ds-panel{position:fixed;top:0;right:0;bottom:0;width:${PANEL_W}px;z-index:20;display:flex;flex-direction:column;
  background:rgba(4,12,32,.94);border-left:1px solid rgba(255,255,255,.12);color:#e8edf6;font-size:13px}
#ds-panel *{box-sizing:border-box}
#ds-head{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid rgba(255,255,255,.1)}
#ds-head strong{font-size:14px;letter-spacing:.08em;flex:1}
#ds-tabs{display:flex;border-bottom:1px solid rgba(255,255,255,.1)}
#ds-tabs button{flex:1;border:0;border-radius:0;background:none;padding:10px 6px;font-weight:700;letter-spacing:.06em;color:#93a1b8;border-bottom:2px solid transparent}
#ds-tabs button.on{color:#fff;border-bottom-color:#ff1e2d}
.ds-body{flex:1;overflow:auto;padding:12px 14px;display:none;-webkit-overflow-scrolling:touch}
.ds-body.on{display:block}
#ds-chat.on{display:flex;flex-direction:column;padding:0}
#ds-log{flex:1;overflow:auto;padding:12px 14px;display:flex;flex-direction:column;gap:8px}
.ds-msg{max-width:88%;padding:8px 11px;border-radius:12px;line-height:1.4;white-space:pre-wrap;overflow-wrap:anywhere}
.ds-msg.me{align-self:flex-end;background:#1d4ed8}
.ds-msg.ai{align-self:flex-start;background:rgba(255,255,255,.09)}
.ds-msg.note{align-self:center;background:none;color:#93a1b8;font-size:12px;text-align:center}
.ds-msg img{display:inline-block;width:54px;height:54px;object-fit:cover;border-radius:6px;margin:0 4px 4px 0;vertical-align:top}
#ds-send{border-top:1px solid rgba(255,255,255,.1);padding:10px 12px;display:flex;flex-direction:column;gap:8px}
#ds-thumbs{display:flex;gap:6px}
#ds-thumbs span{position:relative}
#ds-thumbs img{width:46px;height:46px;object-fit:cover;border-radius:6px;display:block}
#ds-thumbs button{position:absolute;top:-6px;right:-6px;width:18px;height:18px;padding:0;border-radius:50%;font-size:11px;line-height:1;background:#0b1220}
#ds-send .row{display:flex;gap:8px;align-items:flex-end}
#ds-text{flex:1;resize:none;min-height:40px;max-height:110px;border-radius:8px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.07);color:#fff;padding:9px 10px;font:inherit}
.ds-row{display:flex;align-items:center;gap:8px;margin:7px 0}
.ds-row label{flex:0 0 92px;color:#93a1b8}
.ds-row input[type=text]{flex:1;min-width:0;border-radius:6px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.07);color:#fff;padding:6px 8px;font:inherit}
.ds-row input[type=color]{width:40px;height:28px;padding:0;border:1px solid rgba(255,255,255,.25);border-radius:6px;background:none}
.ds-row input[type=range]{flex:1;min-width:0}
.ds-row select{flex:1;min-width:0}
.ds-h{margin:16px 0 4px;font-size:11px;font-weight:800;letter-spacing:.12em;color:#ffc928}
.ds-layer{border:1px solid rgba(255,255,255,.12);border-radius:10px;padding:8px 10px;margin:8px 0;background:rgba(255,255,255,.03)}
.ds-layer .top{display:flex;align-items:center;gap:6px}
.ds-layer .top select{flex:1;min-width:0}
.ds-layer .top button{padding:4px 8px}
#ds-pop{position:fixed;z-index:30;display:none;width:268px;padding:12px;border-radius:4px;background:#0b0e14;border:1px solid rgba(255,255,255,.22);border-top:3px solid #ffc928;box-shadow:0 18px 50px rgba(0,0,0,.6);color:#e8edf6;font-size:12px}
#ds-pop.on{display:block}
.ds-pop-title{font-size:15px;font-weight:900;font-style:italic;margin-bottom:8px}
.ds-paints{display:grid;grid-template-columns:repeat(7,1fr);gap:6px;margin:8px 0 2px}
.ds-paint{aspect-ratio:1;padding:0;border-radius:50%;border:2px solid rgba(255,255,255,.18);cursor:pointer;transition:transform .08s}
.ds-paint:hover{transform:scale(1.18);border-color:#fff}
.ds-paint.on{border-color:#fff;box-shadow:0 0 0 2px #0b0e14,0 0 0 4px #ffc928}
.ds-mix{position:relative;overflow:hidden;background:conic-gradient(#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)}
.ds-mix input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
.ds-chips{display:flex;flex-wrap:wrap;gap:5px;margin:6px 0}
.ds-chip{padding:4px 9px;border-radius:3px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.05);color:#c3ccd9;font-size:11.5px;font-weight:600}
.ds-chip:hover{border-color:rgba(255,255,255,.45);color:#fff}
.ds-chip.on{background:#ffc928;border-color:#ffc928;color:#14171d;font-weight:800}
.ds-pop-sub{margin:8px 0 0;font-size:10.5px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#93a0b2}
.ds-size{width:100%;accent-color:#ffc928;margin:4px 0}
.ds-wide{width:100%;margin-top:8px;padding:8px;border-radius:3px}
.ds-dot{width:28px;height:28px;flex:none;padding:0;border-radius:50%;border:2px solid rgba(255,255,255,.3);cursor:pointer}
.ds-dot:hover{border-color:#fff}
.ds-layer-name{flex:1;text-align:left;border:0;background:none;font-weight:700;color:#fff;padding:4px 2px}
.ds-layer.open{border-color:#ffc928}
.ds-row input[type=range]{accent-color:#ffc928}
#ds-hint{position:fixed;left:14px;bottom:14px;z-index:20;padding:7px 12px;border-radius:3px;background:rgba(11,14,20,.8);border:1px solid rgba(255,255,255,.14);color:#dbe2ea;font-size:12px;pointer-events:none}
#ds-foot{display:flex;gap:8px;padding:10px 14px;border-top:1px solid rgba(255,255,255,.1);align-items:center}
#ds-foot .grow{flex:1;color:#93a1b8;font-size:12px}
#ds-save{background:#ffc928;color:#14171d;font-weight:800;border-color:#ffc928;padding:8px 16px;border-radius:3px}
#ds-views{position:fixed;left:12px;top:12px;z-index:20;display:flex;gap:6px;flex-wrap:wrap}
#ds-done{position:fixed;inset:0;z-index:40;background:rgba(2,8,22,.8);display:none;align-items:center;justify-content:center;padding:20px}
#ds-done.on{display:flex}
#ds-done div{max-width:420px;background:#081530;border:1px solid rgba(255,255,255,.16);border-radius:14px;padding:18px 20px;line-height:1.45}
#ds-done h3{margin:0 0 8px;font-size:15px}
#ds-done ul{margin:8px 0 12px 18px;padding:0;color:#c5cfdf}
#ds-done .btns{display:flex;gap:8px;justify-content:flex-end}
button:disabled{opacity:.45;cursor:default}
@media (max-width:760px){
  #ds-panel{top:auto;left:0;width:auto;height:${Math.round(SHEET_H * 100)}%;border-left:0;border-top:1px solid rgba(255,255,255,.14)}
  .ds-row label{flex-basis:80px}
  #ds-hint{bottom:auto;top:50px}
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
 * @param api what the studio page offers: { car, setView, setDriver, renderNow, camera, renderer }
 */
export function startDesigner(api) {
  const inGame = window.parent !== window;
  const post = (type, data = {}) => window.parent.postMessage({ type, ...data }, window.location.origin);

  let design = sanitizeDesign(decodeDesign((() => { try { return localStorage.getItem(STORE_KEY); } catch { return null; } })()) || DEFAULT_DESIGN);
  let canChat = !inGame; // (in the game, the game says whether the player is signed in)
  let chatWhy = '';
  const talk = []; // { role, text }
  let pictures = []; // data URLs waiting to be sent
  let busy = false;

  document.head.append(el('style', {}, CSS));
  initTabSounds();
  document.getElementById('hud')?.classList.add('hidden');
  const label = document.getElementById('label');
  if (label) label.style.display = 'none';

  // ---- the car follows the design -------------------------------------------------------------------------
  let paintTimer = 0;
  const paint = () => {
    setCustomDesign(design);
    if (api.car.liveryKey !== 'custom') api.car.setLivery('custom');
    else api.car.refreshCustomDesign();
    api.car.setHelmet(null);
    api.renderNow();
  };
  const changed = (redrawForm = false) => {
    clearTimeout(paintTimer);
    paintTimer = setTimeout(paint, 90);
    if (redrawForm) drawShop();
  };

  // ---- views ----------------------------------------------------------------------------------------------
  const VIEWS = [['front_right_34', 'Front'], ['top_side_34', 'Above'], ['side', 'Side'], ['rear_34', 'Rear'], ['cockpit_34', 'Helmet']];
  const viewBar = el('div', { id: 'ds-views' });
  const showView = (name) => {
    api.setView(name);
    frameCar();
    for (const b of viewBar.children) b.classList.toggle('active', b.dataset.v === name);
  };
  for (const [v, name] of VIEWS) viewBar.append(el('button', { 'data-v': v, onclick: () => showView(v) }, name));
  document.body.append(viewBar);

  // The car sits in the part of the screen the panel leaves free.
  function frameCar() {
    const cam = api.camera();
    if (!cam.isPerspectiveCamera) return;
    const W = window.innerWidth, H = window.innerHeight;
    if (W > 760) {
      cam.aspect = (W + PANEL_W) / H;
      cam.setViewOffset(W + PANEL_W, H, PANEL_W, 0, W, H);
      cam.zoom = Math.max(0.5, (W - PANEL_W) / W); // (the views were framed for the whole window)
    } else {
      // (the views were framed for a wide screen: on an upright phone the car is drawn smaller, so all of it shows)
      cam.zoom = Math.min(1, (W / (H * (1 - SHEET_H))) / 1.78);
      const P = Math.round(H * SHEET_H);
      cam.aspect = W / (H + P);
      cam.setViewOffset(W, H + P, 0, P, W, H);
    }
    cam.updateProjectionMatrix();
  }
  window.addEventListener('resize', () => setTimeout(frameCar, 0));

  // ---- panel ----------------------------------------------------------------------------------------------
  const chatBody = el('div', { class: 'ds-body on', id: 'ds-chat' });
  const shopBody = el('div', { class: 'ds-body', id: 'ds-shop' });
  const tabChat = el('button', { class: 'on', onclick: () => tab('chat') }, 'TEAM DESIGNER');
  const tabShop = el('button', { onclick: () => tab('shop') }, 'PAINT SHOP');
  const tab = (which) => {
    tabChat.classList.toggle('on', which === 'chat');
    tabShop.classList.toggle('on', which === 'shop');
    chatBody.classList.toggle('on', which === 'chat');
    shopBody.classList.toggle('on', which === 'shop');
    if (which === 'shop') drawShop();
  };
  const status = el('span', { class: 'grow' }, '');
  const saveBtn = el('button', { id: 'ds-save', onclick: () => save() }, 'SAVE DESIGN');
  const panel = el('div', { id: 'ds-panel' },
    el('div', { id: 'ds-head' }, el('strong', {}, 'DESIGN STUDIO'), el('button', { onclick: () => close() }, 'Close')),
    el('div', { id: 'ds-tabs' }, tabChat, tabShop),
    chatBody, shopBody,
    el('div', { id: 'ds-foot' }, status, el('button', { onclick: () => { design = sanitizeDesign(DEFAULT_DESIGN); changed(true); } }, 'Start over'), saveBtn),
  );
  document.body.append(panel);

  // ---- Team designer --------------------------------------------------------------------------------------
  const log = el('div', { id: 'ds-log' });
  const thumbs = el('div', { id: 'ds-thumbs' });
  const text = el('textarea', { id: 'ds-text', rows: '2', maxlength: '600', placeholder: 'Describe the car you want…' });
  const file = el('input', { type: 'file', accept: 'image/*', multiple: true, style: 'display:none' });
  const attach = el('button', { title: 'Add a picture', onclick: () => file.click() }, '+ Picture');
  const send = el('button', { onclick: () => sendChat() }, 'Send');
  chatBody.append(log, el('div', { id: 'ds-send' }, thumbs, el('div', { class: 'row' }, text, el('div', { style: 'display:flex;flex-direction:column;gap:6px' }, attach, send)), file));

  const say = (kind, body, pics = []) => {
    const m = el('div', { class: `ds-msg ${kind}` });
    for (const p of pics) m.append(el('img', { src: p, alt: '' }));
    m.append(body);
    log.append(m);
    log.scrollTop = log.scrollHeight;
    return m;
  };
  const drawThumbs = () => {
    thumbs.replaceChildren(...pictures.map((p, i) => el('span', {}, el('img', { src: p, alt: '' }),
      el('button', { title: 'Remove', onclick: () => { pictures.splice(i, 1); drawThumbs(); } }, '×'))));
  };
  file.addEventListener('change', async () => {
    for (const f of [...file.files].slice(0, 2 - pictures.length)) {
      try { pictures.push(await shrinkPicture(f)); } catch { say('note', 'That picture could not be read.'); }
    }
    file.value = '';
    drawThumbs();
  });
  text.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat(); }
  });
  const chatAllowed = () => {
    const ok = canChat && !busy;
    send.disabled = !ok;
    attach.disabled = !ok;
    text.disabled = !canChat;
    text.placeholder = canChat ? 'Describe the car you want…' : (chatWhy || 'Sign in to talk to the Team designer.');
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

  async function sendChat() {
    const words = text.value.trim();
    if (!canChat || busy || (!words && !pictures.length)) return;
    const mine = words || 'Take your lead from these pictures.';
    const pics = pictures;
    pictures = [];
    drawThumbs();
    text.value = '';
    say('me', mine, pics);
    talk.push({ role: 'user', text: mine });
    busy = true;
    chatAllowed();
    const waiting = say('note', 'The designer is sketching…');
    const { status: code, json } = await ask({ messages: talk.slice(-12), design, images: pics });
    waiting.remove();
    busy = false;
    if (code === 200 && json?.design) {
      design = sanitizeDesign(json.design);
      talk.push({ role: 'assistant', text: json.reply || '' });
      say('ai', json.reply || 'Here is a new take.');
      changed();
    } else {
      talk.pop(); // (the message was not answered: it is not part of the conversation)
      say('note', json?.message || 'The designer could not answer. Please try again.');
      if (code === 401 || code === 503) { canChat = false; chatWhy = json?.message || ''; }
    }
    chatAllowed();
  }

  // ---- colours are picked from a palette of paints, on the car itself or from the panel -------------------
  const PAINTS = ['#f4f6f8', '#c9ced6', '#8b929b', '#3a3f47', '#111318', '#7a1630', '#e11d2e',
    '#ff5a1f', '#ff8a00', '#ffc928', '#f3e600', '#b7e000', '#35c84a', '#0a8a3a',
    '#0a4d43', '#00c2a8', '#22d3ee', '#1e9bf0', '#1456e0', '#0e2a8a', '#0b1638',
    '#6d3df5', '#a855f7', '#e04fd0', '#ff5fa2', '#6b3a1e', '#c8a165', '#e8d9b5'];
  const pop = el('div', { id: 'ds-pop' });
  document.body.append(pop);
  const closePop = () => { pop.classList.remove('on'); pop.replaceChildren(); };
  document.addEventListener('pointerdown', (e) => { if (pop.classList.contains('on') && !pop.contains(e.target)) closePop(); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePop(); });

  /** A small card of paints at (x, y). `top` and `bottom` are extra rows (shape, finish, remove...). */
  function openPalette({ x, y, title, get, set, top = [], bottom = [], beside = false }) {
    const grid = el('div', { class: 'ds-paints' });
    const mark = () => { for (const b of grid.children) b.classList.toggle('on', b.dataset.c === get()); };
    for (const c of PAINTS) {
      grid.append(el('button', { class: 'ds-paint', 'data-c': c, title: c, style: `background:${c}`, onclick: () => { set(c); mark(); } }));
    }
    const own = el('input', { type: 'color', value: get(), title: 'Mix your own', oninput: (e) => { set(e.target.value); mark(); } });
    grid.append(el('label', { class: 'ds-paint ds-mix', title: 'Mix your own' }, own));
    mark();
    showCard([el('div', { class: 'ds-pop-title' }, title), ...top, grid, ...bottom], x, y, beside);
  }
  function showCard(kids, x, y, beside) {
    pop.replaceChildren(...kids);
    pop.classList.add('on');
    const w = pop.offsetWidth, h = pop.offsetHeight;
    // on the car the card stands beside the spot that was clicked, so the paint under it stays in view
    const free = window.innerWidth > 760 ? window.innerWidth - PANEL_W : window.innerWidth;
    const left = !beside ? x - w / 2 : x + 36 + w <= free ? x + 36 : x - 36 - w;
    const topPx = beside ? y - h / 2 : y;
    pop.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, left))}px`;
    pop.style.top = `${Math.max(8, Math.min(window.innerHeight - h - 8, topPx))}px`;
  }
  const chips = (options, value, set) => {
    const r = el('div', { class: 'ds-chips' });
    for (const [k, name] of Object.entries(options)) {
      r.append(el('button', { class: `ds-chip${k === value ? ' on' : ''}`, onclick: () => set(k) }, typeof name === 'string' ? name : name.name));
    }
    return r;
  };
  const LINES = { low: 'Low', belt: 'Middle', high: 'High' };

  let onCar = false; // (the card was opened by a click on the car)
  function popBody(x, y) {
    const d = design;
    openPalette({
      beside: onCar, x, y, title: 'Body paint', get: () => d.base, set: (v) => { d.base = v; changed(true); },
      top: [chips(FINISHES, d.finish, (v) => { d.finish = v; changed(true); popBody(x, y); })],
      bottom: [el('button', { class: 'ds-wide', disabled: d.layers.length >= MAX_LAYERS, onclick: () => {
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
      bottom: [el('button', { class: 'ds-wide', onclick: () => { d.layers.splice(i, 1); changed(true); closePop(); } }, 'Remove this shape'), ...sponsorHere()],
    });
  }
  // ---- sponsors: a mark from the game's own list on a fixed place of the car
  let herePlace = null; // (the sponsor place under the last click on the car, if any)
  const sponsorHere = () => (herePlace ? [el('button', { class: 'ds-wide', onclick: () => popSponsor(herePlace, lastX, lastY) }, `+ Sponsor on the ${SPONSOR_PLACES[herePlace].toLowerCase()}`)] : []);
  let lastX = 0, lastY = 0;
  function popSponsor(place, x, y) {
    const d = design;
    const set = (k) => { if (k === 'none') delete d.sponsors[place]; else d.sponsors[place] = k; changed(true); popSponsor(place, x, y); };
    showCard([
      el('div', { class: 'ds-pop-title' }, `Sponsor: ${SPONSOR_PLACES[place].toLowerCase()}`),
      chips({ none: 'None', ...SPONSORS }, d.sponsors[place] || 'none', set),
      el('div', { class: 'ds-pop-sub' }, 'Lettering'),
      chips(SPONSOR_INKS, d.sponsorInk, (v) => { d.sponsorInk = v; changed(true); popSponsor(place, x, y); }),
    ], x, y, onCar);
  }
  /** The sponsor place at a point of the car's side (chassis coordinates), if any. */
  function placeAt(local) {
    for (const place of Object.keys(SPONSOR_PLACES)) {
      const [z, yy, len, high] = DECAL_SLOTS[place].at;
      if (Math.abs(local.z - z) < len / 2 && Math.abs(local.y - yy) < high / 2) return place;
    }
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

  /** Which paint is at this spot of the body: 'base' or a layer's number (read from the car's own picture). */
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
    for (let i = design.layers.length - 1; i >= 0; i--) tryOne(i, design.layers[i].color); // (the top coat wins a tie)
    tryOne('base', design.base);
    return bestD > 9000 ? 'base' : best; // (far from every paint: shading, a number, the dark belly)
  }

  function pickAt(clientX, clientY) {
    const rect = api.dom.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, api.camera());
    const matsOf = (o) => (Array.isArray(o.material) ? o.material : [o.material]);
    const toCar = (h) => (api.car.chassis || api.car.root).worldToLocal(h.point.clone());
    const hits = ray.intersectObject(api.car.root, true).filter((h) => h.object.isMesh && isShown(h.object));
    // Numbers and sponsors lie on thin clear patches over the paint: a click on a sponsor opens that sponsor,
    // anywhere else on a patch it goes through to the paint under it.
    const isDecal = (h) => matsOf(h.object).includes(api.car.finNumMat);
    onCar = true; lastX = clientX; lastY = clientY;
    herePlace = hits[0] ? placeAt(toCar(hits[0])) : null;
    if (hits[0] && isDecal(hits[0]) && herePlace && design.sponsors[herePlace]) return popSponsor(herePlace, clientX, clientY);
    const hit = hits.find((h) => !isDecal(h));
    if (!hit) return closePop();
    const o = hit.object, y = clientY;
    const mats = matsOf(o);
    if (api.car.helmetGrp && isUnder(o, api.car.helmetGrp)) return popHelmet(clientX, y);
    if (mats.includes(api.car.paintMat)) {
      const what = paintAt(hit.uv);
      return what === 'base' ? popBody(clientX, y) : popLayer(what, clientX, y);
    }
    const local = toCar(hit);
    if (mats.includes(api.car.wingSolidMat) || local.z > 2.15 || (local.z < -1.95 && local.y > 0.45)) return popWings(clientX, y);
    hint.textContent = 'That part stays carbon black. Try the body, the wings or the helmet.';
    closePop();
  }
  const hint = el('div', { id: 'ds-hint' }, 'Click any part of the car to paint it');
  document.body.append(hint);
  let down = null;
  api.dom.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  api.dom.addEventListener('pointerup', (e) => {
    if (!down) return;
    const still = Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6 && performance.now() - down.t < 500;
    down = null;
    if (still) pickAt(e.clientX, e.clientY); // (a drag turns the car instead)
  });

  // ---- Paint shop: the same paints as a list --------------------------------------------------------------
  const dot = (title, get, set) => {
    const b = el('button', { class: 'ds-dot', title, style: `background:${get()}`, onclick: () => {
      const r = b.getBoundingClientRect();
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
      row('Name', el('input', { type: 'text', maxlength: '24', value: d.name, onchange: (e) => { d.name = e.target.value; design = sanitizeDesign(d); drawShop(); } })),
      row('Body', dot('Body paint', () => d.base, (v) => { d.base = v; }), chips(FINISHES, d.finish, (v) => { d.finish = v; changed(true); })),
      row('Wings', dot('Wings', () => d.wings, (v) => { d.wings = v; })),
      row('Number', el('input', { type: 'text', maxlength: '2', inputmode: 'numeric', value: d.number, style: 'max-width:70px', onchange: (e) => { d.number = e.target.value; design = sanitizeDesign(d); changed(true); } })),
      el('div', { class: 'ds-h' }, `SHAPES (${d.layers.length} OF ${MAX_LAYERS})`),
    ];
    d.layers.forEach((l, i) => {
      const uses = LAYER_TYPES[l.type].uses;
      const move = (to) => { d.layers.splice(to, 0, d.layers.splice(i, 1)[0]); openLayer = to; changed(true); };
      const box = el('div', { class: `ds-layer${openLayer === i ? ' open' : ''}` },
        el('div', { class: 'top' },
          dot(LAYER_TYPES[l.type].name, () => l.color, (v) => { l.color = v; }),
          el('button', { class: 'ds-layer-name', onclick: () => { openLayer = openLayer === i ? -1 : i; drawShop(); } }, LAYER_TYPES[l.type].name),
          el('button', { title: 'Paint earlier (under)', disabled: i === 0, onclick: () => move(i - 1) }, '↑'),
          el('button', { title: 'Paint later (on top)', disabled: i === d.layers.length - 1, onclick: () => move(i + 1) }, '↓'),
          el('button', { title: 'Remove', onclick: () => { d.layers.splice(i, 1); openLayer = -1; changed(true); } }, '×'),
        ));
      if (openLayer === i) {
        box.append(chips(LAYER_TYPES, l.type, (v) => { d.layers[i] = { type: v, color: l.color, size: l.size, line: l.line, area: l.area }; design = sanitizeDesign(d); changed(true); }));
        if (uses.includes('size')) box.append(row('Size', el('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(l.size ?? 0.5), oninput: (e) => { l.size = Number(e.target.value); changed(); } })));
        if (uses.includes('line')) box.append(row('Line', chips(LINES, l.line || 'low', (v) => { l.line = v; changed(true); })));
        if (uses.includes('area')) box.append(row('Where', chips(AREAS, l.area || 'all', (v) => { l.area = v; changed(true); })));
      }
      kids.push(box);
    });
    kids.push(el('button', { class: 'ds-wide', disabled: d.layers.length >= MAX_LAYERS, onclick: () => { d.layers.push({ type: 'band', color: '#f4f6f8', size: 0.4, line: 'low' }); openLayer = d.layers.length - 1; changed(true); } }, '+ Add a shape'));
    kids.push(el('div', { class: 'ds-h' }, 'SPONSORS'));
    for (const [place, name] of Object.entries(SPONSOR_PLACES)) {
      const b = el('button', { class: `ds-chip${d.sponsors[place] ? ' on' : ''}`, onclick: () => { const r = b.getBoundingClientRect(); onCar = false; popSponsor(place, r.left + r.width / 2, r.bottom + 6); } }, SPONSORS[d.sponsors[place]] || 'None');
      kids.push(row(name, b));
    }
    kids.push(
      el('div', { class: 'ds-h' }, 'HELMET'),
      row('Colours', dot('Helmet shell', () => d.helmet.base, (v) => { d.helmet.base = v; }), dot('Helmet colour 1', () => d.helmet.a, (v) => { d.helmet.a = v; }),
        dot('Helmet colour 2', () => d.helmet.b, (v) => { d.helmet.b = v; }), dot('Helmet fine line', () => d.helmet.pin, (v) => { d.helmet.pin = v; })),
      row('Pattern', chips(HELMET_PATTERNS, d.helmet.pattern, (v) => { d.helmet.pattern = v; changed(true); })),
    );
    shopBody.replaceChildren(...kids);
  }

  // ---- saving ---------------------------------------------------------------------------------------------
  const done = el('div', { id: 'ds-done' });
  document.body.append(done);
  function save() {
    const { design: best, notes } = optimiseDesign(design);
    design = best;
    paint();
    drawShop();
    const bytes = encodeDesign(best).length;
    const finish = () => {
      try { localStorage.setItem(STORE_KEY, encodeDesign(best)); } catch {}
      done.classList.remove('on');
      if (inGame) post('f1-designer-save', { design: best });
      else status.textContent = 'Saved in this browser.';
    };
    const list = el('ul', {});
    for (const n of notes) list.append(el('li', {}, n));
    done.replaceChildren(el('div', {},
      el('h3', {}, notes.length ? 'Optimised for the track' : 'Ready for the track'),
      el('p', {}, notes.length
        ? 'To keep your car easy to read at speed, a few things were adjusted:'
        : 'Nothing needed changing: your design reads well at speed.'),
      notes.length ? list : '',
      el('p', { style: 'color:#93a1b8;font-size:12px' }, `Your car and your team mate's are painted once, from a ${bytes}-character recipe, onto the same surfaces as every other car, so the design does not cost any frame rate.`),
      el('div', { class: 'btns' }, el('button', { onclick: () => done.classList.remove('on') }, 'Keep editing'), el('button', { id: 'ds-save', onclick: finish }, 'Save'))));
    done.classList.add('on');
  }
  function close() {
    if (inGame) post('f1-designer-close');
    else window.history.back();
  }

  // ---- talking to the game --------------------------------------------------------------------------------
  window.addEventListener('message', (e) => {
    if (e.origin !== window.location.origin || e.source !== window.parent) return;
    const m = e.data || {};
    if (m.type === 'f1-designer-init') {
      if (m.design) design = sanitizeDesign(m.design);
      canChat = Boolean(m.canChat);
      chatWhy = m.why || '';
      chatAllowed();
      paint();
      drawShop();
    } else if (m.type === 'f1-designer-chat-reply') {
      pending.get(m.id)?.({ status: m.status, json: m.json });
      pending.delete(m.id);
    }
  });

  api.setDriver(true);
  say('ai', 'Hi, I am your Team designer. Tell me the car you have in mind: colours, a mood, a country, an animal, anything. You can add a picture for inspiration.');
  say('note', 'No chrome or mirror paint. Sponsors come from the game\'s own list; other words and logos are not possible.');
  chatAllowed();
  paint();
  showView('front_right_34');
  if (inGame) post('f1-designer-ready');

  window.__DESIGNER__ = { get design() { return design; }, set: (d) => { design = sanitizeDesign(d); changed(true); }, save, tab };
}
