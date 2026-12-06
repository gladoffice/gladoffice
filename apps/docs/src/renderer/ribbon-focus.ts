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

/**
 * Give the document focus now. Tiptap's focus command focuses again a frame later,
 * which takes focus from any control the user moved to in between and sends their
 * typing into the document (a frame can last 60 ms or more in WebKit).
 */
export function focusDocumentNow(editor: Editor): void {
  if (!editor.isDestroyed && !editor.view.hasFocus()) editor.view.focus()
}

/**
 * ArrowDown, ArrowUp, Home or End (`key`) moves the focus through an open ribbon menu's
 * items: the first, the last, the previous (from none or the first, the last) or the next
 * (wrapping; from none, the first).
 */
export function focusMenuItem(items: readonly HTMLButtonElement[], key: string): void {
  const index = items.indexOf(document.activeElement as HTMLButtonElement)
  const next =
    key === 'Home'
      ? 0
      : key === 'End'
        ? items.length - 1
        : key === 'ArrowUp'
          ? index <= 0
            ? items.length - 1
            : index - 1
          : (index + 1) % items.length
  items[next]?.focus()
}

/** Escape closes an open ribbon menu and returns focus to its opener; true when it did. */
export function closeMenuOnEscape(
  event: KeyboardEvent,
  open: boolean,
  close: () => void,
  opener?: HTMLElement | null,
): boolean {
  if (event.key !== 'Escape' || event.isComposing || !open) return false
  event.preventDefault()
  event.stopPropagation()
  close()
  opener?.focus({ preventScroll: true })
  return true
}
