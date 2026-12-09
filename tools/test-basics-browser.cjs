const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {createHash}=require('node:crypto');
const base=process.env.UT_TEST_URL || 'http://127.0.0.1:3000/';
const out=process.env.UT_TEST_OUTPUT || fs.mkdtempSync(join(tmpdir(),'ultra-tune-basics-'));
fs.mkdirSync(out,{recursive:true});
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 const errors=[], requests=[];
 const context=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true});
 const p=await context.newPage();
 const e=name=>p.locator('[data-b="'+name+'"]');
 p.on('pageerror',error=>{errors.push(error.message);console.error(error)});
 p.on('request',r=>requests.push(r.url()));
 try {
  await p.goto(base);
  if (await p.locator('#utSplash').isVisible()) await p.locator('#utSplash').click();
  assert(!requests.some(u=>u.includes('/basics/')));
  await p.evaluate(()=>window.initialMetro=document.querySelector('.metro-inline'));
  await p.locator('[data-screen=basics]').click();
  await e('all').waitFor();assert.match(await e('all').textContent(),/37:48/);
  assert(!requests.some(u=>u.includes('/conductor.pdf')));
  await e('all').click();
  assert.equal(await e('title').textContent(),'ロングトーン');
  assert(await p.evaluate(()=>window.initialMetro===document.querySelector('.basics-audio .metro-inline')));
  assert.equal(await e('duration').textContent(),'37:48');
  for(const [width,height] of [[320,740],[390,844],[768,1024],[1366,768]]) {
   await p.setViewportSize({width,height});
   assert(await p.locator('#basicsContent').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Overflow '+width);
   assert(await p.locator('#metroInlineSettings').isVisible());
   if(width===390||width===1366)await p.screenshot({path:join(out,'basics-'+width+'.png')});
  }
  await e('play').click();await p.waitForFunction(()=>document.querySelector('[data-b=count]').textContent==='1');
  await p.waitForFunction(()=>document.querySelector('[data-b=count]').textContent==='2');
  await p.waitForFunction(()=>document.querySelector('[data-b=status]').textContent==='演奏中');
  await p.locator('#metroInlineSettings').click();
  await p.locator('#metroBpm').fill('120');await p.locator('#metroBpm').press('Tab');
  await p.locator('#metroMix2').fill('65');
  await p.locator('#metroClose').click();
  assert.match(await e('metadata').textContent(),/120/);
  await e('jumpMeasure').selectOption('85');
  await p.waitForFunction(()=>document.querySelector('[data-b=title]').textContent==='ダイナミクス');
  assert.match(await e('mode').textContent(),/全通し/);
  await e('keyboard').uncheck();await p.locator('#metroInlineToggle').click();
  assert.equal(await p.locator('#metroInlineToggle').getAttribute('aria-pressed'),'false');
  await p.evaluate(()=>{
   Object.defineProperty(document,'hidden',{value:true,configurable:true});
   try {document.dispatchEvent(new Event('visibilitychange'));}
   finally {delete document.hidden;}
  });
  assert.equal(await e('status').textContent(),'一時停止');
  await e('play').click();
  await p.waitForFunction(()=>document.querySelector('[data-b=status]').textContent==='演奏中');
  await e('stop').click();await e('jumpMeasure').selectOption('108');
  await e('play').click();await p.waitForFunction(()=>document.querySelector('[data-b=title]').textContent.includes('ADSR'));
  await e('stop').click();assert.equal(await e('measure').textContent(),'1');
  const shareBtn=p.getByRole('button',{name:'課題を共有',exact:true}).filter({visible:true});
  await p.getByRole('button',{name:'授業提示',exact:true}).filter({visible:true}).click();
  assert(await p.locator('body').evaluate(el=>el.classList.contains('learning-present')));
  await p.waitForFunction(()=>{
   const {bottom}=document.querySelector('.topbar').getBoundingClientRect();
   return document.querySelector('.learning-present-tools').getBoundingClientRect().top>=bottom-.5;
  });
  const heading=await e('title').boundingBox(), bar=await p.locator('.learning-present-tools').boundingBox();
  assert(heading.y>=bar.y+bar.height);
  await p.screenshot({path:join(out,'basics-projection.png')});
  await shareBtn.click();const share=p.locator('.learning-dialog[open]');
  await share.getByRole('button',{name:'共有URLを作る'}).click();
  const url=await share.getByLabel('課題URL').inputValue();
  await share.getByRole('button',{name:'QRコードを表示'}).click();await share.locator('canvas').waitFor();
  const qr=p.waitForEvent('download');await share.getByRole('button',{name:'QRコードを画像で保存'}).click();
  await (await qr).saveAs(join(out,'task.png'));fs.writeFileSync(join(out,'task.txt'),url);
  const receiver=await context.newPage();await receiver.goto(base+new URL(url).hash);await receiver.locator('.learning-session').waitFor();
  assert.match(await receiver.locator('[data-b=metadata]').textContent(),/120/);
  assert.equal(await receiver.locator('[data-b=keyboard]').isChecked(),false);
  assert.match(await receiver.locator('[data-b=status]').textContent(),/スタート/);
  const assignment=JSON.parse(Buffer.from(new URL(url).hash.slice(6),'base64url'));
  assignment.s.revision=assignment.p='000000000000';
  const oldHash='#task='+Buffer.from(JSON.stringify(assignment)).toString('base64url');
  await receiver.goto(base+oldHash);
  await receiver.getByText('この課題が使う教材の版が異なります。配布元に確認してください。',{exact:true}).waitFor();
  await receiver.close();await share.getByRole('button',{name:'閉じる'}).click();
  await p.getByRole('button',{name:'通常表示にもどる'}).click();
  await e('back').click();await e('select').click();
  await e('categories').getByLabel('長三和音 ハーモニーバランス').check();
  await e('categories').getByLabel('ロングトーン').uncheck();
  await e('keys').getByLabel('G dur',{exact:true}).check();
  assert.match(await e('metadata').textContent(),/純正律/);
  await e('first').fill('266');await e('first').press('Tab');assert.equal(await e('measure').textContent(),'266');
  const pdf=await context.request.head(base+'basics/conductor.pdf');
  await e('pdf').click();
  if (pdf.ok()&&pdf.headers()['content-type']?.includes('application/pdf')) {
   await e('pdfFrame').waitFor();
   assert.match(await e('pdfTab').getAttribute('href'),/conductor\.pdf#page=28$/);
   const bytes=await (await context.request.get(base+'basics/conductor.pdf')).body();
   assert.equal(bytes.subarray(0,4).toString(),'%PDF');
   if (process.env.UT_BASICS_PDF_SHA256) assert.equal(createHash('sha256').update(bytes).digest('hex'),process.env.UT_BASICS_PDF_SHA256);
  } else {
   await e('localPdf').waitFor();
   const sourcePath=process.env.UT_BASICS_LOCAL_PDF;
   const original=sourcePath?fs.readFileSync(sourcePath):Buffer.from('%PDF-1.4');
   await e('pdfFile').setInputFiles({name:'score.pdf',mimeType:'application/pdf',buffer:original});
   await e('pdfFrame').waitFor();
   assert.match(await e('pdfTab').getAttribute('href'),/^blob:.*#page=28$/);
   const download=p.waitForEvent('download');await e('pdfSave').click();
   const saved=await download;
   await saved.saveAs(join(out,'conductor.pdf'));
   assert(fs.readFileSync(join(out,'conductor.pdf')).equals(original));
  }
  await e('pdfDialog').getByRole('button',{name:'閉じる'}).click();
  assert.equal(await e('measure').textContent(),'266');
  await p.locator('.basics-teacher summary').click();
  await e('record').click();await e('record').getByText('録音を止める').waitFor();
  await e('countSetting').selectOption('0');
  await e('play').click();await p.waitForTimeout(1050);
  await e('record').click();await p.waitForFunction(()=>!document.querySelector('[data-b=review]').disabled);
  await e('stop').click();
  await e('review').click();assert(await e('mark').locator('option').count()>1);
  await e('audioEnd').fill('0.5');await e('slice').click();await p.waitForTimeout(650);
  const wav=p.waitForEvent('download');await e('wav').click();
  await (await wav).saveAs(join(out,'record.wav'));
  assert.equal(fs.readFileSync(join(out,'record.wav')).subarray(0,4).toString(),'RIFF');
  await e('reviewDialog').getByRole('button',{name:'閉じる'}).click();
  await e('export').click();
  const exportView=p.locator('.learning-dialog[open]');
  for (const [label,ext] of [['画像で保存','png'],['PDFで保存','pdf']]){
   const file=p.waitForEvent('download');await exportView.getByRole('button',{name:label,exact:true}).click();
   await (await file).saveAs(join(out,'result.'+ext));
  }
  assert.deepEqual(errors,[]);
  console.log('PASS basics lazy assets, four viewport widths, initial score, count-in and continuous category transition, original metronome DOM, live tempo and subdivision, mute, stop, task/QR, PDF, fake mic + WAV, PNG and PDF export');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
