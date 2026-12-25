---
name: text-highlighter
metadata:
  version: "1.0.4"
description: 为新生成或已有的 HTML 阅读页加入划取高亮、笔记、星标和原文定位。Use when a user asks for selectable highlights, persistent reader notes or annotation tools in generated or existing HTML.
---

# 划取高亮 · Text Highlighter

1. 生成或保留完整的 UTF-8 HTML 阅读稿，正文使用普通可选择的 DOM 文本。仅对用户需要排除的控件区添加 `data-txhl-ignore`。保留现有排版和交互。
2. 在本 Skill 目录执行下方命令，输入输出路径用绝对路径。每篇文档用独立、稳定的 ID，重生成同一篇沿用旧 ID。不要用每次都会变化的内容哈希或时间戳。
3. 交付输出文件。尽可能断网打开，在正文划词、写笔记、刷新、从清单定位。告知用户实际测试结果与存储边界。

```sh
python scripts/embed.py "input.html" "reading.html" --id reading-topic-01
```

1. Start with a complete UTF-8 HTML document containing selectable text. Preserve existing layout and behavior. Use `data-txhl-ignore` to exclude optional controls.
2. Run the command from this skill directory with absolute input and output paths. Keep the same unique document ID across revisions. Use a new output path. The script refuses duplicate embedding and never overwrites its input.
3. Deliver the output. When possible, test selection, notes, reload and jump offline. Report what you verified.

Python 3.9+，无第三方依赖。Use a modern browser with CSS Custom Highlights. The UI follows the browser language and supports manual switching. Local storage is browser-specific. Back up to JSON or save a new annotated HTML copy before clearing data or moving files. 保存位置因浏览器而异，建议换设备或清理数据前备份。只对可信的静态阅读稿使用另存 HTML，原稿脚本和资源引用会保留。Respect content security policies. If inline scripts are blocked, report that limitation.
