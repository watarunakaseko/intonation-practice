import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {practice,preset,validate,pitches,cueScheduler,roots} from './practice.mjs';
import {segments,analyze} from './review.mjs';

// Exercise the app's real spelling, transposition, scale engine and pitch detector.
const html=readFileSync(new URL('../../index.html',import.meta.url),'utf8');
const code=html.split('\n').filter(line=>/^const (staffLetters|staffClefBase|STAFF_INSTRUMENTS|naturalPC|englishNames|scaleMod|scalePatterns|scaleMajorKeys|scaleMinorKeys)=/.test(line));
for(const name of ['parseGermanName','formatGermanName','staffGerman','staffMod','staffSpelledPitch','scaleKeyInfo','scaleTranspose','scaleBuild','detectStaffPitch','freePitch','scaleReviewSampleTimes']){
  const start=html.indexOf('function '+name+'(');
  const line=html.slice(start,html.indexOf('\n',start));
  code.push(line.endsWith('}')?line:html.slice(start,html.indexOf('\n}',start)+2));
}
const music=vm.runInNewContext(code.join('\n')+`
  ;({instruments:STAFF_INSTRUMENTS,concertNames:Object.keys(englishNames),letters:staffLetters,parse:parseGermanName,
  natural:naturalPC,transpose:staffSpelledPitch,solfege:staffSolf,major:scaleMajorKeys,minor:scaleMinorKeys,
  key:scaleKeyInfo,transposeKey:scaleTranspose,scale:scaleBuild,pitch:freePitch,sampleTimes:scaleReviewSampleTimes})`);
const build=(s={})=>practice({...preset,...s},music,123);
const near=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b);

test('concert B/H, chromatic direction, written octave, melodic and double accidentals',()=>{
  const base=build();
  assert.equal(base.series.map(n=>n.concert).join(' '),'B3 H3 C4 Cis4 D4 Dis4 E4 F4 Fis4 G4 Gis4 A4 B4 A4 As4 G4 Ges4 F4 E4 Es4 D4 Des4 C4 H3 B3');
  assert.equal(base.series[0].written,'ド4');
  assert.equal(base.series[1].written,'ド♯4');
  assert.equal(build({instrument:'piccolo'}).pitch(0).written,'シ♭2');
  assert.equal(build({instrument:'tenorSax'}).pitch(0).written,'ド5');
  assert.equal(build({type:'melodic',root:'A'}).series.map(n=>n.concert).join(' '),'A3 H3 C4 D4 E4 Fis4 Gis4 A4 G4 F4 E4 D4 C4 H3 A3');
  assert.equal(build({type:'harmonic',root:'Ais'}).series[6].concert,'Gisis4');
  assert.equal(build({type:'major',root:'Ces',instrument:'C'}).pitch(0).midi,47);
  assert.equal(build({type:'single',root:'His'}).pitch(0).midi,60);
  assert.equal(base.begin,4);assert.equal(base.end,304);
});

test('all keys, 49 named instruments/transpositions, 1–2 octaves and three directions',()=>{
  const steps={major:[0,2,4,5,7,9,11],natural:[0,2,3,5,7,8,10],harmonic:[0,2,3,5,7,8,11],melodic:[0,2,3,5,7,9,11],chromatic:Array.from({length:12},(_,i)=>i)};
  for(const [instrument,inst] of Object.entries(music.instruments)){
    if(instrument==='custom')continue;
    for(const type of Object.keys(steps))for(const root of roots(type,music))for(const direction of ['up','down','both'])for(const span of [1,2]){
      const notes=pitches({...preset,instrument,type,root,direction,span},music);
      const n=span*steps[type].length;
      assert.equal(notes.length,(direction==='both'?2:1)*n+1);
      const [letter,alter]=music.parse(root);
      for(const [i,p] of notes.entries()){
        const down=direction==='down'||i>n, j=direction==='down'?n-i:i>n?2*n-i:i;
        const pattern=steps[type==='melodic' && down?'natural':type];
        assert.equal(p.midi,48+music.natural[letter]+alter+pattern[j%pattern.length]+12*Math.floor(j/pattern.length));
        const w=p.note;
        assert.equal(w.midi+inst.shift,p.midi);
        assert.equal(w.midi,12*(w.oct+1)+music.natural[music.letters[w.letter]]+w.alter);
        assert.ok(Math.abs(w.alter)<=2);
      }
    }
  }
});

test('whitelist, custom order, repeat, time cuts, stable random lookahead',()=>{
  for(const patch of [{mode:'ensemble'},{instrument:'custom'},{record:true},{root:'__proto__'},{notes:['bad']},{notes:['A4','A4'],type:'random'},{seconds:0},{rest:-1},{bpm:240.1},{guide:'on'},{type:'sequence'}])
    assert.throws(()=>validate({...preset,...patch},music));
  const seq=build({type:'sequence',notes:['B3','H3','B3'],rounds:2});
  assert.equal(seq.pitch(3).concert,'B3');assert.equal(seq.pitch(6),null);
  const plan=build({type:'random',notes:['B3','Ces4','A4'],limit:'free'});
  for(let i=0;i<500;i++) {
    const next=plan.read(plan.start(i)).next;
    assert.equal(next,plan.read(plan.stop(i)).next);
    assert.equal(next,plan.read(plan.start(i+1)).current);
  }
  assert.equal(build({type:'single',limit:'time',seconds:7}).read(11).phase,'end');
  const tail=build({limit:'time',seconds:10,guide:'through'});
  assert.equal(tail.read(12).next,null);
  assert.equal(tail.reference(1),null);
  assert.equal(tail.read(13.1).beats,1);
  assert.equal(tail.read(14).remaining,0);
});

