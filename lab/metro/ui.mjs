import '../../audio/engine.js';
import '../../audio/metronome.js';
import {Player} from './player.mjs';
import {sounds} from './sounds.mjs';
import {designs,emphasis,pendulum} from './pendulum.mjs';

const $=id=>document.getElementById(id);
const storage='ultra-lab.metro.favorites';
const defaults={sound:'S02',design:'P01',emphasis:'E07',bpm:80,meter:4,accent:true,
  mix:[80,0,0,0],mode:'peak',volume:20};
const labels={sound:'音色',design:'振り子',emphasis:'拍頭強調'};
const options={sound:sounds,design:designs,emphasis};
const picker=key=>`<div class="picker">${labels[key]}
  <span><button type="button" data-key="${key}" data-step="-1" aria-label="前の${labels[key]}">‹</button>
  <select id="${key}" aria-label="${labels[key]}"></select>
  <button type="button" data-key="${key}" data-step="1" aria-label="次の${labels[key]}">›</button></span></div>`;

function valid(item){
  const level=x=>Number.isInteger(x)&&x>=0&&x<=100;
  return item&&Object.keys(options).every(key=>options[key].some(x=>x.id===item[key]))&&
    Number.isInteger(item.bpm)&&item.bpm>=40&&item.bpm<=240&&[2,3,4,6].includes(item.meter)&&
    typeof item.accent==='boolean'&&['max','peak','rms'].includes(item.mode)&&level(item.volume)&&
    Array.isArray(item.mix)&&item.mix.length===4&&item.mix.every(level);
}

