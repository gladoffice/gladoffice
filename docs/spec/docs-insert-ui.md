<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs Insert UI

The Insert ribbon, its menus, and its Bookmark, Cross-reference, Chart, Table,
Link and Equation dialogs render in Svelte. Temporary React adapters preserve the
existing exports used by the controller and keyboard launchers. The existing
DOCX model, insertion commands and undo history stay authoritative.

Pages retains all cover presets and removal, Blank Page and Page Break. Tables
retains its 8-by-10 hover grid and the explicit 63-column/200-row dialog. Pictures,
all shared shape presets and draw mode, both text-box modes, all WordArt presets,
Drop Cap and the five fields remain reachable. Links, bookmarks and REF fields,
comments, header/footer editing and removal, all six page-number positions,
format/removal, all symbols and all eight equations retain their behavior.

Inline insertions use the active body, header/footer or textbox editor. Commands check live
editability at activation, including async picture completion and drawing. Dialogs
capture their editor, document key and selection; replacing the document,
changing the active editor, or invalidating the captured document prevents a stale
apply. Bookmark edits may continue within the same dialog after its own changes.
Comment insertion remains available under comments-only protection.

Menus expose accessible names and keyboard navigation; Escape restores the owning
ribbon button. Dialogs use the shared focus trap and restore their launcher. Live
language switching updates existing nodes without resetting drafts or focus.
Document preview colors remain document colors. No new translations are needed.

The shared gallery data and geometry helpers are React-free in
`@gladoffice/ui/shape-library`. Until Docs switches to that entry, it retains a bounded
Apache-2.0 extraction of them, attributed to the former packages/ui/src/shape-gallery.tsx.

Routing follows the original document boundary: cover/blank pages/page breaks,
block pictures, floating shapes/text boxes/WordArt and charts act on the captured main document.
Dropped and uploaded pictures, including header and footer uploads, follow their insertion point through edits,
keep a newer selection and undo separately from typing. Pictures started at the same caret
stay in the order chosen even if they finish out of order or replace an empty
paragraph. Undoing the first leaves the next at the original caret,
even just before an existing picture
(`a picture follows its drop point through typing`, `a header upload keeps its original caret`,
`two uploads at one caret keep their order`,
`uploads in an empty paragraph keep their order when the second finishes first`,
`the middle upload lands between two pictures that finished earlier`,
`undoing the first upload keeps the second before an existing picture`).
Inline insertions never fall back to the main document when an active subeditor
lacks the required node, mark or paragraph attribute. Table, Drop Cap, bookmark,
reference, equation and field entry points reflect those schema capabilities.

**Place.** One rule for every insert command of the ribbon, the menus, the keyboard and the
assistant (`editor/place.ts`):

- An insertion goes after what is selected and never takes it: a note mark, field, citation,
  cross-reference, link or break after the selected words, a caption, table or picture after a
  selected picture or table. Only typing (a symbol is typed), a paste and a link whose words
  were rewritten in its dialog replace the selection. After a range of table cells it goes to the
  end of the text in the cell the range ends in, on no line of its own.
- Nothing cuts a table in two. With the caret in a cell, what a cell can hold stands in it: a
  picture in the line, no wider than the cell, an equation in the line, a caption as a
  paragraph with its number field, a nested table. The rest (contents, bibliography, index,
  chart, shape, text box, WordArt, a 3D picture, a blank page, a section break) goes after the
  table.
- A block goes in at the caret: between the halves of a paragraph, before one the caret starts,
  in the place of an empty one. Floating objects and charts go after the whole paragraph.
- It stays on the page and in the section of the caret. A page break belongs to the start of its
  paragraph and a section's end to the end of its own, so a block between them splits the
  paragraph: the first half keeps the break, the last ends the section. A paragraph that holds
  only one of the two is not empty.
- The caret then stands in text after what was inserted (after a new block with no paragraph
  behind it, in a new empty one), so the next letter never replaces it.
- The assistant's insertions at a place it names leave the person's caret where it is.
- A section break (Layout › Breaks) in the paragraph that ends a section makes a section of the
  text before the caret. The pages, print and PDF show a new section at once, and drop it when
  its break is deleted: each block is in the section of its place in the text
  (`the pages have the sections of the text, whatever moved`; E2E `the pages show a new section
at once and drop it when its break is deleted`). Backspace at the start of the text after a break
  deletes the break alone, in one press, and Undo brings the section back with its page setup
  (`Backspace at the start of the text after a break deletes the break alone, and Undo brings it back`).
