"""Inspect SVG frames from the LAB controls against scheduled, silent source times."""
import os
from pathlib import Path
import runpy
from playwright.sync_api import sync_playwright

URL = os.getenv("UT_TEST_URL", "http://127.0.0.1:3000/")
FIXTURE = runpy.run_path(str(Path(__file__).with_name("test-metro-browser.py")))["FIXTURE"]
# Only the audio clock, output delay, scheduler wakeups and frame delivery
# are controlled. Use the actual UI, timeline, pendulum and scheduled onsets.
CLOCK = """
window.sim={time:0,delay:.08};
Object.defineProperties(AudioContext.prototype,{
  currentTime:{get:()=>sim.time}, baseLatency:{get:()=>sim.delay},
  outputLatency:{get:()=>0}, getOutputTimestamp:{value:undefined}
});
const interval=window.setInterval;
window.setInterval=(fn,ms,...args)=>{
  if(ms!==22)return interval(fn,ms,...args);
  sim.schedule=fn;
  return 0;
};
window.inspectTurn=async ({id,bpm,meter,design,count})=>{
  const el=key=>document.getElementById(key);
  const set=(key,value)=>{
    el(key).value=value;
    el(key).dispatchEvent(new Event('change'));
  };
  const check=(ok,msg)=>{if(!ok)throw Error([id,bpm,meter,design,msg].join(' '))};
  set('design',design);
  set('emphasis',id);
  set('bpm',bpm);
  set('meter',meter);
  const lights=[...document.querySelectorAll('[data-fixed]')];
  const centers=()=>lights.map(g=>{
    const m=g.querySelector('[data-dots]').getScreenCTM();
    check(m.a<=2.001,'oversize');
    return [m.e,m.f];
  });
  const origin=JSON.stringify(centers());
  const left=centers()[0],right=centers()[1];
  check(left[0]<right[0]&&Math.abs(left[1]-right[1])<.01,'endpoints');
  const flags=()=>lights.map(g=>Number(g.getAttribute('opacity')));
  const frame=window.requestAnimationFrame;
  window.requestAnimationFrame=fn=>{sim.draw=fn;return 0};
  sim.time=0;
  clicks.length=0;
  await el('play').onclick();
  const period=60/bpm*(meter===6?2:1);
  const expected=[130,100,85,145,115,125][Number(id.slice(1))-8];
  const firstAt=clicks[0].at;
  const delays=[], radii=new Set();
  let frames=0,last=-1,glow=0;
  for(;frames/60<firstAt+sim.delay+period*count;frames++){
    sim.time=frames/60;
    sim.schedule();
    sim.draw();
    const at=sim.time-sim.delay;
    const turn=Math.floor((at-firstAt)/period+1e-8);
    const values=flags();
    check(JSON.stringify(centers())===origin,'moving centre');
    if(turn<0){check(!values.some(Boolean),'early light');continue}
    const side=turn%2;
    const onset=clicks[turn]?.at;
    check(Math.abs(onset-firstAt-turn*period)<1e-6,'missed or duplicate click');
    const age=(at-onset)*1000;
    check(values[1-side]===0,'wrong side or overlap');
    if(age>=expected+.0001)check(values[side]===0,'afterglow');
    if(age<expected-.001)check(values[side]>0,'missing cue');
    if(values[side]){
      const down=turn%(meter===6?3:meter)===0;
      check([...lights[side].querySelectorAll('[data-downbeat]')].every(
        x=>x.getAttribute('opacity')===(down?'1':'0')),'downbeat');
      check(el('beat').textContent.includes('強拍')===down,'beat number');
      if(last!==turn){delays.push(age);last=turn}
      glow=Math.max(glow,values[side]);
      if(id==='E11')radii.add(lights[side].querySelector('[data-ring]').getAttribute('r'));
    }
  }
  el('play').click();
  window.requestAnimationFrame=frame;
  check(!flags().some(Boolean)&&delays.length===count,'stop or turn count');
  check(Math.min(...delays)>=-.001&&Math.max(...delays)<=1000/60+.001,'delay');
  if(id==='E11')check(matchMedia('(prefers-reduced-motion: reduce)').matches?
      radii.size===1:radii.size>1,'radius');
  return {frames,delay:Math.max(...delays),glow};
};
"""

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM"), args=["--mute-audio"])
    page = browser.new_page(viewport=dict(width=1024, height=768), service_workers="block")
    page.add_init_script(FIXTURE + CLOCK)
    page.goto(URL)
    page.locator('a[href="./lab/"]').click()
    page.locator("#play").wait_for()
    def inspect(id, bpm, meter=4, design="P01", count=8):
        return page.evaluate("args=>inspectTurn(args)", dict(id=id, bpm=bpm, meter=meter, design=design, count=count))

    for tempo in (40, 150, 180, 200, 240):
        rows = [inspect(f"E{i:02}", tempo) for i in range(8, 14)]
        print("PASS", tempo, "BPM,", sum(r["frames"] for r in rows),
              "frames, 48 turns, max onset delay %.2f ms" % max(r["delay"] for r in rows))
    for meter in (2, 3, 6):
        for i in range(8, 14):
            inspect(f"E{i:02}", 240, meter)
    page.set_viewport_size(dict(width=1920, height=1080))
    page.locator("#zoom").click()
    page.emulate_media(reduced_motion="reduce")
    for i in range(13):
        for j in range(8, 14):
            assert inspect(f"E{j:02}", 240, design=f"P{i:02}", count=2)["glow"] <= .6
    print("PASS 2/4, 3/4 and 6/8, 13 enlarged designs with reduced motion")
    browser.close()
