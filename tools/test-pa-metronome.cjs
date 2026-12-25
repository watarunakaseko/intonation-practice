const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const url=process.env.UT_TEST_URL||'http://127.0.0.1:3000/';

(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox']});
 try{
  const context=await browser.newContext({viewport:{width:390,height:844}});
  const page=await context.newPage();
  await page.addInitScript(()=>{
   window.metroEvents={contexts:new Set(),clicks:[],notes:[]};
   const start=AudioBufferSourceNode.prototype.start, stop=AudioBufferSourceNode.prototype.stop;
   const eventByNode=new WeakMap();
   AudioBufferSourceNode.prototype.start=function(...args){
    window.metroEvents.contexts.add(this.context);
    const event={at:args[0],duration:this.buffer.duration,stopped:false};
    eventByNode.set(this,event);window.metroEvents.clicks.push(event);
    return start.apply(this,args);
   };
   AudioBufferSourceNode.prototype.stop=function(...args){
    const event=eventByNode.get(this);
    if(event && (!args.length||args[0]<=this.context.currentTime+.002))event.stopped=true;
    return stop.apply(this,args);
   };
   const note=OscillatorNode.prototype.start;
   OscillatorNode.prototype.start=function(...args){
    window.metroEvents.contexts.add(this.context);
    window.metroEvents.notes.push(args[0]);return note.apply(this,args);
   };
  });
  const e=name=>page.locator(`[data-b="${name}"]`), field=name=>page.locator('#'+name);
  const press=async (name,value)=>{await field(name).fill(value);await field(name).press('Tab')};
  const localPress=async (name,value)=>{await e(name).fill(value);await e(name).press('Tab')};
  const beat=()=>page.waitForFunction(()=>Number(document.querySelector('[data-b="soloBeat"]').textContent)>0);
  const scorePage=n=>page.locator(`[data-b="pdfViewport"][data-page="${n}"]`).waitFor();
  async function mode(name){
   if(!await page.locator('[data-screen="basics"]').isVisible())await field('homeToggle').click();
   await page.locator(`[data-screen="${name}"]`).click();
  }
  async function checkCommon(){
   await field('metroOpen').click();
   const channels=field('metroFaders').locator('.pa-fader input');
   assert.equal(await channels.count(),4);
   assert((await channels.evaluateAll(nodes=>nodes.map(el=>Number(el.max)))).every(max=>max===100));
   assert.equal(await field('metroBpm').inputValue(),'91');
   assert.equal(await field('metroMeter').inputValue(),'3');
   assert.equal(await field('metroMix1').inputValue(),'42');
   await field('metroClose').click();
  }
  await page.addInitScript(()=>{
   if(sessionStorage.getItem('click-migration-fixture'))return;
   localStorage.setItem('click-volume','300');
   localStorage.setItem('click-timbre','wood');
   sessionStorage.setItem('click-migration-fixture','1');
  });
  await page.goto(url);
  await field('utSplash').evaluateAll(nodes=>nodes[0]?.click());
  await field('utSplash').waitFor({state:'hidden'});
  await field('metroOpen').click();
  await press('metroBpm','240');
  for(const index of [0,1,2,3])await field('metroMix'+index).fill('100');
  await field('metroToggle').click();
  await page.waitForFunction(()=>window.metroEvents.clicks.length>=6);
  const onsets=await page.evaluate(()=>window.metroEvents.clicks.slice(0,6).map(event=>event.at));
  const tick=.25/12;
  assert.deepEqual(onsets.map(at=>Math.round((at-onsets[0])/tick)),[0,3,4,6,8,9]);
  assert(onsets.every((at,i)=>i===0||at>onsets[i-1]),'Overlapping subdivisions played twice');
  await field('metroToggle').click();
  await field('metroMixReset').click();
  await press('metroBpm','91');
  await field('metroMeter').selectOption('3');
  await field('metroMix1').fill('42');
  assert.equal(await page.locator('#clickVolume,#clickTimbre,[data-click-sample]').count(),0);
  assert.deepEqual(await page.evaluate(()=>['click-volume','click-timbre'].map(key=>localStorage.getItem(key))),[null,null]);
  await field('metroClose').click();
  for(const name of ['tone','keyboard','staff','song','solfege']) {await mode(name);await checkCommon()}

  await mode('basics');
  await e('pdfMenu').click();
  await scorePage(4);
  await e('pdfNextCat').click();
  await scorePage(9);
  assert.equal(await e('measure').textContent(),'49');
  const marker=e('pdfViewport').locator('.basics-score-guide');
  await marker.waitFor({state:'visible'});
  const left=await marker.evaluate(el=>el.style.left);
  await localPress('pdfTempo','120');
  await e('soloMeter').selectOption('3');
  await e('scoreMixer').locator('summary').click();
  assert.equal(await e('mixer').locator('.pa-fader input').count(),6);
  assert.equal(await page.locator('[data-b=sharedClick],[data-b=clickTimbre]').count(),0);
  await e('mix1').fill('35');
  await e('master').fill('65');
  assert.equal(await e('masterValue').textContent(),'65%');
  await e('scoreMixer').locator('summary').click();

  await e('pendulum').click();
  await e('soloToggle').click();
  await beat();
  await e('swing').waitFor();
  assert(await e('pdfViewport').evaluate(el=>el.clientHeight>160));
  await e('scoreNavigation').locator('summary').click();
  assert(await e('pdfSave').isVisible());
  await e('scoreNavigation').locator('summary').click();
  const arm=e('swing').locator('[data-arm]');
  const rotation=await arm.getAttribute('transform');
  await page.waitForFunction(old=>document.querySelector('[data-b=swing] [data-arm]').getAttribute('transform')!==old,rotation);
  assert.equal(await e('swing').locator('[data-marks] circle').count(),1);
  if(process.env.UT_METRO_DIR)await page.screenshot({path:process.env.UT_METRO_DIR+'/score-arm.png'});
  await page.waitForFunction(()=>{
   const [context]=window.metroEvents.contexts;
   const graph=window.UTAudio.mixer(context);
   return Math.abs(graph.basicsMetro.gain.value-1.4)<.00001&&
     graph.basicsSoloClick.gain.value===graph.click.gain.value&&Math.abs(graph.basicsMaster.gain.value-.65)<.00001;
  });
  assert.equal(await e('soloToggle').getAttribute('aria-pressed'),'true');
  assert.equal(await e('measure').textContent(),'49');
  assert.equal(await e('pdfViewport').getAttribute('data-page'),'9');
  assert.equal(await marker.evaluate(el=>el.style.left),left);
  assert.equal(await page.evaluate(()=>window.metroEvents.notes.length),0);
  assert(await e('pdfCountIn').isHidden());
  await e('pdfPresent').click();
  assert.equal(await e('soloToggle').getAttribute('aria-pressed'),'true');
  assert(await e('swing').isVisible());
  await e('scoreReturn').click();
  // The dialog close event returns the solo panel to its original host.
  await e('soloHome').locator('[data-b=swing]').waitFor({state:'visible',timeout:2000});
  assert(await e('swing').isVisible());
  assert.equal(await e('soloToggle').getAttribute('aria-pressed'),'true');
  assert.equal(await e('mix1').inputValue(),'35');
  await e('pdf').click();
  await scorePage(9);
  assert.equal(await e('soloToggle').getAttribute('aria-pressed'),'true');
  await e('soloToggle').click();
  assert.equal(await e('soloBeat').textContent(),'—');
  const stoppedAt=await page.evaluate(()=>window.metroEvents.clicks.length);
  await page.waitForTimeout(280);
  assert.equal(await page.evaluate(()=>window.metroEvents.clicks.length),stoppedAt);
  await e('soloToggle').click();
  await beat();
  // Queue a subdivision inside the lookahead, then switch in the same task.
  const transition=await page.waitForFunction(()=>{
   const {contexts,clicks}=window.metroEvents;
   const now=[...contexts][0].currentTime;
   const future=clicks.filter(event=>event.at>now+.012&&!event.stopped);
   if(!future.length)return null;
   const index=clicks.length;
   document.querySelector('[data-b="pdfPlay"]').click();
   return {index,cancelled:future.every(event=>event.stopped)};
  });
  const cutoff=await transition.jsonValue();
  assert(cutoff.cancelled,'standalone lookahead survived the transport switch');
  await page.waitForFunction(()=>document.querySelector('[data-b="pdfCountIn"]').textContent==='1');
  assert.equal(await e('soloToggle').getAttribute('aria-pressed'),'false');
  assert(await e('soloToggle').isDisabled());
  assert.equal(await e('measure').textContent(),'49');
  assert.equal(await marker.evaluate(el=>el.style.left),left);
  await beat();
  assert(await e('swing').isVisible());
  const events=await page.evaluate(()=>({clicks:window.metroEvents.clicks,contexts:window.metroEvents.contexts.size}));
  assert.equal(events.contexts,1);
  const started=events.clicks.slice(cutoff.index);
  assert(started.some(event=>event.duration>1),'Japanese count voice was not scheduled');
  await e('pdfStop').click();
  assert.equal(await e('measure').textContent(),'49');
  await e('pdfDialog').getByRole('button',{name:'閉じる'}).click();
  await mode('tone');
  await checkCommon();
  await page.reload();
  await field('utSplash').waitFor({state:'hidden'});
  await checkCommon();
  await mode('basics');
  await e('all').click();
  assert.equal(await e('mix1').inputValue(),'35');
  assert.equal(await e('master').inputValue(),'65');
  await mode('tone');
  for(const [width,height] of [[320,740],[844,390],[768,1024],[1024,768],[1440,900]]){
   await page.setViewportSize({width,height});
   await field('metroOpen').click();
   assert(await field('metroDialog').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   const rails=await field('metroFaders').locator('input').evaluateAll(nodes=>nodes.map(el=>{
    const rail=el.getBoundingClientRect(),channel=el.closest('.pa-fader').getBoundingClientRect();
    return {width:rail.width,height:rail.height,top:rail.top,center:rail.x+rail.width/2,
     channelCenter:channel.x+channel.width/2,channelWidth:channel.width};
   }));
   assert(rails.every(({width,height,top,center,channelCenter,channelWidth})=>
    width>=28&&width<=channelWidth&&height>=75&&Math.abs(top-rails[0].top)<1&&Math.abs(center-channelCenter)<.5));
   const fader=field('metroMix2');
   await fader.scrollIntoViewIfNeeded();
   const bounds=await fader.boundingBox();
   await page.mouse.click(bounds.x+bounds.width/2,bounds.y+5);
   assert.equal(await fader.inputValue(),'100');
   await page.mouse.click(bounds.x+bounds.width/2,bounds.y+bounds.height-5);
   assert.equal(await fader.inputValue(),'0');
   await fader.press('ArrowUp');
   assert.equal(await fader.inputValue(),'1');
   await field('metroClose').click();
  }
  console.log('PASS four/six PA faders, legacy settings, common and score solo, same clock, transport handoff, count-in and centered controls');
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
