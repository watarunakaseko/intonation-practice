import {profileFor,instrumentCoefficients} from './shared.mjs'

let ctx,job,playback
export const frequency=(midi,a4,cents=0)=>a4*2**((midi-69+cents/100)/12)

function context(){
  if(!ctx||ctx.state==='closed'){
    const Context=window.AudioContext||window.webkitAudioContext
    if(!Context)throw new Error('このブラウザは音声再生に対応していません。')
    ctx=new Context()
  }
  return ctx
}

// Restore only the session type we set. Playback must leave recording alone.
function preferSession(type){
  try{
    const session=navigator.audioSession,previous=session?.type
    if(!previous||previous===type)return
    if(type==='playback'&&previous!=='auto'&&previous!=='ambient')return
    session.type=type
    return ()=>{
      try{if(session.type===type)session.type=previous}catch{}
    }
  }catch{/* Web Audio can work without Audio Session support. */}
}

function endPlayback(run,text,immediate=false){
  if(playback!==run)return
  playback=null
  globalThis.UTScreenWake?.('phrasePlayback',false)
  run.cancel?.()
  clearTimeout(run.timer)
  if(run.frame!=null)cancelAnimationFrame(run.frame)
  const {bus,sources}=run
  if(run.interrupted)ctx.removeEventListener('statechange',run.interrupted)
  if(bus){
    // A separate gate leaves note envelopes and live volume ramps intact.
    const now=ctx.currentTime
    const fade=!immediate&&ctx.state==='running'&&now>=run.at&&sources.size
    const end=fade?now+.006:now
    if(fade){
      bus.gain.setValueAtTime(1,now)
      bus.gain.linearRampToValueAtTime(0,end)
    }else bus.disconnect()
    for(const source of sources){
      try{source.stop(end)}catch{source.disconnect()}
    }
  }
  run.restore?.()
  run.report(text)
}
export function silence(){
  if(playback)endPlayback(playback,'再生を停止しました。')
}

const limits={recording:.64,model:.28}
function level(key,value){
  return limits[key]*Math.max(0,Math.min(100,value))/100
}
export function adjustMix(key,value){
  const param=playback?.levels?.[key]
  if(!param)return
  const now=ctx.currentTime,volume=level(key,value)
  param.cancelScheduledValues(now)
  param.setTargetAtTime(volume,now,.006)
  param.setValueAtTime(volume,now+.06)
}

// Construct all buffers and periodic waves before choosing the shared start.
// A tone can have several frequency events, but only one attack and release.
function schedule(run,{take,start,end,tones,state,levels}){
  const {bus,sources}=run
  function channel(key){
    const gain=ctx.createGain()
    gain.connect(bus)
    if(levels){
      run.levels[key]=gain.gain
      gain.gain.value=level(key,levels[key])
    }else gain.gain.value=key==='model'?limits.model:1
    return gain
  }
  function track(source){
    sources.add(source)
    source.onended=()=>{
      sources.delete(source)
      source.disconnect()
      if(!sources.size){
        bus.disconnect()
        if(playback===run)run.finish?.()
        endPlayback(run,'再生が終わりました。')
      }
    }
    return source
  }
  let recording,gate,offset=0
  if(take){
    const {samples,rate}=take
    const first=Math.round(start*rate)
    const pcm=samples.subarray(first,Math.round(end*rate))
    if(!pcm.length)throw new Error('録音の再生区間が短すぎます。')
    offset=first/rate
    recording=track(ctx.createBufferSource())
    recording.buffer=ctx.createBuffer(1,pcm.length,rate)
    recording.buffer.copyToChannel(pcm,0)
    gate=ctx.createGain()
    recording.connect(gate).connect(channel('recording'))
  }
  const model=tones.length&&channel('model')
  const profile=tones.length&&profileFor(state.instrument)
  const voices=tones.map(tone=>{
    const osc=track(ctx.createOscillator()),gain=ctx.createGain()
    if(profile){
      const hz=frequency(tone.midi,state.a4)
      const partials=Float32Array.from(instrumentCoefficients(profile,tone.midi,hz*1.06,ctx.sampleRate))
      osc.setPeriodicWave(ctx.createPeriodicWave(new Float32Array(partials.length),partials,{disableNormalization:true}))
    }
    osc.connect(gain).connect(model)
    return {osc,gain,tone}
  })
  const at=run.at=ctx.currentTime+.05
  const time=t=>at+(take?Math.round(t*take.rate)/take.rate-offset:t)
  function envelope(param,from,to,edge){
    const fade=Math.min(edge,(to-from)/4)
    param.setValueAtTime(0,from)
    param.linearRampToValueAtTime(1,from+fade)
    param.setValueAtTime(1,to-fade)
    param.linearRampToValueAtTime(0,to)
  }
  for(const {osc,gain,tone} of voices){
    const from=time(tone.start),to=time(tone.end)
    for(const point of tone.points)osc.frequency.setValueAtTime(point.hz,time(point.time))
    envelope(gain.gain,from,to,.025)
    osc.start(from)
    osc.stop(to)
  }
  if(recording){
    envelope(gate.gain,at,at+recording.buffer.duration,.004)
    recording.start(at)
  }
  if(!sources.size)throw new Error('再生する音がありません。')
  if(ctx.currentTime>=at)throw new Error('再生の準備が間に合いません。短い区間を選んでください。')
  bus.connect(UTAudio.mixer(ctx).output)
  return at
}

