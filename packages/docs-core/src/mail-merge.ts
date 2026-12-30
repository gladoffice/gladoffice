// SPDX-License-Identifier: Apache-2.0
// Mail merge of a Word document (docs/spec/cli-merge.md), for Docs, its assistant and the CLI.
import { strFromU8, strToU8, unzipSync } from 'fflate'
import {
  fieldsAsText,
  labelSheet,
  mergeFieldName,
  mergeFieldText,
  placeholderText,
  repeatRows,
  replaceInPart,
} from '@gladoffice/docx-engine'
import { withoutFallbacks } from '@gladoffice/ooxml-repair/opc'
import { MERGE_FIELD } from '@gladoffice/platform/text'

/** a record's array fields by their dotted key (`items`, `order.lines`) */
type Arrays = ReadonlyMap<string, readonly unknown[]>

export interface MergeRecord {
  values: ReadonlyMap<string, string>
  /** fields that repeat a table row, once per entry */
  arrays?: Arrays
}

/** a field of the document, once for each record that reaches it */
export interface MergeHit {
  /** the column it reads, else the field's own name */
  key: string
  /** the field as the document shows it */
  placeholder: string
  filled: boolean
  /** the index of the record; one past the last where a copy has room for more */
  record: number
  part: string
  /** in a text box or a nested table */
  nested: boolean
}

/** one filled copy of the document: a letter, or a sheet of labels */
export interface MergedCopy {
  parts: Record<string, Uint8Array>
  /** the index of its first record */
  first: number
}

/** the most records one merge takes */
export const MAX_MERGE_RECORDS = 10_000

const BODY = 'word/document.xml'
const FILLED = /^word\/(?:document|header|footer|footnotes|endnotes|comments)\d*\.xml$/

/** the text of Word's NEXT field: from there on, the next record */
const NEXT = '{{\\}}'
/** a field of a repeated row: its copy's number before its name */
const IN_ROW = /^\\(\d+)\\([^]*)$/

/** the array a key reads from, and the field path inside its entries */
function arrayField(key: string, arrays: Arrays | undefined) {
  const parts = key.split('.')
  for (let n = arrays ? parts.length : 0; n > 0; n--) {
    const entries = arrays!.get(parts.slice(0, n).join('.'))
    if (entries) return { entries, path: parts.slice(n) }
  }
  return undefined
}

/** an entry's field as text: a scalar entry is itself; an object's field by its path */
function entryText(entry: unknown, path: string[]): string {
  let value = entry
  for (const part of path)
    value = value !== null && typeof value === 'object' ? Object(value)[part] : undefined
  return value === null || value === undefined || typeof value === 'object' ? '' : String(value)
}

/** Word writes a column's name with `_` for what a field's name cannot hold. */
const asFieldName = (name: string) => name.replace(/[^\p{L}\p{N}]/gu, '_')

const columnOf = (name: string, columns: Iterable<string>): string | undefined => {
  const all = [...columns]
  return all.find((each) => each === name) ?? all.find((each) => asFieldName(each) === name)
}

const placeholders = (line: string) =>
  [...line.matchAll(MERGE_FIELD)]
    .map((m) => ({ from: m.index, to: m.index + m[0].length, key: m[1]!, shown: m[0] }))
    // a field across something that is no text (a picture, another field) is none
    .filter(({ key }) => !key.includes('\0'))

/** What a record has for a field by what stands between its braces: a name, or the code of a
 * MERGEFIELD, which has a `shown` of its own. */
export function fieldOf(field: string, { values }: MergeRecord) {
  const name = mergeFieldName(field)
  if (name === null) return { key: field, text: values.get(field) }
  const key = columnOf(name, values.keys())
  const text = key === undefined ? key : mergeFieldText(field, { [name]: values.get(key)! })
  return { key: key ?? name, text, shown: placeholderText(name) }
}

/**
 * The document filled from the records: a copy for each, or for as many as its NEXT fields or
 * `labels` (its first table is a sheet of them) put on one. Fields are `{{name}}` and Word's
 * MERGEFIELD, in the body, headers, footers, notes, comments and text boxes; one without a value
 * stays. Text that a field gives is never taken for a field.
 */
