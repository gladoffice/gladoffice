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
 * Whether an editor mounted in the shell page (Music, the picture editor, SVG) takes a key
 * press: focus inside `root` or on nothing (the page's body), the editor shown (no other tab
 * in front), not in a modal dialog, and no handler took the press before.
 */
export function editorKeyTarget(event: KeyboardEvent, root: Element | null | undefined): boolean {
  if (event.defaultPrevented || !root?.isConnected || root.checkVisibility?.() === false) return false
  const target = event.target
  if (target instanceof Node && target !== root.ownerDocument.body && !root.contains(target)) return false
  return !(target instanceof Element && target.closest('[aria-modal="true"]'))
}
