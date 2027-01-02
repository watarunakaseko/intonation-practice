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


def advance(t, start, end):
    for step in range(start, end):
        assert t(f"page{step}").is_visible() and t("stage").is_hidden()
        t("next").click()
    assert t(f"page{end}").is_visible()
    if end == 8:
        assert t("start").is_enabled()


def expand(details):
    if not details.evaluate("el=>el.open"):
        details.locator("summary").click()


def reuse(t):
    assert t("page1").is_visible() and t("stage").is_hidden()
    t("reuse").click()
    assert t("page8").is_visible() and t("start").is_enabled()


def confirm(t, count=None):
    advance(t, 1, 2)
    if count is not None:
        t("countIn").select_option(count)
    advance(t, 2, 3)
    t("custom").click()
    advance(t, 3, 4)
    t("page4").get_by_text("パターンを個別に選ぶ", exact=True).click()
    t("patterns").get_by_text("TK", exact=True).click()
    advance(t, 4, 8)


def edit(t, step):
    if t("edit").is_visible():
        t("edit").click()
    t(f"edit{step}").click()
    assert t(f"page{step}").is_visible()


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
    confirm(t, "0")
    assert t("display").input_value() == "score" and t("pitchMode").input_value() == "none"
    assert names.all_text_contents() == ["", ""]
    t("start").click()
    p.locator('[data-phase=play] .tonguing-guide:visible').wait_for()
    for mode in ("text", "score"):
        t("display").select_option(mode)
        assert bool(p.locator(".tonguing-glyph").count()) == (mode == "score")
        assert p.locator('[data-phase=play] .tonguing-guide').first.is_visible()
    t("start").click()
    edit(t, 2)
    t("countIn").select_option("1")
    t("next").click()
    edit(t, 6)
    t("pitchMode").select_option("fixed")
    assert sorted(t("pitchName").locator("option").all_text_contents()) == (
        "A Ais As B C Ces Cis D Des Dis E Eis Es F Fes Fis G Ges Gis H His".split())
    for name in ("H", "B", "Fis", "Ges", "Es"):
        t("pitchName").select_option(name)
        t("next").click()
        assert names.all_text_contents() == [name, name]
        edit(t, 6)
    t("pitchMode").select_option("sequence")
    t("pitchSequence").fill("B4 H")
    assert t("next").is_disabled()
    t("pitchSequence").fill("B・H")
    t("addPitch").click()
    t("next").click()
    assert names.all_text_contents() == ["B", "H"]
    edit(t, 4)
    expand(t("examples"))
    t("presets").get_by_text("全選択", exact=True).click()
    t("next").click()
    expand(t("sequenceEditor"))
    t("sequence").fill("TKTK KTKT")
    t("next").click()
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
    edit(t, 1)
    t("meter").select_option("6/8")
    t("next").click()
    assert t("page4").is_visible()
    t("next").click()
    edit(t, 2)
    t("bpm").fill("240")
    t("next").click()
    edit(t, 7)
    p.get_by_text("自動テンポアップ・休息", exact=True).click()
    t("rest").check()
    t("interval").fill("2")
    t("limit").select_option("seconds")
    t("minutes").fill("0")
    t("seconds").fill("5")
    t("next").click()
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
    reuse(t)
    assert t("display").input_value() == "text" and names.all_text_contents() == ["B", "H"]
    p.reload()
    metro["open_tonguing"](p)
    assert t("display").input_value() == "text" and t("pitchSequence").input_value() == "B H Es"
    p.close()
    print("PASS score vs text, pitch spelling, presentation and zoom, count/play/rest/end/restart, pitch URL and legacy")


