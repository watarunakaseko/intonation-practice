// Optional loopback integration. No public STUN, TURN, or service credentials.
const assert=require('node:assert/strict');
const dgram=require('node:dgram');
const {once}=require('node:events');
const {setTimeout:wait}=require('node:timers/promises');
const {RTCPeerConnection,Message,classes,methods,parseMessage}=require(process.env.UT_SYNC_RTC_MODULE);
const address='127.0.0.1', sockets=[], mappings=new Map();
let forwarded=0,oneWay=43;
async function listen(){
  const socket=dgram.createSocket('udp4');
  sockets.push(socket);socket.bind(0,address);await once(socket,'listening');
  return socket;
}
// Simulate two endpoint-independent NAT bindings. Only the two test sockets
// can exchange UDP packets through these bindings.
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
        setTimeout(()=>origin.send(payload,client.port,address),oneWay+forwarded%5);
      });
    }
    const remote=mappings.get(client.port).address();
    const reply=new Message(methods.BINDING,classes.RESPONSE,request.transactionId,
      [['XOR-MAPPED-ADDRESS',[remote.address,remote.port]]]);
    reply.addFingerprint();server.send(reply.bytes,client.port,address);
  });
  return {urls:'stun:'+address+':'+server.address().port};
}

async function run(mode,stun,withTurn=false){
  const {createPeerSession,decodeSignal,networkServers}=await import('../learning/peer-session.mjs');
  const {signalLink,readSignal}=await import('../learning/sync-links.mjs');
  const connections=[],peers=[],states={};
  const relay=mode==='relay',nat=mode==='srflx',blocked=mode==='blocked',oneSide=withTurn==='host';
  const servers=networkServers('auto',withTurn?{
    url:'turn:127.0.0.1:'+Number(process.env.UT_TEST_TURN_PORT),
    username:'fixture',credential:process.env.UT_TEST_TURN_PASSWORD
  }:undefined);
  assert.equal(servers[0].urls,'stun:stun.cloudflare.com:3478');
  servers[0]=stun;
  const probes=new Set(),ports=new Map(),wrapped=new WeakSet();
  // Offer every pair to ICE. Fail checks at the fixture's transport boundary
  // to simulate unreachable LAN addresses, then also unreachable NAT bindings.
  function observe(pair){
    const {protocol,remoteCandidate}=pair;
    ports.set(remoteCandidate.port,remoteCandidate.type);
    if(!wrapped.has(protocol)){
      wrapped.add(protocol);
      const request=protocol.request.bind(protocol);
      protocol.request=async (message,addr,...args)=>{
        const type=ports.get(addr[1]);
        if(!type)return request(message,addr,...args); // STUN gathering itself
        probes.add(type);
        const relayed=oneSide?type==='relay'||protocol.localCandidate.type==='relay':
          type==='relay'&&protocol.localCandidate.type==='relay';
        if(blocked||(nat&&type==='host')||(relay&&!relayed))
          throw Error('Unreachable in fixture');
        return request(message,addr,...args);
      };
    }
    return true;
  }
  globalThis.RTCPeerConnection=class extends RTCPeerConnection{
    constructor(options){
      assert.equal(options.iceTransportPolicy,'all');
      super({...options,iceUseIpv4:false,iceUseIpv6:false,iceInterfaceAddresses:{udp4:address},
        iceAdditionalHostAddresses:[address],iceFilterCandidatePair:observe});
      connections.push(this);
    }
  };
  let commits=0;
  const make=role=>{
    const iceServers=oneSide&&role==='follower'?[stun]:servers;
    const p=createPeerSession({role,auto:true,revision:'network-test',iceServers,
      onState:(s,message)=>{states[role]=s;if(s==='closed'&&message)states[role]=message},
      onControl:data=>{assert.equal(data.kind,'test');return true},onCommit:()=>commits++});
    peers.push(p);
    return p;
  };
  async function until(condition){
    for(let i=0;i<(blocked?1200:500);i++){if(condition())return;await wait(20)}
    assert.fail(JSON.stringify(states));
  }
  const host=make('main'),guest=make('follower');
  const root='https://example.test/app/';
  async function exchange(code,type){
    const {sdp}=decodeSignal(code,type);
    assert(sdp.includes(' typ host')&&sdp.includes(' typ srflx'));
    assert.equal(sdp.includes(' typ relay'),oneSide?type==='offer':withTurn);
    if(withTurn)assert(!sdp.includes(process.env.UT_TEST_TURN_PASSWORD));
    const {url}=await signalLink(code,type,root);
    const restored=await readSignal(url,root,type);
    assert.equal(restored.code,code);
    return restored.code;
  }
  try{
    const offer=await exchange(await host.offer(),'offer');
    await host.accept(await exchange(await guest.answer(offer),'answer'));
    if(blocked){
      await until(()=>states.main?.includes('端末間通信を確立できません'));
      assert(probes.has('host')&&probes.has('srflx'));
      assert(!host.ready()&&!guest.ready()&&!host.clock.samples.length&&!guest.clock.samples.length);
      console.log('PASS no usable pair, no TURN configured, no clock measurement');
      return;
    }
    await until(()=>states.main==='approval');
    host.audioReady();guest.audioReady();host.approve();
    await until(()=>host.ready()&&guest.ready());
    const selected=connections.map(c=>{
      const {localCandidate,remoteCandidate}=c.iceTransports[0].connection.nominated;
      return localCandidate.type==='relay'?'relay':remoteCandidate.type;
    });
    assert.deepEqual(selected,[mode,mode]);
    assert(probes.has('host'));
    if(relay)assert(probes.has('srflx')&&probes.has('relay'));
    console.log('auto, TURN configured:',withTurn,'checks:',[...probes],'selected:',selected);
    if(nat){
      assert(forwarded>0);
      assert(guest.clock.rtt>=2*oneWay-4&&guest.caution&&guest.clock.lead>.9);
      console.log('Simulated NAT',oneWay,'to',oneWay+4,'ms per direction, estimated offset',guest.clock.offset.toFixed(2),'ms');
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
    oneWay=80;
    await run('srflx',stun);
    await run('blocked',stun);
    if(process.env.UT_TEST_TURN_PORT&&process.env.UT_TEST_TURN_PASSWORD){
      await run('host',stun,true);
      await run('relay',stun,true);
      await run('relay',stun,'host');
    }
  }finally{for(const socket of sockets)socket.close()}
})().then(()=>process.exit(0),error=>{console.error(error);process.exit(1)});
