import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {atMeasure, keyId, planScore, Playback, tuningFrequency} from '../basics/engine.mjs';

const score = JSON.parse(readFileSync(new URL('../basics/score.json',import.meta.url)));
const settings = {mode:'all',categories:[],keys:[],first:1,last:636,repeats:0,law:'auto'};
const options = {bpm:80,count:4,loop:false,wait:'none'};
const near = (got,expected,tolerance=1e-5) => assert(Math.abs(got-expected)<tolerance,`${got} differs from ${expected}`);
const all = planScore(score,settings);
assert.equal(all.measures.length,756);
assert.equal(new Set(all.measures.map(m=>m.number)).size,636);
assert.equal(all.total*60/score.bpm,2268);
assert.equal(all.total*60/score.bpm,score.seconds);
assert.deepEqual([...new Set(all.measures.map(m=>m.category.id))],score.categories.map(c=>c.id));

for (const category of score.categories) {
  const local = planScore(score,{...settings,mode:'select',categories:[category.id]});
  assert.equal(local.measures[0].number,category.first);
  assert.equal(local.measures.at(-1).number,category.last);
  assert(local.notes.length>0);
}
const harmony = score.categories.find(it=>it.repetitions);
for (const key of harmony.keys) {
  const actual=all.measures.filter(m=>m.key===key);
  assert.equal(actual.length,15);
  assert.deepEqual(actual.filter(m=>m.number===key.first).map(m=>m.iteration),[1,2,3]);
}
const selection=planScore(score,{...settings,mode:'select',categories:[harmony.id,'long-tone'],keys:[keyId(harmony.keys[4])],first:46,last:287,repeats:2});
assert.deepEqual(selection.measures.map(m=>m.number),[46,47,48,285,286,287,285,286,287]);
assert.equal(atMeasure(selection,12).law,'major');
assert.equal(planScore(score,{...settings,law:'equal'}).notes.every(n=>n.law==='equal'),true);
const frequency=midi=>442*2**((midi-69)/12);
const ratios=(root,law,_type,indices)=>indices.map(i=>root*[1,law==='minor'?6/5:5/4,3/2][i]);
for (const note of all.notes.filter(note=>note.law!=='equal')) {
  const interval=(note.midi-note.root)%12;
  assert([0,note.law==='major'?4:3,7].includes(interval));
  near(tuningFrequency(note,frequency,ratios),frequency(note.midi-interval)*({0:1,3:6/5,4:5/4,7:3/2}[interval]));
}

function simulation(plan) {
  let time=0;
  const voices=[], clicks=[], spoken=[], prepared=[];
  const synth=new Playback(plan,{
    now:()=>time,
    note(note,start,end){const node={note,start,end};voices.push(node);return node;},
    click(when,tick,measure,count){
      if (tick%(48/measure.denominator)!==0) return;
      const node={when,tick,measure,count};clicks.push(node);return node;
    },
    prepareCount(beat,count){const round={beat,count};prepared.push(round);return round;},
    spoken(round,when,ordinal,beat){
      const node={round,when,ordinal,beat,end:when+.18,spoken:true};spoken.push(node);return node;
    },
    release(node,end){node.end=end;node.retimed=true;},
    cancel(node){if (node.spoken||(node.when??node.start)>time) node.cancelled=true;}
  });
  function advance(to){
    for (;time+.018<to;) {time+=.018;synth.tick();}
    time=to;synth.tick();
  }
  return {synth,voices,clicks,spoken,prepared,advance};
}

