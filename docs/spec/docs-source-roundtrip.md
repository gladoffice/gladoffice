<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs source roundtrip browser contracts

The central browser suite opens generated DOCX files through the real shell drop
path, edits the actual word processor, and saves through the real download flow.
Node-side DOCX parsing and ZIP inspection validate the downloaded artifact; no
serialization, editor-root or document-operation mocks are used.

Acceptance criteria in `e2e/web/docs-source-roundtrip.spec.ts`:

- `DOCX clean bytes are exact and edited output reopens in the actual word processor`
- `upstream kitchen-sink DOCX fixture retains untouched ZIP parts after a browser edit`

An untouched blank or kitchen-sink file downloads with exactly its original bytes.
Confirming an existing setting without touching it leaves the document and Undo
history unchanged, even for mixed selections, inherited settings and values the
controls round for display (`unchanged Paragraph keeps the DOCX and Undo history`
in `apps/docs/tests/unchanged-dialogs.test.ts`).
After a plain text edit, the blank document's saved text must parse and reopen in
Docs. For the kitchen-sink document, the set of non-directory ZIP members must stay
identical, and every member except `word/document.xml` must retain identical bytes.
The edited document XML must contain the new text through the parser.

These carry forward the two Docs cases from the obsolete standalone browser
harness, which is deleted (2026-10-11). Browser
execution uses the existing central preview on 4174 and the shared Playwright
configuration, without project-specific skips or custom servers. Authored tests
must not be reported as browser-verified until that execution succeeds.

## Save fidelity found by the corpus sweep

The Word corpus sweep (`docx corpus round-trips`, see `architecture.md`) reduces each
problem it finds to a unit case in `apps/docs/tests/corpus-findings.test.ts`. The
rules those cases hold:

- Opening a large document renders paragraph and run styling directly from the model.
  Tiptap need not merge those same attributes for every DOM node. VML image data
  without a relationship has no picture bytes. The drawing survives an edit to another paragraph.
  - `opening a document with unlinked VML image data keeps the drawing on save`
  - `Docs renders model attributes without merging them into HTML attributes`
- A paragraph revision inside a block content control stays on the paragraph and its
  runs. The control keeps its own wrapping XML. A textbox edit preserves inserted
  and deleted runs in the box. A revision of a whole paragraph also marks the runs of its
  inline content controls.
  - `marks the runs of an inline content control, and reads them back`
  - `a revised paragraph stays inside its content control after editing and reopening`
  - `editing a text box keeps its tracked insertions and deletions`
  - `resizing a tracked picture inside a content control saves well-formed XML`
  - `a bookmark beside the paragraph in a content control stays outside the revision`
- A block's own XML and the control markup around it (the open, close and next-control
  tags of nested controls, their properties, whitespace and comments between the tags, range
  markers) are told apart by reading the tags, never by the shape of the string. Accepting
  or rejecting a block revision unwraps the block inside that markup and then applies the
  block's pending edits; a table's revision (the marks on its rows, or an older file's wrapper) is read the same way, a `>` inside a
  quoted attribute being attribute text. Saving an edit anywhere in the file replaces an old
  table wrapper with Word's row and run marks. A tracked table inside a control reopens as a
  member of its own, with its revision. An empty paragraph spelled as one tag with
  attributes (`<w:p w:rsidR="…"/>`) ends there, so a marker after it stays the control's.
  - `takes whitespace and comments between the closing tags into the tail`
  - `a block between two nested controls: closes of one and opens of the next stay outside`
  - `a tracked deletion of the last member before a newline and </w:sdt> saves well-formed XML`
  - `a tracked deletion in the first of two controls nested in another saves well-formed XML`
  - `accepting a tracked picture insertion keeps a pending resize`
  - `accepting an indented control’s tracked picture insertion keeps a pending resize`
  - `editing elsewhere turns an old table wrapper into a tracked table Word can read`
  - `accepting a tracked table insertion keeps a cell edit`
  - `a tracked table in a control reopens with its revision and the paragraph after it`
  - `an empty paragraph with attributes in a control keeps the bookmark after it`
- A content control (or custom XML) inside a table cell is never dropped silently. Text
  edits, paragraph splits and a paragraph's style, list and other settings are patched
  in place, also while other rows are inserted, deleted or moved; a change the save can only
  write by building the row again (text turned in a frame, another number of cells) would lose the control, so the save is refused
  with a reason (`appDocsCellControlMoved`) and writes nothing. Deleting a whole row is
  allowed, and takes that row's controls only. A paragraph moved behind another one of its cell
  takes the control that holds it alone along. The recovery copy of a refused save is written
  without the control: it keeps the text and is saved as a new file first (Every field written
  once). Translate in place and mail merge build their file unchecked too, but refuse here as a
  save does. Budget: 25 lines of code, decision 2026-12-31.
  - `a controlled paragraph moved within its cell keeps its control`
  - `the recovery copy of a row that loses its control keeps its text`
  - `only a kept recovery copy is written without a cell's control` (`docx-build-off-thread.test.ts`)
  - `a row edited while another is deleted keeps its control and its bytes`
  - `a row written again without its controls refuses the save, also beside a deleted row`
- A save declares on the document root the namespaces of what it writes (formulas `m:`,
  links and pictures `r:`, pictures `wp:`) when the original root did not.
  - `the first hyperlink in a document without xmlns:r declares it`
- A numeric XML reference and text spelling the reference are distinct on open and save.
  - `typing beside a literal numeric character reference keeps its spelling`
- A whole-paragraph revision's author, date and id are read as text (entity and
  character references decoded once, in either quote style) and escaped once on save.
  A paragraph is one whole-paragraph revision only when its mark and every run wrapper
  have the same author; otherwise each keeps its own revision. When the paragraph is
  rewritten, its mark keeps the revision id and each run wrapper takes a fresh id
  above every w:id in the part (either quote style), so no two revisions share an id;
  a new tracked block without an id takes a fresh one too, above the ids its own runs
  were written with; a new tracked run takes the next id of one sequence for the whole
  save, so two paragraphs never share one; a tracked run a cell or text box patch writes
  while the save is planned (on the page, before the save worker runs) takes an id above
  every w:id of the opened document, and the save's own new ids go above those; consecutive runs (and
  the comment markers between them) share one wrapper, as in the file.
  - `a whole-paragraph revision author with references is escaped once on save`
  - `a rewritten whole-paragraph revision gives its runs ids apart from the paragraph mark`
  - `new tracked runs in two paragraphs take ids apart from each other and from the part`
  - `a rewritten deleted paragraph with comments keeps one deletion around its runs`
  - `a paragraph mark and runs by different authors stay separate revisions`
  - `reads single-quoted revision attributes`
  - `decodes a revision author once: &#38;lt; stays a literal &lt;`
  - `new run ids skip single-quoted ids already in the part`
  - `two newly tracked paragraphs get distinct paragraph-mark ids`
  - `a newly tracked paragraph with an inserted run keeps its ids apart from the run`
  - `a tracked cell edit in a document saved before never repeats a revision id`
  - `new revision ids in a save are clear of the ids its planned blocks carry`
- An attribute value keeps its tab, line feed and carriage return: they are written as
  character references (a parser turns raw ones into spaces). U+FFFE and U+FFFF, which
  are not XML characters, are dropped.
  - `escapeXmlAttr writes tab, line feed and carriage return as character references`
- The corpus types in the first paragraph with text, including a paragraph marked
  for deletion. It checks live and deleted text separately so a typed marker must
  reopen in its original revision state. Its drawing count excludes empty VML picture
  containers, its text comparison reads the Unicode equivalents of symbol-font runs,
  and a protected field paragraph occupies a paragraph even when its result is empty.
  Opening, saving and reopening each have a two-minute limit. A round trip opens
  the file three times and saves it twice. An empty main body can acquire one empty
  typing paragraph on an unedited save.
  - `the corpus edits deleted text and preserves an orphan field separator’s empty paragraph`
  - `the corpus counts a deleted tab or break as deleted, so a save that makes it live fails`
  - `the corpus distinguishes an empty typing paragraph from added body content`
  - `the corpus counts drawings with content and compares symbol-font text by glyph`
- A tracked format change (`w:pPrChange`, `w:rPrChange`, `w:tblPrChange`, `w:trPrChange`,
  `w:sectPrChange`) holds an older copy of its own parent element. A writer takes the outer
  element whole (`firstElement`, `rawPPrOf`) and edits it beside the older copy, never in it
  (2026-12-22).
  - `a text box paragraph keeps its tracked format change when its text is edited`
  - `a picture paragraph takes a new alignment beside its tracked one`
  - `a table written again keeps its tracked table and row changes`
  - `page setup is written into the section, not into its tracked older copy`
  - `a field whose result has a tracked format change is read whole`
  - `page setup and a new section break keep a tracked section change whole` (CLI)
- A margin edit replaces each page size and margin element once, including empty elements with separate closing tags.
  - `editing margins preserves paired page settings on reopen`
- Header and footer lines (2026-12-22). `hfPartParagraphs` numbers the part's paragraphs, also
  those in content controls, on the original XML; the reader gives each line its number
  (`HfParagraph.source`) and the save uses the same numbers. A line as read keeps its
  paragraph's bytes, whatever is in it. An edited one is its original XML with the edit in it
  (An edited paragraph); split, the first part is; deleted, a paragraph with the pictures the
  line does not show stays. Everything else in the part keeps its bytes:
  tables, content controls (one whose text changed, around the line or in it, loses its data
  binding, or Word would put the old text back) and paragraphs without a line. Text in a text box, floating or in line,
  is edited in the box. Typing beside a phonetic guide there keeps its reading.
  A new line below a final table stays below it. A heading split above it stays above.
