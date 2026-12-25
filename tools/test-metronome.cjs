const assert=require('node:assert/strict');
require('../audio/metronome.js');
const {Timeline,angle,marks,pulse,ticksPerBeat}=global.UTMetronome;
const close=(a,b,tolerance=1e-6)=>assert(Math.abs(a-b)<tolerance,a+' vs '+b);

const full=[100,100,100,100],silent=[0,0,0,0];
for(const [i,interval] of [12,6,4,3].entries()){
  const mix=silent.slice();mix[i]=45;
  for(let t=0;t<48;t++){
    const p=pulse(t,mix,4);
    if(t%interval)assert.equal(p,null);
    else {close(p.gain,.45);assert.equal(p.next,interval)}
    assert.equal(pulse(t,silent,4),null);
  }
  const partial=full.slice();partial[i]=0;
  assert(pulse(0,partial,4).gain<pulse(0,full,4).gain);
}
assert.equal(pulse(0,full,4,false).role,'beat');
assert.equal(pulse(0,full,4).role,'accent');
assert.equal(pulse(3,full,4).role,'subdivision');
close(pulse(0,[30,40,0,0],4).gain,.5);
assert.deepEqual(marks(full),[3,4,6,8,9]);assert.deepEqual(marks(silent),[]);
for(const tick of marks(full))close(angle(tick/12),angle(2-tick/12));
for(const meter of [2,3,4,6])for(const bpm of [40,91,137,240]){
  const clock=new Timeline(23,bpm,meter),size=ticksPerBeat(meter);
  const period=60/bpm*12/size;
  for(let q=0;q<=14400/period;q++){
    const at=23+period*q, pos=clock.read(at);
    close(clock.timeAt(q*12),at);
    close(angle(pos.quarter),q%2?56:-56);
    assert.equal(pos.beat,(q*12/size)%meter);
    if(q%19===0){
      const arrival=clock.join(at+.02),late=new Timeline(arrival.at,bpm,meter,arrival.tick);
      const check=arrival.at+period*2.32;
      close(angle(clock.read(check).quarter),angle(late.read(check).quarter));
      assert.equal(clock.read(check).beat,late.read(check).beat);
    }
  }
}
const tempo=new Timeline(0,60,3);
tempo.change(.875,120,3);close(tempo.read(.75).quarter,.75);
close(tempo.timeAt(12),.9375);close(tempo.read(.9375).quarter,1);
tempo.change(tempo.timeAt(24),90,6);assert.equal(tempo.read(tempo.timeAt(24)).beat,0);
close(tempo.timeAt(36)-tempo.timeAt(24),120/90);
console.log('PASS four hours simulated per tempo/meter, join direction, tempo changes, six onset positions, fader gains');

