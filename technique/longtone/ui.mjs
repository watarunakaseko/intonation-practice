import {preset, types, directions, guides, dynamics, roots, custom, pitchedScale, validate, practice, cueScheduler} from './practice.mjs?v=223';
import {reviews,segments} from './review.mjs?v=223';

const key='longtone-settings-v1';
const titles=['練習の種類と音域','音列と進行','テンポと拍子','持続と休息','練習時間','基準音と録音','確認と開始'];
const choose=(id,label)=>`<label>${label}<select data-l="${id}"></select></label>`;
const number=(id,label,min,max)=>`<label>${label}<input data-l="${id}" type="number" inputmode="numeric" required min="${min}" max="${max}"></label>`;
const button=(id,label)=>`<button type="button" data-l="${id}">${label}</button>`;
const clock=seconds=>Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
const list=values=>Object.fromEntries(values.map(v=>[v,v]));
const mixWarning='基準音と演奏をマイクで分離できません。継続中は録音のみです。分析には「なし」をおすすめします。';

function score(host,note,clef,music,series) {
  // A single isolated pitch on a staff, no implied key signature or duration.
  const {svg,glyphs}=music;
  const position=n=>n.oct*7+n.letter-(clef==='bass'?18:30);
  const d=position(note), y=76-6.25*d;
  const heights=series.map(p=>76-6.25*position(p.note));
  const top=Math.min(0,Math.min(...heights)-23), bottom=Math.max(104,Math.max(...heights)+19);
  const staff=svg('svg',{viewBox:'0 '+top+' 142 '+(bottom-top),'aria-hidden':true});
  const line=(a,b,l)=>staff.append(svg('line',{x1:a,x2:b,y1:l,y2:l,stroke:'#152839','stroke-width':1.35}));
  staff.append(svg('image',{href:glyphs[clef],x:0,y:4,width:45,height:97}));
  for(let j=0;j<=8;j+=2) line(43,140,76-6.25*j);
  for(let j=-2;j>=d;j-=2) line(88,122,76-6.25*j);
  for(let j=10;j<=d;j+=2) line(88,122,76-6.25*j);
  if(note.alter) {
    const [name,w,h,anchor]={
      '-2':['doubleflat',18,27,20],'-1':['flat',10,25,19],1:['sharp',12,30,15],2:['doublesharp',12,14,7]
    }[note.alter];
    staff.append(svg('image',{href:glyphs[name],x:79-w/2,y:y-anchor,width:w,height:h}));
  }
  staff.append(svg('ellipse',{cx:105,cy:y,rx:9,ry:5,fill:'#152839',transform:'rotate(-18 105 '+y+')'}));
  host.replaceChildren(staff);
}

function audioPlan(api,plan,s,origin,context,bus) {
  const nodes=new Set();
  const schedule=cueScheduler(plan,s,({note,from,to})=>{
    const source=api.oscillator(note.midi,s.mode==='group'?'bbClarinet':s.instrument);
    const gain=context.createGain(), a=origin+from,b=origin+to;
    gain.gain.setValueAtTime(0,a);
    gain.gain.linearRampToValueAtTime(.32,a+.012);
    gain.gain.setValueAtTime(.32,b-.012);
    gain.gain.linearRampToValueAtTime(0,b);
    source.connect(gain);gain.connect(bus);
    const node={source,gain};
    nodes.add(node);
    source.onended=()=>{nodes.delete(node);source.disconnect();gain.disconnect()};
    source.start(a);source.stop(b);
  });
  return {schedule,cancel(){
    for(const {source,gain} of nodes){gain.disconnect();source.stop()}
    nodes.clear();
  }};
}

