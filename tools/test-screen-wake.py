"""Follow the real home entries with an observable Screen Wake Lock and fake mic."""
import os
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

URL = os.getenv("UT_TEST_URL", "http://127.0.0.1:8765/")
assert urlsplit(URL).hostname in ("127.0.0.1", "localhost")
MOCK = """
const wake=window.wake={requests:0,held:0,peak:0,pending:[],errors:[]};
Object.defineProperty(navigator,'wakeLock',{value:location.search==='?missing'?undefined:{
  async request(type){
    if(type!=='screen')wake.errors.push(type);
    wake.requests++;
    if(location.search==='?denied')throw new DOMException('power','NotAllowedError');
    if(wake.delay)await new Promise(resolve=>wake.pending.push(resolve));
    wake.peak=Math.max(wake.peak,++wake.held);
    const sentinel=wake.lock=new EventTarget();
    sentinel.released=false;
    sentinel.release=async()=>{
      if(sentinel.released)wake.errors.push('double release');
      sentinel.released=true;wake.held--;
      sentinel.dispatchEvent(new Event('release'));
    };
    return sentinel;
  }
}});
window.hide=value=>{
  Object.defineProperty(document,'hidden',{configurable:true,value});
  document.dispatchEvent(new Event('visibilitychange'));
};
const mic=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
navigator.mediaDevices.getUserMedia=async options=>{
  if(wake.deferMic)await new Promise(resolve=>wake.grant=resolve);
  return mic(options);
};
"""


