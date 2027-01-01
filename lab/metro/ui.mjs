import '../../audio/engine.js';
import '../../audio/metronome.js';
import {Player} from './player.mjs';
import {sounds,sources} from './sounds.mjs';
import {designs,emphasis,pendulum} from './pendulum.mjs';

const $=id=>document.getElementById(id);
const storage='ultra-lab.metro.favorites';
const defaults={sound:'S02',design:'P01',emphasis:'E07',bpm:80,meter:4,accent:true,
  mix:[80,0,0,0],mode:'max',volume:20};
const labels={sound:'音色',design:'振り子',emphasis:'拍頭強調'};
// Use the same order for native selection, ID readout and both step buttons.
const soundGroups=[
  ['現行',sounds.filter(s=>s.type)],
  ['比較元の4音',sounds.filter(s=>sources.includes(s.id))],
  ['配合・時間差',sounds.filter(s=>s.weights)],
  ['部分音の再設計',sounds.filter(s=>s.id>='S53')],
  ['その他の実験音',sounds.filter(s=>!s.type&&s.id<='S40'&&!sources.includes(s.id))]
];
const options={sound:soundGroups.flatMap(([,items])=>items),design:designs,emphasis};
const picker=key=>`<div class="picker">
  <label for="${key}">${labels[key]}<span id="${key}Name"></span></label>
  <div class="stepper">
    <button type="button" data-key="${key}" data-step="-1" aria-label="前の${labels[key]}">‹</button>
    <div class="choice">
      <span aria-hidden="true" id="${key}Id"></span>
      <select id="${key}" aria-label="${labels[key]}"></select>
    </div>
    <button type="button" data-key="${key}" data-step="1" aria-label="次の${labels[key]}">›</button>
  </div></div>`;

function valid(item){
  const level=x=>Number.isInteger(x)&&x>=0&&x<=100;
  return item&&Object.keys(options).every(key=>options[key].some(x=>x.id===item[key]))&&
    Number.isInteger(item.bpm)&&item.bpm>=40&&item.bpm<=240&&[2,3,4,6].includes(item.meter)&&
    typeof item.accent==='boolean'&&['max','peak','rms'].includes(item.mode)&&level(item.volume)&&
    Array.isArray(item.mix)&&item.mix.length===4&&item.mix.every(level);
}

