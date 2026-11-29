import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { wrapS } from '../track/trackSpline.js';
import {
  resolvePitConfig,
  orderLatPair,
  isInPitWrapSpan,
  getPitAsphaltEdges,
  getPitWallOffset,
  pitSmoothstep,
} from '../track/pitLanePath.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildTrackRibbon(track, startS, endS, steps, getLeftRight, getYOffset, vScale = 0.08, closed = false) {
  const count = closed ? steps : steps + 1;
  const positions = new Float32Array(count * 2 * 3);
  const uvs = new Float32Array(count * 2 * 2);
  const indices = [];

  const totalLen = track.totalLength;
  const span = closed ? totalLen : (endS >= startS ? endS - startS : endS + totalLen - startS);

  for (let i = 0; i < count; i++) {
    const frac = i / steps;
    const s = wrapS(startS + frac * span, totalLen);
    const sp = track.sampleSmoothAtS(s);
    const [latL, latR] = getLeftRight(sp, s, frac);
    const [yoL, yoR] = getYOffset(sp, s, frac);

    const lx = sp.x + sp.rx * latL + sp.ux * yoL;
    const ly = sp.y + sp.ry * latL + sp.uy * yoL;
    const lz = sp.z + sp.rz * latL + sp.uz * yoL;

    const rx = sp.x + sp.rx * latR + sp.ux * yoR;
    const ry = sp.y + sp.ry * latR + sp.uy * yoR;
    const rz = sp.z + sp.rz * latR + sp.uz * yoR;

    const vi = i * 6;
    positions[vi] = lx;
    positions[vi + 1] = ly;
    positions[vi + 2] = lz;
    positions[vi + 3] = rx;
    positions[vi + 4] = ry;
    positions[vi + 5] = rz;

    const ti = i * 4;
    const vCoord = frac * span * vScale;
    uvs[ti] = 0;
    uvs[ti + 1] = vCoord;
    uvs[ti + 2] = 1;
    uvs[ti + 3] = vCoord;
  }

  for (let i = 0; i < steps; i++) {
    const a = i * 2;
    const b = i * 2 + 1;
    const c = ((i + 1) % count) * 2;
    const d = ((i + 1) % count) * 2 + 1;
    indices.push(a, b, c, b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Build a continuous extruded concrete barrier wall with SPLIT hard normals (zero 45°-tilted overhead glare!) */
function buildBarrierWall(track, startS, endS, steps, getOffset, height = 1.15, closed = false) {
  const count = closed ? steps : steps + 1;
  // 6 unshared vertices per ring: [0:leftBot, 1:leftTop, 2:topLeft, 3:topRight, 4:rightTop, 5:rightBot]
  const positions = new Float32Array(count * 6 * 3);
  const normals = new Float32Array(count * 6 * 3);
  const uvs = new Float32Array(count * 6 * 2);
  const indices = [];
  const totalLen = track.totalLength;
  const span = closed ? totalLen : (endS >= startS ? endS - startS : endS + totalLen - startS);
  const halfThick = 0.24;

  for (let i = 0; i < count; i++) {
    const frac = i / steps;
    const s = wrapS(startS + frac * span, totalLen);
    const sp = track.sampleSmoothAtS(s);
    const off = getOffset(sp, s);

    const bx = sp.x + sp.rx * off;
    const by = sp.y + sp.ry * off - 0.18;
    const bz = sp.z + sp.rz * off;

    // Strictly horizontal flat normal for vertical concrete walls (stops overhead sun specular sliding down barriers!)
    const hLen = Math.hypot(sp.rx, sp.rz) || 1;
    const hrx = sp.rx / hLen;
    const hrz = sp.rz / hLen;

    const p0 = [bx - hrx * halfThick, by, bz - hrz * halfThick];
    const p1 = [bx - hrx * halfThick, by + height, bz - hrz * halfThick];
    const p2 = [bx + hrx * halfThick, by + height, bz + hrz * halfThick];
    const p3 = [bx + hrx * halfThick, by, bz + hrz * halfThick];

    const ring = [
      [p0, [-hrx, 0, -hrz], 1],
      [p1, [-hrx, 0, -hrz], 0],
      [p1, [0, 1, 0],       0],
      [p2, [0, 1, 0],       0],
      [p2, [hrx, 0, hrz],   0],
      [p3, [hrx, 0, hrz],   1],
    ];
    const uCoord = frac * span * 0.11;
    for (let k = 0; k < 6; k++) {
      const vi = (i * 6 + k) * 3;
      positions[vi] = ring[k][0][0];
      positions[vi + 1] = ring[k][0][1];
      positions[vi + 2] = ring[k][0][2];
      normals[vi] = ring[k][1][0];
      normals[vi + 1] = ring[k][1][1];
      normals[vi + 2] = ring[k][1][2];
      const ti = (i * 6 + k) * 2;
      uvs[ti] = uCoord;
      uvs[ti + 1] = ring[k][2];
    }
  }

  for (let i = 0; i < steps; i++) {
    const nI = (i + 1) % count;
    for (const k of [0, 2, 4]) {
      const a = i * 6 + k;
      const b = i * 6 + k + 1;
      const c = nI * 6 + k;
      const d = nI * 6 + k + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/** Build a continuous semi-transparent vertical catch-fence ribbon above barriers */
function buildFenceRibbon(track, steps, getOffset, baseH = 1.05, topH = 3.55) {
  const count = steps;
  const positions = new Float32Array(count * 2 * 3);
  const uvs = new Float32Array(count * 2 * 2);
  const indices = [];
  const totalLen = track.totalLength;

  for (let i = 0; i < count; i++) {
    const frac = i / steps;
    const s = wrapS(frac * totalLen, totalLen);
    const sp = track.sampleSmoothAtS(s);
    const off = getOffset(sp, s);
    const bx = sp.x + sp.rx * off;
    const by = sp.y + sp.ry * off;
    const bz = sp.z + sp.rz * off;

    const vi = i * 6;
    positions[vi] = bx; positions[vi + 1] = by + baseH; positions[vi + 2] = bz;
    positions[vi + 3] = bx; positions[vi + 4] = by + topH; positions[vi + 5] = bz;

    const ti = i * 4;
    uvs[ti] = frac * totalLen * 0.25; uvs[ti + 1] = 0;
    uvs[ti + 2] = frac * totalLen * 0.25; uvs[ti + 3] = 1;
  }
  for (let i = 0; i < steps; i++) {
    const nI = (i + 1) % count;
    const a = i * 2, b = a + 1, c = nI * 2, d = c + 1;
    indices.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function disposeWorld(scene, world, sharedTex = null) {
  if (!world) return;
  if (scene) scene.remove(world);
  const sharedSet = new Set();
  if (sharedTex && typeof sharedTex === 'object') {
    for (const v of Object.values(sharedTex)) {
      if (v && v.isTexture) sharedSet.add(v);
      else if (v && typeof v === 'object') {
        for (const sub of Object.values(v)) {
          if (sub && sub.isTexture) sharedSet.add(sub);
        }
      }
    }
  }
  const disposedGeos = new Set();
  const disposedMats = new Set();
  const disposeMat = (m) => {
    if (!m || disposedMats.has(m)) return;
    disposedMats.add(m);
    for (const key of ['map', 'normalMap', 'roughnessMap', 'alphaMap', 'emissiveMap']) {
      const t = m[key];
      if (t && t.isTexture && !sharedSet.has(t) && !t._isSharedCircuitTex) {
        t.dispose();
      }
    }
    m.dispose?.();
  };
  world.traverse((obj) => {
    if (obj.geometry && !disposedGeos.has(obj.geometry)) {
      disposedGeos.add(obj.geometry);
      obj.geometry.dispose?.();
    }
    if (Array.isArray(obj.material)) obj.material.forEach(disposeMat);
    else if (obj.material) disposeMat(obj.material);
  });
}

export function buildInterlagosWorld(scene, track, tex) {
  const world = new THREE.Group();
  scene.add(world);
  const rng = mulberry32(
    track.id === 'monaco' ? 1929
      : track.id === 'monza' ? 1922
      : track.id === 'silverstone' ? 1948
      : track.id === 'imola' ? 1953
      : 1940
  );
  const pitCfg = resolvePitConfig(track);
  const pitSide = pitCfg.side ?? -1;
  const isInterlagos = (track.theme?.scenery || 'interlagos') === 'interlagos';
  const streetPad = track.theme?.streetBarrierPad || 0;
  const getStreetPitBlend = (s) => {
    if (!streetPad) return 0;
    const tot = track.totalLength;
    const sStart = wrapS(pitCfg.ribbonStartS - 18, tot);
    const sEnd = wrapS(pitCfg.exitRibbonEndS + 18, tot);
    if (!isInPitWrapSpan(s, sStart, sEnd)) return 0;
    const fromStart = wrapS(s - sStart, tot);
    const toEnd = wrapS(sEnd - s, tot);
    const ramp = 20;
    const u0 = Math.min(1, fromStart / ramp);
    const u1 = Math.min(1, toEnd / ramp);
    const t = Math.min(u0, u1);
    return t * t * (3 - 2 * t);
  };
  const circuitBoards = tex.createCircuitBoards
    ? tex.createCircuitBoards(track.id, track.theme?.boards)
    : {
        main: tex.boards.spgp,
        alt: tex.boards.interlagos,
        event: tex.boards.velocidade,
        pirelli: tex.boards.pirelli,
        drs: tex.boards.drs,
        d150: tex.boards.d150,
        d100: tex.boards.d100,
        d50: tex.boards.d50,
      };
  for (const bt of Object.values(circuitBoards)) {
    if (bt && bt.isTexture) bt._isSharedCircuitTex = true;
  }
  const kerbTex = tex.createKerbTexture
    ? tex.createKerbTexture(track.theme?.kerbPalette)
    : tex.kerbMap;
  if (kerbTex && kerbTex.isTexture) kerbTex._isSharedCircuitTex = true;

  // 1. Main Banked Asphalt Ribbon (2150 C1 Catmull-Rom segments = ~2.0m arcs -> silky-smooth white lines at every hairpin!)
  const asphaltGeo = buildTrackRibbon(
    track, 0, track.totalLength, 2150,
    (sp) => [-sp.hw, sp.hw],
    () => [0, 0],
    0.072,
    true
  );
  const asphaltMat = new THREE.MeshStandardMaterial({
    map: tex.asphaltMap,
    normalMap: tex.asphaltNormal,
    normalScale: new THREE.Vector2(0.56, 0.56),
    roughnessMap: tex.asphaltRough,
    roughness: 0.88,
    metalness: 0.06,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
  // World-space hyper-real asphalt shader: breaks up long-range tiling, adds grazing Fresnel broadcast sheen & silica sparkle!
  asphaltMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPosA;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWorldPosA = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWorldPosA;
        float hashA(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noiseA(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hashA(i), hashA(i + vec2(1.0, 0.0)), f.x), mix(hashA(i + vec2(0.0, 1.0)), hashA(i + vec2(1.0, 1.0)), f.x), f.y);
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float macroA = noiseA(vWorldPosA.xz * 0.018) * 0.65 + noiseA(vWorldPosA.xz * 0.075) * 0.35;
        float patchA = noiseA(vWorldPosA.xz * 0.0055);
        // Subtle sunlit weathered bitumen patches & tonal variation across 4.3 km
        diffuseColor.rgb *= (0.86 + macroA * 0.25) * (0.94 + patchA * 0.12);
        // Fine warm quartz / cool granite aggregate tint
        diffuseColor.rgb += vec3(0.010, 0.008, 0.004) * (macroA - 0.5);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float rMacro = noiseA(vWorldPosA.xz * 0.024);
        float glint = smoothstep(0.92, 0.996, hashA(floor(vWorldPosA.xz * 30.0)));
        roughnessFactor = clamp(roughnessFactor * (0.85 + rMacro * 0.26) - glint * 0.16, 0.32, 0.98);`
      );
  };
  const asphaltMesh = new THREE.Mesh(asphaltGeo, asphaltMat);
  asphaltMesh.receiveShadow = true;
  world.add(asphaltMesh);

  // Heavy dark braking-zone rubber deposits approaching the circuit's hardest stops!
  if (tex.brakingRubberMap) {
    const bzMat = new THREE.MeshStandardMaterial({
      map: tex.brakingRubberMap,
      transparent: true,
      opacity: 0.72,
      roughness: 0.36,
      metalness: 0.10,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });
    const brakePairs = isInterlagos
      ? [[155, 295], [1215, 1345], [2565, 2675], [3085, 3195]]
      : (track.brakingZones || []).map((bz) => [wrapS(bz.turnInS - 115, track.totalLength), wrapS(bz.turnInS + 10, track.totalLength)]);
    for (const [bStart, bEnd] of brakePairs) {
      const bzGeo = buildTrackRibbon(
        track, bStart, bEnd, 22,
        (sp) => [sp.racingLine - 2.6, sp.racingLine + 2.6],
        () => [0.019, 0.019],
        0.008,
        false
      );
      const bzm = new THREE.Mesh(bzGeo, bzMat);
      bzm.receiveShadow = true;
      world.add(bzm);
    }
  }

  // 2. Smooth Feathered Rubbered-In Ideal Racing Line Overlay (ZERO sharp longitudinal seam!)
  const rubberGeo = buildTrackRibbon(
    track, 0, track.totalLength, 1400,
    (sp) => [sp.racingLine - 3.2, sp.racingLine + 3.2],
    () => [0.015, 0.015],
    0.05,
    true
  );
  const rubberCanvas = document.createElement('canvas');
  rubberCanvas.width = 256;
  rubberCanvas.height = 16;
  const rctx = rubberCanvas.getContext('2d');
  const rgrad = rctx.createLinearGradient(0, 0, 256, 0);
  rgrad.addColorStop(0.0, 'rgba(10,12,16,0)');
  rgrad.addColorStop(0.18, 'rgba(10,12,16,0.06)');
  rgrad.addColorStop(0.36, 'rgba(10,12,16,0.28)');
  rgrad.addColorStop(0.50, 'rgba(10,12,16,0.14)');
  rgrad.addColorStop(0.64, 'rgba(10,12,16,0.28)');
  rgrad.addColorStop(0.82, 'rgba(10,12,16,0.06)');
  rgrad.addColorStop(1.0, 'rgba(10,12,16,0)');
  rctx.fillStyle = rgrad;
  rctx.fillRect(0, 0, 256, 16);
  const rubberTex = new THREE.CanvasTexture(rubberCanvas);
  rubberTex.wrapS = THREE.ClampToEdgeWrapping;
  rubberTex.wrapT = THREE.RepeatWrapping;
  const rubberMat = new THREE.MeshStandardMaterial({
    map: rubberTex,
    transparent: true,
    roughness: 0.44,
    metalness: 0.08,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const rubberMesh = new THREE.Mesh(rubberGeo, rubberMat);
  rubberMesh.receiveShadow = true;
  world.add(rubberMesh);

  // 3. Asphalt-Grained Painted FIA Emerald Runoff Aprons (pushed strictly below asphalt & kerbs so green NEVER bleeds onto kerbs!)
  const runoffMat = streetPad
    ? new THREE.MeshStandardMaterial({
        color: 0x5c6470,
        normalMap: tex.asphaltNormal,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughness: 0.90,
        metalness: 0.04,
        polygonOffset: true,
        polygonOffsetFactor: 2,
        polygonOffsetUnits: 2,
      })
    : new THREE.MeshStandardMaterial({
        map: tex.runoffMap,
        normalMap: tex.asphaltNormal,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughness: 0.86,
        metalness: 0.03,
        polygonOffset: true,
        polygonOffsetFactor: 2,
        polygonOffsetUnits: 2,
      });
  const runoffW = streetPad ? streetPad + 0.20 : 4.5;
  for (const side of [-1, 1]) {
    const rGeo = buildTrackRibbon(
      track, 0, track.totalLength, 1600,
      (sp) => (side === -1 ? [-(sp.hw + runoffW), -sp.hw] : [sp.hw, sp.hw + runoffW]),
      () => (side === -1 ? [-0.034, -0.018] : [-0.018, -0.034]),
      0.16,
      true
    );
    const m = new THREE.Mesh(rGeo, runoffMat);
    m.receiveShadow = true;
    world.add(m);
  }

  // Safe Terrain-Conforming Grass Verge Skirts:
  // - Caps inside corner width strictly below 0.58*R (prevents hairpin self-folds at T1/T2/T8/T10/T12!)
  // - Anchors outer edge to carved terrain elevation instead of extrapolating road banking (sp.ry * 35m!) skyward
  // - Explicitly clamps every vertex below any nearby non-adjacent track segment or Pit Lane corridor!
  const vergeTex = tex.grassMap.clone();
  vergeTex.repeat.set(1.2, 1.0);
  vergeTex.needsUpdate = true;
  const vergeMat = new THREE.MeshStandardMaterial({
    map: vergeTex,
    roughness: 0.96,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: 3,
    polygonOffsetUnits: 3,
  });
  _injectOrganicGrassShader(vergeMat);

  const clampBelowOtherTrack = (vx, vz, vy, ownerS) => {
    let y = vy;
    const total = track.totalLength;
    for (let j = 0; j < track.count; j++) {
      let ds = Math.abs(ownerS - track.sValues[j]);
      ds = Math.min(ds, total - ds);
      if (ds < 32) continue;
      const p = track.points[j];
      const dx = vx - p.x;
      const dz = vz - p.z;
      const d2 = dx * dx + dz * dz;
      const safeR = p.hw + 7.5;
      if (d2 < safeR * safeR) {
        const r = track.rights[j];
        const latJ = dx * r.x + dz * r.z;
        const otherY = p.y + latJ * r.y;
        const maxAllowed = otherY - 0.85;
        if (y > maxAllowed) y = maxAllowed;
      }
      // Keep pit lane corridor completely clear (supports both left -1 and right +1 pits!)
      const sj = track.sValues[j];
      if (isInPitWrapSpan(sj, pitCfg.ribbonStartS ?? 4060, (pitCfg.limitEndS ?? 222) + 65)) {
        const r = track.rights[j];
        const px = p.x + r.x * (pitSide * 20);
        const pz = p.z + r.z * (pitSide * 20);
        const pd2 = (vx - px) * (vx - px) + (vz - pz) * (vz - pz);
        if (pd2 < 14 * 14) {
          const maxPitY = p.y - 0.85;
          if (y > maxPitY) y = maxPitY;
        }
      }
    }
    return y;
  };

  // Two-Strip Flush Drivable Grass Corridor + Outer Bowl Embankment:
  // Strip 1 (hw+4.45m -> underneath barrier wall): stays FLUSH with physics ground plane (sp.y + sp.ry * lat)
  // so cars off-track NEVER float mid-air or mismatch a steeply plunging ditch!
  // Strip 2 (behind barrier wall -> bowl terrain): drops smoothly into carved Interlagos hills strictly outside walls!
  const buildStripMesh = (steps, samplePair) => {
    const positions = new Float32Array(steps * 2 * 3);
    const uvs = new Float32Array(steps * 2 * 2);
    const indices = [];
    const totalLen = track.totalLength;
    for (let i = 0; i < steps; i++) {
      const frac = i / steps;
      const s = wrapS(frac * totalLen, totalLen);
      const sp = track.sampleSmoothAtS(s);
      const [lx, ly, lz, rx, ry, rz] = samplePair(sp, s, frac);
      const vi = i * 6;
      positions[vi] = lx; positions[vi + 1] = ly; positions[vi + 2] = lz;
      positions[vi + 3] = rx; positions[vi + 4] = ry; positions[vi + 5] = rz;
      const ti = i * 4;
      const vCoord = frac * totalLen * 0.035;
      uvs[ti] = 0; uvs[ti + 1] = vCoord;
      uvs[ti + 2] = 1; uvs[ti + 3] = vCoord;
    }
    for (let i = 0; i < steps; i++) {
      const a = i * 2, b = a + 1;
      const c = ((i + 1) % steps) * 2, d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, vergeMat);
    mesh.receiveShadow = true;
    world.add(mesh);
  };

  for (const side of [-1, 1]) {
    const getWallDist = (sp, s) => {
      if (streetPad) {
        const pb = side === pitSide ? getStreetPitBlend(s) : 0;
        const target = side === -1 ? 13.0 : 14.0;
        return sp.hw + streetPad + pb * (target - streetPad);
      }
      const insideCurv = side * sp.curvature;
      const baseWall = side === -1
        ? sp.hw + (!isInterlagos && track.hasGravelAt(s, -1, 8.0) ? 22.2 : 13.0)
        : sp.hw + (track.hasGravelAt(s, 1, 8.0) ? 22.2 : 14.0);
      return insideCurv > 0.015
        ? Math.min(baseWall, Math.max(sp.hw + 8.5, 0.86 / insideCurv))
        : baseWall;
    };

    // Strip 1: Level drivable grass shoulder from green runoff edge right under the concrete barrier wall
    buildStripMesh(1080, (sp, s) => {
      const latIn = side * (sp.hw + (streetPad ? streetPad : 4.45));
      const latWall = side * (streetPad ? Math.max(sp.hw + streetPad + 0.08, getWallDist(sp, s)) : getWallDist(sp, s));
      const ix = sp.x + sp.rx * latIn;
      const iz = sp.z + sp.rz * latIn;
      const iy = sp.y + sp.ry * latIn - 0.042;
      const wx = sp.x + sp.rx * latWall;
      const wz = sp.z + sp.rz * latWall;
      const wy = sp.y + sp.ry * latWall - 0.065;
      return side === -1 ? [wx, wy, wz, ix, iy, iz] : [ix, iy, iz, wx, wy, wz];
    });

    // Strip 2: Outer embankment skirt strictly BEHIND the barrier walls sloping down into bowl terrain
    buildStripMesh(1080, (sp, s) => {
      const wallD = getWallDist(sp, s);
      const insideCurv = side * sp.curvature;
      const skirtW = streetPad ? 3.8 : 8.5;
      const outerD = insideCurv > 0.015
        ? Math.min(wallD + (streetPad ? 3.2 : 7.5), Math.max(wallD + 1.1, (streetPad ? 0.88 : 0.94) / insideCurv))
        : wallD + skirtW;
      const latWall = side * wallD;
      const latOut = side * outerD;
      const wx = sp.x + sp.rx * latWall;
      const wz = sp.z + sp.rz * latWall;
      const wy = sp.y + sp.ry * latWall - 0.065;
      const ox = sp.x + sp.rx * latOut;
      const oz = sp.z + sp.rz * latOut;
      const rawOuterY = Math.min(wy - 0.35, track.sampleTerrainElevation(ox, oz) - 0.08);
      const oy = clampBelowOtherTrack(ox, oz, rawOuterY, s);
      return side === -1 ? [ox, oy, oz, wx, wy, wz] : [wx, wy, wz, ox, oy, oz];
    });
  }

  // 4. Raised Beveled 3D Circuit Sawtooth Kerbs (dynamic per-circuit palette, shared exact height profile with physics!)
  const kerbMat = new THREE.MeshStandardMaterial({
    map: kerbTex,
    normalMap: tex.kerbNormal,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughness: 0.64,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  for (const k of track.kerbs || []) {
    const len = k.end >= k.start ? k.end - k.start : k.end + track.totalLength - k.start;
    const steps = Math.max(24, Math.round(len / 1.05));
    const kGeo = buildTrackRibbon(
      track, k.start, k.end, steps,
      (sp) => (k.side === -1 ? [-(sp.hw + k.width), -sp.hw + 0.12] : [sp.hw - 0.12, sp.hw + k.width]),
      (_, __, frac) => {
        const [hInner, hOuter] = track.getKerbHeights(frac);
        return k.side === -1 ? [hOuter, hInner] : [hInner, hOuter];
      },
      0.26,
      false
    );
    const km = new THREE.Mesh(kGeo, kerbMat);
    km.receiveShadow = true;
    km.castShadow = true;
    world.add(km);
  }

  // 5. Raked Quarry Gravel Trap Runoff Beds with Pebble NormalMap
  const gravelMat = new THREE.MeshStandardMaterial({
    map: tex.gravelMap,
    normalMap: tex.gravelNormal,
    normalScale: new THREE.Vector2(1.3, 1.3),
    roughness: 0.98,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  for (const g of track.gravel || []) {
    const steps = Math.max(16, Math.round((g.end - g.start) / 3.2));
    const gGeo = buildTrackRibbon(
      track, g.start, g.end, steps,
      (sp) =>
        g.side === -1
          ? [-(sp.hw + g.offset + g.width), -(sp.hw + g.offset)]
          : [sp.hw + g.offset, sp.hw + g.offset + g.width],
      () => [-0.01, -0.01],
      0.22,
      false
    );
    const gm = new THREE.Mesh(gGeo, gravelMat);
    gm.receiveShadow = true;
    world.add(gm);
  }

  // 6. Start/Finish Checkered Strip, Staggered Grid Boxes & DRS Activation Stripes
  const sfGeo = buildTrackRibbon(track, 0, 3.8, 2, (sp) => [-sp.hw + 0.3, sp.hw - 0.3], () => [0.02, 0.02], 0.26, false);
  const sfMesh = new THREE.Mesh(
    sfGeo,
    new THREE.MeshStandardMaterial({ map: tex.startLineMap, roughness: 0.72, polygonOffset: true, polygonOffsetFactor: -3 })
  );
  sfMesh.receiveShadow = true;
  world.add(sfMesh);

  const gridLineMat = new THREE.MeshBasicMaterial({ color: 0xeaf0f6 });
  for (let slot = 0; slot < 12; slot++) {
    const gs = wrapS(track.totalLength - 14 - slot * 8.0, track.totalLength);
    const lat = slot % 2 === 0 ? -2.2 : 2.2;
    const sp = track.sampleAtS(gs);
    const box = new THREE.Group();
    box.position.set(sp.x + sp.rx * lat, sp.y + sp.ry * lat + 0.026, sp.z + sp.rz * lat);
    box.rotation.order = 'YXZ';
    box.rotation.y = Math.atan2(sp.fx, sp.fz);
    box.rotation.x = -Math.asin(sp.fy);
    const frontBar = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 0.16), gridLineMat);
    frontBar.rotation.x = -Math.PI * 0.5;
    box.add(frontBar);
    for (const s of [-1, 1]) {
      const sideBar = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 1.35), gridLineMat);
      sideBar.rotation.x = -Math.PI * 0.5;
      sideBar.position.set(s * 1.1, 0, -0.68);
      box.add(sideBar);
    }
    world.add(box);
  }

  // Thick matte weathered white DRS activation lines + BIG upright perspective-elongated "DRS" tarmac lettering!
  const createDrsZoneTexture = (seed) => {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 512;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 1024, 512);

    const rng = mulberry32(seed);
    // Solid thick white activation line across the far edge (dz.start .. dz.start + 2.4m = 2.4 / 9.4 of 512px -> 131px!)
    ctx.fillStyle = 'rgba(238, 242, 246, 0.96)';
    ctx.fillRect(0, 0, 1024, 131);

    // Big bold upright "SM" + "STRAIGHT MODE" (2026 FIA Active Aero — replaces legacy DRS!)
    ctx.save();
    ctx.translate(512, 300);
    ctx.scale(1.24, 1.66);
    ctx.fillStyle = 'rgba(238, 242, 246, 0.88)';
    ctx.font = 'italic 900 170px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SM', 0, 0);
    ctx.restore();

    ctx.save();
    ctx.translate(512, 452);
    ctx.scale(1.12, 1.40);
    ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
    ctx.font = '800 36px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ACTIVE AERO', 0, 0);
    ctx.restore();

    // Subtle asphalt aggregate wear stippling so tarmac texture shows realistically through the paint
    for (let i = 0; i < 4800; i++) {
      const sx = Math.floor(rng() * 1024);
      const sy = Math.floor(rng() * 512);
      ctx.clearRect(sx, sy, 2, 2);
    }

    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };

  const drsSpan = 9.4; // 7.0m big "SM" tarmac lettering + 2.4m thick solid white activation bar
  const activeDrsStarts = (track.drsZones || []).filter((dz) => dz && dz.start > 0);
  activeDrsStarts.forEach((dz, idx) => {
    const drsPaintMat = new THREE.MeshStandardMaterial({
      map: createDrsZoneTexture(701 + idx * 37),
      transparent: true,
      depthWrite: false,
      roughness: 0.80,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    });
    const dGeo = buildTrackRibbon(
      track,
      dz.start - 7.0,
      dz.start + 2.4,
      4,
      (sp) => [-sp.hw + 0.25, sp.hw - 0.25],
      () => [0.027, 0.027],
      1 / drsSpan,
      false
    );
    const dMesh = new THREE.Mesh(dGeo, drsPaintMat);
    dMesh.receiveShadow = true;
    dMesh.renderOrder = 2;
    world.add(dMesh);
  });

  // Faint FIA sector timing lines with perspective-elongated painted S1, S2, S3 stencils across the asphalt
  const createSectorLineTexture = (label, seed) => {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 512;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 1024, 512);

    const rng = mulberry32(seed);
    ctx.fillStyle = 'rgba(238, 243, 250, 0.44)';
    const yMid = 256;
    const lineH = 26; // ~0.27m thin faint timing line across 5.4m stencil canvas
    // Faint continuous timing line broken cleanly around left, center & right sector stencils
    const spans = [
      [0, 112],
      [278, 412],
      [612, 746],
      [912, 1024],
    ];
    for (const [x0, x1] of spans) {
      ctx.fillRect(x0, yMid - lineH * 0.5, x1 - x0, lineH);
    }

    // Perspective-elongated faint weathered white stencils (readable at low T-CAM / COCKPIT grazing angles!)
    ctx.fillStyle = 'rgba(242, 246, 252, 0.56)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const drawStencil = (cx, fontPx, yScale) => {
      ctx.save();
      ctx.translate(cx, yMid + 4);
      ctx.scale(1.0, yScale);
      ctx.font = `italic 900 ${fontPx}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      ctx.fillText(label, 0, 0);
      ctx.restore();
    };
    drawStencil(195, 102, 2.35);
    drawStencil(512, 128, 2.55);
    drawStencil(829, 102, 2.35);

    // Subtle asphalt aggregate wear stippling so tarmac texture breathes naturally through the faint paint
    for (let i = 0; i < 6500; i++) {
      const sx = Math.floor(rng() * 1024);
      const sy = Math.floor(rng() * 512);
      ctx.clearRect(sx, sy, 2, 3);
    }

    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };

  const sectors = track.sectors || [];
  const sectorMarkings = [
    { label: 'S1', s: 6.8, seed: 101 },
    ...(sectors[1] ? [{ label: 'S2', s: sectors[1].start, seed: 202 }] : []),
    ...(sectors[2] ? [{ label: 'S3', s: sectors[2].start, seed: 303 }] : []),
  ];
  const secSpan = 5.4;
  for (const sm of sectorMarkings) {
    const secMat = new THREE.MeshStandardMaterial({
      map: createSectorLineTexture(sm.label, sm.seed),
      transparent: true,
      depthWrite: false,
      roughness: 0.88,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -5,
    });
    const sGeo = buildTrackRibbon(
      track,
      sm.s - secSpan * 0.5,
      sm.s + secSpan * 0.5,
      3,
      (sp) => [-sp.hw + 0.3, sp.hw - 0.3],
      () => [0.029, 0.029],
      1 / secSpan,
      false
    );
    const sMesh = new THREE.Mesh(sGeo, secMat);
    sMesh.receiveShadow = true;
    sMesh.renderOrder = 3;
    world.add(sMesh);
  }

  // 7. True Matte Weathered Concrete Safety Barriers (zero moving specular highlight blob & zero self-shadow cutoff!)
  const wallMat = new THREE.MeshStandardMaterial({
    map: tex.concreteWallMap,
    normalMap: tex.asphaltNormal,
    normalScale: new THREE.Vector2(0.22, 0.22),
    roughness: 0.96,
    metalness: 0.0,
    envMapIntensity: 0.22,
  });
  const getLeftOff = (sp, s) => {
    if (streetPad) {
      const pb = pitSide === -1 ? getStreetPitBlend(s) : 0;
      return -(sp.hw + streetPad + pb * (12.6 - streetPad));
    }
    const base = sp.hw + (!isInterlagos && track.hasGravelAt(s, -1, 8.0) ? 21.8 : 12.6);
    const inK = -sp.curvature;
    return -(inK > 0.032 && !isInterlagos ? Math.min(base, Math.max(sp.hw + 8.0, 0.74 / inK)) : base);
  };
  const getRightOff = (sp, s) => {
    if (streetPad) {
      const pb = pitSide === 1 ? getStreetPitBlend(s) : 0;
      return sp.hw + streetPad + pb * (13.6 - streetPad);
    }
    const base = sp.hw + (track.hasGravelAt(s, 1, 8.0) ? 21.8 : 13.6);
    const inK = sp.curvature;
    return inK > 0.032 && !isInterlagos ? Math.min(base, Math.max(sp.hw + 8.0, 0.74 / inK)) : base;
  };

  const lw = new THREE.Mesh(buildBarrierWall(track, 0, track.totalLength, 1080, getLeftOff, 1.18, true), wallMat);
  const rw = new THREE.Mesh(buildBarrierWall(track, 0, track.totalLength, 1080, getRightOff, 1.18, true), wallMat);
  // Receive real grandstand/bridge/tree shadows without thin-wall self-shadow step at the shadow-frustum edge!
  lw.castShadow = rw.castShadow = false;
  lw.receiveShadow = rw.receiveShadow = true;
  world.add(lw, rw);

  // Visible Wire Catch-Fence Mesh stretched between posts!
  const fenceMat = new THREE.MeshBasicMaterial({
    map: tex.fenceMap,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  world.add(
    new THREE.Mesh(buildFenceRibbon(track, 640, getLeftOff, 1.08, 3.55), fenceMat),
    new THREE.Mesh(buildFenceRibbon(track, 640, getRightOff, 1.08, 3.55), fenceMat)
  );

  // Catch-Fence Steel Posts (Instanced)
  const postGeo = new THREE.CylinderGeometry(0.055, 0.065, 3.65, 6);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.72, roughness: 0.34 });
  const postMatrices = [];
  const dummy = new THREE.Object3D();
  for (let s = 0; s < track.totalLength; s += 16) {
    const sp = track.sampleSmoothAtS(s);
    for (const side of [-1, 1]) {
      const off = side === -1 ? getLeftOff(sp, s) : getRightOff(sp, s);
      dummy.position.set(sp.x + sp.rx * off, sp.y + sp.ry * off + 1.85, sp.z + sp.rz * off);
      dummy.rotation.set(0, Math.atan2(sp.fx, sp.fz), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      postMatrices.push(dummy.matrix.clone());
    }
  }
  const postInst = new THREE.InstancedMesh(postGeo, postMat, postMatrices.length);
  postMatrices.forEach((m, i) => postInst.setMatrixAt(i, m));
  world.add(postInst);

  // Stacked Tecpro / Tire Barrier Walls outside braking zones (red/white alternating with dark inner tire seam!)
  const tireStackGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.96, 12);
  const redTireMat = new THREE.MeshStandardMaterial({ color: 0xcc2229, roughness: 0.72 });
  const whiteTireMat = new THREE.MeshStandardMaterial({ color: 0xebeef2, roughness: 0.72 });
  const redMatrices = [];
  const whiteMatrices = [];
  for (const g of track.gravel || []) {
    let idx = 0;
    for (let s = g.start; s <= g.end; s += 1.05) {
      const sp = track.sampleSmoothAtS(s);
      const off = g.side === -1 ? -(sp.hw + (isInterlagos ? 11.7 : 20.8)) : sp.hw + 20.8;
      dummy.position.set(sp.x + sp.rx * off, sp.y + sp.ry * off + 0.46, sp.z + sp.rz * off);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      if (Math.floor(idx / 3) % 2 === 0) redMatrices.push(dummy.matrix.clone());
      else whiteMatrices.push(dummy.matrix.clone());
      idx++;
    }
  }
  if (redMatrices.length) {
    const rInst = new THREE.InstancedMesh(tireStackGeo, redTireMat, redMatrices.length);
    redMatrices.forEach((m, i) => rInst.setMatrixAt(i, m));
    rInst.castShadow = rInst.receiveShadow = true;
    world.add(rInst);
  }
  if (whiteMatrices.length) {
    const wInst = new THREE.InstancedMesh(tireStackGeo, whiteTireMat, whiteMatrices.length);
    whiteMatrices.forEach((m, i) => wInst.setMatrixAt(i, m));
    wInst.castShadow = wInst.receiveShadow = true;
    world.add(wInst);
  }

  // 8. Authentic Pit Lane (left or right side!), Illuminated Recessed Garages & Race Control Tower
  _buildPitComplex(world, track, tex, circuitBoards);

  // 9. Start/Finish Steel Box-Truss FIA Gantry + Circuit Overhead Sponsor Bridges!
  const startLightMats = _buildStartGantry(world, track, tex, circuitBoards);
  for (const br of track.bridges || []) {
    const bTex = circuitBoards[br.boardKey] || circuitBoards.main;
    _buildOverheadBridge(world, track, br.s, bTex);
  }

  // 10. Structural Grandstands with Truss Roofs, Floodlights & Matte Crowds
  _buildGrandstands(world, track, tex);

  // 11. Prominent 150 / 100 / 50 Braking Distance Boards + DRS & Sponsor Boards
  _buildTracksideSignage(world, track, tex, circuitBoards);

  // 12. Extended 6000m Organic Bowl Terrain + Circuit Scenery (Interlagos Lakes/Skyline vs Imola Santerno/Villas!)
  _buildTerrainLakesAndSkyline(world, track, tex);

  // 13. Botanical Layered-Foliage Trees (Atlantic Forest / Ipê on Interlagos vs Cypress + Emilia Woodland on Imola!)
  _buildTrees(world, track, rng, tex);

  // 13b. Spatially-chunked lossless static geometry batching (collapses ~1,288 static world meshes -> ~100-140 draw calls!)
  _batchStaticWorldMeshes(world, startLightMats);

  // 14. Optional Dynamic Physics-Colored F1 Racing Line Overlay (OFF | CORNERS | FULL)
  const setRacingLineMode = _buildDynamicRacingLine(world, track);

  return { world, startLightMats, setRacingLineMode };
}

/**
 * Losslessly merges static world meshes sharing identical material, shadow flags & attributes inside 280 m spatial tiles
 * so WebGL draw calls drop by ~90% while preserving tight frustum culling for main, shadow & mirror cameras.
 */
function _batchStaticWorldMeshes(world, dynamicMats = []) {
  world.updateMatrixWorld(true);
  const dynSet = new Set(dynamicMats || []);
  const tileSize = 280;
  const groups = new Map();
  const sphere = new THREE.Sphere();
  const center = new THREE.Vector3();

  const collect = [];
  world.traverse((obj) => {
    if (!obj.isMesh || obj.isInstancedMesh || obj.isSkinnedMesh || !obj.visible) return;
    if (!obj.material || Array.isArray(obj.material) || dynSet.has(obj.material)) return;
    const g = obj.geometry;
    if (!g || !g.isBufferGeometry || !g.attributes.position || g.attributes.position.count === 0) return;
    // Skip negative-scale mirrored transforms so triangle winding never flips
    if (obj.matrixWorld.determinant() <= 1e-8) return;
    if (!g.boundingSphere) g.computeBoundingSphere();
    sphere.copy(g.boundingSphere).applyMatrix4(obj.matrixWorld);
    // Leave huge circuit-spanning ribbons/terrain untouched (already single draw calls)
    if (!Number.isFinite(sphere.radius) || sphere.radius > 165) return;
    collect.push({ obj, cx: sphere.center.x, cz: sphere.center.z });
  });

  for (let i = 0; i < collect.length; i++) {
    const { obj, cx, cz } = collect[i];
    const g = obj.geometry;
    const attrNames = Object.keys(g.attributes).sort();
    const attrSig = attrNames.map((n) => `${n}:${g.attributes[n].itemSize}`).join(',');
    const tx = Math.floor(cx / tileSize);
    const tz = Math.floor(cz / tileSize);
    const key = `${obj.material.uuid}|${obj.castShadow ? 1 : 0}|${obj.receiveShadow ? 1 : 0}|${obj.renderOrder}|${tx},${tz}|${attrSig}`;
    let list = groups.get(key);
    if (!list) {
      list = [];
      groups.set(key, list);
    }
    list.push(obj);
  }

  for (const items of groups.values()) {
    if (items.length < 2) continue;
    const baked = [];
    let ok = true;
    for (let i = 0; i < items.length; i++) {
      const m = items[i];
      const cloned = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      cloned.morphAttributes = {};
      cloned.applyMatrix4(m.matrixWorld);
      if (!cloned.attributes.position) {
        ok = false;
        cloned.dispose();
        break;
      }
      baked.push(cloned);
    }
    if (ok && baked.length >= 2) {
      const merged = mergeGeometries(baked, false);
      if (merged) {
        merged.computeBoundingSphere();
        merged.computeBoundingBox();
        const ref = items[0];
        const batchMesh = new THREE.Mesh(merged, ref.material);
        batchMesh.castShadow = ref.castShadow;
        batchMesh.receiveShadow = ref.receiveShadow;
        batchMesh.renderOrder = ref.renderOrder;
        world.add(batchMesh);
        for (let i = 0; i < items.length; i++) {
          items[i].parent?.remove(items[i]);
        }
      }
    }
    for (let i = 0; i < baked.length; i++) baked[i].dispose();
  }
  center.set(0, 0, 0);
}

/**
 * Builds an optional dynamic F1 2026 racing-line chevron overlay following the optimal minimum-curvature line.
 * Colors shift smoothly from emerald green (full throttle) -> amber/gold (lift / apex) -> vivid red (braking zone)
 * derived from actual v² downforce cornering & braking limits along Interlagos!
 */
function _buildDynamicRacingLine(world, track) {
  // Match asphaltGeo's exact 2150 longitudinal rings so vertices lie strictly coplanar with the tarmac (zero crest/dip hover!)
  const N = 2150;
  const totalLen = track.totalLength;
  const stepLen = totalLen / N;
  const samples = new Array(N);
  const curv = new Float64Array(N);

  for (let i = 0; i < N; i++) {
    samples[i] = track.sampleSmoothAtS((i / N) * totalLen);
  }
  for (let i = 0; i < N; i++) {
    const a = samples[(i - 3 + N) % N];
    const b = samples[i];
    const c = samples[(i + 3) % N];
    const ax = a.x + a.rx * a.racingLine, az = a.z + a.rz * a.racingLine;
    const bx = b.x + b.rx * b.racingLine, bz = b.z + b.rz * b.racingLine;
    const cx = c.x + c.rx * c.racingLine, cz = c.z + c.rz * c.racingLine;
    const v1x = bx - ax, v1z = bz - az;
    const v2x = cx - bx, v2z = cz - bz;
    const l1 = Math.hypot(v1x, v1z) || 1;
    const l2 = Math.hypot(v2x, v2z) || 1;
    curv[i] = Math.abs((v1x * v2z - v1z * v2x) / (l1 * l2)) / (0.5 * (l1 + l2));
  }

  // Forward power-limited & backward v² aero-braking speed profile along the racing line
  const vProf = new Float64Array(N);
  const m = 798, g = 9.81, muLat = 1.94, clA = 5.75, rho = 1.13;
  for (let i = 0; i < N; i++) {
    const k = Math.max(0.0003, curv[i]);
    const denom = m * k - 0.5 * muLat * rho * clA;
    let cv = denom > 0.05 ? Math.sqrt((muLat * m * g) / denom) : 92;
    cv *= 1 + Math.abs(samples[i].bank) * 0.65;
    vProf[i] = Math.min(90, Math.max(20.5, cv));
  }
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < N; i++) {
      const ni = (i + 1) % N;
      const v = Math.max(12, vProf[i]);
      const fDrive = Math.min(640000 / v, m * 13.0);
      const fDrag = 0.5 * rho * 1.22 * v * v;
      const fGrade = m * g * samples[i].fy;
      const aMax = Math.max(0.8, (fDrive - fDrag - fGrade) / m);
      vProf[ni] = Math.min(vProf[ni], Math.sqrt(v * v + 2 * aMax * stepLen));
    }
  }
  for (let pass = 0; pass < 3; pass++) {
    for (let i = N - 1; i >= 0; i--) {
      const nv = vProf[(i + 1) % N];
      const brakeG = 2.35 + nv * nv * 0.00027;
      const decel = Math.max(15, brakeG * g + g * samples[i].fy);
      vProf[i] = Math.min(vProf[i], Math.sqrt(nv * nv + 2 * decel * stepLen));
    }
  }

  // Smooth forward braking demand & corner visibility mask (for CORNERS-only mode!)
  const brakeHeat = new Float32Array(N);
  const cornerMask = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const v0 = vProf[i];
    const v1 = vProf[(i + 4) % N];
    const decel = (v0 * v0 - v1 * v1) / (2 * stepLen * 4); // m/s² (>0 braking!)
    const brakeFrac = Math.max(0, Math.min(1, (decel - 2.0) / 16.5));
    const apexLift = Math.max(0, Math.min(0.55, (curv[i] - 0.0055) / 0.022));
    brakeHeat[i] = Math.max(brakeFrac, apexLift);
    cornerMask[i] = decel > 1.6 || curv[i] > 0.0048 ? 1.0 : 0.0;
  }
  // Box-smooth both profiles so transitions from green -> amber -> red and corner fades are silky smooth!
  const smoothArr = (arr, radius) => {
    const out = new Float32Array(N);
    const inv = 1 / (radius * 2 + 1);
    for (let i = 0; i < N; i++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += arr[(i + k + N) % N];
      out[i] = sum * inv;
    }
    return out;
  };
  const heatS = smoothArr(smoothArr(brakeHeat, 7), 5);
  const maskS = smoothArr(smoothArr(cornerMask, 19), 13);

  // Stenciled tarmac-paint chevron texture pointing forward (+v -> canvas top y=0) — no floating neon halo!
  const texCanvas = document.createElement('canvas');
  texCanvas.width = 256;
  texCanvas.height = 512;
  const ctx = texCanvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 512);

  // Faint painted centerline guide seam (subtle weathered paint, NOT a bright glowing ribbon!)
  const sideGrad = ctx.createLinearGradient(0, 0, 256, 0);
  sideGrad.addColorStop(0.0, 'rgba(255,255,255,0)');
  sideGrad.addColorStop(0.30, 'rgba(255,255,255,0.035)');
  sideGrad.addColorStop(0.50, 'rgba(255,255,255,0.13)');
  sideGrad.addColorStop(0.70, 'rgba(255,255,255,0.035)');
  sideGrad.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = sideGrad;
  ctx.fillRect(0, 0, 256, 512);

  // Soft, gentle-angled rounded chevrons (curved apex + rounded tips + feathered stencil edge, pointing up = +s forward!)
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const cy of [144, 400]) {
    const drawArc = () => {
      ctx.beginPath();
      ctx.moveTo(56, cy + 16);
      ctx.quadraticCurveTo(128, cy - 42, 200, cy + 16);
    };
    // Subtle feathered outer paint halo for softer edges against sunlit tarmac
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 34;
    drawArc();
    ctx.stroke();
    // Main satin stencil stroke (gentler & less prominent than sharp hard polygons)
    ctx.strokeStyle = 'rgba(255,255,255,0.72)';
    ctx.lineWidth = 22;
    drawArc();
    ctx.stroke();
  }

  // Punch subtle micro-asphalt stone pore stippling so tarmac pebbles show right through the paint
  const rng = mulberry32(9026);
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 1800; i++) {
    const px = rng() * 256;
    const py = rng() * 512;
    const pr = 0.7 + rng() * 1.9;
    ctx.fillStyle = `rgba(0,0,0,${(0.14 + rng() * 0.34).toFixed(2)})`;
    ctx.fillRect(px, py, pr, pr);
  }
  ctx.globalCompositeOperation = 'source-over';

  const chevronTex = new THREE.CanvasTexture(texCanvas);
  chevronTex.colorSpace = THREE.SRGBColorSpace;
  chevronTex.wrapS = THREE.ClampToEdgeWrapping;
  chevronTex.wrapT = THREE.RepeatWrapping;
  chevronTex.anisotropy = 8;

  const positions = new Float32Array(N * 2 * 3);
  const normals = new Float32Array(N * 2 * 3);
  const uvs = new Float32Array(N * 2 * 2);
  const colorsFull = new Float32Array(N * 2 * 4);
  const colorsCorners = new Float32Array(N * 2 * 4);
  const indices = [];
  const halfW = 0.54; // sleek 1.08m wide painted guide strip
  const flushY = 0.005; // 5mm flush with road (down from 32mm hover!) — zero parallax gap!

  // Authentic matte/satin FIA road-paint pigments (lit by sun & shadowed by cars/trees/grandstands!)
  const cGreen = new THREE.Color(0x1fe070);
  const cAmber = new THREE.Color(0xffbe18);
  const cRed = new THREE.Color(0xf2303c);
  const tmpCol = new THREE.Color();

  for (let i = 0; i < N; i++) {
    const sp = samples[i];
    const latL = sp.racingLine - halfW;
    const latR = sp.racingLine + halfW;
    const vi = i * 6;
    positions[vi]     = sp.x + sp.rx * latL + sp.ux * flushY;
    positions[vi + 1] = sp.y + sp.ry * latL + sp.uy * flushY;
    positions[vi + 2] = sp.z + sp.rz * latL + sp.uz * flushY;
    positions[vi + 3] = sp.x + sp.rx * latR + sp.ux * flushY;
    positions[vi + 4] = sp.y + sp.ry * latR + sp.uy * flushY;
    positions[vi + 5] = sp.z + sp.rz * latR + sp.uz * flushY;

    normals[vi]     = sp.ux; normals[vi + 1] = sp.uy; normals[vi + 2] = sp.uz;
    normals[vi + 3] = sp.ux; normals[vi + 4] = sp.uy; normals[vi + 5] = sp.uz;

    const ti = i * 4;
    const vCoord = (i / N) * totalLen * 0.14;
    uvs[ti] = 0; uvs[ti + 1] = vCoord;
    uvs[ti + 2] = 1; uvs[ti + 3] = vCoord;

    const h = heatS[i];
    if (h < 0.45) {
      tmpCol.copy(cGreen).lerp(cAmber, h / 0.45);
    } else {
      tmpCol.copy(cAmber).lerp(cRed, (h - 0.45) / 0.55);
    }
    const alphaFull = 0.62 + h * 0.18;
    const alphaCorner = Math.min(1, maskS[i] * 1.45) * (0.64 + h * 0.18);

    const ci = i * 8;
    for (let k = 0; k < 2; k++) {
      colorsFull[ci + k * 4]     = tmpCol.r;
      colorsFull[ci + k * 4 + 1] = tmpCol.g;
      colorsFull[ci + k * 4 + 2] = tmpCol.b;
      colorsFull[ci + k * 4 + 3] = alphaFull;

      colorsCorners[ci + k * 4]     = tmpCol.r;
      colorsCorners[ci + k * 4 + 1] = tmpCol.g;
      colorsCorners[ci + k * 4 + 2] = tmpCol.b;
      colorsCorners[ci + k * 4 + 3] = alphaCorner;
    }
  }
  for (let i = 0; i < N; i++) {
    const a = i * 2, b = a + 1;
    const c = ((i + 1) % N) * 2, d = c + 1;
    indices.push(a, b, c, b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  const colAttrFull = new THREE.BufferAttribute(colorsFull, 4);
  const colAttrCorners = new THREE.BufferAttribute(colorsCorners, 4);
  geo.setAttribute('color', colAttrFull);
  geo.setIndex(indices);

  // Lit PBR road-paint material: receives car/tree/grandstand shadows & embeds into asphalt aggregate grain!
  const mat = new THREE.MeshStandardMaterial({
    map: chevronTex,
    vertexColors: true,
    transparent: true,
    roughness: 0.74,
    metalness: 0.03,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -4,
  });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPosRL;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWorldPosRL = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWorldPosRL;
        float hashRL(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noiseRL(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hashRL(i), hashRL(i + vec2(1.0, 0.0)), f.x), mix(hashRL(i + vec2(0.0, 1.0)), hashRL(i + vec2(1.0, 1.0)), f.x), f.y);
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        if (diffuseColor.a < 0.012) discard;
        // Isotropic world-space asphalt pebble micro-relief & tire-scuff wear so paint locks visually into the tarmac!
        float pebble = noiseRL(vWorldPosRL.xz * 26.0);
        float fineGrit = hashRL(floor(vWorldPosRL.xz * 52.0));
        float macroWear = noiseRL(vWorldPosRL.xz * 0.16);
        diffuseColor.rgb *= (0.86 + pebble * 0.22) * (0.93 + macroWear * 0.14);
        // Let deep asphalt stone crevices peek right through the painted layer
        float poreMask = smoothstep(0.10, 0.40, pebble * 0.75 + fineGrit * 0.25);
        diffuseColor.a *= (0.68 + 0.32 * poreMask) * (0.88 + 0.12 * macroWear);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor * (0.86 + pebble * 0.24), 0.56, 0.98);`
      );
  };

  const lineMesh = new THREE.Mesh(geo, mat);
  lineMesh.receiveShadow = true;
  lineMesh.visible = false;
  world.add(lineMesh);

  return (mode) => {
    if (mode === 'full') {
      geo.setAttribute('color', colAttrFull);
      lineMesh.visible = true;
    } else if (mode === 'corners') {
      geo.setAttribute('color', colAttrCorners);
      lineMesh.visible = true;
    } else {
      lineMesh.visible = false;
    }
  };
}

function _makePitSignTexture(topTxt, mainTxt, bgHex, accentHex, textHex = '#ffffff') {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 160;
  const g = c.getContext('2d');
  g.fillStyle = bgHex;
  g.fillRect(0, 0, 256, 160);
  g.strokeStyle = accentHex;
  g.lineWidth = 10;
  g.strokeRect(5, 5, 246, 150);
  g.fillStyle = accentHex;
  g.fillRect(0, 0, 256, 40);
  g.fillStyle = '#090d14';
  g.font = '900 20px -apple-system, sans-serif';
  g.textAlign = 'center';
  g.fillText(topTxt, 128, 28);
  g.fillStyle = textHex;
  g.font = '900 italic 66px -apple-system, sans-serif';
  g.fillText(mainTxt, 128, 124);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function _buildPitComplex(world, track, tex, circuitBoards) {
  const pitCfg = resolvePitConfig(track);
  const pitSide = pitCfg.side ?? -1; // -1 = LEFT (Interlagos), +1 = RIGHT (Imola / Silverstone)
  const trimPrimaryHex = track.theme?.trimPrimary ?? 0x00843d;
  const trimSecondaryHex = track.theme?.trimSecondary ?? 0xf2c300;
  const isRightPit = pitSide > 0;
  const yawFlip = isRightPit ? Math.PI : 0;

  // 1. Continuous Pit Lane Asphalt Ribbon (supports both left-side & right-side pit complexes!)
  const pitAsphaltGeo = buildTrackRibbon(
    track, pitCfg.ribbonStartS, pitCfg.exitRibbonEndS, 190,
    (sp, s) => getPitAsphaltEdges(sp, s, pitCfg),
    () => [0.014, 0.014],
    0.08,
    false
  );
  const pitRoad = new THREE.Mesh(
    pitAsphaltGeo,
    new THREE.MeshStandardMaterial({
      color: 0x2c3139,
      roughness: 0.84,
      normalMap: tex.asphaltNormal,
      normalScale: new THREE.Vector2(0.4, 0.4),
    })
  );
  pitRoad.receiveShadow = true;
  world.add(pitRoad);

  const whitePaintMat = new THREE.MeshBasicMaterial({ color: 0xf1f5f9 });

  // 2. Painted white Pit Fast-Lane Separation Line along garage apron
  const fastLineGeo = buildTrackRibbon(
    track, pitCfg.limitStartS - 2, pitCfg.limitEndS, 38,
    (sp) => orderLatPair(pitSide * (sp.hw + 6.95), pitSide * (sp.hw + 6.70)),
    () => [0.025, 0.025],
    1,
    false
  );
  world.add(new THREE.Mesh(fastLineGeo, whitePaintMat));

  // 3. Painted Pit Entry Gore Chevron Island (separates main straight edge from pit entry mouth)
  const goreStartS = Math.round(pitCfg.ribbonStartS + (pitCfg.limitStartS - pitCfg.ribbonStartS) * 0.43);
  {
    const gc = document.createElement('canvas');
    gc.width = 128;
    gc.height = 512;
    const gg = gc.getContext('2d');
    gg.fillStyle = '#0e6d39';
    gg.fillRect(0, 0, 128, 512);
    gg.strokeStyle = 'rgba(255,255,255,0.92)';
    gg.lineWidth = 18;
    for (let y = -128; y < 640; y += 64) {
      gg.beginPath();
      gg.moveTo(0, y);
      gg.lineTo(128, y + 72);
      gg.stroke();
    }
    const goreTex = new THREE.CanvasTexture(gc);
    goreTex.colorSpace = THREE.SRGBColorSpace;
    goreTex.wrapS = goreTex.wrapT = THREE.RepeatWrapping;
    const goreGeo = buildTrackRibbon(
      track, goreStartS, pitCfg.wallStartS, 20,
      (sp, s) => {
        const t = pitSmoothstep(goreStartS, pitCfg.wallStartS, s);
        return orderLatPair(pitSide * (sp.hw + 0.10 + 1.48 * t), pitSide * (sp.hw - 0.08));
      },
      () => [0.026, 0.026],
      0.16,
      false
    );
    world.add(new THREE.Mesh(goreGeo, new THREE.MeshBasicMaterial({ map: goreTex })));
  }

  // 4. Painted "PIT IN" entry guidance arrow decal on peel-off apron
  const decalStartS = goreStartS;
  const decalEndS = Math.min(pitCfg.limitStartS - 18, decalStartS + 58);
  {
    const ec = document.createElement('canvas');
    ec.width = 256;
    ec.height = 512;
    const eg = ec.getContext('2d');
    eg.clearRect(0, 0, 256, 512);
    eg.strokeStyle = 'rgba(255,255,255,0.88)';
    eg.lineWidth = 18;
    eg.lineCap = 'round';
    eg.lineJoin = 'round';
    for (const cy of [120, 220, 320]) {
      eg.beginPath();
      eg.moveTo(58, cy + 48);
      eg.lineTo(128, cy - 16);
      eg.lineTo(198, cy + 48);
      eg.stroke();
    }
    eg.fillStyle = '#ffd000';
    eg.font = '900 italic 60px -apple-system, sans-serif';
    eg.textAlign = 'center';
    eg.fillText('PIT IN', 128, 444);
    const entryTex = new THREE.CanvasTexture(ec);
    entryTex.colorSpace = THREE.SRGBColorSpace;
    entryTex.anisotropy = 4;
    const entryDecalGeo = buildTrackRibbon(
      track, decalStartS, decalEndS, 10,
      (sp, s) => {
        const t = pitSmoothstep(decalStartS, decalEndS, s);
        const cx = pitSide * (sp.hw + 4.3 + 0.9 * t);
        return [cx - 2.1, cx + 2.1];
      },
      () => [0.032, 0.032],
      1,
      false
    );
    const entryDecal = new THREE.Mesh(
      entryDecalGeo,
      new THREE.MeshBasicMaterial({ map: entryTex, transparent: true, depthWrite: false })
    );
    entryDecal.renderOrder = 3;
    world.add(entryDecal);
  }

  // 5. Pit Exit Outer Edge Line & Solid FIA White Blend Line
  const exitOuterLineGeo = buildTrackRibbon(
    track, pitCfg.limitEndS, pitCfg.exitBlendEndS, 92,
    (sp, s) => {
      const [e0, e1] = getPitAsphaltEdges(sp, s, pitCfg);
      const outerEdge = pitSide < 0 ? e0 : e1;
      return orderLatPair(outerEdge - pitSide * 0.14, outerEdge - pitSide * 0.36);
    },
    () => [0.025, 0.025],
    1,
    false
  );
  world.add(new THREE.Mesh(exitOuterLineGeo, whitePaintMat));

  // Solid FIA Pit Exit White Blend Line (extends past concrete divider wall)
  const exitBlendLineGeo = buildTrackRibbon(
    track, pitCfg.exitWallEndS - 2, pitCfg.exitBlendEndS, 28,
    (sp, s) => {
      const [e0, e1] = getPitAsphaltEdges(sp, s, pitCfg);
      const innerEdge = pitSide < 0 ? e1 : e0;
      return orderLatPair(innerEdge - pitSide * 0.12, innerEdge + pitSide * 0.18);
    },
    () => [0.028, 0.028],
    1,
    false
  );
  world.add(new THREE.Mesh(exitBlendLineGeo, whitePaintMat));

  // Soft FIA orange/white flexi-bollards along the pit exit blend zone
  {
    const bolGeo = new THREE.CylinderGeometry(0.065, 0.08, 0.72, 8);
    const bolMat = new THREE.MeshStandardMaterial({ color: 0xff5a1f, roughness: 0.45 });
    const bStart = pitCfg.exitWallEndS + 8;
    const bEnd = pitCfg.exitBlendEndS - 18;
    for (let bs = bStart; bs <= bEnd; bs += 11) {
      const bsp = track.sampleSmoothAtS(bs);
      const [e0, e1] = getPitAsphaltEdges(bsp, bs, pitCfg);
      const innerEdge = pitSide < 0 ? e1 : e0;
      const latB = innerEdge + pitSide * 0.04;
      const bm = new THREE.Mesh(bolGeo, bolMat);
      bm.position.set(bsp.x + bsp.rx * latB, bsp.y + bsp.ry * latB + 0.36, bsp.z + bsp.rz * latB);
      world.add(bm);
    }
  }

  // 6. FIA 80 KM/H Pit Speed Limit Start Line & SC Line 2 "LIMITER OFF" Line + Trackside Sign Boards!
  const makeTransverseLine = (sCenter, colorHex, widthM = 0.65) => {
    const geo = buildTrackRibbon(
      track, sCenter - widthM * 0.5, sCenter + widthM * 0.5, 2,
      (sp) => orderLatPair(pitSide * (sp.hw + 12.2), pitSide * (sp.hw + 1.65)),
      () => [0.031, 0.031],
      1,
      false
    );
    world.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: colorHex })));
  };
  makeTransverseLine(pitCfg.limitStartS, 0xffffff, 0.75);
  makeTransverseLine(pitCfg.limitStartS - 0.85, 0xe10600, 0.35);
  makeTransverseLine(pitCfg.limitEndS, 0xffffff, 0.75);
  makeTransverseLine(pitCfg.limitEndS + 0.85, 0x00e676, 0.38);

  const placePitBoard = (sPos, offFromWall, texMap) => {
    const bsp = track.sampleSmoothAtS(sPos);
    const grp = new THREE.Group();
    const lat = getPitWallOffset(bsp, sPos, pitCfg) + offFromWall;
    grp.position.set(bsp.x + bsp.rx * lat, bsp.y + bsp.ry * lat, bsp.z + bsp.rz * lat);
    grp.rotation.y = Math.atan2(bsp.fx, bsp.fz);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.35 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 2.8, 8), poleMat);
    pole.position.y = 1.4;
    grp.add(pole);
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(1.55, 0.96, 0.08),
      [
        poleMat, poleMat, poleMat, poleMat,
        new THREE.MeshBasicMaterial({ map: texMap }),
        new THREE.MeshBasicMaterial({ map: texMap }),
      ]
    );
    sign.position.y = 2.65;
    grp.add(sign);
    world.add(grp);
  };
  const limitInTex = _makePitSignTexture('PIT SPEED LIMIT', '80', '#111827', '#ffd000', '#ffffff');
  const limitOutTex = _makePitSignTexture('LIMITER OFF', 'GO!', '#052e16', '#00e676', '#ffffff');
  placePitBoard(pitCfg.limitStartS, pitSide * 0.05, limitInTex);
  placePitBoard(pitCfg.limitStartS, pitSide * 10.8, limitInTex);
  placePitBoard(pitCfg.limitEndS, pitSide * 0.05, limitOutTex);
  placePitBoard(pitCfg.limitEndS, pitSide * 10.4, limitOutTex);

  // 7. Painted "BOX #12" Player Target Stall + Subtle Rival Garage Bay Frames!
  {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 512;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(0, 140, 74, 0.28)';
    g.fillRect(0, 0, 256, 512);
    g.strokeStyle = '#00e676';
    g.lineWidth = 14;
    g.strokeRect(10, 10, 236, 492);
    g.fillStyle = '#ffd000';
    g.fillRect(26, 26, 204, 18); // front wheel stop line!
    g.fillStyle = 'rgba(255, 255, 255, 0.92)';
    g.font = '900 italic 44px -apple-system, sans-serif';
    g.textAlign = 'center';
    g.fillText('BOX #12', 128, 252);
    g.fillStyle = '#00e676';
    g.font = '800 21px -apple-system, sans-serif';
    g.fillText(
      track.id === 'monaco' ? 'MONACO GP'
        : track.id === 'monza' ? 'ITALIAN GP'
        : track.id === 'silverstone' ? 'BRITISH GP'
        : track.id === 'imola' ? 'IMOLA GP'
        : 'BRASIL GP',
      128,
      292
    );
    const boxTex = new THREE.CanvasTexture(c);
    boxTex.anisotropy = 4;
    const pitBoxGeo = buildTrackRibbon(
      track, pitCfg.playerBoxS - 4.5, pitCfg.playerBoxS + 4.5, 4,
      (sp) => orderLatPair(pitSide * (sp.hw + 11.1), pitSide * (sp.hw + 7.7)),
      () => [0.032, 0.032],
      1,
      false
    );
    const pitBoxMesh = new THREE.Mesh(
      pitBoxGeo,
      new THREE.MeshBasicMaterial({ map: boxTex, transparent: true, depthWrite: false })
    );
    pitBoxMesh.renderOrder = 3;
    world.add(pitBoxMesh);

    // Subtle white/yellow pit-stop target frames for the 9 staggered AI garage stalls
    const aiStopMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.45, depthWrite: false });
    for (const bs of pitCfg.aiBoxS || []) {
      const s0 = wrapS(bs - 3.6, track.totalLength);
      const s1 = wrapS(bs + 3.6, track.totalLength);
      const frontGeo = buildTrackRibbon(
        track, wrapS(bs + 2.8, track.totalLength), s1, 2,
        (sp) => orderLatPair(pitSide * (sp.hw + 10.9), pitSide * (sp.hw + 7.9)),
        () => [0.029, 0.029],
        1,
        false
      );
      const sideGeo = buildTrackRibbon(
        track, s0, s1, 2,
        (sp) => orderLatPair(pitSide * (sp.hw + 7.95), pitSide * (sp.hw + 7.75)),
        () => [0.029, 0.029],
        1,
        false
      );
      world.add(new THREE.Mesh(frontGeo, aiStopMat), new THREE.Mesh(sideGeo, aiStopMat));
    }
  }

  // 8. Extended Continuous Concrete Pit Divider Wall
  const pitWallGeo = buildBarrierWall(
    track, pitCfg.wallStartS, pitCfg.exitWallEndS, 145,
    (sp, s) => getPitWallOffset(sp, s, pitCfg),
    1.05,
    false
  );
  const pitWall = new THREE.Mesh(pitWallGeo, new THREE.MeshStandardMaterial({ map: tex.concreteWallMap, roughness: 0.68 }));
  pitWall.castShadow = pitWall.receiveShadow = true;
  world.add(pitWall);

  // Signature red/white FIA safety rail cap atop the pit exit wall
  {
    const capC = document.createElement('canvas');
    capC.width = 64;
    capC.height = 256;
    const capG = capC.getContext('2d');
    capG.fillStyle = '#e10600';
    capG.fillRect(0, 0, 64, 128);
    capG.fillStyle = '#f8fafc';
    capG.fillRect(0, 128, 64, 128);
    const capTex = new THREE.CanvasTexture(capC);
    capTex.colorSpace = THREE.SRGBColorSpace;
    capTex.wrapS = capTex.wrapT = THREE.RepeatWrapping;
    const capGeo = buildTrackRibbon(
      track, pitCfg.limitEndS, pitCfg.exitWallEndS, 80,
      (sp, s) => {
        const wOff = getPitWallOffset(sp, s, pitCfg);
        return [wOff - 0.25, wOff + 0.25];
      },
      () => [1.068, 1.068],
      0.16,
      false
    );
    world.add(new THREE.Mesh(capGeo, new THREE.MeshBasicMaterial({ map: capTex })));
  }

  // Team Pit-Wall Telemetry Consoles & Canopies
  const canopyColors = [0x008749, 0xd40c1e, 0xff7700, 0x0ea5e9, 0x1e293b];
  const screenGlow = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const standCount = pitCfg.standCount ?? 8;
  const standStartS = pitCfg.standStartS ?? 4205;
  const standStepS = pitCfg.standStepS ?? 38;
  for (let i = 0; i < standCount; i++) {
    const s = wrapS(standStartS + i * standStepS, track.totalLength);
    const sp = track.sampleAtS(s);
    const stand = new THREE.Group();
    const off = pitSide * (sp.hw + 2.2);
    stand.position.set(sp.x + sp.rx * off, sp.y + sp.ry * off, sp.z + sp.rz * off);
    stand.rotation.y = Math.atan2(sp.fx, sp.fz) + yawFlip;

    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(1.6, 0.14, 5.4),
      new THREE.MeshStandardMaterial({ color: canopyColors[i % canopyColors.length], roughness: 0.35 })
    );
    roof.position.y = 2.75;
    roof.castShadow = true;
    stand.add(roof);

    for (const pz of [-2.4, 2.4]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.8, 6), new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7 }));
      leg.position.set(0, 1.85, pz);
      stand.add(leg);
    }

    const desk = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.0, 5.0), new THREE.MeshStandardMaterial({ color: 0x1a202c, roughness: 0.5 }));
    desk.position.y = 1.25;
    stand.add(desk);

    const monitor = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.32, 3.8), screenGlow);
    monitor.position.set(-0.4, 1.9, 0);
    stand.add(monitor);
    world.add(stand);
  }

  // Multi-Story Pit Garage & Paddock Club Complex (RECESSED LIT BAYS + CIRCUIT TRIM COLORS!)
  const bldgMat = new THREE.MeshStandardMaterial({ color: isRightPit ? 0xcfd3d8 : 0xc2c9d2, roughness: 0.80, metalness: 0.05 });
  const pilasterMat = new THREE.MeshStandardMaterial({ color: 0x8f98a4, roughness: 0.86, metalness: 0.06 });
  const roofDarkMat = new THREE.MeshStandardMaterial({ color: 0x7c8693, roughness: 0.88 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    map: tex.pitGlassMap || null,
    color: 0xffffff,
    metalness: 0.68,
    roughness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.55,
  });
  const mullionMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.6, roughness: 0.3 });
  const trimPrimary = new THREE.MeshStandardMaterial({ color: trimPrimaryHex, roughness: 0.42 });
  const trimSecondary = new THREE.MeshStandardMaterial({ color: trimSecondaryHex, roughness: 0.42 });
  const garageBackMat = new THREE.MeshStandardMaterial({ color: 0x262d38, roughness: 0.85 });
  const garageLightMat = new THREE.MeshBasicMaterial({ color: 0xfff3d6 });
  const pitBoxPaint = new THREE.MeshBasicMaterial({ color: 0xffd000 });

  const garageCount = pitCfg.garageCount ?? 12;
  const garageStartS = pitCfg.garageStartS ?? 4165;
  const garageStepS = pitCfg.garageStepS ?? 26.8;
  for (let i = 0; i < garageCount; i++) {
    const s = wrapS(garageStartS + i * garageStepS, track.totalLength);
    const sp = track.sampleAtS(s);
    const seg = new THREE.Group();
    const off = pitSide * (sp.hw + 21.8);
    seg.position.set(sp.x + sp.rx * off, sp.y + sp.ry * off - 0.5, sp.z + sp.rz * off);
    seg.rotation.y = Math.atan2(sp.fx, sp.fz) + yawFlip;

    const upper = new THREE.Mesh(new THREE.BoxGeometry(16, 6.8, garageStepS), bldgMat);
    upper.position.y = 7.2;
    upper.castShadow = upper.receiveShadow = true;
    seg.add(upper);

    const lowerCore = new THREE.Mesh(new THREE.BoxGeometry(12.6, 3.8, garageStepS), garageBackMat);
    lowerCore.position.set(1.7, 1.9, 0);
    lowerCore.castShadow = lowerCore.receiveShadow = true;
    seg.add(lowerCore);

    for (const pz of [-13.0, -4.4, 4.4, 13.0]) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(3.4, 3.8, 1.2), bldgMat);
      pier.position.set(-6.3, 1.9, pz);
      pier.castShadow = true;
      seg.add(pier);
    }
    for (const bz of [-8.7, 0, 8.7]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.08, 4.8), garageLightMat);
      strip.position.set(-5.8, 3.65, bz);
      seg.add(strip);

      const boxLine = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.16), pitBoxPaint);
      boxLine.rotation.x = -Math.PI * 0.5;
      boxLine.position.set(-10.8, 0.55, bz - 2.6);
      seg.add(boxLine);
    }

    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.25, 3.4, garageStepS - 0.6), glassMat);
    glass.position.set(-8.04, 6.9, 0);
    seg.add(glass);
    const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(0.25, 2.8, garageStepS - 1.0), glassMat);
    rearGlass.position.set(8.04, 7.1, 0);
    seg.add(rearGlass);
    for (let mz = -12; mz <= 12; mz += 4) {
      const mul = new THREE.Mesh(new THREE.BoxGeometry(0.32, 3.5, 0.12), mullionMat);
      mul.position.set(-8.06, 6.9, mz);
      seg.add(mul);
    }
    for (const pz of [-13.0, -4.4, 4.4, 13.0]) {
      const rPil = new THREE.Mesh(new THREE.BoxGeometry(0.42, 6.8, 0.95), pilasterMat);
      rPil.position.set(8.08, 7.2, pz);
      seg.add(rPil);
    }

    const roofDeck = new THREE.Mesh(new THREE.BoxGeometry(15.6, 0.22, garageStepS), roofDarkMat);
    roofDeck.position.y = 10.71;
    roofDeck.receiveShadow = true;
    seg.add(roofDeck);

    for (const sx of [-8.18, 8.18]) {
      const gBand = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.72, garageStepS), trimPrimary);
      gBand.position.set(sx, 10.65, 0);
      seg.add(gBand);
      const yBand = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.24, garageStepS), trimSecondary);
      yBand.position.set(sx, 10.12, 0);
      seg.add(yBand);
    }

    const overhang = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.26, garageStepS), bldgMat);
    overhang.position.set(-9.9, 10.95, 0);
    overhang.castShadow = true;
    seg.add(overhang);

    world.add(seg);
  }

  // Iconic FIA Race Control & Podium Glass Tower at Start/Finish (s = 18)
  const sp0 = track.sampleAtS(18);
  const tower = new THREE.Group();
  const tOff = pitSide * (sp0.hw + 21.8);
  tower.position.set(sp0.x + sp0.rx * tOff, sp0.y + sp0.ry * tOff, sp0.z + sp0.rz * tOff);
  tower.rotation.y = Math.atan2(sp0.fx, sp0.fz) + yawFlip;

  const tCore = new THREE.Mesh(new THREE.BoxGeometry(11.5, 22.5, 13.5), bldgMat);
  tCore.position.y = 11.25;
  tCore.castShadow = true;
  tower.add(tCore);

  const tDeck = new THREE.Mesh(new THREE.BoxGeometry(14.8, 4.4, 16.0), glassMat);
  tDeck.position.set(-1.4, 19.6, 0);
  tower.add(tDeck);

  const balcony = new THREE.Mesh(new THREE.BoxGeometry(15.6, 0.45, 16.8), bldgMat);
  balcony.position.set(-1.4, 17.3, 0);
  tower.add(balcony);

  const tRoof = new THREE.Mesh(new THREE.BoxGeometry(16.2, 0.85, 17.2), trimPrimary);
  tRoof.position.set(-1.4, 22.25, 0);
  tower.add(tRoof);

  world.add(tower);

  // Paved Grey Asphalt Paddock Apron beneath the F1 Team Transporter Trailers!
  const paddockStartS = wrapS(garageStartS - 10, track.totalLength);
  const paddockEndS = wrapS(garageStartS + garageCount * garageStepS - 12, track.totalLength);
  const paddockApronGeo = buildTrackRibbon(
    track, paddockStartS, paddockEndS, 24,
    (sp) => orderLatPair(pitSide * (sp.hw + 62), pitSide * (sp.hw + 29)),
    () => [-0.35, -0.35],
    0.05,
    false
  );
  const paddockApron = new THREE.Mesh(
    paddockApronGeo,
    new THREE.MeshStandardMaterial({ color: 0x454b54, roughness: 0.92, metalness: 0.02 })
  );
  paddockApron.receiveShadow = true;
  world.add(paddockApron);

  // Decorative fascia banner on the Pit Complex exit end wall
  const spEnd = track.sampleAtS(wrapS(garageStartS + (garageCount - 1) * garageStepS, track.totalLength));
  const endSign = new THREE.Mesh(
    new THREE.PlaneGeometry(14.5, 2.5),
    new THREE.MeshBasicMaterial({ map: circuitBoards.alt })
  );
  const eOff = pitSide * (spEnd.hw + 21.8);
  endSign.position.set(
    spEnd.x + spEnd.rx * eOff + spEnd.fx * (garageStepS * 0.5 + 0.2),
    spEnd.y + spEnd.ry * eOff + 7.2,
    spEnd.z + spEnd.rz * eOff + spEnd.fz * (garageStepS * 0.5 + 0.2)
  );
  endSign.rotation.y = Math.atan2(spEnd.fx, spEnd.fz);
  world.add(endSign);

  // Paddock Team Transporter Trailers parked neatly on the paved Paddock Apron
  const trailerGeo = new THREE.BoxGeometry(2.6, 3.8, 13.5);
  const hvacGeo = new THREE.BoxGeometry(1.75, 0.42, 2.8);
  const hvacMat = new THREE.MeshStandardMaterial({ color: 0x262d36, roughness: 0.78, metalness: 0.25 });
  const trailerCols = [0xd6dce3, 0x283340, 0x454f5c, 0x7b8593, 0x1d242e, 0xa2abb6];
  const trailerMats = trailerCols.map(
    (col) => new THREE.MeshStandardMaterial({ color: col, roughness: 0.66, metalness: 0.18 })
  );
  for (let i = 0; i < 12; i++) {
    const s = wrapS(garageStartS + 10 + i * 24, track.totalLength);
    const sp = track.sampleAtS(s);
    const off = pitSide * (sp.hw + 44 + (i % 2) * 8);
    const tr = new THREE.Mesh(trailerGeo, trailerMats[i % trailerMats.length]);
    const tx = sp.x + sp.rx * off;
    const ty = sp.y + sp.ry * off + 1.55;
    const tz = sp.z + sp.rz * off;
    const ry = Math.atan2(sp.fx, sp.fz) + (i % 3 === 0 ? 0.04 : 0);
    tr.position.set(tx, ty, tz);
    tr.rotation.y = ry;
    tr.castShadow = true;
    world.add(tr);

    const hvac = new THREE.Mesh(hvacGeo, hvacMat);
    hvac.position.set(0, 2.08, 3.2);
    tr.add(hvac);
  }
}

function _buildStartGantry(world, track, tex, circuitBoards) {
  const sp = track.sampleAtS(1.8);
  const pitCfg = resolvePitConfig(track);
  const pitSide = pitCfg.side ?? -1; // -1 = LEFT (local +X), +1 = RIGHT (local -X)
  const g = new THREE.Group();
  g.position.set(sp.x, sp.y, sp.z);
  g.rotation.y = Math.atan2(sp.fx, sp.fz);

  // Place pit-side pillar directly atop the concrete pit divider wall (lat = pitSide*(hw + 1.40)),
  // keeping the entire pit fast lane & working lane 100% unobstructed on BOTH left & right pit circuits!
  const pitWallLegX = -pitSide * (sp.hw + 1.40);
  const oppLegX = pitSide * (sp.hw + 3.40);
  const minX = Math.min(pitWallLegX, oppLegX);
  const maxX = Math.max(pitWallLegX, oppLegX);
  const span = maxX - minX;
  const beamCenterX = 0.5 * (minX + maxX);
  const steel = new THREE.MeshStandardMaterial({ color: 0x1f2733, metalness: 0.78, roughness: 0.28 });

  const pitWallLeg = new THREE.Mesh(new THREE.BoxGeometry(0.58, 8.15, 0.85), steel);
  pitWallLeg.position.set(pitWallLegX, 1.02 + 4.075, 0);
  pitWallLeg.castShadow = true;
  g.add(pitWallLeg);

  const pitWallBase = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.18, 1.08), steel);
  pitWallBase.position.set(pitWallLegX, 1.04, 0);
  g.add(pitWallBase);

  const oppLeg = new THREE.Mesh(new THREE.BoxGeometry(0.75, 9.1, 0.85), steel);
  oppLeg.position.set(oppLegX, 4.55, 0);
  oppLeg.castShadow = true;
  g.add(oppLeg);

  // Structural box-truss beam frame bridging both pillars cleanly
  const beam = new THREE.Mesh(new THREE.BoxGeometry(span + 1.2, 1.95, 1.35), steel);
  beam.position.set(beamCenterX, 8.35, 0);
  beam.castShadow = true;
  g.add(beam);

  // Perfectly aspect-matched & centered padded GP banner
  const bannerW = Math.min(span - 2.0, 12.2);
  const bannerH = bannerW * (160 / 1024);
  const frontBanner = new THREE.Mesh(
    new THREE.PlaneGeometry(bannerW, bannerH),
    new THREE.MeshBasicMaterial({ map: circuitBoards.main })
  );
  frontBanner.position.set(0, 8.35, -0.69);
  frontBanner.rotation.y = Math.PI;
  g.add(frontBanner);

  const backBanner = new THREE.Mesh(
    new THREE.PlaneGeometry(bannerW, bannerH),
    new THREE.MeshBasicMaterial({ map: circuitBoards.alt })
  );
  backBanner.position.set(0, 8.35, 0.69);
  g.add(backBanner);

  // 5 Hooded FIA Starting Light Pods (4 vertical LED lenses each — DARK when lights go out, RED on grid!)
  const startLightMats = [];
  for (let i = 0; i < 5; i++) {
    const px = (i - 2) * 1.48;
    const pod = new THREE.Mesh(new THREE.BoxGeometry(0.56, 1.38, 0.36), steel);
    pod.position.set(px, 6.72, -0.35);
    g.add(pod);

    const hood = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.08, 0.52), steel);
    hood.position.set(px, 7.42, -0.45);
    g.add(hood);

    const lm = new THREE.MeshStandardMaterial({
      color: 0x1a0909,
      emissive: 0xff1118,
      emissiveIntensity: 3.2, // turns OFF (0.0) when player hits DRIVE ("LIGHTS OUT!")
      roughness: 0.2,
    });
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 2; col++) {
        const bulb = new THREE.Mesh(new THREE.CircleGeometry(0.095, 12), lm);
        bulb.position.set(px + (col === 0 ? -0.13 : 0.13), 6.45 + row * 0.32, -0.54);
        bulb.rotation.y = Math.PI;
        g.add(bulb);
      }
    }
    startLightMats.push(lm);
  }

  world.add(g);
  return startLightMats;
}

function _buildOverheadBridge(world, track, s, boardTex) {
  const sp = track.sampleAtS(s);
  const g = new THREE.Group();
  g.position.set(sp.x, sp.y, sp.z);
  g.rotation.y = Math.atan2(sp.fx, sp.fz);

  const span = sp.hw * 2 + 11.6;
  const steel = new THREE.MeshStandardMaterial({ color: 0x1e2632, metalness: 0.65, roughness: 0.35 });
  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(1.0, 8.6, 1.3), steel);
    leg.position.set(side * (span * 0.5), 4.3, 0);
    leg.castShadow = true;
    g.add(leg);
  }
  const deck = new THREE.Mesh(new THREE.BoxGeometry(span + 1.4, 2.35, 1.65), steel);
  deck.position.set(0, 8.0, 0);
  deck.castShadow = true;
  g.add(deck);

  const bw = Math.min(span - 2.4, 13.6);
  const bh = bw * (160 / 1024);
  const signF = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), new THREE.MeshBasicMaterial({ map: boardTex }));
  signF.position.set(0, 8.0, -0.84);
  signF.rotation.y = Math.PI;
  g.add(signF);

  const signB = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), new THREE.MeshBasicMaterial({ map: boardTex }));
  signB.position.set(0, 8.0, 0.84);
  g.add(signB);

  world.add(g);
}

function _buildGrandstands(world, track, tex) {
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xbec6cf, roughness: 0.88, metalness: 0.02 });
  // Matte weathered corrugated steel roofs (ZERO blinding #fff specular bloom blowout!)
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xc4ccd4, roughness: 0.88, metalness: 0.04 });
  const fasciaMat = new THREE.MeshStandardMaterial({ color: track.theme?.trimPrimary ?? 0x00843d, roughness: 0.45 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.72, roughness: 0.32 });
  // MATTE crowd material (roughness 0.96, metalness 0.0 — zero glossy wrapping paper!)
  const crowdMat = new THREE.MeshStandardMaterial({ map: tex.crowdMap, roughness: 0.96, metalness: 0.0 });
  const floodMat = new THREE.MeshBasicMaterial({ color: 0xfff8e6 });

  for (const gs of track.grandstands || []) {
    // Give tight curved corners wider outer offset & explicit arc spacing so ZERO roofs collide!
    const isCurvedSenna = gs.name.includes('Senna');
    const isCurved = isCurvedSenna ||
      gs.name.includes('Lago') ||
      gs.name.includes('Junção') ||
      gs.name.includes('Tamburello') ||
      gs.name.includes('Tosa') ||
      gs.name.includes('Acque') ||
      gs.name.includes('Rivazza');
    const span = gs.end >= gs.start ? gs.end - gs.start : gs.end + track.totalLength - gs.start;
    const segCount = isCurvedSenna ? 3 : Math.max(3, Math.round(span / (isCurved ? 38 : 26)));
    const segLen = span / segCount;
    const buildLen = isCurvedSenna ? 24.0 : isCurved ? segLen - 4.5 : segLen + 0.35; // +0.35 welds straight roofs seamlessly!
    const extraOffset = isCurvedSenna ? 9.5 : 0;

    for (let i = 0; i < segCount; i++) {
      const s = wrapS(gs.start + (i + 0.5) * segLen, track.totalLength);
      const sp = track.sampleAtS(s);
      const g = new THREE.Group();
      const off = gs.side * (sp.hw + gs.offset + extraOffset + gs.depth * 0.5);
      g.position.set(sp.x + sp.rx * off, sp.y + sp.ry * off - 0.7, sp.z + sp.rz * off);
      g.rotation.y = Math.atan2(sp.fx, sp.fz);

      const h = gs.tiers * 0.88 + 2.4;

      // Solid concrete foundation podium
      const base = new THREE.Mesh(new THREE.BoxGeometry(gs.depth, 2.4, buildLen), concreteMat);
      base.position.y = 1.2;
      base.castShadow = base.receiveShadow = true;
      g.add(base);

      // Front steel safety handrail along lower terrace edge
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.95, buildLen), steelMat);
      rail.position.set(gs.side > 0 ? gs.depth * 0.48 : -gs.depth * 0.48, 2.75, 0);
      g.add(rail);

      // Sloped matte spectator bank with concrete stair aisles
      const slopeLen = Math.hypot(gs.depth, h - 2.2);
      const slopeAng = Math.atan2(h - 2.2, gs.depth);
      const seating = new THREE.Mesh(new THREE.BoxGeometry(slopeLen, 0.85, buildLen - 0.2), crowdMat);
      seating.position.set(0, 2.2 + (h - 2.2) * 0.5, 0);
      seating.rotation.z = gs.side > 0 ? -slopeAng : slopeAng;
      seating.receiveShadow = true;
      g.add(seating);

      // Back concrete wind wall
      const backWall = new THREE.Mesh(new THREE.BoxGeometry(0.7, h, buildLen), concreteMat);
      backWall.position.set(gs.side > 0 ? -gs.depth * 0.5 : gs.depth * 0.5, h * 0.5, 0);
      backWall.castShadow = backWall.receiveShadow = true;
      g.add(backWall);

      // End gable walls ONLY on outermost bays (or spaced curved bays)
      if (isCurved || i === 0 || i === segCount - 1) {
        const tri = new THREE.Shape();
        tri.moveTo(-gs.depth * 0.5, 2.2);
        tri.lineTo(gs.depth * 0.5, 2.2);
        tri.lineTo(gs.side > 0 ? -gs.depth * 0.5 : gs.depth * 0.5, h);
        tri.closePath();
        const tGeo = new THREE.ExtrudeGeometry(tri, { depth: 0.45, bevelEnabled: false });
        if (isCurved || i === 0) {
          const w1 = new THREE.Mesh(tGeo, concreteMat);
          w1.position.z = -buildLen * 0.5;
          g.add(w1);
        }
        if (isCurved || i === segCount - 1) {
          const w2 = new THREE.Mesh(tGeo, concreteMat);
          w2.position.z = buildLen * 0.5 - 0.45;
          g.add(w2);
        }
      }

      // Structural Cantilevered Stadium Roof with Steel Trusses, Fascia Beam & Floodlight Pods!
      if (gs.roof) {
        const roofW = gs.depth + 5.8;
        const roof = new THREE.Mesh(new THREE.BoxGeometry(roofW, 0.55, buildLen), roofMat);
        roof.position.set(gs.side > 0 ? 1.8 : -1.8, h + 4.4, 0);
        roof.rotation.z = gs.side > 0 ? 0.13 : -0.13;
        roof.castShadow = true;
        g.add(roof);

        // Front emerald fascia trim beam along lip of canopy
        const fascia = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.85, buildLen), fasciaMat);
        fascia.position.set(gs.side > 0 ? roofW * 0.5 + 1.65 : -(roofW * 0.5 + 1.65), h + 5.75, 0);
        g.add(fascia);

        // Underside steel truss rafters + diagonal rear stanchions (every bay has 3 trusses!)
        for (const pz of [-buildLen * 0.36, 0, buildLen * 0.36]) {
          const rafter = new THREE.Mesh(new THREE.BoxGeometry(roofW - 0.8, 0.42, 0.24), steelMat);
          rafter.position.set(gs.side > 0 ? 1.8 : -1.8, h + 3.98, pz);
          rafter.rotation.z = gs.side > 0 ? 0.13 : -0.13;
          g.add(rafter);

          const col = new THREE.Mesh(new THREE.BoxGeometry(0.42, 5.2, 0.36), steelMat);
          col.position.set(gs.side > 0 ? -gs.depth * 0.46 : gs.depth * 0.46, h + 2.0, pz);
          col.castShadow = true;
          g.add(col);

          const brace = new THREE.Mesh(new THREE.BoxGeometry(0.22, 4.4, 0.22), steelMat);
          brace.position.set(gs.side > 0 ? -gs.depth * 0.24 : gs.depth * 0.24, h + 2.5, pz);
          brace.rotation.z = gs.side > 0 ? -0.65 : 0.65;
          g.add(brace);
        }

        // Subtle overhead stadium floodlight lamp bar
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.25, 2.2), floodMat);
        lamp.position.set(gs.side > 0 ? roofW * 0.45 + 1.5 : -(roofW * 0.45 + 1.5), h + 5.2, 0);
        g.add(lamp);
      }

      world.add(g);
    }
  }
}

function _buildTracksideSignage(world, track, tex, circuitBoards) {
  const postMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.65, roughness: 0.38 });
  const pitCfg = resolvePitConfig(track);
  const pitSide = pitCfg.side ?? -1;
  const isInterlagos = (track.theme?.scenery || 'interlagos') === 'interlagos';

  // Prominent Polystyrene Braking Distance Marker Boards (150m, 100m, 50m) before EVERY major corner!
  const distDefs = [
    { d: 150, map: circuitBoards.d150 },
    { d: 100, map: circuitBoards.d100 },
    { d: 50,  map: circuitBoards.d50 },
  ];
  for (const bz of track.brakingZones || []) {
    for (const dd of distDefs) {
      const s = wrapS(bz.turnInS - dd.d, track.totalLength);
      const sp = track.sampleAtS(s);
      const off = bz.side * (sp.hw + 2.8);
      const grp = new THREE.Group();
      grp.position.set(sp.x + sp.rx * off, sp.y + sp.ry * off, sp.z + sp.rz * off);
      grp.rotation.y = Math.atan2(sp.fx, sp.fz);

      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(2.15, 1.32, 0.16),
        new THREE.MeshBasicMaterial({ map: dd.map })
      );
      sign.position.y = 1.52;
      sign.castShadow = true;
      grp.add(sign);

      for (const px of [-0.75, 0.75]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.1, 6), postMat);
        post.position.set(px, 0.55, 0);
        grp.add(post);
      }
      world.add(grp);
    }
  }

  // DRS Activation Boards (kept opposite the pit lane if activation falls beside pit entry!)
  for (const dz of (track.drsZones || []).filter((z) => z && z.start > 0)) {
    const sp = track.sampleAtS(dz.start);
    const nearPit = isInPitWrapSpan(dz.start, pitCfg.ribbonStartS - 25, pitCfg.exitHandoffS + 25);
    const bSide = nearPit ? -pitSide : 1;
    const off = bSide * (sp.hw + 3.2);
    const grp = new THREE.Group();
    grp.position.set(sp.x + sp.rx * off, sp.y + sp.ry * off, sp.z + sp.rz * off);
    grp.rotation.y = Math.atan2(sp.fx, sp.fz);
    const sign = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.95, 0.16), new THREE.MeshBasicMaterial({ map: circuitBoards.drs }));
    sign.position.y = 1.85;
    grp.add(sign);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 1.6, 6), postMat);
    post.position.y = 0.8;
    grp.add(post);
    world.add(grp);
  }

  // Trackside Barrier Sponsor Hoardings flush on concrete wall face
  const streetPad = track.theme?.streetBarrierPad || 0;
  const isMonaco = (track.theme?.scenery || '') === 'monaco';
  const sponsorTexes = [circuitBoards.main, circuitBoards.alt, circuitBoards.pirelli, circuitBoards.event];
  const spGeo = new THREE.PlaneGeometry(streetPad ? 7.8 : 11.0, streetPad ? 1.02 : 1.25);
  let k = 0;
  for (let s = 80; s < track.totalLength - 40; s += (streetPad ? 52 : 46)) {
    // Skip inside Monaco's illuminated Louis II Tunnel
    if (isMonaco && s >= 1565 && s <= 1985) { k++; continue; }
    const sp = track.sampleAtS(s);
    const side = k % 2 === 0 ? 1 : -1;
    // Skip pit-wall open section on the pit side along Start/Finish
    if (side === pitSide && isInPitWrapSpan(s, pitCfg.ribbonStartS - 30, pitCfg.limitEndS + 30)) { k++; continue; }
    const off = streetPad
      ? side * (sp.hw + streetPad - 0.14)
      : side === -1
        ? -(sp.hw + (!isInterlagos && track.hasGravelAt(s, -1, 8) ? 21.3 : 12.22))
        : sp.hw + (track.hasGravelAt(s, 1, 8) ? 21.3 : 13.22);
    const panel = new THREE.Mesh(spGeo, new THREE.MeshBasicMaterial({ map: sponsorTexes[k % sponsorTexes.length], side: THREE.DoubleSide }));
    panel.position.set(sp.x + sp.rx * off, sp.y + sp.ry * off + 0.62, sp.z + sp.rz * off);
    panel.rotation.y = Math.atan2(sp.fx, sp.fz) + Math.PI * 0.5;
    world.add(panel);
    k++;
  }

  // Marshal Observation Huts (safety orange roofs around infield!)
  const hutBodyMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.7 });
  const hutRoofMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.5 });
  const hutList = isInterlagos
    ? [355, 650, 1410, 2060, 2450, 2740, 2970, 3260]
    : isMonaco
      ? [330, 740, 1080, 1420, 2110, 2410, 2860]
      : [600, 1140, 1680, 2190, 2660, 3300, 3760, 4120];
  for (const ms of hutList) {
    const sp = track.sampleAtS(ms);
    const hSide = isMonaco ? 1 : (!isInterlagos && track.hasGravelAt(ms, -1, 8) ? 1 : -1);
    const off = hSide * (streetPad ? sp.hw + streetPad + 2.3 : sp.hw + 15.8);
    const hut = new THREE.Group();
    hut.position.set(sp.x + sp.rx * off, sp.y + sp.ry * off, sp.z + sp.rz * off);
    hut.rotation.y = Math.atan2(sp.fx, sp.fz);
    const hb = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.5, 2.2), hutBodyMat);
    hb.position.y = 1.25;
    hb.castShadow = true;
    hut.add(hb);
    const hr = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.25, 2.7), hutRoofMat);
    hr.position.y = 2.6;
    hut.add(hr);
    world.add(hut);
  }
}

function _buildTerrainLakesAndSkyline(world, track, tex) {
  // 1. Extended 6000m x 6000m Non-Repeating Organic Bowl Terrain (ZERO horizon void cutoff!)
  const size = 6000;
  const segs = 180;
  const geo = new THREE.PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI * 0.5);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, track.sampleTerrainElevation(x, z));
  }
  geo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    map: tex.grassMap,
    roughness: 0.96,
    metalness: 0.0,
  });
  _injectOrganicGrassShader(terrainMat);
  const terrain = new THREE.Mesh(geo, terrainMat);
  terrain.receiveShadow = true;
  world.add(terrain);

  const scenery = track.theme?.scenery || 'interlagos';
  if (scenery === 'imola') {
    _buildImolaScenery(world, track);
    return;
  }
  if (scenery === 'silverstone') {
    _buildSilverstoneScenery(world, track);
    return;
  }
  if (scenery === 'monza') {
    _buildMonzaScenery(world, track);
    return;
  }
  if (scenery === 'monaco') {
    _buildMonacoScenery(world, track, tex);
    return;
  }

  // 2. Shimmering Guarapiranga & Billings Reservoirs ("Interlagos" = Between the Lakes!)
  const lakeMat = new THREE.MeshPhysicalMaterial({
    color: 0x165372,
    roughness: 0.09,
    metalness: 0.58,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.6,
  });
  // Eastern Billings Reservoir — clearly visible shimmering beyond Reta Oposta in aerial & bowl views!
  const lakeEast = new THREE.Mesh(new THREE.CircleGeometry(780, 48), lakeMat);
  lakeEast.rotation.x = -Math.PI * 0.5;
  lakeEast.scale.set(0.9, 1.35, 1);
  lakeEast.position.set(1120, 4.2, 80);
  world.add(lakeEast);

  // Southern / Western Guarapiranga Reservoir
  const lakeSouth = new THREE.Mesh(new THREE.CircleGeometry(720, 44), lakeMat);
  lakeSouth.rotation.x = -Math.PI * 0.5;
  lakeSouth.scale.set(1.4, 0.85, 1);
  lakeSouth.position.set(-420, 8.5, 1180);
  world.add(lakeSouth);

  // 3. Complete Elevated Closed-Loop Kartódromo Ayrton Senna & Infield Access Pad!
  const roadMat = new THREE.MeshStandardMaterial({ color: 0x3b424b, roughness: 0.9 });
  const kartBaseY = Math.max(
    track.sampleTerrainElevation(85, 310),
    track.sampleTerrainElevation(140, 310),
    track.sampleTerrainElevation(30, 310),
    track.sampleTerrainElevation(85, 350),
    track.sampleTerrainElevation(85, 270)
  ) + 0.55;
  const kartLawn = new THREE.Mesh(
    new THREE.CylinderGeometry(58, 63, 2.2, 32),
    new THREE.MeshStandardMaterial({ color: 0x3e6b36, roughness: 0.96 })
  );
  kartLawn.scale.set(1.32, 1, 0.82);
  kartLawn.position.set(85, kartBaseY - 1.15, 310);
  world.add(kartLawn);

  const kartOuter = new THREE.Mesh(new THREE.RingGeometry(31, 41, 36), roadMat);
  kartOuter.rotation.x = -Math.PI * 0.5;
  kartOuter.scale.set(1.38, 0.84, 1);
  kartOuter.position.set(85, kartBaseY + 0.02, 310);
  world.add(kartOuter);

  const kartInner = new THREE.Mesh(new THREE.RingGeometry(13, 21, 24), roadMat);
  kartInner.rotation.x = -Math.PI * 0.5;
  kartInner.position.set(104, kartBaseY + 0.04, 306);
  world.add(kartInner);

  const kartKerb = new THREE.Mesh(new THREE.RingGeometry(29.2, 31.0, 36), new THREE.MeshBasicMaterial({ color: 0xe63946 }));
  kartKerb.rotation.x = -Math.PI * 0.5;
  kartKerb.scale.set(1.38, 0.84, 1);
  kartKerb.position.set(85, kartBaseY + 0.03, 310);
  world.add(kartKerb);

  // 4. Dense Tiered São Paulo Urban Skyline (STRICTLY excluded from both lakes + natural atmospheric haze!)
  const bldgGeo = new THREE.BoxGeometry(1, 1, 1);
  const bldgMat = new THREE.MeshStandardMaterial({
    map: tex.skylineMap,
    roughness: 0.65,
    metalness: 0.18,
  });
  const rng = mulberry32(2026);
  const count = 320;
  const skyInst = new THREE.InstancedMesh(bldgGeo, bldgMat, count);
  const dummy = new THREE.Object3D();
  const cTmp = new THREE.Color();
  const bldgTones = [0xd4d8de, 0xbec5cf, 0xd8d0c4, 0xb3bdc9, 0xc9ccd2];

  for (let i = 0; i < count; i++) {
    const ang = -Math.PI * 1.12 + rng() * Math.PI * 1.65;
    const isPodium = i >= 180;
    const dist = isPodium ? (1020 + rng() * 540) : (1220 + rng() * 760);
    const x = Math.cos(ang) * dist;
    const z = Math.sin(ang) * dist - 140;
    // Strict lake exclusion with 180m shore buffer — ZERO towers inside Billings or Guarapiranga water!
    const inEastLake = Math.hypot((x - 1120) / 0.9, (z - 80) / 1.35) < 960 || (x > 460 && z > -650 && z < 880);
    const inSouthLake = Math.hypot((x + 420) / 1.4, (z - 1180) / 0.85) < 860;
    if (inEastLake || inSouthLake) {
      dummy.scale.set(0.001, 0.001, 0.001);
      dummy.position.set(0, -900, 0);
      dummy.updateMatrix();
      skyInst.setMatrixAt(i, dummy.matrix);
      cTmp.setHex(0xc4ccd4);
      skyInst.setColorAt(i, cTmp);
      continue;
    }
    const w = isPodium ? (26 + rng() * 34) : (16 + rng() * 24);
    const d = isPodium ? (24 + rng() * 32) : (16 + rng() * 22);
    const h = isPodium ? (18 + rng() * 28) : (42 + Math.pow(rng(), 1.45) * 155);
    const baseY = track.sampleTerrainElevation(x, z);
    dummy.position.set(x, baseY + h * 0.5 - 8, z);
    dummy.rotation.set(0, rng() * Math.PI, 0);
    dummy.scale.set(w, h, d);
    dummy.updateMatrix();
    skyInst.setMatrixAt(i, dummy.matrix);
    cTmp.setHex(bldgTones[Math.floor(rng() * bldgTones.length)]);
    skyInst.setColorAt(i, cTmp);
  }
  skyInst.instanceColor.needsUpdate = true;
  world.add(skyInst);
}

/** Authentic Northamptonshire airfield scenery for Silverstone: RAF heritage aprons, Tech Park hangars & hospitality pavilions! */
function _buildSilverstoneScenery(world, track) {
  // 1. Subtle weathered WWII RAF Silverstone crossed infield concrete runway aprons (tucked safely inside circuit!)
  const apronMat = new THREE.MeshStandardMaterial({ color: 0x5c636c, roughness: 0.94, metalness: 0.04 });
  const stripeMat = new THREE.MeshBasicMaterial({ color: 0xd8dee6 });
  const strips = [
    { x: 95,  z: 255, len: 390, w: 30, rotY: 0.42 },
    { x: 40,  z: 315, len: 320, w: 24, rotY: -0.96 },
  ];
  for (const st of strips) {
    const baseY = track.sampleTerrainElevation(st.x, st.z);
    const pad = new THREE.Mesh(new THREE.BoxGeometry(st.w, 0.35, st.len), apronMat);
    pad.position.set(st.x, baseY + 0.04, st.z);
    pad.rotation.y = st.rotY;
    pad.receiveShadow = true;
    world.add(pad);

    const cl = new THREE.Mesh(new THREE.PlaneGeometry(1.1, st.len * 0.86), stripeMat);
    cl.rotation.x = -Math.PI * 0.5;
    cl.rotation.z = -st.rotY;
    cl.position.set(st.x, baseY + 0.24, st.z);
    world.add(cl);
  }

  // 2. Silverstone Technology Park hangars & crisp white British GP hospitality marquees (2 lightweight InstancedMeshes!)
  const rng = mulberry32(19482);
  const items = [];
  for (let i = 0; i < 1600 && items.length < 130; i++) {
    const x = (rng() - 0.5) * 3200;
    const z = (rng() - 0.5) * 2900;
    let minD2 = Infinity;
    for (let k = 0; k < track.count; k += 2) {
      const p = track.points[k];
      const d2 = (x - p.x) ** 2 + (z - p.z) ** 2;
      if (d2 < minD2) minD2 = d2;
    }
    if (minD2 < 115 * 115 || minD2 > 1350 * 1350) continue;
    items.push({
      x,
      z,
      y: track.sampleTerrainElevation(x, z),
      w: 18 + rng() * 28,
      d: 14 + rng() * 24,
      h: 7.5 + rng() * 9.5,
      rot: rng() * Math.PI,
      isTent: rng() < 0.38,
    });
  }
  if (!items.length) return;
  const bodyGeo = new THREE.BoxGeometry(1, 1, 1);
  const bodyMat = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.16 });
  const roofGeo = new THREE.ConeGeometry(0.76, 0.42, 4);
  roofGeo.rotateY(Math.PI * 0.25);
  const roofMat = new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0.28 });

  const bodyInst = new THREE.InstancedMesh(bodyGeo, bodyMat, items.length);
  const roofInst = new THREE.InstancedMesh(roofGeo, roofMat, items.length);
  const dummy = new THREE.Object3D();
  const cBody = new THREE.Color();
  const cRoof = new THREE.Color();
  const hangarWalls = [0xdce3ec, 0xcbd5e1, 0xe2e8f0, 0xb8c4d2];
  const hangarRoofs = [0x334155, 0x1e3a5f, 0x475569, 0x64748b];

  items.forEach((it, idx) => {
    dummy.position.set(it.x, it.y + it.h * 0.5 - 1.2, it.z);
    dummy.rotation.set(0, it.rot, 0);
    dummy.scale.set(it.w, it.h, it.d);
    dummy.updateMatrix();
    bodyInst.setMatrixAt(idx, dummy.matrix);
    cBody.setHex(it.isTent ? 0xf8fafc : hangarWalls[idx % hangarWalls.length]);
    bodyInst.setColorAt(idx, cBody);

    dummy.position.set(it.x, it.y + it.h + it.h * 0.18 - 1.2, it.z);
    dummy.scale.set(it.w * 1.04, it.h * 0.55, it.d * 1.04);
    dummy.updateMatrix();
    roofInst.setMatrixAt(idx, dummy.matrix);
    cRoof.setHex(it.isTent ? (idx % 2 === 0 ? 0xf1f5f9 : 0x012169) : hangarRoofs[idx % hangarRoofs.length]);
    roofInst.setColorAt(idx, cRoof);
  });
  bodyInst.instanceColor.needsUpdate = true;
  roofInst.instanceColor.needsUpdate = true;
  world.add(bodyInst, roofInst);
}

/** Authentic Lombardy Royal Park scenery for Monza: 1955 Sopraelevata high-speed banking arcs, Serraglio overpass & villas! */
function _buildMonzaScenery(world, track) {
  const bankMat = new THREE.MeshStandardMaterial({ color: 0x868c94, roughness: 0.93, metalness: 0.04, side: THREE.DoubleSide });
  const pierMat = new THREE.MeshStandardMaterial({ color: 0x646b73, roughness: 0.92 });
  const stripeMat = new THREE.MeshBasicMaterial({ color: 0xdbe0e6 });

  // 1. Two weathered concrete 1955 Sopraelevata 30-deg high-speed banked oval arc monuments in open infield clearings
  const buildBankedArc = (cx, cz, radius, angStart, angEnd, segs = 26) => {
    const baseY = track.sampleTerrainElevation(cx, cz);
    const width = 16.5;
    const bankAngle = 0.48; // ~27.5° historic concrete banking slope!
    const pos = new Float32Array((segs + 1) * 2 * 3);
    const idx = [];
    for (let i = 0; i <= segs; i++) {
      const a = angStart + (i / segs) * (angEnd - angStart);
      const ca = Math.cos(a), sa = Math.sin(a);
      const rIn = radius - width * 0.5;
      const rOut = radius + width * 0.5;
      const vi = i * 6;
      pos[vi]     = cx + ca * rIn;  pos[vi + 1] = baseY + 1.1;                               pos[vi + 2] = cz + sa * rIn;
      pos[vi + 3] = cx + ca * rOut; pos[vi + 4] = baseY + 1.1 + Math.sin(bankAngle) * width; pos[vi + 5] = cz + sa * rOut;
      if (i < segs) {
        const p0 = i * 2, p1 = p0 + 1, p2 = p0 + 2, p3 = p0 + 3;
        idx.push(p0, p1, p2, p1, p3, p2);
      }
      if (i % 4 === 0) {
        const hPier = 1.1 + Math.sin(bankAngle) * width;
        const pier = new THREE.Mesh(new THREE.BoxGeometry(1.8, hPier, 2.2), pierMat);
        pier.position.set(cx + ca * (rOut - 1.2), baseY + hPier * 0.5 - 0.8, cz + sa * (rOut - 1.2));
        pier.rotation.y = -a;
        world.add(pier);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, bankMat);
    m.receiveShadow = true;
    world.add(m);
  };
  buildBankedArc(-95,  565, 92, -0.35, 1.95, 24); // South Sopraelevata tribute arc (minD > 165m from track!)
  buildBankedArc(-210, -560, 86, 2.55, 4.85, 24); // North Sopraelevata tribute arc (minD > 205m from track!)

  // 2. Iconic Historic Banking Overpass spanning high above Curva del Serraglio (s = 3290 m)!
  const spO = track.sampleAtS(3290);
  const overpass = new THREE.Group();
  overpass.position.set(spO.x, spO.y, spO.z);
  overpass.rotation.y = Math.atan2(spO.fx, spO.fz);
  const spanW = spO.hw * 2 + 34;
  const deck = new THREE.Mesh(new THREE.BoxGeometry(spanW, 1.35, 12.5), bankMat);
  deck.position.set(0, 8.2, 0);
  deck.rotation.x = 0.24; // characteristic tilted banking overpass silhouette!
  deck.castShadow = true;
  overpass.add(deck);
  const rail = new THREE.Mesh(new THREE.BoxGeometry(spanW, 0.75, 0.45), stripeMat);
  rail.position.set(0, 9.75, -5.8);
  overpass.add(rail);
  for (const sx of [-(spO.hw + 14.8), spO.hw + 14.8]) {
    const col = new THREE.Mesh(new THREE.BoxGeometry(2.6, 9.8, 10.5), pierMat);
    col.position.set(sx, 4.4, 0);
    col.castShadow = true;
    overpass.add(col);
  }
  world.add(overpass);

  // 3. Lombardy Royal Park villas & paddock pavilions strictly outside woodland perimeter
  const rng = mulberry32(19222);
  const villas = [];
  for (let i = 0; i < 1200 && villas.length < 95; i++) {
    const x = (rng() - 0.5) * 3200;
    const z = (rng() - 0.5) * 3000;
    let minD2 = Infinity;
    for (let k = 0; k < track.count; k += 2) {
      const p = track.points[k];
      const d2 = (x - p.x) ** 2 + (z - p.z) ** 2;
      if (d2 < minD2) minD2 = d2;
    }
    if (minD2 < 140 * 140 || minD2 > 1380 * 1380) continue;
    villas.push({
      x, z,
      y: track.sampleTerrainElevation(x, z),
      w: 14 + rng() * 18,
      d: 12 + rng() * 16,
      h: 7 + rng() * 9,
      rot: rng() * Math.PI,
    });
  }
  if (!villas.length) return;
  const bodyInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.78 }), villas.length);
  const roofGeo = new THREE.ConeGeometry(0.76, 0.45, 4);
  roofGeo.rotateY(Math.PI * 0.25);
  const roofInst = new THREE.InstancedMesh(roofGeo, new THREE.MeshStandardMaterial({ roughness: 0.76 }), villas.length);
  const dummy = new THREE.Object3D();
  const cTmp = new THREE.Color();
  const walls = [0xf2e6d0, 0xe8d5b7, 0xeadfd1, 0xdfd3c3];
  const roofs = [0xa84432, 0x943d2c, 0xb5533e, 0x823728];
  villas.forEach((v, i) => {
    dummy.position.set(v.x, v.y + v.h * 0.5 - 1.2, v.z);
    dummy.rotation.set(0, v.rot, 0);
    dummy.scale.set(v.w, v.h, v.d);
    dummy.updateMatrix();
    bodyInst.setMatrixAt(i, dummy.matrix);
    cTmp.setHex(walls[i % walls.length]);
    bodyInst.setColorAt(i, cTmp);
    dummy.position.set(v.x, v.y + v.h + v.h * 0.20 - 1.2, v.z);
    dummy.scale.set(v.w * 1.06, v.h * 0.55, v.d * 1.06);
    dummy.updateMatrix();
    roofInst.setMatrixAt(i, dummy.matrix);
    cTmp.setHex(roofs[i % roofs.length]);
    roofInst.setColorAt(i, cTmp);
  });
  bodyInst.instanceColor.needsUpdate = true;
  roofInst.instanceColor.needsUpdate = true;
  world.add(bodyInst, roofInst);
}

/** Authentic Principality of Monaco scenery: Azure Mediterranean Sea & Port Hercule, 22 Superyachts, Olympic Swimming Pool,
 *  illuminated 390m curved Tunnel Louis II with seaside colonnade arches, and tiered Belle Époque Monte-Carlo hillside towers! */
function _buildMonacoScenery(world, track, tex) {
  // 1. Shimmering Azure Mediterranean Sea & Port Hercule Harbor Basin (y = 2.6m — strictly 3.6m below lowest road at y = 6.2m!)
  const seaMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b7294,
    roughness: 0.08,
    metalness: 0.54,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.7,
  });
  const seaMesh = new THREE.Mesh(new THREE.PlaneGeometry(5200, 5200), seaMat);
  seaMesh.rotation.x = -Math.PI * 0.5;
  seaMesh.position.set(820, 2.6, 560);
  world.add(seaMesh);

  // 2. Stade Nautique Rainier III — Iconic Turquoise Olympic Swimming Pool beside Louis Chiron / Piscine (s = 2655, left/east quay!)
  const spPool = track.sampleAtS(2655);
  const poolGrp = new THREE.Group();
  const poolOff = -(spPool.hw + 19.2); // side = -1 faces East toward Port Hercule!
  poolGrp.position.set(spPool.x + spPool.rx * poolOff, 4.8, spPool.z + spPool.rz * poolOff);
  poolGrp.rotation.y = Math.atan2(spPool.fx, spPool.fz);
  const deckMesh = new THREE.Mesh(
    new THREE.BoxGeometry(22.5, 4.6, 56.0),
    new THREE.MeshStandardMaterial({ color: 0xe6e2d8, roughness: 0.84 })
  );
  deckMesh.position.y = -2.25;
  deckMesh.receiveShadow = true;
  poolGrp.add(deckMesh);
  const poolWater = new THREE.Mesh(
    new THREE.PlaneGeometry(17.2, 49.0),
    new THREE.MeshPhysicalMaterial({ color: 0x06b6d4, emissive: 0x084c61, emissiveIntensity: 0.35, roughness: 0.07, clearcoat: 1.0 })
  );
  poolWater.rotation.x = -Math.PI * 0.5;
  poolWater.position.y = 0.08;
  poolGrp.add(poolWater);
  const laneMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
  for (let lx = -6.0; lx <= 6.0; lx += 2.4) {
    const ln = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 47.0), laneMat);
    ln.rotation.x = -Math.PI * 0.5;
    ln.position.set(lx, 0.11, 0);
    poolGrp.add(ln);
  }
  world.add(poolGrp);

  // 3. Moored Port Hercule Superyachts (22 sleek white multi-deck yachts floating at sea y = 2.6m!)
  const hullMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.25, metalness: 0.14 });
  const teakMat = new THREE.MeshStandardMaterial({ color: 0xb68a5c, roughness: 0.72 });
  const yachtGlassMat = new THREE.MeshPhysicalMaterial({ color: 0x0f2942, roughness: 0.08, metalness: 0.78, clearcoat: 1.0 });
  const yachtSlots = [
    // Western quay row (facing Piscine / Tabac!)
    [-190, 58, 1.48, 1.15], [-182, 92, 1.52, 1.32], [-178, 128, 1.50, 1.05], [-175, 166, 1.55, 1.45],
    [-170, 206, 1.48, 1.22], [-164, 248, 1.52, 1.38], [-156, 290, 1.50, 1.10], [-142, 336, 1.45, 1.26],
    // Northern quay row (below Quai des États-Unis / Nouvelle Chicane!)
    [-112, 48, 0.18, 1.35], [-64, 52, 0.15, 1.18], [-14, 54, 0.22, 1.48], [42, 46, 0.28, 1.24],
    [102, 34, 0.34, 1.55], [164, 18, 0.42, 1.28],
    // Central marina & outer Riviera anchorage
    [-70, 155, 1.12, 1.65], [15, 175, 0.88, 1.85], [115, 145, 0.72, 1.42], [215, 125, 0.65, 1.95],
    [-40, 275, 1.25, 1.50], [72, 290, 0.95, 1.72], [185, 255, 0.80, 1.60], [290, 215, 0.55, 2.10],
  ];
  for (const [yx, yz, yRot, sc] of yachtSlots) {
    const yg = new THREE.Group();
    yg.position.set(yx, 2.6, yz);
    yg.rotation.y = yRot;
    yg.scale.setScalar(sc);
    const hull = new THREE.Mesh(new THREE.BoxGeometry(5.4, 2.2, 24.0), hullMat);
    hull.position.y = 0.85;
    yg.add(hull);
    const bow = new THREE.Mesh(new THREE.ConeGeometry(3.8, 7.2, 4), hullMat);
    bow.rotation.x = Math.PI * 0.5;
    bow.rotation.z = Math.PI * 0.25;
    bow.scale.set(1.0, 0.42, 1.0);
    bow.position.set(0, 1.05, 15.2);
    yg.add(bow);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(4.9, 0.22, 21.5), teakMat);
    deck.position.y = 2.02;
    yg.add(deck);
    const cabin1 = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.85, 13.5), hullMat);
    cabin1.position.set(0, 3.0, -1.2);
    yg.add(cabin1);
    const win1 = new THREE.Mesh(new THREE.BoxGeometry(4.32, 0.72, 11.2), yachtGlassMat);
    win1.position.set(0, 3.15, -0.5);
    yg.add(win1);
    const cabin2 = new THREE.Mesh(new THREE.BoxGeometry(3.3, 1.45, 8.2), hullMat);
    cabin2.position.set(0, 4.55, -2.0);
    yg.add(cabin2);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.18, 4.2, 6), hullMat);
    mast.position.set(0, 7.1, -2.2);
    yg.add(mast);
    world.add(yg);
  }

  // 4. Illuminated 390m Curved Tunnel Louis II (s = 1580..1970m) — cliff wall RIGHT (+1), seaside colonnade arches LEFT (-1)!
  const tunStart = 1580;
  const tunEnd = 1970;
  const tunSteps = 56;
  const tunH = 6.35;
  const tunDarkMat = new THREE.MeshStandardMaterial({ color: 0x262c34, roughness: 0.88, metalness: 0.06, side: THREE.DoubleSide });
  const tunExtMat = new THREE.MeshStandardMaterial({ color: 0x9aa2ac, roughness: 0.84, metalness: 0.05 });
  const tunLedMat = new THREE.MeshBasicMaterial({ color: 0xffd58e });

  // Solid rock-cliff right wall (+1) & continuous overhanging ceiling roof slab
  const rWallGeo = buildBarrierWall(track, tunStart, tunEnd, tunSteps, (sp) => sp.hw + 2.45, tunH, false);
  const rWall = new THREE.Mesh(rWallGeo, tunDarkMat);
  rWall.receiveShadow = true;
  world.add(rWall);

  const roofInGeo = buildTrackRibbon(
    track, tunStart, tunEnd, tunSteps,
    (sp) => [-(sp.hw + 2.65), sp.hw + 2.85],
    () => [tunH, tunH],
    0.1,
    false
  );
  const roofOutGeo = buildTrackRibbon(
    track, tunStart, tunEnd, tunSteps,
    (sp) => [-(sp.hw + 2.95), sp.hw + 3.45],
    () => [tunH + 1.25, tunH + 1.25],
    0.1,
    false
  );
  world.add(new THREE.Mesh(roofInGeo, tunDarkMat), new THREE.Mesh(roofOutGeo, tunExtMat));

  // Seaside upper lintel frieze beam (side = -1 facing open Mediterranean Sea!) + arched sea-view concrete colonnade pillars
  const lintelGeo = buildTrackRibbon(
    track, tunStart, tunEnd, tunSteps,
    (sp) => [-(sp.hw + 2.75), -(sp.hw + 2.25)],
    () => [tunH - 1.45, tunH],
    0.1,
    false
  );
  world.add(new THREE.Mesh(lintelGeo, tunExtMat));

  const ledStripGeo = buildTrackRibbon(
    track, tunStart + 6, tunEnd - 6, tunSteps,
    () => [-0.42, 0.42],
    () => [tunH - 0.14, tunH - 0.14],
    0.1,
    false
  );
  world.add(new THREE.Mesh(ledStripGeo, tunLedMat));

  const pillarGeo = new THREE.BoxGeometry(1.15, tunH, 1.55);
  const portalArchMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55 });
  const portalStripMat = new THREE.MeshBasicMaterial({ color: 0xce1126 });
  for (let i = 0; i <= tunSteps; i++) {
    const s = tunStart + (i / tunSteps) * (tunEnd - tunStart);
    const sp = track.sampleSmoothAtS(s);
    if (i % 2 === 0) {
      const pOff = -(sp.hw + 2.52);
      const pil = new THREE.Mesh(pillarGeo, tunExtMat);
      pil.position.set(sp.x + sp.rx * pOff, sp.y + sp.ry * pOff + tunH * 0.5, sp.z + sp.rz * pOff);
      pil.rotation.y = Math.atan2(sp.fx, sp.fz);
      world.add(pil);
    }
    if (i === 0 || i === tunSteps) {
      const hdr = new THREE.Group();
      hdr.position.set(sp.x, sp.y, sp.z);
      hdr.rotation.y = Math.atan2(sp.fx, sp.fz);
      const beam = new THREE.Mesh(new THREE.BoxGeometry(sp.hw * 2 + 6.6, 1.65, 1.4), portalArchMat);
      beam.position.y = tunH + 0.55;
      hdr.add(beam);
      const redBand = new THREE.Mesh(new THREE.BoxGeometry(sp.hw * 2 + 6.7, 0.28, 1.46), portalStripMat);
      redBand.position.y = tunH - 0.15;
      hdr.add(redBand);
      world.add(hdr);
    }
  }

  // 5. Tiered Monte-Carlo Belle Époque & Modern Luxury Cliffside Skyline (strictly on land north & west, ZERO towers in harbor!)
  const rng = mulberry32(19292);
  const bldgs = [];
  for (let i = 0; i < 3200 && bldgs.length < 245; i++) {
    const x = -1150 + rng() * 1950;
    const z = -1220 + rng() * 1850;
    // Exclude Port Hercule & open Mediterranean Sea completely!
    if ((x > -275 && z > -28) || (x > 372 && z > -510) || (z > 498 && x > -355)) continue;
    let minD2 = Infinity;
    for (let k = 0; k < track.count; k += 2) {
      const p = track.points[k];
      const d2 = (x - p.x) ** 2 + (z - p.z) ** 2;
      if (d2 < minD2) minD2 = d2;
    }
    if (minD2 < 40 * 40 || minD2 > 1180 * 1180) continue;
    const baseY = track.sampleTerrainElevation(x, z);
    if (baseY < 7.0) continue;
    const isHighRise = rng() < 0.36;
    bldgs.push({
      x, z, baseY,
      w: isHighRise ? (18 + rng() * 18) : (14 + rng() * 20),
      d: isHighRise ? (16 + rng() * 18) : (12 + rng() * 18),
      h: isHighRise ? (36 + rng() * 68) : (14 + rng() * 26),
      rot: rng() * Math.PI,
    });
  }
  if (!bldgs.length) return;
  const bldgMat = new THREE.MeshStandardMaterial({
    map: tex.skylineMap,
    roughness: 0.62,
    metalness: 0.16,
  });
  const skyInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), bldgMat, bldgs.length);
  const dummy = new THREE.Object3D();
  const cTmp = new THREE.Color();
  const rivieraPalette = [0xf5ebd6, 0xedd7bc, 0xf2e4ce, 0xe8c7a6, 0xdce4ed, 0xf8f3ea, 0xe5d3be];
  bldgs.forEach((b, i) => {
    dummy.position.set(b.x, b.baseY + b.h * 0.5 - 6.0, b.z);
    dummy.rotation.set(0, b.rot, 0);
    dummy.scale.set(b.w, b.h, b.d);
    dummy.updateMatrix();
    skyInst.setMatrixAt(i, dummy.matrix);
    cTmp.setHex(rivieraPalette[i % rivieraPalette.length]);
    skyInst.setColorAt(i, cTmp);
  });
  skyInst.instanceColor.needsUpdate = true;
  world.add(skyInst);
}

/** Authentic Emilia-Romagna scenery for Imola: winding Fiume Santerno river + terracotta-roofed hillside villas! */
function _buildImolaScenery(world, track) {
  // 1. Shimmering Fiume Santerno River Ribbon flowing East -> West north of the Start/Finish straight & Tamburello
  const riverSteps = 90;
  const xMin = -2200;
  const xMax = 2200;
  const halfRiverW = 46;
  const rPos = new Float32Array((riverSteps + 1) * 2 * 3);
  const rIdx = [];
  for (let i = 0; i <= riverSteps; i++) {
    const x = xMin + (i / riverSteps) * (xMax - xMin);
    const zCenter = -565 + Math.sin(x * 0.0028) * 32;
    const vi = i * 6;
    rPos[vi] = x; rPos[vi + 1] = 4.6; rPos[vi + 2] = zCenter - halfRiverW;
    rPos[vi + 3] = x; rPos[vi + 4] = 4.6; rPos[vi + 5] = zCenter + halfRiverW;
    if (i < riverSteps) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      rIdx.push(a, b, c, b, d, c);
    }
  }
  const riverGeo = new THREE.BufferGeometry();
  riverGeo.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
  riverGeo.setIndex(rIdx);
  riverGeo.computeVertexNormals();
  const riverMat = new THREE.MeshPhysicalMaterial({
    color: 0x1b647a,
    roughness: 0.11,
    metalness: 0.52,
    clearcoat: 1.0,
    clearcoatRoughness: 0.07,
    envMapIntensity: 1.5,
  });
  world.add(new THREE.Mesh(riverGeo, riverMat));

  // 2. Emilia-Romagna Stucco & Terracotta-Roofed Hillside Villas (2 ultra-light InstancedMeshes, 0 skyscrapers!)
  const rng = mulberry32(19532);
  const villas = [];
  for (let i = 0; i < 1600 && villas.length < 155; i++) {
    const x = (rng() - 0.5) * 2900;
    const z = (rng() - 0.5) * 2500 + 80;
    const santernoZ = -565 + Math.sin(x * 0.0028) * 32;
    if (Math.abs(z - santernoZ) < 84) continue; // keep out of Fiume Santerno water!

    let minD2 = Infinity;
    for (let k = 0; k < track.count; k += 3) {
      const p = track.points[k];
      const dx = x - p.x;
      const dz = z - p.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD2) minD2 = d2;
    }
    if (minD2 < 105 * 105 || minD2 > 1450 * 1450) continue;

    const y = track.sampleTerrainElevation(x, z);
    const w = 10 + rng() * 14;
    const d = 9 + rng() * 11;
    const h = 5.5 + rng() * 5.8;
    villas.push({ x, y, z, w, d, h, rot: rng() * Math.PI * 2 });
  }

  if (villas.length > 0) {
    const bodyGeo = new THREE.BoxGeometry(1, 1, 1);
    const bodyMat = new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0.02 });
    const roofGeo = new THREE.ConeGeometry(0.76, 1, 4);
    roofGeo.rotateY(Math.PI * 0.25);
    const roofMat = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0.04 });

    const bodyInst = new THREE.InstancedMesh(bodyGeo, bodyMat, villas.length);
    const roofInst = new THREE.InstancedMesh(roofGeo, roofMat, villas.length);
    const stuccoPalette = [0xe8d5b7, 0xdcc49c, 0xecdcc4, 0xd4b28a, 0xe3cbb0, 0xcab89d];
    const roofPalette = [0xa64b2a, 0xb85635, 0x943f23, 0xc2633e];
    const dummy = new THREE.Object3D();
    const cTmp = new THREE.Color();

    villas.forEach((v, i) => {
      dummy.position.set(v.x, v.y + v.h * 0.5 - 1.2, v.z);
      dummy.rotation.set(0, v.rot, 0);
      dummy.scale.set(v.w, v.h, v.d);
      dummy.updateMatrix();
      bodyInst.setMatrixAt(i, dummy.matrix);
      cTmp.setHex(stuccoPalette[i % stuccoPalette.length]);
      bodyInst.setColorAt(i, cTmp);

      const rH = 2.6 + (v.w + v.d) * 0.08;
      dummy.position.set(v.x, v.y + v.h - 1.2 + rH * 0.48, v.z);
      dummy.rotation.set(0, v.rot, 0);
      dummy.scale.set(v.w * 1.12, rH, v.d * 1.12);
      dummy.updateMatrix();
      roofInst.setMatrixAt(i, dummy.matrix);
      cTmp.setHex(roofPalette[i % roofPalette.length]);
      roofInst.setColorAt(i, cTmp);
    });
    bodyInst.instanceColor.needsUpdate = true;
    roofInst.instanceColor.needsUpdate = true;
    world.add(bodyInst, roofInst);
  }
}

/** World-space multi-octave botanical turf & Brazilian terracotta dirt variation (eliminates flat tiled green!) */
function _injectOrganicGrassShader(mat) {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPosG;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWorldPosG = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWorldPosG;
        float hashG(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noiseG(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hashG(i), hashG(i + vec2(1.0, 0.0)), f.x), mix(hashG(i + vec2(0.0, 1.0)), hashG(i + vec2(1.0, 1.0)), f.x), f.y);
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float gMacro = noiseG(vWorldPosG.xz * 0.0085) * 0.6 + noiseG(vWorldPosG.xz * 0.032) * 0.4;
        float gFine = noiseG(vWorldPosG.xz * 0.22);
        // Subtle mowed Interlagos lawn bands + warm dry São Paulo soil/straw pockets
        float mowBand = 0.96 + 0.04 * sin((vWorldPosG.x * 0.7 + vWorldPosG.z * 0.7) * 0.55);
        vec3 dryEarth = vec3(0.36, 0.31, 0.18);
        vec3 lushOlive = vec3(0.24, 0.36, 0.15);
        float dryMask = smoothstep(0.66, 0.90, gMacro) * 0.34;
        float shadeMask = smoothstep(0.36, 0.12, gMacro) * 0.28;
        diffuseColor.rgb = mix(diffuseColor.rgb, dryEarth, dryMask);
        diffuseColor.rgb = mix(diffuseColor.rgb, lushOlive * 0.68, shadeMask);
        diffuseColor.rgb *= mowBand * (0.86 + gFine * 0.26);`
      );
  };
}