if(!process.argv.includes('--clock-only'))(async()=>{
  const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox']});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>{
      window.pulses=[];window.frames=[];
      const start=AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start=function(...args){
        if(this.context instanceof AudioContext){window.clock=this.context;pulses.push(args[0])}
        return start.apply(this,args);
      };
      // Simulate a known output delay and capture the actual SVG at draw time.
      Object.defineProperties(AudioContext.prototype,{
        getOutputTimestamp:{value:undefined},outputLatency:{get:()=>.07},baseLatency:{get:()=>.01}
      });
      const attr=Element.prototype.setAttribute;
      Element.prototype.setAttribute=function(key,value){
        if(window.clock&&key==='transform'&&this.hasAttribute('data-arm')&&this.closest('#metroStage')){
          frames.push([clock.currentTime-.08,parseFloat(value.slice(7)),document.querySelector('#metroBeatNumber').textContent]);
        }
        return attr.call(this,key,value);
      };
      const request=requestAnimationFrame;
      window.requestAnimationFrame=callback=>request(function draw(now){
        if(window.freezeFrames)request(draw);else callback(now);
      });
    });
    await page.goto(process.env.UT_TEST_URL||'http://127.0.0.1:3000/');
    const field=name=>page.locator('#metro'+name);
    await page.locator('#utSplash').waitFor({state:'hidden'});
    await field('Open').click();
    const peaks=await page.evaluate(async()=>{
      const peaks=[];
      for(const type of ['wood','electronic','core'])for(const rate of [44100,48000]){
        const c=new OfflineAudioContext(1,rate,rate),stream=new Set();
        for(let i=0;i<48;i++){
          const p=UTMetronome.pulse(i,[100,100,100,100],4);
          if(!p)continue;
          stream.add(UTAudio.scheduleClick(c,i/48,{type,role:p.role,pulse:p,stream,duration:p.next*.82/48}));
        }
        const pcm=(await c.startRendering()).getChannelData(0);
        peaks.push(pcm.reduce((v,x)=>Math.max(v,Math.abs(x)),0));
      }
      return peaks;
    });
    for(const peak of peaks){
      close(peak,.38*1.65*17/16,.001);
      assert(peak+.75*.35<.94,'No headroom for a full reference tone');
    }
    console.log('PASS full mix offline peaks at 44.1/48 kHz',peaks);
    assert.equal(await field('Standard').getAttribute('aria-pressed'),'true');
    for(let i=0;i<4;i++)assert.equal(await field('Mix'+i).inputValue(),i?'0':'80');
    await field('Pendulum').click();
    await field('Bpm').fill('120');await field('Bpm').press('Tab');
    for(let i=0;i<4;i++)await field('Mix'+i).fill('100');
    assert.equal(await field('Stage').locator('[data-marks] circle').count(),5);
    await field('Toggle').click();
    await page.waitForFunction(()=>pulses.length>=8);
    await page.evaluate(()=>window.freezeFrames=true);
    const before=await page.evaluate(()=>pulses.length);
    await page.waitForTimeout(620);
    assert(await page.evaluate(()=>pulses.length)>=before+5);
    await page.evaluate(()=>window.freezeFrames=false);
    await field('Standard').click();await field('Pendulum').click();
    for(let i=0;i<4;i++)await field('Mix'+i).fill('0');
    await page.waitForTimeout(200);
    const muted=await page.evaluate(()=>pulses.length);
    await page.waitForTimeout(1040);
    const {samples,onsets}=await page.evaluate(()=>({samples:frames,onsets:pulses}));
    assert.equal(onsets.length,muted);
    assert.deepEqual(onsets.slice(0,6).map(t=>Math.round((t-onsets[0])*24)),[0,3,4,6,8,9]);
    const first=onsets[0];
    const active=samples.filter(([t])=>t>=first);
    assert(active.length>10&&active.at(-1)[0]>first+2);
    for(const [at,degrees,number] of active){
      const q=(at-first)*2;
      close(angle(q)*46/56,degrees,2.5);
      if(Math.abs(q-Math.round(q))>.01)assert.equal(number,String(Math.floor(q)%4+1));
    }
    await field('MixReset').click();await field('Meter').selectOption('6');
    await field('Bpm').fill('240');await field('Bpm').press('Tab');
    await field('Accent').uncheck();
    await page.waitForFunction(()=>document.querySelectorAll('#metroDots span').length===6);
    await page.waitForTimeout(1650);
    const beats=await page.evaluate(()=>pulses.slice(-3));
    close(beats[2]-beats[1],.5);close(beats[1]-beats[0],.5);
    console.log('PASS measured SVG against output clock, muted motion, skipped frames, live views, 6/8 meter and BPM');
    for(const [width,height] of [[320,640],[390,844],[820,1180],[1440,900],[1920,1080],[844,390]]){
      await page.setViewportSize({width,height});
      for(const expanded of [false,true]){
        if(expanded)await field('Expand').click();
        const geom=await field('Dialog').evaluate(d=>{
          const rect=s=>d.querySelector(s).getBoundingClientRect();
          return [d.scrollWidth-d.clientWidth,rect('#metroStage').height,rect('#metroToggle').bottom,rect('#metroStage').top];
        });
        assert(geom[0]<=1&&geom[1]>=100,'layout '+width+' '+expanded+' '+geom);
        if(expanded)assert(geom[2]<=height&&geom[3]>=0,'expanded '+width+' '+geom);
        if(process.env.UT_METRO_DIR)await page.screenshot({path:process.env.UT_METRO_DIR+'/metro199-'+width+(expanded?'-large':'')+'.png'});
        if(expanded)await field('Expand').click();
      }
    }
    await field('Toggle').click();
    assert.equal(await field('BeatNumber').textContent(),'—');
    await field('Toggle').click();await page.waitForFunction(()=>document.querySelector('#metroStrong').textContent==='強拍');
    await field('Toggle').click();await field('Close').click();
    assert.deepEqual(errors,[]);
    console.log('PASS start/stop/restart and standard/large layouts from 320 to 1920px');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
