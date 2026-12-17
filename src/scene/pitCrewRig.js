import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LIVERIES } from '../car/carModel.js';

/*
 * The pit crew. The whole stop is one clock, `t`, in seconds: below 0 the car is still rolling into its box, from 0 to
 * 2.4 it stands there, above 2.4 it is leaving. Every wheel, gun, jack and mechanic has its place for each moment of that
 * clock, hands are put exactly on what they hold, and feet step by themselves to stay under the body.
 *
 * Wheels that are carried are copies of the car's own wheels, and change places with them exactly where they sit.
 */
export const PIT_WHEEL_GUN_TIMES = [0.14, 0.22, 1.5, 1.58]; // s: when the guns are heard

const STOP = 2.4; // s: the length the times below are written for
const OFF = 0.34; // the old wheel leaves the hub
const ON = 1.44; // the new one sits on it
const DELAYS = [0, 0.05, 0.03, 0.08]; // no crew is perfectly in step: FL, FR, RL, RR
const LIFT = 0.085; // m
const TYRE_R = 0.376;
const FACE = [0.797 + 0.15, 0.797 + 0.15, 0.767 + 0.19, 0.767 + 0.19]; // m from the middle of the car to each wheel nut
const HUB_X = [0.797, 0.797, 0.767, 0.767];
const HUB_Z = [1.68, 1.68, -1.92, -1.92];

const UPPER_ARM = 0.29;
const FOREARM = 0.28;
const THIGH = 0.43;
const SHIN = 0.43;
const ANKLE = 0.075;
const CHEST = 0.47; // hip to shoulder line
const HEAD = 0.73; // hip to the middle of the helmet

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ramp = (t, a, b) => {
  const u = clamp01((t - a) / (b - a));
  return u * u * (3 - 2 * u);
};
const mix = (a, b, u) => a + (b - a) * u;

/** A smooth path through `keys` ([time, value, value, ...]) that never overshoots and stands still where values repeat. */
function along(keys, t, out) {
  const n = keys.length;
  const dims = keys[0].length - 1;
  if (t <= keys[0][0] || t >= keys[n - 1][0]) {
    const k = keys[t <= keys[0][0] ? 0 : n - 1];
    for (let d = 0; d < dims; d++) out[d] = k[d + 1];
    return out;
  }
  let i = 0;
  while (t > keys[i + 1][0]) i++;
  const h = keys[i + 1][0] - keys[i][0];
  const u = (t - keys[i][0]) / h;
  const slope = (j, d) => {
    if (j === 0 || j === n - 1) return 0;
    const a = (keys[j][d] - keys[j - 1][d]) / (keys[j][0] - keys[j - 1][0]);
    const b = (keys[j + 1][d] - keys[j][d]) / (keys[j + 1][0] - keys[j][0]);
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  };
  const u2 = u * u;
  const u3 = u2 * u;
  for (let d = 1; d <= dims; d++) {
    out[d - 1] = (2 * u3 - 3 * u2 + 1) * keys[i][d] + (u3 - 2 * u2 + u) * h * slope(i, d)
      + (3 * u2 - 2 * u3) * keys[i + 1][d] + (u3 - u2) * h * slope(i + 1, d);
  }
  return out;
}

const HIVIZ = '#d4f21c';

/** What the crew of a team wears: dark, loose overalls with a bright stripe, after the car's own colours. */
function crewColours(liveryKey) {
  const l = LIVERIES[liveryKey] || LIVERIES.brasil;
  const hex = (n) => new THREE.Color(n);
  const light = (c) => 0.3 * Math.sqrt(c.r) + 0.59 * Math.sqrt(c.g) + 0.11 * Math.sqrt(c.b);
  // a white or silver car has a crew in its dark colour
  let cloth = hex(l.hexPrimary);
  if (light(cloth) > 0.62 && liveryKey !== 'papaya') cloth = hex(l.wing ?? l.hexAccent);
  cloth.lerp(hex(0x0a0d14), liveryKey === 'papaya' || liveryKey === 'crimson' ? 0.12 : 0.35);
  if (light(cloth) < 0.16) cloth.lerp(hex(0x3a4254), 0.30); // black cloth is still seen as cloth
  const far = (c) => Math.abs(light(c) - light(cloth)) + 0.5 * Math.hypot(c.r - cloth.r, c.g - cloth.g, c.b - cloth.b);
  const others = [l.hexSecondary, l.hexAccent, l.hexPrimary, '#e8edf3'].map(hex).sort((a, b) => far(b) - far(a));
  const stripe = [l.hexSecondary, l.hexAccent].map(hex).find((c) => far(c) > 0.35) || others[0];
  const second = others.find((c) => c.getHex() !== stripe.getHex()) || hex('#e8edf3');
  const helmet = cloth.clone().lerp(hex(0x07090d), 0.45);
  const css = (c) => `#${c.getHexString()}`;
  return { cloth: css(cloth), stripe: css(stripe), second: css(second), helmet: css(helmet), stripeColor: stripe };
}

const FONT = '-apple-system, "Helvetica Neue", Arial, sans-serif';

/** Soft creases, so that cloth does not look like plastic. */
function creases(g, w, h, count, seed) {
  let r = seed;
  const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < count; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const len = (0.12 + rnd() * 0.22) * w;
    const dip = (rnd() - 0.5) * h * 0.10;
    for (const [dy, style] of [[0, 'rgba(0,0,0,0.20)'], [4, 'rgba(255,255,255,0.055)']]) {
      g.strokeStyle = style;
      g.lineWidth = 3 + rnd() * 5;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(x - len / 2, y + dy);
      g.quadraticCurveTo(x, y + dy + dip, x + len / 2, y + dy + dip * 0.2);
      g.stroke();
    }
  }
}

/** The body of the overalls, 512 x 512: the back round x = 128, the front round x = 384. */
function drawSuit(g, c) {
  g.fillStyle = c.cloth;
  g.fillRect(0, 0, 512, 512);
  creases(g, 512, 512, 46, 77);
  // piping down the sides
  g.fillStyle = c.stripe;
  for (const x of [-9, 247, 503]) g.fillRect(x, 0, 18, 512);
  g.fillStyle = c.second;
  for (const x of [13, 235, 269, 495]) g.fillRect(x, 0, 4, 512);
  // yoke over the shoulders
  g.fillStyle = 'rgba(0,0,0,0.28)';
  g.fillRect(0, 0, 512, 74);
  g.fillStyle = c.stripe;
  g.fillRect(0, 72, 512, 5);
  // back: the name, large
  g.textAlign = 'center';
  g.fillStyle = c.stripe;
  g.font = `italic 900 44px ${FONT}`;
  g.fillText('GEMINI', 128, 152, 190);
  g.fillStyle = '#f1f5f9';
  g.font = `italic 900 52px ${FONT}`;
  g.fillText('NEON', 128, 204, 190);
  g.font = `700 17px ${FONT}`;
  g.fillText('PIT CREW', 128, 234);
  // front: zip and a small name on the chest
  g.strokeStyle = 'rgba(0,0,0,0.55)';
  g.lineWidth = 5;
  g.beginPath();
  g.moveTo(384, 0);
  g.lineTo(384, 512);
  g.stroke();
  g.fillStyle = '#f1f5f9';
  g.font = `italic 900 23px ${FONT}`;
  g.fillText('NEON', 336, 128);
  g.fillStyle = c.stripe;
  g.fillText('GEMINI', 434, 128);
  // belt
  g.fillStyle = 'rgba(5,7,10,0.85)';
  g.fillRect(0, 398, 512, 26);
}

