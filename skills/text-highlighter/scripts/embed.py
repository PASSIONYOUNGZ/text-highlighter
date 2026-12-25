"""Embed text-highlighter in UTF-8 reading pages. Python 3.9+, no dependencies."""
import argparse
import json
from pathlib import Path
import re
from html.parser import HTMLParser

ASSETS = Path(__file__).resolve().parents[1] / "assets"


def runtime():
    js = (ASSETS / "highlighter.js").read_text(encoding="utf-8")
    css = (ASSETS / "highlighter.css").read_text(encoding="utf-8")
    return js.replace("__TXHL_CSS__", json.dumps(css, ensure_ascii=False))


class Page(HTMLParser):
    def __init__(self, src):
        super().__init__()
        self.src = src
        self.end = None
        self.installed = False
        self.feed(src)
        self.close()

    def handle_starttag(self, tag, attrs):
        if tag == 'script' and 'data-txhl' in dict(attrs):
            self.installed = True

    def handle_endtag(self, tag):
        if tag == "body":
            line, column = self.getpos()
            self.end = sum(len(s)+1 for s in self.src.split("\n")[:line-1]) + column


def embed(source, output, doc_id, force=False):
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,100}", doc_id):
        raise ValueError("Use a stable document ID with letters, digits, - or _")
    if source.resolve() == output.resolve():
        raise ValueError("Choose a separate output path")
    src = source.read_bytes().decode("utf-8-sig")
    page = Page(src)
    if page.installed or page.end is None:
        raise ValueError("Use a complete HTML document with </body> and no existing text-highlighter")
    js = re.sub(r"</script", lambda m: r"<\/script", runtime(), flags=re.I)
    snippet = f'\n<script data-txhl="{doc_id}">\n{js}\n</script>\n'
    with output.open("wb" if force else "xb") as out:
        out.write((src[:page.end]+snippet+src[page.end:]).encode("utf-8"))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("source", type=Path)
    p.add_argument("output", type=Path)
    p.add_argument("--id", required=True)
    p.add_argument("--force", action="store_true")
    a = p.parse_args()
    embed(a.source, a.output, a.id, a.force)
