<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs PDF and page-image export in the browser

File › Export PDF and File › Export Pages as Images… write real files from the
document's laid-out pages (DOCS-307, DOCS-309). The page preview's Export PDF button
runs the same PDF export from the open preview. A browser has no `printToPDF`, so
Docs builds the PDF bytes itself; `window.print()` stays the Print route
and is never used for an export.

## Progress (owner decision, 2026-11-12)

Export PDF and Export Pages as Images follow shell.md, Long actions give immediate,
visible progress:

- The click sets the status at once ("Exporting PDF…" or "Exporting images…"), before
  the export waits for the document's content or the preview, and marks the export busy.
  While a PDF or page-image export runs, the preview's Export PDF button is
  `aria-busy="true"` and the preview's toolbar shows the status line (`role="status"`) in
  place of its hint, so the progress is never hidden under the preview. Each page drawn
  updates it: "Exporting PDF… page {n} of {total}" or "Exporting images… page {n} of
  {total}"; the images export then says "Exporting {count} images…" while it encodes them.
- A request while one of these exports runs (the preview's Export PDF, File › Export PDF
  or File › Export Pages as Images again) joins the running export: it starts nothing new
  and settles with it. Before 2026-11-12 the preview's button returned silently while the
  menu's export rendered.
- Closing the preview (Close or Esc) while an export runs keeps the export going: the
  preview hides at once but stays laid out (`visibility: hidden`) until the export ends,
  then closes; the progress shows in the status bar, which the hidden preview no longer
  covers. Opening the preview again meanwhile shows it again. Replacing or closing the
  document still cancels the export (docs-export-lifecycle.md).
- File › Export PDF and File › Export Pages as Images open the pagination preview when it
  is closed, because the pages come from it, and close it again when the export ends (written,
  cancelled or failed), so the user is back in the editor with the File menu reachable.
  A preview the user had open stays open (td-docs finding F4, 2026-11-19).
- When the export outlasts the click's user activation, the shell's "Your file is
  ready" dialog asks for one click (shell.md, Long actions); its Save file button is
  focused.

Acceptance (`e2e/web/docs-export-progress.spec.ts`; the progress tests need CPU
throttling and run in Chromium only, the others in every engine): the tests listed in shell.md, Long actions, and
`Docs File menu exports each write a file of their own type` (PDF, page images, both
HTML formats, EPUB). Unit (`apps/docs/tests/docs-pdf-export.test.ts`):
`a second export request joins the running one and starts nothing new`,
`an export reports each page in the words of the running export`,
`File › Export PDF closes the preview it opened once the export ends, and leaves one the user opened`.

## Pages

Every PDF comes from the pagination preview's sheets (`.pv-page`), the same pages
Print uses. When the preview is closed, Export opens it (the existing deferred-export
path), waits for its sheets and then renders them; closing the preview while the
export waits or renders hides it until the export ends (Progress above).

- One PDF page per sheet, in document order. Each PDF page has that sheet's own paper
  size and orientation (CSS px × 0.75 pt), so sections with different paper sizes or
  orientations keep them in one file. Margins, columns, headers and footers (with
  their page numbers and first/even variants), notes, tables, images, shapes,
  watermarks and borders appear as laid out in the preview.
- **Every word stands on one sheet, once.** The pages are measured on the editor's canvas,
  whose column is as wide as the widest section needs, and each sheet shows a window of a
  copy of the document. The copy is therefore laid out at the canvas's column width on every
  sheet, whatever the width of the sheet's own section: laid out at the section's width, a
  box that stood beside a float on the canvas dropped below it, and the lines after it slid
  out of every window (until 2026-12-24 a portrait page next to a landscape one could lose
  its last paragraphs). Every top-level block, one of no height too (a
  picture in front of the text), has the width and the margins of its own section
  (`--doc-content-w`), and what is placed in it or beside it is placed against those, on the
  canvas and on the sheet, whether the section is narrower or wider than the canvas. On the
  canvas a floating picture or text box moves there by `left` and `top`, not by a transform,
  so it stays over or under the paragraphs beside it.
- **Print measures in Print Layout.** The preview measures the canvas, so while it is open the
  canvas is in Print Layout, whatever view the document is in; the view comes back when it
  closes. It takes the page gaps off the canvas to measure it; closing it, however it closes, lays
  the canvas out again, with its gaps:
  `Docs has its page gaps again after the Print dialog, closed or printed`.
  The dialog's small page is the printed one drawn smaller (`transform`), never laid out again at
  the small size (`zoom`): its lines would break elsewhere and its last row would be cut
  (`Docs Svelte print fits source pages and validates all current and custom ranges`).
