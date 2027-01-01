import {generate,encode,decode,validateSettings,preset,meters,labels,keys,minorKeys,keyLabel,tonic,midiName} from './sight-score.mjs';
import {drawScore,locateCursor} from './sight-notation.mjs';
import {pitchFrames,analyse} from './sight-analysis.mjs';

const option=(value,label)=>`<option value="${value}">${label}</option>`;
const choices=list=>list.map(([value,label])=>option(value,label)).join('');
const labelMap={tonic:'主音',chord:'主和音',both:'主音＋開始音',first:'開始音',none:'基準音なし'};
const levels=labels.map((name,i)=>[i,name]);
const durations=['八分音符','四分音符','付点四分音符','二分音符','付点二分音符','全音符'];
const locked=['preparing','preview','count','sing','analysing'];
const seed=()=>crypto.getRandomValues(new Uint32Array(1))[0];
const ms=value=>value===null?'判定不能':Math.abs(value)<.008?'ほぼ一致':Math.round(Math.abs(value)*1000)+' ms '+(value<0?'早い':'遅い');
const span=value=>value===null?'判定不能':Math.abs(value)<.012?'ほぼ一致':Math.round(Math.abs(value)*1000)+' ms '+(value<0?'短い':'長い');
const statusLabel={correct:'✔ 合っている',near:'△ 少しずれている',different:'× 異なる音高',unknown:'? 判定不能'};

