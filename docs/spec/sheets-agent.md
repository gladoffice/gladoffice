<!-- SPDX-License-Identifier: Apache-2.0 -->

# Shared Sheets agent

The Sheets editor exposes the shared [`AgentSurface`](agent-rpc.md) on
`EditorHandle.agent` when the shell supplies an agent session ID. It is built with
`createAgentSurface` (`apps/sheets/src/renderer/ai/shared-agent.ts`) over the
existing workbook tools (`tools.ts`), the DSL validation and plan builder
(`proposeOperations`), the live readers (`workbook-readers.ts`,
`workbook-search.ts`, `formula-audit.ts`, `aggregate-range.ts`) and the Univer
operation executor (`applyChangePlan`). Provider configuration stays in `ai-web`.
Opening, inspection and launch requests never call a provider.

The workbook operation catalogue uses camelCase names such as `setCell` and `insertRows`.
The CLI, MCP and in-app agent accept the former snake_case names through the shared op
aliases. CLI and MCP answers report the canonical names in `detail.aliased`. The shared
Sheets catalogue in `@gladoffice/sheets-core/op-catalog` defines the mapping to the
engine's snake_case workbook DSL. Apply translates op names when calling that DSL.

The mount binding stays small: it creates the controller on the first agent
inspection or explicit launch. Opening a workbook alone does not import the tools,
readers or DSL planner. Ribbon edits load the shared operation executor when needed;
undo batching and structural formula-deletion checks remain available at startup.
A failed module load reports its error and a later request can retry. Closing the
editor while loading disposes the eventual controller without launching the dock.
Until the first workbook is open, requests wait for it: the grid holds a placeholder
([agent-editors.md](agent-editors.md), A document still opening).

## Prompt

The dock's system prompt is the workbook guidance in `ai/prompts/base.md` (also the
dev hook's skill prompt) plus the editor's limits (never save or export; only
`create_document` makes a new unsaved CSV or chart video). It tells the model to read before
writing, to answer questions in text, to compute counts and totals with
`aggregate_range` (with `where` for a conditional total) instead of copying rows,
never to write scratch, probe or helper cells into the user's workbook, to stay on
the active sheet or the requested scope, to ask or propose a plan when a request is
vague, to read a topic's guide for its DSL field names, to cite places as
`sheetnav://` links, and not to prepare a destructive change (freezing formulas to
values, clearing or moving data for it) before the user has allowed it: the destructive
operation goes first, or in the same batch as its preparation.

## Large ranges

`aggregate_range {range, sheetId?, topValues?, where?}` with `where {column, equals}`
counts only the rows whose cell in that column equals the value (text compared
case-insensitively, as SUMIF does); the range is then one column. It reads the file
in batches, yields to the page between batches, and stops with an error after 20
seconds rather than freezing the tab.

