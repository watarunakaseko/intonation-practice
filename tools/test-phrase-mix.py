"""Run against local HTTP. Only generated test signals, no device or user data."""
import os
import time
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

url = os.getenv("UT_TEST_URL", "http://127.0.0.1:8765/")
assert urlsplit(url).hostname in ("127.0.0.1", "localhost")

# Keep native clocks, nodes and automation. Replace only the microphone and
# Audio Session. Trace start/stop, failed or late resume, and gain changes.
FIXTURE = """
const trace=window.trace=[], nodes=window.nodes=[], edges=new WeakMap()
let type='ambient'
Object.defineProperty(navigator,'audioSession',{configurable:true,value:{
  get type(){return type}, set type(v){trace.push(v);type=v}
}})
const resume=AudioContext.prototype.resume
AudioContext.prototype.resume=function(){
  trace.push('resume')
  if(window.deny)return Promise.reject(new DOMException('test','NotAllowedError'))
  if(window.hold)return new Promise(resolve=>window.release=resolve)
  return resume.call(this)
}
const connect=AudioNode.prototype.connect
AudioNode.prototype.connect=function(to,...args){edges.set(this,to);return connect.call(this,to,...args)}
for(const Node of [AudioBufferSourceNode,OscillatorNode]){
  const {start,stop}=Node.prototype
  Node.prototype.start=function(at,...args){
    if(this.context!==window.mic){
      const node={source:this,at,stop:null,ended:false,level:edges.get(edges.get(this)).gain}
      this.test=node
      nodes.push(node)
      this.addEventListener('ended',()=>node.ended=true)
    }
    return start.call(this,at,...args)
  }
  Node.prototype.stop=function(at=0){
    if(this.test)this.test.stop=at
    return stop.call(this,at)
  }
}
navigator.mediaDevices.getUserMedia=async()=>{
  if(Object.hasOwn(navigator,'audioSession')&&type!=='play-and-record')throw Error('capture session required')
  const ctx=window.mic=new AudioContext(),osc=ctx.createOscillator(),out=ctx.createMediaStreamDestination()
  osc.frequency.value=window.silentTake?0:442
  osc.connect(out)
  osc.start()
  await ctx.resume()
  return out.stream
}
"""

# Use the production scheduling path with native OfflineAudioContext rendering.
# Supply just the real-time context's running/resume contract to that context.
RENDER = """
async rate=>{
  const {listen}=await import('./audio.mjs')
  const {comparison,results}=await import('./review.mjs')
  const samples=Float32Array.from({length:rate*1.2},(_,i)=>Math.sin(2*Math.PI*443*i/rate))
  const original=samples.slice(),state={a4:440,instrument:'C'}
  // Explicitly confirmed regions over continuous PCM, leaving a recording-only gap.
  const take={rate,samples,segments:[{start:.1,end:.8,index:0,attack:true,manual:true},{start:.9,end:1.1,index:1,attack:true,manual:true}],
    frames:Array.from({length:120},(_,j)=>({t:j/100,hz:443,confidence:1}))}
  const notes=[{midi:69,cents:0,change:{fraction:.5,cents:20}},{midi:69,cents:0}]
  const {tones}=comparison(take,notes,results(take,notes,440,false))
  async function render(recording,model){
    const ctx=new OfflineAudioContext(1,Math.round(1.3*rate),rate)
    window.AudioContext=function(){return ctx}
    let closed=false
    Object.defineProperty(ctx,'state',{get:()=>closed?'closed':'running'})
    ctx.resume=async()=>{}
    let message
    await listen(take,0,1.2,m=>message=m,{tones,state,levels:{recording,model}})
    if(!message.endsWith('再生中'))throw Error(message)
    const buffer=await ctx.startRendering()
    closed=true
    return buffer.getChannelData(0)
  }
  const rec=await render(100,0),guide=await render(0,100),mix=await render(100,100)
  const frame=t=>Math.round(t*rate)
  const peak=(data,a=0,b=1.3)=>data.subarray(frame(a),frame(b)).reduce((p,x)=>Math.max(p,Math.abs(x)),0)
  function measure(a,b,f){
    let best=0,hz=0
    for(let j=-100;j<=100;j++){
      const test=f+j/100
      let x=0,y=0
      for(let k=frame(a);k<frame(b);k++){
        const phase=2*Math.PI*test*k/rate
        const v=guide[k]*Math.sin(Math.PI*(k-frame(a))/(frame(b)-frame(a)))**2
        x+=v*Math.cos(phase);y+=v*Math.sin(phase)
      }
      if(x*x+y*y>best){best=x*x+y*y;hz=test}
    }
    return hz
  }
  const maxError=peak(mix.map((v,i)=>v-rec[i]-guide[i]))
  const recError=peak(samples.map((v,i)=>rec[i+frame(.05)]-.64*v),.005,1.195)
  const silence=Math.max(peak(guide,0,.15),peak(guide,.85,.95),peak(guide,1.15),peak(mix,0,.05),peak(mix,1.25))
  const edge=Math.max(peak(guide,.15,.155),peak(guide,.845,.85))
  return {rate,maxError,recError,silence,edge,peak:peak(mix),model:peak(guide),
    hz:[measure(.2,.45,440),measure(.55,.8,445)],mid:peak(guide,.497,.503),
    unchanged:samples.every((x,i)=>x===original[i])}
}
"""


