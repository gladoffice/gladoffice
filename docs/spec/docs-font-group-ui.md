<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs Home Font group

The Home Font group renders in Svelte through a thin React adapter. Existing Home
commands, font lists and size parsing, text-style marks, case operations, inactive
selection decorations and the shared local-font cache remain the authority. The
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
cancel, composition does not prematurely commit or autocomplete, arrow keys
navigate fonts, and pointer presses on a menu survive input blur. Font completion
selects only its suffix. System fonts are requested only by user gestures, share
the existing cache, and remain retryable after denied access. Latin choices only
change the Latin slot; East Asian choices update both slots. Enter on an unchanged
font leaves latent Latin formatting intact. A size commit normalizes mixed runs.
Text-style patches preserve unrelated per-run formatting.

The font menu previews each family in its own face, but only for the rows on
screen once the menu has rested for 150 ms after opening or scrolling. Rows that
scroll away go back to the interface font; every row, name, section and keyboard
path stays in the menu. The Font dialog's Latin and East Asian font lists follow
the same rule, and resolve a family's preview chain (which probes the machine's
fonts) only for those rows. Before this, opening either list styled every row at
once: with 602 families the ribbon menu's first open blocked for 4.8 s and the
Font dialog's for 18 s on the development server. Font faces are not written
incrementally here (the bundled faces are a static stylesheet and a document's
embedded faces are added in one pass), so there is no stylesheet writer to batch.

The existing boolean underline toggle is preserved. The baseline has no
underline-style menu or Font-dialog launcher, so this block adds neither.
Highlight names keep the existing OOXML name labels. All other labels use existing
translation keys. The existing Svelte color palette supplies automatic, theme,
standard and custom colors. No runtime provider/network request is introduced.

Acceptance criteria (test names):

- completes font prefixes and navigates the common font menu without applying drafts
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
- loads system fonts only on gestures and ignores late results after cancellation
- delegates size steps to the persistent controller and preserves explicit size commits
- scopes highlighted-font scrolling to the owning group
- previews font faces only for rows on screen after the menu rests
- returns rows that scroll away to the interface font
- Svelte dropdown previews option faces only for rows on screen after the list rests
- Docs font list previews only the rows near the viewport (browser guard)
- Docs Font dialog font list previews only the rows near the viewport (browser guard)
- saves and reopens font, size, marks, highlight and color changes in the browser

The browser acceptance suite is authored here and run by the coordinating agent
against its aggregate production build. This block does not start a browser server.
