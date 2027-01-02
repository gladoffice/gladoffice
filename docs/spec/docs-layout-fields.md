<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs line boxes and layout-time fields

The Docs canvas must follow Word's layout rather than the browser's
or the file's cached values (Word 2024 on Windows, PDF export, owner check 2026-11-03;
`fixtures/docs/README.md` → Checked in Word).

## Absent default run properties

With styles.xml present but no `w:docDefaults` in it, Word uses Aptos / DengXian at 12 pt. The Office `corpus-simple.pdf` and
`corpus-fixture-simple.pdf` embed those faces; `pdftotext -bbox` measures the four
body glyphs at 48 pt wide, and `pdftohtml -xml -zoom 1` reports 12 pt (the review's
11 pt was approximate). Existing font fallback chains provide both faces.
Explicit run, character-style and paragraph-style sizes still override this
display default. A `w:docDefaults` without `w:rPrDefault` is the same, with the theme's body
font when the document has a theme; a `w:rPrDefault` that names no Latin font is Times New Roman
at 10 pt (both GenOffice's measurements in Word).
Saving an empty font patch must not create empty default run properties or an
empty docDefaults; existing defaults remain unchanged without a font edit.

Acceptance:

- `an empty font patch preserves absent defaults in simple.docx` (docx-engine)
- `an empty font patch preserves absent defaults in fixture-simple.docx`
- `clearing absent font slots does not create default run properties`
- `an empty font patch preserves existing default properties`
- `renders simple.docx with Word's 12pt absent-run defaults` (Docs)
- `renders fixture-simple.docx with Word's 12pt absent-run defaults`
- `explicit sizes override absent-run defaults at every level`
- `present empty run defaults keep the 10pt fallback`
- `document defaults without run properties are Word's own, Aptos 12pt, their paragraph defaults kept`

## East Asian line boxes

Word sizes a line of CJK text by the line rule and the run's East Asian face alone:
SimSun 12 pt at 1.15 lines is 17.90 pt whatever the machine has installed. Chromium
instead unions the paragraph strut's box (the Latin face that leads the paragraph's
`font-family`) with every inline box. When the CJK runs render in another primary face
(the `--doc-east-asian-font` spans), the different ascent/descent split pads each line
by up to a few pixels past its `line-height`. On Linux, where fontconfig maps the Chinese name of
SimSun to Noto Serif CJK SC, 12 pt lines came out 20.2 pt instead of 18.0 pt, and six
corpus files ran one page longer than Word (04, 10, 11, 14, 20, 22).

- When the document's East Asian face is a CJK face, inheriting paragraphs with CJK
  text (`.doc-ea-strut`) lead their family chain with the glyphless strut face
  (`'GladOffice Grid Strut'`) carrying that face's measured ascent and descent, so the
  strut and the CJK spans share one line box. This holds whether the face is installed,
  substituted by the system or drawn by a bundled stand-in; it used to apply only to a
  face the canvas probe reported missing.
- Runs that declare a CJK East Asian face (GB/T 9704 FangSong, SimHei, KaiTi bodies)
  lead their own family, and the family of a paragraph whose runs all declare fonts,
  with a strut face of that run face (`'GladOffice Strut <face>'`, one per face the body
  declares). Without it the run's Latin head padded 16 pt FangSong lines on a 28.95 pt
  grid to 30.4 pt, and `24-chinese-official-document.docx` set one body line fewer than
  Word on page 1.
- Glyphs still come from the unchanged chain behind the strut face.
- Strut metrics are measured from the face the CJK text draws with. A bundled face
  that has not loaded yet measures as the face behind it, so the document stylesheet
  is built again once such a face has loaded.
- The strut faces load the bundled blank face from the URL its stylesheet resolves,
  not the URL as written there. A production build links `assets/fonts-*.css`, whose
  URLs are relative to `assets/`; copied as written into the document's inline
  stylesheet they resolved against the page, the strut face failed to load, and CJK
  lines took the system face's box again (27 px a line instead of 24 on the canvas and
  in the PDF, corpus 10 five pages instead of four). Dev servers write absolute URLs,
  which hid it. The font site plays no part: the blank face is bundled with the app.
