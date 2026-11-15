// SPDX-License-Identifier: MIT
/**
 * Edits of a JSON text that keep every other byte (IMAGES.md, Cut-outs: fixing the catalogue
 * in bulk). A path is a list of object keys and array indexes from the root.
 */
import { jsonSpans } from '../images/shape-pictures-core.mjs'

/** the node a path names, with its parent and its index there (null node when missing) */
function locate(text, path) {
  let node = jsonSpans(text)
  let parent = null
  let index = -1
  for (const step of path) {
    if (!node) return { parent: null, index: -1, node: null }
    parent = node
    if (node.type === 'object') {
      index = node.entries.findIndex((e) => e.key === step)
      node = index < 0 ? null : node.entries[index].node
    } else if (node.type === 'array') {
      index = Number(step)
      node = node.items[index] ?? null
    } else throw new Error(`${JSON.stringify(path)}: ${step} is inside a ${node.type}`)
  }
  return { parent, index, node }
}

/** the indentation of the line that holds `pos` */
function lineIndent(text, pos) {
  const start = text.lastIndexOf('\n', pos - 1) + 1
  return /** @type {RegExpExecArray} */ (/^[ \t]*/.exec(text.slice(start)))[0]
}

/** a value as JSON: laid out over lines (2 spaces deeper per level) when its container is */
function format(value, multiline, indent) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (multiline) return JSON.stringify(value, null, 2).replace(/\n/g, `\n${indent}`)
  if (Array.isArray(value)) return `[${value.map((v) => format(v, false)).join(', ')}]`
  const keys = Object.entries(value).map(([k, v]) => `${JSON.stringify(k)}: ${format(v, false)}`)
  return `{${keys.join(', ')}}`
}

const slice = (text, a, b) => text.slice(a, b)

/** the text with the value at `path` set: replaced where it is, else a new last key */
export function setAt(text, path, value) {
  const { parent, node } = locate(text, path)
  if (node) {
    const multiline = slice(text, parent.start, parent.end).includes('\n')
    const indent = lineIndent(text, node.start)
    return text.slice(0, node.start) + format(value, multiline, indent) + text.slice(node.end)
  }
  const { node: obj } = locate(text, path.slice(0, -1))
  if (!obj || obj.type !== 'object') throw new Error(`no object at ${JSON.stringify(path)}`)
  const key = JSON.stringify(path.at(-1))
  const n = obj.entries.length
  if (!n)
    return `${text.slice(0, obj.start)}{${key}: ${format(value, false)}}${text.slice(obj.end)}`
  const last = obj.entries[n - 1]
  // the separator the object already uses between two keys
  const sep =
    n > 1
      ? slice(text, obj.entries[n - 2].node.end, last.kStart)
      : `,${slice(text, obj.start + 1, last.kStart)}`
  const multiline = sep.includes('\n')
  const body = `${sep}${key}: ${format(value, multiline, lineIndent(text, last.kStart))}`
  return text.slice(0, last.node.end) + body + text.slice(last.node.end)
}

/** the text without the key or item at `path`, its comma and the space before it */
export function deleteAt(text, path) {
  const { parent, index, node } = locate(text, path)
  if (!node) throw new Error(`nothing at ${JSON.stringify(path)}`)
  const spans =
    parent.type === 'object'
      ? parent.entries.map((e) => ({ start: e.kStart, end: e.node.end }))
      : parent.items.map((i) => ({ start: i.start, end: i.end }))
  let out
  if (spans.length === 1) {
    out =
      text.slice(0, parent.start) +
      (parent.type === 'object' ? '{}' : '[]') +
      text.slice(parent.end)
  } else if (index > 0) out = text.slice(0, spans[index - 1].end) + text.slice(spans[index].end)
  else out = text.slice(0, spans[0].start) + text.slice(spans[1].start)
  return out
}

/** the value at a path of a parsed JSON value */
export function valueAt(root, path) {
  let v = root
  for (const step of path) v = v?.[step]
  return v
}
