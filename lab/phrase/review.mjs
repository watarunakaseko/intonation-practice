import {resolve,score} from './editor.mjs'
import {assess} from './analysis.mjs'
import {frequency,listen,guide,silence,adjustMix} from './audio.mjs'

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
// A traceback can choose one of several identical pitches. If a missing
// note or extra performance allows the same order in more than one position,
// do not present that choice as a reference. Manual links act as anchors.
function alternatives(segments,notes){
  const ambiguous=new Set(),mapped=Array.from(segments.keys()).filter(i=>segments[i].index>=0)
  for(const step of [1,-1]){
    let written=step===1?0:notes.length-1
    let played=step===1?0:segments.length-1
    for(const i of step===1?mapped:[...mapped].reverse()){
      const s=segments[i],n=notes[s.index]
      if(!s.manual&&n){
        while((s.index-written)*step>0&&(notes[written].rest||notes[written].midi!==n.midi))written+=step
        while((i-played)*step>0&&(segments[played].manual||Math.round(segments[played].pitch)!==n.midi))played+=step
        if(written!==s.index||played!==i)ambiguous.add(i)
      }else{
        written=s.index
        played=i
      }
      written+=step
      played+=step
    }
  }
  return ambiguous
}

// The analyzer can mark a single RMS valley or a brief capture dropout as an
// attack. Neither is sufficient evidence to choose two same-pitch references.
// Require seven consecutive quiet 10 ms frames between automatic attacks.
function unclearRepeats({segments,frames},notes){
  const unclear=new Set()
  let frame=0,first=0,previous=-1
  for(let i=0;i<segments.length;i++){
    const right=segments[i],n=notes[right.index]
    // A short spurious segment between two matches is not proof of a restart.
    if(!n||n.rest)continue
    const last=previous,left=segments[last]
    previous=i
    const same=left&&n.midi===notes[left.index].midi
    const adjacent=left&&left.end===right.start&&right.index===left.index+1
    if(same&&adjacent&&n.tie&&!right.attack){
      // A tied group is one attack. Hold all parts of an uncertain group.
      if(unclear.has(last))unclear.add(i)
      continue
    }
    if(same&&!(adjacent&&right.splitByUser)){
      while(frame<frames.length&&frames[frame].t<left.end)frame++
      let quiet=0
      while(frame<frames.length&&frames[frame].t<right.start&&quiet<7){
        quiet=frames[frame++].rms<.001?quiet+1:0
      }
      if(!right.attack||quiet<7)for(let j=first;j<=i;j++)unclear.add(j)
    }
    first=i
  }
  return unclear
}

