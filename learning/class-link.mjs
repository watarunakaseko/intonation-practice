// A common invitation contains a verification key only. Each peer gets its
// own signed WebRTC answer. Sign the exact original offer as well as the answer.
import {signalMode,PeerClock} from './peer-session.mjs?v=ready198';
export {PeerClock};
const b64=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const raw=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
const encode=obj=>b64(new TextEncoder().encode(JSON.stringify(obj)));
const decode=s=>JSON.parse(new TextDecoder().decode(raw(s)));
const keyType={name:'ECDSA',namedCurve:'P-256'}, signing={name:'ECDSA',hash:'SHA-256'};
const id=()=>b64(crypto.getRandomValues(new Uint8Array(16)));
const lifetime=4*3600000, pairTime=300000;
function check(ok){if(!ok)throw Error('授業・コードの種類・有効期限・端末の日時を確認してください。')}
export async function createRoom(){
  const keys=await crypto.subtle.generateKey(keyType,false,['sign','verify']);
  const room={id:id(),end:Date.now()+lifetime,key:b64(await crypto.subtle.exportKey('raw',keys.publicKey))};
  const url=new URL('./',location.href);url.hash='classroom='+encode(room);
  return {...room,url:url.href,sign:keys.privateKey};
}
export async function readRoom(fragment){
  check(fragment.startsWith('#classroom=')&&fragment.length<500);
  const r=decode(fragment.slice(11));
  check(/^[\w-]{22}$/.test(r.id)&&Number.isSafeInteger(r.end)&&r.end>Date.now()&&r.end-Date.now()<lifetime+pairTime);
  return {id:r.id,end:r.end,verify:await crypto.subtle.importKey('raw',raw(r.key),keyType,false,['verify'])};
}
function packet(room,code,kind){
  check(room.end>Date.now()&&code.length<14000&&/^UTR1\.[\w-]+$/.test(code));
  const d=decode(code.slice(5));
  check(d.room===room.id&&d.kind===kind&&['display','student'].includes(d.role)&&/^[\w-]{22}$/.test(d.id)&&
    Number.isSafeInteger(d.at)&&Math.abs(Date.now()-d.at)<pairTime&&typeof d.sdp==='string'&&d.sdp.length<=8000&&
    (d.sdp.match(/^m=/gm)||[]).length===1&&/^m=application /m.test(d.sdp)&&!/\r(?!\n)/.test(d.sdp)&&signalMode(d.sdp)==='direct');
  return d;
}
function channel(room,role,callbacks){
  const pc=new RTCPeerConnection({iceServers:[]});
  let data,closed=false,deadline=Date.now()+pairTime,budget=0,epoch=0;
  const peer={role,open:false,clock:new PeerClock(),last:0,close,pc,
    send(obj){
      if(closed||data?.readyState!=='open'||data.bufferedAmount>65536)return false;
      try{data.send(JSON.stringify(obj));return true}catch{return false}
    },
    async local(desc){
      await pc.setLocalDescription(desc);
      if(pc.iceGatheringState!=='complete')await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('通信候補の収集が終わりません。接続をやり直してください。')),8000);
        pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==='complete'){clearTimeout(timer);resolve()}};
      });
      const {sdp}=pc.localDescription;
      check(!closed&&signalMode(sdp)==='direct');
      return sdp;
    },
    connectedSoon(){deadline=Date.now()+30000}
  };
  function close(reason=''){
    if(closed)return;
    closed=true;peer.open=false;clearInterval(timer);data?.close();pc.close();callbacks.close?.(peer,reason);
  }
  function bind(dc){
    if(closed||data||dc.label!=='class-v1'){dc.close();return}
    data=dc;
    dc.onopen=()=>{
      if(closed)return;
      peer.open=true;peer.last=performance.now();callbacks.open?.(peer);
    };
    dc.onclose=()=>close('通信切断');
    dc.onmessage=({data})=>{
      if(!peer.open)return;
      if(typeof data!=='string'||data.length>2048)return close('通信形式エラー');
      const time=performance.now();
      if(time-epoch>1000){epoch=time;budget=0}
      if(++budget>60)return close('通信量超過');
      let msg;
      try{msg=JSON.parse(data)}catch{return close('通信形式エラー')}
      if(!msg||typeof msg.type!=='string')return;
      if(room.sign&&msg.type==='ping'&&Number.isFinite(msg.t0)){
        peer.last=time;peer.send({type:'pong',t0:msg.t0,t1:time,t2:performance.now()});
      }else if(!room.sign&&msg.type==='pong'){
        if(msg.t0>time-1200&&msg.t0<=time&&peer.clock.sample(msg.t0,msg.t1,msg.t2,time))peer.last=time;
      }else callbacks.message?.(peer,msg);
    };
  }
  if(room.sign)pc.ondatachannel=e=>bind(e.channel);
  else bind(pc.createDataChannel('class-v1'));
  pc.onconnectionstatechange=()=>{if(pc.connectionState==='failed')close('接続失敗')};
  const timer=setInterval(()=>{
    if(Date.now()>=room.end)return close('授業期限切れ');
    if(!peer.open){if(Date.now()>deadline)close('接続時間切れ');return}
    const now=performance.now();
    if(now-peer.last>12000)return close('通信切断');
    if(!room.sign)peer.send({type:'ping',t0:now});
  },350);
  return peer;
}
const signed=(request,sdp)=>new TextEncoder().encode(JSON.stringify([request,sdp]));
export async function requestLink(room,role,callbacks){
  check(room.verify&&room.end>Date.now());
  const peer=channel(room,role,callbacks);
  try{
    const key=id(),sdp=await peer.local(await peer.pc.createOffer());
    peer.code='UTR1.'+encode({room:room.id,kind:'request',role,id:key,at:Date.now(),sdp});
    peer.accept=async code=>{
      const a=packet(room,code,'reply');
      check(a.id===key&&a.role===role&&await crypto.subtle.verify(signing,room.verify,raw(a.signature),signed(peer.code,a.sdp)));
      await peer.pc.setRemoteDescription({type:'answer',sdp:a.sdp});peer.connectedSoon();
    };
    return peer;
  }catch(e){peer.close();throw e}
}
export async function answerLink(room,code,allow,callbacks){
  const d=packet(room,code,'request');check(room.sign);allow(d.role,d.id);
  const peer=channel(room,d.role,callbacks);
  try{
    await peer.pc.setRemoteDescription({type:'offer',sdp:d.sdp});
    const sdp=await peer.local(await peer.pc.createAnswer());
    const signature=b64(await crypto.subtle.sign(signing,room.sign,signed(code,sdp)));
    peer.code='UTR1.'+encode({...d,kind:'reply',sdp,signature});
    return peer;
  }catch(e){peer.close();throw e}
}
export function smallestGroup(groups,peers){
  const counts=new Map(groups.map(g=>[g,0]));
  for(const p of peers)if(counts.has(p.group))counts.set(p.group,counts.get(p.group)+1);
  return groups.reduce((a,b)=>counts.get(a)<=counts.get(b)?a:b);
}
export function validStart(msg,last,clock,now){
  return Number.isSafeInteger(msg.id)&&msg.id>last&&Number.isFinite(msg.at)&&clock.accurate(now)&&
    msg.at-clock.offset>now+250&&msg.at-clock.offset<=now+4000;
}
