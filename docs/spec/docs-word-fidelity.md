<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs: showing Word files faithfully

How the Docs editor shows constructs of real Word files that a 500-file render comparison
against LibreOffice (`tools/docs-fidelity`, run `s500`, 2026-11-24) found wrong. Word is the
reference; LibreOffice only where it agrees with Word. Each rule names its tests; the fixtures
are small hand-written XML, never corpus files.

## 1. Body text next to an anchored SmartArt or chart

A paragraph whose runs hold an anchored SmartArt (`dgm:relIds`) **and** text keeps the text
(display only, like the text beside an anchored text box: the block stays protected and saves
byte-identical). The text is laid out as the paragraph's own lines with its indent, alignment
and style. The diagram sits at its anchor (`wp:positionH`/`wp:positionV` offsets):

- `wp:wrapNone` (or behind text without a wrap): it floats over the text at its offset.
- `wp:wrapSquare`/`wrapTight`/`wrapThrough` in a single-column section: it floats to the
  column side with less room, at its edge distance and vertical offset, and the text wraps
  beside it, as in Word.
- otherwise (`wrapTopAndBottom`, multi-column): the text comes first, the diagram below it.

A paragraph whose only content is the SmartArt renders as before. Charts: section 8. Editing a
diagram's nodes: [smartart.md](smartart.md), Word files.

**A SmartArt without Word's drawing part** (`diagrams/drawingN.xml`, written by other
programs, e.g. docx4j or the Open XML SDK) has no resolved layout to draw. It still takes the
room Word gives it: each inline diagram of the paragraph is an outlined frame of its
`wp:extent` holding its node texts, and the frames sit side by side on a line, starting a new
line when the next one does not fit the text column, as inline pictures do (`SmartArt.docx`:
four diagrams in three paragraphs fill two pages in Word; the old one-line text chips fit
one). A paragraph with an anchored diagram keeps the text chip.

Tests:

- `packages/docx-engine/tests/anchored-drawing-text.test.ts`: `an anchored SmartArt keeps the
paragraph text as stray runs`, `an anchored SmartArt alone in its paragraph floats at its
anchor offset`, `a SmartArt without text beside it renders as before`
- `packages/docx-engine/tests/smartart-ole.test.ts`: `a SmartArt without a drawing part keeps
its extent in a frame with its texts`, `inline diagrams without drawing parts wrap to the
next line at the column width`
- `packages/docs-core/tests/word-fidelity-render.test.ts`: `a square-wrapped SmartArt floats
beside its paragraph text`, `a wrapNone SmartArt overlays its paragraph text, which keeps
its line`

## 2. Fields: SET and SYMBOL

- `SET name value` defines a bookmark value and shows nothing, in Word and LibreOffice alike.
  Its cached result is not drawn.
- `SYMBOL code \f font` shows the character `code` (decimal, or hex with `\h`/`0x`) in `font`
  (`\s size` in points), like Word. A Symbol-font private-use code (`F020`-`F0FF`) maps as the
  `w:sym` element does.
- Formatting or editing other words keeps a `w:sym` glyph's font and code, including inside
  a check box whose state uses a different character (`Docs edits keep symbols inside and outside check boxes`).

- A paragraph whose only field result is empty (a lone SET) is an empty line, not a chip. Text
  beside a SET field is edited like any other; the field stays with the value it sets.
  So is a paragraph of form fields nobody filled in (`tdf149507`): `form fields nobody filled in are
an empty line, not a chip` in `packages/docx-engine/tests/field-display.test.ts`.
  So is a custom or built-in property without a value (`DOCPROPERTY`; `same_as_previous_numbering`,
  `DOCPROP_builtin`): `a document property without a value is an empty line, not a chip` there. The
  text "Error! Unknown document property name." in Word's PDF is Word updating a header's fields as it
  prints; the result stored in the file is shown.
- A Phonetic Guide written as an EQ field, as the older formats do (`EQ \* jc0 \* hps16 \o(\s\up
19(reading),text)`), shows its reading over its text and keeps its field (`tdf138779`): `a phonetic
guide written as an EQ field is one run that keeps its field` in
  `packages/docx-engine/tests/eq-layout.test.ts`.

Tests:

- `packages/docx-engine/tests/fields-set-symbol.test.ts`: `SET field shows no result`,
  `SYMBOL field renders its character in its font`
- `packages/docs-core/tests/word-fidelity-render.test.ts`: `a paragraph holding only a SET
field is an empty line, not a chip`

## 3. Watermarks

Word's text watermark is a VML WordArt shape (`v:shape` with a `v:textpath string`, shapetype
136 "plain text", `fitshape`): the string is stretched to the shape box.

