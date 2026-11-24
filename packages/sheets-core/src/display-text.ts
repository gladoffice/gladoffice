// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import * as numfmt from 'numfmt'

/// Cell text the way the grid shows a stored value: the number format applied through
/// `numfmt` (the library under the grid), for the CLI's sheet read and CSV export and for
/// the corpus fidelity harness (tools/sheets-fidelity). Pure: no Univer, no DOM.

type CellScalar = string | number | boolean | null

/** Grid text for one value; `format` is the cell's resolved number format. */
export function displayText(
  value: CellScalar,
  format: string | undefined,
  date1904: boolean,
): string {
  if (typeof value === 'string') return value
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
  if (value === null) return ''
  const pattern = format || 'General'
  // 1904-system workbooks store calendar dates 1462 days lower; time-only and
  // elapsed patterns ([h]:mm) show the serial's magnitude and must not shift
  const serial = date1904 && isCalendarDatePattern(pattern) ? value + 1462 : value
  return numfmt.format(pattern, serial, { throws: false })
}

function isCalendarDatePattern(pattern: string): boolean {
  try {
    const type = (numfmt.getFormatInfo(pattern) as { type?: string }).type
    return type === 'date' || type === 'datetime'
  } catch {
    return false
  }
}

/** The kind of a number-format pattern (`date`, `percent`, `currency`, `number`, `general`, `text`…), `error` when `numfmt` cannot parse it. */
export function formatKind(pattern: string): string {
  try {
    return (numfmt.getFormatInfo(pattern || 'General') as { type?: string }).type ?? 'unknown'
  } catch {
    return 'unknown'
  }
}
