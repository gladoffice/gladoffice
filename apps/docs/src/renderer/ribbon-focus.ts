// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'
import { isComposing } from '@gladoffice/ui/composing'
import { tick } from 'svelte'

/** Keep the selection, reclaiming focus only during an explicit ribbon press. */
export function keepDocumentFocus(
  editor: Editor,
  event: Pick<MouseEvent, 'target' | 'preventDefault'>,
): void {
  const target = event.target
  if (!(target instanceof Element)) return
  // the shared Select's trigger and open list keep their own keys and focus
  if (
    target.closest(
      'input, select, textarea, [contenteditable="true"], .gs-dd, [role="combobox"], [role="listbox"]',
    )
  )
    return
  if (!target.closest('button')) return
  event.preventDefault()
  // Focus now, while the shell permits this pointer gesture. A deferred Tiptap
  // focus would be blocked when the user is returning from a shell control.
  // Avoid refocusing an active editor: Blink would restart its spelling pass.
  if (!editor.isDestroyed && !editor.view.dom.ownerDocument.hasFocus()) editor.view.focus()
}

/**
 * Give the document focus now. Tiptap's focus command focuses again a frame later,
 * which takes focus from any control the user moved to in between and sends their
 * typing into the document (a frame can last 60 ms or more in WebKit).
 */
export function focusDocumentNow(editor: Editor): void {
  if (!editor.isDestroyed && !editor.view.hasFocus()) editor.view.focus()
}

/**
 * A choice that closes its ribbon menu takes the focus out of the page with it; the document it
 * acted on gets it then. A dialog the choice opened has taken it already.
 */
export async function leaveClosedMenu(editor: Editor, event: Event): Promise<void> {
  const panel = (event.target as Element).closest('[data-rb-panel]')
  if (!panel) return
  await tick()
  if (!panel.isConnected && document.activeElement === document.body) focusDocumentNow(editor)
}

/** Escape closes an open ribbon menu and returns focus to its opener; true when it did. */
export function closeMenuOnEscape(
  event: KeyboardEvent,
  open: boolean,
  close: () => void,
  opener?: HTMLElement | null,
): boolean {
  if (event.key !== 'Escape' || isComposing(event) || !open) return false
  event.preventDefault()
  event.stopPropagation()
  close()
  opener?.focus({ preventScroll: true })
  return true
}