/** An arm or leg, 256 x 256: the stripe runs down its outer side at x = 64, its top end is at the bottom. */
function drawLimb(g, c) {
  g.fillStyle = c.cloth;
  g.fillRect(0, 0, 256, 256);
  creases(g, 256, 256, 26, 4242);
  g.fillStyle = c.stripe;
  g.fillRect(53, 0, 22, 256);
  g.fillStyle = c.second;
  g.fillRect(48, 0, 3, 256);
  g.fillRect(77, 0, 3, 256);
}

/** The helmet, 512 x 256: looking straight ahead at x = 256, the top of the head along the upper edge. */
function drawHelmet(g, c) {
  g.fillStyle = c.helmet;
  g.fillRect(0, 0, 512, 256);
  // a swept flash on either side, and a line over the crown
  for (const [at, dir] of [[128, 1], [384, -1]]) {
    g.save();
    g.translate(at, 104);
    g.scale(dir, 1);
    g.fillStyle = c.stripe;
    g.beginPath();
    g.moveTo(46, -16);
    g.quadraticCurveTo(-8, -40, -66, -30);
    g.lineTo(-34, -12);
    g.quadraticCurveTo(-58, -8, -78, 6);
    g.lineTo(-28, 6);
    g.quadraticCurveTo(-38, 16, -52, 26);
    g.quadraticCurveTo(14, 24, 46, -16);
    g.fill();
    g.fillStyle = c.second;
    g.beginPath();
    g.moveTo(34, -13);
    g.quadraticCurveTo(0, -24, -34, -22);
    g.quadraticCurveTo(-4, -10, -14, 4);
    g.quadraticCurveTo(14, 4, 34, -13);
    g.fill();
    g.restore();
  }
  g.fillStyle = '#eef2f7';
  g.textAlign = 'center';
  g.font = `italic 900 17px ${FONT}`;
  g.fillText('NEON', 256, 62);
  g.fillText('NEON', 4, 96);
  g.fillText('NEON', 508, 96);
  // rubber round the opening, and the opening itself
  g.fillStyle = '#050608';
  g.strokeStyle = '#59616d';
  g.lineWidth = 5;
  g.beginPath();
  g.roundRect(150, 84, 212, 70, 24);
  g.fill();
  g.stroke();
  // chin guard: a band in the team's colour, breathing slots and the lower edge
  g.fillStyle = c.stripe;
  g.beginPath();
  g.moveTo(150, 172);
  g.quadraticCurveTo(256, 178, 362, 172);
  g.lineTo(350, 182);
  g.quadraticCurveTo(256, 192, 162, 182);
  g.fill();
  g.fillStyle = '#050608';
  for (const x of [222, 244, 266, 288]) {
    g.beginPath();
    g.roundRect(x - 7, 190, 15, 8, 4);
    g.fill();
  }
  g.fillRect(0, 214, 512, 42);
}

/** Smoked glass, 256 x 128: lighter towards the bottom, with the sky in it. */
function drawVisor(g) {
  const fade = g.createLinearGradient(0, 0, 0, 128);
  fade.addColorStop(0, '#0d1218');
  fade.addColorStop(0.45, '#2b3947');
  fade.addColorStop(1, '#55677a');
  g.fillStyle = fade;
  g.fillRect(0, 0, 256, 128);
  g.fillStyle = 'rgba(214,230,245,0.30)';
  g.beginPath();
  g.moveTo(40, 14);
  g.quadraticCurveTo(120, 30, 214, 12);
  g.quadraticCurveTo(128, 56, 34, 38);
  g.fill();
}

/** The release light's lamps: a round field of small diodes. */
function makeLampTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#16181c';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#ffffff';
  for (let y = 6; y < 64; y += 8.6) for (let x = 6; x < 64; x += 8.6) {
    if (Math.hypot(x - 32, y - 32) > 28) continue;
    g.beginPath();
    g.arc(x, y, 3.1, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Soft radial ground ambient-occlusion disc under each mechanic's boots & detached tire. */
function makeGroundAoTex() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(0,0,0,0.72)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.34)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** One picture for the whole crew. Where things are in it: see PLACE. */
class CrewPicture {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 1024;
    this.canvas.height = 512;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
  }

  paint(c) {
    const g = this.canvas.getContext('2d');
    const at = (x, y, w, h, draw) => {
      g.save();
      g.beginPath();
      g.rect(x, y, w, h);
      g.clip();
      g.translate(x, y);
      draw(g, c);
      g.restore();
    };
    at(0, 0, 512, 512, drawSuit);
    at(512, 0, 512, 256, drawHelmet);
    at(512, 256, 256, 256, drawLimb);
    const plain = [c.cloth, c.stripe, '#0d1016', '#22272f', HIVIZ, '#26323f', c.helmet, '#cbd5e1'];
    plain.forEach((p, i) => {
      g.fillStyle = p;
      g.fillRect(768 + (i % 4) * 64, 256 + Math.floor(i / 4) * 64, 64, 64);
    });
    at(768, 384, 256, 128, drawVisor);
    this.texture.needsUpdate = true;
  }
}

// Areas of that picture: [left, bottom, width, height] as parts of the whole, or the middle of a plain patch
const PLACE = { suit: [0, 0, 0.5, 1], helmet: [0.5, 0.5, 0.5, 0.5], limb: [0.5, 0, 0.25, 0.5], visor: [0.75, 0, 0.25, 0.25] };
['CLOTH', 'STRIPE', 'BLACK', 'GREY', 'BRIGHT', 'GLASS', 'SHELL', 'METAL'].forEach((n, i) => {
  PLACE[n] = [(768 + (i % 4) * 64 + 32) / 1024, 1 - (256 + Math.floor(i / 4) * 64 + 32) / 512, 0, 0];
});

/** A point on the helmet: `az` round the head (0 = ahead), `el` up from the level of the eyes; `out` makes it larger. */
function helmetPoint(az, el, out, v) {
  const ce = Math.cos(el);
  const ahead = Math.max(0, Math.cos(az));
  const behind = Math.max(0, -Math.cos(az));
  const low = ramp(-el, 0.10, 0.80);
  let x = Math.sin(az) * ce * 0.126 * (1 - 0.06 * low);
  let z = Math.cos(az) * ce * 0.148;
  z += Math.pow(ahead, 1.6) * low * 0.040; // chin guard
  z -= behind * ramp(el, -0.5, 0.3) * ce * 0.010; // longer at the back
  z += behind * low * 0.030; // and tucked in above the neck
  x *= 1 + 0.04 * low * ahead;
  const y = Math.max(-0.128 + 0.018 * behind, Math.sin(el) * 0.142);
  return v.set(x * out, y * out, z * out);
}

/** A patch of the helmet between two angles round the head and two heights; `out` may vary over it (0 to 1 each way). */
function helmetPatch(az0, az1, el0, el1, nu, nv, out) {
  const g = new THREE.PlaneGeometry(1, 1, nu, nv);
  const p = g.attributes.position;
  const uv = g.attributes.uv;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const az = mix(az0, az1, uv.getX(i));
    const el = mix(el0, el1, uv.getY(i));
    helmetPoint(az, el, typeof out === 'function' ? out(uv.getX(i), uv.getY(i)) : out, v);
    p.setXYZ(i, v.x, v.y, v.z);
    uv.setXY(i, az / (Math.PI * 2) + 0.5, el / Math.PI + 0.5);
  }
  g.computeVertexNormals();
  return g;
}

