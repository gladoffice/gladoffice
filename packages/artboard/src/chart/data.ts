// SPDX-License-Identifier: Apache-2.0
// Chart data (docs/spec/editors.md, Charts): palettes, a new chart and its edits.
import type { ChartData, ChartElement, ChartPalette, ChartType } from '../types'
import { LIMITS } from '../export/glad-limits'
import { uid } from '../utils/id'

/** series colours per palette, in order (document colours, not chrome) */
export const CHART_PALETTES: Record<ChartPalette, string[]> = {
  office: ['#4472c4', '#ed7d31', '#a5a5a5', '#ffc000', '#5b9bd5', '#70ad47'],
  blue: ['#1f4e79', '#2e75b6', '#5b9bd5', '#9dc3e6', '#bdd7ee', '#deebf7'],
  warm: ['#c00000', '#ed7d31', '#ffc000', '#f4b183', '#ff9999', '#843c0c'],
  cool: ['#1f4e79', '#00b0f0', '#70ad47', '#00b050', '#7030a0', '#5b9bd5'],
  mono: ['#262626', '#595959', '#7f7f7f', '#a6a6a6', '#bfbfbf', '#d9d9d9'],
}

export const CHART_TYPES: ChartType[] = [
  'column',
  'bar',
  'line',
  'area',
  'pie',
  'doughnut',
  'scatter',
  'radar',
  'combo',
]

/** the types that come in 3-D */
export const has3D = (c: ChartData) =>
  c.type === 'pie' ||
  ((c.type === 'column' || c.type === 'bar') && (c.grouping ?? 'clustered') === 'clustered')

/** pies and doughnuts draw the first series only, one wedge per category */
export const isPie = (type: ChartType) => type === 'pie' || type === 'doughnut'

/** PowerPoint's sample data for a new chart */
export function sampleChart(type: ChartType = 'column'): ChartData {
  if (isPie(type))
    return {
      type,
      categories: ['1st Qtr', '2nd Qtr', '3rd Qtr', '4th Qtr'],
      series: [{ name: 'Sales', values: [8.2, 3.2, 1.4, 1.2] }],
      title: 'Sales',
      legend: 'bottom',
    }
  return {
    type,
    ...(type === 'column' || type === 'bar' ? { grouping: 'clustered' as const } : {}),
    categories:
      type === 'scatter'
        ? ['0.7', '1.8', '2.6']
        : ['Category 1', 'Category 2', 'Category 3', 'Category 4'],
    series:
      type === 'scatter'
        ? [{ name: 'Y-Values', values: [2.7, 3.2, 0.8] }]
        : [
            { name: 'Series 1', values: [4.3, 2.5, 3.5, 4.5] },
            { name: 'Series 2', values: [2.4, 4.4, 1.8, 2.8] },
            { name: 'Series 3', values: [2, 2, 3, 5] },
          ],
    legend: 'bottom',
    gridlines: type !== 'radar',
  }
}

export function createChart(
  opts: { type?: ChartType; x?: number; y?: number; width?: number; height?: number } = {},
): ChartElement {
  return {
    id: uid(),
    type: 'chart',
    x: opts.x ?? 100,
    y: opts.y ?? 100,
    width: opts.width ?? 960,
    height: opts.height ?? 540,
    rotation: 0,
    opacity: 1,
    chart: sampleChart(opts.type),
  }
}

/**
 * Change the chart type, keeping the data: a pie keeps the first series; column and bar
 * keep their grouping, other types have none.
 */
export function changeChartType(chart: ChartData, type: ChartType): void {
  chart.type = type
  if (type === 'column' || type === 'bar') chart.grouping ??= 'clustered'
  else delete chart.grouping
  if (type === 'radar' || isPie(type)) delete chart.gridlines
  if (!has3D(chart)) delete chart.threeD
}

/** Chart elements › Axis titles: a blank title removes it */
export function setAxisTitle(chart: ChartData, axis: 'category' | 'value', title: string): void {
  const titles = { ...chart.axisTitles }
  const v = title.trim()
  if (v) titles[axis] = v
  else delete titles[axis]
  if (titles.category || titles.value) chart.axisTitles = titles
  else delete chart.axisTitles
}

/** Chart colors: a palette recolours every series */
export function setChartPalette(chart: ChartData, palette: ChartPalette): void {
  chart.palette = palette
  for (const s of chart.series) {
    delete s.color
    delete s.pointColors
  }
}

