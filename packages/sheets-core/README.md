<!-- SPDX-License-Identifier: Apache-2.0 -->

# Sheets core

`@gladoffice/sheets-core` holds the grid-free spreadsheet rules that the Sheets editor
(`apps/sheets`) and the CLI (`packages/cli`, `gladoffice sheet apply`) share, so the two write
the same file. It is a core package ([architecture.md](../../docs/spec/architecture.md),
Environment-free core packages): no browser global, no UI framework. GladOffice code lives
here rather than in the upstream engine `packages/xlsx-gateway`, which it builds on.

## API

The entries that matter; `package.json` lists them all.

`@gladoffice/sheets-core/accessibility` ([document-accessibility.md](../../docs/spec/document-accessibility.md),
Part E) is the accessibility check of a workbook; `workbook-texts` and `workbook-compares`
([translate-document.md](../../docs/spec/translate-document.md), Workbooks) give the texts a translation
changes and those it must leave; `region-formats` and `region-input`
([spreadsheet.md](../../docs/spec/editors/spreadsheet.md), Region formats) follow the Region; `chart-series`
and `data-validation` are those two ops.

`@gladoffice/sheets-core/op-catalog` defines Sheets op names and their aliases for the CLI
and the in-app agent. `toEngineSheetOp` maps a public op to the workbook DSL for validation
and execution.

`@gladoffice/sheets-core/cf-scale-rules` ([sheets-agent.md](../../docs/spec/sheets-agent.md),
Icon sets and thresholds):

- `cfScaleRule(rule)`: an `addConditionalFormat` color scale, data bar or icon set as the
  conditional-format rule model the editor installs and `xlsx-cf.ts` saves; thresholds default
  as Excel's dialog sets them.
- `iconSetConfigs(iconType, ascending, reverse)`: the editor's best-first icon chain from a
  file's ascending thresholds; the file reader and `cfScaleRule` both use it.
- `defaultIconThresholds(iconSet)`: Excel's even percent split.

`@gladoffice/sheets-core/accessibility` is the workbook checker
([document-accessibility.md](../../docs/spec/document-accessibility.md), Part E). `./workbook-texts`,
`./workbook-compares` and `./formula-reads` are what Translate document reads and writes of a
workbook ([translate-document.md](../../docs/spec/translate-document.md), Workbooks).

`@gladoffice/sheets-core/film-table` ([data-film.md](../../docs/spec/data-film.md), The table):
`filmTable(grid, options)` reads cells as names, periods and a value for each pair, for a chart
film.

The op schema and its threshold checks (`cfThresholdProblem`, `iconCount`) stay with the op
catalog in `xlsx-gateway` (`src/glad/cf-threshold.ts`).

`@gladoffice/sheets-core/outline-subtotal` ([sheets-agent.md](../../docs/spec/sheets-agent.md),
Headless editor ops), used by the editor's Data tools and `sheet apply`:

- `outlineLevelRuns(levelAt, start, end, action)`: Group/Ungroup as runs of new levels (0-7).
- `subtotalGroups(values)`, `subtotalRows(headerRow, groups)`, `subtotalFormula(fn, column,
from, to)`, `SUBTOTAL_FUNCTION`: where Data › Subtotal puts its total rows and what they hold.
- `splitFields(text, delimiter, custom?, treatConsecutiveAsOne?)`: Text to Columns on one cell.

`@gladoffice/sheets-core/chart-axes` ([sheets-agent.md](../../docs/spec/sheets-agent.md), Chart
axes): chart-part writers outside the engine. `chartAxesPatch(chartXml, edit)` applies an
edit's `valueAxis.majorUnit`, `seriesAxis` and `trendlines` (`setMajorUnit`, `setSeriesAxis`,
`setTrendline`); the CLI and the editor's save install it with the engine's
`setChartPartPatch` (`xlsx-gateway/src/glad/chart-patch.ts`). Errors are `ChartAxesError`.

`@gladoffice/sheets-core/json-table` (docs/spec/conversions.md, 6): `jsonTableCsv(text)` reads a
JSON list as the CSV Sheets opens (null when it is not a table), `jsonSavesWhole(text)` says whether
that table may be saved over the file, `sheetRecordsJson(display,
values)` writes a sheet as records, `cellModelValues(cells)` the typed values from the grid's
model; used by Sheets' Save As JSON and the CLI's `convert x.xlsx --to json`.

