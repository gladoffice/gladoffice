<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs shared agent adapter

This is a provisional phase 9b adapter, not the production panel mount or Docs 6b
acceptance. The shared platform AgentSurface is the only transport contract.
Existing Docs core schemas, tools, schema and ProseMirror transactions remain the
operation authority. No provider configuration, persistence, download or export
API is exposed to document tools.

## Context and lifecycle

Inspect captures the document context, the policy and the selection. A captured
selection is never replaced when composer focus collapses the live one; it maps
through every later change of the document (the run's own edits extend it over text
inserted at its edges, the user's typing never does) and expires on source
replacement, explicit release and disposal. Read operations use the live document.
Node selections keep their exact block boundaries while mapping, so editing another
paragraph cannot turn a captured picture into a text cursor. The platform's retained
captures and active run are the selection lifetime authority: releasing temporary
captures or finishing other runs never stops mapping a still-valid selection.
Ordinary Send passes the selection ID returned by inspection into the run, even when
the caller supplied no explicit selection ID. Later clicks cannot retarget tools.

Writes prepare on an isolated real Docs editor using the canonical core executor,
then install the resulting steps on the live editor in one transaction. Failed
preparation changes nothing. Calls serialize. The adapter checks that the source is
the same and the document editable before preparation and again before installing;
a source replaced or a manual edit meanwhile fails the call with `stale` and changes
nothing. Stop aborts the call in
preparation; edits installed earlier stay in the run.

Long-form writing is advertised only with an injected Docs writer. The reusable
[writer controller](docs-writer-controller.md) supplies the framework-free
streaming, retry, partial-decision and lifecycle implementation; the production
mount injects it through the shell's credential-free writer channel. A
writer or attachment resolver that ignores cancellation cannot delay Stop forever
or commit late: its work is isolated, cancellation settles the call, and late
results are ignored. The prepared document installs as one transaction. The
production port also renders the live, history-free draft in the document.

Picture insertion requires a trusted attachment resolver and a reference of the
form `attachment:ID` in the canonical picture URL field. The ID must be explicitly
attached to this run. Picture watermarks use the same rule. Model-provided data
URLs, arbitrary external URLs and hosted search/media cannot run.
The shared session separately preserves user image inputs to the configured model.

Docs core defines no hosted tools. `web_search`, `image_search`, `analyze_media`
and `generate_image`, their host capabilities, the old desktop skill wrappers
(`docs-skill`, `files-skill`) and their dictionary strings were deleted on
2026-10-12. The agent prompt names only tools in `AGENT_TOOLS` and the adapter's
own `create_document` and `merge_records`.

## New documents

`create_document {title, content}` creates a new Word document from `content` (the
same restricted HTML as `insert_content`: headings, paragraphs, lists, tables, code
blocks, quotes, inline emphasis and links) and opens it with
`EditorContext.openNew(file, { background: true })` as a new, unsaved
`<title>.docx` tab behind the current one, as Sheets' CSV output does
(`agent-rpc.md`, Output in another tab). The HTML becomes a docx through the same
HTML import as `.html` files and HTML `w:altChunk` parts (`docs-alt-chunks.md`); no
resource is fetched. The current document is unchanged: the call is not an edit,
needs no editable document, and is not part of the run's undo. The output tab is
undone or closed on its own. The tool is advertised only when the mount has
`openNew`. Empty content, a missing title or content the import cannot convert is a tool error (`isError`) and opens nothing.

`merge_records {records, labels?}` fills the open document's fields with each record and opens
the copies as one new unsaved tab in the same way (cli-merge.md, In Docs).

## Editor commands as tools (2026-10-17)

Everything the Docs UI can do should be reachable by the agent through the same catalog
(`AGENT_TOOLS` and the `apply_ops` op registry), so the in-app dock and an outside
harness call the same tools. Each addition runs the UI's own command or store setter:

- `find_text {query, mode?, matchCase?, wholeWord?, maxResults?}` (read): the Find panel
  engine (`editor/find.ts`: literal, Word wildcards, regex). It lists each match's block
  index, table cell (row, col), character offset in its paragraph, per-block occurrence
  and context, and changes nothing, so it also runs on a read-only document. Headers,
  footers, notes, text boxes and protected blocks are not searched, as in the Find panel.
- `set_track_changes {on}`: the document's Track Changes mode (Review › Track Changes,
  the status bar button), through the controller's own setter. A document protected for
  tracked changes refuses `on: false`. The mode is not document content: it switches at
  once, even while the call is still being prepared, and Undo run leaves it alone. AI
  edits follow it unless the user overrode AI tracking in the panel.
- Pictures: `setImageProperties` takes `rotation`, `flipH`, `flipV` and `wrap` (the attrs
  the Image tab writes) and `position` (`top-left` … `bottom-right`, the Layout tab's Position
  gallery, through the same `editor/picture-place.ts`, which loads on use with the more ops,
  `loadMoreOps`; like the gallery, not for a picture inserted since opening); `crop_picture {blockIndex, left?, top?, right?, bottom?}` runs
  the Crop dialog's raster crop; `replace_picture {blockIndex, url}` is Change Picture.
  Both share `replacedPictureAttrs` with the dialogs (`editor/image-actions.ts`): an
  opened picture keeps its drawing (wrap, position) and swaps only its bytes on save.
  `replace_picture.url` follows the picture rule above: `attachment:ID` of the run only.
  Alt text of an existing picture has no UI command or save path yet and is not offered.
- 3D pictures: `insertModel3d` and `setModel3dCamera` ([docs-model3d.md](docs-model3d.md),
  AI and outside agents).
- `setLink` (apply_ops): the link mark the link dialog writes (`href`, `tooltip`) on
  found text, a whole target or the selected characters; `linkedTo` addresses existing
  links by address; `url: null` removes the whole link run, as Remove Hyperlink does.
  Addresses pass `safeLinkHref` (http, https, mailto, `#bookmark`).
- Tables (apply_ops): `setTableLayout {autoFit?, distributeColumns?, columns?,
repeatHeaderRows?}`, `splitTable {row}` and `setTableCellFormat`'s `textDirection` and
  `margins` run the Layout tab's commands (`setTableAutoFit`,
  `distributeSelectedColumns`, `setRowProps`, `splitTableAtSelection`, `setCellProps`)
  on the requested grid range of the batch document. A merged corner does not expand the range.
  Split Table cuts crossing merges above the requested row, keeping their text above. AutoFit and Distribute use the text width of
  the table's section. Distribute Rows measures rendered rows and is not offered.
