// SPDX-License-Identifier: Apache-2.0
// One entry's file as values, and back with only what changed written anew
// (docs/spec/site-content.md, 4).
import type { Collection, Field, SingleFile } from './config'
import { isData, same, type Data } from './data'
import { dateFormat, writeDate } from './dates'
import { editToml, readToml } from './toml-edit'
import { DataError, editData, readData } from './yaml-edit'

export { DataError } from './yaml-edit'
export { same, valueAt, type Data } from './data'
export { dateFormat, localNow, readDate, writeDate } from './dates'

/** what is below the front matter goes by this name */
export const BODY = 'body'

type Shape = Pick<Collection | SingleFile, 'format' | 'fields'>

const YAML = { mark: '---', read: (text: string) => readData(text), edit: editData }
const TOML = { mark: '+++', read: readToml, edit: editToml }

/** `open`, front matter, `close` (with the blank lines after it), body; the file says which kind it is */
function parts(text: string) {
  // JavaScript or JSON (Eleventy, Hugo): anything written above it would break the file
  if (/^\ufeff?(?:---[ \t]*\w+[ \t]*\r?\n|\{\s*"[^"\n]*"\s*:)/.test(text))
    throw new DataError('This kind of front matter is not known here.')
  const [all, open, mark, front = '', close] =
    /^(\ufeff?(---|\+\+\+)[ \t]*\r?\n)(?:([^]*?\n))??(\2[ \t]*(?:\r?\n(?:[ \t]*\r?\n)*|$))/.exec(
      text,
    ) ?? []
  return all === undefined || open === undefined || close === undefined
    ? undefined
    : { open, front, close, body: text.slice(all.length), kind: mark === '+++' ? TOML : YAML }
}

const isFrontMatter = (format: Shape['format']) =>
  format === 'front-matter' || format === 'toml-front-matter'

/** The values of a file; one that cannot be read is a `DataError`. */
export function readEntry(text: string, { format }: Shape): unknown {
  if (format === 'json' || format === 'yaml') return readData(text, format === 'json') ?? {}
  if (!isFrontMatter(format)) return { [BODY]: text }
  const cut = parts(text)
  const values = cut ? (cut.kind.read(cut.front) ?? {}) : {}
  if (!isData(values)) throw new DataError('The front matter holds no keys.')
  return { ...values, [BODY]: cut ? cut.body : text }
}

const lines = (text: string) => text.replace(/\r\n?/g, '\n')

/** `now` with the line ends of `was`: in what did not change each line has its own */
export function withLineEnds(now: string, was: string): string {
  if (!was.includes('\r')) return now
  // a lone CR is one too
  const cut = was.split(/(\r\n?|\n)/)
  const [old, ends] = [0, 1].map((odd) => cut.filter((_, i) => i % 2 === odd)) as [
    string[],
    string[],
  ]
  const made = lines(now).split('\n')
  const least = Math.min(old.length, made.length)
  let head = 0
  while (head < least && old[head] === made[head]) head++
  let tail = 0
  while (tail < least - head && old.at(-1 - tail) === made.at(-1 - tail)) tail++
  const more = made.length - old.length
  const added = /\r?\n/.exec(was)?.[0] ?? '\r'
  const endOf = (i: number) =>
    (i >= made.length - tail ? ends[i - more] : i < old.length - tail ? ends[i] : added) ?? added
  return made.map((line, i) => (i === made.length - 1 ? line : line + endOf(i))).join('')
}

/** whether the value at `path` is a date's */
function isDateIn(fields: Field[], path: (string | number)[]): boolean {
  const [name, ...rest] = path.filter((step) => typeof step === 'string')
  const field = fields.find((each) => each.name === name)
  if (!field) return false
  if (field.type === 'object') return isDateIn(field.fields, field.localized ? rest.slice(1) : rest)
  return field.type === 'date'
}

/** a new file has its keys as the configuration names them, however they were filled in */
const inOrder = (values: Data, fields: Field[]): Data => ({
  ...Object.fromEntries(
    fields.flatMap(({ name }) => (Object.hasOwn(values, name) ? [[name, values[name]]] : [])),
  ),
  ...values,
})

/** The file's text with other values; '' is a new file. Values that did not change keep their text. */
export function writeEntry(text: string, values: unknown, { format, fields }: Shape): string {
  if (format === 'other') throw new DataError('This format is not written.')
  if (!text && isData(values)) values = inOrder(values, fields)
  if (same(readEntry(text, { format, fields }), values)) return text
  const isDate = (path: (string | number)[]) => isDateIn(fields, path)
  if (format === 'json' || format === 'yaml')
    return editData(text, values, { json: format === 'json', isDate })
  const { [BODY]: said, ...front } = values as Data
  const body = String(said ?? '')
  if (format === 'text') return withLineEnds(body, text)
  const cut = parts(text)
  if (!cut) {
    const kept = withLineEnds(body, text)
    // a text that begins as front matter does needs one above it, though an empty one
    if (!Object.keys(front).length && !parts(kept)) return kept
    const eol = /\r?\n/.exec(text)?.[0] ?? '\n'
    const { mark, edit } = format === 'toml-front-matter' ? TOML : YAML
    const made = `${mark}\n${edit('', front, { isDate })}${mark}\n${kept && '\n'}`
    return made.replace(/\n/g, eol) + kept
  }
  const { open, close, kind } = cut
  // the text below hides such a key of the front matter
  const hidden = kind.read(cut.front)
  if (isData(hidden) && Object.hasOwn(hidden, BODY)) front[BODY] = hidden[BODY]
  const written = kind.edit(cut.front, front, { isDate })
  const own = withLineEnds(body, cut.body)
  // the first text of a file that had none, after one blank line
  const eol = open.endsWith('\r\n') ? '\r\n' : '\n'
  const gap = own && !cut.body ? close.trimEnd() + eol + eol : close
  return open + (written && !written.endsWith('\n') ? written + eol : written) + gap + own
}

const isEmpty = (value: unknown): boolean =>
  value == null ||
  value === '' ||
  (Array.isArray(value) && !value.length) ||
  (isData(value) && Object.values(value).every(isEmpty))

/** `values` without the known fields that a person left or made empty; `was` is what the file has */
export function withoutEmpty(values: Data, was: unknown, fields: Field[]): Data {
  const old = isData(was) ? was : {}
  const known = new Map(fields.map((field) => [field.name, field]))
  return Object.fromEntries(
    Object.entries(values).flatMap(([name, value]) => {
      const field = known.get(name)
      if (!field || same(value, old[name])) return value === undefined ? [] : [[name, value]]
      if (isEmpty(value) && name !== BODY) return []
      return field.type === 'object' && !field.list && !field.localized && isData(value)
        ? [[name, withoutEmpty(value, old[name], field.fields)]]
        : [[name, value]]
    }),
  )
}

/** the values a new entry starts with; `now` is `yyyy-MM-ddTHH:mm:ss` */
export function newValues(fields: Field[], now: string): Data {
  return Object.fromEntries(
    fields.flatMap((field) => {
      const { name, type, list, localized, required, fields: inside, default: own } = field
      if (own !== undefined) return [[name, structuredClone(own)]]
      if (type === 'boolean' && required && !list && !localized) return [[name, false]]
      if (type === 'object' && !list && !localized) {
        const inner = newValues(inside, now)
        return Object.keys(inner).length ? [[name, inner]] : []
      }
      const format = type === 'date' && !list && !localized ? dateFormat(field) : undefined
      return format ? [[name, writeDate(now, format)]] : []
    }),
  )
}
