<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs Insert UI

The Insert ribbon, its menus, and its Bookmark, Cross-reference, Chart, Table,
Link and Equation dialogs render in Svelte. Temporary React adapters preserve the
existing exports used by the controller and keyboard launchers. The existing
DOCX model, insertion commands and undo history stay authoritative.

Pages retains all cover presets and removal, Blank Page and Page Break. Tables
retains its 8-by-10 hover grid and the explicit 63-column/200-row dialog. Pictures,
all shared shape presets and draw mode, both text-box modes, all WordArt presets,
Drop Cap and the five fields remain reachable. Links, bookmarks and REF fields,
comments, header/footer editing and removal, all six page-number positions,
format/removal, all symbols and all eight equations retain their behavior.

Inline insertions use the active body, header/footer or textbox editor. Block
insertions keep their existing top-level placement semantics. Commands check live
editability at activation, including async picture completion and drawing. Dialogs
capture their editor, document key and selection; replacing the document,
changing the active editor, or invalidating the captured document prevents a stale
apply. Bookmark edits may continue within the same dialog after its own changes.
Comment insertion remains available under comments-only protection.

Menus expose accessible names and keyboard navigation; Escape restores the owning
ribbon button. Dialogs use the shared focus trap and restore their launcher. Live
language switching updates existing nodes without resetting drafts or focus.
Document preview colors remain document colors. No new translations are needed.

The shared gallery data and geometry helpers are React-free in
`@gladoffice/ui/shape-library`. Until Docs switches to that entry, it retains a bounded
Apache-2.0 extraction of them, attributed to the former packages/ui/src/shape-gallery.tsx.

Routing follows the original document boundary: cover/blank pages/page breaks,
block pictures, floating shapes/text boxes/WordArt and charts act on the captured main document.
Inline insertions never fall back to the main document when an active subeditor
lacks the required node, mark or paragraph attribute. Table, Drop Cap, bookmark,
reference, equation and field entry points reflect those schema capabilities.

Blank Page preserves its existing top-level operation. In the middle of content,
it creates an empty paragraph with `pageBreakBefore`, then places the second page
boundary on the following paragraph; a following table uses an empty break spacer
because the table cannot carry that paragraph attribute. Existing following breaks
are retained without an extra spacer. At document end only the new blank paragraph
is needed, so no third page is appended. Text and unrelated paragraph/run attributes
survive, the caret lands inside the new blank paragraph, and one undo/redo reverses
and restores the complete insertion. The ribbon targets the main document while a
text-box editor is active, and both helper and UI retain their read-only guards.

Chart values are read with the UI language's group and decimal separators
(`1.234,5` in German), digits and sign marks, including Arabic formatted numbers.
Each value keeps the locale in which it was entered, so a language change preserves
the draft's text, focus and numeric meaning; subsequent input uses the new locale.
Bookmark names follow Word: a letter of any script (or an
underscore) first, then letters, marks, digits or underscores.

Acceptance tests:

- `Docs Svelte Insert covers pages tables illustrations text links comments headers and symbols`
- `Docs Svelte Insert applies and removes Drop Cap with undo and redo`
- `Docs Svelte Insert removes page fields while retaining header and footer text`
- `Docs Svelte Insert inserts every symbol into the active editor with undo`
- `Docs Svelte Insert routes fields headers and comments with live permissions`
- `Docs Svelte Insert keeps all menu nodes and focus across 21 languages`
- `Docs Svelte Insert cancels stale menus and deferred picture insertion`
- `Docs Svelte Insert Table clamps counts and inserts nested tables`
- `Docs Svelte Insert Link preserves formatting and tooltip while editing or removing`
- `Docs Svelte Insert dialogs refuse changed documents editors and permissions`
- `Docs Svelte Insert Bookmark validates names adds jumps deletes and inserts references`
- `Docs Svelte Insert Bookmark accepts names in every script`
- `Docs Svelte Insert Chart reads decimal commas in the UI language`
- `Docs Svelte Insert Chart preserves numeric drafts across language changes`
- `Docs Svelte Insert Chart reads Arabic formatted numbers`
- `Docs Svelte Insert Chart handles all kinds categories series and numeric values`
- `Docs Svelte Insert Equation previews inserts and re-edits inline and block equations`
- `Docs Insert saves Drop Cap symbols bookmarks references and equations`
- `Docs Insert removes page numbers without removing header and footer text`
- `Docs image insertion rejects a replaced document while image decoding is pending`
- `Docs shape drawing rejects a stale owner before insertion`
- `Docs shape drawing cancels listeners and delayed placement after disposal`
- `Docs disposing an older shape mode leaves a newer mode cancellable`
- `Docs Svelte Insert cover names and previews update live without replacing focused cards`
- `Docs Svelte Insert retains structural commands in the main document`
- `Docs Svelte Insert disables unsupported subeditor insertions without falling back`

- `Docs Svelte Insert references main-document bookmarks from a supported subeditor`

- `Docs Blank Page splits content around an empty page with two page boundaries and one undo`
- `Docs Blank Page preserves following paragraph attributes and an existing page boundary`
- `Docs Blank Page places a second boundary before a following table without changing it`
- `Docs Blank Page appends one final empty page without a third page`
- `Docs Blank Page helper ignores read-only and destroyed editors`
- `Docs Svelte Blank Page preserves the active textbox and inserts exactly in the main document`
- `Docs Svelte Blank Page rejects activation when editing is unavailable`
