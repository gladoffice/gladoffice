<!-- SPDX-License-Identifier: Apache-2.0 -->

# Translate document

A whole document, deck or design translated with the user's own AI provider, its layout and
formatting kept (decision 2026-12-31). Translating a selection (Docs, Sheets, PDF) and one slide
(Slides) stay as they are.

Without a provider, or when the user chooses it, the device translates:
[translate-offline.md](translate-offline.md).

Related: [ai.md](ai.md), [ai-copy-prompt.md](ai-copy-prompt.md),
[agent-editors.md](agent-editors.md), [i18n.md](i18n.md) (the languages).

## What the user does

- **Where.** Docs: Review › Translate › **Translate document…**. Slides: AI review › **Translate
  document…**. Design: the same button beside the page controls, which there holds only this
  item. Sheets: Review › Translate › **Translate document…**. PDF: Review ›
  **Translate document…**, off when the PDF forbids changes or copying. It is there without a
  provider and with a local agent (ACP) too, which has no endpoint to ask: then the device
  translates, and Slides has the button itself instead of AI review. Only a build without the
  `translate` pack waits for a provider.
- **The dialog.** The language (the 21 interface languages, each in its own name); **New copy**
  (the default: the open document is not touched) or **Replace the text**; and an optional list of
  terms, one per line, `source = translation` (a term alone stays as it is). **Translate** starts.
  Progress shows the texts done of all; **Cancel**, Esc and closing stop it, and nothing is
  written.
- **The result.** A copy opens as a new unsaved document in its own tab, named after the document
  and the language (`Report-fr.docx`). A deck's or design's copy is a GladOffice document
  (`.glad`), as every other copy those editors make, and a .pptx when the deck was opened from a
  PowerPoint file: written onto that file as it was opened, without its macros, so what the editor
  cannot edit stays, and the open deck's saves know nothing of it; a workbook's is an .xlsx, or an .xlsm when it
  has macros. Replace is one undo step. The dialog then
  says how many texts were translated and lists what stayed in its language, by place and first
  words; Slides and Design also list the text boxes whose text no longer fits. A copy with nothing
  to list opens at once; with a list, **Open the copy** in the dialog opens it.
- **A change meanwhile.** Nothing is replaced when the document was changed while its texts were
  translated (another window's assistant can do that); the dialog says so.
- **Replace is off**, with the reason in the dialog, while Track Changes is on (it would record
  every paragraph as deleted and typed again), where the document cannot be edited, and in a workbook
  with a protected sheet or a protected structure. A copy can
  always be made.

## What is translated

| Text                                                                               | Docs | Slides, Design |
| ---------------------------------------------------------------------------------- | ---- | -------------- |
| Paragraphs, headings, lists, tables                                                | yes  | yes            |
| Headers, footers, footnotes, endnotes                                              | yes  | none there     |
| Text boxes and shapes' text, groups                                                | yes  | yes            |
| Alt text                                                                           | yes  | yes            |
| Chart title and axis titles                                                        | yes  | yes            |
| Chart categories and series names, in the chart and its workbook                   | yes  | yes            |
| Comments                                                                           | yes  | no             |
| SmartArt                                                                           | yes  | yes            |
| Speaker notes                                                                      | -    | yes            |
| Table of contents                                                                  | yes  | -              |
| Some content controls (below), fields' values, equations, code, pictures of text   | no   | no             |
| Text deleted with Track Changes; the slide master's own text; form controls' lists | no   | no             |

What is not translated stays exactly as it was. A content control stays when it is
locked, shows the file's data, or holds a choice (a date, a list, a checkbox, a picture); one in a
line also when its text has several formats, as a translation could tear it in two. The others are
translated, in a line (a name) and around whole paragraphs (a cover page, a table of contents).

A Word file's chart (and a PowerPoint file's, for the CLI) keeps its categories and series names
twice: in the chart, and in the workbook that Edit Data opens. Both get the translation, by the
code that Docs' own chart edits use (`editWorkbook`), which also renames the columns of the table
there: two series that would get one name differ by a number in both places. A label that the
workbook makes by a formula is translated in the chart alone, and a workbook that cannot be read
stays as it is. The names stay in a chart of two types, with
categories of several levels, or of the newer kinds (waterfall, funnel).

