import assert from 'node:assert/strict';
import { TrackSpline, SURFACE } from '../../src/track/trackSpline.js';
import { F1Physics } from '../../src/physics/f1Physics.js';
import { recommendedTyre } from '../../src/track/rain.js';

// Real Spa pit straight, plus a flat test lane to isolate each circuit's
// gearing/wing package from steering, cambers and the driver hitting a wall.
function lane(track) {
  const t = Object.create(track);
  const sample = {...t.sampleAtS(35),fy:0,ry:0,pitchRate:0,racingLine:0,hw:7};
  const proj = {...t.projectPoint(sample.x,sample.z,35),sample,lat:0};
  t.projectPoint = () => proj;
  t.queryWheelSurface = () => ({...proj,surface:SURFACE.RACING_LINE,grip:1.03,drag:1,bumpY:0,rumble:0});
  return t;
}
function drive(track,handling,weather,start,manual,ers) {
  const car = new F1Physics(track);
  Object.assign(car.setup,{handling,compound:recommendedTyre(weather),gearbox:manual?'manual':'hybrid'});
  car.setWeather(weather);
  car.resetAtS(40,start,0);
  if (manual) car.gear=4;
  let peak=0, samples=0, first=Infinity, angle=0;
  for (let i=0; i<600; i++) {
    car.step(1/240,{throttle:1,ers});
    angle=Math.max(angle,Math.abs(car.beta));
    if (car.gear===4) {
      first=Math.min(first,car.speedKmh);
      peak=Math.max(peak,car.wheels[2].kappa,car.wheels[3].kappa);
      samples++;
    }
  }
  const label = [track.id,handling,weather,start,manual,ers,peak.toFixed(3),angle.toFixed(3)].join(' ');
  assert.ok(!manual || samples===600,label);
  assert.ok(peak<0.16 && angle<0.055 && car.speedKmh>start+30,label);
  if(!manual && track.id==='spa') {
    assert.ok(samples>20 && first>130,label);
    console.log(label, '4th at',first.toFixed(1),'km/h');
  }
  assert.ok(car.ersEnergy>=0 && car.ersEnergy<=1);
}
for(const id of ['spa','monza','silverstone','imola','interlagos','monaco']) {
  const track=new TrackSpline((await import(`../../src/track/${id}Data.js`)).TRACK_DEF);
  const straight=lane(track);
  for(const weather of ['lightRain','rain','heavyRain']) for(const handling of ['simfun','pro']) {
    for(const ers of [false,true]) drive(straight,handling,weather,140,true,ers);
    if(id==='spa') drive(track,handling,weather,100,false,false);
  }
}
console.log('Wet fourth-gear drive, ERS and automatic shift checks passed');