test('count, click grid, hold/rest boundaries and cue cursor under repeated lookahead',()=>{
  for(const meter of ['2/4','3/4','4/4','6/8'])for(const bpm of [40,60,137,240])for(const countIn of [0,1,2])
  for(const rest of [0,1,4])for(const guide of ['off','rest','through']){
    const s={...preset,meter,bpm,countIn,rest,guide,type:'sequence',notes:['B3','H3','C4'],hold:2};
    const p=build(s),events=[];
    const schedule=cueScheduler(p,s,cue=>events.push(cue));
    for(let i=0;i<countIn*Number(meter[0]);i++)assert.equal(p.read(i*p.beat).number,i%Number(meter[0])+1);
    for(let t=-.14;t<p.end;t+=.025){
      schedule?.(t,Math.max(p.begin,t+.12));schedule?.(t,Math.max(p.begin,t+.12));
    }
    assert.equal(events.length,guide==='through'?3:guide==='rest' && rest*p.beat>=.5?2:0);
    for(let i=0;i<3;i++){
      assert.equal(p.read(p.start(i)).phase,'play');
      assert.equal(p.read(p.start(i)).current,p.pitch(i));
      assert.equal(p.read(p.stop(i)).phase,rest?'rest':i===2?'end':'play');
    }
    for(const cue of events) {
      const i=p.series.indexOf(cue.note);
      assert.ok(cue.from>=p.begin);
      assert.equal(p.read(cue.from+.001).sounding,cue.note);
      if(guide==='rest'){
        assert.ok(cue.from>p.stop(i-1) && cue.to<p.start(i));
        assert.equal(p.read(cue.from).next,cue.note);
      } else near(cue.to,p.stop(i));
    }
    assert.equal(p.read(p.end).phase,'end');
  }
});

test('capture excludes rests, actual pitch detection, dynamics and low-confidence frames',()=>{
  const rows=segments(build(),15);
  assert.equal(rows.length,2);assert.equal(rows[0].end,8);assert.equal(rows[1].start,12);assert.equal(rows[1].end,15);
  for(const rate of [44100,48000]) {
    const pcm=new Float32Array(rate*1.5);
    for(const target of [110,220,442,880]) {
      for(let j=0;j<pcm.length;j++){
        const t=j/rate;
        pcm[j]=(.08*2**Math.floor(t*2))*Math.sin(2*Math.PI*target*(t<.29?2**(30/1200):1)*t);
      }
      const {attack,sustain,levels}=analyze(pcm,rate,target,music);
      near(attack.center,30,3);near(sustain.center,0,3);assert.ok(sustain.spread<8);
      near(levels[0],-12,.2);near(levels[1],-6,.2);near(levels[2],0);
    }
    assert.equal(analyze(pcm.fill(0),rate,442,music).levels,null);
    let state=1;
    for(let j=0;j<pcm.length;j++)pcm[j]=((state=Math.imul(state,16807)|0)/2**31)*.1;
    const noise=analyze(pcm,rate,442,music);
    assert.equal(noise.attack,null);assert.equal(noise.sustain,null);
  }
});

test('only playing samples feed the attack and sustain comparisons, even if the rest is louder',()=>{
  const rate=44100, plan=build({type:'sequence',notes:['A4','A5'],bpm:120,hold:2,rest:2,guide:'rest'});
  const pcm=Float32Array.from({length:4*rate},(_,j)=>{
    const t=j/rate;
    return t<1?.1*Math.sin(2*Math.PI*442*t):t<2?.9*Math.sin(2*Math.PI*884*t):
      t<3?.12*Math.sin(2*Math.PI*884*2**(-20/1200)*t):0;
  });
  const parts=segments(plan,4);
  assert.equal(parts.length,2);
  for(const [i,{start,end,note}] of parts.entries()) {
    const m=analyze(pcm.subarray(start*rate,end*rate),rate,442*2**((note.midi-69)/12),music);
    near(m.attack.center,-20*i,1);near(m.sustain.center,-20*i,1);
    for (const db of m.levels) near(db,0,.1);
  }
});

test('a clipped final hold and a 6/8 unlimited exercise keep beat, cursor and capture independent',()=>{
  const partial=build({type:'single',bpm:120,rest:0,guide:'through',limit:'time',seconds:1});
  assert.equal(partial.reference(0).to,partial.end);
  assert.equal(partial.reference(1),null);
  const p=build({type:'single',meter:'6/8',countIn:2,bpm:240,rest:0,hold:1,guide:'through',limit:'free'});
  near(p.begin,3);
  const rows=segments(p,600);
  assert.equal(rows.length,2400);
  near(rows.at(-1).end,600);
  near(p.reference(2399).to,p.reference(2400).from);
  assert.equal(p.read(p.begin+600).phase,'play');
  assert.equal(p.read(p.begin+600).i,2400);
  assert.equal(build({type:'single',root:'Fes',instrument:'dTrumpet'}).pitch(0).written,'ミ♭♭3');
});
