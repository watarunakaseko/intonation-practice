const assert = require('node:assert/strict');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const score = require('../basics/score.json');
const url = process.env.UT_TEST_URL || 'http://127.0.0.1:3000/';

(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox']});
 try {
  const page=await browser.newPage();
  const errors=[];
  await page.addInitScript(()=>{
   window.audioInspection={contexts:new Set(),clicks:[]};
   const start=AudioBufferSourceNode.prototype.start;
   const startNote=OscillatorNode.prototype.start;
   OscillatorNode.prototype.start=function(...args){
    window.audioInspection.contexts.add(this.context);
    return startNote.apply(this,args);
   };
   AudioBufferSourceNode.prototype.start=function(...args){
    if (this.buffer?.duration>0 && this.buffer.duration<=.081) {
     window.audioInspection.contexts.add(this.context);
     window.audioInspection.clicks.push(this.buffer.getChannelData(0).slice());
    }
    return start.apply(this,args);
   };
  });
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(url);
  const {planScore,tuningFrequency}=await import('../basics/engine.mjs');
  const plan=planScore(score,{mode:'all',categories:[],keys:[],first:1,last:score.measures.length,law:'auto'});
  const edges=plan.notes.flatMap(note=>[{at:note.attack,note,enter:true},{at:note.release,note,enter:false}])
   .sort((a,b)=>a.at-b.at||Number(a.enter)-Number(b.enter));
  const sounding=new Set();
  let biggest=[];
  for(const edge of edges){
   if(edge.enter)sounding.add(edge.note);else sounding.delete(edge.note);
   if(sounding.size>biggest.length)biggest=[...sounding];
  }
  const equal=midi=>442*2**((midi-69)/12);
  const chord=(root,kind,_law,indices)=>indices.map(i=>root*[1,kind==='minor'?6/5:5/4,3/2][i]);
  const basicsChord=biggest.map(note=>tuningFrequency(note,equal,chord));
  const measures=await page.evaluate(async basicsChord=>{
   const {mixer,scheduleClick,songLevels,levels,presets,setClickVolume,setBasicsLevel,setBasicsMaster,maxClickVolume,previousMaxClickVolume}=window.UTAudio;
   const app=[...document.scripts].find(script=>script.text.includes('const SYNTH_PROFILES=')).text;
   const profiles=JSON.parse(app.match(/const SYNTH_PROFILES=(\{[^\n]+\});/)[1]);
   const instruments=JSON.parse(app.match(/const INSTRUMENT_VOICES=(\[[^\n]+\]);/)[1]);
   const sampleRate=48000;
   const roles=['accent','beat','subdivision'];
   const peak=data=>data.reduce((value,sample)=>Math.max(value,Math.abs(sample)),0);
   const linked=[{time:.45,role:'accent'},{time:.91,role:'beat'},{time:1.17,role:'subdivision'}];
   function context(seconds=1.5,rate=sampleRate){
    return new OfflineAudioContext(1,Math.ceil(seconds*rate),rate);
   }
   // Use the released harmonic coefficients with their original normalization.
   function pitched(c,destination,hz,level,voice='sine',seconds=1.4){
    const source=c.createOscillator(), gain=c.createGain();
    source.frequency.value=hz;
    let wave=profiles[voice];
    if (voice==='organ') wave={real:[0,0,0,0,0,0],imag:[0,.56,.18,.14,.08,.04]};
    if (voice==='vocal') wave={real:Array(6).fill(0),imag:[0,1,.15,.08,.03,.01].map(x=>x/1.27)};
    if (voice.startsWith('inst:')) {
     const model=instruments.find(item=>item.id===voice.slice(5));
     const harmonics=[1,...model.partials],sum=harmonics.reduce((a,b)=>a+b,0);
     wave={real:Array(harmonics.length+1).fill(0),imag:[0,...harmonics.map(value=>value/sum)]};
    }
    if(wave) source.setPeriodicWave(c.createPeriodicWave(Float32Array.from(wave.real),Float32Array.from(wave.imag),{disableNormalization:true}));
    gain.gain.value=level;source.connect(gain);gain.connect(destination);
    source.start(.05);source.stop(seconds);
   }
   const rendered=async context=>(await context.startRendering()).getChannelData(0);
   async function take({notes=[],clicks=[],type='wood',volume=1,guideLevel=1,clickLevel=1,clickPercent=maxClickVolume,
    clickRoute='click',keyboardLevel=1,keyboardTimbre='organ',seconds=1.5,rate=sampleRate,route='shared'}={}){
    const c=context(seconds,rate), master=c.createGain(), graph=mixer(c);
    master.gain.value=guideLevel;master.connect(route==='shared'?graph.output:c.destination);
    setClickVolume(c,clickPercent);
    if(clickRoute==='basicsClick')setBasicsLevel(c,keyboardLevel,keyboardTimbre);
    const send=c.createGain();send.gain.value=clickLevel;send.connect(graph[clickRoute]);
    notes.forEach(note=>pitched(c,master,...note));
    clicks.forEach(({time,role,duration,room})=>scheduleClick(c,time,{type,role,volume,duration,room,output:send}));
    return rendered(c);
   }
   const oldSong=(click)=>.94-.24*click/100;
   async function oldReview(withClick){
    const c=context(),compressor=c.createDynamicsCompressor();
    compressor.threshold.value=-6;
    compressor.knee.value=8;compressor.ratio.value=16;compressor.attack.value=.003;compressor.release.value=.08;
    compressor.connect(c.destination);pitched(c,compressor,442,.70);
    pitched(c,compressor,554,.50);pitched(c,compressor,660,.46);
    if(withClick){
     const source=c.createOscillator(),gain=c.createGain();
     source.frequency.value=1050;gain.gain.setValueAtTime(.18,.45);
     gain.gain.linearRampToValueAtTime(0,.485);
     source.connect(gain);gain.connect(compressor);source.start(.45);source.stop(.485);
    }
    return rendered(c);
   }
   const rms=data=>Math.sqrt(data.reduce((sum,x)=>sum+x*x,0)/data.length);
   const slice=(data,a,b,rate=sampleRate)=>data.slice(Math.round(a*rate),Math.round(b*rate));
   const witnessOff=await oldReview(false), witnessOn=await oldReview(true);
   const reviewDifference=20*Math.log10(rms(slice(witnessOn,.495,.53))/rms(slice(witnessOff,.495,.53)));
   // Verify the click character, timing and tails with the production buffers.
   const results={oldSongDropDb:20*Math.log10(oldSong(100)/oldSong(0)),oldReviewAfterClickDb:reviewDifference,types:{},worstPeak:0,worstResidual:0,checks:0};
   function require(ok,message){if(!ok)throw Error(message)}
   function stable(dry,clicks,mixed){
    let residual=0;
    for(let i=0;i<mixed.length;i++)residual=Math.max(residual,Math.abs(mixed[i]-dry[i]-clicks[i]));
    results.worstPeak=Math.max(results.worstPeak,peak(mixed));
    results.worstResidual=Math.max(results.worstResidual,residual);
    results.checks++;
    require(peak(mixed)<.94,'Unexpected ceiling operation in a normal mix');
    require(residual<.000002,'The mix changed a constituent waveform');
   }
   function projection(data,hz,rate=sampleRate){
    let re=0,im=0;
    for(let i=0;i<data.length;i++){
     const phase=2*Math.PI*hz*i/rate;
     re+=data[i]*Math.cos(phase);im+=data[i]*Math.sin(phase);
    }
    return Math.hypot(re,im)*2/data.length;
   }
   for(const type of presets){
    const click=await take({clicks:linked,type});
    const previousMax=await take({clicks:linked,type,clickPercent:150});
    const oldMax=await take({clicks:linked,type,clickPercent:100});
    const boostError=previousMax.reduce((max,sample,i)=>Math.max(max,Math.abs(sample-oldMax[i]*1.5)),0);
    require(boostError<.000002,'The prior volume range changed: '+boostError);
    const p=linked.map(({time})=>peak(slice(click,time,time+.081)));
    require(p[0]>p[1]&&p[1]>p[2],'Accent, beat and subdivision have the wrong order');
    require(peak(slice(click,.40,.45))<1e-7&&peak(slice(click,.531,.70))<1e-7,'Click onset or tail is outside its slot');
    const region=slice(click,.91,.955);
    results.types[type]={peaks:p.map(x=>+x.toFixed(4)),overlap880:+projection(region,880).toFixed(6)};
    const quiet=await take({clicks:linked,type,volume:.35});
    require(Math.abs(peak(quiet)/peak(click)-.35)<.00001,'Click level is not independent and linear');
    const off=await take({clicks:linked,type,clickLevel:0});
    require(peak(off)===0,'Click master mute is not silent');
    for(const voice of ['brass','clarinet','flute','organ','vocal','inst:altoFlute','inst:trumpet']){
     const chord=[442,442*5/4,442*3/2].map(hz=>[hz,.25,voice]);
     for(const notes of [[[442,.75,voice]],chord]){
      const dry=await take({notes,guideLevel:levels.reference,route:'direct'});
      stable(dry,click,await take({notes,guideLevel:levels.reference,clicks:linked,type}));
     }
    }
   }
   require(results.types.wood.overlap880<.5*results.types.electronic.overlap880,'Wood click still concentrates at 880 Hz');
   require(results.types.claves.overlap880<.5*results.types.electronic.overlap880,'Claves click still concentrates at 880 Hz');
   results.ensembleDb=[];
   for(const rate of [44100,48000,96000])for(const duration of [.82*60/240/12,.032,.045]){
    const clicks=linked.map(click=>({...click,duration}));
    for(const type of presets){
     const options={clicks,type,rate};
     const prior=await take({...options,clickPercent:150});
     const middle=await take({...options,clickPercent:175});
     const full=await take({...options,clickPercent:previousMaxClickVolume});
     const db=linked.map(({time,role})=>{
      const clip=samples=>slice(samples,time,time+.050,rate);
      const before=clip(prior), mid=clip(middle), after=clip(full);
      const increase=20*Math.log10(rms(after)/rms(before));
      const halfway=20*Math.log10(rms(mid)/rms(before));
      require(Math.abs(halfway-increase/2)<.015,'Uneven increase across the ensemble volume range');
      require(peak(after)<=peak(before)+.000002,'Ensemble playback exceeded the previous peak for '+role);
      require(peak(clip(full).slice(Math.ceil(duration*rate)+1))<.000002,'Ensemble click exceeded its scheduled duration');
      return increase;
     });
     require(Math.max(...db)-Math.min(...db)<.015,'Ensemble boost changed the role balance');
     require(db[0]>= (duration<.02?3.8:5) && db[0]<=6.015,'Unexpected ensemble boost for '+type+' at '+rate);
     results.ensembleDb.push({rate,duration,type,db:+db[0].toFixed(2)});
    }
   }
   const dbRange={metronome:[],dense:[],basics:[],basicsFull:[],basicsClarinet:[],song:[],review:[]};
   for(const rate of [44100,48000,96000])for(const type of presets){
    const short=.82*60/240/12;
    for(const [mode,clickRoute,keyboardLevel,duration,room] of [
     ['metronome','click',1,.045,.075],['dense','click',1,short,short],
     ['basics','basicsClick',.65,.045,.075],['basicsFull','basicsClick',1,.045,.075],
     ['basicsClarinet','basicsClick',1,.045,.075],
     ['song','songClick',1,.032,.075],['review','reviewClick',1,.035,.075]
    ]){
     const clicks=linked.map(click=>({...click,duration,room}));
     const keyboardTimbre=mode==='basicsClarinet'?'clarinet':'organ';
     const options={clicks,rate,type,clickRoute,keyboardLevel,keyboardTimbre};
     const prior=await take({...options,clickPercent:previousMaxClickVolume});
     const full=await take(options);
     const db=linked.map(({time})=>{
      const before=slice(prior,time,time+.082,rate), after=slice(full,time,time+.082,rate);
      require(peak(after.slice(Math.ceil(room*rate)+1))<.000002,'The louder click crossed its free interval');
      return 20*Math.log10(rms(after)/rms(before));
     });
     require(Math.max(...db)-Math.min(...db)<.015,'The louder click changed the role balance for '+mode);
     dbRange[mode].push(...db);
     if(mode==='metronome')require(db[0]>=9&&db[0]<=11.1,'The maximum did not reach about 10 dB');
     if(mode==='dense')require(db[0]>=6,'The fast subdivision did not gain at least 6 dB');
     if(mode==='basicsClarinet')require(.665+peak(full)<.94,'The loudest score timbre has insufficient headroom');
    }
   }
   results.projectionDb=Object.fromEntries(Object.entries(dbRange).map(([key,values])=>[key,
    [Math.min(...values),Math.max(...values)].map(value=>+value.toFixed(2))]));
   for(const clickRoute of ['click','songClick','reviewClick']){
    const original=await take({clicks:linked,clickRoute,clickPercent:100});
    const quiet=await take({clicks:linked,clickRoute,clickPercent:1});
    const mute=await take({clicks:linked,clickRoute,clickPercent:0});
    require(Math.abs(peak(quiet)/peak(original)-.01)<1e-6,'Quiet range no longer matches prior gain');
    require(peak(mute)===0,'Click master no longer mutes every route');
   }
   // Song guide slider retains its level for all click volumes and states.
   for(const guide of [35,80,100]){
    require(songLevels(guide,100,true).guide===songLevels(guide,0,false).guide,'Song changes guide level with click volume');
    const notes=[[442,levels.songNote,'vocal']],guideLevel=songLevels(guide,0,false).guide;
    for(const clickLevel of [0,.45,1]){
     stable(await take({notes,guideLevel,route:'direct'}),await take({clicks:linked,clickLevel,clickRoute:'songClick'}),
       await take({notes,guideLevel,clicks:linked,clickLevel,clickRoute:'songClick'}));
    }
   }
   const keys=Array.from({length:88},(_,i)=>[440*2**((i-48)/12),.75/88,'inst:trumpet']);
   stable(await take({notes:keys,guideLevel:levels.reference,route:'direct'}),await take({clicks:linked}),
    await take({notes:keys,guideLevel:levels.reference,clicks:linked}));
   const keyboard=basicsChord.map(hz=>[hz,.24,'organ']);
   for(const voice of ['organ','clarinet','vocal'])for(const keyboardLevel of [.65,1]){
    const notes=basicsChord.map(hz=>[hz,.24,voice]);
    const guideLevel=levels.reference*keyboardLevel;
    const options={clicks:linked,clickRoute:'basicsClick',keyboardLevel,keyboardTimbre:voice};
    stable(await take({notes,guideLevel,route:'direct'}),await take(options),
     await take({notes,guideLevel,...options}));
   }
   results.basicsPolyphony=basicsChord.length;
   async function mixWithMaster(level){
    const c=context(), graph=mixer(c), keyboardGate=c.createGain(), reference=c.createGain();
    reference.gain.value=levels.reference;reference.connect(graph.output);
    setClickVolume(c,maxClickVolume);setBasicsLevel(c,1,'organ');
    if(level===null){
     graph.basicsClick.disconnect();
     graph.basicsClick.connect(graph.output);
    }else{
     keyboardGate.connect(reference);
     setBasicsMaster(c,keyboardGate,level,true);
    }
    keyboard.forEach(note=>pitched(c,level===null?reference:keyboardGate,...note));
    for(const {time,role} of linked)scheduleClick(c,time,{role,output:graph.basicsClick});
    return rendered(c);
   }
   const previousMaster=await mixWithMaster(null);
   for(const level of [0,.01,.5,1]){
    const samples=await mixWithMaster(level);
    require(samples.every((sample,i)=>Math.abs(sample-previousMaster[i]*level)<.000002),'MASTER changed the mix ratio at '+level);
   }
   const live=context(), gate=live.createGain();
   gate.connect(mixer(live).output);
   pitched(live,gate,442,.3);
   const muteAt=.4,restoreAt=.8;
   const mute=live.suspend(muteAt).then(()=>{setBasicsMaster(live,gate,0);return live.resume()});
   const restore=live.suspend(restoreAt).then(()=>{setBasicsMaster(live,gate,1);return live.resume()});
   const output=await rendered(live);
   await Promise.all([mute,restore]);
   require(peak(slice(output,.49,.79))<1e-7&&peak(slice(output,.85,1.00))>.29,'MASTER mute or recovery failed during sustained playback');
   results.masterChecks=5;
   const preMaster=await take({notes:keyboard,route:'direct'});
   results.oldBasicsPeakBeforeMaster=peak(preMaster);
   let oldColoration=0;
   for(const sample of preMaster){
    const input=Math.min(1,Math.abs(sample));
    const shaped=input<=.80?input:.80+.18*Math.tanh((input-.80)/.18);
    oldColoration=Math.max(oldColoration,Math.abs(Math.abs(sample)-shaped)*.35);
   }
   results.oldBasicsWaveformDifference=oldColoration;

   // Upper budget of recorded voice, selected drone and scale plus click.
   const review=[[300,levels.reviewVoice],[442,levels.reviewDrone,'flute'],[550,levels.reviewScale,'flute']];
   stable(await take({notes:review,route:'direct'}),await take({clicks:linked,volume:levels.reviewClick,clickRoute:'reviewClick'}),
    await take({notes:review,clicks:linked,volume:levels.reviewClick,clickRoute:'reviewClick'}));
   // Compare the maximums independently of whether the signals' peaks happen to
   // coincide in a particular recording. Song and review retain fixed headroom.
   results.gainComparison={};
   const worstSong=peak(await take({notes:[[442,levels.songGuide,'flute']],route:'direct'}));
   const instrumentPeak=worstSong/levels.songGuide;
   const worstReview=levels.reviewVoice+(levels.reviewDrone+levels.reviewScale)*instrumentPeak;
   for(const [clickRoute,dryPeak,volume] of [['songClick',worstSong,1],['reviewClick',worstReview,levels.reviewClick]]){
    const before=peak(await take({clicks:linked,volume,clickRoute,clickPercent:150}));
    const after=peak(await take({clicks:linked,volume,clickRoute}));
    results.gainComparison[clickRoute]={previousMax:dryPeak+before,x1_5:dryPeak+before*1.5,
     x2:dryPeak+before*2,selected:dryPeak+after,ratio:after/before};
    require(dryPeak+after<.94,'Static output budget could trigger the peak guard');
    require(after<=before+.000002,'Ensemble peak exceeded the previous one in '+clickRoute);
   }
   for(const type of presets){
    const notes=[[442,levels.songGuide,'flute']];
    stable(await take({notes,route:'direct'}),await take({clicks:linked,clickRoute:'songClick',type}),
     await take({notes,clicks:linked,clickRoute:'songClick',type}));
   }
   const unusual=await take({notes:[[442,3]],clicks:linked});
   require(peak(unusual)<1&&peak(unusual)>.97,'Output ceiling does not bound overloads');
   results.overloadPeak=peak(unusual);
   // A faster tempo or newly enabled subdivision must preserve the next onset.
   const retimed=context(.4), stream=new Set();
   setClickVolume(retimed,maxClickVolume);
   const downbeat=scheduleClick(retimed,.1,{role:'accent',stream});
   stream.add(downbeat);
   const next=scheduleClick(retimed,.121,{role:'subdivision',duration:.017,room:.017,stream});
   require(downbeat.end===.121&&next.start===.121,'Retiming moved the next onset or left a tail across it');
   const retimedWave=await rendered(retimed);
   require(peak(slice(retimedWave,.121,.135))>.15&&peak(slice(retimedWave,.140,.200))<.000002,
    'Retiming muted the subdivision or left an audible tail');
   // Stress the actual click generator and summing path over extended sessions.
   for(const bpm of [40,80,240]){
    const seconds=66,rate=44100,interval=60/bpm/4;
    const clicks=Array.from({length:Math.floor(65/interval)},(_,i)=>({
     time:.25+i*interval,role:roles[i%16===0?0:i%4===0?1:2],duration:interval*.82,room:interval*.82}));
    const notes=[[442,.75,'clarinet',65.9]];
    const dry=await take({notes,guideLevel:.35,seconds,rate,route:'direct'});
    const pulse=await take({clicks,seconds,rate,type:'wood'});
    const mixed=await take({notes,clicks,guideLevel:.35,seconds,rate,type:'wood'});
    stable(dry,pulse,mixed);
    for(const {time} of clicks)require(peak(slice(pulse,time,time+.006,rate))>.04,'Missed click at '+bpm+' BPM');
   }
   return results;
  },basicsChord);
  console.log(JSON.stringify(measures,null,2));
  assert(measures.oldSongDropDb<-2);
  await page.locator('#utSplash').waitFor({state:'hidden'});
  await page.locator('#metroOpen').click();
  assert.equal(await page.locator('#clickVolume').inputValue(),'100');
  assert.equal(await page.locator('#metroMix0').inputValue(),'80');
  await page.getByText('クリック音を聴き比べる',{exact:true}).click();
  await page.locator('#clickSampleWith').selectOption('chord');
  for(const candidate of ['electronic','wood','claves']) {
   await page.locator('[data-click-sample='+candidate+']').click();
   assert(await page.locator('#clickSampleStop').isEnabled());
   await page.locator('#clickSampleStop').click();
  }
  await page.locator('#clickTimbre').selectOption('wood');
  await page.locator('#clickVolume').fill('300');
  await page.reload();
  await page.locator('#utSplash').waitFor({state:'hidden'});
  await page.locator('#metroOpen').click();
  assert.equal(await page.locator('#clickTimbre').inputValue(),'wood');
  assert.equal(await page.locator('#clickVolume').inputValue(),'300');
  await page.locator('#metroToggle').click();
  await page.waitForFunction(()=>window.audioInspection.clicks.length>0);
  const mixLevels=()=>page.evaluate(()=>{
   const [context]=window.audioInspection.contexts;
   const graph=window.UTAudio.mixer(context);
   return [graph.click,graph.songClick,graph.reviewClick].map(node=>node.gain.value);
  });
  assert.deepEqual((await mixLevels()).map(gain=>+gain.toFixed(2)),[3.15,1.2,1.1]);
  await page.locator('#clickVolume').fill('75');
  await page.waitForFunction(()=>{
   const [context]=window.audioInspection.contexts;
   return Math.abs(window.UTAudio.mixer(context).click.gain.value-.75)<.00001;
  });
  assert.deepEqual((await mixLevels()).map(gain=>+gain.toFixed(2)),[.75,.75,.75]);
  await page.locator('#clickVolume').fill('300');
  assert.equal(await page.evaluate(()=>window.audioInspection.contexts.size),1);
  assert.equal(await page.evaluate(()=>window.audioInspection.clicks[0].length===
   Math.floor([...window.audioInspection.contexts][0].sampleRate*.075)),true);
  await page.locator('#metroToggle').click();
  await page.locator('#metroClose').click();
  const clearClicks=()=>page.evaluate(()=>{window.audioInspection.clicks.length=0});
  const usesWood=()=>page.waitForFunction(()=>{
   const buffer=window.audioInspection.clicks[0], [context]=window.audioInspection.contexts;
   return buffer?.length===Math.floor(context.sampleRate*.075);
  });
  await clearClicks();
  await page.locator('[data-screen=basics]').click();
  await page.locator('[data-b=all]').click();
  await page.locator('[data-b=play]').click();
  await usesWood();
  await page.locator('[data-b=stop]').click();
  await page.locator('#homeToggle').click();
  await clearClicks();
  await page.locator('[data-screen=song]').click();
  await page.locator('#songSetup [data-song-range=written]').click();
  await page.locator('#songPlay:enabled').click();
  await usesWood();
  await page.locator('#songPlay').click();
  await page.locator('#homeToggle').click();
  await clearClicks();
  await page.locator('[data-screen=staff]').click();
  await page.locator('#staffScaleMode').click();
  await page.locator('#scalePlay').click();
  await usesWood();
  await page.locator('#scaleStop').click();
  await page.locator('#homeToggle').click();
  await clearClicks();
  await page.locator('[data-screen=solfege]').click();
  await page.locator('#studyRhythm').click();
  await page.locator('#rhythmChooseNormal').click();
  await page.locator('#rhythmStart').click();
  await usesWood();
  assert.equal(await page.evaluate(()=>window.audioInspection.contexts.size),1);
  assert.deepEqual(errors,[]);
  console.log('PASS comparison UI, settings and shared audio in metronome, ULTRA BASICS, song, scale and rhythm');
 } finally {await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
