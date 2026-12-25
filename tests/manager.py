"""Run against an unpacked Violentmonkey MV3 extension in a temporary Chromium profile."""
import sys, tempfile, threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from functools import partial
from pathlib import Path
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parents[1]
vm=Path(sys.argv[1]).resolve()
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
url='http://127.0.0.1:'+str(server.server_port)
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile, sync_playwright() as p:
    browser=p.chromium.launch_persistent_context(profile,channel='chromium',executable_path=sys.argv[2] if len(sys.argv)>2 else None,headless=True,
        args=[f'--disable-extensions-except={vm}',f'--load-extension={vm}'],locale='zh-CN')
    browser.set_default_timeout(5000)
    page=browser.pages[0]
    sw=browser.service_workers[0] if browser.service_workers else browser.wait_for_event('serviceworker')
    ext=sw.url.split('/')[2]
    page.goto('chrome://extensions/?id='+ext)
    page.wait_for_timeout(900)
    for toggle in page.locator('cr-toggle').all():
        if toggle.is_visible():
            label=toggle.evaluate("el=>(el.parentElement||el.getRootNode().host).innerText")
            if ('Allow User Scripts' in label or '用户脚本' in label) and toggle.get_attribute('aria-pressed')=='false':
                toggle.click()
    page.wait_for_timeout(600)
    try:
        page.goto(url+'/dist/text-highlighter.user.js')
    except Exception as ex:
        print(str(ex)[:140])
    page.wait_for_timeout(1700)
    installer=next(pg for pg in browser.pages if '/confirm/' in pg.url)
    installer.get_by_text('安装',exact=True).or_(installer.get_by_text('Install',exact=True)).first.click()
    page=browser.new_page()
    page.on('pageerror',lambda e: print('ERROR',e))
    page.wait_for_timeout(3000)
    page.goto(url+'/examples/reading.html')
    page.wait_for_timeout(1500)
    if not page.locator('txhl-reader').count():
        page.reload()
    page.locator('txhl-reader').wait_for(state='attached')
    page.evaluate("getSelection().selectAllChildren(document.querySelector('strong'))")
    page.wait_for_timeout(450)
    cdp=browser.new_cdp_session(page)
    def notebook_visible():
        return any(n.get('role',{}).get('value')=='button' and
                   n.get('name',{}).get('value','').startswith(('打开本页标注 ·','Page highlights ·'))
                   for n in cdp.send('Accessibility.getFullAXTree')['nodes'])
    assert not notebook_visible()
    def click(label):
        nodes=cdp.send('Accessibility.getFullAXTree')['nodes']
        choices=[n for n in nodes if n.get('role',{}).get('value')=='button']

        node=next(n for n in choices if n['name']['value'].startswith(label))
        quad=cdp.send('DOM.getBoxModel',{'backendNodeId':node['backendDOMNodeId']})['model']['border']
        page.mouse.click((quad[0]+quad[4])/2,(quad[1]+quad[5])/2)
        page.wait_for_timeout(350)
    click('自定义颜色')
    page.keyboard.insert_text('#bedcff')
    click('应用')
    assert not notebook_visible()
    page.evaluate("getSelection().selectAllChildren(document.querySelector('strong'))")
    page.wait_for_timeout(500)
    click('写笔记')
    page.keyboard.insert_text('第一次测试')
    click('保存笔记')
    assert notebook_visible()
    page.wait_for_timeout(800)
    page.reload()
    page.wait_for_timeout(1200)
    click('打开本页')
    assert any(n.get('name',{}).get('value')=='第一次测试' for n in cdp.send('Accessibility.getFullAXTree')['nodes'])
    if len(sys.argv)>3 and sys.argv[3]!='--online': page.screenshot(path=sys.argv[3])
    click('定位原文')
    page.evaluate("history.pushState({},'', '/second?id=52')")
    page.wait_for_timeout(1000)
    assert not notebook_visible()
    page.keyboard.press('Alt+Shift+h')
    page.wait_for_timeout(200)
    click('全部 0')
    page.go_back()
    page.wait_for_timeout(700)
    click('打开本页')
    click('切换到英文')
    page.reload()
    page.wait_for_timeout(1000)
    click('Page highlights')
    click('Go to text')
    print('PASS userscript install, note, reload, SPA, language')
    if '--online' in sys.argv:
        for i,url in enumerate([
            'https://developer.mozilla.org/en-US/docs/Web/API/Highlight',
            'https://zh.wikipedia.org/zh-cn/笔记',
            'https://www.gutenberg.org/files/1342/1342-h/1342-h.htm',
        ]):
            marker='Reading sample '+str(i+1)
            page.goto(url,wait_until='domcontentloaded',timeout=25000)
            page.locator('txhl-reader').wait_for(state='attached')
            page.wait_for_timeout(1000)
            passage=page.locator('p').evaluate_all("""nodes=>nodes.findIndex(n=>n.getBoundingClientRect().height>0 && n.innerText.length>80 && !n.querySelector('button,input,script,style,[hidden],[aria-hidden=true]') && n.innerText.length<500)""")
            assert passage>=0, url
            paragraph=page.locator('p').nth(passage)
            paragraph.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
            page.wait_for_timeout(750)
            paragraph.evaluate('el=>getSelection().selectAllChildren(el)')
            page.wait_for_timeout(500)
            assert any(n.get('name',{}).get('value')=='Highlight #BEDCFF'
                       for n in cdp.send('Accessibility.getFullAXTree')['nodes']), url
            baseline=page.evaluate("scrollY")
            assert not notebook_visible(),url
            click('Add note')
            assert abs(page.evaluate("scrollY")-baseline)<2, url
            if len(sys.argv)>3 and sys.argv[3]!='--online':
                page.screenshot(path=Path(sys.argv[3]).with_name('editor-'+str(i)+'.png'))
            click('Highlight #BEDCFF')
            page.keyboard.insert_text(marker)
            click('Save note')
            assert notebook_visible(),url
            page.wait_for_timeout(650)
            def labels():
                return [n.get('name',{}).get('value','') for n in cdp.send('Accessibility.getFullAXTree')['nodes']]
            assert not any(x in ('Saved locally','All 1') for x in labels())
            page.close()
            page=browser.new_page()
            cdp=browser.new_cdp_session(page)
            page.goto(url,wait_until='domcontentloaded',timeout=25000)
            page.locator('txhl-reader').wait_for(state='attached')
            page.wait_for_timeout(1500)
            click('Page highlights')
            visible=labels()
            assert marker in visible and 'Notes 1' in visible and 'Unplaced 0' in visible, url
            if len(sys.argv)>3 and sys.argv[3]!='--online':
                page.screenshot(path=Path(sys.argv[3]).with_name('sample-'+str(i)+'.png'))
            click('Go to text')
            page.wait_for_timeout(1800)
            if len(sys.argv)>3 and sys.argv[3]!='--online':
                page.screenshot(path=Path(sys.argv[3]).with_name('restore-'+str(i)+'.png'))
            print('PASS close and reopen',url,marker,flush=True)
    browser.close()
