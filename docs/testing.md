# Verification · 验证

Build with Python 3.9+ and check the userscript with Node. The browser suites require Python Playwright and Chrome or Chromium.

```sh
python tools/build.py
node --check dist/text-highlighter.user.js
python tests/reading.py
python tests/placement.py
python tests/underline.py  # also requires Pillow
python tests/manager.py /path/to/unpacked/violentmonkey-mv3 /path/to/chromium
```

The manager test uses a throwaway Chromium profile, an unpacked Violentmonkey MV3 build and an ephemeral loopback server. Use only a trusted extension. Append `--online` after the Chromium path to include MDN, Chinese Wikipedia and a Project Gutenberg novel. The default suite uses local test articles. The browser UI checks expect Chinese or English controls.

The placement suite checks the floating editor against the selected range, including screen edges, long passages, scrolling, focus, resize, draft preview cleanup and list editing. Narrow screens are simulated in desktop Chrome.

The Chrome pixel test compares ordinary highlights and notes at four widths, with mixed Chinese and Latin text. It checks for orange strokes, clearance below the ink and unchanged dark glyph pixels. Fonts and browser rendering can affect pixel measurements.

The notebook stays hidden on fresh pages, plain highlights, stars and empty drafts. Tests cover saving, reloading, clearing notes, undo, navigation and keyboard access without a visible button.

The reading suite checks saved color migration, deduplication, ordering, edits, removal, cross-site reuse, preservation of existing colors and tooltip labels. It also covers multi-select, filtered deletion, clearing notes, custom colors, quiet saves, browser language detection, selection, multi-node ranges, notes, stars, filtering, deletion and undo, changes to the page, repeated passages, reattachment, SPA navigation, local reloads, language changes, JSON, Markdown, an annotated HTML round trip and unavailable storage. Viewports include 320, 390, 768, 1024 and 1440 CSS pixels. The manager suite uses Violentmonkey 2.50.0. Actual mobile touch gestures and every manager/browser combination have not been tested.

中文验收覆盖断网文件、真实脚本管理器安装和普通网页。窄屏通过桌面浏览器模拟，未逐一验证实体手机、其他脚本管理器与全部网站。
