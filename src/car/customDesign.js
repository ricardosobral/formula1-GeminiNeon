/**
 * A player's own car design.
 *
 * A design is a small RECIPE (plain data, well under a kilobyte): a base colour, a finish and up to six layers
 * chosen from a fixed set of shapes and patterns, plus a helmet. The game paints it with the same code, on the
 * same textures and materials, as the team liveries. So a custom car costs exactly what any other car costs to
 * draw, whatever was asked for, and nothing a player or the Team designer writes can put a picture, a word or a
 * mirror finish on a car: there is no shape for it.
 *
 * This file has no browser or three.js code in it: the server function that talks to the Team designer uses the
 * same checks (`optimiseDesign`).
 */

export const MAX_LAYERS = 6;
export const MAX_SAVED_DESIGNS = 12;
export const DESIGN_LIBRARY_KEY = 'f1_gn_custom_designs_v1';

/** Paint finishes. No metallic or mirror finish: they are hard to read on track (the owner's rule). */
export const FINISHES = {
  gloss: { name: 'Gloss', metalness: 0.0, roughness: 0.19, envMapIntensity: 0.72, flake: 0.012, clearcoat: 0.85, specular: 0.72 },
  satin: { name: 'Satin', metalness: 0.0, roughness: 0.38, envMapIntensity: 0.46, flake: 0.01, clearcoat: 0.30, specular: 0.50 },
  matte: { name: 'Matte', metalness: 0.0, roughness: 0.68, envMapIntensity: 0.20, flake: 0.008, clearcoat: 0.0, specular: 0.30 },
};

/** Where a pattern or a colour fade goes. */
export const AREAS = {
  all: 'Whole car',
  front: 'Nose and cockpit',
  rear: 'Engine cover and tail',
  upper: 'Upper body',
  lower: 'Lower body',
  sidepods: 'Sidepods',
};

/**
 * The layers a design can use. `size` is always 0..1 (how wide, long or large), `area` one of AREAS.
 * Layers are painted in order, later ones over earlier ones.
 */
export const LAYER_TYPES = {
  band: { name: 'Flowing band', uses: ['size', 'line'], help: 'A band from nose to tail. line: low, high or belt.' },
  pinstripe: { name: 'Pinstripe', uses: ['line'], help: 'A fine line from nose to tail. line: low, high or belt.' },
  twotone: { name: 'Two-tone', uses: ['size'], help: 'Everything below a line along the car in this colour. size = how high the line sits.' },
  nose: { name: 'Nose', uses: ['size'], help: 'The nose in this colour. size = how far back it reaches.' },
  tail: { name: 'Tail', uses: ['size'], help: 'The rear in this colour behind a leaning slash. size = how far forward it starts.' },
  spine: { name: 'Centre stripe', uses: ['size'], help: 'A racing stripe along the top centre. size = width.' },
  cover: { name: 'Engine cover', uses: [], help: 'The top of the engine cover in this colour.' },
  pods: { name: 'Sidepod panels', uses: [], help: 'The sidepod flanks in this colour.' },
  fade: { name: 'Colour fade', uses: ['area'], help: 'This colour fading in towards the rear (or towards the nose for area front).' },
  dots: { name: 'Dots', uses: ['size', 'area'], help: 'A field of dots. size = dot size.' },
  hatch: { name: 'Diagonal stripes', uses: ['size', 'area'], help: 'Diagonal stripes. size = stripe width.' },
  checker: { name: 'Chequers', uses: ['size', 'area'], help: 'A chequered field. size = square size.' },
  shards: { name: 'Shards', uses: ['size', 'area'], help: 'Sharp angular splinters. size = splinter size.' },
  stars: { name: 'Stars', uses: ['size', 'area'], help: 'Scattered stars. size = star size.' },
  hoops: { name: 'Hoops', uses: ['size', 'area'], help: 'Rings round the body. size = ring width.' },
};
const LINES = ['low', 'high', 'belt'];

