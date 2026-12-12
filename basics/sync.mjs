import {createPeerSession} from '../learning/peer-session.mjs';

import {forwardAnswer, readSignal, receiveAnswers, signalLink} from '../learning/sync-links.mjs';

const lead=.9, horizon=.36, dispatchAhead=.28;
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
    <p>同じネットワークの2台で使えます。QR・リンク・コードは、接続する相手とだけ共有してください。</p>
    <p class="basics-sync-state" data-sync="status" role="status">未接続</p>
    <p data-sync="devices" hidden></p>
    <div class="basics-actions">
      <button type="button" class="study-btn" data-sync="main">接続用QRを表示（メイン端末）</button>
      <button type="button" class="study-btn" data-sync="follower">同期端末として参加</button>
      <button type="button" class="study-btn" data-sync="approve" hidden>接続を承認して音声を有効にする</button>
      <button type="button" class="study-btn" data-sync="audio" hidden>音声を有効にする</button>
      <button type="button" class="study-btn" data-sync="close" hidden>同期を解除・停止</button>
    </div>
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
  let peer,role=null,stage='idle',approved=false,unlocked=false,working=false,pending=null,applying=false,committed=false;
  let signature='',notice='',detail='',generation=0,delay=0;
  let readyAfter=0,deferredSnapshot=null;
  let invitation=null,returnSignal=null,accepted=false,linkSerial=0,stopReceiving=()=>{};
  try{delay=clampDelay(localStorage.getItem(delayKey))}catch{}
  get('delay').value=delay;
  function paint(){
    const active=Boolean(role), live=stage==='ready'&&adapter.playing();
    const state=stage==='ready'&&busy()?'再生予約中':live?'再生中':statusLabel[stage];
    if(get('status').textContent!==state)get('status').textContent=state;
    for(const node of triggers)node.textContent=active?'端末間同期 · '+state:'端末間同期（試験運用）';
    for(const node of stops)node.hidden=!active;
    for(const name of ['main','follower'])get(name).hidden=active||Boolean(invitation||returnSignal);
    get('incoming').hidden=!invitation||active;
    get('join').disabled=working;
    get('handoff').hidden=!returnSignal;
    const connected=['approval','preparing','ready','unstable'].includes(stage);
    const audioReady=unlocked&&adapter.audioRunning();
    get('devices').hidden=!connected;
    const devices=connected
      ?(role==='main'?'サブ端末 1台 接続済み':'メイン端末に接続済み')+' ／ '+(audioReady?'この端末の音声準備完了':'この端末の音声は未有効化')
      :'';
    if(get('devices').textContent!==devices)get('devices').textContent=devices;

    get('main').disabled=get('follower').disabled=working;
    get('main').textContent=stage==='closed'?'新しい接続用QRを表示':'接続用QRを表示（メイン端末）';
    get('follower').textContent=stage==='closed'?'再接続（同期端末）':'同期端末として参加';
    get('approve').hidden=role!=='main'||stage!=='approval'||approved;
    get('audio').hidden=!connected||audioReady;
    get('close').hidden=!active;
    get('accept').disabled=working||accepted;
    get('paste').hidden=role!=='main'||stage!=='connecting'||accepted||get('share').hidden;
    get('paste').disabled=working;
    get('timing').hidden=!active||!peer;
    get('test').hidden=role!=='main';
    get('test').disabled=stage!=='ready'||adapter.playing()||busy();
    get('delay').disabled=adapter.playing()||busy();
    const clock=peer?.clock;
    const report=clock?.rtt===null||!clock?'時刻差を測定中':`往復通信 ${clock.rtt.toFixed(1)} ms ／ 時刻推定のばらつき ${clock.jitter.toFixed(1)} ms`;
    if(get('clock').textContent!==report)get('clock').textContent=report;
    const message=[notice,detail].filter(Boolean).join(' ');
    if(get('detail').textContent!==message)get('detail').textContent=message;
  }
  function reset(message){
    role=null;peer=null;pending=null;applying=false;working=false;signature='';readyAfter=0;deferredSnapshot=null;
    generation++;adapter.disconnect();
    get('input').value=get('output').value='';
    stopReceiving();stopReceiving=()=>{};
    invitation=null;accepted=false;linkSerial++;clearShare();
    get('exchange').hidden=true;get('exchange').open=false;

    stage='closed';notice=message;detail='';paint();
  }
  function disconnect(message){if(peer)peer.close(message);else if(role)reset(message)}
  function publish(){
    if(role!=='main'||!peer?.ready()||busy()||applying||adapter.playing())return;
    const data=adapter.snapshot(), value=JSON.stringify(data);
    if(value!==signature&&peer.control({kind:'snapshot',data}))signature=value;
  }
  function create(roleName){
    if(typeof RTCPeerConnection!=='function')throw Error('このブラウザでは端末間同期を利用できません。');
    adapter.connect();
    role=roleName;stage='connecting';approved=false;unlocked=false;signature='';notice='';detail='';
    return createPeerSession({role,revision:adapter.revision,
      onState(next,message){
        if(next==='closed')return reset(message);
        stage=next;
        if(['approval','preparing','ready'].includes(stage)){
          get('exchange').hidden=true;clearShare();
        }
        if(next==='ready'){notice='';publish()}
        paint();adapter.paint();
      },
      onControl(data){
        if(data?.kind==='snapshot'){
          if(Object.keys(data).length!==2)throw Error('同期設定が不正です。');
          const snapshot=adapter.validateSnapshot(data.data);
          if(busy()||adapter.playing())deferredSnapshot=snapshot;
          else adapter.applySnapshot(snapshot);
          return;
        }
        const command=adapter.validate(data);
        if(pending||!Number.isFinite(command.at)||command.at<time()+.42||command.at>time()+3)
          throw Error('同期予約の時刻が範囲外です。');
        pending=command;committed=false;paint();adapter.paint();
        return true;
      },
      onCommit(){committed=true;pump()},
      onTick(){pump();publish();paint()}
    });
  }
  function clearShare(){
    get('share').hidden=get('outputBox').hidden=get('linkField').hidden=true;
    get('copyLink').disabled=true;
    get('qr').replaceChildren();get('output').value=get('linkField').value='';
  }
  async function share(code,type,attempt){
    const offer=type==='offer';
    get('output').value=code;get('outputBox').hidden=false;
    get('shareTitle').textContent=offer?'サブ端末で読み取る接続用QR':'メイン端末で読み取る応答用QR';
    get('copyLink').textContent=offer?'接続リンクをコピー':'応答リンクをコピー';
    get('share').hidden=false;
    try{
      const {url,id}=await signalLink(code,type,location.href);
      if(attempt!==generation||get('share').hidden)return;
      if(offer)stopReceiving=receiveAnswers(id,value=>accept(value));
      get('linkField').value=url;get('copyLink').disabled=false;
      const canvas=await adapter.makeQR(url,true);
      if(attempt!==generation||get('share').hidden)return;
      canvas.setAttribute('role','img');canvas.setAttribute('aria-label',get('shareTitle').textContent);
      get('qr').replaceChildren(canvas);
    }catch{
      if(attempt===generation&&!get('share').hidden)
        get('qr').textContent='QRを表示できません。リンクまたはコードを使ってください。';
    }
  }
  async function choose(roleName,initial=null){
    const attempt=++generation;
    try{
      peer=create(roleName);working=true;invitation=null;
      if(initial)enableAudio();
      const main=role==='main';
      get('inputLabel').textContent=main?'サブ端末から受け取った応答リンク・コード':'メイン端末から受け取った接続リンク・コード';
      get('outputLabel').textContent=main?'同期端末に渡す接続コード':'メイン端末へ戻す応答コード';
      get('exchange').hidden=false;paint();
      if(main){
        const code=await peer.offer();
        if(attempt!==generation)return;
        notice='接続待機中。サブ端末で読み取り、応答をこの端末へ戻してください。有効期限は10分です。';
        await share(code,'offer',attempt);
      }else if(initial){
        working=false;
        await accept(initial.code);
      }else{
        get('exchange').open=true;
        notice='接続リンクか接続コードを貼り付けてください。';
      }
    }catch(error){
      if(attempt===generation){
        if(role)disconnect(error.message);
        else{notice=error.message;paint()}
      }
    }
    finally{if(attempt===generation){working=false;paint()}}
  }
  get('main').onclick=()=>choose('main');
  get('follower').onclick=()=>choose('follower');
  async function accept(value){
    if(!peer||working||accepted||stage!=='connecting')return false;
    const attempt=generation, main=role==='main';
    working=true;notice='接続情報を確認中…';paint();
    try{
      const {code}=await readSignal(value,location.href,main?'answer':'offer');
      if(attempt!==generation)return false;
      if(main){
        await peer.accept(code);
        if(attempt!==generation)return false;
        accepted=true;
        if(stage==='connecting')notice='応答を受け取りました。サブ端末との接続処理中です。';
      }else{
        const answer=await peer.answer(code);
        if(attempt!==generation)return false;
        accepted=true;
        notice='この応答をメイン端末で読み取り、接続を承認してください。';
        await share(answer,'answer',attempt);
      }
      get('input').value='';
      return true;
    }catch(error){
      if(attempt===generation){
        notice='接続エラー。'+error.message;
        get('exchange').open=true;
      }
      return false;
    }finally{if(attempt===generation){working=false;paint()}}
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
    const current=peer;
    try{
      await adapter.enable();
      if(peer!==current||!peer)return;
      unlocked=true;detail='';peer.audioReady();paint();
    }catch{
      if(peer===current){detail='この端末の音声を有効にできませんでした。「音声を有効にする」で再試行してください。';paint()}
    }
  }
  get('approve').onclick=()=>{enableAudio();approved=true;peer?.approve();paint()};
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
        if(!await accept(signal.code)&&accepted)notice='この接続はすでに応答を受け付けています。';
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
    linkSerial++;invitation=null;returnSignal=null;get('returnField').value='';get('returnField').hidden=true;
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
    if(document.hidden&&role&&(stage==='ready'||pending||adapter.playing()))
      disconnect('画面がバックグラウンドになったため停止しました。');
  });
  window.addEventListener('pagehide',()=>{if(role)disconnect()});
  const time=()=>peer.sessionTime()/1000;
  function busy(){return Boolean(pending||peer&&time()<readyAfter)}
  function audioAt(at){return adapter.audioAt(peer.localTime(at*1000)+delay)}
  function command(kind,data){
    if(role!=='main'||!peer?.ready()||busy())return false;
    const packet={kind,data,at:time()+lead};
    try{
      const validated=adapter.validate(packet);
      if(!peer.control(packet,true)){disconnect('同期指示を送れないため停止しました。');return false}
      pending=validated;committed=false;paint();adapter.paint();return true;
    }catch(error){detail=error.message;paint();return false}
  }
  function pump(){
    if(adapter.playing()&&!adapter.audioRunning()){
      disconnect('音声が停止したため同期を解除しました。');return;
    }
    if(!peer)return;
    if(unlocked&&!adapter.audioRunning()){
      unlocked=false;detail='音声が停止しています。「音声を有効にする」を押してください。';
      peer.audioReady(false);adapter.paint();
    }
    if(readyAfter&&time()>=readyAfter){
      readyAfter=0;
      adapter.paint();
    }
    if(deferredSnapshot&&!busy()&&!adapter.playing()){
      adapter.applySnapshot(deferredSnapshot);deferredSnapshot=null;
    }
    if(!pending||time()<pending.at-dispatchAhead)return;
    if(!committed||!peer.ready()||audioAt(pending.at)<adapter.audioClock()+.012){
      disconnect('予約時刻に間に合わないため停止しました。');return;
    }
    const transition=pending;pending=null;applying=true;
    readyAfter=transition.at+.06;
    try{adapter.apply(transition)}
    catch{disconnect('同期指示を適用できないため停止しました。');return}
    finally{applying=false}
    adapter.paint();publish();
  }
  paint();
  return {time,audioAt,publish,command,disconnect,paint,open,openLink,horizon,
    active:()=>Boolean(role),follower:()=>role==='follower',ready:()=>Boolean(peer?.ready()),
    busy,deadline:()=>pending?.at??Infinity};
}
