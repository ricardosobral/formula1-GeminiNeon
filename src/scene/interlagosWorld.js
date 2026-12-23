import { wetGuide } from '../track/wetGuide.js';
import { runoffCentres } from '../track/rain.js';
import { legsBehindBarriers } from '../track/barrierLine.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { wrapS } from '../track/trackSpline.js';
import {
  resolvePitConfig,
  orderLatPair,
  isInPitWrapSpan,
  getPitAsphaltEdges,
  getPitWallOffset,
  getPitExitBlendLineOffset,
  pitSmoothstep,
} from '../track/pitLanePath.js';
import {
  buildMonacoScenery,
  buildMonacoCatchFences,
  createMonacoTerrainTexture,
  createMonacoSidewalkTexture,
} from './monacoScenery.js';
import { buildMonacoBarriers } from './monacoCity.js';
import { buildSilverstoneScenery } from './silverstoneScenery.js';
import { buildSpaScenery } from './spaScenery.js';
import {
  createMonzaArmcoTexture,
  buildCircuitCatchFences,
  buildMonzaOverheadBridge,
  buildMonzaScenery,
} from './monzaScenery.js';
import {
  createInterlagosBarrierTexture,
  buildInterlagosOverheadBridge,
  buildInterlagosScenery,
} from './interlagosScenery.js';
import { sampleMonacoWallPoint } from '../track/monacoChicane.js';
import { sampleMonzaWallPoint, isInMonzaOpenChicane } from '../track/monzaChicane.js';

// Installed only after WebGPU initialization. The WebGL path never imports TSL.
let gpuTrack = null;
export function setTrackShaders(shaders) {
  gpuTrack = shaders;
}

// Live and prewarming worlds can coexist. Keep each rain uniform and its
// auxiliary PBR paints with the owning group, not the shared circuit textures.
const roadWeather = new WeakMap();

function wettable(world, mat, gloss, darkening) {
  const { roughness } = mat;
  const color = mat.color.clone();
  const scale = mat.normalScale.clone();
  roadWeather.get(world).surfaces.push(amount => {
    mat.roughness = THREE.MathUtils.lerp(roughness, gloss, amount);
    mat.color.copy(color).multiplyScalar(1 - darkening * amount);
    mat.normalScale.copy(scale).multiplyScalar(1 - 0.56 * amount);
  });
}

export function setRoadRain(world, amount) {
  const state = roadWeather.get(world);
  if (!state) return;
  state.params.x = THREE.MathUtils.clamp(amount, 0, 1);
  for (const apply of state.surfaces) apply(state.params.x);
  state.updateGuide?.(state.params.x);
}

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

// Illustrative resurfacing on selected approaches. Metres from the start and
// signed fraction of road width from the left (-) or right (+) shoulder.
const REPAIRS = {
  interlagos: [[196, 238, 0.41], [1312, 1357, 0.32], [2625, 2648, -0.48]],
  imola: [[715, 766, 0.35], [2805, 2831, -0.43], [4150, 4209, 0.54]],
  silverstone: [[793, 827, -0.38], [1845, 1896, 0.47], [4921, 4960, -0.34]],
  monza: [[464, 554, -0.46], [1698, 1735, 0.34], [4674, 4740, -0.39]],
  monaco: [[135, 167, -0.52], [1206, 1227, 0.36], [2032, 2074, 0.45], [2891, 2913, -0.32]],
  spa: [[241, 309, -0.39], [2274, 2330, -0.48], [3728, 3760, 0.34], [6630, 6698, -0.44]],
};

function buildTrackRibbon(track, startS, endS, steps, getLeftRight, getYOffset, vScale = 0.08, closed = false, roadWear = false) {
  // Duplicate the finish ring: interpolating hundreds of UV repeats back to zero
  // across the last two metres used to blur the track limits at the start line.
  const count = steps + 1;
  const positions = new Float32Array(count * 2 * 3);
  const uvs = new Float32Array(count * 2 * 2);
  const wear = roadWear ? new Float32Array(count * 2 * 4) : null;
  const repairs = REPAIRS[track.id] || [];
  // Use the published corner speeds only as an art cue: longer, darker tyre
  // deposits into hairpins than into fast bends like Spa's Pouhon.
  const deposits = roadWear && track.brakingZones.map(({ turnInS }) => {
    const speed = track.getCornerAtS(turnInS + 35).speed ?? 160;
    const severity = 1 - pitSmoothstep(90, 275, speed);
    return { turnInS, reach: 74 + severity * 94, density: 0.46 + severity * 0.54 };
  });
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
    if (wear) {
      // Metres from the actual driving line, brake load, seamless lap coordinate.
      // Compute once at each ring, not once per pixel per braking zone.
      let load = 0.35 * pitSmoothstep(0.004, 0.027, Math.abs(sp.curvature));
      for (const zone of deposits) {
        const ahead = wrapS(zone.turnInS - s + 45, totalLen) - 45;
        if (ahead >= zone.reach) continue;
        const fade = 1 - pitSmoothstep(zone.reach * 0.4, zone.reach, ahead);
        load = Math.max(load, zone.density * pitSmoothstep(-45, 8, ahead) * fade);
      }
      const wi = i * 8;
      wear[wi] = latL - sp.racingLine;
      wear[wi + 4] = latR - sp.racingLine;
      wear[wi + 1] = wear[wi + 5] = load;
      wear[wi + 2] = wear[wi + 6] = frac;
      for (const [from, to, width] of repairs) {
        if (s >= from && s <= to) wear[wi + 3] = wear[wi + 7] = width;
      }
    }
    positions[vi] = lx;
    positions[vi + 1] = ly;
    positions[vi + 2] = lz;
    positions[vi + 3] = rx;
    positions[vi + 4] = ry;
    positions[vi + 5] = rz;

    const ti = i * 4;
    const vCoord = frac * (closed ? Math.round(span * vScale) : span * vScale);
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
  if (wear) geo.setAttribute('roadWear', new THREE.BufferAttribute(wear, 4));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  if (closed) {
    const normals = geo.attributes.normal;
    for (const i of [0, 1]) {
      const end = steps * 2 + i;
      const n = new THREE.Vector3().fromBufferAttribute(normals, i)
        .add(new THREE.Vector3().fromBufferAttribute(normals, end)).normalize();
      normals.setXYZ(i, n.x, n.y, n.z);
      normals.setXYZ(end, n.x, n.y, n.z);
    }
  }
  return geo;
}

