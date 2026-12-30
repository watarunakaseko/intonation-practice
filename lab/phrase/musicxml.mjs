import {requireScore as need} from './score-file.mjs'
import {STAFF_INSTRUMENTS as instruments} from './shared.mjs'
import {keyAlter, pitch, resolve} from './editor.mjs'

const children=(e,name)=>Array.from(e.children).filter(x=>x.nodeName===name)
function child(e,name){
  const nodes=children(e,name)
  need(nodes.length<2,'重複した '+name+' には対応しません。')
  return nodes[0]
}
function value(e,name,fallback){
  const x=child(e,name)
  if(!x)return fallback
  need(!x.childElementCount&&x.textContent.trim().length>0)
  return x.textContent.trim()
}
function integer(x,min,max){
  need(/^[+-]?\d+$/.test(x)&&+x>=min&&+x<=max)
  return +x
}
function positive(x){
  need(/^\d+(\.\d+)?$/.test(x)&&+x>0&&+x<=1e7,'音価・分解能・テンポの値を確認してください。')
  return +x
}
const types=new Map(['whole','half','quarter','eighth','16th','32nd','64th'].map((t,i)=>[t,2**i]))
const accidentals=new Map([['flat-flat',-2],['double-flat',-2],['flat',-1],['natural',0],['sharp',1],['sharp-sharp',2],['double-sharp',2]])
const lane=n=>[value(n,'staff','1'),value(n,'voice','1')]
const same=(a,b)=>Math.abs(a-b)<.00001
const jumps='repeat, ending, measure-repeat, multiple-rest, beat-repeat, segno, coda, [dacapo], [dalsegno], [tocoda], [fine], [segno], [coda], [time-only], [forward-repeat], [after-jump]'
export function catalogue(root){
  const list=child(root,'part-list')
  need(list)
  const parts=children(root,'part'),ids=new Set()
  need(root.querySelectorAll('part').length===parts.length&&
    root.querySelectorAll('note').length===root.querySelectorAll(':scope > part > measure > note').length,
    'パート・小節・音符の階層を確認してください。')
  need(parts.length&&parts.length<=64&&children(list,'score-part').length===parts.length)
  const order=!!root.querySelector(jumps)||Array.from(root.querySelectorAll('words,rehearsal')).some(w=>
    /d\s*\.?\s*[cs]\b|da\s*capo|dal\s*segno|fine|coda|segno|repeat|繰り返|反復|ダ・?カーポ|ダル・?セーニョ|コーダ|フィーネ|𝄋|𝄌/i.test(w.textContent.normalize('NFKC')))
  return parts.map(part=>{
    const id=part.getAttribute('id'),info=children(list,'score-part').find(p=>p.getAttribute('id')===id)
    need(info&&id&&!ids.has(id))
    ids.add(id)
    const names=[child(info,'part-name'),...info.querySelectorAll('instrument-name')].map(x=>x?.textContent.trim()).filter(Boolean)
    const measures=children(part,'measure'),lanes=new Map()
    need(measures.length&&measures.length<=2000&&measures.length===part.childElementCount)
    for(const n of part.querySelectorAll('measure > note')){
      const [staff,voice]=lane(n)
      need(staff.length<=8&&voice.length<=40)
      lanes.set(JSON.stringify([staff,voice]),{staff,voice})
      need(lanes.size<=128)
    }
    return {id,title:[...new Set(names)].join(' / ').slice(0,100)||id,measures,lanes:[...lanes.values()],order,
      ornaments:!!part.querySelector('grace, ornaments, cue'),multiInstrument:info.querySelectorAll('score-instrument').length>1}
  })
}

