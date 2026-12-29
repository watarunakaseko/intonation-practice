import assert from 'node:assert/strict';
import {defaults,resolve,range,rootFor} from '../lab/phrase/editor.mjs';
import {STAFF_INSTRUMENTS} from '../lab/phrase/shared.mjs';

const phrase=(notes,extra={})=>resolve({...defaults('C'),...extra,notes});
const near=(a,b)=>assert.ok(Math.abs(a-b)<.001,a+' ≠ '+b);
for(const [id,inst] of Object.entries(STAFF_INSTRUMENTS)){
  const s=defaults(id);
  s.notes=[{d:28}];
  assert.equal(s.clef,inst.clef);
  const [c]=resolve(s);
  assert.equal(c.midi,60+inst.shift);
  assert.equal(c.cents,0);
  const {low,high}=range(s);
  const hz=s.a4*2**((c.midi-69)/12);
  assert.ok(low<hz&&hz<high);
}
for(const [id,concert] of [['bbTrumpet','B♭3'],['altoSax','E♭3'],['bassClarinet','B♭2'],['piccolo','C5'],['glockenspiel','C6'],['doubleBass','C3']]){
  assert.equal(phrase([{d:28}],defaults(id))[0].concert,concert);
}
const naturals=Array.from({length:7},(_,i)=>({d:28+i}));
for(let key=-7;key<=7;key++){
  const notes=phrase(naturals,{key});
  assert.equal(notes.reduce((a,n)=>a+n.alter,0),key);
  const order=key<0?'BEADGCF':'FCGDAEB';
  for(const n of notes)assert.equal(n.alter,order.indexOf(n.written[0])<Math.abs(key)?Math.sign(key):0);
  for(let acc=-2;acc<=2;acc++){
    const [f,g]=phrase([{d:31,acc},{d:31}],{key});
    assert.equal(f.midi,65+acc);
    assert.equal(g.midi,notes[3].midi);
  }
}
const bar=[{d:31,acc:0},{d:31},{d:38},{d:31,tie:false,bar:true}];
assert.deepEqual(phrase(bar,{key:1,measures:true}).map(n=>n.alter),[0,0,1,1]);
assert.deepEqual(phrase(bar,{key:1}).map(n=>n.alter),[0,1,1,1]);
const C={root:0,offset:0}, A={root:9,offset:0};
const [cs,db]=phrase([{d:28,acc:1,rule:C},{d:29,acc:-1,rule:C}]);
assert.equal(cs.midi,db.midi);
assert.match(cs.description,/増1度/);
assert.match(db.description,/短2度/);
const repeated=phrase([{d:30,rule:C},{d:30,rule:A},{d:30,rule:C,tie:true,change:{fraction:.45,rule:A}},{d:30}]);
assert.equal(rootFor(repeated[0],'長3度'),'C');
assert.equal(rootFor(repeated[0],'完全5度'),'A');
assert.equal(rootFor(repeated[0],'増4度'),'B♭');
assert.equal(rootFor(repeated[0],'減5度'),'A♯');
near(repeated[0].cents,-13.6863);
near(repeated[1].cents,1.955);
assert.equal(repeated[2].tie,true);
assert.equal(repeated[2].change.fraction,.45);
near(repeated[2].change.cents,1.955);
assert.equal(repeated[3].cents,0);
const [third,direct,alt]=phrase([{d:30,rule:{...C,offset:6}},{d:30,rule:{direct:4.3}},{d:30,rule:{...C,ratio:'81/64'}}]);
near(third.cents,-7.6863);
near(direct.cents,4.3);
near(alt.cents,7.820);
const [a,b,c]=phrase([{d:30,value:8,dot:true},{d:30,value:4,count:3,inTime:2,rest:true},{d:30,tie:true}],{bpm:60});
near(a.seconds,.75);
near(b.seconds,2/3);
assert.equal(c.tie,false);
assert.equal(phrase([{d:31,acc:1},{d:31,bar:true,tie:true}],{measures:true})[1].midi,66);
console.log('Phrase editor OK:',Object.keys(STAFF_INSTRUMENTS).length,'instruments, 15 keys × 5 accidentals, enharmonic intervals, ties, duration, root & ratio changes');
