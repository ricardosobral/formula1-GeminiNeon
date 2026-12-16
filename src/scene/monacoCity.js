// Building kit for Monaco: facades, trackside boards, street paint and trees.
//
// Every building is put together floor by floor at true scale from one picture of facade "strips", so windows are never
// stretched, and all buildings share one material. They are merged into a few large pieces: many triangles, few draw calls.
import * as THREE from 'three';

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Facade strips. Each row is one storey, 32 m long, and repeats sideways.
// ---------------------------------------------------------------------------------------------------------------------
const ATLAS = 2048;
const ROWS = 12;
const ROW_H = Math.floor(ATLAS / ROWS); // 170 px = one storey
const STRIP_M = 32; // metres of wall in one strip
const ROW = {
  shutters: 0, // windows with louvred shutters
  frenchDoors: 1, // tall doors with iron balconies
  grand: 2, // arched hotel windows between pilasters
  mansard: 3, // slate roof storey with dormers
  loggia: 4, // full-width glass behind a balcony
  punched: 5, // plain modern windows
  glass: 6, // glazed office front
  shops: 7,
  stone: 8, // rough stone base with garage arches
  side: 9, // plain side wall, few windows
  tiles: 10, // clay roof tiles
  plain: 11, // plaster: balconies, cornices, flat roofs
};