// What each mechanic is made of: one bone per stiff part, all placed directly (no chain of parents)
const B = { HIPS: 0, CHEST: 1, HEAD: 2, ARM: 3, FOREARM: 5, THIGH: 7, SHIN: 9, FOOT: 11, COUNT: 13 };

const GOLD = 0xffd000;

/** The parts of one mechanic as [geometry, bone, place in the picture, glossy]. Limbs run along +Z from their joint. */
function mechanicParts() {
  const parts = [];
  const add = (geo, bone, place, glossy = false) => parts.push([geo, bone, place, glossy]);
  const limb = (r0, r1, len, rings = 1) => {
    const g = new THREE.CylinderGeometry(r1, r0, len, 12, rings, true);
    g.rotateX(Math.PI * 0.5);
    g.translate(0, 0, len * 0.5);
    return g;
  };
  /** A sleeve or trouser leg: wider in the middle, with its stripe on the outside (`flip` for the -x side). */
  const tube = (r0, rm, r1, len, flip) => {
    const g = limb(1, 1, len, 5);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = p.getZ(i) / len;
      const r = u < 0.45 ? mix(r0, rm, ramp(u, 0, 0.45)) : mix(rm, r1, ramp(u, 0.45, 1));
      p.setXY(i, p.getX(i) * r, p.getY(i) * r);
    }
    g.computeVertexNormals();
    if (flip) {
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
    }
    return g;
  };
  const ball = (r, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => {
    const g = new THREE.SphereGeometry(r, 12, 9);
    g.scale(sx, sy, sz);
    g.translate(x, y, z);
    return g;
  };
  const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

  add(ball(0.15, 0, -0.01, 0, 1.06, 0.86, 0.80), B.HIPS, 'CLOTH');
  const trunk = new THREE.LatheGeometry(
    [[0.152, -0.08], [0.158, 0.02], [0.156, 0.12], [0.172, 0.25], [0.188, 0.35], [0.184, 0.42], [0.142, 0.485], [0.07, 0.535]].map((p) => new THREE.Vector2(p[0], p[1])), 24
  );
  trunk.rotateY(Math.PI * 0.5);
  trunk.scale(1.08, 1, 0.76);
  add(trunk, B.CHEST, 'suit');
  add(new THREE.CylinderGeometry(0.064, 0.076, 0.045, 14, 1, true).translate(0, 0.525, 0.004), B.CHEST, 'STRIPE');
  add(new THREE.CylinderGeometry(0.056, 0.060, 0.12, 12, 1, true).translate(0, 0.58, 0.004), B.CHEST, 'BLACK');
  // radio on the belt, with its cable up the back
  add(box(0.075, 0.12, 0.042, -0.075, 0.07, -0.135), B.CHEST, 'BLACK');
  add(box(0.012, 0.10, 0.012, -0.10, 0.17, -0.135), B.CHEST, 'GREY');
  add(box(0.012, 0.34, 0.010, -0.052, 0.29, -0.136).rotateX(0.02), B.CHEST, 'GREY');

  add(helmetPatch(-Math.PI, Math.PI, -Math.PI * 0.5, Math.PI * 0.5, 30, 20, 1), B.HEAD, 'helmet', true);
  // between a brow and a chin guard that stand out from the shell sits the visor
  const sides = (u) => ramp(1 - Math.abs(2 * u - 1), 0, 0.3);
  const glass = helmetPatch(-1.24, 1.24, -0.34, 0.55, 18, 7, 1.012);
  const guv = glass.attributes.uv;
  for (let i = 0; i < guv.count; i++) guv.setXY(i, (guv.getX(i) - 0.5) / 0.40 + 0.5, (guv.getY(i) - 0.5 + 0.108) / 0.284);
  add(glass, B.HEAD, 'visor', true);
  add(helmetPatch(-1.35, 1.35, -1.0, -0.31, 24, 8, (u, v) => 1 + 0.085 * ramp(v, 0, 0.45) * sides(u)), B.HEAD, 'helmet', true);
  add(helmetPatch(-1.35, 1.35, 0.50, 0.92, 24, 6, (u, v) => 1 + 0.055 * (1 - ramp(v, 0.15, 1)) * sides(u)), B.HEAD, 'helmet', true);
  for (const s of [-1, 1]) {
    const pivot = new THREE.CylinderGeometry(0.026, 0.030, 0.014, 12).rotateZ(-s * Math.PI * 0.5);
    add(pivot.translate(s * 0.124, 0.012, 0.030), B.HEAD, 'GREY', true);
  }
  add(box(0.040, 0.012, 0.075, 0, 0.142, 0.030).rotateX(0.05), B.HEAD, 'BLACK', true); // air intake on the crown

  for (const k of [0, 1]) {
    const left = k === 0;
    add(ball(0.074), B.ARM + k, 'CLOTH');
    add(tube(0.074, 0.068, 0.058, UPPER_ARM, left), B.ARM + k, 'limb');
    add(ball(0.058), B.FOREARM + k, 'CLOTH');
    add(tube(0.058, 0.056, 0.043, FOREARM - 0.05, left), B.FOREARM + k, 'limb');
    add(limb(0.046, 0.044, 0.045).translate(0, 0, FOREARM - 0.075), B.FOREARM + k, 'STRIPE');
    add(ball(0.044, 0, 0, FOREARM - 0.01, 0.95, 0.62, 1.15), B.FOREARM + k, 'BLACK'); // palm
    for (const fx of [-0.030, -0.010, 0.010, 0.030]) add(ball(0.0125, fx, 0.012, FOREARM + 0.046, 0.9, 1, 2.6).rotateX(0), B.FOREARM + k, 'BLACK');
    add(ball(0.014, (left ? -1 : 1) * 0.046, 0.014, FOREARM + 0.012, 0.9, 1, 2.2), B.FOREARM + k, 'BLACK');
    add(ball(0.098, 0, 0, 0.01), B.THIGH + k, 'CLOTH');
    add(tube(0.098, 0.090, 0.071, THIGH, !left), B.THIGH + k, 'limb');
    add(ball(0.071), B.SHIN + k, 'CLOTH');
    add(tube(0.071, 0.070, 0.056, SHIN - 0.03, !left), B.SHIN + k, 'limb');
    add(ball(0.047, 0, 0.018, 0, 1, 1.5, 1.05), B.FOOT + k, 'BLACK');
    add(ball(0.05, 0, -0.030, 0.05, 0.96, 0.78, 2.5), B.FOOT + k, 'BLACK');
    add(box(0.080, 0.014, 0.215, 0, -0.067, 0.048), B.FOOT + k, 'GREY');
    add(ball(0.0505, 0, -0.018, -0.045, 0.80, 0.55, 0.62), B.FOOT + k, 'STRIPE');
  }
  return parts;
}

const _m = new THREE.Matrix4();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _joint = new THREE.Vector3();
const _end = new THREE.Vector3();
const _from = new THREE.Vector3();
const _handL = new THREE.Vector3();
const _handR = new THREE.Vector3();
const _v = new THREE.Vector3();
const _reach = new THREE.Vector3();
const _q = new THREE.Quaternion();

