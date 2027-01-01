// Concert spelling is the source of truth for the screen, oscillator and review.
export const types = {
  chromatic:'半音階', major:'長音階', natural:'自然的短音階', harmonic:'和声的短音階',
  melodic:'旋律的短音階', single:'単音反復', sequence:'任意の音列（指定順）', random:'選んだ音からランダム'
};
export const directions = {up:'上行', down:'下行', both:'往復'};
export const guides = {off:'なし', rest:'休息中のみ', through:'演奏中も継続'};
export const dynamics = {even:'一定に', grow:'クレッシェンド', fade:'デクレッシェンド'};
export const preset = {
  mode:'solo', instrument:'bbClarinet', octave:3, span:1, type:'chromatic', root:'B', direction:'both',
  notes:[], bpm:60, meter:'4/4', countIn:1, hold:8, rest:4, dynamic:'even', limit:'rounds',
  rounds:1, seconds:180, guide:'off'
};
export const custom = type => type === 'sequence' || type === 'random';
export const pitchedScale = type => !custom(type) && type !== 'single';
export function roots(type, music) {
  if (type === 'major') return music.major;
  if (['natural','melodic','harmonic'].includes(type)) return music.minor;
  return music.concertNames;
}

export const keyed = type => pitchedScale(type) && type!=='chromatic';
const instrument = s => s.mode==='group'?'C':s.instrument;
const sharp = 'C Cis D Dis E F Fis G Gis A Ais H'.split(' ');
const flat = 'C Des D Es E F Ges G As A B H'.split(' ');
function spell(name,oct,music) {
  const [letter,alter]=music.parse(name);
  const midi=12*(oct+1)+music.natural[letter]+alter;
  return music.transpose({midi,letter:music.letters.indexOf(letter),oct},0,0);
}
function byMidi(midi,down,music) {
  return spell((down?flat:sharp)[(midi%12+12)%12],Math.floor(midi/12)-1,music);
}

// The two staff button addresses preserve enharmonic choices and explicit naturals.
// Changing instrument or clef keeps the sounding range.
export function writtenFor(concert,inst,clef,music) {
  const w=music.transpose(concert,-inst.shift,-inst.diatonic);
  return music.staffFromPitch(Math.abs(w.alter)>2?byMidi(w.midi,w.alter<0,music):w,clef);
}
function scaleKeys(s,music) {
  const inst=music.instruments[instrument(s)],minor=s.type!=='major';
  const key=music.key(roots(s.type,music).indexOf(s.root)-7,minor);
  const writtenKey=music.transposeKey(key,-inst.shift,minor,-inst.diatonic);
  const writtenOctave=tonic=>(tonic-inst.shift-music.natural[music.letters[writtenKey.letter]]-writtenKey.alter)/12-1;
  return {key,writtenKey,writtenOctave};
}
// Anchor successive key changes to the same register, even across C.
export function tonicBounds(s,music,anchor) {
  const {writtenKey,writtenOctave}=scaleKeys(s,music);
  const base=spell(s.root,0,music).midi;
  const tonic=Array.from({length:10},(_,i)=>base+12*(i-1))
    .filter(m=>music.available(m) && music.available(m+12))
    .sort((a,b)=>Math.abs(a-anchor)-Math.abs(b-anchor) || b-a)[0];
  const notes=music.scale(writtenKey,s.type,writtenOctave(tonic),1,'up',s.clef);
  return [notes[0],notes.at(-1)].map(n=>music.staffFromPitch(n,s.clef));
}
export function endpoints(s,music) {
  const keys=keyed(s.type)?scaleKeys(s,music):null;
  return s.range.map(([row,col])=>{
    const note=music.staffNote(s.clef,row,col);
    const actual=music.concert(note,instrument(s));
    // A substituted written tonic (e.g. As for concert Fis on B♭) must
    // still name the selected concert key when the range is restored.
    if(keys?.writtenKey.substitutedFrom && note.german===keys.writtenKey.name){
      return {note,actual:spell(s.root,(actual.midi-spell(s.root,0,music).midi)/12,music)};
    }
    return {note,actual};
  });
}
function upgrade(s,music) {
  const {octave,span,root,...rest}=s;
  const inst=music.instruments[instrument(s)],clef=inst.clef;
  const octaves=custom(s.type)?[]:s.type==='single'?[octave]:[octave,octave+span];
  const range=octaves.map(o=>{
    const n=writtenFor(spell(root,o,music),inst,clef,music);
    return [n.row,n.col];
  });
  return {...rest,clef,range,...(keyed(s.type)?{root}:{})};
}