// Sponsors: a fixed list of marks the game draws itself (teamDecals.js), on fixed places of the car.
// Original fictional motorsport brands appear first so custom cars look like authentic F1 machines without trademark issues.
export const SPONSORS = {
  solaris: 'Solaris Cola', veloce: 'Veloce Oil', kronos: 'Kronos', vortex: 'Vortex Energy',
  stratos: 'Stratos Air', aether: 'Aether Tech', kinetik: 'Kinetik', orbital: 'Orbital Pay',
  zentex: 'Zentex', corsa: 'CorsaZero', magna: 'MagnaBank', nordic: 'Nordic Tel',
  gemini: 'Gemini', oracle: 'Oracle', shell: 'Shell', hp: 'HP', mobil: 'Mobil 1', ford: 'Ford',
  revolut: 'Revolut', castrol: 'Castrol', ibm: 'IBM', pirelli: 'Pirelli', visa: 'Visa', att: 'AT&T',
};
export const SPONSOR_PLACES = { pod: 'Sidepod', rear: 'Lower engine cover', cockpit: 'Cockpit side', shoulder: 'Shoulder', fin: 'Engine cover fin' };
/** Places where Nano Banana custom artwork decals can be applied (includes engine cover & nose cone). */
export const DECAL_PLACES = {
  pod: 'Sidepod',
  cover: 'Engine cover',
  rear: 'Lower engine cover',
  cockpit: 'Cockpit side',
  shoulder: 'Shoulder',
  fin: 'Engine cover fin',
  nose: 'Nose cone',
};
export const SPONSOR_INKS = { auto: 'Auto', light: 'White', dark: 'Black' };
/** The places of a design that carry a sponsor: { place: sponsor }. */
export const sponsorsOf = (design) => Object.fromEntries(Object.entries(design?.sponsors || {}).filter(([p, k]) => SPONSOR_PLACES[p] && SPONSORS[k]));

