// Who is at fault in 14 made-up crashes. Every line should start with ok.
globalThis.window={location:{search:"?phone=0"},matchMedia:()=>({matches:false})};globalThis.document??={createElement:()=>({getContext:()=>null})};
const {Stewards}=await import('../../src/race/stewards.js');
const road={fx:0,fz:1}; // x = sideways
const run=(name,want,me,ot,n,closing,opt={})=>{const got=[];const s=new Stewards(x=>got.push(x));if(opt.pre)opt.pre(s);const N=opt.n||1;for(let i=0;i<N;i++)s.contact(10+i/60,'a',{yaw:0,...me},{yaw:0,...ot},{x:n[0],z:n[1]},road,closing,opt.lost||closing*.5,opt.ka||'body',opt.kb||'body');for(let t=10+N/60;t<14;t+=.05)s.tick(t);const g=got.reduce((a,b)=>a+b,0);console.log(g===want?'ok  ':'FAIL',name,g,'want',want)};
const v=(vx,vz)=>({vx,vz});
run('I run into the back, 25 km/h faster',5,v(0,57),v(0,50),[0,-1],7);
run('I run into the back, 70 km/h faster',10,v(0,60),v(0,40),[0,-1],20);
run('I am hit from behind',0,v(0,40),v(0,60),[0,1],20);
run('gentle nudge from behind',0,v(0,52),v(0,50),[0,-1],2);
run('leaning on the car ahead to slow down',5,v(0,52),v(0,50),[0,-1],1.5,{n:20,lost:.2});
run('I turn into the car beside me',5,v(6,50),v(0,50),[-1,0],6);
run('the car beside turns into me',0,v(0,50),v(-6,50),[-1,0],6);
run('both move together equally',0,v(4,50),v(-4,50),[-1,0],8);
run('car ahead swerves in front of me slightly, I am much faster',10,v(0,65),v(2,45),[0,-1],20);
run('wheels rub side by side',0,v(5,50),v(0,50),[-1,0],5,{ka:'tire',kb:'tire'});
run('car ahead is standing',0,v(0,40),v(0,1),[0,-1],39);
run('car ahead is spun sideways',0,v(0,50),{vx:0,vz:25,yaw:1.5},[0,-1],25);
run('I reverse into the car behind',5,v(0,-6),v(0,0),[0,1],6);
run('pushed by another into the car ahead',0,v(0,57),v(0,50),[0,-1],7,{pre:s=>s.contact(9.5,'b',{vx:0,vz:45,yaw:0},{vx:0,vz:60,yaw:0},{x:0,z:1},road,15,8,'body','body')});