- **Size.** For a string without small letters (DRAFT), the font size is the height of the box, the font's descent stands at its foot, and
  the advance width of the string is the width of the box, so capitals fill about two thirds of
  the height (measured in Word's PDFs of eight watermarks in Calibri, Arial and SimSun). With
  `trim="t"`, as the WordArt gallery writes it, the ink of the letters fills the box. A
  string with small letters is drawn that way too: Word sets it by a rule not known yet (`Airplane`
  smaller than its box, `xxxx` larger than its font size: `textWatermark`, `tdf138739`).

- **Paint.** The shape's paint follows VML's defaults, in any header and in the body:
  - fill: `filled="f"` paints no fill; otherwise `fillcolor`, else the `v:fill color`, else VML's
    default white. `v:fill opacity` (or `o:opacity`) is the fill opacity.
  - a picture fill (`v:fill r:id`, or `type` tile/frame/pattern) cannot be shown: the letters keep
    the shape's `fillcolor` (default white) and, when the shape has no outline, fall back to a light
    silver fill. A picture fill never paints the letters solid black.
  - outline: VML strokes default on (`stroked` absent): `strokecolor` (or `v:stroke color`), else
    black, `strokeweight` (or `v:stroke weight`), else 0.75 pt. `stroked="f"` or
    `v:stroke on="f"` draws none. A picture stroke (`v:stroke r:id`) draws the plain outline.
  - the textpath style gives the font family, bold and italic; `rotation` turns the box about its
    centre.
- **In the body.** A floating (`position:absolute`) shapetype-136 / `fitshape` WordArt shape in the
  body, also inside a run-level or block-level `w:sdt` of the Watermarks gallery, is drawn as the
  same stretched WordArt at its own position: `mso-position-horizontal` and
  `mso-position-vertical` keywords (`left`/`center`/`right`, `top`/`center`/`bottom`) resolve
  against the margin box or the page (`-relative`), the `rotation` applies, and a negative
  `z-index` puts it behind the text. It is display-only and takes no room in the flow. Inline
  WordArt keeps the plain-text approximation.

Tests:

- `packages/docx-engine/tests/watermark-paint.test.ts`:
  - `a header watermark without fillcolor paints VML's default white with a black outline`
  - `a picture-filled header watermark never paints solid black`
  - `stroked="f" and v:stroke on="f" draw no outline`
  - `a body watermark in a Watermarks sdt floats centred on the margin box, rotated and behind the text`
- `packages/docs-core/tests/textbox-wordart.test.ts`:
  - `a WordArt textbox renders the stretched SVG string instead of its paragraphs`
  - `a trimmed WordArt and one with small letters fill the box with their ink`
  - `the WordArt SVG carries the outline and fill opacity`

## 4. Page, column and section breaks

- **A section without a page size takes the default paper.** A section whose `w:sectPr` has
  no `w:pgSz` (or a file with no `w:sectPr`) opens on Settings › Region › Default paper
  (Docs) when one is chosen, else as A4 portrait, 11906 × 16838 twips, or as Letter,
  12240 × 15840, when Settings › Region is a Letter region (shell.md, Settings › Region;
  owner decisions, 2026-12-07). Word takes its own default there, A4 on the machine
  that made the corpus PDFs; 86 corpus files depend on it. The app passes the paper in
  portrait twips to the parse (`parseDocx(bytes, { paper: { w, h } })`, in the parse
  worker's request too); without it, as in the CLI, it is A4. Saving such a file unchanged
  writes no `w:pgSz`. A new document is made on the default paper too, and so is a document
  from the Markdown import: a Markdown or HTML file and the AI's `create_document`. Its
  tables share that paper's text width (page width less the margins) in equal columns,
  never the engine's 9,360-twip US Letter grid, which runs past A4 and A5. Tests:
  `packages/docx-engine/tests/sections.test.ts`, `opens as A4 portrait, and saving writes no
page size for it`, `opens as Letter when the parse is given Letter, and a stated size stays`;
  `apps/docs/tests/default-paper.test.ts`, `a new document and a file without a page size
take the Region's paper, in the worker too`, `a chosen default paper wins for a new document
and a section without a size`, `a section with a size keeps it`, `a Markdown or HTML table fits
the text width of the default paper`; `packages/markdown-docx/tests/markdown-docx.test.ts`,
  `a table is as wide as the page's text`;
  `apps/docs/tests/shared-agent-surface.test.ts`, `create_document takes the Default paper setting`.
- **Page break before, in a table.** `w:pageBreakBefore` on the first paragraph of a table's
  first cell (set directly or through the paragraph's style) breaks the page before the whole
  table, as Word does (`tdf89377`). A page break before set on any other cell paragraph is
  ignored, like a `w:br w:type="page"` inside a cell.
- **Page break before a picture.** A paragraph that holds only a page break and then an inline
  picture (`[w:br w:type="page"][w:drawing]`, no text) starts the picture on the next page
  (`tdf112342`). The engine models it as the picture block's `pageBreakBefore`; pagination reads
  that flag from the parsed block, since the picture's element has no paragraph attributes.
- **Column break inside a paragraph.** A `w:br w:type="column"` with text before and after it
  splits the paragraph: the text before stays in its column, the text after opens the next
  column (the next page from the last column, or in a one-column section), as Word does
  (`tdf166553`, `tdf153964_numberingAfterBreak14`). Only a column break with no text after it
  moves the next paragraph; one with no text before it moves the whole paragraph
  (`docs-columns.md`). The break ends the line of the text before it, formatted or not; first in
  its paragraph it has no line, but alone in its paragraph it has one, at the top of the next
  column. A picture in the line counts as text here. In a table Word ignores the break
  (`tdf163178`).
- **A section without `w:type` starts a new page** (next page is the default), also when the
  sections before it hold no content and a continuous section sits between them: the
  block-less leading sections keep page 1 and the section opens page 2 (`fdo81380`).
- **A paragraph opening with a page break never opens a blank page.** Its break line stays
  below the text before it even when it does not fit there; the text after the break starts
  the next page (`use_of_force_technical_report_2020-2022_fr`: the "Section 2" heading,
  whose break line takes its big paragraph mark's height, went to page 16 behind a blank
  page 15).
- **A keep-with-next chain taller than a page starts on a fresh page.** When a run of
  `w:keepNext` blocks and its anchor cannot share one page, Word moves the chain's head to the
  next page whenever the current page already holds something, then breaks the chain where the
  new page ends (`Rec2013_023`: the appendix heading "B.1", its caption and the B.1 table chain
  on through B.21; Word starts B.1 on a new page although page 38 has room for its head). A
  table whose last row keeps with next (a `w:keepNext` cell paragraph in it) is a chain member
  like a keepNext paragraph: it keeps with the block after it.

Tests (`apps/docs/tests/keepnext-chain-overlong.test.ts`): `an overlong keepNext chain starts on a fresh page`

- **A single-line keep-with-next anchor may spill its space after.** The
  anchor fits at the foot of a page if its line fits. Its space after may
  extend into the margin, as for an ordinary paragraph. In `Rec2015_018`, Word keeps
  the logos and the one-line "In collaboration" paragraph on the cover. The line's
  PDF text box spans 1046.5–1058.7 px at 96 dpi, above the 1065.9 px body bottom.

Tests (`apps/docs/tests/keepnext-chain-overlong.test.ts`):
`a keepNext chain fits with a single-line anchor whose space after spills`

- **The anchor's first lines bring their footnotes.** A heading (keep with next, from the
  built-in heading styles) needs room for the anchor's first lines and for the footnotes
  those lines reference, with one separator even when the first mark is midway through
  the chain. Counting the lines alone, the heading
  stayed at the foot of a page, the anchor turned the page for its note, and the heading
  sat alone (trial of 2026-12-11, "Outlook for 2027").

Tests (`apps/docs/tests/keepnext-chain-overlong.test.ts`):
`a heading keeps with an anchor whose first lines' footnote turns the page`,
`a first footnote midway through a keepNext chain reserves the separator`

- **A raised mark stays with its line.** A superscript or subscript run (a footnote
  reference mark) belongs to the line its middle is in, and its ink widens that line, so a
  page turn falls above the mark, never through it. By the top of its box alone a
  superscript joined the line above, the page turn went between that line and its own,
  and the mark printed half on each page (trial of 2026-12-11).

Tests (`packages/docs-core/tests/line-rects-raised.test.ts`):
`a footnote mark raised into the line above still opens its own line`; in Chromium, through
the CLI's Word to PDF (`packages/cli/tests/office-export.test.ts`): `a footnote mark prints
whole, on the page of the word before it` (each mark once, on its word's page, below the
next page's top margin)

- **A paragraph ending in a page break has one line**, also when run marks nest around the
  break (`<em><span><br></span></em>`, an italic run): the editor's phantom line after it is
  hidden, so a break-only paragraph at the bottom of a cover fits there as in Word instead of
  opening a blank page (`policing_ara_technical_report_2025_fr`).
- **Page break, then the section break, in one paragraph.** With the compat setting
  `w:splitPgBreakAndParaMark`, the paragraph mark after a trailing page break moves to the
  next page. When that paragraph holds a next-page section break, the section ends on that
  page, which stays blank, and the next section opens one page later (`Rec2013_023`: blank
  page iv after the contents). Without the setting the page break and the section start
  turn a single page (`testchartoleobjectembeddings`).
- **With that setting the line of a page break alone in its paragraph stays on its page** even
  when it does not fit there, like the line of a leading page break: the mark goes on without it
  (`floattable-header`: 1.6 pt are missing, and Word has no blank page). Without the setting the
  line has to fit, or a page with nothing else opens for it.
- **A section-break paragraph holding only a page break still turns the page.** The paragraph
  that closes a section with no text but a page-type `w:br` keeps its section boundary and its
  break: the content after it starts the next page, also when the next section is continuous
  (`use_of_force_technical_report_2020-2022_fr`: "Section 6 : Résumé et conclusions" stands
  alone on its page in Word; the break paragraph closing that section was drawn as the empty
  section strip and the summary ran on under the heading).

Tests: `packages/docx-engine/tests/sectbreak-page-break.test.ts`: `a section-break paragraph
holding a page break keeps the break`; `apps/docs/tests/sectbreak-page-break-measure.test.ts`:
`a section-break strip holding a page break turns the page after it`, `an empty section-break
strip stays out of the flow`, `the editor's caret separator beside a page break is no picture`

- **The break line of a leading page break is as tall as the break's own run.** A paragraph
  that opens with a page break keeps the break's line on the page before; Word sizes that
  line by the break run (its own size, else the paragraph style's), not by the bigger text
  after it. So a page break without its own size at the start of a paragraph counts as a run
  inheriting the paragraph size for the line strut (`use_of_force_technical_report_2020-2022_fr`:
  the "Section 2" heading's text is 50 pt; its break line is a Heading 1 line that fits page 14,
  where a 50 pt strut opened a blank page 15). A break line that does not fit even at that
  size stays on the page before too ("never opens a blank page" above; `policing_ara_technical_report_2025_fr` p. 20).

Tests:

- `apps/docs/tests/paragraph-strut-size.test.ts`: `a leading page break without a size keeps
the inherited strut`, `a sized leading page break sizes the strut by its own size`

- **A leading line break is one line.** A paragraph that opens with a sized `w:br` (a text
  wrapping break) has one blank line before its text, as tall as the break run. The editor
  lays that break line as its own block; ProseMirror's caret separator ahead of it must not
  open a second line (`3401.0overseasarrivals…`: every such paragraph came out a line taller
  than Word's and the file ran one page long).

Tests (`apps/docs/tests/page-break-phantom-css.test.ts`):

- `the caret separator before a leading break line takes no line`

- `apps/docs/tests/paragraph-breaks-tab.test.ts`: `a table breaks before itself when its first
cell paragraph has pageBreakBefore, direct or from its style`
- `apps/docs/tests/paragraph-breaks-tab.test.ts`: `a page break before an inline picture with no
text breaks the page before the picture`
- `apps/docs/tests/pagination-column-breaks.test.ts`: `a column break inside a paragraph moves
the text after it to the next column`, `from the last column the column break turns the page`,
  `in a single-column section the column break turns the page`, `measureBlocks reports a column
break with text on both sides as an inner cut, not a break after the paragraph` (and with a
  picture before or behind it); E2E `docs-columns.spec.ts`: `a column break alone in its paragraph, or
behind a picture, moves only what follows it`
- `apps/docs/tests/page-break-run-rpr.test.ts`: `a column break is hidden where it would add a line,
and ends the line of text before it`
- `apps/docs/tests/pagination-section-starts.test.ts`: `a final section without a type after a
continuous section starts a new page`, `continuous sections all the way keep the first content
on page 1`, `with splitPgBreakAndParaMark the paragraph mark takes a page of its own`,
  `with splitPgBreakAndParaMark the line of a page break alone never opens a blank page`,
  `without the setting the break and the section start turn one page`, `text after the last
page break keeps the mark on its line`
- `packages/docx-engine/tests/split-page-break-mark.test.ts`: `the splitPgBreakAndParaMark
compat flag is read from the settings`
- `apps/docs/tests/page-break-phantom-css.test.ts`: `the phantom line after a page break inside
nested run marks is hidden`
- `apps/docs/tests/leading-break-line.test.ts`: `the break line of a leading page break stays on
the page, never opening a blank one`, `measureBlocks marks the cut of a break with no text
before it`, `a cut after text keeps its line rules: a first segment that does not fit moves`

- **A paragraph that opens with a page break gets its page gap.** When its line holds tab runs
  bigger than its text (prison-population-*), the page turn falls in the few pixels above the
  paragraph's measured top, below the last line of the paragraph before; the canvas then built
  no gap at all ("no line anchor at page boundary") and drew every page as one sheet. The turn
  now opens at the next block when it lies past the last line of the block holding it (within
  24 px).

Tests (`e2e/web/docs-pagination.spec.ts`): `a paragraph opening with a page break below tab-stop
rows still gets its page gap`

- **The line after a page break inside a paragraph gets its page gap, whatever its runs.**
  Pagination turns the page at the ink top of the first text after the break (the
  `innerBreaks` of `measureBlocks`), but the canvas looked the line up by the top of its
  highest run: a tab run bigger than the text (prison-population-monthly-*) or a superscript
  (`fdo65655`, `fdo64238_a`) sits a few pixels higher, no line matched, no gap was built and
  pages drew as one sheet. The gap build first asks for the text after a page or column break
  whose ink top is the boundary (`breakLineAnchor`), then for a line start at the boundary.
- **Every page the pagination made gets a frame.** A page turn that no line starts at or below
  (the blank bottom of a table row, a picture the cut crosses: `WC023-Table-4-Row-Image-*`,
  `Rec2013_035`, `Rec2017_006`, `testchartoleobjectembeddings`; the last pixel of a final
  empty paragraph: `equation-1`) built no gap, so the canvas drew fewer page frames than the
  status bar counts. It now gets a zero-height cut marker at its Y (the row or paragraph
  element plus the cut's offset in it, `LineAnchor.dy`), like an in-row cut across several
  cells. Where pages break is not changed here.

Tests: `apps/docs/tests/pagination-break-anchor.test.ts`: `anchors the text after a page break
whose ink top is the cut, below a taller run on the same line`, `finds no break anchor when no
break's text starts at the cut`; `apps/docs/tests/pagination-gaps.test.ts`: `marks a page turn
no line starts at by its Y below the element top`; `e2e/web/docs-pagination.spec.ts`: `a page
break before a line that opens with a superscript still gets its page gap`

- **A page of the canvas is as tall as its paper.** Where a page break inside a paragraph, or the
  turn between two lines of a paragraph or of a cell, ends a page early, its gap takes the room that
  is left, as a turn between two blocks does, and the page's notes stand at the foot of the paper
  (35 of the 150 files with several pages drew such a page short: page 2 of `wDateValueFormat` was
  507 of 1123 px). A turn inside a row of several cells is a real gap too, with its margins, header
  and footer: each cell that goes on makes the same room above its first line on the new page. It
  was a dashed line without room. It still is where the line that goes on stands in a table within
  the cell, which has no position of its own.

- **Canvas and print turn the page at the same paragraph.** Both measure the text with no page gap in
  it (`.measuring-natural`): a gap keeps the space after one paragraph and the space before the next
  from sharing their room, so the canvas measured more than print does, and by where the turns of the
  pass before had been. `roomAtTurn` then divides the room between the two: what is above the turn
  ends the page, and may run into the bottom margin as Word lets it; what is below begins the next
  page. At a turn that is not the start of a section nothing is below it: Word drops the space before
  of a page's first paragraph (45 of the 49 such turns found in Word's PDFs of files in compatibility
  mode 15; the other 4 are in files with odd headers). (16 paragraphs of 60 words with 9 and 24 pt
  between them: 180 of the 960 words stood on another page than in print, and every page was 27 px
  higher than its paper.)
  A paragraph with "page break before" clears a picture or box that hangs below the page before, which
  no longer reaches it on paper. At an ordinary turn, which is not known while measuring, such a box
  still narrows the first lines of the next page.
- **The room before a section that begins a page** is divided as if its first paragraph still stood
  below the one before: that one keeps its space after, and the new page begins with the rest
  (`foldSectionLeads`, once for the canvas, print and the page numbers of headings). Word shows
  24 pt before and 9 after as 15 on the new page (`c3a8d920d05f` page 10, `5d7f35fbaaf4` page 14), and
  the whole space before only where nothing stands after the paragraph above (`f2fcad974a48`,
  `f930887d8291`). With the whole 24 pt the figure and the caption of that page 10 do not fit on it.
  The rest takes room on the new page. A page break at the same place drops it, as before.

Tests: `apps/docs/tests/page-gap-full-sheet.test.ts`: `when a page break inside a paragraph ends it
early`, `when it ends between two spaced paragraphs`, `when the turn falls in a row whose cells all
go on`; `e2e/web/docs-columns.spec.ts`: `the canvas has every word where print has it: kept
paragraphs with space before and after, in one column`, `… a paragraph that begins a page behind a picture that hangs below its text`, `… spaced paragraphs in sections that begin a
page`; `apps/docs/tests/anchor-shift-measure.test.ts`: `the room before a section that begins a page is
divided as in Word`

- **A pagination pass never moves the selection.** Gap and cut decorations change by
  history-free meta transactions that keep the document and the selection, and ProseMirror
  does not read the page's selection while the editor is not focused (a dialog is open). A
  pass that redraws the nodes meanwhile may leave the page's own selection moved; ProseMirror
  writes its selection back when focus returns. A Docs dialog gives the focus back through
  the editor (`view.focus()`), which writes the selection into the page with the focus: the
  browser's own focus puts the caret at the start of the text, and ProseMirror keeps that
  caret as the selection when the user clicked in the text less than 300 ms before (build 25:
  click, Ctrl+A, Ctrl+D and Escape that fast lost the selection). A focus-time write-back of our own was tried
  (2026-11-27) and dropped: with public API only, ProseMirror read an AllSelection back as a
  text range and the Font dialog's selection check refused the change.

Tests: `e2e/web/docs-format-dialogs.spec.ts`: `a pagination pass while the Font dialog is open
keeps the selection it applies to`, `Docs Font dialog applies both tabs and saves character
formatting`; `apps/docs/tests/modal-dialog.test.ts`: `a Docs dialog gives the focus back to the
document through its editor, which puts the selection back with it`

## 5. Footnotes

- **Style.** A note entry is laid out with its paragraph's style (`w:pStyle`, usually
  `FootnoteText`), else Normal: its size, line spacing, space before/after and indents
  (`w:ind` left, hanging or first line; a direct `w:ind` on the note paragraph wins). A
  style without its own font takes the document default font (`w:rPrDefault`), as in Word,
  not the editor's fallback face. The entry text is black (`auto`), like Word.
- **Character styles.** A note run's `w:rStyle` applies to that run (the `Hyperlink` style
  inside a note is blue and underlined); the run's own properties win over its style.
- **Place.** Footnotes sit inside the text area, at its bottom: the separator row and the
  entries end at the bottom margin line, on every page, the document's last page included.
  The separator is Word's: a black rule 2 in long (clamped to the column).
  On the canvas the page breaks where the sheet does: the room kept for a paragraph's notes is no
  part of the paragraph when the block at a page end is looked up. Acceptance:
  `does not take the room kept for the footnotes of a block for the block`.
  Vertical text: docs-vertical-text.md, Footnotes.
- **A note that goes on.** A line stays when the first line of its last note fits below it (and its
  other notes whole). The rest of the note opens the notes of the next page of the section, below a
  separator as wide as the text area, Word's continuation separator, and takes pages of its own while
  it needs them. In sections of several columns the notes stand below all of them.
  How the pages are counted: docs-page-pieces.md.
- **Notes of tables.** A page of a table keeps room for the notes marked in its own rows and, in a
  row cut over two pages, in its own lines; the separator only stands on pages with a note. Text
  beside a floating table leaves the room of that table's notes.
- **Which notes.** A page carries the footnotes whose marks stand on it now, with the numbers
  the marks show: a note inserted, moved or deleted since the file was read counts at once, on
  the canvas, in Print Preview and in the PDF. A mark in a nested table reserves room on the
  page of its enclosing row. The endnotes, and the notes at the last page's
  bottom, are those whose marks stand in the text, in the order of the marks
  (`renderer/note-marks.ts`). Typing reuses an unchanged block’s note reservations while its
  section, source styles, note numbers and note bodies stay the same. Refreshing a table of
  contents updates its page numbers in place so the measured blocks still belong to the page
  when it collects its notes.
- **Numbers.** When a mark is put in, moved or taken out, by hand or by any command, the marks
  after it are numbered anew in the same Undo step, as the reader numbers them: from the start
  number of their section, and from the start again where the file says so (`w:numStart`,
  `w:numRestart="eachSect"`; a restart on each page counts on). So they are when a section break
  goes, and when the rest of a long file loads after such an edit. Notes marked in blocks that are
  drawn as read, the caption of a kept picture too, are counted and have their place at the foot
  of the page, but the number drawn there stays as read until the file is
  opened again (`editor/extensions/note-numbers.ts`). Other edits leave the numbers alone.
- **Separator line.** On the canvas and in Print Preview a page with footnotes reserves the
  separator entry's paragraphs (`w:footnote w:type="separator"` in footnotes.xml) above them.
  Each explicit line takes its paragraph's line height or the height of its tallest inline
  picture, whichever is greater. Each paragraph uses its style (Normal when it names none)
  with its spacing, its direct `w:spacing` winning. Word writes
  a single line without spacing (about 18 px in Calibri 11); a separator paragraph with no
  properties takes Normal's line and space after (`use_of_force_technical_report`: 12 pt,
  1.15 lines and 10 pt after, about 35 px). Without a separator entry the page reserves the
  fixed 16 px strip. The drawn rule stays at the top of the notes; the rest of the
  reservation is blank space above it.
- **Empty notes.** A note whose paragraph holds no text and no number mark still takes its
  line (and its spacing) at the page bottom, as in Word; it is reserved and drawn like any
  other entry. In `tdf90810short`, note 3 has no runs and inherits 1.15 line spacing and
  200 twips of space after. The three entries end at the 1046.9 px bottom margin on Word's
  first page, with note 1's text at 968.9 px.
- **Consecutive empty body paragraphs above notes.** An empty paragraph followed by
  another empty paragraph needs its full line box and spacing before the footnote area.
  In `tdf90810short`, Word moves both empty body paragraphs after “blasphemy
  (evil-speaking).” to page 2. The next visible text starts at 171.6 px on Word's page 2.
  The rule is deliberately narrow, a measured stopgap rather than Word's general rule:
  applied to every empty paragraph above notes it also moved an isolated empty paragraph at
  the foot of page 7 of `9b06c41cc198-correctional_services…` (90 pages either way, score
  0.8508 to 0.8502), and which of the two Word does there is not measured yet.
- **A page that ends inside a table.** When the page turns between two rows of a table, the
  page's footnotes are drawn at its bottom like on any other page, inside the in-table page
  gap. They are not moved to the end of the document (`form_footnotes`: the note referenced
  in the first table printed after the last page's text, Word draws it on page 1).
- **Hidden words.** Hidden text in a note (`w:vanish`, its style's included) is not drawn and takes
  no room, on the pages, in Print Preview and in the PDF, as in the body. The note's editable text
  holds it, and a copied note keeps it hidden.
- **Tracked deletions.** A note whose text is a tracked deletion (`w:delText`, its reference
  deleted with it) is not an empty entry: its text is shown struck through, as Word's
  markup view does; the note's editable text holds the live text only. Where the view hides the
  change of a note's mark (a deleted one in the final views, an inserted one in Original), the page
  has no such note, and the other marks keep their numbers (`RP050`, `tdf141660`): `a note whose mark
is a tracked change goes where the view hides the change` in `apps/docs/tests/note-marks-view.test.ts`.
  So it is with the marks in a deleted or inserted row, cell or block (`a note goes with the deleted or
inserted row its mark stands in`, same file), and the notes that stay keep the line of their own
  mark (`a mark the view hides takes no note band from the marks after it`, same file).

Tests:

- `packages/docx-engine/tests/note-styles.test.ts`:
  `a hidden run of a note is marked, and a rebuilt note keeps it hidden`,
  `a note run takes its character style (Hyperlink is underlined and blue)`,
  `a run's own properties win over its character style`,
  `a note keeps the direct indent of its paragraph`,
  `a tracked-deleted note keeps its text, struck through`
- `packages/docs-core/tests/note-style.test.ts`:
  `the note style's hanging indent is resolved`,
  `a direct note indent wins over the style`,
  `a note style without a font takes the document default font`
- `packages/docx-engine/tests/notes.test.ts`: `reads the separator entry’s own paragraph
spacing, not the continuation separator’s`, `a bare separator paragraph resolves through the
defaults like any note paragraph`
- `packages/docs-core/tests/note-style.test.ts`: `the separator line is sized by its
paragraph: Normal with its spacing, or its direct spacing`
- `apps/docs/tests/footnote-separator.test.ts`: `the page reserves the separator line of the
document, not a fixed strip`, `consecutive empty body paragraphs move when the first
cannot fit above footnotes`
- `apps/docs/tests/document-runtime.test.ts`:
  `Print Preview leaves room for the lines and picture of a footnote separator`,
  `a footnote in a nested table takes room on the page of its row`,
  `the pages carry the footnotes whose marks stand in the text now`,
  `typing keeps the footnote reservation of an unchanged paragraph`,
  `refreshing a contents page number keeps the measured blocks live for footnotes`,
  `a <kind> leaves the foot of the page with its mark, and comes back with it`
- `apps/docs/tests/note-insert-renumber.test.ts`:
  `a mark deleted by hand moves the later ones up, and one Undo puts all back`,
  `a new note keeps the start number and the restart of each section`,
  `a note marked in a block that is drawn as read is counted`
- `apps/docs/tests/note-indent.test.ts`: `a note does not draw its hidden words`,
  `a note entry draws its hanging indent`,
  `an empty note entry keeps its line`
- `apps/docs/tests/last-page-footnotes.test.ts`:
  `the last page's footnote area ends at the bottom margin line`,
  `the anchored footnote area draws each entry in its own style`
- `apps/docs/tests/pagination-gaps.test.ts`: `an in-table page gap draws the page's
footnotes in its fill`

## 6. OMML equations

- **Display or inline.** An `m:oMathPara` is a display equation, and so is a paragraph whose
  only content is a bare `m:oMath`. A bare `m:oMath` next to any text of its paragraph, even a
  space, is inline: it flows with that text. For a whole paragraph this follows every edit, as
  in Word (a math zone that fills its paragraph is a display one: Murray Sargent, "The Math
  Paragraph"): the one equation left after Accept or Reject, or once the text beside it is
  deleted, is drawn as a display equation at once, without the paragraph's first-line or
  hanging indent, and text typed beside it makes it inline again. Only the drawing changes (a
  decoration of the line-factor plugin): the file keeps its bare `m:oMath`. While an input
  method composes, the drawing waits for the end of the composition. Several bare equations
  left together, such as a tracked one and the one that replaces it, stay inline on one line
  (Word merges adjacent math zones; how it draws a tracked pair is not verified), and so does
  an equation left alone in a list item, beside its marker; reopened, untracked ones are
  display equation blocks. Gap: Word also draws an equation alone between two line breaks as a
  display one; here it is inline.
- **Display equations in a paragraph.** An `m:oMathPara` in a paragraph with text of its own
  (sentence, Shift+Enter, equation) is an atom of that paragraph, so the text is shown, read,
  exported and kept by an edit. The atom is drawn on a line of its own, in display size and in
  the font of a display equation block, and keeps its `m:oMathPara` when the paragraph, the
  equation or an AI rewrite around it is saved; an edited paragraph writes one `m:oMathPara`
  for each equation of a wrapper that held several. An AI rewrite matches equations by their
  LaTeX, each old one once and in order, so the same equation inline and on a line of its own
  stays both. What stands around an equation (a tracked change, a comment, a content control, a
  link) stays: docs-source-roundtrip.md, Writer hygiene.
- **Alignment.** A display equation is placed by `m:oMathParaPr/m:jc`: `left` and
  `right` as given, `center` and `centerGroup` (the default) centred; the paragraph's own
  `w:jc` does not move it.
- **Everywhere.** A display equation inside a table cell (or another nested paragraph) is
  kept and drawn as math, aligned by its `m:jc`.

Tests:

- `packages/docx-engine/tests/math-display.test.ts`:
  `oMathPara jc sets the display equation's alignment`,
  `a bare oMath next to text in its paragraph is an inline run`,
  `text beside a display equation stays in its paragraph, and an edit keeps both`,
  `several display equations beside text keep a wrapper each`,
  `a display equation inside a table cell is kept`
- `apps/docs/tests/math-display-align.test.ts`:
  `a display equation is drawn at its m:jc alignment`,
  `a display equation beside text is drawn as display math at its m:jc alignment`,
  `a display equation inside a table cell is drawn as math`,
  `the bare equation left after Accept or Reject is a display equation at once`,
  `a bare equation is inline while text stands beside it, and a display one without`,
  `a bare equation left alone in a list item stays inline, beside its marker`,
  `a bare equation alone in a table cell is a display equation`,
  `a display equation in a paragraph has the font of a display equation block`
- `packages/docx-engine/tests/mathtype-roundtrip.test.ts`: `gives a standalone MathType equation the
spacing of its paragraph`
- `apps/docs/tests/svelte-insert.test.ts`: `re-editing a display equation beside text keeps its
m:oMathPara`
- `apps/docs/tests/ai-formula.test.ts`: `an AI rewrite of the text beside a display equation keeps
its m:oMathPara`, `an AI rewrite keeps the same equation inline and on a line of its own apart`
- `e2e/web/docs-display-equations.spec.ts`: `a display equation beside text takes a line of its own`,
  `an equation left alone in an indented paragraph is centred on one line`

That paragraph is drawn without its first-line indent; the ruler still shows the one its style
gives (`apps/docs/tests/ruler-indent.test.ts`: `the ruler shows the style’s first-line indent
beside a lone equation`).

## 7. Drawing shapes

DrawingML shapes, groups and canvases (`wp:anchor` / `wp:inline` with `wps`, `wpg`, `wpc`) and
their VML twins, as Word draws them.

- **Hidden drawings.** A drawing whose `wp:docPr` has `hidden="1"` (or `true`) is not drawn, in the
  body or a header/footer, inline or anchored; its XML is kept and saved back unchanged.
- **Aligned anchors.** `wp:align` in `wp:positionH` (`left`/`center`/`right`, and `inside`/`outside`
  as left/right on a page without mirrored margins) places an anchored text box or shape like a
  picture: against the margin box, the page, or (single-column section) the column. An in-column
  square-wrapped box aligned this way floats at that place, the body text flowing on its wider
  side.
- **Vertically aligned sections** (`w:vAlign` `center` or `bottom`). The text moves down on its page,
  and the pictures and boxes that hang from a paragraph or a line move with it; those placed from
  the page or the margin stay. The canvas, print and PDF export place them alike (E2E
  `Docs vertical alignment moves the drawings that hang from the text, not those of the page`).
- **Top-and-bottom pictures at an offset.** A picture wrapped top and bottom with a numeric
  `wp:positionH` offset sits at that X (from the column, or from the page edge for
  `relativeFrom="page"`), not centred (`strict`: a page-anchored logo 1 in from the page edge
  is drawn at the left margin). A run-level picture with a numeric page- or margin-relative
  Y uses the anchor paragraph's page. Lines above the exclusion band stay there and lines
  intersecting it resume below it. The band reserves the picture height and its top and
  bottom wrap distances once. Not yet: a band that would have to reflow text before its
  drawing run, multiple bands in the same paragraph, or an anchor paragraph split across
  pages. A square, tight or through run picture at a page or margin Y (an offset or an aligned
  place) takes the same band, as wide as the picture, so the text beside it wraps round it
  (docs-picture-tab-ui.md).
- **Line width and dash.** A line or connector shape draws its own `a:ln w` and `a:prstDash`
  (Word's patterns in line widths: `dash` 4-3, `lgDash` 8-3, `sysDash` 3-1, `dot` 1-3, `sysDot`
  1-1 and the dash-dot mixes; a VML stroke's `dashstyle` the same), in the `a:ln` colour (scheme colours included) before the style's
  `a:lnRef`. A box thinner than its stroke grows about the line's centre so the stroke is not cut,
  and a line no taller than its stroke is drawn level. One that leans by up to 3 px over its whole
  height is drawn upright, in the 12 px band of a vertical line, so its arrowhead is whole.
- **Turned text in a text box.** The text runs down or up the box as `wps:bodyPr vert` or the VML
  `layout-flow` says, also while it is edited; its lines are as long as the box is high, and such a
  box does not grow with its text. Not yet: the spacing between its paragraphs, and text boxes of a
  header.
- **Shapes in a line of text.** A shape without text that stands inline among words (a rule across the
  paragraph, `128197_compat15`) is drawn at its place, from the VML twin in `mc:Fallback`; its XML is
  saved as it was. One without such a twin is not drawn. Words beside a VML shape that draws nothing
  (an empty text box without line or fill) or that we cannot draw stay an editable paragraph or list
  item, not an "Embedded object" card. A floating `v:line` or straight connector (shape type 32;
  `glad/vml-line.ts`) is drawn at its place on the page or beside its paragraph as an anchored
  picture of its run, turned, dashed and with filled arrowheads as the file says; one placed by a
  keyword is not. In a table cell it is drawn over the cell, unless it is placed from the page. A
  paragraph with such a line can be edited, and a save keeps all its words and marks; words that
  share a run with a note's mark get a run of their own, in every paragraph. A paragraph that only
  anchors floating drawings keeps its empty line, as high as its mark says.
- **Pictures beside a paragraph with space before.** A run picture without text wrapping counts its Y
  from above the paragraph's own space before, as Word measures it in every compatibility mode
  (`tdf160049_anchorMargin14` and `15`); space before that only the style gives is not counted.
- **Pictures in the line beside floating drawings.** When a paragraph anchors VML boxes and drawings,
  the picture that stands in its line is drawn there with the paragraph's words.
- **VML groups.** A floating `v:group` is drawn shape by shape, with or without text in it: its
  pictures, straight-sided shapes, text boxes and lines. The group may be placed from the page or its
  margins; its shapes then stay at that place on the page like a page-relative text box.
- **VML places.** `margin-left` and `margin-top` of a floating VML shape, picture or group are read in
  every unit Word writes (`216pt`, `4in`, `0`).
- **Shape fills.** A text box or shape is filled with its linear gradient (`a:gradFill` with `a:lin`;
  a VML `v:fill type="gradient"` with its `color2`, `colors`, `angle` and `focus`), and a fill with
  an opacity below 1 lets what is behind it show. The model keeps the gradient beside the one
  colour it stands for (`fill`): another colour chosen for the shape replaces it, and an unchanged
  one is saved as it was. Not yet: path gradients (one average colour) and the gradients of shapes in
  a header.
- **Shadows.** A shape or text box with a fill or an outline, and a picture, has its outer shadow
  (`a:outerShdw`, VML `v:shadow`) at its distance, direction, blur, colour and opacity; it falls the
  same way when the shape is turned. A glow (`a:glow`) without a shadow is drawn as one that falls
  nowhere, as wide as its radius, full in colour over half of it. Display only, saved as it was.
  Not yet: shadows that are scaled or slanted (`sx`, `kx`, a VML `matrix`), those of shapes in a header and of text alone.
- **Shapes in the theme's styles.** A gallery shape without a fill or effect of its own has the
  gradient and the shadow its `a:fillRef` and `a:effectRef` point at in the theme
  (`glad/theme-styles.ts`), in the colour the reference names. `a:satMod` is not counted, so a pale
  stop is a little greyer than Word's.
- **Pictures in a line of text** show their colours (`a:lum`, `a:grayscl`, `a:biLevel`) and only what
  their crop leaves (`a:srcRect`), like a picture with a paragraph of its own. The crop is drawn with
  `object-view-box`, which Chromium has: Firefox and Safari show the whole picture squeezed, as
  before. An HTML or EPUB export cuts the data itself, so that the hidden part is not in the file
  (`what a crop cuts off a picture stays out of the HTML file and the book`). A picture's outline may have a theme colour, and a picture cut to a `roundRect` or an
  `ellipse` has round corners; the other shapes a picture can be cut to are not drawn.
- **Preset adjustments.** A preset shape is drawn with its own `a:avLst` values (the point of a
  `homePlate`, the corners of a `roundRect`, the depth of a star).
- **Groups and canvases.** Children of a group (`wpg:wgp`, nested `wpg:grpSp`) map through each
  group's `chOff`/`chExt` onto its `off`/`ext`, sizes included (mapped from the child's own `a:ext`,
  never from a rounded pixel size). A drawing canvas (`wpc:wpc`) places its shapes and
  pictures at their own offset and size inside the canvas (never stretched to the canvas extent),
  over the canvas background (`wpc:bg` fill, `wpc:whole` outline); an inline canvas keeps its own
  height in the flow. A straight line with no width (a vertical connector) is drawn down the
  middle of a narrow band, centred on the line.
- **Drawings in table cells.** A picture anchored in a table cell with `layoutInCell="1"` is laid
  out in the cell: its page- and margin-relative offsets measure from the cell's paragraph and
  column, not from the page. With `layoutInCell="0"` it keeps the page frame. A shape follows
  the same rule, and its `wp:align` counts in the cell: centred or right in it, at the left when it
  is the wider one (WC048, WC049).
- **Bent and curved connectors** draw their own `a:avLst` bends, which may lie outside the shape's
  box, with their flips and the arrowheads of `a:headEnd` and `a:tailEnd`.
- **Right-to-left paragraphs of a text box** start at the right, in a box edited in place and in
  one drawn from its model.
- **VML shape types.** A `v:shape` whose type's path has formulas (a triangle, a chevron) is drawn
  as that type at its default adjust values, not as its box, also in a group. A path of its own may
  have Bézier curves and start at any `coordorigin`; one with arcs is not drawn.
- **Arrowheads** are filled triangles in the line's colour, as Word's `triangle`, `stealth` and
  the others nearly are; only `type="arrow"` is two open strokes.
- **Flips.** A shape flipped left to right has its outline mirrored and its text as it was; one
  flipped top to bottom has its text turned half round too, so `rot180-flipv`'s text stands
  upright. A flipped picture in a group is mirrored whole. The outline of a preset shape is as
  wide as its `a:ln w`.

Tests (`packages/docx-engine/tests/drawing-shapes-fidelity.test.ts`):

- `a hidden anchored shape is not drawn`
- `a hidden inline picture is not drawn but is kept for save`
- `a centred square-wrapped text box floats at the column centre` (it keeps Word's plain Square
  wrap in the Wrap Text control: `apps/docs/tests/floating-z-order.test.ts`, `shapeWrapOf reads
the mode out of the box fields`)
- `a shape in a line of text is drawn there from its VML twin, and keeps its XML`, `words
beside a VML shape that draws nothing stay a paragraph of their own kind`, `a floating VML line is
drawn from its run, with words beside it or alone`, `a floating VML line in a table cell is drawn over the cell and takes no
room`, `a VML group without text is drawn shape by shape, at its place on the page`, `a VML group
beside words, or with a space in its style, is drawn whole at its place`, `a picture in the line
beside a floating VML connector is shown`
- `packages/docx-engine/tests/vml-line-roundtrip.test.ts`: `an edit beside a floating VML line keeps
…, or the paragraph is protected` (one a kind of content), `a comment keeps its words beside a
floating VML line`; `packages/docx-engine/tests/vml-body-shapes.test.ts`: `is a line over the
paragraph own empty line, not an object chip`, `keeps its dashes and its arrowhead`
- `packages/docs-core/tests/run-picture-align.test.ts`: `a picture counts its Y from above the space
before of its paragraph, as Word does`
- `packages/docx-engine/tests/vml-textbox.test.ts`: `reads which way the text of a box runs`;
  `packages/docs-core/tests/textbox-wordart.test.ts`: `turned text runs down or up its box, in lines as
long as the box is high`; `packages/docx-engine/tests/shape-display.test.ts`: `a line that leans by a
pixel is drawn in the band of a vertical one`
- `packages/docx-engine/tests/vml-textbox.test.ts`: `keeps the picture in the line of a paragraph that
also anchors a picture and a box`
- `packages/docx-engine/tests/vml-textbox.test.ts`: `reads a place in whole inches and a nought
without a unit, as Word writes them`
- `a linear gradient is read with its stops, its angle and the one colour it stands for`, `a VML
gradient has the colours between its two, and a VML fill its opacity`, `a shape in the
theme's styles has the theme's gradient in its own colour, and its shadow`, `a shadow is read with its
offset, blur and colour, and a slanted one is left out`, `a preset shape keeps its own
adjustments`; in `apps/docs/tests/shape-svg.test.ts` `a gradient is painted until the fill is
another colour`, `a clear fill lets what is behind it show`, `a shadow falls the same way beside a
turned shape, a picture or a preset`, `a preset is drawn with its own adjustments`
- `apps/docs/tests/image-rotation.test.ts`: `a picture in a line of text shows only what its crop
leaves`, `the round corners of a picture are those of its crop window, else its own`
- `packages/docx-engine/tests/image-wrap.test.ts`: `reads the round corners and the shadow of a
picture`
- `a thick long-dashed connector keeps its width, dash and own colour`
- `apps/docs/tests/image-page-relative.test.ts`: `a top-and-bottom picture sits at its
page-relative X, not centred`, `a top-and-bottom picture at a page Y sits below the anchor
paragraph's earlier lines`
- `packages/docs-core/tests/textbox-wordart.test.ts`: `a line shape draws its own width and Word dash pattern`
- `a vertical line in a group is a band around its stroke at its place`
- `canvas children sit at their own offsets over the canvas background`
- `an inline canvas draws its picture at the picture own size and offset`
- `a layoutInCell picture measures its margin-relative offset from the cell`
- `a layoutInCell shape is placed and aligned in its cell, another one on the page`
- `a connector keeps its bends, its flips and the ends its arrows stand at`, and in
  `apps/docs/tests/shape-svg.test.ts` `a bent connector turns where its adjust values say, also
outside its box`
- `packages/docs-core/tests/textbox-wordart.test.ts`: `a right-to-left paragraph of a text box starts
at the right`
- `packages/docx-engine/tests/wordart-vml.test.ts`: `a shape of a group is outlined at its own stroke weight, else 1 px`
- `packages/docx-engine/tests/vml-shape-svg.test.ts`: `draws a path of curves from the corner its
coordinates start at`
- `packages/docx-engine/tests/vml-shape-svg.test.ts`: `a shape type's path with formulas is drawn at
its default adjust values`
- `apps/docs/tests/shape-svg.test.ts`: `a line's arrowhead is filled in its colour and the line ends
under it`, `an open arrowhead is two strokes`, `left to right: the outline is mirrored, with the
text rectangle, and the text is not`, `top to bottom: the text turns half round with the
shape`, `an outline takes the width of its line`
- `children of a group with tiny child units keep their mapped size`

## 8. Charts

- An anchored chart (`wp:anchor`) that shares its paragraph with plain text (no field) keeps
  the text as the paragraph's own lines, like a SmartArt (section 1): it floats to its column
  side beside the text (square or tight wrap), over it (`wrapNone`), or below it. The text is
  no longer drawn as a caption under the plot; a caption field (SEQ) still is.
- An inline chart sits where its paragraph's alignment puts it: left by default, centred or
  right for `w:jc` (direct, else the paragraph style's). The chip border is hover chrome only.
- Text written before an inline chart in its paragraph stays on the chart's line, before it,
  its baseline on the chart's bottom edge, as Word draws an inline object; only text after
  the chart is a caption under the plot (`strict`: "This is a chart:" beside the plot, not
  a line below it).
- The chart-space fill (`c:chartSpace/c:spPr` solid fill, theme colours and `lumMod`/`lumOff`
  applied) fills the chart area, and the title takes its text colour.
- **Text.** Every chart text is in the document's font. A text the file gives no size, weight or
  colour is 10pt, regular and black; the title is 18pt and bold, an axis title 10pt and bold; the
  text properties of the chart space stand under all of them, value labels too (the title a fifth
  larger).
- **Places**, measured in Word's PDFs, with `f` the size of the text concerned: the plot keeps 11pt
  from the chart's edges; a title takes `1.25 f + 8.5pt` above it; value labels start 6.5pt from the
  edge and end `0.91 f` before the plot (a data table has its rows of `1.6 f` and the series
  names there); category labels stand `1.6 f` below it and take `1.48 f`; an
  axis title takes `1.22 f + 7.8pt`; a legend below takes `1.22 f + 10.7pt`, its key is `0.55 f`
  wide and its text starts `0.81 f` after the key's left edge.
- **Room.** The size of a chart, title included, is what the file says: a resize in one direction
  keeps the other. The plot keeps at least a quarter of it each way. The title takes at most 0.55 of
  the height, in whole lines; then the data table or, without one, the category labels, the legend and
  the axis titles are asked in that order, and one that finds no room is left out. A side legend sets its entries closer, then
  leaves out the last; a name too long for its place is cut with an ellipsis; a pie shrinks for the
  labels beside it. Tests: `apps/docs/tests/chart-room.test.ts`.
- **Bars.** With `n` series, a bar is `1 / (n - (n - 1) overlap + gap)` of its slot, from
  `c:gapWidth` (150 when absent) and `c:overlap` (0).
- **Axes**, as Word scales a value axis the file gives no numbers for: 5 % of room beyond the values,
  then steps of 1, 2 or 5 (times ten), at most ten of them and no closer than `1.9 f` upright or
  `3.2 f` side by side. It starts at zero, unless the values differ by less than a sixth of the
  largest. The ends and the step the file gives (`c:min`, `c:max`, `c:majorUnit`) are kept, also when
  values lie beyond them: a line to such a value is cut at the plot's edge and the value has no
  marker (`a line to a value beyond the axis is cut at the edge of the plot, without a marker`). A
  plot with a manual layout of its own (`c:layoutTarget` inner) stands in that place. Major tick
  marks are 3.17pt long, outside unless the file says inside, across or none; on a category axis they stand between the categories. Where the value axis crosses at the
  categories (`midCat`), the first and last one of a line or area chart stand on the plot's edges.
  An area is filled with its full colour, without an outline. Tests:
  `apps/docs/tests/chart-svg-draw.test.ts`, axes.
- Editing a native chart title creates it when absent or empty and leaves axis titles alone.
  Acceptance (`packages/docx-engine/tests/glad/chart-old-names.test.ts`):
  `adding a chart title leaves the axis title alone`.
- A chart of the 2014 extension read from a file (waterfall, funnel, treemap, sunburst, box and
  whisker, histogram, Pareto, map) is shown only: the save cannot write new data into its part,
  so a double-click opens nothing to edit and `edit_chart` refuses with the reason. One just
  inserted can be edited until the document is opened again.

- **Manual layout.** A legend with a place of its own fills it with as many columns as fit, each as
  wide as the longest entry; the free width is shared out beside and between them, the height among
  the rows. A title starts at the left edge the file gives. Test: `a legend and a title with their own
layout stand where the file says` in `apps/docs/tests/chart-svg-draw.test.ts`.
- **Depth.** The bars of a `c:bar3DChart` with right-angle axes (`c:rAngAx`) are as deep as they are
  wide (times `c:depthPercent`). A unit of depth goes `sin(rotY)` to the right and `sin(rotX)` up (20
  and 15 degrees when the file gives none). The floor is a bar and `c:gapDepth` (150 %) deep, the bar
  in its middle; the grid stands on the back wall, and the value axis has no room beyond the values.
  The top is 75 % and the side 60 % as light as the front (`3d-bar-label`, `tdf124243`). Cylinders
  and cones are drawn as boxes. Tests: `reads the depth of 3-D bars with right-angle axes` in
  `packages/docx-engine/tests/chart-parse-model.test.ts`, `bars with a depth stand before the back
wall` in `apps/docs/tests/chart-svg-draw.test.ts`.

- **Lines.** The line of a series in a line, scatter or radar chart has the colour and the width of
  its `a:ln` (2.25pt when absent, none for `a:noFill`), and its marker the shape and the size of
  `c:marker` (5pt when absent) with an outline of 0.75pt. With `c:smooth` it passes each point in the
  direction from the one before to the one after. With lines among the series, every legend key is
  19.2pt long and the text starts 21.4pt after its left edge. A series the file gives no colour takes
  the one of its `c:idx`. Test: `a line has the width, the bows and the markers of the file` in
  `apps/docs/tests/chart-svg-draw.test.ts`.
- **Combined charts.** Line charts after the first chart of columns, lines or areas are drawn over it
  and listed in the legend (`ChartDisplay.lines`). Series on a second value axis at the right are
  measured on that axis, whose labels stand right of the plot. Editing the data changes the first
  chart only. Tests: `reads the lines and markers of a series, and line charts over the columns` in
  `packages/docx-engine/tests/chart-parse-model.test.ts`, `lines over columns are measured on the axis
at the right` in `apps/docs/tests/chart-svg-draw.test.ts`.
- **3-D pies** (`c:pie3DChart`), looked at from `c:rotX` degrees (30 when absent): the height of the
  pie is `sin(rotX)` of its width, its side a quarter of the radius times `cos(rotX)`, 60 % as light
  as the slice. The first slice starts at `c:rotY`, in a flat pie at `c:firstSliceAng`
  (`pieChartRotation`). Test: `a tilted pie is flat and has a side under its lower rim` in
  `apps/docs/tests/chart-svg-draw.test.ts`.

Not yet: 3-D bars in perspective, 3-D areas and surfaces draw as 2-D; a lone anchored chart without
text keeps its flow place; a pie of pie (`c:ofPieChart`) is one pie with all its values; up and down
bars; a chart in a group; of combined charts, columns over areas, stock charts and a second scatter
chart, and the title of the right axis; dashed chart lines; logarithmic axes, minor tick marks, the height of a manual layout of the
title, and an axis title or a legend entry that runs over more than one line.

Tests:

- `packages/docx-engine/tests/anchored-drawing-text.test.ts`: `an anchored chart keeps the
paragraph text and floats at its anchor offset`, `a chart-space fill and title colour are
read`, `an inline chart follows its paragraph alignment`
- `packages/docs-core/tests/word-fidelity-render.test.ts`: `an anchored chart beside its
paragraph text floats to its column side`, `an inline chart is left-aligned unless its
paragraph is centred or right-aligned`, `a chart draws its chart-space fill and title colour`
- `apps/docs/tests/chart-caption-render.test.ts`: `text before an inline chart stays on the
chart's line, before the plot`
- `apps/docs/tests/ai-chart-tools.test.ts`: `a chart of the 2014 extension in the file offers no
data to edit, and edit_chart says why`

## 9. Multi-column sections, floating tables and table rows

- **Text beside the last part of a floating table.** Where a floating table goes on over pages and
  repeats its header, its last part stands below the header and the text beside it begins at the top
  of the page, also in Print Preview, print and PDF (docs-page-pieces.md).
- **A floating table shown in flow keeps its X.** A `w:tblpPr` table that the editor renders in
  the text flow (no room for text beside it, or taller than a page) still starts at its numeric
  `w:tblpX`: from the paper edge for `w:horzAnchor="page"`, else from the text column. It may
  reach into the left margin (never past the paper edge), and the distance it moves left is
  added to its spill allowance on the right, so a table wider than the text column keeps its
  `w:tblW` as Word does (`tdf109053`).

Tests (`apps/docs/tests/float-table-page-x.test.ts`):

- `a wide floating table anchored to the page starts at its tblpX and keeps its width`
- `a margin-anchored floating table in flow moves by its tblpX`
- `a table without tblpPr keeps its plain width cap`

- **Conditional table formatting through `basedOn`.** A table style's conditional format
  (`w:tblStylePr` first/last row or column) can turn its base style's bold off (`w:b w:val="0"`)
  and its colour back to automatic (`w:color w:val="auto"`); the derived style's cells then show
  plain automatic-colour text, as in Word. A row in bold white instead wraps to more lines and
  moves the table (`Rec2013_033`, "Table GA No Header" based on "Table GA Header Row").

Tests (`packages/docx-engine/tests/table-style-cond-off.test.ts`):

- `a derived table style turns its base style first-row bold and colour back off`

- **A vMerge group breaks between its rows.** A page break may fall between any two rows of a
  vertically merged group (`w:vMerge`); the merged cell's text runs on with the continuation rows
  on the next page (Word's PDF of `Weekly_Schedule`). The lines of a merged cell below the row
  that opens it belong to the rows they lie in: when that first row splits, it ends at its own
  bottom and is never stretched to hold them.

Tests (`apps/docs/tests/table-row-split-merged.test.ts`):

- `a merged cell line below its first row does not lengthen that row`
- `a split row opening a vMerge group ends at its own bottom; the group runs on`

- **A merged cell over exact rows is clipped.** When every row a merged (vMerge) cell spans
  has an exact height (`w:hRule="exact"`), the cell's text is clipped to the rows' summed
  height, as a single cell in an exact row is; the rows keep their heights instead of
  growing to the text (`tdf128959`: three exact 17 pt rows hold three lines of a numbered
  paragraph, the fourth line is cut, and the table splits between its second and third row
  like Word). Test (`packages/docs-core/tests/cell-clip.test.ts`):
  `a merged cell over exact rows clips at their summed height`.
- **Merged cells are measured at their own span.** On the canvas a merged cell's `rowspan`
  grows by the page-gap rows and repeated header rows drawn inside its span, so it still
  ends at its last row. While the pagination measures, those rows are hidden; the merged
  cells then take back their own `rowspan`. Kept grown over hidden rows, a merged cell
  reached past its group, the cells of the rows below shifted a column and wrapped a word
  per line, and a 22 px row measured 588 px: `Rec2013_035` came out 31 or 32 pages
  depending on where the previous pass had put the breaks (Word 31).

Tests (`apps/docs/tests/pagination-gaps.test.ts`):

- `while measuring, a merged cell spans its own rows again`

- **A page turn inside a row repeats the table header.** At an in-cell page gap, the canvas
  draws the leading `w:tblHeader` rows at their table columns, below the next page's header
  strip and above the continued row. The copies fill the height the slicer reserved and are
  display-only. When several cells continue, their text advances past the same gap
  (`ds_survey_data_dictionary-fr`, pages 2 and 5). See
  `an in-row page cut draws the table's repeated header rows` in `apps/docs/tests/pagination-gaps.test.ts`.

- **A row's own cell margins.** A row's table property exception (`w:tblPrEx/w:tblCellMar`)
  replaces the table's cell margins for the cells of that row; a cell's own `w:tcMar` side still
  wins (`tdf164907_rowHeightAtLeast`: the body rows reset the table's 284-twip top and bottom
  margins to 0, so each 850-twip "at least" row holds its line and the table fits one page).

Tests (`packages/docx-engine/tests/row-cell-margin-exception.test.ts`):

- `a row exception overrides the table cell margins of its cells`

- **`w:noWrap` in a fixed-layout table.** In a table with `w:tblLayout w:type="fixed"` a cell
  wraps at its column like any cell, `w:noWrap` or not (Word's PDF of
  `technical_dictionary_es_client_outcomes_22-23_fr`: 21 tall rows need five pages, not two). An
  autofit table keeps a `w:noWrap` cell on one line (`media-expenditure-by-campaign`, `tdf149649`).
  A line wider than the page cannot stay on one line: Word wraps that cell like any other
  (`054_contextual_documentation`: its definition cells ran past the paper edge on one line
  where Word's PDF wraps them, one page more). Growing the column to the whole line instead
  (tried 2026-11-27) took the room from the other columns and ran `media-expenditure` from 7
  to 12 pages; wrapping every line wider than its column ran it to 8.

Tests (`apps/docs/tests/table-cell-nowrap-width.test.ts`):

- `a noWrap cell of a fixed-layout table wraps at its column`
- `a noWrap cell of an autofit table keeps its text on one line`
- `a noWrap line narrower than the page stays on one line`
- `a noWrap line wider than the page wraps`

- **A merged cell over exact-height rows grows the group's last row.** When the text of a
  vertically merged cell is taller than the exact-height rows it spans, Word keeps every row of
  the group at its height except the last, which grows to hold the rest of the text; nothing is
  clipped. The grown last row then moves to the next page whole when it does not fit
  (`tdf128959`: three 17 pt rows hold a four-line merged cell; Word's PDF draws two lines in rows
  1-2 at the foot of page 1 and lines 3-4 in row 3 at the top of page 2). Clipping the merged cell
  at the rows' summed height (tried 2026-11-25) hid line 4 and left the page count wrong.

Tests (`apps/docs/tests/merged-cell-exact-rows.test.ts`):

- `the last exact row of a merged group takes the merged cell's extra height`
- `rows of a merged group that are not exact keep their declared height`

- **Tab-only runs do not size a line.** Like a run of spaces, a run holding only tabs leaves the
  line height to the text around it, whatever its own font size (Word's PDF of
  `prison-population-monthly-july-2013`: 8 pt rows between 12 pt tab runs are 9.2 pt lines, so
  49 rows fit page 1; we drew 11 pt lines and needed six pages for Word's four). Checked against
  the full 500-file Word run before it was kept (owner decision, 2026-11-25).

Tests (`apps/docs/tests/paragraph-strut-size.test.ts`): `tab-only runs do not size the strut`

- **Row-band cell borders of a table style.** The `w:tcBorders` of a `w:tblStylePr`
  `band1Horz` or `band2Horz` condition border the cells of each band like a cell's own
  `w:tcBorders`: `top`, `bottom`, `left` and `right` on the band's edges, `insideH` and
  `insideV` between its cells; a cell's own border on a side still wins. Word sizes each row
  with these borders: `Rec2013_005`'s 716 banded rows each carry a 1 pt white rule (17.04 pt
  rows in Word's PDF, where we drew 16 pt), two pages over the whole table. A row with its own
  `w:trHeight` takes no band border: its height already holds the rule in Word's PDFs
  (`Rec2013_023`'s and `Rec2017_006`'s at-least rows), where adding it ran each file one or
  two pages long. The first/last row and column conditions' borders are drawn too, as upstream
  does since its version of October 2026. Applied the same way they once made the single-row note
  boxes of `Rec2013_033` taller than Word's and the file one page longer (2026-11-26), so the
  row heights beside them stay to be checked against Word.

Tests (`packages/docx-engine/tests/table-style-cond-borders.test.ts`):

- `odd and even row bands border their cells`
- `a band inside rule parts its cells and the first row takes its own borders`
- `a band row with its own height takes no band border`
- `a cell's own border wins over the condition`

- **A paragraph style off the Normal chain takes no character format from Normal.** A
  paragraph style whose `w:basedOn` chain never reaches the default paragraph style inherits
  the document defaults only, for its colour, size, bold and italic as for its spacing:
  `Rec2015_018`'s Normal is red ("N-DO NOT USE") and its Body Text, based on nothing, is
  black in Word; we drew every body paragraph red.

Tests (`apps/docs/tests/doc-style-css-off-normal.test.ts`):

- `a style off the Normal chain resets the colour and size Normal sets`
- `a style based on Normal keeps inheriting them`

- **Autofit min-content words in their paragraph style's font.** An autofit table's column
  grows to its widest unbreakable word; that word is measured in the font, size and weight
  its run inherits from the cell paragraph's style (basedOn chain resolved) before the
  document defaults. Measured at the 10 pt default instead of a 9 pt "Table text" style,
  every column of `Rec2013_035`'s table 5 seemed too narrow, the growth was reclaimed from
  the widest column and the table came out about 50 px taller than Word's, which draws its
  saved grid.

Tests (`apps/docs/tests/table-autofit-style-size.test.ts`):

- `a cell word is measured at its paragraph style size`
- `a run's own size still wins over its paragraph style`

- **`w:hideMark`: the end-of-cell mark does not size the row.** In a cell with `w:hideMark`
  the mark of the cell's last paragraph is left out of the row height: when that paragraph
  holds no text (empty, spaces only, or only a picture or horizontal rule), its line is as
  tall as its picture, or nothing; a horizontal rule alone sits like a rule that opens a
  paragraph, about 5.5 pt under the row top. A row whose cells are all like that collapses
  to its borders and padding. `3401.0overseasarrivals…` lays its tables out with such rows
  (a 1.5 pt horizontal rule row about 6.5 pt tall in Word's PDF, 1 px spacer pictures);
  we drew a full line each and ran one page long. Paragraphs with text keep their line
  height.

Tests (`apps/docs/tests/cell-hide-mark.test.ts`):

- `hideMark is read from the cell properties`
- `the last empty paragraph of a hideMark cell has no line height`
- `a hideMark cell paragraph with text keeps its line height`
- `a cell without hideMark keeps its empty line`

## 10. Tracked paragraph revisions in the Markup views

Word opens a document with tracked changes in Simple Markup, which shows the text as if every
change were accepted (No Markup likewise; Original as if every change were rejected).

- A paragraph inserted or deleted as a whole has the change on its runs and on its mark, nothing
  more. It looks like inserted or deleted text in All Markup, is hidden in the final views when
  deleted and in Original when inserted (`22-accept-across`: "Two." was shown). Only a table, a
  picture or an equation block carries the change as a whole (`blockRevision`).
- A paragraph whose mark is deleted but whose text stays joins the next paragraph in the final
  views: its text and the next paragraph's text run on in one line (`22-accept-across`:
  "Four.Five eight.", `CZ002-Multi-Paragraphs-Mod`: "Video.When.You.To."). List items keep their
  own lines. One whose text is all deleted as well leaves no trace (`RP045`), and between two such
  paragraphs it carries the join on (`tdf141660`): `deleted paragraphs between two joined ones carry
the join on` in `packages/docs-core/tests/word-fidelity-render.test.ts`, `a paragraph whose mark is
deleted runs on into the next one in the final views` in `apps/docs/tests/track-changes-views-css.test.ts`.
- A paragraph whose text is all deleted but whose mark stays is an empty line in the final views
  (`merge_hidden_redline`), as is one typed into an empty paragraph in Original: `a paragraph that
loses all its words but not its mark keeps an empty line` in both test files.
- Approximation: the joined line keeps each part's own run formatting and takes the flow's
  paragraph spacing; Word gives the joined paragraph the properties of the last paragraph mark.
- **Paragraph marks.** Word tracks a paragraph's mark, which is its **end**, apart from its text:
  Enter inserts a mark, joining two paragraphs deletes the first one's. Docs holds the inserted and
  the deleted mark of a paragraph (`paraMarkIns`, `paraMarkDel`: author, date, id; both at once when
  one author inserted and another deleted it), for every paragraph, heading and list item of the
  body and of its table cells.
- **A cell of a nested table** is typed in as plain lines, so its changes come from comparing those
  lines with the cell's runs (`editor/nested-changes.ts`, loaded with the first click into a nested
  table or the first cell that holds changes). The cell is one text with a break for each paragraph
  mark; between the first and the last difference the old is struck and the new put in, a field or
  symbol whole. Somebody's change, a field and a paragraph mark between two differences stay where
  the text still has them: `what is typed on both sides of a change, a field or a mark at once leaves
it alone`. A picture deleted is struck too. One's own insertion goes outright, another author's is struck inside it. Such changes
  are in the list and in the count, and Next, Accept and Reject take each alone;
  its id for assistants stays while others of its cell are settled. Without Track
  Changes, typing leaves the changes already there. The cell shows them as the text does, in each
  markup view; with balloons, which a nested table has none of, a deletion stays struck in its line.
  A cell with a tracked change of format, or with a
  further table, takes no typing, and a click says so. Changes the file came with, in a cell nobody
  typed in, are settled by Accept All and Reject All only. While the code has not loaded (offline
  before its first use), an edit is not recorded and a notice says so once per document:
  `Track Changes warns once per document while the recorder of nested cells has not loaded`. Tests
  (`apps/docs/tests/nested-cell-tracking.test.ts`):
  - `a word typed in a nested cell is recorded, and nothing else of the file changes`
  - `typing on in a cell with one's own and another author's changes`
  - `an added line and a line taken out are recorded with their paragraph marks`
  - `Accept All and Reject All, and one change alone, give the expected files; Undo brings each back`
  - `typing without tracking in a cell with changes keeps the changes of others`
- **Settling.**
  - A change in the list covers text and the mark after it when one author made both alike; a mark
    alone is a change of its own. For agents a mark reads as `¶`.
  - Accept and Reject settle the text first, then the marks from the last to the first. A mark that
    goes (a deletion accepted, an insertion rejected) joins its paragraph with the next: the text of
    both, the bookmarks and comment ends of both, type and properties of the **last**, as Word. Where no
    paragraph follows (before a table, at the very end) an empty paragraph goes and another stays.
    The marks of a range that a file has between the two (`w:bookmarkEnd`, `w:moveToRangeEnd`) are no
    obstacle and stay round the joined paragraph: `a deleted mark joins its paragraph with the next past
the end of a bookmark between them`.
    A section break in the mark stays. Settled marks leave the saved file.
    - Before a table or block that is itself still to go the same way, a settled mark waits: it is
      out of the list and joins its paragraph with the next when Accept or Reject takes the table
      away, so changes settled one by one, in any order, end as all at once (`accept one by one
joins a paragraph over a table that goes too, as all at once does`). A file saved meanwhile
      still has the change, as the format cannot say that it waits. Enter at the paragraph's end makes
      a line that waits in its place, and stays until then. The wait ends in the same step
      as its reason, and the paragraph then stays: a row that stays, a table deleted by hand, a
      paragraph put between (`accept of a paragraph's mark never comes back or joins later when the
table is deleted by hand`; `apps/docs/tests/tracked-rest.test.ts`).
  - Text alone never takes its paragraph along: rejecting text typed into an empty paragraph leaves
    the empty paragraph.
  - A move (`w:moveFrom`, `w:moveTo`) is a deletion and an insertion of the moved text and mark; live
    text beside a moved phrase stays. One source and one destination with the same move name
    and author settle together. Ambiguous halves stay independent
    (`settling either end of a named move keeps one copy`). Once no moved content of a range is tracked any more, the save
    drops its marks (`w:moveFromRangeStart` …), whatever other moves are pending: `accepted leaves
no mark of where it began or ended`, `settled beside a pending one takes only the marks of its own
range`.
  - A split leaves the tracked change with the last part, whose mark is the old one.
  - Original shows a paragraph with an inserted mark joined with the next, as the final views show
    a deleted one.
- **Recording.** With Track Changes on, every edit of the body's text is recorded by comparing the
  document before and after it (`record-changes.ts`), so typing, an input method, paste, drag, cut,
  Find and Replace, commands and agents follow one rule: **Reject All gives the document as it was,
  and Accept All the text and properties the same edit leaves without tracking.**
  - The text is one flow of inline content, paragraph marks and whole blocks. What the edit's own
    steps kept stays; what they took is put back struck; what they added is inserted. Nothing is
    guessed from equal text, except after an input method, which reads the text from the page.
  - Enter inserts the mark of the part before the caret; the part after keeps the old mark with its
    section break. Joining two paragraphs strikes the first one's mark, and both stay on show. When
    the joined paragraph takes the first one's properties, as it does without tracking, that is
    recorded as a format change of the second.
  - The author's own insertion is taken out, not struck, a mark too: Backspace after Enter leaves no
    change. Another author's insertion is struck and stays theirs under the deletion.
    Accepting the insertion leaves the deletion pending. Rejecting the insertion removes the text
    (`the inserting author can settle text under another deletion`). Rejecting a tracked replacement
    restores the original comment spans (`a replacement across comment boundaries keeps both ranges`).
  - Bookmarks and comment ends stand where Reject All looks for them: those an own inserted mark
    holds in front of an old paragraph go to that one when an edit puts something between the two
    or joins the inserted paragraph to the one before it:
    `a paste before a bookmarked paragraph, typed over: Reject All leaves the bookmark in it`,
    `Reject All keeps a cell bookmark after Enter and Backspace on the new line`.
  - A struck text or mark is stepped over by Backspace and Delete, which then take the next live
    character, whole: an emoji of several code points is one. With no live character left that way
    in the paragraph, the caret waits at its edge for the next press.
  - What a plugin appends to Accept, Reject, Undo or a load belongs to it and is not recorded.
  - A format change on inserted or deleted text is a change of its own beside it, listed and settled
    apart. The change alone holds the whole format before it, with the run properties Docs has no
    field for as the file had them (`w:rPr` in `w:rPrChange`): rejecting one puts that back whole,
    and the save writes the record from it. Text typed into it is no part of the change.
  - A paragraph holds one record of a format change (`w:pPrChange` in the schema): one author and the
    properties before the first pending change. A further format change keeps those properties and
    takes the last author's name, so rejecting it gives the original paragraph. A join or a paste is
    no format change of a paragraph another author has reformatted: that one keeps its properties and
    its record. The paragraph a join takes away keeps its own record until the join is accepted.
    A run's record (`w:rPrChange`) follows the same rule.
  - Until the document is closed the record also holds the other author's change it was made over
    (`over`), which the file has no place for: settling only the last author's changes leaves that
    one pending. Rejected, they give its format and record back; accepted, they go into its old
    properties too, so that rejecting it later leaves them (`one author's format over another's`). A file opened with the one record gives the first properties.
  - Text put in place of a selection stands in front of the struck words of its paragraph; whole
    struck paragraphs stay in front of the new text.
  - A table cell is a flow of its own, recorded by the same rules even when a paste replaces
    whole cells at the same grid positions and spans
    (`Reject All restores the contents of cells overwritten by a table`,
    `Reject All restores both overwritten cells on screen and in the saved document`).
    Only a nested table deleted in a cell goes for good. The save writes a mark into the paragraph's own
    `w:pPr`; a format change rewrites the row. A deletion from text into a table cell, out of one
    or between two is refused, as no revision can hold it. A heading pasted with other text
    becomes a paragraph inside the cell, so the paste can be recorded without splitting the row
    (`a tracked paste of a paragraph and a heading stays in the cell`).
    Merging cells is not recorded, as in Word:
    the text it brings into a cell stays there on Reject. Nor is deleting a column, which goes for good.
  - A row deleted in a block of vertically merged cells is struck in the table as it was, merges
    included. Only when the deletion is accepted, or an inserted row there rejected, does the row go as
    Delete Row takes it: a cell merged from above gets shorter, one that goes on below moves down with
    its words, but for those struck with the row, which are a change of their own there and stay when the
    row's deletion alone is rejected. What the same step changed elsewhere in the table, or in the merged
    cell itself, is recorded as ever, and nothing else in the table is touched
    (`apps/docs/tests/tracked-merged-rows.test.ts`: `the upper row: Reject All gives the table of before,
Accept All what the deletion gives`, the same for `the lower row`, `both rows at once` and others,
    `in one step with a word typed in another row, both are tracked and the table stays itself`, the same
    for the merged cell and for a row inserted beside it,
    `together with one the author inserted in the merge, which goes for good`,
    `a word struck in a merged cell stays struck when the deletion of its row is rejected`,
    `a row inserted in a vertical merge while tracking is settled with the merge`,
    `struck words of the merged cell go too, as in Word`). In the views that hide the row it keeps its
    place in the grid at no height, so the cells below stay in their columns; the words of a merged cell
    that begins in it are hidden with it (`a hidden row that merged cells go through keeps its place in
the grid`).
  - Three things follow Word, not the edit without tracking. Struck text keeps its paragraph, so after
    Accept All a section break stays and bookmarks of a partly deleted paragraph pass on.
    An empty paragraph made by Enter over the end of a heading or a list keeps its look.
- **An input method** (Chinese, Japanese, Korean) that types over a selection across paragraphs is
  recorded at the end of its composition as ordinary typing over it is: the selected text struck,
  the typed text inserted, and one Undo brings the text back.
- **Accept All and Reject All** settle, as Word's do, the changes the editor does not list too: in
  headers, footers, notes, comments, style and list definitions, text boxes, nested tables, sections,
  column grids and row exceptions (`w:tblPrEx`). The file's source is settled and read again
  (`settleOutside`), and the document goes on from it: each node takes what its own became; a part
  without a change keeps its bytes. A nested table knows its place in the opened file (`place`),
  so its own is found wherever it stands now, also as a copy: it takes what that became, with the
  cells typed in put back, and goes when its rows all go, as text typed into a row goes with it.
  Which table and cell became which is read from the settling itself, which carries a name on each
  cell (`settledNested`), never worked out from the marks a second time:
  `accept all settles the tracked rows of nested tables side by side, one typed into`. Even without a paragraph between them, the surviving
  table keeps each cell once (`accept all keeps one copy of the edited neighbour of a removed table`,
  also for Reject All). The
  app, its assistant and the CLI's `acceptChanges` and `rejectChanges` with `all: true` share it, and
  one Undo takes everything back, in a session that never used the assistant too
  (`without an assistant, Reject All takes a tracked Replace All back in every place, and Undo each`):
  `accept all settles it, and one Undo and Redo take it back and forth`. A header or footer part may
  have any number or word in its name (`a header part of any name is settled`).
  Accept or Reject of one change, or by author or date, leaves them.
- **Accept and Reject of one change** settle the one Next or Previous highlighted,
  even when both changes cover the same words. A cell or single-cell row uses the cell highlight.
  At a caret the innermost change comes first (`revisions.test.ts`):
  `a caret in a struck word settles it before its inserted cell or row`,
  `Accept and Reject settle the change Next and Previous highlight`,
  `of two changes with one highlight the first is settled, as Next picks it`,
  `a selection that is no highlight settles the first change at its head`.
  Replace All writes to the headers, footers, notes, text boxes and nested tables of the source the
  same way (`replaceOutside`), with Track Changes on as a deletion and an insertion; what stays
  is listed in docs-navigation-ui.md:
  `with an author, the change is tracked: accepted it reads as new, rejected as before`,
  `leaves fields, struck text, and locked or bound content controls`.
  - The paragraph a text box stands in, which Docs holds as a whole, is settled in the source with it:
    its own words, format and mark (a mark that would join it with the next paragraph stays):
    `accept all settles the paragraph a text box stands in, its own words and format too`.
  - So is every other paragraph shown but not edited (`heldWhole`: one with a list form field, a
    caption, a line of a table of contents); one that is ordinary text once its field went is
    edited from then on:
    `a paragraph whose list form field goes with its change can be typed in again`. One whose text
    was changed on the page since the opening keeps both the text and its tracked changes:
    `a caption renamed before Reject All keeps the name and its change, and is named as left`.
  - The changes of a text box are counted once, also when the file holds an older copy of the box
    (`mc:Fallback`): `a text box's changes are counted once when it has an older copy`.
  - A nested table copied before its own was settled and pasted after it keeps its marks, and is
    named as left: `a nested table copied before Accept All and pasted after it is named as left`.
  - What stays is said and stays as written: a place the session has edited (its stores are the
    user's, and a new section break holds a copy of the properties, and of the headers once told apart,
    of the section it cut), a vertical merge of cells (`w:cellMerge`) and an old list number
    (`w:numberingChange`) on Reject, which hold no way back, and changes in protected blocks that are no
    such paragraph.
    The agent's tools, the CLI's `docs read --revisions` (`revisions_elsewhere`) and
    `docs check` name the places; `clean` accepts every one (office-hidden-data.md).
- **Property changes of a table, a row or a cell** (`w:tblPrChange`, `w:trPrChange`,
  `w:tcPrChange`) are read from a file, listed and settled; Docs records none itself. The table is
  read a second time with its old properties, and each part with a change keeps what differs
  (`prChange`): Reject puts that back. The raw bytes are settled beside it, the table's own by the
  save. The cells show the restored format immediately (`rejecting a table style restores the cell fill`,
  `rejecting an exact row height removes the cell clip`). Old properties exclude the clip
  (`rejecting a cell fill keeps the current row height`). A merged cell clips at the sum of
  its current row heights only while every row it spans has an exact height
  (`rejecting one author's row height updates the merged cell before reopening`).
  A tracked split of a cell is one change, though Word marks every cell of it (the old span in the
  first one's `w:tcPrChange`, `w:cellIns` in the others): accepting or rejecting any one of these
  marks, by hand or by an agent, settles all of them in one Undo step
  (`accept of any one change of a split settles all of it, and one Undo takes it back`,
  `an agent that names one change of a split settles and counts all of it`), and Reject restores
  the span (`Reject All rejoins a split cell and keeps its original paragraphs`). The words that Word
  strikes in the first cell are changes of their own
  (`a split as Word writes it: rejected by one cell, it keeps the struck words of the first`).
  The cells are one split only when the marks say so: one author and one time, as Word writes them, as many
  inserted cells in a run of columns as the old span says, no other property change on an added cell, and in
  the added cells only that author's tracked words. In every other case each mark is settled by itself: a
  rejected insertion leaves its cell empty and an accepted one keeps its text
  (`a file that no longer tells the split empties a rejected cell`,
  `a cell inserted beside a split, and another author's in it, are settled apart`,
  `an added cell split again without tracking keeps what is typed in its new half`,
  `a cell beside a split whose middle is merged with the cell above keeps its place and words`,
  `a fill of an added cell is settled apart, also in the split's own minute`,
  `a split whose added cell holds words of another author, or untracked ones, loses none of them`). The old
  span is the one of the file's record, as the old view's grid also counts the inserted cells, so several splits in
  one row, and one in a table of one row, are recognised too
  (`two splits in one row: Reject rejoins each by itself, and Reject All all of them`, the same for `two splits in
a table of one row`, `a split in a table of one row` and `a split beside a cell in a table of one row`), under the
  same conditions (`a table of one row: words of others in an added cell, and a cell inserted later, stay`). A pending split leaves
  other rows independent (`a pending split allows rejecting another row's height`). For other changes of grid (another
  indent, span or merge), Accept settles the changes, Reject leaves them pending and Reject All names them. The
  agent's answer counts none of these as rejected: `a rejected change without a way back is not
counted as rejected`.
  Rejecting a paragraph's format change gives the old `w:pPr` of the file's record, with what
  Docs has no field for, also where the record differs from the paragraph only in that (`a paragraph,
only what the editor has no field for`). The paragraph keeps a note of it (`pPrRejected`): however it
  is written after that, in a table cell too, the save starts from those old properties, left and right on the
  sides that the direction of their style gives them (`a rejected
change of a property Docs has no field for`). The record holds the paragraph's own outline level
  too, so the Navigation pane is right without reopening (`a rejected outline level is that of the
reopened file`).
- **Two authors on the same content.** Deleting a block another author's pending change inserted
  marks it deleted and keeps that insertion under the deletion, in the file too (a table's rows
  carry both marks), and so does deleting one row: its `w:trPr` keeps the row's own properties. A
  file with both marks on a row or on a picture's paragraph is read the same way: rejecting the deletion leaves the insertion pending, Reject All takes the
  block out. Text that one inserted and another deleted follows the same rule, in the Review tab
  and for agents. A deleted table compares none of its cells with what follows it.
- List numbers follow the view: in Original a list item whose mark is deleted or moved away
  counts again, and one whose mark is inserted or moved here (`paraMarkIns`, or a whole
  inserted paragraph) has no number (`tdf149711`: Item 1, 2, 3, 4 in Original); text moved
  into an item that was already there keeps its number. A table row or cell the view hides
  takes no number, the print layout's balloon view (All Markup in Print Layout, which hides
  deleted rows and cells) included. An item whose inserted mark is accepted is numbered
  in Original at once, and the save drops the mark's `w:ins` or `w:moveTo` (a body paragraph
  keeps its other property bytes; a table row holding one is rewritten). A moved text run shows once in every view but All Markup
  (redline-move).
- In Original a tracked format change (`rPrChange`) shows its previous formatting: a
  property the old run properties name takes the old value, one they do not name takes the
  paragraph's own (its style's) value, as Reject does. In an editor the run's own style span
  takes the paragraph's size, colour and font (styles.css); approximation: there, bold and
  italic the old properties do not name are drawn off, not inherited. Text boxes draw the view too;
  switching the view redraws every editor that draws it (`setRevisionDisplay`), a header being
  edited included. A header or footer shown outside editing (the edge strips and those
  between pages), and the text boxes and tables drawn statically (a text box holding a table,
  a nested table), are redrawn from the model as rejected.

Tests:

- `apps/docs/tests/tracked-rest.test.ts`: `paragraphs of a table cell` (`Enter is recorded, saved
and settled`, the same for `a deletion over two paragraphs`, `a deletion of the first
paragraph` and `an alignment`, `the marks of a file
are listed, settled and kept by an edit beside them`), `two authors on one thing` (`a row inserted by one
and deleted by another`, `deleting another author's row keeps the insertion under it`, `a picture
inserted by one and deleted by another`), `properties` (`a table: the change is listed and settled`,
  the same for `a row`, `a cell` and `a paragraph, also what the editor has no field for`),
  `the cells of a row` (`merged side by side while tracking: Reject All loses no word that was moved`,
  `moved over a column by a tracked change: Accept settles it, Reject leaves it and every word`)
- `apps/docs/tests/hf-editor.test.ts`: `a header that holds tracked changes` (`keeps them when a word
is typed beside them`)
- `apps/docs/tests/tracked-model.test.ts`: `a Word file with tracked text and paragraph marks`
  (seeded random files: `Accept All gives what Word gives, and so does the saved file`, the same for
  Reject All, `accepting one change after another ends like settling all`, …), `a paragraph mark`
  (`is listed with the text it follows as one change, else as one of its own`, `that goes with a section
break in it leaves the break`, `a moved phrase goes without the live text beside it`, …), and `random
edits while tracking` (paragraphs; a heading, a list and a bookmark; a section and a table; the
  paragraphs of a cell; the changes of another author; with bold text, and another selection before
  each settling): `Reject All gives the document itself, and Undo too`, `Accept All gives what the edit gives without
tracking`, `two authors, one after the
other`, `settling is no edit, whichever change is selected`, `the saved file settles as the document does`
- `packages/docx-engine/tests/block-revision-xml.test.ts`: `the tracked changes of a paragraph mark`
- `apps/docs/tests/ai-track-revisions.test.ts`: `revision marks are saved as w:ins / w:del so Word can
accept/reject them`
- `apps/docs/tests/tracked-splits.test.ts`: `Enter while tracking` (`at the end of a paragraph,
then typing, keeps the paragraph once`, `inside a paragraph records the new mark`, `then
Backspace joins the paragraph again, with no change left`, …) and `a deletion over paragraphs
while tracking` (`Backspace at the start of a paragraph strikes the mark before it`, `strikes the
text and the mark between, and the paragraphs stay on show`, `in a table cell strikes the text and keeps the
paragraphs`, `of whole paragraphs keeps their order`, `into a table cell, out of one or between two
is refused`, …), and `Backspace behind struck text` (`deletes a whole emoji, and Reject All puts
it back`); `a paragraph with another author's pending format` (`gives Bob's
alignment and his record back when only the later format is rejected`, …); `formatted text`
  (`another author's later format takes the record, and rejected gives the first one's back`, `that Accept All takes out of a selected paragraph leaves no change
behind`, the same for Reject All, `selected when Undo goes
back to an empty paragraph leaves no change behind`, `is listed apart
from its insertion or deletion, and settled with it or alone`, `takes back every property when its new
format is rejected`, `a rejected change gives the old run properties as the file had them`, `over
another author's change, each is taken back alone`, `text typed into it is no part of it, and Accept
All leaves nothing behind`, `beside text with the same format and no change, only the changed words
hold it`)
- `apps/docs/tests/revisions.test.ts`: `a composition over several paragraphs` (`strikes the selected
text and inserts the typed text, as typing does`, `Reject All and one Undo bring the text back,
Accept All leaves the typed text`); in a browser `e2e/web/docs-review.spec.ts`, `an input method
that types over paragraphs while tracking strikes them, and one Undo brings them back`
- `apps/docs/tests/tracked-splits.test.ts`: `a deletion of another author's pending block` (`marks the
table, and rejecting it leaves the insertion pending`, the same for a paragraph, `a deleted table
marks no paragraph after it as reformatted`); `apps/docs/tests/revisions.test.ts`: `changes by two
authors on the same content`
- `apps/docs/tests/revisions-left.test.ts`: `accept all says all when the file keeps no change`, `accept
all names what stays: a section's page setup and a table's grid`, the same for reject
- `packages/docs-core/tests/word-fidelity-render.test.ts`: `deleted and inserted paragraph
marks are marked for the Markup views`
- `apps/docs/tests/track-changes-views-css.test.ts`: `the final views hide deleted paragraphs
and show inserted ones as plain text`, `a paragraph whose mark is deleted runs on into the
next one in the final views`, `a paragraph with moved text is styled by its runs only, in every
view` (the visible text in each view)
- `apps/docs/tests/original-view.test.ts`: `Original view numbers a moved list item where it was
and drops the moved-to marker`, `a table row the view hides takes no list number`, `Original
view restores the previous formatting of a tracked format change in a text box`, `an accepted
moved-here or inserted list item is numbered in Original view`, `an accepted paragraph-mark
insertion is saved, and the reopened item is numbered in Original`, `an edited plain paragraph
keeps its inserted paragraph mark on save`, `a list item in a table cell
whose mark is inserted has no number in Original view`, `the balloon view hides a deleted row,
and the row takes no list number`, `Original view draws a text box holding a table in its
previous formatting`, `Original view draws a nested table in its previous formatting`,
  `Original view takes the inherited size and colour where the old run
properties name none`
- `apps/docs/tests/svelte-header-footer.test.ts`: `Original view draws a header run with a
tracked format change in its previous formatting`

## 11. Table of contents entries

- **Indent.** A TOC entry whose level style (`TOC1`…`TOC9`, or one named `toc N`) is defined
  in the document indents by that style's own `w:ind` only. The em ladder of the renderer
  (1.5em per level) stands in for Word's built-in TOC styles when the document does not
  define them; it is never added on top of a defined style's indent
  (`correctional_services_race_and_identity_based_data_analyses_`: level 3 drew 32 px +
  3em, the contents grew one page).
- **Leader.** A title that reaches the page number keeps its line with no leader dots, as
  in Word; the dots take only the space left between the title and the number.

Tests:

- `apps/docs/tests/doc-style-css-char-format.test.ts`: `a defined TOC style indents by its
own w:ind, without the level ladder`

## 12. Header and footer height

- **The header line a page colour adds.** A document with a page colour (`w:background`)
  lays out one extra empty paragraph in the default paragraph style after the header of
  section 1 (`apps/docs/src/renderer/hf-phantom.ts`). Word does this only in its legacy
  layout: a document saved in Word 2007 mode or later (`w:compatSetting compatibilityMode`
  12 or more) gets no extra line. `tdf128959` (mode 12, white page colour) starts its body at
  the top margin in Word's PDF; with the extra line we started it 25 pt lower and ran one
  page long. `endnote` and `background_-_texture` (no compatibility mode) keep it, as Word's
  PDFs show.
- **Each strip paragraph is sized by its own runs.** A header or footer paragraph whose text
  runs all declare a size lays its lines at that size (the largest of them), even when
  another paragraph of the strip is larger: `FDO78292`'s footer has four 10 pt lines under
  a 20 pt one, 12.2 pt apart in Word's PDF. Laid at the strip's 10.5 pt base they were
  3 px taller together, and the last body line moved to a second page. Shrink-only, like
  the strip base.
- **Lines.** A line or straight connector of a header or footer is drawn from its VML form, which
  Word writes beside the newer one too, with its colour, width, dashes and arrowheads
  (`hfVmlLine`). Test: `a line of a header is drawn from its ends, a connector from its box` in
  `packages/docx-engine/tests/hf-images.test.ts`.
- **Shapes without words.** Rectangles, round ones, ellipses, lines and freeforms of a header or
  footer, alone or in groups, are drawn as one picture (`glad/hf-shape-drawing.ts`), in their own
  colours or the theme's; a single one Word also wrote as VML is drawn from that, with its gradient
  and arrowheads. A drawing with any other shape in it is left out whole. Not yet: other presets,
  gradients (one average colour), dashes, shadows. Test, in the same file:
  `plain shapes in a group of a header are one picture, in the colours of the theme`.
- **A picture beside the column pushes nothing.** A header's floating picture with text around it
  pushes the body below its bottom, but not one that stands wholly beside the text column:
  `fdo78420`'s tall "Press Release" in the right margin leaves the body at the top margin. Test:
  `a wrapped floating header image still floors the DOM measure, unless it stands beside the column`
  in `apps/docs/tests/hf-footer-reserved-height.test.ts`.
- **A strip line looks as its style says.** The runs of a header or footer line, or of a cell
  of its table, take the size, font, weight, colour and so on that the line's paragraph style
  gives and they do not (`styleRun`, display only: a save writes the runs' own properties).
  `Rec2015_018`'s footer is bold 7 pt by its style alone and was drawn regular at the
  document's size. The first page's header, the last page's footer and the notes below it
  stand beside the page and take the document's default font there too.
- **Layout-table row heights and anchored text boxes.** A text box anchored in a header or
  footer table cell draws at its row. The strip reserves the row's declared height, including
  a row with only a floating box, and a wrap-none box adds no flow height of its own.
  A strip with only in-front text boxes stays above the page, while a strip hosting a
  behind-text box lets that box paint under the body text.
  Saving edits to the strip keeps the box in its original table.
  In `test_segfault_while_save`, the first-page header's second row is 475 twips tall and
  carries the Student and Date line in a floating box. The first-page body starts below
  that header, at about 143 px from the top of the page in Word.
- **The paint of a text box.** A floating text box of a header or footer is drawn with the fill, the
  outline and the turn of its shape (a gradient or pattern as one colour; what the shape leaves
  open comes from its theme style, or its `v:shapetype`), a rounded rectangle and an ellipse
  with their corners. `tdf120760_ZOrderInHeader`'s white title stands on a green band; without
  it the title could not be read. Tests: `a footer text box keeps the fill and the outline of its
shape` in `packages/docx-engine/tests/header-footer-textbox.test.ts`, `a header box is painted
with its fill, outline and turn` in `apps/docs/tests/hf-float-bands.test.ts`.
- **Floating header drawings.** The canvas positions a first-page header drawing using
  that page's header and footer geometry and the actual canvas body origin. A drawing
  anchored to the page edge keeps its page coordinate when the first-page header
  changes the body inset. A footer's drawings are placed on each page the same way, one
  anchored to its paragraph from the top of the footer. An older VML shape whose offset names
  nothing is anchored to its paragraph. Tests: `a footer's floating drawing
stands on every page, a paragraph's from the top of the footer` in
  `apps/docs/tests/pagination-controller.test.ts`; `a line of a header is drawn from its ends, a
connector from its box` in `packages/docx-engine/tests/hf-images.test.ts`.
- **Saving anchored text box edits.** The strip editor can edit the text of a box anchored in
  either a table cell or a top-level paragraph. Saving keeps unedited boxes byte-identical
  and writes edited paragraphs inside the original `w:txbxContent`, with any alternate
  drawing representations in sync. Reopening shows the edited text once, in its box. If the
  source box cannot be patched, the rebuilt strip includes its edited text once.
- **Decorative boxes and ordinary text.** Empty decorative VML boxes contribute no strip
  paragraphs. Editable boxes with text keep their blank paragraphs in order. Ordinary rich
  headers and footers use the standard save path, which serializes PAGE fields at their
  markers and writes only the visible paragraph borders.

Tests:

- `apps/docs/tests/hf-page-background-phantom.test.ts`: `no phantom in Word 2007 mode or later`
- `packages/docx-engine/tests/hf-header-style.test.ts`: `a strip line carries what its style says
of its characters beyond the default`
- `apps/docs/tests/doc-style-css-hf-default-fs.test.ts`: `the first header and the last footer take
the document font`
- `apps/docs/tests/hf-strut-size.test.ts`: `a line's runs are drawn with what its style gives and
they do not say`, `a paragraph whose runs all declare a smaller size
takes it`, `a paragraph with an inheriting run keeps the strip base`
- `packages/docx-engine/tests/hf-anchored-textbox.test.ts`:
  `a text box anchored in a header table cell is surfaced at its row`,
  `an edited header text box saves its new text once`,
  `an unedited header text box keeps the original part bytes`,
  `an edited top-level header text box stays in its anchor paragraph`,
  `editing one header text box keeps its table and neighboring box`,
  `an edited footer text box saves its page-number field inside the box`,
  `editing a footer box preserves its blank line and the preceding decorative box`
- `packages/docx-engine/tests/header-footer-rich.test.ts`:
  `literal # before a PAGE field stays literal; the field parses to PAGE_MARK`,
  `does not stamp rules the header never had when it is saved back`
- `packages/docx-engine/tests/header-footer-textbox.test.ts`:
  `an empty decorative textbox still contributes no footer paragraphs`
- `apps/docs/tests/hf-editor.test.ts`:
  `editing a text box in the strip commits its text to the same box`
- `apps/docs/tests/hf-table-layout.test.ts`:
  `a header layout-table row keeps its declared height in the reserved header height`
- `apps/docs/tests/pagination-controller.test.ts`:
  `a drawing in the first-page header keeps its page position when the header pushes the body`
- `apps/docs/tests/svelte-header-footer.test.ts`:
  `a header strip with only in-front text boxes keeps its stacking above the page`

## 13. Font names

- When Georgia is unavailable, Docs uses its hosted Gelasio family as the fallback,
  preserving Georgia in the document. In HC061 the previous fallback fit each of two
  body paragraphs on one fewer line than Word.
  Test in `apps/docs/tests/gladoffice-fonts.test.ts`:
  `choosing Georgia loads Gelasio as a fallback and keeps the font name`.

- Arial's PostScript names (`ArialMT`, `Arial-BoldMT`, `Arial-ItalicMT`, and
  `Arial-BoldItalicMT`) use Arial's fallback chain with the declared name first.
  In `ds_survey_data_dictionary-fr`, `ArialMT` has no font table alternate name,
  and the unknown-font fallback made the text taller than in Word. Courier New's
  PostScript names already use the Courier New fallback chain.

Tests:

- `packages/docs-core/tests/css-font-family.test.ts`: `a PostScript Arial name takes Arial's chain`
- `packages/docs-core/tests/css-font-family.test.ts`: `a PostScript Courier New name takes the monospace chain`

## 14. Font hinting in the fidelity harness

Full font hinting in headless Chromium on the harness's Linux host can round glyph
advances to whole pixels. In `3c3a60e1a60f-test_segfault_while_save`, this wraps `to`
onto the line after “What did Timbuktu have to offer geographically”, which fits
with `to` on the same line in Word's PDF. The quoted words measure 331 px with full
hinting in Carlito Bold at 16 px, 318.5 px from that font's TrueType advances, and
318.4 px in Word's PDF in Calibri Bold at 12 pt. With hinting disabled, Chromium
measures 316.3 px and the wrap matches Word's.

The harness accepts `--font-hinting full|none` and passes the value to Chromium as
`--font-render-hinting=<value>`. Use the default `full` for comparison with historical
runs, or `none` when investigating line wrapping or pagination with fractional glyph
advances. Each result records `fontHinting` and the summary header shows the modes
recorded in the results.

Tests:

- `tools/docs-fidelity/tests/ours.test.mjs`: `the harness defaults to full font hinting in Chromium`,
  `the harness passes disabled font hinting to Chromium`, `the harness rejects unsupported font hinting`
- `tools/docs-fidelity/tests/report.test.mjs`: `the summary header shows the font hinting recorded with the results`

## 15. Large files

The engine draws a metafile, OLE previews included, at most 2048 pixels to a side
(`MAX_METAFILE_RASTER_PX`). A WMF keeps the converter's 2× raster whenever that fits the
original 8192-pixel side limit. A placeable WMF that would hit that limit uses a 1× raster
if both sides fit and its area is at most 12 million pixels. This keeps the replay at an
integer scale. Otherwise its longest side is 2048 pixels too. Each reference keeps its own
display size and position.

During progressive open, a tail append schedules another whole-document pagination pass
only after the mounted prefix has doubled since the last pass. The first available pages
are paginated while the tail loads. Follow-up passes caused by applying page geometry
wait for the next eligible pass while the tail is loading. The outstanding pass runs
as soon as the tail lands and can then follow up immediately to converge.

A layout pass writes inline styles on the page and on many blocks. A rule that reaches
descendants through `[style*=…]` makes the browser restyle all of them at each such write, so
raised and lowered runs carry `data-raised` for the rule that keeps them from lifting their line
(`raised and lowered runs never lift their line`).

In `4e810e8cda2b-imagedata_without_rid.docx`, 724 OLE previews refer to 101 media parts.
Word 2024 (16.0.17932) exported 392 pages in 231 seconds. The Word PDF keeps the pictures
within their placed boxes, including the small previews on page 24. GladOffice must finish
opening and paginating the entire file within the fidelity harness's 400-second run.
Twenty-eight placeable WMF media parts exceed the original side limit at 2×, accounting
for 895 million pixels before repeated placements. The 12-million-pixel budget keeps 11 of
those parts at 1× and bounds the other 17 at 2048 pixels to a side.
The harness uses the per-file deadline for settling and capturing the layout.
It applies the screenshot styles once per editor frame.
Word exported nine pages for `complex2010.docx` and keeps the embedded PowerPoint preview
in its authored 480 × 360 CSS-pixel box on page 9. The preview is a 2880 × 2160 placeable
WMF. Applying the 960-pixel display cap introduced antialiased seams between one-unit
gradient strips in GladOffice. Its 5760 × 4320 raster fits the original limit. Compare
pages 8 and 9 at 100% zoom with the prior 2× images to guard against the added seams and
other picture changes.

Tests:

- `packages/docx-engine/tests/metafile-render.test.ts`:
  `keeps the legacy raster or steps down when a placeable WMF exceeds its budget`
- `packages/docx-engine/tests/metafile-render.test.ts`:
  `caps an oversized metafile without a declared display size at 2048 pixels`
- `apps/docs/tests/pagination-controller.test.ts`:
  `Docs paginates a growing tail when its mounted prefix doubles and when it finishes`
- `apps/docs/tests/pagination-controller.test.ts`:
  `Docs defers width follow-ups while the document tail is still streaming`

## 16. Data-bound content controls

A content control with `w:dataBinding` shows the text of the node it is bound to, in a custom XML
part (the item whose relationship of type `customXmlProps` names the properties part with its
`itemID`; an id two items claim names neither) or in the core or extended properties (their
fixed store ids), not the text cached in `w:sdtContent`. Word refreshes the control from the
node on open and writes the control's text into the node when it saves (`paragraph-sdt`: the
title "Android Security Final Design Report", where the file caches "This is the contents of the
SDT."; `34a-mapped`, `tdf81507`, `hyperlink-binding-test`).

The properties target can be relative to the item or absolute from the package root.
Document ops use the same save rules, including a rewrite of a bound paragraph
(`Docs edits write through a package-relative binding`).

Design: `packages/docs-core/src/docx-data-binding.ts` (its save pass in `docx-data-binding-write.ts`, apart so that the parse worker loads no engine for it), with an open pass and a save
pass over the main document part, given to the engine as `documentPass` (`parseDocx` and
`saveDocx` options; the Docs parse in the worker and inline, the Docs save job and the CLI pass
it, and so does the CLI's `info`). The save pass gets the main part as the open pass left it
(`base`), and both read controls by one rule. A node is read through a plain path only
(`/prefix:name[n]/…`; a step whose prefix `w:prefixMappings` names matches by local name and
namespace, an unmapped prefix by local name, as Word reads `tdf151912`, and a step without a
prefix only an element written without one; `//`, predicates and
other XPath select nothing), in a store without CDATA, and only when it has no child elements
or the path ends in an existing unqualified attribute. A
control is plain when it is not a date, drop-down list, combo box, picture, check box, building
block or group and its content is safe to rewrite: one paragraph at most; no field, drawing or
object, nested control, note reference, tracked change, comment range, page or column break or
`mc:AlternateContent`.
Its text is its `w:t` (without `xml:space="preserve"`, trimmed, as the editor reads it), a run's
`w:tab`, `w:br` or `w:cr`, `w:noBreakHyphen` as U+2011 and `w:softHyphen` as U+00AD; deleted
text is not text. Headers and footers are neither refreshed nor written.

- Open: a plain control whose node has a value shows it: the first text run takes it in its own
  formatting, the other text runs go (content without a text run gets one at the end of its
  paragraph, or at its end in an inline control, in the control's own run formatting,
  `w:sdtPr/w:rPr`, whole, with any tracked format change inside it), and `w:showingPlcHdr`
  is dropped. A line break in the
  value (LF, CRLF or CR) becomes `w:br` only in a `w:multiLine` control; Word runs the lines of
  any other control together. Any other control keeps its cached text; a control over an empty
  node keeps its placeholder.
- Save: a control is the same control at open and on save by its identity: its `w:id`, else its
  `w:tag`, `w:xpath` and `w:storeItemID`, with the occurrence of that identity in the document.
  Only a control whose text differs from its text at open, and from its node's value as the
  control shows it, is touched (so deleting one of two controls without a `w:id` does not make
  the other an edit); every other control, and every store, is left byte for byte, but for the
  save's own time and revision stamp in the core properties. The changed controls of one node write their text into it
  and keep their binding when all of them have safe text content at open and save, none lies in a
  tracked insertion, deletion or move, none is new since the open, all have the same text, and
  that text has no line break unless the control is multi-line. All controls bound to that node
  then show the new value when the file is opened again, in GladOffice and in Word. Each save
  compares with the file as it was opened, so it writes what the document shows then.
- Inside a control, tracked insertions count and deletions do not. Open leaves revisions intact.
  Accept and Reject keep the inline binding and save the accepted or restored value. Check boxes write their Boolean state. Dates read in the
  control's picture and language update fullDate and the mapped date, dateTime or text.
  Unreadable dates lose fullDate and write the typed text so a refresh cannot restore a stale date.
  Filling a placeholder removes showingPlcHdr and the PlaceholderText character style.
- Fail-safe: any other changed control drops its `w:dataBinding` and keeps its text, and its
  node keeps its value: a control split across a revision, a control of an unread node or path, a list,
  edits of one node that disagree, and a store the save writes from its other
  options (the bibliography sources) or that Document Properties writes after the save (the
  core and extended properties, when the dialog changed them). A copy is not bound;
  the original keeps the id and binding (docs-native-clipboard.md). What `w15:dataBinding` binds is
  rich text, also without `w:richText`: its node holds a whole document as XML (Flat OPC), so the control
  keeps its cached text at open and an edit drops its binding (`rich text stored as XML is neither
shown nor overwritten, whether its control names its type or not`). An edit that removes the control
  keeps its text as plain text; typing over the whole value of an inline control keeps the
  control (`InlineSdtMark`).
- Not done: a repeating section (`w15:repeatingSection`) is not expanded; lists are not written to their node.

Tests (`packages/docs-core/tests/docx-data-binding.test.ts`):

- `a plain-text control shows the value of its bound custom XML node`
- `a control bound to the core properties shows the document title`
- `a bound control keeps its cached text for a date, a field, an empty node or an unread path`
- `only a multi-line control breaks the bound value into lines, as Word does`
- `an edited bound control writes its text into the node and keeps its binding`
- `controls bound to one node keep their binding and value through a deleted neighbour, a format change and a joined paragraph`
- `a tab, a line break and a no-break hyphen are written as the control shows them`
- `a bound control that cannot be written faithfully drops its binding and keeps its text`
- `text typed over an empty node placeholder is written; formatting next to a nested or space-padded control writes nothing`
- `a control whose part the save writes from other options drops its binding`
- `a split control across revisions drops its binding and leaves the node`
- `Accept and Reject keep the binding and save the resolved inline value`
- `tracked replacement writes the accepted text and Reject restores the bound value`
- `replacing a check mark updates the bound attribute`
- `replacing a date updates its metadata and mapped value`
- `filling a paragraph placeholder clears its flag and style`
- `a value refreshed into a control with no text run takes the control’s run formatting`
- `a control run formatting with a tracked format change is copied whole`
- `an edit of an inline control that had no run is written into its node`
- `an edit through an unprefixed step is written into the unprefixed node`
- `the save reads a binding however it is spelled and writes only the node it names`
- `an unprefixed step, a page break, an empty paragraph and a deleted twin read and write as Word does`
- `typing over the whole value of an inline control keeps the control`
- `Word's bound-control files keep their bindings and values through edits and a reopen` and
  `an unedited save, and one that bolds everything, of each corpus file with bindings writes no store and drops no binding`:
  local checks beside the hand-written fixtures, on the corpus files `tdf138093B`,
  `hyperlink-binding-test`, `tdf81507`, `34a-mapped`, `paragraph-sdt` and `complex2005_12rtm`,
  and on the 87 corpus files with bindings; skipped when the local corpus is absent. The save
  pass writes no store in any of them. Unedited, every binding stays. Bolded, the editor rebuilds
  every paragraph and loses some controls before the pass runs (a date, cover-page parts: 9
  files, TODO.md), so the pass is held to the part the editor hands it: it keeps every binding
  except on the empty part of a control split around a tracked change (`34b-tracked`).

### 16.1 Locks of content controls

A control's `w:lock` holds in the body for every edit: the person's, the assistant's and the
CLI's (decision 2026-12-27: as Word does). One transaction filter keeps it
(`docs-core/src/editor/control-locks.ts`); no command checks for itself.

| `w:lock`           | Its content      | The control               |
| ------------------ | ---------------- | ------------------------- |
| none, `unlocked`   | can be edited    | can be deleted            |
| `sdtLocked`        | can be edited    | cannot be deleted         |
| `contentLocked`    | cannot be edited | can be deleted as a whole |
| `sdtContentLocked` | cannot be edited | cannot be deleted         |

Sources: ISO/IEC 29500-1, `w:lock` and `ST_Lock`; Microsoft Learn, `ContentControl.LockContents`,
`ContentControl.LockContentControl`, "Change the Editability of a Content Control" and "How to:
Protect parts of documents by using content controls". The last says that the text of a group
can be neither edited nor formatted, while the controls in it stay editable unless they have a
lock of their own.

- Loading, layout, Undo and Redo, field updates and accepting or rejecting changes pass.
- Replace All and `findReplace` leave the locked places and do the others; `findReplace` says how many.
- A refused op or tool of the assistant or of `docs apply` names the control and its lock. The
  editor tells the person whether the lock prevents changing the content or deleting the
  control. Replace All reports the number skipped for locks beside the replacement count.
  Dry runs, assistant and CLI edits show no notices.

Word's documentation does not say what happens in these cases, so they stay as they were:
a format given to more than the locked control; accepting and rejecting changes, comments and
bookmarks in locked content; controls around table rows or cells.

Acceptance (`apps/docs/tests/control-locks.test.ts`, `svelte-find.test.ts`,
`packages/cli/tests/docx-control-locks.test.ts`):

- `a refused edit tells the person whether content or deletion is locked`
- `keeps its text and format, and the text beside it can be edited`
- `with sdtLocked takes text and keeps the control; unlocked, both go`
- `with contentLocked goes as a whole, and with sdtContentLocked does not`
- `a group keeps its own text, and the controls in it can be filled in`
- `Undo, new content, Accept All and a field update pass the locks`
- `findReplace leaves the locked places and names them`
- `Replace All leaves the text of a locked content control and replaces the rest`
- `docs apply names the lock that refuses an op, and findReplace does the other places`

## 17. New documents are Word 2013 documents

Word opens a docx without `w:compatSetting compatibilityMode` in Compatibility Mode (the
owner's check, 2026-12-05: every docx the CLI and Docs made had no `word/settings.xml`). A
new docx (`buildBlankDocx`: Docs' New, a Markdown or HTML file opened in Docs, the CLI's
`create` and `convert` from Markdown, PDF to Word and the Slides handouts) carries
`word/settings.xml` with `w:compat` and `compatibilityMode` 15, as Word's own new documents
do, so Word opens it as a current document and GladOffice lays it out with Word 2013's rules
(the `>= 15` checks above). A file opened from elsewhere keeps its own setting.

Tests:

- `packages/docx-engine/tests/blank-template.test.ts`:
  `a blank docx is a Word 2013 document (compatibilityMode 15)`
- `packages/docs-core/tests/font-embed-docx.test.ts`:
  `a new docx saved with Used slices and Mirror margins keeps mode 15 and one settings part`
  (the settings writer and the font embedder both reuse the blank document's part)

## 18. Paragraph frames (w:framePr)

Read from Word's own PDFs of 69 body files with frames (2026-12-30):

- A frame in a table cell is plain text of the cell, and so is a frame that names no size and
  no place (`w:wrap` alone).
- A missing `w:hAnchor` is the page when `w:x` is given, else the margin. A missing `w:vAnchor` is
  the page when `w:y` is given, the margin when `w:yAlign` is, else the text. A `w:y` wins over
  `w:yAlign`, and nothing aligns to the text. A missing `w:wrap` is `around`; `none` lets the text
  run through the frame.
- A paragraph's `w:framePr` fills in attribute by attribute from its style's; a save writes the
  paragraph's own attributes back as they were. A `w:x` or `w:y` of 0 also
  wins over the alignment, and without an anchor is at the margin or the text (tdf112287B).
- Paragraphs in a row with the same `w:framePr` are one frame. Without `w:w`, one paragraph is as
  wide as its text, several take the whole column; in text columns no frame without a width is wider than one of them.
- After a frame at the text with `notBeside` the next one stands below it.
- Other different frames in a row are each placed from their own anchor and may overlap; the text keeps
  clear of the one that reaches lowest.

The canvas shows a frame as a float at its horizontal place. One measured from the page or the
margin gets its height on the page from the pagination, by the same `data-tblp-*` shift as a
floating table (section 9). A negative `w:y` from the text moves the frame up.

Known limits: CSS wraps text on one side of a float, so a centred frame and one with `notBeside`
take their lines whole, and a frame past the middle of the column has its text on the left only;
a frame's `w:h` is not kept for a frame of several paragraphs; a frame whose place on the page is
above its anchor moves up only while the page is still blank there; a frame that only its
paragraph style sets is plain text; the text of a cell runs under a shape in it that Word wraps
above and below.

**Drop caps.** Word writes a drop cap as a paragraph of its own: the letter at its big size with
`w:framePr w:dropCap`, before the paragraph it belongs to (`tdf150438`, `tdf150200`). It is drawn
as a float beside that paragraph, at its left edge or, for `margin`, outside it, with `w:hSpace`
between them; of a right-to-left paragraph at its right edge. It moves into a column with its
paragraph. A paragraph with a drop cap that holds more than one word, or text of another size,
keeps the letter in its own text, as Insert › Drop Cap makes it.
Tests: `apps/docs/tests/para-frame.test.ts`: `a drop cap in a paragraph of its own stands beside the
next one`, `a drop cap moves into the column of its paragraph`.

Tests: `packages/docx-engine/tests/body-frames.test.ts` and `apps/docs/tests/para-frame.test.ts`:
`a missing anchor is the page for a number, the margin for an alignment`, `a paragraph in a table
cell has no frame`, `a paragraph's frame fills in from its style`, `a frame placed from the page or
the margin takes its Y from the pagination`, `paragraphs in a row with the same frame are one frame,
and the text clears the lowest`, `a changed paragraph keeps its own w:framePr, without its style's`,
`typing keeps the decorations as they are; new markup of the paragraph makes them anew`.

## 19. Pictures of the page background

`w:background` with a `v:fill` of type `tile` (a texture) or `frame` (a picture) draws that picture
over the page colour on every page, margins included (`glad/page-picture.ts`). Word repeats both from
the page's top left corner. A texture has its own size in inches: a 128 px JPEG at 75 dpi is a tile of
163.8 px (`background_-_texture`); without a resolution in the file the pixels are the size. A
picture is drawn one pixel to a pixel of the device, whatever its resolution: in Word's PDF, made at
600 dpi, 1384 px are 221 px at 96 dpi (inferred from `a3711f93`, the one such file). Ours takes the screen's 96 dpi everywhere, so the
preview and the PDF show what the page shows, and its motif is larger than in Word's PDF. The
canvas, the page thumbnails, the print preview and the PDF show it. On the canvas the pages are one
sheet, so a tile goes on over the gap between two pages; the preview and the PDF start each page
anew. A pattern fill is not drawn. Choosing a page colour takes the picture away, and Undo brings it
back; any other edit keeps it in the file.

Tests: `packages/docx-engine/tests/page-picture.test.ts`: `the picture of the page background is
read, a pattern is not`, `a page colour takes the place of the picture, and an edit keeps it`, `a tile
is as wide as the picture at its own resolution`; `apps/docs/tests/svelte-pagination-preview.test.ts`:
`Docs preview draws the page picture on every page at its own size`.

**Page borders** (`w:pgBorders`) are those of each page's own section, on the canvas as in the preview
and the PDF; `w:display="firstPage"` and `notFirstPage` count from the section's first page. Test:
`each section has its own page border, and first page means the first of the section`
(`apps/docs/tests/pagination-gaps.test.ts`). One measured from the text goes around the header and
the footer of a page that has them: `a border measured from the text goes around the header of a page
that has one` (`apps/docs/tests/pagination-controller.test.ts`).

## 20. Paragraph borders and fills

Word leaves the text of a paragraph at its indents and draws its left and right lines (`w:pBdr`)
outside them, `w:space` and 1.4 pt away (measured on Word's PDFs), so a border does not change
where the lines of the text break. Lines and fill (`w:shd`) begin at the first line where it hangs.
The indents, the first line and the border may each come from the style or from the paragraph.
Inside a table cell the lines stand in the cell's margin.

A double or triple line is as wide as all its strokes and gaps, as at a table cell, dotted and dashed
lines are drawn so, and a line of automatic colour is black (`draws double, triple and dashed lines, a
double one three times as wide as its w:sz` in `doc-style-css-borders.test.ts`).

The width and the place of a frame (`w:framePr`) are those of its text too, its height that of the
whole box.

Not yet: list items, whose lines begin at the margin while their text keeps its indent; frames whose
lines come from their style and paragraphs of a header or footer, whose text is still 4 px inside
the lines.

Tests: `apps/docs/tests/para-border-reset.test.ts` (`stands outside the indents, with a hanging first
line inside`, `leaves plain and listed paragraphs as they are`, `is as much wider than its frame, whose width is that
of the text`, `a side reset to none gives up
the room its style kept for it`), `apps/docs/tests/doc-style-css-borders.test.ts` (`a style's side lines
and fill stand outside the text, whatever indent the paragraph has`).

## 21. Style separators and hidden paragraph marks

A paragraph whose mark is hidden (`w:vanish`, with `w:specVanish` for a style separator) but whose
text shows shares its line with the next paragraph, as a run-in heading does. Both stay paragraphs
of their own in the editor and in the file; the stylesheet lays them out inline, as it does for a
deleted mark (section 10), with the same approximation of the spacing. Enter in the first one parts
the two. Word leaves the two on lines of their own when the first holds a drawing (`tdf119800`) or
the next stands in a frame (`tdf164901`).

Not yet: numbered paragraphs, whose marker needs a line of its own; paragraphs of a table cell.

Tests: `packages/docx-engine/tests/run-vanish.test.ts` (`a hidden mark, as of a style separator, lets
the next paragraph run on`), `packages/docs-core/tests/word-fidelity-render.test.ts` (`a paragraph
with a hidden mark and the next one share a line, until Enter parts it`).

## 22. The look of list markers

A number or bullet is bold, slanted and coloured as the run properties of its level say
(`w:lvl/w:rPr`, where `w:b w:val="0"` makes it plain in a bold heading), else as those of the
paragraph's own mark, else as its style; never as the words of the item. Not yet: a mark of automatic
colour under a coloured style, a highlighted mark, and the markers of text boxes.

Test: `apps/docs/tests/numbering.test.ts` (`a marker is as bold, slanted and coloured as its level
says, else as the paragraph mark`).

## Harness results

The 500-file sample (`tools/docs-fidelity`, `--sample 500 --seed 1`, Word's own PDFs as the
reference, default font hinting), each round against a baseline on its own base. Load on the
shared box makes single files drop now and then (text captured before its font, a streamed open
captured early); every file that came out worse was run again on the same lane, before and after,
and the numbers below use those reruns.

| Round          | Pages = Word | Mean layout score                              | Files worse |
| -------------- | ------------ | ---------------------------------------------- | ----------- |
| 8 (2026-11-28) | 486 of 500   | 0.7224                                         | 0           |
| 9 (2026-11-29) | 487 of 500   | 0.7232 (500 files; the 499 of round 8: 0.7239) | 0           |

Round 9 also opens `imagedata_without_rid` (392 pages in Word) within the harness budget for the
first time. With `--font-hinting none` (section 14) more files match Word; the default stays
`full` so the rounds remain comparable.

## Budgets

The fixes above add about 6 KB Brotli to Docs' first open. To stay inside its budget, the chart
preview's SVG drawing (`chart-svg.ts` and every `chart-*.ts` part it imports, in docs-core's
protected-render; a part not named in `docsTextParts` made `docs-text` and another chunk import
each other, architecture.md, Chunk grouping rules 9) no longer loads with the opening: a chart block renders its frame, title,
data grid and a canvas of the plot's height at once, and draws the plot when the drawing has
loaded. When it cannot load (the connection is lost), the chart shows its table of values instead
of an empty plot (`chart-caption-render.test.ts`: `a chart whose drawing does not load shows its
values`). The drawing first shared one chunk, `docs-print`, with Docs' print and export parts
(owner, 2026-11-25); since the bundle regroup (owner, 2026-11-28) it is in `docs-text`, which
imports no pdf-lib (below; apps/web/config/shared-helpers.ts, `docsTextParts`).

Because the drawing loads on its own, it may be the first editor module evaluated, so
`chart.ts`, `chart-axes.ts`, `chart-plots.ts` and `chart-svg.ts` import nothing from the
editor's extensions or from `protected-render.ts`. The in-place editing of a chart's cells
(`wireChartEditing`, which needs the protected-editing helpers) lives in `chart-editing.ts`,
which `protected-node.ts` imports directly: re-exported from `protected-render.ts`, it put that
module, and the extensions that import it, in an import cycle (architecture.md, Chunk grouping
rules 9).

Tests: `apps/web/tests/shared-helpers.test.ts`: `Docs draws a chart and opens a text file
without pdf-lib in the chunk`; `packages/docs-core/tests/chart-svg-load.test.ts`: `the chart
drawing loads first in a fresh module graph`, `the chart drawing modules import nothing from
the editor extensions`; the chart render tests wait for the plot
(`apps/docs/tests/chart-edit.test.ts`, `chart-insert.test.ts`, `chart-caption-render.test.ts`).

Round 5 (2026-11-27) added about 0.7 KB more. The plain-text session of Markdown, text and
HTML files (`apps/docs/src/web/markdown-session.ts`, `text-format-adapter.ts`) now loads only
when such a file opens, from the same chunk as the chart drawing (now `docs-text`); a Word
file's opening never needs it. No budget raised.

Tests: `apps/web/tests/shared-helpers.test.ts`: `Docs loads the text-file session with the chart
drawing, only for text files`

Batch 39 (2026-11-28) left Docs within 200 B of its cap, where chunk-name hashing alone moves
it by ±250 B. The Markdown reader and writer and the HTML import (`renderer/markdown-files.ts`,
`renderer/html-import.ts`) leave the opening for the same chunk (now `docs-text`): Save As Markdown
or text, an HTML `w:altChunk` part and the AI's create_document load them on use, and the
limit codes the opening reports (`FILE_TOO_LARGE`, `FILE_TOO_COMPLEX`) live in
`markdown-metadata.ts`. No budget raised.

Tests: `apps/web/tests/shared-helpers.test.ts`: `Docs loads the Markdown reader and writer and
the HTML import with the chart drawing, on use`

Bundle regroup (owner, 2026-11-28; architecture.md, Chunk grouping rules). One `docs-print`
chunk made every part of it wait for pdf-lib: its PDF export imports pdf-lib statically, so a
Word file with a chart, an .md file, Save As Markdown and the HTML export fetched about 208 KiB
Brotli in 14 files before they could draw or run, unless the idle prefetch had finished. The
chunk is now two: `docs-print` holds only the PDF export (`web/pdf-export/`, with pdf-lib,
fetched while idle: `likelyAfterOpen`), and `docs-text` holds the chart drawing, the text-file
session, the Markdown reader and writer, the HTML import and the HTML export, which import no
pdf-lib (`likelyAfterOpen` too, so the offline copy holds them). First open unchanged, one
chunk more. `tools/check-web-build.mjs` fails when pdf-lib enters `docs-text`'s static closure
(`docsTextErrors`) and when any of these parts or the Navigation pane's session and outline
enter Docs' first open (`docsOnUse`).

Shape paths (2026-11-29). The shared shape path builders (`@gladoffice/ui/shape-paths`) draw a
document's shapes at first open; they join the preset geometry's chunk (`preset-geometry`,
`shapeGeometry` in apps/web/config/shared-helpers.ts). The shape gallery and the draw gesture
(`@gladoffice/ui/shape-library`, `shape-clip`: the `shapes` chunk) load with the Insert tab, on
use; when the path builders lived in `shape-clip`, the whole `shapes` chunk entered Docs' first
open and took it about 600 B over its cap (build 11). The Ask AI popover
(`web-svelte/AiAskPopover.svelte`) leaves the opening too: it loads as a lazy part of
`docs-panels.ts`, only once an AI provider is configured. The idle preload skips the popover
and its AI mark. The context menu leaves the opening too (owner, 2026-12-02): it is in Docs'
idle tier (`likelyAfterOpen`), fetched once the opened page is idle, so the first right-click
is normally instant (`apps/web/tests/shell-registry.test.ts`: `editor-preload.json lists the
website parts for design and not for slides, and Docs' text parts as likely`). A right-click or
menu key before that loads it on use; the next pointer or key press drops a menu still
loading, so it never pops up late, and so does the frame's blur (a click in the shell, such
as the AI dock's composer), and a newer right-click replaces it. The menu answers the document
and selection of its right-click: if an edit (an AI edit in flight) changed them before its
code arrived, its commands are disabled. A failed load shows no
menu and is tried again on the next right-click. Its AI mark loads only when its AI commands
are shown. Tests (`apps/docs/tests/docs-lazy-dialogs.test.ts`): `a right-click before the idle
prefetch finishes still opens the menu`, `a right-click while the menu loads drops the pending
menu when the user moves on`, `a newer right-click while the menu loads shows only its own
menu, fetched once`, `a loaded menu opens at once and is not fetched again`, `a failed menu
load shows no broken menu and the next right-click tries again`, `a menu that arrives after an
edit replaced the selection acts on nothing`, `a pending menu is dropped when the editor frame
loses focus to the shell`. `docsOnUse` keeps the menu, the Ask AI popover,
`shape-clip` and `shape-library` out of Docs' first open.

Tests: `apps/web/tests/shared-helpers.test.ts`: `the shape path builders join the preset
geometry, which Docs opens with, never the shapes chunk`; `tools/tests/check-web-build-lazy.test.mjs`:
`Docs fails the build when its navigation pane, text-file, chart, shape-gallery or Ask AI parts
enter the opening`; `apps/docs/tests/docs-lazy-panels.test.ts`: `the Ask AI popover loads only
once an AI provider is configured`.
