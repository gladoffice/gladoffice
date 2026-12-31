// SPDX-License-Identifier: Apache-2.0
// A collection as a list: columns, search and order (docs/spec/site-content.md, 6).
import type { Collection } from './config'
import { isData } from './data'
import { readEntry } from './entry'
import { primaryField, shownValue, type EntryFile } from './files'

export interface Row extends EntryFile {
  title: string
  /** the file's values; none when it could not be read */
  values?: unknown
}

const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1)

/** the file a list reads of an entry: its default language's, else the first there is */
export const listedFile = ({ locales }: Collection, entry: EntryFile): string =>
  (locales && entry.locales[locales.default]) || Object.values(entry.locales)[0] || entry.path

/** what was read of each file, with its text: a list asks again after each part that comes */
const known = new WeakMap<Collection, Map<string, { text: string; values: unknown }>>()

/** the values of a text; none when it cannot be read */
function valuesOf(collection: Collection, path: string, text: string): unknown {
  const files = known.get(collection) ?? new Map<string, { text: string; values: unknown }>()
  known.set(collection, files)
  const before = files.get(path)
  if (before?.text === text) return before.values
  let values: unknown
  try {
    values = readEntry(text, collection)
  } catch {
    // its row has the file's name
  }
  files.set(path, { text, values })
  return values
}

/** The rows of `entries`; one whose text is not here yet, or cannot be read, has its file's name. */
export function rowsOf(
  collection: Collection,
  entries: EntryFile[],
  textOf: (path: string) => string | undefined,
): Row[] {
  const primary = primaryField(collection)
  return entries.map((entry) => {
    const path = listedFile(collection, entry)
    const text = textOf(path)
    const values = text === undefined ? undefined : valuesOf(collection, path, text)
    const said = primary && shownValue(values, primary, collection)
    const title = typeof said === 'string' || typeof said === 'number' ? String(said).trim() : ''
    return { ...entry, title: title || fileName(entry.path), ...(values ? { values } : {}) }
  })
}

/** the columns beside the title */
export const columnsOf = (collection: Collection): string[] =>
  collection.view.fields.filter((path) => path !== primaryField(collection))

const words = (value: unknown): string =>
  isData(value)
    ? Object.values(value).map(words).join(' ')
    : Array.isArray(value)
      ? value.map(words).join(' ')
      : String(value ?? '')

const folded = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()

/** The rows that have every word of `query`, in the title, the file's name or a searched field. */
export function searchRows(rows: Row[], query: string, collection: Collection): Row[] {
  const asked = folded(query).split(/\s+/).filter(Boolean)
  if (!asked.length) return rows
  return rows.filter(({ title, path, values }) => {
    const searched = collection.view.search.map((each) =>
      words(shownValue(values, each, collection)),
    )
    const text = folded([title, fileName(path), ...searched].join(' '))
    return asked.every((word) => text.includes(word))
  })
}

/** The rows by a field, or by title; those without a value are last either way. */
export function sortRows(
  rows: Row[],
  collection: Collection,
  by: string | undefined,
  descending: boolean,
  language?: string,
): Row[] {
  const compare = new Intl.Collator(language, { numeric: true, sensitivity: 'base' }).compare
  const keyed = rows.map((row) => {
    const value = by ? shownValue(row.values, by, collection) : row.title
    return { row, key: typeof value === 'number' ? value : words(value) }
  })
  const order = (a: string | number, b: string | number) =>
    typeof a === 'number' && typeof b === 'number' ? a - b : compare(String(a), String(b))
  return keyed
    .sort(
      (a, b) =>
        Number(a.key === '') - Number(b.key === '') ||
        order(a.key, b.key) * (descending ? -1 : 1) ||
        compare(a.row.path, b.row.path),
    )
    .map(({ row }) => row)
}
