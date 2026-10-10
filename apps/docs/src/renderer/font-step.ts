// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: extract Ribbon font-step coalescing; invalidate stale work and dispose timers.
import type { Editor } from '@tiptap/core'
import type { EditorState } from '@tiptap/pm/state'

interface FontStepContext {
  target(): Editor
  canEdit(): boolean
  size(): number
}

interface PendingStep {
  editor: Editor
  state: EditorState
  value: number
  applied: number
}

/** First press is immediate; a burst performs only one trailing layout. */
export function createFontStepper(context: FontStepContext) {
  let pending: PendingStep | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let disposed = false
  const cancel = () => {
    if (timer !== null) clearTimeout(timer)
    timer = null
    pending = null
  }
  const canEdit = (editor: Editor) =>
    !disposed && !editor.isDestroyed && editor.isEditable && context.canEdit()
  const valid = (step: PendingStep) => {
    if (!canEdit(step.editor) || context.target() !== step.editor) return false
    const state = step.editor.state
    return (
      state.doc === step.state.doc &&
      state.selection === step.state.selection &&
      state.storedMarks === step.state.storedMarks
    )
  }
  const apply = (editor: Editor, value: number, focus: boolean) => {
    const chain = editor.chain()
    if (focus) chain.focus()
    return chain.setMark('docTextStyle', { sizeHalfPoints: Math.round(value * 2) }).run()
  }
  return {
    step(change: (size: number) => number): boolean {
      const editor = context.target()
      if (!canEdit(editor)) {
        cancel()
        return false
      }
      if (pending && !valid(pending)) cancel()
      const value = change(pending?.value ?? context.size())
      if (!pending) {
        if (!apply(editor, value, true)) return false
        pending = { editor, state: editor.state, value, applied: value }
      } else {
        pending.value = value
        if (timer !== null) clearTimeout(timer)
      }
      timer = setTimeout(() => {
        const last = pending
        pending = null
        timer = null
        if (last && last.value !== last.applied && valid(last)) {
          // Deferred formatting must never pull focus away from another control.
          apply(last.editor, last.value, false)
        }
      }, 300)
      return true
    },
    dispose() {
      disposed = true
      cancel()
    },
  }
}
