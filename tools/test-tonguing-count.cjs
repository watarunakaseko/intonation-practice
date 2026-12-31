// Observe native audio starts and the rendered count. No synthetic clock or speech.
const assert = require('node:assert/strict');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const url = process.env.UT_TEST_URL || 'http://127.0.0.1:8765/';

async function exercise(browser, meter) {
  const page = await browser.newPage({viewport:{width:390,height:844}});
  const errors = [];
  page.on('pageerror',e => errors.push(e.message));
  const t = name => page.locator('[data-t='+name+']');
  const next = () => t('next').click();
  await page.addInitScript(() => {
    window.events = [];
    document.addEventListener('click',e=>{
      if (e.target.matches('[data-t=start]')) window.initial = events.length;
    });
    const sources = new WeakMap(), levels = new WeakMap(), outputs = new WeakMap();
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function(node) {
      outputs.set(this,node);
      return connect.apply(this,arguments);
    };
    const ramp = AudioParam.prototype.linearRampToValueAtTime;
    AudioParam.prototype.linearRampToValueAtTime = function(level) {
      if (level) levels.set(this,level);
      return ramp.apply(this,arguments);
    };
    const {start,stop} = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function(at,offset,duration) {
      if (this.context instanceof AudioContext && this.buffer) {
        const node = {at,offset,duration,rate:this.playbackRate.value,word:this.buffer.duration>5};
        if (node.word) node.level=levels.get(outputs.get(this).gain);
        sources.set(this,node);
        events.push(node);
      }
      return start.apply(this,arguments);
    };
    AudioBufferSourceNode.prototype.stop = function(at) {
      if (sources.has(this)) sources.get(this).stop = at ?? this.context.currentTime;
      return stop.apply(this,arguments);
    };
  });
  await page.goto(url);
  await page.locator('#utSplash').waitFor({state:'hidden'});
  await page.locator('#homePanel [data-screen=technique]').click();
  await page.locator('#techniquePanel [data-screen=tonguing]').click();
  await t('meter').selectOption(meter===6 ? '6/8' : meter+'/4');
  await next();
  await next();
  await t('single').click();
  await next();
  await t('shapes').locator('button').first().click();
  for (let i=4;i<8;i++) await next();
  await page.evaluate(() => {
    // Record the actual output time consumed by this animation frame. Reading
    // getOutputTimestamp again in the observer can straddle an audio callback.
    let at;
    const {read} = UTMetronome.Timeline.prototype;
    UTMetronome.Timeline.prototype.read = function(time) {
      at = time;
      return read.call(this,time);
    };
    const root = document.querySelector('.tonguing-reading');
    window.countFrames = [];
    const digits = root.querySelector('.tonguing-count');
    new MutationObserver(() => {
      const {phase} = root.dataset;
      if (!['count','play'].includes(phase)) return;
      countFrames.push({phase,at,digit:digits.textContent,status:root.querySelector('.tonguing-status').innerText,
        preview:root.querySelector('.is-current .tonguing-content').textContent});
    }).observe(root,{attributes:true,attributeFilter:['data-phase'],childList:true,subtree:true});
  });
  let expectedVolume;
  async function settings(language,volume=75) {
    expectedVolume=volume;
    await t('metro').click();
    await page.locator('#countVoice').selectOption(language);
    if (language!=='off') await page.waitForFunction(lang => UTSpokenCount.ready(lang),language);
    await page.locator('#countVoiceVolume').evaluate((e,v) => {
      e.value=v; e.dispatchEvent(new Event('input'));
    },volume);
    if (meter===6) await page.locator('#metroMix1').evaluate(e=>{
      e.value=75; e.dispatchEvent(new Event('input'));
    });
    await page.locator('#metroClose').click();
  }
  let maxMs=0;
  async function run(bpm,bars,note='') {
    if (await t('edit').isVisible()) await t('edit').click();
    await t('edit2').click();
    await t('bpm').fill(String(bpm));
    await t('countIn').selectOption(String(bars));
    await next();
    const preview = await page.locator('.is-current .tonguing-content').textContent();
    await page.evaluate(() => {events.length=countFrames.length=0});
    await t('start').click();
    await page.locator('[data-phase=play] .tonguing-guide:visible').waitFor();
    const {nodes,draws,initial} = await page.evaluate(()=>({nodes:events,draws:countFrames,initial}));
    const clicks = nodes.filter(n=>!n.word && !n.stop);
    const words = nodes.filter(n=>n.word);
    const count = bars*meter, beat=60/bpm;
    const changes = draws.filter((v,i)=>!i || v.phase!==draws[i-1].phase || v.digit!==draws[i-1].digit);
    assert.equal(changes.length,count+1,JSON.stringify(changes));
    assert.equal(words.length,note?0:count,JSON.stringify(words));
    assert.equal(initial,count+1+words.length,'queue through the first playing beat on start');
    for (let i=0;i<=count;i++) {
      const frame=changes[i], step=i%meter;
      assert.equal(frame.digit,i===count ? '' : String(step+1));
      assert.equal(frame.preview,preview);
      if (i<count) assert(frame.status.includes(note));
      else assert.equal(frame.status,'演奏中');
      const at=clicks[0].at+i*beat;
      assert(Math.abs(clicks[i].at-at)<1e-7);
      const ms=(frame.at-at)*1000;
      assert(ms>=-.001 && ms<120, JSON.stringify({meter,bpm,bars,ms,frame}));
      maxMs=Math.max(maxMs,ms);
      if (i<count && !note) {
        const w=words[i];
        assert.equal(w.at,clicks[i].at);
        assert.equal(w.level,.26*expectedVolume/100);
        assert.equal(w.offset,step*.46);
        assert(!w.stop && w.rate<=1.281 && w.duration/w.rate<=beat-.0179);
      }
    }
    await t('start').click();
    console.log('PASS',meter,bpm,bars,note||'voice',words.length, 'max display ms',maxMs.toFixed(1));
  }
  await settings('ja');
  for (const bpm of [40,80,120,180,240]) for (const bars of [0,1,2]) await run(bpm,bars);
  if (meter===4) {
    // Exercise both enlarged views with a long count and change the click mix
    // while voices are queued. Neither a repaint nor a mixer edit adds speech.
    await t('edit').click();
    await t('edit2').click();
    await t('bpm').fill('40');
    await next();
    await page.evaluate(()=>{events.length=0});
    await t('start').click();
    await page.locator('[data-phase=count]').waitFor();
    await t('metro').click();
    await page.locator('#metroColor').selectOption('core');
    await page.locator('#metroAccent').click();
    await page.locator('#metroClose').click();
    for (const view of ['zoom','project']) {
      if (view==='zoom') await t('zoom').click();
      else await t('tools').getByText('授業提示').click();
      for (const [width,height] of [[320,568],[390,844],[1366,768],[1920,1080]]) {
        await page.setViewportSize({width,height});
        assert(await page.evaluate(()=>{
          const box=s=>document.querySelector(s).getBoundingClientRect();
          const number=box('.tonguing-count'), top=box('.is-current'), lower=box('.tonguing-lane+.tonguing-lane');
          return number.height>=34 && number.top>=top.bottom && number.bottom<=lower.top &&
            top.top>=0 && lower.bottom<=innerHeight && box('.tonguing-status').right<=innerWidth;
        }),view+' '+width);
      }
      if (view==='zoom') await t('zoom').click();
      else await page.getByText('通常表示にもどる',{exact:true}).click();
    }
    assert.equal(await page.evaluate(()=>events.filter(e=>e.word).length),8);
    await t('start').click();
    await page.setViewportSize({width:390,height:844});
    console.log('PASS zoom, classroom, timbre and accent edits without duplicate words');
    const gate = '**/audio/count-en.wav';
    await page.route(gate,route=>route.abort());
    await t('metro').click();
    await page.locator('#countVoice').selectOption('en');
    await page.locator('#metroClose').click();
    await run(120,1,'音声未準備');
    await page.unroute(gate);
    await t('metro').click();
    await page.locator('#countVoice').selectOption('ja');
    await page.locator('#metroClose').click();
    await settings('en',35);
    await run(180,2);
    await run(240,1,'高速');
    await settings('off');
    await run(120,1,'音声OFF');
    await settings('ja',0);
    await run(120,1,'音声音量0%');
    await settings('ja');
    for (const stop of [t('start'),page.locator('#homeToggle')]) {
      await page.evaluate(() => {events.length=0});
      await t('start').click();
      await page.locator('[data-phase=count]').waitFor();
      await stop.click();
      const words = await page.evaluate(()=>events.filter(e=>e.word));
      assert.equal(words.length,4);
      assert(words.slice(1).every(w=>w.stop<=w.at));
      assert(await page.locator('.tonguing-count').isHidden());
    }
    console.log('PASS stop, restart and home during count-in');
  }
  assert.deepEqual(errors,[]);
  await page.close();
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM,args:['--mute-audio']});
  try {
    for (const meter of process.argv.length>2 ? process.argv.slice(2).map(Number) : [2,3,4,6]) {
      await exercise(browser,meter);
    }
  } finally { await browser.close(); }
})();
