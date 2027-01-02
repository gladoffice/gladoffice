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
  HTML, EPUB and text, write the walk's content (an equation in HTML as MathML beside its LaTeX,
  `renderMathInHtml` of `@gladoffice/markdown-docx`), in which a block the editor keeps whole is
  ordinary paragraphs, each note mark has its label and a phonetic guide has its reading in
  brackets after its text, as Word writes it in plain text. The CLI's HTML and EPUB keep a
  paragraph's first-line indent, its own or its style's, in letters of its own size (`2em` for
  two Chinese characters), and emphasis marks (`text-emphasis`). Markdown has a form for neither:
  the words stay, and the CLI says that emphasis marks were left out (`convert to HTML keeps first-line
indents and emphasis marks; Markdown has no form for them`, `a first-line indent counts letters of the
paragraph's size`). The shared Markdown schema has a node for
  a note mark (`noteRef`), written `[^1]`; only the way from Markdown to Word makes one
  (Notes, below).
- File › Export › HTML and EPUB keep the page's look, so they are written from the page
  (`apps/docs/src/renderer/html-export.ts`: `buildStandaloneHtml`, and `buildBookHtml` for the
  book, whose sizes are relative and whose face, line height and widths are the reader's).
  Phonetic guides and emphasis marks go with it
  (`keeps the emphasis marks of Chinese and Japanese text`, `apps/docs/tests/html-export.test.ts`).
  A guide in a nested table or a box the editor keeps whole shows its reading on the page too.
  The page gives the look, never the choice of words: `leftOutOfPage` (`page-words.ts`) finds the
  page's nodes of what the walk left out, by their place in the document, in the editor of a text
  box as in the page's. No class or style of the page takes text away, so a view that hides text
  (Outline, field codes) exports it all.
- **The editor's own.** Whatever draws something on the page that is no word of the document (a
  handle, a button, a label or placeholder, a chart's data grid, the text a kept block's drawing
  strikes through) marks it itself, with the attribute `data-not-exported` of
  `@gladoffice/docs-core/editor/not-exported`: `NOT_EXPORTED` in a DOM spec, `notExported()`
  around an element or a widget. These exports leave out exactly what has it and guess nothing
  from classes or texts; besides it they know only what ProseMirror draws itself. A label the
  stylesheet draws (`::before`, `::after`) has `--not-exported: 1` in its rule. A copy gives
  other programs none of it either (`dropOwnDrawing`, `math-clipboard.ts`); there an equation's
  letters and a chart's data stay, as the drawing they stand in for is only on the page. Two widgets are
  of the page and stay: a header's floating pictures and a computed page number.
  A kept block whose drawing shows no word, though the document has some (text beside a page
  break), is written after them.
- **A kind of node that no writer knows** reaches it as its words, with a mark of the kind's name,
  so that the format says it could not keep it. A new kind, or a new content of a kept block, needs
  its sample in `apps/docs/tests/export-kinds.test.ts`, which takes each through every export and
  fails on a control drawn without the mark.

