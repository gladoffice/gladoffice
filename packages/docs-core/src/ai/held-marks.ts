// SPDX-License-Identifier: Apache-2.0
// Notes, comments and tracked changes in blocks: a rewrite of whole blocks from restricted HTML
// would drop them (docs/spec/docs-shared-agent.md, Marks a rewrite would lose).
import type { Editor, JSONContent } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { blockNumber } from './block-numbers'

export const REVISION_ATTRS = [
  'blockRevision',
  'rowRevision',
  'cellRevision',
  'pPrChange',
  'paraMarkDel',
  'paraMarkIns',
  'moveRevision',
]
export const REVISION_MARKS = new Set(['ins', 'del', 'rprChange'])

/** the author in a revision attr: an object, its JSON, or a word without one (moveRevision) */
function authorOf(value: unknown): string {
  try {
    const info: unknown = typeof value === 'string' ? JSON.parse(value) : value
    return String((info as { author?: unknown }).author ?? '')
  } catch {
    return ''
  }
}

/** The tracked changes a node itself carries; `key` tells one author's changes apart. */
function changesOf(node: PmNode): Array<{ author: string; key: string }> {
  const attrs = REVISION_ATTRS.filter((name) => node.attrs[name]).map((name) => ({
    author: authorOf(node.attrs[name]),
    key: JSON.stringify([name, node.attrs[name]]),
  }))
  const marks = node.marks.filter((mark) => REVISION_MARKS.has(mark.type.name))
  const inline = marks.map((mark) => ({
    author: String(mark.attrs.author ?? ''),
    key: JSON.stringify([mark.toJSON(), node.text]),
  }))
  return [...attrs, ...inline]
}

/** A comment or a note is held while its name is; of the tracked changes each one counts. */
function held(nodes: readonly PmNode[]): Array<{ name: string; key: string }> {
  const found: Array<{ name: string; key: string }> = []
  const named = (name: string) => found.push({ name, key: name })
  const visit = (node: PmNode) => {
    const { attrs } = node
    if (node.type.name === 'docNoteRef') named(`${attrs.kind} ${attrs.id}`)
    for (const id of [...(attrs.commentStarts ?? []), ...(attrs.commentEnds ?? [])])
      named(`comment ${id}`)
    for (const mark of node.marks)
      if (mark.type.name === 'comment')
        for (const id of String(mark.attrs.ids).split(' ').filter(Boolean)) named(`comment ${id}`)
    for (const { author, key } of changesOf(node))
      found.push({ name: `tracked changes${author ? ` by ${author}` : ''}`, key })
  }
  for (const node of nodes) {
    visit(node)
    node.descendants(visit)
  }
  return found
}

const names = (marks: Array<{ name: string }>) => [...new Set(marks.map(({ name }) => name))]

/** What the nodes hold, as an agent can name it: `footnote 2`, `comment 0`, `tracked changes by Anna`. */
export const heldMarks = (nodes: readonly PmNode[]): string[] => names(held(nodes))

/** Every tracked change in the document, to compare before and after an edit. */
export function recordedChanges(doc: PmNode): string {
  const changes: string[] = []
  doc.descendants((node) => {
    changes.push(...changesOf(node).map(({ key }) => key))
  })
  return changes.join()
}

export const UNTRACKED_NOTE =
  'Not recorded by Track Changes: this edit was applied directly, so accepting or rejecting changes does not cover it. Tell the user.'

/** Why an untracked edit may not run that would delete the marks `lost` names, and the way out. */
export const marksRefusal = (lost: string): string =>
  `nothing was changed: the new text would delete what the old text holds (${lost}). To change the words around them use the findReplace op with target { blockIndexes } (it keeps every mark outside the text it replaces). Only when the user wants them gone, remove them first (delete_note, delete_comment, accept_changes or reject_changes), then try again.`

/**
 * The refusal of an untracked replace_blocks whose new blocks (after inheritBlockFormatting,
 * which gives unchanged cells back theirs) do not carry every mark of the old ones.
 */
export function rewriteRefusal(
  editor: Editor,
  start: number,
  end: number,
  nodes: JSONContent[],
): string | null {
  const kept = held(nodes.map((node) => editor.schema.nodeFromJSON(node))).map(({ key }) => key)
  const lost: string[] = []
  for (let i = start; i <= end; i++) {
    const gone = held([editor.state.doc.child(i)]).filter(({ name, key }) => {
      const at = kept.indexOf(key)
      if (at >= 0 && key !== name) kept.splice(at, 1)
      return at < 0
    })
    if (gone.length)
      lost.push(`block ${blockNumber(editor.state.doc, i)}: ${names(gone).join(', ')}`)
  }
  return lost.length ? marksRefusal(lost.join('; ')) : null
}

/** The refusal of an untracked replace_selection inside one paragraph; `nodes` is its new text. */
export function selectionRefusal(doc: PmNode, from: number, to: number, nodes: PmNode[]) {
  const $from = doc.resolve(from)
  const { parent, parentOffset: start } = $from
  const end = start + to - from
  const stays = heldMarks([parent.cut(0, start), parent.cut(end), ...nodes])
  const lost = held(parent.slice(start, end).content.content).filter(
    // each tracked change counts, a note or a comment only by its name
    ({ name, key }) => key !== name || !stays.includes(name),
  )
  const block = blockNumber(doc, $from.index(0))
  return lost.length ? marksRefusal(`block ${block}: ${names(lost).join(', ')}`) : null
}
