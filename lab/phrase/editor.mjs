import {STAFF_INSTRUMENTS as instruments, bandGroups, bandShortNames, bandDefaults, profileFor, keyboardJustRatios} from './shared.mjs';

const letters='CDEFGAB', natural=[0,2,4,5,7,9,11], sharpOrder=[3,0,4,1,5,2,6];
const mod=(x,m)=>(x%m+m)%m;
export const pitch=d=>12*(1+Math.floor(d/7))+natural[mod(d,7)];
const signs=['𝄫','♭','♮','♯','𝄪'];
const name=(d,a)=>letters[mod(d,7)]+(a===0?'':signs[a+2]??(a<0?'♭':'♯').repeat(Math.abs(a)))+Math.floor(d/7);
export const bottom={treble:30,bass:18};
export const keyAlter=(d,key)=>(key<0?[...sharpOrder].reverse():sharpOrder).slice(0,Math.abs(key)).includes(mod(d,7))?Math.sign(key):0;
const names=['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'];
const roots=[...names,'D♭','D♯','G♭','G♯','A♯','C♭','F♭','E♯','B♯'];
function rootClass(root){
  return mod(natural[letters.indexOf(root[0])]+[...root.slice(1)].reduce((a,c)=>a+(c==='♯'?1:-1),0),12);
}
function intervalName(root,concert,i){
  const degree=mod(letters.indexOf(concert[0])-letters.indexOf(root[0]),7);
  const diff=mod(i-natural[degree]+6,12)-6;
  const perfect=[0,3,4].includes(degree);
  let quality;
  if(diff===0)quality=perfect?'完全':'長';
  else if(diff===-1&&!perfect)quality='短';
  else{
    const steps=Math.abs(diff)-(diff<0&&!perfect?1:0);
    quality='重'.repeat(steps-1)+(diff>0?'増':'減');
  }
  return quality+(degree+1)+'度';
}
// The same sounding pitch may imply different harmonic roots. Invert
// both the letter distance and the semitones when choosing an interval.
const relations=[
  ['完全1度',1,0],['短2度',2,1],['長2度',2,2],['短3度',3,3],['長3度',3,4],
  ['完全4度',4,5],['増4度',4,6],['減5度',5,6],['完全5度',5,7],
  ['短6度',6,8],['長6度',6,9],['短7度',7,10],['長7度',7,11],
];
export function rootFor(note,relation){
  const [,degree,semitones]=relations.find(([label])=>label===relation);
  const l=mod(letters.indexOf(note.concert[0])-degree+1,7);
  const alter=mod(note.midi-semitones-natural[l]+6,12)-6;
  return letters[l]+(alter>0?'♯':'♭').repeat(Math.abs(alter));
}
const ratios=['1/1','16/15','9/8','6/5','5/4','4/3','45/32','3/2','8/5','5/3','9/5','15/8'];
const alternatives=[[],['25/24'],['10/9'],['32/27'],['81/64'],[],['64/45'],[],['128/81'],['27/16'],['7/4','16/9'],['243/128']];
function config(instrument){
  const {clef,shift}=instruments[instrument];
  const bias=(bandDefaults[instrument]??(clef==='treble'?71:50))-shift-pitch(bottom[clef]+4);
  return {instrument,shift,clef,steps:null,offset:7*Math.round(bias/12)};
}

export function defaults(id){
  let a4=442;
  try {
    const a=Number(localStorage.getItem('tone-reference-hz'));
    if(Number.isInteger(a)&&a>=438&&a<=446)a4=a;
    id ||= localStorage.getItem('study-instrument');
  } catch {}
  return {...config(Object.hasOwn(instruments,id)?id:'C'),a4,notes:[],bpm:80,key:0,measures:false,beats:4,unit:4};
}

