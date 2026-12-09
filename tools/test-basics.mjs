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
  const voices=[], clicks=[];
  const synth=new Playback(plan,{
    now:()=>time,
    note(note,start,end){const node={note,start,end};voices.push(node);return node;},
    click(when,tick,measure,count){
      if (tick%12!==0) return;
      const node={when,tick,measure,count};clicks.push(node);return node;
    },
    release(node,end){node.end=end;node.retimed=true;},
    cancel(node){if ((node.when??node.start)>time) node.cancelled=true;}
  });
  function advance(to){
    for (;time+.018<to;) {time+=.018;synth.tick();}
    time=to;synth.tick();
  }
  return {synth,voices,clicks,advance};
}

const full=simulation(all);
full.synth.start(0,options,true);
full.advance(2272);
assert.equal(full.synth.state,'done');
near(full.synth.seconds,2268);
assert.equal(full.clicks.filter(x=>x.count).length,4);
assert.equal(full.clicks.filter(x=>!x.count).length,all.total);
for (const [i,click] of full.clicks.entries()) near(click.when,.1+i*.75,.007);
assert.equal(full.voices.length,all.notes.length);
for (const [i,event] of full.voices.entries()) {
  const expected=all.notes[i];
  near(event.start,3.1+expected.attack*.75,.007);
  near(event.end,3.1+expected.release*.75);
}
const first=simulation(all);
first.synth.start(0,options,false);
first.advance(.32);
const held=first.voices.find(voice=>voice.start<.32&&voice.end>.4);
assert(held);
const position=first.synth.current();
first.synth.retime(140);
near(first.synth.current(),position);
assert(held.retimed);
first.advance(.98);
assert.equal(first.voices.filter(x=>x.note===held.note&&!x.cancelled).length,1);
const lastClick=first.clicks.findLast(x=>!x.cancelled);
near(lastClick.when,first.synth.timeAt(first.synth.plan.measures[0].start+lastClick.tick/12),.007);
first.synth.halt('paused');
const paused=first.synth.position;
first.advance(1.5);
near(first.synth.position,paused);
first.synth.start(paused,{...options,bpm:140},false);
first.advance(1.62);
assert(first.voices.filter(x=>x.note===held.note&&!x.cancelled).length>=2);

const heldAcross=all.notes.find(n=>all.measures.some(m=>n.attack<m.start-.01&&n.release>m.start+.01));
assert(heldAcross);
const seek=all.measures.find(m=>heldAcross.attack<m.start-.01&&heldAcross.release>m.start+.01);
const at=simulation(all);
at.synth.start(seek.start,options,false);at.advance(.13);
assert(at.voices.some(v=>v.note===heldAcross));
const stop=simulation(selection);
stop.synth.start(0,{...options,wait:'category'},false);
stop.advance(9.13);assert.equal(stop.synth.state,'boundary');near(stop.synth.position,12);
stop.synth.start(12,{...options,wait:'key'},true);
stop.advance(30.5);assert.equal(stop.synth.state,'done');
const cycle=simulation(selection);
cycle.synth.start(0,{...options,loop:true},false);
cycle.advance(29);
assert.equal(cycle.synth.state,'playing');
assert(cycle.clicks.filter(x=>x.measure.number===46&&x.tick===0).length>=2);
const extended=planScore(score,{...settings,mode:'select',categories:[harmony.id],repeats:8});
const slow=simulation(extended);
slow.synth.start(0,{...options,bpm:40},false);
slow.advance(extended.total*1.5+.15);
assert.equal(slow.synth.state,'done');
assert.equal(slow.clicks.length,extended.total);
near(slow.synth.seconds,2880);
console.log('PASS 636 source measures, 13 categories, 756 played measures / 37:48, 1,872 voices, count-in & click timeline, tuning, repeats, live tempo, tied seek, waits and range loop');
