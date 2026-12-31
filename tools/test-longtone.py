"""Play the home entry. Supply a known 442 Hz tone instead of any real microphone."""
import base64
import json
import os
from io import BytesIO
from urllib.parse import urlsplit

import zxingcpp
from PIL import Image
from playwright.sync_api import sync_playwright

URL = os.getenv('UT_TEST_URL', 'http://127.0.0.1:8765/')
SIZES = [(320,568), (390,844), (568,320), (844,390), (768,1024), (1024,768), (1280,800), (1920,1080)]
FIXTURE = """
window.audioLog={voices:[],clicks:[],words:[],requests:0};
navigator.mediaDevices.getUserMedia=async ()=>{
  audioLog.requests++;
  if(window.deny)throw new DOMException('denied','NotAllowedError');
  const ctx=new AudioContext(),osc=ctx.createOscillator(),mic=ctx.createMediaStreamDestination();
  osc.frequency.value=442;
  osc.connect(mic);osc.start();await ctx.resume();
  window.track=mic.stream.getTracks()[0];window.fixture=ctx;
  return mic.stream;
};
const connect=AudioNode.prototype.connect;
const targets=new WeakMap();
AudioNode.prototype.connect=function(out){targets.set(this,out);return connect.apply(this,arguments)};
const start=OscillatorNode.prototype.start,stop=OscillatorNode.prototype.stop;
const records=new WeakMap();
OscillatorNode.prototype.start=function(at) {
  if(at && this.context instanceof AudioContext){
    const event={at,hz:this.frequency.value};records.set(this,event);audioLog.voices.push(event);
    window.reference=targets.get(targets.get(targets.get(this)));
  }
  return start.apply(this,arguments);
};
OscillatorNode.prototype.stop=function(at) {
  if(records.has(this))records.get(this).end=at??this.context.currentTime;
  return stop.apply(this,arguments);
};
const click=AudioBufferSourceNode.prototype.start;
AudioBufferSourceNode.prototype.start=function(at){
  if(at && this.context instanceof AudioContext)(this.buffer.duration>5?audioLog.words:audioLog.clicks).push(at);
  return click.apply(this,arguments);
};
"""


def open_page(browser, suffix=''):
    p = browser.new_page(viewport={'width':390,'height':844},has_touch=True)
    p.set_default_timeout(9000)
    p.on('pageerror',lambda error: errors.append(str(error)))
    p.add_init_script(FIXTURE)
    p.goto(URL+suffix)
    p.locator('#utSplash').wait_for(state='hidden')
    if not suffix:
        p.locator('#homePanel [data-screen=technique]').tap()
        p.locator('#techniquePanel [data-screen=longtone]').tap()
    return p


def item(page):
    return lambda name:page.locator('[data-l="'+name+'"]')


def advance(l, n, end):
    for step in range(n,end):
        assert l('title').inner_text().startswith('①②③④⑤⑥⑦'[step-1])
        l('next').tap()
    assert l('title').inner_text().startswith('①②③④⑤⑥⑦'[end-1])


def layouts(p,l):
    for mode in ['zoom','class']:
        if mode=='zoom':
            l('zoom').tap()
        else:
            l('tools').get_by_text('授業提示').tap()
        for w,h in SIZES:
            p.set_viewport_size({'width':w,'height':h})
            p.wait_for_timeout(60)
            assert p.evaluate("""()=>{
              const q=k=>document.querySelector('[data-l='+k+']');
              return ['board','current','future','start','staff','beats'].every(k=>{
                const el=q(k),r=el.getBoundingClientRect();
                return r.x>=-1 && r.y>=-1 && r.right<=innerWidth+1 && r.bottom<=innerHeight+1 &&
                  r.width>0 && r.height>0 && el.scrollWidth<=el.clientWidth+1;
              }) && document.querySelector('.app').scrollWidth<=innerWidth
            }"""),(mode,w,h)
            assert l('edit').is_hidden() and l('volume').is_hidden()
        if mode=='zoom':
            l('zoom').tap()
        else:
            p.get_by_text('通常表示にもどる',exact=True).filter(visible=True).tap()
    print('PASS enlarged / classroom layouts',SIZES)


