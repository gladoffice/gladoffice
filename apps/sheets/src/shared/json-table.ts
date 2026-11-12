// SPDX-License-Identifier: Apache-2.0
// JSON as a table (docs/spec/conversions.md, 6. Sheets: JSON and HTML): a JSON list opens
// as one sheet through the CSV open path, and the active sheet saves as a list of
// records. Loaded only when a .json file opens in Sheets or a sheet saves as JSON.
import { columnLabel } from '@gladoffice/xlsx-gateway/domain/cell-address'

/** A field quoted as Excel quotes it when it carries a comma, a quote or a newline. */
const field = (text: string) => (/[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text)

/** A JSON value as cell text: numbers and booleans as CSV types them, nested values as JSON. */
function cellText(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
  if (typeof value === 'number') return String(value)
  return JSON.stringify(value)
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The list a JSON value holds as a table: itself, its `rows`, or its only list. */
function tableList(value: unknown): unknown[] | null {
  if (Array.isArray(value)) return value
  if (!isRecord(value)) return null
  if (Array.isArray(value.rows)) return value.rows
  const lists = Object.values(value).filter(Array.isArray)
  return lists.length === 1 ? lists[0]! : null
}

/**
 * `text` (JSON) as CSV text for the CSV open path, or null when it is not a table: an
 * array of objects (a header row of the union of their keys in first-seen order), an
 * array of arrays, or an object with a `rows` list or with one list only.
 */
export function jsonTableCsv(text: string): string | null {
  let value: unknown
  try {
    value = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    return null
  }
  const list = tableList(value)
  if (!list?.length) return null
  let rows: unknown[][]
  if (list.every(Array.isArray)) rows = list as unknown[][]
  else if (list.every(isRecord)) {
    const keys = [...new Set(list.flatMap((record) => Object.keys(record)))]
    rows = [keys, ...list.map((record) => keys.map((key) => record[key]))]
  } else return null
  return rows.map((row) => row.map((cell) => field(cellText(cell))).join(',') + '\r\n').join('')
}

/**
 * A sheet's used range as JSON: an array of objects keyed by the first row's text, a
 * blank heading named by its column (`A`, `B`…) and a repeated one numbered (`Name 2`).
 * Numbers and booleans keep their type (the text TRUE or FALSE counts as a boolean, as a
 * CSV file writes one); other cells are their displayed text; empty
 * cells are left out. Two-space indent.
 */
export function sheetRecordsJson(
  display: readonly (readonly string[])[],
  values: readonly (readonly unknown[])[],
): string {
  const seen = new Map<string, number>()
  const keys = (display[0] ?? []).map((text, column) => {
    const base = text.trim() === '' ? columnLabel(column) : text
    const count = (seen.get(base) ?? 0) + 1
    seen.set(base, count)
    return count === 1 ? base : `${base} ${count}`
  })
  const records = display.slice(1).map((row, offset) => {
    const record: Record<string, unknown> = {}
    keys.forEach((key, column) => {
      const raw = values[offset + 1]?.[column]
      const text = row[column] ?? ''
      if (typeof raw === 'number' || typeof raw === 'boolean') record[key] = raw
      // a boolean that came in through the CSV path is the text TRUE or FALSE
      else if (text === 'TRUE' || text === 'FALSE') record[key] = text === 'TRUE'
      else if (text !== '') record[key] = text
    })
    return record
  })
  return JSON.stringify(records, null, 2) + '\n'
}
