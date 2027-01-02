"""Play the home entry. Supply a known 442 Hz tone instead of any real microphone."""
import base64
import json
import wave
import os
import re
from io import BytesIO
from urllib.parse import urlsplit

import zxingcpp
from PIL import Image
from playwright.sync_api import sync_playwright

URL = os.getenv('UT_TEST_URL', 'http://127.0.0.1:8765/')
SIZES = [(320,568), (390,844), (568,320), (844,390), (768,1024), (1024,768), (1280,800), (1920,1080)]
FIXTURE = """
window.audioLog={voices:[],clicks:[],words:[],requests:0,buffers:[]};
window.nodes=[];
window.wavs=[];
const createURL=URL.createObjectURL;
URL.createObjectURL=function(blob){
  if(blob.type==='audio/wav')wavs.push(blob);
  return createURL.call(URL,blob);
};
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
const targets=window.targets=new WeakMap();
AudioNode.prototype.connect=function(out){targets.set(this,out);return connect.apply(this,arguments)};
const start=OscillatorNode.prototype.start,stop=OscillatorNode.prototype.stop;
const records=new WeakMap();
OscillatorNode.prototype.start=function(at) {
  if(at && this.context instanceof AudioContext){
    const event={at,hz:this.frequency.value};
    nodes.push(this);records.set(this,event);audioLog.voices.push(event);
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
  if(at && this.buffer?.duration>=.1 && this.context instanceof AudioContext){
    audioLog.buffers.push({at,length:this.buffer.length,rate:this.buffer.sampleRate});
    nodes.push(this);
  }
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


def practice_screen(l):
    assert l('title').inner_text()=='⑦ 確認'
    assert l('summary').is_visible() and l('summary').locator('button').count()==6
    assert l('stage').is_hidden() and l('review').is_hidden() and l('volume').is_hidden()
    assert '練習画面へ' in l('next').inner_text()
    l('next').tap()
    assert l('setup').is_hidden() and l('board').is_visible()
    assert l('phase').inner_text()=='準備完了' and l('edit').is_enabled()
    assert l('start').inner_text()==('▶ 開始' if l('record').input_value()=='off' else '● 録音して開始')


def navigation(browser):
    p=open_page(browser)
    l=item(p)
    advance(l,1,6)
    l('guide').select_option('rest')
    l('record').select_option('analyze')
    l('next').tap()
    p.locator('#metroOpen').tap()
    assert p.locator('#metroToggle').is_disabled()
    p.locator('#metroClose').tap()

    def measure(name):
        return l(name).evaluate("""el=>{
          const app=document.querySelector('.app'), r=el.getBoundingClientRect();
          const top=document.querySelector('.topbar').getBoundingClientRect().bottom;
          return [Math.round(r.top),Math.round(r.bottom),Math.round(innerHeight-r.bottom),
            app.scrollTop,app.scrollHeight-app.clientHeight,
            r.top>=top && r.height>=44 && r.right<=innerWidth && r.left>=0 &&
            app.scrollWidth<=app.clientWidth && document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===el];
        }""")

    for w,h in SIZES+[(360,640),(375,667)]:
        p.set_viewport_size({'width':w,'height':h})
        p.wait_for_timeout(60)
        confirm=measure('next')
        practice_screen(l)
        start=measure('start')
        print('layout',w,h,'top / bottom / space / scroll / overflow / hit',confirm,start)
        for metrics in [confirm,start]:
            assert metrics[2]>=0 and metrics[3:]==[0,0,True],(w,h,metrics)
        assert not l('summary').is_visible() and l('staff').locator('svg').count()==1
        l('edit').tap()
    assert p.evaluate('!audioLog.requests && !audioLog.voices.length && !audioLog.clicks.length && !wavs.length')
    l('tools').get_by_text('授業提示').tap()
    l('start').wait_for()
    assert l('phase').inner_text()=='準備完了' and p.evaluate('!audioLog.requests && !audioLog.clicks.length')
    p.get_by_text('通常表示にもどる',exact=True).filter(visible=True).tap()
    l('edit').tap()
    # The setting chosen in each of the six rows survives the round trip.
    for step in range(1,7):
        l('summary').locator('button').nth(step-1).tap()
        advance(l,step,7)
    practice_screen(l)
    assert l('record').input_value()=='analyze' and p.evaluate('!audioLog.requests && !audioLog.voices.length')
    p.close()
    print('PASS separate confirmation, six edits, ready without mic or audio, class and metronome')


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
              return ['board','current','future','start','staff','nextStaff','beats'].every(k=>{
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
    l('clef').select_option('bass')
    l('preset').tap()
    assert l('grid').locator('.staff-art.bass').count()==7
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
    practice_screen(l)
    assert l('current').inner_text()=='B3' and l('future').inner_text()=='H3'
    layouts(p,l)
    p.wait_for_function("UTSpokenCount.ready('ja')")
    l('start').tap()
    p.locator('.lt-board[data-phase=count]').wait_for()
    assert l('beats').inner_text() in ('1','2')
    assert l('ticks').locator('i').count()==3 and l('ticks').locator('.lt-major').count()==1
    assert l('cue').inner_text()=='♪ B3'
    p.locator('.lt-board[data-phase=rest]').wait_for()
    assert l('ticks').locator('i').count()==3 and l('ticks').locator('.lt-major').count()==1
    assert l('current').inner_text()=='H3' and l('future').inner_text()==''
    assert l('staff').get_by_role('img',name='H3').count()==1 and not l('nextStaff').locator('svg').count()
    p.locator('.lt-board[data-phase=end]').wait_for()
    assert not l('board').locator('svg').count()
    log=p.evaluate('audioLog')
    assert len(log['clicks'])==8 and len(log['words'])==2 and log['requests']==0,log
    at=log['clicks'][0]
    assert all(abs(t-at-i*.5)<1e-6 for times in [log['words'],log['clicks']] for i,t in enumerate(times)),log
    assert len(log['voices'])==2,log
    for v,midi,a,b in zip(log['voices'],[58,59],[0,1.5],[1,2.5]):
        assert abs(v['hz']-442*2**((midi-69)/12))<.01 and abs(v['at']-at-a)<1e-5 and abs(v['end']-at-b)<1e-5,log
    print('PASS full count and rest, silent last rest, exact click / count times',log)
    link=share(p,l)
    q=open_page(browser,link)
    r=item(q)
    assert r('title').inner_text().startswith('⑦')
    assert r('record').is_hidden() and r('guide').input_value()=='rest'
    assert q.evaluate('!audioLog.requests && !audioLog.voices.length && !localStorage.getItem("longtone-settings-v1")')
    practice_screen(r)
    r('edit').tap()
    assert q.evaluate('!audioLog.requests && !audioLog.clicks.length && !localStorage.getItem("longtone-settings-v1")')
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
    practice_screen(l)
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
        assert abs(v['at']-at-[0,1.5][i])<1e-5 and abs(v['end']-at-[1.5,3][i])<1e-5,log
    l('start').tap()
    # Stop on the first painted playing frame. A Playwright round trip and
    # actionability check can take longer than the entire 500 ms note.
    p.wait_for_function('''() => {
        if(!document.querySelector('.lt-board[data-phase=play]')) return false;
        document.querySelector('[data-l=start]').click();
        return true;
    }''')
    assert p.evaluate('audioLog.voices.at(-1).end < audioLog.voices.at(-1).at+1.5'),p.evaluate('audioLog')
    l('start').tap()
    p.locator('.lt-board[data-phase=count]').wait_for()
    p.locator('#homeToggle').tap()
    assert p.evaluate('audioLog.voices.at(-1).end < audioLog.voices.at(-1).at+1.5')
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
    practice_screen(l)
    assert l('current').inner_text()=='ド5' and l('future').inner_text()=='ド♯5'
    assert l('board').get_by_role('img').count()==2
    l('metro').tap()
    p.locator('#metroMix1').evaluate("e=>{e.value=75;e.dispatchEvent(new Event('input'))}")
    p.locator('#metroClose').tap()
    p.wait_for_function("UTSpokenCount.ready('ja')")
    l('start').tap()
    p.locator('.lt-board[data-phase=end]').wait_for()
    assert not l('board').locator('svg').count()
    log=p.evaluate('audioLog')
    assert len(log['clicks'])==8 and len(log['words'])==6 and len(log['voices'])==2,log
    start=log['clicks'][0]
    assert all(abs(at-start-i/2)<1e-6 for times in [log['words'],log['clicks']] for i,at in enumerate(times))
    for i,v in enumerate(log['voices']):
        assert abs(v['at']-start-[0,3.5][i])<1e-6 and abs(v['end']-start-3.5-i/2)<1e-6
        assert abs(v['hz']-442*2**((i-11)/12))<.01
    assert p.evaluate('audioLog.requests==0')
    print('PASS 6/8 count, continuous without rest, tenor sax written C5 and C-sharp5, concert B3 and H3')
    p.close()


def compare_playback(p,box):
    # AudioContext reservations, not a mock media clock. Start each scope at
    # its head and check both the count-in exclusion and the silent rests.
    for scope in ['この音','全体']:
        for kind in ['自分の演奏','基準音','同時再生']:
            box.locator('.lt-begin').tap()
            p.evaluate("audioLog.voices=[];audioLog.buffers=[];nodes=[]")
            box.get_by_role('button',name=scope+'・'+kind).tap()
            p.wait_for_function("document.querySelector('.lt-seek').value>.025")
            log=p.evaluate('audioLog')
            voices,buffers=log['voices'],log['buffers']
            assert len(buffers)==int(kind!='基準音'),log
            assert len(voices)==(0 if kind=='自分の演奏' else 2 if scope=='全体' else 1),log
            if buffers:
                assert buffers[0]['length']/buffers[0]['rate']==(2 if scope=='全体' else .75)
            for i,v in enumerate(voices):
                assert abs(v['end']-v['at']-.75)<1e-6 and v['hz']==442,log
                assert abs(v['at']-voices[0]['at']-i)<1e-6
            if kind=='同時再生':
                assert voices[0]['at']==buffers[0]['at']
                assert p.evaluate('nodes[0].context===nodes[1].context')
            if kind=='同時再生' and scope=='全体':
                box.locator('.lt-mix summary').tap()
                for key,level in [('voice',.44),('guide',.18)]:
                    fader=box.locator('[data-mix='+key+']')
                    for val in [0,100,25]:
                        fader.evaluate("(el,v)=>{el.value=v;el.dispatchEvent(new Event('input'))}",val)
                        p.wait_for_function("""([k,v])=>Math.abs(targets.get(targets.get(nodes[k])).gain.value-v)<.002""",
                                            arg=[0 if key=='voice' else 1,val*level/100])
                box.locator('.lt-mix summary').tap()
            if scope=='全体' and kind=='同時再生':
                p.wait_for_function("document.querySelector('.lt-stop').disabled")
                assert box.locator('.lt-controls span').inner_text()=='再生完了'
            else:
                box.locator('.lt-stop').tap()
    # A rapid mode switch while reading the Blob must not revive stale sources.
    p.evaluate("""()=>{
      audioLog.buffers=[];audioLog.voices=[];
      const group=document.querySelector('.lt-sources');
      for(let i=0;i<12;i++)group.children[i%3].click();
      group.children[1].click();
    }""")
    p.wait_for_function("document.querySelector('.lt-seek').value>.03")
    assert not p.evaluate("audioLog.buffers.length")
    box.locator('select').select_option('1')
    assert box.locator('.lt-stop').is_disabled()
    # Compare the downloaded file byte-for-byte with the capture Blob created
    # before any replay or mixer operation.
    with p.expect_download() as event:
        box.locator('a').tap()
    raw=event.value.path().read_bytes()
    with wave.open(BytesIO(raw)) as wav:
        assert wav.getnchannels()==1 and wav.getsampwidth()==2
        assert wav.getnframes()==2*wav.getframerate()
    assert p.evaluate("""async s=>{
      const original=new Uint8Array(await wavs[0].arrayBuffer()), downloaded=atob(s);
      return downloaded.length===original.length && original.every((n,i)=>n===downloaded.charCodeAt(i));
    }""",base64.b64encode(raw).decode())
    print('PASS six playback paths, one clock, live gains, rapid switches, natural end and original WAV')


def observe_capture(p):
    # The real-time browser can drop input quanta. Observe only frame ranges
    # independently of the app, so we can verify both gaps and complete notes.
    p.evaluate("""()=>{
      window.captured=[];
      window.AudioWorkletNode=class extends AudioWorkletNode {
        constructor(...args){
          super(...args);
          window.captured=[];
          window.captureRate=this.context.sampleRate;
          this.port.addEventListener('message',({data:m})=>{
            if(m.data)captured.push([m.frame,m.frame+m.data.length]);
          });
        }
      };
    }""")


def capture_coverage(p, count_in=0):
    rate,blocks,origin=p.evaluate('[captureRate,captured,audioLog.clicks[0]]')
    first=round((origin+count_in)*rate)
    received=bytearray(rate*2)
    for start,end in blocks:
        lo=max(0,start-first)
        hi=min(len(received),end-first)
        if hi>lo:
            received[lo:hi]=bytes([1])*(hi-lo)
    return rate,received


def guided_recording(browser):
    p=open_page(browser)
    observe_capture(p)
    l=item(p)
    l('next').tap()
    l('type').select_option('single')
    l('octave').select_option('4')
    l('grid').locator('button').nth(6).tap()
    l('next').tap()
    l('meter').select_option('2/4')
    l('bpm').fill('240')
    l('countIn').select_option('2')
    l('next').tap()
    l('hold').fill('3')
    l('rest').fill('1')
    l('next').tap()
    l('rounds').fill('2')
    l('next').tap()
    l('guide').select_option('rest')
    l('record').select_option('analyze')
    l('next').tap()
    practice_screen(l)
    l('start').tap()
    p.wait_for_function('document.querySelector(".lt-seek")?.max>0')
    # Full WAV includes two 250 ms rests, but not the one-second count-in.
    assert abs(float(p.locator('.lt-seek').first.get_attribute('max'))-2)<.001
    assert p.locator('.lt-take select option').count()==2
    box=p.locator('.lt-take')
    p.wait_for_function("!document.querySelector('.lt-progress').textContent.includes('準備中')")
    assert box.locator('.lt-rests').count()==1 and 'お手本' in box.inner_text()
    log=p.evaluate('audioLog')
    origin=log['clicks'][0]
    rate,received=capture_coverage(p,1)
    valid=[all(received[i*rate:i*rate+round(.75*rate)]) for i in range(2)]
    assert any(valid),p.evaluate('captured')
    assert ('欠落' in box.locator('.lt-progress').inner_text())==(not all(valid))
    for cls in ['.lt-frames','.lt-amplitude']:
        paths=box.locator(cls).get_attribute('d').split('M')[1:]
        # No path may enter either rest or cross a note boundary.
        spans=[list(map(float,re.findall(r'(?:^|L)([0-9.]+) ',path))) for path in paths]
        assert all(any(39+i*156<=min(xs)<=max(xs)<=39+i*156+117 for i in range(2)) for xs in spans)
        assert [any(39+i*156<=xs[0]<=39+i*156+117 for xs in spans) for i in range(2)]==valid
    assert len(log['voices'])==2,log
    for v,a,b in zip(log['voices'],[0,1.75],[1,2]):
        assert abs(v['at']-origin-a)<1e-5 and abs(v['end']-origin-b)<1e-5,log
    def seek(fraction, duration):
        svg=box.locator('svg')
        rect=svg.bounding_box()
        svg.tap(position={'x':(39+312*fraction)*rect['width']/360,'y':rect['height']/2})
        assert abs(float(box.locator('.lt-seek').input_value())-fraction*duration)<.02
        assert abs(float(box.locator('[data-play-cursor]').get_attribute('x1'))-39-312*fraction)<3
    seek(.45,2)  # Rest.
    assert '休息' in box.locator('.lt-position strong').inner_text()
    full=box.get_by_role('button',name='全体に戻る')
    def restored():
        assert box.locator('.lt-stop').is_disabled() and full.is_disabled()
        assert box.locator('.lt-controls span').inner_text()=='停止'
        assert box.locator('.lt-seek').input_value()=='0'
        assert float(box.locator('.lt-seek').get_attribute('max'))==2
        assert box.locator('.lt-rests').count()==1
        assert box.locator('svg').text_content().endswith('0:00.000:01.000:02.00')
        assert box.locator('[data-span="0"]').get_attribute('aria-pressed')=='true'
    before=p.evaluate('nodes.length')
    box.locator('.lt-focus').tap()
    assert box.locator('svg').text_content().endswith('0:00.75')
    full.tap()
    restored()
    assert p.evaluate('nodes.length')==before
    box.locator('select').select_option('1')
    assert box.locator('.lt-seek').input_value()=='0'
    assert float(box.locator('.lt-seek').get_attribute('max'))==.75
    assert box.locator('.lt-stop').is_disabled()
    box.get_by_role('button',name='この音・自分の演奏').tap()
    assert float(box.locator('.lt-seek').get_attribute('max'))==.75
    p.wait_for_function("document.querySelector('.lt-seek').value>.05")
    assert box.locator('.lt-rests').count()==0
    assert box.locator('.lt-position strong').inner_text()=='第2音のみ'
    box.locator('.lt-stop').tap()
    seek(.5,.75)
    assert '0:01.3' in box.locator('.lt-position span').inner_text()
    box.locator('[data-span="10"]').tap()
    box.get_by_role('button',name='この音・同時再生').tap()
    full.tap()
    restored()
    box.locator('select').select_option('1')
    box.get_by_role('button',name='全体・自分の演奏').tap()
    assert float(box.locator('.lt-seek').get_attribute('max'))==2
    box.locator('.lt-seek').evaluate("a=>{a.value=1.5;a.dispatchEvent(new Event('input'))}")
    assert box.locator('.lt-stop').is_disabled()
    # Subtracting the AudioContext origin can leave a fractional ulp in the
    # duration. Check the cursor to within one recorded sample, not as text.
    p.wait_for_function("""()=>Math.abs(Number(document.querySelector(
        '[data-l=review] [data-play-cursor]').getAttribute('x1'))-273)<312/(2*captureRate)""")
    assert box.locator('select').input_value()=='1' and '第2音' in box.locator('.lt-position strong').inner_text()
    assert box.locator('.lt-rests').count()==1
    compare_playback(p,box)
    print('PASS whole and selected time, bidirectional cursor and rest gaps')
    p.evaluate('fixture.close()')
    l('edit').tap()
    l('summary').locator('button').nth(5).tap()
    l('guide').select_option('through')
    l('record').select_option('off')
    l('next').tap()
    practice_screen(l)
    p.evaluate("audioLog.voices=[];audioLog.clicks=[]")
    l('start').tap()
    p.locator('.lt-board[data-phase=end]').wait_for()
    log=p.evaluate('audioLog')
    assert len(log['voices'])==1,log
    v=log['voices'][0]
    assert abs(v['at']-log['clicks'][0])<1e-6 and abs(v['end']-v['at']-2.75)<1e-6,log
    model=p.locator('.lt-take').first
    assert model.locator('a').is_hidden() and model.locator('[data-play=both]').first.is_disabled()
    model.get_by_role('button',name='全体・基準音').tap()
    p.wait_for_function('audioLog.voices.length===3')
    assert p.evaluate('audioLog.requests===1') and p.locator('.lt-take').count()==2
    l('edit').tap()
    assert model.locator('.lt-stop').is_disabled() and l('review').is_hidden()
    practice_screen(l)
    assert p.locator('.lt-take:visible').count()==2 and p.evaluate('audioLog.requests===1')
    print('PASS count 2 bars, 250 ms preview, 2 s take / .75 s slice, single 2.75 s unison voice')
    p.close()


def retake(browser):
    p=open_page(browser)
    bad=[]
    p.on('request',lambda r:bad.append((r.method,r.url)) if
         r.method!='GET' or urlsplit(r.url).netloc not in ('',urlsplit(URL).netloc) else None)
    l=item(p)
    l('next').tap()
    l('type').select_option('single')
    l('octave').select_option('4')
    l('grid').locator('button').nth(6).tap()
    l('next').tap()
    l('countIn').select_option('0')
    l('bpm').fill('137')
    l('next').tap()
    l('hold').fill('2')
    l('restOn').select_option('no')
    l('next').tap()
    l('limit').select_option('time')
    l('minutes').fill('0')
    l('seconds').fill('1')
    l('next').tap()
    l('record').select_option('record')
    for hz in ('440','442'):
        l('pitch').select_option(hz)
        l('next').tap()
        practice_screen(l)
        l('start').tap()
        p.locator('.lt-take h4').first.filter(has_text='A='+hz).wait_for()
        p.evaluate('fixture.close()')
        if hz=='440':
            l('edit').tap()
            l('summary').locator('button').nth(5).tap()
    before=p.evaluate('JSON.stringify(localStorage)')
    assert 'tone-reference-hz' not in before and '"pitch"' not in before
    for i,hz in enumerate((442,440)):
        card=p.locator('.lt-take').nth(i)
        assert '記譜 シ4 → 実音 A4' in card.locator('.lt-target').inner_text()
        assert str(hz)+'.00 Hz' in card.locator('.lt-target').inner_text()
        p.evaluate('audioLog.voices=[]; audioLog.buffers=[]')
        card.get_by_role('button',name='全体・同時再生').tap()
        p.wait_for_function("audioLog.voices.length===2")
        v1,v2=p.evaluate('audioLog.voices')
        rate=p.evaluate('audioLog.buffers[0].rate')
        assert v1['hz']==v2['hz']==hz and v1['end']==v2['at']
        assert abs(v2['at']-v1['at']-120/137)<1/rate
        assert abs(v2['end']-v1['at']-1)<1e-6
        assert p.locator('.lt-take').nth(1-i).locator('.lt-stop').is_disabled()
    assert p.evaluate('JSON.stringify(localStorage)')==before and not bad,bad
    card.locator('.lt-retry').tap()
    p.locator('.lt-board[data-phase=play]').wait_for()
    assert l('pitch').input_value()=='440' and l('record').input_value()=='record'
    assert p.evaluate("[...document.querySelectorAll('.lt-stop')].every(x=>x.disabled)")
    p.wait_for_timeout(270)
    l('start').tap()
    p.wait_for_function("wavs.length===3 && document.querySelector('.lt-take h4').innerText.includes('440')")
    card=p.locator('.lt-take').first
    length=float(card.locator('.lt-seek').get_attribute('max'))
    assert .1<length<1 and p.locator('.lt-take').count()==2,length
    p.evaluate('audioLog.voices=[];audioLog.buffers=[]')
    card.get_by_role('button',name='全体・同時再生').tap()
    p.wait_for_function('audioLog.voices.length>0')
    v=p.evaluate('audioLog.voices[0]')
    assert v['hz']==440 and abs(v['end']-v['at']-length)<1e-6
    card.locator('.lt-delete').tap()
    assert p.locator('.lt-take').count()==1 and '442' in card.locator('h4').inner_text()
    p.evaluate('fixture.close()')
    # In this mode the metronome's main button starts the exercise. It
    # must cancel the review before requesting the microphone again.
    card.get_by_role('button',name='全体・同時再生').tap()
    p.wait_for_function("document.querySelector('.lt-seek').value>.02")
    l('metro').tap()
    p.locator('#metroToggle').tap()
    assert card.locator('.lt-stop').is_disabled()
    p.wait_for_function("wavs.length===4 && document.querySelectorAll('.lt-take').length===2")
    p.once('dialog',lambda d:d.accept())
    p.locator('.lt-clear').tap()
    assert not p.locator('.lt-take').count() and not bad,bad
    print('PASS B-flat instrument, 440/442, 137 BPM timed clipping, retry, early stop, no writes/uploads and deletion')
    p.close()


def late_note(browser):
    # Record for 36 seconds through the normal controls. A 12-second note can
    # actually be magnified to 10 seconds even after selecting just that note.
    p=open_page(browser)
    l=item(p)
    l('next').tap()
    l('type').select_option('single')
    l('octave').select_option('4')
    l('grid').locator('button').nth(6).tap()
    l('next').tap()
    l('bpm').fill('120')
    l('countIn').select_option('0')
    l('next').tap()
    l('hold').fill('24')
    l('rest').fill('12')
    l('next').tap()
    l('rounds').fill('2')
    l('next').tap()
    l('guide').select_option('off')
    l('record').select_option('analyze')
    l('next').tap()
    practice_screen(l)
    l('start').tap()
    cards=p.locator('.lt-take')
    cards.first.locator('.lt-seek').wait_for(timeout=65000)
    p.evaluate('fixture.close()')
    cards.first.locator('.lt-retry').tap()
    p.locator('.lt-board[data-phase=play]').wait_for()
    p.wait_for_timeout(2200)
    l('start').tap()
    cards.nth(1).wait_for()
    p.evaluate('fixture.close()')
    p.wait_for_function("""()=>[...document.querySelectorAll('.lt-progress')].every(
      el=>!el.textContent.includes('準備中'))""",timeout=15000)
    other,card=cards.first,cards.nth(1)
    other.locator('.lt-focus').tap()
    other.locator('.lt-seek').press('End')
    for box,voice,guide in [(other,'23','32'),(card,'61','41')]:
        box.locator('.lt-mix summary').tap()
        box.locator('[data-mix=voice]').fill(voice)
        box.locator('[data-mix=guide]').fill(guide)
    def state(box):
        return box.evaluate("""box=>[box.querySelector('a').href,
          box.querySelector('svg').innerHTML,box.querySelector('.lt-position').innerText,
          box.querySelector('.lt-stop').disabled,box.querySelector('.lt-controls span').innerText,
          ...[...box.querySelectorAll('input,select')].map(e=>[e.value,e.max])]""")
    before,original=state(other),state(card)
    assert original[3] and '0:36.00' in original[2]
    assert card.locator('.lt-rests').count()==1
    for index in (1,0,1):
        if index:
            card.locator('.lt-notes').select_option('1')
        else:
            card.locator('.lt-focus').tap()
        card.locator('[data-span="10"]').tap()
        if index:
            assert card.locator('svg').text_content().endswith('0:18.000:23.000:28.00')
        assert float(card.locator('.lt-seek').get_attribute('max'))==12
        card.get_by_role('button',name='この音・同時再生').tap()
        p.wait_for_function("document.querySelectorAll('.lt-seek')[1].value>.05")
        starts=p.evaluate('nodes.length')
        card.locator('.lt-full').tap()
        p.wait_for_timeout(180)
        assert p.evaluate('nodes.length')==starts
        assert state(other)==before
        assert state(card)==original
        assert card.locator('svg').text_content().endswith('0:00.000:18.000:36.00')
        assert float(card.locator('.lt-seek').get_attribute('max'))==36
        assert card.locator('.lt-seek').input_value()=='0'
    print('PASS 36 s actual capture, 18–30 s note, 10 s zoom, silent return, two independent mixes and takes')
    p.close()


def render_mix(p):
    # Render the production transport with isolated original tones and a
    # fixed audio clock. Record and guide should sum sample by sample.
    for rate in [44100,48000]:
        result=p.evaluate("""async rate=>{
          const {transport}=await import('./technique/longtone/playback.mjs?v='+document.querySelector('meta[name=app-version]').content);
          const data=Int16Array.from({length:rate*2},(_,i)=>Math.round(15000*Math.sin(2*Math.PI*315*i/rate)));
          data.fill(0,rate*.35,rate*.38);
          const blob=new Blob([new Uint8Array(44),data]);
          const rows=[{start:0,end:.5,note:{midi:69}},{start:1,end:1.75,note:{midi:69}}];
          const take={rate,blob,rows,hz:440,settings:{instrument:'C'},mix:{voice:100,guide:100},box:document.body};
          async function render(kind,from=0,to=2){
            const off=new OfflineAudioContext(1,Math.round(2.2*rate),rate);
            const ctx={state:'running',currentTime:0,addEventListener(){},removeEventListener(){},
              createGain:()=>off.createGain(),createBuffer:(...a)=>off.createBuffer(...a),createBufferSource:()=>off.createBufferSource()};
            const api={reviewActive(){},audibleTime:()=>0,reviewAudio:()=>({ctx,output:off.destination,levels:UTAudio.levels}),
              oscillator:(m,i,hz)=>{const osc=off.createOscillator();osc.frequency.value=hz;return osc}};
            const player=transport(api,()=>false);
            await new Promise((res,rej)=>player.start(take,kind,from,to,()=>{},msg=>{if(msg==='再生中')res();if(msg.startsWith('再生が'))rej(Error(msg))}));
            const samples=(await off.startRendering()).getChannelData(0);player.stop();return samples;
          }
          const [d,g,m,s]=await Promise.all([render('voice'),render('guide'),render('both'),render('guide',.8,1.4)]);
          function peak(x,a,b){let max=0;for(let i=Math.round((a+.065)*rate);i<Math.round((b+.065)*rate);i++)max=Math.max(max,Math.abs(x[i]));return max}
          const err=peak(m.map((v,i)=>v-d[i]-g[i]),0,2);
          const silent=Math.max(peak(g,.51,.99),peak(g,1.76,2),peak(s,0,.19),peak(s,.61,.9),peak(d,.351,.379));
          const audible=Math.min(peak(g,.35,.38),peak(s,.21,.5),peak(d,.51,.99));
          return {rate,err,silent,audible,max:peak(m,0,2)};
        }""",rate)
        assert result['err']<.000001 and result['silent']==0 and result['audible']>.15,result
        print('PASS offline PCM mix, gap, rest and seek',result)


def long_review(browser):
    # Replace the capture result only. The normal UI, analysis code, synth,
    # Web Audio routing and four-second playback reads all remain in use.
    if urlsplit(URL).hostname not in ('localhost','127.0.0.1'):
        return
    p=browser.new_page(viewport={'width':320,'height':568},has_touch=True,service_workers='block')
    p.on('pageerror',lambda error: errors.append(str(error)))
    p.add_init_script(FIXTURE)
    fixture="""
      window.reads=[];
      const read=Blob.prototype.arrayBuffer;
      Blob.prototype.arrayBuffer=function(){reads.push(this.size);return read.call(this)};
      practiceCapture.finishCapture=async input=>{
        input.release();
        const rate=48000, n=600*rate;
        const block=Int16Array.from({length:rate},(_,i)=>8000*Math.sin(2*Math.PI*440*i/rate));
        const blob=new Blob([pcm16Header(n,rate),...Array(600).fill(block)],{type:'audio/wav'});
        return {blob,rate,duration:600,merged:[[0,rate],[rate+128,n]]};
      };
    """
    def inject(route):
        res=route.fetch()
        marker='function configureExercise('
        assert res.text().count(marker)==1
        route.fulfill(response=res,body=res.text().replace(marker,fixture+marker))
    p.route(URL,inject)
    p.goto(URL)
    render_mix(p)
    p.locator('#utSplash').wait_for(state='hidden')
    p.locator('#homePanel [data-screen=technique]').tap()
    p.locator('#techniquePanel [data-screen=longtone]').tap()
    l=item(p)
    advance(l,1,3)
    l('bpm').fill('240')
    l('countIn').select_option('0')
    l('next').tap()
    l('hold').fill('1')
    l('restOn').select_option('no')
    l('next').tap()
    l('limit').select_option('free')
    l('next').tap()
    l('record').select_option('record')
    l('next').tap()
    practice_screen(l)
    l('start').tap()
    p.locator('.lt-board[data-phase=play]').wait_for()
    l('start').tap()
    card=p.locator('.lt-take')
    card.locator('.lt-amplitude').wait_for(state='attached')
    p.wait_for_function("document.querySelector('.lt-progress').textContent.includes('1音あります')")
    assert p.evaluate("Math.max(...reads)<=48000*8*2")
    assert card.locator('select').first.locator('option').count()==24
    card.locator('[data-span="30"]').tap()
    assert '0:30.00' in card.locator('svg').text_content()
    card.locator('[data-span="10"]').tap()
    seek=card.locator('.lt-seek')
    seek.evaluate("a=>{a.value=9.55;a.dispatchEvent(new Event('input'))}")
    p.evaluate('reads=[];audioLog.buffers=[];audioLog.voices=[]')
    card.get_by_role('button',name='全体・同時再生').tap()
    p.wait_for_function("document.querySelector('.lt-chart svg').textContent.includes('0:20.00')")
    p.wait_for_function("audioLog.buffers.length>=2")
    chunks=p.evaluate('audioLog.buffers')
    assert abs(chunks[1]['at']-chunks[0]['at']-4)<1e-6
    assert p.evaluate("Math.max(...reads)<=48000*4*2")
    assert p.evaluate("audioLog.voices.length<=34")
    p.evaluate("nodes.at(-1).context.dispatchEvent(new Event('sinkchange'))")
    assert card.locator('.lt-stop').is_disabled()
    card.locator('select').first.select_option('2300')
    card.locator('.lt-notes').select_option('2399')
    assert float(seek.input_value())==0 and float(seek.get_attribute('max'))==.25
    assert '9:59.75' in card.locator('svg').text_content()
    assert '10:00.00' in card.locator('svg').text_content()
    card.get_by_role('button',name='この音・同時再生').tap()
    p.wait_for_function("document.querySelector('.lt-controls span').textContent==='再生完了'")
    assert p.evaluate('audioLog.buffers.at(-1).length===12000')
    card.locator('.lt-full').tap()
    assert float(seek.input_value())==0 and float(seek.get_attribute('max'))==600
    assert card.locator('svg').text_content().endswith('0:00.005:00.0010:00.00')
    assert card.locator('.lt-stop').is_disabled()
    # Chromium can retain a disconnected click target. Keep it explicitly
    # and verify the original recording is still eligible for collection.
    p.evaluate("""()=>{
      window.lastDelete=document.querySelector('.lt-delete');
      window.originalWav=new WeakRef(wavs[0]);
      wavs.length=0;
    }""")
    card.locator('.lt-delete').tap()
    assert not p.locator('.lt-take').count()
    p.request_gc()
    assert p.evaluate("!lastDelete.isConnected && !originalWav.deref()")
    print('PASS synthetic 10 min, 2400 notes, 48 kHz, bounded reads, clock, zoom, output change and last note')
    p.close()


def solo(browser):
    p=open_page(browser)
    observe_capture(p)
    l=item(p)
    l('next').tap()
    l('type').select_option('single')
    l('octave').select_option('4')
    l('grid').locator('button').nth(6).tap()
    assert l('high').is_hidden() and l('root').is_hidden()
    advance(l,2,3)
    l('countIn').select_option('0')
    l('next').tap()
    l('hold').fill('2')
    l('restOn').select_option('no')
    advance(l,4,6)
    l('record').select_option('analyze')
    l('next').tap()
    practice_screen(l)
    assert l('current').inner_text()=='シ4' and l('concert').inner_text()=='実音 A4'
    p.evaluate('window.deny=true')
    l('start').tap()
    p.get_by_text('マイクが許可されていません。',exact=False).filter(visible=True).wait_for()
    p.evaluate('window.deny=false')
    for i in range(2):
        p.evaluate('audioLog.clicks=[]')
        l('start').tap()
        p.locator('.lt-board[data-phase=play]').wait_for()
        p.wait_for_function('(n)=>document.querySelectorAll(".lt-take").length===n',arg=i+1)
        p.wait_for_function("!document.querySelector('.lt-progress').textContent.includes('準備中')")
        complete=all(capture_coverage(p)[1])
        result=p.locator('.lt-take p').first.inner_text()
        assert ('セント' if complete else '録音に欠落') in result,result
        assert p.locator('.lt-take').first.locator('.lt-frames').count()==int(complete)
        assert p.evaluate("track.readyState==='ended' && !audioLog.voices.length")
        print('PASS AudioWorklet synthetic A4 take',i+1,p.locator('.lt-take p').first.inner_text())
        p.locator('.lt-take button').first.tap()
        p.wait_for_function('document.querySelector(".lt-seek").value>.03')
        p.locator('.lt-stop').first.tap()
        p.evaluate('fixture.close()')
    for w,h in SIZES:
        p.set_viewport_size({'width':w,'height':h})
        assert p.evaluate("""()=>[...document.querySelectorAll('.lt-take')].every(b=>{
          const r=b.getBoundingClientRect();
          return r.left>=0 && r.right<=innerWidth+1 && b.scrollWidth<=b.clientWidth+1 &&
            b.querySelector('svg').getBoundingClientRect().width>200;
        })"""),(w,h)
    for i,label in [(1,'前回'),(0,'今回')]:
        card=p.locator('.lt-take').nth(i)
        assert label in card.locator('h4').inner_text()
        card.get_by_role('button',name='全体・同時再生').tap()
        p.wait_for_function("""i=>[...document.querySelectorAll('.lt-take')].every(
            (a,j)=>i===j?!a.querySelector('.lt-stop').disabled && a.querySelector('.lt-seek').value>.04:
            a.querySelector('.lt-stop').disabled)""",arg=i)
    l('zoom').tap()
    assert p.evaluate("[...document.querySelectorAll('.lt-stop')].every(a=>a.disabled)")
    l('zoom').tap()
    print('PASS two takes, exclusive playback, zoom pause and eight review viewports')
    link=share(p,l)
    q=open_page(browser,link)
    q.locator('.learning-session').wait_for()
    assert item(q)('record').input_value()=='off' and q.evaluate('audioLog.requests===0')
    q.close()
    l('edit').tap()
    l('summary').locator('button').nth(5).tap()
    l('guide').select_option('through')
    l('next').tap()
    practice_screen(l)
    p.evaluate('audioLog.clicks=[]')
    l('start').tap()
    p.locator('.lt-take').first.get_by_text('分析を保留します。',exact=False).wait_for()
    p.locator('.lt-take').first.get_by_role('button',name='この音・同時再生').tap()
    p.wait_for_function("document.querySelector('.lt-seek').value>.02")
    p.locator('.lt-stop').first.tap()
    p.wait_for_function("!document.querySelector('.lt-progress').textContent.includes('準備中')")
    complete=all(capture_coverage(p)[1])
    assert p.locator('.lt-take').first.locator('.lt-amplitude').count()==int(complete)
    assert ('録音に欠落' in p.locator('.lt-take p').first.inner_text())!=complete
    assert not p.locator('.lt-take').first.locator('.lt-frames').count()
    p.evaluate('fixture.close()')
    l('edit').tap()
    l('summary').locator('button').nth(5).tap()
    l('guide').select_option('off')
    l('record').select_option('record')
    l('next').tap()
    practice_screen(l)
    # Lose one block within the note. A missing level must not imply a
    # failed pitch analysis when the student chose recording only.
    p.evaluate("""()=>{
      window.AudioWorkletNode=class extends AudioWorkletNode {
        constructor(...args){
          super(...args);
          const at=this.context.currentTime+.5;
          this.port.addEventListener('message',e=>{
            if(e.data.data && !window.dropped && e.data.frame>=at*this.context.sampleRate) {
              window.dropped=true;
              e.stopImmediatePropagation();
            }
          });
        }
      };
    }""")
    l('start').tap()
    p.locator('.lt-take').first.get_by_text('音程の分析なし',exact=False).wait_for()
    assert p.evaluate('window.dropped') and '録音に欠落' in p.locator('.lt-take p').first.inner_text()
    assert not p.locator('.lt-take').first.locator('.lt-amplitude').count()
    assert not p.locator('.lt-take .lt-frames').count()
    assert p.locator('.lt-take').count()==2
    p.locator('.lt-take').first.get_by_role('button',name='全体・同時再生').tap()
    p.wait_for_function("document.querySelector('.lt-seek').value>.04")
    p.evaluate("window.lastPlayer=document.querySelector('.lt-stop')")
    p.locator('#homeToggle').tap()
    assert not p.locator('.lt-take').count() and p.evaluate("track.readyState==='ended' && lastPlayer.disabled && !lastPlayer.isConnected")
    print('PASS recording comparison, no mic from URL, hold analysis with continuous tone, discard on exit')
    p.close()


def staff_range(browser):
    p=open_page(browser)
    l=item(p)
    l('next').tap()
    assert l('root').is_hidden() and l('preview').text_content().count('→')==24
    assert l('grid').locator('.staff-art.treble').count()==7
    assert l('grid').locator('[aria-pressed=true]').inner_text().startswith('ド4')
    # Pick above the current upper bound, then correct it explicitly.
    l('octave').select_option('5')
    l('grid').locator('button').nth(1).tap()
    l('next').tap()
    assert '最低音' in l('rangeError').inner_text() and l('title').inner_text().startswith('②')
    l('octave').select_option('4')
    l('acc').locator('[data-acc="4"]').tap()
    l('grid').locator('button').first.tap()
    assert 'ド♯4' in l('low').inner_text() and 'H3' in l('low').inner_text()
    l('high').tap()
    l('octave').select_option('4')
    l('acc').locator('[data-acc="4"]').tap()
    l('grid').locator('button').first.tap()
    l('type').select_option('major')
    l('root').select_option('B')
    l('next').tap()
    assert '音階の音がありません' in l('rangeError').inner_text()
    assert l('scale').is_hidden() and not l('score').locator('svg').count()
    l('type').select_option('chromatic')
    l('high').tap()
    l('acc').locator('[data-acc="3"]').tap()
    l('grid').locator('button').nth(2).tap()
    l('direction').select_option('up')
    assert l('preview').text_content()=='ド♯4（H3） → レ4（C4） → レ♯4（Cis4） → ミ4（D4）'
    advance(l,2,3)
    l('bpm').fill('')
    l('prev').tap()
    advance(l,2,3)
    l('bpm').fill('120')
    l('countIn').select_option('0')
    l('next').tap()
    l('hold').fill('1')
    l('rest').fill('2')
    advance(l,4,6)
    l('guide').select_option('rest')
    l('next').tap()
    link=share(p,l)
    q=open_page(browser,link)
    assert item(q)('all').text_content()==l('all').text_content()
    assert q.evaluate("!localStorage.getItem('longtone-settings-v1')")
    q.close()
    practice_screen(l)
    l('zoom').tap()
    p.evaluate("""()=>{
      window.frames=[];
      const get=id=>document.querySelector('[data-l='+id+']');
      const board=get('board');
      const read=id=>{
        const el=get(id),svg=el.firstElementChild;
        const {x,y,width,height}=el.getBoundingClientRect();
        return [svg?.ariaLabel||'',svg?.getAttribute('viewBox'),x,y,width,height];
      };
      new MutationObserver(()=>frames.push([board.dataset.phase,read('staff'),read('nextStaff'),get('cue').textContent,get('nowLabel').textContent]))
        .observe(board,{childList:true,subtree:true,attributes:true,attributeFilter:['data-phase']});
    }""")
    l('start').tap()
    p.locator('.lt-board[data-phase=end]').wait_for()
    frames=p.evaluate('frames')
    assert len({tuple(a[2:]) for _,a,_,_,_ in frames})==1
    assert len({tuple(b[2:]) for _,_,b,_,_ in frames})==1
    assert len({n[1] for _,a,b,_,_ in frames for n in (a,b) if n[0]})==1
    for phase,a,b,cue,label in frames:
        if phase=='rest' and a[0]:
            assert label=='次に演奏する音'
        if cue.startswith('♪'):
            assert phase=='rest' and cue=='♪ '+{'レ4':'C4','レ♯4':'Cis4','ミ4':'D4'}[a[0]]
    assert {f[3] for f in frames if f[3].startswith('♪')}=={'♪ C4','♪ Cis4','♪ D4'}
    pairs=list(dict.fromkeys((phase,a[0],b[0]) for phase,a,b,_,_ in frames if phase!='ready'))
    assert pairs==[('play','ド♯4','レ4'),('rest','レ4','レ♯4'),('play','レ4','レ♯4'),
                   ('rest','レ♯4','ミ4'),('play','レ♯4','ミ4'),('rest','ミ4',''),
                   ('play','ミ4',''),('rest','',''),('end','','')],pairs
    print('PASS range validation, four written pitches / QR, stable rest and play positions, guides',pairs)
    p.close()


def score_labels(l):
    return l('score').locator('svg g[role=img]').evaluate_all(
        'nodes=>nodes.map(g=>Array.from(g.querySelectorAll("text"),t=>t.textContent))')


def scales(browser):
    p=open_page(browser)
    l=item(p)
    l('next').tap()
    for kind, sixth, seventh in [('major','ラ4','シ4'),('natural','ラ♭4','シ♭4'),
                                 ('harmonic','ラ♭4','シ4'),('melodic','ラ4','シ4')]:
        l('type').select_option(kind)
        assert l('root').input_value()=='B' and l('acc').is_hidden() and l('grid').is_hidden()
        assert l('tonic').is_hidden()
        for direction in ['up','down','both']:
            l('direction').select_option(direction)
            up=['ド4','レ4','ミ4' if kind=='major' else 'ミ♭4','ファ4','ソ4',sixth,seventh,'ド5']
            down=up[::-1]
            if kind=='melodic':
                down[1:3]=['シ♭4','ラ♭4']
            expected={'up':up,'down':down,'both':up+down[1:]}[direction]
            pairs=score_labels(l)
            assert [n[0] for n in pairs]==expected,(kind,direction,pairs)
            assert l('preview').text_content()==' → '.join(f'{w}（{a}）' for w,a in pairs)
            assert l('score').locator('svg').count()==(2 if direction=='both' else 1)
            assert l('score').locator('g image').count()==sum('♭' in n for n in expected)
    assert [n[1] for n in score_labels(l)]=='B3 C4 Des4 Es4 F4 G4 A4 B4 As4 Ges4 F4 Es4 Des4 C4 B3'.split()
    assert l('score').locator('[data-degree]').count()==4
    for width,height in SIZES:
        p.set_viewport_size(dict(width=width,height=height))
        assert p.evaluate('''()=>{
          const box=document.querySelector('[data-l=score]');
          return box.scrollWidth<=box.clientWidth+1 && document.querySelector('.app').scrollWidth<=innerWidth &&
            (innerHeight<568 || box.querySelector('svg').getBoundingClientRect().bottom<=innerHeight);
        }'''),(width,height)
    p.set_viewport_size(dict(width=390,height=844))
    l('type').select_option('major')
    l('root').select_option('Fis')
    assert score_labels(l)[0]==['ラ♭3','Fis3'] and 'Fis3' in l('low').inner_text()
    l('root').select_option('Es')
    assert score_labels(l)[0]==['ファ4','Es4'] and 'Es5' in l('high').inner_text()
    l('high').tap()
    l('octave').select_option('4')
    l('grid').locator('button').nth(3).tap()
    assert score_labels(l)==[['ファ4','Es4']] and '下行する音はありません' in l('score').inner_text()
    l('tonic').tap()
    l('type').select_option('random')
    assert l('scale').is_hidden() and l('picker').is_hidden()
    l('add').tap()
    assert '抽選候補' in l('preview').text_content()
    print('PASS mobile scale systems, accidentals, all types and directions, melodic 6/7, enharmonic written key')
    p.close()


def es_major(browser,group):
    p=open_page(browser)
    l=item(p)
    if group:
        l('mode').select_option('group')
        l('clef').select_option('bass')
    l('next').tap()
    l('type').select_option('major')
    l('root').select_option('Es')
    assert ('Es3' if group else 'Es4') in l('low').inner_text()
    for side,octave in [('low',3),('high',4)]:
        l(side).tap()
        l('octave').select_option(str(octave if group else octave+1))
        l('acc').locator('[data-acc="%d"]'%(1 if group else 2)).tap()
        l('grid').locator('button').nth(6 if group else 0).tap()
        assert 'B'+str(octave) in l(side).inner_text()
    assert l('tonic').is_visible()
    l('root').select_option('C')
    l('direction').select_option('up')
    assert 'B3' in l('low').inner_text() and 'B4' in l('high').inner_text()
    assert [n[-1] for n in score_labels(l)]=='H3 C4 D4 E4 F4 G4 A4'.split()
    assert 'H3' in l('ends').inner_text() and 'A4' in l('ends').inner_text()
    l('root').select_option('Es')
    concert='B3 C4 D4 Es4 F4 G4 As4 B4'.split()
    written='ド4 レ4 ミ4 ファ4 ソ4 ラ4 シ♭4 ド5'.split()
    for direction in ['up','down','both']:
        l('direction').select_option(direction)
        def order(ns):
            return {'up':ns,'down':ns[::-1],'both':ns+ns[-2::-1]}[direction]
        pairs=score_labels(l)
        assert [n[-1] for n in pairs]==order(concert)
        assert [n[0] for n in pairs]==order(concert if group else written)
    expected=l('preview').text_content()
    advance(l,2,3)
    l('bpm').fill('240')
    l('countIn').select_option('0')
    l('next').tap()
    l('hold').fill('1')
    l('restOn').select_option('no')
    advance(l,4,6)
    l('guide').select_option('through')
    l('next').tap()
    assert l('all').text_content()==expected
    link=share(p,l)
    practice_screen(l)
    p.evaluate('''()=>{
      window.played=[];
      const current=document.querySelector('[data-l=current]');
      new MutationObserver(()=>{if(current.textContent)played.push(current.textContent)})
        .observe(current,{childList:true});
      played.push(current.textContent);
    }''')
    l('start').tap()
    p.locator('.lt-board[data-phase=end]').wait_for()
    played=p.evaluate('played')
    assert played==[n[0] for n in pairs],played
    voices=p.evaluate('audioLog.voices')
    assert len(voices)==15,voices
    for v,midi in zip(voices,order([58,60,62,63,65,67,68,70])):
        assert abs(v['hz']-442*2**((midi-69)/12))<.01
    for q in [open_page(browser,link),p]:
        r=item(q)
        if q==p:
            q.reload()
            q.locator('#utSplash').wait_for(state='hidden')
            q.locator('#homePanel [data-screen=technique]').tap()
            q.locator('#techniquePanel [data-screen=longtone]').tap()
            r('reuse').tap()
        assert r('all').text_content()==expected
        assert r('playedEnds').inner_text().count('B3')==2
        r('summary').locator('button').nth(1).tap()
        assert score_labels(r)==pairs
        r('type').select_option('melodic')
        r('root').select_option('C')
        assert 'B3' in r('low').inner_text() and 'B4' in r('high').inner_text()
        r('tonic').tap()
        assert 'C4' in r('low').inner_text() and 'C5' in r('high').inner_text()
        assert r('tonic').is_hidden() and r('acc').is_hidden()
        if q!=p:
            assert q.evaluate('!localStorage.getItem("longtone-settings-v1")')
            q.close()
    advance(l,2,5)
    l('limit').select_option('time')
    l('minutes').fill('0')
    l('seconds').fill('1')
    advance(l,5,7)
    assert 'C4' in l('playedEnds').inner_text() and 'F4' in l('playedEnds').inner_text()
    print('PASS Es major B3–B4, score/playback/audio, clipped endpoints, save/QR, reset and time limit',group)
    p.close()


def legacy_and_staff(browser):
    old=dict(mode='group',instrument='C',octave=2,span=2,type='major',root='Es',direction='down',
             notes=[],bpm=60,meter='4/4',countIn=1,hold=8,rest=4,dynamic='even',limit='rounds',
             rounds=1,seconds=180,guide='off')
    payload=dict(v=1,f='longtone',m='conditions',n=1,t=0,s=old)
    token=base64.urlsafe_b64encode(json.dumps(payload,separators=(',',':')).encode()).decode().rstrip('=')
    q=open_page(browser,'#task='+token)
    r=item(q)
    practice_screen(r)
    assert r('current').inner_text()=='Es4' and r('all').text_content().endswith('Es2')
    expected=r('all').text_content()
    assert expected.count('→')==14
    q.evaluate("s=>localStorage.setItem('longtone-settings-v1',JSON.stringify(s))",old)
    q.goto(URL)
    q.locator('#utSplash').wait_for(state='hidden')
    q.locator('#homePanel [data-screen=technique]').tap()
    q.locator('#techniquePanel [data-screen=longtone]').tap()
    r('reuse').tap()
    assert r('all').text_content()==expected
    r('summary').locator('button').first.tap()
    r('clef').select_option('bass')
    r('next').tap()
    assert r('preview').text_content()==expected and r('acc').is_hidden()
    r('low').tap()
    assert r('grid').locator('.staff-art.bass').count()==7
    # A concert-pitch instrument and group practice share the same transposition.
    for mode, name in [('solo','ド'),('group','C')]:
        r('prev').tap()
        r('mode').select_option(mode)
        r('next').tap()
        r('low').tap()
        assert r('grid').locator('strong').first.text_content().startswith(name)
    for col in range(6):
        r('acc').locator('button').nth(col).tap()
        r('grid').locator('button').first.tap()
        assert r('grid').locator('button').first.get_attribute('aria-pressed')=='true'
        assert r('low').locator('svg image').count()==(1 if col==2 else 2)
        assert r('low').locator('svg line').count()>5
    r('octave').select_option('6')
    assert r('grid').locator('svg').count()==7
    q.locator('#homeToggle').tap()
    q.locator('#homePanel [data-screen=staff]').tap()
    q.get_by_text('楽器・音色・記譜設定',exact=True).tap()
    for clef,octave in [('bass','2'),('treble','4')]:
        q.locator('#staffClef').select_option(clef)
        q.locator('#staffOctave').select_option(octave)
        for col in range(6):
            q.locator('#staffAccidentals button').nth(col).tap()
            assert q.locator('#staffGrid .staff-art.'+clef).count()==7
            q.locator('#staffGrid button').first.tap()
            assert q.locator('#staffGrid button.active').count()==1
            q.locator('#staffPlay').tap()
        q.locator('#staffScaleMode').tap()
        q.locator('#scaleScore [data-scale-index="0"]').tap()
        assert q.locator('#scaleScore .active path').count()>=1
        q.locator('#staffSingleMode').tap()
    print('PASS legacy conditions / saved settings, both clefs, six accidental choices, ledger lines and normal staff modes')
    q.close()


errors=[]
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
    navigation(browser)
    scales(browser)
    es_major(browser,False)
    es_major(browser,True)
    staff_range(browser)
    legacy_and_staff(browser)
    ensemble(browser)
    compound(browser)
    solo(browser)
    guided_recording(browser)
    retake(browser)
    late_note(browser)
    long_review(browser)
    browser.close()
    assert not errors,errors
