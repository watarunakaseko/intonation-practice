const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

// Only this directory's four runtime files. No app entry point, server or media.
async function openReading(browser) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror',error => errors.push(error.message));
  await page.route('**/*', route => {
    const file = new URL(route.request().url()).pathname.slice(1);
    if (!file) return route.fulfill({contentType:'text/html',body:
      '<!doctype html><html lang="ja"><meta charset="utf-8"><link rel="stylesheet" href="reading.css">' +
      '<body style="margin:12px;font-family:system-ui"><main></main></body></html>'});
    if (!['reading.css','reading.mjs','patterns.mjs','practice.mjs'].includes(file)) {
      errors.push(file);
      return route.abort();
    }
    return route.fulfill({path:path.join(__dirname,file),
      contentType:file.endsWith('.css') ? 'text/css' : 'application/javascript'});
  });
  await page.goto('http://localhost/');
  await page.evaluate(async () => {
    const {createDrill} = await import('./patterns.mjs');
    const {planPractice} = await import('./practice.mjs');
    const {mountReading} = await import('./reading.mjs');
    const paint = mountReading(document.querySelector('main'));
    window.prepare = (settings,options) => {
      const plan = planPractice(createDrill(settings,31415),options);
      window.draw = (time,show = true,score = false) => paint(plan.read(time),show,score);
      draw(-1);
    };
  });
  return {page,errors};
}

test('rhythm notation and the moving guide share every onset in 30 patterns and four meters', async t => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM});
  t.after(() => browser.close());
  const {page,errors} = await openReading(browser);
  await page.setViewportSize({width:320,height:568});
  await page.evaluate(async () => {
    const {patterns} = await import('./patterns.mjs');
    const [upper,next] = document.querySelectorAll('.tonguing-lane');
    const all = (s,root=upper) => [...root.querySelectorAll('.tonguing-' + s)];
    const mid = el => el.getBoundingClientRect().x + el.getBoundingClientRect().width/2;
    const check = (ok,name) => { if (!ok) throw Error(name); };
    const checkAt = (time,i,symbol) => {
      draw(time,true,true);
      const mark = all('mark')[i], glyph = all('glyph')[i], guide = all('guide')[0];
      const head = glyph.querySelector('ellipse');
      check(!guide.hidden && mark.textContent === symbol,'symbol ' + i);
      check(Boolean(head) === (symbol !== '休'),'note vs rest ' + i);
      check(Math.abs(mid(guide)-mid(mark))<.1 && Math.abs(mid(guide)-mid(head || glyph))<.1,'alignment ' + time);
    };
    for (const meter of ['2/4','3/4','4/4','6/8']) {
      const compound = meter === '6/8', beats = compound ? 2 : Number(meter[0]);
      prepare({meter,selected:patterns,order:'sequence'},{bpm:120});
      for (const [bar,pattern] of patterns.entries()) {
        const n = pattern.length;
        const unit = compound ? 1.5 : .5;
        const start = bar * beats * unit;
        draw(start,true,true);
        const expected = compound ? [0,2,0,4][n-1] : [0,0,3,0][n-1];
        check(all('glyph').length === n*beats,'count ' + pattern);
        check(all('glyph circle').length === (compound && n === 1 ? beats : 0),'dots');
        check(all('beam').length === (n === 1 ? 0 : beats),'beam groups');
        check(all('beam.is-double').length === (!compound && n === 4 ? beats : 0),'secondary beams');
        check(all('flag').length === 0,'stray flag');
        check(all('number').map(e=>e.textContent).join('') === (expected ? String(expected).repeat(beats) : ''),'tuplet');
        for (let i=0; i<beats*n; i++) checkAt(start + i*unit/n,i,pattern[i%n]);
      }
    }
    prepare({meter:'6/8',selected:['TK','KTKT'],order:'sequence',change:'beat',marks:['>-','.-.>']},
      {bpm:120,countIn:0,pitch:['B','H','Es'],rest:{every:2,bars:1}});
    [0,.750,1.500,1.875,2.250,2.625].forEach((time,i) => checkAt(time,i,'T休K休KT'[i]));
    check(all('tuplet.has-rest').length === 2 && all('number').map(e=>e.textContent).join() === '2,4','brackets');
    check(all('accent').length === 2 && all('flag').length === 2 && all('beam').length === 1,'rests, flags and accents');
    const names = () => [upper,next].map(lane=>all('pitch',lane)[0].textContent).join('/');
    check(names() === 'B/H','first pitch');
    checkAt(3,0,'T');
    check(names() === 'H/' && !all('glyph',next).length,'rest follows H');
    draw(6,true,true);
    check(names() === '/Es' && !all('glyph').length && all('glyph',next).length === 6,'rest previews Es');
    draw(9,true,true);
    check(names() === 'Es/B','next pitch after rest');
    draw(9.75);
    check(!all('glyph').length && all('mark').length === 6,'text only');
    checkAt(9.75,1,'休');
    draw(9.75,false,true);
    check(all('guide')[0].hidden,'hide guide during notation');
    prepare({selected:['TKTK','TKT'],change:'beat',order:'sequence',marks:['>.-.','.-..']},
      {bpm:90,limit:{seconds:1}});
    draw(.95,true,true);
    check(all('glyph').length === 6 && all('glyph .tonguing-rest').length === 3,'partial bar and rests');
    check(all('beam.is-double').length === 1 && all('flag').length === 3,'isolated sixteenth and triplet');
    check(all('tuplet.is-cut')[0].textContent === '3' && all('cut').length === 1,'preserve cut triplet');
    draw(1,true,true);
    check(all('guide')[0].hidden && !all('glyph',next).length,'stop at deadline');
  });
  assert.deepEqual(errors,[]);
});

