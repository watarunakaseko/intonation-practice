import {createPeerSession,networkServers} from '../learning/peer-session.mjs?v=ready198';
import {createQrCamera} from '../learning/qr-camera.mjs';
import {forwardAnswer, readSignal, receiveAnswers, signalLink} from '../learning/sync-links.mjs?v=ready198';

import {calibration} from './calibration.mjs?v=199';
import {probeDuration} from './output-timing.mjs?v=199';

const horizon=.36, dispatchAhead=.28, maxGuests=3;
const delayKey='ut-basics-output-delay';
const statusLabel={
  idle:'未接続',connecting:'接続中',approval:'接続承認待ち',joining:'合流を確認中',preparing:'音声の準備が必要です',
  measuring:'時間差を測定中',missing:'時間差を測定できません',poor:'同期精度が不足しています',
  timeout:'時間差の測定が時間切れです',check:'同期精度不足（練習は保留）',ready:'同期完了',unstable:'通信不安定',closed:'切断',failed:'接続できませんでした'
};
const clampDelay=value=>Math.max(-150,Math.min(150,Math.round(Number(value)||0)));

export function mountSync(host, adapter){
  const triggers=[...host.querySelectorAll('[data-sync-open]')];
  const stops=[...host.querySelectorAll('[data-sync-stop]')];
  const dialog=document.createElement('dialog');
  dialog.className='basics-sync';
  dialog.setAttribute('aria-label','端末間同期（試験運用）');
  dialog.innerHTML=`
    <header><h2>端末間同期<wbr>（試験運用）</h2><form method="dialog"><button class="study-btn">閉じる</button></form></header>
    <p>ホスト1台と参加端末3台まで。QR・リンク・コードは接続する相手だけに見せてください。</p>
    <p class="basics-sync-state" data-sync="status" role="status">未接続</p>
    <ol data-sync="steps" hidden aria-label="接続準備">
      <li>情報交換</li><li>通信確立</li><li>時間差の測定・補正</li><li>同期準備完了</li>
    </ol>
    <p data-sync="progress" role="status"></p>
    <button type="button" class="study-btn primary" data-sync="retry" hidden>もう一度接続する</button>
    <div data-sync="checkPanel" hidden>
      <p data-sync="quality" role="status"></p>
      <button type="button" class="study-btn primary" data-sync="return" hidden>確認して練習に戻る</button>
      <div class="basics-actions">
        <button type="button" class="study-btn" data-sync="test">同期確認音を鳴らす</button>
        <button type="button" class="study-btn" data-sync="measure" hidden>もう一度測定する</button>
      </div>
      <p data-sync="response" role="status"></p>
      <p data-sync="clock"></p>
    </div>
    <details data-sync="routes" hidden>
      <summary>通信経路の詳細</summary>
      <p data-sync="route"></p>
    </details>
    <p data-sync="detail" aria-live="polite"></p>
    <p data-sync="devices" hidden></p>
    <p data-sync="inviteState" role="status" hidden></p>
    <p data-sync="privacy"></p>
    <details data-sync="network">
      <summary>通信の詳細設定</summary>
      <label>接続方法
        <select data-sync="mode" autocomplete="off">
          <option value="auto">自動接続</option>
          <option value="direct">直接通信のみ（外部サーバーなし）</option>
          <option value="stun">直接通信＋STUN</option>
          <option value="turn">直接通信＋STUN＋TURN</option>
        </select>
      </label>
      <p>自動接続では直接通信を優先し、相手またはこの端末に設定済みの中継も候補にします。候補をまとめて交換し、経路はブラウザーが選びます。</p>
      <details data-sync="turn">
        <summary>TURNの設定（自動接続では任意）</summary>
        <p>候補収集時から管理者指定の中継に接続します。料金と利用許可を確認し、今回の接続用の一時情報だけを入力してください。アプリには保存しません。</p>
        <label>TURNアドレス（turn: または turns:）<input data-sync="server" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="300"></label>
        <label>一時ユーザー名<input data-sync="user" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="512"></label>
        <label>一時パスワード<input data-sync="secret" type="password" autocomplete="new-password" maxlength="512"></label>
      </details>
    </details>
    <div class="basics-actions">
      <button type="button" class="study-btn" data-sync="main">接続用QRを表示（メイン端末）</button>
      <button type="button" class="study-btn" data-sync="follower">同期端末として参加</button>
      <button type="button" class="study-btn" data-sync="invite" hidden>接続用QRを表示</button>
      <button type="button" class="study-btn" data-sync="scan" hidden>QRコードを読み取る</button>
      <button type="button" class="study-btn" data-sync="approve" hidden>接続を承認して音声を有効にする</button>
      <button type="button" class="study-btn" data-sync="audio" hidden>音声を有効にする</button>
      <button type="button" class="study-btn" data-sync="cancel" hidden>追加接続を中止</button>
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
      <details data-sync="advanced">
        <summary>出力補正の詳細（任意）</summary>
        <section data-sync="acoustic" hidden>
          <p>実音の自動補正（試験・2台専用）</p>
          <p>静かな場所でホストのマイクを両スピーカーから等距離に置きます。ホストでマイクを許可すると測定音が鳴ります。反響や雑音、端末の制約で再測定による改善を確認できない場合は補正しません。音は端末内で解析し、保存・送信しません。</p>
          <button type="button" class="study-btn" data-sync="calibrate">実音を測って自動補正</button>
        </section>
        <p data-sync="result" role="status"></p>
        <p data-sync="outputInfo"></p>
        <label>この端末の手動補正（ms） <input data-sync="delay" type="number" min="-150" max="150" step="1" inputmode="numeric" value="0"></label>
        <p>正の値で遅らせます。手動値は端末に保存し、変更すると実音の自動補正を解除します。Bluetoothや出力先を変えたときは再確認してください。</p>
        <button type="button" class="study-btn" data-sync="clearAuto" hidden>実音の自動補正を解除</button>
      </details>
    </div>
    `;
  host.append(dialog);
  const get=name=>dialog.querySelector('[data-sync='+name+']');
  const members=new Set();
  let candidate, guest, role=null, stage='idle', unlocked=false, working=false, pending=null, applying=false;
  let notice='', detail='', generation=0, delay=0, readyAfter=0, deferredSnapshot=null;
  let invitation=null, returnSignal=null, linkSerial=0, stopReceiving=()=>{};
  let retryRole=null,requestUntil=0,checkingUntil=0;
  let nextPaint=0,returnEntry=null,returnTimer=null,departure=false;
  // Only a new invitation/participation arms a return. Reopening a completed
  // connection or refreshing the clock never arms another one.
  function cancelReturn(){
    clearTimeout(returnTimer);returnTimer=null;
  }
  function setReturnTarget(entry=null){
    cancelReturn();
    returnEntry=dialog.open?entry:null;
  }
  const clockNow=()=>performance.now()/1000;
  const time=()=>role==='follower'&&guest ? guest.peer.sessionTime()/1000 : clockNow();
  const current=()=>role==='main'?candidate:guest;
  const ready=()=>role==='main'?members.size>0&&[...members].every(entry=>entry.peer.ready()):Boolean(guest?.admitted&&guest.peer.ready());
  const reserved=()=>Boolean(pending||time()<readyAfter);
  const busy=()=>reserved()||sound.running;
  const eligible=()=>role==='main'&&members.size===1&&!candidate&&ready()&&!adapter.playing()&&!delay&&adapter.audioRunning();
  const sound=calibration(adapter,{
    eligible,refresh(){paint();adapter.paint()},
    schedule(){
      if(!eligible()||reserved())return 0;
      const targets=[...members],seconds=leadFor(targets);
      return reserve({kind:'probe',data:{},at:time()+seconds},targets)?seconds:0;
    }
  });
  const leadFor=targets=>Math.max(.9,...targets.map(e=>e.peer.clock.lead));
  const testGroup=()=>[...members,...(candidate?.peer.approved?[candidate]:[])];
  function canTest(){
    if(busy()||adapter.playing())return false;
    if(role==='follower')return Boolean(guest?.peer.canTest());
    const targets=testGroup();
    return targets.length>0&&targets.every(e=>e.peer.canTest());
  }
  function outputChanged(){
    if(!role)return;
    sound.reset('出力先や補正が変わりました。停止中に音を再確認してください。');
    guest?.peer.outputChanged();paint();adapter.paint();
  }
  navigator.mediaDevices?.addEventListener?.('devicechange',outputChanged);

  const camera=createQrCamera(get('video'),{
    onStatus(message){
      get('camera').hidden=false;get('cameraStatus').textContent=message;
      if(dialog.open)get('camera').scrollIntoView({block:'nearest'});
    },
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
      return ()=>accept(code,true);
    }
  });

  try{delay=clampDelay(localStorage.getItem(delayKey))}catch{}
  get('delay').value=delay;
  const write=(name,value)=>{const node=get(name);if(node.textContent!==value)node.textContent=value};
  function clearCredentials(){
    get('server').value=get('user').value=get('secret').value='';
  }
  function servers(){
    try{
      const ice=networkServers(get('mode').value,{
        url:get('server').value,username:get('user').value,credential:get('secret').value
      });
      clearCredentials();
      return ice;
    }catch(error){
      get('network').open=get('turn').open=true;
      throw error;
    }
  }
  get('mode').onchange=()=>{
    const mode=get('mode').value;
    get('turn').hidden=mode==='stun'||mode==='direct';
    if(get('turn').hidden)clearCredentials();
    get('turn').open=mode==='turn';
    paint();
  };
  // Admission is later than clock readiness. During playback the new device
  // must actually apply its scheduled join before either dialog may close.
  function groupStatus(){
    if(role==='follower'){
      if(guest?.admitted&&!guest.joined&&!busy()&&!applying&&!deferredSnapshot&&ready())
        guest.joined=guest.peer.joined();
      return guest?.group??'waiting';
    }
    if(!members.size)return 'waiting';
    const peers=[...members];
    // Keep UI traffic out of the reservation/commit path. A new participant
    // is included in the displayed total only after its join is applied.
    if(applying||reserved()||peers.some(e=>!e.joined))return 'waiting';
    const state=sound.running?'calibrating':!ready()?'waiting':
      peers.some(e=>e.peer.caution)||sound.needsReview?'attention':'ready';
    const key=members.size+':'+state;
    for(const e of peers){
      if(e.sentGroup!==key&&e.peer.group(members.size+1,state))e.sentGroup=key;
    }
    return state;
  }
  function canReturn(group){
    return returnEntry&&dialog.open&&!document.hidden&&!candidate&&!working&&!applying&&!requestUntil&&
      !busy()&&!deferredSnapshot&&!sound.needsReview&&unlocked&&adapter.audioRunning()&&
      group==='ready'&&ready()&&returnEntry.joined&&!returnEntry.peer.caution&&
      (role==='main'?members.has(returnEntry):returnEntry===guest);
  }
  function updateReturn(group){
    if(!canReturn(group)){cancelReturn();return}
    if(returnTimer!==null)return;
    const target=returnEntry;
    dialog.scrollTop=0;
    returnTimer=setTimeout(()=>{
      if(target!==returnEntry)return;
      cancelReturn();
      if(canReturn(groupStatus())){
        setReturnTarget();
        dialog.close();
      }else paint();
    },1600);
  }
  function progress(entry,main,group,complete,warning){
    const state=entry?.state;
    const clock=entry?.peer.clock;
    // An optional check never rolls a completed setup back to clock measurement.
    const optional=entry?.joined&&state==='ready'&&(sound.running||group==='calibrating'||time()<checkingUntil);
    const step=state==='connecting'?(main&&entry.accepted?2:1)
      :['approval','unstable'].includes(state)?2:(complete||optional)?4:3;
    get('steps').hidden=!entry;
    if(entry){
      Array.from(get('steps').children).forEach((node,i)=>{
        const label=i+1<step||step===4?'完了':i+1===step?'現在':'未完了';
        if(node.dataset.status===label)return;
        node.dataset.status=label;
        if(label==='現在')node.setAttribute('aria-current','step');else node.removeAttribute('aria-current');
      });
    }
    const help={
      connecting:main&&entry?.accepted?'応答受信済み。端末間通信を確立しています（最大20秒）。':
        !main&&entry?.accepted?'ホストで応答用QRを読み取ってください。通信の確認を待っています（最大90秒）。':
        working?'接続情報を準備しています。':'接続用と応答用の情報を交換してください。',
      approval:main?'端末間通信が確立しました。相手を確認して承認してください。':'端末間通信が確立しました。ホストの承認を待っています。',
      measuring:'両端末で時間差を測定・補正しています。',
      missing:'測定の応答が足りないため、練習できません。回線を確認し、もう一度測定してください。',
      timeout:'時間差が安定しません。接続を保ったまま、もう一度測定してください。',
      poor:'時間差のばらつきが大きく、練習できません。回線を確認し、もう一度測定してください。',
      check:'時間差が安定せず、練習はまだ開始できません。確認音のみ利用できます。',
      unstable:'通信が不安定です。端末を前面で開き、回線を確認してください。',
      preparing:'音声の準備が必要です。未有効の端末で「音声を有効にする」を押してください。',
      ready:'各端末の準備と練習への合流を確認しています。'
    };
    const progress=group==='calibrating'&&!main?'ホストが実音を測定・補正しています。':
      sound.running?'実音を測定・補正中です。'+sound.message:
      time()<checkingUntil?'同期確認音を予約・再生しています（4回）。':
      complete?'同期準備完了　'+(adapter.playing()?'練習に参加しています。':'練習を開始できます。')+
        (returnTimer!==null?'練習画面に戻ります。':''):
      entry?((candidate&&members.size?'追加端末　':'')+help[state]):'';
    write('progress',progress);
    get('return').hidden=!complete||!warning||busy()||Boolean(requestUntil);
    const check=main?[...members,candidate].filter(Boolean):[entry].filter(Boolean);
    get('routes').hidden=!check.length;
    write('route',check.map(({peer,state},i)=>{
      const label=main?'参加端末 '+(i+1):'ホスト';
      const path=state==='connecting'?'未確立':state==='unstable'?'通信不安定':peer.path||'経路情報を取得できません';
      return label+'　'+path+'\n'+(peer.gathering||'接続情報の交換前');
    }).join('\n'));
    const metrics=clock?.rtt==null||!entry.peer.approved?'':
      `最短往復 ${clock.rtt.toFixed(1)} ms ／ 時刻推定のばらつき ${clock.jitter.toFixed(1)} ms`;
    const caution=check.some(item=>item.peer.caution);
    let quality='';
    if(complete&&warning){
      quality=caution?'注意　通信状態によって発音がずれることがあります。':
        '注意　ほかの端末や出力先の状態によって発音がずれることがあります。';
      quality+=adapter.playing()?' 確認音と再測定は停止中に利用できます。':' 確認音と再測定は任意です。';
    }else if(complete&&!busy())quality='通常利用可能';
    else if(state==='ready'&&group==='waiting'&&!busy())quality='ほかの端末の測定・音声の状態を確認してください。';
    write('quality',quality);
    write('clock',metrics);
  }
  function paint(){
    const main=role==='main', active=Boolean(role), entry=current(), audioReady=unlocked&&adapter.audioRunning();
    let phase=entry?.state??stage;
    const waiting=main&&[...members].find(item=>!item.peer.ready());
    if(main&&members.size)phase=ready()?'ready':waiting?.state??'preparing';
    else if(main&&phase==='ready')phase='joining';
    const tracked=entry||waiting||[...members][0];
    const group=groupStatus();
    const calibrating=sound.running||group==='calibrating';
    const complete=Boolean(!candidate&&audioReady&&ready()&&!deferredSnapshot&&!applying&&
      (group==='ready'||group==='attention')&&(main||guest?.joined));
    const caution=group==='attention'||sound.needsReview||tracked?.peer.caution;
    updateReturn(group);
    progress(tracked,main,group,complete,caution);
    get('network').hidden=Boolean(entry||returnSignal||members.size>=maxGuests);
    get('privacy').hidden=get('network').hidden;
    const mode=get('mode').value;
    write('privacy',mode==='direct'?'直接通信のみ。外部の接続サーバーは使いません。':
      (mode==='auto'?'自動接続':'この設定')+'ではCloudflareにIPアドレス等が伝わります。外部通信が許可されていない場合は詳細設定で「直接通信のみ」を選んでください。');
    get('cancel').hidden=!main||!candidate||!members.size;
    const waitingRequest=requestUntil>clockNow();
    if(requestUntil&&!waitingRequest){
      setReturnTarget();requestUntil=0;write('response','操作を開始できませんでした。全端末の停止と通信を確認して再試行してください。');
    }
    get('measure').hidden=!tracked?.peer.approved||calibrating||adapter.playing()||busy()||tracked.state==='measuring';
    get('measure').disabled=waitingRequest||tracked?.state==='unstable';
    get('measure').classList.toggle('primary',['missing','poor','check','timeout'].includes(tracked?.state));
    get('retry').hidden=(!retryRole&&!entry?.exchangeError)||working;
    get('retry').disabled=busy();
    if(phase==='ready'&&!complete&&!busy()&&!adapter.playing()&&!calibrating)phase='joining';
    const adding=main&&candidate&&members.size;
    const state=adding?'追加端末の準備中':calibrating?'実音を測定中':phase==='ready'?(adapter.playing()?'再生中':busy()?'再生予約中':'同期完了'):statusLabel[phase];
    write('status',state);
    const joined=main&&[...members].filter(e=>e.joined).length;
    const count=main?(joined?joined+1:0):guest?.count;
    const summary=adding?'追加中':state;
    const label=active?'端末間同期 · '+summary+(count?' '+count+'台':'')+
      (caution?'・注意':'')+(departure?'・離脱あり':''):
      stage==='failed'?'端末間同期 · 接続失敗':stage==='closed'?'端末間同期 · 切断':'端末間同期（試験運用）';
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
    get('inviteState').hidden=candidate?.state!=='ready';
    write('inviteState',candidate?.state==='ready'?'新しい参加端末の合流を準備中':'');

    get('main').disabled=get('follower').disabled=working;
    get('main').textContent=stage==='closed'?'新しい接続用QRを表示':'接続用QRを表示（ホスト）';
    get('follower').textContent=stage==='closed'?'再接続（参加端末）':'参加端末として接続';
    get('invite').hidden=!main||members.size>=maxGuests||Boolean(candidate?.accepted);
    get('invite').disabled=working||sound.running;
    write('invite',!get('share').hidden&&candidate?'接続用QRを隠す':'接続用QRを表示');
    const exchanging=Boolean(entry&&entry.state==='connecting'&&!entry.accepted);
    get('scan').hidden=!exchanging||camera.active();
    get('scan').disabled=working;
    write('scan',main?'応答用QRを読み取って承認':'QRコードを読み取る');
    get('approve').hidden=!main||candidate?.state!=='approval';
    get('audio').hidden=!connected||audioReady;
    get('close').hidden=!active;
    write('close',!members.size&&!guest?.admitted?'接続を中止':'同期を解除・停止');
    get('accept').disabled=working||Boolean(entry?.accepted);
    get('paste').hidden=!main||!exchanging;
    get('paste').disabled=working;
    get('exchange').hidden=!entry||entry.state!=='connecting'||main&&entry.accepted;
    get('checkPanel').hidden=get('timing').hidden=!connected;
    get('test').disabled=waitingRequest||!canTest();
    get('test').hidden=!tracked?.peer.approved||calibrating||adapter.playing();

    get('acoustic').hidden=!main||!connected||members.size!==1||Boolean(candidate)||adapter.playing();
    get('calibrate').disabled=!sound.running&&(!eligible()||reserved());
    write('calibrate',sound.running?'測定を中止':delay?'手動補正を0にすると測定できます':
      sound.needsReview?'実音をもう一度測って自動補正':'実音を測って自動補正');
    write('result',sound.message+(sound.value&&members.size>1?' 追加した端末とのずれは未測定です。':''));
    write('outputInfo',audioReady?'発音時刻の基準　'+sound.timing().source+' ／ 実音の追加補正　'+sound.value+' ms':'');
    get('clearAuto').hidden=!sound.value;
    get('clearAuto').disabled=get('delay').disabled=calibrating||adapter.playing()||busy();

    write('detail',[notice,retryRole?'新しいQR・リンク・コードでつなぎ直してください。':'',detail].filter(Boolean).join(' '));
  }

  function clearInvitation(){
    stopReceiving();stopReceiving=()=>{};
    clearShare();get('input').value='';
  }
  function clearRequest(){
    requestUntil=0;write('response','');
  }
  function disconnect(message='接続を解除しました。',retry=null,failed=false){
    if(!role)return;
    const links=[...members,candidate,guest].filter(Boolean);
    setReturnTarget();departure=false;retryRole=retry;checkingUntil=0;clearRequest();
    sound.reset();
    adapter.audioContext()?.removeEventListener?.('sinkchange',outputChanged);
    role=null;candidate=guest=null;members.clear();
    pending=null;applying=false;working=false;readyAfter=0;deferredSnapshot=null;unlocked=false;
    generation++;linkSerial++;invitation=null;
    clearCredentials();clearInvitation();camera.stop();get('exchange').open=false;
    for(const entry of links)entry.peer.close(message);
    adapter.disconnect();
    stage=failed?'failed':'closed';notice=message;detail='';paint();adapter.paint();
    if(dialog.open)dialog.scrollTop=0;
  }
  function closed(entry,message){
    setReturnTarget();
    const retry=entry.cancelled?null:role;
    if(entry===guest)return disconnect(message,retry,!entry.joined);
    if(entry===candidate){
      if(!members.size)return disconnect(message,retry,true);
      if(retry)message='追加接続に失敗しました。'+message;
      retryRole=retry;
      candidate=null;clearInvitation();camera.stop();working=false;
      if(pending?.joining===entry)pending=null;
      notice=message;paint();adapter.paint();
      return;
    }
    if(!members.delete(entry))return;
    departure=true;
    if(sound.value||sound.running)sound.reset('参加端末が変わったため自動補正を解除しました。');
    if(!members.size||pending?.targets.has(entry))return disconnect(message,retry);
    notice=message;paint();adapter.paint();
  }

  function publish(){
    if(role!=='main'||busy()||applying||adapter.playing())return;
    const data=adapter.snapshot(), signature=JSON.stringify(data);
    for(const entry of members){
      if(signature!==entry.signature&&entry.peer.control({kind:'snapshot',data}))entry.signature=signature;
    }
  }
  function createEntry(iceServers){
    const entry={state:'connecting',accepted:false,admitted:false,signature:''};
    entry.peer=createPeerSession({role,auto:get('mode').value==='auto',revision:adapter.revision+':swing5',iceServers,
      onOutputChange:outputChanged,
      onRequest(action){
        if(role==='main'&&(candidate?candidate===entry:members.has(entry)))
          runAction(action);
      },
      onJoined(){entry.joined=true;paint()},
      onGroup(count,state){
        if(entry.count&&count<entry.count)departure=true;
        if(count>entry.count)departure=false;
        entry.count=count;entry.group=state;paint();
      },
      onState(next,message){
        entry.state=next;
        if(next==='closed')return closed(entry,message);
        if(next==='measuring')clearRequest();
        if(next==='approval'){
          // The link handoff still needs to acknowledge receipt in its other tab.
          clearShare();get('input').value='';camera.stop();
          notice='';
          if(dialog.open)dialog.scrollTop=0;
          approveScan(entry);
        }
        if(next==='ready'&&entry===current())notice='';
        // Block new reservations immediately. A transient spike while a score
        // loads need not interrupt audio already scheduled on the local clock.
        if(['poor','missing','check','timeout'].includes(next))entry.lowSince??=clockNow();
        else entry.lowSince=null;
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
        if(pending||(['test','probe'].includes(command.kind)&&adapter.playing())||!Number.isFinite(command.at)||command.at<time()+.42||command.at>time()+3||
            (command.kind!=='test'&&entry.admitted===['join','joinSolo'].includes(command.kind)))
          throw Error('同期予約の時刻が範囲外です。');
        if(command.kind==='test'){clearRequest();checkingUntil=command.at+1.65}
        pending={command,committed:false};paint();adapter.paint();
        return true;
      },
      onAck(){
        if(pending?.targets.has(entry))pending.acknowledged.add(entry);
      },
      onCommit(){if(role==='follower'&&pending){pending.committed=true;pump()}},
      onTick(){
        if(entry.lowSince!=null&&clockNow()-entry.lowSince>=2&&adapter.playing()&&entry!==candidate){
          entry.peer.close('同期精度を維持できないため停止しました。通信環境を確認して再接続してください。');
          return;
        }
        pump();publish();
        // Keep the audio scheduler independent of progress rendering.
        if(clockNow()>=nextPaint){
          nextPaint=clockNow()+.2;
          if(unlocked&&adapter.audioRunning()&&sound.observe())outputChanged();
          paint();
        }
      }
    });
    return entry;
  }
  function clearShare(){
    get('share').hidden=get('outputBox').hidden=get('linkField').hidden=true;
    get('copyLink').disabled=true;
    get('qr').replaceChildren();get('output').value=get('linkField').value='';
  }
  function revealQR(){
    // Progress text and controls above the QR change after the exchange step.
    requestAnimationFrame(()=>{
      if(dialog.open&&!get('share').hidden)get('qr').scrollIntoView({block:'center'});
    });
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
      revealQR();
    }catch{
      if(entry===current()&&get('output').value===code)
        write('qr','QRを表示できません。リンクまたはコードを使ってください。');
    }
  }
  async function invite(iceServers){
    if(working||sound.running||role!=='main'||members.size>=maxGuests)return;
    if(candidate){
      if(!candidate.accepted)get('share').hidden=!get('share').hidden;
      if(!get('share').hidden)revealQR();
      paint();
      return;
    }
    setReturnTarget();retryRole=null;
    let entry;
    try{
      entry=createEntry(iceServers??servers());candidate=entry;setReturnTarget(entry);notice=detail='';working=true;paint();
      const code=await entry.peer.offer();
      if(entry!==candidate)return;
      notice='参加端末で接続用QRを読み取ってください。続いて、ホストで応答用QRを読み取ります。招待は10分間有効です。';
      await share(code,'offer',entry);
    }catch(error){
      if(entry&&entry===candidate)entry.peer.close(error.message);
      else if(!entry){
        if(!members.size)disconnect(error.message,'main',true);
        else{notice=error.message;paint()}
      }
    }finally{if(entry===candidate){working=false;paint()}}
  }
  async function choose(roleName,initial=null){
    if(role||working)return;
    try{
      if(typeof RTCPeerConnection!=='function')throw Error('このブラウザでは端末間同期を利用できません。');
      const iceServers=servers();
      adapter.connect();
      stage='idle';retryRole=null;role=roleName;invitation=null;notice=detail='';
      const main=role==='main';
      write('inputLabel',main?'参加端末から受け取った応答リンク・コード':'ホストから受け取った接続リンク・コード');
      write('outputLabel',main?'参加端末へ渡す接続コード':'ホストへ戻す応答コード');
      if(main)await invite(iceServers);
      else{
        guest=createEntry(iceServers);setReturnTarget(guest);
        if(initial){enableAudio();await accept(initial.code)}
        else{
          notice='接続用QRを読み取るか、接続リンク・コードを入力してください。';
          get('exchange').open=true;
        }
      }
    }catch(error){
      if(role)disconnect(error.message,roleName,true);
      else{notice=error.message;if(dialog.open)dialog.scrollTop=0}
    }finally{paint()}
  }
  get('main').onclick=()=>choose('main');
  get('follower').onclick=()=>choose('follower');
  get('invite').onclick=()=>invite();
  get('cancel').onclick=()=>{
    if(candidate){candidate.cancelled=true;candidate.peer.close('追加接続を中止しました。')}
  };
  get('retry').onclick=()=>{
    if(working||busy())return;
    const entry=current();
    if(entry?.exchangeError&&!entry.accepted){
      // Invalid pasted data does not retire the live invitation.
      if(get('input').value.trim())accept(get('input').value);
      else{get('exchange').open=true;get('input').focus()}
      return;
    }
    if(!retryRole)return;
    if(role==='main'&&members.size)invite();
    else choose(retryRole);
  };
  get('return').onclick=()=>{if(!get('return').hidden)dialog.close()};
  function runAction(action){
    if(!role||adapter.playing()||busy()||guest?.group==='calibrating')return;
    if(action==='test'&&!canTest())return;
    clearRequest();
    if(role==='follower'){
      if(guest.peer.request(action)){
        requestUntil=clockNow()+3;
        write('response','ホストの応答を待っています。');
      }else{
        setReturnTarget();
        write('response','ホストに届きません。通信を確認し、再試行してください。');
      }
    }else if(action==='measure'){
      const targets=candidate?[candidate]:[...members];
      if(!targets.length||targets.some(e=>!e.peer.approved||e.state==='measuring'))return;
      const results=targets.map(e=>e.peer.remeasure());
      if(results.every(Boolean))notice=detail='';
      else{
        setReturnTarget();
        write('response','再測定を開始できません。通信を確認し、再試行してください。');
      }
    }else{
      const targets=testGroup();
      const at=time()+leadFor(targets);
      if(reserve({kind:'test',data:{},at},targets))checkingUntil=at+1.65;
    }
    paint();adapter.paint();
  }
  get('measure').onclick=()=>runAction('measure');
  get('scan').onclick=()=>{
    if(!unlocked)enableAudio();
    camera.start();paint();
  };
  get('cancelScan').onclick=()=>camera.stop('読み取りを中止しました。リンク・コードでも接続できます。');
  // Only a deliberate in-app scan of this invitation's answer authorizes
  // the peer. The handshake may complete before setRemoteDescription resolves.
  function approveScan(entry){
    if(entry!==candidate||!entry.scanApproved||entry.state!=='approval')return;
    if(unlocked)entry.peer.audioReady();
    entry.peer.approve();
  }
  async function accept(value,scanned=false){
    const entry=current(),main=role==='main';
    if(!entry||working||entry.accepted||entry.state!=='connecting')return false;
    entry.exchangeError=false;working=true;notice='接続情報を確認中…';paint();
    try{
      const {code}=await readSignal(value,location.href,main?'answer':'offer');
      if(entry!==current())return false;
      if(main){
        await entry.peer.accept(code);
        if(entry!==current())return false;
        entry.accepted=true;clearShare();
        if(dialog.open)dialog.scrollTop=0;
        entry.scanApproved=scanned;approveScan(entry);
        notice='';
      }else{
        const answer=await entry.peer.answer(code);
        if(entry!==current())return false;
        entry.accepted=true;
        notice='';
        await share(answer,'answer',entry);
      }
      camera.stop();get('input').value='';
      return true;
    }catch(error){
      if(entry===current()){
        entry.exchangeError=true;
        notice='接続情報を交換できません。'+error.message+' 入力を直して再試行してください。';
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
      adapter.audioContext().addEventListener?.('sinkchange',outputChanged);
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
    if(!candidate&&ready())setReturnTarget();
    open();
    if(!role){retryRole=null;invitation=null;returnSignal=null;get('returnField').value='';get('returnField').hidden=true;paint()}
    try{
      const signal=await readSignal(fragment,location.href);
      if(serial!==linkSerial)return;
      if(signal.type==='offer'){
        if(role)throw Error('この端末で進行中の同期を解除してから、接続リンクを開いてください。');
        invitation=signal;notice='ホストを確認して参加してください。';detail='';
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
    setReturnTarget();
    if(sound.running){sound.reset('測定を中止しました。');adapter.paint()}
    clearCredentials();camera.stop();linkSerial++;invitation=null;returnSignal=null;get('returnField').value='';get('returnField').hidden=true;
  });
  get('delay').onfocus=()=>{setReturnTarget();paint()};
  get('delay').onchange=()=>{
    if(adapter.playing()||busy())return;
    delay=clampDelay(get('delay').value);get('delay').value=delay;
    try{localStorage.setItem(delayKey,String(delay))}catch{}
    outputChanged();
  };
  get('test').onclick=()=>runAction('test');
  get('calibrate').onclick=()=>{
    if(sound.running){sound.reset('測定を中止しました。');paint();adapter.paint()}
    else if(!reserved())sound.start();
  };
  get('clearAuto').onclick=()=>{sound.reset('実音の自動補正を解除しました。');paint()};
  get('close').onclick=()=>disconnect();
  for(const node of stops)node.onclick=()=>disconnect('緊急停止しました。再接続後は手動で開始してください。');
  function open(){
    if(!dialog.open){
      if(ready()&&!candidate)setReturnTarget();
      dialog.showModal();
    }
    paint();
  }
  for(const node of triggers)node.onclick=open;
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden)return;
    camera.stop();
    if(role&&(ready()||sound.running||pending||adapter.playing()))
      disconnect('画面がバックグラウンドになったため停止しました。');
  });
  window.addEventListener('pagehide',()=>{clearCredentials();camera.stop();if(role)disconnect()});

  function audioAt(at){
    const local=role==='follower'&&guest ? guest.peer.localTime(at*1000) : at*1000;
    const {audible,now}=sound.timing();
    // Manual and verified acoustic corrections are alternatives, not cumulative.
    return audible+(local+(sound.value||delay)-now)/1000;
  }
  // A target in the future may already be in the device's output buffer.
  // Mixer edits must not replay or truncate those attacks.
  function editableFrom(){
    const now=time();
    return now+.012+Math.max(0,adapter.audioClock()-audioAt(now));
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
      const command=adapter.validate({kind,data,at:time()+leadFor([...members])});
      if(!reserve(command,[...members]))return false;
      paint();adapter.paint();return true;
    }catch(error){detail=error.message;paint();return false}
  }
  function admit(entry){
    members.add(entry);departure=false;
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
    const join=adapter.planJoin(time()+leadFor([entry]));
    if(!join)return;
    const {command,snapshot}=join;
    if(!entry.peer.control({kind:'snapshot',data:snapshot,joining:true})){
      entry.peer.close('参加端末に練習設定を送れませんでした。');return;
    }
    reserve(command,[entry],entry);
  }
  function failReservation(joining){
    if(joining)joining.peer.close('既存の再生を続けています。参加端末は新しい接続用QRでやり直してください。');
    else disconnect('予約時刻に間に合わないため停止しました。通信状態と出力先を確認し、内蔵スピーカーや有線接続で再接続してください。');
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
    const timingReady=transition.kind==='test'?
      (targets?[...targets].every(entry=>entry.peer.canTest()):guest?.peer.canTest()):
      role==='main'?ready():guest?.peer.ready();
    if(!pending.committed||!joining&&(!timingReady||audioAt(transition.at)<adapter.audioClock()+.012))
      return failReservation(joining);
    pending=null;applying=true;readyAfter=transition.at+.06;
    try{
      if(joining)admit(joining);
      else if(transition.kind==='probe'){
        readyAfter=transition.at+probeDuration;
        sound.play(audioAt(transition.at),role==='follower');
      }else {
        adapter.apply(transition);
        if(transition.kind==='test')readyAfter=transition.at+1.65;
        else if(guest)guest.admitted=true;
      }
    }
    catch{disconnect('同期指示を適用できないため停止しました。');return}
    finally{applying=false}
    adapter.paint();publish();
  }
  paint();
  return {time,audioAt,editableFrom,publish,command,disconnect,paint,open,openLink,horizon,ready,
    active:()=>Boolean(role),follower:()=>role==='follower',busy,
    deadline:()=>pending?.joining?Infinity:pending?.command.at??Infinity};
}
