# 划词高亮 · Text Highlighter

[English](README.en.md) · [MIT](LICENSE) · [1.0.6](https://github.com/PASSIONYOUNGZ/text-highlighter/releases/tag/v1.0.6)

划选一句话，挑一种颜色，记下当时的想法。下次打开同一页，从右侧彩色刻度或标注清单回到那句话。

![划词高亮的标注与笔记清单](docs/overview.png)

从划词工具栏点「写笔记」或「编辑」，输入框会在选中文字附近打开。选区会保留预览，直接输入即可。按 Ctrl / Cmd + Enter 保存，按 Esc 取消。从清单编辑时，输入框留在清单位置。

![在原文旁写笔记](docs/nearby.png)

写过笔记的段落会多一条暖橙色下划线，间距和粗细随字号、行高调整。清空笔记后，橙线消失，原来的高亮保留。

![跨行笔记的暖橙色下划线](docs/underline.png)

## 常用颜色和星标

默认有纯黄、浅绿和浅粉。点彩色加号，用取色器选色或输入六位十六进制色值，点「应用」。下次划词时，新颜色就排在默认三色后面。网页脚本在同一脚本管理器中跨站共用常用色。

再点加号可置顶、编辑或移除常用色，已经划过的文字保留原色。升级时会沿用上版记住的自定义色。

![点彩色加号管理常用颜色](docs/palette.png)

悬停提示只保留「自定义颜色」和星标操作。点星形图标即可设为星标或取消星标。保存笔记后直接回到正文，存储失败时仍会提醒。

![划词工具条和星标](docs/toolbar.png)

在清单点「多选」，可逐条选择或全选当前搜索和筛选结果。可批量设为星标、取消星标、仅删除笔记或删除整条标注。仅删笔记会保留高亮和星标。删除前确认，误删后点「撤销」。

![批量管理](docs/multi.png)

## 网页版

1. 在浏览器中启用支持 GM 存储的用户脚本管理器，例如 Violentmonkey。确保管理器可以在目标网站运行。
2. 在 [Greasy Fork 安装划词高亮](https://greasyfork.org/zh-CN/scripts/612856)，或将 [GitHub 版本](https://raw.githubusercontent.com/PASSIONYOUNGZ/text-highlighter/main/dist/text-highlighter.user.js) 导入管理器并保存。只安装一份即可。
3. 刷新文章，选中文字。点色块高亮，点「写笔记」添加想法。点击已有高亮能换色、修改或删除。编辑时清空笔记再保存会保留高亮。

本页保存第一条笔记后，右下角会出现一个小笔记本。清空或删除最后一条笔记，图标就会消失。只高亮或设星标时，页面保持清爽。

点击笔记本或随时按 **Alt + Shift + H** 打开清单，按原文顺序浏览、搜索摘录和笔记，或筛选星标。点击摘录即可定位。点 **EN / 中文** 切换语言。编辑时用 Ctrl / Cmd + Enter 保存。Esc 关闭工具。

## AI 生成的 HTML

把这句话发给支持安装 Skill 的智能体。

> 请从 https://github.com/PASSIONYOUNGZ/text-highlighter/tree/main/skills/text-highlighter 安装 text-highlighter Skill。

也可以用 [Skill ZIP](https://github.com/PASSIONYOUNGZ/text-highlighter/releases/latest/download/text-highlighter-skill.zip) 或在支持 skills CLI 的环境运行以下命令。

```sh
npx skills add PASSIONYOUNGZ/text-highlighter --skill text-highlighter
```

安装后说「用 $text-highlighter 把这篇文章做成可离线划词高亮、记笔记的单文件 HTML」。读者无需安装脚本。下载[中文试读](https://github.com/PASSIONYOUNGZ/text-highlighter/releases/latest/download/try.html)或[英文试读](https://github.com/PASSIONYOUNGZ/text-highlighter/releases/latest/download/try-en.html)后，用现代浏览器打开。工具界面默认跟随浏览器语言，试读正文语言独立。

## 找回笔记

- 网页版按网址存储在脚本管理器里，忽略常见广告追踪参数和普通页内锚点，保留其他参数及常见路由片段。HTML 版按文档 ID 保存在浏览器本地。两个版本各自保存，页面自带本工具时脚本会让位。
- 自动恢复时会核对原文与上下文。原文删改、重排或尚未加载时，打开「待定位」，点「重新定位」，再划选新的原文并确认。动态页面有时需要先滚动到目标章节。
- 「备份」下载本页 JSON，「导入」合并同页新标注，同 ID 保留当前记录。「导出摘录」生成 Markdown。HTML 版还能另存带批注的副本。建议在清理数据、更换浏览器或移动文档前备份。
- 工具本身无上传、统计或同步服务。标注、邻近上下文和备份均为明文。仅在可信页面使用，分享副本前检查笔记及原稿。网页可观察页面内交互，嵌入版同源脚本可访问本地数据。

适用于支持 CSS Custom Highlight API 的现代浏览器及普通 HTML 正文。输入框、富文本编辑器、嵌套框架、封闭组件、浏览器内置 PDF 和图片文字不在支持范围。站点权限、严格的内容安全策略、浏览器存储限制和大幅改稿会影响使用。多标签同时编辑时请留意保存提示。

## 开发

[共享核心](skills/text-highlighter/assets/highlighter.js) 使用浏览器 Range 和 CSS 高亮，不为每段文字插入标签。[嵌入脚本](skills/text-highlighter/scripts/embed.py) 使用 Python 3.9+ 标准库。运行 `python tools/build.py` 重建网页脚本、两份试读和 Skill 压缩包。[测试与限制](docs/testing.md)。
