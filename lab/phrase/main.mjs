import {programs,release} from '../registry.mjs'
import {defaults,resolve,range,editor,score} from './editor.mjs'
import {record,finish,cancel,silence,guide} from './audio.mjs'
import {analyze} from './analysis.mjs'
import {review} from './review.mjs'

const $=id=>document.getElementById(id)
const keys={last:'ultra-lab.phrase.instrument',library:'ultra-lab.phrase.v1'}
function read(key,fallback){
  try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}
}
function write(key,data){
  try{localStorage.setItem(key,JSON.stringify(data));return true}
  catch{message('端末に保存できません。空き容量やブラウザの設定を確認してください。');return false}
}
const message=text=>$('message').textContent=text
const tabs=[...document.querySelectorAll('[data-page]')]
let state={...defaults(read(keys.last,null)),tempoMode:false,click:false,count:4}
let takes=[],busy=false,serial=0
const view={take:0,idx:-1,equal:false}
const available=programs.some(p=>p.id==='phrase')
document.querySelector('footer').textContent='ULTRA TUNE　'+release
$('help').onclick=()=>{silence();$('manual').showModal()}
function structure(){
  return JSON.stringify([state.a4,resolve(state).map(n=>[n.midi,n.value,n.dot,n.count,n.inTime,n.rest,n.tie,n.slur])])
}
function mount(){
  editor($('editor'),state,()=>{
    silence()
    write(keys.last,state.instrument)
    message(takes.some(t=>t.structure!==structure())?'音列・演奏条件が変わりました。分析で再照合してください。':'')
  })
}
function show(page){
  if(busy)return
  silence()
  message('')
  const notes=resolve(state)
  if(page==='play'&&!notes.some(n=>!n.rest))return message('先に音を登録してください。')
  for(const b of tabs){
    const active=b.dataset.page===page
    $(b.dataset.page).hidden=!active
    b.setAttribute('aria-pressed',active)
    b.disabled=b.dataset.page==='review'&&!takes.length
  }
  if(page==='play'){
    score($('playScore'),state,[],i=>{if(!notes[i].rest)guide([notes[i]],state,false,message)})
    $('mode').selectedIndex=+state.tempoMode
    $('bpm').value=state.bpm
    $('count').value=state.count
    $('click').checked=state.click
    $('tempo').hidden=!state.tempoMode
    $('timing').textContent=state.beats+'/'+state.unit+'拍子　'+(notes.some(n=>!n.value)?'音価未指定は仮の四分音符です。':'登録音価で再生します。')
    $('takes').textContent='録音 '+takes.length+' / 2'
  }
  if(page==='review'){
    if(takes.some(t=>t.structure!==structure())){
      $('review').textContent='音列または演奏条件を変更しました。手動の区間修正をリセットして2枠とも照合し直します。'
      const b=document.createElement('button')
      b.textContent='再照合する'
      b.onclick=realign
      $('review').append(b)
    }else review($('review'),state,takes,view,realign,message)
  }
  window.scrollTo(0,0)
}
for(const b of tabs)b.onclick=()=>show(b.dataset.page)
$('mode').onchange=()=>{state.tempoMode=!!$('mode').selectedIndex; show('play')}
$('click').onchange=()=>state.click=$('click').checked
for(const id of ['count','bpm'])$(id).onchange=()=>{
  const el=$(id)
  if(el.value&&el.checkValidity()){state[id]=el.valueAsNumber; mount()}
  el.value=state[id]
}
$('model').onclick=()=>guide(resolve(state),state,false,message)
document.querySelector('.stop').onclick=silence
function lock(value){
  busy=value
  document.querySelector('nav').inert=value
  $('controls').hidden=value
  $('playScore').inert=value
  $('review').inert=value
  $('record').disabled=value
  $('record').textContent=value?'準備中…':'● 録音開始'
  $('time').textContent=''
}
async function process(recordings,append=false){
  lock(true)
  message('音程を分析しています…')
  const token=++serial
  try{
    const batch=[]
    for(const t of recordings){
      const result=await analyze(t.samples,t.rate,resolve(state),{...range(state),a4:state.a4,tempoMode:t.tempoMode})
      if(token!==serial)return
      batch.push({...t,...result,structure:structure()})
    }
    takes=append?[...takes,...batch].slice(-2):batch
    view.take=takes.length-1
    view.idx=-1
    view.unmatched=undefined
    view.edit=false
    lock(false)
    show('review')
  }catch(error){
    console.error(error)
    lock(false)
    message('分析できませんでした。短いフレーズで再試行してください。')
  }
}
function realign(){
  silence()
  if(confirm('両方の録音で区間の手動修正を解除し、再分析しますか？'))process(takes)
}
$('record').onclick=async()=>{
  if(busy){$('record').disabled=true;finish();return}
  if(takes.length===2&&!confirm('一番古い録音を入れ替えますか？'))return
  lock(true)
  try{
    await record(state,(elapsed,beat)=>{
      $('record').disabled=false
      $('record').textContent='■ 録音停止'
      $('time').textContent=elapsed<0?'準備 '+Math.ceil(-elapsed/beat):'録音中 '+elapsed.toFixed(1)+' 秒'+(state.tempoMode?'　拍 '+(1+Math.floor(elapsed/beat)%state.beats):'')
    },t=>{
      if(t.samples.length<.08*t.rate){lock(false);message('録音が短すぎます。');return}
      process([{...t,tempoMode:state.tempoMode}],true)
    })
  }catch{
    lock(false)
    message('マイクを開始できません。HTTPS、マイク権限とブラウザの録音対応を確認してください。')
  }
}
function leave(){
  serial++
  cancel()
  lock(false)
  takes=[]
  $('review').replaceChildren()
  show('edit')
}
window.addEventListener('pagehide',leave)
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){cancel();if(busy&&!$('play').hidden){serial++;lock(false);message('画面を離れたため録音処理を中断しました。')}}
})
const library=()=>read(keys.library,[])
function refresh(name){
  const list=$('list')
  list.replaceChildren()
  for(const item of library())list.add(new Option(item.name,item.name,false,item.name===name))
  for(const id of ['copy','load','remove'])$(id).disabled=!list.length
}
function store(name,data){
  const items=library()
  const index=items.findIndex(x=>x.name===name)
  if(index>=0&&!confirm('同名のフレーズを上書きしますか？'))return
  items[index<0?items.length:index]={name,state:data}
  if(write(keys.library,items)){refresh(name);message('「'+name+'」を保存しました。')}
}
$('save').onclick=()=>{
  const name=$('title').value.trim()
  if(!name)return message('フレーズ名を入力してください。')
  store(name,state)
}
const selected=()=>library().find(x=>x.name===$('list').value)
$('load').onclick=()=>{
  const item=selected()
  if(!item||((state.notes.length||takes.length)&&!confirm('現在の入力と録音を消して開きますか？')))return
  state=item.state
  leave()
  $('title').value=item.name
  write(keys.last,state.instrument)
  mount()
  message('「'+item.name+'」を開きました。')
}
$('copy').onclick=()=>{
  const item=selected()
  const name=prompt('複製先の名前',item.name+' コピー')?.trim()
  if(name)store(name,item.state)
}
$('remove').onclick=()=>{
  if(confirm('選択した保存データを削除しますか？')&&write(keys.library,library().filter(x=>x.name!==$('list').value)))refresh()
}
if(available){
  document.querySelector('main').hidden=false
  mount()
  refresh()
  show('edit')
}else document.querySelector('main').before('この実験は現在公開していません。')

$('manualEntry').onclick=()=>$('editor').scrollIntoView({block:'start'})
async function startImport(image){
  if(busy||!available)return
  silence()
  try{
    const {openImport}=await import('./import.mjs')
    if(busy||$('edit').hidden)return
    openImport(image,state,next=>{
      if((state.notes.length||takes.length)&&!confirm('現在の登録譜を置き換えますか？ 録音は残ります。音列変更後の再照合は分析画面から行います。'))return false
      state=next
      $('title').value=''
      mount()
      write(keys.last,state.instrument)
      message('登録しました。'+(takes.length?'録音は保持しています。分析で対応を確認してください。':''))
      return true
    })
  }catch{message('取り込み画面を開けません。接続とブラウザを確認してください。')}
}
$('scan').onclick=()=>startImport(true)
$('xml').onclick=()=>startImport(false)
