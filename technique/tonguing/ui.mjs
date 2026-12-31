import {patterns, presets, meterInfo, mixedGroups, allPatterns, letters, rhythmName, techniqueGroups} from './patterns.mjs?v=225';
import {defaults, prepare, sharedSettings, expandSettings} from './settings.mjs?v=225';
import {mountReading} from './reading.mjs?v=225';

const storageKey = 'tonguing-settings-v1';
// Device preferences stay separate from v1 shared practice conditions.
const displayKey = 'tonguing-display';
const techniqueKey = 'tonguing-technique';
const orders = {fixed:'固定反復',sequence:'順序指定',random:'ランダム',progressive:'易から難へ'};
const labels = {single:'シングル',double:'ダブル',triple:'トリプル',k:'Kタンギング',mixed:'混合',all:'全選択',none:'全解除'};
const makeSeed = () => Math.floor(Math.random() * 2 ** 32);
const techniques = {
  single:['シングル','すべて T'], k:['Kタンギング','すべて K'],
  double:['ダブル','TK・KT など'], triple:['トリプル','TTK・TKT・KTT'],
  mixed:['混合','複数の奏法の例'], custom:['個別指定','T・Kを自由に選ぶ']
};
const steps = ['拍子','テンポ','奏法','リズム','出題順','実音名','練習時間','確認して開始'];
const last = steps.length;
const clockText = seconds => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2,'0');
const pitchText = pitch => pitch?.random ? 'ランダム　' + pitch.random.join('・') :
  Array.isArray(pitch) ? pitch.join(' → ') : pitch ? pitch + ' 固定' : '音名なし';
const limitText = limit => limit?.seconds ? clockText(limit.seconds) : limit?.bars ? limit.bars + '小節' : '無制限';
const describe = s => [s.meter,meterInfo(s.meter).unit + '＝' + s.bpm,'リズム ' + orders[s.order],
  s.selected.length + '種類',s.change === 'bar' ? '小節ごと' : '拍ごと',
  s.pitch && '実音 ' + pitchText(s.pitch),limitText(s.limit)
].filter(Boolean).join(' ／ ');

function summaries(s,name,technique) {
  const brief = ids => ids.slice(0,3).map(name).join('・') + (ids.length > 3 ? ' …（計' + ids.length + '組）' : '');
  const order = s.order === 'fixed' ? name(s.selected[0]) :
    s.order === 'sequence' ? (s.sequence.length ? '指定 ' + brief(s.sequence) : '選択順') :
    s.order === 'progressive' ? '各' + s.stageRepeats + '回' : '';
  const ramp = s.ramp, rest = s.rest;
  return [
    s.meter,
    meterInfo(s.meter).unit + '＝' + s.bpm + '　予備拍' + (s.countIn ? s.countIn + '小節' : 'なし'),
    techniques[technique][0],
    brief(s.selected),
    [orders[s.order],order,s.order !== 'fixed' && s.selected.length > 1 && (s.change === 'bar' ? '小節ごと' : '拍ごと'),
     s.marks.some(m => m !== '....') && '印あり'],
    pitchText(s.pitch),
    [limitText(s.limit),rest && rest.every + '小節ごとに' + rest.bars + '小節休息',
     ramp && ramp.every + '小節ごとに＋' + ramp.step + '（' + ramp.target + '到達後' +
       (ramp.finish ? ramp.every + '小節で終了' : 'も継続') + '）']
  ].map(line => Array.isArray(line) ? line.filter(Boolean).join(' ／ ') : line);
}

