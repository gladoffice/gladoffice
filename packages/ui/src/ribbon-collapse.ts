// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Word for Mac "Collapse ribbon" helpers: Ctrl+F1 (⌥⌘R on macOS) toggles the
 * command band, and the collapsed state persists per app in localStorage.
 */
import { IS_MAC } from '@gladoffice/i18n'
import { readLocalPref } from '@gladoffice/platform/local-pref'

export const RIBBON_TOGGLE_SHORTCUT = IS_MAC ? '⌥⌘R' : 'Ctrl+F1'

export const readRibbonCollapsed = (storageKey: string): boolean =>
  readLocalPref(storageKey) === '1'

/** Ctrl+F1 (Office on Windows) or ⌥⌘R (Office for Mac); key-repeat while held does not re-toggle. */
export function isRibbonToggleShortcut(e: KeyboardEvent): boolean {
  if (e.repeat) return false
  if (e.key === 'F1' && e.ctrlKey && !e.metaKey && !e.altKey) return true
  return IS_MAC && e.metaKey && e.altKey && !e.ctrlKey && !e.shiftKey && e.code === 'KeyR'
}
