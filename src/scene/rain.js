import { SprayTrail } from './sprayTrail.js';
import * as THREE from 'three';
import { shelter, waterAt } from '../track/rain.js';

const DROPS = [570, 1080, 1890, 2800];
const PAIRS = [5, 8, 11, 14];
const MAX_PUFFS = 24 * 2 * PAIRS[3];
const { smoothstep, clamp } = THREE.MathUtils;
const dynamic = (n, size) => new THREE.BufferAttribute(new Float32Array(n * size), size)
  .setUsage(THREE.DynamicDrawUsage);

// Wrap a world-space volume around the eye. Camera motion passes through the
// drops rather than dragging a screen-aligned curtain around corners.
function wrap(x, span) {
  return x - span * Math.floor(x / span + 0.5);
}

function makeRain() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', dynamic(DROPS[3] * 2, 3));
  // r172 ignores vertex alpha on WebGPU. Use a linearly sampled opacity
  // ramp in the colour map so each drop tapers on both backends.
  geo.setAttribute('uv', dynamic(DROPS[3] * 2, 2));
  const ramp = new THREE.DataTexture(new Uint8Array([255,255,255,0, 255,255,255,255]),2,1);
  ramp.magFilter = ramp.minFilter = THREE.LinearFilter;
  ramp.needsUpdate = true;
  const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
    color: 0xddeeff, map: ramp, transparent: true, depthWrite: false,
  }));
  lines.frustumCulled = false;
  lines.renderOrder = 2;
  lines.name = 'Rain streaks';
  return lines;
}

function makeSpray(map) {
  const geo = new THREE.BufferGeometry();
  const uv = new Float32Array(MAX_PUFFS * 8);
  const indices = new Uint16Array(MAX_PUFFS * 6);
  for (let i = 0; i < MAX_PUFFS; i++) {
    const v = i * 4;
    indices.set([v, v+1, v+2, v, v+2, v+3], i * 6);
    uv.set([0,0, 1,0, 1,1, 0,1], i * 8);
  }
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('position', dynamic(MAX_PUFFS * 4, 3));
  geo.setAttribute('uv1', dynamic(MAX_PUFFS * 4, 2));

  // Three r172's WebGPU path ignores vertex alpha. Sample a two-texel
  // linear ramp with a constant second UV per quad for identical fades.
  const ramp = new THREE.DataTexture(new Uint8Array([0,0,0,255, 255,255,255,255]), 2, 1);
  ramp.channel = 1;
  ramp.magFilter = ramp.minFilter = THREE.LinearFilter;
  ramp.needsUpdate = true;
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    map, alphaMap: ramp, color: 0xe2efff, transparent: true, depthWrite: false,
    side: THREE.DoubleSide, forceSinglePass: true,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  mesh.name = 'Tyre spray';
  return mesh;
}

export class RainEffects {
  constructor(scene) {
    this.scene = scene;
    this.time = 0;
    this.trails = new WeakMap();
    this.point = new THREE.Vector3();
    this.right = new THREE.Vector3();
    this.up = new THREE.Vector3();
    this.road = {};
  }

