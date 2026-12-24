<!-- SPDX-License-Identifier: Apache-2.0 -->

# Editors: Code & Text

Part of [editors.md](../editors.md).

## Code & Text

- **Editor choice (shell):** a format two editors open goes to the first editor of its
  list in `apps/web/src/file-kind.ts` (`editorChoices`):
  - `.md`, `.markdown` (`markdownEditors`): Code & Text, which edits the source, then
    Docs for WYSIWYG editing (native Markdown sessions, `docs-format-entry.md`).
  - `.csv`, `.tsv` (`delimitedEditors`): Sheets, then Code & Text (text with a table
    preview).
  - `.html`, `.htm`: Code & Text, then Docs, which opens the page's semantic content as a
    document and saves it back as semantic HTML (docs-format-entry.md).
  - `.svg`: SVG, which edits it as a drawing (on beta; `next` keeps Code & Text first),
    then Code & Text, then Image, which rasterises it ([svg-editor.md](../svg-editor.md),
    Editor choice).

  For Markdown and CSV/TSV a strip above the tab names the current editor and reopens the
  file in the other in the same place (asking about unsaved changes first); for every
  format in the list, File › Open with and Home's recent-file menu do the same
  (shell.md, Shared editor File menu › New and Open with). The choice is
  remembered per format in `localStorage['gladoffice.shell.openWith:<format>']`. Acceptance:
  `Markdown opens in the chosen editor`, `a Markdown tab switches between source and
document editing`, `a CSV opens in Sheets and switches to text with a table preview`.

- **Editor:** CodeMirror 6, with syntax modes for common languages (the list and
  `Dockerfile`/`Makefile` by name: [viewers.md](../viewers.md), More formats; each loaded on
  use), search, line numbers, soft wrap and the theme tokens. The Find and Go to Line
  panels' fields and buttons take the tokens too (`apps/code/src/theme.ts`), never
  CodeMirror's stock white fields and grey gradients, so they read in both themes.
  A panel shows whole while the editor has the room (the text gives way, never the Replace
  row), and a press on its buttons leaves the focus in its field, so closing it gives the
  focus back to the text in Safari too.
  Acceptance: `the Find bar's fields and buttons follow the theme in light and dark`
  (`e2e/web/code.spec.ts`), `Code phone Find and Replace changes text and returns to editing`,
  `Code phone Go to Line moves the caret and closes` (`e2e/web/narrow-code-dialogs.spec.ts`),
  `a press on a button of the Go to Line and Find panels leaves the focus in their field`
  (`apps/code/tests/editing-keys.test.ts`).
- **Toolbar and status bar:** the File row's menus, menus and toolbar buttons are the SVG
  family's (shell.md, Editor families; owner, 2026-11-17). The shared File menu (Open, Save, Save As, Print), then
  quick access, then for a Markdown file an Outline menu of its headings (indented by
  level) that jumps to one, then the shared icon buttons (`.gladoffice-tool-button`, each
  named by its tooltip and accessible name) for Find, Wrap lines, Check spelling (off by
  default) and Preview, the on ones in the Code colour, and at the row's end a syntax
  menu named after the current syntax (Plain text and every language, the current one
  checked) for files whose name does not tell. Both menus are the shared menu bar's
  (`@gladoffice/ui/svelte/MenuBar.svelte`); a long one scrolls inside its panel, and the
  syntax menu opens towards the row's start. Tests: `the toolbar buttons are the shared
