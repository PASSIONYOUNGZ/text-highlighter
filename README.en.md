# Text Highlighter

[中文](README.md) · [MIT](LICENSE) · [1.0.6](https://github.com/PASSIONYOUNGZ/text-highlighter/releases/tag/v1.0.6)

Highlight text, take notes, and jump back to any passage. Use the colored margin marks or search the list of highlights for that page.

![A highlighted passage with a note](docs/english.png)

Choose **Add note** or **Edit** in the selection toolbar to write beside the passage. The text stays highlighted as you type. Press Ctrl / Cmd + Enter to save or Esc to cancel. Edits opened from the list stay in the panel.

A warm orange underline marks passages with notes. Its spacing and thickness adapt to the type size and line height. Clear the note to remove the line and keep the highlight.

## Colors and multi-select

Choose yellow, green or pink, or use the color wheel to pick a custom color or enter a six-digit hex value. Click **Apply** to add it to the toolbar after the three default colors. The userscript shares saved colors across sites in the same manager. Your last custom color carries over from 1.0.1.

Reopen **Custom color** to move a color to the front, edit it or remove it. Earlier highlights keep their original colors. Only the color picker and star icons show tooltips. Saving a note returns you to the page. Storage failures still show a warning.

Choose **Select** in the panel to select individual entries or all current results. Star or unstar the selection, clear just the notes while keeping highlights, or delete entire entries. Deletion asks for confirmation and offers Undo.

## On the web

Enable a userscript manager with GM storage such as Violentmonkey. Allow it to run on the sites you use. [Install on Greasy Fork](https://greasyfork.org/en/scripts/612856) or import the [GitHub build](https://raw.githubusercontent.com/PASSIONYOUNGZ/text-highlighter/main/dist/text-highlighter.user.js) into the manager. Install only one copy. Refresh the article and select a passage.

The small notebook in the bottom right appears only on pages with saved notes. Clearing the last note hides it. Highlights and stars alone keep the corner empty.

Click the notebook or press **Alt + Shift + H** at any time to browse in reading order, search quotes and notes, filter stars, and jump to a passage. Click a highlight to change its color or edit its note. Save an empty note to keep just the highlight. Ctrl / Cmd + Enter saves and Esc closes. The UI follows your browser language. Use **中文 / EN** to switch.

## In AI-generated HTML

Send the following request to your agent.

> Install the text-highlighter skill from https://github.com/PASSIONYOUNGZ/text-highlighter/tree/main/skills/text-highlighter

Alternatively, download the [Skill ZIP](https://github.com/PASSIONYOUNGZ/text-highlighter/releases/latest/download/text-highlighter-skill.zip) or run `npx skills add PASSIONYOUNGZ/text-highlighter --skill text-highlighter`.

Then ask “Use $text-highlighter to turn my article into a single offline HTML page with highlights and notes.” Readers can open the [English demo](https://github.com/PASSIONYOUNGZ/text-highlighter/releases/latest/download/try-en.html) or [Chinese demo](https://github.com/PASSIONYOUNGZ/text-highlighter/releases/latest/download/try.html) locally without a userscript. The page language is independent of the controls.

## Restoring notes

- The userscript saves by URL in the script manager. It ignores common tracking parameters and ordinary section fragments, while preserving other parameters and common hash routes. Embedded pages use browser storage keyed by document ID. These stores are separate. Embedded controls take precedence.
- Restoration checks the quote and nearby text. If content changes or is still loading, check **Unplaced**. Load the section or choose **Reattach**, select the replacement and click **Attach here**.
- Back up the page to JSON. Import merges new entries into the same page and keeps existing IDs. Export MD creates a Markdown reading list. Embedded pages can save an annotated HTML copy. Back up before moving files or clearing browser data.
- The tool provides no telemetry, uploads or cloud service. Quotes, nearby context and notes are stored in plain text. Use trusted pages and inspect copies before sharing. Pages can observe interactions and same-origin scripts can access embedded storage.

Use a modern browser with the CSS Custom Highlight API and selectable HTML. Editors, frames, closed components, native PDF viewers and image text are outside the supported scope. Site restrictions, content security policies, major revisions and storage limits may affect results. Watch for storage warnings when editing in multiple tabs.

## Development

Run `python tools/build.py` with Python 3.9+ to build both demos, the userscript and Skill ZIP from the [shared runtime](skills/text-highlighter/assets/highlighter.js). See [tests](docs/testing.md).
