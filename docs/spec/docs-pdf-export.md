<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs PDF and page-image export in the browser

File › Export PDF and File › Export Pages as Images… write real files from the
document's laid-out pages (DOCS-307, DOCS-309). The page preview's Export PDF button
runs the same PDF export from the open preview. A browser has no `printToPDF`, so
Docs builds the PDF bytes itself; `window.print()` stays the Print route
and is never used for an export.

## Pages

Every PDF comes from the pagination preview's sheets (`.pv-page`), the same pages
Print uses. When the preview is closed, Export opens it (the existing deferred-export
path), waits for its sheets and then renders them; closing the preview while the
export waits or renders cancels it.

- One PDF page per sheet, in document order. Each PDF page has that sheet's own paper
  size and orientation (CSS px × 0.75 pt), so sections with different paper sizes or
  orientations keep them in one file. Margins, columns, headers and footers (with
  their page numbers and first/even variants), notes, tables, images, shapes,
  watermarks and borders appear as laid out in the preview.
- Each sheet is copied into an invisible holder inside the preview, so neither the
  editor nor the visible preview changes during an export. Editor-only chrome that
  the print stylesheet hides (section-break and protected-block labels, content-control
  boxes, page-break bands, header and footer guide lines, resize handles and anchor
  markers) is hidden in the copy too;
  the sheet's on-screen page number is removed.
- The page is a picture of everything but its text (`modern-screenshot`'s
  foreignObject SVG, drawn at 192 dpi into a JPEG, on white in either theme, by
  `@gladoffice/pdf-text`'s `pagePicture`, shared with Sheets: the SVG is decoded in the
  app's own document and drawn again until two drawings agree, so the picture's web
  fonts have loaded). The text is drawn over it as real PDF text with
  `@gladoffice/pdf-text`: selectable, searchable and sharp at any zoom, each word placed
  and scaled to where the browser laid it out. Only words that show on the page are
  read: text outside the sheet or cut away by an overflow clip is neither drawn as text
  nor found by search. Each face is embedded once per file, cut by hb-subset to the
  characters the document draws. Text no embedded face can draw, rotated or vertical
  text and text inside SVG stays in the picture.
- Hyperlinks (`http:`, `https:`, `mailto:`) become PDF link annotations over the
  linked words.

## Faces

