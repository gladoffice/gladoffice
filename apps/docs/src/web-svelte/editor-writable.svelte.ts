// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'

/** Whether the main and target editors both exist and accept edits, following their events. */
export function trackWritable(main: () => Editor, target: () => Editor) {
  let writable = $state(false)
  $effect(() => {
    const editors = new Set([main(), target()])
    const refresh = () => {
      writable = [...editors].every((editor) => !editor.isDestroyed && editor.isEditable)
    }
    refresh()
    for (const editor of editors) editor.on('update', refresh).on('destroy', refresh)
    return () => {
      for (const editor of editors) editor.off('update', refresh).off('destroy', refresh)
    }
  })
  return {
    get current() {
      return writable
    },
  }
}
