import {meters} from './sight-score.mjs';

export function drawScore(host,score,makeSvg,clef,review,inspect){
  const byEvent=new Map(review?.map(item=>[item.event.event.id,item])??[]);
  host.replaceChildren();
  const ink='#192737', dark='#234d83', error='#a03229';
  const {pulse,beats,unit}=meters[score.settings.meter];
  return score.bars.map((bar,index)=>{
    const width=Math.max(350,114+bar.length*37), left=92, right=width-9;
    const svg=makeSvg('svg',{viewBox:'0 23 '+width+' 145',class:'sight-bar',role:'group','aria-label':(1+index)+'小節目'});
    const add=(parent,tag,attrs,text)=>{const node=makeSvg(tag,attrs,text);parent.append(node);return node};
    add(svg,'rect',{x:0,y:23,width,height:145,rx:6,fill:'#fff'});
    for(let i=0;i<5;i++)add(svg,'line',{x1:6,x2:right,y1:56+i*10,y2:56+i*10,stroke:ink,'stroke-width':.8});
    clef(svg,8);
    const {key}=score.settings, positions=key<0?[76,61,81]:[56,71,51];
    for(let i=0;i<Math.abs(key);i++)add(svg,'text',{x:39+9*i,y:positions[i]+5,'font-size':17,fill:ink},key<0?'♭':'♯');
    add(svg,'text',{x:78,y:73,'text-anchor':'middle','font-size':16,'font-weight':700,fill:ink},unit===8?6:beats);
    add(svg,'text',{x:78,y:94,'text-anchor':'middle','font-size':16,'font-weight':700,fill:ink},unit);
    add(svg,'text',{x:10,y:45,'font-size':11,fill:ink},String(index+1));
    add(svg,'line',{x1:right,x2:right,y1:56,y2:96,stroke:ink,'stroke-width':index===score.bars.length-1?3:1});
    if(index===score.bars.length-1)add(svg,'line',{x1:right-5,x2:right-5,y1:56,y2:96,stroke:ink});
    const placed=bar.map((note,i)=>({note,x:left+18+i*(right-left-31)/bar.length,y:note.rest?76:96-(note.y-30)*5}));
    for(let i=0;i<placed.length;i++){
      const current=placed[i], n=current.note;
      if(n.duration!==1||n.rest||n.at%pulse!==0)continue;
      const group=placed.slice(i,i+pulse);
      if(group.length!==pulse||group.some(p=>p.note.duration!==1||p.note.rest))continue;
      const up=group.reduce((sum,p)=>sum+p.y,0)/pulse>=76;
      const beam=(up?Math.min(...group.map(p=>p.y))-27:Math.max(...group.map(p=>p.y))+27);
      for(const p of group){p.beam=beam;p.up=up}
      const dx=up?5:-5;
      add(svg,'line',{x1:group[0].x+dx,x2:group.at(-1).x+dx,y1:beam,y2:beam,stroke:ink,'stroke-width':3.6});
    }
    for(const [i,p] of placed.entries()){
      const {note:n,x,y}=p, up=p.up??y>=76, item=byEvent.get(n.attack.event.id);
      const label=(index+1)+'小節 '+(i+1)+(n.rest?'番目の休符':'番目の音符');
      const g=add(svg,'g',{'data-note':n.id,role:item?'button':'img',...(item?{tabindex:0}:{}),'aria-label':label});
      if(item){
        add(g,'rect',{x:x-15,y:31,width:30,height:135,rx:4,class:'sight-hit'});
        g.addEventListener('click',()=>inspect(item,g));
        g.addEventListener('keydown',event=>{if(['Enter',' '].includes(event.key)){event.preventDefault();inspect(item,g)}});
      }
      if(n.rest){
        const d=n.duration===1
          ? `M${x-3} 69 q-4 -5 0 -7 q5 0 4 6 q4 -1 7 -4 l-10 26`
          : `M${x-2} 59 l8 13 l-10 7 q12 10 4 13 q-6 -4 -5 3`;
        add(g,'path',{d,fill:'none',stroke:ink,'stroke-width':2.4,'stroke-linecap':'round','stroke-linejoin':'round'});
      }else{
        for(let yy=106;yy<=y;yy+=10)add(g,'line',{x1:x-10,x2:x+10,y1:yy,y2:yy,stroke:ink});
        for(let yy=46;yy>=y;yy-=10)add(g,'line',{x1:x-10,x2:x+10,y1:yy,y2:yy,stroke:ink});
        if(n.accidental!==null)add(g,'text',{x:x-15,y:y+5,'text-anchor':'middle','font-size':16,fill:ink},['♭','♮','♯'][n.accidental+1]);
        const hollow=[4,6,8].includes(n.duration);
        add(g,'ellipse',{cx:x,cy:y,rx:n.duration===8?7.3:5.8,ry:4.1,transform:`rotate(-15 ${x} ${y})`,fill:hollow?'white':ink,stroke:ink,'stroke-width':1.4});
        const stemX=x+(up?5:-5), stemY=p.beam??y+(up?-28:28);
        if(n.duration!==8)add(g,'line',{x1:stemX,x2:stemX,y1:y,y2:stemY,stroke:ink,'stroke-width':1.45});
        if(p.beam===undefined&&n.duration===1){
          const direction=up?1:-1;
          add(g,'path',{d:`M${stemX} ${stemY} q8 ${direction*6} 8 ${direction*15} q1 ${-direction*7} -8 ${-direction*10}Z`,fill:ink});
        }
        if(n.duration===3||n.duration===6)add(g,'circle',{cx:x+11,cy:y-(y%10===6?4:0),r:1.7,fill:ink});
        if(n.tie&&i>0){
          const predecessor=placed[i-1], dy=(predecessor.up??predecessor.y>=76)?1:-1, y0=y+dy*8;
          add(g,'path',{d:`M${predecessor.x+3} ${y0} Q${(predecessor.x+x)/2} ${y0+dy*13} ${x-3} ${y0}`,fill:'none',stroke:ink,'stroke-width':1.35});
        }
      }
      if(item){
        const status=n.rest?{quiet:'✔',sound:'×',unknown:'?'}[item.status]:{correct:'✔',near:'△',different:'×',unknown:'?'}[item.pitch];
        const rhythm=n.rest?status:item.onsetFlag==='different'||item.lengthFlag==='different'?'×':
           item.onsetFlag==='unknown'||item.lengthFlag==='unknown'?'?':'✔';
        const symbol=n.rest?status:status+' '+rhythm;
        add(g,'text',{x,y:159,'text-anchor':'middle',fill:symbol.includes('×')?error:dark,'font-size':14,'font-weight':700},symbol);
        g.setAttribute('aria-label',label+(n.rest?' 休符 '+status:' 音高 '+status+' リズム '+rhythm));
      }
    }
    const cursor=add(svg,'line',{x1:left,x2:left,y1:43,y2:148,stroke:'#1450b3','stroke-opacity':.7,'stroke-width':2.4,visibility:'hidden','pointer-events':'none'});
    host.append(svg);
    return {svg,cursor,points:[...placed.map(p=>[p.note.at,p.x]),[score.length,right-3]]};
  });
}

export function locateCursor(layouts,index,time,show){
  layouts.forEach(({cursor,points},i)=>{
    cursor.setAttribute('visibility',i===index&&show?'visible':'hidden');
    if(i!==index||!show)return;
    const end=points.findIndex(p=>p[0]>time);
    const [a,x]=points[Math.max(0,end-1)], [b,y]=points[end<0?0:end];
    const position=end<0?points.at(-1)[1]:x+(y-x)*(time-a)/(b-a);
    cursor.setAttribute('x1',position);cursor.setAttribute('x2',position);
  });
}