def random_timed(open_page):
    p = open_page()
    metro["open_tonguing"](p)
    t = lambda name: p.locator("[data-t=" + name + "]")
    names = p.locator(".tonguing-pitch")
    p.set_viewport_size(dict(width=390, height=844))
    p.locator("#metroOpen").click()
    assert p.locator("#metroToggle").is_disabled() and "設定を確認" in p.locator(".tk-metro-note").inner_text()
    p.locator("#metroClose").click()
    t("next").click()
    t("bpm").fill("241")
    assert t("next").is_disabled() and t("start").is_disabled()
    t("bpm").fill("120")
    t("next").click()
    t("double").click()
    t("next").click()
    t("equal").click()
    t("next").click()
    t("order").select_option("random")
    t("change").select_option("beat")
    t("next").click()
    t("pitchMode").select_option("random")
    assert t("next").is_disabled() and "1つ以上" in t("warning").inner_text()
    t("prev").click()
    assert t("order").input_value() == "random" and t("change").input_value() == "beat"
    t("next").click()
    assert t("pitchMode").input_value() == "random" and t("next").is_disabled()
    assert t("pitchName").is_hidden() and t("pitchSequence").is_hidden()
    t("pitchAll").click()
    buttons = t("pitchPool").locator("button")
    assert t("pitchPool").locator("[aria-pressed=true]").count() == 21
    for width, height in SIZES:
        p.set_viewport_size(dict(width=width, height=height))
        assert buttons.evaluate_all("""els => els.every(el => {
             const r=el.getBoundingClientRect();
             return r.width>=44 && r.height>=44 && r.left>=0 && r.right<=innerWidth;
        }) && document.querySelector('.app').scrollWidth<=innerWidth"""), (width, height)
    p.set_viewport_size(dict(width=320, height=568))
    t("pitchNone").click()
    assert t("next").is_disabled()
    t("pitchPool").get_by_text("B", exact=True).click()
    t("next").click()
    t("limit").select_option("seconds")
    for minutes, seconds, valid in [(0,0,False),(0,60,False),(166,39,True),(166,40,False),(3,0,True)]:
        t("minutes").fill(str(minutes))
        t("seconds").fill(str(seconds))
        assert t("next").is_enabled() == valid
    t("next").click()
    assert names.all_text_contents() == ["B","B"] and t("remaining").inner_text() == "残り 3:00"
    assert p.evaluate("JSON.parse(localStorage.getItem('tonguing-settings-v1')).limit.seconds") == 180
    edit(t, 6)
    t("pitchAll").click()
    pool = buttons.all_text_contents()
    t("next").click()
    first = names.all_text_contents()
    rhythm = p.locator(".tonguing-mark").all_text_contents()
    edit(t, 2)
    t("bpm").fill("160")
    t("next").click()
    assert names.all_text_contents() == first and p.locator(".tonguing-mark").all_text_contents() == rhythm
    edit(t, 5)
    t("shuffle").click()
    t("next").click()
    assert names.all_text_contents() == first
    rhythm = p.locator(".tonguing-mark").all_text_contents()
    edit(t, 6)
    t("pitchShuffle").click()
    t("next").click()
    assert p.locator(".tonguing-mark").all_text_contents() == rhythm
    t("tools").get_by_text("課題を共有").click()
    p.get_by_text("共有URLを作る", exact=True).click()
    link = p.get_by_label("課題URL", exact=True).input_value()
    token = urlsplit(link).fragment
    task = json.loads(base64.urlsafe_b64decode(token.split("=")[1]+"==="))
    assert task["s"]["pitch"] == {"random":pool} and task["s"]["limit"] == {"seconds":180}
    assert "seed" not in json.dumps(task).lower()
    p.get_by_text("QRコードを表示", exact=True).click()
    qr = p.locator(".learning-dialog canvas")
    image = Image.open(BytesIO(base64.b64decode(qr.evaluate("c=>c.toDataURL().split(',')[1]"))))
    assert zxingcpp.read_barcode(image).text == link
    p.locator(".learning-dialog-head button").click()
    shared = open_page("#"+token)
    shared.locator(".learning-session").wait_for()
    assert shared.locator("[data-t=page8]").is_visible()
    assert shared.locator("[data-t=pitchPool] [aria-pressed=true]").all_text_contents() == pool
    assert shared.locator("[data-t=minutes]").input_value() == "3"
    assert shared.evaluate("!requests && !clicks.length && !localStorage.getItem('tonguing-settings-v1')")
    shared.close()
    p.reload()
    metro["open_tonguing"](p)
    reuse(t)
    assert t("pitchPool").locator("[aria-pressed=true]").count() == 21
    assert t("remaining").inner_text() == "残り 3:00"
    for width, height in SIZES:
        p.set_viewport_size(dict(width=width, height=height))
        assert p.evaluate("document.querySelector('.app').scrollWidth<=innerWidth"), (width,height)
        t("tools").get_by_text("授業提示").click()
        assert p.evaluate("""()=>{
             const rect=s=>document.querySelector(s).getBoundingClientRect();
             const time=rect('[data-t=remaining]'), start=rect('[data-t=start]');
             return document.querySelector('.app').scrollWidth<=innerWidth &&
               time.top>=document.querySelectorAll('.tonguing-lane')[1].getBoundingClientRect().bottom &&
               time.bottom<=innerHeight && start.bottom<=innerHeight && start.width>=44 &&
               !document.querySelector('[data-t=settings]').getClientRects().length;
        }"""), (width,height)
        p.get_by_text("通常表示にもどる", exact=True).click()
    p.set_viewport_size(dict(width=1024, height=768))
    edit(t, 7)
    t("minutes").fill("0")
    t("seconds").fill("3")
    t("next").click()
    first = names.all_text_contents()
    preview = p.locator(".tonguing-lane").last.locator(".tonguing-mark").all_text_contents()
    # Start a silent capture after initializing the common audio context.
    t("metro").click()
    p.locator("#metroToggle").click()
    p.wait_for_function("clicks.length>0")
    t("start").click()
    p.evaluate("clicks.length=0")
    t("record").click()
    p.wait_for_function("document.querySelector('[data-t=recordStatus]').textContent.includes('録音中')")
    t("start").click()
    p.locator('[data-phase=count]').wait_for()
    assert t("remaining").inner_text() == "残り 0:03" and t("settings").is_hidden() and t("edit").is_disabled()
    t("display").select_option("text")
    t("tools").get_by_text("授業提示").click()
    assert names.all_text_contents() == first and p.locator(".tonguing-glyph").count()
    p.get_by_text("通常表示にもどる", exact=True).click()
    p.get_by_text("現在　第2小節", exact=True).wait_for()
    assert names.first.text_content() == first[1]
    assert p.locator(".tonguing-lane").first.locator(".tonguing-mark").all_text_contents() == preview
    p.locator('[data-phase=end]').wait_for()
    t("review").wait_for()
    p.wait_for_function("document.querySelector('.tk-record audio').duration>=4.5")
    assert t("remaining").inner_text() == "残り 0:00"
    assert p.evaluate("track.readyState==='ended'")
    times = p.evaluate("clicks.map(c=>c.at-clicks[0].at)")
    assert len(times) == 12 and all(abs(at-i*.375) < 1e-5 for i,at in enumerate(times)), times
    assert t("edit").is_enabled()
    edit(t, 6)
    t("pitchNone").click()
    assert t("next").is_disabled() and t("start").is_disabled()
    assert p.evaluate("JSON.parse(localStorage.getItem('tonguing-settings-v1')).pitch.random.length") == 21
    p.close()
    print("PASS wizard, independent random previews, 21 candidates, minutes, QR, timed capture and exact click cutoff")


