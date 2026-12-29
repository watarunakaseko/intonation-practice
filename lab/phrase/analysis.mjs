// Offline adaptation of index.html detectStaffPitch/freePitch. Keep the
// measured track independent of the score and tuning, including after edits.
const hop = .01
const midi = (hz,a4) => 69 + 12*Math.log2(hz/a4)
function median(values) {
  const s = values.slice().sort((a,b)=>a-b)
  return s.length ? (s[(s.length-1)>>1]+s[s.length>>1])/2 : null
}

function detector(pcm,rate,{low,high}) {
  const step = Math.max(1, Math.floor(rate/22050)), sr = rate/step
  const data = new Float32Array(Math.floor(pcm.length/step))
  for(let i=0;i<data.length;i++){
    let sum=0
    for(let j=0;j<step;j++) sum+=pcm[i*step+j]
    data[i]=sum/step
  }
  // Range guides window size, not the identity of a measured pitch.
  const floor=Math.max(25,Math.min(55,(low||60)*.55))
  const maxLag=Math.ceil(sr/floor)+1, minLag=Math.max(2,Math.floor(sr/4200))
  const half=Math.max(maxLag,Math.round(.024*sr))
  const scores=new Float64Array(maxLag+1)
  return t=>{
    const k=Math.round(t*sr), r=Math.ceil(.007*sr)
    let power=0
    for(let i=Math.max(0,k-r);i<Math.min(data.length,k+r);i++) power+=data[i]**2
    const rms=Math.sqrt(power/(2*r)), frame={t,rms,hz:null,confidence:0}
    if(rms<.001) return frame
    const left=Math.max(0,k-half), right=Math.min(data.length,k+half)
    let best=0, peak=0
    for(let lag=minLag-1;lag<=maxLag && lag<(right-left)*.6;lag++){
      let a=0,b=0,cross=0
      // Vary the phase of subsampling to avoid a blind spot at sr/stride.
      for(let i=left;i<right-lag;i+= i%2 ? 5 : 3){
        const x=data[i],y=data[i+lag]
        cross+=x*y; a+=x*x; b+=y*y
      }
      scores[lag]=cross/Math.sqrt(a*b+1e-20)
      const j=lag-1
      if(j<minLag || scores[j]<.80 || scores[j]<scores[j-1] || scores[j]<=scores[j+1]) continue
      if(!best || scores[j] > peak+.045){
        best=j; peak=scores[j]
      }
      if(peak>.96 || (j<12 && peak>.82)) break
    }
    if(!best) return frame
    const a=scores[best-1], c=scores[best+1]
    // Cosine interpolation removes the high-register bias of a parabola.
    const w=Math.acos(Math.min(1,Math.max(-1,(a+c)/(2*peak))))
    const offset=w>1e-6 ? Math.atan((c-a)/(2*peak*Math.sin(w)))/w : 0
    const hz=sr/(best+Math.max(-.5,Math.min(.5,offset)))
    if(hz>=floor && hz<=4200){
      frame.hz=hz; frame.confidence=peak
      frame.outside=!!(hz<low || hz>high)
    }
    return frame
  }
}