def check_render(browser):
    page = browser.new_page()
    page.goto(url + "lab/phrase/")
    for rate in (44100, 48000):
        data = page.evaluate(RENDER, rate)
        print("render", data, flush=True)
        assert data["unchanged"] and data["maxError"] < 2e-6 and data["recError"] < 2e-6
        assert data["silence"] < 1e-6 and data["edge"] < .06 and data["mid"] > .08
        assert .64 < data["peak"] < .94 and .08 < data["model"] <= .28
        assert abs(data["hz"][0]-440) < .03 and abs(data["hz"][1]-440*2**(20/1200)) < .03
    page.close()


def check_entry(browser):
    page = browser.new_page(viewport={"width":375,"height":812}, has_touch=True,
                            is_mobile=True, service_workers="block")
    errors, requests = [], []
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.on("request",lambda r:requests.append(r.url))
    page.add_init_script(FIXTURE)
    page.set_default_timeout(6000)
    page.goto(url)
    if page.locator("#utSplash").is_visible():
        page.locator("#utSplash").tap()
    page.locator('a[href="./lab/"]').tap()
    page.locator("#phrase").tap()
    pad = page.locator('.pe-surface button[aria-label="A4"]')
    pad.tap()
    pad.tap()
    def wait(condition):
        deadline=time.monotonic()+4
        while not page.evaluate(condition):
            assert time.monotonic()<deadline, (condition, page.evaluate("nodes.map(n=>[n.level.value,n.ended])"))
            page.wait_for_timeout(15)

    def tap(label):
        page.get_by_text(label,exact=True).first.tap()
    tap("2　録音")
    tap("● 録音開始")
    page.wait_for_selector("text=■ 録音停止")
    page.wait_for_timeout(1250)
    tap("■ 録音停止")
    page.wait_for_selector("#takeButtons")
    assert page.evaluate("navigator.audioSession.type==='ambient'")
    page.evaluate("mic.close()")
    requests.clear()
    mix = page.get_by_role("button",name="録音＋お手本",exact=True)
    status = page.locator(".playback-status")
    assert mix.is_disabled(),page.inner_text("#review")
    page.select_option("#review select",index=1)
    assert "不確か" in page.inner_text("#mixInfo")
    seek=page.get_by_label("録音の再生位置")
    graph=page.locator("#review canvas")
    graph.tap()
    pos=float(seek.input_value())
    assert pos>.4 and "停止" in status.inner_text()
    tap("区間・対応を修正")
    page.get_by_label("分割 秒").focus()
    graph.tap(position={"x":45,"y":35})
    assert 0<float(page.get_by_label("分割 秒").input_value())<pos
    assert float(seek.input_value())==pos
    page.get_by_label("分割 秒").fill("0.5")
    tap("再発音で分割")
    tap("全体に戻る")
    length=float(seek.get_attribute("max"))
    assert length>1 and seek.input_value()=="0" and not page.evaluate("nodes.length")
    assert mix.is_enabled(),page.inner_text("#review")
    for width,height in [(320,568),(812,375),(768,1024),(375,812)]:
        page.set_viewport_size({"width":width,"height":height})
        assert page.evaluate("""document.documentElement.scrollWidth<=innerWidth &&
          [...document.querySelectorAll('#transport button,.mix-levels input')].every(el=>
            el.getBoundingClientRect().height>=44 && el.scrollWidth<=el.clientWidth)""")
    page.evaluate("trace.length=0")
    mix.tap()
    wait("nodes.length===3")
    assert page.evaluate("""trace.join()==='playback,resume' &&
      nodes[0].source.context===nodes[2].source.context &&
      nodes[0].at===nodes[2].at && nodes[0].stop===nodes[1].at &&
      Math.abs(nodes[0].stop-nodes[0].at-.5)<1e-5 &&
      nodes[2].source.playbackRate.value===1""")
    page.get_by_label("録音の音量").fill("0")
    wait("nodes[2].level.value===0 && Math.abs(nodes[0].level.value-.098)<1e-6")
    page.get_by_label("お手本の音量").fill("100")
    wait("nodes[2].level.value===0 && Math.abs(nodes[0].level.value-.28)<1e-6")
    page.get_by_label("録音の音量").fill("100")
    wait("Math.abs(nodes[2].level.value-.64)<1e-6")
    page.select_option("#review select",index=1)
    wait("nodes.every(n=>n.ended)")
    assert page.evaluate("navigator.audioSession.type==='ambient'")
    mix.tap()
    wait("nodes.length===5")
    assert page.evaluate("""nodes[3].at===nodes[4].at && nodes[4].source.buffer.duration===.5 &&
      nodes[4].source.buffer.getChannelData(0).every((x,i)=>x===nodes[2].source.buffer.getChannelData(0)[i])""")
    wait("nodes.every(n=>n.ended) && navigator.audioSession.type==='ambient'")
    assert "終わり" in status.inner_text()
    page.select_option("#review select",index=2)
    mix.tap()
    wait("nodes.length===7")
    assert page.evaluate("""nodes[5].at===nodes[6].at &&
      Math.abs(nodes[5].stop-nodes[5].at-nodes[6].source.buffer.duration)<1e-6 &&
      nodes[6].source.buffer.getChannelData(0).every((x,i)=>
        x===nodes[2].source.buffer.getChannelData(0)[i+nodes[4].source.buffer.length])""")
    # Multiple starts in a single task, a running replacement, and an explicit stop.
    mix.evaluate("b=>{for(let i=0;i<10;i++)b.click()}")
    wait("nodes.length>=9")
    tap("区間再生")
    tap("お手本")
    tap("停止")
    wait("nodes.every(n=>n.ended)")
    assert "停止" in status.inner_text()
    page.evaluate("window.deny=true")
    mix.tap()
    assert "許可" in status.inner_text() and page.evaluate("navigator.audioSession.type==='ambient'")
    page.evaluate("window.deny=false;window.hold=true;window.count=nodes.length")
    mix.tap()
    tap("停止")
    page.evaluate("release()")
    assert page.evaluate("nodes.length===count")
    mix.tap()
    wait("document.querySelector('.playback-status').textContent.includes('タイムアウト')")
    page.evaluate("release()")
    assert page.evaluate("nodes.length===count && navigator.audioSession.type==='ambient'")
    mix.tap()
    page.evaluate("window.hold=false")
    tap("区間再生")
    page.evaluate("release()")
    assert page.evaluate("nodes.length===count+1 && navigator.audioSession.type==='playback'")
    tap("平均律")
    wait("nodes.every(n=>n.ended)")
    page.evaluate("navigator.audioSession.type='play-and-record'")
    mix.tap()
    tap("停止")
    assert page.evaluate("navigator.audioSession.type==='play-and-record'")
    page.evaluate("delete navigator.audioSession")
    mix.tap()
    assert "再生中" in status.inner_text()
    page.evaluate("Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'))")
    wait("nodes.every(n=>n.ended)")
    page.evaluate("delete document.hidden")
    mix.tap()
    tap("1　登録")
    wait("nodes.every(n=>n.ended)")
    assert all(r==url+"icon.svg" for r in requests),requests
    # Keep a silent second take as a control. Switching back must
    # recover the first take's manual split and cancel the other take's sound.
    page.evaluate("window.silentTake=true")
    tap("2　録音")
    tap("● 録音開始")
    page.wait_for_selector("text=■ 録音停止")
    page.wait_for_timeout(900)
    tap("■ 録音停止")
    page.wait_for_selector("#takeButtons")
    page.evaluate("mic.close()")
    assert mix.is_disabled() and "発音候補 0 回" in page.inner_text("#review"),page.inner_text("#review")
    tap("録音再生")
    tap("録音 1")
    wait("nodes.every(n=>n.ended)")
    assert mix.is_enabled()
    mix.tap()
    assert "再生中" in status.inner_text()
    tap("録音 2")
    wait("nodes.every(n=>n.ended)")
    assert mix.is_disabled()
    tap("録音 1")
    for index in [1,2]:
        page.select_option("#review select",index=index)
        graph.tap()
        start=float(seek.input_value())
        end=float(seek.get_attribute("max"))
        assert float(seek.get_attribute("min"))<start<end
        mix.tap()
        wait("nodes.at(-1).source.buffer && !nodes.at(-1).ended")
        duration=page.evaluate("nodes.at(-1).source.buffer.duration")
        assert abs(duration-(end-start))<.001
        assert page.evaluate("nodes.at(-1).at===nodes.at(-2).at")
        tap("全体に戻る")
        wait("nodes.every(n=>n.ended)")
        assert seek.input_value()=="0" and float(seek.get_attribute("max"))==length
        assert page.get_by_label("録音の音量").input_value()=="100"
    mix.tap()
    page.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide'))")
    wait("nodes.every(n=>n.ended)")
    assert page.locator('#takeButtons').count()==0
    assert not errors,errors
    assert page.evaluate("!localStorage.getItem('ultra-lab.phrase.v1')")
    print("PASS entry, capture, repeat/split, PCM, mix, stop/restart, session, errors, mobile, no playback requests")
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM","/usr/bin/chromium"),args=["--mute-audio"])
        check_render(browser)
        check_entry(browser)
        browser.close()
