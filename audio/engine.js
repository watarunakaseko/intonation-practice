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
  const durations = Object.freeze({electronic:.028, wood:.055, core:.040});
  const clickDuration = Math.max(...Object.values(durations));
  const clickBoost = 1.65;
  const roles = {
    accent:{hz:1200,peak:.38},beat:{hz:880,peak:.264},subdivision:{hz:700,peak:.192}
  };
  // Fixed mixed-use allowances at 100%. The score solo shares MASTER
  // with the ensemble. Leave its calibration and test signals independent.
  const clickLevels = Object.freeze({
    click:1, basicsSoloClick:1, basicsClick:.54, scaleClick:.84,
    songClick:.30, reviewClick:.30, concurrentClick:.16
  });
  // At most .38 × 1.65 × 17/16 × 1.4 = .9326625, below the .94 knee.
  const soloLevel = 1.4;

  // Both channels come from one scheduled source. Sum the original and
  // its short envelope correction back to mono before MASTER and the guard.
  const soloMix = new WeakMap();
  function metroBus(context, destination) {
    const bus=context.createGain(), parts=context.createChannelSplitter(2);
    const extra=context.createGain();
    extra.gain.value=0;
    bus.connect(parts);
    parts.connect(destination,0);
    parts.connect(extra,1);
    extra.connect(destination);
    soloMix.set(bus,extra.gain);
    return bus;
  }

  function mixer(context) {
    if (!mixers.has(context)) {
      const output = context.createGain(), basicsMaster = context.createGain();
      basicsMaster.connect(output);
      const clickBuses = Object.fromEntries(Object.keys(clickLevels).map(key => {
        const bus = context.createGain();
        bus.gain.value=clickLevels[key];
        bus.connect(key==='basicsClick'||key==='basicsSoloClick'?basicsMaster:output);
        return [key,bus];
      }));
      const metro=metroBus(context,output), basicsMetro=metroBus(context,basicsMaster);
      const range = context.createGain(), guard = context.createWaveShaper();
      range.gain.value = .5;
      guard.curve = curve;
      output.connect(range);
      range.connect(guard);
      guard.connect(context.destination);
      mixers.set(context,{output,basicsMaster,metro,basicsMetro,...clickBuses,buffers:new Map()});
    }
    return mixers.get(context);
  }

  // Both ramps include the scheduler's lookahead. No new sources or clocks.
  const metroTargets = new WeakMap();
  function setMetroLevel(context, basics, route) {
    const graph=mixer(context), bus=basics?graph.basicsMetro:graph.metro;
    const level=route==='solo'?soloLevel:clickLevels[route];
    const now=context.currentTime;
    ramp(bus.gain,level,now);
    ramp(soloMix.get(bus),route==='solo'?1:0,now);
  }

  function ramp(param,level,now) {
    const previous=metroTargets.get(param);
    if(previous?.level===level){
      // A short click can end during a ramp. Browsers may stop updating
      // an idle GainNode at that sample. Anchor the completed ramp once.
      if(now>=previous.end&&!previous.settled){
        if(Math.abs(param.value-level)>1e-6)param.setValueAtTime(level,now);
        previous.settled=true;
      }
      return;
    }
    const current=previous&&now>=previous.end?previous.level:param.value;
    param.cancelScheduledValues(now);
    param.setValueAtTime(current,now);
    // Cede headroom within the attack, restore it gently after release.
    const end=now+(level<current ? .002 : .020);
    param.linearRampToValueAtTime(level,end);
    metroTargets.set(param,{level,end});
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

  // A single impact. Transition from the short, inharmonic strike to the
  // sustained core without queuing a second source. Times in ms.
  const coreShape = [1740, 3380, 2.4, 13, 5.4];
  function fillCore(data,delta,rate,role,peak) {
    const [body,edge,blend,hold,tau]=coreShape;
    const scale=role==='accent'?1.16:role==='beat'?1:.86;
    const rad=2*Math.PI*scale/1000;
    const end=(data.length-1)*1000/rate;
    let mixedPeak=0,soloPeak=0;
    for(let i=1;i<data.length-1;i++){
      const t=i*1000/rate;
      const rise=Math.sin(Math.min(1,t/.32)*Math.PI/2)**2;
      const fade=Math.sin(Math.min(1,(end-t)/4)*Math.PI/2)**2;
      const mix=.5-.5*Math.cos(Math.PI*Math.min(1,t/blend));
      const a=rad*edge*(t+.14*(1-Math.exp(-t)));
      const b=rad*body*t;
      const strike=.64*(Math.sin(a)+.24*Math.sin(1.18*a)+.13*Math.sin(1.57*a));
      const core=Math.sin(b)+.16*Math.sin(3*b)+.045*Math.sin(2.27*b);
      const wave=rise*fade*((1-mix)*strike+mix*core);
      data[i]=wave*Math.exp(-Math.max(0,t-blend)/5);
      mixedPeak=Math.max(mixedPeak,Math.abs(data[i]));
      if(delta){
        delta[i]=wave*Math.exp(-Math.max(0,t-hold)/tau);
        soloPeak=Math.max(soloPeak,Math.abs(delta[i]));
      }
    }
    // On the metronome buses only, channel 1 carries the difference.
    // Both endpoints and every intermediate blend share the role peak.
    for(let i=1;i<data.length-1;i++){
      data[i]*=peak/mixedPeak;
      if(delta)delta[i]=delta[i]*peak/soloPeak-data[i];
    }
  }

  function clickBuffer(context, graph, type, role, durationLimit, metro) {
    const frames=Math.max(4,Math.floor(Math.min(durations[type],durationLimit)*context.sampleRate));
    const key=(metro?'metro:':'')+type+':'+role+':'+frames;
    const cached=graph.buffers.get(key);
    if (cached) return cached;
    if (graph.buffers.size>=48) graph.buffers.delete(graph.buffers.keys().next().value);

    const rate=context.sampleRate, {hz,peak}=roles[role];
    const buffer=context.createBuffer(metro?2:1,frames,rate), data=buffer.getChannelData(0);
    if(type==='core'){
      fillCore(data,metro?buffer.getChannelData(1):null,rate,role,peak);
      graph.buffers.set(key,buffer);
      return buffer;
    }
    const wood=type==='wood', tau=wood ? .012:.0038;
    const duration=(frames-1)/rate, attack=Math.min(.002,duration/3);
    let largest=0;
    for (let i=1;i<frames-1;i++){
      const t=i/rate;
      const rise=Math.pow(Math.min(1,t/attack),2);
      const decay=Math.exp(-Math.max(0,t-attack)/tau);
      const fade=Math.min(1,(duration-t)/.004);
      const phase=2*Math.PI*hz*t;
      const wave=Math.sin(phase)+(wood ? .32*Math.sin(phase*2.76)+.13*Math.sin(phase*5.40) : 0);
      data[i]=wave*rise*decay*fade;
      largest=Math.max(largest,Math.abs(data[i]));
    }
    if(largest)for(let i=1;i<frames-1;i++)data[i]*=peak/largest;
    if(metro&&largest){
      // Hold the early decay briefly, then return smoothly to the original
      // samples. Delay the hold if the sampled peak missed the wave crest.
      const delta=buffer.getChannelData(1);
      const bound=wood ? 1+.32+.13 : 1;
      const from=Math.max(wood ? .00375 : .00275,attack+tau*Math.log(bound/largest)+.0001);
      const hold=wood ? .0135 : .0085, end=wood ? .0185 : .015;
      for(let i=Math.ceil(from*rate);i<frames&&i<end*rate;i++){
        const t=i/rate, u=Math.min(1,(end-t)/(end-hold));
        delta[i]=data[i]*Math.expm1(Math.max(0,Math.min(t,hold)-from)/tau)*u*u*(3-2*u);
      }
    }
    graph.buffers.set(key,buffer);
    return buffer;
  }

  function scheduleClick(context, at, {
    type='electronic', role='beat', volume=1, probe=false, pulse=null, duration=clickDuration, offset=0, playFor, output, stream, ended
  }={}) {
    if (!Object.hasOwn(roles,role) || volume<=0 || playFor===0) return null;
    if (!Object.hasOwn(durations,type)) type='electronic';
    const span=Math.min(durations[type],duration);
    if (offset>=span || span<=0) return null;
    const graph=mixer(context), gain=context.createGain();
    const level=pulse ? Math.min(1.10,pulse.gain) : Math.min(1,volume);
    // Preserve the original acoustic sync check. No boost on the common output.
    gain.gain.value=level*(probe ? 1 : clickBoost);
    gain.connect(output||graph.click);
    const voice={gain,start:at};
    function start(timbre){
      const buffer=clickBuffer(context,graph,timbre,role,duration,!probe&&soloMix.has(output));
      const length=Math.min(buffer.duration-offset,playFor??Infinity);
      if(length<=0)return false;
      const osc=context.createBufferSource();
      osc.buffer=buffer;
      osc.connect(gain);
      osc.onended=()=>{
        osc.disconnect();
        if(voice.osc!==osc)return;
        gain.disconnect();ended?.(voice);
      };
      voice.osc=osc;voice.type=timbre;voice.end=at+length;
      if(playFor===undefined)osc.start(at,offset);
      else osc.start(at,offset,length);
      return true;
    }
    if(!start(type)){gain.disconnect();return null}
    // A song or exercise can be queued in full. Only replace unplayed
    // buffers, keeping the same times, volume automation and stop handles.
    if(!stream&&!probe)voice.retimbre=next=>{
      if(next===voice.type||!Object.hasOwn(durations,next)||at<context.currentTime+.015)return;
      const previous=voice.osc;
      if(start(next)){previous.disconnect();previous.stop()}
    };
    // A tempo or subdivision change can shorten the interval after a click
    // was queued. Clear its tail without moving the next onset.
    for (const previous of stream??[]) {
      if (previous.start>=at || previous.end<=at) continue;
      const fadeStart=Math.min(at,Math.max(context.currentTime,previous.start,at-.003));
      previous.gain.gain.setValueAtTime(previous.gain.gain.value,fadeStart);
      previous.gain.gain.linearRampToValueAtTime(0,at);
      previous.osc.stop(at);previous.end=at;
    }
    return voice;
  }

  function songLevels(guide,click,enabled) {
    return {guide:levels.songGuide/levels.songNote*guide/100,click:enabled?click/100:0};
  }

  window.UTAudio=Object.freeze({mixer,scheduleClick,songLevels,levels,clickDuration,durations,setBasicsMaster,setMetroLevel});
})();
