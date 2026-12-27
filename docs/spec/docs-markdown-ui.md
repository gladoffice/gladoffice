<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs Markdown file foundation

Docs imports Markdown through `@gladoffice/markdown-docx`, using the shared parser,
DOCX conversion and Markdown serializer. The Docs adapter has no Node, CLI, React,
file picker or network dependency. It supplies editing DOCX bytes and an enriched
Docs document; the host owns file routing, loading, dirty state, saving and recovery.

The host registers the small `MarkdownMetadata` extension with `editorExtensions`.
Metadata on existing nodes preserves Markdown containers and code language through
ordinary text edits, moves and undo. Inline code has an explicit mark. The importer
uses existing Docs headings, marks, list numbering, native tables, images and
equations. No second Markdown parser or second DOCX converter is introduced.

Supported edited round trips retain heading levels, bold/italic/strike/inline code,
links, bullet and ordered lists, nested list items and continuation paragraphs, ordered starts,
including Word exports (`Word keeps separate ordered starts and nested starts`),
blockquote content, fenced code and its language, dividers, GFM tables, image
references, embedded raster images and supported LaTeX formulas. Code keeps its fence inside the bold,
italic or link around it (`code keeps its fence inside the marks beside it`). Every path through the
shared editor (Docs, Code & Text's Word export, the CLI, e-book to Word) finds `$…$` with
the strict rule of `math-syntax.ts` that the Code & Text preview uses, so `$5 and $10` and
`Save $5 (20% off), now $20` stay text; text that would read as a formula when written
back saves with `\$`, judged on the whole run of text between other inline nodes, so a
formula split by formatting (`$**a**$`) is escaped too. A `$$…$$` block outside the LaTeX subset opens as its source and
saves as the same block for as long as its text is one formula between its `$$` marks; replaced,
emptied, split or joined with other text it saves as the paragraph it is, its `$` escaped. An inline formula outside it (`$\ce{H2O}$`) opens as its source too,
under a mark (`markdownFormula`) that saves it unescaped, as a formula, for as long as its text
is still one, whatever formatting or tracked change splits it; a cut and paste keeps the mark. A
formula right before another one or a digit saves with a space after it, since its closing `$`
would close nothing there. Code that contains backquotes saves between a longer run of them. A
row of a table reads `\|` as a plain `|` in code too, so code in a cell that holds an odd number
of backslashes before a `|` saves as `<code>…</code>` with its punctuation as references
(`<code>a&#92;&#124;b</code>`); a `<code>` element in that form, without other punctuation, is
read as code and is not raw HTML. A character reference in text, named or numeric (`&copy;`, `&#124;`,
`&nbsp;`), is read as its character, once, and saved as that character, escaped where Markdown
needs it (`\|` in a cell, `&amp;`, `&lt;`); a line break by reference (`&#10;`) is read as a
space. In code a reference stays as written. A link's address and title and a picture's address,
title and alt text are read the same way, before addresses are checked, and saved with what
Markdown needs escaped. A paragraph's text that starts like a block (`# x`, `- y`, `1. z`,
`---`, `| a`, an indent; after a line break in it too) saves with an escape and stays a
paragraph. An address in text that GFM links by itself (http, https, ftp, `www.`, e-mail) saves
without escapes (`https://x.y/a_b`), so the next reader links the same address; one that would
not read back bare (`[a]` or `&copy;` in it, inside bold text, more text right after it) saves as
`<https://…>`, and a `www.` one as a link. Fenced and
inline code keep the shared converter's monospace run formatting in the canvas.
External and
relative image references remain inert and are never fetched. The editor shows
their existing alt-text fallback; saving retains the authored reference. A link around a
picture (`[![Build](badge.svg)](https://…)`, most READMEs' badges) stays on the picture, as a mark
of its node, in every conversion of the shared parser: a save writes it back, HTML has it, and in
Word the alt text of a picture that is not embedded carries it.
This includes table cells (`table links and badge destinations survive Word`). Text and a picture in one link
save as links beside each other with the same address. Embedded
PNG/JPEG/GIF images use a data-only loader. New image bytes export as data URLs.

A line end inside a paragraph of the source (a wrapped line) shows as a line end in the canvas,
where the lines stay as the file has them, but it is no break of the text: its `hardBreak` is a
`softBreak` (`DocHardBreak`, the one place that says so), and a save writes a plain line end back,
where a forced break (two spaces, a backslash, Shift+Enter) saves as one. It stays soft through cut
and paste within a Markdown file; the agent and Word get a space, so a paragraph the agent rewrites
has no break it did not write, and in any other document it pastes as the break it is shown as. In a
list item, a task too, it is written under the item's text. Lists are read as CommonMark reads them
(the shared parser's own marked, not Tiptap's readers), so code in a numbered item keeps its indent and "A. Smith" is text.
A task is an item marked calls one, or one with nothing but the box on its first line: `[x]` as
code, in bold, as a link or escaped is text. A numbered list may start at 0, and letters or roman
numbers (`<ol type="a">` from HTML or an e-book) are written as numbers.
A wrapped line the user empties, but for a space, is not written, since a blank
line would end the paragraph, and a heading takes a space there, being one line. The space or line
end between two pictures of a paragraph is kept too.

### Source text of blocks

A save writes the file's own text of every block that is still what was read, and only the other
blocks anew, so one changed word changes one line or one paragraph.

- **What is remembered.** The parse notes on each block its text in the file (`raw`) and what
  follows it up to the next block (`gap`: blank lines and link definitions), cut by position.
  `MarkdownSource.read` holds the document as it was read, as the serializer's tree, with these
  texts, what each top-level block reads as, and the link definitions; the items of a list and the
  blocks of a quote have their texts too. It stays beside the document, never in it: undo, copy and
  paste, split, join, the assistant and the recovery copy have nothing to keep up, and no `.docx`,
  HTML or clipboard can hold it.
- **What is unchanged.** At a save the edited document's tree is compared with the one read, as data.
  An equal block is written as its source wherever it stands now, a copy too; any other block takes
  the place of the block of its kind that is missing there. A changed list, item, quote or table is
  compared in the same way inside, so only the item, inner block or table row that changed is
  written anew, with the list's own markers and spacing, the table's alignment and the code's own
  fence. Both halves of a list or quote that was split are compared with it. Indents made of tabs
  stay in the blocks that did not change; one letter in a list nested with tabs writes its nested
  indents as spaces, which mean the same.
- **Between blocks.** Two blocks that followed each other in the file keep what stood between them;
  any others get a blank line. Definitions that stood between two blocks stay there when a block is
  added or deleted beside them, and those whose place is gone go to the end of the file. A
  definition is dropped only with the last `[label]` that used it: one that had none, such as the
  comment `[//]: # (…)`, is kept.
- **A source is a proposal; the save proves it.** marked rebuilds the text of some blocks, so a cut
  can be wrong, and a source can read otherwise in a new place (an indent under a list, a fence that
  only the end of the file closes). The text with the sources is therefore parsed again: each
  unchanged block must read as it did when the file was opened, each changed one as its own text
  written without sources reads, and each definition must be there once. Empty paragraphs and the
  seam of two neighbouring lists do not count. If it does not prove right, the sources inside of
  lists and quotes are given up, and then all of them: the document is written whole, with the
  definitions at its end, which are proved in the same way. The whole form can change the bullets
  and the emphasis marks of the file, never what they mean. Definitions and comments are the
  parser's own, with all their lines; a repeated label counts too. A document that was not changed
  is the file's own text and needs no proof.
- A document the texts do not fit (another number of blocks than were read) is written anew as a
  whole, as is one that never was a Markdown file (HTML, e-books, a Word document's Save As).
  A file that mixes line ends is saved with its first kind once it is edited.

The code is `packages/markdown-docx/src/source-blocks.ts`, which loads with Markdown files only.

YAML frontmatter stays outside the editing canvas and is retained verbatim,
with the blank lines that follow it (a save adds none).
Edited files retain source text encoding, BOM and line-ending convention. The host returns the original file's
exact bytes when untouched; calling the serializer is not an identity operation.

Import and export return explicit diagnostics. Unsupported content, a missing
metadata extension or an unrepresentable edit cannot silently disappear: failed
serialization returns no replacement bytes. Warnings distinguish an image that
cannot be displayed from loss of its source reference. The host must check the
result before replacing a file. This foundation does not add the Markdown routing,
task-list launcher, slash menu, block grips or source/visual editor choice.

Acceptance criteria (test names):

- `exposes the shared Markdown document without changing conversions`
- `serializes shared Markdown documents without mounting authored images`
- `Markdown files import editable headings and inline formatting and save edits`
- `a picture keeps the link around it, to Markdown, HTML and Word`
- `Markdown files keep the link around a picture, and refuse an unsafe one`
- `Markdown files keep a wrapped line wrapped, and a forced break forced`
- `a line emptied or a heading made of wrapped lines stays one block`
- `a wrapped paragraph gets no forced break when pasted, rewritten by the agent or saved as Word`
- `a list item keeps its wrapped lines and its code at each save`
- `a line end inside a paragraph is a space in Word, a forced break stays one`
- `Markdown files preserve nested loose lists, ordered starts and task state`
- `Markdown files preserve quotes, code languages, dividers and formulas`
- `prices stay text with their dollars, and text that would read as math saves with \$`
- `a character reference in text is read as its character and saves as the same one`
- `a link address, a title and a picture alt are read without references and saved as the same ones`
- `text that starts like a block saves with an escape and stays a paragraph`
- `a bare address in text saves without escapes and reads back as the same link`
- `Markdown prices open as text and save back unchanged`
- `Markdown text that would read as a formula saves with escaped dollars`
- `Markdown with KaTeX blackboard letters opens with its formula`
- `Markdown block formulas outside the subset open as source and save`
- `Markdown block formulas save as one only while their text still is one`
- `Markdown inline formulas outside the subset open as source and save as formulas`
- `the source of a formula stays one through cut and paste`
- `neighbouring formulas, and a digit after one, are kept apart`
- `code that contains backquotes is written between longer fences`
- `code that holds a backslash and a pipe in a table cell is written as <code>`
- `Markdown code that holds a backslash and a pipe in a table cell saves and opens again`
- `Markdown files preserve table cells and inline formatting after edits`
- `Markdown files preserve inert image references without network requests`
- `Markdown files embed data images and export replacement image bytes`
- `Markdown files retain frontmatter, encoding, BOM and line endings`
- `Markdown frontmatter round trips without adding a blank line`
- `Markdown metadata survives edits, moves and undo`
- `Markdown files refuse unsupported content and missing metadata instead of dropping it`
- `Markdown files report invalid text input without creating editing bytes`
- `Markdown ordered starts are visible in the editing numbering definitions`
- `Markdown lists preserve native item splitting and newly inserted nested lists`
- `Markdown files refuse merged tables, edited image placeholders and foreign source metadata`
- `Markdown raw HTML is diagnosed while code containing HTML stays editable`
- `Markdown files keep the space between list items and reject unsafe links`
- `a document that was not changed is written as the file has it`
- `one changed word changes its line only`
- `a block keeps its source where it goes, and a new one stands between blank lines`
- `every attribute and mark a file can show is saved when it changes`
- `the texts of the blocks join up to the file, whatever marked takes for its own`
- `a definition stays where it is, and goes only with the last link to it`
- `tabs stay in the items and code that did not change`
- `a definition of several lines is kept with all of them where its place is gone`
- `a definition whose line also stands in a code block is kept`
- `a list that marked reads into the quote before it is not joined to its text`
- `where no source proves right the file is written whole, with its definitions once`
- `a list or quote split by a paragraph keeps the source of both halves`
- `the items of a numbered list keep counting`
- `any edits of a file read back as what was edited, wherever its cuts are`
- `only a box the reader calls one makes a task`
- `a list may start at 0, and lettered lists are written with numbers`
- `a save changes nothing but what was edited, through undo, moves, copies and paste`
- `the source of a Markdown file is not in its document`
- `Markdown files preserve list toggles and diagnose unsupported structure edits`

## Host integration

`renderer/markdown-files.ts` exports:

```ts
importMarkdownFile(bytes: Uint8Array): Promise<MarkdownImportResult>
exportMarkdownFile(document: JSONContent, source: MarkdownSource): Promise<MarkdownExportResult>
```

Import succeeds with `{ ok: true, docxBytes, parsed, document, source, diagnostics }`.
Export succeeds with `{ ok: true, bytes, markdown, diagnostics }`. Either can return
`{ ok: false, diagnostics }`, which has no replacement bytes. Diagnostics contain
`code`, `severity` and a document `path`. `source` contains a document identity,
verbatim frontmatter, encoding, BOM, newline convention and persistent warnings.
It is serializable and belongs to one document. Add `@gladoffice/markdown-docx` to the
Docs workspace dependencies when integrating this adapter.

Register `MarkdownMetadata` from `renderer/markdown-metadata.ts` as an additional
extension for the existing Docs schema. The host must set the enriched document after initializing the
existing DOCX numbering, styles, page and source state. It must serialize the
current editor document directly, retaining metadata, rather than reparsing a
saved DOCX before Markdown export. Source metadata must remain associated with
that document and must not be borrowed from another open file.
Conversion and metadata initialization are part of loading: establish the clean
editor snapshot after setting the enriched document, and ignore completion from
an obsolete open request. Opening Markdown alone must not dirty the source file.

The host preserves the original `.md` bytes and file identity separately from the
temporary editing DOCX. Successful Markdown save adopts the shell's returned file
identity. Exporting DOCX remains a separate derived-file action. Diagnostics use
stable codes; any later user-facing strings follow the delegated translation rule.

## Limits and diagnostics

- Task items use editable checkbox glyphs and retained task metadata. This block
  adds no new task toolbar or task-specific Enter behavior. Removing the marker
  returns `edited-task-marker`; it never silently turns the task into prose.
- Existing nested list depth is retained. Changing an imported item's depth
  without updating the flattened container metadata returns `changed-list-depth`.
  Native item splitting, newly inserted nested lists and bullet/ordered/plain
  toggles are supported. Changing a code block into another node kind returns
  `changed-block-kind` until an explicit Markdown block-style command updates its
  metadata as well.
- Raw HTML outside literal code returns `unsupported-html`. This conservative
  gate also covers HTML-only table features and comments. It avoids the shared
  parser silently dropping unsupported HTML elements. Source editing remains
  the host's fallback; no HTML renderer is added here.
- Merged cells and multi-paragraph table cells return `unsupported-table`.
  Unsupported document/inline node kinds, marks or formulas also return errors.
  Markdown has no representation for Word page geometry or arbitrary font and
  paragraph styling; the adapter preserves the supported semantic content.
- Remote, relative and unsupported image formats retain their source reference
  with an `image-not-embedded` display warning. Inline images inside lists or
  cells use a marked alt-text placeholder; editing that placeholder returns
  `edited-image-placeholder`. The image reference can never silently disappear.
  A picture without alt text shows the word for a picture in the interface language
  (`ribbonPicture`, "Image"), never its URL: a `data:` URL showed as a line of base64
  (decided under the owner's delegation, 2026-11-12); the file keeps the picture as it was.
  Test: `a cell picture shows its alt text or the word Image, never its data: URL, and saves
unchanged` (`apps/docs/tests/markdown-files.test.ts`).
  Raster decoding requires browser `createImageBitmap`; failure uses the same
  inert reference fallback. Top-level replacement images export their new bytes.
- The temporary DOCX is an editing substrate, not the Markdown source. Serializing
  and reparsing it loses Markdown metadata. Recovery must retain the enriched
  document and its `source` together, or serialize Markdown and reopen it.

## Markdown session lifecycle

`web/markdown-session.ts` owns the Markdown source file and its clean document
snapshot independently of the temporary DOCX used for layout. Its port initializes
prepared DOCX bytes, parsed state and the enriched document atomically. The native
controller keeps initialization under its loading guard and establishes its clean
snapshot after schema normalization. It checks the supplied `isCurrent` guard at
async boundaries, before replacing content and before completing streaming.
`MarkdownMetadata` must be registered before constructing that controller.

The session reads the live enriched JSON for each capture; it never reparses DOCX.
A document equal to the last persisted snapshot returns the exact original or last
saved Markdown bytes, including encoding, BOM, line endings and syntax. Undo back
to that snapshot is clean. Edited captures call the existing Markdown adapter.
They leave the baseline unchanged until the host confirms successful persistence.

Each successful capture returns an opaque receipt. The host retains that receipt
alongside the exported file while the platform saves it, and passes both the
platform's returned file and the receipt to `adoptSaved`. Adoption verifies exact
bytes, session ownership and receipt order. Save As adopts the returned source ID,
name and metadata while retaining the editing DOCX identity. Edits made after the
captured snapshot remain dirty. A background capture cannot replace or invalidate
an earlier save receipt. Failed or cancelled persistence never calls adoption.

Recovery uses the same Markdown capture and reopens the resulting `.md` through
the importer. Source metadata and enriched JSON remain available together through
a copied session snapshot for callers that need to inspect the current state.
The existing recovery pipeline only stores routed `OfficeFile` bytes, so this block
does not invent an internal JSON envelope disguised as Markdown.

What a text format (.txt, .md, .html) cannot hold is in a Word copy, `<name>.docx`, marked
`asNew`: it comes back as a new Word document, whose Save never writes over the text file
(shell.md, Restore). That is
the case when the export is refused with diagnostics, when something outside the text was edited
(page, header, notes, styles…), and when a kind of formatting the opened file had none of is lost
by the export, as a paragraph centred in a .md is, with no diagnostic. A block with such a kind is
exported and read again, once for each kind; the whole file never is, which takes seconds from
about 100 KB on. This is asked before the copy is written, so a long document is not written twice. Typing alone, and any
formatting the format has a form for, keep the copy in the file's own format. The Word copy does
not hold a .md's frontmatter, which stays in the file itself.

Opening a newer source or disposing invalidates pending conversion, initialization
and serialization. Captures that overlap adoption also become stale, so background
recovery cannot publish the previous file identity after Save As. The port must
honor its initialization guard; the helper cannot undo side effects in an external
controller that ignores it. Rejected conversion/serialization promises propagate
for current requests, while obsolete failures return a stale result.

Lifecycle acceptance criteria (test names):

- `Markdown sessions keep source identity and exact bytes separate from editing DOCX`
- `Markdown sessions serialize live metadata and reopen recovery as Markdown`
- `Markdown sessions restore original bytes after undo to the clean snapshot`
- `Markdown sessions adopt saved identity without cleaning later edits`
- `Markdown background captures preserve an earlier save receipt`
- `a recovery copy of %s holds formatting its format cannot, as a Word document`, `a Markdown
recovery copy stays Markdown while Markdown holds every edit`, `a page colour given to a Markdown
document is in its recovery copy`, `formatting a Save as Markdown dropped is in the next recovery
copy` (`native-derived-document.test.ts`)
- `Markdown sessions reject mismatched, foreign and out-of-order save receipts`
- `Markdown sessions refuse unsupported saves and recovery without changing the baseline`
- `Markdown sessions ignore imports superseded before initialization`
- `Markdown sessions guard initialization superseded by a newer open`
- `Markdown sessions ignore serialization superseded by opening or Save As`
- `Markdown sessions invalidate pending work on disposal`
- `Markdown sessions require metadata and a settled current editor before capture`
- `Markdown sessions propagate current failures and suppress obsolete rejections`

### Session API and host wiring

```ts
const markdown = createMarkdownSession({
  initializeDocx: (input) => controller.initializeDocument(input),
  readDocument: () => (controller.editor.isDestroyed ? null : controller.editor.getJSON()),
})
await markdown.open(sourceFile)
// After a user transaction, publish markdown.dirty instead of the DOCX baseline.
const capture = await markdown.serialize()
if (capture.ok) {
  // Keep this receipt paired with this exported file across the platform save.
  const saved = await platform.files.save(capture.file, { saveAs })
  markdown.adoptSaved(saved, capture.receipt)
  context.onDirty(markdown.dirty)
}
```

`open` returns `{ ok: true, diagnostics }` or a failure. `serialize` returns
`{ ok: true, file, receipt, diagnostics }` or a failure. Failures have
`{ ok: false, reason, diagnostics }`, where `reason` is `diagnostics`, `stale`,
`disposed` or `not-ready`. No failure contains a file or a save receipt. Current
unexpected errors reject the promise. The host handles diagnostic presentation and
must not send success to the shell for a failed result.

`adoptSaved(file, receipt)` returns whether adoption succeeded; it does not write a
file or update the canvas. Receipts are opaque in-memory objects owned by this
session, not serialized tokens. The split `EditorHandle.save` / `saved` host keeps
captures paired by their exported bytes and source file identity; it must not use a
single last-receipt variable that background recovery can replace. Only acknowledge
the matching save capture. Captures outstanding across adoption are obsolete and
must be captured again before a further save.

`dirty` compares the current document to the persisted snapshot. `dispose()`
invalidates work; it does not destroy the controller, which remains host-owned.
The optional second factory argument injects the existing import/export adapter
for controlled lifecycle tests; production uses the shared adapter by default.
