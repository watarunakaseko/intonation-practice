// Optional local fixture: UT_SYNC_RTC_MODULE=/absolute/path/to/werift (0.22.9).
// No STUN or external peers. Channels exchange control messages only.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {createRoom,readRoom,requestLink,answerLink,PeerClock,validStart,smallestGroup} from '../learning/class-link.mjs';
import {groups,plan,progress,defaults} from '../learning/class-music.mjs';
globalThis.location=new URL('http://127.0.0.1:3000/');
for(const size of [2,3,10]){
 const list=groups({grouping:'auto',size}),peers=[];
 for(let i=0;i<40;i++)peers.push({group:smallestGroup(list,peers)});
 const counts=list.map(g=>peers.filter(x=>x.group===g).length);
 assert.ok(Math.max(...counts)-Math.min(...counts)<=1);
 assert.deepEqual(peers.slice(0,size).map(x=>x.group),list);
}
const score={id:'fixture',data:{measures:[{number:1,beats:3,beatType:8}],title:'fixture',bpm:48,tempoUnit:'eighth'}};
const config=defaults(score);
const music=plan([score],{...config,reference:true,start:'both'},{
 events:()=>({list:[],total:1}),pitches:()=>[60,48],count:()=>({count:3,accents:[3]})});
assert.equal(config.tempo,96);assert.equal(music.span,4.875);assert.equal(progress(music,3.63),'予備拍　2');
const clock=new PeerClock();
for(let i=0;i<7;i++)clock.sample(i*350,i*350+112,i*350+112,i*350+24);
assert.equal(clock.offset,100);
assert.ok(validStart({id:2,at:4000},1,clock,2200));
assert.ok(!validStart({id:2,at:4000},2,clock,2200));
assert.ok(!validStart({id:3,at:2200},2,clock,2200));
assert.ok(!validStart({id:3,at:5000},2,clock,3800));
const room=await createRoom(),guest=await readRoom(new URL(room.url).hash);
assert.ok(!guest.sign);assert.equal(room.sign.extractable,false);
const expired=new URL(room.url).hash;
const old=Date.now;Date.now=()=>old()+15000000;await assert.rejects(readRoom(expired));Date.now=old;
console.log('PASS 2/3/10 groups, tempo, cues, clock offset, late, stale, duplicate, expired, role');
if(!process.env.UT_SYNC_RTC_MODULE)process.exit(0);
const {RTCPeerConnection}=createRequire(import.meta.url)(process.env.UT_SYNC_RTC_MODULE);
globalThis.RTCPeerConnection=class extends RTCPeerConnection{
 constructor(options){
  assert.deepEqual(options.iceServers,[]);
  super({...options,iceUseIpv6:false,iceUseIpv4:false,iceAdditionalHostAddresses:['127.0.0.1'],iceInterfaceAddresses:{udp4:'127.0.0.1'}});
 }
 async setLocalDescription(desc){
  for(const t of this.iceTransports)t.connection.stunServer=undefined;
  return super.setLocalDescription(desc);
 }
};
const until=async test=>{
 for(let i=0;i<350;i++){if(test())return;await new Promise(r=>setTimeout(r,40))}
 throw Error('connection timeout');
};
const pairs=[];
let accepted=0;
async function connect(i){
 const role=i===41?'display':'student';
 const s=await requestLink(guest,role,{message(x,m){
  if(m.type==='start'&&validStart(m,x.lastId||0,x.clock,performance.now())){
   x.lastId=m.id;x.send({type:'received',id:m.id});
  }
 }});
 const h=await answerLink(room,s.code,()=>{},{message(x,m){if(m.type==='received')accepted++}});
 if(i===1){
  const fake=await createRoom();fake.id=room.id;
  const f=await answerLink(fake,s.code,()=>{},{});
  await assert.rejects(s.accept(f.code));f.close();
  await assert.rejects(answerLink(await createRoom(),s.code,()=>{},{}));
  console.log('PASS rejected wrong room and incorrect teacher signature');
 }
 await s.accept(h.code);
 pairs.push({s,h});
}
for(const count of [1,3,10,20,40,41]){
 for(let start=pairs.length;start<count;start+=5)
  await Promise.all(Array.from({length:Math.min(5,count-start)},(_,i)=>connect(start+i+1)));
 await until(()=>pairs.every(({s,h})=>s.open&&h.open&&s.clock.accurate(performance.now())));
 const at=performance.now()+2000;
 accepted=0;
 for(const {h} of pairs)for(let i=0;i<2;i++)h.send({type:'start',id:count,at});
 await until(()=>accepted>=count);
 await new Promise(r=>setTimeout(r,200));
 assert.equal(accepted,count);
 console.log('PASS',count,'local links / single ACKs, max |estimated offset| (ms)',Math.max(...pairs.map(({s})=>Math.abs(s.clock.offset))).toFixed(2));
}
for(const {s,h} of pairs){s.close();h.close()}
