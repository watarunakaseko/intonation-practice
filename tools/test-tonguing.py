"""Exercise the real home entry with only silent scheduled nodes and a silent input."""
import base64
from io import BytesIO
import json
import os
from pathlib import Path
import runpy
import shutil
from urllib.parse import urlsplit

from PIL import Image
from playwright.sync_api import sync_playwright
import zxingcpp

metro = runpy.run_path(str(Path(__file__).with_name("test-metro-browser.py")))
URL = os.environ.get("UT_TEST_URL", "http://127.0.0.1:8765/")
fixture = "const realPlay=HTMLMediaElement.prototype.play;\n" + metro["FIXTURE"] + """
const silentInput = navigator.mediaDevices.getUserMedia;
window.requests = 0;
navigator.mediaDevices.getUserMedia = async () => {
  requests++;
  if (window.rejectMic) throw new DOMException('denied', 'NotAllowedError');
  const stream = await silentInput();
  window.track = stream.getTracks()[0];
  return stream;
};
window.playTake = () => realPlay.call(document.querySelector('.tk-record audio'));
"""


SIZES = [(320,568), (390,844), (568,320), (844,390), (768,1024), (1024,768), (1280,800), (1920,1080)]


def navigation(p):
    title = "楽器演奏技術トレーニング"
    home = p.locator("#homePanel [data-screen=technique]")
    assert home.locator(".home-copy > span").inner_text() == "楽器演奏に必要な技術を身に付ける"
    assert p.locator("#homePanel .home-grid > *").evaluate_all("""nodes => {
      const start=nodes.findIndex(el=>el.textContent==='演奏・ソルフェージュ');
      const names=[];
      for(const el of nodes.slice(start+1)){
        if(el.matches('h2'))break;
        names.push(el.querySelector('strong').textContent);
      }
      return names;
    }""") == ["吹奏楽チューニング", "授業", "ソルフェージュ", "ULTRA BASICS", title, "音楽教材"]
    for width, height in SIZES:
        p.set_viewport_size(dict(width=width, height=height))
        home.press("Enter")
        assert p.locator("#techniqueTitle:focus").text_content() == title
        assert p.locator("#tonguingPanel").is_hidden()
        assert p.locator("#techniqueToggle").get_attribute("aria-pressed") == "true"
        p.keyboard.press("Tab")
        assert p.locator("#techniquePanel [data-screen=tonguing]").evaluate("el=>el===document.activeElement")
        p.keyboard.press("Space")
        p.locator("[data-t=title]:focus").wait_for()
        p.locator("[data-t=back]").press("Enter")
        p.locator("#techniqueTitle:focus").wait_for()
        p.locator("#utModeMenu summary").press("Enter")
        bounds = p.locator("#utModeList").bounding_box()
        assert bounds["x"] >= 0 and bounds["x"] + bounds["width"] <= width + 1, bounds
        assert bounds["y"] + bounds["height"] <= height + 1, bounds
        p.keyboard.press("Escape")
        p.locator("#homeToggle").press("Enter")
        p.locator("#homeTitle:focus").wait_for()
        assert p.evaluate("!clicks.length && !requests && document.querySelector('.app').scrollWidth<=innerWidth")
    home.click()
    p.locator("#helpOpen").click()
    assert title in p.locator('[data-help-panel=tonguing]:visible h3').inner_text()
    p.locator("#closeHelp").click()
    p.locator("#homeToggle").click()
    p.set_viewport_size(dict(width=1280, height=720))
    print("PASS home order, menu bounds, keyboard navigation and help", SIZES)