- Text in tables (agent trial, 2027-01-01). `setFont` and `setParagraphFormat` on a table reach
  the text of all its cells, or of those in `target.cells {row, col, rowEnd?, colEnd?}` (0-based
  grid, as the table ops' `range`; any slot of a merged cell names it), found in the tables the
  target's other conditions leave (`target.cells reaches a merged cell from any slot, in the table
the other conditions leave`). `setFont` and `setParagraphFormat` on a selection of
  several cells are refused, as `findReplace` is. An unknown target field is refused. An inserted HTML table is
  as wide as the text (`widthPct` 100, as the ribbon's) and takes a cell's `align` or
  `text-align`; a Markdown table keeps its columns' alignment. Tests
  (`packages/cli/tests/docx-table-text.test.ts`): `an inserted table is as wide as the text and
keeps the alignment of its cells`, `setFont and setParagraphFormat on a table reach the cells the
target names`, `a target field that does not exist, and cells no op takes, are refused`;
  (`packages/markdown-docx/tests/markdown-docx.test.ts`): `a Markdown table keeps the alignment of
its columns in Word`.
- `changeCase {target, mode}` (apply_ops): the Change Case rewrite (`rewriteCase`, shared
  with Shift+F3 and the Home menu), formatting kept, tracked deletions left alone. Turkish and
  Azeri text (the run's `w:lang`, else its character style's, its paragraph style's or the
  document's, in text boxes and headers too) keeps its own i and ı
  (`follows the language of a character or paragraph style of a Word file`). A line is read as a whole, so a word or a sentence that crosses runs of
  different formatting keeps its form (`reads a sentence across the runs it is in`). Notes,
  comments and bookmarks stay, and Track Changes records it:
  `keeps notes, comments, bookmarks and struck text, and with tracking can be rejected`
  (`docx-track-ops.test.ts`). Slides and Design have no such command: their Uppercase button
  is a style, `textTransform` in the design ops. Shift+F3 and
  the menu change every selected cell of a table and keep the cells selected; the op, which knows
  a cell selection by its first cell only, refuses one, as `findReplace` does:
  `changes every cell of a selected table column, and keeps the cells selected`,
  `changeCase refuses a selection of several table cells and changes nothing`.
- `insert_break {blockIndex, kind, afterText?}`: Layout › Breaks (page, column, text
  wrapping) and Shift+Enter (line) at the spot `insert_footnote` also uses, with the
  Track Changes recorder on for tracked runs.
- `set_design {pageColor?, theme?, themeFonts?, themeColors?}`: the Design tab's Page
  Color and theme presets (by English name) through the same document stores, so Undo
  run reverts them with the body. `set_page_setup` takes `pageBorder` (Design › Page
  Borders on/off).
- `importDesignMd {markdown}` (apply_ops, alone in its call): Design › Themes › Import
  DESIGN.md… ([stylepick.md](stylepick.md), Importing a DESIGN.md as a theme). Docs-core
  hands it to the host's `AiDesignAccess.importDesignMd`, which loads the parser on use and
  writes the theme colours, fonts and heading sizes to the same document stores, so it is
  one undo step and Undo run reverts it. Only the file's tokens are read.
- `setParagraphFormat.dropCap {type: drop|margin, lines?}|null`: Insert › Drop Cap.
- Outside the app (headless parity DO4, DO5, 2026-12-07): `find_text`, `insert_break`,
  `set_design` and `replace_picture` are `docs apply` ops of the guide's `content` group
  (`findText`, `insertBreak`, `setDesign`, `replacePicture`) with the same fields. The
  first three run the in-app tool through `executeTool`; `setDesign` takes the presets
  from `editor/theme-presets.ts`, which the Design tab also uses, and the file's page
  color and theme parts are written on save. `replacePicture` reads its `url` from a
  local path, a `data:` URL or an http(s) URL, as `insertPicture` does (the CLI downloads a
  picture the user named: owner decision, 2026-12-16; architecture.md, the CLI's picture downloads),
  rejects only itself when the file cannot be read or downloaded, and writes
  `replacedPictureAttrs`. A batch of only `findText` writes no file back. `cropPicture`
  (2026-12-08) takes `crop_picture`'s fields and checks them with its `resolveCrop`,
  cuts the same whole pixels (`cropBox`, `editor/image-actions.ts`), keeps a JPEG a
  JPEG at quality 92 and writes the rest as PNG, as the canvas does; PNG and GIF are cut
  in plain JavaScript, a JPEG through the local Chrome, Chromium or Edge `image apply`
  also uses (without one, only that op is rejected). A PNG keeps its colour chunks (`gAMA`,
  `cHRM`, `sRGB` and `iCCP`, byte for byte after IHDR; `withPngChunks`), so a
  colour-managed viewer shows the kept pixels as before (a Display P3 screenshot stays P3); a
  grey PNG is written grey with alpha, as a grey ICC profile describes grey samples only. The whole picture is decoded, so
  one over 64 megapixels (256 MB of pixels, a 16,000 px scan is 977 MB) is refused from its
  header before decoding, and the editor's Crop dialog crops it. Acceptance
  (`packages/cli/tests/docx-headless-tools.test.ts`):
  `findText lists matches and writes nothing back`,
  `insertBreak and setDesign write a page break, the page color and the theme`,
  `replacePicture swaps the bytes of a picture and keeps its width`,
  `cropPicture cuts the picture as the Crop dialog does and keeps its width`,
  `cropPicture keeps a PNG's colour space: gAMA, cHRM, sRGB and iCCP`,
  `cropPicture refuses a picture over 64 megapixels before decoding it`,
  `cropPicture cuts a GIF's first frame into a PNG`,
  `cropPicture cuts a JPEG through the browser and keeps it a JPEG`.
- Paragraph format (setParagraphFormat, 2026-12-07): the Paragraph dialog and the
  direction buttons. `direction: ltr|rtl` flips each paragraph as Home › Left-to-Right /
  Right-to-Left does (`dirFlipAttrs`, `editor/direction.ts`: a left or right alignment
  swaps sides, so the logical start and end stay). `lineExact` and `lineAtLeast` (a line
  height from 1 pt to 1584 pt, twips or a length) are the dialog's Exactly and At least;
  one of them or `lineSpacing` per op, and `lineSpacing` (a multiple, `null` = single)
  clears an exact or at-least rule as the dialog does. `keepNext`, `keepLines`,
  `widowControl` and `suppressLineNumbers` are the Line and Page Breaks checkboxes, `null`
  back to the style's value. `outlineLevel` 1-9 makes a body paragraph an outline-only
  heading at that level, and 0 turns it back into body text (`setOutlineLevel`, as the
  dialog's Outline level; a heading with a heading style keeps its style's level). The
  op's `changed` counts each paragraph either change touched once, by the positions the two
  passes wrote (a format that changes nothing looks no paragraph up again).
  Acceptance (`packages/docs-core/tests/paragraph-format-op.test.ts`):
  `setParagraphFormat direction flips a paragraph to RTL and back, keeping its logical alignment`,
  `setParagraphFormat sets exact and at-least line spacing, and a multiple clears the rule`,
  `setParagraphFormat sets the pagination flags and the outline level like the Paragraph dialog`,
  `setParagraphFormat counts paragraphs that only one of keepNext and the outline level changed`,
  `setParagraphFormat with an outline level that changes nothing looks no paragraph up again`;
  (`packages/cli/tests/docx-dialog-ops.test.ts`):
  `docs apply writes direction, exact line spacing, pagination flags and outline level`.
- Find and replace (findReplace, 2026-12-07): the Replace dialog's options. Without
  `mode` and `wholeWord` the op stays plain text, as before. With either it runs the
  Find panel's engine that `find_text` uses (`compileFind`, `findInTextblock` and
  `expandReplacement`, `editor/find.ts`), paragraph by paragraph: `wholeWord`, `mode`
  `literal` (Word's `^` codes), `wildcard` (Word wildcards, `\1` in the replacement) or
  `regex` (`$1`, `$&`). `matchCase` keeps the op's default, true. A pattern that does
  not compile is refused with the engine's reason. The engine, the op without a mode,
  `setMatchedFont`, `containsText` and a note's edit find an accented letter
  however its accent is stored (editors/design-formatting.md, Find and Replace), except by
  a regular expression, a `^` code by number and a lone accent, which name the characters
  as stored. Also refused is `^p` in the replacement
  (a paragraph mark: the op edits within one paragraph). The replacement takes the
  formatting of the run the match starts in; tracked deletions are skipped.
  Whole words include combining marks. Chinese and Japanese write no spaces, so their
  characters beside a match do not make it part of a longer word, here and in Design and
  Slides (`whole words find Chinese and Japanese, which write no spaces between words`). Docs read shows a ruby's base. A literal
  find cannot cross the ruby atom, which occupies one editor position.
  Acceptance: `docs read shows ruby bases and edits after them keep the reading`.
  Acceptance (`packages/docs-core/tests/find-replace-op.test.ts`):
  `findReplace wholeWord replaces only whole words`,
  `findReplace runs Word wildcards and regular expressions with their groups`,
  `findReplace takes an accent stored as its own character, and changes exactly the letters found`,
  `a note edit takes an accent stored as its own character`,
  `findReplace without a mode stays literal, and a bad pattern or a paragraph mark is refused`;
  (`packages/cli/tests/docx-dialog-ops.test.ts`):
  `docs apply findReplace takes whole words and regular expressions`.

- Numbered headings (2026-12-24). A heading that has its number from its style is a list item
  in the editor's document (`docListItem`), as Word numbers it like one. Whoever asks whether a
  block is a heading, and of which level, asks `headingLevelOf` (`editor/headings.ts`), which
  knows the styles; no other code compares node types for it. A numbered paragraph's own outline
  level (`w:outlineLvl`, the list item's `outlineLevel`) wins over its style's, and 9 there is body
  text; it stays with the paragraph in a save, and so do the paragraph's other properties
  (`with an own outline level keeps its other properties when it is centred or split`). Promote and
  Demote replace it by the style of the new level (`takes the level Promote and Demote give it, also
over one of its own`). So such a block is a heading in
  the assistant's reads (`<h2>`, without its number, which comes from the style), in targets
  (`nodeType: 'docHeading'` and `headingLevel` match it, `docListItem` does not; `withBlockIndexes`
  resolves both), in `insertToc`, in `docs read` (`type: "heading"` with `level`, and `list`
  besides) and in `docs check`. List ops leave it alone, as every heading, and a rewrite of the
  block keeps its node, style and number. On the page it has `role="heading"` and `aria-level`,
  by which the PDF finds its bookmarks.
  Acceptance: `apps/docs/tests/numbered-headings.test.ts` (`takes the paragraph's own outline level
before the style's, also after an edit and a save`) and
  `packages/cli/tests/docx-numbered-headings.test.ts`.
- Lists (apply_ops, 2026-12-01; see List numbering below). Levels are 0-based (0 = the
  top level), as `docs read` shows `list.level`:
  - `setListLevel {target, level}`: Home › Change List Level and Tab / Shift+Tab on list
    items; other blocks are left alone.
  - `defineList {target, levels}`: Define New Multilevel List, Define New Number Format
    and the bullet library. Each level is `{format, text?, start?, indentLeft?, hanging?}`
    (`format` is a number style of the define dialogs or `bullet`; `text` the level text,
    `%1`… for the counters, default `%n.` or `•`). Levels not given continue the last
    given one's format one indent step deeper. The target paragraphs become items of the
    new list: list items keep their level, paragraphs start at level 0, headings stay
    headings (as `setList`).
  - `defineList {headings: true, levels}` (no target; trial 2026-12-11): heading
    numbering (1, 1.1, 1.1.1), as Word's Define New Multilevel List with "Link level to
    style": level n of the new definition is linked to the style of heading level n + 1
    (`w:lvl/w:pStyle`, for the given levels only) and that style gets the list
    (`w:numPr`, through `defineStyle`'s store) and its outline level (`w:outlineLvl` n for
    level n + 1), so every heading in that style is numbered, later ones too. A definition a
    style links to is saved even when no list item uses it.
    There is one such list per set of heading styles: when a list is already linked to the
    Heading 1 style (the file's own heading numbering, or an earlier `defineList headings`),
    its levels are rewritten instead of a second list being made: all nine, the ones not
    given continuing the last given one, so a Word heading list of more levels changes on
    every level (each keeps its own linked style).
    Acceptance (`packages/cli/tests/docx-heading-numbering.test.ts`):
    `defineList headings numbers Heading 1-3 through a multilevel list linked to the styles`,
    `defineList headings twice, in one batch or on a file already numbered, keeps one list`,
    `defineList headings rewrites every level of a heading list with more levels`,
    `defineList refuses headings with a target`.
  - `editListLevel {target, level?, format?, text?, start?, indentLeft?, hanging?}`: Adjust
    List Indents and Define on an existing list: one level (default: the first targeted
    item's) of the first targeted item's list definition is rewritten, so every list
    sharing the definition changes, as in Word.
  - `setNumberingValue {target, mode, value?}`: Restart Numbering, Continue Numbering and
    Set Numbering Value at the first targeted list item. `restart` starts a new list there
    at `value` (default 1); `continue` joins the list before it, and a `value` then
    advances the count to that value. The items after it in the same list follow, as in
    Word.
- `setTabStops {target, set?, remove?, clearAll?}` (apply_ops): Format › Tabs and the ruler.
  `set` adds stops or changes the one at the same position (absent fields kept):
  `{position, alignment?, leader?}`, alignment `left`, `center`, `right`, `decimal` or
  `bar`, leader `none`, `dot`, `hyphen`, `underscore`, `heavy` or `middleDot`;
  `remove` lists positions; `clearAll` removes every stop. Positions are twips or lengths
  ("3cm") from the text column's left edge, matched within half a point. The paragraph
  keeps its direct stops as the ruler writes them: a removed stop that comes from the
  paragraph style is written as a clear (`directTabStops`, shared with the ruler). A
  position with no stop to remove is an error that lists the paragraph's stops.
- `setTableRowHeight {target, rows?: {from, to}, height, rule?}` (apply_ops): Table
  Properties › Row › Specify height (`setRowProps`, the patch the dialog writes): `height`
  is twips or a length, `null` back to automatic; `rule` is `atLeast` (default) or
  `exact`; `rows` defaults to every row.
- `setTableProperties {target, align?, rightToLeft?, cellMargins?, allowRowBreak?}` (apply_ops,
  2026-12-07): Table Properties › Table's alignment (`left`, `center`, `right`: `tblAlign`),
  Columns from right to left (`bidiVisual`)
  and Options › default cell margins (`cellMar`, sides not given keep theirs, from Word's
  0 / 108 / 0 / 108 twips), and Row › Allow row to break across pages for every row
  (`setRowProps {cantSplit}`), the attrs the dialog writes. Text wrapping around a table
  measures the rendered table and is not offered; the dialog has no preferred width or
  indent field. Acceptance (`packages/docs-core/tests/table-properties-op.test.ts`):
  `setTableProperties sets the alignment, the default cell margins and row breaking like the dialog`,
  `setTableProperties refuses unknown values and an empty change`,
  `setTableProperties reverses the columns of a table in the file and turns them back`;
  (`packages/cli/tests/docx-dialog-ops.test.ts`):
  `docs apply setTableProperties and deleteTableCells write the table dialogs`.
- `deleteTableRow` and Delete Row preserve the grid outside the deleted rows. A merge
  from above shrinks. A cell starting in a deleted row that extends below the selection
  keeps its content in the same column of the next surviving row.
  Acceptance (`apps/docs/tests/table-ops.test.ts`):
  `deleting rows preserves every surviving grid position and one Undo restores the table`.
- `deleteTableCells {target, range, shift}` (apply_ops, 2026-12-07): Delete Cells › Shift
  cells left (`left`: the row ends short, as Word writes `w:gridAfter`) or Shift cells up
  (`up`: empty cells fill the bottom), the dialog's `deleteCells` on the cells of `range`
  (as `mergeTableCells` addresses them). Like the dialog it shifts only in a table without
  merged cells; the refusal names `deleteTableRow` and `deleteTableColumn`. Insert Cells
  is `insertTableRow` / `insertTableColumn`, as the dialog inserts whole rows or columns.
  Acceptance (`packages/docs-core/tests/table-properties-op.test.ts`):
  `deleteTableCells shifts the cells left or up like Delete Cells`;
  (`packages/cli/tests/docx-dialog-ops.test.ts`):
  `docs apply setTableProperties and deleteTableCells write the table dialogs`.
- Comments (2026-12-07): `edit_comment {id, text}` is the comments pane's Edit (a comment
  or a reply gets new text; author, anchor and replies stay) and `resolve_comment {id,
reopen?}` with `reopen: true` its Reopen, through the host's comments store
  (`editComment`, `resolveComment(ctx, id, done)` in the app; the open file's comments in
  the CLI, as `editComment` and `resolveComment` ops). Acceptance
  (`packages/docs-core/tests/comment-edit-tools.test.ts`):
  `edit_comment rewrites a comment and resolve_comment reopen opens the thread again`;
  (`packages/cli/tests/docx-headless-tools.test.ts`):
  `editComment rewrites a comment and resolveComment reopens a thread`.
- `insertBookmark {target, name, text?, occurrence?}` encloses the exact text in one
  target paragraph. Use a one-based occurrence to choose among repeated matches.
  Acceptance in Docs and the CLI (`packages/cli/tests/docx-dialog-ops.test.ts`):
  `insertBookmark with text bookmarks those words`. Without text, REF returns
  the whole paragraph, or for a caption (a paragraph with a SEQ
  field) its label and number, as Word's own caption bookmarks do: the bookmark is made on those
  words, by Insert > Bookmark at a caret too (`newBookmark`). A bookmark the file has around a
  whole caption stays around it, and its REF shows all of it (2026-12-31). Until 2026-12-11 the bookmark was written empty, before the
  paragraph's text, and a cross-reference went blank when Word updated its fields. `docs
check` finds a bookmark in a caption kept as a passthrough block by its original XML
  (it reported `broken_ref` for it). A HYPERLINK to a place on a web site refers to no bookmark of the file, and
  an EMF or WMF picture that cannot be drawn is not a missing one. Acceptance
  (`packages/docx-engine/tests/glad/caption-bookmarks.test.ts`): `%s on the
paragraph encloses its runs`; (`apps/docs/tests/bookmark-ranges.test.ts`, a bookmark on a caption):
  `of the file, words included, stays round all of it, and a reference shows all of it`, `made here
by %s is round its label and number, and stays there`;
  (`packages/cli/tests/docx-dialog-ops.test.ts`): `insertBookmark on a caption saves a
bookmark around its label and number, and check finds it`.
- Inserting a SEQ follows earlier restarts and repeats of that sequence. Update Fields
  refreshes caption numbers before reading their bookmarks, even for a REF above the caption.
  In a batch, field positions include all preceding edits.
  Acceptance (`packages/docs-core/tests/caption-fields.test.ts`):
  `updateFields uses the positions after earlier inserts in the batch`,
  `insertField repeats and continues a restarted caption number`,
  `updateFields refreshes a forward reference in the same pass as its caption`.
- `deleteBookmark {name}` (apply_ops, 2026-12-07): Insert › Bookmark › Delete: the name
  leaves its paragraph's `bookmarks`, as the dialog removes it; a REF or PAGEREF field
  that points at it keeps its last text, as in Word. An unknown name is refused with the
  document's bookmarks. Acceptance (`packages/docs-core/tests/bookmark-delete-op.test.ts`):
  `deleteBookmark removes a bookmark and names the others when the name is unknown`;
  (`packages/cli/tests/docx-dialog-ops.test.ts`):
  `docs apply deleteBookmark removes the bookmark from the saved file`.
- `arrangeObject {target, order}` (apply_ops, 2026-12-07): Arrange › Bring to Front
  (`front`), Bring Forward (`forward`), Send Backward (`backward`) and Send to Back
  (`back`) on the targeted pictures and text boxes, the ranks the ribbon and the context
  menu write (`zOrderAttrs`, `editor/floating-z-order.ts`): front and back are
  document-wide, an inline picture becomes a float in front of the text. A targeted text
  block arranges its run pictures (docs-picture-tab-ui.md), with a selection scope only the
  selected ones. A target without a picture or text box is refused. Acceptance (`packages/docs-core/tests/arrange-op.test.ts`):
  `arrangeObject brings a picture to the front and sends a text box to the back`,
  `arrangeObject refuses a target without pictures or text boxes and an unknown order`;
  (`packages/cli/tests/docx-dialog-ops.test.ts`):
  `docs apply arrangeObject stacks floating pictures in the saved file`.
- `setCoverPage {preset, title?, subtitle?, author?}` (apply_ops, 2026-12-07): Insert ›
  Cover Page with one of the gallery's 12 presets by id (`COVER_PRESETS`,
  `editor/cover-pages.ts`), at the start of the document and replacing an earlier gallery
  cover, as the gallery does (`setCoverPageTr`, shared with it); `title`, `subtitle` and
  `author` replace the preset's placeholder text where it has that line, and `""` leaves it
  out; the answer names the fields whose sample text is left on the cover. `preset: null` is
  Remove Current Cover Page; without a gallery cover it is refused. The ops guide sends a
  cover request to `setCoverPage`, never to plain paragraphs and a page break, which it
  could not remove. Acceptance (`packages/docs-core/tests/cover-page-op.test.ts`):
  `setCoverPage inserts a gallery cover with the given texts, replaces it and removes it`,
  `setCoverPage names the sample text it leaves on the cover, and an empty text leaves it out`,
  `setCoverPage refuses an unknown preset and a removal without a cover`,
  `the Docs guide's cover advice goes through setCoverPage, never plain paragraphs`;
  (`packages/cli/tests/docx-dialog-ops.test.ts`):
  `docs apply setCoverPage writes a gallery cover and removes it`.

The References tools use the ribbon commands on the staged document. `update_toc`
refreshes the first existing table of contents with the current headings and page
numbers. `list_sources` pages through the citation menu's tags and titles.
`add_source` returns the new source tag. `insert_citation` takes that tag and
`insert_bibliography` inserts the current source list at the captured selection.
The ribbon's index is there too: `mark_index_entry {term}` (Mark Entry, an XE field) and
`insert_index` (Insert Index, the marked terms sorted in the UI language; an error when
none is marked). All four insertions follow the end of the captured selection and
preserve its text.
References edits join the current run. Undo run and one Redo cover its sources and body
even when the editor prunes older history. Source tags retain whole Unicode characters.

Acceptance in `apps/docs/tests/shared-agent-stores.test.ts`:

- `refreshes the existing table of contents in place and undoes the refresh`
- `adds a source, cites it and saves the bibliography in the document`
- `reference insertions preserve the captured selection`
- `Undo run and one Redo restore references across history pruning`
- `a generated source tag can be cited after reopening the document`

and in `packages/docs-core/tests/reference-index-tools.test.ts`:
`mark_index_entry marks terms and insert_index lists them sorted`,
`mark_index_entry needs a term and insert_index needs marked terms`.

Outside the app (CLI parity DO2, 2026-12-06) the same tools are `docs apply` ops in the
guide's `references` group: `updateToc`, `listSources`, `addSource`, `insertCitation
{tag, blockIndex, afterText?}`, `insertBibliography {afterBlockIndex?}`, `markIndexEntry
{term, blockIndex, afterText?}` and `insertIndex {afterBlockIndex?}` run
`executeReferenceTool` (docs-core `ai/reference-tools.ts`, with the ribbon commands in
`editor/references.ts`); a block position takes the place of the selection (a citation or
an index entry goes after `afterText`, which never runs over from one table cell or paragraph into
the next, else at the block end; the bibliography and the
index after the block, else at the document end). The CLI lays out no pages: `updateToc` and `insertIndex` leave
the page numbers empty in fields marked dirty, which Word fills when it opens the file.
New sources are saved in the file's `b:Sources` part. `listSources` answers the tags as
stored, and a batch of only `listSources` writes no file back.

Acceptance in `packages/cli/tests/docx-references.test.ts`:

- `adds a source, cites it in a block and inserts the bibliography`
- `refuses an unknown tag and names the ops that give one`
- `listSources returns tags as stored and writes nothing back`
- `refreshes an existing table of contents with the current headings`
- `marks index entries and inserts the sorted index`
- `lists the References ops in the docs guide`

Captions and cross-references are already covered by `insertField` (SEQ, REF) and
`insertBookmark`. Alternative text is `setAltText`, and `check_accessibility` lists what lacks it
(document-accessibility.md). Not offered yet: shapes and Distribute Rows.

### List numbering (2026-12-01)

A new list definition, a restart and a level rewrite are not body content: the editor
keeps them as pending numbering (`PendingNumbering`: new definitions, restarted `w:num`
entries, level edits and picture bullets) until the save writes `numbering.xml`
(`SaveOptions.numbering`). The editor shows the markers from an overlay of definitions
in the editor's storage (`listNumbering.defs`). The ribbon and dialogs wrote both at
once. The staged preparation runs on a detached editor, so a definition made there never
reached the live editor's overlay; that is why list definitions were not offered before.

The rules now live in one module, `docs-core/editor/pending-numbering.ts`, shared by the
ribbon and dialogs (`numbering-actions.ts`), the agent and the command line: the pending
state, the next free list id, a level rewrite, the forward renumbering of a restart, the
pruning of unused definitions. The overlay is a function of the file's definitions and
the pending state (`pendingNumberingDefs`, `editor/numbering-overlay.ts`). The pending
state is already one of the external stores, so an AI edit carries it to the live editor
in its store step and Undo run takes it back. The controller derives the overlay from it
whenever it changes (an AI edit, Undo, Redo or a dialog) and repaints the markers; the
overlay is never a second source of truth. In the detached editor the draft's
`numberingDirty` follows its pending state, as the controller's does.

The agent reaches the pending state through `AiDocExtras.lists`, a `PendingNumberingPort`
(read the file's definitions, read and write the pending state): the in-app adapter over
the controller's store (a draft copy while a call prepares), the command line over its own
copy, which also holds the new list ids `setList` and inserted lists take; its save writes
the definitions some list item uses.

Numbers of an HTML list (2026-12-27): `<ol start>` and `<li value>` keep their numbers in a
paste, in the HTML of `insert_content`, `replace_blocks`, `write_document`, `docs apply` and
`create`, and in an imported HTML file. No list gets a definition of its own for this. The
parser notes on each new item the number its list sets (`setNumber`), the item joins the
list it would join anyway, and `settleListNumbers` (`docs-core/editor/list-starts.ts`) then
takes the note off: where the item shows another number, its list restarts there, as with
Set Numbering Value, and the later items of that list go along. A number the item has anyway
makes no restart, so an item rewritten, split or joined stays in its list. The app settles
them in its list fill (`installListNumIdFill`), in the undo step of the edit; the command
line after each op. The live draft of `write_document` shows no set numbers until it lands.
A `start` of 1 counts as none, as Word writes it on every list it copies; `<li value="1">`
restarts. Numbers over 32,767 or below 0 are left out, and `reversed` is not read. The HTML
file import goes through Markdown, which numbers only a list's first item: a list whose
numbers jump is split there, and of two neighbouring numbered lists the second is written
with `1)`, without which Markdown reads them as one. Acceptance
(`apps/docs/tests/shared-agent-lists.test.ts`, `apps/docs/tests/markdown-files.test.ts`,
`packages/cli/tests/docx-list-ops.test.ts`, `packages/markdown-docx/tests/source-blocks.test.ts`):

- `a list written with its start keeps 5, 6, 7 through a rewrite, a split and a join`
- `the number an item has anyway makes no restart, another one does`
- `a nested list keeps its own start`
- `a pasted list keeps its start and item values, also pasted into text`
- `a pasted list that starts at 1 goes on with the list around it, as before`
- `HTML import keeps the values of list items in Word`
- `docs apply and create keep the start and the item values of an HTML list`
- `neighbouring numbered lists of an HTML page stay lists of their own`

Laziness and budget (2026-12-01, follow-up): none of this is in Docs' first open beyond
the names. `ai/more-op-catalog.ts` lists the ops' names and keys (the op list and the
field checks read them at once). Their signatures, guide recipes, checks and changes
(`ai/more-ops.ts`: list-ops, tab-ops, table-row-ops, and since 2026-12-07 setCoverPage with
the cover gallery, arrangeObject and deleteBookmark, and since 2026-12-24 field-ops:
insertField, insertBookmark and updateFields) load when an `apply_ops` call holds
one of them, as the 3D ops do, and before the guide tool answers; the Design tab's theme
presets that `set_design` names load before its first call (`AiDesignAccess.presetsReady`); the ops guide is built
on each read (`opsGuide()`), and the command line loads them with its other modules. The
overlay module loads when the pending numbering is not empty, or the editor shows
something other than the file's own definitions; the define dialogs' number styles
(`editor/list-formats.ts`) and the list dialogs' numbering actions (Set Numbering Value,
Adjust List Indents, a picture bullet: `renderer/numbering-dialog-actions.ts`, with the
level rewrite `withLevelEdit` they share with the agent) load with the dialogs, and Word's
multilevel list library
(`renderer/multilevel-library.ts`) with the Multilevel List gallery or the Define New
Multilevel List dialog (`a2 Multilevel list gallery turns the paragraph into a list whose
saved definition is the preset`). All sit in the `docs-text` chunk, fetched while idle. The ops guide has a
recipe for each (`the ops guide shows the list, tab-stop and row-height recipes`). Without
that access (a mount with no stores) `defineList`,
`editListLevel` and `setNumberingValue` fail with "list definitions are not available
here"; `setListLevel` needs none. Acceptance of the field ops
(`packages/docs-core/tests/more-ops-alias-load.test.ts`): `insertField, insertBookmark and
updateFields are listed at once and load with their first apply_ops`.

`insert_image` (download a URL) stays CLI-only: in the app, pictures come only from run
attachments, because a browser fetch of a model-chosen URL is a third-party request the
user did not make (AGENTS.md) and most image hosts refuse cross-origin reads anyway.

## Render

`render {pages?, scale?}` draws one-based pages of the pagination preview with the
PDF export's page-picture pipeline (`sheetPictures` in `web/pdf-export/render.ts`),
text included. A closed preview opens for the render and closes again; the mount
passes the preview switch as `DocsAgentOptions.pagePreview`. The picture, like the PDF
export, never shows the editor's yellow AI-change highlight (`.ai-changed`): the model
read it as document formatting and tried to remove it. See
[agent-editors.md](agent-editors.md#render). The render reports progress once the pages
are chosen and after each page it draws, so a render that is slow but working keeps
its call alive past the 30-second deadline ([agent-rpc.md](agent-rpc.md), Long calls;
`Docs render reports each page it draws, which keeps a slow render alive`).

A blank page is never reported as a plain success. Each page picture is checked for
ink (any pixel that differs from the page's own colour). When the one page of a
document that has content comes out blank, the preview had not caught up: the render
tries once more and then fails with "the page preview showed no content", so the model
does not describe a page it did not see (`a render whose only page is blank while the
document has content fails`). Otherwise a blank page is rendered and the output says
so ("Page 2 is blank.", "The document is empty, so the page is blank.";
`a render of a blank page says the page is blank`). The ink check runs on the real
picture in the browser (`e2e/web/agent-render.spec.ts`): `Docs render says an empty
document's page is blank`, while `render shows the AI Docs pages from the page preview`
finds ink on a page with text (no blank note).

## Edits by block index

The model addresses blocks by their numbers (below). An edit after the user changed the
document is refused with the changed blocks in words ([agent-rpc.md](agent-rpc.md), Places),
whatever it addresses and however: a block, the selection or a document-wide setting. Layout
results (contents page numbers) and a large file's streamed tail are no one's change.

## Block numbers

A `blockIndex` in the app is a block's name, not its place (2026-12-24;
`packages/docs-core/src/ai/block-numbers.ts`). The first look at the document numbers its
blocks 0, 1, 2…; from then on a number stays with its block, whoever types, adds, moves,
deletes or undoes, and a new block gets a number no block ever had. So calls of one turn and
the ops of one batch never shift each other, a `docnav://block/N` link leads to the block it
was written for, and a number from any read means what was read. The block list keeps document
order (`4, 57, 5`), a range `4-5` reads what stands between the two now, an edit's answer
names the new blocks by their numbers, and a call that names a block that is gone is refused.
Whether the model has seen what the block holds now is another question (above).

After a change a block is found first as the same ProseMirror node (Undo brings the node
back, so a move undone has its numbers back), then by where its content went, then by its
words, then as the one written anew after the same block. Tracked changes (`r1`, `r2`…) keep
their ids too: accepting one renames no other, and one that is gone or was edited since is
refused by its id. Track Changes marks only the blocks a `moveBlocks` moves, and their numbers
go with the inserted ones. A document nobody numbered counts from its top, so `docs apply` and
its batches are as before (stable ids there: [agent-editors.md](agent-editors.md), Docs block
ids). A `section` keeps its number by its last block, so a break added before it does not shift
it; one whose break is gone is refused. Table rows and columns have no names: a call after one
that adds a row counts the table as it then is. `replace_blocks` refuses a range when other blocks
stand between its two now, or one it names stands elsewhere.

Matches are counted by one function (`liveMatches`) for `find_text`, `setLink` and
`add_comment`: in the text without tracked deletions, also across formatting.

- `while the user types, adds, joins and moves blocks`
- `when blocks are pasted at its start`
- `when a move is undone and redone`
- `and a deleted one has it again after Undo`
- `and the ops of one batch and the calls of one turn never shift it`
- `an index written as text is the number too, not a place`
- `a moved paragraph without words keeps its number`
- `a range whose blocks were moved apart is not replaced`
- `a section keeps its number when a section break is added before it`
- `the answer of setCoverPage gives the numbers its blocks have`
- `a tracked move marks only the moved block, and its number goes with it`
- `a tracked change keeps its id while others are accepted, a changed one is refused`
- `find_text, setLink and add_comment count the same matches, without tracked deletions`
- A comment's text that stands in another block: the refusal names the blocks that hold it
  (`names the block that holds the text when the given one does not`,
  `apps/docs/tests/ai-comment-tools.test.ts`).
- `random steps of a person and an agent, run %i`
- `a cited block is found after the user added one before it, a deleted one leaves the view`

Step summaries (the dock shows them as given) are in the interface language and never
show block indexes: they count paragraphs and name the heading the range sits under
("Replaced 2 paragraphs under “Results”"; `step summaries count paragraphs and name the
heading they are under`). The tool output for the model keeps the indexes. An
`apply_ops` batch with more than three changing ops reads as one line, "Formatted 12
paragraphs" (formatting ops only) or "Edited 12 paragraphs", counting the top-level
blocks it changed or removed; the model still gets every op's result (`a large
apply_ops step summary collapses to the paragraphs it changed`). The Render step reads
"Rendered page 3" in the interface language.

The `apply_ops` result for the model also names, per op with a `target`, the top-level
blocks it changed, so a miscounted `blockIndexes` list shows (2026-11-13; a model
listed `[2, 3, 4, 7, 8, 10]` for "all body text", restyled the Budget heading at 4,
missed the paragraph at 5 and could not tell from "Updated text style on 6
paragraph(s)"). One English line per such op follows the summary:
`op #1 setFont changed blocks 2 (paragraph "Acme Corp completed…"), 4 (heading 1
"Budget"), …`. Each block is its index, its kind (`paragraph`, `paragraph, style
Title` for a paragraph style other than Normal, `heading N`, `list item`, `table`, a
protected block's label) and the start of its text; an op lists at most 12 blocks, then
"and N more". Ops that add, remove or move blocks are not listed. The dock receipt is
unchanged (`apply_ops tells the model which blocks a targeted op changed`,
`the changed-block list stops at 12 and counts the rest`).

The ops guide steers "all body text" or "all paragraphs" to `target: {nodeType:
"docParagraph"}` instead of a hand-made `blockIndexes` list, and says what that type
covers: headings (`docHeading`) and list items (`docListItem`) are not docParagraph,
and a Title-style paragraph is, since only a style with a heading or outline level
opens as a heading. To leave the title out, the model combines the nodeType with
`blockIndexes` that skip it; conditions are ANDed, so headings in that range stay
out (`nodeType docParagraph targets body paragraphs and the title, not headings or list
items`, `the ops guide steers all body text to nodeType docParagraph`).

HTML list items keep text, paragraphs, nested lists and tables in source order.
Only the first paragraph carries the item number.

A heading the AI makes (an `<h1>`–`<h6>` in inserted or replacing HTML, the streamed
draft, or `setHeadingLevel`) takes the open document's own style for its level at once,
the one the save writes (the first style with that heading level), so it shows the
document's heading look before a save; a document without a style for that level
leaves it unstyled, as before (2026-11-13; an evaluation's AI-added Heading 1 showed the
default look until reopened) (`an AI-inserted heading gets the document style for its
level`, `setHeadingLevel gives the heading the document style for its new level`).

Block indexes are tool vocabulary: the prompt tells the model never to write them to
the user ("block 126") and to name a place by its heading or a short quote instead
(`the Docs prompt keeps block numbers out of replies to the user`).

A vague request that does not say what to change ("Make it better.") is not edited on
a guess: the prompt tells the model to ask what to change, or to propose a short plan
and wait, before editing, as the PDF prompt does (`the Docs prompt asks before editing
on a vague request`).

## External stores and history

The controller exposes `agentStores`, a port over its existing FileActionContext
and ReviewContext. Preparation uses copies of those stores and existing review,
header/footer, section, style and note helpers. No live setter, focus action or
save callback runs during preparation. In particular, the manual section-break
wrapper schedules saving, so the adapter reuses its pure PM/section operations
without that UI wrapper. Legacy UI remains unchanged.

External-store patches are real ProseMirror history steps, installed alongside
body steps in the same normal transaction. The history plugin outlives the panel
and provider so ordinary undo/redo remains available after adapter disposal.
Snapshots cover comments, notes, all header/footer variants and section links,
sections and dirty metadata, style definitions, complete watermark state, and the
other FileActionContext content stores. Only changed values are installed. A store
value or comment/note/style entry the user changed after the patch keeps the user's
version when the patch is undone or redone; the undo itself never fails. Transactions
without a store step never snapshot the stores.

One run is one undo group. The first edit of a run starts a new ProseMirror
history event; later edits of the same run join it, as long as the history and
document are still where the run's previous edit left them (a manual edit in
between starts a new event). Ending the run closes the group. "Undo run" runs the
editor's normal undo while the run's group is still the latest event; after a later
manual edit it answers `not-latest`. Comments, notes, headers, sections, styles and
watermarks are in the same history steps, so they undo together with the body.

An edit the editor makes in reaction to the run's edit joins the run's event: list
items made where the document had no list get their list (numId) from the
controller's fill, which appends to the edit that made them. A separate event would
be undone alone and filled again at once, so neither Undo run nor the editor's Undo
could get past it. Undo run counts the run's history events as they are created, including when a
ribbon refresh closes a group. Pruning older history leaves that count intact.

What changes the document outside the history is no later edit. After a repagination the editor
rewrites the page numbers of the contents lines (`applyTocPageDisplays`) that way, and a large
file's tail is added that way as it loads; a run whose last edit left the
document just before such an update still counts as the latest, so its next edit
joins its event and Undo run still works (`a contents page-number refresh after the
run's edit is not a later edit`).

