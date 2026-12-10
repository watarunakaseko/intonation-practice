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
  // Reserve fixed space for the louder song guide and the recorded voice mix.
  // Only the boost above the previous maximum varies by route.
  const clickBoost = Object.freeze({click:.5,songClick:.2,reviewClick:.1});
  const originalMaxClickVolume = 150;
  const maxClickVolume = 200;
  const frequencies = {accent:1200, beat:880, subdivision:700};
  const resonance = {
    wood:{modes:[1580,2310,3190],weights:[.29,.17,.08],noise:.65,cutoffs:[1150,3550],duration:.030,decay:.0055},
    claves:{modes:[2090,2960,3910],weights:[.18,.12,.085],noise:.72,cutoffs:[1750,4600],duration:.022,decay:.0038}
  };

  function mixer(context) {
    if (!mixers.has(context)) {
      const output = context.createGain();
      const clickBuses = Object.fromEntries(Object.keys(clickBoost).map(key => {
        const bus = context.createGain();
        bus.connect(output);
        return [key,bus];
      }));
      const range = context.createGain(), guard = context.createWaveShaper();
      range.gain.value = .5;
      guard.curve = curve;
      output.connect(range);
      range.connect(guard);
      guard.connect(context.destination);
      mixers.set(context,{output,...clickBuses,buffers:new Map()});
    }
    return mixers.get(context);
  }

  function normalizeClickVolume(value) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(maxClickVolume,Math.max(0,Math.round(number))) : 100;
  }

  function setClickVolume(context, value, smooth=false) {
    const graph = mixer(context), percent = normalizeClickVolume(value);
    const base = Math.min(percent,100)/100;
    const boost = (Math.max(100,Math.min(percent,originalMaxClickVolume))-100)/(originalMaxClickVolume-100);
    graph.ensemble = Math.max(0,percent-originalMaxClickVolume);
    for (const [key,extra] of Object.entries(clickBoost)) {
      const parameter = graph[key].gain, gain = base+boost*extra;
      if (smooth) parameter.setTargetAtTime(gain,context.currentTime,.012);
      else parameter.value = gain;
    }
  }

  function impactData(rate, length, type, role, extend=false) {
    const result = new Float32Array(length);
    const full = extend ? new Float32Array(length) : null;
    const duration = (length-1)/rate;
    let peak = 0, fullPeak = 0;
    const model = resonance[type];
    let random = 0x2c79b1e5, low = 0, high = 0;
    const [lower,upper] = model ? model.cutoffs.map(hz=>1-Math.exp(-2*Math.PI*hz/rate)) : [0,0];
    const color = role==='accent' ? .91 : role==='subdivision' ? 1.16 : 1;
    const attack = Math.min(model ? .00065 : .002, duration/3);
    for (let i=1; i<length-1; i++) {
      const t=i/rate;
      let signal, decay;
      const onset = Math.min(1,t/attack);
      if (!model) {
        signal=Math.sin(2*Math.PI*frequencies[role]*t);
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
        // Keep the existing oscillator/noise and attack. Spend the available
        // peak budget over more of the same short click window.
        const fade=Math.min(1,(duration-t)/(duration*.20));
        full[i]=signal*(t<attack?decay:Math.sin(fade*Math.PI/2)**2);
        fullPeak=Math.max(fullPeak,Math.abs(full[i]));
      }
    }
    if (peak) for(let i=0;i<length;i++) result[i]*=peaks[role]/peak;
    if (fullPeak) for(let i=0;i<length;i++) full[i]*=peaks[role]/fullPeak;
    return {result,full};
  }

  function ensembleData(rate, frames, type, ensemble) {
    const waves=Object.keys(peaks).map(role=>{
      const {result,full}=impactData(rate,frames,type,role,true);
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
    const fraction=ensemble/(maxClickVolume-originalMaxClickVolume);
    const maxRatio=Math.max(1,Math.min(10**.6,...waves.map(wave=>wave.energy?wave.maximum/wave.energy:1)));
    const extra=maxRatio**fraction-1;
    return Object.fromEntries(waves.map(({role,result,full,energy,cross,difference})=>{
      const increase=energy*extra;
      const weight=increase&&difference ? Math.min(1,increase/(Math.sqrt(cross**2+difference*increase)+cross)) : 0;
      for(let i=0;i<frames;i++) result[i]+=weight*(full[i]-result[i]);
      return [role,result];
    }));
  }

  function scheduleClick(context, at, {
    type='electronic', role='beat', volume=1, duration=.045, offset=0, playFor, output, ended
  }={}) {
    if (!Object.hasOwn(peaks,role) || volume<=0) return null;
    if (!presets.includes(type)) type='electronic';
    const rate=context.sampleRate, model=resonance[type];
    const span=Math.min(model?.duration ?? .045,duration);
    if (offset>=span || span<=0 || playFor===0) return null;
    const frames=Math.max(4,Math.floor(span*rate));
    const graph=mixer(context), ensemble=graph.ensemble??0, key=type+':'+frames+':'+(ensemble||role);
    if (!graph.buffers.has(key)) {
      // Tempo changes need only short source buffers. Bound the cache across sessions.
      if (graph.buffers.size>=48) graph.buffers.delete(graph.buffers.keys().next().value);
      const waves=ensemble ? ensembleData(rate,frames,type,ensemble) : {[role]:impactData(rate,frames,type,role).result};
      const buffers=Object.fromEntries(Object.entries(waves).map(([kind,data])=>{
        const buffer=context.createBuffer(1,frames,rate);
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
    const voice={osc,gain,start:at};
    osc.onended=()=>{
      osc.disconnect();gain.disconnect();ended?.(voice);
    };
    if (playFor===undefined) osc.start(at,offset);
    else osc.start(at,offset,Math.min(remaining,playFor));
    return voice;
  }

  function songLevels(guide,click,enabled) {
    return {guide:levels.songGuide/levels.songNote*guide/100,click:enabled?click/100:0};
  }

  window.UTAudio=Object.freeze({mixer,scheduleClick,songLevels,levels,presets,maxClickVolume,normalizeClickVolume,setClickVolume});
})();
