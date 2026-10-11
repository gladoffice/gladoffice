<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs picture dialogs in Svelte

Crop and Remove Background render in Svelte through temporary React mount adapters.
The existing native Image/canvas pipeline and edge-sampled cutout algorithm remain.
Image processing never sends network requests. Existing Docs translation keys supply
all labels and update while a dialog is open. Shared Dialog provides focus trapping,
Escape, outside dismissal and return focus. Chrome colors use theme tokens; exported
pixels never depend on the theme.

Crop preserves eight drag handles and movement within the image; a mouse, a finger
or a pen drags them (pointer events). Its preview fits
the viewport without enlarging the source; even images smaller than the minimum
16-pixel crop handle spacing remain bounded. Enter applies only within this dialog,
excluding composition and Cancel. Cropping uses source-resolution coordinates and
preserves JPEG output at quality 0.92; other inputs output PNG. Remove Background
samples the original border, previews at at most 520 pixels, and recomputes at full
resolution when applied. Slider updates are coalesced with requestAnimationFrame.

The host captures the active image editor, node selection and document at opening.
Replacement rechecks the captured state and current permissions before and after
image decoding. A changed document, selection, active editor, source or destroyed
editor prevents mutation. Replacement preserves the display width, wrapping and
original-image patch identity, updates height to the new aspect ratio, and clears
the old OOXML crop/fill window. Each replacement is one undoable operation.

Cancel, Escape, unmount and stale data invalidate pending loads, preview frames and
deferred processing. Cancellation remains available during processing, and a
dialog that stays open after an apply that could not run shows Apply again, never
a lasting Processing. A callback cannot run twice. Cancelling a still-valid picture dialog restores focus through
the owning editor view before removing the modal, preserving its NodeSelection
and Picture Format context in browsers whose native contenteditable focus would
otherwise place a body caret. Passive disposal or an invalid target does not
request that editor-view focus. Loading and canvas failures are visible and cannot apply stale
pixels. The host passes canEdit, documentKey and canApply guards and a returnFocus
element; the exported adapters retain the legacy three required props.

Acceptance tests:

- `crop geometry preserves bounds for every handle and tiny images`
- `Svelte Crop applies original-resolution coordinates and preserves JPEG output`
- `Svelte Crop scopes Enter, traps focus and restores the opener on cancellation`
- `Svelte picture dialogs translate live across all 21 languages`
- `Svelte picture dialogs reject stale sources, documents and permissions`
- `Svelte Cutout previews and applies the same border colors at full resolution`
- `Svelte Cutout cancels deferred processing and preview frames`
- `Svelte Cutout leaves Processing when its apply cannot run`
- `Svelte Crop drags its handles with touch and pen as well as a mouse`
- `Svelte picture dialogs show load and processing errors without applying`
- `picture replacement preserves image identity and is one undoable operation`
- `picture replacement rejects stale targets before and after decode`
- `Docs crops a picture, undoes, redoes and reopens saved bytes`
- `Docs removes a picture background and reopens transparent pixels`
- `Docs picture dialogs cancel without editing and fit a narrow viewport`
- `Picture launchers remain usable after resetting, saving and cancelling Crop (shell focus)`
- `Picture launchers remain usable after resetting, saving and cancelling Crop (editor focus)`