export function mountSight(host,api){
  let settings=preset(0), score, layouts, state='ready', generation=0, capture, request, frame, transport, attempt=0;
  let activeTake, previousTake, selected, playing, contextTask, unlocked=false, groupRecording=false;
  const nodes=new Set();
  host.classList.add('sight-training');
  host.innerHTML=`
    <div class="sight-start" data-s="start">
      <p>初めて見る楽譜を読み、音を思い浮かべてから歌いましょう。</p>
      <div data-s="classTools"></div>
      <div class="sight-actions">
        <label>練習方法 <select data-s="profile">${choices(levels)}${option(-1,'自由練習')}</select></label>
        <button type="button" class="study-btn" data-s="new">新しい楽譜を出す</button>
      </div>
      <details data-s="details"><summary>練習条件</summary>
        <div class="sight-fields">
          <label>調 <select data-s="key"></select></label>
          <label>調性 <select data-s="minor">${choices([[0,'長調'],[1,'短調']])}</select></label>
          <label>記譜音域の下限 <select data-s="low"></select></label><label>記譜音域の上限 <select data-s="high"></select></label>
          <label>歌う音域 <select data-s="octave">${choices([[0,'記譜音'],[-12,'記譜音の1オクターブ下']])}</select></label>
          <label>小節数 <select data-s="bars">${choices([1,2,3,4,6].map(n=>[n,n+'小節']))}</select></label>
          <label>拍子 <select data-s="meter">${choices(Object.keys(meters).map(x=>[x,x]))}</select></label>
          <label>1分間の拍数 <input type="number" data-s="bpm" min="40" max="200" step="1"></label>
          <label>跳躍の上限 <select data-s="leap">${choices([[2,'順次進行（全音まで）'],[4,'長3度'],[5,'完全4度'],[7,'完全5度'],[9,'長6度'],[12,'1オクターブ']])}</select></label>
          <label>予見時間 <select data-s="previewChoice">${choices([[0,'時間制限なし'],[60,'60秒'],[30,'30秒'],[15,'15秒'],[-1,'予見時間なし'],['custom','任意設定']])}</select></label>
          <label data-s="customPreview" hidden>予見（秒） <input type="number" min="1" max="180" step="1" data-s="preview"></label>
          <label>基準音 <select data-s="reference">${choices(Object.entries(labelMap))}</select></label>
          <label>カウントイン <select data-s="count">${choices([[0,'なし'],[1,'1小節'],[2,'2小節']])}</select></label>
        </div>
        <fieldset><legend>使う音（音階の度数）</legend>${Array.from({length:7},(_,i)=>`<label><input type="checkbox" data-degree="${i}"> ${i+1}度</label>`).join('')}</fieldset>
        <fieldset><legend>使う音価</legend>${durations.map((d,i)=>`<label><input type="checkbox" data-duration="${i}"> ${d}</label>`).join('')}</fieldset>
        <div class="sight-actions">${[['rests','休符（四分・八分）'],['alter','臨時記号'],['ties','タイ'],['click','演奏中のクリック'],['guide','縦ガイド線']].map(([id,name])=>`<label><input type="checkbox" data-s="${id}"> ${name}</label>`).join('')}</div>
        <button type="button" class="study-btn" data-s="apply">条件を適用して出題</button>
      </details>
    </div>
    <section class="sight-paper" aria-label="新曲視唱の楽譜">
      <div class="sight-brief">
        <strong data-s="conditions"></strong>
        <span data-s="position"></span>
        <strong data-s="number" class="sight-number" hidden></strong>
      </div>
      <div class="sight-actions" data-s="before">
        <button type="button" class="study-btn" data-s="referencePlay">基準音をきく</button>
        <button type="button" class="study-btn primary" data-s="practice">録音して視唱する</button>
        <button type="button" class="study-btn" data-s="noMic">録音せずに視唱する</button>
        <button type="button" class="study-btn" data-s="recordClass" hidden>授業を録音する</button>
      </div>
      <div class="sight-actions" data-s="transport" hidden>
        <button type="button" class="study-btn primary" data-s="early" hidden>今から歌う</button>
        <button type="button" class="study-btn" data-s="stop">停止</button>
      </div>
      <div data-s="score" class="sight-score"></div>
      <p data-s="status" role="status"></p>
    </section>
    <section class="sight-result" data-s="result" hidden>
      <h3 data-s="resultTitle" tabindex="-1">振り返り</h3>
      <p data-s="resultNote"></p>
      <div data-s="partControls" class="sight-actions">
        <label>再生範囲 <select data-s="section"></select></label>
        <button type="button" class="study-btn" data-play="guide">お手本</button>
        <button type="button" class="study-btn" data-play="voice">自分の歌声</button>
        <button type="button" class="study-btn" data-play="both">同時再生</button>
        <button type="button" class="study-btn" data-s="playStop">再生を停止</button>
      </div>
      <div class="sight-actions">
        <button type="button" class="study-btn primary" data-s="retry">同じ楽譜でもう一度</button>
        <button type="button" class="study-btn" data-s="slow">テンポを落として再挑戦</button>
        <button type="button" class="study-btn" data-s="next">次の問題へ</button>
        <button type="button" class="study-btn" data-s="save">結果を保存</button>
        <a class="study-btn" data-s="wav" download="ULTRA_TUNE_新曲視唱.wav">WAV保存</a>
        <button type="button" class="study-btn" data-s="previous">前回の歌声</button>
        <button type="button" class="study-btn" data-s="delete">録音を削除</button>
      </div>
      <div data-s="graph" hidden></div>
      <details><summary>演奏のサイクルを振り返る</summary>
        <ol><li>楽譜を把握する。調や休符、跳躍に目を通せた？</li>
        <li>音をイメージする。歌う前に音のつながりを思い浮かべられた？</li>
        <li>演奏の準備をする。歌い出しや次の音の準備はできた？</li>
        <li>演奏する。途中で迷ったとき、拍に戻れた？</li>
        <li>聴いて確かめる。自分の歌声を聴いて次の工夫を考えよう。</li></ol>
        <p>飛ばした段階、時間がかかった段階、正確さ、次の段階へのつながりを自分で確かめましょう。</p>
      </details>
    </section>
    <dialog class="sight-detail" data-s="dialog" aria-label="音符ごとの振り返り">
      <h3 data-s="detailTitle"></h3><p data-s="detailText"></p>
      <div class="sight-actions">
        <button type="button" class="study-btn" data-s="detailListen">この箇所を聴く</button>
        <form method="dialog"><button class="study-btn">閉じる</button></form>
      </div>
    </dialog>`;
  const el=id=>host.querySelector('[data-s="'+id+'"]');
  const act=(name,fn)=>el(name).addEventListener('click',fn);
  const put=(name,value)=>{if(el(name).textContent!==String(value))el(name).textContent=value};
  const sv=api.svg;

  el('low').innerHTML=el('high').innerHTML=Array.from({length:34},(_,i)=>option(i+48,midiName(i+48))).join('');
  function renderKeys(){
    el('key').innerHTML=(Number(el('minor').value)?minorKeys:keys).map((k,i)=>option(i-3,k)).join('');
  }
  el('minor').onchange=()=>{const key=el('key').value;renderKeys();el('key').value=key};
  el('previewChoice').onchange=()=>el('customPreview').hidden=el('previewChoice').value!=='custom';
  function setFields(s){
    el('profile').value=s.level;
    el('minor').value=Number(s.minor);renderKeys();
    for(const id of ['key','low','high','octave','bars','meter','bpm','leap','reference','count'])el(id).value=s[id];
    el('previewChoice').value=[0,60,30,15,-1].includes(s.preview)?s.preview:'custom';
    el('preview').value=s.preview>0?s.preview:45;el('previewChoice').onchange();
    for(const id of ['rests','alter','ties','click','guide'])el(id).checked=s[id];
    host.querySelectorAll('[data-degree]').forEach((n,i)=>n.checked=Boolean(s.notes&(1<<i)));
    host.querySelectorAll('[data-duration]').forEach((n,i)=>n.checked=Boolean(s.values&(1<<i)));
  }
  function fields(){
    const s={level:-1,minor:Boolean(Number(el('minor').value)),meter:el('meter').value,reference:el('reference').value};
    for(const id of ['key','low','high','octave','bars','bpm','leap','count'])s[id]=Number(el(id).value);
    s.preview=Number(el(el('previewChoice').value==='custom'?'preview':'previewChoice').value);
    for(const id of ['rests','alter','ties','click','guide'])s[id]=el(id).checked;
    const mask=selector=>[...host.querySelectorAll(selector)].reduce((value,node,i)=>value+(node.checked?1<<i:0),0);
    s.notes=mask('[data-degree]');s.values=mask('[data-duration]');
    return validateSettings(s);
  }
  const attemptLabel=()=>attempt===0?'初見':'再挑戦 '+attempt+'回目';
  function describe(s){
    const {pulse}=meters[s.meter];
    return keyLabel(s)+' ／ '+s.meter+' ／ '+s.bars+'小節 ／ '+(pulse===3?'付点四分音符':'四分音符')+'＝'+s.bpm+
      ' ／ '+(s.octave?'記譜音の1オクターブ下':'記譜音')+' ／ '+(s.preview>0?'予見 '+s.preview+'秒':s.preview===0?'予見 制限なし':'予見なし');
  }
  function paint(){
    const busy=locked.includes(state), review=state==='review';
    globalThis.UTScreenWake?.('sight',playing || state==='count' || state==='sing' || (state==='preview' && settings.preview>0));
    host.dataset.state=state;
    el('start').hidden=busy||api.learning?.projecting();
    el('before').hidden=busy||review;
    el('transport').hidden=!busy;
    el('early').hidden=state!=='preview';
    el('result').hidden=!review;
    el('referencePlay').hidden=settings.reference==='none';
    el('practice').hidden=Boolean(api.learning?.projecting());
    el('recordClass').hidden=!api.learning?.projecting();
    for(const name of ['details','profile','new'])el(name).hidden=Boolean(contextTask);
    el('noMic').textContent=api.learning?.projecting()?'授業を始める（マイクなし）':'録音せずに視唱する';
    if(!busy&&!playing)put('position',attemptLabel());
    if(!busy&&!playing)el('number').hidden=true;
  }
  function redraw(){
    layouts=drawScore(el('score'),score,sv,api.clef,state==='review'?activeTake?.results:null,inspect);
    put('conditions',describe(settings));
  }
  function release(take){if(take?.url)URL.revokeObjectURL(take.url)}
  function clearTakes(){
    release(activeTake);release(previousTake);activeTake=previousTake=null;
    el('wav').removeAttribute('href');
  }
  function cleanAudio(){
    for(const voice of nodes){if(!api.stopSpoken(voice)){try{voice.osc.stop()}catch{}voice.gain.disconnect()}}
    nodes.clear();
  }
  function stopPlayback(){
    playing=null;cleanAudio();
    if(!locked.includes(state)){
      cancelAnimationFrame(frame);locateCursor(layouts??[],-1,0,false);showBars(-1);paint();
    }
  }
  function cancel(){
    generation++;stopPlayback();cancelAnimationFrame(frame);
    request?.abort();request=null;
    if(capture)api.discard(capture);
    capture=null;transport=null;
    if(locked.includes(state))state='ready';
    paint();showBars(-1);
  }
  function showBars(index){
    if(host.dataset.bar===String(index))return;
    host.dataset.bar=String(index);
    const first=index>=0?Math.min(index,Math.max(0,layouts.length-2)):0;
    layouts?.forEach(({svg},i)=>{svg.toggleAttribute('hidden',index>=0&&(i<first||i>first+1));svg.classList.toggle('sight-current',i===index)});
  }
  function install(next,fromTask=null){
    cancel();clearTakes();
    score=next;settings=score.settings;attempt=0;unlocked=false;contextTask=fromTask;state='ready';
    host.dataset.bar='';setFields(settings);redraw();paint();
    put('status',settings.preview===0?'楽譜を読んで準備できたら視唱しましょう。':'楽譜を見て、準備を始めましょう。');
    el('section').innerHTML=option('all','全体')+score.bars.map((_bar,i)=>option(i,(i+1)+'小節目')).join('');
    return score;
  }
  function newProblem(s){
    try{
      let next=generate(s,seed());
      for(let i=0;i<4&&score&&encode(next)===encode(score);i++)next=generate(s,seed());
      install(next);
    }catch(error){put('status',error.message)}
  }
  el('profile').onchange=()=>{
    const value=Number(el('profile').value);
    if(value<0){el('details').open=true;return}
    newProblem(preset(value));
  };
  act('apply',()=>{try{const next=generate(fields(),seed());install(next);el('details').open=false}catch(error){put('status',error.message)}});
  act('new',()=>newProblem(settings));
  act('next',()=>{const next=settings;if(contextTask)api.learning?.exit();newProblem(next)});
  act('retry',()=>retry(false));act('slow',()=>retry(true));
  function retry(slow){
    stopPlayback();
    release(previousTake);previousTake=activeTake;activeTake=null;
    attempt++;state='ready';
    if(slow){
      settings={...settings,bpm:Math.max(40,settings.bpm-12)};
      score={...score,settings};setFields(settings);
    }
    redraw();paint();put('status','同じ楽譜で再挑戦します。歌う前に楽譜を確かめましょう。');
  }

  function tone(midi,start,duration,level=.22,freq=api.frequency(midi)){
    const ctx=api.context(),osc=api.tone(ctx,freq),gain=ctx.createGain(),end=start+duration;
    const edge=Math.min(.018,duration/3);
    gain.gain.setValueAtTime(0,start);gain.gain.linearRampToValueAtTime(level,start+edge);
    gain.gain.setValueAtTime(level,end-edge);gain.gain.linearRampToValueAtTime(0,end);
    osc.connect(gain);gain.connect(api.output());
    const node={osc,gain};nodes.add(node);
    osc.onended=()=>{nodes.delete(node);osc.disconnect();gain.disconnect()};
    osc.start(start);osc.stop(end+.003);
  }
  act('referencePlay',async()=>{
    if(locked.includes(state))return;
    stopPlayback();
    const token=++generation;
    if(!await api.enable()||token!==generation)return;
    const start=api.context().currentTime+.028, root=tonic(settings)+settings.octave;
    const first=score.events.find(event=>event.midi!==null)?.midi+settings.octave;
    if(['tonic','both'].includes(settings.reference))tone(root,start,.50);
    if(settings.reference==='chord')for(const offset of [0,settings.minor?3:4,7])tone(root+offset,start,.70,.10);
    if(['first','both'].includes(settings.reference)&&Number.isFinite(first))tone(first,start+(settings.reference==='both'?.65:0),.45);
  });

  async function practise(record,group=false){
    if(locked.includes(state))return;
    stopPlayback();groupRecording=group;state='preparing';paint();
    const serial=++generation;
    put('status',record?'マイクと録音を準備しています…':'音声を準備しています…');
    try{
      if(record){
        request=new AbortController();
        const pending=await api.prepare(request.signal);
        if(serial!==generation){api.discard(pending);return}
        request=null;capture=pending;capture.cap.accept=false;
      }else if(!await api.enable())throw Error('音声を開始できません。');
      if(serial!==generation)return;
      if(settings.preview<0){startCount();return}
      state='preview';paint();
      const deadline=settings.preview>0?performance.now()+settings.preview*1000:null;
      put('status','予見｜楽譜を読んで音をイメージしましょう。');
      function wait(){
        if(serial!==generation||state!=='preview')return;
        const remaining=deadline===null?null:deadline-performance.now();
        if(remaining!==null&&remaining<=0){startCount();return}
        el('number').hidden=remaining===null;put('number',remaining===null?'':Math.ceil(remaining/1000));
        frame=requestAnimationFrame(wait);
      }
      wait();
    }catch(error){
      if(serial!==generation)return;
      cancel();put('status',record?'マイクを使えませんでした。「録音せずに視唱する」から続けられます。':error.message);
    }
  }
  act('practice',()=>practise(true));act('noMic',()=>practise(false));
  act('recordClass',()=>practise(true,true));act('early',()=>startCount());
  act('stop',()=>{if(state==='sing')void finish(true);else{cancel();put('status','練習を取り消しました。')}});
  function startCount(){
    cancelAnimationFrame(frame);
    const ctx=api.context(), meter=meters[settings.meter], beat=60/settings.bpm, unit=beat/meter.pulse;
    const count=meter.beats*settings.count, speech=count?api.count(beat,count):null;
    const begin=ctx.currentTime+.036, origin=begin+count*beat;
    transport={ctx,beat,unit,count,begin,origin,total:score.total*unit,ref:api.reference()};
    state=count?'count':'sing';paint();showBars(0);
    if(capture)capture.cap.accept=true;
    for(let i=0;i<count;i++){
      const at=begin+i*beat;
      api.click(at,i%meter.beats===0,nodes);api.speak(speech,at,i+1,beat,nodes);
    }
    if(settings.click)for(let i=0;i<score.total/meter.pulse;i++)api.click(origin+i*beat,i%meter.beats===0,nodes);
    tick();
  }
  function tick(){
    const t=transport;if(!t)return;
    const elapsed=t.ctx.currentTime-t.origin;
    if(elapsed>=t.total){void finish(false);return}
    if(elapsed<0){
      const ordinal=api.ordinal(t.ctx.currentTime-t.begin,t.beat,t.count);
      put('status','カウントイン');put('position','予備拍');el('number').hidden=!ordinal;put('number',ordinal||'');
    }else{
      if(state!=='sing'){state='sing';paint()}
      el('number').hidden=true;
      const time=elapsed/t.unit, index=Math.min(score.bars.length-1,Math.floor(time/score.length));
      showBars(index);locateCursor(layouts,index,time-index*score.length,settings.guide);
      put('position',(index+1)+'小節・'+(Math.floor(time%score.length/score.pulse)+1)+'拍');
      put('status',capture?'● 録音中':'歌唱中（マイクなし）');
    }
    frame=requestAnimationFrame(tick);
  }
  async function finish(stopped){
    const t=transport;if(!t)return;
    transport=null;cancelAnimationFrame(frame);cleanAudio();
    const held=capture;capture=null;const token=generation;
    const duration=Math.min(t.total,Math.max(0,t.ctx.currentTime-t.origin));
    if(duration<.075){if(held)api.discard(held);state='ready';paint();return}
    state='analysing';paint();put('status','録音を確認しています…');
    let audio,frames=null,results=null;
    try{
      if(held){
        audio=await api.finish(held,t.origin,duration);
        if(token!==generation)return;
        if(audio.coverage>=.7&&!groupRecording){
          frames=await pitchFrames(audio.pcm,audio.rate,t.ref,api.detect,()=>token===generation);
          if(token!==generation)return;
          results=analyse(score,frames,t.unit,duration,audio.method==='worklet');
        }
      }
    }catch{
      if(token!==generation)return;
    }
    if(token!==generation)return;
    unlocked=true;state='review';
    activeTake={audio,frames,results,duration,ref:t.ref,unit:t.unit,attempt:attemptLabel(),stopped,group:groupRecording,at:Date.now(),url:audio?.blob?URL.createObjectURL(audio.blob):null};
    showResult();
  }

  function drawGraph(data){
    const host=el('graph');host.replaceChildren();
    if(!data.frames?.some(frame=>frame.midi!==null)){host.hidden=true;return}
    const svg=sv('svg',{viewBox:'0 0 500 140',role:'img','aria-label':'時間に沿った目標音高と検出された歌声の音程グラフ'});
    const duration=score.total*data.unit, pitchMin=settings.low+settings.octave-4, pitchMax=settings.high+settings.octave+4;
    const x=t=>20+t/duration*460;
    const y=m=>115-Math.min(1,Math.max(0,(m-pitchMin)/(pitchMax-pitchMin)))*95;
    for(const note of score.events)if(note.midi!==null)svg.append(sv('line',{x1:x(note.start*data.unit),x2:x(note.end*data.unit),
      y1:y(note.midi+settings.octave),y2:y(note.midi+settings.octave),stroke:'#3a4c63','stroke-width':2,'stroke-dasharray':'4 3'}));
    let path='',connected=false;
    for(const f of data.frames){
      if(f.midi===null){connected=false;continue}
      path+=(connected?'L':'M')+x(f.time).toFixed(1)+' '+y(f.midi).toFixed(1)+' ';connected=true;
    }
    svg.append(sv('path',{d:path,fill:'none',stroke:'#285eae','stroke-width':1.7}));
    const text=document.createElement('p');text.textContent='音程グラフ｜破線：目標　実線：検出された歌声';
    host.append(text,svg);host.hidden=false;
  }
  function showResult(focus=true){
    paint();redraw();showBars(-1);
    put('resultTitle','振り返り｜'+activeTake.attempt);
    put('status',activeTake.stopped?'途中で停止した記録です。':'視唱が終わりました。');
    const words=activeTake.results?'音符・休符を選ぶと詳細を確認できます。音符の左が音高、右がリズムです。 ✔ 良好　△ 要確認　× ずれ　? 判定不能':
      activeTake.group?'授業の録音です。学級全体の歌声とお手本を聴き比べられます。':'自動判定なし。お手本を聴いて、自分の演奏を振り返りましょう。';
    put('resultNote',words);
    el('wav').hidden=!activeTake.url;el('delete').hidden=!activeTake.url&&!previousTake?.url;
    if(activeTake.url)el('wav').href=activeTake.url;
    el('previous').hidden=!previousTake?.audio;
    host.querySelectorAll('[data-play]').forEach(b=>b.disabled=b.dataset.play!=='guide'&&!activeTake.audio);
    drawGraph(activeTake);
    if(focus){el('resultTitle').focus({preventScroll:true});el('score').scrollIntoView({block:'nearest'})}
  }
  function describeAnalysis(item){
    if(item.event.midi===null)return {title:'休符',text:{quiet:'休符の間に持続した歌声は検出されませんでした。',
      sound:'休符に重なる持続音が検出されました。',unknown:'休符を判定できる録音が不足しています。'}[item.status]};
    const detected=item.actual===null?'判定不能':midiName(Math.round(item.actual));
    const diff=item.cents===null?'':'（'+(item.cents>=0?'+':'')+item.cents+' cent）';
    const stability=item.spread===null?'判定不能':item.spread>48?'揺れが大きい（幅 '+item.spread+' cent）':'幅 '+item.spread+' cent';
    return {title:'第'+(item.event.event.bar+1)+'小節の音符',text:
      '音高 '+statusLabel[item.pitch]+'｜目標 '+midiName(item.target)+' ／ 検出 '+detected+diff+
      '。安定性 '+stability+'。発音 '+ms(item.onset)+'。長さ '+span(item.length)+'。'};
  }
  function inspect(item,element){
    host.querySelector('.sight-selected')?.classList.remove('sight-selected');
    element.classList.add('sight-selected');selected=item;
    const detail=describeAnalysis(item);
    const former=previousTake?.results?.find(result=>result.event.event.id===item.event.event.id);
    put('detailTitle',detail.title);
    put('detailText',former?'今回｜'+detail.text+'\n前回｜'+describeAnalysis(former).text:detail.text);
    el('dialog').showModal();
  }
  el('dialog').onclick=event=>{if(event.target===el('dialog'))el('dialog').close()};
  el('dialog').addEventListener('close',()=>host.querySelector('.sight-selected')?.classList.remove('sight-selected'));
  act('detailListen',()=>{
    if(!selected)return;el('dialog').close();
    const {start,end}=selected.event;void replay(activeTake.audio?'both':'guide',activeTake,[start,end]);
  });
  function range(){
    const section=el('section').value;
    return section==='all'?[0,score.total]:[Number(section)*score.length,(Number(section)+1)*score.length];
  }
  async function replay(kind,take,segment){
    if(!unlocked||locked.includes(state)||!take)return;
    stopPlayback();const token=++generation;
    if(!await api.enable()||token!==generation)return;
    const [from,to]=segment,ctx=api.context(),origin=ctx.currentTime+.04, unit=take.unit;
    if(kind!=='voice')for(const note of score.events)if(note.midi!==null&&note.end>from&&note.start<to){
      const start=Math.max(note.start,from),end=Math.min(note.end,to),hz=take.ref*Math.pow(2,(note.midi+settings.octave-69)/12);
      tone(note.midi,origin+(start-from)*unit,(end-start)*unit*.96,kind==='both'?.16:.23,hz);
    }
    if(kind!=='guide'&&take.audio){
      const {pcm,rate}=take.audio,buffer=ctx.createBuffer(1,pcm.length,rate);buffer.copyToChannel(pcm,0);
      const osc=ctx.createBufferSource(),gain=ctx.createGain();gain.gain.value=kind==='both'?.48:.75;osc.buffer=buffer;
      osc.connect(gain);gain.connect(api.output());
      const node={osc,gain};nodes.add(node);osc.onended=()=>{nodes.delete(node);gain.disconnect();osc.disconnect()};
      const duration=Math.min((to-from)*unit,buffer.duration-from*unit);
      if(duration>0)osc.start(origin,from*unit,duration);
      else {nodes.delete(node);osc.disconnect();gain.disconnect()}
    }
    playing={token};paint();put('status',kind==='voice'?'歌声を再生中':kind==='both'?'お手本と歌声を再生中':'お手本を再生中');
    function draw(){
      if(playing?.token!==token)return;
      const time=from+Math.max(0,ctx.currentTime-origin)/unit;
      if(time>=to){stopPlayback();put('status','再生が終わりました。');return}
      const bar=Math.floor(time/score.length);
      showBars(bar);locateCursor(layouts,bar,time-bar*score.length,settings.guide);
      frame=requestAnimationFrame(draw);
    }
    draw();
  }
  for(const button of host.querySelectorAll('[data-play]'))button.onclick=()=>replay(button.dataset.play,activeTake,range());
  act('playStop',()=>{stopPlayback();put('status','再生を停止しました。')});
  act('previous',()=>replay('voice',previousTake,range()));
  act('delete',()=>{
    stopPlayback();
    for(const take of [activeTake,previousTake])if(take){release(take);take.url=take.audio=null}
    el('wav').removeAttribute('href');showResult(false);
  });
  act('save',()=>{
    if(!activeTake)return;
    const items=layouts.map(({svg},i)=>{
      const graphic=svg.cloneNode(true);
      graphic.removeAttribute('hidden');
      graphic.lastElementChild.setAttribute('visibility','hidden');
      return {title:(i+1)+'小節目',art:[graphic],lines:activeTake.results
        ?.filter(item=>item.event.event.bar===i).map(item=>describeAnalysis(item).text)??[]};
    });
    api.learning?.exportResult('sight',{title:'新曲視唱の振り返り',at:activeTake.at,conditions:describe(settings),
      summary:[activeTake.attempt+(activeTake.stopped?' ／ 途中停止':'')],items},contextTask);
  });
  return {
    enter(){api.preload();if(!score)install(generate(settings,seed()));else paint()},
    stop:cancel,active:()=>locked.includes(state)||!!playing,
    referenceChanged(){if(!locked.includes(state))put('status','基準ピッチを変更しました。開始前に基準音を確認できます。')},
    classTools:el('classTools'),paint,describe,
    newForClass(){if(!locked.includes(state)&&!contextTask)newProblem(settings)},
    assignment(type){return {s:{v:1,...settings},p:type==='fixed'?encode(score):undefined}},
    restore(data,task){
      const {v,...s}=data.s;
      validateSettings(s);
      if(v!==1)throw Error('この課題の出題ルールには対応していません。');
      install(data.m==='fixed'?decode(s,data.p):generate(s,seed()),task);
    },
    endTask(){contextTask=null;newProblem(preset(0))}
  };
}
