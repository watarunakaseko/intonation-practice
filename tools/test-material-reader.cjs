const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const home = process.env.UT_TEST_URL || 'http://127.0.0.1:3000/';
const catalog = new URL('materials/', home);
const book = new URL('?id=performance-cycle', catalog);
const publicCatalog = 'https://watarunakaseko.github.io/intonation-practice/materials/';
const output = process.env.UT_TEST_OUTPUT;
const root = path.join(__dirname, '../materials/performance-cycle');
const editionUrl = edition => new URL(`?id=performance-cycle&edition=${edition}`, catalog);

async function loaded(locator) {
  await locator.waitFor();
  await locator.evaluate(image => image.decode());
}

async function checkPageWidth(page) {
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}

async function checkPresentation(page) {
  await page.getByRole('button', {name:'授業提示',exact:true}).click();
  assert(await page.locator('.topbar').isHidden());
  assert(await page.locator('#edition-switch').isVisible());
  const fit = await page.locator('.art-button img').evaluate(image => {
    const rect = image.getBoundingClientRect();
    return rect.x >= -1 && rect.right <= innerWidth + 1 && rect.top >= -1 && rect.bottom <= innerHeight + 1 &&
      getComputedStyle(image).objectFit === 'contain';
  });
  assert(fit);
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox']});
  try {
    const context = await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
    await context.grantPermissions(['clipboard-read','clipboard-write']);
    const page = await context.newPage();
    const errors = [], requests = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => requests.push(new URL(request.url()).pathname));
    const assets = () => requests.filter(url => url.includes('/performance-cycle/'));
    await page.goto(home);
    await page.locator('#utSplash').click();
    assert.equal(assets().length,0);
    await page.getByRole('link',{name:/音楽教材/}).click();
    const card = page.locator('.material-card').filter({hasText:'演奏のサイクル'});
    await loaded(card.locator('img'));
    assert.equal(await page.locator('.material-card').count(),2);
    assert.deepEqual(assets().map(p=>path.basename(p)).sort(),['material.json','thumbnail.webp']);
    await card.getByRole('link',{name:'教材を読む'}).click();
    await page.waitForURL(editionUrl('standard').href);
    const art = page.locator('#illustrations img');
    await loaded(art);
    assert((await art.getAttribute('src')).includes('/standard.webp'));
    assert(!assets().some(url=>/elementary\.webp|\.pdf$/.test(url)));
    assert(await page.locator('#related').isHidden());
    await checkPageWidth(page);
    const select = edition => page.locator('#edition-switch').getByRole('button',{name:edition});
    await select('小学生版').click();
    await page.waitForURL(editionUrl('elementary').href);
    await loaded(art);
    await page.goto(book.href);
    await page.waitForURL(editionUrl('elementary').href);
    await page.goto(editionUrl('standard').href);
    assert((await art.getAttribute('src')).includes('/standard.webp'));
    await page.goto(book.href);
    await page.waitForURL(editionUrl('elementary').href);
    await loaded(art);

    await page.locator('.art-button').tap();
    const viewport = page.locator('#art-viewport'), enlarged = viewport.locator('img');
    await viewport.waitFor();
    const initial = (await enlarged.boundingBox()).width;
    const {x,y,width,height} = await viewport.boundingBox();
    const cdp = await context.newCDPSession(page);
    const cx = x + width/2, cy = y + height/2;
    const touch = (type,points) => cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points.map(([x,y],id)=>({x,y,id}))});
    await touch('touchStart',[[cx-30,cy],[cx+30,cy]]);
    await touch('touchMove',[[cx-72,cy],[cx+72,cy]]);
    await touch('touchEnd',[]);
    assert((await enlarged.boundingBox()).width > initial * 1.7);
    const scroll = () => viewport.evaluate(element=>element.scrollLeft);
    const before = await scroll();
    await touch('touchStart',[[cx,cy]]);
    await touch('touchMove',[[cx-57,cy]]);
    await touch('touchEnd',[]);
    assert(await scroll() > before);
    await page.getByRole('button',{name:'縮小',exact:true}).click();
    await page.getByRole('button',{name:'全体に戻す'}).click();
    assert(Math.abs((await enlarged.boundingBox()).width-initial)<1);
    await page.getByRole('button',{name:'拡大表示を閉じる'}).click();
    await viewport.waitFor({state:'hidden'});
    for (const [width,height] of [[320,568],[844,390],[768,1024],[1366,768]]) {
      await page.setViewportSize({width,height});
      await checkPageWidth(page);
      await checkPresentation(page);
      await select('通常版').click();
      assert((await art.getAttribute('src')).includes('/standard.webp'));
      await loaded(art);
      if(output)await page.screenshot({path:path.join(output,`performance-presentation-${width}.png`)});
      await page.getByRole('button',{name:'授業提示を終了'}).click();
      assert(await page.locator('.topbar').isVisible());
      await select('小学生版').click();
    }

    await page.getByRole('button',{name:'PDF保存・印刷'}).click();
    const print = page.locator('#print');
    assert.match(await print.innerText(),/A3.*横向き.*短辺とじ/);
    assert(!assets().some(url=>url.endsWith('.pdf')));
    for(const [title,file] of [['小学生版','elementary.pdf'],['通常版','standard.pdf'],['両面印刷用','original.pdf']]) {
      const options = print.getByRole('link',{name:`${title} PDFを開く・印刷`});
      assert((await options.getAttribute('href')).includes(`/${file}`));
      const pending = page.waitForEvent('download');
      await print.getByRole('link',{name:`${title} PDFを保存`}).click();
      const download = await pending;
      assert.deepEqual(await fs.readFile(await download.path()),await fs.readFile(path.join(root,file)));
    }
    await page.getByRole('button',{name:'PDFの選択を閉じる'}).click();
    await page.getByRole('button',{name:'共有',exact:true}).click();
    for (const variant of ['elementary','standard','']) {
      await page.locator('#share-target').selectOption(variant);
      const url = `${publicCatalog}?id=performance-cycle${variant?`&edition=${variant}`:''}`;
      assert.equal(await page.locator('#share-url').inputValue(),url);
      await page.getByRole('button',{name:'URLをコピー'}).click();
      assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),url);
      const qr = page.locator('#qr-image');
      await loaded(qr);
      if(output)await qr.screenshot({path:path.join(output,`performance-qr-${variant || 'material'}.png`)});
      const pending = page.waitForEvent('download');
      await page.getByRole('link',{name:'QRコードを保存'}).click();
      assert((await pending).suggestedFilename().endsWith(`${variant || 'material'}-qr.svg`));
    }
    await page.getByRole('button',{name:'共有を閉じる'}).click();
    await page.getByRole('link',{name:'教材一覧',exact:true}).click();
    await page.locator('.material-card').first().waitFor();
    await page.goto(new URL('?id=curry-music&page=10',catalog).href);
    assert.match(await page.locator('#page-number').innerText(),/10 \/ 16/);
    assert(await page.locator('#edition-switch').isHidden());
    const practice = page.locator('#practice-links a[href*="practice=rhythm"]');
    await practice.click();
    await page.getByRole('link',{name:'教材に戻る'}).click();
    await page.waitForURL(new URL('?id=curry-music&page=10',catalog).href);
    await page.getByRole('button',{name:'共有',exact:true}).click();
    assert.equal(await page.locator('#share-url').inputValue(),publicCatalog+'?id=curry-music&page=10');
    await page.getByRole('button',{name:'共有を閉じる'}).click();
    await page.goto(new URL('?id=curry-music',catalog).href);
    await page.waitForURL(new URL('?id=curry-music&page=10',catalog).href);
    assert(await page.locator('#pdf-save').isVisible());
    assert.deepEqual(errors,[]);
    console.log('Catalog, lazy requests, edition priority, zoom, presentation, PDF and QR downloads, clipboard, legacy page URLs and return link passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode=1; });
