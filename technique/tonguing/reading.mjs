import {rhythmName} from './patterns.mjs?v=223';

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

// The solfège rhythm tiles have fixed artwork and non-uniform anchors.
// Keep its one-line staff, but place each glyph on the drill's own time axis.
function svg(parent, tag, attrs) {
  const node = document.createElementNS('http://www.w3.org/2000/svg',tag);
  for (const [key,value] of Object.entries(attrs)) node.setAttribute(key,value);
  parent.append(node);
  return node;
}

// 20 units per em. The head is centred at x=0, the stem at x=5.6.
function glyph(group, entry, flags, dotted) {
  const rest = entry.symbol === '休';
  const art = position(svg(group,'svg',{
    class:'tonguing-glyph',viewBox:'-16 0 32 80','aria-hidden':'true'
  }),entry.offset);
  if (rest) {
    svg(art,'rect',{x:-8,y:54,width:16,height:4,fill:'white'});
    if (!flags) {
      svg(art,'path',{class:'tonguing-rest',d:
        'M-5 39 L5 50 Q-1 55 1 58 L6 64 Q-6 60 -1 73 Q-13 60 1 61 L-6 53 Q1 48 -5 39Z'});
    } else {
      for (let i=0; i<flags; i++) {
        svg(art,'path',{class:'tonguing-rest',transform:'translate(' + (-2.5*i) + ' ' + (9*i) + ')',
          d:'M6 47 L3.5 56 H1.6 L3.4 50 Q-4 54 -5 48 A3 3 0 1 1 .9 48 Q2 50 6 47Z'});
      }
      svg(art,'path',{d:flags === 2 ? 'M1 65 L-1 72 H-3 L-.9 65Z' : 'M3.5 56 L0 68 H-2 L1.6 56Z'});
    }
  } else {
    svg(art,'ellipse',{cx:0,cy:56,rx:6.6,ry:4.7,transform:'rotate(-20 0 56)'});
    svg(art,'rect',{x:4.8,y:23,width:1.6,height:33});
    for (let i=0; i<flags; i++) {
      svg(art,'path',{class:'tonguing-flag',transform:'translate(0 ' + (i*8) + ')',
        d:'M5 23 C7 30 16 31 11 43 C12 35 8 32 5 30Z'});
    }
    if (entry.accent) svg(art,'path',{class:'tonguing-accent',d:'M-7 66 L7 70 L-7 74',
      fill:'none',stroke:'currentColor','stroke-width':2.4,'stroke-linejoin':'round'});
  }
  if (dotted) svg(art,'circle',{cx:11,cy:51,r:2});
}

function notation(group, {pattern,entries,events}, compound) {
  // Use the original division even if a time limit removed the last attacks.
  // One dotted quarter in 6/8 is 3 eighths, 2:3 eighths or 4:3 eighths.
  const n = events?.length ?? pattern.length;
  const flags = n === 1 ? 0 : n === 4 && !compound ? 2 : 1;
  const tuplet = !events && (compound ? n === 2 || n === 4 : n === 3);
  const span = (name,first,last) => {
    const line = position(element(group,'span',name),first.offset);
    line.style.width = (last.offset-first.offset)*100 + '%';
    line.setAttribute('aria-hidden','true');
    return line;
  };
  // Beam consecutive attacks within this beat only. After a rest an
  // isolated note must carry its own flag(s).
  for (let i=0; i<entries.length;) {
    let end = i+1;
    if (entries[i].symbol !== '休') {
      while (end < entries.length && entries[end].symbol !== '休') end++;
    }
    const beamed = end > i+1;
    if (beamed) {
      const beam = span('beam',entries[i],entries[end-1]);
      if (flags === 2) beam.classList.add('is-double');
      // Secondary beams never cross a rest or point outside the surviving
      // group. A lone sixteenth beside an eighth keeps an inward hook.
      if (events) for (let j=i; j<end; j++) {
        const secondary = events[j].beam[1];
        if (!secondary) continue;
        if (secondary === 'begin' && j+1 < end) {
          span('beam',entries[j],entries[j+1]).classList.add('is-secondary');
        } else if (secondary !== 'end' || j === i) {
          const backward = secondary === 'backward hook' || j === end-1;
          const hook = span('beam',entries[j],entries[j]);
          hook.classList.add('is-secondary',backward ? 'is-backward' : 'is-forward');
          const neighbor = entries[backward ? j-1 : j+1];
          hook.style.width = 'min(.68em,' + Math.abs(neighbor.offset-entries[j].offset)*40 + '%)';
        }
      }
    }
    for (; i<end; i++) {
      const note = events?.[i];
      glyph(group,entries[i],beamed ? 0 : note?.beam.length ?? flags,note ? note.dot : compound && n === 1);
    }
  }
  if (tuplet) {
    const label = span('tuplet',entries[0],entries.at(-1));
    if (entries.some(e => e.symbol === '休')) label.classList.add('has-rest');
    if (entries.length < n) label.classList.add('is-cut');
    element(label,'span','number',String(n));
  }
}

