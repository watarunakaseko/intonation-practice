import {signals,endpoints} from './endpoints.mjs';
const grid=globalThis.UTMetronome;

// id, name, angle, thickness, rod, tip, weight, size, travel, marks,
// background, ink, accent, trajectory, motion
const styles=[
  ['P00','現行',56,7,'標準','丸','固定',26,0,0,'#fff','#143459','#0049d5'],
  ['P01','真鍮',46,5,'剣','菱','台形',37,92,20,'#112944','#fff1cd','#ffca69'],
  ['P02','木枠',35,6,'二本','角','横長',44,85,16,'#fff5e5','#512c22','#a03c12'],
  ['P03','遠距離・太針',62,17,'直','丸','丸',39,78,4,'#091a30','#ffffff','#62e9d3'],
  ['P04','大矢印',53,13,'剣','矢','菱',42,84,0,'#fff','#102138','#b51e40'],
  ['P05','最小・一点',40,2,'直','丸','丸',23,98,0,'#f4f8ff','#264a74','#0049d5'],
  ['P06','白黒・目盛',60,9,'二本','角','角',30,88,24,'#fff','#121212','#232323'],
  ['P07','水平レール',48,6,'直','角','横長',42,76,8,'#0f3843','#e0fffc','#ffc15e','水平'],
  ['P08','浅いカーブ',50,7,'剣','菱','台形',35,95,12,'#e9f5ff','#11376a','#006b5b','浅い'],
  ['P09','広角・夜間',70,9,'直','丸','角',30,92,6,'#101427','#cad5ff','#ffa28c','円','ゆったり'],
  ['P10','小振幅・白針',27,10,'剣','矢','横長',46,76,10,'#283361','#fff','#ffe98b','円','等速寄り'],
  ['P11','細分ガイド',57,4,'二本','菱','丸',32,94,0,'#f4fff9','#174335','#0757bd','円','等速寄り'],
  ['P12','大おもり',44,7,'直','角','台形',54,73,14,'#302139','#fff','#fbb3fc','円','ゆったり']
];
export const designs=styles.map(([id,name,angle,width,rod,tip,weight,size,travel,ticks,bg,ink,accent,path,motion])=>
  ({id,name,angle,width,rod,tip,weight,size,travel,ticks,bg,ink,accent,path,motion}));
export const emphasis=[
  ['E00','標準'],['E01','先端'],['E02','左右の端点'],['E03','針全体'],
  ['E04','軌道'],['E05','大型ランプ'],['E06','拍番号'],['E07','複合']
].map(([id,name])=>({id,name})).concat(signals);

function pose(d,q){
  const cosine=grid.angle(q)/56;
  let u=cosine;
  if(d.motion==='等速寄り')u=.45*u+.55*(2*Math.acos(-u)/Math.PI-1);
  if(d.motion==='ゆったり')u*=1.32-.32*u*u;
  const a=d.angle*u, rad=a*Math.PI/180;
  const scale=d.path==='水平' ? .74/Math.cos(rad) : d.path==='浅い' ? .9+.1/Math.cos(rad) : 1;
  return {x:180+155*Math.sin(rad)*scale,y:173-155*Math.cos(rad)*scale,a,scale};
}

const shape={
  丸:'<circle r="12"/>',角:'<rect x="-10" y="-10" width="20" height="20" rx="2"/>',
  菱:'<path d="M0 -14L12 0 0 14 -12 0Z"/>',矢:'<path d="M0 -14L16 13 0 7 -16 13Z"/>'
};
const weights={
  台形:'<path d="M-14 -12H14L20 12H-20Z"/>',丸:'<circle r="18"/>',
  角:'<rect x="-18" y="-18" width="36" height="36" rx="3"/>',
  横長:'<rect x="-20" y="-10" width="40" height="20" rx="5"/>',
  菱:'<path d="M0 -17L22 0 0 17 -22 0Z"/>'
};

export function weightFraction(bpm){return Math.log(bpm/40)/Math.log(6)}
export function weightBpm(fraction){return Math.round(40*6**Math.min(1,Math.max(0,fraction)))}

