<!-- SPDX-License-Identifier: Apache-2.0 -->

# Sheets core

`@gladoffice/sheets-core` holds the grid-free spreadsheet rules that the Sheets editor
(`apps/sheets`) and the CLI (`packages/cli`, `gladoffice sheet apply`) share, so the two write
the same file. It is a core package ([architecture.md](../../docs/spec/architecture.md),
Environment-free core packages): no browser global, no UI framework. GladOffice code lives
here rather than in the upstream engine `packages/xlsx-gateway`, which it builds on.

## API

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

The op schema and its threshold checks (`cfThresholdProblem`, `iconCount`) stay with the op
catalog in `xlsx-gateway/src/domain/workbook-dsl.ts`.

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
`setChartPartPatch` (`xlsx-gateway/src/gateway/xlsx-chart.ts`). Errors are `ChartAxesError`.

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

`@gladoffice/sheets-core/formula-functions`, used by the editor's keep-the-cached-value rule
(`univer-sync/formula-cache.ts`) and by the harness: `extractFunctionNames(formula)` lists the
functions a formula calls, canonical and deduplicated (`_xlfn.` and `_xlws.` markers stripped; names
inside strings, quoted sheet names and bracketed references skipped), and `canonicalFunctionName`.

`@gladoffice/sheets-core/array-formulas`, used by the editor's formula-result pass on save
(`apps/sheets/src/web/formula-cache.ts`): `arrayFormulasAsValues(worksheetXml)` turns every
array and data-table formula cell into its stored value before IronCalc evaluates the workbook
(IronCalc evaluates no arrays and reads a dynamic-array formula with implicit intersection), and
one that stores no value (no `<v>`, `<v/>` or `<v></v>`) into `#NAME?`, which is never cached; a
worksheet without one comes back unchanged. The CLI does not use it: it recomputes no formula of
a workbook that holds an array formula (`packages/cli`, `array_formulas_not_recomputed`).

## Tests

```bash
bun run --filter @gladoffice/sheets-core test
bun run --filter @gladoffice/sheets-core typecheck
```

## Rules

- Pure functions over plain data: no Univer, no DOM, no Node API.
- Depends only on `@gladoffice/xlsx-gateway` and `numfmt` (already the CLI's and the gateway's); the gateway never imports this package.
