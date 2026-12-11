// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import * as numfmt from 'numfmt'

import { formatCellValue } from '@gladoffice/sheets-core/number-format'

/// Cell text the way the grid shows a stored value: the number format applied by
/// `formatCellValue` (numfmt, the library under the grid, with the grid's Excel corrections),
/// for the CLI's sheet read and CSV export and for the corpus fidelity harness
/// (tools/sheets-fidelity). Pure: no Univer, no DOM. The grid's width rules (General shrunk
/// to the column, `*x` fill, ####) need a column and are not applied.

type CellScalar = string | number | boolean | null

/** Grid text for one value; `format` is the cell's resolved number format. */
export function displayText(
  value: CellScalar,
  format: string | undefined,
  date1904: boolean,
): string {
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
  if (value === null) return ''
  // text takes only a pattern's text section (`"Total: "@`), as in the grid
  if (typeof value === 'string' && !format?.includes('@')) return value
  return formatCellValue(format || 'General', value, { date1904 })
}

/**
 * A cell's value as data for the next program (the CLI's CSV, conversions.md, Workbook to CSV
 * values): a number plainly, a date or time by its format as ISO 8601, TRUE or FALSE, text as it is.
 */
export function valueText(
  value: CellScalar,
  format: string | undefined,
  date1904: boolean,
  decimal: '.' | ',' = '.',
): string {
  if (typeof value !== 'number') return displayText(value, undefined, date1904)
  const kind = formatKind(format ?? '')
  if (kind === 'date' || kind === 'datetime' || kind === 'time') {
    const pattern =
      kind === 'date' ? 'yyyy-mm-dd' : kind === 'time' ? 'hh:mm:ss' : 'yyyy-mm-dd"T"hh:mm:ss'
    return formatCellValue(pattern, value, { date1904 })
  }
  return decimal === ',' ? String(value).replace('.', ',') : String(value)
}

/** TEXT(value, code) as the editor computes it; the CLI's engine formats TEXT with it too. */
export function textFunction(value: number | string, code: string, date1904: boolean): string {
  return code === '' ? '' : formatCellValue(code, value, { date1904 })
}

/** The kind of a number-format pattern (`date`, `percent`, `currency`, `number`, `general`, `text`…), `error` when `numfmt` cannot parse it. */
export function formatKind(pattern: string): string {
  try {
    return (numfmt.getFormatInfo(pattern || 'General') as { type?: string }).type ?? 'unknown'
  } catch {
    return 'unknown'
  }
}
