"""Loopback-only Chromium diagnostic. All microphone input is synthesized here."""
import argparse
import json
import os
import runpy
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

here = Path(__file__).resolve().parent
mix = runpy.run_path(str(here / "test-phrase-mix.py"))
url = mix["url"]

# Use the original test microphone, with optional simulated dropouts. Do not
# instrument the deployed app or change the capture worklet or analysis code.
fixture = mix["FIXTURE"].replace("  osc.connect(out)", """
  const gate=ctx.createGain()
  osc.connect(gate).connect(out)
  if(window.dropout){
    const at=ctx.currentTime+.46
    gate.gain.setValueAtTime(0,at)
    gate.gain.setValueAtTime(1,at+window.dropout)
  }""")
inspect = """()=>{
  const {take,notes,view,rows,tones,reasons}=window.probe
  const {rate,samples,frames,segments,ambiguous}=take
  const quietRuns=[]
  let count=0
  for(let i=0;i<=samples.length;i++){
    if(i<samples.length&&Math.abs(samples[i])<.001)count++
    else{
      if(count>=rate*.001)quietRuns.push({start:(i-count)/rate,end:i/rate,samples:count})
      count=0
    }
  }
  // This fixture is a single pitch without ties. Record both attack tests
  // from analysis.mjs, independent of the matching and review decisions.
  const boundaries=segments.slice(1).map((s,i)=>{
    const left=segments[i]
    const before=frames.filter(f=>f.hz&&f.t>=left.start&&f.t<left.end)
    const after=frames.filter(f=>f.hz&&f.t>=s.start)
    const prev=before.at(-1),next=after[0],delta=next.t-prev.t
    const quiet=frames.filter(f=>f.t>prev.t&&f.t<next.t&&f.rms<.001).length
    const ratio=prev.rms/Math.min(before.at(-4)?.rms,after[3]?.rms)
    return {prev,next,delta,quiet,ratio,gap:delta>.065||(delta>.015&&quiet>0),
      valley:before.length>=5&&after.length>=4&&ratio<.24&&next.rms>prev.rms}
  })
  return {rate,length:samples.length,notes,selected:document.querySelector('#takeButtons [aria-pressed=true]').textContent,
    view,segments,ambiguous,rows,reasons,tones,boundaries,quietRuns,
    enabled:!document.querySelector('#transport .primary').disabled}
}"""
raw = """()=>{
  const {samples,frames}=window.probe.take
  const bytes=new Uint8Array(samples.buffer,samples.byteOffset,samples.byteLength)
  let s=''
  for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384))
  return {pcmFloat32:btoa(s),frames}
}"""


def check(browser, repeat, output):
    page = browser.new_page(viewport={"width":375,"height":812}, has_touch=True,
                            is_mobile=True, service_workers="block")
    page.set_default_timeout(12000)
    page.add_init_script(fixture)
    # Expose existing results in this test page only. No snapshots in the app.
    source = (here.parent / "lab/phrase/review.mjs").read_text()
    marker = "  const canMix="
    assert source.count(marker) == 1
    source = source.replace(marker, "  window.probe={take,notes,view,rows,tones,reasons}\n" + marker)
    page.route("**/lab/phrase/review.mjs", lambda route: route.fulfill(
        status=200, body=source, content_type="text/javascript"))
    page.goto(url)
    if page.locator("#utSplash").is_visible():
        page.locator("#utSplash").tap()
    page.locator('a[href="./lab/"]').tap()
    page.locator("#phrase").tap()
    pad = page.locator('.pe-surface button[aria-label="A4"]')
    pad.tap()
    pad.tap()

    def tap(label):
        page.get_by_text(label, exact=True).first.tap()

    for trial, drop in enumerate([0] * (repeat + 1) + [.03]):
        page.evaluate("t=>window.dropout=t", drop)
        tap("2　録音")
        if trial >= 2:
            page.once("dialog", lambda d: d.accept())
        tap("● 録音開始")
        page.wait_for_selector("text=■ 録音停止")
        page.wait_for_timeout(900 if trial else 1250)
        tap("■ 録音停止")
        page.wait_for_selector("#takeButtons")
        page.evaluate("mic.close()")
        data = page.evaluate(inspect)
        data["injectedGap"] = drop
        if output:
            target = output / f"synthetic-{trial:03}.json"
            target.write_text(json.dumps({**data, **page.evaluate(raw)}, ensure_ascii=False))
        print(trial, data["selected"], data["rate"], drop, data["quietRuns"],
              data["boundaries"], data["reasons"], data["tones"], flush=True)
        assert [n["midi"] for n in data["notes"]] == [69,69]
        assert data["selected"] == ("録音 2" if trial else "録音 1")
        assert data["view"]["take"] == min(1, trial)
        assert all(not s.get("manual") and not s.get("splitByUser") for s in data["segments"])
        assert not data["enabled"] and not data["tones"]
        if not trial:
            page.select_option("#review select", index=1)
            tap("区間・対応を修正")
            page.get_by_label("分割 秒").fill("0.5")
            tap("再発音で分割")
            tap("全体に戻る")
            assert page.get_by_role("button", name="録音＋お手本", exact=True).is_enabled()
            tap("平均律")
            tap("1　登録")
        if drop:
            assert any(b["gap"] or b["valley"] for b in data["boundaries"])
            for i in range(len(data["segments"])):
                page.select_option("#review select", index=i+1)
                assert page.get_by_role("button", name="録音＋お手本", exact=True).is_disabled()
            if len(data["segments"]) == 2:
                for i in (1, 2):
                    page.select_option("#review select", index=i)
                    tap("区間・対応を修正")
                    tap("変更を反映")
                    assert page.get_by_role("button", name="録音＋お手本", exact=True).is_enabled()
                tap("全体に戻る")
                assert len(page.evaluate(inspect)["tones"]) == 2
    page.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--repeat", type=int, default=1, help="number of continuous second takes")
    parser.add_argument("--diagnose", action="store_true", help="write temporary synthetic float32 PCM and traces")
    args = parser.parse_args()
    assert args.repeat >= 1
    directory = Path(tempfile.mkdtemp(prefix="phrase-repeat-")) if args.diagnose else None
    if directory:
        print("Synthetic diagnostics", directory, flush=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM", "/usr/bin/chromium"), args=["--mute-audio"])
        check(browser, args.repeat, directory)
        browser.close()
