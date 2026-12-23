import { BoxGeometry, CylinderGeometry, Mesh, MeshLambertMaterial } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// At 80 pixels high the mirror resolves silhouettes, not skinned suspension or decals.
// Keep the two geometries shared and inherit visibility/position from the rival root.
const box = (w,h,d,y,z) => new BoxGeometry(w,h,d).translate(0,y,z);
// Taper the nose and engine spine so a distant car keeps its open-wheel outline.
function taper(front, rear, h, d, y, z) {
  const g = new BoxGeometry(1, h, d);
  const pos = g.attributes.position;
  for (let i=0; i<pos.count; i++) pos.setX(i, pos.getX(i) * (pos.getZ(i)>0 ? front : rear));
  g.computeVertexNormals();
  return g.translate(0,y,z);
}
const body = mergeGeometries([
  taper(1.51,0.77,0.45,1.95,0.39,-0.42), box(0.62,0.52,2.4,0.49,0.28),
  taper(0.20,0.48,0.24,1.5,0.38,1.9), box(0.32,0.47,0.58,0.80,-0.56),
  box(1.8,0.11,0.42,0.16,2.44), box(1.08,0.24,0.32,0.87,-2.17),
]);
const trim = mergeGeometries([
  box(1.54,0.09,2.65,0.10,-0.39), box(0.36,0.27,0.42,0.81,0.01),
  box(1.54,0.055,0.10,0.33,1.68), box(1.54,0.055,0.10,0.33,-1.92),
  ...[-1,1].flatMap(side => [1.68,-1.92].map(z =>
    new CylinderGeometry(0.376,0.376,z > 0 ? 0.37 : 0.47,10)
      .rotateZ(Math.PI/2).translate(side*0.77,0.376,z))),
]);
const rubber = new MeshLambertMaterial({color:0x15171b});
export const MIRROR_LAYER = 5;
const representations = new WeakMap();
export function addMirrorCar(model) {
  if (representations.has(model)) return;
  const full = [], proxy = [];
  model.root.traverse(o => {
    if (o.isMesh || o.isLOD) { o.layers.set(3); full.push(o); }
  });
  representations.set(model, {full, proxy, distant:false});
  const paint = new MeshLambertMaterial();
  paint.color = model.solidPaintMat.color; // follow livery changes without a frame callback
  for (const part of [new Mesh(body, paint), new Mesh(trim, rubber)]) {
    part.layers.set(MIRROR_LAYER);
    proxy.push(part);
    model.root.add(part);
  }
}

// Only trade detail when a car spans a few dozen pixels. Use actual projected
// width, so a telephoto replay still resolves the full car. Never change visible:
// damage, pit stops and multiplayer all manage that state independently.
const pixelLimits = [48, 32, 19, 12];
export function updateRivalDetail(cars, camera, height, detail) {
  const focal = height * camera.projectionMatrix.elements[5]; // 2 m wide vehicle
  for (const {model} of cars) {
    const parts = representations.get(model);
    if (!parts || !model.root.visible) continue;
    const threshold = pixelLimits[detail] * (parts.distant ? 1.18 : 1);
    const far = camera.isPerspectiveCamera &&
      model.root.position.distanceToSquared(camera.position) * threshold * threshold > focal * focal;
    if (far === parts.distant) continue;
    parts.distant = far;
    for (const o of parts.full) o.layers.set(far ? 6 : 3);
    for (const o of parts.proxy) {
      if (far) o.layers.enable(3);
      else o.layers.disable(3);
    }
  }
}
