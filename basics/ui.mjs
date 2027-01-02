import {atMeasure, keyId, planScore, Playback, tuningFrequency} from './engine.mjs';
import {measureAtPoint, measureOccurrence, moveMeasure} from './score-position.mjs';
import {setPdfLinks} from '../materials/pdf-links.mjs';

const clockText = seconds => {
  const whole = Math.max(0, Math.floor(seconds + 1e-6));
  return Math.floor(whole/60)+':'+String(whole%60).padStart(2,'0');
};
const tuningLabel = {equal:'平均律',major:'長三和音の純正律',minor:'短三和音の純正律'};
const stateLabel = {ready:'スタートを押すと始まります',playing:'演奏中',paused:'一時停止',boundary:'区切りで待機中',done:'練習終了'};
const recordLimit = 600;
const deviceSyncEnabled=true;
const option = (value, label) => new Option(label, value);
const storageKey='ut-basics-controls';
const percent=value=>Number.isInteger(value)&&value>=0&&value<=100;
const movements=[['Cat','category','カテゴリー'],['Key','key','調'],['Measure','measure','小節']];
function loadControls(){
  try {return JSON.parse(localStorage.getItem(storageKey))||{}} catch {return {}}
}

export function mount(host, score, conductor, api) {
  const defaultTempo = score.bpm;
  const faders=[['master','総音量','MASTER'],['volume','キーボード','鍵盤'],
    ...api.metroChannels.map(([label,short],i)=>['mix'+i,label,short])];
  const defaults = () => ({
    mode:'all', categories:[], keys:[], first:1,last:score.measures.length,bpm:defaultTempo,
    count:4,repeats:0,law:'auto',wait:'none',loop:false,keyboard:true,volume:65,click:true,
    mix:[80,0,0,0],tone:'organ',reference:api.reference()
  });
  let sync, openSync, syncedLocal, remoteSoloMeter;
  let settings = defaults(), showing = false, taskSettings, playback, plan, keyboardBus;
  let animation, settingBusy = false, startSerial = 0, playError = '';
  let record, recording, recordRequest, take, recordSerial = 0, recordSections = [];
  let ranges = [], lastSeen = -Infinity, lastLocation, playState = '', metroStamp = '';
  let pdfViewer, pdfOpen=0, pdfPage, pdfScale=1, pdfWhole=false, pdfFromMenu=false, currentPdfPage, pdfInteracting=false;
  let pdfProjection=false,pdfFullscreen=false,pdfGuideData,pdfGuideRequest,pdfVerified,guidePosition=null,pdfRegion='',drawnPage;
  let scoreStart, measuresByPage, revealMeasure;
  let metroSoloRunning=false, scoreMeter=4;
  const stored=loadControls(), preferences={
    master:percent(stored.master)?stored.master:100,
    guide:stored.guide!==false,follow:typeof stored.follow==='boolean'?stored.follow:null,view:stored.view==='system'?'system':'page',
    presentation:stored.presentation==='score'?'score':'progress',
    syncOutputs:{keyboard:stored.syncOutputs?.keyboard!==false,click:stored.syncOutputs?.click!==false},
    soloMeter:[2,3,4,6].includes(stored.soloMeter)?stored.soloMeter:null
  };
  if(percent(stored.volume)) settings.volume=stored.volume;
  if(Array.isArray(stored.mix)&&stored.mix.length===4&&stored.mix.every(percent)) settings.mix=stored.mix;
  function saveControls(){
    try {localStorage.setItem(storageKey,JSON.stringify({...preferences,volume:settings.volume,mix:settings.mix,syncVoice:get('syncVoice')?.checked??true}))} catch {}
  }
  const catalog = score.categories;
  const printPage = measure => conductor?.pages.findLast(page => page.first <= measure);
  const scoreUrl=conductor && new URL('./basics/'+conductor.file+'?v='+conductor.sha256.slice(0,12),document.baseURI).href;
  const pdfLabel = number => {
    const printed=conductor?.pages.find(page=>page.page===number);
    if (printed) return '楽譜 '+printed.number+'ページ';
    if (number===conductor?.contents) return '目次';
    return number===1?'表紙':'PDF '+number+'ページ';
  };

  host.classList.add('basics-content');
  host.innerHTML = `
    <div class="basics-menu" data-b="menu">
      <button type="button" class="study-btn basics-primary" data-b="all"><strong>全通し練習</strong><span>全${catalog.length}カテゴリーを楽譜の順番で練習　標準 ${clockText(score.seconds)}</span></button>
      <button type="button" class="study-btn" data-b="select"><strong>練習内容を選択</strong><span>カテゴリー・調・小節で範囲を指定</span></button>
      <button type="button" class="study-btn" data-b="pdfMenu"><strong>楽譜を見る</strong><span>指揮者用スコア・目次</span></button>
      <button type="button" class="study-btn" data-sync-open>端末間同期（試験運用）</button>
    </div>
    <section class="basics-practice" data-b="practice" hidden aria-label="基礎合奏の練習">
      <header class="basics-practice-top">
        <span data-b="mode"></span>
        <button type="button" class="study-btn" data-b="back">練習方法を選ぶ</button>
        <button type="button" class="study-btn" data-b="pdf">楽譜を見る</button>
        <button type="button" class="study-btn" data-b="present">授業提示</button>
      </header>
      <div class="basics-position">
        <div class="basics-category"><span data-b="categoryIndex"></span><h2 data-b="title"></h2><span data-b="key" hidden></span></div>
        <div class="basics-location">
          <span>小節<strong data-b="measure">—</strong></span><span>拍<strong data-b="beat">—</strong></span>
          <span>カウントイン<strong data-b="count">—</strong></span>
        </div>
        <p class="basics-meta" data-b="metadata"></p>
        <p class="basics-status" data-b="status" role="status"></p>
        <div class="basics-progress">
          <label>カテゴリー内 <progress data-b="catProgress" value="0" max="1"></progress></label>
          <label data-b="totalLabel">練習範囲全体 <progress data-b="progress" value="0" max="1"></progress></label>
          <div>経過 <strong data-b="elapsed">0:00</strong> ／ 予定 <strong data-b="duration">—</strong> ／ 残り <strong data-b="remain">—</strong></div>
        </div>
      </div>
      <div class="basics-actions">
        <button type="button" class="study-btn basics-primary" data-b="play">▶ スタート</button>
        <button type="button" class="study-btn" data-b="stop">■ 停止</button>
        <button type="button" class="study-btn" data-b="resetPosition">最初から</button>
        <button type="button" class="study-btn" data-sync-open>端末間同期（試験運用）</button><button type="button" class="study-btn" data-sync-stop hidden>同期の緊急停止</button>
      </div>
      <div class="basics-audio" data-b="mixerHome">
        <div data-b="metro"></div>
        <div data-b="soloHome">
          <div class="basics-solo-metro basics-actions" data-b="soloPanel" aria-label="メトロノーム単独操作" role="group">
            <button type="button" class="study-btn" data-b="soloToggle" aria-pressed="false">▶ メトロノーム単独</button>
            <label>BPM <input type="number" min="40" max="240" inputmode="numeric" data-b="pdfTempo" aria-label="テンポ"></label>
            <label>拍子 <select data-b="soloMeter" aria-label="単独メトロノームの拍子"><option value="2">2/4</option><option value="3">3/4</option><option value="4">4/4</option><option value="6">6/8</option></select></label>
            <span class="basics-solo-beat">拍 <strong data-b="soloBeat">—</strong></span>
            <button type="button" class="study-btn" data-b="pendulum" aria-pressed="false">振り子</button>
            <div data-b="swing" hidden></div>
            <button type="button" class="study-btn" data-sync-open>端末間同期（試験運用）</button><button type="button" class="study-btn" data-sync-stop hidden>同期の緊急停止</button>
          </div>
        </div>
        <section class="basics-mixer" data-b="mixer" aria-label="音量ミキサー">
          <div class="basics-mixer-top"><strong>音量ミキサー</strong><label><input type="checkbox" data-b="keyboard"> 鍵盤音</label><label><input type="checkbox" data-b="syncClick"> 同期クリック</label></div>
          <label data-b="syncVoiceRow" hidden><input type="checkbox" data-b="syncVoice" checked> この端末の音声カウント</label>
          <div class="pa-faders">
            ${faders.map(([name,label,short])=>api.paFader({name,label,short,scope:'data-b',master:name==='master'})).join('')}
          </div>
        </section>
      </div>
      <div class="basics-jumps">
        <div class="basics-actions"><button type="button" class="study-btn" data-b="prevCat">前のカテゴリー</button><button type="button" class="study-btn" data-b="nextCat">次のカテゴリー</button></div>
        <div class="basics-actions"><button type="button" class="study-btn" data-b="prevKey">前の調</button><button type="button" class="study-btn" data-b="nextKey">次の調</button></div>
        <div class="basics-fields"><label>カテゴリー<select data-b="jumpCat"></select></label><label>移動する小節<select data-b="jumpMeasure"></select></label></div>
      </div>
      <details data-b="settings">
        <summary>練習設定</summary>
        <div data-b="selection" hidden>
          <fieldset><legend>カテゴリー</legend><div class="basics-choices" data-b="categories"></div></fieldset>
          <fieldset data-b="keyGroup" hidden><legend>調（未選択ならすべて）</legend><div class="basics-choices" data-b="keys"></div><div class="basics-fields"><label>調の範囲・開始<select data-b="firstKey"></select></label><label>調の範囲・終了<select data-b="lastKey"></select></label><button type="button" class="study-btn" data-b="keyRange">調の範囲を選ぶ</button></div></fieldset>
          <div class="basics-fields"><label>開始小節<input type="number" min="1" max="${score.measures.length}" data-b="first"></label><label>終了小節<input type="number" min="1" max="${score.measures.length}" data-b="last"></label></div>
        </div>
        <div class="basics-fields">
          <label>再生の進め方<select data-b="wait"><option value="none">連続再生</option><option value="key">調ごとに待機</option><option value="category">カテゴリーごとに待機</option></select></label>
          <label>カウントイン<select data-b="countSetting"><option value="0">なし</option><option value="2">2拍</option><option value="4">4拍</option><option value="8">8拍</option></select></label>
          <label>ハーモニーバランスの反復<select data-b="repeats"><option value="0">教材どおり（3回）</option></select></label>
          <label>音律<select data-b="law"><option value="auto">教材どおり（自動）</option><option value="equal">平均律</option></select></label>
          <label>基準ピッチ<select data-b="reference"></select></label>
          <label>音色<select data-b="tone"><option value="organ">オルガン</option><option value="clarinet">クラリネット</option><option value="vocal">歌唱用（中性）</option></select></label>
          <label class="basics-check"><input type="checkbox" data-b="loop"> 練習範囲を繰り返す</label>
          <button type="button" class="study-btn" data-b="defaults">標準設定に戻す</button>
        </div>
        <p class="basics-hint">範囲や音律は停止中に変更できます。別のタブやアプリに移ると演奏を一時停止します。</p>
      </details>
      <div data-b="tools"></div>
      <details class="basics-teacher">
        <summary>録音・振り返り</summary>
        <p class="basics-hint">録音は1回10分までです。スピーカーからの音が録音に入ることがあります。録音は端末内で処理します。</p>
        <div class="basics-actions"><button type="button" class="study-btn" data-b="record">● 録音する</button><button type="button" class="study-btn" data-b="review" disabled>録音を聴く・保存</button><button type="button" class="study-btn" data-b="export" disabled>練習結果を保存</button></div>
        <p role="status" data-b="recordStatus"></p>
      </details>
    </section>
    <dialog class="basics-pdf" data-b="pdfDialog" aria-labelledby="basicsConductorTitle">
      <header><h2 id="basicsConductorTitle">指揮者用スコア</h2><form method="dialog"><button type="submit" class="study-btn">閉じる</button></form></header>
      <div class="basics-pdf-session" data-b="pdfSession" hidden>
        <div class="basics-score-position"><p data-b="pdfPosition"></p><strong data-b="pdfCountIn" aria-label="カウントイン" hidden></strong></div>
        <div class="basics-actions" role="group" aria-label="基礎合奏の操作">
          <strong class="basics-score-play-label">基礎合奏</strong>
          <button type="button" class="study-btn basics-primary" data-b="pdfPlay"></button>
          <button type="button" class="study-btn" data-b="pdfStop" aria-label="基礎合奏を停止">■ 合奏停止</button>
          <button type="button" class="study-btn" data-b="pdfReset" aria-label="基礎合奏を最初から">最初から</button>
          <button type="button" class="study-btn" data-b="pdfCurrent" aria-label="練習位置のページへ">練習位置へ</button>
          <label><input type="checkbox" data-b="pdfFollow"> 自動ページ送り</label>
          <label><input type="checkbox" data-b="pdfGuide"> ガイド線</label>
          <button type="button" class="study-btn" data-b="pdfPresent">スコアで授業提示</button>
        </div>
        <div class="basics-score-command-row"><div data-b="soloDock"></div>
        <div class="basics-score-jumps" role="group" aria-label="演奏の開始位置">
          ${movements.map(([id,,label])=>`<div role="group" aria-label="${label}">
            <button type="button" class="study-btn" data-b="pdfPrev${id}" aria-label="前の${label}">‹</button>
            <span>${label}</span><button type="button" class="study-btn" data-b="pdfNext${id}" aria-label="次の${label}">›</button>
          </div>`).join('')}
        </div>
        </div>
        <p class="basics-hint basics-score-selection" data-b="pdfSelectionStatus" role="status" hidden></p>
      </div>
      <div class="basics-score-tools basics-actions" data-b="scoreTools" hidden>
        <label>表示範囲 <select data-b="scoreView"><option value="page">ページ全体</option><option value="system">演奏中の段</option></select></label>
        <button type="button" class="study-btn" data-b="scoreProgress">進行表示</button>
        <button type="button" class="study-btn" data-b="scoreFull">全画面／解除</button>
        <button type="button" class="study-btn" data-b="scoreReturn">通常練習に戻る</button>
        <details class="basics-score-navigation" data-b="scoreNavigation"><summary>ページ操作・保存</summary><div data-b="scoreNavigationDock"></div></details>
      </div>
      <div data-b="pdfToolsHome">
      <div class="basics-pdf-tools" data-b="pdfTools" hidden>
        <div class="basics-actions">
          <button type="button" class="study-btn" data-b="pdfPrev" aria-label="前のページ">‹</button>
          <form data-b="pdfNumber" class="basics-page-number">
            <label>PDFページ <input type="number" min="1" inputmode="numeric" required data-b="pdfPage"></label><span data-b="pdfCount"></span>
          </form>
          <button type="button" class="study-btn" data-b="pdfNext" aria-label="次のページ">›</button>
          <button type="button" class="study-btn" data-b="pdfToc">目次</button>
          <select aria-label="カテゴリーからページを選ぶ" data-b="pdfCategory"></select>
          <span class="basics-pdf-page-name" data-b="pdfPageName"></span>
        </div>
        <div class="basics-actions">
          <button type="button" class="study-btn" aria-label="縮小" data-b="pdfSmaller">−</button>
          <button type="button" class="study-btn" aria-label="幅に合わせる" data-b="pdfFit">幅に合わせる</button>
          <button type="button" class="study-btn" aria-label="拡大" data-b="pdfLarger">＋</button>
          <button type="button" class="study-btn" data-b="pdfWhole">ページ全体</button>
          <a class="study-btn" data-b="pdfTab" aria-label="PDFを開く・印刷">PDF・印刷</a>
          <a class="study-btn" data-b="pdfSave" aria-label="PDFを保存">保存</a>
        </div>
      </div>
      </div>
      <p class="basics-hint" data-b="pdfStatus" role="status"></p>
      <p class="basics-hint" data-b="guideStatus" hidden></p>
      <button type="button" class="study-btn" data-b="pdfRetry" hidden>再読み込み</button>
      <div class="basics-score-body">
        <div class="basics-pdf-viewport" data-b="pdfViewport" tabindex="0" role="region" aria-label="楽譜表示。小節を押すと演奏の開始位置を指定します。左右でページを移動し、ピンチで拡大・縮小します。拡大中はドラッグで表示位置を移動できます"></div>
        <details class="basics-score-mixer" data-b="scoreMixer"><summary>クリック・音量ミキサー</summary><div data-b="scoreMixerDock"></div></details>
      </div>
    </dialog>
    <dialog class="basics-review" data-b="reviewDialog" aria-label="録音の振り返り">
      <header><h2>録音の振り返り</h2><form method="dialog"><button type="submit" class="study-btn">閉じる</button></form></header>
      <audio data-b="take" controls preload="metadata"></audio>
      <div class="basics-fields">
        <label>録音中の練習位置<select data-b="mark"><option value="">区間を選ぶ</option></select></label>
        <label>開始（秒）<input data-b="audioStart" type="number" step="0.01" min="0"></label>
        <label>終了（秒）<input data-b="audioEnd" type="number" step="0.01" min="0"></label>
        <button type="button" class="study-btn" data-b="slice">区間を聴く</button>
        <button type="button" class="study-btn" data-b="full">全体に戻る</button>
      </div>
      <p role="status" data-b="sliceStatus"></p>
      <div class="basics-actions"><a class="study-btn" data-b="wav" download="ULTRA_BASICS_録音.wav">WAVを保存</a><button type="button" class="study-btn" data-b="rehearse">同じ範囲で再練習</button></div>
    </dialog>`;
  const get = name => host.querySelector(`[data-b="${name}"]`);
  const put = (name,value) => {const node=get(name); if (node.textContent !== String(value)) node.textContent=value;};
  get('mixer').querySelector('.basics-mixer-top').append(api.colorControl('basicsClickColor','basics'));
  api.metroIndicator(get('swing'),get('pendulum'));
  get('syncVoice').checked=stored.syncVoice!==false;
  const act = (name,callback) => get(name).addEventListener('click',callback);
  const playing = () => playback?.state === 'playing';
  const positionMeasure = () => atMeasure(plan,playback.local(playing()?playback.activeBeat():playback.position));
  const startAt = () => Math.min(plan.total-1e-6, playback.position);
  const categoryLabel = category => category.title;
  const loadMeter = measure => measure?.numerator ?? 4;
  const endBeat = (m) => m.start+m.duration;
  function setFader(name,value) {
    get(name).value=value;
    put(name+'Value',value+'%');
  }
  function saveSyncOutputs(){
    if(!sync?.active())return;
    preferences.syncOutputs={keyboard:settings.keyboard,click:settings.click};
    saveControls();
  }
  function toggleMetro(){
    settings.click=!settings.click;
    if(playing())playback.refreshClicks();
    if(sync?.active())api.metroSoloMix(clickMix());
    saveSyncOutputs();render();
  }
  get('syncClick').onchange=toggleMetro;
  get('syncVoice').onchange=()=>{if(playing())playback.refreshClicks();saveControls()};
  get('master').oninput=event=>{
    preferences.master=Number(event.target.value);
    setFader('master',preferences.master);
    api.masterVolume(preferences.master/100);saveControls();
  };
  for(let i=0;i<4;i++) get('mix'+i).oninput=event=>{
    const levels=[...settings.mix];
    levels[i]=Number(event.target.value);
    setMix(levels);
  };
  function updateFaders(){
    setFader('master',preferences.master);
    setFader('volume',settings.volume);
    settings.mix.forEach((value,i)=>setFader('mix'+i,value));
  }
  function setMix(mix){
    settings.mix=[...mix];updateFaders();saveControls();
    api.metroSoloMix(sync?.active()?clickMix():settings.mix);
    if(playing()){playback.refreshClicks(sync?.active()?sync.editableFrom():api.clock()+.012);playback.tick()}
    render();
  }

  for (let i=1; i<=8; i++) get('repeats').add(option(i,i+'回'));
  for (let i=438; i<=446; i++) get('reference').add(option(i,'A='+i+' Hz'));
  for (const category of catalog) {
    const label = document.createElement('label'), input = document.createElement('input');
    input.type='checkbox'; input.value=category.id; label.append(input,document.createTextNode(' '+categoryLabel(category)));
    get('categories').append(label);
  }
  if (conductor) {
    get('pdfPage').max=conductor.pageCount;
    put('pdfCount','/ '+conductor.pageCount);
    get('pdfCategory').append(option('','カテゴリーから探す'));
    for (const category of catalog) get('pdfCategory').append(option(printPage(category.first).page,category.title));
  }

  const audioAt=at=>sync?.active()?sync.audioAt(at):at;
  const clickMix=()=>settings.click?settings.mix:[0,0,0,0];
  const virtualVoice=(voice,when,local)=>voice&&sync?.active()?{...voice,end:when+voice.end-local}:voice;
  const sound = {
    now:()=>sync?.active()?sync.time():api.clock(),
    lookahead:()=>sync?.active()?sync.horizon:.10,
    deadline:()=>sync?.deadline()??Infinity,
    prepareCount:api.prepareCount,
    spoken(count,when,ordinal,beat){
      if(sync?.active()&&!get('syncVoice').checked)return null;
      const local=audioAt(when);
      return virtualVoice(api.spokenCount(count,local,ordinal,beat),when,local);
    },
    note(note,when,until){
      const start=audioAt(when),end=audioAt(until);
      const frequency=sync?.active()?midi=>settings.reference*2**((midi-69)/12):api.frequency;
      const hz=tuningFrequency(note,frequency,api.chordFrequencies);
      const source=api.tone(hz,settings.tone), gain=api.gain(keyboardBus);
      const attack=Math.min(.018,(end-start)/3), level=.24;
      gain.gain.setValueAtTime(0,start);gain.gain.linearRampToValueAtTime(level,start+attack);
      gain.gain.setValueAtTime(level,end);gain.gain.linearRampToValueAtTime(0,end+.018);
      source.connect(gain);source.start(start);source.stop(end+.022);
      const voice={source,gain,begin:start,level};
      source.onended=()=>{source.disconnect();gain.disconnect()};
      return voice;
    },
    release({source,gain,begin,level},until,when){
      const at=when===undefined?api.clock():audioAt(when),end=audioAt(until);
      const param=gain.gain;
      if(when!==undefined&&param.cancelAndHoldAtTime){
        param.cancelAndHoldAtTime(at);
        param.setValueAtTime(level,Math.max(at,end));
      }else{
        param.cancelScheduledValues(at);
        param.setValueAtTime(level*Math.min(1,Math.max(0,(at-begin)/.018)),at);
        if(end>at)param.linearRampToValueAtTime(level,Math.min(end,at+.009));
        param.setValueAtTime(level,Math.max(at,end));
      }
      param.linearRampToValueAtTime(0,Math.max(at,end)+.018);
      source.stop(Math.max(at,end)+.022);
    },
    cancel(voice,at){api.cancelVoice(voice,at===undefined?undefined:audioAt(at))},
    click(when,tick,measure,count,step){
      const local=audioAt(when);
      return virtualVoice(api.click(local,tick,measure,count,clickMix(),step),when,local);
    }
  };
  function updateKeyboard(){
    if (!keyboardBus) return;
    const level=settings.keyboard ? settings.volume/100 : 0;
    keyboardBus.gain.setTargetAtTime(level,api.clock(),.012);
  }
  function recalc(){
    playback?.halt('ready'); plan=planScore(score,settings); playback=new Playback(plan,sound);
    ranges=[];lastSeen=-Infinity;playState='';playError='';scoreStart=null;
    get('jumpCat').replaceChildren(...[...new Set(plan.measures.map(m=>m.category))]
      .map(cat=>option(cat.id,cat.title)));
    get('jumpMeasure').replaceChildren(...[...new Set(plan.measures.map(m=>m.number))].map(n=>option(n,n+' 小節')));
    render();
  }
  const chosenKeys = () => [...new Map(catalog.filter(cat=>settings.categories.includes(cat.id))
    .flatMap(cat=>cat.keys).map(key=>[keyId(key),key.name])).entries()];
  function fields(rebuildKeys=true) {
    const editing = playing() || settingBusy || sync?.follower() || sync?.busy() || sync?.active()&&metroSoloRunning;
    get('selection').hidden=settings.mode!=='select';
    for (const name of ['first','last','wait','repeats','law','tone','reference','volume']) {
      get(name).value=settings[name]; if (name!=='volume') get(name).disabled=editing;
    }
    get('countSetting').value=settings.count;
    get('keyboard').checked=settings.keyboard; get('loop').checked=settings.loop;
    get('loop').disabled=get('countSetting').disabled=get('defaults').disabled=get('keyRange').disabled=editing;
    const categories=[...get('categories').querySelectorAll('input')];
    for (const input of categories) {input.checked=settings.categories.includes(input.value);input.disabled=editing}
    const keys=chosenKeys();
    get('keyGroup').hidden=!keys.length;
    if (rebuildKeys) {
      const labels=keys.map(([id,text])=>{
        const label=document.createElement('label'), input=document.createElement('input');
        input.type='checkbox';input.value=id;label.append(input,document.createTextNode(' '+text));return label;
      });
      get('keys').replaceChildren(...labels);
      for (const name of ['firstKey','lastKey']) get(name).replaceChildren(...keys.map(args=>option(...args)));
      get('lastKey').selectedIndex=keys.length-1;
    }
    get('firstKey').disabled=get('lastKey').disabled=editing;
    for (const input of get('keys').querySelectorAll('input')) {input.checked=settings.keys.includes(input.value);input.disabled=editing}
    updateFaders();
  }
  function changePlan(rebuildKeys=false) {
    recalc();fields(rebuildKeys);
  }
  function choose(mode,browsingScore=false){
    if(sync?.follower()||sync?.busy())return;
    settings={...settings,mode,categories:mode==='select'?[catalog[0].id]:[],keys:[],first:1,last:score.measures.length};
    if (!api.learning?.active()) settings.reference=api.reference();
    get('menu').hidden=!browsingScore;get('practice').hidden=browsingScore;get('settings').open=mode==='select';
    showing=true;metroStamp='';
    if(!browsingScore)api.metroMount(get('metro'));
    changePlan(true);
  }

  function track(beat){
    if (!playing() || beat < playback.playFrom) return;
    const current=playback.local(beat), m=atMeasure(plan,current);
    if (!m) return;
    const occurrence=beat-current+m.start;
    if (Math.abs(occurrence-lastSeen)<1e-6) return;
    lastSeen=occurrence;
    const last=ranges.at(-1);
    if (last?.category===m.category && m.number===last.last+1 && m.iteration===last.iteration && Math.abs(last.end-occurrence)<.02) {
      last.last=m.number;last.end=occurrence+m.duration;
    } else ranges.push({category:m.category,first:m.number,last:m.number,iteration:m.iteration,end:occurrence+m.duration});
    if (record) recordSections.push({at:Math.max(0,api.clock()-record.start),measure:m.number,category:m.category.title,key:m.key?.name});
  }

  function render(){
    if (!showing || !playback) return;
    const raw=playing()?playback.current():playback.position;
    const clockBeat=playing()?Math.max(playback.playFrom,raw):raw;
    const local=playback.local(clockBeat);
    const target=playback.state==='done' ? plan.total-1e-6 : local;
    const measure=atMeasure(plan,target);
    const printed=printPage(measure?.number);
    const cat=measure?.category, before=playing()&&raw+1e-6<playback.playFrom;
    const meter=loadMeter(measure);
    scoreMeter=meter;
    const beat=measure?Math.min(meter,Math.floor((target-measure.start)/(4/measure.denominator)+1e-6)+1):1;
    const count=before?api.countIn(sound.now()-playback.timeAt(playback.countFrom),60/playback.bpm*4/measure.denominator,settings.count):0;
    if (playing() && !before) track(raw);
    put('mode',settings.mode==='all'?'全通し練習':'練習内容を選択');
    put('categoryIndex',cat ? (catalog.indexOf(cat)+1)+' / '+catalog.length+' カテゴリー' : '');
    put('title',cat?.title ?? '再生できる範囲を選んでください');
    get('key').hidden=!measure?.key;put('key',measure?.key?.name ?? '');
    put('measure',measure?.number ?? '—');put('beat',measure && !before ? beat : '—');
    put('count',count || '—');get('count').classList.toggle('basics-count-active',Boolean(count));
    put('metadata',measure ? [
      printed?pdfLabel(printed.page):'',
      measure.repeats>1?'反復 '+measure.iteration+' / '+measure.repeats:'',
      measure.numerator+'/'+measure.denominator+'拍子','♩ = '+settings.bpm,
      'A = '+settings.reference+' Hz',tuningLabel[measure.law]
    ].filter(Boolean).join('　・　') : '');
    put('status',playError || (before ? 'カウントイン' : stateLabel[playback.state]));
    if (cat && (!lastLocation || lastLocation.cat!==cat || lastLocation.plan!==plan)) {
      const group=plan.measures.filter(m=>m.category===cat);
      lastLocation={cat,plan,start:group[0].start,end:endBeat(group.at(-1))};
    }
    const range=lastLocation;
    get('catProgress').value=range && cat ? Math.max(0,Math.min(1,(local-range.start)/(range.end-range.start))) : 0;
    get('progress').value=plan.total ? local/plan.total : 0;
    put('elapsed',clockText(playback.seconds));
    put('duration',plan.total ? clockText(plan.total*60/settings.bpm) : '—');
    put('remain',plan.total ? clockText((plan.total-local)*60/settings.bpm) : '—');
    if (measure) {
      if (document.activeElement!==get('jumpCat')) get('jumpCat').value=cat.id;
      if (document.activeElement!==get('jumpMeasure')) get('jumpMeasure').value=measure.number;
    }
    const locked=sync?.active()&&(!sync.ready()||sync.follower()||sync.busy());
    const state=[playback.state,settingBusy,locked,sync?.follower()].join(':');
    if (playState!==state) {
      playState=state;fields(false);
      put('play',playing()?'Ⅱ 一時停止':playback.state==='ready'||playback.state==='done'?'▶ スタート':'▶ 再開');
      api.metroSyncLock(Boolean(locked));
    }
    get('play').disabled=!plan.total || settingBusy || Boolean(locked);
    get('stop').disabled=Boolean(locked)||!plan.total ||
      (!playing()&&playback.state==='ready'&&!(sync?.active()&&metroSoloRunning));
    get('resetPosition').disabled=!plan.total||Boolean(locked);
    get('jumpCat').disabled=!plan.total||Boolean(locked);get('jumpMeasure').disabled=get('jumpCat').disabled;
    get('syncClick').checked=settings.click;
    for (const [name,group,dir] of [['prevCat','category',-1],['nextCat','category',1],['prevKey','key',-1],['nextKey','key',1]]) {
      get(name).disabled=Boolean(locked)||!moveMeasure(plan,measure,group,dir);
    }
    get('export').disabled=!ranges.length && !take;
    const flash=playing() && (count || !before) ? ((count||beat)-1)%meter : -1;
    const stamp=[settings.bpm,...settings.mix,settings.click,flash,meter].join(',');
    if (stamp!==metroStamp) {
      metroStamp=stamp;api.metroPaint(settings.bpm,settings.mix,settings.click,flash,meter);
    }
    paintSoloControls();
    updatePdfPractice(measure,printed,beat,count,target);
    if(locked){
      for(const id of ['pdfPlay','pdfStop','pdfReset','pdfTempo','soloToggle','soloMeter',...movements.flatMap(([id])=>['pdfPrev'+id,'pdfNext'+id])])get(id).disabled=true;
    }
    get('pdfTempo').disabled=Boolean(locked);
    get('syncVoiceRow').hidden=!sync?.active();
    sync?.publish();sync?.paint();
    if (!playing() && animation) {clearInterval(animation);animation=0;globalThis.UTScreenWake?.('basics',false)}
  }

  function update() {
    playback.tick();render();
    if (record && api.clock()-record.start >= recordLimit) finishRecord();
  }
  function beginPlayback(position,at,options=settings){
    keyboardBus ??= api.gain();
    updateKeyboard();
    api.masterVolume(preferences.master/100,true);
    lastSeen=-Infinity;
    previousTempo=null;playback.start(position,options,at);
    api.metroAnimate();
    if (!animation) animation=setInterval(update,24);
    globalThis.UTScreenWake?.('basics',true);
  }
  async function start(position) {
    if(sync?.active()){sync.command('start',{position,selected:scoreStart?.start??null});return}
    const token=++startSerial;
    if (!showing || !plan.total) return;
    api.metroSoloStop();metroStamp='';
    settingBusy=true;playError='';render();
    try {
      await api.enable();
      if (token!==startSerial || !showing) return;
      beginPlayback(position);
    } catch (error){if(token===startSerial) playError=error.message}
    finally {if (token===startSerial) {settingBusy=false;render()}}
  }
  function halt(state='ready',reset=true) {
    if(sync?.active()){
      sync.command('halt',{state,position:reset?scoreStart?.start??0:null,selected:scoreStart?.start??null});return;
    }
    haltLocal(state,reset);
  }
  function haltLocal(state='ready',reset=true) {
    if (!playback) return;
    startSerial++;settingBusy=false;playError='';
    playback.halt(state);
    if (reset) playback.position=scoreStart?.start ?? 0;
    render();
  }
  function jump(m){
    if (!m||sync?.follower()||sync?.busy()) return;
    if(sync?.active()){
      if(playing())sync.command('start',{position:m.start,selected:null});
      else sync.command('halt',{state:'paused',position:m.start,selected:null});
      return;
    }
    const active=playing();
    scoreStart=null;
    halt('paused',false);playback.position=m.start;lastSeen=-Infinity;
    if (active) start(m.start);
    else render();
  }
  function play(){
    if (playing()) {halt('paused',false);return}
    const state=playback.state;
    if (state==='done'){playback.seconds=0;ranges=[]}
    const position=state==='done' ? scoreStart?.start ?? 0 : (settings.loop ? playback.position : startAt());
    start(position);
  }
  function leave(){
    sync?.disconnect();haltLocal();
    showing=false;
    if (animation) {clearInterval(animation);animation=0}
    if (recordTimer) {clearTimeout(recordTimer);recordTimer=0}
    recordSerial++;recording=false;
    recordRequest?.abort();recordRequest=null;
    put('recordStatus','');
    if (record){api.discardCapture(record);record=null}
    globalThis.UTScreenWake?.('basics',false);api.metroRestore();
    get('pdfDialog').close();get('reviewDialog').close();
    get('practice').hidden=true;get('menu').hidden=false;recordStatus();
  }

  act('all',()=>choose('all'));act('select',()=>choose('select'));
  act('back',()=>{api.learning?.exit();leave();get('all').focus()});
  function restartFromBeginning(){
    if(sync?.follower()||sync?.busy())return;
    if(sync?.active()){sync.command('start',{position:0,selected:null,reset:true});return}
    scoreStart=null;halt();playback.seconds=0;ranges=[];start(0);
  }
  act('play',play);act('stop',()=>halt());act('resetPosition',restartFromBeginning);
  const navigationButtons=[['prevCat','category',-1],['nextCat','category',1],['prevKey','key',-1],['nextKey','key',1]];
  for (const [name,group,dir] of navigationButtons) act(name,()=>jump(moveMeasure(plan,positionMeasure(),group,dir)));
  get('jumpCat').onchange=event=>jump(plan.measures.find(m=>m.category.id===event.target.value));
  get('jumpMeasure').onchange=event=>jump(plan.measures.find(m=>m.number===Number(event.target.value)));
  get('categories').onchange=()=>{
    settings.categories=[...get('categories').querySelectorAll('input:checked')].map(input=>input.value);
    const ids=chosenKeys().map(([id])=>id);settings.keys=settings.keys.filter(id=>ids.includes(id));
    changePlan(true);
  };
  get('keys').onchange=()=>{
    settings.keys=[...get('keys').querySelectorAll('input:checked')].map(input=>input.value);changePlan();
  };
  act('keyRange',()=>{
    const ids=chosenKeys().map(([id])=>id), a=get('firstKey').selectedIndex, b=get('lastKey').selectedIndex;
    settings.keys=ids.slice(Math.min(a,b),Math.max(a,b)+1);changePlan();
  });
  for (const name of ['first','last']) get(name).onchange=()=>{
    settings[name]=Math.max(1,Math.min(score.measures.length,Math.round(Number(get(name).value))||1));
    if (settings.first>settings.last) settings[name==='first'?'last':'first']=settings[name];
    changePlan();
  };
  for (const name of ['wait','law','tone','reference','repeats','countSetting']) get(name).onchange=()=>{
    const key=name==='countSetting'?'count':name;
    settings[key]=['reference','repeats','count'].includes(key)?Number(get(name).value):get(name).value;
    if (key==='reference'&&!sync?.active()) api.setReference(settings.reference);
    if (key==='tone') updateKeyboard();
    if (key==='law'||key==='repeats') changePlan();
    else render();
  };
  get('loop').onchange=()=>{settings.loop=get('loop').checked;changePlan()};
  get('keyboard').onchange=()=>{settings.keyboard=get('keyboard').checked;updateKeyboard();saveSyncOutputs()};
  get('volume').oninput=()=>{settings.volume=Number(get('volume').value);setFader('volume',settings.volume);saveControls();updateKeyboard()};
  act('defaults',()=>{
    const {mode,categories,reference}=settings;
    settings={...defaults(),mode,categories,reference};saveControls();updateKeyboard();changePlan(true);
  });
  function interruptRecording(){
    if(recordRequest){
      recordSerial++;recordRequest.abort();recordRequest=null;
      recording=false;recordStatus();put('recordStatus','録音の準備を中止しました。');
    }
    if(record)finishRecord();
  }
  window.addEventListener('pagehide',interruptRecording);
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)interruptRecording();
    if (document.hidden && showing && playing()&&!sync?.active()) halt('paused',false);
  });
  api.learning?.controls('basics',get('tools'),{presentation:false});

  function pdfStatus(message,error=false){
    put('pdfStatus',message);get('pdfRetry').hidden=!error;
  }

  function showPdfPage(page,force=false,coordinates=null){
    if (!conductor || page<1 || page>conductor.pageCount) return;
    const crop=pdfProjection && preferences.view==='system' && coordinates?.page===page ? coordinates.crop : undefined;
    const region=crop?.join(',')??'';
    if(!force && page===pdfPage && region===pdfRegion)return;
    pdfPage=page;
    pdfRegion=region;
    if (document.activeElement!==get('pdfPage') || force) get('pdfPage').value=page;
    get('pdfCategory').value='';
    get('pdfPrev').disabled=page===1;
    get('pdfNext').disabled=page===conductor.pageCount;
    put('pdfPageName',pdfLabel(page));
    setPdfLinks(get('pdfTab'),get('pdfSave'),scoreUrl,{page,filename:'ULTRA_BASICS_Conductor.pdf'});
    pdfViewer?.show(page,crop);
  }

  function manualPdfPage(page){
    setScoreSelectionStatus('');
    revealMeasure=null;
    get('pdfFollow').checked=false;
    get('pdfPage').value=page;
    showPdfPage(page,page===pdfPage && get('pdfViewport').dataset.page!==String(page));
  }

  function paintGuide(){
    if(!drawnPage)return;
    const {page,region,line,highlight}=drawnPage;
    const coordinates=guidePosition?.coordinates;
    const visible=Boolean(pdfVerified&&get('pdfGuide').checked&&coordinates?.page===page&&
      coordinates.box[1]>=region[1]&&coordinates.box[3]<=region[3]);
    const x=visible?guidePosition.atSelectedStart?coordinates.box[0]:guideX(coordinates,guidePosition.offset):null;
    line.hidden=x===null;
    highlight.hidden=!visible||(!guidePosition.atSelectedStart&&x!==null);
    if(!visible)return;
    const [left,top,right,bottom]=region,box=coordinates.box;
    const px=value=>(value-left)/(right-left)*100+'%';
    const py=value=>(value-top)/(bottom-top)*100+'%';
    for(const indicator of [line,highlight]) {
      indicator.style.top=py(box[1]);
      indicator.style.height=py(box[3]+top-box[1]);
    }
    if(x!==null)line.style.left=px(x);
    if(!highlight.hidden){highlight.style.left=px(box[0]);highlight.style.width=px(box[2]+left-box[0])}
  }

  function guideX(coordinates,offset){
    const points=coordinates.points;
    if(!points.length || offset<points[0][0]-1e-5)return null;
    const next=points.findIndex(point=>point[0]>offset);
    if(next<=0)return next===0?points[0][1]:points.at(-1)[1];
    const [a,x]=points[next-1],[b,y]=points[next];
    return x+(y-x)*(offset-a)/(b-a);
  }

  function updatePdfPractice(measure,printed,beat,count,target){
    if (!get('pdfDialog').open) return;
    currentPdfPage=printed?.page;
    const coordinates=pdfVerified&&measure?pdfGuideData?.measures[String(measure.number)]:null;
    guidePosition=measure?{coordinates,offset:Math.max(0,target-measure.start),atSelectedStart:measure===scoreStart&&target-measure.start<1e-5}:null;
    put('pdfPosition',measure ? [measure.category.title,measure.key?.name,
      (!playing()&&measure===scoreStart?'開始位置 ':'')+measure.number+'小節',
      measure.repeats>1?`${measure.iteration} / ${measure.repeats} 回目`:'',count?'カウント '+count:beat+'拍',
      '♩ = '+settings.bpm,printed?pdfLabel(printed.page):''].filter(Boolean).join(' ／ ') : '練習範囲を選んでください');
    get('pdfCountIn').hidden=!count;put('pdfCountIn',count||'');
    const practicePlay=get('play'), playButton=get('pdfPlay');
    put('pdfPlay',practicePlay.textContent);
    playButton.setAttribute('aria-label',`基礎合奏 ${practicePlay.textContent}`);
    playButton.disabled=practicePlay.disabled;
    get('pdfStop').disabled=get('stop').disabled;
    get('pdfReset').disabled=get('resetPosition').disabled;
    get('pdfCurrent').disabled=get('pdfFollow').disabled=!currentPdfPage;
    for(const [id,group] of movements) {
      get('pdfPrev'+id).disabled=!moveMeasure(plan,measure,group,-1);
      get('pdfNext'+id).disabled=!moveMeasure(plan,measure,group,1);
    }
    if (!pdfInteracting && get('pdfFollow').checked && currentPdfPage) showPdfPage(currentPdfPage,false,coordinates);
    const noCoordinates=pdfVerified&&coordinates&&coordinates.page===pdfPage&&!guidePosition.atSelectedStart&&guideX(coordinates,guidePosition.offset)===null;
    const unavailable=pdfVerified===false||noCoordinates;
    get('guideStatus').hidden=!(pdfVerified===false||(unavailable&&get('pdfGuide').checked));
    if(unavailable)put('guideStatus',noCoordinates?'この位置は小節・拍の表示で確認できます。':'楽譜座標を照合できません。開始位置は移動ボタンで指定できます。');
    paintGuide();
  }

  function setScoreSelectionStatus(message){
    get('pdfSelectionStatus').hidden=!message;
    put('pdfSelectionStatus',message);
  }

  function useScorePractice(){
    if(!pdfFromMenu)return;
    pdfFromMenu=false;
    get('menu').hidden=true;get('practice').hidden=false;
    api.metroMount(get('metro'));metroStamp='';
  }

  function revealScoreMeasure(){
    if (!drawnPage || !revealMeasure || revealMeasure.page!==drawnPage.page) return;
    const {stage,region:[left,,right]}=drawnPage, viewport=get('pdfViewport');
    const center=(revealMeasure.box[0]+revealMeasure.box[2])/2;
    const x=stage.getBoundingClientRect().left+stage.clientWidth*(center-left)/(right-left);
    const port=viewport.getBoundingClientRect();
    if (x<port.left || x>port.left+viewport.clientWidth) viewport.scrollLeft+=x-port.left-viewport.clientWidth/2;
    revealMeasure=null;
  }

  function selectScoreStart(measure, reveal=false){
    if (!measure||sync?.follower()||sync?.busy()) return;
    useScorePractice();
    if(sync?.active()){
      sync.command('halt',{state:'ready',position:measure.start,selected:measure.start});return;
    }
    scoreStart=measure;
    lastSeen=-Infinity;
    halt();
    const coordinates=guidePosition?.coordinates;
    revealMeasure=reveal?coordinates:null;
    if(currentPdfPage)showPdfPage(currentPdfPage,false,coordinates);
    if(drawnPage?.region.join(',')===(pdfRegion||'0,0,1,1'))revealScoreMeasure();
    setScoreSelectionStatus('');
  }

  function selectFromScore(page,x,y){
    if (!pdfVerified || page!==pdfPage || !showing) return;
    const number=measureAtPoint(measuresByPage.get(page)??[],x,y);
    if (number===null) return;
    const measure=measureOccurrence(plan,number,positionMeasure());
    if(measure)selectScoreStart(measure);
    else setScoreSelectionStatus(`${number}小節は現在の練習範囲外です。`);
  }

  async function verifyPdf(doc){
    try{
      pdfGuideRequest??=fetch(new URL('conductor-guides.json',import.meta.url),{cache:'no-cache'})
        .then(r=>{if(!r.ok)throw Error('Guide unavailable');return r.json()});
      const [data,bytes]=await Promise.all([pdfGuideRequest,doc.getData()]);
      const digest=await crypto.subtle.digest('SHA-256',bytes);
      const hash=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
      if(data.schema!==2||data.pdfSha256!==conductor.sha256||hash!==conductor.sha256||
        data.playbackRevision!==score.revision||Object.keys(data.measures).length!==score.measures.length)throw Error('Guide version mismatch');
      measuresByPage=new Map();
      for(const [number,entry] of Object.entries(data.measures)){
        if(!measuresByPage.has(entry.page))measuresByPage.set(entry.page,[]);
        measuresByPage.get(entry.page).push({number:Number(number),...entry});
      }
      pdfGuideData=data;pdfVerified=true;
    }catch{pdfVerified=false;pdfGuideRequest=null}
    render();
    if(pdfProjection && get('pdfDialog').open) showPdfPage(pdfPage,false,guidePosition?.coordinates);
  }

  async function loadPdfViewer(){
    const token=++pdfOpen;
    pdfStatus('楽譜を読み込んでいます…');
    try {
      const {createPdfViewer}=await import('../materials/pdf-viewer.mjs');
      if (token!==pdfOpen || !get('pdfDialog').open) return;
      pdfViewer ??= createPdfViewer({
        viewport:get('pdfViewport'),url:scoreUrl,pages:conductor.pageCount,labelPage:pdfLabel,
        selectPage:manualPdfPage,changeZoom:zoomPdf,status:pdfStatus,allowLink:url=>url===api.appUrl,
        verifyDocument:verifyPdf,onTap:selectFromScore,widthLimit:()=>pdfProjection?Infinity:880,
        onPage(stage,page,region){
          const line=document.createElement('div'),highlight=document.createElement('div');
          line.className='basics-score-guide';highlight.className='basics-score-highlight';
          line.setAttribute('aria-hidden','true');highlight.setAttribute('aria-hidden','true');
          stage.append(highlight,line);drawnPage={page,region,line,highlight,stage};paintGuide();revealScoreMeasure();
        },
        setInteracting(active){pdfInteracting=active;if (!active) render()}
      });
      pdfViewer.zoom(pdfScale,pdfWhole);
      showPdfPage(pdfPage,true,guidePosition?.coordinates);
    } catch {
      if (token===pdfOpen && get('pdfDialog').open) {
        pdfStatus('楽譜を表示できませんでした。「再読み込み」または「PDFを開く・印刷」を使ってください。',true);
      }
    }
  }

  // Reuse the presentation menu so the arm does not displace the score.
  function dockPageControls(){
    const compact=showing&&!get('swing').hidden;
    get('scoreNavigation').open=false;
    get(compact&&!pdfProjection?'pdfToolsHome':'scoreTools').append(get('scoreNavigation'));
    get(compact||pdfProjection?'scoreNavigationDock':'pdfToolsHome').append(get('pdfTools'));
  }
  get('pendulum').addEventListener('click',()=>{
    if(get('pdfDialog').open&&!pdfProjection)dockPageControls();
  });

  function openPdf(fromPractice){
    const dialog=get('pdfDialog');
    pdfFromMenu=!fromPractice&&showing;
    get('pdfSession').hidden=!showing;
    setScoreSelectionStatus('');
    get('pdfFollow').checked=fromPractice&&preferences.follow===true;
    get('pdfGuide').checked=preferences.guide;
    get('pdfTools').hidden=!conductor;
    get('scoreMixer').hidden=!showing;
    if(showing){
      get('soloDock').append(get('soloPanel'));
      get('scoreMixerDock').append(get('mixer'));
      get('scoreMixer').open=matchMedia('(min-width: 960px) and (min-height: 600px)').matches;
    }
    dockPageControls();
    dialog.showModal();
    if (!conductor) {
      pdfStatus('楽譜情報を取得できません。アプリを読み直してください。');
      return;
    }
    pdfScale=1;pdfWhole=false;
    get('pdfSmaller').disabled=true;get('pdfLarger').disabled=false;
    if (showing) render();
    showPdfPage(fromPractice && currentPdfPage ? currentPdfPage : conductor.contents,true,guidePosition?.coordinates);
    if (!pdfViewer) loadPdfViewer();
  }

  function projectScore(){
    if(!showing || !conductor)return;
    if(!get('pdfDialog').open){
      openPdf(true);
      get('pdfFollow').checked=preferences.follow!==false;
    }
    pdfProjection=true;
    useScorePractice();
    preferences.presentation='score';saveControls();
    get('pdfDialog').classList.add('basics-score-projection');
    get('scoreTools').hidden=false;get('pdfPresent').hidden=true;
    get('scoreView').value=preferences.view;
    get('scoreMixer').open=false;
    dockPageControls();
    zoomPdf(1,true);
    showPdfPage(pdfPage,false,guidePosition?.coordinates);
    render();
  }

  function zoomPdf(zoom,whole=false){
    pdfWhole=whole;
    pdfScale=Math.min(3,Math.max(1,zoom));
    get('pdfSmaller').disabled=pdfScale===1;
    get('pdfLarger').disabled=pdfScale===3;
    pdfViewer?.zoom(pdfScale,pdfWhole);
  }

  act('pdfMenu',()=>{if(conductor&&!sync?.active())choose('all',true);openPdf(false)});
  act('pdf',()=>openPdf(true));
  act('present',()=>preferences.presentation==='score'&&conductor?projectScore():api.learning?.present('basics'));
  act('pdfPresent',projectScore);
  act('pdfPlay',()=>{useScorePractice();setScoreSelectionStatus('');play()});
  act('pdfStop',()=>halt());
  act('pdfReset',()=>{useScorePractice();setScoreSelectionStatus('');restartFromBeginning()});
  for(const [id,group] of movements){
    act('pdfPrev'+id,()=>selectScoreStart(moveMeasure(plan,positionMeasure(),group,-1),true));
    act('pdfNext'+id,()=>selectScoreStart(moveMeasure(plan,positionMeasure(),group,1),true));
  }
  get('pdfTempo').onchange=event=>setTempo(Number(event.target.value));
  const soloBeats=()=>(sync?.follower()?remoteSoloMeter:preferences.soloMeter)??scoreMeter;
  function paintSoloControls(){
    if(document.activeElement!==get('pdfTempo'))get('pdfTempo').value=settings.bpm;
    const busy=playing()||settingBusy;
    get('soloToggle').disabled=get('soloMeter').disabled=busy;
    get('soloMeter').value=busy?scoreMeter:soloBeats();
  }
  function showMetroSolo(active){
    metroSoloRunning=active;
    put('soloToggle',active?'■ 単独クリック停止':'▶ メトロノーム単独');
    get('soloToggle').setAttribute('aria-pressed',String(active));
  }
  function showMetroBeat(beat){
    put('soloBeat',beat<0?'—':beat+1);
    get('soloBeat').classList.toggle('basics-downbeat',beat===0);
  }
  // Rendering reads the score clock without advancing the playback scheduler.
  // Keep the old segment through a scheduled tempo change and output latency.
  let previousTempo=null;
  function retime(bpm,at){
    if(playing()&&playback.bpm!==bpm){
      const {originTime,originBeat,bpm:old}=playback;
      previousTempo={originTime,originBeat,old};
    }
    playback?.retime(bpm,at);
  }
  function metroPosition(audible){
    const now=sync?.active()?sync.time():audible();
    let quarter=playback.beatAt(now);
    if(now<playback.originTime){
      if(!previousTempo||now<previousTempo.originTime)return null;
      quarter=previousTempo.originBeat+(now-previousTempo.originTime)*previousTempo.old/60;
    }
    const before=quarter<playback.playFrom;
    const local=playback.local(before?playback.playFrom:quarter);
    const measure=atMeasure(plan,local);
    const offset=before?quarter-playback.countFrom:local-measure.start;
    const meter=loadMeter(measure);
    return {quarter:before?quarter-playback.playFrom+Math.floor(playback.playFrom):quarter,
      meter,beat:Math.floor(offset*measure.denominator/4+1e-7)%meter};
  }
  function startSolo(){
    if(sync?.active()){sync.command('solo',{meter:soloBeats()});return}
    startSoloLocal();
  }
  function startSoloLocal(meter=soloBeats(),at,tick=0){
    useScorePractice();render();
    api.metroSoloStart(meter,()=>{
      keyboardBus??=api.gain();
      updateKeyboard();
      api.masterVolume(preferences.master/100,true);
    },sync?.active()?sync:null,at,tick,clickMix());
  }
  act('soloToggle',()=>{
    if(sync?.active()&&metroSoloRunning){sync.command('halt',{state:'ready',position:playback.position,selected:scoreStart?.start??null});return}
    if(metroSoloRunning){api.metroSoloStop();metroStamp='';render()}else startSolo();
  });
  get('soloMeter').onchange=event=>{
    preferences.soloMeter=Number(event.target.value);saveControls();
    if(metroSoloRunning){if(sync?.active())startSolo();else api.metroSoloMeter(soloBeats())}
    else render();
  };
  act('pdfPrev',()=>manualPdfPage(pdfPage-1));
  act('pdfNext',()=>manualPdfPage(pdfPage+1));
  act('pdfToc',()=>manualPdfPage(conductor.contents));
  act('pdfCurrent',()=>{get('pdfFollow').checked=true;showPdfPage(currentPdfPage,true,guidePosition?.coordinates);render()});
  act('pdfLarger',()=>zoomPdf(pdfScale+.5,pdfWhole));
  act('pdfSmaller',()=>zoomPdf(pdfScale-.5,pdfWhole));
  act('pdfFit',()=>zoomPdf(1));
  act('pdfWhole',()=>zoomPdf(1,true));
  act('pdfRetry',()=>pdfViewer?showPdfPage(pdfPage,true,guidePosition?.coordinates):loadPdfViewer());
  get('pdfFollow').onchange=()=>{preferences.follow=get('pdfFollow').checked;saveControls();render()};
  get('pdfGuide').onchange=()=>{preferences.guide=get('pdfGuide').checked;saveControls();render()};
  get('scoreView').onchange=()=>{
    preferences.view=get('scoreView').value;saveControls();
    if(pdfScale!==1||!pdfWhole)zoomPdf(1,true);
    showPdfPage(pdfPage,false,guidePosition?.coordinates);
    render();
  };
  act('scoreProgress',()=>{
    preferences.presentation='progress';saveControls();
    get('pdfDialog').close();
    if(!api.learning?.projecting())api.learning?.present('basics');
  });
  act('scoreReturn',()=>{get('pdfDialog').close();api.learning?.stopPresentation()});
  act('scoreFull',async()=>{
    try{
      if(document.fullscreenElement)await document.exitFullscreen();
      else{
        await document.documentElement.requestFullscreen();
        pdfFullscreen=true;
      }
    }catch{pdfStatus('この端末では通常の提示画面で表示します。')}
  });
  document.addEventListener('fullscreenchange',()=>{if(!document.fullscreenElement)pdfFullscreen=false});
  get('pdfCategory').onchange=event=>{if (event.target.value) manualPdfPage(Number(event.target.value))};
  get('pdfNumber').onsubmit=event=>{event.preventDefault();manualPdfPage(Number(get('pdfPage').value))};
  get('pdfPage').onchange=()=>{
    const page=Number(get('pdfPage').value);
    if (Number.isInteger(page) && page>=1 && page<=conductor.pageCount) manualPdfPage(page);
    else get('pdfPage').value=pdfPage;
  };
  get('pdfPage').onblur=()=>{if (pdfPage) get('pdfPage').value=pdfPage};
  get('pdfDialog').addEventListener('keydown',event=>{if(event.key==='Escape')event.stopPropagation()});
  get('pdfDialog').addEventListener('close',()=>{
    const returnToMenu=pdfFromMenu;
    pdfFromMenu=false;revealMeasure=null;
    pdfOpen++;
    pdfProjection=false;drawnPage=null;pdfRegion='';
    const dialog=get('pdfDialog');
    dialog.classList.remove('basics-score-projection');
    if(pdfFullscreen&&document.fullscreenElement)document.exitFullscreen?.().catch(()=>{});
    get('scoreTools').hidden=true;get('pdfPresent').hidden=false;
    get('scoreMixer').open=get('scoreNavigation').open=false;
    get('soloHome').append(get('soloPanel'));
    get('mixerHome').append(get('mixer'));
    get('scoreTools').append(get('scoreNavigation'));
    get('pdfToolsHome').append(get('pdfTools'));
    pdfViewer?.close();
    pdfViewer?.zoom(1);
    if(returnToMenu&&showing)leave();
  });

  let recordTimer=0, slice=null, sliceFrame=0, sliceSerial=0;
  function recordStatus(){
    api.updateMetroLevel();
    put('record',record?'■ 録音を止める':'● 録音する');
    get('record').disabled=recording;
    get('review').disabled=!take;
    get('export').disabled=!ranges.length && !take;
  }
  async function beginRecord(){
    if (recording || record) return;
    const token=++recordSerial;
    recording=true;recordStatus();put('recordStatus','マイクを準備しています…');
    try {
      recordRequest=new AbortController();
      const current=await api.capture(recordRequest.signal);
      if (token!==recordSerial||!showing) {api.discardCapture(current);return}
      record=current;recordSections=[];
      if (playing() && playback.current()>=playback.playFrom) {
        const m=atMeasure(plan,playback.local(playback.current()));
        if (m) recordSections.push({at:0,measure:m.number,category:m.category.title,key:m.key?.name});
      }
      recordTimer=setTimeout(finishRecord,recordLimit*1000);
      put('recordStatus','録音中（最長10分）');
    } catch (error) {
      if (token===recordSerial) put('recordStatus',error.name==='NotAllowedError'?'マイクの使用が許可されていません。練習は続けられます。':error.message);
    } finally {
      if (token===recordSerial) {recordRequest=null;recording=false;recordStatus()}
    }
  }
  async function finishRecord(){
    if (!record) return;
    clearTimeout(recordTimer);recordTimer=0;
    const current=record, sections=recordSections, token=recordSerial;
    record=null;recording=true;recordStatus();put('recordStatus','録音をまとめています…');
    try {
      const result=await api.finishCapture(current);
      if (token!==recordSerial || !showing) return;
      clearTake();
      take={...result,sections,url:URL.createObjectURL(result.blob)};
      put('recordStatus','録音を保存できます（'+clockText(result.duration)+'）。');
    } catch (error) {
      if(token===recordSerial) put('recordStatus',error.message);
    } finally {
      if(token===recordSerial){recording=false;recordStatus()}
    }
  }
  function clearTake(){
    if (!take) return;
    stopSlice();
    audio.removeAttribute('src');audio.load();
    URL.revokeObjectURL(take.url);take=null;
  }
  act('record',()=>record?finishRecord():beginRecord());
  act('review',()=>{
    if (!take) return;
    if (playing()) halt('paused',false);
    const {url,sections}=take;
    audio.src=url;get('wav').href=url;
    get('mark').replaceChildren(option('','区間を選ぶ'),...sections.map((section,i)=>
      option(i,[clockText(section.at),section.category,section.key,section.measure+'小節'].filter(Boolean).join(' ／ '))));
    fullTake();
    get('reviewDialog').showModal();
  });
  const audio=get('take');
  function stopSlice(){
    sliceSerial++;
    cancelAnimationFrame(sliceFrame);
    audio.pause();
    slice=null;
  }
  function fullTake(){
    stopSlice();
    audio.inert=get('slice').disabled=false;
    get('mark').value='';
    get('audioStart').value=0;
    get('audioEnd').value=take.duration.toFixed(2);
    audio.currentTime=0;
    put('sliceStatus','録音全体　0 – '+take.duration.toFixed(2)+' 秒');
  }
  function setSlice(){
    stopSlice();
    const start=get('audioStart').valueAsNumber, value=get('audioEnd').valueAsNumber;
    // A rounded end label must not trim the last samples of the recording.
    const end=value>=Number(take.duration.toFixed(2))?take.duration:value;
    const valid=start>=0 && start<end;
    audio.inert=get('slice').disabled=!valid;
    if(!valid){
      put('sliceStatus','終了位置は開始位置より後にしてください。');
      return false;
    }
    if(start>0 || end<take.duration)slice={start,end};
    audio.currentTime=start;
    put('sliceStatus',(slice?'選択区間':'録音全体')+'　'+start.toFixed(2)+' – '+end.toFixed(2)+' 秒');
    return true;
  }
  act('full',fullTake);
  get('mark').onchange=()=>{
    if (get('mark').value==='') return fullTake();
    const i=Number(get('mark').value);
    get('audioStart').value=take.sections[i].at.toFixed(2);
    get('audioEnd').value=(take.sections[i+1]?.at ?? take.duration).toFixed(2);
    setSlice();
  };
  for(const field of ['audioStart','audioEnd'])get(field).oninput=()=>{
    get('mark').value='';
    setSlice();
  };
  get('audioEnd').onchange=()=>{
    if(get('audioEnd').valueAsNumber>take.duration)get('audioEnd').value=take.duration.toFixed(2);
  };
  act('slice',async()=>{
    if(!setSlice())return;
    get('audioEnd').value=(slice?.end??take.duration).toFixed(2);
    const token=sliceSerial;
    try {await audio.play()}
    catch {if(token===sliceSerial)put('sliceStatus','録音を再生できません。')}
  });
  for(const event of ['play','pause','ended','emptied','error']){
    audio.addEventListener(event,api.updateMetroLevel);
  }
  function checkSlice(){
    cancelAnimationFrame(sliceFrame);
    if(!slice||audio.paused)return;
    if(audio.currentTime>=slice.end){
      audio.pause();
      audio.currentTime=slice.end;
    }else{
      if(audio.currentTime<slice.start-.001)audio.currentTime=slice.start;
      sliceFrame=requestAnimationFrame(checkSlice);
    }
  }
  audio.addEventListener('play',()=>{
    if(audio.paused)return;
    if(slice&&audio.currentTime>=slice.end-.0001)audio.currentTime=slice.start;
    checkSlice();
  });
  audio.addEventListener('seeked',()=>{
    if(!slice)return;
    if(audio.currentTime<slice.start-.001)audio.currentTime=slice.start;
    if(audio.currentTime>slice.end+.001){
      audio.pause();
      audio.currentTime=slice.end;
    }
  });
  audio.addEventListener('timeupdate',checkSlice);
  get('reviewDialog').addEventListener('close',stopSlice);
  act('rehearse',()=>{get('reviewDialog').close();scoreStart=null;halt();start(0)});

  const capture=()=>({s:{...settings,volume:65,mix:[80,0,0,0],material:score.id,revision:score.revision},p:score.revision});
  function describe(s){
    const names=catalog.filter(item=>s.categories.includes(item.id)).map(categoryLabel);
    const keys=[...new Map(catalog.flatMap(cat=>cat.keys).map(key=>[keyId(key),key.name])).entries()]
      .filter(([id])=>s.keys.includes(id)).map(([,name])=>name);
    return [s.mode==='all'?'全通し練習':names.join('・'),keys.join('・'),s.first+'–'+s.last+'小節','♩ = '+s.bpm,'A = '+s.reference+' Hz',
      s.law==='auto'?'教材の音律':'平均律',s.repeats?'反復 '+s.repeats+'回':'教材の反復',
      {none:'連続再生',key:'調ごとに待機',category:'カテゴリーごとに待機'}[s.wait],
      s.loop?'範囲を繰り返す':'','予備拍 '+s.count,'鍵盤 '+(s.keyboard?'ON':'OFF'),'クリック '+(s.click?'ON':'OFF')].filter(Boolean).join(' ／ ');
  }
  const whole=(value,min,max)=>Number.isInteger(value)&&value>=min&&value<=max;
  function validatePractice(incoming) {
    const valid=Object.keys(defaults());
    const ids=catalog.map(cat=>cat.id);
    const keyIds=catalog.flatMap(cat=>cat.keys.map(keyId));
    const list=(values,allowed)=>Array.isArray(values)&&values.length<=allowed.length&&new Set(values).size===values.length&&values.every(value=>allowed.includes(value));
    if (Object.keys(incoming).length!==valid.length || valid.some(key=>!Object.hasOwn(incoming,key)) ||
        !['all','select'].includes(incoming.mode)||!list(incoming.categories,ids)||!list(incoming.keys,keyIds)||
        !whole(incoming.first,1,score.measures.length)||!whole(incoming.last,incoming.first,score.measures.length)||
        !whole(incoming.bpm,40,240)||!whole(incoming.volume,0,100)||!whole(incoming.repeats,0,8)||!whole(incoming.reference,438,446)||
        ![0,2,4,8].includes(incoming.count)||!['auto','equal'].includes(incoming.law)||!['none','key','category'].includes(incoming.wait)||
        !['organ','clarinet','vocal'].includes(incoming.tone)||
        ['loop','click','keyboard'].some(key=>typeof incoming[key]!=='boolean')||
        !Array.isArray(incoming.mix)||incoming.mix.length!==4||incoming.mix.some(value=>!whole(value,0,100))) throw Error('練習設定が不正です。');
  }
  function restore(other) {
    const {revision,material,...incoming}=other;
    if (material!==score.id||revision!==score.revision) throw Error('この課題が使う教材の版が異なります。配布元に確認してください。');
    try{validatePractice(incoming)}catch{api.learning.invalid()}
    if (!planScore(score,incoming).total) api.learning.invalid();
    taskSettings={settings,reference:api.reference()};
    clearTake();choose(incoming.mode);
    settings={...incoming,volume:settings.volume,mix:[...settings.mix]};
    api.setReference(settings.reference);updateKeyboard();changePlan(true);
  }
  function leaveTask(){
    const volume=settings.volume,mix=settings.mix;
    leave();clearTake();
    if (taskSettings) {settings={...taskSettings.settings,volume,mix};api.setReference(taskSettings.reference);taskSettings=null}
    put('recordStatus','');recordStatus();
  }
  act('export',()=>{
    if (!ranges.length && !take) return;
    api.learning.exportResult('basics',{
      title:'ULTRA BASICS 練習記録',at:Date.now(),conditions:describe(capture().s),
      summary:['実際に再生した時間 '+clockText(playback.seconds),ranges.length?'再生した小節（途中まで再生した小節を含む）':'',take?'録音 '+clockText(take.duration):''].filter(Boolean),
      items:ranges.map(range=>({title:range.category.title,lines:[range.first+'–'+range.last+'小節'+(range.category.repetitions?' ／ '+range.iteration+'回目':'')]}))
    });
  });

  function setTempo(bpm){
    const next=Math.min(240,Math.max(40,Math.round(bpm)||settings.bpm));
    if(sync?.follower()||sync?.busy()||next===settings.bpm)return;
    if(sync?.active()&&(playing()||metroSoloRunning)){sync.command('tempo',{bpm:next});return}
    settings.bpm=next;retime(next);render();
  }

  if(deviceSyncEnabled){
    const localFields=['keyboard','volume','click','mix'];
    const practiceFields=Object.keys(defaults()).filter(key=>!localFields.includes(key));
    const select=(source,keys)=>Object.fromEntries(keys.map(key=>[key,source[key]]));
    const matches=(value,required,optional=[])=>value&&typeof value==='object'&&!Array.isArray(value)&&
      required.every(key=>Object.hasOwn(value,key))&&Object.keys(value).every(key=>required.includes(key)||optional.includes(key));
    const positionValid=(value,scorePlan,loop)=>typeof value==='number'&&Number.isFinite(value)&&
      value>=0&&(loop?value<=scorePlan.total*256:value<=scorePlan.total);
    const selectionValid=(value,scorePlan)=>value===null||scorePlan.measures.some(m=>m.start===value);
    function prepareOutput(){
      if(!api.audioRunning())throw Error('この端末の音声が停止しています。');
      keyboardBus??=api.gain();updateKeyboard();api.masterVolume(preferences.master/100,true);
    }
    const testVoices=new Set();
    const adapter={
      revision:score.revision, makeQR:(...args)=>api.learning.makeQR(...args),
      playing:()=>playing()||metroSoloRunning,
      paint:render, audioContext:api.audioContext,audioClock:api.clock,audioRunning:api.audioRunning,
      capture:api.capture,captureWindow:api.captureWindow,discardCapture:api.discardCapture,
      probeOutput:api.probeOutput,
      async enable(){await api.enable();prepareOutput()},
      connect(){
        if(record||recording||get('reviewDialog').open)throw Error('録音・振り返りを終了してから接続してください。');
        if(!showing)choose('all');
        haltLocal();api.metroSoloStop();useScorePractice();
        syncedLocal={...settings};
        Object.assign(settings,preferences.syncOutputs);
      },
      disconnect(){
        startSerial++;settingBusy=false;
        playback?.cancel();api.metroSoloStop();api.abortTimedStops();
        for(const voice of testVoices)api.cancelVoice(voice);
        testVoices.clear();
        if(syncedLocal){
          settings={...syncedLocal,volume:settings.volume,mix:settings.mix};
          syncedLocal=null;remoteSoloMeter=undefined;
          changePlan(true);updateKeyboard();
        }
      },
      snapshot(){
        return {settings:select(settings,practiceFields),meter:soloBeats(),position:playback.position,
          selected:scoreStart?.start??null,state:playback.state};
      },
      planJoin(earliest){
        const snapshot=adapter.snapshot();
        if(metroSoloRunning){
          const phase=api.metroSoloJoin(earliest);
          return phase&&{snapshot,command:{kind:'joinSolo',data:{meter:phase.meter,tick:phase.tick},at:phase.at}};
        }
        const position=Math.max(playback.playFrom,Math.ceil(playback.beatAt(earliest)-1e-7));
        const at=playback.timeAt(position);
        if(position>=playback.limit-1e-7||at>earliest+1.501)return null;
        snapshot.position=position;snapshot.state='ready';
        return {snapshot,command:{kind:'join',data:{position,selected:snapshot.selected},at}};
      },
      validateSnapshot(data){
        if(!matches(data,['settings','meter','position','selected','state'])||!matches(data.settings,practiceFields)||
          ![2,3,4,6].includes(data.meter)||!['ready','paused','boundary','done'].includes(data.state))
          throw Error('同期設定を読み込めません。');
        const next={...data.settings,...select(settings,localFields)};
        validatePractice(next);
        const nextPlan=planScore(score,next);
        if(!positionValid(data.position,nextPlan,next.loop)||!selectionValid(data.selected,nextPlan))throw Error('小節が範囲外です。');
        return {next,data};
      },
      applySnapshot({next,data}){
        settings={...next,...select(settings,localFields)};remoteSoloMeter=data.meter;changePlan(true);
        playback.position=data.position;playback.state=data.state;
        scoreStart=plan.measures.find(m=>m.start===data.selected)??null;render();
      },
      validate(packet){
        if(!matches(packet,['kind','data','at'])||!Number.isFinite(packet.at))throw Error('同期指示が不正です。');
        const {kind,data}=packet;
        const validPosition=pos=>positionValid(pos,plan,settings.loop);
        const validSelection=pos=>selectionValid(pos,plan);
        if(kind==='start'&&matches(data,['position','selected'],['reset'])&&
          validPosition(data.position)&&plan.total>0&&(settings.loop||data.position<plan.total)&&
          validSelection(data.selected)&&(data.reset===undefined||typeof data.reset==='boolean'))return packet;
        if(kind==='join'&&matches(data,['position','selected'])&&positionValid(data.position,plan,settings.loop)&&
          (settings.loop||data.position<plan.total)&&validSelection(data.selected))return packet;
        if(kind==='joinSolo'&&matches(data,['meter','tick'])&&[2,3,4,6].includes(data.meter)&&
          whole(data.tick,0,api.metroCycle(data.meter)-1))return packet;
        if(kind==='halt'&&matches(data,['state','position','selected'])&&['ready','paused'].includes(data.state)&&
          (data.position===null||validPosition(data.position))&&validSelection(data.selected))return packet;
        if(kind==='solo'&&matches(data,['meter'])&&[2,3,4,6].includes(data.meter))return packet;
        if(kind==='tempo'&&matches(data,['bpm'])&&whole(data.bpm,40,240))return packet;
        if((kind==='test'||kind==='probe')&&matches(data,[]))return packet;
        throw Error('この同期指示を適用できません。');
      },
      apply({kind,data,at}){
        if(kind==='test'){
          prepareOutput();
          for(let i=0;i<4;i++){
            const voice=api.syncTest(sync.audioAt(at+i*.5));
            if(voice){testVoices.add(voice);voice.osc.addEventListener('ended',()=>testVoices.delete(voice),{once:true})}
          }
          return;
        }
        if(kind==='tempo'){
          if(metroSoloRunning)api.metroSoloTempo(at,data.bpm);
          settings.bpm=data.bpm;retime(data.bpm,at);render();return;
        }
        const played=playing()?Math.max(playback.playFrom,Math.min(playback.limit,playback.beatAt(at))):playback.position;
        api.metroSoloStop(at);metroStamp='';
        if(kind==='solo'||kind==='joinSolo'){
          playback.halt('paused',at,played);
          if(sync.follower())remoteSoloMeter=data.meter;
          startSoloLocal(data.meter,at,kind==='joinSolo'?data.tick:0);return;
        }
        scoreStart=plan.measures.find(m=>m.start===data.selected)??null;
        playback.halt(kind==='halt'?data.state:'ready',at,data.position??played);
        if(kind==='start'||kind==='join'){
          if(data.reset||played>=plan.total&&!settings.loop){playback.seconds=0;ranges=[]}
          prepareOutput();beginPlayback(data.position,at,kind==='join'?{...settings,count:0}:settings);
        }
        render();
      }
    };
    let syncLoading;
    openSync=async(fragment)=>{
      try{
        syncLoading??=import('./sync.mjs?v='+api.build).then(({mountSync})=>{sync=mountSync(host,adapter)});
        await syncLoading;
        if(!host.getClientRects().length)return;
        if(fragment)await sync.openLink(fragment);
        else sync.open();
      }catch{
        syncLoading=null;
        alert('同期機能を読み込めませんでした。通常の練習は引き続き利用できます。');
      }
    };
    for(const button of host.querySelectorAll('[data-sync-open]'))button.onclick=()=>openSync();
  }else for(const button of host.querySelectorAll('[data-sync-open]'))button.hidden=true;

  return {
    capture,describe,restore,leaveTask,leave,render,playing,projectScore,showMetroSolo,showMetroBeat,metroPosition,openSync,
    transportBusy:()=>playing()||settingBusy,
    recordingOrReview:()=>!!(record||recording||!get('take').paused),
    tempo:setTempo,
    mix:setMix,
    toggleMetro
  };
}
