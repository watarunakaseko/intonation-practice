/* Run the real rhythm engine against every curated classroom practice pattern. */
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {runInNewContext} = require('node:vm');
const read = path => readFileSync(join(__dirname,'..',path),'utf8');

const html = read('index.html');
const start = html.indexOf('const RHYTHM_DATA =');
const end = html.indexOf('/* UI and transport for rhythm practice');
assert(start >= 0 && end > start, 'Could not locate the production rhythm engine');
const {engine,data} = runInNewContext(html.slice(start,end)+';({engine:RhythmEngine,data:RHYTHM_DATA})');
const {reading,rhythm} = runInNewContext(read('learning/steps.js')+';window.UTLearningSteps',{window:{}});

const target = {
 quarter: n => n.typ==='quarter' && n.d===1 && !n.r,
 half: n => n.typ==='half' && n.d===2 && !n.r,
 rest: n => n.typ==='quarter' && n.d===1 && n.r,
 eighth: n => n.typ==='eighth' && !n.r,
 'dotted-half': n => n.typ==='half' && n.d===3 && !n.r,
 sixteenth: n => n.typ==='16th' && !n.r,
 'dotted-quarter': n => n.typ==='quarter' && n.d===1.5 && !n.r,
 tie: n => n.ts || n.te
};

for (const list of [reading,rhythm]) {
 assert.equal(new Set(list.map(step=>step.id)).size,list.length);
 for (const step of list) assert(step.name&&step.goal&&step.description&&step.help,step.id);
}

for (const step of rhythm) {
 const {meter,id,patterns}=step;
 if (patterns) {
  for (const bar of patterns) {
   assert(engine.standardBeaming(bar,meter),id+': beam grouping');
   assert.equal(engine.flatten({meter,bars:[bar]}).total,engine.meterLen(meter),id+': bar length');
   assert(bar.flatMap(tile=>data.tiles[tile].events).some(target[id]),id+': target note');
  }
 } else {
  for (let trial=0;trial<10;trial++) {
   const question=engine.question(meter,step.level,step.bars,[]);
   assert(question,id+': did not generate a question');
   assert.equal(engine.flatten(question).total,engine.meterLen(meter)*step.bars);
  }
 }
}
console.log('Step IDs, descriptions, note values, meter and beam grouping are valid.');