export function validate(s, music) {
  const fail = () => { throw Error('ロングトーンの練習条件を確認してください。'); };
  const integer = (v,min,max) => Number.isInteger(v) && v>=min && v<=max;
  const choice = (v,list) => typeof v === 'string' && Object.hasOwn(list,v);
  if (!s || typeof s !== 'object' || Array.isArray(s) ||
      Object.keys(s).some(k=>!Object.hasOwn(preset,k) && k!=='range' && k!=='clef') ||
      !['solo','group'].includes(s.mode) || !choice(s.instrument,music.instruments) || s.instrument==='custom' ||
      !choice(s.type,types) || !choice(s.direction,directions) ||
      !Array.isArray(s.notes) || s.notes.length>40 ||
      !s.notes.every(label=>typeof label==='string' && /^[1-7]$/.test(label.slice(-1)) && music.concertNames.includes(label.slice(0,-1))) ||
      !integer(s.bpm,40,240) || !['2/4','3/4','4/4','6/8'].includes(s.meter) ||
      !integer(s.countIn,0,2) || !integer(s.hold,1,32) || !integer(s.rest,0,32) ||
      !choice(s.dynamic,dynamics) || !choice(s.guide,guides) ||
      !['rounds','time','free'].includes(s.limit) || !integer(s.rounds,1,9999) || !integer(s.seconds,1,9999)) fail();
  if (custom(s.type) && !s.notes.length) throw Error('音を1つ以上選んでください。');
  if (s.type==='random' && new Set(s.notes).size!==s.notes.length) fail();
  if (!Object.hasOwn(s,'range')) {
    if ('clef' in s || !integer(s.octave,1,6) || !integer(s.span,1,2) || !roots(s.type,music).includes(s.root)) fail();
    s=upgrade(s,music);
  }
  if ('octave' in s || 'span' in s || !['treble','bass'].includes(s.clef) ||
      (keyed(s.type)?!roots(s.type,music).includes(s.root):'root' in s) ||
      !Array.isArray(s.range) || s.range.length!==(custom(s.type)?0:s.type==='single'?1:2) ||
      !s.range.every(p=>Array.isArray(p) && p.length===2 && integer(p[0],-40,90) && integer(p[1],0,5))) fail();
  const selected=endpoints(s,music);
  // Build 223 allowed His6 + two octaves, one semitone above the picker.
  if (selected.some(p=>!music.available(p.actual.midi) && p.actual.label!=='His8')) fail();
  if (selected.length===2 && selected[0].actual.midi>selected[1].actual.midi)
    throw Error('最低音は最高音以下にしてください。');
  return s;
}

function chromatic(low,high,direction,music) {
  const count=high.midi-low.midi;
  function note(i,down) {
    if(i===0)return low;
    if(i===count)return high;
    // Preserve the octave spelling of the original tonic-based exercises.
    if(i%12===0 && low.german===high.german)return spell(low.german,low.oct+i/12,music);
    return byMidi(low.midi+i,down,music);
  }
  const up=Array.from({length:count+1},(_,i)=>note(i,false));
  const down=Array.from({length:count+1},(_,i)=>note(count-i,true));
  return direction==='down'?down:direction==='up'?up:up.concat(down.slice(1));
}

export function pitches(input,music) {
  const s=validate(input,music);
  const inst=music.instruments[instrument(s)];
  const transpose=n=>music.transpose(n,-inst.shift,-inst.diatonic);
  const [low,high]=endpoints(s,music);
  let concert, written;
  if (custom(s.type)) concert=s.notes.map(label=>spell(label.slice(0,-1),Number(label.slice(-1)),music));
  else if (s.type==='single') {
    concert=[low.actual];written=[low.note];
  } else if (s.type==='chromatic') {
    concert=chromatic(low.actual,high.actual,s.direction,music);
    written=chromatic(low.note,high.note,s.direction,music);
  } else {
    const {key,writtenKey,writtenOctave}=scaleKeys(s,music);
    const min=low.actual.midi,max=high.actual.midi;
    // Enclose the interval in complete scales, then clip each direction by pitch.
    const base=spell(s.root,0,music).midi;
    const octave=Math.floor((min-base)/12), tonic=base+12*octave;
    const span=Math.ceil((max-tonic)/12);
    const oct=writtenOctave(tonic);
    function build(k,o,shift) {
      const leg=dir=>music.scale(k,s.type,o,span,dir,s.clef).filter(n=>n.midi+shift>=min && n.midi+shift<=max);
      if(s.direction!=='both')return leg(s.direction);
      const up=leg('up');
      // Melodic minor has different sixth and seventh degrees on the return.
      return up.length?up.concat(leg('down').filter(n=>n.midi<up.at(-1).midi)):[];
    }
    concert=build(key,octave,0);
    if(!concert.length)throw Error('この範囲に音階の音がありません。音域・主音・進み方を変えてください。');
    written=build(writtenKey,oct,inst.shift);
  }
  return concert.map((n,i)=>{
    const w=written?.[i]??transpose(n);
    const alt=w.alter>0?'♯'.repeat(w.alter):'♭'.repeat(-w.alter);
    return {midi:n.midi, concert:n.german+n.oct, written:music.solfege[w.letter]+alt+w.oct, note:w};
  });
}

