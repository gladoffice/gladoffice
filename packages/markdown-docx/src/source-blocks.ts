// SPDX-License-Identifier: Apache-2.0
// A Markdown file's own text in a save: every block that is still what was read is written as the
// file has it, only the others anew (docs/spec/docs-markdown-ui.md, Source text of blocks).
import type { JSONContent, MarkdownToken } from '@tiptap/core'

/** A block with its text in the file, `gap` up to the next block and `lead` before the first one. */
export interface SourceBlock extends JSONContent {
  raw?: string
  gap?: string
  lead?: string
  content?: SourceBlock[]
}

const DEFINITION = /^ {0,3}(\[.+?\]):/
const DEFINITIONS = new RegExp(DEFINITION, 'gm')

/**
 * Notes on `nodes` where they stand in `text`, the source `tokens` were made from; `read` has the
 * nodes of each token but blank space, whose further lines are empty paragraphs. The texts join up
 * to `text`, or there are none.
 */
export function keepSource(
  nodes: SourceBlock[],
  read: SourceBlock[][],
  tokens: MarkdownToken[],
  text: string,
): void {
  // a list has the length of its items: a token can be read as several
  const lengths = new Map(nodes.map((node) => [node, node.raw?.length ?? 0]))
  for (const node of nodes) Object.assign(node, { lead: '', raw: '', gap: '' })
  let [at, end, k] = [0, 0, 0]
  let last: SourceBlock | undefined
  const cut = (to: number) => {
    // marked goes on after the length of a raw, and that of a quote with lazy lines is longer than
    // its text: a block starts a line
    const inLine = to < text.length && text[to] !== '\n' && text[to - 1] !== '\n'
    const part = text.slice(at, Math.max(at, inLine ? text.lastIndexOf('\n', to) + 1 : to))
    at += part.length
    return part
  }
  const rest = (to: number) => {
    const part = cut(to)
    if (last) last.gap += part
    else if (nodes[0]) nodes[0].lead += part
  }
  for (const token of tokens) {
    const line = token.raw!.split('\n', 1)[0]!
    // marked leaves out a definition with the label of another
    if (DEFINITION.test(text.slice(end)))
      while (end < text.length && !text.startsWith(line, end))
        end = text.indexOf('\n', end) + 1 || text.length
    rest(end)
    const start = end
    end += token.raw!.length
    const own = token.type === 'space' ? [] : read[k++]!
    let to = start
    own.forEach((node, i) => {
      to += lengths.get(node) ?? 0
      const part = cut(i === own.length - 1 ? end : to)
      node.raw = part.replace(/\n\s*$/, '')
      node.gap = part.slice(node.raw.length)
      last = node
    })
    rest(end)
  }
  if (DEFINITION.test(text.slice(end))) rest(text.length)
  const joined = nodes.map(({ lead, raw, gap }) => `${lead}${raw}${gap}`).join('')
  if (joined !== text) for (const node of nodes) node.raw = undefined
}

/** The source texts of a parsed document alone, in its shape. */
export const sourceOf = ({ raw, gap, lead, content }: SourceBlock): SourceBlock => ({
  raw,
  gap,
  lead,
  content: content?.every((node) => node.raw !== undefined) ? content.map(sourceOf) : undefined,
})

/** `node` with those texts, as deep as both have the same shape. */
export function withSource(node: JSONContent, { content, ...texts }: SourceBlock): SourceBlock {
  const same = content && node.content?.length === content.length
  return {
    ...node,
    ...texts,
    content: same ? node.content!.map((each, i) => withSource(each, content[i]!)) : node.content,
  }
}

const plain = ({ raw, gap, lead, content, ...node }: SourceBlock): JSONContent => ({
  ...node,
  content: content?.[0]?.raw === undefined ? content : content.map(plain),
})
const dataOf = (node: SourceBlock) => JSON.stringify(plain(node))

/**
 * For each node the block `i` it was, or -1: the `same` one, wherever it went, or else the changed
 * one in its place.
 */