- The list of sections is read from the text (`editor/sections-in-text.ts`), and it is the saved
  file's list: a section ends at its break, wherever the break was moved. A second copy of a break
  that is a paragraph of its own is a new break; a copied paragraph with text leaves its break
  with the original. Of a split paragraph only the half that holds the break ends the section.
- A new break holds the page setup of the part before it and how the part after it starts
  (`cut`). So Page setup right after Layout › Breaks changes the part the caret is in, and a
  deleted, moved or undone break takes both along. The opened file's sections keep theirs in the
  stores. Tests: `apps/docs/tests/section-break-setup.test.ts`
  (`cut and pasted, dragged and joined breaks: the list is the saved file's list`,
  `a random walk of breaks, deletions, page turns, Undo and Redo keeps the list equal to the file`,
  `a deleted break gives the section after it its own start back without Undo`,
  `typing does not make a new list of sections`). From a new document to the file opened again,
  with Undo, Portrait and a save in the middle: `apps/docs/tests/section-break-new-document.test.ts`.
- A header open for typing is written before a break from the ribbon goes in, and its text is
  refused when the assistant has moved its section meanwhile.

**Headers and footers.** Edit, Remove, the page number places and Remove Page Numbers act on the
page of the caret: its section and its kind (first page, odd or even), or on the header or footer
that is open. As in Word, what is linked to the previous section is written in the section it
shows, the first one when none has a header or footer of its own. A page number is a line of its
own above what the header or footer holds. Where a line has a number already ("Page 1 of 5",
"- 1 -", a number beside a logo), the place moves that line as it is; a number in a table, in a
text box or at a tab stays, and the new one joins it. Remove Page Numbers takes the numbers out
and a line only when it held nothing else: a line with a picture and a text box stay. Nothing
else is changed.

Blank Page preserves its existing top-level operation. In the middle of content,
it creates an empty paragraph with `pageBreakBefore`, then places the second page
boundary on the following paragraph; a following table uses an empty break spacer
because the table cannot carry that paragraph attribute. Existing following breaks
are retained without an extra spacer. At document end only the new blank paragraph
is needed, so no third page is appended. Text and unrelated paragraph/run attributes
survive, the caret lands inside the new blank paragraph, and one undo/redo reverses
and restores the complete insertion. The ribbon targets the main document while a
text-box editor is active, and both helper and UI retain their read-only guards.

Chart values are read as Settings › Region writes numbers (shell.md, Numbers in chart
tables), whatever the UI language. A value that is no number keeps the dialog open, which
says how many there are.
Bookmark names follow Word: a letter of any script (or an
underscore) first, then letters, marks, digits or underscores.

Acceptance tests:

- `insert-beside-selection.test.ts`, `section-break-place.test.ts`,
  `packages/docs-core/tests/sections-in-text.test.ts` (Place)
- `hf-at-caret.test.ts` (Headers and footers)
- `Docs Svelte Insert covers pages tables illustrations text links comments headers and symbols`
- `Docs Svelte Insert applies and removes Drop Cap with undo and redo`
- `Docs Svelte Insert inserts every symbol into the active editor with undo`
- `Docs Svelte Insert routes fields headers and comments with live permissions`
- `Docs Svelte Insert keeps all menu nodes and focus across 21 languages`
- `Docs Svelte Insert cancels stale menus and deferred picture insertion`
- `Docs Svelte Insert Table clamps counts and inserts nested tables`
- `Docs Svelte Insert Link preserves formatting and tooltip while editing or removing`
- `Docs Svelte Insert dialogs refuse changed documents editors and permissions`
- `Docs Svelte Insert Bookmark validates names adds jumps deletes and inserts references`
- `Docs Svelte Insert Bookmark accepts names in every script`
- `Docs Svelte Insert Chart reads the values as the Region writes them, in every UI language`
- `Docs Svelte Insert Chart reads Arabic formatted numbers`
- `Docs Svelte Insert Chart handles all kinds categories series and numeric values`
- `Docs Svelte Insert Equation previews inserts and re-edits inline and block equations`
- `Docs Insert saves Drop Cap symbols bookmarks references and equations`
- `Docs Insert removes page numbers without removing header and footer text`
- `Docs image insertion rejects a replaced document while image decoding is pending`
- `Docs shape drawing rejects a stale owner before insertion`
- `Docs shape drawing cancels listeners and delayed placement after disposal`
- `Docs disposing an older shape mode leaves a newer mode cancellable`
- `Docs Svelte Insert cover names and previews update live without replacing focused cards`
- `Docs Svelte Insert retains structural commands in the main document`
- `Docs Svelte Insert disables unsupported subeditor insertions without falling back`

