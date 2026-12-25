"""Check the app help, versioned link, canonical shared guide and PDF in Chromium."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import shutil
import subprocess
from threading import Thread
from urllib.parse import urljoin, urlsplit

from playwright.sync_api import sync_playwright
from manual import (ROOT, MODEL, GUIDE, app_guide_href, baseline, instruction_sections, chapter_text, checksum,
                    guide_plan, guide_text, guide_url, pdf_name, workflow_text)


def new_page(browser, no_media, **options):
    if not no_media:
        return browser.new_page(**options)
    # A service worker could fetch assets outside Playwright's page routes.
    page = browser.new_page(service_workers="block", **options)

    def guard(route):
        request = route.request
        path = urlsplit(request.url).path.lower()
        if request.resource_type == "media" or path.endswith((".mp4", ".webm", ".m4a", ".wav", ".mp3", ".ogg", ".aac")):
            route.abort()
        else:
            route.continue_()

    page.route("**/*", guard)
    page.add_init_script("""
        HTMLMediaElement.prototype.play = () => Promise.reject(new Error('Playback disabled'));
        for (const key of ['AudioContext', 'OfflineAudioContext', 'webkitAudioContext',
                           'webkitOfflineAudioContext']) {
            Object.defineProperty(window, key, {value: undefined});
        }
    """)
    return page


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
        lab = group.locator(".lab").bounding_box()
        assert (lab["x"] >= normal["x"] + normal["width"] - 1 or
                lab["y"] >= normal["y"] + normal["height"] - 1)


def check_navigation(page, model, width, height):
    plan = guide_plan(model)
    ids = page.locator("main > .sheet").evaluate_all("nodes => nodes.map(e => e.id)")
    assert ids == ["cover", "contents", *(key for key, _, _ in plan)]
    cover = page.locator("#cover")
    assert cover.locator("a").count() == 0 and cover.locator("svg").is_visible()
    assert cover.locator(".subtitle").count() == 0
    assert " ".join(cover.inner_text().split()) == f'{model["title"]} {baseline(model)}'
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
    cards = page.locator("#services .team .card")
    assert cards.locator("h4").all_text_contents() == [item["title"] for item in model["services"][0]["items"]]
    assert cards.evaluate_all("""cards => cards.every((c,i) => {
        const box = c.getBoundingClientRect();
        return c.scrollWidth <= c.clientWidth + 1 && (!i ||
            cards[i-1].getBoundingClientRect().right <= box.left ||
            cards[i-1].getBoundingClientRect().bottom <= box.top);
    })"""), width
    check_workflow(page.locator("#cycle"), model)


def check_film(browser, root, model, no_media):
    for width, height in ((390, 844), (768, 1024), (1280, 800)):
        page = new_page(browser, no_media, viewport={"width": width, "height": height})
        requests = []
        page.on("request", lambda request: requests.append(request.url) if request.url.split("?")[0].endswith((".mp4", ".vtt")) else None)
        page.goto(urljoin(root, model["guidePath"]))
        page.locator(".watch").click()
        page.wait_for_function("document.querySelector('#film-cover img').naturalWidth > 0")
        cover = page.locator("#film-cover")
        player = page.locator("#film-player")
        assert cover.is_visible() and not requests
        assert player.evaluate("v => !v.currentSrc && v.preload === 'none' && !v.autoplay && v.controls")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        assert cover.bounding_box()["y"] >= page.locator(".toolbar").bounding_box()["height"] - 1
        if no_media:
            page.close()
            continue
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
        assert player.evaluate("v => v.textTracks.length === 1 && v.textTracks[0].language === 'ja'")
        player.evaluate("v => { v.textTracks[0].mode = 'showing'; return v.play() }")
        page.wait_for_function("""() => document.querySelector('video').textTracks[0]
            .activeCues?.[0]?.text.includes('譜面を開く音')""")
        page.close()
    if no_media:
        print("PASS film poster and preload settings, three viewports. Media blocked, playback omitted.")
        return
    print("PASS film: poster, deferred fetch, retry, playback, duration, pause, volume, three viewports")


def check(browser, root, model, no_media):
    page = new_page(browser, no_media, viewport={"width": 390, "height": 844})
    page.set_default_timeout(15000)
    page.goto(root)
    page.locator("#utSplash").wait_for(state="hidden")
    assert page.locator('meta[name="app-version"]').get_attribute("content") == str(model["release"]["build"])
    assert page.locator('meta[name="app-release"]').get_attribute("content") == model["release"]["version"]
    assert page.locator(".brand-version").first.inner_text() == model["release"]["version"]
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
    shared = new_page(browser, no_media)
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
        path = download.value.path()
        assert checksum(path.read_bytes()) == checksum((GUIDE / name).read_bytes())
        cover = subprocess.check_output(["pdftotext", "-raw", "-l", "1", path, "-"], encoding="utf-8")
        assert "".join(cover.split()) == "".join((model["title"] + baseline(model)).split())
        print("PASS PDF cover", download.value.url, " ".join(cover.split()))
    print("PASS", baseline(model), root, "help, workflow, contents, share, copy/fallback, QR, viewports, PDF")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--no-media", action="store_true", help="Block media requests and playback, check only the poster")
    args = parser.parse_args()
    model = json.loads(MODEL.read_text(encoding="utf-8"))
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=ROOT)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        root = os.environ.get("UT_TEST_URL", f"http://127.0.0.1:{server.server_port}/")
        with sync_playwright() as pw:
            exe = os.environ.get("CHROMIUM") or shutil.which("chromium") or shutil.which("google-chrome")
            flags = ["--autoplay-policy=user-gesture-required", "--mute-audio"] if args.no_media else []
            chromium = pw.chromium.launch(executable_path=exe, args=flags)
            check(chromium, root, model, args.no_media)
            check_film(chromium, root, model, args.no_media)
            chromium.close()
