<!-- SPDX-License-Identifier: Apache-2.0 -->

# Accessibility of the user's documents

Part A (the checker in Docs) and part B (tagged PDF from Docs) are built; every PDF export of Docs is
tagged, without an option. **Part C (the PDF editor)**: the report (2026-12-30) and its
repairs and the tags of typed text (2026-12-31) are built. The interface's own accessibility is
[accessibility.md](accessibility.md). **Parts D and E (2026-12-31)** are the checker in Slides and
Sheets. **Part F (2027-01-01)**: PDFs of Slides and Design are tagged too. Exported websites and apps are not in
this design.

## What is missing today

- Docs' PDF export draws each sheet as a picture under real text
  ([docs-pdf-export.md](docs-pdf-export.md)). The file has bookmarks, but no language, title or
  tags: a screen reader gets words in drawing order, no headings, no lists, no tables, no alt text.
- The PDF editor reads the structure tree only for its figures. A new form field
  goes to the end of `/Annots`, which is its Tab order until one is set.

## Part A: Docs checker (built)

One core function, `checkAccessibility` in `@gladoffice/docs-core/accessibility`, DOM-free, over the
editor's document model, with the Info's title and languages, the page colour and the language the text
is in. It returns findings `{ rule, message, text, block?, from?, to?, picture?, fix? }`; `fix` is an op of
`apply_ops`, so a one-click fix is the same undoable edit an assistant makes. The language and the title
belong to the file's Info, which is no undo step anywhere in Docs; the document is unsaved
after them. The rules' names are the CLI's issue codes.

