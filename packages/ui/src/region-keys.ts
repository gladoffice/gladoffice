// SPDX-License-Identifier: Apache-2.0
// F6, the key that moves the focus between the top bar and the open editor, and Shift+F6, to the
// editor's status bar first (docs/spec/accessibility.md, Keyboard › No trap): the shell binds
// them (`isRegionKey`, `focusStatusBar`) and every editor's Keyboard shortcuts list shows them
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

/**
 * Moves the focus to the first control of the editor's status bar (`data-status-bar`), where
 * Escape gives it back; false when `editor` shows none, or the focus is in it already.
 */
export function focusStatusBar(editor: ParentNode): boolean {
  const bar = editor.querySelector<HTMLElement>('[data-status-bar]')
  const from = bar?.ownerDocument.activeElement as HTMLElement | null | undefined
  if (!bar || bar.contains(from ?? null)) return false
  const control = [...bar.querySelectorAll<HTMLElement>('button, input, [tabindex]')].find(
    // jsdom has no checkVisibility
    (el) => el.tabIndex >= 0 && !el.matches(':disabled') && el.checkVisibility?.() !== false,
  )
  if (!control) return false
  control.focus()
  const left = new AbortController()
  bar.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented || isComposing(event)) return
      event.preventDefault()
      // a canvas has no focus of its own: the page's body had it
      if (from && from !== bar.ownerDocument.body) from.focus({ preventScroll: true })
      else (bar.ownerDocument.activeElement as HTMLElement).blur()
    },
    { signal: left.signal },
  )
  bar.addEventListener(
    'focusout',
    (event) => {
      if (!bar.contains(event.relatedTarget as Node | null)) left.abort()
    },
    { signal: left.signal },
  )
  return true
}