function tuning(midi,rule,concert){
  if(!rule)return {cents:0,description:'平均律'};
  if(rule.direct!=null)return {cents:rule.direct,description:'直接指定 '+rule.direct+' cent'};
  const root=rule.spelling??names[rule.root];
  const i=mod(midi-rule.root,12);
  // A custom ratio belongs to its interval only. Recompute after transposition.
  const ratio=alternatives[i].includes(rule.ratio)?rule.ratio:ratios[i];
  const [n,d]=ratio.split('/').map(Number);
  const factor=ratio===ratios[i]?keyboardJustRatios[i]:n/d;
  return {cents:rule.offset+1200*Math.log2(factor)-100*i,
    description:'純正律 '+root+'（実音 '+rule.offset+' cent）'+intervalName(root,concert,i)+' '+ratio};
}
export function resolve(s){
  const bar=new Map(), out=[];
  const inst=instruments[s.instrument], a=Math.abs(s.shift);
  const steps=s.steps??(s.shift===inst.shift?inst.diatonic:Math.sign(s.shift)*(7*Math.floor(a/12)+[0,1,1,2,2,3,3,4,5,5,6,6][a%12]));
  for(const n of s.notes){
    if(n.bar)bar.clear();
    const last=out.at(-1);
    const same=n.tie&&last&&!last.rest&&last.d===n.d;
    const alter=n.acc??(same?last.alter:bar.get(n.d)??keyAlter(n.d,s.key));
    if(s.measures&&!n.rest&&n.acc!=null)bar.set(n.d,alter);
    const midi=pitch(n.d)+alter+s.shift;
    const seconds=60/s.bpm*(n.value?4/n.value*(n.dot?1.5:1)*(n.count?n.inTime/n.count:1):1);
    const concert=name(n.d+steps,midi-pitch(n.d+steps));
    out.push({...n,midi,alter,seconds,written:name(n.d,alter),concert,
      rest:!!n.rest,tie:!!(!n.rest&&same&&last.midi===midi),slur:!!n.slur,...tuning(midi,n.rule,concert),
      change:n.change?{fraction:n.change.fraction,...tuning(midi,n.change.rule,concert)}:null});
  }
  return out;
}
export function range(s){
  const center=bandDefaults[s.instrument]??pitch(bottom[s.clef]+4)+s.shift;
  const profile=profileFor(s.instrument);
  let lo=(profile?.lo??center-24)-5,hi=(profile?.hi??center+24)+5;
  for(const n of resolve(s))if(!n.rest){lo=Math.min(lo,n.midi-13);hi=Math.max(hi,n.midi+13)}
  return {low:s.a4*2**((lo-69)/12),high:s.a4*2**((hi-69)/12)};
}

function node(parent,tag,text,attr={}){
  const n=document.createElement(tag);
  for(const [key,value] of Object.entries(attr))n.setAttribute(key,value);
  if(text!=null)n.textContent=text;
  parent.append(n);
  return n;
}
function button(parent,label,click,pressed){
  const b=node(parent,'button',label,{type:'button'});
  b.onclick=click;
  if(pressed!=null)b.setAttribute('aria-pressed',pressed);
  return b;
}
const row=p=>node(p,'div',null,{class:'pe-row'});
function select(p,label,options,current,fn){
  const el=node(node(p,'label',label),'select');
  for(const o of options){
    const [val,text]=Array.isArray(o)?o:[o,o];
    el.add(new Option(text,val,false,current===val));
  }
  el.onchange=()=>fn(typeof current==='number'?Number(el.value):el.value);
  return el;
}
function number(p,label,value,min,max,fn,step=1){
  const el=node(node(p,'label',label),'input',null,{type:'number',value,min,max,step});
  el.onchange=()=>{if(!el.value||!el.checkValidity()){el.value=value;return}fn(el.valueAsNumber)};
  return el;
}
function check(p,label,enabled,fn){
  const l=node(p,'label');
  const el=node(l,'input',null,{type:'checkbox'});
  el.checked=!!enabled;
  el.onchange=()=>fn(el.checked);
  l.append(label);
  return el;
}

