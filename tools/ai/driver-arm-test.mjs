// Exercise the real arm update without creating a renderer or loading the car's artwork.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildDriverHandGeometry } from '../../src/car/driverHand.js';

globalThis.window = { location: { search: '?phone=0' } };
const { F1CarModel, SW_SHOWN_LOCK } = await import('../../src/car/carModel.js');
const car = Object.create(F1CarModel.prototype);
for (const name of ['Dir', 'Outer', 'Wrist', 'Elbow', 'Bend', 'Side']) car['_tmp' + name] = new THREE.Vector3();
car.swTiltPivot = new THREE.Group();
car.swTiltPivot.rotation.x = 0.25;
car.swTiltPivot.position.set(0, 0.578, 0.615);
car.steeringWheelSpin = new THREE.Group();

for (const side of [-1, 1]) {
  const hand = new THREE.Mesh(buildDriverHandGeometry(side));
  // r172 WebGPU can reuse another mesh's morph texture when target counts
  // match. Only the right glove may have the extra boost target.
  const targets = hand.geometry.morphAttributes.position;
  assert.equal(targets.length, side < 0 ? 3 : 2);
  const boost = side < 0 ? targets[0] : null;
  const [lower, raise] = targets.slice(-2);
  for (let i = 0; i < lower.count; i++) {
    if (hand.geometry.attributes.position.getZ(i) > -0.036 || boost?.getX(i)) {
      for (const pose of [lower, raise]) assert.equal(new THREE.Vector3().fromBufferAttribute(pose, i).lengthSq(), 0);
    }
  }
  const armGeo = new THREE.BufferGeometry();
  for (const key of ['position', 'normal']) armGeo.setAttribute(key, new THREE.BufferAttribute(new Float32Array(21 * 17 * 3), 3));
  const wristAnchor = new THREE.Object3D();
  car.driverArms = [{
    side, hand, wristAnchor, armGeo, rings: 20, segs: 16, upperLen: 0.235, foreLen: 0.275,
    shoulder: new THREE.Vector3(side * 0.204, 0.505, 0.172), pole: new THREE.Vector3(side * 0.30, -0.94, 0.10).normalize(),
  }];
  // Include a little extra travel for kerb jitter, then reverse through centre.
  let previous;
  const poses = new Map();
  for (let step = 0; step <= 416; step++) {
    const tick = 104 - Math.abs(208 - step);
    car.steeringWheelSpin.rotation.z = tick / 100 * SW_SHOWN_LOCK;
    if (boost) hand.morphTargetInfluences[0] = step % 2;
    car._updateDriverArms();
    if (boost) assert.equal(hand.morphTargetInfluences[0], step % 2);
    if (tick * side === 100) {
      // At full lock the most outboard point of the raised heel should still
      // be by the cuff in T-CAM, not pointing away above it.
      const camera = new THREE.PerspectiveCamera(50, 1, 0.01, 10);
      camera.position.set(0, 1.13, -0.22);
      camera.lookAt(0, 1.13 + Math.sin(-0.30), 0.78);
      camera.updateMatrixWorld();
      const transform = new THREE.Matrix4().multiplyMatrices(car.swTiltPivot.matrix, car.steeringWheelSpin.matrix);
      const joint = wristAnchor.position.clone().applyMatrix4(transform).project(camera);
      const point = new THREE.Vector3(), outer = new THREE.Vector3();
      for (let i = 0; i < raise.count; i++) {
        if (raise.getX(i) === 0) continue;
        hand.getVertexPosition(i, point).applyMatrix4(transform).project(camera);
        if (Math.abs(point.x) > Math.abs(outer.x)) outer.copy(point);
      }
      assert.ok(outer.distanceTo(joint) < 0.065, 'raised glove protrudes past cuff in T-CAM');
    }
    const inv = new THREE.Matrix4().multiplyMatrices(car.swTiltPivot.matrix, car.steeringWheelSpin.matrix).invert();
    const forearm = car._tmpElbow.clone().sub(car._tmpWrist).transformDirection(inv);
    const palm = wristAnchor.position.clone().sub(new THREE.Vector3(side * 0.166, -0.010, -0.040));
    assert.ok(THREE.MathUtils.radToDeg(palm.angleTo(forearm)) < 33, 'wrist kink');
    const cuff = armGeo.attributes.position;
    const center = new THREE.Vector3();
    for (let i = 17 * 17; i < cuff.count; i++) {
      const point = new THREE.Vector3().fromBufferAttribute(cuff, i);
      assert.ok(Math.abs(point.x) < 0.217 && point.y > 0.35, 'cuff outside cockpit');
      if (previous) assert.ok(point.distanceTo(new THREE.Vector3().fromArray(previous, i * 3)) < 0.0025, 'cuff snap');
      assert.ok(point.applyMatrix4(inv).z < -0.055, 'cuff too close to wheel');
      if (i >= 20 * 17 && i < 20 * 17 + 16) center.add(point);
    }
    assert.ok(center.divideScalar(16).distanceTo(wristAnchor.position) < 1e-6, 'cuff missed wrist');
    if (poses.has(tick)) assert.deepEqual(cuff.array, poses.get(tick), 'pose drift after reversing');
    previous = cuff.array.slice();
    poses.set(tick, previous);
  }
}
console.log('Both wrists: contact, boost isolation, bend, cuff clearance and reversals passed');
