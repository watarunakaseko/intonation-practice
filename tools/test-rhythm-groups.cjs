const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {runInNewContext}=require('node:vm');

const html=readFileSync(join(__dirname,'../index.html'),'utf8');
const start=html.indexOf('const RHYTHM_DATA ='),end=html.indexOf('/* UI and transport for rhythm practice');
assert(start>=0&&end>start);
const {data,engine,groups,warnings,key}=runInNewContext(html.slice(start,end)+
 ';({data:RHYTHM_DATA,engine:RhythmEngine,groups:rhythmReviewGroups,warnings:rhythmReviewWarnings,key:rhythmReviewKey})');
const unit=.5;
const checked='✓',review='※',wrong='×';
const noteInputs=flat=>Array.from(flat.notes,({start,end})=>({start:start*unit,end:end*unit}));

function evaluate(bars,meter,input,loose=false){
 const flat=engine.flatten({meter,bars}),actual=input(flat);
 const result=engine.evaluate(flat.notes,flat.rests,actual,unit,loose);
 const before=JSON.stringify(result);
 const memberGroups=groups(flat,engine.beatLen(meter),engine.meterLen(meter));
 const flags=warnings(memberGroups,result,unit);
 assert.equal(JSON.stringify(result),before,'review must preserve the complete grading result');
 const matched=Array.from(result.notes.filter(note=>!note.missing),note=>note.a);
 assert(matched.every((index,i)=>i===0||index>matched[i-1]),'inputs match in order and at most once');
 assert(!matched.some(index=>result.extra.includes(index)));
 assert.equal(matched.length+result.extra.length,result.actual.length);
 for(const [id,{members}] of flags){
  const [kind,index]=id.split(':');
  assert.equal(result[kind][index].ok,true,'a failed symbol must remain ×');
  assert(members.some(part=>key(part.kind,part.index)===id));
 }
 const markers=Array.from(flat.notation,row=>Array.from(row.flatMap(tile=>tile.events),glyph=>{
  const kind=glyph.r?'rests':'notes';
  return !result[kind][glyph.index].ok?wrong:flags.has(key(kind,glyph.index))?review:checked;
 }).join(''));
 return {result,markers,memberGroups,flags};
}

const omit=(...indices)=>flat=>noteInputs(flat).filter((_,index)=>!indices.includes(index));
function check(name,bars,expected,input=noteInputs,meter='4/4'){
 const test=evaluate(bars,meter,input);
 assert.deepEqual(test.markers,expected,name);
 console.log('PASS',name);
 return test;
}

check('all correct, including 6/8', [['m35-0-3','m36-1-2']], ['✓✓✓✓'],noteInputs,'6/8');
const adjacent=[['m4-0-2','m8-1-2','m7-1-2']];
check('eighth pair correct',adjacent,['✓✓✓✓']);
check('eighth pair, second missed',adjacent,['※×✓✓'],omit(1));
check('eighth pair, second held too briefly',adjacent,['※×✓✓'],flat=>{
 const notes=noteInputs(flat);notes[1].end=notes[1].start+.05;return notes;
});
const firstMissing=check('eighth pair, first missed',adjacent,['×※✓✓'],omit(0));
assert(firstMissing.result.notes[1].ok&&firstMissing.result.notes[1].a===0);
check('four sixteenths within one beat', [['orig5']], ['※×※※'+'✓'.repeat(12)],omit(1));
const restPair=[['m9-1-2','m30-0-1','m8-1-2','m7-1-2']];
check('eighth rest and note, rest wrong',restPair,['×※✓✓'],flat=>[...noteInputs(flat),{start:.055,end:.165}]);
check('eighth rest and note, note missed',restPair,['※×✓✓'],omit(0));
const extra=check('unmatched press inside group, rest within tolerance',restPair,['※※✓✓'],flat=>[...noteInputs(flat),{start:.05,end:.07}]);
assert(extra.result.rests[0].ok&&extra.result.extra.length===1);
assert.equal(extra.flags.get('notes:0').hasShift,false);
assert.equal(extra.flags.get('notes:0').hasExtra,true);
const described=check('presses across rest and note', [['m8-1-2','m4-0-2','m7-1-2']], ['×※×✓'],()=>[{start:.32,end:.44},{start:.5,end:.75}]);
assert.deepEqual(Array.from(described.result.stats,stat=>stat.pct),[33,33,33,50]);
check('dotted quarter and eighth', [['orig13']], ['※×✓✓'],omit(1));
check('dotted eighth and sixteenth', [['orig15']], ['※×✓✓✓✓✓✓'],omit(1));
check('dotted half and quarter are independent', [['orig11']], ['✓×'],omit(1));
check('independent quarters', [['orig3']], ['✓×✓✓'],omit(1));
check('syncope with a held quarter', [['orig28']], ['※×※✓✓✓'],omit(1));
check('syncope with a tied pair', [['orig29']], ['※××※✓✓✓✓'],omit(1));
check('both glyphs of the same good tie get ※', [['orig29']], ['×※※※✓✓✓✓'],omit(0));
check('ambiguous crossing tie followed by a short note', [['orig27']], ['✓✓✓×✓'],omit(2));
check('6/8 groups use dotted-quarter beats', [['m35-0-3','m35-0-3']], ['※×※✓✓✓'],omit(1),'6/8');
check('review does not cross a barline', [['orig4'],['orig4']], ['✓✓✓✓✓✓※×','✓✓✓✓✓✓✓✓'],omit(7));
const tiedEnd=structuredClone(data.tiles.orig3),tiedStart=structuredClone(data.tiles.orig4);
tiedEnd.events.at(-1).ts=true;tiedStart.events[0].te=true;
data.tiles['cross-bar-end']=tiedEnd;data.tiles['cross-bar-start']=tiedStart;
check('cross-bar tie keeps its single timing judgment without spreading it', [['cross-bar-end'],['cross-bar-start']], ['✓✓✓×','×✓✓✓✓✓✓✓'],omit(3));
check('an extra input outside the group stays outside',adjacent,['✓✓×✓'],flat=>[...noteInputs(flat),{start:.65,end:.78}]);

for(const {id} of engine.playableMaterials){
 const {bars,meter}=engine.material(id);
 const test=evaluate(bars,meter,noteInputs);
 assert(test.markers.every(bar=>!bar.includes(review)&&!bar.includes(wrong)),`correct material ${id}`);
}
console.log('PASS perfect inputs for all',engine.playableMaterials.length,'playable materials');

// Exercise the unchanged matcher with reproducible batches of extra presses.
let seed=88,maxTiming=0;
const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
for(const loose of [false,true])for(let trial=0;trial<32;trial++){
 const {result}=evaluate([['m8-1-2','m4-0-2','m7-1-2'],['orig5']],'4/4',()=>{
  const actual=[];
  for(let t=0;t<4;t+=.035+random()*.1)actual.push({start:t,end:t+.005+random()*.025});
  return actual;
 },loose);
 assert(result.extra.length>0);
 for(const stat of result.stats.slice(0,3)){
  assert.equal(stat.total,result.notes.length+result.extra.length);
  maxTiming=Math.max(maxTiming,stat.pct);
 }
}
assert(maxTiming<50);
console.log('PASS 64 rapid-input trials, highest individual onset/length/end percentage:',maxTiming);
