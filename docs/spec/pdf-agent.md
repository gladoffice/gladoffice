<!-- SPDX-License-Identifier: Apache-2.0 -->

# PDF agent

The PDF editor's side of the shared AI contract ([agent-rpc.md](agent-rpc.md)).
`apps/pdf/src/app/ai/agent-surface.ts` builds the surface with
`createAgentSurface` from `@gladoffice/platform/agent-surface`, like every other
editor. The PDF host supplies the catalog, the document text, tool execution and
`undoRun`; selection capture, one active run, serialized calls, the catalog check
and error sanitizing are the shared helper's.

AI edits are ordinary edits (owner decision, 2026-10-11): every tool that changes
the source runs through the same operation the user's own command uses
(`runDocumentOp`/`runBytesOp` via `pageActions`, `formActions`,
`annotationActions`, `decorationActions`, or an isolated text/image editing
session committed with `runBytesOp`). Each records one whole-document snapshot in
the PDF history, as a manual edit does. There is no second history, no inverse,
no receipt and no reservation.

## Catalog

| Tool                                                       | Permission      | Effect                                            |
| ---------------------------------------------------------- | --------------- | ------------------------------------------------- |
| `pdf_pages_list`, `pdf_read_pages`, `pdf_text_search`      | copy            | read                                              |
| `pdf_metadata_read`, `pdf_decorations_list`                | copy            | read                                              |
| `pdf_fields_list`, `pdf_notes_list`, `pdf_images_list`     | copy            | read                                              |
| `pdf_navigate`                                             | copy            | scrolls the view only                             |
| `pdf_pages_rotate`, `_delete`, `_insert_blank`             | assemble        | source edit (`pageActions`)                       |
| `pdf_pages_duplicate`, `_reorder`, `_reverse`              | assemble        | source edit (`pageActions`)                       |
| `pdf_pages_resize`                                         | modify          | source edit (`pageActions`)                       |
| `pdf_metadata_set`, `pdf_watermark_add`                    | modify          | source edit                                       |
| `pdf_header_footer_add`, `pdf_decoration_remove`           | modify          | source edit (`decorationActions`)                 |
| `pdf_text_replace`, `pdf_redact_text`                      | modify (+ copy) | source edit                                       |
| `pdf_image_opacity`, `pdf_image_cutout`, `pdf_image_crop`  | modify          | source edit                                       |
| `pdf_fields_set`                                           | fillForms       | source edit (`formActions.setValue`)              |
| `pdf_notes_add`, `pdf_notes_reply`                         | annotate        | source edit (`annotationActions`)                 |
| `pdf_pages_nup`, `pdf_pages_split_grid`                    | copy            | new unsaved tab (only with `openNew`)             |
| `pdf_markup_add`, `pdf_shape_add`, `pdf_textbox_add`       | annotate        | source edit (`annotationActions`)                 |
| `pdf_stamp_add`, `pdf_annotation_remove`                   | annotate        | source edit (`annotationActions`)                 |
| `pdf_field_create`, `_update`, `_delete`                   | modify+annotate | source edit (`formActions`)                       |
| `pdf_fields_reset`                                         | fillForms       | source edit (`formActions.reset`)                 |
| `pdf_fields_flatten`                                       | modify          | source edit (`formActions.flatten`)               |
| `pdf_signature_place`                                      | annotate        | source edit (attachment picture)                  |
| `pdf_pages_insert_file`, `pdf_pages_replace`               | assemble        | source edit (attached PDF)                        |
| `pdf_pages_crop`                                           | modify          | source edit (`pageActions.crop`)                  |
| `pdf_pages_extract`, `pdf_pages_split`                     | copy            | new unsaved tabs (only with `openNew`)            |
| `pdf_text_insert`, `pdf_image_insert`, `_replace`          | modify          | source edit (edit-mode commands)                  |
| `pdf_page_numbers_add`, `pdf_bates_add`                    | modify          | source edit (`decorationActions`)                 |
| `pdf_background_add`                                       | modify          | source edit (`decorationActions`)                 |
| `pdf_bookmarks_list`                                       | copy            | read                                              |
| `pdf_links_list`, `pdf_attachments_list`                   | copy            | read                                              |
| `pdf_security_read`                                        | none            | read                                              |
| `pdf_attachment_add`, `pdf_attachment_remove`              | modify          | source edit (Attachments panel; attached file)    |
| `pdf_extract`                                              | copy            | save dialog (Attachments › Save, Extract images)  |
| `pdf_bookmarks_set`, `pdf_metadata_remove`, `pdf_compress` | modify          | source edit (panel and Protect/Compress commands) |
| `pdf_accessibility_set`                                    | modify          | source edit (the repairs in Document Properties)  |
| `pdf_texts_read`                                           | copy            | read (translate-document.md, Outside agents)      |
| `pdf_texts_write`                                          | modify + copy   | source edit (Review › Translate document…)        |
| `pdf_ocr`                                                  | modify          | source edit (Convert › OCR)                       |
| `pdf_objects_list`                                         | copy            | read                                              |
| `pdf_objects_delete`, `pdf_object_transform`               | modify          | source edit (edit-mode commands)                  |
| `pdf_objects_arrange`, `pdf_text_style`                    | modify          | source edit (edit-mode commands)                  |
| `pdf_annotation_update`, `pdf_link_add`                    | annotate        | source edit (`annotationActions`, Links tool)     |
| `pdf_redact_area`, `pdf_redactions_apply`                  | modify (+ copy) | source edit (Redact area, Apply redactions)       |

