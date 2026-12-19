"""Capture source states in an isolated copy of the real application.

Only expose functions for inspection and sampling. No edits to the site files.
"""

from common import D, ROOT, FPS, PHRASE
from capture import monitor
from playwright.sync_api import sync_playwright
import numpy as np
import json, base64, os, sys
import soundfile as sf
from scipy.signal import resample_poly

P = D / "perform"
P.mkdir(exist_ok=True)
S = 48000
melody = [70 + 2 * k for k in PHRASE]
url = "http://127.0.0.1:3000/"


def instrument(page):
    # The private functions are exported only in this local browser context.
    hook = """window.film={metroPaintBeat,metroSetMix,metroPaintTransport,scaleSelect,freeCursor,
    take:()=>freeTakes.get(freeShown), show:()=>freeShown, stop:staffStop};"""

    def expose(route):
        html = (ROOT / "index.html").read_text()
        marker = "function metroPaintBeat(position){"
        assert html.count(marker) == 1
        route.fulfill(content_type="text/html; charset=utf-8", body=html.replace(marker, hook + marker))

    page.route(url, expose)
    page.set_default_timeout(15000)
    page.add_init_script(monitor)
    page.goto(url)
    if page.locator("#utSplash").is_visible():
        page.click("#utSplash")
    page.locator("#utSplash").wait_for(state="hidden")
    page.evaluate("document.fonts.ready")


def crop(page, selector, name):
    clip = page.locator(selector).first.bounding_box()
    page.screenshot(path=P / (name + ".png"), clip=clip)
    return clip


def metro(p):
    p.click("[data-home-tool=metro]")
    p.fill("#metroBpm", "100")
    p.press("#metroBpm", "Tab")
    p.click("#metroPendulum")
    # Freeze the UI on the same grid used by metroAnimate without running setInterval.
    p.evaluate("film.metroPaintTransport(true)")
    for i in range(4):
        p.evaluate("i=>film.metroPaintBeat({beat:i,meter:4,quarter:i})", i)
        crop(p, ".metro-beat-line", "beat%d" % i)
    for i in range(25):
        p.locator("#metroMix1").evaluate(
            """(e,n)=>{e.value=n;e.dispatchEvent(new Event('input',{bubbles:true}))}""",
            round(58 * (1 - np.cos(np.pi * i / 24)) / 2),
        )
        crop(p, ".metro-mixer", "fader%02d" % i)
    print("mix", p.locator("#metroMixVal1").inner_text(), flush=True)
    frames = p.evaluate(
        """fps=>{
       const steps=fps*60/100, clock=new UTMetronome.Timeline(0,100,4),frames=[];
       const svg=document.querySelector('#metroStage svg');
       for(let i=0;i<steps*4;i++){
         const eighth=i>=steps*2?58:0;
         film.metroSetMix(1,eighth);
         const pos=clock.read(i/fps);
         film.metroPaintBeat(pos);
         const copy=svg.cloneNode(true);
         copy.setAttribute('xmlns','http://www.w3.org/2000/svg');
         frames.push({svg:copy.outerHTML,angle:UTMetronome.angle(pos.quarter),beat:pos.beat,quarter:pos.quarter});
       }
       return frames
    }""",
        FPS,
    )
    (P / "arms.json").write_text(json.dumps(frames))
    # OfflineAudioContext renders the actual pulse plans, PCM generator, gain and output mixer.
    result = p.evaluate(
        """async fps=>{
      const samples=48000,ctx=new OfflineAudioContext(1,Math.round(9.6*samples),samples),
        plan=new UTMetronome.Timeline(0,100,4),events=[];
      for(let tick=0;tick<16*12;tick++){
        const when=plan.timeAt(tick), i=Math.min(24,Math.max(0,Math.floor((when-3.6)*20+.0001))),
         pulse=UTMetronome.pulse(tick,[80,Math.round(58*(1-Math.cos(Math.PI*i/24))/2),0,0],4);
        if(!pulse)continue;
        UTAudio.scheduleClick(ctx,when,{role:pulse.role,pulse,duration:.05*pulse.next*.82});
        events.push([when,pulse.role,pulse.gain,plan.read(when).beat]);
      }
      const rendered=await ctx.startRendering(),pcm=rendered.getChannelData(0);
      return {events,blocks:events.map(([t])=>Array.from(pcm.slice(Math.round(t*samples),Math.round(t*samples)+1600)))}
    }""",
        FPS,
    )
    audio = np.zeros(round(S * 9.6))
    for event, chunk in zip(result["events"], result["blocks"]):
        a = round(event[0] * S)
        audio[a : a + len(chunk)] = chunk
    assert abs(audio).max() > 0.1
    sf.write(P / "pulse.wav", audio, S, subtype="PCM_24")
    (P / "ticks.json").write_text(json.dumps(result["events"]))
    print("ticks", len(result["events"]), max(audio), flush=True)