  update(game, dt, amount) {
    const replay = game.replay?.active ? game.replay : null;
    if (!(amount > 0) || (!game.started && !game.customCamera && !replay)) {
      if (this.group?.visible) {
        this.group.visible = false;
        this.trails = new WeakMap();
      }
      return;
    }
    if (!this.group) {
      this.group = new THREE.Group();
      this.rain = makeRain();
      this.spray = makeSpray(game.textures.smokeMap);
      this.group.add(this.rain, this.spray);
      this.scene.add(this.group);
      this.seeds = new Float32Array(DROPS[3] * 4);
      let seed = 71;
      for (let i = 0; i < this.seeds.length; i++) {
        seed = seed * 16807 % 2147483647;
        this.seeds[i] = seed / 2147483647;
      }
    }
    this.group.visible = true;
    if (!replay && !game.paused && !game.menuOpen) this.time += Math.min(dt, 0.1);
    const time = replay ? replay.cursorSec : this.time;
    if (this.replaying !== !!replay || this.track !== game.track) {
      this.replaying = !!replay;
      this.track = game.track;
      this.trails = new WeakMap();
    }
    const player = replay ? replay.proxyPhys : game.physics;
    const focus = replay?.activeFocusPhys || player;
    const camera = game.camera;
    const eye = camera.position;
    const detail = game.graphics.detail;
    const fixed = game.customCamera || (replay ? replay.camMode === 'tv' || replay.camMode === 'low' : game.camIndex === 5);
    let cover = 0;
    if (game.trackId === 'monaco') {
      if (fixed || replay?.camMode === 'heli') {
        const road = game.track.projectPoint(eye.x, eye.z);
        if (eye.y < road.groundY + 6 && Math.abs(road.lat) < 12) cover = shelter(road.s, game.trackId);
      } else {
        cover = shelter(focus.trackS, game.trackId);
      }
    }
    this.rain.visible = cover < 1;
    if (this.rain.visible) this.streaks(eye, time, detail, amount * (1 - cover), fixed ? 0 : focus.speed, focus.yaw);

    // World-space quads also face the opposite way in the wing mirrors.
    this.right.set(1,0,0).applyQuaternion(camera.quaternion);
    this.up.set(0,1,0).applyQuaternion(camera.quaternion);
    this.count = 0;
    this.plume(game, game.carModel.root, player.speed, player.trackS, amount, time, 0);
    if (game.ai.visible) {
      const cars = game.ai.cars;
      for (let i = 0; i < cars.length && this.count < MAX_PUFFS; i++) {
        const c = cars[i];
        // Replay moves the model but leaves the live simulation's lap distance alone.
        this.plume(game, c.model.root, replay ? c._replaySpeed : c.speed, replay ? null : c.s, amount, time, i+1);
      }
    }
    this.spray.visible = this.count > 0;
    if (this.count) {
      const geo = this.spray.geometry;
      geo.setDrawRange(0, this.count * 6);
      geo.attributes.position.needsUpdate = geo.attributes.uv1.needsUpdate = true;
    }
  }

  streaks(eye, time, detail, amount, speed, yaw) {
    const geo = this.rain.geometry;
    const pos = geo.attributes.position, uv = geo.attributes.uv;
    const n = Math.ceil(DROPS[detail] * (0.32 + 0.68 * amount));
    const vx = 2.2 - Math.sin(yaw) * speed;
    const vz = 0.8 - Math.cos(yaw) * speed;
    const seed = this.seeds;
    let v = 0;
    for (let i = 0; i < n * 4; i += 4) {
      const fall = 10 + seed[i+3] * 6;
      const x = wrap(seed[i] * 32 + time * 2.2 - eye.x, 32);
      const y = wrap(seed[i+1] * 14 - time * fall - eye.y, 14);
      const z = wrap(seed[i+2] * 32 + time * 0.8 - eye.z, 32);
      const d2 = x*x + y*y + z*z;
      if (d2 < 4 || d2 > 256) continue;
      // Short, fine drops, with a few larger ones crossing the shutter.
      // Fade at both ends of the volume rather than popping in at the lens.
      const radius = seed[i+3]**2;
      const exposure = 0.004 + radius * 0.009;
      const alpha = (0.38 + 0.62*radius)*smoothstep(d2,4,20)*(1-smoothstep(d2,135,256));
      uv.setXY(v,0.25+alpha*0.05,0.5);
      uv.setXY(v+1,0.25+alpha*0.50,0.5);
      pos.setXYZ(v++, eye.x+x, eye.y+y, eye.z+z);
      pos.setXYZ(v++, eye.x+x+vx*exposure, eye.y+y-fall*exposure, eye.z+z+vz*exposure);
    }
    pos.needsUpdate = uv.needsUpdate = true;
    geo.setDrawRange(0, v);
    this.rain.material.opacity = (0.21 + 0.18 * amount) * Math.min(1, amount * 4);
  }

