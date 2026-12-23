const assert=require('node:assert/strict');
const fs=require('node:fs');
const {deflateSync}=require('node:zlib');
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

async function signalTest(){
  const {readSignal,signalLink}=await import('../learning/sync-links.mjs');
  const root='https://example.test/intonation-practice/';
  const encode=data=>'UT1.'+Buffer.from(JSON.stringify(data)).toString('base64url');
  const data={v:1,id:'d'.repeat(32),type:'offer',at:Date.now(),sdp:'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=candidate:1 1 udp 1 127.0.0.1 9 typ host\r\n'};
  const code=encode(data), {url}=await signalLink(code,'offer',root+'index.html?_refresh=2');
  assert.equal((await readSignal(url,root)).code,code);
  assert.equal((await readSignal(code,root,'offer')).id,data.id);
  assert.equal((await readSignal(root+'#ut-sync=offer.r'+code.slice(4),root)).code,code);
  const bad=[
    [url,'answer'],
    [url.replace('example.test','elsewhere.test')],
    [url.replace('/intonation-practice/','/outside/')],
    [root+'#ut-sync=offer.r'+encode({...data,at:Date.now()-601_000}).slice(4)],
    [root+'#ut-sync=offer.r'+encode({...data,sdp:data.sdp+'a=candidate:1 1 udp 1 192.0.2.1 9 typ invalid\r\n'}).slice(4)],
    [root+'#ut-sync=offer.z'+deflateSync(Buffer.alloc(12_001)).toString('base64url')],
    [root+'#ut-sync=offer.r'+'A'.repeat(13_000)]
  ];
  for(const [value,type] of bad)await assert.rejects(readSignal(value,root,type));
  assert.equal(new URL(url).search,'');
  console.log('PASS raw/compressed links, legacy compatibility, expiry, origin/path/role/ICE validation and bounded decompression');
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
  const group=[];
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
    const {readSignal,signalLink}=await import('../learning/sync-links.mjs');
    const base='https://example.test/intonation-practice/';
    const offer=await main.offer(), offerUrl=(await signalLink(offer,'offer',base)).url;
    const answer=await guest.answer((await readSignal(offerUrl,base)).code);
    const answerUrl=(await signalLink(answer,'answer',base)).url;
    assert(offerUrl.length<offer.length&&answerUrl.length<answer.length);
    await main.accept((await readSignal(answerUrl,base)).code);
    await until(()=>states.get('main')==='approval');
    assert(!main.ready()&&!guest.ready());main.approve();main.audioReady();guest.audioReady();
    await until(()=>main.ready()&&guest.ready());
    assert(main.control({kind:'test'},true));
    await until(()=>accepted===1&&commits===2);
    const rtt=guest.clock.rtt;
    main.close();await until(()=>states.get('follower')==='closed');
    console.log('PASS native WebRTC with compressed offer/answer links ('+offerUrl.length+'/'+answerUrl.length+' URL characters), min RTT '+rtt.toFixed(2)+' ms');
    const acknowledged=new Set(), committed=new Set();
    const pairs=Array.from({length:3},(_,i)=>{
      const hub=createPeerSession({role:'main',revision:'fixture',onAck:()=>acknowledged.add(i),
        onState:state=>{if(state==='approval'){hub.audioReady();hub.approve()}}});
      const limb=createPeerSession({role:'follower',revision:'fixture',onControl:()=>true,onCommit:()=>committed.add(i)});
      group.push(hub,limb);
      return {hub,limb};
    });
    for(const {hub,limb} of pairs){
      await hub.accept(await limb.answer(await hub.offer()));
      limb.audioReady();
    }
    await until(()=>group.every(peer=>peer.ready()));
    for(const {hub} of pairs)assert(hub.control({kind:'test'},true));
    await until(()=>acknowledged.size===3);
    assert.equal(committed.size,0);
    for(const {hub} of pairs)assert(hub.commit());
    await until(()=>committed.size===3);
    console.log('PASS native WebRTC: three simultaneous guests, all acknowledgements before committing');
  }finally{[main,guest,...group].forEach(peer=>peer.close());delete globalThis.RTCPeerConnection}
}

