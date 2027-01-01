// SPDX-License-Identifier: Apache-2.0
// The numbers and dates a chart writes, with the Region's marks as the cells beside it have them
// (docs/spec/editors/spreadsheet.md, Region formats). A print, PDF or picture clones the live chart.
import { createContext } from 'react'
import { DEFAULT_SHORT_DATE } from '@gladoffice/xlsx-gateway/shared/short-date'
import { formatCellValue } from '@gladoffice/sheets-core/number-format'
import { regionFormats } from '@gladoffice/sheets-core/region-formats'

/** Whether the chart's workbook counts its dates from 1904. */
export const ChartDates1904 = createContext(false)

/** The largest of the values, or `from` when none is larger. A loop: a long series spread into
 *  Math.max is more arguments than a call can take. */
export const largest = (values: readonly number[], from = -Infinity): number =>
  values.reduce((most, value) => Math.max(most, value), from)
export const smallest = (values: readonly number[], from = Infinity): number =>
  values.reduce((least, value) => Math.min(least, value), from)

/** An en-US number text with the Region's decimal and group separators. */
export function withRegionMarks(text: string): string {
  const { decimal, group } = regionFormats()
  return text.replace(/[.,]/g, (mark) => (mark === '.' ? decimal : group))
}

function formatted(format: string, value: number, date1904 = false): string {
  // Excel caches the builtin formats 14 and 22, the Region's short date, under these codes
  const builtin = format === DEFAULT_SHORT_DATE || format === `${DEFAULT_SHORT_DATE} h:mm`
  const pattern = builtin ? format.replace(DEFAULT_SHORT_DATE, regionFormats().shortDate) : format
  return formatCellValue(pattern, value, { date1904 })
}

const isGeneral = (format: string | undefined): boolean => !format || format === 'General'

/** `format` is absent for categories that are text: they stay as written. */
export function formatCategory(
  raw: string,
  format: string | undefined,
  date1904?: boolean,
): string {
  if (format === undefined || raw.trim() === '') return raw
  const value = Number(raw)
  if (!Number.isFinite(value)) return raw
  return isGeneral(format) ? withRegionMarks(raw) : formatted(format, value, date1904)
}

export function formatAxisValue(
  value: number,
  format: string | undefined,
  date1904?: boolean,
): string {
  if (!isGeneral(format)) {
    const text = formatted(format!, value, date1904)
    if (text !== '') return text
  }
  // Excel prints full numbers on value axes, with no M or B
  const clean = Number(value.toPrecision(12))
  return withRegionMarks(clean.toLocaleString('en-US', { maximumFractionDigits: 4 }))
}

export function formatLabelValue(
  value: number,
  labelFormat: string | undefined,
  seriesFormat: string | undefined,
  date1904?: boolean,
): string {
  if (isGeneral(labelFormat)) return formatAxisValue(value, seriesFormat, date1904)
  // empty where the format hides the value
  return formatted(labelFormat!, value, date1904).trim()
}

/** Excel's showPercent default is `0%` unless the labels carry a percent format of their own. */
export function formatPiePercent(share: number, format: string | undefined): string {
  return format?.includes('%') ? formatted(format, share).trim() : `${Math.round(share * 100)}%`
}

/** Keeps the digits below one that the axis format's rounding would collapse (0.00004). */
export function formatScatterTick(
  value: number,
  format: string | undefined,
  date1904?: boolean,
): string {
  if (!isGeneral(format)) return formatted(format!, value, date1904)
  if (Number.isInteger(value) || Math.abs(value) >= 1e4) return formatAxisValue(value, undefined)
  return withRegionMarks(String(Number(value.toPrecision(4))))
}
