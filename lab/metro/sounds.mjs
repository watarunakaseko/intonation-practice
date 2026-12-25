// ID, name, principal Hz, attack / hold / decay constant / length (ms),
// secondary modes [frequency ratio, amplitude], impact noise, initial pitch bend.
// Each entry describes one short impact. IDs are permanent, independent of order.
const designs = [
  ['S01','電子・点',1150,.5,2,5,26,[],0,0],
  ['S02','電子・芯',1900,.8,16,8,52,[],0,0],
  ['S03','電子・高域',3450,.35,7,4,26,[],0,0],
  ['S04','電子・針',4850,.25,1,3,18,[],0,.04],
  ['S05','電子・角',1450,.6,10,8,44,[[3,.22],[5,.07]],0,0],
  ['S06','電子・下降',2300,.4,3,7,34,[[2,.18]],0,.36],
  ['S07','電子・丸',1640,2,22,10,65,[[2,.08]],0,-.07],
  ['S08','電子・二重',2120,.7,15,7,48,[[1.075,.62]],0,0],
  ['S09','木・空洞',1050,1,1,12,54,[[2.48,.46],[4.1,.2]],.09,.03],
  ['S10','木・厚板',1280,.7,5,15,70,[[1.62,.58],[3.7,.12]],.16,-.04],
  ['S11','木・乾',1680,.3,0,6,28,[[2.67,.36],[3.63,.33]],.24,.12],
  ['S12','木・遠鳴り',1830,1,12,14,72,[[2.21,.28],[3.12,.17]],.06,.05],
  ['S13','木・竹筒',2260,.5,2,11,55,[[1.48,.5],[2.8,.28]],.08,-.12],
  ['S14','木・皮付き',1190,1.6,3,10,52,[[1.9,.21],[3.1,.11]],.5,.09],
  ['S15','クラベス・細',2720,.3,2,6,32,[[2.27,.36]],.06,.12],
  ['S16','クラベス・太',1580,.45,6,11,56,[[2.35,.39],[3.54,.28]],.14,.16],
  ['S17','クラベス・硬',3110,.25,0,4,23,[[1.73,.6],[2.55,.3]],.3,.14],
  ['S18','クラベス・響',1980,.6,12,12,68,[[1.24,.35],[3.3,.24]],.08,-.09],
  ['S19','リム・縁',1430,.25,1,7,34,[[2.9,.75],[4.6,.45]],.67,.27],
  ['S20','リム・深',1080,.45,4,13,62,[[1.71,.66],[4.3,.4]],.38,.43],
  ['S21','リム・跳ね',2420,.3,0,9,42,[[1.8,.52],[2.7,.62]],.49,-.31],
  ['S22','リム・硬質',3300,.2,4,5,30,[[1.18,.78],[2.35,.4]],.28,.1],
  ['S23','金属・薄板',2830,.35,2,16,76,[[1.41,.69],[2.14,.42]],.12,0],
  ['S24','金属・鋲',4210,.2,0,8,40,[[1.57,.6],[1.97,.27]],.18,.16],
  ['S25','金属・輪',1780,.8,9,18,80,[[1.52,.6],[2.07,.31],[3.42,.26]],.02,0],
  ['S26','金属・微振動',3640,.45,10,10,58,[[1.018,.75],[1.81,.2]],.05,0],
  ['S27','金属・鈍',1340,.9,1,15,65,[[2.24,.9],[3.79,.42],[5.3,.22]],.25,-.02],
  ['S28','機械・歯車',1260,.4,1,5,28,[[2,.4],[3.4,.73],[5,.21]],.31,.06],
  ['S29','機械・ばね',1950,.25,3,9,46,[[1.89,.62],[3.89,.24]],.26,-.42],
  ['S30','機械・爪',3820,.3,1,3.5,20,[[1.27,.66]],.51,.21],
  ['S31','機械・箱',1110,1.1,7,9,49,[[2.92,.56],[3.81,.12]],.12,.29],
  ['S32','砂・短',1530,.2,0,4,20,[[3.85,.32]],1.6,.06],
  ['S33','砂・尾',2140,.8,9,10,54,[[1.74,.12]],1.3,-.07],
  ['S34','砂・鋭',4650,.2,3,6,34,[],.88,-.18],
  ['S35','複合・低い芯',1320,.3,20,9,60,[[2.5,.23],[4.15,.13]],.32,.09],
  ['S36','複合・中域',1920,.45,23,11,69,[[1.7,.19],[3,.12]],.21,.16],
  ['S37','複合・貫通',2570,.35,14,8,52,[[2,.24],[3,.15]],.12,.26],
  ['S38','複合・拡散',1710,.6,8,12,60,[[1.33,.54],[2.21,.41],[3.07,.28]],.21,-.16],
  ['S39','複合・高い芯',3970,.7,18,7,51,[[1.6,.18]],.07,-.08],
  ['S40','複合・広帯域',1170,.3,10,10,58,[[2.18,.62],[3.67,.42],[5.49,.35]],.52,.17],
  // Independent reconstructions: sharp odd modes, rim noise and metal partials.
  ['S53','芯・三倍音',1470,.4,12,7,44,[[3,.27],[2.28,.13]],.09,.015],
  ['S54','縁・高い芯',3230,.32,9,6,38,[[1.32,.32],[2.35,.14]],.33,.07],
  ['S55','鋲・短い尾',4020,.28,3,3.6,22,[[1.57,.25],[1.82,.18]],.19,.1],
  ['S56','芯・持続',1880,.65,24,10,68,[[1.76,.11],[2.24,.08],[3,.05]],.06,.012],
];

