// Short synthetic monophonic signals. Keep the existing grades and PCM immutable.
import assert from 'node:assert/strict'
import {analyze} from '../lab/phrase/analysis.mjs'
import {results,comparison} from '../lab/phrase/review.mjs'
import {defaults,resolve} from '../lab/phrase/editor.mjs'
import {frequency} from '../lab/phrase/audio.mjs'

const rate=48000,a4=440
const note=midi=>({midi,seconds:.5,cents:0})
const tone=(midi,duration=.27)=>Float32Array.from({length:Math.round(duration*rate)},
  (_,i)=>midi!=null?Math.sin(2*Math.PI*frequency(midi,a4)*i/rate)*.4:0)
const concat=(...parts)=>Float32Array.from(parts.flatMap(p=>Array.from(p)))
const gap=tone(null,.1)
const plan=(t,notes,equal=false,idx=-1)=>comparison(t,notes,results(t,notes,a4,equal),idx)
async function capture(notes,...parts){
  const samples=concat(...parts),before=samples.slice()
  const take={samples,rate,...await analyze(samples,rate,notes,{a4,tempoMode:true})}
  const snapshot=structuredClone(take)
  const full=plan(take,notes)
  for(const [i,s] of take.segments.entries()){
    const voices=plan(take,notes,false,i).tones
    if(full.reasons[i])assert.deepEqual(voices,[])
    else{
      assert.equal(voices.length,1)
      assert.equal(voices[0].start,s.start)
      assert.equal(voices[0].end,s.end)
    }
  }
  assert.deepEqual(take,snapshot)
  assert.deepEqual(samples,before)
  return {...full,take}
}

const abc=[60,64,69].map(note)
const missing=await capture(abc,gap,tone(60,.19),gap,tone(69,.32),gap)
assert.deepEqual(missing.tones.map(v=>v.midi),[60,69])
const extra=await capture(abc,tone(60),gap,tone(62),gap,tone(64),gap,tone(69))
assert.deepEqual(extra.reasons,['','登録外','',''])
assert.deepEqual(extra.tones.map(v=>v.midi),[60,64,69])
const retry=await capture(abc,tone(60),gap,tone(60),gap,tone(64),gap,tone(69))
assert.ok(retry.reasons.includes('吹き直し候補'))
assert.ok(retry.reasons.includes('対応が不確か'))
assert.deepEqual(retry.tones.map(v=>v.midi),[64,69])
const wrong=await capture(abc,tone(60),gap,tone(63),gap,tone(69))
assert.deepEqual(wrong.tones.map(v=>v.midi),[60,69])
wrong.take.segments[1].manual=true
assert.deepEqual(plan(wrong.take,abc).tones.map(v=>v.midi),[60,64,69])
wrong.take.segments[1].index=0
assert.deepEqual(plan(wrong.take,abc).tones.map(v=>v.midi),[69])
for(const samples of [gap,tone(60,.04)]){
  const {tones}=await capture(abc,samples)
  assert.deepEqual(tones,[])
}

const repeated=[note(64),note(64)]
const held=await capture(repeated,tone(64,.9))
assert.deepEqual(held.tones,[])
const first=held.take.segments[0]
first.uncertain=false
held.take.segments.push({...first,start:.371,index:1,splitByUser:true})
first.end=.371
assert.deepEqual(plan(held.take,repeated).tones.map(v=>v.start),[first.start,.371])
held.take.segments[1].attack=false
assert.equal(plan(held.take,repeated).tones.length,1)
held.take.segments[1].suggested=true
assert.equal(plan(held.take,repeated).tones.length,1)
assert.equal(plan(held.take,repeated).tones[0].end,.371)
const separated=await capture([note(64),{rest:true,seconds:.7},note(64)],tone(64),gap,tone(64))
assert.equal(separated.tones.length,2)
assert.ok(separated.tones[0].end<separated.tones[1].start)
const merged=separated.take
merged.segments[0].end=merged.segments.pop().end
merged.segments[0].manual=true
assert.deepEqual(plan(merged,repeated).tones,[])
const shortRest=await capture([note(64)],tone(64),tone(null,.05),tone(64))
assert.equal(shortRest.take.segments.length,2)
const [left,right]=shortRest.take.segments
assert.ok(right.start-left.end<.065)
left.manual=true
left.end=right.end
left.index=0
shortRest.take.segments.pop()
assert.deepEqual(plan(shortRest.take,[note(64)]).reasons,['発音の途切れを確認'])
assert.equal((await capture([note(64),note(60),note(64)],tone(64))).tones.length,0)

