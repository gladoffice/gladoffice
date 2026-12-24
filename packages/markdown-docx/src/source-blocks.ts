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
  /** of a document: what each block reads as, and its link definitions */
  reads?: JSONContent[][]
  definitions?: string[]
}

// an address or title may follow on lines of their own
const DEFINITION = /^ {0,3}(\[.+?\]):.*(?:\n[ \t]+(?:["'(<]|\w+:).*)*/
const DEFINITIONS = new RegExp(DEFINITION, 'gm')

/** The definitions among `tokens`, by the text: marked leaves out one with the label of another. */
export function definitionsOf(tokens: MarkdownToken[], text: string): string[] {
  const all = (from: string) => [...from.matchAll(DEFINITIONS)].map(([each]) => each)
  const others = tokens.flatMap((token) => (token.type === 'def' ? [] : all(token.raw!)))
  return all(text).filter((each) => {
    const at = others.indexOf(each)
    if (at >= 0) others.splice(at, 1)
    return at < 0
  })
}

/**
 * Notes on `nodes` where they stand in `text`, the source `tokens` were made from; `read` has the
 * nodes of each token but blank space, whose further lines are empty paragraphs. A cut can be wrong,
 * as marked rebuilds some raws: `writeProven` finds out.
 */
export function keepSource(
  nodes: SourceBlock[],
  read: SourceBlock[][],
  tokens: MarkdownToken[],
  text: string,
): void {
  for (const node of nodes) Object.assign(node, { lead: '', raw: node.raw ?? '', gap: '' })
  let [at, end, k] = [0, 0, 0]
  let last: SourceBlock | undefined
  const cut = (to: number) => text.slice(at, (at = Math.max(at, to)))
  const rest = (to: number) => {
    const part = cut(to)
    if (last) last.gap += part
    else if (nodes[0]) nodes[0].lead += part
  }
  for (const token of tokens) {
    // marked leaves out a definition with the label of another
    if (DEFINITION.test(text.slice(end)))
      while (end < text.length && !text.startsWith(token.raw!.split('\n', 1)[0]!, end))
        end = text.indexOf('\n', end) + 1 || text.length
    rest(end)
    let to = end
    end += token.raw!.length
    for (const node of token.type === 'space' ? [] : read[k++]!) {
      // a token read as several lists: they have the length of their items
      to += node.raw!.length
      const part = cut(node.raw ? to : end)
      node.raw = part.replace(/\n\s*$/, '')
      node.gap = part.slice(node.raw.length)
      last = node
    }
    rest(end)
  }
  rest(text.length)
}

/** What a reader sees of `nodes`: no empty paragraphs, and neighbouring lists are one. */
export function seen(nodes: JSONContent[] = []): JSONContent[] {
  const out: JSONContent[] = []
  for (const { type, attrs, marks, text, content } of nodes) {
    const inner = type === 'codeBlock' ? content : seen(content)
    const last = out.at(-1)
    if (/List$/.test(type!) && last?.type === type) last!.content!.push(...inner!)
    else if (type !== 'paragraph' || inner!.length)
      out.push({ type, attrs, marks, text: text?.replace(/[ \t]*\n[ \t]*/g, '\n'), content: inner })
  }
  return out
}

/** `node` with the source texts of `read`, as deep as both have the same shape. */
export function withSource(node: JSONContent, read: SourceBlock): SourceBlock {
  const { raw, gap, lead, reads, definitions, content = [] } = read
  const same = node.content?.length === content.length && content[0]?.raw !== undefined
  const inner = same ? node.content!.map((each, i) => withSource(each, content[i]!)) : node.content
  return { ...node, raw, gap, lead, reads, definitions, content: inner }
}

const plain = ({ raw: _r, gap: _g, lead: _l, content, ...node }: SourceBlock): JSONContent => ({
  ...node,
  content: content?.[0]?.raw === undefined ? content : content.map(plain),
})
const dataOf = (node: SourceBlock) => JSON.stringify(plain(node))

const MARKER = /^( *)(?:[-*+]|(\d+)([.)]))( *)/
const FENCE = /^ {0,3}(`{3,}|~{3,})/
const isEmpty = (node?: JSONContent) => node?.type === 'paragraph' && !node.content?.length

/**
 * A document as Markdown: its containers here, any other block by `leaf`. `was` is the document as
 * it was read, with its source.
 */
export function writeBlocks(
  document: JSONContent,
  was: SourceBlock | undefined,
  leaf: (node: JSONContent) => string,
): string {
  /**
   * For each node the block `i` it was, or -1: the `same` one, wherever it went, or else the changed
   * one in its place.
   */
  function pair(nodes: JSONContent[], blocks: SourceBlock[]): { i: number; same: boolean }[] {
    if (!blocks.length) return nodes.map(() => ({ i: -1, same: false }))
    const [keys, was] = [nodes, blocks].map((all) => all.map(dataOf)) as [string[], string[]]
    const at = keys.map(() => -1)
    const free = new Map<string, Set<number>>()
    was.forEach((key, i) => free.set(key, (free.get(key) ?? new Set()).add(i)))
    const take = (j: number, i: number) => {
      at[j] = i
      free.get(was[i]!)!.delete(i)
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

  function children(parent: JSONContent, old?: SourceBlock): string {
    const blocks = old?.content?.[0]?.raw === undefined ? [] : old.content
    const nodes = parent.content ?? []
    const at = pair(nodes, blocks)
    const root = parent === document
    const list = /List$/.test(parent.type!)
    const item = /Item$/.test(parent.type!)
    // the editor keeps a line to write on after the last block
    while (root && at.length > 1 && isEmpty(nodes[at.length - 1]) && !at.at(-1)!.same) at.pop()
    const written = new Set<number>()
    const end = blocks.length - 1
    const gapAfter = (i: number) => (i === -1 ? blocks[0]?.lead : blocks[i]?.gap) ?? ''
    let out = ''
    at.forEach(({ i, same }, j) => {
      const node = nodes[j]!
      const block = blocks[i]
      const before = j ? at[j - 1]!.i : -1
      const kept = !!block && i === before + 1 && (!j || before >= 0)
      const asIs = same ? block!.raw! : undefined
      const text = list ? writeItem(parent, j, blocks, i, asIs) : (asIs ?? write(node, block))
      const afterText = nodes[j - 1]?.type === 'paragraph' && !isEmpty(nodes[j - 1])
      // definitions stay between the blocks that are new neighbours
      const parted = [before, i - 1].filter(
        (each) =>
          !(kept || each === end || written.has(each)) && DEFINITION.test(gapAfter(each).trim()),
      )
      let gap = '\n\n'
      if (kept) gap = gapAfter(before)
      else if (parted.length)
        gap = `${out && gap}${parted.map((each) => gapAfter(each).trim()).join('\n\n')}\n\n`
      else if (!j) gap = ''
      else if (list) gap = /^\n+$/.test(blocks[0]?.gap ?? '') ? blocks[0]!.gap! : '\n'
      else if (item && afterText && /^(?:[-*+] |1[.)] |`{3}|~{3}|>)/.test(text)) gap = '\n'
      for (const each of kept ? [before] : parted) written.add(each)
      // after a marker without text only the next line belongs to the item
      if (item && j && !out) gap = '\n'
      out += gap + text
    })
    if (end >= 0 && at.at(-1)?.i === end) {
      out += root ? blocks[end]!.gap : blocks[end]!.gap!.trimEnd()
    } else if (root && was) out = `${out.trimEnd()}\n`
    return out
  }

  function writeItem(list: JSONContent, j: number, was: SourceBlock[], i: number, asIs?: string) {
    const node = list.content![j]!
    const raw = (was[i] ?? was[0])?.raw ?? ''
    const [, indent = '', own, dot = '.', space = ''] = MARKER.exec(raw) ?? []
    let marker = MARKER.exec(raw)?.[0].trim() || '-'
    if (list.type === 'orderedList') {
      const [first, second] = [0, 1].map((n) => MARKER.exec(was[n]?.raw ?? '')?.[2])
      const start = Number(list.attrs?.start ?? 1)
      const number = first && first === second ? start : start + j
      if (i !== j || Number(first) !== start) marker = `${number}${dot}`
      if (Number(own) !== parseInt(marker)) asIs = undefined
    }
    if (asIs !== undefined) return asIs
    const prefix = `${indent}${marker}${/^ {1,4}$/.test(space) ? space : ' '}`
    let body = children(node, was[i])
    if (node.type === 'taskItem') body = `[${node.attrs?.checked ? 'x' : ' '}] ${body}`
    body = body.replace(/\n(?=[^\n])/g, () => '\n'.padEnd(prefix.length + 1))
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
    const rows = pair(node.content!, old.content!).map(({ i, same }, j) =>
      same ? lines[i]! : writeRow(node.content![j]!),
    )
    return [rows[0], delimiter, ...rows.slice(1)].join('\n')
  }

  return children(document, was)
}

