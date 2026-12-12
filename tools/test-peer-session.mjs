// Deterministic progress, cancellation and latency tests. No network calls.
import assert from 'node:assert/strict';
import {createPeerSession,networkServers,decodeSignal,PeerClock} from '../learning/peer-session.mjs';
import {readSignal,signalLink} from '../learning/sync-links.mjs';

const direct=networkServers('direct'),stun=networkServers('stun');
assert.deepEqual(direct,[]);
assert.equal(stun[0].urls,'stun:stun.cloudflare.com:3478');
const secret=crypto.randomUUID(),turn=networkServers('turn',{url:'turns:relay.example:5349',username:'tmp',credential:secret});
assert.equal(turn[1].credential,secret);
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
function make(iceServers=direct,role='main'){
  state='connecting';message='';
  return createPeerSession({role,iceServers,revision:'fixture',now:()=>at,onState:(s,msg)=>{state=s;message=msg}});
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
await assert.rejects(session.answer(offer),/通信方法/);
assert(!rtc.remote);
session.close();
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
const receive=await accepted();
receive('hello',{revision:'fixture'});
assert.equal(state,'connecting');
rtc.connectionState='connected';rtc.channel.readyState='open';rtc.channel.onopen();
assert.equal(state,'approval');session.approve();session.audioReady();
assert.equal(state,'measuring');
function sample(rtt,enabled=true){
  at+=400;tick();
  if(rtt){
    const middle=at+rtt/2;
    at+=rtt;
    receive('pong',{seq:rtc.ping,t1:middle,t2:middle});
  }
  receive('ready',{value:enabled,quality:'ok'});
}
for(let i=0;i<21;i++)sample(null);
assert.equal(state,'missing');assert(!session.ready());
session.remeasure();
for(let i=0;i<17;i++)sample(160);
assert.equal(state,'poor');assert(!session.control({kind:'test'}));
session.remeasure();
for(let i=0;i<6;i++)sample(30,false);
assert.equal(state,'preparing');
sample(30);
assert.equal(state,'ready');assert(session.ready());
at+=1400;tick();assert.equal(state,'unstable');assert(!session.ready());
at+=610;tick();assert.equal(state,'closed');assert.match(message,/途切れ/);
assert.equal(intervals.size,0);
console.log('PASS ICE completion, opt-in, no credential in SDP, exchange/ICE timeouts, early hello, missed pongs, high RTT, remeasure, audio gate, loss');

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
  assert(!clock.ready);
}