- **A heading numbered through its style** is a heading, not a list item, and the number Word
  shows is the start of its text (`## 3.3 Title`), in Markdown, HTML and EPUB, as in the PDF
  (`withNumberedHeadings` of `@gladoffice/docs-core/numbered-headings`, over the walk's content;
  the page's exports take the number as drawn). Its number counts the list's other paragraphs too,
  and the numbers of ordinary lists do not count it. A numbered paragraph's own outline level
  overrides its style, including 9 for body text (`takes the paragraph's own outline level before
the style's, also after an edit and a save`).

- Word lists in Markdown and HTML start at the item's counter, including after a paragraph.
  `a rewrite, split and join keep the list counting from five through Save As`,
  `convert keeps a Word list start and continuation in Markdown and HTML`. In HTML a list whose
  number jumps on has it on the item (`<li value>`); Markdown, which counts on by itself, starts
  another list there, with the other sign (`5)`) to part the two (2026-12-31, `convert keeps the
numbers of Word lists right after another in Markdown`, `keeps the numbers of a list that starts
again right after another in Markdown`).
- A list number with Chinese, Japanese or Korean signs, or in a circle, stays as Word shows it: in
  HTML as the item's `list-style-type`, in Markdown, whose lists have Arabic numbers alone, as the
  start of a paragraph (`convert keeps the Chinese numbers of a Word list`).
- Superscript and subscript are `<sup>` and `<sub>` in HTML, in what an assistant reads and in what
  it or `insertContent` writes, in a quotation and a table cell too, whose bold, italic, underlined,
  struck and linked text stays as well (`a table cell keeps the marks and links of its text as they
were read`). Markdown has neither: `convert` warns `raised_text_flattened`
  (`Word to Markdown says that raised and lowered text becomes plain`), and Save As says that
  formatting was lost (`Docs Save As Web Page keeps raised and lowered text, and Markdown says that
it is plain there`).

What the walk leaves out and keeps:

- **A paragraph whose mark is deleted** goes on in the next one, whose properties stay, over
  deleted blocks between them and in table cells too (`joinDeletedMarks`); its bookmarks go along.
  Before a table, or as the last one, it stays a paragraph, unless nothing is left in it.
- Text, blocks, table rows and cells deleted with Track Changes stay out, as do hidden text
  (Word's Hidden, `w:vanish`, in a note's own text as well), comments, index marks, field codes
  (their result is written), the headers, footers and notes drawn at page gaps, and the editor's
  own hints (the author of a tracked row, the jump hint of a contents line). A contents line's
  leader is a drawn rule in HTML.
- **Blocks the editor keeps as they are** (text boxes, captions, form lines, contents lines)
  follow the same rule, but only in the export: their text in the editor keeps its hidden and
  moved-away pieces, as a save writes it back over the same runs. The parser lists those
  pieces (`leftOut`), and `leftOutSplitter` finds them in the text, edited or not. The editor
  draws them as `doc-left-out`, moved and deleted ones struck through; the walk reads what the
  editor shows, so an edited or inserted caption is written as it
  stands. A note's text (`NoteInfo.leftOut`) works the same way. The list also has the place of
  each note mark in a caption, which the editor draws without its number; a mark whose words were
  edited stays with the text, a contents line's title.
- **A table cell** gives all its paragraphs, a nested table's rows and its text boxes among them.
- **Notes** follow the text as one list, footnotes before endnotes, each in the order of its
  marks and linked both ways; a note cited twice has one `id` to come back to, at its first
  mark. Only a note whose mark is written is listed: one whose mark is deleted or hidden stays
  out with it. A mark counts wherever it stands: in a table cell, a caption, a text box, a code
  paragraph, or a field's result such as a citation, which it then follows. A mark inside a link
  has no link of its own. Notes keep links, emphasis and paragraph breaks in HTML, Markdown and EPUB
  (`exports links and emphasis across note paragraphs`). Linked pictures keep safe destinations
  (`exports clickable Word pictures`). HTML and EPUB from the page
  keep the numbers the page shows, custom marks included; once a note was added or removed they
  count all marks from 1, those in captions and text boxes too. The others number the notes anew (1, 2, 3 and i, ii, iii):
  plain text writes `[1]` and Markdown `[^1]`, in code as well.
- **Notes from Markdown** (2026-12-24): `markdownToDocx` (the CLI, Code & Text, e-books) makes
  each mark `[^label]` that has a definition `[^label]: text` a footnote of Word. The reader of
  the body reads both: a definition holds blocks as a list item does (further ones are indented by
  four spaces, as our Markdown writes them; the first may begin so after an empty line), ends where a list item ends, and a label is the same
  in any case. A new note of Word is plain text, a line a paragraph, so what that cannot hold is
  written out: a list's numbers and signs (`2019. Annual report` too), a heading's `#`, a link's
  address in brackets after its words. Markdown written from a note escapes such line starts. A
  second mark of a label gets a note of its own with the same text. What has no counterpart stays
  text: a mark without a definition, a mark in code or escaped (`\[^1]`), and a definition without
  a mark or with a label already taken, which goes to the end. A Markdown file open in Docs still
  shows its footnotes as text: its save writes the source of what was not changed, which a note's
  plain text could not give back.
  Acceptance: `footnotes` in `packages/markdown-docx/tests/markdown-docx.test.ts` and
  `the footnotes of Markdown come back from Word as they were`
  (`packages/cli/tests/docx-html.test.ts`).
- In HTML and EPUB from the page, a page reference has the number the layout computed. In HTML and EPUB a block has the names of
  its bookmarks as `id`s, so links to them work; Word's internal bookmarks (`_Toc`, `_Ref`) and
  those in tables and kept blocks only where a link leads to them. Save As › Web Page has none.
- HTML and EPUB preserve Word cell spans, skipped columns and right-to-left blocks.
  Field links in cells follow the same address rules as other links. Markdown fills covered
  columns with empty cells and drops an all-empty heading row on import.
  Tests: `exports Word grid positions, field links and direction`,
  `drops the empty Markdown heading when a table has no header`,
  `Docs Save As keeps table spans and right-to-left blocks`.
- Word rows marked to repeat as headers export their cells as `th` in HTML and EPUB.
  Markdown table headings become repeating header rows in Word, without promoting body rows.
  Tests: `Docs exports repeating rows as headers in HTML and EPUB`,
  `Word exports all repeating header cells`, `Markdown keeps the table header row in Word`.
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
  `the bookmarks that links lead to are targets, those of tables and kept blocks too`,
  `a hidden note mark stays hidden when the text box around it is edited`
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
- `every export of … has the words of the walk` (each file in `fixtures/docs`),
  `a view that hides text, and a picture in front of or behind it, take nothing from the export`,
  `drops text, rows, cells and blocks deleted with Track Changes, index marks and field codes`,
  `every kind of node, and every content of a kept block, has its words here`,
  `… is its words in every export` (each kind), `a node that no writer knows comes out as its words`,
  `what each node draws outside the editor has no control without the mark either`,
  `every widget of the editor is marked, but for those that are of the page`,
  `every label of the stylesheet is marked, but for a list’s numbers and what is not on the page`,
  `a label the stylesheet marks as its own is not written, a list’s number is`,
  `of a page reference the number the layout computed is written, not the file’s beside it`,
  `joins a paragraph whose mark is deleted with the next one`,
  `Docs copy gives other programs nothing the editor draws of its own`,
  `a text box's editor knows every kind of node a line can hold`,
  `a kept block is written without the labels the editor draws on it, and with words it does not
draw`,
  `of a word deleted and typed again in a text box, the one that stays is written`,
  `a caption's note keeps a number of its own after a note is inserted`
  (`apps/docs/tests/export-words.test.ts`)
- `lists the notes after the text, linked with their marks, which have the numbers of the list`,
  `a note mark in a link does not cut it, and links reach their bookmarks`,
  `a mark drawn without its number, as in a caption, is written with it`,
  `a page reference has the number the layout computed`,
  `Toggle Field Codes exports the result, not the code`,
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
the text, and nothing deleted or hidden`, and the same for HTML; `Docs Export HTML from Outline view
has all the text, floating pictures and their paragraphs too`;
  (`e2e/web/docs-save-as-formats.spec.ts`): `a docx saved as md has its notes, linked with their
marks`, and the same for html
- `Docs derived exports use the real platform without save receipts or storage mutations`