/** Turns `bone` so that its +Z runs along `dir` and its +Y leans towards `up`. */
function aim(bone, at, dir, up) {
  _z.copy(dir).normalize();
  _x.crossVectors(up, _z);
  if (_x.lengthSq() < 1e-6) _x.set(1, 0, 0);
  _x.normalize();
  _y.crossVectors(_z, _x);
  bone.position.copy(at);
  bone.quaternion.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}

/** Two bones from `from` to `to`, bending towards `pole`. A point out of reach is reached for. */
function bend(upper, lower, from, to, la, lb, pole) {
  _end.subVectors(to, from);
  const far = la + lb - 0.004;
  const d = Math.max(0.05, Math.min(far, _end.length()));
  _end.normalize();
  const a = (la * la - lb * lb + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, la * la - a * a));
  _pole.copy(pole).addScaledVector(_end, -pole.dot(_end)).normalize();
  _joint.copy(_end).multiplyScalar(a).addScaledVector(_pole, h);
  _v.copy(_end).multiplyScalar(d).sub(_joint); // knee or elbow to hand or foot
  aim(upper, from, _joint, _pole);
  _joint.add(from);
  _reach.copy(_v);
  aim(lower, _joint, _v, _pole);
}

class Mechanic {
  constructor(root) {
    this.bones = [];
    for (let i = 0; i < B.COUNT; i++) {
      const b = new THREE.Bone();
      root.add(b);
      this.bones.push(b);
    }
    this.feet = [0, 1].map(() => ({ x: 0, z: 0, fx: 0, fz: 0, tx: 0, tz: 0, t: 1, y: 0 }));
    this.placed = false;
    this.lastX = 0;
    this.lastZ = 0;
    this.yaw = 0;
  }

  /**
   * x, z: where he is; yaw: where he looks (0 = the way the car points); hip: height of his hips; lean: how far he bends
   * forward (radians); kneel: one knee on the ground; shift: how far the hips go ahead of the feet; hands: two points in the box (left, right), or null for hanging arms.
   */
  pose(dt, { x, z, yaw, hip = 0.9, lean = 0.1, kneel = false, hands = null, look = 0, turn = 0, shift = 0 }) {
    const sn = Math.sin(yaw);
    const cs = Math.cos(yaw);
    const place = (out, lx, y, lz) => out.set(x + cs * lx + sn * lz, y, z - sn * lx + cs * lz);

    // Feet: they stay where they are until the body has moved on, then step after it one at a time
    const jump = !this.placed || Math.hypot(x - this.lastX, z - this.lastZ) > 0.6 || dt > 0.2;
    const vx = jump || dt <= 0 ? 0 : (x - this.lastX) / dt;
    const vz = jump || dt <= 0 ? 0 : (z - this.lastZ) / dt;
    this.lastX = x;
    this.lastZ = z;
    this.placed = true;
    const pace = Math.hypot(vx, vz);
    const stepTime = pace > 2.5 ? 0.10 : pace > 1.2 ? 0.13 : 0.18;
    let walking = false;
    for (let k = 0; k < 2; k++) {
      const f = this.feet[k];
      const sx = k === 0 ? 1 : -1;
      if (kneel) place(_v, sx * 0.13, 0, k === 0 ? 0.32 : -0.36);
      else place(_v, sx * (hip < 0.8 ? 0.19 : 0.13), 0, sx * 0.07 + (hip < 0.8 ? 0.02 : 0));
      f.hx = _v.x;
      f.hz = _v.z;
      f.off = Math.hypot(f.x - _v.x, f.z - _v.z);
      if (jump || kneel) {
        f.x = f.hx;
        f.z = f.hz;
        f.y = 0;
        f.t = 1;
      } else if (f.t < 1) {
        f.t = Math.min(1, f.t + dt / stepTime);
        const ahead = Math.min(0.34, pace * 0.11);
        f.tx = f.hx + (pace > 0.2 ? (vx / pace) * ahead : 0);
        f.tz = f.hz + (pace > 0.2 ? (vz / pace) * ahead : 0);
        const u = f.t * f.t * (3 - 2 * f.t);
        f.x = mix(f.fx, f.tx, u);
        f.z = mix(f.fz, f.tz, u);
        f.y = Math.sin(f.t * Math.PI) * (0.05 + Math.min(0.09, pace * 0.03));
        walking = true;
      }
    }
    if (!kneel && !this.feet.some((f) => f.t < (pace > 1.2 ? 0.7 : 1))) {
      const f = this.feet[0].off > this.feet[1].off ? this.feet[0] : this.feet[1];
      if (f.off > 0.09 && f.t >= 1) {
        f.fx = f.x;
        f.fz = f.z;
        f.t = 0;
      }
    }

    const b = this.bones;
    const hipY = hip - (walking ? 0.025 : 0);
    const fwd = _pole.set(sn, 0, cs).clone();
    const bx = x + sn * shift;
    const bz = z + cs * shift;
    b[B.HIPS].position.set(bx, hipY, bz);
    b[B.HIPS].rotation.set(lean * 0.35, yaw, 0, 'YXZ');
    b[B.CHEST].position.set(bx, hipY + 0.03, bz);
    b[B.CHEST].rotation.set(lean, yaw + turn, 0, 'YXZ');
    const up = (out, lx, ly, lz) => out.set(lx, ly, lz).applyQuaternion(b[B.CHEST].quaternion).add(b[B.CHEST].position);
    up(b[B.HEAD].position, 0, HEAD - 0.03, 0.015);
    b[B.HEAD].rotation.set(lean * 0.45 + look, yaw + turn, 0, 'YXZ');

    for (let k = 0; k < 2; k++) {
      const sx = k === 0 ? 1 : -1;
      // leg
      place(_from, sx * 0.095, hipY - 0.03, shift);
      const f = this.feet[k];
      const down = kneel && k === 1;
      _end.set(f.x, ANKLE + f.y + (down ? 0.05 : 0), f.z);
      const foot = b[B.FOOT + k];
      foot.rotation.set(down ? 1.1 : f.y * 2.2, yaw + sx * 0.12, 0, 'YXZ');
      bend(b[B.THIGH + k], b[B.SHIN + k], _from, _v.copy(_end).clone(), THIGH, SHIN, fwd);
      foot.position.copy(_joint).add(_reach); // on the end of the leg, also when a long stride is out of reach
      // arm
      up(_from, sx * 0.180, CHEST - 0.055, 0);
      const hand = hands ? hands[k] : null;
      if (hand) _end.copy(hand);
      else place(_end, sx * 0.27, _from.y - 0.50, 0.10 + lean * 0.3 + (walking ? sx * Math.sin(this.feet[k].t * Math.PI) * 0.1 : 0));
      const out = _joint.set(cs * sx * 0.75, -0.65, -sn * sx * 0.75).clone(); // elbows down and out
      bend(b[B.ARM + k], b[B.FOREARM + k], _from, _v.copy(_end).clone(), UPPER_ARM, FOREARM, out);
    }
  }
}