def mixed_rhythms(open_page):
    p = open_page()
    metro["open_tonguing"](p)
    t = lambda name: p.locator("[data-t=" + name + "]")
    p.set_viewport_size(dict(width=320,height=568))
    t("next").click()
    t("bpm").fill("120")
    t("next").click()
    t("custom").click()
    t("next").click()
    assert not t("patterns").locator("[aria-pressed=true]").count()
    expand(t("examples"))
    assert t("presets").locator("button").evaluate_all("""buttons=>buttons.every(btn=>{
        const r=btn.getBoundingClientRect();
        return r.width>=44 && r.height>=44 && r.left>=0 && r.right<=innerWidth;
    })""")
    t("presets").get_by_text("全解除", exact=True).click()
    t("mixedSection").locator("summary").click()
    groups = t("mixedPatterns").locator(".tk-patterns")
    assert [row.locator("button").count() for row in groups.all()] == [8,8,8,4,4]
    groups.first.get_by_role("button", name="八分＋十六分＋十六分 TKT").click()
    t("next").click()
    t("order").select_option("fixed")
    assert "八分＋十六分＋十六分 TKT" in t("explain").inner_text()
    for step in range(3):
        t("next").click()
    assert p.locator(".tonguing-mark").all_text_contents() == list("TKT"*8)
    assert not p.locator(".tonguing-tuplet").count()
    edit(t, 1)
    t("meter").select_option("6/8")
    t("next").click()
    assert t("mixedSection").is_hidden() and t("next").is_disabled()
    for _ in range(3):
        t("prev").click()
    t("meter").select_option("4/4")
    t("next").click()
    edit(t, 4)
    assert groups.locator("[aria-pressed=true]").count() == 1
    t("presets").get_by_text("全選択", exact=True).click()
    assert not groups.locator("[aria-pressed=true]").count()
    t("addMixed").click()
    t("next").click()
    t("order").select_option("sequence")
    t("change").select_option("beat")
    expand(t("sequenceEditor"))
    ids = "TKT 20-TKT 21-TKT 22-TKT 15-TK 16-KT 20-TKT 15-KK"
    for pattern in ids.split():
        t("sequenceItem").select_option(pattern)
        t("addPattern").click()
    assert t("sequence").input_value() == ids
    assert p.evaluate("document.querySelector('.app').scrollWidth<=innerWidth")
    t("next").click()
    edit(t, 6)
    t("pitchMode").select_option("random")
    t("pitchAll").click()
    t("next").click()
    edit(t, 7)
    t("limit").select_option("seconds")
    t("minutes").fill("0")
    t("seconds").fill("5")
    p.get_by_text("自動テンポアップ・休息", exact=True).click()
    t("ramp").check()
    t("target").fill("160")
    t("step").fill("40")
    t("every").fill("1")
    t("next").click()
    assert p.locator(".tonguing-lane").first.locator(".tonguing-tuplet").count() == 1
    assert p.locator(".tonguing-lane").last.locator(".tonguing-glyph circle").count() == 3
    for width,height in SIZES:
        p.set_viewport_size(dict(width=width,height=height))
        t("tools").get_by_text("授業提示").click()
        assert p.evaluate("""() => {
            const rect = el => el.getBoundingClientRect();
            const rows = [...document.querySelectorAll('.tonguing-lane')];
            return document.querySelector('.app').scrollWidth<=innerWidth &&
              rect(rows[1]).bottom<=rect(document.querySelector('[data-t=start]')).top &&
              rows.every(row => [...row.querySelectorAll('.tonguing-mark')].every((el,i,marks) =>
                  rect(el).right<=rect(row).right && (!i || rect(el).left>=rect(marks[i-1]).right)));
        }"""), (width,height)
        p.get_by_text("通常表示にもどる",exact=True).click()
    p.set_viewport_size(dict(width=1024,height=768))
    edit(t, 7)
    t("rest").check()
    t("interval").fill("1")
    t("next").click()
    t("tools").get_by_text("課題を共有").click()
    p.get_by_text("共有URLを作る",exact=True).click()
    link = p.get_by_label("課題URL",exact=True).input_value()
    p.get_by_text("QRコードを表示",exact=True).click()
    qr = p.locator(".learning-dialog canvas")
    image = Image.open(BytesIO(base64.b64decode(qr.evaluate("c=>c.toDataURL().split(',')[1]"))))
    assert zxingcpp.read_barcode(image).text == link
    p.locator(".learning-dialog-head button").click()
    shared = open_page("#"+urlsplit(link).fragment)
    shared.locator(".learning-session").wait_for()
    assert shared.locator("[data-t=sequence]").input_value() == ids
    assert shared.locator("[data-t=mixedPatterns] [aria-pressed=true]").count() == 32
    assert shared.evaluate("!requests && !clicks.length && !localStorage.getItem('tonguing-settings-v1')")
    shared.close()
    p.reload()
    metro["open_tonguing"](p)
    reuse(t)
    assert t("sequence").input_value() == ids
    t("start").click()
    p.locator('[data-phase=rest]').wait_for()
    preview = p.locator(".tonguing-lane").last
    pitch = preview.locator(".tonguing-pitch").text_content()
    assert preview.locator(".tonguing-glyph circle").count() == 3
    p.locator('[data-phase=end]').wait_for()
    assert p.locator(".tonguing-pitch").first.text_content() == pitch
    assert t("remaining").inner_text() == "残り 0:00"
    assert p.evaluate("clicks.length===16 && clicks.every((c,i)=>Math.abs(c.at-clicks[0].at-(i<8?i*.5:4+(i-8)*.375))<1e-5)")
    edit(t, 1)
    t("meter").select_option("6/8")
    t("next").click()
    assert t("page4").is_visible() and t("mixedSection").is_hidden() and t("sequence").input_value() == "TKT"
    t("next").click()
    assert t("page5").is_visible()
    t("next").click()
    assert p.evaluate("""() => {
        const s=JSON.parse(localStorage.getItem('tonguing-settings-v1'));
        return s.meter==='6/8' && s.selected.length===30 && s.sequence.join()==='TKT' && s.marks.length===2;
    }""")
    t("tools").get_by_text("課題を共有").click()
    p.get_by_text("共有URLを作る",exact=True).click()
    token = urlsplit(p.get_by_label("課題URL",exact=True).input_value()).fragment
    p.locator(".learning-dialog-head button").click()
    shared = open_page("#"+token)
    shared.locator(".learning-session").wait_for()
    assert shared.locator("[data-t=meter]").input_value() == "6/8"
    assert shared.locator("[data-t=sequence]").input_value() == "TKT"
    assert not shared.locator("[data-t=mixedPatterns] [aria-pressed=true]").count()
    assert shared.locator(".tonguing-lane").first.locator(".tonguing-mark").count() == 6
    shared.close()
    edit(t, 1)
    t("meter").select_option("4/4")
    t("next").click()
    assert t("sequence").input_value() == ids
    t("next").click()
    t("order").select_option("random")
    t("next").click()
    p.reload()
    metro["open_tonguing"](p)
    reuse(t)
    assert t("order").input_value() == "random"
    assert groups.locator("[aria-pressed=true]").count() == 32
    p.close()
    print("PASS mixed selection, 6/8 round trip, classroom, QR, rest, ramp, end and saved random")