// Staff coordinates are in diatonic steps from the lowest line.
// Reuse the songClef path from the normal song screen for font independence.
function stave(p,s,width,y,step,header){
  const el=document.createElementNS('http://www.w3.org/2000/svg','svg');
  el.setAttribute('aria-hidden',true);
  p.append(el);
  function add(tag,attrs,txt){
    const n=document.createElementNS(el.namespaceURI,tag);
    for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);
    if(txt)n.textContent=txt;
    el.append(n);
  }
  const line=(x1,x2,h)=>add('line',{x1,x2,y1:y(h),y2:y(h),stroke:'#40536b','stroke-width':1});
  for(let i=0;i<=8;i+=2)line(0,width,i);
  if(header){
    const treble=s.clef==='treble';
    add('path',{d:treble?'M19 109 C28 119 35 106 30 94 L17 47 C12 28 25 15 29 33 C34 49 16 65 8 78 C-4 96 13 109 26 103 C43 95 34 73 21 79 C10 84 14 97 21 97':'M6 23 C4 -2 39 -2 34 23 Q31 41 4 51 Q26 37 25 20 C26 3 8 3 6 23',
      transform:'translate(1 '+(y(treble?2:6)-(treble?69:17)*step/5)+') scale('+step/5+' '+(treble ? .78 : 1)*step/5+')',fill:'none',stroke:'#20354d','stroke-width':2.7});
    if(!treble)for(const h of [5,7])add('circle',{cx:step*8,cy:y(h),r:step*.46});
    const positions=s.key<0?[4,7,3,6,2,5,1]:[8,5,9,6,3,7,4];
    positions.slice(0,Math.abs(s.key)).forEach((pos,i)=>add('text',{x:step*(9+i*1.95),y:y(pos-(treble?0:2))+step,'font-size':step*3.4},s.key<0?'♭':'♯'));
  }
  return (x,h,acc,rest)=>{
    if(rest){add('text',{x,y:y(4)+5,'text-anchor':'middle'},'休');return}
    for(let i=10;i<=h;i+=2)line(x-2*step,x+2*step,i);
    for(let i=-2;i>=h;i-=2)line(x-2*step,x+2*step,i);
    if(acc!=null)add('text',{x:x-1.5*step,y:y(h)+step,'font-size':step*3.2,'text-anchor':'end'},['♭♭','♭','♮','♯','×'][acc+2]);
    add('ellipse',{cx:x,cy:y(h),rx:1.28*step,ry:.93*step,fill:'#153d66',transform:'rotate(-18 '+x+' '+y(h)+')'});
  };
}
function paper(p,s,width,height,step,header){
  const put=stave(p,s,width,h=>height/2+(4-h)*step,step,header);
  p.lastChild.setAttribute('viewBox','0 0 '+width+' '+height);
  p.lastChild.setAttribute('width',width);
  p.lastChild.setAttribute('height',height);
  return put;
}
export function score(host,s,labels=[],onSelect,selected=new Set()){
  const notes=resolve(s), old=host.firstChild?.scrollLeft??0;
  host.replaceChildren();
  const strip=node(host,'div',null,{class:'pe-strip'});
  const max=notes.reduce((m,n)=>Math.max(m,Math.abs(n.d-bottom[s.clef]-4)),7);
  const step=Math.min(5,39/max);
  const lead=node(strip,'div',null,{class:'pe-head'});
  paper(lead,s,Math.ceil(step*(10+2*Math.abs(s.key))),90,step,true);
  notes.forEach((n,i)=>{
    const b=button(strip,'',()=>onSelect?.(i),selected.has(i));
    if(n.bar&&s.measures)b.className='pe-bar';
    node(b,'span',(selected.has(i)?'✓ ':'')+(i+1)+' '+(n.rest?'休符':n.written));
    const w=labels[i]?114:66;
    paper(b,s,w,90,step,false)(w/2+3,n.d-bottom[s.clef],n.acc,n.rest);
    node(b,'span',labels[i]||[(n.tie?'タイ':n.slur?'スラー':''),n.value?(n.value===1?'全':n.value+'分')+(n.dot?'・':'')+(n.count?n.count+'連':''):'',n.measure&&n.bar?'小節'+n.measure:'',n.rule?'調整':'',n.change?'↝':''].join(' '));
  });
  if(!notes.length)node(strip,'span','五線の音をタップして追加');
  strip.scrollLeft=old;
}

