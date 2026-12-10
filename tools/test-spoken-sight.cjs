const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {featureAvailability}=require('../docs/product.json');
const base=new URL(process.env.UT_TEST_URL||'http://127.0.0.1:3000/');
const dev=new URL(base);
dev.searchParams.set('dev','sight');

(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:[
  '--no-sandbox','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream'
 ]});
 try{
 const context=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true});
 await context.addInitScript(()=>{
  window.measureCount={tap:0,nodes:[],stops:[],tones:[]};
  document.addEventListener('click',()=>{window.measureCount.tap=performance.now()},true);
  const start=AudioBufferSourceNode.prototype.start, stop=AudioBufferSourceNode.prototype.stop;
  const tone=OscillatorNode.prototype.start;
  const scheduled=new WeakMap();
  AudioBufferSourceNode.prototype.start=function(at,offset,length){
   if(this.buffer && this.context instanceof AudioContext && at!==undefined){
    const clip=this.buffer.duration;
    const event={at,offset,length,clip,fromTap:performance.now()-window.measureCount.tap,
     ahead:(at-this.context.currentTime)*1000,rate:this.playbackRate.value,output:this.context.outputLatency??null};
    scheduled.set(this,event);window.measureCount.nodes.push(event);
   }
   return start.apply(this,arguments);
  };
  AudioBufferSourceNode.prototype.stop=function(at){
   const event=scheduled.get(this);
   if(event&&Math.max(this.context.currentTime,at??0)<event.at)event.cancelled=true;
   if(this.buffer?.duration>5)window.measureCount.stops.push(this.buffer.duration);
   return stop.apply(this,arguments);
  };
  OscillatorNode.prototype.start=function(at){
   window.measureCount.tones.push(at);
   return tone.apply(this,arguments);
  };
 });
 const page=await context.newPage(), $=selector=>page.locator(selector);
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 const data=()=>page.evaluate(()=>window.measureCount);
 const clear=()=>page.evaluate(()=>{measureCount.nodes=[];measureCount.stops=[];measureCount.tones=[]});
 const e=id=>$('[data-s='+id+']');
 const open=id=>$('[data-screen='+id+']').click();
 const waitVoice=()=>page.waitForFunction(()=>measureCount.nodes.some(n=>n.clip>5));
 const assertSync=async expected=>{
  const state=await data(), words=state.nodes.filter(n=>n.clip>5);
  assert(words.length>=expected);
  for(const word of words)assert(state.nodes.some(n=>n.clip<=.081&&n.at===word.at),'Count or click did not use the same audio time');
  return words;
 };
 let allowDownload;
 const requestGate=new Promise(resolve=>{allowDownload=resolve});
 let jaRequests=0;
 await page.route('**/audio/count-ja.wav',async route=>{jaRequests++;await requestGate;await route.continue()});
 await page.goto(dev.href);await $('#utSplash').waitFor({state:'hidden'});
 await $('#metroOpen').click();assert.equal(await $('#countVoice').inputValue(),'ja');
 await $('#countVoiceTry').click();
 assert.match(await $('#countVoiceStatus').textContent(),/クリックで試聴/);
 allowDownload();await page.waitForFunction(()=>UTSpokenCount.ready('ja'));
 assert.equal((await data()).nodes.filter(n=>n.clip>5).length,0);
 const cold=(await data()).nodes[0];
 await clear();await $('#countVoiceTry').click();
 const [warm]=await assertSync(4);
 assert.equal(jaRequests,1);
 await $('#countVoiceStop').click();assert((await data()).stops.length>=4);
 await $('#countVoice').selectOption('en');await page.waitForFunction(()=>UTSpokenCount.ready('en'));
 await clear();await $('#countVoiceTry').click();await assertSync(4);
 await $('#countVoice').selectOption('off');await clear();await $('#countVoiceTry').click();
 assert.equal((await data()).nodes.filter(n=>n.clip>5).length,0);
 const off=(await data()).nodes[0];
 await page.reload();await $('#utSplash').waitFor({state:'hidden'});
 await $('#metroOpen').click();assert.equal(await $('#countVoice').inputValue(),'off');
 await $('#countVoice').selectOption('ja');await page.waitForFunction(()=>UTSpokenCount.ready('ja'));
 await $('#metroClose').click();

 await open('basics');await $('[data-b=all]').click();await clear();await $('[data-b=play]').click();await waitVoice();
 await assertSync(1);await $('[data-b=stop]').click();assert((await data()).stops.length);
 await $('#homeToggle').click();await open('staff');
 await $('#staffScaleMode').click();await clear();await $('#scalePlay').click();await waitVoice();await assertSync(1);
 await $('#scaleStop').click();
 // The score has its own four recording beats, even if standalone clicks are running.
 await $('#metroOpen').click();await $('#metroBpm').fill('180');await $('#metroBpm').press('Tab');
 await $('#metroToggle').click();
 await $('#metroClose').click();
 await clear();await $('#freeStart').click();await $('#utRecordCount[open]').waitFor();await waitVoice();await assertSync(1);
 await page.waitForTimeout(770);
 const rehearsal=(await data()).nodes;
 const firstCount=rehearsal.find(n=>n.clip>5).at;
 assert.equal(rehearsal.filter(n=>n.clip<=.081&&n.at>=firstCount&&!n.cancelled).length,4,'Standalone metronome doubled the recording count-in');
 await $('#utCountCancel').click();await $('#homeToggle').click();await open('song');
 await $('#songSetup [data-song-range=written]').click();
 await clear();await $('#songSing:enabled').click();await waitVoice();await assertSync(1);
 await $('#songSing').click();
 await clear();await $('#songRecordStart:enabled').click();await $('#utRecordCount[open]').waitFor();await waitVoice();await assertSync(1);
 await $('#utCountCancel').click();
 await $('#homeToggle').click();await open('solfege');await $('#studyRhythm').click();
 await $('#rhythmChooseNormal').click();await clear();await $('#rhythmStart').click();await waitVoice();await assertSync(2);
 await $('#homeToggle').click();await open('solfege');await $('#studyRhythm').click();
 await $('#rhythmChooseEasy').click();await $('#rhythmOpenLesson').click();await $('#rhythmLessonNext').click();
 await clear();await $('#rhythmLessonListen').click();await waitVoice();await assertSync(4);
 await $('#rhythmLessonSkip').click();await $('#rhythmOpenPractice').click();
 await clear();await $('#rhythmStart').click();await waitVoice();await assertSync(2);
 await $('#homeToggle').click();await open('solfege');await $('#studySight').click();await e('score').locator('svg').first().waitFor();

 await e('details').locator('summary').click();
 await e('bars').selectOption('1');await e('bpm').fill('150');await e('previewChoice').selectOption('15');await e('apply').click();
 const initial=await e('score').innerHTML();
 assert.equal(await page.locator('[data-play="guide"]').isVisible(),false);
 await clear();await e('practice').click();await e('early').waitFor();
 assert.equal(await e('number').textContent(),'15');
 await e('early').click();await waitVoice();await assertSync(4);
 await e('resultTitle').waitFor();
 assert.match(await e('resultTitle').textContent(),/初見/);
 assert.match(await e('wav').getAttribute('href'),/^blob:/);
 assert.equal((await data()).tones.length,0,'First singing attempt must not play the melody');
 const score=e('score').locator('[role=button]').first();await score.click();await e('dialog').waitFor();
 assert(await e('detailText').textContent());
 await page.keyboard.press('Escape');
 await page.locator('[data-play="both"]').click();await page.waitForFunction(()=>measureCount.tones.length>0);
 await e('playStop').click();
 await e('save').click();const save=page.locator('.learning-dialog[open]');
 for(const label of ['画像で保存','PDFで保存']){
  const download=page.waitForEvent('download');await save.getByRole('button',{name:label,exact:true}).click();
  assert(await (await download).path());
 }
 await save.getByRole('button',{name:'閉じる'}).click();
 await e('retry').click();
 assert.equal(await e('score').innerHTML(),initial);
 await e('noMic').click();await e('early').click();await e('resultTitle').waitFor();
 assert.match(await e('resultTitle').textContent(),/再挑戦/);
 assert.match(await e('resultNote').textContent(),/自動判定なし/);
 assert(await e('previous').isVisible());

 for(const [width,height] of [[320,740],[844,390],[768,1024],[1366,768]]){
  await page.setViewportSize({width,height});
  assert(await $('#sightPanel').evaluate(n=>n.scrollWidth<=n.clientWidth+1),`Sight-singing overflows at ${width}`);
 }
 await page.getByRole('button',{name:'課題を共有',exact:true}).click();
 const share=page.locator('.learning-dialog[open]');
 await share.getByRole('button',{name:'共有URLを作る'}).click();
 const fixed=await share.getByLabel('課題URL').inputValue();
 await share.getByRole('button',{name:'QRコードを表示'}).click();await share.locator('canvas').waitFor();
 await share.getByLabel('共有方式').selectOption('conditions');
 await share.getByRole('button',{name:'共有URLを作る'}).click();
 const conditions=await share.getByLabel('課題URL').inputValue();
 if(!featureAvailability.sightSinging){
  const publicPage=await context.newPage(), requested=[];
  publicPage.on('request',request=>requested.push(new URL(request.url()).pathname));
  await publicPage.goto(base.href);
  await publicPage.locator('#utSplash').waitFor({state:'hidden'});
  await publicPage.locator('[data-screen=solfege]').click();
  const entry=publicPage.getByRole('button',{name:/新曲視唱.*準備中/});
  assert(await entry.isVisible()&&await entry.isDisabled());
  assert(!await publicPage.locator('#sightPanel').isVisible());
  await publicPage.locator('#studyReading').click();
  assert(await publicPage.locator('#readingPanel').isVisible());
  await publicPage.locator('#studyModeBack').click();
  await publicPage.locator('#studySingle').click();
  assert(await publicPage.locator('#earPanel').isVisible());
  const remote=new URL(dev);
  remote.hostname='preview.ultra-tune.test';
  await publicPage.route(url=>url.hostname===remote.hostname,async route=>{
   const url=new URL(route.request().url());
   url.host=base.host;
   await route.fulfill({response:await route.fetch({url:url.href})});
  });
  for(const [origin,task] of [[base,fixed],[base,conditions],[remote,fixed]]){
   const target=new URL(origin);
   target.hash=new URL(task).hash;
   await publicPage.goto(target.href);
   const notice=publicPage.locator('.learning-dialog[open]');
   await notice.getByText('新曲視唱は準備中です。公開再開までこの課題は利用できません。').waitFor();
   assert(!await publicPage.locator('#sightPanel').isVisible());
   assert.equal(await publicPage.locator('.learning-session').count(),0);
   await notice.getByRole('button',{name:'閉じる'}).click();
  }
  assert(!requested.some(path=>path.includes('/solfege/sight-')));
  await publicPage.close();
  console.log('PASS preparing label, reading and ear training, both sight assignment formats blocked, local dev flag ignored on non-loopback host');
 }
 for(const url of [fixed,conditions]){
  const target=new URL(dev);
  target.hash=new URL(url).hash;
  const other=await context.newPage();await other.goto(target.href);
  await other.locator('.learning-session').waitFor();
  assert.equal(await other.locator('[data-s=score] svg').count(),1);
  if(url===fixed)assert.equal(await other.locator('[data-s=score]').innerHTML(),initial);
  await other.close();
 }
 await share.getByRole('button',{name:'閉じる'}).click();
 await e('next').click();
 await page.getByRole('button',{name:'授業提示',exact:true}).click();
 assert(await page.locator('.learning-present-tools').isVisible());
 await e('noMic').click();await e('early').click();await e('resultTitle').waitFor();
 assert.match(await e('resultNote').textContent(),/自動判定なし/);
 await e('retry').click();await e('recordClass').click();await e('early').click();await e('resultTitle').waitFor();
 assert.match(await e('resultNote').textContent(),/授業の録音/);
 assert.match(await e('wav').getAttribute('href'),/^blob:/);
 assert(!(await e('score').locator('[role=button]').count()));

 const measurement=await page.evaluate(async()=>{
  const engine=window.UTAudio, voice=window.UTSpokenCount;
  const active=voice.prepare('ja',100,.60,4);
  if(!active||voice.prepare('en',100,.18,4))throw Error('Unexpected speech preparation');
  async function render(voiceOn,clickOn,master,withTone){
   const c=new OfflineAudioContext(1,48000*3,48000), graph=engine.mixer(c), beat=.60;
   engine.setClickVolume(c,300);
   const keyboard=c.createGain();keyboard.connect(graph.output);engine.setBasicsMaster(c,keyboard,master,true);
   if(withTone){const source=c.createOscillator(),g=c.createGain();g.gain.value=.50;source.connect(g);g.connect(keyboard);source.start();source.stop(3)}
   for(let i=0;i<4;i++){
    const time=.10+i*beat;
    if(clickOn)engine.scheduleClick(c,time,{role:i===0?'accent':'beat',output:graph.basicsClick});
    if(voiceOn)voice.schedule(c,active,time,i+1,beat,graph.basicsMaster);
   }
   return (await c.startRendering()).getChannelData(0);
  }
  const [combined,base,spoken,muted]=await Promise.all([
   render(true,true,1,true),render(false,true,1,true),render(true,false,1,false),render(true,true,0,true)
  ]);
  let peak=0,residual=0;
  for(let i=0;i<combined.length;i++){
   peak=Math.max(peak,Math.abs(combined[i]));
   residual=Math.max(residual,Math.abs(combined[i]-base[i]-spoken[i]));
   if(muted[i]!==0)throw Error('MASTER did not mute count voice');
  }
  return {peak,residual};
 });
 assert(measurement.peak<.94&&measurement.residual<.00001,JSON.stringify(measurement));
 assert.deepEqual(errors,[]);
 console.log('PASS voice readiness fallback, same-timestamp audio, Japanese/English/OFF, stop, Basics MASTER and mix, timed preparation, recording and playback, retry, display, task URLs/QR, presentation, PNG/PDF');
 console.log(JSON.stringify({previewCold:cold,previewWarm:warm,previewOff:off,wave:measurement}));
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
