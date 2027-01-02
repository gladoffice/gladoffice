<!-- SPDX-License-Identifier: Apache-2.0 -->

# Sheets priority action parity

This supplements the one-time Sheets parity inventory with executable evidence.
The existing registry and shortcut tests prove routing, and the modal tests prove
focus. They do not exercise Goal Seek, Subtotal, Text to Columns, Outline,
fourteen Cell Styles, or all four Merge actions against a workbook.

The focused tests use real Univer commands, formula calculation, selection, and
undo history. They save the resulting live model through the existing XLSX
gateway, reopen the emitted bytes, and inspect worksheet/style XML where the
basic reader does not expose formatting or outlines. This tests action results
and file encoding, not the App journal listener, the WASM engine, chrome wiring,
or the complete browser Save flow. No action callback mock is persistence
evidence.

Acceptance criteria:

- Goal Seek solves dependent formulas in automatic and manual calculation modes,
  preserves the formula and unrelated cells on save/reopen, and undoes in one step.
- Goal Seek restores the original input after non-convergence or a formula error
  and rejects non-formula targets and formula/text changing cells without edits.
- Subtotal inserts contiguous-group and grand-total formulas for sum, count, and
  average, retains source rows and formulas through save/reopen, and undoes the
  complete insertion in one step. Redo restores the formulas and calculated
  results, including the grand total.
- Subtotal rejects an invalid source or identical grouping/value columns before
  mutating the workbook.
- Text to Columns splits comma, semicolon, space, and tab selections, preserves
  surrounding cells, persists the result, and restores the input with one Undo.
- Consolidate by left-column labels matches labels literally and without case, as
  Excel's labels do: `A*`, `?`, `~` and `>5` are labels, not patterns, and the number 7
  is not the text "7". Sum adds the numbers of a label's rows, Count counts their
  non-empty values (COUNTA, as by position), Average divides the sum by how many
  numbers there are, so a blank or text value is never a zero. The formulas use
  `EXACT`/`UPPER`/`ISTEXT` inside `SUMPRODUCT`, which Excel and the sheet engine both
  evaluate literally (the engine applies wildcards to `=`). Acceptance, on values the
  formula engine computes (`apps/sheets/tests/consolidate-values.test.ts`): `averages
only the values there are: a blank is not a zero`, `averages numbers only; counts every
non-empty value, as COUNTA does`, `matches labels literally: wildcards and comparison
signs are just text`, `keeps a number label apart from the same digits as text`, `adds
up several source areas`, `keeps the values through the save and a reopen`. Labels not loaded
  yet load the rest of the workbook first. What cannot be written (a formula past Excel's 8,192
  characters, a workbook too large to load) is said in the dialog, which stays open: `a formula
past 8,192 characters, and a write something else refuses, are said and change nothing`, `waits
for source rows that are not loaded yet, unless the dialog closes`.
- Text to Columns reads each field as if it were typed, by the Region (`1.234` is 1234 in
  Germany). Acceptance: `reads each field by the Region`.
