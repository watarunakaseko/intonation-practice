// Synthetic monophonic test signals only; these do not establish real-world accuracy.
import assert from 'node:assert/strict'
import {analyze,assess} from '../lab/phrase/analysis.mjs'
import {INSTRUMENT_VOICES,instrumentCoefficients} from '../lab/phrase/shared.mjs'
const hz=m=>440*2**((m-69)/12)
const rate=48000, tau=2*Math.PI
function oscillator(m,seconds=.3,sr=rate,partials=[0,1],depth=0){
  let angle=0
  return Float32Array.from({length:Math.round(seconds*sr)},(_,i)=>{
    angle+=tau*hz(m+depth*Math.sin(tau*5*i/sr))/sr
    return .3*partials.reduce((s,c,j)=>s+c*Math.sin(angle*j),0)
  })
}
const settings={a4:440,low:30,high:2000}
const note=midi=>({midi,seconds:.3})
const silence=seconds=>new Float32Array(Math.round(seconds*rate))
const concat=(...p)=>Float32Array.from(p.flatMap(a=>Array.from(a)))
const analyse=(pcm,score,tempoMode=false)=>analyze(pcm,rate,score,{...settings,tempoMode})
const review=(take,s=take.segments[0],target=hz(s.midi))=>assess(take.frames,s,target,440)

const errors=[]
for(const sr of [44100,48000]){
  for(const m of [22,28,36,48,60,69,76,84,96,103,107]){
    for(const cents of [-17,0,22]){
      const take=await analyze(oscillator(m+cents/100,.3,sr),sr,[note(m)],settings)
      assert.equal(take.segments.length,1,JSON.stringify({sr,m,cents}))
      const result=review(take)
      assert.equal(result.status,'一致')
      errors.push(Math.abs(result.delta-cents))
    }
  }
}
console.log('sine: N, median and max absolute error (cent)',errors.length,errors.sort((a,b)=>a-b)[errors.length/2],Math.max(...errors))
assert.ok(Math.max(...errors)<2)

const profiles=[]
for(const v of INSTRUMENT_VOICES){
  const partials=instrumentCoefficients(v,v.midi,hz(v.midi),rate)
  const take=await analyse(oscillator(v.midi,.3,rate,partials),[note(v.midi)])
  const result=review(take)
  assert.equal(result.status,'一致',v.id)
  profiles.push(Math.abs(result.delta))
}
console.log('synth voice profiles: N and max absolute error (cent)',profiles.length,Math.max(...profiles))
assert.ok(Math.max(...profiles)<2)

const score=[60,64,66,69].map(note)
let aligned=0
for(const [sound,map,status] of [
  [[60,64,66,69],[0,1,2,3],'一致'],
  [[60,63,66,69],[0,1,2,3],'異音'],
  [[60,76,66,69],[0,1,2,3],'オクターブ違い'],
  [[60,66,69],[0,2,3],'一致'],
  [[60,61,64,66,69],[0,-1,1,2,3],'余分な音'],
  [[60,60,64,66,69],[-1,0,1,2,3],'吹き直し候補']
]){
  const pcm=concat(...sound.flatMap((m,i)=>[oscillator(m,[.25,.19,.37,.29,.32][i]),silence(.08)]))
  const take=await analyse(pcm,score)
  assert.deepEqual(take.segments.map(s=>s.index),map)
  assert.equal(review(take,take.segments[status==='吹き直し候補'?0:1]).status,status)
  aligned+=map.length
}
console.log('correct mapped observations across six alignment cases',aligned)

const slur=await analyse(concat(oscillator(60),oscillator(61),oscillator(64)),[60,61,64].map(note))
assert.deepEqual(slur.segments.map(s=>s.index),[0,1,2])
const repeated=await analyse(concat(oscillator(64),silence(.09),oscillator(64)),[note(64),{rest:true,seconds:.1},note(64)],true)
assert.deepEqual(repeated.segments.map(s=>s.index),[0,2])
// Deep envelope notch, but no complete silence. Compare with a continuous tone.
const tongue=oscillator(64,1).map((x,i)=>Math.abs(i/rate-.5)<.015 ? .08*x : x)
const articulated=await analyse(tongue,[note(64),note(64)])
assert.deepEqual(articulated.segments.map(s=>s.index),[0,1])
assert.ok(Math.abs(articulated.segments[1].start-.5)<.025)
const held=oscillator(64,.9)
const unknown=await analyse(held,[note(64),note(64)],true)
assert.deepEqual(unknown.ambiguous,[0,1])
assert.equal(unknown.segments[0].index,0)
assert.equal(review(unknown).status,'判定不能')
const tied=await analyse(held,[note(64),{...note(64),tie:true,seconds:.6}],true)
assert.deepEqual(tied.segments.map(s=>s.attack),[true,false])
assert.ok(Math.abs(tied.segments[0].end-.3)<.02)
const before=structuredClone(tied.frames)
assert.ok(Math.abs(review(tied,tied.segments[0],hz(60)*5/4).delta-13.686)<.1)
assert.ok(Math.abs(review(tied,tied.segments[1],hz(57)*3/2).delta+1.955)<.1)
assert.equal(review(tied,{...tied.segments[0],end:.045}).delta,null)
assert.deepEqual(tied.frames,before)
assert.equal((await analyse(oscillator(69,1.2,rate,[0,1],.33),[note(69)])).segments.length,1)
let seed=5
const noise=Float32Array.from({length:rate},()=>((seed=seed*16807%2147483647)/2147483647-.5)*.05)
assert.equal((await analyse(noise,[note(69)])).segments.length,0)
const mixed=oscillator(69,1)
for(let i=0;i<rate;i++) mixed[i]+=noise[i]+.04*Math.sin(tau*hz(74)*i/rate)+(i%24000<300?.1*Math.sin(tau*1800*i/rate):0)
assert.equal(review(await analyse(mixed,[note(69)])).status,'一致')
console.log('synthetic transitions, rests, ties, ambiguous repeats, target changes, short window, vibrato and leakage passed')