- Every sheet paints the document's page colour, including `w:background` in an
  opened DOCX, in both the preview and the PDF copy. Text-relative page borders
  measure `w:space` in points (at most 31) to the border's inner edge. A header
  above the body extends the bordered text area to the header distance, and a footer
  below it extends the area to the footer distance (Word surrounds both by default).
  In `21-page-borders-watermark.docx`, Word paints both pages `#FBF8EF`; section 2's
  outer border edges are approximately 25.56 pt from the top, 67.10 pt from the
  left, 66.98 pt from the right, and 62.06 pt from the bottom (the existing CSS
  line-style approximation may differ by 0.3 pt).
  Other known limits: asymmetric thick/thin strokes use CSS `double`; the continuous
  editor canvas still uses the first section's border overlay for all pages.
- Blank sheets inserted for odd/even section parity count toward pagination but have
  no header or footer, including images; an ordinary empty page keeps its strips.
  Acceptance: `Docs parity blanks omit headers and footers while preserving ten pages`.
- Each sheet is copied into an invisible holder, so neither the
  editor nor the visible preview changes during an export. The holder hangs from the
  editor document's body, outside the app: the sheets' rules do not depend on their
  ancestors (the copy's computed styles match the sheet's), while a holder inside the
  preview made Chromium restyle every sheet (about 120,000 elements in a 38-page
  document, through the editor's `:has()` rules) on each change to the copy
  (`the PDF copy holder sits outside the app, so a copy never restyles the preview`).
  Each sheet holds much of the document; the copy keeps only the blocks near its page,
  with spacers for the rest. Which blocks to keep, and where they sit, is measured on the
  sheet itself, which the preview has laid out already, and the copy is pruned before it
  joins the holder (measured on the copy, the whole document it held was laid out again
  for every page). Each spacer is then adjusted, top down, until the next
  kept block sits where it was (a spacer after a picture block landed a pixel or so
  off); only a copy whose blocks still moved keeps the whole document
  (`a PDF copy keeps only the blocks near its page when a spacer lands a pixel off`).
  Editor-only chrome that
  the print stylesheet hides (section-break and protected-block labels, content-control
  boxes, page-break bands, header and footer guide lines, resize handles and anchor
  markers, and the display equation's Edit button) is hidden in the copy too;
  the sheet's on-screen page number is removed. The copy then waits for the font faces
  that are loading in the editor's document (each face's own `loaded`, at most 10 s, and
  once per export for a face that does not come: `the PDF copies wait once for a face that
never settles`),
  never for `document.fonts.ready`: WebKit keeps that font set "loading" with no face
  loading, which held one page 30 s to several minutes (`the PDF copy waits only for
faces that are loading`, `the PDF copy stops waiting for a face that never settles`).
  WebKit (26.5) also gives a face it is still fetching the status "error" (at once with
  `font-display: swap`, after 3 s with `block`), so an "error" face counts as loading until
  its `loaded` rejects, which a face that failed does at once (2026-12-23; `the PDF copy
waits for a face that reads as an error until it has failed`; `e2e/web/late-fonts.spec.ts`:
  `a Docs PDF made while a font is on its way draws its text at that font's widths`).
- The page is a picture of everything but its text (a foreignObject SVG of the copy,
  drawn at 192 dpi into a JPEG, on white in either theme, by `@gladoffice/pdf-text`'s
  `pagePicture`, shared with Sheets: the SVG is decoded in the app's own document and
  drawn small, at a quarter of the picture's resolution, until two drawings agree, so
  the picture's web fonts have loaded; then the page is drawn once at full size). The SVG
  holds the copy's own markup, styled by the editor document's stylesheets
  (`@gladoffice/pdf-text/page-svg`, which Sheets' Export PDF uses too): their rules are read once per export, `@media` blocks decided in the
  editor's window (the picture's own viewport is the page) and `@font-face` rules left
  out (the picture carries its own faces, Faces below). Each page carries only the rules
  whose last compound's classes, ids and element name all occur on that page (about 50 of
  the 270 KB in `27-long-document.docx`). The copy's wrapper carries the holder's
  inherited values and the app's tokens, so the copy resolves them as it does in the
  holder. Pictures and CSS `url()`s go in as data URLs, each fetched once per export, and
  only from our own origin (blob: and data: included); any other URL is left out. No
  element's computed style is read for the picture (`a page picture reads no computed
style per element: the stylesheets go in once`, `a page picture carries only the rules
that can match its page`, `a page picture decides @media rules in the editor's window`,
  `a page picture fetches each picture once per export, as a data URL`, `a page picture keeps
a drawing in a data URL whose own gradient is a url(#id)`). Until 2026-11-10
  `modern-screenshot` copied every element's computed standard properties into the SVG:
  hundreds of property reads per element of every page, most of the export's time.
  The Home tab's Style gallery measures the ribbon only when its cards change, not on
  every new format state: during the export each new format state re-measured it, a
  forced layout of the ribbon each time, about 2 s of the export in that document
  (`Style gallery does not measure the ribbon again when a new format state keeps its
cards`). The text is drawn over it as real PDF text with
  `@gladoffice/pdf-text`: selectable, searchable and sharp at any zoom, each word placed
  and scaled to where the browser laid it out. The gap `text-autospace` adds between an
  ideograph and a Latin letter or digit (Chromium adds 1/8 em to the advance of the
  character before the boundary) is not part of that character's word, so neither is
  stretched (the row numbers in the table cells of pagination corpus 05 came out a
  quarter wider). Visible spaces are written explicitly, so copying text does not
  depend on a PDF reader inferring gaps between words.
  The PDF text shows what the page shows (`packages/pdf-text/tests/text-style.test.ts`):
  `text-transform` is drawn in the case shown, in the language of the text (a Turkish i, a
  Greek final sigma): all caps, lowercase, and capitalize, which raises the first letter of
  each word (`don't` is one word, and so is a word across two styles) and leaves the others
  (`capitalized and lowercase text is drawn in the case the page shows`). One function does
  it for every export that draws text itself, the SVG and Word exports of a design included
  (`@gladoffice/platform/text-case`). And small caps draws lowercase letters as capitals at 70% of the size, Chromium's
  synthetic small caps (`All caps and small caps text is drawn in the case the page shows`);
  letter spacing is PDF character spacing, so expanded or condensed text keeps its glyph
  shapes instead of being stretched to its width (`letter spacing is drawn as character
spacing, not as wider glyphs`); the text fill colour (`-webkit-text-fill-color`, WordArt
  fills) and outline (`-webkit-text-stroke`: WordArt outlines and the Outline text effect,
  whose fill is transparent) are drawn as PDF fill and stroke, and the picture hides the
  stroke too (`text fill and outline colours are drawn, hollow outline text stays hollow`);
  the hyphen the browser draws at an automatic (`hyphens: auto`) or soft-hyphen line break
  ends that line's word (Chromium reports its box with the letters on both sides of the
  break; `a hyphen drawn at an automatic or soft-hyphen line break stays in the PDF text`);
  the ancestors' `opacity` multiplies the text's alpha, and text under `opacity: 0` is not
  read (`a parent's opacity fades its text, and fully transparent text is not drawn`).
  Only words that show on the page are
  read: text outside the sheet or cut away by an overflow clip is neither drawn as text
  nor found by search; a line box whose vertical middle lies outside the page window
  or its clip does not show either: the next page's first line can reach into the
  window by a pixel or two where the face's box is taller than the line's share above
  the baseline (pagination corpus 09, SimSun at 1.15 lines: 1.2 pt of the fortieth line's
  box inside a 39-line page, no ink in it, found twice by search), and less than half a
  line in a clipped box is not legible text. A word an overflow clip cuts keeps only its characters inside the clip
  (a table-of-contents leader runs far past its cell; drawn whole, its text overlapped
  the page number). Each face is embedded once per file, cut by hb-subset to the
  characters the document draws. Text no embedded face can draw, rotated or vertical
  text and text inside SVG or MathML stays in the picture; the export handed back to the
  command line names it (`pictureTexts`; conversions.md, Export front door).
