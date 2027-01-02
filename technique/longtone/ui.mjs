import {preset, types, directions, guides, dynamics, roots, custom, pitchedScale, keyed, endpoints, tonicBounds, writtenFor, pitches, validate, practice, cueScheduler, gaugeTicks} from './practice.mjs?v=230';
import {reviews,segments} from './review.mjs?v=230';

const key='longtone-settings-v1';
const titles=['練習の種類と楽器','音域と進み方','テンポと拍子','持続と休息','練習時間','基準音と録音','確認'];
const choose=(id,label)=>`<label>${label}<select data-l="${id}"></select></label>`;
const number=(id,label,min,max)=>`<label>${label}<input data-l="${id}" type="number" inputmode="numeric" required min="${min}" max="${max}"></label>`;
const button=(id,label)=>`<button type="button" data-l="${id}">${label}</button>`;
const clock=seconds=>Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
const list=values=>Object.fromEntries(values.map(v=>[v,v]));
const mixWarning='基準音と演奏をマイクで分離できません。継続中は音程の分析を保留します。音程の確認には「なし」をおすすめします。';

export function audioPlan(api,plan,s,origin,context,bus,hz) {
  const nodes=new Set();
  let last;
  const schedule=cueScheduler(plan,s,({note,from,to})=>{
    const a=Math.max(context.currentTime,origin+from), b=origin+to;
    if (b<=a) return;
    // Join adjacent unisons before the previous release. The clock and score
    // still advance independently, even for an unlimited single-note exercise.
    let node=last;
    if (node && node.midi===note.midi && node.end===a &&
        context.currentTime<node.release) {
      node.gain.gain.cancelScheduledValues(node.release);
    } else {
      const source=api.oscillator(note.midi,s.mode==='group'?'bbClarinet':s.instrument,hz);
      const gain=context.createGain();
      gain.gain.setValueAtTime(0,a);
      gain.gain.linearRampToValueAtTime(.32,a+Math.min(.012,(b-a)/3));
      source.connect(gain);gain.connect(bus);
      node=last={source,gain,midi:note.midi,start:a};
      nodes.add(node);
      source.onended=()=>{nodes.delete(node);source.disconnect();gain.disconnect()};
      source.start(a);
    }
    node.end=b;
    node.release=b-Math.min(.012,(b-a)/3);
    node.gain.gain.setValueAtTime(.32,node.release);
    node.gain.gain.linearRampToValueAtTime(0,b);
    node.source.stop(b);
  });
  return {schedule,cancel(){
    const now=context.currentTime;
    for(const {source,gain,start,end} of nodes){
      if (now<=start || now>=end) {gain.disconnect();source.stop();continue}
      const level=gain.gain.value;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(level,now);
      const stop=Math.min(end,now+.008);
      gain.gain.linearRampToValueAtTime(0,stop);
      source.stop(stop);
    }
    nodes.clear();
  }};
}

