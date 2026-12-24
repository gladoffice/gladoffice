// SPDX-License-Identifier: Apache-2.0
/**
 * Where an insertion goes (docs-insert-ui.md, Place): after what is selected, never over it,
 * never through a table, and with a text caret after it, as the next letter typed would
 * replace a block left selected.
 */
import type { Editor, JSONContent, Range } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'

/** the table cell the selection ends in */
export function cellOf({ selection: { $to } }: EditorState): PmNode | null {
  for (let depth = $to.depth; depth > 0; depth--)
    if (/^docTable(Cell|Header)$/.test($to.node(depth).type.name)) return $to.node(depth)
  return null
}

/** the end of the top-level block the selection ends in */
export const blockEnd = ({ selection: { $to } }: EditorState): number =>
  $to.depth > 0 ? $to.after(1) : $to.pos

/** where a block goes: the selection's end, splitting a paragraph only in the middle of its text */
function blockPlace(state: EditorState): number {
  const { $to } = state.selection
  if (cellOf(state)) return blockEnd(state)
  return $to.depth > 0 && $to.parentOffset === 0 && $to.parent.childCount ? $to.before() : $to.pos
}

/** a text caret at `pos`; between blocks, where there is no text, in a new empty paragraph */
export function caretAt(tr: Transaction, pos: number): Transaction {
  if (tr.doc.resolve(pos).parent.isTextblock)
    return tr.setSelection(TextSelection.create(tr.doc, pos))
  const paragraph = tr.doc.type.schema.nodes.docParagraph
  if (paragraph) tr.insert(pos, paragraph.create())
  return tr.setSelection(TextSelection.create(tr.doc, paragraph ? pos + 1 : pos))
}

/** a chain's step before it inserts at the selection: the caret goes to the selection's end */
export function besideSelection({ tr }: { tr: Transaction }): boolean {
  const { empty, $to } = tr.selection
  // an unmoved caret keeps the format chosen for the next letter
  if (!empty || !$to.parent.isTextblock) caretAt(tr, $to.pos)
  return true
}

/** Insert what stands in a line of text: a mark, a field, a link, an inline picture. */
export function insertInline(
  editor: Editor,
  content: JSONContent | JSONContent[],
  chain = editor.chain().focus(),
): boolean {
  return chain.command(besideSelection).insertContent(content).run()
}

/**
 * Insert whole blocks at the end of the selection, after the table when it is in one, or at
 * `at`; the position they were inserted at, null when they were not.
 */
export function insertBlock(
  editor: Editor,
  content: JSONContent | JSONContent[],
  at: number | Range = blockPlace(editor.state),
  chain = editor.chain().focus(),
): number | null {
  const done = chain
    .insertContentAt(at, content)
    .command(({ tr }) => {
      const { $to } = tr.selection
      if ($to.parent.isTextblock) return true
      if ($to.nodeAfter?.isTextblock) tr.setSelection(TextSelection.create(tr.doc, $to.pos + 1))
      else caretAt(tr, $to.pos)
      return true
    })
    .run()
  return done ? (typeof at === 'number' ? at : at.from) : null
}
