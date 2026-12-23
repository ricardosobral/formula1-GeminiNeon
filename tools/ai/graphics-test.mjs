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
run(3000, 16.67); assert.equal(g.scale, 1);
g.configure('auto',120); run(1000, 1000/60); assert.equal(g.scale,1);
g.configure('performance',60); run(1000, 8); assert.equal(g.scale,0.8);
g.configure('quality',90); run(1000, 25); assert.equal(g.scale,1);
run(45, 1000/30); assert.equal(g.scale, 1);
run(30, 1000/30); assert.equal(g.scale, 0.8);
run(950, 16.67); assert.equal(g.scale, 1);
for (const preset of ['auto','quality']) {
  g.configure(preset,60);
  run(250, 1000/30); assert.equal(g.fixedCadence,true); assert.ok(g.scale <= 0.8);
  run(150, 1000/60); assert.equal(g.fixedCadence,false);
}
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
