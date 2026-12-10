// Durations use eighth-note units. Written diatonic positions are independent
// of MIDI so notation, accidentals and transposed singing share one score.
const steps='CDEFGAB', natural=[0,2,4,5,7,9,11];
export const meters={
  '2/4':{length:4,pulse:2,beats:2,unit:4},'3/4':{length:6,pulse:2,beats:3,unit:4},
  '4/4':{length:8,pulse:2,beats:4,unit:4},'6/8':{length:6,pulse:3,beats:2,unit:8}
};
export const values=[1,2,3,4,6,8];
export const keys=['E♭','B♭','F','C','G','D','A'];
export const minorKeys=['C','G','D','A','E','B','F♯'];
export const labels=['入門','初級','中級','上級','発展'];
// Explicit spelling relative to C, indexed from a key signature of three flats.
const tonicLetter=[2,6,3,0,4,1,5], minorLetter=[0,4,1,5,2,6,3];
const pitch=y=>12*(Math.floor(y/7)+1)+natural[y%7];
export const midiName=midi=>['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'][midi%12]+(Math.floor(midi/12)-1);
const modulo=(n,d)=>(n%d+d)%d;
const integer=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b;

export function signature(fifths){
  const offsets=Array(7).fill(0), order=fifths<0?'BEADGCF':'FCGDAEB';
  for(let i=0;i<Math.abs(fifths);i++)offsets[steps.indexOf(order[i])]=Math.sign(fifths);
  return offsets;
}
export const keyLabel=s=>(s.minor?minorKeys:keys)[s.key+3]+(s.minor?' 短調':' 長調');
export function tonic(s){
  const letter=(s.minor?minorLetter:tonicLetter)[s.key+3], offset=signature(s.key)[letter];
  const matches=[letter+21,letter+28,letter+35].map(y=>pitch(y)+offset);
  return matches.reduce((a,b)=>Math.abs(b-(s.low+s.high)/2)<Math.abs(a-(s.low+s.high)/2)?b:a);
}
export const defaults={
  level:0,key:0,minor:false,low:60,high:67,notes:7,bars:2,meter:'4/4',bpm:72,values:10,
  rests:false,leap:2,alter:false,ties:false,octave:0,preview:0,reference:'both',count:1,click:true,guide:true
};
export function preset(level) {
  const profiles=[
    {},{notes:31,high:69,values:42,rests:true,leap:4,bpm:76},
    {notes:127,low:57,high:72,values:11,rests:true,leap:5,bpm:82,bars:4,meter:'3/4'},
    {notes:127,low:58,high:74,values:31,rests:true,leap:7,bpm:84,bars:4,key:-1,minor:true,ties:true},
    {notes:127,low:56,high:74,values:31,rests:true,leap:9,bpm:90,bars:4,key:2,alter:true,ties:true,meter:'6/8'}
  ];
  return {...defaults,...profiles[level],level};
}
export function validateSettings(s){
  if(!s || Object.keys(defaults).some(k=>!(k in s)) || Object.keys(s).length!==Object.keys(defaults).length ||
    !integer(s.level,-1,4)||!integer(s.key,-3,3)||!integer(s.low,48,81)||!integer(s.high,s.low,81)||
    !integer(s.notes,1,127)||![1,2,3,4,6].includes(s.bars)||!Object.hasOwn(meters,s.meter)||
    !integer(s.bpm,40,200)||!integer(s.values,1,63)||!integer(s.leap,1,12)||
    ![0,-12].includes(s.octave)||!integer(s.preview,-1,180)||!['tonic','chord','both','first','none'].includes(s.reference)||
    ![0,1,2].includes(s.count)||!['minor','rests','alter','ties','click','guide'].every(k=>typeof s[k]==='boolean'))
    throw Error('視唱の練習条件を確認してください。');
  return s;
}