export function mount(host,api) {
  const music=api.music;
  host.innerHTML=`
    <header class="lt-row">${button('back','練習を選び直す')}<h1>ロングトーン</h1>${button('help','使い方')}</header>
    <div class="lt-setup">
      <h2 tabindex="-1" data-l="title"></h2>
      <div class="lt-steps" aria-hidden="true">${titles.map(()=>'<i></i>').join('')}</div>
      <section>
        ${choose('mode','練習の種類')}${choose('instrument','楽器')}
        ${choose('octave','低い方の実音のオクターブ')}${choose('span','音階の広さ')}
        <p>中央のドは C4。無理なく出せる範囲を選びましょう。合奏は実音（ドイツ音名）だけを表示します。</p>
        ${button('preset','基本のB　半音階往復・8拍＋4拍休息・BPM 60')}
        ${button('reuse','前回の設定を確認する')}
      </section>
      <section>
        ${choose('type','音列')}${choose('root','実音の主音・単音')}${choose('direction','進み方')}
        <div data-l="custom">
          <div class="lt-row">${choose('name','実音')}${choose('register','オクターブ')}${button('add','追加')}</div>
          <p data-l="pool"></p>${button('undo','最後を取り消す')}${button('clear','全て外す')}
        </div>
        <p>ドイツ音名の B はシ♭、H はシ。下行は高い方から始めます。</p>
        <details><summary>音列を確かめる</summary><p data-l="preview"></p></details>
      </section>
      <section>
        ${number('bpm','テンポ（BPM）',40,240)}${choose('meter','拍子')}${choose('countIn','予備拍')}
        <p data-l="unit"></p>
        <details><summary>音声カウント・クリック音量</summary>${button('mixer','メトロノームを開く')}</details>
      </section>
      <section>
        ${number('hold','音を伸ばす拍数',1,32)}${choose('restOn','音ごとの休息')}${number('rest','休む拍数',1,32)}
        <p>息が苦しくなる前に休みましょう。いつでも停止できます。</p>
        <details><summary>強弱の目安</summary>${choose('dynamic','伸ばしながら')}</details>
      </section>
      <section>
        ${choose('limit','終了条件')}${number('rounds','音列の反復回数',1,9999)}
        <div class="lt-row" data-l="time">${number('minutes','分',0,166)}${number('seconds','秒',0,59)}</div>
        <p data-l="rule"></p>
      </section>
      <section>
        ${choose('guide','基準音')}
        <p data-l="cueHelp"></p>
        <div data-l="solo">
          ${choose('record','マイクを使う練習')}
          <p data-l="warning"></p>
          <details><summary>録音と分析について</summary><p>録音は予備拍の後から最長10分。休息も録音し、演奏部分だけを分析します。最新2回をこの画面だけに保持します。周囲の許可を確かめ、分析時はイヤホンなどで回り込みを減らしてください。</p></details>
        </div>
      </section>
      <section>
        <div data-l="summary"></div>
        <details><summary>音列と表示を確かめる</summary><p data-l="all"></p></details>
      </section>
      <div class="lt-row lt-actions">${button('prev','戻る')}${button('next','次へ')}</div>
    </div>
    <div data-l="volume"><label>基準音量 <input type="range" min="0" max="100" data-l="level"><output data-l="percent"></output></label></div>
    <div data-l="stage">
      <div class="lt-board" data-l="board">
        <div class="lt-signal"><b data-l="phase"></b><strong data-l="beats"></strong><span><span data-l="ahead"></span><small data-l="shape"></small></span></div>
        <div class="lt-pitches">
          <div class="lt-now"><span data-l="nowLabel"></span><strong data-l="current"></strong><b data-l="concert"></b></div>
          <div data-l="staff"></div>
          <div class="lt-next"><span>次の音</span><strong data-l="future"></strong><b data-l="actual"></b></div>
        </div>
        <div class="lt-track"><div data-l="bar"></div></div>
        <div class="lt-meta"><span data-l="pulse"></span><span data-l="cue"></span><span data-l="remain"></span></div>
      </div>
      <div class="lt-row lt-run">${button('start','▶ 開始')}${button('zoom','拡大表示')}${button('metro','メトロノーム')}${button('edit','設定に戻る')}</div>
      <div data-l="tools"></div><div data-l="arm" hidden></div>
    </div>
    <p role="alert" data-l="error"></p>
    <div data-l="review"></div>`;
  const get=id=>host.querySelector('[data-l="'+id+'"]');
  const pages=[...host.querySelectorAll('.lt-setup > section')];
  const put=(id,text)=>{const node=get(id);if(node.textContent!==text) node.textContent=text};
  const field=id=>get(id).value;
  const show=(id,on)=>{get(id).closest('label').hidden=!on};
  const options=(id,values,selected=field(id))=>{
    const el=get(id);
    el.replaceChildren(...Object.entries(values).map(([key,label])=>new Option(label,key)));
    if(Object.hasOwn(values,selected)) el.value=selected;
  };
  options('mode',{solo:'個人練習',group:'基礎合奏'});
  options('instrument',Object.fromEntries(Object.entries(music.instruments).filter(([k])=>k!=='custom').map(([k,v])=>[k,v.name])));
  options('octave',list([1,2,3,4,5,6]));
  options('span',{1:'1オクターブ',2:'2オクターブ'});
  options('type',types);options('direction',directions);
  options('name',list(music.concertNames)); options('register',list([1,2,3,4,5,6,7]));
  options('meter',list(['2/4','3/4','4/4','6/8']));
  options('countIn',{0:'なし',1:'1小節',2:'2小節'});
  options('restOn',{yes:'あり',no:'なし'});options('dynamic',dynamics);
  options('limit',{rounds:'反復回数',time:'時間を指定',free:'無制限'});
  options('guide',guides);
  options('record',{off:'録音しない',record:'録音のみ',analyze:'録音して音程を分析'});
  const review=reviews(get('review'),api);
  const solo=()=>field('mode')==='solo';
  const rests=()=>field('restOn')==='yes';
  let notes=[],step,settings,plan,previous,shared=false,dirty=false,lastPitch;
  let running=false,finishing=false,request,take,completed,generation=0;
  let record='off',hz;
  const locked=()=>running || finishing || !!request;
  const volume=()=>{
    get('level').value=api.volume.value;
    put('percent',api.volume.value+'%');
  };
  get('level').oninput=()=>{
    api.volume.value=field('level');api.volume.dispatchEvent(new Event('input'));volume();
  };
  function fill(s) {
    options('root',list(roots(s.type,music)),s.root);
    for(const [k,v] of Object.entries(s)) if(k!=='notes') get(k).value=v;
    get('minutes').value=Math.floor(s.seconds/60);get('seconds').value=s.seconds%60;
    get('restOn').value=s.rest?'yes':'no';get('rest').value=s.rest||4;
    get('register').value=s.octave;get('record').value='off';
    notes=s.notes.slice();
    volume();
  }
  function read() {
    const s={...preset};
    for(const k of Object.keys(s)) {
      if(k==='notes') continue;
      s[k]=typeof s[k]==='number'?Number(field(k)):field(k);
    }
    s.notes=custom(s.type)?notes.slice():[];
    if(!solo()) s.instrument='C';
    if(!rests()) s.rest=0;
    s.seconds=s.limit==='time'?60*Number(field('minutes'))+Number(field('seconds')):preset.seconds;
    if(s.limit!=='rounds') s.rounds=1;
    return s;
  }
  function preview(s,items) {
    const label=s.type==='random'?'抽選候補　':'';
    return label+items.map(n=>s.mode==='solo'?n.written+'（'+n.concert+'）':n.concert).join(s.type==='random'?'、':' → ');
  }
  function refresh() {
    const s=read();
    show('instrument',solo());
    get('reuse').hidden=!previous || dirty || shared;
    show('direction',pitchedScale(s.type));show('root',!custom(s.type));
    get('custom').hidden=!custom(s.type);
    put('pool',notes.length?notes.join(s.type==='random'?'、':' → '):'演奏する音を追加します（40音まで）。');
    get('add').disabled=notes.length>=40;
    if(step===2) {
      try { put('preview',preview(s,practice(s,music).series)) } catch { put('preview','音を選んでください。') }
    }
    put('unit',s.meter==='6/8'?'八分音符が1拍です。毎拍鳴らすには八分の音量を上げてください。':'四分音符が1拍です。');
    show('rest',rests());
    show('rounds',s.limit==='rounds');get('time').hidden=s.limit!=='time';
    put('rule',s.limit==='time'?'合計1〜9999秒。予備拍を除き休息を含みます。途中でも時間ちょうどに止まります。':
      s.limit==='free'?'停止するまで繰り返します。':'最後の休息を含めて1回。'+(s.type==='random'?'候補数と同じ回数だけ抽選して1回です。':''));
    get('solo').hidden=!solo();
    put('warning',s.guide==='through'?mixWarning:'音程は目安です。周囲の音やスピーカーの音も入る場合があります。');
    put('cueHelp',s.guide==='off'?'合図と表示を頼りに、自分で音をイメージします。':
      (s.rest*60/s.bpm<.5?'休息がないか短いため予告音は鳴りません。':'次の実音を休息の終わり近くに示します。')+
      (s.guide==='through'?'最初の演奏から鳴り、演奏中も続きます。':'演奏前には消音します。'));
    get('volume').hidden=step<6 || s.guide==='off';
  }
  function describe(s) {
    return [s.mode==='solo'?music.instruments[s.instrument].name:'基礎合奏',
      custom(s.type)?types[s.type]+' '+s.notes.length+'音':s.root+s.octave+' '+types[s.type]+(pitchedScale(s.type)?' '+s.span+'oct '+directions[s.direction]:''),
      s.meter+'　BPM '+s.bpm+'　予備拍 '+s.countIn+'小節',
      '持続 '+s.hold+'拍 ・ 休息 '+s.rest+'拍 ・ '+dynamics[s.dynamic],
      s.limit==='time'?clock(s.seconds):s.limit==='free'?'無制限':s.rounds+'回',
      '基準音 '+guides[s.guide]].join(' ／ ');
  }
  function navigate(n) {
    if(locked())return;
    put('error','');
    if(n===7) {
      try {
        settings=validate(read(),music);
        plan=practice(settings,music);
      } catch(e) { put('error',e.message);return }
      record=solo()?field('record'):'off';
      if(!shared && !api.learning.active()) {
        try{ localStorage.setItem(key,JSON.stringify(settings)); previous=settings;dirty=false }catch{}
      }
      api.configure(settings);
      const details=describe(settings).split(' ／ ');
      details[5]+=' ・ A='+api.hz()+' Hz'+(solo()?' ・ '+get('record').selectedOptions[0].text:'');
      get('summary').replaceChildren();
      details.forEach((text,i)=>api.learning.button(get('summary'),text,()=>navigate(i+1)).title=titles[i]+'を変更');
      put('all',preview(settings,plan.series));
      put('start',record==='off'?'▶ 開始':'● 録音して開始');
      if(record!=='off' && settings.guide==='through') put('error',mixWarning);
      const width=Math.max(...plan.series.map(n=>settings.mode==='group'?n.concert.length*.74:n.written.length));
      get('board').style.setProperty('--lt-scale',Math.min(1,3.42/width));
      lastPitch=null;draw(-1);
    } else {
      plan=null;
      review.pause();
    }
    step=n;
    pages.forEach((p,i)=>p.hidden=i+1!==n);
    put('title','①②③④⑤⑥⑦'[n-1]+' '+(n===6&&!solo()?'基準音':titles[n-1]));
    host.querySelectorAll('.lt-steps i').forEach((el,i)=>el.classList.toggle('lt-past',i<n));
    get('prev').hidden=n===1; get('next').hidden=n===7;
    get('stage').hidden=n!==7;get('review').hidden=n!==7 || !solo();
    refresh();
    get('title').focus({preventScroll:true});
    document.querySelector('.app').scrollTop=0;
  }
  function local(){
    previous=null;
    try { previous=validate(JSON.parse(localStorage.getItem(key)),music) }catch{}
    shared=dirty=false;
    fill(previous||preset);
  }
  function changed() { dirty=true;put('error','');refresh() }
  host.querySelector('.lt-setup').oninput=e=>{
    if(e.target===get('type')) {
      options('root',list(roots(field('type'),music)));
      if(field('type')==='random') notes=[...new Set(notes)];
    }
    if(e.target===get('octave')) get('register').value=field('octave');
    if(e.target===get('mode') && !solo()) {review.clear();get('record').value='off'}
    changed();
  };
  get('add').onclick=()=>{
    const label=field('name')+field('register');
    if(field('type')==='random' && notes.includes(label))return put('error','この音はすでに候補にあります。');
    notes.push(label);changed();
  };
  get('clear').onclick=()=>{notes=[];changed()};
  get('undo').onclick=()=>{notes.pop();changed()};
  get('preset').onclick=()=>{fill({...preset,mode:field('mode'),instrument:field('instrument')});changed();navigate(2)};
  get('reuse').onclick=()=>{fill(previous);navigate(7)};
  get('prev').onclick=()=>navigate(step-1);
  get('next').onclick=()=>{
    for(const el of pages[step-1].querySelectorAll('input')) if(!el.closest('[hidden]') && !el.reportValidity())return;
    const s=read();
    if(step===2 && custom(s.type) && !notes.length)return put('error','音を1つ以上選んでください。');
    if(step===5 && s.limit==='time' && (s.seconds<1 || s.seconds>9999))return put('error','合計1〜9999秒で指定してください。');
    navigate(step+1);
  };

  function draw(t,countNote='') {
    const state=plan.read(t),{phase,current,next,progress,beats,remaining,sounding}=state;
    const group=settings.mode==='group', count=phase==='count', rest=phase==='rest';
    const board=get('board');
    if(board.dataset.phase!==phase)board.dataset.phase=phase;
    put('phase',({ready:'準備',count:'予備拍',play:'伸ばす',rest:'休息',end:'終了'})[phase]);
    put('beats',count?String(state.number):current?'あと'+beats+'拍':'');
    const after=state.restAhead?'休息 '+state.restAhead+'拍':next?'続けて':'終了へ';
    put('ahead',count?countNote:rest?(next?'次へ':'終了へ'):current?after:'');
    put('shape',current && !count && !rest?dynamics[settings.dynamic]:'');
    put('nowLabel',rest?'前の音':group?'実音':'記譜音');
    const big=n=>n?(group?n.concert:n.written):'—';
    const small=n=>!group && n?'実音 '+n.concert:'';
    put('current',big(current));put('concert',small(current));
    put('future',next?big(next):'なし');put('actual',small(next));
    if(lastPitch!==current) {
      lastPitch=current;
      if(current)score(get('staff'),current.note,group?'treble':music.instruments[settings.instrument].clef,music,plan.series);
      else get('staff').replaceChildren();
    }
    get('bar').style.transform='scaleX('+(progress??1)+')';
    const meter=Number(settings.meter[0]);
    const pulse=1+Math.floor(Math.max(0,t)/plan.beat+1e-8)%meter;
    put('pulse',current?(phase==='ready'?settings.meter:pulse+' / '+meter+'拍'):'');
    const cue=sounding?'♪ '+sounding.concert:phase==='ready'?guides[settings.guide]:'基準音 休止';
    put('cue',settings.guide==='off'?'基準音なし':!Number(api.volume.value)?'基準音 0%':cue);
    put('remain',Number.isFinite(remaining)?'残り '+clock(remaining):'無制限');
    // Stop collecting at ten minutes even for unlimited runs. Assemble the
    // take and render the review only after the last click has played.
    if(take && t>=plan.begin+600) {
      api.discardCapture(take);
      completed=take;take=null;
      controls();
      put('error','録音は10分で終了しました。練習は続きます。');
    }
    return settings.bpm;
  }
  function controls() {
    host.classList.toggle('lt-playing',running || !!request);
    get('start').disabled=finishing && !running;
    get('edit').disabled=locked();
    get('title').closest('.lt-setup').inert=locked();
    if(!locked() && document.activeElement===get('start'))get('start').scrollIntoView({block:'nearest'});
    put('start',request?'準備を中止':running?(take?'■ 停止・録音中':'■ 停止'):record==='off'?'▶ もう一度':'● 再挑戦');
    api.updateMetroLevel();
  }
  async function finishTake() {
    const id=generation, input=take||completed, session=plan;
    take=completed=null;finishing=true;controls();
    try {
      const data=await api.finishCapture(input,input.start+session.end-session.begin);
      if(id!==generation)return;
      review.add({...data,rows:segments(session,data.duration),hz,summary:settingsSummary(),
        guide:settings.guide,analyzePitch:record==='analyze'});
      put('error','');
    } catch(e) {
      if(id===generation) put('error',e.message);
    } finally {
      if(id===generation){finishing=false;controls()}
    }
  }
  function settingsSummary() {
    return types[settings.type]+'　BPM '+settings.bpm+'　A='+hz+' Hz';
  }
  function stop(ended=false) {
    if(request){generation++;request.abort();request=null;put('error','録音の準備を中止しました。')}
    if(running){
      running=false;
      api.stop();
      draw(ended?plan.end:-1);
      if(take || completed) finishTake();
    }
    controls();
  }
  async function toggleRun() {
    if(request || running) return stop();
    if(!plan || finishing) return;
    review.pause();
    put('error','');
    const id=++generation;
    if(record!=='off') {
      request=new AbortController();controls();
      try {
        const input=await api.capture(request.signal);
        if(id!==generation)return api.discardCapture(input);
        take=input;request=null;
      } catch(e) {
        if(id!==generation)return;
        request=null;controls();
        put('error',e.name==='NotAllowedError'?'マイクが許可されていません。⑥で「録音しない」を選ぶと練習できます。':e.message);
        return;
      }
    }
    running=true;hz=api.hz();controls();draw(-1);
    if(!api.start(plan,settings,draw,stop,(origin,context,bus)=>{
      if(take)take.start=origin+plan.begin;
      return audioPlan(api,plan,settings,origin,context,bus);
    })) {
      if(take)api.discardCapture(take);
      take=null;stop();put('error','開始できません。ほかの録音や音声設定を確認してください。');return;
    }
    get('board').scrollIntoView({block:'start'});
  }
  function leave() {
    generation++;
    if(take)api.discardCapture(take);
    take=completed=null;finishing=false;stop();review.clear();
    get('record').value='off';
    host.classList.remove('lt-zoom');put('zoom','拡大表示');
  }
  get('start').onclick=toggleRun;
  get('zoom').onclick=()=>{
    const on=host.classList.toggle('lt-zoom');
    put('zoom',on?'元に戻す':'拡大表示');
    if(on)review.pause();
    document.querySelector('.app').scrollTop=0;
  };
  get('help').onclick=api.help;
  get('back').onclick=api.back;
  get('edit').onclick=()=>navigate(1);
  get('mixer').onclick=get('metro').onclick=api.openMetro;
  api.learning.controls('longtone',get('tools'));
  new MutationObserver(()=>{if(host.classList.contains('learning-projection'))review.pause()})
    .observe(host,{attributes:true,attributeFilter:['class']});
  api.indicator(get('arm'));
  local();
  return {
    enter(){volume();navigate(1)},
    ready:()=>!!plan && (!finishing || running),toggleRun,leave,
    recording:()=>!!take || !!request || finishing,duplex:()=>!!take,reviewing:review.playing,
    suspend(){review.pause();stop()},
    capture(){return {s:settings}},describe,
    restore(data){validate(data,music);leave();shared=true;fill(data);navigate(7)},
    reset(){leave();local();navigate(1)}
  };
}