- The SimSun line factor is 1.2969 (`SIMSUN_LINE_FACTOR`, `line-metrics.ts`), for SimSun,
  NSimSun and its Chinese name (U+5B8B U+4F53) and for the faces Word replaces with SimSun (missing Noto and Source
  Han SC, TC, HK and JP faces). Word 2024 on Windows sets 12 pt SimSun at 1.15 lines
  17.898 pt in `corpus-09-large-paragraph` (38 pitches from 73.83 pt to 753.95 pt on
  pages 2 to 4), and Word 16.106 on the Mac starts every page of that file on the same
  line (`baseline-word.json`): 39 lines on a full A4 page with 1-inch margins
  (13,958 twips), which 1.3029 (17.98 pt) cannot fit. The old 1.3029 was a single pitch
  read off a Mac PDF, whose coordinates are quantized to 1/600 in: 13.68 pt at 10.5 pt
  is 114 units, while 1.2969 gives 13.62 pt, which a PDF shows as alternating 113- and
  114-unit pitches. The Mac probes of KaiTi (46.7 pt at 36 pt) and SimHei and KaiTi
  (15.6 pt at 12 pt) agree with 1.2969 as well, but those faces, Batang, MS Mincho and
  PMingLiU keep 1.3029 until a Word reference shows a difference. In the browser
  (2026-11-10) the change moves only corpus 09: pages 3 to 5 now start where Word's do;
  every other corpus file keeps its page count and the first line of every page.

Acceptance:

- `an installed EA face gets the strut without a grid` (`apps/docs/tests/grid-strut.test.ts`)
- `all-declared CJK paragraphs lead with their EA face strut`
- `emits a strut face per declared CJK run face`
- `the strut face loads the blank face from where the built stylesheet links it`
  (`apps/docs/tests/strut-face-src.test.ts`)
- `SimSun 12 pt lines at 1.15 pitch 17.90 pt and fit 39 to a full page, as in Word`
  (`apps/docs/tests/line-metrics.test.ts`)
- the pagination corpus keeps Word's page count for every file
  (`apps/docs/tests/pagination-parity.test.ts`; in the browser 04, 10, 11, 14, 20 and 22
  now match Word, the others are unchanged).

## Fields evaluated at layout time

The file's cached result is shown until the layout knows better. The values below are
display only: they live in decorations and header/footer strips, never in the document
model, so opening and closing a file leaves it unchanged and saving writes the fields
with their original instructions and cached results.

- **SECTIONPAGES** in a simple or complex header or footer field shows the page count
  of the current section in the editor and PDF export, or its cached result before layout.
- **STYLEREF** in a header or footer (`STYLEREF "Heading 1"`, or the style id) shows,
  on each page, the text of the first paragraph of that style on the page; with none on
  the page, the last one before it; with none before, the first one after it. The style
  is matched by name or id, case-insensitively. Switches other than none keep the cached
  result. The header/footer parser keeps such a field as an `instrField` run, so an
  edited header saves it as a field again.
