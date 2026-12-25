"""Single, non-musical impact comparisons. Never play or write audio."""
import os
from pathlib import Path
import numpy as np
from scipy.signal import resample_poly
from playwright.sync_api import sync_playwright

# Compare alternative envelopes with the production oscillator on an isolated
# offline graph. Only the production shape is shipped to browsers.
ENGINE = (Path(__file__).resolve().parents[1]/'audio/engine.js').read_text()
SHAPES = {
    'A': [1450,3300,4,11,7],
    'B': [1690,3260,3.4,12,6.5],
    'C': [1880,3300,3,22,10],
    'D': [2780,4020,2,8,4],
    'E': [1740,3380,2.4,13,5.4],
}
CHECK = """async ({rate,engine,shapes})=>{
 let ctx=new OfflineAudioContext(1,1,rate);
 const peak=arr=>arr.reduce((a,x)=>Math.max(a,Math.abs(x)),0);
 const variants={};
 for(const [name,shape] of Object.entries(shapes)){
   const other={};
   new Function('window',engine.replace(/const coreShape = .*?;/,'const coreShape = '+JSON.stringify(shape)+';'))(other);
   variants[name]=other.UTAudio;
 }
 variants.live=UTAudio;
 const results=[];
 for(const [name,api] of Object.entries(variants)){
   const g=api.mixer(ctx);
   for(const role of ['accent','beat','subdivision']){
     const weight={accent:.38,beat:.264,subdivision:.192}[role];
     for(const limit of [.04,.82*60/240/12]){
       const make=output=>api.scheduleClick(ctx,0,{type:'core',role,duration:limit,output}).osc.buffer;
       const result=make(g.metro), mixed=make(g.click).getChannelData(0);
       const base=result.getChannelData(0), delta=result.getChannelData(1);
       const solo=base.map((x,i)=>x+delta[i]);
       if(!base.every((x,i)=>x===mixed[i])||base.length>limit*rate)throw Error('mixed '+name);
       for(const a of [base,solo]){
         if(!a.every(Number.isFinite)||a[0]||a.at(-1)||Math.abs(peak(a)-weight)>1e-6)
           throw Error('peak or edge '+name);
       }
       results.push({name,role,limit,solo:Array.from(solo),mixed:Array.from(base)});
     }
   }
 }
 // Test the shipped mixer, summing bus and its guard at the worst coincidence.
 ctx=new OfflineAudioContext(1,rate/10,rate);
 const g=UTAudio.mixer(ctx), pulse=UTMetronome.pulse(0,[100,100,100,100],4);
 UTAudio.setMetroLevel(ctx,false,'solo');
 UTAudio.scheduleClick(ctx,.04,{type:'core',role:'accent',pulse,output:g.metro});
 const audio=(await ctx.startRendering()).getChannelData(0);
 const source=results.find(r=>r.name==='live').solo;
 if(!audio.every((x,i)=>Math.abs(x-(source[i-Math.round(.04*rate)]||0)*1.65*1.4*17/16)<1e-6))
   throw Error('mixer or guard');
 return results;
}"""

def stats(samples,rate):
    x=np.asarray(samples)
    peak=np.max(abs(x))
    interp=np.max(abs(resample_poly(x,8,1,window=('kaiser',9))))
    assert peak < .94 and interp < 1
    n=rate//10
    power=x*x
    times=np.searchsorted(power.cumsum(),np.array([.1,.9])*power.sum())*1000/rate
    freq=np.fft.rfftfreq(n,1/rate)
    spec=abs(np.fft.rfft(x,n=n))**2
    spec/=spec.sum()
    rms=10*np.log10(power.sum()/n)
    def proxy(weights):
        burden=sum(a*np.exp(-.5*((freq-f)/width)**2) for f,width,a in weights)
        return rms+10*np.log10((spec/(1+burden)).sum())
    # Same stationary band weights as the LAB, no masking audio.
    low=proxy([(500,350,14),(950,420,9),(1600,480,5),(2900,600,1)])
    high=proxy([(950,400,4),(1750,460,9),(2650,720,8),(4150,800,6)])
    return [peak,interp,rms,freq[spec.argmax()],freq@spec,*times,
            *(100*spec[(freq>=a)&(freq<b)].sum() for a,b in ((1000,2000),(2000,5000),(5000,rate))),
            rms+20*np.log10(.68*17/16/peak),20*np.log10(peak*.037*17/16)-rms,low,high]

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--mute-audio'])
    page=browser.new_page(service_workers='block')
    for file in ('engine','metronome'):
        page.add_script_tag(path=str(Path(__file__).resolve().parents[1]/'audio'/(file+'.js')))
    # Isolate each side of the same transition before normalisation. Compare
    # the energy of their sum with the sum of their individual energies.
    for name,(body,edge,blend,hold,tau) in SHAPES.items():
        t=np.arange(1920)/48
        fade=np.sin(np.minimum(1,(t[-1]-t)/4)*np.pi/2)**2
        env=np.sin(np.minimum(1,t/.32)*np.pi/2)**2*fade*np.exp(-np.maximum(0,t-hold)/tau)
        u=.5-.5*np.cos(np.pi*np.minimum(1,t/blend))
        a=2*np.pi*1.16*edge*(t+.14*(1-np.exp(-t)))/1000
        b=2*np.pi*1.16*body*t/1000
        x=env*(1-u)*.64*(np.sin(a)+.24*np.sin(1.18*a)+.13*np.sin(1.57*a))
        y=env*u*(np.sin(b)+.16*np.sin(3*b)+.045*np.sin(2.27*b))
        print(name,'cross term dB',round(float(10*np.log10(((x+y)**2).sum()/(x@x+y@y))),4))
        if name=='E':
            expected=(x+y)/abs(x+y).max()*.38
    for rate in (44100,48000,96000):
        rows=page.evaluate(CHECK,dict(rate=rate,engine=ENGINE,shapes=SHAPES))
        print(rate,'peak interp RMS modeHz centerHz t10 t90 1-2k 2-5k 5k+ peakMatchedRms rmsMatchedPeak A B')
        for row in rows:
            for bus,level in [('solo',1.4),('mixed',1)]:
                s=stats(np.asarray(row[bus])*1.65*level*17/16,rate)
                if row['name']=='live':
                    selected=next(r for r in rows if r['name']=='E' and r['role']==row['role'] and r['limit']==row['limit'])
                    assert row[bus]==selected[bus]
                    if rate==48000 and row['role']=='accent' and row['limit']==.04 and bus=='solo':
                        assert np.max(abs(row[bus]-expected))<1e-6
                if row['name']=='live' or (rate==48000 and row['role']=='accent' and bus=='solo'):
                    print(row['name'],bus,row['role'],round(row['limit']*1000),*(round(float(x),3) for x in s))
    browser.close()
