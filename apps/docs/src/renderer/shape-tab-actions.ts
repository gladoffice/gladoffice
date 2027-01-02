// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { closeHistory } from '@tiptap/pm/history'
import type { TextboxDisplay, Run } from '@gladoffice/docx-engine'
import { getActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import {
  bringToFront,
  bringForward,
  sendBackward,
  sendToBack,
  setFloatingWrap,
} from '@gladoffice/docs-core/editor/floating-z-order'
import { setSelectionAlign } from '@gladoffice/docs-core/editor/direction'
import type { RibbonFormatState } from './components/ribbon-format-state'
import { WRAP_OPTIONS } from './wrap-options'

export interface ShapeTabProps {
  mainEditor: Editor
  formatState: Pick<
    RibbonFormatState,
    | 'textboxSelected'
    | 'shapePrst'
    | 'shapeFill'
    | 'shapeBorderColor'
    | 'shapeHasText'
    | 'shapeTextBold'
    | 'shapeTextItalic'
    | 'shapeTextUnderline'
    | 'shapeTextColor'
    | 'shapeTextAlign'
    | 'imageWrap'
    | 'sub'
    | 'bold'
    | 'italic'
    | 'underline'
    | 'textColor'
    | 'align'
  >
  canEdit: boolean
  documentKey?: unknown
}
export const SHAPE_ORDER_ITEMS = [
  ['appBringToFront', 'BringToFront', bringToFront],
  ['appBringForward', 'BringForward', bringForward],
  ['appSendBackward', 'SendBackward', sendBackward],
  ['appSendToBack', 'SendToBack', sendToBack],
] as const
export type ShapeTarget = ReturnType<ReturnType<typeof createShapeTabActions>['capture']>
export function createShapeTabActions(context: () => ShapeTabProps) {
  let disposed = false
  function capture() {
    const { mainEditor: owner, documentKey } = context()
    const sub = getActiveSubEditor()
    const state = owner.state
    const subState = sub?.state
    return {
      owner,
      sub,
      state,
      documentKey,
      valid() {
        const current = context()
        const selection = state.selection
        return (
          !disposed &&
          current.canEdit &&
          current.mainEditor === owner &&
          current.documentKey === documentKey &&
          !owner.isDestroyed &&
          owner.isEditable &&
          current.formatState.textboxSelected &&
          owner.state.doc === state.doc &&
          owner.state.selection.eq(selection) &&
          selection instanceof NodeSelection &&
          selection.node.type.name === 'docProtected' &&
          Array.isArray(selection.node.attrs.textboxes) &&
          selection.node.attrs.textboxes.length > 0 &&
          getActiveSubEditor() === sub &&
          (!sub ||
            (!sub.isDestroyed &&
              sub.isEditable &&
              sub.state.doc === subState!.doc &&
              sub.state.selection.eq(subState!.selection) &&
              sub.state.storedMarks === subState!.storedMarks))
        )
      },
    }
  }
  function editBox(target: ShapeTarget, edit: (box: TextboxDisplay) => TextboxDisplay) {
    if (!target.valid()) return false
    const { owner, state } = target
    const selection = state.selection as NodeSelection
    const boxes = selection.node.attrs.textboxes as TextboxDisplay[]
    const next = edit(boxes[0])
    if (JSON.stringify(next) === JSON.stringify(boxes[0])) return false
    const transaction = closeHistory(owner.state.tr).setNodeMarkup(selection.from, undefined, {
      ...selection.node.attrs,
      textboxes: [next, ...boxes.slice(1)],
    })
    owner.view.dispatch(transaction)
    const current = context()
    if (
      !disposed &&
      current.canEdit &&
      current.mainEditor === owner &&
      current.documentKey === target.documentKey &&
      !owner.isDestroyed &&
      owner.isEditable &&
      owner.state.doc === transaction.doc &&
      owner.state.selection.eq(transaction.selection)
    )
      owner.view.focus()
    return true
  }
  function editText(target: ShapeTarget, edit: (box: TextboxDisplay) => TextboxDisplay) {
    if (
      !target.valid() ||
      (target.state.selection as NodeSelection).node.attrs.textboxes[0].readOnly
    )
      return false
    return editBox(target, edit)
  }
  function command(target: ShapeTarget, editor: Editor, run: () => void) {
    if (!target.valid()) return false
    editor.view.dispatch(closeHistory(editor.state.tr))
    // Transaction listeners may replace the owner or revoke permission.
    if (!target.valid()) return false
    run()
    return true
  }
  return {
    capture,
    canEdit: () => !disposed && !context().mainEditor.isDestroyed && capture().valid(),
    dispose() {
      disposed = true
    },
    style(key: 'fill' | 'borderColor', value: string | null, target = capture()) {
      if (value !== null && !/^[0-9a-f]{6}$/i.test(value)) return false
      return editBox(target, (box) => {
        const next = { ...box }
        if (value) next[key] = value
        else delete next[key]
        // the save writes the new colour opaque
        if (key === 'fill') delete next.fillAlpha
        return next
      })
    },
    toggleMark(name: 'bold' | 'italic' | 'underline') {
      const target = capture()
      if (target.sub)
        return command(target, target.sub, () => {
          target.sub!.chain().focus().toggleMark(name).run()
        })
      return editText(target, (box) => {
        const on = !box.paras.flatMap((para) => para.runs).every((run) => run[name] === true)
        return {
          ...box,
          paras: box.paras.map((para) => ({
            ...para,
            runs: para.runs.map((run) => {
              const next: Run = { ...run }
              if (on) next[name] = true
              else delete next[name]
              return next
            }),
          })),
        }
      })
    },
    color(value: string | null, target = capture()) {
      if (value !== null && !/^[0-9a-f]{6}$/i.test(value)) return false
      if (target.sub)
        return command(target, target.sub, () => {
          target.sub!.chain().focus().setMark('docTextStyle', { color: value }).run()
        })
      return editText(target, (box) => ({
        ...box,
        paras: box.paras.map((para) => ({
          ...para,
          runs: para.runs.map((run) => {
            const next = { ...run }
            if (value) next.color = value
            else delete next.color
            return next
          }),
        })),
      }))
    },
    align(value: 'left' | 'center' | 'right' | 'justify') {
      const target = capture()
      if (target.sub)
        return command(target, target.sub, () => {
          setSelectionAlign(target.sub!, value)
        })
      return editText(target, (box) => ({
        ...box,
        paras: box.paras.map((para) => ({ ...para, align: value })),
      }))
    },
    wrap(value: string, target = capture()) {
      if (!WRAP_OPTIONS.some((option) => (option.value ?? '') === value)) return false
      return command(target, target.owner, () => setFloatingWrap(target.owner, value || null))
    },
    order(index: number) {
      const item = SHAPE_ORDER_ITEMS[index]
      const target = capture()
      return item ? command(target, target.owner, () => item[2](target.owner)) : false
    },
  }
}
