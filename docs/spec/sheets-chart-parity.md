<!-- SPDX-License-Identifier: Apache-2.0 -->

# Sheets chart action parity evidence

Quick Layout currently has XML-writer and chart-state unit coverage, but the
original audit line 214 has no test joining the actual ribbon action to the
production visual edit handler, Undo history, and saved package. This block
joins those existing functions without extracting App or changing chrome.

Acceptance criteria:

- `draws the imported December point red as Excel does`: bar and column fills use
  the point's `c:dPt` colour when present, otherwise the series colour.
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

Remaining Excel comparison issue (fixture 20): `LineChart` ignores series smoothing,
and `ScatterChart` omits the linear trendline and its equation/R². Sheets uses
`apps/sheets/src/renderer/WorkbookVisuals.tsx`, separate from Slides' chart renderer.
Completing both requires curve generation, regression over numeric X coordinates,
and carrying `dispEq`/`dispRSqr` through the import model; deferred to keep the
conditional-format and point-colour patch below the requested change limit.