def share(p,l):
    l('tools').get_by_text('課題を共有').tap()
    p.get_by_text('共有URLを作る',exact=True).tap()
    link=p.get_by_label('課題URL').input_value()
    token=urlsplit(link).fragment.split('=')[1]
    s=json.loads(base64.urlsafe_b64decode(token+'==='))['s']
    assert all(k not in s for k in ['record','volume','seed','analysis','blob'])
    p.get_by_text('QRコードを表示',exact=True).tap()
    qr=p.locator('.learning-share-links canvas')
    data=base64.b64decode(qr.evaluate('c=>c.toDataURL().split(",")[1]'))
    assert zxingcpp.read_barcode(Image.open(BytesIO(data))).text==link
    p.locator('.learning-dialog-head button').tap()
    return '#task='+token


def ensemble(browser):
    p=open_page(browser)
    l=item(p)
    l('mode').select_option('group')
    l('preset').tap()
    l('prev').tap()
    assert l('instrument').is_hidden() and l('mode').input_value()=='group'
    advance(l,1,3)
    l('meter').select_option('2/4')
    l('bpm').fill('120')
    advance(l,3,4)
    l('hold').fill('1')
    l('rest').fill('2')
    advance(l,4,5)
    l('limit').select_option('time')
    l('minutes').fill('0')
    l('seconds').fill('3')
    advance(l,5,6)
    assert l('record').is_hidden()
    l('guide').select_option('rest')
    advance(l,6,7)
    assert l('current').inner_text()=='B3' and l('future').inner_text()=='H3'
    layouts(p,l)
    p.wait_for_function("UTSpokenCount.ready('ja')")
    l('start').tap()
    p.locator('.lt-board[data-phase=count]').wait_for()
    assert l('beats').inner_text() in ('1','2')
    p.locator('.lt-board[data-phase=rest]').wait_for()
    assert l('future').inner_text()=='H3'
    p.locator('.lt-board[data-phase=end]').wait_for()
    log=p.evaluate('audioLog')
    assert len(log['clicks'])==8 and len(log['words'])==2 and log['requests']==0,log
    at=log['clicks'][0]
    assert all(abs(t-at-i*.5)<1e-6 for times in [log['words'],log['clicks']] for i,t in enumerate(times)),log
    assert len(log['voices'])==1,log
    v=log['voices'][0]
    assert abs(v['hz']-442*2**(-10/12))<.01 and abs(v['at']-at-1.6)<1e-5 and abs(v['end']-at-2.3)<1e-5,log
    print('PASS only next concert H3 in rest, silent last rest, exact click / count times',log)
    link=share(p,l)
    q=open_page(browser,link)
    r=item(q)
    assert r('title').inner_text().startswith('⑦')
    assert r('record').is_hidden() and r('guide').input_value()=='rest'
    assert q.evaluate('!audioLog.requests && !audioLog.voices.length && !localStorage.getItem("longtone-settings-v1")')
    q.get_by_text('自由練習にもどる',exact=True).tap()
    assert r('mode').input_value()=='solo'
    q.close()
    p.reload()
    p.locator('#utSplash').wait_for(state='hidden')
    p.locator('[data-screen=technique]').tap()
    p.locator('[data-screen=longtone]').tap()
    assert l('title').inner_text().startswith('①')
    l('reuse').tap()
    assert l('mode').input_value()=='group' and l('title').inner_text().startswith('⑦')
    l('summary').locator('button').nth(5).tap()
    l('guide').select_option('through')
    l('next').tap()
    p.evaluate('audioLog.voices=[];audioLog.clicks=[]')
    l('start').tap()
    p.wait_for_function("audioLog.voices.length===2")
    l('level').evaluate("x=>{x.value=23;x.dispatchEvent(new Event('input'))}")
    p.wait_for_timeout(100)
    assert p.evaluate("Math.abs(reference.gain.value-.23*UTAudio.levels.reference)<.001")
    p.locator('.lt-board[data-phase=end]').wait_for()
    log=p.evaluate('audioLog')
    at=log['clicks'][0]
    assert len(log['voices'])==2 and len(log['clicks'])==8 and log['requests']==0,log
    for v,i in zip(log['voices'],[0,1]):
        assert abs(v['at']-at-[1,1.6][i])<1e-5 and abs(v['end']-at-[1.5,3][i])<1e-5,log
    l('start').tap()
    # Stop on the first painted playing frame. A Playwright round trip and
    # actionability check can take longer than the entire 500 ms note.
    p.wait_for_function('''() => {
        if(!document.querySelector('.lt-board[data-phase=play]')) return false;
        document.querySelector('[data-l=start]').click();
        return true;
    }''')
    assert p.evaluate('audioLog.voices.at(-1).end < audioLog.voices.at(-1).at+.5'),p.evaluate('audioLog')
    l('start').tap()
    p.locator('.lt-board[data-phase=count]').wait_for()
    p.locator('#homeToggle').tap()
    assert p.evaluate('audioLog.voices.at(-1).end < audioLog.voices.at(-1).at')
    print('PASS share / QR / local reuse / continuous envelopes, volume, cancel and leave',log)
    p.close()


