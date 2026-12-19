"""Check the app help, versioned link, canonical shared guide and PDF in Chromium."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import shutil
from threading import Thread
from urllib.parse import urljoin

from playwright.sync_api import sync_playwright
from manual import (ROOT, MODEL, GUIDE, app_guide_href, baseline, instruction_sections, chapter_text, checksum,
                    guide_plan, guide_text, guide_url, pdf_name, workflow_text)


def check_chapters(text, model, topic):
    for key, section in instruction_sections(model).items():
        if topic in ("metro", "basics") and (topic == "metro") != (key == "metronome"):
            continue
        for value in chapter_text(section):
            assert value in text, value


def check_guide(page, model, digest=False):
    purpose = model["guide"]["purpose"]
    if digest:
        intro = page.locator("details").filter(has_text=purpose["title"])
        assert intro.locator("summary").inner_text() == purpose["title"]
        assert intro.locator("strong").inner_text() == purpose["subtitle"]
    else:
        intro = page.locator("#purpose")
        assert intro.locator(".subtitle").inner_text() == purpose["subtitle"]
    assert intro.locator("p" if digest else ":scope > p").all_text_contents() == (
        ([purpose["subtitle"]] if digest else []) + purpose["paragraphs"]
    )
    for key, values in guide_text(model, diagrams=not digest).items():
        group = page if digest else page.locator("#" + key)
        content = "".join(group.inner_text().split())
        for value in values:
            assert "".join(value.split()) in content, (key, value)


def check_workflow(view, model):
    assert view.locator(".cycle > li").count() == 5
    content = "".join(view.inner_text().split())
    for value in workflow_text(model["development"]):
        assert "".join(value.split()) in content, value
    assert view.locator(".branches").count() == 2
    for group in view.locator(".branches").all():
        normal = group.locator(".normal").bounding_box()
        preview = group.locator(".preview").bounding_box()
        assert (preview["x"] >= normal["x"] + normal["width"] - 1 or
                preview["y"] >= normal["y"] + normal["height"] - 1)


def check_navigation(page, model, width, height):
    plan = guide_plan(model)
    ids = page.locator("main > .sheet").evaluate_all("nodes => nodes.map(e => e.id)")
    assert ids == ["cover", "contents", *(key for key, _, _ in plan)]
    cover = page.locator("#cover")
    assert cover.locator("a").count() == 0 and cover.locator("svg").is_visible()
    assert model["summary"] in cover.inner_text() and baseline(model) in cover.inner_text()
    links = page.locator("#contents a")
    assert links.count() == len(plan)
    for i, (key, title, subtitle) in enumerate(plan):
        link = links.nth(i)
        assert link.get_attribute("href") == "#" + key
        assert link.locator(".chapter-no").inner_text() == f"{i+1:02}"
        assert link.locator("strong").inner_text() == title
        assert link.locator("small").inner_text() == subtitle
        assert link.locator("b").inner_text() == str(i + 3)
        link.click()
        page.wait_for_url("**/#" + key)
        heading = page.locator(f"#{key} h2")
        assert heading.inner_text() == title
        y = heading.bounding_box()["y"]
        assert page.locator(".toolbar").bounding_box()["height"] <= y < height, (width, key, y)
    page.locator('.toolbar a[href="#guide-qr"]').click()
    page.wait_for_url("**/#guide-qr")
    qr = page.locator("#guide-qr svg").bounding_box()
    assert qr["y"] >= page.locator(".toolbar").bounding_box()["height"] and qr["y"] + qr["height"] <= height + 1
    assert page.locator("#features .feature-card").count() == len(model["features"])
    assert page.locator("#features #metronome").is_visible()
    assert page.locator("#sync .sync-map li").count() == 4
    assert page.locator("#technology .clock-map").is_visible()
    for key in ("practice", "metronome", "links", "services"):
        page.evaluate("(key) => location.hash=key", key)
        page.wait_for_url("**/#" + key)
        target = page.locator("#" + key).bounding_box()
        assert page.locator(".toolbar").bounding_box()["height"] <= target["y"] < height, (width, key, target)
    check_workflow(page.locator("#cycle"), model)


def check_film(browser, root, model):
    for width, height in ((390, 844), (768, 1024), (1280, 800)):
        page = browser.new_page(viewport={"width": width, "height": height})
        requests = []
        page.on("request", lambda request: requests.append(request.url) if ".mp4" in request.url else None)
        page.goto(urljoin(root, model["guidePath"]))
        page.locator(".watch").click()
        page.wait_for_function("document.querySelector('#film-cover img').naturalWidth > 0")
        cover = page.locator("#film-cover")
        player = page.locator("#film-player")
        assert cover.is_visible() and not requests
        assert player.evaluate("v => !v.currentSrc && v.preload === 'none' && !v.autoplay && v.controls")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        assert cover.bounding_box()["y"] >= page.locator(".toolbar").bounding_box()["height"] - 1
        codecs = player.evaluate("""v => v.canPlayType('video/mp4; codecs="avc1.64002A, mp4a.40.2"')""")
        assert codecs, f"{browser.version} cannot play H.264/AAC. Set CHROMIUM to a compatible browser."
        if width == 390:
            # Even a failed fetch must lead back to a user-initiated retry.
            page.route("**/*.mp4*", lambda route: route.abort(), times=1)
            cover.click()
            page.get_by_text("動画を再生できません", exact=False).wait_for()
            assert cover.is_visible()
        cover.click()
        page.wait_for_function("""() => {
            const v = document.querySelector('video');
            return v.currentTime > .3 || v.error || document.querySelector('#film-status').textContent;
        }""", timeout=45000)
        state = player.evaluate("""v => [v.currentTime, v.readyState, v.error?.message,
                                         document.querySelector('#film-status').textContent]""")
        assert state[0] > .3 and not state[2], (width, browser.version, state)
        assert requests and all(u.startswith(urljoin(root, model["guidePath"] + "film/")) for u in requests)
        assert player.is_visible() and player.evaluate("v => v.playsInline && v.videoWidth === 1920 && v.videoHeight === 1080")
        assert abs(player.evaluate("v => v.duration") - model["film"]["seconds"]) < .12
        player.evaluate("v => {v.pause(); v.volume = .36}")
        assert player.evaluate("v => v.paused && Math.abs(v.volume - .36) < .01")
        page.close()
    print("PASS film: poster, deferred fetch, retry, playback, duration, pause, volume, three viewports")


def check(browser, root, model):
    page = browser.new_page(viewport={"width": 390, "height": 844})
    page.set_default_timeout(15000)
    page.goto(root)
    page.locator("#utSplash").wait_for(state="hidden")
    assert page.locator('meta[name="app-version"]').get_attribute("content") == str(model["release"]["build"])
    groups = page.locator("#timbre optgroup").evaluate_all("gs => gs.map(g => [g.label, g.children.length])")
    ensemble = dict(groups)["合奏"]
    instruments = sum(count for name, count in groups if name != "合奏")
    keyboard = next(f for f in model["features"] if f["title"] == "88鍵盤")
    assert f"楽器音色{instruments}種類と合奏用{ensemble}種類" in keyboard["detail"]
    href = app_guide_href(model)
    assert page.locator("[data-development-guide]").get_attribute("href") == href
    page.locator('[data-home-tool="help"]').click()
    for topic in ("metro", "basics", "development"):
        page.locator(f'[data-help-topic="{topic}"]').click()
        panel = page.locator(f'[data-help-panel="{topic}"]')
        panel.wait_for()
        if topic == "development":
            for summary in panel.locator("details > summary").all():
                summary.click()
            assert baseline(model) in panel.inner_text()
            check_guide(panel, model, True)
            check_workflow(panel.locator("details").filter(has=page.locator(".cycle")), model)
        else:
            check_chapters(panel.inner_text(), model, topic)
        assert panel.evaluate("e => e.scrollWidth <= e.clientWidth + 1"), topic
    panel.get_by_text("開発説明書を開く").click()
    page.wait_for_url(urljoin(root, href))
    canonical = guide_url(model)
    assert page.locator('link[rel="canonical"]').get_attribute("href") == canonical
    page.evaluate("""() => Object.defineProperty(navigator, 'clipboard', {
        configurable:true, value:{writeText:async text=>{window.copied=text}}})""")
    page.locator("#copy-url").click()
    assert page.evaluate("window.copied") == canonical
    page.evaluate("() => {navigator.clipboard.writeText = async () => {throw Error()}}")
    page.locator("#copy-url").click()
    page.locator("#manual-url").wait_for()
    assert page.locator("#manual-url").input_value() == canonical
    check_guide(page, model)
    # Use a fresh context so a previous visit cannot supply the shared page.
    shared = browser.new_page()
    shared.goto(urljoin(root, model["guidePath"]))
    for width, height in [(320, 640), (844, 390), (768, 1024), (1280, 800)]:
        shared.set_viewport_size({"width": width, "height": height})
        assert shared.evaluate("document.documentElement.scrollWidth <= innerWidth"), width
        text = shared.locator("main").inner_text()
        assert baseline(model) in text
        check_guide(shared, model)
        check_navigation(shared, model, width, height)
    for view in (page, shared):
        assert "?doc=" in view.locator("a[download]").get_attribute("href")
        with view.expect_download() as download:
            view.locator("a[download]").click()
        name = pdf_name(model)
        assert download.value.suggested_filename == name
        assert checksum(download.value.path().read_bytes()) == checksum((GUIDE / name).read_bytes())
    print("PASS", baseline(model), root, "help, workflow, contents, share, copy/fallback, QR, viewports, PDF")


if __name__ == "__main__":
    model = json.loads(MODEL.read_text(encoding="utf-8"))
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=ROOT)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        root = os.environ.get("UT_TEST_URL", f"http://127.0.0.1:{server.server_port}/")
        with sync_playwright() as pw:
            exe = os.environ.get("CHROMIUM") or shutil.which("chromium") or shutil.which("google-chrome")
            chromium = pw.chromium.launch(executable_path=exe)
            check(chromium, root, model)
            check_film(chromium, root, model)
            chromium.close()