// Amplitude weights after matching component peaks. A second set crossfades
// from the attack to the body. All layers become one buffer before protection.
export const sources=['S05','S19','S22','S24'];
const blends=[
  ['S41','四種・均等',[1,1,1,1]],
  ['S42','主・電子',[6,1,1,1]],
  ['S43','主・縁',[1,6,1,1]],
  ['S44','主・硬質',[1,1,6,1]],
  ['S45','主・鋲',[1,1,1,6]],
  ['S46','電子と縁',[1,1,0,0]],
  ['S47','電子と鋲',[1,0,0,1]],
  ['S48','縁と硬質',[0,1,1,0]],
  ['S49','高域三種',[0,2,3,2]],
  ['S50','電子とリム',[3,2,1,0]],
  ['S51','硬質→電子',[0,0,1,0],[1,0,0,0],4],
  ['S52','縁→鋲',[0,1,0,0],[0,0,0,1],6],
];

export const sounds = [
  {id:'R01',name:'現行・ウッドブロック',type:'wood'},
  {id:'R02',name:'現行・電子音',type:'electronic'},
  ...designs.map(([id,name,hz,attack,hold,decay,length,modes,noise,bend]) =>
    ({id,name,hz,attack,hold,decay,length,modes,noise,bend}))
];
const components=sources.map(id=>sounds.find(item=>item.id===id));
for(const [id,name,weights,tail,fade] of blends){
  const length=Math.max(...components.map((s,i)=>weights[i]||tail?.[i]?s.length:0));
  sounds.push({id,name,weights,tail,fade,length});
}
sounds.sort((a,b)=>a.id.localeCompare(b.id));

const roles = {
  accent: [1.16,1], beat: [1,.264/.38], subdivision: [.86,.192/.38]
};

// Reuse the real standalone click, including the early-decay correction.
// Extract on a private offline graph. No second playback source.
function reference(context,type,role,limit) {
  context=new OfflineAudioContext(1,1,context.sampleRate);
  const output=UTAudio.mixer(context).metro;
  const voice=UTAudio.scheduleClick(context,0,{type,role,output,duration:limit});
  const b=voice.osc.buffer;
  const extra=b.getChannelData(1);
  const data=b.getChannelData(0).map((v,i)=>(v+extra[i])*1.65*1.4);
  voice.osc.disconnect();
  voice.gain.disconnect();
  voice.osc.stop();
  return data;
}