/** Build a continuous solid extruded concrete/Armco barrier wall with outward-facing SPLIT hard normals & end-caps! */
function buildBarrierWall(track, startS, endS, steps, getOffset, height = 1.15, closed = false, getCustomPoint = null) {
  const count = closed ? steps : steps + 1;
  const capVerts = closed ? 0 : 8; // 4 start-cap + 4 end-cap unshared vertices for open walls
  // 6 unshared vertices per ring: [0:leftBot, 1:leftTop, 2:topLeft, 3:topRight, 4:rightTop, 5:rightBot]
  const positions = new Float32Array((count * 6 + capVerts) * 3);
  const normals = new Float32Array((count * 6 + capVerts) * 3);
  const uvs = new Float32Array((count * 6 + capVerts) * 2);
  const indices = [];
  const totalLen = track.totalLength;
  const span = closed ? totalLen : (endS >= startS ? endS - startS : endS + totalLen - startS);
  const halfThick = 0.24;

  let firstRing = null;
  let lastRing = null;

  for (let i = 0; i < count; i++) {
    const frac = i / steps;
    const s = wrapS(startS + frac * span, totalLen);
    const sp = track.sampleSmoothAtS(s);
    const custom = getCustomPoint ? getCustomPoint(sp, s) : null;

    let bx, by, bz, hrx, hrz;
    if (custom) {
      bx = custom.x;
      by = custom.y - 0.18;
      bz = custom.z;
      const hLen = Math.hypot(custom.rx, custom.rz) || 1;
      hrx = custom.rx / hLen;
      hrz = custom.rz / hLen;
    } else {
      const off = getOffset(sp, s);
      bx = sp.x + sp.rx * off;
      by = sp.y + sp.ry * off - 0.18;
      bz = sp.z + sp.rz * off;
      // Strictly horizontal flat normal for vertical concrete walls (stops overhead sun specular sliding down barriers!)
      const hLen = Math.hypot(sp.rx, sp.rz) || 1;
      hrx = sp.rx / hLen;
      hrz = sp.rz / hLen;
    }

    const p0 = [bx - hrx * halfThick, by, bz - hrz * halfThick];
    const p1 = [bx - hrx * halfThick, by + height, bz - hrz * halfThick];
    const p2 = [bx + hrx * halfThick, by + height, bz + hrz * halfThick];
    const p3 = [bx + hrx * halfThick, by, bz + hrz * halfThick];

    if (!closed) {
      if (i === 0) firstRing = { p0, p1, p2, p3, sp };
      if (i === count - 1) lastRing = { p0, p1, p2, p3, sp };
    }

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

  // CCW outward-facing winding: cross(b - a, c - a) matches [-hrx,0,-hrz], [0,+1,0], [+hrx,0,+hrz]!
  for (let i = 0; i < steps; i++) {
    const nI = (i + 1) % count;
    for (const k of [0, 2, 4]) {
      const a = i * 6 + k;
      const b = i * 6 + k + 1;
      const c = nI * 6 + k;
      const d = nI * 6 + k + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  // Solid start & end cap quads on open walls (e.g. pit divider wall, seawall, cliff retaining walls)
  if (!closed && firstRing && lastRing) {
    const writeQuad = (baseIdx, pts, nrm, flip) => {
      const qUvs = [[0, 1], [0, 0], [1, 0], [1, 1]];
      for (let q = 0; q < 4; q++) {
        const vi = (baseIdx + q) * 3;
        positions[vi] = pts[q][0];
        positions[vi + 1] = pts[q][1];
        positions[vi + 2] = pts[q][2];
        normals[vi] = nrm[0];
        normals[vi + 1] = nrm[1];
        normals[vi + 2] = nrm[2];
        const ti = (baseIdx + q) * 2;
        uvs[ti] = qUvs[q][0];
        uvs[ti + 1] = qUvs[q][1];
      }
      if (flip) indices.push(baseIdx, baseIdx + 2, baseIdx + 1, baseIdx, baseIdx + 3, baseIdx + 2);
      else indices.push(baseIdx, baseIdx + 1, baseIdx + 2, baseIdx, baseIdx + 2, baseIdx + 3);
    };
    const f0 = firstRing.sp;
    const f1 = lastRing.sp;
    // Start cap faces -f; cross(p1-p0, p2-p0) = cross(+Y, +r) = +f, so flip=true faces -f!
    writeQuad(count * 6, [firstRing.p0, firstRing.p1, firstRing.p2, firstRing.p3], [-f0.fx, 0, -f0.fz], true);
    // End cap faces +f (flip=false)
    writeQuad(count * 6 + 4, [lastRing.p0, lastRing.p1, lastRing.p2, lastRing.p3], [f1.fx, 0, f1.fz], false);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  // Capture the foot before sponsor atlases remap V. Normalized bytes keep
  // the contact gradient cheap even on the long continuous walls.
  // WebGPU unorm8x4 needs a four-byte stride; leave alpha opaque.
  const shade = new Uint8Array(positions.length / 3 * 4).fill(255);
  for (let i = 0; i < positions.length / 3; i++) {
    if (uvs[i * 2 + 1]) shade.fill(161, i * 4, i * 4 + 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(shade, 4, true));
  geo.setIndex(indices);
  return geo;
}

/** Build a continuous semi-transparent vertical catch-fence ribbon above barriers */
function buildFenceRibbon(track, steps, getOffset, baseH = 1.05, topH = 3.55) {
  const count = steps + 1;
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
    if (obj.isInstancedMesh) obj.dispose(); // release per-batch matrices and instance colours on circuit switches
    if (obj.geometry && !disposedGeos.has(obj.geometry)) {
      disposedGeos.add(obj.geometry);
      obj.geometry.dispose?.();
    }
    if (Array.isArray(obj.material)) obj.material.forEach(disposeMat);
    else if (obj.material) disposeMat(obj.material);
  });
}

/** Builds the circuit in one go and puts it in the scene. */
export function buildInterlagosWorld(scene, track, tex) {
  const steps = worldSteps(track, tex);
  let r = steps.next();
  while (!r.done) r = steps.next();
  scene.add(r.value.world);
  return r.value;
}

/** Builds the circuit a piece at a time, pausing at every `yield`, so that a live picture can go on in between. */
export function* worldSteps(track, tex) {
  const world = new THREE.Group();
  const rng = mulberry32(
    track.id === 'monaco' ? 1929
      : track.id === 'monza' ? 1922
      : track.id === 'silverstone' ? 1948
      : track.id === 'imola' ? 1953
      : track.id === 'spa' ? 1921
      : 1940
  );
  const pitCfg = resolvePitConfig(track);
  const pitSide = pitCfg.side ?? -1;
  const isInterlagos = (track.theme?.scenery || 'interlagos') === 'interlagos';
  const isMonzaScene = (track.theme?.scenery || '') === 'monza';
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

  const isMonacoScene = (track.theme?.scenery || '') === 'monaco';
  yield;
  // 1. Main Banked Asphalt Ribbon (2150 C1 Catmull-Rom segments = ~2.0m arcs -> silky-smooth white lines at every hairpin!)
  const asphaltGeo = buildTrackRibbon(
    track, 0, track.totalLength, 2150,
    (sp) => [-sp.hw, sp.hw],
    () => [0, 0],
    0.072,
    true,
    true
  );
  let asphaltMat = new THREE.MeshStandardMaterial({
    map: tex.asphaltMap,
    normalMap: tex.asphaltNormal,
    normalScale: new THREE.Vector2(0.38, 0.38),
    roughnessMap: tex.asphaltRough,
    roughness: 0.95,
    metalness: 0,
    envMapIntensity: 1.15,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
  // Keep the grain in the mipmapped normal map. Broad wear + spline-aligned rubbered-in racing line &
  // braking zones shade in-place without extra transparent ribbons or sub-pixel glints.
  const roadRain = new THREE.Vector3(0, track.totalLength, track.id === 'monaco' ? 1 : 0);
  roadWeather.set(world, { params: roadRain, surfaces: [] });
  const basins = new THREE.Vector4(...runoffCentres(track.id));
  if (gpuTrack) asphaltMat = gpuTrack.asphalt(asphaltMat, roadRain, basins);
  else asphaltMat.onBeforeCompile = (shader) => {
    shader.uniforms.roadRain = { value: roadRain };
    shader.uniforms.basins = { value: basins };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 roadWear;\nvarying vec3 vWorldPosA;\nvarying vec4 vRoadWearA;\nvarying vec2 vAsphaltUv;\nvarying float vViewDistA;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvWorldPosA = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvRoadWearA = roadWear;\nvAsphaltUv = uv;\nvViewDistA = -(modelViewMatrix * vec4(transformed, 1.0)).z;'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 roadRain;
        uniform vec4 basins;
        varying vec3 vWorldPosA;
        varying vec4 vRoadWearA;
        varying vec2 vAsphaltUv;
        varying float vViewDistA;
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
        float uA = vAsphaltUv.x;
        float surfaceA = smoothstep(0.032, 0.065, min(uA, 1.0 - uA));
        float repairA = smoothstep(0.49, 0.51, abs(uA - 0.5 + vRoadWearA.w)) * surfaceA;
        float latA = abs(vRoadWearA.x + (macroA - 0.5) * 0.38);
        float brakeA = vRoadWearA.y;
        float pathA = 1.0 - smoothstep(0.9, 3.1, latA);
        float wheelsA = 1.0 - smoothstep(0.09, 0.81, abs(latA - 0.83));
        float densityA = pathA * (brakeA * 0.14 + 0.11) + wheelsA * (brakeA * 0.12 + 0.12);
        float scuffA = noiseA(vec2(vRoadWearA.x * 0.85, vRoadWearA.z * 320.0)) - 0.5;
        float rubberA = densityA * (scuffA * 0.52 + macroA * 0.38 + 0.81) * surfaceA;
        float nearA = 1.0 - smoothstep(5.0, 24.0, vViewDistA);
        float grainA = (noiseA(vWorldPosA.xz * 3.8) - 0.5) * nearA * 0.16 * surfaceA;
        // Sunlit weathered bitumen + spline-aligned rubbered-in racing line & heavy braking zones
        diffuseColor.rgb *= (0.86 + macroA * 0.25) * (1.0 - repairA * 0.18);
        diffuseColor.rgb += vec3(0.010, 0.008, 0.004) * (macroA - 0.5);
        diffuseColor.rgb *= (1.0 + grainA) * (1.0 - rubberA);
        float filmA = 0.0, polishA = 0.0;
        if (roadRain.x > 0.0) {
          // Mirror rain.js waterAt before applying the optical tyre sweep.
          float sA = vRoadWearA.z * roadRain.y;
          float xA = vRoadWearA.x;
          float basinA = sin(sA * 0.071 + xA * 0.58) * 0.65 + sin(sA * 0.153 - xA * 0.87) * 0.35;
          float poolA = smoothstep(0.50, 0.92, basinA);
          float roofA = roadRain.z * smoothstep(1520.0, 1545.0, sA) * (1.0 - smoothstep(1974.0, 2000.0, sA));
          vec4 spans = abs(sA + vec4(0.92,-0.92,0.92,-0.92)*xA - basins);
          float streamA = 1.0-smoothstep(1.5,9.0,min(min(spans.x,spans.y),min(spans.z,spans.w)));
          float waterA = (1.0 - roofA) * min(1.0, roadRain.x * (0.80 + 0.20 * smoothstep(0.4, 2.6, abs(xA)) + 0.36 * poolA + 0.25 * streamA));
          float paintA = smoothstep(0.24, 0.56, diffuseColor.g);
          // Preserve the grip basins. Within them, water collects around the
          // aggregate and drains into longitudinal ruts rather than round spots.
          vec2 ruts = texture2D(roughnessMap, vec2(xA*0.043, vRoadWearA.z*floor(roadRain.y*0.011))).rb - 0.5;
          float broken = ruts.x*0.56 + ruts.y*0.26 + (macroA-0.5)*0.35;
          float sweep = smoothstep(0.0,1.0, wheelsA + ruts.x*0.35)*surfaceA;
          filmA = clamp(waterA*(0.99 + broken*0.25 - 0.34*sweep), 0.0, 1.0);
          polishA = max(paintA, smoothstep(0.04, 1.0, poolA*0.65 + streamA*0.59 + broken + 0.19 - 0.22*sweep));
          diffuseColor.rgb *= 1.0 - filmA * mix(0.56, 0.18, paintA);
        }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + repairA * 0.065 + (macroA - 0.5) * 0.15 - rubberA * 0.54, 0.36, 0.98);
        if (filmA > 0.0) {
          float glossA = mix(0.34 + 0.10 * (macroA - 0.5), 0.175, polishA);
          roughnessFactor = mix(roughnessFactor, glossA, min(1.0, filmA * 1.32));
        }`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        // Water fills the aggregate. Keep banking and use Standard's sky IBL.
        if (filmA > 0.0) normal = normalize(mix(normal, nonPerturbedNormal, filmA * (0.72 + 0.22 * polishA)));`
      );
  };
  if (isMonacoScene) { // ordinary city streets: paler, smoother and drier than a race track
    asphaltMat.color.setRGB(2.25, 2.14, 1.98);
    asphaltMat.normalScale.set(0.26, 0.26);
    asphaltMat.roughness = 1.0;
  }
  const asphaltMesh = new THREE.Mesh(asphaltGeo, asphaltMat);
  asphaltMesh.receiveShadow = true;
  world.add(asphaltMesh);

  yield;
  // 3. Asphalt-Grained Painted FIA Emerald Runoff Aprons (pushed strictly below asphalt & kerbs so green NEVER bleeds onto kerbs!)
  const runoffMat = streetPad
    ? new THREE.MeshStandardMaterial({
        color: isMonacoScene ? 0x56585a : 0x3b414a,
        normalMap: tex.asphaltNormal,
        normalScale: new THREE.Vector2(0.30, 0.30),
        roughness: 0.88,
        metalness: 0.04,
        polygonOffset: true,
        polygonOffsetFactor: 2,
        polygonOffsetUnits: 2,
      })
    : new THREE.MeshStandardMaterial({
        map: tex.runoffMap,
        color: 0x226546,
        normalMap: tex.asphaltNormal,
        normalScale: new THREE.Vector2(0.32, 0.32),
        roughness: 0.9,
        metalness: 0,
        polygonOffset: true,
        polygonOffsetFactor: 2,
        polygonOffsetUnits: 2,
      });
  if (!streetPad) wettable(world, runoffMat, 0.34, 0.36);
  const isMonzaTrackEarly = (track.theme?.scenery || '') === 'monza';
  const runoffW = streetPad ? streetPad + 0.20 : 4.5;
  let monzaGrassMat = null;
  let monzaStripMat = null;
  if (isMonzaTrackEarly) {
    const gTex = tex.grassMap.clone();
    gTex.repeat.set(0.5, 1.0);
    gTex.needsUpdate = true;
    monzaGrassMat = new THREE.MeshStandardMaterial({
      map: gTex, roughness: 0.96, metalness: 0.0, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2,
    });
    monzaGrassMat = _injectOrganicGrassShader(monzaGrassMat);
    monzaStripMat = new THREE.MeshStandardMaterial({
      color: 0x1d5a3a, normalMap: tex.asphaltNormal, normalScale: new THREE.Vector2(0.5, 0.5),
      roughness: 0.9, metalness: 0.0, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
    });
  }
  if (monzaStripMat) wettable(world, monzaStripMat, 0.34, 0.36);
  for (const side of [-1, 1]) {
    const rGeo = buildTrackRibbon(
      track, 0, track.totalLength, 1600,
      (sp) => (side === -1 ? [-(sp.hw + runoffW), -sp.hw] : [sp.hw, sp.hw + runoffW]),
      (_, s) => {
        if (isMonzaTrackEarly && s >= 565 && s <= 748) return [-0.38, -0.38];
        return side === -1 ? [-0.034, -0.018] : [-0.018, -0.034];
      },
      0.16,
      true
    );
    const m = new THREE.Mesh(rGeo, isMonzaTrackEarly ? monzaGrassMat : runoffMat);
    m.receiveShadow = true;
    world.add(m);
  }
  if (isMonzaTrackEarly) {
    // Narrow painted strip behind each kerb
    for (const k of track.kerbs || []) {
      if (k.start < 748 && k.end > 565) continue; // the first chicane has its own paving
      const len = k.end - k.start;
      const taper = (s) => Math.max(0, Math.min(1, Math.min(s - k.start + 6, k.end + 6 - s) / 8));
      const g = buildTrackRibbon(
        track, k.start - 6, k.end + 6, Math.max(8, Math.round(len / 3)),
        (sp, s) => {
          const w = k.width + 1.2 * taper(s);
          return k.side === -1 ? [-(sp.hw + w), -sp.hw] : [sp.hw, sp.hw + w];
        },
        () => [-0.012, -0.012],
        0.16,
        false
      );
      const m = new THREE.Mesh(g, monzaStripMat);
      m.receiveShadow = true;
      world.add(m);
    }
  }

  // Safe Terrain-Conforming Grass Verge Skirts:
  // - Caps inside corner width strictly below 0.58*R (prevents hairpin self-folds at T1/T2/T8/T10/T12!)
  // - Anchors outer edge to carved terrain elevation instead of extrapolating road banking (sp.ry * 35m!) skyward
  // - Explicitly clamps every vertex below any nearby non-adjacent track segment or Pit Lane corridor!
  const vergeTex = isMonacoScene ? createMonacoSidewalkTexture() : tex.grassMap.clone();
  if (!isMonacoScene) {
    vergeTex.repeat.set(1, 1);
    vergeTex.needsUpdate = true;
  }
  let vergeMat = new THREE.MeshStandardMaterial({
    map: vergeTex,
    roughness: isMonacoScene ? 0.86 : 0.96,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: 3,
    polygonOffsetUnits: 3,
  });
  if (!isMonacoScene) {
    vergeMat.defines.VERGE = 1;
    vergeMat = _injectOrganicGrassShader(vergeMat);
  }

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
  const buildStripMesh = function* (steps, samplePair, roadSide = 0) {
    const edgeDistances = isMonacoScene ? null : new Float32Array(steps * 2);
    const positions = new Float32Array(steps * 2 * 3);
    const uvs = new Float32Array(steps * 2 * 2);
    const indices = [];
    const totalLen = track.totalLength;
    for (let i = 0; i < steps; i++) {
      if (i % 60 === 59) yield;
      const frac = i / steps;
      const s = wrapS(frac * totalLen, totalLen);
      const sp = track.sampleSmoothAtS(s);
      const [lx, ly, lz, rx, ry, rz] = samplePair(sp, s, frac);
      const vi = i * 6;
      positions[vi] = lx; positions[vi + 1] = ly; positions[vi + 2] = lz;
      positions[vi + 3] = rx; positions[vi + 4] = ry; positions[vi + 5] = rz;
      const ti = i * 4;
      if (edgeDistances) {
        // World projection keeps the same scale as the shoulder widens at corners.
        uvs[ti] = lx / 14; uvs[ti + 1] = lz / 14;
        uvs[ti + 2] = rx / 14; uvs[ti + 3] = rz / 14;
        const width = Math.hypot(rx - lx, rz - lz);
        edgeDistances[2 * i] = roadSide === 1 ? 0 : width;
        edgeDistances[2 * i + 1] = roadSide === -1 ? 0 : width;
      } else {
        const vCoord = frac * totalLen * 0.035;
        uvs[ti] = 0; uvs[ti + 1] = vCoord;
        uvs[ti + 2] = 1; uvs[ti + 3] = vCoord;
      }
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
    if (edgeDistances) geo.setAttribute('edgeDistance', new THREE.BufferAttribute(edgeDistances, 1));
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
        ? Math.min(baseWall, Math.max(sp.hw + 4.80, 0.74 / insideCurv + 0.40))
        : baseWall;
    };

    // Strip 1: Level drivable shoulder from runoff edge right under the concrete barrier wall
    yield* buildStripMesh(1080, (sp, s) => {
      const mPt = isMonacoScene
        ? sampleMonacoWallPoint(track, s, side)
        : (isMonzaTrackEarly ? sampleMonzaWallPoint(track, s, side) : null);
      if (mPt) {
        // Sink strip cleanly beneath Monaco's Nouvelle Chicane plaza / Monza's open Variante del Rettifilo escape complex!
        return [mPt.x, mPt.y - 0.35, mPt.z, mPt.x, mPt.y - 0.35, mPt.z];
      }
      const latIn = side * (sp.hw + (streetPad ? streetPad : 4.45));
      const latWall = side * (streetPad ? Math.max(sp.hw + streetPad + 0.08, getWallDist(sp, s)) : getWallDist(sp, s));
      const ix = sp.x + sp.rx * latIn;
      const iz = sp.z + sp.rz * latIn;
      const iy = sp.y + sp.ry * latIn - 0.042;
      const wx = sp.x + sp.rx * latWall;
      const wz = sp.z + sp.rz * latWall;
      const wy = sp.y + sp.ry * latWall - 0.065;
      return side === -1 ? [wx, wy, wz, ix, iy, iz] : [ix, iy, iz, wx, wy, wz];
    }, side);

    const gapToOtherRoad = (sp, s, dir) => {
      let gap = Infinity;
      for (let i = 0; i < track.count; i++) {
        const along = Math.abs(track.sValues[i] - s);
        if (Math.min(along, track.totalLength - along) < 45) continue;
        const q = track.points[i];
        const dx = q.x - sp.x, dz = q.z - sp.z;
        const out = (dx * sp.rx + dz * sp.rz) * dir;
        if (out > 0 && out < 32 && Math.abs(dx * sp.fx + dz * sp.fz) < 5) gap = Math.min(gap, out - q.hw - streetPad);
      }
      return gap;
    };

    // Strip 2: Outer embankment skirt strictly BEHIND the barrier walls sloping down into bowl terrain
    yield* buildStripMesh(1080, (sp, s) => {
      const mPt = isMonacoScene
        ? sampleMonacoWallPoint(track, s, side)
        : (isMonzaTrackEarly ? sampleMonzaWallPoint(track, s, side) : null);
      if (mPt) {
        const ox = mPt.x + mPt.rx * side * (isMonacoScene ? 3.8 : 8.5);
        const oz = mPt.z + mPt.rz * side * (isMonacoScene ? 3.8 : 8.5);
        const wy = mPt.y - 0.065;
        const oy = Math.min(wy - 0.35, track.sampleTerrainElevation(ox, oz) - 0.08);
        return side === -1 ? [ox, oy, oz, mPt.x, wy, mPt.z] : [mPt.x, wy, mPt.z, ox, oy, oz];
      }
      const wallD = getWallDist(sp, s);
      const insideCurv = side * sp.curvature;
      const skirtW = streetPad ? 3.8 : 8.5;
      const outerD = insideCurv > 0.015
        ? Math.min(wallD + (streetPad ? 3.2 : 7.5), Math.max(wallD + 1.1, (streetPad ? 0.88 : 0.94) / insideCurv))
        : wallD + skirtW;
      const latWall = side * wallD;
      // Where a street doubles back beside itself (below the Monaco hairpin), stop before the other road's wall
      const latOut = side * (streetPad ? Math.min(outerD, Math.max(wallD + 0.3, gapToOtherRoad(sp, s, side) - 0.3)) : outerD);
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

  yield;
  // 4. Raised Beveled 3D Circuit Sawtooth Kerbs (dynamic per-circuit palette, shared exact height profile with physics!)
  const kerbMat = new THREE.MeshStandardMaterial({
    map: kerbTex,
    normalMap: tex.kerbNormal,
    normalScale: new THREE.Vector2(0.78, 0.78),
    roughness: 0.76,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const paintedKerbMat = new THREE.MeshStandardMaterial({
    map: kerbTex,
    normalMap: tex.asphaltNormal,
    normalScale: new THREE.Vector2(0.18, 0.18),
    roughness: 0.78,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  wettable(world, kerbMat, 0.19, 0.26);
  wettable(world, paintedKerbMat, 0.16, 0.22);
  for (const k of track.kerbs || []) {
    const len = k.end >= k.start ? k.end - k.start : k.end + track.totalLength - k.start;
    const steps = Math.max(24, Math.round(len / 1.05));
    const isPainted = k.type === 'painted';
    const kGeo = buildTrackRibbon(
      track, k.start, k.end, steps,
      (sp) => (k.side === -1 ? [-(sp.hw + k.width), -sp.hw + 0.12] : [sp.hw - 0.12, sp.hw + k.width]),
      (_, __, frac) => {
        const [hInner, hOuter] = track.getKerbHeights(frac, k);
        return k.side === -1 ? [hOuter, hInner] : [hInner, hOuter];
      },
      isPainted ? 0.22 : 0.26,
      false
    );
    // The drainage seam is on the outside on both sides of the road.
    if (k.side === 1) {
      const uv = kGeo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
    }
    const km = new THREE.Mesh(kGeo, isPainted ? paintedKerbMat : kerbMat);
    km.receiveShadow = true;
    km.castShadow = !isPainted;
    world.add(km);
  }

  yield;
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
  const paintedGeos = [];
  for (const g of track.gravel || []) {
    const span = g.end >= g.start ? g.end - g.start : g.end + track.totalLength - g.start;
    const steps = Math.max(16, Math.round(span / 3.2));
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
    if (g.paint) {
      // Painted asphalt run-off: every such zone of the circuit goes into one mesh, coloured per corner
      const col = new THREE.Color(g.paint);
      const n = gGeo.attributes.position.count;
      const cols = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const uv = gGeo.attributes.uv;
        uv.setX(i, uv.getX(i) * g.width / 5);
        const nearTrack = (i % 2 === 0) === (g.side === 1);
        const wear = nearTrack ? 0.88 : 1.08;
        cols[i * 3] = col.r * wear;
        cols[i * 3 + 1] = col.g * wear;
        cols[i * 3 + 2] = col.b * wear;
      }
      gGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      paintedGeos.push(gGeo);
      continue;
    }
    // Match the 0.22 repeats/metre along the road, even across wide traps.
    const gravelUV = gGeo.attributes.uv;
    for (let i = 1; i < gravelUV.count; i += 2) gravelUV.setX(i, g.width * 0.22);
    const gm = new THREE.Mesh(gGeo, gravelMat);
    gm.receiveShadow = true;
    world.add(gm);
  }
  if (paintedGeos.length) {
    const pm = new THREE.Mesh(
      mergeGeometries(paintedGeos, false),
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        map: tex.runoffMap,
        normalMap: tex.asphaltNormal,
        normalScale: new THREE.Vector2(0.25, 0.25),
        roughness: 0.9,
        metalness: 0.0,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      })
    );
    wettable(world, pm.material, 0.34, 0.36);
    pm.receiveShadow = true;
    world.add(pm);
    for (const g of paintedGeos) g.dispose();
  }

  yield;
  // 6. Start/Finish Checkered Strip, Staggered Grid Boxes & DRS Activation Stripes
  const sfGeo = buildTrackRibbon(track, 0, 3.8, 2, (sp) => [-sp.hw + 0.3, sp.hw - 0.3], () => [0.02, 0.02], 0.26, false);
  const sfMesh = new THREE.Mesh(
    sfGeo,
    new THREE.MeshStandardMaterial({ map: tex.startLineMap, roughness: 0.72, polygonOffset: true, polygonOffsetFactor: -3 })
  );
  wettable(world, sfMesh.material, 0.16, 0.18);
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
    wettable(world, drsPaintMat, 0.16, 0.18);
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
    wettable(world, secMat, 0.16, 0.18);
    sMesh.receiveShadow = true;
    sMesh.renderOrder = 3;
    world.add(sMesh);
  }

  yield;
  // 7. True Matte Weathered Concrete Safety Barriers (or custom F1 2026 flush Armco/sponsor atlases for Monaco, Monza & Interlagos!)
  const hasFlushBarrierAtlas = isMonacoScene || isMonzaScene || isInterlagos;
  const wallMat = isMonacoScene
    ? null // Monaco's boards change along the lap: see buildMonacoBarriers
    : isMonzaScene
      ? new THREE.MeshStandardMaterial({
          map: createMonzaArmcoTexture(),
          roughness: 0.48,
          metalness: 0.28,
          envMapIntensity: 0.78,
        })
      : isInterlagos
        ? new THREE.MeshStandardMaterial({
            map: createInterlagosBarrierTexture(),
            roughness: 0.48,
            metalness: 0.28,
            envMapIntensity: 0.78,
          })
        : new THREE.MeshStandardMaterial({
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
    return -(inK > 0.032 && !isInterlagos ? Math.min(base, Math.max(sp.hw + 4.4, 0.74 / inK)) : base);
  };
  const getRightOff = (sp, s) => {
    if (streetPad) {
      const pb = pitSide === 1 ? getStreetPitBlend(s) : 0;
      return sp.hw + streetPad + pb * (13.6 - streetPad);
    }
    const base = sp.hw + (track.hasGravelAt(s, 1, 8.0) ? 21.8 : 13.6);
    const inK = sp.curvature;
    return inK > 0.032 && !isInterlagos ? Math.min(base, Math.max(sp.hw + 4.4, 0.74 / inK)) : base;
  };

  const wallSteps = hasFlushBarrierAtlas ? 1360 : 1080;
  const monacoLeftPt = isMonacoScene
    ? (_, s) => sampleMonacoWallPoint(track, s, -1)
    : (isMonzaScene ? (_, s) => sampleMonzaWallPoint(track, s, -1) : null);
  const monacoRightPt = isMonacoScene
    ? (_, s) => sampleMonacoWallPoint(track, s, 1)
    : (isMonzaScene ? (_, s) => sampleMonzaWallPoint(track, s, 1) : null);
  if (isMonacoScene) {
    const walls = buildMonacoBarriers(track, buildBarrierWall, getLeftOff, getRightOff, monacoLeftPt, monacoRightPt, 1.18);
    for (const wall of walls) wall.material.vertexColors = true;
    world.add(...walls);
  } else {
    wallMat.vertexColors = true;
    const lwGeo = buildBarrierWall(track, 0, track.totalLength, wallSteps, getLeftOff, 1.18, true, monacoLeftPt);
    const rwGeo = buildBarrierWall(track, 0, track.totalLength, wallSteps, getRightOff, 1.18, true, monacoRightPt);
    if (hasFlushBarrierAtlas) {
      // Scale U repeat for 2048px 8-panel Armco + sponsor atlas (~48m cycle);
      // flip U sign on right wall so sponsor lettering reads forward left-to-right on BOTH sides of the cockpit!
      const lUv = lwGeo.attributes.uv;
      for (let i = 0; i < lUv.count; i++) lUv.setX(i, lUv.getX(i) * 0.21);
      lUv.needsUpdate = true;
      const rUv = rwGeo.attributes.uv;
      for (let i = 0; i < rUv.count; i++) rUv.setX(i, -rUv.getX(i) * 0.21);
      rUv.needsUpdate = true;
    }
    const lw = new THREE.Mesh(lwGeo, wallMat);
    const rw = new THREE.Mesh(rwGeo, wallMat);
    // Receive real grandstand/bridge/tree shadows without thin-wall self-shadow step at the shadow-frustum edge!
    lw.castShadow = rw.castShadow = false;
    lw.receiveShadow = rw.receiveShadow = true;
    world.add(lw, rw);
  }

  // Visible Wire Catch-Fence Mesh & Steel Posts:
  // On Monaco, Monza & Interlagos, use dedicated FIA Grade 1 dark gunmetal two-tier angled catch-fences!
  const fenceStart = world.children.length;
  if (isMonacoScene) {
    buildMonacoCatchFences(world, track, getLeftOff, getRightOff, 1569, 1963);
  } else if (isMonzaScene || isInterlagos) {
    buildCircuitCatchFences(world, track, getLeftOff, getRightOff, 6.5);
  } else {
    const fenceMat = new THREE.MeshBasicMaterial({
      map: tex.fenceMap,
      transparent: true,
      opacity: 0.72,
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
  }
  // Both fence builders add open two-sided sheets, not closed transparent volumes.
  // Draw just once and filter the wires into a soft veil at grazing angles.
  for (const mesh of world.children.slice(fenceStart)) {
    const mat = mesh.material;
    if (!mat?.transparent || !mat.map) continue;
    mat.forceSinglePass = true;
    if (mat.isMeshStandardMaterial) {
      mat.metalness = 0.14;
      mat.roughness = 0.82;
    }
    if (gpuTrack) mesh.material = gpuTrack.fence(mat);
    else mat.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
        vec4 wire = texture2D(map, vMapUv, 0.7);
        diffuseColor *= wire;
        diffuseColor.a *= 1.0 - 0.56 * smoothstep(25.0, 125.0, 1.0 / gl_FragCoord.w);`);
    };
  }
  const dummy = new THREE.Object3D();

  // Stacked Tire Barrier Walls outside braking zones (Monza & Interlagos place dedicated interlocking Tecpro blocks!)
  if (!isMonzaScene && !isInterlagos) {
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
  }

  yield;
  // 8. Authentic Pit Lane (left or right side!), Illuminated Recessed Garages & Race Control Tower
  _buildPitComplex(world, track, tex, circuitBoards);

  yield;
  // 9. Start/Finish Steel Box-Truss FIA Gantry + Circuit Overhead Sponsor Bridges!
  const startLightMats = _buildStartGantry(world, track, tex, circuitBoards);
  for (const br of track.bridges || []) {
    if (isMonzaScene) {
      // s = 3290 is built by the hero 1955 Sopraelevata Historic Banking Overpass inside buildMonzaScenery!
      if (Math.abs(br.s - 3290) < 15) continue;
      const mStyle = br.s === 380 ? 'pirelli' : br.s === 1560 ? 'biassono' : 'tricolore';
      buildMonzaOverheadBridge(world, track, br.s, mStyle);
    } else if (isInterlagos) {
      const iStyle = br.s === 1040 ? 'spgp' : br.s === 1790 ? 'pirelli' : 'heineken';
      buildInterlagosOverheadBridge(world, track, br.s, iStyle);
    } else {
      const bTex = circuitBoards[br.boardKey] || circuitBoards.main;
      _buildOverheadBridge(world, track, br.s, bTex);
    }
  }

  yield;
  // 10. Structural Grandstands with Truss Roofs, Floodlights & Matte Crowds
  _buildGrandstands(world, track, tex);

  yield;
  // 11. Prominent 150 / 100 / 50 Braking Distance Boards + DRS & Sponsor Boards
  _buildTracksideSignage(world, track, tex, circuitBoards);

  yield;
  // 12. Extended 6000m Organic Bowl Terrain + Circuit Scenery (Interlagos Lakes/Skyline vs Imola Santerno/Villas!)
  yield* _buildTerrainLakesAndSkyline(world, track, tex);

  yield;
  // 13. Botanical Layered-Foliage Trees (Atlantic Forest / Ipê on Interlagos vs Cypress + Emilia Woodland on Imola!)
  _buildTrees(world, track, rng, tex);

  yield;
  // 13b. Spatially-chunked lossless static geometry batching (collapses ~1,288 static world meshes -> ~100-140 draw calls!)
  _sharePlainMaterials(world, startLightMats);
  yield;
  _batchStaticWorldMeshes(world, startLightMats);
  yield;
  // Nothing in the scenery moves: skip working out every object's position again on every frame
  world.traverse((o) => {
    o.updateMatrix();
    o.matrixAutoUpdate = false;
  });

  yield;
  // 14. Optional Dynamic Speed-Reactive F1 Racing Line Overlay (OFF | CORNERS | FULL)
  const { setRacingLineMode, updateRacingLine } = _buildDynamicRacingLine(world, track);

  return { world, startLightMats, setRacingLineMode, updateRacingLine };
}

/**
 * Most scenery parts are plain painted boxes, each with its own one-colour material, and every one of them costs a
 * separate drawing command. Move the colour into the mesh so that they can share a handful of materials, which lets
 * the batching below join them. Anything textured, see-through, glowing or specially shaded is left alone.
 */
function _sharePlainMaterials(world, dynamicMats = []) {
  const dynSet = new Set(dynamicMats || []);
  const shared = new Map();
  const found = [];
  world.traverse((o) => {
    const m = o.material;
    if (!o.isMesh || o.isInstancedMesh || !o.visible || !m || Array.isArray(m) || dynSet.has(m)) return;
    if (m.type !== 'MeshStandardMaterial' || m.transparent || m.alphaTest > 0 || m.vertexColors || m.wireframe) return;
    if (m.map || m.normalMap || m.roughnessMap || m.metalnessMap || m.emissiveMap || m.aoMap || m.alphaMap || m.bumpMap) return;
    if (m.polygonOffset || m.flatShading || !m.depthWrite || !m.depthTest || m.opacity < 1 || !m.toneMapped) return;
    if (m.emissive.getHex() !== 0 && m.emissiveIntensity > 0) return;
    if (Object.hasOwn(m, 'onBeforeCompile') || !o.geometry?.attributes?.position || !o.geometry.attributes.normal) return;
    found.push(o);
  });
  for (const o of found) {
    const m = o.material;
    const rough = Math.round(m.roughness * 10) / 10;
    const metal = Math.round(m.metalness * 10) / 10;
    const key = `${rough}|${metal}|${m.side}|${m.envMapIntensity}`;
    let sm = shared.get(key);
    if (!sm) {
      sm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: metal, side: m.side });
      sm.envMapIntensity = m.envMapIntensity;
      shared.set(key, sm);
    }
    const src = o.geometry;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', src.attributes.position);
    geo.setAttribute('normal', src.attributes.normal);
    const n = src.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) m.color.toArray(col, i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    if (src.index) geo.setIndex(src.index);
    geo.setDrawRange(src.drawRange.start, src.drawRange.count);
    o.geometry = geo;
    o.material = sm;
  }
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
 * Builds an optional live speed-reactive F1 2026 racing-line chevron overlay following the optimal minimum-curvature line.
 * Colors adapt in real time to the driver's live speed, compound & tire wear vs. the aero-braking & cornering envelope:
 *   - Electric Cyan (#00cfff): noticeably below optimal pace (too slow — push / accelerate!)
 *   - Emerald Green (#1fe070): on target pace & safely inside grip limit (full throttle)
 *   - Amber / Gold  (#ffbe18): approaching braking limit or apex grip ceiling (lift / trail-brake)
 *   - Vivid Red     (#f2303c): over safe braking envelope (too fast — brake now!)
 *   - Hot Crimson   (#ff0a20): far above safe braking envelope (way too fast — heavy braking!)
 * Beyond ~155–250 m ahead (or when stationary on the grid), smoothly blends into the baseline braking profile
 * so distant upcoming corners remain readable down long straights.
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

  // Box-smooth helper (periodic around closed circuit)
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

  // Pure lateral-grip cornering ceiling (vApex), backward braking envelope (vSafe), & optimal lap profile (vProf)
  const vApexRaw = new Float32Array(N);
  const m = 798, g = 9.81, muLat = 1.97, clA = 5.95, rho = 1.13;
  for (let i = 0; i < N; i++) {
    const k = Math.max(0.0003, curv[i]);
    const denom = m * k - 0.5 * muLat * rho * clA;
    let cv = denom > 0.05 ? Math.sqrt((muLat * m * g) / denom) : 104;
    cv *= 1 + Math.abs(samples[i].bank) * 0.65;
    // 12.2 m/s (44 km/h) floor accurately models tight street hairpins like Monaco Grand Hotel / Rascasse!
    // 104 m/s straightline ceiling keeps worn-tire grip scaling from falsely lowering flat-out straight speeds.
    vApexRaw[i] = Math.min(104, Math.max(12.2, cv));
  }
  const vApex = smoothArr(vApexRaw, 2);
  const vSafe = new Float32Array(vApex);
  const vProf = new Float32Array(vApex);

  // Backward aero-assisted carbon-ceramic braking envelope (~100 m from 310 -> 105 km/h; includes human reaction margin)
  for (let pass = 0; pass < 3; pass++) {
    for (let i = N - 1; i >= 0; i--) {
      const nv = vSafe[(i + 1) % N];
      const brakeG = Math.min(4.15, 2.20 + nv * nv * 0.00048);
      const decel = Math.max(14.5, brakeG * g + g * samples[i].fy);
      vSafe[i] = Math.min(vSafe[i], Math.sqrt(nv * nv + 2 * decel * stepLen));
    }
  }
  // Forward power-limited + backward braking reference lap speed (for optimal pace & static far-ahead landmarks)
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < N; i++) {
      const ni = (i + 1) % N;
      const v = Math.max(10.5, vProf[i]);
      const fDrive = Math.min(660000 / v, m * 12.6);
      const fDrag = 0.5 * rho * 1.22 * v * v;
      const fGrade = m * g * samples[i].fy;
      const aMax = Math.max(0.6, (fDrive - fDrag - fGrade) / m);
      vProf[ni] = Math.min(vProf[ni], Math.sqrt(v * v + 2 * aMax * stepLen));
    }
  }
  for (let i = 0; i < N; i++) {
    vProf[i] = Math.min(94, vProf[i], vSafe[i]);
  }

  // Smooth baseline braking demand & corner visibility mask (for stationary preview, far landmarks & CORNERS mode!)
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
  const baseColorsFull = new Float32Array(N * 2 * 4);
  const baseColorsCorners = new Float32Array(N * 2 * 4);
  const activeColors = new Float32Array(N * 2 * 4);
  const indices = [];
  const halfW = 0.54; // sleek 1.08m wide painted guide strip
  const flushY = 0.005; // 5mm flush with road (down from 32mm hover!) — zero parallax gap!

  // Authentic matte/satin FIA road-paint pigments converted to Three.js linear working space
  const cCyan = new THREE.Color(0x00cfff);
  const cGreen = new THREE.Color(0x1fe070);
  const cAmber = new THREE.Color(0xffbe18);
  const cRed = new THREE.Color(0xf2303c);
  const cCrimson = new THREE.Color(0xff0a20);
  const cCyanR = cCyan.r, cCyanG = cCyan.g, cCyanB = cCyan.b;
  const cGreenR = cGreen.r, cGreenG = cGreen.g, cGreenB = cGreen.b;
  const cAmberR = cAmber.r, cAmberG = cAmber.g, cAmberB = cAmber.b;
  const cRedR = cRed.r, cRedG = cRed.g, cRedB = cRed.b;
  const cCrimR = cCrimson.r, cCrimG = cCrimson.g, cCrimB = cCrimson.b;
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
      baseColorsFull[ci + k * 4]     = tmpCol.r;
      baseColorsFull[ci + k * 4 + 1] = tmpCol.g;
      baseColorsFull[ci + k * 4 + 2] = tmpCol.b;
      baseColorsFull[ci + k * 4 + 3] = alphaFull;

      baseColorsCorners[ci + k * 4]     = tmpCol.r;
      baseColorsCorners[ci + k * 4 + 1] = tmpCol.g;
      baseColorsCorners[ci + k * 4 + 2] = tmpCol.b;
      baseColorsCorners[ci + k * 4 + 3] = alphaCorner;
    }
  }
  activeColors.set(baseColorsFull);
  for (let i = 0; i < N; i++) {
    const a = i * 2, b = a + 1;
    const c = ((i + 1) % N) * 2, d = c + 1;
    indices.push(a, b, c, b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  const colAttr = new THREE.BufferAttribute(activeColors, 4);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('color', colAttr);
  geo.setIndex(indices);

  // Lit PBR road-paint material: receives car/tree/grandstand shadows & embeds into asphalt aggregate grain!
  let mat = new THREE.MeshStandardMaterial({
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
  if (gpuTrack) mat = gpuTrack.racingLine(mat);
  else mat.onBeforeCompile = (shader) => {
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
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // Subtle reflective paint self-luminance so cyan/green/amber/red cues stay crisp in grandstand shadows & Monaco tunnel!
        totalEmissiveRadiance += diffuseColor.rgb * 0.36;`
      );
  };

  const lineMesh = new THREE.Mesh(geo, mat);
  lineMesh.receiveShadow = true;
  lineMesh.visible = false;
  world.add(lineMesh);

  let activeMode = 'off';
  let smoothedSpeed = 0;
  let speedInit = false;

  // Move only the optional assist. Neither the racing-line rubber deposits nor
  // the physics spline moves with the advice. Restore the original dry vertices.
  let guide = null;
  const dryPositions = positions.slice();
  roadWeather.get(world).updateGuide = amount => {
    guide = amount ? wetGuide(track,samples,vProf,amount) : null;
    positions.set(dryPositions);
    if (guide) for (let i=0;i<N;i++) {
      const sp = samples[i], shift = guide.offsets[i];
      for (let j=i*6;j<i*6+6;j+=3) {
        positions[j] += sp.rx*shift;
        positions[j+1] += sp.ry*shift;
        positions[j+2] += sp.rz*shift;
      }
    }
    geo.attributes.position.needsUpdate = true;
    geo.computeBoundingSphere();
    speedInit = false;
  };

  // Pre-allocated ring scratch buffers for silky-smooth zero-GC dynamic window updates ([-18m .. +265m])
  const BACK_M = 18;
  const AHEAD_M = 265;
  const backSteps = Math.max(4, Math.ceil(BACK_M / stepLen));
  const aheadSteps = Math.max(24, Math.ceil(AHEAD_M / stepLen));
  const winLen = backSteps + aheadSteps + 1;
  const winHeat = new Float32Array(winLen);
  const winSlow = new Float32Array(winLen);
  const winDanger = new Float32Array(winLen);
  const winBlend = new Float32Array(winLen);
  const winRingIdx = new Int32Array(winLen);

  const clamp01 = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x);
  const smoothstep01 = (x) => {
    const t = clamp01(x);
    return t * t * (3 - 2 * t);
  };

  const setRacingLineMode = (mode) => {
    activeMode = mode === 'full' || mode === 'corners' ? mode : 'off';
    if (activeMode === 'full') {
      activeColors.set(baseColorsFull);
      colAttr.needsUpdate = true;
      lineMesh.visible = true;
      speedInit = false;
    } else if (activeMode === 'corners') {
      activeColors.set(baseColorsCorners);
      colAttr.needsUpdate = true;
      lineMesh.visible = true;
      speedInit = false;
    } else {
      lineMesh.visible = false;
    }
  };

  /**
   * Updates vertex colors in the active road window ahead of the player based on live speed, compound grip & wear.
   * @param {number} playerS      Current arc-length s (meters)
   * @param {number} speedMps     Current forward speed (m/s)
   * @param {number} dt           Frame delta time (seconds)
   * @param {object} [opts]       Optional { vLong, compoundMu, tireWear, instant, forceStatic }
   */
  const updateRacingLine = (playerS, speedMps, dt = 0.016, opts = null) => {
    if (activeMode === 'off' || !lineMesh.visible) return;
    const baseArr = activeMode === 'corners' ? baseColorsCorners : baseColorsFull;
    activeColors.set(baseArr);

    const forceStatic = Boolean(opts?.forceStatic);
    const rawV = Number.isFinite(speedMps) ? Math.max(0, speedMps) : 0;
    const vLong = opts && Number.isFinite(opts.vLong) ? opts.vLong : rawV;
    if (!speedInit || opts?.instant) {
      smoothedSpeed = rawV;
      speedInit = true;
    } else {
      const alpha = Math.min(1, Math.max(0.02, dt * 14));
      smoothedSpeed += (rawV - smoothedSpeed) * alpha;
    }

    // Sitting stopped on the grid / reversing: keep reference profile visible so Turn 1 braking point is readable
    const liveWeight = forceStatic || vLong < -1.0 ? 0 : smoothstep01((smoothedSpeed - 2.0) / 6.5);
    if (liveWeight <= 0.001) {
      colAttr.needsUpdate = true;
      return;
    }

    // Subtle compound + tire-wear grip scaling (worn Hard tires shift braking zone ~15-22 m earlier than fresh Softs!)
    const compoundMu = opts && Number.isFinite(opts.compoundMu) ? opts.compoundMu : 1.97;
    const tireWear = opts && Number.isFinite(opts.tireWear) ? clamp01(opts.tireWear) : 0;
    const gripScale = Math.max(roadWeather.get(world)?.params.x ? 0.56 : 0.89, Math.min(1.04, Math.sqrt(compoundMu / 1.97) * (1 - tireWear * 0.08)));

    const wrappedS = ((playerS % totalLen) + totalLen) % totalLen;
    const centerIdx = Math.floor((wrappedS / totalLen) * N) % N;
    const vCar = smoothedSpeed;
    const vCarSq = vCar * vCar;

    // 1. Evaluate raw live heat (overspeed), danger (severe overspeed) & slowness (under-pace) in [-18m .. +265m]
    for (let w = 0; w < winLen; w++) {
      const rel = w - backSteps;
      const distM = rel * stepLen;
      const idx = (centerIdx + rel + N) % N;
      winRingIdx[w] = idx;

      const localScale = guide ? gripScale * guide.grip[idx] : gripScale;
      const vSafeEff = vSafe[idx] * localScale;
      const vOptEff = vProf[idx] * localScale;
      const vApexEff = vApex[idx] * localScale;

      // Positive overSafe => car is currently FASTER than the safe braking envelope at this point!
      const overSafe = vCar - vSafeEff;
      let heat;
      if (overSafe <= -1.5) {
        heat = clamp01((overSafe + 5.5) / 4.0) * 0.45;
      } else {
        heat = 0.45 + clamp01((overSafe + 1.5) / 4.3) * 0.55;
      }
      // Subtle amber apex grip cue when carrying 84%..98% of lateral limit through genuine corners
      const apexHint = curv[idx] > 0.0075
        ? clamp01((vCar / Math.max(10, vApexEff) - 0.84) / 0.14) * 0.46
        : 0;
      const dynHeat = heat > apexHint ? heat : apexHint;
      const danger = clamp01((overSafe - 2.8) / 5.7);

      // Under-pace ("TOO SLOW") cue compares fractional deficit against optimal lap speed (>20% slow -> Cyan)
      // so fast straight approaches (e.g. 275 on a 325 km/h straight = 15% under) stay Emerald Green into Amber -> Red!
      const vArrive = Math.min(94, Math.sqrt(vCarSq + 2 * 7.5 * (distM > 0 ? distM : 0)));
      const underOpt = vOptEff - vArrive;
      const underFrac = underOpt / Math.max(15, vOptEff);
      const slowness = dynHeat < 0.25
        ? clamp01((underFrac - 0.20) / 0.28) * (1 - dynHeat / 0.25)
        : 0;

      // Spatial blend: 1.0 across immediate driver horizon [0 .. 155m], smooth fade behind [-18..0m] & far ahead [155..255m]
      let spatial;
      if (distM < 0) {
        spatial = smoothstep01((distM + BACK_M) / BACK_M);
      } else if (distM <= 155) {
        spatial = 1.0;
      } else {
        spatial = 1.0 - smoothstep01((distM - 155) / 100);
      }

      winHeat[w] = dynHeat;
      winSlow[w] = slowness;
      winDanger[w] = danger;
      winBlend[w] = spatial * liveWeight;
    }

    // 2. Smooth 3-tap blur + write vertex colors (linear space) with zero per-frame allocations
    const isCorners = activeMode === 'corners';
    for (let w = 0; w < winLen; w++) {
      const b = winBlend[w];
      if (b <= 0.001) continue;
      const wm = w > 0 ? w - 1 : 0;
      const wp = w + 1 < winLen ? w + 1 : winLen - 1;
      const h = (winHeat[wm] + winHeat[w] * 2 + winHeat[wp]) * 0.25;
      const s = (winSlow[wm] + winSlow[w] * 2 + winSlow[wp]) * 0.25;
      const d = (winDanger[wm] + winDanger[w] * 2 + winDanger[wp]) * 0.25;

      let r, gg, bl;
      if (h < 0.45) {
        const t = h / 0.45;
        r = cGreenR + (cAmberR - cGreenR) * t;
        gg = cGreenG + (cAmberG - cGreenG) * t;
        bl = cGreenB + (cAmberB - cGreenB) * t;
        if (s > 0.001) {
          // Too slow -> smoothly pull toward Electric Cyan (#00cfff) with zero threshold jump
          r += (cCyanR - r) * s;
          gg += (cCyanG - gg) * s;
          bl += (cCyanB - bl) * s;
        }
      } else {
        const t = (h - 0.45) / 0.55;
        r = cAmberR + (cRedR - cAmberR) * t;
        gg = cAmberG + (cRedG - cAmberG) * t;
        bl = cAmberB + (cRedB - cAmberB) * t;
        if (d > 0.001) {
          r += (cCrimR - r) * d;
          gg += (cCrimG - gg) * d;
          bl += (cCrimB - bl) * d;
        }
      }

      const idx = winRingIdx[w];
      const ci = idx * 8;
      const baseR = baseArr[ci];
      const baseG = baseArr[ci + 1];
      const baseB = baseArr[ci + 2];
      const baseA = baseArr[ci + 3];

      let dynA = 0.62 + h * 0.20 + d * 0.12 + s * 0.08;
      if (isCorners) {
        // In CORNERS mode, wake up hidden fast kinks automatically whenever the driver enters too fast!
        const wakeMask = Math.max(Math.min(1, maskS[idx] * 1.45), smoothstep01((h - 0.28) / 0.42));
        dynA = wakeMask * (0.64 + h * 0.20 + d * 0.12);
      }

      const outR = baseR + (r - baseR) * b;
      const outG = baseG + (gg - baseG) * b;
      const outB = baseB + (bl - baseB) * b;
      const outA = baseA + (dynA - baseA) * b;

      activeColors[ci]     = outR;
      activeColors[ci + 1] = outG;
      activeColors[ci + 2] = outB;
      activeColors[ci + 3] = outA;
      activeColors[ci + 4] = outR;
      activeColors[ci + 5] = outG;
      activeColors[ci + 6] = outB;
      activeColors[ci + 7] = outA;
    }

    colAttr.needsUpdate = true;
  };

  return { setRacingLineMode, updateRacingLine };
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
  wettable(world, pitRoad.material, 0.32, 0.5);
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

  // 5. Mask baked main-track outer white line across open pit ENTRY & EXIT mouths so cars never cross a stray edge line!
  {
    const maskMat = new THREE.MeshStandardMaterial({
      color: 0x35373c,
      roughness: 0.86,
      metalness: 0.05,
      normalMap: tex.asphaltNormal,
      normalScale: new THREE.Vector2(0.42, 0.42),
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -3,
    });
    wettable(world, maskMat, 0.32, 0.5);
    const entryMouthGeo = buildTrackRibbon(
      track, pitCfg.ribbonStartS + 2, goreStartS + 4, 24,
      (sp) => orderLatPair(pitSide * (sp.hw - sp.hw * 0.078), pitSide * (sp.hw + 0.08)),
      () => [0.015, 0.015],
      0.08,
      false
    );
    const entryMouthMesh = new THREE.Mesh(entryMouthGeo, maskMat);
    entryMouthMesh.receiveShadow = true;
    world.add(entryMouthMesh);

    const exitMouthGeo = buildTrackRibbon(
      track, pitCfg.exitWallEndS, pitCfg.exitRibbonEndS - 1, 32,
      (sp) => orderLatPair(pitSide * (sp.hw - sp.hw * 0.078), pitSide * (sp.hw + 0.14)),
      () => [0.018, 0.018],
      0.08,
      false
    );
    const exitMouthMesh = new THREE.Mesh(exitMouthGeo, maskMat);
    exitMouthMesh.receiveShadow = true;
    world.add(exitMouthMesh);
  }

  // Dedicated depth-biased FIA white paint material so lines on main asphalt NEVER z-fight with asphaltMat's polygonOffset!
  const blendLineMat = new THREE.MeshBasicMaterial({
    color: 0xf8fafc,
    polygonOffset: true,
    polygonOffsetFactor: -6,
    polygonOffsetUnits: -10,
  });

  // Pit Exit Outer Edge White Line — sweeps smoothly from the outer pit exit chute into the main track's outer white edge line!
  const exitOuterLineGeo = buildTrackRibbon(
    track, pitCfg.limitEndS, pitCfg.exitRibbonEndS, 96,
    (sp, s) => {
      const [e0, e1] = getPitAsphaltEdges(sp, s, pitCfg);
      const outerEdge = pitSide < 0 ? e0 : e1;
      const lineCenter = outerEdge - pitSide * (sp.hw * 0.047);
      return orderLatPair(lineCenter - 0.13, lineCenter + 0.13);
    },
    () => [0.032, 0.032],
    1,
    false
  );
  const exitOuterLineMesh = new THREE.Mesh(exitOuterLineGeo, blendLineMat);
  exitOuterLineMesh.renderOrder = 4;
  world.add(exitOuterLineMesh);

  // Authentic FIA Solid White Pit-Exit Blend Line — continues unbroken from the main track's edge line
  // beside the concrete divider wall nose, sweeping ONTO the main track surface strictly on the track-center
  // side of the exiting car's lane until `exitBlendEndS` (zero cones/bollards blocking merge!)
  const exitBlendLineGeo = buildTrackRibbon(
    track, pitCfg.exitWallEndS - 2, pitCfg.exitBlendEndS, 48,
    (sp, s) => {
      const cOff = getPitExitBlendLineOffset(sp, s, pitCfg);
      return orderLatPair(cOff - 0.15, cOff + 0.15);
    },
    () => [0.036, 0.036],
    1,
    false
  );
  const exitBlendLineMesh = new THREE.Mesh(exitBlendLineGeo, blendLineMat);
  exitBlendLineMesh.renderOrder = 4;
  world.add(exitBlendLineMesh);

  // Flush FIA yellow/black foam crash attenuator cap strictly on the concrete pit-exit wall nose (zero cones on asphalt!)
  {
    const noseSp = track.sampleSmoothAtS(pitCfg.exitWallEndS);
    const noseLat = getPitWallOffset(noseSp, pitCfg.exitWallEndS, pitCfg);
    const atten = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 1.02, 0.85),
      new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.55 })
    );
    atten.position.set(
      noseSp.x + noseSp.rx * noseLat + noseSp.fx * 0.35,
      noseSp.y + noseSp.ry * noseLat + 0.51,
      noseSp.z + noseSp.rz * noseLat + noseSp.fz * 0.35
    );
    atten.rotation.y = Math.atan2(noseSp.fx, noseSp.fz);
    atten.castShadow = true;
    world.add(atten);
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
    // Bare concrete, a little lighter and worn, with a white frame and yellow marks where the front wheels stop
    g.fillStyle = 'rgba(176, 180, 184, 0.22)';
    g.fillRect(0, 0, 256, 512);
    g.strokeStyle = 'rgba(240, 243, 246, 0.85)';
    g.lineWidth = 7;
    g.strokeRect(8, 8, 240, 496);
    g.fillStyle = '#e8c71a';
    for (const z of [1.68 + 0.42, -1.92 + 0.42]) { // just ahead of the front and rear wheels
      const y = Math.round(512 * (0.5 - z / 9));
      g.fillRect(22, y, 58, 7);
      g.fillRect(176, y, 58, 7);
    }
    g.fillStyle = 'rgba(255, 255, 255, 0.92)';
    g.font = '900 italic 44px -apple-system, sans-serif';
    g.textAlign = 'center';
    g.fillText('BOX #12', 128, 252);
    g.fillStyle = 'rgba(240, 243, 246, 0.6)';
    g.font = '800 21px -apple-system, sans-serif';
    g.fillText(
      track.id === 'monaco' ? 'MONACO GP'
        : track.id === 'monza' ? 'ITALIAN GP'
        : track.id === 'silverstone' ? 'BRITISH GP'
        : track.id === 'imola' ? 'IMOLA GP'
        : track.id === 'spa' ? 'BELGIAN GP'
        : 'BRASIL GP',
      128,
      292
    );
    const boxTex = new THREE.CanvasTexture(c);
    boxTex.colorSpace = THREE.SRGBColorSpace;
    boxTex.anisotropy = 4;
    const pitBoxGeo = buildTrackRibbon(
      track, pitCfg.playerBoxS - 4.5, pitCfg.playerBoxS + 4.5, 4,
      (sp) => orderLatPair(pitSide * (sp.hw + 11.1), pitSide * (sp.hw + 7.7)),
      () => [0.032, 0.032],
      1 / 9, // the picture once over the 9 m
      false
    );
    const pitBoxMesh = new THREE.Mesh(
      pitBoxGeo,
      new THREE.MeshStandardMaterial({ map: boxTex, transparent: true, depthWrite: false, roughness: 0.92 })
    );
    pitBoxMesh.renderOrder = 3;
    pitBoxMesh.receiveShadow = true;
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

  // 8. Extended Continuous Solid Concrete Pit Divider Wall (height=1.22 from y-0.18 => top flush at y+1.04m!)
  const pitWallGeo = buildBarrierWall(
    track, pitCfg.wallStartS, pitCfg.exitWallEndS, 145,
    (sp, s) => getPitWallOffset(sp, s, pitCfg),
    1.22,
    false
  );
  const pitWall = new THREE.Mesh(pitWallGeo, new THREE.MeshStandardMaterial({ map: tex.concreteWallMap, vertexColors: true, roughness: 0.72 }));
  pitWall.castShadow = pitWall.receiveShadow = true;
  world.add(pitWall);

  // Signature red/white FIA safety rail cap sitting FLUSH on top of the solid concrete pit exit wall (zero air gap!)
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
        return [wOff - 0.245, wOff + 0.245];
      },
      () => [1.046, 1.046],
      0.16,
      false
    );
    world.add(new THREE.Mesh(capGeo, new THREE.MeshBasicMaterial({
      map: capTex,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    })));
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

  // Paved Grey Asphalt Paddock Apron beneath the F1 Team Transporter Trailers
  // (Skipped on tight Monaco peninsula where hw + 29..62m crosses directly onto the parallel Tabac / Swimming Pool track!)
  const isMonacoPit = (track.theme?.scenery || '') === 'monaco';
  if (!isMonacoPit) {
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
  }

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

  // Paddock Team Transporter Trailers parked neatly on the paved Paddock Apron (omitted on Monaco street peninsula!)
  if (!isMonacoPit) {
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
  // The other leg stands behind the barrier on its side, not on the verge where a car could reach it
  const [gantryL, gantryR] = legsBehindBarriers(track, 1.8, track.theme?.streetBarrierPad ? 1.2 : 1.6);
  const oppLegX = pitSide * (pitSide > 0 ? gantryL : gantryR);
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
    const px = (2 - i) * 1.48; // the first light is on the driver's left, which is +X here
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

  const streetPad = track.theme?.streetBarrierPad || 0;
  const pitCfg = resolvePitConfig(track);
  const pitSide = pitCfg.side ?? -1;
  const [behindL, behindR] = legsBehindBarriers(track, s, streetPad ? 1.2 : 1.9); // never on the road side of a barrier
  const overPitCorridor = isInPitWrapSpan(s, pitCfg.ribbonStartS - 6, pitCfg.exitRibbonEndS + 6);
  // Keep overhead bridge pillars strictly outside the pit lane / exit apron (local +X = LEFT, -X = RIGHT!)
  let leftExt = behindL;
  let rightExt = behindR;
  if (overPitCorridor) {
    if (pitSide < 0) leftExt = Math.max(leftExt, sp.hw + 13.4);
    else rightExt = Math.max(rightExt, sp.hw + 13.8);
  }
  const span = leftExt + rightExt;
  const centerX = 0.5 * (leftExt - rightExt); // local +X offset
  const steel = new THREE.MeshStandardMaterial({ color: 0x1e2632, metalness: 0.65, roughness: 0.35 });
  for (const legX of [leftExt, -rightExt]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(1.0, 8.6, 1.3), steel);
    leg.position.set(legX, 4.3, 0);
    leg.castShadow = true;
    g.add(leg);
  }
  const deck = new THREE.Mesh(new THREE.BoxGeometry(span + 1.4, 2.35, 1.65), steel);
  deck.position.set(centerX, 8.0, 0);
  deck.castShadow = true;
  g.add(deck);

  const bw = Math.min(span - 2.4, 13.6);
  const bh = bw * (160 / 1024);
  const signF = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), new THREE.MeshBasicMaterial({ map: boardTex }));
  signF.position.set(centerX, 8.0, -0.84);
  signF.rotation.y = Math.PI;
  g.add(signF);

  const signB = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), new THREE.MeshBasicMaterial({ map: boardTex }));
  signB.position.set(centerX, 8.0, 0.84);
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
      {
        // Rows of people run along the stand (the box's own mapping has them running up it)
        const q = seating.geometry.attributes.position, t = seating.geometry.attributes.uv;
        for (let v = 8; v < 12; v++) t.setXY(v, (q.getZ(v) + i * segLen) / 56, 0.5 - (gs.side * q.getX(v)) / slopeLen);
      }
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

  const streetPad = track.theme?.streetBarrierPad || 0;
  const isMonaco = (track.theme?.scenery || '') === 'monaco';
  const isMonza = (track.theme?.scenery || '') === 'monza';
  const skipFlatHoardings = isMonaco || isMonza || isInterlagos;

  // Prominent Polystyrene Braking Distance Marker Boards (150m, 100m, 50m) before EVERY major corner!
  const distDefs = [
    { d: 150, map: circuitBoards.d150 },
    { d: 100, map: circuitBoards.d100 },
    { d: 50,  map: circuitBoards.d50 },
  ];
  for (const bz of track.brakingZones || []) {
    for (const dd of distDefs) {
      const s = wrapS(bz.turnInS - dd.d, track.totalLength);
      // Keep boards out of Tunnel Louis II interior wall
      if (isMonaco && s >= 1561 && s <= 1971) continue;
      const sp = track.sampleAtS(s);
      // On tight street circuits, mount strictly outside the Armco wall (following Monaco's open chicane wall!)
      const boardW = streetPad ? 1.65 : 2.15;
      const mPt = isMonaco ? sampleMonacoWallPoint(track, s, bz.side) : null;
      const grp = new THREE.Group();
      if (mPt) {
        const extra = bz.side * (boardW * 0.5 + 0.42);
        grp.position.set(mPt.x + mPt.rx * extra, mPt.y, mPt.z + mPt.rz * extra);
        grp.rotation.y = Math.atan2(mPt.fx, mPt.fz);
      } else {
        const off = bz.side * (streetPad ? (sp.hw + streetPad + boardW * 0.5 + 0.35) : (sp.hw + 2.8));
        grp.position.set(sp.x + sp.rx * off, sp.y + sp.ry * off, sp.z + sp.rz * off);
        grp.rotation.y = Math.atan2(sp.fx, sp.fz);
      }

      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(boardW, streetPad ? 1.05 : 1.32, 0.16),
        new THREE.MeshBasicMaterial({ map: dd.map })
      );
      sign.position.y = streetPad ? 2.15 : 1.52;
      sign.castShadow = true;
      grp.add(sign);

      for (const px of streetPad ? [-0.55, 0.55] : [-0.75, 0.75]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, streetPad ? 1.75 : 1.1, 6), postMat);
        post.position.set(px, streetPad ? 0.88 : 0.55, 0);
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
    const drsW = streetPad ? 2.1 : 2.8;
    const off = bSide * (streetPad ? (sp.hw + streetPad + drsW * 0.5 + 0.38) : (sp.hw + 3.2));
    const grp = new THREE.Group();
    grp.position.set(sp.x + sp.rx * off, sp.y + sp.ry * off, sp.z + sp.rz * off);
    grp.rotation.y = Math.atan2(sp.fx, sp.fz);
    const sign = new THREE.Mesh(new THREE.BoxGeometry(drsW, 0.90, 0.16), new THREE.MeshBasicMaterial({ map: circuitBoards.drs }));
    sign.position.y = streetPad ? 2.35 : 1.85;
    grp.add(sign);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, streetPad ? 2.1 : 1.6, 6), postMat);
    post.position.y = streetPad ? 1.05 : 0.8;
    grp.add(post);
    world.add(grp);
  }

  // Trackside Barrier Sponsor Hoardings flush on concrete wall face
  // (Monaco, Monza & Interlagos bake high-res sponsor panels straight into their curved barrier atlases!)
  const sponsorTexes = [circuitBoards.main, circuitBoards.alt, circuitBoards.pirelli, circuitBoards.event];
  const spGeo = new THREE.PlaneGeometry(streetPad ? 7.8 : 11.0, streetPad ? 1.02 : 1.25);
  let k = 0;
  for (let s = 80; !skipFlatHoardings && s < track.totalLength - 40; s += (streetPad ? 52 : 46)) {
    // Skip inside Monaco's illuminated Louis II Tunnel
    if (isMonaco && s >= 1561 && s <= 1971) { k++; continue; }
    const sp = track.sampleAtS(s);
    // Avoid flat billboard chords cutting across tight curved street Armco apexes (Sainte Dévote, Fairmont, Nouvelle Chicane)
    if (streetPad && Math.abs(sp.curvature) > 0.018) { k++; continue; }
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
    // Face the road on either side, so the lettering never reads mirrored
    panel.rotation.y = Math.atan2(sp.fx, sp.fz) + Math.PI * (side === -1 ? 1.5 : 0.5);
    world.add(panel);
    k++;
  }

  // Marshal Observation Huts (safety orange roofs around infield!)
  const hutBodyMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.7 });
  const hutRoofMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.5 });
  const hutList = isInterlagos
    ? [355, 650, 1410, 2060, 2450, 2740, 2970, 3260]
    : isMonaco
      ? [327, 738, 1078, 1432, 2097, 2403, 2865]
      : track.id === 'monza'
        ? [545, 1140, 1680, 2190, 2660, 3300, 3760, 4120]
        : [600, 1140, 1680, 2190, 2660, 3300, 3760, 4120];
  for (const ms of hutList) {
    const sp = track.sampleAtS(ms);
    const hSide = isMonaco ? 1 : (!isInterlagos && track.hasGravelAt(ms, -1, 8) ? 1 : -1);
    const mPt = isMonaco
      ? sampleMonacoWallPoint(track, ms, hSide)
      : (isInMonzaOpenChicane(track, ms) ? sampleMonzaWallPoint(track, ms, hSide) : null);
    const hut = new THREE.Group();
    if (mPt) {
      hut.position.set(mPt.x + mPt.rx * hSide * 2.4, mPt.y, mPt.z + mPt.rz * hSide * 2.4);
      hut.rotation.y = Math.atan2(mPt.fx, mPt.fz);
    } else {
      const off = hSide * (streetPad ? sp.hw + streetPad + 2.3 : sp.hw + 15.8);
      hut.position.set(sp.x + sp.rx * off, sp.y + sp.ry * off, sp.z + sp.rz * off);
      hut.rotation.y = Math.atan2(sp.fx, sp.fz);
    }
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

function* _buildTerrainLakesAndSkyline(world, track, tex) {
  // 1. Extended 6000m x 6000m Non-Repeating Organic Bowl Terrain (ZERO horizon void cutoff!)
  const size = 6000;
  const segs = 180;
  const geo = new THREE.PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI * 0.5);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    if (i % 800 === 799) yield;
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, track.sampleTerrainElevation(x, z));
  }
  geo.computeVertexNormals();

  const scenery = track.theme?.scenery || 'interlagos';
  const isMonacoTerrain = scenery === 'monaco';
  let terrainMat = new THREE.MeshStandardMaterial({
    map: isMonacoTerrain ? createMonacoTerrainTexture() : tex.grassMap,
    roughness: isMonacoTerrain ? 0.92 : 0.96,
    metalness: 0.0,
  });
  if (!isMonacoTerrain) terrainMat = _injectOrganicGrassShader(terrainMat);
  if (isMonacoTerrain) { // bare paving and rock down in the town, green scrub up the mountain
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const patch = 22 * Math.sin(x * 0.021 + z * 0.013) + 14 * Math.sin(z * 0.037 - x * 0.019);
      const k = Math.max(0, Math.min(1, (pos.getY(i) + patch - 62) / 70)) * 0.9;
      col[i * 3] = 1 - k * 0.62; col[i * 3 + 1] = 1 - k * 0.44; col[i * 3 + 2] = 1 - k * 0.72;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    terrainMat.vertexColors = true;
  }
  const terrain = new THREE.Mesh(geo, terrainMat);
  terrain.receiveShadow = true;
  world.add(terrain);

  if (scenery === 'imola') {
    _buildImolaScenery(world, track);
    return;
  }
  if (scenery === 'silverstone') {
    _buildSilverstoneScenery(world, track);
    yield;
    yield* buildSilverstoneScenery(world, track);
    return;
  }
  if (scenery === 'monza') {
    yield;
    yield* buildMonzaScenery(world, track, { buildTrackRibbon, tex });
    return;
  }
  if (scenery === 'spa') {
    yield;
    yield* buildSpaScenery(world, track, terrain);
    return;
  }
  if (scenery === 'monaco') {
    yield;
    yield* buildMonacoScenery(world, track, { buildTrackRibbon, buildBarrierWall, tex });
    return;
  }

  yield;

  yield* buildInterlagosScenery(world, track, { buildTrackRibbon, tex });
}

