import assert from 'node:assert/strict';
import { FrameStats, Graphics } from '../../src/ui/graphics.js';
const stats = new FrameStats();
for (let i = 0; i < 4000; i++) stats.record(1000 / 120);
assert.equal(Math.round(1000 / stats.p99), 120);
assert.ok(stats.count <= 3601 && stats.count >= 3599);
stats.record(200);
assert.equal(stats.hitches, 1);
for (let i = 0; i < 3800; i++) stats.record(1000 / 120);
assert.equal(stats.hitches, 0);
const g = new Graphics();
const run = (n, ms, active = true) => { for (let i=0;i<n;i++) g.sample(ms,active); };
run(500, 40, false); run(180, 8.33); run(1, 90);
assert.equal(g.scale, 1);
run(100, 25); assert.equal(g.scale, 0.9);
run(1500, 25); assert.equal(g.scale, 0.7);
assert.match(g.recommendation(), /Recommended: Auto/);
run(3000, 16.67); assert.equal(g.scale, 1);
g.configure('auto',120); run(1000, 1000/60); assert.equal(g.scale,1);
g.configure('performance',60); run(1000, 8); assert.equal(g.scale,0.8);
g.configure('quality',90); run(1000, 25); assert.equal(g.scale,1);
run(45, 1000/30); assert.equal(g.scale, 1);
run(30, 1000/30); assert.equal(g.scale, 0.8);
run(950, 16.67); assert.equal(g.scale, 1);
for (const preset of ['auto','balanced','quality','ultra']) {
  g.configure(preset,60);
  run(250, 1000/30); assert.equal(g.fixedCadence,true); assert.ok(g.scale <= 0.8);
  run(150, 1000/60); assert.equal(g.fixedCadence,false);
}
for (const [mode,scale,detail] of [['auto',1,1],['performance',0.8,0],['balanced',0.9,1],['quality',1,2],['ultra',1,3]]) {
  g.configure(mode,60);
  assert.equal(g.detail,detail);
  run(500, 40, false);
  assert.match(g.recommendation(), /Drive for/);
  run(20, 32);
  assert.equal(g.scale,scale);
  run(360, 32);
  assert.equal(g.detail,0);
  assert.match(g.recommendation(), /Recommended: Performance/);
  assert.equal(g.preset,mode);
  run(3000, 16.67);
  assert.equal(g.scale,scale);
  assert.equal(g.detail,detail);
}
g.configure('auto',120);
run(900,1000/60);
assert.match(g.recommendation(), /Recommended: Auto/);
g.configure('ultra',60);
run(600,21);
assert.match(g.recommendation(), /Recommended: Balanced/);
assert.equal(g.preset,'ultra');

const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
let saved = '{"preset":"balanced","target":90}';
Object.defineProperty(globalThis, 'localStorage', { configurable:true, value:{
  getItem: () => saved,
  setItem(key, value) { assert.equal(key,'gn_graphics_v1'); saved = value; },
}});
try {
  const prefs = new Graphics();
  assert.equal(prefs.motionBlur,true);
  assert.equal(prefs.motion,1);
  prefs.motionBlur = false;
  prefs.motion = 0.35;
  prefs.configure('ultra',120);
  prefs.save();
  assert.deepEqual(JSON.parse(saved), {preset:'ultra',target:120,motionBlur:false,motion:0.35});
  const loaded = new Graphics();
  assert.equal(loaded.motionBlur,false);
  assert.equal(loaded.motion,0.35);
  saved = '{"motion":-2,"motionBlur":"false"}';
  assert.equal(new Graphics().motion,0);
  assert.equal(new Graphics().motionBlur,true);
  saved = '{"motion":2}';
  assert.equal(new Graphics().motion,1);
} finally {
  if (storage) Object.defineProperty(globalThis,'localStorage',storage);
  else delete globalThis.localStorage;
}
console.log('Preset details, load recovery, driving recommendations and local motion preferences passed');
console.log('Frame percentiles, rolling expiry, pause, adaptive scale, display cadence and fixed modes passed');

// A request for WebGPU isn't proof the browser gave us a WebGPU device.
const { chooseRenderer, rendererUrl } = await import('../../src/ui/rendererChoice.js');
const home = 'https://example.org/?track=spa&phone=1#grid';
const request = rendererUrl(home, true);
assert.equal(rendererUrl(request, false), home);
let imports = 0;
const load = async () => { imports++; return {renderer:{backend:{isWebGPUBackend:true}}}; };
assert.equal((await chooseRenderer(home, true, load)).fallback, false);
assert.equal((await chooseRenderer(request, false, load)).fallback, true);
assert.equal((await chooseRenderer(rendererUrl(request, false, true), true, load)).fallback, true);
assert.equal(imports, 0);
assert.equal((await chooseRenderer(request, true, load)).gpu.renderer.backend.isWebGPUBackend, true);
assert.equal(imports, 1);
assert.equal((await chooseRenderer(request, true, async () => ({renderer:{backend:{isWebGLBackend:true}}}))).fallback, true);
console.log('Renderer opt-in, WebGL fallback, lazy loading and URL preservation passed');

import { Group, Mesh, MeshBasicMaterial, PerspectiveCamera } from 'three';
import { addMirrorCar, MIRROR_LAYER } from '../../src/car/mirrorCar.js';
const model = {root:new Group(), solidPaintMat:new MeshBasicMaterial()};
const original = new Mesh();
model.root.add(original);
addMirrorCar(model);
const main = new PerspectiveCamera(), mirror = new PerspectiveCamera();
main.layers.enable(3); mirror.layers.enable(MIRROR_LAYER);
const seen = camera => model.root.children.filter(o => camera.layers.test(o.layers));
assert.deepEqual(seen(main), [original]);
assert.equal(seen(mirror).length, 2);
assert.ok(!seen(mirror).includes(original));
assert.ok(seen(mirror).reduce((n,o) => n + o.geometry.index.count / 3, 0) < 300);

// Exercise the actual layer switches as Ultra falls back under load.
const game = {
  camera:main, mirrorCam:mirror, viewportW:1280, viewportH:720,
  renderer:{ getPixelRatio:()=>1, setPixelRatio(){} }, composer:{ setPixelRatio(){} },
  bloomPass:{ setSize(){} }, gradePass:{ uniforms:{ uBloomOn:{}, uFast:{} } },
};
g.configure('ultra',60);
g.apply(game);
assert.ok(main.layers.isEnabled(4));
assert.ok(mirror.layers.isEnabled(1));
assert.ok(mirror.layers.isEnabled(MIRROR_LAYER));
assert.equal(mirror.layers.isEnabled(3),false);
run(100,32);
g.apply(game);
assert.equal(main.layers.isEnabled(4),false);
assert.equal(mirror.layers.isEnabled(1),false);
assert.equal(game.bloomPass.enabled,false);
assert.ok(mirror.layers.isEnabled(MIRROR_LAYER));
assert.equal(mirror.layers.isEnabled(3),false);
console.log('Mirror proxies and Ultra fallback layers passed');
