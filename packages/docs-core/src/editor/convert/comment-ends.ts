// SPDX-License-Identifier: Apache-2.0
// A comment over paragraphs whose last one was deleted or joined keeps its range, or its place
// (docs-source-roundtrip.md, Fields and comment ranges stay).
import type { Block, CommentInfo } from '@gladoffice/docx-engine'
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
