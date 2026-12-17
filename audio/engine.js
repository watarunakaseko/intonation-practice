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
  const clickDuration = .028;
  const roles = {
    accent:{hz:1200,peak:.38},beat:{hz:880,peak:.264},subdivision:{hz:700,peak:.192}
  };
  // Fixed peak allowances at 100%. The click and other sources never
  // change each other's gain. The score solo shares MASTER with the ensemble.
  const clickLevels = Object.freeze({
    click:1, basicsSoloClick:1, basicsClick:.64, scaleClick:.84,
    songClick:.47, reviewClick:.47, concurrentClick:.25
  });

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

  function clickBuffer(context, graph, role, frames) {
    const key=role+':'+frames;
    const cached=graph.buffers.get(key);
    if (cached) return cached;
    if (graph.buffers.size>=48) graph.buffers.delete(graph.buffers.keys().next().value);

    const rate=context.sampleRate, {hz,peak}=roles[role];
    const buffer=context.createBuffer(1,frames,rate), data=buffer.getChannelData(0);
    const duration=(frames-1)/rate, attack=Math.min(.002,duration/3);
    let largest=0;
    for (let i=1;i<frames-1;i++){
      const t=i/rate;
      const rise=Math.pow(Math.min(1,t/attack),2);
      const decay=Math.exp(-Math.max(0,t-attack)/.0038);
      const fade=Math.min(1,(duration-t)/.004);
      data[i]=Math.sin(2*Math.PI*hz*t)*rise*decay*fade;
      largest=Math.max(largest,Math.abs(data[i]));
    }
    if(largest)for(let i=1;i<frames-1;i++)data[i]*=peak/largest;
    graph.buffers.set(key,buffer);
    return buffer;
  }

  function scheduleClick(context, at, {
    role='beat', volume=1, pulse=null, duration=clickDuration, offset=0, playFor, output, stream, ended
  }={}) {
    if (!Object.hasOwn(roles,role) || volume<=0 || playFor===0) return null;
    const span=Math.min(clickDuration,duration);
    if (offset>=span || span<=0) return null;
    const graph=mixer(context), frames=Math.max(4,Math.floor(span*context.sampleRate));
    const buffer=clickBuffer(context,graph,role,frames);
    const remaining=buffer.duration-offset;
    if (remaining<=0) return null;
    const osc=context.createBufferSource(),gain=context.createGain();
    osc.buffer=buffer;
    gain.gain.value=pulse ? Math.min(1.10,pulse.gain) : Math.min(1,volume);
    osc.connect(gain);
    gain.connect(output||graph.click);
    const length=Math.min(remaining,playFor??remaining);
    const voice={osc,gain,start:at,end:at+length};
    osc.onended=()=>{
      osc.disconnect();gain.disconnect();ended?.(voice);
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
    if (playFor===undefined) osc.start(at,offset);
    else osc.start(at,offset,length);
    return voice;
  }

  function songLevels(guide,click,enabled) {
    return {guide:levels.songGuide/levels.songNote*guide/100,click:enabled?click/100:0};
  }

  window.UTAudio=Object.freeze({mixer,scheduleClick,songLevels,levels,clickDuration,setBasicsMaster});
})();
