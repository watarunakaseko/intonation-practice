// Deterministic progress, cancellation and latency tests. No network calls.
import assert from 'node:assert/strict';
import {createPeerSession,networkServers,decodeSignal,PeerClock} from '../learning/peer-session.mjs';
import {readSignal,signalLink} from '../learning/sync-links.mjs';

const direct=networkServers('direct'),stun=networkServers('stun');
assert.deepEqual(direct,[]);
assert.equal(stun[0].urls,'stun:stun.cloudflare.com:3478');
const secret=crypto.randomUUID(),turn=networkServers('turn',{url:'turns:relay.example:5349',username:'tmp',credential:secret});
assert.equal(turn[1].credential,secret);
assert.deepEqual(networkServers('auto'),stun);
const settings={url:turn[1].urls,username:'tmp',credential:secret};
assert.deepEqual(networkServers('auto',settings),turn);
assert.deepEqual(networkServers('direct',settings),[]);
assert.deepEqual(networkServers('stun',settings),stun);
assert.throws(()=>networkServers('auto',{url:settings.url}));
for(const url of ['https://bad.example','turn:name@host','turns:host?transport=udp','turn:a:0','turn:b:65536'])
  assert.throws(()=>networkServers('turn',{url,username:'tmp',credential:secret}));
assert.throws(()=>networkServers('turn',{url:'turn:relay.example'}));
const root='https://example.test/',host='v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=candidate:1 1 udp 1 device.local 9 typ host\r\n';
const publicAddress='a=candidate:2 1 udp 2 192.0.2.1 35720 typ srflx raddr 0.0.0.0 rport 0\r\n';
const relay='a=candidate:3 1 udp 3 192.0.2.2 35721 typ relay raddr 0.0.0.0 rport 0\r\n';
let rtc,tick,at=1000;
const intervals=new Set();
globalThis.setInterval=fn=>{tick=fn;intervals.add(fn);return fn};
globalThis.clearInterval=fn=>intervals.delete(fn);
globalThis.RTCPeerConnection=class extends EventTarget{
  connectionState='new';
  iceGatheringState='complete';
  constructor({iceServers}){super();this.servers=iceServers;rtc=this}
  createDataChannel(){
    return this.channel={readyState:'connecting',bufferedAmount:0,send:value=>{
      const m=JSON.parse(value);
      if(m.type==='ping')this.ping=m.seq;
    },close(){}};
  }
  createOffer(){return {type:'offer',sdp:host}}
  createAnswer(){return {type:'answer',sdp:host}}
  async setLocalDescription(d){this.localDescription=d}
  async setRemoteDescription(d){this.remote=d}
  close(){this.closed=true}
};
let state,message;
const requests=[];
function make(iceServers=direct,role='main',auto=false){
  state='connecting';message='';
  return createPeerSession({role,iceServers,auto,onRequest:action=>requests.push(action),revision:'fixture',now:()=>at,onState:(s,msg)=>{state=s;message=msg}});
}
let session=make(turn);
rtc.iceGatheringState='gathering';
let emitted=false;
const pending=session.offer().then(code=>{emitted=true;return code});
await new Promise(resolve=>setImmediate(resolve));
assert(!emitted);
rtc.localDescription.sdp+=publicAddress+relay;
rtc.iceGatheringState='complete';rtc.dispatchEvent(new Event('icegatheringstatechange'));
const offer=await pending;
const info=decodeSignal(offer,'offer');
assert.equal(info.sdp,host+publicAddress+relay);
assert(!JSON.stringify(info).includes(secret)&&!info.sdp.includes('relay.example'));
const link=(await signalLink(offer,'offer',root)).url;
assert.equal((await readSignal(link,root)).code,offer);
session.close();
session=make(direct,'follower');
await assert.rejects(session.answer(offer),/直接通信のみ/);
assert(!rtc.remote);
session.close();
session=make(stun,'follower');
await assert.rejects(session.answer(offer),/中継候補/);
assert(!rtc.remote);
session.close();
session=make(stun,'follower',true);
await session.answer(offer);
assert.deepEqual(rtc.servers,stun);
assert.equal(rtc.remote.sdp,info.sdp);
session.close();
const schedule=globalThis.setTimeout;
let finish;
globalThis.setTimeout=(fn,ms)=>{finish=fn;assert.equal(ms,8000)};
for(const hasHost of [true,false]){
  session=make(stun,'main',true);
  rtc.iceGatheringState='gathering';
  const stalled=session.offer();
  await new Promise(resolve=>setImmediate(resolve));
  if(!hasHost)rtc.localDescription.sdp=host.split('a=candidate')[0];
  finish();
  if(hasHost){
    assert.equal(decodeSignal(await stalled,'offer').sdp,host);
    assert.match(session.gathering,/収集時間内/);
  }else await assert.rejects(stalled,/候補がありません/);
  session.close();
}
globalThis.setTimeout=schedule;
session=make(turn,'follower');
await session.answer(offer);
at+=90001;tick();assert.equal(state,'closed');assert.match(message,/端末間通信/);
session=make();
rtc.iceGatheringState='gathering';
const unfinished=session.offer();
await new Promise(resolve=>setImmediate(resolve));
session.close();await assert.rejects(unfinished,/中止/);
assert(rtc.closed);
session=make();at+=600001;tick();assert.match(message,/交換/);

