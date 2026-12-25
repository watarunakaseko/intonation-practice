// Compare generated samples to the specified modes, including the legacy envelope.
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');

(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox']});
 try{
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>{
   const start=AudioBufferSourceNode.prototype.start;
   window.clickStarts=[];
   AudioBufferSourceNode.prototype.start=function(at,...args){
    if(this.context instanceof AudioContext&&this.buffer?.duration<.06){
     window.audioClock=this.context;
     clickStarts.push({at,length:Math.round(1000*this.buffer.duration)});
    }
    return start.call(this,at,...args);
   };
  });
  await page.goto(process.env.UT_TEST_URL||'http://127.0.0.1:3000/');
  const rows=await page.evaluate(async()=>{
   const rows=[];
   for(const rate of [44100,48000,96000]){
    const c=new OfflineAudioContext(1,rate*2,rate);
    const tests=[];
    for(const [role,hz,peak] of [['accent',1200,.38],['beat',880,.264],['subdivision',700,.192]]){
     for(const type of ['electronic','wood'])for(const shortened of [false,true]){
      const at=tests.length*.1;
      const duration=shortened ? .017 : type==='wood' ? .055 : .028;
      const v=UTAudio.scheduleClick(c,at,{type,role,duration:shortened ? .017 : undefined});
      const frames=Math.floor(duration*rate);
      if(v.osc.buffer.length!==frames)throw Error('Duration differs');
      const wave=Float64Array.from({length:frames},(_,i)=>{
       const t=i/rate,phi=2*Math.PI*hz*t;
       const base=Math.sin(phi)+(type==='wood' ? .32*Math.sin(phi*2.76)+.13*Math.sin(phi*5.4):0);
       const env=t<.002?(t/.002)**2:Math.exp((.002-t)/(type==='wood' ? .012 : .0038));
       return base*env*Math.min(1,(frames-1-i)/(.004*rate));
      });
      const max=Math.max(...wave.map(Math.abs));
      tests.push({type,role,peak,shortened,at,wave:wave.map(x=>peak*x/max)});
     }
    }
    const pcm=(await c.startRendering()).getChannelData(0);
    for(const {type,role,peak,shortened,at,wave} of tests){
     const from=Math.round(at*rate),window=pcm.slice(from,from+rate*.1);
     let sum=0,old=0,error=0;
     window.forEach((x,i)=>{
      const ref=wave[i]||0;
      sum+=x*x;old+=ref*ref;
      error=Math.max(error,Math.abs(x-1.65*ref));
     });
     if(error>2e-6)throw Error([rate,type,role,shortened,error].join(' '));
     if(rate===48000&&!shortened)rows.push({type,role,peak:Math.max(...window.map(Math.abs)),
       rms100:Math.sqrt(sum/window.length),unboosted:Math.sqrt(old/window.length)});
    }
   }
   return rows;
  });
  console.table(rows);
  const id=key=>page.locator('#'+key);
  const mode=key=>page.locator('[data-screen='+key+']').click();
  const home=()=>id('homeToggle').click();
  const choose=async(key,before,after)=>{
   const f=id(key);
   assert.equal(await f.inputValue(),before);
   assert.deepEqual(await f.locator('option').allTextContents(),['クリア','電子音','ウッドブロック']);
   if(after)await f.selectOption(after);
  };
  await id('utSplash').waitFor({state:'hidden'});
  await id('metroOpen').click();
  await choose('metroColor','core');
  await id('metroBpm').fill('120');await id('metroBpm').press('Tab');
  await id('metroToggle').click();
  await page.waitForFunction(()=>clickStarts.length>=2);
  await choose('metroColor','core','wood');
  await page.waitForFunction(()=>clickStarts.some(e=>e.length===55));
  await choose('metroColor','wood','electronic');
  await page.waitForFunction(()=>clickStarts.some(e=>e.length===28));
  const list=await page.evaluate(()=>clickStarts);
  assert.equal(list[0].length,40);
  list.slice(1).forEach((x,i)=>assert(Math.abs(x.at-list[i].at-.5)<1e-6));
  await id('metroToggle').click();await id('metroClose').click();
  await mode('song');await page.locator('[data-song-range=written]').click();
  await choose('songClickColor','wood');
  await page.evaluate(()=>clickStarts.length=0);
  await id('songPlay').click();
  await page.waitForFunction(()=>clickStarts.length>4);
  const before=await page.evaluate(()=>clickStarts.map(x=>x.at));
  await choose('songClickColor','wood','electronic');
  const replaced=await page.evaluate(n=>clickStarts.slice(n),before.length);
  assert(replaced.length>0&&replaced.every(x=>x.length===28&&before.includes(x.at)));
  await id('songPlay').click();await home();
  await mode('basics');await page.locator('[data-b=all]').click();
  await choose('basicsClickColor','electronic');
  await page.locator('[data-b=play]').click();
  await choose('basicsClickColor','electronic','wood');
  await page.waitForFunction(()=>clickStarts.at(-1)?.length===55);
  await page.locator('[data-b=stop]').click();await home();
  await mode('staff');await id('staffScaleMode').click();
  await choose('scaleClickColor','wood');
  await id('metroOpen').click();await choose('metroColor','wood','electronic');
  await id('metroClose').click();await choose('scaleClickColor','electronic');
  await choose('reviewClickColor','electronic');
  await id('scaleClickColor').evaluate(node=>node.closest('details').open=true);
  await id('scalePlay').click();
  assert(await id('scaleClickColor').isEnabled());
  await choose('scaleClickColor','electronic','wood');
  await choose('reviewClickColor','wood');
  await choose('scaleClickColor','wood','electronic');
  await id('scaleStop').click();await home();
  await mode('solfege');await id('studyRhythm').click();await id('rhythmChooseNormal').click();
  await choose('rhythmClickColor','wood');
  await page.reload();await id('utSplash').waitFor({state:'hidden'});
  await id('metroOpen').click();await choose('metroColor','electronic');
  assert.equal(await id('metroBpm').inputValue(),'120');
  await id('metroClose').click();
  await choose('songClickColor','electronic');await choose('scaleClickColor','electronic');
  await choose('rhythmClickColor','wood');
  await mode('basics');await page.locator('[data-b=all]').click();
  await choose('basicsClickColor','wood');
  assert.deepEqual(errors,[]);
  console.log('PASS both waveforms, mode isolation, defaults, persistence, live timeline and queued song clicks');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
