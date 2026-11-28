// SPDX-License-Identifier: Apache-2.0
// Edit › Trace image… and the image's right-click menu (docs/spec/svg-editor.md, Trace image):
// the dialog, its worker and the WebAssembly tracer load only when it opens.
import type { NodeId } from '../model/types'
import type { Editor } from './editor.svelte'
import { msg } from '../i18n'

/** the one selected image node, or null */
export function traceTarget(editor: Editor): NodeId | null {
  const ids = editor.selection.selectedIds
  if (ids.length !== 1) return null
  return editor.document.project.nodes[ids[0]!]?.type === 'image' ? ids[0]! : null
}

export async function traceImage(editor: Editor, imageId = traceTarget(editor)): Promise<void> {
  if (!imageId) return
  try {
    const { openTraceDialog } = await import('../trace/trace-dialog')
    await openTraceDialog(editor, imageId)
  } catch {
    editor.showToast(msg('trace.loadFailed'), 'error')
  }
}