// A stable pitch step, a sustained dropout, or a deep local envelope valley
// can delimit notes. A score repeat alone is never an onset.
function events(frames,a4,duration){
  const voiced=frames.filter(f=>f.hz), out=[]
  let start=0, attack=true
  function emit(end){
    const n=end-start
    if(n<2) return
    const run=voiced.slice(start,end)
    out.push({start:Math.max(0,run[0].t-hop/2),end:Math.min(duration,run.at(-1).t+hop/2),
      pitch:midi(median(run.map(f=>f.hz)),a4), uncertain:n<6,attack})
  }
  for(let i=1;i<voiced.length;i++){
    const prev=voiced[i-1], now=voiced[i]
    let gap=now.t-prev.t>.065
    if(now.t-prev.t>.015){
      for(let j=Math.round(prev.t/hop)+1;j<Math.round(now.t/hop);j++){
        if(frames[j].rms<.001) gap=true
      }
    }
    const valley=i-start>=5 && i+3<voiced.length &&
      prev.rms<.24*Math.min(voiced[i-4].rms,voiced[i+3].rms) && now.rms>prev.rms
    let change=false
    if(!gap && !valley && i-start>=5 && i+4<voiced.length && voiced[i+4].t-now.t<.065){
      const before=median(voiced.slice(i-5,i).map(f=>midi(f.hz,a4)))
      const after=voiced.slice(i,i+5).map(f=>midi(f.hz,a4))
      const diff=median(after)-before
      change=Math.abs(diff)>.72 && (after[0]-before)*Math.sign(diff)>.55 &&
        after.every(x=>(x-before)*Math.sign(diff)>.48)
    }
    if(gap || valley || change){
      emit(i); start=i; attack=gap || valley
    }
  }
  emit(voiced.length)
  return out
}

function scoreGroups(notes){
  const groups=[]
  let time=0
  notes.forEach((note,index)=>{
    const seconds=note.seconds>0 ? note.seconds : .5
    if(!note.rest){
      if(!note.tie || notes[index-1]?.rest || groups.at(-1)?.midi!==note.midi)
        groups.push({midi:note.midi,time,seconds:0,parts:[]})
      const group=groups.at(-1)
      group.parts.push({index,seconds})
      group.seconds+=seconds
    }
    time+=seconds
  })
  return groups
}

// Edit distance with traceback. Global tempo drift is removed by anchoring
// expected times to the actual span. Timing can break ties but cannot force a note.
function align(groups,played,tempoMode){
  const n=groups.length,m=played.length,width=m+1
  if(!m) return []
  if((n+1)*width>32000000) throw new Error('照合する区間が多すぎます。短く分けて録音してください。')
  const path=new Uint8Array((n+1)*width)
  let prev=new Float64Array(width), curr=new Float64Array(width)
  for(let j=1;j<=m;j++) prev[j]=prev[j-1]+(played[j-1].uncertain ? .65 : 1)
  const span=played.at(-1).end-played[0].start
  const written=n ? groups.at(-1).time+groups.at(-1).seconds-groups[0].time : 0
  for(let i=1;i<=n;i++){
    curr[0]=i
    const group=groups[i-1]
    const expected=played[0].start+span*(group.time-groups[0].time)/written
    for(let j=1;j<=m;j++){
      const event=played[j-1], d=Math.abs(Math.round(event.pitch)-group.midi)
      const timing=tempoMode ? .22*Math.min(1,Math.abs(event.start-expected)/group.seconds) : 0
      const pair=prev[j-1]+(d===0 ? 0 : d%12===0 ? .85 : 1.35)+timing
      const skip=prev[j]+1, extra=curr[j-1]+(event.uncertain ? .65 : 1)
      curr[j]=Math.min(pair,skip,extra)
      // When a held pitch equally matches consecutive identical notes,
      // leave the later slot open for a manual split. Both remain uncertain.
      const repeat=i>1 && groups[i-2].midi===group.midi
      path[i*width+j]=repeat && curr[j]===skip ? 2 : curr[j]===pair ? 1 : curr[j]===skip ? 2 : 3
    }
    ;[prev,curr]=[curr,prev]
  }
  const matches=Array(m).fill(-1)
  let i=n,j=m
  while(i && j){
    const step=path[i*width+j]
    if(step===1) matches[--j]=--i
    else if(step===2) i--
    else j--
  }
  return matches
}

