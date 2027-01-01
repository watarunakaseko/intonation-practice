"""Play the home entry. Supply a known 442 Hz tone instead of any real microphone."""
import base64
import json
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


def guided_recording(browser):
    p=open_page(browser)
    # The real-time browser can drop input quanta. Observe only frame ranges
    # independently of the app, so we can verify both gaps and complete notes.
    p.evaluate("""()=>{
      window.captured=[];
      window.AudioWorkletNode=class extends AudioWorkletNode {
        constructor(...args){
          super(...args);
          window.captureRate=this.context.sampleRate;
          this.port.addEventListener('message',({data:m})=>{
            if(m.data)captured.push([m.frame,m.frame+m.data.length]);
          });
        }
      };
    }""")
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
    l('start').tap()
    p.wait_for_function('document.querySelector(".lt-take audio")?.duration>0')
    # Full WAV includes two 250 ms rests, but not the one-second count-in.
    assert abs(p.locator('.lt-take audio').first.evaluate('a=>a.duration')-2)<.001
    assert p.locator('.lt-take select option').count()==2
    box=p.locator('.lt-take')
    p.wait_for_function("!document.querySelector('.lt-progress').textContent.includes('準備中')")
    assert box.locator('.lt-rests').count()==1 and 'お手本' in box.inner_text()
    log=p.evaluate('audioLog')
    origin=log['clicks'][0]
    rate,blocks=p.evaluate('[captureRate,captured]')
    first=round((origin+1)*rate)
    received=bytearray(rate*2)
    for start,end in blocks:
        lo=max(0,start-first)
        hi=min(len(received),end-first)
        if hi>lo:
            received[lo:hi]=bytes([1])*(hi-lo)
    valid=[all(received[i*rate:i*rate+round(.75*rate)]) for i in range(2)]
    assert any(valid),blocks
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
        assert abs(box.locator('audio').evaluate('a=>a.currentTime')-fraction*duration)<.02
        assert abs(float(box.locator('[data-play-cursor]').get_attribute('x1'))-39-312*fraction)<3
    seek(.45,2)  # Rest.
    box.locator('select').select_option('1')
    assert abs(box.locator('audio').evaluate('a=>a.currentTime')-1)<.01
    box.get_by_text('この音を聴く').tap()
    p.wait_for_function('Math.abs(document.querySelector(".lt-take audio").duration-.75)<.001')
    p.wait_for_function("document.querySelector('.lt-take audio').currentTime>.05")
    assert box.locator('.lt-rests').count()==0
    assert box.locator('.lt-position strong').inner_text()=='第2音'
    box.locator('audio').evaluate('a=>a.pause()')
    seek(.5,.75)
    assert '0:01.3' in box.locator('.lt-position span').inner_text()
    box.get_by_text('全体を再生').tap()
    p.wait_for_function("document.querySelector('.lt-take audio').duration===2 && !document.querySelector('.lt-take audio').paused")
    box.locator('audio').evaluate('a=>{a.pause();a.currentTime=1.5}')
    # Subtracting the AudioContext origin can leave a fractional ulp in the
    # duration. Check the cursor to within one recorded sample, not as text.
    p.wait_for_function("""()=>Math.abs(Number(document.querySelector(
        '[data-l=review] [data-play-cursor]').getAttribute('x1'))-273)<312/(2*captureRate)""")
    assert box.locator('select').input_value()=='1' and '第2音' in box.locator('.lt-position strong').inner_text()
    assert box.locator('.lt-rests').count()==1
    print('PASS whole and selected time, bidirectional cursor and rest gaps')
    p.evaluate('fixture.close()')
    l('summary').locator('button').nth(5).tap()
    l('guide').select_option('through')
    l('record').select_option('off')
    l('next').tap()
    p.evaluate("audioLog.voices=[];audioLog.clicks=[]")
    l('start').tap()
    p.locator('.lt-board[data-phase=end]').wait_for()
    log=p.evaluate('audioLog')
    assert len(log['voices'])==1,log
    v=log['voices'][0]
    assert abs(v['at']-log['clicks'][0])<1e-6 and abs(v['end']-v['at']-2.75)<1e-6,log
    print('PASS count 2 bars, 250 ms preview, 2 s take / .75 s slice, single 2.75 s unison voice')
    p.close()


def solo(browser):
    p=open_page(browser)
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
        card.get_by_text('全体を再生').tap()
        p.wait_for_function("""i=>[...document.querySelectorAll('.lt-take audio')].every(
            (a,j)=>i===j?!a.paused && a.currentTime>.04:a.paused)""",arg=i)
    l('zoom').tap()
    assert p.evaluate("[...document.querySelectorAll('.lt-take audio')].every(a=>a.paused)")
    l('zoom').tap()
    print('PASS two takes, exclusive playback, zoom pause and eight review viewports')
    link=share(p,l)
    q=open_page(browser,link)
    q.locator('.learning-session').wait_for()
    assert item(q)('record').input_value()=='off' and q.evaluate('audioLog.requests===0')
    q.close()
    l('summary').locator('button').nth(5).tap()
    l('guide').select_option('through')
    l('next').tap()
    l('start').tap()
    p.locator('.lt-take').first.get_by_text('分析を保留します。',exact=False).wait_for()
    p.locator('.lt-take').first.locator('.lt-amplitude').wait_for(state='attached')
    assert not p.locator('.lt-take').first.locator('.lt-frames').count()
    p.evaluate('fixture.close()')
    l('summary').locator('button').nth(5).tap()
    l('guide').select_option('off')
    l('record').select_option('record')
    l('next').tap()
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
    p.locator('.lt-take').first.get_by_text('全体を再生').tap()
    p.evaluate("window.lastPlayer=document.querySelector('.lt-take audio')")
    p.wait_for_function('!lastPlayer.paused')
    p.locator('#homeToggle').tap()
    assert not p.locator('.lt-take').count() and p.evaluate("track.readyState==='ended' && lastPlayer.paused && !lastPlayer.src")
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
    r('edit').tap()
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
    scales(browser)
    es_major(browser,False)
    es_major(browser,True)
    staff_range(browser)
    legacy_and_staff(browser)
    ensemble(browser)
    compound(browser)
    solo(browser)
    guided_recording(browser)
    browser.close()
    assert not errors,errors
