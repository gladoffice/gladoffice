<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs Font and Paragraph dialogs

Font and Paragraph render in Svelte 5 through temporary React adapters. Their
public callback contracts and exported character-format helpers remain available.
The Svelte dependency graph contains no React. Shared token styles, font lists,
font-size names, line-spacing helpers and length-unit parsing are reused.

Font retains Font and Advanced tabs, separate Latin/East Asian font slots,
local-system and document-only fonts, named CJK sizes, four face styles, color,
underline, strike/double strike, mutually exclusive super/subscript and caps,
hidden text, character scale, expanded/condensed spacing, raised/lowered position,
and kerning thresholds. The live sample previews every supported field, and
untouched attributes of mixed runs stay unchanged. Local font enumeration is
cached after successful enumeration and never makes a network request. Uncached
fonts load from the font dropdown opening gesture. A denied query leaves the
cache retryable by a later gesture rather than permanently caching an empty list.

Below 640px, Font's color/effects and kerning rows wrap within the dialog content
width. Checkbox labels may wrap, while their native inputs remain intact and
keyboard reachable. Long localized labels cannot push controls beyond the modal.
Desktop rows, Font/Advanced drafts, preview, apply and cancel semantics remain
unchanged; the modal's existing vertical scrolling accommodates taller content.

Paragraph retains Indents and Spacing and Line and Page Breaks tabs, visual
alignment resolved per paragraph direction, outline levels 0–9, negative indents,
first-line/hanging indents, six line-spacing modes and values, before/after
spacing, contextual spacing and all five pagination checkboxes. Style-inherited
flags stay inherited unless changed. Styled headings and lists keep their
noneditable outline levels. One apply uses the existing core operations in one
undo step, isolated from earlier typing. The dialog shows the active paragraph;
OK writes only the fields the user changed, to every selected paragraph, so the
other paragraphs keep their own values. A value set to zero is written as an
explicit zero, and spacing keeps half points (7.5 pt).
Explicitly selecting or entering the displayed value applies it to every selected
paragraph, even when it matches the active paragraph or the user changed it and
then restored it. Untouched fields and individual pagination flags stay unchanged.

Each dialog captures the active editor and selection when opened. A changed
selection, document, active editor, read-only state or destroyed editor fences
late writes. Controls become disabled when the captured edit is no longer valid.
Cancel, Escape and backdrop dismissal never mutate the document. Shared Dialog
traps focus and returns to an explicit launcher, otherwise to the captured editor.
A dropdown handles Escape before the dialog and preserves trigger focus. Its
selection callback may explicitly return focus to the editor. Drafts,
selected tabs and active control focus survive every live language switch.
The Font dialog's font lists preview a family in its own face only for the
rows on screen, once the list has rested for 150 ms; the dropdown asks the
dialog for a family's preview chain only for those rows and for the chosen
value (see docs-font-group-ui.md).

Acceptance criteria (test names):

- `local font cache retries a rejected query and shares only successful results`
- `Font dialog waits for a font-picker gesture before querying local fonts`

- `Font dialog rejects a changed selection instead of formatting another paragraph`
- `Paragraph dialog rejects a changed selection instead of formatting another paragraph`
- `Paragraph dialog batches alignment, spacing and outline into one isolated undo step`
- `Svelte Font dialog preserves mixed runs and applies both tabs in one undo step`
- `Svelte Font dialog preserves every effect and character-spacing option`
- `Svelte Font dialog keeps local and document fonts and localized size choices`
- `Svelte Paragraph dialog retains all spacing, indent and pagination controls`
- `the Paragraph dialog writes only the fields the user changed to every selected paragraph`
- `the Paragraph dialog keeps explicit zero and fractional point spacing`
- `Svelte Paragraph dialog applies explicitly reselected alignment to mixed paragraphs`
- `Svelte Paragraph dialog applies explicitly restored spacing and indents to mixed paragraphs`
- `Svelte Paragraph dialog applies explicitly restored pagination flags to mixed paragraphs`
- `Svelte Paragraph dialog respects inherited flags, RTL and locked outline levels`
- `Svelte font dialog protects the active textbox selection and keeps Undo isolated`
- `Svelte paragraph dialog protects the active textbox selection and keeps Undo isolated`
- `Svelte font dialog rejects late canEdit writes`
- `Svelte paragraph dialog rejects late editorReadonly writes`
- `Svelte format dialogs preserve drafts and focus in all 21 languages`
- `Svelte format dropdowns retain keyboard navigation and local Escape dismissal`
- `Svelte dropdown leaves callback-directed focus intact`
- `Svelte dropdown previews option faces only for rows on screen after the list rests`
- `Docs Font dialog applies both tabs and saves character formatting`
- `Docs phone list and formatting dialogs keep every field and action reachable`
- `Docs Paragraph dialog applies both tabs and restores them with one undo`
