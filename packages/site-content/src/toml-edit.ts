// SPDX-License-Identifier: Apache-2.0
// TOML front matter with other values in it: only the text of what changed is written anew
// (docs/spec/site-content.md, 4).
import { parse } from 'smol-toml'
import { isData, same, type Data } from './data'
import { DataError } from './yaml-edit'

type Path = (string | number)[]
type Span = [from: number, to: number]
/** a value that stands in the text; in a group on one line with its name, and its key as written */
interface Old {
  at: Span
  value: unknown
  name?: string
  key?: string
}
interface EditOptions {
  /** a date is written without quotes, unless the old one has them */
  isDate?: (path: Path) => boolean
}

const DATE = /^\d{4}-\d\d-\d\d(?:[T ]\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)?)?$/

/** dates as their text, as the YAML side has them */
function plain(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString().replace('.000', '')
  if (Array.isArray(value)) return value.map(plain)
  if (!isData(value)) return value
  return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, plain(each)]))
}

export function readToml(text: string): Data {
  try {
    return plain(parse(text)) as Data
  } catch (error) {
    throw new DataError((error as Error).message.split('\n')[0]!)
  }
}

const STRING = /"""(?:\\[^]|[^\\])*?"{3,5}|'''[^]*?'{3,5}|"(?:\\.|[^"\\\n])*"|'[^'\n]*'/y
const KEY = /[ \t]*(?:([\w-]+)|("(?:\\.|[^"\\\n])*"|'[^'\n]*'))[ \t]*(\.?)/y

/** the end of the value at `at`; `items` gets the place of each item of a list or group there */
function endOf(text: string, at: number, items: Span[] = []): number {
  let depth = 0
  let from = -1
  let last = at
  const close = () => {
    if (from >= 0) items.push([from, last])
    from = -1
  }
  for (let i = at; i < text.length;) {
    const sign = text[i]!
    if (sign === '#') {
      if (!depth) break
      const end = text.indexOf('\n', i)
      i = end < 0 ? text.length : end
      continue
    }
    if (sign === '\n' && !depth) break
    STRING.lastIndex = i
    const next = STRING.test(text) ? STRING.lastIndex : i + 1
    if (depth === 1 && (sign === ',' || sign === ']' || sign === '}')) close()
    else if (depth === 1 && from < 0 && sign.trim()) from = i
    if (sign === '[' || sign === '{') depth++
    if (sign === ']' || sign === '}') depth--
    i = next
    if (sign.trim()) last = i
    if (!depth && (sign === ']' || sign === '}')) break
  }
  return last
}

/** a dotted key at `at`, with the place of each name, and where the value after it begins */
function keyAt(text: string, at: number) {
  const names: { name: string; from: number }[] = []
  KEY.lastIndex = at
  for (let more = true; more;) {
    const from = KEY.lastIndex
    const [, bare, quoted, dot] = KEY.exec(text) ?? []
    const name = bare ?? (quoted && Object.keys(parse(`${quoted} = 1`))[0])
    if (name === undefined) throw new DataError('A key of the front matter could not be read.')
    names.push({ name, from })
    more = !!dot
  }
  const end = KEY.lastIndex
  return { names, end, from: end + 1 + /^[ \t]*/.exec(text.slice(end + 1))![0].length }
}

interface Pair {
  path: string[]
  /** its lines */
  span: Span
  value: Span
  /** what stands before the last name of its key */
  lead: string
}

/** where each `key = value` and each `[table]` stands */
function placesIn(text: string) {
  const pairs: Pair[] = []
  const tables: { path: string[]; span: Span }[] = []
  let table: string[] = []
  const lineAfter = (at: number) => {
    const end = text.indexOf('\n', at)
    return end < 0 ? text.length : end + 1
  }
  for (let at = 0; at < text.length;) {
    const start = at + /^[ \t]*/.exec(text.slice(at, lineAfter(at)))![0].length
    if (text[start] === '[') {
      const { names, end } = keyAt(text, start + (text[start + 1] === '[' ? 2 : 1))
      table = names.map(({ name }) => name)
      tables.push({ path: table, span: [at, lineAfter(end)] })
      at = lineAfter(end)
    } else if (start >= text.length || /[\r\n#]/.test(text[start]!)) at = lineAfter(start)
    else {
      const { names, from } = keyAt(text, start)
      const to = endOf(text, from)
      const path = [...table, ...names.map(({ name }) => name)]
      const lead = text.slice(at, names.at(-1)!.from)
      pairs.push({ path, span: [at, lineAfter(to)], value: [from, to], lead })
      at = lineAfter(to)
    }
  }
  return { pairs, tables }
}

const keyOf = (name: string) => (/^[\w-]+$/.test(name) ? name : JSON.stringify(name))
const begins = (path: string[], by: string[]) => by.every((name, i) => path[i] === name)

/** `text` with the values of `wanted`: comments, order, quotes and spacing of all others stay. */
export function editToml(text: string, wanted: Data, options: EditOptions = {}): string {
  const { isDate = () => false } = options
  const was = readToml(text)
  if (same(was, wanted)) return text
  const eol = /\r?\n/.exec(text)?.[0] ?? '\n'
  const { pairs, tables } = placesIn(text)
  const cuts: [from: number, to: number, text: string][] = []
  const nowhere = (path: Path) => new DataError(`${path.join('.')} has no place in the text.`)

  const textOf = ([from, to]: Span) => text.slice(from, to)
  /** the values in the list or group `was`, each with its place */
  function inside(was?: Old): Old[] {
    const items: Span[] = []
    if (was) endOf(text, was.at[0], items)
    const all = was?.value
    if (Array.isArray(all)) return items.map((at, i) => ({ at, value: all[i] }))
    return items.map((at) => {
      const { names, from } = keyAt(text, at[0])
      if (names.length > 1) throw new DataError('A key with dots in a group cannot be changed.')
      const { name } = names[0]!
      return { at: [from, at[1]], value: (all as Data)[name], name, key: text.slice(at[0], from) }
    })
  }
  /** each item with the line break and the comments it had, also at another place */
  function list(value: unknown[], path: Path, was?: Old): string {
    let end = was ? was.at[0] + 1 : 0
    let comma = ''
    const olds = inside(was).map((old) => {
      const before = text.slice(end, old.at[0])
      const [all, sign = '', note = ''] = /^(?:[ \t]*(,))?([ \t]*#[^\n]*)?/.exec(
        text.slice(old.at[1]),
      )!
      end = old.at[1] + all.length
      comma = sign
      return { ...old, before, note }
    })
    const items = value.map((each, i) => {
      const free = olds[i] && !value.some((other) => same(other, olds[i]!.value))
      const old = olds.find((old) => same(old.value, each)) ?? (free ? olds[i] : undefined)
      const line = old?.before ?? /\r?\n[ \t]*$/.exec(olds.at(-1)?.before ?? '')?.[0] ?? ''
      const before = line.includes('\n') ? line : (olds[Math.min(i, 1)]?.before ?? (i ? ' ' : ''))
      return `${before}${written(each, path, old)}${i < value.length - 1 ? ',' : comma}${old?.note ?? ''}`
    })
    return items.length ? `[${items.join('')}${was ? text.slice(end, was.at[1]) : ']'}` : '[]'
  }

  /** What did not change keeps its text: read and written again it could be another value. */
  function written(value: unknown, path: Path, was?: Old): string {
    if (was && same(was.value, value)) return textOf(was.at)
    const old = was ? textOf(was.at) : ''
    if (typeof value === 'string') {
      // half a character: smol-toml reads its escape, Hugo does not
      if (/\p{Cs}/u.test(value)) throw nowhere(path)
      const bare = old ? DATE.test(old) : isDate(path)
      if (bare && DATE.test(value)) return value
      if (/^'(?!'')/.test(old) && !/['\p{Cc}]/u.test(value)) return `'${value}'`
      const lines = value
        .split('\n')
        .map((line) => JSON.stringify(line).slice(1, -1).replace(/\x7f/g, '\\u007f'))
      // such a line would end the front matter
      const ends = lines.some((line) => line.startsWith('+++'))
      return lines.length > 1 && !ends ? `"""\n${lines.join('\n')}"""` : `"${lines.join('\\n')}"`
    }
    if (typeof value === 'number')
      return Number.isInteger(value) && /^[+-]?[\d_]+\.\d/.test(old) ? `${value}.0` : `${value}`
    if (typeof value === 'boolean') return `${value}`
    if (Array.isArray(value)) return list(value, path, Array.isArray(was?.value) ? was : undefined)
    if (!isData(value)) throw nowhere(path)
    const olds = isData(was?.value) ? inside(was) : []
    const pairs = Object.entries(value).map(([name, each]) => {
      const there = olds.find((old) => old.name === name)
      return (there?.key ?? `${keyOf(name)} = `) + written(each, [...path, name], there)
    })
    return pairs.length ? `{ ${pairs.join(', ')} }` : '{}'
  }

  function remove(path: string[]) {
    const gone = [...pairs, ...tables].filter((each) => begins(each.path, path))
    if (!gone.length) throw nowhere(path)
    for (const { span } of gone) cuts.push([...span, ''])
    // the blank lines below a table go with it
    for (const { span } of tables.filter((each) => begins(each.path, path))) {
      const last = gone.map((each) => each.span[1]).filter((end) => end >= span[1])
      const next = tables.find((each) => each.span[0] >= span[1])?.span[0] ?? text.length
      const end = Math.max(...last.filter((each) => each <= next))
      if (!text.slice(end, next).trim() && next > end) cuts.push([end, next, ''])
    }
  }

  function add(path: string[], value: unknown) {
    const parent = path.slice(0, -1)
    const beside = pairs.filter(
      (each) => each.path.length === path.length && begins(each.path, parent),
    )
    const table = tables.find((each) => same(each.path, parent))
    if (!beside.length && !table && parent.length) throw nowhere(path)
    const at = beside.at(-1)?.span[1] ?? table?.span[1] ?? tables[0]?.span[0] ?? text.length
    const line = `${beside.at(-1)?.lead ?? ''}${keyOf(path.at(-1)!)} = ${written(value, path)}\n`
    cuts.push([at, at, at && text[at - 1] !== '\n' ? `\n${line}` : line])
  }

  function edit(old: Data, value: Data, path: string[]) {
    for (const name of new Set([...Object.keys(old), ...Object.keys(value)])) {
      const at = [...path, name]
      const [before, now] = [old[name], value[name]]
      const pair = pairs.find((each) => same(each.path, at))
      if (!Object.hasOwn(value, name)) remove(at)
      else if (!Object.hasOwn(old, name)) add(at, now)
      else if (same(before, now)) continue
      else if (!pair && isData(before) && isData(now)) edit(before, now, at)
      else if (!pair) throw nowhere(at)
      else cuts.push([...pair.value, written(now, at, { at: pair.value, value: before })])
    }
  }

  edit(was, wanted, [])
  // from the end; several keys that are added at one place stay in their order
  const order = cuts.map((cut, i) => ({ cut, i }))
  order.sort((a, b) => b.cut[0] - a.cut[0] || b.cut[1] - a.cut[1] || b.i - a.i)
  const out = order.reduce(
    (all, { cut: [from, to, put] }) =>
      all.slice(0, from) + put.replace(/\r?\n/g, eol) + all.slice(to),
    text,
  )
  if (same(readToml(out), wanted)) return out
  throw new DataError('These values cannot be written.')
}
