import assert from 'node:assert/strict';
import { TrackSpline } from '../../src/track/trackSpline.js';
import { wetRubber, runoffAt, runoffCentres } from '../../src/track/rain.js';
import { wetGuide } from '../../src/track/wetGuide.js';
globalThis.window = { location:{search:'?phone=0'} };
globalThis.document = {};
globalThis.localStorage = {getItem:()=>null};
const { AIRivalManager } = await import('../../src/car/aiAndGhost.js');
const {CarDamage} = await import('../../src/car/damage.js');
const tracks=['spa','imola','interlagos','silverstone','monza','monaco'];
assert.ok(wetRubber(0.83,0.65)<wetRubber(2.6,0.65));
assert.ok(Math.abs(wetRubber(2.1999,1)-wetRubber(2.2001,1)) < 0.0001);
const spec=['VER','LEC','NOR','LAW','ALO','GAS','ALB','MAG','BOR'].map((code,i)=>({code,relPace:[1.025,1.015,1.005,.998,.988,.978,.968,.956,.945][i],s:36+300*i,compound:'medium'}));
function makeCar(sp) {
  const model={root:{position:{set(){}},rotation:{}},brakeDiscMats:[{},{},{},{}],rainLightMat:{},setCompound(){},setFrontFlaps(){},steerWheel(){}};
  return {...sp,model,damage:new CarDamage(),spin:0};
}
for (const id of tracks) {
  const {TRACK_DEF}=await import(`../../src/track/${id}Data.js`);
  const track = new TrackSpline(TRACK_DEF);
  const samples=Array.from({length:2150},(_,i)=>track.sampleSmoothAtS(i/2150*track.totalLength));
  for (const s of runoffCentres(id).filter(x=>x>=0)) {
    assert.equal(runoffAt(s,0,id),1);
    assert.equal(runoffAt(s+15,0,id),0);
  }
  const ai=Object.assign(Object.create(AIRivalManager.prototype),{cars:spec.map(makeCar),defaultSpecs:spec,difficulty:process.argv.includes('--legend') ? 'legend' : 'club',rain:0,visible:true});
  ai.setTrack(track);
  const speeds=samples.map((_,i)=>ai.speedTable[Math.floor(i*track.count/samples.length)]);
  for (const amount of [0,0.32,0.64,1]) {
    const {offsets,grip}=wetGuide(track,samples,speeds,amount);
    let peak=0;
    for (let i=0;i<samples.length;i++) {
      const sp=samples[i];
      assert.ok(Number.isFinite(grip[i]) && grip[i]>0.8 && grip[i]<=1);
      assert.ok(Math.abs(sp.racingLine+offsets[i])<=Math.max(Math.abs(sp.racingLine),sp.hw-1.39));
      assert.ok(Math.abs(offsets[i]-offsets[(i+1)%offsets.length])<0.55, `${id} abrupt guide ${i}`);
      peak=Math.max(peak,Math.abs(offsets[i]));
    }
    assert.ok(amount ? peak>0.25 : peak===0,`${id} wet guide ${peak}`);
  }
  if(!process.argv.includes('--races')) continue;
  for(const key of ['dry','lightRain','rain','heavyRain']) {
    ai.setWeather(key);
    ai.setupStandingGrid(4,5);
    ai.releaseGrid();
    const dt=1/60;
    for(let frame=0;frame<1200*60 && ai.cars.some(c=>!c.finished);frame++) {
      ai.stepPhysics(dt,frame*dt);
      for (const c of ai.cars) {
        assert.ok(Number.isFinite(c.s+c.speed+c.yaw+c.avoidOffset),`${id} ${c.code} invalid pose`);
        if (frame<120) assert.ok(!Object.values(c.wetStats||{}).some(Boolean));
      }
    }
    const sums = ['corrections','wide','slides'].map(k=>ai.cars.reduce((n,c)=>n+(c.wetStats?.[k]||0),0));
    const finished=ai.cars.filter(c=>c.finished).length;
    console.log(id,key,'finished',finished,'events',...sums);
    assert.equal(finished,9);
    if(key==='dry') assert.deepEqual(sums,[0,0,0]);
  }
}
console.log('Wet grip transitions, runoff, guidance and dry restoration passed');