def sound(p, action, name, duration):
    initial = p.evaluate("takes.map(t=>t.frames.length)")
    action()
    p.wait_for_timeout(round(duration * 1000) + 260)
    blocks = p.evaluate("n=>takes.map((t,i)=>[t.rate,t.frames.slice(n[i]||0)])", initial)
    tracks = []
    for rate, frames in blocks:
        if frames:
            data = np.frombuffer(b"".join(map(base64.b64decode, frames)), dtype="<i2") / 32768.0
            tracks.append(resample_poly(data, S, rate))
    y = max(tracks, key=lambda x: np.max(abs(x)))
    begin = np.argmax(abs(y) > 0.001)
    y = y[begin : begin + round(duration * S)]
    assert np.max(abs(y)) > 0.005 and len(y) > duration * S * 0.96, (name, len(y), np.max(abs(y)))
    sf.write(P / (name + ".wav"), y, S, subtype="PCM_24")


def notes(p):
    p.click("[data-screen=staff]")
    p.click("#staffScaleMode")
    p.locator("#scaleScore").scroll_into_view_if_needed()
    crop(p, "#scaleScore", "staff")
    for i in range(3):
        sound(p, lambda: p.locator(f'#scaleScore [data-scale-index="{i}"]').click(), f"note{i}", 1.68)
        crop(p, "#scaleScore", f"staff{i}")
        p.evaluate("film.stop()")
        p.wait_for_timeout(350)
    p.click("#homeToggle")
    p.click("[data-screen=keyboard]")
    p.click("#keyboardCenter")
    for i, n in enumerate(["B4", "C5", "D5"]):
        loc = p.locator('[aria-label^="実音 ' + n + '"]').first
        print(n, loc.bounding_box(), flush=True)
        sound(p, loc.click, "piano%d" % i, 1.55)
        crop(p, "#keyboardScroll", f"key{i}")
        loc.click()
        p.wait_for_timeout(500)
    crop(p, "#keyboardScroll", "keys")


def play(second):
    # Original instrumental test phrase. No recording or correction of pupils.
    rng = np.random.default_rng(731)
    u = np.arange(round(3.8 * S)) / S
    cents = np.zeros_like(u)
    level = np.zeros_like(u)
    for i, m in enumerate(melody):
        start = 0.6 * i
        length = 0.6 if i != 4 else 1.17
        idx = (u >= start) & (u < start + length)
        t = u[idx] - start
        detune = ([1, -4, 32, -3, -4], [1, 2, 3, 0, -1])[second][i]
        cents[idx] = 100 * (m - 69) + detune + 3.5 * np.sin(u[idx] * np.pi * 9.8) + 1.2 * np.sin(u[idx] * 8)
        silence = (0.005 if second else 0.071) if i < 4 else 0.004
        att = 0.04 if second else 0.018
        rel = 0.22 if i == 4 else 0.04
        level[idx] = np.clip(t / att, 0, 1) * np.clip((length - silence - t) / rel, 0, 1)
    freq = 442 * 2 ** (cents / 1200)
    phase = np.cumsum(2 * np.pi * freq / S)
    dynamic = 0.72 + 0.3 * np.sin(np.pi * u / 3.6) if second else 0.85
    y = (
        np.sin(phase)
        + 0.255 * np.sin(2 * phase + 0.38)
        + 0.108 * np.sin(3 * phase)
        + 0.048 * np.sin(4 * phase + 0.3)
        + 0.019 * np.sin(5 * phase)
        + 0.005 * rng.normal(size=len(u))
    )
    return y * dynamic * level * 0.27