def saved_entry(open_page):
    # Reproduce the Build 220 phone report. V1 contains exact IDs but no technique.
    p = open_page(has_touch=True, is_mobile=True, viewport=dict(width=390, height=844))
    t = lambda key: p.locator(f"[data-t={key}]")
    saved = lambda: p.evaluate("JSON.parse(localStorage.getItem('tonguing-settings-v1'))")
    ids = ["T","TT","TTT","TTTT"]
    ids += [f"{tile}-{pattern}" for tile in (20,21,22) for pattern in "TTT TTK TKT TKK KTT KTK KKT KKK".split()]
    ids += [f"{tile}-{pattern}" for tile in (15,16) for pattern in "TT TK KT KK".split()]
    original = dict(meter="4/4", bpm=80, countIn=1, guide=True, selected=ids, order="random", change="bar",
                    sequence=[], stageRepeats=2, marks=["...."]*4, limit=dict(seconds=60), rest=dict(every=4,bars=1), ramp=None)
    p.evaluate("s=>localStorage.setItem('tonguing-settings-v1',JSON.stringify(s))", original)
    p.reload()
    card = p.locator("#techniquePanel [data-screen=tonguing]")
    p.locator("#homePanel [data-screen=technique]").tap()
    card.tap()
    t("page1").wait_for()
    assert t("reuse").is_visible() and t("meter").input_value() == "4/4"
    for width,height in [(320,568), (390,844)]:
        p.set_viewport_size(dict(width=width,height=height))
        for key in ("next","reuse"):
            assert t(key).evaluate("""el => {
                const r=el.getBoundingClientRect();
                return r.left>=0 && r.right<=innerWidth && r.height>=44 && r.bottom<=innerHeight;
            }"""), (key,width,height)
    # Independently exercise every next button, without changing a single value.
    for step in range(1,8):
        assert t(f"page{step}").is_visible() and t("stage").is_hidden()
        assert t("stepTitle").inner_text().startswith(f"{step} / 8") and t("progress").evaluate("e=>e.value") == step
        assert saved() == original and p.evaluate("!localStorage.getItem('tonguing-technique')")
        if step == 2:
            assert t("bpm").input_value() == "80"
        if step == 3:
            assert t("custom").get_attribute("aria-pressed") == "true"
        if step == 4:
            assert t("manual").is_visible() and t("manual").locator("[aria-pressed=true]").count() == 36
        if step == 5:
            assert t("order").input_value() == "random"
        if step == 7:
            assert t("minutes").input_value() == "1" and t("rest").is_checked()
        t("next").tap()
    assert t("page8").is_visible() and saved() == original
    assert "36組" in t("edit4").inner_text() and "個別指定" in t("edit3").inner_text()
    assert "1:00" in t("edit7").inner_text() and "休息" in t("edit7").inner_text()
    print("PASS Build 220 saved 36 patterns, phone home → 1→2→3→4→5→6→7→8 without changes")

    t("back").tap()
    card.tap()
    reuse(t)
    assert saved() == original and p.evaluate("!requests && !clicks.length")
    edit(t, 2)
    t("bpm").fill("113")
    t("prev").tap()
    assert t("reuse").is_hidden() and saved() == original
    p.locator("#utModeMenu summary").tap()
    p.locator("#toneToggle").tap()
    p.locator("#utModeMenu summary").tap()
    p.locator("#techniqueToggle").tap()
    card.tap()
    assert t("page1").is_visible() and t("reuse").is_hidden()
    advance(t, 1, 2)
    assert t("bpm").input_value() == "113" and saved() == original
    advance(t, 2, 4)
    t("prev").tap()
    t("single").tap()
    advance(t, 3, 4)
    assert t("next").is_disabled()
    t("prev").tap()
    t("custom").tap()
    advance(t, 3, 7)
    assert saved() == original
    t("next").tap()
    assert saved() == dict(original, bpm=113)
    p.locator("#homeToggle").tap()
    metro["open_tonguing"](p)
    t("meter").select_option("6/8")
    assert t("reuse").is_hidden()
    advance(t, 1, 4)
    assert t("mixedSection").is_hidden() and saved() == dict(original, bpm=113)
    p.reload()
    metro["open_tonguing"](p)
    assert t("meter").input_value() == "4/4" and t("bpm").input_value() == "113"
    reuse(t)
    assert saved() == dict(original, bpm=113)
    # A legacy task skips the guide. Leaving it restores only the local settings.
    p.goto(URL + "#task=" + metro["TASK_207"])
    p.locator(".learning-session").wait_for()
    assert t("page8").is_visible() and "個別指定" in t("edit3").inner_text()
    p.get_by_text("自由練習にもどる").tap()
    assert t("page1").is_visible() and t("bpm").input_value() == "113"
    assert saved() == dict(original, bpm=113) and p.evaluate("!requests && !clicks.length")
    # Inconsistent technique metadata cannot replace or hide the original selection.
    t("back").tap()
    p.evaluate("ids=>localStorage.setItem('tonguing-technique',JSON.stringify({key:'single',ids}))", " ".join(ids))
    card.tap()
    advance(t, 1, 4)
    assert t("manual").is_visible() and t("manual").locator("[aria-pressed=true]").count() == 36
    assert saved() == dict(original, bpm=113)
    t("back").tap()
    p.evaluate("localStorage.setItem('tonguing-settings-v1','{}')")
    card.tap()
    assert t("page1").is_visible() and t("reuse").is_hidden() and saved() == {}
    p.close()
    print("PASS explicit reuse, back, draft across mode switch, home, reload and QR exit")