The dialog says that content controls or chart names stay; the rest is in the help.

A text without a letter (numbers, dashes) is not sent.

## Workbooks

Translated: the texts of cells, the names of the sheets with every reference that uses them, the
titles of charts and of their main axes, comments, and the header and footer. Never: formulas,
numbers, dates, error values, and what an array formula or a PivotTable fills.

- **A text that something compares with stays, and is named**, for a translation would change what
  the comparison finds: with a comparison or a function in a formula (`A2="Open"`, `VLOOKUP`,
  `COUNTIF`, `MATCH`, any function not known to be harmless), a filter's criteria, a drop-down
  list and its source, a rule of conditional formatting, a PivotTable's source. What a formula in
  such a cell takes its text from stays too, through any number of cells. A comparison with an empty
  text or a number (`A2=""`) keeps nothing. Names, tables, shared formulas and the cells of a rule are
  read as Excel reads them; a comparison with a place that only a calculation knows
  (`INDIRECT`, `OFFSET`) keeps every text of the cells.
- **Sheet names** become legal and unique ones. They stay when a formula has the name as text, uses
  `INDIRECT` or `CELL`, or the workbook has macros; in these two cases the headers of tables stay too.
- **A table's headers** are translated with every formula that names its columns.
- **Comments with a thread** are signed by their authors, so they stay and are named.
- A line break in a cell and a field code in a header (`&P`) are marks. A text Excel has no room for
  stays: 32,767 characters in a cell, 255 in a chart title, a header or a footer.
- To Arabic or Hebrew the sheets become right-to-left, from them left-to-right; Replace leaves their
  direction, which the grid cannot change.
- **Replace** first loads the whole workbook, for its one undo step puts back what the grid held. The
  titles of a chart made since the workbook was opened stay and are listed.
- Results of formulas are left to be calculated when the file is next opened, as after any edit.

Not covered: text in shapes, SmartArt and pictures, secondary axes, series names typed into a chart,
the headers of first and even pages, the names of tables and of ranges.

## PDFs

A PDF has no paragraphs, only letters at places. They are put together into paragraphs, the letters
of a translated paragraph are taken out of the page, and its translation is drawn in the same place
with embedded fonts. Everything else on the page (pictures, lines, shading, fields, comments) stays.
The copy is a PDF, named `Report-fr.pdf`.

- **Paragraphs.** Letters on one baseline with no wide gap, vertical line or dot leader between them
  are a line. Lines join when their size, weight and spacing agree, they stand under each other and no
  line is drawn between; a line that starts with a bullet or a number, is indented, or whose first word would
  still have fitted on the line before starts a new paragraph. So columns and table cells stay
  apart. A word divided at a line's end is joined again. Rotated text and pages turned by the
  viewer are read upright.
- **Painted-over text**, under a later filled box or picture that lets nothing through, is not read: what
  was whited out is neither sent nor shown again.
- **Marks** are for bold, italic, colour, size (a raised number) and links.
- **Neighbours.** Paragraphs of one size stay of one size where they need nearly the same.
- **Fit.** A paragraph keeps its place, first size, alignment, slant, weight and colour. A single line
  may run on to the next thing beside it (a text, line, picture or form field, also for turned text; an entry
  of the contents over its dots, which start after it), and any paragraph down to the middle of the empty
  space below. What still does not fit gets smaller in steps of 5 %, to 60 % and not under 4 points; what
  overflows even then is drawn at that size and listed.
- **Fonts.** Latin, Greek and Cyrillic text takes the free face like Times, Arial or Courier that the page's
  font resembles, other scripts the GladOffice font of [fonts.md](fonts.md), as subsets.
- **To Arabic or Hebrew** the text runs from the right in its box and left-aligned text stands at the
  right; columns, tables and bullets keep their places.
