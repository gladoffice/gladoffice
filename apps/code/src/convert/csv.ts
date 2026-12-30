// SPDX-License-Identifier: Apache-2.0
// CSV and TSV as data: rows of records in, typed records out (docs/spec/conversions.md,
// Data and subtitle conversions).
import { ConvertError } from './error'

type Records = Record<string, unknown>[] | unknown[][]

/**
 * Text as records keyed by the header row; numbers, true, false and empty cells typed, or
 * with `typed` false every cell as its text (a mail merge's records, docs/spec/cli-merge.md).
 */
export function csvToValue(
  text: string,
  delimiter: ',' | '\t',
  typed = true,
): Record<string, unknown>[] {
  const rows = parseRows(text.replace(/^\ufeff/, ''), delimiter)
  const header = rows.shift() ?? []
  const twice = [...new Set(header.filter((key, index) => key && header.indexOf(key) < index))]
  if (twice.length)
    throw new ConvertError('parse', {
      reason: `More than one column is named ${twice.map((key) => `"${key}"`).join(', ')}; rename them so each name is used once`,
    })
  // an empty or missing header cell is no name: its column is left out, refused if that
  // loses a value
  const width = rows.reduce((most, row) => Math.max(most, row.length), header.length)
  const unnamed = Array.from({ length: width }, (_, index) => index).flatMap((index) =>
    !header[index] && rows.some((row) => row[index]) ? [index + 1] : [],
  )
  if (unnamed.length)
    throw new ConvertError('parse', {
      reason: `A column with values has no name in the header row (column ${unnamed.join(', ')}); name each one`,
    })
  const cell = typed ? typedCell : (text: string) => text
  return rows.map((row) =>
    Object.fromEntries(
      header.flatMap((key, index) => (key ? [[key, cell(row[index] ?? '')]] : [])),
    ),
  )
}

/** CSV as TSV or back: the same rows of text cells, only the delimiter changes. */
export function swapDelimiter(text: string, from: ',' | '\t', to: ',' | '\t'): string {
  return rowsToCsv(parseRows(text.replace(/^\ufeff/, ''), from), to)
}

function typedCell(cell: string): unknown {
  if (cell === '') return null
  if (cell === 'true') return true
  if (cell === 'false') return false
  // only a number that writes back as the same text: 007, 980.00 and 1e3 stay as written
  const number = Number(cell)
  return /^-?\d/.test(cell) && String(number) === cell ? number : cell
}

function parseRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  let quoteLine = 0
  let line = 1
  for (let index = 0; index < text.length; index++) {
    const character = text[index]!
    if (quoted) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          cell += '"'
          index++
        } else quoted = false
      } else {
        if (character === '\n') line++
        cell += character
      }
    } else if (character === '"' && cell === '') {
      quoted = true
      quoteLine = line
    } else if (character === delimiter) {
      row.push(cell)
      cell = ''
    } else if (character === '\n' || character === '\r') {
      if (character === '\r' && text[index + 1] === '\n') index++
      line++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += character
  }
  if (quoted) throw new ConvertError('parse', { reason: `Unclosed quote on line ${quoteLine}` })
  if (/[^\r\n]$/.test(text)) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}

/**
 * The records in a value: an array of objects or of arrays, or an object whose only list
 * is one. Anything else does not fit CSV.
 */
function recordsOf(value: unknown): Records {
  let list = value
  if (isObject(value)) {
    const lists = Object.values(value).filter(Array.isArray)
    if (lists.length === 1) list = lists[0]
  }
  if (Array.isArray(list) && (list.every(isObject) || list.every((item) => Array.isArray(item))))
    return list as Records
  throw new ConvertError('csvRecords')
}

/** A list of records as CSV: the header is the union of the keys in first-seen order. */
export function valueToCsv(value: unknown, delimiter: ',' | '\t' = ','): string {
  const records = recordsOf(value)
  const rows: unknown[][] = []
  if (records.every((item) => Array.isArray(item))) rows.push(...(records as unknown[][]))
  else {
    const header: string[] = []
    const seen = new Set<string>()
    for (const record of records as Record<string, unknown>[])
      for (const key of Object.keys(record))
        if (!seen.has(key)) {
          seen.add(key)
          header.push(key)
        }
    rows.push(header)
    for (const record of records as Record<string, unknown>[])
      rows.push(header.map((key) => (Object.hasOwn(record, key) ? record[key] : undefined)))
  }
  return rowsToCsv(rows, delimiter)
}

function rowsToCsv(rows: unknown[][], delimiter: string): string {
  return rows
    .map((row) => row.map((cell) => csvCell(cell, delimiter)).join(delimiter) + '\n')
    .join('')
}

function csvCell(value: unknown, delimiter: string): string {
  const text =
    value === null || value === undefined
      ? ''
      : typeof value === 'object' && !(value instanceof Date)
        ? // nested values are written as JSON text
          JSON.stringify(value)
        : value instanceof Date
          ? value.toISOString()
          : String(value)
  return /["\r\n]|^\s|\s$/.test(text) || text.includes(delimiter)
    ? `"${text.replace(/"/g, '""')}"`
    : text
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date)
  )
}
