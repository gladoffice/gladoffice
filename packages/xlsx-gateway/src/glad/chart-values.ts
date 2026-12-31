// SPDX-License-Identifier: Apache-2.0
// The blank cells of a chart's range: the model holds 0 for them and names them in `blanks`; the
// file leaves the point out, as Excel does, and its dispBlanksAs says how they plot
// (docs/spec/sheets-agent.md, Chart series). Text is 0 in Excel too; a formula error is a gap, as
// the reader of a file's stored points has it.

import { escapeMarkup } from '@gladoffice/platform/escape'
import { startTagText, xmlTags } from '@gladoffice/platform/xml-tag'
import { parseRange } from '../domain/cell-address'
import type { ChartSeriesVisualState } from '../domain/chart-visual'

// openpyxl binds the chart namespace as the default. The writers use c: and a:.
export function prefixChart(xml: string): string {
  if (!xml.includes('<chartSpace')) return xml
  const ns = 'http://schemas.openxmlformats.org/drawingml/2006/'
  let out = ''
  let at = 0
  for (const tag of xmlTags(xml)) {
    if (tag.namespace !== ns + 'chart') continue
    const text =
      tag.depth === 0 && tag.kind === 'start'
        ? startTagText(xml, tag, { 'xmlns:c': ns + 'chart', 'xmlns:a': ns + 'main' })
        : xml.slice(tag.start, tag.end)
    out += xml.slice(at, tag.start) + text.replace(/^<(\/?)(?:\w+:)?/, '<$1c:')
    at = tag.end
  }
  return out + xml.slice(at)
}

// Plot groups separate bars from lines in XML. c:order spans the groups.
export function orderedSeries(xml: string) {
  return Array.from(xml.matchAll(/<c:ser>[\s\S]*?<\/c:ser>/g), (match, position) => ({
    xml: match[0],
    start: match.index,
    position,
    order: Number(/<c:order val="(\d+)"/.exec(match[0])?.[1]),
  })).sort((a, b) => a.order - b.order)
}

export function canTranspose(series: readonly ChartSeriesVisualState[]) {
  const n = series[0]?.categories.length
  if (!n || n > 24) return false
  return (
    series.length === 1 ||
    series.every(
      (s) => s.values.length === n && (!s.categories.length || s.categories.length === n),
    )
  )
}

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

export type NumberFormatAt = (row: number, column: number) => string | undefined

/** A new chart's series, built from the cells of `dataRange`. Categories that are numbers have
 * the format of their first cell, which Excel takes too; those that are text have none. */
export function withCategoryFormat(
  series: readonly ChartSeriesVisualState[],
  dataRange: string,
  values: readonly (readonly unknown[])[],
  formatAt: NumberFormatAt = () => undefined,
): ChartSeriesVisualState[] {
  const origin = parseRange(dataRange)
  return series.map((one) => {
    const range = one.categoriesRef?.slice(one.categoriesRef.lastIndexOf('!') + 1)
    if (range === undefined) return one
    const { startRow, endRow, startColumn, endColumn } = parseRange(range.replaceAll('$', ''))
    const cells = values
      .slice(startRow - origin.startRow, endRow - origin.startRow + 1)
      .flatMap((row) =>
        row.slice(startColumn - origin.startColumn, endColumn - origin.startColumn + 1),
      )
      .filter((cell) => cell !== null && cell !== undefined && cell !== '')
    if (cells.length === 0 || cells.some((cell) => typeof cell !== 'number')) return one
    return { ...one, categoryFormat: formatAt(startRow, startColumn) || 'General' }
  })
}

/** `c:cat` data for categories that are numbers, or undefined where one is text now. A General
 * format is left out: a reader then takes that of the cells. */
export function numericCategoriesXml(
  {
    categoryFormat,
    categoriesRef,
  }: Pick<ChartSeriesVisualState, 'categoryFormat' | 'categoriesRef'>,
  categories: readonly string[],
): string | undefined {
  if (categoryFormat === undefined || categoriesRef === undefined) return undefined
  if (!categories.every((value) => Number.isFinite(Number(value)))) return undefined
  const empty = categories.flatMap((value, at) => (value.trim() === '' ? [at] : []))
  const code = formatCodeXml(categoryFormat)
  return (
    `<c:numRef><c:f>${escapeMarkup(categoriesRef)}</c:f><c:numCache>${code}` +
    `<c:ptCount val="${categories.length}"/>${numPoints(categories.map(Number), empty)}` +
    '</c:numCache></c:numRef>'
  )
}

export const formatCodeXml = (format: string | undefined): string =>
  format === undefined || format === 'General'
    ? ''
    : `<c:formatCode>${escapeMarkup(format)}</c:formatCode>`

export function numPoints(values: readonly number[], blanks: readonly number[] = []): string {
  const gaps = new Set(blanks)
  return values
    .map((value, at) => (gaps.has(at) ? '' : `<c:pt idx="${at}"><c:v>${value}</c:v></c:pt>`))
    .join('')
}
