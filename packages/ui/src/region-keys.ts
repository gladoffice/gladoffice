// SPDX-License-Identifier: Apache-2.0
// F6, the key that moves the focus between the top bar and the open editor, and Shift+F6, to the
// editor's status bar first (docs/spec/accessibility.md, Keyboard › No trap): the shell binds
// them (`isRegionKey`, `focusStatusBar`, `leaveStatusBar`) and every editor's Keyboard shortcuts list shows them
// (`REGION_KEYS`, `STATUS_BAR_KEYS`), so display and binding agree.

import { isComposing } from './composing'

/**
 * The keys the list shows, in Mac notation for `platformShortcuts`: F6, and Ctrl+F6 where the
 * browser keeps F6 (⌃F6 on a Mac).
 */
export const REGION_KEYS = ['F6', '⌃F6'] as const

/** the keys of the row "Status bar", in the lists of the editors that have one */
export const STATUS_BAR_KEYS = ['⇧F6'] as const

/** F6 with Ctrl, Shift or no modifier; Alt+F6 and ⌘F6 stay the system's */
export function isRegionKey(event: KeyboardEvent): boolean {
  return event.key === 'F6' && !isComposing(event) && !event.altKey && !event.metaKey
}

const statusBar = (editor: ParentNode) => editor.querySelector<HTMLElement>('[data-status-bar]')

/** where Shift+F6 left the editor for its status bar */
let left: HTMLElement | null = null

/**
 * Moves the focus to the first control of the editor's status bar (`data-status-bar`); false
 * when `editor` shows none that takes it, or the focus is in it already.
 */
export function focusStatusBar(editor: ParentNode): boolean {
  const bar = statusBar(editor)
  const from = bar?.ownerDocument.activeElement as HTMLElement | null | undefined
  if (!bar || bar.contains(from ?? null)) return false
  // not keep-focus.ts's tabStops: the shell's first scripts hold this file, and that one would
  // bring the dialogs' chunk into them
  const control = [...bar.querySelectorAll<HTMLElement>('button, input, [tabindex]')].find(
    // jsdom has no checkVisibility
    (el) => el.tabIndex >= 0 && !el.matches(':disabled') && el.checkVisibility?.() !== false,
  )
  control?.focus()
  // a bar behind an opening overlay is inert and takes no focus
  if (!bar.contains(bar.ownerDocument.activeElement)) return false
  left = from ?? null
  return true
}

/** F6 in the status bar: back to where Shift+F6 came from; false with the focus elsewhere. */
export function leaveStatusBar(editor: ParentNode): boolean {
  const bar = statusBar(editor)
  const active = bar?.ownerDocument.activeElement as HTMLElement | null | undefined
  if (!bar || !left || !bar.contains(active ?? null)) return false
  left.focus({ preventScroll: true })
  // a canvas has no focus of its own, and a text box may have closed: the page's body has the keys
  if (bar.contains(bar.ownerDocument.activeElement)) active!.blur()
  left = null
  return true
}
