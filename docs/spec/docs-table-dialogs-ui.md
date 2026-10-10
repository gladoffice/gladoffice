<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs table dialogs in Svelte

The four small table dialogs and all five Table Properties tabs use Svelte 5.
Existing React exports remain temporary mount adapters. Table commands and the
DOCX model stay in the existing core; the dialogs do not import React.

Split Cells retains columns, rows (1–50), merge before split and its disabled
1-by-1 confirmation. Insert Cells retains all four directions and count (1–100).
Delete Cells retains shift left/up and entire row/column, with shifting disabled
for merged grids. Cell Margins edits only the table's four default margins.

Table Properties retains AutoFit contents/window/fixed, alignment, inline/left/
right wrapping, signed positions and text distance, default margins, row height
and rule, page breaks, leading repeat headers, row/column navigation, column and
cell width, cell vertical alignment, inherited/custom margins and wrapping, and
alternative title/description. Only touched fields are written. Previous/Next
commits the current row/column/cell drafts before moving the selection, as before;
Cancel does not undo changes already committed through Previous/Next.

Each action targets the editor and table selection captured when the dialog
opens. Read-only, destroyed, replaced, externally changed or inactive editors
cannot receive pending writes. Internal Previous/Next moves remain valid. Each
confirmation or navigation commit is undoable independently. The host may pass
`canEdit`, `documentKey`, and `returnFocus` through every adapter and Svelte
dialog. The live host permission is checked before each write, even before the
editor receives its editable-state update. A changed document key permanently
invalidates that open session, including when the editor and ProseMirror document
node are unchanged. Read-only row/column navigation remains available without
committing pending drafts. Explicit launchers take precedence over incidental
active elements when restoring focus after dismissal. `TableDialogKind` is
exported by the framework-free values module and re-exported by the adapter.
Disposal removes
listeners and blocks callbacks retained after unmount. Dialogs reuse the shared
focus trap, Escape/backdrop dismissal, opener restoration and exact-twip length
input. Existing translated keys update in all 21 languages without replacing
focused controls or losing draft text. No new translation keys are required.

The Table Layout ribbon can remain selected after a dialog or Undo. Browser
acceptance opens that tab only when it is not already expanded: pressing an
active tab intentionally collapses the ribbon. Tests retain the structure and
Undo assertions after each dialog instead of assuming that every action returns
to Home. Responsive groups can also fold at desktop widths. Before activating a
retained command in a closed folded group, browser acceptance opens the visible
launcher identified by that group's `aria-controls` relationship. It then checks
that the launcher is expanded and clicks the visible command normally. This
applies to Cell Margins in Alignment as well as the structure/property commands;
the dialog, Undo and saved-DOCX assertions remain unchanged.

Acceptance criteria:

- `Svelte split cells preserves dimensions, merge choice and undo`
- `Svelte insert cells preserves every direction and count`
- `Svelte delete cells preserves every mode and merged-grid restrictions`
- `Svelte cell margins changes only default margins and is undoable`
- `Svelte table properties preserves AutoFit, alignment, float settings and margins`
- `Svelte table properties commits row and column navigation independently`
- `Svelte table properties navigates read-only rows without committing pending values`
- `Svelte table properties preserves cell size, alignment, margins and wrapping`
- `Svelte table properties trims alt text and leaves untouched attributes intact`
- `Svelte table dialogs reject read-only, stale and destroyed editors`
- `Svelte table dialogs honor live host permission before editor editable updates`
- `Svelte table dialogs reject replaced document identities with unchanged editor state`
- `Svelte table properties navigates after host permission revocation without writing drafts`
- `Svelte table dialogs restore the explicit launcher after dismissal`
- `Svelte table dialogs preserve drafts and focus in all 21 languages`
- `Svelte table dialogs dismiss, restore focus and dispose without late writes`
- `Docs table dialogs edit structure and preserve undo from the Table Layout ribbon`
- `Docs table properties and cell margins persist in saved DOCX`
