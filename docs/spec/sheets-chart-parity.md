<!-- SPDX-License-Identifier: Apache-2.0 -->

# Sheets chart action parity evidence

Quick Layout currently has XML-writer and chart-state unit coverage, but the
original audit line 214 has no test joining the actual ribbon action to the
production visual edit handler, Undo history, and saved package. This block
joins those existing functions without extracting App or changing chrome.

Acceptance criteria:

- `draws the imported December point red as Excel does`: bar and column fills use
  the point's `c:dPt` colour when present, otherwise the series colour.
- `draws the imported Online series as a smooth curve through its markers`:
  fixture 20's `c:smooth` curves only Online, preserving straight series and gaps.
- `imports_scatter_trendline_label_flags_from_excel_fixture`: import preserves
  `dispEq` and `dispRSqr` independently, including false and absent values.
- `draws the scatter linear trendline with Excel equation and R squared`:
  fixture 20 fits numeric X values over their data range and shows Excel's
  `y = 0.7266x + 4.0516` and `R² = 0.9351` (Office PDF, page 1).
- Quick Layout 1 through 4 applies the requested legend and labels to an axis
  chart, preserving its title, series, and unrelated package parts.
- Quick Layout 1 through 4 uses category/percentage labels for a pie chart.
- Quick Layout 1 through 4 leaves existing labels untouched when the host marks
  a chart family as not supporting labels.
- Each Quick Layout change undoes and redoes the complete chart edit in one
  native history step, including the resulting saved chart XML.
- Quick Layout with no selected chart changes neither the journal, cell model,
  existing content history, nor saved chart XML.

The tests create an actual XLSX chart through the existing package writer,
invoke `handleRibbonCommand` with `applyChartEdit` as its real handler, inspect
the actual journal, use real Univer Undo/Redo, then reopen the produced ZIP and
inspect the chart XML. Rendering callbacks are inert because this boundary
tests persisted data. It does not exercise App selection/dirty capture, chart
rendering, browser context menus, the disabled widget at audit line 216, or the
full App Save/Open lifecycle. A no-selection action guard is recorded separately
and does not retire the disabled-widget audit row.

Evidence: `apps/sheets/tests/chart-layout-parity.test.ts` (17 cases) passes on
the current tree without production changes. The original Codex branch left
this spec uncommitted and without tests; the tests were written when the spec
was ported.

Select Data edits only the series renamed or repointed. It replaces the set on add,
remove or reorder. For single plots and combos, the panel, Switch Row/Column and
the replacement read names, categories and values at their current addresses.
Links follow sheet renames, moved cells and Undo, including moves after the edit.
When a source column goes, a replacement keeps its cached data as literals.
Both edits use
`@gladoffice/sheets-core/chart-series`, which the assistant's and the CLI's
`editChart.seriesData` share. Switch Row/Column and `editChart.switchRowColumn` preserve
the plot and value axis of each position in a bar and line combo (sheets-agent.md, Chart
series). Acceptance in `editor-ops-objects.test.ts` includes
`the assistant switches an added combo with undo and redo`. Other acceptance tests
are `Select Data renames one combo series without unlinking the other headers` in
`sheets-panels.test.ts` and `a cell edit follows a combo series moved across plots`
in `xlsx-chart.test.ts`.

Acceptance in `chart-moves.test.ts` includes
`Select Data follows an inserted row in a combo and a single plot`,
`Select Data follows a renamed sheet in a combo and a single plot` and
`Switch Row/Column reads the edited headers of a single plot`.

Fixture 20 rendering is covered by native import and SVG unit tests in
`visuals/tests.rs` and `chart-blank-points.test.ts`. Other trendline types,
trendline legend entries and scatter-series smoothing are outside this correction. A scatter point whose
x is no number is left out, as in the other editors; when no x is a number the points are counted from 1
(`leaves out a scatter point whose x is no number, and counts the points when none is one`).
