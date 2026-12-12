const version=1, invitationMs=600_000, sessionMs=14_400_000, heartbeatMs=400, timeoutMs=2_000;
const tokenPattern=/^[0-9a-f]{32}$/;
const fields=(obj,names)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&
  Object.keys(obj).length===names.length&&names.every(key=>Object.hasOwn(obj,key));
const monotonic=()=>performance.now();
const token=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');

export class PeerClock {
  constructor(){this.samples=[];this.offset=0;this.rtt=null;this.jitter=null;this.last=null}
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
  get ready(){return this.samples.length>=5&&this.rtt<=100&&this.jitter<=20}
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
    (data.sdp.match(/^a=candidate:.*$/gm)||[]).some(line=>!/ typ host(?:\s|$)/.test(line)))
    throw Error('接続コードの種類、有効期限、または通信情報を確認してください。');
  return data;
}

export function createPeerSession({role,revision,onState,onControl,onAck,onCommit,onTick,now=monotonic}){
  const rtc=new RTCPeerConnection({iceServers:[]}), main=role==='main', clock=new PeerClock();
  const initial=now(), pings=new Map();
  let channel, id=main?token():null, approved=false, audio=false, remoteReady=false;
  let connected=false, closed=false, last=0, latestPing=0, serial=0, incoming=0, sequence=0, timer;
  let proposed=0, awaiting=0;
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
    closed=true;clearInterval(timer);channel?.close();rtc.close();
    status('closed',message);
  }
  const fresh=()=>connected&&now()-last<1_300&&rtc.connectionState==='connected';
  const ready=()=>!closed&&approved&&audio&&remoteReady&&fresh()&&(main||clock.ready);
  function readyMessage(){
    if(approved)send('ready',{value:audio&&(main||clock.ready)});
  }
  function update(){
    if(!approved)return status(connected?'approval':'connecting');
    if(!fresh())return status('unstable');
    status(ready()?'ready':'preparing');
  }
  function pulse(){
    const at=now();
    if(at-initial>(connected?sessionMs:invitationMs))return end('セッションの有効期限が切れました。');
    if(!connected)return;
    if(at-last>timeoutMs)return end('通信が途切れたため、同期を停止しました。',false);
    if(at-latestPing>=heartbeatMs){
      latestPing=at;pings.set(++serial,at);
      for(const [key,start] of pings)if(at-start>timeoutMs)pings.delete(key);
      if(!send('ping',{seq:serial}))return end('信号を送れないため、同期を停止しました。');
      readyMessage();
    }
    update();onTick?.();
  }
  function receive(event){
    if(closed||typeof event.data!=='string'||event.data.length>8_192)return end('無効な同期データを受信しました。');
    let m;
    try{m=JSON.parse(event.data)}catch{return end('無効な同期データを受信しました。')}
    if(m?.v!==version||m.id!==id)return end('セッションが一致しません。');
    const valid=(...keys)=>fields(m,['v','id','type',...keys]);
    const received=now();
    if(m.type==='close'&&valid())return end('相手が接続を解除しました。',false);
    if(m.type==='hello'&&valid('revision')&&m.revision===revision){
      if(!connected){connected=true;last=received;update();pulse()}
    }else if(m.type==='approve'&&valid()&&!main&&connected&&!approved){
      approved=true;readyMessage();
    }else if(m.type==='ping'&&valid('seq')&&connected&&Number.isSafeInteger(m.seq)&&m.seq>0){
      send('pong',{seq:m.seq,t1:received,t2:now()});
    }else if(m.type==='pong'&&valid('seq','t1','t2')&&connected&&Number.isFinite(m.t1)&&Number.isFinite(m.t2)){
      if(!pings.has(m.seq))return;
      clock.sample(pings.get(m.seq),m.t1,m.t2,received);pings.delete(m.seq);
    }else if(m.type==='ready'&&valid('value')&&connected&&approved&&typeof m.value==='boolean'){
      remoteReady=m.value;
    }else if(m.type==='control'&&valid('seq','data')&&!main&&approved&&audio&&clock.ready&&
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
    channel.onopen=()=>{send('hello',{revision});pulse()};
    channel.onmessage=receive;
    channel.onclose=()=>end('接続が閉じられたため、同期を停止しました。',false);
    channel.onerror=()=>end('通信エラーで同期を停止しました。');
  }
  if(main)bind(rtc.createDataChannel('ultra-tune-control',{ordered:true}));
  else rtc.ondatachannel=e=>{
    if(channel||e.channel.label!=='ultra-tune-control'||!e.channel.ordered)return end('通信チャンネルが一致しません。');
    bind(e.channel);
  };
  rtc.onconnectionstatechange=()=>{
    if(['failed','closed'].includes(rtc.connectionState))end('端末間の通信が切断されました。',false);
    else if(connected)update();
  };
  timer=setInterval(pulse,25);

  async function gather(description){
    await rtc.setLocalDescription(description);
    if(rtc.iceGatheringState==='complete'){
      if(!/^a=candidate:/m.test(rtc.localDescription.sdp))throw Error('直接接続の候補がありません。');
      return rtc.localDescription.sdp;
    }
    return new Promise((resolve,reject)=>{
      const done=()=>{
        clearTimeout(limit);rtc.removeEventListener('icegatheringstatechange',change);
        const sdp=rtc.localDescription?.sdp;
        if(!closed&&rtc.iceGatheringState==='complete'&&/^a=candidate:/m.test(sdp??''))resolve(sdp);
        else reject(Error('直接接続の候補を取得できません。同じネットワークでお試しください。'));
      };
      const change=()=>{if(rtc.iceGatheringState==='complete')done()};
      const limit=setTimeout(done,6_000);
      rtc.addEventListener('icegatheringstatechange',change);change();
    });
  }
  async function offer(){
    const sdp=await gather(await rtc.createOffer());
    return encode({v:version,id,type:'offer',at:Date.now(),sdp});
  }
  async function answer(code){
    const offer=decodeSignal(code,'offer');id=offer.id;
    await rtc.setRemoteDescription({type:offer.type,sdp:offer.sdp});
    const sdp=await gather(await rtc.createAnswer());
    return encode({v:version,id,type:'answer',at:Date.now(),sdp});
  }
  async function accept(code){
    const answer=decodeSignal(code,'answer');
    if(answer.id!==id)throw Error('別のセッションの応答コードです。');
    await rtc.setRemoteDescription({type:answer.type,sdp:answer.sdp});
  }
  function commit(){
    if(!awaiting||!send('commit',{seq:awaiting}))return false;
    awaiting=0;onCommit?.();return true;
  }
  return {
    offer,answer,accept,close:end,ready,clock,commit,
    sessionTime:()=>now()+(main?0:clock.offset),
    localTime:at=>at-(main?0:clock.offset),
    approve(){if(main&&connected&&!approved){approved=true;send('approve');readyMessage();update()}},
    audioReady(value=true){audio=value;readyMessage();update()},
    control(data,reserve=false){
      if(!main||!ready()||awaiting||!send('control',{seq:sequence+1,data}))return false;
      sequence++;
      if(reserve)awaiting=sequence;
      return true;
    }
  };
}
