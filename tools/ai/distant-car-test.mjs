import assert from 'node:assert/strict';
import { Group, Mesh, MeshBasicMaterial, PerspectiveCamera } from 'three';
import { addMirrorCar, updateRivalDetail, MIRROR_LAYER } from '../../src/car/mirrorCar.js';
const model = {root:new Group(), solidPaintMat:new MeshBasicMaterial()};
const original = new Mesh();
model.root.add(original);
addMirrorCar(model);
const camera = new PerspectiveCamera(60, 16/9, 0.12, 4800);
camera.layers.enable(3);
const mirror = new PerspectiveCamera();
mirror.layers.enable(MIRROR_LAYER);
const update = (distance,detail=1) => {
  model.root.position.z = -distance;
  updateRivalDetail([{model}],camera,1080,detail);
  assert.equal(model.root.children.filter(o=>mirror.layers.test(o.layers)).length,2);
  return camera.layers.test(original.layers);
};
assert.ok(update(10));
assert.ok(!update(65));
assert.ok(!update(55)); // hysteresis
assert.ok(update(45));
assert.ok(update(70,3));
assert.ok(!update(70,0));
camera.zoom = 3;
camera.updateProjectionMatrix();
assert.ok(update(70,0));
console.log('Distance detail, stable transitions, zoom and mirror isolation passed');
