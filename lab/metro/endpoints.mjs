// Coordinates belong to the dial, never to the moving arm. One turn per
// quarter, including in 6/8 where the intervening eighth crosses the centre.
export const signals=[
  {id:'E08',name:'固定・光輪',ms:130,alpha:.76,r:16,light:'#ffe396',dark:'#905000'},
  {id:'E09',name:'固定・輪郭',ms:100,alpha:.91,r:18,light:'#9ceaff',dark:'#00538b'},
  {id:'E10',name:'固定・塗り',ms:85, alpha:.64,r:15,light:'#88ffe0',dark:'#006051'},
  {id:'E11',name:'固定・拡径',ms:145,alpha:.86,r:20,light:'#ffcf80',dark:'#814100'},
  {id:'E12',name:'固定・軌端',ms:115,alpha:.95,r:0, light:'#a7e8ff',dark:'#00508e'},
  {id:'E13',name:'固定・複合',ms:125,alpha:.85,r:19,light:'#94ffe1',dark:'#006145'}
];
const byId=new Map(signals.map(s=>[s.id,s]));

export function endpoints(svg,design,point) {
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  // The light-background designs all use dark ink.
  const lightBackground=['P00','P02','P04','P05','P06','P08','P11'].includes(design.id);
  let current, lights=[], size=1;
  function resize(){
    // Cap even the outermost ring at 48 CSS px radius in presentation mode.
    size=Math.min(1,2/(svg.getScreenCTM()?.a||1));
    for(const light of lights){
      light.dots.setAttribute('transform','scale('+size+')');
      for(const path of light.arcs){
        path.setAttribute('stroke-dasharray',17*size+' 9999');
        path.setAttribute('stroke-width',path.dataset.width*size);
      }
    }
  }
  function build(signal) {
    for(const light of lights)light.group.remove();
    current=signal;
    lights=[];
    if(!signal)return;
    const {id,r}=signal;
    const ink=lightBackground?signal.dark:signal.light;
    const arc=id==='E12'||id==='E13';
    const ring=id==='E08'||id==='E09'||id==='E11'||id==='E13';
    const center=id==='E10'||id==='E13';
    lights=[0,1].map(side=>{
      const group=document.createElementNS(svg.namespaceURI,'g');
      group.setAttribute('data-fixed',side);
      group.setAttribute('aria-hidden','true');
      group.setAttribute('pointer-events','none');
      group.setAttribute('opacity','0');
      group.setAttribute('stroke',ink);
      group.setAttribute('fill','none');
      const track=Array.from({length:41},(_,i)=>point(side+(side?-1:1)*i/80)).join(' ');
      group.innerHTML=`
        ${arc?`<polyline points="${track}" stroke-linecap="round" data-width="8"/>
          <polyline data-downbeat points="${track}" stroke="${design.bg}" data-width="2.8"/>`:''}
        <g transform="translate(${point(side)})"><g data-dots>
          ${id==='E08'?`<circle r="15" stroke-width="15" opacity=".22"/>
            <circle r="15" stroke-width="9" opacity=".4"/>`:''}
          ${center?`<circle r="${id==='E13'?11:r}" fill="${ink}" stroke="none"/>`:''}
          ${ring?`<circle data-ring r="${r}" stroke-width="${id==='E09'?5:3.5}"/>`:''}
          ${id==='E12'?'':'<circle data-downbeat r="23" stroke-width="2"/>'}
        </g></g>`;
      svg.append(group);
      return {group,dots:group.querySelector('[data-dots]'),ring:group.querySelector('[data-ring]'),
        arcs:group.querySelectorAll('polyline'),extra:group.querySelectorAll('[data-downbeat]')};
    });
    resize();
  }
  let active;
  function draw(id,quarter,first,ms) {
    const signal=byId.get(id);
    if(signal!==current)build(signal);
    const light=signal&&ms>=0&&ms<signal.ms?lights[Math.floor(quarter+1e-8)%2]:null;
    if(active!==light){
      active?.group.setAttribute('opacity','0');
      active=light;
    }
    if(!light)return;
    const phase=ms/signal.ms;
    const rise=.32+.68*Math.sin(Math.min(1,ms/20)*Math.PI/2);
    const fall=.5+.5*Math.cos(Math.max(0,phase-.35)/.65*Math.PI);
    light.group.setAttribute('opacity',rise*fall*signal.alpha*(reduced.matches ? .6 : 1));
    for(const el of light.extra)el.setAttribute('opacity',first?'1':'0');
    if(id==='E11')light.ring.setAttribute('r',reduced.matches?17:10+10*Math.sin(phase*Math.PI/2));
  }
  return {draw,resize};
}
