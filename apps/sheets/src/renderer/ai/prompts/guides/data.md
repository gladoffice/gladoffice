# Data tools guide (data)

All operations below are **layout-class**: they can share a batch with content/format operations, but not with structural operations (row/column or sheet insertion/deletion). They all work only on imported real xlsx files; once applied they are recorded in the edit journal and ⌘S saves them into the file.

**Before modifying existing settings, read_sheet_features first**: it reads back the current filter range and column criteria, all conditional formatting rules, data validation rules, defined names, and the shape/image inventory.

## Hyperlinks

- `{op:"setHyperlink", sheetId, address:"B2", target:"https://example.com"}` — target can also be an in-workbook reference "Sheet1!A1" (# is added automatically); bare domains get https:// prepended automatically.
- `{op:"setHyperlink", sheetId, address, target:null}` — removes the link (and clears the link styling).
- Setting a link gives the cell blue underlined styling; the cell content is unchanged.

## AutoFilter

- `{op:"setFilter", sheetId, range:"A1:D100"}` — creates an AutoFilter on the range (the sheet's existing filter is replaced); the first row of range is the filter header. In a table it covers the whole table and clears its criteria.
- `{op:"clearFilter", sheetId, tableName?}` — removes the sheet's AutoFilter; a table's filter stays on without criteria.
- `{op:"reapplyFilter", sheetId, tableName?}` — filters again after cells changed (every filter of the sheet without tableName).
- `{op:"setFilterCriteria", sheetId, column:"B", values:["East","South"], tableName?}` — tableName picks the table where several filters have the column; checkbox-style column criteria: rows whose **displayed cell text** is in values stay visible, other rows are hidden. Requires an existing AutoFilter on the sheet. values:null clears the column's criteria.
- `{op:"setFilterCriteria", sheetId, column:"C", conditions:{filters:[{operator:"greaterThan", value:"100"}]}}` — Advanced Filter: rows meeting one or two conditions (equal (wildcards * ?), notEqual, greaterThan, greaterThanOrEqual, lessThan, lessThanOrEqual; comparisons need numbers) stay visible; and:true needs both, else either. Give values or conditions, not both.
- read_range the column first to see which values actually exist before writing values; text must match verbatim.

## Conditional formatting

`{op:"addConditionalFormat", sheetId, range, rule}` — rule discriminated by kind:

- `{kind:"number", operator:"greaterThan"|"greaterThanOrEqual"|"lessThan"|"lessThanOrEqual"|"equal"|"notEqual"|"between"|"notBetween", value, value2?, format}` — between/notBetween require value2
- `{kind:"text", operator:"contains"|"notContains"|"beginsWith"|"endsWith", text, format}`
- `{kind:"blank", blank:true|false, format}` — true highlights blank cells, false highlights non-blank
- `{kind:"duplicate", unique?, format}` — highlights duplicate values by default; unique:true highlights unique values instead
- `{kind:"top10", rank:10, percent?, bottom?, format}`
- `{kind:"formula", formula:"=B2>100", format}` — formula starts with =, written with relative references anchored at the range's top-left cell
- `{kind:"colorScale", minColor:"#63BE7B", midColor?, maxColor:"#F8696B", min?, mid?, max?}` — color scale (no format field)
- `{kind:"dataBar", color?, min?, max?}` — data bar (no format field)
- `{kind:"iconSet", icons:"3TrafficLights1", thresholds?, reverse?, showValue?}` — icon set (no format field); icons is one of 3Arrows, 3ArrowsGray, 3Flags, 3TrafficLights1, 3TrafficLights2, 3Signs, 3Symbols, 3Symbols2, 4Arrows, 4ArrowsGray, 4RedToBlack, 4Rating, 4TrafficLights, 5Arrows, 5ArrowsGray, 5Quarters, 5Rating; thresholds has one entry per icon above the lowest, ascending (default an even percent split), each `{type, value, gte?}`; reverse flips the icon order; showValue:false shows icons only

Thresholds (min/mid/max and icon thresholds): `{type:"min"|"max"|"num"|"percent"|"percentile"|"formula", value?}` — num a number, percent and percentile 0-100, formula "=…"; min only as min, max only as max, neither in an icon set. Defaults: min → lowest value, mid → 50th percentile, max → highest value.

format: `{fillColor?, fontColor?, bold?, italic?}` with at least one property. Highlight colors follow the low-saturation principle (light background, dark text), e.g. red #FFC7CE/#9C0006, green #C6EFCE/#006100, yellow #FFEB9C/#9C6500.

`{op:"clearConditionalFormats", sheetId}` — clears **all** conditional formatting rules on the sheet (including ones that came with the file); confirm with the user before doing this.

`{op:"clearConditionalFormats", sheetId, range}` — deletes every rule that touches the range, each with all its ranges; the other rules stay. It cannot edit one rule: tell the user which rules it deletes before using it.

## Data validation

`{op:"setDataValidation", sheetId, range, validation}` — validation discriminated by kind:

- `{kind:"list", values:["Yes","No"], showDropdown?}` — dropdown list (≤100 items)
- `{kind:"listRef", range:"H1:H20", showDropdown?}` — dropdown options taken from a cell range's values
- `{kind:"number", integer?, operator, value, value2?}` — operator `between`, `notBetween`, `equal`, `notEqual`, `greaterThan`, `greaterThanOrEqual`, `lessThan`, `lessThanOrEqual`; value2 only and always with between / notBetween; `integer:true` = whole numbers
- `{kind:"date", operator, value:"2026-01-01", value2?}` — ISO dates
- `{kind:"textLength", operator, value, value2?}` — the number of characters
- `{kind:"numberBetween", min, max}`, `{kind:"dateBetween", start, end}` — shorthands for between
- `{kind:"checkbox"}`
- `{kind:"formula", formula:"=LEN(A1)<=10"}`
- `{kind:"any"}` — any value, for an input message alone
- Every kind also takes the dialog's other tabs: `ignoreBlank` (default true), `inputTitle`, `inputMessage` (shown while the cell is selected), `errorStyle` `stop` (default, refuses), `warning` or `information` (let the entry in), `errorTitle`, `errorMessage`
- `validation:null` — clears validation rules on the range

## Notes

- `{op:"setNote", sheetId, address:"B2", text:"This figure includes tax"}` — adds/edits a cell note (yellow sticky, shown on hover).
- `{op:"setNote", sheetId, address, text:null}` — deletes the note.
- Saved as Excel legacy comments; visible in Excel when hovering the cell. Read existing notes with read_sheet_features first.

## Pivot tables

- `{op:"addPivot", sheetId, sourceRange, targetCell, rowFields, columnField?, values:[{field, agg, showDataAs?}]}` — **creates a native pivot table** (real OOXML, interactive and refreshable when opened in Excel); rowFields supports 1–8 levels of row grouping, showDataAs supports percent-of-total/row/column. Usage and limits in the `pivot` guide.
- `{op:"refreshPivot", sheetId}` — **recomputes all pivot tables on the sheet**: using the layout recorded in the file, recomputes the data area from current source data and writes it back (on save it also makes Excel rebuild the cache when the file is opened). Use it after the source data has changed to bring pivot results up to date.
- If refresh finds **new category members** in the source data, the layout grows automatically (new members appended, output region expanded — the growth area must be empty); moved field columns, renamed headers, or pivots using calculated fields/grouping/value filters still fail with an explicit error (suggest the user refresh in Excel in that case).
- read_sheet_features lists each pivot table's row/column/value fields, source range, and whether it is recomputable.
- `{op:"editPivot", sheetId, cell, rowFields, columnField?, values, groupings?, filters?}` — changes an existing pivot table's layout (see the pivot guide); `{op:"deletePivot", sheetId, cell}` deletes one with its cells; the output region is otherwise read-only (direct AI writes are rejected).
- When the data is irregular, live formulas are needed for further computation, or addPivot limits are exceeded, fall back to a **formula aggregation table** (SUMIFS/COUNTIFS, see the pivot guide's fallback plan).
- Summary tables follow the formatting guide's table style rules (headers, alignment, total rows).

## Defined names

- `{op:"addDefinedName", name:"SalesRegion", ref:"Sheet1!$A$1:$B$10"}` — name starts with a letter/underscore; ref is an A1 reference (absolute $ references recommended) or a constant.
- `{op:"deleteDefinedName", name}` — deletes the name (formula text referencing it is untouched, but those formulas will turn into #NAME? — confirm no formulas use it before deleting).

## Cleaning data

These rewrite cells, so like content operations they cannot share a batch with structural operations.

- `{op:"removeDuplicates", sheetId, range:"A1:F500", hasHeader?, columns?:["A","C"]}` — Data › Remove Duplicates: keeps the first occurrence of each row (text compared case-insensitively), moves the kept rows up and clears the rows left over. `columns` (letters inside range) limits which columns decide a duplicate; whole rows are kept or removed either way. Values move with their type; formats stay in place; a formula in a moved row lands as its computed value. The result says how many rows went. Needs the whole workbook loaded.
- `{op:"textToColumns", sheetId, range:"A2:A500", delimiter:"comma"|"semicolon"|"space"|"tab"|"custom", custom?:"|", treatConsecutiveAsOne?}` — Data › Text to Columns on ONE column: each cell's text splits at the delimiter into that cell and the cells to its right, **overwriting** them — read the columns to the right first and insertCols if they hold data. A blank cell, or text without the delimiter, stays as it is; numeric fields land as numbers. `custom` is one character. Needs the whole workbook loaded.
- `{op:"subtotal", sheetId, range:"A1:D200", groupBy:"A", columns:["C","D"], function:"sum"|"count"|"average"}` — Data › Subtotal: range's first row holds headers and the data must be **sorted by groupBy** first (sortRange). At each change of the groupBy value a row is inserted below the group with "<value> Total" and a `SUBTOTAL` formula per column, then a "Grand Total" row at the end (SUBTOTAL skips the nested totals). It inserts rows, so it is **structural** (its own batch; addresses below move). At most 200 groups; needs the whole workbook loaded; not on sheets with a pivot table.

## Calculation and What-If

- `{op:"goalSeek", sheetId, setCell:"B10", toValue:1000, byCell:"B2"}` — Data › What-If Analysis › Goal Seek: changes `byCell` (a number or empty, on the same sheet) until the formula in `setCell` reaches `toValue` (within 0.001, at most 100 steps). The result reports the value found; with no solution `byCell` keeps its value and the op fails. Needs the whole workbook loaded with live formulas.
- `{op:"setCalculationMode", mode:"automatic"|"manual"}` — Formulas › Calculation Options for this session (not saved in the file). In manual mode formulas recalculate only on `{op:"calculate"}` (Calculate Now) or `{op:"calculate", sheetId}` (Calculate Sheet) — calculate before reading results back. Switching back to automatic recalculates.