def compound(browser):
    p=open_page(browser)
    l=item(p)
    l('instrument').select_option('tenorSax')
    l('next').tap()
    l('type').select_option('sequence')
    l('register').select_option('3')
    for name in ['B','H']:
        l('name').select_option(name)
        l('add').tap()
    l('next').tap()
    l('meter').select_option('6/8')
    l('bpm').fill('120')
    l('next').tap()
    l('hold').fill('1')
    l('restOn').select_option('no')
    advance(l,4,6)
    l('guide').select_option('through')
    l('next').tap()
    assert l('current').inner_text()=='ド5' and l('future').inner_text()=='ド♯5'
    l('metro').tap()
    p.locator('#metroMix1').evaluate("e=>{e.value=75;e.dispatchEvent(new Event('input'))}")
    p.locator('#metroClose').tap()
    p.wait_for_function("UTSpokenCount.ready('ja')")
    l('start').tap()
    p.locator('.lt-board[data-phase=end]').wait_for()
    log=p.evaluate('audioLog')
    assert len(log['clicks'])==8 and len(log['words'])==6 and len(log['voices'])==2,log
    start=log['clicks'][0]
    assert all(abs(at-start-i/2)<1e-6 for times in [log['words'],log['clicks']] for i,at in enumerate(times))
    for i,v in enumerate(log['voices']):
        assert abs(v['at']-start-3-i/2)<1e-6 and abs(v['end']-v['at']-.5)<1e-6
        assert abs(v['hz']-442*2**((i-11)/12))<.01
    assert p.evaluate('audioLog.requests==0')
    print('PASS 6/8 count, continuous without rest, tenor sax written C5 and C-sharp5, concert B3 and H3')
    p.close()


def solo(browser):
    p=open_page(browser)
    l=item(p)
    l('octave').select_option('4')
    l('next').tap()
    l('type').select_option('single')
    l('root').select_option('A')
    advance(l,2,3)
    l('countIn').select_option('0')
    l('next').tap()
    l('hold').fill('2')
    l('restOn').select_option('no')
    advance(l,4,6)
    l('record').select_option('analyze')
    l('next').tap()
    assert l('current').inner_text()=='シ4' and l('concert').inner_text()=='実音 A4'
    p.evaluate('window.deny=true')
    l('start').tap()
    p.get_by_text('マイクが許可されていません。',exact=False).filter(visible=True).wait_for()
    p.evaluate('window.deny=false')
    for i in range(2):
        l('start').tap()
        p.locator('.lt-board[data-phase=play]').wait_for()
        p.wait_for_function('(n)=>document.querySelectorAll(".lt-take").length===n',arg=i+1)
        p.wait_for_function('document.querySelector(".lt-take p").innerText.includes("セント")')
        assert p.evaluate("track.readyState==='ended' && !audioLog.voices.length")
        print('PASS AudioWorklet synthetic A4 take',i+1,p.locator('.lt-take p').first.inner_text())
        p.locator('.lt-take button').first.tap()
        p.wait_for_function('!document.querySelector(".lt-take audio").paused')
        p.locator('.lt-take button').first.tap()
        p.evaluate('fixture.close()')
    link=share(p,l)
    q=open_page(browser,link)
    q.locator('.learning-session').wait_for()
    assert item(q)('record').input_value()=='off' and q.evaluate('audioLog.requests===0')
    q.close()
    l('summary').locator('button').nth(5).tap()
    l('guide').select_option('through')
    l('next').tap()
    l('start').tap()
    p.get_by_text('分析を保留します。',exact=False).filter(visible=True).wait_for()
    assert p.locator('.lt-take').count()==2
    p.locator('#homeToggle').tap()
    assert not p.locator('.lt-take').count() and p.evaluate("track.readyState==='ended'")
    print('PASS recording comparison, no mic from URL, hold analysis with continuous tone, discard on exit')
    p.close()


errors=[]
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
    ensemble(browser)
    compound(browser)
    solo(browser)
    browser.close()
    assert not errors,errors