test('two fixed lanes and a single moving guide at phone, tablet and presentation sizes', async t => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM});
  t.after(() => browser.close());
  const {page,errors} = await openReading(browser);
  for (const [width,height] of [[320,568],[390,844],[568,320],[768,1024],[1024,768],[1366,768],[1920,1080]]) {
    await page.setViewportSize({width,height});
    await page.evaluate(async () => {
      prepare({selected:['TKTK','KTKT'],order:'sequence',marks:['>->-','->->','>>>>','----']},
        {bpm:120,countIn:1,limit:{bars:3}});
      await document.fonts.ready;
    });
    const problems = await page.evaluate(() => {
      const issues = [];
      const check = (ok,name) => { if (!ok) issues.push(name); };
      const all = selector => [...document.querySelectorAll(selector)];
      const [a,b] = all('.tonguing-lane');
      const marks = lane => [...lane.querySelectorAll('.tonguing-mark')];
      const rect = el => el.getBoundingClientRect();
      const mid = el => rect(el).x + rect(el).width / 2;
      const geometry = el => {
        const style = getComputedStyle(el);
        return [el.textContent,rect(el).x,rect(el).y,style.color,style.fontSize].join('/');
      };
      const original = marks(a);
      const preview = marks(b);
      const fixed = [...original,...preview].map(geometry);
      const visible = () => all('.tonguing-guide:not([hidden])');
      check(document.body.scrollWidth <= innerWidth - 24 && rect(b).bottom <= innerHeight,'viewport');
      check(preview.length === 16 && original.length === 16,'two complete bars');
      check(!visible().length && a.classList.contains('is-current'),'before start');
      for (const lane of [a,b]) {
        for (const item of lane.querySelectorAll('.tonguing-mark,.tonguing-accent,.tonguing-beat')) {
          const box = rect(item);
          check(box.x >= rect(lane).x && box.right <= rect(lane).right &&
            box.y >= rect(lane).y && box.bottom <= rect(lane).bottom, 'clipping: ' + item.className);
        }
        const items = marks(lane);
        for (let i = 1; i < items.length; i++) {
          check(rect(items[i-1]).right <= rect(items[i]).left + 0.05,'overlap');
        }
      }
      draw(0);
      check(document.querySelector('.tonguing-status').textContent.includes('1 / 4') && !visible().length,'count-in');
      for (let i = 0; i < 16; i++) {
        draw(2+i/8);
        check(visible().length === 1 && Math.abs(mid(visible()[0]) - mid(original[i])) < 0.1,'onset ' + i);
        check(rect(visible()[0]).top >= rect(original[i]).bottom,'guide below symbol');
      }
      draw(3.99,false);
      check(!visible().length,'guide switch');
      check([...marks(a),...marks(b)].every((el,i) => geometry(el) === fixed[i]),'stationary symbols');
      draw(4);
      check(a.classList.contains('is-current') && a.contains(visible()[0]),'upper lane stays current');
      check(marks(a).length === preview.length && marks(a).every((el,i) =>
        el.textContent === preview[i].textContent && rect(el).y === Number(fixed[i].split('/')[2]) &&
        rect(el).x === Number(fixed[i+16].split('/')[1])), 'next bar becomes current');
      check(b.textContent.includes('第3小節'),'refresh lower lane');
      draw(6);
      check(b.textContent.includes('次の小節はありません') && !marks(b).length,'last');
      draw(8);
      check(!visible().length && document.querySelector('.tonguing-status').textContent === '練習終了','end');
      return issues;
    });
    assert.deepEqual(problems,[],width + 'px ' + problems.join(', '));
  }

  await page.setViewportSize({width:320,height:568});
  const result = await page.evaluate(() => {
    prepare({meter:'6/8',selected:['TK','TTK','K','KTKT'],change:'beat',order:'sequence'},
      {bpm:120,rest:{every:1,bars:1},limit:{seconds:8}});
    const current = () => document.querySelector('.is-current');
    const center = el => el.getBoundingClientRect().x + el.getBoundingClientRect().width/2;
    const line = () => center(current().querySelector('.tonguing-guide'));
    const groups = [...current().querySelectorAll('.tonguing-group')].map(el => el.ariaLabel);
    const offsets = [...current().querySelectorAll('.tonguing-mark')].map(center);
    const errors = [0,.75,1.5,2,2.5].map((at,i) => {
      draw(at);
      return Math.abs(line() - offsets[i]);
    });
    draw(0.375);
    const halfway = Math.abs(line() - (offsets[0]+offsets[1])/2);
    draw(3);
    const rest = current().textContent;
    const upcoming = document.querySelector('.tonguing-lane:not(.is-current)').textContent;
    draw(7.5);
    return {groups,errors,halfway,rest,upcoming,after:current().textContent,
      visible:current().querySelectorAll('.tonguing-mark').length,cut:!!current().querySelector('.tonguing-cut'),
      hint:document.querySelector('.tonguing-hint').textContent};
  });
  assert.match(result.groups[0],/2等分/);
  assert.match(result.groups[1],/八分音符3つ/);
  assert.ok(result.errors.every(d => d < .1) && result.halfway < .1);
  assert.match(result.rest,/休息/);
  assert.match(result.upcoming,/第2小節/);
  assert.match(result.after,/現在.*第2小節/);
  assert.equal(result.visible,3);
  assert.equal(result.cut,true);
  assert.match(result.hint,/大きな2拍.*八分音符3つ/);
  assert.deepEqual(errors,[]);
});
