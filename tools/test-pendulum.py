"""Run through the main dialog using a silent scheduler and controlled output delay."""
import os
from pathlib import Path
import runpy
from playwright.sync_api import sync_playwright

URL = os.environ.get("UT_TEST_URL","http://127.0.0.1:3000/")
FIXTURE = runpy.run_path(str(Path(__file__).with_name("test-metro-browser.py")))["FIXTURE"]
FRAMES = """([bpm,meter,skip])=>{
 const el=id=>document.getElementById('metro'+id);
 const set=(id,v)=>{el(id).value=v;el(id).dispatchEvent(new Event('change'))};
 const test=(ok,label)=>{if(!ok)throw Error([bpm,meter,skip,label].join(' '))};
 const lights=[...el('Stage').querySelectorAll('[data-light]')];
 const coords=()=>lights.map(g=>{
   const m=g.getScreenCTM();
   test(m.a<=1.801,'area');
   return [m.e,m.f];
 });
 const origin=JSON.stringify(coords());
 const flags=()=>lights.map(g=>Number(g.getAttribute('opacity')));
 const period=60/bpm*(meter===6?2:1);
 let now=0,draw,schedule;
 Object.defineProperties(AudioContext.prototype,{
   currentTime:{get:()=>now,configurable:true},baseLatency:{get:()=>.08,configurable:true},
   outputLatency:{get:()=>0,configurable:true},getOutputTimestamp:{value:undefined,configurable:true}
 });
 const raf=requestAnimationFrame,timer=setInterval;
 window.requestAnimationFrame=fn=>{draw=fn;return 1};
 window.setInterval=fn=>{schedule=fn;return -1};
 clicks.length=0;
 set('Bpm',bpm);set('Meter',meter);
 el('Toggle').click();
 const first=clicks[0].at,turns=8,seen=new Set();
 let frames=0,delay=0,maxOpacity=0;
 for(let n=0;n/60<first+.08+period*turns;n++){
   now=n/60;
   schedule();
   if(skip&&n>=18&&n<57)continue;
   draw();frames++;
   test(JSON.stringify(coords())===origin,'drifting ring');
   const at=now-.08,q=(at-first)/period,side=Math.floor(q+1e-8);
   const v=flags();
   if(q<0){test(!v.some(Boolean),'early');continue}
   const age=(at-clicks[side].at)*1000;
   test(Math.abs(clicks[side].at-first-period*side)<1e-6,'onset');
   test(!v[1-side%2],'double or wrong side');
   const rot=parseFloat(el('Stage').querySelector('[data-arm]').getAttribute('transform').slice(7));
   test(Math.abs(rot+46*Math.cos(q*Math.PI))<1e-5,'phase');
   if(age<110-1e-6){
     test(v[side%2]>0,'missing');
     const strong=side%(meter===6?3:meter)===0;
     test((lights[side%2].querySelector('[data-first]').getAttribute('opacity')==='1')===strong,'ring');
     test((el('Strong').textContent==='強拍')===strong,'downbeat');
     if(!seen.has(side)){delay=Math.max(delay,age);seen.add(side)}
     maxOpacity=Math.max(maxOpacity,...v);
   }
   if(age>=110+1e-6)test(!v.some(Boolean),'afterglow');
 }
 test(skip||(seen.size===turns&&delay<16.668),'missed turn');
 const reduced=matchMedia('(prefers-reduced-motion:reduce)').matches;
 test(maxOpacity<=(reduced ? .48 : .94)&&maxOpacity>.4,'contrast');
 el('Toggle').click();draw();
 test(!flags().some(Boolean),'stop');
 window.setInterval=timer;window.requestAnimationFrame=raf;
 return {frames,turns:seen.size,delay};
}"""