def score_and_pitch(open_page):
    p = open_page()
    metro["open_tonguing"](p)
    t = lambda name: p.locator("[data-t=" + name + "]")
    names = p.locator(".tonguing-pitch")
    assert t("display").input_value() == "score" and t("pitchMode").input_value() == "none"
    assert names.all_text_contents() == ["", ""]
    t("countIn").select_option("0")
    t("start").click()
    p.locator('[data-phase=play] .tonguing-guide:visible').wait_for()
    for mode in ("text", "score"):
        t("display").select_option(mode)
        assert bool(p.locator(".tonguing-glyph").count()) == (mode == "score")
        assert p.locator('[data-phase=play] .tonguing-guide').first.is_visible()
    t("start").click()
    t("countIn").select_option("1")
    t("pitchMode").select_option("fixed")
    assert sorted(t("pitchName").locator("option").all_text_contents()) == (
        "A Ais As B C Ces Cis D Des Dis E Eis Es F Fes Fis G Ges Gis H His".split())
    for name in ("H", "B", "Fis", "Ges", "Es"):
        t("pitchName").select_option(name)
        assert names.all_text_contents() == [name, name]
    t("pitchMode").select_option("sequence")
    t("pitchSequence").fill("B4 H")
    assert t("start").is_disabled()
    t("pitchSequence").fill("B・H")
    t("addPitch").click()
    assert names.all_text_contents() == ["B", "H"]
    t("presets").get_by_text("全選択", exact=True).click()
    t("sequence").fill("TKTK KTKT")
    t("display").select_option("text")
    assert not p.locator(".tonguing-glyph").count()
    t("metro").click()
    p.locator("#metroPendulum").click()
    p.locator("#metroClose").click()
    assert t("arm").is_visible()
    for action in ("zoom", "projection"):
        if action == "zoom":
            t("zoom").click()
        else:
            t("tools").get_by_text("授業提示").click()
        for width, height in SIZES:
            p.set_viewport_size(dict(width=width, height=height))
            assert p.evaluate("""()=>{
                const rect=e=>e.getBoundingClientRect();
                const lanes=Array.from(document.querySelectorAll('.tonguing-lane'));
                const start=rect(document.querySelector('[data-t=start]'));
                return document.querySelector('.app').scrollWidth<=innerWidth &&
                  !document.querySelector('.topbar').getClientRects().length && rect(lanes[0]).top>=0 &&
                  rect(lanes[1]).bottom<=start.top && start.bottom<=innerHeight &&
                  lanes.every(l=>{
                    const pitch=rect(l.querySelector('.tonguing-pitch'));
                    const marks=Array.from(l.querySelectorAll('.tonguing-mark'),rect);
                    return pitch.height>12 && (pitch.right<=marks[0].left || pitch.bottom<=marks[0].top) &&
                      l.querySelectorAll('.tonguing-glyph ellipse').length===16 &&
                      marks.every((m,i)=>m.width>0 && (!i || m.left>=marks[i-1].right) && m.right<=rect(l).right);
                  });
            }"""), (action, width, height)
            assert not p.locator("#tonguingPanel :is([data-t=arm],.tonguing-tempo,.tk-record,fieldset,"
                                 "[data-t=display],[data-t=metro],.tonguing-hint):visible").count()
        if action == "zoom":
            t("zoom").click()
        else:
            p.get_by_text("通常表示にもどる", exact=True).click()
        assert p.locator(".topbar").is_visible()
        assert t("display").input_value() == "text" and t("arm").is_visible()
        assert not p.locator(".tonguing-glyph").count()
    p.set_viewport_size(dict(width=1024, height=768))
    t("meter").select_option("6/8")
    t("bpm").fill("240")
    p.get_by_text("終了条件・テンポアップ・休息", exact=True).click()
    t("rest").check()
    t("interval").fill("2")
    t("limit").select_option("seconds")
    t("seconds").fill("5")
    t("tools").get_by_text("授業提示").click()
    t("start").click()
    p.locator('[data-phase=count] .tonguing-status').wait_for()
    assert names.all_text_contents() == ["B", "H"]
    p.locator('[data-phase=play] .tonguing-guide:visible').wait_for()
    p.wait_for_function("document.querySelector('.tonguing-pitch').textContent==='H'")
    assert names.all_text_contents() == ["H", ""]
    p.locator('[data-phase=rest] .is-current .tonguing-message').wait_for()
    assert names.all_text_contents() == ["", "Es"]
    p.locator('[data-phase=end]').wait_for()
    assert names.all_text_contents() == ["Es", ""] and p.locator(".tonguing-cut").count() == 1
    t("start").click()
    assert names.all_text_contents() == ["B", "H"]
    t("start").click()
    p.get_by_text("通常表示にもどる", exact=True).click()
    t("tools").get_by_text("課題を共有").click()
    p.get_by_text("共有URLを作る", exact=True).click()
    token = urlsplit(p.get_by_label("課題URL", exact=True).input_value()).fragment
    p.locator(".learning-dialog-head button").click()
    shared = open_page("#"+token)
    shared.locator(".learning-session").wait_for()
    assert shared.locator(".tonguing-pitch").all_text_contents() == ["B", "H"]
    assert shared.locator("[data-t=sequence]").input_value() == "TKTK KTKT"
    assert shared.locator("[data-t=pitchSequence]").input_value() == "B H Es"
    assert shared.evaluate("!requests && !clicks.length && !localStorage.getItem('tonguing-settings-v1')")
    shared.close()
    p.goto(URL + "#task=" + metro["TASK_207"])
    p.locator(".learning-session").wait_for()
    assert t("pitchMode").input_value() == "none" and names.all_text_contents() == ["", ""]
    t("display").select_option("score")
    p.get_by_text("自由練習にもどる").click()
    assert t("display").input_value() == "text" and names.all_text_contents() == ["B", "H"]
    p.reload()
    metro["open_tonguing"](p)
    assert t("display").input_value() == "text" and t("pitchSequence").input_value() == "B H Es"
    p.close()
    print("PASS score vs text, pitch spelling, presentation and zoom, count/play/rest/end/restart, pitch URL and legacy")