async function accepted(){
  session=make();
  const data=decodeSignal(await session.offer(),'offer');
  await session.accept('UT1.'+Buffer.from(JSON.stringify({...data,type:'answer'})).toString('base64url'));
  return (type,fields={})=>rtc.channel.onmessage({data:JSON.stringify({v:1,id:data.id,type,...fields})});
}
await accepted();
at+=19000;tick();assert.equal(state,'connecting');
assert.equal(session.clock.samples.length,0);
at+=1001;tick();assert.equal(state,'closed');assert.match(message,/NAT/);
for(const [approved,action] of [[false,'test'],[true,'start']]){
  const receiveRequest=await accepted();
  receiveRequest('hello',{revision:'fixture'});
  rtc.connectionState='connected';rtc.channel.readyState='open';rtc.channel.onopen();
  if(approved)session.approve();
  receiveRequest('request',{action});
  assert.equal(state,'closed');assert.deepEqual(requests,[]);
}
const receive=await accepted();
receive('hello',{revision:'fixture'});
assert.equal(state,'connecting');
rtc.connectionState='connected';rtc.channel.readyState='open';rtc.channel.onopen();
assert.equal(state,'approval');
assert.equal(session.path,'');
for(const [type,path] of [['host','端末候補'],['srflx','NAT越え'],['relay','TURN中継']]){
  rtc.getStats=async()=>new Map([
    ['transport',{type:'transport',selectedCandidatePairId:'selected'}],
    ['selected',{type:'candidate-pair',localCandidateId:'local',remoteCandidateId:'remote'}],
    ['local',{candidateType:'host'}],['remote',{candidateType:type}]
  ]);
  rtc.oniceconnectionstatechange();
  await new Promise(resolve=>setImmediate(resolve));
  assert(session.path.includes(path));
}
rtc.sctp={transport:{iceTransport:{getSelectedCandidatePair:()=>({local:{type:'host'},remote:{type:'host'}})}}};
rtc.oniceconnectionstatechange();
assert.match(session.path,/端末候補/);
assert(!session.group(2,'ready'));
session.approve();session.audioReady();
assert(!session.joined()&&session.group(2,'waiting'));
assert(!session.request('test'));
receive('request',{action:'test'});
receive('request',{action:'test'});
assert.deepEqual(requests,['test']);
assert(!session.ready());
receive('joined');
assert(!session.ready(),'Admission notification must not authorize playback');
assert.equal(state,'measuring');
function sample(rtt,enabled=true,offset=0,quality='ok'){
  at+=400;tick();
  if(rtt){
    const middle=at+rtt/2+offset;
    at+=rtt;
    receive('pong',{seq:rtc.ping,t1:middle,t2:middle});
  }
  receive('ready',{value:enabled,quality});
}
for(let i=0;i<21;i++)sample(null);
assert.equal(state,'missing');assert(!session.ready());
for(let i=0;i<135;i++)sample(null);
assert.equal(state,'timeout');assert(!session.ready());
assert(!rtc.closed&&session.remeasure());
assert.equal(state,'measuring');
console.log('PASS measurement timeout allows remeasurement without replacing a healthy peer');
for(let i=0;i<17;i++)sample(160);
assert.equal(state,'ready');assert(session.ready()&&session.caution);
assert(session.clock.lead>.9);
session.remeasure();
for(let i=0;i<9;i++)sample(120,true,i%2?24:-24);
assert.equal(state,'check');assert(!session.ready());assert(session.canTest());
assert(!session.control({kind:'start'},true));
assert(session.control({kind:'test'},true));
receive('ack',{seq:1});
session.remeasure();
for(let i=0;i<7;i++)sample(140,true,0,'check');
assert.equal(state,'check');assert(!session.ready());assert(session.canTest());
sample(140,true,0,'poor');assert(!session.canTest());
session.remeasure();
for(let i=0;i<7;i++)sample(210,true,i%2?90:-90);
assert.equal(state,'poor');assert(!session.canTest());assert(!session.control({kind:'test'},true));
session.remeasure();
for(let i=0;i<6;i++)sample(30,false);
assert.equal(state,'preparing');
sample(30);
assert.equal(state,'ready');assert(session.ready());
at+=1400;tick();assert.equal(state,'unstable');assert(!session.ready());
at+=610;tick();assert.equal(state,'closed');assert.match(message,/途切れ/);
assert.equal(intervals.size,0);
console.log('PASS ICE completion, partial fallback, automatic and restricted modes, selected pair, no credential in SDP, exchange/ICE timeouts, early hello, missed pongs, high RTT, remeasure, audio gate, loss');

