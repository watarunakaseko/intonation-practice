const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const url=process.env.UT_TEST_URL || 'http://127.0.0.1:3000/';
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
// Use the regular practice/result flow with fixed score tiles and input times.
const anchor=' return {enter,leave,stop,busy,';
assert(html.includes(anchor));
const fixture=html.replace(anchor,`
 window.scoreReviewTest={
  prepare(){
   makeQuestion(true,{meter:'4/4',bars:[['orig26'],['orig15'],['orig19'],['orig6']]});
   $('rhythmBpm').value='120';
  },
  finish(){
   actual=[{start:.16,end:.84},{start:1,end:2},{start:2,end:2.375},{start:4,end:4.12}];
   finish(transport);
   return lastResult;
  },
  reportLines(){return report().items.at(-1).lines},
  checkMaterials(){
   for(const {id} of E.playableMaterials){
    makeQuestion(false,E.material(id));
    renderResult(E.evaluate(flat.notes,flat.rests,[],.5));
    for(const {targets,marks,positions} of layouts){
     if(targets.childElementCount!==positions.length)throw Error('Missing target in material '+id);
     let previousEnd=0;
     for(const [i,target] of [...targets.children].entries()){
      const box=target.firstElementChild,mark=marks.children[i];
      const left=+box.getAttribute('x'),right=left+ +box.getAttribute('width'),center=+mark.getAttribute('x');
      if(left<previousEnd-1e-6||center<=left||center>=right)throw Error('Incorrect hit area in material '+id);
      previousEnd=right;
     }
    }
   }
  }
 };
${anchor}`);

async function selectGlyph(page,measure,index,marker,touch){
 const bar=page.locator('.rhythm-measure').nth(measure);
 await bar.scrollIntoViewIfNeeded();
 const point=await bar.locator('.rhythm-judgment-marks text').nth(index).evaluate((node,marker)=>{
  const absolute=()=>new DOMPoint(+node.getAttribute('x'),marker?59:40).matrixTransform(node.getScreenCTM());
  const app=node.closest('.app'),top=document.querySelector('.topbar').getBoundingClientRect().bottom+6;
  if(absolute().y<top)app.scrollTop-=top-absolute().y;
  const {x,y}=absolute();return {x,y};
 },marker);
 if(touch)await page.touchscreen.tap(point.x,point.y);
 else await page.mouse.click(point.x,point.y);
 return bar;
}