def check(browser):
    errors = []

    def open_page(fragment=""):
        page = browser.new_page(service_workers="block")
        page.add_init_script(fixture)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.set_default_timeout(9500)
        page.goto(URL + fragment)
        page.locator("#utSplash").wait_for(state="hidden")
        assert page.locator('meta[name="app-version"]').get_attribute("content") == str(metro["RELEASE"]["build"])
        return page

    p = open_page()
    navigation(p)
    metro["open_tonguing"](p)
    t = lambda name: p.locator("[data-t=" + name + "]")
    pick = lambda name: t("presets").get_by_text(name, exact=True).click()
    upper = p.locator(".tonguing-lane").first
    lower = p.locator(".tonguing-lane").last
    assert p.evaluate("requests===0 && clicks.length===0")
    assert "第1小節" in upper.inner_text() and "第2小節" in lower.inner_text()
    pick("全選択")
    assert t("patterns").locator('[aria-pressed=true]').count() == 30
    pick("全解除")
    assert t("start").is_disabled() and "1つ以上" in t("error").inner_text()
    for label, count in [("シングル", 4), ("ダブル", 4), ("トリプル", 3), ("Kタンギング", 4), ("混合", 8)]:
        pick(label)
        assert t("patterns").locator('[aria-pressed=true]').count() == count
    buttons = t("patterns").locator("button")
    assert len(set(buttons.all_text_contents())) == 30
    t("order").select_option("fixed")
    pick("全解除")
    for b in buttons.all():
        b.click()
        assert "".join(upper.locator(".tonguing-mark").all_text_contents()) == b.inner_text() * 4
        b.click()
    pick("混合")
    t("change").select_option("beat")
    for order in ("progressive", "random", "sequence"):
        t("order").select_option(order)
        assert not t("start").is_disabled()
        t("start").click()
        p.wait_for_function("clicks.length>0")
        t("start").click()
    t("sequence").fill("TK KK")
    assert t("start").is_disabled()
    t("sequence").fill("T TK TTK TKTK")
    assert upper.locator(".tonguing-mark").count() == 10
    p.get_by_text("休符・アクセント", exact=True).click()
    marks = t("marks").locator("button")
    marks.nth(0).click()
    marks.nth(4).click()
    marks.nth(4).click()
    assert upper.locator(".tonguing-mark").first.inner_text() == "休"
    assert upper.locator(".tonguing-accent").count() == 1
    t("clearMarks").click()
    for meter in ("3/4", "6/8", "4/4", "2/4"):
        t("meter").select_option(meter)
        assert upper.locator(".tonguing-beat").count() == (2 if meter == "6/8" else int(meter[0]))
        if meter == "6/8":
            assert "八分音符" in t("unit").inner_text() and "2等分" in t("patterns").inner_text()
    print("PASS home, 30 patterns, presets, all orders, mixed subdivisions, marks, four meters")

    t("bpm").fill("40")
    t("countIn").select_option("2")
    t("start").click()
    p.get_by_text("予備拍　1 / 4", exact=True).wait_for()
    assert upper.locator(".tonguing-guide").is_hidden()
    t("start").click()
    t("bpm").fill("180")
    t("countIn").select_option("1")
    p.get_by_text("終了条件・テンポアップ・休息", exact=True).click()
    t("ramp").check()
    t("target").fill("240")
    t("step").fill("60")
    t("every").fill("1")
    t("finish").select_option("end")
    t("rest").check()
    t("interval").fill("1")
    t("metro").click()
    assert p.locator("#metroMeter").is_disabled()
    assert p.locator("#metroFaders input").count() == 4
    p.locator("#metroColor").select_option("electronic")
    p.locator("#metroPendulum").click()
    p.locator("#metroClose").click()
    assert t("arm").is_visible()
    p.evaluate("clicks.length=0")
    t("start").click()
    p.locator(".tonguing-guide:not([hidden])").wait_for()
    # Compare the rendered position with the output clock and actual first reservation.
    delta = p.evaluate("""async () => {
      const start=clicks[0].at+2/3;
      const {outputTiming}=await import('./audio/output-timing.mjs');
      return new Promise(resolve=>requestAnimationFrame(()=>{
        const at=outputTiming(clock,performance.now()).audible;
        const guide=document.querySelector('.tonguing-guide:not([hidden])');
        resolve(Math.abs(at-start-parseFloat(guide.style.left)/100*2/3));
      }));
    }""")
    assert delta < .065, delta
    t("guide").uncheck()
    assert upper.locator(".tonguing-guide").is_hidden()
    t("guide").check()
    # At 240 BPM this rest lasts only half a second. Read both rows in
    # the same animation frame as the status, before the next bar starts.
    rest_rows = p.wait_for_function("""() => {
        const reading = document.querySelector('.tonguing-reading[data-phase=rest]');
        return reading?.querySelector('.tonguing-status').innerText === '休息中' &&
            Array.from(reading.querySelectorAll('.tonguing-lane'), row => row.innerText);
    }""").json_value()
    assert "240" in rest_rows[0] and "第2小節" in rest_rows[1], rest_rows
    p.get_by_text("練習終了", exact=True).wait_for()
    assert "次の小節はありません" in lower.inner_text()
    arrivals = p.evaluate("clicks.map(x=>[x.at-clicks[0].at,x.name,x.length])")
    expected = [0, 1/3, 2/3, 1, 4/3, 4/3+.25, 4/3+.5, 4/3+.75]
    assert len(arrivals) == len(expected), arrivals
    for (at, name, length), when in zip(arrivals, expected, strict=True):
        assert abs(at-when) < .00001 and name == "metro" and length == 28, arrivals
    print("PASS silent reservations, count, rest and target deadline", arrivals, "guide delta", delta)

    t("ramp").uncheck()
    t("rest").uncheck()
    t("countIn").select_option("0")
    t("limit").select_option("seconds")
    t("seconds").fill("1")
    t("metro").click()
    p.locator("#metroStandard").click()
    p.locator("#metroColor").select_option("wood")
    p.locator("#metroClose").click()
    p.evaluate("clicks.length=0")
    t("start").click()
    p.get_by_text("練習終了", exact=True).wait_for()
    assert p.evaluate("clicks.length===3 && clicks.every(c=>c.length===55)")
    t("limit").select_option("bars")
    t("bars").fill("1")
    assert "次の小節はありません" in lower.inner_text()
    t("limit").select_option("none")
    t("meter").select_option("4/4")
    t("sequence").fill("TKTK")
    for width, height in SIZES:
        p.set_viewport_size({"width":width, "height":height})
        t("zoom").click()
        assert p.evaluate("""()=>{
          const lanes=[...document.querySelectorAll('.tonguing-lane')];
          const marks=lanes.map(row=>[...row.querySelectorAll('.tonguing-mark')]);
          return lanes[0].getBoundingClientRect().top>=document.querySelector('.topbar').getBoundingClientRect().bottom-1
            &&lanes[1].getBoundingClientRect().bottom<=innerHeight
            &&document.querySelector('.app').scrollWidth<=innerWidth
            &&marks.every(row=>row.length===16 && row.every((e,i)=>!i||
               e.getBoundingClientRect().x>=row[i-1].getBoundingClientRect().right));
        }"""), (width,height,p.locator(".tk-stage").bounding_box())
        t("zoom").click()
    p.set_viewport_size({"width":1024, "height":768})
    t("tools").get_by_text("授業提示").click()
    assert p.locator(".learning-projection").is_visible()
    p.get_by_text("通常表示にもどる", exact=True).click()
    print("PASS both timbres, time and measure limits, zoom in eight viewports, presentation")

    p.evaluate("window.rejectMic=true")
    t("record").click()
    p.get_by_text("マイクが許可されていません", exact=False).wait_for()
    p.evaluate("""()=>{
        window.rejectMic=false;
        const capture=navigator.mediaDevices.getUserMedia;
        navigator.mediaDevices.getUserMedia=()=>new Promise(resolve=>{
            window.allow=()=>resolve(capture());
            navigator.mediaDevices.getUserMedia=capture;
        });
    }""")
    t("record").click()
    p.wait_for_function("!!window.allow")
    t("record").click()
    p.evaluate("allow()")
    p.wait_for_function("window.track?.readyState==='ended'")
    t("record").click()
    p.wait_for_function("document.querySelector('[data-t=recordStatus]').textContent.includes('録音中')")
    t("start").click()
    metro["level"](p, 1)
    p.wait_for_timeout(650)
    t("start").click()
    t("review").wait_for()
    assert p.evaluate("track.readyState==='ended'")
    p.evaluate("playTake()")
    p.wait_for_function("document.querySelector('.tk-record audio').ended")
    print("PASS permission denial, cancelled pending request, silent recording automatically stopped, in-memory replay")

    t("tools").get_by_text("課題を共有").click()
    p.get_by_text("共有URLを作る", exact=True).click()
    link = p.get_by_label("課題URL", exact=True).input_value()
    token = urlsplit(link).fragment.split("=")[1]
    task = json.loads(base64.urlsafe_b64decode(token+"==="))
    assert set(task) == {"v","f","m","n","t","s"} and task["m"] == "conditions"
    assert set(task["s"]) == set("selected sequence order change marks bpm meter countIn guide limit ramp rest stageRepeats".split())
    p.get_by_text("QRコードを表示", exact=True).click()
    qr = p.locator(".learning-dialog canvas")
    img = Image.open(BytesIO(base64.b64decode(qr.evaluate("c=>c.toDataURL().split(',')[1]"))))
    assert zxingcpp.read_barcode(img).text == link
    p.locator(".learning-dialog-head button").click()
    t("delete").click()
    assert not p.locator(".tk-record audio").get_attribute("src")
    p.locator("#homeToggle").click()
    p.reload()
    metro["open_tonguing"](p)
    assert t("bpm").input_value() == "180" and t("sequence").input_value() == "TKTK"
    metro["check_legacy_tonguing_task"](p, URL)
    p.locator("#techniquePanel [data-screen=tonguing]").click()
    assert t("bpm").input_value() == "180"
    print("PASS Build 207 QR task, exit through mode selection, preserved local settings")
    p.close()
    shared = open_page("#task="+token)
    shared.locator(".learning-session").wait_for()
    assert shared.locator("[data-t=bpm]").input_value() == "180"
    assert shared.evaluate("!requests && !clicks.length && !localStorage.getItem('tonguing-settings-v1')")
    shared.get_by_text("自由練習にもどる").click()
    assert shared.locator("[data-t=bpm]").input_value() == "80"
    for patch in [{"bpm":241},{"record":True},{"marks":["X"]},{"sequence":["XXXX"]},{"selected":[]},{"ramp":{"target":120}}]:
        invalid = dict(task,s={**task["s"],**patch})
        encoded = base64.urlsafe_b64encode(json.dumps(invalid,separators=(",",":")).encode()).decode().rstrip("=")
        shared.evaluate("s=>location.hash=s", "task="+encoded)
        shared.get_by_text("課題を開けません", exact=True).wait_for()
        shared.locator(".learning-dialog-head button").click()
    assert shared.evaluate("!requests && !clicks.length")
    score_and_pitch(open_page)
    assert not errors, errors
    print("PASS local settings, QR decoded, URL in fresh context, six invalid payloads", URL)


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM") or shutil.which("chromium"),
                                     args=["--mute-audio"])
        try:
            check(browser)
        finally:
            browser.close()