function paintFacades() {
  const c = document.createElement('canvas');
  c.width = ATLAS;
  c.height = ATLAS;
  const g = c.getContext('2d');
  const rng = mulberry32(19290414);
  const rect = (x, y, w, h, col) => { g.fillStyle = col; g.fillRect(x, y, w, h); };

  /** A window pane: sky reflected at the top, dark room below, sometimes a curtain, blind or lamp. */
  const pane = (x, y, w, h) => {
    const gr = g.createLinearGradient(0, y, 0, y + h);
    const k = rng();
    gr.addColorStop(0, k > 0.5 ? '#8ea9bd' : '#5d7688');
    gr.addColorStop(0.35, '#34434f');
    gr.addColorStop(1, '#1b242c');
    g.fillStyle = gr;
    g.fillRect(x, y, w, h);
    const r = rng();
    if (r < 0.3) { // curtains drawn to the sides
      rect(x, y, w * 0.2, h, 'rgba(232,224,208,0.72)');
      rect(x + w * 0.8, y, w * 0.2, h, 'rgba(232,224,208,0.72)');
    } else if (r < 0.5) { // blind part of the way down
      rect(x, y, w, h * (0.2 + rng() * 0.5), 'rgba(222,216,202,0.85)');
    } else if (r < 0.56) {
      rect(x, y + h * 0.3, w, h * 0.7, 'rgba(255,214,140,0.42)');
    }
  };
  const row = (r, base, grain, fn) => {
    const y = r * ROW_H;
    g.save();
    g.beginPath(); g.rect(0, y, ATLAS, ROW_H); g.clip();
    rect(0, y, ATLAS, ROW_H, base);
    for (let i = 0; i < grain; i++) { // weathering
      rect(rng() * ATLAS, y + rng() * ROW_H, 10 + rng() * 90, 2 + rng() * 14, rng() > 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(92,78,58,0.055)');
    }
    fn(y);
    g.restore();
  };
  const bays = (n, fn) => { const w = ATLAS / n; for (let i = 0; i < n; i++) fn(i * w, w, i); };

  // Old town: shuttered windows, one every 2.7 m
  const shutter = (x, y, w, h, col) => {
    rect(x, y, w, h, col);
    for (let k = y + 5; k < y + h - 4; k += 5) rect(x + 3, k, w - 6, 1.6, 'rgba(0,0,0,0.26)');
    rect(x, y, 1.5, h, 'rgba(255,255,255,0.25)');
  };
  row(ROW.shutters, '#f1ece2', 420, (y) => bays(12, (x, w, i) => {
    const ww = 58, wh = 104, wx = x + w / 2 - ww / 2, wy = y + 30;
    rect(wx - 8, wy - 9, ww + 16, wh + 16, '#fbf8f1');
    rect(wx - 12, wy - 15, ww + 24, 6, '#fffdf8');
    rect(wx - 12, wy - 9, ww + 24, 3, 'rgba(60,50,36,0.35)');
    pane(wx, wy, ww, wh);
    rect(wx + ww / 2 - 2, wy, 4, wh, '#f2eee5');
    rect(wx, wy + wh * 0.32, ww, 3, '#f2eee5');
    const col = i % 5 === 3 ? '#8a9a94' : '#7f9388';
    if (i % 7 === 2) { shutter(wx, wy, ww / 2, wh, col); shutter(wx + ww / 2, wy, ww / 2, wh, col); } // closed
    else { shutter(wx - 34, wy, 29, wh, col); shutter(wx + ww + 5, wy, 29, wh, col); }
    rect(wx - 12, wy + wh + 5, ww + 24, 6, '#fffdf8');
    rect(wx - 12, wy + wh + 11, ww + 24, 4, 'rgba(60,50,36,0.3)');
  }));

  // First floor: French doors with iron balconies
  row(ROW.frenchDoors, '#f1ece2', 420, (y) => bays(12, (x, w) => {
    const ww = 64, wh = 134, wx = x + w / 2 - ww / 2, wy = y + 28;
    rect(wx - 10, wy - 8, ww + 20, wh + 20, '#fbf8f1');
    g.fillStyle = '#fffdf8';
    g.beginPath(); g.moveTo(wx - 16, wy - 8); g.lineTo(wx + ww / 2, wy - 26); g.lineTo(wx + ww + 16, wy - 8); g.fill();
    rect(wx - 16, wy - 8, ww + 32, 3, 'rgba(60,50,36,0.4)');
    pane(wx, wy, ww, wh);
    rect(wx + ww / 2 - 2, wy, 4, wh, '#f2eee5');
    rect(wx, wy + wh * 0.28, ww, 3, '#f2eee5');
    const by = y + ROW_H - 56;
    for (let k = wx - 26; k <= wx + ww + 26; k += 7) rect(k, by, 2, 50, '#20252b');
    rect(wx - 28, by - 2, ww + 56, 4, '#20252b');
    rect(wx - 28, by + 24, ww + 56, 2, '#20252b');
    rect(wx - 32, y + ROW_H - 8, ww + 64, 8, '#fffdf8');
  }));

  // Grand hotel: tall arched windows between pilasters
  row(ROW.grand, '#f5eddb', 380, (y) => bays(10, (x, w) => {
    rect(x + 4, y, 24, ROW_H, '#fffaf0');
    rect(x + 27, y, 3, ROW_H, 'rgba(90,72,44,0.3)');
    rect(x + 0, y + 6, 32, 10, '#fffdf6');
    const ww = 84, wx = x + w / 2 + 16 - ww / 2, wy = y + 58, r = ww / 2;
    g.fillStyle = '#fffaf0';
    g.beginPath(); g.arc(wx + r, wy, r + 10, Math.PI, 0); g.lineTo(wx + ww + 10, y + ROW_H - 10); g.lineTo(wx - 10, y + ROW_H - 10); g.fill();
    g.save();
    g.beginPath(); g.arc(wx + r, wy, r, Math.PI, 0); g.lineTo(wx + ww, y + ROW_H - 16); g.lineTo(wx, y + ROW_H - 16); g.clip();
    pane(wx, wy - r, ww, ROW_H);
    g.restore();
    rect(wx + r - 2, wy - r, 4, ROW_H - 58 + r - 16, '#f6efdf');
    rect(wx, wy, ww, 4, '#f6efdf');
    for (let k = wx; k <= wx + ww; k += 12) { rect(k, y + ROW_H - 44, 5, 30, '#fffaf0'); }
    rect(wx - 4, y + ROW_H - 46, ww + 8, 5, '#fffaf0');
    rect(wx + r - 9, wy - r - 18, 18, 20, '#e4d3a8');
  }));

  // Slate roof storey with dormer windows
  row(ROW.mansard, '#6d7783', 0, (y) => {
    for (let ty = 0; ty < ROW_H; ty += 12) {
      for (let x = (ty / 12 % 2) * 12; x < ATLAS; x += 24) {
        const s = 100 + rng() * 26;
        rect(x, y + ty, 23, 11, `rgb(${s},${s + 9},${s + 20})`);
      }
    }
    bays(10, (x, w) => {
      const ww = 52, wx = x + w / 2 - ww / 2, wy = y + 48;
      rect(wx - 12, wy - 10, ww + 24, 118, '#f7f2e6');
      g.fillStyle = '#f7f2e6';
      g.beginPath(); g.arc(wx + ww / 2, wy - 8, ww / 2 + 12, Math.PI, 0); g.fill();
      pane(wx, wy, ww, 96);
      rect(wx + ww / 2 - 2, wy, 4, 96, '#f2eee5');
    });
    rect(0, y + ROW_H - 9, ATLAS, 9, '#e9e2d2');
  });

  // Modern flats: sliding glass along the whole floor, split by white walls
  row(ROW.loggia, '#f4f2ec', 160, (y) => bays(8, (x, w, i) => {
    const gx = x + 14, gw = w - 28;
    const n = 4;
    for (let k = 0; k < n; k++) pane(gx + (k * gw) / n + 2, y + 26, gw / n - 4, ROW_H - 30);
    if (i % 3 === 1) rect(gx, y + 26, gw * 0.5, ROW_H - 30, 'rgba(238,232,220,0.9)'); // solid part of the wall
    rect(gx, y + 26, gw, 5, 'rgba(20,24,30,0.55)');
    if (rng() < 0.4) rect(gx + 20 + rng() * 90, y + ROW_H - 42, 46, 38, rng() < 0.5 ? '#7a8f62' : '#b98d5e'); // plants, furniture
  }));

  // Seventies block: plain windows with a slab between floors
  row(ROW.punched, '#ece5d6', 300, (y) => {
    bays(9, (x, w) => {
      const ww = 138, wh = 84, wx = x + w / 2 - ww / 2, wy = y + 46;
      rect(wx - 5, wy - 5, ww + 10, wh + 10, '#d8cfbd');
      pane(wx, wy, ww / 2 - 2, wh);
      pane(wx + ww / 2 + 2, wy, ww / 2 - 2, wh);
      rect(wx - 8, wy + wh + 4, ww + 16, 6, '#fbf8f0');
    });
    rect(0, y, ATLAS, 12, '#faf6ec');
    rect(0, y + 12, ATLAS, 4, 'rgba(60,52,40,0.3)');
  });

  row(ROW.glass, '#dfe4e6', 60, (y) => {
    bays(20, (x, w) => { pane(x + 3, y + 30, w - 6, ROW_H - 34); });
    rect(0, y, ATLAS, 28, '#eef0ee');
    rect(0, y + 28, ATLAS, 4, 'rgba(30,36,44,0.5)');
  });

  // Street level: shop windows between stone piers
  const signs = ['BOULANGERIE', 'CAFÉ DE PARIS', 'PHARMACIE', 'JOAILLERIE', 'TABAC', 'HÔTEL', 'GALERIE', 'BRASSERIE'];
  row(ROW.shops, '#e7dfcf', 200, (y) => bays(8, (x, w, i) => {
    const gx = x + 24, gw = w - 48;
    rect(gx - 5, y + 18, gw + 10, ROW_H - 18, '#3a3f46');
    rect(gx, y + 22, gw, 26, ['#1c3b34', '#5d1f27', '#1f2f4d', '#2b2b2e'][i % 4]);
    g.fillStyle = '#f2dfae';
    g.font = '600 18px Georgia, serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(signs[i], gx + gw / 2, y + 36);
    const gr = g.createLinearGradient(0, y + 52, 0, y + ROW_H);
    gr.addColorStop(0, '#6f7f88'); gr.addColorStop(0.4, '#3d474f'); gr.addColorStop(1, '#2a3036');
    g.fillStyle = gr;
    g.fillRect(gx, y + 52, gw, ROW_H - 60);
    rect(gx + 10, y + 70, gw * 0.55, 72, 'rgba(255,220,160,0.45)');
    rect(gx + gw * 0.66, y + 52, 5, ROW_H - 52, '#23272c');
    rect(gx, y + ROW_H - 12, gw, 12, '#8d867a');
  }));

  // Rough stone base with the odd garage arch
  row(ROW.stone, '#cbbfa8', 0, (y) => {
    for (let ty = 0, r = 0; ty < ROW_H; ty += 28, r++) {
      for (let x = -(r % 2) * 34; x < ATLAS; x += 68) {
        const s = 190 + rng() * 34;
        rect(x + 1, y + ty + 1, 66, 26, `rgb(${s | 0},${(s - 11) | 0},${(s - 33) | 0})`);
        rect(x + 1, y + ty + 24, 66, 3, 'rgba(70,56,36,0.28)');
      }
    }
    bays(6, (x, w, i) => {
      if (i % 2) return;
      const r = 46, cx = x + w / 2;
      g.fillStyle = '#e6dcc6';
      g.beginPath(); g.arc(cx, y + 78, r + 12, Math.PI, 0); g.lineTo(cx + r + 12, y + ROW_H); g.lineTo(cx - r - 12, y + ROW_H); g.fill();
      g.fillStyle = i % 4 ? '#3c4a44' : '#33383f';
      g.beginPath(); g.arc(cx, y + 78, r, Math.PI, 0); g.lineTo(cx + r, y + ROW_H); g.lineTo(cx - r, y + ROW_H); g.fill();
      for (let k = y + 60; k < y + ROW_H; k += 14) rect(cx - r, k, r * 2, 2, 'rgba(255,255,255,0.1)');
    });
  });

  row(ROW.side, '#eee8dc', 520, (y) => {
    bays(6, (x, w, i) => {
      if (i % 3 === 2) return;
      const wx = x + w * 0.5 - 22;
      rect(wx - 5, y + 48, 54, 82, '#fbf8f1');
      pane(wx, y + 52, 44, 74);
    });
    for (let i = 0; i < 9; i++) rect(rng() * ATLAS, y, 3, ROW_H, 'rgba(90,76,56,0.16)'); // drainpipes
  });

  row(ROW.tiles, '#b06a4a', 0, (y) => {
    for (let ty = 0; ty < ROW_H; ty += 17) {
      for (let x = 0; x < ATLAS; x += 16) {
        const s = rng();
        rect(x, y + ty, 15, 17, `rgb(${(168 + s * 44) | 0},${(94 + s * 32) | 0},${(64 + s * 26) | 0})`);
        rect(x + 11, y + ty, 4, 17, 'rgba(60,22,10,0.28)');
      }
      rect(0, y + ty + 14, ATLAS, 3, 'rgba(60,22,10,0.34)');
    }
  });

  row(ROW.plain, '#f3efe6', 700, () => {});

  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 8;
  return t;
}

/** Iron railing: upright bars with a rail above and below, see-through between. */
function paintRailing() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#23282e';
  for (let x = 0; x < 128; x += 16) g.fillRect(x, 0, 7, 64);
  g.fillRect(0, 0, 128, 9);
  g.fillRect(0, 54, 128, 10);
  g.fillRect(0, 28, 128, 4);
  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

// ---------------------------------------------------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------------------------------------------------
class Sheet {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; }

  /** Four corners in order round the edge; `n` is the way the face looks; uv and shade are per corner. */
  quad(a, b, c, d, n, uv, col, sh) {
    const k = this.p.length / 3;
    this.p.push(...a, ...b, ...c, ...d);
    for (let q = 0; q < 4; q++) {
      this.n.push(n[0], n[1], n[2]);
      this.c.push(col.r * sh[q], col.g * sh[q], col.b * sh[q]);
    }
    this.u.push(...uv);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    const face = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
    if (face >= 0) this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
    else this.i.push(k, k + 2, k + 1, k, k + 3, k + 2);
  }

  mesh(mat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    return new THREE.Mesh(g, mat);
  }
}

