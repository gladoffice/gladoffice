<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs derived export lifecycle

HTML and embedded-image exports are derived outputs. They go through
`EditorContext.exportFile` when supplied, otherwise `platform.files.export`.
A canceled picker or false shell result returns cancellation without invoking a
save fallback. Neither route changes the source file identity, dirty state,
undo history, recovery copy, recent-file list or user-save receipts.

File › Export offers **HTML (single file)** and **HTML (website folder .zip)**
(owner, 2026-11-02), then **EPUB (.epub)** (owner, 2026-11-11; viewers.md, E-book › Docs and
Markdown export to EPUB), which follows the same lifecycle rules. Single file is the default for programmatic HTML export. Both
serialize the same document content and computed styles. The single file embeds its
pictures and used web fonts; the folder writes `index.html`, `css/site.css`,
`css/index.css`, `js/site.js`, `tokens.css`, and its used `fonts/` and `assets/` files,
with relative references. No other UI is added. Both formats follow the lifecycle
rules below, including when reading embedded resources takes time. Format labels use
the selected interface language and retain the HTML and .zip format names.

### What an export leaves out

Every export holds the document as if every tracked change were accepted, whatever markup view
is on. One walk over the document decides what that is, `exportContent` in
`@gladoffice/docs-core/export-content`: what is visible, which notes are listed with which numbers
and text, whether hidden text was left out, and which bookmarks links lead to. A format only
writes what the walk gives:

- Save As › Markdown, Web Page and Plain text, and the CLI's `convert` from Word to Markdown,
  HTML, EPUB and text, write the walk's content, in which a block the editor keeps whole is
  ordinary paragraphs and each note mark a marker its format replaces.
