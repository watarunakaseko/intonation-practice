"""Loopback Chromium, synthetic microphone and an original four-beat MusicXML exercise."""
import os
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

URL = os.getenv('UT_TEST_URL', 'http://127.0.0.1:8765/')
assert urlsplit(URL).hostname in ('localhost', '127.0.0.1')
SCORE = '''<score-partwise><movement-title>検証</movement-title><part id="P1">
<measure number="1"><attributes><divisions>1</divisions>
<time><beats>4</beats><beat-type>4</beat-type></time></attributes><sound tempo="96"/>''' + ''.join(
    '<note><pitch><step>'+step+'</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>'
    for step in 'AAGA') + '</measure></part></score-partwise>'
MIC = """
navigator.mediaDevices.getUserMedia=async()=>{
  const ctx=new AudioContext(),osc=ctx.createOscillator(),out=ctx.createMediaStreamDestination()
  const gain=ctx.createGain()
  gain.gain.value=window.quiet?0:.3
  osc.frequency.value=442
  osc.frequency.setValueAtTime(525,ctx.currentTime+.84)
  osc.connect(gain).connect(out)
  osc.start()
  await ctx.resume()
  window.mic=ctx
  return out.stream
}
window.starts=[]
for(const node of [OscillatorNode,AudioBufferSourceNode]){
  const original=node.prototype.start
  node.prototype.start=function(...args){
    if(args[0])starts.push([this.buffer?'voice':'guide',...args])
    return original.apply(this,args)
  }
}
const play=HTMLMediaElement.prototype.play
HTMLMediaElement.prototype.play=function(){
  starts.push(['audio',this.currentTime])
  return play.call(this)
}
"""


def entry(browser, screen):
    page=browser.new_page(viewport={'width':390,'height':844},has_touch=True,service_workers='block')
    page.set_default_timeout(12000)
    page.add_init_script(MIC)
    page.on('pageerror',lambda error:errors.append(str(error)))
    page.on('dialog',lambda d:(errors.append(d.message),d.dismiss()))
    page.route('**/songs/catalog.json',lambda r:r.fulfill(json=[dict(id='test',title='検証',path='songs/test.musicxml')]))
    page.route('**/songs/test.musicxml',lambda r:r.fulfill(body=SCORE))
    page.goto(URL)
    if page.is_visible('#utSplash'):
        page.tap('#utSplash')
    page.tap('[data-home-tool=tuner]' if screen=='tuner' else '#homePanel [data-screen='+screen+']')
    return page


def extent(page,prefix):
    return page.locator('#'+prefix+'Seek').evaluate('e=>[+e.min,+e.max,+e.value]')


def graph_bounds(page,prefix):
    a,b,_=extent(page,prefix)
    labels=page.locator('#'+prefix+'Graph text').all_text_contents()
    assert len(labels)>=2
    for text,bound in zip(labels[-2:],(a,b)):
        assert text.endswith(' s') and abs(float(text[:-2])-bound)<.005001,labels


def layout(page,dialog):
    for width,height in [(320,568),(844,390),(768,1024),(1280,800),(390,844)]:
        page.set_viewport_size(dict(width=width,height=height))
        assert page.locator(dialog).evaluate('d=>d.scrollWidth<=d.clientWidth+1'),(dialog,width)


def saved(page,selector):
    with page.expect_download() as d:
        page.tap(selector)
    data=d.value.path().read_bytes()
    assert data.startswith(b'RIFF')
    return data


def replay(page,prefix):
    free=prefix=='free'
    guide='Model' if free else 'Guide'
    a,b,_=extent(page,prefix)
    for kind in ['Voice',guide,'Both']:
        page.locator('#'+prefix+'Seek').press('Home')
        page.evaluate('starts.length=0')
        page.tap('#'+prefix+kind)
        page.wait_for_function('starts.length>0')
        if free:
            page.wait_for_function("document.querySelector('#utMixStatus').textContent.includes('再生中')")
        starts=page.evaluate('starts')
        assert any(n[0]=='guide' for n in starts)==(kind!='Voice'),starts
        assert any(n[0]!='guide' for n in starts)==(kind!=guide),starts
        if not free and kind!=guide:
            _,_,at,length=starts[0]
            assert abs(at-a)<.001 and abs(at+length-b)<.001
        page.tap('#'+prefix+'Stop')
        assert extent(page,prefix)[:2]==[a,b]