Before the pages are read, the export asks `sfntBytes` (`@gladoffice/fonts`,
docs/spec/fonts.md) for the document's own families that the sheets draw: an GladOffice
font (one Docs draws in its own face, not a calibrated stand-in) or a device font the
user has already granted Local Font Access to (never a prompt), at the weight drawn
(regular or bold; a device font's italic cut for italic text), cut to the characters
drawn in it. Each subset the answer gives is a face of its own. Text in such a family
is real text in that face. GladOffice fonts have no italic cut: the browser slants the
upright face, and the PDF draws that text upright in it.

Every other family keeps the metric-compatible faces: the app's own TTF files, fetched
from our origin only when a page needs them; the build ships one copy of each, shared
with Sheets and the PDF editor. Each family in an element's computed `font-family`
maps to a face family, in order:

| Document family                                                   | Embedded face          |
| ----------------------------------------------------------------- | ---------------------- |
| An GladOffice or granted, embeddable device font                     | that font (subsets)    |
| Calibri, Carlito, Aptos (and their `GO` aliases)                  | Carlito                |
| Cambria, Caladea                                                  | Caladea                |
| Courier New, Consolas, Menlo, Liberation Mono, monospace          | Liberation Mono        |
| Arial, Helvetica, Liberation Sans, Segoe UI, Century Gothic, sans | Liberation Sans        |
| Times New Roman, Liberation Serif, Georgia, Garamond, serif       | Liberation Serif       |
| CJK families (Noto Sans/Serif CJK, DengXian, YaHei, SimSun, …)    | GladOffice Noto Sans SC   |

The CJK face is the GladOffice Noto Sans SC through `sfntBytes`, cut to the document's
characters from U+2E80 up (one subset per file of the family the text touches), not a
bundled TrueType file. Bold and italic pick the matching style; a face without one is
drawn with synthetic bold. After the document's own families come Carlito, Liberation
Sans, then Noto Sans SC (which also draws kana and traditional characters); each word
uses the first face that has all its characters. A word no single face draws (CJK text
across Noto Sans SC's files) is split where the face changes (`@gladoffice/pdf-text`). A
word is the run of letters the browser laid out on one line in reading order: a word
wrapped in the middle is two words, and right-to-left text is placed letter by letter.
Hangul and other scripts without a face stay in the picture.

A document family whose text is drawn in another face because no bytes were available
(no Local Font Access, a license that forbids embedding, a calibrated stand-in, an
unsupported browser) is named in the export's status notice.

## Destinations and lifecycle

The export belongs to the editor and document generation that started it. The bytes
are complete before a destination is requested and go through
`EditorContext.exportFile` when supplied, otherwise `platform.files.export`, named
`<stem>.pdf`. Closing or replacing the document, or closing the preview, while pages
render cancels the export before any destination is requested; a result that arrives
after that is ignored and publishes no status. A cancelled destination reports "PDF
export canceled" without a fallback. Exports never create save receipts, rename the
source, touch recents or recovery, or change dirty state or undo history. A second
export while one runs, or while a Print job holds the preview's sheets, reports that
an export is in progress.

Export Pages as Images renders the same PDF in memory (it is never written), draws
each page with PDF.js at 192 dpi into a PNG named `<stem>-NN.png`, and requests one
destination: the PNG itself for a one-page document, otherwise `<stem>-pages.zip`
with every page in order.

Everything loads only when the user exports: `pdf-lib`, fontkit, `modern-screenshot`,
the hb-subset wasm, the WOFF2 decoder, the faces, PDF.js and the ZIP writer. Nothing is added to the
initial bundle and there are no third-party requests.

## Code path

`file-actions.ts` renders every sheet of the preview not marked `pv-print-skip`, each
at its own size, in one pass (`web/pdf-export/render.ts`), so each face is embedded
once. The PDF bytes go straight to the host's `exportFile`; Export Pages as Images
takes the same bytes in memory, draws the PNGs and hands one PNG or ZIP to
`exportFile`. No file name, base64 string or staging name stands in for the bytes.

## Acceptance tests

Unit (`apps/docs/tests/docs-pdf-export.test.ts`, `apps/docs/tests/document-commands.test.ts`):

- `Docs PDF faces map Office families to metric-compatible self-hosted faces`
- `Docs PDF faces fall back through Carlito, Liberation Sans and Noto CJK`
- `a PDF export writes GladOffice-font text as real text in that font`
- `an export without a font's bytes names the font in its notice`
- `the Docs PDF CJK fallback comes from the GladOffice Noto Sans SC subsets`
- `Docs PDF pages keep each sheet's paper size and orientation`
- `Docs PDF export writes rendered bytes through the shell export without save receipts`
- `Docs PDF export returns cancellation without fallback`
- `Docs PDF export drops renders whose document closed or changed`
- `Docs PDF export ignores a document replaced while its content loads`
- `Docs page-image export renders the PDF in memory and writes one PNG or one ZIP`
- `Docs browser PDF export renders preview pages in one pass and opens the preview first`
- `Docs File menu offers Export PDF and Export Pages as Images when the host can`

Unit (`packages/pdf-text/tests/page-dom.test.ts`):

- `reads only the words visible on the page and hides only those`
- `a word the browser wraps in the middle is read as two pieces`
- `right-to-left text is read letter by letter, each with its face`
- `draws the page picture in this document until two drawings match`
- `a word no single face draws is split where its face changes`

Browser (`e2e/web/docs-pdf-export.spec.ts`, Chromium):

- `Docs File › Export PDF writes mixed-paper pages with real text, fonts, images and links`
- `Docs File › Export PDF cancelled at the destination writes nothing`
- `Docs closing the document during PDF export writes nothing`
- `Docs File › Export Pages as Images writes one 192 dpi PNG per page`

Browser (`e2e/web/docs-print.spec.ts`, Chromium):

- `Docs preview browser keeps rich page content, exports a PDF and prints`
