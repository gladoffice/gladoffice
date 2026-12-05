// SPDX-License-Identifier: Apache-2.0
/**
 * Whether an event target (or the focused element) is a place where the user types: an
 * input, text area or select, or inside an editable element (a text node counts as its
 * parent). Single-key shortcuts and canvas gestures stay inert there.
 */
export function isEditableTarget(target: EventTarget | null | undefined): boolean {
  const node = target as Node | null | undefined
  // duck-typed, so a target from another frame counts too
  const el = node?.nodeType === 1 ? (node as Element) : (node?.parentElement ?? null)
  if (!el || typeof el.closest !== 'function') return false
  if (el.closest('input, textarea, select')) return true
  // the nearest contenteditable decides: a contenteditable="false" island is not editable
  const host = el.closest('[contenteditable]')
  return !!host && host.getAttribute('contenteditable')?.toLowerCase() !== 'false'
}

/**
 * Leaves the form field focused inside `root` (the whole page by default), so a field that
 * sends what was typed when it is left sends it now: before the field is removed (a browser
 * may remove a focused field with no blur) or the document is read (a save, a close).
 */
export function commitFocusedField(root: Node = document): void {
  const doc = root.ownerDocument ?? (root as Document)
  const focused = doc.activeElement as HTMLElement | null
  if (focused?.matches?.('input, textarea, select') && root.contains(focused)) focused.blur()
}
