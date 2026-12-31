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

### Indents in characters, spacing in lines (decision 2026-12-05)

CJK documents say "first line 2 characters" and "1 line before": `w:ind`
`w:leftChars`, `w:rightChars`, `w:firstLineChars`, `w:hangingChars` and `w:spacing`
`w:beforeLines`, `w:afterLines`, in hundredths of a character or a line. GladOffice
keeps them as such on open, edit and save:

- **Layout.** A character indent supersedes its twips twin; first line and hanging
  count the first text run's size, left and right the Normal style's (Word for Mac
  probe 2026-09-02, `packages/docx-engine/tests/char-unit-indents.test.ts`). A line
  value overrides its twips twin (ECMA-376 Part 1, 17.3.1.33 `spacing`); one line
  is the section's `w:docGrid` `w:linePitch` when the grid is `lines` or
  `linesAndChars` (17.6.5 `docGrid`), otherwise 240 twips (12 pt, the single line
  LibreOffice's DOCX import uses for `beforeLines`, `writerfilter` DomainMapper).
  A zero in either unit is Word's "not in this unit" marker and leaves the twips
  value in force. The 12 pt fallback and the grid pitch are not yet probed in Word
  (TODO). Line values layer through the style chain per side; only a `…Lines`
  attribute replaces an inherited one (a direct twips `w:before` does not), as with
  character indents (not probed in Word).
- **Save.** An unedited paragraph keeps its bytes. An edit keeps every unit it did
  not change: a component whose twips value is unchanged is written again in
  characters or lines next to its twips twin; a component the user set in points
  is written in twips with the explicit `…Chars="0"` / `…Lines="0"` Word writes, so
  the value from the style chain no longer wins. An edit in characters or lines
  (`indentChars`, `spacingLines` in the paragraph format) writes those attributes
  and their resolved twips; the sides it does not set keep the file's units, side
  by side. An op sizes the twips the way the parser does: a first-line character is
  the first run's size (else Normal's), a left or right one Normal's, a line the
  section's grid pitch; the hosts pass Normal's size and the grid.
  `w:leftChars` says where the first line starts, `w:left` where the others do: a hanging
  indent in characters beside a left one in points is written in points, as Word leaves
  `w:left` out of account beside `w:hangingChars`.
- **Dialog and ops.** The Paragraph dialog's indent fields can switch between the
  length unit and characters, the spacing fields between pt and lines. The unit is
  written in the field like any other unit, with the one CJK exception (shell.md,
  Units inside number fields): `ch` and `line`, or Word's words for them in Chinese,
  Japanese and Korean UIs. Typing a value in the other unit (`2ch`, `1 line`, a
  CJK word, or a length in a field in characters) switches the field. A paragraph
  of the text whose file holds a side in characters or lines shows it so (2026-12-31), the
  left indent with a hanging one in it, as the field counts it; one in a cell, header or note
  shows points until it is set in characters or lines in this session (TODO.md). A length typed that is
  just as long as the characters or lines keeps the file's unit. The agent ops and the CLI
  and MCP accept the same values (`"2ch"`, `"1line"`), at most 100 of either, as the
  dialog's fields do.

Acceptance criteria (test names):

- `a paragraph indented in characters keeps w:firstLineChars through an edit and a save`
- `a line is 12 pt without a line grid and the grid pitch with one`
- `a line value overrides its twips twin and a zero leaves the twips in force`
- `an edit in points cancels the character unit it replaces`
- `an edit in characters and lines writes them next to their twips twins`
- `an unedited paragraph keeps every character and line attribute byte for byte`
- `the left edge in characters leaves out the hanging indent, which the twips count in`
- `a word typed in a paragraph with units of its own, its style and the defaults changes nothing else`
- `an indent in characters set with Track Changes is rejected to the old one`
- `setParagraphFormat in characters and lines saves w:firstLineChars and w:beforeLines`
- `a later edit in points replaces the characters`
- `characters set where the twips are the same already are saved`
- `docs apply writes indents in characters and spacing in lines`
- `an edit of one side in characters or lines keeps the other sides in theirs`
- `an op on one side keeps the file other sides in characters and lines`
- `an edit keeps an unchanged style line value and cancels a changed one`
- `an op in characters and lines sizes the paragraph with Normal and the section grid`
- `the Paragraph dialog sets spacing in lines and shows it in lines again`
- `the Paragraph dialog sets indents in characters and shows them in characters again`
- `the Paragraph dialog shows the characters and lines of the file`
- `a left edge in characters beside a hanging indent shows with the hanging in it`
- `a cell, a new outline level and a tracked change keep the characters and lines beside the edit`
- `a zero that takes away the units of a style stays with an edit of another side`
- `characters and lines show as Word writes them in Chinese, Japanese and Korean only`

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
