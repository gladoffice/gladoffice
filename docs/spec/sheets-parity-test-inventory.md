<!-- SPDX-License-Identifier: Apache-2.0 -->

# Sheets parity test inventory

Source: the 38 `present` / `Test = none` rows in `docs/spec/parity/sheets.md`
(the line numbers below are still those rows' lines). This is a coverage map,
not a to-do list: by the owner's decision (`TODO.md`, feature standard section, 2026-10-10)
these Sheets test gaps are optional. File formats and printing are features and
are tracked in `TODO.md` and `docs/HANDOVER.md`, not here.

**State (2026-10-10): 16 of the 38 rows have behaviour tests; 22 have none.**
The workbook tests (`T/` = `apps/sheets/tests/`) invoke the real ribbon action
or native command on a real Univer workbook, check Undo/Redo, and write and
reopen actual XLSX bytes through the existing gateway (`T/parity-workbook.ts`).
They do not exercise the full App journal listener, the Save lifecycle, or the
imported-file DSL merge route. Menus, input focus, live language and other
browser-only state are not covered by them.

| Audit line | Area                   | Original feature                                                                      | Covered by                                                                                          |
| ---------- | ---------------------- | ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 46         | Header                 | Ribbon collapse (double-click the tab row or click the active tab; remembered)        | None (Docs has its own collapse tests)                                                              |
| 48         | Header                 | Status message live region in the tab row                                             | None                                                                                                |
| 51         | Frame                  | "Opening workbook" overlay; the frame is inert while the workbook streams in          | None                                                                                                |
| 52         | Frame                  | Empty-CSV notice with Open and Close                                                  | None                                                                                                |
| 53         | Frame                  | Toasts                                                                                | None                                                                                                |
| 65         | Home › AI              | Check (one-click AI check prompt; disabled on an empty sheet)                         | `e2e/web/agent-dock.spec.ts` › a Sheets ribbon AI Check opens the dock and sends its trusted prompt |
| 66         | Home › AI              | Analyze (one-click AI analysis prompt; disabled on an empty sheet)                    | None (same dock preset path as Check)                                                               |
| 72         | Home › Font            | Font size box (preset list plus the current size; editable, 1–409)                    | `T/format-actions-parity.test.ts`: sizes 1, 11.5, 409 with history and file; not the input UI       |
| 75         | Home › Font            | Font colour (split button, Automatic, palette, More colours)                          | `T/format-actions-parity.test.ts`: explicit, custom, Automatic; not the picker UI                   |
| 78         | Home › Font            | Border colour                                                                         | `T/format-actions-parity.test.ts`: colours and line styles per edge; not the picker state           |
| 83         | Home › Alignment       | Merge menu: Merge & Center, Merge Across, Merge Cells, Unmerge                        | `T/ribbon-workbook-parity.test.ts`: four modes plus formula history                                 |
| 86         | Home › Number          | Increase / Decrease decimal                                                           | `T/number-checkbox-parity.test.ts`: General, percent, currency with history and file                |
| 89         | Home › Styles          | Cell Styles: 14 presets                                                               | `T/ribbon-workbook-parity.test.ts`: fourteen presets plus formula history                           |
| 111        | Insert › Illustrations | Icons dialog (search, colour, rasterised to PNG)                                      | None                                                                                                |
| 113        | Insert › Checkbox      | Checkbox at the selection                                                             | `T/number-checkbox-parity.test.ts`: rule, history, export, import mapper; not the renderer          |
| 124        | Insert › Symbols       | Equation (LaTeX-style input rendered to an image)                                     | None                                                                                                |
| 155        | Formulas › Auditing    | Show Formulas (Ctrl+`)                                                                | `T/view-statistics-parity.test.ts`: view, sheet scope, streamed formulas, file flag                 |
| 157        | Formulas › Auditing    | Watch Window panel                                                                    | None                                                                                                |
| 166        | Data › PivotTable      | Refresh pivot (shows an error when the selection is not in a pivot)                   | None                                                                                                |
| 169        | Data › Get Data        | Refresh All                                                                           | None                                                                                                |
| 174        | Data › Sort & Filter   | Load the full workbook before filtering a streamed workbook (or a "too large" notice) | None                                                                                                |
| 175        | Data › Data Tools      | Text to Columns: comma, semicolon, space, tab                                         | `T/ribbon-workbook-parity.test.ts`: four delimiters and an invalid selection                        |
| 180        | Data › Forecast        | What-If Analysis › Goal Seek dialog                                                   | `T/data-tools-parity.test.ts`: seven solver cases; not the dialog                                   |
| 182        | Data › Outline         | Ungroup menu: ungroup rows or columns, show detail                                    | `T/data-tools-parity.test.ts`: both axes with Undo/Redo and saved outline XML                       |
| 183        | Data › Outline         | Subtotal dialog (group by, function, add to)                                          | `T/data-tools-parity.test.ts`: three functions and rejected selections; not the dialog              |
| 189        | Review › Proofing      | Workbook Statistics                                                                   | `T/view-statistics-parity.test.ts`: multi-sheet and partially loaded counts                         |
| 190        | Review › Language      | Translate with AI (11 target languages)                                               | None                                                                                                |
| 202        | View › Show            | Gridlines                                                                             | `T/view-statistics-parity.test.ts`: native history, sheet scope, saved view XML                     |
| 203        | View › Show            | Formula Bar                                                                           | None                                                                                                |
| 214        | Chart Design › Layouts | Quick Layout 1–4                                                                      | `T/chart-layout-parity.test.ts` (spec: `sheets-chart-parity.md`)                                    |
| 216        | Chart Design › Layouts | Disabled state with "select an editable chart"                                        | None (the no-selection action guard is tested; the disabled widget is not)                          |
| 241        | Panels                 | Watch Window                                                                          | None                                                                                                |
| 247        | Context menus          | Chart menu: Format Selection, Select Data, Add/Delete Data Labels, Delete Chart       | None                                                                                                |
| 260        | Formula bar            | Go To ▾ button next to the Name Box (re-inserted when Univer remounts)                | None                                                                                                |
| 262        | Status bar             | Status message                                                                        | None                                                                                                |
| 264        | Status bar             | Normal / Page Break Preview view switch (radiogroup)                                  | None (`T/page-break-preview.test.ts` covers the page model, not the switch)                         |
| 288        | Files                  | Auto-rename an untitled workbook after the AI creates content                         | None                                                                                                |
| 291        | Files                  | Close guard (save before closing a dirty workbook)                                    | None                                                                                                |

The undo and formula-history fixes these tests forced are described in
`docs/spec/sheets-priority-parity.md` (Goal Seek, Subtotal, Outline, Cell
Styles, Merge, font size, font colour, borders). The acceptance criteria of
each block follow.

## Font size, font colour and border colour

Existing `number-format.test.ts` and `excel-format-shortcuts.test.ts` cover
format labels, previews, and key routing. `selection-format.test.ts` covers
echoed state. They do not prove the selected range changes, formula preservation,
Undo/Redo, or file output for the font-size, font-color, and border-color actions.

Acceptance criteria:

- Font size applies valid point sizes, including 1 and 409, only to the selected
  range and persists the actual font size through XLSX save/reopen.
- Explicit and Automatic font colors persist the selected cells and leave
  neighboring formatting unchanged.
- Border commands use the chosen color and line style on the correct edges
  and persist those edges through XLSX save/reopen.
- Font size, font color, and border color preserve existing formulas through
  one-step Undo, Redo, recalculation, and saved output.

These cases cover audit lines 72, 75, and 78. They do not
test the editable box, palette/More Colors UI, or remembered picker state.
No production extraction is needed for this block.

Evidence: eight of the nine cases failed on Redo (formula loss) before the
actions moved into a user-action undo batch; all nine pass now.

## Decimal and checkbox actions

The harness registers the actual number-format and data-validation
plugins in the existing workbook harness. It invokes the existing ribbon
actions, inspects native state/history, and writes real XLSX bytes. No App or
component extraction is needed.

Acceptance criteria:

- Increase and decrease decimal adjust General, percentage, and currency
  formats only in the selection, preserving numeric values and formulas.
- Decimal changes survive one-step Undo, Redo, and XLSX style serialization.
- Insert Checkbox applies a checkbox rule to the selected range without
  changing its values or neighboring validation.
- Insert Checkbox undoes and redoes the complete rule change in one step.
- Checkbox export writes the existing two-value XLSX list representation, and
  the existing import mapper restores a checkbox rule in a real workbook.
- Replacing existing validation with checkboxes restores the original rule
  on Undo and preserves neighboring rules in the saved file.

These cases cover audit lines 86 and 113. Checkbox export uses
the production validation collector and gateway; reopening validation tests the
existing import mapper using the emitted XML fields. It does not run the native
file parser, App streaming gate, checkbox pointer renderer, or full Save/Open
lifecycle. The XLSX representation remains a list validation, not an Excel form
control. The harness explicitly snapshots all validation rules; it does not
claim to test App dirty tracking.

Evidence: all nine cases pass without production changes.

## Formula view, gridlines, and statistics

Existing shortcut and XML-writer tests do not prove the actual ribbon action
changes the workbook view. These cases use the real cell-content interceptor
and native gridline command; statistics are calculated from a real multi-sheet
model, not a mocked callback invocation.

Acceptance criteria:

- Show Formulas renders formula text instead of formatted values without
  mutating the formula or calculated value, and saves the sheet view flag.
- Show Formulas stays scoped to the active sheet and restores value rendering
  when toggled off without consuming content Undo history.
- Show Formulas displays indexed streamed formulas but does not resurrect an
  index entry after an overwrite or structural edit makes it obsolete.
- Gridlines toggle only the active sheet, undo and redo through the native
  history, and persist the corresponding sheet view flag.
- Workbook Statistics counts populated cells and formulas across sheets without
  counting empty or formatting-only cells, changing content, or adding history.
- Workbook Statistics marks partially loaded results and removes that note
  after the workbook is fully loaded.

These tests cover lines 155, 189, and 202. Show Formulas is
currently a per-sheet display preference, not an undoable content edit. The
harness writes its actual journal flag and the model's gridline state through
the production XLSX writer. Gridline App journal capture, toolbar state, keyboard
bindings, native file parsing, and full App Save/Open remain separate gates.

Evidence: all seven cases pass without production changes.