function random(seed){
  let state=seed>>>0;
  return () => {
    state=(state+0x6d2b79f5)>>>0;
    let t=Math.imul(state^(state>>>15),state|1);
    t^=t+Math.imul(t^(t>>>7),t|61);
    return ((t^(t>>>14))>>>0)/4294967296;
  };
}
const pick=(items,rand)=>items[Math.floor(rand()*items.length)];
const rhythms={
  '2/4':[[2,2],[4],[2,1,1],[1,1,2],[3,1]],
  '3/4':[[2,2,2],[4,2],[2,4],[6],[1,1,2,2],[2,2,1,1],[3,1,2]],
  '4/4':[[2,2,2,2],[4,2,2],[2,2,4],[4,4],[8],[2,2,1,1,2],[1,1,2,4],[3,1,2,2],[2,2,3,1],[2,1,1,2,2]],
  '6/8':[[3,3],[2,1,3],[3,2,1],[1,1,1,3],[2,1,2,1],[1,2,3],[6],[1,1,1,1,1,1]]
};
function candidates(s){
  const signatureOffsets=signature(s.key), root=(s.minor?minorLetter:tonicLetter)[s.key+3];
  return Array.from({length:28},(_,i)=>i+21).map(y=>{
    const letter=y%7, degree=modulo(letter-root,7), alter=signatureOffsets[letter];
    return {y,alter,degree,midi:pitch(y)+alter};
  }).filter(n=>n.midi>=s.low && n.midi<=s.high && (s.notes & (1<<n.degree)));
}
export function generate(input,seed){
  const s=validateSettings(input), rand=random(seed), meter=meters[s.meter];
  const pitches=candidates(s);
  const allowed=d=>Boolean(s.values & (1<<values.indexOf(d)));
  const patterns=rhythms[s.meter].filter(p=>p.every(allowed));
  if(!patterns.length||!pitches.length)throw Error('選んだ音域・音価では出題できません。設定を調整してください。');
  const measures=[];let previous=null,before=null,priorPattern=null;
  for(let bar=0;bar<s.bars;bar++){
    const ending=bar===s.bars-1;
    const fresh=patterns.filter(p=>p!==priorPattern && (ending||p.length>1));
    const rhythm=pick(fresh.length?fresh:patterns,rand);priorPattern=rhythm;
    const events=[];let at=0;
    for(const [i,duration] of rhythm.entries()){
      const last=ending&&i===rhythm.length-1, down=at%meter.pulse===0;
      const tie=s.ties&&bar%2===1&&!down&&i>0&&events[i-1].y!==null&&
        at<meter.pulse*2&&at+duration>meter.pulse&&rand()<.55&&!last;
      const rest=!last&&s.rests&&duration<=2&&previous&&events.length>0&&!events.at(-1).tie&&events.at(-1).y!==null&&
        (i!==rhythm.length-1 || rhythm.length>2)&&rand()<.21;
      if(rest && !tie){events.push({y:null,alter:0,duration,tie:false});at+=duration;continue}
      if(tie){events.push({y:previous.y,alter:previous.alter,duration,tie:true});at+=duration;continue}
      const permitted=pitches.filter(n=>!previous || Math.abs(n.midi-previous.midi)<=s.leap);
      const weighted=permitted.map(n=>{
        const interval=previous?n.y-previous.y:0, leap=Math.abs(interval);
        let weight=previous?(leap===1?6:leap===0?1.5:2/(leap-1)):([0,2,4].includes(n.degree)?5:1);
        if(n.y===previous?.y && n.y===before?.y)weight*=.05;
        if(before&&previous&&Math.abs(previous.y-before.y)>=2&&Math.sign(interval)!==Math.sign(previous.y-before.y)&&leap===1)weight*=2;
        if(down&&[0,2,4].includes(n.degree))weight*=1.45;
        if(last){weight*=n.degree===0?45:n.degree===2||n.degree===4?3:.1}
        else if(i===rhythm.length-1&&n.degree===4)weight*=2;
        return {n,weight};
      });
      let draw=rand()*weighted.reduce((sum,p)=>sum+p.weight,0);
      const choice=(weighted.find(p=>(draw-=p.weight)<=0)??weighted.at(-1)).n;
      const accidental=choice.alter===0 && s.alter && !down && !last && previous && Math.abs(choice.y-previous.y)===1 &&
         choice.midi+1<=s.high && Math.abs(choice.midi+1-previous.midi)<=s.leap &&
         pitches.some(n=>Math.abs(n.midi-choice.midi-1)<=s.leap) && rand()<.33 ? 1:choice.alter;
      events.push({y:choice.y,alter:accidental,duration,tie:false});
      before=previous;previous={...choice,alter:accidental,midi:pitch(choice.y)+accidental};at+=duration;
    }
    measures.push(events);
  }
  return buildScore(s,measures);
}

function buildScore(settings,measures){
  const {length,pulse}=meters[settings.meter], offsets=signature(settings.key), all=[];
  let index=0, prior=null;
  const bars=measures.map((bar,number)=>{
    let at=0;const accidentals=new Map();
    return bar.map(({y,alter,duration,tie})=>{
      const rest=y===null, midi=rest?null:pitch(y)+alter;
      const accidental=rest||tie||alter===(accidentals.get(y)??offsets[y%7])?null:alter;
      if(!rest)accidentals.set(y,alter);
      const event={id:index++,y,alter,rest,midi,at,start:number*length+at,duration,tie,accidental,bar:number};
      at+=duration;
      if(tie){event.attack=prior.attack;prior.attack.end+=duration}
      else {event.attack={start:event.start,end:event.start+duration,midi,event};all.push(event.attack)}
      prior=event;return event;
    });
  });
  return {bars,events:all,settings,length,pulse,total:bars.length*length};
}

export function encode(score){
  return score.bars.map(bar=>bar.map(n=>(n.y??99).toString(36).padStart(2,'0')+
    (values.indexOf(n.duration)+6*(n.alter+1)+(n.tie?18:0)).toString(36)).join('')).join('.');
}
export function decode(s,encoded){
  validateSettings(s);
  if(typeof encoded!=='string'||!/^([0-9a-z]{3})+(\.([0-9a-z]{3})+)*$/.test(encoded)||encoded.length>150)throw Error('共有楽譜を確認してください。');
  const bars=encoded.split('.'), pitches=candidates(s), meter=meters[s.meter];
  if(bars.length!==s.bars)throw Error('共有楽譜の小節数が一致しません。');
  let prior=null;
  const measures=bars.map(bar=>{
    let length=0;
    const events=bar.match(/.{3}/g).map(token=>{
      const position=parseInt(token.slice(0,2),36), kind=parseInt(token[2],36);
      const y=position===99?null:position, tie=kind>=18, alter=Math.floor(kind%18/6)-1, duration=values[kind%6];
      const prev=prior, midi=y===null?null:pitch(y)+alter;
      if(!(s.values&(1<<(kind%6))) || (y===null?(!s.rests||tie||alter!==0||duration>2):
        !pitches.some(n=>y===n.y&&(alter===n.alter || (s.alter&&n.alter===0&&alter===1&&midi<=s.high)))) ||
        (tie&&(!s.ties||length===0||prev?.y!==y||prev.alter!==alter)) ||
        (midi!==null&&prev?.midi!=null&&Math.abs(prev.midi-midi)>s.leap))
        throw Error('共有楽譜の音価・音域を確認してください。');
      length+=duration;prior={y,alter,duration,tie,midi};
      return prior;
    });
    if(length!==meter.length)throw Error('共有楽譜と拍子が一致しません。');
    return events;
  });
  return buildScore(s,measures);
}