const full=simulation(all);
full.synth.start(0,options);
full.advance(2272);
assert.equal(full.synth.state,'done');
near(full.synth.seconds,2268);
assert.equal(full.clicks.filter(x=>x.count).length,4);
assert.equal(full.clicks.filter(x=>!x.count).length,all.total);
assert.deepEqual(full.prepared,[{beat:.75,count:4}]);
assert.deepEqual(full.spoken.map(x=>x.ordinal),[1,2,3,4]);
assert.deepEqual(full.spoken.map(x=>x.when),full.clicks.filter(x=>x.count).map(x=>x.when));
for (const [i,click] of full.clicks.entries()) near(click.when,.1+i*.75,.007);
assert.equal(full.voices.length,all.notes.length);
for (const [i,event] of full.voices.entries()) {
  const expected=all.notes[i];
  near(event.start,3.1+expected.attack*.75,.007);
  near(event.end,3.1+expected.release*.75);
}
const first=simulation(all);
first.synth.start(0,{...options,count:0});
first.advance(.32);
const held=first.voices.find(voice=>voice.start<.32&&voice.end>.4);
assert(held);
const position=first.synth.current();
first.synth.retime(140);
near(first.synth.current(),position);
assert(held.retimed);
first.advance(.986);
assert.equal(first.voices.filter(x=>x.note===held.note&&!x.cancelled).length,1);
const lastClick=first.clicks.findLast(x=>!x.cancelled);
near(lastClick.when,first.synth.timeAt(first.synth.plan.measures[0].start+lastClick.tick/12),.007);
first.synth.halt('paused');
const paused=first.synth.position;
first.advance(1.5);
near(first.synth.position,paused);
assert(Math.abs(paused*12-Math.round(paused*12))>.01);
first.synth.start(paused,{...options,bpm:140});
first.advance(1.7);
near(first.synth.activeBeat(),paused);
first.advance(3.4);
const counts=first.clicks.filter(x=>x.count);
assert.equal(counts.length,4);
assert.deepEqual(first.spoken.map(x=>x.ordinal),[1,2,3,4]);
for(const [i,click] of counts.entries()){
  near(click.when,1.6+i*60/140);
  assert.equal(click.when,first.spoken[i].when);
}
const continued=first.voices.findLast(x=>x.note===held.note&&!x.cancelled);
near(continued.start,counts.at(-1).when+60/140);
assert(first.voices.filter(x=>x.note===held.note&&!x.cancelled).length>=2);

// The same anchor works for an eighth-note beat and a start between ticks.
const compound=simulation({...all,measures:all.measures.map(m=>({...m,numerator:6,denominator:8}))});
compound.synth.start(.037,{...options,bpm:100,count:2});
compound.advance(.41);
assert.deepEqual(compound.prepared,[{beat:.3,count:2}]);
for(const [i,voice] of compound.spoken.entries()){
  near(voice.when,.1+i*.3);
  assert.equal(voice.when,compound.clicks[i].when);
}
assert.equal(compound.spoken.length,2);
compound.synth.halt('paused');
assert(compound.spoken.at(-1).cancelled);
near(compound.synth.position,.037);

const heldAcross=all.notes.find(n=>all.measures.some(m=>n.attack<m.start-.01&&n.release>m.start+.01));
assert(heldAcross);
const seek=all.measures.find(m=>heldAcross.attack<m.start-.01&&heldAcross.release>m.start+.01);
const at=simulation(all);
at.synth.start(seek.start,options);
at.advance(.13);
assert(at.clicks.some(x=>x.count&&x.measure.number===seek.number));
at.advance(3.2);
assert(at.voices.some(v=>v.note===heldAcross));
const stop=simulation(selection);
stop.synth.start(0,{...options,wait:'category'});
stop.advance(12.13);assert.equal(stop.synth.state,'boundary');near(stop.synth.position,12);
stop.synth.start(12,{...options,wait:'key'});
stop.advance(33.5);assert.equal(stop.synth.state,'done');
assert.deepEqual(stop.spoken.map(x=>x.ordinal),[1,2,3,4,1,2,3,4]);
const cycle=simulation(selection);
cycle.synth.start(0,{...options,loop:true});
cycle.advance(32);
assert.equal(cycle.synth.state,'playing');
assert(cycle.clicks.filter(x=>x.measure.number===46&&x.tick===0).length>=2);
assert.equal(cycle.clicks.filter(x=>x.count).length,4);
const extended=planScore(score,{...settings,mode:'select',categories:[harmony.id],repeats:8});
const slow=simulation(extended);
slow.synth.start(0,{...options,bpm:40,count:0});
slow.advance(extended.total*1.5+.15);
assert.equal(slow.synth.state,'done');
assert.equal(slow.clicks.length,extended.total);
near(slow.synth.seconds,2880);
console.log('PASS 636 source measures, 13 categories, 756 played measures / 37:48, 1,872 voices, click/speech timing, fractional resume, eighth-note count, cancellation, tuning, repeats, live tempo, tied seek, waits and range loop');