## Selection queues

The editor-owned queue port uses existing queue anchors and canonical queue helpers.
Preparation returns one opaque batch selection ID, bottom-up execution instructions,
queue-order display text and live/orphan state. The captured authority consists of
the queued top-level block ranges. A tool changing a gap or document-wide external
store is rejected before installation. No queue entry is consumed by preparation.
On runtime acceptance only unchanged prepared entries are consumed, including
orphaned entries; edits/new entries made while acceptance was pending survive.
The capture is released after rejected Send or run settlement. Locate uses actual
anchors; refresh handles external controller queue/locale updates. Clear confirmation
belongs to the shared panel. The factory supplies this behavior but is not mounted.

## Command line and MCP fixes (2026-10-28)

From the MCP test pass of 2026-10-28 (Docs and document conversions):

- A tracked deletion of a whole paragraph or block is recorded as that, never as a formatting
  change of the one that slid into its place (docs-word-fidelity.md, 10, Recording). A whole inserted or deleted paragraph is saved
  as Word writes it (each run in `w:ins` / `w:del`, deleted text as `w:delText`, the
  paragraph mark marked in `w:pPr/w:rPr`), never as a `w:del` around a `w:p`, which Word
  reports as damaged and LibreOffice drops. It reads back on the runs and the mark. A whole inserted or deleted table carries the mark on every row
  (`w:trPr/w:ins`, `w:del`) and on its paragraphs and runs, which is Word's form; a wrapper
  around `w:tbl` is only read, from older files. A table all of whose rows one author
  inserted (or deleted) reads back as one block revision. Another reviewer's marks inside
  the table stay. Acceptance (`packages/docx-engine/tests/block-revision-xml.test.ts`:
  whole-table revisions in Word form; `packages/cli/tests/docx-track-ops.test.ts`):
  `a table inserted or deleted with tracking is saved with marks on its rows`.
