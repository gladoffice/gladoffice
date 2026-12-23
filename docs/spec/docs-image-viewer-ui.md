<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs image viewer

Docs mounts a local Svelte image viewer through a temporary thin adapter while
the editor host migrates. The shared React viewer remains available to other
editors. Existing shared viewer CSS, pure dialog-name translations and SVG paths
are reused without modifying the shared UI package.

The public props remain `src`, optional `alt`, `labels`, `onClose`, optional
`onSave`, and optional `lang` (English by default). Optional `documentKey` and
`returnFocus` let the host scope focus restoration to the document that opened
the viewer. Viewing and saving an image do not edit the document or depend on
document write permission.

The viewer fits images with 48 pixels of padding on each side and 56 pixels for
the toolbar, never enlarging them beyond their natural size. Resizing the window
recomputes fit only while fit mode is active. Actual Size and the `0` key reset
pan and set 100%. Zoom buttons, `+`, `=`, `-` and wheel input compound immediately
and clamp manual zoom to 5–1600%. Left-button dragging pans the image until mouse
release or window blur. The original optional Save button calls the host callback.

Source or document changes reset measurement, fit and drag state; a save under another
name, which changes neither, keeps zoom and pan. Cached images
are measured after mount; late loads from detached images are ignored. Disposal
removes input listeners and rejects callbacks or drag work from the old viewer.

The modal is named in all 21 languages and focuses Close on opening. Tab remains
inside it, including when its backdrop holds focus. Escape and viewer zoom keys
are stopped before reaching the editor. Escape and a direct backdrop click close
the viewer; toolbar or image clicks do not. Closing returns focus to a connected
opener unless another surface or document has taken over focus. Language changes
update names without resetting zoom, pan or focused controls.

## Acceptance criteria

- Svelte image viewer renders without React and names itself in all 21 languages.
- Cached and loaded images fit without enlargement and respond to window resize.
- Zoom buttons, wheel and repeated keyboard input compound and clamp correctly.
- Actual Size resets pan while manual zoom survives viewport changes.
- Zoom and pan survive a save under another name, which leaves the picture and document as they were.
- Left dragging pans and mouse release or window blur ends the gesture.
- Source and document changes reject stale image loads and reset active gestures.
- Viewer controls preserve optional Save and isolate backdrop dismissal.
- Tab, Escape and initial and restored focus stay within the modal contract.
- Disposal removes keyboard, wheel, resize and drag work from the old viewer.
- Viewing, zooming and saving an image leave the DOCX document unchanged.

The integration owner records the shared React glyph and stylesheet provenance
and global migration progress after merging this block. No translations are
written or reviewed as part of the implementation.
