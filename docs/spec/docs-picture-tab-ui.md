<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs Image Format tab in Svelte

The contextual Image Format tab uses Svelte with a thin React mounting adapter.
Its audited controls remain: Remove Background, Crop, Replace Picture, Rotate
Right/Left 90 degrees, Flip Horizontal/Vertical, the six Wrap Text modes, left/center/
right alignment, height, width, Lock aspect ratio and Reset Size. Position and
stacking commands remain in Layout. Existing Docs does not expose picture style,
border, effect or transparency galleries in this tab.

The host retains ownership of image pickers and picture dialog sessions. The tab
calls guarded onOpenPictureDialog and onReplacePicture callbacks. Direct mutations
use the shared captured picture target, rechecking editor identity, document,
selection and permission. Each command creates a distinct undo step and preserves
unrelated image attributes and source bytes. Stale field drafts and an open wrap
menu never change another picture. Read-only states disable every control.

Rotation normalizes into 0..359 degrees, with zero stored as null. Flip toggles its
own axis. Left alignment and inline wrapping retain null attribute values. Picture
lengths use existing exact-twip measurement controls and clamp to 14..31680 twips.
Aspect lock starts enabled for each picture and document; its unlocked state remains
while editing that same picture. With it enabled, the other dimension follows the
current aspect ratio. Reset Size decodes the current image through the native image
helper, fits it to the section's content width without enlarging, and rechecks the
captured target and content width after decoding. Disposal cancels pending reset.
Reset Size returns focus from a size field to the editor before decoding, so
focused field drafts do not hide the resulting intrinsic dimensions.
Cancelling Crop after a resize, intrinsic-size reset and successful save restores
the editor focus and leaves Remove Background available for the same selected
picture. Each launcher starts a fresh session; cancelling either dialog preserves
the saved document bytes and does not change the selected picture.

The browser fixture includes complete inline picture metadata and rectangular
geometry with `pic:spPr/a:xfrm`; the minimal parser fixture alone cannot represent
rotation or mirror transforms. Save/reopen assertions retain those transforms.
Rotating a picture, or resizing a rotated one, rewrites `wp:effectExtent` side by side:
the room the turn needs is added to the padding Word wrote for the picture's own
effects (a shadow or glow, often on one side only), found by taking the room the old
turn needed off each side.
A picture that text wraps around (square, tight or through) paints above the
paragraphs beside it, which are positioned for the leading shift, so a click on the
picture selects it after reopening as before.

A picture inside a line of text and a floating picture anchored in a paragraph with text
(a run picture; `07-images-floating.docx`) shows the same blue selection frame when a click
selects it. A press on a behind-text picture where no glyph is hit selects the picture, as
in Word. The glyph test asks the standard `caretPositionFromPoint` and falls back to
the non-standard `caretRangeFromPoint` (older Firefox has only the first, older Safari only
the second); with neither, the press counts as off a glyph and never fails
(`the behind-text picture search finds the glyph through either caret API and never throws
without one`). A right click on a picture that is not selected first selects it (block, run and
behind-text pictures), so the context menu opens with its items active; a right click
inside a text selection keeps the text selection.

