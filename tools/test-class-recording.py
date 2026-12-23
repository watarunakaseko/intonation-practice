"""Browser integration with fake microphones and simulated DataChannels.
Serve the site at localhost:3000, or set UT_TEST_URL. See test-class-links.mjs
for the separate WebRTC loopback fixture. No test code is loaded by the app.
"""
import asyncio
import base64
import runpy
import secrets
from io import BytesIO
import zxingcpp
from PIL import Image
import os
from pathlib import Path
from playwright.async_api import async_playwright, expect

URL = os.getenv('UT_TEST_URL', 'http://127.0.0.1:3000/')
HERE = Path(__file__).resolve().parent


async def run():
    async with async_playwright() as w:
        browser = await w.chromium.launch(
            executable_path=os.getenv('CHROMIUM') or None,
            args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
                  '--disable-background-timer-throttling', '--disable-renderer-backgrounding'])
        context = await browser.new_context(service_workers='block')
        # Generate an ephemeral verifier for this test only. Never use a release
        # password in CI, its environment, test sources, storage or traces.
        access = runpy.run_path(str(HERE / 'set-teacher-password.py'))
        key = 'Aa' + secrets.token_urlsafe(20)

        async def fixture(route):
            response = await route.fetch()
            body = access['with_verifier'](await response.text(), key)
            await route.fulfill(response=response, body=body)

        native = os.getenv('UT_CLASS_NATIVE') == '1'
        if not native:
            await context.add_init_script(path=HERE / 'class-test-transport.js')
        errors = []
        pages = []

        async def page(url, width):
            t = await browser.new_page(service_workers='block') if native else await context.new_page()
            await t.route('**/learning/teacher-access.mjs*', fixture)
            await t.set_viewport_size(dict(width=width, height=844))
            pages.append(t)
            t.on('pageerror', lambda e: errors.append(str(e)))
            t.on('dialog', lambda d: asyncio.create_task(d.accept()))
            t.set_default_timeout(12000)
            await t.goto(url, wait_until='domcontentloaded')
            await t.evaluate("document.getElementById('utSplash')?.click()")
            if '#classroom=' in url and not url.endswith('=teacher'):
                await expect(t.locator('#welcome')).to_be_visible()
                assert not await t.locator('#teacherAccess').count()
            return t

        def el(t, key):
            return t.locator('#classroom #' + key)

        async def click(t, key):
            await el(t, key).click()

        async def text(t, key, expected):
            await expect(el(t, key)).to_contain_text(expected, timeout=12000)

        async def exchange(src, dest):
            value = await el(src, 'out').input_value()
            assert value.startswith('UTR1.')
            qr = el(src, 'qr canvas')
            await expect(qr).to_be_visible()
            data = (await qr.evaluate('canvas=>canvas.toDataURL()')).split(',')[1]
            assert zxingcpp.read_barcode(Image.open(BytesIO(base64.b64decode(data)))).text == value
            if not await el(dest, 'in').is_visible():
                await click(dest, 'incoming summary')
            await el(dest, 'in').fill(value)
            await click(dest, 'accept')

        async def verify_end():
            await click(h, 'leave')
            await h.click('#classTeacher')
            await expect(h.locator('#teacherPassword')).to_have_value('')
            assert not await h.locator('#classroom').count()
            await h.keyboard.press('Escape')
            await expect(h.locator('#teacherAccess')).to_have_count(0)
            await h.click('[data-song-range=written]')
            await expect(h.locator('#songStarting')).to_be_visible()
            print('PASS end, re-entry, Escape and individual practice')

        async def connect(t, mode='join'):
            if not await el(h, 'pair').is_visible():
                await click(h, 'invite')
            await click(t, mode)
            await expect(el(t, 'out')).to_be_visible()
            await exchange(t, h)
            await expect(el(h, 'nextPeer')).to_be_visible()
            await exchange(h, t)
            await expect(el(t, 'desk')).to_be_visible()

        async def pupil(v, g, width):
            t = await page(link, width)
            await connect(t)
            await el(t, 'myVoice').select_option(v)
            await el(t, 'myGroup').select_option(g)
            await click(t, 'mic')
            await text(t, 'instruction', '準備完了')
            await text(t, 'badge', g+'（'+('男声' if v == 'lower' else '女声')+'）')
            return t

        async def record(t):
            await click(h, 'start')
            await expect(el(t, 'elapsed.live')).to_be_visible(timeout=13000)
            await text(t, 'instruction', '録音中')
            await t.wait_for_timeout(450)
            await click(h, 'stop')

        try:
            h = await page(URL, 1160)
            await h.click('[data-screen="song"]')
            await h.click('#classTeacher')
            password = h.locator('#teacherPassword')
            await expect(password).to_have_attribute('type', 'password')
            await h.click('#teacherReveal')
            await expect(password).to_have_attribute('type', 'text')
            await h.click('#teacherReveal')
            await password.fill(key.swapcase())
            await password.press('Enter')
            await expect(h.locator('#teacherError')).to_contain_text('違います')
            assert not await h.locator('#classroom').count()
            await expect(password).to_have_value('')
            await password.fill(key)
            await h.click('#teacherBack')
            await expect(password).to_have_count(0)
            await h.click('#classTeacher')
            await expect(password).to_have_value('')
            await password.fill(key)
            await password.press('Enter')
            await expect(h.locator('#classroom #settings')).to_be_visible()
            # Navigate before Chrome has dispatched the dialog's native close event.
            await h.evaluate("""() => {
                document.querySelector('#classroom #leave').click();
                location.hash = 'classroom=teacher';
            }""")
            await expect(password).to_have_value('')
            assert not await h.locator('#classroom').count()
            await password.fill(key)
            await h.click('#teacherNext')
            print('PASS case, visibility, cancellation, Enter, fresh teacher URL')
            for field, value in [('grouping', 'manual'), ('hold', 'true'), ('record', 'true'),
                               ('screen', 'display'), ('start', 'both'), ('reference', 'true')]:
                await h.select_option('#settings [name='+field+']', value)
            await click(h, 'apply')
            link = await el(h, 'out').input_value()
            assert '#classroom=' in link
            await text(h, 'piece', '3/8')
            a = await pupil('lower', 'A', 375)
            await text(h, 'totals', '録音準備完了 1台')
            b = await pupil('written', 'B', 768)
            d = await page(link, 1280)
            await connect(d, 'project')
            await expect(el(d, 'hostPanel')).to_be_hidden()
            await expect(el(d, 'score img')).to_be_visible()
            await click(h, 'operate')
            await expect(el(a, 'myGroup')).to_be_disabled()
            await click(h, 'targets button:text-is("B")')
            await click(h, 'start')
            await text(b, 'elapsed', '音を聴こう')
            await click(h, 'cancel')
            await expect(el(b, 'elapsed')).to_be_hidden()
            await expect(el(b, 'history')).to_be_hidden()
            print('PASS QR canvases / code exchange / voices / lock / display / cue abort')
            await record(b)
            await text(b, 'instruction', '先生の指示')
            await text(h, 'nTakes', '1回成功')
            await expect(el(a, 'history')).to_be_hidden()
            await click(h, 'release')
            await text(b, 'instruction', '振り返りができます')
            await click(b, 'compare button:text-is("再生")')
            await click(h, 'mute')
            await expect(el(b, 'compare button:text-is("再生")')).to_be_disabled()
            await click(b, 'compare button:text-is("音程グラフ・詳細")')
            await expect(b.locator('#reviewTitleInfo')).to_contain_text('記譜音')
            await b.click('#reviewNotes button:first-child')
            await b.click('#reviewFull')
            await b.click('#reviewClose')
            await expect(b.locator('#songReviewDialog')).to_be_hidden()
            await click(h, 'unmute')
            async with b.expect_download() as download:
                await click(b, 'compare button:text-is("WAV保存")')
            assert (await (await download.value).path()).read_bytes()[:4] == b'RIFF'
            print('PASS B-only, teacher capture, manual release, mute, graph, note, WAV')
            await click(h, 'edit')
            for field, value in [('rounds', '0'), ('start', 'none'), ('reference', 'false'), ('hold', 'false')]:
                await h.select_option('#settings [name='+field+']', value)
            await click(h, 'apply')
            await click(h, 'operate')
            await click(h, 'targets button:text-is("A")')
            await text(h, 'start', '2 / 2')
            await click(h, 'start')
            await text(a, 'instruction', '録音中')
            c = await pupil('lower', 'C', 430)
            await expect(el(c, 'elapsed')).to_be_hidden()
            await click(h, 'stop')
            await text(b, 'nTakes', '2回成功')
            await text(a, 'nTakes', '1回成功')
            await expect(el(c, 'history')).to_be_hidden()
            await record(b)
            await text(b, 'nTakes', '3回成功')
            await expect(el(b, 'compare select').first).to_have_value('2')
            await el(b, 'compare select').first.select_option('1')
            await expect(el(b, 'compare select').last).to_have_value('3')
            await el(a, 'compare button:text-is("音程グラフ・詳細")').first.click()
            await expect(a.locator('#reviewTitleInfo')).to_contain_text('1オクターブ下')
            await a.click('#reviewClose')
            print('PASS A+B, late C excluded, repeated recording, arbitrary pair, lower register')
            await click(h, 'targets button:text-is("全体")')
            await click(h, 'start')
            await text(c, 'instruction', '録音中')
            await click(a, 'pause')
            await text(a, 'instruction', '一時停止')
            if native:
                await click(h, 'cancel')
                await text(b, 'nTakes', '3回成功')
                await click(h, 'leave')
                await text(b, 'notice', '授業が終了')
                await verify_end()
                assert not errors, errors
                print('PASS native Chrome DataChannels, 3 students + projection, synthetic inputs')
                return
            await c.evaluate("window.dropClassMessages=true")
            await text(c, 'notice', '止めました')
            await text(b, 'instruction', '録音中')
            await click(h, 'cancel')
            await text(b, 'nTakes', '3回成功')
            await b.evaluate('window.lastClassConnection.close()')
            await text(b, 'notice', '再接続')
            await connect(b, 'retry')
            await text(b, 'nTakes', '3回成功')
            if await el(b, 'pause').is_visible():
                await click(b, 'pause')
            await b.evaluate("""() => { window.savedMic=navigator.mediaDevices.getUserMedia;
              navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('denied','NotAllowedError')} }""")
            await click(b, 'mic')
            await text(b, 'notice', '拒否')
            await b.evaluate('() => {navigator.mediaDevices.getUserMedia=window.savedMic}')
            await el(b, 'myGroup').select_option('B')
            await click(b, 'mic')
            await text(h, 'totals', '録音準備完了 1台')
            await click(h, 'leave')
            await text(b, 'notice', '授業が終了')
            await text(b, 'nTakes', '3回成功')
            for t in pages:
                assert await t.eval_on_selector('#classroom', 'd=>d.scrollWidth<=d.clientWidth+1')
            await verify_end()
            assert not errors, errors
            print('PASS local stop, simulated loss, reconnect, denial and retry, class end, responsive layouts')
        finally:
            if not os.getenv('UT_CLASS_SCREEN'):
                for t in pages:
                    if not t.is_closed():
                        print('Status:', await t.locator('#classroom #notice, #classroom #totals, #classroom #cameraStatus').all_text_contents())
            if errors:
                print(errors[:5])
            for i, t in enumerate(pages):
                if os.getenv('UT_CLASS_SCREEN'):
                    await t.screenshot(path=os.getenv('UT_CLASS_SCREEN')+'/'+str(i)+'.png')
            await browser.close()


if __name__ == '__main__':
    asyncio.run(run())
