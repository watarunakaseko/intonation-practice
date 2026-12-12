import {createPeerSession} from '../learning/peer-session.mjs';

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
    <p>同じネットワークの2台で利用できます。接続先の端末とだけコードを交換してください。</p>
    <p class="basics-sync-state" data-sync="status" role="status">未接続</p>
    <div class="basics-actions">
      <button type="button" class="study-btn" data-sync="main">メイン端末を作成</button>
      <button type="button" class="study-btn" data-sync="follower">同期端末として参加</button>
      <button type="button" class="study-btn" data-sync="approve" hidden>接続を承認</button>
      <button type="button" class="study-btn" data-sync="audio" hidden>音声を有効にする</button>
      <button type="button" class="study-btn" data-sync="close" hidden>同期を解除・停止</button>
    </div>
    <div data-sync="exchange" hidden>
      <label data-sync="inputLabel" for="basics-sync-in"></label>
      <textarea id="basics-sync-in" data-sync="input" rows="2" spellcheck="false" autocomplete="off" autocapitalize="off"></textarea>
      <button type="button" class="study-btn" data-sync="accept">コードを確定</button>
      <div data-sync="outputBox" hidden>
        <label data-sync="outputLabel" for="basics-sync-out"></label>
        <textarea id="basics-sync-out" data-sync="output" rows="2" readonly spellcheck="false"></textarea>
        <button type="button" class="study-btn" data-sync="copy">コードをコピー</button>
      </div>
    </div>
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
  try{delay=clampDelay(localStorage.getItem(delayKey))}catch{}
  get('delay').value=delay;
  function paint(){
    const active=Boolean(role), live=stage==='ready'&&adapter.playing();
    const state=stage==='ready'&&busy()?'再生予約中':live?'再生中':statusLabel[stage];
    if(get('status').textContent!==state)get('status').textContent=state;
    for(const node of triggers)node.textContent=active?'端末間同期 · '+state:'端末間同期（試験運用）';
    for(const node of stops)node.hidden=!active;
    for(const name of ['main','follower'])get(name).hidden=active;
    get('main').disabled=get('follower').disabled=working;
    get('main').textContent=stage==='closed'?'再接続（メイン）':'メイン端末を作成';
    get('follower').textContent=stage==='closed'?'再接続（同期端末）':'同期端末として参加';
    get('approve').hidden=role!=='main'||stage!=='approval'||approved;
    get('audio').hidden=!active||unlocked||!['approval','preparing','ready'].includes(stage);
    get('close').hidden=!active;
    get('accept').disabled=working;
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
    get('exchange').hidden=true;get('outputBox').hidden=true;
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
        if(['approval','preparing','ready'].includes(stage))get('exchange').hidden=true;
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
  async function choose(roleName){
    const attempt=++generation;
    try{
      peer=create(roleName);working=true;
      const main=role==='main';
      get('inputLabel').textContent=main?'同期端末から受け取った応答コード':'メイン端末から受け取った接続コード';
      get('outputLabel').textContent=main?'同期端末に渡す接続コード':'メイン端末へ戻す応答コード';
      get('exchange').hidden=false;paint();
      if(main){
        get('output').value=await peer.offer();
        if(attempt!==generation)return;
        get('outputBox').hidden=false;
        notice='接続コードを渡し、受け取った応答コードを貼り付けてください。有効期限は10分です。';
      }else notice='接続コードを貼り付け、確定してください。';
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
  get('accept').onclick=async()=>{
    if(!peer||working)return;
    const attempt=generation, value=get('input').value;
    working=true;notice='コードを確認中…';paint();
    try{
      if(role==='main'){
        await peer.accept(value);
        if(attempt!==generation)return;
        notice='相手の接続を待っています。';
      }else{
        const answer=await peer.answer(value);
        if(attempt!==generation)return;
        get('output').value=answer;get('outputBox').hidden=false;
        notice='応答コードをメイン端末へ戻してください。';
      }
      get('input').value='';
    }catch(error){if(attempt===generation)notice=error.message}
    finally{if(attempt===generation){working=false;paint()}}
  };
  get('copy').onclick=async()=>{
    get('output').select();
    try{await navigator.clipboard.writeText(get('output').value);detail='コードをコピーしました。'}
    catch{detail='選択したコードを手動でコピーしてください。'}
    paint();
  };
  get('approve').onclick=()=>{approved=true;peer?.approve();paint()};
  get('audio').onclick=async()=>{
    const current=peer;
    try{
      await adapter.enable();
      if(peer!==current||!peer)return;
      unlocked=true;detail='';peer.audioReady();paint();
    }catch(error){detail=error.message;paint()}
  };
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
  return {time,audioAt,publish,command,disconnect,paint,open,horizon,
    active:()=>Boolean(role),follower:()=>role==='follower',ready:()=>Boolean(peer?.ready()),
    busy,deadline:()=>pending?.at??Infinity};
}
