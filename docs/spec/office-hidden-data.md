<!-- SPDX-License-Identifier: Apache-2.0 -->

# Inspect and remove hidden data (Word, Excel, PowerPoint files)

Owner decision, 2026-11-24 (Alpha): Docs, Sheets and Slides can list the hidden data and
personal information a docx, xlsx or pptx file carries and remove what the user picks, like
Office's Document Inspector and the PDF editor's Remove metadata. One File-menu item and one
dialog per editor, the CLI and the MCP server; nothing else. No feature switch.

## Core

`@gladoffice/ooxml-repair/hidden-data` (`packages/ooxml-repair/src/hidden-data/`), DOM-free,
loaded on use only (never in an editor's first open):

- `inspectHiddenData(bytes, kind)` (`kind`: `docx`, `xlsx` or `pptx`; the macro and template
  variants count as their kind) returns the categories found, each with a count and short
  items (a property's name and value, a sheet's name, a slide's number). An item is its
  text from the file, with the field's name or the slide's number beside it as data
  (`label`, `slide`), never as English words: the dialog says them in the interface language
  (`an item's field and slide are data, said in the interface language`), and the CLI and
  MCP print them in English (`itemText`: `author: Jane Doe`, `slide 3: Secret`). A category with
  nothing in it is left out. An unreadable package fails inspection and the dialog reports the error.
- `removeHiddenData(bytes, kind, categories)` returns the package without the chosen
  categories. Minimal changes: every part it does not need to change keeps its content
  byte for byte and the entries keep their order and times (as every save, architecture.md,
  Office compatibility on save). A part only it made unreachable (a removed slide's picture,
  a comments part) is removed; `[Content_Types].xml` and the relationships follow, and the
  result goes through the Office repair (`repairPackage`). A relationship that a changed part
  no longer names (a picture or embedded file in an accepted deletion or a removed hidden run,
  a cleared cell's hyperlink) goes, and with it the part it pointed to; a SmartArt drawing
  goes when its diagram's data part went (the data part names it). The package thumbnail
  (`docProps/thumbnail.*`, a picture of the first page as last saved) and `app.xml`'s lists of
  titles and links go whenever anything is removed, since they can show what was removed. An XML part in UTF-16 is read like any other
  and written back as UTF-8 when changed. The same bytes come back when nothing was chosen or
  found.
- Part names ignore letter case, as in Office: a relationship's target means the entry of that name
  in any letter case (`Pkg.stored`), in the dialog, the CLI and MCP, so no comment, note or author
  in a part spelled otherwise is passed over. Entries keep their spelling. Acceptance: `hidden data in parts stored in
other capitals is found and removed`, `two relationships that spell one part differently both keep it`, `a comments part named in a relationships part in UTF-16 is found in any letter case`, `a workbook whose own parts and relationships are in other capitals loses what is hidden` and, in the CLI, `finds and removes what is in parts
stored in other capitals` (Word and PowerPoint).
- `HIDDEN_DATA_DEFAULTS`: the categories ticked by default (only those that change nothing
  the reader sees): `properties`, `personal-info`, `picture-metadata`.

## Every changed save

Office writes parts that tell of the content beside it, and no other writer keeps them up to
date: the thumbnail, and in `app.xml` the titles (`TitlesOfParts` with `HeadingPairs`: slide
titles, sheet names, Word's headings) and the links (`HLinks`). After an edit they still hold
what was there before, a deleted slide's title or a renamed client, and nobody sees it. So a
save that changed anything, the Info alone included, drops them (`dropOldContent`, `@gladoffice/ooxml-repair/old-content`):
Docs, Sheets, Slides, and the CLI's and MCP's edits. Office writes them again on its own next
save. A save that changed nothing gives back the file's own bytes, with them.

A workbook also names the folder it was last saved in (`x15ac:absPath` in `workbook.xml`, such
as `C:\Users\jane.doe\Clients\Smith v Jones\`): a person's name and more, and never true again
once the file moved. A changed save drops it too, with the `mc:AlternateContent` around it.
Inspect names it under `personal-info`, and only removing that category cuts it.

What a save itself made unreachable in a workbook (the text of cleared cells, pictures, chart
copies) leaves it too: docs/spec/editors/spreadsheet.md, Deleted content.

## Pictures in PDF, HTML and SVG exports

A photo carries where and when it was taken, by which camera and sometimes by whom. A file
made for others does not: a JPEG goes into a PDF (Images to PDF, a picture put on a page, the
SVG editor's PDF, the CLI's) without the metadata `picture-metadata` lists, and the HTML,
website, SVG, Remotion and HyperFrames exports of a design, website, deck or video cut it from
every picture they hold (`inlineBlobImages`, once for the whole document: elements, page
backgrounds, posters, the share picture, and the photos inside an SVG picture). The coded
picture is not touched; the colour profile and the Exif orientation of a JPEG, PNG or WebP stay. PDF
viewers ignore that orientation: Images to PDF and the SVG editor's PDF turn the picture on the
page (a PNG too), a turned PNG an op of `gladoffice pdf apply` names goes in with its pixels
turned, and a turned JPEG put on a page (inserted, replaced, a stamp or a watermark) is coded
again upright, at quality 95. A design, website, deck or video in our own format keeps the photo
as it was added: only the exported copy is cut. PNG and PDF exports of a design are drawn anew and never had it.
A PowerPoint export of a design or of a deck in our own format (`toPptx`: the app, the CLI and
MCP) cuts it too, and draws a JPEG its Exif orientation turns upright, as not every reader
applies it: that photo is coded again, at quality 92. A deck opened from PowerPoint is written
onto its own file, by Save and by Export, and keeps its own pictures byte for byte (Inspect
document covers them); a photo or video added to it is cut, and turned, the same way. So is one an
op of `slides apply` or `create --type pptx` puts in; with no local browser to draw it, a turned
photo keeps its orientation. A slide pasted from another deck keeps its pictures as they are.
The app loads what cuts the pictures (`picture-metadata.ts`) with the first save or export, or while
idle, never with the first open. When it cannot be loaded, the save or export fails with its usual
message and writes nothing: no picture goes out uncut, and the document keeps its photo and its
unsaved mark.

A picture a person adds to a Word document or a workbook is cut as it goes in (decision
2026-12-30): Insert, paste, drop, Change Picture and a picture bullet in Docs, Insert, paste and drop
in Sheets, the assistant's picture ops in both, those of `docs apply` and `sheet apply` and the MCP
tools, and the pictures of a Markdown file that the CLI makes a document. Pixels, colour profile and
orientation stay, and nothing is coded again for it. Pictures already in an opened file stay byte
for byte (Inspect document covers them), and so does a picture pasted as part of formatted text.

A Word document's HTML (one file, website folder, Save As, the CLI's), EPUB and Markdown copies
cut it too (`stripPicturesIn`, on the text that holds the pictures as data URLs), and so do Code
& Text's EPUB books. A Markdown file saved as itself keeps its pictures as they are.

A video in those design exports loses what the phone wrote beside the film too (MP4 and MOV only,
`stripVideoMetadata`): the user data (`udta`, with `©xyz` and `loci`), the QuickTime keys
(`meta`: `com.apple.quicktime.location.ISO6709`, the device, the title) and an XMP box become
`free` boxes of zeros of the same length, so no offset moves and nothing is coded again. A track
keeps its other user data. The recording dates go too (decision 2026-12-31): the two in each header
of the film, its tracks and their media (`mvhd`, `tkhd`, `mdhd`) become 0, the format's "not
said", and a track's `©day` becomes a `free` box. Not cut: a location recorded as a track of its
own, as action cameras do.

## Categories

| Id                    | Kinds            | What is found                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Remove                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `properties`          | all              | `docProps/core.xml` author, last modified by, title, subject, keywords, description, category, status, last printed; `app.xml` company, manager, hyperlink base; custom properties (`docProps/custom.xml`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Those elements are dropped (dates and revision stay); the custom properties part goes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `comments`            | all              | Word comments (with replies), Excel notes and threaded comments, PowerPoint comments (classic and modern); a people or author list left with no comment (its sheet or slide went)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | The comment parts, their people/author lists, Word's comment ranges and reference runs, Excel's note shapes (the VML part when it held only notes) and PowerPoint's comment references                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `revisions`           | docx             | Tracked changes: insertions, deletions, moves, formatting changes, row changes, in every part, style and list definitions too                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | **Accepted**, never dropped: insertions and moves-to stay, deletions and moves-from go (with the pictures and embedded files only they showed), format changes keep the new format, a deleted paragraph mark joins its paragraph to the next, a deleted row goes, and a footnote or endnote whose every reference went goes too                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `hidden-text`         | docx             | Runs with direct hidden formatting (`w:vanish`) in the body, headers, footers, notes and comments; a field whose runs are all hidden (an index entry `XE "…"`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Deleted (unticked by default); a field goes whole when all its runs are hidden, never in part (a simple field `w:fldSimple` or a hyperlink whose runs were all hidden goes with its code or link); a paragraph left empty whose mark is hidden joins the next; a note whose every reference was hidden goes too                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `hidden-sheets`       | xlsx             | Hidden and very hidden sheets                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Deleted (unticked by default) with what only they used; references to them in formulas and defined names become `#REF!` (a 3-D reference `Jan:Mar!A1` naming one as either end too), their defined names go, the active tab follows, `app.xml`'s sheet list goes, the calculation chain goes (Excel rebuilds it); every formula's last value (with an array formula's other cells) and every chart's cached data (with data-label ranges) go and the workbook is calculated on load (`fullCalcOnLoad`), so no cache keeps a removed sheet's values; a formula into a linked workbook keeps its value (Links to other files breaks it to that value); the people no threaded comment left names go from the people list                                                |
| `hidden-rows-columns` | xlsx             | Hidden rows and columns that hold cells with content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Their cells are emptied (styles kept) and their hyperlinks go, rows and columns stay hidden in place, so no other reference shifts (unticked by default); the formula and chart caches go as with hidden sheets, so a total over a hidden row shows nothing of it until the next calculation; a shared formula whose first cell is emptied is written out in each remaining cell that used it; a table's header in an emptied cell is renamed `Column<n>` (its place in the table, made unique) in the cell, in the table's column list and in every structured reference to it, and that column's calculated and totals-row formulas and label go, so Excel opens the table without a repair (`a hidden table column's header is renamed everywhere it was written`) |
| `hidden-slides`       | pptx             | Slides marked hidden (`show="0"`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Deleted (unticked by default) with their notes and what only they used; links to them, custom shows and sections drop them; `app.xml`'s title list goes; the comment authors no comment left names go from the author lists                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `notes`               | pptx             | Speaker notes, with text or pictures (also a shape filled with a picture)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | The notes pages (the notes master stays)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `custom-xml`          | all              | Custom XML parts (`customXml/`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | The parts and their relationships; content controls bound to them keep their text                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `picture-metadata`    | all              | JPEG pictures with Exif (GPS flagged), XMP, IPTC, comments or Content Credentials (C2PA: the APP11 JUMBF box labelled `c2pa`, with its continuation segments; other JUMBF boxes stay), or a motion photo's index (`MPF`) and what follows its picture (`appended data`: a video with sound, a second picture; zeros alone are padding); PNG pictures with text, Exif, time or C2PA (`caBX`) chunks, or data after its last chunk (`appended data`); WebP pictures with Exif or XMP chunks; GIF pictures with comments or application data other than the animation loop (`NETSCAPE2.0`, `ANIMEXTS1.0`), such as XMP (owner decision, 2026-12-16); TIFF pictures with Exif, GPS, XMP, IPTC or Photoshop data tags in any image's directory; a picture is known by its bytes, whatever its part's name; one these readers cannot read whole (a GIF without its trailer, a TIFF whose tag points past its end, a BigTIFF) is left as it is | Those segments and chunks are cut without re-encoding the picture, and a JPEG or PNG ends where its picture ends; a JPEG's, PNG's or WebP's Exif orientation other than upright is kept as a minimal Exif holding only it; a TIFF keeps its length: the tags leave their directory and the bytes they point at (an Exif or GPS directory with its values) become zeros, so no offset moves                                                                                                                                                                                                                                                                                                                                                                            |
| `personal-info`       | docx, xlsx       | Document variables (`w:docVars`), the attached template's path, author names on the comments and tracked changes that stay; the folder an Excel workbook was last saved in (`x15ac:absPath`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Variables and the template path go, the names become `Author`, and `w:removePersonalInformation` is set so Word keeps them out on its own saves; the folder path goes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `external-links`      | all              | Relationships to other files that are not hyperlinks: Excel's linked workbooks, linked pictures and objects, Word's linked template                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Excel: links broken (formulas into a linked workbook, `[1]Data!A1`, become their last values (plain references can use the linked sheet cache; report cells with neither value), its defined names go; a table reference such as `Budget[2025]` is no link). Word and PowerPoint: the relationship goes with the attribute naming it (a linked picture keeps its embedded copy)                                                                                                                                                                                                                                                                                                                                                                                       |
| `macros`              | docm, xlsm, pptm | The VBA project (`vbaProject.bin`, its data and signatures)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | The VBA parts; the file keeps its macro-enabled type                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

When hidden cells feed a PivotTable, CLI clean warns by name that its cache may still
contain those values (`clean names PivotTables that cache cleared cells`). The dialog says the same
in a notice that stays (`Remove names the PivotTables that may still hold what it removed`).

Not covered (listed for a later change): hidden text from a style, data a TIFF's camera
MakerNote points at outside its own value, ActiveX
controls, ribbon customizations, invisible objects on slides, off-slide content, Excel's
hidden names and PivotTable caches, fields such as `INCLUDEPICTURE` that name a path in
their code, embedded workbooks and documents (an object's or a chart's, which hold more than
the slide or page shows). A `.glad` deck is not inspected, so neither are the objects that a
slide pasted from a PowerPoint file keeps in it (pptx-mapping.md, Objects of a pasted slide).

## Editors

- **Where:** the shared File menu of Docs, Sheets and Slides has **Inspect document…**
  (`data-command="file.inspect-document"`, after Version history…) for a tab whose file is a
  Word, Excel or PowerPoint package the editor saves as itself: Docs `.docx .docm .dotx
.dotm`, Sheets `.xlsx .xlsm .xltx .xltm`, Slides `.pptx .pptm .ppsx` (a deck opened from
  or saved as PowerPoint). Not before a new document's first save, nor for a file the editor
  writes in another format (`.odt`, `.csv`, `.ppt`, a `.glad` deck). The shell names the row
  in its offer to the File menu (`inspectDocument`, as Version history; shell.md, New and
  Open with), so no editor holds a string or code of it; the row asks the shell
  (`gladoffice-inspect-document-request`, command `inspect-document`). The row is disabled
  while Save As is (`canSaveAs`: Docs while its file still opens, Sheets before its workbook
  has loaded), because it reads the same capture, which the editor declines as not ready
  then; chosen in that moment it showed "Could not inspect the document: The editor is not
  ready." (Windows CI, 2026-12-21).
- **Dialog:** the shell's (`apps/web/src/components/HiddenDataDialog.svelte`, the shared
  dialog frame in the tab's colour). It reads the bytes the next save would write: the tab's
  capture (`captureTab`, as for a conversion; nothing is written and the tab's saved state
  stays). It lists the categories found, each with its count, its items and a checkbox
  (ticked by `HIDDEN_DATA_DEFAULTS`), and under each category of
  `HIDDEN_DATA_DELETES_CONTENT` a short warning that removing it deletes content; then
  **Cancel** and **Remove** (disabled with nothing ticked). With nothing found it says so and
  has only **Close**. While it reads the document it says so. A save that ends while it is open
  keeps the list and the ticks: Remove captures the tab again. The Document properties row has
  **Edit…**, which opens the editor's File › Document properties on its Info section
  ([document-info.md](document-info.md)).
- **Result:** the same in all three editors, because none of their models can take a changed
  package as one undoable step cheaply (Docs patches the archive it opened, Sheets the
  workbook session its journal targets, Slides the deck it last saved onto): Remove captures
  the tab again (an edit may have landed meanwhile), removes the ticked categories, and the
  tab reopens in its place on the cleaned bytes (`reopenUnsaved`, as Version history's
  Restore): same file, name, place and pending Save As, **unsaved**, without asking about
  the changes the bytes already carry. A notice says the hidden data was removed and that
  Undo starts again from there. The user saves as usual; that save writes onto the cleaned
  package. The tab reopens only while it still holds the revision that capture took
  (`captureRev`, shell.md, Save state): an edit that lands while the removal runs (the
  dialog has closed) keeps the tab as it is, nothing is removed and a notice says the
  document changed meanwhile and to try again, so no edit is ever replaced without a word.
  The cleaned bytes take the place of the tab's recovery copy first, and closing the tab asks
  that again, the last wait before the tab goes (shell.md, Recovery).
- **Lazy:** the dialog and the core are one chunk, `hidden-data` (apps/web/config
  `shared-helpers.ts`), loaded by the first Inspect document…; they are in no editor's first
  open and not in the shell's initial JavaScript, and no editor fetches them while idle (not
  in `onUseAfterOpen`: a rare command, like OCR). The File menu row is the shell's offer
  only.
- **Tests:** `File lists Inspect document after Version history when the shell offers it`,
  `Inspect document is disabled while Save As is`
  (`packages/ui/tests/file-menu.test.ts`); `Inspect document is offered for Word, Excel and
PowerPoint files in their editors`, `Inspect document waits for a new document's first save,
in every editor that offers it` (a new tab holds the shell's background copy of the document
  as its file, which is no saved package until a save or a file names it: `Tab.named` or
  `Tab.fromFile`), `a file that carries the unsaved changes reopens the tab
in its place without asking`, `an edit that lands while the recovery copy is replaced keeps the
tab open` (`apps/web/tests/workspace-versions.test.ts`); the dialog's
  (`apps/web/tests/components/hidden-data-dialog.test.ts`), including `reports a failed ZIP check in the dialog notice`
  `an edit made while Remove runs keeps the tab and removes nothing` and `a save that ends
while the dialog is open keeps the categories as the user ticked them`.

## CLI and MCP

- `gladoffice inspect <file> [--json]`: the categories found (`detail.categories`: `id`,
  `count`, `items`, `default`), read-only. MCP `inspect`.
- `gladoffice clean <file> --remove <ids|defaults|all> [--out <file>] [--force]`: writes the
  file without those categories (in place, or `--out`), through the CLI's checked writer;
  `detail.removed` lists what was removed and `detail.not_found` what was asked for but not
  there. Inspection and removal use one byte snapshot of the input, including a no-op copy.
  The file must fit the family's snapshot budget (256 MiB for Excel, 512 MiB for Word or PowerPoint).
- PDFs support `inspect` and whole-file `clean --remove all` (pdf-agent.md, Hidden data). A `--remove`
  list that names no category is a usage error.
  An unknown id is a usage error naming the valid ones. MCP `clean`.
- Both take `--password <pw>` for an encrypted Office file; a cleaned one stays encrypted
  (docs-encrypted-files.md, CLI and MCP).
- The MCP server's instructions and the agent skill (`skills/gladoffice/`: `SKILL.md` and `files.md`)
  tell an agent to run `inspect` before a file is shared and `clean` with the user's choice.

## Acceptance

`packages/ooxml-repair/tests/hidden-data.test.ts`: `inspect lists every category of a docx`,
`inspect lists every category of an xlsx`, `inspect lists every category of a pptx`,
`a clean file has no categories`, `removing each category leaves the others`,
`tracked changes are accepted, not dropped`, `hidden sheets are deleted with their references`,
`hidden slides are deleted with their notes and links`,
`picture metadata is cut without re-encoding`, `untouched parts keep their bytes`,
`nothing chosen returns the same bytes`, `the result passes the Office schema check`.

`packages/ooxml-repair/tests/hidden-data-leftovers.test.ts` (nothing removed stays anywhere in
the package; each test unzips the result and searches every part):
`accepted deletions take their pictures and embedded files with them`,
`changes of a row exception and of style and numbering definitions are found and accepted`,
`hidden runs take their pictures with them`,
`hidden text is deleted, not unhidden, and an emptied paragraph whose mark is hidden joins the next`,
`accepting revisions keeps moves-to, drops moves-from and deleted rows`,
`a footnote whose reference was deleted or hidden goes with it`,
`breaking external links keeps a linked picture with its embedded copy`, `a fully hidden field and hidden text in comments go`,
`removed hidden sheets leave no value in formula or chart caches`,
`3-D references naming a removed sheet become #REF!`,
`a removed sheet's local name becomes #REF! whole`,
`cleared hidden cells lose their hyperlinks`,
`a shared formula whose first cell is cleared is written out in the cells that remain`,
`a table reference is no external link`,
`removing the last commented sheet or slide removes its people`,
`the package thumbnail goes with any removal`, `image-only speaker notes are found`,
`PNG metadata chunks are cut`, `Content Credentials (C2PA) are cut from JPEG and PNG, other JUMBF stays`, `WebP metadata chunks are cut and its header follows`,
`GIF comments and application data are cut, the animation loop stays`,
`TIFF metadata is blanked in place, the picture and its other tags stay`, `a UTF-16 part is read and written back as UTF-8`,
`a simple field and a hyperlink whose runs are all hidden go whole`,
`an accepted deletion takes its SmartArt drawing with it, a kept one keeps it`,
`a linked value stays when hidden sheets and links go together`,
`cleared hidden cells leave no value in formula or chart caches`,
`removing a hidden slide removes only the authors no comment names any more`.

`packages/cli/tests/hidden-data.test.ts`: `inspect reports the categories as JSON`,
`clean writes a file without the chosen categories that reopens`, `clean refuses an unknown
category`, `inspect names a TIFF picture's XMP and clean blanks it`.

Pictures cut: `packages/ooxml-repair/tests/picture-metadata.test.ts`.

Every changed save: `packages/ooxml-repair/tests/old-content.test.ts`; `a changed save drops the
old thumbnail and slide titles, an unchanged one keeps every part`
(`packages/pptx-artboard/tests/doc-info.test.ts`); `a changed save drops the old thumbnail and
title lists, an unchanged one is the same file` (`apps/docs/tests/doc-info-save.test.ts`); `a
changed save drops the thumbnail, the title lists and the folder path, a plain one none`
(`packages/xlsx-gateway/tests/non-value-saves.test.ts`); `an edit leaves nothing of the content
as last saved` and `inspect names a workbook's folder path and clean removes it`
(`packages/cli/tests/hidden-data.test.ts`).

Pictures added to Word documents and workbooks: `a photo a person or the agent adds loses its camera
data and nothing else` (`packages/docs-core/tests/picture-exif.test.ts`); `Replace Image cuts the
photo's camera data` (`apps/docs/tests/coverage-d-ribbon-picture.test.ts`); `a photo a person or the
assistant adds loses its camera data and nothing else`
(`apps/sheets/tests/picture-camera-data.test.ts`); `docs apply, sheet apply and a Markdown file made
a document add a photo without its camera data` (`packages/cli/tests/picture-exif.test.ts`).

Pictures and videos in exports: `packages/artboard/src/export/picture-metadata.test.ts`,
`picture-metadata-pptx.test.ts` (`a PowerPoint export carries its photos without it`, `a photo the camera turned is drawn upright in a
PowerPoint export`, `a save or export whose cleaning code cannot load fails and writes nothing; the next one works`,
`a photo added to a deck opened from PowerPoint loses it, the deck’s own keep
theirs`); `slides apply adds a photo without its camera data, upright where a browser draws it`
(`packages/cli/tests/picture-exif.test.ts`); `a deck opened from PowerPoint exports PowerPoint onto its own file, keeping
what it cannot edit` (`packages/artboard/src/mount.test.ts`);
`packages/ooxml-repair/tests/video-metadata.test.ts`; `a photo's camera
data stays out of the PDF, its orientation does not` (`apps/pdf/tests/engine/convert.test.ts`);
`an inserted photo's camera data is cut before it is embedded` and `a photo the camera turned is
embedded upright, as it is seen` (`apps/pdf/tests/app/image-picking.test.ts`); `a photo's camera data stays out of the PDF`
and `a photo is turned by its Exif orientation, and fitted as it is seen` (`apps/svg/src/io/pdf-export.test.ts`);
`a PNG is turned by its Exif orientation too` (the same file); `a PNG its Exif turns goes into a
PDF as it is seen` (`packages/cli/tests/pdf-apply.test.ts`);
`a photo's camera data stays out of the HTML file and the website folder`
(`apps/docs/tests/html-export.test.ts`), `… out of Markdown and of the HTML made from it`
(`apps/docs/tests/docs-save-as.test.ts`), `… out of the book`
(`packages/ebook/tests/html-epub.test.ts`), `… out of the HTML` (`packages/cli/tests/docx-html.test.ts`).

E2E (`e2e/web/office-hidden-data.spec.ts`, Chromium): `Docs inspects and removes hidden
data`, `Sheets inspects and removes hidden data`, `Slides inspects and removes hidden data`.
