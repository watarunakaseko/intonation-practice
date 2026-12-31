import {patterns, presets, meterInfo, mixedGroups, allPatterns, letters, rhythmName} from './patterns.mjs?v=219';
import {defaults, prepare, sharedSettings, expandSettings} from './settings.mjs?v=219';
import {mountReading} from './reading.mjs?v=219';

const storageKey = 'tonguing-settings-v1';
// Display is a device preference, separate from v1 shared practice conditions.
const displayKey = 'tonguing-display';
const orders = {fixed:'固定反復',sequence:'順序指定',random:'ランダム',progressive:'易から難へ'};
const labels = {single:'シングル',double:'ダブル',triple:'トリプル',k:'Kタンギング',mixed:'混合',all:'全選択',none:'全解除'};
const makeSeed = () => Math.floor(Math.random() * 2 ** 32);
const steps = ['拍子・テンポ','リズム・T/K','音名','練習時間','確認して開始'];
const clockText = seconds => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2,'0');
const pitchText = pitch => pitch?.random ? 'ランダム　' + pitch.random.join('・') :
  Array.isArray(pitch) ? pitch.join(' → ') : pitch ? pitch + ' 固定' : '音名なし';
const limitText = limit => limit?.seconds ? clockText(limit.seconds) : limit?.bars ? limit.bars + '小節' : '無制限';
const describe = s => [s.meter,meterInfo(s.meter).unit + '＝' + s.bpm,'リズム ' + orders[s.order],
  s.selected.length + '種類',s.change === 'bar' ? '小節ごと' : '拍ごと',
  s.pitch && '実音 ' + pitchText(s.pitch),limitText(s.limit)
].filter(Boolean).join(' ／ ');