(async()=>{
  await clockTest();
  await signalTest();
  if(process.env.UT_SYNC_RTC_MODULE)await loopbackTest(process.env.UT_SYNC_RTC_MODULE);
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox']});
  try{
    const context=await browser.newContext({viewport:{width:1024,height:900}});
    const second=await browser.newContext({viewport:{width:390,height:844}});
    for(const client of [context,second])await client.grantPermissions(['clipboard-read','clipboard-write'],{origin:new URL(url).origin});
    const errors=[], registered=new Map();
    const native=process.env.UT_SYNC_NATIVE==='1';
    const diagnostics=process.env.UT_SYNC_DIAGNOSTICS==='1';
    const fixedLatency=process.env.UT_SYNC_FIXED_LATENCY==='1';
    if(fixedLatency)console.log('Simulated stable output latency (10 ms), no hardware timestamp');
    let forceCheck=diagnostics,forceCaution=false;
    const pings=new Map();
    let delivery=true, skipAckFrom=null;
    const initialize=async context=>{
      async function deliver(target,action,data){
        const endpoint=registered.get(target);
        if(endpoint)await endpoint.evaluate(({target,action,data})=>window.testPeers.get(target)?.[action](data),
          {target,action,data});
      }
      await context.exposeBinding('testPeerRelay',async ({page},action,{from,target,data})=>{
        if(action==='register')registered.set(from,page);
        if(action==='connect'){
          await Promise.all([deliver(from,'attach',target),deliver(target,'attach',from)]);
          await deliver(from,'open');await deliver(target,'open');
        }
        if(action==='message'&&data.includes('"type":"ping"'))pings.set(page,(pings.get(page)||0)+1);
        if(action==='message'&&(forceCheck||forceCaution)){
          const packet=JSON.parse(data);
          if(packet.type==='ready'&&['ok','caution'].includes(packet.quality))
            data=JSON.stringify({...packet,quality:forceCheck?'check':'caution'});
        }
        if(action==='message'&&delivery&&!(page===skipAckFrom&&JSON.parse(data).type==='ack'))
          await deliver(target,'receive',data);
        if(action==='close'&&delivery)await deliver(target,'drop');
      });
      if(!native)await context.addInitScript(()=>{
        window.testPeers=new Map();
        const fakeSdp='v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=candidate:1 1 udp 1 127.0.0.1 9 typ host\r\n';
        window.RTCPeerConnection=class {
          connectionState='new';
          iceGatheringState='complete';
          buffered=[];
          constructor({iceServers}){
            this.mode=iceServers.length;
            this.servers=iceServers;
            this.id=crypto.randomUUID();window.testPeers.set(this.id,this);
          }
          call(action,data){return window.testPeerRelay(action,{from:this.id,target:this.target,data})}
          createDataChannel(){
            return this.channel={readyState:'connecting',label:'ultra-tune-control',ordered:true,bufferedAmount:0,
              send:data=>this.call('message',data).catch(()=>{}),
              close:()=>{this.channel.readyState='closed';this.call('close').catch(()=>{})}};
          }
          async getStats(){
            return new Map([
              ['t',{type:'transport',selectedCandidatePairId:'p'}],
              ['p',{type:'candidate-pair',localCandidateId:'l',remoteCandidateId:'r'}],
              ['l',{candidateType:'host'}],['r',{candidateType:'host'}]
            ]);
          }
          async description(type){
            await this.call('register');
            const candidates=this.mode?'a=candidate:2 1 udp 42 192.0.2.1 35720 typ srflx raddr 0.0.0.0 rport 0\r\n':'';
            return {type,sdp:fakeSdp+candidates+'a=mock-peer:'+this.id+'\r\n'};
          }
          createOffer(){return this.description('offer')}
          createAnswer(){return this.description('answer')}
          async setLocalDescription(value){this.localDescription=value}
          async setRemoteDescription(value){
            this.target=value.sdp.match(/^a=mock-peer:([^\r\n]+)/m)[1];
            if(value.type==='answer')await this.call('connect');
          }
          attach(other){
            this.target=other;
            if(!this.channel)this.ondatachannel({channel:this.createDataChannel()});
            this.connectionState='connected';
          }
          open(){
            this.channel.readyState='open';this.channel.onopen();this.onconnectionstatechange();
            for(const message of this.buffered)this.receive(message);
            this.buffered=[];
          }
          receive(data){
            if(this.channel?.readyState!=='open'){this.buffered.push(data);return}
            this.channel.onmessage({data});
          }
          drop(){if(this.connectionState==='closed')return;this.connectionState='closed';this.channel.onclose()}
          close(){this.connectionState='closed'}
        };
      });
      await context.addInitScript(()=>{
        navigator.mediaDevices.getUserMedia=async constraints=>{
          if(constraints.audio!==false){window.micRequested=true;throw Error('Camera requested audio')}
          if(!window.qrTestFrame)throw new DOMException('Camera denied for test','NotAllowedError');
          const canvas=document.createElement('canvas');
          const image=new Image();image.src=window.qrTestFrame;await image.decode();
          canvas.width=canvas.height=740;
          const draw=canvas.getContext('2d');draw.fillStyle='white';draw.fillRect(0,0,740,740);
          draw.imageSmoothingEnabled=false;draw.drawImage(image,45,45,650,650);
          const stream=canvas.captureStream(12);
          const timer=setInterval(()=>draw.drawImage(image,45,45,650,650),75);
          const track=stream.getVideoTracks()[0],orig=track.stop.bind(track);
          track.stop=()=>{clearInterval(timer);orig()};
          window.qrTestTrack=track;
          return stream;
        };
      });
      // Headless audio may change buffering under load. Exercise the stable
      // latency fallback separately from native timestamps and devicechange.
      if(fixedLatency)await context.addInitScript(()=>{
        Object.defineProperties(AudioContext.prototype,{
          getOutputTimestamp:{value:undefined},
          baseLatency:{get:()=>.010},
          outputLatency:{get:()=>0}
        });
      });
      await context.addInitScript(()=>{
        window.syncAudio={events:[],connections:[],edges:new WeakMap()};
        const data=window.syncAudio, Base=window.RTCPeerConnection;
        window.RTCPeerConnection=class extends Base{
          constructor(options){super(options);data.connections.push(this)}
        };
        const Context=window.AudioContext;
        window.AudioContext=class extends Context{
          constructor(...args){super(...args);data.context=this}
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
      const page=await context.newPage();
      page.on('pageerror',e=>errors.push(e.message));
      await page.goto(url);await page.locator('#utSplash').waitFor({state:'hidden'});
      await page.locator('[data-screen=basics]').click();
      await page.locator('[data-b=all]').click();
      return page;
    };
    const [main,guest]=await Promise.all([initialize(context),initialize(second)]);
    // Load the two later participants before starting the timed audio test.
    const third=await browser.newContext({viewport:{width:430,height:844}});
    const fourth=await browser.newContext({viewport:{width:768,height:900}});
    const guest2=!diagnostics&&await initialize(third),guest3=!diagnostics&&await initialize(fourth);
    const sync=(p,name)=>p.locator('[data-sync='+name+']');
    const b=(p,name)=>p.locator('[data-b='+name+']');
    async function status(p,value){
      try{await p.waitForFunction(value=>document.querySelector('[data-sync=status]').textContent===value,value,{timeout:9000})}
      catch{throw Error('Expected '+value+', got '+await sync(p,'status').textContent()+' / '+await sync(p,'detail').textContent()+', page errors '+errors.join(', '))}
    }
    const dialog=p=>p.getByRole('dialog',{name:'端末間同期（試験運用）'});
    const open=p=>p.locator('[data-sync-open]:visible').click();
    const close=p=>dialog(p).getByRole('button',{name:'閉じる',exact:true}).click();
    const trigger=p=>p.locator('[data-b=practice] .basics-actions > [data-sync-open]').first();
    async function returned(p,count,observeCaution=false){
      try{
        await sync(p,'progress').getByText('同期準備完了',{exact:false}).waitFor({timeout:9000});
        assert(await dialog(p).isVisible());
        assert(!await p.evaluate(()=>window.micRequested));
        if(observeCaution){
          // A new clock sample may cancel the 1.6 s auto-close countdown.
          // Follow the observed result, including a warning during that interval.
          await p.waitForFunction(()=>!document.querySelector('.basics-sync').open||
            !document.querySelector('[data-sync=return]').hidden,null,{timeout:10000});
          if(await sync(p,'return').isVisible()){
            assert.match(await trigger(p).textContent(),/注意/);
            assert.match(await sync(p,'progress').textContent(),/同期準備完了/);
            await sync(p,'return').click();
            console.log('PASS confirmed caution after join, '+count+' devices');
          }else console.log('PASS automatic return after join, '+count+' devices');
        }
        await p.locator('.basics-sync').waitFor({state:'hidden',timeout:10000});
        assert((await trigger(p).textContent()).includes(count+'台'));
        assert(await b(p,'practice').isVisible());
        assert(await trigger(p).evaluate(el=>{
          const box=el.getBoundingClientRect();
          return box.left>=0&&box.right<=innerWidth+1&&el.scrollWidth<=el.clientWidth+1;
        }),'The sync button must fit the practice screen');
      }catch(error){
        for(const page of new Set([p,main,guest]))console.error('Group:',await trigger(page).textContent(),await sync(page,'result').textContent(),await sync(page,'quality').textContent());
        throw Error(error.message+' / '+await p.locator('.basics-sync').innerText({timeout:1500}));
      }
    }
    async function waitValue(page,name){
      await page.waitForFunction(name=>Boolean(document.querySelector('[data-sync='+name+']')?.value),name);
      return sync(page,name).inputValue();
    }
    async function pairByLink(){
      delivery=true;
      await open(main);
      assert.equal(await sync(main,'mode').inputValue(),'auto');
      await sync(main,'main').click();
      const offerLink=await waitValue(main,'linkField');
      const offer=await waitValue(main,'output');
      if(!native)assert(Buffer.from(offer.slice(4),'base64url').toString().includes(' typ srflx'));
      assert.equal(await sync(main,'clock').textContent(),'');
      assert.equal(await sync(main,'steps').locator('[aria-current]').textContent(),'情報交換');
      await sync(main,'copyLink').click();
      assert.equal(await main.evaluate(()=>navigator.clipboard.readText()),offerLink);
      const canvas=sync(main,'qr').locator('canvas');
      await canvas.waitFor();
      const invalidPage=await second.newPage();
      await invalidPage.goto(url+'#ut-sync=offer.zAA');
      await sync(invalidPage,'detail').getByText('接続リンクを確認してください。',{exact:false}).waitFor();
      assert.equal(await invalidPage.evaluate(()=>syncAudio.connections.length),0);
      await invalidPage.close();
      await guest.goto(url+'?fresh'); // Exercise a new document when the invitation opens.
      await guest.goto(offerLink);await sync(guest,'join').waitFor();
      assert.equal(new URL(guest.url()).hash,'');
      assert.equal(await guest.evaluate(()=>syncAudio.connections.length),0);
      assert.equal(await guest.evaluate(()=>syncAudio.events.length),0);
      assert.equal(await sync(guest,'mode').inputValue(),'auto');
      await sync(guest,'join').click();
      const answerLink=await waitValue(guest,'linkField');
      await sync(guest,'copyLink').click();
      assert.equal(await guest.evaluate(()=>navigator.clipboard.readText()),answerLink);
      const answerCanvas=sync(guest,'qr').locator('canvas');
      await answerCanvas.waitFor();
      const artifact=process.env.UT_SYNC_QR_DIR;
      if(artifact){
        for(const [page,qr,name,link] of [[main,canvas,'offer',offerLink],[guest,answerCanvas,'answer',answerLink]]){
          const png=await qr.evaluate(el=>el.toDataURL().split(',')[1]);
          fs.writeFileSync(artifact+'/'+name+'.png',Buffer.from(png,'base64'));
          fs.writeFileSync(artifact+'/'+name+'.txt',link);
        }
      }
      for(const [page,qr,width] of [[main,canvas,320],[guest,answerCanvas,390],[guest,answerCanvas,768],[main,canvas,1024]]){
        await page.setViewportSize({width,height:844});
        const box=await qr.boundingBox();
        assert(box.width>=235&&box.x>=0&&box.x+box.width<=width);
      }
      assert(await main.evaluate(async ({offerLink,offer})=>{
        const {readSignal}=await import('./learning/sync-links.mjs');
        return (await readSignal(offerLink,location.href)).code===offer;
      },{offerLink,offer}));
      const wrongBrowser=await second.newPage();
      await wrongBrowser.goto(answerLink);
      await sync(wrongBrowser,'handoffText').getByText('元の画面に応答を渡せませんでした。',{exact:false}).waitFor();
      await wrongBrowser.close();
      const returned=await context.newPage();
      await returned.goto(answerLink);
      await sync(returned,'handoffText').getByText('応答を渡しました。元のタブに戻って接続を承認してください。',{exact:true}).waitFor();
      assert.equal(new URL(returned.url()).hash,'');
      await returned.close();
      await status(main,'接続承認待ち');await status(guest,'接続承認待ち');
      await sync(main,'devices').getByText('サブ端末 1台 接続済み',{exact:false}).waitFor();
      assert(await sync(guest,'audio').isHidden());
      await sync(main,'approve').click();
      await status(main,'同期完了');await status(guest,'同期完了');
      await sync(main,'progress').getByText('練習を開始できます',{exact:false}).waitFor();
      assert.equal(await sync(main,'steps').locator('[data-status="完了"]').count(),4);
      await sync(main,'measure').click();
      await status(main,'時間差を測定中');await status(guest,'時間差を測定中');
      assert(await sync(main,'test').isDisabled());
      await status(main,'同期完了');await status(guest,'同期完了');
      console.log('PASS QR/link routing, one-tap follower audio, same-browser answer handoff, fallback and four viewport widths');
    }
    async function pair(){
      delivery=true;
      for(const p of [main,guest]){
        await open(p);
        await sync(p,'network').locator('summary').first().click();
        await sync(p,'mode').selectOption('direct');
      }
      await sync(main,'main').click();
      await main.waitForFunction(()=>document.querySelector('[data-sync=output]').value.startsWith('UT1.'));
      const offer=await sync(main,'output').inputValue();
      await sync(guest,'follower').click();
      await sync(guest,'input').fill('invalid');
      await sync(guest,'accept').click();
      await guest.getByText('接続コードを確認してください。',{exact:false}).waitFor();
      assert(await sync(guest,'retry').isVisible());
      await sync(guest,'input').fill(offer);await sync(guest,'retry').click();
      await guest.waitForFunction(()=>document.querySelector('[data-sync=output]').value.startsWith('UT1.'));
      const answer=await sync(guest,'output').inputValue();
      if(!native)for(const p of [main,guest])assert.deepEqual(await p.evaluate(()=>syncAudio.connections.at(-1).servers),[]);
      await sync(main,'exchange').locator('summary').click();
      await sync(main,'input').fill(answer);await sync(main,'accept').click();
      await status(main,'接続承認待ち');await status(guest,'接続承認待ち');
      assert(await sync(main,'test').isDisabled());
      await sync(main,'approve').click();
      await sync(guest,'audio').click();
      await status(main,'同期完了');await status(guest,'同期完了');
    }
    assert.equal(await main.evaluate(()=>syncAudio.connections.length),0);
    if(!native){
      for(const p of [main,guest]){
        await open(p);
        assert(await sync(p,'mode').isHidden());
        assert.equal(await sync(p,'mode').inputValue(),'auto');
        assert.equal(await p.evaluate(()=>syncAudio.connections.length),0);
      }
      await sync(main,'main').click();
      await sync(guest,'follower').click();
      await setFrame(guest,await qrImage(main));
      await sync(guest,'scan').click();
      await setFrame(main,await qrImage(guest));
      await sync(main,'scan').click();
      if(diagnostics){
        for(const p of [main,guest]){
          await status(p,'同期精度不足（練習は保留）');
          assert(await b(p,'play').isDisabled());
          assert.equal(await sync(p,'steps').locator('[aria-current]').textContent(),'時間差の測定・補正');
        }
        for(const p of [main,guest]){
          assert.equal(await sync(p,'steps').locator('li').count(),4);
          assert(await sync(p,'return').isHidden());
          assert(await sync(p,'measure').isEnabled());
          assert(!await p.evaluate(()=>window.micRequested));
          await sync(p,'measure').click();
          for(const q of [main,guest])await status(q,'時間差を測定中');
          for(const q of [main,guest])await status(q,'同期精度不足（練習は保留）');
        }
        assert(await sync(guest,'test').isEnabled());
        await guest.waitForTimeout(1100);
        await sync(guest,'test').click();
        for(const p of [main,guest]){
          await p.waitForFunction(()=>syncAudio.events.filter(e=>e.kind==='click').length===4);
          assert(await b(p,'play').isDisabled());
        }
        assert(await dialog(main).isVisible()&&await dialog(guest).isVisible());
        forceCheck=false;forceCaution=true;
        await status(main,'同期完了');await status(guest,'同期完了');
        await main.waitForTimeout(2000);
        for(const page of [main,guest]){
          assert(await dialog(page).isVisible()&&(await trigger(page).textContent()).includes('注意'));
        }
        for(const p of [main,guest]){
          await sync(p,'return').waitFor();
          assert.match(await sync(p,'progress').textContent(),/同期準備完了.*練習を開始できます/);
          assert.match(await sync(p,'quality').textContent(),/発音がずれる/);
          assert.equal(await p.evaluate(()=>syncAudio.connections.length),1);
          assert(!await p.evaluate(()=>window.micRequested));
          assert(await sync(p,'measure').isEnabled()&&await sync(p,'test').isEnabled());
          assert(await sync(p,'calibrate').isHidden());
          if(process.env.UT_SYNC_SCREEN)await p.screenshot({path:'../attention198-'+p.viewportSize().width+'.png'});
          await sync(p,'return').click();
          assert(await dialog(p).isHidden()&&(await trigger(p).textContent()).includes('注意'));
        }
        const count=pings.get(guest);
        await b(main,'play').click();
        for(const p of [main,guest])await status(p,'再生中');
        await main.waitForTimeout(1400);
        assert(pings.get(guest)>count);
        await b(main,'play').click();
        for(const p of [main,guest]){await status(p,'同期完了');await open(p)}
        forceCaution=false;
        await main.waitForTimeout(2500);
        for(const p of [main,guest])assert(await dialog(p).isVisible());
        await sync(main,'advanced').locator('summary').click();
        console.log('PASS check-only reservation before admission, practice blocked, automatic recovery');
        await sync(main,'calibrate').click();
        await sync(main,'result').getByText('マイクを利用できません。',{exact:false}).waitFor();
        assert(await sync(main,'clearAuto').isHidden());
        await main.waitForTimeout(1800);
        assert(await dialog(main).isVisible()&&await dialog(guest).isVisible());
        // Inject two identifiable sweeps into a local MediaStream, including
        // 24 ms simulated lag in the first round. No physical microphone.
        await main.evaluate(async()=>{
          const {sweep}=await import('./basics/output-timing.mjs?v=199');
          const ctx=syncAudio.context,destination=ctx.createMediaStreamDestination();
          const source=ctx.createConstantSource();source.offset.value=.00001;source.connect(destination);source.start();
          window.fixtureTrack=destination.stream.getAudioTracks()[0];
          navigator.mediaDevices.getUserMedia=async options=>{
            if(options.audio.echoCancellation!==false)throw Error();
            return destination.stream;
          };

          const start=AudioBufferSourceNode.prototype.start;
          AudioBufferSourceNode.prototype.start=function(at,...args){
            if(Math.abs(this.buffer.duration-.024)<.0001){
              this.connect(destination);
              const other=ctx.createBufferSource(),samples=sweep(ctx.sampleRate,true);
              other.buffer=ctx.createBuffer(1,samples.length,ctx.sampleRate);
              other.buffer.copyToChannel(samples,0);other.connect(destination);
              const shifted=/補正して|仮補正後/.test(document.querySelector('[data-sync=result]').textContent);
              start.call(other,at+.25+(shifted?0:.024));
            }
            return start.call(this,at,...args);
          };
        });
        await sync(main,'calibrate').click();
        await main.waitForTimeout(2350);
        for(const p of [main,guest]){
          assert(await dialog(p).isVisible());
          await status(p,'実音を測定中');
          assert.equal(await sync(p,'steps').locator('[data-status="完了"]').count(),4);
          assert(await sync(p,'measure').isHidden());
        }
        await main.waitForFunction(()=>document.querySelector('[data-sync=calibrate]').textContent!=='測定を中止');
        const result=await sync(main,'result').textContent();
        assert.match(result,/ホストに .24 ms を適用/);
        assert.equal(await main.evaluate(()=>fixtureTrack.readyState),'ended');
        const probes=await guest.evaluate(()=>syncAudio.events.filter(e=>Math.abs(e.node.buffer?.duration-.024)<.0001).length);
        assert([8,12,16].includes(probes));
        assert(!await main.evaluate(()=>localStorage.getItem('ut-basics-output-delay')));
        await main.waitForTimeout(2000);
        for(const p of [main,guest])assert(await dialog(p).isVisible());
        await sync(guest,'measure').click();
        for(const p of [main,guest])await status(p,'時間差を測定中');
        for(const p of [main,guest])await status(p,'同期完了');
        await close(main);await open(main);
        assert.equal(await sync(main,'result').textContent(),result);
        await main.evaluate(()=>navigator.mediaDevices.dispatchEvent(new Event('devicechange')));
        assert.match(await sync(main,'result').textContent(),/変わりました/);
        for(const p of [main,guest]){
          if(!await sync(p,'delay').isVisible())await sync(p,'advanced').locator('summary').click();
          await sync(p,'delay').fill('8');await sync(p,'delay').press('Tab');
          await sync(p,'return').click();await open(p);
          assert.equal(await sync(p,'delay').inputValue(),'8');
          assert.equal(await p.evaluate(()=>localStorage.getItem('ut-basics-output-delay')),'8');
        }
        assert.deepEqual(errors,[]);
        console.log('PASS microphone denial, synthetic MediaStream, worklet, two rounds, release and route reset',result);
        return;
      }
      await Promise.all([returned(main,2),returned(guest,2)]);
      const before=pings.get(guest);
      await Promise.all([open(main),open(guest)]);
      await main.waitForTimeout(2000);
      assert(pings.get(guest)>before+1,'Clock sampling must continue');
      for(const p of [main,guest]){
        assert(await dialog(p).isVisible());
        await status(p,'同期完了');
        assert(await sync(p,'approve').isHidden());
        assert.deepEqual(await p.evaluate(()=>syncAudio.connections[0].servers),[{urls:'stun:stun.cloudflare.com:3478'}]);
        await sync(p,'routes').locator('summary').click();
        assert.match(await sync(p,'route').innerText(),/直接通信（端末候補）.*\n.*端末・STUN/);
      }
      await sync(main,'close').click();
      await status(guest,'切断');
      // Closed ICE transports need a fresh offer. Retry must preserve roles.
      await sync(main,'main').click();await waitValue(main,'output');
      await sync(guest,'retry').click();
      for(const p of [main,guest]){
        const fail=()=>p.evaluate(()=>{
          const pc=syncAudio.connections.at(-1);
          pc.iceConnectionState='failed';pc.oniceconnectionstatechange();
        });
        await fail();
        await status(p,'接続できませんでした');
        assert.match(await sync(p,'detail').textContent(),/新しいQR/);
        await sync(p,'retry').click();
        await status(p,'接続中');
        if(p===main)await waitValue(p,'output');
        else assert(await sync(p,'scan').isVisible());
        await sync(p,'close').click();
      }
      console.log('PASS failed ICE retry for both roles with fresh connection information');
      assert((await trigger(guest).textContent()).includes('切断'));
      await close(main);
      await close(guest);
      console.log('PASS default QR pair, scan approval, automatic audio and selected route distinct from candidates');
    }
    await pairByLink();
    const events=(p,kind)=>p.evaluate(kind=>syncAudio.events.filter(e=>e.kind===kind).map(e=>e.physical),kind);
    const clear=p=>p.evaluate(()=>{syncAudio.events=[]});
    const waitEvents=(p,kind,n)=>p.waitForFunction(([kind,n])=>syncAudio.events.filter(e=>e.kind===kind).length>=n,[kind,n]);
    await sync(main,'test').click();
    await Promise.all([waitEvents(main,'click',4),waitEvents(guest,'click',4)]);
    const clickA=await events(main,'click'),clickB=await events(guest,'click');
    const testDelta=Math.max(...clickA.map((value,i)=>Math.abs(value-clickB[i])));
    assert(testDelta<20,'Scheduled click delta '+testDelta);
    await status(main,'同期完了');await status(guest,'同期完了');
    await sync(main,'progress').getByText('同期準備完了',{exact:false}).waitFor();
    const guestReturn=returned(guest,2);
    await sync(main,'invite').click();
    await waitValue(main,'linkField');
    await guestReturn;await main.waitForTimeout(600);
    assert(await dialog(main).isVisible()&&await sync(main,'cancel').isVisible());
    await sync(main,'cancel').click();
    await main.waitForTimeout(1850);
    assert(await dialog(main).isVisible());
    await close(main);
    console.log('PASS new invitation supersedes the previous automatic return, cancellation keeps the dialog open');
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
    assert(Math.abs(startA-startB)<20,'Estimated keyboard onset delta '+Math.abs(startA-startB)+' ms');
    assert.equal((await events(guest,'click')).length,0);
    assert.equal((await events(guest,'speech')).length,0);
    assert((await events(main,'click')).length>0);
    await main.locator('#basicsClickColor').selectOption('wood');
    await main.waitForFunction(()=>syncAudio.events.some(e=>e.kind==='click'&&e.node.buffer.duration>.05));
    assert.equal(await guest.locator('#basicsClickColor').inputValue(),'electronic');
    await status(main,'再生中');await status(guest,'再生中');
    console.log('PASS local click sound change during synchronized playback');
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
    // Display is local. Turning it on must not trigger a transport command.
    async function compareArms(a,b){
      const sample=p=>p.evaluate(()=>Number(document.querySelector('[data-b=swing] [data-arm]')
        .getAttribute('transform').slice(7).split(' ')[0]));
      const deltas=[];
      for(let i=0;i<12;i++){
        const [x,y]=await Promise.all([sample(a),sample(b)]);
        deltas.push(Math.abs(x-y));
        await a.waitForTimeout(50);
      }
      const median=deltas.sort((x,y)=>x-y)[6];
      assert(median<12,'Opposite or delayed swings '+median);
      console.log('PASS shared arm phase, median difference '+median.toFixed(1)+' degrees');
    }
    await b(main,'pendulum').click();
    await b(guest,'pendulum').click();
    await b(main,'soloMeter').selectOption('3');
    await b(main,'soloToggle').click();
    await guest.waitForFunction(()=>document.querySelector('[data-b=soloToggle]').getAttribute('aria-pressed')==='true');
    assert.equal(await b(guest,'soloMeter').inputValue(),'3');
    await guest.waitForFunction(()=>Number(document.querySelector('[data-b=soloBeat]').textContent)>0);
    await compareArms(main,guest);
    await b(main,'soloToggle').click();await status(main,'同期完了');await status(guest,'同期完了');
    await Promise.all([clear(main),clear(guest)]);
    await b(main,'play').click();await status(main,'再生中');await status(guest,'再生中');
    // Start the late-join observation after the original count-in has finished.
    await Promise.all([waitEvents(main,'speech',1),waitEvents(guest,'keyboard',1)]);
    async function qrImage(page){
      const qr=sync(page,'qr').locator('canvas');
      await qr.waitFor();
      await page.waitForFunction(()=>{
        const canvas=document.querySelector('[data-sync=qr] canvas');
        if(!canvas)return false;
        const box=canvas.getBoundingClientRect(),panel=canvas.closest('dialog').getBoundingClientRect();
        return box.top>=panel.top&&box.bottom<=panel.bottom;
      });
      return qr.evaluate(canvas=>canvas.toDataURL());
    }
    async function setFrame(page,frame){
      await page.evaluate(value=>{window.qrTestFrame=value},frame);
    }
    async function inviteDuringPlayback(client,label){
      await open(main);await status(main,'再生中');
      await sync(main,'invite').click();
      const invite=await waitValue(main,'linkField');
      await status(main,'追加端末の準備中');
      const qr=await qrImage(main);
      await sync(main,'invite').click();
      assert(await sync(main,'share').isHidden());
      await sync(main,'invite').click();
      assert.equal(await sync(main,'linkField').inputValue(),invite);
      await open(client);await sync(client,'follower').click();
      if(label==='score'){
        // Camera denied, then a real MediaStream with a generated QR as its frame.
        await sync(client,'scan').click();
        await client.getByText('カメラを利用できません。',{exact:false}).waitFor();
        assert(await sync(client,'input').isVisible());
        await setFrame(client,await client.evaluate(async ()=>{
          const unrelated=await UTLearning.makeQR('https://example.invalid/');
          return unrelated.toDataURL();
        }));
        await sync(client,'scan').click();
        await client.getByText('このQRコードは使えません。',{exact:false}).waitFor();
        assert.equal(await client.evaluate(()=>qrTestTrack.readyState),'live');
        await sync(client,'cancelScan').click();
        assert.equal(await client.evaluate(()=>qrTestTrack.readyState),'ended');
      }
      await setFrame(client,qr);
      await sync(client,'scan').click();
      const answer=await qrImage(client);
      assert.equal(await client.evaluate(()=>qrTestTrack.readyState),'ended');
      await setFrame(main,answer);
      assert(await sync(main,'scan').isVisible(),'Host lost invitation: '+await sync(main,'status').textContent()+' '+await sync(main,'detail').textContent());
      await sync(main,'scan').click();
      await main.waitForFunction(()=>qrTestTrack.readyState==='ended'&&!document.querySelector('[data-sync=camera]').offsetHeight);
      assert.equal(await main.evaluate(()=>qrTestTrack.readyState),'ended');
      await status(main,'再生中');await status(client,'再生中');
      assert.equal((await events(client,'speech')).length,0);
      const count=label==='score'?3:4;
      await Promise.all([returned(main,count,true),returned(client,count,true)]);
      assert((await trigger(guest).textContent()).includes(count+'台'));
    }
    await Promise.all([clear(main),clear(guest)]);
    await inviteDuringPlayback(guest2,'score');
    await waitEvents(guest2,'click',3);
    const matchingDelta=(local,remote)=>Math.max(...remote.map(at=>Math.min(...local.map(host=>Math.abs(host-at)))));
    const scoreDelta=matchingDelta(await events(main,'click'),(await events(guest2,'click')).slice(0,2));
    assert(scoreDelta<30,'Late score click phase '+scoreDelta+' ms');
    assert.equal((await events(main,'speech')).length,0,'Invitation restarted host count-in');
    await status(guest,'再生中');
    await b(main,'play').click();
    await Promise.all([main,guest,guest2].map(page=>status(page,'同期完了')));
    await b(main,'soloToggle').click();
    await Promise.all([main,guest,guest2].map(page=>status(page,'再生中')));
    await inviteDuringPlayback(guest3,'solo');
    await waitEvents(guest3,'click',3);
    const soloDelta=matchingDelta(await events(main,'click'),(await events(guest3,'click')).slice(0,2));
    assert(soloDelta<30,'Late solo click phase '+soloDelta+' ms');
    await b(guest3,'pendulum').click();
    await compareArms(main,guest3);
    await open(main);assert(await sync(main,'invite').isHidden());
    await main.getByText('サブ端末 3台 接続済み',{exact:false}).waitFor();await close(main);
    await guest3.locator('[data-sync-stop]:visible').click();
    await status(guest3,'切断');await status(main,'再生中');await status(guest2,'再生中');
    assert.match(await trigger(main).textContent(),/3台.*離脱/);
    await guest2.locator('[data-sync-stop]:visible').click();
    await status(guest2,'切断');await status(main,'再生中');await status(guest,'再生中');
    await b(main,'soloToggle').click();await status(main,'同期完了');await status(guest,'同期完了');
    console.log('PASS camera QR frames decoded in both directions, permission fallback, cancellation, 4 devices, late score/solo phase, and isolated departures: '+scoreDelta.toFixed(2)+' / '+soloDelta.toFixed(2)+' ms');
    // Suspending a device can change output latency. Test uninterrupted
    // joins first, then require a warning to hold the next setup open.
    await open(guest);
    await guest.evaluate(()=>syncAudio.context.suspend());
    await status(main,'音声の準備が必要です');await status(guest,'音声の準備が必要です');
    await guest.getByText('この端末の音声は未有効化',{exact:false}).waitFor();
    await sync(guest,'audio').click();
    await status(main,'同期完了');await status(guest,'同期完了');
    await close(guest);
    console.log('PASS suspended audio advertised as unready and re-enabled by tap');
    if(native)await guest.locator('[data-sync-stop]:visible').click();
    else{
      await open(main);await status(main,'同期完了');
      await sync(main,'invite').click();
      const invite=await waitValue(main,'linkField');
      await guest2.goto(invite);await sync(guest2,'join').click();
      await sync(main,'exchange').locator('summary').click();
      await sync(main,'input').fill(await waitValue(guest2,'output'));
      await sync(main,'accept').click();await sync(main,'approve').click();
      await status(guest2,'同期完了');
      await guest.evaluate(()=>navigator.mediaDevices.dispatchEvent(new Event('devicechange')));
      await main.waitForTimeout(2000);
      for(const p of [main,guest2]){
        assert(await dialog(p).isVisible());
        assert.match(await trigger(p).textContent(),/注意/);
      }
      console.log('PASS output change on another device prevents automatic closing');
      await Promise.all([clear(main),clear(guest),clear(guest2)]);
      skipAckFrom=guest2;
      await close(main);await b(main,'play').click();
      await status(guest2,'切断');
      for(const page of [main,guest,guest2])assert.equal((await events(page,'keyboard')).length,0);
      skipAckFrom=null;
      console.log('PASS lost group ACK: none of the devices started a partial play command');
    }
    await status(main,'切断');await status(guest,'切断');
    assert(await b(main,'keyboard').isChecked());
    assert(await b(guest,'syncClick').isChecked());
    await pair();
    assert(!await b(main,'keyboard').isChecked());
    assert(!await b(guest,'syncClick').isChecked());
    assert(!await b(guest,'syncVoice').isChecked());
    await Promise.all([clear(main),clear(guest)]);
    await Promise.all([returned(main,2),returned(guest,2)]);
    assert.equal((await events(guest,'keyboard')).length,0,'Reconnection started audio');
    await b(main,'play').click();
    await status(main,'再生中');await status(guest,'再生中');
    if(native)await guest.locator('[data-sync-stop]:visible').click();
    else delivery=false;
    await status(main,'切断');await status(guest,'切断');
    for(const page of [main,guest])assert.match(await trigger(page).textContent(),/切断/);
    assert(await b(main,'play').isEnabled());assert(await b(guest,'play').isEnabled());
    assert.deepEqual(errors,[]);
    console.log('PASS two browser contexts, approval, clock reservation, split audio, pause/resume and safe stop. Click '+testDelta.toFixed(2)+' ms, keyboard '+Math.abs(startA-startB).toFixed(2)+' ms (browser estimates, '+(native?'native WebRTC':'simulated data link')+')');
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