const FLAT = [1, 1, 1, 1];
const WHITE = new THREE.Color(0xffffff);
const AWNINGS = [0xb3262e, 0xf1e7d0, 0x1f5a44, 0x27406e, 0xd8a13a].map((h) => new THREE.Color(h));
const CREAMS = [0xfff3dd, 0xffe4b5, 0xf8cf98, 0xf2b98c, 0xfff8ea, 0xf0c4ae, 0xf2ead8, 0xfbdca0].map((h) => new THREE.Color(h));
const PALES = [0xffffff, 0xfbf6ec, 0xf3ede2, 0xeef1f2, 0xf8ecd9].map((h) => new THREE.Color(h));

export class MonacoCity {
  constructor(seed = 2026) {
    this.tiles = new Map();
    this.rng = mulberry32(seed);
    this.count = 0;
  }

  _sheets(x, z) {
    const key = `${Math.floor(x / 300)},${Math.floor(z / 300)}`;
    let t = this.tiles.get(key);
    if (!t) this.tiles.set(key, (t = { wall: new Sheet(), rail: new Sheet() }));
    return t;
  }

  /**
   * One building. (nx,nz) is the way the front looks, w the length along the street, d the depth.
   * y0 = foot of the walls (may be down a slope), street = pavement height.
   * style: 'belle' | 'grand' | 'modern' | 'block' | 'office'. detail: 0 far, 1 balconies and cornices, 2 also shops.
   */
  building(o) {
    const { x, z, w, d, street, floors, style, detail = 0 } = o;
    const len = Math.hypot(o.nx, o.nz) || 1;
    const nx = o.nx / len, nz = o.nz / len; // front
    const tx = -nz, tz = nx; // along the street
    const y0 = Math.min(o.y0 ?? street, street);
    const R = this.rng;
    const { wall, rail } = this._sheets(x, z);
    const pal = style === 'belle' ? CREAMS : PALES;
    const tint = o.tint || (style === 'grand' ? CREAMS[(R() * 2) | 0] : pal[(R() * pal.length) | 0]);
    const uOff = Math.floor(R() * 12) / 12;
    this.count++;

    const at = (a, f, y) => [x + tx * a + nx * f, y, z + tz * a + nz * f]; // a: along, f: towards the front
    const N = [[nx, 0, nz], [-nx, 0, -nz], [tx, 0, tz], [-tx, 0, -tz]];
    const strip = (row, u0, u1, v0 = 0, v1 = 1) => {
      const a = (row * ROW_H + 2 + v0 * (ROW_H - 4)) / ATLAS, b = (row * ROW_H + 2 + v1 * (ROW_H - 4)) / ATLAS;
      return [u0, b, u1, b, u1, a, u0, a]; // bottom-left, bottom-right, top-right, top-left
    };
    /** The four walls of one storey, set in by `inset`. */
    const storey = (yb, yt, rowFront, rowSide, shTop, shBot, inset = 0) => {
      const hw = w / 2 - inset, hd = d / 2 - inset;
      const c = [[-hw, hd], [hw, hd], [hw, -hd], [-hw, -hd]];
      const faces = [[0, 1, 0, rowFront], [1, 2, 2, rowSide], [2, 3, 1, rowSide === rowFront ? rowFront : ROW.side], [3, 0, 3, rowSide]];
      for (const [i, j, ni, row] of faces) {
        const run = (ni < 2 ? hw : hd) * 2 / STRIP_M;
        // Seen from outside, text and shutters must read left to right
        wall.quad(at(...c[j], yb), at(...c[i], yb), at(...c[i], yt), at(...c[j], yt), N[ni],
          strip(ni === 1 && rowSide !== ROW.shops ? rowSide : row, uOff, uOff + run), tint, [shBot, shBot, shTop, shTop]);
      }
    };
    /** A slab or beam: front, both ends, top and underside. */
    const slab = (a0, a1, f0, f1, yb, yt, col = WHITE, row = ROW.plain, under = 0.45) => {
      const u = strip(row, 0, (a1 - a0) / STRIP_M, 0.1, 0.25);
      wall.quad(at(a0, f1, yb), at(a1, f1, yb), at(a1, f1, yt), at(a0, f1, yt), N[0], u, col, FLAT);
      wall.quad(at(a0, f0, yt), at(a1, f0, yt), at(a1, f1, yt), at(a0, f1, yt), [0, 1, 0], u, col, FLAT);
      wall.quad(at(a0, f0, yb), at(a1, f0, yb), at(a1, f1, yb), at(a0, f1, yb), [0, -1, 0], u, col, [under, under, under, under]);
      wall.quad(at(a1, f0, yb), at(a1, f1, yb), at(a1, f1, yt), at(a1, f0, yt), N[2], u, col, FLAT);
      wall.quad(at(a0, f0, yb), at(a0, f1, yb), at(a0, f1, yt), at(a0, f0, yt), N[3], u, col, FLAT);
    };
    const railing = (a0, a1, f0, f1, y, h, col) => {
      const run = (p, q, n) => {
        const l = Math.hypot(q[0] - p[0], q[2] - p[2]) / 1.6;
        rail.quad(p, q, [q[0], y + h, q[2]], [p[0], y + h, p[2]], n, [0, 1, l, 1, l, 0, 0, 0], col, FLAT);
      };
      run(at(a0, f1, y), at(a1, f1, y), N[0]);
      run(at(a1, f0, y), at(a1, f1, y), N[2]);
      run(at(a0, f0, y), at(a0, f1, y), N[3]);
    };

    const old = style === 'belle' || style === 'grand';
    const fh = style === 'grand' ? 4.3 : old ? 3.5 : 3.1;
    const groundH = old ? 4.3 : 3.9;

    // Below the pavement, where the ground falls away
    const under = style === 'belle' ? ROW.shutters : style === 'grand' ? ROW.grand : style === 'office' ? ROW.glass : ROW.punched;
    for (let y = street; y > y0 + 0.05; y -= 3.4) {
      const last = y - 3.4 <= y0 + 2;
      storey(Math.max(y - 3.4, y0), y, last ? ROW.stone : under, last ? ROW.stone : under, 0.92, 0.84);
    }

    // Street level
    let y = street;
    const shops = detail >= 2 && o.shops !== false;
    const plainGround = old ? ROW.stone : ROW.side;
    const slope = street - y0 > 6; // the other sides look out over lower ground here: no shop windows up there
    storey(y, y + groundH, shops ? ROW.shops : plainGround, slope ? under : shops ? ROW.shops : plainGround, 0.94, slope ? 0.9 : 0.7);
    if (shops) {
      for (let a = -w / 2 + 2; a + 3 < w / 2; a += 4) {
        if (R() < 0.35) continue;
        const col = AWNINGS[(R() * AWNINGS.length) | 0], f = d / 2;
        const u = strip(ROW.plain, 0, 0.1, 0.1, 0.25);
        wall.quad(at(a, f + 1.25, y + 2.55), at(a + 3, f + 1.25, y + 2.55), at(a + 3, f + 0.02, y + 3.25), at(a, f + 0.02, y + 3.25), [nx * 0.5, 0.86, nz * 0.5], u, col, FLAT);
        wall.quad(at(a, f + 1.25, y + 2.3), at(a + 3, f + 1.25, y + 2.3), at(a + 3, f + 1.25, y + 2.55), at(a, f + 1.25, y + 2.55), N[0], u, col, [0.8, 0.8, 0.95, 0.95]);
      }
    }
    y += groundH;
    if (detail && old) slab(-w / 2 - 0.2, w / 2 + 0.2, d / 2 - 0.1, d / 2 + 0.35, y - 0.3, y);

    const tower = style === 'modern' || style === 'block';
    const depthOut = 1.35;
    const glassRail = style === 'modern' && R() < 0.4;
    const split = R() < 0.35; // balconies only on part of the front
    for (let f = 1; f < floors; f++) {
      let front, side;
      const last = f === floors - 1;
      if (style === 'belle') {
        front = f === 1 || (last && floors > 4) ? ROW.frenchDoors : ROW.shutters;
        side = ROW.shutters;
      } else if (style === 'grand') {
        front = side = last ? ROW.shutters : ROW.grand;
      } else if (style === 'modern') {
        front = ROW.loggia; side = detail ? ROW.punched : ROW.loggia;
      } else if (style === 'block') {
        front = side = ROW.punched;
      } else front = side = ROW.glass;
      // The balcony above throws shade over the top of each storey
      storey(y, y + fh, front, side, style === 'modern' ? 0.5 : 0.9, style === 'modern' ? 0.86 : 1);
      if (detail) {
        if (style === 'modern') {
          const a0 = split ? -w / 2 + w * 0.28 : -w / 2;
          slab(a0, w / 2, d / 2 - 0.05, d / 2 + depthOut, y - 0.2, y + 0.04);
          if (glassRail) railing(a0, w / 2, d / 2, d / 2 + depthOut, y + 0.04, 0.95, WHITE);
          else slab(a0, w / 2, d / 2 + depthOut - 0.1, d / 2 + depthOut, y, y + 0.86, WHITE, ROW.plain, 0.7);
          for (let a = a0; a <= w / 2 + 0.01; a += (w / 2 - a0) / Math.max(1, Math.round((w / 2 - a0) / 8))) {
            for (const s of [-1, 1]) {
              const p = a + s * 0.09;
              wall.quad(at(p, d / 2, y), at(p, d / 2 + depthOut - 0.06, y), at(p, d / 2 + depthOut - 0.06, y + fh), at(p, d / 2, y + fh),
                s > 0 ? N[2] : N[3], strip(ROW.plain, 0, 0.04, 0.1, 0.25), WHITE, [0.9, 1, 0.8, 0.6]);
            }
          }
        } else if (old && (front === ROW.frenchDoors || (style === 'grand' && f % 2 === 1))) {
          slab(-w / 2 + 0.5, w / 2 - 0.5, d / 2 - 0.05, d / 2 + 0.85, y - 0.22, y);
          railing(-w / 2 + 0.5, w / 2 - 0.5, d / 2, d / 2 + 0.82, y, 1.0, WHITE);
        } else if (old) {
          slab(-w / 2, w / 2, d / 2 - 0.05, d / 2 + 0.14, y - 0.14, y);
        } else {
          slab(-w / 2 - 0.1, w / 2 + 0.1, d / 2 - 0.05, d / 2 + 0.3, y - 0.18, y + 0.04);
        }
      }
      y += fh;
    }

    // Roof
    const roofPlane = (yy, inset, row, sh = 1) => {
      const hw = w / 2 - inset, hd = d / 2 - inset;
      wall.quad(at(-hw, hd, yy), at(hw, hd, yy), at(hw, -hd, yy), at(-hw, -hd, yy), [0, 1, 0],
        strip(row, 0, (hw * 2) / STRIP_M, 0.1, 0.9), WHITE, [sh, sh, sh, sh]);
    };
    const roof = o.roof || (style === 'belle' ? (R() < 0.62 ? 'tiles' : 'mansard') : style === 'grand' ? 'mansard' : 'flat');
    if (roof === 'tiles') {
      const e = detail ? 0.55 : 0.2;
      if (detail) slab(-w / 2 - e, w / 2 + e, -d / 2 - e, d / 2 + e, y - 0.28, y);
      const rise = Math.min(w, d) * 0.2, hw = w / 2 + e, hd = d / 2 + e;
      const ridge = Math.max(0, Math.abs(w - d) / 2);
      const ra = w >= d ? ridge : 0, rf = w >= d ? 0 : ridge;
      const top = y + rise;
      const uv = (l) => strip(ROW.tiles, 0, l / 16, 0, 1);
      const nrm = (a, b, up) => { const l = Math.hypot(a, b, up); return [(tx * a + nx * b) / l, up / l, (tz * a + nz * b) / l]; };
      wall.quad(at(-hw, hd, y), at(hw, hd, y), at(ra, rf, top), at(-ra, rf, top), nrm(0, rise, hd - rf), uv(w), WHITE, FLAT);
      wall.quad(at(hw, -hd, y), at(-hw, -hd, y), at(-ra, -rf, top), at(ra, -rf, top), nrm(0, -rise, hd - rf), uv(w), WHITE, FLAT);
      wall.quad(at(hw, hd, y), at(hw, -hd, y), at(ra, -rf, top), at(ra, rf, top), nrm(rise, 0, hw - ra), uv(d), WHITE, FLAT);
      wall.quad(at(-hw, -hd, y), at(-hw, hd, y), at(-ra, rf, top), at(-ra, -rf, top), nrm(-rise, 0, hw - ra), uv(d), WHITE, FLAT);
    } else if (roof === 'mansard') {
      if (detail) slab(-w / 2 - 0.5, w / 2 + 0.5, -d / 2 - 0.5, d / 2 + 0.5, y - 0.32, y);
      const i = 1.3, top = y + 3.3;
      const c = [[-w / 2, d / 2], [w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2]];
      const k = [[-w / 2 + i, d / 2 - i], [w / 2 - i, d / 2 - i], [w / 2 - i, -d / 2 + i], [-w / 2 + i, -d / 2 + i]];
      [[0, 1, 0, w], [1, 2, 2, d], [2, 3, 1, w], [3, 0, 3, d]].forEach(([a, b, ni, l]) => {
        const n = N[ni];
        wall.quad(at(...c[b], y), at(...c[a], y), at(...k[a], top), at(...k[b], top), [n[0] * 0.93, 0.37, n[2] * 0.93], strip(ROW.mansard, uOff, uOff + l / STRIP_M), WHITE, FLAT);
      });
      roofPlane(top, i, ROW.plain, 0.72);
    } else {
      // Parapet, flat roof, and a set-back penthouse or plant room
      storey(y, y + 0.9, ROW.plain, ROW.plain, 1, 1);
      roofPlane(y + 0.5, 0, ROW.plain, 0.8);
      if (detail) slab(-w / 2 - 0.12, w / 2 + 0.12, d / 2 - 0.2, d / 2 + 0.15, y + 0.9, y + 1.02);
      const inset = Math.min(w, d) * (0.16 + R() * 0.14);
      if (tower && floors > 3) {
        storey(y + 0.5, y + 3.7, style === 'modern' ? ROW.loggia : ROW.side, ROW.side, 0.8, 1, inset);
        roofPlane(y + 3.72, inset - 0.5, ROW.plain, 0.95);
      }
    }
    return y;
  }

