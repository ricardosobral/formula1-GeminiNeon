/**
 * Race numbers, team emblems and sponsor lettering.
 *
 * Every car wears ONE sheet of decals: a picture with a fixed place for each panel of the car (DECAL_SLOTS), on thin
 * patches that follow the bodywork. All of it is drawn in a single go, whatever the livery puts on it.
 *
 * All lettering and emblems are drawn here in code. Nothing is copied from a model, a photograph or a logo file.
 */
import * as THREE from 'three';
import { sponsorsOf, marksOf, decalsOf } from './customDesign.js';

export const SHEET_W = 2048;
export const SHEET_H = 896;

// rect: place on the sheet [x, y, w, h]. Side panels: centre z, centre y, length and height on the car (metres).
export const DECAL_SLOTS = {
  pod: { rect: [8, 8, 1000, 272], at: [-0.270, 0.455, 1.10, 0.30] },
  coverL: { rect: [1032, 8, 1000, 336], at: [-0.810, 0.900, 0.95, 0.32] }, // the engine cover has a picture for each
  coverR: { rect: [1032, 352, 1000, 336], at: [-0.810, 0.900, 0.95, 0.32] }, // side, so that artwork can face forwards
  rear: { rect: [1032, 696, 680, 190], at: [-1.020, 0.600, 0.68, 0.19] },
  fin: { rect: [1720, 696, 320, 154], at: [-1.530, 0.872, 0.26, 0.125] },
  cockpit: { rect: [8, 472, 520, 156], at: [0.950, 0.585, 0.50, 0.15] },
  shoulder: { rect: [536, 472, 360, 106], at: [-0.130, 0.705, 0.34, 0.10] },
  frontPlate: { rect: [8, 636, 600, 243], at: [2.450, 0.290, 0.42, 0.17] },
  rearPlate: { rect: [616, 636, 400, 120], at: [-2.370, 0.905, 0.50, 0.15] },
  nose: { rect: [8, 288, 1008, 176], zRear: 1.35, zFront: 2.85, half: 0.131 }, // seen from above, lying on its side
};

// ---------------------------------------------------------------------------------------------------------------
// Patches that follow the bodywork
// ---------------------------------------------------------------------------------------------------------------

/** Outermost surface under a grid of points, looking along one axis. Walks the triangles once, so it is quick. */
function surfaceGrid(geos, a0, a1, na, b0, b1, nb, axes) {
  const [A, B, D] = axes;
  const out = new Float32Array((na + 1) * (nb + 1)).fill(-Infinity);
  const p = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const da = (a1 - a0) / na, db = (b1 - b0) / nb;
  for (const g of geos) {
    const P = g.attributes.position.array, ix = g.index ? g.index.array : null;
    const n = ix ? ix.length : g.attributes.position.count;
    for (let t = 0; t < n; t += 3) {
      for (let k = 0; k < 3; k++) {
        const o = (ix ? ix[t + k] : t + k) * 3;
        p[k][0] = P[o]; p[k][1] = P[o + 1]; p[k][2] = P[o + 2];
      }
      const [q, r, s] = p;
      const i0 = Math.max(0, Math.ceil((Math.min(q[A], r[A], s[A]) - a0) / da - 1e-6)), i1 = Math.min(na, Math.floor((Math.max(q[A], r[A], s[A]) - a0) / da + 1e-6));
      if (i0 > i1) continue;
      const j0 = Math.max(0, Math.ceil((Math.min(q[B], r[B], s[B]) - b0) / db - 1e-6)), j1 = Math.min(nb, Math.floor((Math.max(q[B], r[B], s[B]) - b0) / db + 1e-6));
      if (j0 > j1) continue;
      const det = (r[B] - s[B]) * (q[A] - s[A]) + (s[A] - r[A]) * (q[B] - s[B]);
      if (Math.abs(det) < 1e-12) continue;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const a = a0 + i * da - s[A], b = b0 + j * db - s[B];
        const w0 = ((r[B] - s[B]) * a + (s[A] - r[A]) * b) / det, w1 = ((s[B] - q[B]) * a + (q[A] - s[A]) * b) / det, w2 = 1 - w0 - w1;
        if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;
        const d = w0 * q[D] + w1 * r[D] + w2 * s[D], o = j * (na + 1) + i;
        if (d > out[o]) out[o] = d;
      }
    }
  }
  return out;
}

const LIFT = 0.003; // how far the patches stand off the paint

