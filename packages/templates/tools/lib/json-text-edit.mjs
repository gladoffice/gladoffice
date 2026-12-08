// SPDX-License-Identifier: MIT
/**
 * Edits of a JSON text that keep every other byte (IMAGES.md, Cut-outs: fixing the catalogue
 * in bulk). A path is a list of object keys and array indexes from the root.
 */
import { jsonSpans } from '../images/shape-pictures-core.mjs'

/** the node a path names, with its parent and its index there (null node when missing) */
function locate(text, path, root = jsonSpans(text)) {
  let node = root
  let parent = null
  let index = -1
  for (const step of path) {
    if (!node) return { parent: null, index: -1, node: null }
    parent = node
    if (node.type === 'object') {
      // a key named twice: the last one, the one JSON.parse reads
      index = node.entries.findLastIndex((e) => e.key === step)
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

/** the indentation one level adds in a container (its first member's against its own), else 2 */
function unitOf(text, container) {
  const first =
    container?.type === 'object' ? container.entries[0]?.kStart : container?.items?.[0]?.start
  if (first === undefined) return 2
  const step = lineIndent(text, first).length - lineIndent(text, container.start).length
  return step > 0 ? step : 2
}

/** a value as JSON: laid out over lines (`unit` spaces deeper per level) when its container is */
function format(value, multiline, indent, unit = 2) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (multiline) return JSON.stringify(value, null, unit).replace(/\n/g, `\n${indent}`)
  if (Array.isArray(value)) return `[${value.map((v) => format(v, false)).join(', ')}]`
  const keys = Object.entries(value).map(([k, v]) => `${JSON.stringify(k)}: ${format(v, false)}`)
  return `{${keys.join(', ')}}`
}

const slice = (text, a, b) => text.slice(a, b)

/**
 * the text with the value at `path` set: replaced where it is, else a new key after the first
 * of the keys `after` names that the object has, else a new last key
 */
export function setAt(text, path, value, after = []) {
  const { parent, node } = locate(text, path)
  if (node) {
    const multiline = slice(text, parent.start, parent.end).includes('\n')
    const indent = lineIndent(text, node.start)
    const unit = unitOf(text, parent)
    return text.slice(0, node.start) + format(value, multiline, indent, unit) + text.slice(node.end)
  }
  const { node: obj } = locate(text, path.slice(0, -1))
  if (!obj || obj.type !== 'object') throw new Error(`no object at ${JSON.stringify(path)}`)
  const key = JSON.stringify(path.at(-1))
  const n = obj.entries.length
  if (!n)
    return `${text.slice(0, obj.start)}{${key}: ${format(value, false)}}${text.slice(obj.end)}`
  const at = after.map((k) => obj.entries.findIndex((e) => e.key === k)).find((i) => i >= 0)
  if (at !== undefined && at < n - 1) {
    // between two keys: the separator after the key it follows, which holds the comma
    const prev = obj.entries[at]
    const sep = slice(text, prev.node.end, obj.entries[at + 1].kStart)
    const indent = lineIndent(text, prev.kStart)
    const body = `${sep}${key}: ${format(value, sep.includes('\n'), indent, unitOf(text, obj))}`
    return text.slice(0, prev.node.end) + body + text.slice(prev.node.end)
  }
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

/**
 * the text with the scalars at many existing paths replaced at once (the text is read once, so
 * a bulk edit of a large file costs one pass instead of one per path)
 * @param {string} text
 * @param {{ path: (string|number)[], value: string | number | boolean | null }[]} edits
 */
export function setScalarsAt(text, edits) {
  const root = jsonSpans(text)
  const spans = edits.map(({ path, value }) => {
    const { node } = locate(text, path, root)
    if (!node) throw new Error(`nothing at ${JSON.stringify(path)}`)
    return { start: node.start, end: node.end, text: JSON.stringify(value) }
  })
  let out = text
  for (const s of spans.sort((a, b) => b.start - a.start))
    out = out.slice(0, s.start) + s.text + out.slice(s.end)
  return out
}

/**
 * the text with `values` put into an array before its item at `path`, each laid out as the
 * array's items are (on lines of their own at the item's indentation, or inline)
 */
export function insertBefore(text, path, values) {
  const { parent, node } = locate(text, path)
  if (!node || parent?.type !== 'array') throw new Error(`no array item at ${JSON.stringify(path)}`)
  const multiline = slice(text, parent.start, parent.end).includes('\n')
  const indent = lineIndent(text, node.start)
  const unit = unitOf(text, parent)
  const sep = multiline ? `,\n${indent}` : ', '
  const body = values.map((v) => format(v, multiline, indent, unit)).join(sep)
  return text.slice(0, node.start) + body + sep + text.slice(node.start)
}

/** the text with `values` put at the end of the non-empty array at `path`, laid out as its items are */
export function appendTo(text, path, values) {
  const { node } = locate(text, path)
  if (node?.type !== 'array' || !node.items.length)
    throw new Error(`no non-empty array at ${JSON.stringify(path)}`)
  const last = node.items.at(-1)
  const multiline = slice(text, node.start, node.end).includes('\n')
  const indent = lineIndent(text, last.start)
  const unit = unitOf(text, node)
  const sep = multiline ? `,\n${indent}` : ', '
  const body = values.map((v) => sep + format(v, multiline, indent, unit)).join('')
  return text.slice(0, last.end) + body + text.slice(last.end)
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
