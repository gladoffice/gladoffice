// SPDX-License-Identifier: Apache-2.0
// JSON as a table (docs/spec/conversions.md, 6. Sheets: JSON and HTML): a JSON list opens
// as one sheet through the CSV open path, and the active sheet saves as a list of
// records. Loaded only when a .json file opens in Sheets or a sheet saves as JSON.
import { columnLabel } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { dateValueText } from '@gladoffice/sheets-core/display-text'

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
 * `text` (JSON) as the table's rows of JSON values, or null when it is not a table: an
 * array of objects (a header row of the union of their keys in first-seen order, a key a
 * record lacks undefined), an array of arrays, or an object with a `rows` list or with
 * one list only.
 */
export function jsonTableRows(text: string): unknown[][] | null {
  let value: unknown
  try {
    value = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    return null
  }
  const list = tableList(value)
  if (!list?.length) return null
  if (list.every(Array.isArray)) return list as unknown[][]
  if (!list.every(isRecord)) return null
  const keys = [...new Set(list.flatMap((record) => Object.keys(record)))]
  return [keys, ...list.map((record) => keys.map((key) => record[key]))]
}

/** `text` (JSON) as CSV text for the CSV open path, or null when it is not a table. */
export function jsonTableCsv(text: string): string | null {
  const rows = jsonTableRows(text)
  return rows
    ? rows.map((row) => row.map((cell) => field(cellText(cell))).join(',') + '\r\n').join('')
    : null
}

/** Excel's sheet, as the CSV open path reads it */
const MAX_ROWS = 1_048_576
const MAX_COLUMNS = 16_384

/** A JSON number's digits, without sign, point, exponent and the zeros around them. */
const digits = (number: string) => number.replace(/[eE].*$|[-.]/g, '').replace(/^0+(?=.)|0+$/g, '')

/** How many strings JSON `text` holds, or -1 when a double cannot hold one of its numbers. */
function countStrings(text: string): number {
  let strings = 0
  const token = /"|-?\d[\d.eE+-]*/g
  for (let match = token.exec(text); match; match = token.exec(text)) {
    if (match[0] !== '"') {
      if (digits(match[0]) !== digits(String(Number(match[0])))) return -1
      continue
    }
    strings++
    let end = match.index
    let slashes: number
    do {
      end = text.indexOf('"', end + 1)
      for (slashes = 0; text[end - 1 - slashes] === '\\';) slashes++
    } while (slashes % 2)
    token.lastIndex = end + 1
  }
  return strings
}

/**
 * A heading that comes back as it was: neither blank nor with a line break changed, nor a
 * number the grid writes another way (`1.0`, or a long one as 1.23E+09).
 */
const keepsKey = (key: string) =>
  key.trim() !== '' &&
  !key.includes('\r') &&
  (/^(0|[1-9]\d{0,5})$/.test(key) || Number.isNaN(Number(key)))

