import * as THREE from 'three';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  const next = function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // The million-pixel loops below run these same four lines in place (a function call per random number is what made
  // them slow) and use these two to pick the sequence up and hand it back exactly where the next user expects it.
  next.getState = () => a;
  next.setState = (v) => { a = v; };
  return next;
}

// Smooth tileable value noise for organic grass, smoke & asphalt variation
function makeTileNoise(gridSize, seed) {
  const rng = mulberry32(seed);
  const g = new Float32Array(gridSize * gridSize);
  for (let i = 0; i < g.length; i++) g[i] = rng();
  const noise = (u, v) => {
    const x = ((u % 1) + 1) % 1 * gridSize;
    const y = ((v % 1) + 1) % 1 * gridSize;
    const x0 = Math.floor(x) % gridSize;
    const y0 = Math.floor(y) % gridSize;
    const x1 = (x0 + 1) % gridSize;
    const y1 = (y0 + 1) % gridSize;
    const fx = x - Math.floor(x);
    const fy = y - Math.floor(y);
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const n00 = g[y0 * gridSize + x0];
    const n10 = g[y0 * gridSize + x1];
    const n01 = g[y1 * gridSize + x0];
    const n11 = g[y1 * gridSize + x1];
    return (n00 * (1 - sx) + n10 * sx) * (1 - sy) + (n01 * (1 - sx) + n11 * sx) * sy;
  };
  noise.g = g;
  noise.gridSize = gridSize;
  return noise;
}

/**
 * The same noise, prepared for a whole row or column of pixels at once. Along one axis the noise only needs three
 * things per pixel (the two table cells either side and how far between them); for a picture those repeat on every
 * row / column, so they are worked out once here instead of once per pixel. `coordAt(k)` is the u (or v) the pixel
 * loop would have passed in. Read back with tileNoiseAt(): the result is the very same number noise(u, v) gives.
 */
function noiseAxis(noise, count, coordAt) {
  const gridSize = noise.gridSize;
  const i0 = new Int32Array(count), i1 = new Int32Array(count), s = new Float64Array(count);
  for (let k = 0; k < count; k++) {
    const x = ((coordAt(k) % 1) + 1) % 1 * gridSize;
    const x0 = Math.floor(x) % gridSize;
    const fx = x - Math.floor(x);
    i0[k] = x0;
    i1[k] = (x0 + 1) % gridSize;
    s[k] = fx * fx * (3 - 2 * fx);
  }
  return { i0, i1, s };
}

/** One noise value from a prepared row (rowA / rowB = the two table rows, sy = how far between) and column. */
function tileNoiseAt(g, rowA, rowB, xa, xb, sx, sy) {
  return (g[rowA + xa] * (1 - sx) + g[rowA + xb] * sx) * (1 - sy) + (g[rowB + xa] * (1 - sx) + g[rowB + xb] * sx) * sy;
}

