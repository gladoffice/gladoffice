<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs References UI

The References ribbon and its Caption, Create Source and Mark Index Entry dialogs
render in Svelte. The existing `ReferencesTab` React export becomes a thin mount
adapter. The UI imports framework-free editor/engine operations and the shared
Svelte dialog; it does not import React, legacy ribbon UI or shared React pickers.
The new surface preserves the current ribbon groups and existing translated labels.
No AI control or external request is introduced. There is no Zotero group: GladOffice
is a browser app and cannot reach Zotero's word-processor bridge (owner decision,
2026-10-12). Zotero fields already in a DOCX still render and save unchanged.

Table of Contents uses the existing heading collector and generated TOC fields.
Page numbers are included only when their count matches the heading entries.
A new field lists at least three heading levels, as Word's does, and more when the document has them.
Update Table replaces the first table of contents (never a list of figures or tables, a `TOC` field
with `\c` or `\a`) and retains a trailing page break. The field keeps its own instruction and right tab
stop, and lists what the instruction names: the heading levels of `\o` and the styles of `\t`
(for a name the file has no style of, as a localised Word writes it, the headings of that level).
Levels of `\n` (all without a range) get no page number and no tab before it. With `\b` only the
headings inside that bookmark are listed, its name read without regard to case; where it ends comes
from the opened file, and one made in the editor holds its paragraph. The table stays as it is, with
a message, when the bookmark is missing, has no end or covers only part of a heading, or the range of
`\n` cannot be read. What Word lists for a heading only partly inside the bookmark was not checked:
the refusal is our choice. Known limit: the chapter numbers of `\s` ("2-14") are not written, only
the page; the instruction keeps `\s`, so Word writes them when it updates the field.
The agent's `update_toc` and the CLI's `updateToc` do the same as Update Table.
Insert Caption gives the new caption its number by its place and numbers the later ones again in the
same Undo step, as Word does (2026-12-30). It is centred, 9 pt and blue-grey on the page at once, as
in the file (`a new caption has the look it has when it is opened again`). Update Field (F9) counts the numbers of captions (`SEQ`) again, in the order of the text, in the body
and in table cells, and writes them into their fields; text typed in a caption stays (2026-12-30). A
label keeps its numbers where the count cannot be told: a restart at headings (`\s`), a switch not
read here, or a field of it in a text box, in a table with a nested table or in an equation.
The assistant's `updateFields` counts only the captions in cells and ordinary paragraphs, and leaves
a locked number and a label counted by headings as they are. Both count a hidden number (`\h`) without
showing it, and neither counts nor changes a number that a tracked deletion holds
(`packages/docs-core/tests/caption-fields.test.ts`). In all of these,
missing headings or fields show the existing translated messages without mutation.
Footnote and endnote insertion dispatch their existing callbacks. Citations use the
engine formatter. A bibliography keeps its heading and lists the sources by author, then year, in the
order of the Region's language, as Sheets sorts texts (`textOrder`); a style that numbers its citations
lists them by number. One already in the document is never sorted again.

Create Source preserves all five source types, required trimmed title, author, year,
publisher/journal/site name and the optional website address. Tags remain unique
against the latest source list. Source fields and caption text survive live language
switches. Caption label selection uses a stable translation key so Figure, Table and
Equation remain selected and relabel correctly. Caption numbers count existing SEQ
fields, including original XML blocks; matching treats labels literally. Index marking
starts from the selected text and inserts a trimmed XE mark at its captured position,
clamped to the current document. Index insertion keeps unique terms, sorted in the
UI language's collation, and the existing generated field XML. These editor operations remain undoable and saveable.

Every mutation rechecks document availability, explicit permission/read mode and the
live editor's editable/destroyed state. Menus and dialogs opened before permission
loss cannot submit. Dialogs belong to their original editor/document key and close
on replacement. Captured dialog contexts retain the raw document key, so assigning
the same caller-owned key again preserves the open dialog. Composition Enter never submits. Shared dialogs provide accessible
names, focus trapping, Escape/backdrop cancellation and focus restoration. Switching
among all 21 UI languages preserves focused controls, selected options and drafts.
Ribbon messages (an empty index, missing headings or sources) go to the status line,
never a native alert.
References operations target the main document's schema. An active textbox,
header/footer or other subeditor disables these controls and pending submissions;
the UI never silently writes the main body while a different editor has focus.

## Integration

`ReferencesTab` retains every existing prop and adds optional `canEdit`, `readOnly`,
`documentKey`, `activeEditor` and `onAlert` props. The parent supplies its current
document identity as `documentKey`, `readMode` as `readOnly`, and its body-editing
permission as `canEdit`. The current `hasDoc={canEdit}` call remains compatible.
Pass Ribbon's `ed` (`sub ?? editor`) as the optional `activeEditor`; omitting it means
the main editor owns the current selection. `doc?.parsed` supplies a stable document
key across save metadata changes.
The existing Ribbon dropdown owner remains authoritative.

Acceptance criteria:

- `Docs Svelte References inserts and updates TOC fields with matching page numbers`
- `Docs Svelte References preserves an original TOC trailing page break on update`
- `Docs Svelte References reports missing headings TOC sources and index terms`
- `Insert Caption between two numbers the later ones, and one Undo takes both back`
- `Update Field numbers the captions in the order of the text`, `a caption keeps its typed text and its
look when its number changes`, `a label counted by headings keeps its numbers`
- `a new number in two looks is written as one field`, `Update Field leaves the number a tracked deletion
holds for Reject`, `Update Field counts a hidden restart without a result`, `a reference to a whole caption
shows none of its hidden words`, `a number in a link field stays in the block that shows it`, `a list of
contents takes a heading without its tracked deletions` (`apps/docs/tests/caption-numbers.test.ts`)
- `Update Table passes over a list of figures`, `Update Table keeps the instruction, its levels and the
tab stop`, `Update Table lists the paragraphs of the styles the instruction names`
  (`apps/docs/tests/toc-update.test.ts`)
- `Update Table takes the headings of the level when a named style is not in the file`
- `Update Table writes no page number on the levels of the n switch`, `Update Table lists only the
headings inside the bookmark of the b switch`, `Update Table finds a bookmark beside the headings of
one content control`, `Update Table leaves a table whose bookmark it cannot
follow`
- `References messages go to the status line, not a native alert`
- `Docs Svelte References inserts notes citations and ordered bibliographies`
- `Docs Svelte References creates every source type with trimmed unique tags`
- `Docs Svelte References numbers caption labels from existing sequence fields`
- `Docs Svelte References marks selected text and inserts a unique sorted index`
- `the index sorts its entries in the UI language`
- `Docs Svelte References rechecks permissions in already open menus and dialogs`
- `Docs Svelte References rejects main-body operations while a subeditor is active`
- `Docs Svelte References closes stale dialogs after editor or document replacement`
- `Docs Svelte References preserves each dialog across same-document prop updates`
- `Docs Svelte References preserves dialog drafts focus and selections across all languages`
- `Docs Svelte References traps focus cancels dialogs and ignores composition Enter`
- `Docs References fields sources and notes persist through save and reopen`
- `Docs References commands stay disabled in a protected document`
