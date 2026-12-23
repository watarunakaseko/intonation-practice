export const letters='ABCDEFGHIJ';
export const groups=c=>c.grouping==='none'?['全体']:[...letters.slice(0,c.size)];
export const factor=unit=>({eighth:.5,half:2,'16th':.25})[unit]||1;
export function defaults(piece){
  return {song:piece.id,from:0,to:piece.data.measures.length-1,tempo:Math.max(40,Math.min(240,Math.round(piece.data.bpm/factor(piece.data.tempoUnit)))),
    ref:442,reference:false,start:'none',rounds:1,singing:true,accuracy:'classroom',filter:100,grouping:'none',size:3,
    hold:false,screen:'none',record:false};
}
export function plan(pieces,c,audio){
  const piece=pieces.find(p=>p.id===c.song);
  if(!piece)throw Error('楽曲を読み込めません。');
  const {data,layout}=piece,first=data.measures[c.from];
  const ok=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b;
  if(!ok(c.from,0,data.measures.length-1)||!ok(c.to,c.from,data.measures.length-1)||!ok(c.ref,438,446)||
     !ok(c.tempo,40,240)||!ok(c.rounds,0,2)||!ok(c.size,2,10)||!['none','auto','manual'].includes(c.grouping)||
     !['none','written','lower','both'].includes(c.start)||!['none','same','window','display'].includes(c.screen)||
     ![0,50,100].includes(c.filter)||!['classroom','precise'].includes(c.accuracy)||
     ![c.reference,c.singing,c.record,c.hold].every(v=>typeof v==='boolean'))throw Error('開始・終了小節、テンポ、設定値を確認してください。');
  const f=factor(data.tempoUnit),unit=f===.5?'♪':f===2?'𝅗𝅥':f===.25?'𝅘𝅥𝅯':'♩';
  const {list,total}=audio.events(data,c.tempo,f,c.from,c.to);
  const notes=audio.pitches(list,c.start);
  if(c.start!=='none'&&!notes.length)throw Error('休符のみの範囲です。開始音を「なし」にしてください。');
  const pattern=audio.count(first.beats,first.beatType),beat=60/(c.tempo*f)*4/first.beatType;
  const tones=[...(c.reference?[[69]]:[]),...(notes.length?[notes]:[])];
  const countStart=tones.length*1.5,count=pattern.count*c.rounds;
  const meter=first.beats+'/'+first.beatType;
  return {data,layout,list,total,unit,tones,countStart,count,pattern,beat,span:countStart+beat*count,
    info:data.title+'　'+data.measures[c.from].number+'〜'+data.measures[c.to].number+'小節　'+meter+'　'+unit+' = '+c.tempo+'　A = '+c.ref+' Hz'};
}
export function progress(p,t){
  if(t<0)return 'まもなく開始';
  if(t<p.countStart)return p.tones[Math.floor(t/1.5)].label||'音を聴こう';
  if(t<p.span)return '予備拍　'+(1+Math.floor((t-p.countStart)/p.beat)%p.pattern.count);
  const seconds=Math.floor(t-p.span);
  return String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');
}
