<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs Home Font group

The Home Font group renders in Svelte through a thin React adapter. Existing Home
commands, size parsing, text-style marks, case operations and inactive selection
decorations remain the authority. Its font menu is the shared font picker
(`@gladoffice/fonts`, docs/spec/fonts.md). The
parent retains its persistent font-size stepper and passes a stepping callback so
keyboard shortcuts still work while another ribbon tab is active.

The group receives the main editor, its explicit active target (falling back to
the format snapshot's subeditor), the format snapshot, document identity and live
permissions. All commands target that editor, including header and text-box
editors. Pending drafts and menus belong to the document and target that opened
them. A document/target change, read mode, editor destruction or lost permission
cancels them. Live language changes preserve drafts, selection and focused inputs.
Dropdown state and remembered color/highlight pens can be controlled by the
parent, preserving mutual exclusion and pen choices across ribbon tab changes.

Font and size inputs remain editable comboboxes: Enter commits, Escape and blur
cancel, composition does not prematurely commit or autocomplete, and pointer presses
on a menu survive input blur. Typing in the font box completes the name inline
(only the completed suffix is selected) from the fonts Docs knows at once: the common
Office families of the UI language, the GladOffice fonts, the device fonts an earlier
enumeration found and the document's own fonts. Typing also opens the font menu,
filtered by the typed text, with the completed family highlighted. The menu is the
shared picker driven by the font box: it shows no search box of its own and never
takes focus, and ArrowUp and ArrowDown in the font box move through its fonts,
showing each one in the box as a draft without applying it. The caret button opens
the whole list. Device fonts follow fonts.md: common ones are found by the probe
without a prompt, and every installed font is listed only after the "Show all fonts
on this device" row is clicked; a denial is not remembered, so the next click asks
again. Latin choices only change the Latin slot; East Asian choices (an East Asian
name, or a GladOffice font for Chinese, Japanese or Korean) update both slots. Enter
on an unchanged font leaves latent Latin formatting intact. A size commit normalizes
mixed runs. Text-style patches preserve unrelated per-run formatting.

The picker previews each family in its own face only for the rows on screen once
the list rests (fonts.md); it renders only the rows near the viewport.

GladOffice fonts (fonts.md, Docs) load when picked anywhere in Docs and when a
document that names them opens; the text redraws and pagination re-measures once they
have loaded (fonts.md, Late fonts). Opening does not wait for the files. Docs treats a loaded
GladOffice font as drawing only: whether a family counts as installed, and so its
substitution chain and line height, is decided before its faces are declared, so a
document paginates the same however its fonts arrived. Families Docs maps to a
calibrated, size-adjusted stand-in for Word layout parity (the `* GO` aliases and the
bundled Poppins and Nanum Gothic subsets, `hasCalibratedAlias` in
`packages/docs-core/src/line-metrics.ts`) are never loaded as GladOffice fonts and keep
that mapping. Chains that drop the literal name (the scaled Noto Naskh and Noto Sans
Arabic aliases) do not draw the GladOffice face either. The open notice about missing
fonts leaves GladOffice fonts out: they are always available.
Missing device and calibrated families, including document defaults, remain in the
notice. It shows at most three names, followed by an ellipsis when more are missing.

The existing boolean underline toggle is preserved. The baseline has no
underline-style menu or Font-dialog launcher, so this block adds neither.
Highlight names keep the existing OOXML name labels. All other labels use existing
translation keys. The existing Svelte color palette supplies automatic, theme,
standard and custom colors. No runtime provider/network request is introduced.

Acceptance criteria (test names):

- completes font prefixes and navigates the shared font menu without applying drafts
- ignores composition and restores drafts on Escape and blur
- preserves latent Latin fonts on unchanged Enter and writes both slots for East Asian choices
- normalizes mixed sizes with typed, named and half-point values
- keeps inactive selection visible only while a combobox owns focus
- keeps a menu press alive through blur and cancels abandoned drafts
- keeps combobox drafts when only the suggestion caret closes
- applies all font marks, vertical alignment and clear formatting through Home commands
- applies case transformations and exposes width conversion only in its existing languages
- merges color and highlight patches without overwriting other run formatting
- routes font commands to the active subeditor
- cancels open menus and drafts when permissions, document or target change
- refuses retained menu handlers after permission loss, destruction or document replacement
- preserves drafts and focus across all 21 live languages and same-document rerenders
- lists every device font only after the picker's own click and asks again after a denial
- `the ribbon font box applies an Office font that is not installed`
- delegates size steps to the persistent controller and preserves explicit size commits
- keeps the font box focused while the shared picker is open
- `picking a GladOffice font in Docs renders it and keeps calibrated families' layout`
- `a document naming GladOffice fonts loads them on open and leaves them out of the missing-font notice`
- Docs font list previews only the rows near the viewport (browser guard)
- Docs Font dialog font list previews only the rows near the viewport (browser guard)
- saves and reopens font, size, marks, highlight and color changes in the browser

The browser acceptance suite is authored here and run by the coordinating agent
against its aggregate production build. This block does not start a browser server.