export const choices=Array.from({length:15},(_,i)=>[i-7,i===7?'なし':(i>7?'♯':'♭')+Math.abs(i-7)]);
function instrumentPicker(p,id,choose){
  const picker=node(p,'select',null,{'aria-label':'楽器'});
  const ids=new Set();
  function group(name,list){
    const g=node(picker,'optgroup',null,{label:name});
    for(const k of list){
      ids.add(k);
      g.append(new Option(bandShortNames[k]||instruments[k].name,k,false,id===k));
    }
  }
  for(const g of bandGroups)group(g.name,[...g.main,...g.more]);
  group('そのほかの記譜',Object.keys(instruments).filter(k=>!ids.has(k)));
  picker.onchange=()=>choose(picker.value);
}
function pad(host,s,acc,add){
  const box=node(host,'div',null,{class:'pe-pad','aria-label':'記譜音を入力'});
  // Place successive notes in four lanes to keep hit areas separate on a phone.
  const step=11,height=184,width=Math.max(244,Math.min(570,box.clientWidth));
  const pre=Math.ceil(4.8*(10+2*Math.abs(s.key)));
  const head=node(box,'div',null,{class:'pe-signature'});
  paper(head,s,pre,90,4.8,true);
  head.style.width=pre+'px';
  const area=node(box,'div',null,{class:'pe-surface'});
  const w=width-pre, put=paper(area,s,w,height,step,false);
  area.firstChild.setAttribute('preserveAspectRatio','none');
  // The signature is compressed horizontally only. Keep all five lines aligned.
  head.firstChild.setAttribute('preserveAspectRatio','none');
  head.firstChild.setAttribute('height',height);
  head.firstChild.setAttribute('viewBox','0 '+(45-height*4.8/(2*step))+' '+pre+' '+height*4.8/step);
  for(let h=-2;h<=10;h++){
    const d=bottom[s.clef]+h+s.offset;
    const x=(mod(h+2,4)+.5)*w/4;
    const title=name(d,acc??keyAlter(d,s.key));
    put(x,h,null,false);
    const b=button(area,'',()=>add(d));
    b.setAttribute('aria-label',title);
    b.title=title;
    Object.assign(b.style,{left:(x*100/w-12.5)+'%',top:(height/2+(4-h)*step-22)+'px',width:'25%'});
  }
  if(s.offset)node(head,'small',(s.offset>0?'＋':'−')+Math.abs(s.offset/7)+' oct');
}
function panel(host,label,opened){
  const d=node(host,'details');
  node(d,'summary',label);
  d.open=opened.has(label);
  d.ontoggle=()=>{if(d.isConnected)d.open?opened.add(label):opened.delete(label)};
  return d;
}
function targetPanel(host,notes,selected,apply,change,s){
  const first=notes[selected.values().next().value];
  if(!first){node(host,'p','登録譜で対象音を選択してください。');return}
  const current=change?first.change?.rule:first.rule;
  let root=current?.spelling??names[current?.root??0],offset=current?.offset??0,direct=current?.direct??0;
  let fraction=first.change?.fraction??.5;
  let ratio=current?.ratio??'auto';
  if(change){
    const r=row(host);
    const percent=number(r,'音の長さの何％から',+(fraction*100).toFixed(2),.01,99.99,v=>fraction=v/100,'any');
    if(s.measures&&first.value&&selected.size===1&&!first.rest){
      const beat=60/s.bpm*4/s.unit;
      let bar=1,position=1;
      for(let j=0;j<=selected.values().next().value;j++){
        if(notes[j].bar&&j){bar++;position=1}
        if(notes[j]===first)break;
        position+=notes[j].seconds/beat;
      }
      const times=[];
      for(let i=Math.ceil(position+1e-7);i<position+first.seconds/beat-1e-7&&i<=s.beats;i++)
        times.push([(i-position)*beat/first.seconds,bar+'小節目 '+i+'拍目']);
      if(times.length){
        const beats=select(r,'拍から指定',[['','選択'],...times],'',v=>{
          if(v){fraction=Number(v);percent.value=+(fraction*100).toFixed(2)}
        });
        percent.addEventListener('input',()=>beats.value='');
      }
    }
    button(r,'変更を外す',()=>apply({change:null}));
  }
  function set(rule){
    apply(change?{change:{rule,fraction}}:{rule});
  }
  const r=row(host);
  const rootPicker=select(r,'根音（実音）',roots.includes(root)?roots:[...roots,root],root,v=>{root=v;ratio='auto';update()});
  const relation=node(r,'span');
  number(r,'根音の補正 cent',offset,-100,100,v=>offset=v,'any');
  function update(){
    relation.replaceChildren();
    const i=mod(first.midi-rootClass(root),12);
    const label=first.written+' → 実音 '+first.concert;
    node(relation,'small',label);
    const current=intervalName(root,first.concert,i);
    const options=relations.map(([name])=>name);
    if(!options.includes(current))options.unshift(current);
    select(relation,'根音からの音程',options,current,v=>{
      root=rootFor(first,v);
      ratio='auto';
      if(!Array.from(rootPicker.options).some(o=>o.value===root))rootPicker.add(new Option(root,root));
      update();
    });
    select(relation,'音程比',[['auto','自動 '+ratios[i]],...alternatives[i]],ratio,v=>ratio=v);
    rootPicker.value=root;
  }
  update();
  if(selected.size>1)node(host,'small','先頭の選択音を表示。音程比は同じ音程に適用し、ほかは各音に合わせて自動計算します。');
  button(host,'純正律を適用',()=>set({root:rootClass(root),spelling:root,offset,ratio}));
  button(host,'平均律に戻す',()=>set(null));
  const custom=row(host);
  number(custom,'平均律比 cent',direct,-100,100,v=>direct=v,'any');
  button(custom,'直接指定を適用',()=>set({direct}));
}

