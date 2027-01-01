// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import * as numfmt from 'numfmt'

import { formatCellValue, patternType } from '@gladoffice/sheets-core/number-format'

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
  const dated = dateValueText(value, format, date1904)
  if (dated !== undefined) return dated
  // the grid's 15 significant digits: a sum's 0.30000000000000004 is 0.3; a whole number is
  // often an id, so its 16th digit stays
  const plain = String(Number.isInteger(value) ? value : Number(value.toPrecision(15)))
  return decimal === ',' ? plain.replace('.', ',') : plain
}

/**
 * A number under a date, date-time or time format as ISO 8601 text, under an elapsed-time
 * format (`[h]:mm`, `[mm]:ss`, `[ss]`) as a duration that keeps its days (`36:00:00`);
 * undefined under any other format.
 */
export function dateValueText(
  value: number,
  format: string | undefined,
  date1904: boolean,
): string | undefined {
  // numfmt types `[h]:mm` as a time of day and `[ss]` as a date; a bracket in quotes is text
  if (/\[(h+|m+|s+)\]/i.test((format ?? '').replace(/"[^"]*"/g, '')))
    return formatCellValue('[hh]:mm:ss', value, { date1904 })
  const kind = formatKind(format ?? '')
  if (kind !== 'date' && kind !== 'datetime' && kind !== 'time') return undefined
  const pattern =
    kind === 'date' ? 'yyyy-mm-dd' : kind === 'time' ? 'hh:mm:ss.000' : 'yyyy-mm-dd"T"hh:mm:ss.000'
  return formatCellValue(pattern, value, { date1904 }).replace(/\.000$|(?<=\.\d{1,2})0+$/, '')
}

/**
 * TEXT(value, code) as the editor computes it; the CLI's engine formats TEXT with it too.
 * Null for a code that is no number format: Excel's #VALUE!.
 */
export function textFunction(
  value: number | string,
  code: string,
  date1904: boolean,
): string | null {
  if (code === '') return ''
  const pattern = code.replace(GENERAL_NAMES, 'General').replace(NUMERALS_ALONE, '$&General')
  const text = formatCellValue(pattern, value, { date1904 })
  return text === '######' && patternType(pattern) === 'error' ? null : text
}

/** General as Excel in Chinese, Japanese and Korean names it: a file translates it in a cell's format, never in TEXT. */
const GENERAL_NAMES = /G\/(?:通用格式|標準|표준)/gi
/** the usual way to write an amount in words in a Chinese sheet: a number of no other format */
const NUMERALS_ALONE = /^\[DBNum[1-4]\](?:\[\$[^\]]*\])?$/i

/** The kind of a number-format pattern (`date`, `percent`, `currency`, `number`, `general`, `text`…), `error` when `numfmt` cannot parse it. */
export function formatKind(pattern: string): string {
  try {
    return (numfmt.getFormatInfo(pattern || 'General') as { type?: string }).type ?? 'unknown'
  } catch {
    return 'unknown'
  }
}
