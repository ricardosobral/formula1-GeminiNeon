import assert from 'node:assert/strict';
import { Group, PerspectiveCamera, Scene, Texture } from 'three';
import { SprayTrail } from '../../src/scene/sprayTrail.js';
import { RainEffects } from '../../src/scene/rain.js';

// Follow a bend over the timing line. The wake must trace the old position,
// even at refresh rates above the history sampling limit.
const root = new Group();
for (const fps of [30,60,120,240]) {
  const path = new SprayTrail();
  for (let i=0; i<=fps; ++i) {
    const t = i/fps;
    root.position.set(30*(1-Math.cos(t)),0,30*Math.sin(t));
    root.rotation.y=t;
    path.record(root,t,(985+30*t)%1000,t,1000);
  }
  const src = path.sample(0.5,30);
  assert.ok(Math.abs(src.pos.x-30*(1-Math.cos(0.5)))<0.01);
  assert.ok(Math.min(Math.abs(src.s-1000),Math.abs(src.s))<0.001);
  assert.ok(Math.abs(src.offset-0.5)<0.001);
  root.position.x=140;
  path.record(root,1.01,20,0,1000);
  assert.equal(path.count,1,'teleport clears history');
  path.record(root,0.8,19,0,1000);
  assert.equal(path.count,1,'replay rewind clears history');
}
const game = {
  graphics:{detail:3}, textures:{smokeMap:new Texture()}, trackId:'spa', started:true,
  camera:new PerspectiveCamera(), carModel:{root}, physics:{speed:60,trackS:100,yaw:0},
  track:{totalLength:1000,sampleAtS:()=>({x:0,z:0,rx:1,rz:0,racingLine:0})},
  ai:{visible:true,cars:Array.from({length:9},()=>({model:{root:new Group()},speed:60,s:100}))},
};
root.position.set(0,0,0);
const fx = new RainEffects(new Scene());
fx.update(game,0.01,0);
assert.ok(!fx.group);
for (let frame=0;frame<120;frame++) fx.update(game,1/60,1);
for (const mesh of [fx.rain,fx.spray]) {
  const g=mesh.geometry;
  assert.ok(g.drawRange.count>0 && g.drawRange.count<=(g.index||g.attributes.position).count);
  for (const attribute of Object.values(g.attributes)) assert.ok(attribute.array.every(Number.isFinite));
}
game.paused=true;
const before=fx.spray.geometry.attributes.position.array.slice();
fx.update(game,1/60,1);
assert.deepEqual(fx.spray.geometry.attributes.position.array,before);
fx.update(game,0,0);
assert.ok(!fx.group.visible);
console.log('Spray path, timing line, rewind, teleport, pause and rain geometry budgets passed');

const {Graphics} = await import('../../src/ui/graphics.js');
for (const mode of ['quality','ultra','auto']) {
  const graphics = new Graphics();
  graphics.configure(mode,60);
  for(let i=0;i<18;i++) graphics.sample(34,true,1);
  assert.equal(graphics.scale,1);
  for(let i=0;i<18;i++) graphics.sample(34,true,1);
  assert.equal(graphics.scale,0.8);
  assert.equal(graphics.preset,mode);
  for(let i=0;i<2300;i++) graphics.sample(16.67,true,1);
  assert.equal(graphics.scale,1);
}
console.log('Sustained wet grid slowdown and recovery passed');
