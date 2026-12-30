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
export function cellOf({ selection: { $to } }: EditorState | Transaction): PmNode | null {
  for (let depth = $to.depth; depth > 0; depth--)
    if (/^docTable(Cell|Header)$/.test($to.node(depth).type.name)) return $to.node(depth)
  return null
}

/**
 * Where a block goes: at the selection's end, or after the `whole` paragraph it ends in. The
 * paragraph is split in the middle of its text, and where the block would leave its page or its
 * section: a page break stays in the first half, a section ends with the last.
 */
function blockPlace(tr: Transaction, whole: boolean): number {
  const { $to } = tr.selection
  const { parent } = $to
  if (!$to.depth) return $to.pos
  if (!parent.isTextblock || cellOf(tr)) return $to.after(1)
  const { pageBreakBefore, sectionBreak } = parent.attrs
  const { size } = parent.content
  const offset = whole ? size : $to.parentOffset
  // a block takes the place of an empty paragraph
  if (!size && !whole && !pageBreakBefore && !sectionBreak) return $to.pos
  if (offset === size && !sectionBreak) return $to.after()
  if (!offset && !pageBreakBefore) return $to.before()
  const at = $to.start() + offset
  tr.split(at, 1, [{ type: parent.type, attrs: { ...parent.attrs, pageBreakBefore: false } }])
  if (sectionBreak) tr.setNodeAttribute($to.before(), 'sectionBreak', false)
  return at + 1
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
  // a range of table cells ends behind the last paragraph of a cell
  const pos = $to.nodeBefore?.isTextblock ? $to.pos - 1 : $to.pos
  // an unmoved caret keeps the format chosen for the next letter
  if (!empty || !$to.parent.isTextblock) caretAt(tr, pos)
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
 * Insert whole blocks at the end of the selection, after the table when it is in one, `after` the
 * whole block it is in, or at a position; the position they were inserted at, null when they
 * were not.
 */
export function insertBlock(
  editor: Editor,
  content: JSONContent | JSONContent[],
  at?: 'after' | number | Range,
  chain = editor.chain().focus(),
): number | null {
  let place: number | Range
  const done = chain
    .command(({ tr, commands }) => {
      place = at === undefined || at === 'after' ? blockPlace(tr, at === 'after') : at
      return commands.insertContentAt(place, content)
    })
    .command(({ tr }) => {
      const { $to } = tr.selection
      if ($to.parent.isTextblock) return true
      if ($to.nodeAfter?.isTextblock) tr.setSelection(TextSelection.create(tr.doc, $to.pos + 1))
      else caretAt(tr, $to.pos)
      return true
    })
    .run()
  return done ? (typeof place! === 'number' ? place : place!.from) : null
}
