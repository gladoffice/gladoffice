// SPDX-License-Identifier: Apache-2.0
// A YAML or JSON text with other values in it: only the text of what changed is written anew
// (docs/spec/site-content.md, 4).
import { Document, isAlias, isMap, isPair, isScalar, isSeq, parseDocument, visit } from 'yaml'
import type { Node, Pair, Scalar, YAMLMap, YAMLSeq } from 'yaml'
import { isData, same, type Data } from './data'

export class DataError extends Error {}

function parsed(text: string) {
  const document = parseDocument(text, { keepSourceTokens: true, logLevel: 'silent' })
  if (document.errors.length) throw new DataError(document.errors[0]!.message)
  return document
}

/** The values of a YAML or JSON text; an empty one has none. */
export function readData(text: string, json = false): unknown {
  try {
    if (json && text.trim()) return JSON.parse(text.replace(/^\ufeff/, ''))
    return parsed(text).toJS()
  } catch (error) {
    throw error instanceof DataError ? error : new DataError((error as Error).message)
  }
}

type Path = (string | number)[]
type Cut = [from: number, to: number, text: string]
/** where a pair or an item starts and ends */
type Span = [start: number, end: number]
type Tokens = { type: string; offset: number }[] | undefined

interface EditOptions {
  json?: boolean
  /** a date is written without quotes, as other tools write it; other text like one is quoted */
  isDate?: (path: Path) => boolean
}

const DAY = /^\d{4}-\d\d-\d\d(?:[T ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)?)?$/
// YAML 1.1 reads `yes` and a date as no text, and many site builders still do: they are quoted
const QUOTES = { compat: 'yaml-1.1' } as const
/** stands before a date or a number while a library writes it, which would quote or round it */
const BARE = 'gladoffice-bare-'
const signAt = (tokens: Tokens, type: string) => tokens?.find((each) => each.type === type)?.offset

