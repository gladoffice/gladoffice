<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs line boxes and layout-time fields

The Docs canvas must follow Word's layout rather than the browser's
or the file's cached values (Word 2024 on Windows, PDF export, owner check 2026-11-03;
`fixtures/docs/README.md` → Checked in Word).

## Absent default run properties

With styles.xml present but no default run properties (`w:docDefaults/w:rPrDefault/w:rPr`),
Word uses Aptos / DengXian at 12 pt. The Office `corpus-simple.pdf` and
`corpus-fixture-simple.pdf` embed those faces; `pdftotext -bbox` measures the four
body glyphs at 48 pt wide, and `pdftohtml -xml -zoom 1` reports 12 pt (the review's
11 pt was approximate). Existing font fallback chains provide both faces.
Explicit run, character-style and paragraph-style sizes still override this
display default. A present, empty `w:rPr` retains the existing 10 pt fallback.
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
- `absent run properties use Word defaults without changing paragraph defaults`

## East Asian line boxes

Word sizes a line of CJK text by the line rule and the run's East Asian face alone:
SimSun 12 pt at 1.15 lines is 17.98 pt whatever the machine has installed. Chromium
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

Acceptance:

- `an installed EA face gets the strut without a grid` (`apps/docs/tests/grid-strut.test.ts`)
- `all-declared CJK paragraphs lead with their EA face strut`
- `emits a strut face per declared CJK run face`
- the pagination corpus keeps Word's page count for every file
  (`apps/docs/tests/pagination-parity.test.ts`; in the browser 04, 10, 11, 14, 20 and 22
  now match Word, the others are unchanged).

## Fields evaluated at layout time

The file's cached result is shown until the layout knows better. The values below are
display only: they live in decorations and header/footer strips, never in the document
model, so opening and closing a file leaves it unchanged and saving writes the fields
with their original instructions and cached results.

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
  layout, as before for headings; a SEQ caption kept as a passthrough block is found by
  the bookmarks in its original XML.
- **TIME, DATE** and the other document fields keep their cached results (Word refreshes
  TIME when it prints; we do not).

Acceptance:

- `STYLEREF follows the headings page by page` (`packages/docs-core/tests/layout-fields.test.ts`)
- `STYLEREF falls back to the last heading before the page, then the first after it`
- `PAGEREF resolves bookmarks to formatted page numbers`
- `keeps a STYLEREF field in a header as an instrField run` (docx-engine)
- `reads a whole field from one run and keeps the text after it` (docx-engine)
- `a word an overflow clip cuts keeps only the characters inside the clip` (pdf-text:
  the leader of a TOC entry no longer runs over its page number in the PDF text)
