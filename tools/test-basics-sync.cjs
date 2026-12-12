const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const url=process.env.UT_TEST_URL||'http://127.0.0.1:3000/';

async function clockTest(){
  const {PeerClock}=await import('../learning/peer-session.mjs');
  const clock=new PeerClock(), targets=[30,60,300,600,1800,2268].map(s=>s*1000);
  // Independent clocks at 100 ppm with variable asymmetric delay and missing probes.
  let worst=0;
  for(let at=0;at<=targets.at(-1);at+=400){
    const offset=7500+.0001*at, forward=3+(at%2800===0?31:0), back=5+(at%2000===0?12:0);
    if(at%4400!==0)clock.sample(at,at+offset+forward,at+offset+forward+.3,at+forward+back+.3);
    if(targets.some(t=>Math.abs(t-at)<400)){
      assert(clock.ready);
      worst=Math.max(worst,Math.abs(clock.offset-offset));
    }
  }
  assert(worst<5);
  assert.equal(clock.sample(1,0,0,3000),false);
  console.log('PASS simulated jitter, probe loss and drift through 37:48, max clock error '+worst.toFixed(2)+' ms');
}

async function loopbackTest(modulePath){
  const {RTCPeerConnection}=require(modulePath);
  const {createPeerSession}=await import('../learning/peer-session.mjs');
  globalThis.RTCPeerConnection=class extends RTCPeerConnection{
    constructor(options){
      super({...options,iceUseIpv6:false,iceInterfaceAddresses:{udp4:'127.0.0.1'},
        iceAdditionalHostAddresses:['127.0.0.1']});
    }
  };
  const states=new Map();
  let accepted=0, commits=0;
  const make=(role,onControl)=>createPeerSession({role,revision:'fixture',onControl,
    onState:state=>states.set(role,state),onCommit:()=>commits++});
  const main=make('main'),guest=make('follower',data=>{
    assert.deepEqual(data,{kind:'test'});accepted++;return true;
  });
  async function until(predicate){
    for(let retry=0;retry<300;retry++){
      if(predicate())return;
      await new Promise(resolve=>setTimeout(resolve,20));
    }
    assert.fail('Loopback WebRTC did not reach the expected state: '+JSON.stringify([...states]));
  }
  try{
    const offer=await main.offer();
    await main.accept(await guest.answer(offer));
    await until(()=>states.get('main')==='approval');
    assert(!main.ready()&&!guest.ready());main.approve();main.audioReady();guest.audioReady();
    await until(()=>main.ready()&&guest.ready());
    assert(main.control({kind:'test'},true));
    await until(()=>accepted===1&&commits===2);
    const rtt=guest.clock.rtt;
    main.close();await until(()=>states.get('follower')==='closed');
    console.log('PASS native WebRTC protocol over Node loopback, min RTT '+rtt.toFixed(2)+' ms');
  }finally{main.close();guest.close();delete globalThis.RTCPeerConnection}
}