- With tracking, `setTableCell` strikes the old text and inserts the new one, in the
  formatting the cell has: `setTableCell with tracking records the old and the new text`.
  Without tracking it refuses a cell whose replaced text carries a comment or a tracked
  change: `setTableCell without tracking refuses a cell with someone's tracked change`.
- `before` picks changes by the writer's clock, which `w:date` keeps with a `Z` it does not mean:
  a moment with a zone is turned into it, a day alone begins at midnight:
  `a change is before a moment by the writer's clock`.
- An edit made while tracking that leaves no tracked change (headers and footers, notes,
  page setup, styles, pictures…) says in its answer that it was applied directly. This is
  measured on the document before and after, not kept as a list of ops:
  `an edit Track Changes cannot record says so`. When one call holds several ops, the
  answer names the ops concerned: `in one call, only the ops Track Changes cannot record are named`.
- In an untracked HTML rewrite, a protected block or paragraph returned unchanged at
  the same position keeps its original content. Explicit blank paragraphs, spaces and
  cell breaks survive a change to nearby text.
  `a protected picture stays a picture beside a rewritten word`,
  `a blank paragraph keeps its page break between rewritten paragraphs`,
  `an unchanged paragraph keeps its inline control beside a rewritten word`,
  `a rewritten paragraph keeps tabs and nonbreaking spaces`,
  `a changed cell keeps its leading and trailing blank paragraphs`,
  `a changed cell keeps its text spacing`.
