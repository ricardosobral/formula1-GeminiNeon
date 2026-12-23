// Representative neutral driver, no tow/traffic. Time a flying lap using live
// integration, not just the theoretical speed table printed in the menu.
import assert from 'node:assert/strict';
import { TrackSpline } from '../../src/track/trackSpline.js';
import { CarDamage } from '../../src/car/damage.js';
globalThis.window = {location:{search:'?phone=0'}};
globalThis.document = {};
globalThis.localStorage = {getItem:()=>null};
const {AIRivalManager} = await import('../../src/car/aiAndGhost.js');
const model = {root:{position:{set(){}},rotation:{}},brakeDiscMats:[{},{},{},{}],rainLightMat:{},setCompound(){},setFrontFlaps(){},steerWheel(){}};
const car = {model,code:'TST',relPace:1,damage:new CarDamage(),spin:0,gridSlot:0,gridLat:0};
const ai = Object.assign(Object.create(AIRivalManager.prototype),{cars:[car],defaultSpecs:[{s:36,compound:'medium'}],difficulty:'club',rain:0,visible:true});
const levels = ['rookie','club','pro','legend'];
for(const id of ['spa','monza','interlagos','imola','silverstone','monaco']) {
  const track = new TrackSpline((await import(`../../src/track/${id}Data.js`)).TRACK_DEF);
  ai.setTrack(track);
  for (const weather of ['dry','lightRain','rain','heavyRain']) {
    ai.setWeather(weather);
    const laps=[];
    for(const level of levels) {
      ai.setDifficulty(level);
      ai.setupRollingPack();
      const finish=car.raceDist + track.totalLength;
      let time=0;
      while(car.raceDist<finish && time<320) { ai.stepPhysics(1/120,time); time+=1/120; }
      assert.ok(car.raceDist>=finish && Number.isFinite(car.speed),`${id} ${weather} ${level}`);
      laps.push(time);
    }
    console.log(id,weather,...laps.map(x=>x.toFixed(2)));
    for(let i=1;i<laps.length;i++) assert.ok(laps[i]<laps[i-1],`${id} ${weather} difficulty order`);
  }
}
