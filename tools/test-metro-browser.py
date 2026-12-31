"""Follow real controls and scheduled nodes with silent clocks and a silent input."""
import argparse
import json
import os
from pathlib import Path
import shutil

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
RELEASE = json.loads((ROOT / "docs/product.json").read_text())["release"]

# Captured from the Build 207 QR. Keep this independent of the current encoder.
TASK_207 = (
    "eyJ2IjoxLCJmIjoidG9uZ3VpbmciLCJtIjoiY29uZGl0aW9ucyIsIm4iOjEsInQiOjAsInMiOnsibWV0ZXIiOiIzLzQiLCJi"
    "cG0iOjExNiwiY291bnRJbiI6MSwiZ3VpZGUiOmZhbHNlLCJzZWxlY3RlZCI6WyJUSyJdLCJvcmRlciI6InNlcXVlbmNlIiwi"
    "Y2hhbmdlIjoiYmFyIiwibWFya3MiOlsiLi4uLiIsIi4uLi4iLCIuLi4uIl0sInNlcXVlbmNlIjpbXSwic3RhZ2VSZXBlYXRz"
    "IjoyLCJsaW1pdCI6bnVsbCwicmFtcCI6bnVsbCwicmVzdCI6bnVsbH19"
)

# Keep the native graph, gain automation and ended listeners. No real microphone,
# media playback or pitched signal. Observe the scheduler before each silent timer.
FIXTURE = """
localStorage.setItem('count-language','off');
const edges=new WeakMap(), timers=new WeakMap();
window.clicks=[];
const connect=AudioNode.prototype.connect;
AudioNode.prototype.connect=function(node,...args){
    edges.set(this,node);return connect.call(this,node,...args);
};
for(const type of [AudioBufferSourceNode,OscillatorNode]){
    const start=type.prototype.start;
    type.prototype.start=function(at=0,offset=0,duration){
        const c=this.context;
        if(c instanceof OfflineAudioContext)return start.apply(this,arguments);
        if(this.buffer){
            window.clock=c;
            const bus=edges.get(edges.get(this)), graph=UTAudio.mixer(c);
            const name=Object.keys(graph).find(k=>graph[k]===bus);
            clicks.push({at,name,length:Math.round(this.buffer.duration*1000),source:this});
        }
        const timer=c.createConstantSource();
        timer.offset.value=0;
        timers.set(this,timer);
        timer.onended=()=>{timer.disconnect();this.dispatchEvent(new Event('ended'))};
        timer.connect(edges.get(this)||c.destination);timer.start(at);
        if(this.buffer)timer.stop(at+(duration??this.buffer.duration-offset));
    };
    type.prototype.stop=function(...args){
        this.cancelled=true;timers.get(this)?.stop(...args);
    };
}
navigator.mediaDevices.getUserMedia=async()=>{
    const stream=clock.createMediaStreamDestination();
    const zero=clock.createConstantSource();zero.offset.value=0;
    zero.connect(stream);zero.start();
    return stream.stream;
};
window.media=(selector,playing)=>{
    const audio=document.querySelector(selector);
    Object.defineProperty(audio,'paused',{configurable:true,value:!playing});
    audio.dispatchEvent(new Event(playing?'play':'pause'));
};
HTMLMediaElement.prototype.play=()=>Promise.reject(Error('media disabled'));
"""


def level(page, value, bus="metro"):
    page.wait_for_function("""([name,v])=>window.clock &&
        Math.abs(UTAudio.mixer(clock)[name].gain.value-v)<1e-5""", arg=[bus, value], timeout=4000)


def open_tonguing(page):
    title = "楽器演奏技術トレーニング"
    page.locator("#homePanel [data-screen=technique]").click()
    page.get_by_role("heading", name=title, exact=True).wait_for()
    cards = page.locator("#techniquePanel .home-card")
    assert cards.locator("strong").all_inner_texts() == ["タンギング", "ロングトーン"]
    assert cards.locator(".home-copy > span").all_inner_texts() == [
        "T・Kの反復と先読み練習", "音を伸ばして響きと音程を聴く"]
    page.locator("#techniquePanel [data-screen=tonguing]").click()
    page.locator("#tonguingContent h1").wait_for()
    assert page.locator("[data-t=page1]").is_visible()