async function play(options,report=()=>{},label){
  silence()
  const run=playback={sources:new Set(),levels:{},report,restore:preferSession('playback')}
  report('再生を準備中…')
  try{
    // Call resume synchronously in the user's gesture, including after capture.
    const pending=context().resume()
    const cancelled=new Promise(resolve=>run.cancel=resolve)
    run.timer=setTimeout(()=>{
      endPlayback(run,'音声の再開がタイムアウトしました。もう一度押してください。',true)
    },3000)
    await Promise.race([pending,cancelled])
    if(playback!==run)return
    clearTimeout(run.timer)
    if(ctx.state!=='running')throw new Error('音声を再開できません（'+ctx.state+'）。')
    run.interrupted=()=>{
      if(ctx.state!=='running')endPlayback(run,'音声が中断されました。もう一度押してください。',true)
    }
    ctx.addEventListener('statechange',run.interrupted)
    run.bus=ctx.createGain()
    const at=schedule(run,options)
    if(options.progress){
      const {start,end,progress}=options
      run.finish=()=>progress(end)
      const tick=()=>{
        if(playback!==run)return
        progress(Math.min(end,start+Math.max(0,ctx.currentTime-at)))
        run.frame=requestAnimationFrame(tick)
      }
      tick()
    }
    globalThis.UTScreenWake?.('phrasePlayback',true)
    report(label+'を再生中')
  }catch(error){
    const reason=error?.name==='NotAllowedError'?'ブラウザが再生を許可しませんでした。':error?.message||'音声の初期化に失敗しました。'
    endPlayback(run,'再生できません。'+reason+' 端末の音量と出力先を確認してください。',true)
  }
}

export function listen(take,start=0,end=take.samples.length/take.rate,report,mix,progress){
  // Start inside a sustained note with the pitch already in effect there.
  // Never change the comparison plan, including later tuning changes.
  const tones=[]
  for(const tone of mix?.tones??[]){
    const a=Math.max(start,tone.start),b=Math.min(end,tone.end)
    if(Math.round(a*take.rate)>=Math.round(b*take.rate))continue
    const current=tone.points.findLast(p=>p.time<=a)
    const points=[{...current,time:a},...tone.points.filter(p=>p.time>a&&p.time<b)]
    tones.push({...tone,start:a,end:b,points})
  }
  return play({take,start,end,...mix,tones,progress},report,mix?'録音＋お手本':'録音')
}

export function guide(notes,state,equal=false,report){
  const tones=[]
  let time=0
  for(const n of notes){
    if(!n.rest){
      const last=tones.at(-1)
      if(!n.tie||last?.midi!==n.midi||last.end!==time)tones.push({midi:n.midi,start:time,points:[]})
      const tone=tones.at(-1)
      tone.points.push({time,hz:frequency(n.midi,state.a4,equal?0:n.cents)})
      if(n.change&&!equal)tone.points.push({time:time+n.seconds*n.change.fraction,hz:frequency(n.midi,state.a4,n.change.cents)})
      tone.end=time+n.seconds
    }
    time+=n.seconds
  }
  return play({tones,state},report,'お手本')
}

function release(r){
  clearInterval(r.clock)
  clearTimeout(r.timer)
  r.stream?.getTracks().forEach(t=>t.stop())
  r.mic?.disconnect()
  r.node?.disconnect()
  if(r.node)r.node.port.onmessage=null
  r.bus?.disconnect()
  r.restore?.()
  job=null
  globalThis.UTScreenWake?.('phraseRecord',false)
}
export function cancel(){
  if(job)release(job)
  if(playback)endPlayback(playback,'再生を停止しました。',true)
}
export function finish(){
  const r=job
  if(!r?.node||r.done)return
  r.done=true
  r.node.port.postMessage('stop')
  r.timer=setTimeout(r.flush,500)
}
export async function record(state,progress,complete){
  silence()
  const r=job={restore:preferSession('play-and-record')}
  globalThis.UTScreenWake?.('phraseRecord',true)
  try{
    await context().resume()
    if(job!==r)return
    await ctx.audioWorklet.addModule('../../song-capture.js?v=98')
    if(job!==r)return
    const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:false,noiseSuppression:false,autoGainControl:false}})
    if(job!==r){stream.getTracks().forEach(t=>t.stop());return}
    r.stream=stream
    await ctx.resume()
    if(job!==r)return
    r.bus=ctx.createGain()
    r.bus.connect(UTAudio.mixer(ctx).output)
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
            UTAudio.scheduleClick(ctx,zero+tick*beat,{role:tick%state.beats?'beat':'accent',type:'core',volume:.18,output:r.bus})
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
