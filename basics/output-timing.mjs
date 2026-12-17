export {outputTiming} from '../audio/output-timing.mjs?v=199';

export const slots=[0,.56,1.18,1.76], gap=.25;
export const probeDuration=2.45;

// Opposite sweeps, spaced so that each speaker can be recognized separately.
// Both arrive at one microphone. Common input latency cancels in a difference.
export function sweep(rate,guest){
  const samples=new Float32Array(Math.round(rate*.024));
  const start=guest?3300:900,slope=(guest?-2400:2400)/.024;
  for(let i=0;i<samples.length;i++){
    const t=i/rate;
    samples[i]=.16*Math.sin(Math.PI*i/samples.length)**2*Math.sin(2*Math.PI*(start*t+slope*t*t/2));
  }
  return samples;
}

function detect(pcm,rate,reference,expected){
  const stride=Math.max(1,Math.floor(rate/16000));
  const left=Math.round((expected-.11)*rate),right=Math.round((expected+.23)*rate);
  if(left<0||right+reference.length>pcm.length)return null;
  const scores=[];
  let energy=0,peak=0,peakAt=0,similarity=0;
  for(let j=0;j<reference.length;j+=stride)energy+=reference[j]**2;
  for(let i=left;i<=right;i+=stride){
    let cross=0,power=0;
    for(let j=0;j<reference.length;j+=stride){
      const v=pcm[i+j];
      cross+=v*reference[j];power+=v*v;
    }
    const score=Math.abs(cross)/energy;
    scores.push(score);
    if(score>peak){
      peak=score;peakAt=i;
      similarity=Math.abs(cross)/Math.sqrt(power*energy);
    }
  }
  if(peak<.015||similarity<.62)return null;
  // Reject competing echoes or a noisy window instead of choosing the loudest arrival.
  let sum=0;
  for(let k=0;k<scores.length;k++){
    if(Math.abs(left+k*stride-peakAt)<rate*.004)continue;
    if(scores[k]>peak*.42)return null;
    sum+=scores[k]**2;
  }
  return Math.sqrt(sum/scores.length)<peak*.08?peakAt/rate:null;
}

export function soundDifference(pcm,rate,origin){
  if(!Number.isFinite(rate)||rate<16000||rate>192000||!Number.isFinite(origin)||
    pcm.some(n=>!Number.isFinite(n)||Math.abs(n)>.98))return null;
  const host=sweep(rate,false),guest=sweep(rate,true),diffs=[];
  for(const start of slots){
    const a=detect(pcm,rate,host,origin+start);
    const b=detect(pcm,rate,guest,origin+start+gap);
    if(a===null||b===null)return null;
    diffs.push((b-a-gap)*1000);
  }
  diffs.sort((a,b)=>a-b);
  if(diffs[3]-diffs[0]>3)return null;
  return (diffs[1]+diffs[2])/2;
}

export function trialShift(before){
  return Number.isFinite(before)&&Math.abs(before)>=4&&Math.abs(before)<=80?Math.round(before):0;
}

export function verifiedShift(before,after){
  if(!Number.isFinite(after)||Math.abs(after)>Math.min(4,Math.abs(before)/2))return 0;
  return trialShift(before);
}