// A made-up sponsor ("mark"): a name in one of a few lettering styles, with an emblem from a fixed list of plain
// shapes. Lettering only: letters, digits and a few signs. A place carries a mark OR a sponsor from the list.
export const MARK_STYLES = { block: 'Block', italic: 'Italic', serif: 'Serif', script: 'Script', stencil: 'Stencil', rounded: 'Rounded', wide: 'Wide' };
export const MARK_EMBLEMS = { none: 'None', shield: 'Shield', badge: 'Badge', star: 'Star', ring: 'Ring', diamond: 'Diamond', wings: 'Wings', bolt: 'Bolt', crown: 'Crown', tower: 'Skyline', hex: 'Hexagon', wave: 'Wave', flame: 'Flame' };
const cleanWords = (raw, max) => (typeof raw === 'string' ? raw.replace(/[^A-Za-z0-9 &.'\-]/g, '').replace(/\s+/g, ' ').trim().slice(0, max) : '');
/** One mark, checked. null when it has no name. */
export function cleanMark(raw) {
  const m = raw && typeof raw === 'object' ? raw : {};
  const text = cleanWords(m.text, 16);
  if (!text) return null;
  const plate = cleanHex(m.plate);
  return {
    text,
    sub: cleanWords(m.sub, 22),
    style: MARK_STYLES[m.style] ? m.style : 'block',
    color: cleanHex(m.color) || '',
    emblem: MARK_EMBLEMS[m.emblem] ? m.emblem : 'none',
    emblemColor: cleanHex(m.emblemColor) || '',
    plate: plate || '',
  };
}
/** The places of a design that carry a made-up mark: { place: mark }. Accepts that, or a list with a place each. */
export function marksOf(design) {
  const raw = design?.marks, out = {};
  const list = Array.isArray(raw) ? raw.map((m) => [m?.place, m]) : Object.entries(raw && typeof raw === 'object' ? raw : {});
  for (const [place, m] of list) {
    const mark = SPONSOR_PLACES[place] && !out[place] ? cleanMark(m) : null;
    if (mark) out[place] = mark;
  }
  return out;
}

// Custom Nano Banana generated artwork decals: compressed transparent PNG/WebP data URLs per panel.
export const MAX_DECALS = 5;
export const MAX_DECAL_BYTES = 120_000;
const DATA_IMG_RE = /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/=]+$/;
export function cleanDecal(raw) {
  const d = raw && typeof raw === 'object' ? raw : {};
  const img = typeof d.img === 'string' && d.img.length <= MAX_DECAL_BYTES && DATA_IMG_RE.test(d.img) ? d.img : '';
  if (!img) return null;
  const label = cleanWords(d.label || 'Custom Art', 28) || 'Custom Art';
  return {
    label,
    img,
    ...(d.flipRight ? { flipRight: true } : {}),
  };
}
export function decalsOf(design) {
  const raw = design?.decals, out = {};
  if (!raw || typeof raw !== 'object') return out;
  let count = 0;
  for (const [place, val] of Object.entries(raw)) {
    if (!DECAL_PLACES[place] || count >= MAX_DECALS) continue;
    const cleaned = cleanDecal(val);
    if (cleaned) { out[place] = cleaned; count++; }
  }
  return out;
}

export const HELMET_PATTERNS = { bands: 'Bands', stripe: 'Stripe', cap: 'Cap' };

export const DEFAULT_DESIGN = {
  v: 1,
  name: 'My Design',
  finish: 'gloss',
  base: '#12306b',
  wings: '#0e1116',
  number: '7',
  layers: [
    { type: 'twotone', color: '#0b1836', size: 0.45 },
    { type: 'band', color: '#19d3c5', size: 0.4, line: 'low' },
    { type: 'pinstripe', color: '#f4f6f8', line: 'high' },
  ],
  helmet: { base: '#f4f6f8', pattern: 'stripe', a: '#19d3c5', b: '#12306b', pin: '#19d3c5' },
};

// ---------------------------------------------------------------- colours

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** '#rrggbb' in lower case, or null. Accepts '#rgb' and missing '#'. */
export function cleanHex(raw) {
  if (typeof raw !== 'string') return null;
  let s = raw.trim().toLowerCase().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/.test(s)) s = s.split('').map((c) => c + c).join('');
  return /^[0-9a-f]{6}$/.test(s) ? '#' + s : null;
}
const rgbOf = (hex) => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const hexOf = (r, g, b) => '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
export function luminance(hex) {
  const [r, g, b] = rgbOf(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}
function distance(a, b) {
  const p = rgbOf(a), q = rgbOf(b);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}
const mix = (a, b, t) => { const p = rgbOf(a), q = rgbOf(b); return hexOf(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t); };

/**
 * Colours the game can show well. Pure white blows out under the track's sun and pure black shows no shape, and
 * the most violent neons smear under the bloom: each is pulled a little towards something paintable.
 */
function paintable(hex) {
  let [r, g, b] = rgbOf(hex);
  const hi = Math.max(r, g, b), lo = Math.min(r, g, b);
  if (hi > 238) { const k = 238 / hi; r *= k; g *= k; b *= k; } // (no blown-out whites or neons)
  if (hi < 14) { r += 14 - hi; g += 14 - hi; b += 14 - hi; } // (no hole-black)
  void lo;
  return hexOf(r, g, b);
}

// ---------------------------------------------------------------- checking and optimising

const cleanName = (raw) => {
  const s = typeof raw === 'string' ? raw.replace(/[^A-Za-z0-9 '\-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24) : '';
  return s || DEFAULT_DESIGN.name;
};
const num01 = (raw, dflt) => (Number.isFinite(Number(raw)) && raw !== null && raw !== '' ? Math.round(clamp(Number(raw), 0, 1) * 100) / 100 : dflt);

/**
 * Turns anything (a saved design, what the Team designer sent, what a player typed) into a valid design.
 * Never throws; unknown things are dropped, missing things take the default.
 */
export function sanitizeDesign(raw) {
  const d = raw && typeof raw === 'object' ? raw : {};
  const out = {
    v: 1,
    name: cleanName(d.name),
    finish: FINISHES[d.finish] ? d.finish : 'gloss',
    base: paintable(cleanHex(d.base) || DEFAULT_DESIGN.base),
    wings: paintable(cleanHex(d.wings) || DEFAULT_DESIGN.wings),
    number: String(d.number ?? '').replace(/[^0-9]/g, '').slice(0, 2) || DEFAULT_DESIGN.number,
    layers: [],
    helmet: null,
    sponsors: sponsorsOf(d),
    marks: marksOf(d),
    decals: decalsOf(d),
    sponsorInk: SPONSOR_INKS[d.sponsorInk] ? d.sponsorInk : 'auto',
  };
  for (const l of Array.isArray(d.layers) ? d.layers : []) {
    if (!l || typeof l !== 'object' || !LAYER_TYPES[l.type]) continue;
    const color = cleanHex(l.color);
    if (!color) continue;
    const uses = LAYER_TYPES[l.type].uses;
    const layer = { type: l.type, color: paintable(color) };
    if (uses.includes('size')) layer.size = num01(l.size, 0.5);
    if (uses.includes('line')) layer.line = LINES.includes(l.line) ? l.line : 'low';
    if (uses.includes('area')) layer.area = AREAS[l.area] ? l.area : 'all';
    out.layers.push(layer);
    if (out.layers.length >= MAX_LAYERS * 2) break; // (optimiseDesign brings it down to MAX_LAYERS)
  }
  for (const place of Object.keys(out.marks)) delete out.sponsors[place]; // (a place carries one or the other)
  const h = d.helmet && typeof d.helmet === 'object' ? d.helmet : {};
  const hb = paintable(cleanHex(h.base) || out.base);
  out.helmet = {
    base: hb,
    pattern: HELMET_PATTERNS[h.pattern] ? h.pattern : 'stripe',
    a: paintable(cleanHex(h.a) || (out.layers[0]?.color ?? '#f4f6f8')),
    b: paintable(cleanHex(h.b) || out.wings),
    pin: paintable(cleanHex(h.pin) || '#f4f6f8'),
  };
  return out;
}

/** Layers that paint a solid shape over a known part of the car (so what lies under them cannot be seen). */
const COVERS_ALL = (l) => l.type === 'twotone' && l.size >= 0.99;

/**
 * The step before a design is saved: makes sure it reads well on track and costs nothing extra.
 * Returns the design and, in plain words, what was changed.
 */
export function optimiseDesign(raw) {
  const d = sanitizeDesign(raw);
  const notes = [];

  // 1. Layers that cannot be seen are dropped: the same colour as what they are painted on.
  let under = d.base;
  const kept = [];
  for (const l of d.layers) {
    const solid = ['twotone', 'nose', 'tail', 'cover', 'pods'].includes(l.type);
    if (distance(l.color, under) < 14 && !kept.some((k) => distance(k.color, l.color) >= 14)) {
      notes.push(`Removed a ${LAYER_TYPES[l.type].name.toLowerCase()} in the same colour as the paint under it.`);
      continue;
    }
    if (COVERS_ALL(l)) under = l.color;
    void solid;
    kept.push(l);
  }
  // 2. The same layer twice in a row is one layer.
  const uniq = kept.filter((l, i) => i === 0 || JSON.stringify(l) !== JSON.stringify(kept[i - 1]));
  if (uniq.length < kept.length) notes.push('Merged layers that were exactly the same.');
  // 3. At most MAX_LAYERS: the first ones win (they are the broad shapes; later ones are detail).
  if (uniq.length > MAX_LAYERS) notes.push(`Kept the first ${MAX_LAYERS} layers of ${uniq.length}.`);
  d.layers = uniq.slice(0, MAX_LAYERS);

  // 4. Fine patterns shimmer at racing distance: none smaller than can be drawn cleanly.
  for (const l of d.layers) {
    if (['dots', 'hatch', 'checker', 'stars', 'shards', 'hoops'].includes(l.type) && l.size < 0.15) {
      l.size = 0.15;
      notes.push(`Made the ${LAYER_TYPES[l.type].name.toLowerCase()} a little larger so they do not shimmer at speed.`);
    }
  }

  // 5. Wings exactly the body's colour hide their shape against it only when both are very dark.
  if (luminance(d.base) < 0.06 && luminance(d.wings) < 0.06 && !d.layers.some((l) => luminance(l.color) > 0.25)) {
    d.layers.push({ type: 'pinstripe', color: '#c9ced6', line: 'high' });
    notes.push('Added a pale pinstripe: an all-black car cannot be made out at night.');
  }

  // 6. The helmet's pattern must show on the helmet.
  if (distance(d.helmet.a, d.helmet.base) < 40) {
    d.helmet.a = luminance(d.helmet.base) > 0.5 ? mix(d.helmet.base, '#101418', 0.75) : mix(d.helmet.base, '#f0f2f5', 0.75);
    notes.push("Changed the helmet's pattern colour so it shows against the helmet.");
  }
  return { design: d, notes };
}

/** A design as one short line of text (for saving), and back. */
export function encodeDesign(design) {
  return JSON.stringify(sanitizeDesign(design));
}
export function decodeDesign(text) {
  if (typeof text !== 'string' || text.length > 650_000) return null;
  try { return sanitizeDesign(JSON.parse(text)); } catch { return null; }
}

export function newDesignId() {
  return `d_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Clean a list of saved designs: [{ id, design, updatedAt }]. Accepts raw objects, JSON strings, or a legacy single
 * design fallback so upgrades never lose an existing car.
 */
export function normalizeDesignLibrary(rawList, legacySingle = null) {
  const out = [];
  const seen = new Set();
  const list = Array.isArray(rawList) ? rawList : [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const d = typeof item.d === 'string'
      ? decodeDesign(item.d)
      : item.design && typeof item.design === 'object'
        ? sanitizeDesign(item.design)
        : null;
    if (!d) continue;
    const rawId = typeof item.id === 'string' ? item.id.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) : '';
    const id = rawId && !seen.has(rawId) ? rawId : newDesignId();
    seen.add(id);
    out.push({ id, design: d, updatedAt: Number(item.updatedAt) || Date.now() });
    if (out.length >= MAX_SAVED_DESIGNS) break;
  }
  if (!out.length && legacySingle) {
    const d = typeof legacySingle === 'string' ? decodeDesign(legacySingle) : sanitizeDesign(legacySingle);
    if (d) out.push({ id: 'd_default', design: d, updatedAt: Date.now() });
  }
  return out;
}

/** Compact cloud/localStorage representation of a saved design library. Optionally trims oldest decals to stay under maxBytes. */
export function packDesignLibrary(list, { maxBytes = Infinity, activeId = null } = {}) {
  const clean = normalizeDesignLibrary(list);
  const packed = clean.map((e) => ({
    id: e.id,
    d: encodeDesign(e.design),
    updatedAt: e.updatedAt,
  }));
  if (!Number.isFinite(maxBytes)) return packed;
  const totalBytes = () => packed.reduce((sum, e) => sum + e.d.length + 48, 0);
  if (totalBytes() <= maxBytes) return packed;
  // Keep decals on the active & newest designs first; strip decals from oldest designs if over budget (e.g. Firestore 1 MB cap)
  const order = clean
    .map((e, idx) => ({ idx, active: e.id === activeId, ts: e.updatedAt || 0 }))
    .sort((a, b) => (a.active ? 1 : 0) - (b.active ? 1 : 0) || a.ts - b.ts);
  for (const item of order) {
    if (totalBytes() <= maxBytes) break;
    const stripped = { ...clean[item.idx].design, decals: {} };
    packed[item.idx].d = encodeDesign(stripped);
  }
  return packed;
}

export function loadLocalDesignLibrary(legacyKey = 'f1_gn_custom_design_v1') {
  let raw = null;
  let legacy = null;
  try { raw = JSON.parse(localStorage.getItem(DESIGN_LIBRARY_KEY) || 'null'); } catch {}
  try { legacy = localStorage.getItem(legacyKey); } catch {}
  return normalizeDesignLibrary(raw, legacy);
}

export function saveLocalDesignLibrary(list, activeId = null, legacyKey = 'f1_gn_custom_design_v1') {
  const clean = normalizeDesignLibrary(list);
  try {
    localStorage.setItem(DESIGN_LIBRARY_KEY, JSON.stringify(packDesignLibrary(clean)));
  } catch {
    // Fallback if localStorage quota is tight: keep decals on newest/active designs
    try { localStorage.setItem(DESIGN_LIBRARY_KEY, JSON.stringify(packDesignLibrary(clean, { maxBytes: 1_500_000, activeId }))); } catch {}
  }
  const active = clean.find((e) => e.id === activeId) || clean[0] || null;
  try {
    if (active) localStorage.setItem(legacyKey, encodeDesign(active.design));
    else localStorage.removeItem(legacyKey);
  } catch {
    if (active) {
      try { localStorage.setItem(legacyKey, encodeDesign({ ...active.design, decals: {} })); } catch {}
    }
  }
  return clean;
}

// ---------------------------------------------------------------- what the game needs from a design

const intOf = (hex) => parseInt(hex.slice(1), 16);
/** The number's ink: whichever of near-black and white shows better on the colour under it. */
export const inkOn = (hex) => (luminance(hex) > 0.6 ? '#12151b' : '#ffffff');

/** The entry for LIVERIES: the same fields a team livery has. */
export function liveryFromDesign(design) {
  const d = sanitizeDesign(design);
  const f = FINISHES[d.finish];
  const second = d.layers[1]?.color || d.layers[0]?.color || mix(d.base, '#ffffff', 0.6);
  const accent = d.layers[0]?.color || second;
  return {
    name: d.name,
    design: 'custom',
    recipe: d,
    primary: intOf(d.base), secondary: intOf(second), accent: intOf(accent),
    hexPrimary: d.base, hexPrimaryDark: mix(d.base, '#000000', 0.42), hexSecondary: second, hexAccent: accent,
    wing: intOf(d.wings), hexWing: d.wings,
    gloveHex: intOf(accent),
    number: d.number,
    metalness: f.metalness, roughness: f.roughness, envMapIntensity: f.envMapIntensity,
    flake: f.flake, clearcoat: f.clearcoat, specular: f.specular,
  };
}

/** The entry for HELMET_DESIGNS. */
export function helmetFromDesign(design) {
  const d = sanitizeDesign(design);
  return { name: 'My design', base: d.helmet.base, pattern: d.helmet.pattern, a: d.helmet.a, b: d.helmet.b, pin: d.helmet.pin };
}

/** A CSS background that suggests the design (for a button). */
export function designSwatch(design) {
  const d = sanitizeDesign(design);
  const c = [d.base, ...d.layers.map((l) => l.color)].slice(0, 4);
  while (c.length < 3) c.push(d.wings);
  const stops = [`${c[0]} 0%`, `${c[0]} 50%`];
  const step = 50 / (c.length - 1);
  for (let i = 1; i < c.length; i++) stops.push(`${c[i]} ${50 + step * (i - 1)}%`, `${c[i]} ${50 + step * i}%`);
  return `linear-gradient(125deg,${stops.join(',')})`;
}

/** The team livery that looks most like a design: what other players see online until designs are sent to them. */
export function nearestLivery(design, liveries) {
  const d = sanitizeDesign(design);
  let best = 'silver', bestD = Infinity;
  for (const [key, l] of Object.entries(liveries)) {
    if (key === 'custom' || key === 'fia2026' || !l.hexPrimary) continue;
    const dist = distance(d.base, l.hexPrimary);
    if (dist < bestD) { bestD = dist; best = key; }
  }
  return best;
}

// ---------------------------------------------------------------- painting

// A small repeatable random number, so a design looks the same every time it is painted and on every machine.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Regions, as [u, y] outlines: u = how far round the body (0.262 top centre, 0 the sidepod's edge, -0.125 where
// the dark belly starts), y = along the car (0 nose tip, about 920 the sidepods' front, 2048 the tail).
const TOP = 0.262, BELLY = -0.125;
const REGION = {
  all: [[TOP, 0], [TOP, 2048], [BELLY, 2048], [BELLY, 0]],
  front: [[TOP, 0], [TOP, 980], [BELLY, 980], [BELLY, 0]],
  rear: [[TOP, 1000], [TOP, 2048], [BELLY, 2048], [BELLY, 1000]],
  upper: [[TOP, 0], [TOP, 2048], [0.085, 2048], [0.085, 0]],
  lower: [[0.085, 0], [0.085, 2048], [BELLY, 2048], [BELLY, 0]],
  sidepods: [[0.105, 930], [0.105, 1760], [BELLY, 1760], [BELLY, 930]],
};

/**
 * Paints a design's layers onto the body's canvas. `tools` are the painter's own helpers from carModel.js
 * (so the layers land exactly where the team liveries' shapes do): each, trace, stripe, fill, lineHi, lineLo.
 */
export function paintDesignLayers(ctx, design, tools) {
  const { each, trace, stripe, fill, lineHi, lineLo } = tools;
  const lineBelt = lineHi.map(([u, y], i) => [(u + (lineLo[Math.min(i, lineLo.length - 1)][0])) / 2, y]);
  const LINE = { low: lineLo, high: lineHi, belt: lineBelt };

  // Everything a pattern draws is clipped to its area, on both sides of the car and on the wrapped copies.
  const inArea = (area, draw) => each((side, wrap) => {
    ctx.save();
    trace(REGION[area] || REGION.all, side, wrap);
    ctx.closePath();
    ctx.clip();
    const X = (u) => (side > 0 ? u : 0.5 - u) * 1024 + wrap;
    draw(X, side);
    ctx.restore();
  });

  design.layers.forEach((l, index) => {
    const s = l.size ?? 0.5;
    const rand = rng(index * 7919 + 17);
    ctx.fillStyle = l.color;
    ctx.strokeStyle = l.color;

    if (l.type === 'band') stripe(LINE[l.line] || lineLo, 12 + s * 58, l.color);
    else if (l.type === 'pinstripe') stripe(LINE[l.line] || lineHi, 7, l.color);
    else if (l.type === 'twotone') {
      const lift = -0.03 + s * 0.20; // how high the dividing line sits
      const edge = [[0.020, 40], [0.030, 560], [0.046, 800], [0.070, 880], [0.090, 916], [0.100, 926], [0.060, 942],
        [0.020, 956], [-0.002, 978], [-0.010, 1045], [-0.016, 1180], [-0.028, 1420], [-0.028, 2048]]
        .map(([u, y]) => [Math.min(TOP, u + lift), y]);
      fill([...edge, [BELLY, 2048], [BELLY, 40]], l.color);
    } else if (l.type === 'nose') {
      const end = 180 + s * 620;
      fill([[TOP, 0], [TOP, end - 70], [0.10, end], [BELLY, end + 40], [BELLY, 0]], l.color);
    } else if (l.type === 'tail') {
      const at = 1620 - s * 520;
      fill([[TOP, at - 240], [0.170, at - 180], [0.100, at - 110], [0.030, at], [-0.030, at + 100], [BELLY, at + 190],
        [BELLY, 2048], [TOP, 2048]], l.color);
    } else if (l.type === 'spine') {
      const w = 0.012 + s * 0.05;
      fill([[TOP - w, 44], [TOP - w, 2048], [TOP, 2048], [TOP, 44]], l.color);
    } else if (l.type === 'cover') {
      fill([[TOP, 1010], [0.150, 1040], [0.118, 1120], [0.105, 1420], [0.118, 1760], [0.150, 2048], [TOP, 2048]], l.color);
    } else if (l.type === 'pods') {
      fill([[0.090, 950], [0.060, 1010], [0.052, 1420], [0.060, 1700], [0.020, 1740], [BELLY, 1740], [BELLY, 990],
        [0.030, 960]], l.color);
    } else if (l.type === 'fade') {
      inArea(l.area, (X) => {
        const toNose = l.area === 'front';
        const [y0, y1] = toNose ? [900, 60] : l.area === 'rear' || l.area === 'sidepods' ? [980, 1900] : [520, 1900];
        const g = ctx.createLinearGradient(0, y0, 0, y1);
        const [r, gg, b] = rgbOf(l.color);
        g.addColorStop(0, `rgba(${r},${gg},${b},0)`);
        g.addColorStop(1, `rgba(${r},${gg},${b},1)`);
        ctx.fillStyle = g;
        ctx.fillRect(X(TOP) - 420, 0, 840, 2048);
      });
    } else if (l.type === 'dots') {
      inArea(l.area, (X) => {
        const r = 4 + s * 15, pitch = r * 3.1;
        for (let row = 0, y = 0; y < 2048 + pitch; y += pitch * 0.86, row++) {
          for (let x = -420 + (row % 2) * pitch * 0.5; x < 420; x += pitch) {
            ctx.beginPath(); ctx.arc(X(0.07) + x, y, r, 0, Math.PI * 2); ctx.fill();
          }
        }
      });
    } else if (l.type === 'hatch') {
      inArea(l.area, (X, side) => {
        const w = 6 + s * 34;
        ctx.lineWidth = w; ctx.lineCap = 'butt';
        for (let y = -500; y < 2600; y += w * 2.6) {
          ctx.beginPath();
          ctx.moveTo(X(0.07) - side * 420, y);
          ctx.lineTo(X(0.07) + side * 420, y + 420);
          ctx.stroke();
        }
      });
    } else if (l.type === 'checker') {
      inArea(l.area, (X, side) => {
        const q = 14 + s * 44;
        for (let iy = 0; iy * q < 2048; iy++) {
          for (let ix = -Math.ceil(420 / q); ix * q < 420; ix++) {
            if ((ix + iy) & 1) ctx.fillRect(X(0.07) + side * ix * q - (side < 0 ? q : 0), iy * q, q + 0.5, q + 0.5);
          }
        }
      });
    } else if (l.type === 'shards') {
      inArea(l.area, (X, side) => {
        const len = 60 + s * 200, n = Math.round(46 - s * 26);
        for (let i = 0; i < n; i++) {
          const x = (rand() - 0.5) * 760, y = rand() * 2048, a = 0.9 + rand() * 0.5, w = len * (0.10 + rand() * 0.12);
          const k = len * (0.5 + rand() * 0.7);
          ctx.beginPath();
          ctx.moveTo(X(0.07) + side * x, y);
          ctx.lineTo(X(0.07) + side * (x + Math.cos(a) * k), y + Math.sin(a) * k);
          ctx.lineTo(X(0.07) + side * (x + Math.cos(a) * k * 0.55 + w), y + Math.sin(a) * k * 0.55 - w);
          ctx.closePath(); ctx.fill();
        }
      });
    } else if (l.type === 'stars') {
      inArea(l.area, (X, side) => {
        const n = Math.round(150 - s * 95);
        for (let i = 0; i < n; i++) {
          const x = X(0.07) + side * (rand() - 0.5) * 760, y = rand() * 2048, r = (3 + s * 13) * (0.55 + rand() * 0.75);
          ctx.beginPath();
          for (let k = 0; k < 10; k++) {
            const rr = k & 1 ? r * 0.42 : r, a = (k / 10) * Math.PI * 2 - Math.PI / 2;
            if (k === 0) ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); else ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
          }
          ctx.closePath(); ctx.fill();
        }
      });
    } else if (l.type === 'hoops') {
      inArea(l.area, (X) => {
        const w = 10 + s * 50;
        for (let y = 120; y < 2048; y += w * 3.2) ctx.fillRect(X(TOP) - 420, y, 840, w);
      });
    }
  });
}

// ---------------------------------------------------------------- for the Team designer

/** The shape of a design as a JSON schema: what the Team designer has to fill in. */
export function designSchema() {
  const hex = { type: 'string', description: 'Colour as #rrggbb' };
  return {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'A short name for the design, at most 24 letters. No brands, no real teams.' },
      finish: { type: 'string', enum: Object.keys(FINISHES) },
      base: { ...hex, description: 'The main body colour, #rrggbb' },
      wings: { ...hex, description: 'Front and rear wing colour, #rrggbb' },
      number: { type: 'string', description: 'Race number, 1 or 2 digits' },
      layers: {
        type: 'array',
        description: `At most ${MAX_LAYERS}, painted in order, later ones on top. Broad shapes first, fine lines last.`,
        items: {
          type: 'object',
          properties: {
            type: { type: 'string', enum: Object.keys(LAYER_TYPES) },
            color: hex,
            size: { type: 'number', description: '0 to 1' },
            line: { type: 'string', enum: LINES },
            area: { type: 'string', enum: Object.keys(AREAS) },
          },
          required: ['type', 'color'],
        },
      },
      sponsors: {
        type: 'object',
        description: "A sponsor's mark on each place of the car, or 'none'. Only when the player asks for sponsors.",
        properties: Object.fromEntries(Object.keys(SPONSOR_PLACES).map((p) => [p, { type: 'string', enum: ['none', ...Object.keys(SPONSORS)] }])),
        required: Object.keys(SPONSOR_PLACES),
      },
      marks: {
        type: 'array',
        description: 'Sponsors you make up for this car: at most one per place. Empty when the player asked for none.',
        items: {
          type: 'object',
          properties: {
            place: { type: 'string', enum: Object.keys(SPONSOR_PLACES) },
            text: { type: 'string', description: 'The name, at most 16 characters: letters, digits, spaces, & . - only' },
            sub: { type: 'string', description: 'A small second line under the name, at most 22 characters, or empty' },
            style: { type: 'string', enum: Object.keys(MARK_STYLES) },
            color: { ...hex, description: 'Lettering colour, #rrggbb: must stand out from the paint under it' },
            emblem: { type: 'string', enum: Object.keys(MARK_EMBLEMS) },
            emblemColor: hex,
            plate: { type: 'string', description: 'Colour of a solid plate behind the mark, #rrggbb, or empty for none' },
          },
          required: ['place', 'text', 'sub', 'style', 'color', 'emblem', 'emblemColor', 'plate'],
        },
      },
      helmet: {
        type: 'object',
        properties: { base: hex, pattern: { type: 'string', enum: Object.keys(HELMET_PATTERNS) }, a: hex, b: hex, pin: hex },
        required: ['base', 'pattern', 'a', 'b', 'pin'],
      },
    },
    required: ['name', 'finish', 'base', 'wings', 'number', 'layers', 'sponsors', 'marks', 'helmet'],
  };
}

/** The layer list in words, for the Team designer's instructions. */
export function layerGuide() {
  return Object.entries(LAYER_TYPES).map(([k, t]) => `- ${k}: ${t.help}${t.uses.length ? ` (uses ${t.uses.join(', ')})` : ''}`).join('\n');
}
