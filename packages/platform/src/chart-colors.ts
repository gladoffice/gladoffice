// SPDX-License-Identifier: Apache-2.0
/**
 * The colours of a chart in every op and spec (docs/spec/agent-editors.md, Chart colours): one
 * field, `colors`, with one meaning. The older names of each editor are read as the same field.
 */

/** A list, repeated when it is shorter than the chart; or single ones by 0-based index. */
export type ChartColors = readonly string[] | Readonly<Record<string, string>>

export const CHART_COLOR_ALIASES = {
  colorScheme: 'colors',
  palette: 'colors',
  seriesColors: 'colors',
} as const

/** The values of `colors` when it has the right form, else undefined; each editor checks the values. */
export function chartColorValues(value: unknown): unknown[] | undefined {
  if (!value || typeof value !== 'object') return undefined
  if (!Array.isArray(value) && !Object.keys(value).every((k) => /^\d{1,3}$/.test(k)))
    return undefined
  const all = Object.values(value)
  return all.length ? all : undefined
}

/** The colour of series `i`, or of slice `i` of a pie or doughnut. */
export const chartColorAt = (colors: ChartColors, i: number): string | undefined =>
  Array.isArray(colors) ? colors[i % colors.length] : (colors as Record<string, string>)[i]
