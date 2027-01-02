"""Exercise the actual practice buttons with a synthetic mic and a strict Audio Session."""
import os
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright, expect

URL = os.getenv("UT_TEST_URL", "http://127.0.0.1:8765/")
assert urlsplit(URL).hostname in ("127.0.0.1", "localhost")
FIXTURE = """
const probe=window.probe={type:'playback',changes:[],calls:[],tracks:[],contexts:[],pending:[]};
Object.defineProperty(navigator,'audioSession',{get(){
  if(probe.fault==='missing')return undefined;
  return {
    get type(){return probe.type},
    set type(v){
      if(probe.fault==='locked')throw Error('read-only');
      probe.type=v;probe.changes.push(v);
    }
  };
}});
const NativeContext=AudioContext;
window.AudioContext=class extends NativeContext {
  constructor(){
    super();
    probe.contexts.push(this);
    probe.initial=[probe.type,window.event?.type,window.event?.isTrusted];
  }
  get state(){return probe.fault==='resume'?'suspended':super.state}
  resume(){
    if(probe.fault==='resume')return Promise.reject(Error('cannot resume'));
    return super.resume();
  }
  createGain(){
    if(probe.fault==='init')throw Error('mixer failed');
    return super.createGain();
  }
  createMediaStreamSource(stream){
    if(probe.fault==='source')throw Error('failed to connect');
    return super.createMediaStreamSource(stream);
  }
};
Object.defineProperty(navigator,'mediaDevices',{value:{}});
navigator.mediaDevices.getUserMedia=async ({audio})=>{
  probe.calls.push([probe.type,audio.echoCancellation]);
  if(navigator.audioSession&&probe.type!=='play-and-record')
    throw new DOMException('AudioSession category is not compatible with audio capture.','InvalidStateError');
  if(probe.fault==='deny')throw new DOMException('denied','NotAllowedError');
  if(probe.fault==='wait')await new Promise(resolve=>probe.pending.push(resolve));
  const ctx=probe.mic??=new NativeContext();
  const out=ctx.createMediaStreamDestination(),osc=ctx.createOscillator();
  osc.frequency.value=442;osc.connect(out);osc.start();
  await ctx.resume();
  probe.tracks.push(out.stream.getAudioTracks()[0]);
  return out.stream;
};
"""


def home(browser):
    page = browser.new_page(viewport={"width": 390, "height": 844}, has_touch=True)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(8000)
    page.add_init_script(FIXTURE)
    page.goto(URL)
    page.locator("#utSplash").wait_for(state="hidden")
    return page


def longtone(p):
    p.tap("#homePanel [data-screen=technique]")
    p.tap("#techniquePanel [data-screen=longtone]")
    step = lambda: p.tap("[data-l=next]")
    step()
    p.select_option("[data-l=type]", "sequence")
    p.select_option("[data-l=register]", "3")
    for name in ["E", "F"]:
        p.select_option("[data-l=name]", name)
        p.tap("[data-l=add]")
    step()
    p.select_option("[data-l=countIn]", "0")
    step()
    p.fill("[data-l=hold]", "6")
    p.fill("[data-l=rest]", "2")
    step()
    p.select_option("[data-l=limit]", "time")
    p.fill("[data-l=minutes]", "9")
    p.fill("[data-l=seconds]", "28")
    step()
    p.select_option("[data-l=guide]", "rest")
    p.select_option("[data-l=record]", "record")
    step()
    expect(p.locator("[data-l=start]")).to_be_hidden()
    assert p.evaluate("!probe.calls.length")
    step()
    assert p.evaluate("!probe.calls.length")
    for field, value in dict(current="ファ♯3", concert="実音 E3", future="ソ3", actual="実音 F3",
                             beats="あと6拍", ahead="休息 2拍", remain="残り 9:28", cue="休息中のみ").items():
        expect(p.locator(f"[data-l={field}]")).to_have_text(value)


def retry(p, fault):
    p.evaluate("fault=>{probe.fault=fault;probe.changes=[]}", fault)
    p.tap("[data-l=start]")


def duplex(p):
    # Trigger another actual initAudioFromTap handler even while its panel is hidden.
    p.evaluate("document.querySelector('.ut-preview').click()")
    assert p.evaluate("""probe.type==='play-and-record' && probe.changes.length>=2 &&
                      probe.changes.every(t=>t==='play-and-record')"""), p.evaluate("probe.changes")


def released(p):
    p.wait_for_function("probe.type==='playback' && probe.tracks.every(t=>t.readyState==='ended')")


