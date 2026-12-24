// SPDX-License-Identifier: Apache-2.0
// Notes, comments and tracked changes in blocks: a rewrite of whole blocks from restricted HTML
// would drop them (docs/spec/docs-shared-agent.md, Marks a rewrite would lose).
import type { Editor, JSONContent } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'

const REVISION_ATTRS = [
  'blockRevision',
  'rowRevision',
  'cellRevision',
  'pPrChange',
  'paraMarkDel',
  'paraMarkIns',
  'moveRevision',
]
const REVISION_MARKS = new Set(['ins', 'del', 'rprChange'])

/** the author in a revision attr: an object, its JSON, or a word without one (moveRevision) */
function authorOf(value: unknown): string {
  try {
    const info: unknown = typeof value === 'string' ? JSON.parse(value) : value
    return String((info as { author?: unknown }).author ?? '')
  } catch {
    return ''
  }
}

/** What the nodes hold, as an agent can name it: `footnote 2`, `comment 0`, `tracked changes by Anna`. */
export function heldMarks(nodes: readonly PmNode[]): string[] {
  const held = new Set<string>()
  const change = (author: string) => held.add(`tracked changes${author ? ` by ${author}` : ''}`)
  const visit = (node: PmNode) => {
    const { attrs } = node
    if (node.type.name === 'docNoteRef') held.add(`${attrs.kind} ${attrs.id}`)
    for (const id of [...(attrs.commentStarts ?? []), ...(attrs.commentEnds ?? [])])
      held.add(`comment ${id}`)
    for (const key of REVISION_ATTRS) if (attrs[key]) change(authorOf(attrs[key]))
    for (const mark of node.marks) {
      if (REVISION_MARKS.has(mark.type.name)) change(String(mark.attrs.author ?? ''))
      if (mark.type.name === 'comment')
        for (const id of String(mark.attrs.ids).split(' ').filter(Boolean))
          held.add(`comment ${id}`)
    }
  }
  for (const node of nodes) {
    visit(node)
    node.descendants(visit)
  }
  return [...held]
}

/** Every tracked change in the document, to compare before and after an edit. */
export function recordedChanges(doc: PmNode): string {
  const changes: unknown[] = []
  doc.descendants((node) => {
    for (const key of REVISION_ATTRS) if (node.attrs[key]) changes.push(key, node.attrs[key])
    for (const mark of node.marks)
      if (REVISION_MARKS.has(mark.type.name)) changes.push(mark.toJSON(), node.text)
  })
  return JSON.stringify(changes)
}

export const UNTRACKED_NOTE =
  '\nNot recorded by Track Changes: this edit was applied directly, so accepting or rejecting changes does not cover it. Tell the user.'

/** The blocks from `start` to `end` that hold marks not in `kept`: `block 3: footnote 2, comment 0`. */
function heldByBlock(doc: PmNode, start: number, end: number, kept: string[] = []): string {
  const lines: string[] = []
  for (let i = start; i <= end; i++) {
    const held = heldMarks([doc.child(i)]).filter((mark) => !kept.includes(mark))
    if (held.length) lines.push(`block ${i}: ${held.join(', ')}`)
  }
  return lines.join('; ')
}

/** read_blocks' line after the HTML, which does not show these marks */
export function heldNote(doc: PmNode, start: number, end: number): string {
  const held = heldByBlock(doc, start, end)
  return held
    ? `\n(not shown above, and refused by replace_blocks, which would delete them: ${held})`
    : ''
}

/**
 * Why an untracked replace_blocks may not run: the marks the new blocks (after
 * inheritBlockFormatting, which gives unchanged cells back theirs) do not carry, and the way out.
 */
export function rewriteRefusal(
  editor: Editor,
  start: number,
  end: number,
  nodes: JSONContent[],
): string | null {
  const kept = heldMarks(nodes.map((node) => editor.schema.nodeFromJSON(node)))
  const lost = heldByBlock(editor.state.doc, start, end, kept)
  if (!lost) return null
  return `nothing was changed: the new text would delete what these blocks hold (${lost}). To change the words around them use the findReplace op with target { blockIndexes } (it keeps every mark outside the text it replaces). Only when the user wants them gone, remove them first (delete_note, delete_comment, accept_changes or reject_changes), then rewrite the blocks.`
}