A run started from a captured text selection sees only `pdf_read_selection`,
and, when the PDF allows modifying and the selection is on one page and at most
4,096 characters, `pdf_replace_selection` and `pdf_redact_selection`; when the
PDF allows annotating and the capture kept its native character range (the
PDF's own Ask AI capture does), also `pdf_markup_selection`. Page-wide
tools are not offered in such a run and are refused if called. A tool the
current permissions do not allow is left out of the catalog and refused.
`assemble` is given by the permission to change the PDF or the one to assemble its pages
(`userPermissions`; editors/pdf.md, page buttons): `PDF agent moves the pages of an assemble-only
PDF and is offered no other edit` (`apps/pdf/tests/app/pdf-agent-page-files.test.ts`).

Page numbers are one-based at the boundary and converted once. Every input is
checked against its schema by the PDF host: unknown or missing properties, page
lists that are empty, repeated or longer than 100 (1,000 for page tools), strings
over 4,096 characters, non-finite numbers and paper sizes outside 1 to 14,400
points are refused with `invalid`. Reorder needs a full permutation; delete keeps
at least one page; blank insertion adds 1 to 100 pages. No tool takes a path,
URL, save or download argument.

Text tools replace or redact one unique occurrence of exact text within a single
editable text run; an ambiguous, missing or cross-run match is refused and
nothing changes. Text of several lines (a selection over line breaks) is replaced
line by line: the replacement must have the same number of lines, each line
replaces its own line in its run, and all lines change in one history entry; a
different number of lines is refused with a message that says how many lines to
give. `pdf_redact_text` takes either one `page` and `find` or a `targets` list
(at most 50) of them, redacted in one history entry and confirmed once. Redaction refuses pending manual redaction marks (the model may apply them first
with `pdf_redactions_apply`, which the user confirms), passes the
exact phrase as `sensitiveTerms` ([pdf-redaction-text-scope.md](pdf-redaction-text-scope.md)),
and reopens its output to check that every character outside the phrase is still
where it was; otherwise nothing changes.

A captured selection becomes stale after manual text or image edits, including
edits within the same open document. Reading or replacing that selection then
asks the user to select the text again. A run refreshes its selection only after
its own successful edit. An asynchronous document operation also checks page
revisions before committing: later manual edits are retained and the AI tool
reports that the document changed and should be read again.

### Operation executors

Tools added after the first catalog are entries of `PDF_OPS`
(`apps/pdf/src/app/ai/op-catalog.ts`): each executor file declares its tools with
a JSON schema, the permissions they need and whether they edit the source, read,
or open new tabs. The surface checks the input against that schema (unknown,
missing or out-of-range properties are refused with `invalid` and the message
names the property), then calls the executor with the run's guard, so each edit
is one tagged history entry like the tools above.

- **Markup** (`markup-executor.ts`): `pdf_markup_add` searches exact text on the
  listed pages with the normal search and adds highlight, underline, strikeout or
  squiggly annotations on the matches' native text rectangles, as the text
  markup tools do. Without `occurrence` it marks every match (at most 200),
  all in one history entry; `occurrence` picks one match counted across the
  listed pages. Colours default to the user's current markup style.
  `pdf_markup_selection` marks the captured range itself. `pdf_shape_add`
  (rectangle, ellipse, line, arrow, polygon from at least 3 `points`, polyline
  from at least 2), `pdf_textbox_add` (FreeText; with `pointTo` a callout whose
  line runs from that point to a knee 20 points left of the box, as the Callout
  tool draws it) and `pdf_stamp_add` (text stamp) create the same annotations as
  the drawing tools. A FreeText (text box or callout) has a fill and a stroke colour
  like the other shapes, in the engine (`AnnotationInfo`, `AnnotationSpec`,
  `AnnotationPatch`: `interiorColor` is the fill, `color` the stroke), in the properties
  panel's Fill and Stroke and in `pdf_annotation_update`'s `fill` and `color`. In the
  file the fill is `/C` (what PDFium fills a FreeText with) and the same
  colour as `/IC`; `/DA` keeps the text colour (`rg`), and a stroke colour of its own is
  `/DA`'s `RG`, which draws no text. Without `RG` the border and a callout's line take
  the text colour. The appearance stream (`/AP`) is PDFium's own: for a callout it draws
  the text in `/TextColor` and the border and line in `/DA`'s fill colour, so while it is
  drawn `/DA` holds the stroke colour, and afterwards the text colour again; other
  viewers show that `/AP`. A viewer that regenerates the appearance instead draws the
  border in `/C`, so the callout's stroke colour is lost there. Only a callout has a stroke colour of its own: without a
  callout line PDFium draws the text and the border both in `/DA`'s colour, and an `/AP`
  of our own would need our own text layout, since `FPDFAnnot_SetAP` writes no font
  resources. So a plain text box's border takes the text colour, the properties panel
  shows no Stroke for it, and `pdf_annotation_update` refuses its `color`; `color` reads
  back as the text colour. The Text box and Callout tools write the style panel's fill,
  and no fill without one (a clear box); the Callout tool also writes its stroke colour.
  `pdf_textbox_add`'s callout is a clear box whose border and line take the text colour.
  Until 2026-12-12 the panel's Stroke edited `/C` (the fill) and its Fill `/IC` (not
  drawn), and no stroke colour could be drawn
  (`apps/pdf/tests/app/cov-review-tools.test.ts`: `callout tool draws a box in the
picked fill and stroke with a leader line`, `text box tool places a default-size box with
the style fill and opens its editor`; `apps/pdf/tests/app/cov-review-style.test.ts`:
  `annotation properties change a callout's fill and stroke; a text box has no stroke`;
  `apps/pdf/tests/engine/freetext-callout-colors.test.ts`: `a FreeText callout draws its
fill, its stroke on the border and line, and its text colour`, `editing a FreeText
callout's fill and stroke redraws them and keeps the text colour in /DA`, `a FreeText
without a callout line draws its fill and keeps its border in the text colour`;
  `apps/pdf/tests/app/pdf-agent-markup.test.ts`: `PDF agent changes a callout's stroke
colour through the annotation command`);
  `pdf_annotation_remove` deletes one named, unlocked annotation that is not a
  form widget, link, popup or redaction mark. An annotation whose contents are locked keeps
  its text and may be moved, restyled and deleted (`PDF agent keeps the text of an annotation
whose contents are locked, and may move it`). `pdf_annotation_update` changes
  such an annotation as the annotation properties panel does
  (`annotationActions.update`): stroke `color` (not on notes, stamps and text boxes without a callout line), `fill`
  or `clearFill` (rectangles, ellipses, polygons, lines and text boxes), `width`
  in points (rectangles, ellipses, lines, polygons, polylines, ink and text
  boxes, 0 to 40), `opacity` in percent (5 to 100) and `fontSize` (text boxes, 4
  to 120); as the page and the comments panel do, `contents` replaces the text of a
  note, text box or comment, `translate {dx, dy}` moves the kinds the page lets the user
  drag (rectangles, ellipses, text boxes, stamps, notes, ink, lines, polygons, polylines)
  and `rect` gives the kinds with resize handles (rectangles, ellipses, text boxes,
  stamps) a new rectangle; `translate` and `rect` together are refused. A property the
  annotation's kind does not have is refused and nothing changes. `pdf_link_add` adds a link rectangle to a web address (http, https or
  mailto) or to a one-based page, as the Links tool and its dialog do (`addLink`
  through `runDocumentOp('link')`).
- **Form fields** (`form-field-ops.ts`, shared with the command line; run by `form-field-executor.ts`): `pdf_field_create` makes text,
  checkbox, radio, dropdown, list or signature fields as the Forms tools do
  (`formActions.create`, signature fields through `createSignatureField`; never
  signed); options, export values, initial values, length limits and the type
  flags are refused on field types that do not have them (multiline, password and
  comb: text fields; multiSelect: lists; editable: dropdowns, as the field
  properties panel offers them). `pdf_field_update` and
  `pdf_field_delete` find a field by page, `fieldIndex` and its current exact
  name, as `pdf_fields_set` does, and use `formActions.update`/`remove`
  (renaming, tooltip, choices, the flags, rectangle, font size, length limit,
  text colour, border and background colour or `none`). Button fields are not
  offered (they carry actions the agent does not write). `pdf_fields_reset` and `pdf_fields_flatten` are the
  Reset and Flatten commands. Creating and changing fields needs both the modify
  and the annotate permission, as in the PDF permission bits.