def technique_wizard(open_page):
    p = open_page(has_touch=True, is_mobile=True, viewport=dict(width=390, height=844))
    metro["open_tonguing"](p)
    t = lambda name: p.locator("[data-t=" + name + "]")
    saved = lambda: p.evaluate("JSON.parse(localStorage.getItem('tonguing-settings-v1'))")
    shapes = t("shapes").locator("button")
    pressed = t("shapes").locator("[aria-pressed=true]")
    def tap_next(step):
        assert t(f"page{step}").is_visible()
        assert t("stepTitle").inner_text().startswith(f"{step} / 8")
        assert t("settings").locator('[data-t^=page]:visible').count() == 1
        t("next").tap()

    assert t("reuse").is_hidden() and saved() is None
    tap_next(1)
    t("bpm").fill("112")
    tap_next(2)
    assert t("next").is_disabled()
    t("single").tap()
    tap_next(3)
    assert t("next").is_disabled() and shapes.count() == 9 and t("manual").is_hidden()
    shapes.nth(1).tap()
    shapes.nth(4).tap()
    assert pressed.all_text_contents() == ["八分音符TT", "八分＋十六分＋十六分TTT"]
    for step in range(4,8):
        tap_next(step)
    assert saved()["selected"] == ["TT","20-TTT"] and saved()["bpm"] == 112
    assert "シングル" in t("edit3").inner_text()
    t("start").tap()
    p.wait_for_function("clicks.length>0")
    assert t("settings").is_hidden() and p.locator(".tonguing-mark").all_text_contents() == ["T"]*20
    t("start").tap()
    edit(t, 4)
    for width,height in SIZES:
        p.set_viewport_size(dict(width=width,height=height))
        assert p.evaluate("""() => document.querySelector('.app').scrollWidth<=innerWidth &&
          [...document.querySelectorAll('[data-t=guided] button')].every(btn=>{
            const r=btn.getBoundingClientRect();
            return r.width>=44 && r.height>=44 && r.left>=0 && r.right<=innerWidth && btn.scrollWidth<=btn.clientWidth;
          })"""), (width,height)
    p.set_viewport_size(dict(width=390,height=844))
    single = ["T","TT","TTT","TTTT","20-TTT","21-TTT","22-TTT","15-TT","16-TT"]
    for key,ids in [("equal",single[:4]),("unequal",single[4:]),("all",single)]:
        t(key).tap()
        tap_next(4)
        assert saved()["selected"] == ids
        edit(t, 4)
    t("none").tap()
    assert t("next").is_disabled() and saved()["selected"] == single
    t("all").tap()
    tap_next(4)
    edit(t, 5)
    expand(t("sequenceEditor"))
    t("sequence").fill("TT 20-TTT TT")
    t("change").select_option("beat")
    tap_next(5)
    edit(t, 3)
    for key,count in [("double",8),("triple",12),("mixed",18),("k",9)]:
        t(key).tap()
        tap_next(3)
        assert shapes.count() == count and t("next").is_disabled()
        t("all").tap()
        assert pressed.count() == count
        if key != "k":
            t("prev").tap()
    tap_next(4)
    assert t("sequence").input_value() == ""
    tap_next(5)
    assert saved()["selected"] == [id.replace("T","K") for id in single]
    edit(t, 3)
    t("single").tap()
    tap_next(3)
    assert pressed.count() == 9
    shapes.nth(4).tap()
    tap_next(4)
    assert t("sequence").input_value() == "TT 20-TTT TT" and t("next").is_disabled()
    t("prev").tap()
    shapes.nth(4).tap()
    tap_next(4)
    assert t("sequence").input_value() == "TT 20-TTT TT"
    tap_next(5)
    assert saved()["sequence"] == ["TT","20-TTT","TT"] and saved()["change"] == "beat"
    edit(t, 1)
    t("meter").select_option("6/8")
    tap_next(1)
    assert shapes.count() == 4 and t("unequal").is_hidden()
    assert t("sequence").input_value() == "TT TT"
    t("prev").tap()
    t("triple").tap()
    tap_next(3)
    assert shapes.count() == 3 and "八分音符3つ" in t("shapes").inner_text()
    t("all").tap()
    tap_next(4)
    tap_next(5)
    assert saved()["selected"] == ["TTK","TKT","KTT"]
    edit(t, 1)
    t("meter").select_option("4/4")
    tap_next(1)
    assert pressed.count() == 9 and t("sequence").input_value() == "TT 20-TTT TT"
    tap_next(4)
    tap_next(5)
    original = saved()
    assert original["selected"] == single[0:4] + single[5:] + [single[4]]
    p.reload()
    metro["open_tonguing"](p)
    advance(t, 1, 3)
    assert t("single").get_attribute("aria-pressed") == "true"
    tap_next(3)
    assert t("guided").is_visible() and pressed.count() == 9
    advance(t, 4, 8)
    assert saved() == original and "シングル" in t("edit3").inner_text()
    # Sharing the very same patterns must not borrow or overwrite this device's label.
    t("tools").get_by_text("課題を共有").tap()
    p.get_by_text("共有URLを作る", exact=True).tap()
    token = urlsplit(p.get_by_label("課題URL", exact=True).input_value()).fragment
    p.locator(".learning-dialog-head button").tap()
    p.goto(URL + "#" + token)
    p.locator(".learning-session").wait_for()
    assert t("page8").is_visible() and "個別指定" in t("edit3").inner_text()
    p.get_by_text("自由練習にもどる").tap()
    reuse(t)
    assert "シングル" in t("edit3").inner_text() and saved() == original
    # Even a selection compatible with a named technique can be an explicit custom choice.
    edit(t, 3)
    t("custom").tap()
    tap_next(3)
    tap_next(4)
    p.reload()
    metro["open_tonguing"](p)
    reuse(t)
    assert "個別指定" in t("edit3").inner_text() and saved() == original
    edit(t, 4)
    assert t("manual").is_visible() and t("manual").locator("[aria-pressed=true]").count() == 9
    p.close()
    print("PASS touch wizard, 9 single / K shapes, variants, order drafts, meter changes and v1 reload")


