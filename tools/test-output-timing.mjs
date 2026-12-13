// Synthetic audio only. No microphone, files, RTC or external services.
import assert from 'node:assert/strict';
import {outputTiming,sweep,slots,gap,soundDifference,trialShift,verifiedShift} from '../basics/output-timing.mjs';
import {calibration} from '../basics/calibration.mjs';

const context={currentTime:12,baseLatency:.01,outputLatency:.03,
  getOutputTimestamp:()=>({contextTime:11.885,performanceTime:970})};
assert(Math.abs(outputTiming(context,1000).audible-11.915)<1e-6); // No second 40 ms adjustment.
assert.equal(outputTiming(context,2000).audible,11.96);
assert.equal(outputTiming({...context,getOutputTimestamp(){throw Error()}},1000).audible,11.96);
assert.equal(outputTiming({currentTime:12},1000).audible,12);

const origin=.18;
function recording(rate,lag,shift=0,{input=.038,echo=0,drop=false,noise=.001}={}){
  let seed=37;
  const pcm=Float32Array.from({length:Math.round(rate*2.5)},()=>{
    seed=(seed*16807)%2147483647;
    return (seed/2147483647-.5)*noise;
  });
  for(const [i,start] of slots.entries()){
    for(const follower of [false,true]){
      if(drop&&follower&&i===2)continue;
      const time=origin+start+input+(follower?gap+(Array.isArray(lag)?lag[i]:lag)/1000:shift/1000);
      const at=Math.round(time*rate),pulse=sweep(rate,follower);
      for(let j=0;j<pulse.length;j++){
        pcm[at+j]+=pulse[j]*.6;
        pcm[at+j+Math.round(.014*rate)]+=pulse[j]*echo;
      }
    }
  }
  return pcm;
}
for(const rate of [44100,48000]){
  const read=(...args)=>soundDifference(recording(rate,...args),rate,origin);
  for(const lag of [-29.1,18.4,37.5]){
    const before=read(lag,0,{input:.08,echo:.1});
    assert(Math.abs(before-lag)<.25);
    const shift=trialShift(before);
    const after=read(lag,shift,{input:.11});
    assert(Math.abs(after)<.7);
    assert.equal(verifiedShift(before,after),shift);
    assert.equal(trialShift(after),0);
    console.log('PASS simulated acoustic difference',rate,'Hz',before.toFixed(2),'->',after.toFixed(2),'ms');
  }
  assert.equal(read(15,0,{echo:.5}),null);
  assert.equal(read(15,0,{noise:.55}),null);
  assert.equal(read(15,0,{drop:true}),null);
  assert.equal(read([19,5,20,4]),null);
  assert.equal(soundDifference(new Float32Array(rate*3),rate,origin),null);
}
for(const after of [null,Infinity,12,21,-10])assert.equal(verifiedShift(20,after),0);
assert.equal(trialShift(110),0);
assert.equal(trialShift(null),0);

// Exercise the same two-round lifecycle as the host, including cancellation,
// verification failure and replacement of an existing correction.
const timeout=globalThis.setTimeout;
globalThis.setTimeout=(fn,ms)=>ms===25000?null:timeout(fn,0);
try{
  let verified=true,failed=false,cleanups=0,rounds=0,resolveInput;
  const starts=[];
  const ctx={sampleRate:48000,currentTime:6,createBuffer:()=>({copyToChannel(){}}),
    createBufferSource:()=>({connect(){},disconnect(){},start(at){starts.push(at);this.onended()},stop(){}})};
  let cap,missing=0;
  function input(){
    cap={rate:ctx.sampleRate,method:'worklet',chunks:[]};
    return {cap,stream:{getAudioTracks:()=>[{readyState:'live'}]}};
  }
  const adapter={audioContext:()=>ctx,probeOutput:()=>null,discardCapture:()=>cleanups++,
    capture:async()=>{if(failed)throw Error();return input()},
    captureWindow(cap,start,length){
      const shift=(starts.at(-4)-6)*1000;
      const pcm=recording(cap.rate,23,verified?shift:0);
      if(missing>0){missing--;return {pcm,coverage:length-128}}
      return {pcm,coverage:length};
    }};
  const trial=calibration(adapter,{refresh(){},eligible:()=>true,schedule(){
    rounds++;cap.chunks.push({frame:9*ctx.sampleRate,data:[]});trial.play(6,false);return .9;
  }});
  await trial.start();
  assert.equal(trial.value,23);
  await trial.start();
  assert.equal(trial.value,23);
  verified=false;
  await trial.start();
  assert.equal(trial.value,0);assert.match(trial.message,/改善/);
  assert.equal(cleanups,3);
  verified=true;missing=1;rounds=0;
  await trial.start();
  assert.equal(rounds,3);assert.equal(trial.value,23);
  missing=2;rounds=0;
  await trial.start();
  assert.equal(rounds,2);assert.equal(trial.value,0);assert.match(trial.message,/欠落/);
  failed=true;
  await trial.start();
  assert.equal(trial.value,0);assert.match(trial.message,/許可/);
  adapter.capture=()=>new Promise(resolve=>{resolveInput=resolve});
  const pending=trial.start();
  trial.reset();resolveInput(input());await pending;
  assert.equal(cleanups,6);assert(!trial.running);assert.equal(trial.value,0);
}finally{globalThis.setTimeout=timeout}
console.log('PASS reject unreliable input, permission denial, cancellation, no double application and rollback');