A bulk write over a streamed workbook (a formula filled down 50,000 rows) loads the
target in windows; each window gets the session's edits and recalculated values laid
over the file's cells again. Those overlays go into the grid as one write per step (one
sparse set-range-values for the window), never one per cell: Univer rebuilds the whole
workbook's formula map on every write, so a cell-by-cell overlay of a 50,000-row window
froze the tab for over ten minutes and failed the step; one write per window keeps the
whole fill at about 20 seconds with the page responsive
(`installs a window of journaled cells in one write, not one per cell`).
A reloaded window (scrolling back, or after inserting or deleting rows or columns)
lays a session style over a file formula as a style-only write that Univer's formula
controllers skip: the formula and its cached value stay (tests: "a reloaded window
keeps a styled file formula"). A plain style write used to drop the formula, and the
cell went blank. The style-only write names a text value's type, so a cached text result
such as `"007"` stays text (tests: "in Manual calculation a reloaded styled formula keeps
its text result"). In Manual calculation a formula keeps its last result until the user
recalculates, as in Excel, when a row or column insert, removal or move rewrites its
references (`=SUM(A3)` becomes `=SUM(A4)`), on its own sheet or another: Univer clears the
result of every rewritten formula for the engine to recalculate, and the Manual veto
(`calc-options.ts`) drops that clear under a structural command (Univer's
`sheet.command.insert-…`, `remove-…`, `delete-…` and `move-…`: rows, columns, cells, a cut
and paste, sheets), never under a typed formula. The reload after the edit then keeps the result the grid showed for each session
formula it installs again; the file's cached result is never used for it, since a session
edit of a precedent makes it stale. A window that scrolled out of memory has no grid result left, so such a formula
comes back blank until recalculation (tests: "in Manual calculation a reloaded session
formula keeps the grid's last result").

## Edits and undo

- A run captures the selection and active sheet when the dock inspects.
- Each editing tool call builds one change plan and applies it with
  `applyChangePlan`, which validates the whole plan before anything changes and
  applies it inside one Univer undo batch, whose undo runs newer commands first (as
  for ribbon actions) so a value and a format written to the same cell both revert. Invalid DSL leaves the workbook, the edit
  journal and the history unchanged. Formulas recalculate as for a manual edit, in
  fully loaded and streaming (lazy) workbooks alike.
- An operation that rewrites cells from what they hold (`find_replace`, `sort_range`,
  `remove_duplicates`, `text_to_columns`) is refused over cells that an earlier operation of the
  batch writes, when either of the two works cell by cell (up to 2,000 cells): it was planned from
  the old cells, so one of the two changes would be lost. The refusal asks for a second batch
  (decision 2026-12-31; `refuses to rewrite cells that an earlier … of the batch changes`).
- Stop is checked between the operations of a plan, and between the parts of one that waits: the
  plan is rolled back.
- What the person does while a plan waits (rows that stream in, results, Goal Seek's
  recalculations) stops it there, a header or a page setup as much as a cell
  ([agent-rpc.md](agent-rpc.md), Places). Nothing is rolled back then: the part of the plan that
  landed stays, the tool says so, and Undo run is not offered for it. The assistant's change goes
  only to its own entry of the history, and each edit of the person's to one of its own (decision
  2026-12-25): the first Ctrl/Cmd+Z takes back the person's, the next the part of the plan.
- Goal Seek stopped by the person leaves no guess behind: the changing cell gets its number back
  while it still holds the last guess. When the person typed in that very cell, theirs stays.
- An operation of a plan changes the workbook before its first wait, or in parts of its own after
  one: `every operation changes the workbook and tells of it before its first wait`.
- A plan that fails part-way (an operation the grid refuses after others landed) is
  rolled back with the batch's own undo item. The tool reports the unchanged workbook
  and Redo cannot restore the refused edits. Only when the batch was too large for the undo history does the result
  say that the part before the failure stayed: such a plan has no entry of its own, so neither the
  rollback nor Undo run takes anything back, the person's last edit least of all (`a plan that
grows too large for the history in a later part`). The rollback also drops what the plan
  registered for the save: a table it added frees its name and range again, as Ctrl/Cmd+Z
  on an added table does.
- `mergeCells` keeps the first value of the range and clears the others, as the ribbon does. Its
  result names the range and how many other filled cells were cleared, and nothing when no value is
  lost. Acceptance (`apps/sheets/tests/merge-notice.test.ts`): `the assistant's merge_cells reports
the cleared cells in its result, not in a toast`.
- A table and the sheet's auto-filter never overlap: a table keeps its own filter, and
  the save refuses a table over the sheet auto-filter. `addTable` (and Home › Format as
  Table) over the auto-filter is refused with the workbook unchanged, and so is `setFilter` over
  a range that reaches beyond a table; in a table it means the table's filter. Such a batch used to
  leave the workbook unsaveable (recovery and Save As failed). Which filter an op means:
  editors/spreadsheet-screen.md, The filters of a sheet and its tables.
- **Names of new tables and PivotTables.** Without a name a table is Table1, Table2, … and a
  PivotTable Pivot1, Pivot2, … (PivotTable1, … in `sheet apply`): the first that is free
  (`@gladoffice/sheets-core/free-name`). Taken are the names of the file and of the session, in any
  case; a table and a defined name never share one, PivotTables have a list of their own. A name that
  is given and taken is refused at once, for a defined name too, also from Name Manager. Until
  2026-12-24 only the session's names counted, so a table made in a file with a Table1 left the
  workbook unsaveable. A sheet copy names copies of session tables at once (`Sales_2`, `Sales_3`, …)
  and the save names copies of file tables from the names still free. Undoing the copy frees its table
  names. Acceptance (`apps/sheets/tests/workbook-names.test.ts`): `Undo of a sheet copy frees its table names`, `a table made in a
file that has a Table1 gets the next free name, and the file saves`, the same for a PivotTable,
  `a name of the user that is taken is refused where it is given`; `sheet apply`
  (`packages/cli/tests/xlsx-gateway-ops.test.ts`): `a table gets a name that no table and no defined
name has, in any case`.
- Deleting rows or columns is never refused for a formula: one that reads only deleted cells
  becomes `#REF!`, as in Excel, in the grid and in the saved file (decision 2026-12-24).
- `formatRange` alignment maps to the grid's own values (`right` is the facade's
  `normal`); a null alignment clears it.
- `formatRange` and `setHyperlink` change only the style, as the ribbon does: a formula
  cell keeps its formula in the grid and in the saved file (test: "assistant format ops
  keep formulas", "set_hyperlink keeps the formula"). They used to rewrite each cell with
  its value.
- On a sheet a PivotTable reads its data from, whole rows and columns go in and out and the source goes
  with them (editors/spreadsheet-screen.md, A new PivotTable). Inserting or deleting cells, a subtotal,
  deleting the header row or all rows of data, and an op that deletes a column the PivotTable uses are
  refused before they apply (AI ops and the grid's own commands alike, from the pivot definitions
  loaded at open; the grid asks before a used column goes). The save's own refusal, as a backstop, is
  shown translated.
- `read_range` over cells past the sheet's data extent answers with the part inside
  the extent and says the rest is empty; a range wholly outside the extent, or an
  empty sheet, answers that every cell is empty. Neither is an error.
- A number stored as text reads with a leading `'` (`'210`) in `read_range`,
  `read_cells`, `find_cells` and plan summaries, where a real number reads `210`: a
  SUMIF or SUM skips such a cell, and the plain grid hid it (a real-model evaluation,
  2026-11-13, totalled Meals as 142 instead of 352). The `read_range` and `read_cells`
  descriptions say what the `'` means and that it is not part of the text. Only a value
  cell whose model value is text that parses as a number is marked (digits with an
  optional sign, thousands commas, decimals, exponent or `%`); a formula's result is not
  (`read_range marks a number stored as text with a leading apostrophe`).
- `read_sheet_features` reports the current view, print settings and manual breaks with edits applied
  (`the assistant reads the current page setup and breaks`, `06-views-freeze-split opens with its saved features on No grid, zoom 150`).
- `read_sheet_features` also lists the sheet's Excel tables (name, range and column
  names as saved), including tables without a header row (`17-tables opens with its saved features on Staff`).
  It uses workbook names so the
  table ops (`addTableRow`, `deleteTable`, …) can name a table the run did not create
  (`read_sheet_features reports the live table name range and columns`).
- Undo: Univer's history has no public way to merge entries, so each tool call is
  one undo step and a run is that run's steps. "Undo run" replays the editor's
  native undo for them while they are still the newest entries of the workbook's
  history; after a manual edit it answers `not-latest` and the user undoes with
  Ctrl/Cmd+Z in order. Replacing the source (opening another file in the tab)
  makes earlier runs `gone`, and so does an edit of the run that was too large for the history: it
  would stay while the smaller ones go (`a run with a plan too large for the undo history is not said
to be undone, and its other plan stays too`). What an op changes beside the grid (page settings, protection,
  theme, tables, PivotTables) is in the step as it is for the ribbon
  (editors/spreadsheet.md, One undo step); no op restores it by itself.
- The dock asks "Allow this action?" for a large deletion or overwrite only when the
  batch passes the same checks `propose_operations` applies (the DSL, the pivot-source
  and other gates); a batch that would be refused is
  refused without asking.
- An edit is not a save: the adapter never calls save, Save As, download or export.
  The shell's recovery capture keeps its existing policy.

## Render

`render {range?, print?, scale?}` returns the visible grid as the user sees it
(Univer's canvas with the floating charts and pictures over it; in WebKit, which
taints that canvas, the visible cells laid out as printed), or, with `range` (A1
on the active sheet) or `print`, the active sheet laid out as it prints through the
Print/Export PDF layout in a frame of its own (`preparePictureFrame`: a print the
user started keeps the shared print frame), its first four pages, pictured from the frame's
markup and stylesheets as Export PDF's pages are (`pagePictures`, `@gladoffice/pdf-text/page-svg`;
`printed render pictures come from the print frame's markup, as Export PDF's do`; in the
browser, `e2e/web/agent-render.spec.ts`: `render shows the AI a range laid out as printed`,
with a cell's fill and a picture in the range, and `render shows the AI the first four pages
of a longer range`). A tab in the
background (the workspace hides its frame, so Univer's canvas is 0×0) cannot show its grid:
there `render` without `range` or `print` lays the active sheet out as printed, and says so
(owner decision #29, 2026-11-14: an AI that made a Sheets tab in the background was refused
with "The grid is not on screen" and could not look at its own result;
`a background tab renders its active sheet as printed instead of refusing`,
`apps/sheets/tests/ai-render-background.test.ts`). A grid on screen whose canvas Univer has
not sized yet (1×1, a frame or more after a new sheet shows) is rendered once Univer sizes it,
waiting at most 5 seconds, then as printed: a render right after a new sheet opened gave the AI
a 1×1 picture on a busy machine (web.yml burn-in, 2026-12-20; `a grid Univer has not sized yet
is rendered once Univer sizes it`, `a render where the browser draws no frames does not wait
for one`, `apps/sheets/tests/ai-render-grid-size.test.ts`). In a hidden window
(minimised or covered), which paints no frames, such a canvas is not waited for: the sheet is
laid out as printed, or, while the workbook still loads, the call answers "busy" at once
(2026-12-22; `a hidden window, which paints no frames, renders the sheet as printed at once`,
`apps/sheets/tests/ai-render-background.test.ts`). See
[agent-editors.md](agent-editors.md#render).

## Editor operations

`propose_operations` takes the workbook DSL (`packages/xlsx-gateway/src/glad/workbook-dsl.ts`),
the one op catalog shared by the dock, the harness and the CLI (`gladoffice sheet apply`). An op
added for the editor runs the editor's own command or store function, records what the save
needs in the edit journal, and is one step of the run's undo. Ops the CLI cannot apply headless
are listed in `REFUSED_DSL_OPS` (or `refusedOpVariant` for a variant of a supported op) and
answer "not available headless … use the GladOffice app".

- In the editor, CLI and MCP, `moveRange` uses the save's `move-range` step, like Cut and Paste in Excel.
  The destination can overlap the source or be on another sheet. Formulas keep reading the same
  cells. References across sheets, names, conditional formats, validations, charts and tables
  follow as on save. CLI and MCP moves carry hyperlinks and notes, replacing those at the
  destination. Discussions move within a sheet. Moving one across sheets or using `setNote`
  on it is refused before writing. The move carries whole source merges, removes merges it overwrites and
  refuses to split a merge at either edge. Later ops see the moved cells. Acceptance (`packages/cli/tests/xlsx-moved-cells.test.ts`):
  `moveRange carries overlapping cells and their references through the batch`,
  `moveRange keeps references across sheets`, `moveRange carries internal and web links across sheets`,
  `moveRange replaces notes within and across sheets`, `setNote refuses a discussion without writing`.
  The editor runs the grid's own move (`op-executor/range-move.ts`) in the batch's single undo step.
  It writes single cells and formats after all moves of a batch, so it refuses a move after a write
  or format of its source or target, or after a formula that reads the moved cells, and says to put
  the move first. It also refuses what the grid's move cannot do: a source sheet with a PivotTable,
  a target over one, part of an array formula, a table laid over another, a workbook that is not
  loaded whole. A refusal at any op takes the whole batch back. Acceptance
  (`apps/sheets/tests/undo-delete-save.test.ts`): `assistant moves overlapping cells before replacing text and saves their references`,
  `assistant carries a merge and references across sheets`, `assistant moves a merge by one column`,
  `assistant rolls back a move before a split merge`, `assistant is refused a move of %s`.
  The editor, CLI and MCP refuse a cross-sheet move containing a whole table or touching its header
  or totals, naming the table and suggesting `copyRange`. Body cells alone can move. This includes
  tables added or shifted earlier in the batch (`A batch cannot move a table after inserting a row`,
  `A batch cannot move the header of a table it just added`). A table deleted earlier in the
  batch no longer counts (`A batch can move the cells of a table it deleted`).
- **Paste Special** is `copyRange` with `paste` (`all` by default, `values`, `formulas`,
  `formats`) and `transpose`. In CLI and MCP, Paste All replaces the destination link with the
  source link or clears it when absent (`copyRange Paste All replaces and clears links`). An error
  typed as a value stays one where it lands, and a text that reads like it a text (`an error typed
as a value stays an error where it is copied, moved or filled to, a text stays a text`). Values paste computed results, formulas paste formulas and
  constants, both keep the target's formats; formats reset the target's formats and lay the
  source's, keeping its contents: a formula stays, in the grid and in the saved file, and
  the selection and merges are left alone. Paste All also replaces the whole cell format,
  including the number format, clearing it for an unformatted source cell
  (`Paste All replaces and clears cell formats`). Paste All replaces validation and
  conditional formats. The assistant and CLI replace only coverage inside the target.
  A transposed copy gives a rule with relative references its own pasted ranges and turns
  its formulas like cell formulas about the rule's origin, even for identical coverage
  (`transpose turns validation and conditional formulas`). Otherwise a same-sheet copy
  keeps the rule together, rebasing formulas when its origin changes and leaving identical
  coverage untouched.
  They create shifted rules on another sheet. Grid copies use Univer's clipboard hooks,
  including repeated and filtered pastes. Grid copies shift conditional formulas and
  validation bounds from the rule's origin. Cuts keep references to cells left in place
  (`%s on %s pastes validation bounds from inside a rule`). In the grid, Formats takes only conditional
  formats of the two, Values and Formulas neither. Cuts across sheets show the saved rules
  immediately, omitting plain formats that would need a new sheet reference. The rules
  share the cells’ undo step. Formats alone is refused headless.
  Acceptance (`table-paste.test.ts`): `%s keeps one scale and trims the other rule`,
  `%s carries cell rules through Undo, Redo and reopen`,
  `a cut after a copy saves each part once and drops a format reading the old sheet`.
  Acceptance: `copy keeps one scale and trims the other rule`, `Paste All replaces rules and shifts relative bounds`,
  `a cut across sheets splits rules and carries their references back`. The app's own Paste
  Special › Format (ribbon, context menu, paste options) keeps formulas the same way: every
  formats paste writes the styles as a local-only style mutation that Univer's formula
  controllers skip. Its undo is the same mutation from one snapshot per cell: the cell
  styles, then the text runs' formatting put back beside the mutation, never a value, a
  formula or the rich text itself (`style-replay-undo.ts`). The mutation still marks its
  cells dirty, so a formula that reads a number format (`=ISDATE(A1)`) recalculates after
  the paste and its undo. The paste options popup's
  Format first rolls the ordinary paste back with Univer's whole-cell undo, as Undo would;
  an agent's formats paste closes the popup, as Univer's own commands do, so that Format
  never rolls back the agent's step.
  As with every style change, Univer re-reads a cached text result's type (`="00123"`
  shows 123 until recalculated). Transpose swaps the target's dimensions. A fully relative reference
  swaps its row and column distances from the formula cell, including both corners of a
  fully relative range. References and ranges with any absolute part shift as in a plain
  copy, following LibreOffice. Microsoft documents no different rule for mixed references.
  A reference outside the grid becomes `#REF!`. Acceptance: `transpose swaps relative offsets and keeps anchored ranges on their axes`. If a shifted formula would freeze the grid, Sheets refuses the copy and
  tells the assistant why. A filtered copy cannot transpose or paste formats. Headless, `formats`
  is refused and `values` over formula cells is rejected (the CLI holds no formula results).
- **removeDuplicates** `{sheetId, range, hasHeader?, columns?}` runs the ribbon's Remove
  Duplicates core (`remove-duplicates.ts`): first occurrence kept, text compared
  case-insensitively, kept rows move up as raw values (dates stay numbers), formats stay, the
  rows left over clear. Like the ribbon it needs the fully loaded workbook. Headless the same
  algorithm (`dedupeRows`) runs on the CLI's snapshot.
- **Formula values headless.** An op that reads the value of a formula cell
  (`removeDuplicates`, `copyRange` with `filterColumn`, `subtotal`'s `groupBy`,
  `setFilterCriteria`) takes the local engine's result, the batch's edits applied
  (`withFormulaValues`); the file's stored results are not read. The op is refused, the cells
  named, where the engine gives an error, where the formula holds what the engine cannot
  compute, as `sheet check` finds it (`countedResults`: `=IFERROR(AGGREGATE(…),0)` is 0 there, and `=C2*2` over it 0 too),
  or where the batch has moved rows, columns or sheets; it never reads an empty value. A filter
  takes an error as a value like any other. `sortRange` keys, pivots, charts and
  `convertToValues` leave out the same formulas (`computedValues`). Acceptance (`packages/cli/tests/xlsx-op-values.test.ts`):
  `an error and a text with its letters, copied in the batch, are what a formula reads`,
  `removeDuplicates compares and moves the results of formulas`, `a formula's value counts the
batch's earlier edits`, `a filtered copy, a subtotal and a filter read the results of
formulas`, `an op that cannot have a value of a formula is refused and writes nothing`, `an op that
decides by a formula the engine cannot compute is refused and names the cells`, `an op that decides
by a formula that reads one the engine cannot compute is refused and names the cells`, `a filter
takes the error of a formula as a value like any other`.
- **Formulas of the file headless.** Every op reads a cell of a shared formula with its own
  formula (`readWorkbook` writes the group out), as Excel and the grid show it. The cells of an array
  formula or a data table have no formula of their own: `sortRange`, `moveRange`, `copyRange`,
  `fillRange` (its source) and `removeDuplicates` over them are refused, the first cell named. The
  first cell alone of a spilling formula (`SORT`, `FILTER`…) can be copied, as its copy spills
  again, and `copyRange` with `paste: "values"` or a filter copies results. `sortRange` takes one in
  a single cell along. Acceptance (`packages/cli/tests/xlsx-moved-cells.test.ts`):
  `sortRange takes an array formula in one cell along as one`,
  `sortRange takes each cell of a shared formula with its row`,
  `… reads the formula of a shared cell`,
  `convertToValues finds the cells of a shared formula, findReplace leaves them`,
  `rows, columns, names and copies of sheets keep a shared formula`,
  `… is refused over the results of an array formula or a data table`,
  `an array formula in one cell cannot be copied as an ordinary one, a spilling one can`.
- **mergeCells** headless does what the grid's merge does: the merged cell takes the first value
  of the range and the other cells are cleared, as values left under a merge are out of sight
  and still count in sums. The answer warns with the cleared cells (`mergeCells keeps the first
value, clears the others and names them`, `mergeCells clears a filled block of 3,000 cells in
one step`).
- **textToColumns** `{sheetId, range (one column), delimiter, custom?, treatConsecutiveAsOne?}`
  runs the ribbon's corrected split command (`text-to-columns.ts`) addressed to the op's sheet;
  fields overwrite the cells to the right and are read by the Region, as if typed.
  **insertCells** / **deleteCells**
  `{sheetId, range, shift}` run Univer's range-shift commands as Home › Insert/Delete Cells
  does (the op's sheet becomes active first; they journal as a move-range, like a drag-move). All three carry the
  App's command gates (the full load with live formulas; range shifts refuse pivot sheets), and
  the range shifts are structural (own batch). Headless, textToColumns runs (see Headless
  editor ops below); the range shifts are refused.
- **groupRows** / **groupCols** `{sheetId, row|column, count, action?}` run the ribbon's
  Data › Outline core (`applyOutline`): group/ungroup shift outline levels (0-7), hide/show
  detail hide the span and mark the summary row/column collapsed. The outline is recorded as
  journal outline ops with one undo step. **subtotal**
  `{sheetId, range, groupBy, columns, function}` runs the Subtotal dialog's core (`insertSubtotals`, now with several value
  columns); it inserts rows, so it is structural and carries the full-load and pivot-sheet
  gates. Headless all three run (see Headless editor ops below).
- **protectSheet** `{sheetId, protected, allow?}`. `allow` names what stays permitted on the
  protected sheet, by the 15 permissions of Excel's Protect Sheet dialog
  (`SHEET_PROTECTION_PERMISSIONS`). What it leaves out is as that dialog starts: cells can be
  selected, the rest is locked. Without `allow` a sheet keeps the permissions it has, in the
  file or from an earlier op. `allow` with `protected: false` is refused.
  No op takes a password (agent-editors.md, Not offered; `refuses a sheet password instead of
dropping it`). A password beside protection that is off guards nothing: it goes when the protection is
  switched on (`drops a password beside protection that is off when it is switched on`). On a sheet the
  file protects with a password, an op neither removes the
  protection nor changes its permissions, which would drop the password: the refusal names a
  program that takes the password. Such a sheet's cells are not unlocked (`formatRange` with
  `locked: false`) and its edit ranges not set by an op either, as Excel refuses both: `nothing opens
cells of a sheet protected with a password, and other formats go through`.
  Tests: `protectSheet writes what stays permitted, and a later op without allow keeps it`,
  `protectSheet leaves a sheet with a password as it is` (CLI), `a sheet with a password keeps its
protection and permissions`, `a save writes the permissions of protectSheet beside those the dialog
starts with` (app).
- **protectWorkbook** `{protected}` and **setAllowEditRanges** `{sheetId, ranges}` run the
  Review › Protection cores (`protection-actions.ts`) the ribbon and the Allow Edit Ranges
  dialog use: the structure lock and the sheet's range list are save payloads in the journal;
  password-bearing elements are refused. Headless `protectWorkbook` writes `workbookProtection`
  through the gateway; `setAllowEditRanges` is refused (the CLI does not read the ranges).