| Rule                            | Finding                                                                                                         | Fix                                                                                                              |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `missing_alt_text`              | a picture, shape or chart without alt text, not marked decorative, or with a file name for one (`IMG_2041.jpg`) | a text field, or Decorative (Word's `adec:decorative`)                                                           |
| `heading_skip`, `empty_heading` | a level is skipped (1 to 3), or an empty heading                                                                | the level that follows, for every heading of that level under the same one; an empty heading becomes a paragraph |
| `fake_heading`                  | a short paragraph, bold and larger as a whole, before body text                                                 | Heading of the level its place gives; a line that is only bold stands below the first level of the real headings |
| `table_header`                  | a table whose first row names its columns and is not marked as header                                           | Repeat Header Rows on the first row                                                                              |
| `low_contrast`                  | text under 4.5:1 (3:1 from 18 pt, or 14 pt bold) on its shading                                                 | none in one click: the colour is the author's; the row selects it                                                |
| `link_text`                     | a link whose text is its address or "here"                                                                      | none: selects it                                                                                                 |
| `no_language`                   | the document names no language                                                                                  | the language its text is in                                                                                      |
| `no_title`                      | no title in Info                                                                                                | the first paragraph in the style Title, else the first Heading 1                                                 |

Hidden text and text deleted with Track Changes are not checked, and no fix holds them. A file's language, here and in
every export, is told from what the file shows: `exportedText` in Docs, `documentLang` over the exported pages in a design's PDF.
A new level, given by a fix or by Promote and Demote in the navigation pane, changes only the level: a heading with a number of its own keeps it, one numbered by its style takes the number of the same list's style of that level, or that level's own style where the list has none: a heading never keeps a style of another level. A table is reported only when its first row reads as a header: a short text over every column but the first; one that only lays out pictures and text, or has a picture in that row, has none.
Two columns are as often a form of labels and values (Client, Address, Date): there the first row must also be
bold or filled where the next is not, or name a column of numbers. Docs and Slides share this rule, and all three
checkers the one for file names (`@gladoffice/platform/accessibility`).
Automatic text colour is not checked, since it turns white on a dark fill. The vague link words are
English only; addresses are found in every language, and a link to a place in the document is left
alone. Word's old VML pictures have no decorative mark, so `setAltText` with `decorative` is refused
for them.

Reading order is not checked in Docs: a flowing document reads in its order, and only floating
objects can differ. They are read where they are anchored, as Word does.

**Where it shows.** Review › Check Accessibility opens a side panel: findings by rule, a press selects
the place, a button where there is a fix; the list follows the document while it is open. Nothing runs
before the command, no badge, no status bar text. The assistant gets `check_accessibility`; the CLI's
`docs check` (MCP `docs_check`) lists the same findings among its issues, marked `accessibility: true`,
with the fix in `suggest`. `setAltText {target, text | decorative, pictureIndex?}` is the one new op;
`docs read` gives a picture's `alt` or `decorative`.

Tests:

- `packages/docs-core/tests/accessibility.test.ts`: each rule, `setAltText` and its save
- `packages/cli/tests/docs-accessibility.test.ts`: `docs check lists what the accessibility panel finds, and its suggested ops settle it`
- `apps/docs/tests/accessibility-panel.test.ts`: `the panel lists the findings by rule, and each fix takes its row away until nothing is left`, `check_accessibility names each finding with its block and the op that settles it`

## Part B: tagged PDF from Docs (built)

Every PDF export of Docs is tagged; there is no option, and nothing in the interface says so. The page
looks the same to the pixel, and its text, links and bookmarks are those of before.

- `packages/pdf-text/src/tags.ts`: `PdfTags` writes `/StructTreeRoot`, `/ParentTree`, `/MarkInfo`,
  `/Lang`, `/ViewerPreferences /DisplayDocTitle`, `/Tabs /S` on each page, and an `/OBJR` for each link
  annotation, which gets `/Contents`. `drawWords` opens the marked content of a word's run when the
  caller hands it one. E-books, viewers and music scores hand it none: their files do not change.
- `apps/docs/src/web/pdf-export/tags.ts`: `SheetTags` reads the laid-out sheet into runs in reading
  order. Roles: `Document`, `H1` to `H6`, `P`, `L`/`LI`/`Lbl`/`LBody`, `Table`/`TR`/`TH`/`TD` (a cell of
  one paragraph holds its text itself), `Figure` with `/Alt`, `Formula`, `Link`, `Note`, `Span` with
  `/Lang` for text in another language. A caption, a quotation and a table of contents are paragraphs.
  A chart or a diagram is one figure; without alternative text the words it shows, its title and
  labels, are its `/Alt`. A formula is said in one line
  (`(a+b)/2`). An empty cell is an element without contents, so the cells after it keep their columns.
  The balloons of All Markup are notes.
- A block over several sheets is one element with contents on each: the preview's clones carry the
  block's index (`data-pv-block`), a note's its id (`data-note`).
- The page picture, headers, footers, repeated header rows and decorative pictures are artifacts.
- What is in the picture only (a figure, a list's number, an emoji, a formula) has the page picture drawn
  once more, clipped to its place, as its marked content; one image object, so no bytes and no change on
  the page. Text there has `/ActualText`: only what the
  sheet shows, never what a clip cuts or Track Changes hides.
- The language is Info's, else the styles', else the one the text is in; the title is Info's only. A
  file without a title shows its name.

- A file with a title has it in XMP metadata too, uncompressed, so that every reader finds it. A file without
  one has no XMP: PDF/UA asks for the title in it, so it would say nothing.
- Each `Note` has an `/ID`, and `/IDTree` leads from it back to the note.

**The PDF/UA mark.** `pdfuaid:part` 1 in the XMP data is a claim, and a wrong one is worse than none. A file
carries it exactly when all of this holds; nothing in the interface speaks of it:

1. Check Accessibility (part A) finds nothing, `low_contrast` and `link_text` aside, for which PDF/UA has no rule
   (`meetsPdfUa`). So there is a title in Info, a language that the document names, an alternative text or the
   decorative mark on every picture, no fake heading and no table with an unmarked header row.
2. Nothing that a sheet shows, were it a corner, is left without an element (`SheetTags.complete`): a shape without
   words of its own is in the page picture only, described or not, unless it is decorative. A table in a text box, a
   header or a footer is drawn without table tags, so it withholds the mark.
3. The structure as it is written (`PdfTags`) has a title and a well-formed language, headings that begin at
   level 1 and skip none, an alternative text on each figure and formula (notes too, which the checker does not
   read), tables whose first row is all headers and whose cells fill their grid without a hole or an overlap, and
   every link in an element. A link in a
   header or footer is in none, as those are artifacts.

Every glyph that shows has the width of its font, in every script (docs/spec/fonts.md, Shaping).

What no program can tell is not told: whether an alternative text is right, or the reading order meant. A
presentation or design (part F) gets no mark.

`tools/pdf-ua-check.mjs` exports sixteen documents, or the Word files it is given, from a running build and checks them with veraPDF's PDF/UA-1
profile (development only; GPL/MPL, never shipped).

First run, 2026-12-31, veraPDF 1.30.4: of 106 rules, seven files break one, two break two and one breaks
three. Pictures, tables, lists, links, formulas and languages break none.

| Rule       | Files                 | What is missing                                                                                                                                                                                                        |
| ---------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 7.1-8      | all ten               | The file has no XMP metadata. Once it has, the rule on its title applies too (7.1-9), and a document without a title in Info has none to give                                                                          |
| 7.9-1      | 12-footnotes-endnotes | A `Note` has no `/ID`                                                                                                                                                                                                  |
| 7.4.2-1    | 01-styles-headings    | The document itself goes from Heading 2 to Heading 4. Check Accessibility is for that; the export does not change levels                                                                                               |
| 7.21.5-1   | 25-rtl-arabic-hebrew  | The blank code that carries a mark or a further letter of a ligature is 1 unit wide, not the font's width: PDF.js drops half a ligature at width 0 (`shaped-font.ts`)                                                  |
| 7.21.3.1-1 | 25-rtl-arabic-hebrew  | The encoding of a shaped font did not name its characters, which ISO 32000-1 requires too. Mended the same day (`a shaped font's encoding names itself and its characters as the font does`); a sample passes the rule |

Second run, 2027-01-01, with the XMP metadata, the notes' `/ID` and the fonts' own widths: of the same ten files only
01-styles-headings breaks a rule of its content (7.4.2-1, as above). The other nine break none, save 5-1 where the file
has no mark. As they are, only 22-chinese-typesetting names its language and carries the mark; the others get it, or
not, once their language is named.

Third run, 2027-01-02, on the sixteen documents of today's list and sixteen Word files of the local corpus. Broken and
mended: 7.3-1 (a chart without an alternative text) and 7.21.5-1 (blank codes in a font without an empty glyph, in
26-mixed-scripts); the text and the pixels of 25 and 26 stayed the same. Left, and the document's own matter, which
Check Accessibility names: 7.4.2-1 (headings that skip a level: 01, 26 and one corpus file), 7.3-1 (pictures without
an alternative text: four corpus files before the mend, three after), and 7.1-8 with 7.1-10 in the fifteen corpus files
without a title. None that carries the mark breaks a rule.

Measured on ten of `fixtures/docs` (2026-12-30): each page the same at 100 dpi, the text and the links the
same; 0.6 to 5.5 % larger (5 KB for a document of lists, 1.0 % for 38 pages, 2.9 % for a long table);
reading the tags takes 1 to 37 ms of an export of 2 to 10 s.

Tests:

- `packages/pdf-text/tests/tags.test.ts`: the tree, its contents and links in the file
  (`each note has an ID of its own, which leads back to it`, `the title is in the XMP data as it is in the Info`,
  `the PDF/UA mark is only in a file that keeps the rules we can check`)
- `apps/docs/tests/docs-pdf-tags.test.ts`: `a shape without words that a sheet shows is content without an element`,
  `what the end of a sheet cuts is missing when its tag is`,
  `a table that is not tagged as one is missing, in a text box, a header or a footer`,
  `a chart without an alternative text has its title and labels for one`
- `packages/docs-core/tests/accessibility.test.ts`:
  `a document may be marked as PDF/UA with nothing found but link texts and low contrast`
- `packages/fonts/tests/pdf-text-rtl.test.ts`:
  `the widths a PDF gives the glyphs it shows are those of their font, to one unit`
- `e2e/web/docs-pdf-tags.spec.ts`: `Export PDF tags headings, lists, tables, pictures and links in reading order`;
  its document has a title, a language and a described picture, so the file carries the mark

Left: one listening each with NVDA and VoiceOver by a person.

## Part C: PDF editor

**The report.** `readAccessibility` (`apps/pdf/src/engine/pdfium/accessibility.ts`) says whether the
PDF is tagged, has a title and a language, which pages are a picture without text, which fields have
no tooltip (each field once), on which pages with fields no Tab order is set (`/Tabs`), and which
figures of the structure have no alternative text. Document Properties shows what
is missing as rows; the editor reads in its worker, on the copy that draws the pages. `pdf read --with accessibility` (MCP `with`) and
the assistant's `pdf_metadata_read` give the same, each list up to 1,000. "Nothing missing" speaks of
these only, and says so.

- A page without text that has a described figure (a photo with `/Alt`) is not reported. The row
  names Convert › Recognize text; the op is `pdf_ocr`.
- A figure is an element with the role `Figure`, its own or through the RoleMap, with contents, and
  without `/Alt` and `/ActualText`. A figure around other figures without a description only groups
  them. Its `id` is the object number of its element, which every save keeps; `rect` is where the
  page draws it.

**The repairs.** `fixAccessibility` (`apps/pdf/src/engine/pdfdoc/accessibility-fix.ts`), as the op
`pdf_accessibility_set {tabOrder?, pages?, figures?}` of the assistant, the CLI and MCP, and in
Document Properties beside the findings. Each is one undo step, made at once, as the fields' own
properties are; a title typed but not yet saved stays in its field.

- **Tab order**: `/Tabs /S` (structure) or `/R` (rows). `auto`, the button, takes the structure where
  the PDF is tagged and every field of the page is in it (`StructParent`), else the rows. The order of
  `/Annots` stays as it is: with both values a reader does not go by it.
- **Alternative text**: `/Alt` of the element. Document Properties takes one figure at a time, with its
  picture, so that thousands need no list.
- **Decorative**: the element leaves the structure, its marked contents become `/Artifact`, and the
  parent tree no longer names it. Only for a figure that holds nothing but marked contents of pages;
  one with tagged parts of its own is refused (`decorative: false` in the report).
- The repair is a revision appended to the file, so a signature stays intact and says that the file
  was changed after it, as for other edits.
- A protected PDF takes a Tab order. Alternative text is refused there: a new string would have to be
  encrypted, which the writer of revisions does not do.
- A damaged tree, or one in circles, is read as far as it goes.

Tests: `apps/pdf/tests/engine/accessibility-fix.test.ts` (read back with pdf-lib and with poppler's
`pdfinfo -struct-text`) and `apps/pdf/tests/app/accessibility-report.test.ts`.

**Text that edits write** (`engine/text/pdfium/tagText.ts` and `engine/pdfdoc/text-tags.ts`; budget
700 lines with the calls). In a tagged PDF, new text becomes a paragraph of the structure and an edited one stays
in its element: PDFium draws an edited line anew, word by word and without its marks, so a changed
heading had left the structure. Nothing in the interface says so; the assistant's edits are the same commands.

- All is done as the document is read for a save, from the texts as they stand then: moves, undo
  and deletions need no bookkeeping. Each new text object gets a marked-content number that
  neither the page nor its structure uses, since a number may name one place only.
- **Edited text** goes into the element it was read from, in the order of the line. Text that
  a line keeps on both sides of a new word is one marked content no more: each later part gets a number of its
  own in the written page, as PDFium cannot number the objects of one marked content apart, and loses an
  `/ActualText` of the whole. A paragraph of the editor can hold several elements, as the items of a list:
  each line stays in its own. A right-to-left line is read from its right, with the words of the other
  direction in theirs.
- **New text** (Add text, a pasted or duplicated one) is a `P`. It is read after the label just left of it, or just right of right-to-left text
  (within three line heights), else after what stands above it in its column; at the top of a
  column, before what stands below. Positions are those of the page as it is seen. The element stands
  beside the one it follows, outside a list or table: `Document`, `Part`, `Art`, `Sect`, `Div`,
  `Aside` and `BlockQuote` can hold it, through the RoleMap too. On a page without tagged content it
  is read between the pages around it.
- The parent tree gets the numbers; a page without `/StructParents` gets one, and so
  does a duplicated or added page, which PDFium copies with the key of another page's list.
- **Known limits**: in a protected file, whose pages cannot be read here, a new word is read after the kept
  text of its marked content. Text typed over an empty table cell is read after the table. A signed file gets no new
  tags: it only grows by PDFium's revision. Text edited in a form (XObject), or that was an artifact,
  gets none. Added pictures, watermarks, headers and footers are in no element.

Tests: `apps/pdf/tests/engine/text-tags.test.ts` (read back with PDFium and with poppler):

- `text typed into a tagged page is a paragraph, read where it stands`
- `an edited text keeps its element, in reading order`
- `the tags of a text and what was deleted are written in one rewrite of the file`: each rewrite
  takes seconds on a large file
- `tags that cannot be written leave the save as it is without them`
- `a word typed between the texts of one marked content is read there, and each text once`
- `an edited line of a list stays in its own item`
- `a Hebrew line is read from its right, with a new word in its place`
- `a duplicated or added page does not write into the elements of the page it came from`
- `text typed between the lines of one marked content leaves each number once, without the text of the whole`
- `moved, undone and deleted text leaves no tag behind, in the next save too`
- `text typed before the texts are grouped anew keeps its tag`
- `text on a page without tags is read between the pages around it`
- `a turned page is read as it is seen, and a protected one gets its tags`
- `a signed file keeps its structure, and a file without tags gets none`

**Not built:**

- **Report**: whether the title is shown (`/DisplayDocTitle`).
- **Not offered**: tagging an untagged PDF. Structure would have to be guessed from the drawing; the guesses that
  PDF to Word makes are good enough to edit from and not good enough to be sworn to in tags. The way there is Convert to Word, check, export.

## Part D: presentations

The measure is the published rules of Office's own checker, "Rules for the Accessibility Checker"
(https://support.microsoft.com/en-us/office/rules-for-the-accessibility-checker-651e08f2-0fc3-4e10-aaca-74b4a67101c1,
read 2026-12-31). One core function, `checkDeck` in `packages/artboard/src/agent/accessibility.ts`, over
the document model and the design critic's findings (its contrast is the only contrast measured).

| Rule               | Finding                                                                     | Fix                                      |
| ------------------ | --------------------------------------------------------------------------- | ---------------------------------------- |
| `no_slide_title`   | a slide with something on it and no text whose role or placeholder is title | none: the words are the author's         |
| `duplicate_title`  | a title that an earlier slide has too                                       | none                                     |
| `missing_alt_text` | a picture, chart or diagram without alt text, not marked decorative         | a text field, or Decorative              |
| `table_header`     | a table whose first row names its columns and is not marked as header       | the table's Header row                   |
| `low_contrast`     | the critic's `contrast` and `text-on-picture`, errors and warnings          | none: the colour is the author's         |
| `reading_order`    | a text read after one that stands wholly below it in the same column        | none: the order is also what covers what |

- Hidden slides and elements are not checked, nor what the master draws, decoration (`deco`), an
  empty picture frame, an equation (its LaTeX is its text) and a QR code.
- Alternative text is `alt` of an image, a chart or a group (.glad 6.1; `""` is decorative). A group
  with it speaks for everything in it, and `slides check` names the outermost group of a picture in one,
  which is what `setElementAltText` takes. A .glad holds 2,000 characters of it, as a picture's before 6.1 held 250. In a .pptx it is `descr` and `adec:decorative` of the shape's
  `p:cNvPr`, read and written in place for all three. A group that PowerPoint cannot hold is written as
  loose shapes and loses it, as it loses its name.
- The table's Header row is written to a .pptx as `firstRow`.
- Slides are read in the order of their layers. The rule speaks at most once a slide, and only of
  texts one above the other: columns, cards and labels beside each other have no sure order. The brand
  line, footers and page numbers are left out, and a line above the title may be read after it.
  Measured 2026-12-31 on 527 of our deck templates: 202 of 3,466 slides, those looked at being true.
- Contrast is measured against what a shape draws: a preset (an arrow, a pentagon) by its own outline, flipped
  as it is, and not only the middle of its box. A turned one still counts by the middle of its box.
- **Not told:** whether a video has speech, so subtitles are not asked for; section names; the alt
  text of shapes, videos and 3D models.

**Where it shows.** File › Check accessibility, below Check design, in presentations: the panel of Docs
(`@gladoffice/ui/svelte/AccessibilityFindings.svelte`, its texts beside it), which follows the document.
Every fix is an op of `design_apply` and one undo step. The assistant's `design_check` gives the findings as
`accessibility`; `slides check <deck.pptx>` and `design check <deck.glad>` (MCP `slides_check`, `design_check`)
list them marked `accessibility: true`, with the op in `suggest` where there is one. A .pptx takes alternative
text through `setElementAltText` (`text`, or `decorative: true`) of `slides apply`.

Tests: `packages/artboard/src/agent/accessibility.test.ts`,
`packages/artboard/src/components/panels/AccessibilityPanel.test.ts`,
`packages/pptx-artboard/tests/alt-text.test.ts`, `packages/cli/tests/slides-accessibility.test.ts`.

## Part E: workbooks

The measure is the same page of rules (read 2026-12-31), its Excel part. One core function, `checkSheets` in
`packages/sheets-core/src/accessibility.ts`, over plain facts that the editor takes from the open workbook and
the CLI from the file.

| Rule               | Finding                                                                             | Fix                                 |
| ------------------ | ----------------------------------------------------------------------------------- | ----------------------------------- |
| `missing_alt_text` | a picture or chart without alt text, not marked decorative                          | a text field, or Decorative         |
| `sheet_name`       | a name a program gave (Sheet1, Tabelle1, Feuil1…) when more than one sheet is shown | none: the words are the author's    |
| `table_header`     | a table without a header row                                                        | none: its first row may be data     |
| `merged_header`    | merged cells in the first row of a table or of the sheet's filter                   | none: unmerging moves what is shown |
| `low_contrast`     | text under 4.5:1 (3:1 from 18 pt, or 14 pt bold) on its fill                        | none: the colour is the author's    |
| `red_negatives`    | a negative number that only red marks (`#,##0;[Red]#,##0`)                          | none: the format is the author's    |

- `low_contrast` is told once a sheet for each pair of colours, at the first of its cells, and only where the cell itself
  says what is seen: not in a table, a PivotTable or a conditional format, whose styles paint over it, not where the
  number format has a colour (`[Blue]`) or shows nothing (`;;;`), and in the editor not for a text with formats inside.
  A cell that names no colour is black on white; a pattern or gradient counts as the one colour that it is drawn in. The
  editor knows the cells loaded so far and reads them again only after a change (`checkCells`, about 150 lines in all).
- Hidden sheets are not checked. Pictures and charts in a group are described by the group, once. Our reader has a group as an
  object of its own only when it does not resize with cells (`editAs` `oneCell` or `absolute`); in another group a part without
  a text is reported and has no fix here. The group's own text counts for its parts in both.
- Excel tables cannot hold merged cells, so `merged_header` speaks mostly of filtered ranges; a range that is
  neither a table nor filtered has no header row we can be sure of.
- Alternative text is `descr` and `adec:decorative` of the object's `xdr:cNvPr`, written in place.
- **Not told yet:** low contrast in tables, PivotTables and conditional formats; blank sheets; the alt text of shapes, slicers and embedded objects.

**Where it shows.** Review › Check Accessibility, the button and the list of Docs in a floating panel like the
Watch Window. Alternative text is one undo step, by the op `setAltText` (`visualId`, and `text` or
`decorative: true`), which `sheet apply` and the assistant have too. The assistant's `read_sheet_features` and
`sheet check` (MCP `sheet_check`) list the findings, the latter marked `accessibility: true` with the visual's id in
`ids`. A workbook that our engine cannot open gets one `accessibility_not_checked` line instead.

Tests: `packages/sheets-core/tests/accessibility.test.ts`, `packages/cli/tests/sheet-accessibility.test.ts`,
`apps/sheets/tests/editor-ops-objects.test.ts` (`set_alt_text …`), `apps/sheets/tests/sheets-panels.test.ts`
(`Check Accessibility`).

## Part F: tagged PDF from Slides and Design (built)

Every PDF of a presentation, design or website is tagged, from the editor, the CLI, MCP and the desktop app
alike: all call `exportPdf`. `PdfTags` (part B) writes the tags; `DesignTags` in
`packages/artboard/src/export/pdf-tags.ts` only says what each element of a page is.

- **Order**: one `Sect` a page, its elements in the order of the model, groups opened: the order the checker
  (part D) reads.
- **Headings**: a text with the role or placeholder `title` is `H1` the first time and `H2` after it; one with the
  role `heading` is a level below its page's title. A heading is never guessed from its size.
- **What the page does not show is nowhere in the file**: no words, no heading, no alternative text, no link
  description. That is what is off the page, cut off, wholly transparent, an animation's copy of a text, or covered
  by something surely opaque: an upright rectangle with an opaque fill, an opaque picture, a text box with an opaque
  colour. A word goes when nothing of it can be seen; where that cannot be told (a half-covered word, a see-through,
  turned or irregular cover), it stays. `shownPart` and `shownBox` in `packages/pdf-text` decide it, for Docs too.
- **Text**: a paragraph is a `P`, a list `L`/`LI`/`Lbl`/`LBody` by its levels, a blank line nothing. The line after a
  soft break stays in its list item.
- **Tables**: `Table`/`TR`/`TH`/`TD`; the first row has header cells when the table marks it as one. Empty cells stay.
- **Pictures**: a `Figure` with its alternative text. Without one it is a figure without: the checker and the
  PDF's report both say so. An equation is a `Formula` with its LaTeX, a chart a figure with its label, a described
  group one figure, unless a link in it has to be reached.
- **Links**: a `Link` with the annotation, around an element or in its paragraph. One to a page that is not
  exported is no link. An element off the page has none; one that shows no words is described by its address.
- **Artifacts**: the page picture, a master's elements, decoration, page-number, date, header and footer boxes, shapes
  and lines without alternative text, pictures marked decorative, print marks. One that is or holds a link is content.
- **Text that is in the page picture only** (partly covered, turned, on a curve, no font bytes) is a `Span` with its
  words as `/ActualText` over its place in the picture: one for the words of a line, with their spaces, and its own
  for a link's.
- The language is that of the exported pages, the title the document's name, in the XMP metadata too. No PDF/UA mark
  (part B says when a document's file has it): what the page picture alone shows is not looked for here.

Measured 2027-01-01 on ten template decks in eight languages (Arabic, Hebrew, Hindi and Japanese among them; one
with a table, five with lists), exported by the CLI before and after: every page the same at 72 dpi, 2.0 to 13.9 KB
larger (0.10 to 0.36 %); the tags of a page are read in under 3 ms. On these and seven other files (two websites,
posters, a résumé) every word is in the structure or an artifact, and the PDF editor's report finds them tagged, with
language, title and Tab order. veraPDF's PDF/UA-1 profile finds three rules broken: figures without alternative text
(7.3-1; the templates have none), and two known from part B, no XMP metadata (7.1-8) and the width of a shaped font's
blank code (7.21.5-1), both mended since in the code they share.

Tests: `packages/artboard/src/export/pdf-tags.test.ts`, `packages/artboard/src/export/pdf.test.ts`
(`covered text stays in the PDF picture …`).

## What the exported file says

A finding that is settled must reach the file. Checked 2027-01-01 on our own documents and on some with planted
faults:

- **.docx, .pptx, .xlsx**: alternative text, the decorative mark, heading levels and header rows are written in place.
- **PDF**: tagged, from Docs (part B) and from a presentation, design or website (part F).
- **HTML of a presentation or design** (`export/html/described.ts`): a picture's alternative text (an equation's
  LaTeX), a chart's or described group's as its label; a decorative one is hidden, unless it holds a link. A
  slide's title is a heading. A website's chart and linked picture say what the user wrote; without it, the chart's
  title and series, and the link's address.
- **HTML of Docs**: a chart's or diagram's drawing is one picture with its alternative text, a decorative picture
  has an empty `alt`. Save As HTML and Markdown, and the CLI's `convert --to html`, keep a picture's text too, and
  the page names the language its text is in. The CLI keeps only a chart's title and says so
  (`charts_as_text`); a diagram's words stay.

Tests: `packages/artboard/src/export/html/described.test.ts`, `packages/artboard/src/export/pdf.test.ts`
(`a PDF of pages names its language and its title`), `apps/docs/tests/html-export.test.ts` (`says a chart once …`),
`apps/docs/tests/docs-save-as.test.ts` (`Save As HTML and Markdown keep the alternative text …`),
`packages/cli/tests/docx-html.test.ts` (`HTML names its language …`).

Known limits: `no_language` is settled in Info, not in Word's own proofing language (`w:lang`), since a language
there can change the line rules of East Asian text. Text on a picture that stands behind it in a Word document
is measured on the page's colour.

## Part G: the texts of the templates' pictures

Counted 2027-01-01: the pictures of websites have a text (`alt`), nearly all others have none, 13,820 of
14,304 in presentations. One table gives them one, a picture's file name to its text, a table a language;
no template file holds a copy.

- **English** is made by rule from the picture's `subjectSentence` in `assets/library.json` (`altText`,
  `packages/templates/scripts/picture-alts.mjs`): what the picture shows, at most 125 characters, first letter
  large, no full stop (it is a phrase), without the words that were meant for the maker of the picture (original,
  unbranded, no text, quiet left side) and without "a drawing of". A sentence that names no subject gives no text.
- **English for the other pictures** is `translations/picture-alts.en.json`, written by looking at them. It wins
  over the rule. An empty text there says that the picture is decoration: it gets `alt: ""` in every language that
  has a table, whatever that table says, and so is decoration in the exports and for the accessibility check.
- **The other languages** are `translations/picture-alts.<lang>.json` of the template data, file name to text, for
  the pictures that templates show. Traditional Chinese is made from Simplified Chinese. A missing file or
  entry gives no text: a wrong language is read out worse than none.
- **Served** as part of the picture index: `library/alt.<lang>.<n>.json` in 48 parts by the name's hash, its
  languages in the head (`altLangs`). English has every library picture with a sentence or an entry in its table.
- **A template** gets its texts where the template files are written: the build puts the one of its own language
  beside each picture in the shards, and those of a translation into the translation's `texts`
  (`<page>/<element>#alt`). Opening one costs no request and no code. The CLI and MCP do it when they
  read a template of the checkout. A dev server shows the templates as authored.
- **Left alone:** a picture with an `alt` of its own (websites, and `""`), and decoration (`isDecorative`).
- **A library picture put in** by Suggested pictures or the assistant's `picture_replace` brings its text in
  the language of the document, read from the part that holds it.
- **Another picture, or a video, put in the place of a library picture** takes away the text that the library
  gave, and no other. That text is marked: the element's `extensions` hold it a second time under
  `"com.gladoffice.library-alt"` (`library-alt.mjs`), and only an `alt` equal to it is the library's. So an
  edit by any path makes the text the user's, nothing has to record it, and a lost mark only leaves a sentence too
  many. An assistant's `alt` takes the mark off, even in the same words. It is not a field of the format, as a
  new one would close the file to released versions. An AI change of the same picture keeps the text. The library's
  `""` goes with its picture like any text of the library; decoration (`""`) set by the user stays. Keeping the
  content in another template keeps the mark.
- **A translation** writes the library's texts of its own language or none; the source's never stay.
- **Not built:** texts for page backgrounds and picture fills, which no format of ours reads out; for templates in
  a language that the interface does not have.

Tests: `packages/templates/src/picture-alts.test.ts`, `packages/artboard/src/utils/picture-alt.test.ts`,
`apps/web/tests/template-site.test.ts` (`a template's pictures get the texts of its language`),
`packages/cli/tests/design-picture-alts.test.ts`.

## Order and total

A, then B, then C: A is worth something alone, B makes A's fixes reach the PDF, C mostly reports. About 1,700
lines without tests and 1,250 of tests, for one agent three working blocks of A 2 h, B 3 h, C 2 h, each with one review.

Decided 2026-12-30: A and B are built, tags without an option; of C the report; its repairs 2026-12-31. Listening with NVDA and
VoiceOver is done by a person after B.
