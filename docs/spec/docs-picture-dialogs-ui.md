<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs picture dialogs in Svelte

Crop renders in the native Svelte UI using the existing Image/canvas pipeline and
Docs translation keys. Remove Background uses the shared `@gladoffice/cutout` dialog,
its methods and its dictionaries ([editors/design-slide-tools.md](editors/design-slide-tools.md), Remove Background); the
Docs-only cutout dialog is retired. Both launchers use the same captured picture
target and undoable replacement. The shared dialog loads its model and runtime from
our origin on first use. Chrome colors use theme tokens; exported pixels never
depend on the theme.

Crop preserves eight drag handles and movement within the image; a mouse, a finger
or a pen drags them (pointer events). Its preview fits
the viewport without enlarging the source; even images smaller than the minimum
16-pixel crop handle spacing remain bounded. Enter applies only within this dialog,
excluding composition and Cancel. Cropping uses source-resolution coordinates and
preserves JPEG output at quality 0.92; other inputs output PNG. Remove Background
previews and applies its transparent PNG at the shared dialog's resolution.

The host captures the active image editor, node selection and document at opening.
Replacement rechecks the captured state and current permissions before and after
image decoding. A changed document, selection, active editor, source or destroyed
editor prevents mutation. Replacement preserves the display width, wrapping and
original-image patch identity, updates height to the new aspect ratio, and clears
the old OOXML crop/fill window. A picture's VML (the mc:Fallback beside its drawing, or a
VML-only w:pict) is re-pointed at the new bytes and loses its VML crop too, so a saved
crop leaves none of the cut-away pixels in the file. A new size goes into that VML's shape
style too, so older Word draws the fallback at the drawing's size (`replace-image-vml.test.ts
› a resized picture's VML fallback takes the new size`). A VML picture in a `v:rect` (some
writers' choice over `v:shape`) opens at that box's size and is resized there (`a VML-only
picture in a v:rect opens at its box and is resized there`). In a paragraph with several pictures,
the replacement and the resize go to the run of the picture the editor opened (the block's
`imageRId`), never to a neighbour; when one run holds several pictures, only that picture
(its drawing with its fallback, or its `w:pict`). That run is the paragraph-level run around
the picture, never a run inside a text box the same run holds. A neighbour's fallback that names the same
image relationship does not make it the picture opened, and neither does a DrawingML picture
before it that reuses that relationship: the opened picture is the VML picture the reader
opened (its first `v:imagedata` outside fallbacks and hidden drawings). A DrawingML picture
the reader opened without an id is the paragraph's first `a:blip` outside fallbacks and hidden
drawings, as the reader picks it, so a hidden photo or a VML rule before it is never the one
cropped or replaced (`a DrawingML photo after a hidden one is the one cropped, the hidden one stays`,
`a DrawingML photo after a hidden one is the one replaced`, `without an id, the picture edited
is the first picture the reader draws, past rules, fallbacks and hidden drawings`). Each
replacement is one undoable operation.

Cancel, Escape, unmount and stale data invalidate pending loads, preview frames and
deferred processing. Cancellation remains available during processing, and a
dialog that stays open after an apply that could not run shows Apply again, never
a lasting Processing. A callback cannot run twice. Cancelling a still-valid picture dialog restores focus through
the owning editor view before removing the modal, preserving its NodeSelection
and Image Format context in browsers whose native contenteditable focus would
otherwise place a body caret. Passive disposal or an invalid target does not
request that editor-view focus. Remove Background opens with focus out of the editor
(WebKit leaves it there on a button click, and the shared dialog would give it back natively,
placing a caret and dropping the picture's selection); the editor view takes it back after.
Loading and canvas failures are visible and cannot apply stale
pixels. Crop receives canEdit, documentKey and canApply guards and a returnFocus
element. Remove Background receives the captured source, a live language getter and
an AbortSignal; its result goes through that same captured target.

Acceptance tests:

- `crop geometry preserves bounds for every handle and tiny images`
- `Svelte Crop applies original-resolution coordinates and preserves JPEG output`
- `Svelte Crop scopes Enter, traps focus and restores the opener on cancellation`
- `Svelte picture dialogs translate live across all 21 languages`
- `Svelte picture dialogs reject stale sources, documents and permissions`
- `Docs Picture tab removes the background through the shared dialog and undo restores the picture`
- `Docs picture right-click removes the background through the shared dialog and undo restores the picture`
- `Docs cancels background removal when its document closes`
- `Docs background removal keeps its picture when the editor had focus at the click`
- `Svelte Crop drags its handles with touch and pen as well as a mouse`
- `Svelte picture dialogs show load and processing errors without applying`
- `picture replacement preserves image identity and is one undoable operation`
- `picture replacement rejects stale targets before and after decode`
- `Docs crops a picture, undoes, redoes and reopens saved bytes`
- `a cropped picture with a VML fallback keeps no uncropped bytes`
- `a cropped VML-only picture saves its cropped bytes`
- `a VML stamp beside a photo is the picture replaced and resized, the photo stays`
- `of two pictures in one run, only the one opened is replaced`
- `a VML stamp sharing its image with a neighbour's fallback is the one replaced and resized`
- `a picture whose run holds a text box with runs of its own is edited in that run`
- `a resized and replaced VML picture goes through the save plan to the run opened`
- `Docs removes a picture background and reopens transparent pixels`
- `Docs picture dialogs cancel without editing and fit a narrow viewport`
- `Picture launchers remain usable after resetting, saving and cancelling Crop (shell focus)`
- `Picture launchers remain usable after resetting, saving and cancelling Crop (editor focus)`
