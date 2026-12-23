import { Vector3 } from 'three';

const point = new Vector3();
// Only the nearest visible tail warrants sub-pixel refraction. The shader
// rejects nearer surfaces (notably the halo) using the scene depth buffer.
export function projectExhaust(game, wake, mode) {
  wake.set(0,0,0,0);
  if (game.graphics.detail < 3 || !game.started || game.customCamera || game.replay?.active ||
      game._reducedMotion?.matches || !game.ai.visible || game._wasLookBack ||
      !['COCKPIT','T-CAM','T-CAM HI','NOSE'].includes(mode)) return;
  const cam = game.camera;
  cam.updateMatrixWorld();
  let best = 34;
  for (const car of game.ai.cars) {
    const root = car.model.root;
    if (!root.visible || !(car.speed > 15)) continue;
    point.copy(cam.position).sub(root.position);
    if (point.x*Math.sin(root.rotation.y) + point.z*Math.cos(root.rotation.y) > -4) continue;
    point.set(0,0.63,-2.55).applyQuaternion(root.quaternion).add(root.position).applyMatrix4(cam.matrixWorldInverse);
    const z = -point.z;
    if (z < 2.5 || z >= best) continue;
    point.applyMatrix4(cam.projectionMatrix);
    if (Math.abs(point.x)>1 || Math.abs(point.y)>1) continue;
    best = z;
    wake.set(point.x*0.5+0.5, point.y*0.5+0.5, z, Math.min(1,(car.speed-15)/40)*(1-z/34));
  }
}