  /** Straight stone balustrade or low wall along two points, with its back visible too. */
  lowWall(ax, az, bx, bz, ya, yb, h, rowName = 'plain', thick = 0.3) {
    const l = Math.hypot(bx - ax, bz - az) || 1;
    const nx = -(bz - az) / l, nz = (bx - ax) / l;
    const { wall } = this._sheets(ax, az);
    const row = ROW[rowName];
    const a = (row * ROW_H + 3) / ATLAS, b = ((row + 1) * ROW_H - 3) / ATLAS;
    const uv = [0, b, l / STRIP_M, b, l / STRIP_M, a, 0, a];
    for (const s of [-1, 1]) {
      const ox = nx * s * thick / 2, oz = nz * s * thick / 2;
      wall.quad([ax + ox, ya, az + oz], [bx + ox, yb, bz + oz], [bx + ox, yb + h, bz + oz], [ax + ox, ya + h, az + oz],
        [nx * s, 0, nz * s], uv, WHITE, [0.75, 0.75, 1, 1]);
    }
    const ox = nx * thick / 2, oz = nz * thick / 2;
    wall.quad([ax - ox, ya + h, az - oz], [bx - ox, yb + h, bz - oz], [bx + ox, yb + h, bz + oz], [ax + ox, ya + h, az + oz], [0, 1, 0], uv, WHITE, FLAT);
  }

