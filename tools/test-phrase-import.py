"""Local fixtures only. No music, camera, microphone or score files are downloaded."""
import io
import os
import time
import zipfile
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

URL=os.getenv('UT_TEST_URL','http://127.0.0.1:8765/')
LEVELS=[0,2,4,3,5,6,8,6,4,4,2,1,-2,0,3,2]
EXPECTED=['CDEFGAB'[(30+i)%7]+str((30+i)//7) for i in LEVELS]

def note(name,voice=1,extra='',alt='',kind='quarter',beats=6,dot='',ties='',notations=''):
    sound=f'<pitch><step>{name[0]}</step>{alt}<octave>{name[1]}</octave></pitch>' if name else '<rest/>'
    return f'<note>{extra}{sound}<duration>{beats}</duration>{ties}<voice>{voice}</voice><type>{kind}</type>{dot}{notations}</note>'

def score(data,attrs='',second='',title='Test'):
    other='<score-part id="P2"><part-name>Second</part-name></score-part>' if second else ''
    part=f'<part id="P2">{second}</part>' if second else ''
    return f'''<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>{title}</part-name></score-part>{other}</part-list>
<part id="P1"><measure number="1"><attributes><divisions>6</divisions>{attrs}</attributes>{data}</measure></part>{part}</score-partwise>'''

def attrs(key=0,clef='G',shift=''):
    return f'<key><fifths>{key}</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>{clef}</sign><line>{2 if clef=="G" else 4}</line></clef>{shift}'

def mxl(xml,path='part.musicxml',extra='',method=zipfile.ZIP_DEFLATED):
    buf=io.BytesIO()
    with zipfile.ZipFile(buf,'w',method) as z:
        z.writestr('mimetype','application/vnd.recordare.musicxml',compress_type=zipfile.ZIP_STORED)
        z.writestr('META-INF/container.xml',f'<container><rootfiles><rootfile full-path="{path}" media-type="application/vnd.recordare.musicxml+xml"/>{extra}</rootfiles></container>')
        z.writestr(path,xml)
    return buf.getvalue()

def picture(top=90,levels=LEVELS):
    s=15
    def line(x,y,a,b,width=1.7):
        return f'<path d="M{x},{y} L{a},{b}" stroke="black" stroke-width="{width}"/>'
    out=''.join(line(15,top+i*s,1185,top+i*s) for i in range(5))
    for j,level in enumerate(levels):
        x=70+j*70
        y=top+(8-level)*s/2
        side=1 if level<4 else -1
        for k in range(-2,level-1,-2) if level<0 else range(10,level+1,2):
            out+=line(x-15,top+(8-k)*s/2,x+15,top+(8-k)*s/2)
        out+=f'<ellipse cx="{x}" cy="{y}" rx="9.6" ry="7" transform="rotate(-19 {x} {y})"/>'
        out+=line(x+side*8.5,y,x+side*8.5,y-side*52,2)
        if j%4==3:
            out+=line(x+35,top,x+35,top+s*4,2)
    return out

def fixtures(browser):
    page=browser.new_page(viewport={'width':1200,'height':480})
    def html(content,height=240,fx='',extra=''):
        return f'''<div style="background:white;overflow:hidden;width:1200px;height:{height}px;position:relative">
        <svg viewBox="0 0 1200 {height}" width="1200" height="{height}"><g transform="{fx}">{content}</g></svg>{extra}</div>'''
    def get(source,kind='png'):
        page.set_content('<style>body{margin:0}</style>'+source)
        return page.locator('div').first.screenshot(type=kind)
    a=picture()
    cases={'front.png':get(html(a)),'tilt.jpg':get(html(a,fx='rotate(2.2 600 120)'),'jpeg'),
           'shadow.jpg':get(html(a,extra='<div style="position:absolute;inset:0;background:linear-gradient(80deg,#0002,#0009,#0000)"></div>'),'jpeg'),
           'light.png':get(html(a,extra='<div style="position:absolute;inset:0;background:#fff6"></div>')),
           'curve.png':get(html(''.join(f'<g transform="translate(0 {i*i/52000})" clip-path="url(#c{i})">{a}</g><clipPath id="c{i}"><rect x="{i}" width="30" height="240"/></clipPath>' for i in range(0,1200,30)))),
           'paper.png':get(html(a,extra='<div style="position:absolute;inset:0;border:20px solid #7c604c"></div>')),
           'low.png':get(html(a).replace('1200px;height:240px','360px;height:72px').replace('width="1200" height="240"','width="360" height="72"')),
           'two.png':get(html(a+picture(330,LEVELS[::-1]),480)),
           'blank.png':get(html(''))}
    page.set_content('<style>@page{size:1200px 480px;margin:0}body{margin:0}</style>'+html(a,480)+html(picture(90,LEVELS[::-1])+picture(330),480))
    cases['pages.pdf']=page.pdf(prefer_css_page_size=True)
    page.close()
    return cases

def records(xml):
    repeat='<barline location="right"><repeat direction="backward"/></barline>'
    return [
        score(note('C4'),attrs()).replace('<part-list>', '<!ENTITY bad "test"><part-list>'),
        '<!DOCTYPE score-partwise SYSTEM "file:///invalid"><score-partwise/>',
        score(note('C4')+'<link href="external"/>',attrs()),
        score(note('C4')+'<score-partwise/>',attrs()),
        score(note('C4')+'</measure><measure number="2"><attributes><key><fifths>4</fifths></key></attributes>'+note('C4'),attrs()),
        score(note('C4')+'</measure><measure number="2"><sound tempo="85"/>'+note('C4'),attrs()),
        score(note('C4')+repeat,attrs()),
        score(note('C4')+'<direction><direction-type><words>D.S. al Coda</words></direction-type></direction>',attrs()),
        score(note('C4')+'<sound fine="yes"/>',attrs()),
        score(note('C4')+'<barline><ending number="1" type="start"/></barline>',attrs()),
        score(note('C4')+note('E4',extra='<chord/>'),attrs()),
        score(note('C4',extra='<grace/>'),attrs()),
        score(note('C4',alt='<alter>0.5</alter>'),attrs()),
        score(note('C4',beats=3),attrs()),
        score(note('C4',beats=0),attrs()),xml[:-20]
    ]

def parser_matrix(page):
    alter=['flat-flat','flat','natural','sharp','double-sharp']
    cases=[]
    for sign in ['G','F']:
        for key in range(-7,8):
            data=''.join(note('F4',alt=f'<alter>{i}</alter>',dot=f'<accidental>{alter[i+2]}</accidental>') for i in range(-2,3))
            cases.append(score(data,attrs(key,sign)))
    shift='<transpose><diatonic>-1</diatonic><chromatic>-2</chromatic><octave-change>-1</octave-change></transpose>'
    triplet='<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>'
    start='<notations><slur type="start" number="1"/></notations>'
    end='<notations><slur type="stop" number="1"/></notations>'
    voice=note('F4',alt='<alter>1</alter>',ties='<tie type="start"/>')+'</measure><measure number="2">'+note('F4',alt='<alter>1</alter>',ties='<tie type="stop"/>',notations=start)
    voice+=note('A4',beats=9,dot='<dot/>',notations=end)+note(None,kind='eighth',beats=3)+3*note('E4',kind='eighth',beats=2,dot=triplet)
    voice+='<backup><duration>24</duration></backup>'+note('C4',voice=2,beats=24,kind='whole')
    complex_xml=score('<sound tempo="96"/>'+voice,attrs(1,'G',shift),'<measure number="1"><attributes><divisions>6</divisions></attributes>'+note('G4')+'</measure>')
    xml=score(note('C4'),attrs())
    return page.evaluate("""async ([cases,complex,bad])=>{
      const {readScore}=await import('./score-file.mjs'),{catalogue,importPart,itinerary}=await import('./musicxml.mjs')
      const {defaults,resolve}=await import('./editor.mjs')
      async function parts(s){return catalogue(await readScore(new File([s],'a.xml')))}
      function parse(part,seq,mode='concert',lane=0,chord=''){
        return importPart(defaults('bbClarinet'),part,part.lanes[lane],seq,mode,chord).state
      }
      for(const [i,x] of cases.entries()){
        const p=parse((await parts(x))[0],[1])
        if(p.key!==i%15-7||p.clef!==(i<15?'treble':'bass')||resolve(p).some((n,j)=>n.midi!==63+j||n.acc!==j-2||n.cents))throw Error('matrix '+i)
      }
      for(const [i,x] of bad.entries()){
        let stopped=false
        try{const [p]=await parts(x);parse(p,itinerary(p,1,p.measures.length,''))}
        catch{stopped=true}
        if(!stopped)throw Error('not rejected '+i)
      }
      const [first,second]=await parts(complex)
      const p=parse(first,[1,2],'xml'),n=resolve(p)
      if(p.shift!==-14||p.bpm!==96||!n[1].tie||n[1].midi!==52||n[1].concert!=='E3'||!n[2].slur||
        !n[2].dot||n[2].seconds!==.9375||!n[3].rest||n[4].count!==3||Math.abs(n[4].seconds-60/96/3)>.001||
        !resolve(parse(first,[2]))[0].written.includes('♯')||resolve(parse(first,[2],'instrument'))[0].midi!==64||
        resolve(parse(first,[2],'concert',1))[0].midi!==60||resolve(parse(second,[1]))[0].midi!==67)throw Error('context')
      const [r]=await parts(bad[6]),[c]=await parts(bad[10])
      if(parse(r,itinerary(r,1,1,'1,1')).notes.length!==2||resolve(parse(c,[1],'concert',0,'top'))[0].midi!==64)throw Error('order/chord')
      return [cases.length*5,bad.length]
    }""",[cases,complex_xml,records(xml)])

def payload(name,data):
    return {'name':name,'mimeType':{'pdf':'application/pdf','png':'image/png','jpg':'image/jpeg'}.get(name.split('.')[-1],'application/octet-stream'),'buffer':data}

def run(browser):
    files=fixtures(browser)
    context=browser.new_context(viewport={'width':375,'height':812},is_mobile=True,has_touch=True,service_workers='block')
    page=context.new_page()
    page.set_default_timeout(6000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.add_init_script("""navigator.mediaDevices.getUserMedia=async ()=>{
      const ctx=new AudioContext(),o=ctx.createOscillator(),mic=ctx.createMediaStreamDestination()
      o.frequency.value=442;o.connect(mic);o.start();await ctx.resume();window.fixture=ctx;return mic.stream
    }""")
    click=page.click
    def upload(name,data,button):
        with page.expect_file_chooser() as picker:click('#'+button+'Button')
        picker.value.set_files(payload(name,data))
    def wait_until(condition):
        deadline=time.monotonic()+8
        while not page.evaluate(condition):
            assert time.monotonic()<deadline,(condition,page.inner_text('#importStatus'))
            page.wait_for_timeout(25)
    def fit():
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth && (!importer.open||importer.scrollWidth<=importer.clientWidth)'),page.url
    def accept():
        assert page.is_disabled('#apply')
        page.check('#checked')
        click('#apply')
        page.wait_for_selector('#importer',state='hidden')
    def notes(host):
        return page.locator(host+' .pe-strip button span:first-child').evaluate_all("nodes=>nodes.map(el=>el.innerText.split(' ').at(-1))")
    def capture():
        click('[data-page=play]')
        click('#record')
        page.wait_for_selector('text=■ 録音停止')
        page.wait_for_timeout(1150)
        click('#record')
        page.wait_for_selector('#takeButtons')
        page.evaluate('fixture.close()')
        assert '一致' in page.inner_text('#review'),page.inner_text('#review')
    page.goto(URL)
    if page.locator('#utSplash').is_visible():click('#utSplash')
    click('a[href="./lab/"]')
    click('#phrase')
    page.wait_for_selector('#editor .pe-pad')
    assert not page.evaluate("performance.getEntriesByType('resource').some(e=>/import.mjs|musicxml.mjs|pdf.min.mjs|omr.mjs/.test(e.name))")
    fit()
    cdp=context.new_cdp_session(page)
    def heap():
        m=cdp.send('Runtime.getHeapUsage')
        return [round(m[k]/1048576,2) for k in ['usedSize','backingStorageSize']]
    print('heap MiB (JS, backing)',heap())
    requests=[]
    page.on('request',lambda r:requests.append((r.method,r.url)))
    print('Chromium',browser.version)
    t=time.monotonic()
    for name in EXPECTED:click(f'#editor .pe-surface [aria-label="{name}"]')
    assert notes('#editor')==EXPECTED
    print('manual ms',round(1000*(time.monotonic()-t)))
    page.once('dialog',lambda d:d.accept())
    page.get_by_text('全消去',exact=True).click()
    xml=score(''.join((f'</measure><measure number="{i//4+1}">' if i and i%4==0 else '')+note(n) for i,n in enumerate(EXPECTED)),attrs())
    for name,data in [('plain.musicxml',xml.encode()),('test.mxl',mxl(xml))]:
        t=time.monotonic()
        click('#xml')
        upload(name,data,'xml')
        page.select_option('#transposition','concert')
        click('#preview')
        page.wait_for_selector('#draft .pe-strip button')
        assert notes('#draft')==EXPECTED
        assert page.locator('#draft .pe-strip button').filter(has_text='4分').count()==16
        fit()
        page.once('dialog',lambda d:d.accept()) if notes('#editor') else None
        accept()
        assert notes('#editor')==EXPECTED
        print(name,'ms',round(1000*(time.monotonic()-t)),heap())
    for key in ['front.png','tilt.jpg','shadow.jpg','light.png','curve.png','paper.png','low.png','two.png','pages.pdf','blank.png']:
        t=time.monotonic()
        click('#scan')
        upload(key,files[key],'camera' if key=='tilt.jpg' else 'image')
        wait_until("!document.querySelector('#picture').hidden || /対応|確認してください/.test(document.querySelector('#importStatus').innerText)")
        assert page.is_visible('#picture'),page.inner_text('#importStatus')
        if key=='pages.pdf':
            assert page.locator('#page option').count()==2
            page.select_option('#page','2')
            wait_until("!document.querySelector('#rasterSetup').inert")
            page.select_option('#staff','1')
        if key=='two.png':
            assert page.locator('#staff option').count()==2
            page.select_option('#staff','1')
        if key=='blank.png':assert page.is_hidden('#preview')
        if key=='front.png':page.select_option('#value','4')
        actual=[]
        if page.is_visible('#preview'):
            click('#preview')
            page.wait_for_selector('#draft .pe-strip button')
            actual=notes('#draft')
            fit()
        want=EXPECTED[::-1] if key=='two.png' else EXPECTED
        print(key,'ms',round(1000*(time.monotonic()-t)),len(actual),sum(x==y for x,y in zip(want,actual)),actual,heap(),flush=True)
        if key in ['front.png','two.png','pages.pdf','tilt.jpg','light.png','paper.png','shadow.jpg']:assert actual==want
        if key=='low.png':assert actual==[]
        if key=='front.png':
            page.once('dialog',lambda d:d.accept())
            accept()
            print('front to commit ms',round(1000*(time.monotonic()-t)))
            assert notes('#editor')==EXPECTED
            assert page.locator('#editor .pe-strip button').filter(has_text='4分').count()==16
        else:click('#cancelImport')
        assert notes('#editor')==EXPECTED
    print('parser matrix, rejects',parser_matrix(page))
    # Explicit part, voice and order required. No implicit first voice.
    poly=score(note('E4')+'<backup><duration>6</duration></backup>'+note('A4',voice=2)+
               '<barline location="right"><repeat direction="backward"/></barline>',attrs(),
               '<measure number="1"><attributes><divisions>6</divisions></attributes>'+note('C4')+'</measure>')
    click('#xml')
    upload('voices.xml',poly.encode(),'xml')
    click('#preview')
    assert 'パート' in page.inner_text('#importStatus')
    page.select_option('#part','0')
    click('#preview')
    assert '声部' in page.inner_text('#importStatus')
    page.select_option('#voice','1')
    page.select_option('#transposition','concert')
    click('#preview')
    assert '演奏順' in page.inner_text('#importStatus') or '演奏する' in page.inner_text('#importStatus')
    page.fill('#order','1,1')
    click('#preview')
    assert notes('#draft')==['A4','A4']
    click('#cancelImport')
    # Scripted correction cost for the distorted staff (same 16 targets).
    t=time.monotonic()
    click('#scan')
    upload('curve.png',files['curve.png'],'image')
    click('#preview')
    guess=notes('#draft')
    before_edit=time.monotonic()
    fixes=0
    for i,(n,want) in enumerate(zip(guess,EXPECTED)):
        if n!=want:
            page.locator('#draft .pe-strip button').nth(i).click()
            page.locator('#draft').get_by_text('音を変更',exact=True).click()
            click(f'#draft .pe-surface [aria-label="{want}"]')
            fixes+=1
    assert notes('#draft')==EXPECTED
    page.once('dialog',lambda d:d.accept())
    accept()
    print('curve corrected',fixes,'edits and commit ms',round((time.monotonic()-before_edit)*1000),'total ms',round((time.monotonic()-t)*1000))
    # Controlled update/cancel/error paths with a real capture worklet.
    click('#xml')
    tied=score(note('A4',beats=12,kind='half',ties='<tie type="start"/>',notations='<notations><tied type="start"/></notations>')+
               note('A4',beats=12,kind='half',ties='<tie type="stop"/>',notations='<notations><tied type="stop"/></notations>'),attrs())
    upload('a.mxl',mxl(tied,method=zipfile.ZIP_STORED),'xml')
    page.select_option('#transposition','concert')
    click('#preview')
    assert 'タイ' in page.inner_text('#draft')
    page.check('#checked')
    click('#draft .pe-strip button')
    page.locator('#draft').get_by_text('削除',exact=True).click()
    assert not page.is_checked('#checked')
    for action,count in [('戻す',2),('やり直す',1),('戻す',2)]:
        page.locator('#draft').get_by_text(action,exact=True).click()
        assert len(notes('#draft'))==count
    page.once('dialog',lambda d:d.accept())
    accept()
    capture()
    review=page.inner_text('#review')
    assert '分析 2 区間' in review,review
    click('[data-page=edit]')
    click('#xml')
    malformed=bytearray(mxl(xml,method=zipfile.ZIP_STORED))
    malformed[malformed.index(b'<step>')+6]^=1
    broken=[mxl(xml,'../a.xml'),mxl(xml,'/a.xml'),mxl(xml,'x\\a.xml'),mxl(xml,extra='<rootfile full-path="another.xml"/>'),
            mxl(' '*900000),mxl(xml)[:-8],bytes(malformed),bytes(4*1024*1024+1)]
    for bad in broken:
        upload('bad.mxl',bad,'xml')
        wait_until("importStatus.textContent.length && !importStatus.textContent.includes('読み込んで')")
        assert page.is_hidden('#preview') and page.is_hidden('#proof')
    click('#cancelImport')
    click('#scan')
    upload('bad.jpg',bytes(128),'image')
    wait_until("importStatus.textContent.includes('JPEG')")
    upload('retry.png',files['front.png'],'image')
    click('#adjust summary')
    page.fill('#left','18')
    page.locator('#left').blur()
    wait_until("document.querySelector('#staff').innerText.includes('13音')")
    click('#preview')
    click('#larger')
    click('#draft .pe-strip button')
    page.keyboard.press('Escape')
    page.wait_for_selector('#importer',state='hidden')
    assert notes('#editor')==['A4','A4']
    click('[data-page=review]')
    assert page.inner_text('#review')==review
    click('[data-page=edit]')
    click('#editor .pe-strip button')
    page.locator('#editor').get_by_text('持続音の途中で目標を変更',exact=True).click()
    page.get_by_label('拍から指定').select_option(index=1)
    page.locator('#editor details[open]').get_by_text('純正律を適用',exact=True).click()
    click('[data-page=review]')
    assert '分析 3 区間' in page.inner_text('#review')
    click('[data-page=edit]')
    click('#scan')
    upload('retry.png',files['front.png'],'image')
    click('#preview')
    page.once('dialog',lambda d:d.accept())
    accept()
    click('#library summary')
    page.fill('#title','テスト')
    click('#save')
    data=page.evaluate("localStorage.getItem('ultra-lab.phrase.v1')")
    assert all(term not in data for term in ['source','samples','retry.png','base64','xml'])
    click('[data-page=review]')
    assert '再照合' in page.inner_text('#review')
    page.once('dialog',lambda d:d.accept())
    page.get_by_text('再照合する',exact=True).click()
    page.wait_for_selector('#takeButtons')
    click('[data-page=edit]')
    # Already loaded JS, no promise of cold offline startup.
    context.set_offline(True)
    for key in ['a.mxl','front.png']:
        pic=key.endswith('.png')
        click('#scan' if pic else '#xml')
        upload(key,files[key] if pic else mxl(tied),'image' if pic else 'xml')
        if not pic:page.select_option('#transposition','concert')
        click('#preview')
        assert notes('#draft')==(EXPECTED if pic else ['A4','A4'])
        click('#cancelImport')
    context.set_offline(False)
    print('PASS malformed MXL x8, crop, zoom, undo/redo, cancel, tie, capture, beat change, tuning, realign, local-only storage, offline (warm)')
    assert not errors,errors
    # The normal page and share URL carry no imported name, notes or encoded data.
    assert '?' not in page.url and '#' not in page.url,page.url
    assert all(method=='GET' and urlsplit(url).netloc==urlsplit(URL).netloc for method,url in requests),requests
    print('fetches',requests)
    context.close()

if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
        run(browser)
        browser.close()
