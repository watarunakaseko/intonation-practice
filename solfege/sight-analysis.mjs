const hop=.025, window=.046;
const median=ordered=>ordered[Math.floor(ordered.length/2)];
const secondsOverlap=(a,b,c,d)=>Math.max(0,Math.min(b,d)-Math.max(a,c));

export async function pitchFrames(pcm,rate,reference,detect,valid=()=>true){
  const step=Math.max(1,Math.round(hop*rate)), size=Math.round(window*rate), frames=[];
  for(let from=0;from+size<=pcm.length;from+=step){
    const data=pcm.subarray(from,from+size), detection=detect(data,rate);
    const midi=detection?.confidence>=.8&&detection.hz>=55&&detection.hz<=1100
      ? 69+12*Math.log2(detection.hz/reference):null;
    frames.push({time:(from+size/2)/rate,midi});
    if(frames.length%48===0){
      await new Promise(resolve=>setTimeout(resolve,0));
      if(!valid())return null;
    }
  }
  return frames;
}

function segments(frames,end){
  const result=[];
  let active=null,pending=[];
  for(const frame of frames){
    const note=frame.midi===null?null:Math.round(frame.midi);
    if(active?.note===note){
      active.frames.push(frame);pending=[];continue;
    }
    if(pending.at(-1)?.note!==note)pending=[];
    pending.push({note,...frame});
    if(pending.length<2)continue;
    const boundary=Math.max(0,pending[0].time-hop/2);
    if(active!=null){active.end=boundary;result.push(active)}
    active=note===null?null:{note,start:boundary,frames:pending};
    pending=[];
  }
  if(active){active.end=end;active.open=true;result.push(active)}
  return result.filter(s=>s.end-s.start>=.065);
}

export function analyse(score,frames,secondsPerTick,recordedDuration,preciseClock=true){
  const sounded=segments(frames,recordedDuration), considered=new Set(), result=[];
  const octave=score.settings.octave, tolerance=Math.min(.17,Math.max(.09,secondsPerTick*score.pulse*.22));
  const hasSignal=sounded.length>0;
  for(const event of score.events){
    const from=event.start*secondsPerTick,end=event.end*secondsPerTick,duration=end-from;
    const available=Math.min(end,recordedDuration)-from;
    if(event.midi===null){
      const longest=Math.max(0,...sounded.map(s=>secondsOverlap(from+.035,end-.035,s.start,s.end)));
      const status=available<duration*.82||!hasSignal?'unknown':longest>=.095?'sound':'quiet';
      result.push({event,status,longest});
      continue;
    }
    const target=event.midi+octave;
    // Look at the middle of the written interval for pitch, independently
    // of the transient or timing match. No drift correction or octave fold.
    const trim=Math.min(.075,duration*.19);
    const data=frames.filter(f=>f.time>=from+trim&&f.time<=end-trim&&f.midi!==null).map(f=>f.midi).sort((a,b)=>a-b);
    const observed=data.length>=Math.max(3,Math.ceil((duration-2*trim)*.45/hop))&&available>=duration*.55;
    const actual=observed?median(data):null;
    const cents=actual===null?null:Math.round((actual-target)*100);
    const spread=observed?Math.round((data[Math.floor(data.length*.85)]-data[Math.floor(data.length*.15)])*100):null;
    const pitch=cents===null?'unknown':Math.abs(cents)>=55?'different':Math.abs(cents)>25?'near':'correct';
    // A continuous same-pitch segment may cover repeated written notes.
    // Never assign its start or length to both notes.
    const neighbors=score.events.filter(n=>n!==event && n.midi!==null && (n.end===event.start||n.start===event.end));
    const best=sounded.filter(s=>!considered.has(s)&&secondsOverlap(from,end,s.start,s.end)>=Math.min(.10,duration*.35))
      .sort((a,b)=>secondsOverlap(from,end,b.start,b.end)-secondsOverlap(from,end,a.start,a.end))[0];
    const ambiguous=best&&neighbors.some(n=>secondsOverlap(n.start*secondsPerTick,n.end*secondsPerTick,best.start,best.end)>=.10 &&
      (n.midi===event.midi||best.end-best.start>duration*1.55));
    const measured=preciseClock&&observed&&best&&!ambiguous&&Math.abs(best.start-from)<=Math.max(.19,secondsPerTick*score.pulse*.45);
    const onset=measured?best.start-from:null;
    const length=measured&&!best.open?best.end-best.start-duration:null;
    if(measured)considered.add(best);
    result.push({event,target,actual,cents,spread,pitch,onset,length,tolerance,
      onsetFlag:onset===null?'unknown':Math.abs(onset)<=tolerance?'correct':'different',
      lengthFlag:length===null?'unknown':Math.abs(length)<=tolerance?'correct':'different'});
  }
  return result;
}