def check_longtone(p):
    longtone(p)
    error = p.locator("[data-l=error]")
    for fault, text in [("init", "もう一度"), ("deny", "許可"), ("source", "もう一度"),
                        ("resume", "もう一度"), ("locked", "音声を切り替え")]:
        retry(p, fault)
        expect(error).to_contain_text(text)
        expect(p.locator("[data-l=start]")).to_have_text("● 再挑戦")
        assert "AudioSession" not in error.inner_text()
        released(p)
        if fault == "init":
            assert p.evaluate("!probe.calls.length && probe.contexts[0].state==='closed'")
    assert p.evaluate("probe.initial.join()==='play-and-record,click,true'")
    assert p.evaluate("probe.calls[0].join()==='play-and-record,false'")
    retry(p, "wait")
    p.wait_for_function("probe.pending.length===1")
    duplex(p)
    p.tap("[data-l=start]")
    expect(error).to_contain_text("中止")
    released(p)
    retry(p, "")
    expect(p.locator("[data-l=start]")).to_contain_text("録音中")
    p.evaluate("probe.pending.shift()()")
    p.wait_for_function("probe.tracks.length===4 && probe.tracks.at(-1).readyState==='ended'")
    assert p.evaluate("probe.tracks[2].readyState==='live'")
    duplex(p)
    p.wait_for_timeout(750)
    p.tap("[data-l=start]")
    p.locator(".lt-take").wait_for()
    released(p)
    p.locator(".lt-take button").first.tap()
    p.wait_for_function("document.querySelector('.lt-seek').value>.01")
    assert p.evaluate("probe.type==='playback'")
    retry(p, "missing")
    expect(p.locator("[data-l=start]")).to_contain_text("録音中")
    assert p.evaluate("!probe.changes.length")
    p.evaluate("window.dispatchEvent(new Event('pagehide'))")
    released(p)
    retry(p, "wait")
    p.wait_for_function("probe.pending.length===1")
    p.tap("#homeToggle")
    released(p)
    p.evaluate("probe.pending.shift()()")
    p.wait_for_function("probe.tracks.length===6")
    released(p)
    print("PASS longtone E3/F3, tap, init/permission/source/session errors, cancel, late stream, retry, replay, missing API, exit")
    p.close()


def check_shared(p):
    p.tap("#homePanel [data-screen=technique]")
    p.tap("#techniquePanel [data-screen=tonguing]")
    for button in ("next", "next", "single", "next", "all", "next", "next", "next", "next"):
        p.tap(f"[data-t={button}]")
    p.evaluate("probe.fault='wait'")
    p.tap("[data-t=record]")
    p.wait_for_function("probe.pending.length===1")
    p.tap("[data-t=start]")
    duplex(p)
    p.evaluate("probe.pending.shift()()")
    expect(p.locator("[data-t=recordStatus]")).to_contain_text("録音中")
    duplex(p)
    p.tap("#homeToggle")
    released(p)
    p.tap("#homePanel [data-screen=basics]")
    p.tap("[data-b=all]")
    p.tap("details.basics-teacher > summary")
    p.evaluate("probe.changes=[]")
    p.tap("[data-b=record]")
    p.wait_for_function("probe.pending.length===1")
    duplex(p)
    p.tap("#homeToggle")
    released(p)
    p.tap("#homePanel [data-screen=tone]")
    p.evaluate("probe.changes=[]")
    p.tap("#judgeToggle")
    p.wait_for_function("probe.pending.length===2")
    p.evaluate("probe.pending.shift()()")
    p.wait_for_function("probe.tracks.length===2 && probe.tracks.at(-1).readyState==='ended'")
    duplex(p)
    p.evaluate("probe.pending.shift()()")
    expect(p.locator("#judgeToggle")).to_have_attribute("aria-pressed", "true")
    p.tap("#judgeToggle")
    released(p)
    assert p.evaluate("probe.calls.every(c=>c[0]==='play-and-record')")
    p.evaluate("probe.changes=[]")
    p.tap("#freeStart")
    p.wait_for_function("probe.pending.length===1")
    duplex(p)
    p.tap("#homeToggle")
    released(p)
    p.tap("#homePanel [data-screen=song]")
    p.tap("#songSetup [data-song-range=written]")
    p.tap("#songRecordStart:enabled")
    p.wait_for_function("probe.pending.length===2")
    p.evaluate("probe.pending.shift()()")
    p.wait_for_function("probe.tracks.length===4 && probe.tracks.at(-1).readyState==='ended'")
    p.evaluate("probe.changes=[]")
    p.evaluate("document.querySelector('.ut-preview').click()")
    duplex(p)
    p.evaluate("probe.pending.shift()()")
    p.locator("#utRecordCount[open]").wait_for()
    duplex(p)
    p.tap("#utCountCancel")
    released(p)
    assert p.evaluate("probe.calls.every(c=>c[0]==='play-and-record')")
    print("PASS tonguing, BASICS, free recording, delayed grants during pitch judgement and song recording")
    p.close()


if __name__ == "__main__":
    errors = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM", "/usr/bin/chromium"), args=["--mute-audio"])
        check_longtone(home(browser))
        check_shared(home(browser))
        browser.close()
        assert not errors, errors
