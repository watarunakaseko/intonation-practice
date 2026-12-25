import {outputTiming} from '../../audio/output-timing.mjs';
import {makeClick} from './sounds.mjs';

const grid=globalThis.UTMetronome;

// Match the normal metronome's playback intent for this user-started run.
// Leave explicit recording or other exclusive sessions alone.
function preferPlaybackSession() {
  try {
    const session=navigator.audioSession;
    const previous=session?.type;
    if(previous!=='auto'&&previous!=='ambient')return;
    session.type='playback';
    return ()=>{
      try {
        if(session.type==='playback')session.type=previous;
      }catch{/* Session may no longer be available on pagehide. */}
    };
  }catch{/* Partial or unsupported implementation: keep using Web Audio. */}
}

export class Player {
  constructor(settings) {
    this.settings=settings;
    this.buffers=new Map();
    this.voices=new Set();
  }
  async start() {
    // Do both synchronously in the tap, before waiting for resume().
    const run=this.run={restore:preferPlaybackSession()};
    try {
      const Context=window.AudioContext||window.webkitAudioContext;
      const ctx=this.context??=new Context();
      await ctx.resume();
      if(this.run!==run)return false;
      if(ctx.state!=='running')throw new Error('音声を開始できません。端末の設定を確認してください。');
      const {bpm,meter}=this.settings;
      this.clock=new grid.Timeline(ctx.currentTime+.075,bpm,meter);
      this.next=0;
      this.schedule();
      this.timer=setInterval(()=>this.schedule(),22);
      return true;
    }catch(error){
      // A late rejection after pagehide must not stop a newer run.
      if(this.run!==run)return false;
      this.stop();
      throw error;
    }
  }
  stop() {
    clearInterval(this.timer);
    this.clock=null;
    for(const v of this.voices)this.fade(v,this.context.currentTime+.005);
    this.voices.clear();
    this.run?.restore?.();
    this.run=null;
  }
  fade(v,end) {
    if(v.at>=end){
      v.source.stop();
      v.gain.disconnect();
    }else if(v.end>end){
      const param=v.gain.gain;
      const start=Math.max(this.context.currentTime,end-.004,v.at);
      param.cancelScheduledValues(start);
      param.setValueAtTime(param.value,start);
      param.linearRampToValueAtTime(0,end);
      v.source.stop(end);
      v.end=end;
    }
  }
  tempo() {
    if(!this.clock)return;
    // Keep every queued grid point. The next unscheduled tick anchors a
    // continuous new slope. A new meter starts on a quarter boundary.
    const {bpm,meter}=this.settings;
    const tick=this.clock.segment('tick',this.next).meter===meter ? this.next : Math.ceil(this.next/12)*12;
    this.clock.change(this.clock.timeAt(tick),bpm,meter);
  }
  position() {
    if(!this.clock)return;
    const now=outputTiming(this.context,performance.now()).audible;
    const p=this.clock.read(now);
    if(p){
      const turn=12*Math.floor(p.quarter+1e-8);
      p.turnMs=Math.max(0,(now-this.clock.timeAt(turn))*1000);
    }
    return p;
  }
  buffer(role,limit) {
    const {sound,mode}=this.settings, ctx=this.context;
    const key=[sound,mode,role,Math.floor(Math.min(limit,.08)*ctx.sampleRate)].join('/');
    if(!this.buffers.has(key)){
      const data=makeClick(ctx,sound,role,limit,mode);
      const b=ctx.createBuffer(1,data.length,ctx.sampleRate);
      b.copyToChannel(data,0);
      if(this.buffers.size>=48)this.buffers.delete(this.buffers.keys().next().value);
      this.buffers.set(key,b);
    }
    return this.buffers.get(key);
  }
  schedule() {
    const ctx=this.context, now=ctx.currentTime, clock=this.clock;
    this.next=Math.max(this.next,Math.ceil(clock.tickAt(now+.004)-1e-7));
    while(clock.timeAt(this.next)<now+.12){
      const tick=this.next++, at=clock.timeAt(tick), part=clock.segment('tick',tick);
      const {mix,accent,volume}=this.settings;
      const plan=grid.pulse(tick-part.bar,mix,part.meter,accent);
      if(!plan||!volume)continue;
      const source=ctx.createBufferSource(), gain=ctx.createGain();
      source.buffer=this.buffer(plan.role,plan.next*part.step*.82);
      gain.gain.value=plan.gain*volume/100;
      source.connect(gain);
      gain.connect(UTAudio.mixer(ctx).output);
      for(const v of this.voices)this.fade(v,at);
      const voice={at,source,gain,end:at+source.buffer.duration};
      this.voices.add(voice);
      source.onended=()=>{
        source.disconnect();
        gain.disconnect();
        this.voices.delete(voice);
      };
      source.start(at);
    }
  }
}
