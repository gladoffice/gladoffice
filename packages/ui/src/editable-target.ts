// SPDX-License-Identifier: Apache-2.0
import { letterKey } from './letter-key'

/**
 * Whether an event target (or the focused element) is a place where the user types: an
 * input, text area or select (a native one, or the shared Select, whose combobox trigger and
 * open list's rows take typed letters, Space and arrows as a select does), the shared colour
 * field's well and open palette (as the colour input they replace), or inside an editable
 * element (a text node counts as its parent). Single-key shortcuts and canvas gestures stay
 * inert there. A canvas's clipboard target (`./clipboard-target`) is not one: its events
 * belong to the canvas.
 */
export function isEditableTarget(target: EventTarget | null | undefined): boolean {
  const node = target as Node | null | undefined
  // duck-typed, so a target from another frame counts too
  const el = node?.nodeType === 1 ? (node as Element) : (node?.parentElement ?? null)
  if (!el || typeof el.closest !== 'function') return false
  if (
    el.closest(
      'input, textarea:not([data-clipboard-target]), select, [role="combobox"], [role="listbox"], .color-well, .gcp-palette',
    )
  )
    return true
  // the nearest contenteditable decides: a contenteditable="false" island is not editable
  const host = el.closest('[contenteditable]')
  return !!host && host.getAttribute('contenteditable')?.toLowerCase() !== 'false'
}

/**
 * Undo or Redo pressed on a Select's button: it keeps the focus after a pick and has no text
 * of its own, so the editor takes the pick back though `isEditableTarget` is true there.
 */
export function isUndoOnSelect(e: KeyboardEvent): boolean {
  return (
    (e.ctrlKey || e.metaKey) &&
    !e.altKey &&
    ['z', 'y'].includes(letterKey(e)) &&
    !!(e.target as Element | null)?.closest?.('button[role="combobox"]')
  )
}