function makeLane(parent) {
  const lane = element(parent,'div','lane');
  lane.setAttribute('role','group');
  const heading = element(lane,'div','heading');
  const label = element(heading,'strong','label');
  const pitch = element(heading,'strong','pitch');
  const tempo = element(heading,'span','tempo');
  const track = element(lane,'div','track');
  const content = element(track,'div','content');
  const guide = element(track,'span','guide');
  guide.setAttribute('aria-hidden','true');
  let shown, scored;

  function fill(bar, info, score) {
    content.replaceChildren();
    pitch.textContent = bar?.pitch ?? '';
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
    if (score) {
      const staff = element(content,'div','staff');
      staff.style.width = bar.fraction*100 + '%';
      if (bar.fraction < 1) staff.classList.add('is-cut');
    }
    bar.beats.forEach((part,beat) => {
      const {pattern,entries} = part;
      if (!entries.length) return;
      const group = element(content,'span','group');
      group.setAttribute('role','img');
      if (score) notation(group,part,info.meter === 6);
      const names = entries.map(({symbol,accent,offset}) => {
        const mark = position(element(group,'span','mark',symbol),offset);
        if (symbol === '休') mark.classList.add('is-rest');
        if (accent && !score) element(mark,'span','accent','>');
        return (accent ? 'アクセント ' : '') + (symbol === '休' ? '休符' : symbol);
      });
      const name = part.events ? rhythmName(part.events) : info.divisions[pattern.length-1];
      group.setAttribute('aria-label', (beat+1) + '拍目 ' + name + '、' + names.join('、'));
    });
  }

  return (bar, active, state, showGuide, score) => {
    if (shown !== bar || scored !== score) {
      fill(bar,state.info,score);
      shown = bar;
      scored = score;
    }
    if (lane.classList.contains('is-current') !== active) {
      lane.classList.toggle('is-current',active);
    }
    const title = !bar ? '次' : (active ? '現在' : '次') +
      (bar.kind === 'rest' ? '　ブレス' : '　第' + bar.number + '小節');
    if (label.textContent !== title) {
      label.textContent = title;
      lane.setAttribute('aria-label',title);
    }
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
  const number = element(heading,'strong','count');
  const status = element(heading,'strong','status');
  status.setAttribute('role','status');
  const lanes = [makeLane(root),makeLane(root)];
  const hint = element(root,'div','hint');
  host.replaceChildren(root);
  return (state, showGuide = true, score = false) => {
    const {info,phase,count,countBeats,current,next} = state;
    if (meter.textContent !== info.signature || root.classList.contains('is-score') !== score) {
      root.classList.toggle('is-score',score);
      meter.textContent = info.signature;
      hint.textContent = info.meter === 6
        ? '大きな2拍。1拍は付点四分音符（八分音符3つ）。' + (score ? '2・4は二連符・四連符。' : '')
        : '1拍は四分音符。';
      hint.textContent += '　休は休符、> はアクセント。';
    }
    const digit = count ? String((count-1) % info.meter + 1) : '';
    const bar = countBeats > info.meter ? ' ' + Math.ceil(count/info.meter) + '/2小節' : '';
    const message = {
      ready:'開始前', count:'予備拍' + bar + (state.countNote ? '\n' + state.countNote : ''),
      play:'演奏中', rest:'休息中', end:'練習終了'
    }[phase];
    root.classList.toggle('has-count',countBeats > 0);
    if (number.textContent !== digit) number.textContent = digit;
    if (root.dataset.phase !== phase) root.dataset.phase = phase;
    if (status.textContent !== message) status.textContent = message;
    lanes[0](current,true,state,showGuide,score);
    lanes[1](next,false,state,showGuide,score);
  };
}
