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
// @name         划取高亮
// @name:zh-CN   划取高亮
// @name:en      Text Highlighter
// @namespace    https://github.com/PASSIONYOUNGZ/text-highlighter
// @version      1.0.4
// @description  划选文字高亮、写笔记和星标。按原文位置管理标注，重开页面自动恢复，支持本地备份。
// @description:zh-CN 划选文字高亮、写笔记和星标。按原文位置管理标注，重开页面自动恢复，支持本地备份。
// @description:en Highlight text, annotate and star passages, jump back to them and restore them on your next visit. Local backups included.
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
