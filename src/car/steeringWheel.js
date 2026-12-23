import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BOOST_BUTTON, bindPaddleFinger } from './driverHand.js';

// Millimetres in the driver's view: x right, y up, z towards the driver.
const buttons = [
  [-96, 27, 0xe73532, 'PIT'], [-96, 3, 0xffbd22, 'RAD'], [-92, -21, 0x7b8591, '−'],
  [96, 27, 0x1cbe72, 'AERO'], [96, 3, 0x299aea, 'ACK'], [92, -21, 0x9563ee, '+'],
];
const selectors = [[-40, 0x30bdec, 'DIFF'], [0, 0xe94531, 'BB'], [40, 0xffc332, 'ARB']];
const lamps = Array.from({length: 15}, (_, i) => (i - 7) * 10.2);
const clamp = THREE.MathUtils.clamp;

function canvasMap(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// One screen-printed layer for legends, scales and the tiny index marks.
function legends() {
  const map = canvasMap(960, 576);
  const g = map.image.getContext('2d');
  g.translate(480, 288); g.scale(4, 4);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'bold 4.6px Arial, sans-serif'; g.fillStyle = '#edf2f7';
  for (const [x,y,,name] of buttons) g.fillText(name,x,-y-10.2);
  for (const [x,accent,name] of selectors) {
    g.save(); g.translate(x,36);
    g.fillStyle = '#'+accent.toString(16).padStart(6,'0');
    g.fillText(name, 0, -12.45);
    for (let i=-6; i<=6; i++) {
      g.save(); g.rotate(i * Math.PI / 9);
      if (Math.abs(i) >= 2) {
        g.fillStyle = i%3 ? '#bec7cd' : '#ffffff';
        g.fillRect(-0.55, -13.3, 1.1, i%3 ? 1.6 : 2.7);
      }
      g.restore();
    }
    g.restore();
  }
  g.fillStyle = '#d7dee4'; g.font = 'italic 900 5px Arial, sans-serif';
  g.fillText('G E M I N I   /   N E O N',0,-71);
  return new THREE.Mesh(new THREE.PlaneGeometry(240,144),new THREE.MeshBasicMaterial({map, transparent:true, depthWrite:false}));
}

function cylinder(r,base,h,n=20) {
  return new THREE.CylinderGeometry(r,base,h,n).rotateX(Math.PI/2);
}
function bezel(w,h,r,depth) {
  const s = new THREE.Shape(), x = w/2-r, y = h/2-r;
  s.moveTo(-x,-h/2); s.lineTo(x,-h/2); s.quadraticCurveTo(w/2,-h/2,w/2,-y);
  s.lineTo(w/2,y); s.quadraticCurveTo(w/2,h/2,x,h/2);
  s.lineTo(-x,h/2); s.quadraticCurveTo(-w/2,h/2,-w/2,y);
  s.lineTo(-w/2,-y); s.quadraticCurveTo(-w/2,-h/2,-x,-h/2);
  return new THREE.ExtrudeGeometry(s,{depth,curveSegments:3,bevelSegments:2,bevelThickness:0.55,bevelSize:0.6});
}

// Merge the static hardware once. Paddles update independently of LCD ticks.
export function buildWheelFace(spin, arms = []) {
  const paddles = arms.filter(arm => arm.paddle).map(bindShiftPaddle);
  const face = new THREE.Group();
  face.name = 'Steering wheel instruments';
  face.rotation.y = Math.PI; face.scale.setScalar(0.001); spin.add(face);
  const pieces = [];
  function add(geometry,x,y,z,hex) {
    const geo = geometry.index ? geometry.toNonIndexed() : geometry;
    geo.translate(x,y,z);
    const c = new THREE.Color(hex), n = geo.attributes.position.count;
    const colours = new THREE.BufferAttribute(new Float32Array(n*3),3);
    for (let i=0;i<n;i++) colours.setXYZ(i,c.r,c.g,c.b);
    geo.setAttribute('color',colours); pieces.push(geo);
  }
  add(bezel(157,74,4,2.5),0,15,14,0x424952);
  add(bezel(154,71.5,3,1.2),0,15,16,0x11151a);
  add(bezel(158,10.2,4,1.2),0,60.5,14.2,0x090d12);
  for (const x of [-82,82]) for (const y of [51,-26]) {
    add(cylinder(2.1,2.5,1.4),x,y,14.8,0x99a2ae);
    add(cylinder(1.2,1.2,0.4,6),x,y,15.6,0x101419);
  }
  for (const [x,y,color] of buttons) {
    add(cylinder(6.9,7.7,4),x,y,16.1,0x0b0d12);
    add(cylinder(6.3,6.8,0.8),x,y,18.2,0x69717a);
    add(cylinder(5.8,5.9,0.9),x,y,18.4,0x111318);
    add(cylinder(4.7,5.2,2.5),x,y,19.4,color);
  }
  const bx = BOOST_BUTTON[0]*1000, by = BOOST_BUTTON[1]*1000;
  add(cylinder(7.4,8,4),bx,by,16,0x131620);
  const boost = new THREE.Mesh(cylinder(5.2,5.5,8.5),new THREE.MeshStandardMaterial({color:0x7835e3,emissive:0xb365ff,emissiveIntensity:0,roughness:0.36}));
  boost.position.set(bx,by,16.5); face.add(boost);
  const pointers = selectors.map(([x,color]) => {
    add(cylinder(10.2,10.5,3,32),x,-36,15.6,color);
    add(cylinder(8.4,9.2,7.4,32),x,-36,20,0x222630);
    for (let i=0;i<24;i++) {
      const a = i*Math.PI/12;
      add(new THREE.BoxGeometry(1.1,1.2,5.8).rotateZ(a),x-8.8*Math.sin(a),-36+8.8*Math.cos(a),20.2,0x424550);
    }
    add(cylinder(7.2,7.8,1.2),x,-36,24,color);
    add(cylinder(3,3.3,1,6),x,-36,24.5,0x171b20);
    const pointer = new THREE.Mesh(new THREE.BoxGeometry(2.3,6.4,0.6).translate(0,4,0),new THREE.MeshBasicMaterial({color:0xffffff}));
    pointer.position.set(x,-36,25.4); face.add(pointer); return pointer;
  });
  for (const x of lamps) add(cylinder(4.1,4.4,1.6,16),x,60.5,16.6,0x363a42);
  face.add(new THREE.Mesh(mergeGeometries(pieces),new THREE.MeshStandardMaterial({vertexColors:true,metalness:0.26,roughness:0.42})));
  const print = legends(); print.position.z = 14.35; face.add(print);
  const strip = new THREE.InstancedMesh(new THREE.CircleGeometry(3.4,16),new THREE.MeshBasicMaterial(), lamps.length);
  const matrix = new THREE.Matrix4();
  lamps.forEach((x,i) => strip.setMatrixAt(i,matrix.makeTranslation(x,60.5,17.55)));
  face.add(strip);
  const lcd = canvasMap(448,204);
  lcd.generateMipmaps = false; lcd.minFilter = THREE.LinearFilter;
  const display = new THREE.Mesh(new THREE.PlaneGeometry(148,67),new THREE.MeshBasicMaterial({map:lcd}));
  display.position.set(0,15,17.94); face.add(display);
  const ctx = lcd.image.getContext('2d');
  const lens = ctx.createLinearGradient(0,0,36,204);
  lens.addColorStop(0,'rgba(157,205,255,0.13)'); lens.addColorStop(0.55,'rgba(157,205,255,0)');
  const lit = [0x121923,0x16f580,0xff3737,0x578fff,0xffb10b,0xce8aff].map(hex => new THREE.Color(hex));
  let previous = -1, lastTick, lastGear;
  function update(p,time,press,force=false) {
    for (let i = 0; i < paddles.length; i++) paddles[i](p, time);
    boost.position.z = 16.5 - 1.6*press;
    boost.material.emissiveIntensity = 1.6*press;
    const rpm = Math.round(p.rpm || 0);
    const count = clamp(Math.round((rpm-8000)/300),0,15);
    const tc = p.tcCut > 0.08;
    const flash = rpm > 12250 && Math.sin(time*36)>0;
    const mask = count + (tc ? 16 : 0) + (flash ? 32 : 0);
    if (mask !== previous) {
      for (let i=0;i<15;i++) strip.setColorAt(i,lit[tc && (i===0 || i===14) ? 4 : flash ? 5 : i>=count ? 0 : i<5 ? 1 : i<10 ? 2 : 3]);
      strip.instanceColor.needsUpdate = true; previous = mask;
    }
    const tick = Math.floor(time*20);
    if (!force && tick===lastTick && p.gear===lastGear) return;
    lastTick=tick; lastGear=p.gear;
    const setup = p.setup || {};
    pointers[0].rotation.z = (50-(setup.diffLockPct ?? 50))*0.04;
    pointers[1].rotation.z = (57-(setup.brakeBiasPct ?? 57))*0.28;
    pointers[2].rotation.z = (50-(setup.arbFrontPct ?? 50))*0.04;
    paintDisplay(ctx,p,rpm,tc,lens);
    lcd.needsUpdate=true;
  }
  update({gear:0},0,0);
  return {update};
}

// Existing 44 mm blade, hinged inboard. In wheel space the driver's right
// hand is -X. Drive from shift timers, not gear changes on reset/teleport.
function bindShiftPaddle({ side, paddle, hand }) {
  const curl = bindPaddleFinger(hand);
  paddle.scale.y = 0.54;
  let previousTime, pull = -1;
  return (p, time) => {
    const active = (side < 0 ? p.upshiftTimer : p.downshiftTimer) > 0;
    const dt = time - previousTime;
    previousTime = time;
    const target = active ? 1 : 0;
    if (pull === target || dt === 0) return;
    pull = pull < 0 || !(dt >= 0 && dt < 0.2) ? target :
      target + (pull - target) * Math.exp(-dt * (active ? 70 : 29));
    if (Math.abs(target - pull) < 0.01) pull = target;
    const angle = 0.015 + 0.06 * pull;
    const dz = 0.022 * Math.sin(angle);
    paddle.rotation.y = side * angle;
    paddle.position.set(side * (0.0798 + 0.022 * Math.cos(angle)), 0.005, 0.0208 - dz);
    curl(2 * (dz - 0.022 * Math.sin(0.015)));
  };
}

// Distinct central gear, speed and energy columns stay legible on a tilted wheel.
function paintDisplay(g,p,rpm,tc,lens) {
  const energy = Number.isFinite(p.ersEnergy) ? Math.round(clamp(p.ersEnergy,0,1)*100) : null;
  const amber='#ffcd32', white='#fbfcff', cyan='#50dafa', grey='#b9c6d4';
  const mode = tc ? 'TC' : p.wheelspinAmount>0.2 ? 'SLIP' : p.overtakeActive ? 'OT' : p.ersActive ? 'BOOST' : p.drsActive ? 'AERO ON' : p.drsAvailable ? 'READY' : 'AERO';
  const accent = tc || mode==='SLIP' ? amber : p.ersActive ? cyan : p.drsActive ? '#40f58e' : grey;
  const text = (s,x,y,size,color) => {
    g.font=`900 ${size}px Arial, sans-serif`; g.fillStyle=color; g.fillText(s,x,y);
  };
  g.fillStyle='#030609'; g.fillRect(0,0,448,204);
  g.textAlign='center'; g.textBaseline='middle';
  g.fillStyle='#131d28'; g.fillRect(138,0,156,204);
  g.fillStyle=cyan; g.fillRect(138,0,156,5);
  text('ERS',69,29,26,grey);
  text(energy===null?'—':`${energy}%`,69,79,46,energy !== null && energy<15 ? amber : cyan);
  for (let i=0;i<10;i++) {
    g.fillStyle=i*10<energy ? (energy<15 ? amber : cyan) : '#28323b'; g.fillRect(10+i*12,112,9,13);
  }
  text(mode,69,170,28,accent);
  text(p.gear<0?'R':p.gear===0?'N':String(p.gear),216,92,162,amber);
  text(`${rpm} RPM`,216,182,23,white);
  text('KM/H',371,29,25,grey);
  text(String(Math.round(p.speedKmh || 0)),371,89,77,white);
  text(`BB ${p.setup?.brakeBiasPct ?? '–'}`,371,170,32,white);
  g.fillStyle=lens; g.fillRect(0,0,448,204);
}