/** `text` with the values of `wanted`: comments, order, quotes and spacing of all others stay. */
export function editData(text: string, wanted: unknown, options: EditOptions = {}): string {
  const { json = false, isDate = () => false } = options
  const was = readData(text, json)
  if (same(was ?? {}, wanted)) return text
  const eol = /\r?\n/.exec(text)?.[0] ?? '\n'
  const step = /\n([ \t]+)/.exec(text)?.[1]
  const withEol = (part: string) => part.replace(/\r?\n/g, eol)

  // a program's numbers have fewer digits than a file's (ids): one the file has is written as there
  const digits = new Map<unknown, Set<string>>()
  visit(parsed(text), {
    Scalar(key, { value, source }) {
      if (key === 'key' || typeof value !== 'number' || !source) return
      digits.set(value, (digits.get(value) ?? new Set()).add(source))
    },
  })
  function asInFile(value: unknown): unknown {
    if (typeof value !== 'number') return value
    const [source, other] = digits.get(value) ?? []
    if (other && Math.abs(value) > Number.MAX_SAFE_INTEGER)
      throw new DataError(`Two numbers cannot be told apart: ${source}, ${other}`)
    return source ? BARE + source : value
  }
  const asJson = (value: unknown, space?: string | number) =>
    JSON.stringify(value, (_, each: unknown) => asInFile(each), space).replace(
      new RegExp(`"${BARE}([^"]*)"`, 'g'),
      '$1',
    )

  /** what follows `key:` or `-`, its further lines below `indent` */
  function written(value: unknown, path: Path, indent: string, old?: Node | null, quoted = false) {
    if (json) return ` ${asJson(value, step).replace(/\n/g, `\n${indent}`)}`
    const made = new Document({ k: value }, QUOTES)
    const node = made.get('k', true) as unknown as Node
    if (
      isScalar(node) &&
      isScalar(old) &&
      typeof value === 'string' &&
      typeof old.value === 'string'
    )
      node.type = old.type as Scalar.Type
    visit(made, {
      Scalar(key, scalar, parents) {
        if (key === 'key') return
        scalar.value = asInFile(scalar.value)
        if (typeof scalar.value !== 'string' || scalar.value.startsWith(BARE)) return
        if (quoted) scalar.type = 'QUOTE_DOUBLE'
        if (!DAY.test(scalar.value)) return
        const names = parents.flatMap((each) => (isPair(each) ? [String(each.key)] : []))
        if (/^QUOTE/.test(scalar.type ?? '') || !isDate([...path, ...names.slice(1)])) return
        scalar.value = BARE + scalar.value
      },
    })
    if (isSeq(node)) node.flow = isSeq(old) ? !!old.flow : node.items.every(isScalar)
    const lines = made.toString({ lineWidth: 0, flowCollectionPadding: false }).trimEnd()
    return lines
      .slice(2)
      .replaceAll(BARE, '')
      .replace(/\n(?=.)/g, `\n${indent}`)
  }

  /** the values that changed, cut into the text */
  function patched(quoted: boolean): string {
    const cuts: Cut[] = []
    const lineStart = (at: number) => text.lastIndexOf('\n', at - 1) + 1
    const lineEnd = (at: number) => {
      const end = text[at - 1] === '\n' ? at - 1 : text.indexOf('\n', at)
      return end < 0 ? text.length : end + 1
    }
    const indentAt = (at: number) => {
      const before = text.slice(lineStart(at), at)
      return json ? /^\s*/.exec(before)![0] : ' '.repeat(before.length)
    }
    const spanOf = (start: number, sign: number, value?: Node | null): Span => [
      start,
      Math.max(value?.range?.[1] ?? 0, sign),
    ]

    /** another value after the sign that ends at `sign` */
    function replace(old: Node | null, sign: number, value: unknown, path: Path, indent: string) {
      const [start, end] = old?.range ?? [sign, sign]
      const next = written(value, path, indent, old, quoted)
      // an item in brackets has no sign: it starts where it is
      const bare = !!old && start === sign && end > start
      const filled = end > start
      const between = text.slice(sign, filled ? start : lineEnd(sign))
      const tail = filled && text[end - 1] === '\n' ? '\n' : ''
      const noted = between.includes('#')
      if (noted && next[0] === '\n') {
        // below the comment
        const at = sign + between.search(/(?:\r?\n[^\n]*)?$/)
        cuts.push([at, filled ? end : at, next + tail])
        return
      }
      const inLine =
        (bare || start > sign) && next[0] !== '\n' && (noted ? filled : !between.includes('\n'))
      cuts.push([
        inLine ? start : sign,
        noted && !filled ? sign : Math.max(end, sign),
        (inLine ? next.slice(1) : next) + tail,
      ])
    }

    function remove(spans: Span[], i: number, flow: boolean, leading: boolean) {
      const [start, end] = spans[i]!
      const line = lineStart(start)
      if (flow && !leading) cuts.push([spans[i - 1]![1], end, ''])
      // the first of a list item shares its line with the dash
      else if (flow || text.slice(line, start).trim()) cuts.push([start, spans[i + 1]![0], ''])
      else cuts.push([line, lineEnd(end), ''])
    }

    function append(spans: Span[], flow: boolean, made: string) {
      const [start] = spans[0]!
      const [, end] = spans.at(-1)!
      if (flow) {
        const lead = text.slice(lineStart(start), start)
        cuts.push([end, end, `,${lead.trim() ? ' ' : `\n${lead}`}${made}`])
        return
      }
      const at = lineEnd(end)
      const line = indentAt(start) + made
      cuts.push([at, at, text[at - 1] === '\n' ? `${line}\n` : `\n${line}`])
    }

    /** whether the change could be made inside of `node` */
    function edit(node: Node | null, old: unknown, value: unknown, path: Path): boolean {
      if (isMap(node) && isData(value) && isData(old)) return editMap(node, old, value, path)
      if (isSeq(node) && Array.isArray(value) && Array.isArray(old))
        return editSeq(node, old, value, path)
      return false
    }

    function editMap(map: YAMLMap, old: Data, value: Data, path: Path): boolean {
      const pairs = map.items as Pair<Node, Node | null>[]
      const flow = !!map.flow
      const names = pairs.map(({ key }) => String(isScalar(key) ? key.value : key))
      const first = names.findIndex((name) => Object.hasOwn(value, name))
      if (first < 0) return false
      const signs = pairs.map(
        ({ key, srcToken }) => (signAt(srcToken?.sep, 'map-value-ind') ?? key.range![1] - 1) + 1,
      )
      const spans = pairs.map((pair, i) => spanOf(pair.key.range![0], signs[i]!, pair.value))
      const indent = indentAt(spans[0]![0])
      names.forEach((name, i) => {
        const at = [...path, name]
        const node = pairs[i]!.value
        if (!Object.hasOwn(value, name)) remove(spans, i, flow, i < first)
        else if (!same(old[name], value[name]) && !edit(node, old[name], value[name], at))
          replace(node, signs[i]!, value[name], at, indent)
      })
      for (const name of Object.keys(value).filter((name) => !names.includes(name))) {
        const key = json ? JSON.stringify(name) : new Document(name, QUOTES).toString().trim()
        const inFlow = flow && !json
        const next = inFlow
          ? ` ${asJson(value[name])}`
          : written(value[name], [...path, name], indent, null, quoted)
        append(spans, flow, `${key}:${next}`)
      }
      return true
    }

    function editSeq(seq: YAMLSeq, old: unknown[], value: unknown[], path: Path): boolean {
      const items = seq.items as (Node | null)[]
      const flow = !!seq.flow
      if (!items.length || !value.length) return false
      // which item went where is told by the values: refused when two of their numbers look the same
      const changed = old.filter((each, i) => !same(each, value[i])).length
      if (changed > Number(value.length === old.length)) asJson(old)
      const tokens = (seq.srcToken as { items: { start: Tokens }[] }).items
      const starts = items.map((item, i) =>
        flow ? item!.range![0] : signAt(tokens[i]!.start, 'seq-item-ind')!,
      )
      const signs = starts.map((start) => (flow ? start : start + 1))
      const spans = items.map((item, i) => spanOf(starts[i]!, signs[i]!, item))
      // an item taken out of the middle leaves the ones after it as they are
      const least = Math.min(old.length, value.length)
      let head = 0
      while (head < least && same(old[head], value[head])) head++
      let tail = 0
      const shrunk = value.length <= old.length
      while (shrunk && tail < least - head && same(old.at(-1 - tail), value.at(-1 - tail))) tail++
      const [oldEnd, newEnd] = [old.length - tail, value.length - tail]
      /** where an item ends, with the comment behind it */
      const endOf = (i: number) => {
        const [, end] = spans[i]!
        const behind = flow || text[end - 1] === '\n' ? '' : text.slice(end, lineEnd(end))
        return end + (/^[ \t]+#[^\r\n]*/.exec(behind)?.[0].length ?? 0)
      }
      /** the text of an item that only moved, with its comments */
      const own = (item: unknown) => {
        const from = old.findIndex((each) => same(each, item))
        return from < 0 ? undefined : text.slice(signs[from], endOf(from)).trimEnd()
      }
      const movedAway = (i: number) =>
        value.some((each, to) => same(each, old[i]) && !same(each, old[to]))
      for (let i = head; i < Math.max(oldEnd, newEnd); i++) {
        const at = [...path, i]
        const indent = indentAt(starts[Math.min(i, starts.length - 1)]!)
        if (i >= newEnd) remove(spans, i, flow, !newEnd)
        else if (i >= oldEnd) {
          const next = (own(value[i]) ?? written(value[i], at, indent, null, quoted)).trimStart()
          append(spans, flow, flow ? next : `- ${next}`)
        } else if (!same(old[i], value[i])) {
          // where the old item moved away, its comments are not the new one's
          const moved =
            own(value[i]) ??
            (!flow && movedAway(i)
              ? ` ${written(value[i], at, indent, null, quoted).trimStart()}`
              : undefined)
          const end = endOf(i)
          if (moved !== undefined)
            cuts.push([signs[i]!, end, moved + (text[end - 1] === '\n' ? '\n' : '')])
          else if (!edit(items[i]!, old[i], value[i], at)) {
            if (typeof value[i] === 'object') return false
            replace(items[i]!, signs[i]!, value[i], at, indent)
          }
        }
      }
      return true
    }

    if (!edit(parsed(text).contents as Node | null, was, wanted, []))
      throw new DataError('These values have no place in the text.')
    // from the end; where a cut and an addition meet, the cut goes first
    const order = cuts.map((cut, i) => ({ cut, i, adds: cut[0] === cut[1] }))
    order.sort((a, b) => b.cut[0] - a.cut[0] || Number(a.adds) - Number(b.adds) || b.i - a.i)
    return order.reduce(
      (out, { cut: [from, to, put] }) => out.slice(0, from) + withEol(put) + out.slice(to),
      text,
    )
  }

  /** the library's own writing: comments and order stay, spacing may not */
  function rewritten(): string {
    const document = parsed(text)
    // an alias of a value that changes would change too: each gets its own copy
    visit(document, {
      Alias: (_, alias) => alias.resolve(document)?.clone() as Node | undefined,
    })
    visit(document, {
      Node(key, node) {
        if (!isAlias(node)) delete node.anchor
        if (key !== 'key' && isScalar(node) && typeof node.value === 'number' && node.source)
          node.value = BARE + node.source
      },
    })
    const set = (path: string[], old: unknown, value: unknown): void => {
      if (same(old, value)) return
      if (!isData(old) || !isData(value))
        return document.setIn(path, typeof value === 'object' ? document.createNode(value) : value)
      for (const key of Object.keys(old))
        if (!Object.hasOwn(value, key)) document.deleteIn([...path, key])
      for (const key of Object.keys(value)) set([...path, key], old[key], value[key])
    }
    set([], was, wanted)
    visit(document, {
      Scalar(key, node) {
        if (key !== 'key') node.value = asInFile(node.value)
      },
    })
    return withEol(document.toString({ lineWidth: 0 }).replaceAll(BARE, ''))
  }

  /** all values anew, after what a text without values has */
  function whole(): string {
    if (json) return withEol(`${asJson(wanted, step ?? 2)}\n`)
    const kept = text.trim() ? `${text.trimEnd()}\n` : ''
    if (!isData(wanted)) return withEol(kept + new Document(wanted, QUOTES).toString())
    const lines = Object.entries(wanted).map(
      ([name, value]) =>
        `${new Document(name, QUOTES).toString().trim()}:${written(value, [name], '')}\n`,
    )
    return withEol(kept + lines.join(''))
  }

  // each is a proposal: its text must read as what was wanted
  const ways = [() => patched(false), () => patched(true), json ? whole : rewritten]
  for (const way of was == null ? [whole] : ways)
    try {
      const out = way()
      if (same(readData(out, json) ?? {}, wanted)) return out
    } catch {
      // the next way
    }
  throw new DataError('These values cannot be written.')
}