- **applyCellStyle** `{sheetId, range, style}` applies a Home › Cell Styles gallery style.
  The presets moved to the gateway domain (`cell-styles.ts`) so the ribbon, the dock and the CLI
  share them; the op expands to the preset's `formatRange` patches, the ribbon's path.
- **setTheme** `{theme?, colors?, fonts?}` runs Page Layout › Themes (`applyWorkbookTheme`,
  shared with the ribbon): the schemes are journaled for the save's theme rewrite and
  theme-provenance styles re-resolve at once. Ids are the editor's presets, checked when the
  batch is proposed. Headless it is refused.
- **setTabColor** `{sheetId, color}` (null removes) runs Univer's tab color command and records
  the color in the sheet's page-setup journal state; the gateway writes it as
  `<sheetPr><tabColor>` (the app had no tab color save before), and the CLI writes it the same
  way.
- **editPivot** `{sheetId, cell, rowFields, columnField?, values, groupings?, filters?}` runs the
  Edit PivotTable dialog's path: the pivot whose output holds `cell` is checked as the dialog
  checks it (`pivotEditTarget`, no report filters, calculated fields, groupings or filters yet)
  and relaid out over its own source in place (`applyAiPivotAdd` with the relayout), the
  layout rules shared with `addPivot`. Headless it is refused.
- **goalSeek** `{sheetId, setCell, toValue, byCell}` runs the Goal Seek dialog's solver
  (`solveGoalSeek`, now addressable to a sheet); its guesses are journaled writes inside the
  run's batch, so the run's undo reverts them; without a solution the op fails and `byCell` keeps
  its value. **setCalculationMode** `{mode}` and **calculate** `{sheetId?}` run Formulas ›
  Calculation Options and Calculate Now / Sheet (`calc-options.ts`); the mode is session state
  (never saved), and its change now notifies the ribbon's echo. Headless all three are refused.
- **autofitColWidth** `{sheetId, column, count?}` and **autofitRowHeight**
  `{sheetId, row, count?}` (2026-12-01, AI gaps item 10) run Home › Format › AutoFit Column
  Width and AutoFit Row Height on whole columns or rows, as the ribbon does
  (`fullColumnSpans`, `fullRowSpans`): Univer's `sheet.command.set-col-auto-width` measures
  the text the grid lays out, and `sheet.command.set-row-is-auto-height` turns the rows back
  to automatic height. The model cannot measure text, so these are the way to size to the
  content; `setColWidth` and `setRowHeight` stay for fixed sizes. They are layout ops (they
  may share a batch with content ops; ops apply in order, so text written earlier in the
  batch is measured). The
  op's sheet becomes active first (the measuring command reads the shown sheet's layout); the
  command's mutations are the ribbon's, so the save writes the sizes and the run's undo
  reverts them. Like the ribbon, a workbook that is still streaming measures the rows it has
  loaded. Headless both are refused: only the editor lays out text.
- **sortRange** takes `thenBy` (2026-12-01, AI gaps item 10): up to 63 more keys
  `[{column, order}]`, as the Sort dialog's "Then by" levels (Excel's 64 levels in all). Rows
  that tie on `byColumn` are ordered by the first `thenBy` key, and so on; each key keeps the
  one-key rules (blanks last in both directions, numbers before text before booleans, a
  stable sort). Every key must lie inside `range` and name a different column. The same
  comparator (`computeSortedRowOrder`) serves the per-cell preview path, the range-level
  executor and the CLI's sort, so all three order rows alike.
  In the CLI and MCP, filtered-out rows stay in place. Manually hidden rows take part
  (`sortRange skips filtered rows and sorts manually hidden rows`).
  The CLI and MCP refuse to move a row through merged cells in the sort range. A merged
  header excluded from the sort stays in place
  (`sortRange refuses to hide data under a merge but allows a merged header`).
  In the CLI and MCP each cell goes whole, as in the grid's own Sort (the save's `sort-rows`): its
  format, its note and its link go with it, those of the file and those the batch gave before the
  sort. Validations, conditional formats and sparklines stay where they are, and so does a link over
  several cells. The links and notes of cells moved or copied earlier in the batch go along too. A
  `moveRange` or a `copyRange` of everything is refused with the way out (a later batch) when its
  source or its target has a validation or conditional format given earlier in the batch, unless the
  rule covers both, as the save would leave the rule where it is. A rule given earlier, its thresholds
  too, reads the cells where a `moveRange` puts them;
  a validation cut at its first cell keeps each cell's own check. The assistant's `sort_range` in
  the editor still moves values only. Acceptance
  (`packages/cli/tests/xlsx-moved-cells.test.ts`):
  `sortRange takes the formats of the cells along, also those the batch gave before it`,
  `sortRange takes notes and links along, and leaves rules where they are`,
  `sortRange and … go in one batch`,
  `the link of a copied cell goes along when the copy is sorted`,
  `a copy clears the link of the cell it covers, also when a later sort moves that cell`,
  `a moved link and note go along when the cells are sorted after it`,
  `a move within a sheet before a sort leaves the notes and links of other cells alone`,
  `a note and a link moved to another sheet stay when their old column is deleted after it`,
  `cells are not pasted under a validation given to them earlier in the batch`,
  `the thresholds of a rule of the batch follow the cell they read`,
  `cells with a validation or format of the same batch are not moved without it`,
  `a validation of the batch cut at its first cell still checks each cell by its own`,
  `sortRange orders a sheet the same batch made and filled`.
- **addImage** (`placement: "inCell"` makes the picture the content of `anchorCell`; spreadsheet.md,
  Drawings in cells) in the dock inserts a picture the user attached to the Send:
  `path: "attachment:<index>"` (0-based, as for `merge_attached_workbooks`). The bytes come
  only from the shell host's `readAttachment` (PNG, JPEG or GIF, at most 20 MB, measured before
  the plan applies, `ai/attachment-images.ts`); the insert is the picture insert's journal path
  and frame size. Local paths and URLs are refused. Headless, `path` stays a local file or an
  https URL. In all of them `path` can also name a picture the workbook has: `visual:<id>`, or
  `cell:<address>` on the op's sheet, both as the workbook was before the batch's first op. The op
  puts in a copy, so a move is `addImage` with `deleteVisual` or `clearCell` in one batch. As with
  Place in Cell, the copy is the whole picture, without crop, rotation or alternative text, and a
  picture that is not PNG, JPEG or GIF is refused where it cannot be converted. Reading a sheet lists
  the cells with pictures (`features.cellPictures`; "Pictures in cells" in read_sheet_features).
  Acceptance: `addImage takes a picture of the workbook into a cell and out of one` (Sheets and CLI).

### Headless editor ops

