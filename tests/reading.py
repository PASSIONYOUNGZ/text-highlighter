"""Offline HTML, real user gestures, restoration, navigation and backup round trips."""
from pathlib import Path
import json, tempfile, sys
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
demo=(ROOT/'dist/try.html').as_uri()
with tempfile.TemporaryDirectory() as temp, sync_playwright() as pw:
    browser=pw.chromium.launch(channel="chrome")
    ctx=browser.new_context(offline=True,locale='zh-CN',viewport={'width':1440,'height':900})
    t=ctx.new_page()
    t.set_default_timeout(2400)
    errors=[]
    t.on('pageerror',lambda e:errors.append(str(e)))
    t.on('dialog',lambda d:d.accept())
    t.goto(demo)
    def ui(selector):
        return t.locator('txhl-reader').locator(selector)
    def click(selector):
        ui(selector).first.click()
    def select(selector, index=0):
        t.locator(selector).nth(index).evaluate("e=>getSelection().selectAllChildren(e)")
        ui('.bar').wait_for()
    def stored():
        return t.evaluate("JSON.parse(localStorage.getItem('txhl:1:doc:txhl-reading-demo')).marks")
    def download(label,ext):
        with t.expect_download() as event:
            ui('footer').get_by_text(label,exact=True).click()
        target=Path(temp)/('test.'+ext)
        event.value.save_as(target)
        return target
    def shot(name):
        if len(sys.argv)>1:
            t.screenshot(path=str(Path(sys.argv[1])/(name+'.png')))
    def highlight(color):
        return t.evaluate("c=>[...(CSS.highlights.get('txhl-'+c)||[])].map(r=>r.toString())",color)
    book=ui('.trigger')
    assert '划词高亮' in t.title() and book.is_hidden()
    assert book.inner_text()=='' and book.locator('svg').count()==1
    assert book.get_attribute('aria-label').startswith('打开本页标注')
    t.keyboard.press('Alt+Shift+h')
    assert ui('.panel').is_visible() and book.is_hidden()
    click('header .close')
    shot('clean')
    orig=t.locator('main').inner_html()
    rect=t.locator('main strong').bounding_box()
    x,y=rect['x'],rect['y']+6
    t.mouse.move(x+1,y)
    t.mouse.down()
    t.mouse.move(x+rect['width']-1,y,steps=10)
    t.mouse.up()
    ui('.bar').wait_for()
    assert ui('.bar [title]').evaluate_all("els=>els.map(e=>e.title)")==['自定义颜色','设为星标']
    assert book.is_hidden()
    assert ui('.bar .swatch').count()==3
    shot('select')
    if len(sys.argv)>1:
        box=ui('.bar').bounding_box()
        t.screenshot(path=str(Path(sys.argv[1])/'toolbar.png'),clip={'x':box['x']-40,'y':box['y']-20,'width':box['width']+80,'height':120})
    click('.bar [aria-label="写笔记"]')
    click('.options .star')
    ui('textarea').fill('重读时先想一想，那张车票留下了什么？')
    assert book.is_hidden()
    t.keyboard.press('Control+Enter')
    assert book.is_visible() and book.bounding_box()['width']==36
    shot('notebook')
    if len(sys.argv)>1:
        t.screenshot(path=str(Path(sys.argv[1])/'icon.png'),clip={'x':1340,'y':802,'width':100,'height':98})
    assert len(stored())==1 and stored()[0]['star']
    assert highlight('sun')==[t.locator('main strong').inner_text()]
    assert orig==t.locator('main').inner_html()
    assert ui('.panel').is_hidden() and ui('.toast').is_hidden()
    t.reload()
    assert book.is_visible() and len(highlight('note'))==1 and len(highlight('sun'))==1
    select('main p',2)
    click('.bar [aria-label="浅绿高亮"]')
    select('main p',4)
    click('.bar [aria-label="写笔记"]')
    assert ui('.options .swatch').count()==3
    click('.options .custom')
    ui('.options .hex').fill('#abad00')
    ui('.options .hex').fill('#b0dafa')
    click('.options .picker .primary')
    assert ui('.options .favorites .swatch').count()==1
    assert ui('.options [title]').count()==1
    ui('textarea').fill('明天试一次，先复述再查原文。')
    click('.actions .primary')
    t.reload()
    t.keyboard.press('Alt+Shift+h')
    assert ui('article').count()==3
    assert len(highlight('rgb-b0dafa'))==1
    shot('overview')
    click('.multi-toggle')
    ui('.pick-row').first.click()
    assert ui('.select-all input').evaluate('e=>e.indeterminate')
    click('.select-all')
    assert ui('.pick-row :checked').count()==3
    shot('multi')
    ui('.bulk').get_by_text('仅删笔记').click()
    assert book.is_hidden() and len(stored())==3 and not any(m['note'] for m in stored())
    click('.toast button')
    assert book.is_visible() and sum(bool(m['note']) for m in stored())==2
    click('.multi-toggle')
    ui('.pick-row').last.click()
    ui('.bulk').get_by_text('设为星标').click()
    assert sum(m['star'] for m in stored())==2
    click('.toast button')
    click('.multi-toggle')
    click('.select-all')
    ui('input[type=search]').fill('明天')
    assert ui('.pick-row :checked').count()==1
    click('.danger')
    assert len(stored())==2
    click('.toast button')
    assert len(stored())==3
    ui('input[type=search]').fill('')
    ui('input[type=search]').fill('明天')
    assert ui('article').count()==1
    ui('input[type=search]').fill('')
    ui('.tabs').get_by_text('星标 1').click()
    assert ui('article').count()==1
    ui('.tabs').get_by_text('全部 3').click()
    ui('.jump').last.click()
    assert t.evaluate('scrollY')>0 and len(highlight('focus'))==1
    t.reload()
    click('.trigger')
    ui('.row').first.get_by_text('编辑').click()
    ui('textarea').fill('包含 </script><script>window.unsafe=true</script> 的文本')
    click('.actions .primary')
    assert ui('.panel').is_hidden()
    click('.trigger')
    backup=download('备份','json')
    assert len(json.loads(backup.read_text(encoding='utf8'))['marks'])==3
    assert '明天试一次' in download('导出摘录','md').read_text(encoding='utf8')
    snapshot=download('另存 HTML','html')
    click('.row .delete')
    assert len(stored())==2
    click('.toast button')
    assert len(stored())==3
    click('.row .delete')
    ui('input[type=file]').set_input_files(backup)
    t.wait_for_timeout(250)
    assert len(stored())==3
    t.goto(snapshot.as_uri())
    assert not t.evaluate('window.unsafe') and len(highlight('note'))==2
    t.goto(demo)
    t.evaluate("document.querySelector('main').prepend(document.createTextNode('新增的前言'))")
    t.wait_for_timeout(550)
    assert len(highlight('sun'))==1
    t.evaluate("document.querySelector('strong').textContent='这一句已经修改，原文发生变化'")
    t.wait_for_timeout(550)
    assert not highlight('sun')
    click('.trigger')
    click('.lost')
    select('main strong')
    click('.bar .primary')
    assert '修改' in highlight('sun')[0] and len(stored())==3
    t.evaluate("document.querySelector('main').innerHTML='<p>同一句话有两个位置</p><p>同一句话有两个位置</p>'")
    select('main p',1)
    click('.bar [aria-label="浅粉高亮"]')
    assert t.evaluate("[...CSS.highlights.get('txhl-rose')][0].startContainer.parentElement===document.querySelectorAll('main p')[1]")
    t.evaluate("document.querySelector('main').innerHTML='<p>无关的开头</p><p>同一句话有两个位置</p><p>很长的中间段</p><p>同一句话有两个位置</p>'")
    t.wait_for_timeout(560)
    assert not highlight('rose')
    t.evaluate("document.querySelector('main').innerHTML='<p>另一种语境</p><p>同一句话有两个位置</p>'")
    t.wait_for_timeout(520)
    assert not highlight('rose')
    t.evaluate("document.querySelector('main').innerHTML='<p>跨越<strong>多个</strong>节点</p><p>新段落</p>'")
    t.evaluate("""()=>{let r=document.createRange(), a=document.querySelectorAll('main p');r.setStart(a[0].firstChild,0);r.setEnd(a[1].firstChild,2);getSelection().removeAllRanges();getSelection().addRange(r)}""")
    click('.bar [aria-label="浅绿高亮"]')
    assert '跨越多个节点新段' in highlight('mint')
    t.goto(snapshot.as_uri())
    for width in (320,390,768,1024,1440):
        t.set_viewport_size({'width':width,'height':750})
        if ui('.panel').is_hidden():click('.trigger')
        assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')
        assert ui('.panel').evaluate('e=>e.getBoundingClientRect().right<=innerWidth && e.scrollWidth<=e.clientWidth')
        if width==390:shot('mobile')
        click('header .close')
        select('main strong')
        assert ui('.bar').evaluate('e=>e.getBoundingClientRect().right<=innerWidth')
        t.keyboard.press('Escape')
        t.evaluate('getSelection().removeAllRanges()')
    t.goto(demo)
    click('.trigger')
    click('.language')
    t.reload()
    click('.trigger')
    assert ui('input[type=search]').get_attribute('placeholder')=='Search highlights and notes'
    assert ui('.panel').evaluate("e=>!/[\\u4e00-\\u9fff]/.test(e.querySelector('header strong').innerText)")
    click('header .close')
    select('main strong')
    click('.bar [aria-label="Add note"]')
    ui('textarea').fill('Draft must survive')
    click('.language')
    assert ui('textarea').input_value()=='Draft must survive'
    click('.language')
    click('.actions .primary')
    assert len(stored())==6 and stored()[-1]['note']=='Draft must survive'
    t.goto((ROOT/'dist/try-en.html').as_uri())
    assert 'Text Highlighter' in t.title() and book.is_hidden()
    select('main strong')
    click('.bar [aria-label="Add note"]')
    ui('textarea').fill('Recall the question before rereading the page.')
    click('.actions .primary')
    t.reload()
    click('.trigger')
    assert ui('.body').inner_text().startswith('Recall')
    shot('english')
    t.set_viewport_size({'width':320,'height':680})
    assert ui('.panel').evaluate("e=>e.scrollWidth<=e.clientWidth")
    shot('english-mobile')
    click('header .close')
    select('main p',0)
    click('.bar .custom')
    assert ui('.bar .picker').evaluate("e=>e.getBoundingClientRect().right<=innerWidth")
    ui('.bar .hex').fill('#bad')
    assert ui('.bar .primary').first.is_disabled()
    ui('.bar .hex').fill('#112233')
    click('.bar .primary')
    assert len(highlight('rgb-112233'))==1
    t.reload()
    assert len(highlight('rgb-112233'))==1
    select('main p',0)
    click('.bar .custom')
    assert ui('.bar .hex').input_value()=='#112233'
    assert ui('.bar .favorites .swatch').count()==2
    click('.bar .change-color')
    ui('.bar .hex').fill('#123456')
    click('.bar .primary')
    assert ui('.bar .use-color').first.inner_text()=='#123456'
    ui('.bar .to-front').last.click()
    assert ui('.bar .use-color').first.inner_text()=='#B0DAFA'
    ui('.bar .to-front').last.click()
    assert ui('.bar .use-color').first.inner_text()=='#123456'
    assert len(highlight('rgb-112233'))==1
    shot('colors-mobile')
    t.keyboard.press('Escape')
    click('.trigger')
    click('.multi-toggle')
    click('.select-all')
    shot('multi-mobile')
    click('.danger')
    assert book.is_hidden() and not highlight('rgb-112233') and not highlight('sun')
    click('.toast button')
    assert len(highlight('rgb-112233'))==1
    click('header .close')
    select('main p',1)
    click('.bar .favorites .swatch')
    assert len(highlight('rgb-123456'))==1
    select('main p',2)
    click('.bar .custom')
    ui('.bar .hex').fill('#123456')
    click('.bar .primary')
    assert len(highlight('rgb-123456'))==2
    select('main p',3)
    click('.bar .custom')
    assert ui('.bar .favorites .swatch').count()==2
    click('.bar .remove-color')
    click('.bar .remove-color')
    t.reload()
    assert len(highlight('rgb-123456'))==2
    select('main p',4)
    assert ui('.bar .favorites .swatch').count()==0
    t.set_viewport_size({'width':1200,'height':780})
    t.goto(demo)
    click('.trigger')
    click('.language')
    click('header .close')
    for i,c in enumerate(['#b1dcff','#dfa7e3','#ffbd88','#8ee2d6','#cab6ff']):
        select('main p',i)
        click('.bar .custom')
        ui('.bar .hex').fill(c)
        click('.bar .primary')
    select('main p',5)
    assert ui('.bar .favorites .swatch').count()==5
    click('.bar .custom')
    assert ui('.bar .color-row').count()==5
    assert ui('.bar .picker').evaluate("e=>e.scrollWidth<=e.clientWidth")
    shot('colors')
    if len(sys.argv)>1:
        click('.bar .remove-color')
        click('.bar .remove-color')
        t.set_viewport_size({'width':1240,'height':1080})
        t.reload()
        select('main strong')
        click('.bar .custom')
        assert ui('.bar .color-row').count()==3
        t.keyboard.press('ArrowRight')
        t.mouse.move(0,0)
        ui('.bar').screenshot(path=str(Path(sys.argv[1])/'palette.png'),omit_background=True)
    t.add_init_script("Object.defineProperty(window,'localStorage',{get(){throw Error('unavailable')}})")
    t.goto(snapshot.as_uri())
    assert len(highlight('note'))==2 and ui('.warn').is_visible()
    fresh=browser.new_context(locale='en-US',offline=True).new_page()
    fresh.goto(demo)
    newbook=fresh.locator('txhl-reader .trigger')
    assert newbook.is_hidden() and newbook.get_attribute('aria-label').startswith('Page highlights')
    def select_fresh():
        fresh.evaluate("getSelection().selectAllChildren(document.querySelector('main strong'))")
        fresh.locator('txhl-reader .bar').wait_for()
    select_fresh()
    fresh.locator('txhl-reader .bar .star').click()
    assert newbook.is_hidden()
    select_fresh()
    fresh.locator('txhl-reader .bar .swatch').first.click()
    fresh.reload()
    assert newbook.is_hidden()
    select_fresh()
    fresh.locator('txhl-reader .bar').get_by_text('Add note').click()
    fresh.locator('txhl-reader textarea').fill('   ')
    fresh.locator('txhl-reader .actions .primary').click()
    assert newbook.is_hidden()
    fresh.evaluate("localStorage.setItem('txhl:custom','#9cc2ee')")
    fresh.reload()
    fresh.evaluate("getSelection().selectAllChildren(document.querySelector('main strong'))")
    fresh.locator('txhl-reader .bar .favorites .swatch').wait_for()
    assert fresh.locator('txhl-reader .bar .favorites .swatch').get_attribute('aria-label')=='Highlight #9CC2EE'
    fresh.locator('txhl-reader .bar .custom').click()
    fresh.locator('txhl-reader .remove-color').click()
    fresh.reload()
    fresh.evaluate("getSelection().selectAllChildren(document.querySelector('main strong'))")
    fresh.locator('txhl-reader .bar').wait_for()
    assert fresh.locator('txhl-reader .bar .favorites .swatch').count()==0
    fresh.evaluate("""()=>{const key='txhl:1:doc:txhl-reading-demo';
      localStorage.setItem(key, JSON.stringify({version:1,key,marks:[{id:'legacy-100',color:'sky',quote:'一个好问题能把人带回原来的现场',page:'previous',pos:0,left:'',right:'',star:true,note:'旧笔记',time:123}]}))}""")
    fresh.reload()
    assert fresh.evaluate("CSS.highlights.get('txhl-sky').size===1")
    fresh.locator('txhl-reader .trigger').click()
    assert fresh.locator('txhl-reader .body').inner_text()=='旧笔记'
    assert not errors, errors
    print('PASS offline, restore, notes, search, jump, colors, delete/undo, backup, HTML, DOM, repeats, widths')
    browser.close()
