import {
  BufferGeometry, DataTexture, Float32BufferAttribute, LinearFilter, LinearMipmapLinearFilter,
} from 'three';

// Two original spruces side by side, painted bottom-up in linear light. A single
// RGBA lookup gives both the needles' light/dark structure and their silhouette.
const SIZE = 512;
function paintSpruce(pixels, variant) {
  let seed = 823 + variant;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const cx = 128 + 256 * variant;
  // Tapered strokes from the stem out to each spray of needles.
  function stroke(x, y, dx, dy, width, value, bark = false) {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const r = width * (1 - 0.9 * t) + 0.52;
      const px = x + dx * t, py = y + dy * t;
      for (let v = Math.max(0, Math.ceil(py - r)); v <= Math.min(SIZE - 1, py + r); v++) {
        for (let u = Math.ceil(px - r); u <= px + r; u++) {
          if ((u - px) ** 2 + (v - py) ** 2 > r * r || Math.abs(u - cx) >= 126) continue;
          const offset = (v * SIZE + u) * 4;
          pixels[offset] = value;
          pixels[offset + 1] = bark ? value * 0.3 : value;
          pixels[offset + 2] = bark ? value * 0.34 : value * 0.89;
          pixels[offset + 3] = 255;
        }
      }
    }
  }
  stroke(cx, 0, 0, 509, 7, 166, true);
  // The lighter upper boughs overlap shaded older growth. Shorter, front-facing
  // branches fill the centre without a straight vertical seam down the trunk.
  for (let y = 91; y < 506; y += 5 + random() * 4) {
    const h = (y - 91) / 415;
    // Narrow, pendulous growth alongside a fuller, tiered crown. Leave gaps
    // between sprays instead of filling the entire conical envelope.
    const radius = (variant ? 108 : 120) * (1 - h ** (variant ? 1.06 : 1.42));
    for (const sign of [-1, 1]) {
      const tier = 0.86 + 0.14 * Math.sin(y * 0.21 + sign + variant);
      const reach = sign * radius * tier * (0.56 + random() * 0.44);
      const sag = radius * (0.12 + variant * 0.11 + random() * 0.24);
      const light = (82 + 86 * h + random() * 47) * tier;
      stroke(cx, y, reach, -sag, 3 + radius * 0.046, light * 0.57);
      for (let i = 0; i < 24; i++) {
        const t = random();
        const x = cx + reach * t, z = y - t * sag;
        const length = (3 + radius * 0.21) * (0.4 + random() * 0.75) * (1 - 0.6 * t);
        const dx = sign * length * (0.22 + random() * 0.55);
        const dy = length * (t * 0.85 + random() - 1.47);
        stroke(x, z, dx, dy, 1.3 + length * 0.16, light * (0.68 + 0.43 * t));
        for (let j = 0; j < 5; j++) {
          const f = random();
          stroke(x + dx * f, z + dy * f, sign * (1 + random() * 4), 2 - random() * 8,
            0.7, Math.min(255, light * (0.6 + random() * 0.75)));
        }
      }
    }
  }
}

// Trim the transparent corners. The nearest trees have three gently folded
// planes so the crown has depth from high cameras; two flat ones suffice beyond.
function crown(near) {
  const vertices = [], uv = [], indices = [];
  const planes = near ? 3 : 2;
  for (let i = 0; i < planes; i++) {
    const angle = i * Math.PI / planes;
    const c = Math.cos(angle), s = Math.sin(angle);
    const columns = near ? 3 : 2;
    for (const [height, width] of [[0, 0.07], [0.105, 1], [0.32, 0.84], [1, 0.045]]) {
      for (let j = 0; j < columns; j++) {
        const u = width * (2 * j / (columns - 1) - 1);
        const x = u * 5.2, z = near ? Math.abs(x) * 0.29 : 0;
        const v = vertices.length / 3;
        vertices.push(c * x - s * z, height * 25 - 1, s * x + c * z);
        uv.push((i % 2 + 0.5 + u * (i === 2 ? -0.5 : 0.5)) / 2, height);
        if (height && j) indices.push(v - columns - 1, v - columns, v, v - columns - 1, v, v - 1);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

export function* spruceAtlas() {
  const pixels = new Uint8Array(SIZE * SIZE * 4);
  // A muted needle colour behind the cutout keeps mipmapped edges from turning black.
  for (let i = 0; i < pixels.length; i += 4) pixels[i] = pixels[i + 1] = pixels[i + 2] = 119;
  paintSpruce(pixels, 0);
  yield;
  paintSpruce(pixels, 1);
  yield;
  const map = new DataTexture(pixels, SIZE, SIZE);
  map.generateMipmaps = true;
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.needsUpdate = true;
  return { geometry: crown(true), backdrop: crown(false), map };
}
