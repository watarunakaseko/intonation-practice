"""Check the public LAB routes via the real home link and a silent audio clock."""
from io import BytesIO
import json
import os
from pathlib import Path
import runpy
from urllib.parse import urljoin

from PIL import Image
import zxingcpp
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
MODEL = json.loads((ROOT / "docs/product.json").read_text())
URL = os.environ.get("UT_TEST_URL", "http://127.0.0.1:3000/")


# Chromium models the Web API contract only. No access to an iPhone switch.
SESSION_PROBE = """
if (location.pathname.endsWith('/lab/')) {
    const probe=window.labProbe={type:'auto',events:[],fault:'',unexpected:[]};
    const session={
        get type() { return probe.type },
        set type(value) {
            if(probe.fault==='set' || probe.fault==='restore' && value!=='playback')
                throw Error('session unavailable');
            probe.type=value;
            probe.events.push(value);
        }
    };
    Object.defineProperty(navigator,'audioSession',{get(){
        if(probe.fault==='get')throw Error('session unavailable');
        if(probe.fault==='absent')return undefined;
        return session;
    }});
    for(const [object,key] of [[navigator.mediaDevices,'getUserMedia'],
                               [AudioContext.prototype,'setSinkId'],[HTMLMediaElement.prototype,'play']]){
        if(object?.[key])object[key]=async()=>{ probe.unexpected.push(key); throw Error(key) };
    }
    const inClick=()=>window.event?.type==='click' && window.event.isTrusted;
    window.AudioContext=class extends AudioContext {
        constructor(...args) {
            probe.events.push(['new',probe.type,inClick()]);
            super(...args);
        }
        resume() {
            probe.events.push(['resume',probe.type,inClick()]);
            if(probe.fault==='resume')return Promise.reject(Error('resume failed'));
            if(probe.fault==='wait')return new Promise(resolve=>probe.finish=resolve);
            return super.resume();
        }
    };
}
"""


def check_sessions(page):
    play = page.locator("#play")
    for initial, fault, during in [
        ("auto", "", "playback"), ("ambient", "", "playback"), ("playback", "", "playback"),
        ("play-and-record", "", "play-and-record"), ("auto", "absent", "auto"),
        ("auto", "get", "auto"), ("auto", "set", "auto"), ("auto", "restore", "playback")
    ]:
        count = page.evaluate("""([type,fault])=>{
            Object.assign(labProbe,{type,fault,events:[]});
            return clicks.length;
        }""", [initial, fault])
        play.tap()
        page.wait_for_function("n=>clicks.length>n", arg=count)
        assert page.evaluate("labProbe.type") == during
        assert page.evaluate("labProbe.events.at(-1)") == ["resume", during, True]
        play.tap()
        assert page.evaluate("labProbe.type") == (initial if fault != "restore" else "playback")
        if initial == during:
            assert page.evaluate("labProbe.events.every(Array.isArray)")
    page.evaluate("Object.assign(labProbe,{type:'auto',fault:'resume'})")
    play.tap()
    page.locator("#status").wait_for()
    assert page.evaluate("labProbe.type") == "auto" and play.is_enabled()
    count = page.evaluate("() => { labProbe.fault='wait'; return clicks.length }")
    play.tap()
    page.evaluate("() => { dispatchEvent(new PageTransitionEvent('pagehide')) }")
    page.wait_for_function("!document.querySelector('#play').disabled")
    assert page.evaluate("[labProbe.type,clicks.length]") == ["auto", count]
    page.evaluate("labProbe.fault=''")
    play.tap()
    page.wait_for_function("n=>clicks.length>n", arg=count)
    page.evaluate("() => labProbe.finish()")
    assert page.evaluate("labProbe.type==='playback' && clicks.length>0")
    page.evaluate("labProbe.type='play-and-record'")
    play.tap()
    assert page.evaluate("labProbe.type") == "play-and-record"
    page.evaluate("labProbe.type='auto'")
    play.tap()
    page.evaluate("""addEventListener('pagehide',()=>{
        sessionStorage.setItem('test-session-on-exit',labProbe.type);
    })""")
    assert page.evaluate("labProbe.unexpected") == []
    page.locator("header a[href='../']").tap()
    page.locator("#utSplash").wait_for(state="hidden")
    assert page.evaluate("sessionStorage.getItem('test-session-on-exit')") == "auto"
    page.locator('a[href="./lab/"]').tap()
    play.wait_for()
    assert page.evaluate("[labProbe.events,clicks.length]") == [[], 0]
    print("PASS session restart, missing/throwing API, ownership, failed and pending resume, exit/reentry")


