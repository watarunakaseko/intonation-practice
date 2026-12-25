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
    if(this.context instanceof AudioContext)window.audioInspection.contexts.add(this.context);
    return startNote.apply(this,args);
   };
   AudioBufferSourceNode.prototype.start=function(...args){
    if (this.context instanceof AudioContext&&this.buffer?.duration>0&&this.buffer.duration<=.081) {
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
  for(const type of ['electronic','wood','core']){
  const measures=await page.evaluate(async ({basicsChord,type})=>{
   const {mixer,songLevels,levels,setBasicsMaster,durations}=window.UTAudio;
   const clickDuration=durations[type],scheduleClick=(c,time,options)=>UTAudio.scheduleClick(c,time,{...options,type});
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
   async function take({notes=[],clicks=[],volume=1,guideLevel=1,clickLevel=1,
    clickRoute='click',seconds=1.5,rate=sampleRate,route='shared'}={}){
    const c=context(seconds,rate), master=c.createGain(), graph=mixer(c);
    master.gain.value=guideLevel;master.connect(route==='shared'?graph.output:c.destination);
    const send=c.createGain();send.gain.value=clickLevel;send.connect(graph[clickRoute]);
    notes.forEach(note=>pitched(c,master,...note));
    clicks.forEach(({time,role,duration,pulse})=>scheduleClick(c,time,{role,volume,duration,pulse,output:send}));
    return rendered(c);
   }
   const slice=(data,a,b,rate=sampleRate)=>data.slice(Math.round(a*rate),Math.round(b*rate));
   const results={types:{},worstPeak:0,worstResidual:0,checks:0};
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
   for(const rate of [44100,48000,96000])for(const standard of [clickDuration,.017]){
    const clicks=linked.map(click=>({...click,duration:standard}));
    const click=await take({clicks,rate});
    const peaks=linked.map(({time})=>peak(slice(click,time,time+standard+.001,rate)));
    require(peaks[0]>peaks[1]&&peaks[1]>peaks[2],'Accent, beat and subdivision are out of order');
    for(const {time} of linked){
     require(peak(slice(click,time-.007,time,rate))<.000002,'Click onset moved');
     require(peak(slice(click,time+standard+.001,time+.11,rate))<.000002,'Click exceeded its interval');
    }
    results.types[rate+':'+standard]=peaks;
    for(const clickRoute of ['click','scaleClick','basicsClick','basicsSoloClick','songClick','reviewClick','concurrentClick']){
     const full=await take({clicks,clickRoute,rate});
     for(const volume of [0,.01,.35,.65]){
      const quiet=await take({clicks,clickRoute,volume,rate});
      require(quiet.every((sample,i)=>Math.abs(sample-volume*full[i])<.000002),'Fader changed the click shape');
     }
    }
   }
   const click=await take({clicks:linked});
   for(const voice of ['brass','clarinet','flute','organ','vocal','inst:altoFlute','inst:trumpet']){
    const chord=[442,442*5/4,442*3/2].map(hz=>[hz,.25,voice]);
    for(const notes of [[[442,.75,voice]],chord]){
     const dry=await take({notes,guideLevel:levels.reference,route:'direct'});
     stable(dry,click,await take({notes,guideLevel:levels.reference,clicks:linked}));
    }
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
   const full=linked.map((event,i)=>({...event,pulse:UTMetronome.pulse([0,12,3][i],[100,100,100,100],4)}));
   const fullClick=await take({clicks:full});
   require(peak(fullClick)+.75*levels.reference<.94,'Full faders left no reference headroom');
   stable(await take({notes:keys,guideLevel:levels.reference,route:'direct'}),fullClick,
    await take({notes:keys,guideLevel:levels.reference,clicks:full}));
   const keyboard=basicsChord.map(hz=>[hz,.24,'organ']);
   for(const voice of ['organ','clarinet','vocal'])for(const keyboardLevel of [.65,1]){
    const notes=basicsChord.map(hz=>[hz,.24,voice]);
    const guideLevel=levels.reference*keyboardLevel;
    const options={clicks:full,clickRoute:'basicsClick'};
    stable(await take({notes,guideLevel,route:'direct'}),await take(options),
     await take({notes,guideLevel,...options}));
   }
   results.basicsPolyphony=basicsChord.length;
   async function mixWithMaster(level){
    const c=context(), graph=mixer(c), keyboardGate=c.createGain(), reference=c.createGain();
    reference.gain.value=levels.reference;reference.connect(graph.output);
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
   const [song,reviewAtPeak,solo]=await Promise.all([
    take({clicks:linked,clickRoute:'songClick'}),
    take({clicks:linked,clickRoute:'reviewClick',volume:levels.reviewClick}),
    take({clicks:linked,clickRoute:'basicsSoloClick'})
   ]);
   require(levels.songGuide+peak(song)<.94,'Song minimum headroom');
   require(levels.reviewVoice+levels.reviewDrone+levels.reviewScale+peak(reviewAtPeak)<.94,'Review minimum headroom');
   require(solo.every((sample,i)=>sample===click[i]),'Score solo differs at MASTER 100%');
   results.fixedClickPeaks={standard:peak(click),song:peak(song),review:peak(reviewAtPeak),basics:peak(await take({clicks:linked,clickRoute:'basicsClick'}))};
   const songNotes=[[442,levels.songGuide,'flute']];
   stable(await take({notes:songNotes,route:'direct'}),song,
    await take({notes:songNotes,clicks:linked,clickRoute:'songClick'}));
   const unusual=await take({notes:[[442,3]],clicks:linked});
   require(peak(unusual)<1&&peak(unusual)>.97,'Output ceiling does not bound overloads');
   results.overloadPeak=peak(unusual);
   // A faster tempo or newly enabled subdivision must preserve the next onset.
   const retimed=context(.4), stream=new Set();
   const downbeat=scheduleClick(retimed,.1,{role:'accent',stream});
   stream.add(downbeat);
   const next=scheduleClick(retimed,.121,{role:'subdivision',duration:.017,stream});
   require(downbeat.end===.121&&next.start===.121,'Retiming moved the next onset or left a tail across it');
   const retimedWave=await rendered(retimed);
   require(peak(slice(retimedWave,.121,.135))>.15&&peak(slice(retimedWave,.140,.200))<.000002,
    'Retiming muted the subdivision or left an audible tail');
   // Stress the actual click generator and summing path over extended sessions.
   for(const bpm of [40,80,240]){
    const seconds=66,rate=44100,interval=60/bpm/4;
    const clicks=Array.from({length:Math.floor(65/interval)},(_,i)=>({
     time:.25+i*interval,role:roles[i%16===0?0:i%4===0?1:2],duration:interval*.82}));
    const notes=[[442,.75,'clarinet',65.9]];
    const dry=await take({notes,guideLevel:.35,seconds,rate,route:'direct'});
    const pulse=await take({clicks,seconds,rate});
    const mixed=await take({notes,clicks,guideLevel:.35,seconds,rate});
    stable(dry,pulse,mixed);
    for(const {time} of clicks)require(peak(slice(pulse,time,time+.006,rate))>.04,'Missed click at '+bpm+' BPM');
   }
   return results;
  },{basicsChord,type});
  console.log(type,JSON.stringify(measures,null,2));
  }
  await page.locator('#utSplash').waitFor({state:'hidden'});
  await page.locator('#metroOpen').click();
  await page.locator('#metroToggle').click();
  const usesColor=type=>page.waitForFunction(type=>{
   const buffer=window.audioInspection.clicks[0], [audio]=window.audioInspection.contexts;
   if(!buffer||buffer.length!==Math.floor(audio.sampleRate*UTAudio.durations[type]))return false;
   const offline=new OfflineAudioContext(1,4096,audio.sampleRate);
   return ['accent','beat','subdivision'].some(role=>{
    const expected=UTAudio.scheduleClick(offline,0,{type,role}).osc.buffer.getChannelData(0);
    return expected.every((sample,i)=>sample===buffer[i]);
   });
  },type);
  await usesColor('core');
  await page.locator('#metroToggle').click();
  await page.locator('#metroClose').click();
  const clearClicks=()=>page.evaluate(()=>{window.audioInspection.clicks.length=0});
  await clearClicks();
  await page.locator('[data-screen=basics]').click();
  await page.locator('[data-b=all]').click();
  await page.locator('[data-b=play]').click();
  await usesColor('electronic');
  await page.locator('[data-b=stop]').click();
  await page.locator('#homeToggle').click();
  await clearClicks();
  await page.locator('[data-screen=song]').click();
  await page.locator('#songSetup [data-song-range=written]').click();
  await page.locator('#songPlay:enabled').click();
  await usesColor('wood');
  await page.locator('#songPlay').click();
  await page.locator('#homeToggle').click();
  await clearClicks();
  await page.locator('[data-screen=staff]').click();
  await page.locator('#staffScaleMode').click();
  await page.locator('#scalePlay').click();
  await usesColor('wood');
  await page.locator('#scaleStop').click();
  await page.locator('#homeToggle').click();
  await clearClicks();
  await page.locator('[data-screen=solfege]').click();
  await page.locator('#studyRhythm').click();
  await page.locator('#rhythmChooseNormal').click();
  await page.locator('#rhythmStart').click();
  await usesColor('wood');
  assert.equal(await page.evaluate(()=>window.audioInspection.contexts.size),1);
  assert.deepEqual(errors,[]);
  console.log('PASS mode-specific click audio in metronome, ULTRA BASICS, song, scale and rhythm');
 } finally {await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
