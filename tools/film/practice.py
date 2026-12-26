"""Score, effects and live UI capture. All times in seconds."""
import os, json, base64
from pathlib import Path
from math import pi
import numpy as np
from scipy.io import wavfile
from scipy.signal import butter,sosfilt
from playwright.sync_api import sync_playwright

D=Path(os.environ['MOV'])
S=48000
F=442*2**(-11/12)
parts=[(0,.51,0),(.6,.51,2),(1.2,1.13,0)]
beats=[22.2+.6*i for i in range(16)]
takes=[27,29.4,39,47.4,52.2]
song=34.8
listen=42.6

def mix():
    rng=np.random.default_rng(72)
    track=np.zeros(60*S)
    def add(t,v):
        i=round(t*S)
        track[i:i+len(v)]+=v
    def air(t,d,vol,f):
        u=np.arange(round(S*d))/S
        v=sosfilt(butter(2,[f,2*f],fs=S,btype='bandpass',output='sos'),rng.normal(size=len(u)))
        add(t,v*np.sin(pi*u/d)**2*vol)
    air(0,60,.012,260)
    for t in np.arange(0,59,2.7):
        air(t,.6,.012,420)
    for t in [.58,.83,1.4,1.68]:
        air(t,.58,.09,2400)
    for t in [4,12.84,16.45,26.18,34,38.18,46.6,51.38]:
        air(t,.68,.068,1300)
    def tone(t,d,n,g=.19,kind='brass',bend=0):
        u=np.arange(round(S*d))/S
        phase=2*pi*np.cumsum(F*2**((n+bend*np.exp(-5*u))/12)*(1+.0018*np.sin(30*u)))/S
        env=np.minimum(1,u/.052)*np.minimum(1,(d-u)/.092)
        a={'brass':[1,.68,.43,.24,.15,.1,.06,.04],'voice':[1,.22,.05,.11,.16,.09,.05],'guide':[1,.22,.045]}[kind]
        v=sum(h*np.sin(phase*i)*env**(.2*i) for i,h in enumerate(a,1))
        add(t,g*v*env*(.85+.15*np.sin(pi*u/d)))
        if kind!='guide':air(t,d,.022,2200)
    for t in [10.2,16.2]:tone(t,1.67,0,.15,'guide')
    tone(13.8,1.92,0,bend=-.28)
    tone(17.4,2.95,0)
    for i,t in enumerate(beats):
        u=np.arange(4800)/S
        add(t,.245*np.sin(2*pi*(1480 if i%4==0 else 960)*u)*np.exp(-63*u))
        air(t,.075,.12,450)
    for t in [32.4,song,*takes]:
        for k,(offset,d,n) in enumerate(parts):
            dur=.31 if t==39 and k==1 else d
            tone(t+offset,dur,n,kind='guide' if t==32.4 else 'voice' if t==song else 'brass')
            if t==52.2:
                tone(t+offset+.012,d,n-12,.135)
                tone(t+offset+.015,d,7,.086)
    sample=track[39*S:int(41.5*S)].copy()
    wavfile.write(D/'take.wav',S,(sample*32000).astype('int16'))
    add(listen,sample*.76)
    for i,n in enumerate([-12,-5,0,4,7,12]):
        tone(54.6+i*.3,4.95-i*.3,n,.062,'guide')
    stereo=np.stack([track.copy(),track.copy()],axis=1)
    for i in range(1,23):
        j=round(S*(.041*i+rng.uniform(0,.02)))
        stereo[j:,i%2]+=track[:-j]*.16*np.exp(-i/7)
    stereo[-S*4:]*=np.linspace(1,0,4*S)[:,None]**1.6
    wavfile.write(D/'mix.wav',S,(stereo*28000/np.max(abs(stereo))).astype('int16'))

def capture():
    with sync_playwright() as w:
        browser=w.chromium.launch(executable_path='/usr/bin/chromium',args=['--mute-audio'])
        p=browser.new_page(viewport={'width':500,'height':920},device_scale_factor=2)
        p.set_default_timeout(5000)
        def start(sel):
            p.goto('http://127.0.0.1:3103/')
            if p.locator('#utSplash').is_visible():p.click('#utSplash')
            p.click(sel)
            p.evaluate('document.fonts.ready')
        def crop(sel,name):
            p.locator(sel).first.screenshot(path=D/(name+'.png'))
        start('[data-home-tool=metro]')
        p.fill('#metroBpm','100')
        p.press('#metroBpm','Tab')
        p.click('#metroToggle')
        for i in range(4):
            p.wait_for_function('i=>+document.querySelector("#metroBeatNumber").textContent===i',arg=i+1)
            crop('.metro-beat-line',f'beat{i}')
        start('[data-screen=tone]')
        p.click('[data-tuning=equal]')
        print(p.locator('button.note:visible').all_text_contents(),flush=True)
        p.locator('button.note:visible').nth(12).click()
        crop('#now','pitch')
        start('[data-screen=tone]')
        p.evaluate("""async b64=>{
          const ctx=new AudioContext({sampleRate:48000});
          await ctx.resume();
          const src=ctx.createBufferSource(),stream=ctx.createMediaStreamDestination();
          src.buffer=await ctx.decodeAudioData(Uint8Array.from(atob(b64),c=>c.charCodeAt(0)).buffer);
          src.connect(stream);
          navigator.mediaDevices.getUserMedia=async()=>{src.start(ctx.currentTime+.39);return stream.stream};
        }""",base64.b64encode((D/'take.wav').read_bytes()).decode())
        p.click('#freeStart')
        p.wait_for_timeout(3020)
        p.click('#freeStart')
        p.locator('#freeReview[open]').wait_for()
        p.wait_for_timeout(350)
        crop('#freeGraph','graph')
        crop('#freeReview','review')
        a=p.locator('#freeAudio')
        graph=p.locator('#freeGraph')
        graph.scroll_into_view_if_needed()
        rect=graph.bounding_box()
        a.evaluate('a=>a.play()')
        times=[]
        for _ in range(240):
            before=a.evaluate('a=>a.currentTime')
            if before>=2.93 or a.evaluate("a=>a.ended"):break
            p.screenshot(path=D/f'replay{len(times)}.png',clip=rect)
            times.append((before+a.evaluate('a=>a.currentTime'))/2)
        if not times or times[-1]<2.72:
            raise RuntimeError("Incomplete graph capture")
        (D/'times.json').write_text(json.dumps(times))
        start('[data-screen=staff]')
        p.select_option('#staffClef','bass',force=True)
        p.click('#staffScaleMode')
        p.select_option('#scaleKey','-2')
        p.select_option('#scaleOctave','3')
        for i in range(2):
            p.locator(f'#scaleScore [data-scale-index="{i}"]').click()
            crop('#scaleScore',f'staff{i}')
        browser.close()

if __name__=='__main__':
    mix()
    capture()