export async function analyze(samples,rate,notes,settings){
  const {a4=440,tempoMode=false}=settings
  const frames=[],duration=samples.length/rate,detect=detector(samples,rate,settings)
  for(let i=0;i*hop<duration;i++){
    frames.push(detect(i*hop))
    if(i%100===99) await new Promise(resolve=>setTimeout(resolve,0))
  }
  const played=events(frames,a4,duration), groups=scoreGroups(notes)
  const matches=align(groups,played,tempoMode), matched=new Set(matches)
  const ambiguous=[], segments=[]
  for(let i=0;i<groups.length;){
    let end=i+1
    while(end<groups.length && groups[end].midi===groups[i].midi) end++
    const run=groups.slice(i,end), count=run.filter((_,k)=>matched.has(k+i)).length
    if(count>0 && count<run.length)
      for(const group of run) for(const p of group.parts) ambiguous.push(p.index)
    i=end
  }
  const unclear=new Set(ambiguous)
  played.forEach((event,j)=>{
    const group=groups[matches[j]]
    if(!group){
      const retry=[played[j-1],played[j+1]].some(e=>e && Math.round(e.pitch)===Math.round(event.pitch))
      segments.push({...event,index:-1,retry})
      return
    }
    let start=event.start
    group.parts.forEach(({index,seconds},k)=>{
      const end=k===group.parts.length-1 ? event.end :
        start+(event.end-event.start)*seconds/group.seconds
      segments.push({...event,index,midi:group.midi,start,end,attack:k===0 && event.attack,
        uncertain:event.uncertain || unclear.has(index), tied:group.parts.length>1})
      start=end
    })
  })
  return {frames,segments,ambiguous}
}

export function assess(frames,segment,targetHz,a4=440,expected=segment.midi){
  const {start,end}=segment
  function lowerBound(t){
    let lo=0,hi=frames.length
    while(lo<hi){
      const mid=(lo+hi)>>1
      if(frames[mid].t<t) lo=mid+1
      else hi=mid
    }
    return lo
  }
  const sample=frames.slice(lowerBound(start),lowerBound(end))
  const valid=sample.filter(f=>f.hz && (f.confidence??1)>=.8)
  const unknown={hz:null,delta:null,attack:null,stable:null,spread:null,trend:null,
    confidence:'低',status:'判定不能',grade:'判定不能'}
  if(valid.length<6 || valid.length<sample.length*.5 || end-start<.075) return unknown
  const hz=median(valid.map(f=>f.hz))
  const pitch=midi(hz,a4), measured=Math.round(pitch)
  const centered=valid.filter(f=>Math.abs(midi(f.hz,a4)-pitch)<.55)
  if(centered.length<valid.length*.7 || Math.abs(measured-pitch)>.46) return unknown
  if(segment.index===-1) return {...unknown,hz,status:segment.retry?'吹き直し候補':'余分な音'}
  if(segment.uncertain || !(targetHz>0)) return {...unknown,hz}
  const diff=measured-(expected??Math.round(midi(targetHz,a4)))
  const cents=f=>1200*Math.log2(f.hz/targetHz)
  const values=valid.map(cents), half=Math.floor(values.length/2)
  const onset=valid.filter(f=>f.t<start+.07).map(cents)
  const body=valid.filter(f=>f.t>=start+.07 && f.t<end-.03 &&
      Math.abs(midi(f.hz,a4)-pitch)<.35).map(cents)
  const ratio=values.filter(c=>Math.abs(c)<=5).length/values.length
  const mean=values.reduce((s,c)=>s+c,0)/values.length
  return {
    hz,delta:1200*Math.log2(hz/targetHz),
    attack:segment.attack && onset.length>=3 ? median(onset) : null,
    stable:body.length>=6 ? median(body) : null,
    spread:Math.sqrt(values.reduce((s,c)=>s+(c-mean)**2,0)/values.length),
    trend:half>=4 ? median(values.slice(-half))-median(values.slice(0,half)) : null,
    confidence:valid.length>=15 && centered.length>=sample.length*.85 &&
      median(valid.map(f=>f.confidence??1))>=.94 && !segment.tied ? '高':'中',
    status:!diff?'一致':diff%12===0?'オクターブ違い':'異音',
    grade:ratio>=.8?'良好':ratio>=.6?'許容':ratio>=.4?'要確認':'ずれ'
  }
}
