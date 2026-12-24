// SPDX-License-Identifier: Apache-2.0
// A copy dropped from a drag inside the editor is ProseMirror's dragged slice itself, so it
// shares the original's node objects, and the linked tab follows a picture by its node
// objects (apps/docs/src/web-svelte/linked-picture.ts). The copy's atoms get their own.
import { IS_MAC } from '@gladoffice/i18n'
import { Slice, type Mark } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'
import { newFieldId } from './convert/to-pm-inline'
import { mapNodes } from './math-clipboard'

let copying = false

/** handleDOMEvents.drop: ProseMirror decides copy or move by this drop's modifier key */
export function noteDrop(_view: EditorView, event: DragEvent): boolean {
  copying = event[IS_MAC ? 'altKey' : 'ctrlKey']
  return false
}

/** transformPasted: what a drag in the editor drops, a copy with fresh node objects */
export function freshDragCopy(slice: Slice, view: EditorView): Slice {
  if (!view.dragging) return slice
  const fields = new Map<number, number>()
  // a copied field is one of its own, and so is a piece moved out of one
  const renewed = (mark: Mark) => {
    const was = mark.attrs.fieldId as number | undefined
    if (!was) return mark
    if (!fields.has(was)) fields.set(was, newFieldId())
    return mark.type.create({ ...mark.attrs, fieldId: fields.get(was) })
  }
  const content = mapNodes(slice.content, (node) =>
    node.isText
      ? node.mark(node.marks.map(renewed))
      : copying && node.isAtom
        ? node.type.create(node.attrs, node.content, node.marks)
        : node,
  )
  return new Slice(content, slice.openStart, slice.openEnd)
}
