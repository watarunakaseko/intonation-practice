const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {mkdirSync, writeFileSync} = require('node:fs');
const path = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const score = require('../basics/score.json');

const url = process.env.UT_TEST_URL || 'http://127.0.0.1:3000/';
const releases = {
  '1.5.2':'4cdd75b', '1.5.3':'883e420', '1.5.4':'8f7d8fa', '1.5.5':'d858627',
  '1.5.6':'255080e', '1.6.0':'f4a0e5e', '1.6.1':'b6d7bbb', '1.6.2':'1b606aa',
  '1.6.3':'b93b4ca', '1.6.4':'8d7068a', '1.6.5':'165d0ca', '1.6.6':'ac630d5','1.7.13':'9d75d5b'
};
const preview = process.env.UT_AUDIO_SAMPLES;
const rate = 48000;
function wav(samples) {
  const file = Buffer.alloc(44 + 2*samples.length);
  file.write('RIFF'); file.writeUInt32LE(file.length-8,4); file.write('WAVEfmt ',8);
  file.writeUInt32LE(16,16); file.writeUInt16LE(1,20); file.writeUInt16LE(1,22);
  file.writeUInt32LE(rate,24); file.writeUInt32LE(2*rate,28);
  file.writeUInt16LE(2,32); file.writeUInt16LE(16,34);
  file.write('data',36); file.writeUInt32LE(file.length-44,40);
  samples.forEach((sample,i)=>file.writeInt16LE(Math.round(sample*32767),44+2*i));
  return file;
}

