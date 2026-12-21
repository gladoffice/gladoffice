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
untouched attributes of mixed runs stay unchanged. The Latin and East Asian font
fields open the shared font picker (docs/spec/fonts.md) in a popup under the field:
its search box takes focus, Enter or a click picks a font and returns focus to the
field, and Escape closes the popup (not the dialog) and returns focus to the field.
Device fonts follow fonts.md: every installed font is listed only after the picker's
"Show all fonts on this device" row is clicked, never from opening the field; a
denial is not remembered. The document's own fonts are listed under "In this
document", and an Office family the probe does not find (Calibri on a machine
without it) is listed only there. The New and Modify Style dialog's font field is
the same field.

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
selection callback may explicitly return focus to the editor. A dropdown sits in its
field's `<label>`, and a click on one of its options never reaches the trigger through it:
Safari passes such a click on to the trigger, which reopened the list over the next row.
Drafts, selected tabs and active control focus survive every live language switch.

Acceptance criteria (test names):

- `Font dialog lists every device font only from the picker's own click and asks again after a denial`
- `Font dialog font fields pick through the shared picker and Escape closes only the picker`
- `the Style dialog picks its font through the shared picker`
- `Docs font dialogs list the Office families always and an uninstalled font only when the document uses it`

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
- `a dialog dropdown's option click does not reach its trigger through the label`
- `Docs Font dialog applies both tabs and saves character formatting`
- `Docs phone list and formatting dialogs keep every field and action reachable`
- `Docs Paragraph dialog applies both tabs and restores them with one undo`
