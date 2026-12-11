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
A picture that text wraps around (square, tight or through) paints above the
paragraphs beside it, which are positioned for the leading shift, so a click on the
picture selects it after reopening as before.

A picture inside a line of text and a floating picture anchored in a paragraph with text
(a run picture; `07-images-floating.docx`) shows the same blue selection frame when a click
selects it. A press on a behind-text picture where no glyph is hit selects the picture, as
in Word. A right click on a picture that is not selected first selects it (block, run and
behind-text pictures), so the context menu opens with its items active; a right click
inside a text selection keeps the text selection.

A selected DrawingML run picture is edited like a block picture (owner decision,
2026-12-11): eight resize handles, the Image Format tab (size, rotate, flip, wrap, crop,
replace, Remove Background, Edit Picture), the Layout tab's wrap and position grid, and
the picture tools of the in-app agent, the CLI and MCP (`setImageProperties` matches it with
`nodeType: "image"`; `crop_picture` and `replace_picture` take `pictureIndex`, the picture's
place among the run pictures of the block). Every edit is written at once into the run's
own drawing XML (`run-picture.ts`), so saving still writes that XML as it stands: only the
edited attributes change (`wp:extent`/`a:ext`, `a:xfrm` rot and flips, the wrap element and
`wp:position*`, and a replaced picture's `r:embed`), every other byte of the drawing is
kept. Alignment buttons, which set a block picture's paragraph alignment, and the stacking
order stay for block pictures. A VML run picture stays display-only.

- `Docs run pictures show a selection frame and a behind-text picture selects where no text is hit`
- `Docs right click on an unselected picture selects it and opens an active menu`
- `Docs right click inside a text selection keeps it`
- `Docs a run picture resizes with its handles and takes the Image Format tab`
- `a run picture edit changes only the edited attributes of its drawing XML`
- `run pictures of the Word fixtures and the office corpus save unchanged until edited`
- `setImageProperties, crop_picture and replace_picture reach run pictures`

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
- `a picture text wraps around stays above the following paragraphs, so a click selects it`
- `Docs Picture Format resets intrinsic size and preserves picture dialog launchers`
