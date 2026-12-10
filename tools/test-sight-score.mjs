import assert from 'node:assert/strict';
import {generate,encode,decode,preset,meters,tonic} from '../solfege/sight-score.mjs';
import {readFileSync} from 'node:fs';
import {analyse,pitchFrames} from '../solfege/sight-analysis.mjs';

for(let level=0;level<5;level++)for(let seed=1;seed<=220;seed++){
  const settings=preset(level),score=generate(settings,seed);
  const text=encode(score);
  assert.equal(text,encode(generate(settings,seed)));
  assert.equal(text,encode(decode(settings,text)));
  const {length}=meters[settings.meter];
  let prior;
  for(const bar of score.bars){
    assert.equal(bar.reduce((sum,n)=>sum+n.duration,0),length);
    assert.ok(bar.every(n=>n.rest||n.midi>=settings.low&&n.midi<=settings.high));
    for(const n of bar)if(!n.rest){
      if(prior)assert(Math.abs(n.midi-prior.midi)<=settings.leap);
      if(n.tie)assert.equal(n.attack,prior.attack);
      prior=n;
    }
  }
  assert.equal(score.total,settings.bars*length);
}
assert.equal(tonic({...preset(0),key:0}),60);
assert.equal(tonic({...preset(0),key:-1,minor:true}),62);
assert.throws(()=>generate({...preset(0),notes:0},22));
assert.throws(()=>decode(preset(0),'bad-format!'));
const s={settings:{octave:0},pulse:2,events:[
  {start:0,end:2,midi:60},{start:2,end:4,midi:60},{start:4,end:6,midi:null},
  {start:6,end:8,midi:64},{start:8,end:10,midi:67},{start:10,end:12,midi:65}
]};
const truth=[[.07,1.05,60.12],[1.08,1.25,63],[1.625,1.94,65],[2.53,2.93,64.65]];
const fixtures=truth.map(([from,to,midi])=>({from,to,midi}));
const frames=Array.from({length:119},(_,i)=>{
  const time=.025*(1+i);return {time,midi:fixtures.find(f=>f.from<=time&&f.to>time)?.midi??null};
});
const results=analyse(s,frames,.25,3);
assert.equal(results[0].pitch,'correct');
assert.equal(results[0].onsetFlag,'unknown'); // one continuous note across two written onsets
assert.equal(results[1].onsetFlag,'unknown');
assert.equal(results[2].status,'sound');
assert.equal(results[3].pitch,'different');
assert.equal(results[4].pitch,'unknown');
assert.equal(results[5].pitch,'near');
assert.equal(analyse({...s,settings:{octave:-12}},frames,.25,3)[0].pitch,'different');
assert.equal(analyse(s,frames.map(f=>({...f,midi:null})),.25,3)[2].status,'unknown');
assert.equal(analyse(s,frames,.25,3,false)[3].onsetFlag,'unknown');
const timings=analyse({settings:{octave:0},pulse:2,events:[{start:0,end:2,midi:60},{start:2,end:4,midi:62}]},
 Array.from({length:39},(_,i)=>{const time=.025*(i+1);return {time,midi:time<.16||time>.97?null:time<.42?60:62}}),.25,1);
assert.equal(timings[0].onsetFlag,'different');
assert.equal(timings[0].lengthFlag,'different');
assert.equal(timings[1].onsetFlag,'correct');
// Run the same detector used by the app on a mono PCM fixture.
const script=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const detectorSource=script.slice(script.indexOf('function detectSongPitch('),script.indexOf('function renderSongJudge('));
const detect=Function(detectorSource+'\nreturn songLivePitch;')();
const rate=24000, reference=442;
const tones=[[.04,.43,60],[.55,.94,63],[1.1,1.47,52]];
const pcm=Float32Array.from({length:rate*1.5},(_,i)=>{
  const t=i/rate,note=tones.find(([from,to])=>t>=from&&t<to);
  if(!note)return 0;
  const [from,to,midi]=note,hz=reference*Math.pow(2,(midi-69)/12);
  const edge=Math.min(1,(t-from)/.015,(to-t)/.018);
  return edge*(Math.sin(t*2*Math.PI*hz)*.16+Math.sin(t*4*Math.PI*hz)*.04);
});
const audio=await pitchFrames(pcm,rate,reference,detect);
const played=analyse({settings:{octave:0},pulse:2,events:[{start:0,end:2,midi:60},
  {start:2,end:4,midi:62},{start:4,end:6,midi:64}]},audio,.25,1.5);
assert.equal(played[0].pitch,'correct');
assert(Math.abs(played[0].cents)<=5);
assert.equal(played[1].pitch,'different');
assert(Math.abs(played[1].cents-100)<=5);
assert.equal(played[2].pitch,'different');
assert(Math.abs(played[2].cents+1200)<=5);
console.log('PASS 1,100 reproducible melodies across five levels, packed fixed scores, pitch/rhythm evidence, missed notes, same-note ambiguity and octave');
