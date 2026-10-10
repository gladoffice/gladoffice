// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'

/** Keep the selection, reclaiming focus only during an explicit ribbon press. */
export function keepDocumentFocus(
  editor: Editor,
  event: Pick<MouseEvent, 'target' | 'preventDefault'>,
): void {
  const target = event.target
  if (!(target instanceof Element)) return
  if (target.closest('input, select, textarea, [contenteditable="true"], .gs-dd')) return
  if (!target.closest('button')) return
  event.preventDefault()
  // Focus now, while the shell permits this pointer gesture. A deferred Tiptap
  // focus would be blocked when the user is returning from a shell control.
  // Avoid refocusing an active editor: Blink would restart its spelling pass.
  if (!editor.isDestroyed && !editor.view.dom.ownerDocument.hasFocus()) editor.view.focus()
}