def smoke(page):
    requests = []
    errors = []
    page.on("request", lambda req: requests.append(req.url))
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(URL)
    page.locator("#utSplash").wait_for(state="hidden")
    assert not any("/lab/" in url for url in requests), requests
    home = page.locator('a[href="./lab/"]')
    active = [p for p in MODEL["featureAvailability"]["lab"] if p["status"] in ("公開", "評価")]
    if not active:
        assert home.count() == 0
        return
    if not any(p["id"] == "metro" for p in active):
        return
    page.add_init_script(SESSION_PROBE)
    original = page.evaluate("localStorage.getItem('metro-bpm')")
    home.click()
    page.locator("#play").wait_for()
    assert page.url == urljoin(URL, "lab/")
    assert MODEL["release"]["version"] in page.locator("footer").inner_text()
    assert page.locator("#volume").input_value() == "20"
    sources = [5, 19, 22, 24]
    order = sources + list(range(41, 57)) + [i for i in range(1, 41) if i not in sources]
    assert page.locator("#sound optgroup").evaluate_all("list=>list.map(g=>g.label)") == [
        "現行", "比較元の4音", "配合・時間差", "部分音の再設計", "その他の実験音"]
    for key, ids in {
        "sound": ["R01", "R02", *(f"S{i:02d}" for i in order)],
        "design": [f"P{i:02d}" for i in range(13)],
        "emphasis": [f"E{i:02d}" for i in range(14)]
    }.items():
        assert page.locator(f"#{key} option").evaluate_all("list=>list.map(el=>el.value)") == ids
    page.locator("#bpm").fill("200")
    page.locator("#bpm").press("Enter")
    assert page.evaluate("[labProbe.events,clicks.length]") == [[], 0]
    page.locator("#play").click()
    page.wait_for_function("clicks.length>=2")
    page.locator("#sound").select_option("R01")
    page.locator("#design").select_option("P08")
    page.locator("#emphasis").select_option("E06")
    page.wait_for_function("clicks.some(x=>x.length===55)")
    assert page.locator("#current").text_content().split("  ·  ") == ["R01", "P08", "E06"]
    page.locator("#design").select_option("P01")
    page.locator("#emphasis").select_option("E02")
    page.locator("#sound").select_option("S24")
    page.get_by_role("button", name="次の音色").click()
    assert page.locator("#soundId").inner_text() == "S41"
    page.locator("#emphasis").select_option("E13")
    page.locator("#sound").select_option("S56")
    page.wait_for_function("clicks.some(x=>x.length===68)")
    assert page.locator("[data-fixed]").count() == 2
    assert page.locator("#current").text_content().split("  ·  ") == ["S56", "P01", "E13"]
    assert page.locator("#bpm").input_value() == "200"
    page.locator("#play").click()
    print("PASS", URL, "58 sounds, comparison groups, P01/E02 and E08-E13, live S24 to S41 and S56")
    assert page.evaluate("labProbe.events") == [
        "playback", ["new", "playback", True], ["resume", "playback", True], "auto"
    ]
    assert page.evaluate("labProbe.unexpected") == []
    print("PASS", URL, "LAB simulated Audio Session: explicit click, playback before context/resume, stop restores auto")
    assert page.evaluate("localStorage.getItem('metro-bpm')") == original
    for key in ("lab", "all", "sound", "visual"):
        suffix = "lab/" + ("" if key == "lab" else "?view=" + key)
        page.goto(urljoin(URL, suffix))
        page.locator("#play").wait_for()
        assert page.locator("nav, [role=tab]").count() == 0
        assert not page.locator("#settings").is_visible()
        assert page.locator("#mode").input_value() == "max"
        assert page.locator("#volume").input_value() == "20"
        for name, value in (("sound", "S02"), ("design", "P01"), ("emphasis", "E07"), ("meter", "4")):
            assert page.locator("#"+name).is_visible()
            assert page.locator("#"+name).input_value() == value
            if name != "meter":
                assert page.locator("#"+name+"Id").inner_text() == value
        assert page.evaluate("clicks.length") == 0
        page.locator("#links").click()
        assert page.locator("#address").input_value() == urljoin(MODEL["appUrl"], "lab/")
        assert page.locator("#qr").get_attribute("href") == "./qr/lab.svg"
        qr = page.locator("#qr img")
        if key != "lab":
            # These three files are still served to holders of the old links.
            qr.evaluate("(img,key)=>img.src='./qr/'+key+'.svg'", key)
        qr.evaluate("img=>img.decode()")
        image = Image.open(BytesIO(qr.screenshot()))
        assert [code.text for code in zxingcpp.read_barcodes(image)] == [urljoin(MODEL["appUrl"], suffix)]
        page.keyboard.press("Escape")
    assert not errors, errors
    print("PASS", URL, "home → LAB, isolated clock, unified controls, max at 20%, four direct links and QR codes")


