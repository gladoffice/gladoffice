// SPDX-License-Identifier: Apache-2.0
// A comment over paragraphs whose last one was deleted or joined keeps its range, or its place
// (docs-source-roundtrip.md, Fields and comment ranges stay).
import { nextNoteId, type Block, type CommentInfo, type SaveBlock } from '@gladoffice/docx-engine'
import type { PmNode } from '../convert'

const PARAGRAPHS = new Set(['docParagraph', 'docHeading', 'docListItem'])
const listOf = (node: PmNode, attr: 'commentStarts' | 'commentEnds') =>
  (node.attrs?.[attr] as string[] | null | undefined) ?? []

/**
 * `doc` with the end of each comment whose end paragraph went put on the last paragraph left of
 * its range: the engine writes the range's end and the comment's reference there.
 */
export function keepCommentEnds(doc: PmNode, blocks: Block[], comments: CommentInfo[] = []) {
  // only a file with a comment over paragraphs pays for the walk
  if (!blocks.some((block) => block.commentStarts?.length)) return doc
  const nodes = doc.content ?? []
  const ended = new Set(nodes.flatMap((node) => listOf(node, 'commentEnds')))
  const inFile = (attr: 'commentStarts' | 'commentEnds', id: string) =>
    blocks.find((block) => block[attr]?.includes(id))
  const added = new Map<number, string[]>()
  const done = new Set<string>()
  nodes.forEach((node, start) => {
    const starts = listOf(node, 'commentStarts')
    for (const id of starts) {
      if (ended.has(id) || done.has(id)) continue
      done.add(id)
      // a reply made since the file was opened ends where its comment does
      const known = inFile('commentStarts', id) ? id : starts.find((x) => inFile('commentEnds', x))
      const end = known ? inFile('commentEnds', known)?.docxIndex : null
      // an end the editor does not hold (in a table, between blocks) is still in the file
      if (end == null) continue
      let at = start
      for (let i = start + 1; i < nodes.length; i++) {
        const { type, attrs } = nodes[i]!
        const index = attrs?.docxIndex
        if (typeof index !== 'number') continue
        if (index >= end) break
        if (PARAGRAPHS.has(type) && index !== nodes[at]!.attrs?.docxIndex) at = i
      }
      added.set(at, [...(added.get(at) ?? []), id])
    }
  })
  for (const { id, parentId } of comments.filter((c) => !done.has(c.id) && !ended.has(c.id))) {
    const known = parentId && !inFile('commentStarts', id) ? parentId : id
    const from = inFile('commentStarts', known)?.docxIndex ?? NaN
    const end = inFile('commentEnds', known)?.docxIndex ?? NaN
    let at = -1
    nodes.forEach(({ type, attrs }, i) => {
      const index = Number(attrs?.docxIndex ?? NaN)
      if (PARAGRAPHS.has(type) && index > from && index < end) at = i
    })
    if (at >= 0) added.set(at, [...(added.get(at) ?? []), id])
  }
  if (!added.size) return doc
  return {
    ...doc,
    content: nodes.map((node, i) => {
      const ids = added.get(i)
      if (!ids) return node
      return {
        ...node,
        attrs: { ...node.attrs, commentEnds: [...listOf(node, 'commentEnds'), ...ids] },
      }
    }),
  }
}

type Change = { kind: string; over?: unknown } | null | undefined
const revisionOf = ({ attrs }: PmNode) => attrs?.blockRevision as Change

/** whether a tracked change of `kind` holds the block with all that is in it */
function isWhole(node: PmNode, kind: 'ins' | 'del'): boolean {
  const revision = revisionOf(node)
  if (revision) return revision.kind === kind || (kind === 'ins' && !!revision.over)
  const isMark = node.attrs?.[kind === 'ins' ? 'paraMarkIns' : 'paraMarkDel']
  return !!isMark && !!node.content?.every(({ marks }) => marks?.some((m) => m.type === kind))
}

const textOf = (node: PmNode): string => node.text ?? (node.content ?? []).map(textOf).join('\n')

/** for each block the one it came from by a move, not inserted itself if there is one: itself when
 *  it was not moved */
function homesOf(nodes: PmNode[]): (node: PmNode, index: number) => PmNode {
  const isInserted = (node: PmNode) => {
    const revision = revisionOf(node)
    return !!node.attrs?.paraMarkIns || revision?.kind === 'ins' || !!revision?.over
  }
  const keys = nodes.map((node) => node.attrs?.docxIndex ?? textOf(node))
  const homes = new Map<unknown, number>()
  keys.forEach((key, i) => {
    const home = homes.get(key)
    if (home === undefined || (isInserted(nodes[home]!) && !isInserted(nodes[i]!)))
      homes.set(key, i)
  })
  return (node, index) => {
    const at = homes.get(keys[index])!
    const home = nodes[at]!
    if (isWhole(home, 'del') && isWhole(node, 'ins')) return home
    // the parts of a split paragraph stand together, a block was moved past another
    const between = keys.slice(Math.min(at, index), Math.max(at, index))
    if (between.every((key) => key === keys[index])) return node
    const isTracked = [home, node].some((one) => isWhole(one, 'ins') || isWhole(one, 'del'))
    return isTracked || textOf(home) === textOf(node) ? home : node
  }
}