- In restricted HTML, `<img data-keep="…">` stands for an inline object, in cells too. Its
  mark is made from the object, so it is the same whichever blocks are read. Plain and
  tracked replacements take each original of the replaced blocks once, ignore unknown marks
  and report omissions. A partial control
  stays on its unchanged text.
  `a word change keeps a picture in a paragraph and a cell`,
  `a picture read with the whole document stays when its block alone is rewritten`,
  `two pictures can trade places without changing text`,
  `leaving out a picture deletes it and reports it`,
  `Reject All restores the word and picture after a tracked rewrite`,
  `a partial control stays on its text beside a changed word`.
- A tracked rewrite, insertion or replacement is a plain edit under Track Changes with the agent's
  name, so it looks and settles as the same edit of a user (docs-word-fidelity.md, 10):
  `that writes in an empty paragraph leaves nothing after Reject All`.
- A tracked rewrite of a table (or another block marked as a whole) strikes the old block and
  adds the new one without the comments and tracked changes of the old, which stay with it; a
  block the same author's pending insertion added is replaced, not struck. A paragraph that
  holds only pictures or notes is struck like text:
  `rewriting a table the same author inserted leaves nothing of the first draft on reject`,
  `a tracked table rewrite leaves comments and changes with the old table`,
  `a tracked rewrite of a paragraph with only a note or pictures strikes them through`.