export function mount(host,project,view){
  host.innerHTML=`
  <div class="heading"><h2>メトロノーム</h2><button id="help">使い方</button></div>
  <nav aria-label="実験の切り替え">${project.views.map(v=>
    `<button id="view-${v.id}" title="${v.name}">${v.label}</button>`).join('')}</nav>
  <div class="bench">
    <section id="console" aria-label="再生とテンポ">
      <div class="readout"><strong id="current"></strong><button id="zoom" aria-pressed="false">拡大表示</button></div>
      <div class="stage">
        <svg id="dial" viewBox="0 0 360 188" aria-label="振り子"></svg>
      </div>
      <div id="beatBar"><strong id="beat">待機</strong><div id="dots"></div><span id="lamp"></span></div>
      <p id="hint"></p>
      <div class="transport">
        <button id="play">▶ 開始</button>
        <button id="minus" aria-label="テンポを1下げる">−</button>
        <label>BPM<input id="bpm" type="number" inputmode="numeric" min="40" max="240" step="1"></label>
        <button id="plus" aria-label="テンポを1上げる">＋</button>
        <label>拍子<select id="meter"><option value="2">2/4</option><option value="3">3/4</option><option value="4">4/4</option><option value="6">6/8</option></select></label>
      </div>
      <p id="state"></p>
      <div id="quick"><button id="quickSound">次の音色</button><button id="quickDesign">次の振り子</button></div>
    </section>
    <button hidden id="floatingStop">■ 停止</button>
    <div class="controls">
      <section id="audio">
        ${picker('sound')}
        <div class="shortcuts"><button id="wood">現行・木</button><button id="electronic">現行・電子</button><button id="candidate">候補に戻す</button></div>
        <p id="profile"></p>
        <label>音量の比較<select id="mode">
          <option value="peak">同一ピーク</option><option value="rms">同一実効値（100 ms）</option>
          <option value="max">音色ごとの最大出力基準</option>
        </select></label>
      </section>
      <section id="visual">
        ${picker('design')}
        ${picker('emphasis')}
        <button id="compare"></button>
      </section>
      <section>
        <div class="volume">
          <label>全体音量 <output id="value"></output><input type="range" id="volume" min="0" max="80"></label>
          <button id="maximum">最大出力で試す</button>
        </div>
        <p>耳を守るため、端末の音量も小さくして始めてください。</p>
        <label class="check"><input id="accent" type="checkbox">1拍目の音を強調</label>
        <div class="faders">${['四分','八分','三連符','十六分'].map((name,i)=>
          `<label>${name} <output id="level${i}"></output><input type="range" min="0" max="100" id="mix${i}"></label>`).join('')}</div>
      </section>
      <section><h3>お気に入り</h3><p>この端末だけに保存。全体音量は最大20%で復元します。</p>
        <div id="slots"></div><p role="status" id="saved"></p>
      </section>
    </div>
  </div>
  <dialog id="warning">
    <h2>最大出力で試す</h2>
    <p>音色ごとの最大出力基準で全体音量を100%にします。細分拍の設定はそのままです。大きな音が出ます。イヤホンを外し、端末の音量を下げてください。</p>
    <form method="dialog"><button>キャンセル</button><button id="confirm">100%に設定</button></form>
  </dialog>
  <dialog id="guide">
    <form method="dialog"><h2>使い方</h2><button>閉じる</button></form>
    <p>「総合」で音色と表示を組み合わせます。音響・視認性では片方に絞れます。切替後も拍は進みます。Rは現行音、Sは実験音、Pは振り子、Eは拍頭の目印です。E07は先端・軌道・拍番号を組み合わせます。</p>
    <p>数値と＋−で40〜240 BPMを指定。新しい振り子のおもりを上に動かすと遅く、下に動かすと速くなります。6/8では八分音符が1拍、2拍で片道です。毎拍鳴らすには八分も上げます。</p>
    <p>同一ピークは波形の最大値、同一実効値は発音から100 msのエネルギーを役割別に揃えます。最大出力基準はピークを保護しながら音色ごとに調整します。端末の音圧や聞こえ方は異なります。</p>
    <p>最大出力は停止時に解除。負担を感じたら停止してください。音を消して振り子だけでも試せます。お気に入りはA・B・Cの保存ボタンで上書きできます。レビューは収集しません。</p>
  </dialog>`;

  const s=structuredClone(defaults), player=new Player(s);
  let arm,lastBeat,frame,previousSound=s.sound,previousDesign=s.design,boost=false;
  function section(id){
    const choice=project.views.find(v=>v.id===id)??project.views[0];
    for(const v of project.views)$('view-'+v.id).setAttribute('aria-pressed',v===choice);
    $('audio').hidden=choice.id==='visual';
    $('visual').hidden=choice.id==='sound';
  }
  section(view);
  for(const v of project.views)$('view-'+v.id).onclick=()=>{
    history.replaceState(null,'','?view='+v.id);
    section(v.id);
  };
  $('help').onclick=()=>$('guide').showModal();

  function summary(){
    $('current').textContent=[s.sound,s.design,s.emphasis].join('  ·  ');
    $('state').textContent=`${$('mode').selectedOptions[0].text}　音量 ${s.volume}%　分割 ${s.mix.join(' / ')}`;
    $('value').textContent=s.volume+'%';
    $('maximum').textContent=boost?'100%を解除':'最大出力で試す';
    $('maximum').setAttribute('aria-pressed',boost);
    $('volume').disabled=boost;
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
    arm.draw(p?.quarter??.5,pulse,first);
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
    paint();
  }
  function choose(key,id){
    $(key).value=s[key]=id;
    if(key==='sound'){
      const sound=sounds.find(x=>x.id===id);
      if(sound.hz)previousSound=id;
      $('candidate').disabled=!!sound.hz;
      $('profile').textContent=sound.hz?`通常拍の中心 ${sound.hz} Hz ・ 最長 ${sound.length} ms`:'通常モードの単独クリックを使用';
    }
    if(key==='design'){
      const fixed=id==='P00';
      if(!fixed)previousDesign=id;
      arm=pendulum($('dial'),s,setBpm);
      $('compare').textContent=fixed?'候補に戻す':'現行の振り子と比較';
      $('hint').textContent=fixed?'現行表示は固定式です。下の数値でテンポを変更できます。':'おもりをドラッグ　↑ 遅く　↓ 速く';
    }
    summary();
    paint();
  }
  function shift(key,n){
    const list=options[key];
    choose(key,list[($(key).selectedIndex+n+list.length)%list.length].id);
  }
  for(const [key,list] of Object.entries(options)){
    for(const item of list)$(key).add(new Option(item.id+'　'+item.name,item.id));
    $(key).onchange=()=>choose(key,$(key).value);
  }
  for(const b of host.querySelectorAll('[data-step]'))b.onclick=()=>shift(b.dataset.key,Number(b.dataset.step));
  $('quickSound').onclick=()=>shift('sound',1);
  $('quickDesign').onclick=()=>shift('design',1);
  $('wood').onclick=()=>choose('sound','R01');
  $('electronic').onclick=()=>choose('sound','R02');
  $('candidate').onclick=()=>choose('sound',previousSound);
  $('compare').onclick=()=>choose('design',s.design==='P00'?previousDesign:'P00');
  $('mode').onchange=()=>{
    s.mode=$('mode').value;
    level(boost?20:s.volume);
  };
  $('volume').oninput=()=>level(+$('volume').value);
  $('maximum').onclick=()=>boost?level(20):$('warning').showModal();
  $('confirm').onclick=()=>{
    $('mode').value=s.mode='max';
    level(100,true);
  };
  $('bpm').onchange=()=>setBpm($('bpm').value);
  $('bpm').onkeydown=e=>{if(e.key==='Enter')$('bpm').blur()};
  $('plus').onclick=()=>setBpm(s.bpm+1);
  $('minus').onclick=()=>setBpm(s.bpm-1);
  $('meter').onchange=()=>{
    s.meter=+$('meter').value;
    player.tempo();
    paint();
  };
  $('accent').onchange=()=>s.accent=$('accent').checked;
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
  function stop(){
    player.stop();
    cancelAnimationFrame(frame);
    if(boost)level(20);
    $('play').textContent='▶ 開始';
    $('floatingStop').hidden=true;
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
      await player.start();
      if(document.hidden)return stop();
      $('play').textContent='■ 停止';
      $('floatingStop').hidden=visible;
      animate();
    }catch{
      stop();
      $('status').textContent='音声を開始できません。端末の設定をご確認ください。';
    }finally{$('play').disabled=false}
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
      save.onclick=()=>{
        favorites[key]=structuredClone(s);
        try{
          localStorage.setItem(storage,JSON.stringify(favorites));
          $('saved').textContent=key+' に保存しました。';
        }catch{$('saved').textContent='端末に保存できません。この画面でのみ呼び出せます。'}
        slots();
      };
      row.append(load,save);
      $('slots').append(row);
    }
  }
  slots();
}