(async()=>{
  const engines = Object.fromEntries(Object.entries(releases).map(([version,commit])=>
    [version,execFileSync('git',['show',commit+':audio/engine.js'],{cwd:path.join(__dirname,'..'),encoding:'utf8'})]));
  const {planScore,tuningFrequency} = await import('../basics/engine.mjs');
  const plan = planScore(score,{mode:'all',categories:[],keys:[],first:1,last:score.measures.length,law:'auto'});
  const group = plan.notes.reduce((largest,note)=>{
    const active=plan.notes.filter(other=>other.attack<=note.attack&&other.release>note.attack);
    return active.length>largest.length?active:largest;
  },[]);
  const equal = midi=>442*2**((midi-69)/12);
  const just = (root,kind,_law,indices)=>indices.map(i=>root*[1,kind==='minor'?6/5:5/4,3/2][i]);
  const keyboard = group.map(note=>tuningFrequency(note,equal,just));
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox']});
  try {
    const page = await browser.newPage({serviceWorkers:'block'});
    await page.goto(url);
    const result = await page.evaluate(async ({engines, rate, keyboard, exportSamples})=>{
      const lib = Object.fromEntries(Object.entries(engines).map(([version,source])=>{
        const sandbox={};new Function('window',source)(sandbox);return [version,sandbox.UTAudio];
      }));
      lib.preview=window.UTAudio;
      const app=[...document.scripts].find(script=>script.text.includes('const SYNTH_PROFILES=')).text;
      const profiles=JSON.parse(app.match(/const SYNTH_PROFILES=(\{[^\n]+\});/)[1]);
      const instruments=JSON.parse(app.match(/const INSTRUMENT_VOICES=(\[[^\n]+\]);/)[1]);
      const duration=2.5;
      const windows=[.30,.803,1.306,1.809];
      const normal=windows.map((at,i)=>({at,role:i?'beat':'accent',tick:.503/12,room:.075}));
      const max=data=>data.reduce((peak,sample)=>Math.max(peak,Math.abs(sample)),0);
      const rms=data=>Math.sqrt(data.reduce((power,sample)=>power+sample*sample,0)/data.length);
      const segment=(data,from,to)=>data.subarray(Math.round(from*rate),Math.round(to*rate));
      const db=(a,b)=>20*Math.log10(a/b);
      const projection=(data,hz)=>{
        let re=0,im=0;
        for(let i=0;i<data.length;i++){
          const phase=2*Math.PI*hz*i/rate;
          const window=.5-.5*Math.cos(2*Math.PI*i/(data.length-1));
          re+=window*data[i]*Math.cos(phase);im+=window*data[i]*Math.sin(phase);
        }
        return 4*Math.hypot(re,im)/data.length;
      };
      function pitched(c,output,[hz,level,voice]){
        const source=c.createOscillator(),gain=c.createGain();
        source.frequency.value=hz;
        let wave=profiles[voice];
        if(voice==='organ') wave={real:Array(6).fill(0),imag:[0,.56,.18,.14,.08,.04]};
        if(voice==='vocal') wave={real:Array(6).fill(0),imag:[0,1,.15,.08,.03,.01].map(x=>x/1.27)};
        if(voice.startsWith('inst:')){
          const model=instruments.find(item=>item.id===voice.slice(5));
          const midi=Math.round(69+12*Math.log2(hz/442));
          const color=2**(-.20*(midi-model.midi)/12);
          const harmonics=[1,...model.partials].map((x,i)=>i===0?1:(i+1)*hz*1.02>rate*.46?0:Math.min(.82,x*color**Math.log2(i+1)));
          const total=harmonics.reduce((sum,x)=>sum+x,0);
          wave={real:Array(harmonics.length+1).fill(0),imag:[0,...harmonics.map(x=>x/total)]};
        }
        if(wave) source.setPeriodicWave(c.createPeriodicWave(Float32Array.from(wave.real),Float32Array.from(wave.imag),{disableNormalization:true}));
        gain.gain.setValueAtTime(0,.04);gain.gain.linearRampToValueAtTime(level,.075);
        gain.gain.setValueAtTime(level,2.35);gain.gain.linearRampToValueAtTime(0,2.4);
        source.connect(gain);gain.connect(output);source.start(.04);source.stop(2.4);
      }
      const spoken=window.UTSpokenCount;
      for(const lang of ['ja','en'])spoken.preload(lang);
      for(let i=0;i<100&&(!spoken.ready('ja')||!spoken.ready('en'));i++)await new Promise(resolve=>setTimeout(resolve,25));
      async function render(version,{notes=[],clicks=[],type='electronic',percent=300,route='click',
        master=1,keyboardLevel=1,voice,voiceLevel=100,volume=1,raw=false}={}){
        const api=lib[version],c=new OfflineAudioContext(1,duration*rate,rate),mix=api.mixer(c);
        const tone=c.createGain(),keyboardGate=c.createGain();
        tone.gain.value=api.levels.reference*keyboardLevel;
        keyboardGate.connect(tone);tone.connect(raw?c.destination:mix.output);
        const basics=route.startsWith('basics');
        api.setClickVolume?.(c,percent);
        if(basics)api.setBasicsLevel?.(c,keyboardLevel,'clarinet');
        if(basics)api.setBasicsMaster?.(c,keyboardGate,master,true);
        notes.forEach(note=>pitched(c,keyboardGate,note));
        const output=mix[route]??mix.basicsClick??mix.click, stream=new Set();
        const voices=voice?spoken.prepare(voice,voiceLevel,.503,4):null;
        if(voice&&!voices)throw Error('Count audio did not load');
        for(const [i,{at,role,tick,room}] of clicks.entries()){
          const click=api.scheduleClick(c,at,{role,type,volume,duration:version==='preview'?room:.82*tick,room,output,stream});
          if(click)stream.add(click);
          if(voices)spoken.schedule(c,voices,at,i+1,.503,basics?mix.basicsMaster:mix.output);
        }
        return (await c.startRendering()).getChannelData(0);
      }
      function layersSet(bpm,layers){
        const gap=60/bpm/12, divisions=[12,6,4,3];
        return Array.from({length:Math.floor(1.75/gap)},(_,i)=>i).filter(i=>layers.some(layer=>i%divisions[layer]===0))
          .map(i=>({at:.3+i*gap,role:i%48===0?'accent':i%12===0?'beat':'subdivision',tick:gap,
            room:Math.min(.075,gap*.82*Math.min(...layers.map(layer=>divisions[layer]-i%divisions[layer])))}));
      }
      const ref=[[440,.75,'clarinet']];
      const chord=(ratios,voice)=>ratios.map(ratio=>[442*ratio,.25,voice]);
      const basics=keyboard.map(hz=>[hz,.24,'clarinet']);
      const metrics={}, samples={};
      async function measure(version,{notes=ref,clicks=normal,...options},save){
        const [dry,click,mix]=await Promise.all([
          render(version,{...options,notes,raw:true}),
          render(version,{...options,clicks}),
          render(version,{...options,notes,clicks})
        ]);
        const isolated=mix.map((sample,i)=>sample-click[i]);
        const last=clicks.at(-1).at;
        const part=data=>segment(data,last+.007,last+.065);
        const after=data=>segment(data,last+.080,last+.140);
        if(save&&exportSamples)samples[save]=Array.from(mix);
        return {
          peak:max(mix), clickPeak:max(click), clickRms:rms(click),
          clickError:max(isolated.map((sample,i)=>sample-dry[i])),
          duringDb:notes.length?db(rms(part(isolated)),rms(part(dry))):null,
          afterDb:notes.length?db(rms(after(isolated)),rms(after(dry))):null,
          clickAt880:projection(part(click),880), mixedAt880:projection(part(mix),880),
          dryAt880:projection(part(dry),880), isolatedAt880:projection(part(isolated),880)
        };
      }
      for(const version of Object.keys(lib)){
        const maxVolume=lib[version].maxClickVolume??100;
        const percentages=[100,150,200,250,300].filter(x=>x<=maxVolume);
        if(!percentages.includes(maxVolume))percentages.push(maxVolume);
        metrics[version]={maxVolume,electronic:{}};
        for(const percent of percentages){
          const sample=version==='preview'?'preview-reference':
            version==='1.6.6'?'1.6.6-'+percent+'-reference':
            version==='1.5.5'&&percent===300?'1.5.5-reference':null;
          metrics[version].electronic[percent]=await measure(version,{percent},sample);
        }
      }
      const checks=[];
      for(const version of ['1.5.5','1.6.6','preview']){
        const cases={
          just:{notes:chord([1,1.25,1.5],'brass')},
          equal:{notes:chord([1,2**(4/12),2**(7/12)],'inst:bbClarinet')},
          organ:{notes:[[442,.75,'organ']]}, flute:{notes:[[442,.75,'flute']]},
          solo:{notes:[],route:version==='1.5.5'?'click':'basicsSoloClick'},
          basics:{notes:basics,route:'basicsClick'},
          'count-off':{notes:ref}, scale:{notes:ref,route:'scaleClick'},
          song:{notes:ref,route:'songClick'},
          review:{notes:ref,route:'reviewClick'},
          concurrent:{notes:ref,route:'concurrentClick'}
        };
        if(version!=='1.5.5')Object.assign(cases,{
          'basics-soft':{notes:basics,route:'basicsClick',master:.46,keyboardLevel:.65,volume:.54},
          'solo-soft':{notes:[],route:'basicsSoloClick',master:.46},
          'count-ja':{notes:[],route:'basicsClick',voice:'ja'},
          'count-en':{notes:ref,voice:'en',voiceLevel:75},
          'count-with-tone':{notes:ref,voice:'ja'}
        });
        for(const [name,options] of Object.entries(cases)){
          metrics[version][name]=await measure(version,options,
            ['basics','solo','count-ja'].includes(name)?version+'-'+name:null);
          checks.push(metrics[version][name]);
        }
        for(const type of ['electronic','wood','claves'])for(const bpm of [40,240]){
          for(const layers of [[0],[1],[2],[3],[0,1,2,3]]){
            const clicks=layersSet(bpm,layers);
            if(version==='preview'&&type==='claves')continue;
            checks.push(await measure(version,{type,clicks,notes:type==='wood'?[[442,.75,'organ']]:ref}));
          }
        }
      }
      if(exportSamples){
        samples['reference-only']=Array.from(await render('preview',{notes:ref}));
        for(const version of ['1.6.6','preview']){
          samples[version+'-layers']=Array.from(await render(version,{notes:ref,clicks:layersSet(240,[0,1,2,3])}));
        }
      }
      // Exercise the production volume updates on an already-sounding note.
      const live=new OfflineAudioContext(1,duration*rate,rate), dry=new OfflineAudioContext(1,duration*rate,rate);
      const api=lib.preview, graph=api.mixer(live);
      pitched(live,graph.output,[442,.26,'clarinet']);pitched(dry,dry.destination,[442,.26,'clarinet']);
      const changes=[];
      for(const [at,volume] of [[.3,.01],[.6,.3],[.9,.65],[1.2,1],[1.5,0]]){
        changes.push(live.suspend(at).then(()=>{
          const output=at===.6||at===.9?graph.basicsSoloClick:graph.click;
          api.scheduleClick(live,at+.12,{output,volume});
          return live.resume();
        }));
      }
      const [liveBuffer,dryBuffer]=await Promise.all([live.startRendering(),dry.startRendering()]);
      await Promise.all(changes);
      const liveData=liveBuffer.getChannelData(0),dryData=dryBuffer.getChannelData(0);
      let tailResidual=0;
      for(const at of [.3,.6,.9,1.2,1.5]){
        const actual=segment(liveData,at+.207,at+.27),baseline=segment(dryData,at+.207,at+.27);
        tailResidual=Math.max(tailResidual,max(actual.map((sample,i)=>sample-baseline[i])));
      }
      return {metrics,samples,checks:checks.length,tailResidual,
        worstDuringDb:Math.max(...checks.map(test=>Math.abs(test.duringDb??0))),
        worstAfterDb:Math.max(...checks.map(test=>Math.abs(test.afterDb??0))),
        worstPeak:Math.max(...checks.map(test=>test.peak)),worstResidual:Math.max(...checks.map(test=>test.clickError))};
    },{engines,rate,keyboard,exportSamples:Boolean(preview)});
    const {samples,...summary}=result;
    console.log(JSON.stringify(summary,null,2));
    if(preview){
      mkdirSync(preview,{recursive:true});
      for(const [key,samples] of Object.entries(result.samples))writeFileSync(path.join(preview,key+'.wav'),wav(samples));
      writeFileSync(path.join(preview,'metrics.json'),JSON.stringify(summary,null,2));
    }
    const before=result.metrics['1.6.6'],after=result.metrics.preview;
    assert.equal(after.maxVolume,100);
    assert(result.worstPeak<.94 && result.worstResidual<.000002,'Normal sources should sum linearly');
    assert(result.tailResidual<.000002,'Click fader changes altered the held tone after the click');
    const standard=after.electronic[100], old=before.electronic;
    assert(standard.clickRms>old[100].clickRms*1.8,'Fixed reference failed to increase the old standard output');
    const baseline=result.metrics['1.7.13'].electronic[100];
    for(const metric of ['clickPeak','clickRms']){
      assert(Math.abs(standard[metric]/baseline[metric]-1.65)<.0001,'Electronic output drifted: '+metric);
    }
    assert(standard.clickRms<old[300].clickRms,'Old 300% sustained energy was reused');
    assert(standard.clickAt880<old[200].clickAt880*.2,'Electronic tail masks the held partial');
    assert(Math.abs(after.solo.clickRms-standard.clickRms)<.000002,'Score solo and normal route disagree');
    assert(Math.abs(after['solo-soft'].clickRms/after.solo.clickRms-.46)<.000002,'Score solo bypassed MASTER');
  } finally {await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
