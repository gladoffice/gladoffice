// SPDX-License-Identifier: Apache-2.0
/**
 * The layout of `document.json` (docs/spec/editors/design.md, The .glad file, Layout): one
 * text for one document, made for git's line diffs and merges. Keys in a fixed order, two
 * spaces of indent, a small object or list on one line, a larger one a field (an item) per
 * line, and the document, each page and every list of pages or elements always one per
 * line, so adding an element adds lines and changing one changes only its own. LF line ends
 * and a final newline. Numbers and strings are JSON's own (`JSON.stringify`: the shortest
 * text that reads back to the same number).
 */

/** the widest line that a small object or list is written on, indent included */
const WIDTH = 120
const INDENT = '  '

/** keys written first, in this order: what an object is */
const HEAD = ['schema', 'id', 'type', 'kind', 'name', 'x', 'y', 'width', 'height']
/** keys written last, in this order: the long lists of a level */
const TAIL = ['extensions', 'masters', 'page', 'pages', 'elements', 'children']
/** lists always written an item per line */
const LISTS = new Set(['masters', 'pages', 'elements', 'children'])
/** a key whose value is always spread: the lists, and a master's `page` */
const spreads = (key: string) => LISTS.has(key) || key === 'page'

const rank = (key: string): number => {
  const head = HEAD.indexOf(key)
  if (head >= 0) return head - HEAD.length
  const tail = TAIL.indexOf(key)
  return tail >= 0 ? 1 + tail : 0
}
/** the fixed order of a level's keys: HEAD, the rest in code-point order, TAIL */
const byRank = (a: string, b: string): number => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0)

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }

/** what JSON.stringify writes for a value, as a value (`toJSON`, undefined, non-finite) */
function jsonValue(value: unknown, inArray: boolean): Json | undefined {
  if (value && typeof (value as { toJSON?: unknown }).toJSON === 'function')
    value = (value as { toJSON(): unknown }).toJSON()
  if (value === undefined || typeof value === 'function' || typeof value === 'symbol')
    return inArray ? null : undefined
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'bigint') throw new TypeError('a bigint is not JSON')
  return value as Json
}

/** the entries of an object as JSON writes them, keys in their order (`keep` keeps the
 * object's own order: the contents of `extensions`, kept as they were written) */
function fields(object: Record<string, unknown>, keep: boolean): [string, Json][] {
  const out: [string, Json][] = []
  const keys = Object.keys(object)
  for (const key of keep ? keys : keys.sort(byRank)) {
    const value = jsonValue(object[key], false)
    if (value !== undefined) out.push([key, value])
  }
  return out
}

/** one line, or undefined when the value holds a list or a page that is always spread */
function inline(value: Json, keep: boolean): string | undefined {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  const parts: string[] = []
  if (Array.isArray(value)) {
    for (const item of value) {
      const line = inline(jsonValue(item, true)!, keep)
      if (line === undefined) return undefined
      parts.push(line)
    }
    return `[${parts.join(', ')}]`
  }
  for (const [key, item] of fields(value, keep)) {
    if (!keep && spreads(key)) return undefined
    const line = inline(item, keep || key === 'extensions')
    if (line === undefined) return undefined
    parts.push(`${JSON.stringify(key)}: ${line}`)
  }
  return `{${parts.join(', ')}}`
}

/**
 * `value` after `prefix` (the indent and the key), on one line when it fits and nothing in
 * it is always spread, else a field or an item per line. `spread` writes it a field or an
 * item per line whatever its size, `spreadItems` each of its items too (the pages).
 */
function write(
  value: Json,
  indent: string,
  prefix: string,
  keep: boolean,
  spread: boolean,
  spreadItems = false,
): string {
  if (!spread) {
    const line = inline(value, keep)
    if (line !== undefined && prefix.length + line.length <= WIDTH) return prefix + line
  }
  if (value === null || typeof value !== 'object') return prefix + JSON.stringify(value)
  const inner = indent + INDENT
  if (Array.isArray(value)) {
    if (!value.length) return `${prefix}[]`
    const items = value.map((item) => write(jsonValue(item, true)!, inner, inner, keep, spreadItems))
    return `${prefix}[\n${items.join(',\n')}\n${indent}]`
  }
  const entries = fields(value, keep)
  if (!entries.length) return `${prefix}{}`
  const lines = entries.map(([key, item]) => {
    const own = !keep && spreads(key)
    const label = `${inner}${JSON.stringify(key)}: `
    return write(item, inner, label, keep || key === 'extensions', own, own && key === 'pages')
  })
  return `${prefix}{\n${lines.join(',\n')}\n${indent}}`
}

/** `document.json`'s text for a document (already without its defaults). */
export function formatGladJson(doc: unknown): string {
  const value = jsonValue(doc, false)
  if (value === undefined) throw new TypeError('a document is an object')
  return `${write(value, '', '', false, true)}\n`
}
