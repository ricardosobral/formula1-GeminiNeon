// A simple driver on the real car physics, without a browser: follows the racing line and brakes for what is ahead.
//   node tools/ai/drive-lap.mjs monaco 0.85            circuit, pace (0.5 to 1.1; too high and it leaves the road)
//   D='{"wingL":1}' node tools/ai/drive-lap.mjs monza  the same with a damaged car
const R=new URL('../..',import.meta.url).pathname.replace(/\/$/,'');const id=process.argv[2],pace=+(process.argv[3]||.9),asst=process.argv[4];
const {TrackSpline}=await import(R+'/src/track/trackSpline.js');const {F1Physics}=await import(R+'/src/physics/f1Physics.js');const D=(await import(`${R}/src/track/${id}Data.js`)).TRACK_DEF;
const t=new TrackSpline(D),N=t.count,L=t.totalLength;const P=[];for(let i=0;i<N;i++){const q=t.sampleSmoothAtS(t.sValues[i]);P.push({s:t.sValues[i],x:q.x+q.rx*q.racingLine,z:q.z+q.rz*q.racingLine})}
const cur=P.map((b,i)=>{const a=P[(i-2+N)%N],c=P[(i+2)%N];const A=Math.hypot(b.x-a.x,b.z-a.z),B=Math.hypot(c.x-b.x,c.z-b.z),C=Math.hypot(c.x-a.x,c.z-a.z);return 2*Math.abs((b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x))/(A*B*C+1e-9)});
const v=cur.map(k=>{for(let V=100;V>10;V-=.5)if(V*V*k<(15+.0062*V*V)*pace)return V;return 10});for(let r=0;r<3;r++)for(let i=N-1;i>=0;i--){const n=v[(i+1)%N];v[i]=Math.min(v[i],Math.sqrt(n*n+2*(15+.0045*n*n)*pace*L/N))}
const at=s=>Math.floor(((s%L+L)%L)/L*N)%N;const p=new F1Physics(t);p.damage.setLevel("high");Object.assign(p.damage.parts,JSON.parse(process.env.D||"{}"));p.damage._changed();p.resetAtS(L-300,120);const dt=1/240;let T=0,T0=null,laps=[],hits=[],last=p.trackS,tr=[],wasHit=false,off=0;
for(let k=0;k<240*260&&laps.length<2;k++){const V=p.speedKmh/3.6,la=+(process.env.LA||4)+V*+(process.env.LK||.3),j=at(p.trackS+la),tx=P[j].x-p.x,tz=P[j].z-p.z;const fx=Math.sin(p.yaw),fz=Math.cos(p.yaw);globalThis.q??=[p.yaw,t.sampleSmoothAtS(p.trackS)];
 const f=[Math.sin(p.yaw),Math.cos(p.yaw)];const fw=tx*f[0]+tz*f[1],rt=tx*-f[1]+tz*f[0];const ang=Math.atan2(rt,fw);
 const tgt=v[at(p.trackS+V*.05)];const e=tgt-V;const c={throttle:e>0?Math.min(1,e*.5+.15):0,brake:e<-.6?Math.min(1,-e*.22):0,steer:Math.max(-1,Math.min(1,ang*+(process.env.G||3)))};p.step(dt,c);T+=dt;
 if(p.trackS<last-L/2){if(T0!==null)laps.push(T-T0);T0=T;tr=[]}last=p.trackS;
 const h=(p.wallImpact||p.lastWallImpact||0);if(k%24===0){tr.push([p.trackS|0,Math.round(p.speedKmh),p.gear,+(p.lateral??0).toFixed?.(1)]);}
 const q=t.sampleSmoothAtS(p.trackS),lat=(p.x-q.x)*q.rx+(p.z-q.z)*q.rz;if(Math.abs(lat)>q.hw){off++;if(!hits.length||Math.abs(hits.at(-1)[0]-p.trackS)>15)hits.push([p.trackS|0,+(Math.abs(lat)-q.hw).toFixed(1),Math.round(p.speedKmh)])}}
console.log(id,'laps',laps.map(x=>x.toFixed(2)),'off-road s',(off/240).toFixed(1),'spots',JSON.stringify(hits.slice(0,30)));
if(process.env.V)console.log(tr.filter((_,i)=>i%10==0).map(x=>x.join('/')).join(' '))