(async()=>{
  await clockTest();
  if(process.env.UT_SYNC_RTC_MODULE)await loopbackTest(process.env.UT_SYNC_RTC_MODULE);
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox']});
  try{
    const context=await browser.newContext({viewport:{width:1024,height:900}});
    const second=await browser.newContext({viewport:{width:390,height:844}});
    const errors=[], endpoints=new Map();
    const native=process.env.UT_SYNC_NATIVE==='1';
    let delivery=true, paired=false;
    const handshakes=[];
    const initialize=async (context,id)=>{
      await context.exposeBinding('testPeerRelay',async (_source,action,data)=>{
        const other=endpoints.get(id==='main'?'follower':'main');
        if(action==='connect'){
          await Promise.all([other,endpoints.get(id)].map(page=>page.evaluate(()=>window.testPeer.open())));
          for(const [page,value] of handshakes)await page.evaluate(v=>window.testPeer.receive(v),value);
          paired=true;
        }
        if(action==='message'&&delivery){
          if(!paired)handshakes.push([other,data]);
          else await other.evaluate(value=>window.testPeer.receive(value),data);
        }
        if(action==='close'&&delivery)await other.evaluate(()=>window.testPeer.drop());
      });
      if(!native)await context.addInitScript(()=>{
        const fakeSdp='v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=candidate:1 1 udp 1 127.0.0.1 9 typ host\r\n';
        function channel(){
          return {readyState:'connecting',label:'ultra-tune-control',ordered:true,bufferedAmount:0,
            send(data){window.testPeerRelay('message',data).catch(()=>{})},
            close(){this.readyState='closed';window.testPeerRelay('close').catch(()=>{})}};
        }
        window.RTCPeerConnection=class {
          connectionState='new';
          iceGatheringState='complete';
          constructor(){window.testPeer=this}
          createDataChannel(){return this.channel=channel()}
          createOffer(){return {type:'offer',sdp:fakeSdp}}
          createAnswer(){return {type:'answer',sdp:fakeSdp}}
          async setLocalDescription(value){this.localDescription=value}
          async setRemoteDescription(value){if(value.type==='answer')await window.testPeerRelay('connect')}
          open(){
            if(!this.channel){this.channel=channel();this.ondatachannel({channel:this.channel})}
            this.connectionState='connected';this.channel.readyState='open';
            this.channel.onopen();this.onconnectionstatechange();
          }
          receive(data){this.channel.onmessage({data})}
          drop(){if(this.connectionState==='closed')return;this.connectionState='closed';this.channel.onclose()}
          close(){this.connectionState='closed'}
        };
      });
      await context.addInitScript(()=>{
        window.syncAudio={events:[],connections:[],edges:new WeakMap()};
        const data=window.syncAudio, Base=window.RTCPeerConnection;
        window.RTCPeerConnection=class extends Base{
          constructor(options){super(options);data.connections.push(this)}
        };
        const connect=AudioNode.prototype.connect;
        AudioNode.prototype.connect=function(node,...args){data.edges.set(this,node);return connect.call(this,node,...args)};
        const watch=(node,at,kind)=>{
          const c=node.context, ts=c.getOutputTimestamp?.();
          const physical=ts?.performanceTime>0?ts.performanceTime+(at-ts.contextTime)*1000:
            performance.now()+(at-c.currentTime+(c.baseLatency||0)+(c.outputLatency||0))*1000;
          data.events.push({node,kind,physical:performance.timeOrigin+physical});
        };
        const oscillator=OscillatorNode.prototype.start, sample=AudioBufferSourceNode.prototype.start;
        OscillatorNode.prototype.start=function(at,...args){watch(this,at,'keyboard');return oscillator.call(this,at,...args)};
        AudioBufferSourceNode.prototype.start=function(at,...args){
          watch(this,at,this.buffer.duration>1?'speech':'click');return sample.call(this,at,...args)
        };
      });
      const page=await context.newPage();endpoints.set(id,page);
      page.on('pageerror',e=>errors.push(e.message));
      await page.goto(url);await page.locator('#utSplash').waitFor({state:'hidden'});
      await page.locator('[data-screen=basics]').click();
      await page.locator('[data-b=all]').click();
      return page;
    };
    const [main,guest]=await Promise.all([initialize(context,'main'),initialize(second,'follower')]);
    const sync=(p,name)=>p.locator('[data-sync='+name+']');
    const b=(p,name)=>p.locator('[data-b='+name+']');
    async function status(p,value){
      try{await p.waitForFunction(value=>document.querySelector('[data-sync=status]').textContent===value,value,{timeout:9000})}
      catch{throw Error('Expected '+value+', got '+await sync(p,'status').textContent()+' / '+await sync(p,'detail').textContent()+', page errors '+errors.join(', '))}
    }
    const dialog=p=>p.getByRole('dialog',{name:'端末間同期（試験運用）'});
    const open=p=>p.locator('[data-sync-open]:visible').click();
    const close=p=>dialog(p).getByRole('button',{name:'閉じる',exact:true}).click();
    async function pair(){
      paired=false;handshakes.length=0;delivery=true;
      await open(main);await sync(main,'main').click();
      await main.waitForFunction(()=>document.querySelector('[data-sync=output]').value.startsWith('UT1.'));
      const offer=await sync(main,'output').inputValue();
      await open(guest);await sync(guest,'follower').click();
      await sync(guest,'input').fill('invalid');
      await sync(guest,'accept').click();
      await guest.getByText('接続コードを確認してください。',{exact:true}).waitFor();
      await sync(guest,'input').fill(offer);await sync(guest,'accept').click();
      await guest.waitForFunction(()=>document.querySelector('[data-sync=output]').value.startsWith('UT1.'));
      const answer=await sync(guest,'output').inputValue();
      await sync(main,'input').fill(answer);await sync(main,'accept').click();
      await status(main,'接続承認待ち');await status(guest,'接続承認待ち');
      assert(await sync(main,'test').isDisabled());
      await sync(main,'approve').click();
      await sync(main,'audio').click();await sync(guest,'audio').click();
      await status(main,'同期完了');await status(guest,'同期完了');
    }
    assert.equal(await main.evaluate(()=>syncAudio.connections.length),0);
    await pair();
    const events=(p,kind)=>p.evaluate(kind=>syncAudio.events.filter(e=>e.kind===kind).map(e=>e.physical),kind);
    const clear=p=>p.evaluate(()=>{syncAudio.events=[]});
    const waitEvents=(p,kind,n)=>p.waitForFunction(([kind,n])=>syncAudio.events.filter(e=>e.kind===kind).length>=n,[kind,n]);
    await sync(main,'test').click();
    await Promise.all([waitEvents(main,'click',4),waitEvents(guest,'click',4)]);
    const clickA=await events(main,'click'),clickB=await events(guest,'click');
    const testDelta=Math.max(...clickA.map((value,i)=>Math.abs(value-clickB[i])));
    assert(testDelta<20,'Scheduled click delta '+testDelta);
    await close(main);await close(guest);
    await b(main,'keyboard').uncheck();
    await b(guest,'syncClick').uncheck();
    await b(guest,'syncVoice').uncheck();
    await b(guest,'master').fill('65');
    await b(main,'jumpMeasure').selectOption('2');
    await status(main,'同期完了');
    await guest.waitForFunction(()=>document.querySelector('[data-b=measure]').textContent==='2');
    assert.equal(await b(guest,'master').inputValue(),'65');
    assert(await b(guest,'play').isDisabled());
    await main.waitForTimeout(2_600);
    await Promise.all([clear(main),clear(guest)]);
    await b(main,'play').click();
    await Promise.all([waitEvents(main,'speech',1),waitEvents(guest,'keyboard',1)]);
    const startA=(await events(main,'keyboard'))[0],startB=(await events(guest,'keyboard'))[0];
    assert(Math.abs(startA-startB)<20);
    assert.equal((await events(guest,'click')).length,0);
    assert.equal((await events(guest,'speech')).length,0);
    assert((await events(main,'click')).length>0);
    const keyboardLevel=p=>p.evaluate(()=>{
      const {node}=syncAudio.events.find(e=>e.kind==='keyboard'), edges=syncAudio.edges;
      return edges.get(edges.get(node)).gain.value;
    });
    assert.equal(await keyboardLevel(main),0);
    assert((await keyboardLevel(guest))>.5);
    const dwell=Number(process.env.UT_SYNC_DWELL)||0;
    if(dwell>0){
      await main.waitForTimeout(dwell*1000);
      await status(main,'再生中');await status(guest,'再生中');
      const [left,right]=await Promise.all([events(main,'keyboard'),events(guest,'keyboard')]);
      const paired=Math.min(left.length,right.length);
      assert(paired>1&&Math.abs(left.length-right.length)<=2,'The score diverged during continuous playback');
      const longest=Math.max(...left.slice(0,paired).map((at,i)=>Math.abs(at-right[i])));
      assert(longest<30,'Continuous playback timestamp delta '+longest+' ms');
      console.log('PASS '+dwell+' seconds of continuous browser playback, max estimated delta '+longest.toFixed(2)+' ms');
    }
    await b(main,'pdfTempo').fill('120');await b(main,'pdfTempo').press('Tab');
    await guest.waitForFunction(()=>document.querySelector('[data-b=metadata]').textContent.includes('= 120'));
    await b(main,'play').click();await status(main,'同期完了');await status(guest,'同期完了');
    await b(main,'nextCat').click();
    await guest.waitForFunction(()=>document.querySelector('[data-b=measure]').textContent==='49');
    await b(guest,'pdf').click();await b(guest,'pdfFollow').check();
    await guest.locator('[data-b=pdfViewport][data-page="9"]').waitFor();
    await b(guest,'pdfDialog').getByRole('button',{name:'閉じる',exact:true}).click();
    await b(main,'soloMeter').selectOption('3');
    await b(main,'soloToggle').click();
    await guest.waitForFunction(()=>document.querySelector('[data-b=soloToggle]').getAttribute('aria-pressed')==='true');
    assert.equal(await b(guest,'soloMeter').inputValue(),'3');
    await b(main,'soloToggle').click();await status(main,'同期完了');await status(guest,'同期完了');
    await b(main,'play').click();await status(main,'再生中');await status(guest,'再生中');
    await guest.locator('[data-sync-stop]:visible').click();
    await status(main,'切断');await status(guest,'切断');
    await pair();
    await Promise.all([clear(main),clear(guest)]);
    await close(main);await close(guest);
    assert.equal((await events(guest,'keyboard')).length,0,'Reconnection started audio');
    await b(main,'play').click();
    await status(main,'再生中');await status(guest,'再生中');
    if(native)await guest.locator('[data-sync-stop]:visible').click();
    else delivery=false;
    await status(main,'切断');await status(guest,'切断');
    assert(await b(main,'play').isEnabled());assert(await b(guest,'play').isEnabled());
    assert.deepEqual(errors,[]);
    console.log('PASS two browser contexts, approval, clock reservation, split audio, pause/resume and safe stop. Click '+testDelta.toFixed(2)+' ms, keyboard '+Math.abs(startA-startB).toFixed(2)+' ms (browser estimates, '+(native?'native WebRTC':'simulated data link')+')');
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
