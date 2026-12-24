// Existing click signals only. No audio files, playback, voices or microphone.
const {execFileSync}=require('node:child_process');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const history=['883e420','8f7d8fa','d858627','ac630d5','8755e24'].map(ref=>
  execFileSync('git',['show',ref+':audio/engine.js'],{cwd:__dirname,encoding:'utf8'}));

(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox','--mute-audio']});
 try{
  const page=await browser.newPage({serviceWorkers:'block'});
  for(const file of ['engine','metronome'])await page.addScriptTag({path:__dirname+'/../audio/'+file+'.js'});
  page.on('console',message=>console.log(message.text()));
  await page.evaluate(async history=>{
   const [v153,v154,v155,v166,prior]=history.map(source=>{
    const w={};new Function('window',source)(w);return w.UTAudio;
   });
   const near=(x,y,e=5e-7)=>{if(!(Math.abs(x-y)<e))throw Error(x+' vs '+y)};
   const peak=a=>a.reduce((m,x)=>Math.max(Math.abs(x),m),0);
   const energy=a=>a.reduce((s,x)=>s+x*x,0);
   const db=x=>20*Math.log10(x);
   const diff=(a,b,level=1)=>peak(a.map((v,i)=>v-level*b[i]));
   // Check the top of each accent between samples with a windowed sinc.
   // This is an estimate, not a measurement of a physical converter.
   function interpolatedPeak(data,rate){
    const sinc=x=>x===0?1:Math.sin(Math.PI*x)/(Math.PI*x);
    let p=0;
    for(let i=0;i<.006*rate;i++)for(let j=0;j<8;j++){
     let y=0;
     for(let k=-31;k<=32;k++){
      const d=k-j/8;
      y+=(data[i+k]||0)*sinc(d)*sinc(d/32);
     }
     p=Math.max(p,Math.abs(y));
    }
    return p;
   }
   const report=(name,pcm,rate=48000)=>{
    const p=peak(pcm),r=Math.sqrt(energy(pcm)/pcm.length);
    // Relative projections at the three accent frequencies and energy after 15 ms.
    const band=hz=>{
     let x=0,y=0;
     for(let i=0;i<pcm.length;i++){
      const phase=2*Math.PI*hz*i/rate;
      x+=pcm[i]*Math.cos(phase);y+=pcm[i]*Math.sin(phase);
     }
     return Math.hypot(x,y);
    };
    const tail=energy(pcm.subarray(.015*rate))/energy(pcm);
    console.log(name,[p,db(p),r,db(r),100*tail,db(band(3312)/band(1200)),db(band(6480)/band(1200))]
     .map(n=>n.toFixed(6)).join(' '));
   };
   const one=[100,0,0,0],all=[100,100,100,100];
   const rates=[44100,48000,96000];
   async function render(api,{type='electronic',rate=48000,bpm=120,meter=4,accent=true,
     mix=one,ticks=1,route='click',level,master=1,percent,probe=false}={}){
    const step=60/bpm/UTMetronome.ticksPerBeat(meter),start=.1;
    const length=ticks===1?.1:ticks*step;
    const c=new OfflineAudioContext(1,Math.round(rate*(length+start)),rate);
    const graph=api.mixer(c),stream=new Set();
    if(level)api.setMetroLevel(c,route==='basicsMetro',level);
    if(percent)api.setClickVolume(c,percent);
    if(master!==1)api.setBasicsMaster(c,c.createGain(),master,true);
    for(let i=0;i<ticks;i++){
     const pulse=UTMetronome.pulse(i,mix,meter,accent);
     if(!pulse)continue;
     const room=step*.82*pulse.next;
     const node=api.scheduleClick(c,start+i*step,{type,role:pulse.role,pulse,output:graph[route],probe,
      stream,duration:percent?step*.82:room,room:Math.min(room,.075)});
     stream.add(node);
    }
    return (await c.startRendering()).getChannelData(0).slice(Math.round(rate*start));
   }
   console.log('48 kHz BPM 120 4/4 first 100 ms: peak dBFS RMS dBFS tail% 3312dBr 6480dBr');
   for(const [api,percent] of [[v153,150],[v154,200],[v155,300],[v166,300]])
    report((api===v166?'1.6.6 ':'1.5.x ')+percent+'%',await render(api,{percent}));
   let residual=0,max=0,interpolated=0,unchanged=0,comparisons=0;
   for(const type of ['electronic','wood']){
    for(const mix of [one,all]){
     const opts={type,mix},name=type+(mix===one?' quarter':' all');
     const old=await render(prior,opts);
     const solo=await render(UTAudio,{...opts,route:'metro',level:'solo'});
     report(name+' 203',old);report(name+' 204',solo);
     near(peak(solo),.38*1.65*1.4*(mix===one?1:17/16));
     // The 100 ms window also contains the 1/4 and 1/3 subdivisions at 240 BPM.
     for(const rate of rates)for(const bpm of [40,120,240])for(const meter of [2,3,4,6])for(const accent of [true,false]){
      const params={...opts,rate,bpm,meter,accent,ticks:meter*UTMetronome.ticksPerBeat(meter)};
      const before=await render(prior,params);
      const after=await render(UTAudio,{...params,route:'metro',level:'solo'});
      residual=Math.max(residual,diff(after,before,1.4));
      max=Math.max(max,peak(after));comparisons++;
      if(accent&&meter===4)interpolated=Math.max(interpolated,interpolatedPeak(after,rate));
      if(rate===48000&&bpm===120&&meter===4&&accent)
       console.log(name+' bar RMS dBFS',...[before,after].map(x=>db(Math.sqrt(energy(x)/x.length)).toFixed(6)));
     }
    }
    const routes=['click','scaleClick','concurrentClick','songClick','reviewClick','basicsClick','basicsSoloClick'];
    for(const route of routes){
     const opts={type,route,mix:all,ticks:48,bpm:240};
     const old=await render(prior,opts);
     unchanged=Math.max(unchanged,diff(await render(UTAudio,opts),old));
     if(['click','scaleClick','concurrentClick','basicsSoloClick'].includes(route)){
      const bus=route==='basicsSoloClick'?'basicsMetro':'metro';
      unchanged=Math.max(unchanged,diff(await render(UTAudio,{...opts,route:bus,level:route}),old));
     }
    }
    const probe={type,probe:true,route:'basicsSoloClick'};
    near(diff(await render(UTAudio,probe),await render(prior,probe)),0);
    for(const master of [0,.46,1]){
     const x=await render(UTAudio,{type,route:'basicsMetro',level:'solo',master});
     near(peak(x),.627*1.4*master);
    }
    for(let i=0;i<4;i++)for(const v of [0,1,53,100]){
     const mix=[0,0,0,0];mix[i]=v;
     near(peak(await render(UTAudio,{type,mix,route:'metro',level:'solo'})),.627*1.4*v/100);
    }
   }
   near(residual,0);near(unchanged,0);near(max,.9326625);
   if(!(interpolated<1))throw Error('Intersample peak '+interpolated);
   console.log('PASS bars',comparisons,'max',max,'8x estimate',interpolated,'scaled error',residual,'mixed error',unchanged);
   // Queue all four clicks before changing the route in both directions.
   for(const type of ['wood','electronic'])for(const basics of [false,true]){
    const c=new OfflineAudioContext(1,48000,48000),graph=UTAudio.mixer(c);
    const output=basics?graph.basicsMetro:graph.metro;
    const set=route=>UTAudio.setMetroLevel(c,basics,route);
    set('solo');
    for(const t of [.1,.3,.5,.7])UTAudio.scheduleClick(c,t,{type,role:'accent',output});
    for(const [t,route] of [[.25,'click'],[.43,'solo'],[.44,'click'],[.45,'solo'],[.702,'click']]){
     c.suspend(t).then(()=>{set(route);return c.resume()});
    }
    const data=(await c.startRendering()).getChannelData(0);
    const samples=i=>data.slice(4800+9600*i,9600+9600*i);
    const base=await render(prior,{type});
    for(const [i,gain] of [1.4,1,1.4].entries())near(diff(samples(i),base,gain),0);
    // Web Audio suspension rounds up to the next 128-frame boundary.
    const change=Math.ceil(.702*48000/128)*128-.7*48000;
    const expected=base.map((x,i)=>x*(1.4-.4*Math.max(0,Math.min(1,(i-change)/96))));
    near(diff(samples(3),expected),0,1e-6);
    near(peak(data),.627*1.4);
    // Start restoring the level 8 ms before the last buffer ends, then
    // schedule the next click only after a silent gap on the same bus.
    const gap=new OfflineAudioContext(1,24000,48000);
    const bus=UTAudio.mixer(gap)[basics?'basicsMetro':'metro'];
    const play=at=>UTAudio.scheduleClick(gap,at,{type,role:'accent',output:bus});
    UTAudio.setMetroLevel(gap,basics,'concurrentClick');
    const first=play(.1);
    gap.suspend(first.end-.008).then(()=>{
     UTAudio.setMetroLevel(gap,basics,'solo');return gap.resume();
    });
    gap.suspend(.25).then(()=>{
     UTAudio.setMetroLevel(gap,basics,'solo');play(.3);return gap.resume();
    });
    const next=(await gap.startRendering()).getChannelData(0).slice(14400,19200);
    near(diff(next,base,1.4),0);
   }
   console.log('PASS prequeued switches, rapid reversal, a 2 ms ramp mid-click and recovery across silence');
  },history);
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
