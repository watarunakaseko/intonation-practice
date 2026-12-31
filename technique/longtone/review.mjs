// Capture starts on the first playing beat. Keep rests in the recording, but
// never let the centred pitch window straddle either edge of a playing note.
export function segments(plan,duration) {
  const rows=[];
  for (let i=0;plan.pitch(i) && i*plan.slot<duration;i++) {
    const start=i*plan.slot, end=Math.min(duration,plan.stop(i)-plan.begin);
    if (end-start>=.09) rows.push({start,end,note:plan.pitch(i)});
  }
  return rows;
}

function mean(samples) {
  return samples.reduce((a,b)=>a+b,0)/samples.length;
}
function summarize(frames) {
  const values=frames.map(f=>f.cents).filter(Number.isFinite);
  if (values.length<3 || values.length<frames.length*.65) return null;
  const center=mean(values);
  return {center,spread:Math.sqrt(mean(values.map(c=>(c-center)**2)))};
}

export function analyze(pcm,rate,target,music) {
  const duration=pcm.length/rate;
  // Cap work for long notes. A small step at the attack remains important.
  const times=music.sampleTimes({start:0,end:duration},.05);
  const frames=[];
  let onset;
  const skip=Math.max(1,Math.ceil(times.length/80));
  for (const [i,t] of times.entries()) {
    if (t>=.35 && (onset===undefined || t-onset>=.25) && i%skip) continue;
    const p=music.pitch(pcm,rate,t);
    const cents=p && p.confidence>=.9?1200*Math.log2(p.hz/target):NaN;
    // Reject unrelated sounds and octave errors. Do not fold to a nearby pitch.
    const valid=Number.isFinite(cents) && Math.abs(cents)<=150;
    if (valid && onset===undefined) onset=t;
    frames.push({t,cents:valid?cents:NaN});
  }
  const rms=Array.from({length:3},(_,i)=>{
    const from=Math.floor(pcm.length*i/3),to=Math.floor(pcm.length*(i+1)/3);
    let power=0;
    for(let j=from;j<to;j++) power+=pcm[j]**2;
    return Math.sqrt(power/(to-from));
  });
  const peak=Math.max(...rms);
  const levels=peak<.0003?null:rms.map(r=>20*Math.log10(r/peak));
  const enough=onset!==undefined && onset<duration*.5 && frames.filter(f=>Number.isFinite(f.cents)).length>=frames.length*.65;
  return {levels,
    attack:enough?summarize(frames.filter(f=>f.t>=onset && f.t-onset<.25)):null,
    sustain:enough?summarize(frames.filter(f=>f.t-onset>=.25)):null};
}

const signed=value=>(Math.round(value)>0?'+':'')+Math.round(value);
function report(result) {
  const {attack,sustain,levels}=result;
  const describe=v=>v?signed(v.center)+' セント':'判定保留';
  const level=levels?levels.map(v=>v < -60?'−60未満':String(Math.round(v))).join(' → ')+' dB':'入力不足';
  return '発音直後 '+describe(attack)+' ／ 持続 '+describe(sustain)+
    (sustain?'　揺れ（標準偏差） '+Math.round(sustain.spread)+' セント':'')+
    '\n相対音量（前・中・後） '+level+
    (!attack || !sustain?'\n短い音・無音・雑音や目標と離れた音では判定を保留します。':'');
}