/** What a cell opened from `value` holds: codes and digits past Excel's 15 stay text. */
function heldAs(value: unknown): string {
  const text = cellText(value).replace(/\r\n?/g, '\n')
  if (/^(true|false)$/i.test(text)) return text.toUpperCase()
  return /^-?(?!0\d|\d{16,}$)(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(text)
    ? String(Number(text))
    : text
}

/** A column's JSON values by what their cells hold, and whether two of them are held alike. */
function heldValues(rows: readonly (readonly unknown[])[], column: number) {
  const values = new Map<string, unknown>()
  let alike = false
  for (let row = 1; row < rows.length; row++) {
    const value = rows[row]![column]
    const held = heldAs(value)
    const other = values.get(held)
    if (!values.has(held)) values.set(held, value)
    else if (typeof other !== typeof value || cellText(other) !== cellText(value))
      // null, "" and a missing key are all empty cells: too common to ask about
      if (held === '') values.set(held, undefined)
      else alike = true
  }
  return { values, alike }
}

/**
 * Whether Save may write the sheet over `text`, the JSON it opened from (docs/spec/
 * conversions.md, 6): only a list of records that `sheetRecordsJson` writes back whole. An
 * object around the list, a list of lists, digits or keys the parser drops, a heading a cell
 * shows otherwise, what lies past the sheet's used range, and which of two values held alike
 * a moved row had would be lost.
 */
export function jsonSavesWhole(text: string): boolean {
  const rows = jsonTableRows(text)
  if (!rows) return false
  const value: unknown = JSON.parse(text.replace(/^\uFEFF/, ''))
  return (
    Array.isArray(value) &&
    value.every(isRecord) &&
    rows.length <= MAX_ROWS &&
    rows[0]!.length <= MAX_COLUMNS &&
    (rows[0] as string[]).every(keepsKey) &&
    rows.at(-1)!.some((cell) => cellText(cell) !== '') &&
    // a key given twice leaves one string fewer
    countStrings(text) === countStrings(JSON.stringify(value)) &&
    !rows[0]!.some((_, column) => heldValues(rows, column).alike)
  )
}

/**
 * The open made `source` into a cell that still holds `value` (as `sheetRecordsJson` would
 * write it) and shows `shown`: the same text, or the number or boolean the CSV path read.
 */
function opensAs(source: unknown, value: unknown, shown: string): boolean {
  const opened = cellText(source).replace(/\r\n?/g, '\n')
  if (value === undefined) return opened === ''
  if (opened === shown || opened === value) return true
  if (typeof value === 'number') return heldAs(source) === String(value)
  if (typeof value === 'boolean') return opened.toUpperCase() === (value ? 'TRUE' : 'FALSE')
  return false
}

export interface RecordsOptions {
  /** each cell's number format: a date or time is written as ISO text (`dateValueText`) */
  formats?: readonly (readonly (string | undefined)[])[] | undefined
  date1904?: boolean | undefined
  /** the JSON the sheet opened from (`jsonTableRows`): a cell nobody edited keeps its value */
  source?: readonly (readonly unknown[])[] | undefined
}

/** A rich-text cell shows its document's text: paragraphs split by CR, closed by CR LF. */
const shownText = (shown: string) => shown.replace(/\r\n$/, '').replace(/\r\n|\r/g, '\n')

/**
 * A sheet's used range as JSON: an array of objects keyed by the first row's text, a
 * blank heading named by its column (`A`, `B`…) and a repeated one numbered (`Name 2`).
 * Numbers and booleans keep their type (the text TRUE or FALSE counts as a boolean, as a
 * CSV file writes one), a date or time as ISO text; other cells are their displayed text;
 * empty cells are left out; a cell still holding what the open made of `source` keeps its
 * source value, looked up in its column when its row has moved. Two-space indent.
 */
export function sheetRecordsJson(
  display: readonly (readonly string[])[],
  values: readonly (readonly unknown[])[],
  { formats, date1904 = false, source }: RecordsOptions = {},
): string {
  const used = new Set<string>()
  const keys = (display[0] ?? []).map((shown, column) => {
    const text = shownText(shown)
    const base = text.trim() === '' ? columnLabel(column) : text
    // headings Name, Name, Name 2: the third becomes Name 2 2, so no column is overwritten
    let key = base
    for (let n = 2; used.has(key); n++) key = `${base} ${n}`
    used.add(key)
    return key
  })
  // each column's place in the source, by its heading: columns may have moved too
  const first = source?.[0] ?? []
  const places = keys.map((key, column) => {
    const place = first[column] === key ? column : first.indexOf(key)
    return place < 0 && !used.has(String(first[column])) ? column : place
  })
  const columns = new Map<number, Map<string, unknown>>()
  const records = display.slice(1).map((row, offset) => {
    const record: Record<string, unknown> = {}
    keys.forEach((key, column) => {
      const raw = values[offset + 1]?.[column]
      const text = shownText(row[column] ?? '')
      let value: unknown
      if (typeof raw === 'number')
        value = dateValueText(raw, formats?.[offset + 1]?.[column], date1904) ?? raw
      else if (typeof raw === 'boolean') value = raw
      // a boolean that came in through the CSV path is the text TRUE or FALSE
      else if (text === 'TRUE' || text === 'FALSE') value = text === 'TRUE'
      else if (text !== '') value = text
      const place = places[column]!
      const original = source?.[offset + 1]
      if (original && place in original && opensAs(original[place], value, text))
        value = original[place]
      else if (source && place in first) {
        const moved = columns.get(place) ?? heldValues(source, place).values
        columns.set(place, moved)
        if (moved.has(heldAs(value))) value = moved.get(heldAs(value))
      }
      if (value !== undefined) record[key] = value
    })
    return record
  })
  return JSON.stringify(records, null, 2) + '\n'
}

/** A cell of the grid's model, as `getCellDatas()` returns it. */
interface ModelCell {
  /** rich text: what the cell shows, whatever `v` says */
  p?: unknown
  v?: unknown
  t?: number | null | undefined | void
}

/**
 * The typed values `sheetRecordsJson` takes, read from the cell model rather than the
 * grid's view values: the view holds a formatted number as its display text ("25,500").
 * A number (`t` 2, or a number with no type, as a formula result has) stays a number and
 * a boolean (`t` 3) a boolean; anything else is null, so its displayed text is written.
 */
export function cellModelValues(
  cells: readonly (readonly (ModelCell | null | undefined | void)[] | null | undefined)[],
): unknown[][] {
  return cells.map((row) =>
    (row ?? []).map((cell) => {
      const { v, t, p } = cell ?? {}
      if (p || v === undefined || v === null) return null
      if (t === 3) return v === true || v === 1 || v === '1' || v === 'TRUE'
      if (t === 2 && v !== '' && Number.isFinite(Number(v))) return Number(v)
      if ((t === undefined || t === null) && typeof v === 'number') return v
      if ((t === undefined || t === null) && typeof v === 'boolean') return v
      return null
    }),
  )
}
