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
  Object.assign(car.setup,{handling,compound:recommendedTyre(weather) || 'soft',gearbox:manual?'manual':'hybrid'});
  car.setWeather(weather);
  car.resetAtS(40,start,0);
  if (manual) car.gear=4;
  let peak=0, samples=0, first=0, settled=0, angle=0, end=0;
  for (let i=0; i<600; i++) {
    car.step(1/240,{throttle:1,ers});
    if (car.gear!==4) { if(samples)break; continue; }
    const slip=Math.max(car.wheels[2].kappa,car.wheels[3].kappa);
    if(!samples) first=car.speedKmh;
    peak=Math.max(peak,slip);
    if(samples>=60) settled=Math.max(settled,slip);
    samples++;
    angle=Math.max(angle,Math.abs(car.beta));
    end=car.speedKmh;
  }
  return {first,peak,settled,samples,angle,end};
}
for (const id of ['spa','monza','silverstone','imola','interlagos','monaco']) {
  const track = new TrackSpline((await import(`../../src/track/${id}Data.js`)).TRACK_DEF);
  const straight = lane(track);
  for (const weather of ['lightRain','rain','heavyRain']) for (const handling of ['simfun','pro']) {
    for (const ers of [false,true]) {
      const held = drive(straight,handling,weather,140,true,ers);
      const label = `${id} ${weather} ${handling} ERS=${ers}`;
      assert.equal(held.samples,600,label);
      assert.ok(held.peak < 0.13 && held.angle < 0.04 && held.end > 170,label);
    }
    if (id !== 'spa') continue;
    const held = drive(track,handling,weather,140,true,false);
    assert.ok(held.peak < 0.12 && held.end > 175 && held.angle < 0.04);
    // Start in 2nd: an upshift can inherit substantial slip. Verify the
    // wheels hook up again, without changing their speed on the shift tick.
    const boosted = drive(track,handling,weather,100,false,true);
    assert.ok(boosted.samples > 80 && boosted.settled < 0.12 && boosted.angle < 0.055, JSON.stringify(boosted));
    const shifted = drive(track,handling,weather,100,false,false);
    assert.ok(shifted.samples > 80 && shifted.settled < 0.12 && shifted.angle < 0.055,
      `${weather} ${handling} ${JSON.stringify(shifted)}`);
    console.log(weather,handling,'4th slip % (held / after handover)',
      (100*held.peak).toFixed(1),(100*shifted.settled).toFixed(1));
  }
}