- `reject_changes` with a selector takes back only the deletion when one author deleted text
  another inserted; the insertion stays pending. `all` rejects both:
  `rejecting one author's deletion of another's inserted text leaves the insertion pending`.
- `a flat same-kind list rewrite keeps each level and repeats the last for extra items`.
  Items nested in the new HTML count their levels from the first replaced item.
  A different list kind starts its own numbering.
- Marks a rewrite would lose: `docs read` names a block's footnotes, endnotes, comments
  and tracked changes in `holds` (a note mark also reads as `[footnote 2]`).
  Without tracking, `replace_blocks` refuses a range whose marks the new blocks do not
  carry, each tracked change counted; the refusal names the blocks, what they
  hold, and what to do instead (`findReplace` on the block, or remove the marks first).
  `replace_selection` refuses in the same words; a comment that also covers words beside the
  selection, or the first of the replaced ones, stays:
  `replace_selection refuses to drop a note, a comment or a tracked change inside the selection, and names them`.
  `write_document` with `replaceDocument` replaces all, as the user asked for that.
  With tracking the old blocks stay, struck through, with all they hold, and text another
  author deleted stays their deletion: `docs read names what a block holds`,
  `replaceBlocks refuses to drop a note, a comment or a tracked change, and names them`,
  `a tracked rewrite leaves another author's deletion theirs`,
  `an untracked table rewrite refuses when one of two changes by one author would go`.
- `findReplace` without a target also changes headers, footers, notes and text boxes, by the
  code of the panel's Replace All (docs-navigation-ui.md); one with a target changes the body
  only. Its answer (and its refusal, when nothing matched) names the comments, protected blocks
  and other places where the text is still found:
  `findReplace over the whole document also changes headers, notes and text boxes, and names what stays`,
  `the assistant's findReplace without a target does the same, and says where the text stays`.
  In a deck, `remaining` names speaker notes, charts and SmartArt
  (`packages/cli/tests/slides-ops-core.test.ts`):
  `findReplace names the notes and charts where the text is still found`.
- `findReplace` and `setMatchedFont` match text across formatting runs inside one
  paragraph, table cells included (each cell paragraph on its own); the replacement takes the formatting of the run the match starts in (Word's rule). A
  search that finds nothing says the text does not occur, not "No matching paragraphs".
- `docs apply` rejects an op field the op does not take, naming the closest allowed
  field (`colour` → `color`), as `design_apply` does. `reply_comment` takes `author`.
- Comments: a reply joins the comment's anchor, and an untracked `replace_blocks` over the
  anchored text is refused (above). The prompt and the Resolve Comments preset have
  the model reply first, then edit (preferring `findReplace`, which keeps the anchor),
  then resolve; a reply whose anchor is gone says so and that resolving still works.
- `docs read` shows table cells separated by `|` and rows by new lines, inline
  equations as `$LaTeX$`, line breaks, a protected block's visible text (TOC lines,
  field results) and each list item's `list: {kind, level}`. `info` counts the same
  blocks. Tracked changes read as `[-deleted-]` and `[+inserted+]` (trial fix,
  2026-12-11: the two ran together), a whole table or table row included, and so does a
  tracked move, in a caption too. `docs check` counts comment threads, so a reply
  to a resolved thread leaves it resolved. Acceptance (`packages/cli/tests/docx.test.ts`):
  `docs read marks deleted and inserted text instead of running them together`,
  `docs read marks the text a tracked move took out of a caption, and the text it put in`,
  `check counts a resolved thread with a reply as resolved`.
- docx → Markdown / HTML keeps list nesting (the restricted HTML nests a deeper item
  inside the item above, which `parseHtmlFragment` reads back as `ilvl`), writes
  footnotes and endnotes (GFM `[^1]` / linked superscripts and a note list; endnotes
  numbered i, ii, iii), and gives math nodes MathML in HTML (also Markdown → HTML).
  Pictures go into HTML as `data:` URLs.
- PDF → docx/pptx: a vector-art candidate whose edge cuts through two or more body text
  lines lies over the text (a watermark) and is not rasterized; a line repeated at the
  same spot on both pages of a two-page document is its header; symbol-font bullets
  (U+F0B7, U+F0A7, U+F0FC) start list items; the pptx rebuild drops an opaque fill
  painted again over an identical one.

Acceptance:

- `deletes a whole paragraph before one with other paragraph properties as a block deletion, not a format change`,
  `deletes a new (unanchored) paragraph as a block deletion`,
  `saves a whole-paragraph deletion the way Word writes it and reopens it as one block deletion`
  (`apps/docs/tests/revisions.test.ts`); `whole-paragraph revisions in Word form`
  (`packages/docx-engine/tests/block-revision-xml.test.ts`)
- `matches text that spans bold and italic runs, keeping the first run formatting`,
  `setMatchedFont styles a match that spans runs` (`apps/docs/tests/ops.test.ts`)
- `rejects a misspelt op field with the closest allowed one instead of dropping it`,
  `reply_comment takes the reply author`,
  `keeps nested list levels, footnotes and math when converting to Markdown and HTML`
  (`packages/cli/tests/docx.test.ts`)
- `nests deeper list items inside the item above and reads them back at their level`
  (`apps/docs/tests/protocol-nested-lists.test.ts`)
- `leaves a large outlined watermark over the text alone: its edge cuts text lines`,
  `treats a line repeated at the top of both pages of a two-page document as its header`,
  `skips an opaque fill painted again over an identical one` (`packages/pdf2docx/tests`)
- `mcp workflow: Docs` (`packages/cli/tests/mcp-workflows-docs.test.ts`): create_docx →
  docs_read → docs_apply with tracked changes → docs_check → convert → read back

## Command line fixes from the capability audit (2026-11-18)

- **No-ops are not applied ops.** A `docs apply` op that runs but changes nothing (a
  `setParagraphFormat` whose target holds only protected blocks: a picture, a TOC line)
  is reported as a warning `op_no_change` carrying the op's batch index
  (`op 6 (setParagraphFormat): No editable paragraphs …`), counted in
  `detail.batch.noop` and not in `applied`; the summary adds "N changed nothing". The
  status stays `ok` and the file is written. `batchCounts` takes the no-op count for any
  `*_apply` with that notion; `sheet apply` already words its no-ops (`clearFilter` on
  a sheet without a filter) as `op_warning`s with their index, and `slides apply`
  rejects them (`applyHeaderFooter`: nothing changed). A `findReplace` that finds nothing is
  rejected in documents and slides, where one op reads the whole file. In a sheet it is an
  `op_no_change` with "0 replaced": an op there covers at most 2,000 cells, so a large sheet
  takes several, and a part without a match is normal (`a replace that finds nothing warns, and
the batch goes on`, `packages/cli/tests/xlsx.test.ts`).
- **Track Changes switched on.** `docs apply` without `--track` on a document whose settings
  switch Track Changes on (`w:trackRevisions`) makes the edits untracked, as asked, and
  gives the warning `track_changes_on`, with `--dry-run` too. Comment ops, accepting or
  rejecting changes, Info and reading ops give none
  (`warns when the document has Track Changes switched on and the edits are not tracked`,
  `packages/cli/tests/docx-batch-report.test.ts`).
- **Each output names its own op.** The executor runs each entry as a one-op batch and
  says "op #0"; the CLI writes the entry's batch index instead (`op #6 setParagraphFormat
changed blocks …`).
- **App-only tools are not named.** Outputs of `insert_content` and `replace_blocks`
  (and index errors) say "use get_document_context"; the command line names
  `` `gladoffice docs read` `` (surface.ts `outsideApp`), which the MCP wording turns
  into `docs_read`. The in-app text is unchanged.

- Content edits require string HTML. Content and chart insertions reject an explicit
  index outside the current document, including on a blank document. Index -1
  still means the start. Tests in `packages/docs-core/tests/content-tools.test.ts`
  include `non-string html leaves the document intact` and
  `insertions reject a missing block without appending`.
- **Block indexes in a batch are sequential** (decision, 2026-11-18): each op sees the
  document as the ops before it left it, as the app's `apply_ops` does and as the
  command line always has (a dry run executes the batch for that reason). A stable
  pre-batch reference was considered and not taken: it would make the same ops mean
  different things in the app and on the command line. Instead an op that adds or
  removes blocks says so in its output: `blocks 8 → 12: 4 added at block 2; later ops
