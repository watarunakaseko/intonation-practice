const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const guides=require('../basics/conductor-guides.json').measures;
const url=process.env.UT_TEST_URL||'http://127.0.0.1:3000/';
const fullPage=[0,0,1,1];

(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 try {
  const context=await browser.newContext({viewport:{width:390,height:844},permissions:['microphone']});
  const page=await context.newPage();
  const ui=name=>page.locator(`[data-b="${name}"]`);
  const stage=ui('pdfViewport').locator('.pdf-viewer-page');
  const guide=stage.locator('.basics-score-guide');
  const close=()=>ui('pdfDialog').getByRole('button',{name:'閉じる'}).click();
  const pageShown=n=>page.locator(`[data-b="pdfViewport"][data-page="${n}"]`).waitFor();
  const measureShown=n=>page.waitForFunction(n=>document.querySelector('[data-b="measure"]').textContent===String(n),n);
  const ready=()=>page.waitForFunction(()=>document.querySelector('[data-b="pdfStatus"]').textContent==='');
  const touch=await context.newCDPSession(page);
  const touches=(type,touchPoints=[])=>touch.send('Input.dispatchTouchEvent',{type,touchPoints});
  async function touchTap({x,y}) {
   await touches('touchStart',[{x,y}]);
   await touches('touchEnd');
  }
  async function readPage(n) {
   await ui('pdfPage').fill(String(n));
   await ui('pdfPage').press('Enter');
   await pageShown(n);
   await ready();
  }
  async function scorePoint(n,{number=false,region=fullPage,fraction=.28}={}) {
   const geometry=guides[n];
   const [left,top,right,bottom]=number?geometry.numberBox:geometry.box;
   const [l,t,r,b]=region;
   return ui('pdfViewport').evaluate((viewport,point)=>{
    const element=viewport.firstElementChild,port=viewport.getBoundingClientRect();
    const where=()=>{
     const rect=element.getBoundingClientRect();
     return {x:rect.left+point.x*rect.width,y:rect.top+point.y*rect.height};
    };
    const start=where();
    viewport.scrollBy(start.x-port.left-viewport.clientWidth/2,start.y-port.top-viewport.clientHeight/2);
    return where();
   },{x:((left+right)/2-l)/(r-l),y:(top+(bottom-top)*fraction-t)/(b-t)});
  }
  async function select(n,options) {
   const {x,y}=await scorePoint(n,options);
   await page.mouse.click(x,y);
   await measureShown(n);
   assert.equal(await ui('pdfPlay').textContent(),'▶ スタート');
   assert.match(await ui('pdfPosition').textContent(),new RegExp(`開始位置 ${n}小節`));
  }
  async function countAt(n) {
   await measureShown(n);
   await page.waitForFunction(()=>document.querySelector('[data-b="pdfCountIn"]').textContent==='1');
  }

  await page.goto(url);
  await page.locator('#utSplash').waitFor({state:'hidden'});
  await page.locator('[data-screen="basics"]').click();
  await ui('pdfMenu').click();
  await pageShown(4);
  await ui('pdfViewport').getByRole('link',{name:'楽譜 1ページへ移動'}).click();
  await pageShown(6);
  await guide.waitFor({state:'visible'});
  await measureShown(1);
  assert(await ui('pdfPrevMeasure').isDisabled());
  assert(await ui('pdfPrevCat').isDisabled());
  assert(await ui('pdfNextKey').isDisabled());
  await select(16,{fraction:.78});
  await ui('pdfNextMeasure').click();
  await pageShown(7);
  await measureShown(17);
  await ui('pdfPrevMeasure').click();
  await pageShown(6);
  await measureShown(16);
  await readPage(7);
  await measureShown(16);
  await select(17,{number:true});
  await ui('pdfNextCat').click();
  await pageShown(guides[49].page);
  await measureShown(49);
  await ui('pdfPrevCat').click();
  await pageShown(6);
  await measureShown(1);
  await select(1);
  await readPage(28);
  await select(266,{fraction:.62});
  await ui('pdfNextKey').click();
  await measureShown(270);
  await ui('pdfPrevKey').click();
  await measureShown(265);
  await select(269);
  await ui('pdfNextMeasure').click();
  assert.match(await ui('pdfPosition').textContent(),/265小節.*2 \/ 3 回目/);
  await select(268);
  assert.match(await ui('pdfPosition').textContent(),/2 \/ 3 回目/);
  await readPage(61);
  await select(636);
  assert(await ui('pdfNextMeasure').isDisabled());
  assert(await ui('pdfNextCat').isDisabled());
  await close();
  await measureShown(636);
  assert.equal(await ui('jumpMeasure').inputValue(),'636');
  assert.match(await ui('mode').textContent(),/全通し/);
  await ui('jumpMeasure').selectOption('266');
  await page.locator('.basics-teacher summary').click();
  await ui('record').click();
  await page.waitForFunction(()=>document.querySelector('[data-b="recordStatus"]').textContent.startsWith('録音中'));
  await ui('pdf').click();
  await pageShown(28);
  await select(267);
  const lineAtStart=await guide.evaluate(el=>el.style.left);
  await ui('pdfPlay').click();
  await countAt(267);
  assert.equal(await guide.evaluate(el=>el.style.left),lineAtStart);
  await page.waitForFunction(()=>document.querySelector('[data-b="pdfCountIn"]').hidden);
  await select(268,{fraction:.68}); // While playing: stop and wait at the new bar.
  await ui('pdfPlay').click();
  await countAt(268);
  await page.waitForFunction(()=>document.querySelector('[data-b="pdfCountIn"]').hidden);
  await ui('pdfStop').click();
  await measureShown(268);

  await ui('pdfLarger').click();
  await ready();
  await select(266,{fraction:.72});
  await ui('pdfFit').click();
  await ready();
  await touch.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
  const point=await scorePoint(269);
  await touchTap(point);
  await measureShown(269);
  const second=await scorePoint(270);
  const fit=await stage.evaluate(el=>el.clientWidth);
  await touchTap(second);
  await touchTap(second);
  await page.waitForFunction(fit=>document.querySelector('.pdf-viewer-page').clientWidth>fit*1.5,fit);
  await measureShown(269);
  const pan=await scorePoint(270);
  await touches('touchStart',[pan]);
  await touches('touchMove',[{x:pan.x-60,y:pan.y-15}]);
  await touches('touchEnd');
  await measureShown(269);
  await ui('pdfPresent').click();
  await ready();
  await ui('scoreView').selectOption('page');
  await ready();
  await select(266);
  await ui('scoreView').selectOption('system');
  await ready();
  await select(267,{region:guides[267].crop});
  await ui('scoreProgress').click();
  await measureShown(267);
  await page.locator('.learning-present-tools').getByRole('button',{name:'通常表示にもどる'}).click();
  await ui('record').click();
  await ui('review').click();
  const marks=await ui('mark').locator('option').allTextContents();
  assert.deepEqual(marks.filter(text=>text.includes('小節')).map(text=>text.match(/\d+小節$/)[0]),['267小節','268小節']);
  await ui('reviewDialog').getByRole('button',{name:'閉じる'}).click();
  await ui('back').click();
  await ui('select').click();
  await ui('first').fill('15');
  await ui('first').press('Tab');
  await ui('last').fill('17');
  await ui('last').press('Tab');
  await ui('loop').check();
  await ui('pdf').click();
  await pageShown(6);
  await select(16);
  await ui('pdfPrevMeasure').click();
  await measureShown(15);
  assert(await ui('pdfPrevMeasure').isDisabled());
  await readPage(7);
  const outside=await scorePoint(18);
  await page.mouse.click(outside.x,outside.y);
  assert.match(await ui('pdfSelectionStatus').textContent(),/18小節は現在の練習範囲外/);
  await measureShown(15);
  await select(17,{number:true});
  assert(await ui('pdfNextMeasure').isDisabled());
  await close();
  await measureShown(17);
  assert.equal(await ui('first').inputValue(),'15');
  assert.equal(await ui('last').inputValue(),'17');
  assert(await ui('loop').isChecked());
  console.log('PASS score taps, printed numbers, navigation, repeats, count-in, recording marks, touch and zoom, projection and unchanged range');
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