def graph(page,prefix):
    page.evaluate('starts.length=0')
    page.tap('#'+prefix+'Graph')
    a,b,pos=extent(page,prefix)
    assert a<pos<b and not page.evaluate('starts.length'),[a,b,pos]
    page.tap('#'+prefix+'Voice')
    page.wait_for_function('starts.length>0')
    assert abs(page.evaluate('starts[0][1]' if prefix=='free' else 'starts[0][2]')-pos)<.002
    page.tap('#'+prefix+'Graph')
    if prefix=='free':
        assert page.locator('#freeAudio').evaluate('e=>e.paused')
    else:
        assert page.is_disabled('#reviewStop')


def finish(page,prefix):
    status='#utMixStatus' if prefix=='free' else '#reviewPlayStatus'
    page.locator('#'+prefix+'Seek').press('End')
    page.tap('#'+prefix+'Both')
    page.wait_for_function("s=>document.querySelector(s).textContent==='再生完了'",arg=status)
    _,end,pos=extent(page,prefix)
    assert abs(end-pos)<.002,(end,pos)
    if prefix=='free':
        assert page.locator('#freeAudio').evaluate('e=>e.paused')
    else:
        assert page.is_disabled('#reviewStop')


def song(browser):
    p=entry(browser,'song')
    p.tap('#songSetup [data-song-range=written]')
    p.tap('#songRecordStart:enabled')
    p.wait_for_selector('#songReviewDialog[open]')
    initial=extent(p,'review')
    original=saved(p,'#reviewDownload')
    assert initial==[0,2.5,0],initial
    p.locator('#reviewVoiceLevel').fill('23')
    replay(p,'review')
    graph(p,'review')
    for i in [1,3]:
        p.locator('.review-note-row').nth(i).tap()
        a,b,pos=extent(p,'review')
        assert abs(a-i*.625)<.001 and b-a==.625 and pos==a
        graph_bounds(p,'review')
        layout(p,'#songReviewDialog')
        graph(p,'review')
        replay(p,'review')
        finish(p,'review')
        p.tap('#reviewBoth')
        p.tap('#reviewFull')
        assert p.is_disabled('#reviewStop') and extent(p,'review')==initial
        assert p.input_value('#reviewVoiceLevel')=='23' and p.is_visible('#reviewNotes')
        graph_bounds(p,'review')
    assert saved(p,'#reviewDownload')==original
    p.tap('#reviewBoth')
    p.tap('#reviewClose')
    assert p.is_disabled('#reviewStop')
    p.close()
    print('PASS song, whole/notes, stopped seek and return, WAV, mixer, layouts')


