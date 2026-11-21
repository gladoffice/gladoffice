// SPDX-License-Identifier: Apache-2.0
// What the quick-access group needs for its Search commands button in every first open
// (docs/spec/command-search.md, The button and Keys); the search itself loads on use.
import { IS_MAC } from '@gladoffice/i18n'

/**
 * The button's icon, GladOffice's own drawing (owner, 2026-11-20): a magnifier whose lens
 * holds two short lines, the rows of a menu, drawn the way lucide draws (24 × 24, stroke 2,
 * round caps and joins) for `Icon.svelte`.
 */
export const CommandSearchIcon: [string, Record<string, string>][] = [
  ['circle', { cx: '10.5', cy: '10.5', r: '7.5' }],
  ['path', { d: 'm21 21-5.2-5.2M7.5 8.25h6M7.5 12.75h4' }],
]

/**
 * The key, in Mac notation for `platformShortcuts`: Alt+Q on Windows and Linux (Office's), ⌃⌘U
 * on macOS (Office for Mac's), where ⌥Q types a character, ⌘Q quits, ⌃Q is Docs' Clear
 * paragraph formatting and ⌃⌥Q is VoiceOver's.
 */
export const COMMAND_SEARCH_KEYS = IS_MAC ? '⌃⌘U' : '⌥Q'

/**
 * Whether a key press is the search's key: a plain Alt+Q by its physical key (AltGr, which
 * types, reports Ctrl+Alt on Windows and AltGraph on Linux), or ⌃⌘U on macOS.
 */
export function isCommandSearchKey(event: KeyboardEvent, mac = IS_MAC): boolean {
  if (event.shiftKey || event.getModifierState?.('AltGraph')) return false
  return mac
    ? event.ctrlKey && event.metaKey && !event.altKey && event.code === 'KeyU'
    : event.altKey && !event.ctrlKey && !event.metaKey && event.code === 'KeyQ'
}
