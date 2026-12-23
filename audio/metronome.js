(() => {
  'use strict';

  // Score and standalone transports share 12 ticks per quarter.
  const strides = [12,6,4,3];
  const ticksPerBeat = meter => meter===6 ? 6 : 12;
  const barTicks = meter => meter*ticksPerBeat(meter);
  const step = (bpm,meter) => 60/bpm/ticksPerBeat(meter);
  // The arm must keep its direction across an odd number of quarters.
  const cycle = meter => barTicks(meter)*(barTicks(meter)%24 ? 2 : 1);

  function pulse(tick,levels,meter,accent=true) {
    let power=0, next=Infinity;
    for(let i=0;i<strides.length;i++){
      if(!levels[i])continue;
      const rest=tick%strides[i];
      if(rest===0)power+=(levels[i]/100)**2;
      next=Math.min(next,strides[i]-rest);
    }
    if(!power)return null;
    // Equal-power addition for coincident pulses, one phase-coherent source.
    // Single faders stay linear. At four full channels .627 × 17/16
    // plus a .75 × .35 reference stays below the shared .94 knee.
    const sum=Math.sqrt(power), extra=Math.max(0,sum-1);
    const gain=extra ? 1+extra/(1+15*extra) : sum;
    const role=accent&&tick%barTicks(meter)===0?'accent':
      tick%ticksPerBeat(meter)===0?'beat':'subdivision';
    return {gain,role,next};
  }

  // Map absolute ticks to the scheduling clock in both directions. Keep the
  // preceding tempo until even the audible clock has passed the transition.
  class Timeline {
    constructor(at,bpm,meter,tick=0){
      this.parts=[{at,tick,bpm,meter,bar:0,step:step(bpm,meter)}];
    }
    segment(key,value){
      for(let i=this.parts.length-1;i>0;i--)if(this.parts[i][key]<=value+1e-8)return this.parts[i];
      return this.parts[0];
    }
    tickAt(at){
      const p=this.segment('at',at);
      return p.tick+(at-p.at)/p.step;
    }
    timeAt(tick){
      const p=this.segment('tick',tick);
      return p.at+(tick-p.tick)*p.step;
    }
    change(at,bpm,meter){
      const tick=this.tickAt(at), old=this.segment('at',at);
      const bar=old.meter===meter?old.bar:Math.round(tick);
      while(this.parts.length>1&&this.parts.at(-1).at>=at-1e-8)this.parts.pop();
      this.parts.push({at,tick,bpm,meter,bar,step:step(bpm,meter)});
      while(this.parts.length>2&&this.parts[1].at<at-3)this.parts.shift();
    }
    read(at){
      if(at<this.parts[0].at)return null;
      const p=this.segment('at',at), tick=this.tickAt(at);
      return {quarter:tick/12,beat:Math.floor((tick-p.bar+1e-7)/ticksPerBeat(p.meter))%p.meter,meter:p.meter};
    }
    join(earliest){
      const {meter}=this.segment('at',earliest);
      const size=ticksPerBeat(meter), tick=Math.ceil(this.tickAt(earliest)/size-1e-7)*size;
      return {meter,tick:tick%cycle(meter),at:this.timeAt(tick)};
    }
  }

  const angle = quarter => -56*Math.cos(Math.PI*(quarter%2));
  // Off-beat points on the arc, shared marks for 8ths and 16ths.
  function marks(levels){
    return [3,4,6,8,9].filter(t=>strides.some((s,i)=>levels[i]>0&&t%s===0));
  }
  globalThis.UTMetronome=Object.freeze({pulse,ticksPerBeat,barTicks,cycle,Timeline,angle,marks});
})();
