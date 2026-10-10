// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'

/** An opening document may acquire focus only until the user's next interaction. */
export function focusDocumentStart(editor: Editor): () => void {
  if (editor.isDestroyed) return () => {}
  const dom = editor.view.dom
  const owner = dom.ownerDocument
  const win = owner.defaultView
  if (!win) return () => {}
  const startedAt = win.performance.now()
  const initialDocument = editor.state.doc
  const initialSelection = editor.state.selection
  let frame: number | undefined
  let cancelled = false
  const cancel = () => {
    if (cancelled) return
    cancelled = true
    if (frame !== undefined) win.cancelAnimationFrame(frame)
    owner.removeEventListener('pointerdown', cancel, true)
    owner.removeEventListener('keydown', cancel, true)
    editor.off('selectionUpdate', cancel)
    editor.off('update', cancel)
    editor.off('destroy', cancel)
  }
  const attempt = () => {
    frame = undefined
    if (cancelled) return
    if (
      editor.isDestroyed ||
      editor.state.doc !== initialDocument ||
      !editor.state.selection.eq(initialSelection)
    ) {
      cancel()
      return
    }
    const active = owner.activeElement
    if (active && active !== owner.body && active !== dom) {
      cancel()
      return
    }
    if (dom.isConnected && dom.offsetParent !== null) {
      // Tiptap's focus command changes selection before the shell can reject
      // focus, then queues an uncancellable animation frame. Acquire DOM focus
      // synchronously first so a rejected request cannot move the caret.
      dom.focus({ preventScroll: true })
      if (owner.activeElement === dom && owner.hasFocus()) {
        cancel()
        editor.view.dispatch(
          editor.state.tr
            .setSelection(TextSelection.atStart(editor.state.doc))
            .setMeta('addToHistory', false),
        )
        return
      }
    }
    if (win.performance.now() - startedAt < 10_000) frame = win.requestAnimationFrame(attempt)
    else cancel()
  }
  owner.addEventListener('pointerdown', cancel, true)
  owner.addEventListener('keydown', cancel, true)
  editor.on('selectionUpdate', cancel)
  editor.on('update', cancel)
  editor.on('destroy', cancel)
  attempt()
  return cancel
}