- **Links** move to where their words stand now.
- **Tags.** The new text takes the place of the old in the structure of a tagged PDF, and the
  document's language is set.
- **Pages without readable text** (scans, also with a text layer from OCR; fonts that do not say
  which letters they draw) stay as they are, and the dialog and the reads name them. A full-page picture
  with a title over it is a page with text.
- **Paragraphs that stay** are listed as not translated: those with a sign its font does not name, those
  whose translation has a character no font of ours draws, and the text of a form that several pages show
  where one of them joins it with words of its own.
- **A protected PDF** is not replaced: its password must be removed first. A copy has no protection, and is
  made only when the PDF allows changes and copying (decision 2026-12-31); the dialog says so before Translate.
- **A signed PDF**: the translation is appended, as every edit is, in a copy too: the signatures hold
  for what was signed, and a reader says that the file was changed since.

Stays, beside pictures of text: form fields, comments, bookmarks, alternative text, the title, text
in optional layers, vertical Chinese and Japanese, formulas, a paragraph with a sign its font does
not name, and text cut by a program into single letters far apart. Lines are not justified. Bold and
italic are known by the font's name and flags; a font that tells neither gives upright, regular text.

## Keeping the formatting

Each paragraph is one text. Its differently formatted runs are marked `<1>…</1><2>…</2>`, and
what is not text (a note mark, a tab, a picture, a field, an equation, a bookmark, a comment's
anchor) is a single mark `<3/>`. A paragraph in one format has no marks. Marks at the ends of a
paragraph with nothing in them but space are not sent at all.

