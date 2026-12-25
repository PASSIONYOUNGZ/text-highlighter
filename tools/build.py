"""Build both distributions from the same source without remote dependencies."""
import sys
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
SKILL = ROOT/"skills/text-highlighter"
OUT = ROOT/"dist"
sys.dont_write_bytecode = True
sys.path.insert(0, str(SKILL/"scripts"))
from embed import embed, runtime

HEADER = """// ==UserScript==
// @name         划词高亮
// @name:zh-CN   划词高亮
// @name:en      Text Highlighter
// @namespace    https://github.com/PASSIONYOUNGZ/text-highlighter
// @version      1.0.5
// @description  选中文字即可高亮、写笔记或设为星标。点击标注跳回原文，重开网页自动恢复，支持本地备份。
// @description:zh-CN 选中文字即可高亮、写笔记或设为星标。点击标注跳回原文，重开网页自动恢复，支持本地备份。
// @description:en Highlight text, take notes, and jump back to any passage. Restore highlights when you revisit a page and back them up locally.
// @author       PASSIONYOUNGZ
// @license      MIT
// @match        https://*/*
// @match        http://*/*
// @inject-into  content
// @run-at       document-idle
// @noframes
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// ==/UserScript==
"""

OUT.mkdir(exist_ok=True)
(OUT/"text-highlighter.user.js").write_bytes((HEADER+runtime()).encode())
embed(ROOT/"examples/reading.html", OUT/"try.html", "txhl-reading-demo", True)
embed(ROOT/"examples/reading-en.html", OUT/"try-en.html", "txhl-reading-demo-en", True)
with ZipFile(OUT/"text-highlighter-skill.zip", "w") as z:
    for path in sorted(SKILL.rglob("*")):
        if path.is_file() and (path.suffix in {".md",".py",".css",".js",".yaml"} or path.name=="LICENSE"):
            info=ZipInfo(path.relative_to(SKILL.parent).as_posix())
            z.writestr(info,path.read_bytes(),compress_type=ZIP_DEFLATED)