function pair(
  nodes: JSONContent[],
  blocks: SourceBlock[],
  keyOf: (node: JSONContent) => string,
): { i: number; same: boolean }[] {
  if (!blocks.length) return nodes.map(() => ({ i: -1, same: false }))
  // most blocks are equal as data; only the others are written to be compared
  const [now, then] = [nodes, blocks].map((all) => all.map(dataOf)) as [string[], string[]]
  const [inNow, inThen] = [new Set(now), new Set(then)]
  const keys = now.map((data, j) => (inThen.has(data) ? data : keyOf(nodes[j]!)))
  const was = then.map((data, i) => (inNow.has(data) ? data : keyOf(blocks[i]!)))
  const at = keys.map(() => -1)
  const free = new Map<string, Set<number>>()
  was.forEach((key, i) => free.set(key, (free.get(key) ?? new Set()).add(i)))
  const take = (j: number, i: number) => {
    at[j] = i
    free.get(was[i]!)!.delete(i)
  }
  for (let end = 1; end <= keys.length && end <= was.length; end++) {
    if (keys.at(-end) !== was.at(-end)) break
    take(keys.length - end, was.length - end)
  }
  let next = 0
  keys.forEach((key, j) => {
    const rest = free.get(key)
    if (at[j]! < 0 && rest?.size) take(j, rest.has(next) ? next : [...rest][0]!)
    if (at[j]! >= 0) next = at[j]! + 1
  })
  next = 0
  nodes.forEach((node, j) => {
    for (let i = next; at[j]! < 0 && free.get(was[i]!)?.has(i); i++)
      if (blocks[i]!.type === node.type) take(j, i)
    if (at[j]! >= 0) next = at[j]! + 1
    // a copy of a block that is still there
    else if (node.content?.length) at[j] = was.indexOf(keys[j]!)
    // the rest of a list or quote that was split
    if (at[j]! < 0 && /List$|quote$/.test(node.type!)) {
      const parts = new Set(node.content?.map(dataOf))
      at[j] = blocks.findIndex(
        ({ type, content }) =>
          type === node.type && content?.some((part) => parts.has(dataOf(part))),
      )
    }
  })
  return at.map((i, j) => ({ i, same: i >= 0 && keys[j] === was[i] }))
}