def take(p, n):
    sf.write(P / f"demo{n}.wav", play(n), S, subtype="PCM_16")
    p.click("[data-screen=tone]")
    p.click("[data-tuning=equal]")
    # Real capture and pitch analysis via a synthetic mic stream with no acoustic path.
    p.evaluate(
        """async b64=>{
      const ctx=new AudioContext({sampleRate:48000});
      await ctx.resume();
      const src=ctx.createBufferSource(),stream=ctx.createMediaStreamDestination();
      src.buffer=await ctx.decodeAudioData(Uint8Array.from(atob(b64),c=>c.charCodeAt(0)).buffer);
      src.connect(stream);
      navigator.mediaDevices.getUserMedia=async()=>{src.start(ctx.currentTime+.39);return stream.stream};
    }""",
        base64.b64encode((P / f"demo{n}.wav").read_bytes()).decode(),
    )
    p.click("#freeStart")
    p.locator("#freePause").wait_for()
    p.wait_for_timeout(1450)
    crop(p, "#freeBox", "record%d" % n)
    p.wait_for_timeout(2630)
    p.click("#freeStart")
    p.locator("#freeReview[open]").wait_for()
    p.wait_for_timeout(300)
    p.locator("#freeGraph").scroll_into_view_if_needed()
    info = p.evaluate("""async()=>{
     const a=film.take(),pcm=new Uint8Array(await a.blob.arrayBuffer());
     let s='';for(let i=0;i<pcm.length;i+=8192)s+=String.fromCharCode(...pcm.slice(i,i+8192));
     const cursor=t=>{film.freeCursor(t);return document.querySelector('#freeGraph [data-play-cursor]').getAttribute('x1')};
     return {wave:btoa(s),duration:a.duration,frames:a.frames.map(f=>[f.t,f.hz,f.c]),cursor:[+cursor(0),+cursor(1)]};
    }""")
    (P / f"take{n}.wav").write_bytes(base64.b64decode(info.pop("wave")))
    pcm, r = sf.read(P / f"take{n}.wav")
    start = float(np.argmax(abs(pcm) > 0.01) / r)
    info["start"] = start
    assert start > 0 and len(info["frames"]) > 30
    (P / f"take{n}.json").write_text(json.dumps(info))
    p.evaluate("document.querySelector('#freeGraph [data-play-cursor]').remove()")
    crop(p, "#freeGraph", f"graph{n}")
    crop(p, "#freeReview", f"review{n}")
    p.click("#freeReview .learning-save")
    p.wait_for_timeout(250)
    p.screenshot(path=P / f"export{n}.jpg")
    print("actual", n, start, len(info["frames"]), info["cursor"], flush=True)


if __name__ == "__main__":
    with sync_playwright() as w:
        b = w.chromium.launch(
            executable_path=os.environ.get("CHROMIUM", "/usr/bin/chromium"),
            args=["--autoplay-policy=no-user-gesture-required"],
        )
        for key in sys.argv[1:] or ["take0", "take1", "notes", "metro"]:
            print(key, flush=True)
            p = b.new_page(
                viewport={"width": 1366, "height": 950},
                device_scale_factor=2,
                service_workers="block",
                locale="ja-JP",
            )
            p.on("dialog", lambda d: (print(d.message, flush=True), d.dismiss()))
            try:
                instrument(p)
                if key.startswith("take"):
                    take(p, int(key[-1]))
                elif key == "notes":
                    notes(p)
                elif key == "metro":
                    metro(p)
            except Exception:
                p.screenshot(path=D / f"error-{key}.jpg")
                raise
            p.close()
        b.close()
