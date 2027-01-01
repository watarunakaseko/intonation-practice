import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {practice,preset,validate,pitches,cueScheduler,roots,endpoints,tonicBounds,gaugeTicks} from './practice.mjs';
import {audioPlan} from './ui.mjs';
import {segments,analyze,trace} from './review.mjs';

// Exercise the app's real spelling, transposition, scale engine and pitch detector.
const html=readFileSync(new URL('../../index.html',import.meta.url),'utf8');
const code=html.split('\n').filter(line=>/^const (staffLetters|staffClefBase|STAFF_INSTRUMENTS|naturalPC|englishNames|scaleMod|scalePatterns|scaleMajorKeys|scaleMinorKeys)=/.test(line));
for(const name of ['staffNote','staffFromPitch','staffConcertPitch','staffShift','staffDiatonic','parseGermanName','formatGermanName','staffGerman','staffMod','staffSpelledPitch','scaleKeyInfo','scaleTranspose','scaleBuild','detectStaffPitch','freePitch','scaleReviewSampleTimes']){
  const start=html.indexOf('function '+name+'(');
  const line=html.slice(start,html.indexOf('\n',start));
  code.push(line.endsWith('}')?line:html.slice(start,html.indexOf('\n}',start)+2));
}
const music=vm.runInNewContext(code.join('\n')+`
  ;({staffNote,staffFromPitch,concert:staffConcertPitch,available:midi=>midi>=12&&midi<=119,instruments:STAFF_INSTRUMENTS,concertNames:Object.keys(englishNames),letters:staffLetters,parse:parseGermanName,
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
    assert.equal(next,plan.read(plan.stop(i)).current);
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
  for(const rest of [0,1,4,32])for(const guide of ['off','rest','through']){
    const s={...preset,meter,bpm,countIn,rest,guide,type:'sequence',notes:['B3','H3','C4'],hold:2};
    const p=build(s),events=[];
    const schedule=cueScheduler(p,s,cue=>events.push(cue));
    for(let i=0;i<countIn*Number(meter[0]);i++)assert.equal(p.read(i*p.beat).number,i%Number(meter[0])+1);
    for(let t=-.14;t<p.end;t+=.025){
      schedule?.(t,Math.max(p.begin,t+.12));schedule?.(t,Math.max(p.begin,t+.12));
    }
    assert.equal(events.length,guide==='through'?3:guide==='rest'?Number(!!countIn)+(rest?2:0):0);
    for(let i=0;i<3;i++){
      assert.equal(p.read(p.start(i)).phase,'play');
      assert.equal(p.read(p.start(i)).current,p.pitch(i));
      assert.equal(p.read(p.stop(i)).phase,rest?'rest':i===2?'end':'play');
    }
    for(const cue of events) {
      const i=p.series.indexOf(cue.note);
      near(cue.from,i?p.stop(i-1):0);
      assert.equal(p.read(cue.from).sounding,cue.note);
      assert.equal(p.read(cue.to-.00001).sounding,cue.note);
      assert.equal(p.read(cue.to).sounding??null,guide==='through'?p.pitch(i+1):null);
      assert.equal(p.read(cue.from+.001).sounding,cue.note);
      if(guide==='rest'){
        near(cue.to,p.start(i));
        assert.equal(p.read(cue.from).current,cue.note);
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

const rangeSettings=(range,extra={})=>({
  ...validate({...preset,mode:'group'},music),range,...extra
});
test('one-octave defaults match concert and written tonics, including enharmonic keys',()=>{
  for(const [instrument,inst] of Object.entries(music.instruments)){
    if(instrument==='custom')continue;
    for(const type of ['major','natural','harmonic','melodic'])for(const root of roots(type,music)){
      const s=rangeSettings([],{type,root,instrument,mode:'solo',clef:inst.clef});
      const anchor=(s.clef==='bass'?48:60)+inst.shift;
      s.range=tonicBounds(s,music,anchor).map(n=>[n.row,n.col]);
      const [low,high]=endpoints(s,music),notes=pitches(s,music);
      assert.equal(notes.length,15);
      assert.equal(low.actual.german,root);
      assert.ok(Math.abs(low.actual.midi-anchor)<=6);
      assert.equal(high.actual.midi-low.actual.midi,12);
      for(const [p,n] of [[low,notes[0]],[high,notes[7]]]){
        assert.equal(p.actual.label,n.concert);
        assert.equal(p.note.german,n.note.german);
        assert.equal(p.note.oct,n.note.oct);
      }
    }
  }
  for(const root of music.major)for(const anchor of [12,119,120]){
    const s=rangeSettings([],{type:'major',root});
    const bounds=tonicBounds(s,music,anchor);
    assert.ok(bounds.every(n=>music.available(n.midi)));
    assert.equal(bounds[1].midi-bounds[0].midi,12);
  }
});

test('Es major can start and finish on concert B in ensemble and on B♭ clarinet',()=>{
  const concert='B3 C4 D4 Es4 F4 G4 As4 B4'.split(' ');
  const written='ド4 レ4 ミ4 ファ4 ソ4 ラ4 シ♭4 ド5'.split(' ');
  for(const mode of ['group','solo'])for(const direction of ['up','down','both']){
    const s={...validate({...preset,mode},music),type:'major',root:'Es',direction};
    const plan=practice(s,music);
    const order=ns=>direction==='up'?ns:direction==='down'?[...ns].reverse():ns.concat(ns.slice(0,-1).reverse());
    assert.deepEqual(Array.from(plan.series,n=>n.concert),order(concert));
    if(mode==='solo')assert.deepEqual(Array.from(plan.series,n=>n.written),order(written));
    for(const [i,n] of plan.series.entries()){
      assert.equal(plan.read(plan.start(i)).current,n);
      if(i)assert.equal(plan.read(plan.stop(i-1)).current,n);
    }
  }
});

test('staff addresses preserve all accidentals, both clefs and the sounding bounds',()=>{
  for(const [instrument,inst] of Object.entries(music.instruments)){
    if(instrument==='custom')continue;
    for(const clef of ['treble','bass'])for(let col=0;col<6;col++){
      const row=clef==='treble'?7:21;
      const s=rangeSettings([[row,col],[row+3,col]],{instrument,mode:'solo',clef});
      const result=pitches(s,music);
      assert.equal(result[0].midi,60+[-2,-1,0,0,1,2][col]+inst.shift);
      assert.equal(result.at(-1).midi,result[0].midi);
      assert.equal(result[0].note.col,col);
      assert.equal(result[5].note.col,col);
      assert.equal(result.length,11);
      for(const p of result)assert.equal(p.midi,p.note.midi+inst.shift);
    }
  }
  for(const range of [[[8,2],[7,2]],[[7,9],[8,2]],[[7,2]],[[7,2],[100,2]],[[7,2],[8,2,3]],[[7,2],null]])
    assert.throws(()=>pitches(rangeSettings(range),music));
  assert.throws(()=>pitches(rangeSettings([[7,4],[7,4]],{type:'major',root:'C'}),music),/範囲/);
  assert.equal(pitches(rangeSettings([[7,4],[7,4]]),music).length,1);
  assert.deepEqual(build({type:'sequence',notes:['H1','B7','H1']}).series.map(p=>p.concert),['H1','B7','H1']);
  assert.equal(build({octave:6,span:2,root:'His'}).pitch(24).concert,'His8');
});

test('arbitrary bounds clip each scale direction, including a non-tonic melodic turnaround',()=>{
  const selection=[[8,4],[12,1]]; // D sharp to A flat in octave 4
  const names=(type,direction,root)=>pitches(rangeSettings(selection,{type,direction,...(root?{root}:{})}),music).map(p=>p.concert).join(' ');
  assert.equal(names('chromatic','up'),'Dis4 E4 F4 Fis4 G4 As4');
  assert.equal(names('chromatic','down'),'As4 G4 Ges4 F4 E4 Dis4');
  assert.equal(names('major','both','C'),'E4 F4 G4 F4 E4');
  assert.equal(names('natural','down','A'),'G4 F4 E4');
  assert.equal(names('harmonic','both','A'),'E4 F4 Gis4 F4 E4');
  assert.equal(names('melodic','both','A'),'E4 Fis4 Gis4 G4 F4 E4');
  for(const type of ['major','natural','harmonic','melodic'])for(const root of roots(type,music)){
    for(const direction of ['up','down','both']){
      const notes=pitches(rangeSettings([[-1,1],[23,4]],{type,root,direction,mode:'solo',instrument:'altoSax'}),music);
      for(const n of notes){
        assert.ok(n.note.midi>=46 && n.note.midi<=89);
        assert.equal(n.midi,n.note.midi-9);
      }
      const peak=notes.findIndex(n=>n.midi===Math.max(...notes.map(p=>p.midi)));
      for(let i=1;i<notes.length;i++)assert.equal(Math.sign(notes[i].midi-notes[i-1].midi),i<=peak?1:-1);
    }
  }
});

test('a rest advances the displayed pair once and leaves capture and scheduling on their own time',()=>{
  for(const type of ['sequence','random'])for(const guide of ['off','rest','through'])for(const rest of [0,1,4,32]){
    const plan=build({type,guide,rest,notes:['B3','H3','C4'],rounds:2,hold:2});
    for(const t of [-1,0,plan.begin-.01])assert.equal(plan.read(t).current,plan.pitch(0));
    for(let i=0;i<6;i++){
      const before=plan.read(plan.stop(i)-.001);
      assert.equal(before.current,plan.pitch(i));
      const at=plan.read(plan.stop(i));
      if(at.phase==='end')continue;
      assert.equal(at.current,before.next);
      assert.equal(at.next,plan.pitch(i+2));
      if(rest)assert.equal(at.i,i);
      if(at.current){
        const play=plan.read(plan.start(i+1));
        assert.equal(play.current,at.current);
        assert.equal(play.next,at.next);
        const cue=plan.reference(i+1);
        if(cue)assert.equal(plan.read(cue.from+.01).current,cue.note);
      }else assert.equal(at.sounding,null);
    }
    const rows=segments(plan,plan.end-plan.begin);
    assert.equal(rows.length,6);
    rows.forEach((r,i)=>{
      assert.equal(r.note,plan.pitch(i));
      near(r.start,plan.start(i)-plan.begin);near(r.end,plan.stop(i)-plan.begin);
    });
  }
  const timed=build({limit:'time',seconds:9,guide:'rest'});
  assert.equal(timed.read(12).current,null);
  assert.equal(timed.read(12).next,null);
  assert.equal(timed.read(12).sounding,null);
});

test('cue reservations cover long rests and recover once after a stalled tick',()=>{
  const s={...preset,countIn:0,bpm:40,rest:32,guide:'rest'};
  const p=build(s),events=[];
  const schedule=cueScheduler(p,s,cue=>events.push(cue));
  schedule(-.14,0);
  assert.equal(events.length,0);
  schedule(11.9,12);
  assert.deepEqual(events,[p.reference(1)]);
  schedule(73,73.1);
  schedule(73,73.1);
  assert.deepEqual(events,[p.reference(1),p.reference(2)]);
  schedule(180,180.1);
  assert.equal(events.length,2);
});

test('one envelope for adjacent unisons, ordered gain ramps on a clipped last note',()=>{
  function render(extra) {
    const s={...preset,type:'sequence',notes:['B3','B3','C4'],hold:1,rest:0,guide:'through',...extra};
    const plan=build(s),events=[];
    const context={currentTime:0,createGain(){
      const ramps=events.at(-1).ramps;
      const log=(value,time)=>ramps.push([time,value]);
      return {connect(){},disconnect(){},gain:{value:.32,setValueAtTime:log,linearRampToValueAtTime:log,
        cancelScheduledValues(t){while(ramps.length && ramps.at(-1)[0]>=t)ramps.pop()}}};
    }};
    const api={oscillator(midi){
      const event={midi,ramps:[]};events.push(event);
      return {connect(){},start(t){event.start=t},stop(t){event.end=t}};
    }};
    const audio=audioPlan(api,plan,s,1,context,{});
    audio.schedule(-1,plan.end);
    audio.schedule(-1,plan.end);
    for(const {ramps,start,end} of events){
      assert.deepEqual(ramps,[[start,0],[ramps[1][0],.32],[ramps[2][0],.32],[end,0]]);
      assert.ok(ramps.slice(1).every(([at],i)=>at>ramps[i][0]));
    }
    return {events,audio,context};
  }
  const {events,audio,context}=render({});
  assert.deepEqual(events.map(v=>[v.midi,v.start,v.end]),[[58,1,7],[60,7,8]]);
  context.currentTime=4;audio.cancel();
  near(events[0].end,4.008);
  const clipped=render({notes:['B3','C4'],bpm:61,countIn:0,limit:'time',seconds:1});
  assert.equal(clipped.events.length,2);
  near(clipped.events[1].end,2);
  assert.equal(render({rest:1,guide:'rest'}).events.length,3);
});

test('eighth ticks and progress follow the absolute meter, including clipped holds and rests',()=>{
  for(const meter of ['2/4','3/4','4/4','6/8'])for(const bpm of [40,60,137,240])
  for(const countIn of [0,1,2])for(const hold of [1,4,32])for(const rest of [0,2,32]){
    const plan=build({meter,bpm,countIn,hold,rest,limit:'time',seconds:37});
    const eighth=plan.beat/(meter==='6/8'?1:2);
    for(let from=0;from<plan.end-1e-7;) {
      const state=plan.read(from), {to}=state;
      near(state.from,from);
      assert.ok(to>from);
      near(state.progress,0);
      near(plan.read(from+(to-from)*.37).progress,.37);
      const marks=gaugeTicks(state,plan.beat,meter);
      assert.equal(marks.length,Math.ceil((to-from)/eighth-1e-8)-1);
      marks.forEach(({fraction,major},i)=>{
        const at=from+fraction*(to-from);
        near(at,from+(i+1)*eighth);
        assert.equal(major,Math.round(at/eighth)%(meter==='6/8'?3:2)===0);
        near(plan.read(at).progress,fraction);
      });
      from=to;
    }
  }
  // 137 BPM for 1 second is 4 + 17/30 eighths. No stretched last tick.
  for(const hold of [1,3]) {
    const plan=build({hold,rest:3,bpm:137,limit:'time',seconds:1});
    const state=plan.read(plan.end-.01);
    assert.equal(state.phase,hold===1?'rest':'play');
    near(gaugeTicks(state,plan.beat,'4/4').at(-1).fraction,hold===1?60/77:120/137);
  }
});

test('pitch and RMS traces break on unreliable windows, silence, missing intervals and note boundaries',()=>{
  const rate=48000,target=442;
  const pcm=Float32Array.from({length:rate*2},(_,i)=>{
    const t=i/rate;
    const amplitude=t<.8?.25:t<1?0:.5;
    return amplitude*Math.sin(2*Math.PI*target*2**(-22/1200)*t);
  });
  const result=analyze(pcm,rate,target,music);
  near(result.attack.center,-22,1);near(result.sustain.center,-22,1);
  near(result.amplitude[1].db,20*Math.log10(.25/Math.SQRT2),.1);
  near(result.amplitude.at(-1).db-result.amplitude[1].db,6.02,.1);
  assert.ok(result.frames.some(f=>f.t>.85 && f.t<.95 && !Number.isFinite(f.cents)));
  const series=[{start:0,result},{start:2,result:{error:'missing'}},{start:4,result}];
  for(const [name,key] of [['frames','cents'],['amplitude','db']]){
    const path=trace(series,name,key,t=>t,v=>v);
    assert.equal(path.match(/M/g).length,4);
    assert.doesNotMatch(path,/NaN|Infinity/);
  }
  const mock=confidence=>({...music,pitch:(_p,_r,t)=>({hz:target,confidence:confidence(t)})});
  const gap=analyze(pcm,rate,target,mock(t=>t>.6 && t<.7?.899:.9));
  assert.equal(trace([{start:0,result:gap}],'frames','cents',t=>t,v=>v).match(/M/g).length,2);
  for(const r of [analyze(pcm,rate,target,mock(t=>t>1.1?1:.5)),
    analyze(pcm,rate,target,mock(t=>t<.9?1:.5)),analyze(pcm.fill(0),rate,target,music)]){
    assert.equal(r.attack,null);assert.equal(r.sustain,null);
    assert.ok(r.frames.every(f=>!Number.isFinite(f.cents)));
  }
  const fragment=segments(build({hold:1,rest:0,limit:'time',seconds:3}),1.04);
  near(fragment[1].end-fragment[1].start,.04);
  assert.equal(analyze(pcm.subarray(0,rate*.04),rate,target,music).frames.length,0);
  let called=0;
  const disabled=analyze(pcm,rate,null,{pitch:()=>called++,sampleTimes:()=>called++});
  assert.equal(called,0);
  assert.equal(disabled.frames.length,0);
  assert.ok(disabled.amplitude.every(f=>!Number.isFinite(f.db)));
});

test('review boundaries use take samples, not subsequent reference or exercise settings',async()=>{
  const {targetHz,envelope}=await import('./playback.mjs');
  const {graphWindow}=await import('./review.mjs');
  for(const rate of [44100,48000]) {
    const plan=build({bpm:137,hold:2,rest:1,countIn:2,limit:'time',seconds:10});
    const length=Math.round((5*plan.slot+.003)*rate);
    const rows=segments(plan,length/rate,rate);
    assert.equal(rows.length,6);
    assert.equal(rows[0].start,0);
    for(const [i,row] of rows.entries()) {
      near(row.start*rate,Math.round(i*plan.slot*rate));
      near(row.end*rate,Math.min(length,Math.round((plan.stop(i)-plan.begin)*rate)));
      for(const hz of [440,442])near(targetHz({hz},row),hz*2**((row.note.midi-69)/12));
    }
    const times=[];
    const push=(_,t)=>times.push(t);
    const {start,end}=rows.at(-1);
    envelope({setValueAtTime:push,linearRampToValueAtTime:push},start,end);
    assert.equal(times[0],start);
    assert.equal(times.at(-1),end);
    assert.ok(times.every((t,i)=>!i||t>times[i-1]));
    const silentTail=segments(plan,1,rate);
    assert.equal(silentTail.length,1);
    assert.ok(silentTail[0].end<1);
  }
  assert.deepEqual(graphWindow(0,600,10,100),{start:100,end:110});
  assert.deepEqual(graphWindow(0,599.25,30,599.25),{start:569.25,end:599.25});
  assert.deepEqual(graphWindow(100,128,10,127),{start:118,end:128});
  assert.deepEqual(graphWindow(100,128,30,127),{start:100,end:128});
  assert.deepEqual(graphWindow(100,128,0,122),{start:100,end:128});
});
