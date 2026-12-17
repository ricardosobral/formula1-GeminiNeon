// Runs car damage for the whole grid: passes each crash on to the cars in it, shows the result (broken wings, bent
// wheels, smoke, the damage card on screen), tells the other drivers online, and remembers it for the replay.
// The rules themselves - what breaks and what it costs - are in damage.js.
import { CarDamage, DAMAGE_LEVELS, DAMAGE_PARTS, WING_END_GONE, WING_GONE, describeDamage } from './damage.js';
import { crashSeverity } from '../scene/crashDebris.js';
import { IS_PHONE } from '../phone.js';

const PREF_KEY = 'f1_gn_damage_v1';
const SEND_EVERY = 0.2; // s
const RIVALS_ONLY = 0.55; // how much of a crash between two AI cars counts as damage
const tint = (d) => (d < 0.05 ? '#7c8796' : d < 0.35 ? '#ffd23f' : d < 0.7 ? '#ff9f2e' : '#ff3b3b');

export class DamageDirector {
  constructor(app) {
    this.app = app;
    this.choice = 'off'; // the player's own setting; an online room has its own
    try {
      const saved = localStorage.getItem(PREF_KEY);
      if (DAMAGE_LEVELS[saved]) this.choice = saved;
    } catch { /* storage unavailable */ }
    this._shown = new WeakMap(); // car model -> damage version it was last drawn with
    this._sent = new Map();
    this._sendWait = 0;
    this._log = []; // for the replay: { t, car, parts }
    this._logged = new Map();
    this._smokeWait = 0;
    this._sayWait = 0;
    this._toSay = null;
    this.card = document.getElementById('hud-damage');
    app.ai.onWallHit = (c, speed, ahead, right, nx, nz) => this._rivalIntoWall(c, speed, ahead, right, nx, nz);
    this.apply();
  }

  // ---------- settings ----------
  get level() {
    const room = this.app._mpActive ? this.app.mp?.room : null;
    if (!room) return this.choice;
    const online = room.config?.damage;
    return DAMAGE_LEVELS[online] ? online : 'off';
  }

  choose(level) {
    this.choice = DAMAGE_LEVELS[level] ? level : 'off';
    try { localStorage.setItem(PREF_KEY, this.choice); } catch { /* storage unavailable */ }
    this.apply();
  }

  /** Every car on the track follows the same setting. */
  apply() {
    const level = this.level;
    for (const { damage } of this._cars()) damage.setLevel(level);
  }

  /** New session: every car leaves the garage whole. */
  repairAll() {
    this.apply();
    for (const { damage } of this._cars()) if (damage.any) damage.repair();
    this._toSay = null;
    this.syncModels();
  }

  /** Index -1 is the player, the others follow the list of rivals. */
  *_cars() {
    const { physics, carModel, ai } = this.app;
    yield { i: -1, car: null, damage: physics.damage, model: carModel };
    for (let i = 0; i < ai.cars.length; i++) yield { i, car: ai.cars[i], damage: ai.cars[i].damage, model: ai.cars[i].model };
  }

  // ---------- crashes ----------
  /**
   * Two cars met at (cpX, cpZ). A null car is the player. A car driven on another computer is left alone here: its
   * own driver's game (or the host's, for AI cars) works out its damage and sends it.
   */
  contact(key, a, b, contact, sev) {
    // Rivals run nose to tail and bump each other far more than people do: at full strength, half the field would lose
    // a wing in the first corner of Monaco
    if (a && b && !a.netControlled && !b.netControlled) sev *= RIVALS_ONLY;
    if (sev <= 0.12 || this.level === 'off') return;
    this._strike(a, key, contact.cpX, contact.cpZ, contact.kindA, sev, contact.kindB);
    this._strike(b, key, contact.cpX, contact.cpZ, contact.kindB, sev, contact.kindA);
  }

  _strike(car, key, x, z, kind, sev, against) {
    if (car?.netControlled) return;
    const at = car ? { x: car.worldX, z: car.worldZ, yaw: car.yaw ?? 0 } : this.app.physics;
    const dx = x - at.x, dz = z - at.z;
    const s = Math.sin(at.yaw), c = Math.cos(at.yaw);
    this.hit(car, key, dx * s + dz * c, dz * s - dx * c, kind, sev, against);
  }

