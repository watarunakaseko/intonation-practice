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

export function validate(s, music) {
  const fail = () => { throw Error('ロングトーンの練習条件を確認してください。'); };
  const integer = (v,min,max) => Number.isInteger(v) && v>=min && v<=max;
  const choice = (v,list) => typeof v === 'string' && Object.hasOwn(list,v);
  if (!s || typeof s !== 'object' || Array.isArray(s) ||
      Object.keys(s).some(k=>!Object.hasOwn(preset,k)) ||
      !['solo','group'].includes(s.mode) || !choice(s.instrument,music.instruments) || s.instrument==='custom' ||
      !integer(s.octave,1,6) || !integer(s.span,1,2) || !choice(s.type,types) ||
      !roots(s.type,music).includes(s.root) || !choice(s.direction,directions) ||
      !Array.isArray(s.notes) || s.notes.length>40 ||
      !s.notes.every(label=>typeof label==='string' && /^[1-7]$/.test(label.slice(-1)) && music.concertNames.includes(label.slice(0,-1))) ||
      !integer(s.bpm,40,240) || !['2/4','3/4','4/4','6/8'].includes(s.meter) ||
      !integer(s.countIn,0,2) || !integer(s.hold,1,32) || !integer(s.rest,0,32) ||
      !choice(s.dynamic,dynamics) || !choice(s.guide,guides) ||
      !['rounds','time','free'].includes(s.limit) || !integer(s.rounds,1,9999) || !integer(s.seconds,1,9999)) fail();
  if (custom(s.type) && !s.notes.length) throw Error('音を1つ以上選んでください。');
  if (s.type==='random' && new Set(s.notes).size!==s.notes.length) fail();
  return s;
}

const sharp = 'C Cis D Dis E F Fis G Gis A Ais H'.split(' ');
const flat = 'C Des D Es E F Ges G As A B H'.split(' ');
function spell(name,oct,music) {
  const [letter,alter]=music.parse(name);
  const midi=12*(oct+1)+music.natural[letter]+alter;
  return music.transpose({midi,letter:music.letters.indexOf(letter),oct},0,0);
}
function chromatic(root,octave,span,direction,music) {
  const low=spell(root,octave,music), count=12*span;
  function note(i,down) {
    if (i%12===0) return spell(root,octave+i/12,music);
    const midi=low.midi+i;
    return spell((down?flat:sharp)[midi%12],Math.floor(midi/12)-1,music);
  }
  const up=Array.from({length:count+1},(_,i)=>note(i,false));
  const down=Array.from({length:count+1},(_,i)=>note(count-i,true));
  return direction==='down'?down:direction==='up'?up:up.concat(down.slice(1));
}

export function pitches(s,music) {
  validate(s,music);
  const inst=music.instruments[s.mode==='group'?'C':s.instrument];
  const transpose=n=>music.transpose(n,-inst.shift,-inst.diatonic);
  let concert, written;
  if (custom(s.type)) concert=s.notes.map(label=>spell(label.slice(0,-1),Number(label.slice(-1)),music));
  else if (s.type==='single') concert=[spell(s.root,s.octave,music)];
  else if (s.type==='chromatic') {
    concert=chromatic(s.root,s.octave,s.span,s.direction,music);
    const w=transpose(spell(s.root,s.octave,music));
    written=chromatic(w.german,w.oct,s.span,s.direction,music);
  } else {
    const minor=s.type!=='major';
    const key=music.key(roots(s.type,music).indexOf(s.root)-7,minor);
    const writtenKey=music.transposeKey(key,-inst.shift,minor,-inst.diatonic);
    const midi=spell(s.root,s.octave,music).midi-inst.shift;
    // In a substituted enharmonic key, the letter may cross the C/B octave boundary.
    const oct=(midi-music.natural[music.letters[writtenKey.letter]]-writtenKey.alter)/12-1;
    const build=(k,o)=>music.scale(k,s.type,o,s.span,s.direction,inst.clef);
    concert=build(key,s.octave);
    written=build(writtenKey,oct);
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
  const stop=i=>Math.min(start(i)+beat*s.hold,end);
  function reference(i) {
    const note=pitch(i);
    if (!note || s.guide==='off') return null;
    const at=start(i), rest=i?s.rest*beat:0;
    // A preview needs room to fade out before the next attack. A continuing
    // cue is one envelope, never a second attack at the rest/play boundary.
    if (s.guide==='rest') {
      if (rest<.5) return null;
      return {note,from:at-Math.min(rest-.1,1),to:at-.2};
    }
    const from=rest>=.5?at-Math.min(rest-.1,1):at;
    return stop(i)-from<.04?null:{note,from,to:stop(i)};
  }
  function read(t) {
    const elapsed=Math.max(0,t-begin), remaining=Math.max(0,Math.ceil(duration-elapsed-1e-8));
    if (t>=end-1e-8) return {phase:'end',remaining:0};
    const i=Math.floor(elapsed/slot+1e-8);
    const counting=t>=0 && t<begin-1e-8;
    const resting=t>=stop(i)-1e-8;
    const phase=t<0?'ready':counting?'count':resting?'rest':'play';
    const from=counting?0:resting?stop(i):start(i);
    const to=counting?begin:resting?Math.min(start(i+1),end):stop(i);
    const progress=Math.max(0,(t-from)/(to-from));
    const pulse=Math.max(0,Math.floor((t-from)/beat+1e-8));
    const cue=reference(resting?i+1:i);
    return {phase,i,current:pitch(i),next:pitch(i+1),progress,remaining,
      beats:Math.ceil((to-Math.max(from,t))/beat-1e-8), number:pulse%meter+1,
      sounding:cue && t>=cue.from && t<cue.to?cue.note:null,
      restAhead:Math.ceil((Math.min(start(i+1),end)-stop(i))/beat-1e-8)};
  }
  return {begin,end,beat,slot,start,stop,series,pitch,reference,read,changes:[]};
}

// Independent monotone cursor. The click scheduler can rewind on a fader edit.
export function cueScheduler(plan,settings,play) {
  let cursor=settings.guide==='rest'?1:0;
  if (settings.guide==='off' || (settings.guide==='rest' && settings.rest*plan.beat<.5)) return;
  return (elapsed,horizon)=>{
    while (plan.start(cursor)<plan.end-1e-8 && plan.start(cursor)-1<=horizon) {
      const cue=plan.reference(cursor);
      if (cue && cue.from>horizon) break;
      cursor++;
      if (cue && cue.from>elapsed+.003) play(cue);
    }
  };
}
