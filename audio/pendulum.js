// Shared transport display. This module has no clock or audio source of its own.
(() => {
  const span=46;
  const angle=q=>UTMetronome.angle(q)*span/56;
  const fraction=bpm=>Math.log(bpm/40)/Math.log(6);
  const bpmAt=f=>Math.round(40*6**Math.max(0,Math.min(1,f)));
  const motion=matchMedia('(prefers-reduced-motion: reduce)');

  window.UTPendulum=function(host,changeTempo){
    // Keep all fixed marks in dial coordinates. Only the needle and brass
    // weight rotate together. The centre of the blue tip is 155 from the pivot.
    const ticks=Array.from({length:21},(_,i)=>
      `<path transform="rotate(${span*(i/10-1)} 180 173)" d="M180 8v${i%5?5:9}"/>`).join('');
    const ends=[-span,span].map(a=>{
      const rad=a*Math.PI/180;
      return [180+155*Math.sin(rad),173-155*Math.cos(rad)];
    });
    host.innerHTML=`<svg class="metro-arc" viewBox="36 0 288 184" ${changeTempo?'':'aria-hidden="true"'}>
      <g fill="none" stroke="#849db7" stroke-width="2">
        <path d="M${ends[0]} A155 155 0 0 1 ${ends[1]}"/>
        ${ticks}
      </g>
      <g data-marks></g>
      ${ends.map(([x,y],side)=>`<g transform="translate(${x} ${y})" data-end="${side}">
        <g data-rings stroke="#2464be" fill="none">
          <circle r="22" stroke-width="1.5" stroke-opacity=".32" fill="#eef4fb"/>
          <circle r="17" stroke-width="2.5" opacity=".63"/>
          <g data-light opacity="0" stroke="#004ab9" stroke-width="5">
            <circle r="17" fill="#88cdff" fill-opacity=".65"/>
            <circle r="23" stroke-width="2.5" data-first/>
          </g>
        </g>
      </g>`).join('')}
      <path d="M137 180l10-10h66l10 10z" fill="#496781"/>
      <g data-arm>
        <path d="M174 174L180 18 186 174Z" fill="#102d51"/>
        <circle cx="180" cy="18" r="8.5" fill="#075ed9" stroke="#fff" stroke-width="2"/>
        <g data-weight>
          <rect data-hit fill="transparent" x="-24" y="-22" width="48" height="44"/>
          <path d="M-15-13H15L21 13H-21Z" stroke="#533916" stroke-width="2" fill="#ffca69"/>
          <path d="M-9-6H9M-11 0H11M-12 6H12" stroke="#553a10" stroke-width="2.5" stroke-linecap="round"/>
        </g>
      </g>
      <circle cx="180" cy="173" r="10" fill="#143459"/><circle cx="180" cy="173" r="4" fill="#fff"/>
    </svg>`;
    const get=selector=>host.querySelector(selector);
    const svg=get('svg'), rod=get('[data-arm]'), weight=get('[data-weight]');
    const lights=[...svg.querySelectorAll('[data-light]')];
    const rings=svg.querySelectorAll('[data-rings]');
    const hit=get('[data-hit]');
    let bpm,drag,enabled,active;
    function resize(){
      const scale=svg.getScreenCTM()?.a;
      if(!scale)return;
      // Keep a small local cue even on a projector. The touch target can
      // extend beyond the handle, without enlarging the visible weight.
      for(const ring of rings)ring.setAttribute('transform','scale('+Math.min(1,1.8/scale)+')');
      const radius=Math.max(22,22/scale);
      for(const key of ['x','y'])hit.setAttribute(key,-radius);
      for(const key of ['width','height'])hit.setAttribute(key,radius*2);
    }
    if(window.ResizeObserver)new ResizeObserver(resize).observe(svg);
    else window.addEventListener('resize',resize);
    function cancel(){
      const id=drag?.id;
      drag=null;
      if(id!==undefined&&weight.hasPointerCapture(id))weight.releasePointerCapture(id);
    }
    if(changeTempo){
      weight.setAttribute('role','slider');
      weight.setAttribute('aria-label','テンポのおもり。上で遅く、下で速く');
      weight.setAttribute('aria-orientation','vertical');
      weight.setAttribute('aria-valuemin',40);
      weight.setAttribute('aria-valuemax',240);
      weight.onpointerdown=e=>{
        if(!enabled||drag||!e.isPrimary||e.button!==0)return;
        const scale=svg.getScreenCTM()?.a;
        if(!scale)return;
        e.preventDefault();
        weight.setPointerCapture(e.pointerId);
        drag={id:e.pointerId,y:e.clientY,f:fraction(bpm),travel:Math.max(90,scale*86)};
      };
      weight.onpointermove=e=>{
        if(drag?.id!==e.pointerId)return;
        const next=bpmAt(drag.f+(e.clientY-drag.y)/drag.travel);
        if(next!==bpm)changeTempo(next);
      };
      weight.onpointerup=weight.onpointercancel=weight.onlostpointercapture=e=>{
        if(drag?.id===e.pointerId)cancel();
      };
      weight.onkeydown=e=>{
        if(!enabled)return;
        const value={ArrowUp:bpm-1,ArrowDown:bpm+1,ArrowLeft:bpm-1,ArrowRight:bpm+1,
          PageUp:bpm-10,PageDown:bpm+10,Home:40,End:240}[e.key];
        if(typeof value==='number'){e.preventDefault();e.stopPropagation();changeTempo(value)}
      };
    }
    function setTempo(value,editable){
      if(bpm!==value){
        bpm=value;
        weight.setAttribute('transform','translate(180 '+(57+86*fraction(bpm))+')');
        if(changeTempo){
          weight.setAttribute('aria-valuenow',bpm);
          weight.setAttribute('aria-valuetext',bpm+' BPM');
        }
      }
      if(!changeTempo||enabled===editable)return;
      enabled=editable;
      if(!enabled)cancel();
      weight.setAttribute('tabindex',enabled?'0':'-1');
      weight.setAttribute('aria-disabled',String(!enabled));
    }
    function draw(position,ms){
      const q=position?.quarter;
      rod.setAttribute('transform','rotate('+(position?angle(q):0)+' 180 173)');
      const light=position&&ms>=0&&ms<110?lights[Math.floor(q+1e-8)&1]:null;
      if(active!==light){
        active?.setAttribute('opacity','0');
        active=light;
      }
      if(!light)return;
      const rise=.32+.68*Math.sin(Math.min(1,ms/20)*Math.PI/2);
      const fall=.5+.5*Math.cos(Math.max(0,ms-35)/75*Math.PI);
      light.setAttribute('opacity',rise*fall*(motion.matches ? .48 : .94));
      light.querySelector('[data-first]').setAttribute('opacity',position.beat===0?'1':'0');
    }
    function mark(mix){
      get('[data-marks]').innerHTML=UTMetronome.marks(mix).map(tick=>
        `<circle transform="rotate(${angle(tick/12)} 180 173)" cx="180" cy="18" r="4.5" fill="#416487"/>`).join('');
    }
    return {host,draw,setTempo,mark,cancel,resize};
  };
})();