- **Signatures** (`signature-executor.ts`): `pdf_signature_place` takes a
  picture the user attached to the Send (png, jpg or webp, decoded with the
  image picker's decoder, at most 16 megapixels) and places it as Quick sign
  does: inside a rectangle as an image stamp, scaled to the picture's
  proportions, or as the appearance of an empty signature field
  (`placeCapturedVisualSignature`, which also needs the fill-forms permission).
  It never signs digitally: a certificate and its password are not something a
  model should receive, so digital signing stays a user action.
- **Pages and other PDFs** (`page-file-executor.ts`): `pdf_pages_insert_file`
  inserts all or listed pages of an attached PDF after a page
  (`pageActions.insertFromFile`; after the last page it is a merge). An
  attachment that does not open without a password is refused before anything
  changes, and so is one whose permissions do not allow copying (`forbidden`, with
  `assertCopyAllowed`'s message, `src/engine/pdfium/security.ts`). Insert pages from file
  and Replace pages in the editor take another PDF's pages through one function,
  `importFilePages` (`src/engine/pdfium/pages.ts`), which refuses such a source the same
  way. Tests: `PDF agent refuses pages of an attached PDF that does not allow copying`,
  `PDF replace pages dialog refuses a source that does not allow copying`.
  `pdf_pages_replace` is Replace pages (`pageActions.replace`, which the
  dialog calls too): the listed pages give way to all or `sourcePages` of an
  attached PDF, placed where the lowest listed page was, and the same two refusals apply;
  the dock confirms it as it confirms deleting pages. `pdf_pages_extract` (listed pages,
  in order, into one PDF) and
  `pdf_pages_split` (every N pages or explicit ranges, at most 20 parts) read
  pages with the Extract command's reader and open each result as a new unsaved
  tab behind the PDF; they are offered only when the mount has `openNew`, and
  the source is unchanged. `pdf_pages_crop` is the Crop pages command
  (`pageActions.crop`, margins in points on the page as displayed, or
  `pageActions.clearCrop` with `reset`); margins that leave less than 10 points
  are refused.
- **New content** (`content-executor.ts`): `pdf_text_insert` adds text with the
  edit mode's `InsertTextCommand` at a baseline point (then `SetFontSizeCommand`
  and `SetColourCommand` when a size or colour is given); `pdf_image_insert`
  adds an attached picture with `InsertImageCommand`, fitted to the rectangle's
  proportions; `pdf_image_replace` swaps an existing image's pixels with
  `ReplaceImageCommand`, keeping its place. Each runs the command in an
  isolated editing session and commits its output with `runBytesOp`, as the
  text tools do. Both take exactly one picture: `attachment`, a library picture
  `name` (from `picture_search`) or an SVG asset `asset` (from `svg_asset_search`,
  rasterised as Insert image does); the two searches are read operations of the
  content topic (`library-executor.ts`; agent-editors.md, Library pictures and
  SVG assets in Docs and PDF).
- **Page objects** (`object-executor.ts`): the objects of the page content that
  edit mode selects, text runs and images. `pdf_objects_list` reads them per
  page: `kind` (`text` or `image`), `index` (zero-based within its kind on that
  page; an image's index is the `imageIndex` of `pdf_images_list`), `rect` in
  native points, and for text the text (at most 200 characters), `font`,
  `fontSize`, `color`, `bold`, `italic` and `outline`. Indices are read from the
  current PDF and may change after an edit, so the tools say to list again after
  changing a page. The other tools name objects as `{page, kind, index}` (at most
  200 per call) and run edit mode's own commands, selected in an isolated editing
  session as the user selects them, committed with `runBytesOp` as one history
  entry:
  - `pdf_objects_delete` is Delete (`DeleteObjectCommand`, `DeleteImageCommand`).
  - `pdf_object_transform` moves one object by `dx`/`dy` points
    (`MoveTextRunCommand`, or `SetImageTransformCommand` for an image), gives an
    image a new `rect` (resize, `SetImageTransformCommand`), and rotates an image a
    quarter turn (`rotate`: `cw` or `ccw`) or flips it (`flip`: `horizontal` or
    `vertical`, `TransformImageObjectCommand`). Text cannot be resized, rotated or
    flipped (edit mode has no such command; its size is `pdf_text_style`'s
    `fontSize`); asking for it is refused.
  - `pdf_objects_arrange` is the Arrange menu on the listed objects, one of
    `zOrder` (`front`, `back`, `forward`, `backward`), `align` (`left`, `center`,
    `right`, `top`, `middle`, `bottom`: two or more objects on a page, or one
    multi-line paragraph aligned within itself, horizontally) or `distribute`
    (`horizontal`, `vertical`: three or more objects on a page), through the
    toolbar's own handlers. A call that moves nothing is refused with the reason.
  - `pdf_text_style` restyles the listed text runs: `fontFamily`
    (`SetFontFamilyCommand`, after preparing the family's face as the font picker
    does; a family that cannot be embedded falls back to the nearest standard
    face and the result says so), `fontSize`, `color` (keeping each run's own
    alpha), `bold` and `italic` (the Bold and Italic buttons' family flip; a face
    without that style is refused, as the buttons are disabled) and
    `outlineColor`/`outlineWidth` (`SetTextOutlineCommand`; width 0 removes the
    outline).
- **Redaction areas** (`redaction-executor.ts`): `pdf_redact_area` marks one or more
  rectangles (at most 50, on any pages) as Redact area does and applies them in the
  same history entry (`markAreaRedaction`, `applyRedactions` on a private copy); the answer
  names the pages that became pictures, as a mark touches more than plain text and lines; like text redaction it refuses pending manual marks and a
  signed source. `pdf_redactions_apply` is Apply redactions
  (`protectActions.applyRedactions`, the dialog's `rasterizePages` choice, default
  off) on the marks the user drew; it refuses when there are none and on a signed
  source. Both are confirmed first (`redact`: the area's pages and how many areas,
  or a plain redaction notice).
- **Page decorations** (`decoration-executor.ts`): `pdf_page_numbers_add`
  (format with `{page}` and optional `{total}`), `pdf_bates_add` (prefix,
  zero-padded number, suffix, in the order of the listed pages) and
  `pdf_background_add` (colour and/or an attached picture) are the Page numbers,
  Bates numbering and Background commands; their dialogs and the agent call the
  same `decorationActions` functions, with the dialogs' defaults.

- **Whole file** (`file-executor.ts`): `pdf_bookmarks_list` reads the outline
  as a flat list (title, one-based level, page and the destination's `y` when it has one,
  or web link), so a list read, edited and set again keeps each position;
  `pdf_bookmarks_set` replaces the whole outline from such a list, as the
  Bookmarks panel does (`bookmarkActions.write`). Only what differs is written
  (`writeBookmarks`): a bookmark that stays keeps its object in the file, with what the list
  does not hold (another file it opens, a zoom, a colour, open or closed), and a renamed one
  keeps its target (`renaming one bookmark leaves the others byte for byte`, `adding, deleting
and indenting a bookmark leave the others byte for byte`, in
  `apps/pdf/tests/engine/navigation.test.ts`). A bookmark that opens another file has no page
  here (`a bookmark to a page of another PDF is no page of this one`); one that moves still
  opens it, also from the assistant's list, which does not name the file (`a bookmark that opens another file still does when it moves in the outline`).
  PDFium cannot move a bookmark, so one that moves is made anew and each full save gives it
  every entry the old one had (`finishOutline`); it also counts every `/Count` again
  (`a moved bookmark keeps its target, colour, style and open state, and the counts follow`).
  In a protected PDF a target that holds a string (a named place, a web or file link) is PDFium's
  rewrite of it (`bookmarks moved one after another, and in a protected PDF, keep their
colour`). A signed PDF, saved as an incremental update, keeps page and position only. A level may go at most one
  deeper than the previous item, and links are limited to http, https and
  mailto (its check, `file-ops.ts`, is the command line's too). `pdf_links_list`
  (one-based pages), `pdf_attachments_list` and `pdf_security_read` give the items
  of `pdf read --with links|attachments|security` (`read-lists.ts`):
  `pdf_security_read` is Validate signatures without the trusted-certificate check
  (`verifySignatures`, for ECDSA `verifySignaturesDetailed`: signer, time, intact,
  certificate valid, whole document) plus
  encryption and permissions, and needs no permission, as `pdf read` gives it
  without copy. `pdf_metadata_remove` is Remove metadata
  (`protectActions.removeMetadata`); it and `pdf_compress` with `removeMetadata` refuse a
  signed source, since removing metadata rewrites the file (editors/pdf.md, What redaction
  and Remove metadata take out). `pdf_compress` is the Compress command
  (`compressPdf`, the dialog's three quality presets and options); it reports each
  page it has gone through. A result that is not smaller is dropped: the file and its
  history stay as they were and the tool says it kept the original (`PDF compress
keeps the original when the result is not smaller`); with `removeMetadata` or
  `flattenAnnotations` the result is kept, and the tool says the file did not get
  smaller. `pdf_ocr` is Convert › OCR (`convertActions.ocr`, the
  dialog's action): it recognizes the listed pages (default all) and adds their
  invisible text layer as one history entry. Pages that already have text are left
  alone unless `skipPagesWithText` is false; when every page has text nothing
  changes and no entry is recorded. The languages are Tesseract codes from the OCR
  dialog's list (at most three), by default English plus the interface language, as
  for Office conversion ([pdf-office-ocr.md](pdf-office-ocr.md)); their data comes
  from our own origin. It reports one progress step per page and checks the run
  before each page, so Stop or a changed PDF ends it between pages with nothing
  changed.

Long tools (`pdf_ocr`, `pdf_compress`) report progress per page, which keeps the
call alive past the RPC's 30-second deadline up to its 10-minute cap
([agent-rpc.md](agent-rpc.md#long-calls)); the dock shows "3 of 12". A call that
outlives the cap ends the run: the tool stops at its next page, or its commit is
refused, and nothing changes. The tool asks the model to recognize a long scan in batches of about 30 pages.

Not offered (2026-10-17): password protection and removing security, and digital
signing. Passwords and certificates are secrets the model would have to receive or
choose; those stay user actions until the owner decides otherwise.

Not offered (2026-12-01): locking page objects. Edit mode's lock is a flag of the open
editor only (`SetLockCommand`): the PDF does not store it and every document operation,
the agent's own edits included, drops it when the editor re-attaches. An agent lock
would protect nothing past its own call.

### Run attachments

Tools that read a file the user attached to the Send take its zero-based index
in the attachment list the dock shows the model. The surface reads the bytes
with `AgentHostPort.readAttachment` (the PDF mount passes its host's reader to
`createPdfAgentSurface`), only for the active run and only with the extensions
the tool accepts; these tools are left out of the catalog when the host cannot
read attachments. Pictures attach whether or not the dock's text recognition (OCR)
switch is on ([ai-local-attachments.md](ai-local-attachments.md), Pictures).

### Context, summaries and confirmations

- **Context.** Without a selection the run's document context is the text of the
  first 8 pages together with `pageCount`; when the PDF is longer it also says
  which pages are not included and that `pdf_read_pages` reads them. A page
  number outside the document is refused with a message that names the page
  count. With a selection the context is the captured text; the selection's
  summary (the dock's chip) is a short label (page, length and the first words),
  so the text is not shown twice.
- **Summaries.** Each tool result carries a short summary of what it did, in the
  interface language (`aiSteps` in `src/locales`), with its one-based pages and names
  ("Filled Email", "Deleted pages 1, 9", "Redacted “phone number” (2 places)",
  "Inserted pages at the start"), never the tool's description (`PDF step summaries
follow the interface language with one-based pages`). A fill names the field by its
  label (the tooltip the form gives it), else by its name (`a PDF fill step names the
field by its label, not its id`). A save the user cancels, or one with nothing to save,
  does not read as done ("Did not save the attached file “a.txt”", "Saved no images"),
  and an attach names the file, its own name when the call gives none (`a PDF save step
the user cancels does not read as done, and an attach step names the file`).
- **Confirmations.** The destructive notice of page deletion names the pages
  (`count` and `name`, for example 2 and "4, 5"), redaction names the quoted
  phrases and how many places (`name` and `count`); area redaction names the pages
  and how many areas, and applying the user's marks gives the plain redaction notice.
- **Authors.** Notes, markup and replies the agent adds carry the user's
  annotation author name, or "AI" when none is set. On the command line the name is
  `pdf apply --author <name>` (MCP `pdf_apply` `author`); the CLI has no name setting, so
  without it the author is "AI".
- **Prompt.** The system prompt tells the model to answer questions without
  editing the document or opening tabs, to ask (or propose a plan) when a request
  is vague, to ask the user to turn on text recognition when an attachment needs
  OCR, and to cite pages with labels in the user's language.
- **Presets.** The whole-document presets are the agent dock's chips (shell.md, Agent dock;
  the ribbon has no AI controls since the owner design of 2026-12-05); the selection's
  Suggested prompts add the selection presets. In the selection's menu Fill form is disabled
  when the PDF has no form; the dock's Fill form chip is always there, and on a PDF without a
  form the model finds no fields (`pdf_fields_list`) and says so. Summarize without a
  selection covers the whole PDF: when the context holds only the first pages, it reads
  the rest with `pdf_read_pages` without asking (`the PDF Summarize preset reads every
page of a long PDF without asking`).

## Render

`render {pages?, scale?}` draws one-based pages (default: the page in view) with
PDFium as the viewer does, annotations and form fields included, and returns them as
images. It is a read tool that needs the copy permission, like `pdf_read_pages`. See
[agent-editors.md](agent-editors.md#render).

`annotations_read` is listed while the user's annotations wait to be read, and needs the copy
permission too ([ai.md](ai.md), Annotate for AI, PDF editor).

## Protected sources and bounds

- Edits use the manual operations, so a signed source is saved incrementally and
  keeps its signatures, and an encrypted source keeps its encryption, exactly as
  with the user's own edits.
- Redaction must rewrite the whole file to remove content, which would break a
  signature. On a signed source the redaction tools fail with a message and leave
  the document unchanged.
- Read output is bounded: 24,000 characters of page text, 1,000 list items. A
  derived document over 32 MiB is not opened. Image tools refuse images over 4
  megapixels.
- The surface keeps a small record (a count and a counter) for the last 64 runs
  that changed the document. An older run answers `gone`. Nothing else grows with
  the number of runs or tool calls; there is no run or call limit.

## Undo

- Each AI edit is one entry in the PDF history, tagged with its run ID. The user's
  Undo and Redo treat these entries like their own edits: newest first, one tool
  edit at a time.
- **Undo run** (`undoRun`) undoes the run's entries in one step when they are
  still the newest entries of the history, one unbroken block, and nothing has
  changed since outside that history (text typed in edit mode is not a history
  entry, so it counts as a later change). It answers `undone`.
- Otherwise it changes nothing and answers `not-latest`: the user undoes in order
  with Undo, their later edits first. This also applies when a later edit came
  between two edits of the same run, or when the run's entries fell out of the
  20-entry history.
- A run without edits, an unknown or forgotten run, or a run whose source was
  replaced answers `gone`. Saving does not count as a change.
- Undo run during an active run or a running operation answers `busy`.
- In edit mode, the keyboard and ribbon Undo/Redo use the current text/image
  command history first, then the document history when the command stack is
  empty. The ribbon stays enabled while either applicable history has an entry.
  Typing a new edit after Undo clears the document redo branch.

## Mounted output

N-up and grid outputs open with the mount's `EditorContext.openNew` as new unsaved
tabs behind the PDF ([agent-rpc.md](agent-rpc.md)); they are offered only when the
mount has `openNew`. Each output tab is saved, undone or closed on its own; undoing
the run does not close it.

## Command line and MCP

Outside agents edit a PDF file without the app: `gladoffice pdf read|apply` and the MCP
tools `pdf_read` and `pdf_apply` (packages/cli). They run the app's own code in
process, not a second implementation: `@gladoffice/pdf/headless`
(`apps/pdf/src/headless/`) opens the file with the engine (`PdfDocument`) and calls the
same engine functions the commands call (`setFieldValue`, `resetFields`, `flattenForms`,
`rotatePages`, `deletePages`, `reorderPages`, `importFilePages`, `extractPages`, saved with
`saveDocument`). Its ops validate with the app's checks: the page ops through
`preparePdfPageOperation`, the other ops through the PDF catalog's schema check
(`app/ai/op-schema.ts`), and a fill through the same field rule as `pdf_fields_set`
(`app/ai/form-fill.ts`). Form scripts do not run, as in the app until the user allows a
document's scripts: a batch that fills a field of a form with calculation or validation
scripts warns `form_scripts_not_run`, naming each such field and its script
(`total (calculation)`, `age (validation)`), so the agent knows a calculated field kept its
old value and a value was not checked; `pdf_fields_set`'s description says so (trial,
2026-12-11).

**Read.** `pdf read` (MCP `pdf_read`) adds, for the pages it reads:

- `fields`: every form field widget with `page` (one-based), `fieldIndex` (the widget's
  zero-based annotation index, as `pdf_fields_list` gives it), `name`, `type` (`text`,
  `checkbox`, `radio`, `dropdown`, `list`, `signature`, `button`), `value` (never for a
  password field), `checked` and `exportValue` (checkboxes and radio buttons), `options`
  (dropdowns and lists: `label`, `selected`), `rect` in points (`left`, `bottom`,
  `right`, `top`, origin bottom-left), `readOnly`, `required`, `maxLength` and `tooltip`
  when set. Absent when the PDF has no form (no engine is loaded then).
- `empty_reason` on a page whose text is empty: `form` (it has form fields; their
  values are in `fields`), `scan` (only pictures: a scanned page) or `blank`. The
  summary says how many pages are forms or scans.
- `--with <parts|all>` (MCP `with`, comma-separated) adds parts under their own names, from
  the store-free readers the in-app list tools call (`app/ai/read-lists.ts`;
  `@gladoffice/pdf/headless` `readPdfSections`): for the pages read, `sizes` (pdf_pages_list:
  `page`, displayed `width` and `height` in points, `rotation` in quarter turns, `label`),
  `notes` (pdf_notes_list: `page`, `name`, `subtype` as the PDF names it, such as `Highlight`,
  `Text` or `FreeText`, `contents`, `author`, `rect`; a reply
  names the note it answers in `inReplyTo`, so the items are the comment threads), `links`
  (`page`, `rect`, and `uri` or the one-based `target` page) and `images` (pdf_images_list's
  places: `page`, `imageIndex` as the image tools take it, `rect` in page points, `pixels`,
  `nested` inside a Form XObject; read by `readPageImages`, `engine/pdfium/page-images.ts`,
  the editor reader's walk without its text session, so no `editable`); for the document, `bookmarks`
  (pdf_bookmarks_list: `title`, one-based `level`, `page` and `y`, or `uri`), `attachments` (`name`,
  `description`, `mimeType`, `size` in bytes), `decorations` (pdf_decorations_list: the saved
  watermark and header/footer groups), `accessibility` (`tagged`, `title` and `language` as
  true or false, `pages_without_text`, `fields_without_tooltip` with `page` and `name`,
  `pages_without_tab_order`, `figures_without_alt` with `id`, `page`, `rect` and `decorative`:
  document-accessibility.md, Part C) and `security` (`encrypted`, the `permissions` flags and
  `signatures`: each signature's `signer`, `issuer`, `signingTime`, `reason`, `intact`,
  `certificateValid`, `coversWholeDocument`, as Signatures shows them, no trust list). An
  unknown part is `invalid_argument` naming the valid ones.
- `--find <text>` (MCP `find`) adds `matches`: pdf_text_search's hits on the pages read
  (`page`, `start`, `count`, `rects`), case-insensitive, any part of a word.
- As the in-app list tools: a list (and `security.signatures`, `matches`) stops at 1,000
  items and `truncated_lists` names the cut ones.
- **Copy permission.** Where `pdf read` assembles its answer, the copy permission
  (`userPermissions`, the decision `pdfPermissions` makes in the app; the owner password gives
  every permission) gates every part that gives the document's content: without it the page
  text and the form fields are withheld (`text: ""`, `empty_reason: "withheld"`, no `fields`,
  `detail.withheld` says why), and `--find` or a part other than `sizes` and `security` is
  refused (`unsupported`); the page count, sizes, Info and `security` are still given.

**Apply.** `pdf apply <file.pdf> --ops <file|-> [--dry-run] [--out <path>] [--force]
[--password <pw>] [--region <XX>]` (MCP `pdf_apply`) runs a batch of ops in order on one open
document. `--region` (MCP `region`) writes the `{date}` and `{time}` of headers, footers and page
numbers as that region does; without it they follow the computer's (`pdf apply --region writes
the dates of a footer and of page numbers as that region does`).
Every op has the in-app tool's name and fields; an op that takes a Send attachment in the
app takes a `file` path instead. The store-free part of each in-app op (its check and the
edit it makes) lives beside the app's executor and both call it: `annotation-ops.ts`,
`decoration-ops.ts`, `file-ops.ts` (bookmarks), `page-file-tools.ts` (crop) and
`page-operation-catalog.ts` return the edit, which the app runs through the user's own
command (`annotationActions`, `decorationActions`, `bookmarkActions`, `pageActions`) and the command line on its document
(`src/headless/edit-ops.ts`):

| Group        | Ops                                                                                                                                                                                            | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `forms`      | `pdf_fields_set`, `pdf_field_create`, `pdf_field_update`, `pdf_field_delete`, `pdf_fields_reset`, `pdf_fields_flatten`                                                                         | `pdf_fields_set {page, fieldIndex, name, value}`: text for text fields and dropdowns, `true`/`false` for a checkbox or a radio button (a radio group: `true` on the widget of the choice), text or a list of labels for a list. The field ops are the in-app tools' (`form-field-ops.ts`); the PDF is reopened after a new or changed field, so later ops of the batch find and fill it (`apps/pdf/tests/engine/headless-form-fields.test.ts`)                                                                                                                     |
| `pages`      | `pdf_pages_rotate`, `pdf_pages_delete`, `pdf_pages_insert_blank`, `pdf_pages_duplicate`, `pdf_pages_reorder`, `pdf_pages_reverse`, `pdf_pages_resize`, `pdf_pages_nup`, `pdf_pages_split_grid` | `pages` and `order` are one-based; delete keeps at least one page; reorder is a full permutation; N-up and grid split write `<name>-nup.pdf` and `<name>-grid.pdf` instead of opening a tab                                                                                                                                                                                                                                                                                                                                                                        |
| `page-files` | `pdf_pages_insert_file`, `pdf_pages_replace`, `pdf_pages_extract`, `pdf_pages_split`, `pdf_pages_crop`                                                                                         | insert and replace take `file` (a PDF path) where the app takes an attachment; extract and split write new files instead of opening tabs                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `markup`     | `pdf_markup_add`, `pdf_shape_add`, `pdf_textbox_add`, `pdf_stamp_add`, `pdf_notes_add`, `pdf_notes_reply`, `pdf_annotation_update`, `pdf_annotation_remove`, `pdf_link_add`                    | the review annotations of the Review tab; new ones say author `--author`, else "AI"; a `pdf_textbox_add` with `pointTo` is a callout: a clear box with a dark border and a straight line from the point to the middle of the box's nearest side (nearest measured to the side, not to its middle), its `/Rect` widened to hold the line (also for the Callout tool) and the box kept as its `/RD`, which readers, moves and resizes use as its `rect`; a resize keeps the line's tip and ends the line on the new box                                              |
| `signature`  | `pdf_signature_place`                                                                                                                                                                          | `file`: a PNG, or a JPEG or WebP the local browser decodes; a visual signature, never a digital one                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `decoration` | `pdf_watermark_add`, `pdf_header_footer_add`, `pdf_page_numbers_add`, `pdf_bates_add`, `pdf_background_add`, `pdf_decoration_remove`                                                           | watermark and page numbers decorate every page when `pages` is omitted; a watermark is a `text` or a picture (`file`, `attachment` in the app; `scale`, its width in % of the page's), at one of nine places or as 12 tiles (`position`), made smaller where it would leave the page or its tile, the picture held once as a form that every mark draws; positions are relative to the visible page; Unicode fallback fonts; the background's picture is a `file`                                                                                                  |
| `document`   | `pdf_metadata_set`, `pdf_metadata_remove`, `pdf_bookmarks_set`, `pdf_accessibility_set`, `pdf_texts_write`, `pdf_compress`                                                                     | the document's Info, the in-app tool's fields (Info, below); ModDate stays as it was. Remove clears the Info but Producer, as Remove metadata does (`clearMetadata`). Bookmarks: the in-app op (`file-ops.ts`). Accessibility: document-accessibility.md, Part C. Translation: translate-document.md, PDFs. Compress: the dialog's presets (`compressDocument`); a resampled image is re-encoded as JPEG in the local Chrome, Chromium or Edge, as `pdf → jpg` encodes; a result that is not smaller and removes nothing is dropped with the warning `not_smaller` |
| `redaction`  | `pdf_redact_text`, `pdf_redact_area`, `pdf_redactions_apply`                                                                                                                                   | the in-app tools' fields; see Redaction below                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

- **Attachments and images** (CLI parity, 2026-12-09). `pdf_attachment_add {file, name?,
description?}` attaches any file (`file` is a path, where the app takes a Send attachment
  of a common kind, `ATTACHABLE`); `pdf_attachment_remove {name}` removes one. `pdf_extract
{what, name?, pages?, skipSmall?, dedupe?, format?}` saves files: `what: "attachment"` the
  attached file `name`, written as `<name>-<its name>.<its extension>`; `what: "images"` the
  images on `pages` (all when omitted), written as `<name>-page<P>-image<N>.jpg|png` (the
  engine's `extractImages`, as Extract images; at most 500 per op, counted while extracting: the 501st stops it, so a large scan is refused before every image is decoded); `name` goes only with an
  attachment and the image fields only with images. One tool, not two, keeps the assistant's
  manifest within its budget (coordinator, 2026-12-09). A name is as `pdf read --with
attachments` lists it (a name the PDF already has is refused on add, and a name two files
  share is refused). Files go beside the output, as extract does; a name from the PDF keeps
  only letters, digits, `_` and `-`, and an extension that is not 1 to 8 letters or digits
  becomes `bin`. Files are written as they are (no Office repair of an attached `.docx`), and
  a name already written in the batch, in any case, gets `-2`, `-3`. In the app, `pdf_extract`
  opens the save dialog, as the panel and the command do (`app/ai/attachment-tools.ts`,
  shared). Acceptance (`apps/pdf/tests/engine/attachments-images.test.ts`): `pdf_attachment_add,
pdf_extract and pdf_attachment_remove round-trip a file`, `pdf_extract of an attachment keeps
a hostile name inside the output folder`, `pdf_extract writes the page images`, `extractImages
stops one image past its max, before decoding the rest`; (`apps/pdf/tests/app/pdf-agent-file.test.ts`):
  `PDF agent pdf_extract saves an attached file and the page images through the save dialog`;
  (`packages/cli/tests/pdf-apply.test.ts`): `pdf apply writes attached files as they are, each
under its own name`.
- `pdf_pages_add_numbers` and `pdf_pages_add_watermark`, the command line's names before the
  in-app ones, are aliases of `pdf_page_numbers_add` and `pdf_watermark_add`, with
  `fontSizePt` for `size` and `marginPt` for `margin` (agent-editors.md, Op aliases).
- **A new PDF.** `pdf apply` on a `.pdf` path that does not exist yet makes it when the
  batch starts with `pdf_pages_insert_blank` or `pdf_pages_insert_file` (`createsFile`, as
  every `*_apply` creates a file: agent-editors.md, New files; otherwise the file is not
  found). The batch starts from a PDF with no pages; a batch that leaves it without pages
  writes nothing. It is written to the path (or `--out`).
- **Permissions.** Each op needs what its in-app tool needs (`needs`, checked once before
  the op runs), with the user password or none. Everything that copies a PDF's content out
  (`convert` to pictures, text, Word, PowerPoint or Excel, `render`, and the other PDF that
  `pdf_pages_insert_file` takes pages from) opens it through one function,
  `openPdfForExport` (`src/headless/convert.ts`), which refuses it without the copy
  permission with the editor's own check (`assertCopyAllowed`); the owner password lifts every restriction.
- Decorations require owner access or modification permission, annotations annotation
  permission. One batch may decorate up to
  1,000 pages in total, counting each selected page once per operation, including implicit
  selections. Watermark text must be free of control characters. Each page number must fit
  inside its visible page at the requested size and margin.
- **Strict.** Any rejected op writes nothing: exit 1, `detail.failures[0]` with the op's
  `index`, `op`, `code`, `message` (`code`: `op_rejected`, `out_of_range` for a page outside the
  document, `target_not_found` for a field that is not at that page, index and name,
  `unknown_op` with `did_you_mean`) and `usage`, and `detail.batch` counts. The
  `--mode best-effort` run comes from the shared batch helpers.
- **Outputs.** The edited PDF goes to `--out`, else back to the input; a batch of only
  extract and split ops leaves the input alone and writes no main file. Extract writes
  `<name>-pages.pdf` and split `<name>-<first>-<last>.pdf` per part (at most 20 parts),
  next to the output (`<name>` is the output's stem), from the document as the earlier
  ops left it; an existing file is refused (`output_exists`) unless `--force`.
  `detail.outputs` lists them with their pages. A batch that changes nothing and makes one
  PDF file (an extract, say) writes it to `--out` exactly when given, unless `--out` is the
  input, which it then leaves alone with the file beside it (`pdf apply never writes an
extract over its own input given as --out`), and returns its actual path as `output_path`. `--dry-run` runs every op in memory and
  writes nothing.
- **Encrypted** sources take `--password`; edits keep the encryption, and a signed
  source is saved incrementally, as in the app. A batch that edits it returns the signed-save warning `save_notice` once. Reorder and
  reverse move the pages inside an encrypted source, as the app does (`an assemble-only PDF takes
page moves and refuses text edits`, `apps/pdf/tests/engine/headless-edits.test.ts`).
- **Redaction** (P3). A file has no pending marks of the user's, so `pdf_redact_text` and `pdf_redact_area`
  ops that follow one another are marked first and applied together before the next other op, in strict and
  best-effort mode: the first could make a page a picture without text, on which the phrase of the second is never found.
  A refusal names the op whose target it was, so `best-effort` leaves out that one only: a phrase is refused
  for the letters its own boxes touch, and where letters outside the targets of a page moved in the result,
  that page's targets are applied one after another, each on the result of the one before. A phrase of which
  an earlier target took a part says so and quotes that target (its op's number would be another one after a
  refusal in `best-effort`): the rest of it still stands in the file. Each op is one step:
  `pdf_redact_text {page, find} | {targets}` runs `redactExactTexts`, which marks all targets,
  applies them once, refuses when any character outside the phrases would move or go, and
  reopens its result to check that (on a page that became a picture nothing can move); `pdf_redact_area {areas}` marks the areas for the same run; `pdf_redactions_apply {rasterizePages?}` applies the
  Redact marks already saved in the file (drawn in the editor and saved, or by another
  program) and refuses when there are none. Text and area redaction refuse a file with saved
  marks (apply them first), as the app refuses pending marks. Every applied redaction, in the
  app and in a batch, leaves the usual black box over each region it removed (trial,
  2026-12-11; `applyRedactions`), so a reader sees that something was taken out; there is no
  option to leave the space blank. Redacted text that still stands in the bookmarks, the
  properties, the XMP metadata, an attached file or on a page is named by its place, never removed,
  and a place that was not surely read is named as not searched: in the
  tool's answer, and in a batch as the warning `redacted_text_elsewhere`. A page whose marks touch more
  than plain text and lines, or that is a scan with hidden text, becomes a picture without text: the
  warning `redacted_page_became_picture` names it by its number at that op and says that `pdf_ocr` makes it searchable again (editors/pdf.md, What redaction and
  Remove metadata take out). Form fields and notes that a mark touches or that hold the text as whole words go too: the
  warning `redacted_fields_and_notes` names the fields, and the pages of the notes. A phrase `pdf_redact_text` cannot find names itself and
  the page and says why: not in the page's text, in the value of a named form field (a filled
  value is not page text: flatten the form first, `pdf_fields_flatten`, or redact the field's
  area, `pdf_redact_area`), with a letter that does not show, or on a scan (redact the area), or found more than once (give more of the text around it, or redact its area). On a page without text that holds a picture
  the answer, the assistant's too, is that the page is a picture whose text cannot be searched, never that
  the phrase is not there: it may stand there to read. Letters beside the phrase may move by 0.05 pt, as PDFium
  rounds the kerning of a line it writes anew; 6 of 70 real files were refused for 0.015 pt and less (2027-01-01,
  `a phrase is not refused when PDFium rounds the kerning of the letters that stay`). Tests
  (`apps/pdf/tests/engine/page-tools-redaction.test.ts`): `exact text redaction leaves a black
box where the text was`, `exact text redaction names a phrase it cannot find, and a form
field that holds it`, `only the phrase another text touches is refused, and the others of its page still go`, `a
phrase is not refused for the letters an area beside it moves`, `a phrase an earlier op took a part of is said to be cut,
never missing`, `the redaction ops that follow one another in a batch are marked before one makes the page a
picture`, `a text looked for on a page that is a picture is never said to be gone` (`redaction-picture.test.ts`). All three need the modify and
  copy permissions, as the in-app tools do, and refuse a signed source (a signature with
  contents: `countSignatures`; a blank signature field signs nothing): removing content
  rewrites the file and breaks the signatures. An area outside the page's crop box is
  refused; what else a redaction removes (thumbnails, alternate text, XFA data) is in
  editors/pdf.md, What redaction and Remove metadata take out. The batch stays atomic: a refused redaction
  writes nothing. The ops' guide text says that the edited file is written over the input
  unless `--out` names a copy (the app's text speaks of its confirmation instead).
- **Hidden data** (CLI and MCP). `inspect file.pdf` lists exactly what
  `clean file.pdf --remove all` drops. A PDF is rewritten as a whole, in place or to
  `--out`. No individual id or `defaults` is accepted. Both refuse a signed or protected
  PDF, unapplied redactions, XFA, hidden layers or visibility that cannot be reduced to
  all layers on, and unreadable drawings before creating any output directory.
  The new flat page tree carries inherited geometry and only the resources used by the
  drawing. A grammar admits keys by object kind and value type. Page, form, pattern and
  glyph streams lose comments and marked content wrappers. Inline images stay intact.
  A JPEG keeps its picture and its JFIF, Adobe and colour profile segments; JP2 retains the
  signature, file type, header and codestream.
  Visible widgets become page content. Links and bookmarks retain only URI or explicit
  local targets. The catalog can retain Lang, PageLayout and PageMode. The writer draws
  every page of both files with PDFium and refuses when one differs in a pixel
  (`refuses a page that would lose something it draws`).
  The inventory groups omitted entries by `properties` (Info except Producer and XMP),
  `comments`, `attachments`, `form-data`, `scripts`, `tags` and `other` (key names).
  Structural replacements do not count. All categories have `default: false`.
  Both commands include a note of what stays: invisible OCR text, anything outside the page
  or under something else, cropped parts of pictures, font names, and data in image pixels, JPEG 2000
  comments, font programs or colour profiles. It says too that comments go with what they
  draw, such as text boxes, stamps and ink.

- **Not headless yet.** The in-app ops the command line does not run yet are the `pdf:`
  entries of `packages/cli/tests/headless-parity.json`, each with its reason (Headless
  parity in agent-editors.md). The image cut-out (owner correction, 2026-12-07: offered to
  AI) runs in the app and through the live connection (`live_tab_execute` with the tool
  `pdf_image_cutout`); `pdf apply` refuses it as `unavailable` (`detail.needs: "app"`,
  `run_in: "live_tab_execute"`) with "needs the editor's page-image session (P4); offered
  through the live connection" (a colour edit of a page image, like opacity and crop), and
  the guide says where it runs (`pdf apply refuses pdf_image_cutout and names the live
connection`, `packages/cli/tests/image-ml.test.ts`). `guide pdf` names OCR once, in its
  overview (not above every group), and the topic `guide pdf ocr` gives the route for a
  scanned PDF (below), so `guide search "ocr scanned pdf"` finds it (trial, 2026-12-11; `the
PDF guide names OCR once and guide search finds the OCR route`,
  `packages/cli/tests/guide-search.test.ts`).

- **OCR without the app** (owner decision, Alpha, 2026-12-11: OCR works headless in the
  command line and MCP, in Node, with no app and no browser). One recognizer for all of it:
  `@gladoffice/ocr` (tesseract.js on Node's worker threads, with the app's worker options
  and language codes), the pages drawn by the PDFium WebAssembly the command line already
  ships, through the editor's own `ocrPages` (`apps/pdf/src/engine/ocr`).
  - `pdf_ocr` is a headless op (group `document`, needs modify) with the in-app tool's
    fields (`pages`, `languages`: at most three of the 21 codes, `skipPagesWithText`): it
    adds the invisible text layer placed by word boxes, as Convert › OCR does, so the PDF
    becomes searchable. Without `languages` it reads English (the command line has no
    interface language). When every page already has text nothing changes and the op says
    so, without loading language data. Pages that could not be read are named in the warning
    `pages_not_read`; the others are searchable. `pdf apply` and MCP `pdf_apply` run it. Language data
    that cannot be had rejects that `pdf_ocr` op as `unavailable` with the offline advice,
    so `--mode best-effort` still applies the batch's other ops.
  - `convert` of a PDF to `docx`, `pptx` and `txt` first recognizes, on a copy, the pages
    that have a picture and no text, as the app's Convert does (pdf-office-ocr.md,
    `prepareOfficePdf`; the same page check, which also finds a picture inside a form
    XObject), and loads language data only when it finds such a page. `--ocr-lang <codes>` (MCP `ocr_lang`) picks the languages (codes
    joined by `+` or `,`; default `eng`); `--ocr-lang none` converts without OCR. A page
    OCR finds nothing on still warns `no_text_layer` to `txt`.
  - `image read <picture> --ocr [--ocr-lang <codes>]` (MCP `image_read` with `ocr: true`)
    gives the picture's text and its words, each with its box in the picture's pixels
    (origin top left), confidence, block and line, read in the best orientation
    (`recognizeBestOrientation`). The picture becomes a one-page PDF (`imagesToPdf`; PDFium
    decodes a JPEG) drawn by PDFium like a page, so JPEG, PNG, GIF, TIFF, PSD and TGA need
    no browser; WebP, BMP and AVIF are decoded as `image read` decodes them.
  - **Language data** (`<lang>.traineddata.gz`, 0.4–3.0 MB each, 26 MB for all 21) is not
    in the npm package. On first use of a language it is downloaded from our own site, at the
    path the app uses (`https://gladoffice.com/pdf/tessdata/<hash>/<lang>.traineddata.gz`),
    checked against the SHA-256 pinned in the shipped code (`@gladoffice/ocr/tessdata`; a
    test keeps the pins equal to `apps/pdf/assets/tessdata` and its folder hash), and kept
    in the command line's cache folder under `tessdata/<hash>/` (`GLADOFFICE_CACHE_DIR`,
    else `$XDG_CACHE_HOME/gladoffice`, `~/Library/Caches/gladoffice` or
    `%LOCALAPPDATA%\gladoffice\Cache`). A redirect is refused, never followed. Each download
    is written to its own temporary file and renamed, so parallel conversions never share a
    half-written file. A file whose hash differs is refused as `unavailable` and not kept. A
    tesseract.js worker whose language data cannot be read is terminated, so the process
    still exits. Offline, `GLADOFFICE_TESSDATA_DIR` names a folder of
    `.traineddata.gz` files, read as they are, and nothing is downloaded; a checkout reads
    `apps/pdf/assets/tessdata`. No other host is ever asked.
  - The bundle ships tesseract.js's Node worker and one core in `dist/ocr/` (the SIMD LSTM
    build, as the app ships one).

  Acceptance (`packages/cli/tests/ocr-node.test.ts`):
  `pdf apply pdf_ocr makes a scanned PDF searchable without the app`,
  `convert reads a scanned PDF to text and Word through OCR`,
  `image read --ocr gives the words of a JPEG with their boxes`,
  `language data is downloaded from our own site, checked and cached`,
  `parallel downloads of one language each write their own file and leave no part behind`,
  `language data whose SHA-256 differs is refused and not kept`,
  `GLADOFFICE_TESSDATA_DIR reads the language data offline`,
  `pdf_ocr on a PDF that already has text needs no language data`,
  `best-effort keeps the other ops when the OCR language data cannot be had`;
  `a worker whose language data cannot be read is terminated`
  (`packages/ocr/tests/start-failure.test.ts`);
  `a picture inside a form XObject makes a page without text a scan`
  (`apps/pdf/tests/engine/scanned-pages.test.ts`);
  `OCR runs after the Docs ops installed a DOM in the same process` (`ocr-node-dom.test.ts`:
  tesseract.js takes itself for a browser when it loads beside a `document`, so the command
  line loads it with that global out of sight);
  `the pinned language data hashes match the shipped files`
  (`apps/pdf/tests/engine/tessdata-pins.test.ts`).

**Info** (owner decision, 2026-12-03; [document-info.md](document-info.md), Agents): the
common metadata's PDF form, the same in the app and on the command line.
`pdf_metadata_set {title?, description?, keywords?, authors?, language?, creator?}` is the
shared Info op under the PDF name (`@gladoffice/gladformat/metadata-op`): `title` ↔
`Title`, `authors` ↔ `Author` (names joined with `"; "`), `description` ↔ `Subject`,
`keywords` ↔ `Keywords` (joined with `"; "`), `language` ↔ the catalog's `/Lang` (UTF-16 in PDFium's calls: until 2026-12-30 it went as UTF-8, so
other programs read rubbish and the editor missed theirs; `a PDF's language is read and written as
other programs write and read it`, `apps/pdf/tests/engine/metadata.test.ts`; the
primary language), `creator` ↔ `Creator`; a field given is set, `""` or `[]` removes it,
the others stay. `license`, `licenseText` and `source` are refused (no XMP is written). In
the app it runs `runDocumentOp('properties')` as the Properties dialog's OK does (one history
entry; CreationDate and ModDate stay as they were, so the same edit gives the same bytes:
docs/format/README.md, Common metadata, no saved times). `pdf_metadata_read` and `pdf read`'s `detail.info` give the same
fields read back (`Author` split at `;`, `Keywords` at `;` or `,`); the in-app read adds
`producer`, `creationDate` and `modDate`.

Acceptance (`packages/cli/tests/pdf-apply.test.ts`, `apps/pdf/tests/app/pdf-headless-parity.test.ts`):

- `pdf read lists form fields with page, index, type, value, options and rect`
- `pdf read says why a page has no text: a form or a scan`
- `pdf apply fills text, checkbox, radio and choice fields and flattens them`
- `pdf apply refuses a field that is not at that page, index and name, writing nothing`
- `pdf apply merges pages of another PDF at a position and deletes, rotates and reorders pages`
- `pdf apply splits by ranges into files next to the output and leaves the source alone`
- `pdf apply --dry-run validates the whole batch and writes nothing`
- `pdf apply reports every rejected op at once and applies around them with --mode best-effort`
- `pdf_apply over MCP edits a PDF with the same ops`
- `pdf apply numbers rotated pages in their visible footer`
- `pdf_apply adds a Unicode text watermark to all pages`
- `pdf apply writes a single extracted PDF to --out exactly and returns its path`
- `pdf apply points a single unknown op to the PDF guide`
- `the headless PDF ops have the in-app tools' names and fields`
- `pdf apply adds, changes and removes annotations as the PDF assistant does`,
  `pdf apply places a signature picture from a file in proportion`,
  `pdf apply inserts, duplicates, reverses, resizes and crops pages and writes N-up and grid files`,
  `pdf apply adds and removes decorations with the in-app ops`,
  `pdf apply makes a new PDF from nothing, starting with blank pages`
  (`apps/pdf/tests/engine/headless-edits.test.ts`)
- `pdf apply moves, resizes and retypes annotations as the page and the comments panel do`,
  `pdf apply draws polygons, polylines and callouts as the drawing tools do`,
  `pdf apply replaces the bookmark outline from the flat list pdf read gives`,
  `pdf apply replaces pages with pages of another PDF file`,
  `pdf apply compresses with the given JPEG encoder and keeps a PDF that would not shrink`
  (`apps/pdf/tests/engine/headless-file-ops.test.ts`)
- `pdf apply creates, fills, renames, restyles and deletes form fields`,
  `pdf apply sets a radio group and a list made in the same batch`,
  `pdf apply takes the value of a deleted field out of the file`,
  `pdf apply names the op whose tooltip a signed PDF cannot take`,
  `pdf apply refuses field arguments as the PDF assistant does`
  (`apps/pdf/tests/engine/headless-form-fields.test.ts`)
- `PDF agent reads links, attachments and security as pdf read does` and
  `PDF agent moves, resizes and retypes an annotation through the annotation command`,
  `PDF agent draws polygons, polylines and callouts through the annotation command`,
  `PDF agent replaces pages with pages of an attached PDF through the Replace pages command`,
  `PDF agent sets a field's colours and type flags as the field properties panel does`
  (`apps/pdf/tests/app/pdf-agent-file.test.ts`, `pdf-agent-markup.test.ts`,
  `pdf-agent-page-files.test.ts`, `pdf-agent-form-fields.test.ts`)
- `pdf apply makes a new PDF and accepts the former decoration names` (`packages/cli/tests/pdf-apply.test.ts`)
- Trial fixes, 2026-12-11 (`apps/pdf/tests/engine/headless-trial.test.ts`):
  `a fill warns which fields have calculation or validation scripts that did not run`,
  `a callout is a clear box whose line reaches pointTo`,
  `new annotations carry the author given, else AI` and
  `pdf read names annotation types`; `pdf apply --author names the author of new notes`
  (`packages/cli/tests/pdf-apply.test.ts`)
- `pdf apply sets the Info and pdf read reports it` (`packages/cli/tests/pdf-info.test.ts`)
- `pdf read lists notes with their replies, links, bookmarks, attachments, sizes and security`
  and `pdf read finds text on the pages read` (`apps/pdf/tests/app/pdf-headless-read.test.ts`)
- `pdf read adds attachments, sizes and security, and finds text on the pages read` and
  `pdf read refuses an unknown part, naming the valid ones` (`packages/cli/tests/pdf-hidden-data.test.ts`)
- `pdf apply redacts exact text and the text is gone after reopening`,
  `pdf apply redacts areas and applies the Redact marks saved in the file`,
  `pdf apply refuses every redaction on a signed source`,
  `pdf apply refuses area and text redaction without the copy permission`,
  `pdf apply redacts text in a PDF with a blank signature field` and
  `pdf apply removes the metadata as Remove metadata does`
  (`apps/pdf/tests/app/pdf-headless-redact.test.ts`)
- `pdf read lists the images the image tools take, nested=false` and
  `pdf read lists the images the image tools take, nested=true` (`apps/pdf/tests/app/pdf-agent-image.test.ts`)
- `apps/pdf/tests/engine/clean-copy.test.ts` covers
  `a cleaned PDF holds nothing but what the pages draw`,
  `a cleaned PDF draws the same pages`,
  `resource names that look like metadata still draw`,
  `shared forms use each page’s resources`,
  `hidden and no-view widgets leave no ink`,
  `the inventory counts discarded keys on forms and destinations` and
  `refuses unsafe rewrites and unreadable drawings`.
- `inspect and clean a PDF over MCP` (`packages/cli/tests/mcp-workflows-office.test.ts`)
- Through the commands (`packages/cli/tests/pdf-clean.test.ts`):
  `inspect and clean a PDF in place or to a copy`,
  `refused PDFs and partial removals make no folder`,
  `pdf read withholds text and form values and refuses content parts without copy`,
  `pdf apply refuses redaction without copy and redacts with the owner password` and
  `pdf read gives a rotated picture inside a rotated form its displayed box`
- `clean refuses a --remove list that names no category` (`packages/cli/tests/hidden-data.test.ts`)
- `pdf_metadata_set writes the Info through Properties' path and pdf_metadata_read gives it`
  (its ModDate unchanged)
- `PDF properties dialog writes edited metadata and supports undo` (`apps/pdf/tests/app/svelte-dialogs.test.ts`;
  OK leaves ModDate as it was)

## Acceptance

Catalog and input (`apps/pdf/tests/app/pdf-page-agent-operations.test.ts`):

- `PDF page catalog declares only read, source-edit and unsaved-output tools`
- `PDF page deletion retains a page and reorder requires a full permutation`
- `PDF page preparation neither mutates caller input nor shares mutable arrays`

Surface (`apps/pdf/tests/app/pdf-agent-surface.test.ts`):

- `PDF agent reads and mutates real documents through the manual operations`
- `PDF agent selection runs offer only the captured selection tools`
- `PDF agent refuses invalid input and tools outside the catalog without a change`
- `PDF agent run undoes as one step while it is the latest change`
- `PDF agent Undo run answers not-latest after a later manual edit and Undo works in order`
- `PDF agent Undo run answers not-latest after text typed in edit mode`
- `PDF agent Undo run still works after the document is saved`
- `PDF agent runs a hundred runs in one tab without reaching a limit`
- `PDF agent output opens a background tab and leaves the source unchanged`
- `PDF agent stops a run when the source is replaced`
- `PDF agent context of a long PDF gives the page count and says which pages are left out`
- `PDF agent refuses a page outside the document naming the page count`
- `PDF agent tool results carry short summaries of what they did`
- `a PDF save step the user cancels does not read as done, and an attach step names the file` (`pdf-agent-file.test.ts`)
- `PDF agent confirmations name the deleted pages and the redacted phrases`
- `PDF agent selection summary is a short label, not the text again`
- `PDF agent notes carry the author name or AI`
- `PDF Fill form is offered only when the PDF has a form` (`pdf-agent-entry.test.ts`)
- `PDF agent preserves manual text entered during an asynchronous AI replacement`
- `PDF captured selection refuses another matching run after manual edits`
- `PDF captured selection follows its own successful replacements`
- `PDF edit-mode shortcuts undo manual text then AI edits without leaving edit mode`
- `PDF edit ribbon undoes and redoes AI text changes`
- `PDF manual text after Undo discards the previous document redo branch`

Tools (`apps/pdf/tests/app/pdf-agent-*.test.ts`):

- `PDF selected-text replacement uses real editor commands and preserves text outside the scope`
- `PDF selected-text redaction removes only captured content from saved PDF bytes`
- `PDF agent redaction refuses a signed source with a message`
- `PDF agent replaces a multi-line selection line by line in one history entry`
- `PDF agent refuses a multi-line replacement with a different number of lines`
- `PDF agent redacts a batch of targets in one history entry`
- `PDF agent edits keep a signed source's signature`
- `PDF agent fills real fields through manual validation and saves exact values`
- `PDF agent does not expose or fill password fields`
- `exact text redaction keeps an encrypted source encrypted` (`tests/engine/page-tools-redaction.test.ts`)

Operations (`apps/pdf/tests/app/pdf-agent-markup.test.ts`):

- `PDF agent marks searched text through the annotation command and undoes the run`
- `PDF agent markup picks one occurrence and refuses missing or invalid targets`
- `PDF agent marks exactly the captured selection`
- `PDF agent draws shapes, text boxes and stamps and removes a named annotation`
- `PDF agent offers markup only when the PDF permits annotating`
- `PDF agent changes an annotation's colour, width, opacity and font size through the properties command`
- `PDF agent refuses annotation properties the annotation's kind does not have`
- `PDF agent adds web and page links through the link command`

Page objects (`apps/pdf/tests/app/pdf-agent-objects.test.ts`):

- `PDF agent lists page objects with their indices, boxes and text style`
- `PDF agent deletes text and images through the edit-mode Delete commands and undoes the run`
- `PDF agent moves, resizes, rotates and flips an image and moves text`
- `PDF agent refuses resizing, rotating or flipping text and missing objects without a change`
- `PDF agent layers, aligns and distributes objects through the Arrange handlers`
- `PDF agent restyles existing text: family, size, colour, bold, italic and outline`

Redaction areas (`apps/pdf/tests/app/pdf-agent-redaction-area.test.ts`):

- `PDF agent redacts areas through the redaction commands in one history entry`
- `PDF agent applies the user's pending redaction marks and refuses when there are none`
- `PDF agent area redaction refuses pending marks and a signed source`

Form fields (`apps/pdf/tests/app/pdf-agent-form-fields.test.ts`):

- `PDF agent creates form fields through the form commands and undoes the run`
- `PDF agent refuses field arguments that do not suit the field type`
- `PDF agent edits, deletes, resets and flattens fields through the form commands`

Signatures (`apps/pdf/tests/app/pdf-agent-signature.test.ts`):

- `PDF agent places an attached signature picture as a stamp in proportion`
- `PDF agent places a signature picture in an empty signature field`

Pages and other PDFs (`apps/pdf/tests/app/pdf-agent-page-files.test.ts`):

- `PDF agent inserts pages of an attached PDF through the insert command`
- `PDF agent refuses attachments that are not readable PDFs without a change`
- `PDF agent extracts and splits pages into background tabs and leaves the source unchanged`
- `PDF agent offers page outputs only with new tabs and caps the number of parts`
- `PDF agent crops and restores pages through the crop command`

New content and decorations (`apps/pdf/tests/app/pdf-agent-content.test.ts`,
`apps/pdf/tests/app/pdf-agent-decorations.test.ts`):

- `PDF agent adds page text with the edit-mode command and undoes it`
- `PDF agent inserts and replaces pictures from attachments`
- `PDF agent adds page numbers and Bates numbers through the decoration commands`
- `PDF agent adds a background colour beneath the page content`

Whole file (`apps/pdf/tests/app/pdf-agent-file.test.ts`):

- `PDF agent reads and replaces the bookmark outline through the bookmark command`
- `PDF agent removes metadata and compresses through the Protect and Compress commands`

Text recognition (`apps/pdf/tests/app/pdf-agent-ocr.test.ts`; Tesseract is replaced by
a fake page loop):

- `PDF agent recognizes scanned pages, reports each page and undoes them with the run`
- `PDF agent OCR leaves pages with text alone and checks its languages`
- `PDF agent OCR stops between pages when the run is stopped`

Mount (`apps/pdf/tests/app/mount.test.ts`):

- `offers attachment tools only when the shell can read run attachments`
