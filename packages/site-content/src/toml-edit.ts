// SPDX-License-Identifier: Apache-2.0
// TOML front matter with other values in it: only the text of what changed is written anew
// (docs/spec/site-content.md, 4).
import { parse } from 'smol-toml'
import { isData, same, type Data } from './data'
import { DataError } from './yaml-edit'

type Path = (string | number)[]
type Span = [from: number, to: number]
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

/** a dotted key at `at`, with the place of each name */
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
  return { names, end: KEY.lastIndex }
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
      const { names, end } = keyAt(text, start)
      const from = end + 1 + /^[ \t]*/.exec(text.slice(end + 1))![0].length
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

  /** `old` is the text that stands there now */
  function written(value: unknown, path: Path, old = ''): string {
    if (typeof value === 'string') {
      // half a character: smol-toml reads its escape, Hugo does not
      if (/\p{Cs}/u.test(value)) throw nowhere(path)
      const bare = old ? DATE.test(old) : isDate(path)
      if (bare && DATE.test(value)) return value
      if (/^'(?!'')/.test(old) && !/['\p{Cc}]/u.test(value)) return `'${value}'`
      const lines = value
        .split('\n')
        .map((line) => JSON.stringify(line).slice(1, -1).replace(/\x7f/g, '\\u007f'))
      return lines.length > 1 ? `"""\n${lines.join('\n')}"""` : `"${lines[0]}"`
    }
    if (typeof value === 'number')
      return Number.isInteger(value) && /^[+-]?[\d_]+\.\d/.test(old) ? `${value}.0` : `${value}`
    if (typeof value === 'boolean') return `${value}`
    if (Array.isArray(value)) return `[${value.map((each) => written(each, path)).join(', ')}]`
    if (!isData(value)) throw nowhere(path)
    const inside = Object.entries(value).map(
      ([name, each]) => `${keyOf(name)} = ${written(each, [...path, name])}`,
    )
    return inside.length ? `{ ${inside.join(', ')} }` : '{}'
  }

  function editList(at: Span, old: unknown[], value: unknown[], path: Path) {
    const items: Span[] = []
    endOf(text, at[0], items)
    if (!value.length || !items.length || items.length !== old.length)
      return void cuts.push([...at, written(value, path)])
    const least = Math.min(old.length, value.length)
    let head = 0
    while (head < least && same(old[head], value[head])) head++
    let tail = 0
    const shrunk = value.length <= old.length
    while (shrunk && tail < least - head && same(old.at(-1 - tail), value.at(-1 - tail))) tail++
    const [oldEnd, newEnd] = [old.length - tail, value.length - tail]
    const textOf = ([from, to]: Span) => text.slice(from, to)
    const lineStart = (from: number) => text.lastIndexOf('\n', from - 1) + 1
    const ownLine = !textOf([lineStart(items[0]![0]), items[0]![0]]).trim()
    for (let i = head; i < Math.min(oldEnd, newEnd); i++)
      cuts.push([...items[i]!, written(value[i], path, textOf(items[i]!))])
    if (newEnd < oldEnd) {
      // with the comma before them, or after them when they are the first
      const [first, next] = [items[newEnd]!, items[oldEnd]]
      const after = text.indexOf('\n', items[oldEnd - 1]![1]) + 1
      if (ownLine && after && !next) cuts.push([lineStart(first[0]), after, ''])
      else if (next) cuts.push([first[0], next[0], ''])
      else cuts.push([items[newEnd - 1]![1], items[oldEnd - 1]![1], ''])
    }
    const added = value.slice(oldEnd).map((each) => written(each, path))
    if (newEnd <= oldEnd) return
    const end = items.at(-1)![1]
    const comma = /^\s*,/.exec(text.slice(end))?.[0]
    const line = text.indexOf('\n', end)
    if (ownLine && comma && line >= 0 && line < at[1]) {
      const indent = text.slice(lineStart(items[0]![0]), items[0]![0])
      cuts.push([line + 1, line + 1, added.map((each) => `${indent}${each},\n`).join('')])
    } else cuts.push([end, end, added.map((each) => `, ${each}`).join('')])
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
      else if (Array.isArray(before) && Array.isArray(now)) editList(pair.value, before, now, at)
      else cuts.push([...pair.value, written(now, at, text.slice(...pair.value))])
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