// Quality can change while an untimed, approved settings snapshot is in
// transit. A snapshot must never start playback or lift the practice gate.
{
  const seen=[],groups=[];
  session=createPeerSession({role:'follower',iceServers:stun,auto:true,revision:'fixture',now:()=>at,
    onGroup:(count,state)=>groups.push([count,state]),
    onState:s=>{state=s},onControl:packet=>{seen.push(packet.kind);return false}});
  await session.answer(offer);
  const channel=Object.assign(rtc.createDataChannel(),{label:'ultra-tune-control',ordered:true,readyState:'open'});
  rtc.connectionState='connected';
  rtc.ondatachannel({channel});
  const deliver=(type,data={})=>channel.onmessage({data:JSON.stringify({v:1,id:info.id,type,...data})});
  deliver('hello',{revision:'fixture'});
  assert(!session.joined(),'An unapproved peer cannot signal admission');
  deliver('approve');session.audioReady();
  assert(!session.group(2,'ready'),'A participant cannot broadcast group state');
  deliver('group',{count:2,state:'waiting'});
  deliver('group',{count:4,state:'ready'});
  assert.deepEqual(groups,[[2,'waiting'],[4,'ready']]);
  assert(!session.ready()&&!session.canTest(),'Group status must not override clock or audio checks');
  deliver('ready',{value:true,quality:'ok'});
  for(let i=0;i<6;i++){
    at+=300;tick();
    const midpoint=at+60+(i===5?32:0);
    at+=120;deliver('pong',{seq:rtc.ping,t1:midpoint,t2:midpoint});
    if(i===4)assert(session.ready());
  }
  assert.equal(state,'check');
  deliver('group',{count:3,state:'ready'});
  assert(!session.ready()&&session.canTest());
  deliver('control',{seq:1,data:{kind:'snapshot',data:{}}});
  assert.deepEqual(seen,['snapshot']);assert(!session.ready());assert.equal(state,'check');
  deliver('control',{seq:2,data:{kind:'start',data:{}}});
  assert.deepEqual(seen,['snapshot']);assert.equal(state,'closed');
  assert.equal(intervals.size,0);
  console.log('PASS in-flight settings during a precision change, practice still blocked');
}