- **PAGEREF** in the body shows the page number (in that page's number format) of the
  paragraph holding the bookmark. An unknown bookmark or a `\p` switch keeps the
  cached result. A field whose begin, instruction, separator and end share one `w:r`
  is still one field, and the text after it stays (it used to swallow the rest of the
  paragraph).
- **Table of contents and table of figures** entries take their page numbers from the
  layout, on screen and, once the document is edited, in the file; one function says which
  paragraph an entry names (`tocTargets`, `toc-field.ts`, 2026-12-24). An entry with a hyperlink
  anchor names the paragraph with that bookmark (the next one when it starts between
  paragraphs), never one by its title; a SEQ caption kept as
  a passthrough block is found by the bookmarks in its original XML. An anchor that is not
  found keeps the cached number, and an entry without a number gets none. In a table of
  contents whose entries have no anchors (Update Table and `insertToc` write the entry text
  and a tab) an entry names the next paragraph its own field lists (`\b`, `\o`, `\t`) with its text
  and level. It gets a number, its first one too, unless the field's `\n` says it shows none.
  What an entry shows between its last tab and its page number, the chapter's number and separator
  of `\s` and `\d` ("2-14"), stays before the new page. The chapter's number itself is the file's.
  Before taking the save snapshot, Docs finishes pending pagination wherever the pages
  can be measured. A tab with no measurable width keeps the last layout's numbers.
  Recovery waits up to three seconds for scheduled passes so typing can continue.
  Test in `apps/docs/tests/document-runtime.test.ts`:
  `a save during pagination writes the heading page into the contents (recovery %s)`.
- **A caption or a heading with a SEQ is an ordinary paragraph** with its number, and the STYLEREF
  of its chapter, as fields in it: Track Changes records what is typed in it, Enter splits it, and
  a save keeps the fields as read. A picture that shares the paragraph stands in its text, as in
  Word (2026-12-31). It stays a block where a field stands in another, or a chart, a shape, an
  object or more than one floating picture shares the paragraph.
  Tests: `apps/docs/tests/tracked-splits.test.ts`:
  `text typed in %s is a change, and Enter in it one too`,
  `text typed in a caption %s its %s picture is a change`.
- **A paragraph kept as a passthrough block for its field** (a DOCPROPERTY, a caption beside its
  chart) is edited like a line of text (2026-12-26): one click puts the caret into its text, as in Word;
  Enter starts a paragraph below it wherever the caret stands, the arrow keys leave it at its first
  and last line, and Escape selects the block. Text typed while such a block, a contents line, a
  text box, an equation or a chart is selected goes into a new paragraph below it and never
  replaces it; Delete and Backspace remove it. A selected picture is replaced, as in Word.
  An input method's text gets the paragraph as it begins, one Undo step with the text (2026-12-31).
  A composition that ends with that paragraph empty takes it away again and selects the block, and
  Undo and Redo know nothing of it. The paragraph is followed by its place, never by the caret, so
  a click elsewhere that ends a composition loses no text. Undo within 50 ms of a cancelled
  composition comes before that and leaves the paragraph to Redo (known limit).
  Known limit: Track Changes does not record what is typed in such a paragraph.
  Tests: `apps/docs/tests/protected-text-edit.test.ts`:
  - `one click puts the caret into the text of a field block, and Enter there starts a line below it`
  - `one click leaves the text alone where the document cannot be edited`
  - `typing while a block with text is selected goes on a line of its own, typed or composed`
  - `a composition over a selected caption`: `cancelled leaves no line, for Redo neither`, `finished is
one step of Undo and Redo with its line`, `ended by a click in an empty line keeps its text, and
that line`; in Chromium: `an input method over a selected caption leaves a line only for text`
    (`e2e/web/docs-review.spec.ts`)
- **TIME, DATE** and the other document fields keep their cached results (Word refreshes
  TIME when it prints; we do not).

Acceptance:

- `shows cached SECTIONPAGES until layout counts the pages in each section`
- `STYLEREF follows the headings page by page` (`packages/docs-core/tests/layout-fields.test.ts`)
- `STYLEREF falls back to the last heading before the page, then the first after it`
- `PAGEREF resolves bookmarks to formatted page numbers`
- `an entry without an anchor takes the page of the heading with its text`,
  `an entry with a link takes the heading its bookmark is on, whatever the titles`,
  `a bookmark that starts between paragraphs is of the next, its name read as the link has it`,
  `an unresolved link gives no page, and no line of its table one by title`,
  `each table of contents matches headings from the start`,
  `an entry takes a heading of its own level`,
  `a table of a bookmarked part keeps the pages of that part after a layout`,
  `a line without a page number gets none from a layout`,
  `a linked line without a page number gets none from a layout`,
  `a line with a chapter number keeps it before its new page, in the file too`
  (`apps/docs/tests/toc-entry-pages.test.ts`); in Chromium, through the CLI's Word to PDF:
  `a Word PDF's table of contents prints the page each heading prints on`
  (`packages/cli/tests/office-export.test.ts`)
- `keeps a STYLEREF field in a header as an instrField run` (docx-engine)
- `reads a whole field from one run and keeps the text after it` (docx-engine)
- `a word an overflow clip cuts keeps only the characters inside the clip` (pdf-text:
  the leader of a TOC entry no longer runs over its page number in the PDF text)

## Text boxes

Text box paragraphs (DrawingML and VML) take the document's paragraph spacing like body
paragraphs: an unstyled one gets Normal's (or the document default's) space before and
after, and the last paragraph's space after is inside the box. A VML box with
`mso-fit-shape-to-text` is as tall as that content plus its insets: the sidebar of
`fixtures/docs/08-textboxes-shapes.docx` is 106 pt in Word (82 pt without the spacing,
and the next paragraph overlapped it). The paragraph an inline text box sits in keeps
its own spacing after the box. A paragraph whose text flows beside its side-wrapped box
keeps its spacing after that text, and gets no second, empty anchor line (that line
pushed the callout paragraph of fixture 08 17 pt below Word; both pages of fixture 08
now break where Word's do, every line within 5 pt of Word's).

Acceptance:

- `text box paragraphs take the document default paragraph spacing`
  (`apps/docs/tests/textbox-paragraph-spacing.test.ts`)
- `an inline text box's anchor paragraph keeps its paragraph spacing`
- `the text beside a side-wrapped box keeps its paragraph's spacing`
- `a side-wrapped box whose paragraph text shows beside it adds no empty anchor line`
  (`apps/docs/tests/anchor-line-spec.test.ts`)

## East Asian line-end punctuation

Without `compressPunctuation` (`w:characterSpacingControl`), Word hangs a stop or closing
bracket that does not fit at the end of a line into the right margin (`w:overflowPunct`,
on by default; `cjk-punct-shrink.ts` has the probes and the alignments it applies to).
Measured line by line, each hang re-broke every later line, so a long paragraph needed
one measuring round per hang and stopped converging after twelve rounds; paragraphs over
4,000 characters were not measured at all. Pagination corpus `09-large-paragraph.docx`
(one 5,400-character paragraph) therefore wrapped 33 characters and a stop where Word
sets 34 and hangs the stop, and its pages broke differently from Word's.

