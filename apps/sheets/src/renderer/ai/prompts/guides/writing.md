# Content writing guide (writing)

## Operation definitions

- `{op:"setCell", sheetId, address:"B2", value}` — writes a single value (string/number/boolean/null). A string is read as en-US whatever the user's region ("1.5" is a number, "1,5" a text); send numbers as JSON numbers. Optional `expectedValue` for concurrency protection.
- `{op:"setFormula", sheetId, address, formula:"=SUM(A1:A10)"}` — writes a formula, must start with =. Optional `expectedFormula`.
- `{op:"clearCell", sheetId, address}` — clears a single cell.
- `{op:"setRange", sheetId, start:"B2", values:[[row1], [row2], …]}` — bulk write: a 2D array laid out by rows, spreading right and down from start. **values must be rectangular — every row the same length** (use null for a cell to clear; a shorter row would silently leave stale content behind). Instead of start you may pass `range:"B2:D5"`, whose size must exactly match values. **Strings starting with = are written as formulas.** Always use setRange for contiguous regions; never split them into many setCell ops.
- **When rewriting rows of an existing table, cover the full row span**: values rows should span all of the table's columns (or the write should be paired with clearRange for the leftover cells) so no stale fragments from the old content survive next to the new one.
- `{op:"fillRange", sheetId, source:"B2", target:"B2:B88588", sourceSheetId?}` — fill/copy, Excel's fill handle as one operation: the source block's values **and formulas** tile across the target. Relative references shift per copy (=A2+1 filled down becomes =A3+1, =A4+1, …); `$`-anchored axes stay pinned. **This is THE way to fill a formula or pattern down a whole column** — one small op instead of spelling out thousands of setRange rows. Rules: write/verify the source cell(s) first, then fill; source ≤ 2000 cells; target up to **200,000 cells** and each dimension a whole multiple of the source's; an overlapping source must sit at the target's top-left (fill-down/right includes the source as the first tile); `sourceSheetId` lets the source live on another sheet (copy header rows between sheets). Fills of formulas that re-scan a large absolute range per copy (=SUM(B$2:B$88588), lookups against big tables) are rejected — use relative references so each row touches only its own cells.
- `{op:"copyRange", sheetId, source:"A1:F5000", target:"H1", sourceSheetId?, filterColumn?, filterValues?}` — copies one block to one destination exactly once (Excel copy → paste as one operation), values **and formulas**; relative references shift by the block's offset, `$`-anchored axes stay pinned. On large streamed workbooks (cached-value mode) formulas are carried live within the shared engine budget (their referenced file cells are loaded on demand); when the copied formulas' references exceed that budget — or a formula is too expensive to evaluate live — the copy writes the source cells' current values instead and the result notes how many formula cells were frozen and why. `target` is the destination's top-left cell (or a range exactly the source's size). Unlike fillRange there is no tiling and the source may be large — up to **200,000 cells** — so this is THE way to duplicate a big table or move a column's data (source and target must not overlap; `sourceSheetId` copies across sheets).
- **Filtered copy (row extraction)**: with `filterColumn` (an absolute column letter inside the source range) and `filterValues` (1–100 strings), copyRange copies **only the source rows whose cell in that column matches one of the values** (compared as text, trimmed, case-insensitive), compacted at the target with no gaps, as **static values** (formulas are not carried over). `target` must be a single anchor cell. It reads the real file data chunk by chunk, so it works on large streamed workbooks where FILTER-style formulas are rejected. This is THE way to split a big sheet by a column's values: aggregate_range the column first for the distinct values and counts, addSheet each target with `rows` sized to its count (plus header), copy the header row with a plain copyRange, then one filtered copyRange per value with the target anchored below the header. A filter that matches zero rows fails with an error (check the actual cell values); a match count exceeding the target sheet's grid also fails and tells you how many rows were needed.
- **Paste Special**: copyRange takes `paste: "all" | "values" | "formulas" | "formats"` (default `"all"`) and `transpose: true`. `"values"` pastes the computed values only (no formulas; the target keeps its formats), `"formulas"` pastes formulas and constants (target formats kept), `"formats"` pastes the cell formats only (number formats, fonts, fills, borders; the target keeps its contents, and an unformatted source cell resets the target cell's format). `transpose` turns source rows into target columns: give the anchor cell, or a range with rows and columns swapped; each formula shifts by its own cell's move. A filtered copy cannot transpose or paste formats.
- `{op:"moveRange", sheetId, source:"A2:V14", target:"A1", sourceSheetId?}` — moves a block of up to **200,000 cells** to another place or sheet as Excel's cut → paste: formulas, names, rules and charts that read the block follow it on every sheet, and the moved formulas keep reading what they read, so do not rewrite them. Source and target may overlap; what stood at the target is replaced. Merged cells go along and must lie wholly inside the block. Later ops in the batch address the cells as they are after the move; put cell writes and formats that touch the source or target, or formulas that read them, after it. A sheet with a PivotTable, a table's header or totals row moved to another sheet, part of an array formula, and a workbook too large to load fully are refused, and the answer says what to do instead. The emptied rows stay; delete them in a separate batch if the user wants them gone. Never retype a block cell by cell when moveRange or copyRange can carry it.
- `{op:"convertToValues", sheetId, range:"B2:B88588"}` — freezes formulas into their current computed values (Excel's copy → paste-values), up to **200,000 cells**. Only formula cells change; values, text, and formatting stay untouched. Use when the user asks to "remove the formulas but keep the results", or before deleting source data that formulas reference. It reads what the grid holds **now**, so it must not share a batch with ops writing formulas into its range (rejected) — write the formulas in one batch, verify the results, then convert in a follow-up batch.
- `{op:"clearRange", sheetId, range:"A1:C10"}` — clears a rectangular region (up to 200,000 cells — whole columns are fine).

Limit: at most 2000 expanded cell changes per batch — the range-level ops fillRange / copyRange / moveRange / convertToValues / clearRange / findReplace / formatRange are exempt and handle up to 200,000 cells each.

## Formula rules

- **Always leave calculations to formulas** — never compute values yourself and hard-code them; the table should update automatically when source data changes.
- **No array-criteria formulas over large ranges**: formulas where a criteria/lookup function receives a large range as its per-element argument — e.g. the distinct-count idiom `SUMPRODUCT(1/COUNTIF(A2:A88588,A2:A88588))` — evaluate quadratically, would freeze the app, and are rejected. For distinct counts / frequency statistics use the aggregate_range tool and report the answer in text.
- If a reference can be expressed with relative/absolute references ($), don't write a constant.
- Stay consistent with existing conventions: if earlier rows use formulas, new rows use formulas too; if earlier tax amounts are negative, newly filled ones should be negative too.

**Wrong** — computed mentally and hard-coded:

```json
{ "op": "setCell", "sheetId": "s1", "address": "B10", "value": 5000 }
```

**Right** — let the sheet compute it:

```json
{ "op": "setFormula", "sheetId": "s1", "address": "B10", "formula": "=SUM(B2:B9)" }
```

## Share/percentage columns (where the total must be 100%)

- Keep full precision in the cells: use a formula like `=B4/SUM($B$4:$B$8)` — do **not** write rounded constants row by row, which makes the total display 100.1% or 99.9%.
- Rounding belongs to display formatting (formatRange's numberFormat, at least `0.000%`), not to the stored value.

## Values and units

- Ratios/growth rates/shares and other relative values are stored as **decimals in (0,1)** (0.1234 means 12.34%); if the source data is a percent number like 26.64, divide by 100 before writing.
- Keep units, decimal places, and currency symbols consistent within a column; note the unit in the header or title (e.g. "Amount (USD millions)").
- Dates: prefer writing ISO form (2026-07-23) + a number format controlling the display.

## Find & replace (findReplace)

`{op:"findReplace", sheetId, range:"A1:D50", find:"old text", replace:"new text", matchCase?, wholeCell?}`

- Replaces **text values only**: formula cells and numbers are untouched.
- Case-insensitive by default (matchCase:true enables case sensitivity); with wholeCell:true a cell is replaced only when its whole content matches exactly.
- range is required, up to **200,000 cells** (a whole used column is fine). Ranges ≤2000 cells expand into per-cell edits (preview/undo match manual input) and must be loaded first; larger ranges apply as one range-level scan that loads each region itself.