`@gladoffice/sheets-core/display-text` (the text the grid shows for a stored value), used by the CLI's
`sheet read` CSV export and checks, and by the Sheets fidelity harness (`tools/sheets-fidelity`):

- `displayText(value, format, date1904)`: the value under its number format through
  `formatCellValue` (below), a 1904-system workbook's calendar dates shifted to the 1900 system
  first; text takes only a pattern's text section.
- `formatKind(pattern)`: `date`, `time`, `percent`, `currency`, `grouped`, `general`, `text`…, or `error`
  for a pattern `numfmt` cannot parse.

`@gladoffice/sheets-core/number-format` ([spreadsheet.md](../../docs/spec/editors/spreadsheet.md),
One number formatter for the grid and the text), the formatter the grid's
`apps/sheets/src/renderer/numfmt-fix.ts` and `displayText` share:

- `formatCellValue(pattern, value, { date1904, nbsp })`: the text Excel shows, without the
  grid's width rules.
- `excelNumberText(pattern, value, options)`: the correction where Excel differs from numfmt
  (15 significant digits, decimal rounding, numeral shapes, Japanese eras, system date and time,
  Chinese numerals), null when numfmt is right; `formatPattern` is numfmt's own text.
- Helpers: `fixedDecimalText`, `decimalRoundForPattern`, `hostLocalePattern`,
  `dropEmptyCurrency`, `patternSections`, `patternType`, `isCalendarDatePattern`,
  `DATE_1904_OFFSET`; `numfmt-dbnum`'s `chineseNumerals`.

`@gladoffice/sheets-core/number-format-ids`, used by the CLI's sheet check and Sheets' pivot
reader: `builtinNumberFormat(id)` (Excel's built-in ids), `stylesNumberFormats(stylesXml)` (the
`<numFmt>` entries by id) and `unescapeXml`.

`@gladoffice/sheets-core/formula-functions`, used by the editor's keep-the-cached-value rule
(`univer-sync/formula-cache.ts`) and by the harness: `extractFunctionNames(formula)` lists the
functions a formula calls, canonical and deduplicated (`_xlfn.` and `_xlws.` markers stripped; names
inside strings, quoted sheet names and bracketed references skipped), and `canonicalFunctionName`.

`@gladoffice/sheets-core/table-edits` ([sheets-agent.md](../../docs/spec/sheets-agent.md), A
file's own tables, shapes and visuals), used by the editor's assistant (`workbook-ops.ts`) and
`sheet apply`: `tableRowsInsert`, `tableRowsDelete`, `tableColumnsInsert` and
`tableColumnsDelete` place a table row or column edit (the sheet index, the table's new area,
whether it appends past the table's end; `TableEditError` when it would leave the table
without data or columns), and `newColumnNames(name, count)` names new columns.

`@gladoffice/sheets-core/filter-conditions` ([sheets-agent.md](../../docs/spec/sheets-agent.md),
Filter by condition), used by the editor's `set_filter_criteria` and `sheet apply`:
`customFilters(conditions)` is the op's conditions as the custom filters the editor applies and
the gateway saves; `customFiltersMatch(customs, value)` keeps a row as the editor's filter does.

`@gladoffice/sheets-core/sheet-filters`
([spreadsheet-screen.md](../../docs/spec/editors/spreadsheet-screen.md), The filters of a sheet and
its tables), used by the editor and `sheet apply`: `filterFor(filters, { tableName, column })` is the
filter an op means, `fileCriteria(xml)` the criteria kept as the file writes them, and
`criterionTest(xml, date1904)` the test of a cell under one.

`@gladoffice/sheets-core/workbook-html` ([conversions.md](../../docs/spec/conversions.md), 6):
`workbookHtmlPage` is the standalone page File › Export HTML and `convert --to html` write;
`valuesTable` and `VALUES_TABLE_CSS` are the CLI's tables of displayed text.

## Tests

```bash
bun run --filter @gladoffice/sheets-core test
bun run --filter @gladoffice/sheets-core typecheck
```

## Rules

- Pure functions over plain data: no Univer, no DOM, no Node API.
- Depends only on `@gladoffice/xlsx-gateway` and `numfmt` (already the CLI's and the gateway's); the gateway never imports this package.