see block 2 and after moved by +4` (`insertToc` adds one block per heading). The
  guide says the same.
- **No block inside a field.** A field can span blocks (a table of contents: begin in
  its first line, end in its last). A block placed between them sits in the field's
  result and Word drops it when it updates the field, so `docs apply` refuses an
  `afterBlockIndex` (any op) or a `replace_blocks` boundary inside such a field,
  naming the field and the positions on either side ("Insert after block 1 or after
  block 5"). `docs check` reports a block already there (a chart, a paragraph) as
  `content_inside_field` (error).

Acceptance (`packages/cli/tests/docx-field-positions.test.ts`):
`refuses an insert that would land inside a table of contents field`,
`reports how an op moved the block indexes the later ops see`,
`docs check flags a block inside a field`.

Acceptance (`packages/cli/tests/docx-batch-report.test.ts`):
`an op that changes nothing is a warning with its index, not an applied op`,
`names the batch index in each output, never "op #0"`,
`names docs read, not the app-only get_document_context, after insert_content`.

## Header/footer formatting and Font dialog fields (2026-12-09)

The parity recount (`../tmp/parity-recount/GAPS.md`) found two Docs dialogs with no agent,
CLI or MCP route. Both close in docs-core; the app, `docs apply` and MCP `docs_apply` call
the same code.

- **Tracked changes** in a header or a note: struck words are no text to read, as in the body
  (`struck words of a header and a note are no text to read, and an edit keeps the tracked changes`).
  `set_header_footer` leaves a line that stays the same as it is, and refuses to rewrite one that
  holds tracked changes; `accept_changes` or `reject_changes` with `all: true` settles them first.
- **`set_header_footer`** takes, besides `text`, `align` (left, center, right: every text
  line) and `font` (`bold`, `italic`, `underline`, `fontSize` in points, `fontFamily`,
  `color` `#RRGGBB`: every run of the written lines). Besides `{PAGE}` and `{NUMPAGES}`,
  the tokens `{DATE}` and `{TIME}` become Insert › Date & Time fields (the result is the
  date when the call runs, in the document's language as in `insertField` and `updateFields`, whose
  month and day names follow it too; Word refreshes it). Reading shows a date or time field as its
  token again, so a header with a date field keeps it when its other text changes
  (`hf-text.ts`). A text without `{PAGE}` leaves the header without a page number
  (`a page number taken out of the footer text is gone after the save`, CLI).
- **Sections** (2026-12-09, second step). `set_header_footer` takes `section` (0-based,
  as `set_page_setup`); without it a header goes to the first section and a footer to the
  last, as before. An edit on a linked section writes the part it shows, as Word does; when no
  section before it has one, the first section's.
  `linkToPrevious` (sections after the first) switches Word's Link to Previous: on drops
  the section's own part, off copies the inherited one into an own part; `text` is then
  optional. Unlinking, from the agent or the app's Link to Previous button, copies the
  inherited part whole, as Word does: the new part starts from the inherited part's XML
  and its relationships (pictures), so tables, text boxes and logos survive, and later
  text edits merge into that copy (`HeaderFooter.sourcePart`, the saver's
  `copiedPart`). Unlinking a section that inherits from an unsaved copy copies the part that
  copy came from, even when the copy's section had a part of its own before. A pending copy
  is saved into a new part, and its section's reference is swapped to it, even when the
  section referenced a part before (linked, then unlinked): that old part keeps its bytes for
  the sections still sharing it, and its pictures (an old watermark) do not come back in the
  copy. Until saved, those sections show the old part unchanged, and the copy shows the
  pictures of the part it copies (`a section linked to the previous one and unlinked again
saves into a new part: no old watermark comes back, no shared part is overwritten`, for
  headers, footers and the first and even pages; "a copy unlinked again goes to a new part and
  leaves the part another section shares" in `hf-unlink-copy.test.ts`; "before the save a
  relinked copy shows its source's pictures and not on the section sharing its old part" in
  `apps/docs/tests/hf-sections.test.ts`). Linked again before saving, the section
  saves no new part and loses its reference (`a section linked, unlinked and linked again
saves no new part and drops its reference`). Link to Previous off on a section that
  already has its own part does nothing, as in Word (`Link to Previous off on a section that
already has its own part changes nothing`; all three in
  `packages/docs-core/tests/hf-relink.test.ts`). The app's strip
  editor and `set_header_footer` commit through one function (`hf-sections.ts`, `hfCommit`).
  Sections whose references name one
  part share it: the newest edit is the one written. `off: true` with `view` `first` or
  `even` switches that variant off (the different-first-page flag of the last section, or
  odd/even pages for the document); an earlier section's first page is its own setting,
  switched with `set_page_setup` `titlePg`, and writing its first-page text leaves it as
  it is. The app's Different First Page state and `docs read --header-footer` both start
  from the last section's first-page flag, the one `off` and the save switch, as Word's
  Header & Footer tab shows the current section's (not the first flag anywhere in the
  document; `hf-sections.ts` `trailingTitlePg`).
  The part before a new section break shows the header and footer of the part after it, as both
  were one section (`hf-sections.ts`, `homeOf`), and an edit of either is kept with the section
  that stays, so it outlives the break. The save writes what Word writes: the first part names
  the header, the next is linked to it, and an untouched header part keeps its bytes. Link to
  Previous off tells the two parts apart: the break then holds the header of the part before it
  (`cut.strips`), so it goes with the break when that is moved or deleted; on again, the part
  after takes the header of the part before. Tests:
  `apps/docs/tests/section-break-header.test.ts`
  (`a header typed before or after the break was made is in both parts and in the file`,
  `a break in a relinked section brings no old header back`,
  `the header typed in a new document stays when the break is deleted`,
  `an untouched header part keeps its bytes when its section is cut`,
  `a watermark set beside a new break stands in both parts`,
  `Link to Previous off after a new break keeps both headers and later typing changes one`,
  `Link to Previous on again takes the header of the part before, in one Undo step`,
  `a break with its own header takes it along when moved`,
  `headers, links and page setup are the same after save and reopen`) and, for the CLI,
  `a batch inserts a break and sets a different header on each side`.
- **Pictures** (2026-12-09, third step). `set_header_footer` takes `image` (an http(s) or
  data: URL in the app; also a local path in `docs apply`): the picture is added as its
  own line at the end of the strip (`align` places it), scaled to at most 48 pt high
  with its aspect kept, and the call's `text` (if any) is written first. A picture line
  stays out of the tool's text: a later `text` keeps it. In the app, while a header or
  footer is open, Insert › Picture (Upload image, Image library, SVG library) and the
  Header & Footer tab's Image button put the picture at the strip's caret, inline in
  its line as Word does, with the same 48 pt cap; an SVG goes in as its PNG form. In
  the open strip a picture is an inline atom like a field: click selects it, Delete or
  Backspace removes it, and the strip's Undo brings it back. The strip preview draws an
  added picture inline in its own line, in paragraph order. A picture that came with
  the file in a paragraph of its own (inline DrawingML pictures and no text, outside tables
  and text boxes) is the same kind of line: the parser gives the paragraph to the strip
  model with its pictures as runs (`parse.ts`, `hfPictureLineRanges`), so it is drawn
  inline where Word draws it, selects and deletes in the strip, and an edited part writes
  it back from the model with its drawing as it was (its relationship stays). The agent's
  text keeps such a line as it keeps an added one. An inline picture that shares its line
  with text is a run of that line too (beside the text or after a tab), so the strip draws it
  there on the text's baseline, a text edit keeps it, and Remove Page Numbers takes the field
  and leaves it. Anchored and VML pictures stay part pictures. Gate: the fidelity harness over
  the corpus files that have such a paragraph, before and after (2026-12-09).
  The save lands the picture's media once and gives
  the header or footer part its own image relationship in its own rels file
  (`patch.ts`, `embedHfPictures`); a new part declares the drawing namespaces.
  The section model (`hf-sections.ts`) moved from the app to docs-core, and both hosts
  call the same request code (`ai/hf-access.ts`); the CLI keeps its pending edits by
  section-break block, as the app does.
- **`setFont`** (and `setMatchedFont`) take the Font dialog's other fields:
  `doubleStrike`, `caps` (`all`, `small`, `none`), `hidden`, `scale` (percent),
  `spacing` (points, negative condensed), `position` (points, negative lowered) and
  `kerning` (points, the smallest size kerned; 0 off). They write the same run
  properties as the dialog (`font-dialog-model.ts`, moved to docs-core).

Acceptance (`packages/docs-core/tests/hf-font-parity.test.ts`):
`set_header_footer aligns, formats and adds a date field, and reading shows its token`,
`setFont writes the Font dialog's effects, scale, spacing, position and kerning`,
`set_header_footer writes a later section, links it to the previous one and switches a variant off`,
`set_header_footer adds a picture line that text edits keep, and the first-page flag is the last section's`,
`setMatchedFont gives a match over two sizes the Font dialog fields and keeps each size`
(and in `packages/cli/tests/docx.test.ts`,
`adds a picture to the footer from a local file`,
`writes a later section's header, unlinks it and switches odd and even pages off`,
`unlinking copies the inherited header whole, logo included, and reads the last section's first-page flag`;
and in `packages/docx-engine/tests/hf-unlink-copy.test.ts`,
`a section unlinked from a header with a logo gets a copy with the picture's relationship`,
`a section unlinked from a header with a picture watermark keeps, drops or replaces it in both parts`,
in `apps/docs/tests/hf-sections.test.ts`,
`a strip edited after an unlink keeps naming the part it was copied from`,
`a chained unlink copies the part the unsaved copy came from`,
`a chained unlink through a section that had its own part copies the part it was relinked to`,
`an edit on a section sharing a part keeps another section's pending copy`,
in `apps/docs/tests/ai-hf-tool.test.ts`,
`{TIME} through the tool becomes a TIME field and reads back as its token`,
in `packages/docx-engine/tests/hf-new-picture.test.ts`,
`a new picture in a header gets its own relationship that resolves after a round trip`
and `a logo in a paragraph of its own is a strip line: drawn inline, kept once on a text edit, gone when deleted`;
in `apps/docs/tests/hf-editor.test.ts`,
`a picture goes in at the strip's caret, capped at 48 pt, and deleting it removes it`
, `the strip preview draws an added picture inline in its own line`
and, under `a file's picture on a line of text`, `is drawn once, at its place in the line`,
`is drawn before and after a tab, and the line is as tall as it`
and `stays when the text is edited and when the page numbers go`;
in `apps/docs/tests/svg-picture.test.ts`,
`an open header strip takes a library picture, an SVG as its PNG form`;
and in `e2e/web/docs-header-footer.spec.ts`,
`inserts a picture into the open header, edits its text, undoes and keeps it after a reopen`).