- File › Export › HTML and EPUB keep the page's look, so they are written from the page
  (`apps/docs/src/renderer/html-export.ts`: `buildStandaloneHtml`, and `buildBookHtml` for the
  book, whose sizes are relative and whose face, line height and widths are the reader's). The page
  marks what is not visible from the same model; the notes and the bookmarks come from the walk.

What the walk leaves out and keeps:

- Text, blocks, table rows and cells deleted with Track Changes stay out, as do hidden text
  (Word's Hidden, `w:vanish`, in a note's own text as well), comments, index marks, field codes
  (their result is written), the headers, footers and notes drawn at page gaps, and the editor's
  own hints (the author of a tracked row, the jump hint of a contents line). A contents line's
  leader is a drawn rule in HTML.
- **Blocks the editor keeps as they are** (text boxes, captions, form lines, contents lines)
  follow the same rule, but only in the export: their text in the editor keeps its hidden and
  moved-away pieces, as a save writes it back over the same runs. The parser lists those
  pieces (`leftOut`), and `leftOutSplitter` finds them in the text, edited or not. The editor
  draws them as `doc-left-out`, moved and deleted ones struck through, which HTML and EPUB
  skip; the walk reads what the editor shows, so an edited or inserted caption is written as it
  stands. A note's text (`NoteInfo.leftOut`) works the same way. The list also has the place of
  each note mark in a caption, which the editor draws without its number.
- **A table cell** gives all its paragraphs, a nested table's rows and its text boxes among them.
- **Notes** follow the text as one list, footnotes before endnotes, each in the order of its
  marks and linked both ways; a note cited twice has one `id` to come back to, at its first
  mark. Only a note whose mark is written is listed: one whose mark is deleted or hidden stays
  out with it. A mark counts wherever it stands: in a table cell, a caption, a text box, a code
  paragraph, or a field's result such as a citation, which it then follows. A mark inside a link
  has no link of its own. A note is plain text with its line breaks. HTML and EPUB from the page
  keep the numbers the page shows; the others number the notes anew (1, 2, 3 and i, ii, iii):
  plain text writes `[1]` and Markdown `[^1]`, in code as well.
- A page reference has the number the layout computed. In HTML and EPUB a block has the names of
  its bookmarks as `id`s, so links to them work; Word's internal bookmarks (`_Toc`, `_Ref`) and
  those in tables and kept blocks only where a link leads to them. Save As › Web Page has none.
- A book writes a right-to-left block's direction as `dir`, never as CSS, which EPUB forbids.
- Hidden text left out is a warning: `unsupported-mark` or
  `plain-text-formatting` in Docs, `formatting_dropped` in the CLI. A Markdown file with
  hidden text is not saved over, as with any mark Markdown lacks. An AI reading the document
  still sees hidden text, so that a rewrite does not lose it.

An export belongs to the editor that started it. HTML export captures the owning
editor and document generation before waiting for progressive loading. Closing
or replacing that document while waiting cancels the export before reading its
DOM or opening a destination. HTML bytes are fixed before the destination is
requested, so later edits cannot alter the requested output. Host results and
errors received after a source replacement or disposal must not publish stale
status into the current editor.

Save Image As captures its URL when invoked and reads only validated local
bytes. Disposal aborts its pending fetch and prevents a late read from opening
an export picker. Calls to a disposed browser host return cancellation, including
retained HTML/image callbacks. A result that arrives after disposal is canceled
at the editor boundary; this cannot undo an output already written by the host.
Ordinary IO errors remain visible while the owning editor is live.

The platform export capability writes via a selected File System Access handle,
the desktop app's path-backed handle, or the normal download fallback. It does not
create a file-save receipt or touch recents/recovery. Browser Print/Save as PDF
remains the system-print route. Automatic PDF and page-image export follow
[docs-pdf-export.md](docs-pdf-export.md) with the same destination and lifecycle
rules; headless export remains a desktop capability.

Acceptance criteria:

- `Docs File Export offers EPUB after the HTML formats and dispatches it`
  (`apps/docs/tests/document-commands.test.ts`)
- `Docs File Export offers both HTML formats and dispatches the chosen format: loaded=true`
- `Docs File Export offers both HTML formats and dispatches the chosen format: loaded=false`
- `Docs HTML website folder exports real document content, styles, fonts and pictures`
- `Docs single HTML embeds local pictures and used web fonts`
- `Docs HTML resource preparation cancels after source replacement`
- `Docs exports a real DOCX fixture in both HTML formats`
- `Docs HTML formats carry CSS and SVG picture resources`
- `Docs HTML export reports a font that could not be embedded and offers a retry`
- `Docs HTML export rejects closed and replaced sources before reading content`
- `Docs HTML export ignores stale completion and failure status`
- `Docs HTML export snapshots its bytes before later document edits`
- `Docs Save Image As cancels disposed hosts and delayed image reads`
- `Docs Save Image As cancels stale export results and late read failures`
- `Docs browser entry rejects retained HTML export callbacks after disposal`
- `Docs browser entry cancels HTML export completion after disposal`
- `Docs browser entry binds image exports to the owning source generation`
- `Docs HTML export cancels when a newer open starts before content capture`
- `an export leaves out hidden text and what Track Changes deleted, rows and tables too`,
  `every visible note mark numbers its note, wherever it stands; a note without one is not listed`,
  `the bookmarks that links lead to are targets, those of tables and kept blocks too`
  (`packages/docs-core/tests/export-content.test.ts`)
- `a note lists the hidden and moved-away pieces of its text, which keeps them`
  (`packages/docx-engine/tests/notes.test.ts`)
- `a save after an edit keeps … where it was, and an export leaves it out`,
  `the text of a kept block is told apart from its hidden and moved-away pieces`,
  `a note marked in a caption or a text box is listed, where its mark stands`
  (`packages/docs-core/tests/left-out-text.test.ts`)
- `what an export writes of text boxes, captions, nested tables and boxes in cells`
  (`packages/docs-core/tests/export-content.test.ts`)
- `Save As Markdown and Web Page keep captions, text boxes, whole cells and the notes`
  (`apps/docs/tests/docs-save-as.test.ts`)
- `lists the notes after the text, linked with their marks; a deleted mark takes its note along`,
  `a note mark in a link does not cut it, and links reach their bookmarks`,
  `a mark drawn without its number, as in a caption, is written with it`,
  `a page reference has the number the layout computed`,
  `drops rows, cells and blocks deleted with Track Changes, index marks and field codes`,
  `a book keeps relative sizes and leaves face, line height and width to the reader`
  (`apps/docs/tests/html-export.test.ts`)
- `an EPUB has the accepted text and its notes, without deletions, headers and page notes`
  (`apps/docs/tests/epub-export.test.ts`)
- `Save As Markdown leaves out hidden text and says so; a Markdown file with it is not saved over`
  (`apps/docs/tests/markdown-files.test.ts`)
- `Word to %s leaves out hidden text and the notes whose marks are deleted or hidden, and warns`,
  `Word to Markdown and text keep the notes marked in a caption, a text box and a citation`,
  `Word to %s links every note mark, one id a note, and links to internal bookmarks arrive`
  (`packages/cli/tests/docx-html.test.ts`)
- E2E (`e2e/web/docs-note-exports.spec.ts`): `Docs Export EPUB (.epub) has the notes once, after
the text, and nothing deleted or hidden`, and the same for HTML;
  (`e2e/web/docs-save-as-formats.spec.ts`): `a docx saved as md has its notes, linked with their
marks`, and the same for html
- `Docs derived exports use the real platform without save receipts or storage mutations`
