import {resolve,score} from './editor.mjs'
import {assess} from './analysis.mjs'
import {frequency,listen,guide,silence} from './audio.mjs'

const fmt=(v,unit=' cent')=>Number.isFinite(v)?v.toFixed(1)+unit:'—'
const midi=(hz,a4)=>69+12*Math.log2(hz/a4)
function name(hz,a4){
  if(!hz)return '—'
  const n=Math.round(midi(hz,a4))
  return ['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'][n%12]+(Math.floor(n/12)-1)
}
// A change in harmony splits the assessment, never the captured samples or attacks.
export function results(take,notes,a4,equal){
  return take.segments.map(s=>{
    const n=notes[s.index]
    const boundary=n?.change?s.start+(s.end-s.start)*n.change.fraction:null
    const parts=boundary?[{...s,end:boundary},{...s,start:boundary,attack:false}]:[s]
    return parts.map((part,k)=>{
      const rule=k?n.change:n
      const cents=equal?0:rule?.cents
      const target=n?frequency(n.midi,a4,cents):null
      return {...part,cents,target,description:equal?'平均律':rule?.description,
        ...assess(take.frames,part,target,a4,n?.midi)}
    })
  })
}
function graph(canvas,take,parts,from,to,a4){
  const width=canvas.width=Math.round(canvas.clientWidth*2)||800,height=canvas.height=350
  const g=canvas.getContext('2d')
  const x=t=>(t-from)/(to-from)*width
  const frames=take.frames.filter(f=>f.t>=from&&f.t<to&&f.hz)
  const pitches=[...frames.map(f=>midi(f.hz,a4)),...parts.filter(p=>p.target).map(p=>midi(p.target,a4))]
  const low=pitches.length?Math.min(...pitches)-.3:0, high=pitches.length?Math.max(...pitches)+.3:1
  const y=p=>215-190*(p-low)/(high-low)
  let peak=.001
  const wave=[]
  for(let i=0;i<width;i++){
    let amp=0
    const end=Math.min(take.samples.length,(from+(i+1)*(to-from)/width)*take.rate)
    for(let j=Math.floor((from+i*(to-from)/width)*take.rate);j<end;j++)amp=Math.max(amp,Math.abs(take.samples[j]))
    wave.push(amp)
    peak=Math.max(peak,amp)
  }
  g.fillStyle='#6288ab'
  wave.forEach((v,i)=>g.fillRect(i,277-40*v/peak,1,1+80*v/peak))
  for(const p of parts){
    g.fillStyle='#6983a6'
    g.fillRect(x(p.start),0,2,316)
    if(!p.target)continue
    g.fillStyle='#ab4414'
    g.fillRect(x(p.start),y(midi(p.target,a4)),x(p.end)-x(p.start),3)
  }
  g.fillStyle='#064faf'
  for(const f of frames)g.fillRect(x(f.t)-2,y(midi(f.hz,a4))-3,Math.max(5,width*.01/(to-from)),6)
  g.font='23px sans-serif'
  g.fillText(from.toFixed(2)+' s',6,height-6)
  g.textAlign='right'
  g.fillText(to.toFixed(2)+' s',width-6,height-6)
}
export function review(host,state,takes,view,realign,message){
  silence()
  const notes=resolve(state),take=takes[view.take],segments=take.segments
  const duration=take.samples.length/take.rate
  const rows=results(take,notes,state.a4,view.equal),flat=rows.flat()
  const s=segments[view.idx],n=notes[s?.index]
  const refresh=()=>review(host,state,takes,view,realign,message)
  const go=i=>{view.idx=i;view.edit=false;refresh()}
  const labels=notes.map((note,i)=>{
    const matching=flat.filter(p=>p.index===i)
    if(note.rest)return '休符'
    if(!matching.length)return take.ambiguous.includes(i)||!segments.length?'判定不能':'欠落候補'
    return [...new Set(matching.map(p=>p.status+' '+(p.status==='一致'?p.grade:'')))].join(' / ')
  })
  const scroll=host.querySelector('.pe-strip')?.scrollLeft||0
  host.innerHTML='<div class="row" id="takeButtons"></div><div class="score"></div><div class="row" id="transport"></div>'
  function add(parent,tag,text){
    const el=document.createElement(tag)
    el.textContent=text
    parent.append(el)
    return el
  }
  function btn(parent,text,action,selected){
    const b=add(parent,'button',text)
    b.onclick=action
    if(selected!=null)b.setAttribute('aria-pressed',selected)
    return b
  }
  function row(parent){
    const r=add(parent,'div','')
    r.className='row'
    return r
  }
  const top=host.querySelector('#takeButtons')
  takes.forEach((_,i)=>btn(top,'録音 '+(i+1),()=>{view.take=i;go(-1)},view.take===i))
  btn(top,'設定音律',()=>{view.equal=false;refresh()},!view.equal)
  btn(top,'平均律',()=>{view.equal=true;refresh()},view.equal)
  score(host.querySelector('.score'),state,labels,i=>{
    const idx=segments.findIndex(p=>p.index===i)
    message(idx<0?(i+1)+'音目 '+labels[i]:'')
    go(idx)
  },new Set([s?.index]))
  host.querySelector('.pe-strip').scrollLeft=scroll
  const bar=host.querySelector('#transport')
  btn(bar,'全体',()=>go(-1),!s)
  btn(bar,s?'区間再生':'録音再生',()=>listen(take,s?.start,s?.end))
  if(n||!s)btn(bar,'お手本',()=>guide(n?[n]:notes,state,view.equal))
  btn(bar,'停止',silence)
  if(notes.some(x=>!x.value))add(host,'p','音価未指定のお手本は仮の四分音符です。')
  const picker=add(host,'select','')
  picker.setAttribute('aria-label','分析区間')
  picker.add(new Option('全体　発音候補 '+segments.filter(x=>x.attack).length+' 回 ／ 分析 '+flat.length+' 区間'))
  segments.forEach((p,i)=>picker.add(new Option((i+1)+'　'+p.start.toFixed(2)+'秒　'+(p.index<0?'登録外':(p.index+1)+'音目')+'　'+rows[i][0].status)))
  picker.selectedIndex=view.idx+1
  picker.onchange=()=>go(picker.selectedIndex-1)
  const plot=add(host,'canvas','')
  plot.setAttribute('aria-label','音程推移と録音波形')
  graph(plot,take,s?rows[view.idx]:flat,s?.start??0,s?.end??duration,state.a4)
  add(host,'p','青の点は検出音、橙の線は目標、下段は録音波形です。縦線は分析の開始位置です。')
  if(s){
    if(n)add(host,'h2',(s.index+1)+'音目　記譜 '+n.written+' ／ 実音 '+n.concert)
    for(const p of rows[view.idx]){
      add(host,'h3',p.start.toFixed(2)+'–'+p.end.toFixed(2)+'秒　'+p.status+' ／ 音程 '+p.grade)
      if(n)add(host,'p',p.description+'　'+fmt(p.cents)+'　'+fmt(p.target,' Hz'))
      const dl=add(host,'dl','')
      for(const [label,value] of [
        ['検出音・中心',name(p.hz,state.a4)+'　'+fmt(p.hz,' Hz')],
        ['目標との差',fmt(p.delta)],['発音直後',fmt(p.attack)],['安定部',fmt(p.stable)],
        ['後半 − 前半',fmt(p.trend)],['変動（標準偏差）',fmt(p.spread)],['信頼性',p.confidence]
      ]){add(dl,'dt',label);add(dl,'dd',value)}
      if(rows[view.idx].length>1){
        const buttons=row(host)
        btn(buttons,'この部分を聴く',()=>listen(take,p.start,p.end))
        btn(buttons,'目標音',()=>guide([{...n,change:null,seconds:1,cents:p.cents}],state))
      }
    }
    add(host,'p','— はデータ不足または対象外です。タイは音価比で仮に区切ります。')
  }else{
    add(host,'p','譜面の音を選ぶと詳細を確認できます。余分な音・吹き直し候補は上の区間一覧から選びます。')
    if(!segments.length)add(host,'p','判定不能。発音を確認できません。録音を聴いて範囲を指定してください。')
    if(takes.length===2){
      add(host,'h3','中心のずれ　録音1 → 録音2（cent）')
      const cmp=add(host,'div','')
      cmp.className='compare'
      const pairs=takes.map(t=>results(t,notes,state.a4,view.equal).flat())
      notes.forEach((note,i)=>{
        if(!note.rest)btn(cmp,(i+1)+' '+note.written+'　'+pairs.map(ps=>ps.filter(p=>p.index===i).map(p=>p.status==='一致'?fmt(p.delta,''):p.status).join(' / ')||'—').join(' → '),()=>go(segments.findIndex(p=>p.index===i)))
      })
    }
  }
  const panel=add(host,'details','')
  add(panel,'summary',s?'区間・対応を修正':'区間を追加')
  panel.open=!!view.edit
  const fields=row(panel)
  let activeField
  function num(label,value){
    const el=add(add(fields,'label',label),'input','')
    el.type='number';el.step='.001';el.min=0;el.max=duration
    el.value=value.toFixed(3)
    el.onfocus=()=>activeField=el
    return el
  }
  const start=num('開始 秒',s?.start??0),end=num('終了 秒',s?.end??duration)
  const cut=num('分割 秒',((s?.start??0)+(s?.end??duration))/2)
  activeField=cut
  add(panel,'p','秒数の欄を選んでグラフをタップすると、その位置を入力できます。')
  plot.onclick=e=>{
    if(!panel.open)return
    const from=s?.start??0,to=s?.end??duration
    const time=from+(to-from)*e.offsetX/plot.clientWidth
    activeField.value=time.toFixed(3)
    graph(plot,take,s?rows[view.idx]:flat,from,to,state.a4)
    const g=plot.getContext('2d')
    g.fillStyle='#172642'
    g.fillRect(e.offsetX*plot.width/plot.clientWidth,0,3,plot.height)
  }
  const target=add(panel,'select','')
  target.setAttribute('aria-label','対応する登録音')
  target.add(new Option('登録外','-1'))
  notes.forEach((note,i)=>{if(!note.rest)target.add(new Option((i+1)+' '+note.written,i))})
  target.value=s?.index??-1
  const actions=row(panel)
  const error=add(panel,'p','')
  const prev=segments[view.idx-1],next=segments[view.idx+1]
  function commit(item){
    segments.sort((a,b)=>a.start-b.start)
    view.idx=segments.indexOf(item)
    view.edit=true
    refresh()
  }
  btn(actions,s?'変更を反映':'追加',()=>{
    let a=start.valueAsNumber,b=Math.min(duration,end.valueAsNumber)
    const index=Number(target.value)
    if(s&&Math.abs(a-s.start)<.00051)a=s.start
    if(s&&Math.abs(b-s.end)<.00051)b=s.end
    if(!(a>=0&&a<b)||segments.some(p=>p!==s&&p.start<b&&p.end>a&&
      !(s&&((p===prev&&a>p.start)||(p===next&&b<p.end))))) {
      error.textContent='範囲を確認してください。既存区間は選択して変更できます。';return
    }
    if(s&&prev&&(prev.end>a||prev.end===s.start))prev.end=a
    if(s&&next&&(next.start<b||next.start===s.end))next.start=b
    const item=s||{attack:true}
    if(!s)segments.push(item)
    Object.assign(item,{start:a,end:b,index,uncertain:false,retry:false})
    commit(item)
  })
  if(s){
    function split(attack){
      const t=cut.valueAsNumber
      if(!(s.start<t&&t<s.end)){error.textContent='区間内の時刻を指定してください。';return}
      const later={...s,start:t,attack,uncertain:false,index:notes.findIndex((x,i)=>i>s.index&&!x.rest&&!segments.some(p=>p.index===i))}
      s.end=t;s.uncertain=false
      segments.push(later)
      commit(later)
    }
    btn(actions,'再発音で分割',()=>split(true))
    btn(actions,'持続のまま分割',()=>split(false))
    if(next)btn(actions,'次と統合',()=>{
      s.end=next.end;s.uncertain=false
      segments.splice(view.idx+1,1);commit(s)
    })
    btn(actions,'区間を外す',()=>{segments.splice(view.idx,1);go(-1)})
    add(panel,'p','分割後の後半は次の登録音に対応します。必要に応じて変更してください。接する区間の境界は連動します。')
  }
  add(panel,'p','目標変更の位置や音律は「登録」で音を選んで設定します。原音は変わりません。')
  const bottom=row(host)
  btn(bottom,'再分析',realign)
  btn(bottom,'この録音を削除',()=>{
    if(!confirm('この録音を削除しますか？'))return
    takes.splice(view.take,1)
    view.take=0
    if(takes.length)go(-1)
    else{host.replaceChildren();document.querySelector('[data-page="edit"]').click()}
  })
}