Ships in Alpha (owner decision, 2026-11-19); no feature switch, it widens an existing op set.
`gladoffice sheet apply` runs these editor ops, which it used to refuse, with the editor's
own rules. The grid-free parts live in `@gladoffice/sheets-core/outline-subtotal`, which the
editor's Data tools (`data-tools-actions.ts`) use too.

- **textToColumns** expands into one `setRange` per cell of the column that holds the
  delimiter, read from the workbook as the batch has left it: the fields overwrite the cells to
  the right, numeric fields are numbers (an integer past 15 digits stays text, whole), empty
  fields clear their cell, and a cell without the delimiter or with a formula is left alone (`splitFields`, the editor split's rules).
- **subtotal** expands into `insertRows` for every total row (top to bottom, at their final
  places), then each total row's label (`<value> Total`, `Grand Total`), its
  `=SUBTOTAL(9|3|1,$C$a:$C$b)` formulas and bold, as `insertSubtotals` writes them; the batch's
  later ops address the shifted grid. At most 200 groups, as in the editor.
- **groupRows** / **groupCols** become the gateway's outline ops (`set-rows-outline`,
  `set-cols-outline`): levels start from the file's `outlineLevel` attributes and follow the
  batch's earlier group ops; group/ungroup move each run by one (0-7, `outlineLevelRuns`),
  hide/show detail hides or shows the span and marks the next row or column collapsed or not.
  A group at level 7 or an ungroup with nothing grouped is rejected.
- Still refused headless: **insertCells** / **deleteCells** (shifting part of a row or
  column needs the reference updates Univer makes). Left for a later round. The table, shape
  and visual edits run headless on the file's own objects (below, A file's own tables, shapes
  and visuals).

Acceptance (test names):

- `packages/sheets-core/tests/outline-subtotal.test.ts › group and ungroup move each run of
equal levels by one within 0-7`, `subtotal rows land below each group and a Grand Total
closes the range`, `text to columns splits as the editor does`.
- `packages/cli/tests/xlsx-headless-ops.test.ts › sheet apply runs subtotal as the editor
does`, `sheet apply splits text to columns`, `sheet apply groups, ungroups and collapses rows
and columns`.
- `apps/sheets/tests/shared-agent-ops.test.ts` (the editor's outline and subtotal ops, now on
  the shared rules).

### Pivot cells, sheet references and op errors

From the documents-and-sheets trial (2026-12-11). No feature switch: these fix existing ops.

- **Lines beside a PivotTable.** The CLI and MCP insert and delete rows and columns above and beside
  a PivotTable, which goes along; one that would go into it or out of it is refused, as in Excel
  (`rows and columns go in and out beside a pivot on another sheet than its source, not inside`).
  The CLI and gateway protect the report filters and the blank row above the body as part of the
  same block (`Inserting above moves both filters and deleting the gap fails`,
  `sheet apply protects a report filter after inserting rows`).
  The same check applies to rows inserted by a subtotal (`a subtotal cannot insert rows inside a PivotTable on another sheet`).
  The grid uses the same rule for whole rows and columns (editors/spreadsheet-screen.md).
  The source can share the output sheet (`inserting above a pivot on its source sheet moves both ranges`).
- **deletePivot** `{sheet?, cell | name}` (agent trial, 2027-01-01) deletes the PivotTable that
  holds the cell or has the name, in the CLI, MCP and the in-app assistant; in the grid, Delete or
  Clear All over a whole one does (editors/spreadsheet-screen.md, A new PivotTable). Its output and
  its report filters with their choices are cleared; cells beside the filters and formats stay. Its
  parts leave the file, and its cache goes with the last PivotTable that reads it. The removal is a
  complete save of its own on the opened file, and the rest of the save starts from its result
  (`withoutPivots`, `packages/xlsx-gateway/src/glad/pivot-remove.ts`), so that no other step has to
  know of it: names, sources, copied, renamed and deleted sheets are those of a file that never had
  the PivotTable. A removal is named by its part, which no rename changes. As in Excel its charts
  stay as ordinary charts: their series hold their last values in place of references to the cleared
  cells. Categories of several levels become one label each, `East - Ann`, as the format has levels
  only for cells. A slicer goes with the last PivotTable it filters. One that a timeline filters, alone or
  with others, is refused at the delete, and by the save. Acceptance: `deletePivot takes the
PivotTable, its cache and its cells`, `deletePivot leaves the cells beside the report filters`, `a
deleted PivotTable is nothing to the rest of its save` (`packages/cli/tests/xlsx-trial-ops.test.ts`),
  `packages/xlsx-gateway/tests/pivot-remove.test.ts`.
- **Clearing cells of a PivotTable.** `clearRange` and `clearCell` in the CLI and MCP refuse any
  cell of one, also of one added earlier in the batch, and name `deletePivot`: cleared cells would
  be back at the next refresh. Acceptance (`packages/cli/tests/xlsx-trial-ops.test.ts`): `clearing
cells of a PivotTable is refused and names deletePivot`, `clearing cells of a PivotTable added
earlier in the batch is refused too`.
- **Heads over numbers.** A new PivotTable's heads of its value columns are aligned right, over
  their numbers, in the editor and the CLI (`placePivot().headsNumbers`; agent trial, 2027-01-01).
  Editing its fields leaves the alignment as the user has it. Acceptance: `addPivot aligns the heads
of its numbers right` (`packages/cli/tests/xlsx-trial-ops.test.ts`).
- A save checks room for a growing PivotTable and writes its new extent after moving rows
  and columns, before writing the totals. A layout edit and the cells share the same list of
  number formats. An untouched PivotTable stays byte for byte
  (`packages/xlsx-gateway/tests/pivot-relayout-roundtrip.test.ts`,
  `Growth checks shifted cells before writing totals and keeps custom formats`).
- **Pivot cells as Excel lays them out.** `addPivot` writes its cached cells where Excel and
  LibreOffice put them when they refresh the pivot, so a refresh moves nothing and a chart on
  the pivot's cells keeps its range (`buildPivotLayout`, shared by the editor and the CLI).
  Without a column field: one header row (row fields, then `Sum of …` per value). With column
  fields: a first row holding the value caption (`Sum of Actual`) and the column field names
  from the first data column on, then one row per column level, the last of them with the row
  field names, then the data. The definition says the same: `<location>` covers exactly those
  cells, `firstHeaderRow` is 1 (0 when several values and no column field put the value
  captions in the header row), `firstDataRow` is the number of header rows and
  `firstDataCol` the number of row-label columns. With one row field (compact layout) the
  definition carries `rowHeaderCaption` and `colHeaderCaption` with the field names, so Excel
  shows the same words where it would say Row Labels and Column Labels. Report filters
  (`pageFields`) stand above the body: from the target cell on a row each (the field, then
  the chosen item or `(All)`), then a blank row; `<location>` stays the body alone, and all
  of it must fit beside the source and other pivots (`placePivot`,
  `packages/xlsx-gateway/src/glad/pivot-place.ts`, for the editor and the CLI).
- **Pivot number format.** A value's `numFmt` is applied to every value cell of the pivot,
  grand totals included, with or without a column field. The pivot's data field names the
  same format: a built-in one by its id, any other by the `<numFmt>` it adds to
  `xl/styles.xml` (or finds there), so Excel's refresh keeps it; until 2026-12-11 the
  accounting format named id 164 with no such entry, and other formats fell back to General
  (`packages/cli/tests/xlsx-trial-ops.test.ts`: `addPivot's data field names a number format
styles.xml has`). A layout edit rebuilds the data fields the same way, so a custom format
  survives it; until 2026-12-12 it fell back to General there. A layout edit also accepts the
  row and column header captions the builder writes (the cache name of the axis's first field,
  so a source header renamed since still passes) and refuses one typed in Excel, even one that
  names another field (`packages/xlsx-gateway/tests/pivot-relayout-roundtrip.test.ts`: `keeps a custom
data-field number format through a layout edit`, `reuses a <numFmt> styles.xml already has
for the same format code`, `refuses a layout edit over a header caption typed in Excel`,
  `refuses a header caption that names a field other than its axis field`, `accepts the header
caption GladOffice wrote after a source header is renamed`).
  Edit PivotTable opens with each value field's format (its `numFmtId` read through
  `xl/styles.xml`, or a built-in id's own pattern) and keeps it on OK; until 2026-12-12 the
  dialog dropped it and the edit saved the field as General
  (`apps/sheets/tests/pivot-dialog-panels.test.ts`: `Edit PivotTable keeps a value field's
number format`).
- **Show values as.** `showDataAs` takes the modes the data field's attribute can hold; rank, %
  of parent and % running total, which Excel keeps in an extension of the field, are refused in
  words (`src/glad/pivot-show-as.ts` in the gateway; `addPivot refuses a Show values as mode the
file could not hold, in words`).
- **References to another sheet.** `addPivot.sourceRange` and a `listRef` data validation's
  `range` take `Sheet!A1:E10` and `'Sheet name'!A1:E10`. The pivot reads its source from that
  sheet (a sheet named both ways must agree with the op's `sheet`); the list keeps the sheet in
  its formula, quoted where Excel needs it (`'My Sheet'!A1:A5`), and is written with `$`, for
  without it Excel shifts the list a row in each next cell (`a dropdown from cells reads the same
cells in every cell it is on`). The sheet must exist (with
  `did_you_mean` when it does not). A malformed reference is refused in words (`expected a cell
or range such as A1:E10 or Sheet!A1:E10`), never with the pattern the check uses. One
  function does this for the CLI and the in-app agent (`resolveSheetRanges`,
  `@gladoffice/sheets-core/sheet-refs`), and the workbook DSL refuses an unquoted name that
  needs quotes. `addChart.dataRange` takes the same references as a pivot's source (second
  trial, 2026-12-11): the chart goes on the named sheet, which must agree with the op's `sheet`
  when both are given. A chart reads one block of cells, so columns apart (`A1:A5,C1:C5`) are
  refused in words that name the fix: one block, then `editChart` `seriesData` for the rest.
  `addChart.columns` charts only the columns of the block it names (`["A", "C"]`: labels, then
  one series each), in the app, CLI and MCP alike. The assistant reads the block during planning
  only if it is loaded and no earlier bulk write in the batch will change it
  (`allows add_chart over data an earlier fill in the same batch writes`).
- **Enum values get a guess too.** A value outside an op field's choices (`operator: "less"`)
  gets `did_you_mean` by spelling or by the choice it starts (`lessThan`), from the same helper.
- **Pivots next to layout ops.** A new pivot pins its source and output coordinates, so a batch
  that adds one refuses only ops that insert or delete rows or columns on either of its sheets
  (and sheet adds, deletes, renames and moves). Column widths, row heights, merges, hiding and
  panes ride in the same batch. The refusal names both ops by their index.
- **Errors point at the right op and the likely fix.** A failure carries the index of the op
  the caller sent, never the position inside a one-op rehearsal (`ops[3]`, not
  `operations.0`). `sheet_not_found` adds `did_you_mean` (`Expense` → `Expenses`) to the
  failure and the message. An unknown op name gets `did_you_mean` by spelling, or by the
  common name it stands for (`setNumberFormat` → `formatRange`, `setHeading` →
  `applyCellStyle`); the typo helper is the one in `@gladoffice/platform/op-catalog`.