export function mount(host,api) {
  const {concertNames,rhythmTiles} = api;
  const mixed = new Map(mixedGroups.flatMap(({tile,ids}) =>
    ids.map(id => [id,rhythmTiles[tile].events])));
  const planFor = s => prepare(s,seed ?? 0,concertNames,pitchSeed ?? 0,rhythmTiles);
  const name = id => {
    if (mixed.has(id)) return rhythmName(mixed.get(id)) + ' ' + letters(id);
    return id && meterInfo(field('meter')).divisions[id.length-1] + ' ' + id;
  };
  const get = key => host.querySelector('[data-t="' + key + '"]');
  const button = (key,label) => '<button type="button" class="study-btn" data-t="' + key + '">' + label + '</button>';
  const select = (key,title,options) => '<label>' + title + '<select data-t="' + key + '">' +
    Object.entries(options).map(([value,text]) => '<option value="' + value + '">' + text + '</option>').join('') + '</select></label>';
  const number = (key,title,value,min=1,max=9999) => '<label>' + title + '<input type="number" inputmode="numeric" min="' +
    min + '" max="' + max + '" value="' + value + '" data-t="' + key + '"></label>';
  const toggle = (key,title) => '<label><input type="checkbox" data-t="' + key + '">' + title + '</label>';
  host.innerHTML = `
    <div class="tk-head"><div>${button('back','‹ 楽器演奏技術トレーニングに戻る')}<h1 tabindex="-1" data-t="title">タンギング</h1></div>
      <div data-t="tools"></div></div>
    <fieldset data-t="settings">
      <progress data-t="progress" max="${last}" aria-label="設定の進み具合"></progress>
      <h2 data-t="stepTitle" tabindex="-1"></h2>
      <div data-t="page1">
        <p>練習する曲に合わせて選びます。迷ったら4/4で始めましょう。</p>
        ${select('meter','拍子',{'2/4':'2/4','3/4':'3/4','4/4':'4/4','6/8':'6/8'})}
        <p data-t="unit"></p>
      </div>
      <div data-t="page2">
        <p data-t="tempoHelp"></p>
        ${number('bpm','開始BPM',80,40,240)}
        <div class="tk-row">${select('countIn','予備拍',{0:'なし',1:'1小節',2:'2小節'})}</div>
      </div>
      <div data-t="page3">
        <p>次に、この奏法で使うリズムを選びます。</p>
        <div class="tk-cards" data-t="techniques" role="group" aria-label="奏法">
          ${Object.entries(techniques).map(([key,[title,hint]]) =>
            button(key,title+'<small>'+hint+'</small>')).join('')}
        </div>
      </div>
      <div data-t="page4">
        <strong data-t="technique"></strong><span data-t="total" role="status"></span>
        <p data-t="rhythmHelp"></p>
        <div data-t="guided">
          <div class="tk-row tk-presets">
            ${button('all','全選択')}${button('equal','等分だけ')}${button('unequal','混合音価だけ')}${button('none','全解除')}
          </div>
          <div data-t="shapes"></div>
        </div>
        <div data-t="manual">
          <details data-t="examples"><summary>等分の例で選び直す</summary>
            <p>「全選択」は等分の30通りです。「全解除」はすべての組を外します。</p>
            <div class="tk-row tk-presets" data-t="presets"></div>
          </details>
          <details><summary>パターンを個別に選ぶ</summary><div data-t="patterns"></div></details>
          <details data-t="mixedSection">
            <summary>混合音価を選ぶ（八分・十六分・付点）</summary>
            <div data-t="mixedPatterns"></div>
            ${button('addMixed','混合音価の32通りを追加')}
          </details>
        </div>
        <p data-t="compound">6/8は付点四分音符を大きな1拍として読みます。混合音価は選べません。</p>
      </div>
      <div data-t="page5">
        <div class="tk-row">
          ${select('order','リズムの出題順',orders)}
          ${select('change','切替', {bar:'小節内で同じ',beat:'1拍ごと'})}
          ${number('stageRepeats','各段階の反復',2)}${button('shuffle','リズムを並べ替える')}
        </div>
        <p data-t="explain"></p>
        <details data-t="sequenceEditor"><summary>順番を指定する（省略可）</summary>
          <label class="tk-sequence">指定順（空欄なら選択順）<input type="text" spellcheck="false" autocomplete="off" placeholder="例　TK KT TK" data-t="sequence"></label>
          <div class="tk-row" data-t="sequenceTools">
            ${select('sequenceItem','選択した組',{})}${button('addPattern','指定順に追加')}
            ${button('clearSequence','選択順に戻す')}
          </div>
          <p>同じ組を含めて最大40個。空白区切りで直接入力もできます。</p>
        </details>
        <details><summary>休符・アクセント</summary>
          <p>押すたびに通常（・）→ 休符 → アクセントと切り替わります。各拍の分割数まで使います。</p>
          <div data-t="marks"></div>${button('clearMarks','印をリセット')}
        </details>
      </div>
      <div data-t="page6">
        <p>音名を表示しないときは、そのまま次へ進みます。</p>
        <div class="tk-row tk-pitch">
          ${select('pitchMode','ドイツ音名（実音）',{none:'音名なし',fixed:'固定1音',sequence:'小節ごと（指定順）',random:'ランダム'})}
          ${select('pitchName','音名',Object.fromEntries(concertNames.map(name => [name,name])))}
          ${button('addPitch','音列に追加')}
          <label class="tk-sequence">音列<input data-t="pitchSequence" type="text" spellcheck="false"
            autocomplete="off" placeholder="例　B H Fis Ges"></label>
        </div>
        <div data-t="pitchOptions">
          <p>演奏する小節ごとに、選んだ音名から1つ出します。同じ音が続くこともあります。</p>
          <div class="tk-row"><strong data-t="pitchTotal"></strong>
            ${button('pitchAll','全選択')}${button('pitchNone','全解除')}</div>
          <div data-t="pitchPool" role="group" aria-label="ランダムで使う実音名"></div>
          ${button('pitchShuffle','音名を引き直す')}
        </div>
        <p data-t="pitchOrder">「音列に追加」または空白区切りで最大40音。演奏する小節ごとに進み、最後まで行くと先頭に戻ります。</p>
        <p data-t="pitchHelp">Bはシ♭、Hはシです。移調楽器では実音に合わせて読み替えましょう。</p>
      </div>
      <div data-t="page7">
        <p>自分で止めるときは「無制限」を選びます。</p>
        <div class="tk-row">${select('limit','終了',{none:'無制限',bars:'小節数',seconds:'時間（分・秒）'})}
          ${number('bars','演奏小節数',8)}
          <div class="tk-row tk-time" data-t="duration">
            ${number('minutes','分',1,0,166)}${number('seconds','秒',0,0,59)}
          </div>
        </div>
        <p data-t="timeHelp">予備拍は含めず、休息は含めます。指定時間で小節の途中でも止まります。</p>
        <details><summary>自動テンポアップ・休息</summary>
          ${toggle('ramp','自動テンポアップ')}
          <div class="tk-row" data-t="rampOptions">
            ${number('target','到達BPM',120,40,240)}${number('step','上昇幅',4,1,200)}
            ${number('every','変更までの小節数',4)}
            ${select('finish','到達後',{continue:'継続',end:'同じ小節数で終了'})}</div>
          ${toggle('rest','ブレス／休息')}
          <div class="tk-row" data-t="restOptions">
            ${number('interval','演奏小節ごと',4)}${number('pause','休息小節数',1)}</div>
          <p>休息中もクリックは続きます。テンポ変更と重なれば休息の頭で変更します。先に満たした終了条件で止まります。</p>
        </details>
      </div>
      <div class="tk-check" data-t="page8">
        ${steps.slice(0,-1).map((label,i) => button('edit'+(i+1),'<strong>'+label+'</strong><span></span><b>変更</b>')).join('')}
      </div>
      <details data-t="fullList"><summary>選んだ組と順序をすべて見る</summary><p></p></details>
      <div data-t="actions">
        <p data-t="warning" role="alert"></p>
        <div class="tk-row">${button('prev','‹ 戻る')}${button('next','次へ')}</div>
        ${button('reuse','前回の設定を確認する ›')}
      </div>
    </fieldset>
    <div class="tk-stage" data-t="stage">
      <div data-t="score"></div><div data-t="arm" hidden></div>
      <div class="tk-buttons">${button('start','▶ 開始')}<span role="timer" data-t="remaining" hidden></span>
        ${button('edit','設定を確認・変更')}
        ${select('display','表示',{score:'リズム譜',text:'文字のみ'})}${toggle('guide','ガイド線')}
        ${button('metro','メトロノーム')}${button('zoom','拡大表示')}</div>
      <p data-t="error" role="alert"></p>
    </div>
    <div class="tk-record">
      ${button('record','● 録音する')}<span data-t="recordStatus" role="status"></span>
      <div data-t="review" hidden><audio controls preload="metadata" aria-label="録音の聴き直し"></audio>
        <a data-t="save" download="tonguing.wav">WAV保存</a>${button('delete','削除')}</div>
    </div>
    <div class="tk-row tk-bottom">${button('help','練習ガイド')}<span>課題の共有に録音は含まれません。</span></div>`;
  const paint = mountReading(get('score'));
  const audio = host.querySelector('audio');
  let step, technique, confirmedTechnique, drafts, otherMeter, wasCompound, pool, pitchSeed, selected, marks, seed, settings, plan, state;
  let running = false, shared = false, editingConfirmed = false, dirty = false;
  let capture, request, recordingPending = false, finishing = false, recordingTimer, url, serial = 0;
  const visible = (key,show) => get(key).closest('label').hidden = !show;
  const field = key => get(key).value;
  const value = key => get(key).valueAsNumber;
  const checked = key => get(key).checked;
  const enlarged = () => host.matches('.tk-zoom,.learning-projection');
  const render = () => {
    paint(state,checked('guide'),enlarged() || field('display') === 'score');
    const timer = get('remaining');
    const text = state.remaining === null ? '' : '残り ' + clockText(state.remaining);
    if (timer.textContent !== text) {
      timer.textContent = text;
      timer.hidden = !text;
    }
  };
  // The classroom controls add/remove learning-projection outside this module.
  // Repaint even when stopped, without changing the regular display preference.
  new MutationObserver(() => {
    if (enlarged() && !audio.paused) audio.pause();
    if (plan) render();
  }).observe(host,{attributes:true,attributeFilter:['class']});
  function timeLimit() {
    if (field('limit') === 'none') return null;
    if (field('limit') === 'bars') return {bars:value('bars')};
    const seconds = value('minutes') * 60 + value('seconds');
    if (!['minutes','seconds'].every(k => Number.isInteger(value(k)) && get(k).validity.valid) ||
        seconds < 1 || seconds > 9999) {
      throw Error('練習時間は1秒〜166分39秒、秒の欄は0〜59の整数で指定してください。');
    }
    return {seconds};
  }
  // Validate only through the current page. An unfinished later page must
  // not block going back, and its controls keep their draft values.
  function read(page) {
    const meter = field('meter');
    const s = {...defaults,meter,guide:checked('guide'),marks:marks.slice(0,meterInfo(meter).beats)};
    if (page === 1) return s;
    s.bpm = value('bpm');
    s.countIn = Number(field('countIn'));
    if (page === 2) return s;
    if (!technique) throw Error('奏法を1つ選んでください。');
    if (page === 3) return s;
    s.selected = [...selected];
    if (page === 4) return s;
    const sequence = field('sequence').trim().toUpperCase();
    s.order = field('order');
    s.change = field('change');
    if (s.order === 'sequence' && sequence) s.sequence = sequence.split(/[\s,、]+/);
    s.stageRepeats = s.order === 'progressive' ? value('stageRepeats') : settings?.stageRepeats ?? defaults.stageRepeats;
    if (page === 5) return s;
    const mode = field('pitchMode');
    if (mode === 'fixed') s.pitch = field('pitchName');
    if (mode === 'random') s.pitch = {random:[...pool]};
    if (mode === 'sequence') s.pitch = field('pitchSequence').normalize('NFKC').trim().split(/[\s,、・]+/).filter(Boolean)
        .map(name => name[0].toUpperCase() + name.slice(1).toLowerCase());
    if (page === 6) return s;
    s.limit = timeLimit();
    if (checked('ramp')) s.ramp = {every:value('every'),step:value('step'),target:value('target'),finish:field('finish') === 'end'};
    if (checked('rest')) s.rest = {every:value('interval'),bars:value('pause')};
    return s;
  }
  function localTechnique(s) {
    // An old client may have replaced the v1 conditions since this choice.
    try {
      const hint = JSON.parse(localStorage.getItem(techniqueKey));
      if (typeof hint?.key === 'string' && Object.hasOwn(techniques,hint.key) &&
          hint.key !== 'custom' && hint.ids === s.selected.join(' ')) {
        const ids = techniqueGroups(hint.key,s.meter).flatMap(group => group.ids);
        if (s.selected.every(id => ids.includes(id))) return hint.key;
      }
    } catch {}
    return 'custom';
  }
  function restore(s) {
    planFor(s);
    const fresh = s === defaults;
    settings = fresh ? null : s;
    confirmedTechnique = technique = fresh ? null : shared ? 'custom' : localTechnique(s);
    dirty = editingConfirmed = false;
    drafts = new Map();
    otherMeter = null;
    wasCompound = s.meter === '6/8';
    selected = fresh ? [] : [...s.selected];
    marks = defaults.marks.map((m,i) => s.marks[i] ?? m);
    for (const details of get('settings').querySelectorAll('details')) details.open = false;
    for (const k of ['meter','bpm','countIn','order','change','stageRepeats']) get(k).value = s[k];
    get('sequence').value = s.sequence.join(' ');
    const series = Array.isArray(s.pitch);
    pool = new Set(s.pitch?.random);
    get('pitchMode').value = pool.size ? 'random' : series ? 'sequence' : s.pitch ? 'fixed' : 'none';
    get('pitchName').value = pool.size ? 'B' : (series ? s.pitch[0] : s.pitch) ?? 'B';
    get('pitchSequence').value = series ? s.pitch.join(' ') : '';
    get('guide').checked = s.guide;
    get('limit').value = s.limit ? Object.keys(s.limit)[0] : 'none';
    get('bars').value = s.limit?.bars ?? 8;
    get('minutes').value = Math.floor((s.limit?.seconds ?? 60) / 60);
    get('seconds').value = (s.limit?.seconds ?? 60) % 60;
    get('ramp').checked = !!s.ramp;
    get('target').value = s.ramp?.target ?? Math.min(240,s.bpm + 40);
    get('step').value = s.ramp?.step ?? 4;
    get('every').value = s.ramp?.every ?? 4;
    get('finish').value = s.ramp?.finish ? 'end' : 'continue';
    get('rest').checked = !!s.rest;
    get('interval').value = s.rest?.every ?? 4;
    get('pause').value = s.rest?.bars ?? 1;
    seed = makeSeed();
    pitchSeed = makeSeed();
    buildMarks();
    get('sequenceEditor').open = !!s.sequence.length;
    buildShapes();
    showStep(shared ? last : 1,false);
  }

  const pitches = new Map();
  for (const name of concertNames) {
    pitches.set(name,api.learning.button(get('pitchPool'),name,() => {
      if (pool.has(name)) pool.delete(name);
      else pool.add(name);
      refresh();
    }));
  }
  get('pitchAll').onclick = () => { pool = new Set(concertNames); refresh(); };
  get('pitchNone').onclick = () => { pool.clear(); refresh(); };
  get('pitchShuffle').onclick = () => { pitchSeed = makeSeed(); refresh(); };

  const rows = [], choices = new Map(), shapeButtons = new Map();
  const draft = () => ({selected,sequence:field('sequence')});
  function useDraft(value) {
    selected = value.selected;
    get('sequence').value = value.sequence;
    get('sequenceEditor').open = !!value.sequence;
  }
  for (const key of Object.keys(techniques)) {
    get(key).onclick = () => {
      if (key === technique) return;
      if (technique) drafts.set(technique,draft());
      technique = key;
      buildShapes();
      // Keep the original order and repetitions only when all the ids fit.
      // Other techniques retain their own unfinished choices in memory.
      const fits = key === 'custom' || selected.every(id => shapeButtons.has(id));
      useDraft(drafts.get(key) ?? (fits ? draft() : {selected:[],sequence:''}));
      refresh();
    };
  }
  function togglePattern(id) {
    selected = selected.includes(id) ? selected.filter(x => x !== id) : [...selected,id];
    refresh();
  }
  function buildShapes() {
    const root = get('shapes');
    root.replaceChildren();
    shapeButtons.clear();
    if (!technique || technique === 'custom') return;
    const one = technique === 'single' || technique === 'k';
    root.className = one ? 'tk-cards tk-shapes' : 'tk-variants';
    for (const {label,tile,ids} of techniqueGroups(technique,field('meter'))) {
      const title = label ?? rhythmName(rhythmTiles[tile].events);
      const row = document.createElement('div');
      const caption = document.createElement('span');
      caption.textContent = title;
      if (!one) {
        row.append(caption);
        root.append(row);
      }
      for (const id of ids) {
        const btn = api.learning.button(one ? root : row,letters(id),() => togglePattern(id));
        if (one) btn.prepend(caption);
        btn.setAttribute('aria-label',title+' '+letters(id));
        shapeButtons.set(id,btn);
      }
    }
  }
  for (const key of ['all','equal','unequal','none']) {
    get(key).onclick = () => {
      selected = [...shapeButtons.keys()].filter(id =>
        key === 'all' || (key === 'equal' && !mixed.has(id)) || (key === 'unequal' && mixed.has(id)));
      refresh();
    };
  }
  function patternRow(parent,ids,label) {
    const row = document.createElement('div');
    row.className = 'tk-patterns';
    const title = document.createElement('strong');
    if (label) title.textContent = label;
    else rows.push(title);
    row.append(title);
    for (const p of ids) {
      const choice = api.learning.button(row,letters(p),() => togglePattern(p));
      if (label) choice.setAttribute('aria-label',name(p));
      choices.set(p,choice);
    }
    get(parent).append(row);
  }
  for (let length=1; length<=4; length++) {
    patternRow('patterns',patterns.filter(p => p.length === length));
  }
  for (const {tile,ids} of mixedGroups) {
    const {source,events} = rhythmTiles[tile];
    patternRow('mixedPatterns',ids,'素材' + source + '　' + rhythmName(events));
  }
  get('addMixed').onclick = () => {
    selected = [...new Set([...selected,...mixed.keys()])];
    refresh();
  };
  get('clearSequence').onclick = () => { get('sequence').value = ''; refresh(); };
  get('addPattern').onclick = () => {
    const input = get('sequence');
    input.value = (input.value.trim() + ' ' + field('sequenceItem')).trim();
    input.scrollLeft = input.scrollWidth;
    refresh();
  };
  for (const [key,label] of Object.entries(labels)) {
    api.learning.button(get('presets'),label,() => {
      selected = [...presets[key]];
      refresh();
    });
  }
  function buildMarks() {
    const box = get('marks');
    box.replaceChildren();
    marks.slice(0,meterInfo(field('meter')).beats).forEach((_,i) => {
      const row = document.createElement('div');
      row.className = 'tk-row';
      row.append((i+1) + '拍目');
      for (let j=0; j<4; j++) {
        const btn = api.learning.button(row,'',() => {
          const previous = marks[i];
          const next = {'.':'-','-':'>','>':'.'}[previous[j]];
          marks[i] = previous.slice(0,j) + next + previous.slice(j+1);
          update();
          refresh();
        });
        function update() {
          const code = marks[i][j];
          btn.textContent = {'.':'・','-':'休','>':'>'}[code];
          btn.setAttribute('aria-label',(i+1)+'拍目の'+(j+1)+'番目 '+{'.':'通常','-':'休符','>':'アクセント'}[code]);
        }
        update();
      }
      box.append(row);
    });
  }
  function save() {
    if (!shared && !api.learning.active() && plan) try {
      localStorage.setItem(storageKey,JSON.stringify(settings));
      localStorage.setItem(techniqueKey,JSON.stringify({key:confirmedTechnique,ids:settings.selected.join(' ')}));
    } catch {}
  }
  function validation(message = '') {
    get('warning').textContent = message;
    get('next').disabled = !!message;
  }
  // After editing a confirmed drill, revisit only dependent choices.
  function nextStep() {
    if (!editingConfirmed || step === 3) return step + 1;
    if (step < 4 && (technique !== confirmedTechnique ||
        (field('meter') === '6/8') !== (settings.meter === '6/8'))) return 4;
    if (step < 5 && selected.join() !== settings.selected.join() &&
        ((field('order') === 'fixed' && selected.length > 1) ||
         (field('order') === 'sequence' && (field('sequence').trim() || settings.sequence.length)) ||
         (selected.length > 1 && settings.selected.length === 1))) return 5;
    if (step < 7 && checked('ramp') && value('bpm') !== settings.bpm) return 7;
    return last;
  }
  function refresh(changed = true) {
    if (changed) dirty = true;
    get('reuse').hidden = step !== 1 || !settings || shared || editingConfirmed || dirty;
    const info = meterInfo(field('meter'));
    rows.forEach((el,i) => el.textContent = info.divisions[i]);
    for (const key of Object.keys(techniques)) get(key).setAttribute('aria-pressed',String(key === technique));
    for (const list of [choices,shapeButtons]) {
      for (const [id,btn] of list) btn.setAttribute('aria-pressed',String(selected.includes(id)));
    }
    const compound = info.meter === 6;
    const manual = technique === 'custom';
    get('guided').hidden = manual;
    get('manual').hidden = !manual;
    get('technique').textContent = techniques[technique]?.[0] ?? '';
    get('mixedSection').hidden = get('equal').hidden = get('unequal').hidden = compound;
    get('compound').hidden = !compound;
    get('rhythmHelp').textContent = manual ? '等分や混合音価から、使う組を選びます。' :
      technique === 'single' || technique === 'k' ? '練習する形を選びます。複数選べます。' :
      'リズムごとに使う並びを選びます。各拍で表示どおりに発音します。ほかの並びは「個別指定」で選べます。';
    const total = manual ? (compound ? patterns : allPatterns).length : shapeButtons.size;
    get('total').textContent = selected.length + ' / ' + total + '組' +
      (manual && selected.length ? '　' + selected.slice(0,3).join('・') + (selected.length > 3 ? ' …' : '') : '');
    const picker = get('sequenceItem');
    const optionsKey = field('meter') + ':' + selected.join(' ');
    get('sequenceEditor').hidden = field('order') !== 'sequence';
    if (picker.dataset.ids !== optionsKey) {
      picker.dataset.ids = optionsKey;
      picker.replaceChildren(...selected.map(id => new Option(mixed.has(id) ? id + '　' + rhythmName(mixed.get(id)) : name(id),id)));
      picker.value = selected.at(-1) ?? '';
    }
    if (step < last) {
      const target = nextStep();
      get('next').textContent = target === last ? '確認へ ›' : '次へ　' + steps[target-1] + ' ›';
    }
    get('unit').textContent = compound
      ? '八分音符3つで大きな1拍。付点四分音符の2拍で読みます。'
      : '四分音符を1拍として読みます。';
    get('tempoHelp').textContent = info.unit + 'を基準に、40〜240で速さを決めます。';
    get('explain').textContent = {
      fixed:'先頭のパターンを反復します。対象は ' + (name(selected[0]) ?? '未選択') + ' です。',
      sequence:field('sequence').trim() ? '下の指定順で繰り返します。' : '選んだ順に繰り返します。順番を変えたいときだけ指定してください。',
      random:'選択分を1巡するたびに順番を変えます。',
      progressive:'分割が少なく、Kの少ないものから繰り返します。'
    }[field('order')];
    get('shuffle').hidden = field('order') !== 'random';
    const series = field('pitchMode') === 'sequence';
    const pitched = field('pitchMode') !== 'none';
    const random = field('pitchMode') === 'random';
    get('pitchOptions').hidden = !random;
    get('pitchTotal').textContent = pool.size + ' / ' + concertNames.length + '音';
    get('pitchShuffle').disabled = pool.size < 2;
    for (const [name,btn] of pitches) btn.setAttribute('aria-pressed',String(pool.has(name)));
    visible('pitchName',series || field('pitchMode') === 'fixed');
    visible('pitchSequence',series);
    get('addPitch').hidden = get('pitchOrder').hidden = !series;
    get('pitchHelp').hidden = !pitched;
    get('score').classList.toggle('tk-pitched',pitched);
    visible('change',selected.length > 1 && field('order') !== 'fixed');
    visible('stageRepeats',field('order') === 'progressive');
    visible('bars',field('limit') === 'bars');
    get('duration').hidden = get('timeHelp').hidden = field('limit') !== 'seconds';
    get('rampOptions').hidden = !checked('ramp');
    get('restOptions').hidden = !checked('rest');
    let candidate, preview;
    try {
      candidate = read(step);
      preview = planFor(candidate);
    } catch (error) {
      validation(error.message);
      if (step === 5 && field('order') === 'sequence') get('sequenceEditor').open = true;
      if (step === 7 && (checked('ramp') || checked('rest'))) get('page7').querySelector('details').open = true;
      return;
    }
    validation();
    if (step !== last) return;
    dirty = false;
    confirmedTechnique = technique;
    settings = candidate;
    plan = preview;
    const full = get('fullList');
    full.hidden = selected.length <= 3 && settings.sequence.length <= 3;
    full.querySelector('p').textContent = '選択順　' + selected.map(name).join(' → ') +
      (settings.sequence.length ? ' ／ 指定順　' + settings.sequence.map(name).join(' → ') : '');
    summaries(settings,name,technique).forEach((line,i) => get('edit'+(i+1)).querySelector('span').textContent = line);
    // Reserve space for the densest beat in the drill, including future bars.
    const rhythm = settings.sequence.length ? settings.sequence : selected;
    const density = id => mixed.has(id) ? Math.max(...mixed.get(id).map(e => 1/e.d)) : id.length;
    const divisions = settings.order === 'fixed' ? density(selected[0]) : Math.max(...rhythm.map(density));
    get('score').style.setProperty('--tk-slots',info.beats * divisions);
    get('error').textContent = '';
    get('start').disabled = false;
    get('start').textContent = '▶ 開始';
    draw(-1);
    api.configure(settings);
    save();
  }

  // Only the confirmation page commits. Page 0 is the practice view.
  function showStep(page,focus = true) {
    step = page;
    const editing = step > 0 && step < last;
    get('settings').hidden = !step;
    host.classList.toggle('tk-confirm',step === last);
    get('tools').hidden = get('stage').hidden = host.querySelector('.tk-record').hidden = editing;
    get('edit').hidden = !!step;
    if (!step) return;
    plan = null;
    get('start').disabled = true;
    for (let n = 1; n <= last; n++) get('page'+n).hidden = n !== step;
    get('fullList').hidden = editing;
    get('progress').value = step;
    get('stepTitle').textContent = step + ' / ' + last + '　' + steps[step-1] + (editing ? 'を選ぶ' : '');
    get('actions').hidden = !editing;
    get('prev').hidden = step === 1;
    refresh(false);
    if (focus) {
      get('stepTitle').focus({preventScroll:true});
      get('settings').scrollIntoView({block:'start'});
    }
  }
  function navigate(target) {
    if (running || get('settings').disabled) return;
    audio.pause();
    if (step === last) editingConfirmed = true;
    if (target > step && step) {
      if (get('next').disabled) return;
      // A jump may cross an incomplete draft or a newly incompatible ramp.
      for (let n = step + 1; n < target; n++) {
        try { planFor(read(n)); }
        catch { return showStep(n); }
      }
    }
    showStep(target);
  }
  for (let i = 1; i < last; i++) get('edit'+i).onclick = () => navigate(i);
  get('prev').onclick = () => navigate(step-1);
  get('next').onclick = () => navigate(nextStep());
  get('reuse').onclick = () => navigate(last);
  get('edit').onclick = () => navigate(last);

  function draw(elapsed,countNote) {
    state = {...plan.read(elapsed),countNote};
    render();
    return state.current.bpm;
  }
  function lockSettings() {
    const locked = running || !!capture || recordingPending || finishing;
    get('back').disabled = get('settings').disabled = get('edit').disabled = locked;
  }
  function stop(ended = false) {
    if (!running) return;
    running = false;
    api.stop();
    lockSettings();
    get('start').textContent = '▶ もう一度';
    host.classList.remove('tk-running');
    draw(ended ? plan.end : -1);
    if (capture || recordingPending) finishRecording();
  }
  function toggleRun() {
    if (running) return stop();
    if (!plan) return;
    audio.pause();
    running = true;
    lockSettings();
    get('start').textContent = '■ 停止';
    host.classList.add('tk-running');
    draw(-1);
    if (!api.start(plan,settings,draw,stop)) {
      stop();
      get('error').textContent = '開始できませんでした。他の録音と音声の設定を確認してください。';
      return;
    }
    showStep(0);
    get('error').textContent = '';
    if (!enlarged()) get('stage').scrollIntoView({block:'start'});
  }
  function clearTake() {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    if (url) URL.revokeObjectURL(url);
    url = null;
    get('save').removeAttribute('href');
    get('review').hidden = true;
    get('recordStatus').textContent = '';
  }
  function recordState(message) {
    lockSettings();
    get('record').closest('.tk-record').classList.toggle('is-capturing',!!capture || recordingPending);
    get('record').disabled = finishing;
    get('record').textContent = recordingPending ? '準備を中止' : capture ? '■ 録音終了' : '● 録音する';
    get('recordStatus').textContent = message;
    api.updateMetroLevel();
  }
  async function beginRecording() {
    audio.pause();
    const id = ++serial;
    request = new AbortController();
    recordingPending = true;
    recordState('マイクを準備しています。');
    try {
      const take = await api.capture(request.signal);
      if (id !== serial) return api.discardCapture(take);
      request = null;
      capture = take;
      recordingPending = false;
      recordingTimer = setTimeout(finishRecording,600000);
      recordState('録音中（最長10分）。練習の停止時も録音を終了します。');
    } catch (error) {
      if (id !== serial) return;
      request = null;
      recordingPending = false;
      recordState(error.name === 'NotAllowedError' ? 'マイクが許可されていません。録音なしで練習できます。' : error.message);
    }
  }
  async function finishRecording() {
    const id = ++serial;
    clearTimeout(recordingTimer);
    request?.abort();
    request = null;
    recordingPending = false;
    if (!capture) return recordState('録音準備を中止しました。');
    const take = capture;
    capture = null;
    finishing = true;
    recordState('録音をまとめています。');
    let message;
    try {
      const result = await api.finishCapture(take);
      if (id !== serial) return;
      clearTake();
      url = URL.createObjectURL(result.blob);
      audio.src = get('save').href = url;
      get('review').hidden = false;
      message = '自分の演奏を聴き直せます。';
    } catch (error) {
      message = error.message;
    } finally {
      if (id === serial) {
        finishing = false;
        recordState(message);
      }
    }
  }
  function leave() {
    serial++;
    clearTimeout(recordingTimer);
    request?.abort();
    request = null;
    if (capture) api.discardCapture(capture);
    capture = null;
    finishing = recordingPending = false;
    stop();
    clearTake();
    recordState('');
    host.classList.remove('tk-zoom');
    get('zoom').textContent = '拡大表示';
  }
  for (const event of ['play','pause','ended']) audio.addEventListener(event,api.updateMetroLevel);
  get('record').onclick = () => capture || recordingPending ? finishRecording() : beginRecording();
  get('delete').onclick = clearTake;
  get('start').onclick = toggleRun;
  get('metro').onclick = api.openMetro;
  get('zoom').onclick = () => {
    const on = host.classList.toggle('tk-zoom');
    get('zoom').textContent = on ? '元の表示' : '拡大表示';
    if (on) document.querySelector('.app').scrollTop = 0;
    else get('stage').scrollIntoView({block:'start'});
  };
  get('back').onclick = api.back;
  get('help').onclick = api.help;
  get('display').onchange = () => {
    if (plan) render();
    if (!shared && !api.learning.active()) try { localStorage.setItem(displayKey,field('display')); } catch {}
  };
  get('guide').onchange = () => {
    if (!plan) return;
    settings.guide = checked('guide');
    render();
    save();
  };
  get('settings').oninput = event => {
    if (running || !step || step === last) return;
    if (event.target === get('meter')) {
      const compound = field('meter') === '6/8';
      if (compound !== wasCompound) {
        // The other meter family (including unfinished technique drafts)
        // never participates in validation, saving or sharing.
        const current = {...draft(),technique,marks,drafts};
        if (otherMeter) {
          ({technique,marks,drafts} = otherMeter);
          useDraft(otherMeter);
        } else {
          marks = [...marks];
          drafts = new Map();
          if (compound) useDraft({
            selected:selected.filter(id => !mixed.has(id)),
            sequence:field('sequence').split(/[\s,、]+/).filter(id => !mixed.has(id.toUpperCase())).join(' ')
          });
        }
        otherMeter = technique ? current : null;
        wasCompound = compound;
      }
      buildShapes();
      buildMarks();
    }
    refresh();
  };
  get('shuffle').onclick = () => { seed = makeSeed(); refresh(); };
  get('addPitch').onclick = () => {
    const input = get('pitchSequence');
    input.value = (input.value.trim() + ' ' + field('pitchName')).trim();
    input.scrollLeft = input.scrollWidth;
    refresh();
  };
  get('clearMarks').onclick = () => { marks.fill('....',0,meterInfo(field('meter')).beats); buildMarks(); refresh(); };
  api.learning.controls('tonguing',get('tools'));
  api.indicator(get('arm'));
  function local() {
    shared = false;
    get('display').value = 'score';
    try {
      if (localStorage.getItem(displayKey) === 'text') get('display').value = 'text';
      const saved = JSON.parse(localStorage.getItem(storageKey));
      if (saved) return restore(saved);
    } catch {}
    restore(defaults);
  }
  return {
    enter(){
      // Re-entry always starts the full guide. Keep unfinished inputs in memory.
      if (!dirty) local();
      else {
        editingConfirmed = false;
        showStep(1,false);
      }
      get('title').focus({preventScroll:true});
    },
    suspend(){ audio.pause(); stop(); if (capture || recordingPending) finishRecording(); },
    leave, toggleRun, describe,
    ready:() => !!plan,
    recording:() => !!capture || recordingPending || finishing,
    duplex:() => !!capture,
    reviewing:() => !audio.paused,
    capture(){ if (!plan) throw Error('設定を確認してください。'); return {s:sharedSettings(settings)}; },
    restore(data){ const s = expandSettings(data); planFor(s); leave(); shared = true; restore(s); },
    reset(){ leave(); local(); }
  };
}