/** Cells whose corners all lie on one smooth piece of surface, as a drawable shape. */
function patch(grid, na, nb, jump, pointAt, uvAt, flip) {
  const pos = [], uv = [], idx = [];
  const seen = new Map();
  const corner = (i, j) => {
    const o = j * (na + 1) + i;
    if (!seen.has(o)) {
      seen.set(o, pos.length / 3);
      pos.push(...pointAt(i / na, j / nb, grid[o] + LIFT));
      uv.push(...uvAt(i / na, j / nb));
    }
    return seen.get(o);
  };
  for (let j = 0; j < nb; j++) for (let i = 0; i < na; i++) {
    const o = j * (na + 1) + i, c = [grid[o], grid[o + 1], grid[o + na + 1], grid[o + na + 2]];
    const lo = Math.min(...c), hi = Math.max(...c);
    if (!(lo > 0.001) || hi - lo > jump) continue;
    const a = corner(i, j), b = corner(i + 1, j), d = corner(i, j + 1), e = corner(i + 1, j + 1);
    if (flip) idx.push(a, d, b, b, d, e);
    else idx.push(a, b, d, b, e, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const U = (x) => x / SHEET_W, V = (y) => 1 - y / SHEET_H;

/** The left and right patches of one side panel, lying on the given (left-hand or whole) shapes. */
export function sidePatches(slotL, slotR, geos) {
  const { rect: RL, at: [cz, cy, len, hgt] } = DECAL_SLOTS[slotL];
  const RR = DECAL_SLOTS[slotR].rect;
  const na = Math.max(6, Math.round(len / 0.030)), nb = Math.max(4, Math.round(hgt / 0.022));
  const grid = surfaceGrid(geos, cz - len / 2, cz + len / 2, na, cy - hgt / 2, cy + hgt / 2, nb, [2, 1, 0]);
  const make = (side) => {
    const [x, y, w, h] = side > 0 ? RL : RR;
    return patch(grid, na, nb, 0.07,
      (s, t, d) => [side * d, cy + (t - 0.5) * hgt, cz + (s - 0.5) * len],
      // seen from outside, the nose is to the left on the car's left side and to the right on its right side
      (s, t) => [U(x + w * (side > 0 ? 1 - s : s)), V(y + h * (1 - t))],
      side > 0);
  };
  return [make(1), make(-1)];
}

/** The patch along the top of the nose. */
export function nosePatch(geos) {
  const { rect: [x, y, w, h], zRear, zFront, half } = DECAL_SLOTS.nose;
  const na = 12, nb = 44;
  const grid = surfaceGrid(geos, -half, half, na, zRear, zFront, nb, [0, 2, 1]);
  return patch(grid, na, nb, 0.06,
    (s, t, d) => [(s - 0.5) * 2 * half, d, zRear + (zFront - zRear) * t],
    (s, t) => [U(x + w * t), V(y + h * (1 - s))],
    true);
}

// ---------------------------------------------------------------------------------------------------------------
// Lettering and emblems. Each takes the centre of where it goes and a size, in sheet pixels.
// ---------------------------------------------------------------------------------------------------------------
const SANS = '"Helvetica Neue", Helvetica, Arial, sans-serif';
const ROUND = '"Arial Rounded MT Bold", "Varela Round", "Nunito", "Helvetica Neue", Arial, sans-serif';
const NUMBERS = '-apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif';

/** Text of a given height, squeezed if needed to stay inside maxW. Returns the width it took. */
function word(ctx, str, x, y, size, { font = SANS, weight = 700, style = '', color = '#fff', maxW = Infinity, align = 'center', wide = 1, outline = 0, outlineColor = '#fff' } = {}) {
  ctx.save();
  ctx.font = `${style} ${weight} ${size}px ${font}`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  const w = ctx.measureText(str).width * wide, k = Math.min(1, maxW / w);
  ctx.translate(x, y);
  ctx.scale(wide * k, 1);
  if (outline) { ctx.lineWidth = outline; ctx.lineJoin = 'round'; ctx.strokeStyle = outlineColor; ctx.strokeText(str, 0, 0); }
  ctx.fillStyle = color;
  ctx.fillText(str, 0, 0);
  ctx.restore();
  return w * k;
}

/** Wide, even-stroked capitals with rounded ends (used for ORACLE). */
function strokedWord(ctx, letters, cx, cy, h, color) {
  const W = h * 1.12, GAP = h * 0.36, R = h * 0.5, T = h * 0.225;
  const total = letters.length * W + (letters.length - 1) * GAP;
  ctx.save();
  ctx.translate(cx - total / 2, cy - h / 2);
  ctx.strokeStyle = color; ctx.lineWidth = T; ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
  for (const ch of letters) {
    ctx.beginPath();
    if (ch === 'O') ctx.roundRect(0, 0, W, h, R);
    else if (ch === 'C') { ctx.moveTo(W, 0); ctx.lineTo(R, 0); ctx.arc(R, R, R, -Math.PI / 2, Math.PI / 2, true); ctx.lineTo(W, h); }
    else if (ch === 'L') { ctx.moveTo(0, -T / 2); ctx.lineTo(0, h - R * 0.5); ctx.arcTo(0, h, R * 0.5, h, R * 0.5); ctx.lineTo(W * 0.92, h); }
    else if (ch === 'E') { ctx.moveTo(W, 0); ctx.lineTo(R, 0); ctx.arc(R, R, R, -Math.PI / 2, Math.PI / 2, true); ctx.lineTo(W, h); ctx.moveTo(R * 0.2, R); ctx.lineTo(W * 0.92, R); }
    else if (ch === 'R') { ctx.moveTo(0, h + T / 2); ctx.lineTo(0, 0); ctx.lineTo(W - R * 0.62, 0); ctx.arc(W - R * 0.62, h * 0.31, h * 0.31, -Math.PI / 2, Math.PI / 2); ctx.lineTo(W * 0.30, h * 0.62); ctx.moveTo(W * 0.48, h * 0.62); ctx.lineTo(W, h + T / 2); }
    else if (ch === 'A') { ctx.moveTo(-T * 0.2, h + T / 2); ctx.lineTo(W * 0.5, 0); ctx.lineTo(W + T * 0.2, h + T / 2); ctx.moveTo(W * 0.42, h * 0.70); ctx.lineTo(W * 0.80, h * 0.70); }
    ctx.stroke();
    ctx.translate(W + GAP, 0);
  }
  ctx.restore();
}

/** A charging bull, our own drawing: head down on the left, tail up on the right. It fills a box about 2.3 x 1. */
function bull(ctx, cx, cy, h, color, { flip = false, line = '#ffffff', lineW = 0 } = {}) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale((flip ? -1 : 1) * h / 100, h / 100);
  ctx.translate(-115, -50);
  const body = new Path2D(
    // brow, up over the neck and the hump, along the back to the rump
    'M22 50 C26 41 36 34 47 29 C57 17 72 9 88 10 C103 11 113 19 127 22 C143 25 160 21 175 25 C183 27 189 31 193 36 ' +
    // tail, thrown up and back
    'C202 31 209 22 213 10 C214 5 220 1 228 2 C225 7 224 12 220 15 C216 28 207 38 196 45 ' +
    // thigh and the hind leg kicked out behind
    'C198 53 203 58 211 62 C219 66 225 73 229 84 L219 81 C213 74 205 71 196 70 C186 68 178 65 171 60 ' +
    // the other hind leg, under the belly
    'C172 68 178 74 186 79 C190 83 191 89 190 97 L180 93 C179 86 173 83 166 79 C157 74 152 68 149 61 ' +
    // belly forward to the chest
    'C137 64 124 66 112 66 ' +
    // near foreleg, folded
    'C107 72 98 75 88 76 C82 77 79 81 79 88 L69 91 C67 82 69 74 76 69 C80 66 84 64 87 61 ' +
    // far foreleg, reaching ahead
    'C78 64 69 67 60 72 C53 76 45 82 41 91 L31 86 C36 76 44 68 53 62 C58 59 62 56 65 52 ' +
    // throat, jaw and muzzle
    'C58 56 51 60 45 66 C40 72 33 76 26 75 C20 74 17 69 18 64 C19 59 20 55 22 50 Z');
  const horns = new Path2D('M24 51 C14 52 6 46 3 34 C9 41 17 43 26 42 Z M36 37 C28 33 24 25 26 14 C30 23 37 27 46 29 Z');
  if (lineW) {
    ctx.strokeStyle = line; ctx.lineWidth = lineW; ctx.lineJoin = 'round';
    ctx.stroke(body); ctx.stroke(horns);
  }
  ctx.fillStyle = color;
  ctx.fill(body);
  ctx.fill(horns);
  // muscle lines, so the shape reads as a drawing and not as a blot
  ctx.strokeStyle = line; ctx.lineWidth = 1.9; ctx.lineCap = 'round';
  ctx.stroke(new Path2D('M52 34 C60 38 64 45 65 52 M78 20 C90 26 96 38 92 52 M104 24 C114 32 118 44 112 57 M140 32 C135 42 138 52 148 58 M168 32 C160 40 160 50 170 58 M182 38 C178 46 180 54 190 60'));
  ctx.fillStyle = line;
  ctx.beginPath(); ctx.ellipse(33, 53, 2.6, 1.6, -0.5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

const redBull = (ctx, x, y, size, maxW) => word(ctx, 'Red Bull', x, y, size, { font: ROUND, weight: 900, color: '#e1192d', outline: size * 0.17, maxW });

function mobil(ctx, x, y, size, { color = '#ffffff', one = false } = {}) {
  ctx.save();
  ctx.font = `700 ${size}px ${SANS}`;
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  const parts = [['M', color], ['o', '#e1192d'], ['bil', color]];
  const w = parts.reduce((s, [t]) => s + ctx.measureText(t).width, 0);
  let px = x - (w + (one ? size * 0.95 : 0)) / 2;
  for (const [t, c] of parts) { ctx.fillStyle = c; ctx.fillText(t, px, y); px += ctx.measureText(t).width; }
  if (one) {
    ctx.strokeStyle = color; ctx.lineWidth = size * 0.06;
    ctx.strokeRect(px + size * 0.25, y - size * 0.45, size * 0.66, size * 0.86);
    ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.fillText('1', px + size * 0.58, y);
  }
  ctx.restore();
}

function ford(ctx, x, y, w) {
  ctx.save();
  ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.ellipse(x, y, w / 2, w * 0.20, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#1b45a0'; ctx.beginPath(); ctx.ellipse(x, y, w * 0.475, w * 0.178, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  word(ctx, 'Ford', x, y, w * 0.28, { font: '"Snell Roundhand", "Brush Script MT", "Segoe Script", cursive', weight: 700, style: 'italic' });
}

function hp(ctx, x, y, r) {
  ctx.fillStyle = '#0a7fd4'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  word(ctx, 'hp', x, y - r * 0.08, r * 1.35, { weight: 500, style: 'italic' });
}

/** A scallop shell: seven ribs fanning out from the foot. */
function shell(ctx, x, y, r) {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.moveTo(-r * 0.42, r * 0.92);
  ctx.lineTo(-r * 0.46, r * 0.60);
  const N = 7, a0 = Math.PI * 0.93, a1 = Math.PI * 2.07;
  for (let k = 0; k < N; k++) {
    const a = a0 + ((a1 - a0) * k) / N, b = a0 + ((a1 - a0) * (k + 1)) / N, m = (a + b) / 2;
    if (k === 0) ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r * 0.92 + r * 0.08);
    ctx.quadraticCurveTo(Math.cos(m) * r * 1.16, Math.sin(m) * r * 1.08 + r * 0.08, Math.cos(b) * r, Math.sin(b) * r * 0.92 + r * 0.08);
  }
  ctx.lineTo(r * 0.46, r * 0.60);
  ctx.lineTo(r * 0.42, r * 0.92);
  ctx.closePath();
  ctx.fillStyle = '#fbce07'; ctx.fill();
  ctx.strokeStyle = '#dd1d21'; ctx.lineJoin = 'round'; ctx.lineWidth = r * 0.13; ctx.stroke();
  ctx.lineWidth = r * 0.075; ctx.lineCap = 'round';
  for (let k = 1; k < N; k++) {
    const a = a0 + ((a1 - a0) * k) / N;
    ctx.beginPath(); ctx.moveTo((k - N / 2) * r * 0.085, r * 0.62); ctx.lineTo(Math.cos(a) * r * 0.92, Math.sin(a) * r * 0.85 + r * 0.08); ctx.stroke();
  }
  ctx.restore();
}

/** The yellow shield with a rearing horse (our own simple drawing) under three stripes. */
function shield(ctx, x, y, h) {
  ctx.save();
  ctx.translate(x, y); ctx.scale(h / 100, h / 100); ctx.translate(-37, -50);
  const s = new Path2D('M0 0 H74 V48 C74 74 56 90 37 100 C18 90 0 74 0 48 Z');
  ctx.fillStyle = '#ffd400'; ctx.fill(s);
  ctx.save(); ctx.clip(s);
  ['#009246', '#ffffff', '#ce2b37'].forEach((c, k) => { ctx.fillStyle = c; ctx.fillRect(0, k * 4, 74, 4); });
  ctx.restore();
  ctx.strokeStyle = '#15171c'; ctx.lineWidth = 2.5; ctx.stroke(s);
  ctx.fillStyle = '#111111';
  ctx.fill(new Path2D('M27 20 L33 16 L35 20 C42 22 44 28 44 34 C50 38 53 44 51 52 C55 47 59 48 61 40 C64 50 58 58 51 59 C52 66 49 70 47 74 L51 84 H45 L41 73 C43 68 41 64 37 62 L33 70 L36 80 L30 82 L27 70 L31 58 C29 54 29 50 30 47 L20 50 L16 58 L12 55 L17 45 L29 41 L18 38 L14 31 L19 29 L22 34 L31 35 C31 32 30 30 28 29 L21 31 L19 27 Z'));
  ctx.restore();
}

/** Four linked rings. */
function rings(ctx, x, y, r, color, lineW = r * 0.24) {
  ctx.save();
  ctx.strokeStyle = color; ctx.lineWidth = lineW;
  for (let k = 0; k < 4; k++) { ctx.beginPath(); ctx.arc(x + (k - 1.5) * r * 1.42, y, r, 0, Math.PI * 2); ctx.stroke(); }
  ctx.restore();
}

/** A round green and yellow flower. */
function bp(ctx, x, y, r, textColor) {
  ctx.save();
  ctx.translate(x, y);
  for (const [k, c] of [[1, '#00914c'], [0.78, '#9ccb3b'], [0.52, '#ffe600'], [0.26, '#ffffff']]) {
    ctx.fillStyle = c;
    for (let i = 0; i < 12; i++) {
      ctx.rotate(Math.PI / 6);
      ctx.beginPath(); ctx.ellipse(0, -r * k * 0.5, r * k * 0.24, r * k * 0.5, 0, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
  word(ctx, 'bp', x + r * 1.95, y, r * 1.5, { weight: 700, color: textColor });
}

const uniCredit = (ctx, x, y, size, color) => {
  const w = word(ctx, 'UniCredit', x + size * 0.55, y, size, { weight: 700, color });
  const cx = x + size * 0.55 - w / 2 - size * 0.62;
  ctx.fillStyle = '#e2001a'; ctx.beginPath(); ctx.arc(cx, y, size * 0.48, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = size * 0.07; ctx.beginPath(); ctx.arc(cx, y, size * 0.48, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = size * 0.12; ctx.beginPath(); ctx.moveTo(cx - size * 0.16, y + size * 0.30); ctx.lineTo(cx + size * 0.18, y - size * 0.30); ctx.stroke();
};

/**
 * Gemini: a four-pointed star with hollow sides, in colours running round it, and the name. Our own drawing.
 * (cx, cy) is the middle of the whole mark, `size` the height of the star.
 */
function gemini(ctx, cx, cy, size, ink = '#1d2026') {
  const r = size / 2, gap = size * 0.16;
  ctx.save();
  ctx.font = `500 ${size * 0.98}px ${SANS}`;
  const wordW = ctx.measureText('Gemini').width;
  const x0 = cx - (size + gap + wordW) / 2; // left edge of the star
  const sx = x0 + r, sy = cy;
  ctx.beginPath();
  ctx.moveTo(sx, sy - r);
  for (const [ax, ay] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) ctx.quadraticCurveTo(sx, sy, sx + ax * r, sy + ay * r);
  ctx.closePath();
  let paint;
  if (ctx.createConicGradient) {
    paint = ctx.createConicGradient(-Math.PI * 0.75, sx, sy);
    for (const [at, c] of [[0, '#3186ff'], [0.22, '#3186ff'], [0.40, '#ea4335'], [0.55, '#fbbc04'], [0.72, '#34a853'], [0.90, '#3186ff'], [1, '#3186ff']]) paint.addColorStop(at, c);
  } else {
    paint = ctx.createLinearGradient(sx - r, sy + r, sx + r, sy - r);
    for (const [at, c] of [[0, '#34a853'], [0.35, '#3186ff'], [0.7, '#ea4335'], [1, '#fbbc04']]) paint.addColorStop(at, c);
  }
  ctx.fillStyle = paint;
  ctx.fill();
  ctx.fillStyle = ink; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText('Gemini', x0 + size + gap, cy + size * 0.04);
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------------------------
// What each team puts on the sheet. A slot's painter gets its width and height, drawing from its top left corner.
// The nose painter works in an upright frame 176 wide and 1008 tall, as read from in front: its foot is the nose tip.
// ---------------------------------------------------------------------------------------------------------------
const number = (ctx, liv, w, h, size, color, style = 'italic') =>
  word(ctx, liv.number, w / 2, h * 0.53, size, { font: NUMBERS, weight: 900, style, color, maxW: w * 0.92 });

const SHEETS = {
  rb: {
    pod: (ctx, w, h) => strokedWord(ctx, 'ORACLE', w * 0.49, h * 0.46, 108, '#ffffff'),
    coverL: (ctx, w, h) => bull(ctx, w * 0.50, h * 0.47, h * 0.86, '#e1192d', { lineW: 5 }),
    coverR: (ctx, w, h) => bull(ctx, w * 0.50, h * 0.47, h * 0.86, '#e1192d', { lineW: 5, flip: true }),
    rear: (ctx, w, h) => redBull(ctx, w * 0.50, h * 0.50, 118, w * 0.88),
    fin: (ctx, w, h, liv) => { // the number on a red tile
      ctx.fillStyle = '#e1192d'; ctx.beginPath(); ctx.moveTo(w * 0.20, h * 0.04); ctx.lineTo(w * 0.94, h * 0.04); ctx.lineTo(w * 0.80, h * 0.96); ctx.lineTo(w * 0.06, h * 0.96); ctx.closePath(); ctx.fill();
      number(ctx, liv, w, h, 140, '#ffffff');
    },
    cockpit: (ctx, w, h) => { word(ctx, 'CARLYLE', w / 2, h * 0.34, 58, { font: 'Georgia, "Times New Roman", serif', weight: 700, wide: 1.12 }); word(ctx, '1Password', w / 2, h * 0.76, 42, { weight: 600 }); },
    shoulder: (ctx, w, h) => word(ctx, 'ROKT', w / 2, h / 2, 74, { weight: 900, wide: 1.1 }),
    frontPlate: (ctx, w, h) => { mobil(ctx, w * 0.46, h * 0.36, 112); word(ctx, 'AT&T', w * 0.40, h * 0.80, 58, { weight: 600 }); },
    rearPlate: (ctx, w, h) => mobil(ctx, w / 2, h / 2, 82, { one: true }),
    nose: (ctx, w, h, liv) => {
      bull(ctx, w / 2, h * 0.735, 70, '#e1192d', { lineW: 8 });
      ford(ctx, w / 2, h * 0.90, 76);
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.ellipse(w / 2, h * 0.20, 74, 62, 0, 0, Math.PI * 2); ctx.fill();
      word(ctx, liv.number, w / 2, h * 0.205, 104, { font: NUMBERS, weight: 900, style: 'italic', color: '#e1192d' });
      ['VISA', 'GATE.IO', 'PIRELLI', 'HEXAGON', 'SIEMENS'].forEach((t, k) => word(ctx, t, w / 2, h * (0.315 + k * 0.042), 30, { weight: 800, maxW: 140 }));
    },
    frontWing: (ctx, W, H) => { for (const x of [0.22, 0.78]) { ctx.fillStyle = '#ffffff'; ctx.fillRect(W * (x - 0.17), H * 0.56, W * 0.34, H * 0.40); word(ctx, 'Red Bull', W * x, H * 0.77, H * 0.36, { font: ROUND, weight: 900, color: '#c00418', wide: 1.5, maxW: W * 0.32 }); } },
    rearWing: (ctx, w, h) => strokedWord(ctx, 'ORACLE', 0, 0, h * 0.40, '#ffffff'),
  },

  sf: {
    pod: (ctx, w, h) => { shell(ctx, w * 0.27, h * 0.47, 82); word(ctx, 'CEVA', w * 0.66, h * 0.50, 96, { weight: 900, style: 'italic', wide: 1.45, color: '#ffffff' }); },
    coverL: (ctx, w, h) => hp(ctx, w * 0.50, h * 0.47, 122),
    coverR: (ctx, w, h) => hp(ctx, w * 0.50, h * 0.47, 122),
    rear: (ctx, w, h) => uniCredit(ctx, w * 0.52, h * 0.56, 92, '#ffffff'),
    fin: (ctx, w, h, liv) => number(ctx, liv, w, h, 158, '#ffffff'),
    cockpit: (ctx, w, h) => { shield(ctx, w * 0.12, h * 0.50, 112); word(ctx, 'RICHARD MILLE', w * 0.60, h * 0.50, 54, { weight: 700, maxW: w * 0.74 }); },
    shoulder: (ctx, w, h) => word(ctx, 'IBM', w / 2, h / 2, 84, { weight: 900, font: '"Rockwell", "Courier New", Georgia, serif', color: '#12151b', wide: 1.15 }),
    frontPlate: (ctx, w, h) => {
      uniCredit(ctx, w * 0.48, h * 0.42, 92, '#ffffff');
      ['#009246', '#ffffff', '#ce2b37'].forEach((c, k) => { ctx.fillStyle = c; ctx.fillRect(w * (0.14 + k * 0.22), h * 0.80, w * 0.22, 15); });
    },
    rearPlate: (ctx, w, h) => { shell(ctx, w * 0.14, h * 0.50, 40); word(ctx, 'V-Power', w * 0.60, h * 0.52, 74, { weight: 800, style: 'italic', maxW: w * 0.68 }); },
    nose: (ctx, w, h, liv) => {
      word(ctx, liv.number, w / 2, h * 0.14, 150, { font: NUMBERS, weight: 900, style: 'italic', maxW: 166 });
      shell(ctx, w / 2, h * 0.30, 50);
      word(ctx, 'IBM', w / 2, h * 0.395, 52, { weight: 900, font: '"Rockwell", Georgia, serif' });
      ['bitdefender', 'WHOOP', 'PIRELLI', 'GENESYS'].forEach((t, k) => word(ctx, t, w / 2, h * (0.455 + k * 0.046), 32, { weight: 800, maxW: 144 }));
      word(ctx, 'UniCredit', w / 2, h * 0.66, 36, { weight: 800, maxW: 146 });
      shield(ctx, w / 2, h * 0.88, 74);
    },
    frontWing: (ctx, W, H) => { for (const x of [0.22, 0.78]) word(ctx, 'V-Power', W * x, H * 0.77, H * 0.34, { weight: 800, style: 'italic', wide: 1.4, maxW: W * 0.30 }); },
    rearWing: (ctx, w, h) => { for (const s of [-1, 1]) hp(ctx, s * w * 0.40, 0, h * 0.34); word(ctx, 'Scuderia Ferrari', 0, 2, h * 0.40, { font: 'Georgia, "Times New Roman", serif', weight: 700, maxW: w * 0.58 }); },
  },

  // Only the engine cover is its own; the other panels keep the plain race number (see paintDecalSheet)
  mcl: {
    coverL: (ctx, w, h) => gemini(ctx, w * 0.50, h * 0.50, 150),
    coverR: (ctx, w, h) => gemini(ctx, w * 0.50, h * 0.50, 150),
  },

  audi: {
    pod: (ctx, w, h) => word(ctx, 'Revolut', w * 0.50, h * 0.45, 176, { weight: 800, color: '#0c0d10', maxW: w * 0.62 }),
    coverL: (ctx, w, h) => { rings(ctx, w * 0.36, h * 0.40, 54, '#ff4a1f'); bp(ctx, w * 0.80, h * 0.62, 34, '#33b36b'); },
    coverR: (ctx, w, h) => { rings(ctx, w * 0.64, h * 0.40, 54, '#ff4a1f'); bp(ctx, w * 0.16, h * 0.62, 34, '#33b36b'); },
    rear: () => {},
    fin: (ctx, w, h, liv) => number(ctx, liv, w, h, 150, '#ff4a1f', ''),
    cockpit: (ctx, w, h) => { // a folded-ribbon mark and NEXO
      ctx.fillStyle = '#0c0d10'; ctx.beginPath(); ctx.moveTo(w * 0.07, h * 0.72); ctx.lineTo(w * 0.07, h * 0.28); ctx.lineTo(w * 0.145, h * 0.42); ctx.lineTo(w * 0.22, h * 0.28); ctx.lineTo(w * 0.22, h * 0.72); ctx.lineTo(w * 0.145, h * 0.58); ctx.closePath(); ctx.fill();
      word(ctx, 'NEXO', w * 0.62, h * 0.51, 92, { weight: 600, color: '#0c0d10', wide: 1.15 });
    },
    shoulder: (ctx, w, h) => word(ctx, 'Castrol', w / 2, h / 2, 78, { weight: 800, style: 'italic', color: '#0c0d10' }),
    frontPlate: (ctx, w, h) => { word(ctx, 'visit', w * 0.46, h * 0.30, 62, { weight: 500, wide: 1.1 }); word(ctx, 'QATAR', w * 0.46, h * 0.62, 100, { font: 'Georgia, "Times New Roman", serif', weight: 700, wide: 1.1 }); },
    rearPlate: (ctx, w, h) => rings(ctx, w / 2, h / 2, 42, '#ffffff'),
    nose: (ctx, w, h, liv) => {
      word(ctx, liv.number, w / 2, h * 0.14, 150, { font: NUMBERS, weight: 900, color: '#ff4a1f' });
      ['adidas', 'perk', 'Gillette', 'ElevenLabs'].forEach((t, k) => word(ctx, t, w / 2, h * (0.27 + k * 0.060), 40, { weight: 800, color: '#0c0d10', maxW: 148 }));
      word(ctx, 'R', w / 2, h * 0.60, 128, { weight: 900, color: '#0c0d10', wide: 1.1 });
      rings(ctx, w / 2, h * 0.86, 24, '#ff4a1f', 7);
    },
    frontWing: (ctx, W, H) => { for (const x of [0.22, 0.78]) word(ctx, 'Revolut', W * x, H * 0.77, H * 0.36, { weight: 800, wide: 1.4, maxW: W * 0.30 }); },
    rearWing: (ctx, w, h) => rings(ctx, 0, 0, h * 0.33, '#ff4a1f', h * 0.085),
  },
};

// Sponsors a player can put on an own design (the list is SPONSORS in customDesign.js). Each is drawn about the
// middle of a panel w wide and h high; `ink` is the lettering colour for marks that have none of their own.
const SPONSOR_ART = {
  // Original fictional motorsport sponsor lockups (distinct, realistic-looking F1 paddock brands drawn purely in code)
  solaris: (ctx, w, h, ink) => {
    const c = ink === '#12151b' ? '#b91c1c' : '#ffffff';
    ctx.save();
    word(ctx, 'Solaris', w * 0.50, h * 0.44, h * 0.68, { font: '"Snell Roundhand", "Brush Script MT", "Segoe Script", Georgia, serif', weight: 700, style: 'italic', color: c, maxW: w * 0.78 });
    ctx.strokeStyle = c;
    ctx.lineWidth = Math.max(3, h * 0.036);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(w * 0.16, h * 0.73);
    ctx.bezierCurveTo(w * 0.36, h * 0.60, w * 0.62, h * 0.86, w * 0.84, h * 0.66);
    ctx.stroke();
    ctx.restore();
  },
  veloce: (ctx, w, h) => {
    ctx.save();
    const bw = Math.min(w * 0.86, h * 3.1), bh = h * 0.68, bx = (w - bw) * 0.5, by = (h - bh) * 0.5;
    ctx.fillStyle = '#e11d24';
    ctx.beginPath();
    ctx.moveTo(bx + bh * 0.24, by); ctx.lineTo(bx + bw, by); ctx.lineTo(bx + bw - bh * 0.24, by + bh); ctx.lineTo(bx, by + bh);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#facc15';
    ctx.fillRect(bx + bh * 0.14, by + bh - h * 0.09, bw - bh * 0.36, h * 0.055);
    word(ctx, 'VELOCE', w * 0.50, h * 0.47, h * 0.46, { weight: 900, style: 'italic', color: '#ffffff', wide: 1.08, maxW: bw * 0.78 });
    ctx.restore();
  },
  kronos: (ctx, w, h, ink) => {
    ctx.save();
    const sc = h * 0.0024;
    ctx.translate(w * 0.50, h * 0.25); ctx.scale(sc, sc);
    ctx.fillStyle = '#eab308';
    ctx.beginPath();
    ctx.moveTo(-48, 28); ctx.lineTo(-56, -24); ctx.lineTo(-26, 4); ctx.lineTo(0, -40); ctx.lineTo(26, 4); ctx.lineTo(56, -24); ctx.lineTo(48, 28);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    word(ctx, 'KRONOS', w * 0.50, h * 0.66, h * 0.44, { font: 'Georgia, "Times New Roman", serif', weight: 700, color: ink, wide: 1.28, maxW: w * 0.80 });
  },
  vortex: (ctx, w, h, ink) => {
    ctx.save();
    const r = h * 0.26, cx = w * 0.20, cy = h * 0.50;
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.7, cy - r * 0.9); ctx.lineTo(cx + r * 0.15, cy - r * 0.9); ctx.lineTo(cx + r * 0.85, cy);
    ctx.lineTo(cx + r * 0.15, cy + r * 0.9); ctx.lineTo(cx - r * 0.7, cy + r * 0.9); ctx.lineTo(cx, cy);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.moveTo(cx + r * 0.15, cy - r * 0.9); ctx.lineTo(cx + r * 0.65, cy - r * 0.9); ctx.lineTo(cx + r * 1.25, cy);
    ctx.lineTo(cx + r * 0.65, cy + r * 0.9); ctx.lineTo(cx + r * 0.15, cy + r * 0.9); ctx.lineTo(cx + r * 0.78, cy);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    word(ctx, 'VORTEX', w * 0.58, h * 0.43, h * 0.48, { weight: 900, style: 'italic', color: ink, wide: 1.06, maxW: w * 0.62 });
    word(ctx, 'ENERGY DRINK', w * 0.58, h * 0.74, h * 0.15, { weight: 700, color: '#f97316', wide: 1.32, maxW: w * 0.56 });
  },
  stratos: (ctx, w, h, ink) => {
    ctx.save();
    ctx.fillStyle = '#0ea5e9';
    ctx.beginPath();
    ctx.moveTo(w * 0.14, h * 0.64); ctx.lineTo(w * 0.28, h * 0.24); ctx.lineTo(w * 0.34, h * 0.24); ctx.lineTo(w * 0.24, h * 0.64);
    ctx.closePath(); ctx.fill();
    ctx.fillRect(w * 0.13, h * 0.68, w * 0.74, Math.max(2, h * 0.032));
    ctx.restore();
    word(ctx, 'STRATOS', w * 0.57, h * 0.47, h * 0.42, { weight: 700, color: ink, wide: 1.24, maxW: w * 0.58 });
  },
  aether: (ctx, w, h, ink) => {
    ctx.save();
    const r = h * 0.27, cx = w * 0.21, cy = h * 0.50;
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = Math.max(3, h * 0.055);
    ctx.beginPath(); ctx.ellipse(cx, cy, r * 1.15, r * 0.52, -0.45, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = ink;
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.34, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    word(ctx, 'aether', w * 0.58, h * 0.50, h * 0.54, { weight: 800, font: ROUND, color: ink, maxW: w * 0.58 });
  },
  kinetik: (ctx, w, h, ink) => {
    ctx.save();
    const c = ink === '#12151b' ? '#12151b' : '#ffffff';
    ctx.fillStyle = '#22c55e';
    ctx.fillRect(w * 0.12, h * 0.28, Math.max(6, w * 0.035), h * 0.44);
    word(ctx, 'KINETIK', w * 0.53, h * 0.50, h * 0.54, { font: 'Impact, "Arial Narrow", sans-serif', weight: 900, style: 'italic', color: c, wide: 1.16, maxW: w * 0.70 });
    ctx.restore();
  },
  orbital: (ctx, w, h, ink) => {
    ctx.save();
    const r = h * 0.22, cx = w * 0.20, cy = h * 0.50;
    ctx.fillStyle = '#6366f1'; ctx.beginPath(); ctx.arc(cx - r * 0.45, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#06b6d4'; ctx.globalAlpha = 0.88; ctx.beginPath(); ctx.arc(cx + r * 0.45, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    word(ctx, 'Orbital', w * 0.58, h * 0.50, h * 0.54, { weight: 800, color: ink, maxW: w * 0.58 });
  },
  zentex: (ctx, w, h, ink) => {
    ctx.save();
    const r = h * 0.28, cx = w * 0.20, cy = h * 0.50;
    ctx.strokeStyle = ink; ctx.lineWidth = Math.max(3, h * 0.06);
    ctx.beginPath();
    for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2 - Math.PI / 6; ctx[k ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
    ctx.closePath(); ctx.stroke();
    ctx.fillStyle = '#ef4444'; ctx.fillRect(cx - r * 0.34, cy - r * 0.14, r * 0.68, r * 0.28);
    ctx.restore();
    word(ctx, 'ZENTEX', w * 0.58, h * 0.50, h * 0.50, { weight: 900, color: ink, wide: 1.14, maxW: w * 0.58 });
  },
  corsa: (ctx, w, h) => {
    ctx.save();
    const bw = Math.min(w * 0.88, h * 3.3), bh = h * 0.62, bx = (w - bw) * 0.5, by = (h - bh) * 0.5;
    ctx.fillStyle = '#0057b8'; ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = '#16a34a'; ctx.fillRect(bx + bw * 0.68, by, bw * 0.32, bh);
    word(ctx, 'CORSA', bx + bw * 0.34, h * 0.51, h * 0.40, { weight: 900, style: 'italic', color: '#ffffff', maxW: bw * 0.60 });
    word(ctx, '0.0', bx + bw * 0.84, h * 0.51, h * 0.36, { weight: 900, color: '#ffffff', maxW: bw * 0.26 });
    ctx.restore();
  },
  magna: (ctx, w, h, ink) => {
    ctx.save();
    const bx = w * 0.13, by = h * 0.30, bh = h * 0.40, bw = Math.max(5, h * 0.08);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(bx, by + bh * 0.42, bw, bh * 0.58);
    ctx.fillRect(bx + bw * 1.45, by + bh * 0.20, bw, bh * 0.80);
    ctx.fillRect(bx + bw * 2.90, by, bw, bh);
    ctx.restore();
    word(ctx, 'MAGNA', w * 0.56, h * 0.46, h * 0.48, { weight: 900, color: ink, wide: 1.12, maxW: w * 0.62 });
    word(ctx, 'GLOBAL BANK', w * 0.56, h * 0.75, h * 0.13, { weight: 700, color: ink, wide: 1.38, maxW: w * 0.56 });
  },
  nordic: (ctx, w, h, ink) => {
    ctx.save();
    const cx = w * 0.20, cy = h * 0.62;
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = Math.max(2.5, h * 0.05); ctx.lineCap = 'round';
    for (const r of [h * 0.14, h * 0.26, h * 0.38]) {
      ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI * 0.82, -Math.PI * 0.18); ctx.stroke();
    }
    ctx.restore();
    word(ctx, 'NORDIC', w * 0.58, h * 0.50, h * 0.46, { weight: 700, color: ink, wide: 1.24, maxW: w * 0.58 });
  },
  // Existing built-in marks kept for backward compatibility with saved designs
  gemini: (ctx, w, h, ink) => gemini(ctx, w * 0.50, h * 0.50, Math.min(h * 0.60, w * 0.15), ink),
  oracle: (ctx, w, h, ink) => strokedWord(ctx, 'ORACLE', w * 0.50, h * 0.50, Math.min(h * 0.40, w * 0.086), ink),
  shell: (ctx, w, h) => shell(ctx, w * 0.50, h * 0.50, h * 0.36),
  hp: (ctx, w, h) => hp(ctx, w * 0.50, h * 0.50, h * 0.38),
  mobil: (ctx, w, h, ink) => mobil(ctx, w * 0.50, h * 0.50, Math.min(h * 0.50, w * 0.21), { color: ink, one: true }),
  ford: (ctx, w, h) => ford(ctx, w * 0.50, h * 0.50, Math.min(h * 1.9, w * 0.8)),
  revolut: (ctx, w, h, ink) => word(ctx, 'Revolut', w * 0.50, h * 0.50, h * 0.62, { weight: 800, color: ink, maxW: w * 0.78 }),
  castrol: (ctx, w, h, ink) => word(ctx, 'Castrol', w * 0.50, h * 0.50, h * 0.62, { weight: 800, style: 'italic', color: ink, maxW: w * 0.78 }),
  ibm: (ctx, w, h, ink) => word(ctx, 'IBM', w * 0.50, h * 0.50, h * 0.70, { weight: 900, font: '"Rockwell", "Courier New", Georgia, serif', color: ink, wide: 1.15, maxW: w * 0.7 }),
  pirelli: (ctx, w, h, ink) => word(ctx, 'PIRELLI', w * 0.50, h * 0.50, h * 0.56, { weight: 800, style: 'italic', color: ink, wide: 1.25, maxW: w * 0.8 }),
  visa: (ctx, w, h, ink) => word(ctx, 'VISA', w * 0.50, h * 0.50, h * 0.66, { weight: 900, style: 'italic', color: ink, wide: 1.15, maxW: w * 0.7 }),
  att: (ctx, w, h, ink) => word(ctx, 'AT&T', w * 0.50, h * 0.50, h * 0.62, { weight: 600, color: ink, maxW: w * 0.7 }),
};
// Emblems for made-up sponsors: plain shapes in a box 100 high, centred on (0, 0). Nobody's logo.
const EMBLEMS = {
  shield: (g) => { g.fill(new Path2D('M-37 -50 H37 V-2 C37 24 19 40 0 50 C-19 40 -37 24 -37 -2 Z')); },
  badge: (g) => { // a seven-pointed star on a disc, as on a police badge
    g.beginPath();
    for (let k = 0; k < 14; k++) { const a = (k / 14) * Math.PI * 2 - Math.PI / 2, r = k % 2 ? 30 : 50; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    g.closePath(); g.fill();
    g.save(); g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(0, 0, 17, 0, Math.PI * 2); g.lineWidth = 5; g.stroke(); g.restore();
  },
  star: (g) => { g.beginPath(); for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2 - Math.PI / 2, r = k % 2 ? 21 : 50; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); g.fill(); },
  ring: (g) => { g.beginPath(); g.arc(0, 0, 40, 0, Math.PI * 2); g.lineWidth = 16; g.stroke(); },
  diamond: (g) => { g.beginPath(); g.moveTo(0, -50); g.lineTo(42, 0); g.lineTo(0, 50); g.lineTo(-42, 0); g.closePath(); g.fill(); },
  wings: (g) => { for (const s of [-1, 1]) { g.save(); g.scale(s, 1); g.fill(new Path2D('M4 6 C30 -34 62 -40 92 -30 C78 -24 72 -14 74 -6 C62 -12 54 -6 54 4 C44 -4 36 2 36 12 C26 4 14 4 4 20 Z')); g.restore(); } },
  bolt: (g) => { g.fill(new Path2D('M12 -50 L-30 6 H-4 L-14 50 L30 -10 H4 Z')); },
  crown: (g) => { g.fill(new Path2D('M-46 34 L-50 -24 L-24 4 L0 -36 L24 4 L50 -24 L46 34 Z')); },
  tower: (g) => { for (const [x, w, top] of [[-48, 18, -4], [-27, 16, -30], [-8, 18, -50], [13, 15, -22], [31, 17, -38]]) g.fillRect(x, top, w, 50 - top); },
  hex: (g) => { g.beginPath(); for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2 - Math.PI / 6; g[k ? 'lineTo' : 'moveTo'](Math.cos(a) * 48, Math.sin(a) * 48); } g.closePath(); g.fill(); },
  wave: (g) => { g.beginPath(); g.moveTo(-56, 8); g.bezierCurveTo(-24, -44, 24, 52, 56, -8); g.lineWidth = 18; g.lineCap = 'round'; g.stroke(); },
  flame: (g) => { g.fill(new Path2D('M0 -50 C28 -20 42 4 36 26 C30 42 16 50 0 50 C-18 50 -36 38 -36 18 C-36 -2 -20 -18 -14 -32 C-8 -18 -6 -10 0 -50 Z')); },
};
const MARK_FONT = {
  block: { weight: 900 }, italic: { weight: 800, style: 'italic' }, serif: { weight: 700, font: 'Georgia, "Times New Roman", serif' },
  script: { weight: 700, style: 'italic', font: '"Snell Roundhand", "Brush Script MT", "Segoe Script", Georgia, serif' },
  stencil: { weight: 900, font: 'Impact, "Arial Narrow", "Helvetica Neue", sans-serif', wide: 1.08 }, rounded: { weight: 900, font: ROUND }, wide: { weight: 700, wide: 1.4 },
};
/** A made-up sponsor (see cleanMark in customDesign.js) about the middle of a panel w wide and h high. */
function drawMark(ctx, m, w, h, ink) {
  const color = m.color || ink, look = MARK_FONT[m.style] || MARK_FONT.block;
  const hasEmblem = m.emblem !== 'none' && EMBLEMS[m.emblem];
  const eh = h * 0.66, ew = hasEmblem ? eh * (m.emblem === 'wings' ? 1.9 : 1) : 0, gap = hasEmblem ? h * 0.10 : 0;
  const size = h * (m.sub ? 0.44 : 0.58), subSize = h * 0.20;
  const roomW = w * 0.88 - ew - gap;
  ctx.save();
  ctx.font = `${look.style || ''} ${look.weight} ${size}px ${look.font || SANS}`;
  const tw = Math.min(roomW, ctx.measureText(m.text).width * (look.wide || 1));
  ctx.restore();
  const total = ew + gap + tw, x0 = (w - total) / 2;
  if (m.plate) {
    const px = Math.max(0, x0 - h * 0.12), pw = Math.min(w, total + h * 0.24), r = h * 0.10;
    ctx.fillStyle = m.plate; ctx.beginPath(); ctx.roundRect(px, h * 0.08, pw, h * 0.84, r); ctx.fill();
  }
  if (hasEmblem) {
    ctx.save();
    ctx.translate(x0 + ew / 2, h * 0.50); ctx.scale(eh / 100, eh / 100);
    if (m.emblem === 'wings') ctx.scale(0.98, 0.98);
    ctx.fillStyle = ctx.strokeStyle = m.emblemColor || color;
    EMBLEMS[m.emblem](ctx);
    ctx.restore();
  }
  const tx = x0 + ew + gap + tw / 2;
  word(ctx, m.text, tx, h * (m.sub ? 0.40 : 0.51), size, { ...look, color, maxW: tw });
  if (m.sub) word(ctx, m.sub, tx, h * 0.76, subSize, { weight: 700, color, wide: 1.15, maxW: tw });
}

// Decoded image cache for Nano Banana custom decals (dataUrl -> HTMLImageElement).
const _decalImgCache = new Map();
function getDecalImage(dataUrl) {
  if (typeof Image === 'undefined' || !dataUrl) return null;
  let img = _decalImgCache.get(dataUrl);
  if (!img) {
    if (_decalImgCache.size >= 64) {
      const oldest = _decalImgCache.keys().next().value;
      if (oldest) _decalImgCache.delete(oldest);
    }
    img = new Image();
    img.decoding = 'async';
    img.src = dataUrl;
    _decalImgCache.set(dataUrl, img);
  }
  return img;
}

/** Pre-decode all custom decal images on a design recipe so the next paintDecalSheet draws them synchronously. */
export async function preloadDesignDecals(recipe) {
  const decals = decalsOf(recipe);
  const waits = [];
  for (const d of Object.values(decals)) {
    const img = getDecalImage(d.img);
    if (!img || (img.complete && img.naturalWidth > 0)) continue;
    waits.push(new Promise((resolve) => {
      img.addEventListener('load', resolve, { once: true });
      img.addEventListener('error', resolve, { once: true });
    }));
  }
  if (waits.length) await Promise.all(waits);
}

/** Fit a generated transparent decal artwork cleanly inside a panel (preserving aspect ratio). */
function drawDecalImage(ctx, img, w, h, { flip = false, nose = false } = {}) {
  if (!img || !img.naturalWidth || !img.naturalHeight) return;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  let boxX = 0, boxY = 0, boxW = w * 0.94, boxH = h * 0.90;
  let cx = w * 0.5, cy = h * 0.5;
  if (nose) {
    // Nose frame is upright (176 wide × 1008 tall, foot = nose tip): place crest prominently near the front-mid nose
    boxW = w * 0.92;
    boxH = w * 1.15;
    cx = w * 0.5;
    cy = h * 0.72;
  }
  const k = Math.min(boxW / img.naturalWidth, boxH / img.naturalHeight);
  const dw = img.naturalWidth * k;
  const dh = img.naturalHeight * k;
  ctx.translate(cx, cy);
  if (flip) ctx.scale(-1, 1);
  ctx.drawImage(img, -dw / 2 + boxX, -dh / 2 + boxY, dw, dh);
  ctx.restore();
}

/** Does this livery (a player's own design) carry sponsors or custom Nano Banana decals? Then its sheet has to be sharp. */
export const hasSponsors = (liv) =>
  Object.keys(sponsorsOf(liv?.recipe)).length
  + Object.keys(marksOf(liv?.recipe)).length
  + Object.keys(decalsOf(liv?.recipe)).length > 0;

/** The team's own sheet, if its livery has a whole one (lettering all over the car). */
export const teamSheetOf = (design) => (SHEETS[design]?.frontPlate ? SHEETS[design] : null);
/** Does the livery have any artwork of its own? Then its sheet has to be sharp. */
export const hasArtwork = (design) => Boolean(SHEETS[design]);

/**
 * Draws a car's whole sheet. `plain(ctx, w, h, paint)` draws the race number (or roundel) about the middle of a
 * panel, for liveries without a sheet of their own: w and h are its size in the same pixels, paint the colour under it.
 * Optional `onAsyncDraw()` fires when any Nano Banana decal finishes decoding asynchronously and paints onto the canvas.
 */
export function paintDecalSheet(design, liv, scale, plain, onAsyncDraw = null) {
  const c = document.createElement('canvas');
  c.width = Math.round(SHEET_W * scale);
  c.height = Math.round(SHEET_H * scale);
  const ctx = c.getContext('2d');
  ctx.scale(c.width / SHEET_W, c.height / SHEET_H);
  const team = SHEETS[design];
  const at = (name, fn, clearFirst = false) => {
    const [x, y, w, h] = DECAL_SLOTS[name].rect;
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    if (clearFirst) ctx.clearRect(x, y, w, h);
    if (name === 'nose') { ctx.translate(x, y + h); ctx.rotate(-Math.PI / 2); fn(ctx, h, w, liv); }
    else { ctx.translate(x, y); fn(ctx, w, h, liv); }
    ctx.restore();
  };
  if (team) {
    for (const name of Object.keys(DECAL_SLOTS)) if (team[name]) at(name, team[name]);
  }
  // a player's own design: custom Nano Banana decals take priority, then made-up marks, then preset sponsors
  const pale = (hex) => { const n = parseInt(hex.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 > 0.6; };
  const how = liv.recipe?.sponsorInk;
  const ink = how === 'light' ? '#ffffff' : how === 'dark' ? '#12151b' : pale(liv.hexPrimary || '#000000') ? '#12151b' : '#ffffff';
  const decals = decalsOf(liv.recipe);
  const marks = marksOf(liv.recipe);
  for (const [place, m] of Object.entries(marks)) {
    if (!decals[place]) at(place, (g, w, h) => drawMark(g, m, w, h, ink));
  }
  for (const [place, key] of Object.entries(sponsorsOf(liv.recipe))) {
    if (!decals[place] && !marks[place]) at(place, (g, w, h) => SPONSOR_ART[key](g, w, h, ink));
  }
  for (const [place, d] of Object.entries(decals)) {
    const img = getDecalImage(d.img);
    if (!img) continue;
    const targets = place === 'cover'
      ? [['coverL', false], ['coverR', Boolean(d.flipRight)]]
      : [[place, false]];
    const drawAll = (clearFirst) => {
      for (const [slotName, flip] of targets) {
        if (!DECAL_SLOTS[slotName]) continue;
        at(slotName, (g, w, h) => drawDecalImage(g, img, w, h, { flip, nose: slotName === 'nose' }), clearFirst);
      }
    };
    if (img.complete && img.naturalWidth > 0) {
      drawAll(false);
    } else {
      img.addEventListener('load', () => {
        drawAll(true);
        onAsyncDraw?.();
      }, { once: true });
    }
  }
  if (!team || !team.frontPlate) {
    // [panel, centre across and down, size]: the same places and sizes as before the sheet existed
    for (const [name, fx, fy, pw, ph] of [['coverL', 0.384, 0.453, 316, 179], ['coverR', 0.616, 0.453, 316, 179], ['frontPlate', 0.52, 0.235, 307, 180], ['rearPlate', 0.49, 0.5, 186, 116]]) {
      if (team?.[name]) continue;
      if (decals.cover && (name === 'coverL' || name === 'coverR')) continue;
      at(name, (g, w, h) => { g.translate(w * fx, h * Math.max(fy, ph / 2 / h)); plain(g, pw, ph, name.startsWith('cover') ? liv.hexPrimary : liv.hexWing || liv.hexPrimary, name); });
    }
  }
  return c;
}