function summaries(s,name) {
  const sequence = s.sequence.length ? s.sequence : s.selected;
  const list = s.order === 'fixed' ? s.selected.slice(0,1) : s.order === 'sequence' ? sequence : s.selected;
  const rhythm = list.map(name).join(s.order === 'sequence' ? ' → ' : '・');
  const ramp = s.ramp, rest = s.rest;
  return [
    s.meter + '　' + meterInfo(s.meter).unit + '＝' + s.bpm + '　予備拍' + (s.countIn ? s.countIn + '小節' : 'なし'),
    [orders[s.order],s.change === 'bar' ? '小節ごと' : '拍ごと',rhythm,
     s.order === 'progressive' && '各' + s.stageRepeats + '回',s.marks.some(m => m !== '....') && '印あり'],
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
    return id?.length === 3 && field('meter') !== '6/8' ? '三連符 ' + id : id;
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
      <nav aria-label="タンギングの設定手順" class="tk-steps">
        ${['拍子','リズム','音名','時間','確認'].map((label,i) =>
          button('step'+(i+1),'<span>'+(i+1)+'</span>'+label)).join('')}
      </nav>
      <h2 data-t="stepTitle" tabindex="-1"></h2>
      <div data-t="page1">
        <div class="tk-row">
          ${select('meter','拍子',{'2/4':'2/4','3/4':'3/4','4/4':'4/4','6/8':'6/8'})}
          ${number('bpm','開始BPM',80,40,240)}
          ${select('countIn','予備拍',{0:'なし',1:'1小節',2:'2小節'})}
        </div>
        <p data-t="unit"></p>
      </div>
      <div data-t="page2">
        <strong>パターン <span data-t="total"></span></strong>
        <p>等分の例で選び直す（「全選択」は等分の30通り）</p>
        <div class="tk-row tk-presets" data-t="presets"></div>
        <details><summary>パターンを個別に選ぶ</summary><div data-t="patterns"></div></details>
        <details data-t="mixed">
          <summary>混合音価を選ぶ（八分・十六分・付点）</summary>
          <p>リズム形ごとに、発音する順に並んだT・Kを選びます。等分の組にも追加できます。1組だけ練習するには先に「全解除」を押します。</p>
          <div data-t="mixedPatterns"></div>
          ${button('addMixed','混合音価の32通りを追加')}
        </details>
        <p data-t="compound">混合音価は2/4・3/4・4/4で選べます。</p>
        <div class="tk-row">
          ${select('order','リズムの出題順',orders)}
          ${select('change','切替', {bar:'小節内で同じ',beat:'1拍ごと'})}
          ${number('stageRepeats','各段階の反復',2)}${button('shuffle','リズムを並べ替える')}
        </div>
        <p data-t="explain"></p>
        <label class="tk-sequence">指定順（空欄なら選択順）<input type="text" spellcheck="false" autocomplete="off" placeholder="例　TK KT TK" data-t="sequence"></label>
        <div class="tk-row" data-t="sequenceTools">
          ${select('sequenceItem','選択した組',{})}${button('addPattern','指定順に追加')}
        </div>
        <details><summary>休符・アクセント</summary>
          <p>押すたびに通常（・）→ 休符 → アクセントと切り替わります。各拍の分割数まで使います。</p>
          <div data-t="marks"></div>${button('clearMarks','印をリセット')}
        </details>
      </div>
      <div data-t="page3">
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
      <div data-t="page4">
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
      <div class="tk-check" data-t="page5">
        ${steps.slice(0,4).map((label,i) => button('edit'+(i+1),'<strong>'+label+'</strong><span></span><b>変更</b>')).join('')}
      </div>
      <div data-t="actions">
        <p data-t="warning" role="alert"></p>
        <div class="tk-row">${button('prev','‹ 戻る')}${button('next','次へ')}</div>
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
  let step, furthest, pool, pitchSeed, selected, marks, seed, settings, plan, state;
  let running = false, shared = false, simpleDraft;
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
    const s = {...defaults,meter:field('meter'),bpm:value('bpm'),countIn:Number(field('countIn')),
      guide:checked('guide'),marks:[...marks]};
    if (page === 1) return s;
    const sequence = field('sequence').trim().toUpperCase();
    s.selected = [...selected];
    s.order = field('order');
    s.change = field('change');
    if (s.order === 'sequence' && sequence) s.sequence = sequence.split(/[\s,、]+/);
    if (s.order === 'progressive') s.stageRepeats = value('stageRepeats');
    if (page === 2) return s;
    const mode = field('pitchMode');
    if (mode === 'fixed') s.pitch = field('pitchName');
    if (mode === 'random') s.pitch = {random:[...pool]};
    if (mode === 'sequence') s.pitch = field('pitchSequence').normalize('NFKC').trim().split(/[\s,、・]+/).filter(Boolean)
        .map(name => name[0].toUpperCase() + name.slice(1).toLowerCase());
    if (page === 3) return s;
    s.limit = timeLimit();
    if (checked('ramp')) s.ramp = {every:value('every'),step:value('step'),target:value('target'),finish:field('finish') === 'end'};
    if (checked('rest')) s.rest = {every:value('interval'),bars:value('pause')};
    return s;
  }
  function restore(s) {
    planFor(s);
    simpleDraft = null;
    selected = [...s.selected];
    marks = [...s.marks];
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
    furthest = s === defaults ? 1 : 5;
    showStep(furthest,false);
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

  const rows = [], choices = new Map();
  function patternRow(parent,ids,label) {
    const row = document.createElement('div');
    row.className = 'tk-patterns';
    const title = document.createElement('strong');
    if (label) title.textContent = label;
    else rows.push(title);
    row.append(title);
    for (const p of ids) {
      const choice = api.learning.button(row,letters(p),() => {
        selected = selected.includes(p) ? selected.filter(x => x !== p) : [...selected,p];
        refresh();
      });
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
  get('addPattern').onclick = () => {
    const input = get('sequence');
    input.value = (input.value.trim() + ' ' + field('sequenceItem')).trim();
    input.scrollLeft = input.scrollWidth;
    refresh();
  };
  for (const [key,label] of Object.entries(labels)) {
    api.learning.button(get('presets'),label,() => {
      selected = [...presets[key]];
      get('sequence').value = '';
      refresh();
    });
  }
  function buildMarks() {
    const box = get('marks');
    box.replaceChildren();
    marks.forEach((_,i) => {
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
    if (!shared && !api.learning.active() && plan) try { localStorage.setItem(storageKey,JSON.stringify(settings)); } catch {}
  }
  function validation(message = '') {
    get('warning').textContent = message;
    get('next').disabled = !!message;
    for (let n = step + 1; n <= 5; n++) get('step'+n).disabled = !!message || n > furthest;
  }
  function refresh() {
    const info = meterInfo(field('meter'));
    rows.forEach((el,i) => el.textContent = info.divisions[i]);
    for (const [p,btn] of choices) btn.setAttribute('aria-pressed',String(selected.includes(p)));
    const compound = info.meter === 6;
    const hasMixed = selected.some(id => mixed.has(id));
    get('mixed').hidden = compound;
    get('compound').hidden = !compound;
    const shown = hasMixed ? 2 : 5;
    get('total').textContent = selected.length + ' / ' + (compound ? patterns.length : allPatterns.length) +
      '　' + selected.slice(0,shown).map(name).join('・') + (selected.length > shown ? ' …' : '');
    const picker = get('sequenceItem');
    get('sequenceTools').hidden = !hasMixed || field('order') !== 'sequence';
    if (!get('sequenceTools').hidden && picker.dataset.ids !== selected.join(' ')) {
      picker.dataset.ids = selected.join(' ');
      picker.replaceChildren(...selected.map(id => new Option(mixed.has(id) ? id + '　' + rhythmName(mixed.get(id)) : name(id),id)));
      picker.value = selected.at(-1);
    }
    const toConfirm = (furthest === 5 || step === 4) && !(step === 1 && simpleDraft);
    if (step < 5) get('next').textContent = toConfirm ? '確認へ ›' : '次へ　' + steps[step] + ' ›';
    get('unit').textContent = info.meter === 6
      ? 'BPMは八分音符基準。1小節を大きな2拍で読み、1拍は八分音符3つです。2・4等分は大きな1拍を割ります。' +
        (simpleDraft ? ' 混合音価を外しました。②で使う組を確認してください。' : '')
      : 'BPMは四分音符を基準に40〜240で指定します。';
    get('explain').textContent = {
      fixed:'先頭のパターンを反復します。対象は ' + (name(selected[0]) ?? '未選択') + ' です。',
      sequence:hasMixed ? '下で組を選んで「指定順に追加」を押します。直接入力もできます（例　TKT 20-TKT）。同じ組を含めて最大40個。' :
        '選択したパターンを空白で区切り、同じものを何度でも指定できます（最大40個）。',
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
    visible('sequence',field('order') === 'sequence');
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
      if (step === 4 && (checked('ramp') || checked('rest'))) get('page4').querySelector('details').open = true;
      return;
    }
    validation();
    if (step !== 5) return;
    settings = candidate;
    plan = preview;
    summaries(settings,name).forEach((line,i) => get('edit'+(i+1)).querySelector('span').textContent = line);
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

  // Page 5 commits the draft. Page 0 is the separate practice view.
  function showStep(page,focus = true) {
    step = page;
    furthest = Math.max(furthest,page);
    const editing = step > 0 && step < 5;
    get('settings').hidden = !step;
    host.classList.toggle('tk-confirm',step === 5);
    get('tools').hidden = get('stage').hidden = host.querySelector('.tk-record').hidden = editing;
    get('edit').hidden = !!step;
    if (!step) return;
    plan = null;
    get('start').disabled = true;
    for (let n = 1; n <= 5; n++) {
      get('page'+n).hidden = n !== step;
      get('step'+n).disabled = n > furthest;
      get('step'+n).setAttribute('aria-current',n === step ? 'step' : 'false');
    }
    get('stepTitle').textContent = step + ' / 5　' + steps[step-1];
    get('actions').hidden = !editing;
    get('prev').hidden = step === 1;
    refresh();
    if (focus) {
      get('stepTitle').focus({preventScroll:true});
      get('settings').scrollIntoView({block:'start'});
    }
  }
  function navigate(target) {
    if (running || get('settings').disabled) return;
    audio.pause();
    if (target > step && step) {
      if (get('next').disabled) return;
      if (step === 1 && simpleDraft) target = 2;
      // A jump may cross an incomplete draft or a newly incompatible ramp.
      for (let n = step + 1; n < target; n++) {
        try { planFor(read(n)); }
        catch { return showStep(n); }
      }
    }
    showStep(target);
  }
  for (let i = 1; i <= 5; i++) {
    get('step'+i).onclick = () => navigate(i);
    if (i < 5) get('edit'+i).onclick = () => navigate(i);
  }
  get('prev').onclick = () => navigate(step-1);
  get('next').onclick = () => navigate(furthest === 5 ? 5 : step+1);
  get('edit').onclick = () => navigate(5);

  function draw(elapsed) {
    state = plan.read(elapsed);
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
    if (running || !step || step === 5) return;
    if (event.target === get('meter')) {
      const info = meterInfo(field('meter'));
      // Do not silently reinterpret a simple-time task as duplets/triplets.
      // Keep its draft for the return trip, never in a 6/8 save or URL.
      const sequence = field('sequence').split(/[\s,、]+/);
      if (info.meter === 6 && (selected.some(id => mixed.has(id)) || sequence.some(id => mixed.has(id.toUpperCase())))) {
        simpleDraft = {selected,sequence:field('sequence'),marks};
        selected = selected.filter(id => !mixed.has(id));
        get('sequence').value = sequence.filter(id => !mixed.has(id.toUpperCase())).join(' ');
      } else if (info.meter !== 6 && simpleDraft) {
        ({selected,marks} = simpleDraft);
        get('sequence').value = simpleDraft.sequence;
        simpleDraft = null;
      }
      marks = Array.from({length:info.beats},(_,i) => marks[i] ?? '....');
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
  get('clearMarks').onclick = () => { marks.fill('....'); buildMarks(); refresh(); };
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
  local();
  return {
    enter(){
      get('title').focus({preventScroll:true});
      if (!step) showStep(5,false);
      else if (plan) api.configure(settings);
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