// A dropped block in a held A4 can split it into two high-confidence A4s.
// Preserve these results, but withhold both references until confirmed.
const pair=[note(69),note(69)]
let splitCount=0,heldCount=0,attacks=0
for(const sr of [44100,48000]){
  for(const phase of [0,.5,1.5,3]){
    for(const ms of [0,3,10,14,20,30,50,65]){
      const samples=Float32Array.from({length:sr*.8},(_,i)=>
        Math.abs(i/sr-.4)<ms/2000?0:Math.sin(2*Math.PI*442*i/sr+phase))
      const take={samples,rate:sr,...await analyze(samples,sr,pair,{a4:442})}
      const rows=results(take,pair,442,false),snapshot=structuredClone(take)
      for(const idx of [-1,0,1])assert.deepEqual(comparison(take,pair,rows,idx).tones,[])
      assert.deepEqual(take,snapshot)
      if(!ms){
        assert.equal(take.segments.length,1)
        assert.ok(take.segments[0].uncertain)
        heldCount++
      }
      if(ms===20){
        assert.equal(take.segments.length,2)
        assert.ok(rows.flat().every(p=>p.status==='一致'&&p.confidence==='高'))
        assert.ok(comparison(take,pair,rows).reasons.every(r=>r.includes('再発音')))
        for(const segment of take.segments)segment.manual=true
        assert.equal(comparison(take,pair,results(take,pair,442,false)).tones.length,2)
      }
      if(take.segments.length>1)splitCount++
    }
    // Two distinct attacks with 100 ms of silence, different phases and fades.
    const samples=Float32Array.from({length:sr*.8},(_,i)=>{
      const t=i/sr,u=t<.4?t:t-.45
      return Math.max(0,Math.min(1,u/.012,(.35-u)/.012))*Math.sin(2*Math.PI*442*u+(t<.4?phase:phase+1))
    })
    const take={samples,rate:sr,...await analyze(samples,sr,pair,{a4:442})}
    const {tones}=comparison(take,pair,results(take,pair,442,false))
    assert.equal(tones.length,2)
    assert.ok(tones[0].end<tones[1].start)
    attacks++
  }
  // A 60 ms glitch can be classified as an extra low-confidence segment.
  for(const glitch of ['pitch','dip','noise','phase']){
    let seed=22
    const samples=Float32Array.from({length:sr*.8},(_,i)=>{
      const x=Math.sin(2*Math.PI*442*i/sr)
      if(Math.abs(i/sr-.4)>=.03)return x
      if(glitch==='pitch')return Math.sin(2*Math.PI*550*i/sr)
      if(glitch==='dip')return x*.08
      if(glitch==='noise')return (seed=seed*16807%2147483647)/1073741824-1
      return -x
    })
    const take={samples,rate:sr,...await analyze(samples,sr,pair,{a4:442})}
    if(glitch==='pitch')assert.deepEqual(take.segments.map(s=>s.index),[0,-1,1])
    assert.deepEqual(comparison(take,pair,results(take,pair,442,false)).tones,[])
  }
}
console.log('PASS 442 Hz repeats',{heldCount,splitCount,attacks})
const tiedPairs=[note(64),{...note(64),tie:true},note(64),{...note(64),tie:true}]
const interrupted=await capture(tiedPairs,tone(64,.38),tone(null,.03),tone(64,.38))
assert.equal(interrupted.take.segments.length,4)
assert.deepEqual(interrupted.tones,[])

const score=resolve({...defaults('C'),a4,notes:[
  {d:30,value:4,rule:{root:0,offset:0},change:{fraction:.4,rule:{root:9,offset:0}}},
  {d:30,value:2,tie:true,rule:{direct:8}}
]})
const tied=await capture(score,gap,tone(64,.9),gap)
assert.equal(tied.tones.length,1)
const [{start,end,points}]=tied.tones
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-8,[actual,expected])
near(points[0].hz,frequency(60,a4)*5/4)
near(points[1].hz,frequency(57,a4)*3/2)
near(points[2].hz,frequency(64,a4,8))
near(points[1].time,start+(end-start)/3*.4)
near(points[2].time,start+(end-start)/3)
for(const p of plan(tied.take,score,true).tones[0].points)near(p.hz,frequency(64,a4))
console.log('PASS timing, manual boundaries, uncertainty, missing, retry, extra, rests, repeat, tie, tuning, PCM',tied.tones[0])
