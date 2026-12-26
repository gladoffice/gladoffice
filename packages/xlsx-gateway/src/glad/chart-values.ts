// SPDX-License-Identifier: Apache-2.0
// The blank cells of a chart's range: the model holds 0 for them and names them in `blanks`; the
// file leaves the point out, as Excel does, and its dispBlanksAs says how they plot
// (docs/spec/sheets-agent.md, Chart series). Text is 0 in Excel too; a formula error is a gap, as
// the reader of a file's stored points has it.

import type { ChartSeriesVisualState } from '../domain/chart-visual'

export const canTranspose = (categories = 0) => categories > 0 && categories <= 24

export function seriesPlot(series: Pick<ChartSeriesVisualState, 'plot' | 'secondaryAxis'>) {
  const { plot, secondaryAxis } = series
  return secondaryAxis !== undefined && (plot === 'barChart' || plot === 'lineChart')
    ? ({ plot, secondaryAxis } as const)
    : {}
}

const isGap = (cell: unknown): boolean =>
  cell === null ||
  cell === undefined ||
  (typeof cell === 'string' && /^#(?:N\/A|[A-Z\d/]+[!?])$/.test(cell))

/** `{ blanks }` for the empty and failed cells of `cells`, nothing when there is none. */
export function blanksOf(cells: readonly unknown[]): { blanks?: number[] } {
  const blanks = cells.flatMap((cell, at) => (isGap(cell) ? [at] : []))
  return blanks.length > 0 ? { blanks } : {}
}

export function numPoints(values: readonly number[], blanks: readonly number[] = []): string {
  const gaps = new Set(blanks)
  return values
    .map((value, at) => (gaps.has(at) ? '' : `<c:pt idx="${at}"><c:v>${value}</c:v></c:pt>`))
    .join('')
}
