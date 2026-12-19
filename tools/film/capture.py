"""Film a running copy of the site. CDP timestamps and Web Audio share a wall clock."""

import base64
import json
import os
import sys
import time
import traceback
import numpy as np
import soundfile as sf
from playwright.sync_api import sync_playwright
from common import D

# A parallel, silent monitor on each output bus. Never tap MediaStream inputs.
monitor = """(()=>{
const buses=new Map(),connect=AudioNode.prototype.connect;
window.takes=[];
AudioNode.prototype.connect=function(node,...args) {
 const ret=connect.call(this,node,...args);
 const ctx=this.context;
 if (node === ctx.destination && ctx instanceof AudioContext) {
  if (!buses.has(ctx)) {
   const tap=ctx.createScriptProcessor(2048,1,1), frames=[],marks=[];
   buses.set(ctx,tap);
   connect.call(tap,node);
   tap.onaudioprocess=e=>{
     const block=e.inputBuffer.getChannelData(0);
     const pcm=new Int16Array(block.length);
     for(let i=0;i<block.length;i++)pcm[i]=Math.round(32767*Math.max(-1,Math.min(1,block[i])));
     marks.push(performance.timeOrigin+performance.now()-1000*(frames.length+1)*block.length/ctx.sampleRate);
     frames.push(btoa(String.fromCharCode(...new Uint8Array(pcm.buffer))));
   };
   takes.push({frames,marks,rate:ctx.sampleRate});
  }
  connect.call(this,buses.get(ctx),args[0]||0);
 }
 return ret;
};
window.touches=[];
document.addEventListener('pointerdown',e=>touches.push([performance.timeOrigin+performance.now(),e.clientX,e.clientY]),true)
})();"""


