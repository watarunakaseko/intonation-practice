const version=1, invitationMs=600_000, sessionMs=14_400_000, heartbeatMs=400, timeoutMs=2_000;
const tokenPattern=/^[0-9a-f]{32}$/;
const fields=(obj,names)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&
  Object.keys(obj).length===names.length&&names.every(key=>Object.hasOwn(obj,key));
const monotonic=()=>performance.now();
const token=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');

export class PeerClock {
  constructor(){this.reset()}
  reset(){this.samples=[];this.offset=0;this.rtt=null;this.jitter=null;this.last=null}
  sample(t0,t1,t2,t3){
    const rtt=t3-t0-(t2-t1), offset=(t1-t0+t2-t3)/2;
    if(!Number.isFinite(rtt)||!Number.isFinite(offset)||rtt< -2||rtt>500||t2<t1||t3<=t0)return false;
    this.samples=this.samples.filter(s=>s.at>t3-12_000);
    this.samples.push({at:t3,rtt:Math.max(0,rtt),offset});
    const selected=[...this.samples].sort((a,b)=>a.rtt-b.rtt).slice(0,5);
    const middle=selected.map(s=>s.offset).sort((a,b)=>a-b)[Math.floor(selected.length/2)];
    this.rtt=selected[0].rtt;
    this.jitter=Math.max(...selected.map(s=>Math.abs(s.offset-middle)));
    // Adopt the first estimate before scheduling. Slew later updates so that
    // clock correction does not move a future onset abruptly.
    if(this.samples.length<5)this.offset=middle;
    else{
      const slew=Math.min(.9,Math.max(0,(t3-this.last)*.0015));
      this.offset+=Math.max(-slew,Math.min(slew,middle-this.offset));
    }
    this.last=t3;
    return true;
  }
  get ready(){
    // A single fast packet from earlier in the window must not mask sustained delay.
    const recent=this.samples.slice(-5);
    return recent.length===5&&this.rtt<=100&&this.jitter<=20&&
      recent.filter(s=>s.rtt<=100&&Math.abs(s.offset-this.offset)<=20).length>=3;
  }
  accurate(at){return this.ready&&at-this.last<1300}
}

// Each device explicitly chooses its own servers. Never accept ICE configuration from a link.
export function networkServers(mode,{url='',username='',credential=''}={}){
  if(mode==='direct')return [];
  const stun={urls:'stun:stun.cloudflare.com:3478'};
  if(mode==='stun')return [stun];
  const turn=url.trim().match(/^turn(s?):([a-z0-9.-]+|\[[a-f0-9:]+\])(?::(\d{1,5}))?(?:\?transport=(udp|tcp))?$/i);
  if(mode!=='turn'||!turn||turn[3]&&!(+turn[3]>0&&+turn[3]<=65535)||turn[1]&&turn[4]?.toLowerCase()==='udp'||
     !username.trim()||!credential.trim())throw Error('管理者指定のTURNアドレスと一時ユーザー名・一時パスワードを確認してください。');
  return [stun,{urls:url.trim(),username:username.trim(),credential}];
}

function candidates(sdp){
  return sdp.split(/\r?\n/).filter(line=>/^a=candidate:/i.test(line)).map(line=>{
    const parts=line.trim().split(/\s+/);
    if(parts[6]!=='typ'||!['host','srflx','relay'].includes(parts[7])||
       !['udp','tcp'].includes(parts[2]?.toLowerCase())||!/^\d+$/.test(parts[5])||+parts[5]<1||+parts[5]>65535)
      throw Error('接続情報の通信候補を確認してください。');
    return parts[7];
  });
}

export function signalMode(sdp){
  const types=candidates(sdp);
  if(!types.length)throw Error('通信候補がありません。新しい接続情報を交換してください。');
  return types.includes('relay')?'turn':types.includes('srflx')?'stun':'direct';
}