/** Generate a tangent-space NormalMap from a heightfield Float32Array [0..1] */
function heightToNormalCanvas(height, w, h, strength = 2.6) {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  // The pixel array is fetched once (asking the image for it on every pixel is slow), and the length uses a plain
  // square root (Math.hypot is several times slower and this runs 1.5 million times while loading).
  const px = img.data;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    const rowM = ((y - 1 + h) % h) * w;
    const rowP = ((y + 1) % h) * w;
    for (let x = 0; x < w; x++) {
      const xm = x === 0 ? w - 1 : x - 1;
      const xp = x === w - 1 ? 0 : x + 1;
      const dx = (height[row + xp] - height[row + xm]) * strength;
      const dy = (height[rowP + x] - height[rowM + x]) * strength;
      const len = Math.sqrt(dx * dx + dy * dy + 1);
      const idx = (row + x) * 4;
      px[idx] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      px[idx + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
      px[idx + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
      px[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function configureTex(canvas, repeatX = 1, repeatY = 1, isColor = true, aniso = 16) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = aniso;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createTrackTextures(maxAniso = 16) {
  const rng = mulberry32(4309);

  // 1. Crisp 1024x1024 Asphalt PBR Set (Albedo + Tangent NormalMap + RoughnessMap!)
  const S = 1024;
  const aCol = makeCanvas(S, S);
  const aRough = makeCanvas(S, S);
  const ctxC = aCol.getContext('2d');
  const ctxR = aRough.getContext('2d');
  const imgC = ctxC.createImageData(S, S);
  const imgR = ctxR.createImageData(S, S);
  const pxC = imgC.data, pxR = imgR.data; // fetched once, not per pixel
  const aHeight = new Float32Array(S * S);

  const tn1 = makeTileNoise(16, 101);
  const tn2 = makeTileNoise(64, 202);

  // Only paving joints and dust belong in the tile. Both backends apply tyre
  // wear once, following the circuit spline rather than the road centre.
  const colTar = new Float32Array(S), colTarH = new Float32Array(S);
  const colMarble11 = new Float32Array(S), colMarblePit = new Float32Array(S);
  const colEdge = new Uint8Array(S), colWhite = new Uint8Array(S);
  for (let x = 0; x < S; x++) {
    const u = x / S;
    const joint = Math.max(0, 1 - Math.min(Math.abs(u - 0.33), Math.abs(u - 0.67)) * 310);
    colTar[x] = Math.sin(u * Math.PI * 3) * 1.4 - joint * 6;
    colTarH[x] = -joint * 0.09;
    // Dusty marbles near outer 7% edges
    const edgeDist = Math.min(u, 1 - u);
    if (edgeDist < 0.075) {
      const marble = (1 - edgeDist / 0.075);
      colEdge[x] = 1;
      colMarble11[x] = marble * 11;
      colMarblePit[x] = -18 * marble;
    }
    // Crisp FIA white track-limit lines with slight tire scuffing
    colWhite[x] = (u > 0.015 && u < 0.032) || (u > 0.968 && u < 0.985) ? 1 : 0;
  }
  const g1 = tn1.g, G1 = tn1.gridSize, g2 = tn2.g, G2 = tn2.gridSize;
  const ax1 = noiseAxis(tn1, S, (x) => (x / S) * 2), ay1 = noiseAxis(tn1, S, (y) => (y / S) * 2);
  const ax2 = noiseAxis(tn2, S, (x) => (x / S) * 3), ay2 = noiseAxis(tn2, S, (y) => (y / S) * 3);
  const x1a = ax1.i0, x1b = ax1.i1, x1s = ax1.s, x2a = ax2.i0, x2b = ax2.i1, x2s = ax2.s;
  let rs = rng.getState(); // the random sequence, run in place (see mulberry32)

  for (let y = 0; y < S; y++) {
    const r1a = ay1.i0[y] * G1, r1b = ay1.i1[y] * G1, sy1 = ay1.s[y];
    const r2a = ay2.i0[y] * G2, r2b = ay2.i1[y] * G2, sy2 = ay2.s[y];
    for (let x = 0; x < S; x++) {
      const p = y * S + x;
      const idx = p * 4;

      const sx1 = x1s[x], sx2 = x2s[x];
      const macro = ((g1[r1a + x1a[x]] * (1 - sx1) + g1[r1a + x1b[x]] * sx1) * (1 - sy1) + (g1[r1b + x1a[x]] * (1 - sx1) + g1[r1b + x1b[x]] * sx1) * sy1) - 0.5;
      const med = ((g2[r2a + x2a[x]] * (1 - sx2) + g2[r2a + x2b[x]] * sx2) * (1 - sy2) + (g2[r2b + x2a[x]] * (1 - sx2) + g2[r2b + x2b[x]] * sx2) * sy2) - 0.5;
      let t;
      rs = (rs + 0x6d2b79f5) | 0; t = Math.imul(rs ^ (rs >>> 15), 1 | rs); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      const speck = (((t ^ (t >>> 14)) >>> 0) / 4294967296 - 0.5) * 2.0; // crisp micro stone aggregate!
      rs = (rs + 0x6d2b79f5) | 0; t = Math.imul(rs ^ (rs >>> 15), 1 | rs); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      const brightPebble = ((t ^ (t >>> 14)) >>> 0) / 4294967296 > 0.94 ? 12 : 0;
      rs = (rs + 0x6d2b79f5) | 0; t = Math.imul(rs ^ (rs >>> 15), 1 | rs); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      const darkPit = ((t ^ (t >>> 14)) >>> 0) / 4294967296 > 0.95 ? -16 : 0;

      // Rich charcoal-granite motorsport asphalt
      let base = 53 + macro * 14 + med * 13 + speck * 9 + brightPebble + darkPit + colTar[x];

      if (colEdge[x]) {
        rs = (rs + 0x6d2b79f5) | 0; t = Math.imul(rs ^ (rs >>> 15), 1 | rs); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        base += colMarble11[x] + (((t ^ (t >>> 14)) >>> 0) / 4294967296 > 0.96 ? colMarblePit[x] : 0);
      }

      aHeight[p] = 0.5 + speck * 0.25 + med * 0.24 + (brightPebble ? 0.2 : 0) + darkPit * 0.012 + colTarH[x];

      if (colWhite[x]) {
        // Chips reveal aggregate, especially where the roller feathered out.
        const edge = !colWhite[x - 1] || !colWhite[x + 1];
        const chip = (darkPit && med < 0) || (edge && speck + med < -0.48);
        const wv = chip ? base + 22 : Math.min(246, 226 + speck * 12 + macro * 18 + med * 26);
        pxC[idx] = wv;
        pxC[idx + 1] = wv;
        pxC[idx + 2] = wv - 4;
        pxC[idx + 3] = 255;

        const wr = chip ? 206 : 175 + speck * 18;
        pxR[idx] = pxR[idx + 1] = pxR[idx + 2] = wr;
        pxR[idx + 3] = 255;
      } else {
        pxC[idx] = Math.max(20, Math.min(132, base + 1));
        pxC[idx + 1] = Math.max(20, Math.min(132, base + 1.5));
        pxC[idx + 2] = Math.max(22, Math.min(138, base + 3.5));
        pxC[idx + 3] = 255;

        const rough = Math.max(115, Math.min(245, 206 + speck * 14 + macro * 18 - darkPit));
        pxR[idx] = pxR[idx + 1] = pxR[idx + 2] = rough;
        pxR[idx + 3] = 255;
      }
      // Standard roughness only reads green. Supply two filtered scales of
      // drainage variation in the unused channels, independent of lane paint.
      pxR[idx] = 128 + 255*macro;
      pxR[idx+2] = 128 + 255*med;
    }
  }
  rng.setState(rs);
  ctxC.putImageData(imgC, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  const aNormCanvas = heightToNormalCanvas(aHeight, S, S, 3.2);

  const asphaltMap = configureTex(aCol, 1, 1, true, maxAniso);
  const asphaltNormal = configureTex(aNormCanvas, 1, 1, false, maxAniso);
  const asphaltRough = configureTex(aRough, 1, 1, false, maxAniso);

  // 2. Authentic Sawtooth Kerbs with Heavy Rubber Scuffs + NormalMap (dynamic per-circuit palette generator!)
  const kerbTexCache = new Map();
  const createKerbTexture = (palette = ['#00843d', '#edf1f5', '#f2c300', '#edf1f5']) => {
    const key = Array.isArray(palette) ? palette.join('|') : 'default';
    if (kerbTexCache.has(key)) return kerbTexCache.get(key);
    const c = makeCanvas(256, 512);
    const ctx = c.getContext('2d');
    const kRng = mulberry32(4192);
    const stripes = Array.isArray(palette) && palette.length > 0 ? palette : ['#00843d', '#edf1f5', '#f2c300', '#edf1f5'];
    // Choose a block count divisible by palette length (6 blocks for 3-color Italian Tricolore, 8 for 2/4-color!)
    const segCount = stripes.length === 3 ? 6 : 8;
    const sH = 512 / segCount;
    for (let i = 0; i < segCount; i++) {
      ctx.fillStyle = stripes[i % stripes.length];
      ctx.fillRect(0, i * sH, 256, sH);
      // Dark concrete drainage curb along outer 10%
      ctx.fillStyle = '#474f59';
      ctx.fillRect(0, i * sH, 26, sH);
      // Subtle joint seam between blocks
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(0, i * sH, 256, 3);
      // Diagonal tire rubber scuff marks across apex face
      for (let s = 0; s < 8; s++) {
        ctx.fillStyle = `rgba(18, 20, 24, ${0.05 + kRng() * 0.15})`;
        ctx.beginPath();
        ctx.ellipse(68 + kRng() * 185, (i + kRng()) * sH, 3 + kRng() * 12,
          12 + kRng() * 26, -0.42 + kRng() * 0.24, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Exposed cement flecks cluster at the block lips and tyre-facing edge.
    ctx.fillStyle = 'rgba(136,128,116,0.58)';
    for (let i = 0; i < segCount * 55; i++) {
      const x = 28 + 228 * (1 - kRng() ** 2);
      const y = (i % segCount) * sH + 2 + kRng() ** 3 * 10;
      ctx.fillRect(x, y, 1 + kRng() * 5, 1 + kRng() * 2);
    }
    const lip = ctx.createLinearGradient(0, 0, 256, 0);
    lip.addColorStop(0, 'rgba(20,18,16,0.42)');
    lip.addColorStop(0.105, 'rgba(20,18,16,0.23)');
    lip.addColorStop(0.14, 'rgba(20,18,16,0)');
    lip.addColorStop(0.78, 'rgba(20,18,16,0)');
    lip.addColorStop(1, 'rgba(20,18,16,0.2)');
    ctx.fillStyle = lip;
    ctx.fillRect(0, 0, 256, 512);
    for (let i = 0; i < 3200; i++) {
      ctx.fillStyle = kRng() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)';
      ctx.fillRect(kRng() * 256, kRng() * 512, 2, 2);
    }
    // Keep all block joints aligned with the eight teeth of the normal map,
    // including the six-block tricolour tile at Imola and Monza.
    const t = configureTex(c, 1, 8 / segCount, true, maxAniso);
    kerbTexCache.set(key, t);
    return t;
  };
  const kerbMap = createKerbTexture(['#00843d', '#edf1f5', '#f2c300', '#edf1f5']);
  const kHeight = new Float32Array(256 * 512);
  const segH = 512 / 8;
  for (let y = 0; y < 512; y++) {
    const local = (y % segH) / segH;
    // Sawtooth positive ridge per kerb block!
    const tooth = local < 0.2 ? local / 0.2 : 1.0 - (local - 0.2) * 0.82;
    for (let x = 0; x < 256; x++) {
      const grain = (rng() - 0.5) * 0.14;
      kHeight[y * 256 + x] = tooth * 0.8 + grain;
    }
  }
  const kerbNormal = configureTex(heightToNormalCanvas(kHeight, 256, 512, 4.2), 1, 1, false, maxAniso);

  // 3. Neutral weathered paint, tinted by each apron or run-off zone.
  const rCol = makeCanvas(512, 512);
  const rc = rCol.getContext('2d');
  rc.fillStyle = '#eeeeee';
  rc.fillRect(0, 0, 512, 512);
  rc.strokeStyle = 'rgba(110, 110, 110, 0.07)';
  rc.lineWidth = 24;
  for (let y = -512; y < 1024; y += 128) {
    rc.beginPath();
    rc.moveTo(0, y);
    rc.lineTo(512, y + 256);
    rc.stroke();
  }
  // A few soft tyre sweeps, with the same tangent and value at both ends of the tile.
  for (const x of [87, 115, 351, 385]) {
    rc.strokeStyle = 'rgba(45, 45, 45, 0.06)';
    rc.lineWidth = 16;
    rc.beginPath();
    rc.moveTo(x, 0);
    rc.bezierCurveTo(x + 30, 160, x - 30, 352, x, 512);
    rc.stroke();
  }
  // Bleed stone aggregate & skid wear through paint!
  for (let i = 0; i < 18000; i++) {
    rc.fillStyle = rng() > 0.45 ? 'rgba(20, 26, 22, 0.16)' : 'rgba(220, 235, 225, 0.08)';
    const x = rng() * 512, y = rng() * 512;
    rc.fillRect(x, y, 2, 2);
    if (i % 24 === 0) rc.fillRect(x + 1, y - 2, 1.5, 7);
  }
  const runoffMap = configureTex(rCol, 1, 1, true, maxAniso);

  // 4. Raked Quarry Gravel Trap + Pebble NormalMap
  const gCol = makeCanvas(512, 512);
  const gc = gCol.getContext('2d');
  const gHeight = new Float32Array(512 * 512);
  {
    // the rake furrows only change across the picture: one sine per column, not one per pixel
    const colFurrow = new Float64Array(512);
    for (let x = 0; x < 512; x++) colFurrow[x] = (Math.sin((x / 512) * Math.PI * 36) * 0.5 + 0.5) * 0.55;
    let rs = rng.getState(), t;
    for (let y = 0; y < 512; y++) {
      for (let x = 0; x < 512; x++) {
        rs = (rs + 0x6d2b79f5) | 0; t = Math.imul(rs ^ (rs >>> 15), 1 | rs); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        gHeight[y * 512 + x] = colFurrow[x] + (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 0.45;
      }
    }
    rng.setState(rs);
  }
  // Rounded stones stamped into the same height field as the rake grooves.
  // Wrap stamps at tile boundaries and derive their shading from that relief.
  const gravel = gc.createImageData(512, 512);
  const pixels = gravel.data;
  for (let i = 0; i < 24000; i++) {
    const cx = Math.floor(rng() * 512), cy = Math.floor(rng() * 512);
    const tone = 153 + (rng() - 0.5) * 78;
    const rx = 1.2 + rng() * 1.6, ry = 1.2 + rng() * 1.6;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const dome = 1 - dx * dx / (rx * rx) - dy * dy / (ry * ry);
        if (dome <= 0) continue;
        const p = ((cy + dy) & 511) * 512 + ((cx + dx) & 511);
        gHeight[p] += dome * 0.22;
        pixels[p * 4] = tone + dome * 17;
      }
    }
  }
  for (let p = 0; p < gHeight.length; p++) {
    const i = p * 4;
    const tone = (pixels[i] || 144) + (gHeight[p] - 0.58) * 39;
    pixels[i] = tone + 16;
    pixels[i + 1] = tone + 5;
    pixels[i + 2] = tone - 17;
    pixels[i + 3] = 255;
  }
  gc.putImageData(gravel, 0, 0);
  const gravelMap = configureTex(gCol, 1, 1, true, maxAniso);
  const gravelNormal = configureTex(heightToNormalCanvas(gHeight, 512, 512, 4.5), 1, 1, false, maxAniso);

  // 5. Organic Multi-Octave Non-Repeating São Paulo Bowl Grass (ZERO horizontal stripes!)
  const grCol = makeCanvas(512, 512);
  const grc = grCol.getContext('2d');
  const grImg = grc.createImageData(512, 512);
  const pxG = grImg.data;
  const gn1 = makeTileNoise(8, 303);
  const gn2 = makeTileNoise(24, 404);
  const gn3 = makeTileNoise(64, 505);
  // the column half and the row half of each noise are prepared once (see noiseAxis); same numbers as before
  const gA1 = gn1.g, gA2 = gn2.g, gA3 = gn3.g;
  const gx1 = noiseAxis(gn1, 512, (x) => x / 512), gy1 = noiseAxis(gn1, 512, (y) => y / 512);
  const gx2 = noiseAxis(gn2, 512, (x) => (x / 512) * 1.0), gy2 = noiseAxis(gn2, 512, (y) => (y / 512) * 1.0);
  const gx3 = noiseAxis(gn3, 512, (x) => (x / 512) * 1.0), gy3 = noiseAxis(gn3, 512, (y) => (y / 512) * 1.0);
  const gxD = noiseAxis(gn1, 512, (x) => x / 512 + 0.37), gyD = noiseAxis(gn1, 512, (y) => y / 512 + 0.61);
  let grs = rng.getState(), grt; // the random sequence, run in place (see mulberry32)
  for (let y = 0; y < 512; y++) {
    const a1 = gy1.i0[y] * gn1.gridSize, b1 = gy1.i1[y] * gn1.gridSize, s1 = gy1.s[y];
    const a2 = gy2.i0[y] * gn2.gridSize, b2 = gy2.i1[y] * gn2.gridSize, s2 = gy2.s[y];
    const a3 = gy3.i0[y] * gn3.gridSize, b3 = gy3.i1[y] * gn3.gridSize, s3 = gy3.s[y];
    const aD = gyD.i0[y] * gn1.gridSize, bD = gyD.i1[y] * gn1.gridSize, sD = gyD.s[y];
    for (let x = 0; x < 512; x++) {
      const idx = (y * 512 + x) * 4;
      const f1 = tileNoiseAt(gA1, a1, b1, gx1.i0[x], gx1.i1[x], gx1.s[x], s1);
      const f2 = tileNoiseAt(gA2, a2, b2, gx2.i0[x], gx2.i1[x], gx2.s[x], s2);
      const f3 = tileNoiseAt(gA3, a3, b3, gx3.i0[x], gx3.i1[x], gx3.s[x], s3);
      const n = f1 * 0.5 + f2 * 0.32 + f3 * 0.18;
      const dry = Math.max(0, (tileNoiseAt(gA1, aD, bD, gxD.i0[x], gxD.i1[x], gxD.s[x], sD) - 0.54) * 2.2);
      grs = (grs + 0x6d2b79f5) | 0; grt = Math.imul(grs ^ (grs >>> 15), 1 | grs); grt = (grt + Math.imul(grt ^ (grt >>> 7), 61 | grt)) ^ grt;
      const micro = (((grt ^ (grt >>> 14)) >>> 0) / 4294967296 - 0.5) * 16;

      // Rich natural olive / Atlantic meadow greens blended with warm earth patches
      const r = 46 + n * 44 + dry * 52 + micro * 0.6;
      const g = 78 + n * 54 + dry * 22 + micro * 0.8;
      const b = 34 + n * 24 + dry * 8 + micro * 0.4;
      pxG[idx] = Math.max(20, Math.min(180, r));
      pxG[idx + 1] = Math.max(32, Math.min(185, g));
      pxG[idx + 2] = Math.max(16, Math.min(120, b));
      pxG[idx + 3] = 255;
    }
  }
  rng.setState(grs);
  grc.putImageData(grImg, 0, 0);
  const grassMap = configureTex(grCol, 52, 52, true, maxAniso);

  // 6. 2x2 Twill Carbon Fiber Albedo + NormalMap
  const cf = makeCanvas(128, 128);
  const cfc = cf.getContext('2d');
  const cfH = new Float32Array(128 * 128);
  cfc.fillStyle = '#14171d';
  cfc.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 8) {
    for (let x = 0; x < 128; x += 8) {
      const diag = ((x + y) / 8) % 2 === 0;
      cfc.fillStyle = diag ? '#2b313d' : '#12151b';
      cfc.fillRect(x, y, 6, 4);
      cfc.fillStyle = diag ? '#1a1f28' : '#323947';
      cfc.fillRect(x + 2, y + 4, 6, 4);
      for (let dy = 0; dy < 8; dy++) {
        for (let dx = 0; dx < 8; dx++) {
          cfH[(y + dy) * 128 + (x + dx)] = (diag === (dy < 4)) ? 0.72 : 0.28;
        }
      }
    }
  }
  const carbonMap = configureTex(cf, 8, 8, true, maxAniso);
  const carbonNormal = configureTex(heightToNormalCanvas(cfH, 128, 128, 2.2), 8, 8, false, maxAniso);

  // 7. Crisp High-Aniso Checkered Start/Finish Line
  const sf = makeCanvas(512, 128);
  const sfc = sf.getContext('2d');
  const sq = 32;
  for (let y = 0; y < 128; y += sq) {
    for (let x = 0; x < 512; x += sq) {
      sfc.fillStyle = ((x / sq + y / sq) % 2 === 0) ? '#eaedf0' : '#16191f';
      sfc.fillRect(x, y, sq, sq);
    }
  }
  const startLineMap = configureTex(sf, 1, 1, true, maxAniso);

  // 8. Matte Grandstand Spectators with Concrete Vertical Stair Aisles & Handrails!
  const cr = makeCanvas(512, 256);
  const crc = cr.getContext('2d');
  crc.fillStyle = '#363e49';
  crc.fillRect(0, 0, 512, 256);
  const crowdPalette = ['#f2c300', '#009c4d', '#e2e8f0', '#d62828', '#1d4ed8', '#ea580c', '#64748b', '#16a34a', '#334155'];
  const aisleXs = [85, 256, 427];
  const fanRng = mulberry32(7502);
  const skin = ['#dfa678', '#b67d59', '#825034', '#e2bb93'];
  for (let row = 0; row < 14; row++) {
    const ry = row * (256 / 14);
    // Concrete terrace riser shadow
    crc.fillStyle = '#252b34';
    crc.fillRect(0, ry + 13, 512, 5);
    crc.fillStyle = '#525d6d';
    crc.fillRect(0, ry + 11, 512, 2);
    for (let x = 4; x < 508; x += 8 + rng() * 4.5) {
      if (aisleXs.some((ax) => Math.abs(x - ax) < 12)) continue;
      if (rng() < 0.16) continue;
      const shirt = crowdPalette[Math.floor(rng() * crowdPalette.length)];
      const y = ry + 3 + rng() * 2;
      const head = x + 3 + fanRng() * 1.6 - 0.8;
      crc.fillStyle = shirt;
      crc.fillRect(x, y + 2, 6, 8);
      crc.fillRect(x - 1, y + 3, 8, 3);
      crc.fillStyle = 'rgba(8,12,20,0.42)';
      crc.fillRect(x, y + 7, 6, 3);
      crc.fillStyle = skin[Math.floor(fanRng() * skin.length)];
      crc.beginPath();
      crc.arc(head, y, 2.2, 0, Math.PI * 2);
      crc.fill();
      if (fanRng() < 0.13) crc.fillRect(x - 1.5, y - 2, 1.6, 6);
      crc.fillStyle = fanRng() < 0.4 ? shirt : '#30241f';
      crc.fillRect(head - 2, y - 2, 4, 1.7);
    }
  }
  // Vertical concrete stair aisles with yellow safety step edges!
  for (const ax of aisleXs) {
    crc.fillStyle = '#7c8694';
    crc.fillRect(ax - 8, 0, 16, 256);
    crc.fillStyle = '#bfaa72';
    for (let y = 0; y < 256; y += 9) crc.fillRect(ax - 7, y, 14, 1.5);
  }
  // Ambient occlusion shadow gradient under top canopy
  const aoG = crc.createLinearGradient(0, 0, 0, 100);
  aoG.addColorStop(0, 'rgba(8, 12, 18, 0.58)');
  aoG.addColorStop(1, 'rgba(8, 12, 18, 0)');
  crc.fillStyle = aoG;
  crc.fillRect(0, 0, 512, 100);
  const crowdMap = configureTex(cr, 2, 1, true, maxAniso);

  // 9. Wispy FBM Turbulent Tire Smoke Sprite (zero smooth circle look!)
  const sm = makeCanvas(256, 256);
  const smc = sm.getContext('2d');
  const smImg = smc.createImageData(256, 256);
  const pxS = smImg.data;
  const sn1 = makeTileNoise(6, 707);
  const sn2 = makeTileNoise(14, 808);
  const sn3 = makeTileNoise(28, 909);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const dx = (x / 255) * 2 - 1;
      const dy = (y / 255) * 2 - 1;
      const r = Math.hypot(dx, dy);
      const radial = Math.max(0, 1 - r);
      const u = x / 256;
      const v = y / 256;
      const turb = sn1(u, v) * 0.55 + sn2(u, v) * 0.3 + sn3(u, v) * 0.15;
      const wisp = Math.pow(radial, 1.55) * Math.max(0, (turb - 0.18) * 1.45);
      const alpha = Math.max(0, Math.min(255, Math.round(wisp * 235)));
      const shade = Math.round(215 + turb * 38);
      const idx = (y * 256 + x) * 4;
      pxS[idx] = shade;
      pxS[idx + 1] = shade + 1;
      pxS[idx + 2] = Math.min(255, shade + 4);
      pxS[idx + 3] = alpha;
    }
  }
  smc.putImageData(smImg, 0, 0);
  const smokeMap = new THREE.CanvasTexture(sm);
  smokeMap.colorSpace = THREE.SRGBColorSpace;

  // 10. Longitudinal Rubber-Streaked Skidmark Texture (eliminates scotch-tape look!)
  const sk = makeCanvas(128, 128);
  const skc = sk.getContext('2d');
  const skGrad = skc.createLinearGradient(0, 0, 128, 0);
  skGrad.addColorStop(0.0, 'rgba(14,15,18,0)');
  skGrad.addColorStop(0.16, 'rgba(14,15,18,0.82)');
  skGrad.addColorStop(0.5, 'rgba(14,15,18,0.68)');
  skGrad.addColorStop(0.84, 'rgba(14,15,18,0.82)');
  skGrad.addColorStop(1.0, 'rgba(14,15,18,0)');
  skc.fillStyle = skGrad;
  skc.fillRect(0, 0, 128, 128);
  for (let x = 14; x < 114; x += 4) {
    skc.fillStyle = rng() > 0.5 ? 'rgba(0,0,0,0.32)' : 'rgba(65,68,75,0.18)';
    skc.fillRect(x, 0, 2, 128);
  }
  const skidMap = configureTex(sk, 1, 1, true, maxAniso);

  // 11. Semi-Transparent FIA Wire Catch-Fence Mesh Texture
  const fn = makeCanvas(128, 128);
  const fnc = fn.getContext('2d');
  fnc.clearRect(0, 0, 128, 128);
  fnc.strokeStyle = 'rgba(80, 94, 105, 0.46)';
  fnc.lineWidth = 1.6;
  for (let i = -128; i < 256; i += 16) {
    fnc.beginPath(); fnc.moveTo(i, 0); fnc.lineTo(i + 128, 128); fnc.stroke();
    fnc.beginPath(); fnc.moveTo(i, 128); fnc.lineTo(i + 128, 0); fnc.stroke();
  }
  // Horizontal steel arrestor cables
  fnc.fillStyle = 'rgba(42, 48, 56, 0.72)';
  for (const cy of [20, 56, 92, 122]) fnc.fillRect(0, cy, 128, 3);
  const fenceMap = configureTex(fn, 1, 1, true, maxAniso);

  // 12. Weathered Concrete Barrier Wall Texture (panel seams + base grime + tire rubs!)
  const cw = makeCanvas(512, 128);
  const cwc = cw.getContext('2d');
  cwc.fillStyle = '#c4cbd4';
  cwc.fillRect(0, 0, 512, 128);
  for (let x = 0; x < 512; x += 64) {
    cwc.fillStyle = 'rgba(40,46,54,0.38)';
    cwc.fillRect(x, 0, 2, 128);
  }
  const grime = cwc.createLinearGradient(0, 85, 0, 128);
  grime.addColorStop(0, 'rgba(35,38,42,0)');
  grime.addColorStop(0.56, 'rgba(35,38,42,0.26)');
  grime.addColorStop(1, 'rgba(26,24,21,0.72)');
  cwc.fillStyle = grime;
  cwc.fillRect(0, 85, 512, 43);
  for (let i = 0; i < 12; i++) {
    cwc.fillStyle = 'rgba(20,22,25,0.22)';
    cwc.fillRect(rng() * 480, 52 + rng() * 35, 18 + rng() * 45, 7 + rng() * 8);
  }
  const concreteWallMap = configureTex(cw, 1, 1, true, maxAniso);
  concreteWallMap.flipY = false; // Barrier V runs from the coping down to the ground.
  concreteWallMap.wrapT = THREE.ClampToEdgeWrapping;

  // 13. São Paulo Urban High-Rise Window-Grid Facade Texture!
  const bld = makeCanvas(256, 512);
  const bldc = bld.getContext('2d');
  bldc.fillStyle = '#aeb6c0';
  bldc.fillRect(0, 0, 256, 512);
  for (let y = 10; y < 504; y += 18) {
    // Concrete floor slab ledge
    bldc.fillStyle = '#8b95a2';
    bldc.fillRect(0, y + 12, 256, 4);
    for (let x = 8; x < 248; x += 22) {
      const lit = rng() > 0.78;
      bldc.fillStyle = lit ? '#e8dcc0' : rng() > 0.35 ? '#48596c' : '#344150';
      bldc.fillRect(x, y, 14, 10);
    }
  }
  const skylineMap = configureTex(bld, 1, 2, true, maxAniso);

  // 14. Padded Sponsor, Gantry & Polystyrene Braking Marker Boards (ZERO text cropping!)
  const makeWideBanner = (title, sub, bg, accent1, accent2) => {
    const c = makeCanvas(1024, 160);
    const ctx = c.getContext('2d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1024, 160);
    // Top & bottom Brazilian trim stripes
    ctx.fillStyle = accent1;
    ctx.fillRect(0, 0, 1024, 10);
    ctx.fillStyle = accent2;
    ctx.fillRect(0, 150, 1024, 10);
    // Safe side emblem blocks
    ctx.fillStyle = accent1;
    ctx.fillRect(28, 28, 16, 104);
    ctx.fillRect(980, 28, 16, 104);
    ctx.fillStyle = accent2;
    ctx.fillRect(50, 28, 8, 104);
    ctx.fillRect(966, 28, 8, 104);

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 54px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, 512, sub ? 66 : 82);
    if (sub) {
      ctx.fillStyle = accent2;
      ctx.font = '800 22px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText(sub, 512, 118);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = maxAniso;
    return t;
  };

  const makeDistBoard = (numStr) => {
    const c = makeCanvas(256, 160);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 256, 160);
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, 242, 146);
    ctx.fillStyle = '#0f172a';
    ctx.font = '900 92px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(numStr, 128, 86);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = maxAniso;
    return t;
  };

  const boards = {
    spgp: makeWideBanner('SÃO PAULO GP', 'AUTÓDROMO JOSÉ CARLOS PACE • INTERLAGOS', '#091912', '#00b85c', '#ffd000'),
    interlagos: makeWideBanner('INTERLAGOS', 'BRASIL • 4.309 KM • 15 TURNS', '#0b1526', '#00b85c', '#ffd000'),
    pirelli: makeWideBanner('P ZERO', 'MOTORSPORT OFFICIAL TIRE', '#141414', '#e63946', '#ffd000'),
    velocidade: makeWideBanner('BRASIL MOTORSPORT', 'GRANDE PRÊMIO DE SÃO PAULO', '#111827', '#ffd000', '#00b85c'),
    drs: makeWideBanner('DRS ZONE', 'ACTIVATION LINE', '#052e16', '#22c55e', '#4ade80'),
    d150: makeDistBoard('150'),
    d100: makeDistBoard('100'),
    d50: makeDistBoard('50'),
  };

  const circuitBoardsCache = new Map();
  const createCircuitBoards = (trackId = 'interlagos', boardDefs = null) => {
    if (circuitBoardsCache.has(trackId)) return circuitBoardsCache.get(trackId);
    if (!boardDefs || trackId === 'interlagos') {
      const bundle = {
        main: boards.spgp,
        alt: boards.interlagos,
        event: boards.velocidade,
        pirelli: boards.pirelli,
        drs: boards.drs,
        d150: boards.d150,
        d100: boards.d100,
        d50: boards.d50,
      };
      circuitBoardsCache.set(trackId, bundle);
      return bundle;
    }
    const buildBanner = (spec, fallback) =>
      Array.isArray(spec) && spec.length >= 5 ? makeWideBanner(spec[0], spec[1], spec[2], spec[3], spec[4]) : fallback;
    const bundle = {
      main: buildBanner(boardDefs.main, boards.spgp),
      alt: buildBanner(boardDefs.alt, boards.interlagos),
      event: buildBanner(boardDefs.event, boards.velocidade),
      pirelli: boards.pirelli,
      drs: boards.drs,
      d150: boards.d150,
      d100: boards.d100,
      d50: boards.d50,
    };
    circuitBoardsCache.set(trackId, bundle);
    return bundle;
  };

  // 15. F1-Silhouette-Accurate Baked Under-Car Contact Ambient Occlusion Shadow Decal
  const aoC = makeCanvas(256, 512);
  const aoc = aoC.getContext('2d');
  aoc.clearRect(0, 0, 256, 512);
  const drawSoftEllipse = (cx, cy, rx, ry, alpha) => {
    aoc.save();
    aoc.translate(cx, cy);
    aoc.scale(rx, ry);
    const g = aoc.createRadialGradient(0, 0, 0.2, 0, 0, 1);
    g.addColorStop(0, `rgba(0,0,0,${alpha})`);
    g.addColorStop(0.62, `rgba(0,0,0,${alpha * 0.55})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    aoc.fillStyle = g;
    aoc.beginPath();
    aoc.arc(0, 0, 1, 0, Math.PI * 2);
    aoc.fill();
    aoc.restore();
  };
  // Broad soft sky-occlusion ambient penumbra
  drawSoftEllipse(128, 256, 114, 240, 0.50);
  // Dense dark Venturi floorplank & sidepod undercut silhouette (pitch-dark under-chassis grounding!)
  drawSoftEllipse(128, 282, 82, 158, 0.94);
  drawSoftEllipse(128, 278, 66, 134, 0.96);
  // Crisp wide low front wing ground-effect shadow (+Z front maps to bottom canvas y!)
  drawSoftEllipse(128, 452, 104, 24, 0.88);
  // Narrow nosecone shadow bridge
  drawSoftEllipse(128, 386, 30, 68, 0.74);
  // Rear diffuser exit & rear wing shadow core
  drawSoftEllipse(128, 98, 70, 44, 0.88);
  const carAoMap = new THREE.CanvasTexture(aoC);

  // 16. Forked broadleaf crown. Keep the centre dense for the coarser mips,
  // but let shafts of sky through between the outer sprays. Draw shaded wood
  // first, then overlapping tufts from the underside to the sunlit top.
  const folC = makeCanvas(512, 512);
  const fc = folC.getContext('2d');
  const leafRng = mulberry32(8842);
  const tufts = [];
  fc.strokeStyle = '#382f22';
  fc.lineCap = 'round';
  for (let b = 0; b < 13; b++) {
    const angle = b * 2.4 + leafRng() * 0.3;
    const reach = 143 + leafRng() * 51;
    const dx = Math.cos(angle), dy = Math.sin(angle);
    const forkX = 256 + dx * reach * 0.54, forkY = 270 + dy * reach * 0.52;
    fc.lineWidth = 7;
    fc.beginPath();
    fc.moveTo(256, 315);
    fc.quadraticCurveTo(252, 276, forkX, forkY);
    fc.stroke();
    for (let j = 0; j < 5; j++) {
      const offset = (leafRng() - 0.5) * 82;
      const r = reach * (0.19 + j * 0.197);
      const x = 256 + dx * r - dy * offset, y = 256 + dy * r + dx * offset;
      fc.lineWidth = 2.7;
      fc.beginPath();
      fc.moveTo(forkX, forkY);
      fc.lineTo(x, y);
      fc.stroke();
      tufts.push({ x, y, light: 0.75 + leafRng() * 0.34 });
    }
  }
  tufts.sort((a, b) => b.y - a.y);
  for (const { x, y, light } of tufts) {
    const sun = (1 - y / 512) * light;
    for (let layer = 0; layer < 3; layer++) {
      const k = 0.68 + layer * 0.22;
      fc.fillStyle = `rgb(${Math.round((46 + sun * 95) * k)},${Math.round((80 + sun * 110) * k)},${Math.round((45 + sun * 54) * k)})`;
      fc.beginPath();
      for (let i = 0; i < 12; i++) {
        const a = leafRng() * Math.PI * 2, radius = Math.sqrt(leafRng()) * 39;
        const lx = x + Math.cos(a) * radius, ly = y + Math.sin(a) * radius * 0.74 + (1 - layer) * 10;
        const w = 7 + leafRng() * 9;
        fc.moveTo(lx, ly);
        fc.ellipse(lx, ly, w, w * 0.6, a, 0, Math.PI * 2);
      }
      fc.fill();
    }
  }
  const foliageMap = new THREE.CanvasTexture(folC);
  foliageMap.colorSpace = THREE.SRGBColorSpace;
  foliageMap.anisotropy = Math.min(8, maxAniso);

  // 17. Automotive Metallic Micro-Flake Normal Map (256x256 subtle clearcoat pearl sparkle!)
  const flkS = 256;
  const flkH = new Float32Array(flkS * flkS);
  const flkRng = mulberry32(90210);
  for (let i = 0; i < flkH.length; i++) {
    flkH[i] = 0.5 + (flkRng() - 0.5) * (flkRng() > 0.72 ? 0.95 : 0.25);
  }
  const flakeNormal = configureTex(heightToNormalCanvas(flkH, flkS, flkS, 1.4), 26, 26, false, Math.min(8, maxAniso));

  // 18. Smoked Architectural Pit-Building Curtain-Wall Glass Texture (aluminum mullions + warm interior glow!)
  const pgC = makeCanvas(256, 256);
  const pg = pgC.getContext('2d');
  const pgGrad = pg.createLinearGradient(0, 0, 0, 256);
  pgGrad.addColorStop(0, '#183047');
  pgGrad.addColorStop(0.55, '#102132');
  pgGrad.addColorStop(1, '#0b1622');
  pg.fillStyle = pgGrad;
  pg.fillRect(0, 0, 256, 256);
  // Subtle warm interior Paddock Club ceiling lights visible behind tinted glass
  const pgRng = mulberry32(5512);
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 6; col++) {
      if (pgRng() > 0.32) {
        const lg = pg.createRadialGradient(col * 42 + 21, row * 64 + 18, 2, col * 42 + 21, row * 64 + 28, 22);
        lg.addColorStop(0, 'rgba(255, 232, 185, 0.34)');
        lg.addColorStop(1, 'rgba(255, 220, 165, 0)');
        pg.fillStyle = lg;
        pg.fillRect(col * 42 + 3, row * 64 + 4, 36, 56);
      }
    }
  }
  // Brushed aluminum horizontal spandrels & vertical mullions
  pg.fillStyle = '#475569';
  for (let y = 0; y < 256; y += 64) pg.fillRect(0, y, 256, 6);
  pg.fillStyle = '#334155';
  for (let x = 0; x < 256; x += 42.66) pg.fillRect(x, 0, 3.5, 256);
  const pitGlassMap = configureTex(pgC, 3, 1, true, Math.min(8, maxAniso));

  // 19. Dark Weathered Asphalt Bitumen Crack / Braking-Zone Heavy Rubber Decal Texture
  const bzC = makeCanvas(256, 256);
  const bz = bzC.getContext('2d');
  bz.clearRect(0, 0, 256, 256);
  const bzGrad = bz.createLinearGradient(0, 0, 0, 256);
  bzGrad.addColorStop(0.0, 'rgba(8,9,12,0)');
  bzGrad.addColorStop(0.25, 'rgba(8,9,12,0.44)');
  bzGrad.addColorStop(0.75, 'rgba(8,9,12,0.52)');
  bzGrad.addColorStop(1.0, 'rgba(8,9,12,0)');
  bz.fillStyle = bzGrad;
  bz.fillRect(28, 0, 200, 256);
  // Crisp parallel braking rubber tire tracks
  for (let s = 0; s < 14; s++) {
    const sx = 44 + (s / 13) * 168 + (pgRng() - 0.5) * 6;
    bz.fillStyle = `rgba(6,7,10,${0.18 + pgRng() * 0.25})`;
    bz.fillRect(sx, 12, 4 + pgRng() * 6, 232);
  }
  const brakingRubberMap = new THREE.CanvasTexture(bzC);
  brakingRubberMap.colorSpace = THREE.SRGBColorSpace;
  brakingRubberMap.anisotropy = Math.min(8, maxAniso);

  return {
    asphaltMap,
    asphaltNormal,
    asphaltRough,
    kerbMap,
    kerbNormal,
    runoffMap,
    gravelMap,
    gravelNormal,
    grassMap,
    carbonMap,
    carbonNormal,
    startLineMap,
    crowdMap,
    smokeMap,
    skidMap,
    fenceMap,
    concreteWallMap,
    skylineMap,
    carAoMap,
    foliageMap,
    flakeNormal,
    pitGlassMap,
    brakingRubberMap,
    boards,
    createKerbTexture,
    createCircuitBoards,
  };
}