/** Authentic Northamptonshire airfield scenery for Silverstone: RAF heritage aprons, Tech Park hangars & hospitality pavilions! */
function _buildSilverstoneScenery(world, track) {
  // 1. Subtle weathered WWII RAF Silverstone crossed infield concrete runway aprons (tucked safely inside circuit!)
  const apronMat = new THREE.MeshStandardMaterial({ color: 0x5c636c, roughness: 0.94, metalness: 0.04 });
  const stripeMat = new THREE.MeshBasicMaterial({ color: 0xd8dee6 });
  const strips = [
    { x: -75,  z: 350, len: 390, w: 30, rotY: 0.42 },
    { x: -120, z: 390, len: 320, w: 24, rotY: -0.96 },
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

  // 1b. Iconic Imola orange/yellow anti-cut FIA chicane apex sausage strips & flexible bollards
  //     framing Tamburello (T2-T3), Villeneuve (T5-T6) & Variante Alta (T14-T15) strictly outside kerbs!
  {
    const sausageGeo = new THREE.BoxGeometry(0.46, 0.14, 2.55);
    const bollardGeo = new THREE.CylinderGeometry(0.08, 0.11, 0.42, 8);
    const orangeMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.48 });
    const yellowMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.42 });
    const chicaneApexes = [
      // Variante Tamburello (T2 Left, T3 Right)
      [828, -1], [840, -1], [852, -1],
      [886,  1], [899,  1], [912,  1],
      // Variante Villeneuve (T5 Left, T6 Right)
      [1464, -1], [1478, -1],
      [1542,  1], [1556,  1],
      // Variante Alta (T14 Right, T15 Left)
      [3492,  1], [3502,  1],
      [3518, -1], [3528, -1],
    ];
    const sInst = new THREE.InstancedMesh(sausageGeo, orangeMat, chicaneApexes.length);
    const bInst = new THREE.InstancedMesh(bollardGeo, yellowMat, chicaneApexes.length);
    const tmp = new THREE.Object3D();
    chicaneApexes.forEach(([as, side], idx) => {
      const sp = track.sampleSmoothAtS(as);
      const yaw = Math.atan2(sp.fx, sp.fz);
      const offS = side * (sp.hw + 1.52);
      tmp.position.set(sp.x + sp.rx * offS, sp.y + sp.ry * offS + 0.07, sp.z + sp.rz * offS);
      tmp.rotation.set(0, yaw, 0);
      tmp.scale.set(1, 1, 1);
      tmp.updateMatrix();
      sInst.setMatrixAt(idx, tmp.matrix);

      const offB = side * (sp.hw + 1.98);
      tmp.position.set(sp.x + sp.rx * offB, sp.y + sp.ry * offB + 0.21, sp.z + sp.rz * offB);
      tmp.updateMatrix();
      bInst.setMatrixAt(idx, tmp.matrix);
    });
    world.add(sInst, bInst);
  }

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
  if (gpuTrack) return gpuTrack.grass(mat);
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWorldPosG;
        #ifdef VERGE
          attribute float edgeDistance;
          varying float vEdgeDistance;
        #endif`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef VERGE
          vEdgeDistance = edgeDistance;
        #endif`)
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWorldPosG = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWorldPosG;
        #ifdef VERGE
          varying float vEdgeDistance;
        #endif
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
        float shadeMask = (1.0 - smoothstep(0.12, 0.36, gMacro)) * 0.28;
        diffuseColor.rgb = mix(diffuseColor.rgb, dryEarth, dryMask);
        diffuseColor.rgb = mix(diffuseColor.rgb, lushOlive * 0.68, shadeMask);
        diffuseColor.rgb *= mowBand * (0.86 + gFine * 0.26);
        #ifdef VERGE
          float worn = 1.0 - smoothstep(0.04, 0.32 + gFine * 0.72, vEdgeDistance);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.135, 0.065), worn * 0.68);
        #endif`
      );
  };
  return mat;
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
  // Monza's woods stand against the sun, where the standard material's sheen bleached whole trees white
  const canopyMat = track.theme?.scenery === 'monza'
    ? new THREE.MeshLambertMaterial({
      map: tex.foliageMap, alphaTest: 0.36, side: THREE.DoubleSide, emissiveMap: tex.foliageMap, emissive: 0x2c3030,
    })
    : new THREE.MeshStandardMaterial({
      map: tex.foliageMap,
      alphaTest: 0.36,
      side: THREE.DoubleSide,
      roughness: 0.86,
      metalness: 0.0,
    });

  const sceneryKind = track.theme?.scenery || 'interlagos';
  // Monaco builds sculpted Mediterranean Date Palms in monacoScenery.js instead of northern-European forest blobs!
  if (sceneryKind === 'monaco') return;
  const isImola = sceneryKind === 'imola';
  const isSilverstone = sceneryKind === 'silverstone';
  const isMonza = sceneryKind === 'monza';
  const isMonaco = false;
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
      // Keep WWII RAF crossed infield runway aprons open and unobstructed
      if (Math.hypot(x + 95, z - 365) < 230) continue;
    } else if (isMonza) {
      // Keep historic 1955 Sopraelevata banking arcs, Villa Reale & Paddock Plaza clear of random trees
      if (Math.hypot(x + 95, z - 565) < 135) continue;
      if (Math.hypot(x + 210, z + 560) < 125) continue;
      if (Math.hypot(x + 740, z + 220) < 95) continue;
      if (Math.hypot(x + 475, z - 260) < 68) continue;
    } else if (isMonaco) {
      // Keep Port Hercule harbor & Mediterranean Sea completely clear of trees!
      if ((x > -280 && z > -35) || x > 365 || z > 495) continue;
    } else {
      // Keep Kartódromo Ayrton Senna, Ferris Wheel, both Heineken Villages & lakes clear of random trees
      if (Math.hypot(x - 85, z - 310) < 92) continue;
      if (Math.hypot(x - 165, z - 240) < 48) continue;
      if (Math.hypot(x - 220, z - 60) < 58) continue;
      if (Math.hypot(x + 10, z + 310) < 58) continue;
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

  const crownRandom = mulberry32(9417);
  candidates.forEach((c, i) => {
    dummy.position.set(c.x, c.y + 1.9 * c.scale, c.z);
    dummy.rotation.set(0, c.rot, 0);
    dummy.scale.set(c.scale, c.scale, c.scale);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);

    // Vary crown aspect and shade without changing planting positions or instance count.
    const stand = Math.sin(c.x * 0.031 + c.z * 0.018) * Math.cos(c.z * 0.042);
    const spread = 0.76 + crownRandom() * 0.29 + stand * 0.09;
    const height = 1.86 - spread + crownRandom() * 0.16;
    const leaf = leafPalette[Math.floor(crownRandom() * leafPalette.length)];
    const fork = c.rot + (crownRandom() - 0.5) * 1.9;
    const reach = 0.68 + crownRandom() * 0.96;
    const layers = [
      [0, 5.1, 0, 1.16 * spread, 1.06 * height],
      [Math.cos(fork) * reach, 3.52 + crownRandom() * 1.12, Math.sin(fork) * reach, 0.92 * spread, 0.84],
    ];
    for (let k = 0; k < 2; k++) {
      const [ox, oy, oz, sx, sy] = layers[k];
      dummy.position.set(c.x + ox * c.scale, c.y + oy * c.scale, c.z + oz * c.scale);
      dummy.rotation.set(0, c.rot + k * 1.55, 0);
      // Offset the lower bough and flatten the windward axis by grove.
      dummy.scale.set(c.scale * sx, c.scale * sy, c.scale * sx * (0.91 + stand * 0.14));
      dummy.updateMatrix();
      const pi = i * 2 + k;
      canopies.setMatrixAt(pi, dummy.matrix);
      cTmp.setHex(c.isIpe ? 0xffd54a : leaf).multiplyScalar((k ? 0.78 : 1) * (1 + 0.17 * stand));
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