- **Hidden rows.** `sheet read` keeps the values and counts hidden rows in the returned range
  in `features.hiddenRows`. With `zeroHeight`, missing row elements count as hidden. HTML and PDF
  omit those rows, CSV keeps them, and `inspect` counts only hidden cells with content
  (`sheet read and exports distinguish absent rows from visible empty rows under zeroHeight`
  in `packages/cli/tests/hidden-data.test.ts`).
- **`sheet read` lists conditional formats.** `features.conditionalFormats` is a list of rules,
  each `{ range, type, operator?, formulas?, text?, colors?, iconSet?, style? }` (`style` in the words
  `--formats` uses: bold, fillColor, fontColor, …), instead of a count.

Acceptance (test names):

- `packages/xlsx-gateway/tests/pivot-layout-excel.test.ts › a pivot with a column field has
the caption row Excel writes`, `the location and first rows match the baked cells`.
- `packages/cli/tests/xlsx-trial-ops.test.ts › addPivot writes cells a refresh does not move`,
  `addPivot puts its report filters above the body`,
  `addPivot applies numFmt to every value cell`, `addPivot and listRef take a sheet-qualified
range`, `a malformed range is refused in words`, `addPivot rides with column widths and
names the op that moves rows`, `sheet not found and unknown ops suggest the closest name`,
  `a failure names the op the caller sent`, `sheet read lists conditional format rules`.
- `packages/sheets-core/tests/sheet-refs.test.ts › a listRef range keeps its sheet, quoted as
a formula needs it`, `a pivot source names its sheet, which must agree with the op`, `a
missing sheet or a malformed range is refused in words`, `a chart's data range names its
sheet; columns apart are refused with the fix`.
- `packages/cli/tests/xlsx-trial-ops.test.ts › addChart takes a sheet-qualified range`, `an
enum value gets did_you_mean`.
- `apps/sheets/tests/op-aliases.test.ts › the in-app sheets apply resolves sheet-qualified
ranges as the CLI does`.

### Chart axes

Ships in Alpha (owner decision, 2026-11-19); no feature switch, it widens an existing op.

- **editChart** takes `valueAxis {min?, max?}` (CLI, MCP and the dock): the bounds of the
  chart's first value axis, a number or null to reset that bound to automatic; min must be
  below max when both are numbers. It is the same chart edit the editor's Format Chart pane
  writes (Axis min/max, `xlsx-chart.ts` `setValueAxisBounds`, `<c:scaling><c:max/><c:min/>`),
  so it renders, saves and reopens as the pane's own; the gateway needed no change.
- The CLI now runs editChart's expansion checks headless (at least one property, the bounds).
- **valueAxis.majorUnit** (a positive number, null = automatic) writes `<c:majorUnit>` on the
  first vertical value axis after `crossBetween` (a scatter chart's Y axis, not its X axis;
  a horizontal bar chart's only one).
- **seriesAxis** `{"<index>": "secondary" | "primary"}` moves a series onto a secondary value
  axis: it leaves its plot group for a new group of the same type with its own axis pair (a
  hidden category axis, for a scatter group a hidden value axis, and a value axis on the
  right, `crosses="max"`), as Excel stores a
  combo chart; "primary" moves it back into the first group of its type and drops the
  secondary group and axes once empty. Bar, column, line, area, scatter and radar series; the
  primary axis keeps at least one series.
- **trendlines** `{"<index>": "linear" | {type, …} | "none"}` writes `<c:trendline>` in the series
  before its data, in place of those it had, or removes it. `type` (2027-01-01) is `linear`,
  `exponential`, `logarithmic`, `power`, `polynomial` with `order` (2–6), or `movingAverage` with
  `period` (2–255); all but the last take `showEquation` and `showRSquared`. Bar, column, line and
  scatter series. The chart on screen shows them at once; how they are drawn: spreadsheet.md,
  Trendlines.
- **errorBars** (2027-01-01) `{"<index>": {type, value?, direction?} | "none"}` puts error bars along
  the value axis of a series, in place of those it had, or removes them: `standardError`,
  `standardDeviation` (value = how many, 1), `percentage` (5) and `fixedValue` (1), `direction`
  `both`, `plus` or `minus`. Column, bar, line, scatter and bubble series; the chart on screen shows
  them at once, and a chart added this session is saved with them. Reader, writer and schema:
  `xlsx-gateway/src/glad/chart-statistics.ts`; how they are drawn: spreadsheet.md, Error bars.
- **Where the writers live.** The chart part is the engine's (`xlsx-chart.ts`); trendlines and
  error bars are written by its `glad/chart-statistics.ts`, the unit and the axes by
  `@gladoffice/sheets-core/chart-axes`. The engine's hook for these is
  `setChartPartPatch` (`glad/chart-patch.ts`): `applyChartEdit` runs the installed patch
  after its own edits when an edit carries one of the two fields, and fails closed without
  one. The CLI (`xlsx-write.ts`) and the editor's save (`web/save-plan.ts`) install
  `chartAxesPatch`; the chart edit schema (`shared/edit-schemas.ts`) carries the fields, and
  the editor's journal merges them per series.
- **Editor side.** The editor saves these edits (from the dock) and keeps them on later saves. A
  second axis or a unit set in this session shows once the file is opened again; the Format Chart
  pane has no fields for any of them.

Acceptance (test names):

- `packages/cli/tests/xlsx-gateway-ops.test.ts › editChart sets and resets the value-axis
bounds`, `editChart sets the major unit, a secondary-axis series and a linear trendline`.
- `packages/sheets-core/tests/chart-axes.test.ts › the major unit sits after crossBetween and
null removes it`, `a series moves to a secondary axis of its own and back`, `a scatter chart
takes the major unit on its vertical axis and a secondary pair of value axes`.
- `packages/xlsx-gateway/tests/glad/chart-statistics.test.ts › error bars go before the series
data, past labels with an extension of their own`, `a new chart is saved with the error bars its
series have`, `the chart on screen takes the error bars of an edit, and a pie chart has none`.
  Also `a trendline goes before the error bars and the data, and none removes it`, `a new chart is
saved with the trendlines its series have`.
- `packages/cli/tests/xlsx-gateway-ops.test.ts › editChart puts error bars on a series`, `editChart
puts a moving average and a polynomial trendline on a series`.

### Chart series

Ships in Alpha (CLI/MCP parity, 2026-12-06); it widens an existing op.

- **editChart.seriesData** renames, repoints, adds and removes series, as the editor's Select
  Data dialog does. Each entry names a series `index` of the chart as it is: with `name`,
  `valuesRange` or `categoriesRange` it renames or repoints that series; with `remove: true`
  it drops it. An `index` at or past the chart's series count adds a series (in index order,
  after the kept ones) and needs `valuesRange`. Ranges are on the chart's sheet unless the
  entry gives `sheetId`; their values are read from the cells as the batch leaves them.
  A range is one row or one column of at most 1,000 cells (the editor's rule, checked
  before any cell is read). A formula cell without a result (set in the same batch) takes
  the engine's result from the file on disk when the batch edits no cell, and is refused
  otherwise: it is never plotted as 0. An empty cell is a gap: the model names it (`blanks`),
  and the file leaves its point out, as Excel does; text counts as 0, as there. A formula error (`#DIV/0!`, `#N/A`…, stored or
  computed) is refused as well, naming the cell and the error. A later `editChart` in the
  batch sees the series an
  earlier one left. The chart keeps at least one series.
- Series indices follow the panel's order (`c:order`) across plot groups. Renames and
  repoints use the engine's per-series edit (`series`), keeping every other series byte
  for byte. Add, remove and reorder use a full replacement (`seriesSet`). A kept series
  reads linked values and headers from the cells and keeps its refs, colour and, in a bar and line
  combo, its plot and value axis. The reader matches each plot's axis IDs to the chart's
  one or two value axes even when the chart namespace is the default. The two plots
  may share a category axis.
  `sheet read` lists a combo's `seriesPlots` in series order, with `plot` and
  `secondaryAxis` for each one. A new series takes the preceding series' plot and axis.
- **editChart.switchRowColumn** set to true swaps the current series and categories as
  Switch Row/Column does, reading linked ranges from the current cells before dropping
  the links. Each position keeps its plot and axis, with extra series following the last.
  The switch needs 1–24 categories and equally long series in a combo.
  Other combos, error bars, trendlines and
  individual point labels prevent replacement, including a trendline added earlier in
  a batch. Each edit undoes and redoes in one step.
- **One core.** `@gladoffice/sheets-core/chart-series` builds both edits from the chart's
  series and a range reader: the Select Data dialog, the editor's assistant
  (`visual-actions.ts`) and the CLI (`xlsx-gateway-ops.ts`) call it.

Acceptance (test names):

- `packages/sheets-core/tests/chart-series.test.ts › renames and repoints as series edits`,
  `a series inserted between plots follows its predecessor`,
  `switches gaps with the values and refuses to truncate categories`,
  `adds and removes series as a full replacement`,
  `names the empty cells of a range, and forgets those of the range before`, `refuses a new series without values and
a chart without series`, `refuses a range that is not one row or column, or over 1,000 cells`.
- `packages/xlsx-gateway/tests/chart-values.test.ts › is told from text, which Excel plots as 0`,
  `has no point in the file of a new line chart`, `has none after an edit of the values or of
the whole set`.
- `packages/sheets-core/tests/chart-axes.test.ts › a secondary bar keeps its axis and a
point label or a trendline blocks replacement`.
- `packages/cli/tests/xlsx-chart-series.test.ts › editChart repoints, adds and removes series
headless`, `adds and removes lines on the secondary axis and keeps untouched series on rename`,
  `switches a combo on one axis using the current series`,
  `switches a combo using cells changed in the same batch`,
  `refuses to switch a combo with unequal series lengths`,
  `reads and edits a secondary axis combo in the default namespace`,
  `refuses to rebuild a combo with error bars`,
  `a pending trendline blocks Switch Row/Column`,
  `refuses a series range of two rows and columns, or a whole column`, `a later
editChart sees a series added earlier in the batch`, `a formula set in the same batch is
refused as a series value, never written as 0`, `a formula error is refused as a series value,
never written as 0`.