- Equations (MathML, inline and display) are drawn by the browser into the picture as
  they show on screen: radical signs, fraction bars, stretched delimiters and the piecewise
  brace sit where the preview puts them. Their characters are not read as PDF text,
  because hiding them would wrap each token's text in a span and MathML lays a token
  with element children out again (radicals and fraction bars moved, scripts dropped).
  Delimiters stretch only in a math font with a MATH table: the equation font stack is
  Cambria Math, then STIX Two Math, which GladOffice serves itself (fonts.md, The math
  font). A page whose equations name it carries the STIX Two Math face whole in its
  picture's fonts (a WOFF2 face otherwise goes in only for non-Latin text; the bundled
  metric-compatible faces, which the page draws from WOFF2, go in cut from their TrueType
  files: fonts.md, Bundled metric-compatible faces), so the brace grows in
  the PDF as on screen (`a page picture with an equation carries the math font whole`).
- The line-box strut faces (`GladOffice Grid Strut`, `GladOffice Strut …`; Docs line
  boxes, docs/spec/docs-layout-fields.md) go into the picture's fonts whole: they draw
  no character, so cutting them to the document's characters left them out, and the
  picture laid CJK lines out taller than the page (27 px instead of 24 for 12 pt SimSun
  at 1.15 lines). The text of a long paragraph then slid down the picture and lines of
  the previous page, which are not hidden, showed in it (`09-large-paragraph.docx`,
  pages 2 to 5). They are known by name: WebKit drops `ascent-override` from their rules,
  but its page lines still have the blank face's own height.