function encode(value){return 'UT1.'+btoa(JSON.stringify(value)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')}
export function decodeSignal(code,type){
  if(typeof code!=='string'||code.length>12_000)throw Error('接続コードが長すぎます。');
  const text=code.trim();
  let data;
  try{
    if(!/^UT1\.[A-Za-z0-9_-]+$/.test(text))throw Error();
    data=JSON.parse(atob(text.slice(4).replaceAll('-','+').replaceAll('_','/')));
  }catch{throw Error('接続コードを確認してください。')}
  if(!fields(data,['v','id','type','at','sdp'])||data.v!==version||data.type!==type||!tokenPattern.test(data.id)||
    !Number.isSafeInteger(data.at)||Math.abs(Date.now()-data.at)>invitationMs||
    typeof data.sdp!=='string'||data.sdp.length>8000||
    (data.sdp.match(/^m=/gm)||[]).length!==1||!/^m=application /m.test(data.sdp)||
    /\r(?!\n)/.test(data.sdp))
    throw Error('接続コードの種類、有効期限、または通信情報を確認してください。');
  signalMode(data.sdp);
  return data;
}

export function createPeerSession({role,revision,onState,onControl,onAck,onCommit,onTick,now=monotonic,iceServers=[]}){
  let rtc;
  try{rtc=new RTCPeerConnection({iceServers})}
  catch{throw Error('端末間通信を開始できません。ブラウザの制限と通信方法の設定を確認してください。')}
  const main=role==='main', clock=new PeerClock();
  const initial=now(), pings=new Map();
  let channel, id=main?token():null, approved=false, audio=false, remoteReady=false;
  let connected=false, closed=false, last=0, latestPing=0, serial=0, incoming=0, sequence=0, timer;
  let proposed=0, awaiting=0, remoteQuality='waiting', measuringSince=0, unreadySince=null;
  let deadline=initial+invitationMs, exchanged=false, path='', gathering='', cancelGather, pendingSince=null;
  const connectionError='端末間通信を確立できません。接続情報の往復、回線の制限やNATを確認し、許可された通信方法で接続し直してください。';
  const hasTurn=iceServers.some(server=>/^turns?:/i.test(server.urls));
  function checkRemote(sdp){
    const mode=signalMode(sdp);
    if(mode==='turn'&&!hasTurn||mode==='stun'&&!iceServers.length)
      throw Error('通信方法が異なります。いったん解除し、相手と同じ通信方法を選択してください。');
  }
  async function selectedPath(){
    if(!rtc.getStats)return;
    try{
      const stats=await rtc.getStats();
      if(closed)return;
      const values=[...stats.values()];
      const pair=stats.get(values.find(s=>s.type==='transport')?.selectedCandidatePairId)
        ??values.find(s=>s.type==='candidate-pair'&&s.selected);
      if(!pair)return;
      const types=[stats.get(pair.localCandidateId)?.candidateType,stats.get(pair.remoteCandidateId)?.candidateType];
      if(types.every(Boolean))path=types.includes('relay')?'TURN中継':
        types.every(t=>t==='host')?'直接通信':'直接通信（NAT越え候補）';
    }catch{/* Statistics are optional. Never infer the path from configuration alone. */}
  }
  let state='connecting', text='';
  function status(next,message=''){
    if(next===state&&message===text)return;
    state=next;text=message;onState?.(next,message);
  }
  function send(type,details={}){
    if(channel?.readyState!=='open'||closed||channel.bufferedAmount>64_000)return false;
    try{channel.send(JSON.stringify({v:version,id,type,...details}));return true}catch{return false}
  }
  function end(message='接続を解除しました。',notify=true){
    if(closed)return;
    if(notify)send('close');
    closed=true;clearInterval(timer);cancelGather?.();channel?.close();rtc.close();
    status('closed',message);
  }
  const fresh=()=>connected&&now()-last<1_300&&(rtc.connectionState==='connected'||
    !rtc.connectionState&&['connected','completed'].includes(rtc.iceConnectionState));
  function quality(){
    if(clock.accurate(now()))return 'ok';
    if(now()-measuringSince<8000)return 'waiting';
    return clock.samples.length<5||now()-clock.last>=1300?'missing':'poor';
  }
  const ready=()=>!closed&&approved&&audio&&remoteReady&&fresh()&&quality()==='ok'&&remoteQuality==='ok';
  function readyMessage(){
    if(approved)send('ready',{value:audio,quality:quality()});
  }
  function measure(){
    clock.reset();pings.clear();measuringSince=now();unreadySince=null;
    remoteQuality='waiting';readyMessage();update();
  }
  function update(){
    if(closed)return;
    if(!approved)return status(connected?'approval':'connecting');
    if(!fresh())return status('unstable');
    const estimates=[quality(),remoteQuality];
    if(estimates.includes('missing'))return status('missing');
    if(estimates.includes('poor'))return status('poor');
    if(estimates.includes('waiting'))return status('measuring');
    status(ready()?'ready':'preparing');
  }
  function pulse(){
    if(closed)return;
    const at=now();
    if(at-initial>sessionMs)return end('セッションの有効期限が切れました。');
    if(!connected){
      if(pendingSince!==null&&at-pendingSince>15000)return end('接続情報を準備できません。通信方法を確認し、接続をやり直してください。');
      if(at>=deadline)end(exchanged?connectionError:'接続情報の交換が完了しませんでした。新しいQRでやり直してください。');
      return;
    }
    if(!approved&&at>=deadline)return end('承認待ちの時間を超えました。新しいQRで接続してください。');
    if(approved){
      if(ready())unreadySince=null;
      else if(at-(unreadySince??=at)>=60000)
        return end(state==='preparing'?'音声の準備が完了しません。音声を確認して再接続してください。':
          '時間差の測定または同期精度の確認が完了しません。回線を確認して再接続してください。');
    }
    if(at-last>timeoutMs)return end('通信が途切れたため、同期を停止しました。',false);
    if(at-latestPing>=heartbeatMs){
      latestPing=at;pings.set(++serial,at);
      for(const [key,start] of pings)if(at-start>timeoutMs)pings.delete(key);
      if(!send('ping',{seq:serial}))return end('信号を送れないため、同期を停止しました。');
      readyMessage();
    }
    update();onTick?.();
  }
  // An incoming channel may already be open when delivered. Its hello can
  // reach the initiator before the initiator receives its own open event.
  let greeted=false,remoteHello=false;
  function handshake(){
    if(closed||connected||!greeted||!remoteHello)return;
    connected=true;last=now();deadline=last+120000;
    selectedPath();update();pulse();
  }
  function receive(event){
    if(closed||typeof event.data!=='string'||event.data.length>8_192)return end('無効な同期データを受信しました。');
    let m;
    try{m=JSON.parse(event.data)}catch{return end('無効な同期データを受信しました。')}
    if(m?.v!==version||m.id!==id)return end('セッションが一致しません。');
    const valid=(...keys)=>fields(m,['v','id','type',...keys]);
    const received=now();
    if(m.type==='close'&&valid())return end('相手が接続を解除しました。',false);
    if(m.type==='hello'&&valid('revision')){
      if(m.revision!==revision)return end('教材または通信仕様の版が違います。全端末のアプリを更新してください。');
      remoteHello=true;handshake();return;
    }else if(m.type==='approve'&&valid()&&!main&&connected&&!approved){
      approved=true;measure();
    }else if(m.type==='measure'&&valid()&&!main&&approved&&!proposed){
      measure();
    }else if(m.type==='ping'&&valid('seq')&&connected&&Number.isSafeInteger(m.seq)&&m.seq>0){
      send('pong',{seq:m.seq,t1:received,t2:now()});
    }else if(m.type==='pong'&&valid('seq','t1','t2')&&connected&&Number.isFinite(m.t1)&&Number.isFinite(m.t2)){
      if(!pings.has(m.seq))return;
      if(approved)clock.sample(pings.get(m.seq),m.t1,m.t2,received);
      pings.delete(m.seq);
    }else if(m.type==='ready'&&valid('value','quality')&&connected&&approved&&typeof m.value==='boolean'&&
        ['waiting','missing','poor','ok'].includes(m.quality)){
      remoteReady=m.value;remoteQuality=m.quality;
    }else if(m.type==='control'&&valid('seq','data')&&!main&&approved&&audio&&clock.accurate(received)&&
      Number.isSafeInteger(m.seq)&&m.seq===incoming+1){
      try{
        const reserved=onControl(m.data);
        incoming=m.seq;
        if(reserved){
          proposed=m.seq;
          if(!send('ack',{seq:m.seq}))throw Error();
        }
      }catch{return end('同期指示を適用できないため停止しました。')}
    }else if(m.type==='ack'&&valid('seq')&&main&&approved&&awaiting&&m.seq===awaiting){
      if(onAck)onAck();
      else if(!commit())return end('同期予約を確定できないため停止しました。');
    }else if(m.type==='commit'&&valid('seq')&&!main&&approved&&proposed&&m.seq===proposed){
      proposed=0;onCommit?.();
    }else return end('未承認、互換性のない、または無効な同期データを拒否しました。');
    last=received;update();
  }
  function bind(dataChannel){
    channel=dataChannel;
    channel.onopen=()=>{
      if(greeted||closed)return;
      if(!send('hello',{revision}))return end(connectionError);
      greeted=true;handshake();
    };
    // Some browsers deliver an already open incoming channel.
    if(channel.readyState==='open')channel.onopen();
    channel.onmessage=receive;
    channel.onclose=()=>end(connected?'接続が閉じられたため、同期を停止しました。':connectionError,false);
    channel.onerror=()=>end(connected?'通信エラーで同期を停止しました。':connectionError);
  }
  if(main)bind(rtc.createDataChannel('ultra-tune-control',{ordered:true}));
  else rtc.ondatachannel=e=>{
    if(channel||e.channel.label!=='ultra-tune-control'||!e.channel.ordered)return end('通信チャンネルが一致しません。');
    bind(e.channel);
  };
  rtc.onconnectionstatechange=rtc.oniceconnectionstatechange=()=>{
    if([rtc.connectionState,rtc.iceConnectionState].some(s=>s==='failed'||s==='closed'))
      end(connected?'端末間の通信が切断されました。':connectionError,false);
    else if(connected){selectedPath();update()}
  };
  timer=setInterval(pulse,25);

  async function gather(description){
    await rtc.setLocalDescription(description);
    if(closed)throw Error('接続を中止しました。');
    if(rtc.iceGatheringState!=='complete'){
      await new Promise((resolve,reject)=>{
        const finish=error=>{
          clearTimeout(limit);rtc.removeEventListener('icegatheringstatechange',change);
          cancelGather=null;
          if(error)reject(error);else resolve();
        };
        const change=()=>{if(rtc.iceGatheringState==='complete')finish()};
        cancelGather=()=>finish(Error('接続を中止しました。'));
        const limit=setTimeout(()=>finish(Error('接続情報を収集できません。回線の制限や通信方法を確認してください。')),12000);
        rtc.addEventListener('icegatheringstatechange',change);change();
      });
    }
    const sdp=rtc.localDescription.sdp;
    const types=candidates(sdp);
    signalMode(sdp);
    if(sdp.length>8000)throw Error('通信候補が多すぎます。接続する回線を確認してください。');
    if(hasTurn&&!types.includes('relay'))gathering='中継候補なし。管理者指定の設定と有効期限を確認してください。';
    else if(iceServers.length&&!types.includes('srflx')&&!types.includes('relay'))
      gathering='端末の直接候補のみ。別回線では接続できない場合があります。';
    else gathering=types.includes('relay')?'中継候補あり':types.includes('srflx')?'STUN候補あり':'端末の直接候補あり';
    return sdp;
  }
  function startChecks(timeout){
    if(!connected){exchanged=true;deadline=now()+timeout}
  }
  async function offer(){
    pendingSince=now();
    const sdp=await gather(await rtc.createOffer());
    pendingSince=null;
    return encode({v:version,id,type:'offer',at:Date.now(),sdp});
  }
  async function answer(code){
    const offer=decodeSignal(code,'offer');checkRemote(offer.sdp);id=offer.id;
    pendingSince=now();
    let sdp;
    try{
      await rtc.setRemoteDescription({type:offer.type,sdp:offer.sdp});
      sdp=await gather(await rtc.createAnswer());
    }catch(error){
      end('接続情報を交換できません。'+error.message);
      throw error;
    }finally{pendingSince=null}
    startChecks(90000); // Allow the operator time to return the answer QR.
    return encode({v:version,id,type:'answer',at:Date.now(),sdp});
  }
  async function accept(code){
    const answer=decodeSignal(code,'answer');
    if(answer.id!==id)throw Error('別のセッションの応答コードです。');
    checkRemote(answer.sdp);
    pendingSince=now();
    try{await rtc.setRemoteDescription({type:answer.type,sdp:answer.sdp})}
    finally{pendingSince=null}
    startChecks(20000);
  }
  function commit(){
    if(!awaiting||!send('commit',{seq:awaiting}))return false;
    awaiting=0;onCommit?.();return true;
  }
  return {
    offer,answer,accept,close:end,ready,clock,commit,
    sessionTime:()=>now()+(main?0:clock.offset),
    localTime:at=>at-(main?0:clock.offset),
    approve(){if(main&&connected&&!approved){approved=true;send('approve');measure()}},
    remeasure(){if(main&&approved&&!awaiting&&send('measure'))measure()},
    get path(){return path},
    get gathering(){return gathering},
    get approved(){return approved},
    audioReady(value=true){audio=value;readyMessage();update()},
    control(data,reserve=false){
      if(!main||!ready()||awaiting||!send('control',{seq:sequence+1,data}))return false;
      sequence++;
      if(reserve)awaiting=sequence;
      return true;
    }
  };
}
