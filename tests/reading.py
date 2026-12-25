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
    orig=t.locator('main').inner_html()
    rect=t.locator('main strong').bounding_box()
    x,y=rect['x'],rect['y']+6
    t.mouse.move(x+1,y)
    t.mouse.down()
    t.mouse.move(x+rect['width']-1,y,steps=10)
    t.mouse.up()
    ui('.bar').wait_for()
    shot('select')
    click('.bar [title="写笔记"]')
    click('.options .star')
    ui('textarea').fill('重读时先想一想，那张车票留下了什么？')
    t.keyboard.press('Control+Enter')
    assert len(stored())==1 and stored()[0]['star']
    assert highlight('sun')==[t.locator('main strong').inner_text()]
    assert orig==t.locator('main').inner_html()
    click('header .close')
    t.reload()
    assert len(highlight('note'))==1 and len(highlight('sun'))==1
    select('main p',2)
    click('.bar [title="薄荷高亮"]')
    select('main p',4)
    click('.bar [title="写笔记"]')
    click('.options [title="天蓝高亮"]')
    ui('textarea').fill('明天试一次，先复述再查原文。')
    click('.editor .primary')
    t.reload()
    t.keyboard.press('Alt+Shift+h')
    assert ui('article').count()==3
    shot('overview')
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
    click('.editor .primary')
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
    click('.bar [title="樱粉高亮"]')
    assert t.evaluate("[...CSS.highlights.get('txhl-rose')][0].startContainer.parentElement===document.querySelectorAll('main p')[1]")
    t.evaluate("document.querySelector('main').innerHTML='<p>无关的开头</p><p>同一句话有两个位置</p><p>很长的中间段</p><p>同一句话有两个位置</p>'")
    t.wait_for_timeout(560)
    assert not highlight('rose')
    t.evaluate("document.querySelector('main').innerHTML='<p>另一种语境</p><p>同一句话有两个位置</p>'")
    t.wait_for_timeout(520)
    assert not highlight('rose')
    t.evaluate("document.querySelector('main').innerHTML='<p>跨越<strong>多个</strong>节点</p><p>新段落</p>'")
    t.evaluate("""()=>{let r=document.createRange(), a=document.querySelectorAll('main p');r.setStart(a[0].firstChild,0);r.setEnd(a[1].firstChild,2);getSelection().removeAllRanges();getSelection().addRange(r)}""")
    click('.bar [title="薄荷高亮"]')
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
    click('.bar [title="Add note"]')
    ui('textarea').fill('Draft must survive')
    click('.language')
    assert ui('textarea').input_value()=='Draft must survive'
    click('.language')
    click('.editor .primary')
    assert len(stored())==6 and stored()[-1]['note']=='Draft must survive'
    t.goto((ROOT/'dist/try-en.html').as_uri())
    select('main strong')
    click('.bar [title="Add note"]')
    ui('textarea').fill('Recall the question before rereading the page.')
    click('.editor .primary')
    t.reload()
    click('.trigger')
    assert ui('.body').inner_text().startswith('Recall')
    shot('english')
    t.set_viewport_size({'width':320,'height':680})
    assert ui('.panel').evaluate("e=>e.scrollWidth<=e.clientWidth")
    shot('english-mobile')
    t.add_init_script("Object.defineProperty(window,'localStorage',{get(){throw Error('unavailable')}})")
    t.goto(snapshot.as_uri())
    assert len(highlight('note'))==2 and ui('.warn').is_visible()
    assert not errors, errors
    print('PASS offline, restore, notes, search, jump, colors, delete/undo, backup, HTML, DOM, repeats, widths')
    browser.close()