const MARKER = /^( *)(?:[-*+]|(\d+)([.)]))([ \t]*)/
const FENCE = /^ {0,3}(`{3,}|~{3,})/
const isEmpty = (node?: JSONContent) => node?.type === 'paragraph' && !node.content?.length
const textsAround = ({ lead, gap, content }: SourceBlock): string[] => [
  lead ?? '',
  ...(content ?? []).flatMap(textsAround),
  gap ?? '',
]

/** marked reads a tab as spaces: the lines and indents of `raw` that have them get them back. */
function withTabs(text: string, raw?: string | false): string {
  const tabs = new Map<string, string>()
  for (const [line, indent] of (raw || '').matchAll(/^([ \t]*\t[ \t]*).*/gm))
    for (const each of [line, indent!]) tabs.set(each.replace(/\t/g, '    '), each)
  if (!tabs.size) return text
  return text.replace(
    /^( +)(.*)/gm,
    (line, indent, rest) => tabs.get(line) ?? (tabs.get(indent) ?? indent) + rest,
  )
}

/**
 * A document as Markdown: its containers here, any other block by `leaf`. `was` is the document as
 * it was read, with its source.
 */
export function writeBlocks(
  document: JSONContent,
  was: SourceBlock | undefined,
  leaf: (node: JSONContent) => string,
): string {
  /** the text between blocks that lost its place: blank, or link definitions */
  const lost: string[] = []
  const keys = new WeakMap<JSONContent, string>()

  /** What a block is written as without its source: no change the file can show is missed. */
  function keyOf(node: JSONContent): string {
    const { type = '', attrs } = node
    const text = () =>
      /Item$/.test(type) ? children(node) : type === 'tableRow' ? writeRow(node) : write(node)
    if (!keys.has(node)) keys.set(node, `${type} ${attrs?.checked} ${text()}`)
    return keys.get(node)!
  }

  function children(parent: JSONContent, old?: SourceBlock): string {
    const blocks = old?.content?.[0]?.raw === undefined ? [] : old.content
    const nodes = parent.content ?? []
    const at = pair(nodes, blocks, keyOf)
    const root = parent === document
    const list = /List$/.test(parent.type!)
    const item = /Item$/.test(parent.type!)
    // the editor keeps a line to write on after the last block
    while (root && at.length > 1 && isEmpty(nodes[at.length - 1]) && !at.at(-1)!.same) at.pop()
    const written = new Set<number>()
    const end = blocks.length - 1
    const gapAfter = (i: number) => (i === -1 ? blocks[0]?.lead : blocks[i]?.gap) ?? ''
    let [out, last] = ['', '']
    let afterList = false
    at.forEach(({ i, same }, j) => {
      const node = nodes[j]!
      const block = blocks[i]
      const before = j ? at[j - 1]!.i : -1
      const kept = !!block && i === before + 1 && (!j || before >= 0)
      const followed = at[j + 1] ? at[j + 1]!.i === i + 1 : i === blocks.length - 1
      const asIs = same ? asRead(block!.raw!, kept || !afterList || list, followed) : undefined
      const text = list
        ? writeItem(parent, j, blocks, i, asIs)
        : (asIs ?? withTabs(write(node, block), root && block?.raw))
      const afterText = nodes[j - 1]?.type === 'paragraph' && !isEmpty(nodes[j - 1])
      const parted = [before, i - 1].filter(
        (each) =>
          !kept && each !== end && !written.has(each) && gapAfter(each).search(DEFINITIONS) >= 0,
      )
      let gap = '\n\n'
      if (parted.length) {
        for (const each of parted) {
          gap += `${gapAfter(each).trim()}\n\n`
          written.add(each)
        }
        if (!out) gap = gap.slice(2)
      } else if (!j || kept) {
        gap = kept ? gapAfter(before) : ''
        if (kept) written.add(before)
        // an item without text does not end a paragraph
        if (
          afterText &&
          !same &&
          !/\n\s*\n/.test(gap) &&
          /^(?:[-*+]|\d+[.)])\s*(?:\n|$)/.test(text)
        )
          gap = '\n\n'
      } else if (list) gap = /^\n+$/.test(blocks[0]?.gap ?? '') ? blocks[0]!.gap! : '\n'
      else if (item && afterText && /^(?:[-*+] |1[.)] |`{3}|~{3}|>)/.test(text)) gap = '\n'
      if (item && j && !out) gap = '\n'
      // not asked of `out`, which would be joined for each block
      if (text && out && !(gap || last).endsWith('\n')) gap += '\n\n'
      out += gap + text
      last = text || gap || last
      if (text) afterList = /List$/.test(node.type!)
    })
    if (end >= 0 && at.at(-1)?.i === end) {
      written.add(end)
      out += root ? blocks[end]!.gap : blocks[end]!.gap!.trimEnd()
      // written on the empty line the file ended with
      if (root && !blocks[end]!.raw && !out.endsWith('\n')) out += '\n'
    } else if (root && was) out = `${out.trimEnd()}\n`
    if (blocks[0] && !written.has(-1)) lost.push(blocks[0].lead ?? '')
    const left = new Set(at.map(({ i }) => i))
    blocks.forEach((block, i) => {
      if (!left.has(i)) lost.push(...textsAround({ ...block, gap: '' }))
      if (!written.has(i)) lost.push(block.gap!)
    })
    return out
  }

  /** A block's own text, unless it would read otherwise where the block stands now. */
  function asRead(raw: string, indented: boolean, followed: boolean): string | undefined {
    const fence = FENCE.exec(raw)?.[1]
    if (
      fence &&
      !followed &&
      !FENCE.exec(raw.split('\n').slice(1).at(-1) ?? '')?.[1]!.startsWith(fence)
    )
      return
    if (indented || !/^[ \t]/.test(raw)) return raw
    // under a list, an indent belongs to its last item
    const indent = /^ {1,3}(?=\S)/.exec(raw)?.[0].length
    return indent ? raw.replace(new RegExp(`^ {1,${indent}}`, 'gm'), '') : undefined
  }

  function writeItem(
    list: JSONContent,
    j: number,
    blocks: SourceBlock[],
    i: number,
    asIs?: string,
  ) {
    const node = list.content![j]!
    const raw = (blocks[i] ?? blocks[0])?.raw ?? ''
    const [, indent = '', own, dot = '.', space = ''] = MARKER.exec(raw) ?? []
    let marker = MARKER.exec(raw)?.[0].trim() || '-'
    if (list.type === 'orderedList') {
      const [first, second] = [0, 1].map((n) => MARKER.exec(blocks[n]?.raw ?? '')?.[2])
      const start = Number(list.attrs?.start ?? 1)
      const number = first && first === second ? start : start + j
      if (i !== j || Number(first) !== start) marker = `${number}${dot}`
      if (Number(own) !== parseInt(marker)) asIs = undefined
    }
    if (asIs !== undefined) return asIs
    const prefix = `${indent}${marker}${/^(?: {1,4}|\t)$/.test(space) ? space : ' '}`
    let body = children(node, blocks[i])
    if (node.type === 'taskItem') body = `[${node.attrs?.checked ? 'x' : ' '}] ${body}`
    // a box in a numbered list is text here, but not to every reader
    else if (blocks[i] && /^\s*\d+[.)]\s+\[[ xX]\]\s/.test(raw))
      body = body.replace(/^\\\[([ xX])\\\] /, '[$1] ')
    body = body.replace(/\n(?=[^\n])/g, '\n'.padEnd(prefix.replace('\t', '   ').length + 1))
    // marked takes a marker with nothing but a space after it for text
    return /^(?:\n|$)/.test(body) ? prefix.trimEnd() + body : prefix + body
  }

  function write(node: JSONContent, old?: SourceBlock): string {
    if (/List$/.test(node.type!)) return children(node, old)
    if (node.type === 'blockquote')
      return children(node, old).replace(/^(?=(.?))/gm, (_, c) => (c ? '> ' : '>'))
    if (node.type === 'codeBlock') return writeCode(node, old)
    return (node.type === 'table' && writeRows(node, old)) || leaf(node).replace(/^\n+|\n+$/g, '')
  }

  function writeCode(node: JSONContent, old?: SourceBlock): string {
    const text = node.content?.[0]?.text ?? ''
    const language = node.attrs?.language ?? ''
    const runs = (text.match(/`{3,}/g) ?? []).map((run) => run.length + 1)
    let fence = '`'.repeat(Math.max(3, ...runs))
    let [open, close] = [`${fence}${language}`, fence]
    const lines = old?.raw?.split('\n') ?? []
    ;[, fence = '~'] = FENCE.exec(lines[0] ?? '') ?? []
    if (lines.length > 1 && lines.at(-1)!.trim() === fence && !text.includes(fence))
      if ((old!.attrs?.language ?? '') === language) [open, close] = [lines[0]!, lines.at(-1)!]
    return `${open}\n${text}\n${close}`
  }

  function writeRow(node: JSONContent): string {
    const cells = node.content!.map((cell) => ({ ...cell, type: 'tableHeader' }))
    const row = { type: 'table', content: [{ type: 'tableRow', content: cells }] }
    return leaf(row).trim().split('\n')[0]!
  }

  /** A table's rows that are as they were in their own lines, if it has the same columns. */
  function writeRows(node: JSONContent, old?: SourceBlock): string | undefined {
    const lines = old?.raw?.split('\n') ?? []
    const columns = (table: JSONContent) => leaf(table).trim().split('\n')[1]!.replace(/-+/g, '-')
    if (!old || lines.length !== old.content!.length + 1 || columns(node) !== columns(old)) return
    const [delimiter] = lines.splice(1, 1)
    const rows = pair(node.content!, old.content!, keyOf).map(({ i, same }, j) =>
      same ? lines[i]! : writeRow(node.content![j]!),
    )
    return [rows[0], delimiter, ...rows.slice(1)].join('\n')
  }

  let out = children(document, was)
  const uses = (text: string, label: string) =>
    text.replace(DEFINITIONS, '').toLowerCase().includes(label.toLowerCase())
  const read = (was?.content ?? []).map((block) => block.raw).join('\n')
  // a definition goes with the last link to it, not one that had none: a comment is written as one
  for (const text of lost)
    if (
      !out.includes(text.trim()) &&
      [...text.matchAll(DEFINITIONS)].some(([, label]) => uses(out, label!) || !uses(read, label!))
    )
      out = `${out.trimEnd()}\n\n${text.trim()}\n`
  return out
}
