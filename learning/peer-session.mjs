const version=1, invitationMs=600_000, sessionMs=14_400_000, heartbeatMs=400, timeoutMs=2_000;
const tokenPattern=/^[0-9a-f]{32}$/;
const fields=(obj,names)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&
  Object.keys(obj).length===names.length&&names.every(key=>Object.hasOwn(obj,key));
const monotonic=()=>performance.now();
const token=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');

const median=values=>{
  const sorted=values.sort((a,b)=>a-b),mid=Math.floor(sorted.length/2);
  return sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2;
};
const within=(x,limit)=>Math.max(-limit,Math.min(limit,x));

export class PeerClock {
  constructor(){this.reset()}
  reset(){
    this.samples=[];this.offset=0;this.rtt=null;this.jitter=null;this.last=null;
    this.rate=0;this.recentRTT=0;this.rating='waiting';
  }
  sample(t0,t1,t2,t3){
    const rtt=t3-t0-(t2-t1), offset=(t1-t0+t2-t3)/2;
    if(!Number.isFinite(rtt)||!Number.isFinite(offset)||rtt< -2||rtt>500||t2<t1||t3<=t0||
       this.last!==null&&t3<=this.last)return false;
    if(this.last!==null&&t3-this.last>=1300)this.reset();
    this.samples=this.samples.filter(s=>s.at>t3-12000);
    this.samples.push({at:t3,rtt:Math.max(0,rtt),offset});
    const fastest=[...this.samples].sort((a,b)=>a.rtt-b.rtt).slice(0,7);
    this.rtt=fastest[0].rtt;
    // Track slow clock drift using separated groups. Do not extrapolate
    // an apparent step or a path change as a large oscillator error.
    const recent=this.samples.slice(-5);
    const earlier=this.samples.filter(s=>t3-s.at>=6000);
    if(earlier.length>=5){
      const center=list=>median(list.map(s=>s.offset));
      const date=list=>median(list.map(s=>s.at));
      const slope=(center(recent)-center(earlier))/(date(recent)-date(earlier));
      this.rate+=.08*(within(slope,.00025)-this.rate);
    }
    const estimate=s=>s.offset+(t3-s.at)*this.rate;
    const middle=median(fastest.map(estimate));
    const errors=fastest.map(s=>Math.abs(estimate(s)-middle)).sort((a,b)=>a-b);
    // With seven independent samples tolerate one isolated outlier only.
    this.jitter=errors[errors.length===7?5:errors.length-1];
    if(this.samples.length<=5)this.offset=middle;
    else{
      const elapsed=t3-this.last;
      this.offset+=elapsed*this.rate;
      this.offset+=within(middle-this.offset,Math.min(.9,elapsed*.0015));
    }
    this.last=t3;
    const matches=limit=>recent.filter(s=>Math.abs(estimate(s)-this.offset)<=limit).length;
    const delays=this.samples.slice(-10).map(s=>s.rtt).sort((a,b)=>a-b);
    this.recentRTT=delays[Math.ceil(delays.length*.9)-1];
    const stable=this.jitter<=20&&matches(20)>=3&&Math.abs(middle-this.offset)<=20;
    const caution=this.recentRTT>40||this.jitter>8||matches(20)<5;
    this.rating=recent.length<5?'waiting':stable?(caution?'caution':'ok'):
      this.jitter<=65&&matches(65)>=3?'check':'poor';
    return true;
  }
  get ready(){return this.rating==='ok'||this.rating==='caution'}
  accurate(at){return this.ready&&at-this.last<1300}
  // Extra time for the reservation round trip and the subsequent commit.
  get lead(){return Math.min(1.45,.9+Math.max(0,this.recentRTT-40)*.002)}
}

