// SPDX-License-Identifier: Apache-2.0
// Typed values and CSV files read as the Region writes them (docs/spec/editors/spreadsheet.md,
// Region formats). en-US is left to the grid's and the engine's own readers.
import * as numfmt from 'numfmt'
import { parseCsv } from '@gladoffice/xlsx-gateway/gateway/csv-import'
import { regionFormats } from './region-formats'

/** a value as Excel keeps it: a number and the format the typing implies */
export interface RegionValue {
  readonly v: number
  readonly z?: string
}

// codes and phone numbers ("007", "+49") stay text, as the CSV import keeps them
const CODE = /^\s*(?:\+|0\d)/

/** Typed text as the Region reads it (a date, a time or a number); null for text and in en-US. */
export function regionInput(text: string): RegionValue | null {
  const { locale, group, shortDate } = regionFormats()
  if (locale === 'en-US' || text.startsWith('=')) return null
  // a space typed between digit groups is the region's (no-break) group separator
  const typed = /\s/.test(group) ? text.replace(/(\d) (?=\d{3}\b)/g, `$1${group}`) : text
  const options = { locale }
  const parsed =
    numfmt.parseDate(typed, options) ??
    numfmt.parseTime(typed, options) ??
    (CODE.test(text) ? null : numfmt.parseNumber(typed, options))
  if (!parsed || typeof parsed.v !== 'number') return null
  const z = parsed.z
  if (!z) return { v: parsed.v }
  // a whole date in the region's order is its short date, as Excel stores it (format 14)
  const wholeDate = numfmt.isDateFormat(z) && /y/.test(z) && /m/.test(z) && /d/.test(z)
  return { v: parsed.v, z: wholeDate && !/[hs]/.test(z) ? shortDate : z }
}

/**
 * A CSV file with the Region's plain numbers (`1,5`, `1.234,50` in Germany) rewritten as the
 * engine reads them (`1.5`, `1234.5`); the text as it was in en-US, without such a number, or
 * when it is no CSV the import takes.
 */
export function regionCsv(text: string, delimiter: string): string {
  const { locale, decimal, group } = regionFormats()
  const marks = `${decimal}${group}`.replace(/[\\\]^-]/g, '\\$&')
  if (locale === 'en-US' || !new RegExp(`\\d[${marks}]\\d`).test(text)) return text
  let rows: string[][]
  try {
    rows = parseCsv(text, delimiter)
  } catch {
    return text
  }
  const plain = new RegExp(`^-?[\\d${marks}\\s]+$`)
  const quote = (field: string) =>
    field.includes(delimiter) || /["\r\n]/.test(field) ? `"${field.replace(/"/g, '""')}"` : field
  return rows
    .map(
      (row) =>
        row
          .map((field) => {
            const value = plain.test(field) ? regionInput(field) : null
            return quote(value && !value.z?.includes('%') ? String(value.v) : field)
          })
          .join(delimiter) + '\r\n',
    )
    .join('')
}