// Indices, not printed numbers (which can repeat, be nonnumeric or start at zero).
export function itinerary(part,from,to,manual){
  need(from>=1&&to>=from&&to<=part.measures.length,'開始と終了を選び直してください。')
  if(part.order)need(manual.trim(),'反復・移動記号があります。演奏する小節の通し番号を順に入力してください。')
  const seq=manual.trim()?manual.trim().split(/[\s,、]+/).map(x=>integer(x,from,to)):
    Array.from({length:to-from+1},(_,i)=>i+from)
  need(seq.length<=128,'128小節以内に絞ってください。')
  return seq
}
function attributes(e,staff,ctx){
  const div=value(e,'divisions')
  if(div)ctx.div=positive(div)
  for(const x of e.children){
    const applies=!x.hasAttribute('number')||x.getAttribute('number')===staff
    switch(x.nodeName){
      case 'key':
        if(applies)ctx.key=integer(value(x,'fifths'),-7,7)
        break
      case 'time':
        if(!applies)break
        ctx.beats=integer(value(x,'beats'),1,32)
        ctx.unit=integer(value(x,'beat-type'),1,16)
        need([1,2,4,8,16].includes(ctx.unit),'この拍子には対応しません。')
        break
      case 'clef': {
        if((x.getAttribute('number')||'1')!==staff)break
        const sign=value(x,'sign'),line=value(x,'line',sign==='G'?'2':'4')
        need((sign==='G'&&line==='2'||sign==='F'&&line==='4')&&!Number(value(x,'clef-octave-change','0')),'通常のト音記号・ヘ音記号の譜面を使ってください。')
        ctx.clef=sign==='G'?'treble':'bass'
        break
      }
      case 'transpose': {
        if(!applies)break
        need(!child(x,'double'),'重複移調に対応しません。')
        const oct=integer(value(x,'octave-change','0'),-3,3)
        ctx.shift=integer(value(x,'chromatic'),-36,36)+oct*12
        need(Math.abs(ctx.shift)<=36)
        const steps=value(x,'diatonic')
        ctx.steps=steps==null?null:integer(steps,-21,21)+oct*7
        if(ctx.steps!=null)need(Math.abs(pitch(28+ctx.steps)-60-ctx.shift)<=2,'移調の音名と半音数が合いません。')
        break
      }
      case 'for-part': throw new Error('実音スコアのパート別指定には対応しません。')
    }
  }
}
function tempo(e,ctx,warn){
  const sound=e.nodeName==='sound'?e:e.querySelector('sound[tempo]')
  const metro=e.querySelector('metronome')
  let t=sound?.getAttribute('tempo')
  if(t!=null)t=positive(t)
  else if(metro){
    const per=value(metro,'per-minute')
    const unit=types.get(value(metro,'beat-unit'))
    need(unit&&per&&children(metro,'beat-unit-dot').length<=1,'テンポ表記に対応できません。')
    t=positive(per)*4/unit*(child(metro,'beat-unit-dot')?1.5:1)
  }
  if(t!=null){
    need(t>=30&&t<=240&&Number.isInteger(t),'四分音符30〜240 BPMの整数で指定してください。')
    need(!e.querySelector('offset')&&!sound?.querySelector('offset'),'位置をずらしたテンポ変更は扱えません。')
    ctx.bpm=t
  }
  if(e.querySelector('words, dynamics, wedge, octave-shift, pedal, rehearsal, swing'))
    warn.add('文字指示・強弱・発想・オクターブ線などは再現しません。実音と演奏順を確認してください。')
}
function notation(n,duration){
  const tm=child(n,'time-modification'),dots=children(n,'dot').length
  need(dots<=1,'複付点には対応しません。')
  const count=tm?integer(value(tm,'actual-notes'),1,32):0
  const inTime=tm?integer(value(tm,'normal-notes'),1,32):0
  const kind=value(n,'type')
  const unit=[...types.values()].find(v=>same(duration,4/v*(dots?1.5:1)*(count?inTime/count:1)))
  if(!kind&&!tm&&!dots&&!unit&&[...types.values()].some(v=>same(duration,6/v)))
    return {value:[...types.values()].find(v=>same(duration,6/v)),dot:true}
  need(unit&&(!kind||types.get(kind)===unit),'音価・付点・連符と演奏時間を一致させられません。範囲を絞ってください。')
  return {value:unit,dot:!!dots,...(tm?{count,inTime}:{})}
}
function noteData(n,duration){
  const rest=!!child(n,'rest'),p=child(n,'pitch')
  need(rest!==!!p&&!child(n,'unpitched'),'有音程の音符または休符を選んでください。')
  const note={...notation(n,duration),rest,d:28,alter:0}
  if(rest)return note
  const letter=value(p,'step')
  need(/^[A-G]$/.test(letter))
  note.d=integer(value(p,'octave'),0,9)*7+'CDEFGAB'.indexOf(letter)
  const alt=value(p,'alter','0')
  need(/^[+-]?\d+(\.0+)?$/.test(alt)&&Math.abs(+alt)<=2,'微分音や三重以上の変化記号は扱えません。')
  note.alter=+alt
  const sign=value(n,'accidental')
  if(sign)need(accidentals.get(sign)===note.alter,'臨時記号と音高が矛盾するか未対応です。')
  note.explicit=!!sign
  const ties=Array.from(n.querySelectorAll('tie,tied')).map(x=>x.getAttribute('type'))
  need(ties.every(t=>['start','stop','continue'].includes(t)),'特殊なタイは扱えません。')
  note.start=ties.includes('start')||ties.includes('continue')
  note.stop=ties.includes('stop')||ties.includes('continue')
  const slurs=Array.from(n.querySelectorAll('slur')).map(x=>x.getAttribute('type'))
  note.begin=slurs.includes('start')
  note.end=slurs.includes('stop')
  return note
}
function measure(m,which,ctx,warn,chord,selected){
  const notes=[]
  let pos=0,length=0,prev
  for(const e of m.children){
    if(e.nodeName==='attributes'){
      if(selected&&pos>0&&e.querySelector('key,clef,time,transpose,divisions'))
        throw new Error('小節途中の記譜設定の変更を含みます。範囲を絞ってください。')
      attributes(e,which.staff,ctx)
    }
    if(e.nodeName==='direction'||e.nodeName==='sound')tempo(e,ctx,warn)
    if(!selected||!['backup','forward','note'].includes(e.nodeName))continue
    if(child(e,'grace'))continue
    need(ctx.div,'分解能（divisions）がありません。')
    const duration=positive(value(e,'duration'))/ctx.div
    if(e.nodeName!=='note'){
      pos+=(e.nodeName==='backup'?-1:1)*duration
      need(pos>=-.00001)
      prev=null
    }else{
      const [staff,voice]=lane(e),stack=!!child(e,'chord')
      const match=staff===which.staff&&voice===which.voice
      if(stack)need(prev&&prev.staff===staff&&prev.voice===voice,'和音の所属を確認できません。')
      else{
        prev={staff,voice,pos,duration}
        pos+=duration
      }
      if(match){
        need(!child(e,'cue'),'キュー音符を除いた範囲にしてください。')
        const note=noteData(e,duration)
        if(stack){
          need(['top','bottom'].includes(chord)&&same(duration,prev.duration)&&!note.rest&&!prev.note.rest,
            '和音があります。同じ長さの和音は最高音または最低音を選んでください。')
          warn.add('和音の一音のみを採用しました。声部のつながりを確認してください。')
          const midi=n=>pitch(n.d)+n.alter
          if((midi(note)-midi(prev.note))*(chord==='top'?1:-1)>0)prev.note=note
        }else{
          prev.note=note
          prev.ctx={...ctx}
          notes.push(prev)
        }
        if(e.querySelector('articulations,technical,fermata'))warn.add('奏法記号・フェルマータの表現は手動で確認してください。')
      }
    }
    length=Math.max(length,pos)
  }
  if(!selected)return
  notes.sort((a,b)=>a.pos-b.pos)
  let time=0
  for(const n of notes){
    need(same(n.pos,time),'選択した声部に空白または重なりがあります。休符を明記した単旋律を使ってください。')
    time+=n.duration
  }
  need(notes.length&&same(length,time),'声部がない小節や末尾の空白を含みます。範囲を絞ってください。')
  return notes
}
export function importPart(base,part,which,seq,mode,chord){
  const ctx={shift:null,steps:null},warn=new Set(),bars=new Map(),selected=new Set(seq)
  const last=Math.max(...seq)
  for(let i=1;i<=last;i++){
    const m=part.measures[i-1]
    if(selected.has(i))need(!m.querySelector('grace, ornaments, multiple-rest, measure-repeat, beat-repeat'),
      '装飾音・省略記譜を含みます。演奏順に書き出すか、その範囲を外して手動登録してください。')
    const data=measure(m,which,ctx,warn,chord,selected.has(i))
    if(data)bars.set(i,data)
  }
  const first=bars.get(seq[0])[0].ctx
  const state={...base,measures:true,notes:[],offset:0,steps:null}
  for(const k of ['clef','key','beats','unit','bpm']){
    if(first[k]!=null)state[k]=first[k]
    else warn.add('省略された音部記号・調号・拍子・テンポは現在値で補います。詳細で確認してください。')
  }
  need(['xml','concert','instrument'].includes(mode),'移調の扱いを選んでください。')
  if(mode==='xml'){
    need(first.shift!==null,'XMLに移調情報がありません。実音譜か楽器の移調を選んでください。')
    state.shift=first.shift
    state.steps=first.steps
  }else state.shift=mode==='concert'?0:instruments[base.instrument].shift
  if(first.shift!==state.shift||instruments[base.instrument].shift!==state.shift||part.multiInstrument)
    warn.add('ファイルと楽器の移調・楽器指定が異なるか不明です。選択した移調だけを使います。')
  let prev,slur=false,previousIndex
  for(const index of seq){
    if(previousIndex&&index!==previousIndex+1){
      if(prev?.start||slur)warn.add('小節を移動する箇所ではタイ・スラーを外します。つながりを直してください。')
      prev=null
      slur=false
    }
    previousIndex=index
    const alters=new Map()
    for(const [j,event] of bars.get(index).entries()){
      const {note:n,ctx:c}=event
      need(['key','clef','beats','unit','bpm','shift','steps'].every(k=>c[k]===first[k]),
        '途中で調号・音部記号・拍子・テンポ・移調が変わります。一定の範囲を選んでください。')
      const tie=!!(n.stop&&prev?.start&&n.d===prev.d&&n.alter===prev.alter)
      if(prev?.start&&!tie||n.stop&&!tie)warn.add('範囲端や順序の変更でつながらないタイは外しました。')
      const acc=!n.rest&&(n.explicit||(!tie&&n.alter!==(alters.get(n.d)??keyAlter(n.d,state.key))))?n.alter:null
      if(acc!==null)alters.set(n.d,acc)
      const {value,dot,count,inTime,d,rest}=n
      const item={value,dot,count,inTime,d,rest,acc,tie,slur:!!(prev&&!prev.rest&&!rest&&(slur||n.end)),bar:j===0}
      if(item.bar)item.measure=(part.measures[index-1].getAttribute('number')||String(index)).slice(0,16)
      state.notes.push(item)
      need(state.notes.length<=512,'512音・休符以内に絞ってください。')
      if(n.end||n.rest)slur=false
      if(n.begin)slur=true
      prev=n
    }
  }
  if(slur)warn.add('範囲末尾でスラーが切れます。')
  if(prev?.start)warn.add('範囲末尾でタイが切れます。')
  need(resolve(state).every(n=>n.rest||n.midi>=0&&n.midi<=127),'実音が範囲外です。')
  return {state,warnings:[...warn],xmlShift:first.shift}
}
