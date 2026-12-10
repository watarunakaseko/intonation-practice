(() => {
  'use strict';

  // Playback buses stay linear under the planned peak budget. The shared
  // output stage only bounds exceptional overlaps, without attack/release gain.
  const ceiling = .94;
  const curve = Float32Array.from({length:8193}, (_,i) => {
    const signal = i/2048-2, amplitude = Math.abs(signal);
    return Math.sign(signal)*(amplitude <= ceiling ? amplitude :
      ceiling+.045*Math.tanh((amplitude-ceiling)/.045));
  });
  const mixers = new WeakMap();
  const levels = Object.freeze({
    reference:.35, songGuide:.74, songNote:.85, scaleClick:.50,
    reviewVoice:.44, reviewDrone:.20, reviewScale:.18, reviewClick:.60
  });
  const presets = Object.freeze(['electronic','wood','claves']);
  const peaks = {accent:.19, beat:.132, subdivision:.096};
  // Each route reserves headroom for its other sources. These gains respond
  // only to the volume control, never to the waveform or the beat.
  const clickLevels = Object.freeze({
    click:[1.5,3.15], basicsClick:[1.5,3.15], basicsSoloClick:[1.5,3.15], scaleClick:[1.5,2.40],
    songClick:[1.2,1.2], reviewClick:[1.1,1.1], concurrentClick:[1.5,1.5]
  });
  const basicsPeaks = {organ:.46,clarinet:.665,vocal:.51};
  const originalMaxClickVolume = 150;
  const previousMaxClickVolume = 200;
  const maxClickVolume = 300;
  const roomByType = {electronic:.075,wood:.075,claves:.065};
  const frequencies = {accent:1200, beat:880, subdivision:700};
  const resonance = {
    wood:{modes:[1580,2310,3190],weights:[.29,.17,.08],noise:.65,cutoffs:[1150,3550],duration:.030,decay:.0055},
    claves:{modes:[2090,2960,3910],weights:[.18,.12,.085],noise:.72,cutoffs:[1750,4600],duration:.022,decay:.0038}
  };

  function mixer(context) {
    if (!mixers.has(context)) {
      const output = context.createGain(), basicsMaster = context.createGain();
      basicsMaster.connect(output);
      const clickBuses = Object.fromEntries(Object.keys(clickLevels).map(key => {
        const bus = context.createGain();
        bus.connect(key==='basicsClick'||key==='basicsSoloClick'?basicsMaster:output);
        return [key,bus];
      }));
      const range = context.createGain(), guard = context.createWaveShaper();
      range.gain.value = .5;
      guard.curve = curve;
      output.connect(range);
      range.connect(guard);
      guard.connect(context.destination);
      mixers.set(context,{output,basicsMaster,...clickBuses,buffers:new Map()});
    }
    return mixers.get(context);
  }

  function normalizeClickVolume(value) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(maxClickVolume,Math.max(0,Math.round(number))) : 100;
  }

  function setClickVolume(context, value, smooth=false) {
    const graph = mixer(context), percent = normalizeClickVolume(value);
    graph.clickBase = Math.min(percent,100)/100;
    graph.clickBoost = (Math.max(100,Math.min(percent,originalMaxClickVolume))-100)/(originalMaxClickVolume-100);
    graph.ensemble = Math.max(0,Math.min(percent,previousMaxClickVolume)-originalMaxClickVolume);
    graph.projection = Math.max(0,percent-previousMaxClickVolume)/(maxClickVolume-previousMaxClickVolume);
    for (const key of Object.keys(clickLevels)) updateClickGain(context,graph,key,smooth);
  }

  function updateClickGain(context, graph, key, smooth) {
    const [prior,maximum] = clickLevels[key];
    // The largest score chords have different peaks on the three timbres.
    const keyboardPeak = (graph.basicsPeak??basicsPeaks.clarinet)*(graph.basicsLevel??1);
    const limit = key==='basicsClick' ? Math.min(maximum,(.935-keyboardPeak)/peaks.accent) : maximum;
    const gain = ((graph.clickBase??1)+(graph.clickBoost??0)*(prior-1))*(limit/prior)**(graph.projection??0);
    const parameter = graph[key].gain;
    if (smooth) parameter.setTargetAtTime(gain,context.currentTime,.012);
    else parameter.value = gain;
  }

  function setBasicsLevel(context, volume, timbre, keepReserve=false) {
    const graph = mixer(context);
    const peak = basicsPeaks[timbre]??basicsPeaks.clarinet;
    // Notes in the earlier timbre can keep sounding until their written end.
    graph.basicsPeak=keepReserve ? Math.max(graph.basicsPeak??peak,peak) : peak;
    graph.basicsLevel=volume;
    updateClickGain(context,graph,'basicsClick',true);
  }

  function setBasicsMaster(context, keyboard, level, immediate=false) {
    const now=context.currentTime;
    for(const param of [keyboard.gain,mixer(context).basicsMaster.gain]){
      if(param.cancelAndHoldAtTime)param.cancelAndHoldAtTime(now);
      else{
        const current=param.value;
        param.cancelScheduledValues(now);param.setValueAtTime(current,now);
      }
      if(immediate)param.setValueAtTime(level,now);
      else param.linearRampToValueAtTime(level,now+.015);
    }
  }

  function impactData(rate, length, type, role, extend=false, presence=false) {
    const result = new Float32Array(length);
    const full = extend ? new Float32Array(length) : null;
    const duration = (length-1)/rate;
    let peak = 0, fullPeak = 0;
    const model = resonance[type];
    let random = 0x2c79b1e5, low = 0, high = 0;
    const [lower,upper] = model ? model.cutoffs.map(hz=>1-Math.exp(-2*Math.PI*hz/rate)) : [0,0];
    const color = role==='accent' ? .91 : role==='subdivision' ? 1.16 : 1;
    const attack = Math.min(model ? .00065 : .002, duration/3);
    const sweep = presence&&!model ? .135*Math.min(1,Math.max(0,(duration-.040)/.032)) : 0;
    for (let i=1; i<length-1; i++) {
      const t=i/rate;
      let signal, decay, phase;
      const onset = Math.min(1,t/attack);
      if (!model) {
        phase=2*Math.PI*frequencies[role]*t;
        signal=Math.sin(phase);
        decay=t<attack ? Math.pow(1e-4,1-t/attack) : Math.pow(1e-4,(t-attack)/(duration-attack));
      } else {
        random ^= random << 13; random ^= random >>> 17; random ^= random << 5;
        const noise=(random>>>0)/2147483648-1;
        low+=lower*(noise-low);
        high+=upper*(noise-high);
        const pitched=model.modes.reduce((sum,hz,j)=>sum+
          Math.sin(2*Math.PI*hz*color*t)*model.weights[j]*Math.exp(-t*j/0.012),0);
        signal=pitched+(high-low)*model.noise;
        decay=Math.exp(-t/model.decay)*onset*Math.min(1,(duration-t)/.001);
      }
      const sample=signal*decay;
      result[i]=sample;
      peak=Math.max(peak,Math.abs(sample));
      if (full) {
        // Keep the onset pitch. Spread the long electronic tail away from a
        // single frequency so it does not reinforce or mask one held partial.
        let projected=signal;
        if(sweep){
          const tail=Math.max(0,t-.007);
          phase+=2*Math.PI*frequencies[role]*sweep*tail*tail/(duration-.007);
          projected=Math.sin(phase);
        }
        const fade=Math.min(1,(duration-t)/(duration*(presence?.42:.20)));
        const bright=presence&&!model ? .24*Math.sin(2*phase)*onset : 0;
        full[i]=(projected+bright)*(t<attack?decay:Math.sin(fade*Math.PI/2)**2);
        fullPeak=Math.max(fullPeak,Math.abs(full[i]));
      }
    }
    if (peak) for(let i=0;i<length;i++) result[i]*=peaks[role]/peak;
    if (fullPeak) for(let i=0;i<length;i++) full[i]*=peaks[role]/fullPeak;
    return {result,full};
  }

  function balanceEnergy(base, stronger, frames, fraction, targetDb) {
    const waves=Object.keys(peaks).map(role=>{
      const full=stronger[role];
      const result=new Float32Array(frames);
      result.set(base[role]);
      let energy=0, maximum=0, cross=0, difference=0;
      for(let i=0;i<frames;i++){
        const delta=full[i]-result[i];
        energy+=result[i]**2;
        maximum+=full[i]**2;
        cross+=result[i]*delta;
        difference+=delta**2;
      }
      return {role,result,full,energy,maximum,cross,difference};
    });
    // At fast subdivisions there may be less room. Apply the same energy
    // increase to the three roles, without changing their peak budget.
    const maxRatio=Math.max(1,Math.min(10**(targetDb/10),...waves.map(wave=>wave.energy?wave.maximum/wave.energy:1)));
    const extra=maxRatio**fraction-1;
    return Object.fromEntries(waves.map(({role,result,full,energy,cross,difference})=>{
      const increase=energy*extra;
      const weight=increase&&difference ? Math.min(1,increase/(Math.sqrt(cross**2+difference*increase)+cross)) : 0;
      for(let i=0;i<frames;i++) result[i]+=weight*(full[i]-result[i]);
      return [role,result];
    }));
  }

  function ensembleData(rate, frames, type, ensemble) {
    const base={}, stronger={};
    for (const role of Object.keys(peaks)) {
      const {result,full}=impactData(rate,frames,type,role,true);
      base[role]=result;stronger[role]=full;
    }
    const fraction=ensemble/(previousMaxClickVolume-originalMaxClickVolume);
    return balanceEnergy(base,stronger,frames,fraction,6);
  }

  function scheduleClick(context, at, {
    type='electronic', role='beat', volume=1, duration=.045, room=.075, offset=0, playFor, output,
    coexist=false, stream, ended
  }={}) {
    if (!Object.hasOwn(peaks,role) || volume<=0) return null;
    if (!presets.includes(type)) type='electronic';
    const rate=context.sampleRate, model=resonance[type];
    const originalSpan=Math.min(model?.duration ?? .045,duration);
    const graph=mixer(context), ensemble=graph.ensemble??0;
    const projection=coexist?0:graph.projection??0;
    const span=projection ? Math.max(originalSpan,Math.min(roomByType[type],room)) : originalSpan;
    if (offset>=span || span<=0 || playFor===0) return null;
    const frames=Math.max(4,Math.floor(span*rate));
    const originalFrames=Math.max(4,Math.floor(originalSpan*rate));
    const key=[type,originalFrames,frames,ensemble||role,projection].join(':');
    if (!graph.buffers.has(key)) {
      // Tempo changes need only short source buffers. Bound the cache across sessions.
      if (graph.buffers.size>=48) graph.buffers.delete(graph.buffers.keys().next().value);
      let waves=ensemble ? ensembleData(rate,originalFrames,type,ensemble) : {[role]:impactData(rate,originalFrames,type,role).result};
      if (projection) {
        const stronger=Object.fromEntries(Object.keys(peaks).map(kind=>[kind,impactData(rate,frames,type,kind,true,true).full]));
        waves=balanceEnergy(waves,stronger,frames,projection,4.5);
      }
      const buffers=Object.fromEntries(Object.entries(waves).map(([kind,data])=>{
        const buffer=context.createBuffer(1,data.length,rate);
        buffer.copyToChannel(data,0);
        return [kind,buffer];
      }));
      graph.buffers.set(key,buffers);
    }
    const osc=context.createBufferSource(),gain=context.createGain();
    osc.buffer=graph.buffers.get(key)[role];
    const remaining=osc.buffer.duration-offset;
    if (remaining<=0) return null;
    gain.gain.value=Math.min(1,volume);
    osc.connect(gain);
    gain.connect(output||graph.click);
    const length=Math.min(remaining,playFor??remaining);
    const voice={osc,gain,start:at,end:at+length,projected:projection>0};
    osc.onended=()=>{
      osc.disconnect();gain.disconnect();ended?.(voice);
    };
    // In the louder range, a live mix or tempo change can overlap click tails.
    // Preserve the next onset and fade the earlier click before it.
    for (const previous of stream??[]) {
      if ((!projection&&!previous.projected) || previous.start>=at || previous.end<=at) continue;
      const fadeStart=Math.max(context.currentTime,previous.start,at-.003);
      previous.gain.gain.setValueAtTime(previous.gain.gain.value,fadeStart);
      previous.gain.gain.linearRampToValueAtTime(0,at);
      previous.osc.stop(at);previous.end=at;
    }
    if (playFor===undefined) osc.start(at,offset);
    else osc.start(at,offset,Math.min(remaining,playFor));
    return voice;
  }

  function songLevels(guide,click,enabled) {
    return {guide:levels.songGuide/levels.songNote*guide/100,click:enabled?click/100:0};
  }

  window.UTAudio=Object.freeze({mixer,scheduleClick,songLevels,levels,presets,maxClickVolume,previousMaxClickVolume,
    normalizeClickVolume,setClickVolume,setBasicsLevel,setBasicsMaster});
})();
