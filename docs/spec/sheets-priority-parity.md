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
and file encoding, not the App journal listener, native sidecar, chrome wiring,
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
- Text to Columns rejects a multi-column selection without changing cells.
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

The Total style retains the existing single top-border approximation recorded
in the parity inventory; these tests do not claim a double-bottom border.
