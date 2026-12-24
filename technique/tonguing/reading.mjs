function element(parent, tag, name, text = '') {
  const child = document.createElement(tag);
  child.className = 'tonguing-' + name;
  child.textContent = text;
  parent.append(child);
  return child;
}

function position(node, offset) {
  node.style.left = (offset * 100) + '%';
  return node;
}

function makeLane(parent) {
  const lane = element(parent,'div','lane');
  const heading = element(lane,'div','heading');
  const label = element(heading,'strong','label');
  const tempo = element(heading,'span','tempo');
  const track = element(lane,'div','track');
  const content = element(track,'div','content');
  const guide = element(track,'span','guide');
  guide.setAttribute('aria-hidden','true');
  let shown;

  function fill(bar, info) {
    content.replaceChildren();
    tempo.textContent = bar ? info.unit + '＝' + bar.bpm : '';
    if (!bar) {
      element(content,'span','message','次の小節はありません');
      return;
    }
    const rail = element(content,'div','rail');
    rail.setAttribute('aria-hidden','true');
    for (let i = 0; i < info.beats && i / info.beats < bar.fraction; i++) {
      position(element(rail,'span','beat',String(i+1)),i / info.beats);
    }
    if (bar.fraction < 1) position(element(rail,'span','cut'),bar.fraction);
    if (bar.kind === 'rest') {
      element(content,'span','message','休息　' + bar.ordinal + ' / ' + bar.bars + ' 小節');
      return;
    }
    bar.beats.forEach(({pattern,entries},beat) => {
      if (!entries.length) return;
      const group = element(content,'span','group');
      group.setAttribute('role','img');
      const names = entries.map(({symbol,accent,offset}) => {
        const mark = position(element(group,'span','mark',symbol),offset);
        if (accent) element(mark,'span','accent','>');
        return (accent ? 'アクセント ' : '') + (symbol === '休' ? '休符' : symbol);
      });
      group.setAttribute('aria-label', (beat+1) + '拍目 ' + info.divisions[pattern.length-1] + '、' + names.join('、'));
    });
  }

  return (bar, active, state, showGuide) => {
    if (shown !== bar) {
      fill(bar,state.info);
      shown = bar;
    }
    if (lane.classList.contains('is-current') !== active) {
      lane.classList.toggle('is-current',active);
    }
    const title = !bar ? '次' : (active ? '現在' : '次') +
      (bar.kind === 'rest' ? '　ブレス' : '　第' + bar.number + '小節');
    if (label.textContent !== title) label.textContent = title;
    const visible = active && showGuide && (state.phase === 'play' || state.phase === 'rest');
    if (guide.hidden === visible) guide.hidden = !visible;
    if (visible) position(guide,state.progress);
  };
}

// Always show the current bar above the preview. The caller may
// paint at any cadence, including one update after skipping several bars.
export function mountReading(host) {
  const root = document.createElement('div');
  root.className = 'tonguing-reading';
  root.setAttribute('role','group');
  root.setAttribute('aria-label','タンギングの先読み');
  const heading = element(root,'div','summary');
  const meter = element(heading,'strong','meter');
  const status = element(heading,'strong','status');
  status.setAttribute('role','status');
  const lanes = [makeLane(root),makeLane(root)];
  const hint = element(root,'div','hint');
  host.replaceChildren(root);
  return (state, showGuide = true) => {
    const {info,phase,count,countBeats,current,next} = state;
    if (meter.textContent !== info.signature) {
      meter.textContent = info.signature;
      hint.textContent = info.meter === 6
        ? '大きな2拍。1拍は付点四分音符（八分音符3つ）。'
        : '1拍は四分音符。';
      hint.textContent += '　休は休符、> はアクセント。';
    }
    const message = {
      ready:'開始前', count:'予備拍　' + count + ' / ' + countBeats,
      play:'演奏中', rest:'休息中', end:'練習終了'
    }[phase];
    if (status.textContent !== message) status.textContent = message;
    lanes[0](current,true,state,showGuide);
    lanes[1](next,false,state,showGuide);
  };
}
