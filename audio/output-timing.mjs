// Convert a target on the local performance clock to Web Audio exactly once.
// getOutputTimestamp already includes output buffering.
export function outputTiming(ctx,now){
  const current=ctx.currentTime;
  try{
    const stamp=ctx.getOutputTimestamp?.();
    if(stamp?.contextTime>0&&stamp.performanceTime>0&&Math.abs(now-stamp.performanceTime)<500){
      const audible=stamp.contextTime+(now-stamp.performanceTime)/1000;
      const lag=(current-audible)*1000;
      if(lag>=-20&&lag<1000)return {now,audible,lag,source:'出力時刻'};
    }
  }catch{/* Some devices cannot supply timestamps while changing outputs. */}
  const values=[ctx.baseLatency,ctx.outputLatency].filter(n=>Number.isFinite(n)&&n>0);
  const latency=values.reduce((sum,n)=>sum+n,0);
  return {now,audible:current-latency,lag:latency*1000,source:values.length?'ブラウザーの遅延値':'出力遅延は取得不可'};
}
