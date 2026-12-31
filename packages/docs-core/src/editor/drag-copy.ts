// SPDX-License-Identifier: Apache-2.0
// A copy dropped from a drag inside the editor is ProseMirror's dragged slice itself, so it
// shares the original's node objects, and the linked tab follows a picture by its node
// objects (apps/docs/src/web-svelte/linked-picture.ts). The copy's atoms get their own.
import { IS_MAC } from '@gladoffice/i18n'
import { Slice, type Attrs, type Fragment, type Mark, type Node as PmNode } from '@tiptap/pm/model'
import { cellAround } from '@tiptap/pm/tables'
import type { EditorView } from '@tiptap/pm/view'
import { NAMES } from '../control-names'
import { newFieldId } from './convert/to-pm-inline'
import { mapNodes } from './math-clipboard'

let dropped: DragEvent | null = null
let copies = 0

/** handleDOMEvents.drop: ProseMirror decides copy or move by this drop's modifier key */
export function noteDrop(_view: EditorView, event: DragEvent): boolean {
  dropped = event
  return false
}

/** a copied node's attributes: no place in the opened file (a protected block names the block it
 *  comes from), and none in a control over several blocks */
export const placeless = ({ attrs, type }: PmNode): Attrs => ({
  ...attrs,
  ...{ docxIndex: null, rowSource: null, cellSource: null, cellBefore: false, cellSdt: null },
  ...{ cellPlace: null, cellMerged: null },
  copyOf: attrs.docxIndex ?? attrs.copyOf,
  // a row and a cell take their raw properties along, a table does not
  prChange: type.name === 'docTable' ? null : attrs.prChange,
  sdtShell: attrs.sdtShell?.includes('"group":') ? null : attrs.sdtShell,
})

/** a control's id, else its binding, else its properties */
const nameOf = (pr?: string): string => pr?.match(NAMES)?.sort().at(-1) ?? pr ?? ''
const names = (a: Attrs | null): string[] =>
  a ? [nameOf(a.pr ?? a.sdtPr), ...names(a.parent)] : []
/** the controls around a paragraph, or around text and check boxes in a line */
const controlsOf = (node: PmNode | null): string[] =>
  node ? [nameOf(node.attrs.sdtShell), ...node.marks.flatMap((m) => names(m.attrs))] : []

/** What a paste, or a drop `at` a place, brings: of the controls that also stand in what stays of
 *  the document, one in a line has no id or binding, and one around a paragraph goes. */
export function withoutHeld(content: Fragment, view: EditorView, copying = false, at?: number) {
  const { doc, tr, selection } = view.state
  const held = new Set<string>()
  const stays = copying ? doc : tr.deleteSelection().doc
  const from = doc.resolve(at ?? selection.from)
  // A paste replaces only the empty paragraph it lands in.
  const gone = (n: PmNode): boolean =>
    n.marks.some((m) => m.type.name === 'del') ||
    (n.isTextblock && (n.childCount ? n.children.every(gone) : n === from.parent))
  stays.descendants((n) => void (gone(n) || controlsOf(n).forEach((name) => held.add(name))))
  // what lands inside the control it comes from is that control's
  const after = controlsOf(doc.resolve(at ?? selection.to).nodeAfter)
  for (const name of controlsOf(from.nodeBefore)) if (after.includes(name)) held.delete(name)
  held.delete('')
  const own = ++copies * 1e6 // above the keys a file's own controls get
  const bare = (a: Attrs): Attrs => {
    const parent = a.parent && bare(a.parent)
    if (!held.has(nameOf(a.pr ?? a.sdtPr))) return { ...a, parent }
    const [pr, sdtPr] = [a.pr, a.sdtPr].map((props) => props?.replace(NAMES, ''))
    return { ...a, parent, pr, sdtPr, key: own + (a.key % 1e6) }
  }
  return mapNodes(content, (node) => {
    if (!controlsOf(node).some((name) => held.has(name))) return node
    if (node.isInline) return node.mark(node.marks.map((m) => m.type.create(bare(m.attrs))))
    return node.type.create({ ...node.attrs, sdtShell: null }, node.content, node.marks)
  })
}

/** transformPasted: what a drag in the editor drops; a copy has fresh node objects */
export function freshDragCopy(slice: Slice, view: EditorView): Slice {
  if (!view.dragging || !dropped) return slice
  const at = view.posAtCoords({ left: dropped.clientX, top: dropped.clientY })?.pos
  const copying = dropped[IS_MAC ? 'altKey' : 'ctrlKey']
  const fields = new Map<number, number>()
  // a copied field is one of its own, and so is a piece moved out of one
  const renewed = (mark: Mark) => {
    const was = mark.attrs.fieldId as number | undefined
    if (!was) return mark
    if (!fields.has(was)) fields.set(was, newFieldId())
    return mark.type.create({ ...mark.attrs, fieldId: fields.get(was) })
  }
  const cellAt = (pos: number) => cellAround(view.state.doc.resolve(pos))?.pos
  const isElsewhere = at === undefined || cellAt(at) !== cellAt(view.state.selection.from)
  const content = mapNodes(slice.content, (node) => {
    const marks = copying ? node.marks.filter((m) => m.type.name !== 'bookmark') : node.marks
    if (node.isText) return node.mark(marks.map(renewed))
    if (copying)
      return node.type.create(
        { ...placeless(node), bookmarks: null, hiddenBookmarks: null },
        node.content,
        marks,
      )
    // a paragraph's place counts in the cell it was opened in
    if (!isElsewhere || node.attrs.cellSource == null) return node
    const attrs = { ...node.attrs, cellSource: null, cellBefore: false, cellSdt: null }
    return node.type.create(attrs, node.content, node.marks)
  })
  return new Slice(withoutHeld(content, view, copying, at), slice.openStart, slice.openEnd)
}
