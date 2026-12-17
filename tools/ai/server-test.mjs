// Two simulated drivers in a private room: join, start, penalties, finish. Needs Node 22 or later.
//   cd server && npm install && npm start      then, in another terminal:      node tools/ai/server-test.mjs
// An address can be given (ws:// or wss://). Against the live server it opens a real, private room for a few seconds.
const WebSocket=globalThis.WebSocket;
const url=(process.argv[2]||'ws://127.0.0.1:8080');const mk=n=>new Promise(r=>{const w=new WebSocket(url+(process.env.PATHQ||''));w.binaryType='arraybuffer';w.log=[];w.onmessage=e=>{if(typeof e.data==='string')w.log.push(JSON.parse(e.data))};w.onopen=()=>r(w);w.onerror=e=>console.log('err',n)});
const S=(w,o)=>w.send(JSON.stringify(o));const wait=ms=>new Promise(r=>setTimeout(r,ms));const last=(w,t)=>w.log.filter(m=>m.type===t).at(-1);
const a=await mk('a'),b=await mk('b');S(a,{type:'hello',driver:{code:'AAA',name:'A'}});S(b,{type:'hello',driver:{code:'BBB',name:'B'}});await wait(1500);console.log(a.log.map(m=>m.type).join());
S(a,{type:'create_room',driver:{code:'AAA'},config:{visibility:'private',damage:'high',collisions:'realistic',aiFill:true}});await wait(1500);console.log(JSON.stringify(a.log.at(-1)).slice(0,700));globalThis.A=a;
const rs=last(a,'room_state')||last(a,'room_joined');const code=rs?.room?.code;console.log('code',code,'damage',rs?.room?.config?.damage);
S(b,{type:'join_room',code,driver:{code:'BBB'}});await wait(1500);const rb=last(b,'room_joined');console.log('b in',rb?.room?.players?.map(p=>p.slotId+p.driver.code));
S(a,{type:'set_ready',ready:true});S(b,{type:'set_ready',ready:true});S(a,{type:'start_race'});await wait(9000);console.log('status',last(a,'room_state')?.room?.status,a.log.map(m=>m.type).slice(-6).join());

const slot=c=>rb.room.players.find(p=>p.driver.code===c).slotId;
a.log.length=b.log.length=0;
S(a,{type:'penalty',sec:10,reason:'collision',withSlotId:slot('BBB')});S(a,{type:'penalty',sec:7,reason:'collision'});S(a,{type:'penalty',sec:5,reason:'limits'});await wait(1500);
console.log('b got',JSON.stringify(b.log.filter(m=>m.type==='penalty')));console.log('a got',a.log.filter(m=>m.type==='penalty').length);
S(a,{type:'race_finish',finishTimeSec:5,penaltySec:0});await wait(1500);console.log(JSON.stringify(b.log.filter(m=>m.type==='race_results_update').at(-1)?.results?.map(r=>[r.code,r.penaltySec,r.totalSec])));process.exit()
