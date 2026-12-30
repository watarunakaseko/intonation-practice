import {choices,editor,resolve} from './editor.mjs'
import {STAFF_INSTRUMENTS as instruments} from './shared.mjs'
import {readScore,requireScore as need} from './score-file.mjs'

const $=id=>document.getElementById(id)
function options(id,items){
  $(id).replaceChildren(...items.map(([value,text])=>new Option(text,value)))
}
function selected(id){return Number($(id).value)}
function checkedNumber(id){
  const n=$(id)
  need(n.value!==''&&n.checkValidity(),'角度・範囲・濃さの数値を確認してください。')
  return n.valueAsNumber
}
const imageWarnings='黒い符頭の位置だけを推定しています。白い符頭・臨時記号・音価・休符・付点・連符・タイ・スラー・拍子・テンポ・反復・奏法は読み取りません。抜けや余分な音、小節線、移調や演奏順を必ず直してください。'

function setupXml(parts){
  function choose(id,items){
    if(items.length>1)items.unshift(['','選んでください'])
    options(id,items)
  }
  choose('part',parts.map((p,i)=>[i,p.title]))
  function change(){
    $('order').value=''
    $('chord').value=''
    $('transposition').value=''
    if(!$('part').value){
      for(const id of ['voice','from','to'])options(id,[])
      $('orderHint').textContent='練習するパートを選んでください。'
      return
    }
    const part=parts[selected('part')]
    choose('voice',part.lanes.map(({staff,voice},i)=>[i,staff+'段・声部 '+voice]))
    const bars=part.measures.map((m,i)=>[i+1,(i+1)+'番（'+(m.getAttribute('number')||'—').slice(0,16)+'小節）'])
    options('from',bars)
    options('to',bars)
    $('to').value=bars.length
    $('orderHint').textContent=(part.order?'反復・移動・省略記号あり。演奏順の入力が必須です。':'通常は空欄で小節順。反復・D.C.・D.S.・Coda・Fine・括弧は自動展開しません。')+
      (part.ornaments?' 装飾音・キューなどは範囲から外してください。':'')
  }
  $('part').onchange=change
  change()
}

