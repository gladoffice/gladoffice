// SPDX-License-Identifier: Apache-2.0
// F6, the key that moves the focus between the top bar and the open editor
// (docs/spec/accessibility.md, Keyboard › No trap): the shell binds it (`isRegionKey`) and every
// editor's Keyboard shortcuts list shows it (`REGION_KEYS`), so display and binding agree.

import { isComposing } from './composing'

/**
 * The keys the list shows, in Mac notation for `platformShortcuts`: F6, and Ctrl+F6 where the
 * browser keeps F6 (⌃F6 on a Mac). Shift+F6 does the same, except in Sheets' grid
 * (the sheet tabs).
 */
export const REGION_KEYS = ['F6', '⌃F6'] as const

/** F6 with Ctrl, Shift or no modifier; Alt+F6 and ⌘F6 stay the system's */
export function isRegionKey(event: KeyboardEvent): boolean {
  return event.key === 'F6' && !isComposing(event) && !event.altKey && !event.metaKey
}