  // Track the path of the axle so spray hangs in a corner after the car turns.
  plume(game, root, speed, s, amount, time, id) {
    if (!root.visible || !(speed > 4)) {
      this.trails.delete(root);
      return;
    }
    const eye = game.camera.position;
    const distance = root.position.distanceTo(eye);
    const detail = game.graphics.detail;
    const range = 95 + detail * 55;
    if (distance >= range) return;
    const { x, z } = root.position;
    if (s === null) s = game.track.projectPoint(x, z).s;
    const road = game.track.sampleAtS(s, this.road);
    const offset = (x-road.x)*road.rx + (z-road.z)*road.rz - road.racingLine;
    let trail = this.trails.get(root);
    if (!trail) {
      trail = new SprayTrail();
      this.trails.set(root,trail);
    }
    trail.record(root,time,s,offset,game.track.totalLength);
    const pace = smoothstep(speed, 4, 58);
    const intensity = smoothstep(speed, 4, 16) * (0.18 + 0.82 * pace);
    const pairs = distance > 70 ? 4 : PAIRS[detail];
    const density = (1 - smoothstep(distance, range * 0.75, range)) * intensity * 11 / pairs;
    // Narrow fans shed by the front tyres, just outboard of the floor.
    // Keep them well below the sight line of both onboard cameras.
    if (distance < 45 && (detail > 0 || !id)) {
      for (const side of [-1,1]) {
        const depth = waterAt(amount,(s+1.68)%game.track.totalLength,offset+side*0.8,game.trackId);
        if (depth < 0.04) continue;
        for (let j=0; j<3 && this.count<MAX_PUFFS; ++j) {
          const t = ((j + time*8 + id*0.47)/3)%1;
          const mist = this.point.set(-side*(0.86+0.48*t),0.085+0.16*t,1.54-t*1.26)
            .applyQuaternion(root.quaternion).add(root.position);
          this.puff(mist,0.31+0.57*t,0.18+0.45*t,depth*intensity*(1-t)*0.51);
        }
      }
    }
    const lifetime = 0.34 + 0.18 * amount;
    for (let i = 0; i < pairs * 2 && this.count < MAX_PUFFS; i++) {
      const side = (i & 1) ? 1 : -1;
      const seed = this.seeds[id * 32 + i];
      const age = ((i >> 1) / pairs + time / lifetime + seed * 0.55 / pairs) % 1;
      // Initially entrained in the diffuser wake, then decelerating into mist.
      const delay = lifetime * age * (0.34 + 0.66 * age);
      const source = trail.sample(time-delay,speed);
      const lat = source.offset + side * 0.77;
      const tyreS = (source.s - 2.05 + trail.lap) % trail.lap;
      // Sample at half strength to recover pool peaks even where heavy rain
      // saturates waterAt. Compare to the local film, not to the dry line.
      const depth = 2 * waterAt(0.5, tyreS, lat, game.trackId);
      if (!depth) continue;
      const wet = Math.min(1, depth * amount);
      const film = 0.8 + 0.2 * smoothstep(Math.abs(lat), 0.4, 2.6);
      const splash = smoothstep(depth - film, 0.02, 0.24) * Math.sqrt(amount);
      const spread = age * (0.52 + 1.45 * pace);
      const width = 0.74 + spread * 3.6 + splash * 1.6;
      const height = width * (0.47 + seed*0.26) + splash*pace*0.72;
      const lateral = side * (0.77 + spread * (seed - 0.32) + splash * Math.sin(age * Math.PI));
      const p = this.point.set(-lateral, height * (0.32 + seed * 0.16), -2.05-source.extra)
        .applyQuaternion(source.rot).add(source.pos);
      // The fine mist blows with the same light crosswind as the rain.
      p.x += 2.2*delay;
      p.z += 0.8*delay;
      const fade = smoothstep(p.distanceTo(eye), 0.7, 2.7) * (1 - smoothstep(age, 0.57, 1));
      const alpha = clamp(wet * density * fade * (0.89 + splash * 0.54), 0, 1);
      if (alpha > 0.005) this.puff(p, width, height, alpha);
    }
  }

  puff(p, width, height, alpha) {
    const { position, uv1 } = this.spray.geometry.attributes;
    const r = this.right, u = this.up;
    const v = this.count++ * 4;
    for (let j = 0; j < 4; j++) {
      const w = j === 0 || j === 3 ? -width/2 : width/2;
      const h = j < 2 ? -height/2 : height/2;
      position.setXYZ(v+j, p.x+r.x*w+u.x*h, p.y+r.y*w+u.y*h, p.z+r.z*w+u.z*h);
      uv1.setXY(v+j, 0.25 + 0.5 * alpha, 0.5);
    }
  }
}
