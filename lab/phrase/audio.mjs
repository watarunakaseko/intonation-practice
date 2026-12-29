import {profileFor,instrumentCoefficients} from './shared.mjs'

let ctx, bus, job, generation=0
const sources=new Set()
function track(source){
  sources.add(source)
  source.onended=()=>sources.delete(source)
}
export function silence(){
  generation++
  for(const source of sources)source.stop()
  sources.clear()
  bus?.disconnect()
  bus=null
}
async function prepare(){
  silence()
  const token=generation
  ctx??=new AudioContext()
  await ctx.resume()
  if(token!==generation)throw new Error('停止しました')
  bus=ctx.createGain()
  bus.connect(UTAudio.mixer(ctx).output)
  return token
}
export const frequency=(midi,a4,cents=0)=>a4*2**((midi-69+cents/100)/12)
export async function listen({samples,rate},start=0,end=samples.length/rate){
  await prepare()
  const pcm=samples.subarray(Math.floor(start*rate),Math.ceil(end*rate))
  const src=ctx.createBufferSource()
  src.buffer=ctx.createBuffer(1,pcm.length,rate)
  src.buffer.copyToChannel(pcm,0)
  src.connect(bus)
  src.start()
  track(src)
}
export async function guide(notes,state,equal=false){
  await prepare()
  const profile=profileFor(state.instrument)
  let time=ctx.currentTime+.04
  for(let i=0;i<notes.length;i++){
    const n=notes[i]
    if(n.rest){time+=n.seconds;continue}
    const osc=ctx.createOscillator(),gain=ctx.createGain()
    const hz=frequency(n.midi,state.a4)
    if(profile){
      const partials=Float32Array.from(instrumentCoefficients(profile,n.midi,hz*1.06,ctx.sampleRate))
      osc.setPeriodicWave(ctx.createPeriodicWave(new Float32Array(partials.length),partials,{disableNormalization:true}))
    }
    osc.connect(gain).connect(bus)
    const start=time
    do {
      const part=notes[i]
      osc.frequency.setValueAtTime(frequency(part.midi,state.a4,equal?0:part.cents),time)
      if(part.change&&!equal)osc.frequency.setValueAtTime(frequency(part.midi,state.a4,part.change.cents),time+part.seconds*part.change.fraction)
      time+=part.seconds
      if(!notes[i+1]?.tie||notes[i+1].rest||notes[i+1].midi!==n.midi)break
      i++
    }while(true)
    const fade=Math.min(.025,(time-start)/4)
    gain.gain.setValueAtTime(0,start)
    gain.gain.linearRampToValueAtTime(.28,start+fade)
    gain.gain.setValueAtTime(.28,time-fade)
    gain.gain.linearRampToValueAtTime(0,time)
    osc.start(start)
    track(osc)
    osc.stop(time)
  }
}
function release(r){
  clearInterval(r.clock)
  clearTimeout(r.timer)
  r.stream?.getTracks().forEach(t=>t.stop())
  r.mic?.disconnect()
  r.node?.disconnect()
  if(r.node)r.node.port.onmessage=null
  silence()
  job=null
}
export function cancel(){
  if(job)release(job)
  else silence()
}
export function finish(){
  const r=job
  if(!r?.node||r.done)return
  r.done=true
  r.node.port.postMessage('stop')
  r.timer=setTimeout(r.flush,500)
}
export async function record(state,progress,complete){
  const r=job={}
  try{
    const token=await prepare()
    if(job!==r)return
    await ctx.audioWorklet.addModule('../../song-capture.js?v=98')
    if(job!==r)return
    const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:false,noiseSuppression:false,autoGainControl:false}})
    if(job!==r||token!==generation){stream.getTracks().forEach(t=>t.stop());return}
    r.stream=stream
    await ctx.resume()
    if(job!==r)return
    const rate=ctx.sampleRate, chunks=[]
    r.mic=ctx.createMediaStreamSource(stream)
    r.node=new AudioWorkletNode(ctx,'ultra-tune-capture',{numberOfOutputs:0})
    const beat=60/state.bpm*4/state.unit
    const count=state.tempoMode?state.count:0
    const zero=ctx.currentTime+.08+count*beat
    const first=Math.round(zero*rate)
    let tick=-count
    const update=()=>{
      const elapsed=ctx.currentTime-zero
      if(elapsed>=120){finish();return}
      if(state.tempoMode){
        while(tick*beat<elapsed+.15){
          if(tick*beat>=elapsed&&(tick<0||state.click))
            UTAudio.scheduleClick(ctx,zero+tick*beat,{role:tick%state.beats?'beat':'accent',type:'core',volume:.18,output:bus})
          tick++
        }
      }
      progress(elapsed,beat)
    }
    r.flush=()=>{
      if(job!==r)return
      release(r)
      const last=chunks.at(-1)
      const samples=new Float32Array(last?Math.max(0,last.frame+last.data.length-first):0)
      for(const {frame,data} of chunks)samples.set(data.subarray(Math.max(0,first-frame)),Math.max(0,frame-first))
      complete({samples,rate})
    }
    r.node.port.onmessage=({data})=>{
      if(data.done)r.flush()
      else if(data.frame+data.data.length>first)chunks.push(data)
    }
    stream.getAudioTracks()[0].onended=finish
    r.mic.connect(r.node)
    r.clock=setInterval(update,45)
    update()
  }catch(e){
    if(job===r){release(r);throw e}
  }
}
