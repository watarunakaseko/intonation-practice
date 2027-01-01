import {outputTiming,soundDifference,slots,gap,sweep,trialShift,verifiedShift} from './output-timing.mjs?v=199';

// One host microphone and two speakers only. No input data, analysis results
// or correction values are exchanged. The peer only schedules its own tones.
export function calibration(adapter,{schedule,eligible,refresh}){
  let run=null,correction=0,review=false,message='',observed=null;
  const voices=new Set();
  const timing=()=>outputTiming(adapter.audioContext(),performance.now());
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const closeInput=job=>{
    if(!job.capture)return;
    adapter.discardCapture(job.capture);
    job.capture.cap.chunks.length=0;
    job.capture=null;
  };
  function reset(reason=''){
    correction=0;review=Boolean(reason);message=reason;observed=null;
    if(run){
      clearTimeout(run.limit);
      run.controller.abort();
      closeInput(run);run=null;
    }
    for(const voice of voices)try{voice.stop()}catch{}
    voices.clear();globalThis.UTScreenWake?.('probe',false);
  }
  function play(at,follower){
    if(!follower&&!run)return;
    const ctx=adapter.audioContext();
    const samples=sweep(ctx.sampleRate,follower);
    const buffer=ctx.createBuffer(1,samples.length,ctx.sampleRate);
    buffer.copyToChannel(samples,0);
    if(!follower)run.origin=at;
    const offset=follower?gap:run.trial/1000;
    for(const start of slots){
      const voice=ctx.createBufferSource();
      voice.buffer=buffer;voice.connect(adapter.probeOutput());
      voice.onended=()=>{voice.disconnect();voices.delete(voice);globalThis.UTScreenWake?.('probe',voices.size)};
      voices.add(voice);voice.start(at+start+offset);
      globalThis.UTScreenWake?.('probe',true);
    }
  }
  function check(job){
    if(job!==run||!eligible()||job.capture?.stream.getAudioTracks()[0]?.readyState==='ended')
      throw Error('測定条件が変わりました。');
    if(job.baseline&&Math.abs(timing().lag-job.baseline.lag)>20)
      throw Error('測定中に出力遅延が変わりました。');
  }
  async function round(job,trial,retry=true){
    check(job);
    job.trial=trial;job.origin=null;
    const seconds=schedule();
    if(!seconds)throw Error('測定音を予約できません。');
    await wait((seconds+2.65)*1000);
    check(job);
    if(job.origin===null)throw Error('測定音を確認できません。');
    const {cap}=job.capture;
    const start=Math.floor((job.origin-.18)*cap.rate),length=Math.round(2.5*cap.rate);
    // Worklet blocks arrive asynchronously, including after an input switch.
    const deadline=performance.now()+1000;
    while(performance.now()<deadline){
      const last=cap.chunks.at(-1);
      if(last&&last.frame+last.data.length>=start+length)break;
      await wait(40);check(job);
    }
    const {pcm,coverage}=adapter.captureWindow(cap,start,length);
    cap.chunks.length=0;
    if(coverage!==length){
      pcm.fill(0);
      if(!retry)throw Error('マイク入力に欠落があります。');
      // Discard the entire incomplete series. Repeat at most once per round
      // under the original permission and deadline, without combining samples.
      message=trial?'入力が途切れたため、仮補正後の4組を測り直します。':
        '入力が途切れたため、補正前の4組を測り直します。';
      refresh();
      return round(job,trial,false);
    }
    const delta=soundDifference(pcm,cap.rate,job.origin-start/cap.rate);
    pcm.fill(0);
    if(delta===null)throw Error('音を識別できないか、反響やばらつきが大きすぎます。');
    return delta;
  }
  async function start(){
    if(run||!eligible())return;
    reset('ホストのマイク使用を許可してください。');
    const job=run={controller:new AbortController()};
    const original=timing();
    job.limit=setTimeout(()=>{
      if(run===job){reset('時間切れのため補正していません。');refresh()}
    },25000);
    refresh();
    try{
      try{job.capture=await adapter.capture(job.controller.signal)}
      catch{throw Error('マイクを利用できません。許可を確認してください。')}
      if(run!==job){closeInput(job);return}
      const track=job.capture.stream.getAudioTracks()[0];
      if(job.capture.cap.method!=='worklet'||!track||track.getSettings?.().echoCancellation)
        throw Error('この端末では測定に必要なマイク入力を取得できません。');
      await wait(450);
      check(job);
      job.baseline=timing();
      if(Math.abs(original.lag-job.baseline.lag)>20)throw Error('マイク使用時に出力遅延が変わりました。');
      message='2台の測定音を4組ずつ比べています。静かにお待ちください。';refresh();
      const before=await round(job,0),trial=trialShift(before);
      if(!trial){
        if(Math.abs(before)<4){review=false;message='測定した差は4 ms未満です。追加補正はしていません。';return}
        throw Error('測定した差が自動補正の範囲を超えました。');
      }
      message='試しに補正して、もう一度4組の音を測っています。';refresh();
      const after=await round(job,trial);
      closeInput(job);
      await wait(500);
      check(job);
      if(Math.abs(original.lag-timing().lag)>20)throw Error('マイク終了時に出力遅延が変わりました。');
      correction=verifiedShift(before,after);
      if(!correction)throw Error('再測定で十分な改善を確認できません。');
      review=false;
      message='測定位置での差 '+Math.abs(before).toFixed(1)+' → '+Math.abs(after).toFixed(1)+
        ' ms。ホストに '+(correction>0?'+':'')+correction+' ms を適用しました。出力先を変えたら再測定してください。';
    }catch(error){
      if(job===run)message=error.message+' 自動補正は適用していません。手動補正も使えます。';
    }finally{
      clearTimeout(job.limit);
      closeInput(job);
      if(run===job){run=null;refresh()}
    }
  }
  return {start,play,reset,timing,
    get needsReview(){return review&&!run},
    get running(){return Boolean(run)},get value(){return correction},get message(){return message},
    observe(){
      const lag=timing().lag;
      const changed=observed!==null&&Math.abs(lag-observed)>25;
      if(observed===null||changed)observed=lag;
      return changed;
    }
  };
}
