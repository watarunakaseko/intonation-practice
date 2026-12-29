"""Exercise home → LAB and actual capture worklet with a synthetic microphone."""
import os
from playwright.sync_api import sync_playwright

url = os.getenv('UT_TEST_URL','http://127.0.0.1:8765/')
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':375,'height':812},has_touch=True,is_mobile=True)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_default_timeout(5000)
    page.add_init_script("""navigator.mediaDevices.getUserMedia=async ()=>{
      const ctx=new AudioContext(),osc=ctx.createOscillator(),mic=ctx.createMediaStreamDestination();
      osc.frequency.value=442;osc.connect(mic);osc.start();await ctx.resume();window.fixture=ctx;return mic.stream
    }""")
    page.goto(url)
    page.locator('#utSplash').tap() if page.locator('#utSplash').is_visible() else None
    page.locator('a[href="./lab/"]').tap()
    page.locator('#phrase').tap()
    page.wait_for_selector('#editor .pe-pad')
    def tap(label,host='body'):
        page.locator(host).get_by_text(label,exact=True).first.tap()
    def fits():
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),page.url
    def capture():
        tap('2　録音')
        tap('▷ お手本')
        tap('再生停止')
        tap('● 録音開始')
        page.wait_for_selector('text=■ 録音停止')
        page.wait_for_timeout(1050)
        tap('■ 録音停止')
        page.wait_for_selector('#takeButtons')
        page.evaluate('fixture.close()')
        fits()
    fits()
    pad=page.locator('.pe-surface button[aria-label="A4"]')
    pad.tap()
    pad.tap()
    assert page.locator('#editor .pe-strip button').count()==2
    tap('フレーズの保存・呼び出し')
    page.fill('#title','反復試験')
    tap('端末に保存')
    page.once('dialog',lambda d:d.accept('コピー'))
    tap('複製')
    assert page.locator('#list option').count()==2
    page.once('dialog',lambda d:d.accept())
    tap('開く')
    capture()
    assert '判定不能' in page.inner_text('#review'), page.inner_text('#review')
    page.select_option('#review select',index=1)
    tap('区間・対応を修正')
    page.locator('#review details select').select_option('0')
    tap('変更を反映')
    tap('再発音で分割')
    assert '一致' in page.inner_text('#review')
    tap('区間再生')
    tap('停止')
    page.select_option('#review select',index=1)
    tap('区間・対応を修正')
    tap('次と統合')
    tap('1　登録')
    tap('戻す') if not page.get_by_text('戻す',exact=True).is_disabled() else None
    if page.locator('#editor .pe-strip button').count()==2:
        page.locator('#editor .pe-strip button').last.tap()
        tap('削除','#editor')
    tap('3　分析')
    page.once('dialog',lambda d:d.accept())
    tap('再照合する')
    page.wait_for_selector('#takeButtons')
    assert '一致' in page.inner_text('#review'),page.inner_text('#review')
    tap('1　登録')
    page.locator('#editor .pe-strip button').first.tap()
    tap('持続音の途中で目標を変更')
    tap('純正律を適用','#editor details[open]')
    tap('3　分析')
    assert '分析 2 区間' in page.inner_text('#review')
    tap('平均律')
    tap('設定音律')
    capture()
    assert '録音1 → 録音2' in page.inner_text('#review')
    tap('1　登録')
    tap('2　録音')
    page.select_option('#mode',index=1)
    page.fill('#count','1')
    page.check('#click')
    page.once('dialog',lambda d:d.accept())
    capture()
    assert not errors,errors
    assert page.evaluate("!localStorage.getItem('ultra-lab.phrase.v1').includes('samples')")
    page.goto(url+'lab/?view=phrase')
    page.wait_for_selector('#editor .pe-pad')
    assert page.locator('#list option').count()==2
    assert page.locator('[data-page=review]').is_disabled()
    print('PASS home, LAB, capture, manual edit, tuning, reanalysis, comparison, tempo, persistence, QR route')
    browser.close()