A selected DrawingML run picture is edited like a block picture (owner decision,
2026-12-11): eight resize handles, the Image Format tab (size, rotate, flip, wrap, crop,
replace, Remove Background, Edit Picture), the Layout tab's wrap menu, and the picture
tools of the in-app agent, the CLI and MCP (`setImageProperties` with `nodeType: "image"`
also takes the pictures in a text block, with a selection scope only the selected ones;
`crop_picture` and `replace_picture` take `pictureIndex`, the picture's place among the run
pictures of the block; other ops' `nodeType: "image"` stays picture blocks). Every edit is
written at once into the run's own drawing XML (`run-picture.ts`), so saving still writes
that XML as it stands: only the edited attributes change (`wp:extent`/`a:ext`, `a:xfrm` rot
and flips, the wrap element and `wp:position*`, and a replaced picture's `r:embed`), every
other byte of the drawing is kept. A new wrap keeps the anchor's distances, stacking and
vertical position and a wrap element of the same kind; its horizontal position too, unless
the wrap names the other side. A replaced picture in a table cell goes through the cell
patch, so the other cells keep their bytes (bookmarks included). Edit Picture in New Tab takes
a run picture too: the linked tab's Save replaces the picture it opened, wherever the
document's changes have moved it, as one undo step. VML run pictures stay display-only.

The Layout tab's Position gallery takes a selected run picture in the body (2026-12-13): its
nine places write square wrapping (right-hand places on the right, the others on the left)
and a margin-aligned `wp:positionH` and `wp:positionV` (`relativeFrom="margin"`, `wp:align`)
into the drawing, keeping its wrap distances and stacking, as one undo step; the pressed place
is the one the drawing names. The place's code (`editor/picture-place.ts`) loads on its first
use, out of Docs' first open. A one-sided `wrapText` that would float the picture on the other
side becomes `bothSides`, and a margin-aligned Y stays the picture's place when Align or a wrap
change rewrites its X. A square, tight or through run picture whose vertical position is
from the page or the margin (an offset, or a gallery place) is drawn as the block picture's
page band: a float of the picture's own width in its paragraph, which pagination moves to that
place on the page the paragraph lands on (a top, centre or bottom place aligns the picture with
its wrap distances), the text beside it wrapping round it. As for block pictures and
top-and-bottom pictures, the band only pushes the text after its anchor: a place above the
anchor line stays at that line unless only blank lines come before it on the page, and one
paragraph draws one such band.

- `the Position gallery writes a margin-aligned square position into a run picture's drawing`
- `a gallery place survives a one-sided wrap, a wrap change in between and a later Align`
- `a run picture at a page or margin position draws as a band of its own width`
- `a band aligned to the margin's bottom or centre aligns by the band's height`
- `the Position gallery is offered for a run picture and writes through its drawing`
- `Docs Top right in the Position gallery draws a run picture at the margin's top right, and it saves and reopens there`

Run pictures stack with picture blocks and text boxes in one rank space (2026-12-12): a
floating picture's rank is its `wp:anchor` `relativeHeight` less Word's base 251658240. When a
producer wrote ranks outside Word's encoding (LibreOffice's 1, 2, …), opening re-ranks the
picture blocks, the text boxes and the run pictures together by their raw value, from 0, and
leaves their XML as written; an anchor at the base itself counts as rank 0 among them, above
the producer's small values. Bring to Front, Bring Forward, Send Backward and Send to Back (the
context menu, whose Wrap Text and Arrange submenus a selected run picture now shows, and
`arrangeObject`, which takes the run pictures of a targeted text block) work on a run picture as
on a block picture: the new rank is written into the run's drawing as base + rank, and an in-line
run picture first becomes a front float, as a block picture does; any run picture that becomes
a float starts at rank 0, Word's base. Front and behind pictures and text boxes (one without a
parsed rank is rank 0) take one z-index mapping, which keeps every rank's order within its band (below 0
after Send to Back, and Word's steps of 1024), so a run picture paints above or below an
overlapping block picture or text box as Word does. Once a rank or wrap changes in a document
whose ranks were re-ranked (a picture's or a text box's), saving writes base + rank into every
re-ranked anchor, run pictures, text boxes and moved pictures included, so Word paints them in
the editor's order. A file that opening did not re-rank saves without looking for such edits.

- `run pictures share the picture blocks' rank space and are re-ranked with them`
- `arrange on a run picture writes base plus rank into its drawing and draws its z-index`
- `a rank change in a re-ranked document writes Word ranks into every run picture on save`
- `arrangeObject reaches the run pictures of a text block`
- `a stacking change in a re-ranked document writes Word ranks into its text boxes on save`
- `an anchor at Word's base rank is re-ranked with a producer's own ranks`
- `front and behind ranks map to z-index in rank order, the same for pictures and text boxes`
- `Docs Send Backward puts a run picture behind an overlapping block picture, and it saves and reopens so`