export function pendulum(svg,settings,setBpm){
  const d=designs.find(x=>x.id===settings.design);
  const fixed=d.id==='P00', w=d.width;
  const point=q=>{const p=pose(d,q);return p.x+' '+p.y};
  svg.parentNode.style.background=d.bg;
  const track=Array.from({length:81},(_,i)=>point(i/80)).join(' ');
  const ticks=Array.from({length:d.ticks+1},(_,i)=>{
    if(!d.ticks)return '';
    const {x,y,a}=pose(d,Math.acos(1-2*i/d.ticks)/Math.PI);
    return `<path transform="translate(${x} ${y}) rotate(${a})" d="M0 -9v${i%4?5:12}"/>`;
  }).join('');
  const rod={
    標準:'<path d="M-4 1l1-150h6l1 150z"/>',
    剣:`<path d="M${-w} 0L0 -155 ${w} 0Z"/>`,
    二本:`<path fill="none" stroke="${d.ink}" stroke-width="${w/2}" d="M-4 0V-155M4 0V-155"/>`,
    直:`<path d="M${-w/2} 0v-155h${w}v155z"/>`
  }[d.rod];
  svg.innerHTML=`<g fill="none" stroke="${fixed?'#93acc7':d.ink}">
    <polyline data-track points="${track}" opacity="${fixed?1:.48}" stroke-width="${fixed?3:2}"/>
    <g stroke-width="1.6">${ticks}</g>
    ${[0,1].map(q=>`<g transform="translate(${point(q)}) rotate(${pose(d,q).a})">
      <path d="M0 -13v25" stroke="${fixed?'#466787':d.ink}" stroke-width="8"/>
      <circle data-edge r="15" stroke-width="4" opacity="0"/></g>`).join('')}
    </g><g data-marks fill="${fixed?'#416487':d.accent}" stroke="${d.bg}" stroke-width="1.5"/>
    <path fill="${fixed?'#416487':d.ink}" d="M136 179l10-9h68l10 9z"/>
    <g data-arm fill="${d.ink}">
      <path data-glow d="M0 0V-155" stroke="${d.accent}" opacity="0"/>
      <g data-rod>${rod}</g>
      <g transform="translate(0 -155)" fill="${d.accent}" stroke="${d.bg}" stroke-width="2">
        ${fixed?'<circle r="8"/>':shape[d.tip]}
        <circle data-tip r="16" stroke="${d.ink}" fill="none" stroke-width="3" opacity="0"/>
      </g>
      <g data-weight fill="${d.accent}" stroke="${d.bg}" stroke-width="2">
        ${fixed?'<rect x="-13" y="-18" width="26" height="36" rx="5"/>':weights[d.weight]}
        <path d="M-8 -5h16m-16 6h16m-16 6h16" fill="none"/>
        ${fixed?'':'<circle r="27" fill="transparent" stroke="none" pointer-events="all"/>'}
      </g>
    </g><circle cx="180" cy="173" r="10" fill="${d.ink}"/><circle cx="180" cy="173" r="4" fill="${d.bg}"/>`;
  const part=name=>svg.querySelector('[data-'+name+']');
  const arm=part('arm'),weight=part('weight'),tip=part('tip'),trackLine=part('track');
  const edges=svg.querySelectorAll('[data-edge]'),needle=part('glow');
  function marks(){
    part('marks').innerHTML=grid.marks(settings.mix).map(t=>
      `<circle transform="translate(${point(t/12)})" r="${d.id==='P11'?8:4.5}"/>`).join('');
  }
  marks();
  if(!fixed){
    for(const [key,value] of Object.entries({tabindex:0,role:'slider','aria-label':'おもりでテンポを調整',
      'aria-valuemin':40,'aria-valuemax':240,'aria-orientation':'vertical'}))weight.setAttribute(key,value);
    let drag;
    weight.onpointerdown=e=>{
      if(!e.isPrimary||e.button!==0)return;
      weight.setPointerCapture(e.pointerId);
      drag={y:e.clientY,from:weightFraction(settings.bpm),span:d.travel*svg.getScreenCTM().a};
    };
    weight.onpointermove=e=>{
      if(drag&&weight.hasPointerCapture(e.pointerId))setBpm(weightBpm(drag.from+(e.clientY-drag.y)/drag.span));
    };
    weight.onlostpointercapture=()=>{drag=null};
    weight.onkeydown=e=>{
      const n={ArrowDown:1,ArrowRight:1,ArrowUp:-1,ArrowLeft:-1,Home:-200,End:200}[e.key];
      if(n){e.preventDefault();setBpm(settings.bpm+n)}
    };
  }
  const lights=endpoints(svg,d,point);
  let lastBpm,lastCue;
  function draw(q,pulse,first,turnMs){
    lights.draw(settings.emphasis,q,first,turnMs);
    const {a,scale}=pose(d,q);
    arm.setAttribute('transform',`translate(180 173) rotate(${a}) scale(1 ${scale})`);
    if(lastBpm!==settings.bpm){
      lastBpm=settings.bpm;
      const y=fixed?-105:-127+d.travel*weightFraction(lastBpm);
      weight.setAttribute('transform',`translate(0 ${y}) scale(${fixed?1:d.size/40})`);
      if(!fixed)weight.setAttribute('aria-valuenow',lastBpm);
    }
    const e=settings.emphasis, edge=Math.cos(Math.PI*q)>0?0:1;
    const cue=[e,pulse,first,edge].join();
    if(cue===lastCue)return;
    lastCue=cue;
    tip.setAttribute('opacity',pulse&&(e==='E01'||e==='E07')?1:0);
    tip.setAttribute('stroke-width',first?6:3);
    edges.forEach((el,i)=>el.setAttribute('opacity',pulse&&e==='E02'&&(i===edge||Math.abs(Math.cos(Math.PI*q))<.2)?1:0));
    needle.setAttribute('opacity',pulse&&e==='E03'?1:0);
    needle.setAttribute('stroke-width',Math.max(w+6,12)+(first?7:2));
    const lit=pulse&&(e==='E04'||e==='E07');
    trackLine.setAttribute('stroke-width',lit?(first?8:5):(fixed?3:2));
    trackLine.setAttribute('opacity',lit||fixed?1:.48);
  }
  return {draw,marks,resize:lights.resize};
}