  /** `ahead` and `right` (m) say where on the car it was struck. */
  hit(car, key, ahead, right, kind, sev, against) {
    const damage = car ? car.damage : this.app.physics.damage;
    const changes = damage.hit(key, ahead, right, kind, sev, against);
    if (!changes) return;
    for (const part in changes) {
      const [before, after] = changes[part];
      if (part !== 'wingL' && part !== 'wingR' && part !== 'rear') continue;
      const gone = (v) => (v >= WING_GONE ? 2 : v >= WING_END_GONE ? 1 : 0);
      if (gone(after) > gone(before)) this._throwWing(car, part, gone(after) - gone(before));
    }
    if (!car) this._toSay = damage;
  }

  _rivalIntoWall(c, speed, ahead, right, nx, nz) {
    if (c.netControlled) return;
    const kind = Math.abs(ahead) > 1.9 ? 'wing' : 'tire';
    const sev = crashSeverity(speed, kind, 'wall');
    this.app.vfx?.emitCrash(`w${c.gridSlot}`, {
      x: c.worldX + nx, y: c.worldY ?? 0, z: c.worldZ + nz, s: c.s, nx: -nx, nz: -nz, sev, kindA: kind, kindB: 'wall',
      velA: this._velocity(c), velB: null, tintA: 0x3b424d, tintB: 0x252c37,
    });
    this.hit(c, 'wall', ahead, right || 0.01, kind, sev, 'wall');
  }

  _velocity(car) {
    const v = car ? this.app.ai.getCarWorldVelocity(car) : this.app.physics;
    return { x: v.vx, z: v.vz };
  }

  /** The pieces of wing that have just come off. */
  _throwWing(car, part, n) {
    const debris = this.app.vfx?.debris;
    if (!debris) return;
    const p = this.app.physics;
    const at = car ? { x: car.worldX, y: car.worldY ?? 0, z: car.worldZ, yaw: car.yaw ?? 0, s: car.s } : { x: p.x, y: p.y, z: p.z, yaw: p.yaw, s: p.trackS };
    const fx = Math.sin(at.yaw), fz = Math.cos(at.yaw);
    const side = part === 'wingL' ? -1 : part === 'wingR' ? 1 : 0;
    const ahead = part === 'rear' ? -2.3 : 2.65;
    const model = car ? car.model : this.app.carModel;
    const color = model.wingSolidMat?.color?.getHex?.() ?? 0x3b424d;
    const kinds = part === 'rear' ? ['flap', 'flap', 'endplate', 'endplate'] : ['endplate', 'flap', 'flap'];
    for (let i = 0; i < Math.min(kinds.length, 1 + n); i++) {
      const across = side ? side * (0.85 - i * 0.2) : (i % 2 ? 0.45 : -0.45);
      debris.throwPiece(
        kinds[i], at.x + fx * ahead - fz * across, at.y, at.z + fz * ahead + fx * across, at.s, this._velocity(car),
        { x: -fz * Math.sign(across) - fx * 0.5, z: fx * Math.sign(across) - fz * 0.5 }, 5, kinds[i] === 'endplate' ? color : 0x3b424d, 1
      );
    }
  }

  // ---------- every frame ----------
  update(dt) {
    for (const { damage } of this._cars()) damage.tick(dt);
    this.syncModels();
    this._say(dt);
    this._smoke(dt);
    this._send(dt);
  }

  syncModels() {
    for (const { damage, model, i } of this._cars()) {
      if (this._shown.get(model) === damage.version) continue;
      this._shown.set(model, damage.version);
      model.setDamage(damage.parts);
      if (i < 0) this._drawCard(damage);
    }
  }

  /** One message for the driver, once the crash is over. */
  _say(dt) {
    this._sayWait = Math.max(0, this._sayWait - dt);
    if (!this._toSay || this._sayWait > 0) return;
    const worst = describeDamage(this._toSay.parts)[0];
    this._toSay = null;
    if (!worst || worst.amount < 0.12) return;
    this._sayWait = 2.5;
    const state = worst.amount >= WING_GONE ? (worst.part === 'wing' || worst.part === 'rear' ? 'LOST' : 'BROKEN') : 'DAMAGED';
    const feel = worst.amount < 0.35 ? '' : worst.part === 'wing' ? ' — NOSE RUNS WIDE' : worst.part === 'rear' ? ' — LOOSE REAR' : '';
    const advice = worst.amount < 0.35 ? '' : feel ? `${feel}, BOX` : ' — BOX FOR REPAIRS';
    this.app.hud.showToast(`⚠ ${worst.name.toUpperCase()} ${state}${advice}`, 2.6);
    if (this.app.race?.isRace && state !== 'DAMAGED') {
      this.app.race.events.push({ lap: this.app.race.displayLap, kind: 'warn', text: `💥 ${worst.name.toUpperCase()} ${state}` });
    }
  }