// Read by index so a repaint, a mixer change or an early lookahead cannot
// consume a random choice. Only the seed of the current exercise is in memory.
export function practice(s,music,seed=Math.floor(Math.random()*2**32)) {
  const series=pitches(s,music);
  const meter=Number(s.meter[0]), beat=60/s.bpm, begin=s.countIn*meter*beat;
  const stride=s.hold+s.rest, slot=stride*beat;
  const duration=s.limit==='free'?Infinity:s.limit==='time'?s.seconds:slot*series.length*s.rounds;
  const end=begin+duration;
  const start=i=>begin+i*slot;
  function pitch(i) {
    if (i<0 || start(i)>=end-1e-8) return null;
    if (s.type!=='random') return series[i%series.length];
    let v=(seed+Math.imul(i+1,0x9e3779b9))|0;
    v=Math.imul(v^(v>>>16),0x21f0aaad);
    v=Math.imul(v^(v>>>15),0x735a2d97);
    return series[((v^(v>>>15))>>>0)%series.length];
  }
  const stop=i=>Math.min(s.rest?start(i)+beat*s.hold:start(i+1),end);
  function reference(i) {
    const note=pitch(i);
    if (!note || s.guide==='off') return null;
    // Reuse the score boundaries exactly, including a time-limited last note.
    const from=i===0?0:s.rest?stop(i-1):start(i);
    const to=s.guide==='rest'?start(i):stop(i);
    return to>from?{note,from,to}:null;
  }
  function read(t) {
    const elapsed=Math.max(0,t-begin), remaining=Math.max(0,Math.ceil(duration-elapsed-1e-8));
    if (t>=end-1e-8) return {phase:'end',remaining:0};
    const i=Math.floor((elapsed+1e-8)/slot);
    const counting=t>=0 && t<begin-1e-8;
    const resting=t>=stop(i)-1e-8;
    const phase=t<0?'ready':counting?'count':resting?'rest':'play';
    const from=counting?0:resting?stop(i):start(i);
    const to=counting?begin:resting?Math.min(start(i+1),end):stop(i);
    const progress=Math.max(0,(t-from)/(to-from));
    const pulse=Math.max(0,Math.floor((t-from)/beat+1e-8));
    // Advance only the score. Recording, clicks and the envelope keep their slot.
    const shown=resting?i+1:i, cue=reference(shown);
    return {phase,i,current:pitch(shown),next:pitch(shown+1),progress,remaining,from,to,
      beats:Math.ceil((to-Math.max(from,t))/beat-1e-8), number:pulse%meter+1,
      sounding:cue && t>=0 && t>=cue.from-1e-8 && t<cue.to-1e-8?cue.note:null,
      restAhead:Math.ceil((Math.min(start(i+1),end)-stop(i))/beat-1e-8)};
  }
  return {begin,end,beat,slot,start,stop,series,pitch,reference,read,changes:[]};
}

// Fit only the actual phase to the track. Accents follow the global click
// grid, even when a hold or a rest starts in the middle of a 6/8 group.
export function gaugeTicks({from,to},beat,meter) {
  const compound=meter==='6/8', perBeat=compound?1:2;
  const span=(to-from)/beat*perBeat, offset=Math.round(from/beat)*perBeat;
  const ticks=[];
  for(let i=1;i<span-1e-8;i++) {
    ticks.push({fraction:i/span,major:(offset+i)%(compound?3:2)===0});
  }
  return ticks;
}

// Independent monotone cursor. The click scheduler can rewind on a fader edit.
export function cueScheduler(plan,settings,play) {
  if (settings.guide==='off') return;
  let cursor=0;
  function next() {
    if (settings.guide==='rest') {
      if (!plan.begin && !cursor) cursor=1;
      if (cursor && !settings.rest) return null;
    }
    return plan.reference(cursor++);
  }
  let cue=next();
  return (elapsed,horizon)=>{
    while (cue && cue.from<=horizon) {
      // If rendering stalled, recover the remaining cue without shifting its end.
      if (cue.to>elapsed) play(cue);
      cue=next();
    }
  };
}
