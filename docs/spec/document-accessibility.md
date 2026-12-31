<!-- SPDX-License-Identifier: Apache-2.0 -->

# Accessibility of the user's documents: Docs and PDF

Part A (the checker in Docs) and part B (tagged PDF from Docs) are built; every PDF export of Docs is
tagged, without an option. Of **Part C (the PDF editor)** the report is built, the fixes are those
the editor had (2026-12-30). The interface's own accessibility is
[accessibility.md](accessibility.md). Exported websites and apps, Slides and Sheets are not in
this design.

## What is missing today

- Docs' PDF export draws each sheet as a picture under real text
  ([docs-pdf-export.md](docs-pdf-export.md)). The file has bookmarks, but no language, title or
  tags: a screen reader gets words in drawing order, no headings, no lists, no tables, no alt text.
- The PDF editor reads no structure tree. A new form field
  goes to the end of `/Annots`, and that order is its Tab order.

## Part A: Docs checker (built)

One core function, `checkAccessibility` in `@gladoffice/docs-core/accessibility`, DOM-free, over the
editor's document model, with the Info's title and languages, the page colour and the language the text
is in. It returns findings `{ rule, message, text, block?, from?, to?, picture?, fix? }`; `fix` is an op of
`apply_ops`, so a one-click fix is the same undoable edit an assistant makes. The language and the title
belong to the file's Info, which is no undo step anywhere in Docs; the document is unsaved
after them. The rules' names are the CLI's issue codes.

| Rule                            | Finding                                                               | Fix                                                               |
| ------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `missing_alt_text`              | a picture, shape or chart without alt text, not marked decorative     | a text field, or Decorative (Word's `adec:decorative`)            |
| `heading_skip`, `empty_heading` | a level is skipped (1 to 3), or an empty heading                      | the level that follows; an empty heading becomes a paragraph      |
| `fake_heading`                  | a short paragraph, bold and larger as a whole, before body text       | Heading of the level its place gives                              |
| `table_header`                  | a table whose first row names its columns and is not marked as header | Repeat Header Rows on the first row                               |
| `low_contrast`                  | text under 4.5:1 (3:1 from 18 pt, or 14 pt bold) on its shading       | none in one click: the colour is the author's; the row selects it |
| `link_text`                     | a link whose text is its address or "here"                            | none: selects it                                                  |
| `no_language`                   | the document names no language                                        | the language its text is in                                       |
| `no_title`                      | no title in Info                                                      | the first Heading 1                                               |

Text deleted with Track Changes is not checked. A table is reported only when its first row reads as a header: a short text over every column but the first; one that only lays out pictures and text, or has a picture in that row, has none.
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
  A chart or a diagram is one figure; without alternative text it has its labels. A formula is said in one line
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

**No PDF/UA mark.** `pdfuaid:part` in the XMP data is a claim, and nothing here has checked a file
against the standard: it waits for a run of veraPDF (development only; GPL/MPL, never shipped) with its
PDF/UA-1 profile on ten documents. The interface never claims it either.

Measured on ten of `fixtures/docs` (2026-12-30): each page the same at 100 dpi, the text and the links the
same; 0.6 to 5.5 % larger (5 KB for a document of lists, 1.0 % for 38 pages, 2.9 % for a long table);
reading the tags takes 1 to 37 ms of an export of 2 to 10 s.

Tests:

- `packages/pdf-text/tests/tags.test.ts`: the tree, its contents and links in the file
- `e2e/web/docs-pdf-tags.spec.ts`: `Export PDF tags headings, lists, tables, pictures and links in reading order`

Left: one listening each with NVDA and VoiceOver by a person.

## Part C: PDF editor

**Built (2026-12-30), the smallest version.** `readAccessibility`
(`apps/pdf/src/engine/pdfium/accessibility.ts`) says whether the PDF is tagged, has a title and a
language, which fields have no tooltip (each field once) and on which pages with fields no Tab order is set (`/Tabs`).
Document Properties shows what is missing as rows, under the title and language fields, which take
their row away as they are filled in; a tooltip is set in the field's own properties. `pdf read --with
accessibility` (MCP `with`) gives the same. "Nothing missing" speaks of these five only, and says so.
The in-app assistant has no tool of its own for it.
Tests (`apps/pdf/tests/app/accessibility-report.test.ts`): `a PDF reports the title, language, tags,
field tooltips and Tab order it lacks`, `pdf read --with accessibility gives the same report`,
`Document Properties lists what a PDF lacks, the title until one is typed`.

**Not built**, the design for what would follow:

- **Report**: whether the title is shown (`/DisplayDocTitle`), pages with
  a picture and no text (offer OCR), figures without `/Alt`.
- **Fixes that are certain**: Tab order by rows
  or by structure: `/Tabs /R` or `/S` on the page, and new fields put into `/Annots` by their place (top to bottom,
  then in the page's reading direction). `/Alt` on an existing `Figure` element.
- **Not offered**: tagging an untagged PDF. Structure would have to be guessed from the drawing; the guesses that
  PDF to Word makes are good enough to edit from and not good enough to be sworn to in tags. The way there is Convert to Word, check, export.
- Every edit of a page's text keeps the tags of what it leaves (`scrub.ts` does this for deletions); text typed
  into a tagged page is in no element today and is left out of the reading order. That gap must be closed before C calls a file tagged.

Size: about 300 lines and 200 of tests; the gap named last is a job of its own (about 300).

## Order and total

A, then B, then C: A is worth something alone, B makes A's fixes reach the PDF, C mostly reports. About 1,700
lines without tests and 1,250 of tests, for one agent three working blocks of A 2 h, B 3 h, C 2 h, each with one review.

Decided 2026-12-30: A and B are built, tags without an option; of C the report. Listening with NVDA and
VoiceOver is done by a person after B.
