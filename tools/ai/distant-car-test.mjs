import assert from 'node:assert/strict';
import { Group, LOD, Mesh, MeshBasicMaterial, PerspectiveCamera } from 'three';
import { addMirrorCar, MIRROR_LAYER } from '../../src/car/mirrorCar.js';
const model = { root:new Group(), solidPaintMat:new MeshBasicMaterial() };
const original = new Mesh(), switcher = new LOD();
model.root.add(original, switcher);
addMirrorCar(model);
addMirrorCar(model);
const race = new PerspectiveCamera(60,16/9,0.12,4800);
race.layers.enable(3);
const mirror = new PerspectiveCamera();
mirror.layers.enable(MIRROR_LAYER);
const visible = camera => model.root.children.filter(o => camera.layers.test(o.layers));
const proxies = visible(mirror);
assert.equal(proxies.length,2);
for (const part of proxies) assert.equal(part.layers.mask, 1 << MIRROR_LAYER);
// The last race frame can be hundreds of metres away, then replay zooms
// straight into that car. No visibility state may carry over from the mirror.
for (const [distance,zoom] of [[10,1],[250,1],[70,3],[5,1]]) {
  model.root.position.z = -distance;
  race.zoom = zoom;
  race.updateProjectionMatrix();
  assert.deepEqual(visible(race),[original,switcher]);
  assert.deepEqual(visible(mirror),proxies);
}
console.log('Race and replay keep native cars and LOD; mirror models stay isolated');