def check(browser):
    errors = []

    def open_page(fragment="", **options):
        page = browser.new_page(service_workers="block", **options)
        page.add_init_script(fixture)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.set_default_timeout(9500)
        page.goto(URL + fragment)
        page.locator("#utSplash").wait_for(state="hidden")
        assert page.locator('meta[name="app-version"]').get_attribute("content") == str(metro["RELEASE"]["build"])
        return page

    p = open_page()
    assets = set()
    p.on("request", lambda req: assets.add(req.url.split("/technique/tonguing/")[1])
         if "/technique/tonguing/" in req.url else None)
    navigation(p)
    files = ("ui.mjs", "patterns.mjs", "settings.mjs", "practice.mjs", "reading.mjs", "ui.css", "reading.css")
    assert assets == {f"{name}?v={metro['RELEASE']['build']}" for name in files}, assets
    print("PASS tonguing imports and stylesheets", sorted(assets))
    metro["open_tonguing"](p)
    t = lambda name: p.locator("[data-t=" + name + "]")
    pick = lambda name: t("presets").get_by_text(name, exact=True).click()
    upper = p.locator(".tonguing-lane").first
    lower = p.locator(".tonguing-lane").last
    confirm(t)
    assert p.evaluate("requests===0 && clicks.length===0")
    assert "第1小節" in upper.inner_text() and "第2小節" in lower.inner_text()
    edit(t, 4)
    expand(t("examples"))
    pick("全選択")
    assert t("patterns").locator('[aria-pressed=true]').count() == 30
    pick("全解除")
    assert t("next").is_disabled() and "1つ以上" in t("warning").inner_text()
    for label, count in [("シングル", 4), ("ダブル", 4), ("トリプル", 3), ("Kタンギング", 4), ("混合", 8)]:
        pick(label)
        assert t("patterns").locator('[aria-pressed=true]').count() == count
    buttons = t("patterns").locator("button")
    assert len(set(buttons.all_text_contents())) == 30
    t("next").click()
    t("order").select_option("fixed")
    t("prev").click()
    pick("全解除")
    for b in buttons.all():
        b.click()
        label = b.inner_text()
        t("next").click()
        assert "".join(upper.locator(".tonguing-mark").all_text_contents()) == label * 4
        edit(t, 4)
        b.click()
    pick("混合")
    t("next").click()
    t("order").select_option("progressive")
    t("change").select_option("beat")
    for order in ("progressive", "random", "sequence"):
        t("order").select_option(order)
        t("next").click()
        assert not t("start").is_disabled()
        t("start").click()
        p.wait_for_function("clicks.length>0")
        t("start").click()
        edit(t, 5)
    expand(t("sequenceEditor"))
    t("sequence").fill("TK KK")
    assert t("next").is_disabled()
    t("sequence").fill("T TK TTK TKTK")
    t("next").click()
    assert upper.locator(".tonguing-mark").count() == 10
    edit(t, 5)
    p.get_by_text("休符・アクセント", exact=True).click()
    marks = t("marks").locator("button")
    marks.nth(0).click()
    marks.nth(4).click()
    marks.nth(4).click()
    t("next").click()
    assert upper.locator(".tonguing-mark").first.inner_text() == "休"
    assert upper.locator(".tonguing-accent").count() == 1
    edit(t, 5)
    t("clearMarks").click()
    t("next").click()
    edit(t, 1)
    for meter in ("3/4", "6/8", "4/4", "2/4"):
        t("meter").select_option(meter)
        t("next").click()
        if meter in ("6/8", "4/4"):
            assert t("page4").is_visible()
            t("next").click()
        assert upper.locator(".tonguing-beat").count() == (2 if meter == "6/8" else int(meter[0]))
        if meter == "6/8":
            assert "八分音符" in t("unit").text_content() and "2等分" in t("patterns").text_content()
        edit(t, 1)
    print("PASS home, 30 patterns, presets, all orders, mixed subdivisions, marks, four meters")

    t("next").click()
    edit(t, 2)
    t("bpm").fill("40")
    t("countIn").select_option("2")
    t("next").click()
    t("start").click()
    p.locator('[data-phase=count] .tonguing-count').wait_for()
    assert p.locator(".tonguing-count").inner_text() == "1"
    assert "1/2小節" in p.locator(".tonguing-status").inner_text()
    assert upper.locator(".tonguing-guide").is_hidden()
    t("start").click()
    edit(t, 2)
    t("bpm").fill("180")
    t("countIn").select_option("1")
    t("next").click()
    edit(t, 7)
    p.get_by_text("自動テンポアップ・休息", exact=True).click()
    t("ramp").check()
    t("target").fill("240")
    t("step").fill("60")
    t("every").fill("1")
    t("finish").select_option("end")
    t("rest").check()
    t("interval").fill("1")
    t("next").click()
    t("metro").click()
    assert p.locator("#metroMeter").is_disabled()
    assert p.locator("#metroFaders input").count() == 4
    p.locator("#metroColor").select_option("electronic")
    p.locator("#metroPendulum").click()
    p.locator("#metroClose").click()
    assert t("arm").is_visible()
    p.evaluate("clicks.length=0")
    # Capture the half-second rest even if the guide controls scroll into
    # view slowly. Both rows must be read in the same frame as the status.
    p.evaluate("""() => {
        function observe() {
            const reading = document.querySelector('.tonguing-reading[data-phase=rest]');
            if (reading?.querySelector('.tonguing-status').innerText === '休息中') {
                window.restRows = Array.from(reading.querySelectorAll('.tonguing-lane'), row => row.innerText);
            } else if (!document.querySelector('.tonguing-reading[data-phase=end]')) {
                requestAnimationFrame(observe);
            }
        }
        requestAnimationFrame(observe);
    }""")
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
    rest_rows = p.wait_for_function("window.restRows").json_value()
    assert "240" in rest_rows[0] and "第2小節" in rest_rows[1], rest_rows
    p.get_by_text("練習終了", exact=True).wait_for()
    assert "次の小節はありません" in lower.inner_text()
    arrivals = p.evaluate("clicks.map(x=>[x.at-clicks[0].at,x.name,x.length])")
    expected = [0, 1/3, 2/3, 1, 4/3, 4/3+.25, 4/3+.5, 4/3+.75]
    assert len(arrivals) == len(expected), arrivals
    for (at, name, length), when in zip(arrivals, expected, strict=True):
        assert abs(at-when) < .00001 and name == "metro" and length == 28, arrivals
    print("PASS silent reservations, count, rest and target deadline", arrivals, "guide delta", delta)

    edit(t, 2)
    t("countIn").select_option("0")
    t("next").click()
    edit(t, 7)
    t("ramp").uncheck()
    t("rest").uncheck()
    t("limit").select_option("seconds")
    t("minutes").fill("0")
    t("seconds").fill("1")
    t("next").click()
    t("metro").click()
    p.locator("#metroStandard").click()
    p.locator("#metroColor").select_option("wood")
    p.locator("#metroClose").click()
    p.evaluate("clicks.length=0")
    t("start").click()
    p.get_by_text("練習終了", exact=True).wait_for()
    assert p.evaluate("clicks.map(c=>c.length)") == [55,55,55]
    edit(t, 7)
    t("limit").select_option("bars")
    t("bars").fill("1")
    t("next").click()
    assert "次の小節はありません" in lower.inner_text()
    edit(t, 7)
    t("limit").select_option("none")
    t("next").click()
    edit(t, 1)
    t("meter").select_option("4/4")
    t("next").click()
    edit(t, 5)
    t("sequence").fill("TKTK")
    t("next").click()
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
    with p.expect_download() as wav:
        t("save").click()
    assert wav.value.path().read_bytes().startswith(b"RIFF")
    t("start").click()
    t("start").click()
    assert t("review").is_visible()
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
    for patch in [{"bpm":241},{"record":True},{"marks":["X"]},{"sequence":["XXXX"]},{"selected":[]},{"ramp":{"target":120}},
                  {"pitch":{"random":[]}},{"pitch":{"random":["Bb"]}},{"pitch":{"random":["H","H"]}}]:
        invalid = dict(task,s={**task["s"],**patch})
        encoded = base64.urlsafe_b64encode(json.dumps(invalid,separators=(",",":")).encode()).decode().rstrip("=")
        shared.evaluate("s=>location.hash=s", "task="+encoded)
        shared.get_by_text("課題を開けません", exact=True).wait_for()
        shared.locator(".learning-dialog-head button").click()
    assert shared.evaluate("!requests && !clicks.length")
    saved_entry(open_page)
    technique_wizard(open_page)
    score_and_pitch(open_page)
    random_timed(open_page)
    mixed_rhythms(open_page)
    assert not errors, errors
    print("PASS local settings, QR decoded, URL in fresh context, nine invalid payloads", URL)


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM") or shutil.which("chromium"),
                                     args=["--mute-audio"])
        try:
            check(browser)
        finally:
            browser.close()
