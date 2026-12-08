/* Result sheet rasterization and an A4 PDF wrapper. No external fonts or services. */
(() => {
 'use strict';
 const W=794, H=1123, SCALE=2, M=50, WIDTH=W-2*M, FONT='system-ui, "Hiragino Sans", "Noto Sans CJK JP", sans-serif';
 const text = new TextEncoder();
 const image = async source => {
  if (source instanceof HTMLCanvasElement) return source;
  const node = new Image();
  if (source.sprite) {
   node.src = new URL('staff/'+source.sprite+'.png',location.href).href;
   await node.decode();
   const w=node.naturalWidth/12,h=node.naturalHeight/15,index=source.row*6+source.col;
   const crop=document.createElement('canvas');
   crop.width=w;crop.height=h;
   crop.getContext('2d').drawImage(node,(index%12)*w,Math.floor(index/12)*h,w,h,0,0,w,h);
   return crop;
  }
  node.src = source instanceof SVGElement
   ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(source))
   : source.currentSrc || source.src;
  await node.decode();
  return node;
 };
 function words(ctx,value,width) {
  const lines=[];
  for(const paragraph of String(value ?? '').split('\n')) {
   let line='';
   for(const char of paragraph) {
    if(line && ctx.measureText(line+char).width>width){lines.push(line);line=char;}
    else line+=char;
   }
   lines.push(line);
  }
  return lines;
 }
 const font = (ctx, size, bold=false) => {ctx.font=(bold?'700 ':'400 ')+size+'px '+FONT;};
 function newPage() {
  const canvas=document.createElement('canvas');
  canvas.width=W*SCALE;canvas.height=H*SCALE;
  const ctx=canvas.getContext('2d');
  ctx.scale(SCALE,SCALE);
  ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H);
  ctx.textBaseline='top';
  return {canvas,ctx};
 }
 async function render(result, format) {
  await document.fonts?.ready;
  const pages=[];
  let canvas,ctx,y;
  const type=format==='pdf'?'image/jpeg':'image/png';
  function finish() {
   if(!canvas)return;
   ctx.fillStyle='#425772';font(ctx,13);
   ctx.fillText('練習の振り返り・提出用',M,H-41);
   ctx.textAlign='right';ctx.fillText((pages.length+1)+'ページ',W-M,H-41);
   const bytes=Uint8Array.from(atob(canvas.toDataURL(type,.96).split(',')[1]),c=>c.charCodeAt(0));
   pages.push(bytes);
   canvas.width=0;
  }
  function next() {
   finish();
   ({canvas,ctx}=newPage());
   ctx.fillStyle='#153a62';ctx.fillRect(0,0,W,12);
   font(ctx,19,true);ctx.fillText('ULTRA TUNE',M,37);
   font(ctx,14);ctx.fillText('Ver.'+result.version,W-M-92,40);
   y=76;
   font(ctx,31,true);ctx.fillText(result.title,M,y,WIDTH);y+=46;
  }
  function line(content,{size=17,bold=false,indent=0}={}) {
   font(ctx,size,bold);
   for(const value of words(ctx,content,WIDTH-indent)) {
    if(y+size+8>H-58){next();font(ctx,size,bold);}
    ctx.fillStyle='#172b40';ctx.fillText(value,M+indent,y);
    y+=size+8;
   }
  }
  async function art(source) {
   let graphic;
   try { graphic=await image(source); } catch { line('図を表示できませんでした。'); return; }
   const gw=graphic.naturalWidth||graphic.width, gh=graphic.naturalHeight||graphic.height;
   if(!gw||!gh)return;
   let width=Math.min(source.sprite?123:WIDTH,WIDTH,290*gw/gh);
   if(source.sprite){
    // Trim the sprite cell's blank top and bottom so several answers fit on one page.
    const top=Math.floor(gh*.2), trim=gh-2*top;
    const height=width*trim/gw;
    if(y+height+12>H-58)next();
    ctx.drawImage(graphic,0,top,gw,trim,M,y,width,height);y+=height+10;
   }else{
    const height=width*gh/gw;
    if(y+height+12>H-58)next();
    ctx.drawImage(graphic,M,y,width,height);y+=height+10;
   }
  }
  next();
  line('練習日時　'+new Date(result.at).toLocaleString('ja-JP'));
  if(result.task) {
   line('課題　'+[result.task.title,result.task.id].filter(Boolean).join(' ／ '));
   line('指定条件　'+result.task.specified);
  }
  if(result.conditions)line((result.task?'実際の練習条件　':'練習条件　')+result.conditions);
  for(const summary of result.summary||[])line(summary,{size:19,bold:true});
  for(const block of result.items||[]) {
   const intro=block.title?33:0;
   const minimum=block.art?.length?140:48;
   if(y+intro+minimum>H-58)next();
   y+=8;
   if(block.title)line(block.title,{size:20,bold:true});
   for(const source of block.art||[])await art(source);
   for(const content of block.lines||[])line(content);
  }
  finish();
  return pages;
 }
 function pdf(pages) {
  const chunks=[], offsets=[0];
  let length=0;
  function add(data){const bytes=typeof data==='string'?text.encode(data):data;chunks.push(bytes);length+=bytes.length;}
  function object(id,data,stream) {
   offsets[id]=length;add(id+' 0 obj\n'+data);
   if(stream){add('\nstream\n');add(stream);add('\nendstream');}
   add('\nendobj\n');
  }
  const wide=595.28, tall=841.89, count=pages.length;
  add('%PDF-1.4\n');
  object(1,'<< /Type /Catalog /Pages 2 0 R >>');
  object(2,'<< /Type /Pages /Count '+count+' /Kids ['+pages.map((_,i)=>(3+i*3)+' 0 R').join(' ')+'] >>');
  for(const [i,jpg] of pages.entries()) {
   const id=3+i*3;
   object(id,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+wide+' '+tall+'] /Resources << /XObject << /Sheet '+(id+1)+' 0 R >> >> /Contents '+(id+2)+' 0 R >>');
   object(id+1,'<< /Type /XObject /Subtype /Image /Width '+(W*SCALE)+' /Height '+(H*SCALE)+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpg.length+' >>',jpg);
   const ops=text.encode('q '+wide+' 0 0 '+tall+' 0 0 cm /Sheet Do Q');
   object(id+2,'<< /Length '+ops.length+' >>',ops);
  }
  const index=length;
  add('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
  for(const offset of offsets.slice(1))add(String(offset).padStart(10,'0')+' 00000 n \n');
  add('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+index+'\n%%EOF\n');
  return new Blob(chunks,{type:'application/pdf'});
 }
 async function make(result,format) {
  const pages=await render(result,format);
  const base='ULTRA_TUNE_'+result.title+'_'+new Date(result.at).toISOString().slice(0,19).replace(/[:T]/g,'-');
  if(format==='pdf')return [new File([pdf(pages)],base+'.pdf',{type:'application/pdf'})];
  return pages.map((page,i)=>new File([page],base+(pages.length>1?'_'+(i+1):'')+'.png',{type:'image/png'}));
 }
 window.UTLearningResults={make};
})();
