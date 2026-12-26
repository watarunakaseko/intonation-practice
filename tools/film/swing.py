"""Capture one 4/4 bar of the running metronome at browser frame times."""

from practice import D, sync_playwright, json

with sync_playwright() as w:
    b = w.chromium.launch(executable_path="/usr/bin/chromium", args=["--mute-audio"])
    p = b.new_page(viewport={"width": 500, "height": 920}, device_scale_factor=2)
    p.goto("http://127.0.0.1:3103/")
    if p.locator("#utSplash").is_visible():
        p.click("#utSplash")
    p.click("[data-home-tool=metro]")
    p.fill("#metroBpm", "100")
    p.press("#metroBpm", "Tab")
    p.click("#metroPendulum")
    p.evaluate("""()=>{
        window.shots=[];
        let start;
        function snap(t){
            let beat=metroBeatNumber.textContent;
            if(beat==='1'&&!start)start=t;
            if(start){
                if(t-start>2000&&beat==='1'){window.done=true;return}
                shots.push([(t-start)/1000,metroStage.innerHTML])
            }
            requestAnimationFrame(snap)
        }
        requestAnimationFrame(snap)
    }""")
    p.click("#metroToggle")
    p.wait_for_function("window.done", timeout=6000)
    p.click("#metroToggle")
    times = p.evaluate("shots.map(s=>s[0])")
    (D / "swing.json").write_text(json.dumps(times))
    rect = p.locator("#metroStage").bounding_box()
    for i in range(len(times)):
        p.evaluate("i=>{metroStage.innerHTML=shots[i][1]}", i)
        p.screenshot(path=D / f"swing{i}.png", clip=rect)
    b.close()