// Only local settings supply ICE servers. A remote SDP supplies candidates, never credentials for a server.
export function networkServers(mode,{url='',username='',credential=''}={}){
  if(mode==='direct')return [];
  const stun={urls:'stun:stun.cloudflare.com:3478'};
  if(mode==='stun'||mode==='auto'&&!url&&!username&&!credential)return [stun];
  const turn=url.trim().match(/^turn(s?):([a-z0-9.-]+|\[[a-f0-9:]+\])(?::(\d{1,5}))?(?:\?transport=(udp|tcp))?$/i);
  if(!['auto','turn'].includes(mode)||!turn||turn[3]&&!(+turn[3]>0&&+turn[3]<=65535)||turn[1]&&turn[4]?.toLowerCase()==='udp'||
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

export function createPeerSession({role,revision,onState,onControl,onAck,onCommit,onTick,onOutputChange,onJoined,onGroup,onRequest,now=monotonic,iceServers=[],auto=false}){
  let rtc;
  try{rtc=new RTCPeerConnection({iceServers,iceTransportPolicy:'all'})}
  catch{throw Error('端末間通信を開始できません。ブラウザの制限と通信方法の設定を確認してください。')}
  const main=role==='main', clock=new PeerClock();
  const initial=now(), pings=new Map();
  let channel, id=main?token():null, approved=false, audio=false, remoteReady=false;
  let connected=false, closed=false, last=0, latestPing=0, serial=0, incoming=0, sequence=0, timer;
  let lastRequest=-Infinity, proposed=0, awaiting=0, remoteQuality='waiting', measuringSince=0, unreadySince=null;
  let deadline=initial+invitationMs, exchanged=false, path='', gathering='', cancelGather, pendingSince=null;
  const hasTurn=iceServers.some(server=>/^turns?:/i.test(server.urls));
  const connectionError='端末間通信を確立できません。応答を返したか確認し、新しいQRで接続し直してください。'+
    '回線の制限やNATが原因の場合は、許可された同じWi-Fiを使うか、管理者に相談してください。';
  function checkRemote(sdp){
    const mode=signalMode(sdp);
    // A remote allocation is usable without owning a local TURN account.
    // Respect the explicit limits even when a link advertises more routes.
    if(mode!=='direct'&&!iceServers.length)
      throw Error('外部候補が含まれます。両端末を「直接通信のみ」にして新しいQRを交換してください。');
    if(mode==='turn'&&!auto&&!hasTurn)
      throw Error('中継候補が含まれます。中継が許可されていれば、接続を中止し「自動接続」でやり直してください。');
  }
  let nextStats=0,readingStats=false;
  async function selectedPath(){
    if(readingStats||closed)return;
    nextStats=now()+5000;
    readingStats=true;
    try{
      const selected=rtc.sctp?.transport?.iceTransport?.getSelectedCandidatePair?.();
      let types;
      if(selected){
        types=[selected.local.type,selected.remote.type];
      }else{
        if(!rtc.getStats)return;
        const stats=await rtc.getStats();
        if(closed)return;
        const values=[...stats.values()];
        const pair=stats.get(values.find(s=>s.type==='transport'&&s.selectedCandidatePairId)?.selectedCandidatePairId)
          ??values.find(s=>s.type==='candidate-pair'&&s.selected);
        types=[stats.get(pair?.localCandidateId)?.candidateType,stats.get(pair?.remoteCandidateId)?.candidateType];
      }
      path=types.includes('relay')?'TURN中継':types.every(t=>t==='host')?'直接通信（端末候補）':
        types.every(t=>['host','srflx','prflx'].includes(t))?'直接通信（NAT越え候補）':'';
    }catch{path=''} // Statistics are optional. Never infer the path from configuration.
    finally{readingStats=false}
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
    if(clock.samples.length>=5&&now()-clock.last<1300)return clock.rating;
    return now()-measuringSince<8000?'waiting':'missing';
  }
  const stable=q=>q==='ok'||q==='caution';
  const canProbe=q=>stable(q)||q==='check';
  const available=()=>!closed&&approved&&audio&&remoteReady&&fresh();
  const ready=()=>available()&&stable(quality())&&stable(remoteQuality);
  const canTest=()=>available()&&canProbe(quality())&&canProbe(remoteQuality);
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
    if(unreadySince!==null&&now()-unreadySince>=60000&&estimates.some(q=>!stable(q)))return status('timeout');
    if(estimates.includes('missing'))return status('missing');
    if(estimates.includes('poor'))return status('poor');
    if(estimates.includes('waiting'))return status('measuring');
    if(!audio||!remoteReady)return status('preparing');
    status(estimates.includes('check')?'check':'ready');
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
      // A bad estimate does not invalidate a live, authenticated channel.
      // Keep heartbeats and recovery active until disconnect or session expiry.
      else unreadySince??=at;
    }
    if(at-last>timeoutMs)return end('通信が途切れたため、同期を停止しました。',false);
    if(at-latestPing>=(approved&&clock.samples.length<7?200:heartbeatMs)){
      if(at>=nextStats)selectedPath();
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
    }else if(m.type==='request'&&valid('action')&&main&&approved&&['measure','test'].includes(m.action)){
      // Only the host may initiate reservations. Ignore duplicate or stale requests.
      if(fresh()&&received-lastRequest>=1000){
        lastRequest=received;
        onRequest?.(m.action);
      }
    }else if(m.type==='measure'&&valid()&&!main&&approved&&!proposed){
      measure();
    }else if(m.type==='ping'&&valid('seq')&&connected&&Number.isSafeInteger(m.seq)&&m.seq>0){
      send('pong',{seq:m.seq,t1:received,t2:now()});
    }else if(m.type==='pong'&&valid('seq','t1','t2')&&connected&&Number.isFinite(m.t1)&&Number.isFinite(m.t2)){
      if(!pings.has(m.seq))return;
      if(approved)clock.sample(pings.get(m.seq),m.t1,m.t2,received);
      pings.delete(m.seq);
    }else if(m.type==='ready'&&valid('value','quality')&&connected&&approved&&typeof m.value==='boolean'&&
        ['waiting','missing','poor','check','caution','ok'].includes(m.quality)){
      remoteReady=m.value;remoteQuality=m.quality;
    }else if(m.type==='joined'&&valid()&&main&&approved){
      onJoined?.();
    }else if(m.type==='group'&&valid('count','state')&&!main&&approved&&
        Number.isSafeInteger(m.count)&&m.count>=2&&m.count<=4&&['waiting','calibrating','attention','ready'].includes(m.state)){
      onGroup?.(m.count,m.state);
    }else if(m.type==='output'&&valid()&&main&&approved){
      onOutputChange?.();
    }else if(m.type==='control'&&valid('seq','data')&&!main&&approved&&audio&&fresh()&&
      // An untimed settings snapshot may arrive after the clock rating has
      // changed. The application validates it separately and cannot play it.
      (m.data?.kind==='snapshot'||(m.data?.kind==='test'?canProbe(quality()):clock.accurate(received)))&&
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
    // Non-trickle signaling. Give late srflx/relay candidates time to arrive.
    // A blocked server must not prevent a usable local exchange indefinitely.
    let partial=false;
    if(rtc.iceGatheringState!=='complete'){
      await new Promise((resolve,reject)=>{
        const finish=error=>{
          clearTimeout(limit);rtc.removeEventListener('icegatheringstatechange',change);
          cancelGather=null;
          if(error)reject(error);else resolve();
        };
        const change=()=>{if(rtc.iceGatheringState==='complete')finish()};
        cancelGather=()=>finish(Error('接続を中止しました。'));
        const limit=setTimeout(()=>{partial=true;finish()},hasTurn?12000:8000);
        rtc.addEventListener('icegatheringstatechange',change);change();
      });
    }
    const sdp=rtc.localDescription.sdp;
    const types=candidates(sdp);
    signalMode(sdp);
    if(sdp.length>8000)throw Error('通信候補が多すぎます。接続する回線を確認してください。');
    const labels={host:'端末',srflx:'STUN',relay:'TURN'};
    gathering='この端末の候補　'+Object.keys(labels).filter(t=>types.includes(t)).map(t=>labels[t]).join('・');
    if(partial)gathering+='（収集時間内の候補で試行）';
    if(hasTurn&&!types.includes('relay'))gathering+='。中継候補なし。設定と期限を確認してください。';
    else if(iceServers.length&&types.every(t=>t==='host'))gathering+='。別回線では接続できない場合があります。';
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
    offer,answer,accept,close:end,ready,canTest,clock,commit,
    get caution(){return quality()==='caution'||remoteQuality==='caution'},
    // UI coordination only. These messages cannot reserve, acknowledge or start playback.
    joined:()=>!main&&approved&&send('joined'),
    group:(count,state)=>main&&approved&&send('group',{count,state}),
    outputChanged(){if(!main&&approved)send('output')},
    sessionTime:()=>now()+(main?0:clock.offset),
    localTime:at=>at-(main?0:clock.offset),
    approve(){if(main&&connected&&!approved){approved=true;send('approve');measure()}},
    request(action){return !main&&approved&&fresh()&&['measure','test'].includes(action)&&send('request',{action})},
    remeasure(){
      if(!main||!approved||awaiting||!fresh()||!send('measure'))return false;
      measure();return true;
    },
    get path(){return path},
    get gathering(){return gathering},
    get approved(){return approved},
    audioReady(value=true){audio=value;readyMessage();update()},
    control(data,reserve=false){
      if(!main||!(reserve&&data?.kind==='test'?canTest():ready())||awaiting||!send('control',{seq:sequence+1,data}))return false;
      sequence++;
      if(reserve)awaiting=sequence;
      return true;
    }
  };
}