function impact(s,role,rate,limit) {
  const length=Math.floor(rate*Math.min(limit,s.length/1000));
  const data=new Float32Array(length);
  const freq=s.hz*roles[role][0];
  const modes=[[1,1],...s.modes].filter(([ratio])=>freq*ratio*(1+Math.abs(s.bend))<rate*.45);
  let seed=Number(s.id.slice(1))+7, previous=0, filtered=0;
  for(let i=1;i<length-1;i++){
    const t=i*1000/rate;
    const phase=2*Math.PI*freq*(t+s.bend*2*(1-Math.exp(-t/2)))/1000;
    const tail=Math.max(0,t-s.attack-s.hold);
    let sample=0;
    for(const [ratio,amp] of modes){
      sample+=amp*Math.sin(phase*ratio)*Math.exp(-tail*(.7+.3*ratio)/s.decay);
    }
    seed=(Math.imul(1664525,seed)+1013904223)>>>0;
    const noise=seed/2147483648-1;
    const smooth=.55*noise+.45*filtered;
    sample+=s.noise*(smooth-previous)*Math.exp(-t/(2+s.hold*.22));
    previous=filtered;
    filtered=smooth;
    const rise=Math.min(1,t/s.attack), fall=Math.min(1,(length-1-i)*1000/rate/4);
    data[i]=sample*Math.sin(Math.PI*rise/2)**2*Math.sin(Math.PI*fall/2)**2;
  }
  return data;
}

// Expose the exact pre-sum layers for the offline interference check.
export function layers(s,role,rate,limit) {
  const parts=[];
  components.forEach((source,i)=>{
    const start=s.weights[i], end=s.tail?.[i]??start;
    if(!start&&!end)return;
    const data=impact(source,role,rate,limit);
    const {peak}=measure(data,rate);
    for(let j=0;j<data.length;j++){
      const mix=s.fade ? .5-.5*Math.cos(Math.PI*Math.min(1,j*1000/(rate*s.fade))) : 0;
      data[j]*=(start+(end-start)*mix)/peak;
    }
    parts.push(data);
  });
  return parts;
}

function blend(s,role,rate,limit) {
  const parts=layers(s,role,rate,limit);
  const data=new Float32Array(Math.max(...parts.map(p=>p.length)));
  for(const part of parts)for(let i=0;i<part.length;i++)data[i]+=part[i];
  return data;
}

export function measure(data,rate) {
  let peak=0, energy=0;
  for(const x of data){
    peak=Math.max(peak,Math.abs(x));
    energy+=x*x;
  }
  return {peak,rms:Math.sqrt(energy/(rate*.1))};
}

// Estimate intersample overs with 4x Lanczos interpolation before caching.
// Reserve headroom below full scale even for a four-way coincidence.
const sinc=x=>Math.sin(Math.PI*x)/(Math.PI*x);
const kernels=[.25,.5,.75].map(f=>Float64Array.from({length:32},(_,k)=>{
  const d=k-15-f;
  return sinc(d)*sinc(d/16);
}));
function reconstructedPeak(data,peak){
  let largest=peak;
  for(let i=0;i<data.length;i++){
    if(Math.abs(data[i])<.35*peak&&Math.abs(data[i+1])<.35*peak)continue;
    for(const kernel of kernels){
      let v=0;
      for(let k=0;k<32;k++)v+=(data[i+k-15]||0)*kernel[k];
      largest=Math.max(largest,Math.abs(v));
    }
  }
  return largest;
}

// All targets are before faders. Four full channels give at most 17/16.
// Keep the current standalone accent ceiling (0.8778 × 17/16 < 0.94).
export function makeClick(context,id,role,limit,mode) {
  const s=sounds.find(item=>item.id===id), rate=context.sampleRate;
  const data=s.type ? reference(context,s.type,role,limit) :
    s.weights ? blend(s,role,rate,limit) : impact(s,role,rate,limit);
  const {peak,rms}=measure(data,rate);
  if(!(peak>0))throw new Error('この端末では音色を作成できません。');
  const weight=roles[role][1];
  const cap=weight*Math.min(.8778/peak,.905/reconstructedPeak(data,peak));
  let scale=cap;
  if(mode==='peak')scale=Math.min(cap,.68*weight/peak);
  if(mode==='rms')scale=Math.min(cap,.037*weight/rms);
  return data.map(v=>v*scale);
}