- `Docs Svelte Insert references main-document bookmarks from a supported subeditor`

- `Docs Blank Page splits content around an empty page with two page boundaries and one undo`
- `Docs Blank Page preserves following paragraph attributes and an existing page boundary`
- `Docs Blank Page places a second boundary before a following table without changing it`
- `Docs Blank Page appends one final empty page without a third page`
- `Docs Blank Page helper ignores read-only and destroyed editors`
- `Docs Svelte Blank Page preserves the active textbox and inserts exactly in the main document`
- `Docs Svelte Blank Page rejects activation when editing is unavailable`

## SVG pictures

Owner decisions, 2026-11-14 (docs/spec/svg-editor.md, SVG assets and Edit in the SVG
Vector editor). Docs keeps an SVG picture as SVG, the way Word does.

- **The picture.** A picture block (`docProtected`, `blockType: 'image'`) whose picture is
  an SVG carries it in `imageSvg`, an `image/svg+xml` base64 data URL of the file as it
  is; `imageDataUrl` stays its PNG fallback (twice the picture's size, at most 4096 px a
  side), so every raster path (Crop, Edit picture, Remove background, the PDF and HTML
  exports, copy to other apps) keeps working on PNG bytes. The page shows the SVG
  (`svgPictureSrc`); a picture whose raster bytes are replaced (Crop, Edit picture, Change
  picture, Remove background, Edit image in a new tab) loses its `imageSvg` and is a raster
  picture from then on. Pictures inside text lines (run images) keep their drawing XML,
  svgBlip included, through save, and show the PNG.
