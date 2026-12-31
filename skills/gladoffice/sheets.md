<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->

# Excel workbooks (`sheet`)

Part of the gladoffice skill: read [SKILL.md](SKILL.md) first for the loop, `guide` and the path rules.

The domain: `sheet` (.xlsx, and .gladsheet, a workbook kept in git as text files: `convert book.xlsx --to gladsheet [--folder]`; merges are plain git, a conflict resolved in the `.gst` lines, then `gladoffice gladsheet check`, whose review issues name the rows and formulas to check before `--reviewed` clears them).

## Commands

- `gladoffice create --type xlsx --from <data.csv | table.json> [--header] [--decimal ,] --out <path>`: New workbook from CSV or a 2-D array / `{sheets:[{name,rows}]}`; `"=..."` cells are formulas, a `{"date":"2026-01-15"}` cell is a date (a date as text stays text); `--header` freezes row 1 and filters the range
- `gladoffice sheet read <xlsx> [--sheet name] [--range A1:D20] [--cols A,C:E] [--max-rows n] [--where formula|error|empty|number|text] [--stats] [--formats] [--texts]` / `gladoffice sheet apply <xlsx> --ops <file> | --cells <file>` / `gladoffice sheet check <xlsx>`: Read a range plus `features` (panes, filter, charts, pictures and shapes, tables, rule counts for the sheet; merges and links in the range; `--formats` adds cell formats, widths, heights); keep the output small with `--cols`, `--max-rows` (`rowsShown` / `rowsTotal` and a `note` with the `--range` to continue), `--where` (only cells of one kind as `{ref, value, formula}`) or `--stats` (counts, used range and the sheet list, no cells); `--texts` instead lists every text with an id, to translate and write back with the op `writeTexts`; edit with the workbook DSL or by cell address; `check` lists formula errors, references to missing sheets, broken defined names, chart ranges off the data, `###` columns (with a `setColWidth` suggestion), placeholder text, stray text in numeric columns (`mixed_types`), numbers stored as text (`text_numbers`) and existing rules

## Which command

| Task                                                       | Command path                                                                                                               | Not for                                                  |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| A workbook from data                                       | `create --type xlsx --from data.csv \| table.json` → `sheet apply --ops` for formats/charts → `sheet check` → `sheet read` | one cell fix in an existing file (`sheet apply --cells`) |
| Edit cells, formats, charts, rules of an existing workbook | `sheet read` → `guide sheets <op>` → `sheet apply --ops` → `sheet check` → `sheet read`                                    | `refreshPivot` (refused: needs the editor)               |

## Behaviour to know

- **Excel (`sheet`)**: ops run in order, each seeing the previous result: after `insertRows`/`deleteCols` the following ops address the shifted grid, a sheet added or renamed earlier in the batch is addressed by its new name; rules, links, notes, filters and visuals must come after any row/column op on their sheet, and defined-name ops cannot share a batch with sheet or row/column ops. `setCell` with a string starting with `=` writes a formula; `type: "text"` keeps it literal text. `--cells` `style` takes the same object as `formatRange.format`. Colors are `#RRGGBB` or theme slots (`"accent1"`, `"accent1+40%"`, `"dk2-25%"` or `{theme, tint}`). `sheet read` returns raw values (0.25, serial dates) and formulas separately; `convert --to csv` returns the displayed text, UTF-8 with BOM, CRLF line ends, active sheet unless `--sheet`. `create --from x.csv`: a `sep=;` first line is honoured, ISO dates become real dates, `--decimal ,` reads `1.234,5` as 1234.5. A workbook `create` makes, or a conversion to .xlsx, stores the engine's formula results (`detail.engine_values` counts them); an existing workbook never gets one: a batch that changes values, formulas, rows, columns, sheets, names, tables, pivots, filters or links leaves every formula without its stored result and marks the workbook to recalculate on open; a batch of styles or metadata only keeps every stored result. `sheet read` computes formulas without a stored result. Formulas a batch writes are checked with the workbook engine: functions it cannot evaluate (FILTER, SORT, UNIQUE, …) are named in the `formulas_not_cached` warning, and a manual-calculation workbook gets `manual_calculation`. The engine is not Excel: it answers `#VALUE!` for 3D references (`SUM(Sheet1:Sheet3!B2)`) and for `OFFSET` with a negative height or width, `#REF!` for `INDIRECT` of a defined name and for a quoted reference to another workbook, `#NAME?` for `AGGREGATE`, `GETPIVOTDATA`, `GROUPBY`, the `FORECAST.ETS` family, the `CUBE` functions, `WEBSERVICE` and `RTD`, and it calculates dates in the 1900 system in a 1904 workbook. Do not report such a cell as a mistake in the user's file: Excel and the GladOffice Sheets editor calculate them (the CLI README's "Formula engine limits" lists the cases).
- `addPivot` writes the pivot's cells at `targetCell` plus a native pivot Excel refreshes; `addSparkline` writes one in-cell sparkline per data row (at most 200 rows per op); `convertToValues` replaces formulas with the values the workbook engine computes. Excel ops that still need the live editor (`refreshPivot`, edits to session-created tables and shapes) answer `unavailable` with `detail.needs: "app"` and `run_in: "live_tab_execute"`: run them in the open workbook tab.

## Pitfalls

| Pitfall                                                                                       | Rule                                                            |
| --------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `sheet apply` addresses sheets by the **current tab name in the file**, spelled as in the tab | `sheet_not_found` carries `detail.sheets` and a `did you mean`. |

## Reading a workbook

- xlsx: `gladoffice convert file.xlsx --to csv --sheet <name> --out file.csv` for a whole sheet as displayed text (`--region DE` shows, and for a CSV input reads, dates and numbers as that region writes them; `--delimiter comma|semicolon|tab` pins where a CSV input splits, `--decimal point|comma` its decimal separator), or `gladoffice sheet read file.xlsx --range A1:H200 --json` for raw values (without `--range` it stops at 500 rows and 100 columns, says `truncated: true` and gives the ranges to continue in `note`; `--stats` first to size a workbook, `--cols`/`--max-rows` to page through a wide or long sheet, `--where formula` for the formulas alone).

## Before you say "done"

Three lines per artifact, every time:

| Artifact | 1. Check                                                                                                                       | 2. Re-read                                                  | 3. Report                                       |
| -------- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- | ----------------------------------------------- |
| Workbook | `sheet check book.xlsx --json` → no `formula_error`, `missing_sheet_ref`, `number_overflow` (apply the `setColWidth` suggests) | `sheet read book.xlsx --json`: values where you expect them | The `.xlsx` path; name uncached formulas if any |

## Example

Workbook with formulas, then a formatted header:

```
echo '[["item","qty","price"],["Apple",2,1.5],["Total","=SUM(B2:B2)",""]]' > table.json
gladoffice create --type xlsx --from table.json --out sales.xlsx
echo '[{"op":"formatRange","range":"A1:C1","format":{"bold":true,"fillColor":"#FFFF00"}}]' | gladoffice sheet apply sales.xlsx --ops - --json
```
