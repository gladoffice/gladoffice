<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs embedded HTML (`w:altChunk`)

A Word body can import another file with `w:altChunk`: a relationship of type
`aFChunk` points at an HTML, MHT or docx part, and Word converts it into native
content when it opens the document. Report generators use it to drop HTML into a
document. The docx engine already expands `.docx` chunks and decodes MHT; it
expands HTML and MHT chunks only where the host installs a converter
(`setAltChunkHtmlConverter`). The HTML import needs the page's DOM, so the parse
worker installs a converter that sends each chunk's HTML to the page and parses the
docx bytes the page returns: the document is parsed once, in the worker, and only the
HTML conversion runs on the UI thread. The Docs entry installs its converter with
`setDocsAltChunkHtmlConverter` (`apps/docs/src/renderer/parse-off-thread.ts`), which
serves both the worker and an inline parse.

## Showing the chunk

The Docs browser entry installs the converter on the UI thread. It reads the HTML as
Docs reads an `.html` file (`apps/docs/src/renderer/html-import.ts`):
the HTML is parsed detached (no authored node is mounted, no script runs, no
resource is fetched); scripts, styles, frames, forms and media elements are removed.
An `.html` file then becomes Markdown, which it is saved from; a chunk is never saved as
HTML, so it goes to the docx from the same document model without the step through
Markdown text, which has no colours. Only values are taken from the page: a colour is six
hex digits, an alignment one of four words. Headings, paragraphs, bold, italic,
strikethrough, links, lists, tables and `data:` images (which is how MHT chunks carry
theirs) show. Merged table cells are
shown unmerged (an `.html` file refuses them instead). Remote images are never
requested. A chunk that cannot be converted shows nothing, as before; the rest of the
document opens. The assistant's `create_document` takes the same way.

Of the page's look, what its elements name themselves is kept (`html-look.ts`): the text
colour (`style`, `<font color>`), the background of a text, of a paragraph and of a cell
(`style`, `bgcolor`), and the alignment of paragraphs, headings and cells (`style`, `align`,
`<center>`), each from the nearest element that names it; a cell's fill also from its row
and table. A box of text alone (`<div>`) is a paragraph. Black text and a white background
are the page's own and are not written; white text without a fill around it is written
black, as its fill may be in a style sheet. Style sheets (`<style>`, classes), fonts, sizes, underline and
borders are not read: they are reduced to the document's own styles.

`packages/html2docx` is not used here. It renders the HTML in a browser page, runs an
in-page extractor passed as source text and screenshots what it cannot map, which
needs a page driver (Playwright or Electron). The web app's Content Security Policy
(`script-src 'self' 'wasm-unsafe-eval'`) forbids running script text, and a web page
cannot screenshot elements.

## Saving

- A chunk whose blocks are all unchanged, in place and in order saves as the
  original `w:altChunk` element; its part and relationship stay untouched. An
  untouched document saves byte-identical.
- Editing, deleting or moving any block that came from a chunk turns the whole chunk
  into native content on save, as Word does on every save: each of its surviving
  blocks is written as ordinary paragraphs and tables, and the `w:altChunk` element
  is not written. Lists the chunk defined are added to the numbering part. The chunk's
  part and relationship go: they hold what the edit took away
  ([docs-source-roundtrip.md](docs-source-roundtrip.md), What was deleted is gone).
- A chunk kept as one block (RTF, for example) has no tracked form in a Word file: `w:altChunk` is
  not allowed inside `w:ins` or `w:del`. With Track Changes on, deleting it leaves it in the saved
  file without a mark, and moving it leaves it in both places; nothing is lost. Accept the change
  before saving to take it out. A content control takes the change on the paragraphs and rows in it.

Acceptance criteria:

- `an embedded document has no tracked form: a tracked del keeps it as it is`,
  `a tracked deletion of a content control marks the paragraphs inside it`
  (`packages/docx-engine/tests/block-revision-xml.test.ts`)
- `converts an HTML altChunk into paragraphs, lists and tables`
- `keeps data images and never requests remote ones`
- `an altChunk keeps the colours, fills and alignment its elements name`
- `an unsafe link in an altChunk is its text`
- `shows merged altChunk table cells unmerged`
- `an untouched altChunk saves byte-identical`
- `editing one altChunk block materializes the whole chunk and keeps the others`
- `deleting an altChunk block materializes the rest of the chunk`
- `a materialized altChunk list keeps its numbering`
- `Docs browser entry shows an HTML altChunk`
- `an HTML altChunk document is parsed once, in the worker`