  addTo(world) {
    const wallMat = new THREE.MeshStandardMaterial({ map: paintFacades(), vertexColors: true, roughness: 0.82, metalness: 0.0, envMapIntensity: 1.15 });
    const railMat = new THREE.MeshStandardMaterial({ map: paintRailing(), vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.3 });
    for (const t of this.tiles.values()) {
      if (t.wall.i.length) { const m = t.wall.mesh(wallMat); m.receiveShadow = true; world.add(m); }
      if (t.rail.i.length) world.add(t.rail.mesh(railMat));
    }
    this.tiles.clear();
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Trackside boards: each stretch of the lap has its own colour, as on the real street circuit
// ---------------------------------------------------------------------------------------------------------------------
const BOARD_ROWS = 16;
const BOARD_M = 22; // metres of barrier in one strip
const BOARDS = {
  steel: null,
  vuitton: { bg: '#131a3d', items: [['LOUIS VUITTON', '#f4ecd8', '700 62px Futura, "Century Gothic", Avenir, sans-serif']] },
  heuer: { bg: '#15171b', items: [['TAG HEUER', '#f5f6f7', '800 66px Avenir, Helvetica, sans-serif'], ['MONACO', '#59c15b', 'italic 700 58px Georgia, serif']] },
  sales: { bg: '#17305f', items: [['salesforce', '#f6f9ff', '700 70px Avenir, Helvetica, sans-serif']] },
  casino: { bg: '#b8242f', items: [['CASINO', '#fdf1ea', '800 72px Avenir, Helvetica, sans-serif', 'MONTE-CARLO']] },
  aramcoG: { bg: '#1e8f4a', alt: '#1480c4', items: [['aramco', '#f4fbff', '700 80px Avenir, Helvetica, sans-serif']] },
  formula: { bg: '#17181a', items: [['Formula 1', '#f5f5f5', '800 60px Avenir, Helvetica, sans-serif'], ['Monaco', '#d7f04a', 'italic 700 70px "Snell Roundhand", "Brush Script MT", cursive']] },
  amex: { bg: '#1a86c8', items: [['AMERICAN EXPRESS', '#f4faff', '900 58px Helvetica, Arial, sans-serif']] },
  lenovo: { bg: '#c8313f', alt: '#5a2f86', items: [['Lenovo', '#ffffff', '700 78px Avenir, Helvetica, sans-serif']] },
  qatar: { bg: '#54212f', items: [['QATAR AIRWAYS', '#f3e9e6', '600 66px Georgia, serif']] },
  beer: { bg: '#1b6b38', alt: '#1b4f9c', items: [['Heineken', '#f7fbf7', '700 72px Georgia, serif'], ['0.0', '#ffffff', '900 88px Helvetica, Arial, sans-serif']] },
  cruise: { bg: '#141c3a', items: [['EXPLORA JOURNEYS', '#eef1f7', '600 60px Georgia, serif']] },
  aws: { bg: '#1c2530', items: [['aws', '#f4f7fa', '800 84px Avenir, Helvetica, sans-serif']] },
  pirelli: { bg: '#f3c51b', items: [['PIRELLI', '#d3202c', '900 86px "Arial Narrow", Helvetica, sans-serif']] },
  tunnelL: { bg: '#d9a92c', items: [] },
};
const BOARD_IDS = Object.keys(BOARDS);

function paintBoards() {
  const W = 2048, H = 2048, h = H / BOARD_ROWS;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  const rng = mulberry32(192911);
  BOARD_IDS.forEach((id, r) => {
    const y = r * h, b = BOARDS[id];
    g.save();
    g.beginPath(); g.rect(0, y, W, h); g.clip();
    if (!b) {
      // Bare three-rail Armco
      for (let k = 0; k < 3; k++) {
        const gr = g.createLinearGradient(0, y + (k * h) / 3, 0, y + ((k + 1) * h) / 3);
        ['#3c434b', '#aab2ba', '#7c858e', '#c3cad0', '#6a727b', '#2b3036'].forEach((col, i) => gr.addColorStop(i / 5, col));
        g.fillStyle = gr;
        g.fillRect(0, y + (k * h) / 3, W, h / 3 + 1);
      }
      for (let x = 0; x < W; x += 186) { g.fillStyle = 'rgba(20,24,30,0.55)'; g.fillRect(x, y, 4, h); }
    } else {
      const n = b.alt ? 4 : 1;
      for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? b.alt : b.bg; g.fillRect((i * W) / n, y, W / n + 1, h); }
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (let i = 0; i < 4 && b.items.length; i++) {
        const [txt, col, font, sub] = b.items[i % b.items.length];
        g.fillStyle = col;
        g.font = font;
        const cx = (i + 0.5) * (W / 4);
        g.fillText(txt, cx, y + h * (sub ? 0.42 : 0.5), W / 4 - 34);
        if (sub) { g.font = '700 25px Avenir, Helvetica, sans-serif'; g.fillText(sub, cx, y + h * 0.82, W / 4 - 40); }
      }
      for (let x = 0; x < W; x += 256) { g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(x, y, 2, h); }
      g.fillStyle = 'rgba(255,255,255,0.14)';
      g.fillRect(0, y, W, 5);
    }
    // Scuffs and road dirt along the bottom
    for (let i = 0; i < 26; i++) {
      g.fillStyle = `rgba(16,17,20,${(0.05 + rng() * 0.16).toFixed(2)})`;
      g.fillRect(rng() * W, y + h * (0.55 + rng() * 0.35), 30 + rng() * 170, 2 + rng() * 8);
    }
    const dirt = g.createLinearGradient(0, y + h * 0.7, 0, y + h);
    dirt.addColorStop(0, 'rgba(30,28,26,0)');
    dirt.addColorStop(1, 'rgba(30,28,26,0.5)');
    g.fillStyle = dirt;
    g.fillRect(0, y + h * 0.7, W, h * 0.3);
    g.restore();
  });
  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 8;
  return t;
}

// [from, to, left board, right board] in metres round the lap
const BOARD_PLAN = [
  [0, 297, 'vuitton', 'vuitton'],
  [297, 517, 'steel', 'heuer'],
  [517, 698, 'heuer', 'heuer'],
  [698, 869, 'sales', 'sales'],
  [869, 988, 'casino', 'casino'],
  [988, 1232, 'aramcoG', 'aramcoG'],
  [1232, 1418, 'formula', 'formula'],
  [1418, 1569, 'amex', 'lenovo'],
  [1569, 1967, 'tunnelL', 'steel'],
  [1967, 2207, 'qatar', 'qatar'],
  [2207, 2361, 'vuitton', 'sales'],
  [2361, 2521, 'formula', 'formula'],
  [2521, 2699, 'beer', 'beer'],
  [2699, 2797, 'cruise', 'cruise'],
  [2797, 2930, 'aws', 'aws'],
  [2930, 3085, 'pirelli', 'pirelli'],
  [3085, 3337, 'vuitton', 'vuitton'],
];

/** Both barriers round the lap, following exactly the same line as before but with the boards above. */
export function buildMonacoBarriers(track, buildBarrierWall, offLeft, offRight, ptLeft, ptRight, height) {
  const mat = new THREE.MeshStandardMaterial({ map: paintBoards(), roughness: 0.55, metalness: 0.08, envMapIntensity: 0.7 });
  const lampLit = mat.clone();
  lampLit.emissive = new THREE.Color(0xffb24a);
  lampLit.emissiveMap = mat.map;
  lampLit.emissiveIntensity = 0.62;
  const out = [];
  for (const [from, to, left, right] of BOARD_PLAN) {
    for (const side of [-1, 1]) {
      const end = to === 3337 ? track.totalLength - 0.01 : to;
      const steps = Math.max(8, Math.round((end - from) / 2.45));
      const geo = buildBarrierWall(track, from, end, steps, side < 0 ? offLeft : offRight, height, false, side < 0 ? ptLeft : ptRight);
      const row = BOARD_IDS.indexOf(side < 0 ? left : right);
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        // buildBarrierWall runs u at 0.11 per metre, and v from 0 at the top to 1 at the foot
        uv.setXY(i, (uv.getX(i) * (side < 0 ? 1 : -1)) / (0.11 * BOARD_M), (row + 0.03 + uv.getY(i) * 0.94) / BOARD_ROWS);
      }
      const m = new THREE.Mesh(geo, right === 'steel' ? lampLit : mat);
      m.receiveShadow = true;
      out.push(m);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Street paint: these are public roads for the rest of the year
// ---------------------------------------------------------------------------------------------------------------------
export function buildMonacoStreetPaint(track) {
  const pos = [], uv = [], idx = [];
  const put = (s, lat) => {
    const p = track.sampleSmoothAtS(((s % track.totalLength) + track.totalLength) % track.totalLength);
    pos.push(p.x + p.rx * lat + p.ux * 0.021, p.y + p.ry * lat + p.uy * 0.021, p.z + p.rz * lat + p.uz * 0.021);
  };
  const band = (s0, s1, latAt, width, shape = null) => {
    const n = Math.max(1, Math.ceil((s1 - s0) / 2));
    const k = pos.length / 3;
    for (let i = 0; i <= n; i++) {
      const s = s0 + ((s1 - s0) * i) / n;
      const c = latAt(s), hw = (shape ? shape(i / n) : 1) * width * 0.5;
      put(s, c - hw); put(s, c + hw);
      uv.push(0, s * 0.21, width * 1.3, s * 0.21);
      if (i < n) { const a = k + i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
  };
  const halfWidth = (s) => track.sampleSmoothAtS(s).hw;
  const dashed = (s0, s1, off, on = 3, gap = 3.4) => {
    for (let s = s0; s < s1; s += on + gap) band(s, Math.min(s1, s + on), (q) => off(q), 0.14);
  };
  const solid = (s0, s1, off) => band(s0, s1, off, 0.14);
  const arrow = (s, lat) => { // straight-ahead arrow
    band(s, s + 2.6, () => lat, 0.18);
    const k = pos.length / 3;
    put(s + 2.6, lat - 0.42); put(s + 2.6, lat + 0.42); put(s + 4.0, lat);
    uv.push(0, 0, 0.5, 0, 0.25, 0.6);
    idx.push(k, k + 1, k + 2);
  };
  const f = (k) => (s) => halfWidth(s) * k;

  dashed(3110, 3330, f(0.34)); solid(20, 190, f(0.3));
  dashed(296, 470, f(0.1)); solid(470, 560, f(0.1)); dashed(560, 705, f(-0.3), 3, 2.2); solid(590, 705, f(0.32));
  dashed(735, 872, f(-0.42), 1.6, 1.6); dashed(760, 872, f(0.5));
  dashed(985, 1118, f(0.02), 3, 2.6); dashed(1000, 1118, f(0.55), 1.6, 2);
  solid(1208, 1256, f(0.12)); solid(1345, 1362, f(-0.15)); solid(1400, 1424, f(0.05));
  dashed(1500, 1900, f(-0.36)); solid(1520, 1985, f(0.26)); dashed(1905, 2075, f(-0.36));
  solid(2005, 2082, f(0.14)); dashed(2215, 2366, f(0.0)); solid(2444, 2520, f(-0.22)); dashed(2444, 2520, f(0.46), 1.6, 1.6);
  dashed(2625, 2694, f(0.1)); dashed(2790, 2905, f(-0.34), 3, 2); dashed(2790, 2905, f(0.4));
  dashed(2990, 3012, f(0.2));
  for (const [s, k] of [[78, -0.35], [381, -0.45], [1014, 0.28], [1030, 0.28], [1058, -0.4], [1530, -0.05], [1605, -0.05], [1711, -0.05], [1818, -0.05], [1927, -0.05], [2242, 0.5], [2825, 0.04]]) {
    arrow(s, halfWidth(s) * k);
  }

  const c = document.createElement('canvas'); // worn paint
  c.width = 64;
  c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(240,241,238,0.86)';
  g.fillRect(0, 0, 64, 256);
  const rng = mulberry32(77);
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 420; i++) { g.fillStyle = `rgba(0,0,0,${0.1 + rng() * 0.5})`; g.fillRect(rng() * 64, rng() * 256, 1 + rng() * 5, 1 + rng() * 8); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    map: t, transparent: true, depthWrite: false, roughness: 0.8, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -6,
  }));
  m.receiveShadow = true;
  m.renderOrder = 2;
  return m;
}

// ---------------------------------------------------------------------------------------------------------------------
// Trees: umbrella pines, round street trees and clipped cypress
// ---------------------------------------------------------------------------------------------------------------------
/** A crown made of small sprays of leaves over a dark heart. Each spray is lit as part of the whole round crown. */
function crown(blobs, seed, sprays) {
  const rng = mulberry32(seed);
  const p = [], n = [], c = [], u = [];
  const v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  for (const [bx, by, bz, rx, ry, rz] of blobs) {
    const g = new THREE.IcosahedronGeometry(0.74, 1);
    const q = g.attributes.position;
    for (let i = 0; i < q.count; i++) {
      v.fromBufferAttribute(q, i);
      p.push(bx + v.x * rx, by + v.y * ry, bz + v.z * rz);
      n.push(v.x, v.y, v.z);
      const s = 0.3 + 0.25 * Math.max(0, v.y);
      c.push(s, s, s);
      u.push(0.02, 0.02); // the solid corner of the leaf picture
    }
    g.dispose();
    for (let i = 0; i < sprays; i++) {
      const t = rng() * Math.PI * 2, y = 1 - 1.75 * rng(), r = Math.sqrt(Math.max(0, 1 - y * y));
      v.set(Math.cos(t) * r, y, Math.sin(t) * r);
      const k = 0.78 + rng() * 0.28, size = (0.34 + rng() * 0.22) * Math.cbrt(rx * ry * rz);
      a.set(rng() - 0.5, rng() - 0.5, rng() - 0.5).cross(v).normalize();
      b.crossVectors(v, a).normalize().addScaledVector(v, (rng() - 0.5) * 0.9).normalize();
      const s = (0.62 + rng() * 0.5) * (0.62 + 0.38 * Math.max(0, y * 0.7 + 0.5));
      const at = (i1, j1) => {
        p.push(bx + v.x * rx * k + (a.x * i1 + b.x * j1) * size, by + v.y * ry * k + (a.y * i1 + b.y * j1) * size, bz + v.z * rz * k + (a.z * i1 + b.z * j1) * size);
        n.push(v.x, v.y + 0.3, v.z);
        c.push(s, s, s);
        u.push(i1 * 0.46 + 0.54, j1 * 0.46 + 0.54);
      };
      for (const [i1, j1] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1], [-1, -1], [1, 1], [1, -1], [-1, -1], [-1, 1], [1, 1]]) at(i1, j1); // both faces
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
  out.normalizeNormals();
  return out;
}

function paintLeaves() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const rng = mulberry32(404);
  for (let i = 0; i < 130; i++) {
    const r = Math.sqrt(rng()) * 54, t = rng() * 6.283, s = 150 + rng() * 105;
    g.fillStyle = `rgb(${s | 0},${s | 0},${(s * 0.9) | 0})`;
    g.beginPath();
    g.ellipse(68 + Math.cos(t) * r, 60 + Math.sin(t) * r, 8, 3.6, rng() * 3.14, 0, 6.283);
    g.fill();
  }
  g.fillStyle = '#ffffff';
  g.fillRect(0, 120, 8, 8);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** spots: { x, y, z, kind: 'pine' | 'round' | 'cypress', size } */
export function buildMonacoTrees(world, spots) {
  const kinds = {
    pine: { trunk: 6.2, crown: crown([[0, 7.3, 0, 3.6, 1.15, 3.4], [1.9, 7.0, 0.8, 2.2, 0.9, 2.1], [-1.7, 7.1, -1.1, 2.3, 0.95, 2.2], [0.3, 7.9, 0.2, 2.2, 0.8, 2.2]], 5, 60), tint: 0x86a35c },
    round: { trunk: 3.6, crown: crown([[0, 5.6, 0, 2.3, 2.2, 2.3], [1.1, 5.0, 0.7, 1.6, 1.5, 1.6], [-1.0, 5.1, -0.8, 1.7, 1.5, 1.6], [0.1, 6.9, 0.1, 1.5, 1.2, 1.5]], 9, 60), tint: 0x93b060 },
    cypress: { trunk: 1.0, crown: crown([[0, 2.6, 0, 0.75, 2.0, 0.75], [0, 5.0, 0, 0.55, 2.2, 0.55]], 13, 70), tint: 0x67854e },
  };
  const leaf = new THREE.MeshStandardMaterial({ map: paintLeaves(), alphaTest: 0.4, vertexColors: true, roughness: 0.95, metalness: 0 });
  const bark = new THREE.MeshStandardMaterial({ color: 0x7a6149, roughness: 0.95 });
  const o = new THREE.Object3D(), col = new THREE.Color();
  const rng = mulberry32(31);
  for (const [kind, k] of Object.entries(kinds)) {
    const list = spots.filter((s) => s.kind === kind);
    if (!list.length) continue;
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.13, 0.22, k.trunk * 1.1, 6).translate(0, k.trunk * 0.55, 0), bark, list.length);
    const crowns = new THREE.InstancedMesh(k.crown, leaf, list.length);
    list.forEach((s, i) => {
      o.position.set(s.x, s.y, s.z);
      o.rotation.set(0, rng() * 6.283, 0);
      o.scale.setScalar(s.size || 1);
      o.updateMatrix();
      trunks.setMatrixAt(i, o.matrix);
      crowns.setMatrixAt(i, o.matrix);
      crowns.setColorAt(i, col.setHex(k.tint).multiplyScalar(0.85 + rng() * 0.35));
    });
    crowns.castShadow = true;
    crowns.receiveShadow = true;
    world.add(trunks, crowns);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// People: orange marshals at their posts, and spectators along the parapets
// ---------------------------------------------------------------------------------------------------------------------
/** spots: { x, y, z, yaw, marshal } */
export function buildMonacoPeople(world, spots) {
  if (!spots.length) return;
  const body = new THREE.CapsuleGeometry(0.2, 0.95, 2, 7).scale(1.15, 1, 0.75).translate(0, 0.78, 0);
  const head = new THREE.SphereGeometry(0.13, 8, 6).translate(0, 1.62, 0);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  const bodies = new THREE.InstancedMesh(body, mat, spots.length);
  const heads = new THREE.InstancedMesh(head, mat, spots.length);
  const o = new THREE.Object3D(), c = new THREE.Color();
  const rng = mulberry32(88);
  const shirts = [0xf2f2ef, 0xc9202b, 0x24406f, 0xf0c23c, 0x2d2f33, 0x9fb9cf, 0xe58a9a, 0xdfd2b8, 0x3e7d5a];
  const skins = [0xe8bd9c, 0xc98f68, 0x8d5a3c, 0xf0cbb0, 0x3a2c25];
  spots.forEach((p, i) => {
    o.position.set(p.x, p.y, p.z);
    o.rotation.set(0, p.yaw + (rng() - 0.5) * 0.8, 0);
    o.scale.setScalar(0.94 + rng() * 0.14);
    o.updateMatrix();
    bodies.setMatrixAt(i, o.matrix);
    heads.setMatrixAt(i, o.matrix);
    bodies.setColorAt(i, c.setHex(p.marshal ? 0xf06418 : shirts[(rng() * shirts.length) | 0]));
    heads.setColorAt(i, c.setHex(p.marshal ? 0xf4f4f2 : skins[(rng() * skins.length) | 0]));
  });
  world.add(bodies, heads);
}
