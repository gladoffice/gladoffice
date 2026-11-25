// SPDX-License-Identifier: Apache-2.0
/**
 * JSON laid out for git's line diffs and merges: one text for one value. Keys in a fixed
 * order (the `head` keys first, the `tail` keys last, the rest in code-point order), two
 * spaces of indent, a small object or list on one line (at most `width` columns, indent
 * included), a larger one a field (an item) per line. The value of a `spread` key is always
 * an item (a field) per line, and each item of an `items` key is itself always a field per
 * line, so adding an entry adds lines and changing one changes only its own. Numbers and
 * strings are JSON's own (`JSON.stringify`). No final newline: the caller places the text.
 * Used by the SVG editor's saved file (docs/spec/svg-editor.md, Git-friendly layout).
 */

export interface JsonLinesLayout {
  /** keys written first, in this order */
  head?: readonly string[]
  /** keys written last, in this order */
  tail?: readonly string[]
  /** keys whose value is always written an item (or a field) per line */
  spread?: readonly string[]
  /** keys whose items (or whose fields' values) are each always written a field per line */
  items?: readonly string[]
  /** keys whose object keeps its own key order (an order that means something, such as the
   * attributes of an element), all the way down */
  keep?: readonly string[]
  /** Objects whose fields and nested values keep their incoming key order. */
  keepObject?: (value: object) => boolean
  /** the widest line a small object or list is written on, indent included (100) */
  width?: number
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }

const INDENT = '  '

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

/** Formats `value` as JSON in the given layout. */
export function formatJsonLines(value: unknown, layout: JsonLinesLayout = {}): string {
  const head = layout.head ?? []
  const tail = layout.tail ?? []
  const spread = new Set(layout.spread ?? [])
  const items = new Set(layout.items ?? [])
  const keep = new Set(layout.keep ?? [])
  const width = layout.width ?? 100
  const rank = (key: string): number => {
    const h = head.indexOf(key)
    if (h >= 0) return h - head.length
    const t = tail.indexOf(key)
    return t >= 0 ? 1 + t : 0
  }
  const order = (a: string, b: string): number => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0)

  const fields = (object: { [key: string]: unknown }, kept: boolean): [string, Json][] => {
    const out: [string, Json][] = []
    const keys = Object.keys(object)
    for (const key of kept ? keys : keys.sort(order)) {
      const item = jsonValue(object[key], false)
      if (item !== undefined) out.push([key, item])
    }
    return out
  }

  /** one line, or undefined when the value holds a key that is always spread */
  const inline = (item: Json, kept: boolean): string | undefined => {
    if (item === null || typeof item !== 'object') return JSON.stringify(item)
    kept ||= layout.keepObject?.(item) === true
    const parts: string[] = []
    if (Array.isArray(item)) {
      for (const each of item) {
        const line = inline(jsonValue(each, true)!, kept)
        if (line === undefined) return undefined
        parts.push(line)
      }
      return `[${parts.join(', ')}]`
    }
    for (const [key, each] of fields(item, kept)) {
      if (!kept && (spread.has(key) || items.has(key))) return undefined
      const line = inline(each, kept || keep.has(key))
      if (line === undefined) return undefined
      parts.push(`${JSON.stringify(key)}: ${line}`)
    }
    return `{${parts.join(', ')}}`
  }

  /** `item` after `prefix` (the indent and the key), on its line and the lines below; `open`
   * writes it a field (an item) per line, `each` writes each of its fields (items) so */
  const write = (
    item: Json,
    indent: string,
    prefix: string,
    open: boolean,
    each: boolean,
    kept: boolean,
  ): string => {
    if (item && typeof item === 'object') kept ||= layout.keepObject?.(item) === true
    if (!open) {
      const line = inline(item, kept)
      if (line !== undefined && prefix.length + line.length <= width) return prefix + line
    }
    if (item === null || typeof item !== 'object') return prefix + JSON.stringify(item)
    const inner = indent + INDENT
    if (Array.isArray(item)) {
      if (!item.length) return `${prefix}[]`
      const lines = item.map((one) => write(jsonValue(one, true)!, inner, inner, each, false, kept))
      return `${prefix}[\n${lines.join(',\n')}\n${indent}]`
    }
    const entries = fields(item, kept)
    if (!entries.length) return `${prefix}{}`
    const lines = entries.map(([key, one]) => {
      const laid = !kept && (spread.has(key) || items.has(key))
      const prefixed = `${inner}${JSON.stringify(key)}: `
      return write(one, inner, prefixed, each || laid, !kept && items.has(key), kept || keep.has(key))
    })
    return `${prefix}{\n${lines.join(',\n')}\n${indent}}`
  }

  const root = jsonValue(value, false)
  if (root === undefined) throw new TypeError('the value is not JSON')
  return write(root, '', '', true, false, false)
}