A run picture in a text box, a header or a footer is edited in that box's or strip's own
editor, as in the body: its eight handles, a drag and the arrow keys, and the Image Format tab,
which acts on the picture selected in the open text box or header editor. The edit is written
into the picture's drawing in that editor's paragraphs, so the save writes it into the box's
`w:txbxContent` or the header part, every other byte of the drawing kept; a rewritten header
part keeps its root's namespace declarations. The commands that write new picture bytes
(Remove Background, Crop, Replace Picture, Edit Picture and Edit Picture in New Tab) stay with
body pictures: a text box's paragraphs are written back into the shape's XML, which has no way
to add picture bytes, and a header's editor closes when the user leaves it for a dialog or a
tab, so the result would have nothing to land in.

- `a run picture in a text box resizes in its sub-editor and saves into the text box's XML`
- `a run picture in a header resizes in its editor and saves into the header part`
- `the Image Format tab follows a picture selected in a text box or header editor`
- `a picture in a text box or header offers no command that needs new picture bytes`
- `Docs a picture in a header and in a text box resizes with its handles, saves and reopens at its new size`

- `Docs run pictures show a selection frame and a behind-text picture selects where no text is hit`
- `Docs right click on an unselected picture selects it and opens an active menu`
- `Docs right click inside a text selection keeps it`
- `Docs a run picture resizes with its handles and takes the Image Format tab`
- `a run picture edit changes only the edited attributes of its drawing XML`
- `run pictures of the Word fixtures and the office corpus save unchanged until edited`

A selected floating run picture moves like Word's (owner decision, 2026-12-11): drag it (a
behind-text picture is grabbed where no glyph is hit), or nudge it with the arrow keys,
0.1 inch a press and 1 pixel with Alt. The drop writes the new place into the drawing's
`wp:positionH` and `wp:positionV` as a `wp:posOffset` from the position's own
`relativeFrom` (an aligned position becomes the offset it showed); nothing else of the
drawing changes. A paragraph-relative picture dropped beside another paragraph moves its
anchor to the start of that paragraph and its vertical offset counts from there, as Word
re-anchors. One drag or one nudge is one undo step. A picture in line with text does not
drag. The move is the picture's that was dragged or nudged, even when its code loads only
after the user has selected another picture; when the document changed under it meanwhile,
nothing moves. An arrow key on a selected picture that is not drawn on the page is left to
the editor. A move to another paragraph tells the picture's linked tab its new place, so the
tab's Save still replaces it. A square, tight or through picture positioned from the page
(`relativeFrom="page"`) is drawn from the page's edge, as Word shows it, so a drop or an
alignment shows where it saves; in a later text column of a section with `w:cols`
(docs-columns.md) too, where the distance from the page's edge to the paragraph's column is
read with the paragraph's indents (2026-12-13). A column or margin position counts from the
column's start,
as in Word, whatever the paragraph's indent (2026-12-13): the indent at the picture (a direct
one, a paragraph style's or a list's geometry) is read from the laid-out paragraph each time
the document is drawn and taken off where the picture is drawn (its code loads with the move's
when the first run picture is drawn, out of Docs' first open, and the pages are laid out again
once it has read the indents), so a picture in an indented
paragraph is drawn from the column, and a drop, a nudge or an alignment writes its offset
from the column and is drawn where it landed. A Position gallery place lines up with the
margin's edges or centre likewise.