// Everything in this modal, including the editor undo stack, belongs to a draft.
// Closing abandons outstanding reads. Only apply() can change the live phrase.
export function openImport(image,base,apply){
  const modal=$('importer')
  if(modal.open)return
  modal.replaceChildren($('importForm').content.cloneNode(true))
  const lifetime=new AbortController()
  let fileJob,doc,original,raster,staves,zoom=1,turn=0,parts,xml,omr,graphics,draft,changed=false
  const active=()=>!lifetime.signal.aborted
  const say=text=>{$('importStatus').textContent=text}
  const hide=(id,hidden=true)=>$(id).hidden=hidden
  const setup=image?'rasterSetup':'xmlSetup'
  const shift=s=>instruments[s.instrument].name+'　記譜 → 実音 '+s.shift+' 半音'
  $('instrumentHint').textContent=shift(base)
  $('importTitle').textContent=image?'楽譜を読み取る｜実験':'楽譜データを読み込む'
  hide(image?'fileImage':'fileXml',false)
  const cleanup=()=>{
    lifetime.abort()
    fileJob?.abort()
    modal.replaceChildren()
    modal.onclose=null
  }
  modal.onclose=cleanup
  window.addEventListener('pagehide',()=>modal.close(),{signal:lifetime.signal})
  $('cancelImport').onclick=()=>modal.close()
  modal.showModal()
  modal.scrollTop=0

  function error(e){
    say(e?.constructor===Error?e.message:'読み取れません。形式・破損・サイズ・端末の対応を確認してください。')
  }
  function draw(focus){
    const canvas=$('paper'),ctx=canvas.getContext('2d')
    const st=staves?.[selected('staff')]
    canvas.width=raster.width
    canvas.height=raster.height
    ctx.drawImage(raster,0,0)
    if(!st)return
    const {top,slope,space,start,end}=st
    ctx.strokeStyle='#0069c4'
    ctx.lineWidth=Math.max(2,space*.17)
    ctx.beginPath()
    const dy=slope*(end-start)
    ctx.moveTo(start,top-space)
    ctx.lineTo(end,top-space+dy)
    ctx.lineTo(end,top+5*space+dy)
    ctx.lineTo(start,top+5*space)
    ctx.closePath()
    ctx.stroke()
    for(const {x,y} of st.heads){
      ctx.beginPath()
      ctx.arc(x,y,space*.86,0,2*Math.PI)
      ctx.stroke()
    }
    if(focus){
      const {x,y,r}=focus
      ctx.strokeStyle='#b44200'
      ctx.lineWidth*=2
      ctx.strokeRect(x-r*1.4,y-r*1.4,r*2.8,r*2.8)
    }
    const pan=$('pan'),scale=canvas.clientWidth/canvas.width
    pan.scrollTop=(focus?.y??top+space*2+dy/2)*scale-pan.clientHeight/2
    if(focus)pan.scrollLeft=focus.x*scale-pan.clientWidth/2
  }
  function scale(n){
    zoom=Math.min(8,Math.max(1,n))
    $('paper').style.width=zoom*100+'%'
    draw()
  }
  $('larger').onclick=()=>scale(zoom*2)
  $('smaller').onclick=()=>scale(zoom/2)
  $('fit').onclick=()=>scale(1)
  function staffChanged(){
    draw()
    const count=staves[selected('staff')]?.heads.length
    hide('preview',!count)
    say(count?count+'音の候補。丸と符頭を見比べてください。':'五線または符頭を検出できません。範囲・角度を変えるか、手動で入力してください。')
  }
  function scan(){
    hide('preview')
    if(!original)return
    try{
      const left=checkedNumber('left'),right=checkedNumber('right')
      need(right>left,'右端を左端より大きくしてください。')
      raster=graphics.rotate(original,turn+checkedNumber('angle'))
      const pixels=raster.getContext('2d').getImageData(0,0,raster.width,raster.height)
      staves=omr.detect(pixels,{left,right,contrast:checkedNumber('contrast')})
      options('staff',staves.map(({heads},i)=>[i,(i+1)+'段目・候補 '+heads.length+'音']))
      hide('picture',false)
      staffChanged()
    }catch(e){error(e)}
  }
  async function renderPage(){
    const job=fileJob
    hide('preview')
    hide('picture')
    original=raster=null
    $('rasterSetup').inert=true
    say('譜面を表示しています…')
    try{
      const page=await doc.draw(selected('page'))
      if(job.signal.aborted)return
      original=page
      scan()
      $('rasterSetup').scrollIntoView({block:'center'})
    }catch(e){if(!job.signal.aborted)error(e)}
    finally{if(!job.signal.aborted)$('rasterSetup').inert=false}
  }
  $('page').onchange=renderPage
  $('rotate').onclick=()=>{turn=(turn+90)%360;scan()}
  $('staff').onchange=staffChanged
  for(const id of ['angle','left','right','contrast'])$(id).onchange=scan
  options('key',choices)
  const standard=instruments[base.instrument].shift
  options('imageShift',[[standard,'楽器標準 '+standard+' 半音'],...(standard?[[0,'実音譜 0 半音']]:[]),
    ...(![standard,0].includes(base.shift)?[[base.shift,'現在の指定 '+base.shift+' 半音']]:[])])
  $('imageShift').value=base.shift
  $('transposition').querySelector('[value=instrument]').textContent+='（'+standard+' 半音）'
  $('key').value=base.key
  $('clef').value=base.clef
  async function load(file){
    if(!file)return
    fileJob?.abort()
    const job=fileJob=new AbortController()
    hide('preview')
    hide(setup)
    hide('picture')
    original=raster=staves=doc=parts=null
    say('端末内で読み込んでいます…')
    try{
      if(image){
        const [g,o]=await Promise.all([import('./raster.mjs'),import('./omr.mjs')])
        const source=await g.openRaster(file,job.signal)
        if(job.signal.aborted)return
        graphics=g
        omr=o
        doc=source
        turn=0
        for(const id of ['angle','left','right','contrast'])$(id).value=$(id).defaultValue
        options('page',Array.from({length:doc.count},(_,i)=>[i+1,i+1+' / '+doc.count]))
        hide(setup,false)
        await renderPage()
      }else{
        xml=await import('./musicxml.mjs')
        const root=await readScore(file)
        if(job.signal.aborted)return
        parts=xml.catalogue(root)
        setupXml(parts)
        hide(setup,false)
        hide('preview',false)
        say('')
      }
    }catch(e){if(!job.signal.aborted)error(e)}
  }
  for(const name of ['camera','image','xml']){
    const input=$(name+'File')
    $(name+'Button').onclick=()=>input.click()
    input.onchange=()=>{load(input.files[0]);input.value=''}
  }

  function summarize(){
    const notes=resolve(draft)
    $('summary').textContent=shift(draft)+'｜'+draft.beats+'/'+draft.unit+'拍子　♩ '+draft.bpm+'｜休符を含む '+notes.length+'件'
  }
  function refresh(){
    summarize()
    $('checked').checked=false
    $('apply').disabled=true
    if(image)draw()
  }
  $('preview').onclick=()=>{
    try{
      let warnings
      if(image){
        draft={...base,steps:null,shift:selected('imageShift'),clef:$('clef').value,key:selected('key'),measures:true,offset:0,
          notes:omr.toNotes(staves[selected('staff')],$('clef').value,selected('value'))}
        warnings=[imageWarnings]
      }else{
        need($('part').value&&$('voice').value,'パートと声部を選んでください。')
        const part=parts[selected('part')],which=part.lanes[selected('voice')]
        const seq=xml.itinerary(part,selected('from'),selected('to'),$('order').value)
        const result=xml.importPart(base,part,which,seq,$('transposition').value,$('chord').value)
        draft=result.state
        warnings=[part.title+' '+which.staff+'段・声部 '+which.voice+'｜ファイルの移調 '+(result.xmlShift==null?'指定なし':result.xmlShift+' 半音')+'｜演奏順 '+seq.join(' → '),...result.warnings]
      }
      say('')
      hide(setup)
      hide('sources')
      hide('preview')
      hide('proof',false)
      changed=false
      $('warnings').textContent=warnings.join('\n')
      editor($('draft'),draft,()=>{changed=true;refresh()},n=>{
        if(image){draw(n.source);$('picture').scrollIntoView({block:'start'})}
      })
      refresh()
      if(image)$('picture').scrollIntoView({block:'start'})
      else modal.scrollTop=0
    }catch(e){error(e)}
  }
  $('back').onclick=()=>{
    if(changed&&!confirm('候補の修正を取り消して条件に戻りますか？'))return
    hide('proof')
    $('draft').replaceChildren()
    hide(setup,false)
    hide('sources',false)
    hide('preview',false)
    say('')
    if(image)draw()
    modal.scrollTop=0
  }
  $('checked').onchange=()=>{
    const notes=resolve(draft)
    const valid=notes.some(n=>!n.rest)&&notes.every(n=>n.rest||n.midi>=0&&n.midi<=127)
    $('apply').disabled=!$('checked').checked||!valid
    if(valid)summarize()
    else $('summary').textContent='演奏できる音を登録し、実音の範囲を確認してください。'
  }
  $('apply').onclick=()=>{
    if(!active()||!$('checked').checked||$('apply').disabled)return
    const notes=draft.notes.map(({source,...note})=>note)
    if(apply({...draft,notes}))modal.close()
  }
}