def open_panel(p):
    p.goto(URL)
    p.locator("#utSplash").wait_for(state="hidden")
    p.locator("#metroOpen").click()
    p.locator("#metroPendulum").click()

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--mute-audio'])
    p=browser.new_page(service_workers='block',has_touch=True)
    p.add_init_script(FIXTURE+"""
      localStorage.setItem('metro-color-metro','wood');
      Object.defineProperty(navigator,'audioSession',{value:{type:'auto'}});
    """)
    errors=[]
    p.on("pageerror",lambda e:errors.append(str(e)))
    p.set_default_timeout(7000)
    open_panel(p)
    assert p.locator('#metroColor').input_value()=='wood'
    p.locator('#metroColor').select_option('core')
    for bpm in (40,150,180,200,240):
        rows=[p.evaluate(FRAMES,[bpm,meter,False]) for meter in (2,3,4,6)]
        print('PASS',bpm,'BPM, all meters,',sum(r['frames'] for r in rows),'frames,',
              sum(r['turns'] for r in rows),'turns, %.2f ms max'%max(r['delay'] for r in rows))
        assert p.evaluate("navigator.audioSession.type")== 'playback'
    p.emulate_media(reduced_motion='reduce')
    p.set_viewport_size(dict(width=1920,height=1080))
    p.locator('#metroExpand').click()
    for meter in (2,3,4,6):
        p.evaluate(FRAMES,[240,meter,True])
    print('PASS 650 ms frame interruption, reduced motion, large dial')
    p.close()
    p=browser.new_page(service_workers='block',has_touch=True)
    p.add_init_script(FIXTURE)
    p.on("pageerror",lambda e:errors.append(str(e)))
    open_panel(p)
    def field(key):
        return p.locator('#metro'+key)
    handle=field('Stage').locator('[data-weight]')
    for w,h in [(320,568),(360,640),(375,667),(390,844),(412,915),(430,932),
                (568,320),(667,375),(844,390),(768,1024),(1024,768),(1280,720),(1920,1080)]:
        p.set_viewport_size(dict(width=w,height=h))
        ends=[]
        for zoom in [False,True]:
            if zoom:field('Expand').click()
            bottom=p.evaluate("""()=>{
              const d=document.querySelector('#metroDialog');
              d.scrollTop=0;
              const boxes=['Stage','DragHint','BeatNumber','Color','Toggle','Meter','Accent','Bpm']
                .map(id=>document.getElementById('metro'+id).getBoundingClientRect());
              if(d.scrollWidth>d.clientWidth+1||boxes.some(b=>b.width<1||b.top<d.getBoundingClientRect().top||b.bottom>d.getBoundingClientRect().bottom+1))throw Error('layout '+innerWidth);
              return Math.round(Math.max(...boxes.map(b=>b.bottom)));
            }""")
            ends.append(bottom)
            if zoom:field('Expand').click()
        print(w,h,'normal and expanded controls bottom',ends)
    p.set_viewport_size(dict(width=390,height=844))
    for key,value in [('Home',40),('ArrowDown',41),('PageDown',51),('End',240),('ArrowUp',239)]:
        handle.press(key)
        assert field('Bpm').input_value()==str(value)
    field('Bpm').fill("120")
    field('Bpm').press("Tab")
    assert handle.get_attribute('aria-valuenow')=='120'
    def center():
        rect=handle.bounding_box()
        return rect['x']+rect['width']/2,rect['y']+rect['height']/2
    x,y=center()
    p.mouse.move(x,y)
    p.mouse.down()
    p.mouse.move(x+70,y-120,steps=6)
    assert field('Bpm').input_value()=='40'
    p.mouse.move(x,y+130,steps=6)
    assert field('Bpm').input_value()=='240'
    p.mouse.up()
    p.mouse.move(x,y-80)
    assert field('Bpm').input_value()=='240'
    field('Toggle').click()
    p.wait_for_function("clicks.length>=2")
    cdp=p.context.new_cdp_session(p)
    def touch(kind,dy):
        points=[] if kind in ('touchEnd','touchCancel') else [dict(x=x,y=y+dy)]
        cdp.send('Input.dispatchTouchEvent',dict(type=kind,touchPoints=points))
    x,y=center()
    touch('touchStart',0)
    touch('touchMove',-30)
    p.wait_for_function("Number(document.getElementById('metroBpm').value)<240")
    touch('touchCancel',0)
    v=field('Bpm').input_value()
    x,y=center()
    touch('touchStart',0)
    touch('touchMove',40)
    touch('touchEnd',0)
    assert int(field('Bpm').input_value())>int(v)
    p.wait_for_function("clicks.length>=7")
    assert p.evaluate("""()=>{
       const times=clicks.map(c=>c.at);
       return times.every((t,i)=>!i||(t-times[i-1]>=.24999&&t-times[i-1]<=.6))&&
         times.slice(-2)[1]-times.at(-2)<.251;
    }""")
    field('Toggle').click()
    field('Color').select_option('electronic')
    open_panel(p)
    assert field('Color').input_value()=='electronic'
    field('Color').select_option('core')
    open_panel(p)
    assert field('Color').input_value()=='core'
    assert not errors, errors
    print('PASS key, pointer capture, live touch, cancel and restart, legacy preset and session')
    browser.close()