- Text to Columns rejects a multi-column selection without changing cells.
- Text to Columns writes exactly the fields each row splits into: the cell right of
  the last field, a formula there and a blank row's neighbours stay as they were; a
  selection below row 1 is split like any other; one Undo restores everything. It runs
  GladOffice's corrected copy of Univer's command (`apps/sheets/src/renderer/text-to-columns.ts`;
  Univer's clears one column too many and reads its row index as absolute). Acceptance:
  `keeps the cell right of the fields, also in the saved workbook`, `splits a selection
below the first row, also in the saved workbook` (`ribbon-workbook-parity.test.ts`),
  and the five cases of `apps/sheets/tests/text-to-columns.test.ts`.
- Outline groups and ungroups rows and columns with levels clamped to zero
  through seven, saves the levels, and restores both metadata and persisted
  output with Undo and Redo.
- Outline hide/show detail restores hidden cells and the summary collapsed flag
  together with Undo and Redo.
- All fourteen Cell Styles apply their declared formatting to the selection,
  preserve values and neighboring formatting through save/reopen, and undo the
  complete preset in one step.
- Merge and Center, Merge Across, Merge Cells, and Unmerge use actual workbook
  merges, preserve their documented alignment, persist ranges, and undo in one
  step.
- Style presets and Merge and Center preserve existing formulas through Undo,
  Redo, recalculation, and save/reopen.

The Total style retains the existing single top-border approximation recorded
in the parity inventory; these tests do not claim a double-bottom border.

Evidence: the initial 40 cases produced 21 failures and 19 passes against the
unchanged actions, both on the original branch and again when ported onto the
current tree. Two additional formula-preservation cases failed on Redo. The
completed suite has 42 passing real-workbook cases.

The fixes run through `beginUndoBatch(runtime, { userAction: true })`
(`op-executor.ts`), except Goal Seek (see below). A user-action batch keeps
command groups in reverse order for Undo, preserves each group's internal
mutation order, and retains forward order for Redo. Subtotal writes its formula
and bold style together. Style-only history payloads of a user-action batch
replay through the existing cell mutation with formula interpretation suppressed
(`style-replay-undo.ts`); the mutation still reaches the journal listener, and
undo carried across Save registers the replay mutation before installing that
history. Outline records the metadata and structural journal changes in the same
history entry as its native visibility change.

User-action batches are opt-in and stay outside the AI undo cell budget, so a
large user action keeps its Undo as its separate commands did. AI plans and the
shared agent keep the default batch: the agent orders its own native inverse
groups (`recordNativeHistoryGroup` in `ai/shared-agent-host.ts`), and a second
reordering would scramble them. The four merge cases here exercise the native
facade branch; the imported-file DSL route and complete App journal/save
lifecycle require their own integration validation.

Univer allows one undo batch per workbook. A user action that starts while an
AI apply holds the batch runs unbatched, exactly as before user-action batches
existed (`User-action batches inside an open undo batch` tests Cell Styles,
Merge and font size). Goal Seek awaits a recalculation after every guess, so it
does not hold a batch at all: it collapses the history items its own writes
pushed into one step after the run, and only when they are still the
uninterrupted top of the stack (`leaves the undo batch free while it awaits
recalculation`). An AI apply can therefore start in the dock during Goal Seek.

## Chart sheets, draft input and localized numbers

Imported chart sheets remain view-only: the worksheet operation gate rejects
duplication and cell edits before the model or save journal changes. Workbook
metadata actions (rename, move, hide and delete) remain available. A refusal must
leave edits to ordinary worksheets savable and preserve the original chart parts.
The native command gate applies the same restriction to paste, formatting and
structural mutations. The shell protects actual text changes in an open cell or
formula editor immediately; merely opening an editor remains clean.

Goal Seek accepts the digits, decimal separator and sign emitted by the selected
language's number formatter, including Arabic digits and direction marks. It accepts
full-width input. Valid local thousands groups take priority over a plain decimal point,
so German `1.234` means 1234 and `1.5` still means 1.5.
Acceptance: `Goal Seek solves full-width targets`, `Goal Seek reads locally grouped integers before plain decimals`.

Acceptance criteria:

- `refuses AI chart-sheet duplication and preserves chart parts when saving worksheet edits`
- `refuses unsupported chart-sheet copies before emitting an XLSX`
- `refuses AI chart-sheet cell writes without blocking save or undo of worksheet edits`
- `refuses native chart-sheet writes and duplication before the model changes`
- `an uncommitted Sheets cell draft marks the tab unsaved and protects reload`
- `typing in the formula bar marks the tab unsaved and protects reload`,
  `merely opening an editor remains clean` (`apps/sheets/tests/editor-draft-unsaved.test.ts`)
- `Goal Seek accepts a formatted Arabic target and saves the solved cells`
- `reads back Arabic formatted numbers including negative values and grouping`

## Duplicating sheets with sheet-scoped names

Excel and openpyxl write a hidden sheet-scoped `_xlnm._FilterDatabase` for every
filtered sheet, and print areas and title rows are sheet-scoped `_xlnm.*` names
too. Like Excel's Move or Copy, Duplicate gives the copy its own copy of each such
name: `localSheetId` is the copy's tab index and references to the source sheet
point at the copy; references to other sheets stay as they are. This applies to
the names the editor never models (`_xlnm.*` built-ins and hidden names), which
every later save keeps verbatim. A visible user-defined name scoped to the source
still refuses the duplicate up front: the editor's defined-name model would not
know the copy's name, and a later defined-name save rewrites every modeled name
from that model, which would drop it.

Acceptance criteria:

- `clones the source's built-in and hidden sheet-scoped names onto the copy`
- `re-points cloned names when the source is renamed or the copy is placed first`
- `fails closed on drawings, tables, and visible sheet-scoped defined names`
- `flags only modeled sheet-scoped names as blocking a duplicate` (sidecar)