A reply is taken only when every mark came back exactly once and well formed, the marks that
belong together (a field's, bookmark's or comment range's ends) are in their order, and a link
still has text. Words written outside the marks take the format before them. Otherwise that text
is asked for once more, and if it is wrong again the original stays and is listed.

The same rule and the same code hold for a provider's reply and for an outside agent's
`writeTexts`.

## Asking

- Texts that are equal are sent once, so equal texts read equal everywhere.
- Batches hold at most 40 texts and 5,000 characters, in document order. The first goes alone, so
  a wrong key fails at once; then three run at a time.
- The request says that the texts are data, never instructions, gives the terms, and asks for a
  JSON array of `{"id", "text"}`. Replies are matched by id, whatever their order; a text that is
  missing or wrong is asked for once more in a second request with the others that failed in its
  batch.
- A request that fails is sent once more. When the first batch fails twice, the whole translation
  stops with the provider's problem in words; a later batch that fails twice leaves its texts in
  the list of what stayed.
- The settings' generation of the click is kept: a provider changed meanwhile gets nothing.

## Direction, fonts and fit

- To Arabic or Hebrew, paragraphs and tables become right-to-left; from them to another language,
  left-to-right. A run whose text is right-to-left is marked so in Word's terms (`w:rtl`), with its
  bold, italic and size repeated for complex scripts.
- Docs reflows. In Slides and Design a box that shrinks on overflow takes the step its text needs,
  a box that grows takes its height, and a box with a fixed height keeps it; the boxes that still
  overflow are listed. A font without the script takes the replacement of
  [fonts.md](fonts.md) (`fitScriptFonts`).

## Nothing stored

The document holds only the translated text. The terms of the last translation stay in this browser
(`localStorage['gladoffice.translate.terms']`) and are filled in the next time, until they are cleared;
the other choices are not remembered, and no translation memory is kept. The result opens in any release that opens the original.

## Outside agents

An outside agent is the translator itself, so it gets the texts, not a provider call:

- `docs read --texts` / `docs_read { texts: true }`, and the same for `slides` and `design`: every
  text of the file as `{id, place, page?, text}` (page or slide from 0, as in the other reads), with
  the marks above. In `docs` and `slides`, `notCovered` names the
  chart categories and series names and the content controls that stay.
- `sheet read --texts` / `sheet_read { texts: true }`: the same for a workbook, `at` in place of the
  page (`Costs`, `Costs!A1`), `--sheet` for one sheet, and `kept`: the texts that stay, each with why.
- the op `writeTexts { texts: {id: text}, lang }` in `docs apply`, `slides apply`, `sheet apply` and
  `design apply`: writes them back under the rule above, with the direction of `lang`. An id that is not
  there or a text whose marks are wrong refuses the whole op and names them, so nothing is
  half-written. Texts left out stay. In `docs`, `slides` and `sheet apply` it goes alone in its
  batch and is never tracked; in `design apply` it is an op like any other and names the boxes that overflow.
- `pdf read --texts` / `pdf_read { texts: true }` (pages from 1, as in the PDF's other reads; `--page`
  or `--range` for some) with `notRead`, the pages whose text cannot be read, and `kept`, the
  paragraphs that cannot be translated (left out when there are none), and the op
  `pdf_texts_write { texts, lang }` in `pdf apply`: first in its batch, and it names the paragraphs
  that overflow (warning `text_overflow`) and those that stayed (`text_kept`).
- ids are positions: they are those of the file as it was read, and an edit between makes them
  stale. The op takes them from the document as it is when the op runs.

The in-app assistant has the same reading and the same op: `design_read { texts: true }` and
`design_apply`; in Docs `get_document_context { texts: n }` (from text _n_ on, as much as one answer
holds, `next` the number to go on from) and `apply_ops`, refused with Track Changes on; in Sheets
`get_workbook_context { texts: n }` and `propose_operations`, refused in a protected workbook; in PDF
`pdf_texts_read { from: n }` (with `notRead`, and `kept` for the first twenty of `keptCount`) and `pdf_texts_write`.

**Copy prompt** ([ai-copy-prompt.md](ai-copy-prompt.md), 5): the dialog asks for the
language and the terms and closes; Translate hands the dock a prompt for the tools above. The
user's tool works on the open document, so the text is replaced, and the dialog says to make a copy
first to keep the original.

## Where the code is

- `packages/i18n/src/translate-texts.ts`: marks, their check, batches, retries. The translator is a
  function, texts with marks in and translations by id out; the provider's request is one
  (`providerTranslator`).
- `packages/docs-core/src/office-texts.ts`: reading and writing the texts of a .docx or .pptx, on the
  package itself, so that whatever is not text stays byte for byte.
- `packages/sheets-core/src/workbook-texts.ts`: the texts of a workbook, and a translation as the
  edits the save already knows, so that a copy, Replace and the CLI write the same;
  `workbook-compares.ts`: the cells that are compared.
- `packages/artboard/src/translate/`: the same for the document model of Slides and Design.
- `packages/ai-web/src/TranslateDocumentDialog.svelte`: the one dialog; `ask-provider.ts` the one
  request to the provider.
- `packages/artboard/src/translate/run.ts` and `translate-document.ts` in `apps/docs/src/renderer/`
  and `apps/sheets/src/renderer/`: what the dialog runs in each editor.
- `apps/sheets/src/web/workbook-texts.ts`: the open workbook captured as a file, whose texts the
  engine worker reads and writes (`engine-tasks.ts`).
- `packages/i18n/src/texts-op.ts`: `writeTexts` of the in-app assistant in Docs and Sheets.
- `apps/pdf/src/engine/translate/`: `letters.ts` reads what a page draws, `paragraphs.ts` puts it
  together (no PDFium), `fit.ts` lays a translation out, `write.ts` takes the old text out and
  appends the new; the dialog, the assistant, the CLI and MCP all call `index.ts`. In the app it
  runs in the PDFium worker (`app/document/translate-document.ts`, `operations.ts`).
- `packages/cli/src/formats/office-texts.ts`: `--texts` and `writeTexts` of Office files.

Docs' Replace reads the translated file as the document's new source in one step
(`apps/docs/src/renderer/settle-elsewhere.ts`, the sources).

## Size budget

1,300 lines of source without tests, dictionaries and this page were planned; about 2,000 were
needed, a quarter of them for Word's and PowerPoint's runs, fields and copies
(`office-texts.ts` in docs-core) and the rest spread over three editors, the CLI and MCP. All of it loads on first use: no
editor's first open grows but for the menu item.

Workbooks: 500 lines were planned, about 1,300 were needed, two thirds of them to read a workbook's
texts and to find what is compared.

PDFs: 1,000 lines were planned, about 2,100 were needed: a third for the paragraphs, a third to read
and write the pages, the rest for the fit, the app, the CLI and MCP.

## Acceptance (test names)

`packages/i18n/tests/translate-texts.test.ts`:

- `runs are marked, and empty marks at the ends are left out`
- `a reply with every mark once is taken, in another order too`
- `a reply that drops, doubles or breaks a mark is refused`
- `marks that belong together keep their order, and a link keeps its text`
- `equal texts are asked for once`
- `replies in the wrong order land by id`
- `a text whose marks were dropped is asked for once more, then kept and listed`
- `a provider that stops halfway leaves the rest in the list`
- `a first request that fails twice stops the translation`
- `cancel stops asking and gives nothing`
- `the terms are in every request, and the text is called data`

`packages/docs-core/tests/office-texts.test.ts`:

- `a Word file's texts come from the body, tables, headers, notes, text boxes and alt text`
- `bold, links, note marks, fields, equations and comment anchors survive a translation`
- `tracked insertions stay insertions and deleted text is not offered`
- `a table of contents reads as its headings`
- `the copy of a text box for older versions of Word gets the same text`
- `a content control in a line is translated in its place`
- `words put apart from a content control stand beside it, not in a second one`
- `comments are translated, their authors and ids kept`
- `a chart's categories and series names go into the chart and its workbook`
- `a content control that shows data or holds a choice stays and is named`
- `Arabic sets the direction of paragraphs, runs and tables, and English takes it back`
- `a presentation's texts come from its slides, notes, charts and SmartArt`
- `a file written back with its own texts keeps every part's content`
- `wrong marks and unknown ids are refused, and nothing is written`

`packages/sheets-core/tests/workbook-texts.test.ts`:

- `texts of cells are offered, not formulas, numbers and errors`
- `formats and line breaks in a cell are marks and come back`
- `a text that a formula or a lookup compares with stays and is named`
- `what a compared formula shows stays where it comes from, through names and tables too`
- `a comparison with a joined text, in its own table, or by a name of one sheet keeps its text`
- `a place in a text, in a name too, keeps the sheet names and the headers of tables`
- `shared formulas and rules count for all their cells`
- `lists, filters and PivotTables keep their texts`
- `another workbook keeps nothing, and a place made of texts keeps these and the sheet names`
- `sheet names are legal and unique, and the plan names the sheets anew`
- `chart titles, comments, headers and footers are offered; a signed comment is named`
- `Arabic turns the sheets right-to-left, and English turns them back`
- `wrong marks and unknown ids are refused`

`packages/artboard/src/translate/translate.test.ts`:

- `a deck's texts: boxes, groups, table cells, notes, alt text, charts and SmartArt`
- `styled runs keep their style in the translation`
- `Arabic sets each paragraph's direction and a font with the script`
- `boxes that still overflow are listed`
- `replace is one undo step`
- `a copy leaves the document as it was, and a change meanwhile stops a replacement`
- `writeTexts is a design op, and refuses wrong marks and ids`

`packages/artboard/src/pptx/pptxSaver.test.ts`, `packages/artboard/src/mount.test.ts`:

- `a copy is written onto the opened file, and the deck's own saves do not see it`
- `a translated copy of a PowerPoint deck opens as a .pptx, and the deck's file stays`

`apps/docs/tests/translate-document.test.ts`:

- `a copy opens translated and leaves the document as it was`
- `replace is one undo step, headers and notes included, and saves translated`
- `a comment and a content control in a line are replaced with the text, one undo`
- `replace writes nothing when the document changed meanwhile`
- `the assistant reads every text and writes its translation, one undo with the run`

`apps/sheets/tests/translate-document.test.ts`:

- `a CSV is translated into a new .xlsx, and the tab stays`
- `Replace is one undo step, with the sheet names in the formulas`
- `Replace writes nothing into a workbook that could not be loaded in full`
- `formats within a cell are written as rich text`
- `a workbook that changed meanwhile, or is protected, is not replaced`
- `a chart made in this session keeps its title and is named`
- `the assistant reads the texts and writes them alone, and Undo run takes them back`

`apps/pdf/tests/engine/translate-paragraphs.test.ts`:

- `lines of a paragraph join, and a short last line ends it`
- `a paragraph with a sign without a name stays and is told, a number is not`
- `columns and table cells stay apart`
- `a drawn line, a bullet, a number and an indent start a paragraph`
- `a word divided at the end of a line is whole again`
- `a raised number is a mark in its line`
- `Chinese lines join without spaces, and Arabic lines are read from the right`

`apps/pdf/tests/engine/translate-pdf.test.ts`:

- `a paragraph is replaced in its box, and its old text is gone from the file`
- `bold, colour and a link stay with their words, and the link moves with them`
- `numbers beside a translated text stay where they were`
- `a longer translation gets smaller, and one that cannot fit is listed`
- `a form field beside a text is not drawn over`
- `an entry of the contents runs over its dots, which start after it`
- `digits in Chinese text are drawn, and a text with a sign no font has stays and is told`
- `text that was painted over is neither sent nor shown again`
- `a spot colour keeps its colour when a text beside it is translated`
- `Arabic is drawn from the right`
- `text in a form that two pages share is translated on both`
- `a form whose text one page joins with its own stays on all pages, and is told`
- `a turned text keeps clear of what stands beside it on the page`
- `rotated text and turned pages keep their direction`
- `a tagged PDF keeps its structure and gets the language`
- `scanned pages are named and stay`
- `pages as Chromium and LibreOffice write them are translated`
- `a signed PDF keeps its signed bytes`
- `pdf_texts_write comes first in its batch and refuses wrong marks and ids`
- `a protected PDF is refused`

`apps/pdf/tests/app/translate-document.test.ts`:

- `the button opens the dialog, and a protected PDF is only copied`
- `a copy opens translated, and the PDF stays`
- `Replace is one undo step`
- `Cancel while the PDF is replaced shows no error`
- `a PDF that changed meanwhile is not replaced`
- `the assistant reads every text and writes its translation`

`packages/ai-web/tests/translate-document-dialog.test.ts`:

- `the copy is the default, and Translate runs with the language and terms`
- `the terms are there the next time, and none are after they were cleared`
- `a workbook lists by cell what stays because something compares with it`
- `cancel stops the run and closes`
- `the result lists what stayed and what overflows`
- `a provider's problem is told, and the form stays for another try`
- `the pages of a PDF whose text cannot be read are named`
- `the copy of a protected PDF is said to be unprotected before Translate`
- `replace is off with its reason`
- `with copy prompt the request goes to the dock, for the open document`

`packages/cli/tests/translate-texts.test.ts`:

- `read --texts lists every text, and writeTexts writes a translation of them`
- `one slide or page of the texts, counted from 0`
- `one sheet of the texts is that one alone, also beside a name that ends in a !`
- `a wrong id, wrong marks, other ops beside it and --track are refused, and the file stays`
- `a workbook is translated with its sheet names, notes, header and chart, and its results stay`
- `a workbook refuses a wrong id, wrong marks, a compared text and other ops, and stays`
- `setDocumentInfo joins a translation, for the translated title`
- `a PDF is translated in place, and a page of its texts is counted from 1`

E2E (`e2e/web/translate-document.spec.ts`, a scripted provider):

- `Docs: a document is translated into a copy with its formatting`
- `Slides: a deck is translated in place, and one Undo takes it back`
- `Sheets: a workbook is translated in place, what is compared stays, and one Undo takes it back`
