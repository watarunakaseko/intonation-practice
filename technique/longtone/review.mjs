import {transport,targetHz} from './playback.mjs?v=231';

// Capture starts on the first playing beat. Keep rests in the recording, but
// never let the centred pitch window straddle either edge of a playing note.
export function segments(plan,duration,rate) {
  const snap=t=>rate?Math.round(t*rate)/rate:t;
  const rows=[];
  for (let i=0;plan.pitch(i) && i*plan.slot<duration;i++) {
    const start=snap(i*plan.slot), end=snap(Math.min(duration,plan.stop(i)-plan.begin));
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
export function trace(rows,series,key,x,y,from=0,to=Infinity) {
  let path='';
  for(const row of rows) {
    let join=false;
    for(const frame of row.result?.[series]??[]) {
      if(row.start+frame.t<from || row.start+frame.t>to || !Number.isFinite(frame[key])) { join=false; continue }
      path+=(join?'L':'M')+x(row.start+frame.t).toFixed(2)+' '+y(frame[key]).toFixed(2);
      if(!join)path+='h0';
      join=true;
    }
  }
  return path;
}

const left=39, right=351, width=right-left;
export function graphWindow(start,end,span,at) {
  if(!span || span>=end-start)return {start,end};
  const from=Math.max(start,Math.min(end-span,start+Math.floor((at-start)/span)*span));
  return {start:from,end:from+span};
}

function graph(svg,api,take,part,{start,end}) {
  const {sx}=api, {rows,duration,pitch}=take;
  const visible=part?[part]:rows.filter(r=>r.start<end && r.end>start);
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
    const d=trace(visible,series,key,x,y,start,end);
    if(d)svg.append(sx('path',{class:'lt-'+series,d,stroke:color,fill:'none','stroke-width':2,'stroke-linecap':'round','stroke-linejoin':'round'}));
  };
  // Shade rests independently of detection. A blank playing interval may be
  // silent, missing, still being processed or below the confidence threshold.
  let rests='';
  if(!part)rows.forEach((r,i)=>{
    const a=Math.max(start,r.end), b=Math.min(end,rows[i+1]?.start??duration);
    if(b>a+1e-7)rests+='M'+x(a)+' '+(top||level)+'H'+x(b)+'V'+bottom+'H'+x(a)+'Z';
  });
  if(rests)svg.append(sx('path',{class:'lt-rests',d:rests,fill:'#dce3ec'}));
  if(pitch) {
    label(left,16,'目標からのずれ（cent）');
    const y=c=>top+48-c*48/150;
    grid([150,75,0,-75,-150],y);
    line('frames','cents',y,'#0049b9');
  }
  if(take.blob) {
    label(left,level-10,'録音レベル（dBFS）');
    const dbY=db=>level-db*60/72;
    grid([0,-36,-72],dbY);
    line('amplitude','db',dbY,'#006951');
  } else label(left,level-10,'基準音の区間（録音なし）');
  if(!part && visible.length<=50)for(const row of visible) {
    const a=x(Math.max(start,row.start)), b=x(Math.min(end,row.end));
    svg.append(sx('line',{x1:a,x2:a,y1:top||level,y2:bottom,stroke:'#8198ae','stroke-dasharray':'2 4'}));
    if(b-a>=40)label((a+b)/2,pitch?top+12:level+14,row.note.concert,'middle');
  }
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
          const target=take.pitch?targetHz(take,row):null;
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

const kinds={voice:'自分の演奏',guide:'基準音',both:'同時再生'};
const actions=scope=>'<div class="lt-sources" role="group" aria-label="'+scope+'">'+
  Object.entries(kinds).map(([id,text])=>'<button type="button" data-play="'+id+'" aria-label="'+scope+'・'+text+'" aria-pressed="false">'+text+'</button>').join('')+'</div>';

export function reviews(host,api,blocked,retry) {
  const takes=[], player=transport(api,blocked);
  const pause=()=>player.stop();
  function clear() {
    pause();
    for(const take of takes)take.release();
    takes.length=0;
    host.replaceChildren();
  }
  function resume() {
    for(const take of takes)if(take.blob)measure(take,api,blocked);
  }
  function remove(take) {
    pause();
    take.release();
    takes.splice(takes.indexOf(take),1);
    if(!takes.length)clear();
    else labels();
  }
  function labels() {
    let count=0;
    for(const take of takes)take.label(!take.blob?'録音なし':count++?'前回':'今回');
    host.querySelector('.lt-clear').hidden=takes.length<2;
  }
  function card(take) {
    const {rows,rate,pitch,guide,duration}=take;
    const recorded=!!take.blob;
    const box=take.box=document.createElement('section');
    box.className='lt-take';
    box.innerHTML=`
      <h4></h4>
      <div class="lt-basis"></div><div class="lt-caution"></div>
      <strong>全体を再生</strong>${actions('全体')}
      <label>演奏した音（1音を選択）<select class="lt-notes"></select></label>
      <div class="lt-target"></div>
      <strong>この音を再生</strong>${actions('この音')}
      <div class="lt-controls">
        <button type="button" class="lt-begin">先頭へ</button>
        <button type="button" class="lt-stop" disabled>■ 停止</button>
        <span role="status">停止</span>
      </div>
      <div class="lt-controls">
        <button type="button" class="lt-focus">この音を表示</button>
        <button type="button" class="lt-full">全体に戻る</button>
      </div>
      <div class="lt-position"><strong></strong><span></span></div>
      <input class="lt-seek" type="range" min="0" step="any" aria-label="再生位置">
      <div class="lt-scale" role="group" aria-label="グラフの表示範囲">
        <span>グラフ</span><button type="button" data-span="0">拡大なし</button>
        <button type="button" data-span="30">30秒</button><button type="button" data-span="10">10秒</button>
      </div>
      <div class="lt-chart"><svg role="img"></svg></div>
      <details class="lt-mix"><summary>再生音量ミキサー</summary>
        <label>自分の演奏<input type="range" data-mix="voice" max="100" value="80"><output></output></label>
        <label>基準音<input type="range" data-mix="guide" max="100" value="35"><output></output></label>
        <small>振り返りだけに適用します。保存する録音の音量は変わりません。</small>
      </details>
      <div class="lt-progress"></div>
      <p role="status"></p>
      <div class="lt-row">
        <a download="ULTRA-TUNE-longtone.wav">WAV保存</a>
        <button type="button" class="lt-delete">削除</button>
        <button type="button" class="lt-retry">同じ設定で再挑戦</button>
      </div>`;
    const get=s=>box.querySelector(s);
    const select=get('.lt-notes'), svg=get('svg'), info=get('p'), seek=get('.lt-seek');
    const range=get('.lt-position strong'), time=get('.lt-position span'), progress=get('.lt-progress');
    const stop=get('.lt-stop'), status=get('.lt-controls span'), save=get('a');
    const [all,one]=box.querySelectorAll('.lt-sources');
    const selected=take.selected=()=>rows[select.value];
    let part, windowRange, span=0, position=0;
    if(recorded)save.href=URL.createObjectURL(take.blob);
    else {
      save.hidden=get('[data-mix=voice]').parentNode.hidden=get('.lt-mix small').hidden=true;
      for(const button of box.querySelectorAll('[data-play]:not([data-play=guide])'))button.disabled=true;
    }
    take.label=name=>{
      get('h4').textContent=name+' ／ '+take.summary;
      box.setAttribute('aria-label',name+'の振り返り');
      svg.setAttribute('aria-label',name+'の'+(recorded?(pitch?'音程差と':'')+'録音レベルの推移':'基準音の区間'));
      get('.lt-delete').setAttribute('aria-label',name+'を削除');
      save.download='ULTRA-TUNE-longtone-'+name+'-'+take.hz+'Hz.wav';
    };
    get('.lt-basis').textContent=take.basis+' ／ '+(!recorded?'録音なし':!take.analyzePitch?'録音のみ':
      pitch?'単音分析（目標±150 cent内・相関0.9以上を採用）':'音程分析を保留');
    const caution=get('.lt-caution');
    if(recorded && guide==='through')caution.textContent='継続中の基準音と演奏を分離できないため、音程の分析を保留します。録音レベルも両方の音を含みます。同時再生ではさらに基準音が重なります。';
    if(recorded && guide==='rest')caution.textContent='予備拍・休息中のお手本がマイクに入り、余韻が演奏の分析に影響することがあります。';

    // Keep the native picker small, including when following a long take.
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

    function detail() {
      const row=selected(), result=row.result;
      get('.lt-target').textContent='第'+(+select.value+1)+'音　記譜 '+row.note.written+' → 実音 '+row.note.concert+
        '（目標 '+targetHz(take,row).toFixed(2)+' Hz）';
      const message=!recorded?'':!result?'グラフを準備中…':
        pitch?result.error||report(result):
        (take.analyzePitch?'音程は判定保留':'録音のみ（音程の分析なし）')+(result.error?'\n'+result.error:'');
      if(info.textContent!==message)info.textContent=message;
    }
    const start=()=>part?.start??0, end=()=>part?.end??duration;
    function move(at,redraw=false) {
      position=Math.min(end(),Math.max(start(),at));
      const view=graphWindow(start(),end(),span,position);
      if(redraw || windowRange?.start!==view.start || windowRange.end!==view.end) {
        windowRange=view;
        graph(svg,api,take,part,view);
      }
      api.graphCursor(svg,left+width*(position-view.start)/(view.end-view.start),left,right);
      seek.value=position-start();
      // Rounded note boundaries need not be exact multiples of the first slot.
      let i=0, hi=rows.length;
      while(hi-i>1) {
        const mid=(hi+i)>>1;
        if(rows[mid].start<=position)i=mid;
        else hi=mid;
      }
      const playing=position<rows[i]?.end;
      if(!part && playing && i!==+select.value) {choose(i);detail()}
      const title=part?'第'+(+select.value+1)+'音のみ':position>=duration?'全体':
        '全体 ・ '+(playing?'第'+(i+1)+'音':'休息');
      if(range.textContent!==title)range.textContent=title;
      const text=clock(position)+' / '+clock(end());
      if(time.textContent!==text)time.textContent=text;
    }
    const zoom=box.querySelectorAll('[data-span]');
    function setZoom(seconds) {
      span=seconds;
      for(const b of zoom)b.setAttribute('aria-pressed',String(+b.dataset.span===span));
      get('.lt-full').disabled=!part && !span;
    }
    function scope(row) {
      if(part===row)return;
      part=row;
      setZoom(0);
      seek.max=end()-start();
      get('.lt-focus').disabled=!!part;
      for(const group of [all,one])group.classList.toggle('lt-current',group===(part?one:all));
    }
    function chooseRange(row) {
      pause();
      status.textContent='停止';
      if(part===row)setZoom(0);
      else scope(row);
      move(start(),true);
      detail();
    }
    function seekTo(at) {
      pause();
      status.textContent='停止';
      move(at);
    }
    function play(group,kind) {
      if(blocked())return;
      pause();
      const row=group===one?selected():null;
      const reset=part!==row || position>=end()-.5/rate;
      scope(row);
      move(reset?start():position,reset);
      player.start(take,kind,position,end(),move,(message,active)=>{
        stop.disabled=!active;
        status.textContent=active?kinds[kind]+'・'+message:message;
        for(const b of group.children)b.setAttribute('aria-pressed',String(b.dataset.play===active));
      });
    }
    for(const group of [all,one])for(const b of group.children)b.onclick=()=>play(group,b.dataset.play);
    stop.onclick=pause;
    get('.lt-begin').onclick=()=>seekTo(start());
    get('.lt-full').onclick=()=>chooseRange(null);
    get('.lt-focus').onclick=select.onchange=()=>chooseRange(selected());
    for(const b of zoom)b.onclick=()=>{setZoom(+b.dataset.span);move(position,true)};
    for(const fader of box.querySelectorAll('[data-mix]')) {
      fader.oninput=()=>{
        fader.nextElementSibling.textContent=fader.value+'%';
        take.mix[fader.dataset.mix]=+fader.value;
        player.mix(take);
      };
      fader.oninput();
    }
    seek.oninput=()=>seekTo(start()+Number(seek.value));
    svg.onclick=e=>{
      const pt=svg.createSVGPoint();
      pt.x=e.clientX;pt.y=e.clientY;
      const x=pt.matrixTransform(svg.getScreenCTM().inverse()).x;
      if(x<left || x>right)return;
      seekTo(windowRange.start+(x-left)/width*(windowRange.end-windowRange.start));
    };
    get('.lt-retry').onclick=()=>{pause();retry(take)};
    get('.lt-delete').onclick=()=>remove(take);
    take.paint=()=>{
      detail();
      progress.textContent=!recorded?'':take.done<rows.length?'グラフを準備中　'+take.done+' / '+rows.length+'音':
        take.unavailable?'録音の欠落などでグラフに表示できない音が'+take.unavailable+'音あります。':'';
      move(position,true);
    };
    take.release=()=>{
      take.disposed=true;
      if(recorded) {URL.revokeObjectURL(save.href);save.removeAttribute('href')}
      // A browser can retain the last tapped button until the next gesture.
      // Drop the recording and observations even if that DOM tree survives.
      take.blob=null;
      rows.length=0;
      box.remove();
    };
    scope(null);
    take.paint();
  }

  function add(data) {
    pause();
    // A model-only exercise never displaces either of the two recordings.
    const model=takes.find(t=>!t.blob);
    if(model)remove(model);
    if(!takes.length) {
      host.innerHTML=`
        <h3>振り返り・聴き比べ</h3>
        <p>予備拍を除き、休息を含みます。基準音は演奏区間だけに鳴ります。音を選ぶとその音だけを表示します。「全体に戻る」で全体の先頭に戻ります。グラフやバーで移動すると停止し、同じ範囲の再生ボタンでその位置から聴けます。</p>
        <div class="lt-comparison"></div>
        <details><summary>グラフと数値の読み方</summary>
          <p>上の音程は目標より高いと＋、低いと−です。検出から約0.25秒とそれ以降の平均を分け、持続部の揺れを標準偏差で示します。灰色は休息、線の空白は無音・欠測・判定保留などです。</p>
          <p>録音レベルはマイク入力のデジタル振幅の実効値（dBFS）です。相対音量は各音の前・中・後で最も大きい区間を0 dBとします。端末や距離、クリック、周囲の音や遅延の影響を受け、実際の音圧・音色・息の質は測れません。</p>
        </details>
        <button type="button" class="lt-clear">すべて削除</button>`;
      host.querySelector('.lt-clear').onclick=()=>{
        pause();
        if(confirm('この画面の振り返りをすべて削除しますか？'))clear();
      };
    }
    if(data.blob && takes.length===2)takes.pop().release();
    const take={...data,pitch:data.analyzePitch && data.guide!=='through',done:0,unavailable:0,mix:{}};
    card(take);
    takes.unshift(take);
    host.querySelector('.lt-comparison').prepend(take.box);
    labels();
  }
  return {pause,add,clear,resume,playing:player.playing};
}
