// Limited OMR: one straight staff, isolated filled heads with stems. No trained
// model. Coordinates remain in the displayed raster (including any rotation).
import {bottom} from './editor.mjs'

function threshold({width:w,height:h,data},adjust){
  // Local paper estimate from a coarse grid. Keep the original pixels intact.
  const dark=new Uint8Array(w*h),size=48,cols=Math.ceil(w/size)
  const paper=new Uint8Array(cols*Math.ceil(h/size))
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x,j=(y/size|0)*cols+(x/size|0)
    dark[i]=(data[i*4]+2*data[i*4+1]+data[i*4+2])>>2
    if(dark[i]>paper[j])paper[j]=dark[i]
  }
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x
    dark[i]=+(dark[i]<paper[(y/size|0)*cols+(x/size|0)]*adjust)
  }
  return dark
}
function staffLines(rows,width){
  const peaks=[]
  for(let y=0;y<rows.length;y++){
    if(rows[y]<width*.28)continue
    let peak=y
    while(rows[y+1]>=width*.24){
      y++
      if(rows[y]>rows[peak])peak=y
    }
    peaks.push(peak)
  }
  const staves=[]
  for(let i=0;i+4<peaks.length;i++){
    const top=peaks[i],space=(peaks[i+4]-top)/4
    if(space<6||space>80)continue
    if([1,2,3].every(k=>Math.abs(peaks[i+k]-top-k*space)<=Math.max(1.2,space*.13))){
      staves.push({top,space})
      i+=4
    }
  }
  return staves
}
export function detect(image,{left=0,right=100,contrast=72}={}){
  const {width:w,height:h}=image,ink=threshold(image,contrast/100)
  const start=Math.round(w*left/100),end=Math.round(w*right/100)
  if(end-start<80)return []
  // Integer end-to-end rise candidates, sampled columns. Validate the best
  // projection with an evenly spaced five-line test, not just a dark row.
  const stride=Math.ceil((end-start)/260)
  let best=0,slope=0,lines=[]
  const rise=Math.min(108,Math.round((end-start)*.055))
  const rows=new Uint16Array(h)
  for(let k=-rise;k<=rise;k++){
    rows.fill(0)
    for(let x=start;x<end;x+=stride){
      const dy=Math.round(k*(x-start)/(end-start))
      for(let y=Math.max(0,dy);y<Math.min(h,h+dy);y++)rows[y-dy]+=ink[y*w+x]
    }
    const found=staffLines(rows,(end-start)/stride)
    const score=found.reduce((s,{top,space})=>{
      for(let i=0;i<5;i++)s+=rows[Math.round(top+i*space)]**2
      return s
    },0)
    if(score>best){best=score;slope=k/(end-start);lines=found}
  }
  return lines.map(({top,space})=>{
    const yAt=(x,level)=>top+slope*(x-start)+space*(4-level/2)
    const hits=[],bars=[]
    function sample(x,y){
      x=Math.round(x)
      y=Math.round(y)
      return x>=start&&x<end&&y>=0&&y<h?ink[y*w+x]:0
    }
    // Search stem ends in both directions. Require ink on both sides of
    // the centre and paper above/below it, avoiding the five horizontal lines.
    function head(x,level,side){
      let fill=0,clear=0
      const y=yAt(x,level)
      for(const dx of [-.33,0,.33]){
        for(const dy of [-.24,0,.24])fill+=sample(x+dx*space,y+(dy-.28*dx)*space)
        for(const dy of [-.64,.64])clear+=1-sample(x+dx*space,y+dy*space)
      }
      if(fill<8||clear<3)return
      const stem=x+side*.56*space
      let length=0
      for(let j=2;j<=11;j++){
        const sy=y-side*j*space/4
        for(let a=-Math.ceil(.12*space);a<=Math.ceil(.12*space);a++){
          if(sample(stem+a,sy)){length++;break}
        }
      }
      if(length<9)return
      // Prefer centered heads over neighbouring positions on the same staff.
      let edge=0
      for(const dx of [-.48,.48])for(const dy of [-.12,.12])edge+=sample(x+dx*space,y+(dy-.28*dx)*space)
      hits.push({x,y,level,rank:2*fill+clear+length+edge})
    }
    for(let x=start+Math.ceil(space);x<end-space;x++){
      let bar=true
      for(let i=1;i<=15;i++)if(!sample(x,yAt(x,i/2))){bar=false;break}
      if(bar&&x-(bars.at(-1)??-Infinity)>space)bars.push(x)
      for(let level=-4;level<=12;level++){
        const y=yAt(x,level)
        if(!sample(x,y-.24*space)||!sample(x,y+.24*space))continue
        head(x,level,1)
        head(x,level,-1)
      }
    }
    const heads=[]
    for(const hit of hits.sort((a,b)=>b.rank-a.rank)){
      if(!heads.some(other=>Math.abs(other.x-hit.x)<space*1.2))heads.push(hit)
    }
    heads.sort((a,b)=>a.x-b.x)
    return {heads,bars,space,start,end,top,slope}
  })
}
export function toNotes(staff,clef,value=0){
  return staff.heads.map(({x,y,level},i)=>({
    d:bottom[clef]+level,acc:null,value,source:{x,y,r:staff.space},
    bar:staff.bars.some(b=>b<x-staff.space&&(!i||b>staff.heads[i-1].x+staff.space))
  }))
}