A picture alone in its paragraph (a picture block) keeps the same frame (2026-12-24). An offset
always counts from the base its anchor names, on the page, in a drag and in the file, and the
column is the paragraph without its indents. One function (`pictureX`, `protected-box-spec.ts`)
turns an X into its place on the page for blocks and run pictures, whatever the wrap. A drag adds
its distance to the offset the picture has and keeps its bases: one placed vertically from the
page or a margin stays with its anchor paragraph. A picture without an offset (in line with text,
aligned, or new) is measured from the column where it is drawn, so out of an indented paragraph it
lands where it is dropped, and the save writes that place; an anchored text box is measured the
same way. The base of an alignment (`margin`, `page`) goes with it: a wrapped picture block is drawn
at its paragraph, not at that base's top, so an offset from the base would move it, and would keep
it on the page when the text above grows. Dragged, it counts from the column and the paragraph and
goes with the text; the column is the text column of the paragraph it is dropped beside, in a
section of several columns too. What Word writes when an aligned picture is dragged was not checked.
Set in line with text or given a gallery place, a picture gives up its offset and the base it counted
from together (`NO_OWN_PLACE`). A picture aligned in the margin stays there when only its text wrap
or stacking changes, and when its place in the gallery is pressed again. Not yet: a block's page-edge or margin X in a later text column, a
block's vertical alignment in the page or the margin (its centre and bottom), and the bases the parse
does not hand on (`character`, `leftMargin`, `rightMargin`, `insideMargin`, `outsideMargin`), which
are drawn from the column.

Acceptance (`apps/docs/tests/block-picture-frame.test.ts`):

- `a picture dragged out of an indented paragraph lands where it is dropped`
- `a wrapped picture block placed from the page edge is drawn from it`
- `a picture block placed from the page keeps that base through a drag and its save`
- `a picture block aligned in the <margin or page> saves the place it is dragged to`
- `a picture in the second text column, dropped in <column>, counts from that column`
- `a picture aligned in the page and given the same place in the gallery is aligned in the margin`
- `a dragged picture block with a base of its own for each axis is copied where it is`
- `a locked picture block aligned in the margin is dragged from where it is drawn`
- `a picture placed from the page, then <change>, forgets the page`
- `a picture aligned in the margin stays there through <change>`
- `a text box aligned <side>, drawn at <x>, is dragged from there`
- `a new picture saves the place it is dragged to`
- E2E (`e2e/web/docs-picture-select.spec.ts`): `Docs a picture block dragged out of an indented
paragraph lands where it is dropped, and saves and reopens there`

Align Left, Center and Right on a floating run picture place it at the left of its column,
centred in it or at its right, the paragraph's indents not counted: a horizontal move written
like a drag's, with its anchor and vertical position kept. The pressed button is the one the picture sits at. A run picture in
line with text has no alignment, as in Word. A floating run picture in a text box drags,
nudges and aligns the same way in the box's own editor, from the column of its paragraph
there, and the move saves into the text box's XML with its other edits (2026-12-13).

A floating picture in a header or footer drags, nudges and aligns the same way in the strip's
own editor (2026-12-13) when it is a DrawingML picture in a paragraph that holds only pictures
and its vertical place is an offset from that paragraph, as Word writes a picture inserted
and dragged there. The parse keeps such a paragraph's floating drawings with the paragraph
(`HfParagraph.anchors`), not in the part's picture list (`HfImage`): the strip's editor
carries them as run pictures, the strip draws them off their paragraph while its editor is
closed, and the save writes the paragraph from the model, every other byte of the drawing
kept. Unlike a body picture, a drag keeps it in its own paragraph, its vertical offset
counted from there, so it is always written back where the strip's editor can carry it again.
Drawn off its paragraph, its X still counts from the column, not the paragraph's indent; it
may reach past the strip, and a wrapped one in a header pushes the body below its bottom.
Still display-only (TODO.md): a floating picture
placed vertically from the page or a margin, or aligned there (the strip's editor would need
to draw a page Y), one sharing its paragraph with text, and the page-edge X of a strip on a
page narrower than a shared paper, which takes the strip's own centring (`edgeHeaderStyle`)
that the body's `--page-cx` does not reach.