  /** A hurt engine trails smoke. */
  _smoke(dt) {
    this._smokeWait -= dt;
    if (this._smokeWait > 0 || !this.app.vfx) return;
    this._smokeWait = IS_PHONE ? 0.14 : 0.07;
    for (const { car, damage } of this._cars()) {
      const hurt = damage.parts.engine;
      if (hurt < 0.35 || car?.hidden) continue;
      const p = car ? { x: car.worldX, y: car.worldY ?? 0, z: car.worldZ, yaw: car.yaw ?? 0 } : this.app.physics;
      const v = this._velocity(car);
      const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
      this.app.vfx._spawnSmoke(
        p.x - fx * 2.1, p.y + 0.62, p.z - fz * 2.1,
        v.x * 0.45 + (Math.random() - 0.5), 0.8 + Math.random() * 0.8, v.z * 0.45 + (Math.random() - 0.5),
        0.3, 1.8 + hurt * 1.6, 0.10 + hurt * 0.24, hurt > 0.7 ? 0x4b5058 : 0x9aa1ab, 0.7 + hurt * 0.5
      );
    }
  }

  // ---------- the card on screen ----------
  _drawCard(damage) {
    const el = this.card;
    if (!el) return;
    const list = describeDamage(damage.parts);
    el.classList.toggle('hidden', list.length === 0);
    if (!list.length) return;
    for (const k of DAMAGE_PARTS) {
      const color = tint(damage.parts[k]);
      el.querySelectorAll(`[data-part="${k}"]`).forEach((n) => n.style.setProperty('--hurt', color));
    }
    el.querySelector('.dmg-list').innerHTML = list.slice(0, 3)
      .map((d) => `<div><span>${d.name}</span><b class="mono" style="color:${tint(d.amount)}">${Math.round(d.amount * 100)}%</b></div>`)
      .join('');
    el.querySelector('.dmg-fix').textContent = `Repairs +${damage.repairTime().toFixed(1)} s`;
  }

  // ---------- online ----------
  _send(dt) {
    const { app } = this;
    if (!app._mpActive || app.mp?.status !== 'connected' || this.level === 'off') return;
    this._sendWait -= dt;
    if (this._sendWait > 0) return;
    this._sendWait = SEND_EVERY;
    for (const { car, damage } of this._cars()) {
      if (car && (car.hidden || car.netControlled || car.isRemote)) continue;
      const slot = car ? car.gridSlot : (app.mp.myPlayer?.slotId ?? app.race.gridSlot);
      const last = this._sent.get(slot);
      if (last === damage.version || (last === undefined && !damage.any)) continue;
      this._sent.set(slot, damage.version);
      app.mp.sendCarDamage(slot, damage.pack());
    }
  }

  receive(evt) {
    const car = this.app._mpSlotToCar.get(evt.slotId);
    if (!car || !car.netControlled || this.level === 'off') return;
    car.damage.unpack(evt.parts);
  }

  // ---------- replay ----------
  clearLog() {
    this._log.length = 0;
    this._logged.clear();
    this._sent.clear();
  }

  record(t) {
    for (const { i, damage } of this._cars()) {
      const last = this._logged.get(i);
      if (last === damage.version || (last === undefined && !damage.any)) continue;
      this._logged.set(i, damage.version);
      this._log.push({ t, car: i, parts: { ...damage.parts } });
    }
  }

  /** Draws every car as it was at moment `t` of the recording. */
  showAt(t) {
    if (!this._log.length) return;
    const then = new Map();
    for (const entry of this._log) {
      if (entry.t > t) break;
      then.set(entry.car, entry);
    }
    for (const { i, model } of this._cars()) {
      const entry = then.get(i) || null;
      if (this._shown.get(model) === entry) continue;
      this._shown.set(model, entry);
      model.setDamage(entry ? entry.parts : WHOLE);
    }
  }
}

const WHOLE = new CarDamage().parts;
