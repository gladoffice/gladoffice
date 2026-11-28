// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'

export function subscribeEditorChanges(owner: Editor, target: Editor, refresh: () => void) {
  const editors = new Set([owner, target])
  for (const editor of editors) {
    editor.on('transaction', refresh).on('update', refresh).on('destroy', refresh)
  }
  return () => {
    for (const editor of editors) {
      editor.off('transaction', refresh).off('update', refresh).off('destroy', refresh)
    }
  }
}