export function editor(host,s,onChange=()=>{},onFocus=()=>{}){
  const selected=new Set(),history=[],future=[],opened=new Set();
  let acc=null,hold=false,mode='add',multi=false,highlight=null;
  let stripLeft=0;
  function reset(){selected.clear();mode='add';multi=false}
  function commit(fn,end=false){
    future.length=0;
    history.push(JSON.stringify(s));
    if(history.length>30)history.shift();
    fn();
    onChange(s);
    render(end);
  }
  function patch(changes){
    commit(()=>{for(const i of selected)Object.assign(s.notes[i],changes)});
  }
  function choose(i){
    if(!multi)selected.clear();
    if(selected.has(i))selected.delete(i);
    else selected.add(i);
    mode=selected.size?'edit':'add';
    onFocus(s.notes[i]);
    render();
  }
  function append(d,rest=false){
    const i=selected.values().next().value;
    if(mode==='edit')return;
    commit(()=>{
      if(mode==='replace')Object.assign(s.notes[i],{d,acc,rest,tie:false});
      else s.notes.splice(mode==='insert'?i:s.notes.length,0,{d,acc:rest?null:acc,rest,value:0});
      if(!hold)acc=null;
      highlight=rest?null:d;
      reset();
    },mode==='add');
  }
  function render(end=false){
    stripLeft=host.querySelector('.pe-strip')?.scrollLeft??stripLeft;
    host.replaceChildren();
    const top=row(host);
    top.classList.add('pe-config');
    instrumentPicker(top,s.instrument,k=>commit(()=>Object.assign(s,config(k))));
    select(top,'調号',choices,s.key,k=>commit(()=>s.key=k));
    const tools=row(host);
    signs.forEach((sign,i)=>{
      const b=button(tools,sign,()=>{acc=acc===i-2?null:i-2;render()},acc===i-2);
      b.setAttribute('aria-label',['ダブルフラット','フラット','ナチュラル','シャープ','ダブルシャープ'][i]);
      b.className='pe-sign';
    });
    check(tools,'固定',hold,v=>hold=v);
    const hint=row(host);
    button(hint,'−8度',()=>commit(()=>s.offset-=7)).disabled=s.offset<=-21;
    const idx=selected.values().next().value;
    const msg=mode==='add'?'次は '+(s.notes.length+1)+' 音目':mode==='edit'?selected.size+'音を選択':(idx+1)+(mode==='replace'?'番を変更':'番の前に挿入');
    node(hint,'strong',msg,{'aria-live':'polite'});
    button(hint,'＋8度',()=>commit(()=>s.offset+=7)).disabled=s.offset>=21;
    const notes=resolve(s),first=notes[idx];
    if(mode==='edit'){
      const actions=node(host,'div',null,{class:'pe-edit'});
      const a=row(actions);
      button(a,'追加に戻る',()=>{reset();render()});
      button(a,'音を変更',()=>{mode='replace';render()}).disabled=selected.size!==1;
      button(a,'前に挿入',()=>{mode='insert';render()}).disabled=selected.size!==1;
      const b=row(actions);
      button(b,'臨時記号を適用',()=>{patch({acc});if(!hold){acc=null;render()}});
      button(b,'記号を外す',()=>patch({acc:null}));
      const c=row(actions);
      for(const delta of [-1,1]){
        const j=idx+delta;
        button(c,delta===1?'右へ':'左へ',()=>commit(()=>{
          [s.notes[j],s.notes[idx]]=[s.notes[idx],s.notes[j]];
          selected.clear();selected.add(j);
        })).disabled=selected.size!==1||!notes[j];
      }
      button(c,'削除',()=>commit(()=>{s.notes=s.notes.filter((n,i)=>!selected.has(i));reset()}));
    }else{
      pad(host,s,acc,append);
      if(highlight!==null){
        host.querySelectorAll('.pe-surface button')[highlight-bottom[s.clef]-s.offset+2]?.classList.add('pe-flash');
        highlight=null;
      }
    }
    const nav=row(host);
    if(mode==='insert'||mode==='replace')button(nav,'中止',()=>{mode='edit';render()});
    else{
      function restore(from,to){
        to.push(JSON.stringify(s));
        Object.assign(s,JSON.parse(from.pop()));
        reset();onChange(s);render(true);
      }
      button(nav,'戻す',()=>restore(history,future)).disabled=!history.length;
      button(nav,'やり直す',()=>restore(future,history)).disabled=!future.length;
      check(nav,'複数',multi,v=>multi=v);
      button(nav,'全選択',()=>{reset();multi=true;notes.forEach((n,i)=>selected.add(i));mode='edit';render()}).disabled=!notes.length;
      button(nav,'全消去',()=>{if(confirm('すべての音を消しますか？'))commit(()=>{s.notes=[];reset()})}).disabled=!notes.length;
    }
    const container=node(host,'div',null,{class:'pe-sequence'});
    score(container,s,[],choose,selected);
    container.firstChild.scrollLeft=end?container.firstChild.scrollWidth:stripLeft;
    const n=first??notes.at(-1);
    node(host,'div',!n?'臨時記号は1音ごと。固定で連続入力。':n.rest?'休符':n.written+' → 実音 '+n.concert+'　'+n.description+' ('+n.cents.toFixed(1)+' cent)'+(n.change?' → '+n.change.description+' ('+n.change.cents.toFixed(1)+' cent)':''),{class:'pe-info'});
    const configBox=panel(host,'楽器の設定・基準ピッチ',opened);
    const configRow=row(configBox);
    select(configRow,'音部記号',[['treble','ト音'],['bass','ヘ音']],s.clef,v=>commit(()=>{s.clef=v;s.offset=0}));
    number(configRow,'記譜→実音（半音）',s.shift,-36,36,v=>commit(()=>{s.shift=v;s.steps=null}));
    number(configRow,'A4 Hz',s.a4,438,446,v=>commit(()=>s.a4=v));
    node(configBox,'small','楽器・移調・調号の変更は登録済みの全音に反映します。');
    const details=panel(host,'詳細入力・拍子・テンポ',opened);
    const bar=row(details);
    number(bar,'拍子',s.beats,1,32,v=>commit(()=>s.beats=v));
    select(bar,'／',[1,2,4,8,16],s.unit,v=>commit(()=>s.unit=v));
    number(bar,'♩ BPM',s.bpm,30,240,v=>commit(()=>s.bpm=v));
    check(details,'小節を使う（同じ高さの臨時記号は小節末まで）',s.measures,v=>commit(()=>s.measures=v));
    if(mode!=='edit')button(details,'休符を入力',()=>append(bottom[s.clef]+4,true));
    if(first){
      const detail=row(details);
      select(detail,'音価',[[0,'未指定'],[1,'全'],[2,'2分'],[4,'4分'],[8,'8分'],[16,'16分'],[32,'32分'],[64,'64分']],first.value,v=>patch({value:v}));
      check(detail,'付点',first.dot,v=>patch({dot:v}));
      number(detail,'連符数（0で解除）',first.count??0,0,32,v=>patch({count:v,inTime:first.inTime??2}));
      number(detail,'何音分に収めるか',first.inTime??2,1,32,v=>patch({inTime:v}));
      check(detail,'休符',first.rest,v=>patch({rest:v}));
      check(detail,'前音からタイ（同音のみ）',first.tie,v=>patch({tie:v}));
      check(detail,'前音からスラー',first.slur,v=>patch({slur:v}));
      if(s.measures)check(detail,'直前に小節線',first.bar,v=>patch({bar:v}));
    }
    node(details,'p','登録譜の音を選んで設定。未指定の音価は仮の四分音符です。小節線は手動で指定します。');
    targetPanel(panel(host,'音律・目標音程',opened),notes,selected,patch,false);
    targetPanel(panel(host,'持続音の途中で目標を変更',opened),notes,selected,patch,true,s);
  }
  render();
}