**addChart over formulas (trial, 2026-12-11).** `create` and `sheet apply` store no formula
result (spreadsheet.md, Formula results in the saved file), so a chart over a summary built
from formulas saw empty cells and was refused ("needs at least one numeric column"). The CLI
now gives every formula cell of the range without a result the engine's result, read from the
file on disk with the batch's earlier cell edits applied (`chartOverFormulas`,
`packages/cli/src/formats/xlsx-dsl-expand.ts`), before the data check and the chart's cache.
With `columns`, only the cells of those columns are read (`addChart over formulas charts only the
columns it names`).
A batch that moves rows, columns or sheets before the chart, a workbook with array formulas
and a formula error in the range are refused, naming the cells, never plotted as 0. The cells
themselves keep no stored result: the coordinator decision of 2026-12-05 stands (no engine
value in a cell's `<v>`), only the chart's own cache holds the numbers, which Excel refreshes
on open. Tests (`packages/cli/tests/xlsx-chart-formulas.test.ts`): `addChart plots formulas
saved without a result with the engine values`, `addChart over formulas set earlier in the
same batch plots their results`, `a batch that moves rows before the chart is refused, naming
the cells`, `a workbook with array formulas is refused for a chart over formulas`, `a formula
error in the range is refused, never plotted as 0`.

### A file's own tables, shapes and visuals

Ships in Alpha (CLI/MCP parity SH2, 2026-12-06). `sheet apply` edits the Excel tables, shapes
and visuals a workbook already holds, addressed by what `sheet read` lists: a table by its
name (`features.tables`), a shape or picture by its id (`features.visuals`, `v1-3`), a
chart by its id or part (`features.charts`). Ids combine the drawing number and the shape’s cNvPr id
and append the final 12 hex digits of a creation id when present. A requested sheet limits lookup and the ids returned
on a miss (`visual ids survive separate saves and stay on their sheet`). A group contributes its children only
(`sheet read lists the shapes in a group without its frame`).

- **Table rows and columns** are whole sheet rows and columns, as the editor inserts them:
  `addTableRow` inserts before data row `row` (1-based under the header; omitted, after the
  last data row, above a totals row; references to a whole column of the data then grow with it,
  as in the editor: spreadsheet.md, Tables that grow), `deleteTableRow` deletes data rows and keeps at least
  one, `addTableColumn` inserts before table column `column` (omitted, after the last) and
  writes `columnName` into the header (`Name2`, `Name3`… for more than one), and
  `deleteTableColumn` deletes columns and keeps at least one. Later ops in the batch address
  the shifted grid. The save reshapes the table as Excel does for rows and columns inside
  it; rows or columns added after its end, or before its first row or column (`column: 1`,
  where a plain sheet insert would move the table), grow the table by a table edit of the
  save (`appendRows`, `appendColumns`, `prependRows`, `prependColumns`). A column name
  already in the table is refused. A batch may not shift rows or columns on the sheet after
  such a grow of one of its tables (two batches).
  As in Excel, a row added above a totals row is in the filter's range (the editor's save does
  this too). Both `insertRows` inside a table and `addTableRow` carry the column formats and
  validation (`sheet apply insertRows inherits table formulas, formats and validation`).
  They fill the calculated columns (`calculatedColumnFormula`) of the new
  rows with the formula of the data row directly above them, else directly below; when neither has
  one the cells stay empty, as a row further away may hold an exception. `deleteTableColumn` warns, as
  `deleteRows` does, of the formulas that become `#REF!`, those that name the column
  (`Sales[Price]`) included. That is judged when the batch is done: formulas have the column names
  of the file, so a column renamed and then deleted warns, and a deleted name that another header
  has at the end does not.
- **deleteTable** turns a table back into a plain range: its cells, values and formats
  stay; the table part, its relationship, its `tablePart` and its content type go. A table
  that a formula or defined name names in any form (`Sales`, `Sales[Amount]`, `Sales[#All]`,
  any case, outside string literals and quoted sheet names), or that a pivot table reads, is
  refused, as is one with parts of its own (a query table).
  This includes references without a table name in its own cells
  (`sheet apply refuses to remove a table read implicitly by its cells`).
