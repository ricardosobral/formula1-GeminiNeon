// On-screen controls for phones and tablets.
//   left thumb   steer (left / right)
//   right thumb  push up = throttle, pull down = brake (and reverse when stopped)
//   double tap   left half = Boost on/off, right half = Active Aero on/off
// The rings rest in the bottom corners, but each one jumps to wherever its thumb lands, so there is no need to look down.
// A double tap works with the driving thumb itself or with another finger while that thumb keeps driving.

const TAP_MS = 220;         // a touch shorter than this that hardly moved is a tap
const DOUBLE_TAP_MS = 320;  // longest gap between the two taps
const TAP_MOVE = 14;        // px
const THROTTLE_GRACE_MS = 240; // the throttle stays on this long after the thumb lifts, so a double tap costs no speed

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const curve = (v, dead, full, power) => {
  const a = clamp((Math.abs(v) - dead) / (full - dead), 0, 1);
  return Math.sign(v) * Math.pow(a, power);
};

export class TouchControls {
  constructor(stageEl, { onPause, onReset, onCamera, onBoost, onAero, isDriving }) {
    this.cb = { onPause, onReset, onCamera, onBoost, onAero, isDriving };
    this.active = false;
    this.boost = false;
    this._aeroQueued = false;
    this._throttleHeld = { value: 0, until: 0 };

    this.el = document.createElement('div');
    this.el.className = 'touch-layer';
    this.el.innerHTML =
      '<div class="touch-stick touch-steer"><span class="touch-tag">2× TAP <b>BOOST</b></span><i class="touch-axis"></i><div class="touch-knob"></div></div>' +
      '<div class="touch-stick touch-pedal"><span class="touch-tag">2× TAP <b>AERO</b></span><em class="touch-go">GO</em><em class="touch-brake">BRAKE</em><div class="touch-knob"></div></div>' +
      '<div class="touch-btns"><button type="button" data-act="onPause" aria-label="Pause">❚❚</button>' +
      '<button type="button" data-act="onCamera">CAM</button><button type="button" data-act="onReset">RESET</button></div>';
    const rotate = document.createElement('div');
    rotate.className = 'touch-rotate';
    rotate.innerHTML = '<div class="touch-rotate-phone"></div><strong>Turn your phone sideways</strong><span>The game is played in landscape</span>';
    stageEl.appendChild(this.el);
    document.body.appendChild(rotate);

    const side = (cls) => ({ el: this.el.querySelector(cls), knob: this.el.querySelector(`${cls} .touch-knob`), id: null, ox: 0, oy: 0, x: 0, y: 0, lastTap: null });
    this.left = side('.touch-steer');
    this.right = side('.touch-pedal');
    this.touches = new Map(); // pointerId -> { side, t, x, y, moved }

    this.el.addEventListener('pointerdown', (e) => this._down(e));
    this.el.addEventListener('pointermove', (e) => this._move(e));
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) this.el.addEventListener(ev, (e) => this._up(e));
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
    this.el.querySelector('.touch-btns').addEventListener('click', (e) => {
      const act = e.target.closest('button')?.dataset.act;
      if (act) this.cb[act]();
    });

    // Shown on devices driven by touch, and on any other as soon as its screen is touched; a key press puts them away.
    const forced = new URLSearchParams(window.location.search).get('touch') === '1';
    if (forced || window.matchMedia('(pointer: coarse)').matches) this.setActive(true);
    window.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') this.setActive(true); }, true);
    window.addEventListener('keydown', (e) => { if (e.isTrusted && !e.target?.matches?.('input, textarea')) this.setActive(false); }, true);
    window.addEventListener('blur', () => this.release());
    document.addEventListener('gesturestart', (e) => e.preventDefault()); // Safari's pinch zoom