for(const [forward,back] of [[20,20],[15,25],[10,70]]){
  const clock=new PeerClock();
  let max=0;
  for(let t=0;t<60000;t+=400){
    const offset=1000+t*.0001;
    const up=forward+t%7,down=back+t%5;
    clock.sample(t,t+offset+up,t+offset+up+.3,t+up+down+.3);
    if(clock.ready)max=Math.max(max,Math.abs(clock.offset-offset));
  }
  assert(clock.ready);
  if(forward===20)assert(max<5);else if(forward===15)assert(max<10);else assert(max>25);
  console.log('Simulated one-way delays',forward,back,'ms + jitter; max offset error',max.toFixed(2),'ms');
  for(let i=0;i<5;i++)clock.sample(60000+i*400,61080+i*400,61080+i*400,60160+i*400);
  if(forward===10)assert.equal(clock.rating,'check'); // Abrupt offset shift after strong asymmetry.
  else assert(clock.ready&&clock.rating==='caution');
}

// Reconstruct the reported minima and scatter. The original raw samples
// are unavailable. Four later RTTs above 100 ms tripped the old recent gate.
for(const [min,jitter] of [[90,8.5],[89,3]]){
  const c=new PeerClock();
  for(const [i,d] of [0,jitter,-jitter,1,-1].entries()){
    const start=i*400,rtt=i?100+i*4:min;
    c.sample(start,start+rtt/2+d,start+rtt/2+d,start+rtt);
  }
  assert.equal(c.rtt,min);assert.equal(c.jitter,jitter);
  assert.equal(c.rating,'caution');assert(c.ready&&c.lead>.9);
  console.log('PASS simulated iPhone statistics',min,jitter,'ms, estimated offset',c.offset,'ms');
}
const variable=new PeerClock();
for(let i=0;i<40;i++){
  const t=i*400,rtt=i%2?155:90,d=i===9?42:0;
  variable.sample(t,t+rtt/2+d,t+rtt/2+d,t+rtt);
  if(i>=4)assert(variable.ready);
}
assert(Math.abs(variable.offset)<1);
assert(!variable.sample(20000,20100,20100,20600));
assert(!variable.accurate(20600));

// 37:48, 100 ppm drift, independent queueing spikes and lost probes.
// Only the simulation knows the true offset. A stable asymmetric path
// can have consistently wrong estimates even if scatter is small.
for(const [forward,back] of [[45,45],[80,80],[10,70],[2,2]]){
  const clock=new PeerClock(),errors=[];
  let seed=29;
  const random=()=>{seed=seed*16807%2147483647;return seed/2147483647};
  const queue=()=>random()*6+(random()<.06?random()*35:0);
  const truth=t=>1500+t*.0001;
  for(let t=0;t<2268000;t+=400){
    if(random()<.015)continue;
    const received=t+forward+queue(),sent=received+.4,end=sent+back+queue();
    clock.sample(t,received+truth(received),sent+truth(sent),end);
    if(t<4000)continue;
    assert(clock.ready);
    if(forward+back>40)assert.equal(clock.rating,'caution');
    errors.push(Math.abs(truth(end)-clock.offset));
  }
  errors.sort((a,b)=>a-b);
  const p95=errors[Math.floor(errors.length*.95)],peak=errors.at(-1);
  if(forward===back)assert(p95<2&&peak<3);
  else assert(p95>25&&peak<35);
  console.log('PASS simulated 37:48',forward,back,'ms, offset errors p95',p95.toFixed(2),'max',peak.toFixed(2),'ms');
}
