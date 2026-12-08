const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const base=process.env.UT_TEST_URL || 'http://127.0.0.1:3000/';
const out=process.env.UT_TEST_OUTPUT || fs.mkdtempSync(path.join(os.tmpdir(),'ultra-tune-classroom-'));
fs.mkdirSync(out,{recursive:true});
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 const errors=[];
 async function page(width=390,height=844,url=base){
  let p=await browser.newPage({viewport:{width,height},acceptDownloads:true});
  p.setDefaultTimeout(7000);p.on('pageerror',e=>{errors.push(e.message);console.error(e)});
  await p.goto(url);const splash=p.locator('#utSplash');if(await splash.isVisible()&&!await p.locator('.learning-dialog[open]').count())await splash.click();
  return p;
 }
 async function homeTo(p,id){await p.locator('[data-screen=solfege]').click();await p.locator('#study'+id).click()}
 async function share(p,mode='fixed',count='1'){
  const dlg=p.locator('.learning-dialog[open]');
  await p.getByRole('button',{name:'課題を共有',exact:true}).filter({visible:true}).first().click();
  if(await dlg.getByLabel('共有方式').count())await dlg.getByLabel('共有方式').selectOption(mode);
  if(await dlg.getByLabel('問題数').count())await dlg.getByLabel('問題数').selectOption(count);
  await dlg.getByRole('button',{name:'共有URLを作る'}).click();
  const link=await dlg.getByLabel('課題URL').inputValue();
  assert(link.startsWith('https://watarunakaseko.github.io/intonation-practice/#task='));
  return {dlg,url:base+new URL(link).hash,link};
 }
 try{
 const p=await page();
 await homeTo(p,'Reading');
 await p.locator('#readingPanel button').getByText('ステップ学習',{exact:true}).click();
 const list=p.locator('.learning-dialog[open]');
 assert.equal(await list.locator('.learning-steps section').count(),9);
 assert.equal(await list.locator('a[href*="/materials/"]').count(),0);
 await list.getByRole('button',{name:'このステップを練習'}).first().click();
 await p.locator('.learning-session').waitFor();
 const {dlg,url,link}=await share(p,'fixed','3');
 await dlg.getByRole('button',{name:'QRコードを表示'}).click();
 await dlg.locator('canvas').waitFor();
 const qr=p.waitForEvent('download');await dlg.getByRole('button',{name:'QRコードを画像で保存'}).click();
 await (await qr).saveAs(out+'/sample-reading-qr.png');fs.writeFileSync(out+'/sample-reading-qr.txt',link);
 const q=await page(1366,768,url);
 await q.locator('.learning-session').waitFor();
 assert.equal(await q.locator('#quizPaper .staff-art').evaluate(n=>n.style.backgroundPosition),await p.locator('#quizPaper .staff-art').evaluate(n=>n.style.backgroundPosition));
 for(let i=0;i<3;i++){
  await q.locator('#quizAnswers button').first().click();
  if(i<2)await q.locator('#quizNext').click();
 }
 assert(await q.locator('#quizNext').isDisabled());
 await q.getByRole('button',{name:'結果を保存',exact:true}).filter({visible:true}).click();
 const rd=q.locator('.learning-dialog[open]');
 for(const [name,ext] of [['画像で保存','png'],['PDFで保存','pdf']]){
  const file=q.waitForEvent('download');await rd.getByRole('button',{name}).click();await (await file).saveAs(out+'/読譜-共有課題.'+ext);
 }
 await rd.getByRole('button',{name:'閉じる'}).click();
 await q.getByRole('button',{name:'自由練習にもどる'}).click();
 assert.equal(new URL(q.url()).hash,'');
 console.log('PASS reading task of 3, exact pitch, device-independent, close/restore, QR, PNG, PDF');
 const e=await page();
 for(const [idx,id] of ['Single','Interval','Chord'].entries()){
  if(idx===0)await homeTo(e,id);else{await e.locator('#studyModeBack').click();await e.locator('#study'+id).click();}
  const x=await share(e,idx===1?'conditions':'fixed');
  const target=await page(850,700,x.url);
  assert(await target.locator('#earListen').isEnabled());
  await target.locator('#earListen').click();
  await target.locator('#earAnswers button:enabled').first().click();
  await target.getByRole('button',{name:'結果を保存',exact:true}).filter({visible:true}).waitFor();
  await target.close();await x.dlg.getByRole('button',{name:'閉じる'}).click();
 }
 console.log('PASS fixed/conditions for single, interval and chord');
 const r=await page(1366,768);
 await homeTo(r,'Rhythm');await r.locator('#rhythmChooseNormal').click();
 if(!await r.locator('#rhythmBpm').isVisible())await r.locator('#rhythmSettingsLabel').click();await r.locator('#rhythmBpm').fill('220');await r.locator('#rhythmBpm').press('Tab');
 await r.locator('#rhythmSettingsLabel').click();
 const rx=await share(r);
 const rt=await page(768,1024,rx.url);
 await rt.locator('#rhythmStart').click();
 await rt.locator('#rhythmCountNumber').waitFor();
 assert.equal(await rt.locator('#rhythmCountNumber').textContent(),'1');
 await rt.waitForFunction(()=>document.querySelector('#rhythmStatus').textContent.startsWith('演奏中'));
 await rt.keyboard.down('a');await rt.waitForTimeout(100);await rt.keyboard.up('a');
 await rt.locator('#rhythmResult').waitFor();
 assert(await rt.locator('#rhythmPad').isHidden());
 assert(await rt.locator('#rhythmKeyGuide').isHidden());
 const markedScore=await rt.locator('#rhythmScore').boundingBox();
 const resultHeading=await rt.locator('#rhythmResultTitle').boundingBox();
 assert(markedScore.y+markedScore.height<=resultHeading.y);
 assert(await rt.locator('#rhythmScore .rhythm-judgment-marks text').count()>0);
 assert(await rt.locator('#rhythmResultNext').isEnabled());
 await rt.getByRole('button',{name:'結果を保存',exact:true}).filter({visible:true}).click();
 const rr=rt.locator('.learning-dialog[open]');
 const ri=rt.waitForEvent('download');await rr.getByRole('button',{name:'画像で保存'}).click();
 await (await ri).saveAs(out+'/リズム-共有課題.png');
 const rf=rt.waitForEvent('download');await rr.getByRole('button',{name:'PDFで保存'}).click();
 await (await rf).saveAs(out+'/リズム-共有課題.pdf');
 await rr.getByRole('button',{name:'閉じる'}).click();
 const marks=rt.locator('.rhythm-judgment-marks').first();
 assert.equal(await marks.evaluate(node=>getComputedStyle(node).display),'inline');
 await rt.locator('#rhythmNormalProjection').click();
 assert.equal(await marks.evaluate(node=>getComputedStyle(node).display),'none');
 await rt.getByRole('button',{name:'通常表示にもどる'}).click();
 assert.equal(await marks.evaluate(node=>getComputedStyle(node).display),'inline');
 assert(await rt.locator('#rhythmResult').isVisible());
 await rx.dlg.getByRole('button',{name:'閉じる'}).click();
 await r.getByRole('button',{name:'授業提示',exact:true}).filter({visible:true}).click();
 const projection=r.locator('.learning-present-tools');
 const guide=projection.getByRole('button',{name:'ガイド線',exact:true});
 assert.equal(await guide.getAttribute('aria-pressed'),'true');
 await projection.getByRole('button',{name:'全員で演奏'}).click();
 await r.locator('#rhythmCountNumber').waitFor();await r.screenshot({path:out+'/リズム-授業提示.png'});
 await guide.click();
 assert.equal(await guide.getAttribute('aria-pressed'),'false');
 await r.waitForFunction(()=>document.querySelector('#rhythmStatus').textContent.includes('演奏が終わりました'));
 const replay=projection.getByRole('button',{name:'同じ問題をもう一度'});
 await replay.click();
 await r.locator('#rhythmCountNumber').waitFor();
 assert.equal(await r.locator('#rhythmCountNumber').textContent(),'1');
 assert(await r.locator('#rhythmResult').isHidden());
 await r.getByRole('button',{name:'通常表示にもどる'}).click();
 await r.locator('#rhythmNormalBack').click();
 await r.locator('#rhythmChooseProjection').click();
 await projection.waitFor();
 await projection.getByRole('button',{name:'通常表示にもどる'}).click();
 await r.locator('#rhythmStart').waitFor();
 console.log('PASS rhythm fixed score, result export and no-input projection');
 const song=await page();await song.locator('[data-screen=song]').click();
 await song.locator('#songSetup [data-song-range=written]').click();await song.locator('#songPlay:enabled').waitFor();
 const sx=await share(song);
 const st=await page(1100,720,sx.url);
 await st.locator('.learning-session').waitFor();assert(await st.locator('#songPlay').isEnabled());
 assert.equal(await st.locator('#songOctave').inputValue(),'written');
 assert.equal(await st.locator('#songMicToggle').getAttribute('aria-pressed'),'false');
 await st.locator('#songRecordStart').click();
 await st.locator('#utRecordCount[open]').waitFor();
 await st.locator('#utRecordCount').waitFor({state:'hidden'});
 await st.locator('#songPause').waitFor();
 await st.waitForTimeout(950);
 await st.locator('#songRecordStart').click();
 const sd=st.locator('#songReviewDialog');
 await sd.waitFor();
 const sw=st.waitForEvent('download');await st.locator('#reviewDownload').click();
 assert.match((await sw).suggestedFilename(),/\.wav$/);
 await sd.getByRole('button',{name:'結果を保存',exact:true}).click();
 const sp=st.waitForEvent('download');await st.locator('.learning-dialog[open]').getByRole('button',{name:'PDFで保存'}).click();
 await (await sp).saveAs(out+'/歌唱-共有課題.pdf');
 console.log('PASS song assignment load, no microphone on entry, recording, PDF and WAV');
 const f=await page();
 await f.locator('[data-screen=tone]').click();
 await f.locator('#freeStart').click();
 await f.locator('#freePause').waitFor();
 await f.waitForTimeout(850);await f.locator('#freeStart').click();
 await f.locator('#freeReview[open]').waitFor();
 const fw=f.waitForEvent('download');await f.locator('#freeSave').click();assert.match((await fw).suggestedFilename(),/\.wav$/);
 await f.locator('#freeReview').getByRole('button',{name:'結果を保存'}).click();
 const fp=f.waitForEvent('download');await f.locator('.learning-dialog[open]').getByRole('button',{name:'PDFで保存'}).click();
 assert.match((await fp).suggestedFilename(),/\.pdf$/);
 console.log('PASS free recording graph, PDF and existing WAV');

 const w=await page(568,320);
 await homeTo(w,'Rhythm');await w.locator('#rhythmChooseEasy').click();
 await w.locator('#rhythmEasyWelcome').getByRole('button',{name:'ステップ学習'}).click();
 const steps=w.locator('.learning-dialog[open]');
 assert.equal(await steps.locator('.learning-steps section').count(),11);
 assert.equal(await steps.locator('a[href*="/materials/"]').count(),0);
 await steps.getByRole('button',{name:'このステップを練習'}).first().click();
 await w.locator('.learning-session').waitFor();
 assert.match(await w.locator('#rhythmQuestion').textContent(),/2\/4/);
 assert.equal(await w.locator('#rhythmBpm').inputValue(),'60');
 await w.getByRole('button',{name:'学習メニュー'}).click();
 const wx=await share(w);
 const ws=await page(390,844,wx.url);
 await ws.locator('.learning-session').waitFor();
 assert.equal(await ws.locator('#rhythmBpm').inputValue(),'60');
 assert(await ws.locator('#rhythmEasyHeader').isVisible());
 await ws.close(); await wx.dlg.getByRole('button',{name:'閉じる'}).click();
 const easyProjection=w.locator('.learning-present-tools');
 await w.locator('#rhythmEasyProjection').click();
 await easyProjection.getByRole('button',{name:'全員で演奏'}).click();
 await w.locator('#rhythmCountNumber').waitFor();
 assert(await w.locator('#rhythmPad').isHidden());
 await easyProjection.getByRole('button',{name:'通常表示にもどる'}).click();
 assert(await w.locator('#rhythmEasyHeader').isVisible());
 assert(await w.locator('#rhythmPad').isVisible());
 console.log('PASS rhythm step assignment on easy layout');

 const materialURL=new URL('materials/?id=curry-music&page=10',base).href;
 const textbook=await page(768,1024,materialURL);
 await textbook.locator('#practice-links a[href*="practice=rhythm"]').click();
 const returnLink=textbook.getByRole('link',{name:'教材に戻る'});
 await returnLink.waitFor();
 await returnLink.click();
 await textbook.waitForURL(materialURL);
 await textbook.close();
 console.log('PASS textbook opens linked practice and returns to the same page');

 const v1=Buffer.from(JSON.stringify({v:1,f:'reading',m:'fixed',n:3,t:0,
  s:{o:['treble','basic','C','0','basic','it','auto'],g:'names'},
  p:[[0,8,2,62],[0,9,2,64],[0,7,2,60]],l:'names'})).toString('base64url');
 const saved=await page(768,1024,base+'#task='+v1);
 await saved.locator('.learning-session').waitFor();
 await saved.getByRole('button',{name:'授業提示',exact:true}).filter({visible:true}).click();
 await saved.getByRole('button',{name:'正解を表示',exact:true}).click();
 assert.equal(await saved.locator('.learning-answer').textContent(),'レ');
 await saved.getByRole('button',{name:'通常表示にもどる'}).click();
 await saved.close();
 console.log('PASS fixed v1 fixture and teacher-controlled reveal');

 for(const fragment of ['#task=@@@','#task='+Buffer.from(JSON.stringify({v:999})).toString('base64url')]){
  const bad=await page(320,568,base+fragment);
  await bad.getByRole('heading',{name:'課題を開けません'}).waitFor();
  assert(await bad.locator('#homePanel').isVisible());await bad.close();
 }
 console.log('PASS malformed and unsupported task links');
 assert.deepEqual(errors,[]);
 } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
