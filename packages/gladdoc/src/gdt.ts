// SPDX-License-Identifier: Apache-2.0
// The block lines of a `.gdt` file (docs/format/gladdoc.md, The text format): parse with line
// numbers and strict attribute keys, and write.
import { CONFLICT_LINE } from '@gladoffice/gladformat'
import { GladdocError } from './errors'
import { quote } from './inline'

export type AttrV = string | true
export interface Blk {
  id: string
  kind: string
  attrs: [string, AttrV][]
  /** content lines, without the `| ` */
  content: string[]
  kids: Blk[]
  /** 1-based line of the block's header in its file (0 when made by the writer) */
  line: number
  /** the id came from the source (`w14:paraId`, a container's own name) */
  explicit?: boolean
}

const PARA = [
  's',
  'jc',
  'il',
  'ir',
  'fl',
  'hg',
  'sb',
  'sa',
  'ls',
  'lr',
  'kn',
  'kl',
  'pb',
  'num',
  'lvl',
  'x',
]
const CONTAINER = ['xid', 'author', 'date', 'initials', 'type', 'done', 'parent']
/** the attribute keys of each block kind; containers also keep prefixed XML attributes */
export const BLOCK_ATTRS: Readonly<Record<string, readonly string[]>> = {
  p: PARA,
  ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`h${i + 1}`, PARA])),
  tbl: ['s', 'grid', 'x'],
  row: ['x'],
  cell: ['w', 'span', 'vm', 'x'],
  raw: ['x'],
  comment: CONTAINER,
  footnote: CONTAINER,
  endnote: CONTAINER,
}
/** kinds that may have content lines */
const TEXTUAL = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7', 'h8', 'h9'])
export const CONTAINERS = new Set(['comment', 'footnote', 'endnote'])
/** the decoded comment's wished-for integer id, removed when the ids are allocated */
export const XID_HINT = 'gladdoc-xid'
/** a container block's XML attributes, as the decoder writes them (its namespace declarations
 * included: the references resolve prefixes by them) */
export function containerAttrs(b: Blk): [string, string][] {
  const xid = new Map(b.attrs).get('xid')
  // a comment's xid is only a wish: the reader keeps it when no other comment has it
  const attrs: [string, string][] =
    b.kind === 'comment'
      ? [['w:id', b.id], ...(typeof xid === 'string' ? [[XID_HINT, xid] as [string, string]] : [])]
      : [['w:id', typeof xid === 'string' ? xid : b.id]]
  for (const [k, v] of b.attrs)
    if (k !== 'xid' && k !== 'done' && k !== 'parent')
      attrs.push([k.includes(':') ? k : 'w:' + k, String(v)])
  return attrs
}
/** A table holds rows, a row cells, a cell or a container blocks; a paragraph or raw block none. */
const holds = (parent: string, kid: string): boolean =>
  parent === 'tbl'
    ? kid === 'row'
    : parent === 'row'
      ? kid === 'cell'
      : (parent === 'cell' || CONTAINERS.has(parent)) &&
        kid !== 'row' &&
        kid !== 'cell' &&
        !CONTAINERS.has(kid)

/** a line a git conflict leaves */

export function blkToLines(b: Blk, depth: number, out: string[]): void {
  const ind = '  '.repeat(depth)
  let head = `${ind}${b.id} ${b.kind}`
  for (const [k, v] of b.attrs) head += v === true ? ' ' + k : ` ${k}=${quote(v)}`
  if (b.content.length) head += ' | ' + b.content[0]
  out.push(head)
  for (const c of b.content.slice(1)) out.push(ind + '| ' + c)
  for (const k of b.kids) blkToLines(k, depth + 1, out)
}

/** Parse block lines; `first` is the line number of `lines[0]`. Directives (`#…`) are skipped. */
export function parseBlocks(lines: string[], path: string, first = 1): Blk[] {
  const roots: Blk[] = []
  const stack: Blk[] = []
  lines.forEach((raw, idx) => {
    const line = first + idx
    const fail = (msg: string): never => {
      throw new GladdocError('syntax', msg, path, line)
    }
    if (CONFLICT_LINE.test(raw))
      throw new GladdocError('conflict', 'a git conflict marker', path, line)
    if (!raw.trim() || raw.startsWith('#')) return
    // `s`: text may hold U+2028 or U+2029, which `.` alone does not match
    const m = /^((?: {2})*)(.*)$/s.exec(raw)!
    const depth = m[1]!.length / 2
    const rest = m[2]!
    if (rest.startsWith(' ')) fail('indentation is two spaces per level')
    if (rest === '|' || rest.startsWith('| ')) {
      const owner = stack[depth]
      if (!owner || stack.length !== depth + 1 || !TEXTUAL.has(owner.kind))
        fail('a continuation line without a paragraph above it')
      owner!.content.push(rest.slice(2))
      return
    }
    const hm = /^([0-9a-f]{8}) ([a-z0-9]+)/.exec(rest)
    if (!hm) fail('a block line starts with an 8-digit hex id and a kind')
    const kind = hm![2]!
    const keys = BLOCK_ATTRS[kind]
    if (!keys) fail(`unknown block kind "${kind}"`)
    const b: Blk = { id: hm![1]!, kind, attrs: [], content: [], kids: [], line }
    let i = hm![0].length
    while (i < rest.length) {
      if (rest[i] !== ' ') fail('attributes are separated by one space')
      i++
      if (rest[i] === '|' && (i + 1 >= rest.length || rest[i + 1] === ' ')) {
        if (!TEXTUAL.has(kind)) fail(`a ${kind} block has no text`)
        b.content.push(rest.slice(i + 2))
        break
      }
      let k = ''
      while (i < rest.length && /[A-Za-z0-9_:.-]/.test(rest[i]!)) k += rest[i++]
      if (!k) fail('an attribute name')
      if (!keys!.includes(k) && !(CONTAINERS.has(kind) && k.includes(':')))
        fail(`unknown attribute "${k}" of ${kind}`)
      if (b.attrs.some(([a]) => a === k)) fail(`attribute "${k}" twice`)
      if (rest[i] !== '=') {
        b.attrs.push([k, true])
        continue
      }
      i++
      let v = ''
      if (rest[i] === '"') {
        i++
        while (i < rest.length && rest[i] !== '"') {
          if (rest[i] === '\\') i++
          v += rest[i++] ?? ''
        }
        if (i >= rest.length) fail('unterminated quoted value')
        i++
      } else while (i < rest.length && rest[i] !== ' ') v += rest[i++]
      b.attrs.push([k, v])
    }
    if (depth > stack.length) fail('indented deeper than its parent')
    const parent = depth ? stack[depth - 1]! : undefined
    if (parent && !holds(parent.kind, kind))
      fail(`a ${parent.kind} block cannot hold a ${kind} block`)
    stack.length = depth + 1
    stack[depth] = b
    if (depth === 0) roots.push(b)
    else stack[depth - 1]!.kids.push(b)
  })
  return roots
}