## Acceptance tests

- `inspect reuses canonical catalog and keeps captured selection after focus moves`
- `body tools edit the real document once and retain canonical tool output`
- `invalid operations reject atomically and unsupported hosted tools cannot run`
- `create_document opens the content as a new unsaved docx tab`
- `create_document is not offered without openNew`
- `merge_records opens the merged copies as a new unsaved docx tab`
- `the Docs agent prompt names only catalog tools`
- `a replaced source rejects staged mutations`
- `Stop keeps edits already installed in the run`
- `a run is one undo group and Undo run reverts it`
- `Undo run answers not-latest after a later manual edit`
- `Undo run after a list conversion restores the paragraphs`
- `Undo run ends when an undone edit redoes itself at once`
- `Undo run after a formatting run restores the document` (E2E,
  `e2e/web/docs-ai-undo-run.spec.ts`)
- `body tools preserve track changes and mapped edit queues`
- `a manual edit while a tool prepares refuses the call`
- `words typed in the captured selection are named before it is replaced, and it follows them`
- `a captured image remains the AI deletion target after another paragraph changes`
- `an unreleased selection keeps mapping while temporary captures are released`
- `an active selection keeps mapping after its capture is released or evicted`
- `tools act on the selection captured at context build, not on a mid-run click elsewhere`
- `the shared session maps its original selection through AI edits despite later clicks`
- `a manual comment edit after an AI run keeps it and still lets older edits undo`
- `ordinary typing never snapshots the external stores`
- `Stop settles an uncooperative writer and its late result cannot edit`
- `picture tools resolve only explicit run attachments and never arbitrary URLs`
- `external store tools commit real controller state and one normal undo group`
- `section break preparation never schedules the manual UI save route and serializes real section content`
- `real controller serialization retains AI comments notes headers and style definitions`
- `normal external-store undo remains usable after adapter disposal`
- `batch capture resolves live anchors bottom-up and preserves queue-order echo without consuming`
- `the queue port publishes live and orphaned items and consumes only unchanged accepted entries`
- `the real shared loop applies canonical Docs tools and undoes its whole run`
- `the Docs agent prompt names only catalog tools`,
  `Docs tool descriptions name only catalog tools (no deleted hosted tools)`
- `lists matches with block indexes, table cells and occurrences without editing`
- `set_track_changes switches the document's Track Changes mode outside the run's undo`
- `setImageProperties rotates, flips and wraps like the Picture tab, and Undo run restores`
- `setImageProperties position places a picture like the Position gallery`
- `replace_picture swaps the bytes of an opened picture from a run attachment`
- `crop_picture cuts the picture like the Crop dialog and Undo run restores it`
- `setLink adds, retargets and removes links like the link dialog, and Undo run restores`
- `setTableLayout runs AutoFit, Distribute Columns and Repeat Header Rows, and Undo run restores`
- `setTableCellFormat sets text direction and cell margins with the Layout tab commands`
- `splitTable splits like Layout › Split Table`
- `splitTable cuts a first-column merge at the requested row before the next write`
- `row height, headers and cell formatting stay within the requested grid range`
- `distributeColumns leaves a column outside the range alone across a merge`
- `rewrites case like Home › Change Case, keeping formatting, and Undo run restores`,
  `a partial selection changes only the selected characters`
- `runs the Breaks commands at a spot in a paragraph, and Undo run restores`
- `set_design and set_page_setup pageBorder write the Design tab state in the run undo`
- `importDesignMd applies a theme to a document through the Docs agent in one undo step`
- `setParagraphFormat dropCap stores what Insert › Drop Cap stores`
- `setListLevel moves list items to a level like Change List Level, and Undo run restores`
- `setTabStops sets, changes and removes tab stops like the Tabs dialog, and Undo run restores`
- `setTabStops writes a removed style stop as a clear and names the stops when nothing is at a position`
- `setTableRowHeight sets and clears row heights like Table Properties, and Undo run restores`
- `the ops guide shows the list, tab-stop and row-height recipes`
- `defineList makes a multilevel list the live editor numbers at once, and Undo run removes it`
  (`apps/docs/tests/shared-agent-lists.test.ts`, the real controller)
- `editListLevel rewrites a level of the list definition and the markers follow`
- `setNumberingValue restarts, continues and sets the value like the numbering dialog`
- `list definitions are not offered without the store access`
- `the overlay is a function of the file definitions and the pending numbering`
  (`packages/docs-core/tests/pending-numbering.test.ts`)
- `docs apply writes defineList, setNumberingValue and editListLevel into numbering.xml`,
  `docs apply writes tab stops and row heights` (`packages/cli/tests/docx-list-ops.test.ts`)
- `one shared batch run keeps ordered display text separate from canonical execution instructions`

Shared panel mount, queue/preset launch UI, trusted attachment/writer injection
and final browser acceptance remain integration gates. The native browser entry
now exposes the guarded document surface when given a shell session ID.
The adapter does not own locale/theme state and introduces no language dictionary.
Legacy AI controls remain until the replacement is mounted and verified.

## Browser adapter mount

The native browser entry exposes `EditorHandle.agent` only when the shell supplied
an explicit per-mount session ID. The availability UI boolean is not a provider
grant. While the controller is loading, a request never sees the initial empty editor as the
opened file: it waits until the document is open ([agent-editors.md](agent-editors.md), A
document still opening); a failed open closes the entry, which ends the wait. Acceptance
(`apps/docs/tests/shared-agent-mount.test.ts`):
`a request while the document opens waits for it, and ends with the mount or after 20 s`.
Loading, read mode,
protection, source replacement and track-change policy remain live. Closing the
entry disposes the adapter synchronously before controller teardown starts.

The editor-local binding owns capture/launch and queue ports for later shared UI
integration. Launch is an explicit method, never an effect of mounting or provider
availability. Without an injected host, it cannot request shell UI. The browser
mount advertises `write_document` only when the shell supplied
`EditorContext.agentWriter`; the picture tools (`insert_picture`, `replace_picture`,
the watermark picture) are offered when the shell host can read run attachments
(`AgentHostPort.readAttachment`): the mount resolves `attachment:ID` (or the attachment
list's index, `attachment:0`) through it, PNG, JPEG or GIF only.
This exposes the production document authority, not a mounted shared panel; legacy
surfaces remain intact until the shared UI and full queue/preset bridge are ready.

Loading (2026-12-08): the surface (`renderer/ai/agent-surface.ts`, with its tools, guide,
op catalogue, reference and library tools) loads with the mount's first agent call, AI
press or queue send, through `lazyAgentSurface` ([agent-editors.md](agent-editors.md),
Lifecycle). Docs' first open carries only the mount: its launch, queue (Locate included)
and track ports. Paragraph formatting, outline level and both indent shortcuts keep their
four UI operations and the synchronous transaction executor. The full command registry
loads with the agent surface (`Docs first open keeps assistant tools out of the static imports`). Of the writer it holds the state its card
shows and Stop, Keep and Discard; the protocol (the context, the HTML reader and writer) and the
live draft (`renderer/ai/document-writing.ts`) come with the surface that runs the call, about
17 KB Brotli out of the first open since 2026-12-24 (`Docs fails the build when its navigation
pane, text-file, chart, shape-gallery or Ask AI parts enter the opening`,
`tools/tests/check-web-build-lazy.test.mjs`). The surface is a chunk of its own, about
18 KB Brotli, like the other editors' surfaces, with the small shared attachment and
library-search helpers it imports. Execution passes its call options (progress) through.
Nothing needs following before the load: a run, a captured selection or a queued batch
exists only once the surface is in, and the surface takes the editor and document
generation it finds then. The store history (`installDocsStoreHistory`) is the editor's
own: the ribbon's page layout and design changes install it, and the surface installs it
again (a no-op) when it loads, so edits and store changes made before the load stay in the
one undo history. With a provider configured (the mount's AI availability), the mount loads
the surface while the page is idle after the opening (coordinator, 2026-12-08), so the first
press, dock Send, queue Send or outside call finds it in and nothing happens in a load
window; without a provider nothing loads. A press over a selection before the load (the
first idle moment, or a provider configured just now) answers at once, then captures
the selection and asks the dock when the surface is in, only if the document and the
selection are still those of the press; a changed selection or a failed load drops the press
(a preset needs its selection), and the next press tries again. An inspection checks again
after the load that no other document started opening. The idle preload fetches the
chunk (Docs' `onUseAfterOpen`), so a first call, offline too, finds it. The CLI and MCP do
not use this surface; they call `@gladoffice/docs-core`. Acceptance
(`apps/docs/tests/shared-agent-mount.test.ts`): `the assistant lists the Docs tools before
they load`, `an op called right after open runs once the surface loads`, `edits and store
history from before the load stay undoable around an agent run`, `an AI press over a
selection before the load launches with it once loaded`, `a selection changed while the
agent loads drops the press`, `with a provider configured the surface loads while idle,
before the first press; without one nothing loads`; the build fails when the surface, its tools or its guide enter
Docs' opening (`docsOnUse`, tools/check-web-build/graph.mjs).
