<!-- SPDX-License-Identifier: Apache-2.0 -->

# Sheets remaining parity test inventory

Source: the exact 38 `present` / `Test = none` rows in
`docs/spec/parity/sheets.md` at `1ee1b7c2`. The table below preserves the
original row count, including repeated panel/status entries. It is an evidence
map, not an edit to the one-time audit or a claim of complete UI acceptance.

The first batch adds 42 workbook cases across **six of these 38 rows**.
Fourteen Cell Styles count as one row. Outline Group/Hide Detail at source
line 181 was already partially tested, so its added cases do not increase this
six-row count. Thirty-two original rows remain without added behavior evidence
from this branch; four AI rows are reserved for phase 9b.

The workbook harness invokes real actions and native commands, then writes and
reopens actual XLSX bytes through the existing gateway. It does not exercise
the full App journal listener, Save lifecycle, or imported-file DSL merge route.
Menus, input focus, live language, and browser-only state remain separate gates.

| Audit line | Area                   | Original feature                                                                      | Evidence or next boundary                                                            |
| ---------- | ---------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 46         | Header                 | Ribbon collapse (double-click the tab row or click the active tab; remembered)        | Not added by this branch                                                             |
| 48         | Header                 | Status message live region in the tab row                                             | Not added by this branch                                                             |
| 51         | Frame                  | "Opening workbook" overlay; the frame is inert while the workbook streams in          | Not added by this branch                                                             |
| 52         | Frame                  | Empty-CSV notice with Open and Close                                                  | Not added by this branch                                                             |
| 53         | Frame                  | Toasts                                                                                | Not added by this branch                                                             |
| 65         | Home › AI              | Check (one-click AI check prompt; disabled on an empty sheet)                         | Reserved for phase 9b                                                                |
| 66         | Home › AI              | Analyze (one-click AI analysis prompt; disabled on an empty sheet)                    | Reserved for phase 9b                                                                |
| 72         | Home › Font            | Font size box (preset list plus the current size; editable, 1–409)                    | Font size: three real size/history/file cases; input UI remains separate             |
| 75         | Home › Font            | Font colour (split button, Automatic, palette, More colours)                          | Font color: explicit/custom/Automatic action and history; picker UI remains separate |
| 78         | Home › Font            | Border colour                                                                         | Border color: selected colors/edge styles and history; picker state remains separate |
| 83         | Home › Alignment       | Merge menu: Merge & Center, Merge Across, Merge Cells, Unmerge                        | Merge actions: four modes plus formula history                                       |
| 86         | Home › Number          | Increase / Decrease decimal                                                           | Six real format/history/file cases; selected values and formulas preserved           |
| 89         | Home › Styles          | Cell Styles: 14 presets                                                               | Cell Styles: fourteen presets plus formula history (one audit row)                   |
| 111        | Insert › Illustrations | Icons dialog (search, colour, rasterised to PNG)                                      | Not added by this branch                                                             |
| 113        | Insert › Checkbox      | Checkbox at the selection                                                             | Three real validation/history/export/import-mapper cases; renderer pending           |
| 124        | Insert › Symbols       | Equation (LaTeX-style input rendered to an image)                                     | Not added by this branch                                                             |
| 155        | Formulas › Auditing    | Show Formulas (Ctrl+`)                                                                | Four real view/interceptor/sheet-scope/file cases; keyboard/UI pending               |
| 157        | Formulas › Auditing    | Watch Window panel                                                                    | Not added by this branch                                                             |
| 166        | Data › PivotTable      | Refresh pivot (shows an error when the selection is not in a pivot)                   | Not added by this branch                                                             |
| 169        | Data › Get Data        | Refresh All                                                                           | Not added by this branch                                                             |
| 174        | Data › Sort & Filter   | Load the full workbook before filtering a streamed workbook (or a "too large" notice) | Not added by this branch                                                             |
| 175        | Data › Data Tools      | Text to Columns: comma, semicolon, space, tab                                         | Text to Columns: four delimiters and invalid selection                               |
| 180        | Data › Forecast        | What-If Analysis › Goal Seek dialog                                                   | Goal Seek: seven solver/workbook cases                                               |
| 182        | Data › Outline         | Ungroup menu: ungroup rows or columns, show detail                                    | Ungroup/show detail: shared Outline cases for both axes                              |
| 183        | Data › Outline         | Subtotal dialog (group by, function, add to)                                          | Subtotal: three functions and rejected selections                                    |
| 189        | Review › Proofing      | Workbook Statistics                                                                   | Two actual multi-sheet/partial-load counting cases                                   |
| 190        | Review › Language      | Translate with AI (11 target languages)                                               | Reserved for phase 9b                                                                |
| 202        | View › Show            | Gridlines                                                                             | Native action/history/sheet-scope and saved view XML; App capture pending            |
| 203        | View › Show            | Formula Bar                                                                           | Not added by this branch                                                             |
| 214        | Chart Design › Layouts | Quick Layout 1–4                                                                      | Not added by this branch                                                             |
| 216        | Chart Design › Layouts | Disabled state with "select an editable chart"                                        | Not added by this branch                                                             |
| 241        | Panels                 | Watch Window                                                                          | Not added by this branch                                                             |
| 247        | Context menus          | Chart menu: Format Selection, Select Data, Add/Delete Data Labels, Delete Chart       | Not added by this branch                                                             |
| 260        | Formula bar            | Go To ▾ button next to the Name Box (re-inserted when Univer remounts)                | Not added by this branch                                                             |
| 262        | Status bar             | Status message                                                                        | Not added by this branch                                                             |
| 264        | Status bar             | Normal / Page Break Preview view switch (radiogroup)                                  | Not added by this branch                                                             |
| 288        | Files                  | Auto-rename an untitled workbook after the AI creates content                         | Reserved for phase 9b                                                                |
| 291        | Files                  | Close guard (save before closing a dirty workbook)                                    | Not added by this branch                                                             |

## Next workbook formatting block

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

These cases add action evidence to audit lines 72, 75, and 78. They do not
test the editable box, palette/More Colors UI, or remembered picker state.
No production extraction is needed for this block.

Formatting evidence: nine additional workbook cases pass after eight failed on
formula loss during Redo (one passed initially). The three actions now use the
existing safe history helper. Across both batches, 51 new cases add action
evidence to nine of the original 38 rows; 29 rows remain, including four AI rows
reserved for phase 9b. The focused formatting regression run passes 38 cases
across three files. UI completion is not inferred from these counts.

## Decimal and checkbox actions

The next boundary registers the actual number-format and data-validation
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

These cases add action evidence to audit lines 86 and 113. Checkbox export uses
the production validation collector and gateway; reopening validation tests the
existing import mapper using the emitted XML fields. It does not run the native
file parser, App streaming gate, checkbox pointer renderer, or full Save/Open
lifecycle. The XLSX representation remains a list validation, not an Excel form
control. The harness explicitly snapshots all validation rules; it does not
claim to test App dirty tracking.

Decimal and checkbox evidence: all nine new cases pass without production
changes. The combined workbook cases pass 60 tests across four files. These
60 cases add action evidence to 11 of the original 38 rows; 27 remain without
added evidence from this branch, including four AI rows reserved for phase 9b.

## Formula view, gridlines, and statistics

Existing shortcut and XML-writer tests do not prove the actual ribbon action
changes the workbook view. The next block uses the real cell-content interceptor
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

These tests add action evidence to lines 155, 189, and 202. Show Formulas is
currently a per-sheet display preference, not an undoable content edit. The
harness writes its actual journal flag and the model's gridline state through
the production XLSX writer. Gridline App journal capture, toolbar state, keyboard
bindings, native file parsing, and full App Save/Open remain separate gates.

View/statistics evidence: seven additional cases pass without production
changes. The branch now contains 67 new cases adding action evidence to 14 of
the original 38 rows; 24 remain, including four AI rows reserved for phase 9b.
