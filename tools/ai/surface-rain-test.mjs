import assert from 'node:assert/strict';
import { MeshPhysicalMaterial, ShaderLib } from 'three';
import { SurfaceRain } from '../../src/car/surfaceRain.js';
globalThis.window = {location:{search:'?phone=0'}};
const { coatSurface } = await import('../../src/gpu/gpuCar.js');

const film = new SurfaceRain();
const step = (speed,side = 0,dt=1/30) => film.update(dt,1,speed,side,2);
step(0);
const resting = film.map.image.data.slice();
assert.ok(resting.some(x=>x));
const version = film.map.version;
step(75,0,0);
assert.equal(film.map.version,version,'no updates during pause');
const beads = film.drops.map(d=>({...d}));
step(82,14);
let swept=0, pinned=0;
for (const [i,d] of film.drops.entries()) {
  if (d.age<beads[i].age) continue;
  const dy=(beads[i].y-d.y+256)%256;
  if (dy>0.1) { swept++; assert.ok(dy<8); assert.ok((d.x-beads[i].x+256)%256<4); }
  else pinned++;
}
assert.ok(swept>0 && pinned>0,'large drops move while finer droplets cling');
assert.notDeepEqual(film.map.image.data,resting);
film.update(1/30,0,0,0,2);
assert.equal(film.strength.x,0);
const dry=film.map.version;
film.update(1,0,0,0,2);
assert.equal(film.map.version,dry);
film.update(1/30,0.32,50,0,2,true);
assert.ok(film.count<100);
const still=film.map.version;
film.update(1,0.32,80,0,2,true);
assert.equal(film.map.version,still);
for (const helmet of [true,false]) {
  const material = new MeshPhysicalMaterial();
  const shader = {...ShaderLib.physical,uniforms:{}};
  film.coat(material,helmet).onBeforeCompile(shader);
  assert.ok(shader.fragmentShader.includes('beadStrength.x'));
  assert.equal(shader.uniforms.beadMap.value,film.map);
  const gpu=coatSurface(new MeshPhysicalMaterial(),film,helmet);
  assert.ok(gpu.outputNode && gpu.isMeshPhysicalNodeMaterial);
}
console.log('Surface rain: airflow, beading, pause, reduced motion and both material paths passed');
