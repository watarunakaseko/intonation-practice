import {decodeSignal,signalMode} from './peer-session.mjs?v=ready197';

export const signalHash='#ut-sync=';
const maxCodeLength=12_000;
const linkError='接続リンクを確認してください。期限が切れた場合はメイン端末で作り直してください。';
const appRoot=url=>new URL('.',url);
const bytes=encoded=>Uint8Array.from(atob(encoded.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
const base64=raw=>btoa(String.fromCharCode(...raw)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');

export async function signalLink(code,type,base){
  const data=decodeSignal(code,type);
  const raw=code.slice(4);
  let payload='r'+raw;
  if(typeof CompressionStream==='function'){
    try{
      const stream=new Blob([bytes(raw)]).stream().pipeThrough(new CompressionStream('deflate'));
      const packed=base64(new Uint8Array(await new Response(stream).arrayBuffer()));
      if(packed.length<raw.length)payload='z'+packed;
    }catch{}
  }
  const url=appRoot(base);
  url.hash=signalHash+type+'.'+payload;
  return {url:url.href,id:data.id};
}

export async function readSignal(input,base,expected){
  const value=input.trim();
  if(value.length>maxCodeLength+512)throw Error(linkError);
  if(value.startsWith('UT1.')||!value.includes('#')){
    const {id,type}=decodeSignal(value,expected);
    return {code:value,type,id};
  }
  let url;
  try{url=new URL(value,base)}catch{throw Error(linkError)}
  const root=appRoot(base);
  if(url.origin!==root.origin||![root.pathname,root.pathname+'index.html'].includes(url.pathname)||
     url.username||url.password||!url.hash.startsWith(signalHash))throw Error(linkError);
  const match=/^(offer|answer)\.([rz])([A-Za-z0-9_-]+)$/.exec(url.hash.slice(signalHash.length));
  if(!match||expected&&match[1]!==expected)throw Error(linkError);
  const [,type,format,payload]=match;
  let code;
  try{
    if(format==='r')code='UT1.'+payload;
    else{
      const stream=new Blob([bytes(payload)]).stream().pipeThrough(new DecompressionStream('deflate'));
      const reader=stream.getReader();
      const raw=new Uint8Array(maxCodeLength);
      let length=0;
      while(true){
        const {value,done}=await reader.read();
        if(done)break;
        if(length+value.length>raw.length){await reader.cancel();throw Error()}
        raw.set(value,length);length+=value.length;
      }
      code='UT1.'+base64(raw.subarray(0,length));
    }
  }catch{throw Error(linkError)}
  // Validate expiry and all SDP fields before a link reaches the UI or a peer.
  const data=decodeSignal(code,type);
  return {code,type,id:data.id,mode:signalMode(data.sdp)};
}

function answerChannel(id){
  if(typeof BroadcastChannel!=='function')return null;
  try{return new BroadcastChannel('ut-basics-answer-'+id)}catch{return null}
}

export function receiveAnswers(id,accept){
  const channel=answerChannel(id);
  if(!channel)return ()=>{};
  channel.onmessage=async ({data})=>{
    if(data?.type!=='answer'||typeof data.code!=='string')return;
    if(await accept(data.code))channel.postMessage({type:'received'});
  };
  return ()=>channel.close();
}

export function forwardAnswer({id,code}){
  const channel=answerChannel(id);
  if(!channel)return Promise.resolve(false);
  return new Promise(resolve=>{
    function finish(accepted){clearTimeout(timer);channel.close();resolve(accepted)}
    const timer=setTimeout(()=>finish(false),2500);
    channel.onmessage=({data})=>{if(data?.type==='received')finish(true)};
    channel.postMessage({type:'answer',code});
  });
}