- A watermark set, changed or removed goes into the headers of every section, as in Word (each
  section's own or the one it inherits, first-page and even ones too when they are in use), after
  the other header edits of the save; no line is touched, and text beside the old watermark in
  its paragraph stays. Reader and save find a section's part by one rule (`hfRefs`)
  (2026-12-22; every section since 2026-12-24, with upstream).
  - `sets, changes and removes it in every section's header, its lines untouched`
  - `a replaced or removed watermark leaves the text of its paragraph`
  - `joins an edit of the same part made in another section`
  - `a watermark stands in every section and leaves its header text as it is` (CLI)
- A line is locked (`canRewriteHfPara`) when its paragraph has a picture inside a simple or complex field or
  outside a run, or part of a field over several paragraphs; also a text box's lines when the
  box holds a picture. It keeps its bytes:
  `set_header_footer` refuses to change it and says why, and the strip's editor leaves it out,
  as a table row. A cached INCLUDEPICTURE drawing stays on its line and appears once in
  the editor, Print Preview, PDF and print, just as in the body. Typing on another line
  keeps the field and its picture.
  Acceptance in `packages/docx-engine/tests/hf-paragraphs.test.ts`, `hf-corpus.test.ts` and
  `hf-content-control.test.ts`:
  - `an edited line changes its own paragraph only, twice` (every Word file in the repository)
  - `left alone keeps its bytes when another line is edited, twice`
  - `keeps each picture at its place in the edited text`
  - `is edited beside a picture it shows, in one run with it and with an older copy of it`
  - `a picture in a content control keeps the control, in a line or around it`
  - `deleted, emptied or split, it keeps its picture once`
  - `a simple picture field keeps its instruction and picture once`
  - `a picture in a field shifts no line, and its own line keeps its bytes when edited`
  - `an INCLUDEPICTURE header draws once and keeps its field when another line changes` (`apps/docs/tests/hf-editor.test.ts`)
  - `INCLUDEPICTURE draws once in the body, header and footer of the print and PDF sheets` (`apps/docs/tests/svelte-pagination-preview.test.ts`)
  - `an emoji beside a picture stays valid and in place when its line is edited`
  - `header text beside the watermark of a gallery control is written once`
  - `text in an inline shape is edited in the shape`
  - `a line in a bound content control loses the binding when edited, not before`
  - `a bound control in a line loses the binding when its own text changes, not the text beside it`
  - `Enter inside a content control of a header writes its id once` (`apps/docs/tests/hf-editor.test.ts`)
  - `typing beside a phonetic guide in a header keeps its reading` (the same file)
  - `editing a header text box keeps the reading of a phonetic guide` (the same file)
  - `typing in a table-only header saves the new line below the table` (the same file)
  - `splitting a heading above a final table keeps both lines above it` (the same file)
  - `a page number added above a table that begins the header is saved above it` (the same file)
  - `a footer edit keeps the pictures and tables of a content control, once`
  - `set_header_footer keeps the text after a symbol and refuses a locked line` (docs-core)
  - `set_header_footer leaves a line whose text stays as it was` (docs-core)
- A save without edits rewrites no block. The editor hands back every block the way
  the parser read it: a run that is only a line or page break keeps its own (plain)
  formatting instead of joining the styled run before it, and a hyperlink whose
  target the editor will not open (a `javascript:` target) does not count as an edit.
  Once the user edits such a paragraph, the link saves with its original target, as
  every link from an opened file does (docs-document-runtime.md).
  - `a paragraph with a plain line break between styled runs is not regenerated by a save without edits`
  - `a paragraph with an unsafe hyperlink target is not regenerated by a save without edits`
  - `a paragraph whose line spacing rounds to 0 is not regenerated by a save without edits`
  - `a footnote reference inside a tracked deletion is not regenerated by a save without edits`
  - `a reference to a footnote the file lacks is not regenerated by a save without edits`
  - `a run holding text and a picture is not regenerated by a save without edits`
- A table row with fewer cells than the table's widest row ends early, as in Word:
  the missing end is grid space like `w:gridAfter` (no border, no cell to type in),
  not an added empty cell, so a save without edits keeps the table as it was.
  - `a table row that ends early is not regenerated by a save without edits`
- The text of inline custom XML (`w:customXml` inside a paragraph) is read as a smart tag's
  is: it shows in the editor and stays when its paragraph is edited; that paragraph then
  loses the wrapper. Acceptance (`apps/docs/tests/inline-kept.test.ts`, `inline custom XML`):
  - `its text reaches the editor and survives an edit of the paragraph`
  - `its text in a table cell survives an edit of the cell`
- A footnote or endnote reference with a custom mark (`w:customMarkFollows`) shows that mark, keeps it
  when its paragraph is edited, and takes no number. An index entry (`XE`) keeps its switches (bold,
  italic, a range, a "see" text) likewise. Acceptance (`apps/docs/tests/inline-kept.test.ts`):
  - `a custom footnote mark stays when its paragraph is edited, and takes no number`
  - `a custom footnote mark is deleted text inside a tracked deletion only`
  - `an index entry keeps its switches when its paragraph is edited`
- Word's own citation (`CITATION`) keeps the runs of its result and stays one field, two mail-merge
  rules side by side stay two, and a font given for the high ANSI range alone (`w:hAnsi`) stays.
  A content control inserted or deleted with Track Changes keeps that record when its text is
  edited. Acceptance (`apps/docs/tests/inline-kept.test.ts`):
  - `its paragraph is written as it was when nothing in it changed`
  - `stays one field when its paragraph is edited`
  - `two mail-merge rules side by side stay two when their paragraph is edited`
  - `a font for the high ANSI range alone stays when its paragraph is edited`
  - `keeps its markup when its first paragraph is edited`
- An inline content control (`w:sdt` inside a paragraph: a date picker, a plain or rich
  text control, a drop-down) stays around its text when the paragraph is edited. Its
  runs carry the control's `w:sdtPr` and `w:sdtEndPr` as written; saving wraps them in
  `<w:sdt>` again, inside a tracked change that holds all of it and around any hyperlink;
  a control only part of whose text is a tracked change is written once, around the
  change, as Word writes it. When the text
  it holds changed, `w:showingPlcHdr` goes, as in Word once the user types. A control
  with no content (no `w:sdtContent`, or an empty one) is kept at the end of its
  paragraph, or at the end of the control it was nested in. The bookmarks of a paragraph inside a block control (a table of contents)
  stay with it when it is rewritten, also one whose start Word put before the paragraph. The properties
  are never read from pasted HTML. Checkbox controls keep their own handling. A control
  nested in another (OpenDoPE repeats and conditions) is written inside it again, also
  when the outer one holds no text of its own. A content control around a paragraph keeps
  it when the paragraph is rebuilt: one nested in another (a repeating section's item)
  is part of the shell, and one in a table cell stays around the cell paragraph. In the body
  both halves of a paragraph split with Enter stay in its control, wherever
  in the paragraph Enter was pressed, as in Word (2026-12-25; round one paragraph too, 2026-12-26).
  A control that takes no second paragraph (plain text, a date, a list, a picture, a check box, or
  one bound to a value) round one paragraph is the exception:
  each half has its own, with one id and binding (docs-native-clipboard.md). A cell
  paragraph split with Enter keeps its control: each cell paragraph remembers the paragraph
  it was opened as, the first part goes back in its place, and the new parts follow it
  inside the control, but after one that takes no second paragraph when the paragraph was
  its last. Enter at the very start of a controlled cell
  paragraph leaves its text in the control and puts the new empty paragraph before it when
  the paragraph was the control's first (inside a repeating-section item, in the item), else
  in the control; the editor marks the paragraph Enter made there, so what is typed in it later
  stays before the control. Enter at the very start of a list item (in a cell or not) puts
  an empty item of the same list before it, as Word does, and the item keeps its place. With cell paragraphs removed or joined, the others go back in their places
  with their controls; a control left without a paragraph goes, and the removed
  paragraph's bookmarks follow their surviving words. Comment markers and drawings go to the paragraph it was joined to
  (the one before it, else the one after). A paragraph moved or copied into a cell is written
  between the cell's own, with the content control and binding it came in; of a control over
  several paragraphs only their text comes. A control that came in makes up for none that a row
  written again would lose: that save is still refused. In the editor a block control in a table cell
  shows as one in the body does: its paragraphs carry the control (`data-sdt`), and with the
  caret in it the control's box and name light up over all its paragraphs; with the caret in
  controls nested in one another (a cell control in a body control around the table), the
  innermost one lights up. Its name shows as written (`R&D`, not the XML's `R&amp;D`), and an
  unnamed one's label follows the UI language. A paragraph that Enter put outside the control, by the rules
  above, does not; one Enter put inside it does, so a reopen marks the same paragraphs
  (2026-12-09). The paragraphs of a control in a nested table's cell carry `data-sdt` too.
  The marks of a table are worked out again only when an edit touches that table, and the
  caret finds its control in one pass over them. Inline controls are told apart by keys
  counted per parse; an altChunk's controls count on from the host's, so a host paragraph
  joined with a chunk paragraph keeps both controls.
  - `a host inline control joined with an altChunk's keeps both controls`
  - `joining or removing cell paragraphs keeps the content controls of the others`
  - `a block content control in a table cell marks its paragraphs, not the ones Enter put outside it`
  - `a paragraph split inside a cell control, not at its end or start, stays in the control and keeps its mark`
  - `the caret in a cell control inside a body control lights up the cell control`
  - `a control in a nested table cell marks its paragraph`
  - `typing outside the tables does not work out the cell control marks again`
  - `Docs content controls in a cell: removing the paragraphs between them and Enter at a control’s start keep every control`
  - `Docs a control’s paragraphs in a cell join and go one by one, and the control keeps the rest`
  - `Docs content controls: an edit inside a control and Enter at the start of a controlled paragraph survive a save and a reopen`
  - `Enter anywhere in a body control over <two paragraphs, a control and a paragraph, a paragraph and a control> stays in it`
  - `Enter in a control of <a cell, the body> over one paragraph of <text, plain text> keeps what it can hold, and Reject All after a reopen the control`
  - `Enter in a plain text control inside another of a cell leaves only the inner one`
  - `Enter at the very start of a controlled cell paragraph keeps its text in the control`
  - `a paragraph with an inline content control is not regenerated by a save without edits`
  - `typing in an inline content control keeps the control`
  - `a content control partly deleted as a tracked change is written once around it`
  - `an inline content control with no content is kept`
  - `an empty control nested in another control stays inside it`
  - `Enter at the very start of a controlled list item in a cell keeps its text in the control`
  - `Enter at the start of a list item puts an empty item before it and keeps the item's anchor`
  - `typing in a table of contents heading keeps its bookmark`
  - `text typed on the line Enter made before a controlled cell paragraph stays before the control`
  - `typing beside an inline content control in a table cell keeps the table as written`
  - `a control nested in another control, with or without text of its own, is written inside it`
  - `a block control nested in another control keeps both around its paragraph`
  - `a rebuilt cell paragraph stays in the content control around it`
  - `a paragraph pasted into a cell after its text keeps the control beside it`
  - `paragraphs <first> to <last> of a control over several, moved into a cell, bring their text alone`
  - `a control that came into a row does not hide one the rebuilt row loses`
  - `a list of a styled cell paragraph is switched off, so that its style brings none back`
  - `Docs a bound paragraph cut and pasted into a table cell keeps its control and binding` (`own-copy-paste.test.ts`)
  - `Enter in a controlled cell paragraph keeps the control, and a repeating-section item takes the new paragraph`
  - `a nested block control and a nested inline control in a controlled cell survive a save`
  - `an unedited save, and one that bolds everything, of each corpus file with bindings keeps every content control, writes no store and drops no binding`
- A positional tab (`w:ptab`, a tab to the margin or the centre that ignores tab stops)
  reads as a tab and saves as the `w:ptab` it was, in an edited paragraph too.
  In a header or footer its alignment follows the tab as other tabs are edited or
  lines are joined, even when Word put it in a run with text. Both ordinary and
  positional tabs fill the gap with their leader (dot, hyphen, underscore or
  middle dot) in the strip, Print Preview, PDF and print.
  - `typing beside a positional tab keeps its dot leader in the header strip and file`
  - `ordinary and positional tab leaders fill the gaps on print and PDF sheets`
  - `a right positional tab stays at the margin when its header line joins the previous one`
  - `a positional tab in a header keeps the right margin after the tab before it is deleted`
  - `an edited paragraph keeps its positional tab`
- A table rewritten because its formatting changed keeps each cell paragraph's style
  (`w:pStyle`).
  - `bolding a word in a table cell keeps the cell paragraph's style`
- A body paragraph given another style, level or list keeps every other property it was opened
  with, as a cell paragraph does: its `w:pStyle`, `w:numPr` and `w:outlineLvl` are replaced in its
  own `w:pPr`, whose other children change only where the model says so. Before, the whole
  `w:pPr` was built from the model, which lost what the model does not hold: the mark's font and
  language, a hidden mark, theme and pattern shading, `w:before="0"` against the space the new
  style gives, the grid and hyphenation switches. Enter at the end of a heading still starts body
  text without the look of the heading's mark. Budget: 40 lines of code, decision 2026-12-31
  (`edited-paragraph.test.ts`).
  - `a paragraph given a style, a heading level or a list keeps every property the editor does not hold`
  - `a restyled paragraph keeps its side under a right-to-left style`
  - `Enter after a heading leaves the look of its mark behind`
  - `tabs and a drop cap taken off a restyled paragraph stay off`
  - `a paragraph with an empty w:pPr is restyled to well-formed XML`
  - `a restyled paragraph with a direction of its own keeps its side`
- A rewritten table keeps the column widths it was read with, to the twip: the editor
  holds widths in whole pixels (15 twips), so a column the user did not resize saves
  its original `w:gridCol`/`w:tcW` (4000, not 4005; pagination corpus 23 in Word).
  - `a rewritten table keeps column widths that do not fall on whole pixels`
- A row written again keeps, of each cell the file has, the shading, borders and width the edit
  left as they were: the model holds a pattern as its mixed colour, a theme colour as its value and
  a percentage as twips. A table wider than the paper is shown narrower; its columns, unless
  resized, are written as wide as the file has them, so that a new row is as wide as the others.
  Budget: 35 lines of code, decision 2026-12-31 (`edited-paragraph.test.ts`).
  - `a row given a height keeps its cells' pattern, theme colours and percentage widths`
  - `a row added to a table wider than the page is as wide as the others`
  - `Delete Cells, shift left, gives the moved cells the width of their new column`
- Character formatting changed in a cell (bold, a colour, typing in another style) patches
  only the paragraphs whose runs changed: the table, its other cells and what a cell
  holds besides text (drawings, text boxes) stay as written. Only a change to the table,
  its rows or cells, or a cell paragraph's own properties rewrites the table.
  - `bolding a word in a table cell keeps the rest of the table as written`
- Typing in a cell is never lost: a table inside a text box in the cell is not a nested
  table of the cell, and a cell the patch cannot write rewrites the table instead.
  - `typing in a table cell that holds a text box with a table is saved`
  - `an XML comment in an edited table stays where it was`
- A line break the user types (Shift+Enter) takes the formatting typing would take
  at that point, so it joins the bold run or the hyperlink around it instead of
  splitting it with a plain run.
  - `a line break typed in bold or linked text keeps that formatting`
- An edited paragraph keeps the drawings it holds. A text-less shape (a divider rule,
  a box, a chart) beside the text is a run the editor carries unseen; saving writes
  its original run XML back at its position.
  - `typing in a paragraph keeps the text-less shape it holds`
    A picture or shape inside a hyperlink or a tracked insertion or deletion keeps that
    wrapper: the picture node carries the link and revision marks (not the text
    formatting, which its own run properties hold), so a save without edits leaves the
    paragraph as it was and an edited one writes the wrapper back. A paragraph whose
    tracked move holds a drawing opens as a kept block and saves exactly as it was.
  - `a text-less shape inside a tracked insertion is kept with its wrapper`
  - `a text-less shape inside a hyperlink is kept with its wrapper`
  - `a text-less shape inside a tracked move stays inside the move`
- An edited paragraph keeps its tracked moves: `w:moveFrom` and `w:moveTo` (with
  their move range markers) save as moves, not as a deletion and an insertion.
  - `typing in a paragraph keeps its tracked moves as moves`
- Text Word does not show is not text a save loses. Without `xml:space="preserve"`
  Word (and LibreOffice) drop the leading and trailing white space of a `w:t`; the
  parser does the same, so an edited paragraph saves the text Word showed. The sweep
  reads `w:t` by the same rule.
  - `an edited paragraph saves the text Word shows of a w:t without xml:space`

Edits inside an existing tracked move keep one paired move range, with later
insertions and deletions nested inside it. Removing a hyperlink removes its saved
target even when the browser cannot navigate to that target. Explicit false
paragraph flags override Word defaults and inherited formatting on save.

Acceptance:

- `tracking a deletion inside moved text saves one paired move range`
- `tracking an insertion inside moved text saves one paired move range`
- `removing a refused hyperlink stays removed after saving and reopening`
- `turning off widow control survives saving and reopening`
- `clearing an explicit false paragraph flag survives saving and reopening`

## An edited paragraph

An edited paragraph of the body is its original XML with the edit in it. The run writer
writes the paragraph twice, as it was opened and as it is now, and only what differs between
those two is changed in the original (`packages/docx-engine/src/glad/paragraph-merge.ts`).
Nothing asks what kind of markup a thing is: what the writer does not write is the same in
both, so it is never an edit and stays where it was, with every run, `w:rsid`, proofing mark
and range beside it. The save plan hands over the paragraph as opened, made only for an edited
one; an unedited paragraph costs nothing.

- **Text that changes its look keeps its place.** Formatting, Accept, Reject and a tracked
  deletion change what is round a character, not the character: marks between the characters stay.
  In a table cell too, where the change holds no text: `a tracked index entry, accepted or rejected,
keeps nothing of the change` (`apps/docs/tests/edited-paragraph.test.ts`).
- **Deleted text goes, and what stood unseen inside it** (a proofing mark, an object the reader
  does not know). The ends of a range and the parts of a field begun in another paragraph stay,
  as their other end is elsewhere, and so does a picture the text does not show (a header's logo). A bookmark goes when the document no longer has it. A comment
  stays at the place of its text until it is deleted or its text stands in another paragraph.
- **New content** goes in place of the text it replaces, or beside the text it was typed at. Text
  joins a run of the same look that holds nothing but text, tabs and breaks, and letters of a
  field's code one that holds nothing but code. Everything else, and
  text beside anything else (a field's part, a picture, a note's mark, a reading over a word),
  stands in a run of its own, in what holds runs there. A tab or a break typed beside a tab that the
  file has as a character of its text stands beside that text, never in it, where Word refuses the
  file: `%s typed beside it stands beside the text, not in it`
  (`packages/docx-engine/tests/paragraph-merge.test.ts`).
- **A last check of every paragraph written:** text and the parts of a field stand in runs, no
  run in a run and no element in a text, fields begin and end as often as asked for, and the text and objects are the ones
  asked for. A merge that fails it is written as a whole.
- **A check box or list form field** without a separate, as Word writes it, is read as one whose
  result is empty, or the list's chosen entry, so its paragraph is merged as any other. That separate only pairs the two and is never
  written, nor what stood round it: `a tracked check box without a separate, accepted or rejected,
keeps nothing of the change` (`apps/docs/tests/edited-paragraph.test.ts`).
- **The paragraph's own properties** are written as before, and only when they changed.
- **When the original cannot be told piece by piece from the paragraph as opened** (an XML
  comment before its properties, `xml:space` on the part's root), or the edit cuts a
  control or a simple field in two, or deletes from a link the file has as a field, the paragraph
  is written as a whole, and what only the original has goes to its ends with its ids: ranges, its
  part of another paragraph's field, empty controls, objects the reader does not show.
- **In a table cell** (`packages/docx-engine/src/glad/cell.ts`) each paragraph is merged the same
  way, at its original's place and in the content control that holds it. A paragraph taken out
  or joined to another leaves what stands beside its text with the paragraph before it; a
  comment on it alone goes when its text does, as in the body. A row
  written again (a drop cap, a pasted paragraph, a changed table) is not merged.
- **A cell of a nested table** identifies each edited line by the elements holding its text.
  A join into an emptied block takes the incoming paragraph's place. Accept All and Reject All
  preserve these places. What changed of a text
  is typed in its original, and bookmarks, comments, pictures and the control round the paragraph
  stay; a field or control in the line becomes text. A symbol is the character the page shows, and
  stays until it is deleted; what is typed beside a letter in a symbol font takes its look without
  that font. A cell with a note mark, an equation or a phonetic guide takes no
  typing, as they would become text; a click says so.
  - `typing in a line with a symbol keeps it, also one with no plain character`
  - `a line with a letter in a symbol font keeps it, and what is typed is in no symbol font`
  - `a deleted symbol is gone`
  - `a cell with a note mark takes no typing in any line, and a click says so`, and with an equation
    or a phonetic guide
  - `typing beside a cell with a note mark keeps its note in the list of the page`
  - `a cleared cell keeps the control round its first line, also with an empty line after it`
  - `typing in a cell of a nested table keeps what stands beside the text` (`apps/docs/tests/nested-table-edit.test.ts`)
  - `text deleted in a cell of a nested table is gone, with its link and field`
  - `a table with cells merged the old way takes what is typed after and inside them` (`w:hMerge`, `cell-delete-save.test.ts`)
  - `the file of the only picture goes with it, and typing alone keeps it`: on the page too, after
    the text of its paragraph
  - `a copied nested table typed in is saved with the pictures its page shows`
  - `a retyped nested line keeps its own comment and control through Undo`
  - `a line joined into an emptied block keeps its comment in its own control`
  - `accept all keeps a retyped nested line in its commented paragraph`, and reject all
  - `the comment of a paragraph taken out of a nested cell goes, one joined to another stays`: it
    goes for edits without paragraph identities when the cell has fewer paragraphs, each text left is an original's and none has its words
  - `a picture deleted from a cell of a nested table is gone, also after typing`
  - `a picture deleted from a nested cell is gone from a row that is written again, the rest as read`
  - `Accept All leaves out a picture deleted from a nested cell` (`tracked-everywhere.test.ts`)
  - `accept all leaves the picture of a nested cell that was typed in on the page`, and reject all (same file)
  - `a picture deleted from a cell goes though the page shows the same one elsewhere`
  - `a picture dragged to a cell of this or another nested table stays in the file`, where it was:
    a picture goes only when the page shows no same one that is unsaved where it stands, and
    nothing counts as deleted before the drag is over
  - `a picture dragged beside another of the same image stays when that one is deleted`
  - `a picture dragged into another field of the page stays in the file`
  - `a picture deleted after a cancelled, undone or finished drag goes`
  - `a picture dragged on, or to a cell that is typed in then, stays in the file`
  - `two pictures dragged with the text round them stay in the file`
  - `whatever is deleted, moved and undone in nested cells, what the page shows is saved`
- **A header or footer line and a paragraph of a text box** are merged too. A page number keeps
  the result the file has. A box paragraph whose page number shows another number than the one
  written is written as a whole.
- **A paragraph shown by its fields** (a DOCPROPERTY, a line of a table of contents) hands back only
  its text (`packages/docx-engine/src/glad/field-text.ts`). The new text is compared with the one
  shown when it was opened: a letter that stays keeps its run, a typed one goes where the text it
  replaces was, and beside a field it stands outside the field, in a run of its own if need be.
  Another title or another number leaves the number in its field. A page number is compared number
  by number and goes whole into its field (2026-12-30). A number that a field shows is found first,
  and the text on each side of it is compared on its own (2026-12-31), as a letter or digit alike by
  chance says nothing: it stands in what both texts have at their start or end; else a number typed
  after the same words is the field's, or the old one when it is joined to that (`1.12`); else the same number, wherever it is; else the field is left
  empty, as Word's Update Field can fill it (ours passes over an empty one), and what was typed
  stands behind it. A caption with a new label,
  a new number and a new title at once is of the last kind: which number is the field's cannot be
  told from a year in the title. A line with new text keeps its place in a
  field over several paragraphs, as a table of contents is.
  A block content control round such a paragraph stays as it is (2026-12-26). One the editor made
  (a table of contents) takes the text the same way (2026-12-30).
  - `a caption typed on after Insert Caption is saved, its number in its field`
  - `a line of an inserted table of contents takes its new title`
  - `a caption typed anew, "%s" to "%s", keeps to the sides of its number`, and Update Field then
    writes one number (`apps/docs/tests/caption-numbers.test.ts`)
  - `another page number stays whole in its field`
  - `a contents field goes on after a line that takes another page number`
  - `a caption with more words after its number keeps its SEQ result and bookmark`
  - `<a caption alone, first, between, last, in two controls, a heading with a number> takes the new
text and the control stays whole`
- **A note or a comment** patches the text of its own `w:t`. Typing on a blank line adds a
  run there. Joining several lines keeps their fields and puts the text replacing each break
  between the corresponding runs.
- **Not merged:** the second half of a paragraph split by Enter is a new paragraph with the
  original's paragraph properties and the look of its mark; the first keeps the original. After
  Enter before a paragraph's text the one with the text keeps it. Joined paragraphs of the body
  keep the original of the first.

Tests: `packages/docx-engine/tests/paragraph-merge.test.ts`,
`apps/docs/tests/edited-paragraph.test.ts`, `apps/docs/tests/field-paragraph-text.test.ts`.

## Writer hygiene

What a save writes beside the edit itself, so that a `.docx` kept in version control
diffs and merges by what changed, and every reader shows it the same way (found by
the docx-in-git proof of concept, 2026-11-24). It holds for the Docs editor and for
`gladoffice docs apply` (the CLI and MCP `docs_apply`), which save through the same
engine.

- **Every list is defined.** A `w:numId` the body uses has its `w:num` and
  `w:abstractNum` in `word/numbering.xml`. A list of a kind the document does not have
  yet (`setList`, an `<ol>` or `<ul>` in `insertContent`, the ribbon) gets a new
  definition, and a document without a numbering part gets the part, its content type
  and its relationship. Acceptance (`packages/cli/tests/docx-writer-hygiene.test.ts`):
  - `setList on a document without a numbering part creates the part and defines the list`
  - `a numbered list in a document with only bullet lists gets its own definition`
  - `an inserted ordered or bullet list defines the numIds it writes`
- **Note ids follow the references.** LibreOffice pairs footnotes and endnotes with
  their references by the rank of their ids, not by the id itself, so a note inserted
  before older ones showed an older note's text there. A save that changes a notes
  part numbers its notes in the order of their references in the body (the first
  reference gets the lowest id), after the separator and continuation notes, which
  keep their ids. New notes start above every id in their part. A save repairs a
  separator collision by moving the ordinary note and its reference together.
  In parts without collisions, notes already in order keep their ids and their bytes.
  Comments are paired by id in Word and LibreOffice alike and keep theirs.
  - `new notes follow both separators`
  - `saving repairs a separator collision and its reference`
  - `a footnote inserted before older ones takes the first id and the older ones move up`
  - `a footnote added after the others keeps every existing reference`
  - engine (`packages/docx-engine/tests/notes.test.ts`): `notes are numbered in reference order on save`

- **Untouched parts keep their bytes.** A save rewrites only the parts whose content
  changed: adding a footnote leaves `word/endnotes.xml` as it was, and the reverse.
  - `inserting a footnote leaves the endnotes part byte-identical`
- **Untouched table rows keep their bytes.** A table rewritten because its rows
  changed (a row inserted, deleted or moved) writes the rows the edit did not touch
  exactly as they were read. A row knows the opened row it was read as (`rowSource`); its
  edited cells are patched in that row's XML. The patch names the paragraph attributes it
  writes (its style, list, alignment, spacing, indents, tabs, borders, shading, page flags and its
  tracked change); a row where any other one changed (one added to the schema later), or
  its structure, is generated: its properties from the model, but what a cell holds still from the
  cell's own bytes, patched, wherever the cell stands now (`cellPlace`,
  `packages/docs-core/src/editor/convert/cell-writer.ts`), so its text boxes, charts, bookmarks and
  controls stay. It holds for a column added or taken out, a cell split, a table split in two and a
  row the assistant wrote again. A merged cell knows every cell it is made of (`cellMerged`,
  `packages/docs-core/src/editor/merged-cells.ts`) and is written as their content one after the
  other, as if the file had them in one cell; the assistant's merge too. A nested
  table from elsewhere, with other rows or that stands elsewhere among the paragraphs now, is put
  between the cell's own paragraphs (`withTables`, `packages/docx-engine/src/glad/nested-tables.ts`).
  Only a cell that itself holds what no patch writes (text turned in a frame) is generated whole, and
  loses what the editor does not write. Where it would drop a content control, the save is refused. A
  control or custom XML element follows its rows or cells through shifts and merges
  (`controlsAround`, `packages/docx-engine/src/glad/rows.ts`). Only the merged cell can acquire
  a wrapper. Where wrappers would cross, one with other cells keeps the merged cell and
  the displaced wrapper goes if it has no cells left. A control holding only a nested table
  moves with it exactly once when a paragraph moves past it, even beside an empty control.
  - `a control follows its cell up a row`, `merging two controlled cells keeps both controls`
  - `cell wrappers keep their own cells through merges, splits and shifts` (`cell-random-save.test.ts`)
  - `a row of vertical continuations keeps its row control`, `a cell after a horizontal merge keeps its control`
  - `adding a column keeps custom XML around rows and cells`, `dragging a paragraph past a nested table keeps the control around the table alone`
  - `a paragraph dragged behind a nested table is saved there, with none before it`, and with one
  - `a drop cap and a new nested table leave all the cell holds` (`cell-rebuilt-save.test.ts`, as those below)
  - `saves with a row of only merged-down cells`
  - `has the control around the whole table once, after every session`
  - `takes a control without content for none of its rows`
  - `a cell that must be generated leaves the other cells of its row as read`
  - `a column added on the left keeps what the cells hold, and an edit beside it`, and on the right
  - `a column deleted, a cell filled and a row made higher keep what the other cells hold`
  - `a cell split in two keeps its content in the first`
  - `the rows a table is split into keep what their cells hold`
  - `two cells merged keep the words of both and what the first holds`
  - `cells merged keep all they hold: text boxes, charts, bookmarks, controls, nested tables`, also
    when merged again, typed in and undone
  - `an empty cell merged into another, or the other way round, keeps its chart`: with the text
    beside it, without a line of its own
  - `a text box deleted from a merged cell is the one that goes`
  - `the assistant merges cells with all they hold`
  - `a paragraph dropped into another cell takes nothing of that cell, and a merge after it`
  - `the controls around rows and around cells stay when the table is written again`: with a row or
    a column added or deleted, and the table split
  - `a cleared cell keeps what the page does not show, and nothing that was on it`
  - `a picture put into a cell keeps what that cell and the others hold`
  - `a picture put into a table in a control keeps the control`: the control around the table, also with a row added
  - `typing beside a nested table keeps it and the text boxes of the cell`
  - `a tab or a line break deleted beside a nested table is saved` (`edited-paragraph.test.ts`)
  - `an empty cell made of another one does not bring back what was deleted with that`: a place
    belongs to one cell; one made empty by a split or a shift has none
  - `Delete Cells, shift up, moves the text boxes with their text`: a row is patched in place only
    while its cells are those it was opened with
  - `a picture deleted after a chart is the one that goes, in a row kept or written again`: drawings
    are told apart by what they show and their number, not by their order
  - `random table <seed>` (`cell-random-save.test.ts`): random tables under random table commands
  - a bookmark end between the rows or cells of a table written again stays by the same row: `a
bookmark that ends between rows keeps its place or goes whole`, and starts, and after a cell
  - `Enter and a deleted paragraph beside a nested table keep the order`
  - `a paragraph put between a nested table and the text after it stays there`: such a cell is generated
    A nested table in a generated row is still written from the bytes at its `place`, with the cells
    typed in patched there, also when it was moved; two that changed places take their bytes along.
    Only a new or copied one is generated, with the marks of its tracked rows.
  - `two alike that changed places take their own bytes along`
  - `a row rebuilt for text beside a nested table keeps its tracked rows and every other byte of it`
  - `of every paragraph attribute only the ones written in place leave a row in place`
  - `a style, a list and other settings of a cell keep its row`
  - `a style set on the second half of an Enter in a cell is saved`
  - `a list in a cell changes its level and is taken off`
  - `a column added by the assistant keeps the controls, and refuses where one would go`
  - `an empty cell that turns with its first letter leaves the control beside it`
  - `a line break replaced by Enter in a cell is saved as two paragraphs`
  - `a row moved into a vertical merge keeps every cell`
  - `insertTableRow leaves the existing rows as written`
  - `a paragraph setting changed in a cell changes that setting only`
  - `a paragraph turned right to left in a cell keeps the row`
  - `left and right in a paragraph its style turns right to left`: `in the body keeps its side in the file`,
    `in a table cell keeps its side in the file`, `a body paragraph given the style takes its direction`,
    `a cell paragraph given or taken the style keeps the side set with it`, or `it had`, also in a row
    written again; `a cell paragraph with a direction of its own keeps its side when given the style`
    (`edited-paragraph.test.ts`)
  - `a row written again has the upper cell's format change in the upper cell only`
  - `a row added to a table leaves a row with a picture, a text box and a chart as written` (`apps/docs/tests/cell-delete-save.test.ts`)
- **What is deleted from a table cell is gone from the file** (2026-12-25): a nested table, by
  itself or beside others, a floating picture, a horizontal rule and a text box, a nested table
  with the content control that held nothing else. The rest of the cell and its row keep their
  bytes, and a cell always keeps one paragraph, as Word asks. `setTableCell` replaces text alone
  and keeps all of these. What the editor does not show in a cell (a chart, ink, an embedded
  object) stays when something beside it is deleted. Tables in headers, footers, notes, comments
  and text boxes are display-only. Deleting a paragraph's boxes removes its grouped and VML
  text boxes too, including fallback copies and VML WordArt. They stay gone on reopening. A table inside a text box goes only
  with that box.
  The end of a bookmark, comment or permission that stands in a deleted nested table stays where the
  other end does.
  Acceptance (`apps/docs/tests/cell-delete-save.test.ts`):
  - `a deleted nested table is gone from the file, the rest of its cell as read`
  - `of several nested tables the deleted one goes, and an edit in one that stays lands in it`
  - `after Accept All took one away, typing and deleting act on the tables that are left`
  - `a nested table replaced by text over a selection leaves the text alone`
  - `a deleted floating picture is gone from its cell, its file with it`
  - `a deleted text box is gone from its cell, also of two paragraphs that read the same`
  - `a deleted text box takes nothing with it that the editor does not show`
  - `deleting the boxes of a cell removes grouped and VML text, including fallback copies` (`cell-boxes-save.test.ts`)
  - `deleting a VML box beside a box containing a table keeps the table with its box` (`cell-boxes-save.test.ts`)
  - `deleting VML WordArt removes its text from the cell` (`cell-boxes-save.test.ts`)
  - `a text box deleted beside a nested table is gone, and the table stays`
  - `of two floating pictures in one paragraph, shown as boxes, both go`
  - `two deleted text boxes in one choice take it along, and nothing after it`
  - `a deleted horizontal rule is gone from its cell`
  - `a nested table deleted beside one without rows, which is not shown, is gone`
  - `a bookmark that starts or ends in a deleted nested table keeps both its ends`
- **Bookmarks stay paired.** A bookmark over part of a paragraph or several paragraphs
  travels with the text of its first and last paragraphs, including in cells and editable
  header and footer lines. REF reads the whole range. Save keeps its original id and
  writes one pair around the surviving text. A point, a whole or empty paragraph and
  positions inside fields, controls or links keep their paragraph anchors. Note marks,
  plain-text notes and Paste link sources keep their own handling. Markers between cell
  paragraphs stay with the next paragraph, trailing ends with the last.
  Insert › Bookmark encloses selected words, even across paragraphs. A caret or a whole
  paragraph uses the paragraph anchor. If either end lies outside paragraph text,
  the dialog asks for a cursor in a paragraph. Typing over a whole bookmarked paragraph keeps
  its names, as does leaving it empty. Replacing a bookmarked part removes its name.
  With Track Changes on, a bookmark stays on the text it had, never on what is typed or split in;
  Reject All gives it back as it was.
  Acceptance (`apps/docs/tests/bookmark-ranges.test.ts`):
  - `a heading typed anew keeps its hidden bookmark`
  - `a bookmark set on selected words is saved round them`
  - `with a table selected, Add Bookmark asks for a cursor in a paragraph`
  - `typing over a bookmarked word removes the bookmark with the word`
  - `insertBookmark with text bookmarks those words`
  - `bold on a line keeps the bookmarks inside it at their words`
  - `typing in, before and after a bookmark over a part of a line keeps its ends`
  - `typing in the first, a middle and the last paragraph of a bookmark over three paragraphs changes nothing else of the file`
  - `a join of the last two paragraphs of a bookmark keeps its end at its word`
  - `Reject All and Undo give a bookmark over a part of a line its ends back`
  - `REF to a part of a line shows that part, and Go To leads there`
  - `a cut word takes its bookmark along, a copy leaves it`
  - `an unedited document with overlapping and nested bookmarks saves byte-identical`
  - `in a table cell, a header and a footnote a bookmark over a word stays at the word when the line is made bold`
  - `in a table cell a bookmark at a point or inside a field stays there when the cell is made bold`

  Paragraph anchors (`apps/docs/tests/bookmark-roundtrip.test.ts`):
  - `typing into a paragraph keeps the bookmark around its text`
  - `typing into the first paragraph of a bookmark over two paragraphs leaves it paired`
  - `typing into the last paragraph of a bookmark over two paragraphs leaves it paired`
  - `typing into a table cell keeps a bookmark that starts between its paragraphs`
  - `typing into a table cell keeps a bookmark that ends after its paragraph`
  - `typing into a table cell keeps the bookmarks in its row`
  - `a bookmark removed from a paragraph is not written back`
  - `a bookmark added to a table cell is saved, the others as they were`
  - `a bookmark taken from a table cell is not written back`
  - `a row written again keeps its bookmarks, with ids of their own`
  - `Enter in a bookmarked cell paragraph keeps one bookmark, with its text`
  - with Track Changes on: `Enter before a bookmarked
paragraph keeps the bookmark in the saved file` (`apps/docs/tests/tracked-rest.test.ts`)
  - `a reply to a comment over two paragraphs of a cell gets its own range`

- **What stands around an atom stays.** An equation, picture, note reference, index entry,
  phonetic guide or line break in a paragraph keeps the tracked change (a move too), comment,
  content control and link around it, in an unedited paragraph and an edited one. Accept,
  Reject and the comment commands act on it as on text. When a tracked note reference goes,
  the notes left of its kind are numbered again in the same undo step. An equation alone in its
  paragraph inside one `w:ins` or `w:del` is a tracked block, though its paragraph mark is not
  tracked; an unedited one keeps its bytes. A paragraph of equations alone where only some are
  tracked, or one replaces another (`w:del` and `w:ins` side by side), is a text paragraph with
  an atom for each equation, so each change is accepted or rejected alone. A deletion of
  atoms has a balloon like one of text: an equation and a phonetic guide by their text, a line
  break as `↵`, the others by name (`[Image]`); so has a tracked deleted block that is an
  equation, a picture or a text paragraph (its text and `¶`). Acceptance:
  - `apps/docs/tests/atom-wrappers.test.ts`:
    `takes its number with it: the notes left are numbered again, in the same undo step`,
    `an equation alone in its paragraph is accepted and rejected as a block`,
    `an equation replaced by another in a paragraph of their own is two changes`
  - `apps/docs/tests/pagination-preview-revision-spots.test.ts`: `a deletion that holds only an
atom has a balloon`, `a deleted equation or picture block has a balloon`,
    `a deleted text paragraph has a balloon`
  - `apps/docs/tests/atom-wrappers.test.ts`, for each atom: `del stays`, `ins stays`,
    `moved stays`, `comment stays`, `content control stays`, `link stays`,
    `a comment on it is found, answered, extended and deleted`, `Accept and Reject act on it`
  - `packages/cli/tests/docx-atom-wrappers.test.ts`: `a tracked change and a content control stay, and acceptChanges and rejectChanges act on the equation`
- `a surviving section keeps each inherited header and footer after a break goes or moves`.
  Only references that would resolve differently become explicit, including in the body section.
- `deleting empty field boundaries keeps the field around its surviving results`.
  Deleting the entire span removes the field.
- **Section breaks stay.** Word keeps a section's end (`w:sectPr`) in the mark of its last
  paragraph. When that paragraph holds text, the break stays whatever becomes of the paragraph
  but its deletion as a whole: changed properties (a style, a bullet, a list level) keep the
  break, with a page setup changed in the same session; Enter or a paste of paragraphs
  leaves it with the end of the text; joined to the paragraph before, the joined paragraph ends
  the section. A paragraph whose text is all struck is still opened as text, and Accept leaves it
  empty rather than taking the section with it.
  (`apps/docs/tests/section-break-edits.test.ts`, `section-layout-edited-block-save.test.ts`)
  - `stays when the paragraph becomes a heading, a list item or plain text again`
  - `stays when several paragraphs are bulleted, and when an item loses its number`
  - `stays behind paragraphs pasted at the start of its paragraph or inside it`
  - `stays when all its text is struck: Accept All leaves it, and the reopened text can be rejected`
  - `goes with the last half of a split`
  - `stays when the paragraph is joined to the one before`
  - `is back in its own paragraph when the join is undone`
  - `goes with the whole paragraph when that is deleted`
  - `outlives Reject All of what was tracked around it`
  - `reaches a paragraph restyled in the same session`
- **Bookmarks and comment ends stay in a join.** Joining or splitting a paragraph puts
  its names on the text they enclosed, including in a cell and with Track Changes.
  An empty paragraph passes its names to the joined paragraph. Comment ends keep
  their paragraph anchors. In plain-text notes a lost end closes at its start.
  Acceptance (`apps/docs/tests/bookmark-join.test.ts`):
  - `after a join and Enter each half has its own bookmark again, and a REF to the second shows the second`
  - `Enter inside a bookmarked paragraph leaves one bookmark over both halves, in the file too, and Go To lists it once`
  - `Backspace at the start of the next line gives the bookmark back as it was`
  - `a tracked join and a tracked split: Accept All and Reject All keep each bookmark once, on its words`
  - `with Track Changes on, words typed over a paragraph break leave each bookmark its own words`
  - `Undo and Redo of joins, splits, cuts and pastes keep each bookmark on its words`
  - `joining header lines keeps a bookmark around both words`
  - `joining footnote paragraphs closes a bookmark at its surviving start`
  - `keep each bookmark exactly once in any order of joins, splits, Undo and Redo`
  - `the second half of a split paragraph joined to the end of a section writes them once`
  - `in a table cell each keep their bookmark at its text, also after Enter`
  - `in a table cell keep the bookmarks where the cell writer puts them, in any order of joins, splits, Undo and Redo`
  - `keep the bookmarks of both, by Backspace, Delete or a deleted selection`
  - `leave a bookmark with the part of its text that a drag takes elsewhere`
- **Fields and comment ranges stay** (owner decision, 2026-12-08; the round trip found them
  lost, so the field guard refused the save). A field in a table cell or text box that the
  editor does not model (MERGEFIELD, SEQ, a formula, IF with the fields nested in its code,
  form fields) is read as one field run: its result in the first result run's format, its
  code (begin through separate) kept as read and written back, as a citation's is; a result
  formatted in part is still one field, and Edit Field drops the code as read. Any field whose
  result runs on past its paragraph (a form field around a whole table) is read the same way
  without its end, and a rewrite writes its code and this paragraph's result, leaving the end
  where it is; a
  paragraph holding part of the code of a field begun in an earlier paragraph keeps that
  part at its start. A `w:fldSimple` (but REF and XE) is written
  back as a `w:fldSimple` with its other attributes (`w:fldLock`). A rewritten paragraph or
  cell paragraph also keeps, with their ids, the comment markers of comments no run holds (a
  range over paragraphs or cells, a range around no text), its bookmarks, its empty content
  controls and its part of a field begun in an earlier paragraph: starts after its properties,
  ends at its end. What to put back is found by comparing the original paragraph with the one
  written, never by a list of what the reader leaves out (decision, 2026-12-24: such a list
  took a field the reader had begun to keep for lost, and each save wrote it once more). A field
  without a result is none of these: the reader keeps each one in its place (Fields without a
  result). Comment
  markers between a cell's paragraphs are kept as bookmark markers are. A comment has one
  start (its first), end and reference (its last) in the saved body, so Enter inside its text
  writes it once, and a range left without its start or end is not written. A block moved under
  Track Changes (a table, a paragraph; by keys, a drag or an op) stands in the document twice, struck
  and inserted, and so do its comments. The session goes on with the one comment; the save gives
  every further place a copy of it with its replies, under ids of their own, as a cut and paste under
  Track Changes does and as Word does (`separateMovedComments`), so that Accept and Reject of the
  reopened file each leave a whole comment. A block that holds one end only leaves the range with
  the struck one. A comment the user deleted loses its markers at save
  (`removeDeletedCommentMarkers`). A link the file wrote as a HYPERLINK field is written back
  with its original instruction while its target and tooltip stay the same. Quoted addresses
  and `\l "bookmark"` (with optional `\o "tip"`) become editable links. Other switches
  keep the field protected. A changed link may use the element form. A comment the file anchors by
  its reference alone (no range markers anywhere, as LibreOffice writes) is written back
  with its reference alone, never given a range. Limits: a comment range kept
  this way covers the whole paragraph; a field's result runs
  after the first take its format; a comment the user keeps after deleting all its text stays
  at that paragraph; a table row written again whole (a paragraph format changed in a cell), a
  nested table and a text box paragraph keep neither (the guard refuses where a field goes);
  Enter inside a kept field's result writes the field in both paragraphs; a run holding several
  comment references loses them; a simple field split by formatting or a revision
  is written as a complex field. Tracked changes on a HYPERLINK field's parts, or on a
  comment-reference run alone, keep their own dates and authors in an edited paragraph
  (`apps/docs/tests/field-part-revisions.test.ts`:
  `$edit keeps the changes on the parts of $part apart`).
  Acceptance (`apps/docs/tests/field-comment-roundtrip.test.ts`):
  - `typing into a table cell keeps a formula field`
  - `typing into a table cell keeps an IF field and the field nested in it`
  - `typing into a table cell keeps a mail-merge field without a result`
  - `typing into a table cell keeps a simple field the editor does not model`
  - `typing into a table cell keeps a form field whose result runs on past the table`
  - `typing into a table cell keeps the part of a field's code the cell holds`
  - `typing into a paragraph keeps a simple field as a simple field`
  - `a bookmark field links its formatted text and keeps its instruction after typing nearby`
  - `typing into a paragraph keeps a HYPERLINK field as a field`
  - `typing into a paragraph keeps a reference-only comment without a range`
  - `typing into a commented paragraph keeps the comment around its text`
  - `apps/docs/tests/moved-comments.test.ts`: `<a table with a comment in a cell, …>, moved <down, up> by
the <Here, Plain> block, keeps it when reopened` (Accept All, Reject All and Undo),
    `a moved comment takes its replies along, each under an id of its own`,
    `moved by one and then by another, every place has a whole comment`,
    `a moved <table, paragraph> with one half settled (…) saves no range over both`,
    `a table that holds one end of a comment leaves the range with the struck one`,
    `a comment over text partly struck stays one`,
    `a moved paragraph typed in once its <ins, del> half is settled (…) saves no range over both`,
    `a reply without a mark in the text goes along with its moved comment`,
    `a commented paragraph split in two like halves, the first deleted, keeps one comment`: parts
    that stand together are one paragraph split, a moved block stands past another
  - `typing into the first paragraph of a comment over two paragraphs leaves it paired`
  - `typing into the last paragraph of a comment over two paragraphs leaves it paired`
  - `typing into a paragraph keeps a comment whose range holds no text`
  - `typing into a table cell keeps a comment that starts in it and ends in another cell`
  - `Enter in a commented paragraph writes the comment once`
  - `Enter inside commented text writes the comment once`
  - `replacing the text before a comment kept by its markers does not bring the text back`
  - `a formula result formatted in part writes one field`
  - `an edited instruction drops the code as read`
  - `a locked simple field keeps its lock`
  - `typing into a table cell keeps a dropdown form field`
  - `an index entry deleted from a paragraph is not written back`
  - `a reference Word wrote on its own line is kept`
  - `joining the paragraphs of a comment over two paragraphs keeps the comment`
  - `deleting the last paragraph of a comment over several keeps the comment`: the range then
    ends with the last paragraph left of it; without its first paragraph its reference stays
    at its last (docs-review-ui.md)
  - `deleting all but the first paragraph of a comment keeps the comment and its reply there`
  - `deleting every paragraph of a comment writes no marker of it`
  - `a reply to a comment over several paragraphs gets the same range`
  - `a simple field result formatted in part writes one field`
  - `a simple field nested in an IF stays in its code`
  - `a field without a result after a finished tracked move is kept`
  - `a field whose result is an empty text is kept`
  - `a simple field split by a tracked deletion is written as one complex field`
  - `text in the run of a field without a result is not written back`
  - `a field whose result holds a tracked change keeps both around the change`
  - `a form field in a header is read as its text, and the text after it stays`
  - `a field without a result after a self-closing simple field is kept`
  - `a range end written with a closing tag keeps its start`
- **Document properties.** A save that changes nothing returns the file's own bytes,
  so `docProps/core.xml` stays as it was. A save that changes the document updates
  `dcterms:modified` to the save time and adds one to `cp:revision`, as Word does;
  `dcterms:created` and the other properties stay. (A merge of two edits can conflict
  in these two lines; the version-control layer treats them as volatile, the file
  keeps Word's meaning.)
  - `a batch that changes nothing writes the original bytes, docProps/core.xml included`
  - `a real edit updates dcterms:modified and cp:revision`
- **New pictures are named by their bytes.** A picture added by a save is stored as
  `word/media/image-<first 12 hex digits of its SHA-256>.<ext>`; the same bytes are
  stored once. Its `wp:docPr` id is derived from the same hash (a number from 10000
  to 2^31-1, the next free one when taken by any drawing in the document's parts), so
  two edits that add different pictures do not take the same name or id. Media and
  ids already in the file keep theirs; the ink layer keeps its own names.
  - `a new picture is stored under a name made from its bytes, and the same bytes once`
  - `two separate edits that add different pictures take different names and docPr ids`

## What was deleted is gone

What the edit took away is not in the saved file, in no part of it: the last step of a save
(`packages/docx-engine/src/glad/unreachable.ts`) takes out what this save made unreachable, and
nothing else. It compares the package as opened with the package as written:

- **Notes and comments** whose last reference or range mark went from the body, headers, footers
  and notes, with a comment's replies and its entries in `commentsExtended`, `commentsIds` and
  `commentsExtensible`. An anchor inside a tracked deletion remains an anchor after reopening.
  Accepting the deletion removes the comment with its text and rejecting it restores both
  (`a comment follows its deleted text on Accept All and Reject All after reopening`).
  This includes nested tables on Accept All and Reject All
  (`a deleted nested row takes its notes and comment with it`, `apps/docs/tests/tracked-everywhere.test.ts`).
  A comment deleted by itself takes its entries too.
- **Tasks** (`documenttasks`) of such a comment; the part goes with its last task. The others keep
  their bytes.
- **Relationships** their part names no more, in every part and not only the body: pictures, links,
  charts, 3D models, embedded files, form controls, ink, inserted HTML (`w:altChunk`), headers,
  footers and printer settings. Styles, theme and the like stay, also where a file gives them the
  id of a picture that went.
- **Parts** nothing leads to any more, such as a header's picture or a chart's workbook. The data
  store (`customXml`) stays, as in Word.
- **People** (`people.xml`) whose last comment, tracked change, @mention or task went. A mention is
  known by the person's name after an `@` or by a `mailto:` link to the address of the account
  (`the people its comment only mentions or gives a task, unless another place names them`).
  A mention or link deleted from the words of a comment takes its address with it
  (`a mention deleted from the words of a comment`).
- **Names of a chart** whose data were edited: its workbook loses the shared strings no cell of any
  sheet shows (rich and phonetic text too, and what an older version left; the others keep their
  indexes). The chart's references choose the sheet and cells to edit. A date label edited in the
  displayed month/day/year format stays an Excel serial in the chart and its workbook. The table over those cells
  takes the new names wherever it starts. A repeated heading gets a number on the later column,
  both in the sheet and in the table. Filters, worksheet formulas and the table's calculated
  column and totals row formulas follow their original columns. Editing a shared formula saves
  the new value alongside ordinary edits and keeps the formulas in the other cells.
  Acceptance
  (`packages/docx-engine/tests/glad/chart-old-names.test.ts`): `an edited chart date stays numeric in the cache and workbook`,
  `old names leave the shared strings;
what another sheet shows keeps its index`, `the table over the data takes the new names, each once`,
  `a chart edit follows its sheet and leaves other cells alone`, `an offset table and its filter follow the chart edit`,
  `a formula on another sheet follows a renamed chart column`,
  `a chart rename numbers the next matching heading and keeps the columns distinct in formulas`,
  `calculated column and totals row formulas follow a renamed chart column`,
  `a chart edit saves ordinary and shared formula values together`.

What was unreachable when the file was opened stays, and so does what it leads to. Only the bytes
written change, never the open document, so Undo after a save brings a comment or note back with
its paragraph, and the next save has it again. A comment or note the caller lists without an anchor
in the text is not written. Acceptance (`packages/docx-engine/tests/glad/unreachable.test.ts`):
`a deleted paragraph takes with it`, `what stays`, `the open document is not changed: the next save with
the paragraph has its comment again`; through the editor and the CLI's save
(`packages/cli/tests/docx-deleted-content.test.ts`): `a comment follows its paragraph through save and undo`.

## Fields without a result

Word may keep a field with no result: a MERGEFIELD of a letter that was never merged, a REF
never updated, a NEXT (decision, 2026-12-24). The page shows a label for it: `«Name»` for a
merge field, the bookmark's name for a REF, nothing for any other. The label is never text.

- **In the engine** such a field is a run with the text `''`, its instruction (`instrField`) and
  the field as read (`fldXml`). A SET or ASK that Word has run shows nothing either: the same run,
  with the text of its bookmark (`fldBookmarkText`) and its format (`fldFormat`).
- **In the document** it is one node (`docXeMark`, the node of an index entry), so nothing can be
  typed into it, two equal ones side by side are two, and a reader of text sees nothing: word
  count, Markdown, HTML, the outline, the text of the CLI and the assistant. The label is an
  attribute drawn by CSS, on the page and in print. The HTML export leaves it out.
- **In the file** it is written as read. `docs read --fields` lists it with an empty result.
- **Update Field, Edit Field and `updateField`** put the result in its place, as text under the
  field's mark.
- **A field's id** says what belongs together, not its code: two equal fields of a file with a
  result side by side stay two.
- **A copy into another document** brings the field by a token (docs-native-clipboard.md).
- **Its format.** A result put in takes the format of the field's code (its first run), as in Word,
  and what was since given to the whole paragraph (`fldFormat`, 2026-12-31). A `w:fldSimple`
  without a result has no run: the text beside it gives the format.
  The code in the file takes that format too, for the results Word puts in itself (2026-12-31): each
  of its runs that looked like the first one. With Track Changes it is recorded there, and accepted
  or rejected with the text around it.
- **Limits.** A `w:fldSimple` without a result has no run to take a format. A header draws no label.

Tests: `apps/docs/tests/empty-fields.test.ts` (each edit with and without Track Changes, and random
series of edits), `own-copy-paste.test.ts` (`Docs copy and paste twice of a
field without a result makes three, and Undo two again`), `packages/cli/tests/docx-field-guard.test.ts` (`a field without a
result is in the field list, not in the text`), `packages/docx-engine/tests/merge-field.test.ts`.

## Undo and the file

What is saved follows from the document as it stands: after Undo the file is, part by part, the
one from before the edit, also when a save lay between, and after Redo the one from after it.
Nothing of what was undone is in it. For that, what lies outside the body changes only in a step
of the history: with the edit it belongs to, or as one of its own. The one exception is a built-in
style's definition, which stays after Undo, as in Word (docs-built-in-styles.md). Acceptance
(`apps/docs/tests/undo-save.test.ts`):

- `Undo before a save` and `Undo after a save`, each `of <edit>`: a comment, a reply, a footnote,
  an endnote, a header's text, a text box, a tracked insertion, a content control, a bookmark, a
  picture, the assistant's comment and footnote, deleted comments, notes and paragraphs, lists
- `Undo skips no step of the lists, whatever list was made between`
- `a value set on the first item of a list defined just before is saved with its list`
- `the file is always the one of that place in the history, whatever was edited, undone, redone and
saved`: random walks against the files saved at each step

## Every field written once

The Alpha Word save checks the writer's output (owner decision, 2026-12-07: the
checker-only field guard; simplified after review round 3); since 2026-12-08 the writer also
keeps the fields a rewritten paragraph or cell holds (Writer hygiene, Fields and comment ranges
stay). After the writer, in the app, the CLI (`packages/cli/src/formats/docx.ts`) and the
corpus round trip, one read-only check (`packages/docs-core/src/editor/convert/field-check.ts`)
asks one question: does the written file have the fields the document holds (decision,
2026-12-24)? What the person deleted, the document no longer holds, so a deliberate act never
blocks a save; a field dropped behind the person's back does.

- **What is compared.** The app and the CLI hand over the codes the document holds at the save
  (`heldFields`), including fields in text boxes anchored in cells. A field with a result counts
  once for its id. A field kept as read counts with the fields in its code.
  A code of the file's, written fewer times in its part than the document holds it there,
  refuses. No list of field kinds, and no block, row or note mapping. A code is its instruction
  (white space collapsed outside quotes) and its lock; a merge field inside a rule's code is left
  out where the editor holds it as «Name»; a check box typed over is gone. In the app the check
  runs in the save worker, which is not sent the document's text: the page sends the codes with
  every save (`apps/docs/tests/docx-build-off-thread.test.ts`: `a copied field saves`,
  `a field the writer loses refuses`; `e2e/web/offline.spec.ts`: `a first offline DOCX save finds
the save worker's own lazy chunks in the offline copy`, `a .docx with a copied field saves for the
first time offline`).
- **Where the editor holds a field as its text alone** (a header or footer, but for page numbers,
  running heads, DATE and TIME; a comment; an edited note), a field is lost when its code went and
  its result has newly come to stand outside a field. In a header or footer that still has text, a
  field without a result counts as lost when its code went.
- **A page number of a header or footer** is lost when its part had a PAGE field and is written without
  any, unless an edit of that kind (header or footer) holds no page number or settles tracked changes
  there. Its digit is never compared, as the same digit in other text refused good saves (decision,
  2026-12-26). One of several numbers lost in a part, and one lost beside an edited strip of the same
  kind without a number, go unseen.
- **Links.** A HYPERLINK field the reader folds into a link counts as its target; in the
  written part a `w:hyperlink` to the same target (`w:anchor="x"` for `"#x"`) counts for it,
  so a link field written as a link saves, and one written as plain text refuses.
- **A field more never refuses** (decision, 2026-12-24): a save refused after an ordinary edit is
  worse than a field written twice.

Where a field begins and ends (`packages/docx-engine/src/glad/run-markup.ts`; decision,
2026-12-24):

- **Its runs touch.** A field is a row of runs side by side with one id and one code. Text without
  the field's mark never comes into it, whatever the ids say: Word's next update would replace
  those words. Typing inside a result carries the mark and stays inside; text, a link's text or an
  equation pasted into a result does not, and two fields are written around it. A reference
  manager's field over several paragraphs (`zotero-fields.ts`) also holds the breaks between its
  pieces, with what is typed at them; a paragraph of other text between them parts it in two.
- **One field has one id.** A pasted copy, a cut piece and what a drag drops get an id of their
  own (`own-copy.ts`, `drag-copy.ts`), so two equal fields side by side stay two.
- **Begin and end stand together.** A revision, a control, a link or a comment around a part of the
  field stands wholly inside it, so accepting a deletion never leaves half a field. The reader
  keeps the revision of each run of such a result.
- **A field that ends in a later paragraph** keeps its code as read on its first run and no end
  there; the end is a mark of its own where the file has it (`linkEnd`), and Enter behind the
  field's last word goes behind it. Where the code itself runs on into the next paragraph of a
  cell, a note or a text box, its part here is one marker written as read (`asRead`); such a
  paragraph of the body or of a header is not editable.
- **Text typed behind a field is outside it**, and so is the line after Enter there: no mark of a
  field is inclusive.
- **Fast path.** A part whose text holds none of `fldChar`, `fldSimple` or `instrText` is not
  read further; a file with none of them is not compared at all, bytes written as read are
  not unpacked, and a part written byte for byte as read is passed over.

Known limits (accepted, 2026-12-07):

- A field lost in one place and the same field written twice elsewhere in the same part
  passes.
- A field of the body the reader does not hand to the document is not missed by the check. None is
  known: a letter typed into every paragraph of 404 real files, saved three times, loses none.
- A header or footer part made for a section (unlinking) is not compared with the part it
  was copied from; the original part is compared as any other.
- A page number's format switch (`PAGE \* ROMAN`) in a header or footer is not compared.
- A field pasted twice, side by side, from another document is written as one.
- A link, an equation or other text with marks of its own pasted into a field's result leaves a field on each
  side of it, so Word's next update shows the result twice: the text between two parts of a field
  stays outside it, as it must where a part was moved away.
- A field whose only result is a note mark shows no mark on the page; the file keeps it.
- An entry dragged, or cut and pasted, to another place within a bibliography parts the
  bibliography into several fields, as the entry has an id of its own from then on.
- A tracked deletion of the whole first paragraph, or of the whole result, of a field over several
  paragraphs takes the field's begin along; once accepted, the end is left alone, which Word and
  the reader pass over. One of its last paragraph takes the end along; once accepted outside
  GladOffice, the begin is left alone.
- In a cell, a field within the result of a link, or of a field over several paragraphs, is
  written as its text once its paragraph is edited.
- Text typed beside a field in a note or comment stands before it, and the field's own result is
  empty until Word updates it.

A refused save writes nothing; the edits stay in the open tab and the message
(`appDocsFieldLost`) says to undo the change or save a copy in another format (Save As). The
recovery copy is not checked: it exists to keep unsaved edits, so a document whose save
refuses still gets one (quality.md › Data safety). Such a copy is marked (`saveAsFirst`), so
a tab restored from it saves as a new file first and never writes the unchecked copy over the
file it came from, as Word saves a recovered document (shell.md › Save state). A `.gladdoc`
folder restored so is saved as a `.gladdoc` file first (Save As › Save as type offers the
folder): a folder picker would let the parent folder's pick write into the original package. The
CLI exits with a conversion error naming the part and the field. Bookmarks and comment ranges
are not checked here (the corpus counts them). An edited paragraph
keeps them in place because its own XML stays (An edited paragraph).

`apps/docs/tests/field-count.test.ts` (`five edits and saves write every field once`): every field
code Word knows, without a result and with one, in the body, a cell, a text box, a header and a
note; each paragraph that can be typed in is typed in five times, saved and opened again.

`apps/docs/tests/deliberate-acts.test.ts`, through the save worker's handler:

- `%s deleted, alone or with what it stands in, saves` (its row, column, table, paragraph)
- `deleting selected fields in a cell saves and Undo restores them`
- `a link held as a field: a new address, no link, two joined into one, save`
- `a note, a comment or header text with a field in it, deleted, saves`
- `typing on a blank line in a note keeps the page number and reference below it`
- `replacing a line break in a comment keeps the fields on the next line`
- `joining three lines with spaces keeps the last line's REF in a note and a comment`
- `%s the writer drops from a cell is refused`
- `text typed beside a field: a note and a comment keep it, a header left with its text is refused`

`apps/docs/tests/own-copy-paste.test.ts`:

- `Docs paste of a copied %s is a field of its own`
- `Docs part of a %s cut and pasted takes no text between into it`
- `Docs a whole field cut and pasted, and its Undo, keep its code, flags and revisions`

`apps/docs/tests/field-guard.test.ts`:

- `reads formulas, captions, IF, form fields and locked fields, under any prefix`
- `a file without field markup is not read further`
- `a field whose paragraph can be edited` › `%s: deleting it saves, its paragraph and its text`
- `%s written as its text refuses` (a formula, a caption number, an IF, an IF
  holding a formula, a text form field, a locked DATE: the corpus's losses)
- `a locked DATE written unlocked refuses`
- `a link folded into a field in a table cell, written as plain text, refuses`
- `a link folded into a field, its paragraph centred, saves as the field`
- `a footer link held as a HYPERLINK field, written as its text, refuses`
- `a note holding a MERGEFIELD, written without it, refuses`
- `the page number of a footer, lost by the writer, refuses, edited or not`
- `a page number the person took out of a footer, or replaced by its digit, saves`
- `deleting a note with PAGE and typing Appendix 1 in another saves`
- `a reference in a cell text box written as text refuses`
- `a formula column deleted saves`
- `a document the field guard refuses still gets its recovery copy`
- `a Word recovery copy, unchecked by the field guard, is marked to save as a new file`
  (`native-derived-document.test.ts`); `a restored recovery copy no save check passed is saved
as a new file, never over its own`, `the next recovery copy of a tab that saves as a new file
keeps that mark` (`apps/web/tests/workspace-recovery.test.ts`)
- `a header holding a running head, a page number and a DATE put beside it, saves`
- `Enter between two fields saves`
- `a new table with a field in each of two cells saves`
- `a plain row deleted above a total row, its formula kept, saves`
- `notes renumbered, a MERGEFIELD kept in its note, save`
- `a field %s is written once, its nested ones too` (formatted in part, commented in part, with
  text typed into it)
- `%s over three paragraphs of a cell, one typed in five times, saves`
- `part of a %s deleted under Track Changes leaves its two ends outside`
- `a link on part of a result, and a rule copied or split with Enter, save`
- `a field that ends in a later paragraph of a cell gains no empty field at a save`
- `a field the person copies, or whose result Enter splits, saves`
- `a field lost in one place and the same written twice elsewhere passes (a known limit)`
- `a link to a bookmark, its paragraph centred, saves as the field`
- `a lowercase equation in a table cell, its paragraph centred, saves`
- `a link whose quoted target holds two spaces, its paragraph centred, saves`
- `a field-stored link given a new target saves`
- `two field-stored links to one target joined into one save`
- `bytes written as read are not unpacked`
- `deleting the paragraph with the field begin keeps one balanced field`
  (`apps/docs/tests/zotero-field-parts.test.ts`, saved through the check)
- `a docs apply that would lose a field exits with a conversion error naming the part and the field`
  (`packages/cli/tests/docx-field-guard.test.ts`)

## Formatting a new document

Font effects, highlighting, paragraph settings, table formatting, pictures and page
layout keep their settings when the DOCX reopens. Saving it again without editing keeps every byte.
Acceptance in `apps/docs/tests/reopen.test.ts`:

- `Font keeps the effects and advanced spacing on the selected text`
- `Paragraph keeps the outline, indents, spacing and page breaks`
- `a shaded right-to-left paragraph keeps its borders and tab leader`
- `a new table keeps its heading, column width, alignment and cell settings`
- `a turned picture keeps its text wrap`
- `a heading keeps its new style and the changes to that style`
- `a restarted list keeps its second level and custom indent`
- `a comment and its reply reopen as one thread`
- `the first page keeps its own header alongside the watermark and columns`
- `the contents and caption keep their entries and numbering`
- `Document properties keep the title and primary language`
- `In Line with Text removes a new picture’s anchor without losing its alternative text`
- `cropping a new picture keeps its alternative text`
- `a new text box set in line with text reopens in the paragraph flow`

Choosing In Line with Text before the first save removes the original floating position
of a picture or text box. Cropping a new picture keeps its alternative text.
