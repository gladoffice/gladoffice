// SPDX-License-Identifier: Apache-2.0
import { onMount, untrack } from 'svelte'
import type { Editor } from '@tiptap/core'
import type { StyleInfo } from '@gladoffice/docx-engine'
import {
  getActiveSubEditor,
  subscribeSubEditorState,
} from '@gladoffice/docs-core/editor/active-editor'

export interface FormatDialogProps {
  editor: Editor
  onClose: () => void
  canEdit?: boolean
  returnFocus?: HTMLElement | null
}
export interface ParagraphDialogProps extends FormatDialogProps {
  styles?: Map<string, StyleInfo>
  pageWidth?: number
}

/** A modal owns the editor and selection that opened it. It never silently
 * applies a saved draft to another paragraph, document or textbox. */
export function createFormatDialogSession(main: () => Editor, canEdit: () => boolean) {
  const owner = untrack(main)
  const target = getActiveSubEditor() ?? owner
  const initial = target.state
  let revision = $state(0)
  let disposed = false
  function valid() {
    return (
      !disposed &&
      canEdit() &&
      main() === owner &&
      !owner.isDestroyed &&
      owner.isEditable &&
      !target.isDestroyed &&
      target.isEditable &&
      (getActiveSubEditor() ?? owner) === target &&
      target.state.doc === initial.doc &&
      target.state.selection.eq(initial.selection) &&
      target.state.storedMarks === initial.storedMarks
    )
  }
  const writable = $derived.by(() => {
    void revision
    return valid()
  })
  onMount(() => {
    const refresh = () => {
      revision++
    }
    const editors = new Set([owner, target])
    for (const editor of editors) {
      editor.on('transaction', refresh)
      editor.on('update', refresh)
      editor.on('destroy', refresh)
    }
    const unsubscribe = subscribeSubEditorState(refresh)
    return () => {
      disposed = true
      unsubscribe()
      for (const editor of editors) {
        editor.off('transaction', refresh)
        editor.off('update', refresh)
        editor.off('destroy', refresh)
      }
    }
  })
  return {
    target,
    initial,
    valid,
    get writable() {
      return writable
    },
  }
}