def exercise(browser, fixture):
    page = browser.new_page(has_touch=True, viewport={"width": 390, "height": 844})
    page.add_init_script(fixture + SESSION_PROBE)
    page.set_default_timeout(8000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(urljoin(URL, "lab/"))
    page.locator("#play").wait_for()
    check_sessions(page)
    field = lambda key: page.locator("#"+key)
    sizes = [(320, 568), (360, 640), (375, 667), (390, 844), (412, 915), (430, 932),
             (568, 320), (667, 375), (844, 390), (768, 1024), (1024, 768), (1280, 720), (1920, 1080)]
    for w, h in sizes:
        page.set_viewport_size(dict(width=w, height=h))
        for expanded in (False, True):
            page.evaluate("scrollTo(0,0)")
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), w
            assert field("play").evaluate("e=>e.scrollWidth<=e.clientWidth+1"), w
            for key in ("dial", "beatBar", "play", "bpm", "plus", "minus", "zoom"):
                assert field(key).is_visible(), (w, key)
            for key in ("sound", "design", "emphasis", "meter", "volume", "details"):
                assert field(key).is_visible() != expanded, (w, key)
            bottom, target = page.evaluate("""() => {
                const controls = [...document.querySelectorAll('main button,main input,main select')]
                  .filter(el=>el.offsetHeight).map(el=>el.getBoundingClientRect());
                return [Math.ceil(Math.max(...controls.map(b=>b.bottom))),
                        Math.floor(Math.min(...controls.map(b=>Math.min(b.width,b.height))))];
            }""")
            assert bottom <= h and target >= 44, (w, h, bottom, target, expanded)
            if not expanded:
                print(f"{w}×{h} controls bottom {bottom}, smallest target {target}")
            field("zoom").click()
    page.set_viewport_size(dict(width=320, height=568))
    assert page.evaluate("""() => {
        const panel=document.querySelector('.choices');
        const height=panel.offsetHeight;
        for(const el of panel.querySelectorAll('select')){
            const initial=el.value;
            for(const opt of el.options){
                el.value=opt.value;
                el.dispatchEvent(new Event('change'));
                if(panel.offsetHeight!==height)return false;
            }
            el.value=initial;
            el.dispatchEvent(new Event('change'));
        }
        return true;
    }""")
    # An existing favorite must survive the new defaults and subsequent saves.
    storage = "ultra-lab.metro.favorites"
    old = dict(sound="S04", design="P10", emphasis="E04", bpm=115, meter=3,
               accent=False, mix=[62, 24, 0, 9], mode="peak", volume=13)
    page.evaluate("([key,B])=>localStorage.setItem(key, JSON.stringify({B}))", [storage, old])
    page.reload()
    field("details").click()
    page.locator("#slots button").nth(2).click()
    assert field("mode").input_value() == "peak" and field("volume").input_value() == "13"
    assert field("mix1").input_value() == "24" and not field("accent").is_checked()
    page.keyboard.press("Escape")
    field("design").select_option("P05")
    assert page.locator("[data-weight]").evaluate("""slider=>{
        const r=slider.getBoundingClientRect();
        return [-22,22].every(dx=>slider.contains(document.elementFromPoint(r.x+r.width/2+dx, r.y+r.height/2)));
    }""")
    page.reload()
    field("play").wait_for()
    page.set_viewport_size(dict(width=390, height=844))
    for i in range(13):
        field("design").select_option(f"P{i:02d}")
        slider = page.locator("[data-weight][role=slider]")
        if not i:
            assert slider.count() == 0
            continue
        field("bpm").fill("80")
        field("bpm").press("Enter")
        slider.focus()
        slider.press("ArrowDown")
        assert field("bpm").input_value() == "81"
        box = slider.bounding_box()
        x, y = box['x']+box['width']/2, box['y']+box['height']/2
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x, y-23, steps=3)
        assert int(field("bpm").input_value()) < 81
        page.mouse.move(x, y+25, steps=3)
        assert int(field("bpm").input_value()) > 81
        page.mouse.up()
    field("design").select_option("P01")
    field("bpm").fill("180")
    field("bpm").press("Enter")
    cdp = page.context.new_cdp_session(page)
    field("play").click()
    page.wait_for_function("clicks.length>1")
    for i in range(1, 9):
        field("emphasis").select_option(f"E{i%8:02d}")
        field("sound").select_option(f"S{i*5:02d}")
    page.get_by_role("button", name="次の音色").click()
    assert field("soundId").inner_text() == "R01"
    page.get_by_role("button", name="前の音色").click()
    page.get_by_role("button", name="次の振り子").click()
    page.get_by_role("button", name="前の拍頭強調").click()
    assert field("emphasisId").inner_text() == "E13"
    field("sound").select_option("S51")
    field("details").click()
    assert "S22" in field("profile").inner_text() and "S05" in field("profile").inner_text()
    field("mode").select_option("rms")
    field("wood").click()
    field("candidate").click()
    page.get_by_text("B に保存", exact=True).click()
    before = page.evaluate("clicks.length")
    page.wait_for_function("n=>clicks.length>=n+2", arg=before)
    page.keyboard.press("Escape")
    assert field("settings").is_visible() and not field("replace").is_visible()
    field("compare").click()
    field("compare").click()
    page.keyboard.press("Escape")
    assert [field(k+"Id").inner_text() for k in ("sound", "design", "emphasis")] == ["S51", "P02", "E13"]
    assert field("modeLabel").inner_text() == "同一実効値"
    assert field("bpm").input_value() == "180"
    page.wait_for_function("clicks.length>=4")
    assert page.evaluate("clicks.every((e,i)=>!i||Math.abs(e.at-clicks[i-1].at-1/3)<.00001)")
    # Begin a real touch during movement. Hold capture while the arm travels.
    page.evaluate("""() => {
      const e=document.querySelector('[data-weight]');
      const rect=e.getBoundingClientRect();
      window.point=[rect.x+rect.width/2,rect.y+rect.height/2];
    }""")
    x, y = page.evaluate("point")
    for kind, dy in (("touchStart", 0), ("touchMove", -32), ("touchEnd", None)):
        cdp.send("Input.dispatchTouchEvent", dict(type=kind, touchPoints=[] if dy is None else [dict(x=x, y=y+dy)]))
    page.wait_for_function("Number(document.querySelector('#bpm').value)<180")
    field("plus").click()
    page.wait_for_timeout(1350)
    assert page.evaluate("clicks.every((e,i)=>!i||(e.at-clicks[i-1].at>=.24999&&e.at-clicks[i-1].at<1.501))")
    field("meter").select_option("6")
    field("details").click()
    for i in range(4):
        field("mix"+str(i)).fill("100")
    field("maximum").click()
    assert field("warning").is_visible() and field("volume").input_value() == "20"
    page.keyboard.press("Escape")
    assert field("mode").input_value() == "rms" and field("volume").input_value() == "20"
    field("maximum").click()
    field("confirm").click()
    assert not field("settings").is_visible() and field("mode").input_value() == "max"
    assert field("volume").input_value() == "100"
    field("details").click()
    page.get_by_text("A に保存", exact=True).click()
    assert page.evaluate("key=>JSON.parse(localStorage.getItem(key)).B", storage) == old
    page.evaluate("() => { navigator.clipboard.writeText=async s=>window.clip=s }")
    field("copySettings").click()
    copied = page.evaluate("window.clip")
    assert all(x in copied for x in ("S51", "P02", "E13", "6/8", "個別最大", "音量 100%"))
    page.evaluate("() => { navigator.clipboard.writeText=async ()=>{throw Error('denied')} }")
    field("copySettings").click()
    assert field("manualCopy").input_value() == copied
    field("stopInside").click()
    assert field("volume").input_value() == "20"
    page.reload()
    field("details").click()
    page.locator("#slots button").first.click()
    assert [field(key).input_value() for key in ("sound","design","emphasis")] == ["S51","P02","E13"]
    assert field("meter").input_value() == "6"
    assert field("volume").input_value() == "20"
    assert page.evaluate("clicks.length") == 0
    field("mode").select_option("peak")
    page.get_by_text("A に保存", exact=True).click()
    field("overwrite").click()
    assert page.evaluate("key=>JSON.parse(localStorage.getItem(key)).A.mode", storage) == "peak"
    page.goto(urljoin(URL, "lab/?view=retired"))
    page.get_by_text("この実験は現在公開していません。").wait_for()
    assert not errors, errors
    print("PASS 13 sizes, fixed pickers, zoom, 12 weights, mouse/keyboard/live touch, scheduling, maximum gate, save/restore/copy")


if __name__ == "__main__":
    fixture = runpy.run_path(str(ROOT / "tools/test-metro-browser.py"))["FIXTURE"]
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM"), args=["--mute-audio"])
        page = browser.new_page(service_workers="block")
        page.add_init_script(fixture)
        page.set_default_timeout(10000)
        smoke(page)
        exercise(browser, fixture)
        browser.close()