export function mount(host){
  host.innerHTML=`
  <div class="heading">
    <h2>メトロノーム実験</h2><span class="badge">正式採用前</span>
    <button id="zoom" aria-pressed="false">拡大表示</button>
  </div>
  <div class="bench">
    <section id="console" aria-label="再生とテンポ">
      <div class="stage">
        <svg id="dial" viewBox="0 0 360 188" aria-label="振り子"></svg>
      </div>
      <div id="beatBar"><strong id="beat">待機</strong><div id="dots"></div><span id="lamp"></span></div>
      <div class="transport">
        <button id="play">▶ 開始</button>
        <button id="minus" aria-label="テンポを1下げる">−</button>
        <label><input id="bpm" aria-label="BPM" type="number" inputmode="numeric" min="40" max="240" step="1"><span>BPM</span></label>
        <button id="plus" aria-label="テンポを1上げる">＋</button>
      </div>
    </section>
    <button hidden id="floatingStop">■ 停止</button>
    <section class="controls" aria-label="実験条件">
      <div class="choices">
        ${picker('sound')}
        ${picker('design')}
        ${picker('emphasis')}
        <div class="picker">
          <label for="meter">拍子</label>
          <select id="meter"><option value="2">2/4</option><option value="3">3/4</option><option value="4">4/4</option><option value="6">6/8</option></select>
        </div>
      </div>
      <div class="volume">
        <label for="volume">音量 <output id="value"></output></label>
        <input type="range" id="volume" min="0" max="80">
        <button id="details" aria-haspopup="dialog">詳細設定<small id="modeLabel"></small></button>
      </div>
      <div class="notes">
        <p id="hint"></p>
        <p>消音中も鳴る場合があります。小音量でお試しください。</p>
      </div>
    </section>
  </div>
  <dialog id="settings" aria-labelledby="settingsTitle">
    <form method="dialog"><h2 id="settingsTitle">詳細設定</h2><button id="stopInside" type="button" hidden>■ 停止</button><button autofocus>閉じる</button></form>
    <section>
      <label for="mode">出力方式</label>
      <select id="mode">
        <option value="max">個別最大</option>
        <option value="peak">同一ピーク</option>
        <option value="rms">同一実効値（100 ms）</option>
      </select>
      <p>個別最大は音色ごとの上限で比較します。再生音量は別に調整できます。</p>
      <div class="line"><strong id="detailVolume"></strong><button id="maximum">100%で試す</button></div>
      <label class="check"><input id="accent" type="checkbox">1拍目の音を強調</label>
      <div class="faders">${['四分','八分','三連符','十六分'].map((name,i)=>
        `<label>${name} <output id="level${i}"></output><input type="range" min="0" max="100" id="mix${i}"></label>`).join('')}</div>
    </section>
    <section>
      <h3>現行との比較</h3>
      <strong id="current"></strong>
      <p id="profile"></p>
      <div class="shortcuts"><button id="wood">現行・木</button><button id="electronic">現行・電子</button><button id="candidate">候補に戻す</button></div>
      <button id="compare"></button>
    </section>
    <section>
      <h3>お気に入り</h3><p>この端末に保存。左の枠で呼び出します。復元時の音量は最大20%です。</p>
      <div id="slots"></div><p role="status" id="saved"></p>
      <button id="copySettings">現在の設定をコピー</button>
      <textarea id="manualCopy" aria-label="手動コピー用の設定" rows="4" readonly hidden></textarea>
      <p id="copyStatus" role="status"></p>
    </section>
  </dialog>
  <dialog id="warning" aria-labelledby="warningTitle">
    <h2 id="warningTitle">再生音量を100%にしますか？</h2>
    <p>出力方式は「個別最大」になります。細分拍の設定はそのままです。大きな音が出ます。イヤホンを外し、端末の音量を下げてください。</p>
    <form method="dialog"><button autofocus>キャンセル</button><button id="confirm">100%に設定</button></form>
  </dialog>
  <dialog id="replace" aria-labelledby="replaceTitle">
    <h2 id="replaceTitle"></h2>
    <form method="dialog"><button autofocus>キャンセル</button><button id="overwrite">上書きする</button></form>
  </dialog>
  <dialog id="guide" aria-labelledby="guideTitle">
    <form method="dialog"><h2 id="guideTitle">使い方</h2><button>閉じる</button></form>
    <p>正式採用前の実験です。通常モードの設定は変わりません。レビューは収集しません。</p>
    <p>中央の番号から一覧を開き、左右のボタンで前後の候補を試せます。Rは現行音、Sは実験音、Pは振り子、Eは拍頭の目印です。E07では先端・軌道・拍番号を強調します。</p>
    <p>音色の「比較元の4音」はS05・S19・S22・S24です。続くS41〜S52で配合や立ち上がりの違い、S53〜S56で響きの違いを比べられます。</p>
    <p>P01でE02とE08〜E13を比べてみましょう。新しい目印は左右の折り返し位置に固定し、1拍目は輪や線を二重にします。6/8では2拍ごとに点灯します。光が気になるときはE00を選んでください。</p>
    <p>数値と＋−で40〜240 BPMを指定。P01〜P12のおもりを上に動かすと遅く、下に動かすと速くなります。6/8では八分音符が1拍、2拍で片道です。毎拍鳴らすには「詳細設定」で八分も上げます。</p>
    <p>「詳細設定」で音量の基準を変更できます。同一ピークは波形の最大値、同一実効値は発音から100 msのエネルギーを役割別に揃えます。個別最大ではピークを保護しながら音色ごとに調整します。端末での聞こえ方は異なります。</p>
    <p>対応するブラウザでは「開始」でメディア再生を指定します。iPhoneの消音モード中も音が出る場合があります。端末の音量を下げてからお試しください。再生音量は20%から始まり、100%は停止時に解除されます。音を消して振り子だけでも試せます。負担を感じたら停止してください。</p>
  </dialog>`;

  const s=structuredClone(defaults), player=new Player(s);
  let arm,lastBeat,frame,previousSound=s.sound,previousDesign=s.design,boost=false;
  $('aliases').hidden=$('help').hidden=false;
  $('help').onclick=()=>$('guide').showModal();
  $('details').onclick=()=>$('settings').showModal();
  $('stopInside').onclick=stop;
  $('copySettings').onclick=async()=>{
    const text=['ULTRA LAB メトロノーム実験',
      ...Object.keys(options).map(key=>labels[key]+' '+$(key).selectedOptions[0].text),
      s.bpm+' BPM　'+$('meter').selectedOptions[0].text,
      '出力方式 '+$('mode').selectedOptions[0].text+'　音量 '+s.volume+'%',
      '1拍目の強調 '+(s.accent?'あり':'なし'),
      '四分・八分・三連符・十六分 '+s.mix.map(x=>x+'%').join(' / ')].join('\n');
    try{
      await navigator.clipboard.writeText(text);
      $('copyStatus').textContent='設定をコピーしました。';
    }catch{
      const area=$('manualCopy');
      area.hidden=false;
      area.value=text;
      area.select();
      $('copyStatus').textContent='選択した設定を手動でコピーしてください。';
    }
  };

  function summary(){
    $('copyStatus').textContent='';
    $('manualCopy').hidden=true;
    $('current').textContent=[s.sound,s.design,s.emphasis].join('  ·  ');
    $('modeLabel').textContent=$('mode').selectedOptions[0].text.split('（')[0];
    $('value').textContent=s.volume+'%';
    $('detailVolume').textContent='再生音量 '+s.volume+'%';
    $('maximum').textContent=boost?'20%に戻す':'100%で試す';
    $('maximum').setAttribute('aria-pressed',boost);
    $('volume').max=boost?100:80;
    $('volume').value=s.volume;
  }
  function level(value,full=false){
    boost=full;
    s.volume=value;
    summary();
  }
  function paint(){
    const p=player.position();
    const beat=p?.beat??-1;
    const phase=p ? (p.quarter*(p.meter===6?2:1))%1 : 0;
    const pulse=beat>=0&&phase<Math.min(.4,s.bpm*.0018);
    const first=beat===0;
    arm.draw(p?.quarter??.5,pulse,first,p?.turnMs);
    const key=[beat,p?.meter??s.meter,pulse,s.emphasis].join();
    if(lastBeat===key)return;
    lastBeat=key;
    const count=p?.meter??s.meter;
    if($('dots').children.length!==count){
      $('dots').replaceChildren(...Array.from({length:count},()=>document.createElement('i')));
    }
    [...$('dots').children].forEach((el,i)=>el.classList.toggle('active',beat===i));
    $('beat').textContent=beat<0?'待機':first?'1 強拍':(beat+1)+' 拍';
    $('beat').classList.toggle('large',pulse&&['E06','E07'].includes(s.emphasis));
    $('lamp').className=s.emphasis==='E05'&&pulse?(first?'lit first':'lit'):'';
  }
  function animate(){
    paint();
    frame=requestAnimationFrame(animate);
  }
  function setBpm(value){
    s.bpm=Math.min(240,Math.max(40,Math.round(Number(value)||s.bpm)));
    $('bpm').value=s.bpm;
    player.tempo();
    summary();
    paint();
  }
  function choose(key,id){
    $(key).value=s[key]=id;
    const selected=options[key][$(key).selectedIndex];
    $(key+'Id').textContent=id;
    $(key+'Name').textContent=id==='R01'?'現行・木':selected.name;
    if(key==='sound'){
      const sound=selected;
      if(!sound.type)previousSound=id;
      $('candidate').disabled=!sound.type;
      if(sound.weights){
        const recipe=weights=>weights.flatMap((v,i)=>v?[sources[i]+'×'+v]:[]).join(' ＋ ');
        $('profile').textContent=recipe(sound.weights)+(sound.tail?' → '+recipe(sound.tail)+'（'+sound.fade+' ms）':'')+' ・ 最長 '+sound.length+' ms';
      }else{
        $('profile').textContent=sound.hz?`通常拍の設計周波数 ${sound.hz} Hz ・ 最長 ${sound.length} ms`:'通常モードの単独クリックを使用';
      }
    }
    if(key==='design'){
      const fixed=id==='P00';
      if(!fixed)previousDesign=id;
      arm=pendulum($('dial'),s,setBpm);
      $('compare').textContent=fixed?'候補に戻す':'現行の振り子と比較';
      $('hint').textContent=fixed?'P00 は固定式です。数値でテンポを調整できます。':'おもりをドラッグ　↑ 遅く　↓ 速く';
    }
    summary();
    paint();
  }
  function shift(key,n){
    const list=options[key];
    choose(key,list[($(key).selectedIndex+n+list.length)%list.length].id);
  }
  for(const [key,list] of Object.entries(options)){
    const groups=key==='sound'?soundGroups:[[null,list]];
    for(const [name,items] of groups){
      const parent=name?document.createElement('optgroup'):$(key);
      if(name){
        parent.label=name;
        $(key).append(parent);
      }
      for(const item of items)parent.append(new Option(item.id+'　'+item.name,item.id));
    }
    $(key).onchange=()=>choose(key,$(key).value);
  }
  for(const b of host.querySelectorAll('[data-step]'))b.onclick=()=>shift(b.dataset.key,Number(b.dataset.step));
  $('wood').onclick=()=>choose('sound','R01');
  $('electronic').onclick=()=>choose('sound','R02');
  $('candidate').onclick=()=>choose('sound',previousSound);
  $('compare').onclick=()=>choose('design',s.design==='P00'?previousDesign:'P00');
  $('mode').onchange=()=>{
    s.mode=$('mode').value;
    level(boost?20:s.volume);
  };
  $('volume').oninput=()=>level(Math.min(80,+$('volume').value));
  $('maximum').onclick=()=>boost?level(20):$('warning').showModal();
  $('confirm').onclick=()=>{
    $('mode').value=s.mode='max';
    level(100,true);
    $('settings').close();
  };
  $('bpm').onchange=()=>setBpm($('bpm').value);
  $('bpm').onkeydown=e=>{if(e.key==='Enter')$('bpm').blur()};
  $('plus').onclick=()=>setBpm(s.bpm+1);
  $('minus').onclick=()=>setBpm(s.bpm-1);
  $('meter').onchange=()=>{
    s.meter=+$('meter').value;
    player.tempo();
    summary();
    paint();
  };
  $('accent').onchange=()=>{s.accent=$('accent').checked;summary()};
  s.mix.forEach((_,i)=>{
    $('mix'+i).oninput=()=>{
      s.mix[i]=+$('mix'+i).value;
      $('level'+i).textContent=s.mix[i]+'%';
      arm.marks();
      summary();
    };
  });
  function apply(){
    $('meter').value=s.meter;
    $('accent').checked=s.accent;
    $('mode').value=s.mode;
    for(const key of ['design','sound','emphasis'])choose(key,s[key]);
    s.mix.forEach((v,i)=>{
      $('mix'+i).value=v;
      $('level'+i).textContent=v+'%';
    });
    setBpm(s.bpm);
    level(Math.min(s.volume,20));
  }
  apply();
  new ResizeObserver(()=>arm.resize()).observe($('dial'));
  function stop(){
    player.stop();
    globalThis.UTScreenWake?.('labMetro',false);
    $('play').disabled=false;
    cancelAnimationFrame(frame);
    if(boost)level(20);
    $('play').textContent='▶ 開始';
    $('play').classList.remove('playing');
    $('stopInside').hidden=$('floatingStop').hidden=true;
    paint();
  }
  let visible=true;
  const follow=new IntersectionObserver(([entry])=>{
    visible=entry.isIntersecting;
    $('floatingStop').hidden=visible||!player.clock;
  });
  follow.observe($('play'));
  $('floatingStop').onclick=stop;
  $('play').onclick=async()=>{
    if(player.clock)return stop();
    $('play').disabled=true;
    $('status').textContent='';
    try{
      if(await player.start()===false)return;
      $('play').disabled=false;
      if(document.hidden)return stop();
      globalThis.UTScreenWake?.('labMetro',true);
      $('play').textContent='■ 停止';
      $('play').classList.add('playing');
      $('stopInside').hidden=false;
      $('floatingStop').hidden=visible;
      animate();
    }catch{
      stop();
      $('status').textContent='音声を開始できません。端末の設定をご確認ください。';
    }
  };
  addEventListener('pagehide',stop);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});
  $('zoom').onclick=()=>{
    const on=document.body.classList.toggle('expanded');
    $('zoom').setAttribute('aria-pressed',on);
    $('zoom').textContent=on?'元に戻す':'拡大表示';
    window.scrollTo(0,0);
  };
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&document.body.classList.contains('expanded')&&!document.querySelector('dialog[open]'))$('zoom').click();
  });

  let favorites={};
  try{
    const data=JSON.parse(localStorage.getItem(storage));
    for(const key of ['A','B','C'])if(valid(data?.[key]))favorites[key]=data[key];
  }catch{/* Storage is optional. */}
  function slots(){
    $('slots').replaceChildren();
    for(const key of ['A','B','C']){
      const item=favorites[key], row=document.createElement('div');
      const load=document.createElement('button'), save=document.createElement('button');
      load.disabled=!item;
      load.textContent=key+'　'+(item?[item.sound,item.design,item.emphasis,item.bpm].join(' · '):'未保存');
      load.onclick=()=>{
        for(const name in defaults)s[name]=structuredClone(item[name]);
        apply();
        $('saved').textContent=key+' を呼び出しました。';
      };
      save.textContent=key+' に保存';
      const persist=()=>{
        favorites[key]=structuredClone(s);
        try{
          localStorage.setItem(storage,JSON.stringify(favorites));
          $('saved').textContent=key+' に保存しました。';
        }catch{$('saved').textContent='端末に保存できません。この画面でのみ呼び出せます。'}
        slots();
      };
      save.onclick=()=>{
        if(!item)return persist();
        $('replaceTitle').textContent=key+' の設定を上書きしますか？';
        $('overwrite').onclick=persist;
        $('replace').showModal();
      };
      row.append(load,save);
      $('slots').append(row);
    }
  }
  slots();
}
