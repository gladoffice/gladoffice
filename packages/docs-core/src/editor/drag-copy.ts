// SPDX-License-Identifier: Apache-2.0
// A copy dropped from a drag inside the editor is ProseMirror's dragged slice itself, so it
// shares the original's node objects, and the linked tab follows a picture by its node
// objects (apps/docs/src/web-svelte/linked-picture.ts). The copy's atoms get their own.
import { IS_MAC } from '@gladoffice/i18n'
import { Fragment, Slice, type Attrs, type Node as PmNode } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'

let copying = false

/** handleDOMEvents.drop: ProseMirror decides copy or move by this drop's modifier key */
export function noteDrop(_view: EditorView, event: DragEvent): boolean {
  copying = event[IS_MAC ? 'altKey' : 'ctrlKey']
  return false
}

/** a copied node's attributes: no place in the opened file (a protected block names the block it
 *  comes from), and none in a control over several blocks */
export const placeless = ({ attrs }: PmNode): Attrs => ({
  ...attrs,
  ...{ docxIndex: null, cellSource: null, cellBefore: false, cellSdt: null },
  copyOf: attrs.docxIndex ?? attrs.copyOf,
  sdtShell: attrs.sdtShell?.includes('"group":') ? null : attrs.sdtShell,
})

/** transformPasted: a copy dropped from a drag in the editor, with fresh node objects */
export function freshDragCopy(slice: Slice, view: EditorView): Slice {
  if (!copying || !view.dragging) return slice
  return new Slice(fresh(slice.content), slice.openStart, slice.openEnd)
}

function fresh(fragment: Fragment): Fragment {
  return Fragment.from(
    fragment.content.map((child) =>
      child.isText ? child : child.type.create(placeless(child), fresh(child.content), child.marks),
    ),
  )
}