- Hyperlinks (`http:`, `https:`, `mailto:`) become PDF link annotations over the
  linked words, on the page that shows them only: a sheet also holds hidden copies of the
  pages beside it (`a link is on the sheet that shows its words, a note or a box outside the
text too`). Links and bookmarks ask the rule the page's words are read by (`lineShows`,
  `@gladoffice/pdf-text`).

## Faces

Before the pages are read, the export asks `sfntBytes` (`@gladoffice/fonts`,
docs/spec/fonts.md) for the document's own families that the sheets draw: a GladOffice
font (one Docs draws in its own face, not a calibrated stand-in) or a device font the
user has already granted Local Font Access to (never a prompt), at the weight drawn
(regular or bold; a device font's italic cut for italic text), cut to the characters
drawn in it. Each subset the answer gives is a face of its own. Text in such a family
is real text in that face. GladOffice fonts have no italic cut: the browser slants the
upright face, and the PDF draws that text upright in it.

Every other family keeps the metric-compatible faces: the app's own TTF files, fetched
from our origin only when a page needs them; the build ships one copy of each, shared
with Sheets and the PDF editor. The screen draws the same faces from their WOFF2
siblings (fonts.md, Bundled metric-compatible faces), so the TrueType files are
downloaded only by an export. Each family in an element's computed `font-family`
maps to a face family, in order:

| Document family                                                   | Embedded face           |
| ----------------------------------------------------------------- | ----------------------- |
| A GladOffice or granted, embeddable device font                   | that font (subsets)     |
| Calibri, Carlito, Aptos (and their `GO` aliases)                  | Carlito                 |
| Cambria, Caladea                                                  | Caladea                 |
| Courier New, Consolas, Menlo, Liberation Mono, monospace          | Liberation Mono         |
| Arial, Helvetica, Liberation Sans, Segoe UI, Century Gothic, sans | Liberation Sans         |
| Times New Roman, Liberation Serif, Georgia, Garamond, serif       | Liberation Serif        |
| CJK families (Noto Sans/Serif CJK, DengXian, YaHei, SimSun, …)    | GladOffice Noto Sans SC |

The CJK face is the GladOffice Noto Sans SC through `sfntBytes`, cut to the document's
characters from U+2E80 up (one subset per file of the family the text touches), not a
bundled TrueType file. For missing SimSun, the four curly quotes below U+2E80 use
Noto Serif SC, matching the full-width quotes in the layout fallback
(`missing SimSun keeps the layout width of Chinese quotation marks in the PDF`).
Bold and italic pick the matching style; a face without one is
drawn with synthetic bold. After the document's own families come Carlito, Liberation
Sans, then Noto Sans SC (which also draws kana and traditional characters); each word
uses the first face that has all its characters. A word no single face draws (CJK text
across Noto Sans SC's files) is split where the face changes (`@gladoffice/pdf-text`). A
word is the run of letters the browser laid out on one line in reading order: a word
wrapped in the middle is two words. East Asian letters keep their shape where the browser
fitted them into the line: a full-width mark it trimmed to half its square is drawn whole,
its blank half over its neighbour (`a full-width mark the browser trimmed to half its square
keeps its shape`), a curly quote the page shows a whole or half square wide stands at its side
of the square also when a Latin face draws it (`a Latin quote for a full-width one stands where
the page shows its ink`), and the room of a justified line goes between the letters (`justified
Chinese has its room between the letters, not in wider letters`; until 2027-01-01 both were
squeezed or widened). Emphasis marks are no text: they stay in the page picture (`the picture
keeps the emphasis marks of text it hides`). RTL runs are bidi-resolved and shaped before
embedding, with their original Unicode text preserved (fonts.md, Script fallback).

Hebrew is drawn by Liberation Sans. Arabic, Thai, Devanagari and Hangul come last, in the
script fallback every editor shares (`scriptFaces`, `@gladoffice/fonts`; fonts.md, Script
fallback, Docs and Sheets PDFs), so their words are real text whatever font laid them out
on the page. They stand on the baseline of the text's own font, whose line box the browser
reports (`FaceSource.fallback`; `a word in a fallback face stands on the baseline of its own
font`). Text in a script without a face (Bengali, Tamil, emoji) stays in the picture, its
whole text node with it.

A picture's subset claims only the characters its page rule claims (`a page picture's CJK
subsets claim only the characters of the page's own rule`). A line takes its height and
baseline from the first face with a space: a CJK subset that claimed it made lines of
Mangal or Leelawadee UI, and mixed lines, 2 px taller in the picture, and everything below
slid down against the text (`26-mixed-scripts.docx`, table borders through the last rows).

The page pictures replace the large bundled CJK faces with subsets of the same
fallback (`picture-fonts.ts`), so the export cuts it once and shares it
(`cjkFallback` in `export-fonts.ts`): the text's characters are cut first, a picture's
request cuts only characters not asked for before, and each answer carries just the
characters asked. The subsets are slightly larger than a cut per request (the picture
stylesheet of the measured document grew 4.5%, from 2.14 to 2.24 MB); the PDF itself
is unchanged, since its faces are cut again to the drawn characters.

Measured on 2026-10-14 (the shared Linux development box, Chromium, Vite dev server,
three runs each, wide spread from other load): 23 A4 pages of Chinese and Japanese
text (interface strings and a glossary; 5,332 + 4,557 characters, 1,388 distinct CJK
characters), East Asian fonts SimSun and MS Mincho. The text's cut decodes and
subsets 76 of Noto Sans SC's files: 3.8–8.8 s (one run 26 s). Before sharing, each of
the three large-CJK-face rules the sheets named cut 1,315 characters from 32 files
again: 1.5–2.7 s per export. Now one extra cut of 112 characters (ASCII and
punctuation, 7 files) takes 0.2–0.9 s and the other requests 1–3 ms. A whole export
took 45–113 s, mostly the page pictures.

A document family whose text is drawn in another face because no bytes were available
(no Local Font Access, a license that forbids embedding, a calibrated stand-in, an
unsupported browser) is named in the export's status notice.

## Speed

Budget: the 38-page `fixtures/docs/27-long-document.docx` exports in at most 5 s on an
idle machine (0.15 s a page), output unchanged: same page count, the same text per page,
page pictures equal but for JPEG noise. Before 2026-11-10 it took 26 s, then 16.9 s at
best (load about 4.5). On 2026-11-10 (production builds, alternating runs, load 1.3 to
1.7) it went from 13.3–13.6 s to 5.3 s, 2.5 times faster (quiet window, load 1.5 to 2.3,
three alternating runs: 13.6–13.9 s before, 5.34–5.68 s after); the 32 Docs fixtures export
with the same page counts and text, their pictures differing only where a table rule
sits a device pixel closer to the copy's own layout. The export:

- builds the page pictures without reading computed styles (Pages above): the cost of a
  picture does not grow with the computed-style calls per element;
- measures pruning on the preview's own sheets, so each copy lays out only its own
  page's blocks;
- reads the faces and characters the sheets draw (Faces, and the picture stylesheet)
  from each document block once: every sheet holds a clone of much of the document, all
  of it in that report, and the scans read every element of every sheet (`the font scan
reads each document block once, not once per sheet`);
- starts as soon as the preview it opened shows a sheet, polled every 50 ms (it waited a
  fixed 1.2 s first);
- hides the text it read as PDF text in the picture's markup, not in the laid-out copy
  (a change per text node, and a restyle of the copy;
  `a page picture hides the text read as PDF text in its markup, not on the page`);
- decodes and encodes up to four page pictures while the next pages are copied and read
  (a picture needs only its markup and its size, not the copy);
- lays each distinct word out once per face when it draws the text: widths and glyph
  encodings are cached (`a repeated word is laid out once per face`,
  `packages/pdf-text/tests/pdf-text.test.ts`), and a left-to-right paragraph without
  right-to-left text is not bidi-resolved again for every line.

Wall time on the shared development box depends on its load, so the tests guard the
causes, not the clock: no computed style is read per element of a picture, the copy's
blocks are measured only after pruning (`a PDF copy keeps only the blocks near its
page when a spacer lands a pixel off`), and a repeated word is laid out once. Timings are
compared before and after a change in alternating runs under the same load, and
absolute numbers are taken only when the load average is below 2.

Opening the preview took about 1.5 s of those 5.3 s: each of the 38 sheets held a clone
of the whole document (141,000 elements). The preview now trims its clones (each sheet
keeps the blocks within 2,000 px of its page window, spacers for the rest;
pagination-preview-model.ts) once the clones of all its sheets would hold 100,000 elements
(pages × the document's elements), owner decision 2026-11-10. It trimmed only past
150,000 blocks or 2,000,000 elements before, sizes chosen against running out of memory;
at 100,000 a 20-page document of 5,000 elements and the 38-page report are trimmed, a
10-page document of 5,000 is not (`the preview trims its clones once they would hold
100,000 elements`). Preview, Print and PDF stay the same page by page for the 32 Docs
fixtures and the 38-page report: page count, text, and pictures within a device pixel
(2026-11-10: identical, no pixel over the tolerance). Trimmed, the export took 3.4 s
instead of 5.1 s on the Vite dev server at load about 1; production builds alternated at
load 10 to 26 took a median 7.0 s against 13.0 s (no quiet window yet).

A vector PDF written straight from the layout (text, shapes and images as PDF objects,
no page pictures) would make smaller, sharper files, but it means drawing borders,
shading, list markers, equations, shapes, watermarks and clipped floats again outside
the browser; it is not planned while the pictures meet the budget.

## Destinations and lifecycle

The export belongs to the editor and document generation that started it. The bytes
are complete before a destination is requested and go through
`EditorContext.exportFile` when supplied, otherwise `platform.files.export`, named
`<stem>.pdf`, the stem being the file name without its own extension (any format Docs opens
or saves, `.gladdoc` included: `Report.gladdoc` exports `Report.pdf`). Closing the document asks first (shell.md, Long actions). Closing it anyway, replacing
it, or closing the preview, while pages
render cancels the export before any destination is requested; a result that arrives
after that is ignored and publishes no status. A cancelled destination reports "PDF
export canceled" at once, without loading the export notice or trying another destination.
Exports never create save receipts, rename the
source, touch recents or recovery, or change dirty state or undo history. A second
export while one runs, or while a Print job holds the preview's sheets, reports that
an export is in progress.

Export Pages as Images renders the same PDF in memory (it is never written), draws
each page with PDF.js at 192 dpi into a PNG named `<stem>-NN.png`, and requests one
destination: the PNG itself for a one-page document, otherwise `<stem>-pages.zip`
with every page in order.

Everything loads only when the user exports: `pdf-lib`, fontkit,
the hb-subset wasm, the WOFF2 decoder, the faces, PDF.js and the ZIP writer. Nothing is added to the
initial bundle and there are no third-party requests.

## Code path

`file-export.ts` renders every sheet of the preview not marked `pv-print-skip`, each
at its own size, in one pass (`web/pdf-export/render.ts`), so each face is embedded
once. The PDF bytes go straight to the host's `exportFile`; Export Pages as Images
takes the same bytes in memory, draws the PNGs and hands one PNG or ZIP to
`exportFile`. No file name, base64 string or staging name stands in for the bytes.

## From the command line and MCP

`gladoffice convert report.docx --to pdf`, the MCP `convert` tool and `gladoffice render
report.docx` run this export unchanged: the CLI opens the file in the Docs editor on a page
of a local Chrome, Chromium or Edge and asks for `exportAs('pdf')`, as the app's hidden
editor does for Batch convert (conversions.md, Word and Excel to PDF). The preview, its
sheets, the faces and the PDF writer are the ones above; no CLI copy of them exists.

## Acceptance tests

Unit (`apps/docs/tests/docs-pdf-export.test.ts`, `apps/docs/tests/document-commands.test.ts`):

- `Docs PDF faces map Office families to metric-compatible self-hosted faces`
- `Docs PDF faces fall back through Carlito, Liberation Sans and Noto CJK`
- `a PDF export writes GladOffice-font text as real text in that font`
- `an export without a font's bytes names the font in its notice`
- `the Docs PDF CJK fallback comes from the GladOffice Noto Sans SC subsets`
- `Arabic, Hindi, Thai and Korean have faces that draw them, bold ones for bold text; Latin asks for none`
- `the CJK fallback is cut once for the PDF text and the page pictures`
- `Docs PDF pages keep each sheet's paper size and orientation`
- `Docs PDF export writes rendered bytes through the shell export without save receipts`
- `Docs PDF export returns cancellation without fallback`
- `Docs PDF export drops renders whose document closed or changed`
- `Docs PDF export ignores a document replaced while its content loads`
- `Docs page-image export renders the PDF in memory and writes one PNG or one ZIP`
- `the PDF copy hides the display equation's Edit button`
- `the PDF copy waits only for faces that are loading`
- `the PDF copy stops waiting for a face that never settles`
- `the PDF copy waits for a face that reads as an error until it has failed`
- `a page picture reads no computed style per element: the stylesheets go in once`
- `a page picture carries only the rules that can match its page`
- `a page picture decides @media rules in the editor's window`
- `a page picture fetches each picture once per export, as a data URL`
- `a page picture hides the text read as PDF text in its markup, not on the page`
- `a PDF copy keeps only the blocks near its page when a spacer lands a pixel off`
- `the font scan reads each document block once, not once per sheet`
- `the preview trims its clones once they would hold 100,000 elements`
  (`apps/docs/tests/pagination-preview-prune.test.ts`)
- `a page picture keeps the glyphless strut face that sizes CJK lines`
- `a piecewise brace opens with a stretchy { and has no closing delimiter`
- `Docs browser PDF export renders preview pages in one pass and opens the preview first`
- `Docs File menu offers Export PDF and Export Pages as Images when the host can`

Unit (`apps/docs/tests/svelte-pagination-preview.test.ts`, `apps/docs/tests/pagination-gaps.test.ts`):

- `Docs preview and PDF copies paint the Word fixture page colour on every page`
- `Docs preview and PDF copies place the Word fixture text-relative border outside the header and body`
- `Docs preview and PDF copies extend a text-relative border round the footer`
- `text-relative page border spacing is capped at 31 points`

Unit (`packages/pdf-text/tests/pdf-text.test.ts`):

- `a repeated word is laid out once per face`

Unit (`packages/pdf-text/tests/page-dom.test.ts`):

- `reads only the words visible on the page and hides only those`
- `measured spaces remain in PDF text without moving adjacent words`
- `a word the browser wraps in the middle is read as two pieces`
- `a distributed line is read one character at a time`
- `RTL words stay together with their browser bounds`
- `a page picture waits for two small drawings to match, then draws the page once`
- `the gap text-autospace adds after a character is not part of its word`
- `a line whose box only grazes the page window is not read`
- `a line whose middle lies past the page window is not read, one whose middle is inside is`
- `a word no single face draws is split where its face changes`
- `text inside MathML is neither read nor wrapped, so the equation keeps its layout`

Browser (`e2e/web/docs-pdf-export.spec.ts`, Chromium):

- `Docs File › Export PDF writes mixed-paper pages with real text, fonts, images and links`
- `Docs File › Export PDF cancelled at the destination writes nothing`
- `Docs closing the document during PDF export writes nothing`
- `Docs File › Export Pages as Images writes one 192 dpi PNG per page`
- `Docs Export PDF draws equations as the preview does, without the Edit button`

Browser (`e2e/web/docs-print.spec.ts`, Chromium):

- `Docs preview browser keeps rich page content, exports a PDF and prints`

Every word on one sheet, once: `Docs prints every word once in a document of two page
widths: …` (`e2e/web/docs-print-text.spec.ts`, small documents: a text box beside a hanging
picture; a picture, a frame and a floating table at the right; a right-aligned table over a
page; pictures in front of the text; a picture over the border; wide margins before slim ones;
printed from Web Layout, Outline and Read Mode), `a block of no height has the width of its section too, a
page gap has none` (`apps/docs/tests/pagination.test.ts`), `Docs keeps a picture over or under the
text beside it where sections differ in width` (`e2e/web/docs-print-text.spec.ts`), `Docs preview lays every sheet out at the width the pages were measured at`
(`apps/docs/tests/svelte-pagination-preview.test.ts`) and `a float has the room and the place
of its section, never a width` (`apps/docs/tests/pagination.test.ts`). The same reader goes
over a corpus of real files with `tools/docs-fidelity/print-text.mjs` (its README, Printed
text).

## Tags

Every export as PDF is a tagged PDF: headings, lists, tables, figures and links in reading order, with
the document's language and title ([document-accessibility.md](document-accessibility.md), Part B).

## Bookmarks

Audit D6 (2026-11-18): Word writes a PDF's bookmarks from the headings; so does Docs. Alpha
(owner decision, 2026-11-19); no feature switch (it adds a
small module to the PDF export, which loads only when the user exports).

- Every heading 1 to 6 the PDF's pages show (a heading block directly in a page's text:
  `h1`–`h6`, or one numbered through its style, which is drawn as a list item with the
  heading's `aria-level`) becomes a bookmark in the PDF's outline, titled with its number, as
  in Word, and its text (spaces collapsed;
  an empty heading is left out) and pointing at the top of the heading on the page where
  it starts (`/XYZ` at its top, the zoom kept). Bookmarks nest by level: a heading holds
  the deeper ones after it, a skipped level nests one deep (a heading 4 under a heading 2
  is its child). Every level starts open, and the PDF opens with the bookmarks shown
  (`/PageMode /UseOutlines`). A document without headings gets no outline.
- Headings come from the laid-out sheets, so the bookmarks follow the pages exactly as
  exported. Headings inside tables, text boxes, headers and footers are not bookmarked. A
  heading starts where its first line of words shows (`a heading behind a page break is a
bookmark of the page it opens only`, `a heading with the page break in it is a bookmark of the
page of its words`).
- **On by default.** File › Export PDF and the preview's Export PDF always write them. The
  option lives where the PDF export's options already are: the `pdf` group of
  `@gladoffice/platform/export-settings` (`bookmarks`, start on), which `exportAs('pdf',
{ settings })` (the AI's and the workspace control's export) and Batch convert's
  Settings (conversions.md 10.7: "Bookmarks from headings") take. Export Pages as Images
  draws no outline.
- **Headless docx → PDF:** the CLI's Word → PDF (`packages/cli/src/exports/office.ts` with
  `src/office-page.ts`: the file opens in the Docs editor on a page of a local Chrome,
  Chromium or Edge, and its `exportAs('pdf')` makes the bytes) goes through this exporter
  (`renderSheets`), so it writes bookmarks too.
- Acceptance (`packages/pdf-text/tests/outline.test.ts`): `the outline nests the headings
by level and points at where each starts`, `a document without headings gets no
outline`; E2E `e2e/web/docs-pdf-outline.spec.ts` (`Export PDF writes bookmarks from the
headings`, `Export PDF puts a bookmark and a link on the page that shows them`).

## Markup (trial fix, 2026-12-11)

A PDF shows the markup the editor shows: Print and File › Export PDF follow Review's markup
view, as Word prints its view. Review › No Markup prints the final text: deletions left
out, insertions as plain text, and no comment balloons or markup strip (until 2026-12-11 No
Markup still printed the comments), nor the shading of commented text (`No Markup shows no
comment highlight`, `apps/docs/tests/track-changes-views-css.test.ts`; in Chromium's page
picture, `convert --markup none shades no commented text`,
`packages/cli/tests/office-export.test.ts`). The bookmarks take the heading text the page
shows, so a heading's deleted words are not in the outline either (`No Markup bookmarks leave
out deleted heading text`, `apps/docs/tests/docs-pdf-outline.test.ts`).

- `exportAs('pdf', { settings: { markup } })` (`ExportSettings.markup`,
  `@gladoffice/platform/export-settings`) asks for a view for one export: `all` (All Markup:
  comments in the margin, every revision marked) or `none` (No Markup). The editor closes a
  preview laid out in another view, switches the view, exports and puts the view back;
  without `markup` the export keeps the view the editor shows. It is not one of the `pdf`
  group's Batch convert settings.
- The CLI's `convert --to pdf` and `render` of a `.docx` take `--markup all|none` (MCP
  `convert` and `render`: `markup`), so the pages an agent checks are the PDF's; another
  file given `--markup` is a usage error (`packages/cli/tests/render-markup.test.ts`: `render
passes --markup to a Word file's PDF and refuses it elsewhere`, `convert refuses --markup for
a file that is not a .docx`). The default is `all`, so a PDF made for review hides nothing: in the editor
  that is Review › All Markup, then Print or Export PDF (in Print Layout the comments and
  deletions print as balloons in the markup strip, insertions underlined in the text, as
  Word prints All Markup). A document with tracked changes opens in Simple Markup, as in
  Word, so the CLI's default shows more than an editor that has just opened the file.
  `none` is Review › No Markup: the final text without the comment pane.
- The CLI's page loads the metric-compatible faces (Carlito, Caladea, Liberation) that the
  editors' stylesheets name from `/asset/`, as it loads the page's modules. Until 2026-12-11
  a stylesheet asked for `./Carlito-Regular.woff2` at the page's own address, the face
  failed, the editor laid its text out in the system's sans, and the page picture, drawn in
  Carlito, no longer matched the text drawn over it: table fills and borders sat half a row
  to a row above their text, and revision marks and comment highlights landed on the wrong
  words (trial of 2026-12-11).
- The CJK and Arabic fallbacks the editors bundle (the Noto Sans and Serif CJK SC, Noto
  Sans Arabic and Noto Naskh Arabic subsets, megabytes the page does not carry) lay out on
  the CLI's page in the GladOffice family of the same design, served at `/fonts/` like any
  GladOffice font: the bundle points each of their `@font-face` rules at the family's face
  list (`/fonts/<slug>/faces.json`), and the page, before the editor opens, turns it into
  one rule per slice of Noto Sans SC, Noto Serif SC, Noto Sans Arabic or Noto Naskh
  Arabic, keeping its descriptors and its own unicode-range (written into the bundle, the
  rules took 400 KB of the office pages). Without the hosted fonts the CLI serves the families its bundle
  carries (Noto Sans SC, Noto Sans Arabic, Noto Naskh Arabic and the other script fallbacks,
  fonts.md, Script fallback); Noto Serif SC then falls back to the system's fonts. Until 2026-12-12 these faces failed as the metric ones did,
  and CJK and Arabic text laid out in the system's fonts. The page pictures cut a Noto
  Sans SC slice from the shared CJK subsets, as they do a large CJK face (Faces); a Noto
  Serif SC slice, or a large serif CJK face, is cut from Noto Serif SC subsets (falling back
  to Noto Sans SC when those cannot be read), so text that stays in the picture, such as
  vertical text, keeps its design.
- Acceptance (`packages/cli/tests/office-page.test.ts`): `office pages' stylesheets load the
faces the page ships from the CLI`, `office pages' CJK and Arabic fallbacks lay out in the
GladOffice fonts`, `the page draws a face list in a rule per slice, inside the rule’s own
range`; (`apps/docs/tests/docs-pdf-export.test.ts`): `a page picture draws a
GladOffice Noto Sans SC slice from the shared CJK subsets`, `a page picture draws a
GladOffice Noto Serif SC slice from Noto Serif SC subsets`; (`packages/cli/tests/office-export.test.ts`, each
  skips without a local browser): `a table's header fill lies behind its header text`,
  `revision and comment marks fall on the changed words`, `convert --markup none writes the
final text without the comment pane`; (`apps/docs/tests/docs-pdf-export.test.ts`): `the
PDF copy holder carries the app's markup view` (the copy hangs outside the app, whose
  class names the view: a No Markup or Simple Markup export showed its deletions again).
