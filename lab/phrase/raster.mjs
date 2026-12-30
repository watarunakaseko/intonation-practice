import {requireScore as need} from './score-file.mjs'

// Limit decoded raster size before asking the platform to decode.
function dimensions(buffer){
  const v=new DataView(buffer)
  if(v.getUint32(0)===0x89504e47&&v.getUint32(4)===0x0d0a1a0a&&v.getUint32(12)===0x49484452)
    return [v.getUint32(16),v.getUint32(20)]
  if(v.getUint16(0)===0xffd8){
    let p=2
    while(p+9<v.byteLength&&v.getUint8(p)===255){
      const tag=v.getUint8(p+1)
      if([192,193,194].includes(tag))return [v.getUint16(p+5),v.getUint16(p+7)]
      if(tag===218)break
      p+=2+v.getUint16(p+2)
    }
  }
  throw new Error('JPEG / PNG に変換するか、スクリーンショットを選んでください。')
}
function fit(w,h){
  return Math.min(2304/Math.max(w,h),Math.sqrt(3400000/(w*h)))
}
function paper(w,h){
  const c=document.createElement('canvas')
  c.width=Math.ceil(w)
  c.height=Math.ceil(h)
  const ctx=c.getContext('2d',{willReadFrequently:true})
  ctx.fillStyle='white'
  ctx.fillRect(0,0,c.width,c.height)
  return ctx
}
export async function openRaster(file,signal){
  need(file.size>=24&&file.size<=12*1024**2,'12 MiB以内の画像・PDFを選んでください。')
  const buffer=await file.arrayBuffer()
  signal.throwIfAborted()
  if(new DataView(buffer).getUint32(0)===0x25504446){
    const pdf=await import('../../materials/vendor/pdfjs/pdf.min.mjs')
    signal.throwIfAborted()
    pdf.GlobalWorkerOptions.workerSrc=new URL('../../materials/vendor/pdfjs/pdf.worker.min.mjs',import.meta.url).href
    const task=pdf.getDocument({data:new Uint8Array(buffer),enableXfa:false,
      useWasm:false,useWorkerFetch:false,maxImageSize:18000000,stopAtErrors:true})
    signal.addEventListener('abort',()=>task.destroy().catch(()=>{}),{once:true})
    const doc=await task.promise
    need(doc.numPages<=80,'80ページ以内に分けてください。')
    return {count:doc.numPages,async draw(n){
      const page=await doc.getPage(n)
      try{
        const {width,height}=page.getViewport({scale:1})
        need(width>0&&height>0&&Number.isFinite(width+height))
        const viewport=page.getViewport({scale:fit(width,height)})
        const ctx=paper(viewport.width,viewport.height)
        await page.render({canvasContext:ctx,viewport,annotationMode:pdf.AnnotationMode.DISABLE}).promise
        return ctx.canvas
      }finally{page.cleanup()}
    }}
  }
  const [w,h]=dimensions(buffer)
  need(w*h<=18000000&&Math.min(w,h)>48,'画像は1800万画素以内で、五線が読める大きさに切り抜いてください。')
  const bitmap=await createImageBitmap(file)
  try{
    const scale=Math.min(1,fit(bitmap.width,bitmap.height))
    const ctx=paper(bitmap.width*scale,bitmap.height*scale)
    ctx.drawImage(bitmap,0,0,ctx.canvas.width,ctx.canvas.height)
    return {count:1,draw:async()=>ctx.canvas}
  }finally{bitmap.close()}
}
export function rotate(canvas,degrees){
  if(!degrees)return canvas
  const a=degrees*Math.PI/180,c=Math.abs(Math.cos(a)),s=Math.abs(Math.sin(a))
  const w=c*canvas.width+s*canvas.height,h=c*canvas.height+s*canvas.width
  const scale=Math.min(1,fit(w,h)),ctx=paper(w*scale,h*scale)
  ctx.translate(ctx.canvas.width/2,ctx.canvas.height/2)
  ctx.rotate(a)
  ctx.scale(scale,scale)
  ctx.drawImage(canvas,-canvas.width/2,-canvas.height/2)
  return ctx.canvas
}