export function reviews(host,api) {
  const takes=[];
  function pause(except) {
    for(const audio of host.querySelectorAll('audio')) if(audio!==except) audio.pause();
  }
  function clear() {
    pause();
    for(const take of takes) { take.release(); URL.revokeObjectURL(take.url) }
    takes.length=0;
    host.replaceChildren();
  }
  function render() {
    pause();
    host.replaceChildren();
    if(!takes.length) return;
    host.innerHTML='<h3>録音を聴き比べる</h3><p>予備拍を除き、休息・周囲の音も録音します。分析は持続区間内だけです。クリックや基準音の混入、機器の遅れに注意してください。</p>';
    for(const [i,take] of takes.entries()) {
      const {rows,rate,blob,merged,guide,analyzePitch,hz}=take;
      const box=document.createElement('section');
      box.className='lt-take';
      box.innerHTML='<h4></h4><audio controls controlslist="nodownload" preload="metadata"></audio><label>演奏した音<select></select></label><button type="button">この音を聴く</button><p role="status"></p>';
      host.append(box);
      box.querySelector('h4').textContent=(i?'前回':'今回')+' ／ '+take.summary;
      const audio=box.querySelector('audio'), select=box.querySelector('select'), info=box.querySelector('p');
      const button=box.querySelector('button');
      audio.src=take.url;
      audio.setAttribute('aria-label',(i?'前回':'今回')+'の録音');
      audio.onplay=()=>{pause(audio);api.updateMetroLevel()};
      audio.onpause=api.updateMetroLevel;
      rows.forEach(({note},j)=>select.add(new Option((j+1)+'　'+note.written+' ／ '+note.concert,j)));
      // Decode only the selected part of the existing mono PCM16 WAV.
      let generation=0, partURL;
      function full() {
        if(!partURL) return;
        audio.pause(); audio.src=take.url; button.textContent='この音を聴く';
        URL.revokeObjectURL(partURL); partURL=null;
      }
      take.release=full;
      select.onchange=async()=>{
        full();
        const id=++generation;
        if(!rows.length) {button.disabled=select.disabled=true; info.textContent='演奏区間が短すぎます。';return}
        const {start,end,note}=rows[select.selectedIndex];
        const a=Math.round(start*rate),b=Math.round(end*rate);
        if(!analyzePitch){info.textContent='録音のみ';return}
        if(guide==='through'){info.textContent='継続中の基準音と演奏を分離できないため分析を保留します。基準音なしで再挑戦しましょう。';return}
        if(!merged.some(([lo,hi])=>lo<=a && hi>=b)){info.textContent='録音に欠落があるため判定保留';return}
        info.textContent='分析中…';
        try {
          const data=new Int16Array(await blob.slice(44+2*a,44+2*b).arrayBuffer());
          if(id!==generation || !box.isConnected) return;
          const result=analyze(Float32Array.from(data,x=>x/32768),rate,hz*2**((note.midi-69)/12),api.music);
          info.textContent=report(result);
        } catch { info.textContent='この音は分析できませんでした。' }
      };
      button.onclick=async()=>{
        if(partURL) return full();
        const {start,end}=rows[select.selectedIndex];
        const a=Math.round(start*rate),b=Math.round(end*rate);
        const id=generation;
        const data=new Int16Array(await blob.slice(44+2*a,44+2*b).arrayBuffer());
        if(id!==generation || !box.isConnected || !box.getClientRects().length || partURL) return;
        partURL=URL.createObjectURL(api.wav(Float32Array.from(data,x=>x/32768),rate));
        audio.src=partURL; button.textContent='全体に戻す';
        audio.play().catch(()=>{info.textContent='再生ボタンで聴いてください。'});
      };
      select.onchange();
    }
    const help=document.createElement('p');
    help.textContent='最初に音を検出してから約0.25秒と、その後のそれぞれで、目標からの平均のずれをセントで示します。相対音量は各音を3等分し、一番大きい区間の実効値を0 dBとした変化です。実際の音圧、音色や息の質は測れません。';
    host.append(help);
    api.learning.button(host,'録音を消す',clear);
  }
  function add(take) {
    takes.forEach(t=>t.release());
    takes.unshift({...take,url:URL.createObjectURL(take.blob)});
    if(takes.length>2) URL.revokeObjectURL(takes.pop().url);
    render();
  }
  return {pause,add,clear,playing:()=>!![...host.querySelectorAll('audio')].find(a=>!a.paused)};
}
