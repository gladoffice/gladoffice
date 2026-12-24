// SPDX-License-Identifier: Apache-2.0
// The texts of the Edit data dialog (docs/spec/editors/design-objects.md, Charts), read and
// shown as the Region writes them; apart from data.ts, which the editor opens with.
import { readTypedNumber, typedNumberText } from '@gladoffice/platform/typed-number'
import type { ChartData } from '../types'
import { isPie } from './data'

/** a category as its field shows it: a scatter chart's are its x values */
export const categoryText = (chart: ChartData, category: string): string =>
  chart.type === 'scatter' && category.trim() && Number.isFinite(+category)
    ? typedNumberText(+category)
    : category

/** a typed or pasted category; null for a scatter chart's x that is no number */
export const readCategory = (chart: ChartData, text: string): string | null =>
  chart.type === 'scatter' && text.trim() ? (readTypedNumber(text)?.toString() ?? null) : text

/**
 * Paste data (docs/spec/conversions.md, Slides and Design): a pasted grid replaces the
 * data, its first row naming the series and its first column the categories. A series
 * keeps its colour and plot by position; a pie keeps the first. Gives how many cells were
 * left empty as they hold no number, null when the grid is smaller than two by two.
 */
export function fillChartData(chart: ChartData, grid: string[][]): number | null {
  const cols = Math.max(0, ...grid.map((row) => row.length))
  if (grid.length < 2 || cols < 2) return null
  const body = grid.slice(1)
  const categories = body.map((row) => readCategory(chart, row[0] ?? ''))
  chart.categories = categories.map((category) => category ?? '')
  let unread = categories.filter((category) => category === null).length
  chart.series = Array.from({ length: isPie(chart.type) ? 1 : cols - 1 }, (_, j) => {
    const { pointColors, ...kept } = chart.series[j] ?? { name: '', values: [] }
    return {
      ...kept,
      ...(pointColors ? { pointColors: body.map((_, i) => pointColors[i] ?? null) } : {}),
      name: grid[0]![j + 1] ?? '',
      values: body.map((row) => {
        const text = row[j + 1] ?? ''
        const value = readTypedNumber(text)
        if (value === null && text.trim()) unread++
        return value
      }),
    }
  })
  return unread
}