def check_legacy_tonguing_task(page, url):
    saved = page.evaluate("localStorage.getItem('tonguing-settings-v1')")
    page.goto(url + "#task=" + TASK_207)
    page.locator(".learning-session").wait_for()
    assert page.locator("#techniquePanel").is_hidden() and page.locator("[data-t=page8]").is_visible()
    assert page.locator("[data-t=bpm]").input_value() == "116"
    assert page.locator("[data-t=meter]").input_value() == "3/4"
    assert not page.locator("[data-t=guide]").is_checked()
    page.locator("[data-t=back]").click()
    page.locator("#techniqueTitle").wait_for()
    assert "#task=" not in page.url and page.evaluate("localStorage.getItem('tonguing-settings-v1')") == saved
    print("PASS", url, "Build 207 QR task directly opened, settings preserved on return")


def check(page, smoke):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script(FIXTURE)
    page.set_default_timeout(12000)
    url = os.environ.get("UT_TEST_URL", "http://127.0.0.1:3000/")
    page.goto(url)
    page.locator("#utSplash").wait_for(state="hidden")
    assert page.locator('meta[name="app-version"]').get_attribute("content") == str(RELEASE["build"])
    assert page.locator('meta[name="app-release"]').get_attribute("content") == RELEASE["version"]
    # Verify the actual served engine as well as the release labels. These
    # contexts render only the three common clicks, with no playback device.
    levels = page.evaluate("""async()=>{
        const result=[];
        for(const type of ['electronic','wood','core'])for(const basics of [false,true]){
            const c=new OfflineAudioContext(1,9600,48000),g=UTAudio.mixer(c);
            const pulse=UTMetronome.pulse(0,[100,100,100,100],4);
            UTAudio.setMetroLevel(c,basics,'solo');
            UTAudio.scheduleClick(c,.1,{type,pulse,role:pulse.role,output:basics?g.basicsMetro:g.metro});
            const data=(await c.startRendering()).getChannelData(0).subarray(4800);
            result.push([Math.max(...data.map(Math.abs)),10*Math.log10(data.reduce((s,x)=>s+x*x,0)/data.length)]);
        }
        return result;
    }""")
    for (peak, db), expected in zip(levels, [-15.312, -15.312, -14.821, -14.821, -11.088, -11.088], strict=True):
        assert abs(peak - .9326625) < .00001 and abs(db - expected) < .002, levels
    print("PASS", url, "48 kHz 100 ms peak/RMS dBFS, normal and BASICS", levels)
    page.locator("[data-screen=tone]").click()
    page.locator("#metroOpen").click()
    assert page.locator("#metroColor").input_value() == "core"
    page.locator("#metroPendulum").click()
    weight = page.locator("#metroStage [data-weight]")
    assert page.locator("#metroStage [data-rings]").count() == 2
    weight.press("End")
    assert page.locator("#metroBpm").input_value() == "240"
    page.locator("#metroBpm").fill("120")
    page.locator("#metroBpm").press("Tab")
    page.locator("#metroToggle").click()
    level(page, 1.4)
    assert page.evaluate("clicks[0].name==='metro' && clicks[0].length===40")
    assert weight.get_attribute("aria-valuenow") == "120"
    page.wait_for_function("Array.from(document.querySelectorAll('#metroStage [data-light]')).some(g=>+g.getAttribute('opacity')>0)")
    page.locator("#metroColor").select_option("wood")
    page.wait_for_function("clicks.at(-1).length===55")
    page.locator("#metroColor").select_option("electronic")
    page.wait_for_function("clicks.at(-1).length===28")
    page.locator("#metroColor").select_option("core")
    page.wait_for_function("clicks.at(-1).length===40")
    page.locator("#metroStandard").click()
    page.locator("#metroClose").click()
    # Use a future pulse inside the 120 ms lookahead and verify its identity.
    page.wait_for_function("""()=>{
        if(clicks.at(-1).at-clock.currentTime<.045)return false;
        window.queued=clicks.at(-1);document.querySelector('#notes .note').click();return true;
    }""")
    level(page, 1)
    page.wait_for_function("clock.currentTime>queued.at+.04")
    assert page.evaluate("!queued.source.cancelled && clicks.filter(e=>e.at===queued.at).length===1")
    page.locator("[data-mode=major]").click()
    level(page, 1)
    page.locator("#now").click()
    level(page, 1.4)
    assert page.evaluate("clicks.every((e,i)=>!i||Math.abs(e.at-clicks[i-1].at-.5)<1e-6)")
    assert not errors, errors
    print("PASS", url, RELEASE["version"], RELEASE["build"],
          "core/wood/electronic, adjustable weight, fixed endpoints, standalone 1.4, note/chord 1, release 1.4, queued click and 120 BPM (silent)")
    if smoke:
        page.locator("#homeToggle").click()
        open_tonguing(page)
        assert page.locator("[data-t=patterns] button").count() == 30
        page.locator("[data-t=next]").click()
        page.locator("[data-t=countIn]").select_option("0")
        page.locator("[data-t=next]").click()
        page.locator("[data-t=single]").click()
        page.locator("[data-t=next]").click()
        page.locator("[data-t=all]").click()
        assert page.locator("[data-t=shapes] [aria-pressed=true]").count() == 9
        for _ in range(4):
            page.locator("[data-t=next]").click()
        lanes = page.locator(".tonguing-lane")
        assert "第1小節" in lanes.first.inner_text() and "第2小節" in lanes.last.inner_text()
        page.evaluate("clicks.length=0")
        page.locator("[data-t=start]").click()
        lanes.first.locator(".tonguing-guide").wait_for(state="visible")
        level(page, 1)
        assert page.evaluate("clicks[0].name==='metro'")
        page.locator("[data-t=start]").click()
        page.locator("[data-t=back]").click()
        page.locator("#techniqueTitle").wait_for()
        page.locator("#utModeMenu summary").click()
        page.locator("#toneToggle").click()
        page.locator("#notes").wait_for()
        page.locator("#utModeMenu summary").click()
        page.locator("#techniqueToggle").click()
        page.locator("#techniquePanel [data-screen=tonguing]").click()
        page.locator("#tonguingContent h1").wait_for()
        assert page.locator("[data-t=page1]").is_visible() and page.locator("[data-t=reuse]").is_visible()
        page.locator("#homeToggle").click()
        page.locator("#homeTitle").wait_for()
        check_legacy_tonguing_task(page, url)
        page.locator("#homeToggle").click()
        assert not errors, errors
        print("PASS", url, "tonguing via home and mode menu, back, 30 patterns, two bars, guide and common click")
        from lab_browser import smoke as lab_smoke
        lab_smoke(page)
        return
    page.locator("#judgeToggle").click()
    level(page, 1)
    page.wait_for_function("document.querySelector('#judgeToggle').getAttribute('aria-pressed')==='true'")
    page.locator("#judgeToggle").click()
    level(page, 1.4)
    page.locator("#metroOpen").click()
    page.locator("#freeStartMetro").click()
    level(page, 1)
    page.wait_for_function("document.querySelector('#freeBoxMetro').classList.contains('recording')")
    page.wait_for_timeout(550)
    page.locator("#freePauseMetro").click()
    page.wait_for_function("clock.state==='suspended'")
    page.locator("#freePauseMetro").click()
    page.wait_for_function("clock.state==='running'")
    level(page, 1)
    page.locator("#freeStartMetro").click()
    page.locator("#freeReview").wait_for()
    page.locator("#freeClose").click()
    page.locator("#metroToggle").click()
    level(page, 1.4)
    page.locator("#freeOpenMetro").click()
    level(page, 1.4)
    page.evaluate("media('#freeAudio',true)")
    level(page, .16)
    page.evaluate("media('#freeAudio',false)")
    level(page, 1.4)
    page.locator("#freeClose").click()
    page.locator("#metroClose").click()
    print("PASS judgement, silent recording, pause/resume, review open/play/pause")
    for screen in ("keyboard", "staff", "basics"):
        page.locator("#homeToggle").click()
        page.locator(f"[data-screen={screen}]").click()
        if screen == "basics":
            break
        page.locator("#metroOpen").click()
        page.locator("#metroToggle").click()
        level(page, 1.4)
        page.locator("#metroClose").click()
        if screen == "keyboard":
            page.locator("[data-kb-index='40']").click()
            level(page, 1)
            page.locator("#now").click()
        else:
            page.locator("#staffPanel > .ut-details > summary").first.click()
            page.locator("#staffTimbre + .ut-preview").click()
            level(page, .84)
        level(page, 1.4)
        if screen == "staff":
            page.locator("#staffScaleMode").click()
            page.evaluate("clicks.length=0")
            page.locator("#freeStart").click()
            page.locator("#utRecordCount[open]").wait_for()
            page.wait_for_timeout(660)
            assert page.evaluate("""()=>{
                const first=clicks.find(e=>e.name==='click').at;
                const beats=clicks.filter(e=>e.at>=first&&!e.source.cancelled);
                return beats.length===4&&beats.every(e=>e.name==='click');
            }""")
            page.locator("#utCountCancel").click()
            page.locator("#utRecordCount[open]").wait_for(state="hidden")
            print("PASS four recording count beats, no extra standalone clicks")
    page.locator("[data-b=all]").click()
    page.locator("[data-b=soloToggle]").click()
    level(page, 1.4, "basicsMetro")
    page.wait_for_function("clicks.at(-1).name==='basicsMetro'")
    page.locator("details.basics-teacher > summary").click()
    page.evaluate("""()=>{
        window.capture=navigator.mediaDevices.getUserMedia;
        navigator.mediaDevices.getUserMedia=()=>new Promise((_,reject)=>window.deny=reject);
    }""")
    page.locator("[data-b=record]").click()
    level(page, 1, "basicsMetro")
    page.evaluate("deny(new DOMException('cancel','NotAllowedError'))")
    level(page, 1.4, "basicsMetro")
    page.evaluate("navigator.mediaDevices.getUserMedia=window.capture")
    page.locator("[data-b=record]").click()
    level(page, 1, "basicsMetro")
    page.wait_for_function("document.querySelector('[data-b=recordStatus]').textContent.includes('録音中')")
    page.wait_for_timeout(550)
    page.locator("[data-b=record]").click()
    level(page, 1.4, "basicsMetro")
    page.locator("[data-b=review]").click()
    page.evaluate("media('[data-b=take]',true)")
    level(page, 1, "basicsMetro")
    page.evaluate("media('[data-b=take]',false)")
    level(page, 1.4, "basicsMetro")
    page.keyboard.press("Escape")
    page.locator("[data-b=play]").click()
    page.wait_for_function("clicks.at(-1).name==='basicsClick'")
    level(page, .54, "basicsClick")
    assert page.locator("[data-b=soloToggle]").get_attribute("aria-pressed") == "false"
    page.locator("[data-b=play]").click()
    page.locator("[data-b=soloToggle]").click()
    level(page, 1.4, "basicsMetro")
    page.wait_for_function("clicks.at(-1).name==='basicsMetro'")
    assert not errors, errors
    print("PASS keyboard, staff preview, BASICS solo, silent recording, review, count-in, solo again")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--smoke", action="store_true", help="Test public entry, tone controls and tonguing")
    args = parser.parse_args()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM") or shutil.which("chromium"),
                                     args=["--mute-audio"])
        try:
            check(browser.new_page(service_workers="block"), args.smoke)
        finally:
            browser.close()
