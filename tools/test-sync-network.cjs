// Optional loopback integration. No public STUN, TURN, or service credentials.
const assert=require('node:assert/strict');
const dgram=require('node:dgram');
const {once}=require('node:events');
const {setTimeout:wait}=require('node:timers/promises');
const {RTCPeerConnection,Message,classes,methods,parseMessage}=require(process.env.UT_SYNC_RTC_MODULE);
const address='127.0.0.1', sockets=[], mappings=new Map();
let forwarded=0;
async function listen(){
  const socket=dgram.createSocket('udp4');
  sockets.push(socket);socket.bind(0,address);await once(socket,'listening');
  return socket;
}
// Simulate two endpoint-independent NAT bindings. Only the two test sockets
// can exchange UDP packets. No route between the host candidates is allowed.
async function stunFixture(){
  const server=await listen();
  server.on('message',async (data,client)=>{
    const request=parseMessage(data);
    if(client.address!==address||request?.messageMethod!==methods.BINDING)return;
    if(!mappings.has(client.port)){
      const mapped=await listen();
      mappings.set(client.port,mapped);
      mapped.on('message',(payload,source)=>{
        const origin=mappings.get(source.port);
        if(source.address!==address||!origin||origin===mapped)return;
        forwarded++;
        // Introduce a different delay on successive packets in either direction.
        setTimeout(()=>origin.send(payload,client.port,address),20+forwarded%5);
      });
    }
    const remote=mappings.get(client.port).address();
    const reply=new Message(methods.BINDING,classes.RESPONSE,request.transactionId,
      [['XOR-MAPPED-ADDRESS',[remote.address,remote.port]]]);
    reply.addFingerprint();server.send(reply.bytes,client.port,address);
  });
  return {urls:'stun:'+address+':'+server.address().port};
}

async function run(mode,stun){
  const {createPeerSession,decodeSignal}=await import('../learning/peer-session.mjs');
  const {signalLink,readSignal}=await import('../learning/sync-links.mjs');
  const connections=[],peers=[],states={};
  const relay=mode==='relay',nat=mode==='srflx';
  const servers=mode==='host'?[]:[stun];
  if(relay)servers.push({urls:'turn:127.0.0.1:'+Number(process.env.UT_TEST_TURN_PORT),
    username:'fixture',credential:process.env.UT_TEST_TURN_PASSWORD});
  globalThis.RTCPeerConnection=class extends RTCPeerConnection{
    constructor(options){
      // werift has a public default STUN if none is supplied. Use only a
      // loopback fallback, disabled before gathering in the host case.
      super({...options,iceServers:mode==='host'?[stun]:options.iceServers,
        iceUseIpv4:false,iceUseIpv6:false,iceInterfaceAddresses:{udp4:address},
        iceAdditionalHostAddresses:[address],iceTransportPolicy:relay?'relay':'all',
        iceFilterCandidatePair:pair=>pair.remoteCandidate.type===mode});
      connections.push(this);
    }
    async setLocalDescription(description){
      if(mode==='host')for(const ice of this.iceTransports)ice.connection.stunServer=undefined;
      return super.setLocalDescription(description);
    }
  };
  let commits=0;
  const make=role=>{
    const p=createPeerSession({role,revision:'network-test',iceServers:servers,
      onState:(s,message)=>{states[role]=s;if(s==='closed'&&message)states[role]=message},
      onControl:data=>{assert.equal(data.kind,'test');return true},onCommit:()=>commits++});
    peers.push(p);
    return p;
  };
  async function until(condition){
    for(let i=0;i<500;i++){if(condition())return;await wait(20)}
    assert.fail(JSON.stringify(states));
  }
  const host=make('main'),guest=make('follower');
  const root='https://example.test/app/';
  async function exchange(code,type){
    const {sdp}=decodeSignal(code,type);
    assert(sdp.includes(' typ '+mode),mode+' missing');
    if(mode==='host')assert(!sdp.includes(' typ srflx'));
    if(relay)assert(!sdp.includes(process.env.UT_TEST_TURN_PASSWORD));
    const {url}=await signalLink(code,type,root);
    const restored=await readSignal(url,root,type);
    assert.equal(restored.code,code);
    return restored.code;
  }
  try{
    const offer=await exchange(await host.offer(),'offer');
    await host.accept(await exchange(await guest.answer(offer),'answer'));
    await until(()=>states.main==='approval');
    host.audioReady();guest.audioReady();host.approve();
    await until(()=>host.ready()&&guest.ready());
    const selected=connections.map(c=>c.iceTransports[0].connection.nominated.remoteCandidate.type);
    assert.deepEqual(selected,[mode,mode]);
    if(nat){
      assert(forwarded>0);
      assert(guest.clock.rtt>=35);
      console.log('Simulated NAT, 20–24 ms each way; same-process clock offset estimate',guest.clock.offset.toFixed(2),'ms');
    }
    assert(host.control({kind:'test'},true));
    await until(()=>commits===2);
    console.log('PASS WebRTC',mode,'ICE pair, compressed links, clock, reserve/ack/commit',guest.clock.rtt.toFixed(2),'ms min RTT');
  }finally{
    for(const peer of peers)peer.close();
    delete globalThis.RTCPeerConnection;
  }
}
(async()=>{
  const stun=await stunFixture();
  try{
    await run('host',stun);
    await run('srflx',stun);
    if(process.env.UT_TEST_TURN_PORT&&process.env.UT_TEST_TURN_PASSWORD)await run('relay',stun);
  }finally{for(const socket of sockets)socket.close()}
})().then(()=>process.exit(0),error=>{console.error(error);process.exit(1)});