def capture(b, key):
    root = os.environ.get("UT_TEST_URL", "http://127.0.0.1:3000/")
    folder = D / "shots" / key
    folder.mkdir(exist_ok=True, parents=True)
    p = b.new_page(
        viewport={"width": 1366, "height": 810},
        locale="ja-JP",
    )
    p.set_default_timeout(9500)
    p.add_init_script(monitor)
    p.goto(root)

    def el(selector):
        return p.locator(selector).first

    def click(selector):
        el(selector).click()

    def label(name):
        return p.get_by_role("button", name=name, exact=True).first

    def fill(selector, n):
        box = el(selector)
        box.fill(str(n))
        box.press("Tab")

    def wait(sec):
        p.wait_for_timeout(round(sec * 1000))

    def locate(selector, top):
        el(selector).evaluate("(e,y)=>scrollBy(0,e.getBoundingClientRect().top-y)", top)

    def screen(name):
        click("[data-screen=" + name + "]")

    def bas(name):
        return "[data-b=" + name + "]:visible"

    if el("#utSplash").is_visible():
        click("#utSplash")
    el("#utSplash").wait_for(state="hidden")

    if key == "chord":
        screen("tone")
        click("[data-tuning=equal]")
        locate("#now", 70)
        wait(1.3)
    elif key == "tune":
        p.evaluate("""async()=>{
         const ctx=new AudioContext(), out=ctx.createMediaStreamDestination();
         await ctx.resume();
         navigator.mediaDevices.getUserMedia=async()=>{
           const tone=ctx.createOscillator(), level=ctx.createGain();
           tone.type="triangle"; tone.frequency.value=442*2**(-23/12);
           tone.detune.setValueAtTime(23,ctx.currentTime);
           tone.detune.linearRampToValueAtTime(0,ctx.currentTime+4.5);
           level.gain.value=.25;tone.connect(level).connect(out);tone.start();
           return out.stream;
         }
        }""")
        click("[data-home-tool=tuner]")
        wait(1)
        locate("#judgePanel", 92)
    elif key == "band":
        screen("band")
    elif key in ("share", "rhythm"):
        screen("solfege")
        click("#studyRhythm")
        click("#rhythmChooseNormal")
        if not el("#rhythmBpm").is_visible():
            click("#rhythmSettingsLabel")
        fill("#rhythmBpm", 108)
        click("#rhythmSettingsLabel")
        locate("#rhythmPad", 550)
    elif key in ("mix", "score", "basics"):
        screen("basics")
        if key != "basics":
            click(bas("all"))
        if key == "score":
            click(bas("pdf"))
            el('[data-b=pdfViewport][data-page="6"]').wait_for()
            click(bas("pdfPresent"))
            click("[data-b=scoreNavigation] summary")
            click(bas("pdfFit"))
            click("[data-b=scoreNavigation] summary")
            wait(0.9)
    wait(0.45)
    c = p.context.new_cdp_session(p)
    frames = []

    def receive(event):
        stamp = event["metadata"]["timestamp"]
        (folder / f"{len(frames):04}.jpg").write_bytes(base64.b64decode(event["data"]))
        frames.append(stamp)
        c.send("Page.screencastFrameAck", {"sessionId": event["sessionId"]})

    c.on("Page.screencastFrame", receive)
    c.send("Page.startScreencast", {"format": "jpeg", "quality": 94, "everyNthFrame": 1})
    start = p.evaluate("Date.now()") / 1000

    def at(sec):
        gap = start + sec - time.time()
        if gap > 0:
            wait(gap)

    at(0.45)
    if key == "chord":
        at(0.7)
        p.locator("button.note:visible").nth(14).click()
        at(2.9)
        click("[data-mode=major]")
        at(9.3)
        click("[data-tuning=just]")
        at(12.2)
    elif key == "tune":
        p.evaluate(
            """() => { window.readings=[]; const e=document.querySelector("#judgePitch"); new MutationObserver(()=>readings.push(e.textContent)).observe(e,{childList:true,subtree:true}) }"""
        )
        at(4.8)
        print("tuner", p.evaluate("readings"), flush=True)
    elif key == "band":
        label("木管楽器").click()
        at(1.7)
        p.get_by_role("button", name="フルート").first.click()
        at(5)
    elif key == "rhythm":
        click("#rhythmDemo")
        at(10)
    elif key == "share":
        label("課題を共有").click()
        at(1.3)
        label("共有URLを作る").click()
        at(2)
        p.keyboard.press("Escape")
        click("#rhythmNormalProjection")
        at(3.8)
    elif key == "mix":
        click(bas("play"))
        at(5.25)
        f = el(bas("volume"))
        box = f.bounding_box()
        print("fader", box, flush=True)
        x = box["x"] + box["width"] / 2
        p.mouse.move(x, box["y"] + box["height"] * 0.36)
        p.mouse.down()
        for i in range(32):
            p.mouse.move(x, box["y"] + box["height"] * (0.36 + 0.44 * (0.5 - 0.5 * np.cos(i * np.pi / 31))))
            wait(0.028)
        p.mouse.up()
        at(11.4)
    elif key == "score":
        click(bas("pdfPlay"))
        at(10.5)
    elif key == "basics":
        click(bas("select"))
        at(3)
    wait(0.15)
    c.send("Page.stopScreencast")
    duration = time.time() - start
    events = [[round(t / 1000 - start, 4), x, y] for t, x, y in p.evaluate("touches") if t / 1000 >= start]
    meta = {
        "start": start,
        "duration": duration,
        "times": [round(t - start, 5) for t in frames],
        "touch": events,
    }
    (folder / "meta.json").write_text(json.dumps(meta))
    audio = np.zeros(int(duration * 48000))
    for take in p.evaluate("takes.map(t=>({...t,frames:t.frames.slice()}))"):
        if not take["frames"]:
            continue
        samples = np.frombuffer(b"".join(map(base64.b64decode, take["frames"])), dtype="<i2") / 32768.0
        from scipy.signal import resample_poly

        samples = resample_poly(samples, 48000, take["rate"])
        offset = round((np.median(take["marks"]) / 1000 - start) * 48000)
        i = max(0, offset)
        j = max(0, -offset)
        n = min(len(samples) - j, len(audio) - i)
        if n > 0:
            audio[i : i + n] += samples[j : j + n]
    sf.write(folder / "output.wav", audio, 48000)
    print(
        key,
        len(frames),
        meta["times"][:1],
        round(duration, 2),
        events,
        round(float(abs(audio).max()), 3),
        flush=True,
    )
    p.close()


if __name__ == "__main__":
    with sync_playwright() as w:
        b = w.chromium.launch(
            executable_path=os.getenv("CHROMIUM", "/usr/bin/chromium"),
            args=[
                "--use-fake-device-for-media-stream",
                "--use-fake-ui-for-media-stream",
                "--autoplay-policy=no-user-gesture-required",
            ],
        )
        failed = []
        for k in sys.argv[1:] or "chord tune band rhythm share basics mix score".split():
            try:
                capture(b, k)
            except Exception:
                failed.append(k)
                print("FAILED", k, flush=True)
                traceback.print_exc()
                for ctx in b.contexts:
                    for page in ctx.pages:
                        page.screenshot(path=D / f"fail-{k}.png", timeout=4000)
                    ctx.close()
        b.close()
        if failed:
            raise SystemExit("Retake required: " + ", ".join(failed))
