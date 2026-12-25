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
    original = page.evaluate("localStorage.getItem('metro-bpm')")
    home.click()
    page.locator("#play").wait_for()
    assert page.url == urljoin(URL, "lab/")
    assert MODEL["release"]["version"] in page.locator("footer").inner_text()
    assert page.locator("#volume").input_value() == "20"
    for key, ids in {
        "sound": ["R01", "R02", *(f"S{i:02d}" for i in range(1, 41))],
        "design": [f"P{i:02d}" for i in range(13)],
        "emphasis": [f"E{i:02d}" for i in range(8)]
    }.items():
        assert page.locator(f"#{key} option").evaluate_all("list=>list.map(el=>el.value)") == ids
    page.locator("#bpm").fill("200")
    page.locator("#bpm").press("Enter")
    page.locator("#play").click()
    page.wait_for_function("clicks.length>=2")
    page.locator("#wood").click()
    page.locator("#design").select_option("P08")
    page.locator("#emphasis").select_option("E06")
    page.wait_for_function("clicks.some(x=>x.length===55)")
    assert page.locator("#current").text_content().split("  ·  ") == ["R01", "P08", "E06"]
    page.locator("#play").click()
    assert page.evaluate("localStorage.getItem('metro-bpm')") == original
    for key in ("lab", "all", "sound", "visual"):
        suffix = "lab/" + ("" if key == "lab" else "?view=" + key)
        page.goto(urljoin(URL, suffix))
        page.locator("#play").wait_for()
        assert page.locator("#audio").is_visible() == (key != "visual")
        assert page.locator("#visual").is_visible() == (key != "sound")
        assert page.evaluate("clicks.length") == 0
        page.locator("#links").click()
        expected = urljoin(MODEL["appUrl"], suffix)
        assert page.locator("#address").input_value() == expected
        page.wait_for_function("document.querySelector('#qr img').naturalWidth > 0")
        image = Image.open(BytesIO(page.locator("#qr img").screenshot()))
        assert [code.text for code in zxingcpp.read_barcodes(image)] == [expected]
        page.keyboard.press("Escape")
    assert not errors, errors
    print("PASS", URL, "home → LAB, isolated clock, switches, all four direct links and QR codes")


def exercise(browser, fixture):
    page = browser.new_page(has_touch=True, viewport={"width": 390, "height": 844})
    page.add_init_script(fixture)
    page.set_default_timeout(8000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(urljoin(URL, "lab/"))
    page.locator("#play").wait_for()
    field = lambda key: page.locator("#"+key)
    for w, h in [(320, 640), (375, 812), (667, 375), (768, 1024), (1024, 768), (1366, 768), (1920, 1080)]:
        page.set_viewport_size(dict(width=w, height=h))
        for _ in range(2):
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), w
            assert field("play").evaluate("e=>e.scrollWidth<=e.clientWidth+1"), w
            field("zoom").click()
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
    box = page.locator("[data-weight]").bounding_box()
    x, y = box["x"]+box["width"]/2, box["y"]+box["height"]/2
    field("play").click()
    page.wait_for_function("clicks.length>1")
    for i in range(1, 9):
        field("emphasis").select_option(f"E{i%8:02d}")
        field("sound").select_option(f"S{i*5:02d}")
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
    for i in range(4):
        field("mix"+str(i)).fill("100")
    field("maximum").click()
    assert field("warning").is_visible() and field("volume").input_value() == "20"
    field("confirm").click()
    assert field("volume").input_value() == "100"
    page.get_by_text("A に保存", exact=True).click()
    field("play").click()
    assert field("volume").input_value() == "20"
    page.reload()
    page.locator("#slots button").first.click()
    assert field("sound").input_value() == "S40"
    assert field("meter").input_value() == "6"
    assert field("volume").input_value() == "20"
    assert page.evaluate("clicks.length") == 0
    page.goto(urljoin(URL, "lab/?view=retired"))
    page.get_by_text("この実験は現在公開していません。").wait_for()
    assert not errors, errors
    print("PASS seven sizes, zoom, 12 weights, mouse/keyboard/live touch, scheduling, maximum gate, save/restore")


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
