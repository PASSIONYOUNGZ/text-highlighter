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
    def click(label):
        nodes=cdp.send('Accessibility.getFullAXTree')['nodes']
        choices=[n for n in nodes if n.get('role',{}).get('value')=='button']

        node=next(n for n in choices if n['name']['value'].startswith(label))
        quad=cdp.send('DOM.getBoxModel',{'backendNodeId':node['backendDOMNodeId']})['model']['border']
        page.mouse.click((quad[0]+quad[4])/2,(quad[1]+quad[5])/2)
        page.wait_for_timeout(350)
    click('写笔记')
    page.keyboard.insert_text('第一次测试')
    click('保存笔记')
    page.wait_for_timeout(800)
    page.reload()
    page.wait_for_timeout(1200)
    click('打开本页')
    assert any(n.get('name',{}).get('value')=='第一次测试' for n in cdp.send('Accessibility.getFullAXTree')['nodes'])
    if len(sys.argv)>3 and sys.argv[3]!='--online': page.screenshot(path=sys.argv[3])
    click('定位原文')
    page.evaluate("history.pushState({},'', '/second?id=52')")
    page.wait_for_timeout(1000)
    click('打开本页')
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
        page.goto('https://developer.mozilla.org/en-US/docs/Web/API/Highlight',wait_until='domcontentloaded')
        page.locator('txhl-reader').wait_for(state='attached')
        page.locator('h1').scroll_into_view_if_needed()
        page.wait_for_timeout(800)
        page.evaluate("getSelection().selectAllChildren(document.querySelector('h1'))")
        page.wait_for_timeout(500)
        click('Mint highlight')
        page.close()
        page=browser.new_page()
        page.goto('https://developer.mozilla.org/en-US/docs/Web/API/Highlight',wait_until='domcontentloaded')
        page.wait_for_timeout(1400)
        cdp=browser.new_cdp_session(page)
        click('Page highlights')
        click('Go to text')
        print('PASS HTTPS close and reopen')
    browser.close()