/**
 * A document as Markdown with the sources of `was`, the document as it was read: they are written
 * only when `parse` reads the text as the document, with each link definition once.
 */
export function writeProven(
  document: JSONContent,
  was: SourceBlock,
  leaf: (node: JSONContent) => string,
  parse: (text: string) => SourceBlock,
): string {
  const blocks = was.content ?? []
  const file = blocks.map(({ lead = '', raw, gap }) => `${lead}${raw}${gap}`).join('')
  const uses = (text: string, label: string) =>
    text.replace(DEFINITIONS, '').toLowerCase().includes(label.toLowerCase())
  const propose = (content?: SourceBlock[]) => {
    const text = writeBlocks(document, content && { ...was, content }, leaf)
    // one goes with the last link to it, not one that had none: a comment is written as a definition
    const definitions = (was.definitions ?? []).filter((each) => {
      const label = DEFINITION.exec(each)![1]!
      return text.includes(each) || uses(text, label) || !uses(file, label)
    })
    const missing = definitions.filter((each) => !content || !text.includes(each))
    const end = missing.length ? `\n\n${missing.join('\n')}\n` : ''
    return { text: content && !end ? text : text.trimEnd() + (end || '\n'), definitions }
  }
  const readsAs = (reads: JSONContent[], definitions: string[]) =>
    JSON.stringify([seen(reads), [...definitions].sort()])
  const known = new Map(blocks.map((block, i) => [dataOf(block), was.reads?.[i]]))
  // a changed block as its own whole form reads: the writer cannot hold a space at an end
  const alone = (node: JSONContent) =>
    parse(writeBlocks({ type: 'doc', content: [node] }, undefined, leaf)).reads!.flat()
  let reads: JSONContent[] | undefined
  // the sources inside of a list or quote are given up first
  const outer = blocks.map((block) => ({ ...block, content: block.content?.map(plain) }))
  for (const content of [blocks, outer]) {
    const { text, definitions } = propose(content)
    if (text === file) return text
    reads ??= document.content!.flatMap((node) => known.get(dataOf(node)) ?? alone(node))
    const again = parse(text)
    if (readsAs(again.reads!.flat(), again.definitions!) === readsAs(reads, definitions))
      return text
  }
  return propose().text
}