- **editShape** on a file shape replaces its text (one paragraph per line, keeping the first
  paragraph's and run's properties), sets its fill to a solid colour, or moves it to
  `anchorCell` keeping its size. Text and fill need a shape (`xdr:sp`), not a picture,
  chart or group. **setAltText** says what a screen reader tells of any picture, chart, shape or group, or that
  it is decorative (document-accessibility.md, Part E). **deleteVisual** removes a chart, picture or shape from its drawing, with
  the parts only it used (the editor's own removal).
- `addTableRow` can follow a named `addTable` in the same batch. It fills columns whose data
  rows all have the same row-relative formula (`sheet apply fills a calculated column in a new table`).
  Otherwise tables, shapes and visuals added in the same batch are not addressable by these ops: run
  them in a second batch (the gateway pins a new table's range).
- **One core.** `@gladoffice/sheets-core/table-edits` places a table row or column edit
  (the sheet index to insert before or delete, the table's new area, whether it is an
  append); the editor's assistant (`workbook-ops.ts`) and the CLI call it. The gateway's
  `glad/table-growth.ts` (rows and columns at a table's edge, a table made a plain range) and
  `xlsx-drawing-edit.ts` (visual edits; `text` and a new picture through
  `glad/shape-content.ts`) write the file for both.

Acceptance (test names):

- `packages/sheets-core/tests/table-edits.test.ts › places row and column edits inside and
after a table`, `refuses edits that would leave a table without data or columns`.
- `packages/xlsx-gateway/tests/table-growth.test.ts › appends rows and named columns to a
table`, `grows a table over columns and rows inserted before it`, `removes a table and keeps
its cells`, `refuses to remove a table that any formula or defined name names`.
- `packages/xlsx-gateway/tests/xlsx-drawing-shape-edit.test.ts › writes DrawingML with the
prefix a, whatever prefix the drawing had`, `declares the DrawingML namespace where the drawing binds
none`.
- `packages/cli/tests/xlsx-file-objects.test.ts › sheet apply edits a file's own table rows and
columns`, `sheet read finds a table by an absolute relationship target`, `sheet apply grows a
table by a column at its left edge`, `sheet apply deletes a file's own table`, `sheet apply
edits and deletes a file's own shape and visuals`, `sheet apply addTableRow above a totals row
takes the row into the filter, the calculated column and the total`, `sheet apply addTableRow
takes the formula of the row beside it, never of one further away`, `sheet apply
deleteTableColumn warns of the formulas that name the column`, `sheet apply deleteTableColumn
warns by the headers the batch ends with`.

### Icon sets and thresholds

Ships in Alpha (owner decision, 2026-11-19); no feature switch, it extends an existing op.
`addConditionalFormat` (CLI, MCP and the dock) gains icon sets and thresholds for color
scales and data bars. The editor already shows and edits both through its conditional
formatting panel (Home › Conditional Formatting, Univer's panel: icon style, per-icon
operator, type and value; min/mid/max type and value), reads them from files and saves them
(`xlsx-cf.ts`); this adds the agent surface and pins the round trip.

- **Thresholds** `{type, value?}`: `min` and `max` (the data's lowest and highest value, no
  value; only in the min and max slot), `num` (a number), `percent` and `percentile`
  (0-100), `formula` (`"=…"`). The editor's model keeps a formula threshold `=`-prefixed;
  the file stores it as Excel does, without the `=` (`<cfvo type="formula" val="$A$1"/>`,
  ECMA-376 Part 1 §18.3.1.11; owner decision 2026-11-19). Reading accepts both forms, so a
  file an older GladOffice wrote with `val="=…"` still opens and is saved in Excel's form.
  No Excel-made workbook with a formula threshold is in the repository's fixtures; the test
  input follows the standard's form (`cf-threshold-finite.test.ts › writes a formula
threshold as Excel does, without the leading =`).
- **colorScale** `{minColor, midColor?, maxColor, min?, mid?, max?}`: defaults min → `min`,
  mid → 50th percentile, max → `max`; `mid` needs `midColor`.
- **dataBar** `{color?, min?, max?}`: defaults `min` and `max`.
- **iconSet** `{icons, thresholds?, reverse?, showValue?}`: `icons` is one of the 17 sets the
  base file format stores (3Arrows … 5Rating; the x14-only sets such as 3Stars are refused);
  `thresholds` has one entry per icon above the lowest, ascending, each `{type, value, gte?}`
  (`gte: false` = strictly greater), default an even percent split (33/67, 25/50/75,
  20/40/60/80, Excel's dialog default); `reverse` flips the icon order; `showValue: false`
  shows icons only.
- One builder, `packages/sheets-core/src/cf-scale-rules.ts` (`@gladoffice/sheets-core`), turns the op into the
  rule model for the CLI (`cfWireRule`) and the dock (`applyAiConditionalFormat`), and turns
  a file's icon set into the same model when the editor reads it, so the three cannot drift.
- Checks the schema cannot express (slot types, 0-100, icon counts, `mid` without
  `midColor`) run headless too: the CLI now expands `addConditionalFormat` before it
  applies a batch, which also enforces `value2` for between rules.
- File: `<iconSet iconSet reverse? showValue?>` with `<cfvo type val gte?>`, the first cfvo
  the catch-all `percent 0`; `<colorScale>` and `<dataBar>` cfvos carry type and value.

Acceptance (test names):

- `packages/sheets-core/tests/cf-scale-rules.test.ts › an icon set saves with Excel default
thresholds`, `an icon set saves its thresholds, gte, reverse and showValue`, `the file
reader and the op build the same icon chain`, `color scale and data bar thresholds save
type and value`, `thresholds are checked per slot`, `addConditionalFormat refuses
thresholds that do not fit`.
- `apps/sheets/tests/editor-ops-data.test.ts › add_conditional_format installs a iconSet rule
for grid and save and undo removes it` (and the dataBar-with-thresholds case).
- `packages/cli/tests/xlsx-cf-icons.test.ts › sheet apply writes icon sets and scale
thresholds that survive a later batch`, `sheet apply refuses an icon set with the wrong
number of thresholds`.
- E2E `e2e/web/sheets-cf-icons.spec.ts › an icon set from the dock shows in the rules panel
and survives Save As`.

### Data validation

Ships in Alpha (headless parity S12, 2026-12-08); it widens `setDataValidation` (the dock,
`sheet apply` and MCP) to what the Data Validation panel and Excel's dialog set, and the
older kinds stay valid.

- **Kinds**: `list` and `listRef` (with `showDropdown`, default true), `number`
  (`integer` for whole numbers), `date` (ISO dates) and `textLength`, each
  `{operator, value, value2?}` with Excel's eight operators (`value2` only and always with
  `between` and `notBetween`, and not below `value`), `checkbox`, `formula`, `any` (an input
  message alone), and the older `numberBetween` and `dateBetween`.
- **Every kind** takes the dialog's other tabs: `ignoreBlank` (default true), `inputTitle`
  and `inputMessage` (shown while the cell is selected), and the error alert `errorStyle`
  (`stop` default, `warning`, `information`), `errorTitle` and `errorMessage`, at Excel's
  lengths (32 for a title, 255 for a message). The Data Validation panel holds the same lengths
  (`DV_LIST_MAX`, `DV_TEXT_MAX`; `apps/sheets/src/renderer/validation-limits.ts`, loaded with the
  panel): a longer list of choices is not stored and Done says why; of a longer message the first
  255 characters are kept, and the panel says so.
- **A list typed in the panel (2026-12-24).** Univer keeps it as JSON (`["Pen","Ink"]`) with the
  choices' colours as a second formula. The file holds Excel's own form, `"Pen,Ink"`, and no
  second formula, as a list rule has none in Excel. `@gladoffice/xlsx-gateway/glad/dv-list` is the
  one place that knows both forms: the save, the readers, the panel's list of rules and the op's
  schema use it. Its limits are the op's: a comma in a choice, a choice that starts with `=`, also
  after spaces, and more than 255 characters together (without the JSON's own quotes) are not
  stored, nor is a list without choices, and Done says why. A quote in a choice is doubled in the
  file. A choice the panel would find a cell in (`XA3`) meets no range.
  Up to dev.4 the file held the JSON itself, so Excel offered `["Pen"`. Such a list opens with its
  choices, and the next save, whatever it edits, writes it right on every sheet (`repairLists`, in
  the gateway that the app and the CLI share). Opening one leaves the tab saved, and the repair is
  not announced. Where its choices are ones Excel cannot hold, the grid keeps them and that repair
  leaves the list as it is; once a rule of its sheet changes, a save leaves only the rule's
  messages there and says at which sheet and cells; it never refuses.
- **A text is a text (2026-12-24).** A list value that looks like that JSON (`["a"]`, `[]`) stays
  the text it is in the grid and in the file. The file holds it after a space, which Excel and the
  readers drop, so it is never taken for a list of an older version; so are the choices 1 and 0,
  else read as the checkbox below.
- **A list of several choices for a cell (2026-12-24).** Excel has none, so the panel no longer
  offers Univer's Dropdown-Multiple. One that a recovery copy or an older workbook holds keeps
  working in the grid; the save and the recovery copy write it as an ordinary list, and the save
  names its sheet and cells. Up to dev.4 both refused the whole workbook because of it.
- **Changes in the panel that still wait (2026-12-24).** Univer waits a second after a change of a
  rule. Its cells, its choices or limits, and its options each wait by themselves, so ticking an
  option no longer drops choices typed just before, and what still waits is applied when the rule
  is left, so a save right after Done has it
  (`patches/@univerjs%2Fsheets-data-validation-ui@0.25.1.patch`).
- Setting or clearing validation cuts just those cells out of earlier rules, including x14.
  Acceptance in `xlsx-gateway-ops.test.ts`: `partial validation edits split ordinary and x14 ranges`.
- One model, `packages/sheets-core/src/data-validation.ts` (`dvRuleModel`), turns the op
  into the Univer rule the editor installs and the CLI hands the gateway, whose save writes
  it (`xlsx-dv.ts`), so the two write the same file: a list as a comma list and a
  reference as written, as a file's rules are installed; a list value with a comma is
  refused, and so is a list whose values joined by commas pass 255 characters, Excel's
  limit for a list literal (it repairs a longer one away on open); `listRef` holds such
  choices. The rule always carries its error style, Stop
  too: Univer refuses a wrong entry only when it is set; its grid shows no Warning or
  Information alert, which the file keeps for Excel. Its Stop dialog takes the rule's
  `errorTitle` when the rule shows its error message (`installStopAlertTitle`), as Excel's
  does, else Univer's own title. Univer's dialog service is lazy, so the injector gives a
  proxy that caches the methods it hands out: the patch is defined on that proxy, as an
  assignment would never reach Univer's callers. A date is written as its serial
  number in the workbook's date system: the op's model (`dvRuleModel(rule, date1904)`) gives
  the grid and the save that serial in a 1904-dated workbook (1,462 less), so Excel and the
  grid check the date asked. A date typed in the Data Validation panel is stored as that
  serial too, where Univer would store text it reads in the 1900 system; a serial the panel
  gives back stays as it is, and so does a formula. The panel shows date limits as dates in both date systems,
  in the rule's name and fields (`validation-panel-dates.test.ts`,
  `a reopened 1900-system date shows as a date and a formula stays a formula`). Univer 0.25.1 names a date
  rule's fields by a key it never registers, so the editor registers them: without that the
  panel has no field for a date, in any workbook. The bound, `value2` and calendar-date checks (the
  shorthands' too) are in the op's schema, so `sheet apply`, which does not expand this
  op, refuses them as the dock does. A file's rule is installed with the OOXML defaults
  Excel leaves out (`toUniverDvRule`): no operator is `between` and no error style is Stop,
  so a reopened rule refuses what Excel refuses. A limit that is a cell or a formula
  (`$C$1`, `TODAY()`) is installed as one, with its `=`: as plain text Univer allowed every
  value. A rule with `showErrorMessage="0"` lets
  any entry in, as in Excel, so it is never Stop. `read_sheet_features` lists a rule's input
  message and, when it is not a plain Stop, its error alert
  (`input "Title": "Message"`, `alert warning "Title": "Message"`); `sheet read` (CLI and MCP)
  lists a file's rules in the same words in `features.dataValidations`, from one formatter
  (`dvRuleSummary`) over the rule a reopened file installs (`fileDvRuleModel`, which
  `toUniverDvRule` wraps). The save writes a checkbox as the list `"1,0"`, and the file has
  no other mark, so `sheet read` reads such a list as the dropdown Excel shows, while the
  editor reopens it as a checkbox that keeps the rule's messages. A table column a list
  names (`tblStaff[NAME]`, or a defined name aliasing one) reads as the column's data rows
  in both readers, from one resolver in sheets-core (`resolveDvListSource`). Left (TODO): `showDropdown: false`
  in the grid.

Acceptance (test names):

- `packages/sheets-core/tests/data-validation.test.ts › maps every kind of the Data
Validation dialog to the Univer rule the save writes`, `carries ignore blank, the input
message and the error alert`, `gives a 1904-dated workbook's dates in its own system`, `fileDvRuleModel › reads a literal list
"1,0" as the dropdown the file holds, with its messages`, `reads a limit that is a cell or a
formula as one, and a number as it is`, `says a list typed in the panel, live or as an older
version saved it, by its choices`.
- `apps/sheets/tests/validation-list-save.test.ts › a list typed in the panel is saved as the
choices Excel offers, without a second formula`, `choices Excel cannot hold leave the messages
alone`, `a list an older version saved as JSON opens with its own choices`, `names the lists whose
choices the file does not hold, with their sheet and cells`, `a list of several choices for a cell
is saved as an ordinary one, and named`, `the next save repairs a list an older version saved as
JSON, whatever it edits`, `a choice that looks like JSON, or 1 and 0, opens as the list it was`.
- `apps/sheets/tests/validation-limits.test.ts › the panel's own list counts as Excel does; one
without choices or with a comma in one is not stored`, `the panel offers no list of several choices
for a cell, which Excel has not`, `a choice that looks like a cell of the range is a choice; a
range that meets it is refused`.
- `apps/sheets/tests/data-validation-limit.test.ts › a limit in a cell refuses a value past it`.
- `packages/cli/tests/xlsx-gateway-ops.test.ts › writes the Data Validation dialog:
operators, text length, input message and error alert`, `writes a data-validation date in a
1904-dated workbook's own system`.
- `apps/sheets/tests/editor-ops-data.test.ts › set_data_validation installs textLength and
null removes it from grid and save with undo`.
- `apps/sheets/tests/validation-dates.test.ts › a date typed in the panel of a 1904-dated
workbook is that system's serial`, `a date typed in the panel of any other workbook counts
from 1900, as before`.
- `apps/sheets/tests/univer-data-validation.test.ts › a reopened %s rule takes the defaults
the file leaves out`, `reopens the checkbox the save wrote as the list "1,0", with its input
message`, `Stop alert title › titles Univer's rejection dialog with the rule's error title`.
- `apps/sheets/tests/agent-readers-live.test.ts › read_sheet_features reports live filters
protection rules with their messages notes names and freeze on the requested sheet`.
- `packages/cli/tests/xlsx-gateway-ops.test.ts › sheet read lists each data-validation rule
with its input message and error alert`, `sheet read lists a list rule naming a table column
as the column's cells`, `a list value that looks like JSON is written and read as that text; one
that starts with = after a space is refused`, `repairs a list an older version saved as JSON on
every sheet it writes`.
- `e2e/web/sheets-data-validation.spec.ts › a refused entry's Stop dialog carries the rule's
error title` (Univer's `reject-input-dialog` id, the editor's location and the lazy dialog
  service, which the unit test stubs), `a dropdown list typed in the panel is saved right after
Done, as Excel lists its choices`.

### Filter by condition

Ships in Alpha (AI parity recount, 2026-12-09): `setFilterCriteria` (the dock, `sheet apply`
and MCP) takes what Data › Advanced Filter sets, besides the checkbox `values`:
`conditions: {and?, filters}`, one or two `{operator, value}` with the dialog's six operators
(`equal`, `notEqual`, `greaterThan`, `greaterThanOrEqual`, `lessThan`, `lessThanOrEqual`),
`and` (default false: either condition) joining two. "amount > 100" is
`{filters: [{operator: 'greaterThan', value: '100'}]}`. An op gives `values` or `conditions`,
never both.

- One model, `packages/sheets-core/src/filter-conditions.ts`: `customFilters` turns the op's
  conditions into the custom filters the dialog applies and the gateway saves
  (`<customFilters>`), and `customFiltersMatch` decides a row's visibility, in the grid and in
  the CLI: `equal` matches text with `*` and `?` wildcards, letter case ignored, and a number
  with its value; `notEqual` shows what `equal` leaves out, a code (`001`) too, and not equal to
  a space is "not blank", as Excel writes it; the four comparisons compare numbers with a number
  and texts with a text, in the order Sort has. Each of two conditions is asked by itself, so a
  size may stand beside an equality.
- The sheet's own filter and each table's are set, changed, cleared and reapplied one by one, with
  `tableName` where several fit (editors/spreadsheet-screen.md, The filters of a sheet and its
  tables). `setFilter` inside a table covers all its rows and never its totals row, as the table's
  saved filter does. Removing a criterion, its column, filter or table releases only rows
  it alone hid. Acceptance in `xlsx-gateway-ops.test.ts`:
  `removing %s releases only rows it alone hid`.

Acceptance (test names):

- `packages/sheets-core/tests/filter-conditions.test.ts › matches the editor's custom
filter on numbers, text and wildcards`.
- `apps/sheets/tests/dialog-results.test.ts › a code is a text, and a size may stand beside an
equality, as in the saved file`, `a filter that something else refuses is said, not reported as
applied` (the Advanced Filter dialog then stays open).
- `apps/sheets/tests/editor-ops-data.test.ts › set_filter_criteria with conditions filters
by a comparison in grid and save with undo`.
- `packages/cli/tests/xlsx-gateway-ops.test.ts › filters by condition: amount > 100 hides
the other rows and saves the custom filter`, `two tables of a sheet keep their own filters: set with
their table, changed, reapplied, cleared`, `an op that several tables fit is refused with their
names, and an unknown table too`, `a colour, dynamic or date criterion stays in the file until its
column is changed`, `setFilter on a table takes all its rows and never its totals row`.

### Format Cells parity

Ships in Alpha (owner decision, 2026-12-07, AI parity round); no feature switch, it widens
existing ops. The dock and `sheet apply` (CLI, MCP) set what Format Cells and the ribbon set;
the older forms stay valid.

- **formatRange.border** gains `type: "outline"` (only the outer edges of the range, the
  dialog's Outline preset; inner edges unchanged) and `style` (`thin` default, `medium`,
  `thick`, `double`, `hair`, `dashed`, `dotted`, the dialog's line styles). The ribbon's
  Thick Box Border is `outline` with `medium`. The editor draws it with the ribbon's
  `setBorder`; the CLI writes each edge cell's sides.
- **formatRange.horizontalAlign** gains `justify` and `distributed`, **verticalAlign**
  `distributed`, and **justifyLastLine** (Excel's Justify distributed, only together with
  `horizontalAlign: "distributed"`), as the ribbon's raw style values (`distributed-align.ts`).
  Center Across Selection is not offered: no editor command sets it (the grid only shows it
  from a file).
- **formatRange.locked / hidden** set the cell's protection (`<protection locked hidden>`).
  The editor journals them as Format Cells › Protection does, and the AI's change takes an
  undo step of its own; at most 10,000 cells per op, as in the dialog, checked by the DSL
  before anything applies (dock, CLI and MCP alike).
- **formatRange.underlineStyle** `"single"` or `"double"` sets the underline in that style
  (`<u val="double"/>`, the ribbon's double underline); `underline` stays a boolean, so the
  API change is additive, and `underlineStyle` with `underline: false` or `null` is refused.
  `underline: true` is single, also over a double underline set earlier in the batch.
- **read_formats** reads back what these set, so a copied format keeps them: a double
  underline as `underlineStyle: "double"` beside `underline: true`, `justify` and
  `distributed` alignment (with `justifyLastLine`) and a `distributed` vertical alignment.
- **clearConditionalFormats** takes an optional `range`: it removes only the rules that touch
  the range, each with all its ranges (the editor deletes them from the grid; the CLI drops
  their `<conditionalFormatting>` sections with their parts in the extension list, and the rules
  that are only there, such as Excel's 3Stars, with a range or without). It is a delete, not an edit: the guides offer no recipe for editing one
  rule (Codex review r2: the reader does not return every rule's fields, so rules cleared
  alongside could not be restored). Like the other rule payloads, a ranged clear must follow
  any row or column shift of its sheet in the batch, and it cannot share a batch with
  `duplicateSheet` of its sheet (the copy is cloned from the file).

Acceptance (test names):

- `apps/sheets/tests/shared-agent-format-cells.test.ts › formatRange draws an outline in the
chosen line style and leaves the inside alone`, `formatRange sets justify, distributed and a
double underline and keeps formulas`, `formatRange refuses cell protection over 10,000 cells
before anything changes`, `formatRange records cell protection for the save and its undo
takes it back`; `apps/sheets/tests/agent-readers-live.test.ts › read_formats reads back a
double underline and distributed alignment`.
- `apps/sheets/tests/editor-ops-data.test.ts › clear_conditional_formats with a range removes
only the rules touching it`.
- `packages/cli/tests/xlsx-format-cells.test.ts › sheet apply draws an outline in the chosen
line style and keeps the inside free`, `sheet apply keeps the old border form: all edges,
thin`, `sheet apply writes alignment variants and cell protection`, `sheet apply refuses
justifyLastLine without distributed alignment`, `sheet apply writes a double underline and
the boolean still means single`, `sheet apply lets a later boolean underline in the batch turn
a double one single`, `sheet apply refuses cell protection over more than 10,000 cells`.
- `packages/cli/tests/xlsx-cf-clear-range.test.ts › sheet apply clears only the conditional
formats touching a range`, `sheet apply drops a rule of the same batch that a later ranged
clear touches`, `sheet apply refuses a ranged clear before duplicateSheet of the same sheet`,
  `a ranged clear touching one range of a rule removes the rule with all its ranges`, `a ranged
clear touching a rule with an x14 extension is refused and the file kept`.

## CSV output

`create_document {type: 'csv', sheetId?, title?}` copies one worksheet's displayed
values into a new CSV document and opens it with `EditorContext.openNew` as a new,
unsaved tab. The workbook is unchanged. The output tab is independent: undoing the
run does not close it; the user closes or undoes it there. The tool is advertised
only when the mount has `openNew`.

`create_document {type: 'video', range, sheetId?, kind?, title?, periods?, seconds?, portrait?}`
makes a chart film of a range the same way, a new unsaved video ([data-film.md](data-film.md)).

## Merging attached workbooks

`merge_attached_workbooks` imports every sheet of the run's spreadsheet
attachments (xlsx, xlsm, xls, csv, tsv) into the current workbook through the Data >
Merge Workbooks core (`mergeSourcesIntoCurrent`). Input `indexes` names
attachments by their zero-based place in the Send's attachment list; without it
every attachment is tried and the others are skipped by index ("not a
spreadsheet"). The structure lock is checked before any attachment is read. Bytes
come only from the shell host's `readAttachment` (see `workspace-agent-host.md`,
Run attachments): the files the user attached to that run, while it runs. Each
source opens as a secondary session (csv/tsv/xls convert as a normal open does)
and closes afterwards; formulas arrive as computed values. The import is native
history, part of the run's undo like any other tool call.
The merge is one undo step: it inserts every new sheet first and only then writes their
contents, so its Undo clears every new sheet before it removes any. Univer's render
listener reads the active sheet's layout for each value change, and none is ready right
after the active sheet is removed in the middle of an Undo: a value change after a removal
threw there, the Undo stopped half way and Undo run left the first merged sheet behind
(full E2E pass, 2026-11-18). Acceptance: `a merge's undo removes its sheets only after
clearing them all`, `a sheet with set column widths arrives with them` (`apps/sheets/tests/shared-agent-merge.test.ts`); E2E `the dock merges
attached spreadsheets into the open workbook` (`e2e/web/agent-dock.spec.ts`).

The manifest lists the tool, and the system prompt its guidance (call it first,
never rebuild sheets from extracted attachment text), only when the workbook is
editable and the shell host can read run attachments.

## Acceptance

- `a render frame never replaces or removes the print frame`

- `paste 'values' writes computed values and keeps the target's formats`
- `paste 'formulas' shifts formulas and keeps the target's formats`
- `paste 'formats' replaces the target's formats and keeps its contents`
- `paste 'formats' keeps the target's formulas and their values`
- `paste 'formats' leaves the user's selection and merges outside the target alone`
- `paste 'formats' saves a file whose target keeps its formula and other conditional formats`
- `Univer's Paste Special formats keeps the target's formula through the wrapped hook`
- `Undo, Redo, Undo of a formats paste keeps per-word bold and italic`
- `the undo of a formats paste writes no value or formula`
- `an agent's formats paste closes Univer's paste options, whose Format would undo it`
- `a pasted number format recalculates the formulas that read it, and so does its undo`
- `Sheets Paste Special formats keeps the target's formula` (E2E)
- `the paste options popup's Format keeps the target's formula` (E2E)
- `transpose turns source rows into target columns`
- `pastes transposed and refuses Paste Special formats headless`
- `convertToValues waits for a formula result the engine has not computed yet`
- `keeps the first of each row, moves kept rows up and clears the rest`
- `compares only the chosen columns`
- `needs the whole workbook loaded`
- `removes duplicate rows headless and moves the kept rows up`
- `splits one column at the delimiter through the ribbon command`
- `insertCells shifts the neighbours right on the op sheet`
- `deleteCells shifts the cells below up`
- `refuses editor-only ops with the reason and points to the app`
- `groups rows into the outline the save writes, and undoes with the run`
- `hides a column group detail and marks the summary column collapsed`
- `subtotal inserts a total row per group and a grand total`
- `protectWorkbook records the structure lock for the save and undoes with the run`
- `setAllowEditRanges replaces the sheet ranges the save writes`
- `protects and unprotects the workbook structure headless`
- `applies the gallery style as the ribbon does and undoes with the run`
- `applies a gallery cell style headless as its format patches`
- `applies a theme preset for the save and undoes with the run`
- `colors the tab, records it for the save and undoes with the run`
- `colors a sheet tab headless and removes the color`
- `relays the pivot out through the Edit PivotTable path and undoes with the run`
- `refuses a cell outside any pivot and a pivot with report filters`
- `manual mode holds results until calculate, and undo returns to automatic`
- `goalSeek solves the input cell through the dialog solver and undoes with the run`
- `autofitColWidth sends the ribbon's column autofit over whole columns of the op's sheet`
- `autofitRowHeight turns whole rows back to automatic height and undoes with the run`
- `refuses the autofit ops headless: only the editor measures text`
- `sortRange sorts ties on byColumn by the thenBy keys in order`
- `sortRange refuses a thenBy key outside the range or used twice`
- `a large sortRange orders rows by every key, as the per-cell path does`
- `sortRange with thenBy moves row-local formulas with their rows headless`
- `inserts an attached picture through the picture insert and undoes with the run`
- `refuses local paths, URLs and attachments that are not pictures`
- `shared Sheets Send applies real DSL cells and recalculates cross-sheet formulas`
- `Sheets run undo reverts the run while it is the latest change`
- `Sheets run undo reverts a value and a format written to the same cell in one plan`
- `Sheets run undo answers not-latest after a manual edit`
- `Sheets edits apply in a streaming workbook`
- `Sheets invalid DSL leaves model, journal and history unchanged`
- `Sheets inspect, provider changes and reads never save or request a provider`
- `Sheets mount registers the canonical surface without changing manual save behavior`
- `Sheets agent loads on first use and shares that load between requests`
- `Sheets agent reports a load failure and retries on the next request`
- `closing Sheets during an agent load prevents the pending launch`
- `manual sheet insertion stays undoable before the first AI request`
- `create_document opens the sheet as a new unsaved CSV tab`
- `imports every sheet of the attached spreadsheets and undoes with the run`
- `chosen indexes refuse a non-spreadsheet attachment without opening anything`
- `a locked workbook structure refuses the merge before reading or importing`
- Chromium `the dock merges attached spreadsheets into the open workbook`
- Chromium `editor operations an AI run applies survive Save As and reopening`
- Chromium `an AI run edits a saved pivot table and the new layout survives reopening`
- `formatRange aligns right and a null alignment clears it`
- `a plan that fails part-way leaves the workbook unchanged and says so`
- `a failed plan drops the table it added, so the name and range are free again`
- `undoing addTable drops the table from the save`
- `addTable over the sheet auto-filter is refused with the workbook unchanged`
- `setFilter over a table and criteria on a table's filter are refused`
- `formulas inside the deleted rows do not block the deletion`
- `rows a filter hides stay, so formulas that read only them do not block the deletion`
- `a batch that would be refused is not asked about`
- `the dock prompt asks for the destructive change before preparing it`
- `reads a range past the data extent as its part inside, not as an error`
- `answers an empty result for a range wholly outside the extent or an empty sheet`
- `the dock prompt is the workbook guidance: citations, no scratch cells, asking, scope`
- `sums only the rows whose criteria cell matches, across file cells, fills and edits`
- `filters the demo workbook the same way`
- `stops with a clear error when it runs past its time limit`
- `passes a where criterion on and names it in the output`
- `blocks $op on the source sheet of a PivotTable, which the save refuses`
- `a run continued under the same id undoes all its edits in one step`
