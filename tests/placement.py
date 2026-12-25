"""Floating note editor geometry, focus and draft regression checks."""
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parents[1]
out=Path(sys.argv[1]) if len(sys.argv)>1 else None
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    t=browser.new_page(locale='zh-CN',offline=True,viewport={'width':1220,'height':840})
    errors=[]
    t.on('pageerror',lambda e:errors.append(str(e)))
    t.set_default_timeout(3000)
    t.goto((root/'dist/try.html').as_uri())
    ui=t.locator('txhl-reader')
    panel=ui.locator('.panel')
    field=ui.locator('textarea')
    def pick(selector):
        t.evaluate('()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))')
        t.locator(selector).evaluate("e=>getSelection().selectAllChildren(e)")
        ui.locator('.bar').wait_for()
        bounds=t.evaluate("""()=>{let r=getSelection().getRangeAt(0);return r.getBoundingClientRect().toJSON()}""")
        y=t.evaluate('scrollY')
        ui.locator('.bar').get_by_text('写笔记',exact=True).click()
        assert t.evaluate('scrollY')==y
        assert t.evaluate("CSS.highlights.get('txhl-preview').size===1")
        assert field.evaluate("e=>e.matches(':focus')")
        return bounds
    def inside():
        t.wait_for_function("""()=>{const p=document.querySelector('txhl-reader').shadowRoot.querySelector('.panel');
            const r=p.getBoundingClientRect();
            return r.left>=7 && r.top>=7 && r.right<=innerWidth-7 && r.bottom<=innerHeight-7}""")
        assert panel.evaluate('p=>p.scrollWidth<=p.clientWidth')
        return panel.bounding_box()
    def shot(name):
        if out: t.screenshot(path=out/(name+'.png'))
    t.evaluate('window.scrollTo(0,220)')
    r=pick('main strong')
    p=inside()
    assert abs(p['y']-r['bottom']-10)<1 and abs(p['x']+p['width']/2-r['left']-r['width']/2)<1
    field.fill('重读时先想一想，那张车票留下了什么？')
    t.mouse.move(0,0)
    if out:
        t.screenshot(path=out/'nearby.png',clip={'x':228,'y':72,'width':764,'height':550})
    ui.locator('.language').click()
    assert field.input_value().startswith('重读') and inside()==p
    ui.locator('.language').click()
    ui.locator('.options .custom').click()
    inside()
    ui.locator('.options .custom').click()
    t.evaluate('window.scrollBy(0,60)')
    t.wait_for_function("""y=>Math.abs(document.querySelector('txhl-reader').shadowRoot.querySelector('.panel').getBoundingClientRect().top-y)<1""",arg=p['y']-60)
    t.set_viewport_size({'width':390,'height':760})
    inside()
    assert field.input_value().startswith('重读')
    shot('nearby-mobile')
    field.press('Control+Enter')
    assert panel.is_hidden() and t.evaluate("!CSS.highlights.has('txhl-preview')")
    t.set_viewport_size({'width':1220,'height':840})
    t.reload()
    t.locator('main strong').evaluate('e=>e.scrollIntoView({block:"center"})')
    t.locator('main strong').click()
    ui.locator('.bar').get_by_text('编辑',exact=True).click()
    assert field.input_value().startswith('重读') and inside()['x']<720
    ui.locator('.actions button').first.click()
    ui.locator('.trigger').click()
    assert panel.bounding_box()['x']>780
    ui.locator('.row').get_by_text('编辑',exact=True).click()
    assert panel.bounding_box()['x']>780
    ui.locator('.actions button').first.click()
    for w,h,x,y,side in [(1220,840,12,12,'below'),(1220,840,1050,785,'above'),
                         (1100,480,100,220,'right'),(1100,480,940,220,'left'),
                         (320,630,20,355,'above'),(390,580,10,33,'below'),(530,240,12,20,'short')]:
        t.set_viewport_size({'width':w,'height':h})
        t.evaluate("""([x,y])=>{
          let e=document.getElementById('probe') || document.body.appendChild(document.createElement('span'));
          e.id='probe';e.textContent='摘录一小段';
          e.style.cssText='position:fixed;left:'+x+'px;top:'+y+'px;font:16px/22px sans-serif;background:white';
        }""",[x,y])
        r=pick('#probe')
        p=inside()
        if side=='below': assert abs(p['y']-r['bottom']-10)<1
        if side=='above': assert abs(r['top']-p['y']-p['height']-10)<1
        if side=='right': assert abs(p['x']-r['right']-10)<1
        if side=='left': assert abs(r['left']-p['x']-p['width']-10)<1
        if side!='short':
            assert ui.locator('.editor').evaluate('e=>e.scrollHeight<=e.clientHeight+1')
        ui.locator('.actions button').first.click()
    assert t.evaluate("!CSS.highlights.has('txhl-preview') && CSS.highlights.get('txhl-sun').size===1")
    t.set_viewport_size({'width':980,'height':700})
    t.evaluate("""()=>{
        const p=document.getElementById('probe');
        p.style.cssText='position:fixed;left:18px;top:80px;width:930px;font:16px/26px sans-serif;background:white';
        p.textContent='一段跨行的长文。'.repeat(140)
    }""")
    pick('#probe')
    assert inside()['y']<142
    field.fill('长段落笔记')
    field.press('Control+Enter')
    t.locator('#probe').click(position={'x':44,'y':350})
    ui.locator('.bar').get_by_text('编辑',exact=True).click()
    assert field.input_value()=='长段落笔记'
    p=inside()
    assert p['y']+p['height']<430
    ui.locator('.actions button').first.click()
    t.evaluate("""()=>{
        const p=document.getElementById('probe');
        p.style.cssText='position:fixed;left:220px;top:200px;font:16px/24px sans-serif';
        p.innerHTML='<b>一</b>句带有<strong>重点</strong>和多个不同格式的摘录'
    }""")
    r=pick('#probe')
    p=inside()
    assert abs(p['x']+p['width']/2-r['left']-r['width']/2)<1
    ui.locator('.actions button').first.click()
    assert not errors,errors
    print('PASS selection, focus, scrolling, resize, existing note, list, viewport edges and narrow screens')
    browser.close()