icon buttons`, `the syntax menu picks the syntax` (`apps/code/tests/chrome.test.ts`). Saving under a new name (Untitled.txt →
  notes.md) switches the syntax and preview to the new type. The status bar shows line and column, syntax,
  encoding with its byte-order mark, and LF or CRLF.
- **Typing cost:** a keystroke never copies the whole text, so a 50–100 MB log types
  without lag. The Outline and the preview follow typing after a 250 ms pause; the text is
  read from the editor when that pause ends, or when a save, export, print or compare needs
  it. Test: `a keystroke does not copy the document; the outline follows after the pause`
  (`apps/code/tests/chrome.test.ts`).
- **Preview:** Markdown, HTML, SVG, CSV and TSV get a split preview, which can be turned off.
  CSV and TSV show a table (the first 2,000 rows and at most 100,000 cells, so a wide file
  shows fewer rows; the first row as the header; quoted fields, semicolon CSV).
  Previews run in a sandboxed iframe on the content origin, whose page runs no script but
  its own and requests nothing from another origin (Remote content, below;
  [architecture.md](../architecture.md), Outside content). SVG is sanitised before display. Markdown front matter is
  not rendered. `$…$` and `$$…$$` formulas render with KaTeX (loaded on first use,
  fonts self-hosted and handed to the preview as data URLs); prices such as `$5 and 10$` stay text. ` ```mermaid ` blocks render
  as diagrams (Mermaid loaded on the first one, strict security, shown as an image; a
  block that does not parse shows its error above its source). Mermaid draws in the app's
  page, so a block that names a picture (`img:`, or an `icon` in a sequence diagram's `properties`
  other than Mermaid's own `@name` icons) or whose text the CSS check below finds a
  load in (`url()` in a `style` or `classDef`, an `@import` in `themeCSS`) is not drawn: it
  shows its source, the line above the preview says "Content from other sites is not
  loaded in this preview.", and Word export keeps it as code. HTML and SVG previews refuse text over the Markdown size
  limit (docs/spec/quality.md, 16 MiB) with the same "too large to preview" notice, and
  such a file prints as its text. ` ```wavedrom ` blocks
  render as timing diagrams the same way (WaveDrom loaded on the first one; its JSON5
  source is parsed as data, never run). Diagrams and formulas
  are document content and keep their own colours in both themes.
- **Remote content:** previews, printing and HTML to Word request nothing from another
  origin, whatever the host serves (AGENTS.md: no third-party requests). The HTML of an
  HTML file, and the HTML a Markdown file renders to, is made inert first
  (`apps/code/src/inert-html.ts`):
  - removed: `meta` (a meta refresh would navigate the frame), `base`, `link`
    (stylesheets, preloads, and preconnect and DNS prefetch, which no CSP covers),
    scripts, frames, objects, embeds and forms (their fields stay);
  - URL attributes (`src`, `srcset`, `poster`, `background`, `data`, `action`, `ping`,
    SVG `href` and `xlink:href`, …) keep only inline `data:` values and in-page `#`
    references (a `srcset` always goes; the `src` beside it is enough); any other
    attribute naming a `url()` that is not inline goes;
  - CSS in style elements and attributes is read with the browser's own parser, so
    escapes cannot hide a URL: `@import`s, and every declaration or rule that still
    names a `url()`, `image-set()` or `src()` other than inline data, are dropped. What
    the parser keeps as written (custom properties, values with `var()`, SVG
    presentation attributes) is read with the CSS tokenizer's rules, so `--p: u\72l(…)`
    used through `var(--p)` goes too; anything unexpected inside a `url()` counts as a
    load;
  - in the preview, links open nowhere: a link to anywhere but `#…` loses its address
    (kept in `data-href` and, when the link has no tooltip, shown as one; it still looks
    like a link unless the page styles it), since clicking even a link the sandbox
    refuses to follow makes WebKit open a connection to its host; `#…` links still
    scroll the preview. HTML to Word keeps links: they become hyperlinks.

  The frames' own CSP (only inline pictures and media, inline styles and our own fonts)
  stays as a second wall. A remote picture shows its alternative text. When anything was
  removed, a line above the preview says "Content from other sites is not loaded in this
  preview." An `@import` counts however it is escaped (`@\69mport`), read with the same
  tokenizer, not one in a comment or a string. Acceptance: `an escaped @import is reported
as removed too; one in a comment or string is not`. Finding (2026-10-14): the requests the browser's network panel showed were
  ones the CSP refused (Chromium lists them as `blocked:csp`; they never left), but
  without the app's response headers (the dev server, a host that drops `_headers`) the
  meta CSP alone let Firefox fetch `srcset` pictures, WebKit open a preconnect, and a
  link click navigate the frame to the remote page in every engine; HTML to Word let
  Firefox fetch SVG pictures, `poster`s and `background`s. Acceptance (E2E
  `e2e/web/preview-privacy.spec.ts`: a local server on another port counts every request
  and connection, in all three engines):
  - `the HTML preview requests nothing from another origin`
  - `the Markdown preview requests nothing from another origin`
  - `a preview without remote content shows no notice`
  - `Export as Word of an HTML page requests nothing from another origin`
  - `Markdown edited as a document requests nothing from another origin`
  - `a mermaid diagram naming a remote picture or url() is not drawn and requests nothing`
  - Unit: `an HTML file over the preview limit shows the too-large notice, not a frame`
    (`apps/code/tests/chrome.test.ts`), `a mermaid source that names a picture or loads
CSS is refused before Mermaid loads` (markdown-docx), `a diagram refused for a remote
load shows its source and the remote-content notice` (`apps/code/tests/diagrams.test.ts`)
  - Unit (`apps/code/tests/inert-html.test.ts`): `keeps inline data and drops every
remote reference`, `reads CSS with the browser's parser`, `reads what the parser keeps as written with
the CSS tokenizer`, `outside links open
nowhere and in-page links still scroll`, `reports whether anything was removed`.

- **Export as Word:** File › Export as Word (Markdown files; HTML files below) builds a .docx through
  `@gladoffice/markdown-docx`, the same pipeline as `gladoffice convert` in the CLI, and hands
  it to the shell's export (`EditorContext.exportFile`; shell.md, Exports): picker,
  download or desktop dialog, never a recent file, and closing the dialog is not an
  error. Display and inline formulas become Word equations (inline ones within their
  line); LaTeX the converter cannot read keeps its source; inline (`data:`) images are embedded,
  linked ones become their alt text, so nothing is fetched. ` ```mermaid ` and
  ` ```wavedrom ` blocks become centred pictures, drawn as in the preview
  (`@gladoffice/markdown-docx/diagrams`): the SVG as the Office 2016 `asvg:svgBlip` extension
  over a PNG fallback at twice the picture's pixels (at most 4096 on a side), at most 620 px
  (the page width) wide. A block that does not draw stays a code block. Drawings are
  sanitised; `<use>` may only point inside the drawing (WaveDrom draws its waves with it).
  The CLI does the same in a local Chrome, Chromium or Edge (`packages/cli/README.md`).
- **Export as EPUB:** File › Export as EPUB (Markdown files) writes the Markdown's HTML as an
  EPUB through `@gladoffice/ebook/html-epub`, loaded on use, and hands it to the shell's export
  like Export as Word (viewers.md, E-book › Docs and Markdown export to EPUB). Acceptance:
  `File › Export as EPUB hands an .epub of a Markdown file to the shell export`
  (`apps/code/tests/chrome.test.ts`).
- **HTML to Word:** File › Export as Word on an `.html` or `.htm` file converts the page's
  layout with html2docx (`packages/html2docx`): headings, paragraphs, lists, tables,
  cards, KPI rows and page backgrounds become native Word content, and what Word cannot
  express (gradients, icons, decorated boxes) becomes a picture. html2docx drives a
  browser page, so the app runs it inside one, on the content origin (owner decision,
  2026-12-16; architecture.md, Outside content): a hidden frame of its `html2docx` page,
  sandboxed `allow-scripts allow-same-origin` (the one named exception on the content
  origin: html2canvas reads a child frame of its own, which a page without same-origin
  cannot; architecture.md, Outside content), gets the source once it says it is ready,
  replaces its own document with the sanitised page (`apps/web/src/html2docx-page.ts`),
  runs the converter there, takes screenshots with html2canvas and sends the .docx to its
  parent alone; the app takes it only from that frame at the content origin, and the export goes
  to the shell like the Markdown one. The page cannot reach its frame element, so for a
  wider layout it asks its parent to resize the frame (`gladoffice-html2docx-viewport`,
  sizes the app clamps to 1–8,192 px). The page's policy allows scripts by hash only, so
  the extractor html2docx would inject as text is assembled into code at build time
  (`apps/web/config/html2docx-extractor.ts`; a unit test keeps it identical to
  html2docx's `EXTRACTOR_SOURCE`). The page is made inert exactly as for the preview
  (above), so the conversion loads nothing, with or without the page's policy (which
  loads nothing but `data:` and `blob:` either): html2canvas copies the page, and without
  it the copy would load what the page names. Acceptance: `an HTML file exports as a Word
document through html2docx, loading nothing`; unit `assembles the same extractor and
helpers html2docx injects`, `the HTML-to-Word page runs only its own scripts and answers
only its parent`, `Export as Word takes the document only from its own content frame and
sizes it within bounds` (`apps/code/tests/html-word.test.ts`).
  - **Decision (2026-10-14, revised 2026-11-11):** `.html` has two editors, Code & Text
    first, then Docs (Editor choice above; shell.md, New and Open with; owner approved
    Open with for HTML). Docs opens the page through its HTML session
    (`apps/docs/src/renderer/html-import.ts`, through the Markdown import; not html2docx):
    headings, paragraphs, lists, tables, links and `data:` pictures become the document,
    the page's styling and active content do not (reported as conversion notes; a page
    with merged table cells is refused with a reason), and Save
    writes standalone semantic HTML back, the clean file unchanged (docs-format-entry.md).
    The page's layout reaches Word only through Code & Text's Export as Word. The CLI's
    `convert` still answers `unsupported` for HTML to Word (its `create docx --from
page.html` reads HTML semantically); a layout conversion there would need a browser
    driven like the diagram renderer and is not built.