function _buildTrees(world, track, rng, tex) {
  // Hyper-real botanical Atlantic Forest trees: sculpted tapered bark trunks + crossed alpha-masked leaf canopy cards!
  // Zero low-poly faceted crystal icosahedrons — just 2 fast InstancedMesh draw calls for 1,400 trees!
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.36, 4.2, 7);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x3d2e20, roughness: 0.96, metalness: 0.0 });

  // Curved crossed 3-plane botanical leaf-cluster geometry (looks lush from every horizontal & aerial angle!)
  const makeCanopyClusterGeo = () => {
    const planes = [];
    const specs = [
      [0, 0, 0, 0, 0, 0, 6.2, 6.0],
      [0, 0.15, 0, 0, Math.PI / 3, 0.12, 6.0, 5.8],
      [0, -0.1, 0, 0, -Math.PI / 3, -0.12, 6.0, 5.8],
      [0, 0.7, 0, Math.PI * 0.44, 0.4, 0, 5.6, 5.6], // angled top crown cap for aerial/elevated views!
    ];
    const positions = [], normals = [], uvs = [], indices = [];
    let vOff = 0;
    const mat4 = new THREE.Matrix4();
    const euler = new THREE.Euler();
    const vTmp = new THREE.Vector3();
    for (const [px, py, pz, rx, ry, rz, w, h] of specs) {
      euler.set(rx, ry, rz);
      mat4.makeRotationFromEuler(euler);
      mat4.setPosition(px, py, pz);
      const hw = w * 0.5, hh = h * 0.5;
      const corners = [
        [-hw, -hh, 0, 0, 0],
        [ hw, -hh, 0, 1, 0],
        [-hw,  hh, 0, 0, 1],
        [ hw,  hh, 0, 1, 1],
      ];
      for (const [cx, cy, cz, u, v] of corners) {
        vTmp.set(cx, cy, cz).applyMatrix4(mat4);
        positions.push(vTmp.x, vTmp.y, vTmp.z);
        // Spherical outward-biased crown normal so sunlit side glows warm & underside shades deeply!
        const nLen = Math.hypot(vTmp.x, vTmp.y + 1.8, vTmp.z) || 1;
        normals.push(vTmp.x / nLen, (vTmp.y + 1.8) / nLen, vTmp.z / nLen);
        uvs.push(u, v);
      }
      indices.push(vOff, vOff + 1, vOff + 2, vOff + 1, vOff + 3, vOff + 2);
      vOff += 4;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(indices);
    return g;
  };

  const canopyGeo = makeCanopyClusterGeo();
  const canopyMat = new THREE.MeshStandardMaterial({
    map: tex.foliageMap,
    alphaTest: 0.36,
    side: THREE.DoubleSide,
    roughness: 0.86,
    metalness: 0.0,
  });

  const sceneryKind = track.theme?.scenery || 'interlagos';
  const isImola = sceneryKind === 'imola';
  const isSilverstone = sceneryKind === 'silverstone';
  const isMonza = sceneryKind === 'monza';
  const isMonaco = sceneryKind === 'monaco';
  const isInterlagos = sceneryKind === 'interlagos';
  const targetTrees = isMonza ? 1520 : isMonaco ? 420 : isSilverstone ? 1150 : 1380;
  const candidates = [];
  const cypressCandidates = [];
  for (let i = 0; i < 5200 && candidates.length < targetTrees; i++) {
    const x = (rng() - 0.5) * (isSilverstone || isMonza ? 3000 : isMonaco ? 2400 : 2600);
    const z = (rng() - 0.5) * (isSilverstone || isMonza ? 2900 : isMonaco ? 2400 : 2400) + 40;

    let minD2 = Infinity;
    for (let k = 0; k < track.count; k += 2) {
      const p = track.points[k];
      const dx = x - p.x;
      const dz = z - p.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD2) minD2 = d2;
    }
    const minClear = isSilverstone ? 76 : isImola ? 64 : isMonza ? 60 : isMonaco ? 44 : 56;
    if (minD2 < minClear * minClear) continue;
    if (isImola) {
      const santernoZ = -565 + Math.sin(x * 0.0028) * 32;
      if (Math.abs(z - santernoZ) < 60) continue; // keep Fiume Santerno water clear of trees
      // Keep north paddock apron clear behind the right-side pit complex
      if (x > -240 && x < 590 && z < -360 && z > -465) continue;
    } else if (isSilverstone) {
      // Keep WWII RAF crossed infield runway aprons & Wing paddock apron open and unobstructed
      if (Math.hypot(x - 75, z - 285) < 230) continue;
    } else if (isMonza) {
      // Keep historic 1955 Sopraelevata infield banking arcs clear of trees
      if (Math.hypot(x + 95, z - 565) < 135) continue;
      if (Math.hypot(x + 210, z + 560) < 125) continue;
    } else if (isMonaco) {
      // Keep Port Hercule harbor & Mediterranean Sea completely clear of trees!
      if ((x > -280 && z > -35) || x > 365 || z > 495) continue;
    } else {
      if (Math.hypot(x - 85, z - 310) < 88) continue;
      if (Math.hypot((x - 1120) / 0.9, (z - 80) / 1.35) < 820) continue;
      if (Math.hypot((x + 420) / 1.4, (z - 1180) / 0.85) < 760) continue;
    }

    const y = track.sampleTerrainElevation(x, z);
    if (isMonaco && y < 7.5) continue;
    const scale = isMonza ? (0.92 + rng() * 1.05) : (0.78 + rng() * 0.96);
    if ((isImola || isMonza || isMonaco) && rng() < (isMonaco ? 0.34 : isMonza ? 0.14 : 0.22) && cypressCandidates.length < 280) {
      cypressCandidates.push({ x, y, z, scale: 0.9 + rng() * 0.85, rot: rng() * Math.PI * 2 });
    } else {
      candidates.push({ x, y, z, scale, rot: rng() * Math.PI * 2, isIpe: isInterlagos && rng() > 0.945 });
    }
  }

  // Iconic "Pinheirinho" landmark on Interlagos (inside Turn 9)
  const spT9 = track.sampleAtS(2445);
  const pinheirinho = !isInterlagos ? null : {
    x: spT9.x + spT9.rx * -34,
    y: track.sampleTerrainElevation(spT9.x + spT9.rx * -34, spT9.z + spT9.rz * -34),
    z: spT9.z + spT9.rz * -34,
    scale: 1.42,
    rot: 0.4,
    isIpe: false,
  };

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, candidates.length + (pinheirinho ? 1 : 0));
  const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, candidates.length * 2);
  canopies.castShadow = false;
  const pinCanopy = pinheirinho ? new THREE.InstancedMesh(canopyGeo, canopyMat, 2) : null;
  if (pinCanopy) pinCanopy.castShadow = true;

  const dummy = new THREE.Object3D();
  const cTmp = new THREE.Color();
  const leafPalette = isImola
    ? [0x8fae76, 0x769862, 0xa8be82, 0x678556, 0x99b37d, 0x5c784c]
    : [0xc2d8b4, 0x9ec094, 0xd8e0b0, 0x8bb084, 0xb2cc9e, 0x7ea076];

  candidates.forEach((c, i) => {
    dummy.position.set(c.x, c.y + 1.9 * c.scale, c.z);
    dummy.rotation.set(0, c.rot, 0);
    dummy.scale.set(c.scale, c.scale, c.scale);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);

    const layers = [
      [0, 5.1, 0, 1.16, 1.06],
      [Math.cos(c.rot) * 1.15, 3.85, Math.sin(c.rot) * 1.15, 0.92, 0.84],
    ];
    for (let k = 0; k < 2; k++) {
      const [ox, oy, oz, sx, sy] = layers[k];
      dummy.position.set(c.x + ox * c.scale, c.y + oy * c.scale, c.z + oz * c.scale);
      dummy.rotation.set(0, c.rot + k * 1.55, 0);
      dummy.scale.set(c.scale * sx, c.scale * sy, c.scale * sx);
      dummy.updateMatrix();
      const pi = i * 2 + k;
      canopies.setMatrixAt(pi, dummy.matrix);
      cTmp.setHex(c.isIpe ? 0xffd54a : leafPalette[(i + k) % leafPalette.length]);
      canopies.setColorAt(pi, cTmp);
    }
  });
  if (pinheirinho && pinCanopy) {
    dummy.position.set(pinheirinho.x, pinheirinho.y + 1.9 * pinheirinho.scale, pinheirinho.z);
    dummy.rotation.set(0, pinheirinho.rot, 0);
    dummy.scale.set(pinheirinho.scale, pinheirinho.scale, pinheirinho.scale);
    dummy.updateMatrix();
    trunks.setMatrixAt(candidates.length, dummy.matrix);
    const pinLayers = [
      [0, 5.1, 0, 1.16, 1.06],
      [Math.cos(pinheirinho.rot) * 1.15, 3.85, Math.sin(pinheirinho.rot) * 1.15, 0.92, 0.84],
    ];
    for (let k = 0; k < 2; k++) {
      const [ox, oy, oz, sx, sy] = pinLayers[k];
      dummy.position.set(pinheirinho.x + ox * pinheirinho.scale, pinheirinho.y + oy * pinheirinho.scale, pinheirinho.z + oz * pinheirinho.scale);
      dummy.rotation.set(0, pinheirinho.rot + k * 1.55, 0);
      dummy.scale.set(pinheirinho.scale * sx, pinheirinho.scale * sy, pinheirinho.scale * sx);
      dummy.updateMatrix();
      pinCanopy.setMatrixAt(k, dummy.matrix);
      cTmp.setHex(leafPalette[k]);
      pinCanopy.setColorAt(k, cTmp);
    }
    pinCanopy.instanceColor.needsUpdate = true;
    world.add(pinCanopy);
  }
  canopies.instanceColor.needsUpdate = true;
  world.add(trunks, canopies);

  // Tall slender Mediterranean Italian Cypress spires for Imola!
  if (cypressCandidates.length > 0) {
    const cypGeo = new THREE.ConeGeometry(1.55, 11.8, 7);
    const cypMat = new THREE.MeshStandardMaterial({ roughness: 0.90, metalness: 0.0 });
    const cypInst = new THREE.InstancedMesh(cypGeo, cypMat, cypressCandidates.length);
    const cypPalette = [0x264428, 0x2e4f2d, 0x203a23, 0x355832];
    cypressCandidates.forEach((c, i) => {
      const hScale = c.scale * (0.95 + (i % 5) * 0.07);
      dummy.position.set(c.x, c.y + 5.6 * hScale, c.z);
      dummy.rotation.set(0, c.rot, 0);
      dummy.scale.set(c.scale * 0.9, hScale, c.scale * 0.9);
      dummy.updateMatrix();
      cypInst.setMatrixAt(i, dummy.matrix);
      cTmp.setHex(cypPalette[i % cypPalette.length]);
      cypInst.setColorAt(i, cTmp);
    });
    cypInst.instanceColor.needsUpdate = true;
    world.add(cypInst);
  }
}