(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
 try{
  let baseline;
  for(const [width,height,easy,touch] of [[320,568,true,true],[390,844,false,true],[568,320,true,true],[768,1024,true,true],[1366,768,false,false]]){
   const page=await browser.newPage({viewport:{width,height},hasTouch:touch});
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.route(url,route=>route.fulfill({contentType:'text/html',body:fixture}));
   await page.goto(url);
   await page.locator('#utSplash').click();
   await page.locator('[data-screen=solfege]').click();await page.locator('#studyRhythm').click();
   await page.locator(easy?'#rhythmChooseEasy':'#rhythmChooseNormal').click();
   if(easy)await page.locator('#rhythmOpenPractice').click();
   await page.evaluate(()=>scoreReviewTest.prepare());
   const card=page.locator('#rhythmNotePopover');
   const details=page.locator('#rhythmNotePopoverDetails');
   const title=page.locator('#rhythmNotePopoverTitle');
   const targets=page.locator('.rhythm-review-target');
   const selected=page.locator('.rhythm-review-target.is-selected');
   const start=async()=>{
    await page.locator('#rhythmStart').click();
    await page.locator('#rhythmCountNumber').waitFor();
    assert.equal(await targets.count(),0);
    return page.evaluate(()=>scoreReviewTest.finish());
   };
   const result=await start();
   if(baseline)assert.deepEqual(result,baseline);else baseline=result;
   assert.deepEqual([result.notes[0].onOk,result.notes[0].lenOk,result.notes[0].endOk],[false,false,false]);
   assert(result.notes[1].ok&&result.rests.at(-1).ok&&result.notes.some(note=>note.missing));
   assert.equal(result.extra.length,1);
   assert.equal(await targets.count(),21);
   assert.equal(await page.getByRole('button',{name:/つ目の記号/}).count(),21);
   assert(await page.locator('#rhythmReviewHint').isVisible());
   assert.equal(await page.locator('#rhythmFeedback,#rhythmSimpleFeedback,#rhythmReviewLegend').count(),0);
   assert.deepEqual(await page.locator('#rhythmStats strong').allTextContents(),result.stats.map(stat=>stat.pct===null?'—':stat.pct+'%'));
   const analysis=page.locator('#rhythmAnalysis');
   assert.equal(await analysis.evaluate(node=>node.open),false);
   assert(await page.locator('#rhythmTimeline').isHidden());
   const controls=await page.locator('#rhythmSummary,#rhythmRetryActions,#rhythmResultActions,#rhythmAnalysis').evaluateAll(nodes=>nodes.map(node=>node.id));
   assert.deepEqual(controls,['rhythmSummary','rhythmRetryActions','rhythmResultActions','rhythmAnalysis']);
   for(const id of ['rhythmRetry','rhythmRetryGuided','rhythmResultNext','rhythmReplayGuide','rhythmOwn','rhythmCompare'])assert(await page.locator('#'+id).isEnabled());
   assert(await page.getByRole('button',{name:'結果を保存'}).isEnabled());

   const firstBar=await selectGlyph(page,0,0,false,touch);
   assert(await card.isVisible());assert.equal(await selected.count(),2);
   assert.match(await title.textContent(),/第1小節の音符.*要確認/);
   assert(await page.locator('#rhythmNotePopoverTie').isVisible());
   const bad=await details.locator('dd').allTextContents();
   assert.equal(bad.length,3);
   assert(bad.every(text=>text.startsWith('×')));
   if(easy)assert.match(bad.join(' '),/遅く.*長く.*早かった/);
   else assert.deepEqual(bad.map(text=>text.match(/\d+ ms/)[0]),['160 ms','320 ms','160 ms']);
   const [staffBox,popoverBox]=await Promise.all([firstBar.boundingBox(),card.boundingBox()]);
   assert(staffBox.y+staffBox.height<=popoverBox.y);
   assert(popoverBox.x>=0&&popoverBox.x+popoverBox.width<=width);
   await page.locator('#rhythmNotePopoverClose').click();
   assert(await card.isHidden());assert.equal(await selected.count(),0);
   await selectGlyph(page,0,1,true,touch);
   assert.deepEqual(await details.locator('dd').allTextContents(),bad);
   // Switch between adjacent beamed notes by tapping the score and result marker.
   await selectGlyph(page,1,0,false,touch);
   assert.match(await title.textContent(),/第2小節の音符.*✓/);
   assert.equal(await selected.count(),1);
   for(const text of await details.locator('dd').allTextContents())assert.match(text,/^✓/);
   await selectGlyph(page,1,1,true,touch);
   assert.match(await title.textContent(),/おし忘れ|未演奏/);
   assert((await details.locator('dd').allTextContents()).every(text=>text.startsWith('—')));
   await selectGlyph(page,2,0,true,touch);
   assert.match(await title.textContent(),/第3小節の休符.*×/);
   assert.match(await details.textContent(),easy?/指をはなして待とう/:/120 ms/);
   assert.equal(await details.locator('dd').count(),1);
   await selectGlyph(page,3,0,false,touch);
   assert.match(await title.textContent(),/第4小節の休符.*✓/);
   assert.match(await details.textContent(),easy?/待てた/:/0 ms/);
   await page.locator('#rhythmSummary').click();assert(await card.isHidden());
   assert.match(await page.locator('#rhythmSummary').textContent(),/余分な(?:音|押下) 1/);
   await page.locator('#rhythmAnalysisLabel').click();
   assert(await page.locator('#rhythmTimeline').isVisible());
   await page.locator('#rhythmNoteDetails > summary').click();
   assert.match(await page.locator('.rhythm-note-advice').first().innerText(),/長くおして/);
   await page.locator('#rhythmNoteDetails details summary').click();
   assert.match(await page.locator('#rhythmDetail tr').first().innerText(),/160 ms/);
   await page.locator('#rhythmAnalysisLabel').click();
   const reportLines=await page.evaluate(()=>scoreReviewTest.reportLines());
   assert.match(reportLines[0],/160 ms.*長くおして/);
   assert(reportLines.some(line=>line.startsWith('休符 1')&&line.includes('120 ms')&&line.includes('待ちましょう')));

   const first=targets.first();
   await page.locator('#rhythmQuestionHead').focus();await page.keyboard.press('Tab');
   assert.equal(await first.evaluate(node=>document.activeElement===node),true);
   await page.keyboard.press('Enter');
   assert.equal(await first.getAttribute('aria-expanded'),'true');
   assert.equal(await title.evaluate(node=>document.activeElement===node),true);
   const topbar=await page.locator('.topbar').boundingBox();
   assert((await firstBar.boundingBox()).y+1>=topbar.y+topbar.height);
   await page.keyboard.press('Escape');
   assert(await card.isHidden());assert.equal(await first.evaluate(node=>document.activeElement===node),true);
   await page.keyboard.press('Space');assert(await card.isVisible());
   if(process.env.UT_TEST_OUTPUT)await page.screenshot({path:path.join(process.env.UT_TEST_OUTPUT,`review-${width}.png`)});
   await page.locator('#rhythmCompare').click();await page.locator('#rhythmStop').waitFor();
   assert(await card.isHidden());assert.equal(await targets.filter({visible:true}).count(),0);
   await page.locator('#rhythmStop').click();
   await targets.first().click();assert(await card.isVisible());
   await page.locator('#rhythmRetryGuided').click();await page.locator('#rhythmCountNumber').waitFor();
   assert(await card.isHidden());assert.equal(await targets.count(),0);
   assert.deepEqual(await page.evaluate(()=>scoreReviewTest.finish()),baseline);
   await targets.first().click();assert(await card.isVisible());
   await page.locator('#rhythmResultNext').click();
   assert(await card.isHidden());assert.equal(await targets.count(),0);
   if(width===1366)await page.evaluate(()=>scoreReviewTest.checkMaterials());
   assert.deepEqual(errors,[]);
   await page.close();
   console.log(`PASS score review, ${easy?'easy':'normal'} ${width}×${height}`);
  }
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
