// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { isInTable } from '@tiptap/pm/tables'
import {
  getActiveSubEditor,
  subscribeSubEditorState,
} from '@gladoffice/docs-core/editor/active-editor'

/** Pending table drafts belong to one editor, document and selection. */
export function createTableDialogSession(
  editor: Editor,
  currentEditor: () => Editor,
  changed: () => void,
  host: { canEdit?: () => boolean; documentKey?: () => unknown } = {},
) {
  let doc = editor.state.doc
  let selection = editor.state.selection
  const documentKey = host.documentKey?.()
  const active = getActiveSubEditor()
  let disposed = false
  let stale = active !== null && active !== editor
  let applying = false
  const valid = () => {
    if (disposed || stale || editor.isDestroyed) return false
    const matches =
      currentEditor() === editor &&
      Object.is(host.documentKey?.(), documentKey) &&
      getActiveSubEditor() === active &&
      editor.state.doc === doc &&
      editor.state.selection.eq(selection) &&
      isInTable(editor.state)
    if (!matches) stale = true
    return matches
  }
  const canEdit = () => valid() && editor.isEditable && host.canEdit?.() !== false
  const update = () => {
    if (applying) return
    valid()
    changed()
  }
  editor.on('transaction', update)
  editor.on('update', update)
  editor.on('destroy', update)
  const unsubscribe = subscribeSubEditorState(update)
  return {
    canEdit,
    canNavigate: valid,
    apply(action: () => void, write = true): boolean {
      if (!(write ? canEdit() : valid())) return false
      applying = true
      try {
        if (write) editor.view.dispatch(closeHistory(editor.state.tr))
        action()
        if (write) editor.view.dispatch(closeHistory(editor.state.tr))
        return true
      } finally {
        doc = editor.state.doc
        selection = editor.state.selection
        applying = false
        changed()
      }
    },
    dispose() {
      disposed = true
      editor.off('transaction', update)
      editor.off('update', update)
      editor.off('destroy', update)
      unsubscribe()
    },
  }
}
