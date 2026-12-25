// Existing click signals only. No audio files, playback, voices or microphone.
const {execFileSync}=require('node:child_process');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const history=['883e420','8f7d8fa','d858627','ac630d5','8755e24','3678261'].map(ref=>
  execFileSync('git',['show',ref+':audio/engine.js'],{cwd:__dirname,encoding:'utf8'}));

(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox','--mute-audio']});
 try{
  const page=await browser.newPage({serviceWorkers:'block'});
  for(const file of ['engine','metronome'])await page.addScriptTag({path:__dirname+'/../audio/'+file+'.js'});
  page.on('console',message=>console.log(message.text()));
  await page.evaluate(async history=>{
   const [v153,v154,v155,v166,prior,b204]=history.map(source=>{
    const w={};new Function('window',source)(w);return w.UTAudio;
   });
   const near=(x,y,e=5e-7)=>{if(!(Math.abs(x-y)<e))throw Error(x+' vs '+y)};
   const peak=a=>a.reduce((m,x)=>Math.max(Math.abs(x),m),0);
   const energy=a=>a.reduce((s,x)=>s+x*x,0);
   const db=x=>20*Math.log10(x);
   const diff=(a,b,level=1)=>peak(a.map((v,i)=>v-level*b[i]));
   // Windowed sinc at 8x across the complete accent, including the hold.
   const sinc=x=>x===0?1:Math.sin(Math.PI*x)/(Math.PI*x);
   const kernels=Array.from({length:7},(_,j)=>Float64Array.from({length:64},(_,k)=>{
    const d=k-31-(j+1)/8;
    return sinc(d)*sinc(d/32);
   }));
   function interpolatedPeak(data,rate){
    let p=peak(data);
    for(let i=0;i<.055*rate;i++)for(const kernel of kernels){
     let y=0;
     for(let k=0;k<64;k++)y+=(data[i+k-31]||0)*kernel[k];
     p=Math.max(p,Math.abs(y));
    }
    return p;
   }
   const rmsDB=a=>db(Math.sqrt(energy(a)/a.length));
   let guardError=0,preMax=0,stereoError=0,polarityError=0,loss=0;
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
    console.log(name,[p,db(p),r,db(r),100*tail,db(band(3312)/band(1200)),db(band(6480)/band(1200)),
      ...[2,5,10,15].map(ms=>rmsDB(pcm.subarray(0,rate*ms/1000)))]
     .map(n=>n.toFixed(6)).join(' '));
   };
   const one=[100,0,0,0],all=[100,100,100,100];
   const rates=[44100,48000,96000];
   async function render(api,{type='electronic',rate=48000,bpm=120,meter=4,accent=true,
     mix=one,ticks=1,route='click',level,master=1,percent,probe=false,tap=false,stereo=false}={}){
    const step=60/bpm/UTMetronome.ticksPerBeat(meter),start=.1;
    const length=ticks===1?.1:ticks*step;
    const c=new OfflineAudioContext(tap||stereo?2:1,Math.round(rate*(length+start)),rate);
    let guard;
    if(tap){
     const create=c.createWaveShaper.bind(c);
     c.createWaveShaper=()=>guard=create();
    }
    const graph=api.mixer(c),stream=new Set();
    if(tap){
     // Keep the real guard in channel 0. Channel 1 taps the mono bus before it.
     const out=c.createChannelMerger(2);
     guard.disconnect();guard.connect(out,0,0);
     graph.output.connect(out,0,1);out.connect(c.destination);
    }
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
    const buffer=await c.startRendering(),x=buffer.getChannelData(0);
    if(tap){
     const raw=buffer.getChannelData(1);
     preMax=Math.max(preMax,peak(raw));
     guardError=Math.max(guardError,diff(x,raw));
    }
    if(stereo)stereoError=Math.max(stereoError,diff(x,buffer.getChannelData(1)));
    return x.slice(Math.round(rate*start));
   }
   console.log('48 kHz BPM 120 4/4 first 100 ms: peak dBFS RMS dBFS tail% 3312dBr 6480dBr RMS dBFS at 2/5/10/15ms');
   for(const [api,percent] of [[v153,150],[v154,200],[v155,300],[v166,300]])
    report((api===v166?'1.6.6 ':'1.5.x ')+percent+'%',await render(api,{percent}));
   let residual=0,max=0,interpolated=0,unchanged=0,comparisons=0;
   for(const type of ['electronic','wood']){
    let minGain=Infinity,maxGain=0,clicks=0;
    for(const mix of [one,all,[1,53,0,81]]){
     const opts={type,mix},name=type+(mix===one?' quarter':mix===all?' all':' partial');
     const old=await render(prior,opts);
     const optsSolo={...opts,route:'metro',level:'solo'};
     const base=await render(b204,optsSolo);
     const solo=await render(UTAudio,{...optsSolo,stereo:true});
     report(name+' 203',old);report(name+' 204',base);report(name+' 205',solo);
     near(peak(solo),peak(base));
     near(diff(solo,await render(UTAudio,{...optsSolo,route:'basicsMetro'})),0);
     const delta=type==='wood'?2.42:4.03;
     near(rmsDB(solo)-rmsDB(base),delta,.01);
     near(diff(solo.slice(0,96),base.slice(0,96)),0);
     near(diff(solo.slice(888),base.slice(888)),0);
     // Compare complete bars, including all subdivisions at 240 BPM.
     for(const rate of rates)for(const bpm of [40,120,240])for(const meter of [2,3,4,6])for(const accent of [true,false]){
      const params={...opts,rate,bpm,meter,accent,ticks:meter*UTMetronome.ticksPerBeat(meter)};
      const before=await render(prior,params);
      const plan={...params,route:'metro',level:'solo'};
      const current=await render(b204,{...plan,tap:true});
      const after=await render(UTAudio,{...plan,tap:true});
      residual=Math.max(residual,diff(current,before,1.4));
      const gain=rmsDB(after)-rmsDB(current);
      minGain=Math.min(minGain,gain);maxGain=Math.max(maxGain,gain);
      near(peak(after),peak(current),1e-6);
      // Each expected click keeps its start, original polarity, release and
      // gap to the next click. No extra samples outside the correction.
      const step=60*rate/bpm/UTMetronome.ticksPerBeat(meter);
      let end=0;
      for(let tick=0;tick<params.ticks;tick++){
       const pulse=UTMetronome.pulse(tick,mix,meter,accent);
       if(!pulse)continue;
       const from=Math.round(tick*step),next=Math.round((tick+pulse.next)*step);
       const onset=Math.floor(rate*.002),limit=1+Math.ceil(rate*(type==='wood' ? .0185 : .015));
       if(from!==end||peak(after.subarray(from,from+onset))<1e-5)throw Error('Missing click');
       near(diff(after.subarray(from,from+onset),current.subarray(from,from+onset)),0);
       near(diff(after.subarray(from+limit,next),current.subarray(from+limit,next)),0);
       // Fractional start times can interpolate two samples across zero.
       for(let i=from+onset;i<from+limit;i++){
        if(after[i]*current[i]<0)polarityError=Math.max(polarityError,Math.abs(after[i]-current[i]));
        loss=Math.max(loss,Math.abs(current[i])-Math.abs(after[i]));
       }
       near(peak(after.subarray(next-Math.floor(.003*rate),next)),0);
       clicks++;end=next;
      }
      near(end,after.length,1.1);
      max=Math.max(max,peak(after));comparisons++;
      if(meter===4)interpolated=Math.max(interpolated,interpolatedPeak(after,rate));
      if(rate===48000&&bpm===120&&meter===4&&accent)
       console.log(name+' bar RMS dBFS',...[before,current,after].map(x=>rmsDB(x).toFixed(6)));
     }
    }
    console.log(type,clicks,'events. Bar improvement range (dB)',minGain,maxGain);
    if(minGain<(type==='wood'?1.8:3.8))throw Error('Insufficient short-click energy');
    const routes=['click','scaleClick','concurrentClick','songClick','reviewClick','basicsClick','basicsSoloClick'];
    for(const route of routes){
     const opts={type,route,mix:all,ticks:48,bpm:240};
     const old=await render(b204,opts);
     unchanged=Math.max(unchanged,diff(await render(UTAudio,opts),old));
     if(['click','scaleClick','concurrentClick','basicsSoloClick'].includes(route)){
      const bus=route==='basicsSoloClick'?'basicsMetro':'metro';
      unchanged=Math.max(unchanged,diff(await render(UTAudio,{...opts,route:bus,level:route}),old));
     }
    }
    const probe={type,probe:true,route:'basicsSoloClick'};
    near(diff(await render(UTAudio,probe),await render(prior,probe)),0);
    const full=await render(UTAudio,{type,route:'metro',level:'solo'});
    for(const master of [0,.46,1]){
     const x=await render(UTAudio,{type,route:'basicsMetro',level:'solo',master});
     near(peak(x),.627*1.4*master);near(diff(x,full,master),0);
    }
    for(let i=0;i<4;i++)for(const v of [0,1,53,100]){
     const mix=[0,0,0,0];mix[i]=v;
     near(diff(await render(UTAudio,{type,mix,route:'metro',level:'solo'}),full,v/100),0);
    }
   }
   near(residual,0);near(unchanged,0);near(max,.9326625);
   near(polarityError,0,1e-4);near(loss,0,1e-4);
   console.log('Interpolated zero crossings',polarityError,'decrease',loss);
   near(preMax,max);near(guardError,0);near(stereoError,0);
   console.log('Before guard',preMax,'max guard error',guardError,'L/R error',stereoError);
   if(!(interpolated<.944))throw Error('Intersample peak '+interpolated);
   console.log('PASS bars',comparisons,'max',max,'8x estimate',interpolated,'scaled error',residual,'mixed error',unchanged);
   // The core's uncorrected channel is the mixed-use reference. Every
   // legacy route must apply exactly the existing allowance to this signal.
   for(const rate of rates)for(const bpm of [40,150,240])for(const meter of [2,3,4,6]){
    const opts={type:'core',mix:all,rate,bpm,meter,ticks:UTMetronome.barTicks(meter)};
    const dry=await render(UTAudio,opts);
    for(const [level,gain] of Object.entries({click:1,scaleClick:.84,concurrentClick:.16,
            songClick:.30,reviewClick:.30,basicsClick:.54,basicsSoloClick:1})){
      near(diff(await render(UTAudio,{...opts,route:level}),dry,gain),0,1e-6);
      near(diff(await render(UTAudio,{...opts,route:'metro',level}),dry,gain),0,1e-6);
    }
    const solo=await render(UTAudio,{...opts,route:'metro',level:'solo',tap:true});
    near(diff(await render(UTAudio,{...opts,route:'basicsMetro',level:'solo',master:.64}),solo,.64),0,1e-6);
    if(peak(dry)+.75*.35>=.94||peak(solo)>=.94||interpolatedPeak(solo,rate)>=1)throw Error('Core headroom');
    const step=60*rate/bpm/UTMetronome.ticksPerBeat(meter);
    for(let i=0;i<opts.ticks;i++){
      const pulse=UTMetronome.pulse(i,all,meter);
      if(!pulse)continue;
      const start=Math.round(i*step),end=Math.round((i+pulse.next)*step);
      if(peak(solo.subarray(start,start+Math.floor(rate*.002)))<1e-5)throw Error('Lost onset');
      near(peak(solo.subarray(end-Math.floor(rate*.003),end)),0);
    }
   }
   near(guardError,0);
   console.log('PASS core peak, guard, tails, seven mixed buses and MASTER across rates, meters and tempos');
   // Queue all five clicks before changing the route in both directions.
   for(const type of ['wood','electronic','core'])for(const basics of [false,true]){
    const c=new OfflineAudioContext(1,48000,48000),graph=UTAudio.mixer(c);
    const output=basics?graph.basicsMetro:graph.metro;
    const set=route=>UTAudio.setMetroLevel(c,basics,route);
    set('solo');
    for(const t of [.1,.3,.5,.7,.9])UTAudio.scheduleClick(c,t,{type,role:'accent',output});
    for(const [t,route] of [[.25,'click'],[.43,'solo'],[.44,'click'],[.45,'solo'],[.706,'click'],[.902,'solo']]){
     c.suspend(t).then(()=>{set(route);return c.resume()});
    }
    const data=(await c.startRendering()).getChannelData(0);
    const samples=i=>data.slice(4800+9600*i,9600+9600*i);
    const base=await render(type==='core'?UTAudio:prior,{type});
    const solo=await render(UTAudio,{type,route:'metro',level:'solo'});
    for(const [i,wave] of [solo,base,solo].entries())near(diff(samples(i),wave),0);
    // Web Audio suspension rounds up to the next 128-frame boundary.
    for(const [index,at,duration] of [[3,.706,96],[4,.902,960]]){
     const change=Math.ceil(at*48000/128)*128-(4800+index*9600);
     const expected=base.map((x,i)=>{
      const ramp=Math.max(0,Math.min(1,(i-change)/duration));
      const wet=index===3?1-ramp:ramp;
      return (x+(solo[i]/1.4-x)*wet)*(1+.4*wet);
     });
     near(diff(samples(index),expected),0,1e-6);
    }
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
    near(diff(next,solo),0);
   }
   console.log('PASS prequeued switches, rapid reversal, 2/20 ms ramps mid-click and recovery across silence');
  },history);
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