- `a floating picture in a header's picture-only paragraph is carried by the strip's editor, not the part's pictures`
- `a moved floating picture in a header saves into the header part with only its position changed`
- `Docs a floating picture in a header and in a footer drags, nudges and aligns in its own editor, and saves and reopens there`

- `Docs a floating picture drags to a new place that saves and reopens there, and undo puts it back`
- `a moved run picture changes only the position elements of its drawing`
- `setImageProperties, crop_picture and replace_picture reach run pictures`
- `setImageProperties reaches only the selected run picture, after the ops before it`
- `a wrap choice on a floating run picture takes effect and keeps its wrap distances`
- `a replaced run picture in a table cell keeps the other cells as written`
- `a run picture is a picture target in the document and for the linked tab`
- `Docs a run picture saved from the linked tab replaces it as one undoable change`
- `Align Center and Right place a floating run picture in its paragraph and keep its vertical position`
- `Align Left on a page-relative run picture writes its page offset and draws it there`
- `a late drag moves the picture that was dragged, and nothing once the document changed`
- `a drag takes its picture at mouseup, before the move loads`
- `a move into another paragraph tells the linked tab where the picture went`
- `a nudge within its paragraph is no move for the linked tab`
- `an arrow key is the editor's when the selected picture is not drawn`
- `Docs a run picture's linked tab follows it when a move takes it to another paragraph`
- `Docs a deleted linked picture is gone even when another picture takes its place`
- `Docs a run picture's linked tab follows it when its drag is undone`
- `Docs a run picture's linked tab follows it when its drag is undone and redone`
- `Docs a deleted linked picture stays gone when another picture is pasted at its place`
- `Docs a deleted linked picture stays gone when an identical copy is pasted at its place`
- `Docs a Ctrl-drag copy of a linked picture leaves the link on the original`
- `Docs Align Left and Center place a floating run picture in its paragraph, and it saves and reopens there`
- `Align and a nudge on an indented run picture write their offset from the column`
- `a run picture in a list item moves and aligns from the column`
- `an indented paragraph's indent is taken off where its run picture is drawn`
- `Docs run pictures in an indented paragraph, a list item and an indented style draw, nudge, drag and align from the column, and save and reopen there`
- `a page-relative run picture is drawn from the page edge in a later text column`
- `Docs a page-relative run picture in the second text column is drawn from the page edge, and a drag saves its page offset`
- `Docs a floating picture in a text box drags and aligns in its own editor, and saves and reopens there`

The tab uses shared wrap choices, the existing Svelte dropdown and LengthInput,
current theme tokens and original ribbon glyphs. All labels use existing translation
keys and update live in all 21 languages while focused drafts remain intact. Mouse
commands keep the image selection; keyboard dropdown dismissal preserves focus.

Acceptance tests:

- `Svelte Picture Format preserves every launcher and guards read-only commands`
- `Svelte Picture Format rotates and flips the selected picture with isolated undo`
- `Svelte Picture Format preserves all six wrap modes and three alignments`
- `Svelte Picture Format edits exact units with per-picture aspect lock`
- `Svelte Picture Format rejects stale size drafts and wrap choices`
- `Svelte Picture Format resets native dimensions and rejects stale decoding`
- `Reset Size updates a focused dimension field and restores editor focus`
- `Picture launchers remain usable after resetting, saving and cancelling Crop`
- `Svelte Picture Format translates all 21 languages without losing focused drafts`
- `picture attribute updates share the captured target guard and isolate undo`
- `Docs Picture Format saves rotation flip alignment wrap and exact sizes`
- `rotating a picture keeps Word's asymmetric effect padding per side`
- `a picture text wraps around stays above the following paragraphs, so a click selects it`
- `Docs Picture Format resets intrinsic size and preserves picture dialog launchers`