- **Print:** File › Print and Ctrl/⌘P print the rendered preview (Markdown, HTML, SVG)
  or the text itself from a hidden script-less frame; in a browser this is also the way
  to a PDF. CSV and TSV print the whole table: the preview's row and cell limits do not
  apply (`printing a CSV prints every row, past the preview limits`).
- **Fallback:** this editor opens any text file that no other editor claims. Encoding is
  detected (UTF-8, UTF-16 with BOM). A file that is not text is refused.
- **Naming a new document:** a new document (not opened from a file, never saved) is
  called `Untitled.txt` until its first non-blank line, after an optional front matter
  block, is an ATX heading (`#` to `######`, then a space). It is then named
  `<heading>.md`, so it becomes Markdown: the syntax and preview switch to Markdown, Save
  suggests the name and Export as Word uses it. The heading text loses its closing `#`s,
  its inline Markdown (emphasis and code marks; a link or picture keeps its text), the
  characters file systems refuse (`\ / : * ? " < > |` and control characters) and
  surrounding spaces and dots; runs of spaces become one; it is cut to 60 characters. The
  name follows the heading while the user types and returns to `Untitled.txt` when the
  heading goes. Saving gives the document its real name and ends this. The tab keeps
  the shell's "Untitled text" until the first save (the shell ignores titles editors
  send for a tab that has no file yet, `apps/web/src/lib/workspace.svelte.ts`). A pasted script whose first line is a `# comment` is named the same way;
  Save As picks any other name. Changing only the base name keeps the user's syntax
  and preview choices; a new file type resets them. A rename of the tab
  (`EditorHandle.rename`, or `document_new`'s `name`) to a name with an extension names
  a new document for good: the syntax and Save follow that name and its heading no longer
  renames it; a name without an extension leaves the heading naming on. Acceptance (unit,
  `apps/code/tests/auto-name.test.ts`, `apps/code/tests/mount.test.ts`): `names a new
document from its first heading`, `leaves a document without a leading heading
untitled`, `a new document is named from its first heading until it is saved`, `a new
document renamed with an extension keeps that name`.
- **Compare (diff view):** owner decision, 2026-12-08 (Alpha). Two entries open a read-only
  diff of two texts over the editor, the older on the left, the open text on the right:
  - Version history › **Compare with current** (version-history.md, The dialog): the version
    against the open text. Code & Text compares a version of any name
    (`compareExtensions()` is `['*']`). A version that cannot be read (its legacy-encoding
    decoder fails to load) says so in the status line ("Could not read this version: …").
  - File › **Compare with file on disk…** (`data-command="file.compareDisk"`): the file as it
    is on disk now, read again through its handle (`Platform.files.diskReader`), against the
    open text. Offered only while the file has one: in the desktop app and in a browser with
    File System Access, after an Open or Save that gave a handle; not for a new document, a
    download or a write-only document. A read that fails says so in the status line.

  The diff is CodeMirror's merge view (`@codemirror/merge`, MIT, loaded on first use with its
  pane, `apps/code/src/DiffView.svelte`; kindBuild `onUseAfterOpen`): side by side, or one
  column with the removed lines inline on a window 720 px wide or less, switching when the
  window is resized across that width (`the diff view follows the window across 720 px`,
  `apps/code/tests/diff.test.ts`); unchanged stretches
  fold; added and removed lines take the theme's `--success-bg` and `--danger-bg`. Both sides
  are read-only snapshots taken when it opens; the bar above names both sides and has a
  **Close** button (Escape closes too), and equal texts say "No differences." There is no
  revert per chunk: the merge view reverts only into an editor it owns, and the open text is
  not one (Beta, if asked). Text is decoded as the editor reads its file (UTF-8 and UTF-16
  by their marks, else the file's encoding).
  - **Agent and CLI** (one core, thin shells): `textDiff(before, after)` in
    `apps/code/src/agent/text-diff.ts` (no DOM, no Node; in the diff view's chunk) makes a
    unified diff by lines (Myers; three lines of context, `---` and `+++` headers; line
    endings and a final newline are not compared) that `applyDiff` takes back. The in-app tool `text_diff {}` diffs the file
    on disk against the open text; the CLI `gladoffice text diff <file> --from <older>` and
    the MCP tool `text_diff {file, from}` diff two files. Equal texts give an empty diff.
  - Acceptance: unit (`apps/code/tests/diff.test.ts`) `textDiff makes a unified diff that
applyDiff takes back`, `textDiff of equal texts is empty`, `the diff view shows both
sides and closes`, `a version compares with the open text`, `a version that cannot be read
says so in the status line`, `Compare with file on disk is
offered only for a file with a handle and reads it again`, `text_diff diffs the file on
disk against the open text`; platform (`packages/platform/tests/disk-reader.test.ts`)
    `diskReader reads a file's handle again and has none without one`; CLI
    (`packages/cli/tests/text.test.ts`) `text diff prints a unified diff from --from to
the file`; E2E (`e2e/web/code-diff.spec.ts`, Chromium) `Version history compares a
version with the open text`, `File › Compare with file on disk shows the edits since the
save`.

- **Saving:** an unedited file is saved as the bytes it was opened with. When the shell
  reports a finished write, the file counts as edited again if its text differs from
  the editor's, so text typed while the write ran goes into the next save. An untitled
  file keeps one id for the whole session, so autosave replaces one recovery copy.
- **Acceptance:**
  - `a text file opens, edits and saves byte-identically when unchanged`
  - `markdown preview renders and can be turned off`
  - `html preview cannot run scripts`
  - `svg preview is sanitised`
  - `binary files are refused`
  - `Ctrl+P prints the rendered Markdown, not the app`
  - `markdown formulas render with self-hosted fonts`
  - `mermaid diagrams render as images; a broken one shows its error`
  - `wavedrom timing diagrams render as images`
  - `a Markdown file exports as a Word document with editable equations`
  - `markdown diagrams export to Word as SVG pictures with a PNG fallback`
  - Unit: `a new image with an SVG keeps it as an svgBlip over the PNG` (docx-engine),
    `diagram fences become pictures when a renderer draws them and stay code otherwise`
    (markdown-docx), `keeps a drawing's own <use> references and drops ones to other files`,
    and in the CLI `gladoffice convert md→docx draws diagrams in a local Chrome as SVG with a PNG
fallback`, `diagrams stay code with a warning when no browser is found`.
  - `Code Export as Word goes through the shell and stays out of recent files`
  - `Markdown Word conversion uses image alt text without contacting remote hosts`
  - Unit: the chrome (`apps/code/tests/chrome.test.ts`), previews, printing and math;
    `a wide CSV preview stops at the cell budget, not only at the row limit`, `scans a long
price list in linear time`.
  - Unit (`apps/code/tests/mount.test.ts`): `an edit typed while a save is written is
kept by the next save`, `a save that matches the text leaves the file unedited`,
    `an untitled file keeps one id across captures`.