def free(browser,key):
    p=entry(browser,{'scale':'staff','keyboard':'keyboard','band':'band','staff':'staff','tuner':'tuner'}.get(key,'tone'))
    suffix='Metro' if key=='metro' else ''
    if key=='scale':
        p.tap('#staffScaleMode')
    if key=='metro':
        p.tap('#metroOpen')
    if key in ('chord','parts'):
        p.tap('[data-mode=major]')
        if key=='parts':
            p.tap('#componentBtn')
    if key=='multi':
        p.locator('#freeBox details').first.locator('summary').tap()
        p.select_option('#freeAnalysis','multi')
    if key=='silent':
        p.evaluate('window.quiet=true')
    start='#freeStart'+suffix
    p.tap(start)
    p.wait_for_function("s=>document.querySelector(s).textContent.includes('録音終了')",arg=start)
    if key=='long':
        # Under load, the audio clock can fall behind the wall clock.
        p.wait_for_function("""()=>{
          const shown=document.querySelector('#freeStatus').textContent.match(/([0-9]+):([0-9]+)/)
          return shown && 60*Number(shown[1])+Number(shown[2])>=32
        }""",timeout=60000)
    else:
        p.wait_for_timeout(1980)
    p.tap(start)
    p.wait_for_selector('#freeReview[open]')
    p.wait_for_selector('#freeSeek:enabled')
    initial=extent(p,'free')
    assert initial[0]==initial[2]==0 and initial[1]>1.5
    title=p.inner_text('#freeTitle')
    print(key,title,initial)
    if key=='long':
        assert initial[1]>30
        for span in ('30','10'):
            p.select_option('#freeSpan',span)
            p.locator('#freeOffset').press('End')
            assert extent(p,'free')==initial
            assert p.locator('#freeGraph text').last.text_content()==f'{initial[1]:.2f} s'
        p.tap('#freeGraph')
        assert float(p.input_value('#freeSeek'))>initial[1]-10
    if key in ('band','multi','silent'):
        assert p.is_hidden('#scaleReviewNav')
        if key=='band':
            p.tap('[data-strength=original]')
            p.wait_for_selector('#freeSeek:enabled')
            graph(p,'free')
            p.tap('[data-strength=filtered]')
            p.wait_for_selector('#freeSeek:enabled')
        else:
            assert p.is_hidden('#freeGraph') if key=='multi' else '検出できません' in p.inner_text('#freeDetail')
        p.tap('#freeVoice')
        p.tap('#freeStop')
    else:
        original=saved(p,'#freeSave')
        summary=p.inner_text('#freeDetail')
        assert p.locator('#scaleReviewPick option').count()>=3,p.inner_text('#freeReview')
        p.locator('#freeReview .ut-details').filter(has_text='再生音源').locator('summary').tap()
        p.locator('#utVoiceVol').fill('28')
        if key in ('single','scale'):
            layout(p,'#freeReview')
            replay(p,'free')
            graph(p,'free')
        for i in ['1','0']:
            if key=='scale' and i=='1':
                p.tap('#scaleReviewScoreFold summary')
                p.locator('#scaleReviewScore [data-scale-index="1"]').first.press('Enter')
                assert p.input_value('#scaleReviewPick')==i
            else:
                p.select_option('#scaleReviewPick',i)
            assert p.is_visible('#freeFull')
            a,b,pos=extent(p,'free')
            assert abs(pos-a)<.001 and b-a<initial[1] and p.locator('#freeAudio').evaluate('e=>e.paused'), (a,b,pos)
            graph_bounds(p,'free')
            if key in ('single','scale'):
                layout(p,'#freeReview')
                graph(p,'free')
                replay(p,'free')
                finish(p,'free')
            p.tap('#freeBoth')
            p.tap('#freeFull')
            assert extent(p,'free')==initial and p.is_hidden('#freeFull')
            assert p.input_value('#freeSpan')=='0' and p.input_value('#freeOffset')=='0'
            assert p.input_value('#scaleReviewPick')=='all' and p.input_value('#utVoiceVol')=='28'
            assert p.inner_text('#freeDetail')==summary and p.is_enabled('#freeModel') and p.is_enabled('#freeBoth')
            graph_bounds(p,'free')
            assert p.locator('#freeAudio').evaluate('e=>e.paused && e.currentTime===0')
        assert saved(p,'#freeSave')==original
        p.evaluate("""()=>{
          for(let i=0;i<5;i++){
            document.getElementById('scaleReviewNext').click()
            document.getElementById('freeBoth').click()
            document.getElementById('freeFull').click()
          }
        }""")
        p.wait_for_timeout(180)
        assert extent(p,'free')==initial and p.inner_text('#utMixStatus')=='停止'
    p.tap('#freeDelete')
    assert p.is_disabled('#freeOpen'+suffix)
    p.close()
    print('PASS',key)


if __name__=='__main__':
    errors=[]
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),args=['--mute-audio'])
        song(browser)
        for key in ['single','scale','chord','parts','keyboard','staff','metro','tuner','band','silent','multi','long']:
            free(browser,key)
        browser.close()
        assert not errors,errors