/** Resize the data grid to `rows` categories by `cols` series, keeping what fits. */
export function resizeChartData(chart: ChartData, rows: number, cols: number): void {
  rows = Math.min(Math.max(1, rows), LIMITS.chartCategories)
  cols = Math.min(Math.max(1, isPie(chart.type) ? 1 : cols), LIMITS.chartSeries)
  chart.categories = Array.from(
    { length: rows },
    (_, i) => chart.categories[i] ?? `Category ${i + 1}`,
  )
  chart.series = Array.from({ length: cols }, (_, j) => {
    const s = chart.series[j] ?? { name: `Series ${j + 1}`, values: [] }
    return { ...s, values: Array.from({ length: rows }, (_, i) => s.values[i] ?? null) }
  })
}

/** A typed value: spaces are ignored; a comma is the decimal sign unless there is a dot. */
export function parseChartNumber(text: string): number | null {
  const v = text.trim().replace(/\s/g, '')
  if (!v) return null
  const n = Number(v.includes('.') ? v.replace(/,/g, '') : v.replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/**
 * Paste data (docs/spec/conversions.md, Slides and Design): a pasted grid replaces the
 * data, its first row naming the series and its first column the categories. A series
 * keeps its colour and plot by position; a pie keeps the first. False when the grid is
 * smaller than two rows by two columns.
 */
export function fillChartData(chart: ChartData, grid: string[][]): boolean {
  const cols = Math.max(0, ...grid.map((row) => row.length))
  if (grid.length < 2 || cols < 2) return false
  const body = grid.slice(1)
  chart.categories = body.map((row) => row[0] ?? '')
  const series = Array.from({ length: cols - 1 }, (_, j) => {
    const { pointColors, ...kept } = chart.series[j] ?? { name: '', values: [] }
    return {
      ...kept,
      ...(pointColors ? { pointColors: body.map((_, i) => pointColors[i] ?? null) } : {}),
      name: grid[0]![j + 1] ?? '',
      values: body.map((row) => parseChartNumber(row[j + 1] ?? '')),
    }
  })
  chart.series = isPie(chart.type) ? series.slice(0, 1) : series
  return true
}

/** Whether a chart holds a pasted grid's rows and columns. */
export const fitsChart = (grid: string[][]): boolean =>
  grid.length - 1 <= LIMITS.chartCategories &&
  grid.every((row) => row.length - 1 <= LIMITS.chartSeries)

/** Switch Row/Column: categories become series (no more than a chart holds) and series
 * become categories. */
export function switchRowColumn(chart: ChartData): void {
  if (isPie(chart.type) || chart.type === 'scatter') return
  if (chart.categories.length > LIMITS.chartSeries) return
  const categories = chart.series.map((s) => s.name)
  chart.series = chart.categories.map((name, i) => ({
    name,
    values: chart.series.map((s) => s.values[i] ?? null),
  }))
  chart.categories = categories
}

/**
 * Chart Styles (PowerPoint's gallery of nine): each sets the chart's look in one go —
 * background, text colour, gridlines, data labels and legend; the data and the colour
 * palette stay.
 */
export const CHART_STYLES: Partial<ChartData>[] = (
  [
    // background, text colour, gridlines, data labels, legend
    [undefined, undefined, true, false, 'bottom'],
    [undefined, undefined, false, true, 'bottom'],
    [undefined, undefined, false, false, 'none'],
    ['#f2f2f2', undefined, true, false, 'bottom'],
    ['#404040', '#ffffff', false, false, 'bottom'],
    [undefined, undefined, true, true, 'right'],
    ['#1f3864', '#ffffff', true, false, 'top'],
    ['#e7e6e6', '#262626', false, true, 'bottom'],
    ['#000000', '#ffffff', false, true, 'none'],
  ] as const
).map(([background, color, gridlines, dataLabels, legend]) => ({
  background,
  color,
  gridlines,
  dataLabels,
  legend,
}))

export function applyChartStyle(chart: ChartData, n: number): void {
  const preset = CHART_STYLES[n - 1]
  if (!preset) return
  for (const [k, v] of Object.entries(preset)) {
    const key = k as keyof ChartData
    if (v === undefined || v === false) delete chart[key]
    else (chart as unknown as Record<string, unknown>)[key] = v
  }
  // pies and radars have no gridlines
  if (isPie(chart.type) || chart.type === 'radar') delete chart.gridlines
  chart.style = n
}

/**
 * How a combo chart draws each series: columns or a line, on the primary or the secondary
 * axis. Series that say nothing follow the classic combo: the last one is a line on the
 * secondary axis, the others columns.
 */
export function comboLayout(data: ChartData): { line: boolean; secondary: boolean }[] {
  const explicit = data.series.some((s) => s.plot !== undefined || s.secondary !== undefined)
  return data.series.map((s, i) => {
    const last = i === data.series.length - 1 && data.series.length > 1
    return explicit
      ? { line: s.plot === 'line', secondary: !!s.secondary }
      : { line: last, secondary: last }
  })
}
