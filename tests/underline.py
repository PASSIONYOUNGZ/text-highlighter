"""Check note decoration against ordinary highlights in Chrome. Requires Pillow."""
from io import BytesIO
from pathlib import Path
import sys
from PIL import Image
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parents[1]
out=Path(sys.argv[1]) if len(sys.argv)>1 else None

def pixels(data):
    image=Image.open(BytesIO(data)).convert('RGB')
    return image.size, list(image.get_flattened_data() if hasattr(image,'get_flattened_data') else image.getdata())

def check(page, name, gap):
    article=page.locator('main')
    decorated=article.screenshot()
    (width,height),after=pixels(decorated)
    page.evaluate("window.savedNote=CSS.highlights.get('txhl-note');CSS.highlights.delete('txhl-note')")
    size,before=pixels(article.screenshot())
    page.evaluate("CSS.highlights.set('txhl-note',window.savedNote)")
    assert (width,height)==size
    # No dark ink should be painted over, even in a compact multi-line paragraph.
    covered=sum(max(a)<100 and a!=b for a,b in zip(before,after))
    lines={i//width for i,v in enumerate(after) if v==(242,114,24)}
    ink={i//width for i,v in enumerate(before) if max(v)<100}
    runs=sorted(y for y in lines if y-1 not in lines)
    gaps=[y-max(k for k in ink if k<y)-1 for y in runs]
    print(name, 'orange strokes',len(runs),'gaps',gaps,'covered',covered)
    if out: (out/(name+'.png')).write_bytes(decorated)
    assert covered==0 and len(runs)>=2 and min(gaps)>=gap, name

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    t=browser.new_page(locale='zh-CN',viewport={'width':1040,'height':620})
    t.set_default_timeout(4000)
    t.goto((root/'dist/try.html').as_uri())
    sample='读到第 24 页（Page 24）时，我在页边写下一个问题。翻到下一页，才发现答案就藏在那张旧车票的背面。下次再读，我想先看看自己当时写了什么。'
    if len(sys.argv)>2: sample=Path(sys.argv[2]).read_text(encoding='utf8').strip()
    t.evaluate("""text=>{
        const main=document.querySelector('main');
        main.style.cssText='box-sizing:border-box;margin:0;width:calc(100% - 24px);max-width:none;padding:20px 32px;background:white;color:black;font:20px/1.85 Microsoft YaHei,sans-serif';
        main.textContent=text;
        getSelection().selectAllChildren(main);
    }""",sample)
    t.locator('txhl-reader .bar [aria-label="写笔记"]').click()
    t.locator('txhl-reader textarea').fill('记录')
    t.keyboard.press('Control+Enter')
    check(t,'underline',2)
    for width,sz,lh,family,gap in [(390,16,1.6,'Arial',1),(620,14,1.25,'Microsoft YaHei',1),(760,22,1.8,'serif',2)]:
        t.set_viewport_size({'width':width,'height':660})
        t.locator('main').evaluate('(el,font)=>el.style.font=font',f'{sz}px/{lh} {family}')
        check(t,'line-'+str(width),gap)
    browser.close()