    const portrait = window.matchMedia('(orientation: portrait)');
    portrait.addEventListener?.('change', () => {
      if (!this.active) return;
      this.release();
      if (portrait.matches && this.cb.isDriving()) this.cb.onPause();
    });
    // Android: fill the screen and hold it in landscape. (iPhones do not offer this to web pages.)
    document.addEventListener('click', (e) => {
      if (!this.active || !e.target.closest?.('#btn-drive, #btn-resume')) return;
      const root = document.documentElement;
      if (document.fullscreenElement || !root.requestFullscreen || !window.matchMedia('(pointer: coarse)').matches) return;
      root.requestFullscreen({ navigationUI: 'hide' }).then(() => screen.orientation?.lock?.('landscape')).catch(() => {});
    });
  }

  setActive(on) {
    if (this.active === on) return;
    this.active = on;
    document.documentElement.classList.toggle('touch-mode', on);
    if (!on) { this.release(); this.boost = false; }
    window.dispatchEvent(new Event('resize'));
  }

  release() {
    this.touches.clear();
    for (const s of [this.left, this.right]) this._letGo(s);
    this._throttleHeld.value = 0;
  }

  _letGo(s) {
    s.id = null;
    s.x = s.y = 0;
    s.el.classList.remove('held');
    s.el.style.left = s.el.style.top = '';
    s.knob.style.transform = '';
  }

  _down(e) {
    if (e.target.closest('button')) return;
    e.preventDefault();
    const box = this.el.getBoundingClientRect();
    const x = e.clientX - box.left, y = e.clientY - box.top, now = performance.now();
    const isLeft = x < box.width / 2;
    const s = isLeft ? this.left : this.right;
    try { this.el.setPointerCapture(e.pointerId); } catch (_e) { /* pointer already gone */ }

    if (s.lastTap && now - s.lastTap < DOUBLE_TAP_MS) {
      s.lastTap = null;
      this.touches.set(e.pointerId, { s, t: -1e9, x, y, moved: true }); // the second tap cannot begin another pair
      if (isLeft) this.cb.onBoost(); else this.cb.onAero();
      navigator.vibrate?.(15);
    } else {
      this.touches.set(e.pointerId, { s, t: now, x, y, moved: false });
    }

    if (s.id !== null) return; // this side's thumb is already driving: an extra finger only taps
    s.id = e.pointerId;
    this.radius = s.el.offsetWidth / 2;
    const m = this.radius * 0.8;
    s.ox = clamp(x, m, box.width - m);
    s.oy = clamp(y, m, box.height - m);
    s.el.style.left = `${s.ox}px`;
    s.el.style.top = `${s.oy}px`;
    s.el.classList.add('held');
    this._steerTo(s, x, y);
  }

  _move(e) {
    const t = this.touches.get(e.pointerId);
    if (!t) return;
    const box = this.el.getBoundingClientRect();
    const x = e.clientX - box.left, y = e.clientY - box.top;
    if (Math.hypot(x - t.x, y - t.y) > TAP_MOVE) t.moved = true;
    if (t.s.id === e.pointerId) this._steerTo(t.s, x, y);
  }

  _up(e) {
    const t = this.touches.get(e.pointerId);
    if (!t) return;
    this.touches.delete(e.pointerId);
    const now = performance.now();
    if (e.type === 'pointerup' && !t.moved && now - t.t < TAP_MS) t.s.lastTap = now;
    if (t.s.id === e.pointerId) this._letGo(t.s);
  }

  _steerTo(s, x, y) {
    const r = this.radius;
    s.x = clamp((x - s.ox) / r, -1, 1);
    s.y = clamp((s.oy - y) / r, -1, 1); // up is positive
    const kx = s === this.left ? s.x * r * 0.62 : 0, ky = s === this.right ? -s.y * r * 0.62 : 0;
    s.knob.style.transform = `translate(${kx.toFixed(1)}px, ${ky.toFixed(1)}px)`;
  }

  /** The current controls; phys is used to switch Boost off when the battery is empty or the car is braking. */
  read(phys) {
    const now = performance.now();
    const pedal = curve(this.right.y, 0.10, 0.72, 1.15);
    let throttle = Math.max(0, pedal);
    const brake = Math.max(0, -pedal);
    if (throttle > 0.02) {
      this._throttleHeld.value = throttle;
      this._throttleHeld.until = now + THROTTLE_GRACE_MS;
    } else if (brake === 0 && now < this._throttleHeld.until) {
      throttle = this._throttleHeld.value;
    }
    if (this.boost && (phys.ersEnergy < 0.03 || brake > 0.25)) this.boost = false;
    const drsToggle = this._aeroQueued;
    this._aeroQueued = false;
    this.left.el.classList.toggle('on', this.boost);
    this.right.el.classList.toggle('on', Boolean(phys.drsActive));
    this.right.el.classList.toggle('ready', Boolean(phys.drsAvailable));
    return { steer: curve(this.left.x, 0.06, 0.95, 1.35), throttle, brake, ers: this.boost, drsToggle };
  }

  queueAero() { this._aeroQueued = true; }
}