/** The wheel gun, pointing along +Z with the tip of its socket at the origin. */
function gunShape() {
  const along = (r1, r0, len, z, n = 14) => new THREE.CylinderGeometry(r1, r0, len, n).rotateX(Math.PI * 0.5).translate(0, 0, z);
  const parts = [
    [along(0.030, 0.034, 0.07, -0.035), 0x4b5563], // socket
    [along(0.040, 0.050, 0.05, -0.095), 0xc6ccd4],
    [along(0.052, 0.052, 0.15, -0.195), 0xb4bbc5],
    [along(0.054, 0.054, 0.016, -0.135), 0x14181f],
    [along(0.050, 0.044, 0.045, -0.292), 0x14181f],
    [new THREE.BoxGeometry(0.036, 0.135, 0.050).rotateX(0.2).translate(0, -0.10, -0.25), 0x14181f],
    [new THREE.BoxGeometry(0.030, 0.026, 0.11).translate(0, 0.060, -0.20), 0x14181f],
  ];
  return mergeGeometries(parts.map(([g, c]) => tinted(g, c)), false);
}

function tinted(geo, color) {
  const c = new THREE.Color(color);
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(arr, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

/** A thin air hose that can be re-bent every frame. */
class Hose {
  constructor(mat) {
    this.rings = 24;
    this.curve = new THREE.CatmullRomCurve3([0, 1, 2, 3].map(() => new THREE.Vector3()));
    const pos = new Float32Array((this.rings + 1) * 5 * 3);
    const nor = new Float32Array(pos.length);
    const idx = [];
    for (let r = 0; r < this.rings; r++) for (let k = 0; k < 5; k++) {
      const a = r * 5 + k;
      const b = r * 5 + ((k + 1) % 5);
      idx.push(a, b, a + 5, b, b + 5, a + 5);
    }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    const col = new Float32Array(pos.length);
    const black = new THREE.Color(0x14171c);
    const bright = new THREE.Color(HIVIZ);
    for (let r = 0; r <= this.rings; r++) {
      const u = r / this.rings; // a bright sleeve over the part that swings about between the men
      for (let k = 0; k < 5; k++) (u > 0.56 && u < 0.88 ? bright : black).toArray(col, (r * 5 + k) * 3);
    }
    this.geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.geo.setIndex(idx);
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
  }

  hang(hx, hy, hz, end, side) {
    const p = this.curve.points;
    p[0].set(hx, hy, hz);
    p[1].set(mix(hx, end.x, 0.35) + side * 0.22, mix(hy, end.y, 0.42), mix(hz, end.z, 0.3));
    p[2].set(end.x + side * 0.24, mix(hy, end.y, 0.84), mix(hz, end.z, 0.8));
    p[3].copy(end);
    const pos = this.geo.attributes.position.array;
    const nor = this.geo.attributes.normal.array;
    for (let r = 0; r <= this.rings; r++) {
      this.curve.getPoint(r / this.rings, _from);
      this.curve.getTangent(r / this.rings, _z);
      _x.set(_z.y, -_z.x, 0).normalize();
      _y.crossVectors(_z, _x);
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        _v.copy(_x).multiplyScalar(Math.cos(a)).addScaledVector(_y, Math.sin(a));
        _v.toArray(nor, (r * 5 + k) * 3);
        _v.multiplyScalar(r / this.rings > 0.55 && r / this.rings < 0.89 ? 0.031 : 0.023).add(_from).toArray(pos, (r * 5 + k) * 3);
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.normal.needsUpdate = true;
  }
}

/**
 * Pit crew, jacks, guns, wheels and the gantry of the player's box. Built on the first visit to the pits and hidden
 * (so it costs nothing) outside them.
 */
export class PitCrewRig {
  constructor(scene, track, boxS, workBoxOffset, pitSide, carModel) {
    this.scene = scene;
    this.track = track;
    this.boxS = boxS;
    this.carModel = carModel;
    this.pitSide = pitSide ?? track?.pitConfig?.side ?? -1; // -1 = left of the track, +1 = right
    this.gSign = -this.pitSide; // towards the garages, along the box's own +X (which is the car's left)
    this.ready = true; // false while its shaders are being built: nothing is drawn until then

    this.root = new THREE.Group();
    this.root.visible = false;
    const sp = track.sampleSmoothAtS(boxS);
    const lat = this.pitSide * (sp.hw + workBoxOffset);
    this.root.position.set(sp.x + sp.rx * lat, sp.y + sp.ry * lat, sp.z + sp.rz * lat);
    this.root.rotation.order = 'YXZ';
    this.root.rotation.y = Math.atan2(sp.fx, sp.fz);
    this.root.rotation.x = -Math.asin(Math.max(-0.35, Math.min(0.35, sp.fy)));
    this.root.rotation.z = -sp.bank;

    const carbonMat = new THREE.MeshStandardMaterial({ color: 0x151a22, roughness: 0.36, metalness: 0.55 });
    const stripeMat = this.stripeMat = new THREE.MeshStandardMaterial({ color: GOLD, roughness: 0.45, metalness: 0.15 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xc9d0d8, roughness: 0.22, metalness: 0.85 });
    const hoseMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.05 });
    const metalMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.5 });

    // Two dark beams across the box, over the axles, carry the air lines. The release light hangs ahead of the nose.
    const gSign = this.gSign;
    const gantry = new THREE.Group();
    const bar = (mat, w, h, d, x, y, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      gantry.add(m);
    };
    const postX = gSign * 3.05;
    for (const z of [HUB_Z[0], HUB_Z[2]]) {
      bar(carbonMat, 0.18, 3.62, 0.22, postX, 1.81, z);
      bar(carbonMat, 4.85, 0.20, 0.20, gSign * 0.70, 3.56, z);
      bar(stripeMat, 4.86, 0.045, 0.21, gSign * 0.70, 3.47, z);
      bar(stripeMat, 0.19, 0.50, 0.23, postX, 2.9, z);
      for (const x of [-1.45, 1.45]) bar(chromeMat, 0.09, 0.12, 0.09, x, 3.40, z);
    }
    bar(carbonMat, 0.14, 0.14, 3.6, postX, 3.50, (HUB_Z[0] + HUB_Z[2]) / 2);
    bar(carbonMat, 0.12, 0.12, 2.0, 0, 3.56, 2.70);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 1.52, 10), chromeMat);
    tube.position.set(0, 2.74, 3.65);
    gantry.add(tube);
    // a flat, round-ended case: red lamp on the driver's left, green on the right
    const ends = (w, h, r) => {
      const s = new THREE.Shape();
      s.moveTo(-w / 2 + r, -h / 2);
      s.lineTo(w / 2 - r, -h / 2);
      s.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
      s.lineTo(w / 2, h / 2 - r);
      s.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
      s.lineTo(-w / 2 + r, h / 2);
      s.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
      s.lineTo(-w / 2, -h / 2 + r);
      s.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
      return s;
    };
    const rim = new THREE.Mesh(new THREE.ExtrudeGeometry(ends(0.66, 0.32, 0.13), { depth: 0.12, bevelEnabled: false, curveSegments: 6 }), stripeMat);
    rim.position.set(0, 1.86, 3.59);
    const face = new THREE.Mesh(new THREE.ExtrudeGeometry(ends(0.59, 0.25, 0.10), { depth: 0.15, bevelEnabled: false, curveSegments: 6 }), carbonMat);
    face.position.set(0, 1.86, 3.575);
    gantry.add(rim, face);
    const lampTex = makeLampTexture();
    this.lightMats = {
      red: new THREE.MeshBasicMaterial({ map: lampTex }),
      green: new THREE.MeshBasicMaterial({ map: lampTex }),
    };
    const lampGeo = new THREE.CircleGeometry(0.094, 20);
    for (const [k, x] of [['red', 0.15], ['green', -0.15]]) {
      for (const [z, turn] of [[3.573, Math.PI], [3.727, 0]]) {
        const lamp = new THREE.Mesh(lampGeo, this.lightMats[k]);
        lamp.position.set(x, 1.86, z);
        lamp.rotation.y = turn;
        gantry.add(lamp);
      }
    }
    this.root.add(gantry);

    this._buildCrew();
    this._buildJacks(metalMat);

    this.guns = new THREE.InstancedMesh(gunShape(), metalMat, 4);
    this.guns.frustumCulled = false;
    this.guns.castShadow = true;
    this.root.add(this.guns);
    this.hoses = HUB_Z.map(() => {
      const h = new Hose(hoseMat);
      this.root.add(h.mesh);
      return h;
    });

    // Soft shadows under feet and tyres
    const spot = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI * 0.5);
    this.spots = new THREE.InstancedMesh(spot, new THREE.MeshBasicMaterial({
      map: makeGroundAoTex(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4,
    }), this.crew.length + 8);
    this.spots.frustumCulled = false;
    this.root.add(this.spots);

    this._buildWheels();
    this.jackLiftY = 0;
    this._clock = null;
    this.scene.add(this.root);
    this._setLight('red');
  }

  _buildCrew() {
    const names = ['frontJack', 'rearJack', 'steadyL', 'steadyR'];
    for (let i = 0; i < 4; i++) names.push(`gun${i}`, `off${i}`, `on${i}`);
    this.crew = names.map(() => new Mechanic(this.root));
    this.men = Object.fromEntries(names.map((n, i) => [n, this.crew[i]]));
    const bones = this.crew.flatMap((m) => m.bones);
    this.picture = new CrewPicture();
    const tex = this.picture.texture;
    const skeleton = new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4()));
    this.skeleton = skeleton;
    const parts = mechanicParts().map(([geo, bone, place, glossy]) => {
      const uv = geo.attributes.uv;
      const [u0, v0, w, h] = PLACE[place];
      for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + (0.004 + uv.getX(i) * 0.992) * w, v0 + (0.004 + uv.getY(i) * 0.992) * h);
      return { geo: geo.index ? geo.toNonIndexed() : geo, bone, glossy };
    });
    for (const glossy of [false, true]) {
      const all = [];
      for (let m = 0; m < this.crew.length; m++) {
        for (const p of parts) {
          if (p.glossy !== glossy) continue;
          const g = p.geo.clone();
          const n = g.attributes.position.count;
          const si = new Uint16Array(n * 4);
          const sw = new Float32Array(n * 4);
          for (let i = 0; i < n; i++) {
            si[i * 4] = m * B.COUNT + p.bone;
            sw[i * 4] = 1;
          }
          g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
          g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
          all.push(g);
        }
      }
      const mat = new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: glossy ? 0.2 : 0.86, metalness: glossy ? 0.2 : 0.0 });
      const mesh = new THREE.SkinnedMesh(mergeGeometries(all, false), mat);
      for (const g of all) g.dispose();
      mesh.frustumCulled = false;
      mesh.castShadow = !glossy;
      mesh.receiveShadow = true;
      this.root.add(mesh);
      mesh.bind(skeleton, new THREE.Matrix4());
    }
    for (const p of parts) p.geo.dispose();
  }

  _buildJacks(mat) {
    // A lifting plate on two wheels, and a long handle that is pushed down to lift the car
    const JACK = 0x1a1e25;
    const pole = (x) => new THREE.CylinderGeometry(0.019, 0.022, 1.05, 10).rotateX(Math.PI * 0.5).translate(x, 0, 0.525);
    const handle = [
      tinted(pole(-0.10), JACK),
      tinted(pole(0.10), JACK),
      tinted(new THREE.CylinderGeometry(0.014, 0.014, 0.20, 8).rotateZ(Math.PI * 0.5).translate(0, 0, 0.42), JACK),
      tinted(new THREE.CylinderGeometry(0.017, 0.017, 0.50, 10).rotateZ(Math.PI * 0.5).translate(0, 0, 1.05), 0x8f98a5),
    ];
    const base = [tinted(new THREE.CylinderGeometry(0.016, 0.016, 0.50, 8).rotateZ(Math.PI * 0.5), 0x94a3b8)];
    for (const x of [-0.25, 0.25]) {
      handle.push(tinted(new THREE.CylinderGeometry(0.024, 0.024, 0.13, 10).rotateZ(Math.PI * 0.5).translate(x * 0.74, 0, 1.05), HIVIZ));
      base.push(tinted(new THREE.TorusGeometry(0.084, 0.017, 8, 20).rotateY(Math.PI * 0.5).translate(x, 0, 0), 0x14171c));
      base.push(tinted(new THREE.CylinderGeometry(0.030, 0.030, 0.036, 10).rotateZ(Math.PI * 0.5).translate(x, 0, 0), 0xd7dce2));
      for (let s = 0; s < 3; s++) base.push(tinted(new THREE.BoxGeometry(0.010, 0.165, 0.013).rotateX((s * Math.PI) / 3).translate(x, 0, 0), 0xd7dce2));
    }
    const plate = [
      tinted(new THREE.BoxGeometry(0.36, 0.03, 0.30).translate(0, 0, -0.15), JACK),
      tinted(new THREE.BoxGeometry(0.30, 0.012, 0.06).translate(0, 0.021, -0.24), HIVIZ),
    ];
    const geos = [base, handle, plate].map((g) => mergeGeometries(g, false));
    const make = () => {
      const grp = new THREE.Group();
      const [b, h, p] = geos.map((g) => new THREE.Mesh(g, mat));
      for (const m of [b, h, p]) {
        m.position.y = m === p ? 0.056 : 0.101;
        m.castShadow = true;
        grp.add(m);
      }
      h.rotation.order = 'YXZ';
      this.root.add(grp);
      return { grp, handle: h, plate: p };
    };
    this.frontJack = make();
    this.rearJack = make();
  }

  _buildWheels() {
    const car = this.carModel;
    this.corners = [0, 1, 2, 3].map((i) => {
      const shapes = [];
      const c = {
        i,
        side: i % 2 === 0 ? 1 : -1,
        old: car.takeWheel(i, 'soft', shapes),
        fresh: car.takeWheel(i, 'hard', shapes),
        shapes,
        spin: new THREE.Quaternion(),
        oldAt: [0, 0, 0],
        newAt: [0, 0, 0],
        tip: new THREE.Vector3(),
        gunDir: new THREE.Vector3(),
      };
      for (const w of [c.old.wheel, c.fresh.wheel]) {
        w.visible = false;
        this.root.add(w);
      }
      return c;
    });
  }

  _setLight(mode) {
    if (this._light === mode) return;
    this._light = mode;
    this.lightMats.red.color.setHex(mode === 'red' ? 0xff2a38 : 0x2a1416);
    this.lightMats.green.color.setHex(mode === 'green' ? 0x1dff8a : 0x12291d);
  }

  dispose() {
    this.scene.remove(this.root);
    for (const c of this.corners) {
      c.old.dispose();
      c.fresh.dispose();
      for (const s of c.shapes) s.geo.dispose();
      this.root.remove(c.old.wheel, c.fresh.wheel); // the rest of a wheel belongs to the car
    }
    this.skeleton.dispose();
    const seen = new Set();
    this.root.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
      for (const thing of [o.geometry, o.material, o.material?.map]) {
        if (thing && !seen.has(thing)) {
          seen.add(thing);
          thing.dispose();
        }
      }
    });
  }

  /** Every wheel of the car itself is on show, unless the crew has it off. */
  restoreCarWheels(carModel) {
    if (!carModel || !carModel.wheelNodes) return;
    for (let i = 0; i < carModel.wheelNodes.length; i++) carModel.setWheelVisible(i, true);
  }

  hide(carModel = null) {
    this.root.visible = false;
    this.jackLiftY = 0;
    this._clock = null;
    if (carModel) this.restoreCarWheels(carModel);
  }

  /** The stop's clock: while the car rolls in or out it follows from how far it is from the box. */
  _timeOf(pit) {
    if (pit.phase === 'service') return (pit.serviceTimer || 0) * (STOP / Math.max(0.8, pit.serviceDuration || STOP));
    const total = this.track.totalLength;
    let d = (((pit.s - this.boxS) % total) + total) % total;
    if (d > total / 2) d -= total;
    if (pit.phase === 'entry') return -Math.sqrt(Math.max(0, -d) / 5);
    return STOP + Math.sqrt(Math.max(0, d) / 6);
  }

  /** Puts everything where it belongs at this moment. Returns how far the car is lifted, in metres. */
  update(pit, carModel, prevCompound = 'soft', nextCompound = 'medium', dt = 1 / 60) {
    if (!pit || pit.phase === 'none') {
      this.hide(carModel);
      return 0;
    }
    this.root.visible = this.ready;
    if (this._livery !== carModel.liveryKey) {
      this._livery = carModel.liveryKey;
      const colours = crewColours(this._livery);
      this.picture.paint(colours);
      this.stripeMat.color.copy(colours.stripeColor);
    }
    if (this._old !== prevCompound) {
      this._old = prevCompound;
      for (const c of this.corners) c.old.setCompound(prevCompound);
    }
    if (this._new !== nextCompound) {
      this._new = nextCompound;
      for (const c of this.corners) c.fresh.setCompound(nextCompound);
    }

    const t = this._timeOf(pit);
    if (this._clock === null || Math.abs(t - this._clock) > 1.5) for (const m of this.crew) m.placed = false;
    this._clock = t;
    this._setLight(t < 2.28 ? 'red' : 'green');

    const down = ramp(t, 1.96, 2.07);
    const settle = t > 2.07 && t < 2.3 ? Math.sin((t - 2.07) / 0.23 * Math.PI * 2) * -0.008 * (1 - (t - 2.07) / 0.23) : 0;
    const lift = LIFT * ramp(t, 0.06, 0.28) * (1 - down) + settle;
    this.jackLiftY = lift;

    this.root.updateWorldMatrix(true, false);
    const wait = pit.repairLeft > 0 && t >= 0.99 ? performance.now() * 0.001 : 0; // nobody freezes during a repair
    this._jacks(t, dt, lift);
    this._steadiers(t, dt, lift, wait);
    for (const c of this.corners) this._corner(c, t - DELAYS[c.i], dt, lift, carModel, nextCompound, wait);
    this._groundShadows();
    this.guns.instanceMatrix.needsUpdate = true;
    return lift;
  }

  _jacks(t, dt, lift) {
    const g = this.gSign;
    const press = ramp(t, 0.06, 0.28) * (1 - ramp(t, 1.96, 2.07));
    const work = (jack, man, x, z, yaw, yawMan, back) => {
      jack.grp.position.set(x, 0, z);
      jack.grp.rotation.y = yaw;
      jack.plate.position.y = 0.056 + Math.max(0, lift) * 0.9;
      jack.handle.rotation.x = -mix(1.0, 0.60, press);
      jack.grp.updateMatrix();
      jack.handle.updateMatrix();
      const grip = (out, gx) => out.set(gx, 0, 1.05).applyMatrix4(jack.handle.matrix).applyMatrix4(jack.grp.matrix);
      grip(_v, 0);
      const hx = _v.x + Math.sin(yaw) * back;
      const hz = _v.z + Math.cos(yaw) * back;
      // he faces the car, so his left hand is on the jack's right
      man.pose(dt, {
        x: hx, z: hz, yaw: yawMan, hip: mix(0.90, 0.74, press), lean: mix(0.22, 0.62, press),
        hands: [grip(_handL, -0.17), grip(_handR, 0.17)], look: -0.1,
      });
    };
    // Front: he stands to the garage side of the nose and swings the jack away before the car is let go
    const away = ramp(t, 2.06, 2.5);
    const fy = g * mix(0.62, 1.25, away);
    work(this.frontJack, this.men.frontJack, g * mix(0.10, 1.35, away), mix(2.82, 3.2, away), fy, fy + Math.PI, 0.36);
    // Rear: he waits beside the box, follows the car in and drops back behind it
    const inn = ramp(t, -0.5, 0.06);
    const out = ramp(t, 2.08, 2.5);
    const ry = Math.PI + g * mix(-0.55, 0, inn);
    work(this.rearJack, this.men.rearJack, g * mix(1.75, 0, inn), mix(-2.95, -2.34, inn) - out * 0.35, ry, ry + Math.PI, 0.36);
  }

  _steadiers(t, dt, lift, wait) {
    const inn = ramp(t, -0.05, 0.28) * (1 - ramp(t, 1.98, 2.35));
    for (const side of [1, -1]) {
      const reach = ramp(t, 0.1, 0.3) * (1 - ramp(t, 1.96, 2.1));
      const x = side * mix(1.62, 1.28, inn);
      const z = 0.08;
      const hand = (out, dz) => out.set(mix(x - side * 0.32, side * 0.80, reach), mix(0.92, 0.60 + lift, reach), z + dz);
      const l = hand(_handL, side * 0.2);
      const r = hand(_handR, -side * 0.2);
      this.men[side > 0 ? 'steadyL' : 'steadyR'].pose(dt, {
        x, z, yaw: -side * Math.PI * 0.5, hip: mix(0.88, 0.70, reach), lean: mix(0.2, 0.62, reach) + Math.sin(wait * 1.7 + side) * (wait ? 0.02 : 0),
        hands: [l, r],
      });
    }
  }

  _corner(c, t, dt, lift, carModel, nextCompound, wait) {
    const { i, side } = c;
    const hubO = HUB_X[i];
    const hubZ = HUB_Z[i];
    const node = carModel.wheelNodes[i];
    const breathe = wait ? Math.sin(wait * 2.1 + i * 1.3) * 0.012 : 0;

    // --- wheels: distance out from the hub, along the car, and how far off the ground -------------------------
    along([[OFF, 0, 0, 1], [0.56, 0.44, 0, 1], [0.72, 0.62, -0.52, 0.8], [0.92, 1.08, -1.05, 0]], t, c.oldAt);
    along([[0.55, 0.82, 1.0, 0], [0.90, 0.60, 0.66, 1.1], [1.0, 0.60, 0.66, 1.1], [1.22, 0.42, 0, 1], [ON, 0, 0, 1]], t, c.newAt);
    const fitted = t >= ON;
    const bare = t >= OFF && !fitted;
    carModel.setWheelVisible(i, !bare);
    if (fitted && carModel._pitSwappedCompound !== nextCompound) {
      carModel.setCompound(nextCompound);
      carModel._pitSwappedCompound = nextCompound;
    }
    // how the wheel sits on the car right now (camber, and wherever it happened to stop turning)
    if (!bare || !c.seen) {
      c.spin.copy(node.steerPivot.quaternion).multiply(node.spinPivot.quaternion);
      c.seen = true;
    }
    const put = (w, at, loose, tilt, yaw) => {
      w.position.set(side * (hubO + at[0]), TYRE_R + at[2] * LIFT + 0.002, hubZ + at[1]);
      w.quaternion.copy(c.spin);
      _q.setFromEuler(new THREE.Euler(0, yaw * loose, side * tilt * loose, 'YXZ'));
      w.quaternion.premultiply(_q);
    };
    c.old.wheel.visible = t >= OFF;
    c.fresh.wheel.visible = !fitted;
    put(c.old.wheel, c.oldAt, clamp01(c.oldAt[0] / 0.9), 0.1, side * 0.35);
    put(c.fresh.wheel, c.newAt, clamp01((c.newAt[0] - 0.42) / 0.4), 0.06, -side * 0.3);
    c.fresh.wheel.position.y += breathe;

    // --- gun ---------------------------------------------------------------------------------------------------
    const on = ramp(t, -0.04, 0.10) * (1 - ramp(t, 0.35, 0.50)) + ramp(t, 1.40, 1.50) * (1 - ramp(t, 1.82, 1.96));
    const firing = (t > 0.12 && t < 0.34) || (t > 1.5 && t < 1.82);
    const shake = firing ? Math.sin(t * 310 + i * 2) * 0.005 : 0;
    const manO = 2.04;
    const tipO = mix(1.50, FACE[i] + 0.012, on) + Math.abs(shake);
    c.tip.set(side * tipO, mix(0.66, TYRE_R + lift, on) + shake, hubZ + mix(0.05, 0, on));
    c.gunDir.set(-side * 1, mix(0.12, -0.10, on), mix(-0.1, 0, on)).normalize();
    _z.copy(c.gunDir);
    _x.crossVectors(_y.set(0, 1, 0), _z).normalize();
    _y.crossVectors(_z, _x);
    _m.makeBasis(_x, _y, _z).setPosition(c.tip);
    this.guns.setMatrixAt(i, _m);
    const grip = _handR.set(0, -0.085, -0.25).applyMatrix4(_m);
    const front = _handL.set(0, 0.035, -0.16).applyMatrix4(_m);
    const tail = _joint.set(0, 0, -0.33).applyMatrix4(_m).clone();
    // His job done, the gunner raises a hand
    const done = ramp(t, 1.94, 2.12);
    if (done > 0) front.lerp(_v.set(side * (manO - 0.12), 1.40, hubZ + side * 0.22), done);
    this.men[`gun${i}`].pose(dt, {
      x: side * manO, z: hubZ, yaw: -side * Math.PI * 0.5, hip: 0.47, shift: 0.17 * on, lean: mix(0.16, 0.88, on) + breathe, kneel: true,
      hands: [front, grip], look: mix(-0.1, -0.2, on),
    });
    this.hoses[i].hang(side * 1.45, 3.42, hubZ, tail, side);

    // --- the man who takes the old wheel away ---------------------------------------------------------------
    const p = [0, 0, 0];
    const holdOld = ramp(t, 0.12, 0.28);
    const hub = [0, 0, 1];
    const w0 = t < OFF ? hub : c.oldAt;
    along([[-0.1, 1.95, -0.98, 0], [0.26, hubO + 0.50, -0.70, 1], [0.50, hubO + 0.92, -0.72, 1], [0.74, hubO + 1.08, -1.20, 1], [0.94, hubO + 1.52, -1.72, 1]], t, p);
    this._carry(this.men[`off${i}`], dt, c, p, w0, -1, holdOld, lift, t > 0.94 ? ramp(t, 0.95, 1.3) : 0, breathe);

    // --- and the one who brings the new one -------------------------------------------------------------------
    const front2 = i < 2 ? 0.12 : 0; // clear of the front wing
    along([[0.55, 2.05, 1.62, 1], [0.90, hubO + 1.02, 1.30, 1], [1.0, hubO + 1.02, 1.30, 1], [1.22, hubO + 0.78, 0.80, 1], [ON, hubO + 0.46 + front2, 0.74, 1],
      [1.54, hubO + 0.46 + front2, 0.74, 1], [2.02, 2.12, 1.12, 0]], t, p);
    const let2 = 1 - ramp(t, ON + 0.02, ON + 0.16);
    this._carry(this.men[`on${i}`], dt, c, p, fitted ? hub : c.newAt, 1, let2, lift, 0, breathe);
  }

  /** A mechanic at `p` (out, along) with both hands on a wheel at `w`; `end` is +1 for its front, -1 for its back. */
  _carry(man, dt, c, p, w, end, hold, lift, rest, breathe) {
    const { i, side } = c;
    const x = side * p[0];
    const z = HUB_Z[i] + p[1];
    const wx = side * (HUB_X[i] + w[0]);
    const wz = HUB_Z[i] + w[1];
    const wy = TYRE_R + w[2] * LIFT + breathe;
    const yaw = Math.atan2(wx - x, wz - z);
    const hip = mix(0.88, mix(0.68, 0.71, rest), hold);
    const lean = mix(0.18, mix(0.80, 0.82, rest), hold) + breathe;
    // one hand low on the tread, one on top, both near the outer shoulder of the tyre
    const low = _handL.set(wx + side * 0.06, wy + 0.10, wz + end * TYRE_R * 0.99);
    const top = _handR.set(wx + side * 0.10, wy + TYRE_R * 0.93, wz + end * TYRE_R * 0.42);
    const sn = Math.sin(yaw);
    const cs = Math.cos(yaw);
    const shoulder = hip + CHEST * Math.cos(lean);
    const free = (out, sx) => out.set(x + cs * sx * 0.24 + sn * 0.26, shoulder - 0.40, z - sn * sx * 0.24 + cs * 0.26);
    // whichever hand is on the outer side of the car takes the top
    const leftOuter = cs * side > 0;
    const a = leftOuter ? top : low;
    const b = leftOuter ? low : top;
    if (hold < 1) {
      a.lerp(free(_v, 1), 1 - hold);
      b.lerp(free(_v, -1), 1 - hold);
    }
    man.pose(dt, { x, z, yaw, hip, lean, hands: [a, b], look: -0.1 });
  }

  _groundShadows() {
    let n = 0;
    const spot = (x, z, w, d) => {
      _m.makeScale(w, 1, d).setPosition(x, 0.014, z);
      this.spots.setMatrixAt(n++, _m);
    };
    for (const m of this.crew) spot(m.lastX, m.lastZ, 0.9, 0.9);
    for (const c of this.corners) {
      for (const w of [c.old.wheel, c.fresh.wheel]) {
        const k = w.visible ? 1 : 0;
        spot(w.position.x, w.position.z, 0.62 * k, 0.86 * k);
      }
    }
    this.spots.instanceMatrix.needsUpdate = true;
  }
}