- A paragraph of plain East Asian text (ideographs and East Asian punctuation, no spaces,
  Latin letters or hard breaks) is hung in one pass: the greedy breaker Chromium runs is
  simulated from the measured advances, hanging each trailing stop that does not fit
  when the character after it may start a line, and keeping a closer with its
  predecessor and an opener with its successor. In both writing directions, inline pictures,
  note marks and tabs take their measured room. Field text can wrap across lines. Typing
  in a paragraph with note marks or pictures skips per-character layout reads. If mixed
  text or hard breaks prevent simulation, these paragraphs skip hanging. Other horizontal
  paragraphs keep the per-line rule.
- A hung stop has no advance of its own, and a space with the stop's advance follows it (CSS,
  not text). At the end of a line that space hangs too; where the stop stands inside a line, it
  keeps the next character off the stop. Without it a digit, a Latin letter or a space, which
  is narrower than a stop, still fitted the line and was drawn on the stop (2026-12-26).
  Its width is `--doc-stop-width`, a name of its own: `--doc-hang`, a paragraph's hanging first
  line, is registered as not inherited, so the space did not get it (2027-01-02).
- The per-line rule keeps a stop hung when spaces follow it and lets it go once the line has room
  for it; that sum counts the gap beside Latin and the characters' own spacing. A stop that still
  stands on the next line after it was hung is not hung again from the same line.
- The space is no text: the exports, the PDF's text and a copy have none of it, and HTML and EPUB
  write the stop with its own width.
- Paragraphs up to 20,000 characters are measured.
- The hang is a decoration of the editor's DOM, so the canvas, the pagination preview,
  printing and the PDF export break the same lines. In fixture 09 all 159 lines of the
  paragraph now match Word's, and page 2 starts where Word's does. Pages 3 to 5 started
  a line early (38 lines on a full page for Word's 39) until the SimSun line factor was
  re-derived (East Asian line boxes, above): every page now starts on Word's line.

Acceptance:

- `a long paragraph hangs every line-end stop in one pass`
  (`apps/docs/tests/cjk-punct-shrink.test.ts`)
- `a stop dragged by a closing quote does not hang; its predecessor moves down`
- `a stop that fits the line does not hang`
- `the first line is shorter by its indent`
- `a paragraph with non-East-Asian text or a space is not simulated`
- `a stop hung before a space and a digit stays hung, with its own width behind it`
  (`apps/docs/tests/shrink-view.test.ts`)
- `a line of spaced-out characters does not let go of a stop it has no room for`
- `a stop whose line has no room for the character before it keeps its width in the next line`
- `a stop that hangs at a line of the page has its width in the page’s own lines elsewhere`
  (`apps/docs/tests/html-export.test.ts`)
- `keeps a hung stop until the line has room for it` (`apps/docs/tests/cjk-punct-shrink.test.ts`)
- `Docs hangs no stop under the digits, Latin letters or spaces after it`
  (`e2e/web/docs-print-text.spec.ts`)
- `a stop hangs after a footnote mark in horizontal text` (`apps/docs/tests/shrink-view.test.ts`)
- `a stop hangs after a REF field that wraps onto the second line`
- `typing a stop after 50 footnotes hangs it without reading character rectangles`
- `a stop hangs after an inline picture in vertical text`
- `a vertical line counts a tab and a field result before hanging its stop`

The punctuation shrink and the justify shrink (Word 2013+ pulls a word onto a justified
line by shrinking its spaces, `justify-shrink.ts`) share one measuring loop
(`shrink-view.ts`): it re-measures on edits, resizes, font loads, the document stylesheet
and phased content, retries a layout that is not ready for ten frames, keeps its
decorations when the layout does not converge in twelve rounds, and clears them, outside
the undo history, while switched off. Each hands its decorations to 'transaction'
listeners intact. Before the lines are cut into the pages of Print Preview and the PDF, it
drops its decorations and measures again without the page gaps, so the printed lines are
those of the loaded fonts, in whatever order the fonts came (2026-12-26). The canvas keeps
its decorations while fonts arrive. Acceptance (`apps/docs/tests/shrink-view.test.ts`, for
both except the last):

- `clears its decorations while switched off, without an undo step`
- `keeps the meta array intact for 'transaction' listeners`
- `retries an unmeasurable layout ten frames at most, keeping its decorations meanwhile`
- `stops listening for fonts, the document stylesheet and phased content when destroyed`
- `the printed lines do not depend on when the fonts came`
