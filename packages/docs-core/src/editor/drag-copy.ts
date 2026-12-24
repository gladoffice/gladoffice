// SPDX-License-Identifier: Apache-2.0
// What a drag or Enter makes a second of. A copy dropped from a drag inside the editor is
// ProseMirror's dragged slice itself, so it shares the original's node objects, and the linked
// tab follows a picture by its node objects (apps/docs/src/web-svelte/linked-picture.ts). The
// copy's atoms get their own. A content control's id and data binding stay with the original
// (docs/spec/docs-native-clipboard.md).
import type { InlineSdt } from '@gladoffice/docx-engine'
import { IS_MAC } from '@gladoffice/i18n'
import { Fragment, Slice, type Mark, type Node as PmNode } from '@tiptap/pm/model'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import type { ReplaceStep } from '@tiptap/pm/transform'
import type { EditorView } from '@tiptap/pm/view'

/** keys of copies of inline controls, above those a file's own get (InlineSdt.key) */
let copiedKey = 1e9
export const newKey = () => ++copiedKey
/** a control's properties for a copy of it */
export const copiedPr = (sdtPr: string) => sdtPr.replace(/<w:(?:id|dataBinding)\b[^>]*\/>/g, '')
export const controlOf = (node: PmNode | null) =>
  node?.marks.find((mark) => mark.type.name === 'inlineSdt')?.attrs as InlineSdt | undefined

/** a control in a line, and those around it, as copies under `keyOf`'s keys; null: not copied */
export function copiedControl(sdt: InlineSdt, keyOf: (key: number) => number | null): InlineSdt {
  const key = keyOf(sdt.key)
  return {
    ...sdt,
    ...(key === null ? {} : { key, pr: copiedPr(sdt.pr) }),
    ...(sdt.parent ? { parent: copiedControl(sdt.parent, keyOf) } : {}),
  }
}

/**
 * appendTransaction: a control that Enter, or a paste of several paragraphs, split goes on under
 * its key, so that joining the paragraphs makes it whole again; its later parts are copies.
 */
export function splitControls(trs: readonly Transaction[], _old: EditorState, state: EditorState) {
  const blocks = (step: object) => (step as ReplaceStep).slice?.content.firstChild?.isBlock
  if (!trs.some((tr) => tr.steps.some(blocks))) return null
  const home = new Map<number | string, PmNode>()
  /** whether `block` holds a later part; an empty line that Enter put first is no first part */
  const later = (control: number | string, block: PmNode) => {
    const first = home.get(control)
    if (!first || (!first.childCount && block.childCount)) home.set(control, block)
    return home.get(control) !== block
  }
  // the shell of a control around one paragraph; those without an id can be equal in the file
  const shellOf = ({ attrs: { sdtShell } }: PmNode): string =>
    sdtShell?.includes('<w:id ') && !sdtShell.includes('"group":') ? sdtShell : ''
  state.doc.descendants((node) => void (shellOf(node) && later(shellOf(node), node)))
  const tr = state.tr.setMeta('trackIgnore', true)
  state.doc.descendants((node, pos, parent) => {
    const shell = shellOf(node)
    if (shell && later(shell, node)) tr.setNodeAttribute(pos, 'sdtShell', copiedPr(shell))
    const sdt = controlOf(node)
    if (!sdt) return
    const part = copiedControl(sdt, (key) => (later(key, parent!) ? key : null))
    const mark = state.schema.mark('inlineSdt', part)
    if (!mark.isInSet(node.marks)) tr.addMark(pos, pos + node.nodeSize, mark)
  })
  return tr.docChanged ? tr : null
}

let copying = false

/** handleDOMEvents.drop: ProseMirror decides copy or move by this drop's modifier key */
export function noteDrop(_view: EditorView, event: DragEvent): boolean {
  copying = event[IS_MAC ? 'altKey' : 'ctrlKey']
  return false
}

/** transformPasted: a copy dropped from a drag in the editor, with fresh node objects */
export function freshDragCopy(slice: Slice, view: EditorView): Slice {
  if (!copying || !view.dragging) return slice
  const keys = new Map<number, number>()
  const keyOf = (key: number) => keys.get(key) ?? keys.set(key, newKey()).get(key)!
  const mark = ({ type, attrs }: Mark) => {
    if (type.name === 'inlineSdt') return type.create(copiedControl(attrs as InlineSdt, keyOf))
    return type.create(attrs.sdtPr ? { sdtPr: copiedPr(attrs.sdtPr) } : attrs)
  }
  const fresh = (fragment: Fragment): Fragment =>
    Fragment.from(
      fragment.content.map((child) => {
        const marks = child.marks.map(mark)
        return child.isText
          ? child.mark(marks)
          : child.type.create({ ...child.attrs, sdtShell: null }, fresh(child.content), marks)
      }),
    )
  return new Slice(fresh(slice.content), slice.openStart, slice.openEnd)
}
