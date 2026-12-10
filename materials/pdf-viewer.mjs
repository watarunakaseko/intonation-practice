import {AnnotationType, getDocument, GlobalWorkerOptions} from './vendor/pdfjs/pdf.min.mjs';

const assets = new URL('./vendor/pdfjs/', import.meta.url);
GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', assets).href;

export function createPdfViewer({viewport, url, pages, labelPage, selectPage, changeZoom, setInteracting, status,
  allowLink, verifyDocument, onPage, onTap, widthLimit=()=>880}) {
  let documentRequest, renderTask, generation=0, requestedPage, displayedPage;
  let zoom=1, fitHeight=false, width=0, height=0, frame, deferredPage;
  const fullPage=[0,0,1,1];
  let region=fullPage, shownRegion=fullPage, verification;
  const pointers=new Map();
  let gesture, swallowClick=false;
  let pendingTap, tapTimer;
  const doubleTapDelay=320;
  const distance=(first,second)=>Math.hypot(first.x-second.x,first.y-second.y);

  function clearTap() {
    clearTimeout(tapTimer);
    pendingTap=null;
  }

  function openDocument() {
    documentRequest ??= getDocument({
      url, cMapUrl:new URL('cmaps/',assets).href, cMapPacked:true,
      standardFontDataUrl:new URL('standard_fonts/',assets).href,
      useSystemFonts:true, useWasm:false, enableXfa:false, isEvalSupported:false
    });
    return documentRequest.promise;
  }

  async function addLinks(stage, doc, page, view, [left,top,right,bottom]) {
    const links=await page.getAnnotations({intent:'display'});
    for (const {annotationType, rect, dest, url} of links) {
      if (annotationType!==AnnotationType.LINK || (!dest && (!url || !allowLink(url)))) continue;
      const [x1,y1]=view.convertToViewportPoint(rect[0],rect[1]);
      const [x2,y2]=view.convertToViewportPoint(rect[2],rect[3]);
      const link=document.createElement('a');
      const x0=Math.max(left,Math.min(x1,x2)/view.width), xEnd=Math.min(right,Math.max(x1,x2)/view.width);
      const y0=Math.max(top,Math.min(y1,y2)/view.height), yEnd=Math.min(bottom,Math.max(y1,y2)/view.height);
      if (xEnd<=x0 || yEnd<=y0) continue;
      link.style.left=(x0-left)/(right-left)*100+'%';
      link.style.top=(y0-top)/(bottom-top)*100+'%';
      link.style.width=(xEnd-x0)/(right-left)*100+'%';
      link.style.height=(yEnd-y0)/(bottom-top)*100+'%';
      if (dest) {
        const target=typeof dest==='string'?await doc.getDestination(dest):dest;
        const reference=target?.[0];
        const number=reference && typeof reference==='object'?await doc.getPageIndex(reference)+1:
          Number.isInteger(reference)?reference+1:0;
        if (!Number.isInteger(number) || number<1 || number>pages) continue;
        link.href='#page='+number;
        link.setAttribute('aria-label',labelPage(number)+'へ移動');
        link.onclick=event=>{event.preventDefault();selectPage(number)};
      } else {
        link.href=url;link.target='_blank';link.rel='noopener';
        link.setAttribute('aria-label','ULTRA TUNEを別タブで開く');
      }
      stage.append(link);
    }
  }

  function center() {
    const port=viewport.getBoundingClientRect();
    return {x:port.left+viewport.clientWidth/2,y:port.top+viewport.clientHeight/2};
  }

  function position(stage,point=center()) {
    const box=stage.getBoundingClientRect();
    return {x:(point.x-box.left)/box.width,y:(point.y-box.top)/box.height};
  }

  function align(stage,saved,point=center()) {
    const box=stage.getBoundingClientRect();
    viewport.scrollLeft+=box.left+box.width*saved.x-point.x;
    viewport.scrollTop+=box.top+box.height*saved.y-point.y;
  }

  async function draw(pageNumber) {
    if (!viewport.clientWidth) return;
    cancelAnimationFrame(frame);
    const id=++generation;
    const area=region;
    const saved=pageNumber===displayedPage && area===shownRegion && (!fitHeight || zoom>1)?position(viewport.firstElementChild):null;
    requestedPage=pageNumber;
    deferredPage=null;
    renderTask?.cancel();
    width=viewport.clientWidth;
    height=viewport.clientHeight;
    status('楽譜を読み込んでいます…');
    try {
      const doc=await openDocument();
      if (doc.numPages!==pages) throw Error('PDF page count differs from score metadata');
      if(verifyDocument) verification??=verifyDocument(doc);
      const page=await doc.getPage(pageNumber);
      if (id!==generation) return;
      const base=page.getViewport({scale:1});
      const [left,top,right,bottom]=area;
      const fitWidth=Math.min(width,widthLimit())/(base.width*(right-left));
      const scale=fitHeight?Math.min(fitWidth,height/(base.height*(bottom-top))):fitWidth;
      const view=page.getViewport({scale:scale*zoom});
      const croppedWidth=view.width*(right-left),croppedHeight=view.height*(bottom-top);
      const ratio=Math.min(window.devicePixelRatio||1, 4096/Math.max(croppedWidth,croppedHeight),
        Math.sqrt(8e6/(croppedWidth*croppedHeight)));
      const stage=document.createElement('div'), canvas=document.createElement('canvas');
      stage.className='pdf-viewer-page';
      stage.style.width=croppedWidth+'px';stage.style.height=croppedHeight+'px';
      canvas.width=Math.ceil(croppedWidth*ratio);canvas.height=Math.ceil(croppedHeight*ratio);
      canvas.setAttribute('role','img');
      canvas.setAttribute('aria-label',labelPage(pageNumber)+'の楽譜');
      stage.append(canvas);
      const render=page.render({canvas,viewport:view,transform:[ratio,0,0,ratio,-ratio*left*view.width,-ratio*top*view.height]});
      renderTask=render;
      await Promise.all([render.promise,addLinks(stage,doc,page,view,area)]);
      if (id!==generation) return;
      renderTask=null;
      if (pointers.size && pageNumber!==displayedPage) {
        deferredPage=pageNumber;
        status('');
        return;
      }
      displayedPage=pageNumber;
      shownRegion=area;
      viewport.replaceChildren(stage);
      viewport.dataset.page=String(pageNumber);
      if (saved) align(stage,saved);
      else viewport.scrollTo(0,0);
      status('');
      onPage?.(stage,pageNumber,area);
    } catch {
      if (id!==generation) return;
      renderTask=null;
      documentRequest?.destroy().catch(()=>{});
      documentRequest=null;
      verification=null;
      status('楽譜を表示できませんでした。「再読み込み」または「PDFを開く・印刷」を使ってください。',true);
    }
  }

  function pinchPoints() {
    const [first,second]=pointers.values();
    return {
      length:Math.hypot(first.x-second.x,first.y-second.y),
      center:{x:(first.x+second.x)/2,y:(first.y+second.y)/2}
    };
  }

  viewport.addEventListener('pointerdown',event=>{
    const stage=viewport.firstElementChild;
    if (!pointers.size) swallowClick=false;
    if (!stage || event.button!==0 || (!onTap && event.pointerType==='mouse' && zoom<=1) || pointers.size>=2) return;
    const point={x:event.clientX,y:event.clientY};
    pointers.set(event.pointerId,point);
    if (pointers.size===1) {
      const tap=Boolean(onTap && stage.contains(event.target) && !event.target.closest('a'));
      const doubleTap=tap && event.pointerType==='touch' && pendingTap?.stage===stage && distance(point,pendingTap.point)<22;
      clearTap();
      gesture={kind:'pending',start:point,last:point,stage,tap,doubleTap,
        scrollLeft:viewport.scrollLeft,scrollTop:viewport.scrollTop};
      setInteracting(true);
    } else {
      const pinch=pinchPoints(),box=stage.getBoundingClientRect();
      gesture={kind:'pinch',stage,focus:position(stage,pinch.center),width:box.width,height:box.height,
        length:Math.max(1,pinch.length),startZoom:zoom,scale:zoom};
      swallowClick=true;
    }
  });

  viewport.addEventListener('pointermove',event=>{
    if (!pointers.has(event.pointerId)) return;
    const point={x:event.clientX,y:event.clientY};
    pointers.set(event.pointerId,point);
    if (gesture.kind==='pinch') {
      if (pointers.size<2) return;
      const pinch=pinchPoints();
      gesture.scale=Math.min(3,Math.max(1,gesture.startZoom*pinch.length/gesture.length));
      const ratio=gesture.scale/gesture.startZoom;
      gesture.stage.style.width=gesture.width*ratio+'px';
      gesture.stage.style.height=gesture.height*ratio+'px';
      align(gesture.stage,gesture.focus,pinch.center);
      return;
    }
    if (gesture.kind==='pending') {
      const dx=point.x-gesture.start.x,dy=point.y-gesture.start.y;
      if (Math.hypot(dx,dy)<10) return;
      if (event.pointerType==='mouse' && zoom===1) gesture.kind='drag';
      else gesture.kind=zoom===1 && Math.abs(dx)>Math.abs(dy)*1.3?'swipe':'pan';
      swallowClick=true;
      viewport.setPointerCapture(event.pointerId);
    }
    if (gesture.kind==='pan') {
      viewport.scrollLeft+=gesture.last.x-point.x;
      viewport.scrollTop+=gesture.last.y-point.y;
    }
    gesture.last=point;
  });

  function finishGesture(event){
    if (!pointers.delete(event.pointerId) || pointers.size) return;
    const {kind,start,scale,stage,tap,doubleTap,scrollLeft,scrollTop}=gesture;
    gesture=null;
    const dx=event.clientX-(start?.x??event.clientX),dy=event.clientY-(start?.y??event.clientY);
    if (event.type==='pointerup' && kind==='swipe' && Math.abs(dx)>=56 && Math.abs(dx)>Math.abs(dy)*1.3) {
      const page=displayedPage+(dx<0?1:-1);
      if (page>=1 && page<=pages) {
        deferredPage=null;
        selectPage(page);
      }
    } else if (kind==='pinch') {
      deferredPage=null;
      changeZoom(scale,fitHeight);
    } else if (event.type==='pointerup' && kind==='pending' && tap && Math.hypot(dx,dy)<10 &&
               stage===viewport.firstElementChild && viewport.scrollLeft===scrollLeft && viewport.scrollTop===scrollTop) {
      const point={x:event.clientX,y:event.clientY};
      if (doubleTap) {
        deferredPage=null;
        changeZoom(zoom>1?1:2,fitHeight);
      } else {
        const page=displayedPage, area=shownRegion;
        const select=()=>{
          if (stage!==viewport.firstElementChild || viewport.scrollLeft!==scrollLeft || viewport.scrollTop!==scrollTop) return;
          const target=document.elementFromPoint(point.x,point.y);
          if(!stage.contains(target)||target?.closest('a'))return;
          const p=position(stage,point), [left,top,right,bottom]=area;
          if(p.x>=0 && p.x<1 && p.y>=0 && p.y<1) onTap(page,left+p.x*(right-left),top+p.y*(bottom-top));
        };
        if(event.pointerType==='touch') {
          pendingTap={stage,point};
          tapTimer=setTimeout(()=>{clearTap();select()},doubleTapDelay);
        } else select();
      }
    }
    if (deferredPage) {
      const page=deferredPage;
      deferredPage=null;
      draw(page);
    }
    setInteracting(false);
    if (requestedPage && (viewport.clientWidth!==width || (fitHeight && viewport.clientHeight!==height))) draw(requestedPage);
  }
  viewport.addEventListener('pointerup',finishGesture);
  viewport.addEventListener('pointercancel',finishGesture);
  viewport.addEventListener('wheel',()=>{clearTap();if(gesture)gesture.tap=false},{passive:true});
  viewport.addEventListener('pointerleave',event=>{
    if (event.pointerType==='mouse' && !viewport.hasPointerCapture(event.pointerId)) finishGesture(event);
  });
  viewport.addEventListener('click',event=>{
    if (!swallowClick || event.detail===0) return;
    swallowClick=false;
    event.preventDefault();
    event.stopImmediatePropagation();
  },true);

  const observer=new ResizeObserver(()=>{
    if (!pointers.size && requestedPage && viewport.clientWidth && (viewport.clientWidth!==width || (fitHeight && viewport.clientHeight!==height))) {
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(()=>draw(requestedPage));
    }
  });
  observer.observe(viewport);

  return {
    show(page,area=fullPage) {
      if (region.some((value,i)=>value!==area[i])) region=area;
      return draw(page);
    },
    zoom(scale,wholePage=false) {
      zoom=scale;fitHeight=wholePage;
      if (requestedPage) draw(requestedPage);
    },
    close() {
      generation++;
      cancelAnimationFrame(frame);
      renderTask?.cancel();
      renderTask=null;requestedPage=null;displayedPage=null;
      region=shownRegion=fullPage;
      viewport.replaceChildren();
      pointers.clear();gesture=null;deferredPage=null;swallowClick=false;
      clearTap();
      setInteracting(false);
      delete viewport.dataset.page;
    }
  };
}
