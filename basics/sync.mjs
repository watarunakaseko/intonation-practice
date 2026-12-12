import {createPeerSession} from '../learning/peer-session.mjs?v=group1';
import {createQrCamera} from '../learning/qr-camera.mjs';
import {forwardAnswer, readSignal, receiveAnswers, signalLink} from '../learning/sync-links.mjs';

const lead=.9, horizon=.36, dispatchAhead=.28, maxGuests=3;
const delayKey='ut-basics-output-delay';
const statusLabel={
  idle:'未接続',connecting:'接続中',approval:'接続承認待ち',preparing:'同期準備中',
  ready:'同期完了',unstable:'通信不安定',closed:'切断'
};
const clampDelay=value=>Math.max(-150,Math.min(150,Math.round(Number(value)||0)));

export function mountSync(host, adapter){
  const triggers=[...host.querySelectorAll('[data-sync-open]')];
  const stops=[...host.querySelectorAll('[data-sync-stop]')];
  const dialog=document.createElement('dialog');
  dialog.className='basics-sync';
  dialog.setAttribute('aria-label','端末間同期（試験運用）');
  dialog.innerHTML=`
    <header><h2>端末間同期（試験運用）</h2><form method="dialog"><button class="study-btn">閉じる</button></form></header>
    <p>同じネットワークでホスト1台・参加端末3台まで使えます。QR・リンク・コードは接続相手だけに共有してください。</p>
    <p class="basics-sync-state" data-sync="status" role="status">未接続</p>
    <p data-sync="devices" hidden></p>
    <p data-sync="inviteState" role="status" hidden></p>
    <div class="basics-actions">
      <button type="button" class="study-btn" data-sync="main">接続用QRを表示（メイン端末）</button>
      <button type="button" class="study-btn" data-sync="follower">同期端末として参加</button>
      <button type="button" class="study-btn" data-sync="invite" hidden>接続用QRを表示</button>
      <button type="button" class="study-btn" data-sync="scan" hidden>QRコードを読み取る</button>
      <button type="button" class="study-btn" data-sync="approve" hidden>接続を承認して音声を有効にする</button>
      <button type="button" class="study-btn" data-sync="audio" hidden>音声を有効にする</button>
      <button type="button" class="study-btn" data-sync="close" hidden>同期を解除・停止</button>
    </div>
    <section data-sync="camera" hidden>
      <p data-sync="cameraStatus" role="status"></p>
      <video data-sync="video" playsinline muted aria-label="QRコード読み取り用のカメラ"></video>
      <button type="button" class="study-btn" data-sync="cancelScan">読み取りをやめる</button>
    </section>
    <div data-sync="incoming" hidden>
      <p>メイン端末への接続リンクを受け取りました。</p>
      <button type="button" class="study-btn primary" data-sync="join">接続して音声を有効にする</button>
    </div>
    <div data-sync="handoff" hidden>
      <p data-sync="handoffText" role="status"></p>
      <button type="button" class="study-btn" data-sync="resend">応答を再送</button>
      <button type="button" class="study-btn" data-sync="returnCopy">応答をコピー</button>
      <textarea data-sync="returnField" aria-label="応答コード" rows="2" readonly hidden></textarea>
    </div>
    <section data-sync="share" hidden>
      <h3 data-sync="shareTitle"></h3>
      <div class="basics-sync-qr" data-sync="qr"></div>
      <button type="button" class="study-btn" data-sync="copyLink" disabled></button>
      <textarea data-sync="linkField" aria-label="共有リンク" rows="2" readonly hidden></textarea>
    </section>
    <button type="button" class="study-btn" data-sync="paste" hidden>応答を貼り付ける</button>
    <details data-sync="exchange" hidden>
      <summary>リンク・コードを手動で交換</summary>
      <label data-sync="inputLabel" for="basics-sync-in"></label>
      <textarea id="basics-sync-in" data-sync="input" rows="2" spellcheck="false" autocomplete="off" autocapitalize="off"></textarea>
      <button type="button" class="study-btn" data-sync="accept">コードを確定</button>
      <div data-sync="outputBox" hidden>
        <label data-sync="outputLabel" for="basics-sync-out"></label>
        <textarea id="basics-sync-out" data-sync="output" rows="2" readonly spellcheck="false"></textarea>
        <button type="button" class="study-btn" data-sync="copy">コードをコピー</button>
      </div>
    </details>
    <div class="basics-sync-timing" data-sync="timing" hidden>
      <p data-sync="clock"></p>
      <label>この端末の出力補正（ms） <input data-sync="delay" type="number" min="-150" max="150" step="1" inputmode="numeric" value="0"></label>
      <p>正の値で出力を遅らせます。Bluetoothでは機器の遅延や変動が大きい場合があります。</p>
      <button type="button" class="study-btn" data-sync="test">同期確認音を鳴らす</button>
    </div>
    <p data-sync="detail" aria-live="polite"></p>`;
  host.append(dialog);
  const get=name=>dialog.querySelector('[data-sync='+name+']');
  const members=new Set();
  let candidate, guest, role=null, stage='idle', unlocked=false, working=false, pending=null, applying=false;
  let notice='', detail='', generation=0, delay=0, readyAfter=0, deferredSnapshot=null;
  let invitation=null, returnSignal=null, linkSerial=0, stopReceiving=()=>{};
  const clockNow=()=>performance.now()/1000;
  const time=()=>role==='follower'&&guest ? guest.peer.sessionTime()/1000 : clockNow();
  const current=()=>role==='main'?candidate:guest;
  const ready=()=>role==='main'?members.size>0&&[...members].every(entry=>entry.peer.ready()):Boolean(guest?.admitted&&guest.peer.ready());
  const busy=()=>Boolean(pending||time()<readyAfter);

  const camera=createQrCamera(get('video'),{
    onStatus(message){get('camera').hidden=false;get('cameraStatus').textContent=message},
    onStop(message){
      get('camera').hidden=true;
      if(message){notice=message;get('exchange').open=true}
      paint();
    },
    async onRead(value){
      const entry=current();
      if(!entry||entry.accepted||working||entry.state!=='connecting')return null;
      const {code,id}=await readSignal(value,location.href,role==='main'?'answer':'offer');
      if(entry!==current()||entry.id&&entry.id!==id)return null;
      return ()=>accept(code);
    }
  });

  try{delay=clampDelay(localStorage.getItem(delayKey))}catch{}
  get('delay').value=delay;
  const write=(name,value)=>{const node=get(name);if(node.textContent!==value)node.textContent=value};
  function paint(){
    const main=role==='main', active=Boolean(role), entry=current(), audioReady=unlocked&&adapter.audioRunning();
    let phase=entry?.state??stage;
    if(main&&members.size)phase=ready()?'ready':([...members].some(item=>item.state==='unstable')?'unstable':'preparing');
    if(role==='follower'&&phase==='ready'&&!guest.admitted)phase='preparing';
    const state=phase==='ready'?(adapter.playing()?'再生中':busy()?'再生予約中':'同期完了'):statusLabel[phase];
    write('status',state);
    const label=active?'端末間同期 · '+state:'端末間同期（試験運用）';
    for(const node of triggers)if(node.textContent!==label)node.textContent=label;
    for(const node of stops)node.hidden=!active;
    for(const name of ['main','follower'])get(name).hidden=active||Boolean(invitation||returnSignal);
    get('incoming').hidden=!invitation||active;
    get('join').disabled=working;
    get('handoff').hidden=!returnSignal;
    const connected=main?members.size+(candidate&&candidate.state!=='connecting'?1:0):guest&&guest.state!=='connecting'?1:0;
    get('devices').hidden=!connected;
    write('devices',connected
      ?(main?`サブ端末 ${connected}台 接続済み`:'ホストに接続済み')+' ／ '+(audioReady?'この端末の音声準備完了':'この端末の音声は未有効化')
      :'');
    get('inviteState').hidden=!main||!candidate;
    write('inviteState',!candidate?'':candidate.state==='approval'?'新しい参加端末の承認待ち'
      :candidate.state==='ready'?'新しい参加端末の合流を準備中':candidate.accepted?'新しい参加端末に接続中':'新しい参加端末の応答待ち');

    get('main').disabled=get('follower').disabled=working;
    get('main').textContent=stage==='closed'?'新しい接続用QRを表示':'接続用QRを表示（ホスト）';
    get('follower').textContent=stage==='closed'?'再接続（参加端末）':'参加端末として接続';
    get('invite').hidden=!main||members.size>=maxGuests||Boolean(candidate?.accepted);
    get('invite').disabled=working;
    write('invite',!get('share').hidden&&candidate?'接続用QRを隠す':'接続用QRを表示');
    const exchanging=Boolean(entry&&entry.state==='connecting'&&!entry.accepted);
    get('scan').hidden=!exchanging||camera.active();
    get('scan').disabled=working;
    write('scan',main?'参加端末のQRコードを読み取る':'QRコードを読み取る');
    get('approve').hidden=!main||candidate?.state!=='approval';
    get('audio').hidden=!connected||audioReady;
    get('close').hidden=!active;
    get('accept').disabled=working||Boolean(entry?.accepted);
    get('paste').hidden=!main||!exchanging;
    get('paste').disabled=working;
    get('exchange').hidden=!entry||entry.state!=='connecting';
    get('timing').hidden=!active;
    get('test').hidden=!main;
    get('test').disabled=!ready()||adapter.playing()||busy();
    get('delay').disabled=adapter.playing()||busy();
    const clock=guest?.peer.clock??[...members][0]?.peer.clock??candidate?.peer.clock;
    write('clock',clock?.rtt==null?'時刻差を測定中':`往復通信 ${clock.rtt.toFixed(1)} ms ／ 時刻推定のばらつき ${clock.jitter.toFixed(1)} ms`);
    write('detail',[notice,detail].filter(Boolean).join(' '));
  }

  function clearInvitation(){
    stopReceiving();stopReceiving=()=>{};
    clearShare();get('input').value='';
  }
  function disconnect(message='接続を解除しました。'){
    if(!role)return;
    const links=[...members,candidate,guest].filter(Boolean);
    role=null;candidate=guest=null;members.clear();
    pending=null;applying=false;working=false;readyAfter=0;deferredSnapshot=null;unlocked=false;
    generation++;linkSerial++;invitation=null;
    clearInvitation();camera.stop();get('exchange').open=false;
    for(const entry of links)entry.peer.close(message);
    adapter.disconnect();
    stage='closed';notice=message;detail='';paint();adapter.paint();
  }
  function closed(entry,message){
    if(entry===guest)return disconnect(message);
    if(entry===candidate){
      candidate=null;clearInvitation();camera.stop();working=false;
      if(pending?.joining===entry)pending=null;
      notice=message;paint();adapter.paint();
      return;
    }
    if(!members.delete(entry))return;
    if(!members.size||pending?.targets.has(entry))return disconnect(message);
    notice=message;paint();adapter.paint();
  }

  function publish(){
    if(role!=='main'||busy()||applying||adapter.playing())return;
    const data=adapter.snapshot(), signature=JSON.stringify(data);
    for(const entry of members){
      if(signature!==entry.signature&&entry.peer.control({kind:'snapshot',data}))entry.signature=signature;
    }
  }
  function createEntry(){
    const entry={state:'connecting',accepted:false,admitted:false,signature:''};
    entry.peer=createPeerSession({role,revision:adapter.revision+':group1',
      onState(next,message){
        entry.state=next;
        if(next==='closed')return closed(entry,message);
        if(next==='approval'){
          // The link handoff still needs to acknowledge receipt in its other tab.
          clearShare();get('input').value='';camera.stop();
          notice=role==='main'?'参加端末を確認し、承認してください。':'ホストでの承認を待っています。';
        }
        if(next==='ready')notice='';
        paint();adapter.paint();
      },
      onControl(packet){
        if(packet?.kind==='snapshot'){
          if(Object.keys(packet).length!==(packet.joining===true?3:2))throw Error('同期設定が不正です。');
          const snapshot=adapter.validateSnapshot(packet.data);
          if(busy()||adapter.playing())deferredSnapshot=snapshot;
          else adapter.applySnapshot(snapshot);
          if(packet.joining!==true)entry.admitted=true;
          return false;
        }
        const command=adapter.validate(packet);
        if(pending||!Number.isFinite(command.at)||command.at<time()+.42||command.at>time()+3||
            entry.admitted===['join','joinSolo'].includes(command.kind))
          throw Error('同期予約の時刻が範囲外です。');
        pending={command,committed:false};paint();adapter.paint();
        return true;
      },
      onAck(){
        if(pending?.targets.has(entry))pending.acknowledged.add(entry);
      },
      onCommit(){if(role==='follower'&&pending){pending.committed=true;pump()}},
      onTick(){pump();publish();paint()}
    });
    return entry;
  }
  function clearShare(){
    get('share').hidden=get('outputBox').hidden=get('linkField').hidden=true;
    get('copyLink').disabled=true;
    get('qr').replaceChildren();get('output').value=get('linkField').value='';
  }
  async function share(code,type,entry){
    const offer=type==='offer';
    get('output').value=code;get('outputBox').hidden=false;
    write('shareTitle',offer?'参加端末で読み取る接続用QR':'ホストで読み取る応答用QR');
    write('copyLink',offer?'接続リンクをコピー':'応答リンクをコピー');
    get('share').hidden=false;
    try{
      const {url,id}=await signalLink(code,type,location.href);
      if(entry!==current()||get('output').value!==code)return;
      if(offer){
        entry.id=id;
        stopReceiving=receiveAnswers(id,value=>accept(value));
      }
      get('linkField').value=url;get('copyLink').disabled=false;
      const canvas=await adapter.makeQR(url,true);
      if(entry!==current()||get('output').value!==code)return;
      canvas.setAttribute('role','img');canvas.setAttribute('aria-label',get('shareTitle').textContent);
      get('qr').replaceChildren(canvas);
    }catch{
      if(entry===current()&&get('output').value===code)
        write('qr','QRを表示できません。リンクまたはコードを使ってください。');
    }
  }
  async function invite(){
    if(working||role!=='main'||members.size>=maxGuests)return;
    if(candidate){
      if(!candidate.accepted)get('share').hidden=!get('share').hidden;
      paint();
      return;
    }
    let entry;
    try{
      entry=createEntry();candidate=entry;working=true;paint();
      const code=await entry.peer.offer();
      if(entry!==candidate)return;
      notice='参加端末で接続用QRを読み取ってください。続いて、ホストで応答用QRを読み取ります。招待は10分間有効です。';
      await share(code,'offer',entry);
    }catch(error){
      if(entry&&entry===candidate)entry.peer.close(error.message);
      else if(!entry){notice=error.message;paint()}
    }finally{if(entry===candidate){working=false;paint()}}
  }
  async function choose(roleName,initial=null){
    if(role||working)return;
    try{
      if(typeof RTCPeerConnection!=='function')throw Error('このブラウザでは端末間同期を利用できません。');
      adapter.connect();
      stage='idle';role=roleName;invitation=null;notice=detail='';
      const main=role==='main';
      write('inputLabel',main?'参加端末から受け取った応答リンク・コード':'ホストから受け取った接続リンク・コード');
      write('outputLabel',main?'参加端末へ渡す接続コード':'ホストへ戻す応答コード');
      if(main)await invite();
      else{
        guest=createEntry();
        if(initial){enableAudio();await accept(initial.code)}
        else{
          notice='接続用QRを読み取るか、接続リンク・コードを入力してください。';
          get('exchange').open=true;
        }
      }
    }catch(error){
      if(role)disconnect(error.message);
      else notice=error.message;
    }finally{paint()}
  }
  get('main').onclick=()=>choose('main');
  get('follower').onclick=()=>choose('follower');
  get('invite').onclick=invite;
  get('scan').onclick=()=>{
    if(role==='follower'&&!unlocked)enableAudio();
    camera.start();paint();
  };
  get('cancelScan').onclick=()=>camera.stop('読み取りを中止しました。リンク・コードでも接続できます。');
  async function accept(value){
    const entry=current(),main=role==='main';
    if(!entry||working||entry.accepted||entry.state!=='connecting')return false;
    working=true;notice='接続情報を確認中…';paint();
    try{
      const {code}=await readSignal(value,location.href,main?'answer':'offer');
      if(entry!==current())return false;
      if(main){
        await entry.peer.accept(code);
        if(entry!==current())return false;
        entry.accepted=true;
        if(entry.state==='connecting')notice='応答を受け取りました。参加端末と接続しています。';
      }else{
        const answer=await entry.peer.answer(code);
        if(entry!==current())return false;
        entry.accepted=true;
        notice='次はホストで「参加端末のQRコードを読み取る」を押し、この応答用QRを読み取ってください。';
        await share(answer,'answer',entry);
      }
      camera.stop();get('input').value='';
      return true;
    }catch(error){
      if(entry===current()){
        notice='接続エラー。'+error.message;
        get('exchange').open=true;
      }
      return false;
    }finally{if(entry===current()){working=false;paint()}}
  }
  get('accept').onclick=()=>accept(get('input').value);
  get('paste').onclick=async()=>{
    const attempt=generation;
    try{
      const value=await navigator.clipboard.readText();
      if(attempt===generation)await accept(value);
    }catch{
      if(attempt!==generation)return;
      get('exchange').open=true;get('input').focus();
      notice='応答リンクまたはコードを入力欄に貼り付けてください。';paint();
    }
  };
  get('join').onclick=()=>{if(invitation&&!working)choose('follower',invitation)};
  async function copy(field,success){
    try{await navigator.clipboard.writeText(field.value);detail=success}
    catch{
      field.hidden=false;field.focus();field.select();detail='選択した内容を手動でコピーしてください。';
    }
    paint();
  }
  get('copy').onclick=()=>copy(get('output'),'コードをコピーしました。');
  get('copyLink').onclick=()=>copy(get('linkField'),'リンクをコピーしました。');
  async function enableAudio(){
    const attempt=generation;
    try{
      await adapter.enable();
      if(generation!==attempt||!role)return;
      unlocked=true;detail='';
      for(const entry of [...members,candidate,guest].filter(Boolean))entry.peer.audioReady();
      paint();
    }catch{
      if(generation===attempt){detail='この端末の音声を有効にできませんでした。「音声を有効にする」で再試行してください。';paint()}
    }
  }
  get('approve').onclick=()=>{
    if(!unlocked)enableAudio();
    else candidate?.peer.audioReady();
    candidate?.peer.approve();paint();
  };
  get('audio').onclick=enableAudio;

  async function relay(){
    const signal=returnSignal;
    if(!signal)return;
    get('resend').disabled=true;
    get('handoffText').textContent='メイン端末の元の画面へ応答を渡しています…';
    const delivered=await forwardAnswer(signal);
    if(signal!==returnSignal)return;
    get('resend').disabled=delivered;
    get('handoffText').textContent=delivered
      ?'応答を渡しました。元のタブに戻って接続を承認してください。'
      :'元の画面に応答を渡せませんでした。「応答をコピー」を押し、元の端末同期画面で「応答を貼り付ける」を押してください。';
    get('returnCopy').hidden=delivered;
  }
  get('resend').onclick=relay;
  get('returnCopy').onclick=()=>copy(get('returnField'),'応答をコピーしました。元の端末同期画面に貼り付けてください。');
  async function openLink(fragment){
    const serial=++linkSerial;
    open();
    if(!role){invitation=null;returnSignal=null;get('returnField').value='';get('returnField').hidden=true;paint()}
    try{
      const signal=await readSignal(fragment,location.href);
      if(serial!==linkSerial)return;
      if(signal.type==='offer'){
        if(role)throw Error('この端末で進行中の同期を解除してから、接続リンクを開いてください。');
        invitation=signal;notice='接続待機中';detail='';
      }else if(role==='main'){
        if(!await accept(signal.code))notice='参加端末の応答を受け取れません。表示中の接続用QRからやり直してください。';
      }
      else if(!role){
        returnSignal=signal;get('returnField').value=signal.code;
        notice='';detail='';get('returnCopy').hidden=false;
        relay();
      }else throw Error('応答はメイン端末で開いてください。');
    }catch(error){if(serial===linkSerial)notice=error.message}
    paint();
  }
  dialog.addEventListener('close',()=>{
    camera.stop();linkSerial++;invitation=null;returnSignal=null;get('returnField').value='';get('returnField').hidden=true;
  });
  get('delay').onchange=()=>{
    if(adapter.playing()||pending)return;
    delay=clampDelay(get('delay').value);get('delay').value=delay;
    try{localStorage.setItem(delayKey,String(delay))}catch{}
  };
  get('test').onclick=()=>command('test',{});
  get('close').onclick=()=>disconnect();
  for(const node of stops)node.onclick=()=>disconnect('緊急停止しました。再接続後は手動で開始してください。');
  function open(){paint();if(!dialog.open)dialog.showModal()}
  for(const node of triggers)node.onclick=open;
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden)return;
    camera.stop();
    if(role&&(ready()||pending||adapter.playing()))
      disconnect('画面がバックグラウンドになったため停止しました。');
  });
  window.addEventListener('pagehide',()=>{camera.stop();if(role)disconnect()});

  function audioAt(at){
    const local=role==='follower'&&guest ? guest.peer.localTime(at*1000) : at*1000;
    return adapter.audioAt(local+delay);
  }
  function reserve(command,targets,joining=null){
    pending={command,joining,targets:new Set(targets),acknowledged:new Set(),committed:false};
    if(targets.every(entry=>entry.peer.control(command,true)))return true;
    if(joining)joining.peer.close('参加端末に再生位置を送れませんでした。');
    else disconnect('同期指示を送れないため停止しました。');
    return false;
  }
  function command(kind,data){
    if(role!=='main'||!ready()||busy())return false;
    try{
      const command=adapter.validate({kind,data,at:time()+lead});
      if(!reserve(command,[...members]))return false;
      paint();adapter.paint();return true;
    }catch(error){detail=error.message;paint();return false}
  }
  function admit(entry){
    members.add(entry);
    candidate=null;clearInvitation();
    notice='参加端末が合流しました。';paint();adapter.paint();
  }
  function tryAdmit(){
    const entry=candidate;
    if(!entry?.peer.ready()||busy()||applying)return;
    if(!adapter.playing()){
      const data=adapter.snapshot();
      if(entry.peer.control({kind:'snapshot',data})){
        entry.signature=JSON.stringify(data);admit(entry);
      }
      return;
    }
    const join=adapter.planJoin(time()+lead);
    if(!join)return;
    const {command,snapshot}=join;
    if(!entry.peer.control({kind:'snapshot',data:snapshot,joining:true})){
      entry.peer.close('参加端末に練習設定を送れませんでした。');return;
    }
    reserve(command,[entry],entry);
  }
  function failReservation(joining){
    if(joining)joining.peer.close('既存の再生を続けています。参加端末は新しい接続用QRでやり直してください。');
    else disconnect('予約時刻に間に合わないため停止しました。');
  }
  function pump(){
    if(!role)return;
    if(adapter.playing()&&!adapter.audioRunning()){
      disconnect('音声が停止したため同期を解除しました。');return;
    }
    if(unlocked&&!adapter.audioRunning()){
      unlocked=false;detail='音声が停止しています。「音声を有効にする」を押してください。';
      for(const entry of [...members,candidate,guest].filter(Boolean))entry.peer.audioReady(false);
      adapter.paint();
    }
    if(readyAfter&&time()>=readyAfter){
      readyAfter=0;adapter.paint();
    }
    if(deferredSnapshot&&!busy()&&!adapter.playing()){
      adapter.applySnapshot(deferredSnapshot);deferredSnapshot=null;
    }
    if(!pending){if(role==='main')tryAdmit();return}
    const {command:transition,joining,targets,acknowledged}=pending;
    const beforeDispatch=time()<transition.at-dispatchAhead;
    if(beforeDispatch){
      if(targets&&!pending.committed&&acknowledged.size===targets.size){
        if(![...targets].every(entry=>entry.peer.commit()))return failReservation(joining);
        pending.committed=true;
      }
      return;
    }
    const timingReady=role==='main'?ready():guest?.peer.ready();
    if(!pending.committed||!joining&&(!timingReady||audioAt(transition.at)<adapter.audioClock()+.012))
      return failReservation(joining);
    pending=null;applying=true;readyAfter=transition.at+.06;
    try{
      if(joining)admit(joining);
      else {
        adapter.apply(transition);
        if(guest)guest.admitted=true;
      }
    }
    catch{disconnect('同期指示を適用できないため停止しました。');return}
    finally{applying=false}
    adapter.paint();publish();
  }
  paint();
  return {time,audioAt,publish,command,disconnect,paint,open,openLink,horizon,ready,
    active:()=>Boolean(role),follower:()=>role==='follower',busy,
    deadline:()=>pending?.joining?Infinity:pending?.command.at??Infinity};
}