def check(p):
    def click(selector):
        p.locator(selector).first.click()

    def held(n):
        p.wait_for_function("n=>wake.held===n", arg=n)
        assert p.evaluate("wake.peak<=1 && !wake.errors.length"), p.evaluate("wake")

    def home(screen):
        if not p.is_visible("#homePanel"):
            click("#homeToggle")
        held(0)
        click(f"#homePanel [data-screen={screen}]")

    def entry(suffix=""):
        p.goto(URL+suffix)
        p.locator("#utSplash").wait_for(state="hidden")
        assert p.evaluate("wake.requests===0")

    for suffix in ("?missing", "?denied"):
        entry(suffix)
        home("tone")
        click("#metroOpen")
        click("#metroToggle")
        p.wait_for_function("document.querySelector('#metroToggle').ariaPressed==='true'")
        click("#metroToggle")
        held(0)
        assert p.evaluate("wake.requests") == int(suffix == "?denied")
    print("PASS unsupported / denied without disabling playback")

    entry()
    home("tone")
    click("#notes .note")
    held(1)
    click("[data-mode=major]")
    click("#componentBtn")
    click("#metroOpen")
    click("#metroToggle")
    click("#metroClose")
    click("#now")
    p.wait_for_timeout(180)
    held(1)
    assert p.evaluate("wake.requests===1")
    p.evaluate("hide(true)")
    held(0)
    p.evaluate("hide(false)")
    held(1)
    p.evaluate("wake.lock.release()")
    p.wait_for_function("wake.requests===3 && wake.held===1")
    p.evaluate("wake.lock.release()")
    p.wait_for_timeout(1100)
    held(0)
    click("#metroOpen")
    click("#metroToggle")
    p.evaluate("wake.delay=true")
    click("#metroToggle")
    p.wait_for_function("wake.pending.length===1")
    click("#metroToggle")
    click("#metroToggle")
    p.evaluate("wake.delay=false;wake.pending.shift()()")
    p.wait_for_function("wake.requests===5 && wake.held===1")
    click("#metroToggle")
    held(0)
    p.evaluate("wake.delay=true")
    click("#metroToggle")
    p.wait_for_function("wake.pending.length===1")
    click("#metroToggle")
    p.evaluate("wake.delay=false;wake.pending.shift()()")
    held(0)
    click("#metroClose")
    click("#metroOpen")
    click("#metroToggle")
    held(1)
    p.evaluate("dispatchEvent(new Event('pagehide'))")
    held(0)
    p.evaluate("dispatchEvent(new Event('pageshow'))")
    held(1)
    click("#metroToggle")
    click("#metroClose")
    held(0)
    print("PASS note, chord, components, metro, overlap, hidden, revocation, delayed and repeated requests")

    click("#metroOpen")
    click("#freeStartMetro")
    held(1)
    click("#freePauseMetro")
    held(0)
    click("#freePauseMetro")
    held(1)
    p.wait_for_timeout(600)
    click("#freeStartMetro")
    click("#freeClose")
    held(0)
    click("#metroClose")
    p.evaluate("wake.deferMic=true")
    click("#judgeToggle")
    held(1)
    p.evaluate("wake.grant()")
    p.wait_for_function("document.querySelector('#judgeToggle').ariaPressed==='true'")
    click("#judgeToggle")
    held(0)
    click("#freeStart")
    held(1)
    home("keyboard")
    p.evaluate("wake.grant();wake.deferMic=false")
    click("[data-kb-index='40']")
    held(1)
    click("#now")
    held(0)
    home("staff")
    click("#staffGrid button")
    held(1)
    click("#staffPlay")
    held(0)
    click("#staffScaleMode")
    click("#scalePlay")
    held(1)
    click("#scaleFollowStop:visible,#scaleStop:visible")
    held(0)
    click("#freeStart")
    held(1)
    click("#freePause")
    held(0)
    click("#freePause")
    held(1)
    p.wait_for_timeout(650)
    click("#freeStart")
    click("#freeClose")
    held(0)
    home("band")
    click("#staffPlay")
    held(1)
    p.evaluate("hide(true)")
    held(0)
    p.wait_for_timeout(150)
    p.evaluate("hide(false)")
    held(0)
    home("song")
    click("#songSetup [data-song-range=written]")
    click("#songPlay:enabled")
    held(1)
    click("#songPlay")
    held(0)
    click("#songRecordStart:enabled")
    held(1)
    click("#utCountCancel")
    held(0)
    print("PASS pitch judgement, pending free input, keyboard, staff, scale, band, song and recording count-in")

    for study in ("Reading","Single","Interval","Chord","Rhythm","Sight"):
        entry("?dev=sight" if study=="Sight" else "")
        home("solfege")
        click("#study"+study)
        if study=="Reading":
            click("#quizAnswers button")
            click("#quizListen")
        elif study=="Rhythm":
            click("#rhythmChooseNormal")
            click("#rhythmStart")
        elif study=="Sight":
            click("[data-s=noMic]")
            held(0)  # Untimed preview, no microphone.
            click("[data-s=early]")
        else:
            click("#earListen")
        held(1)
        if study=="Rhythm":
            click("#rhythmStop")
        if study=="Sight":
            click("[data-s=stop]")
        held(0)
        print("PASS solfege",study)

    home("basics")
    click("[data-b=all]")
    click("[data-b=play]")
    held(1)
    click("[data-b=stop]")
    held(0)
    click("[data-b=play]")
    held(1)
    p.evaluate("hide(true)")
    held(0)
    p.wait_for_timeout(150)
    p.evaluate("hide(false)")
    held(0)
    click("[data-b=soloToggle]")
    held(1)
    click("details.basics-teacher > summary")
    click("[data-b=record]")
    p.wait_for_function("document.querySelector('[data-b=record]').textContent.includes('止める')")
    click("[data-b=soloToggle]")
    held(1)
    p.wait_for_timeout(450)
    click("[data-b=record]")
    held(0)
    click("[data-b=review]:enabled")
    click("[data-b=slice]")
    held(1)
    held(0)
    p.keyboard.press("Escape")
    print("PASS BASICS playback / solo / record / review end")

    home("technique")
    click("[data-screen=tonguing]")
    for button in ("next","next","single","next","all","next","next","next","next"):
        click(f"[data-t={button}]")
    click("[data-t=zoom]")
    held(0)
    click("[data-t=start]")
    held(1)
    p.evaluate("hide(true);hide(false)")
    held(0)
    click("[data-t=zoom]")
    click("[data-t=record]")
    held(1)
    home("technique")
    click("[data-screen=longtone]")
    for step in range(1,7):
        if step==3:
            p.select_option("[data-l=countIn]","0")
        if step==5:
            p.select_option("[data-l=limit]","time")
            p.fill("[data-l=minutes]","0")
            p.fill("[data-l=seconds]","1")
        click("[data-l=next]")
    p.locator("[data-l=tools]").get_by_text("授業提示").click()
    held(0)
    click("[data-l=start]")
    held(1)
    held(0)
    p.get_by_text("通常表示にもどる",exact=True).click()
    click("[data-l=edit]")
    p.locator("[data-l=summary] button").nth(5).click()
    p.select_option("[data-l=record]","record")
    click("[data-l=next]")
    click("[data-l=next]")
    p.evaluate("wake.deferMic=true")
    click("[data-l=start]")
    held(1)
    click("[data-l=start]")
    p.evaluate("wake.grant()")
    held(0)
    p.evaluate("wake.deferMic=false")
    click("[data-l=start]")
    held(1)
    p.locator(".lt-take").wait_for()
    held(0)
    p.locator(".lt-take").get_by_role("button",name="全体・同時再生").click()
    held(1)
    p.evaluate("hide(true);hide(false)")
    held(0)
    assert p.locator(".lt-stop").is_disabled()
    p.locator(".lt-take").get_by_role("button",name="この音・基準音").click()
    held(1)
    held(0)
    print("PASS tonguing zoom, hidden, recording, longtone presentation, cancellation, full and part replay")

    click("#homeToggle")
    click('a[href="./lab/"]')
    click("#play")
    held(1)
    click("#play")
    held(0)
    click("#play")
    held(1)
    p.evaluate("hide(true);hide(false)")
    held(0)
    click("#phrase")
    click('.pe-surface button[aria-label="A4"]')
    p.get_by_text("2　録音",exact=True).click()
    p.get_by_text("▷ お手本",exact=True).click()
    held(1)
    held(0)
    click("#record")
    held(1)
    p.wait_for_selector("text=■ 録音停止")
    p.wait_for_timeout(600)
    click("#record")
    held(0)
    p.wait_for_selector("#takeButtons")
    print("PASS isolated LAB metronome / phrase model / recording")


if __name__=="__main__":
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM","/usr/bin/chromium"),
            args=["--mute-audio","--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"])
        page=browser.new_page(viewport={"width":1024,"height":850})
        page.set_default_timeout(10000)
        errors=[]
        page.on("pageerror",lambda e:errors.append(str(e)))
        page.add_init_script(MOCK)
        try:
            check(page)
            assert not errors, errors
        finally:
            browser.close()