export function mount(host,api) {
  const music=api.music;
  host.innerHTML=`
    <header class="lt-row">${button('back','練習を選び直す')}<h1>ロングトーン</h1>${button('help','使い方')}</header>
    <div class="lt-setup" data-l="setup">
      <h2 tabindex="-1" data-l="title"></h2>
      <div class="lt-steps" aria-hidden="true">${titles.map(()=>'<i></i>').join('')}</div>
      <section>
        ${choose('mode','練習の種類')}${choose('instrument','楽器')}
        ${choose('clef','音部記号')}
        <p>個人は楽器の記譜音と実音を、合奏は実音を表示します。次の画面で無理なく出せる音域を選びましょう。</p>
        ${button('preset','基本のB　半音階往復・8拍＋4拍休息・BPM 60')}
        ${button('reuse','前回の設定を確認する')}
      </section>
      <section class="lt-range">
        ${choose('type','音列')}${choose('root','実音の主音')}${choose('direction','進み方')}
        <p data-l="rangeError" role="alert"></p>
        <div data-l="scale" hidden>
          <strong data-l="ends" aria-live="polite"></strong>
          <div data-l="score"></div>
        </div>
        <div data-l="picker">
          <div class="lt-row" data-l="rangeMode" hidden>
            <strong data-l="rangeLabel"></strong>${button('tonic','主音から1オクターブに戻す')}
          </div>
          <p data-l="hint"></p>
          <div class="lt-bounds" aria-live="polite">${button('low','最低音')}${button('high','最高音')}</div>
          <div data-l="editor">
            <div class="lt-row lt-register">${button('lower','◀')}${choose('octave','表示する音域')}${button('higher','▶')}</div>
            <div data-l="acc"></div>
            <div data-l="grid" class="staff-grid"></div>
          </div>
        </div>
        <div data-l="custom">
          <div class="lt-row">${choose('name','実音')}${choose('register','オクターブ')}${button('add','追加')}</div>
          <p data-l="pool"></p>${button('undo','最後を取り消す')}${button('clear','全て外す')}
        </div>
        <p>実音の B はシ♭、H はシ。中央のドは C4 です。</p>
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
          ${choose('pitch','基準ピッチ（今回のみ）')}
          ${choose('record','マイクを使う練習')}
          <p data-l="warning"></p>
          <details><summary>録音と分析について</summary><p>録音は予備拍の後から最長10分。休息も録音し、演奏部分だけを分析します。最新2回をこの画面だけに保持します。周囲の許可を確かめ、分析時はイヤホンなどで回り込みを減らしてください。</p></details>
        </div>
      </section>
      <section class="lt-confirm">
        <div data-l="summary"></div>
        <p data-l="playedEnds" hidden></p>
        <details><summary>音列と表示を確かめる</summary><p data-l="all"></p></details>
      </section>
      <div class="lt-row lt-actions">${button('prev','戻る')}${button('next','次へ')}</div>
    </div>
    <div data-l="stage" hidden>
      <div class="lt-board" data-l="board" tabindex="-1" role="group" aria-label="ロングトーンの練習">
        <div class="lt-signal"><b data-l="phase"></b><strong data-l="beats"></strong><span><span data-l="ahead"></span><small data-l="shape"></small></span></div>
        <div class="lt-pitches">
          <div class="lt-now">
            <span data-l="nowLabel"></span><div data-l="staff"></div>
            <strong data-l="current"></strong><b data-l="concert"></b>
          </div>
          <div class="lt-next">
            <span data-l="nextLabel"></span><div data-l="nextStaff"></div>
            <strong data-l="future"></strong><b data-l="actual"></b>
          </div>
        </div>
        <div class="lt-track" aria-hidden="true"><div data-l="bar"></div><div data-l="ticks"></div></div>
        <div class="lt-meta"><span data-l="pulse"></span><span data-l="cue"></span><span data-l="remain"></span></div>
      </div>
      <div class="lt-row lt-run">${button('start','▶ 開始')}${button('zoom','拡大表示')}${button('metro','メトロノーム')}${button('edit','⑦ 確認へ')}</div>
      <div data-l="arm" hidden></div>
    </div>
    <p role="alert" data-l="error"></p>
    <div data-l="volume"><label>基準音量 <input type="range" min="0" max="100" data-l="level"><output data-l="percent"></output></label></div>
    <div data-l="tools" hidden></div>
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
  options('clef',{treble:'ト音記号',bass:'ヘ音記号'});
  const accidentals=music.accidentals();
  accidentals.removeAttribute('id');
  get('acc').append(accidentals);
  get('lower').setAttribute('aria-label','低音域へ');
  get('higher').setAttribute('aria-label','高音域へ');
  options('type',types);options('direction',directions);
  options('name',list(music.concertNames)); options('register',list([1,2,3,4,5,6,7]));
  options('meter',list(['2/4','3/4','4/4','6/8']));
  options('countIn',{0:'なし',1:'1小節',2:'2小節'});
  options('restOn',{yes:'あり',no:'なし'});options('dynamic',dynamics);
  options('limit',{rounds:'反復回数',time:'時間を指定',free:'無制限'});
  options('guide',guides);
  options('record',{off:'録音しない',record:'録音のみ',analyze:'録音して音程を分析'});
  const solo=()=>field('mode')==='solo';
  const rests=()=>field('restOn')==='yes';
  let notes=[],step,settings,plan,previous,shared=false,dirty=false;
  let bounds,inst,side=0,acc=2,renderRange,autoRange,anchor;
  const displayed=new Map();
  let running=false,finishing=false,request,take,completed,generation=0;
  let record='off',hz;
  const locked=()=>running || finishing || !!request;
  const review=reviews(get('review'),api,locked,retry);
  function retry(item) {
    if(locked())return;
    fill(item.settings);
    get('record').value=item.record;
    get('pitch').value=item.hz;
    navigate(7,item);
  }
  const volume=()=>{
    get('level').value=api.volume.value;
    put('percent',api.volume.value+'%');
  };
  get('level').oninput=()=>{
    api.volume.value=field('level');api.volume.dispatchEvent(new Event('input'));volume();
  };
  const instrument=()=>solo()?field('instrument'):'C';
  const fields=['mode','instrument','type','direction','bpm','meter','countIn','hold','rest','dynamic','limit','rounds','seconds','guide'];
  function fill(input,automatic=false) {
    const s=validate(input,music);
    for(const k of fields)get(k).value=s[k];
    get('clef').value=s.clef;
    options('root',list(roots(s.type,music)),s.root??preset.root);
    get('minutes').value=Math.floor(s.seconds/60);get('seconds').value=s.seconds%60;
    get('restOn').value=s.rest?'yes':'no';get('rest').value=s.rest||4;
    get('record').value='off';
    options('pitch',api.pitchChoices(),api.hz());
    notes=s.notes.slice();
    inst=instrument();
    bounds=endpoints(s,music).map(p=>p.note);
    if(!bounds.length){
      const sorted=pitches(s,music).sort((a,b)=>a.midi-b.midi);
      bounds=[sorted[0],sorted.at(-1)].map(p=>music.staffFromPitch(p.note,s.clef));
    }
    if(bounds.length===1)bounds.push(bounds[0]);
    autoRange=automatic;
    anchor=null;
    const oct=music.concert(bounds[0],inst).oct;
    get('register').value=Math.max(1,Math.min(7,oct));
    volume();
  }
  function read(previewOnly=false) {
    const s={clef:field('clef')};
    for(const k of fields)s[k]=typeof preset[k]==='number'?Number(field(k)):field(k);
    s.instrument=instrument();
    s.range=bounds.slice(0,custom(s.type)?0:s.type==='single'?1:2).map(n=>[n.row,n.col]);
    if(keyed(s.type))s.root=field('root');
    s.notes=custom(s.type)?notes.slice():[];
    if(!rests()) s.rest=0;
    s.seconds=s.limit==='time'?60*Number(field('minutes'))+Number(field('seconds')):preset.seconds;
    if(s.limit!=='rounds') s.rounds=1;
    // A half-edited number on a later page must not block returning to that page.
    if(previewOnly)for(const k of ['bpm','hold','rest','rounds','seconds'])s[k]=preset[k];
    return s;
  }
  function focusBound(index) {
    side=index;
    if(side===null)return renderPicker();
    const note=bounds[side];
    acc=note.col;
    const shift=music.instruments[inst].shift;
    // Include partly playable octaves (double flats through double sharps).
    const first=Math.ceil((12-shift-13)/12)-1,last=Math.floor((119-shift+2)/12)-1;
    const octave=get('octave');
    octave.replaceChildren();
    for(let o=first;o<=last;o++)octave.add(new Option('ド'+o+' 〜 シ'+o,o));
    octave.value=note.oct;
    renderPicker();
  }
  function renderPicker(s=read(true)) {
    const single=s.type==='single',scale=keyed(s.type);
    get('rangeMode').hidden=!scale;
    get('tonic').hidden=autoRange;
    put('rangeLabel',autoRange?'音域　主音から1オクターブ（自動）':'音域　指定した範囲を維持');
    put('hint',scale?'最低音・最高音をタップして変更。音階にない音も選べます。':
      (solo()?'記譜音':'実音')+'の五線譜で'+(single?'繰り返す音':'最低音・最高音を切り替えて、それぞれの音')+'をタップします。');
    get('high').hidden=single;
    const selected=endpoints(s,music),visible=selected.map(p=>p.note);
    selected.forEach(({note:n,actual},i)=>{
      const el=get(i?'high':'low'),active=side===i;
      const name=(single?'演奏音':i?'最高音':'最低音')+(active?' ✓':'');
      const label=(solo()?n.italian+n.oct+' ・ ':'')+'実音 '+actual.label;
      const text=document.createElement('span');
      text.append(name,document.createElement('br'),label);
      el.replaceChildren(music.staffPitchArt(n,n.clef,visible,name),text);
      el.setAttribute('aria-pressed',String(active));
      if(scale)el.setAttribute('aria-expanded',String(active));
      else el.removeAttribute('aria-expanded');
    });
    get('editor').hidden=side===null;
    if(side===null)return;
    const octave=get('octave');
    get('lower').disabled=octave.selectedIndex===0;
    get('higher').disabled=octave.selectedIndex===octave.length-1;
    for(const b of accidentals.children)b.setAttribute('aria-pressed',String(+b.dataset.acc===acc));
    const lang=solo()?'both':'concert';
    const grid=get('grid'),key=[inst,lang,field('clef'),octave.value,acc].join('/');
    if(grid.dataset.page===key)return markSelection();
    grid.dataset.page=key;
    music.staffNoteGrid(grid,field('clef'),+octave.value,acc,inst,lang,n=>{
      bounds[side]=n;
      autoRange=false;
      changed();
    },true);
    markSelection();
  }
  function markSelection(){
    for(const b of get('grid').children){
      const selected=+b.dataset.row===bounds[side].row && acc===bounds[side].col;
      b.classList.toggle('active',selected);
      b.setAttribute('aria-pressed',String(selected));
    }
  }
  const toggleBound=i=>focusBound(keyed(field('type')) && side===i?null:i);
  get('low').onclick=()=>toggleBound(0);
  get('high').onclick=()=>toggleBound(1);
  get('tonic').onclick=()=>{
    anchor=music.concert(bounds[0],inst).midi;
    autoRange=true;
    bounds=tonicBounds(read(true),music,anchor);
    focusBound(null);
    changed();
  };
  get('lower').onclick=()=>{get('octave').selectedIndex--;renderPicker()};
  get('higher').onclick=()=>{get('octave').selectedIndex++;renderPicker()};
  accidentals.onclick=e=>{
    const b=e.target.closest('button[data-acc]');
    if(b){acc=+b.dataset.acc;renderPicker()}
  };
  const nameOf=(s,n)=>s.mode==='solo'?n.written+'（'+n.concert+'）':n.concert;
  const endsOf=(s,first,last)=>'最初 '+nameOf(s,first)+' ／ 最後 '+nameOf(s,last);
  function preview(s,items) {
    const label=s.type==='random'?'抽選候補　':'';
    return label+items.map(n=>nameOf(s,n)).join(s.type==='random'?'、':' → ');
  }
  function score(s,items) {
    const box=get('score');
    box.replaceChildren();
    get('scale').hidden=!items.length;
    if(!items.length)return;
    put('ends','1回分　'+endsOf(s,items[0],items.at(-1)));
    for(const down of [false,true]){
      const leg=items.filter(p=>p.note.descending===down);
      if(!leg.length){
        if(down && s.direction==='both'){
          const message=document.createElement('p');
          message.textContent='下行する音はありません。頂点は1回だけ演奏します。';
          box.append(message);
        }
        continue;
      }
      const part=document.createElement('div');
      const title=document.createElement('div');
      title.textContent=(down?'下行':'上行')+(s.type==='melodic'?(down?'（自然的短音階）':'（第6・7音を上げる）'):'');
      const basis=document.createElement('span');
      basis.textContent=solo()?'記譜音 / 実音':'実音';
      title.append(basis);part.append(title);box.append(part);
      part.append(music.staffSeriesArt(leg,s.clef,solo()?'both':'concert',title.textContent,s.type));
    }
    // Keep long double-accidental names inside their note columns.
    const wide=[...box.querySelectorAll('text')].filter(t=>t.getComputedTextLength()>48);
    for(const label of wide){
      label.setAttribute('lengthAdjust','spacingAndGlyphs');
      label.setAttribute('textLength','48');
    }
    box.scrollTop=0;
  }
  function refresh() {
    const s=read(step===2);
    show('instrument',solo());
    get('reuse').hidden=!previous || dirty || shared;
    show('direction',pitchedScale(s.type));show('root',keyed(s.type));
    get('picker').hidden=custom(s.type);
    get('custom').hidden=!custom(s.type);
    put('pool',notes.length?notes.join(s.type==='random'?'、':' → '):'演奏する音を追加します（40音まで）。');
    get('add').disabled=notes.length>=40;
    if(step===2) {
      if(!custom(s.type))renderPicker(s);
      let items=[];
      try { items=pitches(s,music);put('rangeError','') }
      catch(e) { put('rangeError',e.message) }
      put('preview',items.length?preview(s,items):'');
      score(s,keyed(s.type)?items:[]);
    }
    put('unit',s.meter==='6/8'?'八分音符が1拍です。毎拍鳴らすには八分の音量を上げてください。':'四分音符が1拍です。');
    show('rest',rests());
    show('rounds',s.limit==='rounds');get('time').hidden=s.limit!=='time';
    put('rule',s.limit==='time'?'合計1〜9999秒。予備拍を除き休息を含みます。途中でも時間ちょうどに止まります。':
      s.limit==='free'?'停止するまで繰り返します。':'最後の休息を含めて1回。'+(s.type==='random'?'候補数と同じ回数だけ抽選して1回です。':''));
    get('solo').hidden=!solo();
    put('warning',s.guide==='through'?mixWarning:'音程は目安です。周囲の音やスピーカーの音も入る場合があります。');
    put('cueHelp',s.guide==='off'?'合図と表示を頼りに、自分で音をイメージします。':
      (s.countIn?'予備拍の間は最初の実音を鳴らします。':'')+
      (s.rest?'休息の間は次の実音を鳴らします。':'')+
      (s.guide==='through'?'演奏中も途切れずに鳴ります。':s.countIn||s.rest?'演奏に入ると止まります。':'予備拍も休息もないため、基準音は鳴りません。'));
    get('volume').hidden=(step!==6 && get('stage').hidden) || s.guide==='off';
  }
  function detailsOf(s) {
    const range=endpoints(s,music).map(p=>p.actual.label).join('〜');
    return [(s.mode==='solo'?music.instruments[s.instrument].name:'基礎合奏')+' ・ '+(s.clef==='bass'?'ヘ音':'ト音'),
      custom(s.type)?types[s.type]+' '+s.notes.length+'音':'実音 '+range+' '+(s.root??'')+types[s.type]+(pitchedScale(s.type)?' '+directions[s.direction]:''),
      s.meter+'　BPM '+s.bpm+'　予備拍 '+s.countIn+'小節',
      '持続 '+s.hold+'拍 ・ 休息 '+s.rest+'拍 ・ '+dynamics[s.dynamic],
      s.limit==='time'?clock(s.seconds):s.limit==='free'?'無制限':s.rounds+'回',
      '基準音 '+guides[s.guide]];
  }
  const describe=s=>detailsOf(s).join(' ／ ');
  // Confirmation owns the validated plan. Moving back and forth must not
  // save a retry over the last settings or draw another random sequence.
  function showPractice(on) {
    if(locked())return;
    review.pause();
    put('error','');
    get('setup').hidden=on;
    get('stage').hidden=!on;
    get('review').hidden=!on || !solo();
    get('tools').hidden=step!==7;
    if(on) {
      put('start',record==='off'?'▶ 開始':'● 録音して開始');
      if(record!=='off' && settings.guide==='through') put('error',mixWarning);
      const width=Math.max(...plan.series.map(n=>settings.mode==='group'?n.concert.length*.74:Math.max(n.written.length,n.concert.length*.52)));
      get('board').style.setProperty('--lt-scale',Math.min(1,3.42/width));
      renderRange=plan.series.map(p=>p.note);
      displayed.clear();draw(-1);
    } else {
      get('all').closest('details').open=false;
    }
    refresh();
    get(on?'board':'title').focus({preventScroll:true});
    document.querySelector('.app').scrollTop=0;
  }
  function navigate(n,retryItem) {
    if(locked())return;
    put('error','');
    if(n===7) {
      try {
        settings=validate(read(),music);
        plan=retryItem?.plan??practice(settings,music);
        hz=solo()?Number(field('pitch')):api.hz();
      } catch(e) { put('error',e.message);return }
      record=solo()?field('record'):'off';
      if(!retryItem && !shared && !api.learning.active()) {
        try{ localStorage.setItem(key,JSON.stringify(settings)); previous=settings;dirty=false }catch{}
      }
      api.configure(settings);
      const details=detailsOf(settings);
      details[4]=(settings.limit==='rounds'?'反復　':'練習時間　')+details[4];
      details[5]+='　A='+hz+' Hz'+(solo()?'　'+({off:'録音なし',record:'録音のみ',analyze:'録音と分析'})[record]:'');
      get('summary').replaceChildren();
      details.forEach((text,i)=>{
        const edit=api.learning.button(get('summary'),text,()=>navigate(i+1));
        edit.title=(i===5&&!solo()?'基準音':titles[i])+'を変更';
        edit.setAttribute('aria-label',edit.title+'、'+text);
      });
      put('all',preview(settings,plan.series));
      get('playedEnds').hidden=!keyed(settings.type);
      if(keyed(settings.type)){
        const timed=settings.limit==='time';
        const last=timed?plan.read(plan.end-1e-6).i:plan.series.length-1;
        put('playedEnds',(timed?'指定時間内':'1回分')+'　'+endsOf(settings,plan.pitch(0),plan.pitch(last)));
      }
    } else plan=null;
    step=n;
    if(n===2 && !custom(field('type')))focusBound(keyed(field('type'))?null:0);
    pages.forEach((p,i)=>p.hidden=i+1!==n);
    put('title','①②③④⑤⑥⑦'[n-1]+' '+(n===6&&!solo()?'基準音':titles[n-1]));
    host.querySelectorAll('.lt-steps i').forEach((el,i)=>el.classList.toggle('lt-past',i<n));
    host.classList.toggle('lt-final',n===7);
    get('prev').hidden=n===1;
    put('next',n===7?'練習画面へ →':'次へ');
    showPractice(!!retryItem);
    if(retryItem)toggleRun();
  }
  function local(){
    previous=null;
    try {
      const saved=validate(JSON.parse(localStorage.getItem(key)),music);
      pitches(saved,music);
      previous=saved;
    }catch{}
    shared=dirty=false;
    fill(previous||preset,!previous);
  }
  function changed() { dirty=true;put('error','');refresh() }
  host.querySelector('.lt-setup').oninput=e=>{
    if(e.target===get('octave'))return renderPicker();
    if(e.target===get('type')) {
      const choices=roots(field('type'),music);
      options('root',list(choices),choices.includes(field('root'))?field('root'):preset.root);
      if(field('type')==='random') notes=[...new Set(notes)];
    }
    if(e.target===get('type') || e.target===get('root')){
      const type=field('type');
      if(autoRange && keyed(type)){
        // Keep the initial register near written middle C (C3 for bass
        // clef). Do not let browsing keys walk the range up or down.
        const center=(field('clef')==='bass'?48:60)+music.instruments[inst].shift;
        bounds=tonicBounds(read(true),music,anchor??center);
      }
      if(!custom(type))focusBound(keyed(type)?null:0);
    }
    if(inst!==instrument()){
      const target=music.instruments[instrument()];
      get('clef').value=target.clef;
      if(autoRange && keyed(field('type'))){
        const low=music.concert(bounds[0],inst).midi;
        bounds=tonicBounds(read(true),music,low);
      } else bounds=bounds.map(n=>writtenFor(music.concert(n,inst),target,target.clef,music));
      inst=instrument();
    } else if(e.target===get('clef')){
      bounds=bounds.map(n=>music.staffFromPitch(n,field('clef')));
    }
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
  get('preset').onclick=()=>{
    const clef=field('clef');
    fill({...preset,mode:field('mode'),instrument:field('instrument')},true);
    get('clef').value=clef;
    bounds=bounds.map(n=>music.staffFromPitch(n,clef));
    changed();navigate(2);
  };
  get('reuse').onclick=()=>{fill(previous);navigate(7)};
  get('prev').onclick=()=>navigate(step-1);
  get('next').onclick=()=>{
    if(step===7)return showPractice(true);
    for(const el of pages[step-1].querySelectorAll('input')) if(!el.closest('[hidden]') && !el.reportValidity())return;
    const s=read();
    if(step===2 && get('rangeError').textContent)return get('rangeError').scrollIntoView({block:'nearest'});
    if(step===5 && s.limit==='time' && (s.seconds<1 || s.seconds>9999))return put('error','合計1〜9999秒で指定してください。');
    navigate(step+1);
  };

  function drawStaff(id,pitch) {
    if(displayed.has(id) && displayed.get(id)===pitch)return;
    displayed.set(id,pitch);
    const el=get(id);
    if(!pitch)return el.replaceChildren();
    const name=settings.mode==='group'?pitch.concert:pitch.written;
    el.replaceChildren(music.staffPitchArt(pitch.note,settings.clef,renderRange,name));
  }
  let gaugeKey;
  function drawGauge(state) {
    const {from,to}=state.phase==='end'?plan.read(plan.end-1e-6):state;
    const key=[settings.meter,plan.beat,from,to].join('/');
    if(key!==gaugeKey) {
      gaugeKey=key;
      get('ticks').replaceChildren(...gaugeTicks({from,to},plan.beat,settings.meter).map(({fraction,major})=>{
        const tick=document.createElement('i');
        tick.style.left=fraction*100+'%';
        if(major)tick.className='lt-major';
        return tick;
      }));
    }
    get('bar').style.transform='scaleX('+(state.progress??1)+')';
  }
  function draw(t,countNote='') {
    const state=plan.read(t),{phase,current,next,beats,remaining,sounding}=state;
    const group=settings.mode==='group', count=phase==='count', rest=phase==='rest';
    const board=get('board');
    if(board.dataset.phase!==phase)board.dataset.phase=phase;
    put('phase',({ready:'準備完了',count:'予備拍',play:'伸ばす',rest:'休息',end:'終了'})[phase]);
    put('beats',count?String(state.number):phase!=='end'?'あと'+beats+'拍':'');
    const after=state.restAhead?'休息 '+state.restAhead+'拍':next?'続けて':'終了へ';
    put('ahead',count?countNote:rest?(current?'次へ':'終了へ'):current?after:'');
    put('shape',current && !count && !rest?dynamics[settings.dynamic]:'');
    put('nowLabel',!current?'':rest?'次に演奏する音':group?'実音':'記譜音');
    put('nextLabel',next?(rest?'その次の音':'次の音'):'');
    const big=n=>n?(group?n.concert:n.written):'';
    const small=n=>!group && n?'実音 '+n.concert:'';
    put('current',big(current));put('concert',small(current));
    put('future',big(next));put('actual',small(next));
    drawStaff('staff',current);
    drawStaff('nextStaff',next);
    drawGauge(state);
    const meter=Number(settings.meter[0]);
    const pulse=1+Math.floor(Math.max(0,t)/plan.beat+1e-8)%meter;
    put('pulse',phase!=='end'?(phase==='ready'?settings.meter:pulse+' / '+meter+'拍'):'');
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
    if(get('board').dataset.phase==='ready')put('phase',request?'マイク待ち':'準備完了');
    get('start').disabled=finishing && !running;
    get('edit').disabled=locked();
    get('review').inert=locked();
    if(!locked())review.resume();
    if(!locked() && document.activeElement===get('start'))get('start').scrollIntoView({block:'nearest'});
    put('start',request?'準備を中止':running?(take?'■ 停止・録音中':'■ 停止'):record==='off'?'▶ もう一度':'● 再挑戦');
    api.updateMetroLevel();
  }
  async function finishTake(duration) {
    const id=generation, input=take||completed, session=plan;
    take=completed=null;finishing=true;controls();
    try {
      const data=await api.finishCapture(input,input.start+session.end-session.begin);
      if(id!==generation)return;
      addReview(data);
      put('error','');
    } catch(e) {
      if(id===generation) {
        put('error',e.message);
        if(duration>0)addReview({duration,rate:api.sampleRate()});
      }
    } finally {
      if(id===generation){finishing=false;controls()}
    }
  }
  function addReview(data) {
    const rate=data.rate;
    const duration=(data.blob?(data.blob.size-44)/2:Math.round(data.duration*rate))/rate;
    const rows=segments(plan,duration,rate);
    if(!rows.length)return;
    const inst=music.instruments[settings.instrument];
    const summary=types[settings.type]+'　BPM '+settings.bpm+'　A='+hz+' Hz';
    const shift=inst.shift>0?'+'+inst.shift:String(inst.shift);
    review.add({...data,duration,rows,hz,summary,settings,record,plan,
      basis:inst.name+'（記譜→実音 '+shift+'半音）・平均律 ・ 練習中の基準音 '+guides[settings.guide],
      guide:settings.guide,analyzePitch:!!data.blob && record==='analyze'});
  }
  function stop(ended=false,discard=false) {
    if(request){generation++;request.abort();request=null;put('error','録音の準備を中止しました。')}
    if(running){
      running=false;
      const duration=Math.min(600,plan.end-plan.begin,api.exerciseElapsed());
      api.stop();
      draw(ended?plan.end:-1);
      if(take || completed) finishTake(duration);
      else if(!discard && record==='off' && settings.mode==='solo' && duration>0)
        addReview({duration,rate:api.sampleRate()});
    }
    controls();
  }
  const ready=()=>!!plan && !get('stage').hidden && !finishing;
  async function toggleRun() {
    if(request || running) return stop();
    if(!ready()) return;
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
    running=true;controls();draw(-1);
    if(!api.start(plan,settings,draw,stop,(origin,context,bus)=>{
      if(take)take.start=origin+plan.begin;
      return audioPlan(api,plan,settings,origin,context,bus,hz);
    })) {
      if(take)api.discardCapture(take);
      take=null;stop();put('error','開始できません。ほかの録音や音声設定を確認してください。');return;
    }
    document.querySelector('.app').scrollTop=0;
  }
  function leave() {
    generation++;
    if(take)api.discardCapture(take);
    take=completed=null;finishing=false;stop(false,true);review.clear();
    plan=null;
    get('record').value='off';
    get('pitch').value=api.hz();
    host.classList.remove('lt-zoom');put('zoom','拡大表示');
  }
  get('start').onclick=toggleRun;
  get('zoom').onclick=()=>{
    const on=host.classList.toggle('lt-zoom');
    put('zoom',on?'元に戻す':'拡大表示');
    if(on)review.pause();
    document.querySelector('.app').scrollTop=0;
  };
  get('help').onclick=()=>{review.pause();api.help()};
  get('back').onclick=api.back;
  get('edit').onclick=()=>showPractice(false);
  get('mixer').onclick=get('metro').onclick=api.openMetro;
  api.learning.controls('longtone',get('tools'));
  new MutationObserver(()=>{
    if(!host.classList.contains('learning-projection'))return;
    if(step===7 && get('stage').hidden)showPractice(true);
    else review.pause();
  })
    .observe(host,{attributes:true,attributeFilter:['class']});
  api.indicator(get('arm'));
  local();
  return {
    enter(){get('pitch').value=api.hz();volume();navigate(1)},
    ready,toggleRun,leave,
    recording:()=>!!take || !!request || finishing,reviewing:review.playing,
    suspend(){review.pause();if(request || running)stop()},
    capture(){return {s:settings}},describe,
    restore(data){pitches(data,music);leave();shared=true;fill(data);navigate(7)},
    reset(){leave();local();navigate(1)}
  };
}