export function mergeDocument(
  template: Uint8Array,
  records: readonly MergeRecord[],
  { labels = false, onHit }: { labels?: boolean; onHit?: (hit: MergeHit) => void } = {},
): MergedCopy[] {
  const parts = unzipSync(template)
  const columns = new Set(records.flatMap(({ values }) => [...values.keys()]))
  const lists = records.some(({ arrays }) => arrays?.size)
  const unknown: { key: string; part: string }[] = []
  const sources = new Map(
    Object.keys(parts)
      .filter((part) => FILLED.test(part))
      .map((part) => [
        part,
        fieldsAsText(strFromU8(parts[part]!), (code) => {
          if (/^NEXT$/i.test(code)) return NEXT
          const key = mergeFieldName(code)
          if (key === null || /[{}]/.test(code)) return undefined
          if (columnOf(key, columns) !== undefined) return `{{${code}}}`
          unknown.push({ key, part })
          return undefined
        }),
      ]),
  )

  const copies: MergedCopy[] = []
  for (let next = 0; next < records.length;) {
    const first = next
    const copy: MergedCopy = { parts: { ...parts }, first }
    for (const { key, part } of unknown)
      onHit?.({
        key,
        placeholder: placeholderText(key),
        filled: false,
        record: first,
        part,
        nested: false,
      })
    for (const [part, source] of sources) {
      let at = first
      const sheet =
        labels && part === BODY ? labelSheet(source, NEXT, records.length - first) : source
      const xml = fillPart(
        sheet,
        part,
        () => at,
        () => ++at,
      )
      if (part === BODY) next = at + 1
      copy.parts[part] = strToU8(xml)
    }
    copies.push(copy)
  }
  return copies

  function fillPart(source: string, part: string, at: () => number, advance: () => number) {
    const tell = (
      record: number,
      placeholder: string,
      key: string,
      filled: boolean,
      nested = false,
    ) => onHit?.({ key, placeholder, filled, record, part, nested })
    const xml = !lists
      ? source
      : repeatRows(
          source,
          (lines, before) => {
            const fields = lines.flatMap(placeholders)
            // the record the row is filled from; a row that goes on with the next one is no list
            const index = at() + withoutFallbacks(before).split(NEXT).length - 1
            const record = records[index]
            if (!record || fields.some(({ shown }) => shown === NEXT)) return undefined
            const entries = fields.flatMap(({ key }) => arrayField(key, record.arrays) ?? [])
            if (!entries.length) return undefined
            for (const { key: name, shown } of fields) {
              const { key, text, shown: own = shown } = fieldOf(name, record)
              tell(index, own, key, text !== undefined || !!arrayField(name, record.arrays))
            }
            return Math.max(...entries.map((each) => each.entries.length))
          },
          (line, row) =>
            placeholders(line).map(({ from, to, key }) => ({
              from,
              to,
              text: `{{\\${row}\\${key}}}`,
            })),
        )
    return replaceInPart(xml, (line, fallback, nested) =>
      placeholders(line).flatMap(({ from, to, key: name, shown }) => {
        const put = (text: string) => ({ from, to, text: written(text) })
        if (shown === NEXT) {
          if (!fallback) advance()
          return put('')
        }
        const record = records[at()]
        const [, row, inRow] = IN_ROW.exec(name) ?? []
        const list = record && inRow !== undefined && arrayField(inRow, record.arrays)
        if (list) return put(entryText(list.entries[Number(row)], list.path))
        const field = fieldOf(inRow ?? name, record ?? { values: new Map() })
        const own = field.shown ?? (inRow === undefined ? shown : `{{${inRow}}}`)
        // a repeated row told of its fields once
        if (!fallback && inRow === undefined)
          tell(at(), own, field.key, field.text !== undefined, nested)
        if (record && own === shown && field.text === undefined) return []
        // past the last record, the rest of a sheet is empty
        return put(record ? (field.text ?? own) : '')
      }),
    ).xml
  }
}

/** a NUL is no character of a document */
const written = (text: string) => text.replace(/\0/g, '').replace(/\r\n?/g, '\n')

/** The names of a document's fields: Word's merge fields, then ours in reading order. */
export function mergeFieldNames(template: Uint8Array): string[] {
  const names = new Set<string>()
  mergeDocument(template, [{ values: new Map() }], { onHit: ({ key }) => names.add(key) })
  return [...names]
}

/** A table's records for the fields of a document, and the fields it has no column for. Names
 * match in any case, as in Bulk create. */
export function recordsForFields(
  names: readonly string[],
  headers: readonly string[],
  rows: readonly Record<string, string>[],
): { records: MergeRecord[]; missing: string[] } {
  const lower = new Map(headers.map((header) => [header.toLowerCase(), header]))
  const columns = names.flatMap((name) => {
    const column = lower.get(columnOf(name.toLowerCase(), lower.keys()) ?? '')
    return column === undefined ? [] : ([[name, column]] as const)
  })
  const found = new Set(columns.map(([name]) => name))
  return {
    records: rows.map((row) => ({
      values: new Map(columns.map(([name, column]) => [name, row[column] ?? ''])),
    })),
    missing: names.filter((name) => !found.has(name)),
  }
}