- **Animated SVGs** show still: Word has no SVG animation. The page shows the drawing
  with its SMIL elements removed and every CSS animation stopped (`svgStill`, the same
  string treatment as the artboard's `artworkStill`), and the PNG fallback is drawn from
  that still. `imageSvg` and the saved svgBlip keep the file as it is, animation included,
  so Edit in the SVG Vector editor gets the drawing back with its tracks.
- **Inserting.** An `.svg` file from Insert › Picture, a drop or a paste
  (`insertImageFromDataUrl` with an `image/svg+xml` data URL) becomes an SVG picture,
  sized from its `width`/`height` (else its `viewBox`) scaled down to the text column
  (620 px) like every inserted picture. Before 2026-11-14 it was refused.
- **Saving.** A new SVG picture is written as Word writes one: an `a:blip` on the PNG with
  the Office 2016 `asvg:svgBlip` extension on the SVG (`NewImage.svg`). A copy pasted
  inside Docs keeps its SVG (the clipboard HTML carries `imageSvg` and the PNG).
- **Opening.** A docx picture block whose `a:blip` has an `asvg:svgBlip` opens as an SVG
  picture (`Block.imageSvgDataUrl`, read by docx-engine); untouched, resized or moved, its
  drawing XML and with it the svgBlip are saved as they were. When its SVG is replaced
  (Edit in the SVG Vector editor) the save re-points `a:blip` at the new PNG and writes a
  new svgBlip on the new SVG (`replaceImage.svg`); a raster replacement drops the svgBlip,
  as before.
- **Picture** (owner decision, 2026-12-03): the Insert ribbon's **Image** button
  (`data-command="insert.Picture"`) opens a menu of three: **Upload image…** (the file
  picker, as the button did before; `insert.Picture.upload`), **Image library…** and **SVG
  library…** (`insert.Picture.imageLibrary`, `insert.Picture.svgLibrary`). The two
  libraries are the shell's (libraries.md), opened to insert into this document
  (`EditorContext.openLibrary(…, { insert: true })`, kept in `linkHost.openLibrary`); they
  show only where the host has them, and SVG library only with `FEATURE_SVG` on. The chosen
  item comes back as `insertLibraryItem` (`web-svelte/library-insert.ts`, loaded on the
  first insert): a picture is inserted at the caret as an uploaded image is, named after
  it; an SVG asset as an SVG picture over its PNG fallback (above), an animated asset as a
  still picture. The place is a collapsed position, never a selection range: the caret's
  (a selection's end) when the item arrives, taken synchronously before its code loads
  or the SVG is rasterised. A caret moved or text selected meanwhile does not move it, and
  a library item never replaces a selection or a node: between blocks (a selected picture)
  it goes in as a new block there; a document changed meanwhile gets it as a new block after
  its last one. All or nothing: the conversion, size and rasterising come first and change
  nothing (no placeholder paragraph); then one synchronous step checks the document can
  still take it (the same editor, editable, Read Mode off, all its blocks loaded: a document
  still streaming its later blocks refuses, review round 4) and places caret and picture;
  the shell runs that step only while the file is writable (libraries.md, 3, One write gate).
  When it cannot, or the picture cannot be made, the item is refused and the shell opens it
  as a new file with its notice (libraries.md, 3).
- The former **SVG assets** button after Picture and its ribbon panel (the shared picker in
  a shape-palette card) are removed, with their strings; the shell's SVG library replaces
  them.
- **Edit in the SVG Vector editor.** The right-click menu of an SVG picture offers it after
  Edit image in a new tab, when the document can be edited, the host has linked tabs
  (`linkHost.openLinked`) and `FEATURE_SVG` is on; raster pictures do not offer it. It
  opens the picture's `imageSvg` bytes as `<Picture>.svg`, `image/svg+xml`, in a linked
  tab (the shell opens a linked `.svg` in the SVG Vector editor). Its Save puts the saved
  SVG in the picture as one undo step: the new `imageSvg`, a PNG fallback drawn from it,
  the height following the new aspect, the drawing XML of an opened picture kept. A
  picture that was deleted or a document that can no longer be edited answers the save as
  for every linked picture.
- **Acceptance:** (`packages/docx-engine/tests/svg-image.test.ts`) `a picture with an
svgBlip opens with its SVG beside the PNG`, `a replaced picture with an SVG writes a new
svgBlip over the new PNG`, `a resized picture keeps its svgBlip`; (`apps/docs/tests/svg-picture.test.ts`)
  `an svg data URL is inserted as an svg picture over a PNG fallback`,
  `an svg picture saves as an svgBlip over its PNG`, `an opened svgBlip picture keeps its
SVG through open and save`, `an animated svg picture shows and rasterises still`,
  `a raster replacement drops the picture's SVG`, `a copied svg picture pastes with its
SVG`, `an SVG asset from the SVG library is inserted as an svg picture fitted to the
column`; (`apps/docs/tests/coverage-b-insert.test.ts`) `Insert › Image inserts the picked
picture into the document, one undo step`, `Insert › Image's Image library and SVG library
open the shell's libraries to insert here`; (`apps/docs/tests/svg-picture.test.ts`) `a library
picture goes where the caret was when it arrived, never over text selected meanwhile`, `the
place is taken when the item arrives, before its code loads: text selected during the load
stays`, `a document changed meanwhile gets the picture as a new last block, its last picture
kept`, `a document that cannot take the item now refuses it, for the shell to open apart`,
  `nothing changes before the picture is ready: a failed rasterising leaves the document as it
was`, `Read Mode started while the picture is prepared: nothing placed, the caller opens it
apart`, `a file taken by another window while the item was prepared gets nothing`, `a document
still loading its later blocks refuses the item, never reports a lost insert`;
  `the menu offers Edit in the SVG Vector editor only on svg pictures with linked tabs and
the SVG switch`, `saving the linked svg replaces the picture's SVG and PNG as one undo
step`; E2E (`e2e/web/docs-svg.spec.ts`) `an SVG asset inserted in Docs appears as an svg
picture`, `a plain SVG icon in Docs is edited in the SVG Vector editor and the page shows
the change`.
