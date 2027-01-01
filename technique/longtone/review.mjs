// Capture starts on the first playing beat. Keep rests in the recording, but
// never let the centred pitch window straddle either edge of a playing note.
export function segments(plan,duration) {
  const rows=[];
  for (let i=0;plan.pitch(i) && i*plan.slot<duration;i++) {
    const start=i*plan.slot, end=Math.min(duration,plan.stop(i)-plan.begin);
    if (end-start>1e-8) rows.push({start,end,note:plan.pitch(i)});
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

// Yield between pitch windows so even a 48-second hold stays interruptible.
// Keep the original sampling cap for statistics. The graph also checks the
// intervening windows, so a low-confidence interval cannot be bridged.
export function* analyzeWindows(pcm,rate,target,music) {
  const duration=pcm.length/rate;
  const times=target ? music.sampleTimes({start:0,end:duration},.05) : [];
  const frames=[], sampled=[];
  let onset;
  const skip=Math.max(1,Math.ceil(times.length/80));
  for(const [i,t] of times.entries()) {
    const use=t<.35 || (onset!==undefined && t-onset<.25) || i%skip===0;
    const p=music.pitch(pcm,rate,t);
    const cents=p && p.confidence>=.9?1200*Math.log2(p.hz/target):NaN;
    const valid=Number.isFinite(cents) && Math.abs(cents)<=150;
    const frame={t,cents:valid?cents:NaN};
    if(use) {
      if(valid && onset===undefined)onset=t;
      sampled.push(frame);
    }
    frames.push(frame);
    yield;
  }
  const enough=onset!==undefined && onset<duration*.5 &&
    sampled.filter(f=>Number.isFinite(f.cents)).length>=sampled.length*.65;
  const attack=enough?summarize(sampled.filter(f=>f.t>=onset && f.t-onset<.25)):null;
  const sustain=enough?summarize(sampled.filter(f=>f.t-onset>=.25)):null;
  for(const f of frames) {
    if(f.t<onset || !(f.t-onset<.25?attack:sustain))f.cents=NaN;
  }

  // The two level scales have different references. dBFS uses the same
  // digital full scale across both takes. The thirds retain the note maximum.
  const rms=(from,to)=>{
    let power=0;
    for(let j=from;j<to;j++)power+=pcm[j]**2;
    return to>from?Math.sqrt(power/(to-from)):0;
  };
  const thirds=Array.from({length:3},(_,i)=>rms(Math.floor(pcm.length*i/3),Math.floor(pcm.length*(i+1)/3)));
  const peak=Math.max(...thirds);
  const levels=peak<.0003?null:thirds.map(r=>20*Math.log10(r/peak));
  const amplitude=[], bins=Math.max(1,Math.ceil(duration/.05));
  for(let i=0;i<bins;i++) {
    const value=rms(Math.floor(i*pcm.length/bins),Math.floor((i+1)*pcm.length/bins));
    amplitude.push({t:(i+.5)*duration/bins,db:value>=.0003?20*Math.log10(value):NaN});
  }
  return {levels,attack,sustain,frames,amplitude};
}

export function analyze(...args) {
  const windows=analyzeWindows(...args);
  let result;
  do { result=windows.next() } while(!result.done);
  return result.value;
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

const clock=t=>{
  const cs=Math.round(t*100);
  return Math.floor(cs/6000)+':'+(cs%6000/100).toFixed(2).padStart(5,'0');
};

// A new move starts each note and each uninterrupted run of observations.
// Tiny horizontal segments also show isolated valid points with round caps.
export function trace(rows,series,key,x,y) {
  let path='';
  for(const row of rows) {
    let join=false;
    for(const frame of row.result?.[series]??[]) {
      if(!Number.isFinite(frame[key])) { join=false; continue }
      path+=(join?'L':'M')+x(row.start+frame.t).toFixed(2)+' '+y(frame[key]).toFixed(2);
      if(!join)path+='h0';
      join=true;
    }
  }
  return path;
}

const left=39, right=351, width=right-left;
function graph(svg,api,take,part) {
  const {sx}=api, {rows,duration,pitch}=take;
  const start=part?.start??0, end=part?.end??duration;
  const visible=part?[part]:rows;
  const x=t=>left+width*(t-start)/(end-start);
  const top=pitch?25:0, level=pitch?158:26, bottom=level+60;
  svg.setAttribute('viewBox','0 0 360 '+(bottom+25));
  svg.replaceChildren();
  const label=(x,y,text,anchor='start')=>svg.append(sx('text',{x,y,'text-anchor':anchor},text));
  const grid=(values,y)=>values.forEach(v=>{
    label(left-6,y(v)+4,v>0?'+'+v:v,'end');
    svg.append(sx('line',{x1:left,x2:right,y1:y(v),y2:y(v),stroke:'#9eafc1','stroke-dasharray':v?'3 3':'none'}));
  });
  const line=(series,key,y,color)=>{
    const d=trace(visible,series,key,x,y);
    if(d)svg.append(sx('path',{class:'lt-'+series,d,stroke:color,fill:'none','stroke-width':2,'stroke-linecap':'round','stroke-linejoin':'round'}));
  };
  // Shade rests independently of detection. A blank playing interval may be
  // silent, missing, still being processed or below the confidence threshold.
  let rests='';
  if(!part)rows.forEach((r,i)=>{
    const next=rows[i+1]?.start??duration;
    if(next>r.end+1e-7)rests+='M'+x(r.end)+' '+(top||level)+'H'+x(next)+'V'+bottom+'H'+x(r.end)+'Z';
  });
  if(rests)svg.append(sx('path',{class:'lt-rests',d:rests,fill:'#dce3ec'}));
  if(pitch) {
    label(left,16,'目標からのずれ（cent）');
    const y=c=>top+48-c*48/150;
    grid([150,75,0,-75,-150],y);
    line('frames','cents',y,'#0049b9');
  }
  label(left,level-10,'録音レベル（dBFS）');
  const dbY=db=>level-db*60/72;
  grid([0,-36,-72],dbY);
  line('amplitude','db',dbY,'#006951');
  for(const fraction of [0,.5,1])label(left+width*fraction,bottom+18,clock(start+(end-start)*fraction),
    fraction===0?'start':fraction===1?'end':'middle');
  api.graphCursor(svg,left,left,right);
  const cursor=svg.querySelector('[data-play-cursor]');
  cursor.setAttribute('y1',top||level);
  cursor.setAttribute('y2',bottom);
}

// Only one playing interval is decoded at a time. Give the selected note
// priority, yield regularly, and stop work on retry, deletion or departure.
async function measure(take,api,blocked) {
  const {rate,merged,rows,blob}=take;
  if(take.busy || take.done===rows.length)return;
  take.busy=true;
  let index=0, lastPaint=performance.now(), slice=lastPaint;
  let block, origin;
  try {
    while(take.done<rows.length && !take.disposed && !blocked()) {
      while(rows[index]?.result)index++;
      const row=take.selected().result?rows[index]:take.selected();
      const a=Math.round(row.start*rate), b=Math.round(row.end*rate);
      try {
        if(!merged.some(([lo,hi])=>lo<=a && hi>=b)) {
          row.result={error:take.pitch?'録音に欠落があるため判定保留':
            '録音に欠落があるため、この音の録音レベルを表示できません。'};
        } else {
          // Amortize Blob reads for as many as 2,400 short notes. Keep at
          // most eight seconds of PCM16 or one longer hold, never the full take.
          if(!block || a<origin || b>origin+block.length) {
            origin=a;
            block=new Int16Array(await blob.slice(44+2*a,44+2*Math.max(b,a+rate*8)).arrayBuffer());
            if(take.disposed || blocked())return;
          }
          const data=block.subarray(a-origin,b-origin);
          const target=take.pitch?take.hz*2**((row.note.midi-69)/12):null;
          const pcm=new Float32Array(data.length);
          for(let j=0;j<data.length;j++)pcm[j]=data[j]/32768;
          const analysis=analyzeWindows(pcm,rate,target,api.music);
          for(;;) {
            const result=analysis.next();
            if(result.done) { row.result=result.value; break }
            if(performance.now()-slice>=8) {
              await new Promise(resolve=>setTimeout(resolve,0));
              if(take.disposed || blocked())return;
              slice=performance.now();
            }
          }
        }
      } catch { row.result={error:'この音は分析できませんでした。'} }
      take.done++;
      if(row.result.error)take.unavailable++;
      if(take.selected()===row || take.done===rows.length || performance.now()-lastPaint>=500) {
        take.paint();
        lastPaint=performance.now();
      }
      if(performance.now()-slice>=8) {
        await new Promise(resolve=>setTimeout(resolve,0));
        slice=performance.now();
      }
    }
  } finally { take.busy=false }
}

export function reviews(host,api,blocked) {
  const takes=[];
  function pause(except) {
    for(const {audio} of takes)if(audio!==except)audio.pause();
  }
  function clear() {
    for(const take of takes)take.release();
    takes.length=0;
    host.replaceChildren();
    api.updateMetroLevel();
  }
  function resume() {
    for(const take of takes)measure(take,api,blocked);
  }
  function card(take) {
    const {rows,rate,blob,pitch,guide}=take;
    const box=take.box=document.createElement('section');
    box.className='lt-take';
    box.innerHTML=`
      <h4></h4>
      <div class="lt-position"><strong></strong><span></span></div>
      <audio controls controlslist="nodownload" preload="metadata"></audio>
      <div class="lt-chart"><svg role="img"></svg></div>
      <div class="lt-progress"></div>
      <label>演奏した音<select></select></label>
      <div class="lt-row"><button type="button">この音を聴く</button><button type="button">全体を再生</button></div>
      <p role="status"></p><div class="lt-caution"></div>`;
    const get=s=>box.querySelector(s);
    const audio=take.audio=get('audio'), select=get('select'), svg=get('svg'), info=get('p');
    const range=get('.lt-position strong'), time=get('.lt-position span'), progress=get('.lt-progress');
    const [listen,all]=box.querySelectorAll('button');
    const wholeURL=URL.createObjectURL(blob);
    const selected=take.selected=()=>rows[select.value];
    let part, partURL, frame;
    take.label=name=>{
      get('h4').textContent=name+' ／ '+take.summary;
      audio.setAttribute('aria-label',name+'の録音');
      svg.setAttribute('aria-label',name+'の'+(pitch?'音程差と':'')+'録音レベルの推移');
    };
    // Avoid a 2,400-option native picker and its initial layout on phones.
    const pageSize=100;
    let page;
    function choose(index) {
      const first=index-index%pageSize;
      if(!select.length || (page && +page.value!==first)) {
        if(page)page.value=first;
        const options=rows.slice(first,first+pageSize).map(({note,start},j)=>
          new Option((first+j+1)+'　'+note.written+' ／ '+note.concert+'　'+clock(start),first+j));
        select.replaceChildren(...options);
      }
      select.value=index;
    }
    if(rows.length>pageSize) {
      const label=document.createElement('label');
      page=document.createElement('select');
      label.append('音の範囲',page);
      select.parentNode.before(label);
      for(let i=0;i<rows.length;i+=pageSize)page.add(new Option((i+1)+'〜'+Math.min(i+pageSize,rows.length)+'音',i));
      page.onchange=()=>{
        select.replaceChildren();
        choose(+page.value);
        select.onchange();
      };
    }
    choose(0);
    listen.disabled=select.disabled=!rows.length;
    const caution=get('.lt-caution');
    if(guide==='through')caution.textContent='継続中の基準音と演奏を分離できないため、音程の分析を保留します。録音レベルも両方の音を含みます。';
    if(guide==='rest')caution.textContent='予備拍・休息中のお手本がマイクに入り、余韻が演奏の分析に影響することがあります。';
    function position() {
      const from=part?.start??0, end=part?.end??take.duration;
      const elapsed=Math.min(end-from,audio.currentTime);
      api.graphCursor(svg,left+width*elapsed/(end-from),left,right);
      // All starts are spaced one slot apart, including a clipped last note.
      const index=Math.floor((elapsed+1e-8)/(rows[1]?.start??take.duration));
      const label=part?'第'+(+select.value+1)+'音':elapsed>=end?'録音全体':
        '全体 ・ '+(elapsed<rows[index]?.end?'第'+(index+1)+'音':'休息');
      if(range.textContent!==label)range.textContent=label;
      const text=clock(from+elapsed)+' / '+clock(end);
      if(time.textContent!==text)time.textContent=text;
    }
    function followSeek() {
      if(!part) {
        const index=rows.findIndex(r=>audio.currentTime>=r.start-1e-8 && audio.currentTime<r.end);
        if(index>=0 && index!==+select.value) {
          choose(index);
          detail();
        }
      }
      position();
    }
    function tick() {
      cancelAnimationFrame(frame);
      position();
      if(!audio.paused)frame=requestAnimationFrame(tick);
    }
    function detail() {
      const row=selected(), result=row?.result;
      const message=!row?'演奏区間が短すぎます。':!result?'グラフを準備中…':
        pitch?result.error||report(result):
        (take.analyzePitch?'音程は判定保留':'録音のみ（音程の分析なし）')+(result.error?'\n'+result.error:'');
      if(info.textContent!==message)info.textContent=message;
    }
    take.paint=()=>{
      detail();
      progress.textContent=take.done<rows.length?'グラフを準備中　'+take.done+' / '+rows.length+'音':
        take.unavailable?'録音の欠落などでグラフに表示できない音が'+take.unavailable+'音あります。':'';
      graph(svg,api,take,part);
      position();
    };
    function source(row) {
      audio.pause();
      if(partURL)URL.revokeObjectURL(partURL);
      partURL=null;
      part=row;
      if(row) {
        // Slice on sample boundaries without decoding or re-quantizing. The
        // play call stays in the tap handler, including on mobile Safari.
        const a=Math.round(row.start*rate), b=Math.round(row.end*rate);
        partURL=URL.createObjectURL(new Blob([api.pcm16Header(b-a,rate),blob.slice(44+2*a,44+2*b)],{type:'audio/wav'}));
      }
      audio.src=partURL||wholeURL;
      listen.textContent=part?'全体に戻す':'この音を聴く';
      take.paint();
    }
    function play(row) {
      pause();
      source(row);
      audio.play().catch(e=>{
        if(!take.disposed && e.name!=='AbortError')progress.textContent='再生ボタンで聴いてください。';
      });
    }
    listen.onclick=()=>part?source(null):play(selected());
    all.onclick=()=>play(null);
    select.onchange=()=>{
      if(part)source(null);
      audio.currentTime=selected().start;
      detail();
      position();
    };
    svg.onclick=e=>{
      const pt=svg.createSVGPoint();
      pt.x=e.clientX;pt.y=e.clientY;
      const x=pt.matrixTransform(svg.getScreenCTM().inverse()).x;
      if(x<left || x>right)return;
      const span=part?part.end-part.start:take.duration;
      audio.currentTime=(x-left)/width*span;
      position();
    };
    audio.onplay=()=>{
      if(take.disposed || blocked() || document.hidden || !box.getClientRects().length)return audio.pause();
      if(audio.paused)return;
      pause(audio);api.updateMetroLevel();tick();
    };
    audio.onpause=()=>{cancelAnimationFrame(frame);position();api.updateMetroLevel()};
    audio.ontimeupdate=audio.onseeking=audio.onended=position;
    audio.onseeked=followSeek;
    take.release=()=>{
      take.disposed=true;
      cancelAnimationFrame(frame);
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      URL.revokeObjectURL(wholeURL);
      if(partURL)URL.revokeObjectURL(partURL);
      box.remove();
    };
    source(null);
  }
  function add(data) {
    pause();
    if(!takes.length) {
      host.innerHTML=`
        <h3>録音を聴き比べる</h3>
        <p>予備拍を除き、休息を含みます。グラフをタップするとその位置へ移動します。「この音を聴く」で選んだ音を拡大して再生します。</p>
        <div class="lt-comparison"></div>
        <details><summary>グラフと数値の読み方</summary>
          <p>上の音程は目標より高いと＋、低いと−です。検出から約0.25秒とそれ以降の平均を分け、持続部の揺れを標準偏差で示します。灰色は休息、線の空白は無音・欠測・判定保留などです。</p>
          <p>録音レベルはマイク入力のデジタル振幅の実効値（dBFS）です。相対音量は各音の前・中・後で最も大きい区間を0 dBとします。端末や距離、クリック、周囲の音や遅延の影響を受け、実際の音圧・音色・息の質は測れません。</p>
        </details>`;
      api.learning.button(host,'録音を消す',clear);
    }
    if(takes.length===2)takes.pop().release();
    const take={...data,pitch:data.analyzePitch && data.guide!=='through',done:0,unavailable:0};
    card(take);
    takes.unshift(take);
    host.querySelector('.lt-comparison').prepend(take.box);
    takes.forEach((t,i)=>t.label(i?'前回':'今回'));
  }
  return {pause,add,clear,resume,playing:()=>takes.some(t=>!t.audio.paused)};
}
