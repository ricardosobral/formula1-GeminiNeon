import * as THREE from 'three';

// Light trails around the player's car that show which mode is in use:
//   Active aero   long, smooth GREEN lines flowing over the front tires and the rear wing
//   Boost         short, fast BLUE dashes racing past the car, plus two trails from its tail (whiter in Overtake)
// Everything is one mesh moved in the vertex shader: one draw call while a mode is on, none when both are off.

const SEGMENTS = 26;
const AERO = 0, DASH = 1, TAIL = 2;

// Fixed "random" numbers, so the pattern is the same on every start
const rnd = (i, k) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };

function buildGeometry() {
  const lanes = []; // [x, y, kind, phase, length, width]
  for (const side of [-1, 1]) {
    for (let i = 0; i < 8; i++) {
      lanes.push([side * (0.56 + i * 0.066), 0.90 + rnd(i, side) * 0.12, AERO, rnd(i, side + 5), 2.8 + rnd(i, 3) * 1.8, 0.007]);
    }
    for (let i = 0; i < 12; i++) {
      lanes.push([side * (1.25 + rnd(i, side + 9) * 1.15), 0.10 + rnd(i, side + 13) * 0.95, DASH, rnd(i, side + 17), 1.1 + rnd(i, 19) * 1.5, 0.009]);
    }
    lanes.push([side * 0.46, 0.92, TAIL, 0, 3.6, 0.020]);
    lanes.push([side * 0.30, 0.34, TAIL, 0.5, 2.8, 0.026]);
  }

  const geo = new THREE.InstancedBufferGeometry();
  const strip = [], index = [];
  for (let s = 0; s <= SEGMENTS; s++) {
    strip.push(-1, s / SEGMENTS, 0, 1, s / SEGMENTS, 0);
    if (s < SEGMENTS) { const a = s * 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(strip, 3));
  geo.setIndex(index);
  geo.setAttribute('aLane', new THREE.InstancedBufferAttribute(new Float32Array(lanes.flatMap((l) => l.slice(0, 4))), 4));
  geo.setAttribute('aSize', new THREE.InstancedBufferAttribute(new Float32Array(lanes.flatMap((l) => l.slice(4, 6))), 2));
  geo.instanceCount = lanes.length;
  return geo;
}

const VERT = /* glsl */ `
  attribute vec4 aLane;
  attribute vec2 aSize;
  uniform float uAeroFlow, uBoostFlow, uAero, uBoost;
  varying float vAcross, vGlow, vKind;

  // Where a lane runs at distance z along the car (front +, rear -)
  vec3 lanePoint(float z) {
    vec3 p = vec3(aLane.x, aLane.y, z);
    if (aLane.z < 0.5) {
      p.y = mix(0.68, aLane.y, smoothstep(5.4, 1.9, z));              // up and over the front tires (their top is at 0.74)
      float toWing = smoothstep(0.6, -1.9, z);
      p.x = mix(p.x, sign(p.x) * (abs(p.x) - 0.40), toWing);          // in towards the rear wing
      p.y = mix(p.y, aLane.y + 0.22, toWing);                         // and just above it
    }
    return p;
  }

  void main() {
    float u = position.y, kind = aLane.z;
    float z, fade, on;
    if (kind < 0.5) {
      float t = fract(uAeroFlow + aLane.w);
      z = mix(5.4, -7.0 - aSize.x, t) + u * aSize.x;
      fade = smoothstep(5.4, 3.0, z) * smoothstep(-7.0, -3.0, z) * sin(u * 3.14159);
      on = uAero;
    } else if (kind < 1.5) {
      float t = fract(uBoostFlow + aLane.w);
      z = mix(9.0, -9.0, t) + u * aSize.x;
      fade = smoothstep(9.0, 5.0, z) * smoothstep(-9.0, -5.0, z) * (1.0 - u) * smoothstep(0.0, 0.12, u);
      on = uBoost;
    } else {
      z = -2.55 - u * aSize.x * uBoost;
      fade = (1.0 - u) * (1.0 - u) * (0.82 + 0.18 * sin(uBoostFlow * 37.699 - u * 16.0 + aLane.w * 6.0));
      on = uBoost;
    }
    vec4 mv = modelViewMatrix * vec4(lanePoint(z), 1.0);
    vec3 along = (modelViewMatrix * vec4(lanePoint(z - 0.05) - lanePoint(z + 0.05), 0.0)).xyz;
    vec3 side = normalize(cross(along, mv.xyz) + vec3(0.0, 1e-5, 0.0));
    float dist = -mv.z;
    float width = max(aSize.y, dist * 0.0011);                        // never thinner than about a pixel
    mv.xyz += side * position.x * width;
    vAcross = position.x;
    vKind = kind;
    vGlow = fade * on * smoothstep(0.6, 2.6, dist);                   // fades out right in front of the lens
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAG = /* glsl */ `
  uniform float uOvertake, uReplay;
  varying float vAcross, vGlow, vKind;
  void main() {
    float core = 1.0 - abs(vAcross);
    vec3 green = mix(vec3(0.02, 0.95, 0.42), vec3(0.55, 1.0, 0.75), core * core);
    vec3 blue = mix(vec3(0.02, 0.42, 1.0), vec3(0.45, 0.90, 1.0), core * core);
    blue = mix(blue, vec3(0.62, 0.88, 1.0), uOvertake * 0.6);
    vec3 c = vKind < 0.5 ? green * 0.95 : blue * 1.3;
    // Replays draw straight to the screen, without the race picture's bloom and grading: deeper colours look the same there
    c = mix(c, pow(min(c, vec3(1.0)), vec3(2.2)), uReplay);
    gl_FragColor = vec4(c, vGlow * core * 0.72);
    #include <colorspace_fragment>
  }
`;

let trailMaterialFactory;
export function setTrailMaterialFactory(factory) { trailMaterialFactory = factory; }

export class ModeFx {
  /** @param {THREE.Object3D} carRoot the car's root: +Z forward, y = 0 on the road */
  constructor(carRoot) {
    this.aero = 0;  // 0..1, eased
    this.boost = 0;
    this.uniforms = {
      uAeroFlow: { value: 0 }, uBoostFlow: { value: 0 },
      uAero: { value: 0 }, uBoost: { value: 0 }, uOvertake: { value: 0 }, uReplay: { value: 0 },
    };
    const options = {
      toneMapped: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    };
    const material = trailMaterialFactory ? trailMaterialFactory(options, this.uniforms) : new THREE.ShaderMaterial({
      ...options, uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG,
    });
    this.mesh = new THREE.Mesh(buildGeometry(), material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;
    carRoot.add(this.mesh);
  }

  /** `replay` = drawing a replay; `snap` shows the modes without easing (the replay is paused or being scrubbed). */
  update(dt, phys, { replay = false, snap = false } = {}) {
    const ease = (cur, on) => {
      if (snap) return on ? 1 : 0;
      const next = cur + ((on ? 1 : 0) - cur) * (1 - Math.exp(-dt * (on ? 12 : 6)));
      return !on && next < 0.01 ? 0 : next;
    };
    this.aero = ease(this.aero, phys.drsActive);
    this.boost = ease(this.boost, phys.ersActive);
    const u = this.uniforms;
    u.uReplay.value = replay ? 1 : 0;
    const pace = 0.45 + Math.min(1, (phys.speed || 0) / 85) * 0.55;
    u.uAeroFlow.value = (u.uAeroFlow.value + dt * 2.1 * pace) % 1;
    u.uBoostFlow.value = (u.uBoostFlow.value + dt * 3.0 * pace) % 1;
    u.uAero.value = this.aero;
    u.uBoost.value = this.boost;
    u.uOvertake.value += ((phys.overtakeActive ? 1 : 0) - u.uOvertake.value) * Math.min(1, dt * 10);
    this.mesh.visible = this.aero > 0 || this.boost > 0;
  }
}
