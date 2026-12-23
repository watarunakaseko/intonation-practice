import {createRoom,readRoom,requestLink,answerLink,smallestGroup,validStart} from './class-link.mjs?v=200';
import {defaults,groups,plan,progress} from './class-music.mjs?v=200';
import {createQrCamera} from './qr-camera.mjs?v=200';

const label={waiting:'マイク許可待ち',denied:'マイク使用拒否・制限',missing:'マイクが見つかりません',busy:'マイク使用中など・入力不可',
  voice:'声部未選択',group:'グループ未選択',clock:'同期処理中',ready:'録音準備完了',cue:'合図・録音準備中',live:'録音中',saving:'録音を確認中',
  done:'録音完了',held:'振り返り待機中',review:'振り返り可能',lost:'通信切断',retry:'再接続中',fail:'録音処理失敗',full:'保存・整理が必要',
  connecting:'接続中',connected:'接続完了',paused:'参加を一時停止中',late:'次の録音から参加'};
const voices={written:'女声',lower:'男声',instrument:'楽器'};
const colors=['#15578a','#9c411f','#12614f','#6f4298','#884065','#415619','#294091','#75521d','#056373','#4d4670'];
const maxSeconds=180, capacity=100*1024*1024;
const now=()=>performance.now();
function summary(items){
 const counts=new Map();
 for(const item of items)counts.set(item,(counts.get(item)||0)+1);
 return [...counts].map(([k,n])=>k+' '+n+'台').join('　');
}
function check(test,message){if(!test)throw Error(message)}
function choices(select,entries,value){
 select.replaceChildren(...entries.map(([v,l])=>new Option(l,v)));
 select.value=String(value);
}
function projection(container){
 let lastImage,details;
 container.innerHTML='<strong></strong><div class="staff"><img alt="演奏範囲の楽譜"><i></i></div><p></p>';
 const [info,staff,status]=container.children,[image,cursor]=staff.children;
 return (p,t)=>{
  if(!p)return;
  if(details!==p){details=p;info.textContent=p.info}
  const playing=t!=null,elapsed=playing?t-p.span:0;
  const event=p.list.find(e=>e.start+e.dur>elapsed);
  const note=event?.n||p.list.at(-1)?.n;
  const sys=p.layout.systems.find(s=>s.notes.some(n=>n.id===note?.id));
  const position=sys?.notes.find(n=>n.id===note?.id);
  if(sys&&lastImage!==sys.image){lastImage=sys.image;image.src=new URL(sys.image,location.href).href}
  cursor.hidden=!position||!event||elapsed<0||!playing;
  if(!cursor.hidden)cursor.style.left=position.x/sys.width*100+'%';
  const text=playing?(elapsed<0?progress(p,t):event?event.measure+' 小節　'+progress(p,t):'楽譜の終わり　'+progress(p,t)):'開始を待っています';
  if(status.textContent!==text)status.textContent=text;
 };
}
export async function openClass(prepareAudio,fragment,lifetime){
 check(window.isSecureContext&&window.RTCPeerConnection&&crypto.subtle,'HTTPSとWebRTCに対応したブラウザが必要です。');
 const host=fragment===''||fragment==='#classroom=teacher';
 // Both the button and the teacher bookmark must pass this check before
 // creating a session, constructing controls or touching existing playback.
 if(host){
  const {confirmTeacher}=await import('./teacher-access.mjs'+new URL(import.meta.url).search);
  if(!await confirmTeacher(lifetime.signal))return;
 }
 const room=host?await createRoom():await readRoom(fragment);
 const audio=prepareAudio();
 const dialog=document.createElement('dialog');
 dialog.id='classroom';dialog.setAttribute('aria-label','一斉録音');
 dialog.innerHTML=`<header><div><small>ULTRA TUNE　/　授業・楽曲　試験運用</small><h2>一斉録音　<span id="crRole"></span></h2></div><button id="leave">閉じる</button></header>
 <div id="notice" role="status"></div>
 <div id="loading">楽譜を準備しています…</div>
 <form id="settings" hidden>
  <h3>1　授業設定</h3>
  <fieldset><legend>演奏と合図</legend>
   <label>楽曲<select name="song"></select></label>
   <label>演奏<select name="singing"><option value="true">歌唱</option><option value="false">楽器（記譜音）</option></select></label>
   <label>開始小節<select name="from"></select></label><label>終了小節<select name="to"></select></label>
   <label><span id="meter"></span> テンポ<input type="number" name="tempo" min="40" max="240" required></label>
   <label>A（Hz）<input type="number" name="ref" min="438" max="446" required></label>
   <label>基準音<select name="reference"><option value="false">なし</option><option value="true">あり（A）</option></select></label>
   <label>開始音<select name="start"><option value="none">なし</option><option value="written">女声（記譜音）</option><option value="lower">男声（1オクターブ下）</option><option value="both">両方を同時に</option></select></label>
   <label>予備拍<select name="rounds"></select></label>
   <label>判定<select name="accuracy"><option value="classroom">授業用 ±25 cent</option><option value="precise">精密 ±5 cent</option></select></label>
   <label>判定対象<select name="filter"><option value="100">±100 cent</option><option value="50">±50 cent</option><option value="0">制限なし</option></select></label>
  </fieldset>
  <fieldset><legend>授業の進め方</legend>
   <label>グループ<select name="grouping"><option value="none">なし</option><option value="auto">自動振り分け</option><option value="manual">グループ指定</option></select></label>
   <label>グループ数<input name="size" type="number" min="2" max="10" required></label>
   <label>振り返り<select name="hold"><option value="false">録音後すぐ</option><option value="true">教員の合図で開始</option></select></label>
   <label>楽譜提示<select name="screen"><option value="none">提示なし</option><option value="same">同一画面</option><option value="window">別ウィンドウ</option><option value="display">別端末</option></select></label>
   <label>教室全体の録音<select name="record"><option value="false">録音しない</option><option value="true">教員のマイクで録音</option></select></label>
  </fieldset>
  <p>音の合図は教員のみ。録音は各端末内で最長3分。教室を録音する場合は、周囲に説明し同意を得てください。</p>
  <div class="actions"><button class="primary" id="apply">参加状況へ</button><button type="button" id="reset">初期設定に戻す</button><button type="button" id="back" hidden>変更せず戻る</button></div>
 </form>
 <section id="welcome" hidden>
  <h3>先生の授業に参加する</h3><p>先生が録音を始めたり、終わらせたりします。録音と音程の結果はこの端末にだけ残ります。先生にはグループ・声部・準備状況などが伝わります。</p>
  <p>接続後にマイクを許可します。待機中もマイクはオンです。いつでも自分で止められます。先生のQR・URLか確かめてください。</p>
  <div class="actions"><button id="join" class="primary">参加とマイクの使用に同意して進む</button><button id="project">楽譜提示用として接続</button></div>
 </section>
 <main id="desk" hidden>
  <strong id="piece"></strong>
  <div id="hostPanel" hidden>
   <h3 id="phase"></h3><div id="totals" aria-live="polite"></div>
   <div id="breakdown"></div><details><summary>端末の状況・グループ修正</summary><div id="roster"></div><button id="shuffle">自動で再振り分け</button></details>
   <div class="actions"><button id="operate" class="primary">授業を始める</button><button id="invite">参加QR・途中参加</button><button id="copyUrl">URLをコピー</button><button id="edit">設定変更</button><button id="pop">提示画面を開く</button></div>
   <div id="control" hidden><div class="actions" id="targets"></div>
    <div id="counter"></div><div class="actions"><button id="start" class="primary">録音開始</button><button id="stop" class="danger">録音終了</button><button id="cancel">中止</button></div>
    <div class="actions"><button id="release">振り返り開始</button><button id="mute">再生を停止・制限</button><button id="unmute">再生制限を解除</button></div>
   </div>
  </div>
  <div id="studentPanel" hidden>
   <div id="badge"></div>
   <div class="actions"><label>グループ<select id="myGroup"></select></label><label>歌う音域<select id="myVoice"><option value="">選んでください</option><option value="lower">男声</option><option value="written">女声</option></select></label></div>
   <h3 id="instruction"></h3>
  </div>
  <div id="elapsed" role="status"></div>
  <div class="actions"><button id="mic">マイクを許可して準備</button><button id="pause">マイクを止める</button><button id="retry">再接続する</button></div>
  <div id="score" class="classScore" hidden></div>
 </main>
 <section id="pair" hidden>
  <button id="dismiss" class="right">閉じる</button><h3 id="step"></h3><p id="how"></p>
  <div id="qr"></div><textarea readonly rows="1" aria-label="表示中のコード" id="out"></textarea><button id="copyCode">コードをコピー</button>
  <div id="incoming"><div class="actions"><button id="scan">カメラで読み取る</button><button id="scanEnd" hidden>カメラを閉じる</button></div>
   <video hidden muted playsinline></video><p id="cameraStatus"></p>
   <details><summary>コードを貼り付けて接続</summary><textarea id="in" aria-label="相手のコード" maxlength="14000"></textarea><button id="accept">コードを適用</button></details></div>
  <button id="nextPeer">次の端末へ</button>
  <p>端末同士が直接通信できる校内LAN等で使用します。各端末と初回に1往復。接続情報は授業外に共有しないでください。接続できない場合は管理者に確認してください。</p>
 </section>
 <section id="history" hidden>
  <h3>自分の録音　<span id="nTakes"></span></h3><p id="limit"></p>
  <div id="compare"></div><button id="silence">再生停止</button>
 </section>
 <p id="safety">授業は最長4時間。録音は端末内のみ。閉じる・再読み込みで消えます。残したい録音は先に保存してください。</p>`;
 const $=id=>dialog.querySelector('#'+id), show=(id,on)=>$(id).hidden=!on;
 const set=(id,text)=>{if($(id).textContent!==text)$(id).textContent=text};
 const notify=text=>set('notice',text);
 const action=(id,fn)=>$(id).onclick=async()=>{try{await fn()}catch(e){notify(e.message)}};
 const signal=lifetime.signal;
 document.body.append(dialog);dialog.showModal();
 // The native close event is queued for a later frame. Release the session
 // immediately so a following teacher URL can start a fresh check.
 const closed=new Promise(resolve=>lifetime.signal.addEventListener('abort',()=>resolve(),{once:true}));
 function dispose(){
  dialog.close();dialog.remove();lifetime.abort();
 }
 dialog.onclose=()=>{if(dialog.isConnected)dispose()};
 let pieces;
 try{pieces=await audio.pieces()}catch(e){dispose();throw e}
 show('loading',false);
 const peers=new Set(),used=new Set(),takes=[],form=$('settings'),field=name=>form.elements.namedItem(name);
 let c,p,rev=0,role=host?'teacher':'student',stage='setup',selected=[],me,pairing,seq=0,peerNo=0,lastId=0,rounds=0;
 let stream,micState='waiting',voice='',group='',locked=false,active,ended=false,busy=false,muted=false;
 let finishing=null,saving=false,attempts=0,result='',micGeneration=0,popup,projector,lastRoster='',statusSent='',lastReport=0;
 const student=()=>role==='student', display=()=>role==='display';
 const projectionHere=projection($('score'));
 const enabled=()=>!ended&&stage!=='setup'&&!active&&!saving;
 const students=()=>[...peers].filter(x=>x.role==='student');
 const fresh=x=>x?.open&&now()-x.last<2000;
 const chosen=x=>selected.includes(x.group)||(!x.group&&selected.length===groups(c).length);
 const prepared=x=>fresh(x)&&x.ready&&x.rev===rev;
 const targets=()=>students().filter(chosen);
 const streamOK=()=>stream?.getAudioTracks().some(t=>t.readyState==='live'&&!t.muted);
 const space=()=>takes.reduce((n,t)=>n+t.pcm.byteLength,0)+(maxSeconds+20)*4*audio.rate()<=capacity;
 const localReady=()=>!saving&&streamOK()&&audio.running()&&space()&&!document.hidden;
 function micStop(state='paused'){
  micGeneration++;stream?.getTracks().forEach(t=>t.stop());stream=null;micState=state;
 }
 async function microphone(){
  micStop('waiting');const current=micGeneration;
  try{
   await audio.resume();
   if(current!==micGeneration)return;
   const s=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
   if(current!==micGeneration||ended||document.hidden){s.getTracks().forEach(t=>t.stop());return}
   stream=s;micState='ready';
   for(const track of stream.getTracks())track.onended=()=>{if(stream===s)interrupt('マイクが停止しました。','busy')};
   notify('マイクを準備しました。録音中は画面を開いたままにしてください。');
  }catch(e){
   if(current!==micGeneration)return;
   micState=({NotAllowedError:'denied',NotFoundError:'missing',NotReadableError:'busy'})[e.name]||'busy';
   notify(label[micState]+'。ブラウザの権限と他のアプリを確認し、マイクをもう一度許可してください。');
  }
  paint();
 }
 function state(){
  if(saving)return 'saving';
  if(active)return active.live?'live':'cue';
  if(!fresh(me))return me?.open?'retry':'lost';
  if(result==='fail')return 'fail';
  if(micState!=='ready')return micState;
  if(!streamOK()||!audio.running())return 'busy';
  if(!space())return 'full';
  if(!group)return 'group';
  if(c.singing&&!voice)return 'voice';
  if(!me.clock.accurate(now()))return 'clock';
  return result||'ready';
 }
 function report(){
  if(host||!me?.open||!c)return;
  const s=display()?'connected':state();
  const ready=['ready','done','held','review'].includes(s)&&!document.hidden;
  const msg={type:'status',rev,state:s,voice,ready,id:lastId,group};
  const serial=JSON.stringify(msg);
  if(statusSent!==serial||now()-lastReport>1000){me.send(msg);lastReport=now();statusSent=serial}
 }
 function configure(x){
  if(!x.open)return;
  // A display never receives the roster, teacher controls or review settings.
  const settings=x.role==='display'?{...defaults(pieces[0]),song:c.song,from:c.from,to:c.to,tempo:c.tempo,ref:c.ref,reference:c.reference,start:c.start,rounds:c.rounds}:c;
  x.send({type:'config',rev,settings,group:x.group,locked:stage==='run'&&!!x.group});
 }
 function assign(x){
  x.group=c.grouping==='none'?'全体':c.grouping==='auto'?smallestGroup(groups(c),students().filter(q=>q!==x&&q.open)):'';
 }
 function updateGroup(x,g){
  x.group=g;x.ready=false;configure(x);
 }
 function onHostMessage(x,m){
  if(x.open&&m.type==='hello'){configure(x);return}
  if(!x.open||x.role!=='student'||m.rev!==rev)return;
  if(m.type==='group'&&c.grouping==='manual'&&groups(c).includes(m.group)&&
     (stage==='attendance'||!x.group&&!active?.members.has(x)))updateGroup(x,m.group);
  if(m.type!=='status'||!Object.hasOwn(label,m.state)||!['','lower','written'].includes(m.voice))return;
  x.state=m.state;x.voice=m.voice;x.rev=m.rev;x.ack=m.id;
  if(m.id===lastRound&&['done','held','review'].includes(m.state))x.completed=m.id;
  x.ready=m.ready===true&&m.group===x.group&&!!x.group&&(!c.singing||!!m.voice)&&['ready','done','held','review'].includes(m.state);
 }
 function onClientMessage(x,m){
  if(x!==me||ended)return;
  if(m.type==='end')return end();
  if(m.type==='config'&&!active&&Number.isSafeInteger(m.rev)&&m.rev>=rev){
   try{
    const next=plan(pieces,m.settings,audio);
    check(!m.group||groups(m.settings).includes(m.group),'グループの設定が不正です。');
    rev=m.rev;p=next;c=m.settings;group=m.group||'';locked=!!m.locked;
    if(!c.singing)voice='';
    stage='run';pairOff();show('welcome',false);show('desk',true);
    set('piece',p.info);show('score',display());if(display())show('piece',false);
    choices($('myGroup'),[['','選んでください'],...groups(c).map(g=>[g,g])],group);
    $('myVoice').value=voice;statusSent='';paint();
   }catch{notify('楽曲・設定を読み込めません。端末を更新してください。')}
   return;
  }
  if(!c||m.rev!==rev)return;
  if(m.type==='start'&&!active&&Number.isSafeInteger(m.id)&&m.id>lastId){
   const valid=validStart(m,lastId,x.clock,now());lastId=m.id;
   if(!valid||!fresh(me)||student()&&(!localReady()||result==='fail'||!group||c.singing&&!voice||m.group!==group||m.voice!==voice)){
    result='fail';notify('開始に間に合いませんでした。次回から参加してください。');report();return;
   }
   begin(m.id,m.at-x.clock.offset);
  }
  if(m.type==='stop'&&active&&active.id===m.id&&!active.stopping&&Number.isFinite(m.at))finish(!!m.abort,m.at-x.clock.offset);
  if(m.type==='review'&&student()){
   if(m.action==='release'){
    if(finishing)finishing.released=true;
    for(const take of takes)take.held=false;
    if(result==='held')result='review';
   }
   if(m.action==='mute'){muted=true;audio.silence()}
   if(m.action==='unmute')muted=false;
   historyUI();paint();
  }
 }
 const hostCallbacks={
  open(x){
   if(ended)return x.close();
   x.number=++peerNo;x.state='connected';x.voice='';x.group='';
   if(x.role==='student')assign(x);
   configure(x);
   if(x===pairing){pairOff();notify(x.role==='display'?'楽譜提示端末が接続しました。':'参加しました。次の端末は「参加QR・途中参加」から。')}
   paint();
  },
  message:onHostMessage,
  close(x,reason){
   peers.delete(x);
   if(ended)return;
   if(pairing===x){pairing=null;invite()}
   if(reason)notify((x.role==='display'?'提示端末':x.number?'端末 '+x.number:'参加端末')+'：'+reason+'。再接続にはもう一度コードを交換してください。');
   paint();
  }
 };
 const clientCallbacks={
  open(x){if(x===me){x.send({type:'hello'});notify('接続完了。先生の設定を受信中です。');pairOff()}},
  message:onClientMessage,
  close(x,reason){
   if(x!==me||ended)return;
   interrupt('先生との接続が切れました。','paused');
   pairOff();show('desk',true);show('welcome',false);
   notify((reason||'通信切断')+'。先生に確認し、同じ授業なら再接続してください。前の録音はこの画面に残ります。');paint();
  }
 };
 const video=dialog.querySelector('video');
 const camera=createQrCamera(video,{
  onRead:async code=>()=>applyCode(code),onStatus:msg=>set('cameraStatus',msg),
  onStop:msg=>{video.hidden=true;show('scanEnd',false);show('scan',true);set('cameraStatus',msg)}
 });
 function pairOff(){camera.stop();show('pair',false);pairing=null}
 async function showPair(title,how,code,incoming){
  camera.stop();set('step',title);set('how',how);show('pair',true);
  show('incoming',incoming);show('nextPeer',host&&!incoming);$('in').value='';$('out').value=code;
  $('qr').replaceChildren();set('cameraStatus','');$('pair').scrollIntoView({block:'start'});
  try{
   const image=await audio.qr(code,true);
   if($('out').value===code)$('qr').replaceChildren(image);
  }catch{set('how',how+'　QRを作成できない場合はコードをコピーしてください。')}
 }
 function invite(){
  if(!host||ended)return;
  return showPair('全員共通の参加QR','① 全員が開く　② 参加端末の接続QRを教員が読み取る　③ 応答QRを参加端末で読み取る',room.url,true);
 }
 async function join(type){
  check(!busy&&!me?.open&&!ended,'接続中です。');
  busy=true;
  try{
   if(navigator.locks&&!me&&!lockHeld){
    const acquired=await new Promise((resolve,reject)=>navigator.locks.request('ut-room-'+room.id,{ifAvailable:true},lock=>{
     resolve(!!lock);if(lock)return closed;
    }).catch(reject));
    check(acquired,'この授業に別タブで参加中です。そちらを使ってください。');
    lockHeld=true;
   }
   me?.close();role=type;set('crRole',display()?'楽譜提示':'参加');
   const next=await requestLink(room,type,clientCallbacks);
   if(ended)return next.close();
   me=next;show('welcome',false);show('desk',false);
   await showPair('接続QRを先生に見せます','先生が読み取ったら、先生の応答QRをこの画面のカメラで読み取ってください。',me.code,true);
  }catch(e){
   throw Error(e.message+' 直接通信できる回線・ブラウザか管理者に確認してください。');
  }finally{busy=false}
 }
 let lockHeld=false;
 async function applyCode(value){
  if(busy||ended)return;
  busy=true;
  try{
   const code=value.trim();
   if(host){
    const x=await answerLink(room,code,(role,key)=>{
     check(!used.has(key),'使用済みです。新しい接続QRを作成してください。');
     check(role==='student'?students().length<40:c.screen==='display'&&![...peers].some(y=>y.role==='display'),
       '参加上限、または楽譜提示の設定を確認してください。');
     used.add(key);
    },hostCallbacks);
    if(ended)return x.close();
    peers.add(x);pairing=x;
    await showPair('応答QR','本人の端末で読み取ってください。別の端末では使えません。',x.code,false);
   }else{
    await me.accept(code);pairOff();notify('通信を確立しています…（最大30秒）');
   }
  }catch(e){set('cameraStatus',e.message||'新しいコードを交換してください。')}
  finally{busy=false;paint()}
 }
 async function copy(value){
  try{await navigator.clipboard.writeText(value);notify('コピーしました。');set('cameraStatus','コピーしました。')}
  catch{if($('pair').hidden||$('out').value!==value)await invite();$('out').focus();$('out').select();notify('選択した文字をコピーしてください。')}
 }
 action('accept',()=>applyCode($('in').value));
 action('join',()=>join('student'));action('project',()=>join('display'));action('retry',()=>join(role));
 action('invite',invite);action('nextPeer',invite);action('copyUrl',()=>copy(room.url));action('copyCode',()=>copy($('out').value));
 action('scan',()=>{video.hidden=false;show('scanEnd',true);show('scan',false);camera.start()});
 action('scanEnd',()=>camera.stop());
 action('dismiss',()=>{pairOff();if(!host){me?.close();show('welcome',true);show('desk',false)}});
 function settings(config){
  stage='setup';pairOff();show('settings',true);show('desk',false);show('back',!!c);
  choices(field('song'),pieces.map(q=>[q.id,q.data.title]),config.song);
  const item=pieces.find(q=>q.id===config.song),measures=item.data.measures.map((m,i)=>[i,m.number]);
  for(const key of ['from','to'])choices(field(key),measures,config[key]);
  for(const [name,v] of Object.entries(config))if(field(name))field(name).value=String(v);
  field('size').disabled=config.grouping==='none';
  meter(item,config.rounds);
 }
 function meter(item,rounds){
  const m=item.data.measures[+field('from').value],n=audio.count(m.beats,m.beatType).count;
  set('meter',m.beats+'/'+m.beatType+'　'+(item.data.tempoUnit==='eighth'?'♪':'♩'));
  choices(field('rounds'),[[0,'なし'],[1,n+'拍'],[2,n*2+'拍']],rounds);
 }
 function values(){
  const config=defaults(pieces[0]);
  for(const [key,v] of Object.entries(config)){
   const raw=field(key).value;
   config[key]=typeof v==='number'?Number(raw):typeof v==='boolean'?raw==='true':raw;
  }
  return config;
 }
 field('song').onchange=()=>{
  const next=defaults(pieces.find(q=>q.id===field('song').value));
  settings({...values(),from:0,to:next.to,tempo:next.tempo});
 };
 field('grouping').onchange=()=>field('size').disabled=field('grouping').value==='none';
 field('from').onchange=()=>meter(pieces.find(q=>q.id===field('song').value),Number(field('rounds').value));
 function openWindow(){
  popup=window.open('','_blank','popup,width=1100,height=650');
  if(!popup){notify('別ウィンドウを開けません。ポップアップの許可を確認してください。');return}
  const doc=popup.document;
  doc.title='ULTRA TUNE　楽譜提示';
  const link=doc.createElement('link');link.rel='stylesheet';link.href=new URL('learning/classroom.css?v=201',location.href);doc.head.append(link);
  doc.body.className='classScreen';const div=doc.createElement('div');div.className='classScore';doc.body.append(div);
  projector=projection(div);
 }
 function desk(){
  show('settings',false);show('desk',true);show('hostPanel',true);set('piece',p.info+'　予備拍 '+p.count+'拍'+(c.record?'　教室録音あり':''));
  show('score',c.screen==='same');show('pop',c.screen==='window');
  show('shuffle',c.grouping==='auto');
  show('control',stage==='run');show('operate',stage==='attendance');
  set('phase',stage==='run'?'3　授業中':'2　参加状況');
  const list=groups(c);
  $('targets').replaceChildren('対象　');
  for(const name of list.length===1?list:['全体',...list]){
   const b=document.createElement('button');b.textContent=name;
   b.onclick=()=>{
    if(!enabled())return;
    if(name==='全体')selected=list;
    else if(selected.length===list.length)selected=[name];
    else if(selected.includes(name))selected=selected.filter(g=>g!==name);
    else selected.push(name);
    paint();
   };
   $('targets').append(b);
  }
  paint();
 }
 form.onsubmit=e=>{
  e.preventDefault();
  try{
   const next=values(),timeline=plan(pieces,next,audio);
   const first=!c,reassign=first||next.grouping!==c.grouping||next.size!==c.size;
   if(!first&&reassign&&students().length&&!confirm('グループを設定し直しますか？'))return;
   if(next.screen==='window'&&(!popup||popup.closed))openWindow();
   if(next.screen!=='window'){popup?.close();popup=null}
   c=next;p=timeline;rev++;stage='attendance';lastRoster='';
   if(reassign){selected=groups(c);for(const x of students())x.group=''}
   for(const x of peers){
    if(reassign&&x.role==='student')assign(x);
    if(x.role==='display'&&c.screen!=='display'){x.send({type:'end'});x.close();continue}
    x.ready=false;configure(x);
   }
   try{localStorage.setItem('ut-class-settings-v1',JSON.stringify(c))}catch{}
   if(!c.record)micStop();
   if(c.record&&!streamOK())microphone();
   desk();if(first)invite();
  }catch(err){notify(err.message)}
 };
 action('pop',openWindow);
 action('reset',()=>settings(defaults(pieces[0])));
 action('back',()=>{stage=beforeEdit;desk()});
 let beforeEdit;
 action('edit',()=>{if(enabled()){beforeEdit=stage;settings(c)}});
 action('operate',()=>{stage='run';pairOff();for(const x of peers)configure(x);desk()});
 action('shuffle',()=>{
  if(!enabled()||!confirm('今いる人を振り分け直しますか？'))return;
  for(const x of students())x.group='';
  for(const x of students()){assign(x);updateGroup(x,x.group)}
 });
 $('myGroup').onchange=e=>{if(!locked&&!active&&e.target.value)me.send({type:'group',rev,group:e.target.value})};
 $('myVoice').onchange=e=>{if(!active){voice=e.target.value;paint()}};
 action('mic',async()=>{result='';await microphone()});
 action('pause',()=>interrupt('マイクを停止しました。再び参加するときはマイクを許可してください。'));
 for(const id of ['release','mute','unmute'])action(id,()=>{
  if(ended||stage!=='run')return;
  for(const x of targets())x.send({type:'review',rev,action:id});
  notify(selected.join('・')+' に「'+$(id).textContent+'」を送りました。');
 });
 function interrupt(message,reason='paused'){
  micStop(reason);audio.silence();
  if(active&&!active.stopping){
   if(!host||document.hidden)finish(true);
   else{active.cap?.cancel();active.skip=true}
  }
  notify(message);paint();
 }
 async function start(){
  if(!enabled()||stage!=='run'||busy)return;
  busy=true;
  try{
   await audio.resume();
   if(!enabled()||stage!=='run')return;
   check(audio.running()&&(!c.record||localReady()),'教員のマイクと保存可能な容量を確認してください。');
   const all=targets(),members=all.filter(prepared);
   check(members.length,'対象に準備完了の端末がありません。');
   const excluded=all.filter(x=>!prepared(x));
   if(excluded.length&&!confirm(summary(excluded.map(x=>label[x.state]||'準備中'))+'。準備完了の '+members.length+'台のみで開始しますか？'))return;
   const at=now()+2000,id=++seq;
   pairOff();notify('');
   begin(id,at,new Set(members));
   for(const x of peers)if(members.includes(x)||x.role==='display'){
    x.ready=false;x.send({type:'start',rev,id,at,group:x.group,voice:x.voice});
   }
  }finally{busy=false}
 }
 function begin(id,at,members){
  audio.closeReview();
  const a=active={id,at,start:at+p.span*1000,members,live:false,mode:voice||'written',previous:result,stopping:false};
  if(host){
   try{audio.schedule(p,c,at)}catch{active=null;audio.quiet();throw Error('合図を再生できません。音声を確認してください。')}
  }
  if(!host||!$('score').hidden)$('desk').scrollIntoView({block:'start'});
  else $('control').scrollIntoView({block:'center'});
  show('history',false);paint();
  if(display()||host&&!c.record)return;
  prepare(a);
 }
 async function prepare(a){
  try{
   const cap=await audio.capture(stream,a.start);
   if(active!==a||a.stopping||a.skip){cap.cancel();return}
   if(now()>=a.start){cap.cancel();throw Error('マイクの準備が間に合いませんでした。')}
   a.cap=cap;
  }catch{
   if(active!==a)return;
   if(host){a.skip=true;notify('教室録音の準備失敗。参加端末の録音は続けます。')}
   else{result='fail';active=null;micStop();notify('録音準備失敗。マイクを準備し直してください。');paint()}
  }
 }
 async function finish(abort,stopAt=now()){
  const a=active;
  if(!a||a.stopping)return;
  a.stopping=true;audio.quiet();
  const duration=Math.min(maxSeconds,(Math.min(stopAt,now())-a.start)/1000);
  if(host){
   for(const x of peers)if(a.members.has(x)||x.role==='display')x.send({type:'stop',rev,id:a.id,at:stopAt,abort});
   if(!abort){rounds++;lastMembers=a.members;lastRound=a.id}
  }
  active=null;
  if(abort||a.skip||display()||host&&!c.record){
   a.cap?.cancel();result=a.previous;
   if(abort)notify('今回の録音を中止しました。');
  }else{
   finishing=a;saving=true;paint();
   try{
    const take=await audio.finish(a.cap,duration,c,p,a.mode,host);
    if(signal.aborted)return;
    take.number=++attempts;take.held=!host&&c.hold&&!ended&&!a.released;
    takes.push(take);result=take.held?'held':'done';
    notify(take.coverage<.99?'録音の一部が欠けています。':'');
   }catch{result='fail';notify('録音処理失敗。以前の録音は残っています。マイクを確認してください。')}
   finally{finishing=null;saving=false}
  }
  historyUI();paint();
 }
 let lastMembers=new Set(),lastRound=0;
 action('start',start);action('stop',()=>finish(false));action('cancel',()=>finish(true));
 action('silence',audio.silence);
 const canPlay=()=>!muted&&!active&&!saving;
 function historyUI(){
  const area=$('compare');
  show('history',takes.length>0&&!active);set('nTakes',attempts+'回成功');
  set('limit',(!space()?'次の録音には保存後に不要な履歴を削除してください。':'')+'端末内で一時保管（音声100 MiB枠）。必要な録音は閉じる前に保存。'+(muted?' 先生が音声を止めています。':''));
  const old=[...area.querySelectorAll('select')].map(el=>Number(el.value));
  const available=takes.filter(t=>!t.held);
  area.replaceChildren();
  if(!available.length){area.textContent='録音が完了しました。先生の指示を待ってください。';return}
  const options=available.map(t=>[t.number,t.number+'回目　'+t.title+'　'+(host?'教室':voices[t.mode])+'　'+Math.round(t.duration)+'秒']);
  const changed=area.dataset.latest!==String(available.at(-1).number);
  area.dataset.latest=String(available.at(-1).number);
  for(let i=0;i<Math.min(2,available.length);i++){
   const row=document.createElement('div');row.className='actions';
   const select=document.createElement('select');
   select.setAttribute('aria-label',i?'比較 B':'比較 A');
   choices(select,options,!changed&&available.some(t=>t.number===old[i])?old[i]:available.at(i||available.length===1?-1:-2).number);
   select.onchange=audio.silence;
   row.append(i?'B':'A',select);
   const selectedTake=()=>available.find(t=>t.number===Number(select.value));
   function button(title,fn,disabled=false){
    const b=document.createElement('button');b.textContent=title;b.disabled=disabled;
    b.onclick=()=>{if(!active)fn(selectedTake())};row.append(b);
   }
   button('再生',t=>{if(canPlay())audio.listen(t)},muted);
   if(!host)button('音程グラフ・詳細',t=>audio.open(t,canPlay,t.number+'回目 '+voices[t.mode],$('badge').textContent,$('badge').style.background));
   button('WAV保存',audio.save);
   button('削除',t=>{
    if(!confirm(t.number+'回目の録音と分析を削除しますか？'))return;
    audio.silence();takes.splice(takes.indexOf(t),1);historyUI();paint();
   });
   area.append(row);
  }
 }
 function attendance(){
  const entries=students(),connected=entries.filter(fresh),ready=connected.filter(prepared);
  const status=x=>!x.open?'connecting':!fresh(x)?'retry':x.state;
  const details=summary(entries.map(x=>label[status(x)]));
  set('totals','参加中 '+connected.length+'台　録音準備完了 '+ready.length+'台'+([...peers].some(x=>x.role==='display'&&fresh(x))?'　提示中':''));
  set('breakdown',[details,summary(connected.map(x=>x.group||'未選択')),c.singing?summary(connected.map(x=>voices[x.voice]||'声部未選択')):''].filter(Boolean).join(' ／ '));
  const key=JSON.stringify([!!active,rev,entries.map(x=>[x.number,x.group,x.voice,status(x)])]);
  if(key!==lastRoster){
   lastRoster=key;
   $('roster').replaceChildren(...entries.map(x=>{
    const row=document.createElement('div');row.className='actions';
    row.append('端末 '+(x.number||'—')+'　'+label[status(x)]+' '+(voices[x.voice]||''));
    if(c.grouping!=='none'&&x.open){
     const select=document.createElement('select');select.setAttribute('aria-label','端末 '+x.number+' のグループ');
     choices(select,[['','未選択'],...groups(c).map(g=>[g,g])],x.group);
     select.disabled=!!active;select.onchange=()=>{if(enabled())updateGroup(x,select.value)};row.append(select);
    }
    const drop=document.createElement('button');drop.textContent='切断';drop.disabled=!!active;
    drop.onclick=()=>{if(enabled()&&confirm('この端末を切断しますか？')){x.send({type:'end'});x.close()}};
    row.append(drop);return row;
   }));
  }
  const all=targets(),n=all.filter(prepared).length;
  for(const b of $('targets').children){
   b.disabled=!!active;
   b.setAttribute('aria-pressed',String(b.textContent==='全体'?selected.length===groups(c).length:selected.includes(b.textContent)));
  }
  set('start','録音開始　'+n+' / '+all.length+'台');
  $('start').disabled=!n||saving||!!(c.record&&!localReady());
  for(const id of ['shuffle','edit'])$(id).disabled=!enabled();
  show('start',!active);show('stop',!!active);show('cancel',!!active);
  $('stop').disabled=!active||now()<active.start+150;
  const live=active?[...active.members].filter(x=>x.ack===active.id&&x.state==='live'&&fresh(x)).length:0;
  const done=[...lastMembers].filter(x=>x.completed===lastRound).length;
  set('counter','終了 '+rounds+'回　'+(active?'開始指示 '+active.members.size+'台 ／ 録音中を確認 '+live+'台':
   lastRound?'前回の終了指示 '+lastMembers.size+'台 ／ 完了応答 '+done+'台':'対象を選んでください'));
 }
 function paint(){
  if(signal.aborted||ended)return;
  const live=!!active,connected=host||me?.open;
  show('retry',!host&&!!me&&!me.open);
  if(!c){show('mic',false);show('pause',false);return}
  const useMic=student()||host&&c.record;
  show('mic',useMic&&connected&&!live&&(!streamOK()||!audio.running()||result==='fail'));
  show('pause',useMic&&!!stream);
  set('pause',live?'自分の録音・マイクを止める':'マイクを止める');
  show('studentPanel',student());
  show('elapsed',live);
  if(host)attendance();
  if(student()){
   const text=voices[voice]||'';
   const name=group==='全体'?'':group;
   set('badge',name&&text?name+'（'+text+'）':name||text||(c.singing?'歌う音域を選ぼう':'楽器'));
   $('badge').style.background=colors[Math.max(0,group.charCodeAt(0)-65)]||colors[0];
   $('myGroup').parentElement.hidden=c.grouping!=='manual';
   $('myGroup').disabled=locked||live;
   $('myVoice').parentElement.hidden=!c.singing;$('myVoice').disabled=live;
   const guide={ready:'準備完了。先生の合図を待ってください。',held:'録音が完了しました。先生の指示を待ってください。',review:'振り返りができます。',
    waiting:'マイクを許可して準備しよう',group:'グループを選ぼう',voice:'歌う音域を選ぼう',done:'録音が完了しました。自分の演奏を聴いてみよう。',full:'録音を保存して、不要な履歴を削除してください。'};
   set('instruction',guide[state()]||label[state()]);
   if(state()==='clock'&&me.clock.samples.length>=8)set('instruction','時計差が安定しません。画面を開いたまま回線を確認してください。');
  }
  report();
 }
 function tick(){
  if(ended)return;
  if(Date.now()>=room.end){end();return}
  if(!host&&me?.open&&!fresh(me)&&(stream||active))interrupt('通信が不安定なため、マイクを止めました。');
  if(!c)return;
  if(stream&&!streamOK())interrupt('マイク入力が中断しました。マイクを確認してください。','busy');
  const a=active,time=now(),t=a?(time-a.at)/1000:null;
  if(a){
   const elapsed=time-a.start;
   if(document.hidden||!host&&!fresh(me)||!display()&&!audio.running()){
    finish(true);micStop();notify('画面・通信・音声の中断により今回の録音を止めました。');return;
   }
   if(!a.live&&a.cap?.started())a.live=true;
   if(elapsed>1500&&a.cap&&!a.live&&!a.skip){
    if(host){a.skip=true;a.cap.cancel();notify('教室録音の入力を確認できません。')}
    else{finish(true);micStop();result='fail';notify('入力を確認できません。マイクを確認してください。');return}
   }
   if(elapsed>=maxSeconds*1000){finish(false);return}
   $('elapsed').classList.toggle('live',elapsed>=0);
   const title=display()?'演奏中':host?(a.live&&!a.skip?'● 教室録音中':'一斉録音'):a.live?'● 録音中':'録音開始を確認中';
   set('elapsed',(elapsed>=0?title+'　':'')+progress(p,t));
  }
  if(!$('score').hidden)projectionHere(p,t);
  if(popup&&!popup.closed&&projector)try{projector(p,t)}catch{projector=null}
  paint();
 }
 function end(){
  if(ended)return;
  if(active)finish(true);
  ended=true;micStop();pairOff();audio.closeReview();popup?.close();
  for(const x of peers){x.send({type:'end'});x.close()}
  me?.close();room.sign=null;
  for(const id of ['settings','desk','welcome','pair'])show(id,false);
  notify('授業が終了しました。残したい録音は閉じる前に保存してください。');
  set('leave','閉じる');muted=false;for(const t of takes)t.held=false;historyUI();
 }
 function close(){
  if(saving){notify('録音を確認しています。完了までお待ちください。');return}
  if(!ended&&(c||!host&&me)&&!confirm(host?'全員の授業を終了しますか？':'この授業から退出しますか？'))return;
  if(!ended){end();if(takes.length||c)return}
  if(takes.length&&!confirm('未保存の録音は消えます。閉じますか？'))return;
  if(!host&&location.hash===fragment)window.history.replaceState(null,'',location.pathname+location.search);
  dispose();
 }
 action('leave',close);
 dialog.oncancel=e=>{e.preventDefault();close()};
 window.addEventListener('pagehide',end,{signal});
 window.addEventListener('beforeunload',e=>{if(active||takes.length){e.preventDefault();e.returnValue=''}},{signal});
 document.addEventListener('visibilitychange',()=>{
  if(!document.hidden||ended)return;
  camera.stop();if(stream||active)interrupt('画面が隠れたためマイク・録音を停止しました。');
 },{signal});
 const timer=setInterval(tick,100);
 signal.addEventListener('abort',()=>clearInterval(timer));
 if(host){
  let config=defaults(pieces[0]);
  try{
   const saved=JSON.parse(localStorage.getItem('ut-class-settings-v1'));
   plan(pieces,saved,audio);
   for(const key in config)config[key]=saved[key];
  }catch{}
  settings(config);set('crRole','教員');set('leave','授業終了');
 }else{show('welcome',true);set('crRole','参加');set('leave','退出')}
 return closed;
}
