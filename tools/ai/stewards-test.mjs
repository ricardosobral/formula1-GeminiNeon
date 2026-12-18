// Who is at fault in made-up crashes. Every line should start with ok.
globalThis.window={location:{search:"?phone=0"},matchMedia:()=>({matches:false})};globalThis.document??={createElement:()=>({getContext:()=>null})};
const {Stewards}=await import('../../src/race/stewards.js');
const road={fx:0,fz:1}; // x = sideways
const v=(vx,vz)=>({vx,vz});
// `out`: the other car spins or leaves the road half a second later
const run=(name,want,me,ot,n,closing,opt={})=>{let now=10;const got=[];const s=new Stewards(x=>got.push(x),()=>Boolean(opt.out&&now>10.5));s.setLevel(opt.level||'high');if(opt.pre)opt.pre(s);const N=opt.n||1;
for(let i=0;i<N;i++){now=10+i/60;s.contact(now,'a',{yaw:0,...me},{yaw:0,...ot},{x:n[0],z:n[1]},road,closing,opt.lost||closing*.5,opt.ka||'body',opt.kb||'body')}
for(;now<14;now+=.05)s.tick(now);const g=got.reduce((a,b)=>a+b,0);console.log(g===want?'ok  ':'FAIL',name,g,'want',want)};
run('touch from behind, 9 km/h',0,v(0,52),v(0,50),[0,-1],2.5);
run('knock from behind, 25 km/h, they drive on',0,v(0,57),v(0,50),[0,-1],7);
run('knock from behind, 25 km/h, they spin',5,v(0,57),v(0,50),[0,-1],7,{out:1});
run('light touch, they spin by themselves',0,v(0,53),v(0,50),[0,-1],3,{out:1});
run('crash from behind, 40 km/h',5,v(0,61),v(0,50),[0,-1],11);
run('crash from behind, 72 km/h',10,v(0,60),v(0,40),[0,-1],20);
run('short push while braking',0,v(0,52),v(0,50),[0,-1],1.5,{n:20,lost:.2});
run('long push, using them as a brake',5,v(0,52),v(0,50),[0,-1],1.5,{n:60,lost:.2});
run('I am hit from behind',0,v(0,40),v(0,60),[0,1],20,{out:1});
run('I move over, they drive on',0,v(6,50),v(0,50),[-1,0],6);
run('I move over and put them off the road',5,v(6,50),v(0,50),[-1,0],6,{out:1});
run('the car beside turns into me',0,v(0,50),v(-6,50),[-1,0],6,{out:1});
run('both move together',0,v(4,50),v(-4,50),[-1,0],8,{out:1});
run('mostly me, but they moved too',0,v(5,50),v(-2.5,50),[-1,0],7.5,{out:1});
run('wheels rub side by side',0,v(5,50),v(0,50),[-1,0],5,{ka:'tire',kb:'tire',out:1});
run('car ahead is standing',0,v(0,40),v(0,1),[0,-1],39);
run('car ahead is spun sideways',0,v(0,50),{vx:0,vz:25,yaw:1.5},[0,-1],25);
run('pushed by another into the car ahead',0,v(0,61),v(0,50),[0,-1],11,{pre:s=>s.contact(9.5,'b',{vx:0,vz:45,yaw:0},{vx:0,vz:60,yaw:0},{x:0,z:1},road,15,8,'body','body')});

// The softer level (the default), and off
const low={level:'low'};
run('low: knock from behind, 25 km/h, they spin',0,v(0,57),v(0,50),[0,-1],7,{...low,out:1});
run('low: crash from behind, 40 km/h, they drive on',0,v(0,61),v(0,50),[0,-1],11,low);
run('low: crash from behind, 40 km/h, they spin',5,v(0,61),v(0,50),[0,-1],11,{...low,out:1});
run('low: crash from behind, 72 km/h',5,v(0,60),v(0,40),[0,-1],20,low);
run('low: crash from behind, 100 km/h',10,v(0,68),v(0,40),[0,-1],28,low);
run('low: long push, using them as a brake',0,v(0,52),v(0,50),[0,-1],1.5,{...low,n:60,lost:.2});
run('low: very long push',5,v(0,52),v(0,50),[0,-1],1.5,{...low,n:90,lost:.2});
run('low: I move over and put them off the road',0,v(6,50),v(0,50),[-1,0],6,{...low,out:1});
run('low: I swerve hard and put them off the road',5,v(10,50),v(0,50),[-1,0],10,{...low,out:1});
run('low: mostly me, but they moved too, they spin',0,v(9,50),v(-2.5,50),[-1,0],11.5,{...low,out:1});
run('off: crash from behind, 100 km/h',0,v(0,68),v(0,40),[0,-1],28,{level:'off',out:1});

// With a warning first (as the game runs it): the first 5-second crash of a race is only a warning
{const hit=(s,key,t,closing)=>s.contact(t,key,{yaw:0,vx:0,vz:50+closing},{yaw:0,vx:0,vz:50},{x:0,z:-1},road,closing,closing*.5,'body','body');
const go=(name,want,wantWarn,crashes)=>{const got=[],warned=[];let now=0;const s=new Stewards(x=>got.push(x),()=>false,k=>warned.push(k));s.setLevel('low');s.reset();
crashes.forEach(([key,t,closing])=>{for(;now<t;now+=.05)s.tick(now);hit(s,key,t,closing)});for(;now<60;now+=.05)s.tick(now);
const g=got.reduce((a,b)=>a+b,0);console.log(g===want&&warned.length===wantWarn?'ok  ':'FAIL',name,g,'want',want,'warnings',warned.length,'want',wantWarn)};
go('warning: first 5 s crash is a warning',0,1,[['a',10,17]]);
go('warning: the second one costs 5 s',5,1,[['a',10,17],['b',30,17]]);
go('warning: three of them cost 10 s',10,1,[['a',10,17],['b',25,17],['a',40,17]]);
go('warning: a big crash first costs 10 s at once',10,0,[['a',10,28]]);
go('warning: big crash first, then a lighter one is still only warned',10,1,[['a',10,28],['b',30,17]]);
go('warning: light touches never use it up',0,0,[['a',10,5],['b',30,5]]);}