/** the comments anchored in a block; one with only one of its ends there is not `whole` */
function commentsIn(block: PmNode): Map<string, { whole: boolean }> {
  const held = new Map<string, { whole: boolean }>()
  const visit = (node: PmNode) => {
    for (const { type, attrs } of node.marks ?? [])
      if (type === 'comment')
        for (const id of String(attrs!.ids).split(' ')) held.set(id, { whole: true })
    for (const id of [...listOf(node, 'commentStarts'), ...listOf(node, 'commentEnds')])
      held.set(id, { whole: held.has(id) })
    node.content?.forEach(visit)
  }
  visit(block)
  return held
}

/** null: the comment is not named there */
type Names = Record<string, string | null>

function withComments(node: PmNode, names: Names): PmNode {
  const renamed = (ids: string[]) => ids.flatMap((id) => (id in names ? (names[id] ?? []) : id))
  const attrs = { ...node.attrs }
  for (const name of ['commentStarts', 'commentEnds'] as const)
    if (attrs[name]) attrs[name] = renamed(listOf(node, name))
  return {
    ...node,
    ...(node.attrs && { attrs }),
    ...(node.marks && {
      marks: node.marks.map((mark) => {
        if (mark.type !== 'comment') return mark
        return { ...mark, attrs: { ids: renamed(String(mark.attrs!.ids).split(' ')).join(' ') } }
      }),
    }),
    ...(node.content && { content: node.content.map((child) => withComments(child, names)) }),
  }
}

/** a table keeps bytes of the opened file, whose markers are renamed as it is written */
export function withCommentNames(
  { attrs }: PmNode,
  block: SaveBlock,
  originals: ReadonlyMap<number, Block>,
): SaveBlock {
  const names = attrs?.commentNames as Names | undefined
  if (!names || (block.kind !== 'xml' && block.kind !== 'original')) return block
  const xml = block.kind === 'xml' ? block.xml : originals.get(block.docxIndex)!.originalXml!
  const renamed = xml.replace(
    /<w:comment(?:RangeStart|RangeEnd|Reference)\b[^>]*>/g,
    (tag: string) => {
      const id = /\bw:id=["']([^"']*)/.exec(tag)?.[1]
      if (id === undefined || !(id in names)) return tag
      const name = names[id]
      return name === null ? '' : tag.replace(/(\bw:id=["'])[^"']*/, (_, open) => open + name)
    },
  )
  return { ...block, kind: 'xml', xml: renamed }
}

/**
 * A block moved under Track Changes stands in the document twice, struck and inserted, and a
 * comment has one place in a file: the inserted block gets copies of its comments, as when it is
 * cut and pasted (docs-source-roundtrip.md, Fields and comment ranges stay). `comments`: the list to
 * write, when there are any.
 */
export function separateMovedComments(
  doc: PmNode,
  comments: CommentInfo[] = [],
): { doc: PmNode; comments?: CommentInfo[] } {
  const nodes = doc.content ?? []
  if (!comments.length) return { doc }
  const homeOf = homesOf(nodes)
  const added: CommentInfo[] = []
  let named: Set<string> | undefined
  const isNamed = (id: string) =>
    (named ??= new Set(nodes.flatMap((node) => [...commentsIn(node).keys()]))).has(id)
  const content = nodes.map((node, index) => {
    const home = homeOf(node, index)
    if (home === node) return node
    const [there, here] = [commentsIn(home), commentsIn(node)]
    const names: Names = {}
    for (const comment of comments) {
      const { id, parentId } = comment
      const held = here.get(id)
      // a file may name a reply only in its list, not in the text
      const isReply = !!parentId && !!names[parentId] && !isNamed(id)
      if (!isReply && (!held || !there.has(id))) continue
      if (held && !held.whole) {
        names[id] = null
        continue
      }
      const copy = { ...comment, id: nextNoteId([...comments, ...added]) }
      if (parentId) copy.parentId = names[parentId] ?? parentId
      delete copy.paraId
      names[id] = copy.id
      added.push(copy)
    }
    if (!Object.keys(names).length) return node
    return node.type === 'docTable'
      ? { ...node, attrs: { ...node.attrs, commentNames: names } }
      : withComments(node, names)
  })
  return added.length
    ? { doc: { ...doc, content }, comments: [...comments, ...added] }
    : { doc: { ...doc, content } }
}
