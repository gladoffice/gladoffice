<!-- SPDX-License-Identifier: Apache-2.0 -->

# PDF page tools

This restores P10–P13 (PDF-128, PDF-130, PDF-132 and PDF-133) from
[the PDF parity plan](pdf-parity-plan.md). Reverse and paper sizing change the
current document through its existing operation/history pipeline. N-up and grid
split open generated PDFs in new tabs, retaining the edited source. No operation
rasterizes page content. UI integration belongs to the PDF host owner.

Outside the app, `gladoffice pdf apply` rotates, deletes and reorders pages, inserts another
PDF's pages, extracts and splits into files with the same engine functions
([pdf-agent.md](pdf-agent.md#command-line-and-mcp)).

## Reverse

- `PDF Reverse reverses every page once while retaining bookmark and link targets`
- `PDF Reverse undo restores the original order and flushed text edits`
- `PDF Reverse works in a protected PDF, whose password, bookmarks and links stay`
- `a file cut off in a long last revision is reordered as readers show it`
- `a file whose last revision breaks off keeps the text PDFium shows of it`
- `PDF Reverse leaves a one-page document and empty history unchanged`

Reverse uses the existing page-tree permutation implementation, preserving page
object identities. It applies to the whole document, independent of the selected
thumbnails. In a protected document, whose bytes that implementation cannot read,
Reverse and moving pages use PDFium's own move (`movePages`), which keeps the objects too;
`pdf_pages_reorder` and `pdf_pages_reverse` of the command line still refuse one. In a file whose
last revision breaks off, a `startxref` before the last 4,096 bytes is an older revision's: as PDFium
does, the objects are then looked for in the whole file, so the newest text stays. An appended page
tree would refer to the older revision, so PDFium's own move writes the file anew, and one without
any cross-reference section too. A signed one keeps its bytes: PDFium appends all it found.

## Scale to paper

- `PDF paper size scales and centers mixed rotated pages including nonzero box origins`
- `PDF paper size transforms widget and annotation geometry with the page content`
- `PDF paper size survives save and reopen with searchable text and exact undo`
- `PDF paper size rejects invalid dimensions before changing any page`
- `PDF paper size retains encryption and respects document modification permissions`

All pages fit uniformly inside the selected paper dimensions, as displayed after
rotation. Media and crop boxes describe the centered result. Text remains
searchable and editable; annotations, widgets and page-link targets remain
associated with their content. Annotation strokes and default text appearances
scale consistently with their geometry. Existing paper presets and portrait/landscape
choices are retained. A successful edit creates one undo entry.

## N-up

- `PDF N-up places 2 through 16 source pages in the selected traversal order`
- `PDF N-up handles blank, mixed-size and rotated pages and a partially filled last sheet`
- `PDF N-up preserves visible annotation and widget appearances as vector content`
- `PDF N-up keeps selected button appearances and excludes invisible, hidden and non-viewable widgets`
- `PDF N-up separators survive saving as document vector strokes`
- `PDF N-up keeps one copy of a picture that several pages share`
- `PDF N-up opens a generated result while retaining the edited source document`

The first displayed source page determines output sheet size; 2-up swaps its
width and height. The grid uses two columns and one row for 2-up, otherwise
ceil(sqrt(count)) columns and enough rows. Horizontal order runs left to right,
then down; vertical order runs top to bottom, then right. Each source page is
centered and uniformly fitted in its cell. Optional separators are document
content, independent of chrome theme. A final partly occupied sheet retains the
empty cells. Composed annotation/widget appearances remain visible; the original
interactive fields remain available in the untouched source document.

## Grid split

- `PDF grid split produces 2, 4 or 9 pages per source page in displayed reading order`
- `PDF grid split maps rotated offset crop boxes without losing vector text`
- `PDF grid split opens its result while retaining the edited source document`
- `PDF grid split preserves selected button appearances and excludes hidden widgets`
- `PDF grid split keeps page links: each opens the cell that shows its place`
- `PDF grid split: a link opens the part of its page that has the place`
- `PDF grid split keeps one copy of a picture that several pages share`
- `PDF generated page tools remain cancellable through the busy overlay`
- `PDF generated page tools retain source history and flush pending text into both output modes`

Grid split copies and crops pages in displayed left-to-right, top-to-bottom order.
It respects the effective crop box and rotation. Two cells divide the displayed
page vertically; four and nine cells use square grids. The existing range/file
Split command remains separate.

Derived grid output keeps normal annotations. Widget appearances become vector
page content before import, because PDFium page imports do not register their
AcroForm field tree. It does not promise editable result fields. The dialog
explains this boundary; the source retains its editable fields and exact bytes.
Hidden and non-viewable fields do not become visible page content. A link to a place on a page
opens the cell that shows it, one that names only a height the cell at the page's left edge; one to a
whole page or only to its left edge (/FitV) opens its first cell.

## Form fields on duplicated pages

Duplicate (`duplicatePages`, also `pdf_pages_duplicate`) gives the copies their own
fields: each field on a copied page gets an independent copy named after the original
with the first free `_2`, `_3`… suffix (`Customer` → `Customer_2`, `address.city` →
`address.city_2`), with the original's value, so filling the copy never changes the
original (owner decision pending, 2026-12-17; before, PDFium's copy still pointed at the
original field without being one of its widgets, so the two showed one value but drew
different text, and Flatten baked in whichever each widget drew). The widgets of one
field on the copied pages, such as a radio group's buttons, stay one field. The new
fields join the original's parent field, or the form's top level. The fields are
separated at the next full save (`PdfDocument.save`), so the command line reopens the
document after a duplicate before the batch goes on. The copies' scripts and form actions name
the copies: a name of a field on a copied page gets its suffix, one of a field elsewhere stays,
in a list of names too (the rules of Form fields in added pages); a calculated copy goes to the
end of the calculation order (`/CO`). A script in the original's field is copied before it is
changed. On a signed document (saved as an incremental update so the signatures stay valid) and
on an encrypted one (a copied field's strings are encrypted for its own object) the copies show
their answers as fixed text, as added pages do there; a notice, and the op's result, say so (2026-12-31; before, they shared the
original's name and value).

- `PDF Duplicate gives the copied form fields their own names and values`
- `a duplicated calculated field reads the copies and has its place in the calculation order`
- `a duplicated field with its script in the field above its box leaves the original’s script alone`
- `a page duplicated in a protected or signed PDF shows its answers as fixed text`

The copy of a page keeps its links: one to a page copied with it opens that copy, any other the
page itself (`mendLinks`; before, PDFium's copy of a contents page had lost its links to other
pages).

- `the copy of a contents page keeps its links, to pages copied with it and to others`
- `the copy of a contents page keeps its links, to the copies of the pages copied with it`

## What extracted pages leave behind

Extract and Split copy pages, not what belongs to the whole document. Pages of one file often
share a table of resources that names the pictures of all of them; what the taken pages do not
draw goes, here and where some pages of a file are added to another. For a signed destination,
the selected pages lose those resources before import so the signed bytes stay untouched
(`pages taken out of a file or into another leave the pictures of the other pages behind`,
`redaction-shared.test.ts`). A note's window stays with its note
(`a page taken out of a file keeps the window of its note`). The bookmarks that open a
page go with it (2026-12-24), at the same height; a title above them whose own page is left out
stays without a target. So do the page labels, and the links between the copied pages, to
a named place too (`mendLinks`: PDFium's import drops the target of a link to a page that comes
later; pages inserted from another PDF get theirs back as well, also where both files have a place
of the same name, and a link to a page that was not inserted opens nothing). A link with a `/Dest`,
which PDFium can only make a name, gets an action too, and a full save takes the name out: beside
the old `/Dests` that Chrome writes, Poppler does not find it. A signed or protected file, and a link
written inside its page's list, keep the name. Split writes a file for each
range: two that would have one name are numbered. After the save, a notice
names what the document has of these and the new files do not: tags, attached files, password protection, and bookmarks where one opens a link or another file or the
outline is too large to be read whole (`notCopied`). The assistant's answer to
`pdf_pages_extract` and `pdf_pages_split` names them too; the command line does not yet. The
document properties are left out as well and not named, since nearly every PDF has some.

- `Extract and Split name what they leave out of the new files, and nothing for a plain PDF`
- `PDF agent says what extracted and split pages leave behind`
- `extracted pages keep their bookmarks, under the titles above them`
- `extracted and inserted pages keep their links to each other, to later pages and named places too`
- `a link to a page that was not added opens nothing, also where the file has a place of that name`
- `a link to a page left out of an extract stays dead in an extract of that one`
- `a mended link has its page and no name, which Poppler does not find beside old /Dests`
- `Split saves a file of each range, of two equal ones too`

## Form fields in extracted pages

Extract and Split (`extractPageRanges`, also `pdf_pages_extract` and `pdf_pages_split`)
copy pages into a new document with PDFium, which copies the widgets but not the
fields they belong to (it skips every `/Parent`), so the new file had widgets with no
`/AcroForm` and parents pointing at unrelated objects. The new file now gets the
fields of its widgets: each widget's field and its parent fields are copied from the
source with their names, values and actions, their `/Kids` listing only what the new
file holds, and an `/AcroForm` with those fields and the source's `/DA`, `/DR`, `/Q` and
`/NeedAppearances` (owner decision pending, 2026-12-17). A field whose widgets are on
pages left out is not copied, so no other page's value travels with the extract. The
field data is read from one decrypted copy of the source per call, so a split reads
the source once. Page and catalog objects and other fields that a field's action refers to
are not copied (an action that goes to a page, or a Reset button's list of fields, gets
null there), and a signature field comes without its signature, which covered the
source's bytes and would only show as invalid. A source whose structure cannot
be rewritten gives the pages as before, without the form.

- `PDF Extract keeps the form fields of the extracted pages fillable`
- `PDF Split gives each part only the fields of its own pages`

## Bookmarks of added pages

Insert and Combine (`insertPieces`, also `pdf_pages_insert_file`) bring the bookmarks of an added
file, as Acrobat does: under one bookmark with the file's name, which opens its first added page,
and before the first top-level bookmark of a later page. They open the added pages at the same
height; a title whose own page was not added stays without a target, as in Extract. Web and mail
links come only with a whole file; one that starts a program or opens another file comes as a mere
title. A file without bookmarks adds none, and neither does one that would take the outline past the
read limits. Replace adds none: the document's own bookmarks open the new pages.

- `combined files keep their bookmarks, each file's under its name`
- `inserted pages bring their bookmarks, to the place of the pages, and the others stay`
- `bookmarks of added files start no program, a range brings no web link, and one that fits a width keeps its height`
- `pdf apply inserts pages with their bookmarks, under the name of their file`

## Document properties when adding pages

Importing or duplicating pages keeps the destination's Producer, including when it was
absent (`adding pages keeps the original producer`, `pages.test.ts`).

## Form fields in added pages

Insert, Combine and Replace (`importFilePages`, also `pdf_pages_insert_file` and
`pdf_pages_replace`) copy pages of another PDF into the open one the same way as Extract, so
the added pages get their fields as extracted pages do (`withCopiedFields`), at each full
save. They join the form the file already has: its `/Fields`, its calculation order (`/CO`)
and, where a name is free, its `/DR`; the other form's `/DA` and `/Q` go on the added fields. A
comment's pop-up names its comment in the new file, a signed one too (`linkPopups`). The added PDF stays open until the document
closes, since PDFium's copies of its annotations refer to it; one whose pages have no
annotations (scans, plain pages) is closed at once, so combining many of them holds none. A
signed document is saved as an incremental update, which cannot take fields in, and the strings of
a protected one are encrypted for their own object, so there the added form is flattened first: its
answers show as fixed text, not as boxes that no longer take any (protected: 2026-12-24). All
added files are served by one rewrite of the output. Which copy belongs to which annotation is noted
at the import (`copiedObjects`), since deleting one on an added page before the save moves the others.

- `PDF merge keeps fields with a parent and comments with pop-ups of the added file`
- `an added page keeps its other fields when one is deleted before the save`
- `PDF merge into a protected PDF leaves no field pointing at an unrelated object`
- `a form added to a signed PDF shows its own answers, as fixed text`
- `combining many PDFs with annotations rewrites the output once`
  Replace keeps the way to the page: bookmarks and links that opened a replaced page open the one in
  its place, the last of the new ones where there are fewer.

- `bookmarks and links to a replaced page open the page in its place`
- `links as Word writes them, with /Dest, open the page in the place of a replaced one`
- `a page that replaces one of a smaller form keeps its fields`
- `replacing every page of a form leaves none of the old answers`

A field the document already has by that name keeps apart: the added top-level field gets the
first free `_2`, `_3`… as Duplicate gives it (`Name` → `Name_2`; `address.city` →
`address_2.city`, so a whole branch moves together), and a radio group stays one group. The
added copy's own scripts and Reset, Submit and Hide actions follow (`form-rename.ts`): a
string that is a renamed field's name, or a comma-separated list of the copy's fields, gets
the new names; a value a script compares with, on either side, or assigns to `value`, is an answer and stays.
A string joined with `+` stays as written, even when it is also a field name
(`"row" + i`). The open document keeps its own scripts. A page import does not bring
the other document's catalog scripts.
The command line and MCP reopen the document after an insert or a replace, so the next op of
the batch sees the new names.

- `PDF merge keeps the other pages of an open form apart and undamaged on a second save`
- `two filled copies of one form keep their own values, choices and calculations`
- `PDF merge leaves the parts of a computed field name alone`
- `pdf apply gives the fields of inserted and replacing pages their own names at once`

## Page labels

A label (iii, A-1) belongs to its page: it stays when other pages are deleted, added, replaced or
moved (2026-12-24). PDFium leaves `/PageLabels` as it is, so `keepLabels` (`page-labels.ts`)
remembers what readers call each page before the first change, and the save writes a new tree for
the pages' present order. The app, the assistant, the command line and Create all go through it.
The labels go to `finishSave` as plain data, so an operation or a save finished in a worker
writes the same ones.

- Extracted and split-off pages take their labels along.
- Pages from another PDF bring their labels. A page of a file without labels brings the number it
  had there, which is what readers show for it; a document without labels gives its own pages the
  numbers they have when labelled pages first come in. A copied page has the label of its original. An empty page
  has no label. Adobe's PDF Library merges the label trees of both files on insert; what
  Acrobat itself writes for an empty page or a file without labels has not been compared.
- Where no file has labels, none are written. Labels that all only repeat the page numbers, as
  LaTeX writes them, count as none: after a change the pages count 1, 2, 3 again. One label that
  differs keeps them all.
- Pages whose numbers follow each other share a range; Roman numerals and letters are written out
  as text, so they look the same but no longer count on by themselves.
- A signed document only grows by a revision: Reorder and Reverse write the labels anew in theirs,
  and after any other change of the pages the labels stay as they were.

- `page labels` (`apps/pdf/tests/engine/page-labels.test.ts`)
- `random operations, undos and redos have the bytes of the same done on the page`, with labelled
  files (`apps/pdf/tests/app/named-operations.test.ts`)
- `a page deleted from a file protected in the same session is in no object of the save`, with its
  labels (`apps/pdf/tests/app/finish-off-page.test.ts`)

## Dialog and operation lifetime

- `PDF paper dialog submits every preset in portrait or landscape`
- `PDF N-up dialog validates counts and previews the selected traversal`
- `PDF grid dialog offers 2, 4 and 9 cells and explains form output`
- `PDF page tool dialogs retain drafts and focus across live language changes`
- `PDF page tool dialogs prevent duplicate submissions and abort canceled or stale work`
- `PDF page tool dialogs retain drafts after a failed operation and permit a fresh retry`
- `PDF busy page tool dialogs keep Cancel keyboard reachable and ignore IME Escape`
- `PDF page tool dialogs trap Tab and restore focus without stealing external focus`
- `PDF page tools cancel stale document work and recheck live permissions before committing or opening output`
- `PDF page operations cancel after mutation or output reopen without changing source bytes or history`
- `a page operation started while an edit waits for its font applies after that edit`
- `PDF document reads never run under another busy overlay or clear it`
- `a document read started while an edit waits for its font reads that edit`
- `a print request while another renders is refused; the running one prints`
- `a PDF read paints its busy overlay before its work starts`
  (`apps/pdf/tests/app/busy-paint.test.ts`): a document read (Print, exports) sets the busy
  overlay (`role="status"`, `aria-busy="true"`), awaits `nextPaint()`, then works (shell.md, Long actions give
  immediate, visible progress); E2E `every File entry of pdf does what its spec says`
  checks under 4x CPU that the overlay is painted before Print opens
- `PDF page tool dialogs keep every field and action reachable on narrow RTL layouts`

A page operation cancels when the document changes while it runs. Text typed before it
that is still waiting for a font is not such a change: the operation lets it land first,
then captures the document.
Reads of the document (print, export to images or Office files) follow the same rules:
they lay out pending text first, and none starts while another operation shows the busy
overlay, so one operation's end never clears another's overlay.

Dialogs use explicit live language, document identity, permission and host props.
Escape and Cancel discard drafts. Invalid input cannot start an operation. A
document replacement, disposal, canceled request or revoked permission prevents
late mutation or generated-tab opening. Output operations flush pending edits
through the existing authority and open through the shared generated-document
host route; they do not substitute a download.

`runDocumentOp` and `runBytesOp` accept an optional `assertCurrent` guard. They
capture the source generation and document, recheck after asynchronous work and
before serialization, and pass the guard into candidate-byte replacement. The
replacement rechecks after reopening and returns the installed document receipt.
Only the still-current receipt records history and dirtiness. A cancellation
disposes the candidate without an error dialog or a new history entry.
Neither starts while the busy overlay belongs to other work (N-up, grid split,
print, conversion), so a document operation can never clear that overlay; a pending
font load is the one overlay they wait out.

- `PDF document operations never run under another busy overlay or clear it`

## Validation boundaries

Engine tests reopen saved PDFs and inspect text, page boxes, geometry and
annotation/field state. App tests exercise the real operation/history pipeline.
Browser acceptance is authored separately and is only reported as verified after
the integration owner's built-preview run. Copied GenOffice geometry retains its
Apache-2.0 provenance; original wrappers and tests are GladOffice's own (Apache-2.0).

## Host integration contract

`PageToolsDialog` receives mode (`size`, `nup` or `grid`), live `lang`, a stable
`documentKey`, `pageCount`, `firstPageSize`, live `canApply`, `onApply(request,
signal): Promise<boolean>` and `onClose`. The Svelte dialog host mounts it directly.
`canApply` describes document validity and permissions; it must not include the
operation's own busy state. The dialog prevents repeat submission, while the
existing global busy overlay exposes cancellation during output generation.

The host captures the opening document and routes size requests to
`pageActions.scaleToPaper`, N-up to `pageActions.nup`, and grid requests to
`pageActions.splitGrid`, passing that document, signal and a live permission
callback. The dialog closes only after a successful current operation. Source
replacement, permission loss and disposal invalidate pending results.
