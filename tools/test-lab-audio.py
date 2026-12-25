"""Digital analysis of isolated impacts. No audio file or sound output."""
import os
import sys

import numpy as np
from scipy.signal import find_peaks, resample_poly
from playwright.sync_api import sync_playwright

BASE = os.getenv("UT_TEST_URL", "http://127.0.0.1:3000/")
# Four channels at 100%, the current peak guard starts at .94.
MAX = 17/16
SAMPLES = """async rate => {
 const {sounds,makeClick,measure,layers}=await import('./lab/metro/sounds.mjs');
 const ctx=new OfflineAudioContext(1,1,rate);
 const results=[];
 const {Player}=await import('./lab/metro/player.mjs');
 // Route all accents through the real mixer's output guard offline.
 const step=rate/10;
 const graph=new OfflineAudioContext(1,step*sounds.length,rate);
 const player=new Player({sound:'R01',mode:'max'});
 player.context=graph;
 for(const s of sounds){
   const checks=[];
   for(const role of ['accent','beat','subdivision']){
     for(const limit of [.1,.82*60/240/12]){
       for(const mode of ['max','peak','rms']){
         const a=makeClick(ctx,s.id,role,limit,mode);
         if(!a.every(Number.isFinite)||a[0]||a.at(-1)||a.length>limit*rate)throw Error(s.id);
         const {peak,rms}=measure(a,rate);
         checks.push({role,limit,mode,peak,rms});
       }
     }
   }
   player.settings.sound=s.id;
   const source=graph.createBufferSource(), gain=graph.createGain();
   source.buffer=player.buffer('accent',.1);
   gain.gain.value=UTMetronome.pulse(0,[100,100,100,100],4).gain;
   source.connect(gain).connect(UTAudio.mixer(graph).output);
   source.start(results.length*.1);
   let interference=null;
   if(s.weights){
     const parts=layers(s,'accent',rate,.1);
     const sum=new Float64Array(Math.max(...parts.map(x=>x.length)));
     let energy=0;
     for(const part of parts)for(let i=0;i<part.length;i++){
       sum[i]+=part[i];
       energy+=part[i]*part[i];
     }
     interference=10*Math.log10(sum.reduce((n,x)=>n+x*x,0)/energy);
   }
   results.push({s,checks,interference,accent:Array.from(makeClick(ctx,s.id,'accent',.1,'max'))});
 }
 const rendered=(await graph.startRendering()).getChannelData(0);
 results.forEach(({s,accent},i)=>{
   for(let j=0;j<step;j++){
     if(Math.abs(rendered[i*step+j]-(accent[j]||0)*17/16)>1e-6)throw Error('guard '+s.id);
   }
 });
 return results;
}"""


def stats(item, rate):
    x = np.asarray(item["accent"]) * MAX
    power = x ** 2
    peak = np.max(abs(x))
    interp = np.max(abs(resample_poly(x, 8, 1, window=('kaiser', 9))))
    rms = np.sqrt(power.sum() / (.1 * rate))
    t90 = np.searchsorted(power.cumsum(), .9 * power.sum()) * 1000 / rate
    bins = np.fft.rfftfreq(rate // 10, 1 / rate)
    spectrum = abs(np.fft.rfft(x, n=rate // 10))**2
    band = lambda lo, hi: spectrum[(bins >= lo) & (bins < hi)].sum()/spectrum.sum()*100
    # Dimensionless competing energy profiles, never synthesized as sound.
    def masked(centers):
        mask = sum(a*np.exp(-.5*((bins-f)/w)**2) for f, w, a in centers)
        return 10*np.log10((spectrum/(1+mask)).sum()/spectrum.sum()) + 20*np.log10(rms)
    low = masked([(500,350,14),(950,420,9),(1600,480,5),(2900,600,1)])
    high = masked([(950,400,4),(1750,460,9),(2650,720,8),(4150,800,6)])
    s = item['s']
    assert 0 < peak < .94 and interp < 1, (s['id'], rate, peak, interp)
    if '--study' in sys.argv:
        # 100 ms window, 10 Hz spacing. Separate peaks by at least 150 Hz.
        local, _ = find_peaks(spectrum, distance=15, height=spectrum.max()*.001)
        peaks = sorted(local, key=lambda i: -spectrum[i])[:3]
        hz = ' / '.join(f'{bins[i]:.0f}' for i in peaks)
        center = np.average(bins, weights=spectrum)
        t10 = np.searchsorted(power.cumsum(), .1*power.sum()) * 1000/rate
        change = item['interference']
        phase = '—' if change is None else f'{change:+.2f}'
        def level(mode, key, short=False):
            value, = [c[key] for c in item['checks'] if c['role']=='accent'
                      and c['mode']==mode and (c['limit'] < .1)==short]
            return 20*np.log10(value*MAX)
        short_delta = level('max','rms',True)-level('max','rms')
        return (f"|{s['id']}|{center:.0f}|{hz}|{band(0,1000):.1f}|{band(1000,2000):.1f}|"
                f"{band(2000,5000):.1f}|{band(5000,np.inf):.1f}|{t10:.2f}|{phase}|"
                f"{level('peak','rms'):.2f}|{level('rms','peak'):.2f}|"
                f"{level('max','peak'):.2f}|{level('max','rms'):.2f}|{short_delta:+.2f}|")
    return (f"|{s['id']} {s['name']}|{bins[spectrum.argmax()]:.0f}|{len(x)*1000/rate:.1f}|"
            f"{t90:.1f}|{peak:.3f}|{interp:.3f}|{20*np.log10(rms):.2f}|{20*np.log10(peak/rms):.2f}|"
            f"{band(1000,2000):.1f}|{band(2000,5000):.1f}|{low:.1f}|{high:.1f}|")


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM"), args=["--mute-audio"])
    page = browser.new_page(service_workers="block")
    page.goto(BASE)
    for rate in [44100, 48000, 96000]:
        rows = page.evaluate(SAMPLES, rate)
        assert len({item['s']['id'] for item in rows}) == len(rows) == 58
        for item in rows:
            for check in item['checks']:
                w = {'accent': 1, 'beat': .264/.38, 'subdivision': .192/.38}[check['role']]
                assert 0 < check['peak']*MAX < .94
                if check['mode'] == 'peak':
                    assert abs(check['peak']-.68*w)<1e-6
                if check['mode'] == 'rms':
                    assert abs(check['rms']-.037*w)<1e-6, (rate, item['s']['id'], check)
            line = stats(item, rate)
            focus = item['s']['id'] in ('S05','S19','S22','S24') or item['s']['id'] >= 'S41'
            if rate == 48000 and ('--study' not in sys.argv or focus):
                print(line)
    browser.close()