export function comparison(take,notes,rows,idx=-1){
  const {segments}=take,ambiguous=alternatives(segments,notes)
  const repeats=unclearRepeats(take,notes)
  const seen=new Set(),duplicates=new Set(),tones=[]
  for(const s of segments){
    if(seen.has(s.index))duplicates.add(s.index)
    seen.add(s.index)
  }
  // Edits (especially merging) can span a gap between measured events.
  // Keep such a gap silent rather than filling it with a continuous model.
  let frame=0
  const reasons=segments.map((s,i)=>{
    let last=s.start,gap=false
    while(frame<take.frames.length&&take.frames[frame].t<s.end){
      const f=take.frames[frame++]
      if(f.t<s.start)continue
      if(!f.hz){
        // As in event detection, a quiet frame can identify a short rest.
        if(f.rms<.001)gap=true
        continue
      }
      if(f.t-last>.065)gap=true
      last=f.t
    }
    const n=notes[s.index],parts=rows[i]
    if(!n||n.rest)return s.retry?'吹き直し候補':'登録外'
    if(duplicates.has(s.index))return '対応が重複'
    if(s.suggested)return '分割後の対応を確認'
    if(s.uncertain||ambiguous.has(i))return '対応が不確か'
    if(!s.manual&&repeats.has(i))return '同音の再発音が不確か'
    if(parts.some(p=>p.status==='判定不能'||!Number.isFinite(p.target)||p.target<=0))return '判定不能'
    if(gap||s.end-last>.065)return '発音の途切れを確認'
    if(!s.manual&&parts.some(p=>p.status!=='一致'))return '音名の対応を確認'
    return ''
  })
  segments.forEach((s,i)=>{
    if(reasons[i]||(idx>=0&&idx!==i))return
    const {midi}=notes[s.index],last=tones.at(-1)
    if(!last||s.attack||last.midi!==midi||last.end!==s.start)
      tones.push({midi,start:s.start,points:[]})
    const tone=tones.at(-1)
    for(const p of rows[i])tone.points.push({time:p.start,hz:p.target})
    tone.end=s.end
  })
  return {tones,reasons}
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
  const s=segments[view.idx],unmatched=view.unmatched,n=notes[s?.index??unmatched]
  const from=s?.start??0,to=s?.end??duration
  const refresh=()=>review(host,state,takes,view,realign,message)
  const go=(i,missing)=>{view.idx=i;view.unmatched=missing;view.edit=false;message('');refresh()}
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
    go(idx,idx<0?i:undefined)
  },new Set([s?.index??unmatched]))
  host.querySelector('.pe-strip').scrollLeft=scroll
  const bar=host.querySelector('#transport')
  const status=add(host,'p','')
  status.setAttribute('role','status')
  status.className='playback-status'
  const report=text=>status.textContent=text
  const levels=view.levels??={recording:80,model:35}
  const {tones,reasons}=comparison(take,notes,rows,view.idx)
  const canMix=unmatched==null&&tones.length>0
  btn(bar,'全体に戻る',()=>go(-1)).disabled=!s&&unmatched==null
  function replay(mix){
    const at=seek.valueAsNumber
    const start=Math.round(at*take.rate)>=Math.round(to*take.rate)?from:at
    listen(take,start,to,report,mix,move)
  }
  btn(bar,s?'区間再生':'録音再生',()=>replay()).disabled=unmatched!=null
  if((n&&!n.rest)||(!s&&unmatched==null))btn(bar,'お手本',()=>guide(n?[n]:notes,state,view.equal,report))
  const mix=btn(bar,'録音＋お手本',()=>replay({tones,state,levels}))
  mix.className='primary'
  mix.disabled=!canMix
  btn(bar,'停止',silence)
  const info=add(host,'p','')
  info.id='mixInfo'
  mix.setAttribute('aria-describedby',info.id)
  if(unmatched!=null)info.textContent=labels[unmatched]+'。対応する録音区間がありません。「全体に戻る」で録音に戻れます。'
  else if(s&&reasons[view.idx])info.textContent=reasons[view.idx]+'のため、お手本を重ねません。区間と対応先を確認してください。'
  else if(!canMix)info.textContent='お手本を重ねられる区間がありません。録音と対応先を確認してください。'
  else{
    const skipped=s?0:reasons.filter(Boolean).length
    info.textContent=(s?'選択した区間':'録音全体')+'の発音に合わせてお手本を重ねます。'+
      (skipped?'「録音のみ」の'+skipped+'区間は下の一覧で確認できます。':'')
  }
  if(canMix){
    const controls=add(host,'div','')
    controls.className='mix-levels'
    const heading=add(controls,'strong','')
    function showLevels(){
      const muted=!levels.recording&&!levels.model?'両方':!levels.recording?'録音':!levels.model?'お手本':''
      heading.textContent='同時再生の音量'+(muted?'（'+muted+'は消音中）':'')
    }
    showLevels()
    for(const [key,title] of [['recording','録音'],['model','お手本']]){
      const label=add(controls,'label',title)
      const range=add(label,'input','')
      range.type='range'
      range.setAttribute('aria-label',title+'の音量')
      range.value=levels[key]
      const value=add(label,'span',range.value+'%')
      range.oninput=()=>{
        levels[key]=range.valueAsNumber
        value.textContent=range.value+'%'
        adjustMix(key,levels[key])
        showLevels()
      }
    }
  }
  if(notes.some(x=>!x.value))add(host,'p','お手本だけで聴くとき、音価未指定は仮の四分音符です。')
  const picker=add(host,'select','')
  picker.setAttribute('aria-label','分析区間')
  picker.add(new Option('全体　発音候補 '+segments.filter(x=>x.attack).length+' 回 ／ 分析 '+flat.length+' 区間'))
  segments.forEach((p,i)=>picker.add(new Option((i+1)+'　'+p.start.toFixed(2)+'秒　'+(p.index<0?'登録外':(p.index+1)+'音目')+'　'+rows[i][0].status+(reasons[i]?' ／ 録音のみ（'+reasons[i]+'）':''))))
  picker.selectedIndex=unmatched==null?view.idx+1:-1
  picker.onchange=()=>go(picker.selectedIndex-1)
  const position=add(host,'strong','')
  const seek=add(host,'input','')
  seek.type='range';seek.min=from;seek.max=to;seek.step='any'
  seek.setAttribute('aria-label','録音の再生位置')
  seek.disabled=unmatched!=null
  const chart=add(host,'div','')
  chart.className='playback-chart'
  const plot=add(chart,'canvas','')
  plot.setAttribute('aria-label','音程推移と録音波形')
  graph(plot,take,s?rows[view.idx]:flat,from,to,state.a4)
  const cursor=add(chart,'span','')
  function move(at){
    seek.value=at
    cursor.style.left=100*(at-from)/(to-from)+'%'
    position.textContent=(s?'選択区間':'録音全体')+'　'+from.toFixed(2)+' – '+to.toFixed(2)+' 秒 ／ 位置 '+at.toFixed(2)+' 秒'
  }
  function seekTo(at){
    silence()
    move(at)
    report('停止')
  }
  move(from)
  seek.oninput=()=>seekTo(seek.valueAsNumber)
  add(host,'p','グラフやバーで位置を選ぶと停止します。録音・同時再生はその位置から、お手本単独は選んだ範囲の先頭から登録した音価で鳴ります。')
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
        btn(buttons,'この部分を聴く',()=>listen(take,p.start,p.end,report,null,move))
        btn(buttons,'目標音',()=>guide([{...n,change:null,seconds:1,cents:p.cents}],state,false,report))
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
        if(!note.rest)btn(cmp,(i+1)+' '+note.written+'　'+pairs.map(ps=>ps.filter(p=>p.index===i).map(p=>p.status==='一致'?fmt(p.delta,''):p.status).join(' / ')||'—').join(' → '),()=>{const j=segments.findIndex(p=>p.index===i);go(j,j<0?i:undefined)})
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
  add(panel,'p','編集中のグラフ操作は時刻入力です。秒数の欄を選んでグラフをタップしてください。')
  const marker=add(chart,'i','')
  marker.hidden=true
  panel.ontoggle=()=>{if(!panel.open)marker.hidden=true}
  plot.onclick=e=>{
    const fraction=Math.min(1,Math.max(0,e.offsetX/plot.clientWidth))
    const time=from+(to-from)*fraction
    if(!panel.open){
      if(unmatched==null)seekTo(time)
      return
    }
    activeField.value=time.toFixed(3)
    marker.hidden=false
    marker.style.left=100*fraction+'%'
  }
  const target=add(panel,'select','')
  target.setAttribute('aria-label','対応する登録音')
  target.add(new Option('登録外','-1'))
  notes.forEach((note,i)=>{if(!note.rest)target.add(new Option((i+1)+' '+note.written,i))})
  target.value=s?.index??(n&&!n.rest?unmatched:-1)
  const actions=row(panel)
  const error=add(panel,'p','')
  const prev=segments[view.idx-1],next=segments[view.idx+1]
  function commit(item){
    segments.sort((a,b)=>a.start-b.start)
    view.idx=segments.indexOf(item)
    view.unmatched=undefined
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
    Object.assign(item,{start:a,end:b,index,uncertain:false,retry:false,manual:true,suggested:false})
    commit(item)
  })
  if(s){
    function split(attack){
      const t=cut.valueAsNumber
      if(!(s.start<t&&t<s.end)){error.textContent='区間内の時刻を指定してください。';return}
      const later={...s,start:t,attack,uncertain:false,index:notes.findIndex((x,i)=>i>s.index&&!x.rest&&!segments.some(p=>p.index===i))}
      // A proposed next slot may skip notes or land on another pitch.
      later.manual=false
      later.splitByUser=true
      later.suggested=later.index!==s.index+1||s.index<0||notes[later.index]?.midi!==n?.midi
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
    add(panel,'p','分割後は後半の対応先を確認し、「変更を反映」を押してください。接する区間の境界は連動します。')
  }
  add(panel,'p','目標変更の位置や音律は「登録」で音を選んで設定します。原音は変わりません。')
  const bottom=row(host)
  btn(bottom,'再分析',realign)
  btn(bottom,'この録音を削除',()=>{
    silence()
    if(!confirm('この録音を削除しますか？'))return
    takes.splice(view.take,1)
    view.take=0
    if(takes.length)go(-1)
    else{host.replaceChildren();document.querySelector('[data-page="edit"]').click()}
  })
}
